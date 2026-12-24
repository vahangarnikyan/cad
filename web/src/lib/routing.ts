import type { El, FloorDesign, Pt, Wire, WiringSettings } from '../types';
import { isFree } from './elements';
import { dist, segmentsCross } from './geometry';
import { straightenRoutes } from './straighten';
import { wallSegments } from './walls/model';

/** The way of every cable on the plan, from the fed element to its source, by cable id. */
export type Routes = Map<string, Pt[]>;

/** Relative costs of a route, per plan unit. A stretch of ceiling that nothing is clipped to yet costs CLIP. */
const CLIP = 1;
const CABLE = 0.5;
/** Drilling through a wall and turning a corner cost as much as this part of the group's extent. */
const WALL = 0.12;
const BEND = 0.01;
/** Lines closer than this part of the group's extent are run as one. */
const MERGE = 0.01;
/** The same next to the box: cables coming in need room there to turn in one after another. */
const CLEAR = 0.08;

/** Running beside a wall, closer than the distance to keep, costs this much more per plan unit. */
const HUG = 4;
/** What running through the open room costs more per plan unit than along a wall, when choosing between ways that are otherwise as good. */
const OPEN = 0.004;
/** A cable up to this far from a wall runs along it, in meters, or up to twice the distance to keep. */
const ALONG = 0.3;
/** Share of the distance to keep below which a route counts as too close to a wall. */
const CLOSE = 0.7;

/** What routes have to know about the walls. */
export interface Surroundings {
  segs: { a: Pt; b: Pt; half: number }[];
  /** Distance to keep from walls, in plan units. */
  keep: number;
  /** Up to how far from a wall a cable runs along it, for choosing between ways that are as good. */
  along?: number;
}

export const surroundings = (design: FloorDesign, settings: WiringSettings, scale: number): Surroundings => ({
  segs: wallSegments(design.walls).map(({ a, b, thickness }) => ({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, half: thickness / 2 })),
  keep: settings.wallDistance / scale,
  along: Math.max(2 * settings.wallDistance, ALONG) / scale,
});

const crossings = (a: Pt, b: Pt, { segs }: Surroundings) => segs.reduce((n, s) => n + (segmentsCross(a, b, s.a, s.b) ? 1 : 0), 0);

/** How much of the way from a to b, along x or y, runs right beside a wall. */
function besideWalls(a: Pt, b: Pt, { segs, keep }: Surroundings) {
  if (!keep) return 0;
  const [axis, across] = Math.abs(a.x - b.x) > Math.abs(a.y - b.y) ? (['x', 'y'] as const) : (['y', 'x'] as const);
  const [lo, hi] = [Math.min(a[axis], b[axis]), Math.max(a[axis], b[axis])];
  let most = 0;
  for (const s of segs) {
    if (Math.abs(s.a[across] - s.b[across]) > 0.1 * Math.abs(s.a[axis] - s.b[axis])) continue;
    if (Math.abs((s.a[across] + s.b[across]) / 2 - a[across]) >= s.half + keep * CLOSE) continue;
    most = Math.max(most, Math.min(hi, Math.max(s.a[axis], s.b[axis])) - Math.max(lo, Math.min(s.a[axis], s.b[axis])));
  }
  return most;
}

/** How much of the way from a to b, along x or y, has no wall next to it. */
function inTheOpen(a: Pt, b: Pt, { segs, along = 0 }: Surroundings) {
  const [axis, across] = Math.abs(a.x - b.x) > Math.abs(a.y - b.y) ? (['x', 'y'] as const) : (['y', 'x'] as const);
  const [lo, hi] = [Math.min(a[axis], b[axis]), Math.max(a[axis], b[axis])];
  const near = segs
    .filter((s) => Math.abs(s.a[across] - s.b[across]) <= 0.1 * Math.abs(s.a[axis] - s.b[axis]))
    .filter((s) => Math.abs((s.a[across] + s.b[across]) / 2 - a[across]) <= s.half + along)
    .map((s) => [Math.min(s.a[axis], s.b[axis]), Math.max(s.a[axis], s.b[axis])])
    .sort((p, q) => p[0] - q[0]);
  let open = 0;
  let end = lo;
  for (const [from, to] of near) {
    open += Math.max(0, Math.min(from, hi) - end);
    end = Math.max(end, Math.min(to, hi));
  }
  return open + hi - end;
}

/** An element, and the point in front of its wall from where its cables run along or across the room. Without a wall behind it, that is the element itself. */
interface Stop {
  el: Pt;
  front: Pt;
}
function stopOf(e: El, { segs, keep }: Surroundings): Stop {
  const el = { x: e.x, y: e.y };
  if (isFree(e) || !keep) return { el, front: el };
  const angle = (e.rot * Math.PI) / 180;
  // Without the rounding errors that would make straight lines slightly slanted.
  const out = { x: Math.round(Math.cos(angle) * 1e6) / 1e6, y: Math.round(Math.sin(angle) * 1e6) / 1e6 };
  // Where the opposite wall is close, stay in the middle.
  let room = Infinity;
  let mounted = false;
  for (const { a, b, half } of segs) {
    const d = { x: b.x - a.x, y: b.y - a.y };
    const slope = out.x * d.y - out.y * d.x;
    if (Math.abs(slope) < 1e-9) continue;
    const t = ((a.x - el.x) * d.y - (a.y - el.y) * d.x) / slope;
    const u = ((a.x - el.x) * out.y - (a.y - el.y) * out.x) / slope;
    // On the face of this wall, or inside it, as with findMount. Around a corner, the face is longer than the line in the middle.
    const past = half / Math.hypot(d.x, d.y);
    if (Math.abs(t) <= 2 * half * 1.01 && u >= -past && u <= 1 + past) mounted = true;
    if (t > half && u >= 0 && u <= 1) room = Math.min(room, t - half);
  }
  if (!mounted) return { el, front: el };
  const depth = Math.min(keep, room / 2);
  return { el, front: { x: el.x + out.x * depth, y: el.y + out.y * depth } };
}

/** Routes of boxes planned before, by all that they depend on: while something is moved, those of other boxes stay. */
const planned = new Map<string, Pt[][]>();
const REMEMBER = 300;
/** Distance between cables of different boxes that a slanted piece may not go below, in meters. */
const ROOM = 0.1;

/**
 * Plans all cables of a floor. Those that go to the same box share their route for as long as that pays off, and all
 * keep their distance from the walls. scale: meters per plan unit.
 */
export function planRoutes(design: FloorDesign, settings: WiringSettings, scale: number): Routes {
  const routes: Routes = new Map();
  const around = surroundings(design, settings, scale);
  const els = new Map(design.elements.map((e) => [e.id, e]));
  const groups = new Map<string, { wire: Wire; el: El }[]>();
  for (const wire of design.wires) {
    const a = els.get(wire.from);
    const b = els.get(wire.to);
    if (!a || !b) continue;
    if (wire.waypoints.length || settings.wireStyle === 'straight') {
      routes.set(wire.id, [{ x: a.x, y: a.y }, ...wire.waypoints.map(({ x, y }) => ({ x, y })), { x: b.x, y: b.y }]);
      continue;
    }
    const group = groups.get(b.id);
    if (group) group.push({ wire, el: a });
    else groups.set(b.id, [{ wire, el: a }]);
  }
  const walls = JSON.stringify([around, settings.groupExtraPercent]);
  for (const [id, group] of groups) {
    const box = stopOf(els.get(id)!, around);
    const stops = group.map((g) => stopOf(g.el, around));
    const key = JSON.stringify([box, stops]) + walls;
    const paths = planned.get(key) ?? shareRoutes(box, stops, around, 1 + settings.groupExtraPercent / 100);
    // The ones used last are at the end.
    planned.delete(key);
    planned.set(key, paths);
    group.forEach((g, i) => routes.set(g.wire.id, paths[i]));
  }
  for (const key of planned.keys()) {
    if (planned.size <= REMEMBER) break;
    planned.delete(key);
  }
  return straightenRoutes(routes, [...groups.values()].map((g) => g.map(({ wire }) => wire.id)), settings.straightenBelow, around, ROOM / scale);
}

/** Distinct coordinates, the hub's own among them, with those that nearly coincide taken together. */
function lines(hub: number, values: number[], extra: number[], extent: number) {
  const out = [hub];
  const side = (list: number[]) => {
    let last = hub;
    for (const v of list) {
      if (Math.abs(v - last) <= (last === hub ? CLEAR : MERGE) * extent) continue;
      out.push(v);
      last = v;
    }
  };
  side(values.filter((v) => v > hub).sort((a, b) => a - b));
  side(values.filter((v) => v < hub).sort((a, b) => b - a));
  for (const v of extra) if (out.every((o) => Math.abs(v - o) > MERGE * extent)) out.push(v);
  return out.sort((a, b) => a - b);
}
const nearest = (list: number[], v: number) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);

/** Smallest-first queue of numbers with a priority. */
class Queue {
  private items: [cost: number, value: number][] = [];
  get size() {
    return this.items.length;
  }
  push(cost: number, value: number) {
    const h = this.items;
    let i = h.push([cost, value]) - 1;
    while (i) {
      const up = (i - 1) >> 1;
      if (h[up][0] <= h[i][0]) break;
      [h[up], h[i]] = [h[i], h[up]];
      i = up;
    }
  }
  pop() {
    const h = this.items;
    const top = h[0];
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      for (let i = 0; ; ) {
        let min = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < h.length && h[c][0] < h[min][0]) min = c;
        if (min === i) break;
        [h[min], h[i]] = [h[i], h[min]];
        i = min;
      }
    }
    return top;
  }
}

/**
 * Leads every element to the hub over one tree, so that cables run side by side until their ways part.
 *
 * Works on the grid of lines through the hub and the elements. Cables join one by one, nearest first, each over the
 * cheapest way to any point of the tree. Then each is taken out and joined again until that no longer helps.
 * Around walls it can choose lines beside them. limit: how many times longer than its shortest right-angled way a cable may get.
 */
function shareRoutes(box: Stop, stops: Stop[], around: Surroundings, limit: number): Pt[][] {
  const hub = box.front;
  const els = stops.map((s) => s.front);
  const all = [hub, ...els];
  const range = (axis: 'x' | 'y') => [Math.min(...all.map((p) => p[axis])), Math.max(...all.map((p) => p[axis]))];
  const [rx, ry] = [range('x'), range('y')];
  const extent = Math.max(rx[1] - rx[0], ry[1] - ry[0], 1);
  // Lines beside the walls in between, for when the elements' own lines run too close to one.
  const beside = (axis: 'x' | 'y', across: 'x' | 'y', [lo, hi]: number[]) =>
    around.keep
      ? around.segs
          .filter((s) => Math.abs(s.a[axis] - s.b[axis]) < 0.1 * Math.abs(s.a[across] - s.b[across]))
          .flatMap((s) => [-1, 1].map((side) => (s.a[axis] + s.b[axis]) / 2 + side * (s.half + around.keep)))
          .filter((v) => v > lo && v < hi)
      : [];
  const xs = lines(hub.x, els.map((p) => p.x), beside('x', 'y', rx), extent);
  const ys = lines(hub.y, els.map((p) => p.y), beside('y', 'x', ry), extent);
  const cols = xs.length;
  const count = cols * ys.length;
  const nodeOf = (p: Pt) => nearest(ys, p.y) * cols + nearest(xs, p.x);
  const at = (n: number): Pt => ({ x: xs[n % cols], y: ys[Math.floor(n / cols)] });
  const root = nodeOf(hub);
  const direct = Float64Array.from({ length: count }, (_, n) => Math.abs(at(n).x - hub.x) + Math.abs(at(n).y - hub.y));

  /** What the walls add to the cost of going between two neighbouring points of the grid. */
  const crossed = new Map<number, number>();
  const opened = new Map<number, number>();
  const openLength = (a: number, b: number) => {
    const key = Math.min(a, b) * 2 + (Math.abs(a - b) === 1 ? 0 : 1);
    let n = opened.get(key);
    if (n == null) opened.set(key, (n = inTheOpen(at(a), at(b), around)));
    return n;
  };
  let alongWalls = false;
  const wallCost = (a: number, b: number) => edgeCost(a, b) + (alongWalls ? OPEN * openLength(a, b) : 0);
  const drilled = new Map<number, number>();
  const edgeCost = (a: number, b: number) => {
    const key = Math.min(a, b) * 2 + (Math.abs(a - b) === 1 ? 0 : 1);
    let n = crossed.get(key);
    if (n == null) {
      const walls = crossings(at(a), at(b), around);
      if (walls) drilled.set(key, walls);
      crossed.set(key, (n = WALL * extent * walls + HUG * besideWalls(at(a), at(b), around)));
    }
    return n;
  };
  const lengthOf = (a: number, b: number) => (Math.abs(a - b) === 1 ? Math.abs(xs[a % cols] - xs[b % cols]) : Math.abs(at(a).y - at(b).y));

  // The tree: each point's next one toward the hub, how far the hub is along the tree, and how many cables pass.
  const next = new Int32Array(count).fill(-1);
  const depth = new Float64Array(count);
  const load = new Int32Array(count);
  load[root] = 1;
  const wayFrom = (n: number) => {
    const way = [n];
    while (n !== root) way.push((n = next[n]));
    return way;
  };
  const add = (way: number[]) => {
    for (let i = way.length - 2; i >= 0; i--) {
      const n = way[i];
      if (!load[n]++) {
        next[n] = way[i + 1];
        depth[n] = depth[way[i + 1]] + lengthOf(n, way[i + 1]);
      }
    }
  };
  const remove = (way: number[]) => way.forEach((n) => n !== root && load[n]--);

  /** What it costs to add a cable to the present tree along the given way. */
  const costOf = (way: number[]) => {
    let cost = 0;
    let axis = -1;
    for (let i = 0; i < way.length - 1; i++) {
      const length = lengthOf(way[i], way[i + 1]);
      cost += CABLE * length;
      if (load[way[i]]) continue;
      const a = Math.abs(way[i] - way[i + 1]) === 1 ? 0 : 1;
      cost += CLIP * length + wallCost(way[i], way[i + 1]) + (axis >= 0 && a !== axis ? BEND * extent : 0);
      axis = a;
    }
    return cost;
  };

  /** The cheapest way from an element to the hub, for a given weight of cable against clips. */
  const search = (target: number, cable: number): number[] | null => {
    // Two states per point: reached along a horizontal line, or along a vertical one.
    const cost = new Float64Array(count * 2).fill(Infinity);
    const length = new Float64Array(count * 2);
    const from = new Int32Array(count * 2).fill(-1);
    const queue = new Queue();
    for (let n = 0; n < count; n++) {
      if (!load[n]) continue;
      for (const s of [2 * n, 2 * n + 1]) {
        cost[s] = cable * depth[n];
        length[s] = depth[n];
        queue.push(cost[s], s);
      }
    }
    while (queue.size) {
      const [c, s] = queue.pop();
      if (c > cost[s]) continue;
      const n = s >> 1;
      if (n === target) {
        const way: number[] = [];
        let k = s;
        while (!load[k >> 1]) {
          way.push(k >> 1);
          k = from[k];
        }
        return [...way, ...wayFrom(k >> 1)];
      }
      const x = n % cols;
      for (const m of [x ? n - 1 : -1, x < cols - 1 ? n + 1 : -1, n - cols, n + cols]) {
        if (m < 0 || m >= count || load[m]) continue;
        const axis = Math.abs(m - n) === 1 ? 0 : 1;
        const step = lengthOf(n, m);
        const total = length[s] + step;
        // Holding every point to the limit keeps it reachable for the cables that join there later.
        if (total > limit * direct[m] + 1e-6) continue;
        const bend = !load[n] && (s & 1) !== axis ? BEND * extent : 0;
        const sum = c + (CLIP + cable) * step + wallCost(n, m) + bend;
        const t = 2 * m + axis;
        if (sum >= cost[t] - 1e-9) continue;
        cost[t] = sum;
        length[t] = total;
        from[t] = s;
        queue.push(sum, t);
      }
    }
    return null;
  };
  /** The more cable weighs, the more direct the way, down to the shortest one, which always is within the limit. */
  const join = (target: number) => {
    for (const cable of [CABLE, 2, 10, 1e4]) {
      const way = search(target, cable);
      if (way) return way;
    }
    return null;
  };

  const nodes = els.map(nodeOf);
  const order = nodes.map((_, i) => i).sort((a, b) => direct[nodes[a]] - direct[nodes[b]] || a - b);
  const ways: number[][] = [];
  for (const i of order) {
    ways[i] = join(nodes[i]) ?? [];
    add(ways[i]);
  }
  for (let round = 0; round < 6; round++) {
    let better = false;
    for (const i of order) {
      if (!ways[i].length) continue;
      remove(ways[i]);
      const way = join(nodes[i]);
      if (way && costOf(way) < costOf(ways[i]) - 1e-6 * extent) {
        ways[i] = way;
        better = true;
      }
      add(ways[i]);
    }
    if (!better) break;
  }

  /** The whole tree: what it costs, how much cable it takes, how often cables go through walls, and how much of it is away from walls. */
  const measure = () => {
    let [cost, cable, open, walls] = [0, 0, 0, 0];
    const seen = new Set<number>([root]);
    for (const way of ways) {
      if (way.length) cable += depth[way[0]];
      for (const n of way) {
        if (seen.has(n)) continue;
        seen.add(n);
        const m = next[n];
        cost += CLIP * lengthOf(n, m) + edgeCost(n, m);
        if (m !== root && (Math.abs(n - m) === 1) !== (Math.abs(m - next[m]) === 1)) cost += BEND * extent;
        open += openLength(n, m);
        walls += load[n] * (drilled.get(Math.min(n, m) * 2 + (Math.abs(n - m) === 1 ? 0 : 1)) ?? 0);
      }
    }
    return { cost: cost + CABLE * cable, cable, open, walls };
  };
  // Of ways that are as good, take those along walls. All cables of a branch move together, the largest branches first.
  const small = 1e-6 * extent;
  const tried = new Set<string>();
  let now = measure();
  alongWalls = true;
  for (let again = around.segs.length > 0; again; ) {
    again = false;
    const passing = new Map<number, number[]>();
    for (const i of order) for (const n of ways[i]) if (n !== root) passing.set(n, [...(passing.get(n) ?? []), i]);
    const branches = new Map([...passing.values()].map((b) => [b.join(), b]));
    for (const [key, branch] of [...branches].sort((a, b) => b[1].length - a[1].length)) {
      const id = key + ':' + ways[branch[0]].join();
      if (tried.has(id)) continue;
      tried.add(id);
      const old = branch.map((i) => ways[i]);
      for (const i of branch) remove(ways[i]);
      for (const i of branch) ways[i] = [];
      const found = branch.every((i) => {
        ways[i] = join(nodes[i]) ?? [];
        add(ways[i]);
        return ways[i].length;
      });
      const then = found ? measure() : now;
      if (then.open < now.open - small && then.cost <= now.cost + small && then.cable <= now.cable + small && then.walls <= now.walls) {
        now = then;
        again = true;
        break;
      }
      branch.forEach((i) => remove(ways[i]));
      branch.forEach((i, k) => (ways[i] = old[k]));
      branch.forEach((i) => add(ways[i]));
    }
  }
  return ways.map((way, i) => {
    const { el, front } = stops[i];
    const pts = way.length ? way.map(at) : [front, hub];
    const next = pts[1] ?? hub;
    // The grid's line may lie a little beside the element's own: from the wall go right up to it, then along it.
    const start = Math.abs(front.y - el.y) < 1e-6 ? { x: el.x === front.x ? el.x : pts[0].x, y: el.y } : Math.abs(front.x - el.x) < 1e-6 ? { x: el.x, y: pts[0].y } : front;
    const step = Math.abs(next.y - pts[0].y) < Math.abs(next.x - pts[0].x) ? { x: start.x, y: pts[0].y } : { x: pts[0].x, y: start.y };
    const all = [el, start, step, ...pts.slice(1), hub, box.el];
    const route: Pt[] = [];
    for (const p of all) {
      const b = route[route.length - 1];
      if (b && dist(b, p) < 1e-6) continue;
      const a = route[route.length - 2];
      if (a && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) route.pop();
      route.push(p);
    }
    if (route.length < 2) return [el, box.el];
    // Stepping over to a line can add to the way of an element close to the box.
    const length = route.reduce((t, p, k) => t + (k ? dist(p, route[k - 1]) : 0), 0);
    const shortest = dist(el, front) + Math.abs(front.x - hub.x) + Math.abs(front.y - hub.y) + dist(hub, box.el);
    return stops.length > 1 && length > limit * shortest + 1e-6 ? shareRoutes(box, [stops[i]], around, limit)[0] : route;
  });
}

/** Total length of plan route that something is clipped along: a stretch shared by cables of one group counts once. */
export function clippedLength(routes: Routes, wires: Wire[]): number {
  const spans = new Map<string, [number, number][]>();
  let total = 0;
  for (const w of wires) {
    const pts = routes.get(w.id) ?? [];
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const l = dist(a, b);
      if (l < 1e-6) continue;
      // The line it lies on: its direction, whichever way the cable runs, and how far it is from the origin.
      const sign = b.x - a.x > 1e-6 * l || (Math.abs(b.x - a.x) <= 1e-6 * l && b.y > a.y) ? 1 : -1;
      const d = { x: (sign * (b.x - a.x)) / l, y: (sign * (b.y - a.y)) / l };
      const key = `${w.to} ${(Math.atan2(d.y, d.x) + 0).toFixed(4)} ${(a.y * d.x - a.x * d.y).toFixed(1)}`;
      const [t1, t2] = [a.x * d.x + a.y * d.y, b.x * d.x + b.y * d.y];
      const span: [number, number] = [Math.min(t1, t2), Math.max(t1, t2)];
      const list = spans.get(key);
      if (list) list.push(span);
      else spans.set(key, [span]);
    }
  }
  for (const list of spans.values()) {
    let end = -Infinity;
    for (const [lo, hi] of list.sort((a, b) => a[0] - b[0])) {
      total += Math.max(0, hi - Math.max(lo, end));
      end = Math.max(end, hi);
    }
  }
  return total;
}
