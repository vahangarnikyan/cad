import { DINING, length, numberIn, pillTable, TABLE_COLORS, type Model } from '../../kit';

const model: Model = {
  id: 'dining-round',
  category: 'diningTable',
  label: 'Round',
  anchor: 'middle',
  round: true,
  pull: { x: 'width', y: 'width' },
  fields: [length('width', 'Diameter', [0.6, 2], 1.1), ...DINING, ...TABLE_COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'width'), height: numberIn(v, 'height') }),
  parts: (v) => pillTable(v, numberIn(v, 'width'), numberIn(v, 'width'), 0.032),
};

export default model;
