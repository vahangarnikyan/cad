import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp, type TestApp } from '../testing.js';

let t: TestApp;
beforeAll(async () => void (t = await testApp()));
afterAll(() => t.close());
const password = 'correct horse';

describe('registering', () => {
  it('needs the address confirmed before the first login', async () => {
    const b = t.browser();
    expect((await b.post('/api/auth/register', { email: 'New@Example.com ', password, name: 'New' })).statusCode).toBe(200);
    expect(t.mails.at(-1)!.to).toBe('new@example.com');
    const early = await b.post('/api/auth/login', { email: 'new@example.com', password });
    expect([early.statusCode, early.data.code]).toEqual([403, 'UNVERIFIED']);
    const token = t.lastToken();
    expect((await b.post('/api/auth/verify', { token })).statusCode).toBe(200);
    expect((await b.post('/api/auth/verify', { token })).statusCode).toBe(400);
    expect((await b.post('/api/auth/login', { email: 'new@example.com', password })).statusCode).toBe(200);
    expect((await b.get('/api/account/me')).data).toMatchObject({ email: 'new@example.com', name: 'New', plan: { active: false, freeSlots: 0 } });
  });
  it('does not tell that an address is taken', async () => {
    await t.person('taken@example.com');
    const a = await t.browser().post('/api/auth/register', { email: 'taken@example.com', password: 'something else', name: 'X' });
    const b = await t.browser().post('/api/auth/register', { email: 'free@example.com', password: 'something else', name: 'X' });
    expect(a.body).toBe(b.body);
    expect(t.mails.at(-2)!.subject).toMatch(/already have/);
    expect((await t.browser().post('/api/auth/login', { email: 'taken@example.com', password })).statusCode).toBe(200);
  });
  it('gives nothing to somebody who registers with the address of another person', async () => {
    const [thief, owner] = [t.browser(), t.browser()];
    await owner.post('/api/auth/register', { email: 'owner@example.com', password, name: 'Owner' });
    const link = t.lastToken();
    await thief.post('/api/auth/register', { email: 'owner@example.com', password: 'password of thief', name: 'Thief' });
    // The later link is the only one that works, and brings the password it was made with.
    expect((await owner.post('/api/auth/verify', { token: link })).statusCode).toBe(400);
    await owner.post('/api/auth/register', { email: 'owner@example.com', password, name: 'Owner' });
    await owner.post('/api/auth/verify', { token: t.lastToken() });
    expect((await thief.post('/api/auth/login', { email: 'owner@example.com', password: 'password of thief' })).statusCode).toBe(401);
    expect((await owner.post('/api/auth/login', { email: 'owner@example.com', password })).statusCode).toBe(200);
  });
  it('wants a long enough password', async () => {
    expect((await t.browser().post('/api/auth/register', { email: 'short@example.com', password: 'short', name: 'X' })).statusCode).toBe(400);
  });
});

describe('sessions', () => {
  it('replaces the refresh token, and ends the session when a copied one is used', async () => {
    const p = await t.person('refresh@example.com');
    const old = p.cookies.a53_refresh;
    delete p.cookies.a53_access;
    expect((await p.get('/api/account/me')).data.code).toBe('LOGIN');
    expect((await p.post('/api/auth/refresh')).statusCode).toBe(200);
    expect(p.cookies.a53_refresh).not.toBe(old);
    expect((await p.get('/api/account/me')).statusCode).toBe(200);
    await t.db.query("update refresh_tokens set used_at = used_at - interval '5 minutes'");
    const copy = t.browser();
    copy.cookies.a53_refresh = old;
    expect((await copy.post('/api/auth/refresh')).statusCode).toBe(401);
    expect((await p.get('/api/account/me')).statusCode).toBe(401);
    expect((await p.post('/api/auth/refresh')).statusCode).toBe(401);
  });
  it('lets two tabs refresh at the same time', async () => {
    const p = await t.person('tabs@example.com');
    const old = p.cookies.a53_refresh;
    const tabs = [t.browser(), t.browser()];
    for (const tab of tabs) tab.cookies.a53_refresh = old;
    expect((await Promise.all(tabs.map((tab) => tab.post('/api/auth/refresh')))).map((r) => r.statusCode)).toEqual([200, 200]);
    for (const tab of tabs) expect((await tab.get('/api/account/me')).statusCode).toBe(200);
  });
  it('lists devices and logs one out at once', async () => {
    const p = await t.person('devices@example.com');
    const phone = t.browser();
    await phone.post('/api/auth/login', { email: p.email, password }, { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1' });
    const list = (await p.get('/api/account/sessions')).data;
    expect(list).toHaveLength(2);
    const other = list.find((s: any) => !s.current);
    expect(other.device).toBe('Safari on iOS');
    const stranger = await t.person('stranger@example.com');
    await stranger.del(`/api/account/sessions/${other.id}`);
    expect((await phone.get('/api/account/me')).statusCode).toBe(200);
    await p.del(`/api/account/sessions/${other.id}`);
    expect((await phone.get('/api/account/me')).statusCode).toBe(401);
    expect((await phone.post('/api/auth/refresh')).statusCode).toBe(401);
    expect((await p.get('/api/account/me')).statusCode).toBe(200);
  });
  it('logs out for good', async () => {
    const p = await t.person('logout@example.com');
    const before = { ...p.cookies };
    await p.post('/api/auth/logout');
    expect(p.cookies).toEqual({});
    Object.assign(p.cookies, before);
    expect((await p.get('/api/account/me')).statusCode).toBe(401);
  });
  it('rejects forged tokens and changes from other sites', async () => {
    const p = await t.person('forge@example.com');
    const [body] = p.cookies.a53_access.split('.');
    const forged = t.browser();
    forged.cookies.a53_access = `${body}.AAAA`;
    expect((await forged.get('/api/account/me')).statusCode).toBe(401);
    expect((await p.post('/api/auth/logout', {}, { origin: 'https://evil.example' })).statusCode).toBe(403);
    expect((await p.get('/api/account/me')).statusCode).toBe(200);
  });
  it('slows down guessing', async () => {
    const p = await t.person('guess@example.com');
    const b = t.browser();
    for (let i = 0; i < 10; i++) expect((await b.post('/api/auth/login', { email: p.email, password: 'wrong wrong' })).statusCode).toBe(401);
    expect((await b.post('/api/auth/login', { email: p.email, password })).statusCode).toBe(429);
    expect((await t.browser().post('/api/auth/login', { email: p.email, password })).statusCode).toBe(200);
  });
});

describe('passwords and addresses', () => {
  it('resets a password once and logs out everywhere', async () => {
    const p = await t.person('forgot@example.com');
    const count = t.mails.length;
    await t.browser().post('/api/auth/forgot', { email: 'nobody@example.com' });
    expect(t.mails.length).toBe(count);
    await t.browser().post('/api/auth/forgot', { email: p.email });
    const token = t.lastToken();
    const b = t.browser();
    expect((await b.post('/api/auth/reset', { token, password: 'a new password' })).statusCode).toBe(200);
    expect((await b.post('/api/auth/reset', { token, password: 'another password' })).statusCode).toBe(400);
    expect((await p.get('/api/account/me')).statusCode).toBe(401);
    expect((await b.post('/api/auth/login', { email: p.email, password })).statusCode).toBe(401);
    expect((await b.post('/api/auth/login', { email: p.email, password: 'a new password' })).statusCode).toBe(200);
  });
  it('does not take expired links', async () => {
    const p = await t.person('late@example.com');
    await p.post('/api/auth/forgot', { email: p.email });
    await t.db.query("update email_tokens set expires_at = now() - interval '1 minute'");
    expect((await p.post('/api/auth/reset', { token: t.lastToken(), password: 'a new password' })).statusCode).toBe(400);
  });
  it('changes the password and logs out the other devices', async () => {
    const p = await t.person('change@example.com');
    const other = t.browser();
    await other.post('/api/auth/login', { email: p.email, password });
    expect((await p.post('/api/account/password', { current: 'wrong wrong', password: 'a new password' })).statusCode).toBe(400);
    expect((await p.post('/api/account/password', { current: password, password: 'a new password' })).statusCode).toBe(200);
    expect((await p.get('/api/account/me')).statusCode).toBe(200);
    expect((await other.get('/api/account/me')).statusCode).toBe(401);
  });
  it('changes the address after the new one is confirmed', async () => {
    const p = await t.person('old@example.com');
    await p.post('/api/account/email', { email: 'fresh@example.com', password });
    expect(t.mails.at(-1)!.to).toBe('fresh@example.com');
    expect((await p.get('/api/account/me')).data.email).toBe('old@example.com');
    await p.post('/api/auth/confirm-email', { token: t.lastToken() });
    expect((await p.get('/api/account/me')).data.email).toBe('fresh@example.com');
    expect(t.mails.at(-1)!.to).toBe('old@example.com');
  });
  it('deletes the account with everything in it', async () => {
    const p = await t.person('gone@example.com');
    await p.buy(1);
    await p.newProject();
    expect((await p.post('/api/account/delete-account', { password: 'wrong wrong' })).statusCode).toBe(400);
    expect((await p.post('/api/account/delete-account', { password })).statusCode).toBe(200);
    expect((await t.db.query('select 1 from projects where owner_id = $1', [p.id])).rows).toHaveLength(0);
    expect((await t.browser().post('/api/auth/login', { email: p.email, password })).statusCode).toBe(401);
    expect((await t.db.query('select status, user_id from orders where email = $1', [p.email])).rows).toEqual([{ status: 'paid', user_id: null }]);
  });
});

describe('the admin app', () => {
  it('has accounts of its own', async () => {
    const p = await t.person('user@example.com');
    expect((await p.post('/api/admin/auth/login', { email: p.email, password })).statusCode).toBe(401);
    expect((await p.get('/api/admin/users')).statusCode).toBe(401);
    const admin = await t.admin('admin1@example.com');
    expect((await admin.get('/api/admin/account/me')).data).toEqual({ id: admin.id, email: admin.email });
    expect((await admin.post('/api/auth/login', { email: admin.email, password: admin.password })).statusCode).toBe(401);
    // The tokens of one app are no use in the other.
    p.cookies.a53_admin_access = p.cookies.a53_access;
    p.cookies.a53_admin_refresh = p.cookies.a53_refresh;
    expect((await p.get('/api/admin/users')).statusCode).toBe(401);
    expect((await p.post('/api/admin/auth/refresh')).statusCode).toBe(401);
    admin.cookies.a53_access = admin.cookies.a53_admin_access;
    admin.cookies.a53_refresh = admin.cookies.a53_admin_refresh;
    expect((await admin.get('/api/account/me')).statusCode).toBe(401);
    expect((await admin.post('/api/auth/refresh')).statusCode).toBe(401);
  });
  it('keeps two accounts with the same address apart', async () => {
    const email = 'both@example.com';
    const [p, admin] = [await t.person(email), await t.admin(email)];
    const logins = async () => [(await t.browser().post('/api/auth/login', { email, password: p.password })).statusCode, (await t.browser().post('/api/admin/auth/login', { email, password: admin.password })).statusCode];
    expect(await logins()).toEqual([200, 200]);

    // A link of one app does not open in the other.
    await p.post('/api/auth/forgot', { email });
    const web = t.lastToken();
    expect((await p.post('/api/admin/auth/reset', { token: web, password: 'taken over 1' })).statusCode).toBe(400);
    await admin.post('/api/admin/auth/forgot', { email });
    expect(t.mails.at(-1)!.link!.url).toMatch(/^http:\/\/localhost:5174\//);
    expect(t.mails.at(-1)!.text.join()).toMatch(/admin account/);
    expect((await p.post('/api/auth/reset', { token: t.lastToken(), password: 'taken over 2' })).statusCode).toBe(400);
    expect((await p.get('/api/account/me')).statusCode).toBe(200);

    expect((await admin.post('/api/admin/auth/reset', { token: t.lastToken(), password: 'new admin one' })).statusCode).toBe(200);
    expect((await admin.get('/api/admin/users')).statusCode).toBe(401);
    expect((await p.get('/api/account/me')).statusCode).toBe(200);
    admin.password = 'new admin one';
    await admin.post('/api/admin/auth/login', { email, password: admin.password });
    expect((await admin.post('/api/admin/account/password', { current: p.password, password: 'new admin two' })).statusCode).toBe(400);
    expect((await admin.post('/api/admin/account/password', { current: admin.password, password: 'new admin two' })).statusCode).toBe(200);
    admin.password = 'new admin two';
    expect(await logins()).toEqual([200, 200]);

    await admin.post(`/api/admin/users/${p.id}/block`);
    expect(await logins()).toEqual([403, 200]);
    expect((await admin.get('/api/admin/users')).statusCode).toBe(200);
    await admin.post(`/api/admin/users/${p.id}/unblock`);
    await p.post('/api/auth/login', { email, password: p.password });
    expect((await p.post('/api/account/delete-account', { password: p.password })).statusCode).toBe(200);
    expect(await logins()).toEqual([401, 200]);
  });
  it('does not lock an admin out for wrong passwords in the editor', async () => {
    const admin = await t.admin('locked@example.com');
    for (let i = 0; i < 10; i++) await admin.post('/api/auth/login', { email: admin.email, password: 'wrong wrong' });
    expect((await admin.post('/api/auth/login', { email: admin.email, password: 'wrong wrong' })).statusCode).toBe(429);
    expect((await admin.post('/api/admin/auth/login', { email: admin.email, password: admin.password })).statusCode).toBe(200);
  });
  it('lists devices of admins, and removes an admin at once', async () => {
    const [a, b] = [await t.admin('keeps@example.com'), await t.admin('leaves@example.com')];
    await t.browser().post('/api/admin/auth/login', { email: a.email, password: a.password });
    const devices = (await a.get('/api/admin/account/sessions')).data;
    expect(devices).toHaveLength(2);
    // Not somebody else's.
    await b.del(`/api/admin/account/sessions/${devices.find((d: any) => d.current).id}`);
    expect((await a.get('/api/admin/admins')).data.map((x: any) => x.email)).toEqual(expect.arrayContaining([a.email, b.email]));
    expect((await a.get('/api/admin/admins')).body).not.toContain('password');
    expect((await a.del(`/api/admin/admins/${a.id}`)).statusCode).toBe(400);
    expect((await a.del(`/api/admin/admins/${b.id}`)).statusCode).toBe(200);
    expect((await b.get('/api/admin/users')).statusCode).toBe(401);
    expect((await b.post('/api/admin/auth/refresh')).statusCode).toBe(401);
    expect((await a.get('/api/admin/log')).data[0]).toMatchObject({ admin_email: a.email, action: 'remove_admin', details: { email: b.email } });
  });
  it('blocks a user at once', async () => {
    const admin = await t.admin('admin2@example.com');
    const p = await t.person('bad@example.com');
    await admin.post(`/api/admin/users/${p.id}/block`);
    expect((await p.get('/api/account/me')).statusCode).toBe(401);
    expect((await p.post('/api/auth/login', { email: p.email, password })).statusCode).toBe(403);
    await admin.post(`/api/admin/users/${p.id}/unblock`);
    expect((await p.post('/api/auth/login', { email: p.email, password })).statusCode).toBe(200);
    const details = (await admin.get(`/api/admin/users/${p.id}`)).data;
    expect(details.log.map((l: any) => l.action)).toEqual(['unblock', 'block']);
    expect(details).not.toHaveProperty('password_hash');
  });
});
