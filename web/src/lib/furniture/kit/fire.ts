import { box, ellipse, post, type Part } from './pieces';

const [LOG, INSIDE, DEEP, LIGHT] = ['#4a3426', '#1c1d1e', '#e06a26', '#f4b43e'];
/** How thick what is around the fire is at least, at the back. */
const BACK = 0.02;
/** From one side to the other, from back to front, and from below to above. */
export interface Hearth {
  x: readonly [number, number];
  y: readonly [number, number];
  z: readonly [number, number];
  /** Where it is open to the front. Also on a side, when it goes on up to there. */
  open: { x: readonly [number, number]; z: readonly [number, number] };
}
/** A block that is open in front, with a fire burning inside. */
export function hearth({ x, y, z, open }: Hearth, color: string, plan?: Part['plan']): Part[] {
  const inside = y[0] + BACK;
  const [wide, high, deep] = [open.x[1] - open.x[0], open.z[1] - open.z[0], y[1] - inside];
  const mid = { x: (open.x[0] + open.x[1]) / 2, y: inside + deep / 2 };
  const thick = Math.min(0.06, deep * 0.3, high * 0.15);
  const flames = Math.max(3, Math.round(wide / 0.11));
  const foot = Math.min(0.045, deep * 0.28);
  return [
    box([...x, ...y, z[0], open.z[0]], color),
    box([...x, ...y, open.z[1], z[1]], color, plan),
    ...[[x[0], open.x[0]], [open.x[1], x[1]]].filter(([a, b]) => b - a > 1e-6).map(([a, b]) => box([a, b, ...y, ...open.z], color)),
    box([...open.x, y[0], inside, ...open.z], INSIDE),
    box([mid.x - wide * 0.34, mid.x + wide * 0.34, mid.y - thick / 2, mid.y + thick / 2, open.z[0], open.z[0] + thick], LOG),
    ...Array.from({ length: flames }, (_, i) => {
      const at = mid.x + wide * 0.3 * ((2 * i) / (flames - 1) - 1);
      // Higher in the middle, and no two beside each other the same.
      const tall = high * (0.62 - 0.22 * Math.abs((2 * i) / (flames - 1) - 1) - (i % 2) * 0.14);
      return post(ellipse(at, mid.y, foot * 0.12, foot * 0.12, 10), open.z[0] + thick, open.z[0] + thick + tall, i % 2 ? LIGHT : DEEP, undefined, 1 / 0.12);
    }),
  ];
}
