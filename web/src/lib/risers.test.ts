import { describe, expect, it } from 'vitest';
import type { El, Floor, Project } from '../types';
import { boxesOn, connectGenerators, generatorOf, linedUp, mapRisers, placement, putRisers, sourceThrough, supplyFloor, viaRiser, wiredDesign } from './risers';
import { addSummaries, connectOrphans, isSupplied, pickSource, resolveWiring, setSource, summarize, wireLength } from './wiring';

const settings = resolveWiring({ slackPercent: 0, wallDistance: 0, routeCeilingOffset: 0, boxCeilingOffset: 0, mainBoxHeight: 1 });
const el = (id: string, kind: El['kind'], x: number, y: number, more: Partial<El> = {}): El => ({ id, kind, x, y, rot: 0, ...more });
/** 1 plan unit is 1 cm. */
const floor = (id: string, idx: number, elements: El[], more: Partial<Floor> = {}): Floor =>
  ({ id, idx, name: id, ceiling_height: 3, scale: 0.01, design: { walls: [], openings: [], rooms: [], elements, wires: [] }, ...more }) as Floor;
const riser = () => el('r', 'riser', 500, 0);
/** Ground floor with a main box 3 m from the riser; upstairs a socket box 2 m from it. */
function house(): Project {
  const floors = [
    floor('g', 0, [el('m', 'main_box', 800, 0), riser()]),
    floor('u', 1, [riser(), el('b', 'local_box', 300, 0, { boxType: 'sockets' })]),
  ];
  return { floors, settings: { slabThickness: 0.5 } } as Project;
}
const connect = (p: Project) => p.floors.forEach((f) => connectOrphans(f.design, settings, { viaRiser: viaRiser(p, f) }));

describe('placement', () => {
  it('lays a floor on one with another scale, by their matching points', () => {
    const a = floor('a', 0, []);
    const b = floor('b', 1, [], { scale: 0.02 });
    a.design.anchor = { x: 100, y: 200 };
    b.design.anchor = { x: 70, y: 30 };
    const { k, x, y } = placement(a, b);
    expect(k).toBeCloseTo(0.5);
    // The matching points meet, and 2 m to the right stays 2 m.
    expect([x + 100 * k, y + 200 * k]).toEqual([70, 30]);
    expect(x + 300 * k).toBeCloseTo(170);
  });
});

describe('risers', () => {
  it('lead a local box to the main box on another floor, and count the way between floors once', () => {
    const p = house();
    connect(p);
    const [g, u] = p.floors.map((f) => wiredDesign(p, f, settings));
    expect(u.wires).toMatchObject([{ from: 'b', to: 'r', kind: 'feeder', through: { type: 'socket_feeder' } }]);
    expect(g.wires).toMatchObject([{ from: 'r', to: 'm', through: { type: 'socket_feeder', leg: { floor: 'u' } } }]);
    // Upstairs: 2 m to the riser, then from the ceiling (3.5 + 3 m) down to the ceiling below (3 m).
    expect(wireLength(u, u.wires[0], settings, p.floors[1])).toBeCloseTo(2 + 3.5);
    // Below: 3 m to the main box, and 2 m down to its height.
    expect(wireLength(g, g.wires[0], settings, p.floors[0])).toBeCloseTo(3 + 2);
    const all = addSummaries([summarize(g, settings, p.floors[0]), summarize(u, settings, p.floors[1])]);
    expect(all.total).toBeCloseTo(10.5);
    expect(all.lengths.socket_feeder).toBeCloseTo(10.5);
    expect(all.counts).toMatchObject({ riser: 1, main_box: 1, 'local_box:sockets': 1 });
    expect(all.sizes).toHaveLength(1);
    expect(p.floors[0].design.wires).toEqual([]);
  });
  it('work the same for a floor below, and past a floor in between', () => {
    const p = house();
    p.floors.unshift(floor('low', -2, [riser(), el('b2', 'local_box', 500, 100, { boxType: 'lighting' })]), floor('mid', -1, [riser()]));
    p.settings.groundFloor = 'g';
    connect(p);
    const low = wiredDesign(p, p.floors[0], settings);
    // 1 m to the riser, then up two floors of 3.5 m.
    expect(wireLength(low, low.wires[0], settings, p.floors[0])).toBeCloseTo(1 + 7);
    expect(wiredDesign(p, p.floors[1], settings).wires).toEqual([]);
    expect(wiredDesign(p, p.floors[2], settings).wires).toHaveLength(2);
  });
  it('are open while no other floor has a main box', () => {
    const p = house();
    connect(p);
    p.floors[0].design.elements.shift();
    const u = wiredDesign(p, p.floors[1], settings);
    expect(isSupplied(u, 'b')).toBe(false);
    expect(summarize(u, settings, p.floors[1]).unconnected).toBe(1);
  });
  it('feed a second main box, which then feeds its own floor', () => {
    const p = house();
    const [g, u] = p.floors;
    u.design.elements.push(el('m2', 'main_box', 400, 0));
    expect(supplyFloor(p)!.id).toBe('g');
    connect(p);
    expect(u.design.wires.map((w) => [w.from, w.to, w.kind])).toEqual([['b', 'm2', 'feeder'], ['m2', 'r', 'entry']]);
    expect(sourceThrough(p, g, g.design.elements[0], 'r')).toBeNull();
    // With the power entry upstairs, the supply comes from there.
    u.design.elements.push(el('e', 'power_entry', 0, 0));
    expect(supplyFloor(p)!.id).toBe('u');
  });
  it('bring the supply to a main box when the power entry is on another floor', () => {
    const p = house();
    p.floors[1].design.elements.push(el('e', 'power_entry', 0, 0));
    connect(p);
    expect(p.floors[0].design.wires.map((w) => [w.from, w.to, w.kind])).toEqual([['m', 'r', 'entry']]);
    expect(wiredDesign(p, p.floors[1], settings).wires.map((w) => [w.from, w.to])).toEqual([['b', 'r'], ['r', 'e']]);
  });
  it('are chosen for the shortest way, and sockets wait for a box of their own floor', () => {
    const p = house();
    for (const f of p.floors) f.design.elements.push(el('r2', 'riser', 250, 0));
    const [, u] = p.floors;
    expect(viaRiser(p, u)(u.design.elements[1])!.id).toBe('r');
    const s = el('s', 'socket', 0, 0);
    u.design.elements = [...u.design.elements.filter((e) => e.kind === 'riser'), s];
    expect(pickSource(u.design, settings, s, { viaRiser: viaRiser(p, u) })).toBeNull();
    expect(pickSource(u.design, settings, s, { viaRiser: viaRiser(p, u), direct: true })?.kind).toBe('riser');
    expect(setSource(u.design, 's', 'r')).toBeNull();
  });
});

describe('floors', () => {
  it('are lined up by a matching point, whatever their scale', () => {
    const a = floor('a', 0, [riser()]);
    const b = floor('b', 1, [], { scale: 0.02 });
    expect(linedUp(a, b)).toBe(false);
    a.design.anchor = { x: 100, y: 100 };
    b.design.anchor = { x: 1000, y: 1000 };
    expect(linedUp(a, b)).toBe(true);
    const mapped = mapRisers(a, b);
    expect(mapped).toMatchObject([{ id: 'r', x: 1200, y: 950 }]);
    expect(putRisers(b.design, mapped)).toBe(true);
    expect(putRisers(b.design, mapped)).toBe(false);
    expect(putRisers(a.design, mapRisers(b, a))).toBe(false);
  });
  it('that are copies of each other are lined up without one', () => {
    const wall = (id: string) => ({ id, points: [{ x: 0, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 700 }], thickness: [20, 20] });
    const [a, b] = ['a', 'b'].map((id, i) => floor(id, i, []));
    a.design.walls = [wall('1')];
    b.design.walls = [wall('2')];
    expect(linedUp(a, b)).toBe(true);
    b.scale = 0.02;
    expect(linedUp(a, b)).toBe(false);
  });
  it('lose the cables of a riser that is gone', () => {
    const p = house();
    connect(p);
    expect(putRisers(p.floors[1].design, [])).toBe(true);
    expect(p.floors[1].design.wires).toEqual([]);
  });
});

describe('a generator', () => {
  const second = (p: Project, more: El[]) => p.floors[1].design.elements.push(...more);
  it('goes to the main box on its floor that is closest and has none yet', () => {
    const p = house();
    p.floors[0].design.elements.push(el('g1', 'generator', 900, 0), el('m2', 'main_box', 2000, 0));
    expect(connectGenerators(p)).toEqual(['g']);
    expect(connectGenerators(p)).toEqual([]);
    p.floors[0].design.elements.push(el('g2', 'generator', 800, 0));
    connectGenerators(p);
    expect(boxesOn(p, 'g1').map((s) => s.el.id)).toEqual(['m']);
    expect(boxesOn(p, 'g2').map((s) => s.el.id)).toEqual(['m2']);
  });
  it('reaches a main box on another floor through a riser, with its own type of cable', () => {
    const p = house();
    second(p, [el('g1', 'generator', 500, 200)]);
    connect(p);
    expect(connectGenerators(p)).toEqual(['g']);
    const [g, u] = p.floors;
    expect(generatorOf(p, g, g.design.elements[0])).toMatchObject({ floor: { id: 'u' }, el: { id: 'g1' } });
    expect(wiredDesign(p, g, settings).wires.find((w) => w.from === 'm')).toMatchObject({ to: 'r', through: { type: 'generator' } });
    expect(wiredDesign(p, u, settings).wires.find((w) => w.to === 'g1')).toMatchObject({ from: 'r', through: { type: 'generator' } });
  });
  it('and a power entry can come through the same riser', () => {
    const p = house();
    second(p, [el('g1', 'generator', 500, 200), el('e', 'power_entry', 500, 300)]);
    connect(p);
    connectGenerators(p);
    const ends = wiredDesign(p, p.floors[1], settings).wires.filter((w) => w.through?.leg).map((w) => [w.kind, w.to]);
    expect(ends.sort()).toEqual([['entry', 'e'], ['generator', 'g1']]);
  });
});
