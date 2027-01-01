import { computed, shallowRef, type Ref } from 'vue';
import { isCategory } from '../lib/furniture';
import { AGAINST, gripsOf, hasBack, middleOf, pullFront, pullSide, snapFurniture, turnGrip, type Side, type Spot } from '../lib/furniture/place';
import { mountAt } from '../lib/walls/mounts';
import { wallSegments } from '../lib/walls/model';
import { effectiveScale } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import type { Look } from '../lib/furniture';
import type { Furniture, FurnitureValues, Pt } from '../types';

/** How far the handle for turning is from the front, in pixels. */
const TURN_AT = 26;

/** Placing, moving, turning and resizing furniture on the plan. near: how close a wall has to be, in plan units; upp: plan units per pixel; loose: whether all of it goes freely for now. */
export function useFurnitureDrag({ hover, near: close, upp, loose }: { hover: Ref<Pt | null>; near: Ref<number>; upp: Ref<number>; loose: Ref<boolean> }) {
  const ed = useEditor();
  const scale = computed(() => effectiveScale(ed.floor!));
  const reachOf = (look: Look, free?: boolean) => (!look.model.mounted && (free || loose.value) ? 0 : close.value);
  /** What the tool would place at p. */
  function placedAt(p: Pt) {
    if (!isCategory(ed.tool)) return null;
    const { look } = ed.furnitureChoice(ed.tool);
    return { look, at: snapFurniture(p, 90, look, ed.design!.walls, reachOf(look, ed.toolOpts.free), scale.value, look.model.mounted ? 0 : ed.toolOpts.quarter) };
  }
  const ghost = computed(() => (hover.value ? placedAt(hover.value) : null));

  let moving: { id: string; grip: Pt; from: Pick<PointerEvent, 'clientX' | 'clientY'>; turns: boolean; started: boolean } | null = null;
  let turning: { was: Furniture; started: boolean } | null = null;
  let pulling: { was: Furniture; side: Side; grip: Pt } | null = null;
  /** While a side is dragged, only this changes: its type may be that of others. */
  const draft = shallowRef<{ id: string; values: FurnitureValues; at: Spot } | null>(null);
  const shown = computed(() =>
    (ed.design?.furniture ?? []).map((item) => {
      const look = ed.lookOfFurniture(item);
      return draft.value?.id === item.id ? { item, at: draft.value.at, look: { ...look, values: draft.value.values } } : { item, at: item as Spot, look };
    }),
  );
  const own = computed(() => (ed.mode === 'furniture' && ed.view.furniture && !ed.readOnly && shown.value.find((x) => x.item.id === ed.selectedFurniture?.id)) || null);
  const grips = computed(() => (own.value ? gripsOf(own.value.at, own.value.look, scale.value) : []));
  /** What hangs on a wall faces away from that. */
  const turner = computed(() => (own.value && !own.value.look.model.mounted ? turnGrip(own.value.at, own.value.look, scale.value, TURN_AT * upp.value) : null));
  function startTurn() {
    if (!ed.selectedFurniture || !turner.value) return false;
    turning = { was: { ...ed.selectedFurniture }, started: false };
    return true;
  }

  function start(p: Pt, e: PointerEvent) {
    const item = ed.selectedFurniture;
    if (!item) return false;
    const look = ed.lookOfFurniture(item);
    const middle = middleOf(item, look, scale.value);
    // From one wall to the next it keeps its back to them; what was turned otherwise stays so.
    const turns = !!look.model.mounted || (hasBack(look) && !!mountAt(item, wallSegments(ed.design!.walls), AGAINST / scale.value));
    moving = { id: item.id, grip: { x: middle.x - p.x, y: middle.y - p.y }, from: { clientX: e.clientX, clientY: e.clientY }, turns, started: false };
    return true;
  }
  function startSide(side: Side, p: Pt) {
    const was = ed.selectedFurniture;
    const at = grips.value.find((g) => g.side === side)?.at;
    if (!was || !at) return false;
    pulling = { was: { ...was }, side, grip: { x: at.x - p.x, y: at.y - p.y } };
    return true;
  }
  function move(p: Pt, e: PointerEvent) {
    if (pulling) {
      const { was, side, grip } = pulling;
      draft.value = { id: was.id, ...pullSide(was, ed.lookOfFurniture(was), side, { x: p.x + grip.x, y: p.y + grip.y }, scale.value) };
      return;
    }
    if (turning) {
      const { was } = turning;
      if (!turning.started) ed.beginGesture();
      turning.started = true;
      const at = pullFront(was, ed.lookOfFurniture(was), p, scale.value, loose.value);
      ed.design!.furniture = ed.design!.furniture?.map((x) => (x.id === was.id ? { ...x, ...at } : x));
      return;
    }
    if (!moving) return;
    const { id, grip, from, turns } = moving;
    if (!moving.started) {
      if (Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) < 4) return;
      moving.started = true;
      ed.beginGesture();
    }
    const d = ed.design!;
    d.furniture = d.furniture?.map((x) => {
      if (x.id !== id) return x;
      const look = ed.lookOfFurniture(x);
      const to = { x: p.x + grip.x, y: p.y + grip.y };
      // Away from all walls it stays as it was turned last.
      const reach = reachOf(look, x.free);
      const near = turns && reach > 0 && wallSegments(d.walls).length > 0 && snapFurniture(to, x.rot, look, d.walls, reach, scale.value, 0);
      const backed = near && mountAt(near, wallSegments(d.walls), AGAINST / scale.value);
      return { ...x, ...(backed ? near : snapFurniture(to, x.rot, look, d.walls, reach, scale.value)) };
    });
  }
  /** The end of a move is the end of its gesture, which the plan takes care of. */
  function end() {
    const now = draft.value;
    draft.value = null;
    if (pulling && now && JSON.stringify(now.values) !== JSON.stringify(ed.lookOfFurniture(pulling.was).values)) ed.resizeFurniture(now.id, now.values, now.at);
    moving = pulling = turning = null;
  }
  return { ghost, shown, grips, turner, placedAt, start, startSide, startTurn, move, end };
}
