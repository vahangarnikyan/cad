import { Quaternion, Vector3 } from 'three';

/** Where a camera is and what it looks at, y up. zoom: of a parallel one. */
export interface View {
  position: Vector3;
  target: Vector3;
  zoom: number;
}
const UP = new Vector3(0, 1, 0);
/** From straight above or below there is no telling which way is up. */
const POLE = 1e-3;

/**
 * Turns the view around a point, which stays where it is on the screen. In radians: yaw around the upright axis, pitch
 * towards the ground.
 */
export function turnView({ position, target, zoom }: View, pivot: Vector3, yaw: number, pitch: number): View {
  const offset = position.clone().sub(target);
  const polar = offset.angleTo(UP);
  const by = Math.min(Math.max(polar + pitch, POLE), Math.PI - POLE) - polar;
  const side = UP.clone().cross(offset);
  if (side.lengthSq() < 1e-16) side.set(1, 0, 0);
  const turn = new Quaternion().setFromAxisAngle(UP, yaw).multiply(new Quaternion().setFromAxisAngle(side.normalize(), by));
  const moved = (p: Vector3) => p.clone().sub(pivot).applyQuaternion(turn).add(pivot);
  return { position: moved(position), target: moved(target), zoom };
}
/** On the way from one view to another: around the target, the short way. k: from 0 to 1. */
export function viewBetween(a: View, b: View, k: number): View {
  if (k >= 1) return { position: b.position.clone(), target: b.target.clone(), zoom: b.zoom };
  const polar = ({ position, target }: View) => {
    const o = position.clone().sub(target);
    return { r: o.length(), phi: o.angleTo(UP), theta: Math.atan2(o.x, o.z) };
  };
  const [p, q] = [polar(a), polar(b)];
  const round = Math.atan2(Math.sin(q.theta - p.theta), Math.cos(q.theta - p.theta));
  const theta = p.theta + round * k;
  const phi = p.phi + (q.phi - p.phi) * k;
  const r = p.r * (q.r / p.r) ** k;
  const target = a.target.clone().lerp(b.target, k);
  return { target, position: target.clone().add(new Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)).multiplyScalar(r)), zoom: a.zoom * (b.zoom / a.zoom) ** k };
}

/** The sides of the cube that shows from where one looks. n: outwards; u and v: the directions of its text and of the next line. */
export const SIDES = [
  { id: 'front', label: 'Front', n: [0, 0, 1], u: [1, 0, 0], v: [0, -1, 0] },
  { id: 'back', label: 'Back', n: [0, 0, -1], u: [-1, 0, 0], v: [0, -1, 0] },
  { id: 'right', label: 'Right', n: [1, 0, 0], u: [0, 0, -1], v: [0, -1, 0] },
  { id: 'left', label: 'Left', n: [-1, 0, 0], u: [0, 0, 1], v: [0, -1, 0] },
  { id: 'top', label: 'Top', n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { id: 'bottom', label: 'Below', n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, -1] },
] as const;
export type SideId = (typeof SIDES)[number]['id'];
/** Directions of the screen in the building: to the right, up, and towards the one who looks. */
export interface Axes {
  right: Vector3;
  up: Vector3;
  towards: Vector3;
}
/** The sides next to the one that is in front, where they are hardly in sight. angle: where on the screen, clockwise from above. */
export function cubeNeighbors({ right, up, towards }: Axes) {
  return [up, right, up.clone().negate(), right.clone().negate()].flatMap((way, i) => {
    const side = SIDES.find((s) => new Vector3(...s.n).dot(way) > 0.9);
    return side && new Vector3(...side.n).dot(towards) < 0.25 ? [{ id: side.id, label: side.label, angle: i * 90 }] : [];
  });
}
/** The sides that are in sight, as flat shapes; size: half an edge. matrix: puts text in the middle of a side. */
export function cubeSides({ right, up, towards }: Axes, size: number) {
  const flat = (p: Vector3) => [p.dot(right), -p.dot(up)];
  return SIDES.flatMap(({ id, label, ...side }) => {
    const [n, u, v] = [side.n, side.u, side.v].map((x) => new Vector3(...x));
    if (n.dot(towards) < 0.04) return [];
    const corner = (i: number, j: number) => flat(n.clone().addScaledVector(u, i).addScaledVector(v, j)).map((x) => (x * size).toFixed(2)).join();
    const [mid, along, down] = [flat(n).map((x) => x * size), flat(u), flat(v)];
    return [{ id, label, points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)].join(' '), matrix: `matrix(${[...along, ...down, ...mid].map((x) => x.toFixed(4)).join()})` }];
  });
}
