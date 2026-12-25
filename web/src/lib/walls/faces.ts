import type { El, Floor, Pt, Wall, WallSeg } from '../../types';
import { footprint, type Area } from '../areas';
import { loweredParts } from '../ceilings';
import { ringsOf, stretchesInside } from '../regions';
import { beamShapes, columnSides } from '../structure';
import { effectiveScale } from '../wiring';
import { buildJoints, wallOutlines } from './joints';
import { facePanels, heightOf, panelSize } from '../space/faces';
import { SAME, wallSegments } from './model';
import { findMount } from './mounts';
import { openingArch, openingHeight, openingSill, placeOpenings, type PlacedOpening } from './openings';

/**
 * One side of a wall as seen from one area, or from outside, from corner to corner. Never saved: faces follow from
 * the walls. A wall along several areas has a face in each; walls in line with each other share one.
 */
export interface Face {
  /** From where it lies: the same as long as it is not moved or resized. */
  key: string;
  /** Null outside, and where walls enclose nothing. */
  area: Area | null;
  a: Pt;
  b: Pt;
  /** Length 1, away from the wall. */
  normal: Pt;
  /** The segments it is on, the one with the most of it first. */
  segs: WallSeg[];
  openings: FaceOpening[];
  /** Where it ends at the top, from its start to its end: under a beam or a lowered ceiling, lower than elsewhere. */
  tops: FaceTop[];
}
/** Along the face from a, in plan units; top: up from the floor, in meters. */
export interface FaceTop {
  from: number;
  to: number;
  top: number;
}
export interface FaceOpening {
  at: PlacedOpening;
  /** Along the face from a, in plan units, and up from the floor, in meters: the part that is in the face. */
  from: number;
  to: number;
  bottom: number;
  top: number;
  /** For a top that is higher in the middle: where all of the opening starts and how wide it is, in plan units, and by how much, in meters. */
  arch?: { from: number; width: number; rise: number };
}

/** Outlines are grown and shrunk again, so they are a little off, in plan units. */
const OFF = 2 * SAME;
/** Shorter ones are leftovers at corners, in meters. */
const SHORTEST = 0.01;

const dot = (p: Pt, q: Pt) => p.x * q.x + p.y * q.y;
const sub = (p: Pt, q: Pt): Pt => ({ x: p.x - q.x, y: p.y - q.y });

/** All faces of a floor's walls and rectangular columns. areas: those of the floor. */
export function wallFaces(floor: Floor, areas: Area[]): Face[] {
  const { walls, openings, separators, columns = [] } = floor.design;
  const edges = [...edgesOf(walls), ...columns.filter((c) => c.shape === 'rect').flatMap((c) => sidesOf(columnSides(c)))];
  if (!edges.length) return [];
  const scale = effectiveScale(floor);
  const placed = placeOpenings(openings, walls);
  const covers: Cover[] = [
    ...beamShapes(floor.design.beams).map(({ beam, region }) => ({ rings: [region.outline], top: Math.max(0, floor.ceiling_height - beam.depth) })),
    ...loweredParts(floor).map((p) => ({ rings: ringsOf(p.regions), top: p.level })),
  ];
  const rings = [
    ...areas.flatMap((area) => [area.outline, ...area.holes].map((ring) => ({ area, ring }))),
    ...footprint({ walls, separators, columns }).map((ring) => ({ area: null, ring })),
  ];
  return rings.flatMap(({ area, ring }) =>
    joinPieces(ring.flatMap((a, i) => piecesOf(a, ring[(i + 1) % ring.length], edges))).flatMap(({ a, b, normal }): Face[] => {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length * scale < SHORTEST) return [];
      const on = segmentsOn(a, b, edges);
      const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      const holes = placed.flatMap((at): FaceOpening[] => {
        if (!on.some((s) => s.wall.id === at.seg.wall.id && s.index === at.seg.index)) return [];
        const ends = [dot(sub(at.a, a), dir), dot(sub(at.b, a), dir)];
        const from = Math.max(0, Math.min(...ends));
        const to = Math.min(length, Math.max(...ends));
        const bottom = Math.max(0, openingSill(at.opening));
        const top = Math.min(bottom + openingHeight(at.opening), floor.ceiling_height);
        const rise = openingArch(at.opening, at.width * scale, top - bottom);
        return to - from > SAME && top > bottom ? [{ at, from, to, bottom, top, ...(rise && { arch: { from: Math.min(...ends), width: at.width, rise } }) }] : [];
      });
      const key = [a, b].map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      return [{ key, area, a, b, normal, segs: on, openings: holes.sort((x, y) => x.from - y.from), tops: topsOf(a, b, normal, covers, floor.ceiling_height, on.every((s) => !s.thickness)) }];
    }),
  );
}

/** Something overhead that a face ends at. */
interface Cover {
  rings: Pt[][];
  top: number;
}
/** How far in front of a face, and behind it, to look for what is overhead, in plan units. */
const BESIDE = 2;
function topsOf(a: Pt, b: Pt, normal: Pt, covers: Cover[], height: number, column: boolean): FaceTop[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  // A beam in the wall cuts the wall itself; one along it covers the face, and so does a ceiling. Columns go through beams.
  const lines = (column ? [1] : [1, -1]).map((side) => [a, b].map((p) => ({ x: p.x + normal.x * BESIDE * side, y: p.y + normal.y * BESIDE * side })));
  const found = covers.flatMap(({ rings, top }) => lines.flatMap(([p, q]) => stretchesInside(rings, p, q).map(([from, to]) => ({ from, to, top }))));
  const cuts = [...new Set([0, length, ...found.flatMap((x) => [x.from, x.to])])].sort((x, y) => x - y);
  const out: FaceTop[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [from, to] = [cuts[i], cuts[i + 1]];
    const mid = (from + to) / 2;
    const top = Math.min(height, ...found.filter((x) => x.from < mid && x.to > mid).map((x) => x.top));
    const last = out[out.length - 1];
    // At its ends, the line runs into the walls beside it: slivers go with their neighbour.
    if (last && (Math.abs(last.top - top) < 1e-6 || to - from < 2 * BESIDE)) last.to = to;
    else if (last && last.to - last.from < 2 * BESIDE) Object.assign(last, { to, top });
    else out.push({ from, to, top });
  }
  return out;
}

type Piece = Pick<Face, 'a' | 'b' | 'normal'>;
/** One straight edge of a wall as drawn. */
interface Edge {
  seg: WallSeg;
  p: Pt;
  q: Pt;
  /** Away from the wall; null for the end of a wall, which is no face but may continue one. */
  normal: Pt | null;
}
function edgesOf(walls: Wall[]): Edge[] {
  return wallOutlines(buildJoints(walls)).flatMap(({ seg, points }): Edge[] => {
    const [aMinus, , aPlus, bMinus, , bPlus] = points;
    const way = sub(seg.b, seg.a);
    const long = Math.hypot(way.x, way.y);
    if (!long) return [];
    const n = { x: -way.y / long, y: way.x / long };
    // Seen from its far end, a segment has its sides the other way round.
    return [
      { seg, p: aPlus, q: bMinus, normal: n },
      { seg, p: aMinus, q: bPlus, normal: { x: -n.x, y: -n.y } },
      { seg, p: aMinus, q: aPlus, normal: null },
      { seg, p: bMinus, q: bPlus, normal: null },
    ];
  });
}
const sidesOf = (column: Wall): Edge[] =>
  wallSegments([column]).map((seg) => {
    const long = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y) || 1;
    return { seg, p: seg.a, q: seg.b, normal: { x: -(seg.b.y - seg.a.y) / long, y: (seg.b.x - seg.a.x) / long } };
  });
/** The edges that lie along a..b, with the part of it that each takes up. least: leaves out shorter parts, in plan units. */
function edgesAlong(a: Pt, b: Pt, edges: Edge[], least = SAME) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1e-6) return [];
  const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  return edges.flatMap((edge) => {
    const [p, q] = [sub(edge.p, a), sub(edge.q, a)];
    if ([p, q].some((v) => Math.abs(v.x * dir.y - v.y * dir.x) > OFF)) return [];
    const from = Math.max(0, Math.min(dot(p, dir), dot(q, dir)));
    const to = Math.min(length, Math.max(dot(p, dir), dot(q, dir)));
    return to - from > least ? [{ edge, from, to }] : [];
  });
}
/** The segments that a face is on, the one with the most of it first. */
function segmentsOn(a: Pt, b: Pt, edges: Edge[]): WallSeg[] {
  return edgesAlong(a, b, edges).filter((x) => x.edge.normal).sort((x, y) => y.to - y.from - (x.to - x.from)).map((x) => x.edge.seg);
}
/** The parts of a side of an outline where there is a wall: it may also run along a separator, or across the end of a wall. */
function piecesOf(a: Pt, b: Pt, edges: Edge[]): Piece[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const parts: { from: number; to: number; normal: Pt | null }[] = [];
  for (const { edge, from, to } of edgesAlong(a, b, edges).sort((x, y) => x.from - y.from)) {
    const last = parts[parts.length - 1];
    if (last && from - last.to < OFF) {
      last.to = Math.max(last.to, to);
      last.normal ??= edge.normal;
    } else parts.push({ from, to, normal: edge.normal });
  }
  const at = (d: number): Pt => ({ x: a.x + ((b.x - a.x) * d) / length, y: a.y + ((b.y - a.y) * d) / length });
  return parts.flatMap(({ from, to, normal }) => (normal ? [{ a: at(from), b: at(to), normal }] : []));
}
/** Joins pieces of one outline that go on in line: where a wall has a point, or a separator that divides nothing ends. */
function joinPieces(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  const goesOn = (p: Piece, q: Piece) => {
    const way = sub(p.b, p.a);
    const long = Math.hypot(way.x, way.y);
    const gap = sub(q.a, p.b);
    return dot(p.normal, q.normal) > 0.999 && Math.hypot(gap.x, gap.y) < OFF && Math.abs(gap.x * way.y - gap.y * way.x) < SAME * long;
  };
  for (const p of pieces) {
    const last = out[out.length - 1];
    if (last && goesOn(last, p)) last.b = p.b;
    else out.push({ ...p });
  }
  // The outline may start halfway a face.
  if (out.length > 1 && goesOn(out[out.length - 1], out[0])) out[0].a = out.pop()!.a;
  return out;
}

export interface FaceSize {
  /** In meters. */
  length: number;
  /** Where it is highest. */
  height: number;
  /** From the thinnest to the thickest wall it is on; null on a column. */
  thickness: [number, number] | null;
  /** In m², with and without doors and windows. */
  gross: number;
  net: number;
}
export function faceSize(face: Face, floor: Floor): FaceSize {
  const scale = effectiveScale(floor);
  const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y) * scale;
  // The sides of columns have none.
  const thick = face.segs.filter((s) => s.thickness > 0).map((s) => s.thickness * scale);
  const gross = face.tops.reduce((sum, t) => sum + (t.to - t.from) * scale * t.top, 0);
  const net = facePanels(face, scale).reduce((sum, p) => sum + panelSize(p), 0);
  return { length, height: heightOf(face), thickness: thick.length ? [Math.min(...thick), Math.max(...thick)] : null, gross, net };
}

/**
 * How much plinth goes along the outline of an area, in meters: where there is a wall, the end of one or a column, but not
 * along separators, nor where a door or a window reaches the floor. As in its perimeter, what stands free inside is left out.
 */
export function plinthOf({ outline }: Pick<Area, 'outline'>, floor: Floor): number {
  const { walls, openings, columns = [] } = floor.design;
  const edges = [...edgesOf(walls), ...columns.flatMap((c) => sidesOf(columnSides(c)))];
  const gaps = placeOpenings(openings, walls).filter((x) => openingSill(x.opening) <= 0);
  const total = outline.reduce((sum, a, i) => {
    const b = outline[(i + 1) % outline.length];
    // The sides of a round column can be very short.
    const along = edgesAlong(a, b, edges, 0);
    if (!along.length) return sum;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const open = gaps
      .filter(({ seg }) => along.some(({ edge }) => edge.normal && edge.seg.wall.id === seg.wall.id && edge.seg.index === seg.index))
      .map((x) => [dot(sub(x.a, a), dir), dot(sub(x.b, a), dir)].sort((p, q) => p - q));
    const cuts = [...along.flatMap((x) => [x.from, x.to]), ...open.flat().filter((d) => d > 0 && d < length)].sort((x, y) => x - y);
    return cuts.slice(1).reduce((rest, to, j) => {
      const mid = (cuts[j] + to) / 2;
      const has = along.some((x) => x.from < mid && x.to > mid) && !open.some(([from, end]) => from < mid && end > mid);
      return has ? rest + to - cuts[j] : rest;
    }, sum);
  }, 0);
  return total * effectiveScale(floor);
}

/** What is mounted on a face, from its start to its end. */
export function elementsOn(face: Face, elements: El[], segs: WallSeg[]): El[] {
  const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y);
  const dir = { x: (face.b.x - face.a.x) / length, y: (face.b.y - face.a.y) / length };
  return elements
    .flatMap((el) => {
      const at = dot(sub(el, face.a), dir);
      const mount = at >= 0 && at <= length ? findMount(el, segs) : null;
      if (!mount || !face.segs.some((s) => s.wall.id === mount.seg.wall.id && s.index === mount.seg.index)) return [];
      const way = sub(mount.seg.b, mount.seg.a);
      return dot({ x: -way.y * mount.side, y: way.x * mount.side }, face.normal) > 0 ? [{ el, at }] : [];
    })
    .sort((x, y) => x.at - y.at)
    .map((x) => x.el);
}
