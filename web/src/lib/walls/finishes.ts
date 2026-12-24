import type { Finish, Look, Pt, Wall } from '../../types';
import { uid } from '../geometry';
import type { FollowSegment } from './edit';
import type { Face } from './faces';
import { clamp, lengthOf, placeFollower, segmentLookup } from './follow';

/**
 * Colors and textures of wall faces. Faces are worked out anew from the walls all the time, so a finish is not tied to
 * one, but to a place on a side of a wall, as doors and sockets are. The face at that place wears it.
 */

const sub = (p: Pt, q: Pt): Pt => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: Pt, q: Pt) => p.x * q.x + p.y * q.y;
type Side = Finish['side'];
/** The side of a wall that points along n: 1 for that of its normal (-dy, dx). */
const sideOf = (s: { a: Pt; b: Pt }, n: Pt): Side => (dot({ x: -(s.b.y - s.a.y), y: s.b.x - s.a.x }, n) > 0 ? 1 : -1);

/** The finish of each face, by the key of the face. When there are several for one, the first at a place in it counts. */
export function finishesOn(faces: Face[], finishes: Finish[]): Map<string, Finish> {
  const out = new Map<string, Finish>();
  const near: { key: string; finish: Finish; off: number }[] = [];
  for (const finish of finishes) {
    let best: { key: string; off: number } | null = null;
    for (const face of faces) {
      const seg = face.segs.find((s) => s.wall.id === finish.wall && s.index === finish.seg);
      if (!seg || sideOf(seg, face.normal) !== finish.side) continue;
      const len = lengthOf(seg) || 1;
      const dir = { x: (seg.b.x - seg.a.x) / len, y: (seg.b.y - seg.a.y) / len };
      const ends = [dot(sub(face.a, seg.a), dir), dot(sub(face.b, seg.a), dir)];
      const off = Math.max(0, Math.min(...ends) - finish.pos, finish.pos - Math.max(...ends));
      if (!best || off < best.off) best = { key: face.key, off };
    }
    if (best) near.push({ ...best, finish });
  }
  // A wall that was put right at the place leaves it in no face: then the nearest one has it, unless that has its own.
  for (const { key, finish } of near.sort((a, b) => Number(a.off > 0) - Number(b.off > 0))) if (!out.has(key)) out.set(key, finish);
  return out;
}

/** The place that ties a finish to a face: in the middle of the wall it is most on. */
export function placeOn(face: Face): Pick<Finish, 'wall' | 'seg' | 'side' | 'pos'> {
  const [seg] = face.segs;
  const len = lengthOf(seg) || 1;
  const dir = { x: (seg.b.x - seg.a.x) / len, y: (seg.b.y - seg.a.y) / len };
  const ends = [dot(sub(face.a, seg.a), dir), dot(sub(face.b, seg.a), dir)].map((d) => clamp(d, 0, len));
  return { wall: seg.wall.id, seg: seg.index, side: sideOf(seg, face.normal), pos: (ends[0] + ends[1]) / 2 };
}

/** The finishes with these faces done in another way, or in none. faces: all of the floor. */
export function withFinish(finishes: Finish[], faces: Face[], on: Face[], look: Look | null): Finish[] {
  const now = finishesOn(faces, finishes);
  // Only what is seen somewhere is kept: a finish behind another one would show up when that is removed.
  const kept = new Set([...now].filter(([key]) => !on.some((f) => f.key === key)).map(([, finish]) => finish));
  const added = look ? on.map((face): Finish => ({ id: uid(), ...placeOn(face), ...(look.color && { color: look.color }), ...(look.texture && { texture: { ...look.texture } }) })) : [];
  return [...finishes.filter((f) => kept.has(f)), ...added];
}

/** The finishes after their walls changed. Those whose segment was removed are gone; those on columns stay. */
export function carryFinishes(finishes: Finish[], before: Wall[], after: Wall[], follow?: FollowSegment): Finish[] {
  if (!finishes.length) return finishes;
  const find = placeFollower(before, after, follow);
  const was = segmentLookup(before);
  const walls = new Set(before.map((w) => w.id));
  return finishes.flatMap((f) => {
    if (!walls.has(f.wall)) return [f];
    const at = was(f.wall, f.seg) && find(f.wall, f.seg, f.pos);
    if (!at) return [];
    return [{ ...f, wall: at.seg.wall.id, seg: at.seg.index, pos: clamp(at.pos, 0, lengthOf(at.seg)), side: (at.flipped ? -f.side : f.side) as Side }];
  });
}
