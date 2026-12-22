import { describe, expect, it } from 'vitest';
import type { El, Floor, FloorDesign } from '../types';
import { cableCores, clashingSwitches, groupOf, switchRole } from './switches';
import { byId, joinSwitchBox, pickSource, rebuildSwitchWires, removeElement, resolveWiring, setSource, summarize, supplyWire } from './wiring';

const el = (id: string, kind: El['kind'], x: number, more: Partial<El> = {}): El => ({ id, kind, x, y: 0, rot: 90, ...more });
const sw = (id: string, x: number, ...controls: string[]) => el(id, 'switch', x, { controls });
/** A lighting box at 0 with two lights in a chain, and the given switches. */
function room(...switches: El[]): FloorDesign {
  const d: FloorDesign = { walls: [], openings: [], rooms: [], wires: [], elements: [el('box', 'local_box', 0, { boxType: 'lighting' }), el('l1', 'light', 100), el('l2', 'light', 200), ...switches] };
  setSource(d, 'l1', 'box');
  setSource(d, 'l2', 'l1');
  return d;
}
const viaBox = resolveWiring();
const direct = resolveWiring({ switchMode: 'direct' });
const runs = (d: FloorDesign, settings = viaBox) => {
  rebuildSwitchWires(d, settings);
  return d.wires.filter((w) => w.kind === 'switch').map((w) => `${w.from}>${w.to} ${cableCores(d, w, settings)}`);
};
const roles = (d: FloorDesign) => d.elements.filter((e) => e.kind === 'switch').map((e) => switchRole(d, e));

describe('switches for the same lights', () => {
  it('stay ordinary alone', () => {
    const d = room(sw('a', 300, 'l1', 'l2'), sw('b', 400), sw('c', 500));
    expect(roles(d)).toEqual(['single', 'single', 'single']);
    expect(runs(d)).toEqual(['a>box 3']);
    expect(runs(d, direct)).toEqual(['a>l1 3']);
  });
  it('become two-way in pairs, whatever the order of their links', () => {
    const d = room(sw('a', 300, 'l1', 'l2'), sw('b', 900, 'l2', 'l1'));
    expect(roles(d)).toEqual(['two_way', 'two_way']);
    expect(runs(d).sort()).toEqual(['a>box 4', 'b>box 4']);
    // From the far switch to the one near the lights, and on to the first light.
    expect(runs(d, direct)).toEqual(['b>a 4', 'a>l1 3']);
  });
  it('get intermediate ones in between', () => {
    const d = room(sw('a', 300, 'l1'), sw('b', 900, 'l1'), sw('c', 500, 'l1'), sw('d', 700, 'l1'));
    expect(groupOf(d, byId(d, 'c')!).map((e) => e.id)).toEqual(['b', 'd', 'c', 'a']);
    expect(roles(d)).toEqual(['two_way', 'two_way', 'intermediate', 'intermediate']);
    expect(runs(d).sort()).toEqual(['a>box 4', 'b>box 4', 'c>box 5', 'd>box 5']);
    expect(runs(d, direct)).toEqual(['b>d 4', 'd>c 4', 'c>a 4', 'a>l1 3']);
    removeElement(d, viaBox, 'c');
    removeElement(d, viaBox, 'd');
    expect(roles(d)).toEqual(['two_way', 'two_way']);
  });
  it('end next to the light that the cable goes to, not to one fed from it', () => {
    const d = room(sw('a', 230, 'l1', 'l2'), sw('b', 40, 'l1', 'l2'));
    expect(runs(d, direct)).toEqual(['a>b 4', 'b>l1 3']);
  });
  it('use one box, from which the last switch goes on to lights of another', () => {
    const d = room(sw('a', 300, 'l1', 'x'), sw('b', 400, 'l1', 'x'));
    d.elements.push(el('box2', 'local_box', 5000, { boxType: 'lighting' }), el('x', 'light', 5100));
    setSource(d, 'x', 'box2');
    const list = runs(d);
    expect(list.filter((r) => r.endsWith('>box 4'))).toHaveLength(2);
    expect(list.filter((r) => r.includes('>box2'))).toHaveLength(1);
    expect(list.find((r) => r.includes('>box2'))).toMatch(/ 3$/);
  });
  it('control fans like lights, with one more wire for a timer', () => {
    const d = room(sw('a', 300, 'l1', 'f'), sw('b', 400));
    d.elements.push(el('f', 'fan', 50));
    const src = pickSource(d, viaBox, byId(d, 'f')!)!;
    expect(src.id).toBe('box');
    setSource(d, 'f', src.id);
    const fan = () => cableCores(d, supplyWire(d, 'f')!, viaBox);
    expect(runs(d)).toEqual(['a>box 3']);
    expect(fan()).toBe(3);
    byId(d, 'f')!.timer = true;
    expect(fan()).toBe(4);
    // Directly from the switch comes the switched phase, so the supply needs no more than the constant one.
    expect(runs(d, direct).sort()).toEqual(['a>f 3', 'a>l1 3']);
    expect(fan()).toBe(3);
    const sum = summarize(d, viaBox, { ceiling_height: 3, scale: 0.01 } as Floor);
    expect(sum.counts.fan).toBe(1);
    expect(sum.lengths.fan).toBeGreaterThan(0);
    removeElement(d, viaBox, 'f');
    expect(byId(d, 'a')!.controls).toEqual(['l1']);
  });
  it('share a lighting box with a fan on the same switch', () => {
    const d = room(sw('a', 300, 'l1', 'f'));
    d.elements.push(el('box2', 'local_box', 5000, { boxType: 'lighting' }), el('m', 'main_box', 6000), el('f', 'fan', 5100));
    setSource(d, 'f', 'box2');
    expect(runs(d)).toHaveLength(2);
    expect(joinSwitchBox(d, 'f', ['l1', 'f'])?.id).toBe('box');
    expect(runs(d)).toEqual(['a>box 3']);
    expect(joinSwitchBox(d, 'f', ['l1', 'f'])).toBeNull();
    setSource(d, 'f', 'm');
    expect(joinSwitchBox(d, 'f', ['l1', 'f'])).toBeNull();
  });
  it('clash when they share only some lights', () => {
    const d = room(sw('a', 300, 'l1', 'l2'), sw('b', 400, 'l1'), sw('c', 500));
    expect(clashingSwitches(d).map((e) => e.id)).toEqual(['a', 'b']);
    expect(roles(d)).toEqual(['single', 'single', 'single']);
  });
  it('are counted apart, and so are their cables', () => {
    const d = room(sw('a', 300, 'l1'), sw('b', 400, 'l1'), sw('c', 500, 'l1'), sw('e', 600, 'l2'));
    rebuildSwitchWires(d, viaBox);
    const sum = summarize(d, viaBox, { ceiling_height: 3, scale: 0.01 } as Floor);
    expect(sum.counts).toMatchObject({ switch: 1, 'switch:two_way': 2, 'switch:intermediate': 1 });
    expect(sum.sizes.map((s) => [s.cores, s.cut])).toEqual([[3, 1.5], [4, 1.5], [5, 1.5]]);
    expect(sum.sizes.reduce((t, s) => t + s.length, 0)).toBeCloseTo(sum.total);
  });
  it('order many switches quickly', () => {
    const d = room(...Array.from({ length: 12 }, (_, i) => sw('s' + i, 300 + ((i * 7) % 12) * 100, 'l1')));
    expect(groupOf(d, byId(d, 's0')!).map((e) => e.x)).toEqual(Array.from({ length: 12 }, (_, i) => 1400 - i * 100));
  });
});
