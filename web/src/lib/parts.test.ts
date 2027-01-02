import { describe, expect, it } from 'vitest';
import type { PanelSetup } from '../types';
import { addBlocks, addIsolator, addTransfer, busesOf, connectTo, editBuild, layoutPanel, panelDevices, type Circuit } from './panel';
import { partsOf, partsText } from './parts';

const circuit = (id: string, type: Circuit['type'], cut = 2.5): Circuit => ({ id, name: id, short: id, fed: id, areas: [], type, cut, cable: 2.5, floor: { id: 'f', idx: 0, name: 'F' } });
const setup = (more: Partial<PanelSetup> = {}): PanelSetup => ({ range: 'abb-mistral41f', rows: 2, cols: 12, rcd: true, rcdBy: 'floor', ...more });
const circuits = [circuit('Oven', 'socket'), circuit('Fridge', 'socket'), circuit('Hall', 'light', 1.5)];
const lines = (s: PanelSetup, c = circuits) => partsOf(panelDevices(c, s, 10), s).map((p) => [p.part, p.spec, p.count, p.use]);

describe('parts of a main box', () => {
  it('puts the same parts on one line', () => {
    expect(lines(setup())).toEqual([
      ['Enclosure', 'ABB Mistral41F, 2 × 12 modules', 1, ''],
      ['Main breaker', '2-pole, 50 A', 1, ''],
      ['Isolator', '2-pole, 63 A', 1, 'Isolator 1'],
      ['RCD', '2-pole, 40 A, 30 mA, type A', 1, 'RCD 1'],
      ['RCD', '2-pole, 25 A, 30 mA, type A', 1, 'RCD 2'],
      ['Circuit breaker', '1-pole, 16 A', 2, 'Oven, Fridge'],
      ['Circuit breaker', '1-pole, 10 A', 1, 'Hall'],
      ['Neutral bar', 'at least 3 terminals', 1, 'RCD 1'],
      ['Neutral bar', 'at least 2 terminals', 1, 'RCD 2'],
      ['Earth bar', 'at least 4 terminals', 1, ''],
      ['Blank cover', '1 module', 13, 'free places'],
    ]);
  });
  it('follows the build, and has everything also when it does not fit', () => {
    const s = setup({ range: 'custom', rows: 1, cols: 4 });
    s.build = editBuild(circuits, s, (b) => {
      b.isolators[0].name = 'Main';
      connectTo(b, 'Fridge', addIsolator(b));
      connectTo(b, 'Hall', null);
    });
    const all = lines(s);
    expect(all[0]).toEqual(['Enclosure', '1 × 4 modules', 1, '']);
    expect(all).toContainEqual(['Isolator', '2-pole, 63 A', 2, 'Main, Isolator 2']);
    expect(all).toContainEqual(['Neutral bar', 'at least 2 terminals', 3, 'without isolator, Isolator 2, RCD 1']);
    expect(all.some(([part]) => part === 'Blank cover')).toBe(false);
  });
  it('leaves out the main breaker of a box that has none', () => {
    const s = setup({ noMain: true });
    s.build = editBuild(circuits, s, (b) => connectTo(b, 'Hall', null));
    const all = partsOf(panelDevices(circuits, s, 10, 50), s);
    expect(all.some((p) => p.part === 'Main breaker')).toBe(false);
    expect(all).toContainEqual({ part: 'Neutral bar', spec: 'at least 2 terminals', count: 1, use: 'without isolator' });
  });
  it('has both distribution blocks; the one for neutral takes the neutrals of what is on it', () => {
    const s = setup();
    s.build = editBuild(circuits, s, (b) => (connectTo(b, 'Hall', null), addBlocks(b, circuits)));
    const all = lines(s);
    expect(all).toContainEqual(['Distribution block', '1-pole, 80 A, at least 2 outputs', 2, 'phase, neutral']);
    expect(all.filter(([part]) => part === 'Neutral bar')).toEqual([['Neutral bar', 'at least 3 terminals', 1, 'RCD 1']]);
  });
  it('has the changeover switch, its neutral bar and the earth of the generator', () => {
    for (const auto of [undefined, true]) {
      const s = setup();
      s.build = editBuild(circuits, s, (b) => {
        connectTo(b, 'Fridge', addTransfer(b));
        b.transfer!.auto = auto;
      });
      const all = partsOf(panelDevices(circuits, s, 10, undefined, 6), s, [], true);
      expect(all).toContainEqual({ part: 'Changeover switch', spec: `2-pole, 25 A, ${auto ? 'automatic' : 'manual (I-0-II)'}`, count: 1, use: 'utility / generator' });
      expect(all.find((p) => p.part === 'Neutral bar')!.use).toContain('Changeover switch');
      expect(all).toContainEqual({ part: 'Earth bar', spec: 'at least 5 terminals', count: 1, use: '' });
    }
  });
  it('has the busbars', () => {
    const s = setup({ bus: true });
    const devices = panelDevices(circuits, s, 10);
    const all = partsOf(devices, s, busesOf(layoutPanel(devices, [2, 12]), s)).filter((p) => p.part === 'Busbar');
    expect(all).toEqual([
      { part: 'Busbar', spec: '2-pole, 4 modules, at least 63 A', count: 1, use: '2 RCDs behind Isolator 1' },
      { part: 'Busbar', spec: '1-pole, 2 modules, at least 63 A', count: 1, use: '2 breakers behind RCD 1' },
    ]);
    expect(lines(setup()).some(([part]) => part === 'Busbar')).toBe(false);
  });
  it('copies as a table', () => {
    expect(partsText([{ part: 'RCD', spec: '2-pole', count: 2, use: 'A,\tB' }])).toBe('Part\tType\tQty\tFor\nRCD\t2-pole\t2\tA, B');
  });
});
