import { box, colorIn, DIAGONAL, ellipse, numberIn, panel, panelOf, post, SCREEN_FRAME, type Model } from '../../kit';

const PLATE = 0.45;

const model: Model = {
  id: 'tv-stand',
  category: 'tv',
  label: 'On a floor stand',
  anchor: 'back',
  power: true,
  fields: [DIAGONAL, { key: 'middle', label: 'Height of the middle', title: 'From the floor to the middle of the picture', kind: 'length', range: [0.75, 1.6], step: 0.05, start: 1.15 }, SCREEN_FRAME, { key: 'stand', label: 'Color of the stand', kind: 'color', start: '#3a3d3f' }],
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

export default model;
