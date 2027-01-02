import type { El, ElKind } from '../types';
import { isFree, isWireOut, socketCount } from './elements';
import type { SwitchRole } from './switches';

/**
 * The space a symbol takes up, in its own units: the origin is where it touches the wall, and x points into the room.
 * round: a circle filling the box.
 */
export interface SymbolShape {
  x: number;
  y: number;
  w: number;
  h: number;
  round?: boolean;
}

const SHAPES: Record<ElKind, SymbolShape> = {
  socket: { x: 0, y: -0.155, w: 0.2, h: 0.31 },
  light: { x: -0.12, y: -0.12, w: 0.24, h: 0.24, round: true },
  fan: { x: 0, y: -0.12, w: 0.24, h: 0.24, round: true },
  switch: { x: 0, y: -0.1875, w: 0.28, h: 0.2425 },
  local_box: { x: 0, y: -0.36, w: 0.72, h: 0.72 },
  main_box: { x: 0, y: -0.8, w: 0.6, h: 1.6 },
  riser: { x: -0.3, y: -0.3, w: 0.6, h: 0.6 },
  roller_motor: { x: 0, y: -0.16, w: 0.32, h: 0.32, round: true },
  power_entry: { x: 0, y: -0.5, w: 1, h: 1, round: true },
  generator: { x: 0, y: -0.5, w: 1, h: 1, round: true },
};

/** The loose end of a wire-out: a pigtail that leaves its circle at 45 degrees, as the cable that feeds it comes in straight or along the wall. */
const PIGTAIL = Array.from({ length: 37 }, (_, i) => {
  const [turns, length, radius] = [2.25, 0.3, 0.055];
  const t = i / 36;
  const angle = t * turns * 2 * Math.PI;
  // The first turn starts out narrow, right at the circle.
  const r = radius * Math.min(1, t * turns * 1.5);
  const [along, across] = [0.1 + length * t - r * Math.sin(angle), -r * Math.cos(angle)];
  return { x: 0.1 + (along - across) * Math.SQRT1_2, y: (along + across) * Math.SQRT1_2 };
});
export const PIGTAIL_PATH = 'M' + PIGTAIL.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' L');
/** A cable that comes out of the wall: a circle with a pigtail. */
const WIRE_OUT: SymbolShape = { x: 0, y: -0.1, w: Math.max(...PIGTAIL.map((p) => p.x)), h: 0.1 + Math.max(...PIGTAIL.map((p) => p.y)) };

/** The middle of the number of sockets in a group: beside the stem, clear of the symbol whichever way it is turned. */
export const COUNT_AT = { x: 0.24, y: 0.14, size: 0.2 };
/** The space the number takes up on every side of its middle, also when the symbol is turned. */
const countHalf = (count: number) => (count > 9 ? 0.11 : 0.075);

/** Both what can be clicked and what a highlight goes around. Two-way switches have levers on both sides. */
export function shapeOf(el: Pick<El, 'kind' | 'wireOut' | 'count'>, role?: SwitchRole): SymbolShape {
  if (isWireOut(el)) return WIRE_OUT;
  const shape = SHAPES[el.kind];
  const count = socketCount(el);
  if (el.kind === 'switch' && role && role !== 'single') return { ...shape, h: 0.375 };
  if (count > 1) return { ...shape, w: COUNT_AT.x + countHalf(count), h: COUNT_AT.y + countHalf(count) - shape.y };
  return shape;
}

/** Where the text of an element goes, upright: on its room side, or below what stands free. size: of the symbol; gap: from it to the text; font: height of the text; all in plan units. */
export function textPlace(el: Pick<El, 'kind' | 'wireOut' | 'x' | 'y' | 'rot'>, shape: SymbolShape, size: number, gap: number, font: number) {
  const angle = ((isFree(el) ? 90 : el.rot) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const away = (shape.x + shape.w) * size + gap;
  const anchor = cos > 0.5 ? 'start' : cos < -0.5 ? 'end' : 'middle';
  return { x: el.x + cos * away, y: el.y + sin * (away + font / 2), anchor } as const;
}

/** The attributes of a rect around a shape, with the same gap on every side. */
export const rectAround = ({ x, y, w, h, round }: SymbolShape, gap = 0) => ({ x: x - gap, y: y - gap, width: w + 2 * gap, height: h + 2 * gap, rx: round ? w / 2 + gap : gap });
