import type { Pt } from '../types';
import { deviceName, type Circuit, type Layout } from './panel';

/**
 * The wires inside a main box, worked out from what is behind which RCD and from where the devices sit; nothing of it is saved.
 * From top to bottom: the earth bar, the cables (first the supply, then one per circuit), the rows, the neutral bars. When the
 * cables would be wider than the rows, they are in turn above and below the earth bar. Above,
 * between and below the rows are channels, in which wires run sideways; from one channel to another they go around the rows, on the left or right. Wires of different
 * nets never lie on each other, they only cross.
 */
export type Conductor = 'phase' | 'neutral' | 'earth';
export interface BoxWire {
  conductor: Conductor;
  /** mm². */
  cut: number;
  points: Pt[];
  /** Ids of the circuits whose current it carries. */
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
export interface BoxWiring {
  width: number;
  height: number;
  /** Top left corners of the rows. */
  rows: Pt[];
  wires: BoxWire[];
  /** Where a wire branches. */
  joints: (Pt & { conductor: Conductor })[];
  neutral: Bar[];
  earth: Bar;
  /** The cables by their top left corners; the one without a circuit is the supply. */
  cables: (Pt & { circuit?: Circuit })[];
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
/** On screen, by cross-section in mm². */
export const wireWidth = (cut: number) => 0.6 + Math.sqrt(cut) * 0.38;
/** Between the terminals of a neutral bar. */
const PITCH = 12;
// Places within a module. All of them differ, and from those of the bars, so that wires from above and below never meet end to end.
const IN = MODULE / 2 - 5;
const OUT = MODULE / 2 + 5;
const CABLE_N = 13;
const CABLE_P = 25;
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
}
interface Net {
  conductor: Conductor;
  cut: number;
  from: Terminal;
  to: { at: Terminal; circuits: string[] }[];
}

/** Gives every net the first lane in which it touches no other, and says how far in the middle of that lane is. Returns the width of all lanes. */
function intoLanes(items: Net[], range: (n: Net) => [number, number], gap: number, set: (n: Net, middle: number) => void) {
  const laneOf = new Map<Net, number>();
  const widths: number[] = [];
  const lanes: [number, number][][] = [];
  for (const item of [...items].sort((a, b) => range(a)[0] - range(b)[0])) {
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

export function boxWiring(layout: Layout, cols: number, supplyCut: number): BoxWiring {
  const last = layout.rows.length;
  const slots = layout.rows.flatMap((slots, row) => slots.map((s) => ({ ...s, row }))).sort((a, b) => a.device.no - b.device.no);
  type Placed = (typeof slots)[number];
  const input = (s: Placed, pole = 0): Terminal => ({ channel: s.row, x: (s.at + pole) * MODULE + IN, above: false, past: PAD });
  const output = (s: Placed, pole = 0): Terminal => ({ channel: s.row + 1, x: (s.at + pole) * MODULE + OUT, above: true, past: PAD });
  const breakers = slots.filter((s) => s.device.kind === 'breaker');
  const main = slots.find((s) => s.device.kind === 'main');
  const feeders = [...(main ? [main] : []), ...slots.filter((s) => s.device.kind === 'isolator'), ...slots.filter((s) => s.device.kind === 'rcd')];
  const fedBy = (f: Placed) => slots.filter((s) => s !== main && s.device.feeder === (f === main ? undefined : f.device.id) && !(s.device.kind === 'isolator' && f !== main));
  const directBreakers = (f: Placed) => fedBy(f).filter((s) => s.device.kind === 'breaker');
  const idsOf = (list: Placed[]) => list.map((s) => s.device.id);
  const circuitsOf = (s: Placed): string[] => (s.device.kind === 'breaker' ? [s.device.id] : fedBy(s).flatMap(circuitsOf));

  // ---- cables: the supply, then the circuits in the order of their breakers
  const cables = [undefined, ...breakers];
  const split = cables.length * CABLE_PITCH > cols * MODULE;
  const cableNo = (s?: Placed) => (s ? breakers.indexOf(s) + 1 : 0);
  const isUpper = (s?: Placed) => split && cableNo(s) % 2 === 0;
  const cableX = (s?: Placed) => (split ? Math.floor(cableNo(s) / 2) * PAIR_PITCH + (isUpper(s) ? 0 : PAIR_SHIFT) : cableNo(s) * CABLE_PITCH);
  const upperY = 2;
  const earthY = split ? upperY + CABLE_HEIGHT + EARTH_GAP : LABEL_HEIGHT;
  const lowerY = earthY + BAR_HEIGHT + EARTH_GAP;
  const cableY = (s?: Placed) => (isUpper(s) ? upperY : lowerY);
  const cable = (s: Placed | undefined, x: number): Terminal => ({ channel: 0, x: cableX(s) + x, above: true, past: lowerY - cableY(s) });
  /** Down to the bar from above; from below, up beside the cable. */
  const earthAt = (s?: Placed) => cableX(s) + (isUpper(s) ? CABLE_E : (CABLE_WIDTH + CABLE_PITCH) / 2);
  const barWidth = split ? Math.max(...cables.map(earthAt)) + 6 : cables.length * CABLE_PITCH;

  // ---- neutral bars
  const barX = (n: number) => n * PITCH + 11;
  let next = 0;
  const bars = feeders
    .map((source) => ({ key: source.device.id, label: source === main ? 'N' : `N · ${short(deviceName(source.device))}`, source, list: directBreakers(source) }))
    .filter((b) => b.list.length)
    .map((b) => {
      const start = next;
      next += Math.max(b.list.length + 1, Math.ceil((b.label.length * 5.6) / PITCH)) + 1;
      return { ...b, terminals: [0, ...b.list.map((_, i) => i + 1)].map((i) => barX(start + i)) };
    });
  const onBar = (x: number): Terminal => ({ channel: last, x, above: false });
  const width = Math.max(cols * MODULE, barWidth + (split ? EARTH_LABEL : 0), next * PITCH);

  // ---- what is connected to what
  const nets: Net[] = [];
  const net = (conductor: Conductor, cut: number, from: Terminal, to: Net['to']) => to.length && nets.push({ conductor, cut, from, to });
  const all = idsOf(breakers);
  if (main) {
    net('phase', supplyCut, cable(undefined, CABLE_P), [{ at: input(main), circuits: all }]);
    net('neutral', supplyCut, cable(undefined, CABLE_N), [{ at: input(main, 1), circuits: all }]);
  }
  for (const f of feeders) {
    const bar = bars.find((b) => b.source === f);
    net('phase', supplyCut, output(f), fedBy(f).map((s) => ({ at: input(s), circuits: circuitsOf(s) })));
    net('neutral', supplyCut, output(f, 1), [
      ...fedBy(f).filter((s) => s.device.kind !== 'breaker').map((s) => ({ at: input(s, 1), circuits: circuitsOf(s) })),
      ...(bar ? [{ at: onBar(bar.terminals[0]), circuits: idsOf(bar.list) }] : []),
    ]);
  }
  for (const s of breakers) net('phase', s.device.circuit!.cable, output(s), [{ at: cable(s, CABLE_P), circuits: [s.device.id] }]);
  for (const b of bars) b.list.forEach((s, i) => net('neutral', s.device.circuit!.cable, onBar(b.terminals[i + 1]), [{ at: cable(s, CABLE_N), circuits: [s.device.id] }]));

  // ---- lanes: first those beside the rows, then those in the channels
  const ends = (n: Net) => [n.from, ...n.to.map((t) => t.at)];
  const channels = (n: Net) => [...new Set(ends(n).map((t) => t.channel))].sort((a, b) => a - b);
  const side = new Map<Net, number>();
  const around = nets.filter((n) => channels(n).length > 1);
  const isLeft = (n: Net) => ends(n).reduce((sum, t) => sum + t.x, 0) / ends(n).length < width / 2;
  const span = (n: Net): [number, number] => [channels(n)[0], channels(n)[channels(n).length - 1]];
  const left = intoLanes(around.filter(isLeft), span, 0, (n, m) => side.set(n, -PAD - EDGE - m));
  const right = intoLanes(around.filter((n) => !isLeft(n)), span, 0, (n, m) => side.set(n, width + PAD + EDGE + m));
  const lane = new Map<string, number>();
  const laneKey = (n: Net, c: number) => `${nets.indexOf(n)}/${c}`;
  const xsIn = (n: Net, c: number) => [...ends(n).filter((t) => t.channel === c).map((t) => t.x), ...(side.has(n) ? [side.get(n)!] : [])];
  // The first channel also has the earth wires, right below the cables.
  const above = (c: number) => (c ? EDGE : 8);
  const heights = Array.from({ length: last + 1 }, (_, c) => {
    const here = nets.filter((n) => channels(n).includes(c) && new Set(xsIn(n, c)).size > 1);
    const lanes = intoLanes(here, (n) => [Math.min(...xsIn(n, c)), Math.max(...xsIn(n, c))], 4, (n, m) => lane.set(laneKey(n, c), m));
    return Math.max(10, Math.ceil(above(c) + lanes + EDGE - GAP));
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
  const laneY = (n: Net, c: number) => tops[c] + above(c) + lane.get(laneKey(n, c))!;

  const wires: BoxWire[] = [];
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
      wires.push({ conductor: n.conductor, cut: n.cut, circuits, points: [...points, b] });
    }
    if (n.to.length < 2) continue;
    const used = channels(n);
    for (const c of used) {
      const xs = xsIn(n, c);
      const [lo, hi] = [Math.min(...xs), Math.max(...xs)];
      for (const x of xs) if (x > lo && x < hi) joints.push({ conductor: n.conductor, x: x0 + x, y: laneY(n, c) });
      if (side.has(n) && c > used[0] && c < used[used.length - 1]) joints.push({ conductor: n.conductor, x: sx, y: laneY(n, c) });
    }
  }
  const earthX = (s?: Placed) => x0 + earthAt(s);
  for (const s of cables) {
    // Out of the cable next to the other two, then down to the earth bar or up beside the cable: only this one goes there.
    const [x, core, below] = [earthX(s), x0 + cableX(s) + CABLE_E, cableY(s) + CABLE_HEIGHT];
    wires.push({ conductor: 'earth', cut: s?.device.circuit!.cable ?? supplyCut, circuits: s ? [s.device.id] : all, points: isUpper(s) ? [{ x, y: below }, { x, y: earthY }] : [{ x: core, y: below }, { x: core, y: below + 4 }, { x, y: below + 4 }, { x, y: earthY + BAR_HEIGHT }] });
  }
  return {
    width: x0 + width + PAD + (right && Math.ceil(right) + EDGE),
    height: y + BAR_HEIGHT + LABEL_HEIGHT,
    rows: layout.rows.map((_, r) => ({ x: x0 - PAD, y: tops[r] + heights[r] })),
    wires,
    joints,
    neutral: bars.map((b) => ({ key: b.key, label: b.label, text: { x: x0 + b.terminals[0] - 6, y: y + BAR_HEIGHT + 12 }, x: x0 + b.terminals[0] - 6, y, width: b.list.length * PITCH + 12, terminals: b.terminals.map((x) => x0 + x), circuits: idsOf(b.list) })),
    earth: { key: 'earth', label: 'Earth', text: split ? { x: x0 + barWidth + 5, y: earthY + 10 } : { x: x0, y: earthY - 5 }, x: x0, y: earthY, width: barWidth, terminals: cables.map(earthX), circuits: all },
    cables: cables.map((s) => ({ circuit: s?.device.circuit, x: x0 + cableX(s), y: cableY(s) })),
  };
}
