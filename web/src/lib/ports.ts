import type { El, ElKind, Pt } from '../types';
import { isFree, isWireOut } from './elements';
import { endKey, type Edge, type End, type Route } from './lanes';

/** Where a cable can enter a symbol: the center of one of its edges. */
export interface Port {
  at: Pt;
  /** Unit direction away from the symbol. */
  out: Pt;
  /** Across the way in: the side a cable lies on when others go on past this point. Toward the wall, if there is one. */
  aside: Pt;
  /** On the wall face itself: a cable can turn right at the point, as there is no edge to keep clear of. */
  flush: boolean;
}

/**
 * Edges of each symbol as ElementSymbol.vue draws it, in symbol sizes: x points into the room, y runs along the wall.
 * side: the center of the edge a cable meets when it comes along the wall.
 */
const EDGES: Record<Exclude<ElKind, 'light' | 'riser'>, { back: number; front: number; side: [x: number, y: number] }> = {
  local_box: { back: 0, front: 0.72, side: [0.36, 0.36] },
  main_box: { back: 0, front: 0.6, side: [0.3, 0.8] },
  power_entry: { back: 0, front: 1, side: [0.5, 0.5] },
  generator: { back: 0, front: 1, side: [0.5, 0.5] },
  switch: { back: 0.005, front: 0.115, side: [0.06, 0.055] },
  fan: { back: 0, front: 0.24, side: [0.12, 0.12] },
  roller_motor: { back: 0, front: 0.32, side: [0.16, 0.16] },
  // Half a circle on the wall: along the wall, its edge is the flat one.
  socket: { back: 0, front: 0.125, side: [0, 0] },
};
/** The circle of a wire-out. */
const WIRE_OUT_EDGES: (typeof EDGES)['socket'] = { back: 0, front: 0.2, side: [0.1, 0.1] };
/** Symbols that stand free, with their center on the element: from there to each edge. */
const FREE: Partial<Record<ElKind, number>> = { light: 0.12, riser: 0.3 };

/** Boxes take every cable where it meets them, on any edge. In symbol sizes, x into the room and y along the wall. */
const BOXES: Partial<Record<ElKind, { x: [number, number]; y: [number, number] }>> = {
  local_box: { x: [0, 0.72], y: [-0.36, 0.36] },
  main_box: { x: [0, 0.6], y: [-0.8, 0.8] },
  riser: { x: [-0.3, 0.3], y: [-0.3, 0.3] },
};

/** Ends a route where it first meets a box. null: no box, or the route starts inside it. */
function meet(pts: Pt[], el: El, size: number, tiny: number): { pts: Pt[]; port: Port; edge: Edge } | null {
  const box = BOXES[el.kind];
  if (!box) return null;
  const angle = el.kind === 'riser' ? 0 : (el.rot * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const turn = (x: number, y: number): Pt => ({ x: x * cos - y * sin, y: x * sin + y * cos });
  const own = pts.map((p) => {
    const d = sub(p, el);
    return { x: (d.x * cos + d.y * sin) / size, y: (d.y * cos - d.x * sin) / size };
  });
  for (let k = 1; k < own.length; k++) {
    const [a, b] = [own[k - 1], own[k]];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) continue;
    // The part of this piece inside the box, and the edge it comes in through.
    let [from, to] = [-Infinity, Infinity];
    let through: 'x' | 'y' = 'x';
    for (const axis of ['x', 'y'] as const) {
      const d = b[axis] - a[axis];
      const [lo, hi] = box[axis];
      if (Math.abs(d) < 1e-9) {
        // Right along the wall, a cable is at the edge of its box, and still meets it.
        if (a[axis] < lo - 1e-6 || a[axis] > hi + 1e-6) to = -Infinity;
        continue;
      }
      const [s, t] = d > 0 ? [(lo - a[axis]) / d, (hi - a[axis]) / d] : [(hi - a[axis]) / d, (lo - a[axis]) / d];
      if (s > from) [from, through] = [s, axis];
      to = Math.min(to, t);
    }
    if (from >= to - 1e-9 || to <= 1e-9 || from > 1 + 1e-6) continue;
    const way = sub(pts[k], pts[k - 1]);
    if (from * Math.hypot(way.x, way.y) <= tiny) return null;
    // From behind, a route ends right at the edge.
    from = Math.min(1, from);
    const at = move(pts[k - 1], way, from);
    const sign = b[through] > a[through] ? -1 : 1;
    const out = through === 'x' ? turn(sign, 0) : turn(0, sign);
    // Along the edge, a quarter turn from the way out.
    const place = through === 'x' ? { v: a.y + (b.y - a.y) * from, range: box.y, sign } : { v: a.x + (b.x - a.x) * from, range: box.x, sign: -sign };
    const ends = place.range.map((v) => (v - place.v) * place.sign * size).sort((p, q) => p - q);
    const depth = (box[through][1] - box[through][0]) * size;
    return { pts: [...pts.slice(0, k), at], port: { at, out, aside: { x: -out.y, y: out.x }, flush: false }, edge: { box: el.id, out, lo: ends[0], hi: ends[1], depth } };
  }
  return null;
}

/** The edge center of el for a cable that comes from the given direction. */
export function portOf(el: El, size: number, from: Pt): Port {
  const half = isFree(el) ? FREE[el.kind] : undefined;
  const angle = half ? 0 : (el.rot * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const turn = (x: number, y: number): Pt => ({ x: x * cos - y * sin, y: x * sin + y * cos });
  const u = from.x * cos + from.y * sin;
  const v = from.y * cos - from.x * sin;
  const along = Math.abs(v) > Math.abs(u);
  const sign = (along ? v : u) < 0 ? -1 : 1;
  let at: [number, number];
  if (half) at = along ? [0, sign * half] : [sign * half, 0];
  else {
    const e = isWireOut(el) ? WIRE_OUT_EDGES : EDGES[el.kind as keyof typeof EDGES];
    at = along ? [e.side[0], sign * e.side[1]] : [sign > 0 ? e.front : e.back, 0];
  }
  const p = turn(at[0], at[1]);
  return {
    at: { x: el.x + p.x * size, y: el.y + p.y * size },
    out: along ? turn(0, sign) : turn(sign, 0),
    aside: half ? (along ? { x: -1, y: 0 } : { x: 0, y: -1 }) : along ? turn(-1, 0) : turn(0, 1),
    flush: el.kind === 'socket' && !isWireOut(el) && along,
  };
}

/** Straight way into an edge center, in screen pixels, that a cable keeps after its last corner. */
const ENTRY = 6;
const FLUSH_ENTRY = 1;
/** A light this close to the route of its cable, in symbol sizes, is entered along the route. */
const BESIDE = 1.5;

const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y;
const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const move = (p: Pt, d: Pt, k: number): Pt => ({ x: p.x + d.x * k, y: p.y + d.y * k });

const endOf = (p: Port, flush = p.flush): End => ({ at: p.at, aside: p.aside, entry: flush ? FLUSH_ENTRY : ENTRY });
const sideKey = (p: Port) => `${endKey(endOf(p))} ${p.out.x.toFixed(1)} ${p.out.y.toFixed(1)}`;

/** Ends a route at the edge center on the side it comes from; null when there is no room to get in front of that edge. */
function arrive(pts: Pt[], el: El, size: number, entries: (p: Port) => number[], tiny: number, beside = 0): { pts: Pt[]; port: Port } | null {
  // With only a short step from the route over to the symbol, go in from the route's own direction: next to a wide
  // bundle, the cable's lane can lie on either side of the edge that faces the route.
  const step = pts.length > 2 ? sub(pts[pts.length - 1], pts[pts.length - 2]) : { x: 0, y: 0 };
  if (beside && Math.hypot(step.x, step.y) < beside) {
    const way = arrive([...pts.slice(0, -2), pts[pts.length - 2], pts[pts.length - 2]], el, size, entries, tiny);
    if (way) return way;
  }
  for (let k = pts.length - 2; k >= 0; k--) {
    const back = sub(pts[k], pts[k + 1]);
    const length = Math.hypot(back.x, back.y);
    if (length < 1e-6) continue;
    const port = portOf(el, size, back);
    // How far this piece starts in front of the edge. Close to it, the cable makes do with a shorter way in.
    const space = dot(sub(pts[k], port.at), port.out);
    const entry = entries(port).find((e) => space - e > tiny);
    if (entry == null) continue;
    const front = move(port.at, port.out, entry);
    const room = space - entry;
    const head = pts.slice(0, k + 1);
    const speed = dot(back, port.out) / length;
    const corner = move(pts[k], back, -room / speed / length);
    // Slanted cables go straight for the edge; the others keep their line and turn in front of it.
    const straight = speed > 0.999;
    if (straight && Math.hypot(corner.x - front.x, corner.y - front.y) > tiny) head.push(corner);
    return { pts: [...head, front], port };
  }
  return null;
}

export interface Cable {
  id: string;
  /** From the center of one element to the center of the other. */
  pts: Pt[];
  width: number;
  from: El;
  to: El;
}

/** Leads both ends of every cable to the edge of a box, or to an edge center of another symbol. size: symbol size in plan units; upp: plan units per pixel. */
export function attachEnds(cables: Cable[], size: number, upp: number, gap: number): Route[] {
  const load = new Map<string, number>();
  /** The directions from which cables reach a point. */
  const sides = new Map<string, Set<string>>();
  // Turning in right at the wall is only possible when no cable gets there from another direction.
  const end = (p: Port) => endOf(p, p.flush && (sides.get(endKey(endOf(p)))?.size ?? 0) < 2);
  const attach = (c: Cable): { route: Route; ports: Port[] } => {
    const entries = (p: Port) => {
      // Cables that share an edge turn in one after another: make sure there is room for all of them.
      const { entry } = end(p);
      return [entry + Math.max(0, (load.get(sideKey(p)) ?? 0) - c.width - gap), entry].map((e) => e * upp);
    };
    const toBox = meet(c.pts, c.to, size, 0.3 * upp);
    const to = toBox ?? arrive(c.pts, c.to, size, entries, 0.3 * upp);
    const back = to && [...to.pts].reverse();
    const fromBox = back && meet(back, c.from, size, 0.3 * upp);
    const from = fromBox ?? (back && arrive(back, c.from, size, entries, 0.3 * upp, c.from.kind === 'light' && isFree(c.from) ? BESIDE * size : 0));
    // Seen from the box outward: the cable's whole way, and the side of it on which its element's edge center lies.
    const way = [...c.pts].reverse();
    const last = way[way.length - 1];
    if (to && from) {
      const off = sub(from.port.at, last);
      const { out, aside } = from.port;
      const across = dot(off, { x: -out.y, y: out.x });
      const leaf = Math.abs(across) > 0.5 * upp ? { x: -out.y * across, y: out.x * across } : aside;
      const group = ['local_box', 'main_box', 'riser'].includes(c.to.kind) ? { id: c.to.id, way, leaf } : undefined;
      return { route: { id: c.id, width: c.width, group, pts: from.pts.reverse(), ports: [{ ...end(from.port), edge: fromBox?.edge }, { ...end(to.port), edge: toBox?.edge }] }, ports: [...(fromBox ? [] : [from.port]), ...(toBox ? [] : [to.port])] };
    }
    const across = sub(c.to, c.from);
    return { route: { id: c.id, width: c.width, pts: [portOf(c.from, size, across).at, portOf(c.to, size, { x: -across.x, y: -across.y }).at] }, ports: [] };
  };
  for (const c of cables) {
    for (const p of attach(c).ports) {
      load.set(sideKey(p), (load.get(sideKey(p)) ?? 0) + c.width + gap);
      const key = endKey(endOf(p));
      sides.set(key, (sides.get(key) ?? new Set()).add(sideKey(p)));
    }
  }
  const routes = cables.map((c) => attach(c).route);
  chooseSides(routes);
  return routes;
}

/**
 * A cable that ends on the way of others lies on the side away from where the next of those turns off, all along the
 * way. So they pass every end on the same side, and need not weave between them.
 */
function chooseSides(routes: Route[]) {
  const groups = new Map<string, NonNullable<Route['group']>[]>();
  for (const { group } of routes) if (group) groups.set(group.id, [...(groups.get(group.id) ?? []), group]);
  for (const group of groups.values()) {
    for (const g of group) {
      const end = g.way[g.way.length - 1];
      const before = g.way[g.way.length - 2];
      const length = Math.hypot(end.x - before.x, end.y - before.y);
      if (length < 1e-6) continue;
      const heading = { x: (end.x - before.x) / length, y: (end.y - before.y) / length };
      let nearest = Infinity;
      for (const { way } of group) {
        for (let k = 1; k < way.length - 1; k++) {
          // A piece that runs on through the end, or up to it, and then turns.
          const on = sub(way[k], end);
          const ahead = dot(on, heading);
          const start = dot(sub(way[k - 1], end), heading);
          const across = Math.abs(on.x * heading.y - on.y * heading.x) + Math.abs((way[k - 1].x - end.x) * heading.y - (way[k - 1].y - end.y) * heading.x);
          if (across > 1e-6 * length || ahead < -1e-6 || start > 1e-6 || ahead >= nearest) continue;
          const to = sub(way[k + 1], way[k]);
          const side = Math.sign(heading.x * to.y - heading.y * to.x);
          if (!side) continue;
          nearest = ahead;
          g.leaf = { x: heading.y * side, y: -heading.x * side };
        }
      }
    }
  }
}
