import { describe, expect, it } from 'vitest';
import type { Finish, Floor, FloorDesign, Opening, Wall, WallCut } from '../../types';
import { findAreas } from '../areas';
import { spacesOf } from '../patches';
import { panelSize } from '../space/faces';
import { wallFaces, type Face } from './faces';
import { carryFinishes, finishesOn, recutFinishes, withFinish } from './finishes';
import { cutThrough, divideFaces, layingOf, moveCut, rangeOf, type FacePatch } from './patches';

/** 1 plan unit is 1 cm. The room inside is 8 by 4 m, and 3 m high. */
const box: Wall = { id: 'o', points: [[-10, -10], [810, -10], [810, 410], [-10, 410], [-10, -10]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] };
const floor = (design: Partial<FloorDesign> = {}, walls = [box]) => ({ id: 'f', ceiling_height: 3, scale: 0.01, design: { walls, openings: [], rooms: [], elements: [], wires: [], ...design } }) as unknown as Floor;
const facesOf = (f: Floor) => wallFaces(f, spacesOf(f.design, findAreas(f.design, 0.01), 0.01));
/** The inner side of the wall at the top of the plan. */
const upper = (faces: Face[]) => faces.find((f) => f.area && f.normal.y > 0.99)!;
const patchesOf = (f: Floor, cuts: WallCut[] = []) => divideFaces(facesOf(f), cuts, 0.01).flatMap((x) => x.patches);
const sizes = (patches: FacePatch[]) => patches.map((p) => [+p.length.toFixed(3), +p.height.toFixed(3)]);
const on = (f: Floor, cuts: WallCut[]) => divideFaces(facesOf(f), cuts, 0.01).find((x) => x.face.key === upper(facesOf(f)).key)!;
const first = (f: Floor) => on(f, []).patches[0];
const red = { color: '#f00' };

describe('cuts of a wall', () => {
  it('divide one side of it from edge to edge, and nothing else', () => {
    const f = floor();
    const cut = cutThrough(first(f), 'along', 1.2, 0.01);
    const all = divideFaces(facesOf(f), [cut], 0.01);
    expect(all.filter((x) => x.patches.length > 1)).toHaveLength(1);
    expect(sizes(on(f, [cut]).patches)).toEqual([[8, 1.2], [8, 1.8]]);
  });
  it('end at the cuts that were there', () => {
    const f = floor();
    const level = cutThrough(first(f), 'along', 1, 0.01);
    const lower = on(f, [level]).patches[0];
    const cuts = [level, cutThrough(lower, 'up', 3, 0.01)];
    expect(sizes(on(f, cuts).patches)).toEqual([[3, 1], [5, 1], [8, 2]]);
  });
  it('leave out doors and windows', () => {
    const door: Opening = { id: 'd', type: 'door', wall: 'o', seg: 0, pos: 210, width: 100, height: 2 };
    const f = floor({ openings: [door] });
    const { patches } = on(f, [cutThrough(first(f), 'along', 1, 0.01)]);
    expect(patches.map((p) => +p.panels.reduce((sum, x) => sum + panelSize(x), 0).toFixed(3))).toEqual([7, 15]);
  });
  it('are moved up to their neighbours, and those that end at them follow', () => {
    const f = floor();
    const level = cutThrough(first(f), 'along', 1, 0.01);
    const upright = cutThrough(on(f, [level]).patches[0], 'up', 3, 0.01);
    const top = cutThrough(on(f, [level, upright]).patches[2], 'along', 2, 0.01);
    const cuts = [level, upright, top];
    const { lines } = on(f, cuts);
    expect(rangeOf(lines[0], lines)).toEqual([expect.closeTo(0.01), expect.closeTo(1.99)]);
    expect(sizes(on(f, moveCut(cuts, lines, level.id, 0.4, 0.01)).patches)).toEqual([[3, 0.4], [5, 0.4], [8, 1.6], [8, 1]]);
    expect(sizes(on(f, moveCut(cuts, lines, level.id, 2.5, 0.01)).patches)).toEqual([[3, 1.99], [5, 1.99], [8, 0.01], [8, 1]]);
  });
  it('stay in their place when the wall gets longer', () => {
    // Two meters from the right end, which moves away.
    const cuts = [cutThrough(first(floor()), 'up', 2, 0.01)];
    const wide = { ...box, points: box.points.map((p) => ({ x: p.x > 0 ? p.x + 200 : p.x, y: p.y })) };
    expect(sizes(on(floor({}, [wide]), carryFinishes(cuts, [box], [wide])).patches)).toEqual([[4, 3], [6, 3]]);
  });
});

describe('finishes of pieces', () => {
  const f = floor();
  const cut = cutThrough(first(f), 'along', 1, 0.01);
  it('are on one piece only', () => {
    const patches = patchesOf(f, [cut]);
    for (const p of patches) expect([...finishesOn(patches, withFinish([], patches, [p], red)).keys()]).toEqual([p.key]);
  });
  it('stay on both halves of a piece that is cut, and that of the larger one when the cut is removed', () => {
    const [before, after] = [patchesOf(f), patchesOf(f, [cut])];
    const painted = withFinish([], before, [before.find((p) => p.key === first(f).key)!], red);
    const both = recutFinishes(painted, before, after);
    expect([...finishesOn(after, both).values()].map((x) => x.color)).toEqual(['#f00', '#f00']);
    const lower = after.find((p) => p.divided && p.rect.bottom === 0)!;
    const other = withFinish(both, after, [lower], { color: '#0f0' });
    expect([...finishesOn(before, recutFinishes(other, after, before)).values()].map((x) => x.color)).toEqual(['#f00']);
  });
  it('start in the corner of the piece, or of the whole wall', () => {
    const upperPiece = on(f, [cut]).patches[1];
    expect(layingOf(upperPiece, false, 0.01)).toMatchObject({ bottom: 1, height: 2, panels: [{ bottom: 0, top: 2 }] });
    expect(layingOf(upperPiece, true, 0.01)).toMatchObject({ bottom: 0, height: 3, panels: [{ bottom: 1, top: 3 }] });
  });
  it('from before there were cuts are on the whole face', () => {
    const list: Finish[] = [{ id: 'x', wall: 'o', seg: 0, side: 1, pos: 400, ...red }];
    expect([...finishesOn(patchesOf(f), list).keys()]).toEqual([upper(facesOf(f)).key]);
  });
});
