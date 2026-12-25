import { describe, expect, it } from 'vitest';
import type { DoorOpens, DoorType, Floor, Opening, Wall } from '../types';
import { DOOR_OPENS, DOOR_PRESETS, doorProblem, doorShape, isHanded, isMirrored, leafMarks, newDoor, slideProblem } from './doors';
import { lookFrom, nextName } from './openingTypes';
import { doorPlates, openingSolids, wallArches } from './space/walls';
import { carryOpenings, placeOpenings } from './walls/openings';

const kinds = Object.keys(DOOR_OPENS) as DoorOpens[];
const type = (more: Partial<DoorType> = {}): DoorType => ({ ...newDoor(), id: 't', name: 'D1', ...more });
const size = (b: { x1: number; x2: number }) => b.x2 - b.x1;

describe('the shape of a door', () => {
  it('has its leaves within the frame, except in front of the wall', () => {
    for (const opens of kinds) {
      const { leaves } = doorShape(type({ opens }), 2, 2.1);
      expect(leaves.length).toBe({ hinged: 1, double: 2, uneven: 2, slide: 1, pocket: 1, patio: 2, fold2: 2, fold4: 4, passage: 0 }[opens]);
      if (opens === 'slide') expect([leaves[0].box.x1, leaves[0].box.x2]).toEqual([0, 2]);
      else for (const { box } of leaves) expect(box.x1 >= 0.05 && box.x2 <= 1.95 && box.y1 >= 0 && box.y2 <= 2.05).toBe(true);
    }
  });
  it('makes room for fixed panels and a light above', () => {
    const { zone, fixed, posts } = doorShape(type({ hingeSide: 0.3, handleSide: 0.4, top: 0.35 }), 2, 2.5);
    expect(size(zone)).toBeCloseTo(1.9 - 0.3 - 0.4 - 0.1);
    expect(zone.y2).toBeCloseTo(2.45 - 0.35 - 0.05);
    expect(fixed.map((f) => +size(f.box).toFixed(3))).toEqual([1.9, 0.3, 0.4]);
    expect(posts.length).toBe(5);
    // Never more than half of it.
    expect(size(doorShape(type({ hingeSide: 3, handleSide: 3 }), 2, 2.5).zone)).toBeCloseTo(0.95);
  });
  it('follows an arch, with the trim around it', () => {
    const { frame, trim, leaves } = doorShape(type(), 1, 2.5, 0.5);
    expect(Math.max(...frame!.map((p) => p.y))).toBeCloseTo(2.5);
    expect(Math.max(...trim!.map((p) => p.y))).toBeCloseTo(2.57);
    expect(Math.max(...leaves[0].outline.map((p) => p.y))).toBeLessThan(2.45);
    expect(Math.max(...doorShape(type(), 1, 2.5, 0.5, 2.52).trim!.map((p) => p.y))).toBeCloseTo(2.52);
  });
  it('has finite numbers for every kind, style and size', () => {
    for (const opens of kinds) for (const style of ['flat', 'panels2', 'panels3', 'panels4', 'bars', 'half', 'glass'] as const) for (const [w, h, rise] of [[0.4, 1, 0.2], [0.9, 2.1, 0], [8, 5, 2]]) {
      const s = doorShape(type({ opens, style, hingeSide: 0.2, top: 0.3, threshold: true }), w, h, rise);
      const points = [...s.leaves.flatMap((l) => [...l.outline, ...l.panes.flatMap((p) => p.outline), ...l.bars.flat()]), ...s.fixed.flatMap((f) => f.outline)];
      expect(points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    }
  });
  it('shows how it opens: to the handle, or with an arrow', () => {
    const [mark] = leafMarks(doorShape(type(), 0.9, 2.1).leaves[0]);
    expect(mark[1].x).toBeGreaterThan(mark[0].x);
    expect(leafMarks(doorShape(type({ opens: 'pocket' }), 0.9, 2.1).leaves[0]).length).toBe(2);
  });
  it('says when a leaf is too wide or too narrow', () => {
    const problem = (w: number, more: Partial<DoorType> = {}) => doorProblem(type(more), doorShape(type(more), w, 2.1));
    expect(problem(0.9)).toBeNull();
    expect(problem(1.8)).toMatch(/very wide/);
    expect(problem(1.8, { opens: 'double' })).toBeNull();
    expect(problem(0.5)).toMatch(/narrow/);
    for (const p of DOOR_PRESETS) for (const w of p.width) expect([p.id, w, doorProblem(type(p.look), doorShape(type(p.look), w, p.height ?? 2.1))]).toEqual([p.id, w, null]);
  });
});

const wall = (id: string, points: number[][], thickness = 20): Wall => ({ id, points: points.map(([x, y]) => ({ x, y })), thickness: points.slice(1).map(() => thickness) });
const door = (more: Partial<Opening> = {}): Opening => ({ id: 'o', type: 'door', wall: 'w', seg: 0, pos: 250, width: 90, height: 2.1, doorType: 't', ...more });
const box = (thickness = 20) => wall('w', [[0, 0], [500, 0], [500, 400], [0, 400], [0, 0]], thickness);

describe('a leaf that slides', () => {
  const look = (opens: DoorOpens) => type({ opens });
  const problem = (o: Opening, opens: DoorOpens = 'slide', { walls = [box()], more = [] as Opening[], columns = undefined as Floor['design']['columns'] } = {}) =>
    slideProblem(placeOpenings([o], walls)[0], look(opens), { walls, openings: [o, ...more], columns }, 0.01);
  it('needs free wall at the side that it goes to', () => {
    expect(problem(door())).toBeNull();
    expect(problem(door({ pos: 100 }))).toMatch(/ends too soon/);
    expect(problem(door({ pos: 100, flipHinge: true }))).toBeNull();
    expect(problem(door({ pos: 100 }), 'hinged')).toBeNull();
  });
  it('does not go past another opening or a column', () => {
    const other = door({ id: 'x', pos: 140 });
    expect(problem(door(), 'slide', { more: [other] })).toMatch(/another door or window/);
    expect(problem(door({ flipHinge: true }), 'slide', { more: [other] })).toBeNull();
    const columns = [{ id: 'c', x: 160, y: 0, rot: 0, shape: 'rect', width: 30, depth: 30 }] as unknown as Floor['design']['columns'];
    expect(problem(door(), 'slide', { columns })).toMatch(/column/);
  });
  it('minds walls on its own side only, and on both when it goes into the wall', () => {
    const walls = [box(), wall('i', [[160, 0], [160, 400]])];
    expect(problem(door(), 'slide', { walls })).toMatch(/another wall/);
    expect(problem(door({ flipSide: true }), 'slide', { walls })).toBeNull();
    expect(problem(door({ flipSide: true }), 'pocket', { walls })).toMatch(/another wall/);
  });
  it('goes only into a wall that is thick enough', () => {
    expect(problem(door(), 'pocket')).toBeNull();
    expect(problem(door(), 'pocket', { walls: [box(8)] })).toMatch(/too thin/);
  });
});

describe('doors in space', () => {
  const room = (o: Opening): Floor => ({ id: 'f', idx: 0, name: 'f', ceiling_height: 2.7, scale: 0.01, design: { walls: [box()], openings: [o], rooms: [], elements: [], wires: [] } }) as unknown as Floor;
  const across = (p: { y: number; angle: number }, z: number) => p.y + Math.cos(p.angle) * z;
  const colored = type({ inside: '#ff0000', outside: '#0000ff' });
  it('are drawn once; plain ones in their old color, without a handle or trim', () => {
    expect(openingSolids(room(door()))).toEqual([]);
    const plain = room(door({ doorType: undefined }));
    expect(openingSolids(plain)).toEqual([]);
    expect(new Set(doorPlates(plain, [type()]).map((p) => p.color))).toEqual(new Set(['#e0a06a']));
  });
  it('have the leaf at the side that they open to, in its color', () => {
    for (const flipSide of [false, true]) {
      const plates = doorPlates(room(door({ flipSide })), [colored]);
      const front = plates.find((p) => p.color === '#ff0000')!;
      expect(Math.sign(across(front, front.to))).toBe(flipSide ? -1 : 1);
      expect(Math.abs(across(front, front.to))).toBeGreaterThan(0.09);
    }
  });
  it('have the handle at the end that the plan shows, for all four ways to hang them', () => {
    for (const flipSide of [false, true]) for (const flipHinge of [false, true]) {
      const plates = doorPlates(room(door({ flipSide, flipHinge })), [colored]);
      const handle = plates.find((p) => p.color === '#8f989c')!;
      const x = handle.x + Math.cos(handle.angle) * handle.outline[0].x;
      // On the plan, the hinge is at the start of the wall unless flipHinge.
      expect([flipSide, flipHinge, x > 2.5]).toEqual([flipSide, flipHinge, !flipHinge]);
    }
  });
  it('stay the same when the wall is drawn the other way round', () => {
    const o = door({ flipHinge: true });
    const back = { ...box(), points: [...box().points].reverse() };
    const [turned] = carryOpenings([o], [box()], [back]);
    expect(isMirrored(turned)).toBe(isMirrored(o));
  });
  it('get wall in the corners above an arch', () => expect(wallArches(room(door({ arch: 0.45 }))).length).toBeGreaterThan(0));
});

describe('types of doors', () => {
  it('start from the door as it was', () => {
    expect(lookFrom(door({ width: 90, frame: 0.08 }), 0.9)).toMatchObject({ opens: 'hinged', width: 0.9, height: 2.1, frame: 0.08 });
    expect(lookFrom(door(), 1.8)).toMatchObject({ opens: 'double' });
    expect(nextName('door', [{ name: 'D1' }, { name: 'W2' }])).toBe('D2');
  });
  it('tell left from right only where it matters', () => {
    expect(isHanded(type())).toBe(true);
    expect(isHanded(type({ opens: 'double' }))).toBe(false);
    expect(isHanded(type({ opens: 'double', handleSide: 0.4 }))).toBe(true);
  });
});
