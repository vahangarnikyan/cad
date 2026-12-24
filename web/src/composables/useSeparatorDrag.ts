import { computed, type Ref } from 'vue';
import { dist } from '../lib/geometry';
import { carryDimensions } from '../lib/dimensions';
import { dragPoint, snapSeparator } from '../lib/walls/separators';
import { SEPARATORS, useEditor, type SeparatorKind } from '../stores/editor';
import type { Dimension, Pt, Separator, Wall } from '../types';

/**
 * Dragging the points of the selected separator. They snap to walls, to other separators and square to their neighbours.
 * reach: snap distance in plan units. more: what else to snap to, as walls.
 */
export function useSeparatorDrag(o: { kind: SeparatorKind; reach: Ref<number>; more: () => Wall[] }) {
  const ed = useEditor();
  const list = SEPARATORS[o.kind];
  let session: { id: string; idx: number; from: { clientX: number; clientY: number }; before: Separator[]; dimensions?: Dimension[] | false; started: boolean } | null = null;

  const selected = computed(() => (ed.selection?.type === o.kind ? ed.design?.[list]?.find((s) => s.id === ed.selection!.id) : undefined));
  /** A closed one has its first point once. */
  const handles = computed(() => {
    const points = selected.value?.points ?? [];
    return points.length > 3 && dist(points[0], points[points.length - 1]) < 0.5 ? points.slice(0, -1) : points;
  });

  function start(idx: number, e: PointerEvent) {
    if (!selected.value) return false;
    session = { id: selected.value.id, idx, from: { clientX: e.clientX, clientY: e.clientY }, before: JSON.parse(JSON.stringify(ed.design![list])), dimensions: o.kind === 'separator' && ed.design!.dimensions && JSON.parse(JSON.stringify(ed.design!.dimensions)), started: false };
    return true;
  }

  function snap({ id, idx, before }: NonNullable<typeof session>, p: Pt, e: PointerEvent): Pt {
    if (e.altKey) return p;
    const { points } = before.find((s) => s.id === id)!;
    const neighbours = e.shiftKey ? [] : [points[idx - 1], points[idx + 1]].filter((q) => !!q);
    return snapSeparator(p, ed.design!.walls, before.filter((s) => s.id !== id), neighbours, o.reach.value, [], o.more()).pt;
  }

  function move(p: Pt, e: PointerEvent) {
    const s = session;
    if (!s || !ed.design) return;
    if (!s.started) {
      if (Math.hypot(e.clientX - s.from.clientX, e.clientY - s.from.clientY) < 4) return;
      s.started = true;
      ed.beginGesture();
    }
    // From where the drag began, so that nothing is lost on the way.
    ed.design[list] = dragPoint(s.before, s.id, s.idx, snap(s, p, e));
    if (s.dimensions) ed.design.dimensions = carryDimensions(s.dimensions, { ...ed.design, separators: s.before }, ed.design);
  }
  function end() {
    if (session?.started) ed.finishSeparatorDrag(o.kind);
    session = null;
  }

  return { handles, start, move, end };
}
