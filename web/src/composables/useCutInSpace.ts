import { computed, shallowRef } from 'vue';
import { areaAt } from '../lib/areas';
import { dist } from '../lib/geometry';
import { columnsAsWalls } from '../lib/structure';
import { heightOf } from '../lib/space/faces';
import { snapOnFace, type DividedFace } from '../lib/walls/patches';
import { snapSeparator } from '../lib/walls/separators';
import { effectiveScale } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import type { Floor, Pt, Pt3 } from '../types';
import type { Sight } from './useOpeningInSpace';

/** What is being cut: one side of a wall, the floors of a storey, or its ceilings at one level, in meters above its floor. */
export type CutSurface = { floor: string } & ({ type: 'face'; key: string } | { type: 'ground' } | { type: 'cover'; level: number });
/** Where the next click goes: on the plan, or in the plane of the face, in plan units. landed: on an edge or another cut. */
export interface CutDraft {
  from: Pt | null;
  to: Pt;
  landed: boolean;
}

/** How close to something the pointer snaps to it, in pixels. */
const NEAR = 10;

/**
 * Cutting walls, floors and ceilings in 3D, for their finishes: each click adds a point, as separators are drawn. at: where the origin of a floor is. pixel: the size of
 * one, in meters, this far along a line of sight.
 */
export function useCutInSpace(o: { at: (floor: string) => Pt3; pixel: (away: number) => number }) {
  const ed = useEditor();
  const on = shallowRef<CutSurface | null>(null);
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

  /** Where the pointer is on the surface, or beside it: in the plane of the face, or on the plan. away: in meters. */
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
    const length = dist(a, b) * scale;
    return { x: ((from.x + way.x * t - a.x * scale) * (b.x - a.x) + (from.y + way.y * t - a.y * scale) * (b.y - a.y)) / length, y: (from.z + way.z * t) / scale, away: t };
  }
  /** Whether the pointer is on the face that is cut, doors and windows included. */
  function isOnFace(s: Sight): boolean {
    const p = face.value && spotOn(s);
    if (!p) return false;
    const { face: f } = face.value!;
    return p.x >= 0 && p.x <= dist(f.a, f.b) && p.y >= 0 && p.y <= heightOf(f) / effectiveScale(floorOf(on.value!.floor)!);
  }

  function snapPoint(f: Floor, p: Pt, from: Pt | null, reach: number): { pt: Pt; landed: boolean } {
    const d = f.design;
    if (face.value) return snapOnFace(face.value.face, face.value.lines, p, from ? [from] : [], reach, effectiveScale(f));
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
    const { pt, landed } = snapPoint(f, { x: p.x, y: p.y }, start.value, reach / scale);
    return { from: start.value, to: pt, landed };
  }

  /** Whether a cut would start on an edge or another line here. */
  function startsHere(s: Sight): boolean {
    const p = on.value && spotOn(s);
    const now = p && draftAt(s, false);
    // Far beside a face, its edge is the nearest place on it, but not what one aims at.
    return !!now && now.landed && dist(now.to, p) * effectiveScale(floorOf(on.value!.floor)!) <= NEAR * o.pixel(p.away);
  }
  const point = (s: Sight | null, free = false) => void (draft.value = s && draftAt(s, free));
  function click(s: Sight, free: boolean) {
    const now = draftAt(s, free);
    const f = on.value && floorOf(on.value.floor);
    draft.value = null;
    if (!now || !f) return;
    ed.toFloorInSpace(f.id);
    if (!now.from) start.value = now.to;
    else if (dist(now.from, now.to) * effectiveScale(f) > 0.01) {
      if (on.value!.type === 'face') ed.addWallCut(on.value!.key, now.from, now.to);
      else ed.addSeparatorPiece(now.from, now.to, on.value!.type === 'cover' ? 'ceilingCut' : 'floorCut');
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

  return { active, on, draft, start, face, spotOn, isOnFace, startsHere, point, click, stop, choose, levelOf, around };
}
