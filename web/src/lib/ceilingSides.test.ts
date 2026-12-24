import { describe, expect, it } from 'vitest';
import type { Ceiling, CeilingSide, Floor, FloorDesign, Separator, Wall } from '../types';
import { findAreas } from './areas';
import { carrySides, sidesOn, withSides } from './ceilingSides';
import { ceilingSheets, ceilingSize, sidesOf } from './ceilings';
import { materialsOf } from './tiles';

/** 1 plan unit is 1 cm. The room inside is 4 by 3 m. */
const box: Wall = { id: 'o', points: [[-10, -10], [410, -10], [410, 310], [-10, 310], [-10, -10]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] };
const line = (...c: number[]): Separator => ({ id: 's' + c.join(), points: c.flatMap((x, i) => (i % 2 ? [] : [{ x, y: c[i + 1] }])) });
const ceiling = (x: number, y: number, drop: number): Ceiling => ({ id: `c${x},${y}`, x, y, drop, thickness: 0 });
const floor = (design: Partial<FloorDesign>) => ({ id: 'f', idx: 0, name: 'f', ceiling_height: 3, scale: 0.01, design: { walls: [box], openings: [], rooms: [], elements: [], wires: [], ...design } }) as unknown as Floor;
const sheets = (f: Floor) => ceilingSheets(f, findAreas(f.design, 0.01));
/** A box for a duct in the corner, with two open sides. */
const duct = (x = 100, y = 80, more: Partial<FloorDesign> = {}) => floor({ ceilingSeparators: [line(x, -10, x, y, -10, y)], ceilings: [ceiling(20, 20, 0.4)], ...more });
const red = { color: '#ff0000' };
/** The faces with a finish of their own, by which way they face and where. */
const worn = (f: Floor, list: CeilingSide[]) => {
  const { steps } = sidesOf(f);
  const on = sidesOn(steps, list);
  return steps.flatMap((s) => (on.has(s.key) ? [[Math.round(s.normal.x) || 0, Math.round(s.normal.y) || 0, Math.round(Math.max(s.a.x, s.b.x)), Math.round(Math.max(s.a.y, s.b.y))]] : []));
};
const right = (f: Floor) => sidesOf(f).steps.find((s) => s.normal.x > 0.9)!;
const paint = (f: Floor) => withSides([], sidesOf(f).steps, [right(f)], red);

describe('upright faces of a ceiling', () => {
  it('are one for each straight side, also when a separator has a point in it', () => {
    expect(sidesOf(duct()).steps).toHaveLength(2);
    const f = floor({ ceilingSeparators: [line(200, -10, 200, 100, 200, 310)], ceilings: [ceiling(100, 150, 0.4)] });
    expect(sidesOf(f).steps).toHaveLength(1);
  });
  it('are apart where the ceiling beside them changes', () => {
    const f = floor({ ceilingSeparators: [line(200, -10, 200, 310), line(200, 100, 410, 100)], ceilings: [ceiling(100, 150, 0.4), ceiling(300, 50, 0.2)] });
    expect(sidesOf(f).steps.filter((s) => s.normal.x > 0.9).map((s) => +s.top.toFixed(2)).sort()).toEqual([2.8, 3]);
  });
  it('get and lose a finish without the others', () => {
    const f = duct();
    const { steps } = sidesOf(f);
    const one = paint(f);
    expect(worn(f, one)).toEqual([[1, 0, 100, 80]]);
    const both = withSides(one, steps, steps, { color: '#00ff00' });
    expect(both.map((s) => s.color)).toEqual(['#00ff00', '#00ff00']);
    expect(worn(f, withSides(both, steps, [right(f)], null))).toEqual([[0, 1, 100, 80]]);
  });
  it('are counted by themselves when they have a finish', () => {
    const f = duct(100, 80, { ceilingSides: paint(duct()) });
    const part = sheets(f).find((s) => s.drop)!;
    expect(ceilingSize(part)).toBeCloseTo(1 * 0.8 + 1 * 0.4, 1);
    const side = part.steps.find((s) => s.own)!;
    expect(materialsOf([{ floor: f, side, finish: side.own! }], {}, () => 1)).toMatchObject([{ color: '#ff0000', ceilings: expect.closeTo(0.8 * 0.4, 2), walls: 0 }]);
  });
});

describe('their finish, after the ceiling changed', () => {
  const carried = (from: Floor, to: Floor) => worn(to, carrySides(paint(from), sidesOf(from), sidesOf(to)));
  it('moves along with the face', () => {
    expect(carried(duct(), duct(180))).toEqual([[1, 0, 180, 80]]);
    expect(carried(duct(), duct(60, 150))).toEqual([[1, 0, 60, 150]]);
  });
  it('stays when only the height changes', () => expect(carried(duct(), duct(100, 80, { ceilings: [ceiling(20, 20, 0.2)] }))).toEqual([[1, 0, 100, 80]]));
  it('goes when the face is gone, and not to one of another ceiling', () => {
    const from = duct();
    const to = floor({ ceilingSeparators: [line(300, -10, 300, 310)], ceilings: [] });
    expect(carrySides(paint(from), sidesOf(from), sidesOf(to))).toEqual([]);
    const other = (drop: number) => floor({ ceilingSeparators: [line(100, -10, 100, 80, -10, 80), line(-10, 200, 200, 200, 200, 310)], ceilings: [ceiling(20, 20, drop), ceiling(50, 250, 0.4)] });
    const list = withSides([], sidesOf(other(0.4)).steps, sidesOf(other(0.4)).steps.filter((s) => s.normal.x > 0.9 && s.a.x < 150), red);
    expect(list).toHaveLength(1);
    expect(carrySides(list, sidesOf(other(0.4)), sidesOf(other(0)))).toEqual([]);
  });
  it('is on both halves of a divided one', () => {
    const f = (more: Partial<FloorDesign>) => floor({ ceilingSeparators: [line(200, -10, 200, 310)], ceilings: [ceiling(100, 150, 0.4)], ...more });
    const to = f({ ceilingSeparators: [line(200, -10, 200, 310), line(200, 100, 410, 100)], ceilings: [ceiling(100, 150, 0.4), ceiling(300, 50, 0.2)] });
    const list = carrySides(paint(f({})), sidesOf(f({})), sidesOf(to));
    expect(list).toHaveLength(2);
    expect(new Set(list.map((s) => s.id)).size).toBe(2);
    expect(worn(to, list)).toHaveLength(2);
  });
});
