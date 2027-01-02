import { describe, expect, it } from 'vitest';
import type { PanelSetup, Pt } from '../types';
import { boxWiring, DEVICE_HEIGHT, MODULE, PAD, type BoxWiring } from './boxWiring';
import { addBlocks, addIsolator, addRcd, addTransfer, busesOf, connectTo, editBuild, layoutPanel, panelDevices, placeKey, removeGroup, type Circuit } from './panel';

const circuit = (id: string, type: Circuit['type'], more: Partial<Circuit> = {}): Circuit => ({ id, name: id, short: id, fed: id, areas: [], type, cut: 1.5, cable: 2.5, floor: { id: 'f', idx: 0, name: 'F' }, ...more });
const setup = (more: Partial<PanelSetup> = {}): PanelSetup => ({ range: 'custom', rows: 2, cols: 12, rcd: true, rcdBy: 'floor', ...more });
const four = [circuit('a', 'socket'), circuit('b', 'socket'), circuit('c', 'light'), circuit('d', 'light')];
const build = (circuits: Circuit[], s: PanelSetup, generator?: number) => {
  const layout = layoutPanel(panelDevices(circuits, s, 10, 50, generator), [s.rows, s.cols], s.places);
  return { layout, w: boxWiring(layout, s.cols, 10, busesOf(layout, s), generator) };
};

/** Follows the wires of one conductor from a point to everything that touches their ends. */
function reach(w: BoxWiring, conductor: string, from: Pt) {
  const same = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
  return w.wires.filter((x) => x.conductor === conductor && same(x.points[0], from)).map((x) => x.points[x.points.length - 1]);
}

/** Pieces of wires of different nets that lie on each other, and pieces that run over a device in any way but straight up behind it. */
function faults(circuits: Circuit[], s: PanelSetup, generator?: number) {
  const { layout, w } = build(circuits, s, generator);
  const pieces = w.wires.flatMap((wire) => wire.points.slice(1).map((b, i) => ({ net: `${wire.conductor} ${wire.points[0].x} ${wire.points[0].y}`, a: wire.points[i], b })));
  const box = ({ a, b }: { a: Pt; b: Pt }) => [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
  const found: string[] = [];
  pieces.forEach((p, i) => {
    const [x1, x2, y1, y2] = box(p);
    if (x1 !== x2 && y1 !== y2) found.push('slanted');
    for (const q of pieces.slice(i + 1)) {
      if (q.net === p.net) continue;
      const [u1, u2, v1, v2] = box(q);
      if (x1 === x2 && u1 === u2 && Math.abs(x1 - u1) < 3 && Math.min(y2, v2) > Math.max(y1, v1)) found.push(`${p.net} | ${q.net}`);
      if (y1 === y2 && v1 === v2 && Math.abs(y1 - v1) < 3 && Math.min(x2, u2) > Math.max(x1, u1)) found.push(`${p.net} | ${q.net}`);
    }
    layout.rows.forEach((slots, r) => slots.forEach(({ at, device }) => {
      const [left, top] = [w.rows[r].x + PAD + at * MODULE, w.rows[r].y + PAD];
      if (x2 > left && x1 < left + device.width * MODULE && y2 > top && y1 < top + DEVICE_HEIGHT && !(x1 === x2 && y1 <= top && y2 >= top + DEVICE_HEIGHT && w.passes.some((s) => s.x === x1 && s.y1 === top && s.y2 === top + DEVICE_HEIGHT))) found.push('over ' + device.id);
    }));
  });
  // What is drawn in front of the devices touches none of them.
  for (const piece of w.wires.flatMap((x) => x.visible)) piece.slice(1).forEach((b, i) => {
    const [x1, x2, y1, y2] = box({ a: piece[i], b });
    layout.rows.forEach((slots, r) => slots.forEach(({ at, device }) => {
      const [left, top] = [w.rows[r].x + PAD + at * MODULE, w.rows[r].y + PAD];
      if (x2 >= left && x1 <= left + device.width * MODULE && y2 > top && y1 < top + DEVICE_HEIGHT) found.push('in front of ' + device.id);
    }));
  });
  if (w.wires.some((x) => x.points.some((p) => !Number.isFinite(p.x + p.y)))) found.push('nowhere');
  // Busbars: only the wire that feeds one may touch it, at its first tooth.
  for (const b of w.buses) {
    for (const { a, b: end } of pieces) {
      const [x1, x2, y1, y2] = box({ a, b: end });
      if (x2 > b.x && x1 < b.x + b.width && y2 > b.y && y1 < b.bottom && !(x1 === x2 && (x1 === b.teeth[0] || b.teeth.every((t) => Math.abs(t - x1) >= 3)))) found.push('on a busbar');
    }
    if (!layout.rows.some((slots, r) => b.y >= w.rows[r].y && b.bottom === w.rows[r].y + PAD && slots.length)) found.push('busbar out of place');
  }
  return found;
}

describe('wiring in the main box', () => {
  it('has the earth bar at the top and the neutral bars at the bottom', () => {
    const { w } = build(four, setup());
    expect(w.earth.y).toBeLessThan(w.cables[0].y);
    for (const b of w.neutral) expect(b.y).toBeGreaterThan(w.rows[1].y + DEVICE_HEIGHT);
    // On the right, where the neutrals come down, but not wider than the rows.
    const right = Math.max(...w.neutral.map((b) => b.x + b.width));
    const end = w.rows[0].x + PAD + 12 * MODULE;
    expect(right).toBeLessThanOrEqual(end);
    expect(right).toBeGreaterThan(end - 2 * MODULE);
  });
  it('gives every RCD a neutral bar of its own', () => {
    const { w } = build(four, setup());
    expect(w.neutral.map((b) => [b.label, b.circuits])).toEqual([['N · RCD 1', ['a', 'b']], ['N · RCD 2', ['c', 'd']]]);
    expect(build(four, setup({ circuits: { a: { rcd: null } } })).w.neutral.map((b) => [b.label, b.circuits])).toEqual([['N · Isolator 1', ['a']], ['N · RCD 1', ['b']], ['N · RCD 2', ['c', 'd']]]);
    expect(build(four, setup({ rcd: false })).w.neutral.map((b) => b.circuits.length)).toEqual([4]);
  });
  it('leads from each device to what is behind it', () => {
    const { layout, w } = build(four, setup());
    const pole = (id: string, n: number, y: number) => {
      const s = layout.rows[0].find((x) => x.device.id === id)!;
      return { x: w.rows[0].x + PAD + (s.at + n) * MODULE + (y ? 29 : 19), y: w.rows[0].y + PAD + y };
    };
    const [top, bottom] = [0, DEVICE_HEIGHT];
    expect(reach(w, 'phase', pole('main', 0, bottom))).toEqual([pole('isolator:1', 0, top)]);
    expect(reach(w, 'neutral', pole('main', 1, bottom))).toEqual([pole('isolator:1', 1, top)]);
    expect(reach(w, 'phase', pole('isolator:1', 0, bottom))).toEqual([pole('sockets@f', 0, top), pole('lighting@f', 0, top)]);
    expect(reach(w, 'neutral', pole('isolator:1', 1, bottom))).toEqual([pole('sockets@f', 1, top), pole('lighting@f', 1, top)]);
    expect(reach(w, 'phase', pole('lighting@f', 0, bottom))).toEqual([pole('c', 0, top), pole('d', 0, top)]);
    expect(reach(w, 'neutral', pole('lighting@f', 1, bottom))).toEqual([{ x: w.neutral[1].terminals[0], y: w.neutral[1].y }]);
  });
  it('leads from the supply cable to the first devices when there is no main breaker', () => {
    const s = setup({ noMain: true });
    s.build = editBuild(four, s, (b) => {
      connectTo(b, 'd', addIsolator(b));
      connectTo(b, 'a', null);
    });
    const { layout, w } = build(four, s);
    const input = (id: string, n: number) => {
      const at = layout.rows[0].find((x) => x.device.id === id)!.at;
      return { x: w.rows[0].x + PAD + (at + n) * MODULE + 19, y: w.rows[0].y + PAD };
    };
    const supply = (x: number) => ({ x: w.cables[0].x + x, y: w.cables[0].y + 54 });
    const bar = w.neutral.find((b) => b.key === 'main')!;
    const sorted = (list: Pt[]) => [...list].sort((a, b) => a.y - b.y || a.x - b.x);
    expect(bar).toMatchObject({ label: 'N', circuits: ['a'] });
    expect(sorted(reach(w, 'phase', supply(13)))).toEqual(sorted([input('a', 0), input('isolator:1', 0), input('isolator:2', 0)]));
    expect(sorted(reach(w, 'neutral', supply(25)))).toEqual(sorted([input('isolator:1', 1), input('isolator:2', 1), { x: bar.terminals[0], y: bar.y }]));
  });
  it('leads through distribution blocks, one per conductor, with a wire from each to every device', () => {
    for (const noMain of [false, true]) {
      const s = setup({ noMain, cols: 18 });
      s.build = editBuild(four, s, (b) => {
        connectTo(b, 'a', null);
        connectTo(b, 'lighting@f', null);
        addBlocks(b, four);
      });
      const { layout, w } = build(four, s);
      const top = (id: string, n = 0) => ({ x: w.rows[0].x + PAD + (layout.rows[0].find((x) => x.device.id === id)!.at + n) * MODULE + 19, y: w.rows[0].y + PAD });
      const block = ['cross:1', 'cross:1:n'];
      const out = (i: number, n: number) => ({ x: top(block[n]).x - 5 + 12 * i, y: w.rows[0].y + PAD + DEVICE_HEIGHT });
      const from = (n: number, x: number) => (noMain ? { x: w.cables[0].x + x, y: w.cables[0].y + 54 } : { x: top('main', n).x + 10, y: out(0, 0).y });
      expect(reach(w, 'phase', from(0, 13))).toEqual([top('cross:1')]);
      expect(reach(w, 'neutral', from(1, 25))).toEqual([top('cross:1:n')]);
      const ends = (conductor: string, n: number) => [0, 1, 2].flatMap((i) => reach(w, conductor, out(i, n)));
      expect([...ends('neutral', 0), ...ends('phase', 1)]).toEqual([]);
      const byX = (list: Pt[]) => [...list].sort((a, b) => a.y - b.y || a.x - b.x);
      const cable = w.cables.find((c) => c.circuit?.id === 'a')!;
      expect(byX(ends('phase', 0))).toEqual(byX([top('a'), top('lighting@f'), top('isolator:1')]));
      expect(byX(ends('neutral', 1))).toEqual(byX([{ x: cable.x + 25, y: cable.y + 54 }, top('lighting@f', 1), top('isolator:1', 1)]));
      expect(w.neutral.map((b) => b.key).sort()).toEqual(['lighting@f', 'sockets@f']);
    }
  });
  it('leads utility and generator to an input each of the changeover switch, and keeps the neutrals behind it apart', () => {
    const s = setup({ cols: 18 });
    s.build = editBuild(four, s, (b) => {
      connectTo(b, 'lighting@f', addTransfer(b));
      connectTo(b, 'a', b.transfer!.id);
    });
    const { layout, w } = build(four, s, 6);
    const pole = (id: string, n: number, out = false) => ({ x: w.rows[0].x + PAD + (layout.rows[0].find((x) => x.device.id === id)!.at + n) * MODULE + (out ? 29 : 19), y: w.rows[0].y + PAD + (out ? DEVICE_HEIGHT : 0) });
    const t = 'transfer:1';
    const cable = w.cables[1];
    expect(cable.generator).toBe(true);
    const from = (x: number) => ({ x: cable.x + x, y: cable.y + 54 });
    expect(reach(w, 'phase', from(13))).toEqual([pole(t, 2)]);
    expect(reach(w, 'neutral', from(25))).toEqual([pole(t, 3)]);
    expect(reach(w, 'phase', pole('main', 0, true))).toContainEqual(pole(t, 0));
    expect(reach(w, 'neutral', pole('main', 1, true))).toContainEqual(pole(t, 1));
    expect(reach(w, 'phase', pole(t, 0, true))).toHaveLength(2);
    const bar = w.neutral.find((b) => b.key === t)!;
    expect(bar.circuits).toEqual(['a']);
    expect(reach(w, 'neutral', pole(t, 1, true))).toContainEqual({ x: bar.terminals[0], y: bar.y });
  });
  it('connects only the earth of a generator cable when there is no changeover switch', () => {
    const { w } = build(four, setup(), 6);
    const cable = w.cables[1];
    const on = w.wires.filter((k) => k.points.some((p) => p.y === cable.y + 54 && p.x > cable.x && p.x < cable.x + 50));
    expect(on.map((k) => k.conductor)).toEqual(['earth']);
  });
  it('feeds neighbours through a busbar, with a wire only to the first', () => {
    const s = setup({ bus: true, cols: 18 });
    const { layout, w } = build(four, s);
    const pole = (id: string, n: number, y: number) => ({ x: w.rows[0].x + PAD + (layout.rows[0].find((x) => x.device.id === id)!.at + n) * MODULE + (y ? 29 : 19), y: w.rows[0].y + PAD + y });
    const [top, bottom] = [0, DEVICE_HEIGHT];
    expect(reach(w, 'phase', pole('isolator:1', 0, bottom))).toEqual([pole('sockets@f', 0, top)]);
    expect(reach(w, 'neutral', pole('isolator:1', 1, bottom))).toEqual([pole('sockets@f', 1, top)]);
    expect(reach(w, 'phase', pole('lighting@f', 0, bottom))).toEqual([pole('c', 0, top)]);
    expect(w.buses.map((b) => [b.conductor, b.teeth, b.circuits])).toEqual([
      ['neutral', [pole('sockets@f', 1, top).x, pole('lighting@f', 1, top).x], ['a', 'b', 'c', 'd']],
      ['phase', [pole('sockets@f', 0, top).x, pole('lighting@f', 0, top).x], ['a', 'b', 'c', 'd']],
      ['phase', [pole('a', 0, top).x, pole('b', 0, top).x], ['a', 'b']],
      ['phase', [pole('c', 0, top).x, pole('d', 0, top).x], ['c', 'd']],
    ]);
    expect(w.wires.find((x) => x.points[x.points.length - 1].x === pole('sockets@f', 0, top).x && x.conductor === 'phase')!.circuits).toEqual(['a', 'b', 'c', 'd']);
    // The neutrals of the breakers are still wires.
    expect(w.neutral.map((b) => b.circuits)).toEqual([['a', 'b'], ['c', 'd']]);
  });
  it('goes straight up between devices in the same row', () => {
    const s = setup({ cols: 18 });
    s.build = editBuild(four, s, (b) => addBlocks(b, four));
    const { layout, w } = build(four, s);
    const edge = (id: string, right = 0) => {
      const at = layout.rows[0].find((x) => x.device.id === id)!;
      return w.rows[0].x + PAD + (at.at + right * at.device.width) * MODULE;
    };
    const x = edge('cross:1') + 19;
    const wire = w.wires.find((k) => k.conductor === 'phase' && k.points[k.points.length - 1].x === x)!;
    expect(Math.min(...wire.points.map((p) => p.x))).toBeGreaterThan(edge('main'));
    expect(Math.max(...wire.points.map((p) => p.x))).toBeLessThan(edge('cross:1', 1));
    // The part behind a device is known, with the circuits of all branches.
    expect(w.passes.length).toBeGreaterThan(0);
    for (const p of w.passes) expect(p.y2 - p.y1).toBe(DEVICE_HEIGHT);
  });
  it('does not cross phase and neutral between the supply cable and the main breaker', () => {
    const { w } = build(four, setup());
    const [phase, neutral] = ['phase', 'neutral'].map((c) => w.wires.find((k) => k.conductor === c && k.points[0].y === w.cables[0].y + 54 && k.points[0].x < w.cables[0].x + 50)!.points.map((p) => p.x));
    expect(Math.max(...phase)).toBeLessThan(Math.min(...neutral));
  });
  it('keeps those wires closer to the devices than all that pass by', () => {
    const c = Array.from({ length: 9 }, (_, i) => circuit('c' + i, i % 2 ? 'socket' : 'light'));
    const s = setup({ cols: 18 });
    s.build = editBuild(c, s, (b) => addBlocks(b, c));
    const { layout, w } = build(c, s);
    const row = w.rows[0].y;
    const hops = ['cross:1', 'cross:1:n', 'isolator:1'].flatMap((id) => {
      const x = w.rows[0].x + PAD + layout.rows[0].find((k) => k.device.id === id)!.at * MODULE + 19;
      return w.wires.filter((k) => k.points[k.points.length - 1].x === x && k.points[k.points.length - 1].y === row + PAD);
    });
    expect(hops).toHaveLength(3);
    // Sideways pieces above the first row.
    const flat = (k: (typeof w.wires)[number]) => k.points.slice(1).filter((p, i) => p.y === k.points[i].y && p.y < row).map((p) => p.y);
    const others = w.wires.filter((k) => k.conductor !== 'earth' && k.circuits.length === 1 && k.cut === 2.5).flatMap(flat);
    expect(others.length).toBeGreaterThan(9);
    expect(Math.min(...hops.flatMap(flat))).toBeGreaterThan(Math.max(...others));
  });
  it('goes around the rows for everything else', () => {
    // Each device in a row of its own: main breaker, isolator, RCDs, breakers.
    const at = (row: number, n: number) => ({ row, at: n });
    const s = setup({ rows: 4, places: { main: at(0, 0), 'isolator:isolator:1': at(1, 0), 'rcd:sockets@f': at(2, 0), 'rcd:lighting@f': at(2, 2), 'breaker:a': at(3, 0), 'breaker:b': at(3, 1), 'breaker:c': at(3, 2), 'breaker:d': at(3, 3) } });
    const { w } = build(four, s);
    expect(w.passes).toEqual([]);
    // From the breakers to their cables, beside the rows.
    const [left, right] = [w.rows[0].x, w.rows[0].x + 12 * MODULE + 2 * PAD];
    const cables = w.wires.filter((k) => k.conductor === 'phase' && k.cut === 2.5);
    expect(cables).toHaveLength(4);
    for (const k of cables) expect(k.points.some((p) => p.x < left || p.x > right)).toBe(true);
  });
  it('still finds a way when there is no room behind the devices', () => {
    const c = Array.from({ length: 40 }, (_, i) => circuit('c' + i, 'socket'));
    const s = setup({ rows: 7, cols: 6, rcd: false });
    const { w } = build(c, s);
    expect(faults(c, s)).toEqual([]);
    expect(w.wires.filter((x) => x.conductor === 'neutral' && x.circuits.length === 1)).toHaveLength(w.cables.length - 1);
  });
  it('brings phase, neutral and earth to every cable', () => {
    const { w } = build(four, setup());
    expect(w.cables.map((c) => c.circuit?.id)).toEqual([undefined, 'a', 'b', 'c', 'd']);
    for (const c of w.cables.slice(1)) {
      const ends = w.wires.filter((x) => x.circuits.length === 1 && x.circuits[0] === c.circuit!.id && x.cut === 2.5);
      expect(ends.map((x) => x.conductor).sort()).toEqual(['earth', 'neutral', 'phase']);
      // Side by side out of the same end of the cable, and only earth goes on to the earth bar.
      const cores = ends.flatMap((e) => e.points.filter((p) => p.y === c.y + 54 && p.x > c.x && p.x < c.x + 50).map((p) => p.x));
      expect(new Set(cores).size).toBe(3);
      expect(ends.filter((e) => e.points.some((p) => p.y <= w.earth.y + 12)).map((e) => e.conductor)).toEqual(['earth']);
      for (const e of ends) expect(e.points.some((p) => p.x >= c.x && p.x <= c.x + MODULE && p.y >= c.y && p.y <= c.y + 54)).toBe(true);
    }
  });
  describe('with many cables', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => circuit('c' + i, 'socket'));
    const lines = (n: number, cols = 12) => new Set(build(many(n), setup({ cols })).w.cables.map((c) => c.y)).size;
    it('has them above and below the earth bar, once they are wider than the rows', () => {
      expect([lines(8), lines(9), lines(13, 18), lines(14, 18)]).toEqual([1, 2, 1, 2]);
      const { w } = build(many(12), setup());
      expect(w.cables.map((c) => c.y < w.earth.y)).toEqual(w.cables.map((_, i) => i % 2 === 0));
      expect(w.earth.width).toBeLessThan(13 * 60 * 0.75);
    });
    it('keeps cables, the bar and the wires of others apart', () => {
      for (const n of [9, 12, 21]) {
        const { w } = build(many(n), setup());
        const over = (c: Pt, x1: number, x2: number, y1: number, y2: number) => x2 > c.x && x1 < c.x + 50 && y2 > c.y && y1 < c.y + 54;
        for (const c of w.cables) {
          expect(over(c, w.earth.x, w.earth.x + w.earth.width, w.earth.y, w.earth.y + 12)).toBe(false);
          for (const o of w.cables) if (o !== c) expect(over(c, o.x, o.x + 50, o.y, o.y + 54)).toBe(false);
          for (const { points } of w.wires) points.slice(1).forEach((b, i) => {
            const a = points[i];
            expect(over(c, Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y))).toBe(false);
          });
        }
      }
    });
    it('brings phase, neutral and earth to each', () => {
      const { w } = build(many(12), setup());
      for (const c of w.cables.slice(1)) {
        const mine = w.wires.filter((x) => x.circuits.length === 1 && x.circuits[0] === c.circuit!.id && x.cut === 2.5);
        const starts = mine.flatMap((x) => [x.points[0], x.points[x.points.length - 1]].filter((p) => p.y === c.y + 54 && p.x > c.x && p.x < c.x + 50).map((p) => [x.conductor, p.x - c.x]));
        expect(starts.sort()).toEqual([['earth', 37], ['neutral', 25], ['phase', 13]]);
      }
    });
  });
  it('never lays wires on each other or over a device, wherever the devices are', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 300; i++) {
      const generator = i % 2 ? 6 : undefined;
      const circuits = Array.from({ length: rnd(22) }, (_, k) => circuit('c' + k, rnd(2) ? 'socket' : 'light', { floor: { id: 'f' + rnd(3), idx: 0, name: '' } }));
      const s = setup({ bus: i % 5 < 3, noMain: i % 3 === 0, rows: 1 + rnd(4), cols: 6 + rnd(18), rcd: rnd(5) > 0, circuits: Object.fromEntries(circuits.filter(() => !rnd(5)).map((c) => [c.id, { rcd: null }])) });
      if (rnd(2)) {
        s.build = editBuild(circuits, s, (b) => {
          const feeders = [null, addIsolator(b), addRcd(b), addRcd(b, null), ...b.rcds.map((r) => r.id)];
          for (const c of circuits) if (rnd(2)) connectTo(b, c.id, feeders[rnd(feeders.length)]);
          for (const r of b.rcds) if (rnd(2)) connectTo(b, r.id, feeders[rnd(2)]);
          if (!rnd(3)) removeGroup(b, 'isolator:1');
          if (i % 7 < 4) {
            const id = addTransfer(b);
            for (const x of [...circuits, ...b.rcds, ...b.isolators]) if (!rnd(3)) connectTo(b, x.id, id);
          }
          if (i % 4 < 2) {
            const id = addBlocks(b, circuits);
            for (const c of circuits) if (!rnd(4)) connectTo(b, c.id, id);
          }
        });
      }
      if (rnd(3)) s.places = Object.fromEntries(panelDevices(circuits, s, 10, 50, generator).map((d) => [placeKey(d), { row: rnd(s.rows), at: rnd(s.cols) }]));
      expect(faults(circuits, s, generator)).toEqual([]);
      // Beside the rows, phases are on the left and neutrals on the right.
      const { w } = build(circuits, s, generator);
      for (const k of w.wires) for (const p of k.points) if (p.x < w.rows[0].x) expect(k.conductor).toBe('phase');
    }
  });
});
