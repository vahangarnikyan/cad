import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import * as z from 'zod/v4';
import type { User } from './auth/sessions.js';
import type { Db, Queryable } from './db.js';
import { HttpError } from './errors.js';
import { deleteFiles, storeImage } from './files.js';
import { loadSettings } from './settings.js';

/**
 * The library: textures for now. Those with an owner are only for that user; those without one were added by an admin,
 * and are for everybody. One that is deleted while a design uses it leaves the library, but stays where it is used.
 */
const COLUMNS = 'id, kind, name, file, width, height, tile_width, owner_id is null as shared';
/** Enough for sharp walls, and small enough for a graphics card to hold many. */
const MAX_SIDE = 2048;
const MAX_ASSETS = 200;
/** Meters. */
const AssetPatch = z.object({ name: z.string().trim().min(1).max(80).optional(), tile_width: z.number().min(0.01).max(50).optional() });
const Id = z.object({ id: z.uuid() });

/** Whether floor f has asset a on a wall, or on the floor or ceiling of a room. */
const USED_ON_FLOOR = `(${['finishes', 'flooring', 'ceilings', 'ceilingLooks', 'ceilingSides'].map((list) => `f.design->'${list}' @> jsonb_build_array(jsonb_build_object('texture', jsonb_build_object('asset', a.id::text)))`).join(' or ')})`;

/** owner: null for the shared library. */
export const listAssets = async (q: Queryable, owner: string | null) =>
  (await q.query(`select ${COLUMNS} from assets where owner_id is not distinct from $1::uuid and archived_at is null order by created_at desc, id`, [owner])).rows;

export async function addAsset(db: Db, req: FastifyRequest, owner: string | null) {
  const { rows: count } = await db.query('select count(*)::int as n from assets where owner_id is not distinct from $1::uuid and archived_at is null', [owner]);
  if (count[0].n >= MAX_ASSETS) throw new HttpError(409, `The library is full: it holds ${MAX_ASSETS} textures. Delete some first.`);
  const img = await storeImage(req, { maxSide: MAX_SIDE });
  const name = path.parse(img.original).name.replace(/[_\s]+/g, ' ').trim().slice(0, 80) || 'Texture';
  try {
    const { rows } = await db.query(`insert into assets (id, owner_id, kind, name, file, width, height) values ($1, $2, 'texture', $3, $4, $5, $6) returning ${COLUMNS}`, [randomUUID(), owner, name, img.name, img.width, img.height]);
    return rows[0];
  } catch (err) {
    await deleteFiles([img.name]);
    throw err;
  }
}

export async function changeAsset(q: Queryable, req: FastifyRequest, owner: string | null) {
  const { id } = Id.parse(req.params);
  const { name, tile_width } = AssetPatch.parse(req.body);
  const { rows } = await q.query(
    `update assets set name = coalesce($3, name), tile_width = coalesce($4, tile_width) where id = $1 and owner_id is not distinct from $2::uuid and archived_at is null returning ${COLUMNS}`,
    [id, owner, name ?? null, tile_width ?? null],
  );
  if (!rows[0]) throw new HttpError(404, 'Texture not found.');
  return rows[0];
}

export async function removeAsset(db: Db, req: FastifyRequest, owner: string | null) {
  const { id } = Id.parse(req.params);
  const { rows } = await db.query(
    `select a.name, a.file, exists (select 1 from floors f where ${USED_ON_FLOOR}) as used from assets a where a.id = $1 and a.owner_id is not distinct from $2::uuid and a.archived_at is null`,
    [id, owner],
  );
  const asset = rows[0];
  if (!asset) throw new HttpError(404, 'Texture not found.');
  if (asset.used) await db.query('update assets set archived_at = now() where id = $1', [id]);
  else {
    await db.query('delete from assets where id = $1', [id]);
    await deleteFiles([asset.file]);
  }
  return asset as { name: string; used: boolean };
}

/** The assets that a project's designs use, also when they left the library. Never those of anybody but its owner. */
export const assetsOf = async (q: Queryable, projectId: string) =>
  (
    await q.query(
      `select ${COLUMNS} from assets a where (a.owner_id is null or a.owner_id = (select owner_id from projects where id = $1))
         and exists (select 1 from floors f where f.project_id = $1 and ${USED_ON_FLOOR})`,
      [projectId],
    )
  ).rows;

/** Whether a user may see the file of an asset: their own, a shared one, or one in the sample project. */
export async function mayViewAsset(q: Queryable, user: User, asset: { id: string; owner_id: string | null }) {
  if (asset.owner_id === null || asset.owner_id === user.id) return true;
  const { sampleProjectId } = await loadSettings(q);
  return !!sampleProjectId && (await assetsOf(q, sampleProjectId)).some((a) => a.id === asset.id);
}

/** The picture of a shared asset, for the admin app: it has no access to what users uploaded. */
export async function sendSharedAsset(q: Queryable, req: FastifyRequest, reply: FastifyReply) {
  const { rows } = await q.query('select file from assets where id = $1 and owner_id is null', [Id.parse(req.params).id]);
  if (!rows[0]) throw new HttpError(404, 'File not found.');
  return reply.header('cache-control', 'private, max-age=2592000, immutable').sendFile(rows[0].file, { cacheControl: false });
}
