import { describe, expect, it } from 'vitest';
import type { Finish, Floor, FloorDesign, Opening, Pt, Separator, Wall, WallCut } from '../../types';
import { findAreas } from '../areas';
import { laidFor } from '../flooring';
import { spacesOf } from '../patches';
import { wallFaces, type Face } from './faces';
import { finishesOn, recutFinishes, withFinish } from './finishes';
import { carryWallCuts, divideFaces, hitPatch, linesOn, snapOnFace, tieLines, type FacePatch } from './patches';

/** 1 plan unit is 1 cm. The room inside is 8 by 4 m, and 3 m high. */
const box: Wall = { id: 'o', points: [[-10, -10], [810, -10], [810, 410], [-10, 410], [-10, -10]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] };
const wide = { ...box, points: box.points.map((p) => ({ x: p.x > 0 ? p.x + 200 : p.x, y: p.y })) };
const floor = (design: Partial<FloorDesign> = {}, walls = [box], height = 3) => ({ id: 'f', ceiling_height: height, scale: 0.01, design: { walls, openings: [], rooms: [], elements: [], wires: [], ...design } }) as unknown as Floor;
const facesOf = (f: Floor) => wallFaces(f, spacesOf(f.design, findAreas(f.design, 0.01), 0.01));
/** The inner side of the wall at the top of the plan. */
const upper = (f: Floor) => facesOf(f).find((x) => x.area && x.normal.y > 0.99)!;
const line = (id: string, ...points: [number, number][]): Separator => ({ id, points: points.map(([x, y]) => ({ x, y })) });
const tied = (f: Floor, ...lines: Separator[]) => tieLines(upper(f), lines, 0.01);
const on = (f: Floor, cuts: WallCut[]) => divideFaces(facesOf(f), cuts, 0.01).find((x) => x.face.key === upper(f).key)!;
const sizes = (patches: FacePatch[]) => patches.map((p) => +p.size.toFixed(2)).sort((a, b) => a - b);
const flat = (points: Pt[]) => points.map((p) => [+p.x.toFixed(1), +p.y.toFixed(1)]);
const opening = (o: Partial<Opening>): Opening => ({ id: 'd', type: 'door', wall: 'o', seg: 0, pos: 210, width: 100, height: 2, ...o });
const red = { color: '#f00' };

describe('cuts of a wall', () => {
  it('divide one side of it, and nothing else', () => {
    const f = floor();
    const all = divideFaces(facesOf(f), tied(f, line('a', [0, 120], [800, 120])), 0.01);
    expect(all.filter((x) => x.patches.length > 1)).toHaveLength(1);
    expect(sizes(on(f, tied(f, line('a', [0, 120], [800, 120]))).patches)).toEqual([9.6, 14.4]);
  });
  it('can be slanted and have bends', () => {
    const f = floor();
    expect(sizes(on(f, tied(f, line('a', [0, 0], [800, 300]))).patches)).toEqual([12, 12]);
    expect(sizes(on(f, tied(f, line('a', [0, 100], [200, 100], [200, 0]))).patches)).toEqual([2, 22]);
    expect(sizes(on(f, tied(f, line('a', [200, 100], [400, 100], [400, 200], [200, 200], [200, 100]))).patches)).toEqual([2, 22]);
  });
  it('divide nothing when they end halfway', () => {
    const f = floor();
    const { patches, lines } = on(f, tied(f, line('a', [0, 100], [300, 100])));
    expect([patches.length, patches[0].divided, lines.length]).toEqual([1, false, 1]);
  });
  it('go on behind doors, and end at them', () => {
    const f = floor({ openings: [opening({})] });
    expect(sizes(on(f, tied(f, line('a', [0, 100], [800, 100]))).patches)).toEqual([7, 15]);
    // From the corner to the door, and from its other side to the other corner.
    const [{ from, to }] = upper(f).openings;
    expect(sizes(on(f, tied(f, line('a', [0, 100], [from, 100]))).patches)).toEqual([+(from / 100).toFixed(2), +(22 - from / 100).toFixed(2)]);
    expect(on(f, tied(f, line('a', [0, 100], [from, 100]), line('b', [to, 100], [800, 100]))).patches).toHaveLength(3);
  });
  it('leave out what is under an arch', () => {
    const f = floor({ openings: [opening({ type: 'window', sill: 1, height: 1, arch: 0.5 } as Partial<Opening>)] });
    const whole = on(f, []).patches[0].size;
    const { patches } = on(f, tied(f, line('a', [0, 20], [800, 290])));
    expect(patches).toHaveLength(2);
    expect(patches[0].size + patches[1].size).toBeCloseTo(whole, 2);
  });
  it('are where they were when nothing changed', () => {
    const f = floor({ openings: [opening({})] });
    const lines = [line('a', [0, 100], [350, 230], [800, 300]), line('b', [500, 0], [500, 253.3])];
    expect(linesOn(facesOf(f), tied(f, ...lines), 0.01).get(facesOf(f).find((x) => x.key === upper(f).key)!) ?? [...linesOn(facesOf(f), tied(f, ...lines), 0.01).values()][0]).toHaveLength(2);
    expect(on(f, tied(f, ...lines)).lines.map((l) => flat(l.points))).toEqual(lines.map((l) => flat(l.points)));
  });
});

describe('cuts when the building changes', () => {
  it('reach the ends of a wall that gets longer, and stay upright', () => {
    const f = floor();
    const cuts = carryWallCuts(tied(f, line('a', [0, 100], [800, 100]), line('b', [300, 0], [300, 100])), [box], [wide]);
    const g = floor({}, [wide]);
    expect(sizes(on(g, cuts).patches).reduce((a, b) => a + b)).toBeCloseTo(30);
    const [a, b] = on(g, cuts).lines;
    expect([a.points[0].x, a.points[1].x].sort((x, y) => x - y)).toEqual([0, expect.closeTo(1000)]);
    expect(b.points[0].x).toBeCloseTo(b.points[1].x);
    expect(on(g, cuts).patches).toHaveLength(3);
  });
  it('reach the ceiling when that gets higher', () => {
    const cuts = tied(floor(), line('a', [300, 0], [300, 300]));
    expect(sizes(on(floor({}, [box], 4), cuts).patches).reduce((a, b) => a + b)).toBeCloseTo(32);
    expect(on(floor({}, [box], 4), cuts).patches).toHaveLength(2);
  });
  it('go along with a door that they end at', () => {
    const f = floor({ openings: [opening({})] });
    const { from, to } = upper(f).openings[0];
    const cuts = tied(f, line('a', [0, 100], [from, 100]), line('b', [to, 100], [800, 100]));
    const moved = floor({ openings: [opening({ pos: 400 })] });
    expect(on(moved, cuts).patches).toHaveLength(3);
  });
  it('end at a slanted one that they ended at before', () => {
    const f = floor();
    const cuts = carryWallCuts(tied(f, line('a', [0, 0], [800, 300]), line('b', [400, 150], [400, 300])), [box], [wide]);
    expect(on(floor({}, [wide]), cuts).patches).toHaveLength(3);
  });
  it('go away with the wall', () => {
    const f = floor();
    expect(carryWallCuts(tied(f, line('a', [0, 100], [800, 100])), [box], [])).toEqual([]);
  });
});

describe('drawing on a wall', () => {
  const f = floor({ openings: [opening({})] });
  const snap = (p: [number, number], from: [number, number][] = [], reach = 10) => snapOnFace(upper(f), [], { x: p[0], y: p[1] }, from.map(([x, y]) => ({ x, y })), reach, 0.01);
  it('snaps to edges and doors, and is level with the point before', () => {
    expect(snap([4, 120])).toEqual({ pt: { x: 0, y: 120 }, landed: true });
    const { from } = upper(f).openings[0];
    expect(snap([from - 4, 120])).toEqual({ pt: { x: expect.closeTo(from), y: expect.closeTo(120) }, landed: true });
    expect(snap([600, 124], [[500, 120]])).toEqual({ pt: { x: 600, y: 120 }, landed: false });
  });
  it('never leaves the face', () => {
    expect(snap([900, 120], [], 0)).toEqual({ pt: { x: 800, y: 120 }, landed: true });
    expect(snap([600, 124], [[500, 120]], 0)).toEqual({ pt: { x: 600, y: 124 }, landed: false });
  });
});

describe('finishes of pieces', () => {
  const f = floor();
  const cuts = tied(f, line('a', [0, 50], [800, 150]));
  const patchesOf = (list: WallCut[] = []) => divideFaces(facesOf(f), list, 0.01).flatMap((x) => x.patches);
  const key = upper(f).key;
  it('are on one piece only', () => {
    const patches = patchesOf(cuts);
    for (const p of patches) expect([...finishesOn(patches, withFinish([], patches, [p], red)).keys()]).toEqual([p.key]);
  });
  it('stay on both halves of a piece that is cut, and that of the larger one when the cut is removed', () => {
    const [before, after] = [patchesOf(), patchesOf(cuts)];
    const painted = withFinish([], before, [before.find((p) => p.key === key)!], red);
    const both = recutFinishes(painted, before, after);
    expect([...finishesOn(after, both).values()].map((x) => x.color)).toEqual(['#f00', '#f00']);
    const lower = after.filter((p) => p.divided).sort((a, b) => a.size - b.size)[0];
    const other = withFinish(both, after, [lower], { color: '#0f0' });
    expect([...finishesOn(before, recutFinishes(other, after, before)).values()].map((x) => x.color)).toEqual(['#f00']);
  });
  it('start in the corner of the piece, or of the whole wall', () => {
    const upperPiece = on(f, tied(f, line('a', [0, 100], [800, 100]))).patches.find((p) => p.size > 10)!;
    const texture = { asset: 't', width: 1, turn: 0 as const, corner: 'bl' as const, x: 0, y: 0 };
    expect(laidFor(upperPiece, { texture }).frame).toMatchObject({ height: 2, from: { y: 1 } });
    expect(laidFor(upperPiece, { texture: { ...texture, whole: true } }).frame).toMatchObject({ height: 3, from: { y: 0 } });
  });
  it('from before there were cuts are on the whole face', () => {
    const list: Finish[] = [{ id: 'x', wall: 'o', seg: 0, side: 1, pos: 400, ...red }];
    expect([...finishesOn(patchesOf(), list).keys()]).toEqual([key]);
  });
  it('are found where one looks at them', () => {
    const list = on(f, cuts).patches;
    const at = (x: number, z: number) => list.findIndex((p) => hitPatch(p, 0.01, { x, y: 2, z }, { x: 0, y: -1, z: 0 }) !== null);
    expect(new Set([at(4, 0.2), at(4, 2)])).toEqual(new Set([0, 1]));
    expect(hitPatch(list[0], 0.01, { x: 4, y: 2, z: 1 }, { x: 0, y: 1, z: 0 })).toBeNull();
  });
});
