import { describe, expect, it } from 'vitest';
import type { Floor, FloorDesign, Separator, Wall } from '../types';
import { findAreas } from './areas';
import { addCuts } from './cuts';
import { flooringOn } from './flooring';
import { coverShapes, floorPatches, spacesOf } from './patches';
import { wallFaces } from './walls/faces';
import { finishesOn } from './walls/finishes';
import { divideFaces } from './walls/patches';

const box: Wall = { id: 'o', points: [[-10, -10], [610, -10], [610, 310], [-10, 310], [-10, -10]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] };
const middle: Separator = { id: 's', points: [{ x: 200, y: 0 }, { x: 200, y: 300 }] };
const floor = (design: object) => ({ id: 'f', idx: 0, name: 'f', ceiling_height: 3, scale: 0.01, design: { walls: [box], openings: [], rooms: [], elements: [], wires: [], ...design } as unknown as FloorDesign }) as unknown as Floor;
const floors = ({ design }: Floor) => {
  const patches = floorPatches(spacesOf(design, findAreas(design, 0.01), 0.01), design.floorCuts ?? [], 0.01);
  const worn = flooringOn(patches, design.flooring ?? []);
  return patches.map((p) => [Math.round(p.size), worn.get(p.key)?.color]).sort();
};
const walls = (f: Floor) => {
  const patches = divideFaces(wallFaces(f, spacesOf(f.design, findAreas(f.design, 0.01), 0.01)), f.design.wallCuts ?? [], 0.01).flatMap((x) => x.patches);
  const worn = finishesOn(patches, f.design.finishes ?? []);
  return patches.filter((p) => p.face.area && p.face.normal.y > 0.99).map((p) => [Math.round(p.frame.length), worn.get(p.key)?.color]).sort();
};

describe('a project from before there were cuts', () => {
  it('has a cut where the floors on both sides of a separator differ', () => {
    const f = floor({ separators: [middle], flooring: [{ id: 'a', x: 100, y: 150, color: '#f00' }, { id: 'b', x: 400, y: 150, color: '#0f0' }] });
    expect(addCuts(f)).toBe(true);
    expect(f.design.floorCuts!.map((c) => c.points)).toEqual([middle.points]);
    expect(floors(f)).toEqual([[12, '#0f0'], [6, '#f00']]);
    expect(f.design.separators).toEqual([middle]);
  });
  it('also where one side is bare, but not where both are alike', () => {
    const one = floor({ separators: [middle], flooring: [{ id: 'a', x: 100, y: 150, color: '#f00' }] });
    addCuts(one);
    expect(floors(one)).toEqual([[12, undefined], [6, '#f00']]);
    const same = floor({ separators: [middle], flooring: [{ id: 'a', x: 100, y: 150, color: '#f00' }, { id: 'b', x: 400, y: 150, color: '#f00' }] });
    addCuts(same);
    expect([same.design.floorCuts, floors(same)]).toEqual([[], [[18, '#f00']]]);
  });
  it('has an upright cut where the wall is done differently on both sides', () => {
    const upper = (id: string, pos: number, color: string) => ({ id, wall: 'o', seg: 0, side: 1, pos, color });
    const f = floor({ separators: [middle], finishes: [upper('a', 110, '#f00'), upper('b', 410, '#0f0')] });
    addCuts(f);
    expect(walls(f)).toEqual([[2, '#f00'], [4, '#0f0']]);
    expect(f.design.wallCuts).toMatchObject([{ points: [{ wall: 'o', seg: 0, level: 'floor' }, { wall: 'o', seg: 0, level: 'top' }] }]);
    const bare = floor({ separators: [middle], finishes: [upper('a', 110, '#f00')] });
    addCuts(bare);
    expect(walls(bare)).toEqual([[2, '#f00'], [4, undefined]]);
    const same = floor({ separators: [middle], finishes: [upper('a', 110, '#f00'), upper('b', 410, '#f00')] });
    addCuts(same);
    expect([same.design.wallCuts, walls(same)]).toEqual([[], [[6, '#f00']]]);
  });
  it('has the finishes of its ceilings apart from their heights', () => {
    const f = floor({ ceilingSeparators: [middle], ceilings: [{ id: 'a', x: 100, y: 150, drop: 0, color: '#f00' }, { id: 'b', x: 400, y: 150, drop: 0, color: '#0f0' }] });
    addCuts(f);
    expect([f.design.ceilings, f.design.ceilingCuts!.length, coverShapes(f).length]).toEqual([[], 1, 2]);
    const worn = flooringOn(coverShapes(f), f.design.ceilingLooks!);
    expect([...worn.values()].map((l) => l.color).sort()).toEqual(['#0f0', '#f00']);
    const lowered = floor({ ceilingSeparators: [middle], ceilings: [{ id: 'a', x: 100, y: 150, drop: 0.3, color: '#f00' }] });
    addCuts(lowered);
    expect([lowered.design.ceilings, lowered.design.ceilingCuts]).toEqual([[{ id: 'a', x: 100, y: 150, drop: 0.3 }], []]);
  });
  it('has lines in place of level and upright cuts of walls, with the same pieces and finishes', () => {
    const on = { wall: 'o', seg: 0, side: 1 as const };
    const level = { id: 'l', ...on, pos: 310, height: 1, dir: 'along' };
    const upright = { id: 'u', ...on, pos: 210, height: 0.5, dir: 'up' };
    const wall = (pos: number, height: number, color: string) => ({ id: color, ...on, pos, height, color });
    const f = floor({ floorCuts: [], ceilingCuts: [], ceilingLooks: [], wallCuts: [level, upright], finishes: [wall(110, 0.5, '#f00'), wall(410, 0.5, '#0f0'), wall(310, 2, '#00f')] });
    expect(addCuts(f)).toBe(true);
    const patches = divideFaces(wallFaces(f, spacesOf(f.design, findAreas(f.design, 0.01), 0.01)), f.design.wallCuts!, 0.01).flatMap((x) => x.patches);
    const worn = finishesOn(patches, f.design.finishes!);
    expect(patches.filter((p) => p.divided).map((p) => [+p.size.toFixed(2), worn.get(p.key)?.color]).sort()).toEqual([[12, '#00f'], [2, '#f00'], [4, '#0f0']]);
    expect(f.design.wallCuts!.find((c) => c.id === 'u')!.points[1]).toMatchObject({ cut: { id: 'l' } });
    expect(addCuts(f)).toBe(false);
  });
  it('is converted once', () => {
    const f = floor({ separators: [middle], flooring: [{ id: 'a', x: 100, y: 150, color: '#f00' }] });
    addCuts(f);
    f.design.floorCuts = [];
    expect([addCuts(f), f.design.floorCuts]).toEqual([false, []]);
    expect(addCuts(floor({ separators: [middle] }))).toBe(false);
  });
});
