import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadedProject, Opening } from '../types';
import { useEditor } from './editor';

const door = (id: string, pos: number, more: Partial<Opening> = {}): Opening => ({ id, type: 'door', wall: 'w', seg: 0, pos, width: 90, ...more });
const floor = (id: string, idx: number, openings: Opening[]) => ({
  id, project_id: 'p', idx, name: `Floor ${idx}`, ceiling_height: 2.7, plan_file: null, plan_width: null, plan_height: null, scale: 0.01,
  design: { walls: [{ id: 'w', points: [[0, 0], [600, 0], [600, 400], [0, 400], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }], openings, rooms: [], elements: [], wires: [] },
});
async function open() {
  const project = { id: 'p', name: 'House', type: 'house', settings: {}, plot_file: null, plot_width: null, plot_height: null, sample: false, editable: true, floors: [floor('a', 0, [door('1', 100, { flipHinge: true }), door('2', 400, { width: 180 })]), floor('b', 1, [door('3', 150, { flipSide: true })])] } as unknown as LoadedProject;
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => Response.json(init.method === 'GET' ? project : { ok: true }));
  const ed = useEditor();
  await ed.load('p');
  return ed;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('document', { hidden: true, addEventListener: () => {} });
  setActivePinia(createPinia());
});
type Editor = ReturnType<typeof useEditor>;
const all = (ed: Editor) => ed.project!.floors.flatMap((f) => f.design.openings);
async function shared() {
  const ed = await open();
  ed.changeType('1', { style: 'half' });
  ed.setFloor('b');
  ed.setType('3', ed.doorTypes[0].id);
  ed.setFloor('a');
  return ed;
}

describe('types of doors', () => {
  it('come with the first change; a wide door has two leaves, as it was drawn', async () => {
    const ed = await open();
    ed.changeType('2', { style: 'half' });
    expect(ed.doorTypes[0]).toMatchObject({ name: 'D1', width: 1.8, height: 2.1, opens: 'double', style: 'half' });
    ed.undo();
    expect([ed.doorTypes, all(ed)[1].doorType]).toEqual([[], undefined]);
  });
  it('are shared by left and right doors, which keep their hinges', async () => {
    const ed = await shared();
    ed.changeType('1', { width: 1, frame: 0.08, opens: 'pocket' });
    expect(all(ed).map((o) => [o.width, o.frame, !!o.flipHinge, !!o.flipSide])).toEqual([[100, 0.08, true, false], [180, undefined, false, false], [100, 0.08, false, true]]);
    ed.undo();
    expect(all(ed).map((o) => [o.width, o.frame])).toEqual([[90, 0.05], [180, undefined], [90, 0.05]]);
    ed.redo();
    expect(all(ed)[2].width).toBe(100);
  });
  it('do not mix with those of windows', async () => {
    const ed = await shared();
    const id = ed.addOpening({ type: 'window', wall: 'w', seg: 2, pos: 300, width: 100 } as Omit<Opening, 'id'>)!;
    expect([ed.windowTypes.map((t) => t.name), ed.doorTypes.map((t) => t.name)]).toEqual([['W1'], ['D1']]);
    ed.setType(id, ed.doorTypes[0].id);
    expect(ed.design!.openings.find((o) => o.id === id)!.windowType).toBe(ed.windowTypes[0].id);
    ed.removeUnusedTypes('door');
    expect(ed.doorTypes.length).toBe(1);
  });
  it('are left behind when a door becomes something else, and come back with undo', async () => {
    const ed = await shared();
    ed.setOpeningType('1', 'window');
    expect(all(ed)[0]).toMatchObject({ type: 'window', doorType: undefined, frame: null });
    expect(ed.unusedTypes('door')).toEqual([]);
    ed.undo();
    expect(all(ed)[0].doorType).toBe(ed.doorTypes[0].id);
  });
  it('refuse a size that a door on another floor has no room for', async () => {
    const ed = await shared();
    expect(ed.changeType('1', { height: 2.9 })).toBe(false);
    expect(ed.doorTypes[0].height).toBe(2.1);
    ed.separateType('1');
    expect(ed.doorTypes.map((t) => t.name)).toEqual(['D1', 'D2']);
    ed.changeType('1', { width: 1.2 });
    expect(all(ed)[2].width).toBe(90);
  });
});

describe('doors in 3D', () => {
  it('get a type of their own when one of several is made another size, and change it when it is the only one', async () => {
    const ed = await shared();
    ed.setSpace(true);
    ed.updateOpening('1', { height: 2.4 });
    expect(ed.doorTypes.map((t) => [t.name, t.height])).toEqual([['D1', 2.1], ['D2', 2.4]]);
    ed.updateOpening('1', { height: 2.3 });
    expect(ed.doorTypes.map((t) => [t.name, t.height])).toEqual([['D1', 2.1], ['D2', 2.3]]);
    ed.undo();
    ed.undo();
    expect([ed.doorTypes.length, all(ed)[0].height]).toEqual([1, 2.1]);
  });
  it('can be selected and placed on another floor without leaving 3D', async () => {
    const ed = await open();
    ed.setSpace(true);
    ed.selectSurface({ type: 'opening', floor: 'b', key: '3' });
    expect([ed.space, ed.activeFloorId, ed.spaceFloorId, ed.selection]).toEqual([true, 'b', 'a', { type: 'opening', id: '3' }]);
    ed.setTool('door');
    expect(ed.space).toBe(true);
    ed.placeInSpace('a', { type: 'door', wall: 'w', seg: 2, pos: 300, width: 90 });
    expect([ed.activeFloorId, ed.tool, ed.design!.openings.length, ed.design!.openings[2].id === ed.selection!.id]).toEqual(['a', 'door', 3, true]);
    ed.setTool('wall');
    expect(ed.space).toBe(false);
  });
  it('are shown on the plan, still selected, and let go in the other steps', async () => {
    const ed = await open();
    ed.setMode('wiring');
    ed.setSpace(true);
    ed.selectSurface({ type: 'opening', floor: 'a', key: '1' });
    ed.showOpeningOnPlan();
    expect([ed.space, ed.mode, ed.selection?.id]).toEqual([false, 'plan', '1']);
    ed.setMode('wiring');
    expect(ed.selection).toBeNull();
  });
  it('open without a change to the project', async () => {
    const ed = await open();
    ed.toggleDoor('1');
    expect([ed.isDoorOpen('1'), ed.isDoorOpen('2'), ed.canUndo]).toEqual([true, false, false]);
    ed.openDoors(true);
    ed.toggleDoor('1');
    expect([ed.isDoorOpen('1'), ed.isDoorOpen('2')]).toEqual([false, true]);
  });
});
