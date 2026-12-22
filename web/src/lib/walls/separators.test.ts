import { describe, expect, it } from 'vitest';
import type { Pt, Separator, Wall } from '../../types';
import { removePoint, removeWall, setThickness, splitWall } from './edit';
import { addPiece, carrySeparators, dragPoint, snapSeparator } from './separators';
import { editWalls } from './ties';

const pts = (...c: number[]): Pt[] => Array.from({ length: c.length / 2 }, (_, i) => ({ x: c[2 * i], y: c[2 * i + 1] }));
const wall = (id: string, ...c: number[]): Wall => ({ id, points: pts(...c), thickness: pts(...c).slice(1).map(() => 10) });
const sep = (id: string, ...c: number[]): Separator => ({ id, points: pts(...c) });
const flat = (list: Separator[]) => list.map((s) => s.points.flatMap((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]));
const top = wall('t', 0, 0, 400, 0);
const bottom = wall('b', 0, 300, 400, 300);

describe('drawing separators', () => {
  it('joins the pieces of one run', () => {
    let list = addPiece([], pts(100, 0)[0], pts(100, 100)[0], [top, bottom]);
    list = addPiece(list, pts(100, 100)[0], pts(200, 100)[0], [top, bottom]);
    expect(flat(addPiece(list, pts(200, 100)[0], pts(200, 300)[0], [top, bottom]))).toEqual([[100, 0, 100, 100, 200, 100, 200, 300]]);
  });
  it('does not go on through a wall', () => {
    const list = addPiece([sep('a', 100, 0, 100, 300)], pts(100, 300)[0], pts(100, 500)[0], [top, bottom]);
    expect(flat(list)).toEqual([[100, 0, 100, 300], [100, 300, 100, 500]]);
  });
});

describe('snapping separators', () => {
  // The walls are 10 thick; 'n' ends in the middle of the bottom wall.
  const walls = [top, bottom, wall('n', 200, 300, 200, 150)];
  const at = (x: number, y: number, from: Pt[] = [], reach = 4, separators: Separator[] = []) => {
    const { pt, landed } = snapSeparator({ x, y }, walls, separators, from, reach);
    return [Math.round(pt.x * 100) / 100, Math.round(pt.y * 100) / 100, landed];
  };
  it('takes the closest of the centerline and both faces', () => {
    expect([at(100, 1), at(100, 4), at(100, 8), at(100, -4), at(100, -8)]).toEqual([[100, 0, true], [100, 5, true], [100, 5, true], [100, -5, true], [100, -5, true]]);
    expect(at(100, 20)).toEqual([100, 20, false]);
  });
  it('takes corners: of an end, and where one wall meets another', () => {
    expect(at(194, 152)).toEqual([195, 150, true]);
    expect(at(193, 293)).toEqual([195, 295, true]);
    expect(at(207, 293)).toEqual([205, 295, true]);
    const l = [wall('l', 0, 0, 100, 0, 100, 100)];
    const corner = (x: number, y: number) => snapSeparator({ x, y }, l, [], [], 4).pt;
    expect([corner(94, 6), corner(106, -6), corner(100, 1)]).toEqual([{ x: 95, y: 5 }, { x: 105, y: -5 }, { x: 100, y: 0 }]);
  });
  it('stays level with where it comes from, on a face too', () => {
    expect(at(197, 222, [{ x: 50, y: 220 }])).toEqual([195, 220, true]);
    expect(at(120, 52, [{ x: 50, y: 50 }])).toEqual([120, 50, false]);
  });
  it('takes other points it is given', () => {
    const to = (x: number) => snapSeparator({ x, y: 4 }, walls, [], [], 4, [{ x: 60, y: 5 }]).pt;
    expect([to(58), to(50)]).toEqual([{ x: 60, y: 5 }, { x: 50, y: 5 }]);
  });
  it('takes other separators, which do not change the corners of walls', () => {
    const others = [sep('s', 200, 150, 300, 100)];
    expect(at(250, 126, [], 4, others)).toEqual([249.6, 125.2, true]);
    expect(at(194, 152, [], 4, others)).toEqual([195, 150, true]);
  });
});

describe('separators follow', () => {
  it('the face or corner that they end on', () => {
    const thick = (w: Wall, t: number): Wall => ({ ...w, thickness: w.thickness.map(() => t) });
    const s = [sep('s', 100, 5, 100, 295)];
    expect(flat(carrySeparators(s, [top, bottom], [thick(top, 4), thick(bottom, 30)]))).toEqual([[100, 2, 100, 285]]);
    const l = (x: number, y: number) => [wall('l', 0, 0, x, 0, x, y)];
    expect(flat(carrySeparators([sep('s', 95, 5, 0, 90), sep('o', 105, -5, 200, -90)], l(100, 100), l(140, 100)))).toEqual([[135, 5, 0, 90], [145, -5, 200, -90]]);
    // Where one wall meets another, whichever of the two moves.
    const n = (x: number) => wall('n', x, 300, x, 150);
    expect(flat(carrySeparators([sep('s', 195, 295, 50, 100)], [bottom, n(200)], [bottom, n(240)]))).toEqual([[235, 295, 50, 100]]);
    const lower = [wall('b', 0, 340, 400, 340), wall('n', 200, 340, 200, 150)];
    expect(flat(carrySeparators([sep('s', 195, 295, 50, 100)], [bottom, n(200)], lower))).toEqual([[195, 335, 50, 100]]);
  });
  it('a wall that moves, with only the end that is on it', () => {
    const s = [sep('s', 100, 0, 100, 300)];
    expect(flat(carrySeparators(s, [top, bottom], [top, wall('b', 0, 350, 400, 350)]))).toEqual([[100, 0, 100, 350]]);
    expect(carrySeparators(s, [top, bottom], [top, bottom])).toBe(s);
  });
  it('another separator that moved with a wall', () => {
    const s = [sep('s', 100, 0, 100, 300), sep('q', 100, 150, 400, 150)];
    const after = [wall('t', 0, 0, 400, 0), wall('b', -100, 300, 400, 300)];
    // The wall got longer at its start: places on it keep their distance from the end that stayed.
    expect(flat(carrySeparators(s, [top, bottom], after))).toEqual([[100, 0, 100, 300], [100, 150, 400, 150]]);
    expect(flat(carrySeparators(s, [top, bottom], [wall('t', 50, 0, 450, 0), wall('b', 50, 300, 450, 300)]))).toEqual([[150, 0, 150, 300], [150, 150, 400, 150]]);
  });
  it('the corner that it ends at', () => {
    const l = (x: number, y: number) => [wall('l', 0, 0, x, y, 400, 300)];
    expect(flat(carrySeparators([sep('s', 400, 0, 0, 300)], l(400, 0), l(350, -40)))).toEqual([[350, -40, 0, 300]]);
    const straight = [wall('l', 0, 0, 200, 0, 400, 0)];
    const { walls, follow } = editWalls(straight, removePoint('l', 1));
    expect(flat(carrySeparators([sep('s', 200, 0, 200, 300)], straight, walls, follow))).toEqual([[200, 0, 200, 300]]);
  });
  it('not at all when their wall is split, gets thicker or is deleted', () => {
    const walls = [wall('t', 0, 0, 200, 0, 400, 0), bottom];
    const s = [sep('s', 300, 0, 300, 300)];
    for (const edit of [splitWall('t', 1), setThickness('t', 'all', 30), removeWall('t')]) {
      const { walls: after, follow } = editWalls(walls, edit);
      expect(flat(carrySeparators(s, walls, after, follow))).toEqual([[300, 0, 300, 300]]);
    }
  });
});

describe('dragging a point of a separator', () => {
  it('takes along what ends on it', () => {
    const s = [sep('s', 100, 0, 100, 300), sep('q', 100, 150, 400, 150), sep('r', 100, 300, 0, 300)];
    expect(flat(dragPoint(s, 's', 1, { x: 200, y: 300 }))).toEqual([[100, 0, 200, 300], [147.43, 142.3, 400, 150], [200, 300, 0, 300]]);
  });
  it('keeps a closed one closed', () => {
    expect(flat(dragPoint([sep('s', 0, 0, 100, 0, 100, 100, 0, 100, 0, 0)], 's', 0, { x: -20, y: -10 }))).toEqual([[-20, -10, 100, 0, 100, 100, 0, 100, -20, -10]]);
  });
});
