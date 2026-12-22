import { describe, expect, it } from 'vitest';
import type { Dimension, Opening, Pt, Separator, Wall } from '../types';
import { carryDimensions, directionAt, directions, layoutDimension, moveDimensionPoint, offsetAt, openingPoints } from './dimensions';
import { placeOpenings } from './walls/openings';

const pt = (x: number, y: number): Pt => ({ x, y });
const wall = (id: string, thickness: number, ...c: number[]): Wall => {
  const points = Array.from({ length: c.length / 2 }, (_, i) => pt(c[2 * i], c[2 * i + 1]));
  return { id, points, thickness: points.slice(1).map(() => thickness) };
};
const dim = (a: Pt, b: Pt, dir: Dimension['dir'], off = 0): Dimension => ({ id: 'd', a, b, dir, off });
const near = (p: Pt, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 4);
  expect(p.y).toBeCloseTo(y, 4);
};

describe('the direction of a dimension', () => {
  it('is fixed for points that are level or upright', () => {
    expect(directions(pt(0, 0), pt(100, 0.5))).toEqual(['x']);
    expect(directions(pt(0, 0), pt(0.5, -100))).toEqual(['y']);
    expect(directions(pt(0, 0), pt(100, 3))).toHaveLength(3);
    for (const p of [pt(50, 90), pt(300, 0), pt(-80, 5)]) {
      expect(directionAt(pt(0, 0), pt(100, 0), p, undefined, 10)).toBe('x');
      expect(directionAt(pt(0, 0), pt(0, 100), p, undefined, 10)).toBe('y');
    }
  });
  const at = (x: number, y: number, current?: Dimension['dir']) => directionAt(pt(0, 0), pt(200, 100), pt(x, y), current, 10);
  it('follows from where the pointer is', () => {
    expect([at(100, -60), at(100, 180), at(-60, 50), at(290, 50), at(100, 50), at(150, 20)]).toEqual(['x', 'x', 'y', 'y', 'slant', 'slant']);
  });
  it.each([[200, 100], [200, 200], [60, 300], [300, 10], [-250, 90]])('can be any of the three, near and far, on both sides (%i, %i)', (x, y) => {
    const [a, b] = [pt(0, 0), pt(x, y)];
    const len = Math.hypot(x, y);
    const ways = { x: pt(0, 1), y: pt(1, 0), slant: pt(-y / len, x / len) };
    for (const [dir, way] of Object.entries(ways))
      for (const far of [400, 1000, 50000, -400, -50000])
        for (const current of [undefined, 'x', 'y', 'slant'] as const) expect(directionAt(a, b, pt(x / 2 + way.x * far, y / 2 + way.y * far), current, 10)).toBe(dir);
  });
  it('does not change right at a border', () => {
    // Seen from the middle, (100, 50): 45 degrees is halfway between horizontal and vertical.
    const around = (degrees: number, current?: Dimension['dir']) => at(100 + 500 * Math.cos((degrees * Math.PI) / 180), 50 + 500 * Math.sin((degrees * Math.PI) / 180), current);
    expect([around(44), around(46)]).toEqual(['y', 'x']);
    expect([around(44, 'x'), around(46, 'y')]).toEqual(['x', 'y']);
    expect([around(40, 'x'), around(50, 'y')]).toEqual(['y', 'x']);
    expect([at(100, -8), at(100, -8, 'slant'), at(100, -15, 'slant')]).toEqual(['x', 'slant', 'x']);
  });
});

describe('the line of a dimension', () => {
  it('goes to the pointer and shows the distance in its direction', () => {
    const [a, b] = [pt(0, 0), pt(300, 400)];
    const x = layoutDimension(dim(a, b, 'x', offsetAt(a, b, pt(77, -50), 'x', [], 0)));
    near(x.from, 0, -50);
    near(x.to, 300, -50);
    expect([x.length, x.angle]).toEqual([300, 0]);
    const y = layoutDimension(dim(a, b, 'y', offsetAt(a, b, pt(350, 9), 'y', [], 0)));
    near(y.from, 350, 0);
    near(y.to, 350, 400);
    expect([y.length, y.angle]).toEqual([400, -90]);
    const s = layoutDimension(dim(a, b, 'slant', offsetAt(a, b, pt(-80, 60), 'slant', [], 0)));
    near(s.from, -80, 60);
    near(s.to, 220, 460);
    expect(s.length).toBeCloseTo(500, 6);
  });
  it('has a number that is never upside down', () => {
    for (const b of [pt(100, 60), pt(-100, 60), pt(100, -60), pt(-100, -60)]) expect(Math.abs(layoutDimension(dim(pt(0, 0), b, 'slant')).angle)).toBeLessThanOrEqual(90);
  });
  it('lines up with others that run the same way', () => {
    const others = [dim(pt(300, 0), pt(400, 0), 'x', -50), dim(pt(0, 0), pt(0, 90), 'y', -46)];
    const off = (y: number, reach: number) => offsetAt(pt(0, 0), pt(100, 0), pt(50, y), 'x', others, reach);
    expect([off(-45, 8), off(-45, 0), off(-30, 8)]).toEqual([-50, -45, -30]);
  });
  it('stays on its side when slanted points become level', () => {
    for (const x of [100, -100]) {
      const [a, b] = [pt(0, 0), pt(x, 5)];
      const off = offsetAt(a, b, pt(x / 2, -40), 'slant', [], 0);
      const level = layoutDimension(dim(a, pt(x, 0), 'slant', off));
      expect(level.dir).toBe('x');
      expect(level.level).toBeLessThan(-30);
    }
  });
  it('stays where it is while one of its points is moved', () => {
    const d = dim(pt(0, 0), pt(100, 50), 'x', offsetAt(pt(0, 0), pt(100, 50), pt(0, -40), 'x', [], 0));
    const moved = layoutDimension(moveDimensionPoint(d, 'b', pt(150, 90)));
    expect(moved.level).toBeCloseTo(-40, 6);
    expect(moved.length).toBe(150);
  });
});

describe('dimensions follow', () => {
  const door: Opening = { id: 'o', type: 'door', wall: 't', seg: 0, pos: 100, width: 40 };
  const top = wall('t', 10, 0, 0, 400, 0);
  const bottom = wall('b', 10, 0, 300, 400, 300);
  const plan = (walls: Wall[], openings: Opening[] = [], separators: Separator[] = []) => ({ walls, openings, separators });
  const carry = (d: Dimension, ...args: [ReturnType<typeof plan>, ReturnType<typeof plan>, Parameters<typeof carryDimensions>[3]?]) => carryDimensions([d], ...args)[0];

  it('the faces of walls that move or get another thickness', () => {
    const d = dim(pt(200, 5), pt(200, 295), 'y', 30);
    const moved = carry(d, plan([top, bottom]), plan([top, wall('b', 10, 0, 350, 400, 350)]));
    expect(layoutDimension(moved).length).toBeCloseTo(340, 4);
    expect(layoutDimension(moved).level).toBeCloseTo(230, 4);
    expect(layoutDimension(carry(d, plan([top, bottom]), plan([wall('t', 20, 0, 0, 400, 0), bottom]))).length).toBeCloseTo(285, 4);
  });
  it('and keep the line at the same distance from the closest point', () => {
    const [a, b] = [pt(0, -5), pt(400, 305)];
    const d = dim(a, b, 'x', offsetAt(a, b, pt(0, -45), 'x', [], 0));
    const level = (walls: Wall[]) => layoutDimension(carry(d, plan([top, bottom]), plan(walls))).level;
    expect(level([top, wall('b', 10, 0, 400, 400, 400)])).toBeCloseTo(-45, 4);
    expect(level([wall('t', 10, 0, -100, 400, -100), bottom])).toBeCloseTo(-145, 4);
  });
  it('edges of doors that slide, change width or go to another wall', () => {
    expect(openingPoints(placeOpenings([door], [top]))).toContainEqual(pt(80, 5));
    const d = dim(pt(200, 5), pt(80, 5), 'x', 20);
    const to = (patch: Partial<Opening>) => carry(d, plan([top, bottom], [door]), plan([top, bottom], [{ ...door, ...patch }]));
    near(to({ pos: 150 }).b, 130, 5);
    near(to({ width: 60 }).b, 70, 5);
    near(to({ wall: 'b' }).b, 80, 305);
    near(to({ pos: 150 }).a, 200, 5);
    // A door that is deleted leaves the point on the wall.
    expect(carry(d, plan([top, bottom], [door]), plan([top, bottom]))).toBe(d);
  });
  it('the same edge of a door when its wall is turned around', () => {
    const d = dim(pt(200, 5), pt(80, 5), 'x', 20);
    const turned = carry(d, plan([top], [door]), plan([wall('t', 10, 400, 0, 0, 0)], [{ ...door, pos: 300 }]), (id, idx) => ({ id, idx, flipped: true }));
    near(turned.a, 200, 5);
    near(turned.b, 80, 5);
  });
  it('the corner of a room, not the door next to it', () => {
    const left = wall('l', 10, 100, 0, 100, 300);
    const near = { ...door, pos: 125 };
    const d = dim(pt(105, 5), pt(300, 5), 'x', 20);
    const walls = [top, left, bottom];
    expect(carry(d, plan(walls, [near]), plan(walls, [{ ...near, pos: 200 }]))).toBe(d);
  });
  it('separators, and nothing when points are in the open', () => {
    const line = (x: number): Separator => ({ id: 's', points: [pt(x, 5), pt(x, 295)] });
    const d = dim(pt(30, 150), pt(250, 150), 'x', 10);
    const moved = carry(d, plan([top, bottom], [], [line(250)]), plan([top, bottom], [], [line(280)]));
    near(moved.a, 30, 150);
    near(moved.b, 280, 150);
    expect(carry(d, plan([top, bottom]), plan([top, wall('b', 10, 0, 350, 400, 350)]))).toBe(d);
  });
});
