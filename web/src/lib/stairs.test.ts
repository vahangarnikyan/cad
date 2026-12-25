import { describe, expect, it } from 'vitest';
import type { Floor, Project, Pt, Stair } from '../types';
import { copyOutline } from './floors';
import { sizeOf } from './regions';
import { gapBarriers, isFree, stairWay, walkBy, type WalkWorld } from './space/walk';
import { slabPrisms } from './space/slabs';
import { guardPieces, stairPieces, trianglesOf } from './space/stairs';
import { STAIR_DEFAULT, STAIR_SHAPES, aroundMiddle, arrivalsOn, autoCount, countOf, guardEdges, leastCount, openEdges, pullStair, snapStair, stairHandles, stairOpening, stairProblems, stairRegion, stairShape, stairsOf, turnAt, withWidth } from './stairs';
import { edgesOf } from './regions';

const SHAPES = Object.keys(STAIR_SHAPES) as Stair['shape'][];
const stair = (more: Partial<Stair> = {}): Stair => ({ ...STAIR_DEFAULT, id: 's', x: 0, y: 0, ...more });
const wall = (id: string, points: number[][]) => ({ id, points: points.map(([x, y]) => ({ x, y })), thickness: points.slice(1).map(() => 20) });
/** A house of 8 by 6 meters. k: plan units per centimeter. */
const floor = (id: string, idx: number, k: number, design = {}): Floor =>
  ({ id, idx, name: id, ceiling_height: 2.7, scale: 0.01 / k, design: { walls: [{ ...wall('o', [[0, 0], [800, 0], [800, 600], [0, 600], [0, 0]].map((p) => p.map((v) => v * k))), thickness: [20, 20, 20, 20].map((t) => t * k) }], openings: [], rooms: [], elements: [], wires: [], ...design } }) as unknown as Floor;
const project = (...floors: Floor[]) => ({ id: 'p', settings: {}, floors }) as unknown as Project;
const near = (p: Pt, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x);
  expect(p.y).toBeCloseTo(y);
};

describe('shapes', () => {
  it('has as many steps as are comfortable, and arrives on the floor above', () => {
    expect(autoCount(3)).toBe(17);
    const s = stairShape(stair(), 3, 0.01);
    expect(s.steps).toHaveLength(16);
    expect(s.steps[15].top + s.rise).toBeCloseTo(3);
    near(s.end[0], 16 * 0.27, -0.45);
    near(s.end[1], 16 * 0.27, 0.45);
  });
  it.each(SHAPES)('%s: steps follow each other without gaps, and mirroring keeps left and right apart', (shape) => {
    for (const flip of [false, true]) for (const rot of [0, 90, 33]) {
      const s = stairShape(stair({ shape, flip, rot, x: 200, y: 300 }), 3, 0.01);
      expect(s.steps).toHaveLength(16);
      s.steps.slice(1).forEach((step, i) => {
        const last = s.steps[i];
        near(step.left[0], last.left.at(-1)!.x, last.left.at(-1)!.y);
        near(step.right[0], last.right.at(-1)!.x, last.right.at(-1)!.y);
      });
      // Left is on the left of the way up: with y down, that is where this is negative.
      const [a, b] = s.start;
      const way = { x: s.way[1].x - s.way[0].x, y: s.way[1].y - s.way[0].y };
      expect(way.x * (a.y - b.y) - way.y * (a.x - b.x)).toBeLessThan(0);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(0.9);
    }
  });
  it('turns to the right, or to the left when mirrored', () => {
    expect(stairShape(stair({ shape: 'corner' }), 3, 0.01).end[0].y).toBeGreaterThan(1);
    expect(stairShape(stair({ shape: 'corner', flip: true }), 3, 0.01).end[0].y).toBeLessThan(-1);
    const back = stairShape(stair({ shape: 'half' }), 3, 0.01);
    expect(back.end[0].x).toBeLessThan(back.steps[7].right.at(-1)!.x - 1);
  });
  it('keeps the turn between the first and the last step', () => {
    expect(turnAt(stair(), 3)).toBeNull();
    expect(turnAt(stair({ shape: 'corner' }), 3)).toEqual({ at: 8, most: 14 });
    expect(turnAt(stair({ shape: 'winder', before: 50 }), 3)).toEqual({ at: 12, most: 12 });
    for (const shape of SHAPES) {
      const low = stair({ shape, count: 1 });
      expect(countOf(low, 0.5)).toBe(leastCount(shape));
      expect(stairShape(low, 0.5, 0.01).steps.length).toBe(leastCount(shape) - 1);
    }
  });
  it('steps of a spiral are as deep as asked where one walks', () => {
    const s = stairShape(stair({ shape: 'spiral', going: 0.22 }), 3, 0.01);
    const [a, , b] = s.way;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(0.22, 2);
    near(s.pole!, 0, 0);
  });
});

describe('the opening', () => {
  it('starts where one would hit one\'s head, and ends where one arrives', () => {
    const s = stairShape(stair(), 3, 0.01);
    const [r] = stairOpening(s, 2.7, 0.01);
    const xs = r.outline.map((p) => p.x);
    // The fourth step is 0.71 m high, which leaves 1.99 m.
    expect(Math.min(...xs)).toBeCloseTo(3 * 27, 0);
    expect(Math.max(...xs)).toBeCloseTo(16 * 27, 0);
  });
  it.each(SHAPES)('%s: is in one piece within the stair, and has edges on all sides but the end', (shape) => {
    for (const flip of [false, true]) {
      const s = stairShape(stair({ shape, flip }), 3, 0.01);
      const open = stairOpening(s, 2.7, 0.01);
      expect(open).toHaveLength(1);
      expect(open[0].holes).toHaveLength(0);
      const length = (edges: (readonly [Pt, Pt])[]) => edges.reduce((sum, [a, b]) => sum + Math.hypot(a.x - b.x, a.y - b.y), 0);
      const end = s.end.map((p) => ({ x: p.x * 100, y: p.y * 100 })) as [Pt, Pt];
      expect(length(edgesOf([open[0].outline])) - length(openEdges(open, end, 2))).toBeCloseTo(90, -1);
      if (shape !== 'half') expect(sizeOf(open)).toBeLessThanOrEqual(sizeOf(stairRegion(s, 0.01)) + 1);
    }
  });
  it('is on the floor above in the same place, also with another scale, and cut out of its slab', () => {
    const [low, high] = [floor('low', 0, 1, { stairs: [stair({ x: 100, y: 55 })] }), floor('high', 1, 2.5)];
    const p = project(low, high);
    const [arrival] = arrivalsOn(p, high);
    // Not from here: these floors have no points in common, so the corners of the houses are laid on each other.
    near(arrival.end[0], (100 + 16 * 27) * 2.5, 10 * 2.5);
    expect(sizeOf(arrival.opening) * 0.004 ** 2).toBeCloseTo(sizeOf(stairsOf(p, low)[0].opening) * 0.01 ** 2, 1);
    const full = slabPrisms(p, high)[0];
    expect(full.holes).toBeUndefined();
    expect(slabPrisms(p, high, arrival.opening)[0].holes).toHaveLength(1);
    expect(arrivalsOn(p, low)).toEqual([]);
  });
  it('is not there without a floor above', () => {
    const low = floor('low', 0, 1, { stairs: [stair({ x: 100, y: 55 })] });
    expect(stairsOf(project(low), low)[0].opening).toEqual([]);
  });
  it('has a railing except along walls and where one arrives', () => {
    const at = (y: number) => {
      const [low, high] = [floor('low', 0, 1, { stairs: [stair({ x: 100, y })] }), floor('high', 1, 1)];
      const p = project(low, high);
      return guardEdges(high, arrivalsOn(p, high));
    };
    expect(at(300)).toHaveLength(3);
    // Against the wall, whose face is at 10.
    expect(at(55)).toHaveLength(2);
  });
  it('is not copied to another floor', () => {
    expect(copyOutline(floor('low', 0, 1, { stairs: [stair()] }).design, 0.01).stairs).toBeUndefined();
  });
});

describe('placing', () => {
  const setting = { height: 3, scale: 0.01 };
  const walls = floor('f', 0, 1).design.walls;
  it('goes along the nearest wall, against its face', () => {
    const top = snapStair({ x: 400, y: 60 }, stair(), walls, 15, setting, 0);
    expect(top.rot).toBeCloseTo(0);
    expect(top.y).toBeCloseTo(55);
    const right = snapStair({ x: 740, y: 300 }, stair(), walls, 15, setting, 0);
    expect(Math.abs(right.rot)).toBeCloseTo(90);
    expect(right.x).toBeCloseTo(745);
    expect(Math.abs(snapStair({ x: 400, y: 60 }, stair(), walls, 15, setting, 2).rot)).toBeCloseTo(180);
  });
  it('goes into a corner with both sides', () => {
    const at = snapStair({ x: 10 + 216 + 6, y: 60 }, stair(), walls, 15, setting, 0);
    near(at, 10, 55);
  });
  it('stays free with nothing near, and when it is dragged keeps its direction', () => {
    expect(snapStair({ x: 400, y: 300 }, stair(), walls, 15, setting, 1)).toEqual({ x: expect.closeTo(400), y: expect.closeTo(300 - 216), rot: 90 });
    expect(snapStair({ x: 400, y: 300 }, stair({ rot: 30 }), walls, 15, setting).rot).toBe(30);
  });
  it('turns and mirrors around its middle', () => {
    const s = stair({ shape: 'corner', x: 100, y: 100 });
    for (const patch of [{ rot: 90 }, { flip: true }]) {
      const next = { ...s, ...aroundMiddle(s, patch, setting) };
      near(stairShape(next, 3, 0.01).middle, stairShape(s, 3, 0.01).middle.x, stairShape(s, 3, 0.01).middle.y);
    }
  });
  it('keeps the side at a wall when its width changes', () => {
    const s = stair({ x: 100, y: 55 });
    const next = { ...s, ...withWidth(s, 1.2, walls, setting) };
    expect(stairShape(next, 3, 0.01).start[0].y).toBeCloseTo(0.1);
    expect(withWidth(stair({ x: 100, y: 300 }), 1.2, walls, setting)).toEqual({ width: 1.2 });
  });
  it.each([0, 90, 200])('follows its handles, turned by %d degrees', (rot) => {
    for (const shape of SHAPES) for (const flip of [false, true]) {
      const s = stair({ shape, rot, flip, x: 300, y: 300 });
      const all = stairShape(s, 3, 0.01);
      for (const { handle, at } of stairHandles(s, all)) {
        // Where it is, it changes nothing.
        const same = { ...s, ...pullStair(s, handle, { x: at.x * 100, y: at.y * 100 }, setting) };
        expect(same.width).toBeCloseTo(s.width);
        expect(same.going).toBeCloseTo(s.going);
        near(same, 300, 300);
        expect(turnAt(same, 3)).toEqual(turnAt(s, 3));
      }
    }
    const s = stair({ rot, x: 300, y: 300 });
    const angle = (rot * Math.PI) / 180;
    // 20 cm out on the left: the right side stays.
    const at = stairHandles(s, stairShape(s, 3, 0.01))[0].at;
    const wide = { ...s, ...pullStair(s, 'left', { x: at.x * 100 + Math.sin(angle) * 20, y: at.y * 100 - Math.cos(angle) * 20 }, setting) };
    expect(wide.width).toBeCloseTo(1.1);
    near(stairShape(wide, 3, 0.01).start[1], stairShape(s, 3, 0.01).start[1].x, stairShape(s, 3, 0.01).start[1].y);
  });
});

describe('what is wrong', () => {
  const problems = (more: Partial<Stair>, low = {}, high = {}, k = 1) => {
    const f = floor('low', 0, 1, { stairs: [stair({ x: 100, y: 300, ...more })], ...low });
    const p = project(f, floor('high', 1, k, high));
    return stairProblems(p, f, stairsOf(p, f)[0], 'm');
  };
  it.each(SHAPES)('nothing with a comfortable %s stair', (shape) => {
    expect(problems({ shape, x: shape === 'spiral' ? 300 : 100, ...(shape === 'spiral' && { going: 0.22 }) })).toEqual([]);
  });
  it('steps that are too high or too shallow', () => {
    expect(problems({ count: 14 })[0]).toContain('21.4 cm are high');
    expect(problems({ going: 0.2 })[0]).toContain('shallow');
    expect(problems({ shape: 'spiral', x: 300, going: 0.15 }).join()).toContain('shallow');
  });
  it('too little room above', () => {
    expect(problems({}, { beams: [{ id: 'b', a: { x: 200, y: 0 }, b: { x: 200, y: 600 }, width: 30, depth: 0.4 }] })[0]).toContain('left above a step');
    // A spiral that goes around faster than it rises passes over itself too low.
    expect(problems({ shape: 'spiral', x: 300, width: 0.6, going: 0.3 }).join()).toContain('left above a step');
  });
  it('walls in the way, here and upstairs', () => {
    expect(problems({}, { walls: [...floor('x', 0, 1).design.walls, wall('i', [[300, 0], [300, 600]])] })).toContain('It runs into a wall.');
    expect(problems({}, {}, { walls: [...floor('x', 0, 1).design.walls, wall('i', [[300, 0], [300, 600]])] })).toContain('A wall of high stands over its opening.');
    expect(problems({ x: 380 }).join()).toMatch(/outside the walls of high/);
    // 10 + 432 + 348 = 790: the end is at the wall.
    expect(problems({ x: 348 }).join()).toMatch(/right at a wall of high/);
  });
  it('lamps and cables where there is no ceiling any more', () => {
    const f = floor('low', 0, 1, { stairs: [stair({ x: 100, y: 300 })], elements: [{ id: 'l', kind: 'light', x: 400, y: 300, rot: 0 }, { id: 'm', kind: 'light', x: 400, y: 500, rot: 0 }] });
    const p = project(f, floor('high', 1, 1));
    const across = [[{ x: 400, y: 100 }, { x: 400, y: 500 }]];
    expect(stairProblems(p, f, stairsOf(p, f)[0], 'm', across)).toEqual(['There is no ceiling in its opening for a lamp.', 'A cable crosses its opening.']);
    expect(stairProblems(p, f, stairsOf(p, f)[0], 'm', [[{ x: 120, y: 100 }, { x: 120, y: 500 }]])).toHaveLength(1);
  });
});

describe('in space', () => {
  it.each(SHAPES)('%s: all pieces are closed and face outwards, between the two floors', (shape) => {
    for (const build of ['solid', 'beams'] as const) for (const flip of [false, true]) {
      const s = stair({ shape, build, flip, rot: 20 });
      const pieces = stairPieces(s, stairShape(s, 3, 0.01));
      expect(pieces.length).toBeGreaterThan(40);
      for (const piece of pieces) {
        expect(Math.min(...piece.bottom)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...piece.top)).toBeLessThan(4.1);
        // Six times the volume, with y towards the viewer: positive when all sides face outwards.
        const volume = trianglesOf(piece).reduce((sum, [a, b, c]) => sum - (a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x)), 0);
        expect(volume).toBeGreaterThan(0);
      }
    }
  });
  it('has railings where they are wanted', () => {
    const count = (railing: Stair['railing']) => stairPieces(stair({ railing }), stairShape(stair(), 3, 0.01)).length;
    expect(count('left')).toBe(count('right'));
    expect(count('both') - count('none')).toBe(2 * (count('left') - count('none')));
    expect(guardPieces([[{ x: 0, y: 0 }, { x: 1, y: 0 }]], (p) => p.y > 0, '#fff')[0].outline.every((p) => p.y < 0)).toBe(true);
  });
});

describe('walking', () => {
  const none = { solids: [], edges: [], bounds: null };
  /** Up from an endless floor to an endless one 3 m higher, as seen from the lower (base 0) or the upper one (base -3). */
  const world = (s: Stair, base = 0): WalkWorld => {
    const shape = stairShape(s, 3, 1);
    const gaps = stairOpening(shape, 2.7, 0.01).map((r) => r.outline.map((p) => ({ x: p.x / 100, y: p.y / 100 })));
    const { steps, barriers, climb } = stairWay(shape, base, { x: 0, y: 0 }, true);
    const edges = openEdges(gaps.map((outline) => ({ outline, holes: [] })), shape.end, 0.02);
    return { ...none, doors: [], windows: [], stairs: { climb, steps, barriers: [...barriers, ...gapBarriers(edges, base + 3, 0.3)], storeys: [{ ...none, z: base, height: 2.7, gaps: [] }, { ...none, z: base + 3, height: 2.7, gaps }] } };
  };
  const along = (w: WalkWorld, way: Pt[], z: number) => {
    let p = { ...way[0], z };
    for (const q of way.slice(1)) for (let i = 0; i < 20; i++) p = walkBy(w, p, { x: (q.x - p.x) / (20 - i), y: (q.y - p.y) / (20 - i) });
    return p;
  };
  const beyond = (way: Pt[], by: number): Pt[] => {
    const [a, b] = way.slice(-2);
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    return [...way, { x: b.x + ((b.x - a.x) / long) * by, y: b.y + ((b.y - a.y) / long) * by }];
  };
  it.each(SHAPES)('%s: one gets up and down, seen from either floor', (shape) => {
    for (const flip of [false, true]) {
      const s = stair({ shape, flip, ...(shape === 'spiral' && { going: 0.22 }) });
      const up = beyond([...beyond([...stairShape(s, 3, 1).way].reverse(), 0.5)].reverse(), 0.5);
      for (const base of [0, -3]) {
        expect(along(world(s, base), up, base).z).toBeCloseTo(base + 3);
        expect(along(world(s, base), [...up].reverse(), base + 3).z).toBeCloseTo(base);
      }
    }
  });
  it('does not fall into the opening, off the side, or walk through the stair', () => {
    const w = world(stair());
    // Upstairs, across the opening.
    const p = walkBy(w, { x: 3, y: -2, z: 3 }, { x: 0, y: 4 });
    expect(p.y).toBeLessThan(-0.45);
    expect(p.z).toBe(3);
    // From the middle of the stair to its side.
    const q = walkBy(w, along(w, [{ x: -0.5, y: 0 }, { x: 2, y: 0 }], 0), { x: 0, y: 3 });
    expect(q.y).toBeLessThan(0.45);
    expect(q.z).toBeGreaterThan(1);
    // On the floor below: around the low part, but under the high one.
    expect(walkBy(w, { x: 1, y: -2 }, { x: 0, y: 4 }).y).toBeLessThan(-0.45);
    expect(walkBy(w, { x: 4, y: -2 }, { x: 0, y: 4 })).toMatchObject({ y: expect.closeTo(2), z: 0 });
    // From behind, as far as there is room for one's head.
    const r = walkBy(w, { x: 6, y: 0 }, { x: -6, y: 0 });
    expect(r.z).toBe(0);
    expect(r.x).toBeGreaterThan(2);
    expect(isFree(w, { x: 1, y: 0 })).toBe(false);
    expect(isFree(w, { x: 3, y: 0 }, 3)).toBe(false);
  });
});
