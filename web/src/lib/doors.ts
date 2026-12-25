import type { DoorHandle, DoorMaterial, DoorOpens, DoorType, FloorDesign, LeafStyle, Opening, Pt } from '../types';
import { archAt, archSteps, underArch, type Arch, type Box } from './arch';
import { dist, projectOnSegment } from './geometry';
import { structureAt } from './structure';
import { along, usableRange } from './walls/follow';
import { placeOpenings, type PlacedOpening } from './walls/openings';

/**
 * What doors look like. The preview, the plan and the 3D view all draw what is worked out here. Lengths are in meters: x from
 * the left as seen from the side that the door opens to, y up from the floor. It is always hinged at the left here, or
 * slides to the left: isMirrored says whether a door in a wall is the other way round.
 */
export const DOOR_MATERIALS: Record<DoorMaterial, { label: string; color: string }> = {
  painted: { label: 'Painted', color: '#f1f0ec' },
  wood: { label: 'Wood', color: '#a8733f' },
  pvc: { label: 'PVC', color: '#f4f5f3' },
  aluminium: { label: 'Aluminium', color: '#383e42' },
  steel: { label: 'Steel', color: '#5a6266' },
  glass: { label: 'All glass', color: '#9aa3a6' },
};
export const DOOR_OPENS: Record<DoorOpens, string> = {
  hinged: 'Hinged, one leaf',
  double: 'Hinged, two leaves',
  uneven: 'Hinged, wide and narrow leaf',
  slide: 'Slides in front of the wall',
  pocket: 'Slides into the wall',
  patio: 'Glides past a fixed panel',
  fold2: 'Folds, two panels',
  fold4: 'Folds, four panels',
  passage: 'Open passage',
};
export const LEAF_STYLES: Record<LeafStyle, string> = { flat: 'Flat', panels2: 'Two panels', panels3: 'Three panels', panels4: 'Four panels', bars: 'Glass with bars', half: 'Half glass', glass: 'Full glass' };
export const HANDLES: Record<DoorHandle, string> = { lever: 'Lever', bar: 'Bar', knob: 'Knob', none: 'None' };
export const DOOR_RANGE = { width: [0.4, 8], height: [1, 5], frame: [0, 0.2], trim: [0, 0.25] } as const;
/** Fixed panels and lights above are at least this large, in meters. */
export const LEAST_FIXED = 0.1;

export const newDoor = (): Omit<DoorType, 'id' | 'name'> => {
  const { color } = DOOR_MATERIALS.painted;
  return { width: 0.9, height: 2.1, opens: 'hinged', style: 'flat', glass: 'clear', material: 'painted', inside: color, outside: color, frameInside: color, frameOutside: color, frame: 0.05, trim: 0.07, handle: 'lever' };
};
export interface DoorPreset {
  id: string;
  label: string;
  look: Partial<Omit<DoorType, 'id' | 'name' | 'width' | 'height'>>;
  /** From the narrowest to the widest that it is meant for. */
  width: [number, number];
  height?: number;
}
const BARE = { hingeSide: undefined, handleSide: undefined, top: undefined, threshold: undefined, handle: 'lever', frame: 0.05 } as const;
export const DOOR_PRESETS: DoorPreset[] = [
  { id: 'interior', label: 'Interior door', look: { ...BARE, opens: 'hinged', style: 'flat' }, width: [0.6, 1.1] },
  { id: 'double', label: 'Double door', look: { ...BARE, opens: 'double', style: 'bars' }, width: [1.2, 2.2] },
  { id: 'entrance', label: 'Entrance with side panel and top light', look: { ...BARE, opens: 'hinged', style: 'panels2', handleSide: 0.4, top: 0.35, threshold: true, handle: 'bar', frame: 0.07 }, width: [1.4, 1.7], height: 2.5 },
  { id: 'slide', label: 'Sliding door', look: { ...BARE, opens: 'slide', style: 'flat', handle: 'bar' }, width: [0.6, 1.6] },
  { id: 'pocket', label: 'Pocket door', look: { ...BARE, opens: 'pocket', style: 'flat' }, width: [0.6, 1.2] },
  { id: 'patio', label: 'Patio door', look: { ...BARE, opens: 'patio', style: 'glass', handle: 'bar', threshold: true, frame: 0.07 }, width: [1.6, 6] },
  { id: 'passage', label: 'Open passage', look: { ...BARE, opens: 'passage' }, width: [0.6, 8] },
];

// ---- the shape of a door
export interface DoorLeaf {
  box: Box;
  outline: Pt[];
  /** What is set in it. A leaf that is all glass is one pane, with nothing around it. */
  panes: { outline: Pt[]; glass: boolean }[];
  bars: Pt[][];
  allGlass: boolean;
  /** Where it is hinged; null when it slides, folds or is fixed. */
  hinge: 'left' | 'right' | null;
  /** Where it moves to; 0 when it does not. */
  slides: -1 | 0 | 1;
  /** One of several that fold together at the side that it moves to. */
  folds?: boolean;
  /** Of two that glide past each other: which is in front, seen from the side that is looked from. */
  track: -1 | 0 | 1;
  handle: Box | null;
}
export interface DoorShape {
  arch: Arch;
  outline: Pt[];
  /** Around the door, without anything on the floor. */
  frame: Pt[] | null;
  trim: Pt[] | null;
  /** Between the leaves and what is fixed beside or above them. */
  posts: Box[];
  fixed: { box: Box; outline: Pt[] }[];
  leaves: DoorLeaf[];
  threshold: Box | null;
  /** What a leaf in front of the wall hangs from. */
  rail: Box | null;
  /** Where the leaves are. */
  zone: Box;
}
type Look = Omit<DoorType, 'id' | 'name' | 'width' | 'height' | 'arch'>;
const GAP = 0.004;
/** How far a leaf in front of the wall is past the opening. */
const PAST = 0.05;
/** The wide one of two uneven leaves. */
const WIDE = 0.68;

export const boxPoints = ({ x1, x2, y1, y2 }: Box): Pt[] => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }];
/** From the floor up, around under the arch and down again; at this distance inside the edge, or outside when less than 0. */
function around(arch: Arch, inset: number, highest = Infinity): Pt[] {
  const [from, to] = [inset, arch.width - inset];
  const xs = arch.rise ? archSteps(arch.width, arch.rise).map((x) => from + (x / arch.width) * (to - from)) : [from, to];
  return [{ x: from, y: 0 }, ...xs.map((x) => ({ x, y: Math.min(highest, archAt(arch, x, inset)) })), { x: to, y: 0 }];
}
const band = (outer: Pt[], inner: Pt[]) => [...outer, ...[...inner].reverse()];

/** highest: up to where there is wall for the trim. */
export function doorShape(look: Look, width: number, height: number, rise = 0, highest = Infinity): DoorShape {
  const arch = { width, height, rise };
  const edge = Math.min(look.frame, width / 6);
  const inner: Box = { x1: edge, x2: width - edge, y1: 0, y2: height - edge };
  const post = Math.max(edge, 0.04);
  const all = inner.x2 - inner.x1;
  const [left, right] = [look.hingeSide ?? 0, look.handleSide ?? 0];
  // Half of it at least is left for the door.
  const fit = Math.min(1, all / 2 / (left + right + (Number(!!left) + Number(!!right)) * post || 1));
  const zone = { ...inner, x1: inner.x1 + (left ? (left + post) * fit : 0), x2: inner.x2 - (right ? (right + post) * fit : 0) };
  const posts: Box[] = [];
  const fixed: Box[] = [];
  if (look.top) {
    zone.y2 = Math.max(height / 2, inner.y2 - look.top - post);
    posts.push({ ...inner, y1: zone.y2, y2: zone.y2 + post });
    fixed.push({ ...inner, y1: zone.y2 + post });
  }
  if (left) {
    posts.push({ x1: zone.x1 - post * fit, x2: zone.x1, y1: 0, y2: zone.y2 }, { x1: inner.x1, x2: zone.x1 - post * fit, y1: 0, y2: post });
    fixed.push({ x1: inner.x1, x2: zone.x1 - post * fit, y1: post, y2: zone.y2 });
  }
  if (right) {
    posts.push({ x1: zone.x2, x2: zone.x2 + post * fit, y1: 0, y2: zone.y2 }, { x1: zone.x2 + post * fit, x2: inner.x2, y1: 0, y2: post });
    fixed.push({ x1: zone.x2 + post * fit, x2: inner.x2, y1: post, y2: zone.y2 });
  }
  const threshold = look.threshold ? { ...zone, y1: 0, y2: 0.015 } : null;
  const leaves = leavesIn({ ...zone, y1: threshold ? threshold.y2 : 0 }, look, arch, edge);
  const front = look.opens === 'slide' ? leaves[0].box : null;
  const trim = look.trim ?? 0;
  return {
    arch,
    outline: underArch(arch, { x1: 0, x2: width, y1: 0, y2: height }),
    frame: edge > 0.001 ? band(around(arch, 0), around(arch, edge)) : null,
    trim: trim > 0.001 ? band(around(arch, -trim, highest), around(arch, Math.min(edge, 0.01))) : null,
    posts,
    fixed: fixed.map((box) => ({ box, outline: underArch(arch, box, edge) })).filter((f) => f.outline.length),
    leaves,
    threshold,
    rail: front && { x1: front.x1 - (front.x2 - front.x1), x2: front.x2, y1: front.y2, y2: front.y2 + 0.05 },
    zone,
  };
}
function leavesIn(zone: Box, look: Look, arch: Arch, edge: number): DoorLeaf[] {
  const { x1, x2, y1, y2 } = zone;
  const w = x2 - x1;
  const part = (from: number, to: number) => ({ x1: x1 + w * from + GAP, x2: x1 + w * to - GAP, y1: y1 + GAP, y2: y2 - GAP });
  const leaf = (box: Box, more: Partial<DoorLeaf>, handle: 'left' | 'right' | null, straight = false) => leafOf(box, look, straight ? { ...arch, height: box.y2, rise: 0 } : arch, straight ? 0 : edge + GAP, more, handle);
  switch (look.opens) {
    case 'hinged': return [leaf(part(0, 1), { hinge: 'left' }, 'right')];
    case 'double': return [leaf(part(0, 0.5), { hinge: 'left' }, 'right'), leaf(part(0.5, 1), { hinge: 'right' }, null)];
    case 'uneven': return [leaf(part(0, WIDE), { hinge: 'left' }, 'right'), leaf(part(WIDE, 1), { hinge: 'right' }, null)];
    case 'slide': return [leaf({ x1: x1 - PAST, x2: x2 + PAST, y1: 0.01, y2: y2 + PAST }, { slides: -1 }, 'right', true)];
    case 'pocket': return [leaf(part(0, 1), { slides: -1 }, 'right')];
    case 'patio': {
      const half = Math.min(0.03 / w, 0.05);
      return [leaf(part(0.5 - half, 1), { track: -1 }, null), leaf(part(0, 0.5 + half), { slides: 1, track: 1 }, 'left')];
    }
    case 'fold2': return [0, 1].map((i) => leaf(part(i / 2, (i + 1) / 2), { slides: -1, folds: true }, i ? 'right' : null));
    case 'fold4': return [0, 1, 2, 3].map((i) => leaf(part(i / 4, (i + 1) / 4), { slides: i < 2 ? -1 : 1, folds: true }, i === 1 ? 'right' : i === 2 ? 'left' : null));
    case 'passage': return [];
  }
}
function leafOf(box: Box, { style, material, handle: kind }: Look, arch: Arch, inset: number, more: Partial<DoorLeaf>, handleAt: 'left' | 'right' | null): DoorLeaf {
  const [w, h] = [box.x2 - box.x1, box.y2 - box.y1];
  const outline = underArch(arch, box, inset);
  const out: DoorLeaf = { box, outline, panes: [], bars: [], allGlass: material === 'glass', hinge: null, slides: 0, track: 0, handle: handleAt && kind !== 'none' ? handleOf(box, kind, handleAt) : null, ...more };
  if (out.allGlass) return { ...out, panes: [{ outline, glass: true }] };
  const rim = Math.min(0.11, w / 5);
  const inner = { x1: box.x1 + rim, x2: box.x2 - rim, y1: box.y1 + Math.min(rim * 1.5, h / 6), y2: box.y2 - rim };
  const gap = rim * 0.8;
  const pane = (b: Box, glass: boolean) => {
    const outline = underArch(arch, b, inset + rim);
    if (outline.length > 2) out.panes.push({ outline, glass });
  };
  /** Rows from the bottom, each with its share of the height. */
  const rows = (shares: number[], cols: number, glassFrom: number) => {
    const free = inner.y2 - inner.y1 - gap * (shares.length - 1);
    let y = inner.y1;
    shares.forEach((share, i) => {
      const cell = (inner.x2 - inner.x1 - gap * (cols - 1)) / cols;
      for (let c = 0; c < cols; c++) pane({ x1: inner.x1 + c * (cell + gap), x2: inner.x1 + c * (cell + gap) + cell, y1: y, y2: y + free * share }, i >= glassFrom);
      y += free * share + gap;
    });
  };
  const cols = w > 0.45 ? 2 : 1;
  if (style === 'panels2') rows([0.38, 0.62], 1, 9);
  if (style === 'panels3') rows([1 / 3, 1 / 3, 1 / 3], 1, 9);
  if (style === 'panels4') rows([0.38, 0.62], cols, 9);
  if (style === 'half') rows([0.42, 0.58], 1, 1);
  if (style === 'glass' || style === 'bars') rows([1], 1, 0);
  if (style === 'bars') {
    const thick = 0.012;
    const bar = (b: Box) => out.bars.push(underArch(arch, b, inset + rim));
    if (cols === 2) bar({ ...inner, x1: (inner.x1 + inner.x2) / 2 - thick, x2: (inner.x1 + inner.x2) / 2 + thick });
    for (const k of [1, 2, 3]) {
      const y = inner.y1 + ((inner.y2 - inner.y1) * k) / 4;
      bar({ ...inner, y1: y - thick, y2: y + thick });
    }
    out.bars = out.bars.filter((b) => b.length > 2);
  }
  return out;
}
function handleOf(box: Box, kind: DoorHandle, at: 'left' | 'right'): Box {
  const y = Math.min(1.02, (box.y1 + box.y2) / 2);
  const off = Math.min(0.055, (box.x2 - box.x1) / 6);
  const x = at === 'right' ? box.x2 - off : box.x1 + off;
  if (kind === 'lever') return at === 'right' ? { x1: x - 0.11, x2: x + 0.015, y1: y - 0.011, y2: y + 0.011 } : { x1: x - 0.015, x2: x + 0.11, y1: y - 0.011, y2: y + 0.011 };
  const [w, h] = kind === 'bar' ? [0.028, Math.min(0.5, (box.y2 - box.y1) / 3)] : [0.055, 0.055];
  return { x1: x - w / 2, x2: x + w / 2, y1: y - h / 2, y2: y + h / 2 };
}
/** The lines that show how a leaf opens: two that meet at the side of the handle, or an arrow. */
export function leafMarks({ box: { x1, x2, y1, y2 }, hinge, slides }: DoorLeaf): Pt[][] {
  const y = (y1 + y2) / 2;
  if (hinge) {
    const [at, to] = hinge === 'left' ? [x1, x2] : [x2, x1];
    return [[{ x: at, y: y2 }, { x: to, y }, { x: at, y: y1 }]];
  }
  if (!slides) return [];
  const [mid, by] = [(x1 + x2) / 2, ((x2 - x1) / 4) * slides];
  const [end, head] = [mid + by, Math.abs(by) / 3];
  const low = y - (y2 - y1) / 5;
  return [[{ x: mid - by, y: low }, { x: end, y: low }], [{ x: end - slides * head, y: low + head }, { x: end, y: low }, { x: end - slides * head, y: low - head }]];
}

// ---- doors in a wall
/** As doors were drawn before there were types. */
export const PLAIN_DOOR: Partial<Look> = { inside: '#e0a06a', outside: '#e0a06a', frameInside: '#e0a06a', frameOutside: '#e0a06a', trim: undefined, handle: 'none' };
export const doorTypeOf = (o: Opening, types: DoorType[] = []) => (o.type === 'door' && o.doorType ? types.find((t) => t.id === o.doorType) : undefined);
/** Whether it is hinged at the right, or slides there, as seen from the side that it opens to. */
export const isMirrored = (o: Pick<Opening, 'flipSide' | 'flipHinge'>) => !!o.flipSide !== !!o.flipHinge;
/** Whether a mirrored one is another door. */
export const isHanded = (t: Pick<DoorType, 'opens' | 'hingeSide' | 'handleSide'>) => !['double', 'fold4', 'passage'].includes(t.opens) || (t.hingeSide ?? 0) !== (t.handleSide ?? 0);
/** Whether it swings to one side of the wall. */
export const swings = (opens: DoorOpens) => opens === 'hinged' || opens === 'double' || opens === 'uneven';
export const handText = (t: Pick<DoorType, 'opens'>, mirrored: boolean) => `${t.opens === 'slide' || t.opens === 'pocket' || t.opens.startsWith('fold') ? 'to the' : t.opens === 'patio' ? 'opens at the' : 'hinged'} ${mirrored ? 'right' : 'left'}`;

/** Sizes that leaves are commonly made in, in meters. */
const LEAF = { hinged: [0.45, 1.1], slide: [0.45, 1.75], pocket: [0.45, 1.25], patio: [0.6, 3], fold: [0.3, 0.9] } as const;
/** What to look at again in the door itself. */
export function doorProblem(look: Look, shape: DoorShape): string | null {
  const { opens } = look;
  if (opens === 'passage' || !shape.leaves.length) return null;
  const wide = Math.max(...shape.leaves.map((l) => l.box.x2 - l.box.x1));
  const [least, most] = swings(opens) ? LEAF.hinged : opens.startsWith('fold') ? LEAF.fold : LEAF[opens as 'slide' | 'pocket' | 'patio'];
  if (wide < least) return 'The leaf is narrow to walk through.';
  if (wide > most) return `The leaf is very wide${swings(opens) ? ': take two leaves, or a fixed panel beside it' : ''}.`;
  if (shape.arch.rise && !look.top && (opens === 'patio' || opens.startsWith('fold') || opens === 'pocket')) return 'A leaf that moves sideways cannot have an arch. Add a light above it, or make the top straight.';
  return null;
}
/** The thinnest wall that a leaf goes into, in meters. */
const POCKET = 0.1;
/** What is in the way of a leaf that slides along the wall or into it. scale: meters per plan unit. */
export function slideProblem(at: PlacedOpening, look: Look, design: Pick<FloorDesign, 'walls' | 'openings' | 'columns' | 'beams'>, scale: number): string | null {
  if (look.opens !== 'slide' && look.opens !== 'pocket') return null;
  const { opening, seg } = at;
  if (look.opens === 'pocket' && seg.thickness * scale < POCKET - 1e-6) return 'The wall is too thin for a leaf to go into it: that takes at least 10 cm.';
  const { leaves: [{ box }], zone } = doorShape(look, at.width * scale, 2.1);
  const size = (box.x2 - box.x1) / scale;
  // The leaf moves from its own place, which may start after a fixed panel.
  const start = zone.x1 / scale;
  const back = !opening.flipHinge;
  const [from, to] = back ? [at.from + start - size, at.from] : [at.to, at.to - start + size];
  if (to <= from) return null;
  const where = look.opens === 'slide' ? 'beside the door for the leaf' : 'in the wall for the leaf';
  const [first, last] = usableRange(seg, design.walls);
  if (from < first - 1e-6 || to > last + 1e-6) return `There is not enough wall ${where}: it ends too soon.`;
  const others = placeOpenings(design.openings.filter((o) => o.id !== opening.id && o.wall === seg.wall.id && o.seg === seg.index), design.walls);
  if (others.some((o) => o.from < to - 1e-6 && o.to > from + 1e-6)) return `There is no room ${where}: another door or window is there.`;
  const spot: PlacedOpening = { ...at, from, to, a: along(seg, from), b: along(seg, to), mid: along(seg, (from + to) / 2), width: to - from };
  if (structureAt(spot, { columns: design.columns }).column) return `There is no room ${where}: a column is there.`;
  const side = opening.flipSide ? -1 : 1;
  const meets = design.walls.some((w) => [0, w.points.length - 1].some((i) => {
    const p = w.points[i];
    if (w.id === seg.wall.id && (i === seg.index || i === seg.index + 1)) return false;
    const on = projectOnSegment(p, spot.a, spot.b);
    if (on.d > seg.thickness / 2 + 1 || Math.min(dist(on.pt, spot.a), dist(on.pt, spot.b)) < 1) return false;
    if (look.opens === 'pocket') return true;
    // Only on the side that the leaf is on.
    const next = w.points[i ? i - 1 : 1];
    return side * (-(seg.b.y - seg.a.y) * (next.x - p.x) + (seg.b.x - seg.a.x) * (next.y - p.y)) > 0;
  }));
  return meets ? `There is no room ${where}: another wall is there.` : null;
}
