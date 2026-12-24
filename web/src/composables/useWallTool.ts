import { computed, ref, type Ref } from 'vue';
import { dist } from '../lib/geometry';
import { alignSquare, snapToBody, squareOnSegment } from '../lib/walls/snapping';
import { useEditor } from '../stores/editor';
import type { Pt, Wall } from '../types';

/** landed: on an existing point or wall, which finishes the run. */
export interface Snap {
  pt: Pt;
  landed: boolean;
}

/** To the points and centerlines of walls, or of what is given as walls. */
export function snapToWalls(p: Pt, from: Pt | null, walls: Wall[], reach: number): Snap {
  if (reach <= 0) return { pt: p, landed: false };
  const point = walls
    .flatMap((w) => w.points)
    .filter((q) => dist(p, q) < reach)
    .sort((a, b) => dist(p, a) - dist(p, b))[0];
  if (point) return { pt: { ...point }, landed: true };
  const on = snapToBody(p, walls, reach);
  if (on) return { pt: (from && squareOnSegment(on.pt, on.seg.a, on.seg.b, from, reach)) ?? on.pt, landed: true };
  return { pt: from ? alignSquare(p, [from], reach) : p, landed: false };
}

/**
 * The Wall, the Beam and the Separator tool: each click adds a point, so a run of clicks draws one polyline.
 * snapTo: where a click at p lands, after a point at from. add: takes each new piece.
 * upp: plan units per screen pixel. reach: snap distance in plan units.
 */
export function useWallTool(o: { tool: 'wall' | 'separator' | 'beam' | 'ceilingSeparator'; snapTo: (p: Pt, from: Pt | null, reach: number) => Snap; add: (a: Pt, b: Pt) => void; hover: Ref<Pt | null>; shiftDown: Ref<boolean>; upp: Ref<number>; reach: Ref<number> }) {
  const ed = useEditor();
  const start = ref<Pt | null>(null);

  const snap = (p: Pt) => o.snapTo(p, o.shiftDown.value ? null : start.value, o.reach.value);
  const aim = computed(() => (ed.tool === o.tool && o.hover.value ? snap(o.hover.value) : null));
  const preview = computed(() => (start.value && aim.value ? aim.value.pt : null));

  function click(p: Pt) {
    const { pt, landed } = snap(p);
    if (!start.value) start.value = pt;
    else if (dist(start.value, pt) > 2 * o.upp.value) {
      o.add(start.value, pt);
      start.value = landed ? null : pt;
    }
  }
  const cancel = () => void (start.value = null);

  /** Where the next click joins a wall. */
  const target = computed(() => (aim.value?.landed ? aim.value.pt : null));

  return { start, preview, target, click, cancel };
}
