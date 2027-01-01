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
const key = (ed: Editor) => upper(ed)[0].face.key;
const round = (list: number[]) => list.map((v) => +v.toFixed(2)).sort();
/** From end to end of the upper wall, 380 long and 270 high. */
const level = (ed: Editor, y: number) => ed.addWallCut(key(ed), { x: 0, y }, { x: 380, y });
const upright = (ed: Editor, x: number) => ed.addWallCut(key(ed), { x, y: 0 }, { x, y: 270 });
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
    level(ed, 100);
    expect([colors(ed), ed.areas.length, ed.wallPatchesOf(ed.floor!).length]).toEqual([['#ff0000', '#ff0000'], 1, others + 1]);
    const low = () => upper(ed).find((p) => p.frame.from.y < 0.01)!;
    const look = (k: string) => ed.finishesOf(ed.floor!).get(k)?.color;
    ed.setFinish([low()], { color: '#00ff00' });
    ed.selection = { type: 'wallCut', id: ed.design!.wallCuts![0].id };
    ed.moveWallCutPoint(0, { x: 0, y: 200 });
    ed.moveWallCutPoint(1, { x: 380, y: 200 });
    expect([look(low().key), round(upper(ed).map((p) => p.frame.height))]).toEqual(['#00ff00', [0.7, 2]]);
    ed.removeSelection();
    expect([colors(ed), ed.design!.wallCuts, ed.selection]).toEqual([['#00ff00'], [], null]);
    for (let i = 0; i < 3; i++) ed.undo();
    expect(round(upper(ed).map((p) => p.frame.height))).toEqual([1, 1.7]);
  });
  it('drags a cut in one step', async () => {
    const ed = await open();
    ed.setFinish(upper(ed), { color: '#ff0000' });
    upright(ed, 100);
    ed.setFinish([upper(ed)[0]], { color: '#00ff00' });
    const before = colors(ed).sort();
    ed.selection = { type: 'wallCut', id: ed.design!.wallCuts![0].id };
    const { id } = ed.design!.wallCuts![0];
    const put = ed.dragWallCuts()!;
    ed.beginGesture();
    for (const x of [150, 0.1, 250, 200]) put([{ id, points: [{ x, y: 0 }, { x, y: 270 }] }]);
    ed.endGesture();
    expect([colors(ed).sort(), round(upper(ed).map((p) => p.frame.length))]).toEqual([before, [1.8, 2]]);
    ed.undo();
    expect(round(upper(ed).map((p) => p.frame.length))).toEqual([1, 2.8]);
  });
  it('goes along with walls that are moved, on the floor as well', async () => {
    const ed = await open();
    ed.addSeparatorPiece({ x: 100, y: 0 }, { x: 100, y: 300 }, 'floorCut');
    level(ed, 100);
    const [left, right] = [...ed.floorPatchesOf(ed.floor!)].sort((a, b) => a.at.x - b.at.x);
    ed.setFlooring([left], { color: '#ff0000' });
    ed.setFlooring([right], { color: '#00ff00' });
    ed.mutate((d) => (d.walls = box(600)));
    const now = [...ed.floorPatchesOf(ed.floor!)].sort((a, b) => a.at.x - b.at.x);
    expect(now.map((p) => ed.flooringOf(ed.floor!).get(p.key)?.color)).toEqual(['#ff0000', '#00ff00']);
    expect(upper(ed)).toHaveLength(2);
    expect(ed.areas).toHaveLength(1);
  });
  it('goes on with a cut where the last piece ended', async () => {
    const ed = await open();
    ed.addWallCut(key(ed), { x: 0, y: 100 }, { x: 200, y: 100 });
    expect(upper(ed)).toHaveLength(1);
    ed.addWallCut(key(ed), { x: 200, y: 100 }, { x: 200, y: 0 });
    expect([ed.design!.wallCuts!.length, ed.design!.wallCuts![0].points.length, upper(ed).length]).toEqual([1, 3, 2]);
  });
  it('shows whole tiles at a cut, without moving any finish', async () => {
    const ed = await open();
    ed.project!.assets = [{ id: 't', kind: 'texture', name: 't', file: 't', width: 100, height: 100, tile_width: 0.3, shared: false }] as never;
    ed.project!.settings.tiles = { t: { across: 1, down: 1, perBox: null, reserve: 0, turning: false, joint: 0 } };
    const look = (fullTiles?: boolean) => ({ texture: { asset: 't', width: 0.3, turn: 0 as const, corner: 'bl' as const, x: 0, y: 0, fullTiles } });
    const sizes = (list: { size: number }[]) => round(list.map((x) => x.size));
    level(ed, 100);
    const low = () => upper(ed).find((p) => p.frame.from.y < 0.01)!;
    const shown = () => ed.wallsShown(ed.floor!).filter((p) => p.face.key === key(ed));
    ed.setFinish([low()], look());
    expect(sizes(shown())).toEqual([3.8, 6.46]);
    ed.setFinish([low()], look(true));
    expect(sizes(shown())).toEqual([4.56, 5.7]);
    expect(sizes(upper(ed))).toEqual([3.8, 6.46]);
    ed.project!.settings.tiles!.t.down = 2;
    expect(sizes(shown())).toEqual([3.99, 6.27]);
    ed.addSeparatorPiece({ x: 110, y: 0 }, { x: 110, y: 300 }, 'floorCut');
    const left = () => [...ed.floorPatchesOf(ed.floor!)].sort((a, b) => a.at.x - b.at.x)[0];
    ed.setFlooring([left()], look(true));
    expect([sizes(ed.groundsIn(ed.floor!)), sizes(ed.groundsShown(ed.floor!))]).toEqual([[2.8, 7.84], [3.36, 7.28]]);
    ed.addSeparatorPiece({ x: 110, y: 0 }, { x: 110, y: 300 }, 'ceilingCut');
    ed.setCeilingLook([[...ed.coversOf(ed.floor!)].sort((a, b) => a.at.x - b.at.x)[0]], { ...look(true), texture: { ...look(true).texture, corner: 'br' } });
    expect(sizes(ed.coversOf(ed.floor!).map((c) => c.laid))).toEqual([2.8, 7.84]);
    expect(sizes(ed.coversShown(ed.floor!).map((c) => c.laid))).toEqual([3.36, 7.28]);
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
