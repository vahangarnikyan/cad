import type { Pt } from '../types';

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Closest point to p on segment ab. */
export function projectOnSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const pt = { x: a.x + t * dx, y: a.y + t * dy };
  return { pt, t, d: dist(p, pt) };
}

/** True when the segments cross at a point interior to both. */
export function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt) {
  const cross = (o: Pt, p: Pt, q: Pt) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Where the line through p along d crosses the line through q along e; null when the sine of their angle is minSin or less. */
export function lineIntersection(p: Pt, d: Pt, q: Pt, e: Pt, minSin: number): Pt | null {
  const den = d.x * e.y - d.y * e.x;
  if (Math.abs(den) <= minSin * Math.hypot(d.x, d.y) * Math.hypot(e.x, e.y)) return null;
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den;
  return { x: p.x + t * d.x, y: p.y + t * d.y };
}

/** Index i such that p is closest to the segment pts[i]..pts[i+1]. */
export function nearestSegmentIndex(p: Pt, pts: Pt[]) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = projectOnSegment(p, pts[i], pts[i + 1]).d;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Top-down projection. An isometric view is another function of this shape. */
export const projectTopDown = (p: { x: number; y: number; z?: number }): Pt => ({ x: p.x, y: p.y });

export const uid = () => crypto.randomUUID();
