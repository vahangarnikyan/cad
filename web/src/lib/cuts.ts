import type { Ceiling, Finish, Floor, Flooring, Look, Separator, WallCut } from '../types';
import { findAreas, separatorSides, type AreaShape } from './areas';
import { ceilingParts } from './ceilings';
import { flooringOn, textureCopy } from './flooring';
import { uid } from './geometry';
import { sameLook, spacesOf } from './patches';
import { heightOf } from './space/faces';
import { wallFaces, type Face } from './walls/faces';
import { finishOn, finishesOn } from './walls/finishes';
import { lengthOf } from './walls/follow';
import { alongFace, divideFaces, tieLines, wholePatch } from './walls/patches';
import { effectiveScale } from './wiring';

/**
 * Projects from before there were cuts. Separators divided the finishes as well then, and a ceiling had its finish together
 * with its height. Where the finishes on both sides of a separator differ, a cut takes its place, so that nothing looks different.
 */
export function addCuts(floor: Floor): boolean {
  const d = floor.design;
  const straight = straighten(floor);
  // Once there are lists, what is missing from them was deleted.
  const old = !d.floorCuts && !d.ceilingCuts && !d.wallCuts;
  d.floorCuts ??= [];
  d.ceilingCuts ??= [];
  d.wallCuts ??= [];
  d.ceilingLooks ??= [];
  const empty = JSON.stringify(d);
  if (!old) return straight;
  cutCeilings(floor);
  cutFloors(floor);
  cutWalls(floor);
  // Empty lists alone are no reason to save.
  return JSON.stringify(d) !== empty;
}

/** For a short time, cuts of walls could only be level or upright, through one place, from edge to edge of the piece that they were made in. */
type LevelCut = { id: string; wall: string; seg: number; side: 1 | -1; pos: number; height: number; dir: 'along' | 'up' };
function straighten(floor: Floor): boolean {
  const d = floor.design;
  const old = ((d.wallCuts ?? []) as (WallCut | LevelCut)[]).filter((c): c is LevelCut => 'dir' in c);
  if (!old.length) return false;
  const scale = effectiveScale(floor);
  const on = new Map<Face, { cut: LevelCut; x: number }[]>();
  const faces = wallFaces(floor, spacesOf(d, findAreas(d, scale), scale));
  for (const cut of old) {
    const places = faces.flatMap((face) => {
      const x = alongFace(face, cut);
      return x === null ? [] : [{ face, x, off: Math.max(0, -x, x - lengthOf(face)) }];
    });
    const [best] = places.sort((a, b) => a.off - b.off);
    if (best && !(cut.dir === 'up' && best.off > 1e-6)) on.set(best.face, [...(on.get(best.face) ?? []), { cut, x: best.x }]);
  }
  const TINY = 1e-6;
  const made = [...on].flatMap(([face, list]) => {
    const rects = [{ x1: 0, x2: lengthOf(face), y1: 0, y2: heightOf(face) / scale }];
    const lines: Separator[] = [];
    for (const { cut, x: along } of list) {
      const [x, y] = [Math.min(Math.max(along, 0), lengthOf(face)), cut.height / scale];
      const flat = cut.dir === 'along';
      const i = rects.findIndex((r) => x >= r.x1 - TINY && x <= r.x2 + TINY && y >= r.y1 - TINY && y <= r.y2 + TINY);
      if (i < 0) continue;
      const r = rects[i];
      rects.splice(i, 1, ...(flat ? [{ ...r, y2: y }, { ...r, y1: y }] : [{ ...r, x2: x }, { ...r, x1: x }]));
      lines.push({ id: cut.id, points: flat ? [{ x: r.x1, y }, { x: r.x2, y }] : [{ x, y: r.y1 }, { x, y: r.y2 }] });
    }
    return tieLines(face, lines, scale);
  });
  d.wallCuts = [...d.wallCuts!.filter((c) => !('dir' in c)), ...made];
  return true;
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
    const lines: Separator[] = [];
    for (const [i, { p, at }] of parts.entries()) {
      const last = parts[i - 1];
      if (last && !sameLook(worn.get(last.p.key), worn.get(p.key))) lines.push({ id: uid(), points: [0, heightOf(face) / scale].map((y) => ({ x: (last.at[1] + at[0]) / 2, y })) });
    }
    cuts.push(...tieLines(face, lines, scale));
  }
  const taken = new Set<Finish['id']>();
  d.finishes = divideFaces(now, cuts, scale).flatMap((x) => x.patches).flatMap((patch) => {
    let finish = worn.get(patch.key);
    let most = 0;
    if (!finish) for (const p of before) {
      const at = on(patch.face, p.face);
      const xs = patch.shape.outline.map((q) => q.x);
      const shared = at ? Math.min(at[1], Math.max(...xs)) - Math.max(at[0], Math.min(...xs)) : 0;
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
