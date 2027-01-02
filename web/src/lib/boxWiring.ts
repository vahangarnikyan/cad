import type { Pt } from '../types';
import { deviceName, type Busbar, type Circuit, type Layout } from './panel';

/**
 * The wires inside a main box, worked out from what is behind which RCD and from where the devices sit; nothing of it is saved.
 * From top to bottom: the earth bar, the cables (first the supply, and the one from a generator if there is one, then one per circuit), the rows, the neutral bars. When the
 * cables would be wider than the rows, they are in turn above and below the earth bar. Above,
 * between and below the rows are channels, in which wires run sideways; from one channel to another they go around the rows, phases on the left and neutrals on the right.
 * Only between devices in the same row they take the short way, straight up behind the devices. Wires of different
 * nets never lie on each other, they only cross.
 */
export type Conductor = 'phase' | 'neutral' | 'earth';
export interface BoxWire {
  conductor: Conductor;
  /** mm². */
  cut: number;
  points: Pt[];
  /** The same without the pieces behind devices. */
  visible: Pt[][];
  /** Ids of the circuits whose current it carries. */
  circuits: string[];
}
/** Where a wire passes behind a device, from top to bottom. */
export interface Pass {
  conductor: Conductor;
  cut: number;
  x: number;
  y1: number;
  y2: number;
  circuits: string[];
}
export interface Bar {
  key: string;
  label: string;
  /** Where the label starts, on its baseline. */
  text: Pt;
  x: number;
  y: number;
  width: number;
  /** Where wires are screwed on. */
  terminals: number[];
  circuits: string[];
}
/** One conductor of a busbar. */
export interface BusLine {
  conductor: Conductor;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Where it reaches down to the devices, and how far. */
  teeth: number[];
  bottom: number;
  circuits: string[];
}
export interface BoxWiring {
  width: number;
  height: number;
  /** Top left corners of the rows. */
  rows: Pt[];
  wires: BoxWire[];
  passes: Pass[];
  /** Where a wire branches. */
  joints: (Pt & { conductor: Conductor })[];
  neutral: Bar[];
  buses: BusLine[];
  earth: Bar;
  /** The cables by their top left corners; those without a circuit are the supply and the one from a generator. */
  cables: (Pt & { circuit?: Circuit; generator?: boolean })[];
}

/** Sizes on screen, in pixels. */
export const MODULE = 48;
/** From a row's edge to its devices. */
export const PAD = 9;
export const DEVICE_HEIGHT = 92;
export const BAR_HEIGHT = 12;
export const CABLE_HEIGHT = 54;
export const CABLE_WIDTH = 50;
const ROW_HEIGHT = DEVICE_HEIGHT + 2 * PAD;
const LABEL_HEIGHT = 16;
/** Between the earth bar and the cables. */
const EARTH_GAP = 14;
/** Free space between two wires that run side by side, and between wires and rows. */
const GAP = 2;
const EDGE = 4;
/** Between a wire that goes through a row and the ends of others. */
const CLEAR = 3;
/** On screen, by cross-section in mm². */
export const wireWidth = (cut: number) => 0.6 + Math.sqrt(cut) * 0.38;
/** Between the terminals of a neutral bar. */
const PITCH = 12;
// Places within a module. All of them differ, and from those of the bars, so that wires from above and below never meet end to end.
const IN = MODULE / 2 - 5;
const OUT = MODULE / 2 + 5;
/** Outputs of a distribution block. */
const BLOCK_OUT = 14;
const BLOCK_PITCH = 12;
// In a cable, phase is left of neutral: as on the devices, and as they go around the rows. So the two do not cross.
const CABLE_P = 13;
const CABLE_N = 25;
const CABLE_E = 37;
/** From one cable to the next; the earth wire goes up between them. */
const CABLE_PITCH = 60;
/** With cables on both sides of the earth bar: from one above it to the next, and to the one below in between. Phase and neutral of the upper ones go down between the lower ones. */
const PAIR_PITCH = 84;
const PAIR_SHIFT = 36;
/** The width that the label takes beside the earth bar. */
const EARTH_LABEL = 34;

const short = (name: string) => (name.length > 12 ? `${name.slice(0, 11)}…` : name);

/** Channel 0 is above the first row, channel n below row n. */
interface Terminal {
  channel: number;
  x: number;
  /** On the upper edge of the channel, from where the wire goes down. */
  above: boolean;
  /** Distance to go past the edge of the channel, into a row. */
  past?: number;
  /** The row of the device it belongs to, if it is on one. */
  row?: number;
}
interface Net {
  conductor: Conductor;
  cut: number;
  from: Terminal;
  to: { at: Terminal; circuits: string[] }[];
}

/** Gives every net the first lane in which it touches no other, and says how far in the middle of that lane is. Returns the width of all lanes. Nets come in the order of their start, or the shortest first. */
function intoLanes(items: Net[], range: (n: Net) => [number, number], gap: number, set: (n: Net, middle: number) => void, shortFirst = false) {
  const rank = (n: Net) => (shortFirst ? range(n)[1] - range(n)[0] : range(n)[0]);
  const laneOf = new Map<Net, number>();
  const widths: number[] = [];
  const lanes: [number, number][][] = [];
  for (const item of [...items].sort((a, b) => rank(a) - rank(b))) {
    const [lo, hi] = range(item);
    let i = lanes.findIndex((l) => l.every(([a, b]) => hi + gap < a || b + gap < lo));
    if (i < 0) i = lanes.push([]) - 1;
    lanes[i].push([lo, hi]);
    laneOf.set(item, i);
    widths[i] = Math.max(widths[i] ?? 0, wireWidth(item.cut));
  }
  const start = widths.map((_, i) => widths.slice(0, i).reduce((sum, w) => sum + w + GAP, 0));
  for (const [n, i] of laneOf) set(n, start[i] + widths[i] / 2);
  return widths.reduce((sum, w) => sum + w + GAP, 0);
}

/** Without points that change nothing: twice the same, or in the middle of a straight piece. */
const simplified = (points: Pt[]) =>
  points
    .filter((p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y)
    .filter((p, i, all) => !i || i === all.length - 1 || !((all[i - 1].x === p.x && p.x === all[i + 1].x) || (all[i - 1].y === p.y && p.y === all[i + 1].y)));

/** generatorCut: of the cable from a generator, if there is one. */
export function boxWiring(layout: Layout, cols: number, supplyCut: number, buses: Busbar[] = [], generatorCut?: number): BoxWiring {
  const last = layout.rows.length;
  const slots = layout.rows.flatMap((slots, row) => slots.map((s) => ({ ...s, row }))).sort((a, b) => a.device.no - b.device.no);
  type Placed = (typeof slots)[number];
  const input = (s: Placed, pole = 0): Terminal => ({ channel: s.row, x: (s.at + pole) * MODULE + IN, above: false, past: PAD, row: s.row });
  const output = (s: Placed, pole = 0): Terminal => ({ channel: s.row + 1, x: (s.at + pole) * MODULE + OUT, above: true, past: PAD, row: s.row });
  /** The neutral pole at the top of a device. */
  const neutralIn = (s: Placed) => input(s, s.device.kind === 'block' ? 0 : 1);
  const breakers = slots.filter((s) => s.device.kind === 'breaker');
  const main = slots.find((s) => s.device.kind === 'main');
  /** Without a main breaker, the supply cable itself feeds the first devices: undefined stands for it. One that only does not fit is still missing. */
  const bare = !main && !layout.overflow.some((d) => d.kind === 'main');
  const transfer = slots.find((s) => s.device.kind === 'transfer');
  const feeders: (Placed | undefined)[] = [...(main || bare ? [main] : []), ...(transfer ? [transfer] : []), ...slots.filter((s) => s.device.kind === 'isolator'), ...slots.filter((s) => s.device.kind === 'rcd')];
  const fedBy = (f?: Placed) => slots.filter((s) => s !== main && s.device.feeder === (f === main ? undefined : (f?.device.pair ?? f?.device.id)));
  const directBreakers = (f?: Placed) => fedBy(f).filter((s) => s.device.kind === 'breaker');
  const idsOf = (list: Placed[]) => list.map((s) => s.device.id);
  const circuitsOf = (s: Placed): string[] => (s.device.kind === 'breaker' ? [s.device.id] : fedBy(s).flatMap(circuitsOf));

  /** Where the wires from a device go: to each one that it feeds, but of those on a busbar only to the first. */
  const endsOf = (f?: Placed) =>
    fedBy(f).flatMap((s) => {
      const bus = buses.find((b) => b.devices.includes(s.device));
      if (!bus) return [{ s, circuits: circuitsOf(s) }];
      return bus.devices[0] === s.device ? [{ s, circuits: slots.filter((x) => bus.devices.includes(x.device)).flatMap(circuitsOf) }] : [];
    });

  // ---- cables: the supply, the generator, then the circuits in the order of their breakers
  /** The breaker of a cable; none for the supply. */
  type Cable = Placed | 'generator' | undefined;
  const cables: Cable[] = [undefined, ...(generatorCut ? ['generator' as const] : []), ...breakers];
  const split = cables.length * CABLE_PITCH > cols * MODULE;
  const cableNo = (s: Cable) => cables.indexOf(s);
  const isUpper = (s: Cable) => split && cableNo(s) % 2 === 0;
  const cableX = (s: Cable) => (split ? Math.floor(cableNo(s) / 2) * PAIR_PITCH + (isUpper(s) ? 0 : PAIR_SHIFT) : cableNo(s) * CABLE_PITCH);
  const upperY = 2;
  const earthY = split ? upperY + CABLE_HEIGHT + EARTH_GAP : LABEL_HEIGHT;
  const lowerY = earthY + BAR_HEIGHT + EARTH_GAP;
  const cableY = (s: Cable) => (isUpper(s) ? upperY : lowerY);
  const cable = (s: Cable, x: number): Terminal => ({ channel: 0, x: cableX(s) + x, above: true, past: lowerY - cableY(s) });
  /** Down to the bar from above; from below, up beside the cable. */
  const earthAt = (s: Cable) => cableX(s) + (isUpper(s) ? CABLE_E : (CABLE_WIDTH + CABLE_PITCH) / 2);
  const barWidth = split ? Math.max(...cables.map(earthAt)) + 6 : cables.length * CABLE_PITCH;

  // ---- neutral bars
  const barX = (n: number) => n * PITCH + 11;
  let next = 0;
  const placedBars = feeders
    .map((source) => ({ key: source?.device.id ?? 'main', label: !source || source === main ? 'N' : `N · ${short(deviceName(source.device))}`, source, list: directBreakers(source) }))
    .filter((b) => b.list.length)
    .map((b) => {
      const start = next;
      next += Math.max(b.list.length + 1, Math.ceil((b.label.length * 5.6) / PITCH)) + 1;
      return { ...b, terminals: [0, ...b.list.map((_, i) => i + 1)].map((i) => barX(start + i)) };
    });
  const onBar = (x: number): Terminal => ({ channel: last, x, above: false });
  const width = Math.max(cols * MODULE, barWidth + (split ? EARTH_LABEL : 0), next * PITCH);
  // At the right end, where the neutrals come down. In whole steps, which keeps their terminals clear of those of the devices.
  const shift = Math.floor((width - (next - 1) * PITCH - 5) / PITCH) * PITCH;
  const bars = placedBars.map((b) => ({ ...b, terminals: b.terminals.map((x) => x + shift) }));

  // ---- what is connected to what
  const nets: Net[] = [];
  const net = (conductor: Conductor, cut: number, from: Terminal, to: Net['to']) => to.length && nets.push({ conductor, cut, from, to });
  const all = idsOf(breakers);
  if (main) {
    net('phase', supplyCut, cable(undefined, CABLE_P), [{ at: input(main), circuits: all }]);
    net('neutral', supplyCut, cable(undefined, CABLE_N), [{ at: input(main, 1), circuits: all }]);
  }
  const backedUp = transfer ? circuitsOf(transfer) : [];
  // Utility on the first two poles of the changeover switch, the generator on the others. Without a switch, its cable ends here: it must never meet utility.
  if (transfer && generatorCut) {
    net('phase', generatorCut, cable('generator', CABLE_P), [{ at: input(transfer, 2), circuits: backedUp }]);
    net('neutral', generatorCut, cable('generator', CABLE_N), [{ at: input(transfer, 3), circuits: backedUp }]);
  }
  for (const b of slots.filter((s) => s.device.kind === 'block')) {
    // Every device on the blocks has a wire of its own from each, as far as there are outputs.
    fedBy(b).slice(0, b.device.outputs).forEach((s, i) => {
      const out: Terminal = { channel: b.row + 1, x: b.at * MODULE + BLOCK_OUT + i * BLOCK_PITCH, above: true, past: PAD, row: b.row };
      if (b.device.pole === 'phase') net('phase', supplyCut, out, [{ at: input(s), circuits: circuitsOf(s) }]);
      else if (s.device.kind === 'breaker') net('neutral', s.device.circuit!.cable, out, [{ at: cable(s, CABLE_N), circuits: [s.device.id] }]);
      else net('neutral', supplyCut, out, [{ at: neutralIn(s), circuits: circuitsOf(s) }]);
    });
  }
  for (const f of feeders) {
    const bar = bars.find((b) => b.source === f);
    net('phase', supplyCut, f ? output(f) : cable(undefined, CABLE_P), endsOf(f).filter(({ s }) => s.device.pole !== 'neutral').map(({ s, circuits }) => ({ at: input(s), circuits })));
    net('neutral', supplyCut, f ? output(f, 1) : cable(undefined, CABLE_N), [
      ...endsOf(f).filter(({ s }) => s.device.kind !== 'breaker' && s.device.pole !== 'phase').map(({ s, circuits }) => ({ at: neutralIn(s), circuits })),
      ...(bar ? [{ at: onBar(bar.terminals[0]), circuits: idsOf(bar.list) }] : []),
    ]);
  }
  for (const s of breakers) net('phase', s.device.circuit!.cable, output(s), [{ at: cable(s, CABLE_P), circuits: [s.device.id] }]);
  for (const b of bars) b.list.forEach((s, i) => net('neutral', s.device.circuit!.cable, onBar(b.terminals[i + 1]), [{ at: cable(s, CABLE_N), circuits: [s.device.id] }]));

  // ---- ways from one channel to another: straight up within a row, else in lanes beside the rows. Then the lanes in the channels
  const ends = (n: Net) => [n.from, ...n.to.map((t) => t.at)];
  const channels = (n: Net) => [...new Set(ends(n).map((t) => t.channel))].sort((a, b) => a - b);
  const side = new Map<Net, number>();
  const around = nets.filter((n) => channels(n).length > 1);
  /** Phases go around on the left, neutrals on the right. */
  const isLeft = (n: Net) => n.conductor === 'phase';
  const span = (n: Net): [number, number] => [channels(n)[0], channels(n)[channels(n).length - 1]];
  /** What a passage has to stay clear of: the ends of wires and busbars, and other passages, from one channel to another. */
  const taken: { x: number; lo: number; hi: number; free: number; net?: Net }[] = [
    ...nets.flatMap((n) => ends(n).map((t) => ({ x: t.x, lo: t.channel, hi: t.channel, free: CLEAR, net: n }))),
    ...slots.filter((s) => buses.some((b) => b.devices.includes(s.device))).flatMap((s) => Array.from({ length: s.device.width }, (_, pole) => ({ x: input(s, pole).x, lo: s.row, hi: s.row, free: CLEAR }))),
  ];
  /** How far from the edge of a device x is, which is where its text is. */
  const inText = layout.rows.map((row) => {
    const far = new Array<number>(width + 1).fill(0);
    for (const s of row) for (let x = s.at * MODULE; x <= (s.at + s.device.width) * MODULE; x++) far[x] = Math.min(x - s.at * MODULE, (s.at + s.device.width) * MODULE - x);
    return far;
  });
  /** What a passage costs at every x: how far the net then runs sideways, and a little for going behind the text of devices. */
  const costs = (n: Net) => {
    const [lo, hi] = span(n);
    const cost = new Array<number>(width + 1).fill(0);
    for (let r = lo; r < hi; r++) for (let x = 0; x <= width; x++) cost[x] = Math.max(cost[x], inText[r][x] * 0.1);
    for (const c of channels(n)) {
      const xs = ends(n).filter((t) => t.channel === c).map((t) => t.x);
      const [from, to] = [Math.min(...xs), Math.max(...xs)];
      for (let x = 0; x <= width; x++) cost[x] += Math.max(to, x) - Math.min(from, x);
    }
    return cost;
  };
  /** From a device to others in its own row, and at most some in the next one. */
  const inRow = (n: Net) => span(n)[1] - span(n)[0] === 1 && ends(n).every((t) => t.row !== undefined) && n.to.some((t) => t.at.row === n.from.row);
  /** Those that found their way within the row. */
  const hops = new Set<Net>();
  const ways = around.filter(inRow).map((n) => ({ n, cost: costs(n) })).map((w) => ({ ...w, least: Math.min(...w.cost) }));
  for (const { n, cost } of ways.sort((a, b) => a.least - b.least)) {
    const [lo, hi] = span(n);
    const half = wireWidth(n.cut) / 2;
    for (const t of taken) {
      if (t.lo > hi || t.hi < lo) continue;
      // On an end of its own it goes on straight; right beside one it would only make a small step.
      const free = Math.max(CLEAR, t.free + half);
      for (let x = Math.max(0, Math.floor(t.x - free) + 1); x < t.x + free && x <= width; x++) if (t.net !== n || t.x !== x) cost[x] = Infinity;
    }
    const least = Math.min(...cost);
    if (least === Infinity) continue;
    const x = cost.indexOf(least);
    side.set(n, x);
    hops.add(n);
    taken.push({ x, lo, hi, free: half + GAP });
  }
  const rest = around.filter((n) => !side.has(n));
  const left = intoLanes(rest.filter(isLeft), span, 0, (n, m) => side.set(n, -PAD - EDGE - m));
  const right = intoLanes(rest.filter((n) => !isLeft(n)), span, 0, (n, m) => side.set(n, width + PAD + EDGE + m));
  const lane = new Map<string, number>();
  const laneKey = (n: Net, c: number) => `${nets.indexOf(n)}/${c}`;
  const xsIn = (n: Net, c: number) => [...ends(n).filter((t) => t.channel === c).map((t) => t.x), ...(side.has(n) ? [side.get(n)!] : [])];
  // The first channel also has the earth wires, right below the cables.
  const above = (c: number) => (c ? EDGE : 8);
  const heights = Array.from({ length: last + 1 }, (_, c) => {
    const here = nets.filter((n) => channels(n).includes(c) && new Set(xsIn(n, c)).size > 1);
    const reach = (n: Net): [number, number] => [Math.min(...xsIn(n, c)), Math.max(...xsIn(n, c))];
    // Wires within a row stay close to its devices: right below the row before this channel, and right above the one after it.
    const [below, over] = [here.filter((n) => hops.has(n) && n.from.row === c - 1), here.filter((n) => hops.has(n) && n.from.row === c)];
    const first = intoLanes(below, reach, 4, (n, m) => lane.set(laneKey(n, c), m), true);
    const lanes = first + intoLanes(here.filter((n) => !below.includes(n) && !over.includes(n)), reach, 4, (n, m) => lane.set(laneKey(n, c), first + m));
    const near = new Map<Net, number>();
    const all = lanes + intoLanes(over, reach, 4, (n, m) => near.set(n, m), true);
    for (const [n, m] of near) lane.set(laneKey(n, c), all - GAP - m);
    return Math.max(10, Math.ceil(above(c) + all + EDGE - GAP));
  });

  // ---- places
  const x0 = PAD + (left && Math.ceil(left) + EDGE);
  const tops: number[] = [];
  let y = lowerY + CABLE_HEIGHT;
  for (let c = 0; c < heights.length; c++) {
    tops.push(y);
    y += heights[c] + (c < last ? ROW_HEIGHT : 0);
  }
  const at = (t: Terminal): Pt => ({ x: x0 + t.x, y: t.above ? tops[t.channel] - (t.past ?? 0) : tops[t.channel] + heights[t.channel] + (t.past ?? 0) });
  const laneY = (n: Net, c: number) => tops[c] + above(c) + (lane.get(laneKey(n, c)) ?? 0); // without a lane it only goes straight through

  const wires: BoxWire[] = [];
  const passes: Pass[] = [];
  /** Cuts a wire where it goes behind devices. */
  const addWire = (wire: Omit<BoxWire, 'visible'>) => {
    const visible: Pt[][] = [[wire.points[0]]];
    wire.points.slice(1).forEach((b, i) => {
      const a = wire.points[i];
      if (a.x === b.x) {
        const down = b.y > a.y;
        const [y1, y2] = down ? [a.y, b.y] : [b.y, a.y];
        // Also on the edge of a device: between two of them there is no gap to see it in.
        const behind = slots
          .map((s) => ({ s, y: tops[s.row] + heights[s.row] + PAD }))
          .filter(({ s, y }) => a.x >= x0 + s.at * MODULE && a.x <= x0 + (s.at + s.device.width) * MODULE && y1 <= y && y2 >= y + DEVICE_HEIGHT)
          .filter(({ y }, i, all) => all.findIndex((o) => o.y === y) === i)
          .sort((p, q) => (down ? p.y - q.y : q.y - p.y));
        for (const { y } of behind) {
          visible[visible.length - 1].push({ x: a.x, y: down ? y : y + DEVICE_HEIGHT });
          visible.push([{ x: a.x, y: down ? y + DEVICE_HEIGHT : y }]);
          // The branches of a wire share their way through.
          const same = passes.find((p) => p.x === a.x && p.y1 === y);
          if (same) same.circuits = [...new Set([...same.circuits, ...wire.circuits])];
          else passes.push({ conductor: wire.conductor, cut: wire.cut, x: a.x, y1: y, y2: y + DEVICE_HEIGHT, circuits: wire.circuits });
        }
      }
      visible[visible.length - 1].push(b);
    });
    wires.push({ ...wire, visible });
  };
  const joints: BoxWiring['joints'] = [];
  for (const n of nets) {
    const [a, sx] = [at(n.from), x0 + (side.get(n) ?? 0)];
    for (const { at: t, circuits } of n.to) {
      const b = at(t);
      const points = [a];
      if (t.channel !== n.from.channel) {
        const [ya, yb] = [laneY(n, n.from.channel), laneY(n, t.channel)];
        points.push({ x: a.x, y: ya }, { x: sx, y: ya }, { x: sx, y: yb }, { x: b.x, y: yb });
      } else if (a.x !== b.x) {
        const ya = laneY(n, t.channel);
        points.push({ x: a.x, y: ya }, { x: b.x, y: ya });
      }
      addWire({ conductor: n.conductor, cut: n.cut, circuits, points: simplified([...points, b]) });
    }
    if (n.to.length < 2) continue;
    const used = channels(n);
    for (const c of used) {
      const xs = xsIn(n, c);
      const [lo, hi] = [Math.min(...xs), Math.max(...xs)];
      for (const x of xs) if (x > lo && x < hi) joints.push({ conductor: n.conductor, x: x0 + x, y: laneY(n, c) });
      if (side.has(n) && c > used[0] && c < used[used.length - 1] && !(side.get(n)! > lo && side.get(n)! < hi)) joints.push({ conductor: n.conductor, x: sx, y: laneY(n, c) });
    }
  }
  // Between the edge of the row and the devices, the neutral above the phase.
  const busLines = buses.flatMap((b) =>
    (b.poles === 2 ? (['neutral', 'phase'] as const) : (['phase'] as const)).map((conductor): BusLine => {
      const on = slots.filter((s) => b.devices.includes(s.device)).sort((p, q) => p.at - q.at);
      const top = tops[b.row] + heights[b.row];
      const teeth = on.map((s) => x0 + input(s, conductor === 'neutral' ? 1 : 0).x);
      return { conductor, x: teeth[0] - 3, y: top + (b.poles === 1 ? 1 : conductor === 'neutral' ? 0 : 4), height: b.poles === 1 ? 5 : 3, width: teeth[teeth.length - 1] - teeth[0] + 6, teeth, bottom: top + PAD, circuits: on.flatMap(circuitsOf) };
    }),
  );
  const earthX = (s: Cable) => x0 + earthAt(s);
  for (const s of cables) {
    // Out of the cable next to the other two, then down to the earth bar or up beside the cable: only this one goes there.
    const [x, core, below] = [earthX(s), x0 + cableX(s) + CABLE_E, cableY(s) + CABLE_HEIGHT];
    const [cut, circuits] = s === 'generator' ? [generatorCut!, backedUp] : s ? [s.device.circuit!.cable, [s.device.id]] : [supplyCut, all];
    addWire({ conductor: 'earth', cut, circuits, points: isUpper(s) ? [{ x, y: below }, { x, y: earthY }] : [{ x: core, y: below }, { x: core, y: below + 4 }, { x, y: below + 4 }, { x, y: earthY + BAR_HEIGHT }] });
  }
  return {
    width: x0 + width + PAD + (right && Math.ceil(right) + EDGE),
    height: y + BAR_HEIGHT + LABEL_HEIGHT,
    rows: layout.rows.map((_, r) => ({ x: x0 - PAD, y: tops[r] + heights[r] })),
    wires,
    passes,
    joints,
    buses: busLines,
    neutral: bars.map((b) => ({ key: b.key, label: b.label, text: { x: x0 + b.terminals[0] - 6, y: y + BAR_HEIGHT + 12 }, x: x0 + b.terminals[0] - 6, y, width: b.list.length * PITCH + 12, terminals: b.terminals.map((x) => x0 + x), circuits: idsOf(b.list) })),
    earth: { key: 'earth', label: 'Earth', text: split ? { x: x0 + barWidth + 5, y: earthY + 10 } : { x: x0, y: earthY - 5 }, x: x0, y: earthY, width: barWidth, terminals: cables.map(earthX), circuits: all },
    cables: cables.map((s) => ({ ...(s === 'generator' ? { generator: true } : { circuit: s?.device.circuit }), x: x0 + cableX(s), y: cableY(s) })),
  };
}
