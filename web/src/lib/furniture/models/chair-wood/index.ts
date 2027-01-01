import { box, colorIn, length, numberIn, type Model } from '../../kit';

/** How thick a leg is, and where the seat is. */
const LEG = 0.035;
const SEAT = { from: 0.43, to: 0.46 };
const REST = 0.66;

const model: Model = {
  id: 'chair-wood',
  category: 'chair',
  label: 'Wooden',
  anchor: 'back',
  fields: [
    length('width', 'Width', [0.38, 0.65], 0.45), length('depth', 'Depth', [0.4, 0.65], 0.5), length('height', 'Height', [0.75, 1.1], 0.85),
    { key: 'arms', label: 'Armrests', kind: 'toggle', start: false },
    { key: 'seat', label: 'Color of the seat', kind: 'color', start: '#a9825a' },
    { key: 'wood', label: 'Color of the frame', kind: 'color', start: '#a9825a' },
  ],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const [w, d, h] = ['width', 'depth', 'height'].map((key) => numberIn(v, key));
    const wood = colorIn(v, 'wood');
    const x = w / 2 - LEG;
    /** On the left and on the right. */
    const both = (make: (a: number, b: number) => ReturnType<typeof box>) => [make(-w / 2, -x), make(x, w / 2)];
    return [
      ...both((a, b) => box([a, b, 0, LEG, 0, SEAT.from], wood)),
      ...both((a, b) => box([a, b, d - LEG, d, 0, SEAT.from], wood)),
      box([-w / 2, w / 2, 0, d, SEAT.from, SEAT.to], colorIn(v, 'seat'), 'body'),
      ...both((a, b) => box([a, b, 0, LEG, SEAT.to, h], wood, 'line')),
      box([-x, x, 0.006, LEG - 0.006, h - 0.12, h - 0.01], wood, 'line'),
      box([-x, x, 0.006, LEG - 0.006, SEAT.to + 0.1, SEAT.to + 0.16], wood),
      ...(v.arms ? [...both((a, b) => box([a, b, d - 0.12, d - 0.12 + LEG, SEAT.to, REST - 0.025], wood)), ...both((a, b) => box([a, b, LEG, d - 0.06, REST - 0.025, REST], wood, 'line'))] : []),
    ];
  },
};

export default model;
