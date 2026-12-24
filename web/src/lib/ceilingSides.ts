import type { CeilingSide, Look, Pt } from '../types';
import type { CeilingPart, CeilingStep } from './ceilings';
import { textureCopy } from './flooring';
import { projectOnSegment, uid } from './geometry';
import { common, sizeOf } from './regions';

/**
 * Colors and textures of the upright faces between two levels of a ceiling. Those faces are worked out anew all the
 * time, so a finish is not tied to one, but to the point in the middle of it. When the ceiling changes, carrySides moves
 * it to where its face is now. A face without one wears what the ceiling below it does.
 */

/** A point this close to a face is on it, in plan units. */
const ON = 1;
const middle = ({ a, b }: Pick<CeilingStep, 'a' | 'b'>): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const facing = (s: CeilingStep, t: CeilingStep) => s.normal.x * t.normal.x + s.normal.y * t.normal.y;

/** The finish of each face that has its own, by the key of the face. */
export function sidesOn(steps: CeilingStep[], list: CeilingSide[]): Map<string, CeilingSide> {
  const out = new Map<string, CeilingSide>();
  for (const side of list) {
    let best: { key: string; d: number } | null = null;
    for (const s of steps) {
      const { d } = projectOnSegment(side, s.a, s.b);
      if (d <= ON && (!best || d < best.d)) best = { key: s.key, d };
    }
    if (best && !out.has(best.key)) out.set(best.key, side);
  }
  return out;
}

const sideAt = (step: CeilingStep, { color, texture }: Look, id: string = uid()): CeilingSide => ({ id, ...middle(step), ...(color && { color }), ...(texture && { texture: textureCopy(texture) }) });
/** The finishes with these faces done in another way, or as the ceiling again. steps: all of the floor. */
export function withSides(list: CeilingSide[], steps: CeilingStep[], on: CeilingStep[], look: Look | null): CeilingSide[] {
  const changed = new Set(on.map((s) => s.key));
  const kept = [...sidesOn(steps, list)].filter(([key]) => !changed.has(key)).map(([, side]) => side);
  return [...kept, ...(look?.color || look?.texture ? on.map((s) => sideAt(s, look)) : [])];
}

/** All faces of a floor, with the parts of the ceiling that they belong to. */
export interface Sides {
  steps: CeilingStep[];
  parts: CeilingPart[];
}
/** How long two faces run along the same line, in plan units. */
function along(s: CeilingStep, t: CeilingStep) {
  if (facing(s, t) < 0.99) return 0;
  const length = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  const u = { x: (s.b.x - s.a.x) / length, y: (s.b.y - s.a.y) / length };
  const at = [t.a, t.b].map((p) => ({ on: (p.x - s.a.x) * u.x + (p.y - s.a.y) * u.y, off: Math.abs((p.x - s.a.x) * u.y - (p.y - s.a.y) * u.x) }));
  if (at.some((p) => p.off > ON)) return 0;
  return Math.min(length, Math.max(at[0].on, at[1].on)) - Math.max(0, Math.min(at[0].on, at[1].on));
}
/** The finishes after the ceiling changed. A face that is divided keeps its finish on both halves, one that moved takes it along, and that of a face that is gone goes as well. */
export function carrySides(list: CeilingSide[], before: Sides, after: Sides): CeilingSide[] {
  const shapeOf = ({ steps }: Sides) => JSON.stringify(steps.map((s) => [s.a, s.b, s.normal]));
  if (!list.length || shapeOf(before) === shapeOf(after)) return list;
  const worn = sidesOn(before.steps, list);
  const from = new Map<CeilingStep, CeilingStep>();
  // Those in the same place.
  for (const now of after.steps) {
    const [best] = before.steps.map((was) => ({ was, shared: along(was, now) })).filter((x) => x.shared > ON).sort((x, y) => y.shared - x.shared);
    if (best) from.set(now, best.was);
  }
  // Those that moved: the nearest one that faces the same way, on what was the same part of the ceiling.
  const stayed = new Set(from.values());
  const partOf = ({ parts }: Sides, step: CeilingStep) => parts.find((p) => p.key === step.part)!;
  const related = (was: CeilingStep, now: CeilingStep) => sizeOf(common(partOf(before, was).regions, partOf(after, now).regions)) > 0;
  const apart = (was: CeilingStep, now: CeilingStep) => Math.hypot(middle(was).x - middle(now).x, middle(was).y - middle(now).y);
  const pairs = after.steps
    .filter((now) => !from.has(now))
    .flatMap((now) => before.steps.filter((was) => !stayed.has(was) && facing(was, now) > 0.7 && related(was, now)).map((was) => ({ now, was, d: apart(was, now) })))
    .sort((x, y) => x.d - y.d);
  for (const { now, was } of pairs) {
    if (from.has(now) || stayed.has(was)) continue;
    from.set(now, was);
    stayed.add(was);
  }
  const used = new Set<string>();
  return after.steps.flatMap((now) => {
    const side = from.has(now) && worn.get(from.get(now)!.key);
    if (!side) return [];
    const id = used.has(side.id) ? uid() : side.id;
    used.add(id);
    return [sideAt(now, side, id)];
  });
}
