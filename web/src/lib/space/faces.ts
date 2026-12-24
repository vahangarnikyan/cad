import type { Pt3 } from '../../types';
import { archAt, archSteps } from '../arch';
import type { Face } from '../walls/faces';

/** A piece of a wall face: along it from its start, and up, in meters. */
export interface Panel {
  from: number;
  to: number;
  bottom: number;
  top: number;
  /** Next to an arch: where its lower edge is at both ends. bottom is the lower one of them. */
  slant?: [number, number];
}
/** The heights of its lower edge at from and to. */
export const footOf = (p: Panel): [number, number] => p.slant ?? [p.bottom, p.bottom];
export const panelSize = (p: Panel) => (p.to - p.from) * (p.top - (footOf(p)[0] + footOf(p)[1]) / 2);
/** The part of a panel within a rectangle. One with a slanted edge may fall apart in several. */
export function cutPanel(p: Panel, by: Panel): Panel[] {
  const [from, to, bottom, top] = [Math.max(p.from, by.from), Math.min(p.to, by.to), Math.max(p.bottom, by.bottom), Math.min(p.top, by.top)];
  if (to - from <= 1e-6 || top - bottom <= 1e-6) return [];
  if (!p.slant) return [{ from, to, bottom, top }];
  const [a, b] = p.slant;
  const at = (x: number) => a + ((b - a) * (x - p.from)) / (p.to - p.from);
  // Where the edge enters and leaves the rectangle.
  const turns = [bottom, top].map((y) => p.from + ((y - a) * (p.to - p.from)) / (b - a)).filter((x) => x > from + 1e-9 && x < to - 1e-9);
  const xs = [from, ...turns.sort((x, y) => x - y), to];
  return xs.slice(1).flatMap((x2, i): Panel[] => {
    const x1 = xs[i];
    const [y1, y2, mid] = [at(x1), at(x2), at((x1 + x2) / 2)];
    if (x2 - x1 <= 1e-6 || mid >= top - 1e-9) return [];
    if (mid <= bottom + 1e-9) return [{ from: x1, to: x2, bottom, top }];
    const foot: [number, number] = [Math.min(top, Math.max(bottom, y1)), Math.min(top, Math.max(bottom, y2))];
    return [{ from: x1, to: x2, bottom: Math.min(...foot), top, slant: foot }];
  });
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
    if (o.arch) {
      const arch = { width: o.arch.width * scale, height: o.top - o.bottom, rise: o.arch.rise };
      const start = o.arch.from * scale;
      const steps = archSteps(arch.width, arch.rise);
      for (let i = 0; i + 1 < steps.length; i++) {
        const slant: [number, number] = [o.bottom + archAt(arch, steps[i]), o.bottom + archAt(arch, steps[i + 1])];
        out.push(...cutPanel({ from: start + steps[i], to: start + steps[i + 1], bottom: Math.min(...slant), top: o.top, slant }, { from, to, bottom: 0, top: o.top }));
      }
    }
    at = to;
  }
  add(at, length, 0, height);
  if (face.tops.length === 1) return out;
  return out.flatMap((p) =>
    face.tops.flatMap((t) => cutPanel(p, { from: t.from * scale, to: t.to * scale, bottom: 0, top: t.top }).filter((part) => part.to - part.from > 1e-4 && part.top - part.bottom > 1e-4)),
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
  const over = (p: Panel) => !p.slant || z >= p.slant[0] + ((p.slant[1] - p.slant[0]) * (along - p.from)) / (p.to - p.from);
  return panels.some((p) => along >= p.from && along <= p.to && z >= p.bottom && z <= p.top && over(p)) ? t : null;
}
