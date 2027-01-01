import { HAIRLINE } from './areas';
import { cutter, laidFor, reachOf, type Laid } from './flooring';
import { canCount, tileGrid, type Piece } from './patterns';
import { common, fuse, region, sizeOf, without, type Region } from './regions';
import type { Look, Pt } from '../types';

/**
 * Whole tiles at cuts. A piece can keep the tiles at its edges whole: then they go on across a cut, and the piece beside
 * it starts where they end. They still end at walls, doors, windows and columns. Only what is shown and counted changes:
 * finishes stay tied to the pieces as they were cut.
 */

/** Smaller parts of a tile, in meters across, do not count. */
const EPS = 0.0005;
/** In m²: no difference at all, but for rounding. */
const HAIR = 1e-7;
/** In m²: smaller pieces are leftovers. */
const LEAST = 1e-5;

export interface Covered<T extends Laid> {
  laid: T;
  look?: Look;
  /** The one that was changed last comes first. */
  rank: number;
}
/** tileOf: the tile of a finish and the joint around it, when it is known. pieces: all of one surface. Gives their shapes, in the same order. */
export function wholeTiles<T extends Laid>(pieces: Covered<T>[], tileOf: (t: NonNullable<Look['texture']>) => { tile: Piece; joint: number } | null): T[] {
  const out = pieces.map((p) => p.laid);
  const full = pieces.flatMap((p, i) => {
    const t = p.look?.texture;
    const size = t?.fullTiles ? tileOf(t) : null;
    return t && size && canCount(size.tile) && p.laid.regions.length ? [{ ...p, i, t, ...size }] : [];
  });
  if (!full.length || pieces.length < 2) return out;
  const all = fuse(pieces.flatMap((p) => p.laid.regions), 3 * HAIRLINE);
  const scale = pieces[0].laid.frame.scale;
  let taken: Region[] = [];
  const put = (i: number, regions: Region[]) => {
    const kept = regions.filter((r) => sizeOf([r]) * scale ** 2 > LEAST);
    out[i] = { ...out[i], regions: kept, size: sizeOf(kept) * scale ** 2 };
  };
  const cuts = pieces.map((p) => p.laid.regions);
  const done = new Set<number>();
  for (const { laid, look, i, t, tile, joint } of full.sort((a, b) => b.rank - a.rank)) {
    const on = laidFor({ ...laid, regions: cuts[i] }, look!);
    const { frame } = on;
    const grid = tileGrid(t, tile, frame.length, frame.height, joint);
    const cut = cutter(on);
    const sizeIn = (...at: Parameters<typeof cut>) => cut(...at).reduce((sum, p) => sum + p.size, 0);
    const onPlan = (x: number, y: number): Pt => ({ x: (frame.right.x * (x + frame.from.x) + frame.up.x * (y + frame.from.y)) / scale, y: (frame.right.y * (x + frame.from.x) + frame.up.y * (y + frame.from.y)) / scale });
    const more: Region[] = [];
    const less: Region[] = [];
    done.add(i);
    const half = joint / 2;
    const { x1, x2, y1, y2 } = reachOf(on);
    for (const c of grid.cells({ x1: x1 - half, x2: x2 + half, y1: y1 - half, y2: y2 + half })) {
      // With its joint: all of that is on this piece already, or none of it.
      const there = sizeIn(c.x1 - half, c.y1 - half, c.x2 + half, c.y2 + half);
      if (there < HAIR || (c.x2 - c.x1 + joint) * (c.y2 - c.y1 + joint) - there < HAIR) continue;
      const around = () => region([onPlan(c.x1 - half, c.y1 - half), onPlan(c.x2 + half, c.y1 - half), onPlan(c.x2 + half, c.y2 + half), onPlan(c.x1 - half, c.y2 + half)]);
      if (sizeIn(c.x1, c.y1, c.x2, c.y2) >= EPS * grid.thin) {
        more.push(around());
        continue;
      }
      // Only the joint around it, or a hair of it, is on this piece: that goes to the one that the rest is on.
      const bit = common(cuts[i], [around()]);
      let to = -1;
      let most = sizeOf(bit);
      cuts.forEach((regions, j) => {
        const shared = done.has(j) ? 0 : sizeOf(common(regions, [around()]));
        if (shared > most) [to, most] = [j, shared];
      });
      if (to < 0) continue;
      cuts[to] = fuse([...cuts[to], ...bit], 0.02);
      less.push(...bit);
    }
    // Tiles side by side may be a hair apart after rounding.
    const own = without(common(fuse([...without(cuts[i], less), ...more], 0.02), all), taken);
    put(i, own);
    taken = [...taken, ...own];
  }
  pieces.forEach((p, i) => {
    if (!done.has(i)) put(i, without(cuts[i], taken));
  });
  return out;
}
