import { computed, shallowRef } from 'vue';
import { freshLook, sizeFrom } from '../lib/openingTypes';
import { hitWall, movedOpening, newOpeningAt, onWall, openingSpots, resizedOpening, type Edge, type OnWall, type OpeningPatch, type OpeningSpot } from '../lib/space/openings';
import { OPENING_DEFAULTS, openingHeight, openingSill } from '../lib/walls/openings';
import { effectiveScale } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import type { Floor, Opening, Pt3, WallSeg } from '../types';

/** A line of sight in the building, in meters with z up. */
export interface Sight {
  eye: Pt3;
  way: Pt3;
}
/** Where a door or window would go. */
export interface Draft {
  floor: string;
  spot: OpeningSpot;
}

/**
 * Placing, moving and resizing doors and windows in 3D. Until the pointer is released only a draft of it changes: the walls,
 * with all that is on them, are made again once. at: where the origin of a floor is. hidden: walls that are not shown.
 */
export function useOpeningInSpace(o: { floors: () => Floor[]; at: (floor: string) => Pt3; hidden: (floor: string, seg: WallSeg) => boolean }) {
  const ed = useEditor();
  const draft = shallowRef<Draft | null>(null);
  let session: { opening: Opening; edge: Edge | null; grip: { along: number; up: number }; patch: OpeningPatch | null } | null = null;

  const seenFrom = (floor: string, { eye, way }: Sight): Sight => {
    const at = o.at(floor);
    return { eye: { x: eye.x - at.x, y: eye.y - at.y, z: eye.z - at.z }, way };
  };
  const spotIn = (floor: Floor, opening: Opening) => openingSpots(floor, [opening])[0] as OpeningSpot | undefined;
  /** The selected one, as it is now. */
  const selected = computed<Draft | null>(() => {
    const [floor, sel] = [ed.floor, ed.selection];
    const opening = sel?.type === 'opening' ? floor?.design.openings.find((x) => x.id === sel.id) : undefined;
    const spot = floor && opening && o.floors().some((f) => f.id === floor.id) && spotIn(floor, opening);
    return spot ? { floor: floor.id, spot } : null;
  });

  function start(s: Sight, edge: Edge | null = null): boolean {
    const now = selected.value;
    if (!now || ed.readOnly) return false;
    const { spot } = now;
    const { eye, way } = seenFrom(now.floor, s);
    const on = onWall(spot.seg, effectiveScale(ed.floor!), eye, way, (spot.sill + spot.top) / 2);
    if (!on) return false;
    session = { opening: spot.opening, edge, grip: { along: on.along - (spot.from + spot.to) / 2, up: (on.up ?? 0) - openingSill(spot.opening) }, patch: null };
    return true;
  }
  function move(s: Sight, free: boolean) {
    const [now, floor] = [session, ed.floor];
    if (!now || !floor || !selected.value) return;
    const { opening, edge, grip } = now;
    const { spot } = selected.value;
    const { eye, way } = seenFrom(floor.id, s);
    const scale = effectiveScale(floor);
    const own = onWall(draft.value?.spot.seg ?? spot.seg, scale, eye, way, (spot.sill + spot.top) / 2);
    let patch: OpeningPatch | null = null;
    if (edge) patch = own && resizedOpening(floor, opening, edge, own, free);
    else {
      // It goes to another wall only when the pointer has left its own.
      const length = (draft.value?.spot ?? spot).length;
      const over = own && own.along >= 0 && own.along <= length && (own.up === null || (own.up > -0.3 && own.up < floor.ceiling_height + 0.3));
      const other = over ? null : hitWall(floor, eye, way, (seg) => o.hidden(floor.id, seg));
      if (other) {
        patch = movedOpening(floor, opening, other, { along: 0, up: grip.up }, free);
        if (patch) grip.along = 0;
      }
      patch ??= own && movedOpening(floor, opening, own, grip, free);
    }
    if (!patch) return;
    const next = spotIn(floor, { ...opening, ...patch });
    if (!next) return;
    now.patch = patch;
    draft.value = { floor: floor.id, spot: next };
  }
  function cancel() {
    session = null;
    draft.value = null;
  }
  function end() {
    const now = session;
    cancel();
    if (!now?.patch) return;
    const { opening } = now;
    const as = { ...opening, height: openingHeight(opening), sill: openingSill(opening) };
    const changes = (Object.entries(now.patch) as [keyof OpeningPatch, string | number][]).filter(([key, value]) => (typeof value === 'number' ? Math.abs(value - Number(as[key])) > 1e-6 : value !== as[key]));
    if (changes.length) ed.updateOpening(opening.id, Object.fromEntries(changes));
  }

  // ---- new ones
  const tool = computed(() => (!ed.readOnly && (ed.tool === 'door' || ed.tool === 'window' || ed.tool === 'roller') ? ed.tool : null));
  /** The wall that is pointed at, on whichever floor. */
  function wallAt(s: Sight): { floor: Floor; on: OnWall; t: number } | null {
    let best: { floor: Floor; on: OnWall; t: number } | null = null;
    for (const floor of o.floors()) {
      const { eye, way } = seenFrom(floor.id, s);
      const on = hitWall(floor, eye, way, (seg) => o.hidden(floor.id, seg));
      if (on && (!best || on.t < best.t)) best = { floor, on, t: on.t };
    }
    return best;
  }
  function newAt(s: Sight, reach: number) {
    const type = tool.value;
    const at = type && wallAt(s);
    if (!type || !at || at.t > reach) return null;
    const scale = effectiveScale(at.floor);
    const look = type === 'roller' ? null : ed.nextType(type) ?? { ...freshLook(type), id: '', name: '' };
    const { width, height } = look ?? OPENING_DEFAULTS.roller;
    const opening = newOpeningAt(at.floor, type, at.on, width, height);
    return { floor: at.floor, opening, spot: opening && spotIn(at.floor, { id: '', ...opening, ...(look && type !== 'roller' && sizeFrom(type, look, scale)) }) };
  }
  /** reach: how far one can see. */
  function point(s: Sight | null, reach = Infinity) {
    const at = s && newAt(s, reach);
    draft.value = at?.spot ? { floor: at.floor.id, spot: at.spot } : null;
  }
  function place(s: Sight, reach: number) {
    const at = newAt(s, reach);
    draft.value = null;
    if (at?.opening) ed.placeInSpace(at.floor.id, at.opening);
    else ed.flash(at ? 'There is not enough free wall here.' : 'Click on a wall.', 'error');
  }

  return { draft, selected, tool, start, move, end, cancel, point, place };
}
