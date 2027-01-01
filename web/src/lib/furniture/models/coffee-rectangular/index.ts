import { box, colorIn, length, numberIn, stand, TABLE, TABLE_COLORS, type Model } from '../../kit';

const model: Model = {
  id: 'coffee-rectangular',
  category: 'coffeeTable',
  label: 'Rectangular',
  anchor: 'middle',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.4, 2], 1.1), length('depth', 'Depth', [0.3, 1.4], 0.6), ...TABLE, { key: 'shelf', label: 'Shelf below', kind: 'toggle', start: false, when: (v) => v.base === 'legs' }, ...TABLE_COLORS],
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

export default model;
