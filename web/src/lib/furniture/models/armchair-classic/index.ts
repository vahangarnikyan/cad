import { ARM, arm, box, FRAME, legs, length, LOOK, numberIn, plinth, row, SEAT, shade, sizes, type Model } from '../../kit';

const model: Model = {
  id: 'armchair-classic',
  category: 'armchair',
  label: 'Classic',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.7, 1.3], 0.95), length('depth', 'Depth', [0.7, 1.1], 0.9), length('height', 'Height', [0.65, 1.15], 0.85), ...LOOK],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const s = sizes(v);
    const { w, d, h, low, fabric } = s;
    const inner = w / 2 - ARM;
    return [
      ...plinth(v, -w / 2, w / 2, 0, d),
      box([-inner, inner, 0, d, low, SEAT.from], shade(fabric), 'body'),
      box([-inner, inner, 0, FRAME, SEAT.from, h], shade(fabric), 'line'),
      ...row(s, -inner, inner, 1),
      arm(s, -w / 2, -inner, 0, d),
      arm(s, inner, w / 2, 0, d),
      ...legs(v, [[-w / 2 + 0.07, 0.07], [w / 2 - 0.07, 0.07], [-w / 2 + 0.07, d - 0.07], [w / 2 - 0.07, d - 0.07]]),
    ];
  },
};

export default model;
