import { describe, expect, it } from 'vitest';
import type { Floor, Pt3 } from '../../types';
import { findAreas } from '../areas';
import { wallFaces } from '../walls/faces';
import { cutWalls, roomPoints, wallsInFront } from './cutaway';

/** Two rooms of 4 by 4 meters side by side: walls 0 to 3 around both (y = 0, x = 8, y = 4, x = 0), and one between them. */
const floor = { id: 'f', idx: 0, name: 'f', ceiling_height: 2.7, scale: 0.01, design: { walls: [
  { id: 'o', points: [[0, 0], [800, 0], [800, 400], [0, 400], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] },
  { id: 'i', points: [{ x: 400, y: 0 }, { x: 400, y: 400 }], thickness: [10] },
], openings: [], rooms: [], elements: [], wires: [] } } as unknown as Floor;
const areas = findAreas(floor.design, 0.01);
const walls = cutWalls(floor, wallFaces(floor, areas));
const room = (x: number) => roomPoints(areas.find((a) => a.outline.every((p) => Math.abs(p.x - x * 100) < 210))!.outline, 0.01);
const front = (at: Pt3, focus: Pt3[] = [], keep: string[] = []) => [...wallsInFront(walls, { at }, focus, new Set(keep))].sort();

describe('walls in the way', () => {
  it('know which ones are outer walls', () => {
    expect(walls.filter((w) => w.inner).map((w) => w.key)).toEqual(['o:0', 'o:1', 'o:2', 'o:3']);
  });
  it('are the outer ones that are seen from outside', () => {
    expect(front({ x: 4, y: 12, z: 6 })).toEqual(['o:2']);
    expect(front({ x: 14, y: 12, z: 6 })).toEqual(['o:1', 'o:2']);
    expect([...wallsInFront(walls, { way: { x: 0, y: -0.7, z: -0.7 } }, [])]).toEqual(['o:2']);
  });
  it('are those before the room that is looked at, and not the ones behind it', () => {
    expect(front({ x: 14, y: 2, z: 3 }, room(2))).toEqual(['i:0', 'o:1']);
    expect(front({ x: 14, y: 2, z: 3 }, room(6))).toEqual(['o:1']);
  });
  it('are none from within a room, or straight from above', () => {
    expect(front({ x: 6, y: 2, z: 1.6 }, room(6))).toEqual([]);
    expect(front({ x: 4, y: 2, z: 20 }, room(2))).toEqual([]);
  });
  it('do not include the one that something is selected on', () => {
    expect(front({ x: 4, y: 12, z: 3 }, [], ['o:2'])).toEqual([]);
  });
});
