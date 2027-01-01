import { box, colorIn, ellipse, hearth, length, numberIn, post, type FurnitureValues, type Model } from '../../kit';

/** Its feet, and the edge around the window. */
const FEET = 0.08;
const EDGE = 0.06;
/** The flue pipe. */
const pipe = (v: FurnitureValues) => ellipse(0, numberIn(v, 'depth') / 2, numberIn(v, 'pipe') / 2, numberIn(v, 'pipe') / 2, 24);

const model: Model = {
  id: 'fireplace-stove',
  category: 'fireplace',
  label: 'Free-standing',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [
    length('width', 'Width', [0.35, 1], 0.5), length('depth', 'Depth', [0.3, 0.7], 0.45), length('height', 'Height', [0.7, 1.5], 1),
    { key: 'flue', label: 'Flue pipe up to the ceiling', kind: 'toggle', start: true },
    { key: 'pipe', label: 'Diameter of the flue', kind: 'length', range: [0.1, 0.25], step: 0.01, start: 0.15 },
    { key: 'body', label: 'Color of the stove', kind: 'color', start: '#3a3d3f' },
  ],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  parts(v) {
    const [w, d, h, color] = [numberIn(v, 'width'), numberIn(v, 'depth'), numberIn(v, 'height'), colorIn(v, 'body')];
    const top = h - 0.04;
    return [
      box([-w / 2 + 0.04, w / 2 - 0.04, 0.04, d - 0.04, 0, FEET], '#1c1d1e'),
      ...hearth({ x: [-w / 2, w / 2], y: [0, d], z: [FEET, top], open: { x: [-w / 2 + EDGE, w / 2 - EDGE], z: [FEET + (top - FEET) * 0.38, top - 0.1] } }, color, 'body'),
      // Where the pipe goes on.
      post(pipe(v), top, h, color, 'line'),
    ];
  },
  rise: (v, to) => (v.flue ? [post(pipe(v), numberIn(v, 'height'), to, colorIn(v, 'body'))] : []),
};

export default model;
