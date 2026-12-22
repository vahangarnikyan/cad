import { describe, expect, it } from 'vitest';
import type { El, ElKind, FloorDesign, Pt } from '../types';
import { clippedLength, planRoutes } from './routing';
import { shortcuts, straightenDrawn } from './straighten';
import { resolveWiring } from './wiring';

const P = (...v: number[][]): Pt[] => v.map(([x, y]) => ({ x, y }));
const el = (id: string, x: number, y: number, kind: ElKind = 'light', rot = 0): El => ({ id, kind, x, y, rot });
const wall = (id: string, a: Pt, b: Pt): FloorDesign['walls'][number] => ({ id, kind: 'interior', points: [a, b], thickness: [10] });
const plan = (elements: El[], wires: [string, string, Pt[]?][], degrees = 5, walls: FloorDesign['walls'] = []) =>
  planRoutes(
    { walls, openings: [], rooms: [], elements, wires: wires.map(([from, to, waypoints = []]) => ({ id: from, from, to, kind: 'light', waypoints })) },
    resolveWiring({ straightenBelow: degrees, wallDistance: 0.3 }), 0.01,
  );

describe('shortcuts', () => {
  it('are found at small steps aside only', () => {
    expect(shortcuts(P([0, 0], [100, 0], [100, 8], [200, 8]), 0.05)).toEqual([{ i: 0, j: 3, slope: 0.04 }]);
    expect(shortcuts(P([0, 0], [100, 0], [100, 12], [200, 12]), 0.05)).toEqual([]);
    expect(shortcuts(P([0, 0], [0, 4], [100, 4]), 0.05)).toHaveLength(1);
    // Back the way it came: not a step aside.
    expect(shortcuts(P([0, 0], [100, 0], [100, 4], [20, 4]), 0.05)).toEqual([]);
  });
});

describe('planned routes', () => {
  it('go straight to an element that is almost in line, below the angle only', () => {
    const els = [el('box', 0, 0, 'local_box'), el('a', 1000, 70)];
    expect(plan(els, [['a', 'box']]).get('a')!.length).toBeLessThan(plan(els, [['a', 'box']], 0).get('a')!.length);
    for (const pts of [plan(els, [['a', 'box']], 0).get('a')!, plan([els[0], el('a', 1000, 200)], [['a', 'box']]).get('a')!]) {
      pts.forEach((p, i) => i && expect(Math.min(Math.abs(p.x - pts[i - 1].x), Math.abs(p.y - pts[i - 1].y))).toBeLessThan(1e-6));
    }
  });
  it('stay beside a wall, and as they were bent by hand', () => {
    const els = [el('box', 0, 0, 'local_box'), el('a', 0, 800, 'socket')];
    expect(plan(els, [['a', 'box']], 5, [wall('w', { x: -5, y: -100 }, { x: -5, y: 900 })]).get('a')).toHaveLength(4);
    const bend = P([500, 0], [500, 20])!;
    expect(plan([el('box', 0, 0, 'local_box'), el('a', 1000, 20)], [['a', 'box', bend]]).get('a')).toHaveLength(4);
  });
  it('of one box stay together, and are never longer or steeper than allowed', () => {
    let seed = 11;
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    let [corners, before] = [0, 0];
    for (let n = 0; n < 200; n++) {
      const els = [el('box', 500, 0, 'local_box', 90), ...Array.from({ length: 2 + rnd(10) }, (_, i) => el('l' + i, rnd(100) * 10, 60 + rnd(60) * 10))];
      const wires = els.slice(1).map((e): [string, string] => [e.id, 'box']);
      const [old, now] = [plan(els, wires, 0), plan(els, wires, 5)];
      const list = wires.map(([id]) => ({ id, from: id, to: 'box', kind: 'light' as const, waypoints: [] }));
      expect(clippedLength(now, list), String(n)).toBeLessThan(clippedLength(old, list) * 1.02 + 1);
      for (const [id, pts] of now) {
        before += old.get(id)!.length;
        corners += pts.length;
        expect([pts[0], pts.at(-1)]).toEqual([old.get(id)![0], old.get(id)!.at(-1)]);
        pts.forEach((p, i) => {
          const [dx, dy] = i ? [Math.abs(p.x - pts[i - 1].x), Math.abs(p.y - pts[i - 1].y)] : [0, 1];
          expect(Math.min(dx, dy) / Math.max(dx, dy)).toBeLessThan(Math.tan((5.01 * Math.PI) / 180));
        });
      }
    }
    expect(corners).toBeLessThan(before);
  });
});

describe('drawn cables', () => {
  const step = (y = 0) => ({ pts: P([0, y], [100, y], [100, y + 5], [200, y + 5]), width: 2 });
  it('lose a step aside when alone, and keep it beside another cable', () => {
    const alone = [step()];
    straightenDrawn(alone, 5, 4);
    expect(alone[0].pts).toEqual(P([0, 0], [200, 5]));
    const wall = { segs: [{ a: { x: 0, y: -10 }, b: { x: 300, y: -10 }, half: 5 }], keep: 12 };
    const out = [{ pts: P([0, -5], [0, 5], [250, 5]), width: 2 }];
    straightenDrawn(out, 5, 4, wall);
    expect(out[0].pts).toHaveLength(3);
    const beside = [step(), { pts: P([90, 6], [0, 6]), width: 2 }];
    straightenDrawn(beside, 5, 4);
    expect(beside[0].pts).toHaveLength(4);
  });
});
