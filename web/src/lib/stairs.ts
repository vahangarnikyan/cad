import { ClipType, EndType, JoinType, inflatePaths } from 'clipper2-ts';
import type { El, Floor, Project, Pt, Stair, Wall } from '../types';
import { footprint } from './areas';
import { ceilingParts } from './ceilings';

import { DEFAULT_SLAB, floorAbove, floorBelow } from './floors';
import { dist, projectOnSegment } from './geometry';
import { common, edgesOf, isInside, region, pathsOf, regionsOf, ringsOf, sizeOf, stretchesInside, type Region } from './regions';
import { between } from './risers';
import { beamShapes, snapColumn } from './structure';
import { lengthText, smallText, type Unit } from './units';
import { buildJoints, wallOutlines } from './walls/joints';
import { wallSegments } from './walls/model';
import { findMount } from './walls/mounts';
import { effectiveScale } from './wiring';

/**
 * Stairs. A stair is drawn on the floor where it starts and goes up to the next one: how high that is, the opening in the
 * slab between the two and what the floor above shows all follow from it. Shapes are in meters, on the plan of the floor
 * where the stair starts, with heights from that floor.
 */
export const STAIR_DEFAULT: Omit<Stair, 'id' | 'x' | 'y'> = { rot: 0, shape: 'straight', width: 0.9, going: 0.27, build: 'solid', railing: 'both', color: '#a9825a', bodyColor: '#c9cdcc', railColor: '#4a4f52' };
export const STAIR_SHAPES: Record<Stair['shape'], string> = { straight: 'Straight', corner: 'L-shaped, landing', winder: 'L-shaped, winding steps', half: 'U-shaped, landing', spiral: 'Spiral' };
export const STAIR_RANGE = { width: [0.5, 3], going: [0.15, 0.5] } as const;
/** How high a step should be, about. */
const COMFORT = 0.175;
/** Rules of thumb, not those of a country. */
const HIGHEST = 0.19;
const SHALLOWEST = { flight: 0.24, spiral: 0.2 };
export const HEADROOM = 2;
/** The opening starts where less than this would be left under the slab. */
const OPEN_FROM = HEADROOM + 0.1;
/** Half of the pole of a spiral. */
export const POLE = 0.06;
/** Between the two flights of a U. */
const WELL = 0.1;
/** Concrete under the inner corners of the steps. */
export const WAIST = 0.15;
/** Steps that a corner is divided into. */
const WINDERS = 3;
/** Where one walks on winding steps, from the inside, as a part of the width. */
const LINE = { winder: 1 / 2, spiral: 2 / 3 };

export interface StairStep {
  /** Its two sides as seen when going up, from where one comes to where one goes. */
  left: Pt[];
  right: Pt[];
  outline: Pt[];
  top: number;
  landing?: boolean;
}
export interface StairShape {
  /** How many times one goes up; there is one step less, as the last one is the floor above. */
  count: number;
  rise: number;
  height: number;
  steps: StairStep[];
  /** Where one walks. */
  way: Pt[];
  /** From left to right. */
  start: [Pt, Pt];
  end: [Pt, Pt];
  /** The middle of all of it, and its size along and across the first step. */
  middle: Pt;
  size: [number, number];
  /** The middle of a spiral. */
  pole?: Pt;
}

/** From one finished floor to the next, in meters. */
export const stairHeight = (project: Project, floor: Floor) => floor.ceiling_height + (project.settings.slabThickness ?? DEFAULT_SLAB);
/** Steps that are taken by the turn, and the least number of steps of all. */
const turnOf = (shape: Stair['shape']) => (shape === 'corner' || shape === 'half' ? 1 : shape === 'winder' ? WINDERS : 0);
export const leastCount = (shape: Stair['shape']) => turnOf(shape) + 3;
export const autoCount = (height: number) => Math.max(2, Math.round(height / COMFORT));
export const countOf = (stair: Pick<Stair, 'count' | 'shape'>, height: number) => Math.max(leastCount(stair.shape), stair.count ?? autoCount(height));
/** Between which numbers of steps the turn can be, and where it is; null without a turn. */
export function turnAt(stair: Pick<Stair, 'count' | 'shape' | 'before'>, height: number): { at: number; most: number } | null {
  const turn = turnOf(stair.shape);
  if (!turn) return null;
  const most = countOf(stair, height) - 1 - turn - 1;
  return { at: Math.min(most, Math.max(1, stair.before ?? Math.ceil((most + 1) / 2))), most };
}

type Sides = { left: Pt[]; right: Pt[]; landing?: boolean };
/** As seen from the start, going along x and turning to the right. */
function laidOut(stair: Omit<Stair, 'id' | 'x' | 'y'>, height: number): { steps: Sides[]; way: Pt[]; pole?: Pt } {
  const { shape, width: w, going: g } = stair;
  const h = w / 2;
  const count = countOf(stair, height) - 1;
  const p = (x: number, y: number): Pt => ({ x, y });
  if (shape === 'spiral') {
    const line = POLE + w * LINE.spiral;
    const each = g / line;
    const on = (r: number, angle: number) => p(Math.sin(angle) * r, -Math.cos(angle) * r);
    const parts = Math.max(1, Math.ceil(each / 0.13));
    const arc = (r: number, i: number, n: number) => Array.from({ length: n + 1 }, (_, k) => on(r, (i + k / n) * each));
    const steps = Array.from({ length: count }, (_, i) => ({ left: arc(POLE + w, i, parts), right: arc(POLE, i, 1) }));
    return { steps, way: Array.from({ length: count * 2 + 1 }, (_, i) => on(line, (i / 2) * each)), pole: p(0, 0) };
  }
  const before = turnAt(stair, height)?.at ?? count;
  const x = before * g;
  const steps: Sides[] = Array.from({ length: before }, (_, i) => ({ left: [p(i * g, -h), p((i + 1) * g, -h)], right: [p(i * g, h), p((i + 1) * g, h)] }));
  if (shape === 'straight') return { steps, way: [p(0, 0), p(x, 0)] };
  const after = count - before - turnOf(shape);
  if (shape === 'half') {
    const [y1, y2] = [h + WELL, h + WELL + w];
    steps.push({ left: [p(x, -h), p(x + w, -h), p(x + w, y2), p(x, y2)], right: [p(x, h), p(x, y1)], landing: true });
    for (let i = 0; i < after; i++) steps.push({ left: [p(x - i * g, y2), p(x - (i + 1) * g, y2)], right: [p(x - i * g, y1), p(x - (i + 1) * g, y1)] });
    return { steps, way: [p(0, 0), p(x + h, 0), p(x + h, y1 + h), p(x - after * g, y1 + h)] };
  }
  const inner = p(x, h);
  const corner = [p(x, -h), p(x + w, -h), p(x + w, h)];
  let bend = [p(x + h, 0)];
  if (shape === 'corner') steps.push({ left: corner, right: [inner], landing: true });
  else {
    const cut = w * Math.tan(Math.PI / 6);
    const [a, b] = [p(x + cut, -h), p(x + w, h - cut)];
    steps.push({ left: [corner[0], a], right: [inner] }, { left: [a, corner[1], b], right: [inner] }, { left: [b, corner[2]], right: [inner] });
    const r = w * LINE.winder;
    bend = Array.from({ length: 7 }, (_, i) => p(x + Math.sin((i * Math.PI) / 12) * r, h - Math.cos((i * Math.PI) / 12) * r));
  }
  for (let i = 0; i < after; i++) steps.push({ left: [p(x + w, h + i * g), p(x + w, h + (i + 1) * g)], right: [p(x, h + i * g), p(x, h + (i + 1) * g)] });
  return { steps, way: [p(0, 0), ...bend, p(x + h, h + after * g)] };
}

/** A stair as it is built. scale: meters per plan unit. */
export function stairShape(stair: Omit<Stair, 'id'>, height: number, scale: number): StairShape {
  const { steps, way, pole } = laidOut(stair, height);
  const angle = (stair.rot * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const mirror = stair.flip ? -1 : 1;
  const put = ({ x, y }: Pt): Pt => ({ x: stair.x * scale + x * cos - y * mirror * sin, y: stair.y * scale + x * sin + y * mirror * cos });
  const count = steps.length + 1;
  const rise = height / count;
  const placed = steps.map(({ left, right, landing }, i): StairStep => {
    const [a, b] = [left.map(put), right.map(put)];
    const [l, r] = stair.flip ? [b, a] : [a, b];
    return { left: l, right: r, outline: [...l, ...[...r].reverse()], top: (i + 1) * rise, ...(landing && { landing }) };
  });
  const all = steps.flatMap((s) => [...s.left, ...s.right]);
  // A spiral keeps its place around the pole, however far it goes.
  const R = POLE + stair.width;
  const [xs, ys] = pole ? [[-R, R], [-R, R]] : [all.map((q) => q.x), all.map((q) => q.y)];
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const last = placed[placed.length - 1];
  return {
    count, rise, height, steps: placed, way: way.map(put),
    start: [placed[0].left[0], placed[0].right[0]],
    end: [last.left[last.left.length - 1], last.right[last.right.length - 1]],
    middle: put({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }),
    size: [x2 - x1, y2 - y1],
    ...(pole && { pole: put(pole) }),
  };
}
/** How far along a side a point of it is, from 0 to 1. A side that is a point is halfway. */
export function alongOf(side: Pt[]): number[] {
  if (side.length < 2) return side.map(() => 0.5);
  let at = 0;
  const far = side.map((p, i) => (at += i ? dist(side[i - 1], p) : 0));
  return far.map((d) => d / at);
}
export const roundPole = ({ x, y }: Pt, r = POLE, sides = 16): Pt[] => Array.from({ length: sides }, (_, i) => ({ x: x + Math.cos((2 * Math.PI * i) / sides) * r, y: y + Math.sin((2 * Math.PI * i) / sides) * r }));

const toPlan = (regions: Region[], scale: number): Region[] => {
  const on = (ring: Pt[]) => ring.map((p) => ({ x: p.x / scale, y: p.y / scale }));
  return regions.map((r) => ({ outline: on(r.outline), holes: r.holes.map(on) }));
};
/** Points that are this close to the line between the two beside them are left out, in plan units. */
const STRAIGHT = 0.03;
function straight(ring: Pt[]): Pt[] {
  const out = [...ring];
  for (let i = 0; i < out.length && out.length > 3; ) {
    const [a, p, b] = [out[(i + out.length - 1) % out.length], out[i], out[(i + 1) % out.length]];
    if (projectOnSegment(p, a, b).d < STRAIGHT) out.splice(i, 1);
    else i++;
  }
  return out;
}
/** Shapes beside each other as one. Growing and shrinking again closes the hairlines that rounding leaves between them. */
function union(regions: Region[]): Region[] {
  if (!regions.length) return [];
  const grow = (paths: ReturnType<typeof pathsOf>, by: number) => inflatePaths(paths, by, JoinType.Miter, EndType.Polygon);
  return regionsOf(ClipType.Union, grow(grow(regions.flatMap(pathsOf), 3), -3), null).map(({ outline, holes }) => ({ outline: straight(outline), holes: holes.map(straight) }));
}
/** All that a stair takes up on the plan, in plan units. */
export const stairRegion = (shape: StairShape, scale: number) => union(toPlan([...shape.steps.map((s) => region(s.outline)), ...poleOf(shape)], scale));
/** A little larger, so that nothing is left between it and the steps. */
const poleOf = ({ pole }: StairShape) => (pole ? [region(roundPole(pole, POLE * 1.05))] : []);
/** The opening above it, in plan units: over all steps where one would hit one's head. */
export function stairOpening(shape: StairShape, ceiling: number, scale: number): Region[] {
  const open = shape.steps.filter((s) => s.top > ceiling - OPEN_FROM);
  const parts = [...open.map((s) => region(s.outline)), ...poleOf(shape)];
  // Between two flights beside each other there is no slab either.
  const turn = shape.steps.findIndex((s) => s.landing && Math.max(s.left.length, s.right.length) > 3);
  if (turn >= 0) {
    const { left, right } = shape.steps[turn];
    const inner = left.length === 2 ? 'left' : 'right';
    const [a, b] = inner === 'left' ? left : right;
    const flights = [shape.steps.slice(0, turn), shape.steps.slice(turn + 1)].map((f) => f.filter((s) => open.includes(s)));
    const far = Math.max(...flights.map((f) => f.reduce((sum, s) => sum + dist(s[inner][0], s[inner][1]), 0)));
    const next = shape.steps[turn + 1][inner];
    const long = dist(next[0], next[1]);
    const by = { x: ((next[1].x - next[0].x) / long) * far, y: ((next[1].y - next[0].y) / long) * far };
    if (far > 0) parts.push(region([a, b, { x: b.x + by.x, y: b.y + by.y }, { x: a.x + by.x, y: a.y + by.y }]));
  }
  return union(toPlan(parts, scale));
}

// ---- on the floors
export interface PlacedStair {
  stair: Stair;
  shape: StairShape;
  /** What is left out of the slab above, in plan units. */
  opening: Region[];
}
/** The stairs that start on a floor. Without a floor above there is nothing to open. */
export function stairsOf(project: Project, floor: Floor): PlacedStair[] {
  const scale = effectiveScale(floor);
  const above = !!floorAbove(project, floor);
  return (floor.design.stairs ?? []).map((stair) => {
    const shape = stairShape(stair, stairHeight(project, floor), scale);
    return { stair, shape, opening: above ? stairOpening(shape, floor.ceiling_height, scale) : [] };
  });
}
export interface Arrival {
  /** The floor where it starts, and the stair. */
  from: Floor;
  placed: PlacedStair;
  /** On the plan of the floor where it ends, in plan units. */
  opening: Region[];
  steps: Pt[][];
  way: Pt[];
  end: [Pt, Pt];
}
/** The stairs that come up to a floor from the one below. */
export function arrivalsOn(project: Project, floor: Floor): Arrival[] {
  const from = floorBelow(project, floor);
  if (!from?.design.stairs?.length) return [];
  const put = between(from, floor);
  const scale = effectiveScale(from);
  const on = (p: Pt) => put({ x: p.x / scale, y: p.y / scale });
  return stairsOf(project, from).map((placed) => ({
    from,
    placed,
    opening: placed.opening.map((r) => ({ outline: r.outline.map(put), holes: r.holes.map((h) => h.map(put)) })),
    steps: placed.shape.steps.filter((s) => s.top > from.ceiling_height - OPEN_FROM).map((s) => s.outline.map(on)),
    way: placed.shape.way.map(on),
    end: placed.shape.end.map(on) as [Pt, Pt],
  }));
}

export type Edge = readonly [Pt, Pt];
/** The edges of an opening, without the one where the stair arrives. In any unit; near: what counts as the same line. */
export function openEdges(opening: Region[], [c, d]: Edge, near: number): Edge[] {
  return edgesOf(ringsOf(opening)).flatMap(([a, b]): Edge[] => {
    const length = dist(a, b);
    if (length < near) return [];
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const off = (p: Pt) => Math.abs((p.x - a.x) * u.y - (p.y - a.y) * u.x);
    const along = (p: Pt) => (p.x - a.x) * u.x + (p.y - a.y) * u.y;
    if (off(c) > near || off(d) > near) return [[a, b]];
    const [from, to] = [along(c), along(d)].sort((x, y) => x - y);
    const at = (t: number) => ({ x: a.x + u.x * t, y: a.y + u.y * t });
    return ([[0, Math.min(from, length)], [Math.max(0, to), length]] as const).filter(([x, y]) => y - x > near).map(([x, y]) => [at(x), at(y)]);
  });
}
const wallRegions = (walls: Wall[]) => wallOutlines(buildJoints(walls)).map((w) => region(w.points));
/** Where a railing goes around the openings of a floor, in plan units: not where one arrives, nor along a wall. */
export function guardEdges(floor: Floor, arrivals: Arrival[]): Edge[] {
  if (!arrivals.length) return [];
  const scale = effectiveScale(floor);
  const walls = ringsOf(union(wallRegions(floor.design.walls)));
  const house = footprint({ walls: floor.design.walls });
  return arrivals.flatMap(({ opening, end }) => {
    const rings = ringsOf(opening);
    return openEdges(opening, end, 0.02 / scale).flatMap(([a, b]): Edge[] => {
      const length = dist(a, b);
      const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const side = isInside(rings, { x: mid.x - u.y * 0.02 / scale, y: mid.y + u.x * 0.02 / scale }) ? -1 : 1;
      const beside = (p: Pt) => ({ x: p.x - (u.y * side * 0.08) / scale, y: p.y + (u.x * side * 0.08) / scale });
      const [p, q] = [beside(a), beside(b)];
      const taken = stretchesInside(walls, p, q);
      const free: [number, number][] = [];
      let at = 0;
      for (const [from, to] of [...taken, [length, length] as [number, number]]) {
        if (from - at > Math.min(0.1 / scale, length / 2)) free.push([at, from]);
        at = Math.max(at, to);
      }
      const on = (t: number) => ({ x: a.x + u.x * t, y: a.y + u.y * t });
      return free.filter(([x, y]) => !house.length || isInside(house, beside(on((x + y) / 2)))).map(([x, y]) => [on(x), on(y)]);
    });
  });
}

// ---- placing and changing
type Setting = { height: number; scale: number };
/** The same stair with something changed, its middle staying where it is. */
export function aroundMiddle(stair: Stair, patch: Partial<Stair>, { height, scale }: Setting): Partial<Stair> {
  const [was, now] = [stairShape(stair, height, scale).middle, stairShape({ ...stair, ...patch }, height, scale).middle];
  return { ...patch, x: stair.x + (was.x - now.x) / scale, y: stair.y + (was.y - now.y) / scale };
}
/** Another width. A side that is against a wall stays there. */
export function withWidth(stair: Stair, width: number, walls: Wall[], { height, scale }: Setting, keep?: 'left' | 'right'): Partial<Stair> {
  if (stair.shape === 'spiral') return { width };
  const first = stairShape(stair, height, scale).steps[0];
  const near = (side: Pt[]) => {
    const p = { x: (side[0].x + side[1].x) / 2 / scale, y: (side[0].y + side[1].y) / 2 / scale };
    return wallSegments(walls).some((s) => projectOnSegment(p, s.a, s.b).d < s.thickness / 2 + 0.04 / scale);
  };
  const side = keep ?? (near(first.left) ? 'left' : near(first.right) ? 'right' : null);
  if (!side) return { width };
  const angle = (stair.rot * Math.PI) / 180;
  // To the right of the way up.
  const by = ((side === 'left' ? 1 : -1) * (width - stair.width)) / 2 / scale;
  return { width, x: stair.x - Math.sin(angle) * by, y: stair.y + Math.cos(angle) * by };
}
/**
 * Where a stair goes when its middle is at p: against the walls there. quarter: when given, it takes the direction of the
 * nearest wall, turned by so many quarters.
 */
export function snapStair(p: Pt, stair: Omit<Stair, 'id' | 'x' | 'y'>, walls: Wall[], reach: number, { height, scale }: Setting, quarter?: number): Pick<Stair, 'x' | 'y' | 'rot'> {
  const size = stairShape({ ...stair, x: 0, y: 0, rot: 0 }, height, scale).size.map((m) => m / scale);
  let rot = quarter === undefined ? stair.rot : quarter * 90;
  if (quarter !== undefined && reach > 0) {
    const near = wallSegments(walls)
      .map((s) => ({ s, d: projectOnSegment(p, s.a, s.b).d - s.thickness / 2 }))
      .filter((x) => dist(x.s.a, x.s.b) > 0 && x.d < Math.min(...size) / 2 + 2 * reach)
      .sort((a, b) => a.d - b.d)[0]?.s;
    if (near) {
      const angle = (Math.atan2(near.b.y - near.a.y, near.b.x - near.a.x) * 180) / Math.PI;
      // The same for a wall drawn from its other end.
      rot = angle - 180 * Math.floor((angle + 45) / 180) + quarter * 90;
    }
  }
  rot = rot - 360 * Math.ceil((rot - 180) / 360);
  const box = { shape: stair.shape === 'spiral' ? ('round' as const) : ('rect' as const), width: size[0], depth: size[1], rot };
  const at = snapColumn(p, box, walls, reach, false);
  const off = stairShape({ ...stair, x: 0, y: 0, rot }, height, scale).middle;
  return { x: at.x - off.x / scale, y: at.y - off.y / scale, rot };
}

export type StairHandle = 'left' | 'right' | 'end' | 'turn';
/** What can be dragged, in meters: the sides for the width, the end for the depth of the steps, the turn to move it. */
export function stairHandles({ shape: kind }: Pick<Stair, 'shape'>, shape: StairShape): { handle: StairHandle; at: Pt }[] {
  const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const { steps } = shape;
  if (kind === 'spiral') {
    const outer = [steps[0].left, steps[0].right].sort((a, b) => b.length - a.length || dist(b[0], shape.pole!) - dist(a[0], shape.pole!))[0];
    return [{ handle: 'left', at: outer[0] }];
  }
  const straight = steps.findIndex((s) => s.landing || s.left.length !== 2 || s.right.length !== 2);
  const first = steps.slice(0, straight < 0 ? steps.length : straight);
  const last = first[first.length - 1];
  const out: { handle: StairHandle; at: Pt }[] = (['left', 'right'] as const).map((side) => ({ handle: side, at: mid(first[0][side][0], last[side][1]) }));
  if (kind === 'straight') out.push({ handle: 'end', at: mid(...shape.end) });
  else {
    const from = mid(...shape.start);
    const edge = mid(last.left[1], last.right[1]);
    const long = dist(from, edge);
    const wide = dist(...shape.start);
    out.push({ handle: 'turn', at: { x: edge.x + ((edge.x - from.x) / long) * wide, y: edge.y + ((edge.y - from.y) / long) * wide } });
  }
  return out;
}
const within = (x: number, [least, most]: readonly [number, number]) => Math.min(most, Math.max(least, x));
/** What a handle brought to p, in plan units, makes of the stair as it was at the start. */
export function pullStair(stair: Stair, handle: StairHandle, p: Pt, setting: Setting): Partial<Stair> {
  const { height, scale } = setting;
  const angle = (stair.rot * Math.PI) / 180;
  const d = { x: (p.x - stair.x) * scale, y: (p.y - stair.y) * scale };
  const along = d.x * Math.cos(angle) + d.y * Math.sin(angle);
  const across = d.y * Math.cos(angle) - d.x * Math.sin(angle);
  const round = (m: number, step: number) => +(Math.round(m / step) * step).toFixed(3);
  if (stair.shape === 'spiral') return { width: round(within(Math.hypot(d.x, d.y) - POLE, STAIR_RANGE.width), 0.01) };
  if (handle === 'end') return { going: round(within(along / (countOf(stair, height) - 1), STAIR_RANGE.going), 0.005) };
  if (handle === 'turn') {
    const { most } = turnAt(stair, height)!;
    return { before: within(Math.round((along - stair.width) / stair.going), [1, most]) };
  }
  const width = round(within((handle === 'left' ? -across : across) + stair.width / 2, STAIR_RANGE.width), 0.01);
  return withWidth(stair, width, [], setting, handle === 'left' ? 'right' : 'left');
}

// ---- what is wrong with it
/** In m²: less is where things only touch. */
const TOUCH = 0.02;
/** What to know about a stair, for the sidebar. wires: the ways of the cables of its floor, in plan units. */
export function stairProblems(project: Project, floor: Floor, { stair, shape, opening }: PlacedStair, units: Unit, wires: Pt[][] = []): string[] {
  const out: string[] = [];
  const scale = effectiveScale(floor);
  const above = floorAbove(project, floor);
  const len = (m: number) => lengthText(m, units);
  const small = (m: number) => smallText(m, units);
  if (shape.rise > HIGHEST + 1e-6) out.push(`Steps of ${small(shape.rise)} are high: up to ${small(HIGHEST)} is comfortable. Add steps.`);
  const least = stair.shape === 'spiral' ? SHALLOWEST.spiral : SHALLOWEST.flight;
  if (stair.going < least - 1e-6) out.push(`Steps ${small(stair.going)} deep are shallow: from ${small(least)} is comfortable.`);

  const head = headroom(project, floor, shape, opening);
  if (head < HEADROOM - 1e-6) out.push(`Only ${len(Math.max(0, head))} is left above a step: ${len(HEADROOM)} is needed to walk upright.`);

  const area = (regions: Region[], k: number) => sizeOf(regions) * k ** 2;
  const beyond = (a: Edge, from: Pt): Pt => {
    const mid = { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 };
    const long = dist(mid, from) || 1;
    return { x: (mid.x + ((mid.x - from.x) / long) * 0.35) / scale, y: (mid.y + ((mid.y - from.y) / long) * 0.35) / scale };
  };
  const walls = wallRegions(floor.design.walls);
  if (area(common(stairRegion(shape, scale), walls), scale) > TOUCH) out.push('It runs into a wall.');
  const facesWall = (rings: Pt[][], a: Pt, b: Pt) => stretchesInside(rings, a, b).some(([from, to]) => to - from > 0.03 / scale);
  const middleOf = ([a, b]: Edge): Pt => ({ x: (a.x + b.x) / 2 / scale, y: (a.y + b.y) / 2 / scale });
  if (facesWall(ringsOf(walls), middleOf(shape.start), beyond(shape.start, shape.way[1]))) out.push('It starts right at a wall.');
  if (above?.design.walls.length) {
    const put = between(floor, above);
    const upstairs = wallRegions(above.design.walls);
    const over = opening.map((r) => ({ outline: r.outline.map(put), holes: r.holes.map((h) => h.map(put)) }));
    const end = put(beyond(shape.end, shape.way[shape.way.length - 2]));
    if (area(common(over, upstairs), effectiveScale(above)) > TOUCH) out.push(`A wall of ${above.name} stands over its opening.`);
    if (stretchesInside(ringsOf(upstairs), put(middleOf(shape.end)), end).some(([from, to]) => to - from > 0.03 / effectiveScale(above))) out.push(`It ends right at a wall of ${above.name}.`);
    else if (!isInside(footprint({ walls: above.design.walls }), end)) out.push(`It ends outside the walls of ${above.name}.`);
  }
  const rings = ringsOf(opening);
  const segs = wallSegments(floor.design.walls);
  const hanging = floor.design.elements.filter((el: El) => (el.kind === 'light' || el.kind === 'fan' || el.kind === 'local_box') && isInside(rings, el) && !findMount(el, segs));
  const names = { light: 'lamp', fan: 'fan', local_box: 'junction box' } as Record<string, string>;
  if (hanging.length) out.push(`There is no ceiling in its opening for ${[...new Set(hanging.map((el) => `a ${names[el.kind]}`))].join(' and ')}.`);
  const crosses = wires.some((path) => path.slice(1).some((p, i) => stretchesInside(rings, path[i], p).reduce((sum, [from, to]) => sum + to - from, 0) * scale > 0.05));
  if (crosses) out.push('A cable crosses its opening.');
  return out;
}
/** The least that is left above any step. */
export function headroom(project: Project, floor: Floor, shape: StairShape, opening: Region[]): number {
  const scale = effectiveScale(floor);
  const shapes = shape.steps.map((s) => toPlan([region(s.outline)], scale));
  const meets = (a: Region[], b: Region[]) => sizeOf(common(a, b)) * scale ** 2 > TOUCH / 2;
  const beams = beamShapes(floor.design.beams);
  const parts = floor.design.ceilings?.some((c) => c.drop > 0) ? ceilingParts(floor).filter((p) => p.drop > 0) : [];
  let least = Infinity;
  const above = floorAbove(project, floor);
  const next = above ? stairsOf(project, above) : [];
  const back = above && between(above, floor);
  const nextScale = above ? effectiveScale(above) : 1;
  const over = next.flatMap(({ shape: s }) => s.steps.map((x, i) => ({ region: region(x.outline.map((p) => back!({ x: p.x / nextScale, y: p.y / nextScale }))), under: shape.height + Math.max(0, i * s.rise - WAIST) })));
  shape.steps.forEach((step, i) => {
    const own = shapes[i];
    const open = opening.length && step.top > floor.ceiling_height - OPEN_FROM;
    if (!open) {
      least = Math.min(least, floor.ceiling_height - step.top);
      for (const p of parts) if (meets(own, p.regions)) least = Math.min(least, p.level - step.top);
    }
    for (const b of beams) if (meets(own, [b.region]) && floor.ceiling_height > step.top) least = Math.min(least, floor.ceiling_height - b.beam.depth - step.top);
    for (const o of over) if (meets(own, [o.region])) least = Math.min(least, o.under - step.top);
    // A spiral passes over itself.
    if (shape.pole) for (let k = i + 3; k < shapes.length; k++) if (meets(own, shapes[k])) least = Math.min(least, k * shape.rise - WAIST - step.top);
  });
  return least;
}
