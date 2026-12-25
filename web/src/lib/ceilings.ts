import type { Panel } from './space/faces';
import type { Ceiling, CeilingSide, El, Floor, FloorDesign, Look, Pt } from '../types';
import { areaAt, areaShapes, type Area, type AreaShape } from './areas';
import { isFree } from './elements';
import { carryPoints, frameOf, fromBelow, textureCopy, wornBy, type Laid } from './flooring';
import { sidesOn, type Sides } from './ceilingSides';
import { uid } from './geometry';
import type { Hatch } from './hatches';
import { common, edgesOf, isInside, region, ringsOf, sizeOf, stretchesInside, without, type Region } from './regions';
import { beamShapes, columnRegions } from './structure';
import { buildJoints, wallOutlines } from './walls/joints';
import type { PlacedOpening } from './walls/openings';
import { effectiveScale } from './wiring';

/**
 * Lowered ceilings. Walls and ceiling separators divide the ceiling of a floor into parts, and each has a level of its
 * own. As with the finishes of floors, a level is tied to a point: the part around it has it. Heights are in meters.
 */

/** Below a ceiling, at least this much is left. */
const LEAST = 0.5;
/** Of a lowered ceiling, unless told otherwise: a board. */
export const CEILING_THICKNESS = 0.012;
/** With none at all, it would lie in one plane with the underside of a beam above it. */
export const THICKNESS_RANGE = { least: 0.005, most: 0.3 };
const thicknessOf = (ceiling?: Ceiling) => ceiling?.thickness ?? CEILING_THICKNESS;
export const mostDrop = (floor: Pick<Floor, 'ceiling_height'>, ceiling?: Ceiling) => Math.max(0, floor.ceiling_height - LEAST - thicknessOf(ceiling));

export interface CeilingPart extends AreaShape {
  key: string;
  /** Without shafts, which have no ceiling. */
  regions: Region[];
  shaft: boolean;
  ceiling?: Ceiling;
  /** How far its top is below the slab; 0 where it is not lowered. */
  drop: number;
  /** 0 where it is not lowered. */
  thickness: number;
  /** Of its underside, above the floor. */
  level: number;
}

type Outlines = Pick<FloorDesign, 'walls' | 'columns' | 'ceilingSeparators'>;
export const ceilingShapes = ({ walls, columns, ceilingSeparators }: Outlines, scale: number) => areaShapes({ walls, columns, separators: ceilingSeparators }, scale);
/** What is left of a part beside a shaft, in m²: less than this is nothing. */
const LEFTOVER = 0.02;

/** Working them out takes time, and they are asked for all over: those of the last few floors are kept. */
const known = new Map<string, CeilingPart[]>();
const KEPT = 20;
/** The parts of a floor's ceiling, from top to bottom and left to right. */
export function ceilingParts(floor: Floor): CeilingPart[] {
  const { walls, columns, separators, ceilingSeparators, ceilings = [], shafts = [] } = floor.design;
  const scale = effectiveScale(floor);
  const key = JSON.stringify([walls, columns, separators, ceilingSeparators, ceilings, shafts, scale, floor.ceiling_height]);
  const before = known.get(key);
  if (before) return before;
  const rooms = shafts.length ? areaShapes({ walls, columns, separators }, scale) : [];
  const closed = [...new Set(shafts.map((s) => areaAt(rooms, s)))].flatMap((a): Region[] => (a ? [a] : []));
  const parts = ceilingShapes(floor.design, scale).map((shape, i) => {
    const regions = without([{ outline: shape.outline, holes: shape.holes }], closed);
    return { ...shape, key: `ceiling-${i}`, regions, shaft: sizeOf(regions) * scale ** 2 < LEFTOVER };
  });
  const worn = wornBy(parts, ceilings);
  const out = parts.map((p): CeilingPart => {
    const ceiling = worn.get(p.key);
    const drop = p.shaft ? 0 : Math.min(Math.max(0, ceiling?.drop ?? 0), mostDrop(floor, ceiling));
    const thickness = drop ? thicknessOf(ceiling) : 0;
    return { ...p, ceiling, drop, thickness, level: floor.ceiling_height - drop - thickness };
  });
  known.set(key, out);
  if (known.size > KEPT) known.delete(known.keys().next().value!);
  return out;
}
/** Only the parts that are lowered: most floors have none, and then there is nothing to work out. */
export const loweredParts = (floor: Floor) => (floor.design?.ceilings?.some((c) => c.drop > 0) ? ceilingParts(floor).filter((p) => p.drop > 0) : []);

/** How high the ceiling of a floor is. Worked out once for all that is asked at the same time. */
export interface Levels {
  /** Of its underside, above a place on the plan. */
  at: (p: Pt) => number;
  /** Of its top: what is above the ceiling lies on that. */
  topAt: (p: Pt) => number;
  /** How far the least lowered of the lowered parts is; null when none are. */
  least: number | null;
}
export function levelsOf(floor: Floor): Levels {
  const parts = loweredParts(floor).map((p) => ({ rings: ringsOf(p.regions), level: p.level, drop: p.drop }));
  const over = (p: Pt) => parts.find((x) => isInside(x.rings, p));
  return {
    at: (p) => over(p)?.level ?? floor.ceiling_height,
    topAt: (p) => floor.ceiling_height - (over(p)?.drop ?? 0),
    least: parts.length ? Math.min(...parts.map((p) => p.drop)) : null,
  };
}
/** In front of a wall, to be in the room and not in the wall, in plan units. */
const BESIDE = 3;
/** Where an element is in its room: one on a wall lies right on the edge. */
export function spotOf(el: Pick<El, 'kind' | 'wireOut' | 'x' | 'y' | 'rot'>): Pt {
  if (isFree(el)) return el;
  const angle = (el.rot * Math.PI) / 180;
  return { x: el.x + Math.cos(angle) * BESIDE, y: el.y + Math.sin(angle) * BESIDE };
}
/** The lowest ceiling beside a door or window, on either side of its wall. */
export function levelOver({ a, b, seg }: PlacedOpening, floor: Floor): number {
  const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y) || 1;
  const off = seg.thickness / 2 + BESIDE;
  const lines = [off, -off].map((d) => [a, b].map((p) => ({ x: p.x - ((seg.b.y - seg.a.y) / len) * d, y: p.y + ((seg.b.x - seg.a.x) / len) * d })));
  return Math.min(floor.ceiling_height, ...loweredParts(floor).filter((p) => lines.some(([p1, p2]) => stretchesInside(ringsOf(p.regions), p1, p2).length)).map((p) => p.level));
}

// ---- the ceiling as it is built
/** The upright face between two levels, or at the open side of a lowered ceiling. It belongs to the lower part, and faces the higher one. */
export interface CeilingStep {
  key: string;
  /** The key of the lower part. */
  part: string;
  /** Its own finish; without one, it wears what the lower part does. */
  own?: CeilingSide;
  a: Pt;
  b: Pt;
  /** Length 1, away from the lower part. */
  normal: Pt;
  bottom: number;
  top: number;
}
export interface CeilingSheet extends CeilingPart {
  /** After the room it is over; numbered when that has several parts. */
  name: string;
  /** What is seen of it, as from below: without the beams that come out of it, and access doors. */
  laid: Laid;
  /** What its finish covers: with the access doors that have no color of their own. */
  covered: Laid;
  steps: CeilingStep[];
  /** The depth of the deepest beam over it that comes out below it, or 0. */
  beam: number;
}

/** A step as a wall face of its own size, in meters: from its lower edge up. */
export function stepPanel({ a, b, bottom, top }: Pick<CeilingStep, 'a' | 'b' | 'bottom' | 'top'>, scale: number): { panel: Panel; length: number; height: number } {
  const [length, height] = [Math.hypot(b.x - a.x, b.y - a.y) * scale, top - bottom];
  return { panel: { from: 0, to: length, bottom: 0, top: height }, length, height };
}
/** In m². */
export const stepSize = (step: CeilingStep, scale: number) => stepPanel(step, scale).length * (step.top - step.bottom);
/** What the finish of a part covers: the flat part, and the steps without a finish of their own. In m². */
export const ceilingSize = ({ covered, steps }: CeilingSheet) => covered.size + steps.reduce((sum, s) => sum + (s.own ? 0 : stepSize(s, covered.frame.scale)), 0);

/** How far outside a part to look for what is beside it, in plan units: past a separator. */
const OUT = 0.5;
/** Shorter pieces are leftovers at corners, in plan units. */
const SHORTEST = 1;
function stepsOf(part: CeilingPart, parts: CeilingPart[], solid: Region[], height: number): CeilingStep[] {
  if (!part.drop) return [];
  const own = ringsOf(part.regions);
  const pieces = edgesOf(own).flatMap(([a, b]): Piece[] => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < SHORTEST) return [];
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    let normal = { x: -u.y, y: u.x };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (isInside(own, { x: mid.x + normal.x * OUT, y: mid.y + normal.y * OUT })) normal = { x: u.y, y: -u.x };
    const [p, q] = [a, b].map((r) => ({ x: r.x + normal.x * OUT, y: r.y + normal.y * OUT }));
    const beside = [
      ...parts.filter((x) => x !== part).flatMap((x) => stretchesInside(ringsOf(x.regions), p, q).map(([from, to]) => ({ from, to, top: x.level }))),
      ...solid.flatMap((x) => stretchesInside(ringsOf([x]), p, q).map(([from, to]) => ({ from, to, top: 0 }))),
    ].sort((x, y) => x.from - y.from);
    const free: typeof beside = [];
    let at = 0;
    for (const { from, to } of beside) {
      if (from > at) free.push({ from: at, to: from, top: height });
      at = Math.max(at, to);
    }
    if (at < length) free.push({ from: at, to: length, top: height });
    const on = (d: number): Pt => ({ x: a.x + u.x * d, y: a.y + u.y * d });
    return [...beside, ...free].filter((x) => x.top > part.level + 1e-6 && x.to - x.from >= SHORTEST).map((x) => ({ a: on(x.from), b: on(x.to), normal, bottom: part.level, top: x.top }));
  });
  return straightened(pieces).map((s, i) => ({ ...s, key: `${part.key} side ${i}`, part: part.key }));
}
type Piece = Omit<CeilingStep, 'key' | 'part' | 'own'>;
/** One step for all pieces that go on in the same line, up to the same height. */
function straightened(pieces: Piece[]): Piece[] {
  const out = [...pieces];
  const near = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) < SHORTEST;
  for (let i = 0; i < out.length; i++) {
    for (let j = i + 1; j < out.length; j++) {
      const [s, t] = [out[i], out[j]];
      if (s.normal.x * t.normal.x + s.normal.y * t.normal.y < 0.99999 || Math.abs(s.top - t.top) > 1e-6) continue;
      const joined = near(s.b, t.a) ? { a: s.a, b: t.b } : near(t.b, s.a) ? { a: t.a, b: s.b } : null;
      if (!joined) continue;
      out[i] = { ...s, ...joined };
      out.splice(j, 1);
      // It may now touch one that was passed already.
      j = i;
    }
  }
  return out;
}
/** The steps of all parts of a floor. gaps: the openings for stairs above it, on the plan. */
export function sidesOf(floor: Floor, gaps: Region[] = []): Sides {
  const parts = gaps.length ? ceilingParts(floor).map((p) => ({ ...p, regions: without(p.regions, gaps) })) : ceilingParts(floor);
  const solid = parts.some((p) => p.drop) ? [...wallOutlines(buildJoints(floor.design.walls)).map((w) => region(w.points)), ...columnRegions(floor.design.columns)] : [];
  return { parts, steps: parts.flatMap((part) => stepsOf(part, parts, solid, floor.ceiling_height)) };
}

/** All parts as they are built. areas: those of the floor. doors: the access doors in it, see lib/hatches. */
export function ceilingSheets(floor: Floor, areas: Area[], doors: Pick<Hatch, 'region' | 'leaf' | 'part' | 'color'>[] = [], gaps: Region[] = []): CeilingSheet[] {
  const scale = effectiveScale(floor);
  const { parts, steps } = sidesOf(floor, gaps);
  const worn = sidesOn(steps, floor.design.ceilingSides ?? []);
  const beams = beamShapes(floor.design.beams);
  const over = parts.map((p) => areaAt(areas, p.at)?.name ?? 'Ceiling');
  return parts.map((part, i) => {
    const out = beams.filter((b) => b.beam.depth > part.drop + 1e-6 && sizeOf(common(part.regions, [b.region])) * scale ** 2 > LEFTOVER / 10);
    const regions = without(part.regions, [...out.map((b) => b.region), ...doors.map((d) => d.region)]);
    const covered = [...regions, ...doors.filter((d) => d.part === part.key && !d.color).flatMap((d) => d.leaf)];
    const frame = fromBelow(frameOf(part, scale));
    const same = over.filter((name) => name === over[i]).length > 1;
    return {
      ...part,
      name: same ? `${over[i]} · ${over.slice(0, i + 1).filter((name) => name === over[i]).length}` : over[i],
      laid: { regions, size: sizeOf(regions) * scale ** 2, frame },
      covered: { regions: covered, size: sizeOf(covered) * scale ** 2, frame },
      steps: steps.filter((s) => s.part === part.key).map((s) => (worn.has(s.key) ? { ...s, own: worn.get(s.key) } : s)),
      beam: Math.max(0, ...out.map((b) => b.beam.depth)),
    };
  });
}

/** A flat ceiling, or an access door in one. */
type Flat = Pick<CeilingSheet, 'level' | 'drop' | 'thickness'> & { laid: { regions: Region[]; frame: { scale: number } } };
/** How far along a line of sight it meets a flat ceiling, in steps of `way`; null when it does not. A lowered one is there from above as well. In meters, as seen from the floor. */
export function hitCeiling({ laid, level, drop, thickness }: Flat, eye: Pt & { z: number }, way: Pt & { z: number }): number | null {
  if (Math.abs(way.z) < 1e-9 || (way.z < 0 && !drop)) return null;
  const t = (level + (way.z < 0 ? thickness : 0) - eye.z) / way.z;
  if (t <= 0) return null;
  const { scale } = laid.frame;
  return isInside(ringsOf(laid.regions), { x: (eye.x + way.x * t) / scale, y: (eye.y + way.y * t) / scale }) ? t : null;
}

// ---- which part has what
/** The ceilings with one part changed. parts: all of the floor. look: null takes the finish away. */
export function withCeiling(list: Ceiling[], parts: CeilingPart[], part: CeilingPart, change: { drop?: number; thickness?: number; look?: Look | null }): Ceiling[] {
  const own = part.ceiling;
  const drop = change.drop ?? own?.drop ?? 0;
  const thickness = change.thickness ?? own?.thickness;
  const { color, texture } = (change.look === undefined ? own : change.look) ?? {};
  const others = list.filter((c) => areaAt(parts, c)?.key !== part.key);
  if (!drop && !color && !texture) return others;
  return [...others, { id: own?.id ?? uid(), x: part.at.x, y: part.at.y, drop, ...(thickness != null && { thickness }), ...(color && { color }), ...(texture && { texture: textureCopy(texture) }) }];
}
/** The ceilings after the parts changed. */
export const carryCeilings = (list: Ceiling[], before: AreaShape[], after: AreaShape[]) => carryPoints(list, before, after, (c) => ({ ...c, ...(c.texture && { texture: textureCopy(c.texture) }) }));
