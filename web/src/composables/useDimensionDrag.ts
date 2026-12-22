import { computed, ref, type Ref } from 'vue';
import { directionAt, directions, layoutDimension, moveDimensionPoint, offsetAt, type Direction } from '../lib/dimensions';
import { dist } from '../lib/geometry';
import { useEditor } from '../stores/editor';
import type { Dimension, Pt } from '../types';
import type { Snap } from './useWallTool';

interface Session {
  before: Dimension;
  /** The point being dragged, or null for the line with the number. */
  end: 'a' | 'b' | null;
  from: { clientX: number; clientY: number };
  started: boolean;
  /** From the line to where it was grabbed. */
  grip: Pt;
  dir: Direction;
  /** The direction that belongs to where it was grabbed, until the pointer asks for another one. */
  resting: Direction | null;
}

/**
 * Dragging the number or the line of a dimension, and the two points of the selected one.
 * snapTo, reach, margin: as for the Dimension tool.
 */
export function useDimensionDrag(o: { snapTo: (p: Pt, from: Pt | null) => Snap; upp: Ref<number>; reach: Ref<number>; margin: Ref<number> }) {
  const ed = useEditor();
  let session: Session | null = null;
  /** Where the dragged point is snapped to. */
  const target = ref<Pt | null>(null);

  const find = (id: string) => ed.design?.dimensions?.find((d) => d.id === id);
  const selected = computed(() => (ed.selection?.type === 'dimension' ? find(ed.selection.id) : undefined));

  function start(id: string, p: Pt, e: PointerEvent, end: Session['end'] = null) {
    const d = find(id);
    if (!d) return false;
    const before: Dimension = JSON.parse(JSON.stringify(d));
    const { dir, mid } = layoutDimension(before);
    session = { before, end, from: { clientX: e.clientX, clientY: e.clientY }, started: false, grip: { x: p.x - mid.x, y: p.y - mid.y }, dir, resting: directionAt(d.a, d.b, p, undefined, o.margin.value) };
    return true;
  }

  function moveLine(s: Session, p: Pt, e: PointerEvent): Dimension {
    const { a, b } = s.before;
    if (!e.shiftKey && directions(a, b).length > 1) {
      const asked = directionAt(a, b, p, s.resting ?? s.dir, o.margin.value);
      // One that was pulled far out with Shift does not turn as soon as it is touched.
      if (asked !== s.resting) {
        s.resting = null;
        if (asked !== s.dir) s.grip = { x: 0, y: 0 };
        s.dir = asked;
      }
    }
    return { ...s.before, dir: s.dir, off: offsetAt(a, b, { x: p.x - s.grip.x, y: p.y - s.grip.y }, s.dir, ed.design!.dimensions!.filter((d) => d.id !== s.before.id), e.altKey ? 0 : o.reach.value) };
  }
  function movePoint(s: Session, end: 'a' | 'b', p: Pt, e: PointerEvent): Dimension | null {
    const other = s.before[end === 'a' ? 'b' : 'a'];
    const { pt, landed } = e.altKey ? { pt: p, landed: false } : o.snapTo(p, e.shiftKey ? null : other);
    target.value = landed ? pt : null;
    return dist(pt, other) > 2 * o.upp.value ? moveDimensionPoint(s.before, end, pt) : null;
  }

  function move(p: Pt, e: PointerEvent) {
    const s = session;
    if (!s || !find(s.before.id)) return;
    if (!s.started) {
      if (Math.hypot(e.clientX - s.from.clientX, e.clientY - s.from.clientY) < 4) return;
      s.started = true;
      ed.beginGesture();
    }
    const next = s.end ? movePoint(s, s.end, p, e) : moveLine(s, p, e);
    if (next) ed.design!.dimensions = ed.design!.dimensions!.map((d) => (d.id === next.id ? next : d));
  }
  function end() {
    session = null;
    target.value = null;
  }

  return { selected, target, start, move, end };
}
