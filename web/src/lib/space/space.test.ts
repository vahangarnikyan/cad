import { describe, expect, it } from 'vitest';
import type { El, Floor, Opening, Project, Pt, Wall } from '../../types';
import { planRoutes } from '../routing';
import { viaRiser, wiredDesign } from '../risers';
import { connectOrphans, effectiveScale, resolveWiring } from '../wiring';
import { spaceCables } from './cables';
import { elementSolids } from './elements';
import { floorOffset, type Prism } from './place';
import { slabPrisms } from './slabs';
import { doorPlates, openingSolids, wallPrisms } from './walls';

/** 1 plan unit is 1 cm. */
const floor = (id: string, idx: number, design: Partial<Floor['design']> = {}, more: Partial<Floor> = {}): Floor =>
  ({ id, idx, name: id, ceiling_height: 3, scale: 0.01, design: { walls: [], openings: [], rooms: [], elements: [], wires: [], ...design }, ...more }) as Floor;
const wall = (id: string, ...c: number[]): Wall => {
  const points = c.flatMap((x, i) => (i % 2 ? [] : [{ x, y: c[i + 1] }]));
  return { id, points, thickness: points.slice(1).map(() => 20) };
};
const opening = (type: Opening['type'], more: Partial<Opening> = {}): Opening => ({ id: type, type, wall: 'w', seg: 0, pos: 200, width: 100, ...more });
const el = (id: string, kind: El['kind'], x: number, y: number, more: Partial<El> = {}): El => ({ id, kind, x, y, rot: 0, ...more });
const area = (o: Pt[]) => Math.abs(o.reduce((s, p, i) => s + p.x * o[(i + 1) % o.length].y - p.y * o[(i + 1) % o.length].x, 0)) / 2;
const volume = (list: Prism[]) => list.reduce((s, p) => s + area(p.outline) * (p.to - p.from), 0);
/** Each piece as [left, right, bottom, top]. */
const pieces = (list: Prism[]) => list.map((p) => [Math.min(...p.outline.map((q) => q.x)), Math.max(...p.outline.map((q) => q.x)), p.from, p.to].map((v) => +v.toFixed(3)));
const straight = (...openings: Opening[]) => floor('f', 0, { walls: [wall('w', 0, 0, 400, 0)], openings });

describe('walls in space', () => {
  it('stand from the floor to the ceiling', () => {
    expect(pieces(wallPrisms(straight()))).toEqual([[0, 4, 0, 3]]);
  });
  it('go on above a door', () => {
    expect(pieces(wallPrisms(straight(opening('door', { height: 2 }))))).toEqual([[0, 1.5, 0, 3], [1.5, 2.5, 2, 3], [2.5, 4, 0, 3]]);
  });
  it('go on under and above a window', () => {
    expect(pieces(wallPrisms(straight(opening('window', { sill: 0.9, height: 1.4 }))))).toEqual([[0, 1.5, 0, 3], [1.5, 2.5, 0, 0.9], [1.5, 2.5, 2.3, 3], [2.5, 4, 0, 3]]);
  });
  it('have nothing above an opening as high as the wall or higher', () => {
    for (const height of [3, 5]) {
      const f = straight(opening('door', { height }));
      expect(pieces(wallPrisms(f))).toEqual([[0, 1.5, 0, 3], [2.5, 4, 0, 3]]);
      expect(Math.max(...doorPlates(f, []).flatMap((p) => p.outline.map((q) => p.z + q.y)))).toBeCloseTo(3);
    }
  });
  it('leave no slivers around an opening as wide as the wall', () => {
    expect(pieces(wallPrisms(straight(opening('door', { width: 900, height: 2 }))))).toEqual([[0, 4, 2, 3]]);
  });
  it('keep several openings apart, in whatever order they were added', () => {
    const f = straight(opening('window', { id: 'b', pos: 300, width: 50, sill: 1, height: 1 }), opening('door', { id: 'a', pos: 100, width: 80, height: 2 }));
    expect(volume(wallPrisms(f))).toBeCloseTo((4 * 3 - 0.5 * 1 - 0.8 * 2) * 0.2);
  });
  it('close at mitred corners, whichever way they run', () => {
    const f = floor('f', 0, { walls: [wall('w', 400, 300, 0, 300, 0, 0, 400, 0, 400, 300)], openings: [opening('door', { height: 2, width: 100 })] });
    expect(volume(wallPrisms(f))).toBeCloseTo((4.2 * 3.2 - 3.8 * 2.8) * 3 - 1 * 2 * 0.2);
  });
});

describe('slabs', () => {
  it('reach to the outside of the walls and lie under the floor', () => {
    const f = floor('f', 0, { walls: [wall('w', 0, 0, 400, 0, 400, 300, 0, 300, 0, 0)] });
    const [slab, ...rest] = slabPrisms({ floors: [f], settings: { slabThickness: 0.25 } } as unknown as Project, f);
    expect(rest).toEqual([]);
    expect([slab.from, slab.to]).toEqual([-0.25, 0]);
    expect(area(slab.outline)).toBeCloseTo(4.2 * 3.2);
  });
  it('are left out without walls', () => {
    const f = floor('f', 0);
    expect(slabPrisms({ floors: [f], settings: {} } as unknown as Project, f)).toEqual([]);
  });
});

describe('floors in space', () => {
  it('stand on each other by their matching points, whatever their scale', () => {
    const g = floor('g', 0, { anchor: { x: 100, y: 200 } });
    const u = floor('u', 1, { anchor: { x: 70, y: 30 } }, { scale: 0.02 });
    const low = floor('low', -1, { anchor: { x: 100, y: 200 } }, { ceiling_height: 2 });
    const p = { floors: [low, g, u], settings: { slabThickness: 0.5, groundFloor: 'g' } } as unknown as Project;
    const at = (f: Floor) => {
      const o = floorOffset(p, f);
      return [o.x + f.design.anchor!.x * effectiveScale(f), o.y + f.design.anchor!.y * effectiveScale(f), o.z].map((v) => +v.toFixed(6));
    };
    expect(at(g)).toEqual([1, 2, 0]);
    expect(at(u)).toEqual([1, 2, 3.5]);
    expect(at(low)).toEqual([1, 2, -2.5]);
  });
});

describe('cables in space', () => {
  const settings = resolveWiring({ wallDistance: 0 });
  const build = (f: Floor, p: Project) => {
    const d = wiredDesign(p, f, settings);
    return spaceCables(f, d, settings, planRoutes(d, settings, effectiveScale(f)));
  };
  it('meet at the riser between two floors', () => {
    const g = floor('g', 0, { anchor: { x: 0, y: 0 }, elements: [el('m', 'main_box', 800, 0), el('r', 'riser', 500, 0)] });
    // Upstairs at another scale.
    const u = floor('u', 1, { anchor: { x: 0, y: 0 }, elements: [el('r', 'riser', 250, 0), el('b', 'local_box', 150, 0, { boxType: 'sockets' })] }, { scale: 0.02 });
    const p = { floors: [g, u], settings: { slabThickness: 0.5 } } as unknown as Project;
    p.floors.forEach((f) => connectOrphans(f.design, settings, { viaRiser: viaRiser(p, f) }));
    const [[below], [above]] = [build(g, p), build(u, p)];
    const inBuilding = (f: Floor, q: { x: number; y: number; z: number }) => {
      const o = floorOffset(p, f);
      return { x: o.x + q.x, y: o.y + q.y, z: o.z + q.z };
    };
    const end = inBuilding(u, above.path[above.path.length - 1]);
    const start = inBuilding(g, below.path[0]);
    for (const k of ['x', 'y', 'z'] as const) expect(end[k]).toBeCloseTo(start[k]);
    expect(end.x).toBeCloseTo(5);
    expect(above.color).toBe(below.color);
  });
  it('run side by side at one height on a shared route, and still end at their elements', () => {
    // Three sockets along one wall, all fed from the box at its end.
    const sockets = [300, 500, 700].map((x) => el('s' + x, 'socket', x, 0, { rot: 90 }));
    const f = floor('f', 0, {
      elements: [el('b', 'local_box', 0, 0, { boxType: 'sockets' }), ...sockets],
      wires: sockets.map((s) => ({ id: s.id, from: s.id, to: 'b', kind: 'socket' as const, waypoints: [] })),
    });
    const cables = build(f, { floors: [f], settings: {} } as unknown as Project);
    const level = 3 - settings.routeCeilingOffset;
    for (const c of cables) for (const p of c.path.slice(1, -1)) expect(p.z).toBeCloseTo(level);
    // Where each of them passes 2 m from the box.
    const across = cables.map((c) => {
      const i = c.path.findIndex((p, k) => k > 0 && (p.x - 2) * (c.path[k - 1].x - 2) <= 0 && p.x !== c.path[k - 1].x);
      const [p, q] = [c.path[i - 1], c.path[i]];
      return p.y + ((q.y - p.y) * (2 - p.x)) / (q.x - p.x);
    }).sort((x, y) => x - y);
    for (let i = 1; i < across.length; i++) expect(across[i] - across[i - 1]).toBeGreaterThan(2 * cables[0].radius);
    for (const c of cables) {
      const socket = sockets.find((s) => s.id === c.id)!;
      expect(c.path[0].z).toBeCloseTo(settings.socketHeight);
      expect(Math.hypot(c.path[0].x - socket.x / 100, c.path[0].y)).toBeLessThan(0.1);
      const end = c.path[c.path.length - 1];
      // On the box, which is 15 cm deep and wide.
      expect(end.x).toBeGreaterThan(-0.001);
      expect(end.x).toBeLessThan(0.151);
      expect(Math.abs(end.y)).toBeLessThan(0.076);
    }
  });
});

describe('elements in space', () => {
  it('stand out from the wall at their height, and lights hang from the ceiling', () => {
    const f = floor('f', 0, { elements: [el('s', 'socket', 100, 50, { rot: 90, count: 3 }), el('l', 'light', 200, 200)] });
    const [socket, light] = elementSolids(f, f.design, resolveWiring());
    expect(socket).toMatchObject({ layer: 'sockets', shape: 'box', z: 0.3 });
    expect(socket.x).toBeCloseTo(1);
    expect(socket.y - socket.size[0] / 2).toBeCloseTo(0.5);
    expect(socket.size[1]).toBeGreaterThan(0.2);
    expect(light.z + light.size[2] / 2).toBeCloseTo(3);
  });
});
