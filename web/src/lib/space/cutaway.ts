import type { Floor, Pt, Pt3 } from '../../types';
import type { Face } from '../walls/faces';
import { wallSegments } from '../walls/model';
import { effectiveScale } from '../wiring';
import { enter, lineOf, seen, type WallLine } from './openings';

/**
 * Which walls to leave out so that one can look into the rooms from where one is. In meters, as seen from their floor.
 */
export interface CutWall extends WallLine {
  key: string;
  height: number;
  /** For an outer wall: the direction of the rooms. */
  inner: Pt | null;
  /** Walls in line with each other that share a face go together, or paint would be left hanging. */
  group: number;
}
export const wallKey = (seg: { wall: { id: string }; index: number }) => `${seg.wall.id}:${seg.index}`;

export function cutWalls(floor: Floor, faces: Pick<Face, 'segs' | 'normal' | 'area'>[]): CutWall[] {
  const scale = effectiveScale(floor);
  const walls = wallSegments(floor.design.walls).map((seg, group): CutWall => ({ ...lineOf(seg, scale), key: wallKey(seg), height: floor.ceiling_height, inner: null, group }));
  const byKey = new Map(walls.map((w) => [w.key, w]));
  const inside = new Map<string, Pt[]>();
  for (const face of faces) {
    const own = face.segs.flatMap((s) => byKey.get(wallKey(s)) ?? []);
    const groups = new Set(own.map((w) => w.group));
    if (groups.size > 1) for (const w of walls) if (groups.has(w.group)) w.group = own[0].group;
    if (face.area) for (const w of own) inside.set(w.key, [...(inside.get(w.key) ?? []), face.normal]);
  }
  for (const w of walls) {
    const normals = inside.get(w.key) ?? [];
    if (normals.length && normals.every((n) => n.x * normals[0].x + n.y * normals[0].y > 0)) w.inner = normals[0];
  }
  return walls;
}

/** at: where one looks from; or way: the direction, when all lines of sight are parallel. */
export type Eye = { at: Pt3 } | { way: Pt3 };
/** Far enough to be outside of any building. */
const FAR = 1000;
/**
 * Outer walls that are seen from outside, and all that stand between the eye and the points that matter. keep: walls that
 * stay, whatever they hide.
 */
export function wallsInFront(walls: CutWall[], eye: Eye, focus: Pt3[], keep: Set<string> = new Set()): Set<string> {
  const outside = ({ inner, start, depth }: CutWall) => {
    if (!inner) return false;
    return 'at' in eye ? (eye.at.x - start.x) * inner.x + (eye.at.y - start.y) * inner.y < -depth / 2 : eye.way.x * inner.x + eye.way.y * inner.y > 0.05;
  };
  const between = (w: CutWall) =>
    focus.some((p) => {
      const from = 'at' in eye ? eye.at : { x: p.x - eye.way.x * FAR, y: p.y - eye.way.y * FAR, z: p.z - eye.way.z * FAR };
      const way = { x: p.x - from.x, y: p.y - from.y, z: p.z - from.z };
      const t = enter(seen(w, from, way), [0, -w.depth / 2, 0], [w.length, w.depth / 2, w.height]);
      return t !== null && t * Math.hypot(way.x, way.y, way.z) < Math.hypot(way.x, way.y, way.z) - 0.05;
    });
  const groups = new Set(walls.filter((w) => outside(w) || between(w)).map((w) => w.group));
  for (const w of walls) if (keep.has(w.key)) groups.delete(w.group);
  return new Set(walls.filter((w) => groups.has(w.group)).map((w) => w.key));
}
/** The points of a room that should be in sight: its floor up to near its corners, and its middle. outline in plan units. */
export function roomPoints(outline: Pt[], scale: number): Pt3[] {
  const mid = outline.reduce((s, p) => ({ x: s.x + p.x / outline.length, y: s.y + p.y / outline.length }), { x: 0, y: 0 });
  const at = (p: Pt, z: number) => ({ x: p.x * scale, y: p.y * scale, z });
  return [at(mid, 0.1), at(mid, 1.2), ...outline.map((p) => at({ x: p.x + (mid.x - p.x) * 0.15, y: p.y + (mid.y - p.y) * 0.15 }, 0.1))];
}
