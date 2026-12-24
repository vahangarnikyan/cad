import { describe, expect, it } from 'vitest';
import type { ElKind } from '../types';
import { PIGTAIL_PATH, shapeOf, textPlace } from './symbols';

describe('the pigtail of a wire-out', () => {
  it('stays clear of cables, which come in straight in front or along the wall', () => {
    const points = [...PIGTAIL_PATH.matchAll(/([\d.-]+),([\d.-]+)/g)].map(([, x, y]) => [+x - 0.1, +y]);
    expect(points).toHaveLength(37);
    for (const [x, y] of points) expect(Math.min(x, y)).toBeGreaterThan(0.045);
  });
});

describe('the text of an element', () => {
  const place = (kind: ElKind, rot: number, count = 1) => {
    const { x, y, anchor } = textPlace({ kind, x: 100, y: 50, rot }, shapeOf({ kind, count }), 10, 5, 4);
    return [+x.toFixed(2), +y.toFixed(2), anchor];
  };
  it('is on the room side, whichever wall a socket is on', () => {
    // The symbol reaches 2 into the room, then the gap of 5; above and below, half the text more.
    expect([0, 90, 180, 270].map((rot) => place('socket', rot))).toEqual([[107, 50, 'start'], [100, 59, 'middle'], [93, 50, 'end'], [100, 41, 'middle']]);
  });
  it('stays clear of the number of a group', () => {
    expect(place('socket', 0, 3)[0]).toBeGreaterThan(107);
  });
  it('is on the room side of a light that is a cable from the wall', () => {
    const light = { kind: 'light', wireOut: true, x: 100, y: 50, rot: 180 } as const;
    expect(textPlace(light, shapeOf(light), 10, 5, 4)).toMatchObject({ x: 100 - 10 * shapeOf(light).w - 5, anchor: 'end' });
  });
  it('is below a light, which has no wall', () => {
    expect(place('light', 0)).toEqual([100, 58.2, 'middle']);
    expect(place('light', 180)).toEqual([100, 58.2, 'middle']);
  });
});
