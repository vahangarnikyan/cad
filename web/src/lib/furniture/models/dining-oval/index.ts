import { DINING, length, numberIn, pillTable, TABLE_COLORS, type Model } from '../../kit';

/** It was an oval at first, and projects know it by that name. */
const model: Model = {
  id: 'dining-oval',
  category: 'diningTable',
  label: 'Rounded ends',
  anchor: 'middle',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [1, 3.2], 1.8), length('depth', 'Depth', [0.7, 1.4], 1), ...DINING, ...TABLE_COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts: (v) => pillTable(v, numberIn(v, 'width'), numberIn(v, 'depth'), 0.032),
};

export default model;
