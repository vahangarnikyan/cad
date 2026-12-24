import type { El, Floor, Pt, Wall, WallSeg } from '../../types';
import { footprint, type Area } from '../areas';
import { effectiveScale } from '../wiring';
import { buildJoints, wallOutlines } from './joints';
import { SAME } from './model';
import { findMount } from './mounts';
import { openingHeight, openingSill, placeOpenings, type PlacedOpening } from './openings';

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
}
export interface FaceOpening {
  at: PlacedOpening;
  /** Along the face from a, in plan units, and up from the floor, in meters: the part that is in the face. */
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/** Outlines are grown and shrunk again, so they are a little off, in plan units. */
const OFF = 2 * SAME;
/** Shorter ones are leftovers at corners, in meters. */
const SHORTEST = 0.01;

const dot = (p: Pt, q: Pt) => p.x * q.x + p.y * q.y;
const sub = (p: Pt, q: Pt): Pt => ({ x: p.x - q.x, y: p.y - q.y });

/** All faces of a floor's walls. areas: those of the floor. */
export function wallFaces(floor: Floor, areas: Area[]): Face[] {
  const { walls, openings, separators } = floor.design;
  const edges = edgesOf(walls);
  if (!edges.length) return [];
  const scale = effectiveScale(floor);
  const placed = placeOpenings(openings, walls);
  const rings = [
    ...areas.flatMap((area) => [area.outline, ...area.holes].map((ring) => ({ area, ring }))),
    ...footprint({ walls, separators }).map((ring) => ({ area: null, ring })),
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
        return to - from > SAME && top > bottom ? [{ at, from, to, bottom, top }] : [];
      });
      const key = [a, b].map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      return [{ key, area, a, b, normal, segs: on, openings: holes.sort((x, y) => x.from - y.from) }];
    }),
  );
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
/** The edges that lie along a..b, with the part of it that each takes up. */
function edgesAlong(a: Pt, b: Pt, edges: Edge[]) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < 1e-6) return [];
  const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  return edges.flatMap((edge) => {
    const [p, q] = [sub(edge.p, a), sub(edge.q, a)];
    if ([p, q].some((v) => Math.abs(v.x * dir.y - v.y * dir.x) > OFF)) return [];
    const from = Math.max(0, Math.min(dot(p, dir), dot(q, dir)));
    const to = Math.min(length, Math.max(dot(p, dir), dot(q, dir)));
    return to - from > SAME ? [{ edge, from, to }] : [];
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
  height: number;
  /** From the thinnest to the thickest wall it is on. */
  thickness: [number, number];
  /** In m², with and without doors and windows. */
  gross: number;
  net: number;
}
export function faceSize(face: Face, floor: Floor): FaceSize {
  const scale = effectiveScale(floor);
  const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y) * scale;
  const height = floor.ceiling_height;
  const thick = face.segs.map((s) => s.thickness * scale);
  const gross = length * height;
  const holes = face.openings.reduce((sum, o) => sum + (o.to - o.from) * scale * (o.top - o.bottom), 0);
  return { length, height, thickness: [Math.min(...thick), Math.max(...thick)], gross, net: Math.max(0, gross - holes) };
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
