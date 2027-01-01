import { box, colorIn, cushion, keptFree, length, numberIn, ROBOT, robot, ROBOT_FIELDS, type FurnitureValues, type Model } from '../../kit';

/** How high it is open below, for the robot, and how thick its sides are. */
const [GATE, SIDE] = [0.14, 0.02];
/** The robot stands out in front by this much more than half of it. */
const middle = (v: FurnitureValues) => numberIn(v, 'depth') - 0.05;
const size = (v: FurnitureValues) => ({ width: numberIn(v, 'width'), depth: v.robot ? middle(v) + ROBOT : numberIn(v, 'depth'), height: numberIn(v, 'height') });

const model: Model = {
  id: 'robot-tower',
  category: 'robotStation',
  label: 'With a tower',
  anchor: 'back',
  power: true,
  fields: [
    length('width', 'Width', [0.4, 0.55], 0.45), { key: 'depth', label: 'Depth of the station', title: 'Without the robot', kind: 'length', range: [0.3, 0.6], step: 0.01, start: 0.42 }, length('height', 'Height', [0.35, 0.9], 0.45),
    ...ROBOT_FIELDS,
    { key: 'body', label: 'Color of the station', kind: 'color', start: '#3a3d3f' },
  ],
  size,
  marks: (v) => keptFree(v, size(v).width, size(v).depth),
  parts(v) {
    const [w, d, h, color] = [numberIn(v, 'width'), numberIn(v, 'depth'), numberIn(v, 'height'), colorIn(v, 'body')];
    return [
      cushion([-w / 2, w / 2, 0, d, GATE, h], color, 'body', 0.02),
      box([-w / 2, -w / 2 + SIDE, 0, d, 0, GATE], color),
      box([w / 2 - SIDE, w / 2, 0, d, 0, GATE], color),
      box([-w / 2 + SIDE, w / 2 - SIDE, 0, 0.02, 0, GATE], '#1c1d1e'),
      box([-w / 2 + SIDE, w / 2 - SIDE, 0.02, d, 0, 0.008], '#1c1d1e'),
      ...(v.robot ? robot(middle(v)) : []),
    ];
  },
};

export default model;
