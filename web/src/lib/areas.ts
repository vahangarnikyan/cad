import { ClipType, EndType, FillRule, JoinType, PolyTree64, area as signedArea, booleanOpWithPolyTree, inflatePaths, type Path64, type PolyPath64 } from 'clipper2-ts';
import type { El, Floor, FloorDesign, Pt, Room, Separator, Shaft, WallSeg } from '../types';
import { projectOnSegment, uid } from './geometry';
import { STEPS, common, crossings, edgesOf, fromSteps, isInside, sizeOf, toSteps, type Region } from './regions';
import { columnOutline } from './structure';
import { buildJoints, wallOutlines } from './walls/joints';
import { SAME, wallSegments } from './walls/model';
import { findMount } from './walls/mounts';
import { effectiveScale } from './wiring';

/** A space with walls or separators all around it. */
export interface AreaShape {
  /** Along the faces of the walls around it. */
  outline: Pt[];
  /** Walls and columns standing inside. */
  holes: Pt[][];
  /** Floor area in m², without the walls. */
  size: number;
  /** A point well inside, for text. */
  at: Pt;
}
/** Never saved: areas follow from the walls and the labels. */
export interface Area extends AreaShape {
  key: string;
  /** Its labels, joined; "Area 1" or "Shaft 1" without any. */
  name: string;
  labels: Room[];
  /** For ducts and pipes: its floor and the walls around it take no colors or textures. */
  shaft: boolean;
}

/** Smaller spaces, in m², are leftovers between walls. */
const MIN_SIZE = 0.1;
/** Half the width of a separator, in plan units: just enough to keep both sides apart. */
export const HAIRLINE = 0.05;

/** Every piece of a separator as a strip, a little longer than the piece, so that strips overlap at bends. */
export const strips = ({ points }: Separator) =>
  points.slice(1).map((b, i) => {
    const a = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const u = { x: ((b.x - a.x) / len) * HAIRLINE, y: ((b.y - a.y) / len) * HAIRLINE };
    return toSteps([
      { x: a.x - u.x - u.y, y: a.y - u.y + u.x },
      { x: b.x + u.x - u.y, y: b.y + u.y + u.x },
      { x: b.x + u.x + u.y, y: b.y + u.y - u.x },
      { x: a.x - u.x + u.y, y: a.y - u.y - u.x },
    ]);
  });

export type Outlines = Pick<FloorDesign, 'walls' | 'separators' | 'columns'>;
/** All walls, columns and separators as one shape: outer outlines with the spaces they enclose, those with the walls inside them, and so on. */
function unite({ walls, separators = [], columns = [] }: Outlines): PolyTree64 {
  const outlines = [...wallOutlines(buildJoints(walls)).map(({ points }) => points), ...columns.map(columnOutline)].map(toSteps);
  const tree = new PolyTree64();
  // Growing and shrinking again closes hairline gaps.
  const grow = (paths: Path64[], by: number) => inflatePaths(paths, by * STEPS, JoinType.Miter, EndType.Polygon);
  booleanOpWithPolyTree(ClipType.Union, [...grow(grow(outlines, SAME), -SAME), ...separators.flatMap(strips)], null, tree, FillRule.NonZero);
  return tree;
}

/** The outer outlines of the building: along the outside of the walls, with all that they enclose. With separators, also what those close off. */
export function footprint(design: Outlines): Pt[][] {
  if (!design.walls.length) return [];
  const tree = unite(design);
  return Array.from({ length: tree.count }, (_, i) => fromSteps(tree.child(i).poly!));
}

/** The enclosed spaces, from top to bottom and left to right. scale: meters per plan unit. */
export function areaShapes(design: Outlines, scale: number): AreaShape[] {
  const out: AreaShape[] = [];
  if (!design.walls.length && !design.separators?.length) return out;
  const childrenOf = (node: PolyPath64) => Array.from({ length: node.count }, (_, i) => node.child(i));
  const visit = (wall: PolyPath64) => {
    for (const space of childrenOf(wall)) {
      const inside = childrenOf(space);
      const steps = Math.abs(signedArea(space.poly!)) - inside.reduce((sum, w) => sum + Math.abs(signedArea(w.poly!)), 0);
      const size = (steps / STEPS ** 2) * scale ** 2;
      if (size >= MIN_SIZE) {
        const outline = fromSteps(space.poly!);
        const holes = inside.map((w) => fromSteps(w.poly!));
        out.push({ outline, holes, size, at: middle(outline, holes) });
      }
      inside.forEach(visit);
    }
  };
  childrenOf(unite(design)).forEach(visit);
  // Spaces beside each other are rarely at exactly the same height: compare whole meters.
  const row = (a: AreaShape) => Math.round(a.at.y * scale);
  return out.sort((a, b) => row(a) - row(b) || a.at.x - b.at.x);
}

const ROWS = 16;
/** The center of the outline where that is well inside, else about the spot farthest from any wall. */
export function middle(outline: Pt[], holes: Pt[][]): Pt {
  const rings = [outline, ...holes];
  const clearance = (p: Pt) => Math.min(...edgesOf(rings).map(([a, b]) => projectOnSegment(p, a, b).d));
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (top + bottom) / 2 };
  let best = center;
  let bestD = -1;
  for (let i = 1; i < ROWS; i++) {
    const y = top + ((bottom - top) * i) / ROWS;
    const cuts = crossings(rings, y);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const p = { x: (cuts[k] + cuts[k + 1]) / 2, y };
      const d = clearance(p);
      if (d > bestD) [best, bestD] = [p, d];
    }
  }
  return isInside(rings, center) && clearance(center) >= bestD * 0.6 ? center : best;
}

export const areaAt = <T extends AreaShape>(areas: T[], p: Pt): T | undefined => {
  const at = (q: Pt) => areas.find((a) => isInside([a.outline, ...a.holes], q));
  // Right on a separator: on either side of it.
  return at(p) ?? at({ x: p.x + 4 * HAIRLINE, y: p.y }) ?? at({ x: p.x, y: p.y + 4 * HAIRLINE });
};

/** Names the spaces after the labels in them, in the order the labels were added; those without any are numbered. */
export function nameAreas(shapes: AreaShape[], rooms: Room[], shafts: Shaft[] = []): Area[] {
  const labels = new Map<AreaShape, Room[]>(shapes.map((s) => [s, []]));
  for (const r of rooms) {
    const shape = areaAt(shapes, r);
    if (shape) labels.get(shape)!.push(r);
  }
  const marked = new Set(shafts.map((s) => areaAt(shapes, s)));
  // Rooms and shafts are numbered apart, but share the numbers in keys: those stay when one turns into the other.
  let unnamed = 0;
  const numbers = { Area: 0, Shaft: 0 };
  return shapes.map((shape) => {
    const own = labels.get(shape)!;
    const shaft = marked.has(shape);
    // The same name twice, however it is written, counts once.
    const names = new Map<string, string>();
    for (const name of own.map((r) => r.name.trim())) if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
    const kind = shaft ? 'Shaft' : 'Area';
    const name = [...names.values()].join(', ') || `${kind} ${++numbers[kind]}`;
    return { ...shape, key: own[0]?.id ?? `area-${++unnamed}`, name, labels: own, shaft };
  });
}

/** Without the openings for stairs in their floors: those count for their size only. gaps: on the plan. */
export const withGaps = (areas: Area[], gaps: Region[], scale: number): Area[] =>
  gaps.length ? areas.map((a) => ({ ...a, size: Math.max(0, a.size - sizeOf(common([{ outline: a.outline, holes: a.holes }], gaps)) * scale ** 2) })) : areas;

export const findAreas = (design: Outlines & Pick<FloorDesign, 'rooms' | 'shafts'>, scale: number) => nameAreas(areaShapes(design, scale), design.rooms, design.shafts);

/** The shafts with this area made one, or a room again. areas: all of the floor. */
export function withShaft(shafts: Shaft[], areas: Area[], area: Area, on: boolean): Shaft[] {
  const others = shafts.filter((s) => areaAt(areas, s)?.key !== area.key);
  return on ? [...others, { id: uid(), x: area.at.x, y: area.at.y }] : others;
}

/** The areas next to a separator. It divides something when it has different ones, or none, on its two sides. */
export function separatorSides<T extends AreaShape>(areas: T[], { points }: Separator): { divides: boolean; areas: T[] } {
  const found = new Set<T>();
  let divides = false;
  points.slice(1).forEach((b, i) => {
    const a = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    // Other separators may cross it, and its ends may be inside walls: look at several places.
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const [left, right] = [1, -1].map((side) => areaAt(areas, { x: p.x + n.x * side, y: p.y + n.y * side }));
      if (left !== right) divides = true;
      for (const area of [left, right]) if (area) found.add(area);
    }
  });
  return { divides, areas: areas.filter((a) => found.has(a)) };
}

/** The area an element belongs to. One on a wall belongs to the side it points to. */
export function areaOfElement(areas: Area[], el: El, segs: WallSeg[]): Area | undefined {
  const mount = findMount(el, segs);
  if (!mount) return areaAt(areas, el);
  const { a, b, thickness } = mount.seg;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  // Just off the face, where the wall itself is not in the way.
  const off = (thickness / 2 + 4 * SAME) * mount.side;
  return areaAt(areas, { x: a.x + dir.x * mount.pos - dir.y * off, y: a.y + dir.y * mount.pos + dir.x * off });
}

export interface AreaReport {
  areas: { area: Area; elements: El[] }[];
  /** What is in no enclosed area. */
  outside: { elements: El[]; labels: Room[] };
}
/** What is in each area of a floor. */
export function areaReport(floor: Floor, areas = findAreas(floor.design, effectiveScale(floor))): AreaReport {
  const { walls, rooms, elements } = floor.design;
  const segs = wallSegments(walls);
  const within = new Map<Area | undefined, El[]>();
  for (const el of elements) {
    const area = areaOfElement(areas, el, segs);
    within.set(area, [...(within.get(area) ?? []), el]);
  }
  const labeled = new Set(areas.flatMap((a) => a.labels.map((r) => r.id)));
  return {
    areas: areas.map((area) => ({ area, elements: within.get(area) ?? [] })),
    outside: { elements: within.get(undefined) ?? [], labels: rooms.filter((r) => !labeled.has(r.id)) },
  };
}

/** As shown everywhere: rough as long as the floor has no scale. */
export const sizeText = (size: number, floor: Floor) => `${floor.scale ? '' : '≈ '}${size.toFixed(1)} m²`;
