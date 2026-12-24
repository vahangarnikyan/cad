import type { Floor, Pt, WindowType } from '../../types';
import { archSteps, archAt } from '../arch';
import { region, sizeOf, without, type Region } from '../regions';
import { beamShapes, columnRegions, underBeams } from '../structure';
import { buildJoints, wallOutlines } from '../walls/joints';
import { doorFrame, openingArch, openingHeight, openingSill, placeOpenings, type PlacedOpening } from '../walls/openings';
import { effectiveScale } from '../wiring';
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

/** Where a window is, in meters: its origin is its lower left corner as seen from inside. */
interface WindowSpot {
  width: number;
  height: number;
  /** Of the wall. */
  depth: number;
  at: Pick<Plate, 'x' | 'y' | 'z' | 'angle'>;
}
function windowSpot({ opening, seg, mid, width: drawn }: PlacedOpening, scale: number, ceiling: number): WindowSpot | null {
  const width = drawn * scale;
  const z = Math.max(0, openingSill(opening));
  const height = Math.min(openingHeight(opening), ceiling - z);
  if (height <= THIN || width <= THIN) return null;
  // Without flipSide, the inside is where depth goes to, and there the wall runs from left to right.
  const angle = Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x) + (opening.flipSide ? Math.PI : 0);
  const center = toMeters(mid, scale);
  return { width, height, depth: seg.thickness * scale, at: { x: center.x - (Math.cos(angle) * width) / 2, y: center.y - (Math.sin(angle) * width) / 2, z, angle } };
}
const placedWindows = (floor: Floor) => placeOpenings(floor.design.openings.filter((o) => o.type === 'window'), floor.design.walls);

/** The parts of walls in the upper corners of windows with an arch. */
export function wallArches(floor: Floor): Omit<Plate, 'color'>[] {
  const scale = effectiveScale(floor);
  return placedWindows(floor).flatMap((o) => {
    const spot = windowSpot(o, scale, floor.ceiling_height);
    if (!spot) return [];
    const { width, height, depth, at } = spot;
    const arch = { width, height, rise: openingArch(o.opening, width, height) };
    if (arch.rise <= THIN) return [];
    const curve = archSteps(width, arch.rise).map((x) => ({ x, y: archAt(arch, x) }));
    const half = (curve.length - 1) / 2;
    return [
      { ...at, outline: [...curve.slice(0, half + 1), { x: 0, y: height }], from: -depth / 2, to: depth / 2 },
      { ...at, outline: [...curve.slice(half), { x: width, y: height }], from: -depth / 2, to: depth / 2 },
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
  return placedWindows(floor).flatMap((o): Plate[] => {
    const type = typeOf(o.opening, types);
    const spot = type && windowSpot(o, scale, floor.ceiling_height);
    if (!spot) return [];
    const { width, height, depth, at } = spot;
    const { outline, sections } = shapeOf(o.opening, types, width, height);
    const plate = (color: string, outline: Pt[], from: number, to: number, holes?: Pt[][], opacity?: number): Plate => ({ ...at, color, outline, from, to, ...(holes && { holes }), ...(opacity && { opacity }) });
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

const COLOR = { door: '#e0a06a', window: '#6cb8ee', roller: '#e38bb5' };
const LEAF = 0.04;
const GLASS = 0.02;
/** Frame of a window, and depth of the box with a rolled-up curtain, in meters. */
const WINDOW_FRAME = 0.05;
const ROLL = 0.3;

/** Doors, windows without a type and roller doors, closed. */
export function openingSolids(floor: Floor): Solid[] {
  const scale = effectiveScale(floor);
  return placeOpenings(floor.design.openings.filter((o) => !o.windowType), floor.design.walls).flatMap((o) => fill(o, scale, floor.ceiling_height));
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
