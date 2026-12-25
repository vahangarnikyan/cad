import type { Pt } from '../../types';
import type { DoorShape } from '../doors';

/**
 * How the leaves of a door move when it opens. In meters: x along the door and y out of the wall, to the side that it opens
 * to, as in its Plates. Angles are in radians, from x towards y.
 */
export type LeafMove =
  | { kind: 'shift'; by: number }
  /** Around a hinge. */
  | { kind: 'turn'; hinge: Pt; angle: number }
  /** Back again at the end of another leaf, that turns around a hinge itself. */
  | { kind: 'fold'; hinge: Pt; joint: Pt; angle: number };
/** It is turned around `from`, and that point is brought to `to`. */
export interface LeafPose {
  from: Pt;
  to: Pt;
  angle: number;
}
const RIGHT = Math.PI / 2;
/** Folded panels stay a little apart. */
const FOLDED = (84 * Math.PI) / 180;

/** For each leaf of a shape; null for those that are fixed. plane: where their middle is. thick: half of what they are. */
export function leafMoves({ leaves, arch }: Pick<DoorShape, 'leaves' | 'arch'>, mirrored: boolean, plane: number, thick: number): (LeafMove | null)[] {
  const moves = leaves.map((l): LeafMove | null => {
    if (l.hinge) return { kind: 'turn', hinge: { x: l.hinge === 'left' ? l.box.x1 : l.box.x2, y: plane + thick }, angle: l.hinge === 'left' ? RIGHT : -RIGHT };
    if (!l.slides) return null;
    if (!l.folds) {
      // Past a fixed panel it goes until it is in front of that; else out of the opening.
      const fixed = leaves.find((x) => x !== l && !x.slides);
      return { kind: 'shift', by: fixed ? fixed.box.x1 - l.box.x1 : l.slides * (l.box.x2 - l.box.x1) };
    }
    const own = leaves.filter((x) => x.folds && x.slides === l.slides);
    const first = l.slides < 0 ? own[0] : own[own.length - 1];
    const left = l.slides < 0;
    const hinge = { x: left ? first.box.x1 : first.box.x2, y: plane + thick };
    const angle = left ? FOLDED : -FOLDED;
    return l === first ? { kind: 'turn', hinge, angle } : { kind: 'fold', hinge, joint: { x: left ? first.box.x2 : first.box.x1, y: plane - thick }, angle };
  });
  if (!mirrored) return moves;
  const turned = (p: Pt) => ({ x: arch.width - p.x, y: p.y });
  return moves.map((m) => (!m ? null : m.kind === 'shift' ? { ...m, by: -m.by } : m.kind === 'turn' ? { ...m, hinge: turned(m.hinge), angle: -m.angle } : { ...m, hinge: turned(m.hinge), joint: turned(m.joint), angle: -m.angle }));
}
const around = (p: Pt, c: Pt, angle: number): Pt => {
  const [x, y] = [p.x - c.x, p.y - c.y];
  return { x: c.x + x * Math.cos(angle) - y * Math.sin(angle), y: c.y + x * Math.sin(angle) + y * Math.cos(angle) };
};
/** open: from 0, closed, to 1. */
export function leafPose(m: LeafMove, open: number): LeafPose {
  if (m.kind === 'shift') return { from: { x: 0, y: 0 }, to: { x: m.by * open, y: 0 }, angle: 0 };
  if (m.kind === 'turn') return { from: m.hinge, to: m.hinge, angle: m.angle * open };
  return { from: m.joint, to: around(m.joint, m.hinge, m.angle * open), angle: -m.angle * open };
}
/** Where a point of a leaf is then. */
export const posed = (p: Pt, { from, to, angle }: LeafPose): Pt => {
  const q = around(p, from, angle);
  return { x: q.x + to.x - from.x, y: q.y + to.y - from.y };
};
