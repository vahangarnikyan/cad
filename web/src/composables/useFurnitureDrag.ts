import { computed, shallowRef, type Ref } from 'vue';
import { isCategory } from '../lib/furniture';
import { AGAINST, gripsOf, hasBack, middleOf, pullSide, snapFurniture, type Side, type Spot } from '../lib/furniture/place';
import { mountAt } from '../lib/walls/mounts';
import { wallSegments } from '../lib/walls/model';
import { effectiveScale } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import type { Furniture, FurnitureValues, Pt } from '../types';

/** Placing, moving and resizing furniture on the plan. reach: how near a wall has to be, in plan units; 0 to place it freely. */
export function useFurnitureDrag({ hover, reach }: { hover: Ref<Pt | null>; reach: Ref<number> }) {
  const ed = useEditor();
  const scale = computed(() => effectiveScale(ed.floor!));
  /** What the tool would place at p. */
  function placedAt(p: Pt) {
    if (!isCategory(ed.tool)) return null;
    const { look } = ed.furnitureChoice(ed.tool);
    return { look, at: snapFurniture(p, 90, look, ed.design!.walls, reach.value, scale.value, ed.toolOpts.quarter) };
  }
  const ghost = computed(() => (hover.value ? placedAt(hover.value) : null));

  let moving: { id: string; grip: Pt; from: Pick<PointerEvent, 'clientX' | 'clientY'>; turns: boolean; started: boolean } | null = null;
  let pulling: { was: Furniture; side: Side; grip: Pt } | null = null;
  /** While a side is dragged, only this changes: its type may be that of others. */
  const draft = shallowRef<{ id: string; values: FurnitureValues; at: Spot } | null>(null);
  const shown = computed(() =>
    (ed.design?.furniture ?? []).map((item) => {
      const look = ed.lookOfFurniture(item);
      return draft.value?.id === item.id ? { item, at: draft.value.at, look: { ...look, values: draft.value.values } } : { item, at: item as Spot, look };
    }),
  );
  const grips = computed(() => {
    const own = ed.mode === 'furniture' && ed.view.furniture && !ed.readOnly && ed.selectedFurniture && shown.value.find((x) => x.item.id === ed.selectedFurniture!.id);
    return own ? gripsOf(own.at, own.look, scale.value) : [];
  });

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
      const near = turns && wallSegments(d.walls).length > 0 && snapFurniture(to, x.rot, look, d.walls, reach.value, scale.value, 0);
      const backed = near && mountAt(near, wallSegments(d.walls), AGAINST / scale.value);
      return { ...x, ...(backed ? near : snapFurniture(to, x.rot, look, d.walls, reach.value, scale.value)) };
    });
  }
  /** The end of a move is the end of its gesture, which the plan takes care of. */
  function end() {
    const now = draft.value;
    draft.value = null;
    if (pulling && now && JSON.stringify(now.values) !== JSON.stringify(ed.lookOfFurniture(pulling.was).values)) ed.resizeFurniture(now.id, now.values, now.at);
    moving = pulling = null;
  }
  return { ghost, shown, grips, placedAt, start, startSide, move, end };
}
