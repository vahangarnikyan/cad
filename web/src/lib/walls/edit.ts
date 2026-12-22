import type { Pt, Wall } from '../../types';
import { dist, lineIntersection, uid } from '../geometry';
import { SAME, isClosed, isEnd, type Vertex } from './model';

/**
 * Edits that change which points a wall has. They work on traced walls, where every point remembers
 * the original points it stands for, so that whatever referred to a point can follow it when walls
 * are cut, joined, reversed or renumbered. Run them through editWalls (ties.ts), which keeps
 * connected walls together.
 */
export interface TracedWall extends Wall {
  /** Per point. */
  sources: Source[][];
  /** Per segment: the original segments it stands for (idx is the segment's index). */
  segSources: Source[][];
}
/** flipped: the wall now runs the other way, so left and right have swapped. */
export type Source = Vertex & { flipped: boolean };
/** Where an original segment is after an edit; undefined if it was removed. */
export type FollowSegment = (id: string, seg: number) => Source | undefined;
export type WallEdit = (walls: TracedWall[]) => TracedWall[];

export const trace = (walls: Wall[]): TracedWall[] =>
  walls.map((w) => {
    const self = (_: unknown, idx: number): Source[] => [{ id: w.id, idx, flipped: false }];
    return { ...w, points: [...w.points], thickness: [...w.thickness], sources: w.points.map(self), segSources: w.thickness.map(self) };
  });
export const untrace = (walls: TracedWall[]): Wall[] => walls.map(({ sources: _, segSources: __, ...w }) => w);
/** Looks up where the originals are now. */
export function follower(walls: TracedWall[], key: 'sources' | 'segSources') {
  const now = new Map<string, Source>();
  for (const w of walls) w[key].forEach((list, idx) => list.forEach((s) => now.set(s.id + ':' + s.idx, { id: w.id, idx, flipped: s.flipped })));
  return (id: string, idx: number) => now.get(id + ':' + idx);
}

/** Applies an edit without looking after connections: for loading and for freshly detected walls. */
export const applyEdit = (walls: Wall[], edit: WallEdit): Wall[] => untrace(edit(trace(walls)));

// ---- building blocks
/** Points from..to of a wall, as a wall. */
const cut = (w: TracedWall, from: number, to: number): TracedWall => ({
  ...w,
  points: w.points.slice(from, to + 1),
  sources: w.sources.slice(from, to + 1),
  thickness: w.thickness.slice(from, to),
  segSources: w.segSources.slice(from, to),
});
const turned = (list: Source[][]) => [...list].reverse().map((s) => s.map((v) => ({ ...v, flipped: !v.flipped })));
const reversed = (w: TracedWall): TracedWall => ({
  ...w,
  points: [...w.points].reverse(),
  thickness: [...w.thickness].reverse(),
  sources: turned(w.sources),
  segSources: turned(w.segSources),
});
/** b continues where a stops; their touching points become one. */
const join = (a: TracedWall, b: TracedWall, shared: Pt = a.points[a.points.length - 1]): TracedWall => ({
  ...a,
  points: [...a.points.slice(0, -1), { ...shared }, ...b.points.slice(1)],
  sources: [...a.sources.slice(0, -1), [...a.sources[a.sources.length - 1], ...b.sources[0]], ...b.sources.slice(1)],
  thickness: [...a.thickness, ...b.thickness],
  segSources: [...a.segSources, ...b.segSources],
});
/** The same closed outline, starting and ending at another of its points. */
const startAt = (ring: TracedWall, idx: number): TracedWall => {
  const last = ring.points.length - 1;
  return idx % last === 0 ? ring : join(cut(ring, idx, last), cut(ring, 0, idx));
};
const onWall = (id: string, fn: (w: TracedWall) => TracedWall[]): WallEdit => (walls) => walls.flatMap((w) => (w.id === id ? fn(w) : [w]));

// ---- edits
/** Drops zero-length segments and walls that have no segment left. */
export const tidy: WallEdit = (walls) =>
  walls.flatMap((w) => {
    let out = cut(w, 0, 0);
    for (let i = 1; i < w.points.length; i++) {
      const last = out.points.length - 1;
      if (dist(w.points[i], out.points[last]) < SAME) out = { ...out, sources: [...out.sources.slice(0, last), [...out.sources[last], ...w.sources[i]]] };
      else out = { ...out, points: [...out.points, w.points[i]], sources: [...out.sources, w.sources[i]], thickness: [...out.thickness, w.thickness[i - 1]], segSources: [...out.segSources, w.segSources[i - 1]] };
    }
    return out.points.length >= 2 ? [out] : [];
  });

/**
 * Joins walls end to end wherever exactly two ends of different walls meet and no other wall point
 * is there (a polyline cannot branch, so three-way points stay separate walls).
 * at: only look at these places. keepId: the joined wall keeps this id when it is one of the two.
 * loose: for detected walls, whose corners rarely meet exactly. Two ends count as meeting when their walls
 * would touch there (half of each one's thickness), and the shared point is where the two lines cross.
 */
export const mergeWalls =
  ({ at, keepId, loose = false }: { at?: Pt[]; keepId?: string; loose?: boolean } = {}): WallEdit =>
  (input) => {
    let walls = tidy(input);
    for (let pair = findJoin(walls, loose, at); pair; pair = findJoin(walls, loose, at)) {
      const { a, aIdx, b, bIdx } = pair;
      // Orient both so that the first stops at the shared point and the second starts there.
      const first = aIdx === 0 ? reversed(a) : a;
      const second = bIdx === 0 ? b : reversed(b);
      const { id, kind } = b.id === keepId ? b : a;
      const merged = { ...join(first, second, loose ? meetingPoint(first, second) : undefined), id, kind };
      walls = tidy([...walls.filter((w) => w !== a && w !== b), merged]);
    }
    return walls;
  };

/** Half the thickness of a wall at one of its points (the thicker side of a bend). */
const halfAt = (w: Wall, idx: number) => Math.max(w.thickness[idx - 1] ?? 0, w.thickness[idx] ?? 0) / 2;

function findJoin(walls: TracedWall[], loose: boolean, at?: Pt[]) {
  for (const a of walls)
    for (const aIdx of [0, a.points.length - 1]) {
      const p = a.points[aIdx];
      if (at && !at.some((q) => dist(p, q) < SAME)) continue;
      const reach = (w: Wall, idx: number) => (loose ? Math.max(halfAt(a, aIdx) + halfAt(w, idx), SAME) : SAME);
      const here = walls.flatMap((w) => w.points.flatMap((q, idx) => (dist(p, q) < reach(w, idx) ? [{ w, idx }] : [])));
      const other = here.find((v) => v.w !== a);
      if (here.length === 2 && other && isEnd(other.w, other.idx)) return { a, aIdx, b: other.w, bIdx: other.idx };
    }
  return null;
}
/** Where the end of the first wall and the start of the second meet, when they are only close to each other. */
function meetingPoint(first: Wall, second: Wall): Pt {
  const last = first.points.length - 1;
  const end = first.points[last];
  const [start, after] = second.points;
  if (dist(start, end) < SAME) return end;
  const before = first.points[last - 1];
  const cross = lineIntersection(before, { x: end.x - before.x, y: end.y - before.y }, start, { x: after.x - start.x, y: after.y - start.y }, 0.2);
  return cross && dist(cross, end) <= 2 * (halfAt(first, last) + halfAt(second, 0)) ? cross : end;
}

/** Breaks a wall at one of its inner points: in two (the first part keeps the id), or, if it is closed, open. */
export const splitWall = (id: string, idx: number): WallEdit =>
  onWall(id, (w) => {
    if (idx <= 0 || idx >= w.points.length - 1) return [w];
    if (isClosed(w)) return [startAt(w, idx)];
    return [cut(w, 0, idx), { ...cut(w, idx, w.points.length - 1), id: uid() }];
  });

/** Removes a point: the wall runs straight between its neighbours; an open end takes its segment with it. */
export const removePoint = (id: string, idx: number): WallEdit => (walls) =>
  tidy(
    onWall(id, (w) => {
      if (!w.points[idx]) return [w];
      if (isClosed(w)) {
        // Start the outline at the next point, so that the removed one is an inner point.
        const ring = startAt(w, (idx % (w.points.length - 1)) + 1);
        const last = ring.points.length - 1;
        return [last > 3 ? without(ring, last - 1) : cut(ring, 0, 1)];
      }
      if (w.points.length === 2) return [];
      return [without(w, idx)];
    })(walls),
  );
const without = (w: TracedWall, idx: number): TracedWall => {
  const last = w.points.length - 1;
  const seg = idx === last ? idx - 1 : idx;
  // The segments on both sides of a bend become one; an end takes its segment with it.
  const joined = idx > 0 && idx < last ? w.segSources.map((s, i) => (i === idx - 1 ? [...s, ...w.segSources[idx]] : s)) : w.segSources;
  return {
    ...w,
    points: w.points.filter((_, i) => i !== idx),
    sources: w.sources.filter((_, i) => i !== idx),
    thickness: w.thickness.filter((_, i) => i !== seg),
    segSources: joined.filter((_, i) => i !== seg),
  };
};

/** Removes one segment. An open wall leaves a wall on either side; a closed one becomes one open wall. */
export const removeSegment = (id: string, seg: number): WallEdit =>
  onWall(id, (w) => {
    const last = w.points.length - 1;
    if (seg < 0 || seg >= last) return [w];
    if (isClosed(w)) return [cut(startAt(w, seg + 1), 0, last - 1)];
    const parts = [cut(w, 0, seg), cut(w, seg + 1, last)].filter((part) => part.points.length > 1);
    return parts.map((part, i) => (i === 0 ? part : { ...part, id: uid() }));
  });

export const removeWall = (id: string): WallEdit => onWall(id, () => []);

/** Sets the thickness of one segment, or of the whole wall. */
export const setThickness = (id: string, seg: number | 'all', thickness: number): WallEdit =>
  onWall(id, (w) => [{ ...w, thickness: w.thickness.map((t, i) => (seg === 'all' || seg === i ? thickness : t)) }]);

/** Adds a straight wall and joins it to the walls whose ends it starts or stops on. */
export const addSegment = (a: Pt, b: Pt, thickness: number): WallEdit => (walls) =>
  mergeWalls({ at: [a, b] })([...walls, { id: uid(), kind: 'interior', points: [{ ...a }, { ...b }], thickness: [thickness], sources: [[], []], segSources: [[]] }]);
