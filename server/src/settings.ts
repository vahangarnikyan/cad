import type { Queryable } from './db.js';

export const CURRENCIES = ['USD', 'EUR', 'GBP'] as const;
export type Currency = (typeof CURRENCIES)[number];
/** What Paddle charges at least, in the smallest unit of the currency. */
export const MIN_CHARGE: Record<Currency, number> = { USD: 70, EUR: 65, GBP: 55 };

/** The settings admins make for everybody. month, year: the price of one project, in the smallest unit; null: not for sale. */
export interface AppSettings {
  aiModel: string | null;
  currency: Currency;
  month: number | null;
  year: number | null;
  sampleProjectId: string | null;
}
const DEFAULTS: AppSettings = { aiModel: null, currency: 'USD', month: null, year: null, sampleProjectId: null };

export async function loadSettings(q: Queryable): Promise<AppSettings> {
  const { rows } = await q.query<{ data: Partial<AppSettings> }>('select data from app_settings where id = 1');
  return { ...DEFAULTS, ...rows[0]?.data };
}
export async function saveSettings(q: Queryable, patch: Partial<AppSettings>) {
  await q.query('update app_settings set data = data || $1::jsonb where id = 1', [JSON.stringify(patch)]);
}
