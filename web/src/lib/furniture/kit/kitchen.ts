import type { FurnitureValues, Pt, Run, Unit } from '../../../types';
import { colorIn, numberIn, type Field, type Model } from './model';
import { holed, type Hole, type Part } from './pieces';
import { isTall, layRun, valuesOf, type Across, type Laid, type Rows, type RunView } from './runs';
import { along, closesAt, face, FACE, hangingHood, hoodOutline, LOWER, madeOf, PLINTH, plinthOf, solid, TALL, UPPER, type Space } from './units';
import { shade } from './upholstery';

/** What kitchens have in common: a worktop over sections side by side, and what hangs above it. */
const WALL_ROWS: Rows = { lower: LOWER, upper: UPPER, tall: TALL };
/** How far the worktop comes before the cupboards, fronts included. */
const EDGE = 0.05;
const SPLASH = 0.01;
const length = (key: string, label: string, range: readonly [number, number], start: number, step = 0.05, title?: string): Field => ({ key, label, title, kind: 'length', range, step, start });
const color = (key: string, label: string, start: string): Field => ({ key, label, kind: 'color', start });

const WORKTOP: Field[] = [length('height', 'Height of the worktop', [0.75, 1.1], 0.9, 0.01), length('thick', 'Worktop thickness', [0.01, 0.1], 0.04, 0.005)];
const hasUppers = (v: FurnitureValues) => v.uppers !== false;
const UPPERS: Field = { key: 'uppers', label: 'Upper cabinets', kind: 'toggle', start: true };
const ABOVE: Field[] = [
  length('gap', 'Worktop to uppers', [0.4, 0.8], 0.55, 0.01),
  length('upperHeight', 'Height of the uppers', [0.3, 1.2], 0.75, 0.05, 'What goes from the floor to the top ends where they do'),
  { ...length('upperDepth', 'Depth of the uppers', [0.25, 0.45], 0.35, 0.01), when: hasUppers },
];
const HANDLES: Field = { key: 'handles', label: 'Handles', kind: 'choice', options: [{ value: 'bar', label: 'Bars' }, { value: 'none', label: 'None' }], start: 'bar' };
const CLOSED: Field = { key: 'closed', label: 'Closed up to the ceiling', kind: 'toggle', start: false };
const SPLASHED: Field = { key: 'splash', label: 'Panel behind the worktop', kind: 'toggle', start: true };
const LOOKS: Field[] = [color('front', 'Color of the lower fronts', '#53645c'), color('body', 'Color inside and of sides', '#e4e1da'), color('top', 'Color of the worktop', '#d8d3c8'), color('appliance', 'Color of appliances', '#c3c8ca')];
const WALL_LOOKS: Field[] = [{ ...color('upperFront', 'Color of the upper fronts', '#ece9e2'), when: hasUppers }, color('tallFront', 'Color of fronts from floor to top', '#53645c'), { ...color('splashColor', 'Color of the panel behind', '#efece6'), when: (v) => v.splash === true }];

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

const lowerSpace = (v: FurnitureValues, deep: number) => (x: Across): Space =>
  ({ x, deep, d: deep - EDGE, deck: numberIn(v, 'height'), z: [PLINTH, numberIn(v, 'height') - numberIn(v, 'thick')], front: colorIn(v, 'front'), body: colorIn(v, 'body'), appliance: colorIn(v, 'appliance'), handles: v.handles === 'bar' });
/** Where the sections of each row of a wall go. */
function spacesOf(v: FurnitureValues) {
  const h = heights(v);
  const lower = lowerSpace(v, numberIn(v, 'depth'));
  return {
    lower,
    upper: (x: Across): Space => ({ ...lower(x), z: [h.hung, h.top], d: numberIn(v, 'upperDepth') - FACE, front: colorIn(v, 'upperFront') }),
    tall: (x: Across): Space => ({ ...lower(x), z: [PLINTH, h.top], front: colorIn(v, 'tallFront') }),
  };
}
const cutsIn = (laid: Laid, space: (x: Across) => Space): Hole[] =>
  laid.units.flatMap((u) => {
    const hole = madeOf(u.row, u.unit).cut?.(space(u.x), valuesOf(u));
    return hole ? [hole] : [];
  });
/** A side against a wall, from its left end. */
function wallSide(v: FurnitureValues, { key, length: long, beyond }: Pick<Leg, 'key' | 'length' | 'beyond'>): { parts: Part[]; laid: Laid } {
  const run = runIn(v, key);
  const laid = layRun(run, WALL_ROWS, long);
  const h = heights(v);
  const deep = numberIn(v, 'depth');
  const spaces = spacesOf(v);
  const filler: Part[] = [];
  const last = run.length - 1;
  if (laid.free > 0 && !isTall(run[last])) {
    const s = spaces.lower([long - laid.free, long]);
    filler.push(...plinthOf(s.x, s.d), ...face(s, s.x, s.z));
  } else if (laid.free > 0) filler.push(...madeOf('tall', { kind: 'panel' }).parts(spaces.tall([long - laid.free, long]), {}));
  // Where sections above do not go as far as those below.
  run.forEach((b, i) => {
    if (isTall(b) || !b.upper.length || !hasUppers(v)) return;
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
      ...laid.units.filter((u) => u.row !== 'upper' || hasUppers(v)).flatMap((u) => madeOf(u.row, u.unit).parts(spaces[u.row](u.x), valuesOf(u))),
      ...filler,
      ...joined([ends[0], ...decks, ends[1]]).map(([a, b]) => holed([a, b, 0, deep, h.under, h.deck], cutsIn(laid, spaces.lower), top, 'body')),
      ...back.flatMap(([a, b]) => solid([a, b, 0, SPLASH, h.deck, h.hung], colorIn(v, 'splashColor'))),
    ],
  };
}
function viewOf(v: FurnitureValues, leg: Leg): RunView {
  const { laid, parts } = wallSide(v, { ...leg, beyond: [0, 0] });
  const h = heights(v);
  return { length: leg.length, parts, laid, z: { lower: [0, h.deck], upper: [h.hung, h.top], tall: [0, h.top] }, ...(!hasUppers(v) && { hidden: ['upper'] as const }) };
}
/** What closes it up to the ceiling, over the sections that have a front there. */
function closing(v: FurnitureValues, leg: Leg, to: number): Part[] {
  const { top } = heights(v);
  const reach = { upper: numberIn(v, 'upperDepth'), tall: numberIn(v, 'depth'), lower: 0 };
  return layRun(runIn(v, leg.key), WALL_ROWS, leg.length).units.filter((u) => closesAt(u.row, u.unit) && (u.row !== 'upper' || hasUppers(v)))
    .flatMap((u) => solid([...u.x, 0, reach[u.row], top, to], colorIn(v, u.row === 'tall' ? 'tallFront' : 'upperFront')));
}

// ---- corners
const CORNER: Field[] = [
  { key: 'corner', label: 'In the corner', kind: 'choice', options: [{ value: 'doors', label: 'Doors' }, { value: 'blind', label: 'Closed' }], start: 'doors' },
  { ...length('cornerSize', 'Size of the corner', [0.75, 1.2], 0.9, 0.05, 'From the corner of the walls, along both of them'), when: (v) => v.corner === 'doors' },
  { key: 'cornerUpper', label: 'Above the corner', kind: 'choice', options: [{ value: 'doors', label: 'Doors' }, { value: 'shelves', label: 'Shelves' }, { value: 'empty', label: 'Empty' }], start: 'doors', when: hasUppers },
];
const overCorner = (v: FurnitureValues) => (hasUppers(v) ? v.cornerUpper : 'empty');
/** The least that is left of a side beside its corners. */
const LEAST_SIDE = 0.3;
/** How much of both walls it takes. With nothing to open, only as much as the fronts beside it need to pass each other. */
const cornerSize = (v: FurnitureValues) => (v.corner === 'blind' ? numberIn(v, 'depth') + 0.05 : numberIn(v, 'cornerSize'));
/** Along the other wall. */
const across = (parts: Part[]) => placed(parts, ({ x, y }) => ({ x: y, y: x }));
/** Two boxes in the shape of an L, so deep along both walls. */
const bent = (size: number, deep: number, [low, high]: Across, paint: string, plan?: Part['plan']) => [...solid([0, size, 0, deep, low, high], paint, plan), ...solid([0, deep, deep, size, low, high], paint, plan)];
/** One with the walls to its left and behind it. What lies on the worktop there belongs to the sides. */
function cornerParts(v: FurnitureValues): Part[] {
  const size = cornerSize(v);
  const { lower, upper } = spacesOf(v);
  const fronts = (s: Space, hand: 'top' | 'bottom', opens: boolean) => {
    const x: Across = [s.d + FACE, size];
    const half = [...face(s, x, s.z), ...solid([x[0], size - 0.001, s.d, s.d + 0.002, s.z[0] + 0.001, s.z[1] - 0.001], shade(s.front, 0.45))];
    return [...half, ...across(half), ...(opens ? along(s, size - 0.04, s.z, hand) : [])];
  };
  const below = lower([0, size]);
  const above = upper([0, size]);
  const h = heights(v);
  const shelf = (z: number, plan?: Part['plan']) => bent(size, above.d, [z, z + 0.018], above.body, plan);
  return [
    ...plinthOf([0, size], below.d),
    ...across(solid([below.d - 0.04, size, 0, below.d - 0.04, 0, PLINTH], '#2b2d2e')),
    ...bent(size, below.d, below.z, below.body),
    ...fronts(below, 'top', v.corner !== 'blind'),
    ...(v.splash ? solid([0, SPLASH, SPLASH, below.deep, h.deck, h.hung], colorIn(v, 'splashColor')) : []),
    ...(overCorner(v) === 'doors' ? [...bent(size, above.d, above.z, above.body, 'under'), ...fronts(above, 'bottom', true)] : []),
    ...(overCorner(v) === 'shelves' ? [...shelf(h.hung, 'under'), ...shelf((h.hung + h.top) / 2), ...shelf(h.top - 0.018), ...bent(size, 0.01, [h.hung + 0.018, h.top - 0.018], shade(above.body)),
      ...[solid([size - 0.018, size, 0.01, above.d, h.hung + 0.018, h.top - 0.018], above.body)].flatMap((side) => [...side, ...across(side)])] : []),
  ];
}

// ---- what it starts with
const unit = (kind: string, width?: number, values?: Unit['values']): Unit => ({ kind, ...(width && { width }), ...(values && { values }) });
const fridge = { tall: unit('fridge', 0.6) };
const cooking = [unit('hob', 0.6, { below: 'oven' }), unit('drawers')];
const overCooking = [unit('hood', 0.6), unit('doors')];
const STARTS: Record<'straight' | 'corner' | 'both', Record<'back' | 'left' | 'right', Run>> = (() => {
  // From its front end to the corner, and the other way around.
  const left: Run = [fridge, { lower: cooking, upper: overCooking }];
  const right: Run = [{ lower: [...cooking].reverse(), upper: [...overCooking].reverse() }, fridge];
  return {
    straight: { back: [fridge, { lower: [unit('dishwasher', 0.6), unit('sink', 0.8), ...cooking], upper: [unit('doors', 0.6), unit('doors', 0.8), ...overCooking] }], left, right },
    corner: { back: [{ lower: [unit('dishwasher', 0.6), unit('sink', 0.8), unit('drawers')], upper: [unit('doors', 0.6), unit('doors', 0.8), unit('glass')] }], left, right },
    both: { back: [{ lower: [unit('sink', 0.8), unit('doors')], upper: [unit('doors', 0.8), unit('doors')] }], left: [{ lower: [unit('drawers'), unit('hob', 0.6, { below: 'oven' })], upper: [unit('doors'), unit('hood', 0.6)] }], right: [{ lower: [unit('dishwasher', 0.6), unit('drawers')], upper: [unit('doors', 0.6), unit('doors')] }, fridge] },
  };
})();

/** All of a model that stands against walls: one, or also one beside it, or both. Each of its sides has sections of its own. */
export function alongWalls(shape: keyof typeof STARTS): Omit<Model, 'id' | 'category' | 'label'> {
  const turns = (v: FurnitureValues) => ({ left: shape === 'both' || (shape === 'corner' && v.side !== 'right'), right: shape === 'both' || (shape === 'corner' && v.side === 'right') });
  /** From the wall behind it to the front end of the one on the right. */
  const rightKey = shape === 'both' ? 'longRight' : 'long';
  const legs = (v: FurnitureValues): Leg[] => {
    const [w, size] = [numberIn(v, 'width'), cornerSize(v)];
    const { left, right } = turns(v);
    const rest = size - numberIn(v, 'depth');
    const [x0, x1] = [left ? size : 0, w - (right ? size : 0)];
    return [
      ...(left ? [{ key: 'left', length: numberIn(v, 'long') - size, beyond: [0, rest], put: ({ x, y }: Pt) => ({ x: y - w / 2, y: numberIn(v, 'long') - x }) } as Leg] : []),
      { key: 'back', length: x1 - x0, beyond: [x0, w - x1], put: ({ x, y }) => ({ x: x + x0 - w / 2, y }) },
      ...(right ? [{ key: 'right', length: numberIn(v, rightKey) - size, beyond: [rest, 0], put: ({ x, y }: Pt) => ({ x: w / 2 - y, y: size + x }) } as Leg] : []),
    ];
  };
  /** A part made for the corner on the left, in each that there is. */
  const inCorners = (v: FurnitureValues, parts: () => Part[]) => {
    const half = numberIn(v, 'width') / 2;
    const { left, right } = turns(v);
    return [...(left ? placed(parts(), ({ x, y }) => ({ x: x - half, y })) : []), ...(right ? placed(parts(), ({ x, y }) => ({ x: half - x, y })) : [])];
  };
  const side = (key: 'back' | 'left' | 'right', label: string): Field => ({ key, label, kind: 'run', start: STARTS[shape][key], rows: WALL_ROWS, view: (v) => viewOf(v, legs(v).find((l) => l.key === key)!), ...(key !== 'back' && { when: (v) => turns(v)[key] }) });
  const parts = (v: FurnitureValues) => [...legs(v).flatMap((l) => placed(wallSide(v, l).parts, l.put)), ...inCorners(v, () => cornerParts(v))];
  const long = (v: FurnitureValues) => Math.max(...[...(turns(v).left ? ['long'] : []), ...(turns(v).right ? [rightKey] : [])].map((key) => numberIn(v, key)));
  const bentWalls = shape !== 'straight';
  const LONG = [1.1, 6] as const;
  return {
    anchor: 'back',
    pull: bentWalls ? (v) => ({ x: 'width', y: turns(v).right && numberIn(v, rightKey) >= long(v) ? rightKey : 'long' }) : { x: 'width', y: 'depth' },
    fields: [
      ...(bentWalls ? [side('left', 'Left')] : []), side('back', bentWalls ? 'Back' : 'Sections'), ...(bentWalls ? [side('right', 'Right')] : []), UPPERS,
      ...(shape === 'corner' ? [{ key: 'side', label: 'Comes forward on the', title: 'As seen from in front of it', kind: 'choice', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], start: 'left' } as Field] : []),
      length('width', bentWalls ? 'Length along the back' : 'Width', [{ straight: 0.6, corner: 1.1, both: 1.9 }[shape], 8], { straight: 3.2, corner: 2.9, both: 3.2 }[shape]),
      ...(bentWalls ? [length('long', shape === 'both' ? 'Length on the left' : 'Length coming forward', LONG, 2.5, 0.05, 'From the wall to its front end')] : []),
      ...(shape === 'both' ? [length('longRight', 'Length on the right', LONG, 2.5, 0.05, 'From the wall to its front end')] : []),
      ...(bentWalls ? CORNER : []),
      length('depth', 'Depth of the worktop', [0.5, 0.9], 0.62, 0.01), ...WORKTOP, ...ABOVE, HANDLES, SPLASHED, CLOSED, ...LOOKS, ...WALL_LOOKS,
    ],
    settle(v) {
      if (!bentWalls) return v;
      const out = { ...v, cornerSize: Math.max(numberIn(v, 'cornerSize'), +(numberIn(v, 'depth') + 0.2).toFixed(3)) };
      const size = cornerSize(out);
      const least = (key: string, corners: number) => ({ [key]: Math.max(numberIn(v, key), +(corners * size + LEAST_SIDE).toFixed(3)) });
      return { ...out, ...least('width', shape === 'both' ? 2 : 1), ...least('long', 1), ...(shape === 'both' && least('longRight', 1)) };
    },
    ...(shape === 'corner' && { seenFrom: (v) => (v.side === 'left' ? 'right' : 'left') }),
    size: (v) => ({ width: numberIn(v, 'width'), depth: bentWalls ? long(v) : numberIn(v, 'depth'), height: highest(parts(v)) }),
    parts,
    rise: (v, to) => (v.closed ? [...legs(v).flatMap((l) => placed(closing(v, l, to), l.put)), ...inCorners(v, () => (overCorner(v) === 'empty' ? [] : bent(cornerSize(v), numberIn(v, 'upperDepth'), [heights(v).top, to], colorIn(v, 'upperFront'))))] : []),
  };
}

/** All of a model that one can walk around: a worktop over sections in front, and what is chosen behind them. */
export function island(): Omit<Model, 'id' | 'category' | 'label'> {
  // What needs a wall behind it, or stands without a worktop, is not for here.
  const rows: Rows = { lower: LOWER.filter((k) => !k.bare), upper: [], tall: [] };
  const isBehind = (v: FurnitureValues, what: string) => v.behind === what;
  const hasSeats = (v: FurnitureValues) => isBehind(v, 'seats') || v.seatsLeft === true || v.seatsRight === true;
  /** From an end of the worktop to the sections: room for seats and a panel, or the worktop that goes down there. */
  const inset = (v: FurnitureValues, seats: unknown) => (seats ? numberIn(v, 'overhang') + FACE : v.ends ? numberIn(v, 'thick') : 0);
  /** Where the sections are, from left to right. */
  const reach = (v: FurnitureValues): Across => [inset(v, v.seatsLeft) - numberIn(v, 'width') / 2, numberIn(v, 'width') / 2 - inset(v, v.seatsRight)];
  /** From its middle to the backs of the sections in front. */
  const back = (v: FurnitureValues) => (isBehind(v, 'units') ? 0 : numberIn(v, 'depth') / 2 - (isBehind(v, 'seats') ? numberIn(v, 'overhang') : FACE) - FACE);
  const inner = (v: FurnitureValues) => reach(v)[1] - reach(v)[0];
  const row = (v: FurnitureValues, key: string): { parts: Part[]; laid: Laid; cuts: Hole[]; heat: Pt[] } => {
    const laid = layRun(runIn(v, key), rows, inner(v));
    const space = lowerSpace(v, numberIn(v, 'depth') / 2 + back(v));
    const rest = space([inner(v) - laid.free, inner(v)]);
    return { laid, cuts: cutsIn(laid, space), heat: laid.units.flatMap((u) => madeOf('lower', u.unit).heat?.(space(u.x)) ?? []), parts: [...laid.units.flatMap((u) => madeOf('lower', u.unit).parts(space(u.x), valuesOf(u))), ...plinthOf(rest.x, rest.d), ...face(rest, rest.x, rest.z)] };
  };
  /** From where a side is by itself to where it is in all of it. */
  const putMain = (v: FurnitureValues) => ({ x, y }: Pt): Pt => ({ x: x + reach(v)[0], y: y - back(v) });
  const putRear = (v: FurnitureValues) => ({ x, y }: Pt): Pt => ({ x: reach(v)[1] - x, y: -y });
  const hobs = (v: FurnitureValues): Pt[] => [...row(v, 'main').heat.map(putMain(v)), ...(isBehind(v, 'units') ? row(v, 'rear').heat.map(putRear(v)) : [])];
  const hoods = (v: FurnitureValues) => (v.hood ? hobs(v) : []);
  const hasHood = (v: FurnitureValues) => hoods(v).length > 0;
  const side = (key: string, label: string, start: Run): Field => ({
    key, label, kind: 'run', start, rows,
    view(v) {
      const deck = numberIn(v, 'height');
      const { laid, parts } = row(v, key);
      return { length: inner(v), laid, parts: [...parts, ...solid([0, inner(v), 0, numberIn(v, 'depth') / 2 + back(v), deck - numberIn(v, 'thick'), deck], colorIn(v, 'top'))], z: { lower: [0, deck], upper: [0, deck], tall: [0, deck] } };
    },
  });
  const parts = (v: FurnitureValues): Part[] => {
    const [w, d, h, from] = [numberIn(v, 'width') / 2, numberIn(v, 'depth') / 2, numberIn(v, 'height'), back(v)];
    const [[left, right], under, top] = [reach(v), h - numberIn(v, 'thick'), colorIn(v, 'top')];
    const [rear, near] = [isBehind(v, 'units') ? EDGE - FACE - d : -from - FACE, d - EDGE + FACE];
    const cuts = [...row(v, 'main').cuts.map(([a, b, c, e]): Hole => [a + left, b + left, c - from, e - from]), ...(isBehind(v, 'units') ? row(v, 'rear').cuts.map(([a, b, c, e]): Hole => [right - b, right - a, -e, -c]) : [])];
    return [
      ...placed(row(v, 'main').parts, putMain(v)),
      ...(isBehind(v, 'units') ? placed(row(v, 'rear').parts, putRear(v)) : solid([left, right, -from - FACE, -from, 0, under], colorIn(v, 'front'))),
      ...([[v.seatsLeft, left - FACE, left, -w, left], [v.seatsRight, right, right + FACE, right, w]] as const).flatMap(([seats, a, b, p, q]) =>
        (seats ? solid([a, b, rear, near, 0, under], colorIn(v, 'front')) : v.ends ? solid([p, q, -d, d, 0, under], top) : [])),
      holed([-w, w, -d, d, under, h], cuts, top, 'body'),
    ];
  };
  return {
    anchor: 'middle',
    pull: { x: 'width', y: 'depth' },
    fields: [
      side('main', 'Front', [{ lower: [unit('drawers'), unit('doors'), unit('drawers')], upper: [] }]),
      { ...side('rear', 'Behind', [{ lower: [unit('doors'), unit('shelves', 0.6), unit('doors')], upper: [] }]), when: (v) => isBehind(v, 'units') },
      { key: 'behind', label: 'Behind it', kind: 'choice', options: [{ value: 'panel', label: 'Panel' }, { value: 'units', label: 'Sections' }, { value: 'seats', label: 'Seats' }], start: 'seats' },
      { key: 'seatsLeft', label: 'Seats at the left end', title: 'As seen from in front of it', kind: 'toggle', start: false },
      { key: 'seatsRight', label: 'Seats at the right end', title: 'As seen from in front of it', kind: 'toggle', start: false },
      { ...length('overhang', 'Worktop over the seats', [0.2, 0.5], 0.3), when: hasSeats },
      { key: 'hood', label: 'Hood over the hob', title: 'Hangs from the ceiling', kind: 'toggle', start: false, when: (v) => hobs(v).length > 0 },
      { ...length('hoodWidth', 'Width of the hood', [0.5, 1.5], 0.9), when: hasHood },
      { ...length('hoodGap', 'Worktop to hood', [0.5, 1.2], 0.7), when: hasHood },
      length('width', 'Width', [0.6, 6], 2), length('depth', 'Depth', [0.6, 1.8], 1), ...WORKTOP,
      { key: 'ends', label: 'Worktop goes down to the floor at ends without seats', kind: 'toggle', start: false, when: (v) => !(v.seatsLeft && v.seatsRight) }, HANDLES, ...LOOKS,
    ],
    settle: (v) => ({ ...v, width: Math.max(numberIn(v, 'width'), +(inset(v, v.seatsLeft) + inset(v, v.seatsRight) + 0.4).toFixed(3)), depth: Math.max(numberIn(v, 'depth'), isBehind(v, 'units') ? 1.1 : isBehind(v, 'seats') ? +(numberIn(v, 'overhang') + 0.55).toFixed(3) : 0) }),
    size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: highest(parts(v)) }),
    parts,
    rise: (v, to) => hoods(v).flatMap((p) => hangingHood(p, numberIn(v, 'hoodWidth'), [numberIn(v, 'height') + numberIn(v, 'hoodGap'), to])),
    begin: (v) => (hasHood(v) ? numberIn(v, 'hoodGap') + 0.5 : undefined),
    marks: (v) => hoods(v).map((p) => ({ outline: hoodOutline(p, numberIn(v, 'hoodWidth')), plan: 'under' })),
  };
}
const highest = (parts: Part[]) => Math.max(...parts.map((p) => p.rings[p.rings.length - 1].z));
