import { describe, expect, it } from 'vitest';
import { moveBy, startingWith } from './listbox';

const options = [{ label: 'Hall', disabled: true }, { label: 'Kitchen' }, { label: 'Bathroom', disabled: true }, { label: 'Kids room' }, { label: 'Garage' }];

describe('moving through a list with the keyboard', () => {
  it('skips what cannot be chosen and stops at the ends', () => {
    expect(moveBy(options, 1, 1)).toBe(3);
    expect(moveBy(options, 3, -1)).toBe(1);
    expect(moveBy(options, 4, 1)).toBe(4);
    expect(moveBy(options, 1, -1)).toBe(1);
  });
  it('starts at the first or last one when none is chosen', () => {
    expect(moveBy(options, -1, 1)).toBe(1);
    expect(moveBy(options, -1, -1)).toBe(4);
  });
  it('goes to the ends with a large step', () => {
    expect(moveBy(options, 3, -99)).toBe(1);
    expect(moveBy(options, 3, 99)).toBe(4);
  });
  it('has nowhere to go when nothing can be chosen', () => expect(moveBy([{ disabled: true }], -1, 1)).toBe(-1));
});

describe('typing to find an option', () => {
  it('finds the first that starts with it, in any case', () => {
    expect(startingWith(options, 'KI')).toBe(1);
    expect(startingWith(options, 'kid')).toBe(3);
  });
  it('leaves out what cannot be chosen', () => expect(startingWith(options, 'hall')).toBe(-1));
});
