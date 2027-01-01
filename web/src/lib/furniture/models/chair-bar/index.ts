import { box, colorIn, cushion, length, numberIn, type FurnitureValues, type Model } from '../../kit';

const LEG = 0.025;
/** How high its back is, above the seat. */
const BACK = 0.25;
/** Where the feet go: this far below the seat. */
const FEET = 0.42;
const height = (v: FurnitureValues) => numberIn(v, 'seat') + (v.back ? BACK : 0);

const model: Model = {
  id: 'chair-bar',
  category: 'chair',
  label: 'Bar stool',
  anchor: 'back',
  fields: [
    length('width', 'Width', [0.32, 0.55], 0.4), length('depth', 'Depth', [0.32, 0.55], 0.4),
    { key: 'seat', label: 'Height of the seat', title: '65 cm for a counter in the kitchen, 75 cm for a bar', kind: 'length', range: [0.55, 0.85], step: 0.01, start: 0.65 },
    { key: 'back', label: 'With a back', kind: 'toggle', start: true },
    { key: 'fabric', label: 'Color of the seat', kind: 'color', start: '#8c9496' },
    { key: 'legColor', label: 'Color of the frame', kind: 'color', start: '#3a3d3f' },
  ],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: height(v) }),
  parts(v) {
    const [w, d, seat] = ['width', 'depth', 'seat'].map((key) => numberIn(v, key));
    const [fabric, frame] = [colorIn(v, 'fabric'), colorIn(v, 'legColor')];
    const under = seat - 0.06;
    const [x, near, far] = [w / 2 - 0.03, 0.03, d - 0.03];
    const feet = seat - FEET;
    return [
      ...[-x, x - LEG].flatMap((a) => [near, far - LEG].map((b) => box([a, a + LEG, b, b + LEG, 0, under], frame))),
      ...[near, far - LEG].map((b) => box([-x + LEG, x - LEG, b + 0.003, b + LEG - 0.003, feet, feet + 0.02], frame)),
      ...[-x, x - LEG].map((a) => box([a + 0.003, a + LEG - 0.003, near + LEG, far - LEG, feet, feet + 0.02], frame)),
      cushion([-w / 2, w / 2, 0, d, under, seat], fabric, 'body', 0.025),
      ...(v.back ? [cushion([-w / 2 + 0.01, w / 2 - 0.01, 0.005, 0.05, seat - 0.02, seat + BACK], fabric, 'line', 0.02)] : []),
    ];
  },
};

export default model;
