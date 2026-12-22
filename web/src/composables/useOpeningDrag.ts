import { type Ref } from 'vue';
import { carryDimensions } from '../lib/dimensions';
import { findRoom, placeOpenings, positionOn, resizeOpening, type PlacedOpening } from '../lib/walls/openings';
import { snapToBody } from '../lib/walls/snapping';
import { useEditor } from '../stores/editor';
import type { FloorDesign, Pt } from '../types';

interface Session {
  id: string;
  /** The edge being dragged, or null when the whole opening slides. */
  edge: 'a' | 'b' | null;
  from: { clientX: number; clientY: number };
  started: boolean;
  /** Where on the opening it was grabbed, along the wall from its middle. */
  grip: number;
  before: Pick<FloorDesign, 'walls' | 'openings' | 'separators' | 'dimensions'>;
}

/**
 * Sliding a door or window along its wall or over to another one, and resizing it by its edges.
 * placed: all openings as drawn. scale: meters per plan unit.
 */
export function useOpeningDrag(o: { placed: Ref<PlacedOpening[]>; scale: Ref<number> }) {
  const ed = useEditor();
  let session: Session | null = null;
  const find = (id: string) => o.placed.value.find((x) => x.opening.id === id);

  function start(id: string, p: Pt, e: PointerEvent, edge: Session['edge'] = null) {
    const at = find(id);
    if (!at) return false;
    const { walls, openings, separators, dimensions } = ed.design!;
    session = { before: JSON.parse(JSON.stringify({ walls, openings, separators, dimensions })), id, edge, from: { clientX: e.clientX, clientY: e.clientY }, started: false, grip: positionOn(at.seg, p) - (at.from + at.to) / 2 };
    return true;
  }

  function move(p: Pt, e: PointerEvent) {
    const s = session;
    const d = ed.design;
    if (!s || !d) return;
    if (!s.started) {
      if (Math.hypot(e.clientX - s.from.clientX, e.clientY - s.from.clientY) < 4) return;
      s.started = true;
      ed.beginGesture();
    }
    slide(s, d, p);
    if (s.before.dimensions) d.dimensions = carryDimensions(s.before.dimensions, s.before, d);
  }
  function slide(s: Session, d: FloorDesign, p: Pt) {
    const at = find(s.id);
    const target = d.openings.find((x) => x.id === s.id);
    if (!at || !target) return;
    if (s.edge) return void Object.assign(target, resizeOpening(at, s.edge, p, d.walls, d.openings, 0.2 / o.scale.value));

    // It changes walls only when the cursor is inside another wall and outside its own.
    const own = d.walls.filter((w) => w.id === at.seg.wall.id);
    const inside = snapToBody(p, own, 0)?.seg;
    const over = inside?.index === at.seg.index ? null : snapToBody(p, d.walls, 0)?.seg;
    if (over) {
      const pos = findRoom(over, d.walls, d.openings, positionOn(over, p), target.width, s.id);
      if (pos !== null) {
        s.grip = 0;
        return void Object.assign(target, { wall: over.wall.id, seg: over.index, pos });
      }
    }
    const pos = findRoom(at.seg, d.walls, d.openings, positionOn(at.seg, p) - s.grip, target.width, s.id);
    if (pos !== null) target.pos = pos;
  }

  const end = () => void (session = null);

  return { start, move, end };
}
