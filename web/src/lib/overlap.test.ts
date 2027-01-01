import { describe, expect, it } from 'vitest';
import type { Look } from '../types';
import { HAIRLINE } from './areas';
import { frameOf, laidFor, type Laid } from './flooring';
import { wholeTiles } from './overlap';
import { common, region, sizeOf, type Region } from './regions';
import { layFloor } from './tiles';

/** 1 plan unit is 1 cm; the floor is 400 by 200, with tiles of 30 by 30. */
const rect = (x1: number, x2: number, y1 = 0, y2 = 200) => region([{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }]);
const laid = (...regions: Region[]): Laid => ({ regions, size: sizeOf(regions) * 1e-4, frame: frameOf({ ...regions[0], size: 0, at: { x: 0, y: 0 } }, 0.01) });
const tile = { w: 0.3, h: 0.3 };
const tiles = (t: Partial<NonNullable<Look['texture']>> = {}): Look => ({ texture: { asset: 't', width: 0.3, turn: 0, corner: 'bl', x: 0, y: 0, fullTiles: true, ...t } });
const plain: Look = { color: '#fff' };
const run = (pieces: { laid: Laid; look?: Look; rank: number }[], joint = 0) => wholeTiles(pieces, () => ({ tile, joint }));
const size = (l: Laid) => +l.size.toFixed(3);
const right = (l: Laid) => Math.max(...l.regions.flatMap((r) => r.outline.map((p) => p.x)));
const together = (list: Laid[]) => list.reduce((sum, l) => sum + l.size, 0);
const shared = (a: Laid, b: Laid) => sizeOf(common(a.regions, b.regions)) * 1e-4;

describe('whole tiles at a cut', () => {
  const [left, rest] = [laid(rect(0, 100)), laid(rect(100, 400))];
  it('move the edge to the next joint when rows are straight', () => {
    const [a, b] = run([{ laid: left, look: tiles(), rank: 1 }, { laid: rest, look: plain, rank: 0 }]);
    expect([right(a), size(a), size(b)]).toEqual([120, 2.4, 5.6]);
    expect(right(run([{ laid: left, look: tiles(), rank: 1 }, { laid: rest, look: plain, rank: 0 }], 0.01)[0])).toBeCloseTo(123.5, 1);
  });
  it('leave everything as it is without them', () => {
    const list = [{ laid: left, look: tiles({ fullTiles: undefined }), rank: 1 }, { laid: rest, look: plain, rank: 0 }];
    expect(run(list)).toEqual([left, rest]);
    expect(wholeTiles([{ laid: left, look: tiles(), rank: 0 }, { laid: rest, rank: 0 }], () => null)).toEqual([left, rest]);
    expect(wholeTiles([{ laid: left, look: tiles(), rank: 0 }, { laid: rest, rank: 0 }], () => ({ tile: { w: 0.01, h: 0.01 }, joint: 0 }))).toEqual([left, rest]);
  });
  it('give steps with shifted and random rows, without gaps or overlaps', () => {
    for (const pattern of [{ kind: 'shift' as const, along: 'x' as const, parts: 2 }, { kind: 'random' as const, along: 'x' as const, seed: 5 }]) {
      for (const joint of [0, 0.004]) {
        const [a, b] = run([{ laid: left, look: tiles({ pattern }), rank: 1 }, { laid: rest, look: plain, rank: 0 }], joint);
        expect(new Set(a.regions[0].outline.map((p) => p.x)).size).toBeGreaterThan(2);
        expect(together([a, b])).toBeCloseTo(8, 2);
        expect(shared(a, b)).toBeCloseTo(0, 4);
      }
    }
  });
  it('are whole when counted, except at the walls', () => {
    const look = tiles();
    const before = layFloor(left, look.texture!, tile);
    const [a] = run([{ laid: left, look, rank: 1 }, { laid: rest, look: plain, rank: 0 }]);
    const after = layFloor(laidFor(a, look), look.texture!, tile);
    expect([before.whole, before.pieces.length]).toEqual([18, 10]);
    expect([after.whole, after.pieces.length]).toEqual([24, 4]);
  });
  it('do so at a slanted cut, and stay within the walls', () => {
    const [one, two] = [region([{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 50, y: 200 }, { x: 0, y: 200 }]), region([{ x: 150, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 50, y: 200 }])];
    const [a, b] = run([{ laid: laid(one), look: tiles(), rank: 1 }, { laid: laid(two), look: plain, rank: 0 }]);
    expect(together([a, b])).toBeCloseTo(8, 2);
    for (const r of a.regions) for (const p of r.outline) expect(p.x >= -0.1 && p.x <= 400.1 && p.y >= -0.1 && p.y <= 200.1).toBe(true);
    expect(a.size).toBeGreaterThan(2);
  });
  it('have no bits of a joint sticking out at a slanted cut', () => {
    const edge = (x: number) => [region([{ x: 0, y: 0 }, { x, y: 0 }, { x: x - 100, y: 200 }, { x: 0, y: 200 }]), region([{ x, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: x - 100, y: 200 }])];
    for (let x = 130; x < 190; x += 2.5) {
      const [one, two] = edge(x);
      const [a, b] = run([{ laid: laid(one), look: tiles(), rank: 1 }, { laid: laid(two), look: plain, rank: 0 }], 0.01);
      expect(together([a, b])).toBeCloseTo(8, 2);
      expect(shared(a, b)).toBeCloseTo(0, 4);
      // Straight steps only.
      for (const { outline } of a.regions) outline.forEach((p, i) => {
        const q = outline[(i + 1) % outline.length];
        expect(Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y))).toBeLessThan(0.1);
      });
    }
  });
  it('do not go around a hole such as a window', () => {
    const wall = [rect(100, 400, 0, 50), rect(100, 105, 50, 150), rect(200, 400, 50, 150), rect(100, 400, 150, 200)];
    const beside = { ...laid(rect(100, 400)), regions: [{ outline: rect(100, 400).outline, holes: [[...rect(105, 200, 50, 150).outline].reverse()] }] };
    const [a] = run([{ laid: left, look: tiles(), rank: 1 }, { laid: { ...beside, size: sizeOf(wall) * 1e-4 }, look: plain, rank: 0 }]);
    expect(size(a)).toBe(2.25);
  });
  it('belong to the piece that was changed last when both keep theirs', () => {
    const [a, b] = run([{ laid: left, look: tiles(), rank: 1 }, { laid: rest, look: tiles({ corner: 'br' }), rank: 2 }]);
    // Ten tiles of the right one fit exactly: it does not need more.
    expect([size(a), size(b)]).toEqual([2, 6]);
    const [c, d] = run([{ laid: left, look: tiles(), rank: 3 }, { laid: rest, look: tiles({ corner: 'br' }), rank: 2 }]);
    expect([size(c), size(d)]).toEqual([2.4, 5.6]);
  });
  it('can cover a narrow piece completely', () => {
    const narrow = laid(rect(100, 110));
    const [, b, c] = run([{ laid: left, look: tiles(), rank: 1 }, { laid: narrow, look: plain, rank: 0 }, { laid: laid(rect(110, 400)), look: plain, rank: 0 }]);
    expect([b.regions, b.size, size(c)]).toEqual([[], 0, 5.6]);
    expect(layFloor(b, tiles().texture!, tile)).toEqual({ whole: 0, pieces: [] });
  });
  it('closes the hairline between pieces', () => {
    const gap = laid(rect(100 + HAIRLINE, 400));
    expect(together(run([{ laid: left, look: tiles(), rank: 1 }, { laid: gap, look: plain, rank: 0 }]))).toBeCloseTo(8, 2);
  });
});
