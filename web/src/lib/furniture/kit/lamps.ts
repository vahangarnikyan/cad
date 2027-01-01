import type { Field } from './model';

/** What floor lamps have in common. */
export const LAMP_COLORS: Field[] = [
  { key: 'shadeColor', label: 'Color of the shade', kind: 'color', start: '#e9dfc8' },
  { key: 'frame', label: 'Color of the frame', kind: 'color', start: '#2f3335' },
];
/** How thick its pole is, from the middle. */
export const POLE = 0.012;
