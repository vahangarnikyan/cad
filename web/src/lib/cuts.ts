import type { Ceiling, Finish, Floor, Flooring, Look, Separator, WallCut } from '../types';
import { findAreas, separatorSides, type AreaShape } from './areas';
import { ceilingParts } from './ceilings';
import { flooringOn, textureCopy } from './flooring';
import { uid } from './geometry';
import { sameLook, spacesOf } from './patches';
import { wallFaces, type Face } from './walls/faces';
import { finishOn, finishesOn } from './walls/finishes';
import { lengthOf } from './walls/follow';
import { cutThrough, divideFaces, wholePatch } from './walls/patches';
import { effectiveScale } from './wiring';

/**
 * Projects from before there were cuts. Separators divided the finishes as well then, and a ceiling had its finish together
 * with its height. Where the finishes on both sides of a separator differ, a cut takes its place, so that nothing looks different.
 */
export function addCuts(floor: Floor): boolean {
  const d = floor.design;
  // Once there are lists, what is missing from them was deleted.
  const old = !d.floorCuts && !d.ceilingCuts && !d.wallCuts;
  d.floorCuts ??= [];
  d.ceilingCuts ??= [];
  d.wallCuts ??= [];
  d.ceilingLooks ??= [];
  const empty = JSON.stringify(d);
  if (!old) return false;
  cutCeilings(floor);
  cutFloors(floor);
  cutWalls(floor);
  // Empty lists alone are no reason to save.
  return JSON.stringify(d) !== empty;
}

const lookOf = ({ color, texture }: Look): Look => ({ ...(color && { color }), ...(texture && { texture: textureCopy(texture) }) });
/** Those with a different finish on both sides. may: whether two areas beside it can be in one piece at all. */
function dividing<T extends AreaShape>(separators: Separator[], areas: T[], lookAt: (a: T) => Look | undefined, may: (a: T, b: T) => boolean): Separator[] {
  return separators
    .filter((s) => {
      const beside = separatorSides(areas, s).areas;
      return beside.some((a, i) => beside.slice(i + 1).some((b) => may(a, b) && !sameLook(lookAt(a), lookAt(b))));
    })
    .map((s) => ({ id: uid(), points: s.points.map((p) => ({ ...p })) }));
}

function cutCeilings(floor: Floor) {
  const d = floor.design;
  const list = (d.ceilings ?? []) as (Ceiling & Look)[];
  if (!list.some((c) => c.color || c.texture)) return;
  const parts = ceilingParts(floor);
  const even = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  d.ceilingCuts!.push(...dividing(d.ceilingSeparators ?? [], parts.filter((p) => !p.shaft), (p) => p.ceiling as Look | undefined, (a, b) => even(a.drop, b.drop) && even(a.thickness, b.thickness)));
  d.ceilingLooks!.push(...list.filter((c) => c.color || c.texture).map((c): Flooring => ({ id: uid(), x: c.x, y: c.y, ...lookOf(c) })));
  d.ceilings = list.filter((c) => c.drop > 0).map(({ color: _, texture: __, ...c }) => c);
}

function cutFloors(floor: Floor) {
  const d = floor.design;
  if (!d.flooring?.length || !d.separators?.length) return;
  const areas = findAreas(d, effectiveScale(floor)).filter((a) => !a.shaft);
  const worn = flooringOn(areas, d.flooring);
  d.floorCuts!.push(...dividing(d.separators, areas, (a) => worn.get(a.key), () => true));
}

function cutWalls(floor: Floor) {
  const d = floor.design;
  if (!d.finishes?.length || !d.separators?.length) return;
  const scale = effectiveScale(floor);
  const areas = findAreas(d, scale);
  const before = wallFaces(floor, areas).map((face) => wholePatch(face, scale));
  const now = wallFaces(floor, spacesOf(d, areas, scale));
  const known = new Set(before.map((p) => p.key));
  if (now.every((f) => known.has(f.key))) return;
  const worn = finishesOn(before, d.finishes);
  /** Where another face is along this one, in plan units; null when it is not on it. */
  const on = (face: Face, old: Face): [number, number] | null => {
    if (face.normal.x * old.normal.x + face.normal.y * old.normal.y < 0.999) return null;
    const length = lengthOf(face);
    const way = { x: (face.b.x - face.a.x) / length, y: (face.b.y - face.a.y) / length };
    const at = [old.a, old.b].map((p) => ({ x: (p.x - face.a.x) * way.x + (p.y - face.a.y) * way.y, off: Math.abs((p.x - face.a.x) * way.y - (p.y - face.a.y) * way.x) }));
    const [from, to] = [Math.max(0, Math.min(at[0].x, at[1].x)), Math.min(length, Math.max(at[0].x, at[1].x))];
    return at.some((p) => p.off > 1) || to - from < 1 ? null : [from, to];
  };
  const cuts: WallCut[] = [];
  for (const face of now) {
    if (known.has(face.key)) continue;
    const parts = before.flatMap((p) => { const at = on(face, p.face); return at ? [{ p, at }] : []; }).sort((a, b) => a.at[0] - b.at[0]);
    for (const [i, { p, at }] of parts.entries()) {
      const last = parts[i - 1];
      if (last && !sameLook(worn.get(last.p.key), worn.get(p.key))) cuts.push(cutThrough(wholePatch(face, scale), 'up', ((last.at[1] + at[0]) / 2) * scale, scale));
    }
  }
  const taken = new Set<Finish['id']>();
  d.finishes = divideFaces(now, cuts, scale).flatMap((x) => x.patches).flatMap((patch) => {
    let finish = worn.get(patch.key);
    let most = 0;
    if (!finish) for (const p of before) {
      const at = on(patch.face, p.face);
      const shared = at ? Math.min(at[1] * scale, patch.rect.to) - Math.max(at[0] * scale, patch.rect.from) : 0;
      if (shared > most) [most, finish] = [shared, worn.get(p.key)];
    }
    if (!finish) return [];
    if (known.has(patch.key)) return [finish];
    const id = taken.has(finish.id) ? uid() : finish.id;
    taken.add(id);
    return [finishOn(patch, finish, id)];
  });
  d.wallCuts!.push(...cuts);
}
