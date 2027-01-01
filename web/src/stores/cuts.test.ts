import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditor } from './editor';

const box = (right = 400) => [{ id: 'w', points: [[0, 0], [right, 0], [right, 300], [0, 300], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }];
const stored = () => ({
  id: 'p', name: 'House', type: 'house', settings: {}, plot_file: null, plot_width: null, plot_height: null, sample: false, editable: true,
  floors: [{ id: 'f', project_id: 'p', idx: 0, name: 'Ground', ceiling_height: 2.7, plan_file: null, plan_width: null, plan_height: null, scale: 0.01, design: { walls: box(), openings: [], rooms: [], elements: [], wires: [] } }],
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('document', { hidden: true, addEventListener: () => {} });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => (url === '/api/projects/p' && init.method === 'GET' ? Response.json(stored()) : Response.json({ ok: true })));
  setActivePinia(createPinia());
});
const open = async () => {
  const ed = useEditor();
  await ed.load('p');
  ed.setSpace(true);
  return ed;
};
type Editor = Awaited<ReturnType<typeof open>>;
const upper = (ed: Editor) => ed.wallPatchesOf(ed.floor!).filter((p) => p.face.area && p.face.normal.y > 0.99);
const colors = (ed: Editor) => upper(ed).map((p) => ed.finishesOf(ed.floor!).get(p.key)?.color);

describe('cutting finishes', () => {
  it('works in 3D only, and keeps what is selected', async () => {
    const ed = await open();
    ed.selectSurface({ type: 'face', floor: 'f', key: upper(ed)[0].key });
    ed.setTool('cut');
    expect([ed.tool, ed.space, !!ed.selectedPatch]).toEqual(['cut', true, true]);
    ed.setSpace(false);
    ed.setTool('cut');
    expect([ed.tool, ed.space]).toEqual(['select', false]);
  });
  it('divides a wall in one step, without touching areas or other walls', async () => {
    const ed = await open();
    ed.setFinish(upper(ed), { color: '#ff0000' });
    const others = ed.wallPatchesOf(ed.floor!).length;
    ed.addWallCut(upper(ed)[0], 'along', 1);
    expect([colors(ed), ed.areas.length, ed.wallPatchesOf(ed.floor!).length]).toEqual([['#ff0000', '#ff0000'], 1, others + 1]);
    ed.setFinish([upper(ed)[0]], { color: '#00ff00' });
    ed.selection = { type: 'wallCut', id: ed.design!.wallCuts![0].id };
    ed.moveWallCut(2);
    expect([colors(ed), upper(ed).map((p) => +p.height.toFixed(2))]).toEqual([['#00ff00', '#ff0000'], [2, 0.7]]);
    ed.removeSelection();
    expect([colors(ed), ed.design!.wallCuts, ed.selection]).toEqual([['#00ff00'], [], null]);
    ed.undo();
    ed.undo();
    expect(upper(ed).map((p) => +p.height.toFixed(2))).toEqual([1, 1.7]);
  });
  it('drags a cut in one step', async () => {
    const ed = await open();
    ed.setFinish(upper(ed), { color: '#ff0000' });
    ed.addWallCut(upper(ed)[0], 'up', 1);
    ed.setFinish([upper(ed)[0]], { color: '#00ff00' });
    const before = colors(ed);
    const put = ed.dragWallCut()!;
    ed.beginGesture();
    for (const at of [1.5, 0.001, 2.5, 2]) put(at);
    ed.endGesture();
    expect([colors(ed), upper(ed).map((p) => p.length).sort()]).toEqual([before, [expect.closeTo(1.8), expect.closeTo(2)]]);
    ed.undo();
    expect(upper(ed).map((p) => +p.length.toFixed(2)).sort()).toEqual([1, 2.8]);
  });
  it('goes along with walls that are moved, on the floor as well', async () => {
    const ed = await open();
    ed.addSeparatorPiece({ x: 100, y: 0 }, { x: 100, y: 300 }, 'floorCut');
    ed.addWallCut(upper(ed)[0], 'along', 1);
    const [left, right] = [...ed.floorPatchesOf(ed.floor!)].sort((a, b) => a.at.x - b.at.x);
    ed.setFlooring([left], { color: '#ff0000' });
    ed.setFlooring([right], { color: '#00ff00' });
    ed.mutate((d) => (d.walls = box(600)));
    const now = [...ed.floorPatchesOf(ed.floor!)].sort((a, b) => a.at.x - b.at.x);
    expect(now.map((p) => ed.flooringOf(ed.floor!).get(p.key)?.color)).toEqual(['#ff0000', '#00ff00']);
    expect(upper(ed)).toHaveLength(2);
    expect(ed.areas).toHaveLength(1);
  });
  it('divides a ceiling at one height, apart from its separators', async () => {
    const ed = await open();
    ed.addSeparatorPiece({ x: 200, y: 0 }, { x: 200, y: 300 }, 'ceilingSeparator');
    expect([ed.ceilings.length, ed.coversOf(ed.floor!).length]).toEqual([2, 1]);
    ed.addSeparatorPiece({ x: 0, y: 150 }, { x: 400, y: 150 }, 'ceilingCut');
    expect([ed.ceilings.length, ed.coversOf(ed.floor!).length]).toEqual([2, 2]);
    ed.setCeilingLook([ed.coversOf(ed.floor!)[0]], { color: '#ff0000' });
    ed.setCeilingDrop(ed.ceilings[0], 0.3);
    expect(ed.coversOf(ed.floor!).length).toBe(4);
    expect([...ed.ceilingLooksOf(ed.floor!).values()].map((l) => l.color)).toEqual(['#ff0000', '#ff0000']);
  });
});
