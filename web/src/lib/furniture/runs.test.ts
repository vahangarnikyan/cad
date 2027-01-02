import { describe, expect, it } from 'vitest';
import type { Run } from '../../types';
import { addBeside, beside, canRemove, canSplit, changeKind, isTall, kindOf, layRun, moveLine, removeUnit, setWidth, soundRun, splitUnit, swap, unitAt, type Laid, type Place, type Row } from './kit/runs';
import { LOWER, TALL, UPPER } from './kit/units';

const rows = { lower: LOWER, upper: UPPER, tall: TALL };
const sound = (run: unknown) => soundRun(rows, run)!;
const lay = (run: Run, length = 4) => layRun(run, rows, length);
const u = (kind: string, width?: number) => ({ kind, ...(width && { width }) });
const at = (block: number, row: Row, index = 0): Place => ({ block, row, index });
const widths = (laid: Laid, upper = false) => laid.units.filter((x) => (x.row === 'upper') === upper).map((x) => +(x.x[1] - x.x[0]).toFixed(3));
/** What there is, such as "fridge | sink doors / hood". */
const text = (run: Run) => run.map((b) => (isTall(b) ? b.tall.kind : `${b.lower.map((x) => x.kind).join(' ')} / ${b.upper.map((x) => x.kind).join(' ')}`)).join(' | ');
const RUN = sound([{ tall: u('fridge', 0.6) }, { lower: [u('sink', 0.8), u('doors'), u('hob', 0.6)], upper: [u('glass', 0.8), u('doors'), u('hood', 0.6)] }]);

describe('widths', () => {
  it('are as set, and the others share what is left', () => {
    expect(widths(lay(RUN))).toEqual([0.6, 0.8, 2, 0.6]);
    expect(widths(lay(RUN), true)).toEqual([0.8, 2, 0.6]);
    expect(widths(lay(sound([{ lower: [u('doors'), u('drawers', 1), u('doors')], upper: [] }])))).toEqual([1.5, 1, 1.5]);
  });
  it('say what is left, and what does not fit', () => {
    const few = lay(sound([{ lower: [u('sink', 1)], upper: [] }]));
    expect([few.free, few.over.lower, few.spans[0][1]]).toEqual([3, 0, 4]);
    const many = lay(RUN, 1.5);
    expect(many.over.lower).toBeCloseTo(0.65);
    expect(widths(many).reduce((a, b) => a + b)).toBeCloseTo(1.5, 2);
    expect(lay(setWidth(RUN, lay(RUN), at(1, 'upper', 1), 2.4)).over.upper).toBeCloseTo(0.4);
  });
  it('give one what it needs before the others share', () => {
    const run = sound([{ lower: [{ kind: 'sink' }, { kind: 'doors' }, { kind: 'doors' }], upper: [] }]);
    expect(widths(lay(run, 0.9))).toEqual([0.4, 0.25, 0.25]);
  });
});

describe('what was saved', () => {
  it('is brought in order, and is the same when that is done again', () => {
    const run = sound([{ tall: u('spaceship') }, null, { lower: [u('doors', -3), u('x'), 5], upper: 'no' }, { lower: [], upper: [u('doors')] }, { lower: [u('sink', 99)], upper: [u('hood')] }, { tall: u('fridge') }]);
    expect(text(run)).toBe('doors sink / hood | fridge');
    expect(run[0]).toMatchObject({ lower: [{ width: 0.15 }, { width: 1.6 }] });
    expect(sound(run)).toEqual(run);
    expect(JSON.stringify(sound(JSON.parse(JSON.stringify(RUN))))).toBe(JSON.stringify(RUN));
    for (const bad of [undefined, 3, [], [{}], [{ lower: [u('x')] }]]) expect(soundRun(rows, bad)).toBeUndefined();
  });
});

describe('changing', () => {
  const change = (place: Place, row: Row, id: string, run = RUN) => sound(changeKind(run, rows, lay(run), place, row, id));
  it('makes the uppers give way to what is tall, and brings one back', () => {
    const run = change(at(1, 'lower', 1), 'tall', 'pantry');
    expect(text(run)).toBe('fridge | sink / glass | pantry | hob / hood');
    expect(text(change(at(2, 'tall'), 'lower', 'drawers', run))).toBe('fridge | sink drawers hob / glass doors hood');
    expect(text(change(at(0, 'tall'), 'lower', 'dishwasher'))).toBe('dishwasher sink doors hob / doors glass doors hood');
  });
  it('takes the usual width of what it becomes, and otherwise keeps its own', () => {
    expect(unitAt(lay(change(at(1, 'lower', 1), 'lower', 'dishwasher')), at(1, 'lower', 1))!.unit.width).toBe(0.6);
    expect(unitAt(lay(change(at(1, 'lower', 0), 'lower', 'drawers')), at(1, 'lower', 0))!.unit.width).toBeUndefined();
    const own = sound([{ lower: [u('doors', 0.5), u('doors')], upper: [] }]);
    expect(unitAt(lay(change(at(0, 'lower', 0), 'lower', 'drawers', own)), at(0, 'lower', 0))!.unit.width).toBe(0.5);
  });
  it('moves the line between two without touching the others', () => {
    const run = sound([{ lower: [u('doors'), u('doors'), u('doors'), u('doors')], upper: [] }]);
    expect(widths(lay(sound(moveLine(run, rows, lay(run), at(0, 'lower', 1), 1.3))))).toEqual([1, 1.3, 0.7, 1]);
    const next = sound(moveLine(RUN, rows, lay(RUN), at(1, 'lower', 0), 1));
    expect(widths(lay(next))).toEqual([0.6, 1, 1.8, 0.6]);
    // It still takes what is left.
    expect(widths(lay(next, 5))).toEqual([0.6, 1, 2.8, 0.6]);
    expect(widths(lay(sound(moveLine(RUN, rows, lay(RUN), at(1, 'lower', 1), 3))))).toEqual([0.6, 0.8, 2.3, 0.3]);
  });
  it('adds, splits and removes', () => {
    expect(text(sound(addBeside(RUN, rows, at(0, 'tall'), 1)))).toBe('fridge | doors sink doors hob / doors glass doors hood');
    expect(text(sound(addBeside(RUN, rows, at(0, 'tall'), -1)))).toBe('doors / doors | fridge | sink doors hob / glass doors hood');
    expect(text(sound(addBeside(RUN, rows, at(1, 'upper', 0), -1)))).toBe('fridge | sink doors hob / doors glass doors hood');
    const two = sound(splitUnit(RUN, rows, lay(RUN), at(1, 'lower', 1)));
    expect(widths(lay(two))).toEqual([0.6, 0.8, 1, 1, 0.6]);
    expect(text(sound(splitUnit(RUN, rows, lay(RUN), at(1, 'lower', 0))))).toBe('fridge | sink doors doors hob / glass doors hood');
    expect(canSplit(rows, lay(RUN), at(0, 'tall'))).toBe(false);
    expect(text(sound(removeUnit(two, at(1, 'lower', 1))))).toBe(text(RUN));
    expect(text(sound(removeUnit(RUN, at(1, 'upper', 1))))).toBe('fridge | sink doors hob / glass hood');
    expect(canRemove(lay(sound([{ lower: [u('doors')], upper: [] }])), at(0, 'lower'))).toBe(false);
  });
  it('lets something tall pass what is beside it, with what hangs there', () => {
    const run = sound(swap(RUN, lay(RUN), at(0, 'tall'), 1));
    expect(text(run)).toBe('sink / glass | fridge | doors hob / doors hood');
    expect(widths(lay(run), true)).toEqual([0.8, 2, 0.6]);
    expect(sound(swap(run, lay(run), at(1, 'tall'), -1))).toEqual(RUN);
    expect(text(sound(swap(RUN, lay(RUN), at(1, 'lower', 0), 1)))).toBe('fridge | doors sink hob / glass doors hood');
  });
  it('keeps all in order, whatever is done', () => {
    let seed = 7;
    const pick = <T>(list: readonly T[]) => list[(seed = (seed * 48271) % 2147483647) % list.length];
    let run = RUN;
    for (let i = 0; i < 1500; i++) {
      const laid = lay(run, pick([2.2, 4, 6]));
      const unit = pick(laid.units);
      const row: Row = unit.row === 'upper' ? 'upper' : pick(['lower', 'tall'] as const);
      const next = pick([
        () => changeKind(run, rows, laid, unit, row, pick(rows[row]).id),
        () => moveLine(run, rows, laid, unit, pick([0.1, 0.5, 2])),
        () => (laid.units.length < 16 ? addBeside(run, rows, unit, pick([1, -1] as const)) : run),
        () => splitUnit(run, rows, laid, unit),
        () => (canRemove(laid, unit) ? removeUnit(run, unit) : run),
        () => swap(run, laid, unit, pick([1, -1] as const)),
      ])();
      run = sound(next);
      expect(run).toBeDefined();
      expect(sound(run)).toEqual(run);
      const now = lay(run);
      for (const x of now.units) {
        expect(kindOf(rows, x.row, x.unit)).toBeDefined();
        expect(x.x[1]).toBeGreaterThan(x.x[0]);
        const [from, to] = now.spans[x.block];
        expect(x.x[0]).toBeGreaterThan(from - 1e-6);
        expect(x.x[1]).toBeLessThan(to + 1e-6);
        const next = beside(now, x, 1);
        if (next) expect(next.x[0]).toBeCloseTo(x.x[1]);
      }
    }
  });
});
