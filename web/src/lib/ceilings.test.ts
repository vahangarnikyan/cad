import { describe, expect, it } from 'vitest';
import type { Beam, Ceiling, Floor, FloorDesign, Separator, Wall } from '../types';
import { findAreas } from './areas';
import { carryCeilings, ceilingParts, ceilingShapes, ceilingSheets, ceilingSize, hitCeiling, levelOver, levelsOf, withCeiling } from './ceilings';
import { inFrame } from './flooring';
import { materialsOf } from './tiles';
import { faceSize, wallFaces } from './walls/faces';
import { placeOpenings } from './walls/openings';

/** 1 plan unit is 1 cm. The room inside is 4 by 3 m. */
const box: Wall = { id: 'o', points: [[-10, -10], [410, -10], [410, 310], [-10, 310], [-10, -10]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] };
const line = (...c: number[]): Separator => ({ id: 's' + c.join(), points: c.flatMap((x, i) => (i % 2 ? [] : [{ x, y: c[i + 1] }])) });
const ceiling = (x: number, y: number, drop: number, more: Partial<Ceiling> = {}): Ceiling => ({ id: `c${x},${y}`, x, y, drop, thickness: 0, ...more });
const floor = (design: Partial<FloorDesign>) => ({ id: 'f', idx: 0, name: 'f', ceiling_height: 3, scale: 0.01, design: { walls: [box], openings: [], rooms: [], elements: [], wires: [], ...design } }) as unknown as Floor;
const sheets = (f: Floor) => ceilingSheets(f, findAreas(f.design, 0.01));
const middle = line(200, -10, 200, 310);
/** The left half is 20 cm lower than the slab, the right one 50 cm. */
const two = (more: Partial<FloorDesign> = {}) => floor({ ceilingSeparators: [middle], ceilings: [ceiling(100, 150, 0.2), ceiling(300, 150, 0.5)], ...more });

describe('parts of a ceiling', () => {
  it('follow from walls and ceiling separators, not from those of rooms', () => {
    expect(ceilingParts(floor({ separators: [middle] }))).toHaveLength(1);
    const f = two();
    expect(ceilingParts(f).map((p) => [p.drop, p.level])).toEqual([[0.2, 2.8], [0.5, 2.5]]);
    expect(findAreas(f.design, 0.01)).toHaveLength(1);
  });
  it('are numbered when a room has several', () => {
    const rooms = [{ id: 'r', name: 'Hall', x: 50, y: 50 }];
    expect(sheets(two({ rooms })).map((p) => p.name)).toEqual(['Hall · 1', 'Hall · 2']);
    expect(sheets(floor({ rooms })).map((p) => p.name)).toEqual(['Hall']);
  });
  it('leave some height', () => expect(ceilingParts(floor({ ceilings: [ceiling(100, 150, 9)] }))[0].level).toBe(0.5));
  it('leave out shafts', () => {
    const [part] = ceilingParts(floor({ shafts: [{ id: 'h', x: 9, y: 9 }], ceilings: [ceiling(100, 150, 0.2)] }));
    expect([part.shaft, part.drop]).toEqual([true, 0]);
    // A shaft that takes up a part of it only.
    const [sheet] = sheets(floor({ separators: [middle], shafts: [{ id: 'h', x: 9, y: 9 }], ceilings: [ceiling(100, 150, 0.2)] }));
    expect(sheet.shaft).toBe(false);
    expect(sheet.laid.size).toBeCloseTo(6, 1);
  });
  it('say how high it is anywhere', () => {
    const { at: level, least } = levelsOf(two());
    expect([level({ x: 100, y: 100 }), level({ x: 300, y: 100 }), level({ x: 900, y: 0 })]).toEqual([2.8, 2.5, 3]);
    expect(least).toBe(0.2);
    const none = levelsOf({ ceiling_height: 3 } as Floor);
    expect([none.at({ x: 0, y: 0 }), none.least]).toEqual([3, null]);
  });
});

describe('the thickness of a ceiling', () => {
  // The ceiling sits right below a beam of the same depth.
  const beams: Beam[] = [{ id: 'b', a: { x: 0, y: 150 }, b: { x: 400, y: 150 }, width: 20, depth: 0.4 }];
  const f = (thickness?: number) => floor({ beams, ceilings: [ceiling(100, 150, 0.4, { thickness })] });
  it('is below the height that it is lowered to', () => {
    const [sheet] = sheets(f());
    expect([sheet.drop, sheet.thickness, sheet.level]).toEqual([0.4, 0.012, expect.closeTo(2.588)]);
    expect(sheets(f(0.05))[0].level).toBeCloseTo(2.55);
    const levels = levelsOf(f());
    expect(levels.at({ x: 100, y: 100 })).toBeCloseTo(2.588);
    expect(levels.topAt({ x: 100, y: 100 })).toBeCloseTo(2.6);
    expect(wallFaces(f(), findAreas(f().design, 0.01)).filter((x) => x.area).every((x) => x.tops.every((t) => Math.abs(t.top - 2.588) < 1e-6))).toBe(true);
  });
  it('is each part\'s own', () => {
    const f2 = two({ ceilings: [ceiling(100, 150, 0.4, { thickness: 0.05 }), ceiling(300, 150, 0.4, { thickness: 0.02 })] });
    const [left, right] = sheets(f2);
    expect([left.level, right.level]).toEqual([expect.closeTo(2.55), expect.closeTo(2.58)]);
    // Lowered by the same, a step remains where the thicker one ends.
    expect([left.steps.length, right.steps.length]).toEqual([1, 0]);
    const list = withCeiling(f2.design.ceilings!, ceilingParts(f2), right, { thickness: 0.1 });
    expect(list.map((c) => c.thickness).sort()).toEqual([0.05, 0.1]);
  });
  it('hides a beam that is as deep as the ceiling is lowered', () => {
    const [sheet] = sheets(f());
    expect([sheet.beam, sheet.laid.regions[0].holes.length]).toEqual([0, 0]);
  });
  it('is not there where the ceiling is not lowered', () => {
    const [sheet] = sheets(floor({ ceilings: [ceiling(100, 150, 0, { thickness: 0.05, color: '#fff' })] }));
    expect([sheet.thickness, sheet.level]).toEqual([0, 3]);
  });
  it('is met on top from above', () => expect(hitCeiling(sheets(f(0.1))[0], { x: 1, y: 1, z: 5 }, { x: 0, y: 0, z: -1 })).toBeCloseTo(2.4));
});

describe('steps between levels', () => {
  it('belong to the lower part and face the higher one', () => {
    const [high, low] = sheets(two());
    expect(high.steps).toEqual([]);
    expect(low.steps).toHaveLength(1);
    expect(low.steps[0]).toMatchObject({ bottom: 2.5, top: 2.8, normal: { x: expect.closeTo(-1), y: expect.closeTo(0) } });
    expect(Math.abs(low.steps[0].a.y - low.steps[0].b.y)).toBeCloseTo(300, 0);
  });
  it('go up to the slab where the part beside it is not lowered', () => {
    const [, low] = sheets(two({ ceilings: [ceiling(300, 150, 0.5)] }));
    expect(low.steps).toMatchObject([{ bottom: 2.5, top: 3 }]);
  });
  it('are not there between equal levels, or along walls', () => {
    expect(sheets(two({ ceilings: [ceiling(100, 150, 0.5), ceiling(300, 150, 0.5)] })).flatMap((s) => s.steps)).toEqual([]);
    expect(sheets(floor({ ceilings: [ceiling(100, 150, 0.5)] })).flatMap((s) => s.steps)).toEqual([]);
  });
  it('go around a box for a duct in the corner', () => {
    const f = floor({ ceilingSeparators: [line(100, -10, 100, 80, -10, 80)], ceilings: [ceiling(50, 40, 0.4)] });
    const steps = sheets(f).flatMap((s) => s.steps);
    expect(steps).toHaveLength(2);
    expect(steps.map((s) => Math.round(Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y))).sort()).toEqual([100, 80].sort());
  });
  it('close the open side of a ceiling that no wall ends', () => {
    // Separators go around a part beside the house.
    const f = floor({ ceilingSeparators: [line(410, 0, 600, 0, 600, 300, 410, 300)], ceilings: [ceiling(500, 150, 0.3)] });
    const open = sheets(f).find((s) => s.drop)!;
    expect(open.steps).toHaveLength(3);
    expect(open.steps.every((s) => s.top === 3)).toBe(true);
  });
});

describe('beams at a ceiling', () => {
  const beam: Beam = { id: 'b', a: { x: 100, y: -10 }, b: { x: 100, y: 310 }, width: 20, depth: 0.4 };
  it('come out of one that is not lowered enough', () => {
    const [left, right] = sheets(two({ beams: [beam] }));
    expect([left.beam, right.beam]).toEqual([0.4, 0]);
    expect(left.laid.size).toBeCloseTo(6 - 0.2 * 3, 1);
    expect(sheets(two({ beams: [beam], ceilings: [ceiling(9, 9, 0.4)] }))[0].beam).toBe(0);
  });
});

it('wall faces end at the ceilings along them', () => {
  const f = two();
  const faces = wallFaces(f, findAreas(f.design, 0.01));
  const long = faces.find((x) => x.area && x.normal.y > 0.9)!;
  expect(long.tops.map((t) => +t.top.toFixed(2)).sort()).toEqual([2.5, 2.8]);
  expect(faceSize(long, f).net).toBeCloseTo(2 * 2.8 + 2 * 2.5, 1);
  expect(faces.filter((x) => !x.area).every((x) => x.tops.length === 1 && x.tops[0].top === 3)).toBe(true);
});

it('the lowest ceiling beside a door is found', () => {
  const [at] = placeOpenings([{ id: 'd', type: 'door', wall: 'o', seg: 0, pos: 210, width: 90 }], [box]);
  expect(levelOver(at, two())).toBe(2.5);
  expect(levelOver(at, floor({}))).toBe(3);
});

it('a line of sight meets a ceiling from below, and a lowered one from above', () => {
  const [left] = sheets(two());
  expect(hitCeiling(left, { x: 1, y: 1, z: 1 }, { x: 0, y: 0, z: 1 })).toBeCloseTo(1.8);
  expect(hitCeiling(left, { x: 3, y: 1, z: 1 }, { x: 0, y: 0, z: 1 })).toBeNull();
  expect(hitCeiling(left, { x: 1, y: 1, z: 5 }, { x: 0, y: 0, z: -1 })).toBeCloseTo(2.2);
  // Away from it, on either side.
  expect(hitCeiling(left, { x: 1, y: 1, z: 1 }, { x: 0, y: 0, z: -1 })).toBeNull();
  expect(hitCeiling(left, { x: 1, y: 1, z: 5 }, { x: 0, y: 0, z: 1 })).toBeNull();
  expect(hitCeiling(sheets(floor({}))[0], { x: 1, y: 1, z: 5 }, { x: 0, y: 0, z: -1 })).toBeNull();
});

describe('finishes', () => {
  const texture = { asset: 'x', width: 0.5, turn: 0 as const, corner: 'bl' as const, x: 0, y: 0 };
  const setup = { across: 1, down: 1, perBox: null, reserve: 0, turning: false };
  it('are laid as seen from below: left and right change places, and the top of the plan stays up', () => {
    const { frame } = sheets(floor({}))[0].laid;
    const at = inFrame(frame, { x: 0, y: 300 });
    expect([at.x, at.y].map((v) => +v.toFixed(2))).toEqual([4, 0]);
    const corner = inFrame(frame, { x: 400, y: 0 });
    expect([corner.x, corner.y].map((v) => +v.toFixed(2))).toEqual([0, 3]);
  });
  it('are counted for the flat part and the steps that belong to it', () => {
    const f = two();
    const [high, low] = sheets(f);
    expect(ceilingSize(high)).toBeCloseTo(6, 1);
    expect(ceilingSize(low)).toBeCloseTo(6 + 3 * 0.3, 1);
    const [line] = materialsOf([{ floor: f, ceiling: low, finish: { texture } }], { x: setup }, () => 1);
    expect(line).toMatchObject({ walls: 0, floors: 0, ceilings: expect.closeTo(6.9, 1) });
    // 4 by 6 on the flat part, those along the separator a hair smaller. The step takes 6 pieces of 30 cm high, one out of each tile.
    expect(line.count).toMatchObject({ whole: 18, cut: 12, tiles: 30 });
  });
});

describe('levels', () => {
  it('are set, changed and removed for one part', () => {
    const parts = ceilingParts(floor({ ceilingSeparators: [middle] }));
    const list = withCeiling([], parts, parts[0], { drop: 0.3 });
    expect(list).toMatchObject([{ drop: 0.3 }]);
    const again = ceilingParts(floor({ ceilingSeparators: [middle], ceilings: list }));
    const both = withCeiling(list, again, again[1], { drop: 0.1 });
    expect(ceilingParts(floor({ ceilingSeparators: [middle], ceilings: both })).map((p) => p.drop)).toEqual([0.3, 0.1]);
    const painted = withCeiling(list, again, again[0], { look: { color: '#fff' } });
    expect(painted).toMatchObject([{ id: list[0].id, drop: 0.3, color: '#fff' }]);
    // A finish on the slab itself stays.
    const [, ...none] = [0, ...withCeiling(painted, ceilingParts(floor({ ceilingSeparators: [middle], ceilings: painted })), again[0], { drop: 0, look: null })];
    expect(none).toEqual([]);
  });
  it('stay when a part is divided, and when walls move', () => {
    const shapes = (d: Partial<FloorDesign>) => ceilingShapes({ walls: [box], ...d }, 0.01);
    const list = [ceiling(300, 150, 0.3)];
    const divided = carryCeilings(list, shapes({}), shapes({ ceilingSeparators: [middle] }));
    expect(divided.map((c) => c.drop)).toEqual([0.3, 0.3]);
    expect(new Set(divided.map((c) => c.id)).size).toBe(2);
    const wide = { ...box, points: box.points.map((p) => ({ x: p.x > 0 ? p.x + 900 : p.x, y: p.y })) };
    expect(carryCeilings(list, shapes({}), ceilingShapes({ walls: [wide] }, 0.01))).toMatchObject([{ drop: 0.3 }]);
  });
});
