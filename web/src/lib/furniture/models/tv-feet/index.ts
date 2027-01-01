import { box, colorIn, DIAGONAL, PANEL, panel, panelOf, SCREEN_FRAME, type Model, type Part } from '../../kit';

const FOOT = 0.06;
const FEET_DEPTH = 0.28;

const model: Model = {
  id: 'tv-feet',
  category: 'tv',
  label: 'On feet',
  anchor: 'back',
  power: true,
  fields: [DIAGONAL, SCREEN_FRAME],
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

export default model;
