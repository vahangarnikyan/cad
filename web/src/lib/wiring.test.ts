import { describe, expect, it } from 'vitest';
import type { El, Floor, FloorDesign, Wire } from '../types';
import { connectedTo, CUTS, DEFAULT_WIRING, byId, cableColor, cableCut, cableType, cableWidth, addSummaries, elementHeight, elementName, generatorWire, isDirectCable, isDirectSocket, isSupplied, rebuildSwitchWires, removeElement, resolveWiring, setSource, summarize, supplyWire } from './wiring';

const el = (id: string, kind: El['kind'], x: number, more: Partial<El> = {}): El => ({ id, kind, x, y: 0, rot: 90, ...more });
function sample(): FloorDesign {
  const d: FloorDesign = {
    walls: [], openings: [], rooms: [], wires: [],
    elements: [el('e', 'power_entry', 0), el('m', 'main_box', 100), el('sb', 'local_box', 300, { boxType: 'sockets' }), el('lb', 'local_box', 500, { boxType: 'lighting' }), el('s', 'socket', 400), el('l', 'light', 700), el('s2', 'socket', 900)],
  };
  for (const [child, source] of [['m', 'e'], ['sb', 'm'], ['lb', 'm'], ['s', 'sb'], ['l', 'lb'], ['s2', 'm']]) expect(setSource(d, child, source)).toBeNull();
  return d;
}
const from = (d: FloorDesign, id: string): Wire => d.wires.find((w) => w.from === id)!;
const settings = resolveWiring();

describe('a generator', () => {
  const withGenerator = () => {
    const d = sample();
    d.elements.push(el('g', 'generator', 50), el('g2', 'generator', 60));
    expect(setSource(d, 'm', 'g')).toBeNull();
    return d;
  };
  it('is a second source of a main box, beside its supply', () => {
    const d = withGenerator();
    expect(supplyWire(d, 'm')).toMatchObject({ to: 'e', kind: 'entry' });
    expect(generatorWire(d, 'm')).toMatchObject({ to: 'g', kind: 'generator' });
    expect(cableCut(d, generatorWire(d, 'm')!, settings)).toBe(6);
  });
  it('is replaced by another one, and leaves the supply alone', () => {
    const d = withGenerator();
    setSource(d, 'm', 'g2');
    expect(d.wires.filter((w) => w.from === 'm').map((w) => w.to).sort()).toEqual(['e', 'g2']);
    removeElement(d, settings, 'g2');
    expect(d.wires.filter((w) => w.from === 'm').map((w) => w.to)).toEqual(['e']);
  });
  it('does not count as supply', () => {
    const d = withGenerator();
    removeElement(d, settings, 'e');
    expect(generatorWire(d, 'm')?.to).toBe('g');
    expect(isSupplied(d, 'm')).toBe(false);
  });
  it('feeds main boxes only', () => expect(setSource(withGenerator(), 's', 'g')).toBe('Socket cannot be fed from generator.'));
});

describe('cables', () => {
  it('are typed, colored and sized by the circuit they feed', () => {
    const d = sample();
    const look = (id: string) => [cableType(d, from(d, id)), cableColor(cableType(d, from(d, id)), settings), cableCut(d, from(d, id), settings)];
    const { entry, socket, light } = settings.colors;
    expect(look('m')).toEqual(['entry', entry, 10]);
    expect(look('sb')).toEqual(['socket_feeder', socket, 2.5]);
    expect(look('lb')).toEqual(['light_feeder', light, 2.5]);
    expect(look('s')).toEqual(['socket', socket, 2.5]);
    expect(look('s2')).toEqual(['socket', socket, 2.5]);
    expect(look('l')).toEqual(['light', light, 1.5]);
    byId(d, 'sb')!.boxType = 'lighting';
    expect(look('sb')).toEqual(['light_feeder', light, 2.5]);
  });
  it('get thicker with every size', () => {
    const widths = CUTS.map(cableWidth);
    expect(widths).toEqual([...new Set(widths)].sort((a, b) => a - b));
  });
  it('keep their own size when connected to another source', () => {
    const d = sample();
    from(d, 's').cut = 4;
    setSource(d, 's', 'm');
    expect(from(d, 's')).toMatchObject({ to: 'm', cut: 4 });
    expect(cableCut(d, from(d, 's'), settings)).toBe(4);
  });
  it('fill in sizes missing from older or partial settings', () => {
    expect(resolveWiring({ slackPercent: 5 }).cuts).toEqual(DEFAULT_WIRING.cuts);
    expect(resolveWiring({ cuts: { socket: 4 } as never }).cuts).toEqual({ ...DEFAULT_WIRING.cuts, socket: 4 });
  });
  it('add up by type and by size to the same total', () => {
    const d = sample();
    from(d, 's2').cut = 6;
    const sum = summarize(d, settings, { ceiling_height: 2.7, scale: 0.01 } as Floor);
    expect(sum.sizes.map((s) => s.cut)).toEqual([1.5, 2.5, 6, 10]);
    expect(sum.sizes.reduce((t, s) => t + s.length, 0)).toBeCloseTo(sum.total);
    expect(sum.sizes[0].length).toBeCloseTo(sum.lengths.light);
    expect(sum.sizes[3].length).toBeCloseTo(sum.lengths.entry);
  });
});

describe('a socket wired straight to the main box', () => {
  it('is told from one behind a local box, another socket, or nothing', () => {
    const d = sample();
    const direct = () => ['s', 's2', 'l', 'sb'].map((id) => isDirectSocket(d, byId(d, id)!));
    expect(direct()).toEqual([false, true, false, false]);
    setSource(d, 's', 'm');
    expect(direct()).toEqual([true, true, false, false]);
    setSource(d, 's', 's2');
    expect(direct()).toEqual([false, true, false, false]);
    d.wires = d.wires.filter((w) => w.from !== 's2');
    expect(direct()).toEqual([false, false, false, false]);
  });
  it('has a direct cable, also the part on the floor of the main box', () => {
    const d = sample();
    expect(d.wires.filter((w) => isDirectCable(d, w)).map((w) => w.from)).toEqual(['s2']);
    d.elements.push(el('r', 'riser', 950));
    const leg = (type: 'socket' | 'light'): Wire => ({ id: 'x:leg', from: 'r', to: 'm', kind: type, waypoints: [], through: { type, leg: { floor: 'u', wire: 'x' } } });
    expect([leg('socket'), leg('light')].map((w) => isDirectCable(d, w))).toEqual([true, false]);
  });
  it('can be on another floor, if its riser leads to one', () => {
    const d = sample();
    d.elements.push(el('r', 'riser', 950));
    setSource(d, 's2', 'r');
    expect(isDirectSocket(d, byId(d, 's2')!)).toBe(true);
    from(d, 's2').through = { type: 'socket', open: true };
    expect(isDirectSocket(d, byId(d, 's2')!)).toBe(false);
  });
});

describe('wire-outs', () => {
  const floor = { ceiling_height: 2.7, scale: 0.01 } as Floor;
  it('are wired like what they are a variation of', () => {
    const [d, plain] = [sample(), sample()];
    for (const id of ['s2', 'l']) byId(d, id)!.wireOut = true;
    const look = (x: FloorDesign) => ['s2', 'l'].map((id) => [cableType(x, from(x, id)), cableCut(x, from(x, id), settings)]);
    expect(look(d)).toEqual(look(plain));
    expect(isDirectSocket(d, byId(d, 's2')!)).toBe(true);
    d.elements.push(el('k', 'switch', 800, { controls: ['l', 's2'] }));
    rebuildSwitchWires(d, settings);
    expect(byId(d, 'k')!.controls).toEqual(['l']);
    expect(from(d, 'k').to).toBe('lb');
  });
  it('are counted and named apart, one each', () => {
    const d = sample();
    Object.assign(byId(d, 's2')!, { wireOut: true, count: 3 });
    byId(d, 'l')!.wireOut = true;
    const { counts } = summarize(d, settings, floor);
    expect(counts).toMatchObject({ socket: 1, socket_groups: 1, 'wire_out:socket': 1, 'wire_out:light': 1 });
    expect(counts.light).toBeUndefined();
    expect(['s', 's2', 'l'].map((id) => elementName(d, byId(d, id)!))).toEqual(['Socket 1', 'Power wire-out 1', 'Light wire-out 1']);
  });
  it('for a light are on the wall, not at the ceiling', () => {
    const height = (more: Partial<El>) => elementHeight(el('l', 'light', 0, more), settings, floor);
    expect([height({}), height({ wireOut: true }), height({ wireOut: true, height: 2 })]).toEqual([2.7, 1.8, 2]);
  });
});

describe('sockets in a group', () => {
  const floor = { ceiling_height: 2.7, scale: 0.01 } as Floor;
  it('are all counted, over every floor, on one cable', () => {
    const [d, single] = [sample(), sample()];
    byId(d, 's')!.count = 3;
    const sums = [d, single].map((x) => summarize(x, settings, floor));
    expect(sums.map((s) => [s.counts.socket, s.counts.socket_groups])).toEqual([[4, 2], [2, 2]]);
    expect(sums[0].total).toBeCloseTo(sums[1].total);
    expect(addSummaries(sums).counts).toMatchObject({ socket: 6, socket_groups: 4 });
  });
  it('are in the name, unless it was given', () => {
    const d = sample();
    const name = () => elementName(d, byId(d, 's2')!);
    expect(name()).toBe('Socket 2');
    byId(d, 's2')!.count = 3;
    expect(name()).toBe('Socket 2 ×3');
    byId(d, 's2')!.label = 'Desk';
    expect(name()).toBe('Desk');
  });
});

describe('connectedTo', () => {
  const el = (id: string, kind: El['kind'], more: Partial<El> = {}): El => ({ id, kind, x: 0, y: 0, rot: 0, ...more });
  const wire = (from: string, to: string, kind: Wire['kind']): Wire => ({ id: from + to, from, to, kind, waypoints: [] });
  const d: FloorDesign = {
    walls: [], openings: [], rooms: [],
    elements: [
      el('main', 'main_box'), el('S', 'local_box', { boxType: 'sockets' }), el('L', 'local_box', { boxType: 'lighting' }), el('L2', 'local_box', { boxType: 'lighting' }),
      el('s1', 'socket'), el('s2', 'socket'), el('l1', 'light'), el('l2', 'light'), el('f', 'fan'), el('other', 'light'),
      el('k1', 'switch', { controls: ['l2'] }), el('k2', 'switch', { controls: ['other'] }), el('k3', 'switch'),
    ],
    wires: [
      wire('S', 'main', 'feeder'), wire('L', 'main', 'feeder'), wire('L2', 'main', 'feeder'),
      wire('s1', 'S', 'socket'), wire('s2', 's1', 'socket'),
      wire('l1', 'L', 'light'), wire('l2', 'l1', 'light'), wire('f', 'L', 'fan'), wire('other', 'L2', 'light'),
      wire('k1', 'L', 'switch'), wire('k2', 'L2', 'switch'),
    ],
  };
  it('finds sockets fed directly and through another socket', () => {
    expect([...connectedTo(d, 'S')].sort()).toEqual(['s1', 's2']);
  });
  it('finds lights, fans and their switches, but not those of another box', () => {
    expect([...connectedTo(d, 'L')].sort()).toEqual(['f', 'k1', 'l1', 'l2']);
  });
});

describe('cable colours', () => {
  it('shows a saved old default as the new one, and keeps what was chosen', () => {
    const old = { entry: '#111827', feeder: '#2563eb', socket: '#DC2626', light: '#00ff00' } as never;
    expect(resolveWiring({ colors: old }).colors).toEqual({ ...DEFAULT_WIRING.colors, light: '#00ff00' });
    expect(resolveWiring({ conductors: { phase: '#dc2626', neutral: '#123456', earth: '#65a30d' } }).conductors).toEqual({ ...DEFAULT_WIRING.conductors, neutral: '#123456' });
  });
  it('keeps an old default that was chosen for something else', () => expect(resolveWiring({ colors: { fan: '#dc2626' } as never }).colors.fan).toBe('#dc2626'));
});
