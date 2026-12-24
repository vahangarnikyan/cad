import type { Look, TileSetup } from '../types';

/**
 * Where the tiles lie on a surface: side by side, or in rows that are shifted along each other. Both what is drawn and
 * what is counted follow from here. In meters, to the right and up from the lower left corner of the surface.
 */
type Placed = NonNullable<Look['texture']>;
export type Pattern = NonNullable<Placed['pattern']>;
/** As the tile stands in its picture: w along the picture's width. */
export interface Piece {
  w: number;
  h: number;
}
export interface Rect {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}
/** Smaller tiles come on sheets, and are not counted or shifted one by one. */
export const SMALLEST = 0.02;
export const canCount = (tile: Piece) => Math.min(tile.w, tile.h) >= SMALLEST - 1e-9;
/** Each row moves by one part of a tile: 2 to this many of them. */
export const MAX_PARTS = 10;
export const newSeed = () => 1 + Math.floor(Math.random() * 1e9);
/** With random shifts, joints of rows next to each other are at least this part of a tile apart. */
export const APART = 0.2;

/** From 0 to 1, and always the same for the same numbers. */
function chance(seed: number, n: number) {
  let h = Math.imul(seed ^ Math.imul(n, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x27d4eb2f);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}
/** How far each row is moved, as a part of a tile. Row 0 is the one at the corner where the tiles start: it is not moved. */
export function shiftsOf(p: Pattern): (row: number) => number {
  if (p.kind === 'shift') {
    const parts = p.parts ?? 2;
    return (row) => (((row % parts) + parts) % parts) / parts;
  }
  // Each follows from the one before it, away from row 0 on both sides.
  const known = [[0], [0]];
  return (row) => {
    const side = row < 0 ? 1 : 0;
    const list = known[side];
    for (let n = list.length; n <= Math.abs(row); n++) list.push((list[n - 1] + APART + (1 - 2 * APART) * chance(p.seed ?? 1, side ? -n : n)) % 1);
    return list[Math.abs(row)];
  };
}

/** A row or column of tiles, with half a joint on both sides, and how far its tiles are moved. */
export interface Band extends Rect {
  dx: number;
  dy: number;
}
/** joint: between two tiles; the first one lies against its corner. */
export function tileGrid(t: Placed, tile: Piece, length: number, height: number, joint = 0) {
  const lying = t.turn === 90 || t.turn === 270;
  const [w, h] = lying ? [tile.h, tile.w] : [tile.w, tile.h];
  const [stepX, stepY] = [w + joint, h + joint];
  const [fromRight, fromTop] = [t.corner.endsWith('r'), t.corner.startsWith('t')];
  const x0 = (fromRight ? length + joint : 0) + t.x;
  const y0 = (fromTop ? height + joint : 0) + t.y;
  const pattern = t.pattern && canCount(tile) ? t.pattern : null;
  const upright = pattern?.along === 'y';
  const shift = pattern ? shiftsOf(pattern) : () => 0;

  /** The rows within a rectangle; columns when they run up and down. setup: rows of pictures with several tiles start with different ones when they are random. */
  function* bands(reach: Rect, setup?: Pick<TileSetup, 'across' | 'down'>): Generator<Band> {
    const [start, step, lo, hi, far] = upright ? [x0, stepX, reach.x1, reach.x2, fromRight] : [y0, stepY, reach.y1, reach.y2, fromTop];
    const [along, away] = upright ? [stepY, fromTop ? -1 : 1] : [stepX, fromRight ? -1 : 1];
    const others = pattern?.kind === 'random' && setup ? (upright !== lying ? setup.down : setup.across) : 1;
    for (let k = Math.floor((lo - start + joint / 2) / step); start + k * step - joint / 2 < hi; k++) {
      const row = far ? -1 - k : k;
      const other = row && others > 1 ? Math.floor(chance((pattern!.seed ?? 1) + 7, row) * others) : 0;
      const d = (shift(row) + other) * along * away;
      const [a, b] = [start + k * step - joint / 2, start + (k + 1) * step - joint / 2];
      yield upright ? { x1: a, x2: b, y1: reach.y1, y2: reach.y2, dx: 0, dy: d } : { x1: reach.x1, x2: reach.x2, y1: a, y2: b, dx: d, dy: 0 };
    }
  }
  /** Every tile that may be in a rectangle. */
  function* cells(reach: Rect): Generator<Rect> {
    for (const b of bands(reach)) {
      const [start, step, lo, hi] = upright ? [y0 + b.dy, stepY, reach.y1, reach.y2] : [x0 + b.dx, stepX, reach.x1, reach.x2];
      for (let i = Math.floor((lo - start) / step); start + i * step < hi; i++) {
        const [x, y] = upright ? [b.x1 + joint / 2, start + i * step] : [start + i * step, b.y1 + joint / 2];
        yield { x1: x, x2: x + w, y1: y, y2: y + h };
      }
    }
  }
  return { shifted: !!pattern, bands, cells, size: w * h, thin: Math.min(w, h), pieceOf: (pw: number, ph: number): Piece => (lying ? { w: ph, h: pw } : { w: pw, h: ph }) };
}
