import { box, colorIn, hearth, length, numberIn, type FurnitureValues, type Model } from '../../kit';

/** The shelf on top, and how far it stands out. */
const SHELF = 0.05;
const OUT = 0.04;
/** What is left around the opening at least. */
const EDGE = 0.12;

/** The opening fits in what is around it, and the chimney on top. */
function settle(v: FurnitureValues): FurnitureValues {
  const [w, h] = [numberIn(v, 'width'), numberIn(v, 'height')];
  const raise = Math.min(numberIn(v, 'raise'), h - SHELF - EDGE - 0.3);
  return { ...v, chimneyWidth: Math.min(numberIn(v, 'chimneyWidth'), w), chimneyDepth: Math.min(numberIn(v, 'chimneyDepth'), numberIn(v, 'depth')), raise: +raise.toFixed(3), openWidth: +Math.min(numberIn(v, 'openWidth'), w - 2 * (OUT + EDGE)).toFixed(3), openHeight: +Math.min(numberIn(v, 'openHeight'), h - SHELF - EDGE - raise).toFixed(3) };
}

const model: Model = {
  id: 'fireplace-built',
  category: 'fireplace',
  label: 'Against a wall',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [
    length('width', 'Width', [0.8, 2.6], 1.4), length('depth', 'Depth', [0.25, 0.8], 0.4), length('height', 'Height', [0.8, 1.6], 1.15),
    length('openWidth', 'Width of the opening', [0.4, 2], 0.8), length('openHeight', 'Height of the opening', [0.3, 1], 0.55), length('raise', 'Opening above the floor', [0.05, 0.6], 0.2),
    { key: 'chimney', label: 'Chimney up to the ceiling', kind: 'toggle', start: true },
    { ...length('chimneyWidth', 'Width of the chimney', [0.2, 2.6], 1.05), when: (v) => !!v.chimney }, { ...length('chimneyDepth', 'Depth of the chimney', [0.15, 0.8], 0.3), when: (v) => !!v.chimney },
    { key: 'body', label: 'Color of the fireplace', kind: 'color', start: '#d9d6cf' },
    { key: 'shelf', label: 'Color of the shelf', kind: 'color', start: '#a9825a' },
  ],
  settle,
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const [w, d, h, wide, high, raise] = ['width', 'depth', 'height', 'openWidth', 'openHeight', 'raise'].map((key) => numberIn(v, key));
    return [
      ...hearth({ x: [-w / 2 + OUT, w / 2 - OUT], y: [0, d - OUT], z: [0, h - SHELF], open: { x: [-wide / 2, wide / 2], z: [raise, raise + high] } }, colorIn(v, 'body'), 'line'),
      box([-w / 2, w / 2, 0, d, h - SHELF, h], colorIn(v, 'shelf'), 'body'),
    ];
  },
  rise(v, to) {
    const [w, d] = [numberIn(v, 'chimneyWidth') / 2, numberIn(v, 'chimneyDepth')];
    return v.chimney ? [box([-w, w, 0, d, numberIn(v, 'height'), to], colorIn(v, 'body'))] : [];
  },
  marks: (v) => {
    const [x, d] = [numberIn(v, 'openWidth') / 2, numberIn(v, 'depth') - OUT];
    return [{ outline: [{ x: -x, y: 0.02 }, { x, y: 0.02 }, { x, y: d }, { x: -x, y: d }], plan: 'under' }];
  },
};

export default model;
