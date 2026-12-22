import { computed, ref, watch, type Ref } from 'vue';
import { directionAt, directions, offsetAt, type Direction } from '../lib/dimensions';
import { dist } from '../lib/geometry';
import { useEditor } from '../stores/editor';
import type { Dimension, Pt } from '../types';
import type { Snap } from './useWallTool';

/**
 * The Dimension tool: two clicks for the points, and a third for where the line with the number goes.
 * snapTo: where a click at p lands, seen from the other point. upp: plan units per screen pixel.
 * reach: snap distance and margin: see directionAt, both in plan units.
 */
export function useDimensionTool(o: { snapTo: (p: Pt, from: Pt | null) => Snap; hover: Ref<Pt | null>; shiftDown: Ref<boolean>; altDown: Ref<boolean>; upp: Ref<number>; reach: Ref<number>; margin: Ref<number> }) {
  const ed = useEditor();
  const a = ref<Pt | null>(null);
  const b = ref<Pt | null>(null);
  const line = ref<Pick<Dimension, 'dir' | 'off'> | null>(null);

  const snap = (p: Pt) => o.snapTo(p, o.shiftDown.value ? null : a.value);
  const aim = computed(() => (ed.tool === 'dimension' && !b.value && o.hover.value ? snap(o.hover.value) : null));
  /** The next point, before it is clicked. */
  const end = computed(() => (a.value && aim.value ? aim.value.pt : null));
  const target = computed(() => (aim.value?.landed ? aim.value.pt : null));
  const preview = computed(() => (a.value && b.value && line.value ? { a: a.value, b: b.value, ...line.value } : null));

  function place(p: Pt) {
    if (!a.value || !b.value) return;
    const now: Direction | undefined = line.value?.dir;
    const locked = o.shiftDown.value && now && directions(a.value, b.value).includes(now);
    const dir = locked ? now : directionAt(a.value, b.value, p, now, o.margin.value);
    line.value = { dir, off: offsetAt(a.value, b.value, p, dir, ed.design?.dimensions ?? [], o.altDown.value ? 0 : o.reach.value) };
  }
  watch([o.hover, o.shiftDown, o.altDown], () => o.hover.value && place(o.hover.value), { flush: 'sync' });

  function click(p: Pt) {
    if (!a.value) a.value = snap(p).pt;
    else if (!b.value) {
      const { pt } = snap(p);
      if (dist(a.value, pt) > 2 * o.upp.value) b.value = pt;
    } else if (dist(b.value, p) > 4 * o.upp.value) {
      // Closer than that, it is the second click of a double-click on the last point.
      place(p);
      ed.addDimension({ a: a.value, b: b.value, ...line.value! });
      cancel();
    }
  }
  const cancel = () => void (a.value = b.value = line.value = null);

  return { start: a, second: b, end, target, preview, click, cancel };
}
