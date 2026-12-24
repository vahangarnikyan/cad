import { describe, expect, it } from 'vitest';
import type { Dimension, FloorDesign, Opening, Pt, Wall } from '../types';
import { dimensionProblem, resizeDimension } from './dimensionEdit';
import { shiftWall } from './walls/shift';

const wall = (id: string, points: [number, number][], thickness = 10): Wall => ({ id, points: points.map(([x, y]) => ({ x, y })), thickness: points.slice(1).map(() => thickness) });
const door = (id: string, w: string, seg: number, pos: number, width = 40): Opening => ({ id, type: 'door', wall: w, seg, pos, width });
const plan = (walls: Wall[], openings: Opening[] = []) => ({ walls, openings, rooms: [], elements: [], wires: [] }) as unknown as FloorDesign;
const level = (a: [number, number], b: [number, number], dir: Dimension['dir'] = 'x'): Dimension => ({ id: 'd', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, dir, off: 30 });
const pointsOf = (walls: Wall[], id: string) => walls.find((w) => w.id === id)!.points.map((p: Pt) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]);

/** 400 by 300 between the centerlines, 390 by 290 inside. */
const room = () => wall('r', [[0, 0], [400, 0], [400, 300], [0, 300], [0, 0]]);
const inside = level([5, 150], [395, 150]);
const resize = (d: FloorDesign, dim: Dimension, length: number, end: 'a' | 'b' = 'b') => resizeDimension(d, dim, end, length, 20);
const walls = (r: ReturnType<typeof resize>) => {
  if (!('walls' in r)) throw new Error(JSON.stringify(r));
  return r.walls!;
};

describe('typing in a dimension between walls', () => {
  it('moves the wall at the second point, on either side', () => {
    expect(pointsOf(walls(resize(plan([room()]), inside, 490)), 'r')).toEqual([[0, 0], [500, 0], [500, 300], [0, 300], [0, 0]]);
    expect(pointsOf(walls(resize(plan([room()]), inside, 290)), 'r')).toEqual([[0, 0], [300, 0], [300, 300], [0, 300], [0, 0]]);
  });
  it('moves the other wall instead, also where the outline closes', () => {
    expect(pointsOf(walls(resize(plan([room()]), inside, 490, 'a')), 'r')).toEqual([[-100, 0], [400, 0], [400, 300], [-100, 300], [-100, 0]]);
  });
  it('takes outer corners and vertical distances', () => {
    const outer = level([-5, -5], [405, -5]);
    expect(pointsOf(walls(resize(plan([room()]), outer, 420)), 'r')[1]).toEqual([410, 0]);
    expect(pointsOf(walls(resize(plan([room()]), level([100, 5], [100, 295], 'y'), 200)), 'r')[2]).toEqual([400, 210]);
  });
  it('takes along walls that continue in line, and those that end at it', () => {
    const d = plan([wall('l', [[0, 0], [0, 300]]), wall('m1', [[200, 0], [200, 150]]), wall('m2', [[200, 150], [200, 300]]), wall('t', [[200, 150], [400, 150]]), wall('rest', [[0, 80], [195, 80]])]);
    const after = walls(resize(d, level([5, 40], [195, 40]), 240));
    expect(pointsOf(after, 'm1')).toEqual([[250, 0], [250, 150]]);
    expect(pointsOf(after, 'm2')).toEqual([[250, 150], [250, 300]]);
    expect(pointsOf(after, 't')).toEqual([[250, 150], [400, 150]]);
    expect(pointsOf(after, 'rest')).toEqual([[0, 80], [245, 80]]);
  });
  it('slides a wall along those it ends in', () => {
    const d = plan([room(), wall('m', [[200, 0], [200, 300]])]);
    expect(pointsOf(walls(resize(d, level([5, 150], [195, 150]), 90)), 'm')).toEqual([[100, 0], [100, 300]]);
  });
  it('is exact when the walls are slightly off', () => {
    const d = plan([wall('r', [[0, 0], [400, 2], [400, 300], [0, 300], [0, 0]])]);
    expect(resize(d, level([5, 150], [395, 150]), 490)).toHaveProperty('walls');
    expect(resize(d, level([5, 295], [395, 295]), 490)).toHaveProperty('walls');
  });
  it('does nothing when it is that long already', () => expect(resize(plan([room()]), inside, 390)).toEqual({}));
});

describe('typing in a dimension that cannot change', () => {
  const error = (r: ReturnType<typeof resize>) => ('error' in r ? r.error : JSON.stringify(r));
  it('says so for loose points, slanted ones and wall ends', () => {
    const d = plan([room()]);
    expect(dimensionProblem(d, level([5, 150], [200, 150]), 'b')).toMatch(/not on a door/);
    expect(dimensionProblem(d, level([5, 150], [395, 250], 'slant'), 'b')).toMatch(/Only horizontal/);
    expect(dimensionProblem(plan([wall('w', [[0, 0], [400, 0]])]), level([0, 5], [400, 5]), 'b')).toMatch(/not on a door/);
    expect(dimensionProblem(d, inside, 'b')).toBeNull();
  });
  it('refuses both faces of one wall', () => expect(error(resize(plan([room()]), level([395, 150], [405, 150]), 50))).toMatch(/move together/));
  it('refuses with a wall at an angle', () => {
    expect(error(resize(plan([wall('w', [[0, 0], [400, 100], [400, 300]]), wall('l', [[0, 100], [0, 300]])]), level([5, 200], [395, 200]), 300))).toMatch(/at an angle/);
  });
  it('refuses to pass another wall, or to leave the one it ends in', () => {
    const m = [room(), wall('m', [[200, 0], [200, 300]])];
    expect(error(resize(plan(m), level([5, 150], [195, 150]), 500))).toMatch(/in the way|come apart/);
    expect(error(resize(plan([...m, wall('p', [[300, 100], [300, 200]])]), level([5, 150], [195, 150]), 350))).toMatch(/in the way/);
    expect(error(resize(plan(m), inside, 100))).toMatch(/in the way|come apart/);
    expect(error(resize(plan([wall('h', [[0, 0], [300, 0]]), wall('l', [[0, 0], [0, 200]]), wall('m', [[200, 0], [200, 200]])]), level([5, 100], [195, 100]), 390))).toMatch(/come apart/);
  });
  it('refuses to make a joined wall too short', () => {
    expect(error(shiftWall([wall('w', [[0, 0], [100, 0], [100, 200]])], { id: 'w', idx: 1 }, 'x', -98))).toMatch(/too short/);
  });
  it('refuses when a door has no room left', () => {
    const d = plan([room()], [door('o', 'r', 0, 300)]);
    expect(walls(resize(d, inside, 330))).toBeTruthy();
    expect(error(resize(d, inside, 300))).toMatch(/enough room/);
    const t = plan([room(), wall('m', [[200, 0], [200, 300]])], [door('o', 'r', 0, 300)]);
    expect(error(resize(t, level([5, 150], [195, 150]), 290))).toMatch(/enough room/);
  });
});

describe('typing in a dimension at a door', () => {
  const d = plan([room()], [door('o', 'r', 0, 100), door('p', 'r', 0, 250)]);
  it('slides it, at the same width', () => {
    expect(resize(d, level([5, 5], [80, 5]), 95)).toEqual({ opening: 'o', patch: { pos: 120, width: 40 } });
    // The bottom wall runs from right to left.
    const low = plan([room()], [door('o', 'r', 2, 100)]);
    expect(resize(low, level([5, 295], [280, 295]), 265)).toEqual({ opening: 'o', patch: { pos: 110, width: 40 } });
  });
  it('changes its width between its own edges, from the side that stays', () => {
    expect(resize(d, level([80, 5], [120, 5]), 60)).toEqual({ opening: 'o', patch: { pos: 110, width: 60 } });
    expect(resize(d, level([80, 5], [120, 5]), 60, 'a')).toEqual({ opening: 'o', patch: { pos: 90, width: 60 } });
  });
  it('refuses where it does not fit', () => {
    expect(resize(d, level([5, 5], [80, 5]), 200)).toHaveProperty('error');
    expect(resize(d, level([80, 5], [120, 5]), 160)).toHaveProperty('error');
    expect(resize(d, level([80, 5], [120, 5]), 10)).toHaveProperty('error');
  });
});
