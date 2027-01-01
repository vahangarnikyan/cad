import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from './config.js';
import { saveSettings } from './settings.js';
import { testApp, type TestApp } from './testing.js';

let t: TestApp;
beforeAll(async () => void (t = await testApp()));
afterAll(() => t.close());

type Browser = ReturnType<TestApp['browser']>;
const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#a86' } }).png().toBuffer();
async function upload(b: Browser, url = '/api/assets', width = 40, height = 20, name = 'Red_brick.png') {
  const body = Buffer.concat([Buffer.from(`--x\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`), await picture(width, height), Buffer.from('\r\n--x--\r\n')]);
  return b.post(url, body, { 'content-type': 'multipart/form-data; boundary=x' });
}
const names = async (b: Browser, url = '/api/assets') => ((await b.get(url)).data as { name: string }[]).map((a) => a.name);
const paint = (b: Browser, floor: string, asset: string) => b.patch(`/api/floors/${floor}`, { design: { finishes: [{ id: 'f', wall: 'w', texture: { asset } }] } });
let n = 0;
async function subscriber() {
  const p = await t.person(`painter${++n}@example.com`);
  await p.buy(1);
  const project = (await p.newProject()).data;
  return Object.assign(p, { project: project.id as string, floor: project.floors[0].id as string });
}
const exists = (file: string) => fs.existsSync(path.join(config.uploadDir, file));

describe("a user's textures", () => {
  it('are named after the file, made smaller, and can be changed', async () => {
    const p = await subscriber();
    const { statusCode, data } = await upload(p, undefined, 3000, 1500);
    expect(statusCode).toBe(201);
    expect(data).toMatchObject({ name: 'Red brick', width: 2048, height: 1024, tile_width: 1, shared: false });
    expect((await p.patch(`/api/assets/${data.id}`, { name: 'Brick', tile_width: 0.6 })).data).toMatchObject({ name: 'Brick', tile_width: 0.6 });
    expect((await p.patch(`/api/assets/${data.id}`, { tile_width: 0 })).statusCode).toBe(400);
    const res = await p.get(`/uploads/${data.file}`);
    expect([res.statusCode, res.headers['content-type']]).toEqual([200, 'image/webp']);
  });
  it('are for nobody else, also not by naming them in a design', async () => {
    const [p, other] = [await subscriber(), await subscriber()];
    const { id, file } = (await upload(p)).data;
    expect(await names(other)).toEqual([]);
    expect((await other.get(`/uploads/${file}`)).statusCode).toBe(404);
    expect((await other.patch(`/api/assets/${id}`, { name: 'Mine' })).statusCode).toBe(404);
    expect((await other.del(`/api/assets/${id}`)).statusCode).toBe(404);
    await paint(other, other.floor, id);
    expect((await other.get(`/api/projects/${other.project}`)).data.assets).toEqual([]);
    expect((await other.get(`/uploads/${file}`)).statusCode).toBe(404);
    expect((await t.browser().get('/api/assets')).statusCode).toBe(401);
  });
  it('stay on walls after they are deleted, and are really gone when unused', async () => {
    const p = await subscriber();
    const [used, unused] = [(await upload(p)).data, (await upload(p)).data];
    await paint(p, p.floor, used.id);
    for (const { id } of [used, unused]) expect((await p.del(`/api/assets/${id}`)).statusCode).toBe(200);
    expect(await names(p)).toEqual([]);
    expect([exists(used.file), exists(unused.file)]).toEqual([true, false]);
    expect((await p.get(`/api/projects/${p.project}`)).data.assets).toMatchObject([{ id: used.id }]);
    expect((await p.get(`/uploads/${used.file}`)).statusCode).toBe(200);
  });
  it.each(['flooring', 'ceilings', 'ceilingLooks', 'ceilingSides'])('stay on floors and ceilings as well (%s)', async (list) => {
    const p = await subscriber();
    const { data } = await upload(p);
    await p.patch(`/api/floors/${p.floor}`, { design: { [list]: [{ id: 'f', x: 1, y: 1, texture: { asset: data.id } }] } });
    await p.del(`/api/assets/${data.id}`);
    expect(exists(data.file)).toBe(true);
    expect((await p.get(`/api/projects/${p.project}`)).data.assets).toHaveLength(1);
  });
  it('need a subscription to be uploaded, and a real image', async () => {
    const p = await t.person('free@example.com');
    expect((await upload(p)).data.code).toBe('READ_ONLY');
    const s = await subscriber();
    const text = Buffer.from('--x\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\nhello\r\n--x--\r\n');
    expect((await s.post('/api/assets', text, { 'content-type': 'multipart/form-data; boundary=x' })).statusCode).toBe(400);
  });
  it('are visible in the sample project, but only those it uses', async () => {
    const owner = await subscriber();
    const [used, unused] = [(await upload(owner)).data, (await upload(owner)).data];
    await paint(owner, owner.floor, used.id);
    await saveSettings(t.db, { sampleProjectId: owner.project });
    const visitor = await t.person('visitor@example.com');
    expect((await visitor.get(`/api/projects/${owner.project}`)).data.assets).toMatchObject([{ id: used.id }]);
    expect((await visitor.get(`/uploads/${used.file}`)).statusCode).toBe(200);
    expect((await visitor.get(`/uploads/${unused.file}`)).statusCode).toBe(404);
    await saveSettings(t.db, { sampleProjectId: null });
    expect((await visitor.get(`/uploads/${used.file}`)).statusCode).toBe(404);
  });
  it('go with the account', async () => {
    const p = await subscriber();
    const { file } = (await upload(p)).data;
    expect((await p.post('/api/account/delete-account', { password: p.password })).statusCode).toBe(200);
    expect(exists(file)).toBe(false);
  });
});

describe('shared textures', () => {
  it('are managed by admins, for every user', async () => {
    const admin = await t.admin('library@example.com');
    const p = await subscriber();
    const { id, file } = (await upload(admin, '/api/admin/assets', 40, 20, 'Oak.png')).data;
    expect((await p.get('/api/assets')).data).toMatchObject([{ name: 'Oak', shared: true }]);
    expect((await p.get(`/uploads/${file}`)).statusCode).toBe(200);
    expect((await admin.get(`/api/admin/assets/${id}/file`)).headers['content-type']).toBe('image/webp');
    // Users cannot change them, and are no admins.
    expect((await p.patch(`/api/assets/${id}`, { name: 'Mine' })).statusCode).toBe(404);
    expect((await p.del(`/api/assets/${id}`)).statusCode).toBe(404);
    expect((await upload(p, '/api/admin/assets')).statusCode).toBe(401);
    await paint(p, p.floor, id);
    expect((await admin.patch(`/api/admin/assets/${id}`, { name: 'Old oak' })).data.name).toBe('Old oak');
    expect((await admin.del(`/api/admin/assets/${id}`)).statusCode).toBe(200);
    expect(await names(p)).toEqual([]);
    expect((await p.get(`/api/projects/${p.project}`)).data.assets).toMatchObject([{ name: 'Old oak', shared: true }]);
    expect(((await admin.get('/api/admin/log')).data as { action: string }[]).slice(0, 3).map((x) => x.action)).toEqual(['remove_texture', 'change_texture', 'add_texture']);
  });
  it('do not include what users uploaded', async () => {
    const admin = await t.admin('curious@example.com');
    const { id } = (await upload(await subscriber())).data;
    expect(await names(admin, '/api/admin/assets')).toEqual([]);
    expect((await admin.get(`/api/admin/assets/${id}/file`)).statusCode).toBe(404);
    expect((await admin.del(`/api/admin/assets/${id}`)).statusCode).toBe(404);
  });
});
