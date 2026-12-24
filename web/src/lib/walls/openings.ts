import type { Opening, Pt, Wall, WallSeg } from '../../types';
import { dist, projectOnSegment, uid } from '../geometry';
import type { FollowSegment } from './edit';
import { along, clamp, lengthOf, placeFollower, segmentLookup, usableRange } from './follow';
import { wallSegments } from './model';

/** Meters. */
export const OPENING_DEFAULTS = {
  door: { width: 0.9, height: 2.1, sill: 0, frame: 0.05 },
  window: { width: 1.2, height: 1.4, sill: 0.9 },
  roller: { width: 2.5, height: 2.2, sill: 0 },
};
export const openingHeight = (o: Opening) => o.height ?? OPENING_DEFAULTS[o.type].height;
export const openingSill = (o: Opening) => (o.type !== 'window' ? 0 : o.sill ?? OPENING_DEFAULTS.window.sill);
/** How much higher the middle of its top is than the ends, in meters. width, height: as drawn, if that differs. */
export const openingArch = (o: Opening, width: number, height = openingHeight(o)) => (o.type === 'window' && o.arch ? Math.max(0, Math.min(o.arch, width / 2, height - 0.05)) : 0);
/**
 * Width of the frame at each side of a door, in plan units; at most a quarter of the opening, so that a leaf is left.
 * scale: meters per plan unit. width: the opening as drawn, if that differs.
 */
export const doorFrame = (o: Opening, scale: number, width = o.width) => (o.type === 'door' ? Math.min((o.frame ?? OPENING_DEFAULTS.door.frame) / scale, width / 4) : 0);

// ---- where an opening is
export interface PlacedOpening {
  opening: Opening;
  seg: WallSeg;
  /** Its edges and middle on the wall's centerline. */
  a: Pt;
  b: Pt;
  mid: Pt;
  /** From the segment's start to each edge. */
  from: number;
  to: number;
  /** Width as drawn: less than opening.width where the wall is too short for it. */
  width: number;
}

/** Distance from the segment's start to the spot nearest to p. */
export const positionOn = (s: { a: Pt; b: Pt }, p: Pt) => dist(s.a, projectOnSegment(p, s.a, s.b).pt);
function place(opening: Opening, seg: WallSeg): PlacedOpening {
  const len = lengthOf(seg);
  const width = Math.min(opening.width, len);
  const pos = clamp(opening.pos, width / 2, len - width / 2);
  const from = pos - width / 2;
  const to = pos + width / 2;
  return { opening, seg, a: along(seg, from), b: along(seg, to), mid: along(seg, pos), from, to, width };
}
/** Openings whose wall no longer exists are left out. */
export function placeOpenings(openings: Opening[], walls: Wall[]): PlacedOpening[] {
  const segs = segmentLookup(walls);
  return openings.flatMap((o) => {
    const seg = segs(o.wall, o.seg);
    return seg ? [place(o, seg)] : [];
  });
}

// ---- fitting openings next to each other
/** The stretches of a segment without openings, in order. ignore: the opening being moved. */
function freeStretches(seg: WallSeg, walls: Wall[], openings: Opening[], ignore?: string): [number, number][] {
  const taken = openings
    .filter((o) => o.id !== ignore && o.wall === seg.wall.id && o.seg === seg.index)
    .map((o) => place(o, seg))
    .sort((a, b) => a.from - b.from);
  const [start, end] = usableRange(seg, walls);
  const out: [number, number][] = [];
  let at = start;
  for (const t of taken) {
    if (t.from > at) out.push([at, Math.min(t.from, end)]);
    at = Math.max(at, t.to);
  }
  if (at < end) out.push([at, end]);
  return out;
}
/** The position nearest to pos where an opening of this width fits, or null. */
export function findRoom(seg: WallSeg, walls: Wall[], openings: Opening[], pos: number, width: number, ignore?: string): number | null {
  const spots = freeStretches(seg, walls, openings, ignore)
    .filter(([from, to]) => to - from >= width - 1e-6)
    .map(([from, to]) => clamp(pos, from + width / 2, Math.max(from + width / 2, to - width / 2)));
  return spots.sort((a, b) => Math.abs(a - pos) - Math.abs(b - pos))[0] ?? null;
}
/** Moves one edge of an opening to the spot nearest to p; the other edge stays. */
export function resizeOpening(o: PlacedOpening, edge: 'a' | 'b', p: Pt, walls: Wall[], openings: Opening[], minWidth: number): { pos: number; width: number } {
  const middle = (o.from + o.to) / 2;
  const free = freeStretches(o.seg, walls, openings, o.opening.id).find(([from, to]) => from <= middle && middle <= to) ?? [o.from, o.to];
  const at = positionOn(o.seg, p);
  const from = edge === 'a' ? Math.min(Math.max(at, Math.min(free[0], o.from)), o.to - minWidth) : o.from;
  const to = edge === 'b' ? Math.max(Math.min(at, Math.max(free[1], o.to)), o.from + minWidth) : o.to;
  return { pos: (from + to) / 2, width: to - from };
}

// ---- following walls
/** The openings after their walls changed. Those whose segment was removed are gone. */
export function carryOpenings(openings: Opening[], before: Wall[], after: Wall[], follow?: FollowSegment): Opening[] {
  const find = placeFollower(before, after, follow);
  return openings.flatMap((o) => {
    const at = find(o.wall, o.seg, o.pos);
    if (!at) return [];
    const len = lengthOf(at.seg);
    const pos = o.width >= len ? len / 2 : clamp(at.pos, o.width / 2, len - o.width / 2);
    const next: Opening = { ...o, wall: at.seg.wall.id, seg: at.seg.index, pos };
    // Seen along a reversed wall, both sides have swapped: flip it so that it looks the same.
    if (at.flipped) Object.assign(next, { flipSide: !o.flipSide, ...(o.type !== 'window' && { flipHinge: !o.flipHinge }) });
    return [next];
  });
}

// ---- openings given as two points on the plan (AI detection, and designs saved before openings belonged to walls)
export interface LooseOpening {
  id?: string;
  type: Opening['type'];
  a: Pt;
  b: Pt;
}
export const isLoose = (o: unknown): o is LooseOpening => !!o && typeof o === 'object' && 'a' in o && 'b' in o && !('wall' in o);

/** Puts each opening in the nearest wall that runs the same way, or else in the nearest wall. */
export function attachOpenings(loose: LooseOpening[], walls: Wall[]): Opening[] {
  const segs = wallSegments(walls);
  return loose.flatMap((o) => {
    const mid = { x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 };
    const width = dist(o.a, o.b);
    const near = segs
      .map((seg) => {
        const sin = Math.abs((o.b.x - o.a.x) * (seg.b.y - seg.a.y) - (o.b.y - o.a.y) * (seg.b.x - seg.a.x)) / (width * lengthOf(seg) || 1);
        return { seg, askew: sin > 0.35, d: projectOnSegment(mid, seg.a, seg.b).d };
      })
      .sort((x, y) => Number(x.askew) - Number(y.askew) || x.d - y.d)[0];
    return near && width > 0 ? [{ id: o.id ?? uid(), type: o.type, wall: near.seg.wall.id, seg: near.seg.index, pos: positionOn(near.seg, mid), width }] : [];
  });
}
