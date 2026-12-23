export interface Option<T> {
  value: T;
  label: string;
  /** Shown after the label, less bright. */
  detail?: string;
  disabled?: boolean;
}

/** The option to go to from the one at `from` (-1: none yet), skipping those that cannot be chosen. Stops at the ends. */
export function moveBy(options: { disabled?: boolean }[], from: number, by: number): number {
  const free = options.flatMap((o, i) => (o.disabled ? [] : [i]));
  if (!free.length) return -1;
  const at = free.indexOf(from);
  if (at < 0) return by < 0 ? free[free.length - 1] : free[0];
  return free[Math.min(free.length - 1, Math.max(0, at + by))];
}

/** The first option that starts with what was typed, or -1. */
export const startingWith = (options: { label: string; disabled?: boolean }[], typed: string) =>
  options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(typed.toLowerCase()));
