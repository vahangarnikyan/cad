import { describe, expect, it } from 'vitest';
import type { Beam, Column, Finish, Floor, FloorDesign, Opening, Wall } from '../types';
import { areaShapes, findAreas } from './areas';
import { copyOutline } from './floors';
import { sizeOf, stretchesInside } from './regions';
import { facePanels } from './space/faces';
import { beamPrisms, columnPrisms, wallPrisms } from './space/walls';
import type { Prism } from './space/place';
import { columnGuides, snapColumn, structureAt } from './structure';
import { faceSize, wallFaces } from './walls/faces';
import { carryFinishes, finishesOn, withFinish } from './walls/finishes';
import { wholePatch } from './walls/patches';
import { placeOpenings } from './walls/openings';

/** 1 plan unit is 1 cm. The room inside is 4 by 3 m. */
const box: Wall = { id: 'o', points: [[-10, -10], [410, -10], [410, 310], [-10, 310], [-10, -10]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] };
const column = (x: number, y: number, more: Partial<Column> = {}): Column => ({ id: 'c', x, y, shape: 'rect', width: 40, depth: 40, rot: 0, ...more });
const beam = (x1: number, y1: number, x2: number, y2: number, more: Partial<Beam> = {}): Beam => ({ id: 'b', a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, width: 20, depth: 0.4, ...more });
const floor = (design: Partial<FloorDesign>) => ({ id: 'f', idx: 0, name: 'f', ceiling_height: 3, scale: 0.01, design: { walls: [box], openings: [], rooms: [], elements: [], wires: [], ...design } }) as unknown as Floor;
const facesOf = (f: Floor) => wallFaces(f, findAreas(f.design, 0.01));
const patchesOf = (f: Floor) => facesOf(f).map((x) => wholePatch(x, 0.01));
const inside = (f: Floor) => facesOf(f).filter((x) => x.area);
const volume = (list: Prism[]) => list.reduce((s, p) => s + sizeOf([{ outline: p.outline, holes: p.holes ?? [] }]) * (p.to - p.from), 0);
const WALLS = (4.4 * 3.4 - 4 * 3) * 3;

describe('lines through shapes', () => {
  it('are inside between the edges they cross', () => {
    const ring = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const hole = [{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 4, y: 6 }];
    expect(stretchesInside([ring, hole], { x: -5, y: 5 }, { x: 15, y: 5 })).toEqual([[5, 9], [11, 15]]);
    expect(stretchesInside([ring], { x: 2, y: 5 }, { x: 8, y: 5 })).toEqual([[0, 6]]);
    expect(stretchesInside([ring], { x: 2, y: 15 }, { x: 8, y: 15 })).toEqual([]);
  });
});

describe('columns', () => {
  it('take their place in a room', () => {
    const size = (...columns: Column[]) => areaShapes({ walls: [box], columns }, 0.01)[0].size;
    expect(size()).toBeCloseTo(12, 1);
    expect(size(column(200, 150))).toBeCloseTo(12 - 0.16, 1);
    // Half of it is in the wall.
    expect(size(column(200, 0))).toBeCloseTo(12 - 0.08, 1);
    expect(size(column(200, 150, { shape: 'round' }))).toBeCloseTo(12 - Math.PI * 0.04, 1);
  });
  it('are cut out of the walls', () => {
    const f = floor({ columns: [column(200, -10, { width: 40, depth: 20 })] });
    expect(volume(wallPrisms(f))).toBeCloseTo(WALLS - 0.4 * 0.2 * 3, 2);
    expect(volume(columnPrisms(f))).toBeCloseTo(0.4 * 0.2 * 3);
    // A thin one inside the wall leaves a hole.
    expect(volume(wallPrisms(floor({ columns: [column(200, -10, { width: 10, depth: 10 })] })))).toBeCloseTo(WALLS - 0.03, 2);
  });
  it('have sides that take finishes, and keep them when they or the walls move', () => {
    const f = floor({ columns: [column(200, 150)] });
    expect(inside(f)).toHaveLength(8);
    const side = inside(f).find((x) => x.segs[0].wall.id === 'c' && x.normal.x > 0.9)!;
    expect(faceSize(side, f)).toMatchObject({ thickness: null, height: 3 });
    const finishes = withFinish([], patchesOf(f), [wholePatch(side, 0.01)], { color: '#fff' });
    const moved = floor({ columns: [column(100, 80, { rot: 90 })] });
    const now = inside(moved).find((x) => finishesOn(patchesOf(moved), finishes).has(x.key))!;
    expect(now.normal.y).toBeCloseTo(1);
    expect(carryFinishes(finishes, [box], [{ ...box, thickness: [30, 30, 30, 30] }])).toEqual(finishes);
  });
  it('share a face with the wall where they are in line', () => {
    const f = floor({ columns: [column(200, -10, { depth: 20 })] });
    expect(inside(f)).toHaveLength(4);
  });
  it('divide a wall, and round ones have no face', () => {
    const f = floor({ columns: [column(200, 0, { shape: 'round' })] });
    expect(inside(f)).toHaveLength(5);
    expect(inside(floor({ columns: [column(200, 0)] }))).toHaveLength(8);
  });
  it('snap to the middle and the faces of a wall, and into a corner', () => {
    const size = { shape: 'rect' as const, width: 40, depth: 40, rot: 0 };
    expect(snapColumn({ x: 200, y: -7 }, size, [box], 8, true)).toMatchObject({ x: 200, y: -10 });
    expect(snapColumn({ x: 200, y: 22 }, size, [box], 8, true)).toMatchObject({ x: 200, y: 20 });
    expect(snapColumn({ x: 23, y: 17 }, size, [box], 8, true)).toMatchObject({ x: 20, y: 20 });
    expect(snapColumn({ x: 200, y: 150 }, size, [box], 8, true)).toMatchObject({ x: 200, y: 150 });
    expect(snapColumn({ x: 200, y: 22 }, size, [box], 0, true)).toMatchObject({ x: 200, y: 22 });
    const slanted: Wall = { id: 's', points: [{ x: 0, y: 0 }, { x: 300, y: 300 }], thickness: [20] };
    const on = snapColumn({ x: 151, y: 149 }, size, [slanted], 8, true);
    expect([on.x, on.y, Math.abs(on.rot)].map((v) => +v.toFixed(3))).toEqual([150, 150, 45]);
  });
});

describe('a column in line with others', () => {
  const size = { shape: 'rect' as const, width: 40, depth: 40, rot: 0 };
  const snap = (x: number, y: number, more: Parameters<typeof snapColumn>[5], reach = 8) => snapColumn({ x, y }, size, [box], reach, true, more);
  it('goes level with one and right above another, however far away', () => {
    expect(snap(205, 150, { columns: [column(200, 2000)] })).toMatchObject({ x: 200, y: 150 });
    expect(snap(205, 147, { columns: [column(200, 2000), column(-900, 150, { id: 'd' })] })).toMatchObject({ x: 200, y: 150 });
    expect(snap(220, 150, { columns: [column(200, 2000)] })).toMatchObject({ x: 220, y: 150 });
    expect(snap(205, 150, { columns: [column(200, 2000)] }, 0)).toMatchObject({ x: 205, y: 150 });
  });
  it('stays at its wall while it slides in line', () => {
    expect(snap(205, -7, { columns: [column(200, 280)] })).toMatchObject({ x: 200, y: -10 });
    // The wall comes first, also when another column is almost level.
    expect(snap(205, -7, { columns: [column(300, -6)] })).toMatchObject({ x: 205, y: -10 });
  });
  it('goes to the middle of a beam where that meets a wall', () => {
    const at = snap(205, -7, { beams: [beam(200, -10, 200, 310)] });
    expect([at.x, at.y]).toEqual([expect.closeTo(200), expect.closeTo(-10)]);
  });
  it('follows the direction of a turned column', () => {
    const at = snap(203, 198, { columns: [column(100, 100, { rot: 45 })] });
    expect(at.x - at.y).toBeCloseTo(0);
  });
  it('has a line to the nearest one in each direction', () => {
    const others = [column(200, 900), column(200, 400, { id: 'd' }), column(900, 150, { id: 'e' }), column(333, 333, { id: 'f' })];
    expect(columnGuides({ x: 200, y: 150 }, others)).toEqual([{ from: { x: 200, y: 400 }, to: { x: 200, y: 150 } }, { from: { x: 900, y: 150 }, to: { x: 200, y: 150 } }]);
    expect(columnGuides({ x: 210, y: 160 }, others)).toEqual([]);
  });
});

describe('beams', () => {
  it('end the walls under them', () => {
    const f = floor({ beams: [beam(0, -10, 400, -10)] });
    expect(volume(wallPrisms(f))).toBeCloseTo(WALLS - 4 * 0.2 * 0.4, 2);
    expect(volume(beamPrisms(f))).toBeCloseTo(4 * 0.2 * 0.4);
  });
  it('are drawn once where they cross, and not in columns', () => {
    const f = floor({ beams: [beam(0, 150, 400, 150), beam(200, 0, 200, 300, { id: 'd', depth: 0.6 })], columns: [column(50, 150)] });
    expect(volume(beamPrisms(f))).toBeCloseTo(4 * 0.2 * 0.4 - 0.2 * 0.2 * 0.4 + 3 * 0.2 * 0.6 - 0.4 * 0.2 * 0.4, 2);
  });
  it('lower the wall face behind them, whether in the wall or beside it', () => {
    for (const y of [-10, 10]) {
      const f = floor({ beams: [beam(0, y, 400, y)] });
      const face = inside(f).find((x) => x.normal.y > 0.9)!;
      expect(face.tops).toHaveLength(1);
      expect(faceSize(face, f)).toMatchObject({ height: 2.6, gross: expect.closeTo(4 * 2.6, 1) });
    }
  });
  it('do not lower the sides of a column that goes through them', () => {
    const f = floor({ beams: [beam(0, 150, 400, 150)], columns: [column(200, 150, { width: 20, depth: 20 })] });
    const sides = inside(f).filter((x) => x.segs[0].wall.id === 'c');
    expect(sides.map((s) => [Math.abs(Math.round(s.normal.x)), Math.max(...s.tops.map((t) => t.top))]).sort()).toEqual([[0, 3], [0, 3], [1, 2.6], [1, 2.6]]);
  });
  it('take a notch out of the walls they end at', () => {
    const f = floor({ beams: [beam(200, -10, 200, 310)] });
    const face = inside(f).find((x) => x.normal.y > 0.9)!;
    expect(face.tops.map((t) => +t.top.toFixed(2))).toEqual([3, 2.6, 3]);
    const { gross, net } = faceSize(face, f);
    expect(gross).toBeCloseTo(12 - 0.2 * 0.4, 1);
    expect(net).toBeCloseTo(gross);
    expect(facePanels(face, 0.01)).toHaveLength(3);
  });
  it('and columns are found over doors and windows', () => {
    const door: Opening = { id: 'd', type: 'door', wall: 'o', seg: 0, pos: 200, width: 90 };
    const [at] = placeOpenings([door], [box]);
    expect(structureAt(at, { beams: [beam(0, -10, 400, -10)], columns: [column(300, -10)] })).toEqual({ column: false, beam: 0.4 });
    expect(structureAt(at, { columns: [column(220, -10)] })).toEqual({ column: true, beam: 0 });
  });
});

it('a new floor starts with copies of columns and beams', () => {
  const { design } = floor({ columns: [column(200, 150)], beams: [beam(0, 0, 9, 9)], finishes: [{ id: 'x', wall: 'c', seg: 0, side: 1, pos: 5, color: '#fff' }] as Finish[] });
  const copy = copyOutline(design, 0.01);
  expect(copy.columns).toMatchObject([{ x: 200, width: 40 }]);
  expect(copy.beams).toMatchObject([{ depth: 0.4 }]);
  expect([copy.columns![0].id, copy.beams![0].id]).not.toEqual(['c', 'b']);
});
