import { ARM, arm, box, countOf, FRAME, legs, LOOK, numberIn, plinth, row, SEAT, seatsIn, shade, SHAPE, sizes, WIDTH, type FurnitureValues, type Model } from '../../kit';

/** Where the seats are, between the armrests. */
function between(v: FurnitureValues) {
  const w = numberIn(v, 'width');
  const [left, right] = [v.arms === 'both' || v.arms === 'left', v.arms === 'both' || v.arms === 'right'];
  return { left, right, from: -w / 2 + (left ? ARM : 0), to: w / 2 - (right ? ARM : 0) };
}
const room = (v: FurnitureValues) => between(v).to - between(v).from;
const SEATS = seatsIn('seats', 'Seats', 6, room);

const model: Model = {
  id: 'sofa-straight',
  category: 'sofa',
  label: 'Straight',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [
    WIDTH([1.2, 4], 2.2),
    ...SHAPE,
    SEATS,
    { key: 'arms', label: 'Armrests', title: 'As seen from in front of it', kind: 'choice', options: [{ value: 'both', label: 'Both' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'none', label: 'None' }], start: 'both' },
    ...LOOK,
  ],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  facts: (v) => [{ label: 'Width of a seat', meters: room(v) / countOf(SEATS, v) }],
  parts(v) {
    const s = sizes(v);
    const { w, d, h, low, fabric } = s;
    const { left, right, from, to } = between(v);
    return [
      ...plinth(v, -w / 2, w / 2, 0, d),
      box([from, to, 0, d, low, SEAT.from], shade(fabric), 'body'),
      box([from, to, 0, FRAME, SEAT.from, h], shade(fabric), 'line'),
      ...row(s, from, to, countOf(SEATS, v)),
      ...(left ? [arm(s, -w / 2, from, 0, d)] : []),
      ...(right ? [arm(s, to, w / 2, 0, d)] : []),
      ...legs(v, [[-w / 2 + 0.07, 0.07], [w / 2 - 0.07, 0.07], [-w / 2 + 0.07, d - 0.07], [w / 2 - 0.07, d - 0.07]]),
    ];
  },
};

export default model;
