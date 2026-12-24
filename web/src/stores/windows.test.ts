import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadedProject, Opening } from '../types';
import { useEditor } from './editor';

const win = (id: string, pos: number, more: Partial<Opening> = {}): Opening => ({ id, type: 'window', wall: 'w', seg: 0, pos, width: 100, ...more });
const floor = (id: string, idx: number, openings: Opening[], scale = 0.01) => ({
  id, project_id: 'p', idx, name: `Floor ${idx}`, ceiling_height: 2.7, plan_file: null, plan_width: null, plan_height: null, scale,
  design: { walls: [{ id: 'w', points: [[0, 0], [600, 0], [600, 400], [0, 400], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }], openings, rooms: [], elements: [], wires: [] },
});
let bodies: Record<string, any>[] = [];
async function open(floors = [floor('a', 0, [win('1', 100), win('2', 400)]), floor('b', 1, [win('3', 150)])]) {
  const project = { id: 'p', name: 'House', type: 'house', settings: {}, plot_file: null, plot_width: null, plot_height: null, sample: false, editable: true, floors } as unknown as LoadedProject;
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    if (init.method !== 'GET') bodies.push(JSON.parse(String(init.body)));
    return Response.json(init.method === 'GET' ? project : { ok: true });
  });
  const ed = useEditor();
  await ed.load('p');
  return ed;
}
beforeEach(() => {
  bodies = [];
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('document', { hidden: true, addEventListener: () => {} });
  setActivePinia(createPinia());
});
type Editor = ReturnType<typeof useEditor>;
const all = (ed: Editor) => ed.project!.floors.flatMap((f) => f.design.openings);
const names = (ed: Editor) => all(ed).map((o) => ed.windowTypes.find((t) => t.id === o.windowType)?.name);
/** Windows 1 and 3, on two floors, become W1. */
async function shared() {
  const ed = await open();
  ed.changeWindow('1', { inside: '#ff0000' });
  ed.setFloor('b');
  ed.setWindowType('3', ed.windowTypes[0].id);
  ed.setFloor('a');
  return ed;
}

describe('types of windows', () => {
  it('come with the first change to a window, which keeps its size', async () => {
    const ed = await open();
    expect(names(ed)).toEqual([undefined, undefined, undefined]);
    ed.changeWindow('1', { inside: '#ff0000' });
    expect(names(ed)).toEqual(['W1', undefined, undefined]);
    expect(ed.windowTypes[0]).toMatchObject({ width: 1, height: 1.4, inside: '#ff0000' });
    // Its inside is the side with the room.
    expect(ed.design!.openings[0].flipSide).toBeFalsy();
    ed.undo();
    expect([names(ed)[0], ed.windowTypes]).toEqual([undefined, []]);
    ed.redo();
    expect([names(ed)[0], ed.windowTypes[0].inside]).toEqual(['W1', '#ff0000']);
  });
  it('change all their windows, on every floor, and back in one step', async () => {
    const ed = await shared();
    ed.changeWindow('1', { width: 1.5, height: 1.6 });
    expect(all(ed).map((o) => [o.width, o.height])).toEqual([[150, 1.6], [100, undefined], [150, 1.6]]);
    ed.undo();
    expect([ed.windowTypes[0].width, all(ed).map((o) => o.width)]).toEqual([1, [100, 100, 100]]);
    ed.redo();
    expect([ed.windowTypes[0].width, all(ed).map((o) => o.width)]).toEqual([1.5, [150, 100, 150]]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(bodies.some((b) => b.settings?.windows?.[0].width === 1.5)).toBe(true);
  });
  it('move windows to make room, and put them back where they were', async () => {
    const ed = await shared();
    const before = all(ed).map((o) => o.pos);
    ed.changeWindow('1', { width: 2.6 });
    expect(all(ed)[0].pos).toBeGreaterThan(before[0]);
    ed.undo();
    expect(all(ed).map((o) => o.pos)).toEqual(before);
  });
  it('refuse a size that has no room somewhere, and change nothing', async () => {
    const ed = await shared();
    const before = JSON.stringify(ed.project);
    expect(ed.changeWindow('1', { width: 5 })).toBe(false);
    expect(ed.changeWindow('1', { height: 2.5 })).toBe(false);
    expect(ed.notice?.kind).toBe('error');
    expect(JSON.stringify(ed.project)).toBe(before);
  });
  it('are split when one window is made separate or resized on the plan', async () => {
    const ed = await shared();
    ed.separateWindow('1');
    expect(names(ed)).toEqual(['W2', undefined, 'W1']);
    ed.changeWindow('1', { inside: '#00ff00' });
    expect(ed.windowTypes.map((t) => t.inside)).toEqual(['#ff0000', '#00ff00']);
    ed.undo();
    ed.undo();
    expect(names(ed)).toEqual(['W1', undefined, 'W1']);
    ed.beginGesture();
    ed.design!.openings[0].width = 120;
    ed.endGesture();
    expect([names(ed), ed.windowTypes.map((t) => t.width)]).toEqual([['W2', undefined, 'W1'], [1, 1.2]]);
    // The only one of its type takes the type along.
    ed.beginGesture();
    ed.design!.openings[0].width = 130;
    ed.endGesture();
    expect(ed.windowTypes.map((t) => t.width)).toEqual([1, 1.3]);
    ed.undo();
    ed.undo();
    expect([names(ed), ed.windowTypes.map((t) => t.width)]).toEqual([['W1', undefined, 'W1'], [1]]);
  });
  it('go before what undo on another floor remembers', async () => {
    const ed = await shared();
    ed.setFloor('b');
    ed.addRoom('Hall', { x: 50, y: 50 });
    ed.setFloor('a');
    ed.changeWindow('1', { width: 1.5 });
    ed.setFloor('b');
    ed.undo();
    expect([ed.design!.rooms.length, ed.design!.openings[0].width, ed.windowTypes[0].width]).toEqual([0, 150, 1.5]);
  });
  it('are used for the next window', async () => {
    const ed = await open([floor('a', 0, [])]);
    ed.addOpening({ type: 'window', wall: 'w', seg: 0, pos: 150, width: 120 });
    ed.addOpening({ type: 'window', wall: 'w', seg: 0, pos: 400, width: 120 });
    expect([names(ed), ed.windowTypes.length]).toEqual([['W1', 'W1'], 1]);
    ed.undo();
    ed.undo();
    expect([all(ed), ed.windowTypes]).toEqual([[], []]);
  });
  it('follow the scale of the plan', async () => {
    const ed = await shared();
    await ed.patchFloor({ scale: 0.02 });
    expect(all(ed).map((o) => o.width)).toEqual([100, 100, 100]);
    expect([names(ed), ed.windowTypes.map((t) => t.width)]).toEqual([['W2', undefined, 'W1'], [1, 2]]);
  });
  it('are removed when nothing uses them', async () => {
    const ed = await open();
    ed.changeWindow('1', { inside: '#ff0000' });
    ed.selection = { type: 'opening', id: '1' };
    ed.removeSelection();
    expect(ed.unusedWindowTypes).toHaveLength(1);
    ed.removeUnusedWindowTypes();
    expect(ed.windowTypes).toEqual([]);
    ed.undo();
    ed.undo();
    expect(names(ed)[0]).toBe('W1');
  });
});
