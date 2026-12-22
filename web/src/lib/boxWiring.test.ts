import { describe, expect, it } from 'vitest';
import type { PanelSetup, Pt } from '../types';
import { boxWiring, DEVICE_HEIGHT, MODULE, PAD, type BoxWiring } from './boxWiring';
import { addIsolator, addRcd, connectTo, editBuild, layoutPanel, panelDevices, placeKey, removeGroup, type Circuit } from './panel';

const circuit = (id: string, type: Circuit['type'], more: Partial<Circuit> = {}): Circuit => ({ id, name: id, short: id, fed: id, areas: [], type, cut: 1.5, cable: 2.5, floor: { id: 'f', idx: 0, name: 'F' }, ...more });
const setup = (more: Partial<PanelSetup> = {}): PanelSetup => ({ range: 'custom', rows: 2, cols: 12, rcd: true, rcdBy: 'floor', ...more });
const four = [circuit('a', 'socket'), circuit('b', 'socket'), circuit('c', 'light'), circuit('d', 'light')];
const build = (circuits: Circuit[], s: PanelSetup) => {
  const layout = layoutPanel(panelDevices(circuits, s, 10), [s.rows, s.cols], s.places);
  return { layout, w: boxWiring(layout, s.cols, 10) };
};

/** Follows the wires of one conductor from a point to everything that touches their ends. */
function reach(w: BoxWiring, conductor: string, from: Pt) {
  const same = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
  return w.wires.filter((x) => x.conductor === conductor && same(x.points[0], from)).map((x) => x.points[x.points.length - 1]);
}

/** Pieces of wires of different nets that lie on each other, and pieces that run over a device. */
function faults(circuits: Circuit[], s: PanelSetup) {
  const { layout, w } = build(circuits, s);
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
      if (x2 > left && x1 < left + device.width * MODULE && y2 > top && y1 < top + DEVICE_HEIGHT) found.push('over ' + device.id);
    }));
  });
  return found;
}

describe('wiring in the main box', () => {
  it('has the earth bar at the top and the neutral bars at the bottom', () => {
    const { w } = build(four, setup());
    expect(w.earth.y).toBeLessThan(w.cables[0].y);
    for (const b of w.neutral) expect(b.y).toBeGreaterThan(w.rows[1].y + DEVICE_HEIGHT);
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
        expect(starts.sort()).toEqual([['earth', 37], ['neutral', 13], ['phase', 25]]);
      }
    });
  });
  it('never lays wires on each other or over a device, wherever the devices are', () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 150; i++) {
      const circuits = Array.from({ length: rnd(22) }, (_, k) => circuit('c' + k, rnd(2) ? 'socket' : 'light', { floor: { id: 'f' + rnd(3), idx: 0, name: '' } }));
      const s = setup({ rows: 1 + rnd(4), cols: 6 + rnd(18), rcd: rnd(5) > 0, circuits: Object.fromEntries(circuits.filter(() => !rnd(5)).map((c) => [c.id, { rcd: null }])) });
      if (rnd(2)) {
        s.build = editBuild(circuits, s, (b) => {
          const feeders = [null, addIsolator(b), addRcd(b), addRcd(b, null), ...b.rcds.map((r) => r.id)];
          for (const c of circuits) if (rnd(2)) connectTo(b, c.id, feeders[rnd(feeders.length)]);
          for (const r of b.rcds) if (rnd(2)) connectTo(b, r.id, feeders[rnd(2)]);
          if (!rnd(3)) removeGroup(b, 'isolator:1');
        });
      }
      if (rnd(3)) s.places = Object.fromEntries(panelDevices(circuits, s, 10).map((d) => [placeKey(d), { row: rnd(s.rows), at: rnd(s.cols) }]));
      expect(faults(circuits, s)).toEqual([]);
    }
  });
});
