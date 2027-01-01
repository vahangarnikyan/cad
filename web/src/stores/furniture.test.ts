import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Furniture, LoadedProject } from '../types';
import { useEditor } from './editor';

const floor = (id: string, idx: number) => ({
  id, project_id: 'p', idx, name: `Floor ${idx}`, ceiling_height: 2.7, plan_file: null, plan_width: null, plan_height: null, scale: 0.01,
  design: { walls: [{ id: 'w', points: [[0, 0], [600, 0], [600, 400], [0, 400], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }], openings: [], rooms: [], elements: [], wires: [] },
});
const sent: unknown[] = [];
async function open(editable = true) {
  const project = { id: 'p', name: 'House', type: 'house', settings: {}, plot_file: null, plot_width: null, plot_height: null, sample: false, editable, floors: [floor('a', 0), floor('b', 1)] } as unknown as LoadedProject;
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    if (init.body) sent.push(JSON.parse(init.body as string));
    return Response.json(init.method === 'GET' ? project : { ok: true });
  });
  const ed = useEditor();
  await ed.load('p');
  ed.setMode('furniture');
  return ed;
}
beforeEach(() => {
  sent.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('document', { hidden: true, addEventListener: () => {} });
  setActivePinia(createPinia());
});
const SPOT = { x: 300, y: 10, rot: 90 };
/** Two sofas of one type on the first floor, and one on the second, which is open. */
async function three() {
  const ed = await open();
  ed.setTool('sofa');
  const ids = [ed.addFurniture(SPOT)!, ed.addFurniture({ ...SPOT, x: 100 })!];
  ed.setFloor('b');
  ed.setTool('sofa');
  ids.push(ed.addFurniture(SPOT)!);
  return { ed, ids };
}
const names = (ed: ReturnType<typeof useEditor>) => ed.furnitureTypes.map((t) => t.name);
const all = (ed: ReturnType<typeof useEditor>) => ed.project!.floors.flatMap((f) => f.design.furniture ?? []);
const width = (ed: ReturnType<typeof useEditor>, x: Furniture) => ed.lookOfFurniture(x).values.width;

describe('furniture', () => {
  it('gets one type for all that look the same, which goes on to other floors and is saved', async () => {
    const { ed } = await three();
    expect(names(ed)).toEqual(['SF1']);
    expect(ed.furnitureUses(ed.furnitureTypes[0].id).length).toBe(3);
    await ed.flush();
    expect(sent).toContainEqual({ settings: expect.objectContaining({ furniture: [expect.objectContaining({ name: 'SF1', model: 'sofa-straight' })] }) });
    expect(sent).toContainEqual({ design: expect.objectContaining({ furniture: [expect.objectContaining({ ...SPOT, category: 'sofa' })] }) });
  });
  it('changes together on all floors, and back with undo', async () => {
    const { ed, ids } = await three();
    ed.changeFurnitureType(ids[2], { values: { width: 3 } });
    expect(all(ed).map((x) => width(ed, x))).toEqual([3, 3, 3]);
    ed.undo();
    expect(all(ed).map((x) => width(ed, x))).toEqual([2.2, 2.2, 2.2]);
    ed.redo();
    expect(all(ed).map((x) => width(ed, x))).toEqual([3, 3, 3]);
  });
  it('keeps what both models have when the model changes', async () => {
    const { ed, ids } = await three();
    ed.changeFurnitureType(ids[2], { values: { fabric: '#112233' } });
    ed.changeFurnitureType(ids[2], { model: 'sofa-corner' });
    expect(ed.lookOfFurniture(all(ed)[0])).toMatchObject({ model: { id: 'sofa-corner' }, values: { fabric: '#112233', side: 'left' } });
    expect(ed.colors).toContain('#112233');
  });
  it('can be made separate; a side that is dragged does that too, unless it is the only one', async () => {
    const { ed, ids } = await three();
    ed.separateFurniture(ids[2]);
    expect(names(ed)).toEqual(['SF1', 'SF2']);
    ed.resizeFurniture(ids[2], { ...ed.lookOfFurniture(all(ed)[2]).values, width: 2.5 }, { ...SPOT, x: 315 });
    expect(names(ed)).toEqual(['SF1', 'SF2']);
    expect(all(ed).map((x) => width(ed, x))).toEqual([2.2, 2.2, 2.5]);
    ed.setFurnitureType(ids[2], ed.furnitureTypes[0].id);
    ed.resizeFurniture(ids[2], { ...ed.lookOfFurniture(all(ed)[2]).values, width: 2 }, SPOT);
    expect(names(ed)).toEqual(['SF1', 'SF2', 'SF3']);
    expect(all(ed).map((x) => width(ed, x))).toEqual([2.2, 2.2, 2]);
    expect(ed.unusedFurniture('sofa').map((t) => t.name)).toEqual(['SF2']);
    ed.removeUnusedFurniture('sofa');
    expect(names(ed)).toEqual(['SF1', 'SF3']);
  });
  it('keeps a type that another floor still uses when placing the first one is undone', async () => {
    const { ed } = await three();
    ed.setFloor('a');
    ed.undo();
    ed.undo();
    expect(all(ed).length).toBe(1);
    expect(names(ed)).toEqual(['SF1']);
  });
  it('is drawn as plain as can be without its type, and gets a new one with the first change', async () => {
    const { ed, ids } = await three();
    ed.project!.settings = {};
    expect(ed.lookOfFurniture(all(ed)[2]).model.id).toBe('sofa-straight');
    ed.changeFurnitureType(ids[2], { values: { width: 3 } });
    expect(names(ed)).toEqual(['SF1']);
    expect(all(ed).map((x) => width(ed, x))).toEqual([2.2, 2.2, 3]);
  });
  it('goes along with the wall at its back', async () => {
    const { ed } = await three();
    ed.setWallThickness('w', 'all', 40);
    expect(ed.design!.furniture![0]).toMatchObject({ x: 300, y: 20, rot: 90 });
  });
  it('stays where it is when the wall moves, and does not snap, if it is free', async () => {
    const { ed, ids } = await three();
    ed.changeFurniture(ids[2], { free: true });
    ed.setWallThickness('w', 'all', 40);
    expect(ed.design!.furniture![0]).toMatchObject({ y: 10, free: true });
    ed.changeFurniture(ids[2], { free: undefined });
    expect(ed.design!.furniture![0]).not.toHaveProperty('free');
  });
  it('can not be turned or free when it hangs on a wall', async () => {
    const ed = await open();
    ed.toolOpts.free = true;
    ed.setTool('tv');
    const id = ed.addFurniture(SPOT)!;
    ed.turnFurniture(id, 30);
    expect(ed.design!.furniture![0]).toMatchObject(SPOT);
    expect(ed.design!.furniture![0]).not.toHaveProperty('free');
  });
  it('is deleted, cleared, and selected in 3D', async () => {
    const { ed, ids } = await three();
    ed.setTool('select');
    ed.setSpace(true);
    ed.setMode('plan');
    ed.selectSurface({ type: 'furniture', floor: 'a', key: ids[0] });
    expect(ed.selectedFurniture?.id).toBe(ids[0]);
    ed.showOpeningOnPlan();
    expect([ed.mode, ed.space, ed.selectedFurniture?.id]).toEqual(['furniture', false, ids[0]]);
    ed.removeSelection();
    expect(all(ed).length).toBe(2);
    ed.clearFloor('wiring');
    expect(all(ed).length).toBe(2);
    ed.clearFloor('all');
    expect(all(ed).length).toBe(1);
  });
  it('stays as it is in a project that is read-only', async () => {
    const ed = await open(false);
    ed.setTool('sofa');
    expect([ed.tool, ed.addFurniture(SPOT), all(ed)]).toEqual(['select', undefined, []]);
  });
});
