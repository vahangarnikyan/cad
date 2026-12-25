import type { Pt, Pt3 } from '../../types';
import { projectOnSegment, segmentsCross } from '../geometry';
import { edgesOf, isInside } from '../regions';
import { WAIST, type StairShape } from '../stairs';
import type { OpeningSpot } from './openings';
import type { Prism } from './place';
import { RAIL as GUARD } from './stairs';
import type { DoorParts } from './walls';

/** What is on one floor. */
export interface Storey {
  /** Each with its holes. */
  solids: Pt[][][];
  edges: (readonly [Pt, Pt])[];
  /** Where there is a floor to stand on; null when that is everywhere. */
  bounds: Pt[][] | null;
}
/** Walking through a floor: what one bumps into, where one starts, and which doors open. In meters, as seen from that floor. */
export interface WalkWorld extends Storey {
  /** From one side of the opening to the other, in the middle of the wall. */
  doors: { id: string; a: Pt; b: Pt; depth: number }[];
  windows: (readonly [Pt, Pt])[];
  /** With stairs from or to this floor. */
  stairs?: StairWays;
}
/** The ways to the floors above and below. */
export interface StairWays {
  /** This floor and those that its stairs lead to: how high each is, and where it has an opening. */
  storeys: (Storey & { z: number; height: number; gaps: Pt[][] })[];
  /** outline: what one stands on, at z. under: how high its underside is. */
  steps: { outline: Pt[]; z: number; under: number }[];
  /** What one cannot pass at these heights: the sides of stairs, and the edges of openings. */
  barriers: { a: Pt; b: Pt; from: number; to: number }[];
  /** How much higher or lower one can step. */
  climb: number;
}
/** Half of how wide one is. */
export const BODY = 0.18;
export const EYE = 1.6;
/** One steps over what is lower, and does not mind what is higher. */
const [STEP, HIGH] = [0.3, 1];
/** Under stairs, one minds one's head as well. */
const TALL = 1.7;
/** Doors open from this close, and close again from a little farther away. */
const [OPENS, CLOSES] = [1.3, 1.7];
/** Narrower than this, one squeezes through past the frame. */
const NARROW = 0.5;

export function walkWorld(prisms: Prism[], openings: OpeningSpot[], doors: Pick<DoorParts, 'opening' | 'at' | 'way'>[], bounds: Pt[][] | null): WalkWorld {
  const solids = prisms.filter((p) => p.from < HIGH && p.to > STEP).map((p) => [p.outline, ...(p.holes ?? [])]);
  const across = ({ start, dir, normal, depth }: OpeningSpot, from: number, to: number) =>
    [[from, -1], [to, -1], [to, 1], [from, 1]].map(([along, side]) => ({ x: start.x + dir.x * along + (normal.x * side * depth) / 2, y: start.y + dir.y * along + (normal.y * side * depth) / 2 }));
  const ways = new Map(doors.map((d) => [d.opening, d]));
  const out: WalkWorld['doors'] = [];
  const windows: WalkWorld['windows'] = [];
  for (const o of openings) {
    const at = (along: number) => ({ x: o.start.x + o.dir.x * along, y: o.start.y + o.dir.y * along });
    if (o.opening.type === 'window') {
      if (o.top > STEP) solids.push([across(o, o.from, o.to)]);
      windows.push([at(o.from), at(o.to)]);
      continue;
    }
    out.push({ id: o.opening.id, a: at(o.from), b: at(o.to), depth: o.depth });
    const door = ways.get(o.opening.id);
    if (!door || door.way[1] - door.way[0] < NARROW) continue;
    // A door may be drawn from either end of its opening.
    const along = door.way.map((x) => (door.at.x + Math.cos(door.at.angle) * x - o.start.x) * o.dir.x + (door.at.y + Math.sin(door.at.angle) * x - o.start.y) * o.dir.y).sort((a, b) => a - b);
    if (along[0] - o.from > 0.001) solids.push([across(o, o.from, along[0])]);
    if (o.to - along[1] > 0.001) solids.push([across(o, along[1], o.to)]);
  }
  return { solids, edges: [...solids.flatMap(edgesOf), ...edgesOf(bounds ?? [])], doors: out, windows, bounds };
}

/** Moves a floor to where it is as seen from another one. */
export const shifted = ({ solids, edges, bounds }: Storey, by: Pt): Storey => {
  const on = (p: Pt) => ({ x: p.x + by.x, y: p.y + by.y });
  return { solids: solids.map((s) => s.map((ring) => ring.map(on))), edges: edges.map(([a, b]) => [on(a), on(b)] as const), bounds: bounds && bounds.map((ring) => ring.map(on)) };
};
/** The part of the ways that one stair is. base: how high the floor is where it starts; at: moves it on the plan. leads: whether there is a floor at its end. */
export function stairWay(shape: StairShape, base: number, at: Pt, leads: boolean): Pick<StairWays, 'steps' | 'barriers' | 'climb'> {
  const on = (p: Pt) => ({ x: p.x + at.x, y: p.y + at.y });
  const steps: StairWays['steps'] = [];
  const barriers: StairWays['barriers'] = [];
  const add = (a: Pt, b: Pt, from: number, to: number) => a !== b && Math.hypot(a.x - b.x, a.y - b.y) > 0.01 && barriers.push({ a: on(a), b: on(b), from: base + from, to: base + to });
  shape.steps.forEach((s, i) => {
    const under = Math.max(0, i * shape.rise - WAIST);
    steps.push({ outline: s.outline.map(on), z: base + s.top, under: base + under });
    for (const side of [s.left, s.right]) side.slice(1).forEach((b, k) => add(side[k], b, under, s.top + GUARD));
    // From below one does not get onto it, or through it.
    if (i) add(s.left[0], s.right[0], under, s.top);
  });
  add(...shape.end, Math.max(0, shape.height - shape.rise - WAIST), shape.height + (leads ? 0 : GUARD));
  return { steps, barriers, climb: Math.max(STEP, shape.rise * 2.2) };
}
/** The edges of an opening, from under its slab to its railing. */
export const gapBarriers = (edges: (readonly [Pt, Pt])[], z: number, slab: number): StairWays['barriers'] => edges.map(([a, b]) => ({ a, b, from: z - slab, to: z + GUARD }));

/** What is in the way of somebody whose feet are this high. */
function edgesAt(world: WalkWorld, z: number): (readonly [Pt, Pt])[] {
  const ways = world.stairs;
  if (!ways) return world.edges;
  const out = ways.storeys.filter((s) => z > s.z - HIGH && z < s.z + s.height - STEP).flatMap((s) => s.edges);
  for (const { a, b, from, to } of ways.barriers) if (from < z + TALL && to > z + ways.climb) out.push([a, b]);
  return out;
}
/** How high one stands at p, coming from this height; null when there is nothing to stand on. */
export function levelAt({ stairs, bounds }: WalkWorld, p: Pt, z: number): number | null {
  if (!stairs) return !bounds || isInside(bounds, p) ? 0 : null;
  const levels = [
    ...stairs.storeys.filter((s) => (!s.bounds || isInside(s.bounds, p)) && !isInside(s.gaps, p)).map((s) => s.z),
    ...stairs.steps.filter((s) => isInside([s.outline], p)).map((s) => s.z),
  ].filter((x) => Math.abs(x - z) <= stairs.climb);
  return levels.length ? Math.max(...levels) : null;
}

/** Out of everything that is closer than one is wide; null when there is no room. */
function settle(edges: (readonly [Pt, Pt])[], p: Pt): Pt | null {
  for (let i = 0; i < 8; i++) {
    let least = BODY - 1e-6;
    let at: Pt | null = null;
    for (const [a, b] of edges) {
      const near = projectOnSegment(p, a, b);
      if (near.d < least) [least, at] = [near.d, near.pt];
    }
    if (!at) return p;
    if (least < 1e-9) return null;
    p = { x: at.x + ((p.x - at.x) / least) * BODY, y: at.y + ((p.y - at.y) / least) * BODY };
  }
  return null;
}
/** Where one ends up on the way: along what is in the way, and never through it. Up and down stairs, as well. */
export function walkBy(world: WalkWorld, from: Pt & { z?: number }, by: Pt): Pt3 {
  const steps = Math.ceil(Math.hypot(by.x, by.y) / 0.05);
  let p = { x: from.x, y: from.y, z: from.z ?? 0 };
  let edges = edgesAt(world, p.z);
  for (let i = 0; i < steps; i++) {
    const next = settle(edges, { x: p.x + by.x / steps, y: p.y + by.y / steps });
    if (!next) continue;
    if (!world.stairs) {
      p = { ...next, z: 0 };
      continue;
    }
    const z = levelAt(world, next, p.z);
    if (z === null) continue;
    if (z !== p.z) edges = edgesAt(world, z);
    p = { ...next, z };
  }
  return p;
}
export function isFree(world: WalkWorld, p: Pt, z = 0): boolean {
  const { stairs } = world;
  const level = levelAt(world, p, z);
  if (level === null || Math.abs(level - z) > 1e-3) return false;
  const inside = (list: Storey[]) => list.some((s) => s.solids.some((rings) => isInside(rings, p)));
  if (inside(stairs ? stairs.storeys.filter((s) => z > s.z - HIGH && z < s.z + s.height - STEP) : [world])) return false;
  if (stairs?.steps.some((s) => s.under < z + TALL && s.z > z + 1e-3 && isInside([s.outline], p))) return false;
  return edgesAt(world, z).every(([a, b]) => projectOnSegment(p, a, b).d >= BODY - 1e-3);
}
/** The nearest place to stand, not farther away than this. */
export function freeNear(world: WalkWorld, p: Pt, most: number, z = 0): Pt | null {
  if (isFree(world, p, z)) return p;
  for (let r = 0.1; r <= most; r += 0.1) {
    const count = Math.max(8, Math.ceil(r * 20));
    for (let i = 0; i < count; i++) {
      const q = { x: p.x + Math.cos((i / count) * 2 * Math.PI) * r, y: p.y + Math.sin((i / count) * 2 * Math.PI) * r };
      if (isFree(world, q, z)) return q;
    }
  }
  return null;
}

/** Clockwise from the top of the plan, in radians. */
export const headingOf = (from: Pt, to: Pt) => Math.atan2(to.x - from.x, from.y - to.y);
export const wayOf = (heading: number): Pt => ({ x: Math.sin(heading), y: -Math.cos(heading) });
/** The way in which there is most to see, with the doors closed: far, and rather a door or a window than a bare wall. */
export function widestView(world: WalkWorld, p: Pt): number {
  const { doors, windows } = world;
  const edges = edgesAt(world, 0);
  const openings = [...windows, ...doors.map((d) => [d.a, d.b] as const)];
  const reach = (way: Pt, lines: (readonly [Pt, Pt])[]) => {
    let far = 50;
    for (const [a, b] of lines) {
      const side = { x: b.x - a.x, y: b.y - a.y };
      const flat = way.x * side.y - way.y * side.x;
      if (Math.abs(flat) < 1e-9) continue;
      const t = ((a.x - p.x) * side.y - (a.y - p.y) * side.x) / flat;
      const k = ((a.x - p.x) * way.y - (a.y - p.y) * way.x) / flat;
      if (t > 0 && k >= 0 && k <= 1) far = Math.min(far, t);
    }
    return far;
  };
  const COUNT = 16;
  const worth = Array.from({ length: COUNT }, (_, i) => {
    const way = wayOf((i / COUNT) * 2 * Math.PI);
    const [wall, opening] = [reach(way, edges), reach(way, openings)];
    // An opening is in the middle of its wall, so a little behind the face of that.
    return opening < wall + 0.5 ? opening * 1.5 : wall;
  });
  // What is beside it is in sight as well.
  const seen = worth.map((w, i) => 2 * w + worth[(i + 1) % COUNT] + worth[(i + COUNT - 1) % COUNT]);
  return (seen.reduce((best, x, i) => (x > seen[best] + 0.01 ? i : best), 0) / COUNT) * 2 * Math.PI;
}
/** In front of a door, facing it, far enough for it to stay closed if there is room. sides: which to try, the best one first. */
export function beforeDoor(world: WalkWorld, id: string, sides: Pt[]): { at: Pt; heading: number } | null {
  const door = world.doors.find((d) => d.id === id);
  if (!door) return null;
  const mid = { x: (door.a.x + door.b.x) / 2, y: (door.a.y + door.b.y) / 2 };
  for (const n of sides) {
    const off = (d: number) => ({ x: mid.x + n.x * d, y: mid.y + n.y * d });
    for (const away of [2.2, 1.8, 1.4, 1, 0.7]) {
      const at = off(away);
      if (isFree(world, at) && !edgesAt(world, 0).some(([a, b]) => segmentsCross(at, off(door.depth / 2 + 0.01), a, b))) return { at, heading: headingOf(at, mid) };
    }
  }
  return null;
}
/** The doors that are open for somebody here. open: those that are now. */
export const doorsNear = ({ doors }: WalkWorld, p: Pt, open: Set<string>) => new Set(doors.filter((d) => projectOnSegment(p, d.a, d.b).d < (open.has(d.id) ? CLOSES : OPENS)).map((d) => d.id));
