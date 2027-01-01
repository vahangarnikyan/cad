import { describe, expect, it } from 'vitest';
import type { Floor, FloorDesign, Separator, Wall } from '../types';
import { findAreas } from './areas';
import { ceilingSheets } from './ceilings';
import { groundsOf } from './flooring';
import { ceilingCovers, floorPatches, spacesOf } from './patches';
import { wallFaces } from './walls/faces';

/** 1 plan unit is 1 cm. The room inside is 6 by 3 m. */
const box: Wall = { id: 'o', points: [[-10, -10], [610, -10], [610, 310], [-10, 310], [-10, -10]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] };
const line = (id: string, ...c: number[]): Separator => ({ id, points: c.flatMap((x, i) => (i % 2 ? [] : [{ x, y: c[i + 1] }])) });
const middle = line('s', 200, 0, 200, 300);
const floor = (design: Partial<FloorDesign>) => ({ id: 'f', idx: 0, name: 'f', ceiling_height: 3, scale: 0.01, design: { walls: [box], openings: [], rooms: [], elements: [], wires: [], ...design } }) as unknown as Floor;
const spaces = (f: Floor) => spacesOf(f.design, findAreas(f.design, 0.01), 0.01);
const floors = (f: Floor) => floorPatches(spaces(f), f.design.floorCuts ?? [], 0.01);
const round = (list: { size: number }[]) => list.map((x) => +x.size.toFixed(1)).sort((a, b) => a - b);

describe('floors', () => {
  it('go on across separators of areas, and so do the walls', () => {
    const f = floor({ separators: [middle] });
    expect(findAreas(f.design, 0.01)).toHaveLength(2);
    expect(spaces(f).map((s) => [+s.size.toFixed(2), s.areas.length])).toEqual([[18, 2]]);
    expect(wallFaces(f, spaces(f)).filter((x) => x.area)).toHaveLength(4);
  });
  it('end where a separator closes an open side', () => {
    const terrace = { ...box, points: box.points.slice(0, 4), thickness: [20, 20, 20] };
    const f = floor({ walls: [terrace], separators: [line('a', 0, 0, 0, 300), middle] });
    expect(findAreas(f.design, 0.01)).toHaveLength(2);
    expect(spaces(f).map((s) => +s.size.toFixed(1))).toEqual([18]);
  });
  it('keep shafts apart', () => {
    const f = floor({ separators: [middle, line('t', 400, 0, 400, 300)], shafts: [{ id: 'x', x: 500, y: 150 }] });
    expect(spaces(f).map((s) => [+s.size.toFixed(1), s.shaft, s.areas.length])).toEqual([[12, false, 2], [6, true, 1]]);
  });
  it('are divided by their own cuts, across areas', () => {
    const f = floor({ separators: [middle], floorCuts: [line('c', 0, 100, 600, 100)] });
    expect([round(floors(f)), findAreas(f.design, 0.01).length]).toEqual([[6, 12], 2]);
    expect(floors(f).every((p) => p.divided && p.areas.length === 2 && Math.abs(p.whole.size - 18) < 0.1)).toBe(true);
    expect(new Set(floors(f).map((p) => p.key)).size).toBe(2);
  });
  it('are in one piece with a cut that ends halfway', () => {
    expect(floors(floor({ floorCuts: [line('c', 0, 100, 300, 100)] })).map((p) => p.divided)).toEqual([false]);
  });
  it('can start their pattern in the corner of the whole floor', () => {
    const f = floor({ floorCuts: [middle] });
    for (const g of groundsOf(f, floors(f))) expect([g.whole!.length, g.whole!.height]).toEqual([expect.closeTo(6), expect.closeTo(3)]);
  });
});

describe('ceilings', () => {
  const covers = (f: Floor) => ceilingCovers(f, ceilingSheets(f, findAreas(f.design, 0.01)), f.design.ceilingLooks ?? []);
  it('go on across their separators at one height, but not where that changes', () => {
    const one = covers(floor({ ceilingSeparators: [middle] }));
    expect([round(one), one[0].parts.length]).toEqual([[18], 2]);
    const two = covers(floor({ ceilingSeparators: [middle], ceilings: [{ id: 'a', x: 100, y: 150, drop: 0.3 }] }));
    expect(round(two)).toEqual([6, 12]);
    expect(two.every((c) => c.parts.length === 1)).toBe(true);
  });
  it('are divided by their own cuts at one height, and not by those of the floor', () => {
    const f = floor({ floorCuts: [line('c', 0, 100, 600, 100)], ceilingCuts: [middle], ceilingLooks: [{ id: 'l', x: 100, y: 150, color: '#f00' }] });
    expect(round(covers(f))).toEqual([6, 12]);
    expect(covers(f).map((c) => [+c.laid.size.toFixed(1), c.look?.color]).sort()).toEqual([[12, undefined], [6, '#f00']]);
  });
  it('have each of their steps once', () => {
    const f = floor({ ceilingSeparators: [middle], ceilings: [{ id: 'a', x: 100, y: 150, drop: 0.3 }], ceilingCuts: [line('c', 100, 0, 100, 300)] });
    const found = covers(f);
    expect(found).toHaveLength(3);
    expect(found.flatMap((c) => c.steps)).toHaveLength(1);
    expect(found.find((c) => c.steps.length)!.at.x).toBeGreaterThan(100);
  });
});
