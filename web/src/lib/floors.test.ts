import { describe, expect, it } from 'vitest';
import type { Floor, FloorDesign, Project } from '../types';
import { copyOutline, floorBelow, floorElevation, suggestFloorName } from './floors';

const design: FloorDesign = {
  walls: [{ id: 'w', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }], thickness: [20], kind: 'exterior' }],
  openings: [{ id: 'd', type: 'door', wall: 'w', seg: 0, pos: 100, width: 90, flipSide: true }],
  rooms: [{ id: 'r', name: 'Kitchen', x: 1, y: 1 }],
  elements: [{ id: 's', kind: 'socket', x: 10, y: 10, rot: 90 }],
  wires: [],
};

describe('floors', () => {
  it('copies walls and openings, tied to each other and independent of the original', () => {
    const copy = copyOutline(design, 0.01);
    expect(copy.openings[0]).toEqual({ ...design.openings[0], id: copy.openings[0].id, wall: copy.walls[0].id });
    expect(copy.walls[0].id).not.toBe('w');
    expect([copy.rooms, copy.elements, copy.wires]).toEqual([[], [], []]);
    copy.walls[0].points[0].x = 5;
    expect(design.walls[0].points[0].x).toBe(0);
  });
  it('copies shafts with walls all around, but not those that need a separator', () => {
    const line = (id: string, ...c: number[]) => ({ id, points: [{ x: c[0], y: c[1] }, { x: c[2], y: c[3] }] });
    const walls = [
      { id: 'o', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }, { x: 0, y: 0 }], thickness: [10, 10, 10, 10] },
      { ...line('m', 100, 0, 100, 300), thickness: [10] },
    ];
    const shafts = [{ id: 'a', x: 50, y: 150 }, { id: 'b', x: 350, y: 150 }];
    const copy = copyOutline({ ...design, walls, openings: [], separators: [line('s', 300, 0, 300, 300)], shafts }, 0.01);
    expect(copy.shafts).toEqual([{ id: copy.shafts![0].id, x: 50, y: 150 }]);
    expect(copy.shafts![0].id).not.toBe('a');
  });
  it('measures levels from the ground floor', () => {
    const floors = [2.5, 3, 2.7].map((h, idx) => ({ id: 'f' + idx, idx, ceiling_height: h }) as Floor);
    const levels = (groundFloor?: string) => floors.map((f) => +floorElevation({ floors, settings: { groundFloor } } as Project, f).toFixed(2));
    expect(levels()).toEqual([0, 2.8, 6.1]);
    expect(levels('f1')).toEqual([-2.8, 0, 3.3]);
    expect(levels('deleted')).toEqual([0, 2.8, 6.1]);
  });
  it('finds the floor below, whatever the ground floor is', () => {
    const floors = [2, 0, 1].map((idx) => ({ id: 'f' + idx, idx }) as Floor);
    const p = { floors, settings: { groundFloor: 'f1' } } as Project;
    expect(floors.map((f) => floorBelow(p, f)?.id ?? null)).toEqual(['f1', null, 'f0']);
  });
  it('suggests names that are free', () => {
    expect(suggestFloorName(['Ground floor'], 1, 0)).toBe('Floor 2');
    expect(suggestFloorName(['Ground floor'], 0, 0)).toBe('Basement');
    expect(suggestFloorName(['Basement', 'Ground floor', 'Floor 2'], 3, 1)).toBe('Floor 3');
    expect(suggestFloorName(['Basement', 'Ground floor'], 0, 1)).toBe('Basement 2');
    expect(suggestFloorName(['Ground floor', 'floor 2'], 1, 0)).toBe('Floor 3');
  });
});
