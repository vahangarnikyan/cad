import type { CableType, El, ElKind, Floor, FloorDesign, Project, Pt, Pt3, Wire, WireKind, WiringSettings } from '../types';
import { levelsOf, spotOf, type Levels } from './ceilings';
import { isWireOut, socketCount } from './elements';
import { dist, uid } from './geometry';
import { clippedLength, planRoutes, type Routes } from './routing';
import { cableCores, clashingSwitches, groupRuns, switchGroups, switchRole } from './switches';
import { wallCrossings } from './walls/model';
import { OPENING_DEFAULTS, openingHeight } from './walls/openings';

export const DEFAULT_WIRING: WiringSettings = {
  socketMode: 'local_box',
  lightMode: 'local_box',
  switchMode: 'via_box',
  socketHeight: 0.3,
  switchHeight: 0.9,
  mainBoxHeight: 1.5,
  boxCeilingOffset: 0.2,
  hatchJoin: 0.2,
  routing: 'ceiling',
  routeCeilingOffset: 0.15,
  wireStyle: 'orthogonal',
  slackPercent: 10,
  groupExtraPercent: 25,
  straightenBelow: 5,
  wallDistance: 0.3,
  colors: { entry: '#dfe6e7', generator: '#b9d65c', feeder: '#4f9dff', socket: '#ff6f6b', light: '#ffb84a', fan: '#3fd0dc', switch: '#b39bff', motor: '#f07fb6' },
  cuts: { entry: 10, generator: 6, socket_feeder: 2.5, light_feeder: 2.5, socket: 2.5, motor: 2.5, light: 1.5, fan: 1.5, switch: 1.5 },
  switchCores: { two_way: 4, intermediate: 5 },
  conductors: { phase: '#f0706b', neutral: '#4f9dff', earth: '#57c173' },
};

/** The defaults from before the plan was dark. Projects saved them along with any colour that was chosen. */
const OLD_COLORS = { entry: '#111827', feeder: '#2563eb', socket: '#dc2626', light: '#d97706', fan: '#0891b2', switch: '#7c3aed', motor: '#be185d' };
const OLD_CONDUCTORS = { phase: '#dc2626', neutral: '#1d4ed8', earth: '#65a30d' };
/** The defaults, with the colours that were chosen: one that equals its old default was not. */
const chosen = <T extends Record<string, string>>(defaults: T, old: Partial<T>, saved?: Partial<T>): T => ({
  ...defaults,
  ...Object.fromEntries(Object.entries(saved ?? {}).filter(([k, v]) => v?.toLowerCase() !== old[k])),
});

export function resolveWiring(partial?: Partial<WiringSettings>): WiringSettings {
  return {
    ...DEFAULT_WIRING,
    ...partial,
    colors: chosen(DEFAULT_WIRING.colors, OLD_COLORS, partial?.colors),
    cuts: { ...DEFAULT_WIRING.cuts, ...partial?.cuts },
    switchCores: { ...DEFAULT_WIRING.switchCores, ...partial?.switchCores },
    conductors: chosen(DEFAULT_WIRING.conductors, OLD_CONDUCTORS, partial?.conductors),
  };
}

export const KIND_LABEL: Record<ElKind, string> = {
  power_entry: 'Power entry',
  generator: 'Generator',
  main_box: 'Main box',
  local_box: 'Local box',
  socket: 'Socket',
  light: 'Light',
  fan: 'Fan',
  switch: 'Switch',
  riser: 'Riser',
  roller_motor: 'Roller door',
};
export const CABLE_LABEL: Record<CableType, string> = {
  entry: 'Supply',
  generator: 'Generator',
  socket_feeder: 'Main box → socket box',
  light_feeder: 'Main box → lighting box',
  socket: 'Sockets',
  motor: 'Roller doors',
  light: 'Lights',
  fan: 'Fans',
  switch: 'Switch runs',
};
export const CABLE_TYPES = Object.keys(CABLE_LABEL) as CableType[];

/** What a switch can control. */
export const isSwitched = (el: El | undefined) => el?.kind === 'light' || el?.kind === 'fan';
/** A fan sits this far below the ceiling unless told otherwise, in meters. */
const FAN_BELOW_CEILING = 0.2;
/** Height of a cable for a wall lamp unless told otherwise, in meters. */
const WALL_LIGHT_HEIGHT = 1.8;

const WIRE_KIND: Record<ElKind, WireKind | null> = {
  power_entry: null,
  generator: null,
  main_box: 'entry',
  local_box: 'feeder',
  socket: 'socket',
  light: 'light',
  fan: 'fan',
  switch: 'switch',
  riser: null,
  roller_motor: 'motor',
};

export const byId = (design: FloorDesign, id: string) => design.elements.find((e) => e.id === id);

/** The cable that feeds an element (switch runs are tracked separately through el.controls). Never the one from a generator: that only stands in. */
export const supplyWire = (design: FloorDesign, id: string) => design.wires.find((w) => w.from === id && w.kind !== 'switch' && w.kind !== 'generator');
/** The second cable to a main box, from a generator. */
export const generatorWire = (design: FloorDesign, boxId: string) => design.wires.find((w) => w.from === boxId && w.kind === 'generator');

// ---- cable type, color and size
export function cableType(design: FloorDesign, wire: Wire): CableType {
  if (wire.through) return wire.through.type;
  if (wire.kind !== 'feeder') return wire.kind;
  return byId(design, wire.from)?.boxType === 'lighting' ? 'light_feeder' : 'socket_feeder';
}
const COLOR_OF: Record<CableType, WireKind> = { entry: 'entry', generator: 'generator', socket_feeder: 'socket', light_feeder: 'light', socket: 'socket', motor: 'motor', light: 'light', fan: 'fan', switch: 'switch' };
export const cableColor = (type: CableType, settings: WiringSettings) => settings.colors[COLOR_OF[type]];

/** Conductor cross-sections on offer, in mm², and the width each is drawn with, in screen pixels. */
const CUT_WIDTH: [cut: number, px: number][] = [[1.5, 1.5], [2.5, 3], [4, 4.5], [6, 6], [10, 8], [16, 10]];
export const CUTS = CUT_WIDTH.map(([cut]) => cut);
export const cableCut = (design: FloorDesign, wire: Wire, settings: WiringSettings) => wire.cut ?? settings.cuts[cableType(design, wire)];
export const cableWidth = (cut: number) => (CUT_WIDTH.find(([c]) => c >= cut) ?? CUT_WIDTH[CUT_WIDTH.length - 1])[1];
/** Cables have three conductors, phase, neutral and earth, except between switches that work together. */
export const cutLabel = (cut: number, cores = 3) => `${cores}×${cut}`;

export const needsSupply = (el: El) => el.kind !== 'power_entry' && el.kind !== 'generator' && el.kind !== 'switch' && el.kind !== 'riser';
/** Whether something feeds the element; for a cable through a riser, whether it leads anywhere. */
export function isSupplied(design: FloorDesign, id: string) {
  const wire = supplyWire(design, id);
  return !!wire && !wire.through?.open;
}

/** For a socket on a cable of its own from the main box: stands out from those behind a local box or another socket. */
export const DIRECT_SOCKET_COLOR = '#ff1a1a';
/** Whether a cable runs between a socket and a main box, on this floor or through a riser. design: as wiredDesign gives it. */
export function isDirectCable(design: FloorDesign, wire: Wire) {
  if (cableType(design, wire) !== 'socket' || wire.through?.open) return false;
  const source = byId(design, wire.to)?.kind;
  return source === 'main_box' || source === 'riser';
}
export function isDirectSocket(design: FloorDesign, el: El) {
  const wire = el.kind === 'socket' && supplyWire(design, el.id);
  return !!wire && isDirectCable(design, wire);
}
/** The color of an element, on the plan and in 3D. design: as wiredDesign gives it. */
export function elementColor(el: El, design: FloorDesign, settings: WiringSettings): string {
  const c = settings.colors;
  switch (el.kind) {
    case 'socket':
      return isDirectSocket(design, el) ? DIRECT_SOCKET_COLOR : c.socket;
    case 'local_box':
      return el.boxType === 'lighting' ? c.light : c.socket;
    case 'main_box':
      return c.feeder;
    case 'power_entry':
      return c.entry;
    case 'generator':
      return c.generator;
    case 'riser':
      return '#4fd1b5';
    case 'roller_motor':
      return c.motor;
    default:
      return c[el.kind];
  }
}

/** What an element is counted as. */
export function countKey(el: El) {
  if (isWireOut(el)) return `wire_out:${el.kind}`;
  return el.kind === 'local_box' ? `local_box:${el.boxType ?? 'sockets'}` : el.kind;
}

export function elementName(design: FloorDesign, el: El) {
  if (el.label) return el.label;
  const same = design.elements.filter((e) => e.kind === el.kind && isWireOut(e) === isWireOut(el));
  const base = isWireOut(el) ? (el.kind === 'light' ? 'Light wire-out' : 'Power wire-out') : el.kind === 'local_box' ? (el.boxType === 'lighting' ? 'Lighting box' : 'Socket box') : KIND_LABEL[el.kind];
  return `${base} ${same.indexOf(el) + 1}${socketCount(el) > 1 ? ` ×${socketCount(el)}` : ''}`;
}

/** Whether src may feed child. Settings do not restrict this, so any setup can be overridden by hand. */
export function allowedSource(child: El, src: El) {
  if (child.id === src.id) return false;
  if (src.kind === 'riser') return needsSupply(child);
  switch (child.kind) {
    case 'main_box':
      return src.kind === 'power_entry' || src.kind === 'generator';
    case 'local_box':
      return src.kind === 'main_box';
    case 'socket':
      return src.kind === 'main_box' || src.kind === 'socket' || (src.kind === 'local_box' && src.boxType === 'sockets');
    case 'roller_motor':
      return src.kind === 'main_box' || (src.kind === 'local_box' && src.boxType === 'sockets');
    case 'light':
    case 'fan':
      return src.kind === 'main_box' || src.kind === 'light' || (src.kind === 'local_box' && src.boxType === 'lighting');
    default:
      return false;
  }
}

/** True when b is fed, directly or through a chain, by a. */
export function isDownstream(design: FloorDesign, a: string, b: string) {
  const seen = new Set<string>();
  let cur: string | undefined = b;
  while (cur && !seen.has(cur)) {
    if (cur === a) return true;
    seen.add(cur);
    cur = supplyWire(design, cur)?.to;
  }
  return false;
}

/** Everything a box feeds, directly or through a chain, and the switches that control any of it. */
export function connectedTo(design: FloorDesign, boxId: string): Set<string> {
  const ids = new Set(design.elements.filter((e) => e.id !== boxId && isDownstream(design, boxId, e.id)).map((e) => e.id));
  const switches = design.elements.filter((e) => e.kind === 'switch' && e.controls?.some((id) => ids.has(id)));
  for (const sw of switches) ids.add(sw.id);
  return ids;
}

/** Nearest candidate, preferring ones reachable without crossing a wall (same room). */
function nearest(design: FloorDesign, el: El, candidates: El[]) {
  let best: El | null = null;
  let bestScore = Infinity;
  for (const c of candidates) {
    if (c.id === el.id || isDownstream(design, el.id, c.id)) continue;
    const d = dist(el, c);
    const score = wallCrossings(el, c, design.walls) > 0 ? d + 1e7 : d;
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export interface PlaceOptions {
  /** Skip local boxes and chains: feed straight from the main box. */
  direct?: boolean;
  /** The riser through which something on another floor can feed el. */
  viaRiser?: (el: El) => El | null;
}

/** Picks what should feed el under the project's wiring setup. */
export function pickSource(design: FloorDesign, settings: WiringSettings, el: El, opts: PlaceOptions = {}): El | null {
  const of = (kind: ElKind) => design.elements.filter((e) => e.kind === kind);
  const riser = () => opts.viaRiser?.(el) ?? null;
  const main = () => nearest(design, el, of('main_box'));
  switch (el.kind) {
    case 'main_box':
      return nearest(design, el, of('power_entry')) ?? riser();
    case 'local_box':
    case 'roller_motor':
      return main() ?? riser();
    case 'socket':
    case 'light': {
      if (opts.direct) return main() ?? riser();
      const mode = el.kind === 'socket' ? settings.socketMode : settings.lightMode;
      const boxType = el.kind === 'socket' ? 'sockets' : 'lighting';
      const pool = mode === 'local_box' ? of('local_box').filter((b) => b.boxType === boxType) : of(el.kind);
      // Without a box on this floor yet, wait for one rather than lead every cable to another floor.
      return nearest(design, el, pool) ?? main() ?? (mode === 'chain' ? riser() : null);
    }
    case 'fan': {
      if (opts.direct) return main() ?? riser();
      const lighting = nearest(design, el, of('local_box').filter((b) => b.boxType === 'lighting'));
      return lighting ?? (settings.lightMode === 'chain' ? nearest(design, el, of('light')) : null) ?? main() ?? (settings.lightMode === 'chain' ? riser() : null);
    }
    default:
      return null;
  }
}

/**
 * Feeds child from source, replacing its current supply, or its current generator when the source is one. Returns an error
 * message when the link is not allowed. generator: the source is a riser, and what it leads to is a generator.
 */
export function setSource(design: FloorDesign, childId: string, sourceId: string, generator = false): string | null {
  const child = byId(design, childId);
  const src = byId(design, sourceId);
  if (!child || !src) return 'Element not found.';
  if (!allowedSource(child, src)) return `${KIND_LABEL[child.kind]} cannot be fed from ${KIND_LABEL[src.kind].toLowerCase()}.`;
  if (isDownstream(design, childId, sourceId)) return 'That would create a loop: the target is fed from this element.';
  const backup = child.kind === 'main_box' && (generator || src.kind === 'generator');
  const existing = backup ? generatorWire(design, childId) : supplyWire(design, childId);
  if (existing?.to === sourceId) return null;
  design.wires = design.wires.filter((w) => w !== existing);
  const wire: Wire = { id: uid(), from: childId, to: sourceId, kind: backup ? 'generator' : WIRE_KIND[child.kind]!, waypoints: [] };
  if (existing?.cut != null) wire.cut = existing.cut;
  design.wires.push(wire);
  return null;
}

/** Connects every element that has no supply yet and now has something that can feed it. */
export function connectOrphans(design: FloorDesign, settings: WiringSettings, opts: PlaceOptions = {}) {
  for (const el of design.elements) {
    if (!needsSupply(el) || supplyWire(design, el.id)) continue;
    const src = pickSource(design, settings, el, { viaRiser: opts.viaRiser });
    if (src) setSource(design, el.id, src.id);
  }
}

/** The lighting box at the head of a light's supply chain, if any. */
export function lightingBoxOf(design: FloorDesign, lightId: string) {
  const seen = new Set<string>();
  let cur: string | undefined = lightId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const up: string | undefined = supplyWire(design, cur)?.to;
    const el = up ? byId(design, up) : undefined;
    if (!el) return null;
    if (el.kind === 'local_box') return el;
    if (el.kind !== 'light') return null;
    cur = up;
  }
  return null;
}

/**
 * Moves a fan to the lighting box that feeds what its switch controls already, so that the switch needs one cable and
 * works on one circuit. Returns that box if the fan was moved. A fan fed from elsewhere by choice stays there.
 */
export function joinSwitchBox(design: FloorDesign, fanId: string, controls: string[]): El | null {
  const now = byId(design, supplyWire(design, fanId)?.to ?? '');
  if (byId(design, fanId)?.kind !== 'fan' || (now && now.kind !== 'local_box')) return null;
  const boxes = controls.filter((id) => id !== fanId).map((id) => lightingBoxOf(design, id)).filter((b) => !!b);
  if (!boxes.length || boxes.some((b) => b.id === now?.id)) return null;
  return setSource(design, fanId, boxes[0].id) ? null : boxes[0];
}

/** Regenerates switch runs from each switch's controls, keeping the bends of runs that still exist. */
export function rebuildSwitchWires(design: FloorDesign, settings: WiringSettings) {
  const old = design.wires.filter((w) => w.kind === 'switch');
  const next: Wire[] = [];
  for (const sw of design.elements) if (sw.kind === 'switch') sw.controls = (sw.controls ?? []).filter((id) => isSwitched(byId(design, id)));
  /** The boxes and lights that the switched current goes to. */
  const targetsOf = (controls: string[]) => {
    const targets = new Set<string>();
    for (const lightId of controls) {
      const box = settings.switchMode === 'via_box' ? lightingBoxOf(design, lightId) : null;
      if (box) {
        targets.add(box.id);
        continue;
      }
      // A light fed from another light on the same switch is switched through that cable.
      const up = supplyWire(design, lightId)?.to;
      if (up && controls.includes(up)) continue;
      targets.add(lightId);
    }
    return [...targets];
  };
  for (const group of switchGroups(design)) {
    const targets = targetsOf(group[0].controls!);
    const runs = group.length > 1 ? groupRuns(group, targets.map((id) => byId(design, id)!)) : targets.map((to) => [group[0].id, to]);
    for (const [from, to] of runs) {
      const kept = old.find((w) => w.from === from && w.to === to);
      next.push(kept ?? { id: uid(), from, to, kind: 'switch', waypoints: [] });
    }
  }
  design.wires = [...design.wires.filter((w) => w.kind !== 'switch'), ...next];
}

/** Removes an element; whatever it fed is re-fed from its own source where that is allowed. */
export function removeElement(design: FloorDesign, settings: WiringSettings, id: string) {
  const upstream = supplyWire(design, id)?.to;
  const children = design.wires.filter((w) => w.to === id && w.kind !== 'switch').map((w) => w.from);
  design.elements = design.elements.filter((e) => e.id !== id);
  design.wires = design.wires.filter((w) => w.from !== id && w.to !== id);
  if (upstream) for (const child of children) setSource(design, child, upstream);
  rebuildSwitchWires(design, settings);
}

/** Half the height of a junction box, which stays below the slab and above a lowered ceiling. */
const HALF_BOX = 0.03;
/** levels: when many are asked for, those of the floor. */
export function elementHeight(el: El, settings: WiringSettings, floor: Floor, levels?: Levels) {
  if (el.height != null) return el.height;
  switch (el.kind) {
    case 'socket':
      return settings.socketHeight;
    case 'switch':
      return settings.switchHeight;
    case 'main_box':
    case 'power_entry':
    case 'generator':
      return settings.mainBoxHeight;
    case 'local_box': {
      const usual = Math.max(floor.ceiling_height - settings.boxCeilingOffset, 0);
      const top = (levels ?? levelsOf(floor)).topAt(spotOf(el));
      return top < floor.ceiling_height ? Math.min(floor.ceiling_height - HALF_BOX, Math.max(usual, top + HALF_BOX)) : usual;
    }
    case 'light':
      return isWireOut(el) ? WALL_LIGHT_HEIGHT : (levels ?? levelsOf(floor)).at(el);
    case 'fan':
      return Math.max((levels ?? levelsOf(floor)).at(spotOf(el)) - FAN_BELOW_CEILING, 0);
    case 'riser':
      return routeHeight(settings, floor, levels);
    case 'roller_motor': {
      // At the top of its door.
      const door = floor.design.openings.find((o) => o.id === el.opening);
      return door ? openingHeight(door) : OPENING_DEFAULTS.roller.height;
    }
  }
}

/** Assumed scale for an uncalibrated plan: its long side spans 15 m. */
export function effectiveScale(floor: Pick<Floor, 'scale' | 'plan_width' | 'plan_height'>) {
  if (floor.scale) return floor.scale;
  const long = Math.max(floor.plan_width ?? 0, floor.plan_height ?? 0);
  return long ? 15 / long : 0.01;
}

/** Height at which horizontal cable runs travel: below the slab, and above every lowered ceiling. */
export function routeHeight(settings: WiringSettings, floor: Floor, levels: Levels = levelsOf(floor)) {
  if (settings.routing !== 'ceiling') return 0;
  const below = levels.least === null ? settings.routeCeilingOffset : Math.min(settings.routeCeilingOffset, levels.least / 2);
  return Math.max(floor.ceiling_height - below, 0);
}

/**
 * The cable's route in space: up (or down) from the fed element to the routing level,
 * along the plan route, then to the source. The plan view and any 3D view draw this same path.
 */
export function wirePath3D(design: FloorDesign, wire: Wire, settings: WiringSettings, floor: Floor, routes?: Routes, levels: Levels = levelsOf(floor)): Pt3[] {
  const a = byId(design, wire.from);
  const b = byId(design, wire.to);
  const flat = (routes ?? planRoutes(design, settings, effectiveScale(floor))).get(wire.id) ?? [];
  if (!a || !b || flat.length < 2) return [];
  const z = routeHeight(settings, floor, levels);
  return [
    { ...flat[0], z: elementHeight(a, settings, floor, levels) },
    ...flat.map((p) => ({ ...p, z })),
    { ...flat[flat.length - 1], z: wire.through?.z ?? elementHeight(b, settings, floor, levels) },
  ];
}

/** Cable length in meters along the 3D route, plus slack. */
export function wireLength(design: FloorDesign, wire: Wire, settings: WiringSettings, floor: Floor, routes?: Routes, levels?: Levels) {
  const pts = wirePath3D(design, wire, settings, floor, routes, levels);
  const scale = effectiveScale(floor);
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot((pts[i].x - pts[i - 1].x) * scale, (pts[i].y - pts[i - 1].y) * scale, pts[i].z - pts[i - 1].z);
  }
  return total * (1 + settings.slackPercent / 100);
}

interface CableSize {
  cut: number;
  cores: number;
  /** Meters. */
  length: number;
}
/** Adds up the length of cable of each size. */
class Sizes {
  private all = new Map<string, CableSize>();
  add({ cut, cores, length }: CableSize) {
    const key = cutLabel(cut, cores);
    const known = this.all.get(key);
    if (known) known.length += length;
    else this.all.set(key, { cut, cores, length });
  }
  /** Smallest first. */
  list() {
    return [...this.all.values()].sort((a, b) => a.cut - b.cut || a.cores - b.cores);
  }
}

export function summarize(design: FloorDesign, settings: WiringSettings, floor: Floor, routes = planRoutes(design, settings, effectiveScale(floor))) {
  const counts: Record<string, number> = {};
  for (const el of design.elements) {
    const role = el.kind === 'switch' ? switchRole(design, el) : 'single';
    const key = role !== 'single' ? `switch:${role}` : countKey(el);
    counts[key] = (counts[key] ?? 0) + socketCount(el);
    if (key === 'socket') counts.socket_groups = (counts.socket_groups ?? 0) + 1;
  }
  const lengths: Record<CableType, number> = { entry: 0, generator: 0, socket_feeder: 0, light_feeder: 0, socket: 0, motor: 0, light: 0, fan: 0, switch: 0 };
  const sizes = new Sizes();
  const levels = levelsOf(floor);
  for (const w of design.wires) {
    const length = wireLength(design, w, settings, floor, routes, levels);
    lengths[cableType(design, w)] += length;
    sizes.add({ cut: cableCut(design, w, settings), cores: cableCores(design, w, settings), length });
  }
  const unconnected = design.elements.filter((e) => needsSupply(e) && !isSupplied(design, e.id)).length;
  const unlinked = design.elements.filter((e) => e.kind === 'switch' && !(e.controls ?? []).length).length;
  const clipped = clippedLength(routes, design.wires) * effectiveScale(floor);
  const clashing = clashingSwitches(design).length;
  return { counts, lengths, sizes: sizes.list(), clipped, total: Object.values(lengths).reduce((s, v) => s + v, 0), unconnected, unlinked, clashing };
}
export type Summary = ReturnType<typeof summarize>;

/** The totals of several floors. */
export function addSummaries(list: Summary[]): Summary {
  const counts: Record<string, number> = {};
  const lengths: Record<CableType, number> = { entry: 0, generator: 0, socket_feeder: 0, light_feeder: 0, socket: 0, motor: 0, light: 0, fan: 0, switch: 0 };
  const sizes = new Sizes();
  for (const s of list) {
    // Every floor has the same risers.
    for (const [k, n] of Object.entries(s.counts)) counts[k] = k === 'riser' ? Math.max(counts[k] ?? 0, n) : (counts[k] ?? 0) + n;
    for (const k of CABLE_TYPES) lengths[k] += s.lengths[k];
    s.sizes.forEach((x) => sizes.add(x));
  }
  const sum = (key: 'clipped' | 'total' | 'unconnected' | 'unlinked' | 'clashing') => list.reduce((t, s) => t + s[key], 0);
  return { counts, lengths, sizes: sizes.list(), clipped: sum('clipped'), total: sum('total'), unconnected: sum('unconnected'), unlinked: sum('unlinked'), clashing: sum('clashing') };
}
