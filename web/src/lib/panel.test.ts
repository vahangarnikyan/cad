import { describe, expect, it } from 'vitest';
import type { BoxBuild, El, Floor, PanelSetup, Project } from '../types';
import { RANGES } from './enclosures';
import { addIsolator, addRcd, circuitWith, circuitsOf, connectTo, deviceName, editBuild, layoutPanel, moveBehind, moveDevice, panelDevices, panelOf, rcdGroups, removeGroup, smallestFit, supplyCut, type Circuit } from './panel';
import { rebuildSwitchWires, resolveWiring, setSource } from './wiring';

const settings = resolveWiring();
const el = (id: string, kind: El['kind'], more: Partial<El> = {}): El => ({ id, kind, x: 0, y: 0, rot: 0, ...more });
const floor = (id: string, idx: number, elements: El[]): Floor =>
  ({ id, idx, name: id, ceiling_height: 3, scale: 0.01, design: { walls: [], openings: [], rooms: [], elements, wires: [] } }) as unknown as Floor;
function house() {
  const g = floor('Ground', 0, [
    el('e', 'power_entry'), el('m', 'main_box'), el('L', 'local_box', { boxType: 'lighting' }), el('S', 'local_box', { boxType: 'sockets' }), el('r', 'riser'),
    el('l', 'light'), el('s', 'socket'), el('cooker', 'socket', { label: 'Cooker' }), el('k', 'switch', { controls: ['l'] }),
  ]);
  const u = floor('Upstairs', 1, [el('r', 'riser'), el('S2', 'local_box', { boxType: 'sockets' }), el('s2', 'socket')]);
  for (const [f, child, source] of [[g, 'm', 'e'], [g, 'L', 'm'], [g, 'S', 'm'], [g, 'cooker', 'm'], [g, 'l', 'L'], [g, 's', 'S'], [u, 'S2', 'r'], [u, 's2', 'S2']] as const) expect(setSource(f.design, child, source)).toBeNull();
  rebuildSwitchWires(g.design, settings);
  return { floors: [g, u], settings: {} } as unknown as Project;
}
const circuits = (p: Project) => circuitsOf(p, p.floors[0], 'm', settings);
const many = (n: number, type: Circuit['type'] = 'socket', level = 0): Circuit[] =>
  Array.from({ length: n }, (_, i) => ({ id: type + i + (level || ''), name: type + i, short: type + i, fed: type + i, areas: [], type, cut: 2.5, cable: 2.5, floor: { id: 'f' + level, idx: level, name: 'Floor ' + level } }));
const box = (id: string, type: 'socket_feeder' | 'light_feeder', x: number, level = 0): Circuit => ({ ...many(1, type, level)[0], id, name: id, box: { x, y: 0 } });
const setup = (more: Partial<PanelSetup> = {}): PanelSetup => ({ range: 'custom', rows: 2, cols: 12, rcd: true, rcdBy: 'floor', ...more });
/** Without the isolator, which most tests are not about. */
const some = (c: Circuit[], s: PanelSetup) => panelDevices(c, s, 10).filter((d) => d.kind !== 'isolator');
const order = (c: Circuit[], s: PanelSetup) => some(c, s).map((d) => d.id);

describe('circuits', () => {
  it('are the cables that leave the box, also those to another floor', () => {
    expect(circuits(house()).map((c) => [c.id, c.name, c.type])).toEqual([
      ['S', 'Socket box 2', 'socket_feeder'],
      ['S2', 'Socket box 1 (Upstairs)', 'socket_feeder'],
      ['cooker', 'Cooker', 'socket'],
      ['L', 'Lighting box 1', 'light_feeder'],
    ]);
  });
  it('go by their thinnest cable, wherever it is', () => {
    const p = house();
    const cut = (id: string) => circuits(p).find((c) => c.id === id)!.cut;
    expect([cut('S'), cut('S2'), cut('L')]).toEqual([2.5, 2.5, 1.5]);
    p.floors[1].design.wires.find((w) => w.from === 's2')!.cut = 1.5;
    p.floors[0].design.wires.find((w) => w.from === 'cooker')!.cut = 6;
    expect([cut('S2'), cut('cooker')]).toEqual([1.5, 6]);
    // The light itself on a thick cable: its switch run is still thin.
    p.floors[0].design.wires.find((w) => w.from === 'l')!.cut = 2.5;
    expect(cut('L')).toBe(1.5);
  });
});

describe('the circuit of something on the plan', () => {
  const p = house();
  const on = (type: string, id: string, floor = p.floors[0]) => circuitWith(circuits(p), p, floor, 'm', { type, id });
  const wireFrom = (id: string, floor = p.floors[0]) => floor.design.wires.find((w) => w.from === id)!.id;
  it('is found for what it feeds, its box and its switches', () => {
    expect(['s', 'S', 'l', 'L', 'k', 'cooker'].map((id) => on('element', id))).toEqual(['S', 'S', 'L', 'L', 'L', 'cooker']);
    expect(['m', 'e', 'r'].map((id) => on('element', id))).toEqual([null, null, null]);
    expect(on('wall', 's')).toBeNull();
  });
  it('is found for cables', () => {
    expect(['s', 'S', 'l', 'k', 'm'].map((id) => on('wire', wireFrom(id)))).toEqual(['S', 'S', 'L', 'L', 'main']);
    expect(on('wire', 'gone')).toBeNull();
  });
  it('is found on and from another floor', () => {
    const up = p.floors[1];
    expect(on('element', 's2', up)).toBe('S2');
    expect(on('wire', wireFrom('S2', up) + ':leg')).toBe('S2');
    expect(on('element', 's2')).toBeNull();
  });
});

describe('names of circuits', () => {
  /** Rooms of 3 x 3 m side by side, named after the list; null for one without a label. Room n goes from 300n to 300n + 300. */
  const withRooms = (f: Floor, names: (string | null)[]) => {
    const end = names.length * 300;
    const line = (...points: [number, number][]) => ({ id: points.join(), points: points.map(([x, y]) => ({ x, y })), thickness: points.slice(1).map(() => 10) });
    f.design.walls = [line([0, 0], [end, 0], [end, 300], [0, 300], [0, 0]), ...names.slice(1).map((_, i) => line([300 * (i + 1), 0], [300 * (i + 1), 300]))];
    f.design.rooms = names.flatMap((name, i) => (name ? [{ id: 'room' + i, name, x: 300 * i + 150, y: 50 }] : []));
    return f;
  };
  const inRoom = (n: number) => ({ x: 300 * n + 150, y: 150 });
  /** A main box with circuits, each a local box, if asked for, with what it feeds: kind and room. */
  const home = (rooms: (string | null)[], list: { box?: 'sockets' | 'lighting'; label?: string; in?: number; feeds: [El['kind'], number][] }[]) => {
    const f = withRooms(floor('Ground', 0, [el('e', 'power_entry'), el('m', 'main_box')]), rooms);
    const links: [string, string][] = [['m', 'e']];
    list.forEach((c, i) => {
      const top = c.box ? 'box' + i : 'm';
      if (c.box) f.design.elements.push(el(top, 'local_box', { boxType: c.box, label: c.label, ...inRoom(c.in ?? 0) }));
      if (c.box) links.push([top, 'm']);
      c.feeds.forEach(([kind, room], k) => {
        f.design.elements.push(el(`${i}-${k}`, kind, { ...inRoom(room), label: c.box ? undefined : c.label }));
        links.push([`${i}-${k}`, top]);
      });
    });
    for (const [child, source] of links) expect(setSource(f.design, child, source)).toBeNull();
    return { floors: [f], settings: {} } as unknown as Project;
  };
  const names = (p: Project) => circuits(p).map((c) => c.name);

  it('say which areas they serve, wherever the box hangs', () => {
    expect(names(home(['Kitchen', 'Hall'], [{ box: 'sockets', in: 1, feeds: [['socket', 0], ['socket', 0]] }]))).toEqual(['Kitchen sockets']);
    expect(names(home(['Kitchen', 'Hall'], [{ box: 'sockets', feeds: [['socket', 0], ['socket', 1], ['socket', 1]] }]))).toEqual(['Hall + Kitchen sockets']);
    const [c] = circuits(home(['Kitchen', 'Hall', 'Bath'], [{ box: 'lighting', feeds: [['light', 0], ['light', 0], ['light', 1], ['light', 2]] }]));
    expect([c.name, c.short, c.fed]).toEqual(['Kitchen + 2 more lights', 'Kitchen + 2 more', 'Lighting box 1']);
    expect(c.areas).toEqual([{ name: 'Kitchen', count: 2 }, { name: 'Hall', count: 1 }, { name: 'Bath', count: 1 }]);
  });
  it('join the labels of one area', () => {
    const p = home(['Kitchen'], [{ box: 'sockets', feeds: [['socket', 0], ['socket', 0]] }]);
    p.floors[0].design.rooms.push({ id: 'l', name: 'Living Room', x: 100, y: 200 });
    expect(names(p)).toEqual(['Kitchen, Living Room sockets']);
  });
  it('go by the separators in an open space', () => {
    const p = home(['Kitchen'], [{ box: 'sockets', feeds: [['socket', 0], ['socket', 0]] }, { box: 'sockets', feeds: [['socket', 0], ['socket', 0]] }]);
    const d = p.floors[0].design;
    d.rooms.push({ id: 'l', name: 'Living Room', x: 250, y: 200 });
    for (const e of d.elements) if (e.id.startsWith('1-')) e.x = 250;
    expect(names(p)).toEqual(['Kitchen, Living Room sockets 1', 'Kitchen, Living Room sockets 2']);
    d.separators = [{ id: 's', points: [{ x: 200, y: 0 }, { x: 200, y: 300 }] }];
    expect(names(p)).toEqual(['Kitchen sockets', 'Living Room sockets']);
  });
  it('say what is on them', () => {
    expect(names(home(['Bath'], [{ feeds: [['socket', 0]] }, { box: 'lighting', feeds: [['fan', 0]] }]))).toEqual(['Bath socket', 'Bath fan']);
    expect(names(home(['Bath'], [{ box: 'lighting', feeds: [['light', 0], ['fan', 0]] }]))).toEqual(['Bath lights']);
  });
  it('are numbered when they would be the same', () => {
    const c = circuits(home(['Kitchen'], [{ box: 'sockets', feeds: [['socket', 0], ['socket', 0]] }, { box: 'sockets', feeds: [['socket', 0], ['socket', 0]] }, { box: 'lighting', feeds: [['light', 0]] }]));
    expect(c.map((x) => [x.name, x.short])).toEqual([['Kitchen sockets 1', 'Kitchen 1'], ['Kitchen sockets 2', 'Kitchen 2'], ['Kitchen light', 'Kitchen']]);
  });
  it('can be told apart on the devices too', () => {
    const one = circuits(home(['Kitchen'], [{ box: 'sockets', feeds: [['socket', 0], ['socket', 0]] }, { feeds: [['socket', 0]] }]));
    expect(one.map((c) => [c.name, c.short])).toEqual([['Kitchen sockets 1', 'Kitchen 1'], ['Kitchen socket 2', 'Kitchen 2']]);
    const p = house();
    for (const f of p.floors) withRooms(f, ['Hall']).design.elements.forEach((e) => Object.assign(e, inRoom(0)));
    expect(circuits(p).map((c) => c.short)).toEqual(['Hall', 'Hall (Upstairs)', 'Cooker', 'Hall']);
  });
  it('are the user\'s own where there is a label', () => {
    expect(names(home(['Kitchen'], [{ label: 'Cooker', feeds: [['socket', 0]] }, { box: 'sockets', label: 'Worktop', feeds: [['socket', 0]] }]))).toEqual(expect.arrayContaining(['Cooker', 'Worktop']));
  });
  it('stay those of the boxes without a labeled area', () => {
    expect(names(home([null], [{ box: 'sockets', feeds: [['socket', 0]] }, { box: 'lighting', feeds: [] }]))).toEqual(['Socket box 1', 'Lighting box 2']);
    expect(names(home(['Hall', null], [{ box: 'sockets', feeds: [['socket', 0], ['socket', 1], ['socket', 1]] }]))).toEqual(['Area 1 + Hall sockets']);
  });
  it('do not depend on where the switches are', () => {
    const p = home(['Bath', 'Hall'], [{ box: 'lighting', feeds: [['light', 0]] }]);
    p.floors[0].design.elements.push(el('k', 'switch', { ...inRoom(1), controls: ['0-0'] }));
    rebuildSwitchWires(p.floors[0].design, settings);
    expect(names(p)).toEqual(['Bath light']);
  });
  it('have the floor, when that is another one', () => {
    const p = house();
    withRooms(p.floors[1], ['Bedroom']);
    Object.assign(p.floors[1].design.elements.find((e) => e.id === 's2')!, inRoom(0));
    expect(circuits(p).find((c) => c.id === 'S2')).toMatchObject({ name: 'Bedroom socket (Upstairs)', short: 'Bedroom', fed: 'Socket box 1 (Upstairs)' });
  });
});

describe('devices', () => {
  it('are rated by the cables, unless chosen by hand', () => {
    const p = house();
    const rating = (s: PanelSetup) => Object.fromEntries(panelDevices(circuits(p), s, supplyCut(p.floors[0], 'm', settings)).map((d) => [d.id, [d.rating, !!d.tooHigh]]));
    expect(rating(setup())).toEqual({ main: [50, false], 'isolator:1': [63, false], 'sockets@Ground': [63, false], 'lighting@Ground': [63, false], 'sockets@Upstairs': [63, false], S: [16, false], S2: [16, false], cooker: [16, false], L: [10, false] });
    expect(rating(setup({ mainRating: 63, circuits: { L: { rating: 16 }, S: { rating: 25 } } }))).toMatchObject({ main: [63, true], L: [16, false], S: [25, true] });
  });
  it('are grouped behind RCDs, with sockets apart from lights', () => {
    expect(order([...many(2), ...many(1, 'light')], setup())).toEqual(['main', 'sockets@f0', 'socket0', 'socket1', 'lighting@f0', 'light0']);
    expect(order([...many(1), ...many(1, 'light')], setup({ rcd: false }))).toEqual(['main', 'socket0', 'light0']);
  });
  it('have one RCD for all sockets and one for all lights of every floor', () => {
    const c = [...many(8), ...many(1, 'socket', 1), ...many(2, 'light'), ...many(1, 'fan', 1)];
    const rcds = panelDevices(c, setup(), 10).filter((d) => d.kind === 'rcd');
    expect(rcds.map((d) => [d.id, d.label])).toEqual([['sockets@f0', 'Sockets (Floor 0)'], ['lighting@f0', 'Lights (Floor 0)'], ['sockets@f1', 'Sockets (Floor 1)'], ['lighting@f1', 'Lights (Floor 1)']]);
    expect([...rcdGroups(many(8), setup()).values()]).toEqual(Array(8).fill('sockets@f0'));
  });
  it('have one RCD per socket box with the closest lighting box of its floor', () => {
    const c = [box('S1', 'socket_feeder', 0), box('S2', 'socket_feeder', 100), box('S3', 'socket_feeder', 500), box('U', 'socket_feeder', 0, 1), ...many(1), box('L1', 'light_feeder', 90), box('L2', 'light_feeder', 20)];
    expect(order(c, setup({ rcdBy: 'boxes' }))).toEqual(['main', 'box@S1', 'S1', 'L2', 'box@S2', 'S2', 'L1', 'box@S3', 'S3', 'sockets@f0', 'socket0', 'box@U', 'U']);
    expect(panelDevices(c, setup({ rcdBy: 'boxes' }), 10).find((d) => d.kind === 'rcd')!.label).toBe('S1 + L2');
  });
  it('ignore a chosen RCD that the other way of grouping does not have', () => {
    const c = [box('S1', 'socket_feeder', 0), box('S2', 'socket_feeder', 100)];
    const circuits = { S1: { rcd: 'box@S2' } };
    expect([...rcdGroups(c, setup({ rcdBy: 'boxes', circuits })).values()]).toEqual(['box@S2', 'box@S2']);
    expect([...rcdGroups(c, setup({ circuits })).values()]).toEqual(['sockets@f0', 'sockets@f0']);
  });
  it('can be put behind another RCD or none', () => {
    const key = 'extra:1';
    const s = setup({ circuits: { socket0: { rcd: null }, socket1: { rcd: key }, socket2: { rcd: 'lighting@f0' } } });
    expect(order([...many(4), ...many(1, 'light')], s)).toEqual(['main', 'socket0', 'sockets@f0', 'socket3', 'lighting@f0', 'socket2', 'light0', key, 'socket1']);
  });
});

describe('own build', () => {
  const rooms = [box('S1', 'socket_feeder', 0), box('S2', 'socket_feeder', 100), box('L1', 'light_feeder', 0), box('L2', 'light_feeder', 100)];
  const tree = (c: Circuit[], s: PanelSetup) => panelDevices(c, s, 10).map((d) => `${d.id} < ${d.feeder ?? 'main'}`).slice(1);
  const edited = (c: Circuit[], s: PanelSetup, change: (b: BoxBuild) => void) => setup({ ...s, build: editBuild(c, s, change) });
  it('starts as it was, with everything behind one isolator', () => {
    const s = setup({ rcdBy: 'boxes' });
    const start = ['isolator:1 < main', 'box@S1 < isolator:1', 'S1 < box@S1', 'L1 < box@S1', 'box@S2 < isolator:1', 'S2 < box@S2', 'L2 < box@S2'];
    expect(tree(rooms, s)).toEqual(start);
    expect(tree(rooms, edited(rooms, s, () => {}))).toEqual(start);
  });
  it('puts two rooms behind one RCD, and gives them back when it is removed', () => {
    let id = '';
    let s = edited(rooms, setup({ rcdBy: 'boxes' }), (b) => {
      id = addRcd(b);
      for (const c of rooms) connectTo(b, c.id, id);
      removeGroup(b, 'box@S1');
      removeGroup(b, 'box@S2');
    });
    expect(tree(rooms, s)).toEqual(['isolator:1 < main', `${id} < isolator:1`, ...['S1', 'S2', 'L1', 'L2'].map((c) => `${c} < ${id}`)]);
    expect(panelDevices(rooms, s, 10).find((d) => d.kind === 'rcd')!.label).toBe('Sockets + lights');
    s = edited(rooms, s, (b) => removeGroup(b, id));
    expect(tree(rooms, s)).toEqual(['isolator:1 < main', ...['S1', 'S2', 'L1', 'L2'].map((c) => `${c} < isolator:1`)]);
    s = edited(rooms, s, (b) => removeGroup(b, 'isolator:1'));
    expect(tree(rooms, s)).toEqual(['S1 < main', 'S2 < main', 'L1 < main', 'L2 < main']);
  });
  it('keeps a circuit protected when it goes behind another isolator', () => {
    const c = many(3);
    let second = '';
    let s = edited(c, setup(), (b) => moveBehind(b, 'socket0', (second = addIsolator(b)), c));
    expect(tree(c, s)).toEqual(['isolator:1 < main', 'sockets@f0 < isolator:1', 'socket1 < sockets@f0', 'socket2 < sockets@f0', `${second} < main`, `extra:1 < ${second}`, 'socket0 < extra:1']);
    // The next one joins it, and the last one takes its RCD along.
    s = edited(c, s, (b) => moveBehind(b, 'socket1', second, c));
    s = edited(c, s, (b) => moveBehind(b, 'socket2', second, c));
    expect(tree(c, s)).toEqual(['isolator:1 < main', `${second} < main`, `sockets@f0 < ${second}`, 'socket2 < sockets@f0', `extra:1 < ${second}`, 'socket0 < extra:1', 'socket1 < extra:1']);
  });
  it('puts new cables with their kind, or marks them as new', () => {
    const s = edited(many(2), setup(), (b) => (b.rcds[0].name = 'Kitchen'));
    const later = panelDevices([...many(3), ...many(1, 'light')], s, 10);
    expect(later.filter((d) => d.kind === 'breaker').map((d) => [d.id, d.feeder, d.fresh])).toEqual([['light0', 'isolator:1', true], ['socket0', 'sockets@f0', false], ['socket1', 'sockets@f0', false], ['socket2', 'sockets@f0', false]]);
    expect(deviceName(later.find((d) => d.kind === 'rcd')!)).toBe('Kitchen');
  });
});

describe('layout', () => {
  it('never splits a device over two rows', () => {
    // Main breaker 2 + 4 circuits, then an RCD that needs 2 where only 1 is left.
    const c = [...many(3), ...many(1, 'light')];
    const { rows, overflow } = layoutPanel(some(c, setup()), [2, 8]);
    expect(rows.map((r) => r.map((s) => [s.device.id, s.at]))).toEqual([[['main', 0], ['sockets@f0', 2], ['socket0', 4], ['socket1', 5], ['socket2', 6]], [['lighting@f0', 0], ['light0', 2]]]);
    expect(overflow).toEqual([]);
  });
  it('reports what does not fit, and the smallest size that does', () => {
    const devices = some(many(10), setup()); // 2 + 2 + 10 modules
    expect(layoutPanel(devices, [1, 12]).overflow.map((d) => d.id)).toEqual(['socket8', 'socket9']);
    expect(smallestFit(devices, 'abb-mistral41f')).toEqual([1, 18]);
    expect(smallestFit(devices, 'schneider-easy9')).toEqual([2, 12]);
    expect(smallestFit(devices, 'custom', 10)).toEqual([2, 10]);
    expect(smallestFit(some(many(90), setup()), 'schneider-easy9')).toBeNull();
  });
  describe('by hand', () => {
    const devices = some([...many(3), ...many(1, 'light')], setup());
    const get = (id: string) => devices.find((d) => d.id === id)!;
    const start = layoutPanel(devices, [2, 12]); // main 0, sockets 2, socket0-2 4-6, lighting 7, light0 9
    const shown = (l: ReturnType<typeof layoutPanel>) => l.rows.map((r) => r.map((s) => `${s.device.id} ${s.at}`));
    const after = (id: string, row: number, at: number) => {
      const m = moveDevice(start, get(id), row, at, 12);
      return m && shown(layoutPanel(devices, [2, 12], m.places));
    };
    it('moves one device and leaves the others', () => {
      expect(after('light0', 1, 5)).toEqual([['main 0', 'sockets@f0 2', 'socket0 4', 'socket1 5', 'socket2 6', 'lighting@f0 7'], ['light0 5']]);
    });
    it('changes places with what is wholly in the way', () => {
      expect(after('light0', 0, 4)![0]).toEqual(['main 0', 'sockets@f0 2', 'light0 4', 'socket1 5', 'socket2 6', 'lighting@f0 7', 'socket0 9']);
      expect(after('lighting@f0', 0, 4)![0]).toEqual(['main 0', 'sockets@f0 2', 'lighting@f0 4', 'socket2 6', 'socket0 7', 'socket1 8', 'light0 9']);
      expect(after('lighting@f0', 0, 1)).toBeNull();
      expect(after('sockets@f0', 0, 3)![0].slice(0, 3)).toEqual(['main 0', 'socket0 2', 'sockets@f0 3']);
      expect(after('light0', 0, 2)).toBeNull();
      expect(after('light0', 1, 12)).toBeNull();
    });
    it('gives new devices the first free place, and keeps places through a smaller box', () => {
      const { places } = moveDevice(start, get('light0'), 1, 5, 12)!;
      const more = some([...many(4), ...many(1, 'light')], setup());
      expect(shown(layoutPanel(more, [2, 12], places))[0]).toContain('socket3 9');
      expect(shown(layoutPanel(devices, [1, 12], places))[0]).toContain('light0 9');
      expect(layoutPanel(devices, [1, 9], places).overflow.map((d) => d.id)).toEqual(['light0']);
      expect(smallestFit(devices, 'custom', 9, places)).toEqual([2, 9]);
    });
  });
  it('starts from a size that exists', () => {
    const p = panelOf(el('m', 'main_box'));
    expect(p.rcd).toBe(true);
    expect(RANGES.find((r) => r.id === p.range)!.sizes).toContainEqual([p.rows, p.cols]);
  });
});
