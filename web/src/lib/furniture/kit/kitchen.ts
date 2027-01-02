import type { FurnitureValues, Pt, Run, Unit } from '../../../types';
import { colorIn, numberIn, type Field, type Model, type RunField } from './model';
import type { Part } from './pieces';
import { isTall, layRun, valuesOf, type Across, type Laid, type Rows, type RunView } from './runs';
import { closesAt, face, FACE, LOWER, madeOf, PLINTH, plinthOf, solid, TALL, UPPER, type Space } from './units';

/** What kitchens have in common: a worktop over sections side by side, and what hangs above it. */
const WALL_ROWS: Rows = { lower: LOWER, upper: UPPER, tall: TALL };
/** How far the worktop comes before the cupboards, fronts included. */
const EDGE = 0.05;
const SPLASH = 0.01;
const length = (key: string, label: string, range: readonly [number, number], start: number, step = 0.05, title?: string): Field => ({ key, label, title, kind: 'length', range, step, start });
const color = (key: string, label: string, start: string): Field => ({ key, label, kind: 'color', start });

const WORKTOP: Field[] = [length('height', 'Height of the worktop', [0.75, 1.1], 0.9, 0.01), length('thick', 'Worktop thickness', [0.01, 0.1], 0.04, 0.005)];
const ABOVE: Field[] = [
  length('gap', 'Worktop to uppers', [0.4, 0.8], 0.55, 0.01),
  length('upperHeight', 'Height of the uppers', [0.3, 1.2], 0.75, 0.05, 'What goes from the floor to the top ends where they do'),
  length('upperDepth', 'Depth of the uppers', [0.25, 0.45], 0.35, 0.01),
];
const HANDLES: Field = { key: 'handles', label: 'Handles', kind: 'choice', options: [{ value: 'bar', label: 'Bars' }, { value: 'none', label: 'None' }], start: 'bar' };
const CLOSED: Field = { key: 'closed', label: 'Closed up to the ceiling', kind: 'toggle', start: false };
const SPLASHED: Field = { key: 'splash', label: 'Panel behind the worktop', kind: 'toggle', start: true };
const LOOKS: Field[] = [color('front', 'Color of the lower fronts', '#53645c'), color('body', 'Color inside and of sides', '#e4e1da'), color('top', 'Color of the worktop', '#d8d3c8'), color('appliance', 'Color of appliances', '#c3c8ca')];
const WALL_LOOKS: Field[] = [color('upperFront', 'Color of the upper fronts', '#ece9e2'), color('tallFront', 'Color of fronts from floor to top', '#53645c'), { ...color('splashColor', 'Color of the panel behind', '#efece6'), when: (v) => v.splash === true }];

interface Heights {
  deck: number;
  under: number;
  hung: number;
  top: number;
}
const heights = (v: FurnitureValues): Heights => {
  const deck = numberIn(v, 'height');
  const hung = deck + numberIn(v, 'gap');
  return { deck, under: deck - numberIn(v, 'thick'), hung, top: hung + numberIn(v, 'upperHeight') };
};
/** One side: how long it is for its sections, and where it is. beyond: how far the worktop goes on, at its left and right end. */
interface Leg {
  key: string;
  length: number;
  put: (p: Pt) => Pt;
  beyond: Across;
}
const placed = (parts: Part[], put: Leg['put']): Part[] => parts.map((p) => ({ ...p, rings: p.rings.map((r) => ({ z: r.z, outline: r.outline.map(put) })) }));
const runIn = (v: FurnitureValues, key: string) => v[key] as Run;
/** Ranges that touch, as one. */
const joined = (list: Across[]) => list.reduce<[number, number][]>((out, [a, b]) => {
  const last = out[out.length - 1];
  if (last && a - last[1] < 1e-6) last[1] = b;
  else if (b - a > 1e-6) out.push([a, b]);
  return out;
}, []);

/** A side against a wall, from its left end. */
function wallSide(v: FurnitureValues, { key, length: long, beyond }: Pick<Leg, 'key' | 'length' | 'beyond'>): { parts: Part[]; laid: Laid } {
  const run = runIn(v, key);
  const laid = layRun(run, WALL_ROWS, long);
  const h = heights(v);
  const deep = numberIn(v, 'depth');
  const look = { deep, deck: h.deck, body: colorIn(v, 'body'), appliance: colorIn(v, 'appliance'), handles: v.handles === 'bar' };
  const spaces = {
    lower: (x: Across): Space => ({ ...look, x, z: [PLINTH, h.under], d: deep - EDGE, front: colorIn(v, 'front') }),
    upper: (x: Across): Space => ({ ...look, x, z: [h.hung, h.top], d: numberIn(v, 'upperDepth') - FACE, front: colorIn(v, 'upperFront') }),
    tall: (x: Across): Space => ({ ...look, x, z: [PLINTH, h.top], d: deep - EDGE, front: colorIn(v, 'tallFront') }),
  };
  const filler: Part[] = [];
  const last = run.length - 1;
  if (laid.free > 0 && !isTall(run[last])) {
    const s = spaces.lower([long - laid.free, long]);
    filler.push(...plinthOf(s.x, s.d), ...face(s, s.x, s.z));
  } else if (laid.free > 0) filler.push(...madeOf('tall', { kind: 'panel' }).parts(spaces.tall([long - laid.free, long]), {}));
  // Where sections above do not go as far as those below.
  run.forEach((b, i) => {
    if (isTall(b) || !b.upper.length) return;
    const end = Math.max(...laid.units.filter((u) => u.block === i && u.row === 'upper').map((u) => u.x[1]));
    const s = spaces.upper([end, laid.spans[i][1]]);
    filler.push(...face(s, s.x, s.z));
  });
  const open = laid.spans.filter((_, i) => !isTall(run[i]));
  const bare = laid.units.filter((u) => madeOf(u.row, u.unit).bare).map((u) => u.x);
  const decks = open.flatMap(([a, b]) => {
    const cuts = bare.filter((x) => x[0] >= a - 1e-6 && x[1] <= b + 1e-6);
    return [...cuts, [b, b] as Across].map((x, i): Across => [i ? cuts[i - 1][1] : a, x[0]]);
  });
  const ends: [Across, Across] = [[-beyond[0], 0], [long, long + beyond[1]]];
  const [top, back] = [colorIn(v, 'top'), v.splash ? joined([ends[0], ...open, ends[1]]) : []];
  return {
    laid,
    parts: [
      ...laid.units.flatMap((u) => madeOf(u.row, u.unit).parts(spaces[u.row](u.x), valuesOf(u))),
      ...filler,
      ...joined([ends[0], ...decks, ends[1]]).flatMap(([a, b]) => solid([a, b, 0, deep, h.under, h.deck], top, 'body')),
      ...back.flatMap(([a, b]) => solid([a, b, 0, SPLASH, h.deck, h.hung], colorIn(v, 'splashColor'))),
    ],
  };
}
function viewOf(v: FurnitureValues, leg: Leg): RunView {
  const { laid, parts } = wallSide(v, { ...leg, beyond: [0, 0] });
  const h = heights(v);
  return { length: leg.length, parts, laid, z: { lower: [0, h.deck], upper: [h.hung, h.top], tall: [0, h.top] } };
}
/** What closes it up to the ceiling, over the sections that have a front there. */
function closing(v: FurnitureValues, leg: Leg, to: number): Part[] {
  const { top } = heights(v);
  const reach = { upper: numberIn(v, 'upperDepth'), tall: numberIn(v, 'depth'), lower: 0 };
  return layRun(runIn(v, leg.key), WALL_ROWS, leg.length).units.filter((u) => closesAt(u.row, u.unit))
    .flatMap((u) => solid([...u.x, 0, reach[u.row], top, to], colorIn(v, u.row === 'tall' ? 'tallFront' : 'upperFront')));
}

// ---- what it starts with
const unit = (kind: string, width?: number, values?: Unit['values']): Unit => ({ kind, ...(width && { width }), ...(values && { values }) });
const BACK: Run = [
  { tall: unit('fridge', 0.6) },
  { lower: [unit('dishwasher', 0.6), unit('sink', 0.8), unit('hob', 0.6, { below: 'oven' }), unit('drawers')], upper: [unit('doors', 0.6), unit('doors', 0.8), unit('hood', 0.6), unit('doors')] },
];

/** All of a model against one wall. */
export function alongWall(): Omit<Model, 'id' | 'category' | 'label'> {
  const legs = (v: FurnitureValues): Leg[] => {
    const w = numberIn(v, 'width');
    return [{ key: 'back', length: w, beyond: [0, 0], put: ({ x, y }) => ({ x: x - w / 2, y }) }];
  };
  const run = (key: string, label: string, start: Run): RunField & Field => ({ key, label, kind: 'run', start, rows: WALL_ROWS, view: (v) => viewOf(v, legs(v).find((l) => l.key === key)!) });
  const parts = (v: FurnitureValues) => legs(v).flatMap((l) => placed(wallSide(v, l).parts, l.put));
  return {
    anchor: 'back',
    pull: { x: 'width', y: 'depth' },
    fields: [run('back', 'Sections', BACK), length('width', 'Width', [0.6, 8], 3.2), length('depth', 'Depth of the worktop', [0.5, 0.9], 0.62, 0.01), ...WORKTOP, ...ABOVE, HANDLES, SPLASHED, CLOSED, ...LOOKS, ...WALL_LOOKS],
    size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: Math.max(...parts(v).map((p) => p.rings[p.rings.length - 1].z)) }),
    parts,
    rise: (v, to) => (v.closed ? legs(v).flatMap((l) => placed(closing(v, l, to), l.put)) : []),
  };
}
