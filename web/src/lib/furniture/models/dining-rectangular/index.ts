import { box, colorIn, DINING, length, numberIn, stand, TABLE_COLORS, type Model } from '../../kit';

const LEG = 0.06;

const model: Model = {
  id: 'dining-rectangular',
  category: 'diningTable',
  label: 'Rectangular',
  anchor: 'middle',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.6, 3.2], 1.6), length('depth', 'Depth', [0.6, 1.4], 0.9), ...DINING, ...TABLE_COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const [w, d, h, t] = ['width', 'depth', 'height', 'top'].map((key) => numberIn(v, key));
    const [x, y] = [w / 2 - LEG / 2 - 0.02, d / 2 - LEG / 2 - 0.02];
    const legs = [[-x, -y], [x, -y], [x, y], [-x, y]].map(([x, y]) => box([x - LEG / 2, x + LEG / 2, y - LEG / 2, y + LEG / 2, 0, h - t], colorIn(v, 'legColor'), 'under'));
    return [box([-w / 2, w / 2, -d / 2, d / 2, h - t, h], colorIn(v, 'topColor'), 'body'), ...(v.base === 'legs' ? legs : stand(v, w, d, []))];
  },
};

export default model;
