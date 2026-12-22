import { describe, expect, it } from 'vitest';
import type { PanelSetup } from '../types';
import { addIsolator, connectTo, editBuild, panelDevices, type Circuit } from './panel';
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
      ['RCD', '2-pole, 63 A, 30 mA, type A', 2, 'RCD 1, RCD 2'],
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
  it('copies as a table', () => {
    expect(partsText([{ part: 'RCD', spec: '2-pole', count: 2, use: 'A,\tB' }])).toBe('Part\tType\tQty\tFor\nRCD\t2-pole\t2\tA, B');
  });
});
