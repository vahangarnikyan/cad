import type { FurnitureValues } from '../../../types';
import { AUTO, colorIn, countOf, numberIn, type CountField, type Field } from './model';
import { box, type Part } from './pieces';
import { split } from './upholstery';

/** What cupboards have in common, whether they stand or hang. */
export const BOARD = 0.02;
/** Between two doors or drawers. */
const GAP = 0.008;
/** A section is about this wide. */
const WIDE = 0.5;

export const SECTIONS: CountField = { key: 'sections', label: 'Sections', title: 'Side by side', kind: 'count', range: [1, 7], start: AUTO, auto: (v) => numberIn(v, 'width') / WIDE };
export const FRONTS: Field = { key: 'fronts', label: 'Fronts', kind: 'choice', options: [{ value: 'doors', label: 'Doors' }, { value: 'drawers', label: 'Drawers' }], start: 'doors' };
export const CABINET_COLOR: Field = { key: 'body', label: 'Color of the cabinet', kind: 'color', start: '#a9825a' };
export const FRONT_COLOR: Field = { key: 'front', label: 'Color of the fronts', kind: 'color', start: '#4b5154' };
export const sectionFacts = (v: FurnitureValues) => [{ label: 'Width of a section', meters: numberIn(v, 'width') / countOf(SECTIONS, v) }];
/** All of its sides are closed. low: where its underside is, and high: its top. */
export function closedCabinet(v: FurnitureValues, low: number, high: number): Part[] {
  const [w, d, body] = [numberIn(v, 'width'), numberIn(v, 'depth'), colorIn(v, 'body')];
  const rows = v.fronts === 'drawers' ? 2 : 1;
  return [
    box([-w / 2, w / 2, 0, d, high - BOARD, high], body, 'body'),
    box([-w / 2, w / 2, 0, d - BOARD, low, high - BOARD], body),
    ...split(-w / 2, w / 2, countOf(SECTIONS, v)).flatMap(([a, b]) =>
      split(low, high - BOARD, rows).map(([from, to], i) => box([a + GAP / 2, b - GAP / 2, d - BOARD + 0.001, d - 0.001, from + GAP / 2, to - GAP / 2], colorIn(v, 'front'), i ? undefined : 'line'))),
  ];
}
