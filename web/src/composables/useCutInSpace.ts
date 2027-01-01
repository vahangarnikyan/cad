import { computed, shallowRef } from 'vue';
import { areaAt } from '../lib/areas';
import { dist } from '../lib/geometry';
import { columnsAsWalls } from '../lib/structure';
import { heightOf } from '../lib/space/faces';
import { SMALLEST, type DividedFace, type FacePatch } from '../lib/walls/patches';
import { snapSeparator } from '../lib/walls/separators';
import { effectiveScale } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import type { Floor, Pt, Pt3, WallCut } from '../types';
import type { Sight } from './useOpeningInSpace';

/** What is being cut: one side of a wall, the floors of a storey, or its ceilings at one level, in meters above its floor. */
export type CutSurface = { floor: string } & ({ type: 'face'; key: string } | { type: 'ground' } | { type: 'cover'; level: number });
/** Where the next click cuts. Along a face and up, in meters; or from here to there on the plan. */
export type CutDraft = { dir: WallCut['dir']; at: number; patch: FacePatch } | { dir?: undefined; from: Pt | null; to: Pt; landed: boolean };

/** How close to something the pointer snaps to it, in pixels. */
const NEAR = 10;

/**
 * Cutting walls, floors and ceilings in 3D, for their finishes. A wall is cut level or upright with one click; on floors
 * and ceilings each click adds a point, as separators are drawn. at: where the origin of a floor is. pixel: the size of
 * one, in meters, this far along a line of sight.
 */
export function useCutInSpace(o: { at: (floor: string) => Pt3; pixel: (away: number) => number }) {
  const ed = useEditor();
  const on = shallowRef<CutSurface | null>(null);
  const dir = shallowRef<WallCut['dir']>('along');
  const draft = shallowRef<CutDraft | null>(null);
  const start = shallowRef<Pt | null>(null);
  const active = computed(() => ed.tool === 'cut' && !ed.readOnly);
  const floorOf = (id: string) => ed.project?.floors.find((f) => f.id === id);
  /** The face that is cut, as it is divided now. */
  const face = computed((): DividedFace | null => {
    const s = on.value;
    const f = s && floorOf(s.floor);
    return (s?.type === 'face' && f && ed.dividedOf(f).divided.find((x) => x.face.key === s.key)) || null;
  });

  /** Where the pointer is on the surface, or beside it. On a face: meters along it and up; else a point of the plan. away: in meters. */
  function spotOn({ eye, way }: Sight): { x: number; y: number; away: number } | null {
    const s = on.value;
    const f = s && floorOf(s.floor);
    if (!s || !f) return null;
    const o0 = o.at(s.floor);
    const from = { x: eye.x - o0.x, y: eye.y - o0.y, z: eye.z - o0.z };
    const scale = effectiveScale(f);
    if (s.type !== 'face') {
      const t = Math.abs(way.z) < 1e-9 ? -1 : ((s.type === 'cover' ? s.level : 0) - from.z) / way.z;
      return t > 0 ? { x: (from.x + way.x * t) / scale, y: (from.y + way.y * t) / scale, away: t } : null;
    }
    if (!face.value) return null;
    const { a, b, normal } = face.value.face;
    const towards = way.x * normal.x + way.y * normal.y;
    const t = towards > -1e-9 ? -1 : ((a.x * scale - from.x) * normal.x + (a.y * scale - from.y) * normal.y) / towards;
    if (t <= 0) return null;
    const length = dist(a, b);
    return { x: ((from.x + way.x * t - a.x * scale) * (b.x - a.x) + (from.y + way.y * t - a.y * scale) * (b.y - a.y)) / length, y: from.z + way.z * t, away: t };
  }
  /** Whether the pointer is on the face that is cut, doors and windows included. */
  function isOnFace(s: Sight): boolean {
    const p = face.value && spotOn(s);
    return !!p && p.x >= 0 && p.x <= dist(face.value!.face.a, face.value!.face.b) * effectiveScale(floorOf(on.value!.floor)!) && p.y >= 0 && p.y <= heightOf(face.value!.face);
  }

  /** Edges of doors and windows, other cuts, and the middle of the piece. */
  function snapAt(v: number, way: WallCut['dir'], within: FacePatch['rect'], reach: number, skip?: string): number {
    const { face: f, lines } = face.value!;
    const scale = effectiveScale(floorOf(on.value!.floor)!);
    const flat = way === 'along';
    const places = [
      ...f.openings.flatMap((x) => (flat ? [x.bottom, x.top] : [x.from * scale, x.to * scale])),
      ...lines.filter((l) => l.cut.dir === way && l.cut.id !== skip).map((l) => l.at),
      ...(flat ? f.tops.map((t) => t.top) : f.tops.slice(1).map((t) => t.from * scale)),
      flat ? (within.bottom + within.top) / 2 : (within.from + within.to) / 2,
    ];
    const near = places.filter((p) => Math.abs(p - v) < reach).sort((p, q) => Math.abs(p - v) - Math.abs(q - v))[0];
    return near ?? Math.round(v * 100) / 100;
  }
  function snapPoint(f: Floor, p: Pt, from: Pt | null, reach: number): { pt: Pt; landed: boolean } {
    const d = f.design;
    const lines = on.value!.type === 'cover' ? [...(d.ceilingCuts ?? []), ...(d.ceilingSeparators ?? [])] : [...(d.floorCuts ?? []), ...(d.separators ?? [])];
    return snapSeparator(p, d.walls, lines, from ? [from] : [], reach, [], columnsAsWalls(d.columns));
  }
  /** free: without snapping. */
  function draftAt(s: Sight, free: boolean): CutDraft | null {
    const p = spotOn(s);
    const f = on.value && floorOf(on.value.floor);
    if (!p || !f) return null;
    const scale = effectiveScale(f);
    const reach = free ? 0 : NEAR * o.pixel(p.away);
    if (on.value!.type !== 'face') {
      const { pt, landed } = snapPoint(f, { x: p.x, y: p.y }, start.value, reach / scale);
      return { from: start.value, to: pt, landed };
    }
    const patch = face.value!.patches.find(({ rect: r }) => p.x >= r.from && p.x <= r.to && p.y >= r.bottom && p.y <= r.top);
    if (!patch) return null;
    const [v, lo, hi] = dir.value === 'along' ? [p.y, patch.rect.bottom, patch.rect.top] : [p.x, patch.rect.from, patch.rect.to];
    const at = free ? v : snapAt(v, dir.value, patch.rect, reach);
    return at >= lo + SMALLEST && at <= hi - SMALLEST ? { dir: dir.value, at, patch } : null;
  }

  /** Whether a cut of a floor or a ceiling would start on a wall or another line here. */
  function startsHere(s: Sight): boolean {
    const now = on.value && on.value.type !== 'face' && draftAt(s, false);
    return !!now && !now.dir && now.landed;
  }
  const point = (s: Sight | null, free = false) => void (draft.value = s && draftAt(s, free));
  function click(s: Sight, free: boolean) {
    const now = draftAt(s, free);
    const f = on.value && floorOf(on.value.floor);
    draft.value = null;
    if (!now || !f) return;
    ed.toFloorInSpace(f.id);
    if (now.dir) return ed.addWallCut(now.patch, now.dir, now.at);
    if (!now.from) start.value = now.to;
    else if (dist(now.from, now.to) * effectiveScale(f) > 0.01) {
      ed.addSeparatorPiece(now.from, now.to, on.value!.type === 'cover' ? 'ceilingCut' : 'floorCut');
      start.value = now.landed ? null : now.to;
    }
  }
  /** Stops drawing. False when there was nothing to stop. */
  function stop(): boolean {
    const was = !!start.value;
    start.value = draft.value = null;
    return was;
  }
  function choose(s: CutSurface | null) {
    stop();
    on.value = s;
  }
  const turn = () => {
    dir.value = dir.value === 'along' ? 'up' : 'along';
    draft.value = null;
  };

  // ---- moving a cut of a wall
  let held: { put: (at: number) => void; grip: number; from: number; line: { dir: WallCut['dir']; id: string; within: FacePatch['rect'] }; started: boolean } | null = null;
  /** The selected one is taken hold of. */
  function hold(s: Sight): boolean {
    const cut = ed.selectedCut;
    const p = face.value && spotOn(s);
    const put = cut?.type === 'wallCut' && p ? ed.dragWallCut() : null;
    if (!put || cut?.type !== 'wallCut' || !p) return false;
    const { line } = cut;
    held = { put, from: line.at, grip: (line.cut.dir === 'along' ? p.y : p.x) - line.at, line: { dir: line.cut.dir, id: line.cut.id, within: line.within }, started: false };
    return true;
  }
  function move(s: Sight, free: boolean) {
    const p = held && spotOn(s);
    if (!held || !p) return;
    if (!held.started) {
      held.started = true;
      ed.beginGesture();
    }
    const v = (held.line.dir === 'along' ? p.y : p.x) - held.grip;
    held.put(free ? v : snapAt(v, held.line.dir, held.line.within, NEAR * o.pixel(p.away), held.line.id));
  }
  function letGo(keep: boolean) {
    const now = held;
    held = null;
    if (!now?.started) return;
    if (!keep) now.put(now.from);
    ed.endGesture();
  }

  /** The level of a ceiling that is pointed at: that is where its cuts are drawn. */
  const levelOf = (floor: string, key: string) => {
    const f = floorOf(floor);
    return (f && ed.coversOf(f).find((c) => c.key === key)?.level) ?? 0;
  };
  /** The floor or ceiling around a point, to turn to. */
  const around = (floor: string, type: 'ground' | 'cover', p: Pt) => {
    const f = floorOf(floor)!;
    return type === 'ground' ? areaAt(ed.floorPatchesOf(f), p)?.whole : areaAt(ed.coversOf(f), p);
  };

  return { active, on, dir, draft, start, face, spotOn, isOnFace, startsHere, point, click, stop, choose, turn, hold, move, letGo, levelOf, around };
}
