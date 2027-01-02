import { describe, expect, it } from 'vitest';
import type { El, Furniture, FurnitureValues, Pt, Unit, Wall } from '../../types';
import { walkBy, walkWorld } from '../space/walk';
import { carryBacked } from '../walls/mounts';
import { CATEGORIES, CATEGORY_IDS, lookOf, nextFurnitureName, plainLook, type Look } from './index';
import { valuesFor, type Model } from './kit/model';
import { holed, mirrored, outlineOf, trianglesIn, type Piece } from './kit/pieces';
import { AGAINST, axesAt, cornersOf, furniturePrisms, gripsOf, hasBack, hasSocket, middleOf, piecesAt, pullFront, pullSide, snapFurniture, turned } from './place';

const models = CATEGORY_IDS.flatMap((c) => CATEGORIES[c].models as Model[]);
const look = (id: string, values: FurnitureValues = {}): Look => {
  const model = models.find((m) => m.id === id)!;
  return { model, values: valuesFor(model, values) };
};
/** As usual, and as small and as large as can be, with every choice. */
function variants(model: Model): FurnitureValues[] {
  const ends = [0, 1].map((i) => Object.fromEntries(model.fields.flatMap((f) => ('range' in f ? [[f.key, f.range[i]]] : []))));
  const choices = model.fields.flatMap((f): FurnitureValues[] => (f.kind === 'choice' ? f.options.map((o) => ({ [f.key]: o.value })) : f.kind === 'toggle' ? [{ [f.key]: true }, { [f.key]: false }] : []));
  // Every kind of section on its own, with all that can be set for it.
  const sections = model.fields.flatMap((f): FurnitureValues[] => (f.kind !== 'run' ? [] : (['lower', 'upper', 'tall'] as const).flatMap((row) => f.rows[row].flatMap((kind) => {
    const set = kind.fields.flatMap((x): Unit['values'][] => (x.kind === 'choice' ? x.options.map((o) => ({ [x.key]: o.value })) : x.kind === 'toggle' ? [{ [x.key]: true }, { [x.key]: false }] : 'range' in x ? x.range.map((n) => ({ [x.key]: n })) : []));
    return [{}, ...set].flatMap((values) => [kind.usual, kind.range[0]].map((width) => {
      const unit = { kind: kind.id, width, values };
      return { [f.key]: row === 'tall' ? [{ tall: unit }] : row === 'upper' ? [{ lower: [{ kind: 'doors' }], upper: [unit] }] : [{ lower: [unit], upper: [{ kind: 'empty' }] }] };
    }));
  }))));
  return [{}, ...ends].flatMap((size) => [size, ...[...choices, ...sections].map((c) => ({ ...size, ...c }))]).map((v) => valuesFor(model, v));
}
const extent = (points: Pt[]) => [Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x)), Math.min(...points.map((p) => p.y)), Math.max(...points.map((p) => p.y))];
const wall = (...points: [number, number][]): Wall => ({ id: 'w', points: points.map(([x, y]) => ({ x, y })), thickness: points.slice(1).map(() => 20) }) as Wall;
const at = (x: number, y: number, rot = 90): Furniture => ({ id: 'f', category: 'sofa', type: '', x, y, rot });
const SCALE = 0.01;

describe.each(models)('$id', (model) => {
  it('is as large as it says, on the plan and in 3D, whatever is set', () => {
    for (const v of variants(model)) {
      const { width, depth, height } = model.size(v);
      const y = model.anchor === 'back' ? 0 : -depth / 2;
      const box = [-width / 2, width / 2, y, y + depth];
      const parts = model.parts(v);
      const near = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 6));
      near(extent(parts.flatMap((p) => p.rings.flatMap((r) => r.outline))), box);
      near(extent(parts.filter((p) => p.plan).flatMap(outlineOf)), box);
      const z = parts.flatMap((p) => p.rings.map((r) => r.z));
      expect(Math.max(...z)).toBeCloseTo(height, 6);
      expect(Math.min(...z)).toBeCloseTo(0, 6);
    }
  });
  it('has a key of its own for everything that can be set', () => {
    const keys = model.fields.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('is made of closed pieces that are not turned inside out', () => {
    // All that is wrong at once: there are too many pieces to expect something of each.
    const wrong: unknown[] = [];
    for (const v of variants(model)) for (const p of model.parts(v)) {
      const sound = p.rings.every((r, i) => r.outline.length === p.rings[0].outline.length && (!i || r.z > p.rings[i - 1].z));
      const volume = trianglesIn(p).reduce((sum, [a, b, c]) => sum + (a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x)) / 6, 0);
      // With y downwards, as on the plan, the sides go around the other way.
      if (!sound || !(volume < 0) || !/^#[0-9a-f]{6}$/i.test(p.color)) wrong.push([v, p]);
    }
    expect(wrong.slice(0, 3)).toEqual([]);
  });
});

describe('a box with openings', () => {
  const volume = (p: Piece) => trianglesIn(p).reduce((sum, [a, b, c]) => sum - (a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x)) / 6, 0);
  it('has as much less in it, also when it is turned or as in a mirror', () => {
    const p = holed([0, 2, 0, 1, 0, 0.5], [[0.2, 0.6, 0.2, 0.7], [1, 1.5, 0.1, 0.4], [1.8, 2.5, 0, 1]], '#ffffff');
    expect(p.holes?.length).toBe(2);
    const turned = { ...p, rings: p.rings.map((r) => ({ ...r, outline: r.outline.map(({ x, y }) => ({ x: 3 - y, y: x })) })) };
    for (const x of [p, turned, ...mirrored([p])]) expect(volume(x)).toBeCloseTo((2 - 0.2 - 0.15) * 0.5);
    expect(volume(holed([0, 2, 0, 1, 0, 0.5], [], '#ffffff'))).toBeCloseTo(1);
  });
});

describe('values', () => {
  it('are brought into range, and what makes no sense is as usual', () => {
    expect(look('sofa-straight', { width: 99, seats: 2.4, arms: 'up', fabric: 'red', other: 1 }).values).toMatchObject({ width: 4, seats: 2, arms: 'both', fabric: '#8c9496' });
    expect(look('sofa-straight', { other: 1 }).values).not.toHaveProperty('other');
    expect(look('sofa-corner', { depth: 1.2, long: 1.3 }).values.long).toBe(1.55);
  });
  it('fall back to the plainest model when the type is gone', () => {
    expect(lookOf({ category: 'tv', type: 'x' }, [])).toEqual(plainLook('tv'));
    expect(nextFurnitureName('sofa', [{ name: 'SF1' }, { name: 'SF3' }])).toBe('SF2');
  });
  it('make a TV as large as its diagonal', () => {
    const { width, height } = look('tv-wall', { diagonal: 55 }).model.size({ diagonal: 55, frame: '#000000' });
    expect([width, height].map((x) => +x.toFixed(2))).toEqual([1.23, 0.7]);
  });
});

describe('seats', () => {
  /** How many seat cushions there are: along the wall, and coming forward. */
  const seats = (id: string, values: FurnitureValues = {}) => {
    const { model, values: v } = look(id, values);
    const all = model.parts(v).map((p) => extent(p.rings.flatMap((r) => r.outline)).concat(p.rings[0].z, p.rings[p.rings.length - 1].z)).filter((b) => b[4] === 0.26 && Math.abs(b[5] - 0.44) < 1e-9);
    const first = all.filter((b) => b[2] < 0.5);
    return [first.length, all.length - first.length];
  };
  it('are added and left out as a side gets longer and shorter, on both sides alike', () => {
    expect(seats('sofa-corner')).toEqual([1 + 2, 2]);
    expect(seats('sofa-corner', { width: 4.5 })).toEqual([1 + 5, 2]);
    expect(seats('sofa-corner', { width: 2, long: 3.5 })).toEqual([1 + 1, 3]);
    expect([1.2, 2.2, 4].map((width) => seats('sofa-straight', { width })[0])).toEqual([1, 3, 5]);
    expect([1.8, 2.6, 4.5].map((width) => seats('sofa-chaise', { width })[0])).toEqual([1 + 1, 1 + 2, 1 + 5]);
  });
  it('keep their number when that is set, on either side, as in projects from before', () => {
    expect(seats('sofa-corner', { width: 4.5, long: 3.5, seats: 2 })).toEqual([1 + 2, 3]);
    expect(seats('sofa-corner', { width: 4.5, long: 3.5, longSeats: 1 })).toEqual([1 + 5, 1]);
    expect(look('sofa-straight', { seats: 0 }).values.seats).toBe(0);
  });
  it('say how wide they are', () => {
    const { model, values } = look('sofa-corner', { seats: 2, longSeats: 1 });
    expect(model.facts!(values).map((x) => +x.meters.toFixed(3))).toEqual([0.835, 1.07]);
  });
  it('have their backs right behind them', () => {
    const { model, values } = look('sofa-corner', { long: 3.5 });
    const sides = model.parts(values).map((p) => ({ b: extent(p.rings.flatMap((r) => r.outline)), z: p.rings[0].z }));
    const edges = (z: number, x: number) => sides.filter((s) => Math.abs(s.z - z) < 1e-9 && Math.abs(s.b[0] - x) < 1e-9 && s.b[2] > 0.9).map((s) => [s.b[2], s.b[3]].map((n) => n.toFixed(4)));
    expect(edges(0.42, -1.4 + 0.12)).toEqual(edges(0.26, -1.4 + 0.216));
    expect(edges(0.42, -1.4 + 0.12).length).toBe(3);
  });
});

describe('a table with rounded ends', () => {
  it.each(['coffee-oval', 'dining-oval'])('is straight in the middle, with half a circle at both ends: %s', (id) => {
    const { model, values } = look(id, { width: 2, depth: 0.8 });
    const top = outlineOf(model.parts(values).find((p) => p.plan === 'body')!);
    expect(extent(top.filter((p) => Math.abs(Math.abs(p.y) - 0.4) < 1e-9))).toEqual([-0.6, 0.6, -0.4, 0.4].map((x) => expect.closeTo(x)));
    for (const p of top) expect(Math.hypot(Math.abs(p.x) - 0.6, p.y)).toBeCloseTo(0.4);
  });
});

describe('what goes up to the ceiling', () => {
  const top = (id: string, ceiling?: number, values = {}) => Math.max(...piecesAt(at(0, 0), look(id, values), SCALE, ceiling).flatMap((p) => p.rings.map((r) => r.z)));
  it.each([['fireplace-stove', 'flue', 1], ['fireplace-built', 'chimney', 1.15]] as const)('ends there, unless it is left out or there is no room: %s', (id, key, own) => {
    expect(top(id, 2.7)).toBeCloseTo(2.7);
    expect(top(id, 2.7, { [key]: false })).toBeCloseTo(own);
    expect(top(id, 0.9)).toBeCloseTo(own);
    expect(top(id)).toBeCloseTo(own);
  });
  it('is made of pieces that are not turned inside out', () => {
    for (const model of models) for (const p of model.rise?.(valuesFor(model), 2.7) ?? []) expect(p.rings[1].z).toBeGreaterThan(p.rings[0].z);
  });
});

describe('a robot station', () => {
  it('shows how much space it needs, and one can still walk there', () => {
    const l = look('robot-tower', { front: 1, beside: 0.5 });
    const { width, depth } = l.model.size(l.values);
    expect(extent(l.model.marks!(l.values)[0].outline)).toEqual([-width / 2 - 0.5, width / 2 + 0.5, 0, depth + 1]);
    expect(l.model.marks!({ ...l.values, front: 0, beside: 0 })).toEqual([]);
    expect(extent(furniturePrisms(at(0, 0), l, SCALE).flatMap((p) => p.outline))[3]).toBeCloseTo(depth);
  });
});

describe('a fireplace with glass', () => {
  const panes = (values: FurnitureValues) => { const l = look('fireplace-glass', values); return l.model.parts(l.values).filter((p) => p.opacity).map((p) => extent(p.rings[0].outline)); };
  it('has it in front, and around the corner on the sides that are chosen', () => {
    /** Deeper than it is wide: on a side. */
    const sides = (glass: string) => panes({ glass }).filter(([a, b, c, d]) => d - c > b - a).map(([a]) => (a < 0 ? 'left' : 'right'));
    expect(['front', 'left', 'right', 'both'].map(sides)).toEqual([[], ['left'], ['right'], ['left', 'right']]);
    expect(panes({ glass: 'front' }).length).toBe(1);
  });
  it('keeps the glass and the ledge within its size', () => {
    for (const v of [...variants(models.find((m) => m.id === 'fireplace-glass')!), look('fireplace-glass', { width: 2, left: 2.5, right: 2.5, out: 0.6, depth: 0.4, glassWidth: 2.5, sideGlass: 0.9 }).values]) {
      for (const [a, b, c, d] of panes(v)) {
        expect(b - a).toBeGreaterThan(0.007);
        expect(c).toBeGreaterThan(0.05);
        expect(d).toBeLessThan(v.depth as number);
        expect(Math.max(-a, b)).toBeLessThan((v.width as number) / 2);
      }
    }
  });
  it('has a chimney of the size that is set', () => {
    const wide = (values: FurnitureValues) => { const l = look('fireplace-built', values); return extent(l.model.rise!(l.values, 2.7)[0].rings[0].outline); };
    expect(wide({ chimneyWidth: 0.6, chimneyDepth: 0.25 })).toEqual([-0.3, 0.3, 0, 0.25]);
    expect(wide({ width: 1, depth: 0.3, chimneyWidth: 2, chimneyDepth: 0.8 })).toEqual([-0.5, 0.5, 0, 0.3]);
  });
});

describe('a fireplace', () => {
  it('has an opening that fits in it', () => {
    for (const v of variants(models.find((m) => m.id === 'fireplace-built')!)) {
      expect(v.openWidth as number).toBeLessThan((v.width as number) - 0.2);
      expect((v.openHeight as number) + (v.raise as number)).toBeLessThan((v.height as number) - 0.1);
      expect(v.openHeight as number).toBeGreaterThan(0.29);
    }
  });
});

describe('left and right', () => {
  it('are as seen from in front, on the plan and in 3D', () => {
    // Facing down on the plan, one looks at it from below: its right is to the right.
    expect(axesAt(90).right.x).toBeCloseTo(1);
    for (const [side, sign] of [['left', -1], ['right', 1]] as const) for (const id of ['sofa-corner', 'sofa-chaise']) {
      const l = look(id, { side });
      const far = piecesAt(at(0, 0), l, SCALE).flatMap((p) => p.rings.flatMap((r) => r.outline)).filter((p) => p.y > 1.2);
      expect(far.length).toBeGreaterThan(0);
      expect(far.every((p) => p.x * sign > 0)).toBe(true);
    }
  });
});

describe('placing', () => {
  const sofa = look('sofa-straight');
  const walls = [wall([0, 0], [600, 0])];
  const spot = ({ x, y, rot }: { x: number; y: number; rot: number }) => [x, y, rot].map((n) => +n.toFixed(3) + 0);
  it('puts the back against the wall, on either side of it', () => {
    expect(spot(snapFurniture({ x: 300, y: 65 }, 0, sofa, walls, 10, SCALE, 0))).toEqual([300, 10, 90]);
    expect(spot(snapFurniture({ x: 300, y: 15 }, 0, sofa, walls, 10, SCALE, 0))).toEqual([300, 10, 90]);
    expect(spot(snapFurniture({ x: 300, y: -65 }, 0, sofa, walls, 10, SCALE, 0))).toEqual([300, -10, -90]);
  });
  it('goes into a corner', () => {
    const corner = [wall([0, 0], [600, 0]), { ...wall([0, 0], [0, 600]), id: 'v' }];
    expect(spot(snapFurniture({ x: 125, y: 65 }, 0, sofa, corner, 12, SCALE, 0))).toEqual([120, 10, 90]);
  });
  it('follows a slanted wall', () => {
    const s = snapFurniture({ x: 160, y: 250 }, 0, sofa, [wall([0, 0], [400, 400])], 30, SCALE, 0);
    expect(s.rot).toBeCloseTo(135);
    expect(Math.abs(s.y - s.x) / Math.SQRT2).toBeCloseTo(10);
  });
  it('leaves it where it is without reach, and turns it by quarters', () => {
    const s = snapFurniture({ x: 300, y: 70 }, 30, sofa, walls, 0, SCALE);
    expect(spot({ ...middleOf(s, sofa, SCALE), rot: s.rot })).toEqual([300, 70, 30]);
    expect(snapFurniture({ x: 300, y: 130 }, 0, sofa, walls, 20, SCALE, 1).rot).toBe(180);
  });
  it('brings a TV to the wall from farther away', () => {
    expect(spot(snapFurniture({ x: 300, y: 60 }, 0, look('tv-wall'), walls, 10, SCALE, 0))).toEqual([300, 10, 90]);
  });
  it('always puts a TV on a wall, however far away and without reach', () => {
    expect(spot(snapFurniture({ x: 300, y: 350 }, 0, look('tv-wall'), walls, 0, SCALE, 0))).toEqual([300, 10, 90]);
  });
  it('turns to any whole degree around its middle, and to straight when that is close', () => {
    const was = at(300, 10);
    const to = (angle: number, exact = false) => {
      const m = middleOf(was, sofa, SCALE);
      const a = (angle * Math.PI) / 180;
      return pullFront(was, sofa, { x: m.x + Math.cos(a) * 200, y: m.y + Math.sin(a) * 200 }, SCALE, exact);
    };
    expect([to(37.2).rot, to(47).rot, to(47, true).rot, to(-88).rot]).toEqual([37, 45, 47, -90]);
    expect(middleOf(to(37.2), sofa, SCALE)).toMatchObject({ x: expect.closeTo(300), y: expect.closeTo(57.5) });
  });
  it('keeps the edges of a round table off the wall, at any angle', () => {
    expect(spot(snapFurniture({ x: 300, y: 55 }, 45, look('coffee-round'), walls, 10, SCALE))).toEqual([300, 50, 45]);
  });
  it('turns around the middle', () => {
    const t = turned(at(300, 10), 270, sofa, SCALE);
    expect(t.rot).toBe(-90);
    expect(middleOf(t, sofa, SCALE)).toMatchObject({ x: expect.closeTo(300), y: expect.closeTo(57.5) });
  });
});

describe('a kitchen', () => {
  const boxes = (l: Look) => l.model.parts(l.values).map((p) => ({ b: extent(p.rings.flatMap((r) => r.outline)), z: [p.rings[0].z, p.rings[p.rings.length - 1].z], p }));
  const sides = (l: Look) => l.model.fields.flatMap((f) => (f.kind === 'run' && (!f.when || f.when(l.values)) ? [{ key: f.key, ...f.view(l.values) }] : []));
  const KITCHENS = [['kitchen-straight', {}, 1], ['kitchen-corner', {}, 2], ['kitchen-corner', { side: 'right' }, 2], ['kitchen-u', {}, 3]] as const;
  it.each(KITCHENS)('starts with sections that fit, and as many sides as it has: %s %o', (id, values, count) => {
    const all = sides(look(id, values));
    expect(all.length).toBe(count);
    for (const { laid } of all) expect([laid.over.lower, laid.over.upper, laid.free]).toEqual([0, 0, 0]);
  });
  it.each(KITCHENS)('has worktops that cover it without lying on each other: %s %o', (id, values) => {
    for (const more of [{}, { corner: 'blind' }, { depth: 0.9, cornerSize: 0.75 }, { long: 3.4, longRight: 2 }] as FurnitureValues[]) {
      const l = look(id, { ...values, ...more });
      const tops = boxes(l).filter(({ p, z }) => p.plan === 'body' && (Math.abs(z[1] - 0.9) < 1e-9 || z[1] > 2)).map(({ b }) => b);
      tops.forEach((a, i) => tops.slice(i + 1).forEach((b) => expect(Math.min(a[1], b[1]) - Math.max(a[0], b[0]) < 1e-6 || Math.min(a[3], b[3]) - Math.max(a[2], b[2]) < 1e-6).toBe(true)));
      const { width, depth: long } = l.model.size(l.values);
      const d = l.values.depth as number;
      const covered = tops.reduce((sum, [a, b, c, e]) => sum + (b - a) * (e - c), 0);
      const legs = id === 'kitchen-straight' ? [] : id === 'kitchen-u' ? [l.values.long, l.values.longRight] : [long];
      expect(covered).toBeCloseTo(width * d + (legs as number[]).reduce((sum, x) => sum + (x - d) * d, 0), 5);
    }
  });
  it('comes forward on the side that is chosen', () => {
    for (const [side, sign] of [['left', -1], ['right', 1]] as const) {
      const far = boxes(look('kitchen-corner', { side })).filter(({ b }) => b[2] > 1);
      expect(far.length).toBeGreaterThan(5);
      expect(far.every(({ b }) => b[0] * sign > 0 && b[1] * sign > 0)).toBe(true);
    }
  });
  it('has sides from left to right as seen from in front of each', () => {
    const run = [{ tall: { kind: 'panel', width: 0.3 } }, { lower: [{ kind: 'doors' }], upper: [{ kind: 'empty' }] }];
    const at = (key: string) => { const l = look('kitchen-u', { [key]: run, ...Object.fromEntries(['left', 'back', 'right'].filter((k) => k !== key).map((k) => [k, run.slice(1)])) }); return boxes(l).find(({ z }) => z[1] > 2 && z[0] === 0)!.b; };
    // Left begins at its front end, back in the left corner, and right at the back.
    expect(at('left')[3]).toBeCloseTo(2.5);
    expect(at('back')[0]).toBeCloseTo(-1.6 + 0.9);
    expect(at('right')[2]).toBeCloseTo(0.9);
  });
  it('gets longer on the side that is pulled, and the longer one of two', () => {
    const was = at(300, 10);
    const pull = (id: string, side: 'front' | 'right', p: Pt, values = {}) => pullSide(was, look(id, values), side, p, SCALE).values;
    expect(pull('kitchen-straight', 'front', { x: 300, y: 90 }).depth).toBe(0.8);
    expect(pull('kitchen-corner', 'front', { x: 300, y: 310 }).long).toBe(3);
    expect(pull('kitchen-u', 'front', { x: 300, y: 410 }, { longRight: 3 })).toMatchObject({ long: 2.5, longRight: 4 });
    expect(pull('kitchen-u', 'front', { x: 300, y: 410 }, { long: 3 })).toMatchObject({ long: 4, longRight: 2.5 });
  });
  it('always leaves room between and beside corners', () => {
    expect(look('kitchen-u', { width: 0, depth: 0.9, cornerSize: 0.8, long: 1, longRight: 1 }).values).toMatchObject({ cornerSize: 1.1, width: 2.5, long: 1.4, longRight: 1.4 });
  });
  it('leaves room to stand in, on every side', () => {
    const world = walkWorld(furniturePrisms(at(0, 0), look('kitchen-u'), SCALE), [], [], null);
    expect(walkBy(world, { x: 0, y: 3 }, { x: 0, y: -1.5 }).y).toBeLessThan(1.6);
    expect(walkBy(world, { x: 0, y: 3 }, { x: 0, y: -3 }).y).toBeGreaterThan(0.62);
  });
  it('is closed up to the ceiling only where it has fronts', () => {
    const l = look('kitchen-straight', { closed: true, back: [{ tall: { kind: 'freestanding', width: 0.6 } }, { lower: [{ kind: 'doors' }], upper: [{ kind: 'doors', width: 1 }, { kind: 'hood', width: 0.6, values: { style: 'chimney' } }, { kind: 'empty' }] }] });
    expect(l.model.rise!(l.values, 2.7).map((p) => extent(p.rings[0].outline).slice(0, 2).map((x) => +x.toFixed(3)))).toEqual([[-1, 0]]);
    expect(l.model.rise!({ ...l.values, closed: false }, 2.7)).toEqual([]);
  });
  it.each(['kitchen-straight', 'kitchen-corner', 'kitchen-u'])('can do without uppers, which are as they were when they are back: %s', (id) => {
    const [all, none] = [look(id), look(id, { uppers: false, closed: true, splash: false })];
    // Only what is tall goes on above the tap.
    const fridge = (v: Look) => boxes(v).filter(({ p, z }) => z[1] > 1.3 && p.plan === 'under');
    expect([fridge(all).length > 0, fridge(none).length]).toEqual([true, 0]);
    expect(none.model.rise!(none.values, 2.7).length).toBe(1);
    for (const key of sides(none).map((s) => s.key)) expect(none.values[key]).toEqual(all.values[key]);
    expect(sides(none).every((s) => s.hidden?.includes('upper'))).toBe(true);
  });
  it('has a sink as wide as its cabinet lets it be, or as is set, with one or two bowls', () => {
    /** How wide the sink is, and then its bowls from left to right. */
    const sink = (width: number, values = {}) => boxes(look('kitchen-straight', { width, back: [{ lower: [{ kind: 'sink', values }], upper: [] }] })).filter(({ p }) => p.plan === 'line').map(({ b }) => +(b[1] - b[0]).toFixed(2));
    expect([sink(0.8), sink(1.2), sink(1.6)]).toEqual([[0.74, 0.7], [1.14, 1.1], [1.2, 1.16]]);
    expect([sink(1.2, { size: 'set', sinkWidth: 0.5 })[0], sink(0.8, { size: 'set', sinkWidth: 1.5 })[0]]).toEqual([0.5, 0.74]);
    const [, a, b] = sink(1.2, { bowls: 2 });
    expect(a).toBe(b);
    const [, c, d] = sink(1.2, { bowls: 2, larger: 'left' });
    expect(c).toBeGreaterThan(d * 1.5);
    expect(sink(1.2, { bowls: 2, larger: 'right' })).toEqual([1.14, d, c]);
  });
  it('has sinks that one can look into, on every side and on islands', () => {
    /** What one sees from right above p. */
    const seen = (l: Look, x: number, y: number) => {
      const hits = l.model.parts(l.values).flatMap((part) => trianglesIn(part).flatMap(([a, b, c]) => {
        const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if (Math.abs(area) < 1e-12) return [];
        const s = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / area;
        const t = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / area;
        return s < 0 || t < 0 || s + t > 1 ? [] : [a.z + (b.z - a.z) * s + (c.z - a.z) * t];
      }));
      return Math.max(...hits);
    };
    const run = [{ lower: [{ kind: 'sink', width: 1.2, values: { bowls: 2 } }, { kind: 'doors' }], upper: [] }];
    for (const [id, key, values] of [['kitchen-straight', 'back', {}], ['kitchen-u', 'left', {}], ['kitchen-u', 'right', {}], ['kitchen-island', 'main', { behind: 'units' }], ['kitchen-island', 'rear', { behind: 'units' }]] as const) {
      const l = look(id, { uppers: false, ...values, ...Object.fromEntries(['back', 'left', 'right', 'main', 'rear'].map((k) => [k, k === key ? run : [{ lower: [{ kind: 'doors' }], upper: [] }]])) });
      const bowls = boxes(l).filter(({ p }) => p.plan === 'line').slice(-2).map(({ b }) => b);
      expect(bowls.length).toBe(2);
      for (const [x1, x2, y1, y2] of bowls) {
        // Beside the drain, and away from the tap.
        for (const at of [0.2, 0.8]) expect(seen(l, x1 + (x2 - x1) * at, y1 + (y2 - y1) * at)).toBeCloseTo(0.9 - 0.19);
        // Its edge lies on the worktop all around; the tap can be over one side.
        const [x, y] = [x1 + (x2 - x1) * 0.2, y1 + (y2 - y1) * 0.2];
        const edges = [seen(l, x1 - 0.005, y), seen(l, x2 + 0.005, y), seen(l, x, y1 - 0.005), seen(l, x, y2 + 0.005)];
        expect(edges.filter((z) => Math.abs(z - 0.903) < 1e-6).length).toBeGreaterThanOrEqual(3);
        expect(Math.min(...edges)).toBeCloseTo(0.903);
      }
    }
  });
  it('has a tall cupboard whose doors can be split where those of a fridge are, or elsewhere', () => {
    const DOOR = '#123456';
    /** From where to where its doors go up. */
    const fronts = (kind: string, values = {}) => [...new Set(boxes(look('kitchen-straight', { width: 1, tallFront: DOOR, back: [{ tall: { kind, width: 1, values } }] }))
      .filter(({ p, b, z }) => p.color === DOOR && b[2] > 0.5 && z[1] - z[0] > 0.1).map(({ z }) => z.map((x) => x.toFixed(3)).join('-')))];
    expect(fronts('pantry').length).toBe(1);
    expect(fronts('pantry', { split: 'two' })).toEqual(fronts('fridge'));
    expect(fronts('pantry', { split: 'two', line: 1.2 })[0]).toBe('0.102-1.198');
    // There is always some of both.
    expect(fronts('pantry', { split: 'two', line: 2 }).length).toBe(2);
    expect(fronts('pantry', { split: 'two', line: 5 }).length).toBe(2);
  });
  it('as an island, has what is chosen behind it', () => {
    const behind = (kind: string) => look('kitchen-island', { behind: kind, depth: 0.6 });
    expect(['panel', 'units', 'seats'].map((x) => [behind(x).values.depth, sides(behind(x)).length])).toEqual([[0.6, 1], [1.1, 2], [0.85, 1]]);
    // Nothing is below the worktop where people sit.
    const low = boxes(behind('seats')).filter(({ z }) => z[1] < 0.87).map(({ b }) => b[2]);
    expect(Math.min(...low)).toBeCloseTo(-0.425 + 0.3);
  });
});

describe('an island with seats', () => {
  /** How far what is below the worktop is from its edges: left, right, behind, and in front. */
  const free = (values: FurnitureValues) => {
    const l = look('kitchen-island', { handles: 'none', overhang: 0.35, width: 2.4, depth: 1.3, ...values });
    const all = l.model.parts(l.values).filter((p) => p.rings[p.rings.length - 1].z < 0.87).flatMap((p) => p.rings.flatMap((r) => r.outline));
    const { width, depth } = l.model.size(l.values);
    const [a, b, c, d] = extent(all);
    return [a + width / 2, width / 2 - b, c + depth / 2, depth / 2 - d].map((x) => +x.toFixed(2));
  };
  it('has room for them behind it and at each end, in any combination', () => {
    expect(free({ behind: 'panel' })).toEqual([0, 0, 0.02, 0.03]);
    expect(free({ behind: 'seats' })).toEqual([0, 0, 0.35, 0.03]);
    expect(free({ behind: 'panel', seatsLeft: true })).toEqual([0.35, 0, 0.02, 0.03]);
    expect(free({ behind: 'seats', seatsLeft: true, seatsRight: true })).toEqual([0.35, 0.35, 0.35, 0.03]);
    expect(free({ behind: 'units', seatsRight: true })).toEqual([0, 0.35, 0.03, 0.03]);
  });
  it('keeps the worktop off the floor where they are', () => {
    const ends = (values: FurnitureValues) => { const l = look('kitchen-island', { ends: true, top: '#abcdef', ...values }); return l.model.parts(l.values).filter((p) => p.color === '#abcdef' && p.rings[0].z === 0).map((p) => Math.sign(p.rings[0].outline[0].x)); };
    expect([ends({}), ends({ seatsLeft: true }), ends({ seatsLeft: true, seatsRight: true })]).toEqual([[-1, 1], [1], []]);
  });
  it('always has sections between them', () => {
    expect(look('kitchen-island', { width: 0.6, seatsLeft: true, seatsRight: true, overhang: 0.5 }).values.width).toBe(1.44);
  });
});

describe('a hood over an island', () => {
  const HOB = [{ lower: [{ kind: 'doors', width: 0.5 }, { kind: 'hob', width: 0.6 }, { kind: 'drawers' }], upper: [] }];
  const hood = (values: FurnitureValues = {}) => look('kitchen-island', { main: HOB, hood: true, width: 2.4, ...values });
  const middle = (points: Pt[]) => { const [a, b, c, d] = extent(points); return [(a + b) / 2, (c + d) / 2]; };
  /** The middles of its hobs, each of which is the lowest black plate on the worktop. */
  const plates = (l: Look) => l.model.parts(l.values).filter((p) => p.color === '#17191a' && p.plan === 'line').map((p) => middle(p.rings[0].outline));
  it('hangs from the ceiling over every hob, wherever that is', () => {
    for (const values of [{}, { seatsLeft: true }, { behind: 'panel' }, { behind: 'units' }, { behind: 'units', rear: HOB, seatsRight: true }] as FurnitureValues[]) {
      const l = hood(values);
      const rise = l.model.rise!(l.values, 2.7);
      const marks = l.model.marks!(l.values);
      expect(plates(l).length).toBe(values.rear ? 2 : 1);
      expect(rise.length).toBe(3 * plates(l).length);
      plates(l).forEach(([x, y], i) => {
        for (const outline of [rise[3 * i].rings[0].outline, rise[3 * i + 2].rings[1].outline, marks[i].outline]) { const at = middle(outline); expect(at[0]).toBeCloseTo(x); expect(at[1]).toBeCloseTo(y); }
        expect(rise[3 * i].rings[0].z).toBeCloseTo(0.9 + 0.7);
        expect(rise[3 * i + 2].rings[1].z).toBe(2.7);
      });
      for (const p of rise) expect(p.rings[1].z).toBeGreaterThan(p.rings[0].z);
    }
  });
  it('is only there when it is wanted, there is a hob, and it fits', () => {
    const count = (l: Look, to = 2.7) => [l.model.rise!(l.values, to).length, l.model.marks!(l.values).length];
    expect(count(hood({ hood: false }))).toEqual([0, 0]);
    expect(count(hood({ main: [{ lower: [{ kind: 'doors' }], upper: [] }] }))).toEqual([0, 0]);
    expect(count(hood(), 1.7)[0]).toBe(0);
    // A hob that is set for the back is not there while something else is.
    expect(count(hood({ main: [{ lower: [{ kind: 'doors' }], upper: [] }], rear: HOB, behind: 'seats' }))).toEqual([0, 0]);
  });
  it('is in pictures as well, and does not change how large the island is', () => {
    const l = hood();
    expect(l.model.rise!(l.values, l.model.size(l.values).height + l.model.begin!(l.values)!).length).toBe(3);
    expect(l.model.size(l.values)).toEqual(l.model.size(hood({ hood: false }).values));
  });
});

describe('following walls', () => {
  const before = [wall([0, 0], [600, 0])];
  const after = [wall([0, -50], [600, -50])];
  const carried = (item: Furniture, l: Look) => carryBacked([item], () => hasBack(l), AGAINST / SCALE, before, after)[0];
  it('takes along a sofa with its back to the wall, but no table, and nothing that stands free', () => {
    expect(carried(at(300, 10), look('sofa-straight'))).toMatchObject({ x: 300, y: -40, rot: 90 });
    expect(carried(at(300, 10), look('coffee-round')).y).toBe(10);
    expect(carried(at(300, 18), look('sofa-straight')).y).toBe(18);
    expect(carried(at(300, 10, 0), look('sofa-straight')).y).toBe(10);
  });
});

describe('resizing', () => {
  it('leaves the side across where it is', () => {
    const sofa = look('sofa-straight');
    const was = at(300, 10, 90);
    for (const [side, p] of [['left', { x: 150, y: 50 }], ['right', { x: 450, y: 50 }], ['front', { x: 300, y: 120 }]] as const) {
      const { values, at: now } = pullSide(was, sofa, side, p, SCALE);
      const [a, b] = [extent(cornersOf(was, sofa, SCALE)), extent(cornersOf(now, { model: sofa.model, values }, SCALE))];
      const moved = { left: 0, right: 1, front: 3 }[side];
      a.forEach((x, i) => (i === moved ? expect(Math.abs(b[i] - x)).toBeGreaterThan(5) : expect(b[i]).toBeCloseTo(x)));
    }
  });
  it('offers no sides for a TV, and no back for a sofa', () => {
    expect(gripsOf(at(0, 0), look('tv-wall'), SCALE)).toEqual([]);
    expect(gripsOf(at(0, 0), look('sofa-straight'), SCALE).map((g) => g.side)).toEqual(['left', 'right', 'front']);
    expect(gripsOf(at(0, 0), look('coffee-oval'), SCALE).length).toBe(4);
  });
});

describe('power', () => {
  const socket = (x: number, y: number, rot: number) => ({ id: 's', kind: 'socket', x, y, rot }) as El;
  const walls = [wall([0, 0], [600, 0])];
  const has = (el: El) => hasSocket(at(300, 10), look('tv-wall'), [el], walls, SCALE);
  it('comes from a socket nearby, on the same side of the wall', () => {
    expect(has(socket(300, 10, 90))).toBe(true);
    expect(has(socket(480, 10, 90))).toBe(true);
    expect(has(socket(560, 10, 90))).toBe(false);
    expect(has(socket(300, -10, -90))).toBe(false);
    expect(has({ ...socket(300, 10, 90), kind: 'switch' })).toBe(false);
  });
});

describe('walking', () => {
  const walk = (item: Furniture, l: Look) => walkBy(walkWorld(furniturePrisms(item, l, SCALE), [], [], null), { x: 0, y: 3 }, { x: 0, y: -4 });
  it('ends at a sofa and at a table', () => {
    expect(walk(at(0, 0), look('sofa-straight')).y).toBeGreaterThan(0.95);
    expect(walk(at(0, 0), look('coffee-round')).y).toBeGreaterThan(0.4);
  });
  it('goes on under what hangs high', () => {
    expect(walk({ ...at(0, 0), lift: 1.9 }, look('tv-wall')).y).toBeCloseTo(-1);
  });
});
