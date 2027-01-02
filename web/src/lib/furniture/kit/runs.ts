import type { Block, FurnitureValues, Run, Unit } from '../../../types';
import { soundValues, type Field } from './model';
import type { Part } from './pieces';

/** Sections side by side: how wide each of them is, and what can be done with them. Nothing here knows what they look like. */
export interface UnitKind {
  id: string;
  label: string;
  /** How wide it is to begin with; without it, it takes a share of what is left. */
  usual?: number;
  range: readonly [number, number];
  /** What can be set for it. Its width is among the values that these are asked with. */
  fields: readonly Field[];
}
export type Row = 'lower' | 'upper' | 'tall';
/** The first one of a row is what a new section is. */
export type Rows = Record<Row, readonly UnitKind[]>;
/** Which section. index: 0 for a tall one. */
export interface Place {
  block: number;
  row: Row;
  index: number;
}
export type Across = readonly [number, number];
export interface Placed extends Place {
  unit: Unit;
  x: Across;
}
/** A run with its sections where they are. spans: that of each block. free: what is left at the end. over: by how much they are too wide. */
export interface Laid {
  units: Placed[];
  spans: Across[];
  free: number;
  over: { lower: number; upper: number };
}
export interface RunView {
  length: number;
  parts: Part[];
  laid: Laid;
  /** From where to where the sections of a row go up. */
  z: Record<Row, Across>;
  /** Rows that are left out for now, and keep what was set. */
  hidden?: readonly Row[];
}

const LEAST = 0.15;
const MOST_UNITS = 24;
const TINY = 1e-6;
export const isTall = (b: Block): b is { tall: Unit } => 'tall' in b;
export const samePlace = (a: Place, b: Place) => a.block === b.block && a.row === b.row && a.index === b.index;
export const kindOf = (rows: Rows, row: Row, unit: Unit): UnitKind => rows[row].find((k) => k.id === unit.kind)!;
export const freshUnit = (kind: UnitKind): Unit => ({ kind: kind.id, ...(kind.usual && { width: kind.usual }), values: soundValues(kind.fields) as Unit['values'] });
/** Its values, along with its width as it is now. */
export const valuesOf = ({ unit, x }: Pick<Placed, 'unit' | 'x'>): FurnitureValues => ({ ...unit.values, width: x[1] - x[0] });

// ---- bringing in order
function soundUnit(kinds: readonly UnitKind[], x: unknown): Unit[] {
  if (!x || typeof x !== 'object') return [];
  const { kind: id, width, values } = x as Partial<Unit>;
  const kind = kinds.find((k) => k.id === id);
  if (!kind) return [];
  const wide = typeof width === 'number' && Number.isFinite(width) ? Math.min(kind.range[1], Math.max(kind.range[0], width)) : undefined;
  return [{ kind: kind.id, ...(wide !== undefined && { width: +wide.toFixed(4) }), values: soundValues(kind.fields, values && typeof values === 'object' ? values : {}) as Unit['values'] }];
}
/** Without what is not known, and with no two blocks beside each other that could be one. Undefined when nothing is left. */
export function soundRun(rows: Rows, run: unknown): Run | undefined {
  if (!Array.isArray(run)) return undefined;
  const list = (kinds: readonly UnitKind[], x: unknown) => (Array.isArray(x) ? x.flatMap((u) => soundUnit(kinds, u)) : []);
  const out: Run = [];
  let count = 0;
  for (const b of run as unknown[]) {
    if (!b || typeof b !== 'object') continue;
    if ('tall' in b) {
      const [tall] = soundUnit(rows.tall, b.tall);
      if (tall && count++ < MOST_UNITS) out.push({ tall });
      continue;
    }
    const { lower: below, upper: above } = b as { lower?: unknown; upper?: unknown };
    const lower = list(rows.lower, below).slice(0, Math.max(0, MOST_UNITS - count));
    if (!lower.length) continue;
    count += lower.length;
    const upper = list(rows.upper, above).slice(0, MOST_UNITS);
    const last = out[out.length - 1];
    if (last && !isTall(last)) {
      last.lower.push(...lower);
      last.upper.push(...upper);
    } else out.push({ lower, upper });
  }
  for (const b of out) if (!isTall(b) && !b.upper.length && rows.upper.length) b.upper.push(freshUnit(rows.upper[0]));
  return out.length ? out : undefined;
}

// ---- how wide they are
/** What is set comes first, and the others share the rest. What does not fit is drawn narrower. */
function share(units: { unit: Unit; kind: UnitKind }[], length: number) {
  const least = ({ kind }: { kind: UnitKind }) => Math.max(LEAST, kind.range[0]);
  const widths = units.map(({ unit }) => unit.width);
  let open = units.flatMap((_, i) => (widths[i] === undefined ? [i] : []));
  // Those that would get too little get what they need, which leaves less for the others.
  for (;;) {
    const each = (length - widths.reduce<number>((sum, w) => sum + (w ?? 0), 0)) / open.length;
    const short = open.filter((i) => each < least(units[i]));
    (short.length ? short : open).forEach((i) => (widths[i] = short.length ? least(units[i]) : each));
    if (!short.length) break;
    open = open.filter((i) => !short.includes(i));
  }
  const all = (widths as number[]).reduce((sum, w) => sum + w, 0);
  const fit = all > length + TINY ? length / all : 1;
  return { widths: (widths as number[]).map((w) => w * fit), free: all < length - TINY ? length - all : 0, over: fit < 1 ? all - length : 0 };
}
export function layRun(run: Run, rows: Rows, length: number): Laid {
  const ground = run.flatMap((b, block): (Place & { unit: Unit })[] => (isTall(b) ? [{ block, row: 'tall', index: 0, unit: b.tall }] : b.lower.map((unit, index) => ({ block, row: 'lower', index, unit }))));
  const below = share(ground.map(({ unit, row }) => ({ unit, kind: kindOf(rows, row, unit) })), length);
  const units: Placed[] = [];
  let at = 0;
  ground.forEach((g, i) => units.push({ ...g, x: [at, (at += below.widths[i])] }));
  const spans = run.map((_, block): Across => {
    const own = units.filter((u) => u.block === block);
    return [own[0].x[0], block === run.length - 1 && !isTall(run[block]) ? length : own[own.length - 1].x[1]];
  });
  let most = 0;
  run.forEach((b, block) => {
    if (isTall(b) || !b.upper.length) return;
    let [x, end] = spans[block];
    const above = share(b.upper.map((unit) => ({ unit, kind: kindOf(rows, 'upper', unit) })), end - x);
    most = Math.max(most, above.over);
    b.upper.forEach((unit, index) => units.push({ block, row: 'upper', index, unit, x: [x, (x += above.widths[index])] }));
  });
  return { units, spans, free: below.free, over: { lower: below.over, upper: most } };
}

// ---- changing them. Each gives another run, to be brought in order by the model that it is for.
const onGround = (u: Place) => u.row !== 'upper';
export const unitAt = (laid: Laid, place: Place) => laid.units.find((u) => samePlace(u, place));
/** Those that are in line with it, from left to right. */
export const inLine = (laid: Laid, place: Place) => laid.units.filter((u) => (onGround(place) ? onGround(u) : u.row === 'upper' && u.block === place.block));
/** The one beside it. by: 1 to its right, -1 to its left. */
export function beside(laid: Laid, place: Place, by: 1 | -1): Placed | undefined {
  const line = inLine(laid, place);
  return line[line.findIndex((u) => samePlace(u, place)) + by];
}
export const withUnit = (run: Run, place: Place, unit: Unit): Run =>
  run.map((b, i) => (i !== place.block ? b : isTall(b) ? { tall: unit } : { ...b, [place.row]: b[place.row as 'lower' | 'upper'].map((u, k) => (k === place.index ? unit : u)) }));
const wide = (m: number) => +m.toFixed(4);
const fixed = (unit: Unit, width: number): Unit => ({ ...unit, width: wide(width) });
const loose = ({ width: _, ...unit }: Unit): Unit => unit;

/** Puts what stands there, and what hangs above it, in blocks. What hangs over something tall is left out. */
function assemble(ground: { unit: Unit; tall: boolean; width: number }[], above: { unit: Unit; at: number }[]): Run {
  const run: Run = [];
  let [x, from] = [0, 0];
  const close = (to: number) => {
    const last = run[run.length - 1];
    if (last && !isTall(last)) last.upper.push(...above.filter((u) => u.at >= from && u.at < to).map((u) => u.unit));
  };
  for (const { unit, tall, width } of ground) {
    const last = run[run.length - 1];
    if (tall) {
      close(x);
      run.push({ tall: unit });
    } else if (last && !isTall(last)) last.lower.push(unit);
    else {
      from = x;
      run.push({ lower: [unit], upper: [] });
    }
    x += width;
  }
  close(Infinity);
  return run;
}
const groundOf = (laid: Laid) => laid.units.filter(onGround).map((u) => ({ unit: u.unit, tall: u.row === 'tall', width: u.x[1] - u.x[0], place: u as Place }));
const aboveOf = (laid: Laid) => laid.units.filter((u) => u.row === 'upper').map((u) => ({ unit: u.unit, at: (u.x[0] + u.x[1]) / 2 }));

/** Makes it something else, as wide as that usually is, or else as it was. row: lower and tall ones can become each other. */
export function changeKind(run: Run, rows: Rows, laid: Laid, place: Place, row: Row, id: string): Run {
  const was = unitAt(laid, place);
  const kind = rows[row].find((k) => k.id === id);
  if (!was || !kind || (row === 'upper') !== (place.row === 'upper')) return run;
  const fresh = freshUnit(kind);
  // What took a share goes on doing so, and so does what was only as wide as its kind usually is.
  const before = kindOf(rows, place.row, was.unit);
  if (!kind.usual && was.unit.width !== undefined && was.unit.width !== before.usual) fresh.width = was.unit.width;
  if (row === place.row) return withUnit(run, place, fresh);
  const ground = groundOf(laid).map((g) => (samePlace(g.place, place) ? { ...g, unit: fresh, tall: row === 'tall' } : g));
  const size = was.x[1] - was.x[0];
  const over = { unit: fixed(freshUnit(rows.upper[0]), fresh.width ?? size), at: (was.x[0] + was.x[1]) / 2 };
  const above = [...aboveOf(laid), ...(row === 'lower' ? [over] : [])].sort((a, b) => a.at - b.at);
  return assemble(ground, above);
}
/** Two beside each other as wide as is said, so that the others stay as they are. One that took a share goes on doing so when no other does. */
function pair(run: Run, line: Placed[], a: Placed, b: Placed, size: number): Run {
  const others = line.some((u) => u.unit.width === undefined && !samePlace(u, a) && !samePlace(u, b));
  const both = b.x[1] - a.x[0];
  const keep = others ? null : b.unit.width === undefined ? b : a.unit.width === undefined ? a : null;
  return withUnit(withUnit(run, a, a === keep ? loose(a.unit) : fixed(a.unit, size)), b, b === keep ? loose(b.unit) : fixed(b.unit, both - size));
}
/** Moves the line between one and the next to where the first is so wide. */
export function moveLine(run: Run, rows: Rows, laid: Laid, place: Place, size: number): Run {
  const [a, b] = [unitAt(laid, place), beside(laid, place, 1)];
  if (!a || !b) return run;
  const both = b.x[1] - a.x[0];
  const [ka, kb] = [kindOf(rows, a.row, a.unit), kindOf(rows, b.row, b.unit)];
  // One that takes a share may be wider than it could be set to.
  const from = Math.max(ka.range[0], b.unit.width === undefined ? 0 : both - kb.range[1]);
  const to = Math.min(both - kb.range[0], a.unit.width === undefined ? Infinity : ka.range[1]);
  return from > to ? run : pair(run, inLine(laid, place), a, b, Math.min(to, Math.max(from, size)));
}
/** null: a share of what is left. */
export function setWidth(run: Run, laid: Laid, place: Place, width: number | null): Run {
  const u = unitAt(laid, place);
  return u ? withUnit(run, place, width === null ? loose(u.unit) : fixed(u.unit, width)) : run;
}
const inserted = <T>(list: T[], at: number, x: T) => [...list.slice(0, at), x, ...list.slice(at)];
/** Puts a new one to its right, or to its left. */
export function addBeside(run: Run, rows: Rows, place: Place, by: 1 | -1): Run {
  const b = run[place.block];
  const at = place.index + (by > 0 ? 1 : 0);
  if (isTall(b)) return inserted(run, place.block + (by > 0 ? 1 : 0), { lower: [freshUnit(rows.lower[0])], upper: rows.upper.length ? [freshUnit(rows.upper[0])] : [] });
  const row = place.row as 'lower' | 'upper';
  return run.map((x) => (x === b ? { ...b, [row]: inserted(b[row], at, freshUnit(rows[row][0])) } : x));
}
export function canSplit(rows: Rows, laid: Laid, place: Place): boolean {
  const u = unitAt(laid, place);
  return !!u && u.row !== 'tall' && u.x[1] - u.x[0] >= 2 * Math.max(LEAST, kindOf(rows, u.row, u.unit).range[0]) - TINY;
}
/** Makes two of it, each half as wide. Beside an appliance or a sink comes a plain one, as there is no need for two. */
export function splitUnit(run: Run, rows: Rows, laid: Laid, place: Place): Run {
  const u = unitAt(laid, place);
  const b = run[place.block];
  if (!u || isTall(b) || !canSplit(rows, laid, place)) return run;
  const row = place.row as 'lower' | 'upper';
  const other = kindOf(rows, row, u.unit).usual ? freshUnit(rows[row][0]) : u.unit;
  const two = run.map((x) => (x === b ? { ...b, [row]: inserted(b[row], place.index + 1, other) } : x));
  const mid = (u.x[0] + u.x[1]) / 2;
  const [first, second]: Placed[] = [{ ...u, x: [u.x[0], mid] }, { ...u, unit: other, index: u.index + 1, x: [mid, u.x[1]] }];
  return pair(two, inLine(laid, place).filter((x) => x !== u), first, second, mid - u.x[0]);
}
/** The last one on the ground stays. */
export const canRemove = (laid: Laid, place: Place) => inLine(laid, place).length > 1;
export const removeUnit = (run: Run, place: Place): Run =>
  run.flatMap((b, i) => (i !== place.block ? [b] : isTall(b) ? [] : [{ ...b, [place.row]: b[place.row as 'lower' | 'upper'].filter((_, k) => k !== place.index) }])).filter((b) => isTall(b) || b.lower.length);
/** Changes places with the one beside it. What hangs over one that something tall moves past goes along with it. */
export function swap(run: Run, laid: Laid, place: Place, by: 1 | -1): Run {
  const [u, other] = [unitAt(laid, place), beside(laid, place, by)];
  if (!u || !other) return run;
  if (u.row === other.row && u.row !== 'tall') return withUnit(withUnit(run, u, other.unit), other, u.unit);
  const ground = groundOf(laid);
  const i = ground.findIndex((g) => samePlace(g.place, place));
  [ground[i], ground[i + by]] = [ground[i + by], ground[i]];
  const size = (x: Placed) => x.x[1] - x.x[0];
  const moved = [[u, by * size(other)], [other, -by * size(u)]] as const;
  const above = aboveOf(laid).map((a) => ({ ...a, at: a.at + (moved.find(([x]) => x.row === 'lower' && a.at >= x.x[0] && a.at < x.x[1])?.[1] ?? 0) }));
  return assemble(ground, above.sort((a, b) => a.at - b.at));
}
