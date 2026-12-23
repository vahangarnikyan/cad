import { describe, expect, it } from 'vitest';
import type { El, Floor, FloorDesign, Wire } from '../types';
import { connectedTo, CUTS, DEFAULT_WIRING, byId, cableColor, cableCut, cableType, cableWidth, resolveWiring, setSource, summarize } from './wiring';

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
