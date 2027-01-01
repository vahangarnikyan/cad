import type { FurnitureValues } from '../../types';
import { colorIn, numberIn, type Field, type Model } from './model';
import { box, cushion, ellipse, mirrored, post, type Part } from './pieces';

const ARM = 0.18;
/** The upright part at the back, and the cushions before it. */
const FRAME = 0.12;
const BACK = 0.16;
const SEAT = { from: 0.26, to: 0.44 };
const ARM_TOP = 0.6;
/** How high the legs are. */
const LEGS = { none: 0.02, block: 0.06, slim: 0.14 } as const;
/** A cushion is about this wide. */
const PLACE = 0.7;

const WIDTH = (range: readonly [number, number], start: number): Field => ({ key: 'width', label: 'Width', kind: 'length', range, step: 0.05, start });
const SHAPE: Field[] = [
  { key: 'depth', label: 'Depth', title: 'From the back to the front of a seat', kind: 'length', range: [0.7, 1.2], step: 0.05, start: 0.95 },
  { key: 'height', label: 'Height', kind: 'length', range: [0.65, 1.1], step: 0.05, start: 0.85 },
];
const LOOK: Field[] = [
  { key: 'legs', label: 'Legs', kind: 'choice', options: [{ value: 'none', label: 'None' }, { value: 'block', label: 'Low' }, { value: 'slim', label: 'Slim' }], start: 'block' },
  { key: 'fabric', label: 'Color of the cover', kind: 'color', start: '#8c9496' },
  { key: 'legColor', label: 'Color of the legs', kind: 'color', start: '#3b3430', when: (v) => v.legs !== 'none' },
];
const SIDE: Field = { key: 'side', label: 'Side of the long part', title: 'As seen from in front of it', kind: 'choice', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], start: 'left' };

type Sizes = { w: number; d: number; h: number; low: number; fabric: string };
const sizes = (v: FurnitureValues): Sizes => ({ w: numberIn(v, 'width'), d: numberIn(v, 'depth'), h: numberIn(v, 'height'), low: LEGS[v.legs as keyof typeof LEGS], fabric: colorIn(v, 'fabric') });
/** A little darker, for what is under and behind the cushions. */
const shade = (color: string, by = 0.86) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) * by).toString(16).padStart(2, '0')).join('');
/** Side by side from a to b. */
const split = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n] as const);
const fitting = (length: number) => Math.max(1, Math.round(length / PLACE));
function legs(v: FurnitureValues, spots: [number, number][]): Part[] {
  const top = LEGS[v.legs as keyof typeof LEGS];
  const slim = v.legs === 'slim';
  if (v.legs === 'none') return [];
  return spots.map(([x, y]) => post(ellipse(x, y, slim ? 0.022 : 0.035, slim ? 0.022 : 0.035, 12), 0, top, colorIn(v, 'legColor'), undefined, slim ? 0.6 : 1));
}
/** With no legs there is a plinth, a little smaller than what stands on it. */
const plinth = (v: FurnitureValues, x1: number, x2: number, y1: number, y2: number): Part[] => (v.legs === 'none' ? [box([x1 + 0.03, x2 - 0.03, y1 + 0.03, y2 - 0.03, 0, LEGS.none], '#2b2b2b')] : []);
const arm = ({ h, low, fabric }: Sizes, x1: number, x2: number, y1: number, y2: number) => cushion([x1, x2, y1, y2, low, Math.min(ARM_TOP, h - 0.05)], fabric, 'body', 0.03);

// Nothing shares a side with an armrest: in 3D, that would flicker.
/** The seats before the back, between two places. */
function row({ d, h, fabric }: Sizes, from: number, to: number, seats: number): Part[] {
  return split(from, to, seats).flatMap(([a, b]) => [cushion([a, b, FRAME + BACK * 0.6, d, SEAT.from, SEAT.to], fabric, 'line'), cushion([a, b, FRAME, FRAME + BACK, SEAT.to - 0.02, h - 0.02], fabric, 'line', 0.05)]);
}

const straight: Model = {
  id: 'sofa-straight',
  category: 'sofa',
  label: 'Straight',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [
    WIDTH([1.2, 4], 2.2),
    ...SHAPE,
    { key: 'seats', label: 'Seats', kind: 'count', range: [1, 5], start: 3 },
    { key: 'arms', label: 'Armrests', title: 'As seen from in front of it', kind: 'choice', options: [{ value: 'both', label: 'Both' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'none', label: 'None' }], start: 'both' },
    ...LOOK,
  ],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const s = sizes(v);
    const { w, d, h, low, fabric } = s;
    const [left, right] = [v.arms === 'both' || v.arms === 'left', v.arms === 'both' || v.arms === 'right'];
    const [from, to] = [-w / 2 + (left ? ARM : 0), w / 2 - (right ? ARM : 0)];
    return [
      ...plinth(v, -w / 2, w / 2, 0, d),
      box([from, to, 0, d, low, SEAT.from], shade(fabric), 'body'),
      box([from, to, 0, FRAME, SEAT.from, h], shade(fabric), 'line'),
      ...row(s, from, to, numberIn(v, 'seats')),
      ...(left ? [arm(s, -w / 2, from, 0, d)] : []),
      ...(right ? [arm(s, to, w / 2, 0, d)] : []),
      ...legs(v, [[-w / 2 + 0.07, 0.07], [w / 2 - 0.07, 0.07], [-w / 2 + 0.07, d - 0.07], [w / 2 - 0.07, d - 0.07]]),
    ];
  },
};

const LONG = (start: number): Field => ({ key: 'long', label: 'Length of the long part', title: 'From the wall to its front', kind: 'length', range: [1.3, 3.5], step: 0.05, start });
const ENDS: Field = { key: 'arms', label: 'Armrests', kind: 'toggle', start: true };
const SEATS: Field = { key: 'seats', label: 'Seats beside the long part', kind: 'count', range: [1, 4], start: 2 };
/** The long part is always longer than the seats beside it are deep. */
const settle = (v: FurnitureValues): FurnitureValues => ({ ...v, long: Math.max(numberIn(v, 'long'), +(numberIn(v, 'depth') + 0.35).toFixed(3)) });
const sizeWithLong = (v: FurnitureValues) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'long'), height: numberIn(v, 'height') });
/** Made with the long part on the left. */
const onSide = (v: FurnitureValues, parts: Part[]) => (v.side === 'right' ? mirrored(parts) : parts);

const corner: Model = {
  id: 'sofa-corner',
  category: 'sofa',
  label: 'Corner',
  anchor: 'back',
  pull: { x: 'width', y: 'long' },
  fields: [WIDTH([2, 4.5], 2.8), LONG(2.2), ...SHAPE, SIDE, SEATS, ENDS, ...LOOK],
  settle,
  size: sizeWithLong,
  parts(v) {
    const s = sizes(v);
    const { w, d, h, low, fabric } = s;
    const long = numberIn(v, 'long');
    const end = v.arms ? ARM : 0;
    const [x0, inner, to] = [-w / 2, -w / 2 + d, w / 2 - end];
    const last = long - end;
    const dark = shade(fabric);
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
      ...row(s, inner, to, numberIn(v, 'seats')),
      ...split(d, last, fitting(last - d)).map(([a, b]) => cushion([x0 + FRAME + BACK * 0.6, inner, a, b, SEAT.from, SEAT.to], fabric, 'line')),
      ...split(FRAME + BACK, last, fitting(last - FRAME - BACK)).map(([a, b]) => cushion([x0 + FRAME, x0 + FRAME + BACK, a, b, SEAT.to - 0.02, h - 0.02], fabric, 'line', 0.05)),
      ...(v.arms ? [arm(s, to, w / 2, 0, d), arm(s, x0, inner, last, long)] : []),
      ...legs(v, [[x0 + 0.07, 0.07], [w / 2 - 0.07, 0.07], [w / 2 - 0.07, d - 0.07], [x0 + 0.07, long - 0.07], [inner - 0.07, long - 0.07]]),
    ]);
  },
};

const chaise: Model = {
  id: 'sofa-chaise',
  category: 'sofa',
  label: 'With chaise',
  anchor: 'back',
  pull: { x: 'width', y: 'long' },
  fields: [WIDTH([1.8, 4.5], 2.6), LONG(1.6), ...SHAPE, SIDE, SEATS, ENDS, ...LOOK],
  settle,
  size: sizeWithLong,
  parts(v) {
    const s = sizes(v);
    const { w, d, h, low, fabric } = s;
    const long = numberIn(v, 'long');
    const end = v.arms ? ARM : 0;
    const [x0, from, to] = [-w / 2, -w / 2 + end, w / 2 - end];
    /** As wide as a seat and a bit, but not most of the sofa. */
    const inner = from + Math.min(0.9, (to - from) * 0.45);
    const dark = shade(fabric);
    return onSide(v, [
      ...plinth(v, x0, w / 2, 0, d),
      ...plinth(v, from, inner, d - 0.06, long),
      box([from, to, 0, d, low, SEAT.from], dark, 'body'),
      box([from, inner, d, long, low, SEAT.from], dark, 'body'),
      box([from, to, 0, FRAME, SEAT.from, h], dark, 'line'),
      cushion([from, inner, FRAME + BACK * 0.6, long, SEAT.from, SEAT.to], fabric, 'line'),
      cushion([from, inner, FRAME, FRAME + BACK, SEAT.to - 0.02, h - 0.02], fabric, 'line', 0.05),
      ...row(s, inner, to, numberIn(v, 'seats')),
      ...(v.arms ? [arm(s, x0, from, 0, d), arm(s, to, w / 2, 0, d)] : []),
      ...legs(v, [[x0 + 0.07, 0.07], [w / 2 - 0.07, 0.07], [w / 2 - 0.07, d - 0.07], [from + 0.07, long - 0.07], [inner - 0.07, long - 0.07]]),
    ]);
  },
};

export const SOFAS = [straight, corner, chaise];
