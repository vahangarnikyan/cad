import { box, DIAGONAL, PANEL, panel, panelOf, SCREEN_FRAME, type Model } from '../../kit';

/** The middle of the picture is about as high as the eyes of somebody who sits. */
const MIDDLE = 1.15;

const model: Model = {
  id: 'tv-wall',
  category: 'tv',
  label: 'On the wall',
  anchor: 'back',
  mounted: true,
  power: true,
  fields: [DIAGONAL, SCREEN_FRAME],
  lift: (v) => Math.max(0.3, MIDDLE - panelOf(v).h / 2),
  size: (v) => ({ width: panelOf(v).w, depth: 0.03 + PANEL, height: panelOf(v).h }),
  parts(v) {
    const { h } = panelOf(v);
    return [box([-0.2, 0.2, 0, 0.03, h / 2 - 0.15, h / 2 + 0.15], '#3a3d3f', 'line'), ...panel(v, 0.03, 0)];
  },
};

export default model;
