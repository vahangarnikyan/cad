import type { Pt, Wall, WallSeg } from '../../types';
import { dist, projectOnSegment } from '../geometry';
import type { Contact, Part } from './joints';
import { SAME, wallSegments } from './model';

/** All distances are in plan units; a reach of 0 snaps to nothing. */

/** The wall segment whose body is nearest to p and within reach, with p projected onto its centerline. */
export function snapToBody(p: Pt, walls: Wall[], reach: number): { seg: WallSeg; pt: Pt } | null {
  let best: { seg: WallSeg; pt: Pt } | null = null;
  let bestGap = Infinity;
  for (const seg of wallSegments(walls)) {
    const { pt, d } = projectOnSegment(p, seg.a, seg.b);
    const gap = d - seg.thickness / 2;
    if (gap > reach || gap >= bestGap) continue;
    bestGap = gap;
    best = { seg, pt };
  }
  return best;
}

/**
 * The spot on the face of the nearest wall, on the side p is on.
 * rot is the direction (degrees) pointing away from the wall, into the room.
 */
export function snapToFace(p: Pt, walls: Wall[], reach: number): { pt: Pt; rot: number } | null {
  const on = snapToBody(p, walls, reach);
  if (!on) return null;
  const { seg, pt } = on;
  const len = dist(seg.a, seg.b) || 1;
  let n = { x: -(seg.b.y - seg.a.y) / len, y: (seg.b.x - seg.a.x) / len };
  if ((p.x - pt.x) * n.x + (p.y - pt.y) * n.y < 0) n = { x: -n.x, y: -n.y };
  return { pt: { x: pt.x + (n.x * seg.thickness) / 2, y: pt.y + (n.y * seg.thickness) / 2 }, rot: (Math.atan2(n.y, n.x) * 180) / Math.PI };
}

/** The segment whose body a wall end already rests on (a T-joint, not a shared corner), if any. */
export function restingOn(end: Pt, others: Wall[]): WallSeg | null {
  const seg = snapToBody(end, others, SAME)?.seg;
  return seg && Math.min(dist(end, seg.a), dist(end, seg.b)) > seg.thickness / 2 ? seg : null;
}

/** The contact that a point grabbed by its given part joins from p. */
export function snapToContact(p: Pt, part: Part, targets: Contact[], reach: number): Contact | null {
  // Middle to middle gets a head start: it is the joint that merges walls.
  const score = (c: Contact) => dist(p, c.p) * (part === 'm' && c.part === 'm' ? 0.6 : 1);
  return targets.filter((c) => dist(p, c.p) < reach).sort((a, b) => score(a) - score(b))[0] ?? null;
}

export type Axis = 'x' | 'y';
export const AXES: Axis[] = ['x', 'y'];

/** Per axis, the contact that p nearly shares its x or y with, however far away it is. The smallest shift wins, then the nearest contact. */
export function alignToContacts(p: Pt, targets: Contact[], reach: number): Record<Axis, Contact | null> {
  const pick = (axis: Axis) => {
    const off = (c: Contact) => Math.abs(c.p[axis] - p[axis]);
    // Corners of one straight wall can differ by a rounding error: that is the same shift.
    const better = (a: Contact, b: Contact) => (Math.abs(off(a) - off(b)) > 1e-3 ? off(a) < off(b) : dist(p, a.p) < dist(p, b.p));
    return targets.reduce<Contact | null>((best, c) => (off(c) < reach && (!best || better(c, best)) ? c : best), null);
  };
  return { x: pick('x'), y: pick('y') };
}

/** Where segment ab reaches the given x or y; null if it does not, or runs almost along that line. */
export function crossingOnSegment(a: Pt, b: Pt, axis: Axis, value: number): Pt | null {
  const run = b[axis] - a[axis];
  if (Math.abs(run) <= 0.1 * dist(a, b)) return null;
  const t = (value - a[axis]) / run;
  return t >= 0 && t <= 1 ? { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) } : null;
}

/** The spot on segment ab level with, or plumb to, neighbour, if it is within reach of p. */
export function squareOnSegment(p: Pt, a: Pt, b: Pt, neighbour: Pt, reach: number): Pt | null {
  const spots: Pt[] = [];
  const add = (t: number) => t >= 0 && t <= 1 && spots.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
  if (b.y !== a.y) add((neighbour.y - a.y) / (b.y - a.y));
  if (b.x !== a.x) add((neighbour.x - a.x) / (b.x - a.x));
  return spots.filter((q) => dist(q, p) < reach && dist(q, neighbour) > reach).sort((q, r) => dist(q, p) - dist(r, p))[0] ?? null;
}

/** Lines p up level with, or plumb to, its neighbours where it nearly is. */
export function alignSquare(p: Pt, neighbours: Pt[], reach: number): Pt {
  const pt = { ...p };
  for (const n of neighbours) {
    const dx = Math.abs(pt.x - n.x);
    const dy = Math.abs(pt.y - n.y);
    if (dy < reach && dy <= dx) pt.y = n.y;
    else if (dx < reach && dx < dy) pt.x = n.x;
  }
  return pt;
}
