import type { Pt, Pt3, Stair } from '../../types';
import { dist } from '../geometry';
import { POLE, WAIST, alongOf, roundPole, type Edge, type StairShape, type StairStep } from '../stairs';

/** A piece that goes straight up from its outline, which has no dents, but with its own height at every corner. In meters. */
export interface Slant {
  outline: Pt[];
  bottom: number[];
  top: number[];
  color: string;
}
/** Of the handrail, above the front of the steps. */
export const RAIL = 0.9;
const TREAD = 0.04;
const BOARD = 0.02;
const BEAM = 0.05;
/** How far a railing is from the edge. */
const INSET = 0.04;
const HANDRAIL = { wide: 0.05, high: 0.04 };
const BAR = 0.016;
const POST = 0.05;
/** Between the bars of a railing, about. */
const APART = 0.14;

const flat = (outline: Pt[], bottom: number, top: number, color: string): Slant => ({ outline, bottom: outline.map(() => bottom), top: outline.map(() => top), color });
const square = ({ x, y }: Pt, side: number, { x: ux, y: uy }: Pt): Pt[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: x + ((ux * i - uy * j) * side) / 2, y: y + ((uy * i + ux * j) * side) / 2 }));
/** From a to b, this wide; in and out: how far its two sides are to the right of the line. */
function strip(a: Pt, b: Pt, near: number, far: number): { outline: Pt[]; u: Pt } {
  const long = dist(a, b);
  const u = { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
  const off = (p: Pt, d: number) => ({ x: p.x - u.y * d, y: p.y + u.x * d });
  return { outline: [off(a, near), off(b, near), off(b, far), off(a, far)], u };
}
/** A handrail with bars from a to b. low: what the bars stand on; top: of the rail, at both ends. */
function railing(a: Pt, b: Pt, shift: number, low: number, [za, zb]: [number, number], color: string, bars: boolean): Slant[] {
  const long = dist(a, b);
  if (long < 0.05) return [];
  const { outline, u } = strip(a, b, shift - HANDRAIL.wide / 2, shift + HANDRAIL.wide / 2);
  const tops = [za, zb, zb, za];
  const out: Slant[] = [{ outline, bottom: tops.map((z) => z - HANDRAIL.high), top: tops, color }];
  const count = bars ? Math.max(1, Math.round(long / APART)) : 0;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const at = { x: a.x + (b.x - a.x) * t - u.y * shift, y: a.y + (b.y - a.y) * t + u.x * shift };
    out.push(flat(square(at, BAR, u), low, za + (zb - za) * t - HANDRAIL.high, color));
  }
  return out;
}

type Side = 'left' | 'right';
/** Along one side of the stair: where each piece starts and ends, and how high the line over the fronts of the steps is there. */
function sideLine({ steps, rise }: StairShape, side: Side) {
  return steps.flatMap((step, i) => {
    const line = step[side];
    const far = alongOf(line);
    // A landing is level.
    return line.slice(1).map((b, k) => ({ step, i, a: line[k], b, za: step.top + (step.landing ? 0 : far[k] * rise), zb: step.top + (step.landing ? 0 : far[k + 1] * rise) }));
  });
}
/** Inwards from a side is to the right of its line on the left, and the other way round. */
const inward = (side: Side) => (side === 'left' ? 1 : -1);

/** All pieces of a stair. */
export function stairPieces(stair: Pick<Stair, 'build' | 'open' | 'railing' | 'color' | 'bodyColor' | 'railColor'>, shape: StairShape): Slant[] {
  const { steps, rise } = shape;
  const out: Slant[] = [];
  /** Of a step, at each point of its outline. */
  const heights = (step: StairStep, i: number, at: (along: number) => number) => (step.landing ? step.outline.map(() => at(0)) : [...alongOf(step.left), ...alongOf(step.right).reverse()].map(at)).map((z) => Math.max(0, z));
  steps.forEach((step, i) => {
    out.push(flat(step.outline, step.top - TREAD, step.top, stair.color));
    if (stair.build === 'solid') return void out.push({ outline: step.outline, bottom: heights(step, i, (t) => (i + t) * rise - WAIST), top: step.outline.map(() => step.top - TREAD), color: stair.bodyColor });
    if (!stair.open) out.push(flat(strip(step.left[0], step.right[0], -BOARD, 0).outline, step.top - rise, step.top - TREAD, stair.color));
  });
  if (stair.build === 'beams') {
    for (const side of ['left', 'right'] as const) {
      for (const { a, b, za, zb } of sideLine(shape, side)) {
        if (dist(a, b) < BEAM * 1.5) continue;
        // A hair outside of the steps, not in one plane with their ends.
        const { outline } = strip(a, b, -0.002 * inward(side), BEAM * inward(side));
        const tops = [za, zb, zb, za].map((z) => z + 0.02);
        out.push({ outline, bottom: tops.map((z) => Math.max(0, z - rise - 0.12)), top: tops, color: stair.bodyColor });
      }
    }
  }
  if (shape.pole) out.push(flat(roundPole(shape.pole, POLE), 0, shape.height + RAIL, stair.build === 'solid' ? stair.bodyColor : stair.railColor));
  for (const side of ['left', 'right'] as const) {
    if (stair.railing !== side && stair.railing !== 'both') continue;
    const line = sideLine(shape, side).filter((s) => dist(s.a, s.b) >= 0.05);
    // Around the pole one holds on to that.
    if (!line.length || (shape.pole && dist(line[0].a, shape.pole) < 2 * POLE)) continue;
    const shift = INSET * inward(side);
    const post = (p: Pt, towards: Pt, low: number, top: number) => {
      const { outline, u } = strip(p, towards, shift, shift);
      out.push(flat(square(outline[0], POST, u), low, top, stair.railColor));
    };
    line.forEach((s, k) => {
      out.push(...railing(s.a, s.b, shift, s.step.top, [s.za + RAIL, s.zb + RAIL], stair.railColor, true));
      const last = line[k - 1];
      const turned = last && Math.abs((last.b.x - last.a.x) * (s.b.y - s.a.y) - (last.b.y - last.a.y) * (s.b.x - s.a.x)) > 0.3 * dist(last.a, last.b) * dist(s.a, s.b);
      if (!last || turned || last.step.landing !== s.step.landing) post(s.a, s.b, Math.min(s.step.top, last?.step.top ?? Infinity), Math.max(s.za, last?.zb ?? 0) + RAIL);
    });
    const end = line[line.length - 1];
    const back = { x: end.b.x * 2 - end.a.x, y: end.b.y * 2 - end.a.y };
    post(end.b, back, end.step.top, end.zb + RAIL);
  }
  return out;
}

/** The railing around an opening, on the floor that it is in. edges in meters; inside: whether a point is over the opening. */
export function guardPieces(edges: Edge[], inside: (p: Pt) => boolean, color: string): Slant[] {
  return edges.flatMap(([a, b]) => {
    const long = dist(a, b);
    if (long < 0.05) return [];
    const u = { x: (b.x - a.x) / long, y: (b.y - a.y) / long };
    const shift = inside({ x: (a.x + b.x) / 2 - u.y * 0.02, y: (a.y + b.y) / 2 + u.x * 0.02 }) ? -INSET : INSET;
    // A curve is made of many short edges: it has no post at each of them.
    const goesOn = (p: Pt) => edges.some(([c, d]) => (c !== a || d !== b) && (dist(c, p) < 0.01 || dist(d, p) < 0.01) && Math.abs(((d.x - c.x) * u.y - (d.y - c.y) * u.x) / dist(c, d)) < 0.4);
    const posts = [a, b].filter((p) => !goesOn(p)).map((p) => flat(square({ x: p.x - u.y * shift, y: p.y + u.x * shift }, POST, u), 0, RAIL, color));
    return [...railing(a, b, shift, 0, [RAIL, RAIL], color, true), ...posts];
  });
}

/** All sides of a piece as triangles. Seen from outside, their corners go against the clock, with y towards the one who looks from above, as on the plan. */
export function trianglesOf({ outline, bottom, top }: Slant): [Pt3, Pt3, Pt3][] {
  // Around in one direction, however it was drawn.
  const turn = outline.reduce((sum, p, i) => sum + p.x * outline[(i + 1) % outline.length].y - p.y * outline[(i + 1) % outline.length].x, 0);
  const order = outline.map((_, i) => (turn < 0 ? i : outline.length - 1 - i));
  const low = order.map((i) => ({ ...outline[i], z: bottom[i] }));
  const high = order.map((i) => ({ ...outline[i], z: top[i] }));
  const out: [Pt3, Pt3, Pt3][] = [];
  const n = order.length;
  for (let i = 1; i + 1 < n; i++) out.push([high[0], high[i], high[i + 1]], [low[0], low[i + 1], low[i]]);
  for (let i = 0; i < n; i++) {
    const k = (i + 1) % n;
    out.push([low[i], low[k], high[k]], [low[i], high[k], high[i]]);
  }
  return out.filter(([a, b, c]) => {
    const [u, v] = [{ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z }];
    return Math.hypot(u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x) > 1e-7;
  });
}
