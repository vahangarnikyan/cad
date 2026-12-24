import type { El, Floor, Pt, WiringSettings } from '../types';
import { ceilingParts, levelsOf, spotOf, type Levels } from './ceilings';
import { common, isInside, region, ringsOf, sizeOf, without, type Region } from './regions';
import { beamShapes } from './structure';
import { wallSegments } from './walls/model';
import { findMount } from './walls/mounts';
import { effectiveScale, elementHeight } from './wiring';

/**
 * Access doors. A junction box above a lowered ceiling can only be reached through a door in it, so each gets one right
 * below it. One that is above the door of another box needs none of its own. All sizes in meters.
 */
export const HATCH_DEFAULT = { width: 0.4, depth: 0.4 };
export const HATCH_SIZE = { least: 0.15, most: 1.5 };
/** Of a junction box: along the wall and out of it, and up. It lies flat. */
export const BOX = { side: 0.15, high: 0.06 };
/** Left between the door and the wall, for its frame. */
const FRAME = 0.02;
const STEP = 0.02;

export interface Hatch {
  /** The boxes behind it. It moves with the first, which also has its size. */
  boxes: string[];
  /** Along the wall, and out of it. */
  width: number;
  depth: number;
  /** On the plan. */
  region: Region;
  /** Above the floor. */
  level: number;
  /** Whether there is room for it in this part of the ceiling. */
  fits: boolean;
  /** Whether a box behind it is inside a beam. */
  blocked: boolean;
}

/** The access doors of a floor. */
export function hatchesOf(floor: Floor, settings: WiringSettings): Hatch[] {
  const boxes = (floor.design.elements ?? []).filter((e) => e.kind === 'local_box');
  const parts = boxes.length && floor.design.ceilings?.some((c) => c.drop > 0) ? ceilingParts(floor).filter((p) => p.drop > 0) : [];
  if (!parts.length) return [];
  const scale = effectiveScale(floor);
  const levels = levelsOf(floor);
  const segs = wallSegments(floor.design.walls);
  const out: Hatch[] = [];
  for (const el of boxes) {
    const spot = spotOf(el);
    const part = parts.find((p) => isInside(ringsOf(p.regions), spot));
    if (!part || elementHeight(el, settings, floor, levels) <= part.level) continue;
    const angle = (el.rot * Math.PI) / 180;
    const [away, along] = [{ x: Math.cos(angle), y: Math.sin(angle) }, { x: -Math.sin(angle), y: Math.cos(angle) }];
    const at = (d: number, w: number): Pt => ({ x: el.x + (away.x * d + along.x * w) / scale, y: el.y + (away.y * d + along.y * w) / scale });
    const shared = !el.hatch && out.find((h) => h.level === part.level && isInside(ringsOf([h.region]), at(BOX.side / 2, 0)));
    if (shared) {
      shared.boxes.push(el.id);
      shared.blocked ||= isBoxInBeam(el, settings, floor, levels);
      continue;
    }
    const { width, depth } = el.hatch ?? HATCH_DEFAULT;
    const free = without(part.regions, out.map((h) => h.region));
    // From the wall on, or with the middle below a box that is on none.
    const from = findMount(el, segs) ? FRAME : (BOX.side - depth) / 2;
    const place = (shift: number) => region([at(from, shift - width / 2), at(from, shift + width / 2), at(from + depth, shift + width / 2), at(from + depth, shift - width / 2)]);
    const fitsAt = (r: Region) => sizeOf(common(free, [r])) * scale ** 2 > width * depth * 0.995;
    // Beside a corner or another door it moves along the wall, as long as the box stays above it.
    const shifts = Array.from({ length: Math.floor(width / 2 / STEP + 1e-6) + 1 }, (_, i) => i * STEP).flatMap((d) => (d ? [d, -d] : [0]));
    const found = shifts.map(place).find(fitsAt);
    out.push({ boxes: [el.id], width, depth, region: found ?? place(0), level: part.level, fits: !!found, blocked: isBoxInBeam(el, settings, floor, levels) });
  }
  return out;
}

/** Whether a box goes through the ceiling or into the slab, because there is too little room above the ceiling. */
export function isBoxTight(el: El, settings: WiringSettings, floor: Floor): boolean {
  const levels = levelsOf(floor);
  const level = levels.at(spotOf(el));
  const z = elementHeight(el, settings, floor, levels);
  const half = BOX.high / 2;
  return level < floor.ceiling_height && z + half > level + 1e-6 && (z - half < level - 1e-6 || z + half > floor.ceiling_height + 1e-6);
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
