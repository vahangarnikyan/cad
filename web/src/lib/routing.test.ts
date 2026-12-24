import { describe, expect, it } from 'vitest';
import type { El, ElKind, FloorDesign, Pt, Wire } from '../types';
import { segmentsCross } from './geometry';
import { spreadCables } from './lanes';
import { attachEnds } from './ports';
import { clippedLength, planRoutes, surroundings, type Routes } from './routing';
import { resolveWiring } from './wiring';

const el = (id: string, x: number, y: number, kind: ElKind = 'socket', rot = 0): El => ({ id, kind, x, y, rot });
const wire = (from: string, to: string, waypoints: Pt[] = []): Wire => ({ id: from + '-' + to, from, to, kind: 'socket', waypoints });
const design = (elements: El[], wires: Wire[], walls: FloorDesign['walls'] = []): FloorDesign => ({ walls, openings: [], rooms: [], elements, wires });
const length = (pts: Pt[]) => pts.slice(1).reduce((t, p, i) => t + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
const settings = (groupExtraPercent = 25, wallDistance = 0.3, straightenBelow = 0) => resolveWiring({ groupExtraPercent, wallDistance, straightenBelow });
const SCALE = 0.01;
const wall = (id: string, ...points: Pt[]): FloorDesign['walls'][number] => ({ id, kind: 'interior', points, thickness: points.slice(1).map(() => 10) });

/** A little shorter at both ends, so that only touching does not count as crossing. */
const shorter = (a: Pt, b: Pt): [Pt, Pt] => {
  const k = 0.1 / Math.max(0.3, Math.hypot(b.x - a.x, b.y - a.y));
  return [{ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, { x: b.x + (a.x - b.x) * k, y: b.y + (a.y - b.y) * k }];
};
/** Pairs of cables of one box that cross as drawn. */
function crossings(d: FloorDesign, routes: Routes, size: number, gap = 5) {
  const cables = d.wires.map((w) => ({ id: w.id, from: d.elements.find((e) => e.id === w.from)!, to: d.elements.find((e) => e.id === w.to)!, pts: routes.get(w.id)!, width: 3 }));
  const drawn = spreadCables(attachEnds(cables, size, 1, gap), 1, gap, surroundings(d, settings(), SCALE));
  const out: string[] = [];
  d.wires.forEach((w, i) => {
    for (const q of d.wires.slice(i + 1)) {
      if (w.to !== q.to) continue;
      // Without the last bit into the box, which they share.
      const [a, b] = [drawn.get(w.id)!.slice(0, -1), drawn.get(q.id)!.slice(0, -1)];
      if (a.slice(1).some((p, k) => b.slice(1).some((r, l) => segmentsCross(...shorter(a[k], p), ...shorter(b[l], r))))) out.push(w.id + ' x ' + q.id);
    }
  });
  return out;
}

/** Boxes and sockets on the walls of a room, lights inside it. */
function* rooms(count: number) {
  let seed = 5;
  const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
  for (let n = 0; n < count; n++) {
    const W = 600 + rnd(8) * 100;
    const H = 500 + rnd(5) * 100;
    const onWall = (id: string, kind: ElKind): El => {
      const side = rnd(4);
      const t = 60 + rnd(((side % 2 ? H : W) - 120) / 20) * 20;
      return [el(id, t, 0, kind, 90), el(id, W, t, kind, 180), el(id, t, H, kind, 270), el(id, 0, t, kind, 0)][side];
    };
    const box = onWall('box', 'local_box');
    const els: El[] = [];
    for (let i = 0; els.length < 3 + (n % 12) && i < 200; i++) {
      const e = rnd(3) ? onWall('e' + i, 'socket') : el('e' + i, 100 + rnd((W - 200) / 50) * 50, 100 + rnd((H - 200) / 50) * 50, 'light');
      if ([box, ...els].every((o) => Math.hypot(o.x - e.x, o.y - e.y) > 90)) els.push(e);
    }
    yield { n, box, d: design([box, ...els], els.map((e) => wire(e.id, 'box')), [wall('w', { x: -5, y: -5 }, { x: W + 5, y: -5 }, { x: W + 5, y: H + 5 }, { x: -5, y: H + 5 }, { x: -5, y: -5 })]) };
  }
}

describe('planRoutes', () => {
  it('runs cables of one box together as long as possible', () => {
    // Three sockets on the left wall, the box on the right one.
    const d = design([el('box', 1000, 300, 'local_box'), el('a', 0, 100), el('b', 0, 300), el('c', 0, 500)], ['a', 'b', 'c'].map((id) => wire(id, 'box')));
    const routes = planRoutes(d, settings(25, 0), SCALE);
    expect(clippedLength(routes, d.wires)).toBeCloseTo(1400);
    expect(routes.get('a-box')).toEqual([{ x: 0, y: 100 }, { x: 0, y: 300 }, { x: 1000, y: 300 }]);
  });
  it('keeps boxes apart, chains and bent cables as they are', () => {
    const bend = { x: 50, y: 700 };
    const d = design(
      [el('box', 1000, 300, 'local_box'), el('box2', 1000, 340, 'local_box'), el('a', 0, 100), el('b', 0, 300), el('c', 0, 500), el('d', 200, 600)],
      [wire('a', 'box'), wire('b', 'box2'), wire('c', 'box', [bend]), wire('d', 'c')],
    );
    const routes = planRoutes(d, settings(25, 0), SCALE);
    expect(routes.get('c-box')).toEqual([{ x: 0, y: 500 }, bend, { x: 1000, y: 300 }]);
    expect(length(routes.get('d-c')!)).toBe(300);
    expect(length(routes.get('a-box')!)).toBe(1200);
  });
  it('makes cables longer only within the limit', () => {
    for (const percent of [0, 10, 25, 100]) {
      for (const { n, box, d } of rooms(80)) {
        const routes = planRoutes(d, settings(percent), SCALE);
        for (const w of d.wires) {
          const e = d.elements.find((x) => x.id === w.from)!;
          const pts = routes.get(w.id)!;
          const shortest = Math.abs(e.x - box.x) + Math.abs(e.y - box.y);
          expect(pts[0], String(n)).toEqual({ x: e.x, y: e.y });
          expect(pts.at(-1)).toEqual({ x: box.x, y: box.y });
          pts.forEach((p, i) => i && expect(p.x === pts[i - 1].x || p.y === pts[i - 1].y).toBe(true));
          // On top of the limit comes the way from the wall into the room and back.
          expect(length(pts)).toBeLessThanOrEqual((shortest + 120) * (1 + percent / 100) + 1e-3);
        }
      }
    }
  });
  it('goes along walls where that is as short', () => {
    // Boxes on the left and the top wall of a room, a light in the middle: up and then right, not right and then up.
    const room = wall('w', { x: -5, y: -5 }, { x: 1005, y: -5 }, { x: 1005, y: 1005 }, { x: -5, y: 1005 }, { x: -5, y: -5 });
    const top = [el('a', 600, 0, 'local_box', 90), el('b', 700, 0, 'local_box', 90)];
    for (const [y, corner] of [[700, 30], [300, 30]]) {
      const d = design([el('box', 0, y, 'main_box'), ...top], [wire('a', 'box'), wire('b', 'box')], [room]);
      for (const pts of planRoutes(d, settings(), SCALE).values()) expect(pts).toContainEqual({ x: corner, y: corner });
      // Turned by 180 degrees.
      const turn = (e: El): El => ({ ...e, x: 1000 - e.x, y: 1000 - e.y, rot: (e.rot + 180) % 360 });
      const t = design(d.elements.map(turn), d.wires, [room]);
      for (const pts of planRoutes(t, settings(), SCALE).values()) expect(pts).toContainEqual({ x: 1000 - corner, y: 1000 - corner });
    }
  });
  it('keeps its distance from walls', () => {
    // A wall between the two, just beside the straight way along them.
    const d = design([el('box', 0, 0, 'local_box'), el('a', 0, 800), el('b', 600, 300, 'light')], [wire('a', 'box'), wire('b', 'box')], [wall('w', { x: -5, y: -100 }, { x: -5, y: 900 })]);
    const routes = planRoutes(d, settings(), SCALE);
    expect(routes.get('a-box')).toEqual([{ x: 0, y: 800 }, { x: 30, y: 800 }, { x: 30, y: 0 }, { x: 0, y: 0 }]);
    for (const { n, d } of rooms(100)) {
      const [, , corner] = d.walls[0].points;
      const [W, H] = [corner.x - 5, corner.y - 5];
      for (const [id, pts] of planRoutes(d, settings(), SCALE)) {
        for (const p of pts.slice(1, -1)) expect(Math.min(p.x, p.y, W - p.x, H - p.y), n + ' ' + id).toBeGreaterThan(20);
      }
    }
  });
  it('leaves the wall at a wire-out for a light as at a socket', () => {
    const w = [wall('w', { x: -5, y: -100 }, { x: -5, y: 900 }), wall('v', { x: 150, y: 795 }, { x: 250, y: 795 })];
    const way = (more: Partial<El>) => planRoutes(design([el('box', 0, 0, 'local_box'), { ...el('a', 0, 800, 'light'), rot: 0, ...more }], [wire('a', 'box')], w), settings(), SCALE).get('a-box');
    expect(way({ wireOut: true })).toEqual([{ x: 0, y: 800 }, { x: 30, y: 800 }, { x: 30, y: 0 }, { x: 0, y: 0 }]);
    // On a wall across from that: only a wire-out has a side that its cable leaves from.
    const across = { x: 200, rot: 90 };
    expect(way({ ...across, wireOut: true })).toEqual([{ x: 200, y: 800 }, { x: 200, y: 830 }, { x: 30, y: 830 }, { x: 30, y: 0 }, { x: 0, y: 0 }]);
    expect(way({ ...across, kind: 'socket' })).toEqual(way({ ...across, wireOut: true }));
    expect(way(across)).not.toEqual(way({ ...across, wireOut: true }));
  });
  it('goes straight to what has no wall behind it, from whichever side', () => {
    const sorts: Partial<El>[] = [{ kind: 'light', wireOut: true }, { kind: 'socket' }, { kind: 'switch' }, { kind: 'light' }];
    for (const rot of [0, 90, 180, 270]) {
      for (const sort of sorts) {
        const a = { ...el('a', 180, 14), rot, ...sort };
        const far = [wall('w', { x: -900, y: -900 }, { x: 900, y: -900 })];
        const [way] = planRoutes(design([el('l', 0, 0, 'light'), a], [wire('a', 'l')], far), settings(), SCALE).values();
        for (const p of way) expect(p.x >= 0 && p.x <= 180 && p.y >= 0 && p.y <= 14, JSON.stringify([rot, sort, way])).toBe(true);
      }
    }
  });
  it('comes to the front of what is on a wall, right up to the corner', () => {
    const corner = [wall('w', { x: 0, y: -5 }, { x: 400, y: -5 }, { x: 400, y: 400 })];
    // On the outside of the corner, beyond the end of the line in the middle of the wall.
    for (const [x, y, rot, front] of [[200, 0, 90, { x: 200, y: 30 }], [403, -10, 270, { x: 403, y: -40 }]] as const) {
      const [way] = planRoutes(design([el('l', 200, 300, 'light'), el('a', x, y, 'socket', rot)], [wire('a', 'l')], corner), settings(), SCALE).values();
      expect(way.some((p) => p.x === front.x && (y < front.y ? p.y >= front.y : p.y <= front.y)), JSON.stringify(way)).toBe(true);
    }
  });
  it('needs less clipped route than separate cables', () => {
    let [shared, separate] = [0, 0];
    for (const { d } of rooms(200)) {
      shared += clippedLength(planRoutes(d, settings(), SCALE), d.wires);
      separate += clippedLength(new Map(d.wires.map((w) => [w.id, planRoutes({ ...d, wires: [w] }, settings(), SCALE).get(w.id)!])), d.wires);
    }
    expect(shared / separate).toBeLessThan(0.85);
  });
  it('draws cables of one box without crossings, unless a symbol is in the way', () => {
    // Where a symbol stands right in the way of a wide bundle, there can be no other way.
    for (const degrees of [0, 5]) {
      let [bad, pairs] = [0, 0];
      for (const { d } of rooms(300)) {
        bad += crossings(d, planRoutes(d, settings(25, 0.3, degrees), SCALE), 40).length;
        pairs += (d.wires.length * (d.wires.length - 1)) / 2;
      }
      expect(bad / pairs, degrees + '°').toBeLessThan(0.005);
    }
  });
});
