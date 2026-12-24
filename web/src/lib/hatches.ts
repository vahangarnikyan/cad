import type { El, Floor, Pt, WiringSettings } from '../types';
import { ceilingParts, levelsOf, spotOf, type CeilingPart, type Levels } from './ceilings';
import { rimOf } from './flooring';
import { projectOnSegment } from './geometry';
import { common, isInside, region, ringsOf, sizeOf, without, type Region } from './regions';
import { beamShapes } from './structure';
import { wallSegments } from './walls/model';
import { findMount } from './walls/mounts';
import { effectiveScale, elementHeight } from './wiring';

/**
 * Access doors. A junction box above a lowered ceiling can only be reached through a door in it, so each gets one right
 * below it. Where two doors would be close to each other, there is one for both. All sizes in meters.
 */
export const HATCH_DEFAULT = { width: 0.4, depth: 0.4 };
export const HATCH_SIZE = { least: 0.15, most: 1.5 };
/** Of a junction box: along the wall and out of it, and up. It lies flat. */
export const BOX = { side: 0.15, high: 0.06 };
/** Left between the door and the wall, for its frame. */
const FRAME = 0.02;
/** Around the door. */
const SLIT = 0.006;
const STEP = 0.02;
/** A door for several boxes grows in steps of this. */
const ROUND = 0.05;

export interface Hatch {
  /** The boxes behind it. The first one has its direction, and its size when that was set. */
  boxes: string[];
  /** Along the wall, and out of it. */
  width: number;
  depth: number;
  /** On the plan. */
  region: Region;
  /** The door itself, inside the slit around it. */
  leaf: Region[];
  /** The key of the part of the ceiling that it is in. */
  part: string;
  /** Its own color; without one, it wears what the ceiling does. */
  color?: string;
  /** Above the floor. */
  level: number;
  /** Of the ceiling that it is in. */
  thickness: number;
  /** Whether there is room for it in this part of the ceiling. */
  fits: boolean;
  /** Whether a box behind it is inside a beam. */
  blocked: boolean;
}

/** A box above a lowered ceiling. */
interface Above {
  el: El;
  part: CeilingPart;
  mounted: boolean;
  /** The door it would have alone. */
  own: Region;
}

/** The access doors of a floor. */
export function hatchesOf(floor: Floor, settings: WiringSettings): Hatch[] {
  const boxes = (floor.design.elements ?? []).filter((e) => e.kind === 'local_box');
  const parts = boxes.length && floor.design.ceilings?.some((c) => c.drop > 0) ? ceilingParts(floor).filter((p) => p.drop > 0) : [];
  if (!parts.length) return [];
  const scale = effectiveScale(floor);
  const levels = levelsOf(floor);
  const segs = wallSegments(floor.design.walls);
  const above = boxes.flatMap((el): Above[] => {
    const spot = spotOf(el);
    const part = parts.find((p) => isInside(ringsOf(p.regions), spot));
    if (!part || elementHeight(el, settings, floor, levels) <= part.level) return [];
    const mounted = !!findMount(el, segs);
    return [{ el, part, mounted, own: doorFor([{ el, mounted }], scale).at(0, 0) }];
  });

  const groups: Above[][] = [];
  for (const box of above) {
    const near = groups.filter((g) => g[0].part === box.part && g.some((x) => areNear(x, box, settings.hatchJoin, scale)));
    const all = [...near.flat(), box];
    const { width, depth } = doorFor(all, scale);
    // A row of boxes does not end up with one endless door.
    if (near.length && Math.max(width, depth) <= HATCH_SIZE.most + 1e-6) groups.splice(0, groups.length, ...groups.filter((g) => !near.includes(g)), all);
    else groups.push([box]);
  }

  const out: Hatch[] = [];
  const add = (group: Above[]) => {
    const door = doorFor(group, scale);
    const free = without(group[0].part.regions, out.map((h) => h.region));
    const fitsAt = (r: Region) => sizeOf(common(free, [r])) * scale ** 2 > door.width * door.depth * 0.995;
    // Beside a corner or another door it moves aside, as long as the boxes stay above it.
    const aside = (most: number) => Array.from({ length: Math.floor(most / STEP + 1e-6) + 1 }, (_, i) => i * STEP).flatMap((d) => (d ? [d, -d] : [0]));
    let found: Region | undefined;
    for (const d of group.length > 1 ? aside(0.1) : [0]) found ??= aside(door.width / 2).map((w) => door.at(d, w)).find(fitsAt);
    // Where there is no room for one large door, small ones may do.
    if (!found && group.length > 1 && !group.some((x) => x.el.hatch)) return group.forEach((x) => add([x]));
    const place = found ?? door.at(0, 0);
    const els = [door.owner, ...group.filter((x) => x.el !== door.owner).map((x) => x.el)];
    const color = els.find((el) => el.hatchColor)?.hatchColor;
    out.push({
      boxes: els.map((el) => el.id),
      width: door.width,
      depth: door.depth,
      region: place,
      leaf: without([place], rimOf([place], SLIT / scale)),
      part: group[0].part.key,
      ...(color && { color }),
      level: group[0].part.level,
      thickness: group[0].part.thickness,
      fits: !!found,
      blocked: group.some((x) => isBoxInBeam(x.el, settings, floor, levels)),
    });
  };
  groups.forEach(add);
  return out;
}

/** Whether the doors of two boxes would be closer to each other than this, in meters, or one box is above the door of the other. */
function areNear(a: Above, b: Above, join: number, scale: number) {
  const isAbove = (x: Above, y: Above) => isInside(ringsOf([x.own]), footprint(y.el, scale)[4]);
  if (isAbove(a, b) || isAbove(b, a)) return true;
  if (join <= 0) return false;
  if (sizeOf(common([a.own], [b.own])) > 0) return true;
  const gap = (x: Region, y: Region) => Math.min(...x.outline.flatMap((p) => y.outline.map((q, i) => projectOnSegment(p, q, y.outline[(i + 1) % y.outline.length]).d)));
  return Math.min(gap(a.own, b.own), gap(b.own, a.own)) * scale < join - 1e-6;
}

/** The directions out of the wall and along it. */
function waysOf({ rot }: El): [Pt, Pt] {
  const angle = (rot * Math.PI) / 180;
  return [{ x: Math.cos(angle), y: Math.sin(angle) }, { x: -Math.sin(angle), y: Math.cos(angle) }];
}
/** The corners of a box on the plan, and its middle. */
function footprint(el: El, scale: number): Pt[] {
  const [out, along] = waysOf(el);
  const side = BOX.side / scale;
  return [[0, -0.5], [0, 0.5], [1, 0.5], [1, -0.5], [0.5, 0]].map(([d, w]) => ({ x: el.x + (out.x * d + along.x * w) * side, y: el.y + (out.y * d + along.y * w) * side }));
}

/**
 * The door for these boxes: in the size that was set for one of them, or large enough to have all of them right above it.
 * at: where it is when it moves this far out from the wall and along it.
 */
function doorFor(group: Pick<Above, 'el' | 'mounted'>[], scale: number) {
  const { el: owner, mounted } = group.find((x) => x.el.hatch) ?? group.find((x) => x.mounted) ?? group[0];
  const [out, along] = waysOf(owner);
  const places = group.flatMap((x) => footprint(x.el, scale)).map((p) => ({ d: ((p.x - owner.x) * out.x + (p.y - owner.y) * out.y) * scale, w: ((p.x - owner.x) * along.x + (p.y - owner.y) * along.y) * scale }));
  const [ds, ws] = [places.map((p) => p.d), places.map((p) => p.w)];
  // A frame's width stays free along the wall.
  const [near, far, left, right] = [Math.max(Math.min(...ds), mounted ? FRAME : -Infinity), Math.max(...ds), Math.min(...ws), Math.max(...ws)];
  const enough = (size: number, least: number) => Math.max(least, Math.ceil(size / ROUND - 1e-6) * ROUND);
  const width = owner.hatch?.width ?? enough(right - left, HATCH_DEFAULT.width);
  const depth = owner.hatch?.depth ?? enough(far - near, HATCH_DEFAULT.depth);
  const from = Math.max((near + far - depth) / 2, mounted ? FRAME : -Infinity);
  const middle = (left + right) / 2;
  const point = (d: number, w: number): Pt => ({ x: owner.x + (out.x * d + along.x * w) / scale, y: owner.y + (out.y * d + along.y * w) / scale });
  const at = (d: number, w: number) => region([point(from + d, middle + w - width / 2), point(from + d, middle + w + width / 2), point(from + d + depth, middle + w + width / 2), point(from + d + depth, middle + w - width / 2)]);
  return { owner, width, depth, at };
}

/** Whether a box goes through the ceiling or into the slab, because there is too little room above the ceiling. */
export function isBoxTight(el: El, settings: WiringSettings, floor: Floor): boolean {
  const levels = levelsOf(floor);
  const level = levels.at(spotOf(el));
  const z = elementHeight(el, settings, floor, levels);
  const half = BOX.high / 2;
  return level < floor.ceiling_height && z + half > level + 1e-6 && (z - half < levels.topAt(spotOf(el)) - 1e-6 || z + half > floor.ceiling_height + 1e-6);
}

/** Less than this part of a box in a beam: they only touch. */
const TOUCH = 0.05;
/** Whether a junction box takes up the same place as a beam. levels: when many are asked for, those of the floor. */
export function isBoxInBeam(el: El, settings: WiringSettings, floor: Floor, levels?: Levels): boolean {
  const top = elementHeight(el, settings, floor, levels) + BOX.high / 2;
  const beams = beamShapes(floor.design.beams).filter(({ beam }) => top > floor.ceiling_height - beam.depth + 1e-6);
  if (!beams.length) return false;
  const angle = (el.rot * Math.PI) / 180;
  const side = BOX.side / effectiveScale(floor);
  const at = (out: number, along: number): Pt => ({ x: el.x + (Math.cos(angle) * out - Math.sin(angle) * along) * side, y: el.y + (Math.sin(angle) * out + Math.cos(angle) * along) * side });
  const box = region([at(0, -0.5), at(0, 0.5), at(1, 0.5), at(1, -0.5)]);
  return beams.some((b) => sizeOf(common([box], [b.region])) > TOUCH * side ** 2);
}
