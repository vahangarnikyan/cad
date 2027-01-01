import { describe, expect, it } from 'vitest';
import type { Finish, Floor, Look, Wall } from '../../types';
import { findAreas } from '../areas';
import { panelPoints, rimPanels, startsLeft, texturePoint } from '../space/coats';
import { splitWall } from './edit';
import { editWalls } from './ties';
import { wallFaces, type Face } from './faces';
import * as on from './finishes';
import { wholePatch } from './patches';

/** 1 plan unit is 1 cm, walls are 20 thick. */
const wall = (id: string, ...c: number[]): Wall => {
  const points = c.flatMap((x, i) => (i % 2 ? [] : [{ x, y: c[i + 1] }]));
  return { id, points, thickness: points.slice(1).map(() => 20) };
};
const outline = wall('o', 0, 0, 800, 0, 800, 400, 0, 400, 0, 0);
const middle = wall('m', 300, 0, 300, 400);
const rooms = [{ id: 'a', name: 'A', x: 100, y: 200 }, { id: 'b', name: 'B', x: 600, y: 200 }];
const facesOf = (...walls: Wall[]) => {
  const f = { id: 'f', ceiling_height: 3, scale: 0.01, design: { walls, openings: [], rooms, elements: [], wires: [] } } as unknown as Floor;
  return wallFaces(f, findAreas(f.design, 0.01));
};
const face = (faces: Face[], area: string | null, x: number, y: number) => faces.find((f) => (f.area?.name ?? null) === area && f.normal.x * x + f.normal.y * y > 0.99)!;
/** Faces in one piece each. */
const whole = (faces: Face[]) => faces.map((f) => wholePatch(f, 0.01));
const finishesOn = (faces: Face[], finishes: Finish[]) => on.finishesOn(whole(faces), finishes);
const withFinish = (finishes: Finish[], faces: Face[], these: Face[], look: Look | null) => on.withFinish(finishes, whole(faces), whole(these), look);
const placeOn = (face: Face) => on.placeOn(wholePatch(face, 0.01));
const { carryFinishes } = on;
const red = { color: '#f00' };
const seen = (faces: Face[], finishes: Finish[]) => [...finishesOn(faces, finishes)].map(([key, f]) => [faces.find((x) => x.key === key)!.area?.name ?? 'outside', f.color]);

describe('finishes', () => {
  it('are on one face only: not on its back, nor on the next room', () => {
    const faces = facesOf(outline, middle);
    for (const f of faces) {
      const worn = finishesOn(faces, withFinish([], faces, [f], red));
      expect([...worn.keys()]).toEqual([f.key]);
    }
  });
  it('are replaced and removed, and leave others alone', () => {
    const faces = facesOf(outline, middle);
    const [a, b] = [face(faces, 'A', 0, 1), face(faces, 'B', 0, 1)];
    let list = withFinish([], faces, [a, b], red);
    list = withFinish(list, faces, [a], { color: '#0f0' });
    expect(list).toHaveLength(2);
    expect([finishesOn(faces, list).get(a.key)!.color, finishesOn(faces, list).get(b.key)!.color]).toEqual(['#0f0', '#f00']);
    expect(withFinish(list, faces, [a, b], null)).toEqual([]);
  });
  it('follow a wall that is moved', () => {
    const faces = facesOf(outline, middle);
    const list = withFinish([], faces, [face(faces, 'A', -1, 0)], red);
    const moved = { ...middle, points: [{ x: 500, y: 0 }, { x: 500, y: 400 }] };
    const after = facesOf(outline, moved);
    expect(seen(after, carryFinishes(list, [outline, middle], [outline, moved]))).toEqual([['A', '#f00']]);
  });
  it('stay on their side when a wall is turned around or cut', () => {
    const faces = facesOf(outline, middle);
    const list = withFinish([], faces, [face(faces, 'B', 1, 0)], red);
    const back = wall('m', 300, 400, 300, 0);
    expect(seen(facesOf(outline, back), carryFinishes(list, [middle], [back], (id, idx) => ({ id, idx, flipped: true })))).toEqual([['B', '#f00']]);
    // Cut in two at a point on it; the finish is on the second half.
    const bent = { ...middle, points: [middle.points[0], { x: 300, y: 100 }, middle.points[1]], thickness: [20, 20] };
    const before = facesOf(outline, bent);
    const { walls, follow } = editWalls([outline, bent], splitWall('m', 1));
    expect(walls).toHaveLength(3);
    expect(seen(facesOf(...walls), carryFinishes(withFinish([], before, [face(before, 'B', 1, 0)], red), [outline, bent], walls, follow))).toEqual([['B', '#f00']]);
  });
  it('go with a segment that is removed', () => {
    const faces = facesOf(outline, middle);
    expect(carryFinishes(withFinish([], faces, [face(faces, 'A', -1, 0)], red), [outline, middle], [outline])).toEqual([]);
  });
  it('stay on one part when a new wall divides the face, also when that stands right on their place', () => {
    const before = facesOf(outline);
    const top = before.find((f) => f.area && f.normal.y > 0.99)!;
    const list = withFinish([], before, [top], red);
    expect(placeOn(top).pos).toBeCloseTo(400);
    for (const x of [300, 400]) expect(seen(facesOf(outline, wall('m', x, 0, x, 400)), list)).toHaveLength(1);
  });
  it('become one where two faces do: the first', () => {
    const faces = facesOf(outline, middle);
    const list = [...withFinish([], faces, [face(faces, 'A', 0, 1)], red), ...withFinish([], faces, [face(faces, 'B', 0, 1)], { color: '#00f' })];
    expect(seen(facesOf(outline), list)).toEqual([['A, B', '#f00']]);
  });
});

describe('a texture on a wall', () => {
  const t = { asset: 'x', width: 0.5, turn: 0, corner: 'bl', x: 0, y: 0 } as const;
  /** Twice as wide as high, on a wall of 4.2 by 3 m. */
  const at = (more: object, right: number, up: number) => texturePoint({ ...t, ...more }, 0.5, 4.2, 3, right, up).map((v) => +v.toFixed(6) + 0);
  it('starts with a whole picture in the chosen corner', () => {
    expect(at({}, 0, 0)).toEqual([0, 0]);
    expect(at({}, 0.5, 0.25)).toEqual([1, 1]);
    expect(at({ corner: 'tr' }, 4.2, 3)).toEqual([0, 0]);
    expect(at({ corner: 'tr' }, 3.7, 2.75)).toEqual([-1, -1]);
    expect(at({ corner: 'tl' }, 0, 3)).toEqual([0, 0]);
    expect(at({ corner: 'br' }, 4.2, 0)).toEqual([0, 0]);
  });
  it('gets larger with the size, and moves right and up', () => {
    expect(at({ width: 1 }, 1, 0.5)).toEqual([1, 1]);
    expect(at({ x: 0.1, y: 0.05 }, 0.1, 0.05)).toEqual([0, 0]);
  });
  it('turns clockwise', () => {
    // A quarter turn: the top of the picture points right, and its right side down.
    expect(at({ turn: 90 }, 0.25, 0)).toEqual([0, 1]);
    expect(at({ turn: 90 }, 0, -0.5)).toEqual([1, 0]);
    expect(at({ turn: 180 }, -0.5, -0.25)).toEqual([1, 1]);
    expect(at({ turn: 270 }, 0, 0.5)).toEqual([1, 0]);
  });
  it('is never mirrored: left is left from in front of every face', () => {
    for (const walls of [[outline, middle], [wall('o', 0, 0, 0, 400, 800, 400, 800, 0, 0, 0), wall('m', 300, 400, 300, 0)]]) {
      for (const f of facesOf(...walls)) {
        const length = Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y) / 100;
        const [start, end] = panelPoints(f, { from: 0, to: length, bottom: 0, top: 3 }, t, 0.5, length, 3);
        // To the right of somebody who looks at the wall, as the plan has y down.
        const right = { x: f.normal.y, y: -f.normal.x };
        const goesRight = (f.b.x - f.a.x) * right.x + (f.b.y - f.a.y) * right.y > 0;
        expect(startsLeft(f)).toBe(goesRight);
        expect(Math.min(start[0], end[0])).toBeCloseTo(0);
        expect(end[0] > start[0]).toBe(goesRight);
      }
    }
  });
  it('leaves room for the line around a selected face', () => {
    const area = (list: { from: number; to: number; bottom: number; top: number }[]) => list.reduce((s, p) => s + (p.to - p.from) * (p.top - p.bottom), 0);
    expect(area(rimPanels([{ from: 0, to: 4, bottom: 0, top: 3 }], 4, [{ from: 0, to: 4, top: 3 }], 0.1))).toBeCloseTo(12 - 3.8 * 2.8);
  });
});
