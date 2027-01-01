import type { FurnitureValues, Pt } from '../../types';
import { colorIn, numberIn, type Field, type Model } from './model';
import { box, ellipse, post, type Part } from './pieces';

const COMMON: Field[] = [
  { key: 'height', label: 'Height', kind: 'length', range: [0.25, 0.6], step: 0.01, start: 0.42 },
  { key: 'top', label: 'Top thickness', kind: 'length', range: [0.01, 0.08], step: 0.005, start: 0.03 },
  { key: 'base', label: 'Stands on', kind: 'choice', options: [{ value: 'legs', label: 'Legs' }, { value: 'centre', label: 'Central base' }], start: 'legs' },
];
const COLORS: Field[] = [
  { key: 'topColor', label: 'Color of the top', kind: 'color', start: '#a9825a' },
  { key: 'legColor', label: 'Color of the legs or base', kind: 'color', start: '#3a3d3f' },
];
const length = (key: string, label: string, range: readonly [number, number], start: number): Field => ({ key, label, kind: 'length', range, step: 0.05, start });

/** What the top stands on. spots: where legs go. */
function stand(v: FurnitureValues, width: number, depth: number, spots: Pt[]): Part[] {
  const [under, color] = [numberIn(v, 'height') - numberIn(v, 'top'), colorIn(v, 'legColor')];
  if (v.base === 'legs') return spots.map((p) => post(ellipse(p.x, p.y, 0.022, 0.022, 12), 0, under, color, 'under', 0.65));
  const foot = [width * 0.28, depth * 0.28];
  return [post(ellipse(0, 0, foot[0], foot[1]), 0, 0.02, color, 'under'), post(ellipse(0, 0, foot[0] * 0.3, foot[1] * 0.3, 24), 0.02, under, color)];
}
/** Of an oval, a round one being as wide as it is deep. */
function oval(v: FurnitureValues, width: number, depth: number): Part[] {
  const height = numberIn(v, 'height');
  const at = (a: number) => ({ x: Math.cos(a) * (width / 2) * 0.78, y: Math.sin(a) * (depth / 2) * 0.78 });
  return [post(ellipse(0, 0, width / 2, depth / 2), height - numberIn(v, 'top'), height, colorIn(v, 'topColor'), 'body'), ...stand(v, width, depth, [1, 3, 5, 7].map((i) => at((i * Math.PI) / 4)))];
}

const rectangular: Model = {
  id: 'coffee-rectangular',
  category: 'coffeeTable',
  label: 'Rectangular',
  anchor: 'middle',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.4, 2], 1.1), length('depth', 'Depth', [0.3, 1.4], 0.6), ...COMMON, { key: 'shelf', label: 'Shelf below', kind: 'toggle', start: false, when: (v) => v.base === 'legs' }, ...COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const [w, d, h, t] = ['width', 'depth', 'height', 'top'].map((key) => numberIn(v, key));
    const [x, y] = [w / 2 - 0.05, d / 2 - 0.05];
    return [
      box([-w / 2, w / 2, -d / 2, d / 2, h - t, h], colorIn(v, 'topColor'), 'body'),
      ...stand(v, w, d, [[-x, -y], [x, -y], [x, y], [-x, y]].map(([x, y]) => ({ x, y }))),
      ...(v.shelf && v.base === 'legs' ? [box([-x, x, -y, y, h * 0.3, h * 0.3 + 0.015], colorIn(v, 'topColor'), 'under')] : []),
    ];
  },
};
const round: Model = {
  id: 'coffee-round',
  category: 'coffeeTable',
  label: 'Round',
  anchor: 'middle',
  pull: { x: 'width', y: 'width' },
  fields: [length('width', 'Diameter', [0.3, 1.5], 0.8), ...COMMON, ...COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'width'), height: numberIn(v, 'height') }),
  parts: (v) => oval(v, numberIn(v, 'width'), numberIn(v, 'width')),
};
const ovalTable: Model = {
  id: 'coffee-oval',
  category: 'coffeeTable',
  label: 'Oval',
  anchor: 'middle',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.4, 2], 1.2), length('depth', 'Depth', [0.3, 1.4], 0.65), ...COMMON, ...COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts: (v) => oval(v, numberIn(v, 'width'), numberIn(v, 'depth')),
};

export const COFFEE_TABLES = [rectangular, round, ovalTable];
