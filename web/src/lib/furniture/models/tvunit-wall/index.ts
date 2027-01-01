import { CABINET_COLOR, closedCabinet, FRONT_COLOR, FRONTS, length, numberIn, SECTIONS, sectionFacts, type Model } from '../../kit';

const model: Model = {
  id: 'tvunit-wall',
  category: 'tvUnit',
  label: 'On the wall',
  anchor: 'back',
  mounted: true,
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.6, 3.5], 1.8), length('depth', 'Depth', [0.2, 0.5], 0.35), length('height', 'Height', [0.15, 0.6], 0.3), SECTIONS, FRONTS, CABINET_COLOR, FRONT_COLOR],
  lift: () => 0.25,
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  facts: sectionFacts,
  parts: (v) => closedCabinet(v, 0, numberIn(v, 'height')),
};

export default model;
