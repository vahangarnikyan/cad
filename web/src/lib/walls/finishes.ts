import type { Finish, Look, Wall } from '../../types';
import { uid } from '../geometry';
import type { FollowSegment } from './edit';
import { projectOnSegment } from '../geometry';
import { common, edgesOf, isInside, sizeOf } from '../regions';
import { clamp, lengthOf, placeFollower, segmentLookup } from './follow';
import { alongFace, placeAlong, type FacePatch } from './patches';

/**
 * Colors and textures of wall faces, and of the pieces that cuts make of them. Faces are worked out anew from the walls
 * all the time, so a finish is not tied to one, but to a place on a side of a wall, as doors and sockets are. The piece at
 * that place wears it.
 */

const lookOf = ({ color, texture }: Look): Look => ({ ...(color && { color }), ...(texture && { texture: { ...texture } }) });

/** How far a place on its face is from a piece, in plan units; 0 within it. height: in meters; without it, only how far to the side. */
function distanceTo({ shape, divided, frame: { scale } }: FacePatch, x: number, height?: number): number {
  const xs = shape.outline.map((p) => p.x);
  const side = Math.max(0, Math.min(...xs) - x, x - Math.max(...xs));
  if (height === undefined || !divided) return side;
  const p = { x, y: height / scale };
  const rings = [shape.outline, ...shape.holes];
  return isInside(rings, p) ? 0 : Math.min(...edgesOf(rings).map(([a, b]) => projectOnSegment(p, a, b).d));
}

/** The finish of each piece, by its key. When there are several for one, the first at a place in it counts. */
export function finishesOn(patches: FacePatch[], finishes: Finish[]): Map<string, Finish> {
  const out = new Map<string, Finish>();
  const near: { key: string; finish: Finish; off: number }[] = [];
  for (const finish of finishes) {
    let best: { key: string; off: number } | null = null;
    for (const patch of patches) {
      const at = alongFace(patch.face, finish);
      if (at === null) continue;
      const off = distanceTo(patch, at, finish.height);
      if (!best || off < best.off - 1e-9) best = { key: patch.key, off };
    }
    if (best) near.push({ ...best, finish });
  }
  // A wall that was put right at the place leaves it in no face: then the nearest one has it, unless that has its own.
  for (const { key, finish } of near.sort((a, b) => Number(a.off > 1e-6) - Number(b.off > 1e-6))) if (!out.has(key)) out.set(key, finish);
  return out;
}

/** The place that ties a finish to a piece: in the middle of it, or of the wall that it is most on. */
export function placeOn({ face, shape, divided, frame }: FacePatch): Pick<Finish, 'wall' | 'seg' | 'side' | 'pos' | 'height'> {
  if (divided) return { ...placeAlong(face, shape.at.x), height: shape.at.y * frame.scale };
  const [seg] = face.segs;
  const len = lengthOf(seg) || 1;
  const dir = { x: (seg.b.x - seg.a.x) / len, y: (seg.b.y - seg.a.y) / len };
  const ends = [face.a, face.b].map((p) => clamp((p.x - seg.a.x) * dir.x + (p.y - seg.a.y) * dir.y, 0, len));
  const pos = (ends[0] + ends[1]) / 2;
  const { side: way } = placeAlong({ ...face, segs: [seg] }, 0);
  return { wall: seg.wall.id, seg: seg.index, side: way, pos };
}
export const finishOn = (patch: FacePatch, look: Look, id: string = uid()): Finish => ({ id, ...placeOn(patch), ...lookOf(look) });

/** The finishes with these pieces done in another way, or in none. patches: all of the floor. */
export function withFinish(finishes: Finish[], patches: FacePatch[], on: FacePatch[], look: Look | null): Finish[] {
  const now = finishesOn(patches, finishes);
  // Only what is seen somewhere is kept: a finish behind another one would show up when that is removed.
  const kept = new Set([...now].filter(([key]) => !on.some((p) => p.key === key)).map(([, finish]) => finish));
  const added = look ? on.map((patch) => finishOn(patch, look)) : [];
  return [...finishes.filter((f) => kept.has(f)), ...added];
}

/** The finishes after the cuts changed, on the same faces: each piece wears what most of it wore before. */
export function recutFinishes(finishes: Finish[], before: FacePatch[], after: FacePatch[]): Finish[] {
  const worn = finishesOn(before, finishes);
  const taken = new Set<string>();
  const same = new Set(before.map((p) => p.key));
  const order = new Map(finishes.map((f, i) => [f, i]));
  const out = after.flatMap((patch): { finish: Finish; rank: number }[] => {
    const own = same.has(patch.key) && worn.get(patch.key);
    if (own) return [{ finish: own, rank: order.get(own)! }];
    if (same.has(patch.key)) return [];
    let from: FacePatch | null = null;
    let most = 0;
    for (const old of before) {
      if (old.face.key !== patch.face.key) continue;
      const shared = sizeOf(common([old.shape], [patch.shape]));
      if (shared > most) [most, from] = [shared, old];
    }
    const finish = from && worn.get(from.key);
    if (!finish) return [];
    // The other faces that it is on, if any, keep it.
    const id = taken.has(finish.id) ? uid() : finish.id;
    taken.add(id);
    return [{ finish: finishOn(patch, finish, id), rank: order.get(finish)! }];
  });
  // Which one was changed last still counts.
  return out.sort((a, b) => a.rank - b.rank).map((x) => x.finish);
}

/** What is tied to a side of a wall, after the walls changed. What was on a segment that was removed is gone; on columns it stays. */
export function carryFinishes<T extends Pick<Finish, 'wall' | 'seg' | 'side' | 'pos'>>(list: T[], before: Wall[], after: Wall[], follow?: FollowSegment): T[] {
  if (!list.length) return list;
  const find = placeFollower(before, after, follow);
  const was = segmentLookup(before);
  const walls = new Set(before.map((w) => w.id));
  return list.flatMap((f) => {
    if (!walls.has(f.wall)) return [f];
    const at = was(f.wall, f.seg) && find(f.wall, f.seg, f.pos);
    if (!at) return [];
    return [{ ...f, wall: at.seg.wall.id, seg: at.seg.index, pos: clamp(at.pos, 0, lengthOf(at.seg)), side: (at.flipped ? -f.side : f.side) as Finish['side'] }];
  });
}
