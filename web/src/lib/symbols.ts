import type { ElKind } from '../types';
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
};

/** Both what can be clicked and what a highlight goes around. Two-way switches have levers on both sides. */
export const shapeOf = (kind: ElKind, role?: SwitchRole): SymbolShape => (kind === 'switch' && role && role !== 'single' ? { ...SHAPES.switch, h: 0.375 } : SHAPES[kind]);

/** The attributes of a rect around a shape, with the same gap on every side. */
export const rectAround = ({ x, y, w, h, round }: SymbolShape, gap = 0) => ({ x: x - gap, y: y - gap, width: w + 2 * gap, height: h + 2 * gap, rx: round ? w / 2 + gap : gap });
