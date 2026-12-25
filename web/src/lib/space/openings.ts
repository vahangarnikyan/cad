import type { Floor, Opening, Pt, Pt3, WallSeg } from '../../types';
import { DOOR_RANGE } from '../doors';
import { along as alongSeg, lengthOf } from '../walls/follow';
import { wallSegments } from '../walls/model';
import { findRoom, openingArch, openingHeight, openingSill, placeOpenings, resizeOpening } from '../walls/openings';
import { WINDOW_RANGE } from '../windows';
import { effectiveScale } from '../wiring';

/**
 * Finding, moving and resizing doors and windows in 3D. All in meters and as seen from their floor: x and y as on the plan,
 * z up. Along a wall is measured from the start of its segment.
 */
export interface WallLine {
  seg: WallSeg;
  start: Pt;
  dir: Pt;
  /** To the side that an opening faces without flipSide. */
  normal: Pt;
  length: number;
  depth: number;
}
export interface OpeningSpot extends WallLine {
  opening: Opening;
  from: number;
  to: number;
  sill: number;
  top: number;
  rise: number;
}
export function lineOf(seg: WallSeg, scale: number): WallLine {
  const size = lengthOf(seg) || 1;
  const dir = { x: (seg.b.x - seg.a.x) / size, y: (seg.b.y - seg.a.y) / size };
  return { seg, start: { x: seg.a.x * scale, y: seg.a.y * scale }, dir, normal: { x: -dir.y, y: dir.x }, length: size * scale, depth: seg.thickness * scale };
}
/** Where the openings of a floor are, as drawn: not higher than its ceiling. */
export function openingSpots(floor: Floor, openings = floor.design.openings): OpeningSpot[] {
  const scale = effectiveScale(floor);
  return placeOpenings(openings, floor.design.walls).flatMap((o) => {
    const sill = Math.max(0, openingSill(o.opening));
    const top = Math.min(sill + openingHeight(o.opening), floor.ceiling_height);
    const [from, to] = [o.from * scale, o.to * scale];
    return top - sill > 1e-3 && to - from > 1e-3 ? [{ ...lineOf(o.seg, scale), opening: o.opening, from, to, sill, top, rise: openingArch(o.opening, to - from, top - sill) }] : [];
  });
}
/** A line of sight, as seen along a wall: along it, out of it, and up. */
export function seen({ start, dir, normal }: WallLine, eye: Pt3, way: Pt3) {
  const [x, y] = [eye.x - start.x, eye.y - start.y];
  return { eye: [x * dir.x + y * dir.y, x * normal.x + y * normal.y, eye.z], way: [way.x * dir.x + way.y * dir.y, way.x * normal.x + way.y * normal.y, way.z] };
}
/** How far along a line of sight it enters a box, in steps of `way`; null when it does not. */
export function enter(s: ReturnType<typeof seen>, least: number[], most: number[]): number | null {
  let [near, far] = [0, Infinity];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(s.way[i]) < 1e-12) {
      if (s.eye[i] < least[i] || s.eye[i] > most[i]) return null;
      continue;
    }
    const [a, b] = [(least[i] - s.eye[i]) / s.way[i], (most[i] - s.eye[i]) / s.way[i]];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : null;
}
/** Where an opening is hit: all of it counts, also glass and what is open. */
export const hitOpening = (o: OpeningSpot, eye: Pt3, way: Pt3) => enter(seen(o, eye, way), [o.from, -o.depth / 2, o.sill], [o.to, o.depth / 2, o.top]);

export interface OnWall {
  seg: WallSeg;
  along: number;
  /** Null when the wall is seen from above, where heights cannot be told apart. */
  up: number | null;
  /** The side of the wall that is seen: 1 where its normal points. */
  side: 1 | -1;
}
/** Where a line of sight is on the middle of a wall, also past its ends. level: the height that counts when it is seen from above. */
export function onWall(seg: WallSeg, scale: number, eye: Pt3, way: Pt3, level: number): OnWall | null {
  const s = seen(lineOf(seg, scale), eye, way);
  const side = s.way[1] > 0 ? -1 : 1;
  const flat = Math.abs(s.way[1]) < 0.06 * Math.hypot(...s.way);
  const t = flat ? (level - s.eye[2]) / s.way[2] : -s.eye[1] / s.way[1];
  if (!Number.isFinite(t) || t < 0) return null;
  return { seg, along: s.eye[0] + s.way[0] * t, up: flat ? null : s.eye[2] + s.way[2] * t, side };
}
/** The first wall in a line of sight, as if there were no openings in it, and how far away that is. skip: those that are not shown. */
export function hitWall(floor: Floor, eye: Pt3, way: Pt3, skip?: (seg: WallSeg) => boolean): (OnWall & { t: number }) | null {
  const scale = effectiveScale(floor);
  let best: (OnWall & { t: number }) | null = null;
  for (const seg of wallSegments(floor.design.walls)) {
    if (skip?.(seg)) continue;
    const line = lineOf(seg, scale);
    const s = seen(line, eye, way);
    const t = enter(s, [0, -line.depth / 2, 0], [line.length, line.depth / 2, floor.ceiling_height]);
    if (t === null || (best && t >= best.t)) continue;
    // From above, the top of the wall is hit; its side is the one that is looked at.
    best = { seg, t, along: s.eye[0] + s.way[0] * t, up: s.eye[2] + s.way[2] * t, side: s.way[1] > 0 ? -1 : 1 };
  }
  return best;
}

// ---- moving and resizing
/** What changes in an opening: pos and width in plan units, like there. */
export type OpeningPatch = Partial<Pick<Opening, 'wall' | 'seg' | 'pos' | 'width' | 'height' | 'sill'>>;
export type Edge = 'a' | 'b' | 'top' | 'bottom';
/** Heights and widths go in steps of this, and lines up with other openings from this close. Until it is moved this much, a window keeps its height. */
const STEP = 0.05;
const NEAR = 0.06;
const REST = 0.08;
const exact = (m: number) => Math.round(m * 1000) / 1000;
const stepped = (m: number, free: boolean) => (free ? exact(m) : exact(Math.round(m / STEP) * STEP));
const clamp = (v: number, least: number, most: number) => Math.min(Math.max(v, least), Math.max(least, most));

/** The heights of the other openings of a floor: their sills and tops. */
function levels(floor: Floor, but: string): number[] {
  return floor.design.openings.filter((o) => o.id !== but).flatMap((o) => [openingSill(o), openingSill(o) + openingHeight(o)]).filter((z) => z > 0);
}
const nearest = (z: number, among: number[]) => among.filter((x) => Math.abs(x - z) <= NEAR).sort((a, b) => Math.abs(a - z) - Math.abs(b - z))[0];
/** free: without steps, and without lining up. */
const levelAt = (z: number, among: number[], free: boolean) => (free ? exact(z) : nearest(z, among) ?? stepped(z, false));

/** grip: where it was taken, from its middle and its sill. Null when there is no room for it there. */
export function movedOpening(floor: Floor, o: Opening, to: OnWall, grip: { along: number; up: number }, free = false): OpeningPatch | null {
  const { walls, openings } = floor.design;
  const pos = findRoom(to.seg, walls, openings, (to.along - grip.along) / effectiveScale(floor), o.width, o.id);
  if (pos === null) return null;
  const patch: OpeningPatch = { wall: to.seg.wall.id, seg: to.seg.index, pos };
  if (o.type !== 'window' || to.up === null) return patch;
  const [height, was] = [openingHeight(o), openingSill(o)];
  const want = to.up - grip.up;
  if (!free && Math.abs(want - was) < REST) return patch;
  const others = levels(floor, o.id);
  const [low, high] = [nearest(want, others), nearest(want + height, others)];
  // Lined up with whichever is closer: its sill, or its top.
  const byTop = high !== undefined && (low === undefined || Math.abs(high - height - want) < Math.abs(low - want));
  const sill = !free && byTop ? high! - height : levelAt(want, others, free);
  return { ...patch, sill: exact(clamp(sill, 0, floor.ceiling_height - height)) };
}

const rangeOf = (o: Opening) => (o.type === 'door' ? DOOR_RANGE : o.type === 'window' ? WINDOW_RANGE : { width: [0.2, 20], height: [0.5, 6] });
/** Brings one edge to a spot on its wall; the opposite one stays. */
export function resizedOpening(floor: Floor, o: Opening, edge: Edge, to: OnWall, free = false): OpeningPatch | null {
  const { walls, openings } = floor.design;
  const scale = effectiveScale(floor);
  const at = placeOpenings([o], walls)[0];
  if (!at) return null;
  const { width, height } = rangeOf(o);
  if (edge === 'a' || edge === 'b') {
    const [fixed, way] = edge === 'a' ? [at.to, -1] : [at.from, 1];
    const wide = clamp(stepped((to.along - fixed * scale) * way, free), width[0], width[1]);
    return resizeOpening(at, edge, alongSeg(at.seg, clamp(fixed + (way * wide) / scale, 0, lengthOf(at.seg))), walls, openings, width[0] / scale);
  }
  if (to.up === null) return null;
  const sill = openingSill(o);
  const top = sill + openingHeight(o);
  const level = levelAt(to.up, levels(floor, o.id), free);
  if (edge === 'top') return { height: exact(clamp(level, sill + height[0], Math.min(floor.ceiling_height, sill + height[1])) - sill) };
  if (o.type !== 'window') return null;
  const low = clamp(level, Math.max(0, top - height[1]), top - height[0]);
  return { sill: exact(low), height: exact(top - low) };
}
/** A new opening where a wall is pointed at; null when there is no room for it. width in meters. */
export function newOpeningAt(floor: Floor, type: Opening['type'], to: OnWall, width: number, height: number): Omit<Opening, 'id'> | null {
  const scale = effectiveScale(floor);
  const pos = findRoom(to.seg, floor.design.walls, floor.design.openings, to.along / scale, width / scale);
  if (pos === null) return null;
  const o = { type, wall: to.seg.wall.id, seg: to.seg.index, pos, width: width / scale, flipSide: to.side < 0 };
  // One that is too high for its usual place goes lower.
  const over = type === 'window' ? openingSill(o as Opening) + height - floor.ceiling_height : 0;
  return over > 0 ? { ...o, sill: exact(Math.max(0, openingSill(o as Opening) - over)) } : o;
}
/** From an opening to the ends of its wall, measured as in the sidebar. */
export const gapsBeside = (o: OpeningSpot) => [{ from: 0, to: o.from }, { from: o.to, to: o.length }].filter((g) => g.to - g.from > 1e-3);
/** A point of a wall in space. out: this far from its middle, to the side of its normal. */
export const wallPoint = ({ start, dir, normal }: WallLine, along: number, up: number, out = 0): Pt3 => ({ x: start.x + dir.x * along + normal.x * out, y: start.y + dir.y * along + normal.y * out, z: up });
