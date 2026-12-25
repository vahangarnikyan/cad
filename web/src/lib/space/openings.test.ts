import { describe, expect, it } from 'vitest';
import type { DoorOpens, Floor, Opening, Pt } from '../../types';
import { doorShape, newDoor } from '../doors';
import { leafMoves, leafPose, posed } from './leaves';
import { gapsBeside, hitOpening, hitWall, movedOpening, newOpeningAt, onWall, openingSpots, resizedOpening, type OnWall } from './openings';

/** A room of 6 by 4 meters with walls of 20 cm; wall 0 is at y = 0, with the room where y is more. */
const floor = (...openings: Opening[]): Floor =>
  ({ id: 'f', idx: 0, name: 'f', ceiling_height: 2.7, scale: 0.01, design: { walls: [{ id: 'w', points: [[0, 0], [600, 0], [600, 400], [0, 400], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }], openings, rooms: [], elements: [], wires: [] } }) as unknown as Floor;
const opening = (type: Opening['type'], pos: number, more: Partial<Opening> = {}): Opening => ({ id: 'o', type, wall: 'w', seg: 0, pos, width: 100, ...more });
const win = opening('window', 300, { height: 1.2, sill: 0.9 });
const inside = { x: 3, y: 3, z: 1.5 };
const to = (x: number, y: number, z: number, from = inside) => {
  const d = { x: x - from.x, y: y - from.y, z: z - from.z };
  const size = Math.hypot(d.x, d.y, d.z);
  return { x: d.x / size, y: d.y / size, z: d.z / size };
};

describe('finding openings', () => {
  it('hits all of an opening and nothing beside it', () => {
    const [spot] = openingSpots(floor(win));
    expect(hitOpening(spot, inside, to(3, 0.1, 1.5))).toBeCloseTo(2.9);
    expect(hitOpening(spot, inside, to(2.55, 0.1, 0.95))).not.toBeNull();
    expect(hitOpening(spot, inside, to(2.4, 0.1, 1.5))).toBeNull();
    expect(hitOpening(spot, inside, to(3, 0.1, 0.8))).toBeNull();
    // Not when it is behind.
    expect(hitOpening(spot, inside, to(3, 4, 1.5))).toBeNull();
  });
  it('tells which wall is pointed at, and which side of it', () => {
    const f = floor();
    expect(hitWall(f, inside, to(2, 0, 1.5))).toMatchObject({ side: 1, seg: { index: 0 } });
    expect(hitWall(f, { x: 3, y: -5, z: 1.5 }, { x: 0, y: 1, z: 0 })).toMatchObject({ side: -1, seg: { index: 0 } });
    expect(hitWall(f, inside, { x: 0, y: 0, z: -1 })).toBeNull();
  });
  it('finds the place on a wall from above, but no height', () => {
    const [{ seg }] = openingSpots(floor(win));
    expect(onWall(seg, 0.01, { x: 2, y: 0.05, z: 20 }, { x: 0, y: 0, z: -1 }, 1)).toMatchObject({ along: 2, up: null });
    expect(onWall(seg, 0.01, inside, { x: 0, y: -1, z: 0 }, 1)).toMatchObject({ along: 3, up: 1.5 });
  });
});

const NO_GRIP = { along: 0, up: 0 };
const on = (f: Floor, along: number, up: number | null = 1, seg = 0): OnWall => ({ seg: { ...openingSpots(f)[0].seg, index: seg }, along, up, side: 1 });
describe('moving', () => {
  it('slides along the wall and stops at its ends and at others', () => {
    const f = floor(win, opening('door', 500, { id: 'd', width: 90 }));
    expect(movedOpening(f, win, on(f, 2), { along: 0, up: 0.1 })).toMatchObject({ pos: 200 });
    expect(movedOpening(f, win, on(f, 0), { along: 0, up: 0.1 })!.pos).toBeCloseTo(60);
    expect(movedOpening(f, win, on(f, 4.4), { along: 0, up: 0.1 })!.pos).toBeCloseTo(405);
  });
  it('keeps the height of a window until it is clearly moved up or down', () => {
    const f = floor(win);
    expect(movedOpening(f, win, on(f, 3, 0.95), NO_GRIP)).not.toHaveProperty('sill');
    expect(movedOpening(f, win, on(f, 3, 1.13), NO_GRIP)!.sill).toBe(1.15);
    expect(movedOpening(f, win, on(f, 3, 1.13), NO_GRIP, true)!.sill).toBe(1.13);
    expect(movedOpening(f, win, on(f, 3, 9), NO_GRIP)!.sill).toBe(1.5);
    expect(movedOpening(f, win, on(f, 3, -9), NO_GRIP)!.sill).toBe(0);
    expect(movedOpening(f, win, on(f, 3, null), NO_GRIP)).not.toHaveProperty('sill');
  });
  it('lines a window up with the top of a door', () => {
    const f = floor(win, opening('door', 100, { id: 'd', width: 90, height: 2.33 }));
    expect(movedOpening(f, win, on(f, 3, 1.1), NO_GRIP)!.sill).toBe(1.13);
  });
  it('leaves doors on the floor', () => {
    const door = opening('door', 300);
    const f = floor(door);
    expect(movedOpening(f, door, on(f, 2, 2), NO_GRIP)).toEqual({ wall: 'w', seg: 0, pos: 200 });
  });
});

describe('resizing', () => {
  const f = floor(win);
  it('moves one side and leaves the other, in steps', () => {
    expect(resizedOpening(f, win, 'b', on(f, 4.02))).toEqual({ pos: 325, width: 150 });
    const left = resizedOpening(f, win, 'a', on(f, 2.02), true)!;
    expect([left.pos! + left.width! / 2, left.width]).toEqual([350, 148]);
  });
  it('stops at the end of the wall and at the least size', () => {
    const wide = resizedOpening(f, win, 'b', on(f, 9))!;
    expect(wide.pos! + wide.width! / 2).toBeCloseTo(590);
    expect(resizedOpening(f, win, 'b', on(f, 0))!.width).toBeCloseTo(20);
  });
  it('moves the top or the bottom', () => {
    expect(resizedOpening(f, win, 'top', on(f, 3, 2.31))).toEqual({ height: 1.4 });
    expect(resizedOpening(f, win, 'top', on(f, 3, 5))).toEqual({ height: 1.8 });
    expect(resizedOpening(f, win, 'bottom', on(f, 3, 0.49))).toEqual({ sill: 0.5, height: 1.6 });
    expect(resizedOpening(f, win, 'bottom', on(f, 3, null))).toBeNull();
    const door = opening('door', 300);
    expect(resizedOpening(floor(door), door, 'bottom', on(floor(door), 3, 0.5))).toBeNull();
  });
});

it('puts a new one where there is room, facing who looks at it', () => {
  const f = floor(win);
  expect(newOpeningAt(f, 'door', { ...on(f, 1), side: -1 }, 0.9, 2.1)).toMatchObject({ pos: 100, flipSide: true });
  expect(newOpeningAt(f, 'door', on(f, 1), 5, 2.1)).toBeNull();
  expect(newOpeningAt(f, 'window', on(f, 1), 1, 2.2)!.sill).toBe(0.5);
  expect(gapsBeside(openingSpots(f)[0]).map((g) => +(g.to - g.from).toFixed(3))).toEqual([2.5, 2.5]);
});

describe('leaves', () => {
  const PLANE = 0;
  const THICK = 0.02;
  const at = (opens: DoorOpens, mirrored = false, width = 2) => {
    const shape = doorShape({ ...newDoor(), opens }, width, 2.1);
    const seen = (x: number) => (mirrored ? width - x : x);
    const moves = leafMoves(shape, mirrored, PLANE, THICK);
    /** The four corners of each leaf, seen from above. */
    return (open: number) => shape.leaves.map((l, i): Pt[] => [[l.box.x1, -THICK], [l.box.x2, -THICK], [l.box.x2, THICK], [l.box.x1, THICK]].map(([x, y]) => (moves[i] ? posed({ x: seen(x), y }, leafPose(moves[i]!, open)) : { x: seen(x), y })));
  };
  const all = Object.keys({ hinged: 1, double: 1, uneven: 1, slide: 1, pocket: 1, patio: 1, fold2: 1, fold4: 1 }) as DoorOpens[];
  it('are where they were when closed', () => {
    for (const opens of all) for (const [i, leaf] of at(opens)(0).entries()) expect(leaf[0].x).toBeCloseTo(doorShape({ ...newDoor(), opens }, 2, 2.1).leaves[i].box.x1);
  });
  it('swing to the side that the door opens to, whichever way it is hung', () => {
    for (const mirrored of [false, true]) {
      const [leaf] = at('hinged', mirrored, 0.9)(1);
      expect(Math.max(...leaf.map((p) => p.y))).toBeGreaterThan(0.75);
      // Next to its hinge, inside the frame.
      for (const p of leaf) expect(mirrored ? p.x > 0.8 : p.x < 0.1).toBe(true);
    }
  });
  it('make way: the opening is free, but for a patio door', () => {
    const free = (opens: DoorOpens) => at(opens)(1).every((leaf) => leaf.every((p) => p.x < 0.55 || p.x > 1.45));
    expect(all.filter((o) => !free(o))).toEqual(['patio']);
    const [fixed, gliding] = at('patio')(1);
    expect(gliding[0].x).toBeCloseTo(fixed[0].x);
  });
  it('that fold stay together, and do not go through each other', () => {
    for (const opens of ['fold2', 'fold4'] as const) for (const mirrored of [false, true]) for (const open of [0.3, 0.7, 1]) {
      const leaves = at(opens, mirrored)(open);
      // The hinge between the first two is at their backs.
      const [a, b] = leaves;
      expect(Math.hypot(a[1].x - b[0].x, a[1].y - b[0].y)).toBeLessThan(0.02);
      for (const leaf of leaves) for (const p of leaf) expect(p.x > -0.001 && p.x < 2.001 && p.y > -0.05).toBe(true);
      const middle = (l: Pt[]) => l.reduce((s, p) => s + p.x / 4, 0);
      expect(Math.abs(middle(a) - middle(b))).toBeGreaterThan(0.039);
    }
  });
});
