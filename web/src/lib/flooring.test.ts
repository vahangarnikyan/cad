import { describe, expect, it } from 'vitest';
import type { Floor, Flooring, Look, Opening, Separator, Wall } from '../types';
import { areaAt, findAreas, type Area } from './areas';
import { carryFlooring, carryShafts, flooringOn, groundsOf, hitGround, inFrame, perimeterOf, rimOf, withFlooring } from './flooring';
import { wholePatch } from './walls/patches';
import { TILE_DEFAULTS, layFloor, materialsOf } from './tiles';

/** 1 plan unit is 1 cm, walls are 20 thick. */
const wall = (id: string, ...c: number[]): Wall => {
  const points = c.flatMap((x, i) => (i % 2 ? [] : [{ x, y: c[i + 1] }]));
  return { id, points, thickness: points.slice(1).map(() => 20) };
};
const rooms = [{ id: 'a', name: 'A', x: 100, y: 200 }, { id: 'b', name: 'B', x: 500, y: 200 }];
const floorOf = (walls: Wall[], openings: Opening[] = [], separators: Separator[] = []) => ({ id: 'f', ceiling_height: 3, scale: 0.01, design: { walls, openings, separators, rooms, elements: [], wires: [] } }) as unknown as Floor;
const areasOf = (f: Floor) => findAreas(f.design, 0.01);
const grounds = (f: Floor) => groundsOf(f, areasOf(f));
/** Inside: 6 by 3 m. */
const box = wall('o', -10, -10, 610, -10, 610, 310, -10, 310, -10, -10);
const door = (more: Partial<Opening> = {}): Opening => ({ id: 'd', type: 'door', wall: 'o', seg: 0, pos: 310, width: 100, ...more }) as Opening;
const tile = { w: 0.6, h: 0.3 };
const placed = { asset: 'x', width: 0.6, turn: 0, corner: 'bl', x: 0, y: 0 } as const;
const lay = (f: Floor, more: Partial<NonNullable<Look['texture']>> = {}, joint = 0) => layFloor(grounds(f)[0], { ...placed, ...more }, tile, joint);
const sizes = (l: { pieces: { w: number; h: number }[] }) => [...new Set(l.pieces.map((p) => `${Math.round(p.w * 100)}x${Math.round(p.h * 100)}`))].sort();
const CORNERS = ['bl', 'tl', 'tr', 'br'] as const;

describe('the floor of an area', () => {
  it('goes on to the middle of the wall in a doorway, but not under a window', () => {
    const [plain, open, window] = [[], [door()], [door({ type: 'window' })]].map((o) => grounds(floorOf([box], o))[0]);
    expect(plain.size).toBeCloseTo(18, 3);
    expect(open.size).toBeCloseTo(18 + 0.1, 3);
    expect(open.regions).toHaveLength(1);
    expect(window.size).toBeCloseTo(18, 3);
    // The pattern starts in the corner of the room, not of the doorway.
    expect(open.frame).toEqual(plain.frame);
  });
  it('meets that of the next room in the doorway', () => {
    const f = floorOf([box, wall('m', 300, -10, 300, 310)], [door({ wall: 'm', pos: 160 })]);
    const total = grounds(f).reduce((sum, g) => sum + g.size, 0);
    expect(total).toBeCloseTo(18 - 0.2 * 3 + 0.2, 3);
  });
  it('is left out where a column stands', () => {
    const [g] = grounds(floorOf([box, wall('c', 300, 140, 300, 160)]));
    expect([g.regions[0].holes.length, +g.size.toFixed(2)]).toEqual([1, 17.96]);
    expect(perimeterOf(g.area, 0.01)).toBeCloseTo(18, 3);
  });
  it('has its lower left corner where the plan has it', () => {
    const [g] = grounds(floorOf([box]));
    const at = (x: number, y: number) => { const p = inFrame(g.frame, { x, y }); return [+p.x.toFixed(3), +p.y.toFixed(3)]; };
    expect([at(0, 300), at(600, 0)]).toEqual([[0, 0], [6, 3]]);
  });
  it('is hit from above only, inside its edges', () => {
    const [g] = grounds(floorOf([box]));
    const down = { x: 0, y: 0, z: -1 };
    expect(hitGround(g, { x: 1, y: 1, z: 2 }, down)).toBeCloseTo(2);
    expect(hitGround(g, { x: 7, y: 1, z: 2 }, down)).toBeNull();
    expect(hitGround(g, { x: 1, y: 1, z: -2 }, { x: 0, y: 0, z: 1 })).toBeNull();
  });
  it('has a line along its edges', () => {
    const [r, ...more] = rimOf(grounds(floorOf([box]))[0].regions, 4);
    expect([more.length, r.holes.length]).toEqual([0, 1]);
  });
});

describe('tiles on a floor', () => {
  it('are whole where the room is a number of tiles, in every corner', () => {
    for (const corner of CORNERS) expect(lay(floorOf([box]), { corner })).toEqual({ whole: 100, pieces: [] });
    expect(lay(floorOf([box]), { turn: 90 })).toEqual({ whole: 100, pieces: [] });
  });
  it('are cut in the last row with joints', () => {
    // 9 joints of 3 mm along, and 9 across.
    const l = lay(floorOf([box]), {}, 0.003);
    expect([l.whole, l.pieces.length, sizes(l)]).toEqual([81, 19, ['57x27', '57x30', '60x27']]);
  });
  it('go on into a doorway', () => {
    const l = lay(floorOf([box], [door()]));
    // From 2.5 to 3.5 m, 10 cm deep.
    expect([l.whole, sizes(l)]).toEqual([100, ['50x10']]);
    expect(l.pieces).toHaveLength(2);
  });
  it('follow an L-shaped room', () => {
    const f = floorOf([wall('o', -10, -10, 610, -10, 610, 160, 310, 160, 310, 310, -10, 310, -10, -10)]);
    const l = lay(f);
    expect(l.whole * 0.18 + l.pieces.reduce((s, p) => s + p.w * p.h, 0)).toBeCloseTo(13.5, 2);
    expect([l.whole, sizes(l)]).toEqual([75, []]);
  });
  it('go around a column, as one piece each', () => {
    // 20 by 20 cm, within one tile.
    const l = lay(floorOf([box, wall('c', 330, 150 - 7, 330, 150 - 7 + 0.02)]));
    expect(l.whole + l.pieces.length).toBe(100);
  });
  it('lie straight in a room that is not', () => {
    const turn = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return { ...box, points: box.points.map((p) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) })) };
    };
    for (const deg of [20, -30, 75]) {
      const l = lay(floorOf([turn(deg)]), { turn: deg === 75 ? 90 : 0 });
      expect([deg, l.whole, l.pieces.length]).toEqual([deg, 100, 0]);
    }
  });
  it('take the rectangle around a slanted piece', () => {
    const l = lay(floorOf([wall('o', 0, 0, 600, 0, 600, 300, 0, 400, 0, 0)]));
    expect(l.pieces.every((p) => p.w <= 0.6 + 1e-6 && p.h <= 0.3 + 1e-6)).toBe(true);
    expect(l.whole).toBeGreaterThan(60);
  });
  it('share leftovers with walls', () => {
    const f = floorOf([box]);
    const [ground] = grounds(f);
    // 0.2 is left over on the wall as on the floor of a room of 6.2.
    const wide = floorOf([wall('o', -10, -10, 630, -10, 630, 30 + 10, -10, 40, -10, -10)]);
    const face = { key: 'w', area: null, a: { x: 0, y: 0 }, b: { x: 80, y: 0 }, normal: { x: 0, y: 1 }, segs: [], openings: [], tops: [{ from: 0, to: 80, top: 0.3 }] };
    const finish = { texture: { ...placed } };
    const setups = { x: { ...TILE_DEFAULTS, reserve: 0 } };
    const [line, ...more] = materialsOf([{ floor: { ...wide, ceiling_height: 0.3 } as Floor, patch: wholePatch(face, 0.01), finish }, { floor: wide, ground: grounds(wide)[0], finish }], setups, () => 0.5);
    expect(more).toEqual([]);
    expect(line.count).toMatchObject({ whole: 11, cut: 2, tiles: 12 });
    expect([+line.walls.toFixed(2), +line.floors.toFixed(2)]).toEqual([0.24, 1.86]);
    expect(materialsOf([{ floor: f, ground, finish: { color: '#f00' } }], {}, () => 0.5)).toMatchObject([{ walls: 0, floors: 18 }]);
  });
});

describe('shafts', () => {
  const at = (x: number) => areasOf(floorOf([box, wall('m', x, -10, x, 310)]));
  const one = areasOf(floorOf([box]));
  const marked = (areas: Area[], list: { id: string; x: number; y: number }[]) => areas.map((a) => list.some((s) => areaAt(areas, s) === a));
  const shaftIn = (a: Area) => [{ id: 's', ...a.at }];
  it('stay when a wall moves past their point', () => {
    const before = at(300);
    expect(marked(at(120), carryShafts(shaftIn(before[0]), before, at(120)))).toEqual([true, false]);
  });
  it('are both parts of a divided one', () => {
    const after = at(300);
    const carried = carryShafts(shaftIn(one[0]), one, after);
    expect(marked(after, carried)).toEqual([true, true]);
    expect(new Set(carried.map((s) => s.id)).size).toBe(2);
  });
  it('are gone when they become part of a larger room', () => {
    const before = at(200);
    expect(carryShafts(shaftIn(before[0]), before, one)).toEqual([]);
  });
});

describe('finishes of floors', () => {
  const middle = wall('m', 300, -10, 300, 310);
  const red = { color: '#f00' };
  const seen = (areas: Area[], list: Flooring[]) => Object.fromEntries([...flooringOn(areas, list)].map(([key, f]) => [areas.find((a) => a.key === key)!.name, f.color]));
  const two = areasOf(floorOf([box, middle]));
  const one = areasOf(floorOf([box]));

  it('are on one area, and are replaced and removed', () => {
    let list = withFlooring([], two, two, red);
    list = withFlooring(list, two, [two[0]], { color: '#0f0' });
    expect([list.length, seen(two, list)]).toEqual([2, { A: '#0f0', B: '#f00' }]);
    expect(seen(two, withFlooring(list, two, [two[1]], null))).toEqual({ A: '#0f0' });
  });
  it('stay with their room when a wall moves past their point', () => {
    const list = withFlooring([], two, [two[0]], red);
    const after = areasOf(floorOf([box, wall('m', 120, -10, 120, 310)]));
    expect(seen(after, carryFlooring(list, two, after))).toEqual({ A: '#f00' });
  });
  it('are on both parts of a divided room, by a wall or a separator', () => {
    const list = withFlooring([], one, one, red);
    const parts = areasOf(floorOf([box], [], [{ id: 's', points: middle.points }]));
    for (const after of [two, parts]) {
      const carried = carryFlooring(list, one, after);
      expect(seen(after, carried)).toEqual({ A: '#f00', B: '#f00' });
      expect(new Set(carried.map((f) => f.id)).size).toBe(2);
    }
  });
  it('are those of the larger one when rooms are joined', () => {
    const before = areasOf(floorOf([box, wall('m', 400, -10, 400, 310)]));
    const list = withFlooring(withFlooring([], before, [before[0]], red), before, [before[1]], { color: '#00f' });
    const carried = carryFlooring(list, before, one);
    expect(carried.map((f) => f.color)).toEqual(['#f00']);
  });
  it('come back when a room is open for a while', () => {
    const list = withFlooring([], one, one, red);
    const open = carryFlooring(list, one, []);
    expect(open).toEqual(list);
    expect(Object.values(seen(one, carryFlooring(open, [], one)))).toEqual(['#f00']);
  });
});
