import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import * as z from 'zod/v4';
import { addAsset, assetsOf, changeAsset, listAssets, mayViewAsset, removeAsset } from './assets.js';
import { EDITABLE, editable, editableFloor, owned, readable } from './access.js';
import { detectWalls } from './ai.js';
import { requireLogin } from './auth/sessions.js';
import { takeSlot } from './billing/subscriptions.js';
import { config } from './config.js';
import type { Context } from './context.js';
import type { User } from './auth/sessions.js';
import { HttpError } from './errors.js';
import { deleteFiles, storeImage } from './files.js';
import { loadSettings } from './settings.js';

const ProjectCreate = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(['house', 'commercial', 'apartment']),
  floors: z
    .array(z.object({ name: z.string().trim().min(1).max(60), ceilingHeight: z.number().min(1.5).max(20) }))
    .min(1)
    .max(100),
});
const ProjectPatch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});
const FloorPatch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  ceiling_height: z.number().min(1.5).max(20).optional(),
  scale: z.number().positive().nullable().optional(),
  design: z.record(z.string(), z.unknown()).optional(),
});
const FloorCreate = z.object({
  name: z.string().trim().min(1).max(60),
  ceilingHeight: z.number().min(1.5).max(20),
  /** Position from the bottom; the floors from there on move up by one. */
  index: z.number().int().min(0).max(100),
  scale: z.number().positive().nullable().optional(),
  design: z.record(z.string(), z.unknown()).optional(),
});
const Id = z.object({ id: z.uuid() });

/** What the small picture of project p shows: the walls and openings (and the types of doors) of its ground floor, or else of the lowest floor with walls. */
const PREVIEW = `(
  select jsonb_build_object('scale', f.scale, 'plan_width', f.plan_width, 'plan_height', f.plan_height, 'walls', f.design->'walls', 'openings', coalesce(f.design->'openings', '[]'), 'doors', coalesce(p.settings->'doors', '[]'))
  from floors f where f.project_id = p.id and f.design #> '{walls,0}' is not null
  order by coalesce(f.id::text = p.settings->>'groundFloor', false) desc, f.idx limit 1)`;

export function projectRoutes(app: FastifyInstance, ctx: Context) {
  const { db } = ctx;
  app.addHook('onRequest', requireLogin(db, 'web'));

  const loadProject = async (user: User, id: string) => {
    const project = await readable(db, user, id);
    const floors = await db.query('select * from floors where project_id = $1 order by idx', [id]);
    return { ...project, floors: floors.rows, assets: await assetsOf(db, id) };
  };
  const floorsOf = async (id: string) => (await db.query('select * from floors where project_id = $1', [id])).rows;

  app.get('/projects', async ({ user }) => {
    const list = (where: string, param: string) =>
      db.query(
        `select p.id, p.name, p.type, p.created_at, p.updated_at, ${EDITABLE} as editable,
                (select count(*)::int from floors f where f.project_id = p.id) as floor_count,
                ${PREVIEW} as preview
         from projects p where ${where} order by p.updated_at desc`,
        [param],
      );
    const { rows } = await list('p.owner_id = $1', user.id);
    const { sampleProjectId } = await loadSettings(db);
    if (rows.length || !sampleProjectId) return rows.map((p) => ({ ...p, sample: false }));
    return (await list('p.id = $1', sampleProjectId)).rows.map((p) => ({ ...p, sample: true, editable: false }));
  });

  app.post('/projects', async (req, reply) => {
    const body = ProjectCreate.parse(req.body);
    const id = randomUUID();
    await db.tx(async (q) => {
      await q.query('insert into projects (id, owner_id, name, type) values ($1, $2, $3, $4)', [id, req.user.id, body.name, body.type]);
      await takeSlot(q, req.user.id, id);
      for (const [idx, f] of body.floors.entries()) {
        await q.query('insert into floors (id, project_id, idx, name, ceiling_height) values ($1, $2, $3, $4, $5)', [randomUUID(), id, idx, f.name, f.ceilingHeight]);
      }
    });
    return reply.code(201).send(await loadProject(req.user, id));
  });

  app.get('/projects/:id', async (req) => loadProject(req.user, Id.parse(req.params).id));

  /** Gives a read-only project a free place in the subscription. */
  app.post('/projects/:id/make-editable', async (req) => {
    const { id } = Id.parse(req.params);
    await owned(db, req.user, id);
    await db.tx((q) => takeSlot(q, req.user.id, id));
    return { ok: true };
  });

  app.patch('/projects/:id', async (req) => {
    const { id } = Id.parse(req.params);
    const body = ProjectPatch.parse(req.body);
    await editable(db, req.user, id);
    if (body.name !== undefined) await db.query('update projects set name = $2, updated_at = now() where id = $1', [id, body.name]);
    if (body.settings !== undefined) await db.query('update projects set settings = $2::jsonb, updated_at = now() where id = $1', [id, JSON.stringify(body.settings)]);
    return { ok: true };
  });

  app.delete('/projects/:id', async (req) => {
    const { id } = Id.parse(req.params);
    // Also when it is read-only: people decide about their own data. Its place in the subscription becomes free.
    const project = await owned(db, req.user, id);
    const floors = await floorsOf(id);
    await db.query('delete from projects where id = $1', [id]);
    await deleteFiles([project.plot_file, ...floors.map((f) => f.plan_file)]);
    return { ok: true };
  });

  app.post('/projects/:id/plot', async (req) => {
    const { id } = Id.parse(req.params);
    const project = await editable(db, req.user, id);
    const img = await storeImage(req);
    await db.query('update projects set plot_file = $2, plot_width = $3, plot_height = $4, updated_at = now() where id = $1', [id, img.name, img.width, img.height]);
    await deleteFiles([project.plot_file]);
    return { plot_file: img.name, plot_width: img.width, plot_height: img.height };
  });

  app.post('/projects/:id/floors', async (req, reply) => {
    const { id } = Id.parse(req.params);
    const body = FloorCreate.parse(req.body);
    await editable(db, req.user, id);
    const floors = await floorsOf(id);
    if (floors.length >= 100) throw new HttpError(400, 'A project can have at most 100 floors.');
    const index = Math.min(body.index, floors.length);
    const { rows } = await db.query(
      `with moved as (update floors set idx = idx + 1 where project_id = $2 and idx >= $3),
            edited as (update projects set updated_at = now() where id = $2)
       insert into floors (id, project_id, idx, name, ceiling_height, scale, design) values ($1, $2, $3, $4, $5, $6, $7::jsonb) returning *`,
      [randomUUID(), id, index, body.name, body.ceilingHeight, body.scale ?? null, JSON.stringify(body.design ?? {})],
    );
    return reply.code(201).send(rows[0]);
  });

  app.delete('/floors/:id', async (req) => {
    const { id } = Id.parse(req.params);
    const floor = await editableFloor(db, req.user, id);
    const { rows } = await db.query(
      `with gone as (delete from floors where id = $1 and (select count(*) from floors where project_id = $2) > 1 returning idx),
            moved as (update floors set idx = floors.idx - 1 from gone where floors.project_id = $2 and floors.idx > gone.idx),
            edited as (update projects set updated_at = now() where id = $2 and exists (select 1 from gone))
       select idx from gone`,
      [id, floor.project_id],
    );
    if (!rows.length) throw new HttpError(409, 'The last floor of a project cannot be deleted.');
    await deleteFiles([floor.plan_file]);
    return { ok: true };
  });

  app.patch('/floors/:id', async (req) => {
    const { id } = Id.parse(req.params);
    const body = FloorPatch.parse(req.body);
    const floor = await editableFloor(db, req.user, id);
    const sets: string[] = [];
    const params: unknown[] = [id];
    const set = (col: string, value: unknown, cast = '') => {
      params.push(value);
      sets.push(`${col} = $${params.length}${cast}`);
    };
    if (body.name !== undefined) set('name', body.name);
    if (body.ceiling_height !== undefined) set('ceiling_height', body.ceiling_height);
    if (body.scale !== undefined) set('scale', body.scale);
    if (body.design !== undefined) set('design', JSON.stringify(body.design), '::jsonb');
    if (sets.length) {
      await db.query(`update floors set ${sets.join(', ')}, updated_at = now() where id = $1`, params);
      await db.query('update projects set updated_at = now() where id = $1', [floor.project_id]);
    }
    return { ok: true };
  });

  app.post('/floors/:id/plan', async (req) => {
    const { id } = Id.parse(req.params);
    const floor = await editableFloor(db, req.user, id);
    const img = await storeImage(req);
    await db.query('update floors set plan_file = $2, plan_width = $3, plan_height = $4, updated_at = now() where id = $1', [id, img.name, img.width, img.height]);
    await deleteFiles([floor.plan_file]);
    return { plan_file: img.name, plan_width: img.width, plan_height: img.height };
  });

  app.post('/floors/:id/detect-walls', async (req) => {
    const { id } = Id.parse(req.params);
    const floor = await editableFloor(db, req.user, id);
    if (!floor.plan_file) throw new HttpError(400, 'Upload a floor plan first.');
    const { aiModel } = await loadSettings(db);
    if (!aiModel) throw new HttpError(503, 'Wall detection is not set up yet.');
    ctx.limits.hit(`detect:${req.user.id}`, 20, 60);
    return detectWalls(path.join(config.uploadDir, path.basename(floor.plan_file)), aiModel);
  });
}

/** The library as the editor sees it: the user's own textures, and those for everybody. */
export function assetRoutes(app: FastifyInstance, { db, limits }: Context) {
  app.addHook('onRequest', requireLogin(db, 'web'));
  app.get('/', async ({ user }) => [...(await listAssets(db, user.id)), ...(await listAssets(db, null))]);
  app.post('/', async (req, reply) => {
    const { rows } = await db.query('select 1 from subscriptions where user_id = $1 and starts_at <= now() and ends_at > now()', [req.user.id]);
    if (!rows.length) throw new HttpError(403, 'Uploading textures needs an active subscription.', 'READ_ONLY');
    limits.hit(`assets:${req.user.id}`, 200, 60);
    return reply.code(201).send(await addAsset(db, req, req.user.id));
  });
  app.patch('/:id', async (req) => changeAsset(db, req, req.user.id));
  app.delete('/:id', async (req) => {
    await removeAsset(db, req, req.user.id);
    return { ok: true };
  });
}

/** Plans, plots and textures, for who may see the project they belong to. */
export function uploadRoutes(app: FastifyInstance, { db }: Context) {
  app.addHook('onRequest', requireLogin(db, 'web'));
  app.get('/:file', async (req, reply) => {
    const { file } = z.object({ file: z.string().regex(/^[0-9a-f-]{36}\.(png|jpg|webp)$/) }).parse(req.params);
    const { rows } = await db.query('select id from projects where plot_file = $1 union select project_id from floors where plan_file = $1', [file]);
    if (rows[0]) await readable(db, req.user, rows[0].id);
    else {
      const asset = (await db.query<{ id: string; owner_id: string | null }>('select id, owner_id from assets where file = $1', [file])).rows[0];
      if (!asset || !(await mayViewAsset(db, req.user, asset))) throw new HttpError(404, 'File not found.');
    }
    // A file never changes: a new upload gets a new name.
    return reply.header('cache-control', 'private, max-age=2592000, immutable').sendFile(file, { cacheControl: false });
  });
}
