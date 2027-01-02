import type { FurnitureValues, Pt, Unit } from '../../../types';
import { AUTO, countOf, numberIn, type CountField, type Field } from './model';
import { box, ellipse, glass, holed, post, rod, type Box, type Hole, type Part } from './pieces';
import type { Across, Row, UnitKind } from './runs';
import { shade, split } from './upholstery';

/** What the sections of a kitchen look like. x goes along its side, y from the wall to the front, and z up from the floor. */
export interface Space {
  x: Across;
  /** Its own height; those on the ground stand on a plinth below that. */
  z: Across;
  /** How deep the cupboard is, without its fronts. */
  d: number;
  /** As far as the worktop goes, with the handles behind its edge. */
  deep: number;
  /** The top of the worktop. */
  deck: number;
  front: string;
  body: string;
  appliance: string;
  handles: boolean;
}
export interface Made extends UnitKind {
  /** v: what is set for it, along with its width. */
  parts: (s: Space, v: FurnitureValues) => Part[];
  /** What is cut out of the worktop for it. */
  cut?: (s: Space, v: FurnitureValues) => Hole | undefined;
  /** The middle of what one cooks on, where a hood goes above it. */
  heat?: (s: Space) => Pt;
  /** No worktop goes over it. */
  bare?: boolean;
  /** With a front that goes on up to the ceiling when the kitchen is closed there. */
  closes?: boolean | ((v: FurnitureValues) => boolean);
}

export const PLINTH = 0.1;
/** How thick fronts are, and boards. */
export const FACE = 0.02;
const WOOD = 0.018;
const GAP = 0.002;
const [BLACK, DARK, STEEL, PANE] = ['#17191a', '#2b2d2e', '#b4babd', '#3a4347'];

/** A box, or nothing when there is no room for it. */
export const solid = (at: Box, color: string, plan?: Part['plan']): Part[] => (at[1] - at[0] > 1e-4 && at[3] - at[2] > 1e-4 && at[5] - at[4] > 1e-4 ? [box(at, color, plan)] : []);
const pane = (at: Box): Part[] => (at[1] - at[0] > 1e-4 && at[5] - at[4] > 1e-4 ? [glass(at)] : []);
/** Round as seen from in front. */
function disc(x: number, y1: number, y2: number, z: number, r: number, color: string): Part[] {
  if (r < 0.01) return [];
  const steps = 16;
  return [{
    color,
    rings: Array.from({ length: steps + 1 }, (_, i) => {
      const a = (Math.PI * (0.02 + (0.96 * i) / steps));
      const wide = Math.sin(a) * r;
      return { z: z - Math.cos(a) * r, outline: [{ x: x - wide, y: y1 }, { x: x + wide, y: y1 }, { x: x + wide, y: y2 }, { x: x - wide, y: y2 }] };
    }),
  }];
}
const moved = (parts: Part[], x: number, y: number, z: number): Part[] => parts.map((p) => ({ ...p, rings: p.rings.map((r) => ({ z: r.z + z, outline: r.outline.map((q) => ({ x: q.x + x, y: q.y + y })) })) }));

// ---- what they are made of
export const plinthOf = (x: Across, d: number): Part[] => solid([...x, 0, d - 0.04, 0, PLINTH], DARK);
/** Dark between its fronts. */
const cupboard = (s: Space, z: Across = s.z, plan?: Part['plan']) => [...solid([...s.x, 0, s.d, ...z], s.body, plan), ...solid([s.x[0] + GAP / 2, s.x[1] - GAP / 2, s.d, s.d + GAP, z[0] + GAP / 2, z[1] - GAP / 2], shade(s.front, 0.45))];
export const face = (s: Space, [a, b]: Across, [c, d]: Across, color = s.front): Part[] => solid([a + GAP, b - GAP, s.d, s.d + FACE, c + GAP, d - GAP], color);
const grip = (s: Space, x: Across, z: Across) => (s.handles ? solid([...x, s.d + FACE, s.d + FACE + 0.02, ...z], STEEL) : []);
export const across = (s: Space, [a, b]: Across, z: number) => {
  const half = Math.min(0.16, (b - a) * 0.35);
  return grip(s, [(a + b) / 2 - half, (a + b) / 2 + half], [z - 0.006, z + 0.006]);
};
type Hand = 'top' | 'bottom' | 'middle';
/** Upright, near an edge. */
export function along(s: Space, x: number, [a, b]: Across, hand: Hand) {
  const long = Math.min(0.18, (b - a) * 0.5);
  const from = { top: b - 0.05 - long, bottom: a + 0.05, middle: (a + b - long) / 2 }[hand];
  return grip(s, [x - 0.006, x + 0.006], [from, from + long]);
}
/** One is hinged where that is said, and two open from the middle. */
function doors(s: Space, z: Across, n: number, hinge: unknown, hand: Hand, x = s.x, made: (x: Across) => Part[] = (at) => face(s, at, z)): Part[] {
  return split(...(x as [number, number]), n).flatMap(([a, b], i) => {
    const left = n === 1 || (n % 2 && i === n - 1) ? hinge !== 'right' : i % 2 === 0;
    const off = Math.min(0.04, (b - a) / 4);
    return [...made([a, b]), ...along(s, left ? b - off : a + off, z, hand)];
  });
}
const drawers = (s: Space, z: Across, n: number) => split(...(z as [number, number]), n).flatMap(([a, b]) => [...face(s, s.x, [a, b]), ...across(s, s.x, b - Math.min(0.04, (b - a) / 3))]);
/** Open in front. */
function shelves(s: Space, n: number, plan?: Part['plan'], back = s.body): Part[] {
  const [[a, b], [low, high]] = [s.x, s.z];
  const thick = Math.min(WOOD, (b - a) / 6);
  return [
    ...solid([a, b, 0, s.d, low, low + WOOD], s.body),
    ...solid([a, b, 0, s.d, high - WOOD, high], s.body, plan),
    ...solid([a, b, 0, 0.01, low + WOOD, high - WOOD], shade(back)),
    ...solid([a, a + thick, 0.01, s.d, low + WOOD, high - WOOD], s.body),
    ...solid([b - thick, b, 0.01, s.d, low + WOOD, high - WOOD], s.body),
    ...split(low + WOOD, high - WOOD, n + 1).slice(1).flatMap(([z]) => solid([a + thick, b - thick, 0.01, s.d - 0.01, z - WOOD / 2, z + WOOD / 2], s.body)),
  ];
}
/** The front of an oven: glass below a strip with knobs. */
function oven(s: Space, x: Across, [low, high]: Across): Part[] {
  const strip = Math.min(0.09, (high - low) * 0.2);
  const [a, b] = x;
  const edge = Math.min(0.05, (b - a) / 6);
  return [
    ...face(s, x, [high - strip, high], s.appliance),
    ...solid([(a + b) / 2 - (b - a) * 0.12, (a + b) / 2 + (b - a) * 0.12, s.d + FACE, s.d + FACE + 0.002, high - strip * 0.7, high - strip * 0.3], BLACK),
    ...face(s, x, [low, high - strip], BLACK),
    ...solid([a + edge, b - edge, s.d + FACE, s.d + FACE + 0.002, low + edge, high - strip - edge * 1.6], PANE),
    ...solid([a + edge, b - edge, s.d + FACE, s.d + FACE + 0.02, high - strip - edge * 0.9, high - strip - edge * 0.9 + 0.012], STEEL),
  ];
}
function microwave(s: Space, x: Across, z: Across): Part[] {
  const [a, b] = x;
  const mid = b - (b - a) * 0.24;
  return [...face(s, x, z, BLACK), ...solid([a + (b - a) * 0.06, mid - (b - a) * 0.03, s.d + FACE, s.d + FACE + 0.002, z[0] + 0.05, z[1] - 0.05], PANE), ...solid([mid, b - (b - a) * 0.06, s.d + FACE, s.d + FACE + 0.002, z[0] + 0.05, z[1] - 0.05], s.appliance)];
}
/** It is measured from the front, so that one reaches it. */
const heatAt = (s: Space): Pt => ({ x: (s.x[0] + s.x[1]) / 2, y: Math.max(s.deep - 0.34, s.deep / 2) });
/** What lies on the worktop for cooking. */
function hob(s: Space): Part[] {
  const [a, b] = s.x;
  const { x: mid, y } = heatAt(s);
  const [w, d] = [Math.min(b - a - 0.03, 0.76) / 2, Math.min(0.51, s.deep - 0.1) / 2];
  if (w < 0.05) return [];
  const rings: [number, number, number][] = [[-0.5, -0.45, 0.16], [0.5, -0.45, 0.2], [-0.5, 0.45, 0.2], [0.5, 0.45, 0.16]];
  return [
    ...solid([mid - w, mid + w, y - d, y + d, s.deck, s.deck + 0.006], BLACK, 'line'),
    ...rings.map(([i, j, r]) => { const size = Math.min(w, d) * 2 * r; return post(ellipse(mid + i * w, y + j * d, size, size, 24), s.deck + 0.006, s.deck + 0.007, '#4a4f52', 'line'); }),
  ];
}
/** The widest that one gets by itself. */
const SINK_MOST = 1.2;
/** How much of the sink the bowl on the left takes, of two. */
const SHARES: Record<string, number> = { equal: 0.5, left: 0.64, right: 0.36 };
/** How deep its bowls are, and how far its edge lies on the worktop. */
const [BOWL, LIP] = [0.19, 0.008];
/** Where it is: as wide as its cabinet lets it be, unless that is set. Null when there is no room for one. */
function sinkAt(s: Space, v: FurnitureValues) {
  const [a, b] = s.x;
  const mid = (a + b) / 2;
  const w = Math.min(b - a - 0.06, v.size === 'set' ? numberIn(v, 'sinkWidth') : SINK_MOST) / 2;
  const d = Math.min(0.42, s.deep - 0.16) / 2;
  const y = Math.max(s.deep - 0.06 - d, s.deep / 2);
  return w < 0.05 ? null : { mid, w, d, y, hole: [mid - w + LIP, mid + w - LIP, y - d + LIP, y + d - LIP] as Hole };
}
/** The cabinet makes room for the bowls, which hang in the worktop, with a tap behind them. */
function sink(s: Space, v: FurnitureValues): Part[] {
  const at = sinkAt(s, v);
  if (!at) return ground(s);
  const { mid, w, d, y, hole } = at;
  const rim = 0.018;
  const tap = y - d - 0.03;
  const [from, to] = [mid - w + rim / 2, mid + w - rim / 2];
  const line = from + (to - from) * SHARES[v.larger as string];
  const bowls = (v.bowls === 2 ? [[from, line], [line, to]] : [[from, to]]).map(([p, q]): Hole => [p + rim / 2, q - rim / 2, y - d + rim, y + d - rim]);
  const low = s.deck - BOWL - 0.01;
  return [
    ...plinthOf(s.x, s.d),
    ...cupboard(s, [s.z[0], low]),
    holed([...s.x, 0, s.d, low, s.z[1]], [hole], s.body),
    ...solid([s.x[0] + GAP / 2, s.x[1] - GAP / 2, s.d, s.d + GAP, low - GAP, s.z[1] - GAP / 2], shade(s.front, 0.45)),
    holed([mid - w, mid + w, y - d, y + d, s.deck, s.deck + 0.003], bowls, STEEL, 'line'),
    holed([...hole, low, s.deck], bowls, STEEL),
    ...bowls.flatMap(([p, q, back, front]) => {
      const r = Math.min(0.035, (q - p) / 4);
      return [...solid([p, q, back, front, low, low + 0.01], shade(STEEL, 0.9), 'line'), post(ellipse((p + q) / 2, y, r, r, 20), low + 0.01, low + 0.012, shade(STEEL, 0.65)), post(ellipse((p + q) / 2, y, r * 0.6, r * 0.6, 20), low + 0.012, low + 0.013, DARK)];
    }),
    post(ellipse(mid, tap, 0.022, 0.022, 16), s.deck, s.deck + 0.02, STEEL),
    ...moved(rod([{ y: 0, z: 0.02 }, { y: 0, z: 0.28 }, { y: 0.03, z: 0.32 }, { y: 0.14, z: 0.32 }, { y: 0.17, z: 0.28 }, { y: 0.17, z: 0.24 }], 0.01, STEEL), mid, tap, s.deck),
  ];
}
/** An upright front with a strip on top, of what washes. */
const machine = (s: Space) => [...face(s, s.x, [s.z[0], s.z[1] - 0.11], s.appliance), ...face(s, s.x, [s.z[1] - 0.11, s.z[1]], shade(s.appliance))];

// ---- what can be set
const count = (key: string, label: string, range: readonly [number, number], start: number): CountField => ({ key, label, kind: 'count', range, start });
const DOORS: CountField = { ...count('doors', 'Doors', [1, 5], AUTO), auto: (v) => numberIn(v, 'width') / 0.5 };
const HINGE: Field = { key: 'hinge', label: 'Hinged on the', kind: 'choice', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], start: 'left' };
const HINGE_OF_ONE: Field = { ...HINGE, when: (v) => countOf(DOORS, v) % 2 === 1 };
const SHELVES = (most: number, start: number) => count('shelves', 'Shelves', [0, most], start);
const DRAWERS = (most: number, start: number) => count('drawers', 'Drawers', [1, most], start);
const HIDDEN: Field = { key: 'hidden', label: 'Behind a front like the others', kind: 'toggle', start: true };
const ANY = [0.15, 2.4] as const;
const ground = (s: Space) => [...plinthOf(s.x, s.d), ...cupboard(s)];

export const LOWER: readonly Made[] = [
  { id: 'doors', label: 'Doors', range: ANY, fields: [DOORS, HINGE_OF_ONE], parts: (s, v) => [...ground(s), ...doors(s, s.z, countOf(DOORS, v), v.hinge, 'top')] },
  { id: 'drawers', label: 'Drawers', range: ANY, fields: [DRAWERS(5, 3)], parts: (s, v) => [...ground(s), ...drawers(s, s.z, numberIn(v, 'drawers'))] },
  { id: 'shelves', label: 'Open shelves', range: ANY, fields: [SHELVES(4, 1)], parts: (s, v) => [...plinthOf(s.x, s.d), ...shelves(s, numberIn(v, 'shelves'))] },
  {
    id: 'sink', label: 'Sink', usual: 0.8, range: [0.4, 1.6],
    fields: [
      count('bowls', 'Bowls', [1, 2], 1),
      { key: 'larger', label: 'Size of the bowls', kind: 'choice', options: [{ value: 'equal', label: 'Equal' }, { value: 'left', label: 'Left larger' }, { value: 'right', label: 'Right larger' }], start: 'equal', when: (v) => v.bowls === 2 },
      { key: 'size', label: 'Width of the sink', kind: 'choice', options: [{ value: 'fill', label: 'Fills the cabinet' }, { value: 'set', label: 'Set' }], start: 'fill' },
      { key: 'sinkWidth', label: 'Sink width', title: 'At most as wide as fits in the cabinet', kind: 'length', range: [0.3, 1.5], step: 0.05, start: 0.5, when: (v) => v.size === 'set' },
      DOORS, HINGE_OF_ONE,
    ],
    cut: (s, v) => sinkAt(s, v)?.hole,
    parts: (s, v) => [...sink(s, v), ...doors(s, s.z, countOf(DOORS, v), v.hinge, 'top')],
  },
  {
    id: 'hob', label: 'Hob', usual: 0.6, range: [0.3, 1.2], heat: heatAt,
    fields: [{ key: 'below', label: 'Below it', kind: 'choice', options: [{ value: 'drawers', label: 'Drawers' }, { value: 'oven', label: 'Oven' }, { value: 'doors', label: 'Doors' }], start: 'drawers' }, { ...DRAWERS(4, 2), when: (v) => v.below === 'drawers' }],
    parts: (s, v) => [...ground(s), ...(v.below === 'oven' ? builtOven(s) : v.below === 'doors' ? doors(s, s.z, s.x[1] - s.x[0] > 0.6 ? 2 : 1, 'left', 'top') : drawers(s, s.z, numberIn(v, 'drawers'))), ...hob(s)],
  },
  { id: 'dishwasher', label: 'Dishwasher', usual: 0.6, range: [0.4, 0.7], fields: [HIDDEN], parts: (s, v) => [...ground(s), ...(v.hidden ? [...face(s, s.x, s.z), ...across(s, s.x, s.z[1] - 0.04)] : [...machine(s), ...across({ ...s, handles: true }, s.x, s.z[1] - 0.14)])] },
  { id: 'oven', label: 'Oven', usual: 0.6, range: [0.45, 0.9], fields: [], parts: (s) => [...ground(s), ...builtOven(s)] },
  {
    id: 'washer', label: 'Washing machine', usual: 0.6, range: [0.45, 0.7], fields: [{ ...HIDDEN, start: false }],
    parts(s, v) {
      const mid = (s.x[0] + s.x[1]) / 2;
      const z = (s.z[0] + s.z[1] - 0.11) / 2;
      const r = Math.min((s.x[1] - s.x[0]) * 0.34, 0.2);
      return [...ground(s), ...(v.hidden ? [...face(s, s.x, s.z), ...along(s, s.x[1] - 0.04, s.z, 'top')] : [...machine(s), ...disc(mid, s.d + FACE, s.d + FACE + 0.008, z, r, STEEL), ...disc(mid, s.d + FACE + 0.008, s.d + FACE + 0.012, z, r * 0.78, PANE)])];
    },
  },
  {
    id: 'wine', label: 'Wine cooler', usual: 0.3, range: [0.15, 0.6], fields: [HINGE],
    parts(s, v) {
      const inner: Across = [s.x[0] + 0.02, s.x[1] - 0.02];
      return [...ground(s), ...face(s, s.x, s.z, BLACK), ...solid([...inner, s.d + FACE, s.d + FACE + 0.001, s.z[0] + 0.03, s.z[1] - 0.03], PANE),
        ...split(s.z[0] + 0.03, s.z[1] - 0.03, 6).slice(1).flatMap(([z]) => solid([...inner, s.d + FACE + 0.001, s.d + FACE + 0.002, z - 0.005, z + 0.005], '#a9825a')), ...along({ ...s, handles: true }, v.hinge === 'right' ? s.x[0] + 0.01 : s.x[1] - 0.01, s.z, 'middle')];
    },
  },
  {
    id: 'cooker', label: 'Freestanding cooker', usual: 0.6, range: [0.45, 1.2], fields: [], bare: true,
    parts(s) {
      const own = { ...s, d: s.deep - 0.05 };
      return [...solid([...s.x, 0, own.d, 0.03, s.deck - 0.03], s.appliance), ...solid([...s.x, 0, own.d - 0.04, 0, 0.03], DARK), ...solid([...s.x, 0, s.deep, s.deck - 0.03, s.deck], s.appliance, 'body'),
        ...face(own, s.x, [0.03, 0.2], s.appliance), ...oven(own, s.x, [0.2, s.deck - 0.03]), ...hob(s)];
    },
  },
  { id: 'pullout', label: 'Narrow pull-out', usual: 0.2, range: [0.15, 0.45], fields: [], parts: (s) => [...ground(s), ...face(s, s.x, s.z), ...along(s, (s.x[0] + s.x[1]) / 2, s.z, 'top')] },
  // Something has to hold the worktop.
  { id: 'empty', label: 'Empty space', range: ANY, fields: [], parts: (s) => { const thick = Math.min(WOOD, (s.x[1] - s.x[0]) / 6); return [[s.x[0], s.x[0] + thick], [s.x[1] - thick, s.x[1]]].flatMap(([a, b]) => solid([a, b, 0, s.d, 0, s.z[1]], s.front)); } },
];
/** How deep a hood is that hangs from the ceiling, and how wide its duct. */
const [HOOD, DUCT] = [0.6, 0.26];
const around = ({ x, y }: Pt, w: number, d: number): Pt[] => [{ x: x - w / 2, y: y - d / 2 }, { x: x + w / 2, y: y - d / 2 }, { x: x + w / 2, y: y + d / 2 }, { x: x - w / 2, y: y + d / 2 }];
export const hoodOutline = (mid: Pt, width: number) => around(mid, width, HOOD);
/** Hangs from the ceiling over mid. Nothing when there is no room for it. */
export function hangingHood(mid: Pt, width: number, [from, to]: Across): Part[] {
  if (to - from < 0.15) return [];
  const edge = from + 0.05;
  const neck = edge + Math.min(0.2, (to - edge) / 2);
  const [wide, duct] = [hoodOutline(mid, width), around(mid, DUCT, DUCT)];
  return [
    { color: STEEL, rings: [{ outline: wide, z: from }, { outline: wide, z: edge }] },
    { color: STEEL, rings: [{ outline: wide, z: edge }, { outline: duct, z: neck }] },
    { color: STEEL, rings: [{ outline: duct, z: neck }, { outline: duct, z: to }] },
  ];
}
/** With a drawer below it when there is room. */
function builtOven(s: Space): Part[] {
  const from = s.z[1] - 0.6 > s.z[0] + 0.08 ? s.z[1] - 0.6 : s.z[0];
  return [...(from > s.z[0] ? face(s, s.x, [s.z[0], from]) : []), ...oven(s, s.x, [from, s.z[1]])];
}

const hung = (s: Space) => cupboard(s, s.z, 'under');
export const UPPER: readonly Made[] = [
  { id: 'doors', label: 'Doors', range: ANY, closes: true, fields: [DOORS, HINGE_OF_ONE], parts: (s, v) => [...hung(s), ...doors(s, s.z, countOf(DOORS, v), v.hinge, 'bottom')] },
  {
    id: 'glass', label: 'Glass doors', range: ANY, closes: true, fields: [DOORS, HINGE_OF_ONE, SHELVES(4, 2)],
    parts: (s, v) => [...shelves(s, numberIn(v, 'shelves'), 'under'), ...doors(s, s.z, countOf(DOORS, v), v.hinge, 'bottom', s.x, ([a, b]) => {
      const e = Math.min(0.045, (b - a) / 5);
      const [low, high] = s.z;
      return [...face(s, [a, b], [low, low + e]), ...face(s, [a, b], [high - e, high]), ...[[a, a + e], [b - e, b]].flatMap(([p, q]) => solid([p === a ? a + GAP : p, q === b ? b - GAP : q, s.d, s.d + FACE, low + e - GAP, high - e + GAP], s.front)), ...pane([a + e, b - e, s.d + 0.007, s.d + 0.012, low + e - GAP, high - e + GAP])];
    })],
  },
  { id: 'shelves', label: 'Open shelves', range: ANY, closes: true, fields: [SHELVES(4, 1)], parts: (s, v) => shelves(s, numberIn(v, 'shelves'), 'under') },
  {
    id: 'hood', label: 'Hood', usual: 0.6, range: [0.45, 1.2], closes: (v) => v.style === 'built', fields: [{ key: 'style', label: 'Hood', kind: 'choice', options: [{ value: 'built', label: 'In a cupboard' }, { value: 'chimney', label: 'Chimney' }], start: 'built' }],
    parts(s, v) {
      const [a, b] = s.x;
      const mid = (a + b) / 2;
      if (v.style === 'built') return [...cupboard(s, [s.z[0] + 0.04, s.z[1]], 'under'), ...face(s, s.x, [s.z[0] + 0.04, s.z[1]]), ...solid([a + GAP, b - GAP, 0, s.d + FACE, s.z[0], s.z[0] + 0.04], STEEL)];
      const duct = Math.min(0.13, (b - a) / 4);
      const [x1, x2, y] = [a + GAP, b - GAP, s.d + FACE];
      const rect = (p: number, q: number, r: number) => [{ x: p, y: 0 }, { x: q, y: 0 }, { x: q, y: r }, { x: p, y: r }];
      const neck = s.z[0] + Math.min(0.3, (s.z[1] - s.z[0]) / 2);
      return [...solid([x1, x2, 0, y, s.z[0], s.z[0] + 0.05], STEEL, 'under'), { color: STEEL, rings: [{ outline: rect(x1, x2, y), z: s.z[0] + 0.05 }, { outline: rect(mid - duct, mid + duct, Math.min(0.26, y)), z: neck }] }, ...solid([mid - duct, mid + duct, 0, Math.min(0.26, y), neck, s.z[1]], STEEL)];
    },
  },
  {
    id: 'microwave', label: 'Microwave', usual: 0.6, range: [0.45, 0.9], closes: true, fields: [HINGE],
    parts(s, v) {
      const line = Math.min(s.z[0] + 0.38, s.z[1]);
      return [...hung(s), ...microwave(s, s.x, [s.z[0], line]), ...(s.z[1] - line > 0.08 ? doors(s, [line, s.z[1]], s.x[1] - s.x[0] > 0.65 ? 2 : 1, v.hinge, 'bottom') : [])];
    },
  },
  { id: 'empty', label: 'Empty', range: ANY, fields: [], parts: () => [] },
];

/** From the floor to the top, between two boards that come as far forward as the worktop. */
function column(s: Space, inside: (s: Space) => Part[], filled = true): Part[] {
  const [a, b] = s.x;
  const [low, high] = s.z;
  const thick = Math.min(WOOD, (b - a) / 6);
  const own: Space = { ...s, x: [a + thick, b - thick], z: [low, high - WOOD] };
  return [
    ...[[a, a + thick], [b - thick, b]].flatMap(([p, q]) => solid([p, q, 0, s.deep, 0, high - WOOD], s.front)),
    ...solid([a, b, 0, s.deep, high - WOOD, high], s.front, 'body'),
    ...plinthOf(own.x, s.d),
    ...(filled ? cupboard(own) : []),
    ...inside(own),
  ];
}
const TALL_DOORS: CountField = { ...DOORS, range: [1, 4], auto: (v) => numberIn(v, 'width') / 0.55 };
const TALL_HINGE: Field = { ...HINGE, when: (v) => countOf(TALL_DOORS, v) % 2 === 1 };
/** Where the lower door of a fridge ends, and where an oven begins. */
const BREAK = 0.75;
export const TALL: readonly Made[] = [
  { id: 'fridge', label: 'Built-in fridge', usual: 0.6, range: [0.5, 1], closes: true, fields: [HINGE], parts: (s, v) => column(s, (o) => [...doors(o, [o.z[0], BREAK], 1, v.hinge, 'top'), ...doors(o, [BREAK, o.z[1]], 1, v.hinge, 'bottom')]) },
  {
    id: 'freestanding', label: 'Freestanding fridge', usual: 0.6, range: [0.5, 1.2],
    fields: [{ key: 'high', label: 'Height', kind: 'length', range: [0.85, 2.1], step: 0.05, start: 1.85 }, { key: 'style', label: 'Doors', kind: 'choice', options: [{ value: 'freezer', label: 'Freezer below' }, { value: 'sides', label: 'Side by side' }, { value: 'one', label: 'One' }], start: 'freezer' }, { ...HINGE, when: (v) => v.style !== 'sides' }],
    parts(s, v) {
      const [[a, b], high, back] = [s.x, numberIn(v, 'high'), s.deep - 0.07];
      const line = Math.min(0.7, high * 0.45);
      const leaves: [Across, Across, boolean][] = v.style === 'sides' ? [[[a, (a + b) / 2], [0.03, high], true], [[(a + b) / 2, b], [0.03, high], false]] : (v.style === 'one' ? [[0.03, high] as const] : [[0.03, line] as const, [line, high] as const]).map((z) => [s.x, z, v.hinge !== 'right']);
      return [
        ...solid([a, b, 0, back - 0.03, 0, 0.03], DARK), ...solid([a, b, 0, back, 0.03, high], shade(s.appliance), 'body'),
        ...leaves.flatMap(([x, z, left]) => {
          const hold = Math.min(0.02, (x[1] - x[0]) / 8);
          const at = left ? x[1] - hold * 2 : x[0] + hold;
          const half = Math.min(0.18, (z[1] - z[0]) * 0.3);
          // At the top of a low door, and otherwise as high as a hand.
          const mid = z[1] < high ? z[1] - 0.05 - half : Math.min(z[1] - 0.05 - half, Math.max(z[0] + 0.05 + half, 1));
          return [...solid([x[0] + (x[0] > a ? 0.002 : 0), x[1] - (x[1] < b ? 0.002 : 0), back, s.deep - 0.02, z[0] + 0.002, z[1] - 0.002], s.appliance, 'line'), ...solid([at, at + hold, s.deep - 0.02, s.deep, mid - half, mid + half], STEEL)];
        }),
        // What holds the doors, as far forward as their handles.
        ...solid([a, b, 0, s.deep, high, high + 0.01], shade(s.appliance), 'body'),
      ];
    },
  },
  {
    id: 'tower', label: 'Oven and microwave', usual: 0.6, range: [0.5, 0.9], closes: true, fields: [{ key: 'micro', label: 'Microwave above the oven', kind: 'toggle', start: true }, HINGE],
    parts: (s, v) => column(s, (o) => {
      const mid = BREAK + 0.6;
      const top = v.micro && mid + 0.38 < o.z[1] ? mid + 0.38 : Math.min(mid, o.z[1]);
      return [...drawers(o, [o.z[0], BREAK], 2), ...oven(o, o.x, [BREAK, Math.min(mid, o.z[1])]), ...(top > mid ? microwave(o, o.x, [mid, top]) : []), ...(o.z[1] - top > 0.06 ? doors(o, [top, o.z[1]], 1, v.hinge, 'bottom') : [])];
    }),
  },
  {
    id: 'pantry', label: 'Cupboard with doors', usual: 0.6, range: [0.3, 2], closes: true,
    fields: [
      { key: 'split', label: 'Door height', kind: 'choice', options: [{ value: 'whole', label: 'Full height' }, { value: 'two', label: 'Lower and upper' }], start: 'whole' },
      { key: 'line', label: 'Lower doors end at', title: 'From the floor. As with a built-in fridge, unless it is changed', kind: 'length', range: [0.3, 2], step: 0.05, start: BREAK, when: (v) => v.split === 'two' },
      { ...TALL_DOORS, title: 'Side by side' }, TALL_HINGE,
    ],
    parts: (s, v) => column(s, (o) => {
      const n = countOf(TALL_DOORS, v);
      if (v.split !== 'two') return doors(o, o.z, n, v.hinge, 'middle');
      const line = Math.min(numberIn(v, 'line'), o.z[1] - 0.2);
      return [...doors(o, [o.z[0], line], n, v.hinge, 'top'), ...doors(o, [line, o.z[1]], n, v.hinge, 'bottom')];
    }),
  },
  { id: 'shelves', label: 'Open shelves', usual: 0.4, range: [0.2, 1.5], closes: true, fields: [SHELVES(8, 5)], parts: (s, v) => column(s, (o) => shelves({ ...o, body: s.body }, numberIn(v, 'shelves')), false) },
  { id: 'panel', label: 'Panel', usual: 0.02, range: [0.02, 0.6], closes: true, fields: [], parts: (s) => solid([...s.x, 0, s.deep, 0, s.z[1]], s.front, 'body') },
];
const ROWS: Record<Row, readonly Made[]> = { lower: LOWER, upper: UPPER, tall: TALL };
export const closesAt = (row: Row, unit: Unit): boolean => { const { closes } = madeOf(row, unit); return typeof closes === 'function' ? closes(unit.values ?? {}) : !!closes; };
export const madeOf = (row: Row, unit: Unit): Made => ROWS[row].find((k) => k.id === unit.kind)!;
