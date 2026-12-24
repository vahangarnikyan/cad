import type { Floor, Pt } from '../../types';
import { region, sizeOf, without, type Region } from '../regions';
import { beamShapes, columnRegions, underBeams } from '../structure';
import { buildJoints, wallOutlines } from '../walls/joints';
import { doorFrame, openingHeight, openingSill, placeOpenings, type PlacedOpening } from '../walls/openings';
import { effectiveScale } from '../wiring';
import { toMeters, type Prism, type Solid } from './place';

/** Smaller leftovers are not worth drawing, in meters or m². */
const THIN = 1e-4;

/** The part of an outline on one side of a line: where dir·p is at least d. */
function clip(outline: Pt[], dir: Pt, d: number): Pt[] {
  const off = (p: Pt) => p.x * dir.x + p.y * dir.y - d;
  return outline.flatMap((p, i) => {
    const q = outline[(i + 1) % outline.length];
    const [a, b] = [off(p), off(q)];
    const cut = a * b < 0 ? [{ x: p.x + ((q.x - p.x) * a) / (a - b), y: p.y + ((q.y - p.y) * a) / (a - b) }] : [];
    return a >= 0 ? [p, ...cut] : cut;
  });
}

/** Every wall, in pieces around its doors and windows: beside them, under the sill, and above. Columns are cut out, and under a beam it ends at that. */
export function wallPrisms(floor: Floor): Prism[] {
  const { walls, openings } = floor.design;
  const scale = effectiveScale(floor);
  const top = floor.ceiling_height;
  const placed = placeOpenings(openings, walls);
  const out: Prism[] = [];
  const columns = columnRegions(floor.design.columns);
  const beams = beamShapes(floor.design.beams);
  const add = (part: Pt[], from: number, to: number) => {
    if (part.length < 3) return;
    for (const piece of underBeams(region(part), columns, beams)) addPrism(out, piece.region, scale, from, Math.min(to, top - piece.depth));
  };
  for (const { seg, points } of wallOutlines(buildJoints(walls))) {
    const length = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    if (!length) continue;
    const dir = { x: (seg.b.x - seg.a.x) / length, y: (seg.b.y - seg.a.y) / length };
    const start = seg.a.x * dir.x + seg.a.y * dir.y;
    const after = (outline: Pt[], d: number) => clip(outline, dir, start + d);
    const before = (outline: Pt[], d: number) => clip(outline, { x: -dir.x, y: -dir.y }, -start - d);
    let rest = points;
    let at = -Infinity;
    const holes = placed.filter((o) => o.seg.wall.id === seg.wall.id && o.seg.index === seg.index).sort((a, b) => a.from - b.from);
    for (const o of holes) {
      const from = Math.max(o.from, at);
      if (o.to <= from) continue;
      add(before(rest, from), 0, top);
      const across = before(after(rest, from), o.to);
      const sill = Math.max(0, openingSill(o.opening));
      add(across, 0, Math.min(sill, top));
      add(across, sill + openingHeight(o.opening), top);
      rest = after(rest, o.to);
      at = o.to;
    }
    add(rest, 0, top);
  }
  return out;
}

function addPrism(out: Prism[], { outline, holes }: Region, scale: number, from: number, to: number) {
  if (to - from <= THIN || sizeOf([{ outline, holes }]) * scale ** 2 <= THIN) return;
  const meters = (ring: Pt[]) => ring.map((p) => toMeters(p, scale));
  out.push({ outline: meters(outline), ...(holes.length && { holes: holes.map(meters) }), from, to });
}

/** Columns from the floor to the slab, and the beams between them. */
export function columnPrisms(floor: Floor): Prism[] {
  const out: Prism[] = [];
  for (const r of columnRegions(floor.design.columns)) addPrism(out, r, effectiveScale(floor), 0, floor.ceiling_height);
  return out;
}
export function beamPrisms(floor: Floor): Prism[] {
  const out: Prism[] = [];
  const top = floor.ceiling_height;
  const taken = columnRegions(floor.design.columns);
  // Where two cross, only the deepest one is drawn.
  for (const { beam, region: r } of beamShapes(floor.design.beams).sort((a, b) => b.beam.depth - a.beam.depth)) {
    for (const piece of without([r], taken)) addPrism(out, piece, effectiveScale(floor), Math.max(0, top - beam.depth), top);
    taken.push(r);
  }
  return out;
}

const COLOR = { door: '#e0a06a', window: '#6cb8ee', roller: '#e38bb5' };
const LEAF = 0.04;
const GLASS = 0.02;
/** Frame of a window, and depth of the box with a rolled-up curtain, in meters. */
const WINDOW_FRAME = 0.05;
const ROLL = 0.3;

/** Doors, windows and roller doors, closed. */
export function openingSolids(floor: Floor): Solid[] {
  const scale = effectiveScale(floor);
  return placeOpenings(floor.design.openings, floor.design.walls).flatMap((o) => fill(o, scale, floor.ceiling_height));
}
function fill({ opening, seg, mid, width: drawn }: PlacedOpening, scale: number, ceiling: number): Solid[] {
  const width = drawn * scale;
  const depth = seg.thickness * scale;
  const from = Math.max(0, openingSill(opening));
  const to = Math.min(from + openingHeight(opening), ceiling);
  if (to - from <= THIN || width <= THIN) return [];
  const angle = Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x);
  const center = toMeters(mid, scale);
  /** along and across: from the middle of the opening. */
  const part = (along: number, across: number, z: number, size: Solid['size'], glass?: boolean): Solid => ({
    layer: 'openings',
    shape: 'box',
    x: center.x + Math.cos(angle) * along - Math.sin(angle) * across,
    y: center.y + Math.sin(angle) * along + Math.cos(angle) * across,
    z,
    angle,
    size,
    color: COLOR[opening.type],
    ...(glass && { glass }),
  });
  const height = to - from;
  const z = from + height / 2;
  const frameOf = (thick: number, deep: number) => [part((thick - width) / 2, 0, z, [thick, deep, height]), part((width - thick) / 2, 0, z, [thick, deep, height])];
  if (opening.type === 'door') {
    const frame = doorFrame(opening, scale, drawn) * scale;
    return [...(frame > THIN ? frameOf(frame, depth) : []), part(0, 0, z, [width - 2 * frame, LEAF, height])];
  }
  if (opening.type === 'window') {
    const frame = Math.min(WINDOW_FRAME, width / 4, height / 4);
    const rail = (at: number) => part(0, 0, at, [width - 2 * frame, WINDOW_FRAME, frame]);
    return [...frameOf(frame, WINDOW_FRAME), rail(from + frame / 2), rail(to - frame / 2), part(0, 0, z, [width - 2 * frame, GLASS, height - 2 * frame], true)];
  }
  const roll = Math.min(ROLL, width / 4);
  const side = opening.flipSide ? -1 : 1;
  // The rolled-up curtain hangs above the opening, or against the ceiling where there is no room for that.
  return [part(0, 0, z, [width, LEAF, height]), part(0, (side * (depth + roll)) / 2, Math.min(to + roll / 2, ceiling - roll / 2), [width, roll, roll])];
}
