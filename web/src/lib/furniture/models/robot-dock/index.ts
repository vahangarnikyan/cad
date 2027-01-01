import { box, colorIn, keptFree, ROBOT, robot, ROBOT_FIELDS, type FurnitureValues, type Model } from '../../kit';

/** The upright part at the wall, and the plate before it. */
const DOCK = { width: 0.2, depth: 0.07, height: 0.12 };
const PLATE = 0.2;
const size = (v: FurnitureValues) => ({ width: v.robot ? 2 * ROBOT : DOCK.width, depth: v.robot ? DOCK.depth + 2 * ROBOT : PLATE, height: DOCK.height });

const model: Model = {
  id: 'robot-dock',
  category: 'robotStation',
  label: 'Simple dock',
  anchor: 'back',
  power: true,
  fields: [...ROBOT_FIELDS, { key: 'body', label: 'Color of the station', kind: 'color', start: '#3a3d3f' }],
  size,
  marks: (v) => keptFree(v, size(v).width, size(v).depth),
  parts: (v) => [
    box([-DOCK.width / 2, DOCK.width / 2, 0, DOCK.depth, 0, DOCK.height], colorIn(v, 'body'), 'body'),
    box([-DOCK.width / 2, DOCK.width / 2, DOCK.depth, PLATE, 0, 0.008], colorIn(v, 'body'), 'line'),
    ...(v.robot ? robot(DOCK.depth + ROBOT) : []),
  ],
};

export default model;
