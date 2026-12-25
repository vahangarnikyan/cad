import { describe, expect, it } from 'vitest';
import { nextName } from './openingTypes';
import type { WindowPart, WindowSplit } from '../types';
import { archAt, outlineSize, underArch } from './arch';
import { PRESETS, changeSection, equalParts, glassSize, moveBar, newWindow, openingMarks, planOf, removeSection, sectionAt, sectionProblem, sizedBy, splitSection, windowShape } from './windows';

const layoutOf = (id: string) => PRESETS.find((p) => p.id === id)!.layout;
const widths = (l: WindowPart, w: number, h: number) => windowShape({ layout: l, profile: 0.06 }, w, h).sections.map((s) => [s.box.x2 - s.box.x1, s.box.y2 - s.box.y1].map((v) => +v.toFixed(3)));

describe('layouts of windows', () => {
  it('split a section, next to the others when they lie the same way', () => {
    const two = splitSection(layoutOf('two'), [1], 'x');
    expect([(two.layout as WindowSplit).sizes, two.path]).toEqual([[0.5, 0.25, 0.25], [1]]);
    const across = splitSection(two.layout, [0], 'y');
    expect(across.path).toEqual([0, 0]);
    expect(widths(across.layout, 2, 1)).toEqual([[1, 0.5], [1, 0.5], [0.5, 1], [0.5, 1]]);
  });
  it('take a section out again, back to what it was', () => {
    const cut = splitSection(layoutOf('two'), [0], 'y').layout;
    expect(removeSection(cut, [0, 1])).toEqual(layoutOf('two'));
    expect(removeSection(layoutOf('two'), [1])).toEqual({ opens: 'fixed', glass: 'clear' });
    expect(removeSection(layoutOf('one'), [])).toEqual(layoutOf('one'));
    // What is left over is no split in a split of the same kind.
    const top = removeSection(layoutOf('top'), [0]) as WindowSplit;
    expect([top.dir, top.parts.length]).toEqual(['x', 2]);
  });
  it('move one bar, and leave the other sections alone', () => {
    const moved = moveBar(layoutOf('three'), [], 0, 0.5, 0.1) as WindowSplit;
    expect(moved.sizes.map((s) => +s.toFixed(3))).toEqual([0.5, 0.2, 0.3]);
    expect((moveBar(layoutOf('three'), [], 0, 0.9, 0.1) as WindowSplit).sizes[1]).toBeCloseTo(0.1);
    expect((equalParts(moved, []) as WindowSplit).sizes[2]).toBeCloseTo(1 / 3);
  });
  it('know which split a size belongs to', () => {
    expect(sizedBy(layoutOf('top'), [1, 0], 'x')).toEqual({ path: [1], index: 0 });
    expect(sizedBy(layoutOf('top'), [1, 0], 'y')).toEqual({ path: [], index: 1 });
    expect(sizedBy(layoutOf('two'), [1], 'y')).toBeNull();
  });
  it('change one section only', () => {
    const next = changeSection(layoutOf('two'), [0], { opens: 'tilt' });
    expect([sectionAt(next, [0])?.opens, sectionAt(next, [1])?.opens]).toEqual(['tilt', 'turnRight']);
    expect(sectionAt(layoutOf('two'), [0])?.opens).toBe('fixed');
  });
  it('are cut through on the plan, from the left', () => {
    expect(planOf(layoutOf('top')).map((s) => [s.from, s.to, s.section.opens])).toEqual([[0, 0.5, 'fixed'], [0.5, 1, 'turnRight']]);
    expect(planOf(layoutOf('top'), 0.9).map((s) => s.section.opens)).toEqual(['tilt']);
  });
});

describe('the shape of a window', () => {
  it('has sections that add up to its size, whatever the preset', () => {
    for (const { layout } of PRESETS) {
      const { sections } = windowShape({ layout, profile: 0.07 }, 2, 1.5);
      expect(sections.reduce((sum, s) => sum + (s.box.x2 - s.box.x1) * (s.box.y2 - s.box.y1), 0)).toBeCloseTo(3);
      for (const s of sections) expect(outlineSize(s.glass)).toBeLessThanOrEqual(outlineSize(s.outline));
    }
  });
  it('has glass between the bars, and a handle only where it opens', () => {
    const { sections: [fixed, opens] } = windowShape({ layout: layoutOf('two'), profile: 0.06 }, 1.2, 1.4);
    expect([fixed.pane.x1, fixed.pane.x2].map((v) => +v.toFixed(3))).toEqual([0.06, 0.57]);
    expect([!!fixed.handle, !!opens.handle, opens.pane.x1 > 0.63]).toEqual([false, true, true]);
    // Hinged at the right, so the handle is at the left.
    expect(opens.handle!.x2).toBeLessThan(0.7);
    expect([openingMarks(fixed).length, openingMarks(opens).length]).toEqual([0, 2]);
  });
  it('counts glass, but no panels', () => {
    const all = { ...newWindow(), width: 2, height: 2 };
    const glass = glassSize({ ...all, layout: { opens: 'fixed', glass: 'clear' } });
    expect(glass).toBeCloseTo((2 - 0.14) ** 2);
    expect(glassSize({ ...all, layout: { opens: 'fixed', glass: 'panel' } })).toBe(0);
    expect(glassSize({ ...all, layout: { opens: 'fixed', glass: 'clear' }, arch: 1 })).toBeLessThan(glass);
  });
  it('warns about sections that open and are too large, or slide under an arch', () => {
    const at = (w: number, h: number, opens: 'left' | 'slideLeft' | 'fixed', rise = 0) => {
      const { sections, arch } = windowShape({ layout: { opens, glass: 'clear' }, profile: 0.06 }, w, h, rise);
      return sectionProblem(sections[0], arch);
    };
    expect([at(0.8, 1.4, 'left'), at(4, 2, 'fixed'), at(1.5, 1.4, 'slideLeft')]).toEqual([null, null, null]);
    expect(at(2, 1.4, 'left')).toMatch(/Large/);
    expect(at(1.5, 1.4, 'slideLeft', 0.3)).toMatch(/arch/);
  });
  it('gets the first name that is free', () => {
    expect(nextName('window', ['W1', 'W3'].map((name) => ({ ...newWindow(), id: name, name })))).toBe('W2');
  });
});

describe('arches', () => {
  it('are highest in the middle, and end at the sides', () => {
    const arch = { width: 2, height: 2, rise: 0.5 };
    expect([archAt(arch, 0), archAt(arch, 1), archAt(arch, 2)].map((v) => +v.toFixed(6))).toEqual([1.5, 2, 1.5]);
    expect(archAt(arch, 1, 0.1)).toBeCloseTo(1.9);
  });
  it('cut off as much as a half circle does', () => {
    const o = underArch({ width: 2, height: 2, rise: 1 }, { x1: 0, x2: 2, y1: 0, y2: 2 });
    expect(outlineSize(o)).toBeCloseTo(2 + Math.PI / 2, 1);
    expect(underArch({ width: 2, height: 2, rise: 0 }, { x1: 0, x2: 2, y1: 0, y2: 2 })).toHaveLength(4);
  });
  it('leave what is below them as it is', () => {
    expect(outlineSize(underArch({ width: 2, height: 2, rise: 0.5 }, { x1: 0, x2: 2, y1: 0, y2: 1 }))).toBeCloseTo(2);
  });
});
