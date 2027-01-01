import type { Finish, Look, Wall } from '../../types';
import { uid } from '../geometry';
import type { FollowSegment } from './edit';
import { clamp, lengthOf, placeFollower, segmentLookup } from './follow';
import { alongFace, placeAlong, type FacePatch } from './patches';

/**
 * Colors and textures of wall faces, and of the pieces that cuts make of them. Faces are worked out anew from the walls
 * all the time, so a finish is not tied to one, but to a place on a side of a wall, as doors and sockets are. The piece at
 * that place wears it.
 */

const lookOf = ({ color, texture }: Look): Look => ({ ...(color && { color }), ...(texture && { texture: { ...texture } }) });

/** The finish of each piece, by its key. When there are several for one, the first at a place in it counts. */
export function finishesOn(patches: FacePatch[], finishes: Finish[]): Map<string, Finish> {
  const out = new Map<string, Finish>();
  const near: { key: string; finish: Finish; off: number }[] = [];
  const scales = new Map(patches.map((p) => [p, p.rect.to > p.rect.from ? lengthOf(p.side) / (p.rect.to - p.rect.from) : 1]));
  for (const finish of finishes) {
    let best: { key: string; off: number } | null = null;
    for (const patch of patches) {
      const at = alongFace(patch.face, finish);
      if (at === null) continue;
      const { from, to, bottom, top } = patch.rect;
      const perMeter = scales.get(patch)!;
      const side = Math.max(0, from * perMeter - at, at - to * perMeter);
      const up = finish.height === undefined ? 0 : Math.max(0, bottom - finish.height, finish.height - top) * perMeter;
      const off = Math.hypot(side, up);
      if (!best || off < best.off - 1e-9) best = { key: patch.key, off };
    }
    if (best) near.push({ ...best, finish });
  }
  // A wall that was put right at the place leaves it in no face: then the nearest one has it, unless that has its own.
  for (const { key, finish } of near.sort((a, b) => Number(a.off > 1e-6) - Number(b.off > 1e-6))) if (!out.has(key)) out.set(key, finish);
  return out;
}

/** The place that ties a finish to a piece: in the middle of it, or of the wall that it is most on. */
export function placeOn({ face, rect, divided, side }: FacePatch): Pick<Finish, 'wall' | 'seg' | 'side' | 'pos' | 'height'> {
  if (divided) return { ...placeAlong(face, ((rect.from + rect.to) / 2) * (lengthOf(side) / (rect.to - rect.from))), height: (rect.bottom + rect.top) / 2 };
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
  return after.flatMap((patch) => {
    if (same.has(patch.key)) return worn.get(patch.key) ?? [];
    let from: FacePatch | null = null;
    let most = 0;
    for (const old of before) {
      if (old.face.key !== patch.face.key) continue;
      const [a, b] = [old.rect, patch.rect];
      const shared = Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from)) * Math.max(0, Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom));
      if (shared > most) [most, from] = [shared, old];
    }
    const finish = from && worn.get(from.key);
    if (!finish) return [];
    // The other faces that it is on, if any, keep it.
    const id = taken.has(finish.id) ? uid() : finish.id;
    taken.add(id);
    return [finishOn(patch, finish, id)];
  });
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
