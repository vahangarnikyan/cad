import type { Pt } from '../types';

/**
 * The top of a window that is higher in the middle: part of a circle, up to a half. Everything is in meters, x from the
 * left end and y up from the bottom of the window.
 */
export interface Arch {
  width: number;
  height: number;
  rise: number;
}
const ROUND = 32;

/** The height of the arch at x. inset: of a line that runs this far inside it. */
export function archAt({ width, height, rise }: Arch, x: number, inset = 0): number {
  if (!rise) return height - inset;
  const radius = (width ** 2 / 4 + rise ** 2) / (2 * rise);
  const off = x - width / 2;
  const left = (radius - inset) ** 2 - off ** 2;
  return left > -1e-9 && radius > inset ? height - radius + Math.sqrt(Math.max(0, left)) : -Infinity;
}
/** Where the curve is broken into straight pieces, all of the same length. */
export function archSteps(width: number, rise: number): number[] {
  if (!rise) return [0, width];
  const radius = (width ** 2 / 4 + rise ** 2) / (2 * rise);
  const half = Math.asin(Math.min(1, width / 2 / radius));
  return Array.from({ length: ROUND + 1 }, (_, i) => (i === 0 ? 0 : i === ROUND ? width : width / 2 + radius * Math.sin(half * ((2 * i) / ROUND - 1))));
}

export interface Box {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}
/** A rectangle as far as it is under the arch, counterclockwise from its lower left corner. */
export function underArch(arch: Arch, { x1, x2, y1, y2 }: Box, inset = 0): Pt[] {
  if (!arch.rise) return [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: Math.min(y2, arch.height - inset) }, { x: x1, y: Math.min(y2, arch.height - inset) }];
  const radius = (arch.width ** 2 / 4 + arch.rise ** 2) / (2 * arch.rise) - inset;
  /** How far to both sides of the middle the curve is above y. */
  const reach = (y: number) => {
    const up = y - (arch.height - radius - inset);
    return up <= 0 ? Infinity : up < radius ? Math.sqrt(radius ** 2 - up ** 2) : 0;
  };
  const mid = arch.width / 2;
  const [low, high] = [reach(y1), reach(y2)];
  // Where the curve comes down to the bottom, that is as far as it goes.
  const [from, to] = [Math.max(x1, mid - low), Math.min(x2, mid + low)];
  if (to - from < 1e-6) return [];
  const xs = [from, ...[...archSteps(arch.width, arch.rise), mid - high, mid + high].filter((x) => x > from + 1e-6 && x < to - 1e-6), to];
  const top = [...new Set(xs)].sort((a, b) => b - a).map((x) => ({ x, y: Math.max(y1, Math.min(y2, archAt(arch, x, inset))) }));
  // Points in the middle of a straight piece say nothing, nor do two in the same place.
  const points = [{ x: from, y: y1 }, { x: to, y: y1 }, ...top];
  return points.filter((p, i) => {
    const [a, b] = [points[(i + points.length - 1) % points.length], points[(i + 1) % points.length]];
    return Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) > 1e-10;
  });
}
export const outlineSize = (o: Pt[]) => Math.abs(o.reduce((sum, p, i) => sum + p.x * o[(i + 1) % o.length].y - p.y * o[(i + 1) % o.length].x, 0)) / 2;
