import { BOARD, box, CABINET_COLOR, colorIn, countOf, LEG_COLOR, LEG_KIND, legs, length, numberIn, plinth, SECTIONS, sectionFacts, shade, split, undersideOf, type Model } from '../../kit';

const model: Model = {
  id: 'tvunit-open',
  category: 'tvUnit',
  label: 'Open shelves',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [length('width', 'Width', [0.6, 3.5], 1.6), length('depth', 'Depth', [0.3, 0.6], 0.4), length('height', 'Height', [0.3, 0.8], 0.45), SECTIONS, { key: 'shelf', label: 'Shelf in the middle', kind: 'toggle', start: true }, LEG_KIND, CABINET_COLOR, LEG_COLOR],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  facts: sectionFacts,
  parts(v) {
    const [w, d, h, low, color] = [numberIn(v, 'width'), numberIn(v, 'depth'), numberIn(v, 'height'), undersideOf(v), colorIn(v, 'body')];
    const [x, y] = [w / 2 - 0.06, d - 0.06];
    const [floor, top, back] = [low + BOARD, h - BOARD, 0.01];
    const sections = split(-w / 2 + BOARD / 2, w / 2 - BOARD / 2, countOf(SECTIONS, v));
    const upright = (at: number) => box([at - BOARD / 2, at + BOARD / 2, back, d, floor, top], color, 'under');
    const middle = (floor + top) / 2;
    return [
      ...plinth(v, -w / 2, w / 2, 0, d),
      box([-w / 2, w / 2, 0, d, low, floor], color),
      box([-w / 2, w / 2, 0, back, floor, top], shade(color)),
      upright(sections[0][0]),
      ...sections.map(([, b]) => upright(b)),
      // A little behind the uprights.
      ...(v.shelf ? sections.map(([a, b]) => box([a + BOARD / 2, b - BOARD / 2, back, d - 0.02, middle - BOARD / 2, middle + BOARD / 2], color)) : []),
      box([-w / 2, w / 2, 0, d, top, h], color, 'body'),
      ...legs(v, [[-x, 0.06], [x, 0.06], [-x, y], [x, y]]),
    ];
  },
};

export default model;
