import type { BoxBuild, CableType, El, Floor, PanelSetup, Places, Project, Pt, RcdBy, WiringSettings } from '../types';
import { dist } from './geometry';
import { sizesOf, type BoardSize } from './enclosures';
import { wiredDesign } from './risers';
import { byId, cableCut, cableType, connectedTo, elementName, supplyWire } from './wiring';

/** What a main box contains: planning defaults for a single-phase board, not a check against any regulations. */
const DEFAULT_PANEL: PanelSetup = { range: 'abb-mistral41f', rows: 2, cols: 12, rcd: true, rcdBy: 'floor' };
export const panelOf = (box: El): PanelSetup => ({ ...DEFAULT_PANEL, ...box.panel });

// ---- ratings, in amperes
/** Per conductor cross-section in mm²: the usual breaker, and the largest one that still protects the cable. */
const BY_CUT: [cut: number, usual: number, max: number][] = [[1.5, 10, 16], [2.5, 16, 20], [4, 25, 25], [6, 32, 32], [10, 50, 50], [16, 63, 63]];
const row = (cut: number) => BY_CUT.filter(([c]) => c <= cut).pop() ?? BY_CUT[0];
export const usualRating = (cut: number) => row(cut)[1];
export const maxRating = (cut: number) => row(cut)[2];
export const BREAKER_RATINGS = [6, 10, 16, 20, 25, 32, 40, 50, 63];
export const MAIN_RATINGS = [10, 16, 20, 25, 32, 40, 50, 63, 80, 100];
const RCD_RATINGS = [40, 63, 80, 100];

// ---- circuits
export interface Circuit {
  /** The element its cable feeds, which may be on another floor. */
  id: string;
  name: string;
  type: CableType;
  /** The thinnest cable anywhere on the circuit, in mm²: that is the one the breaker has to protect. */
  cut: number;
  /** The cable that leaves the box, in mm². */
  cable: number;
  /** Where the fed element is. */
  floor: Pick<Floor, 'id' | 'idx' | 'name'>;
  /** Position of the local box that it feeds, if it feeds one. */
  box?: Pt;
}
const TYPE_ORDER: CableType[] = ['socket_feeder', 'socket', 'light_feeder', 'light', 'fan'];
export const isSocketCircuit = (c: Circuit) => c.type === 'socket_feeder' || c.type === 'socket';

/** One circuit for every cable that leaves the box, also through a riser. */
export function circuitsOf(project: Project, floor: Floor, boxId: string, settings: WiringSettings): Circuit[] {
  const circuits: Circuit[] = [];
  for (const wire of wiredDesign(project, floor, settings).wires) {
    if (wire.to !== boxId || wire.kind === 'switch') continue;
    const leg = wire.through?.leg;
    const home = leg ? project.floors.find((f) => f.id === leg.floor) : floor;
    const d = home?.design;
    const own = leg ? d?.wires.find((w) => w.id === leg.wire) : wire;
    const fed = d && own && byId(d, own.from);
    if (!home || !d || !own || !fed) continue;
    const on = connectedTo(d, fed.id).add(fed.id);
    const cables = d.wires.filter((w) => on.has(w.from) && (w.kind !== 'switch' || on.has(w.to)));
    circuits.push({
      id: fed.id,
      name: elementName(d, fed) + (leg ? ` (${home.name})` : ''),
      type: cableType(d, own),
      cut: Math.min(...cables.map((w) => cableCut(d, w, settings))),
      cable: cableCut(d, own, settings),
      floor: { id: home.id, idx: home.idx, name: home.name },
      box: fed.kind === 'local_box' ? { x: fed.x, y: fed.y } : undefined,
    });
  }
  return circuits.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
}
export const supplyCut = (floor: Floor, boxId: string, settings: WiringSettings) => supplyWire(floor.design, boxId)?.cut ?? settings.cuts.entry;

// ---- devices
export interface Device {
  /** isolator: a switch-disconnector, to turn off everything behind it by hand. */
  kind: 'main' | 'isolator' | 'rcd' | 'breaker';
  /** Of a breaker: its circuit's id. Of an isolator or RCD: its id in the build. */
  id: string;
  /** Modules. */
  width: number;
  rating: number;
  /** Each kind is numbered from 1. */
  no: number;
  /** Given by the user, to isolators and RCDs. */
  name?: string;
  /** Id of the isolator or RCD that it is connected to; none for the main breaker. */
  feeder?: string;
  /** Of a breaker: came with a new cable, and nothing was chosen for it yet. */
  fresh?: boolean;
  circuit?: Circuit;
  /** Of an RCD: what it protects. */
  label?: string;
  /** Of a breaker: the key of the RCD it is behind. */
  group?: string;
  /** The rating is more than the cable can carry. */
  tooHigh?: boolean;
}
const floorKey = (c: Circuit) => `${isSocketCircuit(c) ? 'sockets' : 'lighting'}@${c.floor.id}`;
const isExtra = (key: string) => key.startsWith('extra');

/** Every socket box with a lighting box of its floor, the closest ones first; each box is in one pair at most. */
function boxPairs(circuits: Circuit[]): [sockets: Circuit, lighting: Circuit][] {
  const boxes = circuits.filter((c) => c.box);
  const near = boxes
    .filter(isSocketCircuit)
    .flatMap((s) => boxes.filter((l) => !isSocketCircuit(l) && l.floor.id === s.floor.id).map((l) => ({ s, l, d: dist(s.box!, l.box!) })))
    .sort((a, b) => a.d - b.d);
  const taken = new Set<Circuit>();
  const pairs: [Circuit, Circuit][] = [];
  for (const { s, l } of near) {
    if (taken.has(s) || taken.has(l)) continue;
    taken.add(s).add(l);
    pairs.push([s, l]);
  }
  return pairs;
}
/** The RCD group of every circuit when nothing is chosen by hand, in the order of the groups in the box: floor by floor. */
function autoGroups(circuits: Circuit[], by: RcdBy): Map<string, string> {
  const partner = new Map(by === 'boxes' ? boxPairs(circuits).map(([s, l]) => [l.id, s.id]) : []);
  const ownBox = (c: Circuit) => by === 'boxes' && !!c.box;
  const sorted = [...circuits].sort((a, b) => a.floor.idx - b.floor.idx || Number(ownBox(b)) - Number(ownBox(a)));
  return new Map(sorted.map((c) => [c.id, ownBox(c) ? `box@${partner.get(c.id) ?? c.id}` : floorKey(c)]));
}
/** The RCD group of every circuit; null for none. A chosen group that the current way of grouping does not have is ignored. */
export function rcdGroups(circuits: Circuit[], setup: PanelSetup): Map<string, string | null> {
  if (!setup.rcd) return new Map(circuits.map((c) => [c.id, null]));
  const auto = autoGroups(circuits, setup.rcdBy);
  const known = new Set(auto.values());
  return new Map(
    circuits.map((c) => {
      const chosen = setup.circuits?.[c.id]?.rcd;
      return [c.id, chosen === null || (chosen && (isExtra(chosen) || known.has(chosen))) ? chosen : auto.get(c.id)!];
    }),
  );
}
const newId = (base: string, taken: string[]) => {
  let n = 1;
  while (taken.includes(`${base}:${n}`)) n++;
  return `${base}:${n}`;
};

// ---- isolators, RCDs and what they feed
interface Resolved extends Omit<BoxBuild, 'feeds'> {
  feeds: Map<string, string | null>;
  /** Circuits that came later and found no RCD for their kind. */
  fresh: Set<string>;
}
/** The user's own build, or the automatic one: everything behind one isolator, with the RCD groups that were asked for. */
function resolveBuild(circuits: Circuit[], setup: PanelSetup): Resolved {
  const own = setup.build;
  const fresh = new Set<string>();
  if (!own) {
    const groups = rcdGroups(circuits, setup);
    const used = new Set(groups.values());
    const extras = [...used].filter((k) => k !== null && isExtra(k)).sort((a, b) => a!.localeCompare(b!, 'en', { numeric: true }));
    const keys = [...new Set([...autoGroups(circuits, setup.rcdBy).values(), ...extras])].filter((k) => k !== null && used.has(k)) as string[];
    const isolator = 'isolator:1';
    return { isolators: [{ id: isolator }], rcds: keys.map((id) => ({ id, isolator })), feeds: new Map(circuits.map((c) => [c.id, groups.get(c.id) ?? isolator])), fresh };
  }
  const rcds = new Set(own.rcds.map((r) => r.id));
  const known = new Set([...rcds, ...own.isolators.map((i) => i.id)]);
  const settled = (c: Circuit) => own.feeds[c.id] === null || known.has(own.feeds[c.id]!);
  const feeds = new Map(
    circuits.map((c) => {
      if (settled(c)) return [c.id, own.feeds[c.id]];
      // A new cable: with the others of its kind on its floor, if those have an RCD.
      const like = circuits.find((o) => o.floor.id === c.floor.id && isSocketCircuit(o) === isSocketCircuit(c) && rcds.has(own.feeds[o.id]!));
      if (!like) fresh.add(c.id);
      return [c.id, like ? own.feeds[like.id] : (own.isolators[0]?.id ?? null)];
    }),
  );
  return { isolators: own.isolators, rcds: own.rcds, feeds, fresh };
}
/** The build of a box as it is now, with one change made to it, ready to be saved. */
export function editBuild(circuits: Circuit[], setup: PanelSetup, change: (b: BoxBuild) => void): BoxBuild {
  const { isolators, rcds, feeds, fresh } = resolveBuild(circuits, setup);
  const build: BoxBuild = {
    isolators: isolators.map((i) => ({ ...i })),
    rcds: rcds.map((r) => ({ ...r })),
    feeds: { ...setup.build?.feeds, ...Object.fromEntries([...feeds].filter(([id]) => !fresh.has(id))) },
  };
  change(build);
  return build;
}
export function addIsolator(b: BoxBuild) {
  const id = newId('isolator', b.isolators.map((i) => i.id));
  b.isolators.push({ id });
  return id;
}
export function addRcd(b: BoxBuild, isolator: string | null = b.isolators[0]?.id ?? null) {
  const id = newId('extra', b.rcds.map((r) => r.id));
  b.rcds.push({ id, isolator });
  return id;
}
/** Connects a circuit to an RCD or isolator, or an RCD to an isolator; null for the main breaker. */
export function connectTo(b: BoxBuild, id: string, to: string | null) {
  const rcd = b.rcds.find((r) => r.id === id);
  if (rcd) rcd.isolator = to;
  else b.feeds[id] = to;
}
/** Removes an isolator or RCD; what it fed is then fed by what fed it. */
export function removeGroup(b: BoxBuild, id: string) {
  const up = b.rcds.find((r) => r.id === id)?.isolator ?? null;
  b.isolators = b.isolators.filter((i) => i.id !== id);
  b.rcds = b.rcds.filter((r) => r.id !== id);
  for (const r of b.rcds) if (r.isolator === id) r.isolator = up;
  for (const [circuit, feed] of Object.entries(b.feeds)) if (feed === id) b.feeds[circuit] = up;
}
/**
 * Puts one circuit behind another isolator. If it has an RCD, it keeps being protected: that RCD moves along when it has
 * no other circuits, otherwise the circuit gets one that is there, or a new one.
 */
export function moveBehind(b: BoxBuild, circuit: string, isolator: string | null, circuits: Circuit[]) {
  const rcd = b.rcds.find((r) => r.id === b.feeds[circuit]);
  if (!rcd) return void (b.feeds[circuit] = isolator);
  if (rcd.isolator === isolator) return;
  if (circuits.every((c) => c.id === circuit || b.feeds[c.id] !== rcd.id)) rcd.isolator = isolator;
  else b.feeds[circuit] = b.rcds.find((r) => r.isolator === isolator)?.id ?? addRcd(b, isolator);
}

/** What an RCD protects, in short. */
function rcdLabel(key: string, circuits: Circuit[], all: Circuit[]) {
  if (!circuits.length) return 'empty';
  const [base] = key.split('@');
  const kinds = new Set(circuits.map(isSocketCircuit));
  const floors = new Set(circuits.map((c) => c.floor.id));
  const whole = kinds.size === 1 && base === (kinds.has(true) ? 'sockets' : 'lighting');
  if (circuits.length <= 2 && !whole) return circuits.map((c) => c.name).join(' + ');
  const what = kinds.size > 1 ? 'Sockets + lights' : kinds.has(true) ? 'Sockets' : 'Lights';
  return what + (floors.size === 1 && all.some((c) => !floors.has(c.floor.id)) ? ` (${circuits[0].floor.name})` : '');
}
export const deviceName = (d: Device) => d.name ?? (d.kind === 'main' ? 'Main breaker' : d.kind === 'isolator' ? `Isolator ${d.no}` : d.kind === 'rcd' ? `RCD ${d.no}` : d.circuit!.name);

/** Everything in the box in its order: each device is followed by what it feeds, breakers first. */
export function panelDevices(circuits: Circuit[], setup: PanelSetup, supply: number): Device[] {
  const mainRating = setup.mainRating ?? usualRating(supply);
  const groupRating = RCD_RATINGS.find((r) => r >= mainRating) ?? RCD_RATINGS[RCD_RATINGS.length - 1];
  const devices: Device[] = [{ kind: 'main', id: 'main', width: 2, rating: mainRating, no: 1, tooHigh: mainRating > maxRating(supply) }];
  const build = resolveBuild(circuits, setup);
  let no = 0;
  const addBreakers = (feeder: string | null, rcd?: string) => {
    for (const circuit of circuits) {
      if (build.feeds.get(circuit.id) !== feeder) continue;
      const rating = setup.circuits?.[circuit.id]?.rating ?? usualRating(circuit.cut);
      devices.push({ kind: 'breaker', id: circuit.id, width: 1, rating, no: ++no, circuit, feeder: feeder ?? undefined, group: rcd, fresh: build.fresh.has(circuit.id), tooHigh: rating > maxRating(circuit.cut) });
    }
  };
  const addFed = (feeder: string | null) => {
    addBreakers(feeder);
    build.rcds.forEach(({ id, name, isolator }, i) => {
      if (isolator !== feeder) return;
      const label = rcdLabel(id, circuits.filter((c) => build.feeds.get(c.id) === id), circuits);
      devices.push({ kind: 'rcd', id, name, width: 2, rating: groupRating, no: i + 1, feeder: feeder ?? undefined, label });
      addBreakers(id, id);
    });
  };
  addFed(null);
  build.isolators.forEach(({ id, name }, i) => {
    devices.push({ kind: 'isolator', id, name, width: 2, rating: groupRating, no: i + 1 });
    addFed(id);
  });
  return devices;
}

// ---- places in the box
export interface Slot {
  device: Device;
  /** First module, from 0. */
  at: number;
}
export interface Layout {
  rows: Slot[][];
  /** Devices with no place left. */
  overflow: Device[];
}
/** Names a device in PanelSetup.places. */
export const placeKey = (d: Pick<Device, 'kind' | 'id'>) => (d.kind === 'main' ? 'main' : `${d.kind}:${d.id}`);
const overlaps = (at: number, width: number, s: Slot) => at < s.at + s.device.width && s.at < at + width;

/**
 * Places the devices row by row, none of them over the end of a row. Once places were chosen by hand, those are kept
 * as far as the box has them, and every other device takes the first free place that is wide enough.
 */
export function layoutPanel(devices: Device[], [rows, cols]: BoardSize, places?: Places): Layout {
  const placed: Slot[][] = Array.from({ length: rows }, () => []);
  if (places) {
    const free = (r: number, at: number, width: number) => r >= 0 && r < rows && at >= 0 && at + width <= cols && !placed[r].some((s) => overlaps(at, width, s));
    const rest = devices.filter((device) => {
      const p = places[placeKey(device)];
      if (!p || !free(p.row, p.at, device.width)) return true;
      placed[p.row].push({ device, at: p.at });
      return false;
    });
    const overflow = rest.filter((device) => {
      for (let r = 0; r < rows; r++) {
        for (let at = 0; at + device.width <= cols; at++) {
          if (!free(r, at, device.width)) continue;
          placed[r].push({ device, at });
          return false;
        }
      }
      return true;
    });
    for (const slots of placed) slots.sort((a, b) => a.at - b.at);
    return { rows: placed, overflow };
  }
  let r = 0;
  let at = 0;
  for (const [i, device] of devices.entries()) {
    if (at + device.width > cols) {
      r++;
      at = 0;
    }
    if (r >= rows || device.width > cols) return { rows: placed, overflow: devices.slice(i) };
    placed[r].push({ device, at });
    at += device.width;
  }
  return { rows: placed, overflow: [] };
}
/** Where everything in the box is now, to keep it there. */
export const placesOf = (layout: Layout): Places => Object.fromEntries(layout.rows.flatMap((slots, row) => slots.map((s) => [placeKey(s.device), { row, at: s.at }])));
/**
 * Moves a device to a place, given by its first module. Devices that are wholly in the way change places with it.
 * Returns where it lands and the places of everything in the box, or null if it cannot go there.
 */
export function moveDevice(layout: Layout, device: Device, row: number, at: number, cols: number): { at: number; places: Places } | null {
  const key = placeKey(device);
  const width = device.width;
  const isIt = (s: Slot) => placeKey(s.device) === key;
  if (!layout.rows[row]) return null;
  const hit = (x: number) => layout.rows[row].filter((s) => !isIt(s) && overlaps(x, width, s));
  // Half over a device of the same width: meant for that one.
  const [only, ...others] = hit(at);
  if (only && !others.length && only.device.width === width) at = only.at;
  if (at < 0 || at + width > cols) return null;
  const inTheWay = hit(at);
  const places = placesOf(layout);
  const from = places[key];
  if (inTheWay.length && (!from || inTheWay.some((s) => s.at < at || s.at + s.device.width > at + width))) return null;
  // Onto a part of its own old place: the others go around it to what it leaves free.
  const shift = from && (from.row === row && Math.abs(from.at - at) < width ? Math.sign(from.at - at) * width : from.at - at);
  for (const s of inTheWay) places[placeKey(s.device)] = { row: from.row, at: s.at + shift };
  places[key] = { row, at };
  return { at, places };
}
export const modulesOf = (devices: Device[]) => devices.reduce((n, d) => n + d.width, 0);
/** The smallest size of a range that holds everything; null when none does. */
export const smallestFit = (devices: Device[], range: string, cols?: number, places?: Places): BoardSize | null =>
  sizesOf(range, cols).find((size) => !layoutPanel(devices, size, places).overflow.length) ?? null;
