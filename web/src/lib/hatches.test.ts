import { describe, expect, it } from 'vitest';
import type { El, Floor, FloorDesign, Wall } from '../types';
import { findAreas } from './areas';
import { ceilingSheets } from './ceilings';
import { hatchesOf, isBoxInBeam, isBoxTight } from './hatches';
import { sizeOf } from './regions';
import { elementSolids } from './space/elements';
import { elementHeight, resolveWiring, routeHeight, summarize } from './wiring';

/** 1 plan unit is 1 cm. The room inside is 4 by 3 m. */
const box: Wall = { id: 'o', points: [[-10, -10], [410, -10], [410, 310], [-10, 310], [-10, -10]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] };
const settings = resolveWiring({ slackPercent: 0 });
/** On the wall at the top of the plan, facing down into the room. */
const el = (id: string, kind: El['kind'], x: number, more: Partial<El> = {}): El => ({ id, kind, x, y: 0, rot: 90, ...more });
const junction = (x: number, more: Partial<El> = {}) => el('b' + x, 'local_box', x, { boxType: 'sockets', ...more });
const floor = (elements: El[], drop = 0.3, more: Partial<FloorDesign> = {}) =>
  ({ id: 'f', idx: 0, name: 'f', ceiling_height: 3, scale: 0.01, design: { walls: [box], openings: [], rooms: [], elements, wires: [], ceilings: drop ? [{ id: 'c', x: 200, y: 150, drop, thickness: 0 }] : [], ...more } }) as unknown as Floor;
const xs = (f: Floor) => hatchesOf(f, settings).map((h) => [Math.min(...h.region.outline.map((p) => p.x)), Math.max(...h.region.outline.map((p) => p.x))].map(Math.round));

describe('heights under a lowered ceiling', () => {
  const height = (e: El, drop?: number) => elementHeight(e, settings, floor([e], drop));
  it('are measured from it for lights and fans, unless set by hand', () => {
    const light = el('l', 'light', 200, { y: 100 });
    expect([height(light), height(light, 0)]).toEqual([2.7, 3]);
    expect([height(el('v', 'fan', 200)), height(el('v', 'fan', 200), 0)].map((v) => +v.toFixed(3))).toEqual([2.5, 2.8]);
    expect(height(el('v', 'fan', 200, { height: 2 }))).toBe(2);
  });
  it('put junction boxes above it', () => {
    // 20 cm below the slab, as the setting says; closer where there is less room.
    expect([0, 0.5, 0.3, 0.1, 0.02].map((drop) => +height(junction(200), drop).toFixed(3))).toEqual([2.8, 2.8, 2.8, 2.93, 2.97]);
  });
  it('put boxes on top of the ceiling, not into its thickness', () => {
    const thick = { ceilings: [{ id: 'c', x: 200, y: 150, drop: 0.1, thickness: 0.05 }] };
    // The top of the ceiling is at 2.9 m, whatever its thickness.
    expect(elementHeight(junction(200), settings, floor([], 0.1, thick))).toBeCloseTo(2.93);
    expect(isBoxTight(junction(200), settings, floor([], 0.1, thick))).toBe(false);
    expect(isBoxTight(junction(200, { height: 2.92 }), settings, floor([], 0.1, thick))).toBe(true);
    expect(elementHeight(el('l', 'light', 200, { y: 100 }), settings, floor([], 0.1, thick))).toBeCloseTo(2.85);
  });
  it('tell when there is too little room for a box', () => {
    const tight = (drop: number, more?: Partial<El>) => isBoxTight(junction(200, more), settings, floor([], drop));
    expect([0, 0.3, 0.1, 0.06, 0.04].map((d) => tight(d))).toEqual([false, false, false, false, true]);
    // By hand: in the ceiling, and below it.
    expect([tight(0.3, { height: 2.71 }), tight(0.3, { height: 1.5 })]).toEqual([true, false]);
  });
  it('keep cables above the ceiling, and make those to lights longer', () => {
    expect([0, 0.5, 0.1].map((d) => +routeHeight(settings, floor([], d)).toFixed(3))).toEqual([2.85, 2.85, 2.95]);
    const d = [junction(100, { boxType: 'lighting' }), el('l', 'light', 100, { y: 200 })];
    const wires = [{ id: 'w', from: 'l', to: 'b100', kind: 'light' as const, waypoints: [] }];
    const total = (drop: number) => {
      const f = floor(d, drop, { wires });
      return summarize(f.design, settings, f).total;
    };
    expect(total(0.5) - total(0.3)).toBeCloseTo(0.2);
  });
});

it('junction boxes lie flat', () => {
  const f = floor([junction(200)]);
  expect(elementSolids(f, f.design, settings)[0].size).toEqual([0.15, 0.15, 0.06]);
});

describe('boxes at beams', () => {
  // From 2.6 to 3 m high, and 40 cm wide around x = 200.
  const beams = [{ id: 'b', a: { x: 200, y: -10 }, b: { x: 200, y: 310 }, width: 40, depth: 0.4 }];
  const inside = (x: number, more?: Partial<El>, drop = 0.3) => isBoxInBeam(junction(x, more), settings, floor([], drop, { beams }));
  it('are inside one when any part of them is, with or without a lowered ceiling', () => {
    expect([200, 225, 240, 100].map((x) => inside(x))).toEqual([true, true, false, false]);
    expect(inside(200, {}, 0)).toBe(true);
  });
  it('can hang below it', () => expect([inside(200, { height: 2.5 }), inside(200, { height: 2.6 })]).toEqual([false, true]));
  it('may touch it, as on a wall with a beam in it', () => {
    const along = [{ id: 'b', a: { x: 0, y: -10 }, b: { x: 400, y: -10 }, width: 20, depth: 0.4 }];
    expect(isBoxInBeam(junction(200), settings, floor([], 0.3, { beams: along }))).toBe(false);
  });
  it('block their door, also when it is shared', () => {
    const blocked = (...list: El[]) => hatchesOf(floor(list, 0.3, { beams }), settings).map((h) => h.blocked);
    expect([blocked(junction(200)), blocked(junction(100)), blocked(junction(160), junction(175))]).toEqual([[true], [false], [true]]);
  });
});

describe('access doors', () => {
  it('are below each box above a lowered ceiling', () => {
    const [door] = hatchesOf(floor([junction(200)]), settings);
    expect(door).toMatchObject({ boxes: ['b200'], width: 0.4, depth: 0.4, level: 2.7, fits: true });
    expect(xs(floor([junction(200)]))).toEqual([[180, 220]]);
  });
  it('are not needed without a lowered ceiling, or for a box below it', () => {
    expect(hatchesOf(floor([junction(200)], 0), settings)).toEqual([]);
    expect(hatchesOf(floor([junction(200, { height: 1.5 })]), settings)).toEqual([]);
  });
  it('move along the wall beside a corner or another door', () => {
    expect(xs(floor([junction(8)]))[0][0]).toBeLessThanOrEqual(2);
    expect(hatchesOf(floor([junction(8)]), settings)[0].fits).toBe(true);
    const [first, second] = hatchesOf(floor([junction(200), junction(230)]), { ...settings, hatchJoin: 0 }).map((h) => { const x = h.region.outline.map((p) => p.x); return [Math.min(...x), Math.max(...x)]; });
    expect(second[0]).toBeGreaterThanOrEqual(first[1] - 0.2);
  });
  it('have their middle below a box that is on no wall', () => {
    const [{ region }] = hatchesOf(floor([junction(200, { y: 150 })]), settings);
    const ys = region.outline.map((p) => p.y);
    // The box is 15 cm deep, from 150 on.
    expect([Math.min(...ys), Math.max(...ys)].map((v) => +v.toFixed(1))).toEqual([137.5, 177.5]);
  });
  it('join when they would be closer than the setting, and then have all boxes right above them', () => {
    // 40 cm wide each: 15 cm between them, and 25 cm.
    expect([255, 265].map((x) => hatchesOf(floor([junction(200), junction(x)]), settings).length)).toEqual([1, 2]);
    expect(hatchesOf(floor([junction(200), junction(265)]), { ...settings, hatchJoin: 0.3 })).toHaveLength(1);
    const f = floor([junction(200), junction(255)]);
    expect(hatchesOf(f, settings)[0]).toMatchObject({ boxes: ['b200', 'b255'], width: expect.closeTo(0.7), depth: 0.4, fits: true });
    expect(xs(f)).toEqual([[193, 263].map((v) => v)]);
  });
  it('join for a box on a wall and one that stands free in front of it', () => {
    const [door, ...more] = hatchesOf(floor([junction(200, { id: 'free', y: 30 }), junction(200)]), settings);
    expect(more).toEqual([]);
    // In the direction of the one on the wall.
    expect(door).toMatchObject({ boxes: ['b200', 'free'], width: 0.4, depth: expect.closeTo(0.45), fits: true });
  });
  it('have exactly the size that was set, also for several boxes', () => {
    const set = { width: 0.437, depth: 0.212 };
    for (const list of [[junction(200, { hatch: set }), junction(230)], [junction(200), junction(230, { hatch: set })]]) {
      const doors = hatchesOf(floor(list), settings);
      expect(doors).toHaveLength(1);
      expect(doors[0]).toMatchObject(set);
      expect(sizeOf([doors[0].region]) * 1e-4).toBeCloseTo(0.437 * 0.212, 3);
    }
  });
  it('stay apart where there is no room for a joined one, or it would get too long', () => {
    const column = { id: 'c', x: 227, y: 30, shape: 'rect' as const, width: 4, depth: 30, rot: 0 };
    const doors = hatchesOf(floor([junction(200), junction(254)], 0.3, { columns: [column] }), settings);
    expect(doors.map((d) => [d.boxes.length, d.fits])).toEqual([[1, true], [1, true]]);
    const row = hatchesOf(floor([20, 70, 120, 170, 220, 270, 320].map((x) => junction(x))), settings);
    expect(row.length).toBeGreaterThan(1);
    expect(Math.max(...row.map((d) => d.width))).toBeLessThanOrEqual(1.5);
  });
  it('say when they do not fit', () => {
    expect(hatchesOf(floor([junction(200, { hatch: { width: 0.4, depth: 1.5 } })]), settings)[0].fits).toBe(true);
    const strip = { ceilingSeparators: [{ id: 's', points: [{ x: -10, y: 30 }, { x: 410, y: 30 }] }], ceilings: [{ id: 'c', x: 200, y: 15, drop: 0.3 }] };
    expect(hatchesOf(floor([junction(200)], 0.3, strip), settings)[0].fits).toBe(false);
    expect(hatchesOf(floor([junction(200, { hatch: { width: 0.4, depth: 0.25 } })], 0.3, strip), settings)[0].fits).toBe(true);
  });
  it('are cut out of the finish of the ceiling', () => {
    const f = floor([junction(200)]);
    const doors = hatchesOf(f, settings);
    const [before, after] = [[], doors].map((list) => ceilingSheets(f, findAreas(f.design, 0.01), list)[0].laid.size);
    expect(before - after).toBeCloseTo(0.16, 2);
    expect(sizeOf(doors.map((h) => h.region)) * 1e-4).toBeCloseTo(0.16, 2);
  });
  it('wear the finish of the ceiling, unless they have a color', () => {
    const covered = (more?: Partial<El>) => {
      const f = floor([junction(200, more)]);
      const { laid, covered: all } = ceilingSheets(f, findAreas(f.design, 0.01), hatchesOf(f, settings))[0];
      expect(all.frame).toEqual(laid.frame);
      return all.size - laid.size;
    };
    // Without the slit of 6 mm around it.
    expect(covered()).toBeCloseTo(0.388 ** 2, 3);
    expect(covered({ hatchColor: '#ffffff' })).toBe(0);
  });
  it('have the color of whichever of their boxes has one', () => {
    const colors = (...list: El[]) => hatchesOf(floor(list), settings).map((h) => h.color);
    expect(colors(junction(200), junction(230, { hatchColor: '#112233' }))).toEqual(['#112233']);
    expect(colors(junction(100), junction(300, { hatchColor: '#112233' }))).toEqual([undefined, '#112233']);
  });
});
