import { nextTick } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadedProject } from '../types';
import { useEditor } from './editor';

const calls: string[] = [];
let editable = false;
let answer: () => Response = () => Response.json({ ok: true });

/** As the server has it. The wall is stored the old way, so loading converts it. */
const stored = () => ({
  id: 'p', name: 'House', type: 'house', settings: {}, plot_file: null, plot_width: null, plot_height: null, sample: false, editable,
  floors: [{ id: 'f', project_id: 'p', idx: 0, name: 'Ground', ceiling_height: 2.7, plan_file: null, plan_width: null, plan_height: null, scale: 0.01,
    design: { walls: [{ id: 'w', a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, thickness: 10 }], openings: [], rooms: [{ id: 'r', name: 'Hall', x: 5, y: 5 }], elements: [], wires: [] } }],
}) as unknown as LoadedProject;

beforeEach(() => {
  calls.length = 0;
  editable = false;
  answer = () => Response.json({ ok: true });
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('document', { hidden: true, addEventListener: () => {} });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url}`);
    return url === '/api/projects/p' && init.method === 'GET' ? Response.json(stored()) : answer();
  });
  setActivePinia(createPinia());
});
const changes = () => calls.filter((c) => !c.startsWith('GET'));

describe('a read-only project', () => {
  it('is converted for looking at it, but not saved', async () => {
    const ed = useEditor();
    await ed.load('p');
    expect(ed.design!.walls[0].points).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(5000);
    await ed.flush();
    expect(changes()).toEqual([]);
  });
  it('takes no change, whichever way it comes', async () => {
    const ed = useEditor();
    await ed.load('p');
    const before = JSON.stringify(ed.project);
    ed.selection = { type: 'wall', id: 'w' };
    ed.removeSelection();
    ed.removeWall('w');
    ed.addRoom('X', { x: 1, y: 1 });
    ed.addWallSegment({ x: 0, y: 0 }, { x: 0, y: 300 }, 10);
    ed.placeElement('socket', { x: 5, y: 5 }, 0);
    ed.addOpening({ type: 'door', wall: 'w', seg: 0, pos: 100, width: 80 });
    ed.addOpening({ type: 'window', wall: 'w', seg: 0, pos: 100, width: 80 });
    ed.project!.floors[0].design.openings.push({ id: 'n', type: 'window', wall: 'w', seg: 0, pos: 100, width: 80 });
    ed.changeType('n', { inside: '#ff0000' });
    ed.separateType('n');
    ed.removeUnusedTypes('window');
    ed.project!.floors[0].design.openings.pop();
    ed.addDimension({ a: { x: 0, y: 0 }, b: { x: 9, y: 9 }, dir: 'x', off: 0 });
    ed.addSeparatorPiece({ x: 0, y: 0 }, { x: 9, y: 9 });
    ed.addColumn({ x: 50, y: 50, rot: 0 });
    ed.addBeam({ x: 0, y: 0 }, { x: 90, y: 0 });
    ed.addSeparatorPiece({ x: 0, y: 0 }, { x: 50, y: 0 }, 'ceilingSeparator');
    ed.setCeilingDrop({ shaft: false, drop: 0, key: 'c', at: { x: 1, y: 1 } } as any, 0.3);
    ed.setSideLook([{ key: 's', part: 'c', a: { x: 0, y: 0 }, b: { x: 9, y: 0 } } as any], { color: '#ffffff' });
    ed.setHatchColor([{ boxes: ed.design!.elements.map((e) => e.id) } as any], '#ffffff');
    ed.setCeilingThickness({ shaft: false, drop: 0.3, thickness: 0.012, key: 'c', at: { x: 1, y: 1 } } as any, 0.05);
    ed.setCeilingLook([{ shaft: false, drop: 0, key: 'c', at: { x: 1, y: 1 } } as any], { color: '#ffffff' });
    ed.setShaft({ shaft: false, key: 'a', at: { x: 1, y: 1 } } as any, true);
    ed.setAnchor({ x: 1, y: 1 });
    ed.connect('a', 'b');
    ed.updateWiring({ slackPercent: 50 });
    ed.clearFloor('all');
    ed.applyDetection({ walls: [], openings: [], rooms: [], metersPerUnit: 1 } as any);
    ed.beginGesture();
    ed.endGesture();
    ed.undo();
    ed.redo();
    await ed.patchFloor({ name: 'X', scale: 5 });
    await ed.addFloor({ name: 'Up', ceilingHeight: 3, index: 1, copyFrom: null });
    await ed.deleteFloor('f');
    await ed.uploadPlan(new File([], 'a.png'));
    await ed.uploadPlot(new File([], 'a.png'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(JSON.stringify(ed.project)).toBe(before);
    expect(changes()).toEqual([]);
  });
  it('only has tools for looking', async () => {
    const ed = useEditor();
    await ed.load('p');
    ed.setTool('wall');
    expect(ed.tool).toBe('select');
    ed.setTool('ruler');
    expect(ed.tool).toBe('ruler');
  });
});

describe('opening a project', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  });
  const again = async () => {
    await nextTick();
    setActivePinia(createPinia());
    const ed = useEditor();
    await ed.load('p');
    return [ed.activeFloorId, ed.mode, ed.space];
  };
  it('starts with the plan, and later goes on where one was', async () => {
    expect(await again()).toEqual(['f', 'plan', false]);
    const ed = useEditor();
    ed.setMode('ceiling');
    ed.setSpace(true);
    expect(await again()).toEqual(['f', 'ceiling', true]);
    useEditor().setSpace(false);
    expect(await again()).toEqual(['f', 'ceiling', false]);
  });
  it('copes with a floor that is gone, and with nonsense', async () => {
    kept.set('area53.places', JSON.stringify([{ project: 'p', floor: 'gone', mode: 'wiring', space: false }]));
    expect(await again()).toEqual(['f', 'wiring', false]);
    for (const text of ['{', '{}', '[null, 1, {"project":"p","mode":"x"}]']) {
      kept.set('area53.places', text);
      expect(await again()).toEqual(['f', 'plan', false]);
    }
  });
});

describe('an editable project', () => {
  it('lowers a part of the ceiling, which keeps its level when it is divided and when a wall changes', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    ed.mutate((d) => (d.walls = [{ id: 'w', points: [[0, 0], [400, 0], [400, 300], [0, 300], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }]));
    ed.setMode('ceiling');
    ed.selection = { type: 'ceiling', id: ed.ceilings[0].key };
    ed.setCeilingDrop(ed.selectedCeiling!, 0.3);
    expect(ed.ceilings.map((c) => c.drop)).toEqual([0.3]);
    ed.addSeparatorPiece({ x: 200, y: 0 }, { x: 200, y: 300 }, 'ceilingSeparator');
    expect([ed.ceilings.map((c) => c.drop), ed.areas.length]).toEqual([[0.3, 0.3], 1]);
    ed.selection = { type: 'ceilingSeparator', id: ed.design!.ceilingSeparators![0].id };
    ed.removeSelection();
    expect(ed.ceilings.map((c) => c.drop)).toEqual([0.3]);
    ed.undo();
    expect(ed.ceilings).toHaveLength(2);
    ed.setCeilingThickness(ed.ceilings[0], 0.05);
    expect(ed.ceilings.map((c) => [c.drop, c.thickness])).toEqual([[0.3, 0.05], [0.3, 0.012]]);
    ed.setCeilingLook(ed.coversOf(ed.floor!), { color: '#ffffff' });
    expect(ed.ceilings.map((c) => c.thickness)).toEqual([0.05, 0.012]);
    expect([...ed.ceilingLooksOf(ed.floor!).values()].map((l) => l.color)).toEqual(['#ffffff', '#ffffff']);
    ed.setCeilingDrop(ed.ceilings[0], 0);
    expect(ed.ceilings.map((c) => c.drop).sort()).toEqual([0, 0.3]);
    expect([...ed.ceilingLooksOf(ed.floor!).values()].map((l) => l.color)).toEqual(['#ffffff', '#ffffff']);
  });
  it('keeps the finish of an upright face of the ceiling when its separator is dragged, until the face is gone', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    ed.mutate((d) => (d.walls = [{ id: 'w', points: [[0, 0], [400, 0], [400, 300], [0, 300], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }]));
    ed.addSeparatorPiece({ x: 200, y: 0 }, { x: 200, y: 300 }, 'ceilingSeparator');
    ed.setCeilingDrop(ed.ceilings[0], 0.3);
    const steps = () => ed.ceilings.flatMap((c) => c.steps);
    ed.selection = { type: 'ceilingSide', id: steps()[0].key };
    ed.setSideLook([ed.selectedSide!], { color: '#ff0000' });
    expect([ed.selectedSide?.own?.color, ed.colors]).toEqual(['#ff0000', ['#ff0000']]);
    ed.beginGesture();
    for (const p of ed.design!.ceilingSeparators![0].points) p.x = 260;
    ed.endGesture();
    expect(steps().map((s) => [Math.round(s.a.x), s.own?.color])).toEqual([[260, '#ff0000']]);
    ed.setCeilingDrop(ed.ceilings[0], 0);
    expect([steps(), ed.design!.ceilingSides]).toEqual([[], []]);
    ed.undo();
    expect(steps().map((s) => s.own?.color)).toEqual(['#ff0000']);
  });
  it('selects an access door by its box, and colors it for all boxes behind it', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    ed.mutate((d) => {
      d.walls = [{ id: 'w', points: [[0, 0], [400, 0], [400, 300], [0, 300], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }];
      d.elements = [200, 230].map((x) => ({ id: `b${x}`, kind: 'local_box', x, y: 150, rot: 90 }));
    });
    ed.setCeilingDrop(ed.ceilings[0], 0.3);
    ed.setMode('ceiling');
    ed.selection = { type: 'hatch', id: 'b230' };
    expect(ed.selectedHatch?.boxes).toEqual(['b200', 'b230']);
    ed.setHatchColor([ed.selectedHatch!], '#ff0000');
    expect(ed.design!.elements.map((e) => e.hatchColor)).toEqual(['#ff0000', '#ff0000']);
    expect([ed.selectedHatch?.color, ed.colors]).toEqual(['#ff0000', ['#ff0000']]);
    ed.removeSelection();
    expect(ed.design!.elements).toHaveLength(2);
    ed.undo();
    expect([ed.selectedHatch?.boxes.length, ed.selectedHatch?.color]).toEqual([2, undefined]);
    await nextTick();
    ed.setCeilingDrop(ed.ceilings[0], 0);
    await nextTick();
    expect(ed.selection).toBeNull();
  });
  it('places columns and beams in the chosen size, and deletes a column with its finishes', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    ed.toolOpts.column.width = 0.5;
    ed.addColumn({ x: 100, y: 100, rot: 0 });
    ed.addBeam({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(ed.design!.columns).toMatchObject([{ x: 100, width: 50, depth: 30 }]);
    expect(ed.design!.beams).toMatchObject([{ width: 30, depth: 0.4 }]);
    const { id } = ed.design!.columns![0];
    ed.mutate((d) => (d.finishes = [{ id: 'x', wall: id, seg: 0, side: 1, pos: 5, color: '#ffffff' }]));
    ed.selection = { type: 'column', id };
    ed.removeSelection();
    expect([ed.design!.columns, ed.design!.finishes]).toEqual([[], []]);
    ed.undo();
    expect([ed.design!.columns!.length, ed.design!.finishes!.length]).toEqual([1, 1]);
  });
  it('places wire-outs, and moves a light to the wall when it becomes one', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    Object.assign(ed.toolOpts, { count: 3, wireOut: { socket: true, light: false } });
    ed.placeElement('socket', { x: 5, y: 5 }, 90);
    ed.placeElement('light', { x: 100, y: 60 }, 0);
    ed.placeElement('light', { x: 100, y: 200 }, 0);
    const [socket, near, far] = ed.design!.elements;
    expect([socket.wireOut, socket.count, near.wireOut]).toEqual([true, undefined, undefined]);
    ed.setWireOut(near.id, true);
    ed.setWireOut(far.id, true);
    expect(ed.design!.elements.slice(1).map((e) => [e.x, e.y, Math.round(e.rot), e.wireOut])).toEqual([[100, 5, 90, true], [100, 200, 0, true]]);
    ed.setWireOut(socket.id, false);
    expect(ed.design!.elements[0].wireOut).toBeUndefined();
  });
  it('places sockets in groups of the chosen size', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    ed.placeElement('socket', { x: 5, y: 5 }, 0);
    ed.toolOpts.count = 3;
    ed.placeElement('socket', { x: 50, y: 5 }, 0);
    ed.placeElement('light', { x: 90, y: 5 }, 0);
    expect(ed.design!.elements.map((e) => e.count)).toEqual([undefined, 3, undefined]);
  });
  it('saves changes', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    ed.addRoom('X', { x: 1, y: 1 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(changes()).toEqual(['PATCH /api/floors/f']);
    expect(ed.saveState).toBe('saved');
  });
  it('turns read-only when the subscription ends, and shows what is saved', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    await vi.advanceTimersByTimeAsync(5000);
    editable = false;
    answer = () => Response.json({ error: 'Read-only.', code: 'READ_ONLY' }, { status: 403 });
    ed.addRoom('X', { x: 1, y: 1 });
    await vi.advanceTimersByTimeAsync(2000);
    expect(ed.readOnly).toBe(true);
    expect(ed.design!.rooms.map((r) => r.name)).toEqual(['Hall']);
    expect(ed.notice?.text).toMatch(/read-only now/);
    calls.length = 0;
    ed.addRoom('Y', { x: 1, y: 1 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(changes()).toEqual([]);
  });
});

describe('the 3D view', () => {
  it('opens for a read-only project', async () => {
    const ed = useEditor();
    await ed.load('p');
    ed.setSpace(true);
    expect(ed.space).toBe(true);
    expect(changes()).toEqual([]);
  });
  it('goes back to the plan for a tool that draws', async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    ed.setTool('wall');
    ed.setSpace(true);
    expect(ed.tool).toBe('select');
    ed.setTool('wall');
    expect(ed.space).toBe(false);
  });
});

describe('a wall face selected in 3D', () => {
  const open = async () => {
    const ed = useEditor();
    await ed.load('p');
    ed.setSpace(true);
    const face = ed.facesOf(ed.floor!)[0];
    ed.selectSurface({ type: 'face', floor: 'f', key: face.key });
    return { ed, face };
  };
  it('stays when the step changes, and goes with the 3D view', async () => {
    const { ed, face } = await open();
    expect(ed.selectedFace?.key).toBe(face.key);
    ed.setMode('wiring');
    expect(ed.selectedFace?.key).toBe(face.key);
    ed.setSpace(false);
    expect(ed.selection).toBeNull();
    expect(changes()).toEqual([]);
  });
  it('leads to its wall on the plan', async () => {
    const { ed } = await open();
    ed.showFaceOnPlan();
    expect(ed.space).toBe(false);
    expect(ed.mode).toBe('plan');
    expect(ed.selection).toEqual({ type: 'wall', id: 'w', seg: 0 });
  });
  it('is no longer selected once its wall is gone', async () => {
    editable = true;
    const { ed } = await open();
    ed.mutate((d) => (d.walls = []));
    await nextTick();
    expect(ed.selection).toBeNull();
  });
});

describe('the floor of an area selected in 3D', () => {
  const open = async () => {
    editable = true;
    const ed = useEditor();
    await ed.load('p');
    ed.setSpace(true);
    ed.mutate((d) => (d.walls = [{ id: 'o', points: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 300 }, { x: 0, y: 300 }, { x: 0, y: 0 }], thickness: [10, 10, 10, 10] }]));
    ed.selectSurface({ type: 'ground', floor: 'f', key: ed.floorPatchesOf(ed.floor!)[0].key });
    return ed;
  };
  const floors = (ed: ReturnType<typeof useEditor>) => ed.floorPatchesOf(ed.floor!);
  const worn = (ed: ReturnType<typeof useEditor>) => floors(ed).map((a) => ed.flooringOf(ed.floor!).get(a.key)?.color);
  it('stays with undo and in the other step, and goes on a click beside it', async () => {
    const ed = await open();
    ed.setFlooring([ed.selectedGround!], { color: '#f00' });
    expect(worn(ed)).toEqual(['#f00']);
    ed.setMode('wiring');
    ed.undo();
    expect([worn(ed), ed.selectedArea?.key]).toEqual([[undefined], ed.areas[0].key]);
    ed.selectSurface(null);
    expect(ed.selection).toBeNull();
  });
  it('takes no finish as a shaft, and has its old ones back as a room', async () => {
    const ed = await open();
    const walls = () => ed.finishesOf(ed.floor!).size;
    const inside = () => ed.wallPatchesOf(ed.floor!).filter((p) => p.face.area);
    ed.setFlooring(floors(ed), { color: '#f00' });
    ed.setFinish(ed.wallPatchesOf(ed.floor!), { color: '#0f0' });
    const all = walls();
    ed.setShaft(ed.selectedArea!, true);
    expect([ed.selectedArea?.name, worn(ed), walls()]).toEqual(['Hall', [undefined], all - inside().length]);
    const before = JSON.stringify(ed.design);
    ed.setFlooring(floors(ed), { color: '#00f' });
    ed.setFinish(inside(), { color: '#00f' });
    expect(JSON.stringify(ed.design)).toBe(before);
    // The outside of its walls is still painted, without losing what is hidden.
    ed.setFinish(ed.wallPatchesOf(ed.floor!).filter((p) => !p.face.area), { color: '#00f' });
    ed.setShaft(ed.selectedArea!, false);
    expect([ed.selectedArea?.name, worn(ed), walls()]).toEqual(['Hall', ['#f00'], all]);
    ed.undo();
    expect(ed.areas[0].shaft).toBe(true);
  });
  it('stays a shaft when a wall is dragged', async () => {
    const ed = await open();
    ed.setShaft(ed.selectedArea!, true);
    ed.beginGesture();
    for (const p of ed.design!.walls[0].points) if (p.x === 0) p.x = 400;
    ed.endGesture();
    expect(ed.areas.map((a) => a.name)).toEqual(['Shaft 1']);
  });
  it('keeps its finish when it is divided, also by a drag, and undo brings it back', async () => {
    const ed = await open();
    ed.setFlooring(floors(ed), { color: '#f00' });
    ed.addSeparatorPiece({ x: 200, y: 0 }, { x: 200, y: 300 });
    // A separator makes two areas, with one floor.
    expect([ed.areas.length, worn(ed)]).toEqual([2, ['#f00']]);
    ed.undo();
    ed.addSeparatorPiece({ x: 200, y: 0 }, { x: 200, y: 300 }, 'floorCut');
    expect([ed.areas.length, worn(ed)]).toEqual([1, ['#f00', '#f00']]);
    ed.undo();
    expect([ed.design!.flooring!.length, worn(ed)]).toEqual([1, ['#f00']]);
    ed.beginGesture();
    ed.design!.walls.push({ id: 'm', points: [{ x: 500, y: 0 }, { x: 500, y: 300 }], thickness: [10] });
    ed.endGesture();
    expect(worn(ed)).toEqual(['#f00', '#f00']);
  });
});
