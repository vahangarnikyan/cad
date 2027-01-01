import { length, numberIn, pillTable, TABLE, TABLE_COLORS, type Model } from '../../kit';

/** It was an oval at first, and projects know it by that name. */
const model: Model = {
  id: 'coffee-oval',
  category: 'coffeeTable',
  label: 'Rounded ends',
  anchor: 'middle',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.4, 2], 1.2), length('depth', 'Depth', [0.3, 1.4], 0.65), ...TABLE, ...TABLE_COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts: (v) => pillTable(v, numberIn(v, 'width'), numberIn(v, 'depth')),
};

export default model;
