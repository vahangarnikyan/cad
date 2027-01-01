import type { FurnitureCategory, FurnitureValues } from '../../types';
import type { Part } from './pieces';

/** What can be set for a model. key: where it is in the values of a type. when: whether it matters, with the other values as they are. */
export type Field = { key: string; label: string; title?: string; when?: (v: FurnitureValues) => boolean } & (
  | { kind: 'length'; range: readonly [number, number]; step: number; start: number }
  | { kind: 'inches'; range: readonly [number, number]; start: number }
  | { kind: 'count'; range: readonly [number, number]; start: number }
  | { kind: 'choice'; options: readonly { value: string; label: string }[]; start: string }
  | { kind: 'toggle'; start: boolean }
  | { kind: 'color'; start: string }
);
/** In meters. */
export interface Size {
  width: number;
  depth: number;
  height: number;
}
export interface Model {
  id: string;
  category: FurnitureCategory;
  label: string;
  fields: readonly Field[];
  size: (v: FurnitureValues) => Size;
  /** All of it, in 3D and on the plan alike. y is 0 at its back, or in its middle when that is its anchor. */
  parts: (v: FurnitureValues) => Part[];
  /** The point that stays where it is when its size changes: a sofa stays against its wall, a table around its middle. */
  anchor: 'back' | 'middle';
  /** Hangs on a wall. */
  mounted?: boolean;
  /** How far its underside is from the floor, unless that is set. Without it, it always stands on the floor. */
  lift?: (v: FurnitureValues) => number;
  /** Needs a socket. */
  power?: boolean;
  /** Which values its sides change when they are dragged. */
  pull?: { x: string; y: string };
  /** Brings values in line that depend on each other. */
  settle?: (v: FurnitureValues) => FurnitureValues;
}

export const numberIn = (v: FurnitureValues, key: string) => v[key] as number;
export const colorIn = (v: FurnitureValues, key: string) => v[key] as string;
const startOf = (fields: readonly Field[]): FurnitureValues => Object.fromEntries(fields.map((f) => [f.key, f.start]));
function fits(f: Field, x: unknown): boolean {
  if (f.kind === 'choice') return f.options.some((o) => o.value === x);
  if (f.kind === 'toggle') return typeof x === 'boolean';
  if (f.kind === 'color') return typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
  return typeof x === 'number' && Number.isFinite(x);
}
/** Values that the model can be made with: what is missing or makes no sense is as usual, and numbers are brought into their range. */
export function valuesFor(model: Model, values: FurnitureValues = {}): FurnitureValues {
  const out = startOf(model.fields);
  for (const f of model.fields) {
    const x = values[f.key];
    if (!fits(f, x)) continue;
    out[f.key] = 'range' in f ? Math.min(f.range[1], Math.max(f.range[0], f.kind === 'count' ? Math.round(x as number) : (x as number))) : x;
  }
  return model.settle ? model.settle(out) : out;
}
