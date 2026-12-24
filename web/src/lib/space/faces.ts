import type { Pt3 } from '../../types';
import type { Face } from '../walls/faces';

/** A piece of a wall face: along it from its start, and up, in meters. */
export interface Panel {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/** Where it is highest, in meters. */
export const heightOf = ({ tops }: Pick<Face, 'tops'>) => Math.max(...tops.map((t) => t.top));

/** The face without its doors and windows, up to what it ends at. */
export function facePanels(face: Pick<Face, 'a' | 'b' | 'openings' | 'tops'>, scale: number): Panel[] {
  const height = heightOf(face);
  const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y) * scale;
  const out: Panel[] = [];
  const add = (from: number, to: number, bottom: number, top: number) => {
    if (to - from > 1e-4 && top - bottom > 1e-4) out.push({ from, to, bottom, top });
  };
  let at = 0;
  for (const o of face.openings) {
    const from = Math.max(o.from * scale, at);
    const to = o.to * scale;
    if (to <= from) continue;
    add(at, from, 0, height);
    add(from, to, 0, o.bottom);
    add(from, to, o.top, height);
    at = to;
  }
  add(at, length, 0, height);
  if (face.tops.length === 1) return out;
  return out.flatMap((p) =>
    face.tops.flatMap((t) => {
      const part = { from: Math.max(p.from, t.from * scale), to: Math.min(p.to, t.to * scale), bottom: p.bottom, top: Math.min(p.top, t.top) };
      return part.to - part.from > 1e-4 && part.top - part.bottom > 1e-4 ? [part] : [];
    }),
  );
}

/** How far along a line of sight it meets the face from the front, in steps of `way`; null when it does not. In meters, as seen from the floor. */
export function hitFace(face: Pick<Face, 'a' | 'b' | 'normal'>, panels: Panel[], scale: number, eye: Pt3, way: Pt3): number | null {
  const towards = way.x * face.normal.x + way.y * face.normal.y;
  if (towards > -1e-9) return null;
  const a = { x: face.a.x * scale, y: face.a.y * scale };
  const t = ((a.x - eye.x) * face.normal.x + (a.y - eye.y) * face.normal.y) / towards;
  if (t < 0) return null;
  const length = Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y);
  const along = ((eye.x + way.x * t - a.x) * (face.b.x - face.a.x) + (eye.y + way.y * t - a.y) * (face.b.y - face.a.y)) / length;
  const z = eye.z + way.z * t;
  return panels.some((p) => along >= p.from && along <= p.to && z >= p.bottom && z <= p.top) ? t : null;
}
