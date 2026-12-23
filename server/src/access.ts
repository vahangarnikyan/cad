import type { User } from './auth/sessions.js';
import type { Queryable } from './db.js';
import { HttpError } from './errors.js';
import { loadSettings } from './settings.js';

/** Whether project p can be changed by its owner now: it has a slot in an active subscription. */
export const EDITABLE = `exists (
  select 1 from subscription_projects sp join subscriptions s on s.id = sp.subscription_id
  where sp.project_id = p.id and s.user_id = p.owner_id and s.starts_at <= now() and s.ends_at > now())`;

export interface ProjectRow {
  id: string;
  name: string;
  plot_file: string | null;
  editable: boolean;
  /** Belongs to somebody else, and is there for everybody to look at. */
  sample: boolean;
  [column: string]: unknown;
}

/** The project, when this user may see it: their own, or the sample. */
export async function readable(q: Queryable, user: User, id: string): Promise<ProjectRow> {
  const { rows } = await q.query(`select p.*, ${EDITABLE} as editable from projects p where p.id = $1`, [id]);
  if (rows[0]) {
    const { owner_id, ...project } = rows[0];
    if (owner_id === user.id) return { ...project, sample: false };
    if ((await loadSettings(q)).sampleProjectId === id) return { ...project, sample: true, editable: false };
  }
  throw new HttpError(404, 'Project not found.');
}
/** The project, when this user may change it. */
export async function editable(q: Queryable, user: User, id: string) {
  const project = await readable(q, user, id);
  if (!project.editable) throw new HttpError(403, project.sample ? 'The sample project cannot be changed.' : 'This project is read-only. It needs a place in an active subscription.', 'READ_ONLY');
  return project;
}
/** The project, when it is this user's own, also when it is read-only. */
export async function owned(q: Queryable, user: User, id: string) {
  const project = await readable(q, user, id);
  if (project.sample) throw new HttpError(403, 'The sample project cannot be changed.', 'READ_ONLY');
  return project;
}
/** A floor of a project this user may change. */
export async function editableFloor(q: Queryable, user: User, id: string) {
  const { rows } = await q.query('select * from floors where id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Floor not found.');
  await editable(q, user, rows[0].project_id);
  return rows[0];
}
