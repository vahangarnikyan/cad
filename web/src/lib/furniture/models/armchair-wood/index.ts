import { box, colorIn, cushion, length, numberIn, type Model } from '../../kit';

/** How thick the wood is, and how wide an armrest. */
const WOOD = 0.035;
const REST = 0.07;
const REST_TOP = 0.6;
/** Where the cushion lies. */
const SEAT = 0.28;

const model: Model = {
  id: 'armchair-wood',
  category: 'armchair',
  label: 'Wooden frame',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [
    length('width', 'Width', [0.6, 1], 0.7), length('depth', 'Depth', [0.65, 1], 0.8), length('height', 'Height', [0.7, 1.1], 0.85),
    { key: 'fabric', label: 'Color of the cushions', kind: 'color', start: '#8c9496' },
    { key: 'wood', label: 'Color of the frame', kind: 'color', start: '#a9825a' },
  ],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const [w, d, h] = ['width', 'depth', 'height'].map((key) => numberIn(v, key));
    const [fabric, wood] = [colorIn(v, 'fabric'), colorIn(v, 'wood')];
    const inner = w / 2 - REST;
    const sides = [-1, 1].flatMap((side) => {
      const mid = side * (w / 2 - REST / 2);
      const [a, b] = [mid - WOOD / 2, mid + WOOD / 2];
      return [
        box([a, b, 0.05, 0.05 + WOOD, 0, REST_TOP - 0.03], wood),
        box([a, b, d - 0.05 - WOOD, d - 0.05, 0, REST_TOP - 0.03], wood),
        box([a, b, 0.05 + WOOD, d - 0.05 - WOOD, SEAT - 0.06, SEAT], wood),
        box([mid - REST / 2, mid + REST / 2, 0, d, REST_TOP - 0.03, REST_TOP], wood, 'body'),
      ];
    });
    // From one side to the other, under the cushion and behind it.
    const across = [-(w / 2 - REST / 2 - WOOD / 2), w / 2 - REST / 2 - WOOD / 2] as const;
    return [
      ...sides,
      box([...across, d - 0.05 - WOOD, d - 0.05, SEAT - 0.06, SEAT], wood),
      box([...across, 0.05, 0.05 + WOOD, SEAT - 0.06, SEAT], wood),
      box([...across, 0.05 + WOOD, d - 0.05 - WOOD, SEAT - 0.02, SEAT], wood),
      box([-inner + 0.02, inner - 0.02, 0.05, 0.05 + WOOD, SEAT, h - 0.06], wood, 'line'),
      cushion([-inner + 0.005, inner - 0.005, 0.05 + WOOD, d - 0.02, SEAT, SEAT + 0.14], fabric, 'body'),
      cushion([-inner + 0.005, inner - 0.005, 0.05 + WOOD, 0.24, SEAT + 0.13, h], fabric, 'line', 0.05),
    ];
  },
};

export default model;
