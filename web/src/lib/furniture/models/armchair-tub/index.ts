import { ellipse, legs, length, LOOK, numberIn, post, SEAT, shade, sizes, type Model, type Part } from '../../kit';

/** How thick the shell is that goes around the seat. */
const SHELL = 0.11;
/** In so many steps around, and the shell goes this many to each side from the middle of the back. */
const [AROUND, SPAN] = [48, 16];

const model: Model = {
  id: 'armchair-tub',
  category: 'armchair',
  label: 'Tub',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.6, 1.1], 0.8), length('depth', 'Depth', [0.6, 1.1], 0.75), length('height', 'Height', [0.6, 0.95], 0.75), ...LOOK],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const { w, d, h, low, fabric } = sizes(v);
    const outer = ellipse(0, d / 2, w / 2, d / 2, AROUND);
    /** Up to the front, where there is no shell. inset: how much smaller. */
    const seat = (inset: number) => ellipse(0, (d + SHELL) / 2, w / 2 - SHELL - inset, (d - SHELL) / 2 - inset, AROUND);
    const inner = seat(0);
    const back = (AROUND * 3) / 4;
    const shell = Array.from({ length: 2 * SPAN }, (_, k): Part => {
      const [i, j] = [(back - SPAN + k) % AROUND, (back - SPAN + k + 1) % AROUND];
      const outline = [outer[i], outer[j], inner[j], inner[i]];
      return { rings: [{ outline, z: SEAT.from }, { outline, z: h }], color: fabric };
    });
    const at = (a: number): [number, number] => [Math.cos(a) * w * 0.34, d / 2 + Math.sin(a) * d * 0.34];
    return [
      ...(v.legs === 'none' ? [post(ellipse(0, d / 2, w / 2 - 0.03, d / 2 - 0.03, AROUND), 0, low, '#2b2b2b')] : []),
      post(outer, low, SEAT.from, shade(fabric), 'body'),
      ...shell,
      { rings: [[0.01, SEAT.from], [0, SEAT.from + 0.03], [0, SEAT.to - 0.04], [0.012, SEAT.to - 0.012], [0.04, SEAT.to]].map(([inset, z]) => ({ outline: seat(inset), z })), color: fabric, plan: 'line' },
      ...legs(v, [1, 3, 5, 7].map((i) => at((i * Math.PI) / 4))),
    ];
  },
};

export default model;
