import { describe, expect, it } from 'vitest';
import type { DoorType, Floor, Opening, Pt } from '../../types';
import { footprint } from '../areas';
import { openingSpots } from './openings';
import { BODY, beforeDoor, doorsNear, freeNear, headingOf, isFree, walkBy, walkWorld, widestView } from './walk';
import { columnPrisms, doorParts, wallPrisms } from './walls';

const type = (more: Partial<DoorType>): DoorType => ({ id: 't', name: 't', width: 2, height: 2.1, opens: 'hinged', style: 'flat', glass: 'clear', material: 'painted', inside: '#fff', outside: '#fff', frameInside: '#fff', frameOutside: '#fff', frame: 0.05, handle: 'none', ...more });
/** Two rooms of 4 by 4 meters side by side, with a wall of 10 cm between them at x = 4. */
function house(openings: Partial<Opening>[], types: DoorType[] = [], upstairs = false, more = {}) {
  const floor = { id: 'f', idx: 0, name: 'f', ceiling_height: 2.7, scale: 0.01, design: { walls: [
    { id: 'o', points: [[0, 0], [800, 0], [800, 400], [0, 400], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] },
    { id: 'i', points: [{ x: 400, y: 0 }, { x: 400, y: 400 }], thickness: [10] },
  ], openings: openings.map((o, i) => ({ id: `d${i}`, type: 'door', wall: 'i', seg: 0, pos: 200, width: 90, ...o })), rooms: [], elements: [], wires: [], ...more } } as unknown as Floor;
  const bounds = upstairs ? footprint({ walls: floor.design.walls }).map((r) => r.map((p) => ({ x: p.x * 0.01, y: p.y * 0.01 }))) : null;
  return walkWorld([...wallPrisms(floor), ...columnPrisms(floor)], openingSpots(floor), doorParts(floor, types), bounds);
}
const to = (world: ReturnType<typeof house>, x: number, y: number, X: number, Y: number) => {
  const p = walkBy(world, { x, y }, { x: X - x, y: Y - y });
  return [+p.x.toFixed(2), +p.y.toFixed(2)];
};

describe('walking', () => {
  it('stops at a wall, however fast, and goes along it when it is met at an angle', () => {
    expect(to(house([]), 2, 1, 60, 1)).toEqual([+(3.95 - BODY).toFixed(2), 1]);
    const [x, y] = to(house([]), 2, 1, 5, 3);
    expect(x).toBeCloseTo(3.95 - BODY, 1);
    expect(y).toBeGreaterThan(2.8);
  });
  it('stays in a corner', () => {
    const p = walkBy(house([]), { x: 2, y: 2 }, { x: -9, y: -9 });
    expect(p.x).toBeCloseTo(0.1 + BODY, 1);
    expect(p.y).toBeCloseTo(0.1 + BODY, 1);
    expect(isFree(house([]), p)).toBe(true);
  });
  it('goes through doors and roller doors, not through windows, whatever their sill', () => {
    expect(to(house([{}]), 2, 2, 6, 2)).toEqual([6, 2]);
    expect(to(house([{ type: 'roller', width: 200 }]), 2, 2, 6, 2)).toEqual([6, 2]);
    for (const sill of [0, 0.9]) expect(to(house([{ type: 'window', sill }]), 2, 2, 6, 2)[0]).toBeLessThan(4);
  });
  it('goes through a narrow door that is not met in the middle', () => {
    expect(to(house([{ width: 60 }]), 2, 2.1, 6, 2.1)[0]).toBeGreaterThan(5.8);
  });
  it('does not go through the fixed panel beside a door, on whichever side that is', () => {
    const types = [type({ handleSide: 0.8 })];
    const at = (o: Partial<Opening>, y: number) => to(house([{ doorType: 't', width: 200, height: 2.1, ...o }], types), 2, y, 6, y)[0];
    const [a, b] = [at({}, 1.45), at({}, 2.6)];
    expect([a, b].filter((x) => x > 5.5)).toHaveLength(1);
    // Hinged at the other end, it is the other way round.
    expect(at({ flipHinge: true }, 1.45) > 5.5).toBe(b > 5.5);
    // Opening to the other side, it is still hinged at the same end.
    expect(at({ flipSide: true }, 1.45) > 5.5).toBe(a > 5.5);
    expect(at({ flipSide: true, flipHinge: true }, 1.45) > 5.5).toBe(b > 5.5);
  });
  it('goes around columns', () => {
    const world = house([], [], false, { columns: [{ id: 'c', x: 200, y: 200, shape: 'rect', width: 40, depth: 40, rot: 0 }] });
    expect(to(world, 1, 2, 3, 2)[0]).toBeCloseTo(1.8 - BODY, 2);
    expect(isFree(world, { x: 2, y: 2 })).toBe(false);
    expect(freeNear(world, { x: 2, y: 2 }, 1)).not.toBeNull();
  });
  it('leaves the house on the ground, but not from higher up', () => {
    const out = { wall: 'o', seg: 0, pos: 200 };
    expect(to(house([out]), 2, 2, 2, -3)).toEqual([2, -3]);
    expect(to(house([out], [], true), 2, 2, 2, -3)[1]).toBeGreaterThan(-0.1);
  });
});
describe('starting', () => {
  it('rather looks at a window than at a bare wall', () => {
    expect(widestView(house([{ type: 'window', wall: 'o', seg: 2, pos: 600, width: 150 }]), { x: 2, y: 2 })).toBeCloseTo(Math.PI);
    expect(widestView(house([{ type: 'window', wall: 'o', seg: 0, pos: 200, width: 150 }]), { x: 2, y: 2 })).toBeCloseTo(0);
  });
  it('looks where there is most to see', () => {
    // To the right, and not through the door that is closed.
    expect(widestView(house([{ wall: 'o', seg: 0, pos: 100 }]), { x: 1, y: 3.5 })).not.toBeCloseTo(0);
    expect(widestView(house([], [], false, { walls: [{ id: 'o', points: [[0, 0], [900, 0], [900, 200], [0, 200], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }] }), { x: 1, y: 1 })).toBeCloseTo(Math.PI / 2);
  });
  it('is in front of a door, facing it, while that is closed', () => {
    const world = house([{}]);
    const start = beforeDoor(world, 'd0', [{ x: 1, y: 0 }, { x: -1, y: 0 }])!;
    expect(start.at.x).toBeCloseTo(6.2);
    expect(start.heading).toBeCloseTo(-Math.PI / 2);
    expect(doorsNear(world, start.at, new Set()).size).toBe(0);
  });
  it('is on the other side when there is no room', () => {
    const world = house([{}], [], false, { columns: [{ id: 'c', x: 500, y: 200, shape: 'rect', width: 150, depth: 150, rot: 0 }] });
    expect(beforeDoor(world, 'd0', [{ x: 1, y: 0 }, { x: -1, y: 0 }])!.at.x).toBeLessThan(4);
  });
  it('knows headings', () => {
    const o: Pt = { x: 0, y: 0 };
    expect(headingOf(o, { x: 0, y: -1 })).toBeCloseTo(0);
    expect(headingOf(o, { x: 1, y: 0 })).toBeCloseTo(Math.PI / 2);
  });
});
it('opens doors close by, and closes them a little farther away', () => {
  const world = house([{}]);
  const at = (x: number, open: string[] = []) => [...doorsNear(world, { x, y: 2 }, new Set(open))];
  expect([at(2.9), at(2.5), at(2.5, ['d0']), at(2.2, ['d0'])]).toEqual([['d0'], [], ['d0'], []]);
});
