import type { Dimension, FloorDesign, Opening, Pt, Wall } from '../types';
import { carryDimensions, edgesOf, layoutDimension } from './dimensions';
import { dist } from './geometry';
import { along } from './walls/follow';
import { buildJoints } from './walls/joints';
import { SAME, type Vertex } from './walls/model';
import { carryOpenings, findRoom, placeOpenings, resizeOpening, type PlacedOpening } from './walls/openings';
import { carrySeparators, isCorner, segmentsAt } from './walls/separators';
import { runsAlong, shiftWall } from './walls/shift';
import { AXES, type Axis } from './walls/snapping';

/** Changing the plan by typing in the length of a dimension: what one of its points is on moves, the other point stays. */

export type DimensionEnd = 'a' | 'b';
/** What to change, or why it cannot be done. Nothing: it is that long already. */
export type DimensionChange = { walls: Wall[] } | { opening: string; patch: Pick<Opening, 'pos' | 'width'> } | { error: string } | Record<string, never>;

/** In plan units. */
const EXACT = 1e-3;
const ERRORS = {
  slant: 'Only horizontal and vertical distances can be typed in.',
  loose: 'This side is not on a door, a window or a wall that runs across the dimension, so there is nothing to move.',
  same: 'Both sides are on walls that move together, so this distance stays the same.',
  room: 'A door or window does not have enough room there.',
  length: 'The plan cannot be changed to exactly this distance.',
};

/** What moves: an edge of an opening, or one of the walls there. */
type Holder = { opening: PlacedOpening; edge: DimensionEnd } | { walls: Vertex[] };
function holderOf(p: Pt, axis: Axis, { walls, openings }: Pick<FloorDesign, 'walls' | 'openings'>): Holder | null {
  const joints = buildJoints(walls);
  // As when dimensions follow a change: right in a corner of the room, the corner counts.
  if (!isCorner(p, joints))
    for (const opening of placeOpenings(openings, walls)) {
      const i = runsAlong(opening.seg, axis) ? edgesOf(opening).findIndex((q) => dist(p, q) < SAME) : -1;
      if (i >= 0) return { opening, edge: i < 3 ? 'a' : 'b' };
    }
  const across = AXES.find((x) => x !== axis)!;
  const found = segmentsAt(p, joints).filter((s) => runsAlong(s, across));
  return found.length ? { walls: found.map((s) => ({ id: s.wall.id, idx: s.index })) } : null;
}

/** Why the length of a dimension cannot be typed in, whatever it is; null if it can. */
export function dimensionProblem(design: FloorDesign, dimension: Dimension, end: DimensionEnd): string | null {
  const { dir } = layoutDimension(dimension);
  if (dir === 'slant') return ERRORS.slant;
  return holderOf(dimension[end], dir, design) ? null : ERRORS.loose;
}

/** length and leastWidth, that of a door or window, are in plan units. */
export function resizeDimension(design: FloorDesign, dimension: Dimension, end: DimensionEnd, length: number, leastWidth: number): DimensionChange {
  const { dir: axis, length: now } = layoutDimension(dimension);
  if (axis === 'slant') return { error: ERRORS.slant };
  if (!(length > 0)) return { error: ERRORS.length };
  if (Math.abs(length - now) < EXACT) return {};
  const holder = holderOf(dimension[end], axis, design);
  if (!holder) return { error: ERRORS.loose };
  const other = end === 'a' ? 'b' : 'a';
  const goal = dimension[other][axis] + Math.sign(dimension[end][axis] - dimension[other][axis]) * length;

  if ('opening' in holder) {
    const patch = moveOpening(design, holder.opening, holder.edge, axis, goal - dimension[end][axis], holderOf(dimension[other], axis, design), leastWidth);
    const openings = design.openings.map((o) => (o.id === holder.opening.opening.id ? { ...o, ...patch } : o));
    if (!patch || !measures(design, { ...design, openings }, dimension, axis, length)) return { error: ERRORS.room };
    return { opening: holder.opening.opening.id, patch };
  }
  let error = '';
  for (const wall of holder.walls) {
    const change = moveWalls(design, dimension, end, wall, axis, goal, length);
    if ('walls' in change) return change;
    error ||= change.error;
  }
  return { error };
}

const measures = (before: FloorDesign, after: FloorDesign, dimension: Dimension, axis: Axis, length: number) => {
  const is = layoutDimension(carryDimensions([dimension], before, after)[0]);
  return is.dir === axis && Math.abs(is.length - length) < EXACT;
};

/** The opening with one edge moved: it slides, or changes its width when the other point is on its other edge. */
function moveOpening({ walls, openings }: FloorDesign, placed: PlacedOpening, edge: DimensionEnd, axis: Axis, by: number, other: Holder | null, leastWidth: number): Pick<Opening, 'pos' | 'width'> | null {
  const { seg, opening, width } = placed;
  const shift = seg.b[axis] > seg.a[axis] ? by : -by;
  if (other && 'opening' in other && other.opening.opening.id === opening.id) {
    const to = (edge === 'a' ? placed.from : placed.to) + shift;
    return resizeOpening(placed, edge, along(seg, to), walls, openings, leastWidth);
  }
  const wanted = (placed.from + placed.to) / 2 + shift;
  const pos = findRoom(seg, walls, openings, wanted, width, opening.id);
  return pos === null || Math.abs(pos - wanted) > EXACT ? null : { pos, width: opening.width };
}

function moveWalls(design: FloorDesign, dimension: Dimension, end: DimensionEnd, wall: Vertex, axis: Axis, goal: number, length: number): { walls: Wall[] } | { error: string } {
  const other = end === 'a' ? 'b' : 'a';
  let by = goal - dimension[end][axis];
  // Walls that are not quite level turn a little, which shifts their corners: repeat until it is right.
  for (let i = 0; i < 5; i++) {
    const shift = shiftWall(design.walls, wall, axis, by);
    if ('error' in shift) return shift;
    const { walls, half } = shift;
    const after = { ...design, walls, openings: carryOpenings(design.openings, design.walls, walls), separators: design.separators && carrySeparators(design.separators, design.walls, walls) };
    const [next] = carryDimensions([dimension], design, after);
    if (Math.abs(next[other][axis] - dimension[other][axis]) > Math.abs(by) / 2) return { error: ERRORS.same };
    const off = goal - next[end][axis] + next[other][axis] - dimension[other][axis];
    if (Math.abs(off) < EXACT) {
      if (!measures(design, after, dimension, axis, length)) break;
      return openingsFit(design, after, half) ? { walls } : { error: ERRORS.room };
    }
    by += off;
  }
  return { error: ERRORS.length };
}

/** Whether every opening still has its room: not in a wall that moved, nor in another opening, unless it was before. half: of the walls that moved. */
function openingsFit(before: FloorDesign, after: FloorDesign, half: number): boolean {
  const was = placeOpenings(before.openings, before.walls);
  const is = placeOpenings(after.openings, after.walls);
  /** To both ends of the wall, to the other openings in it, and to the ends of walls that stop at it. */
  const gaps = (all: PlacedOpening[], walls: Wall[], i: number) => {
    const o = all[i];
    const between = (p: Pt) => dist(p, o.mid) - o.width / 2;
    return {
      ends: [o.from, dist(o.seg.a, o.seg.b) - o.to],
      others: all.map((x) => (x === o || x.seg.wall.id !== o.seg.wall.id || x.seg.index !== o.seg.index ? Infinity : Math.max(x.from - o.to, o.from - x.to))),
      stops: walls.flatMap((w) => w.points.map((p, idx) => (w.id === o.seg.wall.id || (idx > 0 && idx < w.points.length - 1) ? Infinity : isInWallOf(p, o) ? between(p) : Infinity))),
    };
  };
  return is.every((o, i) => {
    const [old, now] = [gaps(was, before.walls, i), gaps(is, after.walls, i)];
    const kept = (a: number[], b: number[], least: number) => b.every((g, k) => g >= Math.min(a[k], least) - EXACT);
    return o.width >= was[i].width - EXACT && kept(old.ends, now.ends, half) && kept(old.others, now.others, 0) && kept(old.stops, now.stops, half);
  });
}
/** Whether p lies in the wall that an opening is in. */
function isInWallOf(p: Pt, { seg }: PlacedOpening): boolean {
  const len = dist(seg.a, seg.b) || 1;
  const off = Math.abs((p.x - seg.a.x) * (seg.b.y - seg.a.y) - (p.y - seg.a.y) * (seg.b.x - seg.a.x)) / len;
  return off <= seg.thickness / 2 + SAME;
}
