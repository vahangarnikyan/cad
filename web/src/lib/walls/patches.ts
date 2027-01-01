import { ClipType } from 'clipper2-ts';
import type { Floor, Pt, Separator, WallCut, WallCutPoint } from '../../types';
import { archAt, archSteps } from '../arch';
import { HAIRLINE, type AreaShape } from '../areas';
import type { Frame, Laid } from '../flooring';
import { projectOnSegment } from '../geometry';
import { cutShape, shapeOf } from '../patches';
import { common, edgesOf, isInside, region, regionsOf, ringsOf, sizeOf, toSteps, type Region } from '../regions';
import { startsLeft } from '../space/coats';
import { facePanels, footOf, heightOf, panelSize, type Panel } from '../space/faces';
import { effectiveScale } from '../wiring';
import type { Face, FaceOpening } from './faces';
import type { FollowSegment } from './edit';
import { clamp, lengthOf } from './follow';
import { carryFinishes } from './finishes';
import { snapSeparator } from './separators';

/**
 * What wall faces are divided into for their finishes. Cuts are lines on a face, like separators on the plan: in its own
 * plane, with x along the face from its start and y up from the floor, in plan units. Their points are kept as places on
 * the wall, with what they lie on, so that they go along when that changes.
 */
export interface FacePatch extends Laid {
  /** That of the face while it is in one piece. */
  key: string;
  face: Face;
  /** In the plane of the face, with the doors and windows in it. regions: without them. */
  shape: AreaShape;
  divided: boolean;
  whole: Frame;
}

const sub = (p: Pt, q: Pt): Pt => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: Pt, q: Pt) => p.x * q.x + p.y * q.y;
type Place = Pick<WallCutPoint, 'wall' | 'seg' | 'side' | 'pos'>;
/** The side of a wall that points along n: 1 for that of its normal (-dy, dx). */
export const sideOf = (s: { a: Pt; b: Pt }, n: Pt): Place['side'] => (dot({ x: -(s.b.y - s.a.y), y: s.b.x - s.a.x }, n) > 0 ? 1 : -1);
const wayOf = (s: { a: Pt; b: Pt }): Pt => {
  const len = lengthOf(s) || 1;
  return { x: (s.b.x - s.a.x) / len, y: (s.b.y - s.a.y) / len };
};
/** How far along a face a place on its wall is, in plan units; null when it is not on that side of that wall. It may be past the ends. */
export function alongFace(face: Face, place: Place): number | null {
  const seg = face.segs.find((s) => s.wall.id === place.wall && s.index === place.seg);
  if (!seg || sideOf(seg, face.normal) !== place.side) return null;
  const way = wayOf(seg);
  return dot(sub({ x: seg.a.x + way.x * place.pos, y: seg.a.y + way.y * place.pos }, face.a), wayOf(face));
}
/** The place on the walls of a face that is this far along it, in plan units. */
export function placeAlong(face: Face, along: number): Place {
  const way = wayOf(face);
  const p = { x: face.a.x + way.x * along, y: face.a.y + way.y * along };
  let best: { place: Place; off: number } | null = null;
  for (const seg of face.segs) {
    const d = dot(sub(p, seg.a), wayOf(seg));
    const pos = clamp(d, 0, lengthOf(seg));
    const off = Math.abs(d - pos);
    if (!best || off < best.off - 1e-6) best = { place: { wall: seg.wall.id, seg: seg.index, side: sideOf(seg, face.normal), pos }, off };
  }
  return best!.place;
}

// ---- a face in its own plane
const boxOf = (points: Pt[]) => {
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  return { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
};
const rect = (x1: number, x2: number, y1: number, y2: number): Pt[] => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];
/** What is laid on it starts in the lower left corner, as seen from in front. */
function frameOn(face: Face, points: Pt[], scale: number): Frame {
  const { x1, x2, y1, y2 } = boxOf(points);
  const left = startsLeft(face);
  return { scale, right: { x: left ? 1 : -1, y: 0 }, up: { x: 0, y: 1 }, from: { x: (left ? x1 : -x2) * scale, y: y1 * scale }, length: (x2 - x1) * scale, height: (y2 - y1) * scale };
}
/** All of a face, with its doors and windows. */
function outlineOf(face: Face, scale: number): Region[] {
  if (face.tops.length === 1) return [region(rect(0, lengthOf(face), 0, face.tops[0].top / scale))];
  return regionsOf(ClipType.Union, face.tops.map((t) => toSteps(rect(t.from, t.to, 0, t.top / scale))), null);
}
const panelShape = (p: Panel, scale: number): Pt[] => [[p.from, footOf(p)[0]], [p.to, footOf(p)[1]], [p.to, p.top], [p.from, p.top]].map(([x, y]) => ({ x: x / scale, y: y / scale }));
function openingShape(o: FaceOpening, scale: number): Pt[] {
  const [bottom, top] = [o.bottom / scale, o.top / scale];
  if (!o.arch) return rect(o.from, o.to, bottom, top);
  const { from, width, rise } = o.arch;
  const arch = { width: width * scale, height: o.top - o.bottom, rise };
  const upAt = (x: number) => ({ x, y: clamp(bottom + archAt(arch, clamp((x - from) * scale, 0, arch.width)) / scale, bottom, top) });
  const xs = [o.from, ...archSteps(arch.width, rise).map((m) => from + m / scale).filter((x) => x > o.from + 1e-6 && x < o.to - 1e-6), o.to];
  return [{ x: o.from, y: bottom }, { x: o.to, y: bottom }, ...xs.reverse().map(upAt)];
}
/** Where a face ends, and its doors and windows, as closed lines. */
export function bordersOf(face: Face, scale: number): Separator[] {
  const closed = (id: string, points: Pt[]): Separator => ({ id, points: [...points, { ...points[0] }] });
  return [...outlineOf(face, scale).map((r, i) => closed(`edge ${i}`, r.outline)), ...face.openings.map((o) => closed(`opening ${o.at.opening.id}`, openingShape(o, scale)))];
}
/** A point on a line, this close, in plan units. */
const ON = 2 * HAIRLINE;
const isOn = (p: Pt, ring: Pt[]) => edgesOf([ring]).some(([a, b]) => projectOnSegment(p, a, b).d < ON);

// ---- where cuts run
const topAt = (face: Face, x: number) => (face.tops.find((t) => x >= t.from && x <= t.to) ?? (x < 0 ? face.tops[0] : face.tops[face.tops.length - 1])).top;

/** The cuts of every face, as lines in its plane. */
export function linesOn(faces: Face[], cuts: WallCut[], scale: number): Map<Face, Separator[]> {
  const own = new Map<Face, WallCut[]>();
  for (const cut of cuts) {
    // The face that most of it is on.
    let best: { face: Face; off: number } | null = null;
    for (const face of faces) {
      const places = cut.points.map((p) => alongFace(face, p));
      if (places.every((x) => x === null)) continue;
      const off = places.reduce<number>((sum, x) => sum + (x === null ? 1e6 : Math.max(0, -x, x - lengthOf(face))), 0);
      if (!best || off < best.off) best = { face, off };
    }
    if (best) own.set(best.face, [...(own.get(best.face) ?? []), cut]);
  }
  return new Map([...own].map(([face, list]) => {
    const length = lengthOf(face);
    const left = startsLeft(face);
    const place = (cut: WallCut, p: WallCutPoint, busy: string[]): Pt | null => {
      const along = alongFace(face, p);
      if (along === null && !p.end) return null;
      let x = along ?? 0;
      let y = p.height / scale;
      const o = p.opening && face.openings.find((q) => q.at.opening.id === p.opening!.id);
      if (o) [x, y] = [o.from + (o.to - o.from) * p.opening!.x, (o.bottom + (o.top - o.bottom) * p.opening!.y) / scale];
      if (p.end) x = (p.end === 'left') === left ? 0 : length;
      const set = () => {
        if (p.level) y = p.level === 'floor' ? 0 : topAt(face, x) / scale;
      };
      set();
      const other = p.cut && !busy.includes(p.cut.id) && list.find((c) => c.id === p.cut!.id);
      if (other) {
        const [a, b] = [p.cut!.seg, p.cut!.seg + 1].map((i) => other.points[i] && place(other, other.points[i], [...busy, cut.id]));
        if (a && b) {
          // It keeps its place along the other one, so that an upright line stays upright.
          const flat = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
          if (flat && Math.abs(b.x - a.x) > 1e-6) y = a.y + (b.y - a.y) * clamp((x - a.x) / (b.x - a.x), 0, 1);
          else if (!flat && !p.end) x = a.x + (b.x - a.x) * clamp((y - a.y) / (b.y - a.y), 0, 1);
          set();
        }
      }
      return { x, y };
    };
    return [face, list.flatMap((cut): Separator[] => {
      const points = cut.points.flatMap((p) => place(cut, p, [cut.id]) ?? []);
      return points.length > 1 ? [{ id: cut.id, points }] : [];
    })];
  }));
}
/** The other way round: lines on a face as they are kept. */
export function tieLines(face: Face, lines: Separator[], scale: number): WallCut[] {
  const length = lengthOf(face);
  const left = startsLeft(face);
  const openings = face.openings.map((o) => ({ o, ring: openingShape(o, scale) }));
  const tie = (own: string, p: Pt): WallCutPoint => {
    const end = Math.abs(p.x) < ON ? 'start' : Math.abs(p.x - length) < ON ? 'end' : null;
    const level = Math.abs(p.y) < ON ? 'floor' : Math.abs(p.y - topAt(face, p.x) / scale) < ON ? 'top' : null;
    const at = openings.find(({ ring }) => isOn(p, ring))?.o;
    const on = lines.flatMap((l) => (l.id === own ? [] : l.points.slice(1).map((b, seg) => ({ id: l.id, seg, d: projectOnSegment(p, l.points[seg], b).d })))).find((x) => x.d < ON);
    return {
      ...placeAlong(face, p.x),
      height: p.y * scale,
      ...(end && { end: (end === 'start') === left ? ('left' as const) : ('right' as const) }),
      ...(level && { level }),
      ...(at && { opening: { id: at.at.opening.id, x: clamp((p.x - at.from) / (at.to - at.from), 0, 1), y: clamp((p.y * scale - at.bottom) / (at.top - at.bottom), 0, 1) } }),
      ...(on && { cut: { id: on.id, seg: on.seg } }),
    };
  };
  return lines.map((l) => ({ id: l.id, points: l.points.map((p) => tie(l.id, p)) }));
}
/** The cuts after the walls changed. What was on a wall that was removed is gone, as far as it cannot go on without it. */
export function carryWallCuts(cuts: WallCut[], ...walls: [before: Floor['design']['walls'], after: Floor['design']['walls'], follow?: FollowSegment]): WallCut[] {
  return cuts.flatMap((cut) => {
    const points = cut.points.map((p) => carryFinishes([p], ...walls)[0]);
    const kept = points.find((p) => p);
    if (!kept) return [];
    // At the end of a face, any place on it will do.
    const all = points.flatMap((p, i) => p ?? (cut.points[i].end ? [{ ...cut.points[i], wall: kept.wall, seg: kept.seg, side: kept.side, pos: kept.pos }] : []));
    return all.length > 1 ? [{ ...cut, points: all }] : [];
  });
}
/** Where a point goes that is drawn on a face: onto its edges, doors, windows and the lines, or in line with its neighbours. Never outside. */
export function snapOnFace(face: Face, lines: Separator[], p: Pt, neighbours: Pt[], reach: number, scale: number): { pt: Pt; landed: boolean } {
  const x = clamp(p.x, 0, lengthOf(face));
  const within = { x, y: clamp(p.y, 0, heightOf(face) / scale) };
  const { pt, landed } = snapSeparator(within, [], [...lines, ...bordersOf(face, scale)], neighbours, reach);
  return { pt, landed: landed || within.x !== p.x || within.y !== p.y };
}

// ---- the pieces
const known = new WeakMap<Face, { scale: number; patch: FacePatch }>();
/** All of a face in one. */
export function wholePatch(face: Face, scale: number): FacePatch {
  const was = known.get(face);
  if (was?.scale === scale) return was.patch;
  const panels = facePanels(face, scale);
  const all = outlineOf(face, scale);
  const plain = panels.length === 1 && !panels[0].slant;
  const regions = plain ? [region(panelShape(panels[0], scale))] : regionsOf(ClipType.Union, panels.map((p) => toSteps(panelShape(p, scale))), null);
  const frame = frameOn(face, rect(0, lengthOf(face), 0, heightOf(face) / scale), scale);
  const { x2, y2 } = boxOf(all[0].outline);
  const shape = { ...all[0], size: sizeOf(all) * scale ** 2, at: { x: x2 / 2, y: y2 / 2 } };
  const patch: FacePatch = { key: face.key, face, shape, divided: false, regions, size: panels.reduce((sum, p) => sum + panelSize(p), 0), frame, whole: frame };
  known.set(face, { scale, patch });
  return patch;
}
/** In m²: less than this is not worth a finish. */
const LEAST = 0.001;
function cutFace(face: Face, lines: Separator[], scale: number): FacePatch[] {
  const whole = wholePatch(face, scale);
  if (!lines.length) return [whole];
  // A door or window that a cut ends at divides the face together with it. Otherwise, pieces go on behind it.
  const ends = lines.flatMap((l) => l.points);
  const between = face.openings.map((o) => openingShape(o, scale)).filter((ring) => ends.some((p) => isOn(p, ring)));
  const outline = outlineOf(face, scale);
  const around = between.length ? regionsOf(ClipType.Difference, outline.map((r) => toSteps(r.outline)), between.map(toSteps)) : outline;
  const cut = around.flatMap((r) => cutShape(shapeOf(r, scale), lines, scale));
  // Without the cuts, those doors and windows divide nothing.
  if (cut.length <= around.length && around.length === 1) return [whole];
  const patches = cut.flatMap((shape): FacePatch[] => {
    const regions = common(whole.regions, [{ outline: shape.outline, holes: shape.holes }]);
    const size = sizeOf(regions) * scale ** 2;
    if (size < LEAST) return [];
    const { x1, x2, y1, y2 } = boxOf(shape.outline);
    const key = `${face.key} ${[x1, x2, y1, y2, shape.at.x, shape.at.y, size * 100].map((v) => v.toFixed(1)).join(' ')}`;
    return [{ key, face, shape, divided: true, regions, size, frame: frameOn(face, shape.outline, scale), whole: whole.frame }];
  });
  return patches.length > 1 ? patches : [whole];
}
export interface DividedFace {
  face: Face;
  patches: FacePatch[];
  lines: Separator[];
}
/** All faces of a floor in their pieces. */
export function divideFaces(faces: Face[], cuts: WallCut[], scale: number): DividedFace[] {
  const on = linesOn(faces, cuts, scale);
  return faces.map((face) => {
    const lines = on.get(face) ?? [];
    return { face, patches: cutFace(face, lines, scale), lines };
  });
}
export const dividedFaces = (floor: Floor, faces: Face[]) => divideFaces(faces, floor.design.wallCuts ?? [], effectiveScale(floor));

/** How far along a line of sight it meets a piece from the front, in steps of `way`; null when it does not. In meters, as seen from the floor. */
export function hitPatch({ face, regions }: FacePatch, scale: number, eye: Pt & { z: number }, way: Pt & { z: number }): number | null {
  const towards = dot(way, face.normal);
  if (towards > -1e-9) return null;
  const from = { x: eye.x - face.a.x * scale, y: eye.y - face.a.y * scale };
  const t = -dot(from, face.normal) / towards;
  if (t < 0) return null;
  const x = dot({ x: from.x + way.x * t, y: from.y + way.y * t }, wayOf(face)) / scale;
  return isInside(ringsOf(regions), { x, y: (eye.z + way.z * t) / scale }) ? t : null;
}
