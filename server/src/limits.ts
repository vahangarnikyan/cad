import { HttpError } from './errors.js';

/** Counts attempts per key, in memory: enough for one server process. */
export function createLimiter() {
  const seen = new Map<string, { count: number; until: number }>();
  return {
    /** Throws when there were already max attempts with this key within the time. */
    hit(key: string, max: number, minutes: number) {
      const now = Date.now();
      if (seen.size > 10_000) for (const [k, v] of seen) if (v.until <= now) seen.delete(k);
      let entry = seen.get(key);
      if (!entry || entry.until <= now) seen.set(key, (entry = { count: 0, until: now + minutes * 60_000 }));
      if (++entry.count > max) {
        const wait = Math.ceil((entry.until - now) / 60_000);
        throw new HttpError(429, `Too many attempts. Try again in ${wait} ${wait === 1 ? 'minute' : 'minutes'}.`);
      }
    },
    clear: (key: string) => void seen.delete(key),
  };
}
export type Limiter = ReturnType<typeof createLimiter>;
