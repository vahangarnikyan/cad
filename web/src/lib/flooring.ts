import { ClipType, EndType, FillRule, JoinType, PolyTree64, areaPaths, booleanOpWithPolyTree, inflatePaths, intersect, type Path64, type Paths64, type PolyPath64 } from 'clipper2-ts';
import type { Floor, Flooring, Look, Pt, Shaft } from '../types';
import { areaAt, fromSteps, isInside, toSteps, type Area, type AreaShape } from './areas';
import { dist, uid } from './geometry';
import type { Rect } from './patterns';
import { SAME } from './walls/model';
import { placeOpenings } from './walls/openings';
import { effectiveScale } from './wiring';

/**
 * Colors and textures of floors. Areas follow from the walls, so a finish is not tied to one, but to a point: the area
 * around it wears it, as with labels. When walls change, carryFlooring puts it in the area that came in its place.
 */

/** A part of a floor in one piece, in plan units. */
export interface Region {
  outline: Pt[];
  holes: Pt[][];
}
/** The floor of an area as it is laid: with the half of each doorway that is on its side. */
export interface Ground {
  area: Area;
  regions: Region[];
  /** In m², with the doorways. */
  size: number;
  /** Where a pattern goes, and the rectangle around the area that way, without the doorways. */
  frame: Frame;
}
interface Frame {
  scale: number;
  right: Pt;
  up: Pt;
  /** Of the lower left corner, in meters along right and up. */
  from: Pt;
  /** In meters. */
  length: number;
  height: number;
}

const dot = (p: Pt, q: Pt) => p.x * q.x + p.y * q.y;
export const ringsOf = (regions: Region[]) => regions.flatMap((r) => [r.outline, ...r.holes]);

function regionsOf(clip: ClipType, subject: Paths64, other: Paths64 | null): Region[] {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(clip, subject, other, tree, FillRule.NonZero);
  const children = (node: PolyPath64) => Array.from({ length: node.count }, (_, i) => node.child(i));
  const visit = (node: PolyPath64): Region[] => {
    const holes = children(node);
    return [{ outline: fromSteps(node.poly!), holes: holes.map((h) => fromSteps(h.poly!)) }, ...holes.flatMap((h) => children(h).flatMap(visit))];
  };
  return children(tree).flatMap(visit);
}
/** Holes run the other way, so that they take away. */
const pathsOf = (r: Region): Paths64 => [toSteps(r.outline), ...r.holes.map((h) => toSteps(h).reverse())];

/** A pattern follows the direction that most of the walls have, at most 45 degrees away from the plan's own. */
function frameOf({ outline }: AreaShape, scale: number): Frame {
  const quarter = Math.PI / 2;
  const sides = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length];
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    return { angle: angle - quarter * Math.round(angle / quarter), length: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  const apart = (a: number, b: number) => Math.abs(a - b - quarter * Math.round((a - b) / quarter));
  let best = { angle: 0, total: 0 };
  // The longest of those in the same direction shows it best.
  for (const { angle } of [...sides].sort((a, b) => b.length - a.length)) {
    const total = sides.reduce((sum, s) => sum + (apart(s.angle, angle) < 0.01 ? s.length : 0), 0);
    if (total > best.total + SAME) best = { angle, total };
  }
  // Outlines are a little rounded.
  const angle = Math.abs(best.angle) < 3e-4 ? 0 : best.angle;
  const right = { x: Math.cos(angle), y: Math.sin(angle) };
  // On the plan, y goes down.
  const up = { x: right.y, y: -right.x };
  const [xs, ys] = [outline.map((p) => dot(p, right) * scale), outline.map((p) => dot(p, up) * scale)];
  const from = { x: Math.min(...xs), y: Math.min(...ys) };
  return { scale, right, up, from, length: Math.max(...xs) - from.x, height: Math.max(...ys) - from.y };
}
/** Where a point of the plan is in a frame: to the right and up from its lower left corner, in meters. */
export const inFrame = ({ scale, right, up, from }: Frame, p: Pt): Pt => ({ x: dot(p, right) * scale - from.x, y: dot(p, up) * scale - from.y });

/** The floors of all areas. areas: those of the floor. */
export function groundsOf(floor: Floor, areas: Area[]): Ground[] {
  const scale = effectiveScale(floor);
  const doorways = new Map<Area, Path64[]>();
  for (const { opening, seg, a, b, mid } of placeOpenings(floor.design.openings, floor.design.walls)) {
    if (opening.type === 'window') continue;
    const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y) || 1;
    for (const side of [1, -1]) {
      const n = { x: (-(seg.b.y - seg.a.y) / len) * side, y: ((seg.b.x - seg.a.x) / len) * side };
      const off = (p: Pt, d: number) => ({ x: p.x + n.x * d, y: p.y + n.y * d });
      const half = seg.thickness / 2;
      const area = areaAt(areas, off(mid, half + 4 * SAME));
      // From the middle of the wall to a little into the room, so that it is one shape.
      if (area) doorways.set(area, [...(doorways.get(area) ?? []), toSteps([a, b, off(b, half + 2 * SAME), off(a, half + 2 * SAME)])]);
    }
  }
  return areas.map((area) => {
    const regions = regionsOf(ClipType.Union, [...pathsOf(area), ...(doorways.get(area) ?? [])], null);
    const size = areaPaths(regions.flatMap(pathsOf)) * (scale / STEPS) ** 2;
    return { area, regions, size, frame: frameOf(area, scale) };
  });
}
/** Steps per plan unit. */
const STEPS = toSteps([{ x: 1, y: 0 }])[0].x;

/** A line of this width along the edges of a floor, in plan units. */
export function rimOf(regions: Region[], width: number): Region[] {
  const paths = regions.flatMap(pathsOf);
  return regionsOf(ClipType.Difference, paths, inflatePaths(paths, -width * STEPS, JoinType.Miter, EndType.Polygon));
}

/** Around an area, along its walls and separators, in meters. */
export const perimeterOf = ({ outline }: AreaShape, scale: number) => outline.reduce((sum, a, i) => sum + dist(a, outline[(i + 1) % outline.length]), 0) * scale;

/** How far along a line of sight it meets the floor from above, in steps of `way`; null when it does not. In meters, as seen from the floor. */
export function hitGround({ regions, frame }: Ground, eye: Pt & { z: number }, way: Pt & { z: number }): number | null {
  if (way.z > -1e-9 || eye.z <= 0) return null;
  const t = -eye.z / way.z;
  return isInside(ringsOf(regions), { x: (eye.x + way.x * t) / frame.scale, y: (eye.y + way.y * t) / frame.scale }) ? t : null;
}

/** The part of a floor within a rectangle in its frame. */
export function withinRect({ regions, frame }: Ground, { x1, x2, y1, y2 }: Rect): Region[] {
  const { scale, right, up, from } = frame;
  const onPlan = (x: number, y: number): Pt => ({ x: (right.x * (x + from.x) + up.x * (y + from.y)) / scale, y: (right.y * (x + from.x) + up.y * (y + from.y)) / scale });
  return regionsOf(ClipType.Intersection, regions.flatMap(pathsOf), [toSteps([onPlan(x1, y1), onPlan(x2, y1), onPlan(x2, y2), onPlan(x1, y2)])]);
}

/** Steps per meter while laying tiles. */
const FINE = 1e5;
export interface Part extends Rect {
  /** Of the part itself, in m²: less than the rectangle around it when it is not one. */
  size: number;
}
/** Cuts rectangles, in the frame, out of a floor. Gives what is left of each, in pieces. */
export function cutter({ regions, frame }: Ground): (x1: number, y1: number, x2: number, y2: number) => Part[] {
  const rings = ringsOf(regions).map((ring) => ring.map((p) => inFrame(frame, p)));
  // The same way round as pathsOf gives them, whatever the frame does to that.
  const paths: Paths64 = regions.flatMap((r) => pathsOf(r).map((path) => fromSteps(path).map((p) => inFrame(frame, p)).map((p) => ({ x: Math.round(p.x * FINE), y: Math.round(p.y * FINE) }))));
  const sides = rings.flatMap((ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]] as const));
  return (x1, y1, x2, y2) => {
    const near = sides.some(([a, b]) => Math.max(a.x, b.x) > x1 && Math.min(a.x, b.x) < x2 && Math.max(a.y, b.y) > y1 && Math.min(a.y, b.y) < y2);
    // Most tiles are not at an edge: they are in it or not.
    if (!near) return isInside(rings, { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }) ? [{ x1, x2, y1, y2, size: (x2 - x1) * (y2 - y1) }] : [];
    const [l, r, b, t] = [x1, x2, y1, y2].map((v) => Math.round(v * FINE));
    const cut = intersect(paths, [[{ x: l, y: b }, { x: r, y: b }, { x: r, y: t }, { x: l, y: t }]], FillRule.NonZero);
    // A tile around a column has a hole: that is no piece of its own.
    const sign = Math.sign(areaPaths(cut));
    const holes = cut.filter((p) => Math.sign(areaPaths([p])) !== sign);
    return cut.filter((p) => !holes.includes(p)).map((p) => {
      const [xs, ys] = [p.map((q) => q.x / FINE), p.map((q) => q.y / FINE)];
      const box = { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
      const within = holes.filter(([q]) => q.x / FINE >= box.x1 && q.x / FINE <= box.x2 && q.y / FINE >= box.y1 && q.y / FINE <= box.y2);
      return { ...box, size: Math.abs(areaPaths([p, ...within])) / FINE ** 2 };
    });
  };
}
/** The rectangle around a floor in its frame, doorways included. */
export function reachOf({ regions, frame }: Ground) {
  const points = regions.flatMap((r) => r.outline.map((p) => inFrame(frame, p)));
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  return { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
}

// ---- which area wears what
/** The finish of each area, by its key. When there are several in one, the first counts. */
export function flooringOn(areas: Area[], list: Flooring[]): Map<string, Flooring> {
  const out = new Map<string, Flooring>();
  for (const f of list) {
    const key = areaAt(areas, f)?.key;
    if (key !== undefined && !out.has(key)) out.set(key, f);
  }
  return out;
}
const copyOf = (texture: NonNullable<Look['texture']>) => ({ ...texture });
/** The finishes with these areas done in another way, or in none. areas: all of the floor. */
export function withFlooring(list: Flooring[], areas: Area[], on: Area[], look: Look | null): Flooring[] {
  const seen = new Set([...flooringOn(areas, list)].filter(([key]) => !on.some((a) => a.key === key)).map(([, f]) => f));
  const added = look ? on.map(({ at }): Flooring => ({ id: uid(), x: at.x, y: at.y, ...(look.color && { color: look.color }), ...(look.texture && { texture: copyOf(look.texture) }) })) : [];
  // Those in no area wait for their walls to be closed again.
  return [...list.filter((f) => seen.has(f) || !areaAt(areas, f)), ...added];
}

/** Less than this part of the smaller one in common: they have nothing to do with each other. */
const SHARED = 0.1;
/** The finishes after the areas changed. */
export const carryFlooring = (list: Flooring[], before: AreaShape[], after: AreaShape[]) => carryPoints(list, before, after, (f) => ({ ...f, ...(f.texture && { texture: copyOf(f.texture) }) }));
/** The shafts after the areas changed. */
export const carryShafts = (list: Shaft[], before: AreaShape[], after: AreaShape[]) => carryPoints(list, before, after, (s) => ({ ...s }));
/** What is tied to areas by a point, after they changed: each area has that of the old one it shares the most with, so both halves of a divided one keep it. */
function carryPoints<T extends { id: string; x: number; y: number }>(list: T[], before: AreaShape[], after: AreaShape[], copy: (one: T) => T): T[] {
  const shapeOf = (areas: AreaShape[]) => JSON.stringify(areas.map((a) => [a.outline, a.holes]));
  if (!list.length || shapeOf(before) === shapeOf(after)) return list;
  const sized = (areas: AreaShape[]) => areas.map((area) => ({ area, paths: pathsOf(area) })).map((x) => ({ ...x, size: Math.abs(areaPaths(x.paths)) }));
  const old = sized(before).map((x) => ({ ...x, wears: undefined as T | undefined, lives: false }));
  const waiting: T[] = [];
  for (const f of list) {
    const area = areaAt(before, f);
    const at = old.find((x) => x.area === area);
    if (!at) waiting.push(f);
    else at.wears ??= f;
  }
  const taken = new Set<T>();
  const carried = sized(after).flatMap(({ area, paths, size }): T[] => {
    let from: T | undefined;
    let most = 0;
    for (const x of old) {
      const shared = Math.abs(areaPaths(intersect(x.paths, paths, FillRule.NonZero)));
      if (shared < SHARED * Math.min(size, x.size)) continue;
      x.lives = true;
      if (shared > most) [most, from] = [shared, x.wears];
    }
    if (!from) return [];
    const id = taken.has(from) ? uid() : from.id;
    taken.add(from);
    return [{ ...copy(from), id, x: area.at.x, y: area.at.y }];
  });
  // Of an area that is open now: it comes back when the area does.
  const lost = old.flatMap((x) => (x.wears && !x.lives ? [x.wears] : []));
  return [...carried, ...waiting, ...lost];
}
