import { colorIn, cushion, ellipse, length, numberIn, post, type Model } from '../../kit';

const SEAT = { from: 0.38, to: 0.48 };
/** How thick its back is. */
const BACK = 0.09;

const model: Model = {
  id: 'chair-soft',
  category: 'chair',
  label: 'Upholstered',
  anchor: 'back',
  fields: [
    length('width', 'Width', [0.42, 0.7], 0.5), length('depth', 'Depth', [0.45, 0.7], 0.55), length('height', 'Height', [0.75, 1.15], 0.85),
    { key: 'arms', label: 'Armrests', kind: 'toggle', start: false },
    { key: 'fabric', label: 'Color of the cover', kind: 'color', start: '#8c9496' },
    { key: 'legColor', label: 'Color of the legs', kind: 'color', start: '#3b3430' },
  ],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const [w, d, h] = ['width', 'depth', 'height'].map((key) => numberIn(v, key));
    const fabric = colorIn(v, 'fabric');
    const [x, back, front] = [w / 2 - 0.05, 0.06, d - 0.05];
    return [
      ...[[-x, back], [x, back], [-x, front], [x, front]].map(([x, y]) => post(ellipse(x, y, 0.018, 0.018, 12), 0, SEAT.from + 0.02, colorIn(v, 'legColor'), undefined, 0.6)),
      cushion([-w / 2, w / 2, BACK / 2, d, SEAT.from, SEAT.to], fabric, 'body'),
      cushion([-w / 2 + 0.01, w / 2 - 0.01, 0, BACK, SEAT.from + 0.03, h], fabric, 'line', 0.03),
      ...(v.arms ? [-1, 1].map((side) => {
        const mid = side * (w / 2 - 0.035);
        return cushion([mid - 0.03, mid + 0.03, BACK / 2, d - 0.1, SEAT.to - 0.03, 0.66], fabric, 'line', 0.02);
      }) : []),
    ];
  },
};

export default model;
