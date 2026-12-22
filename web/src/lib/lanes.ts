import type { Pt } from '../types';
import { lineIntersection } from './geometry';
import type { Surroundings } from './routing';
import { straightenDrawn } from './straighten';

/**
 * Draws cables that share a route side by side.
 *
 * Every straight piece of a cable may move sideways, by its `shift`. For each two parallel pieces that run along the
 * same stretch, an order is chosen, and the later one must stay a cable width plus a gap away from the earlier one.
 * Moving pieces changes where their neighbours begin and end, so this repeats until no two are too close.
 *
 * The ends do not move: a cable that was shifted turns a corner in front of its symbol and goes to the end point.
 */
export interface Route {
  id: string;
  /** With ports: from in front of the first one to in front of the last one. Without: drawn exactly like this. */
  pts: Pt[];
  /** Line width in screen pixels. */
  width: number;
  /** Where the cable starts and ends. */
  ports?: [End, End];
  /**
   * For cables that go to one box over a shared tree. way: from the box outward, in plan units.
   * leaf: on which side of its way the cable ends, where others go on.
   */
  group?: { id: string; way: Pt[]; leaf: Pt };
}

export interface End {
  at: Pt;
  /** Across the way in: the side the cable lies on when others go on past this point. */
  aside: Pt;
  /** Shortest straight way into the point after the last corner, in screen pixels. */
  entry: number;
  /** On a box: the cable just ends there, wherever its lane meets the edge. */
  edge?: Edge;
}

/** The edge of a box that a cable meets. */
export interface Edge {
  box: string;
  out: Pt;
  /** How far the edge goes on to both sides of the cable's route, counted a quarter turn from the way out. */
  lo: number;
  hi: number;
  /** How far the box reaches behind the edge. */
  depth: number;
}
export const endKey = (e: End) => `${e.at.x.toFixed(3)},${e.at.y.toFixed(3)}`;

interface Seg {
  route: number;
  /** Place in its route. */
  k: number;
  a: Pt;
  b: Pt;
  /** Direction from a to b. */
  dir: Pt;
  /** The direction all parallel pieces agree on, and the side that a positive shift moves to. */
  along: Pt;
  side: Pt;
  width: number;
  shift: number;
  /** For the way across from the cable's lane to the line of its port: the side its lane belongs on. */
  lead?: Pt;
  /** Stays where it is: the last bit into a port, or a cable without room to move. */
  fixed?: boolean;
  /** For the last bit: its port. Cables of one port share it, and only they. */
  port?: string;
  aside?: Pt;
  /** How far the piece may move to either side before it comes too close to a wall, and that side. */
  walls?: { away: Pt; most: number }[];
}

/** Pieces whose directions differ by less count as parallel; the rest cross. */
const PARALLEL = Math.sin((1.2 * Math.PI) / 180);
/** Lines closer than this many pixels are on the same route. */
const SAME = 0.75;
/** Pieces overlapping by less than this many pixels only touch. */
const TOUCH = 0.5;

const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const add = (p: Pt, d: Pt, k: number): Pt => ({ x: p.x + d.x * k, y: p.y + d.y * k });
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) <= SAME;

/** The route without repeated points or points in the middle of a straight run. */
function corners(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 1e-3) continue;
    const before = out[out.length - 2];
    if (before) {
      const u = { x: last.x - before.x, y: last.y - before.y };
      const v = { x: p.x - last.x, y: p.y - last.y };
      if (dot(u, v) > 0 && Math.abs(cross(u, v)) < 1e-3 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) out.pop();
    }
    out.push(p);
  }
  return out;
}

/** Leaves out pieces that a cable would run back over right away, as where its lane ends up beside its symbol. */
function withoutSpikes(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    for (let last = out.length - 1; last > 0; last--) {
      const u = { x: out[last].x - out[last - 1].x, y: out[last].y - out[last - 1].y };
      const v = { x: p.x - out[last].x, y: p.y - out[last].y };
      if (dot(u, v) >= 0 || Math.abs(cross(u, v)) > 1e-3 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) break;
      out.pop();
    }
    out.push(p);
  }
  return out;
}

/** Gives parallel pieces one common direction, whichever way their cables run. */
function orient(segs: Seg[]) {
  const angle = (s: Seg) => (Math.atan2(s.dir.y, s.dir.x) + 2 * Math.PI) % Math.PI;
  const used = segs.map(angle).sort((a, b) => a - b);
  // Start counting angles in the widest unused range, so that no two parallel pieces end up on both sides of it.
  let start = 0;
  let widest = -1;
  used.forEach((a, i) => {
    const next = i + 1 < used.length ? used[i + 1] : used[0] + Math.PI;
    if (next - a > widest) [widest, start] = [next - a, (a + next) / 2];
  });
  for (const s of segs) {
    const t = start + ((angle(s) - start + 2 * Math.PI) % Math.PI);
    const before = s.side;
    s.along = { x: Math.cos(t), y: Math.sin(t) };
    s.side = { x: -s.along.y, y: s.along.x };
    if (dot(before, s.side) < 0) s.shift = -s.shift;
  }
}

/**
 * The order of two cables of one box, seen from the box outward: positive when a lies on the positive side of b.
 * Follows both ways to where they part. As the ways form a tree, this puts all cables of the box in one order, that of
 * their elements around it, and cables in that order never have to cross.
 */
function around(a: NonNullable<Route['group']>, b: NonNullable<Route['group']>): number {
  let i = 1;
  let j = 1;
  let p = a.way[0];
  let heading: Pt | null = null;
  const tiny = 1e-6;
  for (;;) {
    while (i < a.way.length && Math.hypot(a.way[i].x - p.x, a.way[i].y - p.y) < tiny) i++;
    while (j < b.way.length && Math.hypot(b.way[j].x - p.x, b.way[j].y - p.y) < tiny) j++;
    const endA = i >= a.way.length;
    const endB = j >= b.way.length;
    if (endA || endB) {
      if (!heading || (endA && endB)) return 0;
      // Where the other one turns off right at the end of this one, this one lies on the outside of that turn.
      const other = endA ? b : a;
      const to = other.way[endA ? j : i];
      const turned = cross(heading, { x: to.x - p.x, y: to.y - p.y });
      const side = Math.abs(turned) > 1e-3 ? -turned : cross(heading, endA ? a.leaf : b.leaf);
      return Math.sign(side) * (endA ? 1 : -1);
    }
    const toA = { x: a.way[i].x - p.x, y: a.way[i].y - p.y };
    const toB = { x: b.way[j].x - p.x, y: b.way[j].y - p.y };
    const la = Math.hypot(toA.x, toA.y);
    const lb = Math.hypot(toB.x, toB.y);
    if (dot(toA, toB) <= 0 || Math.abs(cross(toA, toB)) > 1e-6 * la * lb) {
      if (!heading) return 0;
      const turn = (d: Pt) => Math.atan2(cross(heading!, d), dot(heading!, d));
      return Math.sign(turn(toA) - turn(toB));
    }
    const step = Math.min(la, lb);
    heading = { x: toA.x / la, y: toA.y / la };
    p = la <= lb ? a.way[i] : b.way[j];
    if (step === la) i++;
    if (step === lb) j++;
  }
}

/** Follows two cables from a shared stretch until they part: 1 when i leaves toward the positive side of travel, -1 when j does. */
function part(paths: Seg[][], i: Seg, j: Seg, travel: Pt): { side: number; at: Pt } {
  const stepI = dot(i.dir, travel) > 0 ? 1 : -1;
  const stepJ = dot(j.dir, travel) > 0 ? 1 : -1;
  let s: Seg | undefined = i;
  let q: Seg | undefined = j;
  for (;;) {
    const heading: Pt = stepI > 0 ? s.dir : { x: -s.dir.x, y: -s.dir.y };
    const endI: Pt = stepI > 0 ? s.b : s.a;
    const endJ: Pt = stepJ > 0 ? q.b : q.a;
    const nextI: Seg | undefined = paths[s.route][s.k + stepI];
    const nextJ: Seg | undefined = paths[q.route][q.k + stepJ];
    const turn = (n: Seg | undefined, step: number, from: Seg) => {
      if (!n) return 0;
      const to = n.lead && !from.fixed ? n.lead : { x: n.dir.x * step, y: n.dir.y * step };
      return Math.atan2(cross(heading, to), dot(heading, to));
    };
    const turnI = turn(nextI, stepI, s);
    const turnJ = turn(nextJ, stepJ, q);
    // Into the same port: which one turns in first follows from their order, and does not decide it.
    const portI = nextI && (nextI.port ?? (nextI.lead && paths[s.route][nextI.k + stepI]?.port));
    const portJ = nextJ && (nextJ.port ?? (nextJ.lead && paths[q.route][nextJ.k + stepJ]?.port));
    if (portI && portI === portJ) return { side: Math.abs(turnI - turnJ) > PARALLEL ? Math.sign(turnI - turnJ) : 0, at: endI };
    if (!near(endI, endJ)) {
      const iFirst = dot(endI, heading) < dot(endJ, heading);
      // One that ends here, while the other goes on, keeps to its symbol's own side.
      const leaves = (g: Seg, n: Seg | undefined, t: number) => {
        const aside = g.aside ?? (n?.port ? n.aside : undefined);
        return Math.sign(aside ? cross(heading, aside) : t);
      };
      return iFirst ? { side: leaves(s, nextI, turnI), at: endI } : { side: -leaves(q, nextJ, turnJ), at: endJ };
    }
    if (Math.abs(turnI - turnJ) > PARALLEL) return { side: Math.sign(turnI - turnJ), at: endI };
    if (!nextI || !nextJ) return { side: 0, at: endI };
    s = nextI;
    q = nextJ;
  }
}

/** For two pieces on the same line: whether i belongs on the positive side of j, so that they cross as little as possible. */
function sideOf(paths: Seg[][], i: Seg, j: Seg) {
  const ahead = part(paths, i, j, i.along);
  const back = part(paths, i, j, { x: -i.along.x, y: -i.along.y });
  back.side = -back.side;
  if (ahead.side && back.side && ahead.side !== back.side) {
    // One crossing is unavoidable. Pick the same end from every piece they share, so that there is only one.
    const first = ahead.at.x - back.at.x || ahead.at.y - back.at.y;
    return first < 0 ? ahead.side : back.side;
  }
  // Nothing to choose by: keep to the same side all the way along.
  return ahead.side || back.side || Math.sign(dot(i.dir, i.along)) * (i.route < j.route ? 1 : -1);
}

/** Orders pieces so that each comes after those that belong on its negative side, as far as that is possible. */
function sortBySide(count: number, after: number[][]) {
  const waiting = new Array<number>(count).fill(0);
  for (const list of after) for (const j of list) waiting[j]++;
  const left = new Set(waiting.keys());
  const place = new Array<number>(count);
  for (let n = 0; n < count; n++) {
    let best = -1;
    for (const i of left) {
      if (best < 0 || waiting[i] < waiting[best]) best = i;
      if (!waiting[best]) break;
    }
    left.delete(best);
    place[best] = n;
    for (const j of after[best]) waiting[j]--;
  }
  return place;
}

const startOf = (s: Seg) => add(s.a, s.side, s.shift);
const endOf = (s: Seg) => add(s.b, s.side, s.shift);

/** The points of a cable with its pieces shifted, and the stretch each piece now covers. */
function rebuild(path: Seg[]) {
  const pts: Pt[] = [startOf(path[0])];
  const spans: [Pt, Pt][] = [];
  let from = pts[0];
  path.forEach((s, k) => {
    const next = path[k + 1];
    if (!next) {
      spans.push([from, endOf(s)]);
      pts.push(endOf(s));
      return;
    }
    const corner = lineIntersection(startOf(s), s.dir, startOf(next), next.dir, 0.15);
    const to = corner ?? endOf(s);
    spans.push([from, to]);
    from = corner ?? startOf(next);
    pts.push(to);
    if (!corner) pts.push(from);
  });
  return { pts, spans };
}

/**
 * All pieces of one direction, in one order from the negative to the positive side. Pieces on different lines are in
 * the order of their lines. Those that share a line, or have a fixed piece in their way, are ordered by where they go.
 */
interface Band {
  segs: Seg[];
  /** Their first numbers among all pieces. */
  ids: number[];
  /** Place across, half the width, and the stretch covered along the band so far. */
  v: Float64Array;
  half: Float64Array;
  lo: Float64Array;
  hi: Float64Array;
  /** How far walls let each move to either side. */
  limits: [number, number][];
  /** Pieces with the same number are exactly parallel. */
  dir: Int32Array;
  /** Per piece, those nearby that are almost parallel to it, so that their distance changes along the way. */
  skewed: number[][];
  /** Which of two pieces, i < j as key i * n + j, comes first: 1 for i, -1 for j. */
  first: Map<number, number>;
  order: number[];
  dirty: boolean;
  /** What each sweep of the present order found last time. */
  known: Map<string, Known>;
}

/** A sweep's input and result, piece by piece. */
interface Known {
  start: Float64Array;
  floor: Float64Array;
  lo: Float64Array;
  hi: Float64Array;
  shift: Float64Array;
}
/** Pieces that can move also grow: only when further apart than this many pixels do they stay clear of each other. */
const MARGIN = 30;
/** Pieces that are almost parallel are compared up to this distance, in pixels: wider than a thick bundle. */
const NEARBY = 200;
/** Rounds of placing in which pieces may still give up a stretch they covered. */
const SETTLING = 4;
/** How often to try the other side of a fixed piece, and how often to seat cables at their ports. */
const ATTEMPTS = 2;
const SEATINGS = 3;

/** How far q's own line lies on the positive side of s's, at a place along s. */
function distance(s: Seg, q: Seg, at: number) {
  const slope = dot(q.along, s.side) / dot(q.along, s.along);
  return dot(q.a, s.side) - dot(s.a, s.side) + (at - dot(q.a, s.along)) * slope;
}

/** Finds every piece's shift, starting from the stretches that the pieces cover with their present shifts. */
function solve(paths: Seg[][], shares: (s: Seg, q: Seg) => boolean, grouped: (s: Seg, q: Seg) => number, gap: number) {
  const segs = paths.flat();
  orient(segs);
  const bands = bandsOf(segs);
  for (const b of bands) prefer(b, paths, shares, grouped, gap);
  // Pushed by its neighbours, a piece can still end up against a fixed one: then try the other side of that one.
  let best: { missed: number; shifts: number[] } | null = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    settle(paths, segs, bands, shares, gap);
    const tight = bands.map((b) => tightOnes(b, shares, gap));
    const missed = tight.reduce((n, t) => n + t.length, 0);
    const better = !best || missed < best.missed;
    if (better) best = { missed, shifts: segs.map((s) => s.shift) };
    if (!better || !missed) break;
    tight.forEach((pairs, k) => {
      for (const [i, j] of pairs) setFirst(bands[k], j, i);
      if (pairs.length) sortBand(bands[k]);
    });
  }
  segs.forEach((s, i) => (s.shift = best!.shifts[i]));
}

/** Sorts the pieces by direction. */
function bandsOf(segs: Seg[]): Band[] {
  const angle = segs.map((s) => Math.atan2(s.along.y, s.along.x));
  const byAngle = segs.map((_, i) => i).sort((a, b) => angle[a] - angle[b]);
  const out: Band[] = [];
  for (let from = 0, k = 1; k <= byAngle.length; k++) {
    if (k < byAngle.length && angle[byAngle[k]] - angle[byAngle[k - 1]] <= PARALLEL * 1.01) continue;
    const dirOf = new Map<number, number>();
    for (let i = from, dir = 0; i < k; i++) {
      if (i > from && angle[byAngle[i]] - angle[byAngle[i - 1]] > 1e-9) dir++;
      dirOf.set(byAngle[i], dir);
    }
    const { side } = segs[byAngle[(from + k - 1) >> 1]];
    const ids = byAngle.slice(from, k);
    from = k;
    const place = new Map(ids.map((i) => [i, dot(segs[i].a, side) + dot(segs[i].b, side)]));
    ids.sort((a, b) => place.get(a)! - place.get(b)!);
    const own = ids.map((i) => segs[i]);
    const n = ids.length;
    const dir = Int32Array.from(ids, (i) => dirOf.get(i)!);
    const lo = Float64Array.from(own, (s) => Math.min(dot(s.a, s.along), dot(s.b, s.along)));
    const hi = Float64Array.from(own, (s) => Math.max(dot(s.a, s.along), dot(s.b, s.along)));
    const skewed: number[][] = own.map(() => []);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (dir[i] === dir[j] || Math.abs(cross(own[i].along, own[j].along)) > PARALLEL) continue;
        const [from, to] = [Math.max(lo[i], lo[j]), Math.min(hi[i], hi[j])];
        if (from - to > MARGIN || Math.min(Math.abs(distance(own[i], own[j], from)), Math.abs(distance(own[i], own[j], to))) > NEARBY) continue;
        skewed[i].push(j);
        skewed[j].push(i);
      }
    }
    out.push({
      segs: own, ids, dir, skewed, first: new Map(), order: [], dirty: true, known: new Map(),
      v: Float64Array.from(own, (s) => dot(s.a, s.side)), half: Float64Array.from(own, (s) => s.width / 2),
      lo, hi,
      limits: own.map((s) => {
        let [least, most] = [-Infinity, Infinity];
        for (const w of s.walls ?? []) {
          if (dot(w.away, s.side) > 0) least = Math.max(least, -w.most);
          else most = Math.min(most, w.most);
        }
        return least > most ? [-Infinity, Infinity] : [least, most];
      }),
    });
  }
  return out;
}

function setFirst(b: Band, i: number, j: number) {
  if (i < j) b.first.set(i * b.segs.length + j, 1);
  else b.first.set(j * b.segs.length + i, -1);
}

/** Decides which of two pieces comes first where their lines do not tell: on one line, and next to fixed ones. */
function prefer(b: Band, paths: Seg[][], shares: (s: Seg, q: Seg) => boolean, grouped: (s: Seg, q: Seg) => number, gap: number) {
  const { segs, v, half, lo, hi, dir } = b;
  const n = segs.length;
  const reach = Math.max(...half) * 2 + gap;
  /** For each piece, the fixed ones right on its way, and on which side of them it would go: 1 for the positive one. */
  const inTheWay = new Map<number, [number, number][]>();
  const look = (i: number, j: number) => {
    const s = segs[i];
    const q = segs[j];
    if ((s.fixed && q.fixed) || ((s.fixed || q.fixed) && shares(s, q))) return;
    const from = Math.max(lo[i], lo[j]);
    const to = Math.min(hi[i], hi[j]);
    const same = dir[i] === dir[j];
    if (!same && to < from) return;
    const delta = same ? v[i] - v[j] : -distance(s, q, (from + to) / 2);
    const near = Math.abs(delta) <= SAME;
    const close = half[i] + half[j] + gap;
    const beside = (s.fixed || q.fixed) && to - from > TOUCH && Math.abs(delta) < close;
    if (near && to - from <= TOUCH) return;
    if (!near && !beside && same) return;
    const inGroup = near ? grouped(s, q) : 0;
    // Cables run from their element to the box, so against the order seen from the box.
    const iAfter = near ? (inGroup ? -inGroup * dot(s.dir, s.along) : sideOf(paths, s, q)) > 0 : delta > 0;
    if (!inGroup && beside) {
      const [mover, other, side] = s.fixed ? [j, i, iAfter ? -1 : 1] : [i, j, iAfter ? 1 : -1];
      inTheWay.set(mover, [...(inTheWay.get(mover) ?? []), [other, side]]);
    } else if (iAfter) setFirst(b, j, i);
    else setFirst(b, i, j);
  };
  const byLine = segs.map((_, i) => i).sort((x, y) => v[x] - v[y]);
  byLine.forEach((i, at) => {
    for (let k = at + 1; k < n && v[byLine[k]] - v[i] < reach; k++) if (dir[byLine[k]] === dir[i]) look(Math.min(i, byLine[k]), Math.max(i, byLine[k]));
    for (const j of b.skewed[i]) if (j > i) look(i, j);
  });
  // A straight piece cannot weave between them: it passes all on the side that suits most.
  for (const [mover, list] of inTheWay) {
    const side = list.reduce((sum, w) => sum + w[1], 0) || list[0][1];
    for (const [other] of list) side > 0 ? setFirst(b, other, mover) : setFirst(b, mover, other);
  }
  sortBand(b);
}

/** Puts the pieces in one order. Only stretches where some go against that of their lines have to be worked out. */
function sortBand(b: Band) {
  const n = b.segs.length;
  const last = b.segs.map((_, i) => i);
  for (const [key, first] of b.first) {
    if (first > 0) continue;
    const i = Math.floor(key / n);
    last[i] = Math.max(last[i], key % n);
  }
  b.order = [];
  b.known.clear();
  for (let from = 0; from < n; ) {
    let to = last[from];
    for (let i = from; i <= to; i++) to = Math.max(to, last[i]);
    const count = to - from + 1;
    if (count === 1) b.order.push(from);
    else {
      const after: number[][] = Array.from({ length: count }, () => []);
      for (let i = 0; i < count; i++) {
        for (let j = i + 1; j < count; j++) {
          const [x, y] = [from + i, from + j];
          // Those that never get to run side by side do not need an order, and asking for one could contradict the rest.
          if (Math.min(b.hi[x], b.hi[y]) - Math.max(b.lo[x], b.lo[y]) <= (b.segs[x].fixed || b.segs[y].fixed ? TOUCH : -MARGIN)) continue;
          const lines = b.v[y] - b.v[x];
          const first = b.first.get(x * n + y) ?? (Math.abs(lines) > SAME ? lines : 0);
          if (first > 0) after[i].push(j);
          else if (first < 0) after[j].push(i);
        }
      }
      const place = sortBySide(count, after);
      const block = new Array<number>(count);
      place.forEach((p, i) => (block[p] = from + i));
      b.order.push(...block);
    }
    from = to + 1;
  }
}

/** Places the cables of all bands side by side. Moving one changes how far those it leads to reach, so this repeats. */
function settle(paths: Seg[][], segs: Seg[], bands: Band[], shares: (s: Seg, q: Seg) => boolean, gap: number) {
  const home: [Band, number][] = new Array(segs.length);
  for (const b of bands) {
    b.ids.forEach((id, i) => (home[id] = [b, i]));
    b.dirty = true;
  }
  const start: number[] = [];
  paths.reduce((n, path) => (start.push(n), n + path.length), 0);
  let moved = new Set(paths.keys());
  for (let round = 0; round < 100 && moved.size; round++) {
    for (const route of moved) {
      rebuild(paths[route]).spans.forEach(([p, q], k) => {
        const [b, i] = home[start[route] + k];
        const { along } = b.segs[i];
        const [t1, t2] = [dot(p, along), dot(q, along)];
        let [lo, hi] = t1 < t2 ? [t1, t2] : [t2, t1];
        // After a few rounds, a stretch once covered stays taken, so that this comes to an end.
        if (round >= SETTLING) [lo, hi] = [Math.min(lo, b.lo[i]), Math.max(hi, b.hi[i])];
        if (Math.abs(lo - b.lo[i]) > 1e-6 || Math.abs(hi - b.hi[i]) > 1e-6) [b.lo[i], b.hi[i], b.dirty] = [lo, hi, true];
      });
    }
    moved = new Set();
    for (const b of bands) if (b.dirty) stack(b, shares, gap, moved);
  }
}

/** How much more q must be shifted than s, which comes before it, for them to be far enough apart. */
function needed(b: Band, i: number, j: number, gap: number) {
  const close = b.half[i] + b.half[j] + gap;
  if (b.dir[i] === b.dir[j]) return close + b.v[i] - b.v[j];
  const [s, q] = [b.segs[i], b.segs[j]];
  if (dot(s.along, q.along) < 0) return -Infinity;
  return close - Math.min(distance(s, q, Math.max(b.lo[i], b.lo[j])), distance(s, q, Math.min(b.hi[i], b.hi[j])));
}

/** With more changes than this since the last time, a sweep starts from scratch. */
const MANY = 24;

/**
 * Sweeps over a band in its order, and stacks each cable on the outline of those before it, starting from the given
 * shifts. sign -1 does the same from the other side; shifts are then counted that way too. Whatever stays below floor
 * is of no interest, so looking back from a cable stops as soon as nothing further back reaches it.
 *
 * known: what the same sweep found last time. Only cables next to a change since then are placed anew.
 */
function sweep(b: Band, sign: 1 | -1, shift: Float64Array, floor: Float64Array | null, holdFixed: boolean, place: Int32Array, shares: (s: Seg, q: Seg) => boolean, gap: number, known: Known, fresh: boolean) {
  const { segs, order, v, half, lo, hi, dir, skewed } = b;
  const n = segs.length;
  // In the order of the sweep: where each one's far edge ends up, what it covers, and how far all up to it reach.
  const edge = new Float64Array(n);
  const from = new Float64Array(n);
  const to = new Float64Array(n);
  const tops = new Float64Array(n + 1);
  tops[0] = -Infinity;
  // What changed so far: the stretch, and how far it reached or reaches.
  const changedFrom = new Float64Array(MANY);
  const changedTo = new Float64Array(MANY);
  const changedTop = new Float64Array(MANY);
  const changed = new Int32Array(MANY);
  let changes = 0;
  for (let k = 0; k < n; k++) {
    const j = order[sign > 0 ? k : n - 1 - k];
    const q = segs[j];
    let x = shift[j];
    const low = floor ? sign * floor[j] : -Infinity;
    const moved = fresh || known.lo[j] !== lo[j] || known.hi[j] !== hi[j];
    if (!q.fixed || !holdFixed) {
      const own = sign * v[j] - half[j] - gap;
      let same = !moved && changes <= MANY && known.start[j] === x && known.floor[j] === low;
      if (same) {
        const reach = own + Math.max(known.shift[j], low) - 1e-9;
        for (let c = 0; same && c < changes; c++) same = changedTo[c] <= lo[j] || changedFrom[c] >= hi[j] || (dir[changed[c]] === dir[j] ? changedTop[c] < reach : !skewed[j].includes(changed[c]));
      }
      known.start[j] = x;
      known.floor[j] = low;
      if (same) x = known.shift[j];
      else {
        const [start, end] = [lo[j] + TOUCH, hi[j] - TOUCH];
        let reach = own + x;
        const least = Math.max(reach, own + low);
        for (let m = k - 1; m >= 0 && tops[m + 1] > reach && tops[m + 1] > least; m--) {
          if (edge[m] <= reach || to[m] <= start || from[m] >= end) continue;
          const i = order[sign > 0 ? m : n - 1 - m];
          if (dir[i] !== dir[j] || ((q.fixed || segs[i].fixed) && ((q.fixed && segs[i].fixed) || shares(segs[i], q)))) continue;
          reach = edge[m];
        }
        x = Math.max(x, reach - own);
        for (const i of skewed[j]) {
          if (sign > 0 ? place[i] > place[j] : place[i] < place[j]) continue;
          const s = segs[i];
          if (Math.min(hi[i], hi[j]) - Math.max(lo[i], lo[j]) <= TOUCH || ((s.fixed || q.fixed) && ((s.fixed && q.fixed) || shares(s, q)))) continue;
          x = Math.max(x, shift[i] + (sign > 0 ? needed(b, i, j, gap) : needed(b, j, i, gap)));
        }
      }
      shift[j] = x;
    }
    const top = sign * v[j] + half[j];
    if (moved || known.shift[j] !== x) {
      if (changes < MANY) {
        changed[changes] = j;
        changedFrom[changes] = fresh ? lo[j] : Math.min(lo[j], known.lo[j]);
        changedTo[changes] = fresh ? hi[j] : Math.max(hi[j], known.hi[j]);
        changedTop[changes] = top + (fresh ? x : Math.max(x, known.shift[j]));
      }
      changes++;
      known.shift[j] = x;
      known.lo[j] = lo[j];
      known.hi[j] = hi[j];
    }
    edge[k] = top + x;
    from[k] = hi[j] - lo[j] > TOUCH ? lo[j] : Infinity;
    to[k] = hi[j];
    tops[k + 1] = Math.max(tops[k], edge[k]);
  }
}

/** Places the cables of a band as close to their routes as their distances allow. */
function stack(b: Band, shares: (s: Seg, q: Seg) => boolean, gap: number, moved: Set<number>) {
  b.dirty = false;
  const { segs, limits } = b;
  const n = segs.length;
  const place = new Int32Array(n);
  b.order.forEach((i, k) => (place[i] = k));
  /** The smallest shifts from start on toward one side that keep every distance; only what goes beyond floor counts. */
  const go = (name: string, sign: 1 | -1, start: (i: number) => number, floor: Float64Array | null, holdFixed = false) => {
    const from = new Float64Array(n);
    for (let i = 0; i < n; i++) from[i] = sign * start(i);
    let known = b.known.get(name);
    const fresh = !known;
    if (!known) b.known.set(name, (known = { start: new Float64Array(n), floor: new Float64Array(n), lo: new Float64Array(n), hi: new Float64Array(n), shift: new Float64Array(n) }));
    sweep(b, sign, from, floor, holdFixed, place, shares, gap, known, fresh);
    for (let i = 0; i < n; i++) from[i] = sign * (floor ? Math.max(sign * floor[i], from[i]) : from[i]);
    return from;
  };
  const middle = (p: Float64Array, q: Float64Array) => p.map((x, i) => (x + q[i]) / 2);
  // Only to the positive side, and only to the negative side: both keep every distance, and so does the middle between
  // them, which leaves a bundle centered on its route.
  let at = middle(go('up', 1, () => 0, null), go('down', -1, () => 0, null));
  // Next to a wall, a bundle grows away from it. Between two walls that leave no room for that, it stays in the middle.
  if (limits.some(([least, most], i) => at[i] < least || at[i] > most)) {
    const least = (i: number) => limits[i][0];
    const most = (i: number) => limits[i][1];
    at = middle(go('least of most', 1, least, go('most', -1, most, at)), go('most of least', -1, most, go('least', 1, least, at)));
  }
  // Then keep clear of the pieces that cannot move. This too leaves the distances between the others intact.
  const held = (free: number) => (i: number) => (segs[i].fixed ? 0 : free);
  at = go('below fixed', -1, held(Infinity), go('above fixed', 1, held(-Infinity), at, true), true);
  // The middle leaves what lies next to a bundle further out than it has to be: back toward their routes, as far as the
  // distances allow. Each goes no further than it was, so nothing gets closer to what it kept clear of.
  const right = go('back from the right', 1, (i) => (segs[i].fixed ? 0 : Math.min(at[i], 0)), null, true).map((x, i) => Math.min(x, at[i]));
  at = go('back from the left', -1, (i) => (segs[i].fixed ? 0 : Math.max(right[i], 0)), null, true).map((x, i) => Math.max(x, right[i]));
  segs.forEach((s, i) => {
    const shift = s.fixed ? 0 : at[i];
    if (Math.abs(shift - s.shift) > 1e-9) moved.add(s.route);
    s.shift = shift;
  });
}

/** Pairs, in order, where a piece that cannot move leaves too little room. */
function tightOnes(b: Band, shares: (s: Seg, q: Seg) => boolean, gap: number) {
  const { segs, dir, v, half, lo, hi } = b;
  const out: [number, number][] = [];
  const place = new Int32Array(segs.length);
  b.order.forEach((i, k) => (place[i] = k));
  for (let i = 0; i < segs.length; i++) {
    if (!segs[i].fixed) continue;
    const look = (j: number) => {
      if (segs[j].fixed || Math.min(hi[i], hi[j]) - Math.max(lo[i], lo[j]) <= TOUCH || shares(segs[i], segs[j])) return;
      const [x, y] = place[i] < place[j] ? [i, j] : [j, i];
      if (segs[y].shift - segs[x].shift < needed(b, x, y, gap) - 0.1) out.push([x, y]);
    };
    for (let j = 0; j < segs.length; j++) {
      const beyond = (v[j] + segs[j].shift - v[i]) * (place[j] > place[i] ? 1 : -1);
      if (beyond < half[i] + half[j] + gap && dir[i] === dir[j]) look(j);
    }
    b.skewed[i].forEach(look);
  }
  return out;
}

const back = (d: Pt): Pt => ({ x: -d.x, y: -d.y });

/**
 * Leads every cable from its lane to the line of its port. On each side of that line, the nearest cable turns in first
 * and the next ones pass it, each turning in closer to the symbol. Returns whether that changed anything.
 * pushed: how much earlier the cables of a port turn in, because others pass right in front of it.
 */
function seat(paths: Seg[][], routes: Route[], gap: number, pushed: Map<string, number>) {
  interface Arrival {
    path: Seg[];
    last: boolean;
    lane: Seg;
    /** Away from the symbol, and across. */
    out: Pt;
    across: Pt;
    port: Pt;
    entry: number;
    /** How far across the lane lies, as drawn. */
    x: number;
    depth: number;
  }
  const groups = new Map<string, Arrival[]>();
  /** The point of a lane's own line at some distance in front of the port. */
  const inFront = (a: Arrival, depth: number) => {
    const from = a.lane.a;
    const rest = depth - dot({ x: from.x - a.port.x, y: from.y - a.port.y }, a.out);
    return add(from, a.lane.dir, rest / dot(a.lane.dir, a.out));
  };
  paths.forEach((path, route) => {
    const ends = routes[route].ports;
    if (!ends) return;
    for (const last of [false, true]) {
      const n = path.length - 1;
      const stub = path[last ? n : 0];
      if (ends[last ? 1 : 0].edge) continue;
      const next = path[last ? n - 1 : 1];
      const lane = next.lead ? path[last ? n - 2 : 2] : next;
      // A cable that comes in at an angle meets the line of its port by itself.
      if (Math.abs(cross(lane.dir, stub.dir)) > 0.05) continue;
      const out = last ? back(stub.dir) : stub.dir;
      const a: Arrival = { path, last, lane, out, across: { x: -out.y, y: out.x }, port: last ? stub.b : stub.a, entry: ends[last ? 1 : 0].entry, x: 0, depth: 0 };
      const p = add(inFront(a, a.entry), lane.side, lane.shift);
      a.x = dot({ x: p.x - a.port.x, y: p.y - a.port.y }, a.across);
      const key = `${stub.port} ${out.x.toFixed(1)} ${out.y.toFixed(1)}`;
      groups.set(key, [...(groups.get(key) ?? []), a]);
    }
  });

  let changed = false;
  for (const [key, group] of groups) {
    const room = Math.min(...group.map((a) => dot({ x: (a.last ? a.lane.a : a.lane.b).x - a.port.x, y: (a.last ? a.lane.a : a.lane.b).y - a.port.y }, a.out)));
    for (const { path, last, out } of group) {
      const step = path[last ? path.length - 2 : 1];
      const more = (pushed.get(key) ?? 0) + (step.lead ? step.shift * dot(step.side, out) : 0);
      if (more > (pushed.get(key) ?? 0) + 0.1 && more < room / 2) pushed.set(key, more);
    }
    for (const a of group) a.entry += pushed.get(key) ?? 0;
    let first = 0;
    for (const sign of [1, -1]) {
      const side = group.filter((a) => a.x * sign > 0.05).sort((a, b) => Math.abs(b.x) - Math.abs(a.x));
      side.forEach((a, i) => (a.depth = i ? side[i - 1].depth + (side[i - 1].lane.width + a.lane.width) / 2 + gap : a.entry));
      first = Math.max(first, side.length ? side[side.length - 1].depth : 0);
    }
    first = Math.max(first, group[0].entry);
    for (const sign of [1, -1, 0]) {
      const side = group.filter((a) => (Math.abs(a.x) > 0.05 ? Math.sign(a.x) : 0) === sign);
      // The nearest ones of both sides turn in together, so that neither passes close to the other's way in.
      const more = first - Math.max(...side.map((a) => a.depth));
      for (const a of side) a.depth = sign ? a.depth + more : first;
    }
    for (const a of group) {
      const { path, last, lane, across, x } = a;
      // A cable that starts close by cannot turn in before its start.
      const far = last ? lane.a : lane.b;
      a.depth = Math.min(a.depth, Math.max(1, dot({ x: far.x - a.port.x, y: far.y - a.port.y }, a.out) - 1));
      const front = add(a.port, a.out, a.depth);
      const own = inFront(a, a.depth);
      const stub = path[last ? path.length - 1 : 0];
      let moved = Math.hypot((last ? stub.a : stub.b).x - front.x, (last ? stub.a : stub.b).y - front.y) > 0.01;
      if (last) [stub.a, lane.b] = [front, own];
      else [stub.b, lane.a] = [front, own];
      let step = path[last ? path.length - 2 : 1];
      if (!step.lead) {
        if (Math.abs(x) <= 0.05) {
          changed ||= moved;
          continue;
        }
        step = { ...lane, walls: undefined, lead: { x: across.x * Math.sign(x), y: across.y * Math.sign(x) }, shift: 0 };
        path.splice(last ? path.length - 1 : 1, 0, step);
        path.forEach((s, k) => (s.k = k));
        moved = true;
      }
      const side = add(front, across, x);
      if (last) [step.a, step.b] = [side, front];
      else [step.a, step.b] = [front, side];
      if (Math.abs(x) > 0.05) {
        const dir = { x: across.x * Math.sign(x) * (last ? -1 : 1), y: across.y * Math.sign(x) * (last ? -1 : 1) };
        if (dot(dir, step.dir) < 0.5) moved = true;
        step.dir = dir;
      }
      if (!moved) continue;
      step.shift = 0;
      changed = true;
    }
  }
  return changed;
}

/**
 * Ends cables on the edge of their box. Those of a bundle that is wider than the edge pass beside the box and turn
 * into its side, the nearest one first, so that they do not cross.
 */
function enterBoxes(drawn: { pts: Pt[]; width: number }[], routes: Route[], upp: number, gap: number) {
  interface Beside { pts: Pt[]; last: boolean; edge: Edge; over: number; sign: number; size: number }
  const beside = new Map<string, Beside[]>();
  drawn.forEach(({ pts, width }, i) => {
    routes[i].ports?.forEach(({ at, edge }, last) => {
      if (!edge || pts.length < 2) return;
      const n = last ? pts.length - 1 : 0;
      const before = pts[last ? n - 1 : 1];
      const way = { x: pts[n].x - before.x, y: pts[n].y - before.y };
      const mid = { x: at.x / upp, y: at.y / upp };
      const speed = dot(way, edge.out);
      if (speed < -1e-6) pts[n] = add(pts[n], way, dot({ x: mid.x - pts[n].x, y: mid.y - pts[n].y }, edge.out) / speed);
      const c = dot({ x: pts[n].x - mid.x, y: pts[n].y - mid.y }, { x: -edge.out.y, y: edge.out.x });
      const over = Math.max(c - edge.hi / upp, edge.lo / upp - c);
      if (over <= 0) return;
      const sign = c > 0 ? 1 : -1;
      const key = [edge.box, edge.out.x.toFixed(1), edge.out.y.toFixed(1), sign].join(' ');
      beside.set(key, [...(beside.get(key) ?? []), { pts, last: !!last, edge, over, sign, size: width + gap }]);
    });
  });
  for (const list of beside.values()) {
    list.sort((a, b) => a.over - b.over);
    // Those that pass on the other end of the box may turn in too: each gets half of the side.
    const fit = Math.min(1, list[0].edge.depth / upp / 2 / list.reduce((sum, b) => sum + b.size, 0));
    let depth = 0;
    for (const { pts, last, edge, over, sign, size } of list) {
      const corner = add(pts[last ? pts.length - 1 : 0], edge.out, -(depth + size / 2) * fit);
      depth += size;
      const end = add(corner, { x: -edge.out.y, y: edge.out.x }, -sign * over);
      if (last) pts.splice(pts.length - 1, 1, corner, end);
      else pts.splice(0, 1, end, corner);
    }
  }
}

/** The walls that a piece runs along, on either side, with how far it may move toward them. All in pixels. */
function wallsAlong(s: Seg, { segs, keep }: Surroundings): Seg['walls'] {
  const across = { x: -s.dir.y, y: s.dir.x };
  const near: (number | null)[] = [null, null];
  const from = dot(s.a, s.dir);
  const to = dot(s.b, s.dir);
  for (const w of segs) {
    const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    if (Math.abs(cross(s.dir, { x: w.b.x - w.a.x, y: w.b.y - w.a.y })) > PARALLEL * l) continue;
    const [t1, t2] = [dot(w.a, s.dir), dot(w.b, s.dir)];
    if (Math.min(to, Math.max(t1, t2)) - Math.max(from, Math.min(t1, t2)) < 1) continue;
    const away = dot(s.a, across) - dot(w.a, across);
    const i = away > 0 ? 0 : 1;
    const most = Math.max(0, Math.abs(away) - w.half - keep);
    if (near[i] == null || most < near[i]!) near[i] = most;
  }
  return near.flatMap((most, i) => (most == null ? [] : [{ away: i ? { x: -across.x, y: -across.y } : across, most }]));
}

/**
 * The routes as drawn: parallel cables are gap pixels apart, edge to edge, and keep their distance from walls.
 * upp: plan units per screen pixel. straightenBelow: see WiringSettings.
 */
export function spreadCables(routes: Route[], upp: number, gap: number, room?: Surroundings, straightenBelow = 0): Map<string, Pt[]> {
  const out = new Map<string, Pt[]>();
  const paths: Seg[][] = [];
  const used: Route[] = [];
  const zero = { x: 0, y: 0 };
  const px = (p: Pt): Pt => ({ x: p.x / upp, y: p.y / upp });
  const walls = room?.keep ? { segs: room.segs.map((w) => ({ a: px(w.a), b: px(w.b), half: w.half / upp })), keep: room.keep / upp } : null;
  for (const r of routes) {
    const pts = corners(r.pts.map(px));
    const route = used.length;
    const seg = (a: Pt, b: Pt, more: Partial<Seg> = {}): Seg => {
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      return { route, k: 0, a, b, dir: { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, along: zero, side: zero, width: r.width, shift: 0, ...more };
    };
    const path = pts.slice(1).map((b, k) => seg(pts[k], b, { fixed: !r.ports }));
    if (!path.length) {
      out.set(r.id, r.pts);
      continue;
    }
    if (r.ports) {
      const [first, last] = r.ports;
      const between = path.length;
      if (!first.edge) path.unshift(seg(px(first.at), pts[0], { fixed: true, port: endKey(first), aside: first.aside }));
      if (!last.edge) path.push(seg(pts[pts.length - 1], px(last.at), { fixed: true, port: endKey(last), aside: last.aside }));
      // A route that ends with a piece across the way in has been led there from its lane.
      const n = path.length;
      if (!first.edge && between > (last.edge ? 1 : 2) && Math.abs(cross(path[1].dir, path[0].dir)) > 0.999) path[1].lead = back(path[1].dir);
      if (!last.edge && between > 1 && Math.abs(cross(path[n - 2].dir, path[n - 1].dir)) > 0.999) path[n - 2].lead = path[n - 2].dir;
    }
    path.forEach((s, k) => (s.k = k));
    if (walls) for (const s of path) if (!s.fixed && !s.lead) s.walls = wallsAlong(s, walls);
    // The ends of a box's edge hold cables like walls do: a bundle that fits stays between them.
    r.ports?.forEach(({ edge }, k) => {
      if (!edge) return;
      const s = path[k ? path.length - 1 : 0];
      const along = { x: -edge.out.y, y: edge.out.x };
      s.walls = [...(s.walls ?? []), { away: back(along), most: Math.max(0, edge.hi / upp - r.width / 2) }, { away: along, most: Math.max(0, -edge.lo / upp - r.width / 2) }];
    });
    used.push(r);
    paths.push(path);
  }
  const ports = used.map((r) => new Set(r.ports?.filter((p) => !p.edge).map(endKey)));
  const shares = (s: Seg, q: Seg) => (s.port != null && ports[q.route].has(s.port)) || (q.port != null && ports[s.route].has(q.port));

  const known = new Map<number, number>();
  const grouped = (s: Seg, q: Seg) => {
    const [a, b] = [used[s.route].group, used[q.route].group];
    if (!a || !b || a.id !== b.id || s.route === q.route) return 0;
    const [lo, hi] = [Math.min(s.route, q.route), Math.max(s.route, q.route)];
    const key = lo * used.length + hi;
    let side = known.get(key);
    if (side == null) known.set(key, (side = around(used[lo].group!, used[hi].group!)));
    return s.route === lo ? side : -side;
  };

  // Seating cables at their ports changes how long their lanes are, which can move them once more. Solving again from
  // where they ended up also drops distances that were only needed on the way there.
  const pushed = new Map<string, number>();
  const seen = new Set<string>();
  for (let round = 0; round < SEATINGS; round++) {
    solve(paths, shares, grouped, gap);
    const now = paths.map((p) => p.map((s) => s.shift.toFixed(1)).join()).join(';');
    if (!seat(paths, used, gap, pushed) || seen.has(now)) break;
    seen.add(now);
  }
  solve(paths, shares, grouped, gap);
  const drawn = paths.map((path, route) => ({ pts: corners(withoutSpikes(corners(rebuild(path).pts))), width: used[route].width }));
  enterBoxes(drawn, used, upp, gap);
  straightenDrawn(drawn, straightenBelow, gap, walls);
  drawn.forEach(({ pts }, route) => out.set(used[route].id, pts.map((p) => ({ x: p.x * upp, y: p.y * upp }))));
  return out;
}
