import { computed, type Ref } from 'vue';
import { useEditor } from '../stores/editor';
import type { Beam, Pt } from '../types';
import type { Snap } from './useWallTool';

/**
 * Dragging the selected beam as a whole, or one of its ends. Ends snap to walls, columns and other beams.
 * snapTo: where an end at p lands, with the other end at from. reach: snap distance in plan units.
 */
export function useBeamDrag(o: { snapTo: (p: Pt, from: Pt | null, reach: number, except?: string) => Snap; reach: Ref<number> }) {
  const ed = useEditor();
  let session: { before: Beam; end?: 'a' | 'b'; grip: Pt; from: { clientX: number; clientY: number }; started: boolean } | null = null;
  const selected = computed(() => (ed.selection?.type === 'beam' ? ed.design?.beams?.find((b) => b.id === ed.selection!.id) : undefined));

  function start(p: Pt, e: PointerEvent, end?: 'a' | 'b') {
    if (!selected.value) return false;
    session = { before: JSON.parse(JSON.stringify(selected.value)), end, grip: p, from: { clientX: e.clientX, clientY: e.clientY }, started: false };
    return true;
  }
  function moved({ before, end, grip }: NonNullable<typeof session>, p: Pt, e: PointerEvent): Beam {
    const reach = e.altKey ? 0 : o.reach.value;
    const at = (q: Pt): Pt => ({ x: q.x + p.x - grip.x, y: q.y + p.y - grip.y });
    if (end) return { ...before, [end]: o.snapTo(at(before[end]), e.shiftKey ? null : before[end === 'a' ? 'b' : 'a'], reach, before.id).pt };
    const [a, b] = [at(before.a), at(before.b)];
    // The end that lands somewhere takes the other one along.
    const hit = [a, b].map((q) => ({ q, ...o.snapTo(q, null, reach, before.id) })).find((s) => s.landed);
    const shift = hit ? { x: hit.pt.x - hit.q.x, y: hit.pt.y - hit.q.y } : { x: 0, y: 0 };
    return { ...before, a: { x: a.x + shift.x, y: a.y + shift.y }, b: { x: b.x + shift.x, y: b.y + shift.y } };
  }
  function move(p: Pt, e: PointerEvent) {
    const s = session;
    if (!s || !ed.design) return;
    if (!s.started) {
      if (Math.hypot(e.clientX - s.from.clientX, e.clientY - s.from.clientY) < 4) return;
      s.started = true;
      ed.beginGesture();
    }
    const next = moved(s, p, e);
    ed.design.beams = ed.design.beams?.map((b) => (b.id === next.id ? next : b));
  }
  function end() {
    session = null;
  }
  return { selected, start, move, end };
}
