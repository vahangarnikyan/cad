import type { Pt, Wall, WallSeg } from '../../types';
import { dist } from '../geometry';
import type { FollowSegment } from './edit';
import { SAME, wallSegments } from './model';

/** Places along a wall segment, as distances from its start, and where they go when the walls change. */

export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
export const lengthOf = (s: { a: Pt; b: Pt }) => dist(s.a, s.b);
export const along = (s: { a: Pt; b: Pt }, d: number): Pt => {
  const t = d / (lengthOf(s) || 1);
  return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
};
const segKey = (id: string, seg: number) => id + ':' + seg;
export function segmentLookup(walls: Wall[]) {
  const segs = new Map(wallSegments(walls).map((s) => [segKey(s.wall.id, s.index), s]));
  return (id: string, seg: number) => segs.get(segKey(id, seg));
}

/** The part of a segment that is free for use: up to the faces of the walls it meets at its ends. */
export function usableRange(seg: WallSeg, walls: Wall[]): [number, number] {
  const len = lengthOf(seg);
  const dir = { x: (seg.b.x - seg.a.x) / (len || 1), y: (seg.b.y - seg.a.y) / (len || 1) };
  const inset = (p: Pt) => {
    let most = 0;
    for (const o of wallSegments(walls)) {
      if ((o.wall.id === seg.wall.id && o.index === seg.index) || (dist(o.a, p) >= SAME && dist(o.b, p) >= SAME)) continue;
      const cross = Math.abs(dir.x * (o.b.y - o.a.y) - dir.y * (o.b.x - o.a.x)) / (lengthOf(o) || 1);
      if (cross > 0.3) most = Math.max(most, o.thickness / 2);
    }
    return most;
  };
  const from = inset(seg.a);
  const to = len - inset(seg.b);
  return from < to ? [from, to] : [0, len];
}

/**
 * Tells where a place on a segment is after the walls changed. It keeps its distance from the end of
 * the segment that stayed; when both ends moved, the one that moved less counts for more.
 * follow: where each old segment went, for edits that cut, join or renumber walls.
 * The answer is null when the segment is gone. pos may lie beyond the segment's ends if it got shorter.
 * flipped: the wall now runs the other way, so its left and right side have swapped.
 */
export function placeFollower(before: Wall[], after: Wall[], follow: FollowSegment = (id, idx) => ({ id, idx, flipped: false })) {
  const was = segmentLookup(before);
  const is = segmentLookup(after);
  return (id: string, index: number, pos: number): { seg: WallSeg; pos: number; flipped: boolean } | null => {
    const old = was(id, index);
    const to = follow(id, index);
    const seg = to && is(to.id, to.idx);
    if (!old || !seg) return null;
    const { flipped } = to;
    const movedA = dist(old.a, flipped ? seg.b : seg.a);
    const movedB = dist(old.b, flipped ? seg.a : seg.b);
    const len = lengthOf(seg);
    const share = movedA + movedB > 0 ? movedA / (movedA + movedB) : 0;
    const now = pos + (len - lengthOf(old)) * share;
    return { seg, pos: flipped ? len - now : now, flipped };
  };
}
