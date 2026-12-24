import { describe, expect, it } from 'vitest';
import type { Floor, Look, TileSetup } from '../types';
import { findAreas } from './areas';
import { groundsOf, reachOf, withinRect } from './flooring';
import { APART, shiftsOf, tileGrid, type Pattern } from './patterns';
import { rowPanels, texturePoint, withJoints } from './space/coats';
import type { Panel } from './space/faces';
import { TILE_DEFAULTS, countTiles, layFloor, layTiles } from './tiles';
import type { Face } from './walls/faces';

type Placed = NonNullable<Look['texture']>;
const tile = { w: 0.6, h: 0.3 };
const placed = { asset: 'x', width: 0.6, turn: 0, corner: 'bl', x: 0, y: 0 } as const;
const face = { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, normal: { x: 0, y: 1 } } as Face;
const back = { ...face, normal: { x: 0, y: -1 } };
const full = (length: number, height: number): Panel[] => [{ from: 0, to: length, bottom: 0, top: height }];
const lay = (length: number, height: number, more: Partial<Placed> = {}, joint = 0, panels = full(length, height)) => layTiles(face, panels, { ...placed, ...more }, tile, length, height, joint);
const sizes = (l: { pieces: { w: number; h: number }[] }) => [...new Set(l.pieces.map((p) => `${Math.round(p.w * 1000)}x${Math.round(p.h * 1000)}`))].sort();
const CORNERS = ['bl', 'tl', 'tr', 'br'] as const;
const half: Pattern = { kind: 'shift', along: 'x', parts: 2 };
const random: Pattern = { kind: 'random', along: 'x', seed: 5 };

describe('how far rows are moved', () => {
  it('goes on by the same part, and starts again', () => {
    expect([-1, 0, 1, 2, 3].map(shiftsOf({ ...half, parts: 3 }))).toEqual([2 / 3, 0, 1 / 3, 2 / 3, 0]);
  });
  it('is random, but always the same, and never close to the row beside it', () => {
    for (let seed = 1; seed < 30; seed++) {
      const [one, other] = [shiftsOf({ ...random, seed }), shiftsOf({ ...random, seed })];
      expect([one(0), one(9), one(-4)]).toEqual([0, other(9), other(-4)]);
      for (let row = -30; row < 30; row++) {
        const d = Math.abs(one(row) - one(row + 1));
        expect(Math.min(d, 1 - d)).toBeGreaterThanOrEqual(APART - 1e-9);
      }
    }
    const shifts = Array.from({ length: 40 }, (_, i) => shiftsOf(random)(i).toFixed(3));
    expect(new Set(shifts).size).toBeGreaterThan(35);
    expect(shiftsOf({ ...random, seed: 6 })(3)).not.toBe(shiftsOf(random)(3));
  });
});

describe('counting shifted rows', () => {
  it('has half a tile at both ends of every second row, in every corner', () => {
    for (const corner of CORNERS) {
      const l = lay(3, 1.2, { corner, pattern: half });
      expect([corner, l.whole, l.pieces.length, sizes(l)]).toEqual([corner, 2 * 5 + 2 * 4, 4, ['300x300']]);
    }
    // The saw takes some, so that two halves do not come out of one tile.
    expect(countTiles([lay(3, 1.2, { pattern: half })], tile, TILE_DEFAULTS).tiles).toBe(22);
  });
  it('has whole tiles in the first row, from the corner on', () => {
    // Two rows: the lower or the upper one is whole.
    const low = [{ from: 0, to: 3, bottom: 0, top: 0.3 }];
    expect([lay(3, 0.6, { pattern: half }, 0, low).whole, lay(3, 0.6, { corner: 'tl', pattern: half }, 0, low).whole]).toEqual([5, 4]);
  });
  it('moves columns up and down', () => {
    const l = lay(1.2, 1.5, { pattern: { ...half, along: 'y' } });
    expect([l.whole, sizes(l)]).toEqual([5 + 4, ['600x150']]);
  });
  it('moves the way it is seen, also when tiles are turned', () => {
    const l = lay(1.5, 1.2, { turn: 90, pattern: half });
    // Standing, 0.3 wide: half of that.
    expect([l.whole, sizes(l)]).toEqual([5 + 4, ['600x150']]);
  });
  it('has thirds', () => {
    const l = lay(3, 0.9, { pattern: { ...half, parts: 3 } });
    expect([l.whole, sizes(l)]).toEqual([5 + 4 + 4, ['200x300', '400x300']]);
  });
  it('keeps the joints', () => {
    // Half of 603 is 301.5, and 3 of that is the joint.
    const l = lay(3.012, 0.603, { pattern: half }, 0.003);
    expect([l.whole, l.pieces.length]).toEqual([5 + 4, 2]);
    for (const p of l.pieces) expect(p.w).toBeCloseTo(0.2985, 6);
  });
  it('covers the same surface in every pattern, around a door', () => {
    const panels = [{ from: 0, to: 1, bottom: 0, top: 2.7 }, { from: 1, to: 1.9, bottom: 2.1, top: 2.7 }, { from: 1.9, to: 3.1, bottom: 0, top: 2.7 }];
    for (const along of ['x', 'y'] as const) for (const pattern of [undefined, { ...half, along }, { ...random, along }]) {
      const l = lay(3.1, 2.7, { pattern }, 0, panels);
      // Corners of the door make pieces that need more than their own surface.
      const surface = l.whole * 0.18 + l.pieces.reduce((s, p) => s + p.w * p.h, 0);
      expect(surface).toBeGreaterThan(3.1 * 2.7 - 0.9 * 2.1 - 1e-6);
      expect(surface).toBeLessThan(3.1 * 2.7 - 0.9 * 2.1 + 0.4);
    }
  });
  it('leaves tiles that are too small side by side', () => {
    const small = { w: 0.01, h: 0.01 };
    expect(tileGrid({ ...placed, pattern: half }, small, 1, 1).shifted).toBe(false);
  });
});

describe('drawing shifted rows', () => {
  const setup: TileSetup = { ...TILE_DEFAULTS, across: 2, down: 3, joint: 0.01 };
  const panels = [{ from: 0, to: 1, bottom: 0, top: 2.5 }, { from: 1.8, to: 3.1, bottom: 0, top: 2.5 }];
  const [length, height] = [3.1, 2.5];
  it('has every tile where it is counted, and covers all of the wall', () => {
    for (const on of [face, back]) for (const corner of CORNERS) for (const turn of [0, 90, 180, 270] as const) for (const along of ['x', 'y'] as const) for (const kind of ['shift', 'random'] as const) {
      const t: Placed = { ...placed, width: 1.2, corner, turn, pattern: { kind, along, parts: 3, seed: 4 } };
      // Six tiles of 0.6 by 0.3 in a picture.
      const { texture, ratio } = withJoints(t, 0.75, setup);
      const rows = rowPanels(on, panels, t, texture, tile, setup, length, height);
      expect(rows.reduce((s, { panel: p }) => s + (p.to - p.from) * (p.top - p.bottom), 0)).toBeCloseTo(2.3 * 2.5, 5);
      const right = (along: number) => (on === face ? along : length - along);
      let seen = 0;
      for (const c of tileGrid(t, tile, length, height, setup.joint).cells({ x1: 0, x2: length, y1: 0, y2: height })) {
        const [x, y] = [(c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2];
        const row = rows.find(({ panel: p }) => right(x) > p.from && right(x) < p.to && y > p.bottom && y < p.top);
        if (!row) continue;
        seen++;
        // The middle of a tile is in the middle of one of the parts of the picture.
        const [u, v] = texturePoint(row.texture, ratio, length, height, x, y);
        for (const w of [u * setup.across, v * setup.down]) expect(Math.abs(w - Math.floor(w) - 0.5)).toBeLessThan(1e-6);
      }
      expect(seen).toBeGreaterThan(15);
    }
  });
  it('covers all of a floor, and counts it', () => {
    const points = [[-10, -10], [610, -10], [560, 410], [-10, 310], [-10, -10]].map(([x, y]) => ({ x, y }));
    const f = { id: 'f', ceiling_height: 3, scale: 0.01, design: { walls: [{ id: 'o', points, thickness: [20, 20, 20, 20] }], openings: [], rooms: [], elements: [], wires: [] } } as unknown as Floor;
    const [ground] = groundsOf(f, findAreas(f.design, 0.01));
    const area = (ring: { x: number; y: number }[]) => Math.abs(ring.reduce((s, a, i) => s + a.x * ring[(i + 1) % ring.length].y - a.y * ring[(i + 1) % ring.length].x, 0)) / 2 / 1e4;
    for (const pattern of [half, { ...random, along: 'y' as const }]) {
      const t = { ...placed, pattern };
      const parts = [...tileGrid(t, tile, ground.frame.length, ground.frame.height, 0.003).bands(reachOf(ground))].flatMap((b) => withinRect(ground, b));
      expect(parts.reduce((s, r) => s + area(r.outline), 0)).toBeCloseTo(ground.size, 2);
      const l = layFloor(ground, t, tile);
      expect(l.whole * 0.18 + l.pieces.reduce((s, p) => s + p.w * p.h, 0)).toBeGreaterThan(ground.size - 0.01);
    }
  });
});
