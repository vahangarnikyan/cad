import { describe, expect, it } from 'vitest';
import { UNITS, lengthText, parseLength, toUnit } from './units';

describe('units', () => {
  it('write lengths', () => {
    expect(UNITS.map((u) => lengthText(3.45, u))).toEqual(['3.45 m', '345 cm', '3450 mm']);
    expect(UNITS.map((u) => lengthText(0.8, u))).toEqual(['0.80 m', '80 cm', '800 mm']);
    expect(UNITS.map((u) => lengthText(0.12549, u, false))).toEqual(['≈ 0.13 m', '≈ 12.5 cm', '≈ 125 mm']);
  });
  it('go into fields and come back the same', () => {
    for (const u of UNITS) for (const m of [0, 0.05, 0.125, 0.2, 1.1, 1.5, 2.7, 20]) expect(parseLength(String(toUnit(m, u)), u)).toBe(m);
    expect(UNITS.map((u) => toUnit(0.90000001, u))).toEqual([0.9, 90, 900]);
  });
  it('read what is typed in', () => {
    expect([parseLength(' 12,5 ', 'cm'), parseLength('', 'm'), parseLength('abc', 'mm')]).toEqual([0.125, null, null]);
  });
});
