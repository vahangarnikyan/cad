import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { SIDES, cubeNeighbors, cubeSides, turnView, viewBetween, type View } from './view';

const view = (): View => ({ position: new Vector3(4, 6, 10), target: new Vector3(0, 1, 0), zoom: 1 });
function screen({ position, target }: View, p: Vector3) {
  const cam = new PerspectiveCamera(45, 1.5, 0.1, 100);
  cam.position.copy(position);
  cam.lookAt(target);
  cam.updateMatrixWorld();
  return p.clone().project(cam);
}
const polar = ({ position, target }: View) => position.clone().sub(target).angleTo(new Vector3(0, 1, 0));

describe('turning the view', () => {
  it('keeps the point that it turns around where it is on the screen', () => {
    const pivot = new Vector3(2, 0.5, 3);
    const before = screen(view(), pivot);
    let v = view();
    for (const [yaw, pitch] of [[0.4, 0.1], [-1.3, -0.3], [2, 0.5]]) v = turnView(v, pivot, yaw, pitch);
    const after = screen(v, pivot);
    for (const k of ['x', 'y', 'z'] as const) expect(after[k]).toBeCloseTo(before[k], 6);
  });
  it('stops straight above and straight below', () => {
    expect(polar(turnView(view(), new Vector3(), 0, -9))).toBeCloseTo(0, 2);
    expect(polar(turnView(view(), new Vector3(), 0, 9))).toBeCloseTo(Math.PI, 2);
    const up = turnView(view(), new Vector3(), 0, -9);
    expect(polar(turnView(up, new Vector3(), 0, 0.5))).toBeCloseTo(0.5, 2);
  });
});
describe('going to another view', () => {
  it('starts and ends where it should, and goes the short way round', () => {
    const at = (deg: number): View => ({ position: new Vector3(Math.sin((deg * Math.PI) / 180) * 5, 0, Math.cos((deg * Math.PI) / 180) * 5), target: new Vector3(), zoom: 1 });
    expect(viewBetween(view(), at(0), 0).position.distanceTo(view().position)).toBeCloseTo(0);
    expect(viewBetween(view(), at(0), 1).position.distanceTo(at(0).position)).toBeCloseTo(0);
    // From 170° to -170° it passes behind, not in front.
    expect(viewBetween(at(170), at(-170), 0.5).position.z).toBeCloseTo(-5);
  });
});
describe('the cube', () => {
  const axes = (from: number[]) => {
    const cam = new PerspectiveCamera();
    cam.position.set(...(from as [number, number, number]));
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const [right, up, towards] = [0, 1, 2].map((i) => new Vector3().setFromMatrixColumn(cam.matrixWorld, i));
    return { right, up, towards };
  };
  it('shows the sides that are in sight', () => {
    expect(cubeSides(axes([1, 1, 1]), 10).map((s) => s.id)).toEqual(['front', 'right', 'top']);
    expect(cubeSides(axes([0, 0, 1]), 10).map((s) => s.id)).toEqual(['front']);
  });
  it('leads on to the sides that are not in sight', () => {
    expect(cubeNeighbors(axes([1, 0, 0])).map((s) => s.id)).toEqual(['top', 'back', 'bottom', 'front']);
    expect(cubeNeighbors(axes([1, 1, 1]))).toEqual([]);
  });
  it('has upright text that is not mirrored on every side, when that is looked at', () => {
    for (const s of SIDES) {
      const [side] = cubeSides(axes([s.n[0], s.n[1], s.n[2] + (s.n[1] ? 1e-3 : 0)]), 10);
      const [a, , , d] = side.matrix.slice(7, -1).split(',').map(Number);
      expect([side.id, Math.round(a), Math.round(d)]).toEqual([s.id, 1, 1]);
    }
  });
});
