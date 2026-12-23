import { createHmac, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LightMyRequestResponse } from 'fastify';
import { buildApp } from './app.js';
import { hashPassword } from './auth/passwords.js';
import { fakeProvider, type PaymentProvider } from './billing/provider.js';
import { config } from './config.js';
import { createDb } from './db.js';
import type { Mail } from './mail.js';
import { saveSettings } from './settings.js';

/** An app with an empty database in memory, and helpers to use it like browsers do. */
export async function testApp(opts: { payments?: PaymentProvider } = {}) {
  config.uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'area53-test-'));
  const db = await createDb({ memory: true });
  const mails: Mail[] = [];
  const { app, ctx } = await buildApp(db, { quiet: true, mail: (m) => void mails.push(m), payments: opts.payments ?? fakeProvider() });
  await saveSettings(db, { currency: 'USD', month: 1000, year: 10000 });
  let visitors = 0;

  /** A browser with its own cookies and address. */
  function browser() {
    const ip = `10.0.0.${++visitors}`;
    const cookies: Record<string, string> = {};
    async function send(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<LightMyRequestResponse & { data: any }> {
      const res = await app.inject({ method: method as any, url, remoteAddress: ip, cookies: { ...cookies }, headers: { ...headers }, ...(body !== undefined && { payload: body as any }) });
      for (const c of res.cookies) c.value ? (cookies[c.name] = c.value) : delete cookies[c.name];
      let data: unknown = null;
      try {
        data = res.json();
      } catch {
        // Not JSON, such as an image.
      }
      return Object.assign(res, { data });
    }
    return {
      cookies,
      send,
      get: (url: string) => send('GET', url),
      post: (url: string, body: unknown = {}, headers?: Record<string, string>) => send('POST', url, body, headers),
      patch: (url: string, body: unknown) => send('PATCH', url, body),
      del: (url: string) => send('DELETE', url),
    };
  }
  const lastToken = () => new URL(mails.at(-1)!.link!.url).searchParams.get('token')!;

  /** Somebody who registered, confirmed their address and logged in. */
  async function person(email: string) {
    const b = browser();
    const password = 'correct horse';
    await b.post('/api/auth/register', { email, password, name: email.split('@')[0] });
    await b.post('/api/auth/verify', { token: lastToken() });
    const id = (await db.query('select id from users where email = $1', [email])).rows[0].id as string;
    await b.post('/api/auth/login', { email, password });
    return Object.assign(b, {
      id,
      email,
      password,
      newProject: (name = 'House') => b.post('/api/projects', { name, type: 'house', floors: [{ name: 'Ground floor', ceilingHeight: 2.7 }] }),
      /** Pays for a new period, or for more projects in this one. */
      async buy(quantity: number, projectIds: string[] = [], period = 'month') {
        const order = await b.post('/api/billing/orders', { kind: 'new', period, quantity, projectIds });
        await b.post(`/api/billing/orders/${order.data.id}/fake-pay`);
        return order;
      },
      async buyMore(quantity: number) {
        const order = await b.post('/api/billing/orders', { kind: 'add', quantity });
        await b.post(`/api/billing/orders/${order.data.id}/fake-pay`);
        return order;
      },
      billing: async () => (await b.get('/api/billing')).data,
    });
  }
  /** Somebody who is logged in to the admin app. */
  async function admin(email: string) {
    const b = browser();
    const password = 'admin horse';
    const id = randomUUID();
    await db.query('insert into admins (id, email, password_hash) values ($1, $2, $3)', [id, email, await hashPassword(password)]);
    await b.post('/api/admin/auth/login', { email, password });
    return Object.assign(b, { id, email, password });
  }
  /** Moves all of a user's subscriptions back in time, as if days had passed. */
  const pass = (userId: string, days: number) =>
    db.query('update subscriptions set starts_at = starts_at - make_interval(days => $2::int), ends_at = ends_at - make_interval(days => $2::int) where user_id = $1', [userId, days]);
  return { app, ctx, db, mails, browser, person, admin, pass, lastToken, close: () => app.close().then(() => db.close()) };
}
export type TestApp = Awaited<ReturnType<typeof testApp>>;

export function signLikePaddle(body: string, secret: string, at = Date.now()) {
  const ts = Math.floor(at / 1000);
  return `ts=${ts};h1=${createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex')}`;
}
