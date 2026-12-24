import type { Dimension, FloorDesign, Pt } from '../types';
import { dist, projectOnSegment } from './geometry';
import type { FollowSegment } from './walls/edit';
import { placeFollower } from './walls/follow';
import { buildJoints } from './walls/joints';
import { SAME } from './walls/model';
import { placeOpenings, type PlacedOpening } from './walls/openings';
import { asWalls, carry, isCorner, isOnWall } from './walls/separators';

export type Direction = Dimension['dir'];
/** Points that are less than half a degree off count as level or upright. */
const LEVEL = Math.sin(Math.PI / 360);

/** The directions in which the distance between two points can be shown. */
export function directions(a: Pt, b: Pt): Direction[] {
  const d = dist(a, b);
  if (Math.abs(b.y - a.y) <= LEVEL * d) return ['x'];
  if (Math.abs(b.x - a.x) <= LEVEL * d) return ['y'];
  return ['x', 'y', 'slant'];
}

const dot = (p: Pt, q: Pt) => p.x * q.x + p.y * q.y;
const middle = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
/** The way in which the line of a dimension can be moved. */
function sideways(a: Pt, b: Pt, dir: Direction): Pt {
  if (dir === 'x') return { x: 0, y: 1 };
  if (dir === 'y') return { x: 1, y: 0 };
  const len = dist(a, b) || 1;
  return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
}

type Shape = Pick<Dimension, 'a' | 'b' | 'dir' | 'off'>;
export interface DimensionLayout {
  dir: Direction;
  /** The ends of the line, next to a and b, and its middle. */
  from: Pt;
  to: Pt;
  mid: Pt;
  /** In plan units. */
  length: number;
  /** Degrees by which the number is turned: never upside down, and from bottom to top when upright. */
  angle: number;
  /** Where the line is, measured along the way in which it moves. */
  level: number;
}
export function layoutDimension({ a, b, dir: wanted, off: wantedOff }: Shape): DimensionLayout {
  const possible = directions(a, b);
  const dir = possible.includes(wanted) ? wanted : possible[0];
  const n = sideways(a, b, dir);
  // The points became level or upright since: stay on the same side of them.
  const off = dir !== wanted && wanted === 'slant' && dot(n, sideways(a, b, 'slant')) < 0 ? -wantedOff : wantedOff;
  const level = dot(middle(a, b), n) + off;
  const shift = (p: Pt): Pt => {
    const d = level - dot(p, n);
    return { x: p.x + n.x * d, y: p.y + n.y * d };
  };
  const [from, to] = [shift(a), shift(b)];
  let angle = dir === 'x' ? 0 : dir === 'y' ? -90 : (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  else if (angle < -90) angle += 180;
  return { dir, from, to, mid: middle(from, to), length: dist(from, to), angle, level };
}

/** Degrees by which another direction has to fit better before current changes. */
const TURN = 4;
/** Between two lines through one point, given by their directions; 0 to 90 degrees. */
const degreesBetween = (u: Pt, v: Pt) => (Math.acos(Math.min(1, Math.abs(dot(u, v)) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1))) * 180) / Math.PI;
/**
 * Which distance the pointer at p asks for: the straight one between the two points. Around them, it is the one whose
 * line moves most in the way in which p lies from the middle, however far away.
 * margin: how far the pointer has to go out from between the points before the straight one changes.
 */
export function directionAt(a: Pt, b: Pt, p: Pt, current: Direction | undefined, margin: number): Direction {
  const possible = directions(a, b);
  if (possible.length === 1) return possible[0];
  const beyondX = Math.max(Math.min(a.x, b.x) - p.x, p.x - Math.max(a.x, b.x));
  const beyondY = Math.max(Math.min(a.y, b.y) - p.y, p.y - Math.max(a.y, b.y));
  const stay = current === 'slant' ? margin : 0;
  if (Math.max(beyondX, beyondY) <= stay || projectOnSegment(p, a, b).d <= 2 * margin + stay) return 'slant';
  const m = middle(a, b);
  const off = (dir: Direction) => degreesBetween(sideways(a, b, dir), { x: p.x - m.x, y: p.y - m.y });
  const best = possible.reduce((x, y) => (off(y) < off(x) ? y : x));
  if (!current || current === best) return best;
  // Points that are almost level: directions this close together must all stay within reach.
  const apart = degreesBetween(sideways(a, b, current), sideways(a, b, best));
  return off(current) - off(best) > Math.min(TURN, apart / 3) ? best : current;
}
/**
 * The line of a dimension in a given direction when it is dragged to p. It goes in line with another dimension that
 * runs the same way, if that is closer than reach.
 */
export function offsetAt(a: Pt, b: Pt, p: Pt, dir: Direction, others: Dimension[], reach: number): number {
  const n = sideways(a, b, dir);
  const at = dot(p, n);
  const levels = dir === 'slant' ? [] : others.map(layoutDimension).filter((l) => l.dir === dir && Math.abs(l.level - at) < reach).map((l) => l.level);
  const level = levels.sort((l, m) => Math.abs(l - at) - Math.abs(m - at))[0] ?? at;
  return level - dot(middle(a, b), n);
}

/** Moves one of the two points. A level or upright line stays where it is. */
export function moveDimensionPoint(d: Dimension, end: 'a' | 'b', to: Pt): Dimension {
  const next = { ...d, [end]: { x: to.x, y: to.y } };
  const { dir, level } = layoutDimension(d);
  if (dir === 'slant' || dir !== d.dir) return next;
  return { ...next, off: level - dot(middle(next.a, next.b), sideways(next.a, next.b, dir)) };
}

// ---- doors and windows
/** The edges of an opening: a, then b, each on the centerline and on both faces of the wall. */
export function edgesOf({ a, b, seg }: PlacedOpening): Pt[] {
  const n = sideways(seg.a, seg.b, 'slant');
  return [a, b].flatMap((p) => [0, 1, -1].map((side) => ({ x: p.x + (n.x * side * seg.thickness) / 2, y: p.y + (n.y * side * seg.thickness) / 2 })));
}
/** Where a dimension can be measured from on doors and windows. */
export const openingPoints = (placed: PlacedOpening[]) => placed.flatMap(edgesOf);
/** The same edges, seen along a wall that runs the other way. */
const TURNED = [3, 5, 4, 0, 2, 1];

// ---- following
type Outlines = Pick<FloorDesign, 'walls' | 'openings' | 'separators'>;
/**
 * The dimensions after something on the plan moved: their points stay on the corner, wall, door, window or separator
 * they are on. The line keeps its distance from the point that is closest to it.
 */
export function carryDimensions(dimensions: Dimension[], before: Outlines, after: Outlines, follow?: FollowSegment): Dimension[] {
  if (!dimensions.length) return dimensions;
  const joints = buildJoints(before.walls);
  const find = placeFollower(before.walls, after.walls, follow);
  const now = new Map(placeOpenings(after.openings, after.walls).map((o) => [o.opening.id, o]));
  const edges = placeOpenings(before.openings, before.walls).flatMap((o) => {
    const to = now.get(o.opening.id);
    if (!to) return [];
    const wall = find(o.seg.wall.id, o.seg.index, 0);
    const followed = wall?.seg.wall.id === to.seg.wall.id && wall.seg.index === to.seg.index;
    // On another wall, the edges stay on the same side as far as possible.
    const turned = followed ? wall.flipped : dot(sideways(o.seg.a, o.seg.b, 'slant'), sideways(to.seg.a, to.seg.b, 'slant')) < 0;
    const there = edgesOf(to);
    return edgesOf(o).map((p, i) => ({ p, to: there[turned ? TURNED[i] : i] }));
  });
  const lines = dimensions.map(({ id, a, b }) => ({ id, points: [a, b] }));
  const byWalls = carry(lines, before.walls, after.walls, follow);
  const bySeparators = carry(lines, asWalls(before.separators ?? []), asWalls(after.separators ?? []), undefined, (p) => isOnWall(p, joints));

  return dimensions.map((d, i) => {
    const [a, b] = lines[i].points.map((p, end) => {
      // A door right in a corner of the room: the corner counts.
      const edge = isCorner(p, joints) ? undefined : edges.find((e) => dist(e.p, p) < SAME);
      const to = edge?.to ?? (byWalls[i].points[end] !== p ? byWalls[i].points[end] : bySeparators[i].points[end]);
      return dist(p, to) < 1e-6 ? p : { x: to.x, y: to.y };
    });
    if (a === d.a && b === d.b) return d;
    const next = { ...d, a, b };
    const { dir, level } = layoutDimension(d);
    if (dir === 'slant' || dir !== d.dir) return next;
    const n = sideways(a, b, dir);
    const [was, is] = Math.abs(level - dot(d.b, n)) < Math.abs(level - dot(d.a, n)) ? [d.b, b] : [d.a, a];
    return { ...next, off: level + dot(is, n) - dot(was, n) - dot(middle(a, b), n) };
  });
}
