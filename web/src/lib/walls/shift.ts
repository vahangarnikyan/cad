import type { Pt, Wall, WallSeg } from '../../types';
import { dist, projectOnSegment } from '../geometry';
import { SAME, wallSegments, type Vertex } from './model';
import type { Axis } from './snapping';
import { connectedNodes, findTies } from './ties';

/** Walls that are less than half a degree off count as level or upright. */
const SQUARE = Math.sin(Math.PI / 360);

const across = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');
type Line = { a: Pt; b: Pt };
/** Whether a line runs in the direction of this axis. */
export const runsAlong = ({ a, b }: Line, axis: Axis) => Math.abs(b[across(axis)] - a[across(axis)]) <= SQUARE * dist(a, b);

export type Shift = { walls: Wall[]; /** Half the thickness of the walls that moved. */ half: number } | { error: string };
const ERRORS = {
  angled: 'A wall at an angle is joined to this one, so it cannot be moved this way.',
  blocked: 'There is another wall in the way.',
  short: 'A wall that is joined to this one would become too short.',
  loose: 'Walls that are joined here would come apart.',
};

type Range = [number, number];
type Box = Record<Axis, Range>;
/** Whether any part of a line is inside a box. */
function enters({ a, b }: Line, box: Box): boolean {
  let [from, to] = [0, 1];
  for (const axis of ['x', 'y'] as const) {
    const [lo, hi] = box[axis];
    const d = b[axis] - a[axis];
    if (lo >= hi) return false;
    if (Math.abs(d) < 1e-9) {
      if (a[axis] <= lo || a[axis] >= hi) return false;
      continue;
    }
    const [s, t] = [(lo - a[axis]) / d, (hi - a[axis]) / d];
    from = Math.max(from, Math.min(s, t));
    to = Math.min(to, Math.max(s, t));
  }
  return from < to;
}
const sorted = (a: number, b: number): Range => (a < b ? [a, b] : [b, a]);

const key = (v: Vertex) => v.id + ':' + v.idx;
const endsOf = (s: WallSeg): [Vertex, Vertex] => [{ id: s.wall.id, idx: s.index }, { id: s.wall.id, idx: s.index + 1 }];
const touches = (p: Pt, s: WallSeg) => projectOnSegment(p, s.a, s.b).d <= s.thickness / 2 + SAME;

/** The points that move along with a segment that is moved sideways, and the segments that do so as a whole. */
function runOf(start: WallSeg, segs: WallSeg[], walls: Wall[], axis: Axis) {
  const ties = findTies(walls);
  const moving = new Set<string>();
  const run = new Set<WallSeg>();
  const vertices = walls.flatMap((w) => w.points.map((p, idx) => ({ id: w.id, idx, p })));
  const segsAt = (v: Vertex) => segs.filter((s) => endsOf(s).some((e) => key(e) === key(v)));
  const queue = [start];
  const move = (v: Vertex) => {
    for (const x of connectedNodes(ties, v).flat()) {
      if (moving.has(key(x))) continue;
      moving.add(key(x));
      for (const s of segsAt(x)) if (runsAlong(s, across(axis))) queue.push(s);
    }
  };
  for (const seg of queue) {
    if (run.has(seg)) continue;
    run.add(seg);
    endsOf(seg).forEach(move);
    // Not connected, but ending in this wall, or so close to its end that the two form a corner.
    for (const v of vertices) if (!moving.has(key(v)) && (touches(v.p, seg) || segsAt(v).some((s) => [seg.a, seg.b].some((p) => dist(p, v.p) <= s.thickness / 2 + SAME)))) move(v);
  }
  return { moving, run };
}

/**
 * Moves a wall sideways along an axis, together with the walls that continue it in the same line. Walls that end at it or
 * in it become longer or shorter. Tells why when that is not possible without changing how the walls meet.
 */
export function shiftWall(walls: Wall[], { id, idx }: Vertex, axis: Axis, by: number): Shift {
  const segs = wallSegments(walls);
  const start = segs.find((s) => s.wall.id === id && s.index === idx);
  if (!start || !runsAlong(start, across(axis))) return { error: ERRORS.angled };
  const { moving, run } = runOf(start, segs, walls, axis);
  const next = walls.map((w) => ({ ...w, points: w.points.map((p, i) => (moving.has(key({ id: w.id, idx: i })) ? { ...p, [axis]: p[axis] + by } : p)) }));
  const after = wallSegments(next);
  const half = Math.max(...[...run].map((s) => s.thickness)) / 2;

  const movingEnds = segs.map((s) => endsOf(s).filter((v) => moving.has(key(v))).length);
  const fixed = segs.filter((_, i) => movingEnds[i] === 0);
  for (const [i, s] of segs.entries()) {
    if (movingEnds[i] !== 1) continue;
    if (!runsAlong(s, axis)) return { error: ERRORS.angled };
    const [was, is] = [s.b[axis] - s.a[axis], after[i].b[axis] - after[i].a[axis]];
    if (is * Math.sign(was) <= half + SAME && Math.abs(is) < Math.abs(was) + SAME) return { error: ERRORS.short };
    if (is * was < 0) return { error: ERRORS.short };
  }

  const side = across(axis);
  const sign = Math.sign(by);
  /** What a stretch of wall passes over on its way. u: where its line was. v: from where to where it runs. */
  const inTheWay = (u: number, v: Range, reach: number, other: WallSeg) => {
    const thick = ((other.thickness / 2) * Math.abs(other.b[side] - other.a[side])) / (dist(other.a, other.b) || 1);
    const path = { [axis]: sorted(u, u + by + sign * (reach + thick - SAME)), [side]: [v[0] + SAME, v[1] - SAME] } as Box;
    if (!enters(other, path)) return false;
    // Walls that it already crosses or ends at are no obstacle, but one next to it is.
    const room = other.thickness / 2 + SAME;
    const own = { [axis]: [u - half - SAME, u + half + SAME], [side]: [v[0] - room, v[1] + room] } as Box;
    return runsAlong(other, side) || !enters(other, own);
  };
  for (const s of run) {
    const u = (s.a[axis] + s.b[axis]) / 2;
    if (fixed.some((o) => inTheWay(u, sorted(s.a[side], s.b[side]), s.thickness / 2, o))) return { error: ERRORS.blocked };
  }
  for (const [i, s] of segs.entries()) {
    if (movingEnds[i] !== 1) continue;
    const [end, far] = moving.has(key(endsOf(s)[0])) ? [s.a, s.b] : [s.b, s.a];
    if ((end[axis] - far[axis]) * by <= 0) continue;
    if (fixed.some((o) => inTheWay(end[axis], [end[side] - s.thickness / 2, end[side] + s.thickness / 2], 0, o))) return { error: ERRORS.blocked };
  }

  // Whatever ended in a wall still has to.
  for (const [w, wall] of walls.entries())
    for (const [i, p] of wall.points.entries())
      for (const [j, s] of segs.entries()) {
        if (s.wall.id === wall.id && (s.index === i || s.index === i - 1)) continue;
        if (touches(p, s) && !touches(next[w].points[i], after[j])) return { error: ERRORS.loose };
      }
  // The same for walls that cross it.
  for (const s of run) {
    const v = sorted(s.a[side], s.b[side]);
    const body = (u: number): Box => ({ [axis]: [u - s.thickness / 2 - SAME, u + s.thickness / 2 + SAME], [side]: v }) as Box;
    const u = (s.a[axis] + s.b[axis]) / 2;
    if (fixed.some((o) => !runsAlong(o, side) && enters(o, body(u)) && !enters(o, body(u + by)))) return { error: ERRORS.loose };
  }
  return { walls: next, half };
}
