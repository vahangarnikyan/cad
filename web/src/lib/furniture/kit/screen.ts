import type { FurnitureValues } from '../../../types';
import { colorIn, numberIn, type Field } from './model';
import { box, type Part } from './pieces';

/** Around the picture. */
const EDGE = 0.008;
export const PANEL = 0.035;
const SCREEN = '#0c0f12';

export const DIAGONAL: Field = { key: 'diagonal', label: 'Diagonal', kind: 'inches', range: [32, 98], start: 55 };
export const SCREEN_FRAME: Field = { key: 'frame', label: 'Color of the frame', kind: 'color', start: '#24282b' };
/** The set without what it stands on: 16 to 9. */
export function panelOf(v: FurnitureValues): { w: number; h: number } {
  const inch = (numberIn(v, 'diagonal') * 0.0254) / Math.hypot(16, 9);
  return { w: inch * 16 + 2 * EDGE, h: inch * 9 + 2 * EDGE };
}
/** y: of its back; z: of its underside. */
export function panel(v: FurnitureValues, y: number, z: number): Part[] {
  const { w, h } = panelOf(v);
  return [
    box([-w / 2, w / 2, y, y + PANEL - 0.002, z, z + h], colorIn(v, 'frame'), 'body'),
    box([-w / 2 + EDGE, w / 2 - EDGE, y + PANEL - 0.002, y + PANEL, z + EDGE, z + h - EDGE], SCREEN, 'line'),
  ];
}
