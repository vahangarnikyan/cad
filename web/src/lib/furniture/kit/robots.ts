import type { FurnitureValues } from '../../../types';
import { numberIn, type Field, type Mark } from './model';
import { ellipse, post, type Part } from './pieces';

/** A robot vacuum, from its middle. */
export const ROBOT = 0.175;
export const ROBOT_FIELDS: Field[] = [
  { key: 'robot', label: 'With the robot in it', kind: 'toggle', start: true },
  { key: 'front', label: 'Free in front', title: 'What the robot needs to find its station: see its manual', kind: 'length', range: [0, 2], step: 0.05, start: 1.2 },
  { key: 'beside', label: 'Free on each side', title: 'What the robot needs to find its station: see its manual', kind: 'length', range: [0, 1], step: 0.05, start: 0.5 },
];
/** y: of its middle. */
export const robot = (y: number): Part[] => [post(ellipse(0, y, ROBOT, ROBOT), 0.01, 0.09, '#e4e6e6', 'line'), post(ellipse(0, y - 0.04, 0.045, 0.045, 24), 0.09, 0.105, '#3a3d3f', 'line')];
/** The space around a station that has to stay free. */
export function keptFree(v: FurnitureValues, width: number, depth: number): Mark[] {
  const [front, beside] = [numberIn(v, 'front'), numberIn(v, 'beside')];
  const [x, y] = [width / 2 + beside, depth + front];
  return front || beside ? [{ outline: [{ x: -x, y: 0 }, { x, y: 0 }, { x, y }, { x: -x, y }], plan: 'free' }] : [];
}
