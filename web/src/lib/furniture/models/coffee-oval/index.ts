import { length, numberIn, oval, TABLE, TABLE_COLORS, type Model } from '../../kit';

const model: Model = {
  id: 'coffee-oval',
  category: 'coffeeTable',
  label: 'Oval',
  anchor: 'middle',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.4, 2], 1.2), length('depth', 'Depth', [0.3, 1.4], 0.65), ...TABLE, ...TABLE_COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts: (v) => oval(v, numberIn(v, 'width'), numberIn(v, 'depth')),
};

export default model;
