import type { DoorType, Floor, Opening, Pt, WindowType } from '../../types';
import { PLAIN_DOOR, boxPoints, doorShape, doorTypeOf, isMirrored } from '../doors';
import { archSteps, archAt } from '../arch';
import { region, sizeOf, without, type Region } from '../regions';
import { beamShapes, columnRegions, underBeams } from '../structure';
import { buildJoints, wallOutlines } from '../walls/joints';
import { openingArch, openingHeight, openingSill, placeOpenings, type PlacedOpening } from '../walls/openings';
import { effectiveScale } from '../wiring';
import { lookFrom, typeIdOf } from '../openingTypes';
import { leafMoves, type LeafMove } from './leaves';
import { GLASS_COLOR, shapeOf, typeOf } from '../windows';
import { toMeters, type Plate, type Prism, type Solid } from './place';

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

/** Every wall, in pieces around its doors and windows: beside them, under the sill, and above. What is between an arch and the top of its window is in wallArches. Columns are cut out, and under a beam it ends at that. */
export function wallPrisms(floor: Floor): Prism[] {
  const { walls, openings } = floor.design;
  const scale = effectiveScale(floor);
  const top = floor.ceiling_height;
  const placed = placeOpenings(openings, walls);
  const out: Prism[] = [];
  const columns = columnRegions(floor.design.columns);
  const beams = beamShapes(floor.design.beams);
  let wall = '';
  const add = (part: Pt[], from: number, to: number) => {
    if (part.length < 3) return;
    for (const piece of underBeams(region(part), columns, beams)) addPrism(out, piece.region, scale, from, Math.min(to, top - piece.depth), wall);
  };
  for (const { seg, points } of wallOutlines(buildJoints(walls))) {
    const length = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y);
    if (!length) continue;
    wall = `${seg.wall.id}:${seg.index}`;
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

function addPrism(out: Prism[], { outline, holes }: Region, scale: number, from: number, to: number, wall?: string) {
  if (to - from <= THIN || sizeOf([{ outline, holes }]) * scale ** 2 <= THIN) return;
  const meters = (ring: Pt[]) => ring.map((p) => toMeters(p, scale));
  out.push({ outline: meters(outline), ...(holes.length && { holes: holes.map(meters) }), from, to, ...(wall && { wall }) });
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

/** Where a window or door is, in meters: its origin is its lower left corner as seen from inside, or from where a door opens to. */
interface Spot {
  width: number;
  height: number;
  /** Of the wall. */
  depth: number;
  at: Pick<Plate, 'x' | 'y' | 'z' | 'angle'>;
}
function spotOf({ opening, seg, mid, width: drawn }: PlacedOpening, scale: number, ceiling: number): Spot | null {
  const width = drawn * scale;
  const z = Math.max(0, openingSill(opening));
  const height = Math.min(openingHeight(opening), ceiling - z);
  if (height <= THIN || width <= THIN) return null;
  // Without flipSide, the inside is where depth goes to, and there the wall runs from left to right.
  const angle = Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x) + (opening.flipSide ? Math.PI : 0);
  const center = toMeters(mid, scale);
  return { width, height, depth: seg.thickness * scale, at: { x: center.x - (Math.cos(angle) * width) / 2, y: center.y - (Math.sin(angle) * width) / 2, z, angle } };
}
const placed = (floor: Floor, which: (o: Opening) => unknown) => placeOpenings(floor.design.openings.filter(which), floor.design.walls);

/** The parts of walls in the upper corners of windows and doors with an arch. */
export function wallArches(floor: Floor): Omit<Plate, 'color'>[] {
  const scale = effectiveScale(floor);
  return placed(floor, (o) => o.arch).flatMap((o) => {
    const spot = spotOf(o, scale, floor.ceiling_height);
    if (!spot) return [];
    const { width, height, depth, at } = spot;
    const arch = { width, height, rise: openingArch(o.opening, width, height) };
    if (arch.rise <= THIN) return [];
    const curve = archSteps(width, arch.rise).map((x) => ({ x, y: archAt(arch, x) }));
    const half = (curve.length - 1) / 2;
    const wall = `${o.seg.wall.id}:${o.seg.index}`;
    return [
      { ...at, wall, outline: [...curve.slice(0, half + 1), { x: 0, y: height }], from: -depth / 2, to: depth / 2 },
      { ...at, wall, outline: [...curve.slice(half), { x: width, y: height }], from: -depth / 2, to: depth / 2 },
    ];
  });
}

/** How far parts of a window are from the middle of the wall, in meters: inside is more than 0. */
const FRAME = 0.035;
const SASH = { back: -0.022, front: 0.048 };
const PANE = { 2: 0.012, 3: 0.02 };
const GRIP = '#8f989c';
/** Windows, closed: frames, sashes, glass, handles, sill boards and ledges. */
export function windowPlates(floor: Floor, types: WindowType[] | undefined): Plate[] {
  const scale = effectiveScale(floor);
  return placed(floor, (o) => o.type === 'window').flatMap((o): Plate[] => {
    const type = typeOf(o.opening, types);
    const spot = type && spotOf(o, scale, floor.ceiling_height);
    if (!spot) return [];
    const { width, height, depth, at } = spot;
    const { outline, sections } = shapeOf(o.opening, types, width, height);
    const plate = (color: string, outline: Pt[], from: number, to: number, holes?: Pt[][], opacity?: number): Plate => ({ ...at, opening: o.opening.id, color, outline, from, to, ...(holes && { holes }), ...(opacity && { opacity }) });
    /** Its two halves, each in its own color. */
    const both = (outline: Pt[], from: number, to: number, holes?: Pt[][]) => [plate(type.outside, outline, from, 0, holes), plate(type.inside, outline, 0, to, holes)];
    const box = (x1: number, x2: number, y1: number, y2: number): Pt[] => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];
    // In a thin wall it does not stick out.
    const thick = Math.min(FRAME, Math.max(0.01, depth / 2));
    const out = both(outline, -thick, thick, sections.map((s) => s.outline));
    for (const s of sections) {
      const { opens, outward, glass, } = s.section;
      const pane = PANE[type.panes];
      if (opens !== 'fixed') out.push(...both(s.outline, outward ? -SASH.front : SASH.back, outward ? -SASH.back : SASH.front, [s.glass]));
      if (glass === 'panel') out.push(...both(s.glass, -pane, pane));
      else out.push(plate(GLASS_COLOR[glass].color, s.glass, -pane, pane, undefined, GLASS_COLOR[glass].opacity));
      const face = outward ? -SASH.back : SASH.front;
      if (s.handle) out.push(plate(GRIP, box(s.handle.x1, s.handle.x2, s.handle.y1, s.handle.y2), face, face + 0.035));
    }
    // On the floor there is no sill.
    if (at.z > THIN) {
      if (type.board) out.push(plate(type.inside, box(0, width, 0, 0.025), thick, Math.max(depth / 2, thick) + 0.04));
      if (type.ledge) out.push(plate(type.outside, box(0, width, 0, 0.012), -Math.max(depth / 2, thick) - 0.03, -thick));
    }
    return out;
  });
}

/** How thick a leaf is, and how far trim comes out of the wall, in meters. */
const DOOR = { leaf: 0.04, trim: 0.015, glass: 0.006, sunk: 0.01 };
/** What a door is made of when it is closed: frame, trim, leaves with what is set in them, handles, and what is fixed around them. */
export interface DoorParts {
  opening: string;
  at: Pick<Plate, 'x' | 'y' | 'z' | 'angle'>;
  plates: Plate[];
  /** By leaf, how it opens; null for a fixed one. */
  moves: (LeafMove | null)[];
  /** Where one can walk through once it is open, along it, in meters. */
  way: [number, number];
}
export const doorPlates = (floor: Floor, types: DoorType[] | undefined): Plate[] => doorParts(floor, types).flatMap((d) => d.plates);
/** All doors; one without a type as plain as it always was. */
export function doorParts(floor: Floor, types: DoorType[] | undefined): DoorParts[] {
  const scale = effectiveScale(floor);
  return placed(floor, (o) => o.type === 'door').flatMap((o): DoorParts[] => {
    const type = doorTypeOf(o.opening, types) ?? ({ ...lookFrom(o.opening, o.width * scale), ...PLAIN_DOOR } as DoorType);
    const spot = spotOf(o, scale, floor.ceiling_height);
    if (!spot) return [];
    const { width, height, depth, at } = spot;
    const shape = doorShape(type, width, height, openingArch(o.opening, width, height), floor.ceiling_height - at.z);
    const mirrored = isMirrored(o.opening);
    const seen = (points: Pt[]) => (mirrored ? points.map((p) => ({ x: width - p.x, y: p.y })) : points);
    const out: Plate[] = [];
    let leaf: number | undefined;
    const plate = (color: string, outline: Pt[], from: number, to: number, holes: Pt[][] = [], opacity?: number) => void out.push({ ...at, opening: o.opening.id, ...(leaf !== undefined && { leaf }), color, outline: seen(outline), from, to, ...(holes.length && { holes: holes.map(seen) }), ...(opacity && { opacity }) });
    /** In two halves, each in the color of its side. */
    const both = (front: string, back: string, outline: Pt[], from: number, to: number, holes?: Pt[][]) => {
      plate(back, outline, from, (from + to) / 2, holes);
      plate(front, outline, (from + to) / 2, to, holes);
    };
    const glass = GLASS_COLOR[type.glass];
    const half = Math.max(depth / 2, DOOR.leaf / 2);
    const swung = shape.leaves.some((l) => l.hinge);
    // Hinged leaves are in line with the side that they open to; others hang in the middle or in front of the wall.
    const plane = swung ? half - DOOR.leaf / 2 - 0.003 : 0;
    if (shape.frame) both(type.frameInside, type.frameOutside, shape.frame, -half, half);
    if (shape.trim) {
      plate(type.frameInside, shape.trim, half, half + DOOR.trim);
      plate(type.frameOutside, shape.trim, -half - DOOR.trim, -half);
    }
    for (const p of shape.posts) both(type.frameInside, type.frameOutside, boxPoints(p), Math.max(-half, plane - 0.035), Math.min(half, plane + 0.035));
    for (const f of shape.fixed) plate(glass.color, f.outline, plane - DOOR.glass, plane + DOOR.glass, [], glass.opacity);
    if (shape.threshold) plate('#8f989c', boxPoints(shape.threshold), -half, half);
    const before = half + (type.trim ? DOOR.trim : 0) + 0.008 + DOOR.leaf / 2;
    if (shape.rail) plate('#8f989c', boxPoints(shape.rail), before - 0.01, before + 0.01);
    const thick = type.opens === 'patio' ? 0.018 : DOOR.leaf / 2;
    const moves = leafMoves(shape, mirrored, plane, thick);
    for (const [i, l] of shape.leaves.entries()) {
      leaf = moves[i] ? i : undefined;
      const mid = type.opens === 'slide' ? before : plane + l.track * 0.021;
      if (!l.allGlass) both(type.inside, type.outside, l.outline, mid - thick, mid + thick, l.panes.map((p) => p.outline));
      for (const p of l.panes) {
        if (p.glass) plate(glass.color, p.outline, mid - DOOR.glass, mid + DOOR.glass, [], glass.opacity);
        else both(type.inside, type.outside, p.outline, mid - thick + DOOR.sunk, mid + thick - DOOR.sunk);
      }
      for (const b of l.bars) both(type.inside, type.outside, b, mid - 0.012, mid + 0.012);
      if (l.handle) {
        const from = l.allGlass ? DOOR.glass : thick;
        const [flat, grip] = [from + 0.005, from + 0.045];
        // Where a leaf goes past a wall or another one, or into the wall, there is only room for a flat grip.
        plate('#8f989c', boxPoints(l.handle), mid + from, mid + (type.opens === 'pocket' ? flat : grip));
        plate('#8f989c', boxPoints(l.handle), mid - (l.hinge ? grip : flat), mid - from);
      }
    }
    const { x1, x2 } = shape.zone;
    // Of two panels that glide past each other, one stays.
    const free: [number, number] = type.opens === 'patio' ? [x1, (x1 + x2) / 2] : [x1, x2];
    return [{ opening: o.opening.id, at, plates: out, moves, way: mirrored ? [width - free[1], width - free[0]] : free }];
  });
}

const COLOR = { window: '#6cb8ee', roller: '#e38bb5' };
const LEAF = 0.04;
const GLASS = 0.02;
/** Frame of a window, and depth of the box with a rolled-up curtain, in meters. */
const WINDOW_FRAME = 0.05;
const ROLL = 0.3;

/** Windows without a type, and roller doors, closed. */
export function openingSolids(floor: Floor): Solid[] {
  const scale = effectiveScale(floor);
  return placeOpenings(floor.design.openings.filter((o) => o.type !== 'door' && !typeIdOf(o)), floor.design.walls).flatMap((o) => fill(o, scale, floor.ceiling_height));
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
    color: opening.type === 'window' ? COLOR.window : COLOR.roller,
    opening: opening.id,
    ...(glass && { glass }),
  });
  const height = to - from;
  const z = from + height / 2;
  const frameOf = (thick: number, deep: number) => [part((thick - width) / 2, 0, z, [thick, deep, height]), part((width - thick) / 2, 0, z, [thick, deep, height])];

  if (opening.type === 'window') {
    const frame = Math.min(WINDOW_FRAME, width / 4, height / 4);
    const rail = (at: number) => part(0, 0, at, [width - 2 * frame, WINDOW_FRAME, frame]);
    return [...frameOf(frame, WINDOW_FRAME), rail(from + frame / 2), rail(to - frame / 2), part(0, 0, z, [width - 2 * frame, GLASS, height - 2 * frame], true)];
  }
  const roll = Math.min(ROLL, width / 4);
  const side = opening.flipSide ? -1 : 1;
  // The rolled-up curtain hangs above the opening, or against the ceiling where there is no room for that.
  return [{ ...part(0, 0, z, [width, LEAF, height]), curtain: true }, part(0, (side * (depth + roll)) / 2, Math.min(to + roll / 2, ceiling - roll / 2), [width, roll, roll])];
}
