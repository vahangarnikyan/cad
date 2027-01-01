import type { FurnitureValues, Pt } from '../../../types';
import { colorIn, numberIn, type Field } from './model';
import { ellipse, pill, post, type Part } from './pieces';

/** What tables have in common. */
const upright = (range: readonly [number, number], start: number): Field[] => [
  { key: 'height', label: 'Height', kind: 'length', range, step: 0.01, start },
  { key: 'top', label: 'Top thickness', kind: 'length', range: [0.01, 0.08], step: 0.005, start: 0.03 },
  { key: 'base', label: 'Stands on', kind: 'choice', options: [{ value: 'legs', label: 'Legs' }, { value: 'centre', label: 'Central base' }], start: 'legs' },
];
export const TABLE = upright([0.25, 0.6], 0.42);
/** One that people sit at on chairs. */
export const DINING = upright([0.65, 1.1], 0.75);
export const TABLE_COLORS: Field[] = [
  { key: 'topColor', label: 'Color of the top', kind: 'color', start: '#a9825a' },
  { key: 'legColor', label: 'Color of the legs or base', kind: 'color', start: '#3a3d3f' },
];
export const length = (key: string, label: string, range: readonly [number, number], start: number): Field => ({ key, label, kind: 'length', range, step: 0.05, start });

/** What the top stands on. spots: where legs go; leg: how thick they are, from their middle; shape: that of a central base. */
export function stand(v: FurnitureValues, width: number, depth: number, spots: Pt[], leg = 0.022, shape = (rx: number, ry: number) => ellipse(0, 0, rx, ry)): Part[] {
  const [under, color] = [numberIn(v, 'height') - numberIn(v, 'top'), colorIn(v, 'legColor')];
  if (v.base === 'legs') return spots.map((p) => post(ellipse(p.x, p.y, leg, leg, 12), 0, under, color, 'under', 0.65));
  const foot = [width * 0.28, depth * 0.28];
  return [post(shape(foot[0], foot[1]), 0, 0.02, color, 'under'), post(shape(foot[0] * 0.3, foot[1] * 0.3), 0.02, under, color)];
}
/** All of a table with half a circle at both ends, which is a round one when it is as wide as it is deep. */
export function pillTable(v: FurnitureValues, width: number, depth: number, leg?: number): Part[] {
  const height = numberIn(v, 'height');
  const inset = 0.225 * Math.min(width, depth);
  const [x, y] = [width / 2 - inset, depth / 2 - inset];
  return [post(pill(width / 2, depth / 2), height - numberIn(v, 'top'), height, colorIn(v, 'topColor'), 'body'), ...stand(v, width, depth, [{ x, y }, { x: -x, y }, { x: -x, y: -y }, { x, y: -y }], leg, pill)];
}
