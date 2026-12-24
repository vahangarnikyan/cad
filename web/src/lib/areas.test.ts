import { describe, expect, it } from 'vitest';
import type { El, ElKind, Floor, Pt, Room, Separator, Wall } from '../types';
import { areaAt, areaReport, findAreas, separatorSides, withShaft } from './areas';

/** 1 plan unit is 1 cm; walls are 10 thick unless told otherwise. */
const SCALE = 0.01;
const wall = (coords: number[], thickness = 10): Wall => {
  const points: Pt[] = [];
  for (let i = 0; i < coords.length; i += 2) points.push({ x: coords[i], y: coords[i + 1] });
  return { id: 'w' + coords.join(), points, thickness: points.slice(1).map(() => thickness) };
};
const label = (name: string, x: number, y: number): Room => ({ id: name + x, name, x, y });
const box = (x: number, y: number, w: number, h: number, t = 10) => wall([x, y, x + w, y, x + w, y + h, x, y + h, x, y], t);
const find = (walls: Wall[], rooms: Room[] = [], separators: Separator[] = []) => findAreas({ walls, rooms, separators }, SCALE);
const line = (...c: number[]): Separator => ({ id: 's' + c.join(), points: wall(c).points });
const sizes = (walls: Wall[], ...separators: Separator[]) => find(walls, [], separators).map((a) => +a.size.toFixed(2));
/** 400 x 300 on the centerlines, divided at x = 200 into two spaces of 190 x 290. */
const two = [box(0, 0, 400, 300), wall([200, 0, 200, 300])];

describe('enclosed areas', () => {
  it('measure from wall face to wall face', () => {
    expect(sizes([box(0, 0, 400, 300)])).toEqual([11.31]);
    expect(sizes([box(0, 0, 400, 300, 20)])).toEqual([10.64]);
  });
  it('are the same whichever way the walls were drawn', () => {
    expect(sizes([wall([0, 0, 0, 300, 400, 300, 400, 0, 0, 0])])).toEqual([11.31]);
    expect(sizes([wall([400, 0, 0, 0]), wall([400, 300, 400, 0]), wall([0, 300, 400, 300]), wall([0, 0, 0, 300])])).toEqual([11.31]);
  });
  it('share a wall', () => {
    expect(sizes(two)).toEqual([5.51, 5.51]);
  });
  it('close where a wall ends at the face of another', () => {
    expect(sizes([box(0, 0, 400, 300), wall([200, 5, 200, 295])])).toEqual([5.51, 5.51]);
  });
  it('need walls all around', () => {
    expect(find([])).toEqual([]);
    expect(sizes([wall([0, 0, 400, 0, 400, 300, 0, 300])])).toEqual([]);
    expect(sizes([wall([0, 0, 400, 0, 400, 300, 0, 300, 0, 40])])).toEqual([]);
  });
  it('are one where the wall between them has a gap', () => {
    // The wall in between runs from 5 to 195 inside: 190 x 10 to take off.
    expect(sizes([box(0, 0, 400, 300), wall([200, 0, 200, 195])])).toEqual([11.12]);
  });
  it('do not count columns and what is inside a room within the room', () => {
    expect(sizes([box(0, 0, 400, 300), wall([190, 150, 210, 150], 20)])).toEqual([11.27]);
    const areas = find([box(0, 0, 400, 300), box(150, 100, 100, 100)]);
    expect(areas.map((a) => +a.size.toFixed(2)).sort()).toEqual([0.81, 10.1]);
    expect(areaAt(areas, { x: 200, y: 150 })!.size).toBeCloseTo(0.81);
  });
  it('have a point for text inside, also in an L', () => {
    const [l, ...rest] = find([wall([0, 0, 100, 0, 100, 400, 500, 400, 500, 500, 0, 500, 0, 0])]);
    expect(rest).toEqual([]);
    expect(areaAt([l], l.at)).toBe(l);
    const [ring] = find([box(0, 0, 400, 300), box(150, 100, 100, 100)]).filter((a) => a.holes.length);
    expect(areaAt([ring], ring.at)).toBe(ring);
  });
});

describe('names of areas', () => {
  it('join the labels inside, in the order they were added', () => {
    const areas = find(two, [label('Living Room', 100, 200), label('Bath', 300, 100), label('Kitchen', 100, 50)]);
    expect(areas.map((a) => a.name)).toEqual(['Living Room, Kitchen', 'Bath']);
  });
  it('have the same label once', () => {
    expect(find(two, [label('Hall', 100, 50), label('hall ', 100, 200)])[0].name).toBe('Hall');
  });
  it('are numbers without a label', () => {
    expect(find(two).map((a) => a.name)).toEqual(['Area 1', 'Area 2']);
    expect(find(two, [label('Hall', 100, 50)]).map((a) => a.name)).toEqual(['Hall', 'Area 1']);
  });
});

describe('shafts', () => {
  const at = (shafts: { id: string; x: number; y: number }[], rooms: Room[] = []) => findAreas({ walls: two, rooms, shafts }, SCALE);
  it('are numbered apart from other areas, and keep their key', () => {
    const [plain, marked] = [at([]), at([{ id: 's', x: 100, y: 150 }])];
    expect(marked.map((a) => [a.name, a.shaft])).toEqual([['Shaft 1', true], ['Area 1', false]]);
    expect(marked.map((a) => a.key)).toEqual(plain.map((a) => a.key));
  });
  it('are named by a label', () => {
    expect(at([{ id: 's', x: 100, y: 150 }], [label('Risers', 100, 50)]).map((a) => a.name)).toEqual(['Risers', 'Area 1']);
  });
  it('are marked and turned into rooms again one by one', () => {
    const areas = at([]);
    const both = withShaft(withShaft([], areas, areas[0], true), areas, areas[1], true);
    expect(at(both).map((a) => a.name)).toEqual(['Shaft 1', 'Shaft 2']);
    expect(at(withShaft(both, areas, areas[0], false)).map((a) => a.name)).toEqual(['Area 1', 'Shaft 1']);
  });
});

describe('separators', () => {
  const room = [box(0, 0, 400, 300)];
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

  it('divide a space, and both sides add up to it', () => {
    expect(sizes(room, line(100, 0, 100, 300))).toEqual([2.75, 8.55]);
    expect(sizes(room, line(100, 5, 100, 295))).toEqual([2.75, 8.55]);
    for (const s of [line(0, 40, 400, 260), line(130, 0, 90, 300), line(0, 100, 117, 131, 163, 0)]) {
      expect(sizes(room, s)).toHaveLength(2);
      expect(Math.abs(sum(find(room, [], [s]).map((a) => a.size)) - 11.31)).toBeLessThan(0.01);
    }
  });
  it('divide from face to face and from corner to corner, at any angle', () => {
    for (let x = 6; x < 395; x += 7.3) {
      const both = sizes(room, line(100.37, 5, x, 295));
      expect(both).toHaveLength(2);
      expect(Math.abs(sum(both) - 11.31)).toBeLessThan(0.02);
    }
    expect(sizes(room, line(5, 5, 395, 295))).toEqual([5.65, 5.65]);
    expect(sizes([box(0, 0, 400, 300), wall([200, 300, 200, 150])], line(195, 150, 195, 5))).toHaveLength(2);
  });
  it('give each side its own labels', () => {
    const areas = find(room, [label('Living Room', 300, 100), label('Kitchen', 50, 100)], [line(100, 0, 100, 300)]);
    expect(areas.map((a) => a.name)).toEqual(['Kitchen', 'Living Room']);
    expect(find(room, [label('Kitchen', 50, 100)], [line(100, 0, 100, 300)]).map((a) => a.name)).toEqual(['Kitchen', 'Area 1']);
  });
  it('can cut off a corner, cross, end on each other, and go around a part', () => {
    expect(sizes(room, line(150, 0, 150, 120, 0, 120)).sort()).toEqual([1.67, 9.64]);
    expect(sizes(room, line(200, 0, 200, 300), line(0, 150, 400, 150))).toHaveLength(4);
    expect(sizes(room, line(200, 0, 200, 300), line(0, 150, 200, 150))).toHaveLength(3);
    expect(sizes(room, line(100, 100, 200, 100, 200, 200, 100, 200, 100, 100)).sort()).toEqual([1, 10.31]);
  });
  it('close passages and open sides', () => {
    const passage = [box(0, 0, 400, 300), wall([200, 0, 200, 60])];
    expect(sizes(passage)).toHaveLength(1);
    expect(sizes(passage, line(200, 60, 200, 300))).toHaveLength(2);
    const open = [wall([0, 0, 400, 0, 400, 300, 0, 300])];
    expect(sizes(open)).toEqual([]);
    expect(sizes(open, line(0, 0, 0, 300))).toHaveLength(1);
  });
  it('know whether they divide anything', () => {
    const sides = (s: Separator, walls: Wall[] = room) => {
      const { divides, areas } = separatorSides(find(walls, [], [s]), s);
      return [divides, areas.length];
    };
    expect(sides(line(100, 0, 100, 300))).toEqual([true, 2]);
    expect(sides(line(100, 0, 100, 250))).toEqual([false, 1]);
    expect(sides(line(150, 0, 150, 120, 0, 120))).toEqual([true, 2]);
    expect(sides(line(0, 0, 0, 300), [wall([0, 0, 400, 0, 400, 300, 0, 300])])).toEqual([true, 1]);
    expect(sizes(room, line(100, 0, 100, 250))).toEqual([11.31]);
  });
  it('leave nothing outside that lies right on them', () => {
    for (const s of [line(100, 0, 100, 300), line(0, 0, 400, 300), line(0, 150, 400, 150)]) {
      const areas = find(room, [], [s]);
      const mid = { x: (s.points[0].x + s.points[1].x) / 2, y: 150 };
      expect(areaAt(areas, mid)).toBeDefined();
    }
  });
});

describe('what is in an area', () => {
  const el = (id: string, kind: ElKind, x: number, y: number, rot = 0): El => ({ id, kind, x, y, rot });
  const floor = (walls: Wall[], elements: El[], rooms: Room[] = []) => ({ scale: SCALE, design: { walls, openings: [], rooms, elements, wires: [] } }) as unknown as Floor;

  it('goes by the side of the wall for sockets, and by position for lights', () => {
    const report = areaReport(floor(two, [el('left', 'socket', 195, 150, 180), el('right', 'socket', 205, 150, 0), el('light', 'light', 300, 150), el('garden', 'socket', 405, 150, 0)], [label('Hall', 100, 50), label('Garden', 900, 50)]));
    expect(report.areas.map((a) => [a.area.name, a.elements.map((e) => e.id)])).toEqual([['Hall', ['left']], ['Area 1', ['right', 'light']]]);
    expect(report.outside.elements.map((e) => e.id)).toEqual(['garden']);
    expect(report.outside.labels.map((r) => r.name)).toEqual(['Garden']);
  });
  it('is told apart by a separator, also along one wall', () => {
    const f = floor([box(0, 0, 400, 300)], [el('a', 'socket', 90, 5, 90), el('b', 'socket', 110, 5, 90)]);
    f.design.separators = [line(100, 0, 100, 300)];
    expect(areaReport(f).areas.map((a) => a.elements.map((e) => e.id))).toEqual([['a'], ['b']]);
  });
  it('does not change with a door in the wall', () => {
    const f = floor(two, []);
    f.design.openings = [{ id: 'd', type: 'door', wall: two[1].id, seg: 0, pos: 150, width: 90 }];
    expect(areaReport(f).areas).toHaveLength(2);
  });
});
