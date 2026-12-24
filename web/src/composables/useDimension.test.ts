import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computed, ref } from 'vue';
import { layoutDimension } from '../lib/dimensions';
import { buildJoints } from '../lib/walls/joints';
import { placeOpenings } from '../lib/walls/openings';
import { snapSeparator } from '../lib/walls/separators';
import { useEditor } from '../stores/editor';
import type { Dimension, LoadedProject, Opening, Pt, Wall } from '../types';
import { useDimensionDrag } from './useDimensionDrag';
import { useDimensionTool } from './useDimensionTool';
import { useOpeningDrag } from './useOpeningDrag';
import { useSeparatorDrag } from './useSeparatorDrag';
import { useWallDrag } from './useWallDrag';

const event = (x: number, y: number, keys = {}) => ({ clientX: x, clientY: y, shiftKey: false, altKey: false, ...keys }) as PointerEvent;
const wall = (id: string, a: [number, number], b: [number, number]): Wall => ({ id, points: [a, b].map(([x, y]) => ({ x, y })), thickness: [10] });

beforeEach(() => {
  setActivePinia(createPinia());
  // Saving waits for a timer that never ends here.
  vi.stubGlobal('window', { setTimeout: () => 0 });
});

/** Screen pixels are plan units here. */
function setup(dimensions: Dimension[] = []) {
  const ed = useEditor();
  const openings: Opening[] = [{ id: 'o', type: 'door', wall: 'w', seg: 0, pos: 100, width: 40 }];
  const design = { walls: [wall('w', [0, 0], [400, 0])], openings, rooms: [], separators: [{ id: 's', points: [{ x: 50, y: 200 }, { x: 50, y: 400 }] }], dimensions, elements: [], wires: [] };
  ed.project = { id: 'p', editable: true, name: '', settings: {}, floors: [{ id: 'f', name: '', scale: 1, design }] } as unknown as LoadedProject;
  ed.activeFloorId = 'f';
  const snapTo = (p: Pt, from: Pt | null) => snapSeparator(p, ed.design!.walls, ed.design!.separators!, from ? [from] : [], 8);
  const o = { snapTo, upp: ref(1), reach: ref(8), margin: ref(12) };
  const only = () => ed.design!.dimensions![0];
  return { ed, o, only };
}
const slanted: Dimension = { id: 'd', a: { x: 100, y: 600 }, b: { x: 300, y: 700 }, dir: 'x', off: -100 };

describe('the Dimension tool', () => {
  function tool() {
    const s = setup();
    s.ed.setTool('dimension');
    const [hover, shiftDown, altDown] = [ref<Pt | null>(null), ref(false), ref(false)];
    const t = useDimensionTool({ ...s.o, hover, shiftDown, altDown });
    const move = (x: number, y: number) => (hover.value = { x, y });
    const click = (x: number, y: number) => (move(x, y), t.click({ x, y }));
    return { ...s, ...t, move, clickAt: click, shiftDown };
  }
  it('takes two points and a place for the line, with a preview', () => {
    const t = tool();
    t.move(2, 7);
    expect(t.target.value).toEqual({ x: 0, y: 5 });
    t.clickAt(2, 7);
    t.clickAt(398, 6);
    t.move(200, 60);
    expect(layoutDimension(t.preview.value!).level).toBe(60);
    expect(t.ed.design!.dimensions).toEqual([]);
    t.clickAt(200, 70);
    expect(layoutDimension(t.only())).toMatchObject({ dir: 'x', length: 400, level: 70 });
    expect(t.start.value).toBeNull();
    t.ed.undo();
    expect(t.ed.design!.dimensions).toEqual([]);
  });
  it('is not finished by a double-click on the second point', () => {
    const t = tool();
    t.clickAt(100, 600);
    t.clickAt(300, 700);
    t.clickAt(300, 700);
    expect(t.ed.design!.dimensions).toEqual([]);
    expect(t.second.value).not.toBeNull();
  });
  it('keeps the direction with Shift', () => {
    const t = tool();
    t.clickAt(100, 600);
    t.clickAt(300, 700);
    t.move(200, 650);
    expect(t.preview.value!.dir).toBe('slant');
    t.shiftDown.value = true;
    t.move(200, 500);
    expect(t.preview.value!.dir).toBe('slant');
    t.shiftDown.value = false;
    expect(t.preview.value!.dir).toBe('x');
  });
});

describe('dragging a dimension', () => {
  it('moves the line by its number without a jump, and turns it', () => {
    const { ed, o, only } = setup([slanted]);
    const drag = useDimensionDrag(o);
    drag.start('d', { x: 200, y: 540 }, event(200, 540));
    drag.move({ x: 230, y: 520 }, event(230, 520));
    expect(layoutDimension(only())).toMatchObject({ dir: 'x', level: 530 });
    drag.move({ x: 420, y: 650 }, event(420, 650));
    expect(layoutDimension(only())).toMatchObject({ dir: 'y', level: 420, length: 100 });
    drag.end();
    ed.endGesture();
    ed.undo();
    expect(only()).toEqual(slanted);
  });
  it('does not turn a line that was pulled far out as soon as it is touched', () => {
    const { o, only } = setup([{ ...slanted, dir: 'slant', off: -200 }]);
    const { mid } = layoutDimension(only());
    const drag = useDimensionDrag(o);
    drag.start('d', mid, event(mid.x, mid.y));
    drag.move({ x: mid.x, y: mid.y - 10 }, event(mid.x, mid.y - 10));
    expect(only().dir).toBe('slant');
    drag.move({ x: 200, y: 650 }, event(200, 650));
    drag.move({ x: 200, y: 500 }, event(200, 500));
    expect(only().dir).toBe('x');
  });
  it('moves a point, which snaps', () => {
    const { ed, o, only } = setup([slanted]);
    ed.selection = { type: 'dimension', id: 'd' };
    const drag = useDimensionDrag(o);
    drag.start('d', slanted.a, event(100, 600), 'a');
    drag.move({ x: 54, y: 300 }, event(54, 300));
    expect(only().a).toEqual({ x: 50, y: 300 });
    expect(drag.target.value).toEqual({ x: 50, y: 300 });
    expect(layoutDimension(only()).level).toBe(550);
  });
});

describe('dimensions during other drags', () => {
  const level = (a: Pt, b: Pt): Dimension => ({ id: 'd', a, b, dir: 'x', off: 50 });
  it('follow a wall', () => {
    const { ed, only } = setup([level({ x: 0, y: 5 }, { x: 400, y: 5 })]);
    ed.selection = { type: 'wall', id: 'w' };
    const joints = computed(() => buildJoints(ed.design!.walls));
    const drag = useWallDrag({ joints, upp: ref(1), reach: ref(0), alignReach: ref(0), visible: () => true });
    drag.start({ x: 400, y: 0 }, event(400, 0));
    drag.move({ x: 500, y: 0 }, event(500, 0));
    expect(layoutDimension(only()).length).toBeCloseTo(500, 4);
    drag.move({ x: 450, y: 0 }, event(450, 0));
    expect(layoutDimension(only()).length).toBeCloseTo(450, 4);
  });
  it('follow a door and a separator', () => {
    const { ed, only } = setup([level({ x: 0, y: 5 }, { x: 80, y: 5 })]);
    const placed = computed(() => placeOpenings(ed.design!.openings, ed.design!.walls));
    const doors = useOpeningDrag({ placed, scale: ref(0.01) });
    doors.start('o', { x: 100, y: 0 }, event(100, 0));
    for (const x of [150, 220, 200]) doors.move({ x, y: 0 }, event(x, 0));
    expect(only().b.x).toBeCloseTo(180, 4);
    ed.updateOpening('o', { width: 80 });
    expect(only().b.x).toBeCloseTo(160, 4);

    ed.design!.dimensions = [level({ x: 50, y: 200 }, { x: 300, y: 200 })];
    ed.selection = { type: 'separator', id: 's' };
    const separators = useSeparatorDrag({ kind: 'separator', more: () => [], reach: ref(0) });
    separators.start(0, event(50, 200));
    separators.move({ x: 90, y: 210 }, event(90, 210));
    expect(only().a).toEqual({ x: 90, y: 210 });
  });
});

describe('typing in the length of a dimension', () => {
  const between: Dimension = { id: 'd', a: { x: 5, y: 100 }, b: { x: 395, y: 100 }, dir: 'x', off: 20 };
  function room() {
    const s = setup([between]);
    s.ed.design!.walls = [wall('w', [0, 0], [400, 0]), wall('l', [0, 0], [0, 300]), wall('m', [400, 0], [400, 300])];
    s.ed.design!.separators = [{ id: 's', points: [{ x: 5, y: 200 }, { x: 395, y: 200 }] }];
    return s;
  }
  it('moves the wall with what is on it, and is undone in one step', () => {
    const { ed, only } = room();
    const before = JSON.stringify(ed.design);
    ed.setDimensionLength('d', 490, 'b');
    expect(layoutDimension(only()).length).toBeCloseTo(490, 4);
    expect(ed.design!.separators![0].points[1].x).toBeCloseTo(495, 4);
    expect(ed.design!.openings[0].pos).toBeCloseTo(100, 4);
    ed.undo();
    expect(JSON.stringify(ed.design)).toBe(before);
  });
  it('changes nothing when it is refused, without a scale, or read-only', () => {
    const { ed } = room();
    const before = JSON.stringify(ed.design);
    ed.setDimensionLength('d', 20, 'b');
    ed.project!.floors[0].scale = null;
    ed.setDimensionLength('d', 490, 'b');
    ed.project!.floors[0].scale = 1;
    ed.project!.editable = false;
    ed.setDimensionLength('d', 490, 'b');
    expect(JSON.stringify(ed.design)).toBe(before);
  });
});
