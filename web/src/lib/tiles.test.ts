import { describe, expect, it } from 'vitest';
import type { Finish, Floor, TileSetup } from '../types';
import { texturePoint, withJoints } from './space/coats';
import type { Panel } from './space/faces';
import { wholePatch } from './walls/patches';
import { TILE_DEFAULTS, countTiles, layTiles, materialsOf, tileSize, tilesForPieces } from './tiles';
import type { Face } from './walls/faces';

const tile = { w: 0.6, h: 0.3 };
const placed = { asset: 'x', width: 0.6, turn: 0, corner: 'bl', x: 0, y: 0 } as const;
/** Its start is on the left for somebody in front of it. */
const face = { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, normal: { x: 0, y: 1 } };
const lay = (length: number, height: number, more: Partial<NonNullable<Finish['texture']>> = {}, panels: Panel[] = [{ from: 0, to: length, bottom: 0, top: height }], on = face) =>
  layTiles(on, panels, { ...placed, ...more }, tile, length, height);
const sizes = (l: { pieces: { w: number; h: number }[] }) => [...new Set(l.pieces.map((p) => `${Math.round(p.w * 1000)}x${Math.round(p.h * 1000)}`))].sort();
const strips = (n: number, w: number, h = 0.3) => Array.from({ length: n }, () => ({ w, h }));

describe('tiles on a wall', () => {
  it('counts whole tiles, and cuts strips from as few as possible', () => {
    const l = lay(3.15, 2.7);
    expect([l.whole, l.pieces.length, sizes(l)]).toEqual([45, 9, ['150x300']]);
    expect(countTiles([l], tile, { ...TILE_DEFAULTS, perBox: 8 })).toEqual({ whole: 45, cut: 9, tiles: 48, buy: 53, boxes: 7 });
  });
  it('cuts nothing where the wall is a number of tiles, in every corner', () => {
    for (const corner of ['bl', 'tl', 'tr', 'br'] as const) expect(lay(3, 2.7, { corner })).toEqual({ whole: 45, pieces: [] });
  });
  it('cuts both ends after a shift, and turned tiles across', () => {
    const l = lay(3, 2.7, { x: 0.2 });
    expect([l.whole, sizes(l)]).toEqual([36, ['200x300', '400x300']]);
    // Standing, 0.3 wide: the end of 0.15 is half of the tile's height.
    expect(sizes(lay(3.15, 2.4, { turn: 90 }))).toEqual(['600x150']);
  });
  it('leaves out a door, and takes a piece around its corner as one', () => {
    const panels = [{ from: 0, to: 1, bottom: 0, top: 2.7 }, { from: 1, to: 1.9, bottom: 2.1, top: 2.7 }, { from: 1.9, to: 3, bottom: 0, top: 2.7 }];
    const l = lay(3, 2.7, {}, panels);
    expect(l.whole).toBe(2 * 5 + 7 * 2);
    expect(l.pieces).toHaveLength(14);
    // The top of the door cuts through tiles: those at its corners are L-shaped, and need a whole one.
    const low = lay(3, 2.7, {}, panels.map((p, i) => (i === 1 ? { ...p, bottom: 2 } : p)));
    expect(sizes(low)).toContain('600x300');
  });
  it('makes two pieces of a tile that a narrow opening divides', () => {
    const l = lay(0.6, 0.3, {}, [{ from: 0, to: 0.2, bottom: 0, top: 0.3 }, { from: 0.3, to: 0.6, bottom: 0, top: 0.3 }]);
    expect([l.whole, sizes(l)]).toEqual([0, ['200x300', '300x300']]);
  });
  it('counts from the other side when the face starts on the right', () => {
    const back = { ...face, normal: { x: 0, y: -1 } };
    const panels = [{ from: 0.6, to: 3.15, bottom: 0, top: 0.3 }];
    expect([lay(3.15, 0.3, {}, panels).whole, lay(3.15, 0.3, {}, panels, back).whole]).toEqual([4, 4]);
    expect([sizes(lay(3.15, 0.3, {}, panels)), sizes(lay(3.15, 0.3, {}, panels, back))]).toEqual([['150x300'], ['150x300']]);
    expect(lay(3, 0.3, {}, [{ from: 0, to: 0.7, bottom: 0, top: 0.3 }], back).pieces[0].w).toBeCloseTo(0.1);
  });
});

describe('joints between tiles', () => {
  const full = (length: number, height: number) => [{ from: 0, to: length, bottom: 0, top: height }];
  const joined = (length: number, height: number, joint: number, more: Partial<NonNullable<Finish['texture']>> = {}, panels: Panel[] = full(length, height)) =>
    layTiles(face, panels, { ...placed, ...more }, tile, length, height, joint);
  const CORNERS = ['bl', 'tl', 'tr', 'br'] as const;

  it('make the last tile of a row smaller', () => {
    const l = joined(3, 0.3, 0.003);
    expect([l.whole, sizes(l)]).toEqual([4, ['588x300']]);
  });
  it('are not at the edges of the wall, in every corner', () => {
    // Five tiles with four joints, nine with eight.
    for (const corner of CORNERS) expect(joined(3.012, 2.724, 0.003, { corner })).toEqual({ whole: 45, pieces: [] });
    expect(joined(5 * 0.3 + 4 * 0.003, 4 * 0.6 + 3 * 0.003, 0.003, { turn: 90 })).toEqual({ whole: 20, pieces: [] });
  });
  it('need no piece of tile where the wall ends in one', () => {
    for (const corner of CORNERS) expect(joined(0.602, 0.302, 0.003, { corner })).toEqual({ whole: 1, pieces: [] });
  });
  it('can lie behind the side of a door', () => {
    const l = joined(1.206, 0.3, 0.006, {}, [{ from: 0, to: 0.603, bottom: 0, top: 0.3 }]);
    expect(l).toEqual({ whole: 1, pieces: [] });
  });
  it('change nothing when there are none', () => {
    for (const corner of CORNERS) expect(joined(3.17, 2.6, 0, { corner, x: 0.1, turn: 90 })).toEqual(lay(3.17, 2.6, { corner, x: 0.1, turn: 90 }));
    const t = { ...placed };
    expect(withJoints(t, 0.5, { across: 2, down: 2, joint: 0 })).toEqual({ texture: t, ratio: 0.5 });
  });
  it('are drawn where they are counted', () => {
    // One tile in a picture: its middle is at half of the picture, and half a joint is around it.
    const [length, height, joint] = [3.1, 2.5, 0.01];
    for (const corner of CORNERS) {
      for (const turn of [0, 90, 180, 270] as const) {
        const { texture, ratio } = withJoints({ ...placed, corner, turn }, 0.5, { across: 1, down: 1, joint });
        const [w, h] = turn % 180 ? [0.3, 0.6] : [0.6, 0.3];
        const at = (x: number, y: number) => texturePoint(texture, ratio, length, height, corner.endsWith('r') ? length - x : x, corner.startsWith('t') ? height - y : y).map((v) => ((v % 1) + 1) % 1);
        for (const [x, y] of [[w / 2, h / 2], [w * 1.5 + joint, h / 2], [w / 2, h * 1.5 + joint]]) for (const v of at(x, y)) expect(v).toBeCloseTo(0.5);
        // The middle of a joint is the edge of the picture.
        expect(at(w + joint / 2, h / 2).some((v) => Math.min(v, 1 - v) < 1e-6)).toBe(true);
      }
    }
  });
});

describe('cut pieces', () => {
  it('share a tile when they fit, whatever their share of it', () => {
    expect(tilesForPieces([...strips(1, 0.36), ...strips(1, 0.2)], tile)).toBe(1);
    // Two halves do not: the saw takes some.
    expect(tilesForPieces(strips(2, 0.3), tile)).toBe(2);
    expect(tilesForPieces(strips(2, 0.298), tile)).toBe(1);
  });
  it('come out of what is left in both directions', () => {
    expect(tilesForPieces([{ w: 0.4, h: 0.2 }, { w: 0.15, h: 0.3 }, { w: 0.4, h: 0.09 }], tile)).toBe(1);
  });
  it('are only turned when that is allowed', () => {
    const list = [{ w: 0.3, h: 0.3 }, { w: 0.1, h: 0.29 }, { w: 0.29, h: 0.1 }];
    expect([tilesForPieces([{ w: 0.45, h: 0.3 }, { w: 0.29, h: 0.14 }], tile), tilesForPieces([{ w: 0.45, h: 0.3 }, { w: 0.29, h: 0.14 }], tile, true)]).toEqual([2, 1]);
    expect(tilesForPieces(list, tile, true)).toBeLessThanOrEqual(tilesForPieces(list, tile));
  });
  it('need nothing when there are none', () => expect(tilesForPieces([], tile)).toBe(0));
  it('never need less than their surface, nor more than one tile each', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let run = 0; run < 50; run++) {
      const list = Array.from({ length: 40 }, () => ({ w: 0.02 + random() * 0.58, h: 0.02 + random() * 0.28 }));
      const n = tilesForPieces(list, tile, run % 2 === 0);
      expect(n).toBeGreaterThanOrEqual(Math.ceil(list.reduce((s, p) => s + p.w * p.h, 0) / 0.18 - 1e-6));
      expect(n).toBeLessThanOrEqual(40);
    }
  });
});

describe('the summary', () => {
  const setup: TileSetup = { across: 2, down: 2, perBox: null, reserve: 0, turning: false };
  const floor = { ceiling_height: 0.3, scale: 0.01, design: { walls: [] } } as unknown as Floor;
  const wall = (length: number): Face => ({ ...face, key: String(length), area: null, b: { x: length * 100, y: 0 }, segs: [], openings: [], tops: [{ from: 0, to: length * 100, top: 0.3 }] });
  /** A picture of 1.2 by 0.6 with four tiles. */
  const tiled = (length: number, width = 1.2) => ({ floor, patch: wholePatch(wall(length), 0.01), finish: { texture: { ...placed, width } } as Finish });

  it('finds the size of a tile in the picture', () => expect(tileSize(1.2, 0.5, setup)).toEqual(tile));
  it('uses leftovers of one wall on another', () => {
    // 0.2 left over from each: both ends come out of one tile.
    const [line, ...more] = materialsOf([tiled(0.8), tiled(0.8)], { x: setup }, () => 0.5);
    expect(more).toEqual([]);
    expect(line.count).toMatchObject({ whole: 2, cut: 2, tiles: 3 });
    expect(line.walls).toBeCloseTo(0.48);
  });
  it('lays the tiles with their joints', () => {
    const [line] = materialsOf([tiled(3)], { x: { ...setup, joint: 0.003 } }, () => 0.5);
    expect(line).toMatchObject({ joint: 0.003, count: { whole: 4, cut: 1, tiles: 5 } });
  });
  it('has a line for each size, and only m² for the rest', () => {
    const color = { floor, patch: wholePatch(wall(1), 0.01), finish: { color: '#f00' } as Finish };
    expect(materialsOf([tiled(0.6), tiled(0.6, 0.6), color], { x: setup }, () => 0.5).map((m) => [m.asset ?? m.color, m.count?.tiles])).toEqual([['x', 1], ['x', 4], ['#f00', undefined]]);
    expect(materialsOf([tiled(0.6), tiled(0.6, 0.6)], {}, () => 0.5)).toMatchObject([{ asset: 'x', walls: 0.36, floors: 0, ceilings: 0 }]);
  });
  it('does not count tiles that are too small', () => {
    const [line] = materialsOf([tiled(0.6, 0.02)], { x: setup }, () => 0.5);
    expect([!!line.tile, line.count]).toEqual([true, undefined]);
  });
});
