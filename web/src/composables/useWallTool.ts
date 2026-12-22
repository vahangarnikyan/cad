import { computed, ref, type Ref } from 'vue';
import { dist } from '../lib/geometry';
import { alignSquare, snapToBody, squareOnSegment } from '../lib/walls/snapping';
import { useEditor } from '../stores/editor';
import type { Pt } from '../types';

/**
 * The Wall tool: each click adds a point, so a run of clicks draws one polyline.
 * upp: plan units per screen pixel. reach: snap distance in plan units.
 */
export function useWallTool(o: { hover: Ref<Pt | null>; shiftDown: Ref<boolean>; upp: Ref<number>; reach: Ref<number>; thickness: Ref<number> }) {
  const ed = useEditor();
  const start = ref<Pt | null>(null);

  /** landed: on an existing point or wall, which finishes the run. */
  function snap(p: Pt): { pt: Pt; landed: boolean } {
    const walls = ed.design?.walls ?? [];
    const reach = o.reach.value;
    if (reach <= 0) return { pt: p, landed: false };
    const point = walls
      .flatMap((w) => w.points)
      .filter((q) => dist(p, q) < reach)
      .sort((a, b) => dist(p, a) - dist(p, b))[0];
    if (point) return { pt: { ...point }, landed: true };
    const from = o.shiftDown.value ? null : start.value;
    const on = snapToBody(p, walls, reach);
    if (on) return { pt: (from && squareOnSegment(on.pt, on.seg.a, on.seg.b, from, reach)) ?? on.pt, landed: true };
    return { pt: from ? alignSquare(p, [from], reach) : p, landed: false };
  }

  const preview = computed(() => (ed.tool === 'wall' && start.value && o.hover.value ? snap(o.hover.value).pt : null));

  function click(p: Pt) {
    const { pt, landed } = snap(p);
    if (!start.value) start.value = pt;
    else if (dist(start.value, pt) > 2 * o.upp.value) {
      ed.addWallSegment(start.value, pt, o.thickness.value);
      start.value = landed ? null : pt;
    }
  }
  const cancel = () => void (start.value = null);

  return { start, preview, click, cancel };
}
