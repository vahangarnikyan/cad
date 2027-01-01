import { DINING, length, numberIn, oval, TABLE_COLORS, type Model } from '../../kit';

const model: Model = {
  id: 'dining-oval',
  category: 'diningTable',
  label: 'Oval',
  anchor: 'middle',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [1, 3.2], 1.8), length('depth', 'Depth', [0.7, 1.4], 1), ...DINING, ...TABLE_COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts: (v) => oval(v, numberIn(v, 'width'), numberIn(v, 'depth'), 0.032),
};

export default model;
