import type { FurnitureCategory, FurnitureValues, Pt, Run } from '../../../types';
import type { Part } from './pieces';
import { soundRun, type Rows, type RunView } from './runs';

/** What can be set for a model. key: where it is in the values of a type. when: whether it matters, with the other values as they are. */
export type Field = { key: string; label: string; title?: string; when?: (v: FurnitureValues) => boolean } & (
  | { kind: 'length'; range: readonly [number, number]; step: number; start: number }
  | { kind: 'inches'; range: readonly [number, number]; start: number }
  // auto: how many there are while that is not set, which is when the value is AUTO.
  | { kind: 'count'; range: readonly [number, number]; start: number; auto?: (v: FurnitureValues) => number }
  | { kind: 'choice'; options: readonly { value: string; label: string }[]; start: string }
  | { kind: 'toggle'; start: boolean }
  | { kind: 'color'; start: string }
  // Sections side by side. rows: what there can be in each row. view: that side from in front, with x from its left end.
  | { kind: 'run'; start: Run; rows: Rows; view: (v: FurnitureValues) => RunView }
);
export type CountField = Extract<Field, { kind: 'count' }>;
export type RunField = Extract<Field, { kind: 'run' }>;
export const AUTO = 0;
/** In meters. */
export interface Size {
  width: number;
  depth: number;
  height: number;
}
/** Something that is only on the plan. free: space that should stay empty. */
export interface Mark {
  outline: Pt[];
  plan: NonNullable<Part['plan']> | 'free';
}
export interface Pull {
  x: string;
  y: string;
}
export interface Model {
  id: string;
  category: FurnitureCategory;
  label: string;
  fields: readonly Field[];
  size: (v: FurnitureValues) => Size;
  /** All of it, in 3D and on the plan alike. y is 0 at its back, or in its middle when that is its anchor. */
  parts: (v: FurnitureValues) => Part[];
  /** What goes on from its top up to the ceiling, which is this high above its underside: not part of its size. */
  rise?: (v: FurnitureValues, to: number) => Part[];
  /** How much of that pictures show, when it is more than a little. */
  begin?: (v: FurnitureValues) => number | undefined;
  /** From which side pictures show it best: from the left without it. */
  seenFrom?: (v: FurnitureValues) => 'left' | 'right';
  /** What the plan shows besides its parts. */
  marks?: (v: FurnitureValues) => Mark[];
  /** The point that stays where it is when its size changes: a sofa stays against its wall, a table around its middle. */
  anchor: 'back' | 'middle';
  /** As wide from every direction, so that it goes as close to a wall at any angle. */
  round?: boolean;
  /** Hangs on a wall. */
  mounted?: boolean;
  /** How far its underside is from the floor, unless that is set. Without it, it always stands on the floor. */
  lift?: (v: FurnitureValues) => number;
  /** Needs a socket. */
  power?: boolean;
  /** Which values its sides change when they are dragged. */
  pull?: Pull | ((v: FurnitureValues) => Pull);
  /** What follows from the values and is good to know, such as how wide a seat is. */
  facts?: (v: FurnitureValues) => { label: string; meters: number }[];
  /** Brings values in line that depend on each other. */
  settle?: (v: FurnitureValues) => FurnitureValues;
}

export const numberIn = (v: FurnitureValues, key: string) => v[key] as number;
export const colorIn = (v: FurnitureValues, key: string) => v[key] as string;
const within = ([least, most]: readonly [number, number], x: number) => Math.min(most, Math.max(least, x));
/** How many there are, whether that is set or not. */
export const countOf = (f: CountField, v: FurnitureValues) => (f.auto && v[f.key] === AUTO ? within(f.range, Math.round(f.auto(v))) : numberIn(v, f.key));
const startOf = (fields: readonly Field[]): FurnitureValues => Object.fromEntries(fields.map((f) => [f.key, f.start]));
function fits(f: Field, x: unknown): boolean {
  if (f.kind === 'choice') return f.options.some((o) => o.value === x);
  if (f.kind === 'toggle') return typeof x === 'boolean';
  if (f.kind === 'color') return typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
  return typeof x === 'number' && Number.isFinite(x);
}
/** Values that the model can be made with: what is missing or makes no sense is as usual, and numbers are brought into their range. */
export function valuesFor(model: Model, values: FurnitureValues = {}): FurnitureValues {
  const out = soundValues(model.fields, values);
  return model.settle ? model.settle(out) : out;
}
/** The same for fields that belong to no model, such as those of a section. */
export function soundValues(fields: readonly Field[], values: FurnitureValues = {}): FurnitureValues {
  const out = startOf(fields);
  for (const f of fields) {
    const x = values[f.key];
    if (f.kind === 'run') {
      out[f.key] = soundRun(f.rows, x) ?? soundRun(f.rows, f.start)!;
      continue;
    }
    if (!fits(f, x)) continue;
    if (f.kind === 'count' && f.auto && x === AUTO) out[f.key] = AUTO;
    else out[f.key] = 'range' in f ? within(f.range, f.kind === 'count' ? Math.round(x as number) : (x as number)) : (x as string | boolean);
  }
  return out;
}
