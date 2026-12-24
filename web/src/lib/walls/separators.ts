import type { Pt, Separator, Wall, WallSeg } from '../../types';
import { dist, lineIntersection, projectOnSegment, uid } from '../geometry';
import { applyEdit, mergeWalls, tidy, type FollowSegment } from './edit';
import { along, clamp, lengthOf, placeFollower } from './follow';
import { buildJoints, wallOutlines, type Joints } from './joints';
import { SAME, isClosed, wallSegments } from './model';
import { alignSquare, snapToBody, squareOnSegment } from './snapping';

/** Separators as walls without thickness, to snap to and edit them like walls. */
export const asWalls = (separators: Separator[]): Wall[] => separators.map(({ id, points }) => ({ id, points, thickness: points.slice(1).map(() => 0) }));
const asSeparators = (walls: Wall[]): Separator[] => walls.map(({ id, points }) => ({ id, points }));

/** A place on a wall: how far along, how far beyond its end, and how far to the side of the centerline. */
interface Host {
  seg: WallSeg;
  pos: number;
  over: number;
  off: number;
}
const directionOf = ({ a, b }: { a: Pt; b: Pt }): Pt => {
  const len = dist(a, b) || 1;
  return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
};
/** The segments that p lies in, the one with the closest centerline first. */
function hostsOf(p: Pt, segs: WallSeg[]): Host[] {
  return segs
    .flatMap((seg) => {
      const u = directionOf(seg);
      const [x, y] = [p.x - seg.a.x, p.y - seg.a.y];
      const pos = clamp(x * u.x + y * u.y, 0, lengthOf(seg));
      const host = { seg, pos, over: x * u.x + y * u.y - pos, off: y * u.x - x * u.y };
      return Math.hypot(host.over, host.off) > seg.thickness / 2 + SAME ? [] : [host];
    })
    .sort((a, b) => Math.hypot(a.over, a.off) - Math.hypot(b.over, b.off));
}
/** On the centerline or one of the faces. */
const onLine = ({ seg, over, off }: Host) => Math.abs(over) < SAME && (Math.abs(off) < SAME || Math.abs(Math.abs(off) - seg.thickness / 2) < SAME);
const CORNERS = ['c', 'plus', 'minus'] as const;
/** The wall ends that have p as their middle or as one of their corners. */
const cornersOf = (p: Pt, { segs, ends }: Joints) =>
  segs.flatMap((seg, i) => ([0, 1] as const).flatMap((end) => CORNERS.filter((part) => dist(ends[i][end][part], p) < SAME).map((part) => ({ seg, end, part }))));
/** The segments that p is a corner of, or whose centerline or face it is on. */
export const segmentsAt = (p: Pt, joints: Joints): WallSeg[] => [...new Set([...cornersOf(p, joints).map((c) => c.seg), ...hostsOf(p, joints.segs).filter(onLine).map((h) => h.seg)])];
/** Outer corners lie outside the segments themselves. */
export const isOnWall = (p: Pt, joints: Joints) => hostsOf(p, joints.segs).length > 0 || cornersOf(p, joints).length > 0;

/**
 * Where a point of a separator goes from p. On walls that is the centerline or one of the two faces, first of all where
 * they end or cross; on other separators the line itself. Otherwise it is lined up with its neighbours.
 * points: more places to go to, like corners. more: columns and beams, as walls. landed: on a wall, a separator or one of the points.
 */
export function snapSeparator(p: Pt, walls: Wall[], separators: Separator[], neighbours: Pt[], reach: number, points: Pt[] = [], more: Wall[] = []): { pt: Pt; landed: boolean } {
  if (reach <= 0) return { pt: p, landed: false };
  type Line = { a: Pt; b: Pt };
  const lines = new Map<string, Line[]>();
  const key = (s: WallSeg) => s.wall.id + ':' + s.index;
  // As drawn. Separators stay out of this, because walls would get other corners where one ends.
  for (const { seg, points: [am, a, ap, bm, b, bp] } of [walls, more].flatMap((list) => wallOutlines(buildJoints(list)))) lines.set(key(seg), [{ a, b }, { a: ap, b: bm }, { a: am, b: bp }]);
  const others = asWalls(separators);
  for (const seg of wallSegments(others)) lines.set(key(seg), [seg]);

  const gap = (l: Line, q: Pt) => projectOnSegment(q, l.a, l.b).d;
  const near = [...lines.values()].flat().filter((l) => gap(l, p) < reach);
  const crossings = near.flatMap((l, i) =>
    near.slice(i + 1).flatMap((m) => {
      const q = lineIntersection(l.a, directionOf(l), m.a, directionOf(m), 0.05);
      return q && gap(l, q) < SAME && gap(m, q) < SAME ? [q] : [];
    }),
  );
  const point = [...near.flatMap((l) => [l.a, l.b]), ...crossings, ...points].filter((q) => dist(p, q) < reach).sort((a, b) => dist(p, a) - dist(p, b))[0];
  if (point) return { pt: { x: point.x, y: point.y }, landed: true };

  const body = snapToBody(p, [...walls, ...more, ...others], reach);
  if (!body) return { pt: alignSquare(p, neighbours, reach), landed: false };
  const line = [...lines.get(key(body.seg))!].sort((l, m) => gap(l, p) - gap(m, p))[0];
  const { pt } = projectOnSegment(p, line.a, line.b);
  for (const n of neighbours) {
    const square = squareOnSegment(pt, line.a, line.b, n, reach);
    if (square) return { pt: square, landed: true };
  }
  return { pt, landed: true };
}

/** Whether p is where walls end, or where the lines of two walls cross. */
export function isCorner(p: Pt, joints: Joints): boolean {
  if (cornersOf(p, joints).length) return true;
  const lines = hostsOf(p, joints.segs).filter(onLine).map((h) => directionOf(h.seg));
  return lines.some((u, i) => lines.slice(i + 1).some((v) => Math.abs(u.x * v.y - u.y * v.x) > 0.3));
}

/** Adds a piece. It continues a separator that ends where it starts or stops, but not through a wall. */
export function addPiece(separators: Separator[], a: Pt, b: Pt, walls: Wall[]): Separator[] {
  const joints = buildJoints(walls);
  const open = [a, b].filter((p) => !isOnWall(p, joints));
  const piece: Separator = { id: uid(), points: [{ ...a }, { ...b }] };
  return asSeparators(applyEdit(asWalls([...separators, piece]), mergeWalls({ at: open })));
}
export const tidySeparators = (separators: Separator[]) => asSeparators(applyEdit(asWalls(separators), tidy));

/**
 * Moves every point that lies on one of the walls along with it. It stays at the corner, where two lines cross, or on the
 * centerline or face it is on, also when the wall turns or changes its thickness. The same objects come back where nothing moved.
 */
export function carry(separators: Separator[], before: Wall[], after: Wall[], follow?: FollowSegment, skip: (p: Pt) => boolean = () => false): Separator[] {
  const was = buildJoints(before);
  const is = buildJoints(after);
  const find = placeFollower(before, after, follow);
  const endsOf = (seg: WallSeg) => is.ends[is.segs.findIndex((s) => s.wall.id === seg.wall.id && s.index === seg.index)];

  /** Where a segment's end went; null when it is no end anymore, because the segments on both sides became one. */
  const findEnd = (seg: WallSeg, end: 0 | 1) => {
    const at = find(seg.wall.id, seg.index, end ? lengthOf(seg) : 0);
    if (!at || find(seg.wall.id, seg.index + (end ? 1 : -1), 0)?.seg === at.seg) return null;
    return { seg: at.seg, end: (at.flipped ? 1 - end : end) as 0 | 1 };
  };
  const moveHost = ({ seg, pos, over, off }: Host) => {
    const at = find(seg.wall.id, seg.index, pos);
    if (!at) return null;
    const len = lengthOf(at.seg);
    const end = pos < SAME ? 0 : lengthOf(seg) - pos < SAME ? 1 : null;
    const corner = end !== null && findEnd(seg, end);
    const c = along(at.seg, corner ? corner.end * len : clamp(at.pos, 0, len));
    const u = directionOf(at.seg);
    const sign = at.flipped ? -1 : 1;
    const side = off * sign * (seg.thickness ? at.seg.thickness / seg.thickness : 1);
    return { seg: at.seg, u, p: { x: c.x + u.x * over * sign - u.y * side, y: c.y + u.y * over * sign + u.x * side } };
  };

  const place = (p: Pt, own: string): Pt => {
    for (const { seg, end, part } of cornersOf(p, was)) {
      const to = seg.wall.id !== own && findEnd(seg, end);
      if (to) {
        // Seen from the end, left and right are the same whichever way the wall runs.
        const [from, now] = [was.ends[was.segs.indexOf(seg)][end][part], endsOf(to.seg)[to.end][part]];
        return { x: now.x + p.x - from.x, y: now.y + p.y - from.y };
      }
    }
    const hosts = hostsOf(p, was.segs.filter((s) => s.wall.id !== own));
    const lines = hosts.filter(onLine).flatMap((h) => moveHost(h) ?? []);
    for (const [i, l] of lines.entries())
      for (const m of lines.slice(i + 1)) {
        const cross = lineIntersection(l.p, l.u, m.p, m.u, 0.3);
        if (cross && hostsOf(cross, [l.seg, m.seg]).length === 2) return cross;
      }
    for (const h of hosts) {
      const to = moveHost(h);
      if (to) return to.p;
    }
    return p;
  };
  return separators.map((s) => {
    let moved = false;
    const points = s.points.map((p) => {
      const next = skip(p) ? p : place(p, s.id);
      if (Math.hypot(next.x - p.x, next.y - p.y) < 1e-6) return p;
      moved = true;
      return { x: next.x, y: next.y };
    });
    return moved ? { ...s, points } : s;
  });
}
/** The separators after the walls changed: points on a wall go with it, and so do those on a separator that moved for that. */
export function carrySeparators(separators: Separator[], before: Wall[], after: Wall[], follow?: FollowSegment): Separator[] {
  if (!separators.length) return separators;
  const joints = buildJoints(before);
  const moved = carry(separators, before, after, follow);
  if (moved.every((s, i) => s === separators[i])) return separators;
  return carry(moved, asWalls(separators), asWalls(moved), undefined, (p) => isOnWall(p, joints));
}
/** The separators after one point of one of them was dragged; what ends on that one goes along. */
export function dragPoint(separators: Separator[], id: string, idx: number, to: Pt): Separator[] {
  const old = separators.find((s) => s.id === id);
  if (!old?.points[idx]) return separators;
  const [shape] = asWalls([old]);
  const last = old.points.length - 1;
  const twin = isClosed(shape) && (idx === 0 || idx === last) ? last - idx : idx;
  const next = { ...old, points: old.points.map((p, i) => (i === idx || i === twin ? { x: to.x, y: to.y } : p)) };
  const others = carry(separators.filter((s) => s !== old), [shape], asWalls([next]));
  return separators.map((s) => (s === old ? next : others.shift()!));
}
