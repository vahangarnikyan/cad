import { describe, expect, it } from 'vitest';
import type { Floor, Opening, WindowType } from '../../types';
import { findAreas } from '../areas';
import { outlineSize } from '../arch';
import { layTiles } from '../tiles';
import { faceSize, wallFaces } from '../walls/faces';
import { carryOpenings } from '../walls/openings';
import { newWindow } from '../windows';
import { rowPanels } from './coats';
import { cutPanel, facePanels, hitFace, panelSize } from './faces';
import { openingSolids, wallArches, wallPrisms, windowPlates } from './walls';

const type: WindowType = { ...newWindow(), id: 't', name: 'W1', width: 2, height: 2, inside: '#ff0000', outside: '#0000ff' };
const window = (more: Partial<Opening> = {}): Opening => ({ id: 'o', type: 'window', wall: 'w', seg: 0, pos: 250, width: 200, height: 2, sill: 0.5, windowType: 't', ...more });
/** A room of 5 by 4 meters; the wall with the window is at the top of the plan. */
const room = (o: Opening): Floor =>
  ({ id: 'f', idx: 0, name: 'f', ceiling_height: 3, scale: 0.01, design: { walls: [{ id: 'w', points: [[0, 0], [500, 0], [500, 400], [0, 400], [0, 0]].map(([x, y]) => ({ x, y })), thickness: [20, 20, 20, 20] }], openings: [o], rooms: [], elements: [], wires: [] } }) as unknown as Floor;
const inner = (f: Floor) => wallFaces(f, findAreas(f.design, 0.01)).find((x) => x.area && x.openings.length)!;
/** Of a circle with radius 1, between it and the square around its upper half. */
const CORNERS = 2 - Math.PI / 2;

describe('windows in space', () => {
  it('have their inside on the side of the room, and turn with flipSide', () => {
    for (const flipSide of [false, true]) {
      const plates = windowPlates(room(window({ flipSide })), [type]);
      const board = plates.filter((p) => p.color === '#ff0000').sort((a, b) => b.to - a.to)[0];
      const y = board.y + Math.cos(board.angle) * board.to;
      expect(y).toBeCloseTo(flipSide ? -0.14 : 0.14);
      // It covers the opening, from either end.
      const ends = [board.x, board.x + Math.cos(board.angle) * 2].sort((a, b) => a - b);
      expect(ends.map((v) => +v.toFixed(6))).toEqual([1.5, 3.5]);
    }
  });
  it('are drawn once: plain ones as before, and those with a type in parts', () => {
    expect(openingSolids(room(window()))).toEqual([]);
    const plain = room(window({ windowType: undefined }));
    expect([openingSolids(plain).length, windowPlates(plain, [type])]).toEqual([5, []]);
  });
  it('keep their inside when the wall is drawn the other way round', () => {
    const f = room(window());
    const [w] = f.design.walls;
    const turned = [{ ...w, points: [...w.points].reverse() }];
    const openings = carryOpenings(f.design.openings, f.design.walls, turned, (id, seg) => ({ id, idx: 3 - seg, flipped: true }));
    expect(openings).toMatchObject([{ seg: 3, flipSide: true }]);
    const board = (x: Floor) => {
      const [p] = windowPlates(x, [type]).filter((q) => q.color === '#ff0000').sort((a, b) => b.to - a.to);
      return p.y + Math.cos(p.angle) * p.to;
    };
    expect(board({ ...f, design: { ...f.design, walls: turned, openings } })).toBeCloseTo(board(f));
  });
});

describe('an arch', () => {
  const f = room(window({ arch: 1 }));
  it('leaves the corners of the wall standing', () => {
    expect(wallArches(f).reduce((sum, p) => sum + outlineSize(p.outline), 0)).toBeCloseTo(CORNERS, 1);
    expect(wallArches(room(window()))).toEqual([]);
    expect(wallPrisms(f)).toEqual(wallPrisms(room(window())));
  });
  it('counts in the surface of the wall, on both sides', () => {
    for (const face of wallFaces(f, findAreas(f.design, 0.01)).filter((x) => x.openings.length)) {
      const { gross, net } = faceSize(face, f);
      expect(gross - net).toBeCloseTo(4 - CORNERS, 1);
    }
  });
  it('is not part of the wall under the curve, and is above it', () => {
    const face = inner(f);
    const panels = facePanels(face, 0.01);
    const hit = (x: number, z: number) => hitFace(face, panels, 0.01, { x, y: 2, z }, { x: 0, y: -1, z: 0 }) !== null;
    expect([hit(2.5, 2.45), hit(1.55, 2.4), hit(1.55, 1.6), hit(2.5, 2.55)]).toEqual([false, true, false, true]);
  });
  it('cuts rows of tiles without gaps, and tiles out of them', () => {
    const face = inner(f);
    const panels = facePanels(face, 0.01);
    const size = panels.reduce((sum, p) => sum + panelSize(p), 0);
    const t = { asset: 'a', width: 0.3, turn: 0 as const, corner: 'bl' as const, x: 0, y: 0, pattern: { kind: 'shift' as const, along: 'x' as const, parts: 2 } };
    const setup = { across: 1, down: 1, perBox: null, reserve: 0, turning: false };
    const rows = rowPanels(face, panels, t, t, { w: 0.3, h: 0.3 }, setup, 4.8, 3);
    expect(rows.reduce((sum, r) => sum + panelSize(r.panel), 0)).toBeCloseTo(size, 4);
    const { whole, pieces } = layTiles(face, panels, t, { w: 0.3, h: 0.3 }, 4.8, 3);
    const taken = whole * 0.09 + pieces.reduce((sum, p) => sum + p.w * p.h, 0);
    // A piece with a curved side comes out of a rectangle.
    expect(taken).toBeGreaterThan(size);
    expect(taken).toBeLessThan(size * 1.05);
  });
  it('is cut exactly where it enters and leaves a rectangle', () => {
    const p = { from: 0, to: 1, bottom: 0, top: 2, slant: [0, 2] as [number, number] };
    const parts = [0, 0.5, 1, 1.5].flatMap((y) => cutPanel(p, { from: 0, to: 1, bottom: y, top: y + 0.5 }));
    expect(parts.reduce((sum, x) => sum + panelSize(x), 0)).toBeCloseTo(1);
  });
});
