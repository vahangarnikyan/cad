import { ClipType, EndType, FillRule, JoinType, PolyTree64, area as signedArea, booleanOpWithPolyTree, inflatePaths, type Path64, type Paths64, type PolyPath64 } from 'clipper2-ts';
import type { Pt } from '../types';

/** Shapes on the plan, and what is left of them when others are taken away. All in plan units. */

/** The clipping works in whole numbers: steps per plan unit. */
export const STEPS = 100;
export const toSteps = (points: Pt[]): Path64 => {
  const path = points.map((p) => ({ x: Math.round(p.x * STEPS), y: Math.round(p.y * STEPS) }));
  // Overlapping shapes of opposite direction would cancel each other out.
  return signedArea(path) < 0 ? path.reverse() : path;
};
export const fromSteps = (path: Path64): Pt[] => path.map((p) => ({ x: p.x / STEPS, y: p.y / STEPS }));

/** A shape in one piece. */
export interface Region {
  outline: Pt[];
  holes: Pt[][];
}
export const ringsOf = (regions: Region[]) => regions.flatMap((r) => [r.outline, ...r.holes]);
/** Holes run the other way, so that they take away. */
export const pathsOf = (r: Region): Paths64 => [toSteps(r.outline), ...r.holes.map((h) => toSteps(h).reverse())];

export function regionsOf(clip: ClipType, subject: Paths64, other: Paths64 | null): Region[] {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(clip, subject, other, tree, FillRule.NonZero);
  const children = (node: PolyPath64) => Array.from({ length: node.count }, (_, i) => node.child(i));
  const visit = (node: PolyPath64): Region[] => {
    const holes = children(node);
    return [{ outline: fromSteps(node.poly!), holes: holes.map((h) => fromSteps(h.poly!)) }, ...holes.flatMap((h) => children(h).flatMap(visit))];
  };
  return children(tree).flatMap(visit);
}

const boxOf = (points: Pt[]) => {
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  return { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
};
const mayMeet = (regions: Region[], others: Region[]) => {
  if (!regions.length || !others.length) return false;
  const [a, b] = [boxOf(regions.flatMap((r) => r.outline)), boxOf(others.flatMap((r) => r.outline))];
  return a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
};
export const region = (outline: Pt[]): Region => ({ outline, holes: [] });
/** The first without the others. What they do not touch stays exactly as it is. */
export function without(regions: Region[], others: Region[]): Region[] {
  const near = others.filter((o) => mayMeet(regions, [o]));
  return near.length ? regionsOf(ClipType.Difference, regions.flatMap(pathsOf), near.flatMap(pathsOf)) : regions;
}
/** All in one, with gaps closed that are narrower than twice this, in plan units. */
export function fuse(regions: Region[], gap: number): Region[] {
  const grow = (paths: Paths64, by: number) => inflatePaths(paths, by * STEPS, JoinType.Miter, EndType.Polygon);
  return regions.length ? regionsOf(ClipType.Union, grow(grow(regions.flatMap(pathsOf), gap), -gap), null) : [];
}
/** What both have. */
export const common = (regions: Region[], others: Region[]): Region[] => (mayMeet(regions, others) ? regionsOf(ClipType.Intersection, regions.flatMap(pathsOf), others.flatMap(pathsOf)) : []);

const ringArea = (ring: Pt[]) => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - p.y * ring[(i + 1) % ring.length].x, 0)) / 2;
export const sizeOf = (regions: Region[]) => regions.reduce((sum, r) => sum + ringArea(r.outline) - r.holes.reduce((s, h) => s + ringArea(h), 0), 0);

export const edgesOf = (rings: Pt[][]) => rings.flatMap((ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]] as const));
/** Where the horizontal line at y crosses the edges, from left to right. */
export const crossings = (rings: Pt[][], y: number) =>
  edgesOf(rings).filter(([a, b]) => a.y > y !== b.y > y).map(([a, b]) => a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)).sort((a, b) => a - b);
export const isInside = (rings: Pt[][], p: Pt) => crossings(rings, p.y).filter((x) => x > p.x).length % 2 === 1;

/** The stretches of the line from a to b that are inside, as distances from a. */
export function stretchesInside(rings: Pt[][], a: Pt, b: Pt): [number, number][] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!length) return [];
  const [dx, dy] = [(b.x - a.x) / length, (b.y - a.y) / length];
  const cuts = [0, length];
  for (const [p, q] of edgesOf(rings)) {
    const [m, n] = [(p.x - a.x) * dy - (p.y - a.y) * dx, (q.x - a.x) * dy - (q.y - a.y) * dx];
    if (m > 0 === n > 0) continue;
    const t = m / (m - n);
    const at = (p.x + (q.x - p.x) * t - a.x) * dx + (p.y + (q.y - p.y) * t - a.y) * dy;
    if (at > 0 && at < length) cuts.push(at);
  }
  cuts.sort((x, y) => x - y);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    const mid = (from + to) / 2;
    if (to - from < 1e-6 || !isInside(rings, { x: a.x + dx * mid, y: a.y + dy * mid })) continue;
    const last = out[out.length - 1];
    if (last && from - last[1] < 1e-6) last[1] = to;
    else out.push([from, to]);
  }
  return out;
}
