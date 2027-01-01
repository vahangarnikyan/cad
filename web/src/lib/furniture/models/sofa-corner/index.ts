import { ARM, arm, BACK, box, countOf, cushion, ENDS, FRAME, legs, LONG, LOOK, numberIn, onSide, plinth, row, SEAT, seatsIn, settle, shade, SHAPE, SIDE, sizes, sizeWithLong, split, WIDTH, type FurnitureValues, type Model } from '../../kit';

/** What is left for seats on one side, without the one in the corner and the armrest at the end. */
const room = (v: FurnitureValues, side: 'width' | 'long') => numberIn(v, side) - numberIn(v, 'depth') - (v.arms ? ARM : 0);
const ALONG = seatsIn('seats', 'Seats along the wall', 6, (v) => room(v, 'width'), 'Besides the one in the corner');
const FORWARD = seatsIn('longSeats', 'Seats coming forward', 5, (v) => room(v, 'long'), 'Besides the one in the corner');

const model: Model = {
  id: 'sofa-corner',
  category: 'sofa',
  label: 'Corner',
  anchor: 'back',
  pull: { x: 'width', y: 'long' },
  fields: [WIDTH([2, 4.5], 2.8, 'Length along the wall'), ALONG, LONG('Length coming forward', 2.2), FORWARD, SIDE('Comes forward on the'), ...SHAPE, ENDS, ...LOOK],
  settle,
  seenFrom: (v) => (v.side === 'left' ? 'right' : 'left'),
  size: sizeWithLong,
  facts: (v) => [{ label: 'Seat along the wall', meters: room(v, 'width') / countOf(ALONG, v) }, { label: 'Seat coming forward', meters: room(v, 'long') / countOf(FORWARD, v) }],
  parts(v) {
    const s = sizes(v);
    const { w, d, h, low, fabric } = s;
    const long = numberIn(v, 'long');
    const end = v.arms ? ARM : 0;
    const [x0, inner, to] = [-w / 2, -w / 2 + d, w / 2 - end];
    const last = long - end;
    const dark = shade(fabric);
    const forward = split(d, last, countOf(FORWARD, v));
    return onSide(v, [
      ...plinth(v, x0, w / 2, 0, d),
      ...plinth(v, x0, inner, d - 0.06, long),
      box([x0, to, 0, d, low, SEAT.from], dark, 'body'),
      box([x0, inner, d, last, low, SEAT.from], dark, 'body'),
      box([x0, to, 0, FRAME, SEAT.from, h], dark, 'line'),
      box([x0, x0 + FRAME, FRAME, last, SEAT.from, h], dark, 'line'),
      // The seat in the corner leans on both.
      cushion([x0 + FRAME + BACK * 0.6, inner, FRAME + BACK * 0.6, d, SEAT.from, SEAT.to], fabric, 'line'),
      cushion([x0 + FRAME, inner, FRAME, FRAME + BACK, SEAT.to - 0.02, h - 0.02], fabric, 'line', 0.05),
      ...row(s, inner, to, countOf(ALONG, v)),
      ...forward.map(([a, b]) => cushion([x0 + FRAME + BACK * 0.6, inner, a, b, SEAT.from, SEAT.to], fabric, 'line')),
      ...[[FRAME + BACK, d], ...forward].map(([a, b]) => cushion([x0 + FRAME, x0 + FRAME + BACK, a, b, SEAT.to - 0.02, h - 0.02], fabric, 'line', 0.05)),
      ...(v.arms ? [arm(s, to, w / 2, 0, d), arm(s, x0, inner, last, long)] : []),
      ...legs(v, [[x0 + 0.07, 0.07], [w / 2 - 0.07, 0.07], [w / 2 - 0.07, d - 0.07], [x0 + 0.07, long - 0.07], [inner - 0.07, long - 0.07]]),
    ]);
  },
};

export default model;
