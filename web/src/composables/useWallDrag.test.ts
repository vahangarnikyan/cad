import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { computed, ref } from 'vue';
import { buildJoints, type Part } from '../lib/walls/joints';
import { useEditor } from '../stores/editor';
import type { LoadedProject, Pt, Wall } from '../types';
import { useWallDrag } from './useWallDrag';

const wall = (id: string, thickness: number, ...points: [number, number][]): Wall => ({ id, points: points.map(([x, y]) => ({ x, y })), thickness: points.slice(1).map(() => thickness) });
const event = (x: number, y: number, keys = {}) => ({ clientX: x, clientY: y, shiftKey: false, altKey: false, ...keys }) as PointerEvent;

beforeEach(() => setActivePinia(createPinia()));

/** Selects wall w. Screen pixels are plan units here. */
function setup(walls: Wall[], { reach = 12, align = 8, visible = (_: Pt): boolean => true } = {}) {
  const ed = useEditor();
  const design = { walls, openings: [], rooms: [], separators: [], elements: [], wires: [] };
  ed.project = { id: 'p', editable: true, name: '', settings: {}, floors: [{ id: 'f', name: '', design }] } as unknown as LoadedProject;
  ed.activeFloorId = 'f';
  ed.selection = { type: 'wall', id: 'w' };
  const joints = computed(() => buildJoints(ed.design!.walls));
  const drag = useWallDrag({ joints, upp: ref(1), reach: ref(reach), alignReach: ref(align), visible });
  const at = (id: string, idx: number, part: Part) => joints.value.contacts.find((c) => c.id === id && c.idx === idx && c.part === part)!.p;
  const grab = (idx: number, part: Part) => drag.start({ ...at('w', idx, part) }, event(-999, -999));
  const to = (x: number, y: number, keys = {}) => drag.move({ x, y }, event(x, y, keys));
  return { drag, at, grab, to };
}

/** A short wall end on the left, and the end of a long, slightly slanted wall far to the right of it. */
const hallway = () => [wall('left', 40, [0, 300], [0, 0], [150, 0]), wall('w', 30, [600, -40], [1100, 10])];

describe('lining up a dragged point', () => {
  it.each(['l', 'm', 'r'] as const)('puts handle %s exactly level with a far corner', (part) => {
    const { drag, at, grab, to } = setup(hallway());
    grab(0, part);
    to(580, -25);
    expect(at('w', 0, part).y).toBeCloseTo(-20, 3);
    expect(at('w', 0, part).x).toBeCloseTo(580, 3);
    expect(drag.guides.value).toHaveLength(1);
    expect(drag.guides.value[0].to).toEqual({ x: 150, y: -20 });
  });
  it('lines up both ways at once', () => {
    const { drag, at, grab, to } = setup([...hallway(), wall('top', 40, [500, -900], [500, -700])]);
    grab(0, 'l');
    to(524, -23);
    expect(at('w', 0, 'l').x).toBeCloseTo(520, 3);
    expect(at('w', 0, 'l').y).toBeCloseTo(-20, 3);
    expect(drag.guides.value).toHaveLength(2);
  });
  it.each([
    ['with Shift', {}, { shiftKey: true }, -25],
    ['when off', { align: 0 }, {}, -25],
    ['out of reach', {}, {}, -30],
    ['for points off screen', { visible: (p: Pt) => p.x > 200 }, {}, -25],
  ])('does nothing %s', (_, opts, keys, y) => {
    const { drag, at, grab, to } = setup(hallway(), opts);
    grab(0, 'm');
    to(580, y, keys);
    expect(at('w', 0, 'm').y).toBe(y);
    expect(drag.guides.value).toEqual([]);
  });
  it('works with the other snapping off', () => {
    const { at, grab, to } = setup(hallway(), { reach: 0 });
    grab(0, 'm');
    to(580, -25);
    expect(at('w', 0, 'm').y).toBe(-20);
  });
  it.each([[-14, -12], [-18, -20]])('takes the smaller shift when its own neighbour is nearly level too (from %i)', (y, end) => {
    const { at, grab, to } = setup([wall('left', 40, [0, 300], [0, 0], [150, 0]), wall('w', 30, [600, -40], [1100, -12])]);
    grab(0, 'm');
    to(580, y);
    expect(at('w', 0, 'm').y).toBe(end);
  });
  it('joins a nearby point first', () => {
    const { drag, at, grab, to } = setup(hallway());
    grab(0, 'm');
    to(155, -4);
    expect(at('w', 0, 'm')).toEqual({ x: 150, y: 0 });
    expect(drag.guides.value).toEqual([]);
    expect(drag.state.value).toBe('snapped');
  });
  it.each(['l', 'm', 'r'] as const)('stops along the wall it rests on (handle %s)', (part) => {
    const { drag, at, grab, to } = setup([wall('host', 40, [500, -300], [500, 300]), wall('left', 40, [0, 300], [0, 100], [150, 100]), wall('w', 30, [500, 0], [1000, -60])]);
    grab(0, part);
    to(500, 84);
    expect(at('w', 0, 'm').x).toBeCloseTo(500, 6);
    expect(at('w', 0, part).y).toBeCloseTo(80, 2);
    expect(drag.guides.value).toHaveLength(1);
    expect(drag.state.value).toBe('resting');
  });
  it('ignores corners that only turn along with the drag', () => {
    const { drag, grab, to } = setup([wall('w', 30, [0, 0], [500, 40])]);
    grab(0, 'l');
    to(0, 52);
    expect(drag.guides.value).toEqual([]);
  });
  it('clears the lines on Alt and at the end', () => {
    const { drag, grab, to } = setup(hallway());
    grab(0, 'm');
    to(580, -25);
    to(580, -25, { altKey: true });
    expect(drag.guides.value).toEqual([]);
    to(580, -25);
    expect(drag.guides.value).toHaveLength(1);
    drag.end();
    expect(drag.guides.value).toEqual([]);
  });
});

describe('squaring up a corner of a closed outline', () => {
  const room = () => [wall('w', 20, [900, 480], [900, 830], [430, 830], [430, 430], [900, 480])];
  // The first corner is also the last: its neighbours are at both ends of the list.
  it.each([
    [0, 'm', 900, 430],
    [0, 'l', 900, 430],
    [0, 'r', 900, 430],
    [3, 'm', 430, 480],
  ] as const)('levels corner %i, held by %s, with both neighbours', (idx, part, x, y) => {
    const { at, grab, to } = setup(room());
    const [m, held] = [at('w', idx, 'm'), at('w', idx, part)];
    grab(idx, part);
    to(x + 3 + held.x - m.x, y + 4 + held.y - m.y);
    expect(at('w', idx, 'm').x).toBeCloseTo(x, 3);
    expect(at('w', idx, 'm').y).toBeCloseTo(y, 3);
  });
  it('leaves it where it is put with Shift', () => {
    const { at, grab, to } = setup(room());
    grab(0, 'm');
    to(903, 434, { shiftKey: true });
    expect(at('w', 0, 'm')).toEqual({ x: 903, y: 434 });
  });
});
