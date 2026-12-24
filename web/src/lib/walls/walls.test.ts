import { describe, expect, it } from 'vitest';
import type { El, Opening, Pt, Wall } from '../../types';
import { dist } from '../geometry';
import { addSegment, applyEdit, mergeWalls, removePoint, removeSegment, removeWall, setThickness, splitWall, tidy } from './edit';
import { buildJoints, wallOutlines, type ContactRef, type Part } from './joints';
import { isClosed, isLegacyWalls, normalizeWalls } from './model';
import { alignSquare, alignToContacts, crossingOnSegment, restingOn, snapToBody, snapToContact, snapToFace, squareOnSegment } from './snapping';
import { carryElements, reseatElements } from './mounts';
import { attachOpenings, carryOpenings, doorFrame, findRoom, isLoose, placeOpenings, resizeOpening } from './openings';
import { connectedNodes, editWalls as editAll, findTies, keepTies, placeByContact, releaseVertex } from './ties';

const editWalls = (...args: Parameters<typeof editAll>) => editAll(...args).walls;
const pts = (...n: number[]): Pt[] => n.flatMap((x, i) => (i % 2 ? [] : [{ x, y: n[i + 1] }]));
const wall = (id: string, points: Pt[], ...thickness: number[]): Wall => ({ id, points, thickness: points.slice(1).map((_, i) => thickness[i] ?? thickness[0]) });
const coords = (w: Wall) => w.points.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]);
const at = (walls: Wall[], id: string, idx: number, part: Part) => buildJoints(walls).contacts.find((c) => c.id === id && c.idx === idx && c.part === part)!.p;
const room = () => wall('r', pts(0, 0, 400, 0, 400, 300, 0, 300, 0, 0), 10, 20, 30, 40);
const ref = (id: string, idx: number, part: Part): ContactRef => ({ id, idx, part });

describe('loading', () => {
  it('converts single-segment walls and drops empty ones', () => {
    const raw = [{ id: 'a', a: { x: 0, y: 0 }, b: { x: 9, y: 0 }, thickness: 5 }, { id: 'b', a: { x: 1, y: 1 }, b: { x: 1, y: 1 }, thickness: 5 }];
    expect(isLegacyWalls(raw)).toBe(true);
    expect(applyEdit(normalizeWalls(raw), tidy)).toEqual([{ id: 'a', points: pts(0, 0, 9, 0), thickness: [5], kind: undefined }]);
  });
});

describe('merging', () => {
  it('joins two ends whichever way the walls run, keeping each thickness', () => {
    const joined = applyEdit([wall('a', pts(100, 0, 0, 0), 10), wall('b', pts(100, 80, 100, 0), 30)], mergeWalls({ keepId: 'b' }));
    expect(joined).toHaveLength(1);
    expect(joined[0].id).toBe('b');
    expect(coords(joined[0])).toEqual([[0, 0], [100, 0], [100, 80]]);
    expect(joined[0].thickness).toEqual([10, 30]);
  });
  it('leaves three-way points alone', () => {
    const walls = [wall('a', pts(0, 0, 100, 0), 10), wall('b', pts(100, 0, 100, 80), 10), wall('c', pts(100, 0, 200, 0), 10)];
    expect(applyEdit(walls, mergeWalls())).toHaveLength(3);
  });
  it('joins nearly touching detected ends where their lines cross', () => {
    const [w, ...rest] = applyEdit([wall('a', pts(0, 0, 95, 0), 10), wall('b', pts(100, 6, 100, 80), 10)], mergeWalls({ loose: true }));
    expect(rest).toHaveLength(0);
    expect(coords(w)).toEqual([[0, 0], [100, 0], [100, 80]]);
  });
  it('does not join detected thin walls that only stand close together', () => {
    // A shaft 30 wide between two thin walls, hanging from a thick one.
    const walls = [
      wall('top', pts(0, 0, 900, 0), 41),
      wall('left', pts(500, 0, 500, 400), 12),
      wall('right', pts(530, 0, 530, 116), 12),
      wall('bottom', pts(500, 116, 530, 116), 12),
    ];
    const out = applyEdit(walls, mergeWalls({ loose: true }));
    expect(out.map(coords)).toContainEqual([[500, 0], [500, 400]]);
    expect(out.map(coords)).toContainEqual([[530, 0], [530, 116], [500, 116]]);
    expect(out).toHaveLength(3);
  });
  it('closes a room drawn segment by segment', () => {
    const corners = pts(0, 0, 400, 0, 400, 300, 0, 300, 0, 0);
    const walls = corners.slice(1).reduce<Wall[]>((all, b, i) => editWalls(all, addSegment(corners[i], b, 20)), []);
    expect(walls).toHaveLength(1);
    expect(isClosed(walls[0])).toBe(true);
  });
});

describe('cutting an open wall', () => {
  const open = () => wall('w', pts(0, 0, 100, 0, 100, 100, 200, 100), 10, 20, 30);
  it('splits in two', () => {
    const [a, b] = applyEdit([open()], splitWall('w', 1));
    expect([a.id, coords(a), a.thickness]).toEqual(['w', [[0, 0], [100, 0]], [10]]);
    expect([coords(b), b.thickness]).toEqual([[[100, 0], [100, 100], [200, 100]], [20, 30]]);
    expect(b.id).not.toBe('w');
  });
  it('removes a bend, an end, and a middle segment', () => {
    expect(coords(applyEdit([open()], removePoint('w', 1))[0])).toEqual([[0, 0], [100, 100], [200, 100]]);
    const [ended] = applyEdit([open()], removePoint('w', 3));
    expect([coords(ended), ended.thickness]).toEqual([[[0, 0], [100, 0], [100, 100]], [10, 20]]);
    expect(applyEdit([open()], removeSegment('w', 1)).map(coords)).toEqual([[[0, 0], [100, 0]], [[100, 100], [200, 100]]]);
    expect(applyEdit([open()], removeWall('w'))).toEqual([]);
  });
});

describe('cutting a closed room', () => {
  it.each([0, 1, 2, 3, 4])('stays closed when point %i is removed', (idx) => {
    const [w, ...rest] = applyEdit([room()], removePoint('r', idx));
    expect(rest).toHaveLength(0);
    expect(w.points).toHaveLength(4);
    expect(w.thickness).toHaveLength(3);
    expect(isClosed(w)).toBe(true);
    const gone = room().points[idx];
    expect(w.points.every((p) => dist(p, gone) > 1)).toBe(true);
  });
  it.each([0, 1, 2, 3])('becomes one open wall when segment %i is removed', (seg) => {
    const [w, ...rest] = applyEdit([room()], removeSegment('r', seg));
    expect(rest).toHaveLength(0);
    expect(w.id).toBe('r');
    expect(isClosed(w)).toBe(false);
    expect([...w.thickness].sort()).toEqual([10, 20, 30, 40].filter((_, i) => i !== seg));
  });
  it('opens at the split point without falling apart', () => {
    const [w, ...rest] = applyEdit([room()], splitWall('r', 2));
    expect(rest).toHaveLength(0);
    expect(coords(w)).toEqual([[400, 300], [0, 300], [0, 0], [400, 0], [400, 300]]);
    expect(w.thickness).toEqual([30, 40, 10, 20]);
  });
  it('turns a triangle into a single wall', () => {
    const tri = wall('t', pts(0, 0, 100, 0, 50, 80, 0, 0), 10, 20, 30);
    const [w] = applyEdit([tri], removePoint('t', 0));
    expect([coords(w), w.thickness]).toEqual([[[100, 0], [50, 80]], [20]]);
  });
});

describe('corners', () => {
  it('mitres a bend between different thicknesses', () => {
    const w = [wall('w', pts(0, 0, 100, 0, 100, 100), 20, 40)];
    expect(at(w, 'w', 1, 'l')).toEqual({ x: 80, y: 10 });
    expect(at(w, 'w', 1, 'r')).toEqual({ x: 120, y: -10 });
  });
  it('cuts a free end at the centerline of the wall it rests in', () => {
    const shapes = wallOutlines(buildJoints([wall('host', pts(100, -200, 100, 200), 40), wall('w', pts(0, 0, 115, 0), 20)]));
    expect(Math.max(...shapes[1].points.map((p) => p.x))).toBeCloseTo(100);
  });
  it('draws a connected end exactly where it was put', () => {
    const shapes = wallOutlines(buildJoints([wall('host', pts(100, 0, 100, 200), 40), wall('w', pts(0, 10, 100, 10), 20)]));
    expect(shapes[1].points.map((p) => [p.x, p.y])).toContainEqual([100, 0]);
    expect(Math.max(...shapes[1].points.map((p) => p.x))).toBeCloseTo(100);
  });
  it('leaves an end alone that lies in a wall running the same way', () => {
    // Seen when dragging one wall's end past another's: the shallower the angle, the further the drawn end jumped.
    for (let y = -30; y <= 30; y += 2) {
      const walls = [wall('thick', pts(1000, 40, 400, y), 47), wall('thin', pts(410, 0, 0, 50), 16)];
      const [thick, thin] = wallOutlines(buildJoints(walls));
      expect(dist(thin.points[1], walls[1].points[0]), 'thin ' + y).toBeLessThan(1e-6);
      expect(dist(thick.points[4], walls[0].points[1]), 'thick ' + y).toBeLessThan(1e-6);
    }
  });
});

describe('connections', () => {
  /** Wall a's left corner on the middle of b's top end. */
  const tied = () => {
    const walls = [wall('b', pts(600, 0, 600, 400), 60), wall('a', pts(0, 200, 300, 200, 500, 20), 20)];
    placeByContact(walls, [{ id: 'a', idx: 2 }], ref('a', 2, 'l'), { x: 600, y: 0 });
    return walls;
  };
  const gap = (walls: Wall[], a: ContactRef, b: ContactRef) => dist(at(walls, a.id, a.idx, a.part), at(walls, b.id, b.idx, b.part));

  it.each([0, 17, 90, 133, 250])('puts either corner of an end on a target, at %i degrees', (deg) => {
    const e = { x: 500 * Math.cos((deg * Math.PI) / 180), y: 500 * Math.sin((deg * Math.PI) / 180) };
    for (const idx of [0, 1])
      for (const part of ['l', 'r'] as const) {
        const w = [wall('w', idx ? [{ x: 0, y: 0 }, e] : [e, { x: 0, y: 0 }], 40)];
        const target = { x: e.x + 37, y: e.y - 22 };
        placeByContact(w, [{ id: 'w', idx }], ref('w', idx, part), target);
        expect(dist(at(w, 'w', idx, part), target)).toBeLessThan(1e-6);
        expect(gap(w, ref('w', idx, 'l'), ref('w', idx, 'r'))).toBeCloseTo(40);
      }
  });
  it('follow a drag from either wall', () => {
    const walls = tied();
    keepTies(walls, findTies(walls), [{ ref: ref('b', 0, 'm'), target: { x: 650, y: -40 } }]);
    expect(gap(walls, ref('a', 2, 'l'), ref('b', 0, 'm'))).toBeLessThan(1e-3);
    keepTies(walls, findTies(walls), [{ ref: ref('a', 2, 'r'), target: { x: 560, y: 30 } }]);
    expect(gap(walls, ref('a', 2, 'l'), ref('b', 0, 'm'))).toBeLessThan(1e-3);
    expect(dist(at(walls, 'a', 2, 'r'), { x: 560, y: 30 })).toBeLessThan(1e-3);
  });
  it('survive a thickness change and removing a bend, without moving the other wall', () => {
    for (const edit of [setThickness('a', 'all', 50), removePoint('a', 1)]) {
      const walls = editWalls(tied(), edit);
      const last = walls.find((w) => w.id === 'a')!.points.length - 1;
      expect(gap(walls, ref('a', last, 'l'), ref('b', 0, 'm'))).toBeLessThan(1e-3);
      expect(at(walls, 'b', 0, 'm')).toEqual({ x: 600, y: 0 });
    }
  });
  it.each([false, true])('survive another wall joining there (reversed: %s)', (reverse) => {
    const walls = [wall('b', pts(600, 0, 600, 400), 60), wall('c', pts(200, 0, 570, 0), 20)];
    expect(findTies(walls).spots).toHaveLength(1);
    const ends = pts(900, -200, 600, 0);
    const out = editWalls(walls, addSegment(ends[reverse ? 1 : 0], ends[reverse ? 0 : 1], 40), { hold: ends });
    expect(out).toHaveLength(2);
    const { spots } = findTies(out);
    expect(spots).toHaveLength(1);
    expect(out.find((w) => w.id !== 'c')!.points.some((p) => dist(p, { x: 600, y: 0 }) < 1e-9)).toBe(true);
  });
  it('do not change the walls passed in', () => {
    const walls = tied();
    const before = JSON.stringify(walls);
    editWalls(walls, setThickness('a', 0, 90));
    expect(JSON.stringify(walls)).toBe(before);
  });
  it('can be released', () => {
    const ties = findTies(tied());
    expect(connectedNodes(ties, { id: 'a', idx: 2 })).toHaveLength(2);
    expect(connectedNodes(releaseVertex(ties, { id: 'a', idx: 2 }), { id: 'a', idx: 2 })).toHaveLength(1);
  });
});

describe('snapping', () => {
  const host = wall('h', pts(100, 0, 100, 200), 40);
  it('finds the nearest body and face', () => {
    expect(snapToBody({ x: 70, y: 50 }, [host], 12)?.pt).toEqual({ x: 100, y: 50 });
    expect(snapToBody({ x: 60, y: 50 }, [host], 12)).toBeNull();
    const face = snapToFace({ x: 70, y: 50 }, [host], 12)!;
    expect(face.pt).toEqual({ x: 80, y: 50 });
    expect(Math.abs(face.rot)).toBe(180);
  });
  it('tells a T-joint from a corner', () => {
    expect(restingOn({ x: 100, y: 90 }, [host])?.wall.id).toBe('h');
    expect(restingOn({ x: 100, y: 5 }, [host])).toBeNull();
  });
  it('prefers middle to middle, and joins nothing at reach 0', () => {
    const { contacts } = buildJoints([wall('h', pts(100, 0, 100, 200), 10)]);
    expect(snapToContact({ x: 97, y: 0 }, 'm', contacts, 12)?.part).toBe('m');
    expect(snapToContact({ x: 96, y: 0 }, 'l', contacts, 12)?.part).not.toBe('m');
    expect(snapToContact({ x: 100, y: 0 }, 'm', contacts, 0)).toBeNull();
  });
  it('lines up with far points: the smallest shift first, then the nearest', () => {
    const c = (id: string, x: number, y: number) => ({ ...ref(id, 0, 'm'), p: { x, y } });
    const targets = [c('level', 900, 6), c('closer', 2000, 3), c('nearest', 700, 3), c('plumb', 4, 5000)];
    const ids = (p: Pt, reach: number) => Object.values(alignToContacts(p, targets, reach)).map((t) => t?.id);
    expect(ids({ x: 0, y: 0 }, 8)).toEqual(['plumb', 'nearest']);
    expect(ids({ x: 300, y: 0 }, 8)).toEqual([undefined, 'nearest']);
    expect(ids({ x: 0, y: 0 }, 3)).toEqual([undefined, undefined]);
    expect(ids({ x: 4, y: 3 }, 0)).toEqual([undefined, undefined]);
  });
  it('finds where a segment reaches a height, unless it runs along it', () => {
    const [a, b] = pts(0, 0, 100, 200);
    expect(crossingOnSegment(a, b, 'y', 50)).toEqual({ x: 25, y: 50 });
    expect(crossingOnSegment(a, b, 'y', 201)).toBeNull();
    expect(crossingOnSegment(a, { x: 100, y: 1 }, 'y', 0.5)).toBeNull();
  });
  it('squares up to neighbours', () => {
    expect(alignSquare({ x: 300, y: 8 }, [{ x: 0, y: 0 }], 12)).toEqual({ x: 300, y: 0 });
    expect(alignSquare({ x: 300, y: 20 }, [{ x: 0, y: 0 }], 12)).toEqual({ x: 300, y: 20 });
    expect(squareOnSegment({ x: 100, y: 57 }, host.points[0], host.points[1], { x: 0, y: 50 }, 12)).toEqual({ x: 100, y: 50 });
  });
});

describe('openings', () => {
  const op = (w: string, seg: number, pos: number, width = 80, more: Partial<Opening> = {}): Opening => ({ id: 'o', type: 'door', wall: w, seg, pos, width, ...more });
  const mid = (o: Opening[], walls: Wall[]) => placeOpenings(o, walls).map((x) => [Math.round(x.mid.x * 100) / 100, Math.round(x.mid.y * 100) / 100]);
  /** Runs an edit the way the store does. */
  const edited = (walls: Wall[], openings: Opening[], edit: Parameters<typeof editAll>[1], opts?: Parameters<typeof editAll>[2]) => {
    const { walls: after, follow } = editAll(walls, edit, opts);
    return { walls: after, openings: carryOpenings(openings, walls, after, follow) };
  };
  const line = (x1: number, x2: number) => [wall('w', pts(x1, 0, x2, 0), 20)];

  it('have a door frame inside the opening that always leaves room for a leaf', () => {
    expect(doorFrame(op('w', 0, 100, 90), 0.01)).toBeCloseTo(5);
    expect(doorFrame(op('w', 0, 100, 90, { frame: 0.1 }), 0.01)).toBeCloseTo(10);
    expect(doorFrame(op('w', 0, 100, 90, { frame: 0 }), 0.01)).toBe(0);
    expect(doorFrame(op('w', 0, 100, 90, { frame: 0.6 }), 0.01)).toBe(22.5);
    expect(doorFrame(op('w', 0, 100, 90), 0.01, 12)).toBe(3);
    expect(doorFrame(op('w', 0, 100, 90, { type: 'window' }), 0.01)).toBe(0);
  });
  it('attach to the parallel wall they lie on', () => {
    const walls = [wall('h', pts(0, 0, 400, 0), 20), wall('v', pts(400, 0, 400, 300), 20)];
    const loose = { id: 'x', type: 'window' as const, a: { x: 400, y: 90 }, b: { x: 400, y: 10 } };
    expect(isLoose(loose)).toBe(true);
    const [o] = attachOpenings([loose], walls);
    expect(isLoose(o)).toBe(false);
    expect(o).toMatchObject({ id: 'x', wall: 'v', seg: 0, pos: 50, width: 80 });
  });
  it('keep their distance from the end that stays', () => {
    const o = [op('w', 0, 100)];
    expect(mid(carryOpenings(o, line(0, 400), line(0, 600)), line(0, 600))).toEqual([[100, 0]]);
    expect(mid(carryOpenings(o, line(0, 400), line(-200, 400)), line(-200, 400))).toEqual([[100, 0]]);
  });
  it('turn with the wall, and move along when all of it moves', () => {
    const turned = [wall('w', pts(0, 0, 0, 400), 20)];
    expect(mid(carryOpenings([op('w', 0, 100)], line(0, 400), turned), turned)).toEqual([[0, 100]]);
    const moved = [wall('w', pts(0, 70, 400, 70), 20)];
    expect(mid(carryOpenings([op('w', 0, 100)], line(0, 400), moved), moved)).toEqual([[100, 70]]);
  });
  it('are cut to fit a wall that is too short, and keep their width', () => {
    const [o] = carryOpenings([op('w', 0, 100)], line(0, 400), line(0, 50));
    expect(o.width).toBe(80);
    expect(placeOpenings([o], line(0, 50))[0]).toMatchObject({ from: 0, to: 50, width: 50 });
  });
  it('survive splitting and removing a bend', () => {
    const walls = [wall('w', pts(0, 0, 200, 0, 400, 0), 20)];
    const all = [op('w', 0, 60), op('w', 1, 100, 80, { id: 'p' })];
    const split = edited(walls, all, splitWall('w', 1));
    expect(split.walls).toHaveLength(2);
    expect(mid(split.openings, split.walls)).toEqual([[60, 0], [300, 0]]);
    const straight = edited(walls, all, removePoint('w', 1));
    expect(straight.openings.map((o) => o.seg)).toEqual([0, 0]);
    expect(mid(straight.openings, straight.walls)).toEqual([[60, 0], [300, 0]]);
  });
  it('look the same after joining a wall that has to be reversed', () => {
    const walls = [wall('a', pts(400, 0, 0, 0), 20), wall('b', pts(400, 0, 400, 300), 20)];
    const r = edited(walls, [op('a', 0, 100)], mergeWalls({ keepId: 'b' }));
    expect(r.walls).toHaveLength(1);
    expect(mid(r.openings, r.walls)).toEqual([[300, 0]]);
    expect(r.openings[0]).toMatchObject({ wall: 'b', flipSide: true, flipHinge: true });
  });
  it.each([0, 1, 2, 3])('go only with their own segment when side %i of a room is deleted', (seg) => {
    const all = [0, 1, 2, 3].map((i) => op('r', i, 150, 80, { id: String(i) }));
    const before = mid(all, [room()]);
    const r = edited([room()], all, removeSegment('r', seg));
    expect(r.openings.map((o) => o.id)).toEqual(['0', '1', '2', '3'].filter((id) => id !== String(seg)));
    expect(mid(r.openings, r.walls)).toEqual(before.filter((_, i) => i !== seg));
  });
  it('disappear with their wall', () => {
    expect(edited(line(0, 400), [op('w', 0, 100)], removeWall('w')).openings).toEqual([]);
  });
  it('find the nearest free room between corners and each other', () => {
    const walls = [wall('w', pts(0, 0, 400, 0, 400, 300), 20, 40)];
    const [seg] = placeOpenings([op('w', 0, 200)], walls).map((x) => x.seg);
    expect(findRoom(seg, walls, [], 500, 80)).toBe(340);
    expect(findRoom(seg, walls, [], -20, 80)).toBe(40);
    const other = [op('w', 0, 200)];
    expect(findRoom(seg, walls, other, 190, 80)).toBe(120);
    expect(findRoom(seg, walls, other, 210, 80)).toBe(280);
    expect(findRoom(seg, walls, other, 200, 80, 'o')).toBe(200);
    expect(findRoom(seg, walls, other, 200, 170)).toBeNull();
  });
  it('resize one edge up to the next opening, never below the minimum', () => {
    const all = [op('w', 0, 100), op('w', 0, 300, 80, { id: 'p' })];
    const [o] = placeOpenings(all, line(0, 400));
    const to = (edge: 'a' | 'b', x: number) => resizeOpening(o, edge, { x, y: 5 }, line(0, 400), all, 20);
    expect(to('b', 200)).toEqual({ pos: 130, width: 140 });
    expect(to('b', 390)).toEqual({ pos: 160, width: 200 });
    expect(to('a', -50)).toEqual({ pos: 70, width: 140 });
    expect(to('a', 139)).toEqual({ pos: 130, width: 20 });
  });
});

describe('wall-mounted elements', () => {
  const el = (x: number, y: number, rot: number, kind: El['kind'] = 'socket'): El => ({ id: 'e', kind, x, y, rot });
  const spot = ([e]: El[]) => [Math.round(e.x * 100) / 100, Math.round(e.y * 100) / 100, Math.round(((e.rot % 360) + 360) % 360)];
  const line = (x1: number, x2: number, t = 20) => [wall('w', pts(x1, 0, x2, 0), t)];
  const edited = (walls: Wall[], elements: El[], edit: Parameters<typeof editAll>[1], opts?: Parameters<typeof editAll>[2]) => {
    const { walls: after, follow } = editAll(walls, edit, opts);
    return spot(carryElements(elements, walls, after, follow));
  };

  it.each([[10, 90], [-10, 270]])('stay on their side of the wall (%i)', (y, rot) => {
    const e = [el(100, y, rot)];
    expect(spot(carryElements(e, line(0, 400), line(0, 600)))).toEqual([100, y, rot]);
    expect(spot(carryElements(e, line(0, 400), line(-200, 400)))).toEqual([100, y, rot]);
    expect(spot(carryElements(e, line(0, 400), line(0, 400, 50)))).toEqual([100, y * 2.5, rot]);
    expect(spot(carryElements(e, line(0, 400), [wall('w', pts(0, 0, 0, 400), 20)]))).toEqual([-y, 100, (rot + 90) % 360]);
  });
  it('are lights only when they are a cable from the wall', () => {
    const light = el(100, 10, 90, 'light');
    expect(spot(carryElements([light], line(0, 400), line(0, 400, 50)))).toEqual([100, 10, 90]);
    expect(spot(carryElements([{ ...light, wireOut: true }], line(0, 400), line(0, 400, 50)))).toEqual([100, 25, 90]);
  });
  it('are pushed along by a wall that moves in, not into it', () => {
    const corner = (x: number) => [wall('w', pts(0, 0, x, 0, x, 300), 20, 40)];
    expect(spot(carryElements([el(300, 10, 90)], corner(400), corner(200)))).toEqual([180, 10, 90]);
  });
  it('survive splitting, removing a bend and joining a reversed wall', () => {
    const bent = [wall('w', pts(0, 0, 200, 0, 400, 0), 20)];
    expect(edited(bent, [el(300, 10, 90)], splitWall('w', 1))).toEqual([300, 10, 90]);
    expect(edited(bent, [el(300, 10, 90)], removePoint('w', 1))).toEqual([300, 10, 90]);
    const two = [wall('a', pts(400, 0, 0, 0), 20), wall('b', pts(400, 0, 400, 300), 20)];
    expect(edited(two, [el(100, -10, 270)], mergeWalls({ keepId: 'b' }))).toEqual([100, -10, 270]);
  });
  it('stay where they are when their wall is deleted', () => {
    expect(edited(line(0, 400), [el(100, 10, 90)], removeWall('w'))).toEqual([100, 10, 90]);
  });
  it('return to the face after a thickness change that left them behind', () => {
    expect(spot(reseatElements([el(100, 10, 90)], line(0, 400, 40)))).toEqual([100, 20, 90]);
    expect(spot(reseatElements([el(100, 20, 90)], line(0, 400, 28)))).toEqual([100, 14, 90]);
  });
  it('do not move if they are lights, stand free, or face another way', () => {
    for (const e of [el(100, 10, 90, 'light'), el(100, 60, 90), el(100, 10, 0), el(500, 10, 90)]) {
      const [same] = carryElements([e], line(0, 400), [wall('w', pts(0, 70, 400, 70), 20)]);
      expect(same).toBe(e);
    }
  });
});
