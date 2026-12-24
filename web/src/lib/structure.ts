import type { Beam, Column, FloorDesign, Pt, Wall } from '../types';
import { dist } from './geometry';
import { common, region, stretchesInside, without, type Region } from './regions';
import { buildJoints, wallOutlines } from './walls/joints';
import { wallSegments } from './walls/model';
import type { PlacedOpening } from './walls/openings';

/**
 * Columns and beams. A column stands from the floor to the slab, and takes the place of the walls that it is in. A beam
 * hangs from the slab: walls under it end at its underside.
 */
export const COLUMN_DEFAULT = { shape: 'rect' as Column['shape'], width: 0.3, depth: 0.3 };
export const BEAM_DEFAULT = { width: 0.3, depth: 0.4 };

/** Sides of a round column. */
const SIDES = 32;
/** Along the width and along the depth of a column. */
export function axesOf({ rot }: Pick<Column, 'rot'>): [Pt, Pt] {
  const angle = (rot * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [{ x: cos, y: sin }, { x: -sin, y: cos }];
}
/** Seen along each side, the outside is that of the side's normal (-dy, dx), as for walls. */
export function columnOutline(c: Omit<Column, 'id'>): Pt[] {
  if (c.shape === 'round') return Array.from({ length: SIDES }, (_, i) => ({ x: c.x + (Math.cos((-2 * Math.PI * i) / SIDES) * c.width) / 2, y: c.y + (Math.sin((-2 * Math.PI * i) / SIDES) * c.width) / 2 }));
  const [u, v] = axesOf(c);
  return ([[-1, -1], [-1, 1], [1, 1], [1, -1]] as const).map(([i, j]) => ({ x: c.x + (u.x * i * c.width + v.x * j * c.depth) / 2, y: c.y + (u.y * i * c.width + v.y * j * c.depth) / 2 }));
}
/** The sides of a rectangular column as a wall without thickness, so that a finish can be tied to one. */
export function columnSides(c: Column): Wall {
  const points = columnOutline(c);
  return { id: c.id, points: [...points, points[0]], thickness: points.map(() => 0) };
}
/** Beams as walls, for the way they meet at corners; rectangular columns as well, to snap to. */
export const beamsAsWalls = (beams: Beam[] = []): Wall[] => beams.map((b) => ({ id: b.id, points: [b.a, b.b], thickness: [b.width] }));
export const columnsAsWalls = (columns: Column[] = []): Wall[] =>
  columns.filter((c) => c.shape === 'rect').map((c) => {
    const [u] = axesOf(c);
    const end = (i: number) => ({ x: c.x + (u.x * i * c.width) / 2, y: c.y + (u.y * i * c.width) / 2 });
    return { id: c.id, points: [end(-1), end(1)], thickness: [c.depth] };
  });

export interface BeamShape {
  beam: Beam;
  region: Region;
}
export function beamShapes(beams: Beam[] = []): BeamShape[] {
  const walls = beamsAsWalls(beams);
  return wallOutlines(buildJoints(walls)).map(({ seg, points }) => ({ beam: beams[walls.indexOf(seg.wall)], region: region(points) }));
}
export const columnRegions = (columns: Column[] = []) => columns.map((c) => region(columnOutline(c)));

/** What beams and columns leave of a shape, in pieces: each with the depth of the beam over it, or 0. */
export function underBeams(shape: Region, columns: Region[], beams: BeamShape[]): { region: Region; depth: number }[] {
  let rest = without([shape], columns);
  const out: { region: Region; depth: number }[] = [];
  // Where beams cross, the deepest one counts.
  for (const { beam, region: over } of [...beams].sort((a, b) => b.beam.depth - a.beam.depth)) {
    const under = common(rest, [over]);
    if (!under.length) continue;
    out.push(...under.map((r) => ({ region: r, depth: beam.depth })));
    rest = without(rest, [over]);
  }
  return [...out, ...rest.map((r) => ({ region: r, depth: 0 }))];
}

/** What is in the way of a door or window. columns: it runs into one. beam: the depth of the deepest beam over it, or 0. */
export function structureAt({ a, b }: Pick<PlacedOpening, 'a' | 'b'>, { columns, beams }: Pick<FloorDesign, 'columns' | 'beams'>): { column: boolean; beam: number } {
  const meets = (r: Region) => stretchesInside([r.outline, ...r.holes], a, b).some(([from, to]) => to - from > 1);
  return { column: columnRegions(columns).some(meets), beam: Math.max(0, ...beamShapes(beams).filter((x) => meets(x.region)).map((x) => x.beam.depth)) };
}

/**
 * Where a column goes from p: with its middle on the line of a wall, or with a side in line with one of its faces, on
 * either side of that; near a corner, for both walls. turn: it takes the direction of the wall. Its middle also goes in line
 * with those of other columns, however far away, and onto the middle of a beam; a wall it is at comes first.
 */
export function snapColumn(p: Pt, column: Omit<Column, 'id' | 'x' | 'y'>, walls: Wall[], reach: number, turn: boolean, { columns = [], beams = [] }: Pick<FloorDesign, 'columns' | 'beams'> = {}): { x: number; y: number; rot: number } {
  const free = { x: p.x, y: p.y, rot: column.rot };
  if (reach <= 0) return free;
  const size = Math.max(column.width, column.shape === 'round' ? 0 : column.depth) / 2;
  const nearTo = (list: Wall[]) => wallSegments(list)
    .flatMap((s) => {
      const len = dist(s.a, s.b);
      if (!len) return [];
      const u = { x: (s.b.x - s.a.x) / len, y: (s.b.y - s.a.y) / len };
      const along = (p.x - s.a.x) * u.x + (p.y - s.a.y) * u.y;
      const across = (p.y - s.a.y) * u.x - (p.x - s.a.x) * u.y;
      const room = size + s.thickness / 2 + reach;
      return along < -room || along > len + room || Math.abs(across) > room ? [] : [{ s, u, across }];
    })
    .sort((x, y) => Math.abs(x.across) - Math.abs(y.across));
  const near = nearTo(walls);
  let rot = column.rot;
  if (near.length && turn && column.shape === 'rect') {
    const angle = (Math.atan2(near[0].u.y, near[0].u.x) * 180) / Math.PI;
    rot = angle - 90 * Math.round(angle / 90);
  }
  const [w, d] = axesOf({ rot });
  /** The lines that its middle can go on, as a normal and a distance, by how far they are from p. */
  const byWalls = near
    .flatMap(({ s, u, across }) => {
      const n = { x: -u.y, y: u.x };
      const half = column.shape === 'round' ? column.width / 2 : (Math.abs(w.x * n.x + w.y * n.y) * column.width + Math.abs(d.x * n.x + d.y * n.y) * column.depth) / 2;
      const face = s.thickness / 2;
      return [0, face - half, half - face, face + half, -face - half].map((off) => ({ n, d: s.a.x * n.x + s.a.y * n.y + off, gap: Math.abs(across - off) }));
    })
    .filter((l) => l.gap < reach)
    .sort((x, y) => x.gap - y.gap);
  const inLine = [
    ...nearTo(beamsAsWalls(beams)).map(({ s, u, across }) => ({ n: { x: -u.y, y: u.x }, d: s.a.y * u.x - s.a.x * u.y, gap: Math.abs(across) })),
    ...columns.flatMap((c) => axesOf(c).map((n) => ({ n, d: c.x * n.x + c.y * n.y, gap: Math.abs((p.x - c.x) * n.x + (p.y - c.y) * n.y) }))),
  ]
    .filter((l) => l.gap < reach)
    .sort((x, y) => x.gap - y.gap);
  const first = byWalls[0] ?? inLine[0];
  const lines = [...byWalls, ...inLine].sort((x, y) => x.gap - y.gap);
  if (!first) return { ...free, rot };
  const off = first.d - (p.x * first.n.x + p.y * first.n.y);
  const on = { x: p.x + first.n.x * off, y: p.y + first.n.y * off, rot };
  const second = lines.find((l) => Math.abs(l.n.x * first.n.y - l.n.y * first.n.x) > 0.3);
  if (!second) return on;
  const det = first.n.x * second.n.y - first.n.y * second.n.x;
  return { x: (first.d * second.n.y - second.d * first.n.y) / det, y: (first.n.x * second.d - second.n.x * first.d) / det, rot };
}

/** From the nearest columns that one at p is exactly in line with, one for each direction. */
export function columnGuides(p: Pt, columns: Column[]): { from: Pt; to: Pt }[] {
  const found = columns
    .flatMap((c) => axesOf(c).flatMap((n) => {
      const away = { x: p.x - c.x, y: p.y - c.y };
      const far = Math.hypot(away.x, away.y);
      return far > 1 && Math.abs(away.x * n.x + away.y * n.y) < 0.01 ? [{ c, n, far }] : [];
    }))
    .sort((a, b) => a.far - b.far);
  return found
    .filter((x, i) => !found.slice(0, i).some((y) => Math.abs(x.n.x * y.n.y - x.n.y * y.n.x) < 0.01))
    .map(({ c }) => ({ from: { x: c.x, y: c.y }, to: { x: p.x, y: p.y } }));
}
