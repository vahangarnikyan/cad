import type { Floor, Look, Project, TileSetup } from '../types';
import { cutter, reachOf, type Ground } from './flooring';
import { startsLeft } from './space/coats';
import { facePanels, type Panel } from './space/faces';
import type { Face } from './walls/faces';
import { effectiveScale } from './wiring';

/**
 * How many tiles the walls and floors take. Every one is laid out as it is drawn. Cut pieces come out of what is left of other
 * tiles where they fit, the largest first, as a tiler would. All lengths in meters.
 */
export const TILE_DEFAULTS: TileSetup = { across: 1, down: 1, perBox: null, reserve: 10, turning: false, joint: 0 };
export const JOINT_COLOR = '#d5d3ce';
export const MAX_JOINT = 0.02;
/** What the saw takes away. */
export const KERF = 0.003;
/** Smaller tiles come on sheets, and are not counted one by one. */
export const SMALLEST = 0.02;
/** Smaller differences are not cut. */
const EPS = 0.0005;

/** As the tile stands in its picture: w along the picture's width. */
export interface Piece {
  w: number;
  h: number;
}
export interface Layout {
  whole: number;
  pieces: Piece[];
}
type Placed = NonNullable<Look['texture']>;

/** Without the joints around it. ratio: the picture's height for a width of 1. */
export const tileSize = (width: number, ratio: number, { across, down }: Pick<TileSetup, 'across' | 'down'>): Piece => ({ w: width / across, h: (width * ratio) / down });

interface Rect {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}
/** Parts that hang together, each as the rectangle around it: that is what has to come out of one tile. */
function joined(parts: Rect[]): Rect[] {
  const groups: Rect[][] = [];
  const touch = (a: Rect, b: Rect) => {
    const x = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
    const y = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
    return x > -1e-6 && y > -1e-6 && Math.max(x, y) > EPS;
  };
  for (const part of parts) {
    const near = groups.filter((g) => g.some((r) => touch(r, part)));
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push([part, ...near.flat()]);
  }
  return groups.map((g) => ({ x1: Math.min(...g.map((r) => r.x1)), x2: Math.max(...g.map((r) => r.x2)), y1: Math.min(...g.map((r) => r.y1)), y2: Math.max(...g.map((r) => r.y2)) }));
}

/** Where tiles lie: their size as they are turned, the corner of one of them, and the way to the next. The first one lies against its corner. */
function gridOf(t: Placed, tile: Piece, length: number, height: number, joint: number) {
  const lying = t.turn === 90 || t.turn === 270;
  const [w, h] = lying ? [tile.h, tile.w] : [tile.w, tile.h];
  const x0 = (t.corner.endsWith('r') ? length + joint : 0) + t.x;
  const y0 = (t.corner.startsWith('t') ? height + joint : 0) + t.y;
  return { w, h, x0, y0, stepX: w + joint, stepY: h + joint, pieceOf: (pw: number, ph: number): Piece => (lying ? { w: ph, h: pw } : { w: pw, h: ph }) };
}

/** The tiles on one wall face. panels: the face without its doors and windows. joint: between two tiles; the first one lies against its corner. */
export function layTiles(face: Pick<Face, 'a' | 'b' | 'normal'>, panels: Panel[], t: Placed, tile: Piece, length: number, height: number, joint = 0): Layout {
  const { w, h, x0, y0, stepX, stepY, pieceOf } = gridOf(t, tile, length, height, joint);
  // From the lower left corner as seen from in front, like the picture is drawn.
  const left = startsLeft(face as Face);
  const free: Rect[] = panels.map((p) => ({ x1: left ? p.from : length - p.to, x2: left ? p.to : length - p.from, y1: p.bottom, y2: p.top }));
  const out: Layout = { whole: 0, pieces: [] };
  for (let i = Math.floor((0 - x0) / stepX); x0 + i * stepX < length - EPS; i++) {
    const [x1, x2] = [x0 + i * stepX, x0 + i * stepX + w];
    const column = free.filter((r) => r.x1 < x2 && r.x2 > x1);
    if (!column.length) continue;
    for (let j = Math.floor((0 - y0) / stepY); y0 + j * stepY < height - EPS; j++) {
      const [y1, y2] = [y0 + j * stepY, y0 + j * stepY + h];
      const parts = column.map((r) => ({ x1: Math.max(r.x1, x1), x2: Math.min(r.x2, x2), y1: Math.max(r.y1, y1), y2: Math.min(r.y2, y2) })).filter((r) => r.x2 - r.x1 > 1e-6 && r.y2 - r.y1 > 1e-6);
      const missing = w * h - parts.reduce((sum, r) => sum + (r.x2 - r.x1) * (r.y2 - r.y1), 0);
      if (missing < EPS * Math.min(w, h)) {
        out.whole++;
        continue;
      }
      for (const r of joined(parts)) {
        const [pw, ph] = [r.x2 - r.x1, r.y2 - r.y1];
        if (pw > EPS && ph > EPS) out.pieces.push(pieceOf(pw, ph));
      }
    }
  }
  return out;
}

/** The tiles on the floor of an area, cut to its shape. Of a slanted piece, the rectangle around it has to come out of one tile. */
export function layFloor(ground: Ground, t: Placed, tile: Piece, joint = 0): Layout {
  const { w, h, x0, y0, stepX, stepY, pieceOf } = gridOf(t, tile, ground.frame.length, ground.frame.height, joint);
  const reach = reachOf(ground);
  const cut = cutter(ground);
  const out: Layout = { whole: 0, pieces: [] };
  for (let i = Math.floor((reach.x1 - x0) / stepX); x0 + i * stepX < reach.x2 - EPS; i++) {
    for (let j = Math.floor((reach.y1 - y0) / stepY); y0 + j * stepY < reach.y2 - EPS; j++) {
      const [x, y] = [x0 + i * stepX, y0 + j * stepY];
      const parts = cut(x, y, x + w, y + h);
      if (w * h - parts.reduce((sum, p) => sum + p.size, 0) < EPS * Math.min(w, h)) {
        out.whole++;
        continue;
      }
      for (const p of parts) {
        const [pw, ph] = [p.x2 - p.x1, p.y2 - p.y1];
        if (pw > EPS && ph > EPS) out.pieces.push(pieceOf(pw, ph));
      }
    }
  }
  return out;
}

/** How many tiles have to be cut to get all these pieces. turning: pieces may be turned by 90 degrees. */
export function tilesForPieces(pieces: Piece[], tile: Piece, turning = false): number {
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  // Sizes with their numbers: walls have many pieces, but few sizes.
  const bySize = (list: Map<string, Piece & { n: number }>, w: number, h: number, n: number) => {
    const key = `${round(w)} ${round(h)}`;
    const known = list.get(key);
    if (known) known.n += n;
    else list.set(key, { w: round(w), h: round(h), n });
  };
  const wanted = new Map<string, Piece & { n: number }>();
  for (const p of pieces) bySize(wanted, p.w, p.h, 1);
  const sizes = [...wanted.values()].sort((a, b) => b.w * b.h - a.w * a.h || b.w - a.w);
  const least = Math.min(...sizes.flatMap((s) => [s.w, s.h]));
  const left = new Map<string, Piece & { n: number }>();
  const keep = (w: number, h: number) => Math.min(w, h) >= least - EPS && bySize(left, w, h, 1);
  const fits = (p: Piece, r: Piece) => p.w <= r.w + EPS && p.h <= r.h + EPS;
  let tiles = 0;
  for (const size of sizes) {
    const ways = turning ? [size, { w: size.h, h: size.w }] : [size];
    for (let k = 0; k < size.n; k++) {
      let from: (Piece & { n: number }) | null = null;
      for (const r of left.values()) if (r.n && ways.some((p) => fits(p, r)) && (!from || r.w * r.h < from.w * from.h)) from = r;
      if (from) from.n--;
      else tiles++;
      const sheet = from ?? tile;
      const p = ways.find((x) => fits(x, sheet)) ?? size;
      const [w, h] = [sheet.w - p.w - KERF, sheet.h - p.h - KERF];
      // A saw cuts all the way through: the way that leaves the largest part whole.
      if (Math.max(w * sheet.h, h * p.w) >= Math.max(w * p.h, h * sheet.w)) {
        keep(w, sheet.h);
        keep(p.w, h);
      } else {
        keep(sheet.w, h);
        keep(w, p.h);
      }
    }
  }
  return tiles;
}

export interface TileCount {
  whole: number;
  cut: number;
  /** Without the reserve. */
  tiles: number;
  buy: number;
  boxes: number | null;
}
export function countTiles(layouts: Layout[], tile: Piece, setup: TileSetup): TileCount {
  const pieces = layouts.flatMap((l) => l.pieces);
  const whole = layouts.reduce((sum, l) => sum + l.whole, 0);
  const tiles = whole + tilesForPieces(pieces, tile, setup.turning);
  // Not one more for a rounding error.
  const buy = Math.ceil(tiles * (1 + setup.reserve / 100) - 1e-6);
  return { whole, cut: pieces.length, tiles, buy, boxes: setup.perBox ? Math.ceil(buy / setup.perBox) : null };
}

/** One line of the summary: a color, a texture, or tiles of one size. */
export interface Material {
  key: string;
  color?: string;
  asset?: string;
  /** In m²: of walls without doors and windows, and of floors. */
  walls: number;
  floors: number;
  tile?: Piece;
  /** Between two tiles. */
  joint?: number;
  /** Missing where tiles are too small to count. */
  count?: TileCount;
}
/** A wall face, or the floor of an area. */
export type Surface = { face: Face; ground?: undefined } | { ground: Ground; face?: undefined };
export type FinishedSurface = Surface & { floor: Floor; finish: Look };

/** What these surfaces take. Leftovers of one are used on the others. ratioOf: height for a width of 1; undefined when the picture is gone. */
export function materialsOf(list: FinishedSurface[], setups: Project['settings']['tiles'], ratioOf: (asset: string) => number | undefined): Material[] {
  const out = new Map<string, Material & { layouts: Layout[]; setup?: TileSetup }>();
  for (const { floor, face, ground, finish } of list) {
    const t = finish.texture;
    const ratio = t && ratioOf(t.asset);
    const setup = t && setups?.[t.asset];
    const tile = t && ratio && setup ? tileSize(t.width, ratio, setup) : undefined;
    const key = t ? [t.asset, ...(tile ? [tile.w.toFixed(4), tile.h.toFixed(4)] : [])].join(' ') : finish.color!;
    let line = out.get(key);
    if (!line) out.set(key, (line = { key, ...(t ? { asset: t.asset } : { color: finish.color }), walls: 0, floors: 0, tile, ...(tile && setup?.joint && { joint: setup.joint }), setup, layouts: [] }));
    const counted = t && tile && Math.min(tile.w, tile.h) >= SMALLEST - 1e-9;
    if (ground) {
      line.floors += ground.size;
      if (counted) line.layouts.push(layFloor(ground, t, tile, setup?.joint));
      continue;
    }
    const scale = effectiveScale(floor);
    const height = floor.ceiling_height;
    const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y) * scale;
    const panels = facePanels(face, scale, height);
    line.walls += panels.reduce((sum, p) => sum + (p.to - p.from) * (p.top - p.bottom), 0);
    if (counted) line.layouts.push(layTiles(face, panels, t, tile, length, height, setup?.joint));
  }
  return [...out.values()]
    .map(({ layouts, setup, ...line }) => ({ ...line, ...(line.tile && setup && layouts.length && { count: countTiles(layouts, line.tile, setup) }) }))
    .sort((a, b) => Number(!!b.tile) - Number(!!a.tile) || Number(!!b.asset) - Number(!!a.asset) || b.walls + b.floors - a.walls - a.floors);
}
