import { ARM, arm, BACK, box, countOf, cushion, ENDS, FRAME, legs, LONG, LOOK, numberIn, onSide, plinth, row, SEAT, seatsIn, settle, shade, SHAPE, SIDE, sizes, sizeWithLong, WIDTH, type FurnitureValues, type Model } from '../../kit';

/** From one armrest to the other, with the chaise on the left up to inner: as wide as a seat and a bit, but not most of the sofa. */
function between(v: FurnitureValues) {
  const [w, end] = [numberIn(v, 'width'), v.arms ? ARM : 0];
  const [from, to] = [-w / 2 + end, w / 2 - end];
  return { from, to, inner: from + Math.min(0.9, (to - from) * 0.45) };
}
const room = (v: FurnitureValues) => between(v).to - between(v).inner;
const SEATS = seatsIn('seats', 'Seats beside the chaise', 6, room);

const model: Model = {
  id: 'sofa-chaise',
  category: 'sofa',
  label: 'With chaise',
  anchor: 'back',
  pull: { x: 'width', y: 'long' },
  fields: [WIDTH([1.8, 4.5], 2.6), SEATS, LONG('Length of the chaise', 1.6), SIDE('Side of the chaise'), ...SHAPE, ENDS, ...LOOK],
  settle,
  seenFrom: (v) => (v.side === 'left' ? 'right' : 'left'),
  size: sizeWithLong,
  facts: (v) => [{ label: 'Width of a seat', meters: room(v) / countOf(SEATS, v) }],
  parts(v) {
    const s = sizes(v);
    const { w, d, h, low, fabric } = s;
    const long = numberIn(v, 'long');
    const x0 = -w / 2;
    const { from, to, inner } = between(v);
    const dark = shade(fabric);
    return onSide(v, [
      ...plinth(v, x0, w / 2, 0, d),
      ...plinth(v, from, inner, d - 0.06, long),
      box([from, to, 0, d, low, SEAT.from], dark, 'body'),
      box([from, inner, d, long, low, SEAT.from], dark, 'body'),
      box([from, to, 0, FRAME, SEAT.from, h], dark, 'line'),
      cushion([from, inner, FRAME + BACK * 0.6, long, SEAT.from, SEAT.to], fabric, 'line'),
      cushion([from, inner, FRAME, FRAME + BACK, SEAT.to - 0.02, h - 0.02], fabric, 'line', 0.05),
      ...row(s, inner, to, countOf(SEATS, v)),
      ...(v.arms ? [arm(s, x0, from, 0, d), arm(s, to, w / 2, 0, d)] : []),
      ...legs(v, [[x0 + 0.07, 0.07], [w / 2 - 0.07, 0.07], [w / 2 - 0.07, d - 0.07], [from + 0.07, long - 0.07], [inner - 0.07, long - 0.07]]),
    ]);
  },
};

export default model;
