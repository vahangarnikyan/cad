import { describe, expect, it } from 'vitest';
import type { El, Floor, Opening, Separator, Wall } from '../../types';
import { findAreas } from '../areas';
import { perimeterOf } from '../flooring';
import { facePanels, hitFace } from '../space/faces';
import { elementsOn, faceSize, plinthOf, wallFaces, type Face } from './faces';
import { wallSegments } from './model';

/** 1 plan unit is 1 cm, walls are 20 thick. */
const SCALE = 0.01;
const wall = (id: string, ...c: number[]): Wall => {
  const points = c.flatMap((x, i) => (i % 2 ? [] : [{ x, y: c[i + 1] }]));
  return { id, points, thickness: points.slice(1).map(() => 20) };
};
const floor = (walls: Wall[], more: Partial<Floor['design']> = {}) =>
  ({ id: 'f', idx: 0, name: 'f', ceiling_height: 3, scale: SCALE, design: { walls, openings: [], rooms: [], elements: [], wires: [], ...more } }) as unknown as Floor;
const facesOf = (f: Floor) => wallFaces(f, findAreas(f.design, SCALE));
/** As [area, length], from the longest. */
const list = (faces: Face[], f: Floor) => faces.map((x) => [x.area?.name ?? 'outside', +faceSize(x, f).length.toFixed(2)] as const).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
const towards = (faces: Face[], x: number, y: number) => faces.filter((f) => f.normal.x * x + f.normal.y * y > 0.99);
const outline = wall('o', 0, 0, 800, 0, 800, 400, 0, 400, 0, 0);
/** Two rooms, A left and B right of a wall at x = 300. */
const rooms = [{ id: 'a', name: 'A', x: 100, y: 200 }, { id: 'b', name: 'B', x: 600, y: 200 }];
const two = (more: Partial<Floor['design']> = {}) => floor([outline, wall('m', 300, 0, 300, 400)], { rooms, ...more });
const door = (more: Partial<Opening> = {}): Opening => ({ id: 'd', type: 'door', wall: 'm', seg: 0, pos: 200, width: 100, height: 2, ...more });

describe('wall faces', () => {
  it('give a long wall one face per room, and one outside', () => {
    const f = two();
    const faces = facesOf(f);
    // The wall at the top: its inside points down.
    expect(list(towards(faces, 0, 1).filter((x) => x.a.y < 100), f)).toEqual([['B', 4.8], ['A', 2.8]]);
    expect(list(towards(faces, 0, -1).filter((x) => x.a.y < 100), f)).toEqual([['outside', 8.2]]);
    expect(faces).toHaveLength(12);
  });
  it('give a wall between two rooms one in each', () => {
    const f = two();
    const sides = facesOf(f).filter((x) => x.segs[0].wall.id === 'm');
    expect(list(sides, f)).toEqual([['A', 3.8], ['B', 3.8]]);
    expect(sides.find((x) => x.area?.name === 'A')!.normal.x).toBeCloseTo(-1);
    expect(sides.find((x) => x.area?.name === 'B')!.normal.x).toBeCloseTo(1);
  });
  it('are the same whichever way the walls were drawn, each with a key of its own', () => {
    const f = floor([wall('o', 0, 0, 0, 400, 800, 400, 800, 0, 0, 0), wall('m', 300, 400, 300, 0)], { rooms });
    expect(list(facesOf(f), f)).toEqual(list(facesOf(two()), two()));
    expect(new Set(facesOf(f).map((x) => x.key)).size).toBe(12);
  });
  it('go on where a wall only has a point, or is made of several', () => {
    const f = floor([wall('o', 0, 0, 350, 0, 800, 0, 800, 400, 0, 400, 0, 0)]);
    expect(towards(facesOf(f), 0, 1).filter((x) => x.a.y < 100)).toHaveLength(1);
    const apart = floor([wall('p', 0, 0, 350, 0), wall('q', 350, 0, 800, 0), wall('r', 800, 0, 800, 400, 0, 400, 0, 0)]);
    const [top] = towards(facesOf(apart), 0, 1).filter((x) => x.a.y < 100);
    expect(top.segs.map((s) => s.wall.id)).toEqual(['q', 'p']);
  });
  it('end at a separator between two areas, but not at one that divides nothing', () => {
    const separator = (...c: number[]): Separator => ({ id: 's', points: wall('', ...c).points });
    const top = (s: Separator) => {
      const f = floor([outline], { rooms, separators: [s] });
      return list(towards(facesOf(f), 0, 1).filter((x) => x.a.y < 100), f);
    };
    expect(top(separator(300, 10, 300, 390))).toEqual([['B', 4.9], ['A', 2.9]]);
    expect(top(separator(300, 10, 300, 200))).toEqual([['A, B', 7.8]]);
  });
  it('stop at an opening in the wall that a separator closes in line with its face', () => {
    // The wall between the rooms leaves 100 open, from 150 to 250; the separator runs along its right side.
    const s: Separator = { id: 's', points: [{ x: 310, y: 150 }, { x: 310, y: 250 }] };
    const f = floor([outline, wall('m', 300, 0, 300, 150), wall('n', 300, 250, 300, 400)], { rooms, separators: [s] });
    const right = facesOf(f).filter((x) => x.area?.name === 'B' && x.normal.x > 0.99 && x.a.x > 200);
    expect(list(right, f)).toEqual([['B', 1.4], ['B', 1.4]]);
  });
  it('are there for walls that enclose nothing', () => {
    const f = floor([wall('w', 0, 0, 400, 0)]);
    expect(list(facesOf(f), f)).toEqual([['outside', 4], ['outside', 4]]);
  });
  it('leave doors and windows out of the net surface, on both sides', () => {
    const f = two({ openings: [door()] });
    const sides = facesOf(f).filter((x) => x.segs[0].wall.id === 'm');
    for (const x of sides) {
      const { gross, net } = faceSize(x, f);
      expect(gross).toBeCloseTo(3.8 * 3);
      expect(net).toBeCloseTo(3.8 * 3 - 2);
      expect(facePanels(x, SCALE).reduce((s, p) => s + (p.to - p.from) * (p.top - p.bottom), 0)).toBeCloseTo(net);
    }
    expect(facesOf(f).filter((x) => x.openings.length)).toHaveLength(2);
  });
  it('have only what is mounted on their side', () => {
    const el = (id: string, x: number, y: number, rot: number): El => ({ id, kind: 'socket', x, y, rot });
    const f = two({ elements: [el('b2', 310, 300, 0), el('b1', 310, 100, 0), el('a1', 290, 100, 180), el('top', 100, 10, 90)] });
    const on = (x: Face) => elementsOn(x, f.design.elements, wallSegments(f.design.walls)).map((e) => e.id).sort();
    const faces = facesOf(f);
    const side = (name: string) => faces.find((x) => x.segs[0].wall.id === 'm' && x.area?.name === name)!;
    expect(on(side('A'))).toEqual(['a1']);
    expect(on(side('B'))).toEqual(['b1', 'b2']);
    expect(faces.flatMap(on)).toHaveLength(4);
  });
  it('are hit from the front only, and not through a door', () => {
    const f = two({ openings: [door()] });
    const b = facesOf(f).find((x) => x.segs[0].wall.id === 'm' && x.area?.name === 'B')!;
    const hit = (x: number, y: number, z: number, way: number) => hitFace(b, facePanels(b, SCALE), SCALE, { x, y, z }, { x: way, y: 0, z: 0 });
    expect(hit(6, 1, 1, -1)).toBeCloseTo(2.9);
    expect(hit(1, 1, 1, 1)).toBeNull();
    expect(hit(6, 2, 1, -1)).toBeNull();
    expect(hit(6, 2, 2.5, -1)).toBeCloseTo(2.9);
    expect(hit(6, 1, 3.5, -1)).toBeNull();
  });
});

describe('plinth', () => {
  /** By the name of the area. */
  const plinths = (f: Floor) => Object.fromEntries(findAreas(f.design, SCALE).map((a) => [a.name, +plinthOf(a, f).toFixed(2)]));
  // A is 2.8 by 3.8 m inside, B 4.8 by 3.8 m.
  it('goes all the way round a room without openings', () => {
    expect(plinths(two())).toEqual({ A: 13.2, B: 17.2 });
  });
  it('leaves out a door on both sides of its wall, and one to the outside in its room only', () => {
    expect(plinths(two({ openings: [door()] }))).toEqual({ A: 12.2, B: 16.2 });
    expect(plinths(two({ openings: [door({ wall: 'o', pos: 100 })] }))).toEqual({ A: 12.2, B: 17.2 });
  });
  it('leaves out windows and roller doors only where they reach the floor', () => {
    expect(plinths(two({ openings: [door({ type: 'window' })] }))).toEqual({ A: 13.2, B: 17.2 });
    expect(plinths(two({ openings: [door({ type: 'window', sill: 0 })] }))).toEqual({ A: 12.2, B: 16.2 });
    expect(plinths(two({ openings: [door({ type: 'roller' })] }))).toEqual({ A: 12.2, B: 16.2 });
  });
  // With only a separator between them, A is 2.9 m wide and B 4.9 m.
  it('does not go along a separator', () => {
    const s: Separator = { id: 's', points: [{ x: 300, y: 10 }, { x: 300, y: 390 }] };
    expect(plinths(floor([outline], { rooms, separators: [s] }))).toEqual({ A: 9.6, B: 13.6 });
  });
  it('goes around the ends of walls at a passage', () => {
    // 1 m is open. The separator is in the middle of the wall, so half of each end is in each room.
    const s: Separator = { id: 's', points: [{ x: 300, y: 150 }, { x: 300, y: 250 }] };
    const f = floor([outline, wall('m', 300, 0, 300, 150), wall('n', 300, 250, 300, 400)], { rooms, separators: [s] });
    expect(plinths(f)).toEqual({ A: 12.4, B: 16.4 });
  });
  it('goes around columns in a wall, but not around those that stand free', () => {
    for (const shape of ['round', 'rect'] as const) {
      const column = (x: number, y: number) => ({ id: 'c', shape, x, y, rot: 0, width: 40, depth: 40 });
      const f = floor([outline], { columns: [column(400, 10)] });
      const [area] = findAreas(f.design, SCALE);
      expect(perimeterOf(area, SCALE)).toBeGreaterThan(23.3);
      expect(plinthOf(area, f)).toBeCloseTo(perimeterOf(area, SCALE), 2);
      const free = floor([outline], { columns: [column(400, 200)] });
      expect(plinthOf(findAreas(free.design, SCALE)[0], free)).toBeCloseTo(23.2, 2);
    }
  });
});
