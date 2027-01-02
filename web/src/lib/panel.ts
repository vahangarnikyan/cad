import type { BoxBuild, CableType, El, Floor, PanelSetup, Places, Project, Pt, RcdBy, WiringSettings } from '../types';
import { areaReport, type Area, type AreaReport } from './areas';
import { isWireOut, socketCount } from './elements';
import { dist } from './geometry';
import { sizesOf, type BoardSize } from './enclosures';
import { sourceThrough, wiredDesign } from './risers';
import { byId, cableCut, cableType, connectedTo, elementName, generatorWire, supplyWire } from './wiring';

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
export const RCD_RATINGS = [25, 40, 63, 80, 100];
const ISOLATOR_RATINGS = [40, 63, 80, 100];
const BUS_RATINGS = [63, 80, 100];
export const TRANSFER_RATINGS = [25, 40, 63, 80, 100];
/** Modules of a 2-pole changeover switch. By hand: as in catalogues, for I-0-II. Automatic ones differ a lot between makers, so that one is an estimate. */
const TRANSFER_WIDTH = { manual: 4, auto: 6 };
/**
 * Distribution blocks for one conductor, smallest first. Only the outputs that take the wires to the devices count: those are
 * as thick as the supply cable, as nothing but the main breaker protects them. The widths, in modules, are estimates.
 */
export const blockSizes = (supply: number): { rating: number; outputs: number; width: number }[] => [
  { rating: 80, outputs: supply > 6 ? 2 : 6, width: 2 }, // 2 × 16 + 4 × 6 mm²
  { rating: 125, outputs: 6, width: 2 }, // 6 × 16 mm²
  { rating: 250, outputs: supply > 10 ? 7 : 11, width: 3 }, // 2 × 35 + 5 × 16 + 4 × 10 mm²
];
/** The smallest size that is enough, or the largest there is. */
const sizeFor = (sizes: number[], amps: number) => sizes.find((r) => r >= amps) ?? sizes[sizes.length - 1];
/** What can be chosen for a cable: nothing above what it can carry. One that was chosen for a thicker cable stays in the list. */
export const ratingsFor = (all: number[], cut: number, chosen?: number) => all.filter((r) => r <= maxRating(cut) || r === chosen);

// ---- circuits
export interface Circuit {
  /** The element its cable feeds, which may be on another floor. */
  id: string;
  /** After the areas it serves, such as "Kitchen sockets", unless its element is another main box or has a label of its own. */
  name: string;
  /** The same for narrow places: only the areas. */
  short: string;
  /** The element's own name, as on the plan. */
  fed: string;
  /** Where its sockets, lights and fans are, those with the most first. */
  areas: { name: string; count: number }[];
  type: CableType;
  /** The thinnest cable that the breaker has to protect, in mm²: anywhere on the circuit, but not behind another main box, which has breakers of its own. */
  cut: number;
  /** The cable that leaves the box, in mm². */
  cable: number;
  /** Where the fed element is. */
  floor: Pick<Floor, 'id' | 'idx' | 'name'>;
  /** Position of the local box that it feeds, if it feeds one. */
  box?: Pt;
}
const TYPE_ORDER: CableType[] = ['socket_feeder', 'socket', 'motor', 'light_feeder', 'light', 'fan'];
export const isSocketCircuit = (c: Circuit) => c.type === 'socket_feeder' || c.type === 'socket';
/** Roller doors share the RCD of the sockets, so that a fault in one does not turn off the lights. */
const isPowerCircuit = (c: Circuit) => isSocketCircuit(c) || c.type === 'motor';
/** Feeds another main box, which has RCDs of its own: one here would turn off everything behind that box at once. */
const isBoxCircuit = (c: Circuit) => c.type === 'entry';
const whatOf = (c: Circuit) => (isBoxCircuit(c) ? 'Main boxes' : isSocketCircuit(c) ? 'Sockets' : c.type === 'motor' ? 'Roller doors' : 'Lights');

const OUTSIDE = 'Outside';
const plural = (word: string, n: number) => (n === 1 ? word : word + 's');
/** Where the sockets, lights and fans of a circuit are, and what to call it for that; without a labeled area it has no such name. */
function servedAreas(els: El[], report: AreaReport) {
  const used = els.filter((e) => e.kind === 'socket' || e.kind === 'light' || e.kind === 'fan' || e.kind === 'roller_motor');
  const ids = new Set(used.map((e) => e.id));
  const count = (list: El[]) => list.reduce((n, e) => n + (ids.has(e.id) ? socketCount(e) : 0), 0);
  const found = report.areas.map(({ area, elements }) => ({ name: area.name, labeled: area.labels.length > 0, count: count(elements) }));
  const all = [...found, { name: OUTSIDE, labeled: false, count: count(report.outside.elements) }].filter((a) => a.count).sort((a, b) => b.count - a.count);
  const areas = all.map(({ name, count }) => ({ name, count }));
  if (!all.some((a) => a.labeled)) return { areas };
  // Two rooms of the same name are named once.
  const names = [...new Set(areas.map((a) => a.name))];
  const of = (kind: El['kind']) => used.reduce((n, e) => n + (e.kind === kind ? socketCount(e) : 0), 0);
  const wireOuts = used.filter((e) => e.kind === 'socket' && isWireOut(e)).length;
  const [sockets, motors, lights, fans] = [of('socket') - wireOuts, of('roller_motor'), of('light'), of('fan')];
  const what = [sockets && plural('socket', sockets), wireOuts && plural('wire-out', wireOuts), motors && plural('roller door', motors), lights ? plural('light', lights + fans) : fans && plural('fan', fans)].filter(Boolean).join(' + ');
  return { areas, short: names.length > 2 ? `${names[0]} + ${names.length - 1} more` : names.join(' + '), what };
}

/** One circuit for every cable that leaves the box, also through a riser. areasOf: the areas of a floor, if they are known already. */
export function circuitsOf(project: Project, floor: Floor, boxId: string, settings: WiringSettings, areasOf?: (f: Floor) => Area[]): Circuit[] {
  const circuits: Circuit[] = [];
  /** What the circuits named after their areas feed, and the floor to add. */
  const byArea = new Map<Circuit, { what: string; on: string }>();
  const reports = new Map<Floor, AreaReport>();
  const reportOf = (f: Floor) => {
    if (!reports.has(f)) reports.set(f, areaReport(f, areasOf?.(f)));
    return reports.get(f)!;
  };
  for (const wire of wiredDesign(project, floor, settings).wires) {
    if (wire.to !== boxId || wire.kind === 'switch') continue;
    const leg = wire.through?.leg;
    const home = leg ? project.floors.find((f) => f.id === leg.floor) : floor;
    const d = home?.design;
    const own = leg ? d?.wires.find((w) => w.id === leg.wire) : wire;
    const fed = d && own && byId(d, own.from);
    if (!home || !d || !own || !fed) continue;
    const on = connectedTo(d, fed.id).add(fed.id);
    const onFloor = leg ? ` (${home.name})` : '';
    const cables = d.wires.filter((w) => on.has(w.from) && (w.kind !== 'switch' || on.has(w.to)));
    const ownName = elementName(d, fed);
    const { areas, short, what } = servedAreas(d.elements.filter((e) => on.has(e.id)), reportOf(home));
    const circuit: Circuit = {
      id: fed.id,
      name: ownName + onFloor,
      short: ownName + onFloor,
      fed: ownName + onFloor,
      areas,
      type: cableType(d, own),
      cut: fed.kind === 'main_box' ? cableCut(d, own, settings) : Math.min(...cables.map((w) => cableCut(d, w, settings))),
      cable: cableCut(d, own, settings),
      floor: { id: home.id, idx: home.idx, name: home.name },
      box: fed.kind === 'local_box' ? { x: fed.x, y: fed.y } : undefined,
    };
    circuits.push(circuit);
    // Another main box serves too much to be named after it.
    if (fed.label || fed.kind === 'main_box' || !short || !what) continue;
    circuit.short = short;
    byArea.set(circuit, { what, on: onFloor });
  }
  circuits.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));
  // Circuits that would have the same name are numbered.
  const alike = new Map<string, Circuit[]>();
  for (const [c, { what, on }] of byArea) c.name = `${c.short} ${what}${on}`;
  for (const c of circuits) {
    if (!byArea.has(c)) continue;
    // One socket or several: on the device itself that looks the same.
    const { what, on } = byArea.get(c)!;
    const key = JSON.stringify([c.short, what.replace(/s\b/g, ''), on]);
    alike.set(key, [...(alike.get(key) ?? []), c]);
  }
  for (const list of alike.values()) {
    if (list.length < 2) continue;
    list.forEach((c, i) => {
      const { what, on } = byArea.get(c)!;
      c.name = `${c.short} ${what} ${i + 1}${on}`;
      c.short += ` ${i + 1}`;
    });
  }
  // The same on another floor: only then the narrow places need the floor as well.
  const shorts = circuits.map((c) => c.short + whatOf(c));
  circuits.forEach((c, i) => {
    if (byArea.has(c) && shorts.indexOf(shorts[i]) !== shorts.lastIndexOf(shorts[i])) c.short += byArea.get(c)!.on;
  });
  return circuits;
}
/**
 * The circuit that an element or cable on a floor belongs to: its id, 'main' for the supply cable, 'generator' for the cable from
 * a generator, or null.
 * A switch for lights on several circuits counts to the first of them.
 */
export function circuitWith(circuits: Circuit[], project: Project, floor: Floor, boxId: string, item: { type: string; id: string }): string | null {
  let home = floor;
  let id = item.id;
  if (item.type === 'wire') {
    // The part of a cable that comes out of a riser belongs to a cable on another floor.
    const wire = [floor, ...project.floors].flatMap((f) => f.design.wires.map((w) => ({ f, w }))).find(({ f, w }) => (f === floor ? w.id : `${w.id}:leg`) === item.id);
    if (!wire) return null;
    if (wire.w.from === boxId) return wire.w.kind === 'generator' ? 'generator' : 'main';
    home = wire.f;
    id = wire.w.from;
  } else if (item.type !== 'element') return null;
  return circuits.find((c) => c.floor.id === home.id && (c.id === id || connectedTo(home.design, c.id).has(id)))?.id ?? null;
}
export const supplyCut = (floor: Floor, boxId: string, settings: WiringSettings) => supplyWire(floor.design, boxId)?.cut ?? settings.cuts.entry;
/** Of the cable from a generator; undefined without one. */
export function generatorCut(floor: Floor, boxId: string, settings: WiringSettings): number | undefined {
  const wire = generatorWire(floor.design, boxId);
  return wire && (wire.cut ?? settings.cuts.generator);
}

/** The breaker in another main box that feeds this one; null for a box fed from a power entry or not at all. */
export function feedOf(project: Project, floor: Floor, box: El, settings: WiringSettings): { box: El; floor: Floor; rating: number } | null {
  const wire = supplyWire(floor.design, box.id);
  const riser = wire && byId(floor.design, wire.to);
  const src = riser?.kind === 'riser' ? sourceThrough(project, floor, box, riser.id) : null;
  if (src?.el.kind !== 'main_box') return null;
  return { box: src.el, floor: src.floor, rating: panelOf(src.el).circuits?.[box.id]?.rating ?? usualRating(supplyCut(floor, box.id, settings)) };
}

// ---- devices
export interface Device {
  /** isolator: a switch-disconnector, to turn off everything behind it by hand. block: a distribution block, for one conductor. transfer: the changeover switch between utility and generator. */
  kind: 'main' | 'block' | 'transfer' | 'isolator' | 'rcd' | 'breaker';
  /** Of a breaker: its circuit's id. Of the others: its id in the build. */
  id: string;
  /** Modules. */
  width: number;
  rating: number;
  /** Each kind is numbered from 1. */
  no: number;
  /** Given by the user, but not to breakers. */
  name?: string;
  /** Id of the distribution blocks (that of the one for phase), changeover switch, isolator or RCD that it is connected to; none for the main breaker, or the supply cable in a box without one. */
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
  /** Of a changeover switch: changes over by itself. */
  auto?: boolean;
  /** Of an RCD, changeover switch or distribution block, which does not limit the current itself: the most that can flow through it, in amperes. */
  load?: number;
  /** The rating is less than that. */
  tooLow?: boolean;
  /** Of a distribution block: its conductor, how many outputs it has, and how many are needed. */
  pole?: 'phase' | 'neutral';
  outputs?: number;
  needed?: number;
  /** Of the block for neutral: the id of the one for phase, which stands for both. */
  pair?: string;
}
const floorKey = (c: Circuit) => `${isPowerCircuit(c) ? 'sockets' : 'lighting'}@${c.floor.id}`;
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
/** The RCD group of every circuit that gets one when nothing is chosen by hand, in the order of the groups in the box: floor by floor. */
function autoGroups(circuits: Circuit[], by: RcdBy): Map<string, string> {
  const partner = new Map(by === 'boxes' ? boxPairs(circuits).map(([s, l]) => [l.id, s.id]) : []);
  const ownBox = (c: Circuit) => by === 'boxes' && !!c.box;
  const sorted = circuits.filter((c) => !isBoxCircuit(c)).sort((a, b) => a.floor.idx - b.floor.idx || Number(ownBox(b)) - Number(ownBox(a)));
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
      return [c.id, chosen === null || (chosen && (isExtra(chosen) || known.has(chosen))) ? chosen : (auto.get(c.id) ?? null)];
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
/** Where to connect what should only run on utility: the first isolator that is not behind the changeover switch, else the distribution blocks; null for the main breaker. */
export const utilityOf = (b: Pick<BoxBuild, 'isolators' | 'cross' | 'transfer'>): string | null => b.isolators.find((i) => !b.transfer || i.feeder !== b.transfer.id)?.id ?? b.cross?.id ?? null;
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
  const known = new Set([...rcds, ...own.isolators.map((i) => i.id), ...[own.cross, own.transfer].flatMap((x) => (x ? [x.id] : []))]);
  const first = utilityOf(own);
  const settled = (c: Circuit) => own.feeds[c.id] === null || known.has(own.feeds[c.id]!);
  const feeds = new Map(
    circuits.map((c) => {
      if (settled(c)) return [c.id, own.feeds[c.id]];
      if (isBoxCircuit(c)) return [c.id, own.cross?.id ?? first];
      // A new cable: with the others of its kind on its floor, if those have an RCD.
      const like = circuits.find((o) => !isBoxCircuit(o) && o.floor.id === c.floor.id && isPowerCircuit(o) === isPowerCircuit(c) && rcds.has(own.feeds[o.id]!));
      if (!like) fresh.add(c.id);
      return [c.id, like ? own.feeds[like.id] : first];
    }),
  );
  return { isolators: own.isolators, rcds: own.rcds, cross: own.cross, transfer: own.transfer, feeds, fresh };
}
/** The build of a box as it is now, with one change made to it, ready to be saved. */
export function editBuild(circuits: Circuit[], setup: PanelSetup, change: (b: BoxBuild) => void): BoxBuild {
  const { isolators, rcds, cross, transfer, feeds, fresh } = resolveBuild(circuits, setup);
  const build: BoxBuild = {
    isolators: isolators.map((i) => ({ ...i })),
    rcds: rcds.map((r) => ({ ...r })),
    ...(cross && { cross: { ...cross } }),
    ...(transfer && { transfer: { ...transfer } }),
    feeds: { ...setup.build?.feeds, ...Object.fromEntries([...feeds].filter(([id]) => !fresh.has(id))) },
  };
  change(build);
  return build;
}
export function addIsolator(b: BoxBuild) {
  const id = newId('isolator', b.isolators.map((i) => i.id));
  b.isolators.push({ id, ...(b.cross && { feeder: b.cross.id }) });
  return id;
}
/** Adds the changeover switch, with nothing behind it yet: what the generator powers is a choice. */
export function addTransfer(b: BoxBuild) {
  b.transfer ??= { id: 'transfer:1', ...(b.cross && { feeder: b.cross.id }) };
  return b.transfer.id;
}
/**
 * Adds the distribution blocks, and connects to them what was straight on the main breaker. Breakers for other main boxes come along
 * from behind an isolator: they are what the blocks are there for.
 */
export function addBlocks(b: BoxBuild, circuits: Circuit[]) {
  if (b.cross) return b.cross.id;
  const { id } = (b.cross = { id: 'cross:1' });
  // Isolators behind the changeover switch stay there.
  for (const i of b.isolators) i.feeder ??= id;
  if (b.transfer) b.transfer.feeder = id;
  for (const r of b.rcds) r.isolator ??= id;
  for (const [circuit, feed] of Object.entries(b.feeds)) b.feeds[circuit] = feed ?? id;
  for (const c of circuits) if (isBoxCircuit(c) && b.isolators.some((i) => i.id === b.feeds[c.id] && i.feeder === id)) b.feeds[c.id] = id;
  return id;
}
export function addRcd(b: BoxBuild, isolator: string | null = b.isolators[0]?.id ?? null) {
  const id = newId('extra', b.rcds.map((r) => r.id));
  b.rcds.push({ id, isolator });
  return id;
}
/** Connects a circuit to any other device, an RCD to any but another RCD, an isolator to the changeover switch or the blocks, or the switch to the blocks; null for the main breaker. */
export function connectTo(b: BoxBuild, id: string, to: string | null) {
  const rcd = b.rcds.find((r) => r.id === id);
  const isolator = b.isolators.find((i) => i.id === id);
  if (rcd) rcd.isolator = to;
  else if (isolator) isolator.feeder = to ?? undefined;
  else if (b.transfer?.id === id) b.transfer.feeder = to ?? undefined;
  else b.feeds[id] = to;
}
/** Removes an isolator, RCD, the changeover switch or the distribution blocks; what it fed is then fed by what fed it. */
export function removeGroup(b: BoxBuild, id: string) {
  const up = b.rcds.find((r) => r.id === id)?.isolator ?? [...b.isolators, ...(b.transfer ? [b.transfer] : [])].find((i) => i.id === id)?.feeder ?? null;
  if (b.cross?.id === id) delete b.cross;
  if (b.transfer?.id === id) delete b.transfer;
  b.isolators = b.isolators.filter((i) => i.id !== id);
  b.rcds = b.rcds.filter((r) => r.id !== id);
  for (const i of [...b.isolators, ...(b.transfer ? [b.transfer] : [])]) {
    if (i.feeder !== id) continue;
    if (up) i.feeder = up;
    else delete i.feeder;
  }
  for (const r of b.rcds) if (r.isolator === id) r.isolator = up;
  for (const [circuit, feed] of Object.entries(b.feeds)) if (feed === id) b.feeds[circuit] = up;
}
/**
 * Puts one circuit behind another isolator, or the changeover switch. If it has an RCD, it keeps being protected: that RCD moves along when it has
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
  const kinds = ['Main boxes', 'Sockets', 'Roller doors', 'Lights'].filter((k) => circuits.some((c) => whatOf(c) === k));
  const floors = new Set(circuits.map((c) => c.floor.id));
  const whole = kinds.length === 1 && ((base === 'sockets' && kinds[0] === 'Sockets') || (base === 'lighting' && kinds[0] === 'Lights'));
  if (circuits.length <= 2 && !whole) return circuits.map((c) => c.name).join(' + ');
  const what = kinds.map((k, i) => (i ? k.toLowerCase() : k)).join(' + ');
  return what + (floors.size === 1 && all.some((c) => !floors.has(c.floor.id)) ? ` (${circuits[0].floor.name})` : '');
}
export const deviceName = (d: Device): string => (d.kind === 'block' ? `${d.name ?? 'Distribution block'} ${d.pole === 'phase' ? 'L' : 'N'}` : ownName(d));
const ownName = (d: Device) => d.name ?? (d.kind === 'main' ? 'Main breaker' : d.kind === 'transfer' ? 'Changeover switch' : d.kind === 'isolator' ? `Isolator ${d.no}` : d.kind === 'rcd' ? `RCD ${d.no}` : d.circuit!.name);

/**
 * Everything in the box in its order: each device is followed by what it feeds, breakers first. With busbars, RCDs that
 * share a feed come right after each other, and what they feed after them.
 * feed: the rating of the breaker in another main box that feeds this one, if one does. Only then the main breaker can be left out.
 * generator: the size of the cable from a generator, if there is one.
 */
export function panelDevices(circuits: Circuit[], setup: PanelSetup, supply: number, feed?: number, generator?: number): Device[] {
  const own = !setup.noMain || feed === undefined;
  const mainRating = own ? setup.mainRating ?? usualRating(supply) : feed;
  const devices: Device[] = own ? [{ kind: 'main', id: 'main', width: 2, rating: mainRating, no: 1, tooHigh: mainRating > maxRating(supply) }] : [];
  const build = resolveBuild(circuits, setup);
  let no = 0;
  const ratingOf = (c: Circuit) => setup.circuits?.[c.id]?.rating ?? usualRating(c.cut);
  const addBreakers = (feeder: string | null, rcd?: string) => {
    for (const circuit of circuits) {
      if (build.feeds.get(circuit.id) !== feeder) continue;
      const rating = ratingOf(circuit);
      devices.push({ kind: 'breaker', id: circuit.id, width: 1, rating, no: ++no, circuit, feeder: feeder ?? undefined, group: rcd, fresh: build.fresh.has(circuit.id), tooHigh: rating > maxRating(circuit.cut) });
    }
  };
  const addFed = (feeder: string | null) => {
    addBreakers(feeder);
    const later: string[] = [];
    build.rcds.forEach(({ id, name, isolator, rating: chosen }, i) => {
      if (isolator !== feeder) return;
      const behind = circuits.filter((c) => build.feeds.get(c.id) === id);
      // Protected from both sides: by the breaker before it, and by those behind it together.
      const load = Math.min(mainRating, behind.reduce((sum, c) => sum + ratingOf(c), 0));
      const rating = chosen ?? sizeFor(RCD_RATINGS, load);
      devices.push({ kind: 'rcd', id, name, width: 2, rating, no: i + 1, feeder: feeder ?? undefined, label: rcdLabel(id, behind, circuits), load, tooLow: rating < load });
      if (setup.bus) later.push(id);
      else addBreakers(id, id);
    });
    for (const id of later) addBreakers(id, id);
  };
  addFed(null);
  const { cross, transfer } = build;
  if (cross) {
    const on = [...build.feeds.values(), ...build.rcds.map((r) => r.isolator), ...build.isolators.map((i) => i.feeder), transfer?.feeder];
    const needed = on.filter((id) => id === cross.id).length;
    const sizes = blockSizes(supply);
    const size = sizes.find((s) => s.rating === cross.rating) ?? sizes.find((s) => s.rating >= mainRating && s.outputs >= needed) ?? sizes[sizes.length - 1];
    const block = { kind: 'block', name: cross.name, ...size, needed, load: mainRating, tooLow: size.rating < mainRating } as const;
    devices.push({ ...block, id: cross.id, no: 1, pole: 'phase' }, { ...block, id: `${cross.id}:n`, no: 2, pole: 'neutral', pair: cross.id });
    addFed(cross.id);
  }
  /** Of an isolator or the changeover switch, which was possibly connected to something that is gone. */
  const fedFrom = (feeder: string | undefined, ids: (string | undefined)[]) => (feeder && ids.includes(feeder) ? feeder : undefined);
  if (transfer) {
    const on = (id: string | null | undefined): boolean =>
      !!id && (id === transfer.id || on(build.rcds.find((r) => r.id === id)?.isolator) || on(build.isolators.find((i) => i.id === id)?.feeder));
    const behind = circuits.filter((c) => on(build.feeds.get(c.id))).reduce((sum, c) => sum + ratingOf(c), 0);
    // On utility, the main breaker protects it as well; on the generator, a breaker there, which the cable limits.
    const load = Math.min(behind, Math.max(mainRating, generator ? maxRating(generator) : 0));
    const rating = transfer.rating ?? sizeFor(TRANSFER_RATINGS, load);
    const { id, name, auto } = transfer;
    devices.push({ kind: 'transfer', id, name, auto, width: auto ? TRANSFER_WIDTH.auto : TRANSFER_WIDTH.manual, rating, no: 1, feeder: fedFrom(transfer.feeder, [cross?.id]), load, tooLow: rating < load });
    addFed(id);
  }
  build.isolators.forEach(({ id, name, feeder }, i) => {
    devices.push({ kind: 'isolator', id, name, width: 2, rating: sizeFor(ISOLATOR_RATINGS, mainRating), no: i + 1, feeder: fedFrom(feeder, [cross?.id, transfer?.id]) });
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
export const placeKey = (d: Pick<Device, 'kind' | 'id'>) => (d.kind === 'main' ? 'main' : `${d.kind === 'block' ? 'cross' : d.kind}:${d.id}`);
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
/** A comb busbar along the inputs of neighbours: one wire to the first of them feeds all. */
export interface Busbar {
  row: number;
  /** First module, from 0. */
  at: number;
  /** Modules. */
  width: number;
  /** 2: phase and neutral, for RCDs. 1: only the phase, for breakers. */
  poles: 1 | 2;
  rating: number;
  devices: Device[];
}
/** The busbars of a box that has them: along RCDs or breakers with the same feed and no gap between them. On distribution blocks, everything has outputs of its own instead. */
export function busesOf(layout: Layout, setup: PanelSetup): Busbar[] {
  if (!setup.bus) return [];
  const all = [...layout.rows.flat().map((s) => s.device), ...layout.overflow];
  const cross = all.find((d) => d.kind === 'block' && !d.pair)?.id;
  const runs: { row: number; slots: Slot[] }[] = [];
  layout.rows.forEach((slots, row) => {
    let last: Slot | undefined;
    for (const s of slots) {
      const { kind, feeder, width } = s.device;
      if ((kind !== 'rcd' && kind !== 'breaker') || (cross && feeder === cross)) {
        last = undefined;
        continue;
      }
      if (last && last.device.kind === kind && last.device.feeder === feeder && last.at + width === s.at) runs[runs.length - 1].slots.push(s);
      else runs.push({ row, slots: [s] });
      last = s;
    }
  });
  return runs.filter((r) => r.slots.length > 1).map(({ row, slots }) => {
    const devices = slots.map((s) => s.device);
    const [{ kind, feeder }] = devices;
    const source = all.find((d) => (feeder ? d.kind !== 'breaker' && d.id === feeder : d.kind === 'main'));
    const load = Math.min(source?.load ?? source?.rating ?? Infinity, devices.reduce((sum, d) => sum + (d.load ?? d.rating), 0));
    return { row, at: slots[0].at, width: modulesOf(devices), poles: kind === 'rcd' ? 2 : 1, rating: sizeFor(BUS_RATINGS, load), devices };
  });
}
export const modulesOf = (devices: Device[]) => devices.reduce((n, d) => n + d.width, 0);
/** The smallest size of a range that holds everything; null when none does. */
export const smallestFit = (devices: Device[], range: string, cols?: number, places?: Places): BoardSize | null =>
  sizesOf(range, cols).find((size) => !layoutPanel(devices, size, places).overflow.length) ?? null;
