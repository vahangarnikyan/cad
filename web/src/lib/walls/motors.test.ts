import { describe, expect, it } from 'vitest';
import type { El, Floor, FloorDesign, Opening, Project } from '../../types';
import { circuitsOf, panelDevices, panelOf } from '../panel';
import { viaRiser, sourceThrough } from '../risers';
import { byId, cableType, elementHeight, isSupplied, pickSource, resolveWiring, setSource, summarize, supplyWire } from '../wiring';
import { motorInside, syncMotors } from './motors';
import { carryOpenings } from './openings';

const settings = resolveWiring();
const el = (id: string, kind: El['kind'], x = 0, y = 0, more: Partial<El> = {}): El => ({ id, kind, x, y, rot: 0, ...more });
const door = (more: Partial<Opening> = {}): Opening => ({ id: 'd', type: 'roller', wall: 'w', seg: 0, pos: 300, width: 200, ...more });
const design = (elements: El[] = [], more: Partial<Opening> = {}): FloorDesign => ({
  walls: [{ id: 'w', points: [{ x: 0, y: 0 }, { x: 600, y: 0 }], thickness: [20] }],
  openings: [door(more)], rooms: [], elements, wires: [],
});
const floor = (id: string, idx: number, d: FloorDesign) => ({ id, idx, name: id, ceiling_height: 3, scale: 0.01, design: d }) as Floor;
const motors = (d: FloorDesign) => d.elements.filter((e) => e.kind === 'roller_motor');
const at = (d: FloorDesign) => motors(d).map((m) => [Math.round(m.x), Math.round(m.y), Math.round(m.rot)]);

describe('motors of roller doors', () => {
  it('sit on the wall at the end and side that the door says', () => {
    const d = design();
    expect(syncMotors(d)).toHaveLength(1);
    expect(at(d)).toEqual([[200, 10, 90]]);
    Object.assign(d.openings[0], { flipSide: true, flipHinge: true });
    expect(syncMotors(d)).toEqual([]);
    expect(at(d)).toEqual([[400, -10, -90]]);
  });
  it('follow their door and keep their id and cable', () => {
    const d = design([el('m', 'main_box')]);
    const [motor] = syncMotors(d);
    setSource(d, motor.id, 'm');
    const wire = supplyWire(d, motor.id);
    d.openings[0].pos = 400;
    d.walls[0].points = [{ x: 0, y: 50 }, { x: 600, y: 50 }];
    syncMotors(d);
    expect(at(d)).toEqual([[300, 60, 90]]);
    expect(motors(d)[0].id).toBe(motor.id);
    expect(supplyWire(d, motor.id)).toBe(wire);
  });
  it('go with their cable when the door does, is moved by hand or becomes another kind', () => {
    for (const change of [(d: FloorDesign) => (d.openings = []), (d: FloorDesign) => (d.openings[0].manual = true), (d: FloorDesign) => (d.openings[0].type = 'door')]) {
      const d = design([el('m', 'main_box')]);
      setSource(d, syncMotors(d)[0].id, 'm');
      change(d);
      syncMotors(d);
      expect([d.elements.map((e) => e.id), d.wires]).toEqual([['m'], []]);
    }
  });
  it('are only there for roller doors', () => {
    const d = design([], { type: 'window' });
    expect([syncMotors(d), d.elements]).toEqual([[], []]);
  });
  it('are put indoors when one side is', () => {
    const { walls } = design();
    expect(motorInside(door(), walls, (m) => m.y < 0).flipSide).toBe(true);
    expect(motorInside(door({ flipSide: true }), walls, (m) => m.y > 0).flipSide).toBe(false);
    expect(motorInside(door({ flipSide: true }), walls, () => true).flipSide).toBe(true);
  });
  it('stay on the same side when the wall is reversed', () => {
    const d = design();
    syncMotors(d);
    const was = at(d);
    const walls = [{ ...d.walls[0], points: [...d.walls[0].points].reverse() }];
    d.openings = carryOpenings(d.openings, d.walls, walls, (id, idx) => ({ id, idx, flipped: true }));
    d.walls = walls;
    syncMotors(d);
    expect(at(d)).toEqual(was);
  });
});

describe('wiring of roller doors', () => {
  it('goes straight to the main box, past a socket box that is nearer', () => {
    const d = design([el('m', 'main_box', 600), el('S', 'local_box', 210, 10, { boxType: 'sockets' }), el('L', 'local_box', 0, 0, { boxType: 'lighting' })]);
    const [motor] = syncMotors(d);
    expect(pickSource(d, settings, motor)?.id).toBe('m');
    expect(setSource(d, motor.id, 'L')).toMatch(/cannot be fed/);
    expect(setSource(d, motor.id, 'S')).toBeNull();
    expect(setSource(d, motor.id, 'm')).toBeNull();
    expect(cableType(d, supplyWire(d, motor.id)!)).toBe('motor');
    const sum = summarize(d, settings, floor('g', 0, d));
    expect(sum.counts.roller_motor).toBe(1);
    expect(sum.lengths.motor).toBeGreaterThan(0);
  });
  it('starts at the top of the door', () => {
    const d = design();
    const [motor] = syncMotors(d);
    expect(elementHeight(motor, settings, floor('g', 0, d))).toBe(2.2);
    d.openings[0].height = 2.6;
    expect(elementHeight(motor, settings, floor('g', 0, d))).toBe(2.6);
  });
  it('waits for a main box', () => {
    const d = design();
    const [motor] = syncMotors(d);
    expect([pickSource(d, settings, motor), isSupplied(d, motor.id)]).toEqual([null, false]);
  });
  it('goes through a riser to a main box on another floor', () => {
    const riser = () => el('r', 'riser', 500, 100);
    const up = floor('u', 1, design([riser()]));
    const p = { floors: [floor('g', 0, { ...design([el('m', 'main_box'), riser()]), openings: [] }), up], settings: {} } as unknown as Project;
    const [motor] = syncMotors(up.design);
    expect(pickSource(up.design, settings, motor, { viaRiser: viaRiser(p, up) })?.id).toBe('r');
    expect(sourceThrough(p, up, motor, 'r')?.el.id).toBe('m');
  });
  it('has a breaker of its own, behind the RCD of the sockets', () => {
    const d = design([el('m', 'main_box'), el('s', 'socket'), el('l', 'light')]);
    const [motor] = syncMotors(d);
    for (const id of ['s', 'l', motor.id]) expect(setSource(d, id, 'm')).toBeNull();
    const g = floor('g', 0, d);
    const circuits = circuitsOf({ floors: [g], settings: {} } as unknown as Project, g, 'm', settings);
    expect(circuits.map((c) => [c.id, c.name, c.type])).toContainEqual([motor.id, 'Roller door 1', 'motor']);
    const devices = panelDevices(circuits, panelOf(byId(d, 'm')!), 10);
    const breaker = (id: string) => devices.find((x) => x.kind === 'breaker' && x.id === id)!;
    expect(breaker(motor.id).rating).toBe(16);
    expect(breaker(motor.id).group).toBe(breaker('s').group);
    expect(breaker(motor.id).group).not.toBe(breaker('l').group);
    expect(devices.find((x) => x.id === breaker(motor.id).group)!.label).toBe('Socket 1 + Roller door 1');
  });
  it('is named after its area', () => {
    const d = design([el('m', 'main_box')]);
    d.walls = [{ id: 'w', points: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: 0, y: 400 }, { x: 0, y: 0 }], thickness: [20, 20, 20, 20] }];
    d.rooms = [{ id: 'room', name: 'Garage', x: 300, y: 200 }];
    setSource(d, syncMotors(d)[0].id, 'm');
    const g = floor('g', 0, d);
    expect(circuitsOf({ floors: [g], settings: {} } as unknown as Project, g, 'm', settings).map((c) => c.name)).toEqual(['Garage roller door']);
  });
});
