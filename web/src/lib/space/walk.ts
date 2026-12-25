import type { Pt } from '../../types';
import { projectOnSegment, segmentsCross } from '../geometry';
import { edgesOf, isInside } from '../regions';
import type { OpeningSpot } from './openings';
import type { Prism } from './place';
import type { DoorParts } from './walls';

/** Walking through a floor: what one bumps into, where one starts, and which doors open. In meters, as seen from that floor. */
export interface WalkWorld {
  /** Each with its holes. */
  solids: Pt[][][];
  edges: (readonly [Pt, Pt])[];
  /** From one side of the opening to the other, in the middle of the wall. */
  doors: { id: string; a: Pt; b: Pt; depth: number }[];
  windows: (readonly [Pt, Pt])[];
  /** Where there is a floor to stand on; null when that is everywhere. */
  bounds: Pt[][] | null;
}
/** Half of how wide one is. */
export const BODY = 0.18;
export const EYE = 1.6;
/** One steps over what is lower, and does not mind what is higher. */
const [STEP, HIGH] = [0.3, 1];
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

/** Out of everything that is closer than one is wide; null when there is no room. */
function settle({ edges }: WalkWorld, p: Pt): Pt | null {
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
/** Where one ends up on the way: along what is in the way, and never through it. */
export function walkBy(world: WalkWorld, from: Pt, by: Pt): Pt {
  const steps = Math.ceil(Math.hypot(by.x, by.y) / 0.05);
  let p = from;
  for (let i = 0; i < steps; i++) p = settle(world, { x: p.x + by.x / steps, y: p.y + by.y / steps }) ?? p;
  return p;
}
export function isFree({ solids, edges, bounds }: WalkWorld, p: Pt): boolean {
  if (bounds && !isInside(bounds, p)) return false;
  return !solids.some((rings) => isInside(rings, p)) && edges.every(([a, b]) => projectOnSegment(p, a, b).d >= BODY - 1e-3);
}
/** The nearest place to stand, not farther away than this. */
export function freeNear(world: WalkWorld, p: Pt, most: number): Pt | null {
  if (isFree(world, p)) return p;
  for (let r = 0.1; r <= most; r += 0.1) {
    const count = Math.max(8, Math.ceil(r * 20));
    for (let i = 0; i < count; i++) {
      const q = { x: p.x + Math.cos((i / count) * 2 * Math.PI) * r, y: p.y + Math.sin((i / count) * 2 * Math.PI) * r };
      if (isFree(world, q)) return q;
    }
  }
  return null;
}

/** Clockwise from the top of the plan, in radians. */
export const headingOf = (from: Pt, to: Pt) => Math.atan2(to.x - from.x, from.y - to.y);
export const wayOf = (heading: number): Pt => ({ x: Math.sin(heading), y: -Math.cos(heading) });
/** The way in which there is most to see, with the doors closed: far, and rather a door or a window than a bare wall. */
export function widestView({ edges, doors, windows }: WalkWorld, p: Pt): number {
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
      if (isFree(world, at) && !world.edges.some(([a, b]) => segmentsCross(at, off(door.depth / 2 + 0.01), a, b))) return { at, heading: headingOf(at, mid) };
    }
  }
  return null;
}
/** The doors that are open for somebody here. open: those that are now. */
export const doorsNear = ({ doors }: WalkWorld, p: Pt, open: Set<string>) => new Set(doors.filter((d) => projectOnSegment(p, d.a, d.b).d < (open.has(d.id) ? CLOSES : OPENS)).map((d) => d.id));
