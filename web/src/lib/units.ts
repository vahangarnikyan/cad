/** Lengths are stored in meters; this is only about showing them and typing them in. */
export const UNITS = ['m', 'cm', 'mm'] as const;
export type Unit = (typeof UNITS)[number];
const PER_METER: Record<Unit, number> = { m: 1, cm: 100, mm: 1000 };
/** Decimals that make it exact to the millimeter. */
const DECIMALS: Record<Unit, number> = { m: 3, cm: 1, mm: 0 };

/** For a field: to the millimeter, without zeros at the end. */
export const toUnit = (meters: number, unit: Unit) => +(meters * PER_METER[unit]).toFixed(DECIMALS[unit]);
export const fromUnit = (value: number, unit: Unit) => value / PER_METER[unit];
/** exact: whether the floor's scale is known. */
export const lengthText = (meters: number, unit: Unit, exact = true) => `${exact ? '' : '≈ '}${unit === 'm' ? meters.toFixed(2) : toUnit(meters, unit)} ${unit}`;
/** What was typed into a field, in meters; null when it is empty or no number. */
/** For what is only a few centimeters, where meters would say too little. */
export const smallText = (meters: number, unit: Unit) => lengthText(meters, unit === 'm' ? 'cm' : unit);
export function parseLength(text: string, unit: Unit): number | null {
  const raw = text.trim().replace(',', '.');
  const value = Number(raw);
  return raw === '' || !Number.isFinite(value) ? null : fromUnit(value, unit);
}
