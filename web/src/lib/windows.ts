import type { Opening, Pt, WindowGlass, WindowMaterial, WindowOpens, WindowPart, WindowSection, WindowSplit, WindowType } from '../types';
import { outlineSize, underArch, type Arch, type Box } from './arch';
import { openingArch, openingHeight } from './walls/openings';

/**
 * What windows look like. The preview, the plan and the 3D view all draw what is worked out here. Lengths are in meters:
 * x from the left as seen from inside, y up from the bottom of the window.
 */
export const MATERIALS: Record<WindowMaterial, { label: string; color: string; profile: number }> = {
  pvc: { label: 'PVC', color: '#f4f5f3', profile: 0.07 },
  aluminium: { label: 'Aluminium', color: '#383e42', profile: 0.05 },
  wood: { label: 'Wood', color: '#a8733f', profile: 0.08 },
};
export const OPENS: Record<WindowOpens, string> = {
  fixed: 'Fixed',
  turnLeft: 'Tilt & turn, hinged left',
  turnRight: 'Tilt & turn, hinged right',
  left: 'Hinged left',
  right: 'Hinged right',
  tilt: 'Tilts in at the top',
  top: 'Hinged at the top',
  slideLeft: 'Slides to the left',
  slideRight: 'Slides to the right',
};
export const GLASS: Record<WindowGlass, string> = { clear: 'Clear', frosted: 'Frosted', tinted: 'Tinted', panel: 'Solid panel' };
export const GLASS_COLOR: Record<Exclude<WindowGlass, 'panel'>, { color: string; opacity: number }> = {
  clear: { color: '#9cc9dc', opacity: 0.35 },
  frosted: { color: '#e3ecee', opacity: 0.8 },
  tinted: { color: '#4c5a5f', opacity: 0.6 },
};
export const WINDOW_RANGE = { width: [0.2, 12], height: [0.2, 6], profile: [0.02, 0.15] } as const;
/** Smaller sections cannot be made, in meters. */
export const LEAST_SECTION = 0.15;

// ---- layouts
export const isSplit = (p: WindowPart): p is WindowSplit => 'parts' in p;
const section = (opens: WindowOpens = 'fixed', glass: WindowGlass = 'clear'): WindowSection => ({ opens, glass });
const split = (dir: 'x' | 'y', sizes: number[], ...parts: WindowPart[]): WindowSplit => ({ dir, sizes, parts });
export interface Preset {
  id: string;
  label: string;
  layout: WindowPart;
  /** Only for a window that reaches the floor. */
  size?: { width: number; height: number };
}
export const PRESETS: Preset[] = [
  { id: 'one', label: 'One section', layout: section('turnLeft') },
  { id: 'two', label: 'Two sections', layout: split('x', [0.5, 0.5], section(), section('turnRight')) },
  { id: 'three', label: 'Three sections', layout: split('x', [0.3, 0.4, 0.3], section('turnLeft'), section(), section('turnRight')) },
  { id: 'top', label: 'Top light', layout: split('y', [0.28, 0.72], section('tilt'), split('x', [0.5, 0.5], section(), section('turnRight'))) },
  { id: 'slide', label: 'Sliding', layout: split('x', [0.5, 0.5], section(), section('slideLeft')) },
  { id: 'balcony', label: 'Balcony door and window', layout: split('x', [0.42, 0.58], section('turnLeft'), split('y', [0.6, 0.4], section(), section('fixed', 'panel'))), size: { width: 2, height: 2.2 } },
];
export const newWindow = (): Omit<WindowType, 'id' | 'name'> => ({ width: 1.2, height: 1.4, layout: PRESETS[1].layout, material: 'pvc', inside: MATERIALS.pvc.color, outside: MATERIALS.pvc.color, profile: MATERIALS.pvc.profile, panes: 2, board: true, ledge: true });
/** The first of W1, W2, ... that is not taken. */
export function nextName(types: WindowType[]): string {
  for (let n = 1; ; n++) if (!types.some((t) => t.name === `W${n}`)) return `W${n}`;
}

/** Where a section or a split is: the number of the part to go to, from the outside in. */
export type Path = number[];
export const partAt = (layout: WindowPart, path: Path): WindowPart | undefined => path.reduce<WindowPart | undefined>((p, i) => (p && isSplit(p) ? p.parts[i] : undefined), layout);
export function sectionAt(layout: WindowPart, path: Path): WindowSection | undefined {
  const part = partAt(layout, path);
  return part && !isSplit(part) ? part : undefined;
}
function change(layout: WindowPart, path: Path, fn: (p: WindowPart) => WindowPart): WindowPart {
  if (!path.length) return fn(layout);
  if (!isSplit(layout)) return layout;
  return { ...layout, parts: layout.parts.map((p, i) => (i === path[0] ? change(p, path.slice(1), fn) : p)) };
}
export const changeSection = (layout: WindowPart, path: Path, patch: Partial<WindowSection>) => change(layout, path, (p) => (isSplit(p) ? p : { ...p, ...patch }));
/** A part that is divided the same way as what it is in becomes several parts of that. */
function flat(part: WindowPart): WindowPart {
  if (!isSplit(part)) return part;
  if (part.parts.length === 1) return flat(part.parts[0]);
  const parts: WindowPart[] = [];
  const sizes: number[] = [];
  part.parts.map(flat).forEach((p, i) => {
    const inner = isSplit(p) && p.dir === part.dir ? p : { parts: [p], sizes: [1] };
    parts.push(...inner.parts);
    sizes.push(...inner.sizes.map((s) => s * part.sizes[i]));
  });
  return { ...part, parts, sizes };
}
/** Cuts a section in two halves; what is new is fixed. Also says where the old one is now. */
export function splitSection(layout: WindowPart, path: Path, dir: 'x' | 'y'): { layout: WindowPart; path: Path } {
  const old = sectionAt(layout, path);
  if (!old) return { layout, path };
  const parent = path.length ? (partAt(layout, path.slice(0, -1)) as WindowSplit) : null;
  return { layout: flat(change(layout, path, (p) => split(dir, [0.5, 0.5], p, section('fixed', old.glass)))), path: parent?.dir === dir ? path : [...path, 0] };
}
/** Takes a section out: the one beside it gets its room. */
export function removeSection(layout: WindowPart, path: Path): WindowPart {
  if (!path.length) return layout;
  const at = path[path.length - 1];
  return flat(change(layout, path.slice(0, -1), (p) => {
    if (!isSplit(p)) return p;
    const to = at ? at - 1 : 1;
    const sizes = p.sizes.map((s, i) => (i === to ? s + p.sizes[at] : s));
    return { ...p, sizes: sizes.filter((_, i) => i !== at), parts: p.parts.filter((_, i) => i !== at) };
  }));
}
export const equalParts = (layout: WindowPart, path: Path) => change(layout, path, (p) => (isSplit(p) ? { ...p, sizes: p.parts.map(() => 1 / p.parts.length) } : p));
/** Moves the bar after part `index` of a split, so that this part takes `share` of it. The part on the other side of the bar gives or takes. least: share that both keep. */
export function moveBar(layout: WindowPart, path: Path, index: number, share: number, least = 0): WindowPart {
  return change(layout, path, (p) => {
    if (!isSplit(p) || index + 1 >= p.parts.length) return p;
    const both = p.sizes[index] + p.sizes[index + 1];
    const edge = Math.min(least, both / 2);
    const size = Math.min(both - edge, Math.max(edge, share));
    return { ...p, sizes: p.sizes.map((s, i) => (i === index ? size : i === index + 1 ? both - size : s)) };
  });
}
/** The split that decides how wide (x) or high (y) a section is, and which of its parts that is; null when it is the window itself. */
export function sizedBy(layout: WindowPart, path: Path, dir: 'x' | 'y'): { path: Path; index: number } | null {
  for (let i = path.length - 1; i >= 0; i--) if ((partAt(layout, path.slice(0, i)) as WindowSplit).dir === dir) return { path: path.slice(0, i), index: path[i] };
  return null;
}

// ---- the shape of a window
export interface PlacedSection {
  path: Path;
  section: WindowSection;
  /** From bar to bar, measured in the middle of them, or to the edge of the window: these add up to its size. */
  box: Box;
  /** What it fills between the bars. */
  outline: Pt[];
  /** The glass or panel; around it is the sash, if it opens. */
  glass: Pt[];
  pane: Box;
  handle: Box | null;
}
export interface PlacedBar {
  /** The split that it is in, and the part before it. */
  path: Path;
  index: number;
  dir: 'x' | 'y';
  /** Of that split. */
  within: Box;
  box: Box;
}
export interface WindowShape {
  arch: Arch;
  outline: Pt[];
  sections: PlacedSection[];
  bars: PlacedBar[];
}
type Look = Pick<WindowType, 'layout' | 'profile'>;
const HANDLE = { long: 0.13, thick: 0.028 };

export function windowShape({ layout, profile }: Look, width: number, height: number, rise = 0): WindowShape {
  const arch = { width, height, rise };
  const edge = Math.min(profile, width / 6, height / 6);
  const out: WindowShape = { arch, outline: underArch(arch, { x1: 0, x2: width, y1: 0, y2: height }), sections: [], bars: [] };
  const visit = (part: WindowPart, box: Box, path: Path) => {
    if (isSplit(part)) {
      const [w, h] = [box.x2 - box.x1, box.y2 - box.y1];
      let at = 0;
      part.parts.forEach((p, i) => {
        const to = i === part.parts.length - 1 ? 1 : at + part.sizes[i];
        visit(p, part.dir === 'x' ? { ...box, x1: box.x1 + w * at, x2: box.x1 + w * to } : { ...box, y1: box.y2 - h * to, y2: box.y2 - h * at }, [...path, i]);
        if (to < 1) {
          const mid = part.dir === 'x' ? box.x1 + w * to : box.y2 - h * to;
          out.bars.push({ path, index: i, dir: part.dir, within: box, box: part.dir === 'x' ? { ...box, x1: mid - edge / 2, x2: mid + edge / 2 } : { ...box, y1: mid - edge / 2, y2: mid + edge / 2 } });
        }
        at = to;
      });
      return;
    }
    const outer = (v: number, end: number) => (Math.abs(v - end) < 1e-9 ? edge : edge / 2);
    const cell = { x1: box.x1 + outer(box.x1, 0), x2: box.x2 - outer(box.x2, width), y1: box.y1 + outer(box.y1, 0), y2: box.y2 - outer(box.y2, height) };
    if (cell.x2 - cell.x1 < 0.01 || cell.y2 - cell.y1 < 0.01) return;
    const opens = part.opens !== 'fixed';
    const sash = opens ? Math.min(edge * 0.85, (cell.x2 - cell.x1) / 4, (cell.y2 - cell.y1) / 4) : 0;
    const pane = { x1: cell.x1 + sash, x2: cell.x2 - sash, y1: cell.y1 + sash, y2: cell.y2 - sash };
    const outline = underArch(arch, cell, edge);
    // Nothing of it is left where the arch comes down.
    const glass = underArch(arch, pane, edge + sash);
    if (outlineSize(outline) < 1e-3 || outlineSize(glass) < 1e-4) return;
    out.sections.push({ path, section: part, box, outline, glass, pane, handle: opens && !part.noHandle ? handleOf(part.opens, cell, sash, arch, edge) : null });
  };
  visit(layout, { x1: 0, x2: width, y1: 0, y2: height }, []);
  return out;
}
/** In the middle of the sash, on the side that opens. */
function handleOf(opens: WindowOpens, cell: Box, sash: number, arch: Arch, edge: number): Box {
  const outline = underArch(arch, cell, edge);
  const flatTop = Math.max(...outline.map((p) => p.y));
  const mid = { x: (cell.x1 + cell.x2) / 2, y: (cell.y1 + cell.y2) / 2 };
  const box = (x: number, y: number, w: number, h: number) => ({ x1: x - w / 2, x2: x + w / 2, y1: y - h / 2, y2: y + h / 2 });
  if (opens === 'tilt') return box(mid.x, flatTop - sash / 2, Math.min(HANDLE.long, (cell.x2 - cell.x1) / 2), HANDLE.thick);
  if (opens === 'top') return box(mid.x, cell.y1 + sash / 2, Math.min(HANDLE.long, (cell.x2 - cell.x1) / 2), HANDLE.thick);
  const right = opens === 'left' || opens === 'turnLeft' || opens === 'slideLeft';
  // Of a door, where a hand is.
  const y = cell.y2 - cell.y1 > 1.8 ? cell.y1 + 1 : mid.y;
  return box(right ? cell.x2 - sash / 2 : cell.x1 + sash / 2, y, HANDLE.thick, Math.min(HANDLE.long, (cell.y2 - cell.y1) / 2));
}

/**
 * The lines that show how a section opens: two that meet on the side of the handle, for each way that it turns. An arrow
 * for one that slides. Without the arch, which they stay under.
 */
export function openingMarks({ section: { opens }, pane, glass }: Pick<PlacedSection, 'section' | 'pane' | 'glass'>): Pt[][] {
  const top = Math.max(...glass.map((p) => p.y));
  const heightAt = (x: number) => Math.max(...glass.filter((p) => Math.abs(p.x - x) < 1e-6).map((p) => p.y));
  const [x1, x2, y1] = [Math.min(...glass.map((p) => p.x)), Math.max(...glass.map((p) => p.x)), pane.y1];
  const [left, right] = [heightAt(x1), heightAt(x2)];
  const mid = { x: (x1 + x2) / 2, y: (y1 + Math.min(left, right)) / 2 };
  const turn = { left: [[{ x: x1, y: left }, { x: x2, y: mid.y }, { x: x1, y: y1 }]], right: [[{ x: x2, y: right }, { x: x1, y: mid.y }, { x: x2, y: y1 }]] };
  const tilt = [[{ x: x1, y: y1 }, { x: mid.x, y: top }, { x: x2, y: y1 }]];
  switch (opens) {
    case 'left': return turn.left;
    case 'right': return turn.right;
    case 'turnLeft': return [...turn.left, ...tilt];
    case 'turnRight': return [...turn.right, ...tilt];
    case 'tilt': return tilt;
    case 'top': return [[{ x: x1, y: left }, { x: mid.x, y: y1 }, { x: x2, y: right }]];
    case 'slideLeft':
    case 'slideRight': {
      const by = ((x2 - x1) / 4) * (opens === 'slideLeft' ? -1 : 1);
      const head = Math.abs(by) / 3;
      const end = mid.x + by;
      return [[{ x: mid.x - by, y: mid.y }, { x: end, y: mid.y }], [{ x: end - Math.sign(by) * head, y: mid.y + head }, { x: end, y: mid.y }, { x: end - Math.sign(by) * head, y: mid.y - head }]];
    }
    default: return [];
  }
}

// ---- windows in a wall
/** A window without a type, as windows were before there were any. */
export const PLAIN: Pick<WindowType, 'layout' | 'profile' | 'inside' | 'outside' | 'panes' | 'board' | 'ledge'> = { layout: section(), profile: 0.05, inside: '#6cb8ee', outside: '#6cb8ee', panes: 2 };
export const typeOf = (o: Opening, types: WindowType[] = []) => (o.type === 'window' && o.windowType ? types.find((t) => t.id === o.windowType) : undefined);
/** As it is in the wall. width: of the opening, in meters. */
export const shapeOf = (o: Opening, types: WindowType[] | undefined, width: number, height = openingHeight(o)) => windowShape(typeOf(o, types) ?? PLAIN, width, height, openingArch(o, width, height));

/** What a cut through the window meets, a bit above its middle row: sections from the left, as shares of its width. */
export function planOf(layout: WindowPart, level = 0.35): { from: number; to: number; section: WindowSection }[] {
  if (!isSplit(layout)) return [{ from: 0, to: 1, section: layout }];
  if (layout.dir === 'x') {
    let at = 0;
    return layout.parts.flatMap((p, i) => {
      const [from, size] = [at, layout.sizes[i]];
      at += size;
      return planOf(p, level).map((s) => ({ ...s, from: from + s.from * size, to: from + s.to * size }));
    });
  }
  let top = 1;
  for (const [i, p] of layout.parts.entries()) {
    const bottom = top - layout.sizes[i];
    if (level >= bottom - 1e-9 || i === layout.parts.length - 1) return planOf(p, Math.max(0, Math.min(1, (level - bottom) / layout.sizes[i])));
    top = bottom;
  }
  return [];
}

/** Of the glass that is seen, in m². */
export const glassSize = (t: Pick<WindowType, 'layout' | 'profile' | 'width' | 'height' | 'arch'>) => windowShape(t, t.width, t.height, archOf(t)).sections.reduce((sum, s) => (s.section.glass === 'panel' ? sum : sum + outlineSize(s.glass)), 0);
export const archOf = ({ width, height, arch }: Pick<WindowType, 'width' | 'height' | 'arch'>) => (arch ? Math.max(0, Math.min(arch, width / 2, height - 0.05)) : 0);

/** Sizes that sashes are commonly made in, in meters. */
const SASH = {
  turn: { width: [0.35, 1.4], height: [0.45, 2.5] },
  tilt: { width: [0.35, 2.4], height: [0.3, 1.5] },
  slide: { width: [0.5, 3], height: [0.5, 2.8] },
};
/** What to look at again in a section, or null. */
export function sectionProblem({ section: { opens }, box, outline }: PlacedSection, arch: Arch): string | null {
  const [w, h] = [box.x2 - box.x1, box.y2 - box.y1];
  if (w < LEAST_SECTION || h < LEAST_SECTION) return 'This section is very small.';
  if (opens === 'fixed') return null;
  const slides = opens.startsWith('slide');
  if (slides && arch.rise && outline.length > 4) return 'A section under an arch cannot slide.';
  const kind = slides ? SASH.slide : opens === 'tilt' || opens === 'top' ? SASH.tilt : SASH.turn;
  if (w < kind.width[0] || h < kind.height[0]) return 'Small for a section that opens.';
  if (w > kind.width[1] || h > kind.height[1]) return 'Large for a section that opens: it gets heavy. Ask the supplier.';
  return kind === SASH.turn && w > h * 1.5 ? 'Much wider than it is high: a section hinged at the side will sag.' : null;
}
