import { computed, type Ref } from 'vue';
import { dist } from '../lib/geometry';
import { carryDimensions } from '../lib/dimensions';
import type { Face } from '../lib/walls/faces';
import { snapOnFace } from '../lib/walls/patches';
import { dragPoint, snapSeparator, tidySeparators } from '../lib/walls/separators';
import { effectiveScale } from '../lib/wiring';
import { SEPARATORS, useEditor, type LineKind } from '../stores/editor';
import type { Dimension, Pt, Separator, Wall } from '../types';

/**
 * Dragging the points of the selected separator. They snap to walls, to other separators and square to their neighbours.
 * reach: snap distance in plan units. more: what else to snap to, as walls. Those of a wall are in the plane of its face.
 */
export function useSeparatorDrag(o: { kind: LineKind | 'wallCut'; reach: Ref<number>; more: () => Wall[] }) {
  const ed = useEditor();
  const list = o.kind === 'wallCut' ? null : SEPARATORS[o.kind];
  /** All lines of this kind that the selected one may touch. */
  const lines = () => (list ? ed.design?.[list] : ed.selectedCut?.type === 'wallCut' ? ed.selectedCut.on.lines : undefined) ?? [];
  let session: { id: string; idx: number; from: { clientX: number; clientY: number }; before: Separator[]; face?: Face; put: (to: Separator[]) => void; dimensions?: Dimension[] | false; started: boolean } | null = null;

  let last: Separator[] = [];

  const selected = computed(() => (ed.selection?.type === o.kind ? lines().find((s) => s.id === ed.selection!.id) : undefined));
  /** A closed one has its first point once. */
  const handles = computed(() => {
    const points = selected.value?.points ?? [];
    return points.length > 3 && dist(points[0], points[points.length - 1]) < 0.5 ? points.slice(0, -1) : points;
  });

  function start(idx: number, e: PointerEvent) {
    const on = ed.selectedCut?.type === 'wallCut' ? ed.selectedCut.on.face : undefined;
    const put = list ? (to: Separator[]) => void (ed.design![list] = to) : ed.dragWallCuts();
    if (!selected.value || !put) return false;
    session = { id: selected.value.id, idx, from: { clientX: e.clientX, clientY: e.clientY }, before: JSON.parse(JSON.stringify(lines())), face: list ? undefined : on, put, dimensions: o.kind === 'separator' && ed.design!.dimensions && JSON.parse(JSON.stringify(ed.design!.dimensions)), started: false };
    return true;
  }

  function snap({ id, idx, before, face }: NonNullable<typeof session>, p: Pt, e: PointerEvent): Pt {
    const { points } = before.find((s) => s.id === id)!;
    const others = before.filter((s) => s.id !== id);
    // In 3D, Shift places freely: here as well as while drawing.
    if (face) return snapOnFace(face, others, p, [points[idx - 1], points[idx + 1]].filter((q) => !!q), e.shiftKey || e.altKey ? 0 : o.reach.value, effectiveScale(ed.floor!)).pt;
    if (e.altKey) return p;
    const neighbours = e.shiftKey ? [] : [points[idx - 1], points[idx + 1]].filter((q) => !!q);
    return snapSeparator(p, ed.design!.walls, others, neighbours, o.reach.value, [], o.more()).pt;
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
    last = dragPoint(s.before, s.id, s.idx, snap(s, p, e));
    s.put(last);
    if (s.dimensions) ed.design.dimensions = carryDimensions(s.dimensions, { ...ed.design, separators: s.before }, ed.design);
  }
  function end() {
    if (session?.started) {
      if (o.kind !== 'wallCut') ed.finishSeparatorDrag(o.kind);
      else session.put(tidySeparators(last));
    }
    session = null;
  }

  return { handles, start, move, end };
}
