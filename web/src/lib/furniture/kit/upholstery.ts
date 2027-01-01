import type { FurnitureValues } from '../../../types';
import { AUTO, colorIn, numberIn, type CountField, type Field } from './model';
import { box, cushion, ellipse, mirrored, post, type Part } from './pieces';

/** What sofas are made of, and anything else with cushions. */
export const ARM = 0.18;
/** The upright part at the back, and the cushions before it. */
export const FRAME = 0.12;
export const BACK = 0.16;
export const SEAT = { from: 0.26, to: 0.44 };
const ARM_TOP = 0.6;
/** How high the legs are. */
const LEGS = { none: 0.02, block: 0.06, slim: 0.14 } as const;
/** A cushion is about this wide. */
const PLACE = 0.7;

export const WIDTH = (range: readonly [number, number], start: number, label = 'Width'): Field => ({ key: 'width', label, kind: 'length', range, step: 0.05, start });
export const SHAPE: Field[] = [
  { key: 'depth', label: 'Depth', title: 'From the back to the front of a seat', kind: 'length', range: [0.7, 1.2], step: 0.05, start: 0.95 },
  { key: 'height', label: 'Height', kind: 'length', range: [0.65, 1.1], step: 0.05, start: 0.85 },
];
export const LEG_KIND: Field = { key: 'legs', label: 'Legs', kind: 'choice', options: [{ value: 'none', label: 'None' }, { value: 'block', label: 'Low' }, { value: 'slim', label: 'Slim' }], start: 'block' };
export const LEG_COLOR: Field = { key: 'legColor', label: 'Color of the legs', kind: 'color', start: '#3b3430', when: (v) => v.legs !== 'none' };
export const LOOK: Field[] = [LEG_KIND, { key: 'fabric', label: 'Color of the cover', kind: 'color', start: '#8c9496' }, LEG_COLOR];
/** How high that is when it stands on such legs. */
export const undersideOf = (v: FurnitureValues) => LEGS[v.legs as keyof typeof LEGS];

type Sizes = { w: number; d: number; h: number; low: number; fabric: string };
export const sizes = (v: FurnitureValues): Sizes => ({ w: numberIn(v, 'width'), d: numberIn(v, 'depth'), h: numberIn(v, 'height'), low: undersideOf(v), fabric: colorIn(v, 'fabric') });
/** A little darker, for what is under and behind the cushions. */
export const shade = (color: string, by = 0.86) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(color.slice(i, i + 2), 16) * by).toString(16).padStart(2, '0')).join('');
/** Side by side from a to b. */
export const split = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => [a + ((b - a) * i) / n, a + ((b - a) * (i + 1)) / n] as const);
/** Seats side by side: as many as fit in the length that there is for them, unless their number is set. */
export const seatsIn = (key: string, label: string, most: number, room: (v: FurnitureValues) => number, title?: string): CountField =>
  ({ key, label, title, kind: 'count', range: [1, most], start: AUTO, auto: (v) => room(v) / PLACE });
export function legs(v: FurnitureValues, spots: [number, number][]): Part[] {
  const top = undersideOf(v);
  const slim = v.legs === 'slim';
  if (v.legs === 'none') return [];
  return spots.map(([x, y]) => post(ellipse(x, y, slim ? 0.022 : 0.035, slim ? 0.022 : 0.035, 12), 0, top, colorIn(v, 'legColor'), undefined, slim ? 0.6 : 1));
}
/** With no legs there is a plinth, a little smaller than what stands on it. */
export const plinth = (v: FurnitureValues, x1: number, x2: number, y1: number, y2: number): Part[] => (v.legs === 'none' ? [box([x1 + 0.03, x2 - 0.03, y1 + 0.03, y2 - 0.03, 0, LEGS.none], '#2b2b2b')] : []);
export const arm = ({ h, low, fabric }: Sizes, x1: number, x2: number, y1: number, y2: number) => cushion([x1, x2, y1, y2, low, Math.min(ARM_TOP, h - 0.05)], fabric, 'body', 0.03);

// Nothing shares a side with an armrest: in 3D, that would flicker.
/** The seats before the back, between two places. */
export function row({ d, h, fabric }: Sizes, from: number, to: number, seats: number): Part[] {
  return split(from, to, seats).flatMap(([a, b]) => [cushion([a, b, FRAME + BACK * 0.6, d, SEAT.from, SEAT.to], fabric, 'line'), cushion([a, b, FRAME, FRAME + BACK, SEAT.to - 0.02, h - 0.02], fabric, 'line', 0.05)]);
}

// ---- with a part that comes forward
export const LONG = (label: string, start: number): Field => ({ key: 'long', label, title: 'From the wall to its front', kind: 'length', range: [1.3, 3.5], step: 0.05, start });
export const SIDE = (label: string): Field => ({ key: 'side', label, title: 'As seen from in front of it', kind: 'choice', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }], start: 'left' });
export const ENDS: Field = { key: 'arms', label: 'Armrests', kind: 'toggle', start: true };
/** That part is always longer than the seats beside it are deep. */
export const settle = (v: FurnitureValues): FurnitureValues => ({ ...v, long: Math.max(numberIn(v, 'long'), +(numberIn(v, 'depth') + 0.35).toFixed(3)) });
export const sizeWithLong = (v: FurnitureValues) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'long'), height: numberIn(v, 'height') });
/** Made with that part on the left. */
export const onSide = (v: FurnitureValues, parts: Part[]) => (v.side === 'right' ? mirrored(parts) : parts);
