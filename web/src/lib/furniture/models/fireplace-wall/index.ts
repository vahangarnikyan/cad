import { colorIn, hearth, length, numberIn, type Model } from '../../kit';

const EDGE = 0.05;

const model: Model = {
  id: 'fireplace-wall',
  category: 'fireplace',
  label: 'On the wall',
  anchor: 'back',
  mounted: true,
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.6, 2.2], 1.2), length('depth', 'Depth', [0.1, 0.4], 0.2), length('height', 'Height', [0.35, 0.9], 0.5), { key: 'body', label: 'Color of the frame', kind: 'color', start: '#2f3335' }],
  lift: () => 0.5,
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const [w, d, h] = ['width', 'depth', 'height'].map((key) => numberIn(v, key));
    return hearth({ x: [-w / 2, w / 2], y: [0, d], z: [0, h], open: { x: [-w / 2 + EDGE, w / 2 - EDGE], z: [EDGE, h - EDGE] } }, colorIn(v, 'body'), 'body');
  },
};

export default model;
