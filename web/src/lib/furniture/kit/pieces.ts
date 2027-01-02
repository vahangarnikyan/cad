import type { Pt, Pt3 } from '../../../types';

/**
 * What furniture is made of, in meters. x goes to the right as seen from in front of it, y from its back to its front, and
 * z up from its underside. Nothing here knows about the library that draws it.
 */
export interface Piece {
  /** Outlines without dents, from the lowest to the highest, with the same number of points: each goes straight on to the next. */
  rings: { outline: Pt[]; z: number }[];
  color: string;
  /** Openings that go through a box from above to below, as shares of its first side and of its last: so they stay in place however it is turned. */
  holes?: Hole[];
  /** One sees through it: from 0 to 1, how much it still covers. */
  opacity?: number;
}
/** A piece, and what is drawn of it on the plan: body: filled. line: its outline. under: dashed, as it is below something. Without it, nothing. */
export interface Part extends Piece {
  plan?: 'body' | 'line' | 'under';
}
/** From and to along one side, and along the other. */
export type Hole = readonly [u1: number, u2: number, v1: number, v2: number];
/** From one side to the other, from back to front, and from below to above. */
export type Box = [x1: number, x2: number, y1: number, y2: number, z1: number, z2: number];

const rect = (x1: number, x2: number, y1: number, y2: number): Pt[] => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];
/** Steps in a rounded corner. */
const BEND = 4;
function rounded(x1: number, x2: number, y1: number, y2: number, radius: number, bend = BEND): Pt[] {
  const r = Math.max(0, Math.min(radius, (x2 - x1) / 2, (y2 - y1) / 2));
  const corners = [[x2 - r, y2 - r], [x1 + r, y2 - r], [x1 + r, y1 + r], [x2 - r, y1 + r]];
  return corners.flatMap(([x, y], i) => Array.from({ length: bend + 1 }, (_, k) => {
    const angle = ((i + k / bend) * Math.PI) / 2;
    return { x: x + Math.cos(angle) * r, y: y + Math.sin(angle) * r };
  }));
}
/** A multiple of four, so that it is exactly as wide and as deep as it should be. */
const AROUND = 48;
export const ellipse = (x: number, y: number, rx: number, ry: number, sides = AROUND): Pt[] =>
  Array.from({ length: sides }, (_, i) => ({ x: x + Math.cos((2 * Math.PI * i) / sides) * rx, y: y + Math.sin((2 * Math.PI * i) / sides) * ry }));

/** Straight in the middle, with half a circle at both ends. Around 0, and as far to each side as an ellipse with these. */
export const pill = (rx: number, ry: number): Pt[] => rounded(-rx, rx, -ry, ry, Math.min(rx, ry), AROUND / 4);

export const box = ([x1, x2, y1, y2, z1, z2]: Box, color: string, plan?: Part['plan']): Part => ({ rings: [z1, z2].map((z) => ({ outline: rect(x1, x2, y1, y2), z })), color, plan });
/** With openings, which are where they are said to be and not as shares. Those that are not all in it are left out. */
export function holed(at: Box, holes: Hole[], color: string, plan?: Part['plan']): Part {
  const [x1, x2, y1, y2] = at;
  const own = holes.filter((h) => h[0] > x1 && h[1] < x2 && h[2] > y1 && h[3] < y2);
  return { ...box(at, color, plan), ...(own.length && { holes: own.map(([a, b, c, d]): Hole => [(a - x1) / (x2 - x1), (b - x1) / (x2 - x1), (c - y1) / (y2 - y1), (d - y1) / (y2 - y1)]) }) };
}
export const glass = (at: Box, plan?: Part['plan']): Part => ({ ...box(at, '#cfe3ea', plan), opacity: 0.2 });
/** With soft edges all around. */
export function cushion([x1, x2, y1, y2, z1, z2]: Box, color: string, plan?: Part['plan'], soft = 0.04): Part {
  const e = Math.min(soft, (z2 - z1) / 2.5, (x2 - x1) / 4, (y2 - y1) / 4);
  const ring = (inset: number, z: number) => ({ outline: rounded(x1 + inset, x2 - inset, y1 + inset, y2 - inset, e * 1.5 - inset * 0.5), z });
  return { rings: [ring(e * 0.5, z1), ring(0, z1 + e * 0.5), ring(0, z2 - e), ring(e * 0.3, z2 - e * 0.3), ring(e, z2)], color, plan };
}
/** Goes up straight from a shape, or gets narrower on the way down: foot is how large it is there, as a part of its size. */
export function post(outline: Pt[], z1: number, z2: number, color: string, plan?: Part['plan'], foot = 1): Part {
  const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
  const mid = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  return { rings: [{ outline: outline.map((p) => ({ x: mid.x + (p.x - mid.x) * foot, y: mid.y + (p.y - mid.y) * foot })), z: z1 }, { outline, z: z2 }], color, plan };
}
/** Along a line from back to front and up, right in the middle. thick: to each side of it. */
export function rod(line: { y: number; z: number }[], thick: number, color: string): Part[] {
  return line.slice(1).map((b, i) => {
    const a = line[i];
    const long = Math.hypot(b.y - a.y, b.z - a.z);
    const n = { y: (-(b.z - a.z) / long) * thick, z: ((b.y - a.y) / long) * thick };
    const corners = [[a, 1], [b, 1], [b, -1], [a, -1]].map(([p, side]) => { const [at, s] = [p as typeof a, side as number]; return { y: at.y + n.y * s, z: at.z + n.z * s }; });
    const levels = corners.map((c) => c.z).sort((p, q) => p - q).filter((z, k, all) => !k || z - all[k - 1] > 1e-6);
    /** From back to front at this height. */
    const across = (z: number) => {
      const ys = corners.flatMap((p, k) => {
        const q = corners[(k + 1) % 4];
        if (Math.abs(p.z - z) < 1e-6) return [p.y];
        return (p.z - z) * (q.z - z) < 0 && Math.abs(q.z - z) >= 1e-6 ? [p.y + ((q.y - p.y) * (z - p.z)) / (q.z - p.z)] : [];
      });
      return rect(-thick, thick, Math.min(...ys), Math.max(...ys));
    };
    return { rings: levels.map((z) => ({ outline: across(z), z })), color };
  });
}
/** As in a mirror, left and right swapped. */
export const mirrored = <T extends Piece>(parts: T[]): T[] => parts.map((p) => ({ ...p, rings: p.rings.map(({ outline, z }) => ({ outline: outline.map(({ x, y }) => ({ x: -x, y })), z })) }));
/** Seen from above. */
export function outlineOf({ rings }: Piece): Pt[] {
  const wide = (ring: Pt[]) => Math.max(...ring.map((p) => p.x)) - Math.min(...ring.map((p) => p.x));
  return rings.reduce((best, r) => (wide(r.outline) > wide(best) + 1e-9 ? r.outline : best), rings[0].outline);
}

/** All sides as triangles. Their corners go the same way around as those of stairs: see space/stairs. */
export function trianglesIn({ rings, holes = [] }: Piece): [Pt3, Pt3, Pt3][] {
  const first = rings[0].outline;
  const n = first.length;
  const turn = outlineOf({ rings, color: '' }).reduce((sum, p, i, all) => sum + p.x * all[(i + 1) % n].y - p.y * all[(i + 1) % n].x, 0);
  const levels = rings.map(({ outline, z }) => (turn < 0 ? outline : [...outline].reverse()).map((p) => ({ ...p, z })));
  const [low, high] = [levels[0], levels[levels.length - 1]];
  const out: [Pt3, Pt3, Pt3][] = [];
  if (holes.length) {
    const at = ([p, q, , s]: Pt[], z: number, u: number, v: number): Pt3 => ({ x: p.x + (q.x - p.x) * u + (s.x - p.x) * v, y: p.y + (q.y - p.y) * u + (s.y - p.y) * v, z });
    const [under, over] = [rings[0], rings[rings.length - 1]];
    /** Four corners, around in the same way as those of the outline are here. */
    const around = (x: Piece['rings'][number], [a, b, c, d]: Hole) => {
      const four = [[a, c], [b, c], [b, d], [a, d]].map(([u, v]) => at(x.outline, x.z, u, v));
      return turn < 0 ? four : four.reverse();
    };
    const cuts = (i: 0 | 2) => [...new Set([0, 1, ...holes.flatMap((h) => [h[i], h[i + 1]])])].sort((a, b) => a - b);
    const [us, vs] = [cuts(0), cuts(2)];
    for (let i = 1; i < us.length; i++) for (let j = 1; j < vs.length; j++) {
      const cell: Hole = [us[i - 1], us[i], vs[j - 1], vs[j]];
      const [u, v] = [(cell[0] + cell[1]) / 2, (cell[2] + cell[3]) / 2];
      if (holes.some((h) => u > h[0] && u < h[1] && v > h[2] && v < h[3])) continue;
      const [t, b] = [around(over, cell), around(under, cell)];
      out.push([t[0], t[1], t[2]], [t[0], t[2], t[3]], [b[0], b[2], b[1]], [b[0], b[3], b[2]]);
    }
    // Their sides face inwards.
    for (const h of holes) {
      const [t, b] = [around(over, h).reverse(), around(under, h).reverse()];
      for (let i = 0; i < 4; i++) { const k = (i + 1) % 4; out.push([b[i], b[k], t[k]], [b[i], t[k], t[i]]); }
    }
  } else for (let i = 1; i + 1 < n; i++) out.push([high[0], high[i], high[i + 1]], [low[0], low[i + 1], low[i]]);
  levels.slice(1).forEach((over, l) => {
    const under = levels[l];
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      out.push([under[i], under[k], over[k]], [under[i], over[k], over[i]]);
    }
  });
  return out.filter(([a, b, c]) => {
    const [u, v] = [{ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z }];
    return Math.hypot(u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x) > 1e-8;
  });
}
