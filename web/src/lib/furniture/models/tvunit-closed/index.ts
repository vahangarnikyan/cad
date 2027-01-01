import { CABINET_COLOR, closedCabinet, FRONT_COLOR, FRONTS, LEG_COLOR, LEG_KIND, legs, length, numberIn, plinth, SECTIONS, sectionFacts, undersideOf, type Model } from '../../kit';

const model: Model = {
  id: 'tvunit-closed',
  category: 'tvUnit',
  label: 'Closed',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.6, 3.5], 1.6), length('depth', 'Depth', [0.3, 0.6], 0.4), length('height', 'Height', [0.3, 0.8], 0.45), SECTIONS, FRONTS, LEG_KIND, CABINET_COLOR, FRONT_COLOR, LEG_COLOR],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  facts: sectionFacts,
  parts(v) {
    const [w, d] = [numberIn(v, 'width'), numberIn(v, 'depth')];
    const [x, y] = [w / 2 - 0.06, d - 0.06];
    return [...plinth(v, -w / 2, w / 2, 0, d), ...closedCabinet(v, undersideOf(v), numberIn(v, 'height')), ...legs(v, [[-x, 0.06], [x, 0.06], [-x, y], [x, y]])];
  },
};

export default model;
