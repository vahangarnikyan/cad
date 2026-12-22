import type { Pt, Wall, WallSeg } from '../../types';
import { dist, segmentsCross, uid } from '../geometry';

/** Points closer than this (plan units) are the same point. */
export const SAME = 0.5;

/** One point of one wall. */
export interface Vertex {
  id: string;
  idx: number;
}
export const isVertex = (a: Vertex, b: Vertex) => a.id === b.id && a.idx === b.idx;

export const isEnd = (w: Wall, idx: number) => idx === 0 || idx === w.points.length - 1;
/** A closed outline: its last point lies on its first. */
export const isClosed = (w: Wall) => w.points.length > 3 && dist(w.points[0], w.points[w.points.length - 1]) < SAME;

/** Every straight piece of every wall; all wall geometry is read through this. */
export function wallSegments(walls: Wall[]): WallSeg[] {
  return walls.flatMap((wall) => wall.thickness.map((thickness, index) => ({ wall, index, a: wall.points[index], b: wall.points[index + 1], thickness })));
}

/** How many walls the straight line from a to b passes through. */
export const wallCrossings = (a: Pt, b: Pt, walls: Wall[]) => wallSegments(walls).filter((s) => segmentsCross(a, b, s.a, s.b)).length;

/** Finds items by position without comparing against every other one. */
export class PointIndex<T> {
  private cells = new Map<string, { p: Pt; item: T }[]>();
  private cell = (v: number) => Math.floor(v / SAME);

  add(p: Pt, item: T) {
    const key = this.cell(p.x) + ',' + this.cell(p.y);
    const list = this.cells.get(key);
    if (list) list.push({ p, item });
    else this.cells.set(key, [{ p, item }]);
  }
  /** Everything at the same point as p. */
  at(p: Pt): T[] {
    const out: T[] = [];
    const cx = this.cell(p.x);
    const cy = this.cell(p.y);
    for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++) for (const e of this.cells.get(x + ',' + y) ?? []) if (dist(p, e.p) < SAME) out.push(e.item);
    return out;
  }
}

/** Accepts walls saved before polylines ({a, b, thickness: number}) and returns clean polylines. */
export function normalizeWalls(raw: unknown): Wall[] {
  if (!Array.isArray(raw)) return [];
  const out: Wall[] = [];
  for (const r of raw as any[]) {
    if (!r) continue;
    const points: Pt[] | null = Array.isArray(r.points) ? r.points : r.a && r.b ? [r.a, r.b] : null;
    if (!points || points.length < 2) continue;
    const fallback = Array.isArray(r.thickness) ? r.thickness[r.thickness.length - 1] ?? 20 : Number(r.thickness) || 20;
    const thickness = points.slice(1).map((_, i) => (Array.isArray(r.thickness) ? Number(r.thickness[i]) || fallback : fallback));
    out.push({ id: r.id ?? uid(), points: points.map((p) => ({ x: p.x, y: p.y })), thickness, kind: r.kind });
  }
  return out;
}
export const isLegacyWalls = (raw: unknown) => Array.isArray(raw) && raw.some((w: any) => w && !Array.isArray(w.points));
