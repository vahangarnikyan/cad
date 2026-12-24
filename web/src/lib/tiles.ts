import type { Floor, Look, Project, TileSetup } from '../types';
import { ceilingSize, stepPanel, stepSize, type CeilingSheet, type CeilingStep } from './ceilings';
import { cutter, reachOf, type Ground, type Laid } from './flooring';
import { canCount, tileGrid, type Piece, type Rect } from './patterns';
import { panelRect, rectPanel, type Side } from './space/coats';
import { cutPanel, facePanels, heightOf, panelSize, type Panel } from './space/faces';
import type { Face } from './walls/faces';
import { effectiveScale } from './wiring';

/**
 * How many tiles the walls, floors and ceilings take. Every one is laid out as it is drawn. Cut pieces come out of what is left of other
 * tiles where they fit, the largest first, as a tiler would. All lengths in meters.
 */
export const TILE_DEFAULTS: TileSetup = { across: 1, down: 1, perBox: null, reserve: 10, turning: false, joint: 0 };
export const JOINT_COLOR = '#d5d3ce';
export const MAX_JOINT = 0.02;
/** What the saw takes away. */
export const KERF = 0.003;
/** Smaller differences are not cut. */
const EPS = 0.0005;

export interface Layout {
  whole: number;
  pieces: Piece[];
}
type Placed = NonNullable<Look['texture']>;

/** Without the joints around it. ratio: the picture's height for a width of 1. */
export const tileSize = (width: number, ratio: number, { across, down }: Pick<TileSetup, 'across' | 'down'>): Piece => ({ w: width / across, h: (width * ratio) / down });

/** Parts that hang together, each as the rectangle around it: that is what has to come out of one tile. */
function joined(parts: (Rect & { size: number })[]): (Rect & { size: number })[] {
  const groups: (typeof parts)[] = [];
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
  return groups.map((g) => ({ x1: Math.min(...g.map((r) => r.x1)), x2: Math.max(...g.map((r) => r.x2)), y1: Math.min(...g.map((r) => r.y1)), y2: Math.max(...g.map((r) => r.y2)), size: g.reduce((sum, r) => sum + r.size, 0) }));
}

/** The tiles on one wall face. panels: the face without its doors and windows. joint: between two tiles; the first one lies against its corner. */
export function layTiles(face: Side, panels: Panel[], t: Placed, tile: Piece, length: number, height: number, joint = 0): Layout {
  const cut = (c: Rect) => {
    const cell = rectPanel(face, c, length);
    return joined(panels.flatMap((p) => cutPanel(p, cell).map((part) => ({ ...panelRect(face, part, length), size: panelSize(part) }))));
  };
  return lay(tileGrid(t, tile, length, height, joint), { x1: 0, x2: length, y1: 0, y2: height }, cut);
}
/** The tiles on the floor of an area or on a flat ceiling, cut to its shape. Of a slanted piece, the rectangle around it has to come out of one tile. */
export function layFloor(ground: Laid, t: Placed, tile: Piece, joint = 0): Layout {
  const cut = cutter(ground);
  return lay(tileGrid(t, tile, ground.frame.length, ground.frame.height, joint), reachOf(ground), (c) => cut(c.x1, c.y1, c.x2, c.y2));
}
/** cut: what is on the surface of a tile, in pieces. */
function lay(grid: ReturnType<typeof tileGrid>, reach: Rect, cut: (cell: Rect) => (Rect & { size: number })[]): Layout {
  const out: Layout = { whole: 0, pieces: [] };
  for (const cell of grid.cells(reach)) {
    const parts = cut(cell);
    if (grid.size - parts.reduce((sum, p) => sum + p.size, 0) < EPS * grid.thin) {
      out.whole++;
      continue;
    }
    for (const p of parts) {
      const [w, h] = [p.x2 - p.x1, p.y2 - p.y1];
      if (w > EPS && h > EPS) out.pieces.push(grid.pieceOf(w, h));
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
  /** In m²: of walls without doors and windows, of floors, and of ceilings with their steps. */
  walls: number;
  floors: number;
  ceilings: number;
  tile?: Piece;
  /** Between two tiles. */
  joint?: number;
  /** Missing where tiles are too small to count. */
  count?: TileCount;
}
interface Surfaces {
  face: Face;
  ground: Ground;
  ceiling: CeilingSheet;
  /** Between two levels of the ceiling. */
  side: CeilingStep;
}
/** A wall face, the floor of an area, a part of the ceiling, or an upright face of one: one of the four. */
export type Surface = { [K in keyof Surfaces]: Pick<Surfaces, K> & { [Other in Exclude<keyof Surfaces, K>]?: undefined } }[keyof Surfaces];
export type FinishedSurface = Surface & { floor: Floor; finish: Look };

/** What these surfaces take. Leftovers of one are used on the others. ratioOf: height for a width of 1; undefined when the picture is gone. */
export function materialsOf(list: FinishedSurface[], setups: Project['settings']['tiles'], ratioOf: (asset: string) => number | undefined): Material[] {
  const out = new Map<string, Material & { layouts: Layout[]; setup?: TileSetup }>();
  for (const { floor, face, ground, ceiling, side, finish } of list) {
    const t = finish.texture;
    const ratio = t && ratioOf(t.asset);
    const setup = t && setups?.[t.asset];
    const tile = t && ratio && setup ? tileSize(t.width, ratio, setup) : undefined;
    const key = t ? [t.asset, ...(tile ? [tile.w.toFixed(4), tile.h.toFixed(4)] : [])].join(' ') : finish.color!;
    let line = out.get(key);
    if (!line) out.set(key, (line = { key, ...(t ? { asset: t.asset } : { color: finish.color }), walls: 0, floors: 0, ceilings: 0, tile, ...(tile && setup?.joint && { joint: setup.joint }), setup, layouts: [] }));
    const counted = t && tile && canCount(tile);
    if (ground) {
      line.floors += ground.size;
      if (counted) line.layouts.push(layFloor(ground, t, tile, setup?.joint));
      continue;
    }
    const scale = effectiveScale(floor);
    const laySide = (s: CeilingStep) => {
      if (!counted) return;
      const { panel, length, height } = stepPanel(s, scale);
      line.layouts.push(layTiles(s, [panel], t, tile, length, height, setup?.joint));
    };
    if (side) {
      line.ceilings += stepSize(side, scale);
      laySide(side);
      continue;
    }
    if (ceiling) {
      line.ceilings += ceilingSize(ceiling);
      if (counted) line.layouts.push(layFloor(ceiling.covered, t, tile, setup?.joint));
      for (const s of ceiling.steps) if (!s.own) laySide(s);
      continue;
    }
    const height = heightOf(face);
    const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y) * scale;
    const panels = facePanels(face, scale);
    line.walls += panels.reduce((sum, p) => sum + panelSize(p), 0);
    if (counted) line.layouts.push(layTiles(face, panels, t, tile, length, height, setup?.joint));
  }
  return [...out.values()]
    .map(({ layouts, setup, ...line }) => ({ ...line, ...(line.tile && setup && layouts.length && { count: countTiles(layouts, line.tile, setup) }) }))
    .sort((a, b) => Number(!!b.tile) - Number(!!a.tile) || Number(!!b.asset) - Number(!!a.asset) || b.walls + b.floors + b.ceilings - a.walls - a.floors - a.ceilings);
}
