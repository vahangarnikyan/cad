import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../config.js';
import { signLikePaddle, testApp, type TestApp } from '../testing.js';
import { saveSettings } from '../settings.js';
import { paddleProvider } from './provider.js';
import { sendReminders } from './reminders.js';

let t: TestApp;
let n = 0;
let p: Awaited<ReturnType<TestApp['person']>>;
beforeAll(async () => void (t = await testApp()));
afterAll(() => t.close());
beforeEach(async () => void (p = await t.person(`buyer${++n}@example.com`)));
const days = (from: string, to: string) => (+new Date(to) - +new Date(from)) / 86_400_000;
const editables = async () => (await p.get('/api/projects')).data.filter((x: any) => x.editable).map((x: any) => x.name).sort();

it('sends the walls of one floor with the list, for the pictures', async () => {
  await p.buy(1);
  const { id, floors } = (await p.newProject()).data;
  const preview = async () => (await p.get('/api/projects')).data[0].preview;
  expect(await preview()).toBeNull();
  await p.post(`/api/projects/${id}/floors`, { name: 'Up', ceilingHeight: 2.7, index: 1 });
  const upper = (await p.get(`/api/projects/${id}`)).data.floors.find((f: any) => f.id !== floors[0].id).id;
  const walls = (name: string) => JSON.stringify({ walls: [{ id: name }], elements: [{ id: 'e' }] });
  // Only the upper floor has walls: that one. Once the ground floor has some: the ground floor.
  await t.db.query('update floors set design = $1, scale = 0.02 where id = $2', [walls('up'), upper]);
  expect(await preview()).toEqual({ scale: 0.02, plan_width: null, plan_height: null, walls: [{ id: 'up' }], openings: [], doors: [] });
  await t.db.query('update floors set design = $1 where id = $2', [walls('ground'), floors[0].id]);
  expect((await preview()).walls).toEqual([{ id: 'ground' }]);
  await t.db.query("update projects set settings = jsonb_build_object('groundFloor', $1::text) where id = $2", [upper, id]);
  expect((await preview()).walls).toEqual([{ id: 'up' }]);
  await t.db.query(`update projects set settings = '{"doors":[{"id":"d"}]}' where id = $1`, [id]);
  expect((await preview()).doors).toEqual([{ id: 'd' }]);
});

describe('who may do what', () => {
  it('checks every way to a project', async () => {
    await p.buy(1);
    const project = (await p.newProject()).data;
    const floor = project.floors[0].id;
    const other = await t.person(`other${n}@example.com`);
    await other.buy(1);
    const changes: [string, string, unknown?][] = [
      ['PATCH', `/api/projects/${project.id}`, { name: 'X' }],
      ['POST', `/api/projects/${project.id}/floors`, { name: 'Up', ceilingHeight: 2.7, index: 1 }],
      ['POST', `/api/projects/${project.id}/plot`, {}],
      ['PATCH', `/api/floors/${floor}`, { design: { walls: [] } }],
      ['POST', `/api/floors/${floor}/plan`, {}],
      ['POST', `/api/floors/${floor}/detect-walls`, {}],
      ['DELETE', `/api/floors/${floor}`],
    ];
    const all = [...changes, ['GET', `/api/projects/${project.id}`] as const, ['DELETE', `/api/projects/${project.id}`] as const, ['POST', `/api/projects/${project.id}/make-editable`, {}] as const];
    for (const [method, url, body] of all) {
      expect([url, (await t.browser().send(method, url, body)).statusCode]).toEqual([url, 401]);
      expect([url, (await other.send(method, url, body)).statusCode]).toEqual([url, 404]);
    }
    await t.pass(p.id, 40);
    for (const [method, url, body] of changes) expect([url, (await p.send(method, url, body)).data.code]).toEqual([url, 'READ_ONLY']);
    expect((await p.get(`/api/projects/${project.id}`)).data).toMatchObject({ editable: false, name: 'House' });
    expect((await p.newProject()).data.code).toBe('NO_SLOT');
    expect((await p.del(`/api/projects/${project.id}`)).statusCode).toBe(200);
  });
  it('shows images only to who may see the project', async () => {
    await p.buy(1);
    const { id } = (await p.newProject()).data;
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const body = Buffer.concat([Buffer.from('--x\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n'), Buffer.from(png, 'base64'), Buffer.from('\r\n--x--\r\n')]);
    const file = (await p.post(`/api/projects/${id}/plot`, body, { 'content-type': 'multipart/form-data; boundary=x' })).data.plot_file;
    const res = await p.get(`/uploads/${file}`);
    expect([res.statusCode, res.headers['content-type'], res.headers['cache-control']]).toEqual([200, 'image/png', 'private, max-age=2592000, immutable']);
    expect((await t.browser().get(`/uploads/${file}`)).statusCode).toBe(401);
    expect((await (await t.person(`peek${n}@example.com`)).get(`/uploads/${file}`)).statusCode).toBe(404);
    await p.del(`/api/projects/${id}`);
    expect((await p.get(`/uploads/${file}`)).statusCode).toBe(404);
  });
  it('shows the sample to who has no projects, for reading only', async () => {
    const admin = await t.admin(`sampler${n}@example.com`);
    const owner = await t.person(`example${n}@example.com`);
    await owner.buy(1);
    const { id, floors } = (await owner.newProject('Example')).data;
    expect((await p.get(`/api/projects/${id}`)).statusCode).toBe(404);
    expect((await admin.patch('/api/admin/settings', { sampleProjectId: id })).data.sample).toEqual({ id, name: 'Example', user_id: owner.id, email: owner.email });
    const details = (await admin.get(`/api/admin/users/${owner.id}`)).data;
    expect([details.projects[0].sample, details.log[0].details]).toEqual([true, { sampleProjectId: 'Example' }]);
    expect((await owner.get(`/api/projects/${id}`)).data).toMatchObject({ sample: false, editable: true });
    expect((await p.get('/api/projects')).data).toMatchObject([{ name: 'Example', sample: true, editable: false }]);
    expect((await p.get(`/api/projects/${id}`)).data).toMatchObject({ sample: true, editable: false });
    expect((await p.get(`/api/projects/${id}`)).data).not.toHaveProperty('owner_id');
    await p.buy(1);
    expect((await p.patch(`/api/floors/${floors[0].id}`, { name: 'X' })).statusCode).toBe(403);
    expect((await p.del(`/api/projects/${id}`)).statusCode).toBe(403);
    expect((await p.post(`/api/projects/${id}/make-editable`)).statusCode).toBe(403);
    await p.newProject('Mine');
    expect((await p.get('/api/projects')).data.map((x: any) => x.name)).toEqual(['Mine']);
    await saveSettings(t.db, { sampleProjectId: null });
  });
});

describe('places in a subscription', () => {
  it('sells the last one once', async () => {
    await p.buy(2);
    await p.newProject('A');
    const both = await Promise.all([p.newProject('B'), p.newProject('C')]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 403]);
    expect((await p.get('/api/projects')).data).toHaveLength(2);
  });
  it('is free again after deleting, but not by switching', async () => {
    await p.buy(1);
    const a = (await p.newProject('A')).data;
    await t.pass(p.id, 40);
    await p.buy(1, []);
    // Everything fits, so it was included without asking.
    expect(await editables()).toEqual(['A']);
    await p.buyMore(1);
    const b = (await p.newProject('B')).data;
    expect((await p.newProject('C')).data.code).toBe('NO_SLOT');
    await p.del(`/api/projects/${a.id}`);
    expect((await p.newProject('C')).statusCode).toBe(201);
    expect((await p.post(`/api/projects/${b.id}/make-editable`)).statusCode).toBe(200);
    expect(await editables()).toEqual(['B', 'C']);
  });
});

describe('renewing', () => {
  it('for fewer projects keeps the chosen ones editable and the others readable', async () => {
    await p.buy(3);
    const [a, b] = [(await p.newProject('A')).data, (await p.newProject('B')).data, await p.newProject('C')];
    expect((await p.post('/api/billing/orders', { kind: 'new', period: 'month', quantity: 1, projectIds: [a.id, b.id] })).statusCode).toBe(400);
    await p.buy(1, [b.id]);
    expect(await editables()).toEqual(['A', 'B', 'C']);
    const { subscriptions } = await p.billing();
    expect(subscriptions.map((s: any) => s.active)).toEqual([true, false]);
    expect(subscriptions[1].starts_at).toBe(subscriptions[0].ends_at);
    expect((await p.post('/api/billing/orders', { kind: 'new', period: 'month', quantity: 1 })).statusCode).toBe(409);
    await t.pass(p.id, 32);
    expect(await editables()).toEqual(['B']);
    expect((await p.get(`/api/projects/${a.id}`)).data.editable).toBe(false);
    expect((await p.post(`/api/projects/${a.id}/make-editable`)).data.code).toBe('NO_SLOT');
    await p.buyMore(1);
    expect((await p.post(`/api/projects/${a.id}/make-editable`)).statusCode).toBe(200);
    expect(await editables()).toEqual(['A', 'B']);
  });
  it('after the end starts now, for the period that was paid', async () => {
    await p.buy(1);
    await t.pass(p.id, 100);
    await p.buy(2, [], 'year');
    const [s] = (await p.billing()).subscriptions;
    expect(days(new Date().toISOString(), s.starts_at)).toBeCloseTo(0, 2);
    expect(days(s.starts_at, s.ends_at)).toBeGreaterThanOrEqual(365);
  });
  it('does not take projects of others', async () => {
    await p.buy(1);
    const mine = (await p.newProject()).data.id;
    const other = await t.person(`o${n}@example.com`);
    await other.buy(1, [mine]);
    expect((await other.billing()).subscriptions[0].projects).toEqual([]);
  });
});

describe('prices', () => {
  const amounts = async () => (await t.db.query('select kind, unit_amount, amount, currency from orders where user_id = $1 order by created_at', [p.id])).rows;
  it('is per project', async () => {
    await p.buy(3, [], 'year');
    expect(await amounts()).toEqual([{ kind: 'new', unit_amount: 10000, amount: 30000, currency: 'USD' }]);
  });
  it('is less for projects added later, and never under the minimum', async () => {
    await p.buy(1);
    const { starts_at, ends_at } = (await p.billing()).subscriptions[0];
    await t.pass(p.id, 15);
    const left = 1 - 15 / days(starts_at, ends_at);
    await p.buyMore(2);
    const added = (await amounts())[1];
    expect(Math.abs(added.unit_amount - 1000 * left)).toBeLessThan(5);
    const after = (await p.billing()).subscriptions;
    expect(after).toHaveLength(1);
    expect(after[0].quantity).toBe(3);
    await t.pass(p.id, 13);
    await p.buyMore(1);
    expect((await amounts())[2].amount).toBeGreaterThanOrEqual(70);
  });
  it('must be set before anything is sold', async () => {
    await saveSettings(t.db, { month: null });
    expect((await p.post('/api/billing/orders', { kind: 'new', period: 'month', quantity: 1 })).statusCode).toBe(503);
    await saveSettings(t.db, { month: 1000 });
  });
});

describe('admins', () => {
  it('give, change and end subscriptions', async () => {
    const admin = await t.admin(`boss${n}@example.com`);
    const url = `/api/admin/users/${p.id}`;
    const at = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
    expect((await admin.post(`${url}/grant`, { quantity: 2, endsAt: at(-1) })).statusCode).toBe(400);
    await admin.post(`${url}/grant`, { quantity: 2, endsAt: at(10) });
    const a = (await p.newProject('A')).data;
    await p.newProject('B');
    expect((await admin.post(`${url}/grant`, { quantity: 1, endsAt: at(20) })).statusCode).toBe(409);
    // Paid on top: moves along when the current one gets longer.
    await p.buy(1, [a.id]);
    await admin.post(`${url}/grant`, { quantity: 3, endsAt: at(20) });
    let subs = (await p.billing()).subscriptions;
    expect(subs.map((s: any) => s.quantity)).toEqual([3, 1]);
    // The list shows the end of the current one, not of the renewal.
    const listed = (await admin.get('/api/admin/users')).data.users.find((u: any) => u.id === p.id);
    expect(new Date(listed.ends_at)).toEqual(new Date(subs[0].ends_at));
    expect(Math.abs(days(subs[0].ends_at, subs[1].starts_at))).toBeLessThan(0.001);
    await admin.post(`${url}/free-slot`, { subscriptionId: subs[0].id, projectId: a.id });
    expect(await editables()).toEqual(['B']);
    await admin.post(`${url}/end-subscription`, { id: subs[0].id });
    await admin.post(`${url}/end-subscription`, { id: subs[1].id });
    expect((await p.billing()).subscriptions).toEqual([]);
    expect(await editables()).toEqual([]);
    expect((await admin.get(url)).data.log).toHaveLength(5);
    expect((await admin.get('/api/admin/users?status=expired&search=BUYER')).data.users.some((u: any) => u.id === p.id)).toBe(true);
    expect((await admin.get('/api/admin/orders')).data.total).toBeGreaterThan(0);
  });
  it('change only the settings they send', async () => {
    const admin = await t.admin(`boss2${n}@example.com`);
    expect((await admin.patch('/api/admin/settings', { sampleProjectId: '00000000-0000-4000-8000-000000000000' })).statusCode).toBe(404);
    expect((await admin.patch('/api/admin/settings', { month: 1000 })).data).toMatchObject({ month: 1000, year: 10000 });
  });
});

describe('reminders', () => {
  it('are sent once per stage, and not after renewing', async () => {
    const mine = () => t.mails.filter((m) => m.to === p.email && /subscription/i.test(m.subject)).map((m) => m.subject);
    await p.buy(1);
    const remind = async () => void (await sendReminders(t.ctx), await sendReminders(t.ctx));
    await remind();
    expect(mine()).toEqual([]);
    const { ends_at } = (await p.billing()).subscriptions[0];
    const left = Math.floor(days(new Date().toISOString(), ends_at));
    await t.pass(p.id, left - 5);
    await remind();
    await t.pass(p.id, 5);
    await remind();
    await t.pass(p.id, 2);
    await remind();
    expect(mine()).toEqual(['Your subscription ends soon', 'Your subscription ends within a day', 'Your subscription has ended']);
    await p.buy(1);
    await t.pass(p.id, 27);
    await p.buy(1);
    await remind();
    expect(mine()).toHaveLength(3);
  });
});

describe('Paddle', () => {
  let paddle: TestApp;
  const sent: any[] = [];
  let status = 'draft';
  const realFetch = globalThis.fetch;
  beforeAll(async () => {
    Object.assign(config.paddle, { apiKey: 'key', clientToken: 'test_x', webhookSecret: 'secret', productId: 'pro_1' });
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (init.method === 'POST') sent.push(JSON.parse(init.body as string));
      return Response.json({ data: { id: init.method === 'POST' ? `txn_${sent.length}` : url.split('/').pop(), status } });
    }) as any;
    paddle = await testApp({ payments: paddleProvider() });
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    Object.assign(config.paddle, { apiKey: '', clientToken: '', webhookSecret: '', productId: '' });
    await paddle.close();
  });
  let event = 0;
  const hook = (type: string, data: object, o: { secret?: string; id?: string; at?: number } = {}) => {
    const body = JSON.stringify({ event_id: o.id ?? `evt_${++event}`, event_type: type, data });
    return paddle.browser().post('/api/webhooks/paddle', body, { 'content-type': 'application/json', 'paddle-signature': signLikePaddle(body, o.secret ?? 'secret', o.at) });
  };

  it('sells, gives once, and takes back after a refund', async () => {
    const b = await paddle.person('paddle@example.com');
    const order = await b.post('/api/billing/orders', { kind: 'new', period: 'month', quantity: 2 });
    expect(order.data.ref).toBe('txn_1');
    expect(sent[0]).toMatchObject({ currency_code: 'USD', custom_data: { order_id: order.data.id }, items: [{ quantity: 2, price: { product_id: 'pro_1', unit_price: { amount: '1000', currency_code: 'USD' }, quantity: { minimum: 2, maximum: 2 } } }] });
    expect((await b.post(`/api/billing/orders/${order.data.id}/fake-pay`)).statusCode).toBe(404);
    expect((await hook('transaction.completed', { id: 'txn_1' }, { secret: 'wrong' })).statusCode).toBe(401);
    expect((await hook('transaction.completed', { id: 'txn_1' }, { at: Date.now() - 120_000 })).statusCode).toBe(401);
    expect((await b.get(`/api/billing/orders/${order.data.id}`)).data.status).toBe('pending');
    for (const id of ['evt_a', 'evt_a', 'evt_b']) expect((await hook('transaction.completed', { id: 'txn_1' }, { id })).statusCode).toBe(200);
    expect((await b.billing()).subscriptions).toMatchObject([{ quantity: 2, active: true }]);
    await b.newProject('A');
    await b.newProject('B');

    // More projects, refunded: the one that came last is read-only again.
    await b.post('/api/billing/orders', { kind: 'add', quantity: 1 });
    await hook('transaction.completed', { id: 'txn_2' });
    await b.newProject('C');
    const adjustment = { action: 'refund', type: 'full', transaction_id: 'txn_2' };
    await hook('adjustment.created', { ...adjustment, status: 'pending_approval' });
    expect((await b.billing()).subscriptions[0].quantity).toBe(3);
    await hook('adjustment.updated', { ...adjustment, status: 'approved' });
    expect((await b.get('/api/projects')).data.filter((x: any) => x.editable).map((x: any) => x.name).sort()).toEqual(['A', 'B']);

    await hook('adjustment.created', { action: 'refund', type: 'partial', status: 'approved', transaction_id: 'txn_1' });
    expect((await b.billing()).subscriptions).toHaveLength(1);
    await hook('adjustment.created', { action: 'chargeback', type: 'full', status: 'approved', transaction_id: 'txn_1' });
    expect((await b.billing()).subscriptions).toEqual([]);
    expect((await b.get('/api/projects')).data.every((x: any) => !x.editable)).toBe(true);
  });
  it('asks Paddle when its message did not arrive', async () => {
    const b = await paddle.person('lost@example.com');
    const { id } = (await b.post('/api/billing/orders', { kind: 'new', period: 'month', quantity: 1 })).data;
    status = 'completed';
    expect((await b.get(`/api/billing/orders/${id}`)).data.status).toBe('paid');
    expect((await b.billing()).subscriptions).toHaveLength(1);
  });
});
