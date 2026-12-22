import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import sharp from 'sharp';
import * as z from 'zod/v4';
import { AiError, detectWalls, listModels } from './ai.js';
import { config } from './config.js';
import type { Db } from './db.js';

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
const SettingsPatch = z.object({ aiModel: z.string().trim().min(1).max(100).nullable() });
const Id = z.object({ id: z.uuid() });

class HttpError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Stores an uploaded image (EXIF rotation applied) and returns its name and size. */
async function storeImage(req: FastifyRequest) {
  const part = await req.file();
  if (!part) throw new HttpError(400, 'No file uploaded.');
  const ext = IMAGE_TYPES[part.mimetype];
  if (!ext) throw new HttpError(415, 'Upload a PNG, JPEG or WebP image (PDFs are converted in the browser).');
  const input = await part.toBuffer();
  let out: Buffer;
  let info: { width: number; height: number };
  try {
    ({ data: out, info } = await sharp(input).rotate().toBuffer({ resolveWithObject: true }));
  } catch {
    throw new HttpError(400, 'The file could not be read as an image.');
  }
  const name = `${randomUUID()}.${ext}`;
  await fs.mkdir(config.uploadDir, { recursive: true });
  await fs.writeFile(path.join(config.uploadDir, name), out);
  return { name, width: info.width, height: info.height };
}

async function removeUpload(name: string | null | undefined) {
  if (name) await fs.rm(path.join(config.uploadDir, path.basename(name)), { force: true });
}

export function registerRoutes(app: FastifyInstance, db: Db) {
  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: 'Invalid request: ' + err.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') });
    if (err instanceof HttpError || err instanceof AiError) return reply.code(err instanceof AiError ? err.status : err.statusCode).send({ error: err.message });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Internal server error.' });
  });

  const loadProject = async (id: string) => {
    const { rows } = await db.query('select * from projects where id = $1', [id]);
    if (!rows[0]) throw new HttpError(404, 'Project not found.');
    const floors = await db.query('select * from floors where project_id = $1 order by idx', [id]);
    return { ...rows[0], floors: floors.rows };
  };
  const loadFloor = async (id: string) => {
    const { rows } = await db.query('select * from floors where id = $1', [id]);
    if (!rows[0]) throw new HttpError(404, 'Floor not found.');
    return rows[0];
  };

  const loadSettings = async () => {
    const { rows } = await db.query<{ data: { aiModel?: string | null } }>('select data from app_settings where id = 1');
    return { aiModel: rows[0]?.data.aiModel ?? null, aiKeyConfigured: !!config.geminiApiKey };
  };

  app.get('/api/health', async () => ({ ok: true, db: db.kind }));

  app.get('/api/settings', loadSettings);
  app.patch('/api/settings', async (req) => {
    const body = SettingsPatch.parse(req.body);
    await db.query('update app_settings set data = $1::jsonb where id = 1', [JSON.stringify({ aiModel: body.aiModel })]);
    return loadSettings();
  });
  app.get('/api/ai/models', async () => listModels());

  app.get('/api/projects', async () => {
    const { rows } = await db.query(
      `select p.id, p.name, p.type, p.created_at, p.updated_at,
              (select count(*)::int from floors f where f.project_id = p.id) as floor_count
       from projects p order by p.updated_at desc`,
    );
    return rows;
  });

  app.post('/api/projects', async (req, reply) => {
    const body = ProjectCreate.parse(req.body);
    const id = randomUUID();
    await db.query('insert into projects (id, name, type) values ($1, $2, $3)', [id, body.name, body.type]);
    for (const [idx, f] of body.floors.entries()) {
      await db.query('insert into floors (id, project_id, idx, name, ceiling_height) values ($1, $2, $3, $4, $5)', [randomUUID(), id, idx, f.name, f.ceilingHeight]);
    }
    return reply.code(201).send(await loadProject(id));
  });

  app.get('/api/projects/:id', async (req) => loadProject(Id.parse(req.params).id));

  app.patch('/api/projects/:id', async (req) => {
    const { id } = Id.parse(req.params);
    const body = ProjectPatch.parse(req.body);
    await loadProject(id);
    if (body.name !== undefined) await db.query('update projects set name = $2, updated_at = now() where id = $1', [id, body.name]);
    if (body.settings !== undefined) await db.query('update projects set settings = $2::jsonb, updated_at = now() where id = $1', [id, JSON.stringify(body.settings)]);
    return { ok: true };
  });

  app.delete('/api/projects/:id', async (req) => {
    const { id } = Id.parse(req.params);
    const project = await loadProject(id);
    await db.query('delete from projects where id = $1', [id]);
    await removeUpload(project.plot_file);
    for (const f of project.floors) await removeUpload(f.plan_file);
    return { ok: true };
  });

  app.post('/api/projects/:id/plot', async (req) => {
    const { id } = Id.parse(req.params);
    const project = await loadProject(id);
    const img = await storeImage(req);
    await db.query('update projects set plot_file = $2, plot_width = $3, plot_height = $4, updated_at = now() where id = $1', [id, img.name, img.width, img.height]);
    await removeUpload(project.plot_file);
    return { plot_file: img.name, plot_width: img.width, plot_height: img.height };
  });

  app.post('/api/projects/:id/floors', async (req, reply) => {
    const { id } = Id.parse(req.params);
    const body = FloorCreate.parse(req.body);
    const project = await loadProject(id);
    if (project.floors.length >= 100) throw new HttpError(400, 'A project can have at most 100 floors.');
    const index = Math.min(body.index, project.floors.length);
    const { rows } = await db.query(
      `with moved as (update floors set idx = idx + 1 where project_id = $2 and idx >= $3),
            edited as (update projects set updated_at = now() where id = $2)
       insert into floors (id, project_id, idx, name, ceiling_height, scale, design) values ($1, $2, $3, $4, $5, $6, $7::jsonb) returning *`,
      [randomUUID(), id, index, body.name, body.ceilingHeight, body.scale ?? null, JSON.stringify(body.design ?? {})],
    );
    return reply.code(201).send(rows[0]);
  });

  app.delete('/api/floors/:id', async (req) => {
    const { id } = Id.parse(req.params);
    const floor = await loadFloor(id);
    const { rows } = await db.query(
      `with gone as (delete from floors where id = $1 and (select count(*) from floors where project_id = $2) > 1 returning idx),
            moved as (update floors set idx = floors.idx - 1 from gone where floors.project_id = $2 and floors.idx > gone.idx),
            edited as (update projects set updated_at = now() where id = $2 and exists (select 1 from gone))
       select idx from gone`,
      [id, floor.project_id],
    );
    if (!rows.length) throw new HttpError(409, 'The last floor of a project cannot be deleted.');
    await removeUpload(floor.plan_file);
    return { ok: true };
  });

  app.patch('/api/floors/:id', async (req) => {
    const { id } = Id.parse(req.params);
    const body = FloorPatch.parse(req.body);
    const floor = await loadFloor(id);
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

  app.post('/api/floors/:id/plan', async (req) => {
    const { id } = Id.parse(req.params);
    const floor = await loadFloor(id);
    const img = await storeImage(req);
    await db.query('update floors set plan_file = $2, plan_width = $3, plan_height = $4, updated_at = now() where id = $1', [id, img.name, img.width, img.height]);
    await removeUpload(floor.plan_file);
    return { plan_file: img.name, plan_width: img.width, plan_height: img.height };
  });

  app.post('/api/floors/:id/detect-walls', async (req) => {
    const { id } = Id.parse(req.params);
    const floor = await loadFloor(id);
    if (!floor.plan_file) throw new HttpError(400, 'Upload a floor plan first.');
    const { aiModel } = await loadSettings();
    if (!aiModel) throw new HttpError(400, 'Choose an AI model first: Projects page → Settings.');
    return detectWalls(path.join(config.uploadDir, path.basename(floor.plan_file)), aiModel);
  });
}
