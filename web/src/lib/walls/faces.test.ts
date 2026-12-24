import { describe, expect, it } from 'vitest';
import type { El, Floor, Opening, Separator, Wall } from '../../types';
import { findAreas } from '../areas';
import { facePanels, hitFace } from '../space/faces';
import { elementsOn, faceSize, wallFaces, type Face } from './faces';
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
      expect(facePanels(x, SCALE, 3).reduce((s, p) => s + (p.to - p.from) * (p.top - p.bottom), 0)).toBeCloseTo(net);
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
    const hit = (x: number, y: number, z: number, way: number) => hitFace(b, facePanels(b, SCALE, 3), SCALE, { x, y, z }, { x: way, y: 0, z: 0 });
    expect(hit(6, 1, 1, -1)).toBeCloseTo(2.9);
    expect(hit(1, 1, 1, 1)).toBeNull();
    expect(hit(6, 2, 1, -1)).toBeNull();
    expect(hit(6, 2, 2.5, -1)).toBeCloseTo(2.9);
    expect(hit(6, 1, 3.5, -1)).toBeNull();
  });
});
