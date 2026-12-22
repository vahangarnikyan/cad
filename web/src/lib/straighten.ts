import type { Pt } from '../types';
import { segmentsCross } from './geometry';
import type { Routes, Surroundings } from './routing';

/** Another cable has to be crossed at least this steeply: at a flatter angle, the two would seem to run into each other. */
const FLAT = Math.sin((15 * Math.PI) / 180);
/** Share of the distance to keep from walls that a slanted piece needs. */
const CLOSE = 0.7;
const EPS = 1e-6;

type Segment = [Pt, Pt];
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const far = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** How far p is from the piece a to b. */
function toSegment(p: Pt, [a, b]: Segment) {
  const d = sub(b, a);
  const t = Math.min(1, Math.max(0, dot(sub(p, a), d) / (dot(d, d) || 1)));
  return Math.hypot(a.x + d.x * t - p.x, a.y + d.y * t - p.y);
}
export const between = (s: Segment, q: Segment) =>
  segmentsCross(...s, ...q) ? 0 : Math.min(toSegment(s[0], q), toSegment(s[1], q), toSegment(q[0], s), toSegment(q[1], s));

/** The axis a piece runs along, more or less: true for x. */
const alongX = (a: Pt, b: Pt) => Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);

/** A stretch that could be one straight piece: from point i to point j of a cable, leaving out the corners in between. */
export interface Shortcut {
  i: number;
  j: number;
  slope: number;
}

/**
 * Where a cable steps aside by so little that one slanted piece would do: between two pieces that run the same way, or
 * next to its end. most: the steepest slope allowed.
 */
export function shortcuts(pts: Pt[], most: number): Shortcut[] {
  // The points where the direction changes.
  const turns = [0];
  for (let i = 1; i < pts.length - 1; i++) {
    const [u, v] = [sub(pts[i], pts[turns[turns.length - 1]]), sub(pts[i + 1], pts[i])];
    if (Math.abs(cross(u, v)) > EPS * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || dot(u, v) < 0) turns.push(i);
  }
  turns.push(pts.length - 1);
  const out: Shortcut[] = [];
  const n = turns.length - 1;
  const piece = (k: number): Segment => [pts[turns[k]], pts[turns[k + 1]]];
  for (let k = 0; n > 1 && k < n; k++) {
    const x = !alongX(...piece(k));
    const [before, after] = [k ? piece(k - 1) : null, k < n - 1 ? piece(k + 1) : null];
    if ((before && alongX(...before) !== x) || (after && alongX(...after) !== x)) continue;
    if (before && after && dot(sub(before[1], before[0]), sub(after[1], after[0])) <= 0) continue;
    const [from, to] = [turns[before ? k - 1 : k], turns[after ? k + 2 : k + 1]];
    const d = sub(pts[to], pts[from]);
    const slope = x ? Math.abs(d.y / d.x) : Math.abs(d.x / d.y);
    if (slope <= most) out.push({ i: from, j: to, slope });
  }
  return out.sort((a, b) => a.slope - b.slope);
}

/** How much of a piece runs beside a wall, closer to its middle than the given distance. */
function beside([a, b]: Segment, [p, q]: Segment, distance: number) {
  const l = far(p, q);
  const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
  const [ta, tb] = [dot(sub(a, p), d), dot(sub(b, p), d)];
  const [oa, ob] = [cross(d, sub(a, p)), cross(d, sub(b, p))];
  if (Math.abs(ob - oa) > FLAT * far(a, b)) return 0;
  // Between which parts of the piece it is next to the wall, and close to it.
  const part = (from: number, to: number, lo: number, hi: number) => {
    if (Math.abs(to - from) < EPS) return from > lo - EPS && from < hi + EPS ? [0, 1] : [1, 0];
    const [s, t] = [(lo - from) / (to - from), (hi - from) / (to - from)];
    return [Math.min(s, t), Math.max(s, t)];
  };
  const [s, t] = [part(ta, tb, 0, l), part(oa, ob, -distance, distance)];
  return Math.max(0, Math.min(1, s[1], t[1]) - Math.max(0, s[0], t[0])) * far(a, b);
}

/** Whether new pieces keep clear of the walls as well as the old ones did. */
function clearOfWalls(now: Segment[], old: Segment[], { segs, keep }: Surroundings) {
  for (const w of segs) {
    const wall: Segment = [w.a, w.b];
    if (far(...wall) < EPS) continue;
    const crossed = (list: Segment[]) => list.filter((s) => segmentsCross(...s, ...wall)).length;
    if (crossed(now) > crossed(old)) return false;
    const close = (list: Segment[]) => list.reduce((sum, s) => sum + beside(s, wall, w.half + keep * CLOSE - EPS), 0);
    if (close(now) > close(old) + keep * CLOSE) return false;
  }
  return true;
}

/** Whether a new piece crosses other cables steeply only, and does not come closer to those beside it than room. */
export function clearOfCables([a, b]: Segment, old: Segment[], others: Segment[], room: number) {
  const d = sub(b, a);
  const length = Math.hypot(d.x, d.y);
  const [x0, x1, y0, y1] = [Math.min(a.x, b.x) - room, Math.max(a.x, b.x) + room, Math.min(a.y, b.y) - room, Math.max(a.y, b.y) + room];
  for (const o of others) {
    const [p, q] = o;
    if (Math.max(p.x, q.x) < x0 || Math.min(p.x, q.x) > x1 || Math.max(p.y, q.y) < y0 || Math.min(p.y, q.y) > y1) continue;
    const e = sub(q, p);
    const l = Math.hypot(e.x, e.y);
    if (l < EPS) continue;
    if (Math.abs(cross(d, e)) > FLAT * length * l) {
      if (segmentsCross(a, b, p, q) && !old.some((s) => segmentsCross(...s, p, q))) return false;
      continue;
    }
    const gap = between([a, b], o);
    if (gap < room - EPS && gap < Math.min(...old.map((s) => between(s, o))) - EPS) return false;
    if (segmentsCross(a, b, p, q)) return false;
  }
  return true;
}

/** Cables that go to one box, as lists of points they have in common. */
interface Tree {
  pts: Pt[];
  ways: Map<string, number[]>;
  fixed: Set<number>;
}

function treeOf(ids: string[], routes: Routes): Tree {
  const pts: Pt[] = [];
  const byPlace = new Map<string, number>();
  const node = (p: Pt) => {
    const key = `${p.x.toFixed(3)} ${p.y.toFixed(3)}`;
    let n = byPlace.get(key);
    if (n == null) byPlace.set(key, (n = pts.push(p) - 1));
    return n;
  };
  const corners = new Map(ids.map((id) => [id, routes.get(id)!.map(node)]));
  const ways = new Map<string, number[]>();
  const fixed = new Set<number>();
  for (const [id, way] of corners) {
    fixed.add(way[0]).add(way[way.length - 1]);
    // Points of other cables on this one's way are on it too, so that both are moved together.
    const all = [way[0]];
    for (let i = 1; i < way.length; i++) {
      const [a, b] = [pts[way[i - 1]], pts[way[i]]];
      const d = sub(b, a);
      const l = Math.hypot(d.x, d.y);
      const on = pts.flatMap((p, n) => {
        const t = dot(sub(p, a), d) / l;
        return t > 1e-3 && t < l - 1e-3 && Math.abs(cross(d, sub(p, a))) < 1e-3 * l ? [{ n, t }] : [];
      });
      all.push(...on.sort((p, q) => p.t - q.t).map((p) => p.n), way[i]);
    }
    ways.set(id, all);
  }
  return { pts, ways, fixed };
}

const piecesOf = (pts: Pt[]) => pts.slice(1).map((p, i): Segment => [pts[i], p]);

/**
 * Replaces small steps aside by slightly slanted pieces. Cables of one box that run together are straightened together,
 * so they stay on one line. Steps that keep a cable clear of walls or of other cables stay.
 * groups: ids of the cables of each box. room: distance to keep from cables of other boxes, in plan units.
 */
export function straightenRoutes(routes: Routes, groups: string[][], degrees: number, around: Surroundings, room: number): Routes {
  const most = Math.tan((degrees * Math.PI) / 180);
  if (!(most > 0)) return routes;
  const out: Routes = new Map(routes);
  const member = new Map(groups.flatMap((ids, g) => ids.map((id) => [id, g] as const)));
  groups.forEach((ids, g) => {
    if (!ids.some((id) => shortcuts(routes.get(id)!, most).length)) return;
    const tree = treeOf(ids, routes);
    const { ways, fixed } = tree;
    const others = [...out].flatMap(([id, pts]) => (member.get(id) === g ? [] : piecesOf(pts)));
    const refused = new Set<string>();
    for (let again = true; again; ) {
      again = false;
      const found = [...ways.values()].flatMap((way) => shortcuts(way.map((n) => tree.pts[n]), most).map((s) => ({ ...s, way })));
      for (const { i, j, way } of found.sort((a, b) => a.slope - b.slope)) {
        const stretch = way.slice(i, j + 1);
        const key = stretch.join();
        if (refused.has(key)) continue;
        refused.add(key);
        // Into a symbol, only a cable on its own can go at a slant: a bundle has to turn in one after another.
        if ((!i || j === way.length - 1) && shared(ways, way, new Set(stretch))) continue;
        const [a, b] = [tree.pts[way[i]], tree.pts[way[j]]];
        const x = alongX(a, b);
        const moved = tree.pts.slice();
        for (const n of way.slice(i + 1, j)) {
          const p = tree.pts[n];
          const t = x ? (p.x - a.x) / (b.x - a.x) : (p.y - a.y) / (b.y - a.y);
          moved[n] = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        }
        if (way.slice(i + 1, j).some((n) => fixed.has(n) && far(moved[n], tree.pts[n]) > EPS)) continue;
        if (!fits(tree, moved, most, around)) continue;
        if (!clearOfCables([a, b], piecesOf(way.slice(i, j + 1).map((n) => tree.pts[n])), others, room)) continue;
        tree.pts = moved;
        again = true;
        break;
      }
    }
    for (const [id, way] of ways) out.set(id, plain(way.map((n) => tree.pts[n])));
  });
  return out;
}

/** Whether other cables run along any part of a stretch. */
const shared = (ways: Map<string, number[]>, own: number[], stretch: Set<number>) =>
  [...ways.values()].some((way) => way !== own && way.some((n, k) => k > 0 && stretch.has(n) && stretch.has(way[k - 1])));

/** Whether all pieces of a tree still run along x or y, more or less, the same way as before, and clear of the walls. */
function fits(tree: Tree, moved: Pt[], most: number, around: Surroundings) {
  const now: Segment[] = [];
  const old: Segment[] = [];
  const seen = new Set<number>();
  for (const way of tree.ways.values()) {
    for (let i = 1; i < way.length; i++) {
      const [m, n] = [way[i - 1], way[i]];
      const key = Math.min(m, n) * moved.length + Math.max(m, n);
      if (seen.has(key) || (moved[m] === tree.pts[m] && moved[n] === tree.pts[n])) continue;
      seen.add(key);
      const [was, is]: Segment[] = [[tree.pts[m], tree.pts[n]], [moved[m], moved[n]]];
      old.push(was);
      if (far(...is) < EPS) continue;
      const [u, v] = [sub(was[1], was[0]), sub(is[1], is[0])];
      if (Math.min(Math.abs(v.x), Math.abs(v.y)) > (most + EPS) * Math.max(Math.abs(v.x), Math.abs(v.y))) return false;
      if (alongX(...was) === alongX(...is) && dot(u, v) < 0) return false;
      now.push(is);
    }
  }
  return !now.length || clearOfWalls(now, old, around);
}

/** Without points that nothing happens at. */
function plain(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const b = out[out.length - 1];
    if (b && far(b, p) < EPS) continue;
    const a = out[out.length - 2];
    if (a) {
      const [u, v] = [sub(b, a), sub(p, b)];
      if (dot(u, v) > 0 && Math.abs(cross(u, v)) < EPS * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) out.pop();
    }
    out.push(p);
  }
  return out;
}

/**
 * The same for cables as drawn, in screen pixels: a step that only leads over to an edge center, or around nothing,
 * goes. Cables that lie beside others need theirs, as they would come closer than gap, and so do those beside a wall.
 */
export function straightenDrawn(cables: { pts: Pt[]; width: number }[], degrees: number, gap: number, walls?: Surroundings | null) {
  const most = Math.tan((degrees * Math.PI) / 180);
  if (!(most > 0)) return;
  const outline = (pts: Pt[]) => {
    const [xs, ys] = [pts.map((p) => p.x), pts.map((p) => p.y)];
    return { pieces: piecesOf(pts), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const outlines = cables.map((c) => outline(c.pts));
  cables.forEach((c, k) => {
    for (let again = true; again; ) {
      again = false;
      for (const { i, j } of shortcuts(c.pts, most)) {
        const [a, b] = [c.pts[i], c.pts[j]];
        const old = outlines[k].pieces.slice(i, j);
        if (walls && !clearOfWalls([[a, b]], old, walls)) continue;
        const clear = outlines.every((o, n) => {
          const room = (c.width + cables[n].width) / 2 + gap;
          if (n === k || Math.max(a.x, b.x) + room < o.x0 || Math.min(a.x, b.x) - room > o.x1 || Math.max(a.y, b.y) + room < o.y0 || Math.min(a.y, b.y) - room > o.y1) return true;
          return clearOfCables([a, b], old, o.pieces, room);
        });
        if (!clear) continue;
        c.pts = [...c.pts.slice(0, i + 1), ...c.pts.slice(j)];
        outlines[k] = outline(c.pts);
        again = true;
        break;
      }
    }
  });
}
