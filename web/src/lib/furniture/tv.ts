import type { FurnitureValues } from '../../types';
import { colorIn, numberIn, type Field, type Model } from './model';
import { box, post, ellipse, type Part } from './pieces';

/** Around the picture. */
const EDGE = 0.008;
const PANEL = 0.035;
const SCREEN = '#0c0f12';
/** The middle of the picture is about as high as the eyes of somebody who sits. */
const MIDDLE = 1.15;
const FOOT = 0.06;

const DIAGONAL: Field = { key: 'diagonal', label: 'Diagonal', kind: 'inches', range: [32, 98], start: 55 };
const FRAME: Field = { key: 'frame', label: 'Color of the frame', kind: 'color', start: '#24282b' };
/** The set without what it stands on: 16 to 9. */
function panelOf(v: FurnitureValues): { w: number; h: number } {
  const inch = (numberIn(v, 'diagonal') * 0.0254) / Math.hypot(16, 9);
  return { w: inch * 16 + 2 * EDGE, h: inch * 9 + 2 * EDGE };
}
/** y: of its back; z: of its underside. */
function panel(v: FurnitureValues, y: number, z: number): Part[] {
  const { w, h } = panelOf(v);
  return [
    box([-w / 2, w / 2, y, y + PANEL - 0.002, z, z + h], colorIn(v, 'frame'), 'body'),
    box([-w / 2 + EDGE, w / 2 - EDGE, y + PANEL - 0.002, y + PANEL, z + EDGE, z + h - EDGE], SCREEN, 'line'),
  ];
}

const onWall: Model = {
  id: 'tv-wall',
  category: 'tv',
  label: 'On the wall',
  anchor: 'back',
  mounted: true,
  power: true,
  fields: [DIAGONAL, FRAME],
  lift: (v) => Math.max(0.3, MIDDLE - panelOf(v).h / 2),
  size: (v) => ({ width: panelOf(v).w, depth: 0.03 + PANEL, height: panelOf(v).h }),
  parts(v) {
    const { h } = panelOf(v);
    return [box([-0.2, 0.2, 0, 0.03, h / 2 - 0.15, h / 2 + 0.15], '#3a3d3f', 'line'), ...panel(v, 0.03, 0)];
  },
};
const FEET_DEPTH = 0.28;
const onFeet: Model = {
  id: 'tv-feet',
  category: 'tv',
  label: 'On feet',
  anchor: 'back',
  power: true,
  fields: [DIAGONAL, FRAME],
  // On a piece of furniture.
  lift: () => 0.45,
  size: (v) => ({ width: panelOf(v).w, depth: FEET_DEPTH, height: panelOf(v).h + FOOT }),
  parts(v) {
    const { w } = panelOf(v);
    const y = (FEET_DEPTH - PANEL) / 2;
    const foot = (x: number): Part[] => [
      box([x - 0.012, x + 0.012, 0, FEET_DEPTH, 0, 0.012], colorIn(v, 'frame'), 'line'),
      box([x - 0.012, x + 0.012, y, y + PANEL - 0.005, 0.012, FOOT], colorIn(v, 'frame')),
    ];
    return [...foot(-w * 0.36), ...foot(w * 0.36), ...panel(v, y, FOOT)];
  },
};
const PLATE = 0.45;
const onStand: Model = {
  id: 'tv-stand',
  category: 'tv',
  label: 'On a floor stand',
  anchor: 'back',
  power: true,
  fields: [DIAGONAL, { key: 'middle', label: 'Height of the middle', title: 'From the floor to the middle of the picture', kind: 'length', range: [0.75, 1.6], step: 0.05, start: 1.15 }, FRAME, { key: 'stand', label: 'Color of the stand', kind: 'color', start: '#3a3d3f' }],
  size: (v) => ({ width: panelOf(v).w, depth: PLATE, height: numberIn(v, 'middle') + panelOf(v).h / 2 }),
  parts(v) {
    const { w, h } = panelOf(v);
    const [middle, stand] = [numberIn(v, 'middle'), colorIn(v, 'stand')];
    const [half, y] = [Math.min(0.35, w * 0.4), PLATE / 2];
    return [
      box([-half, half, 0, PLATE, 0, 0.015], stand, 'line'),
      post(ellipse(0, y - 0.03, 0.03, 0.03, 16), 0.015, middle + 0.1, stand),
      ...panel(v, y, middle - h / 2),
    ];
  },
};

export const TVS = [onWall, onFeet, onStand];
