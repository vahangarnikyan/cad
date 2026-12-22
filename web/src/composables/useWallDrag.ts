import { computed, ref, type Ref } from 'vue';
import { dist, projectOnSegment } from '../lib/geometry';
import type { Contact, ContactRef, Joints } from '../lib/walls/joints';
import { isClosed, isEnd, isVertex, wallSegments } from '../lib/walls/model';
import { carryElements } from '../lib/walls/mounts';
import { carryOpenings } from '../lib/walls/openings';
import { carrySeparators } from '../lib/walls/separators';
import { alignSquare, restingOn, snapToBody, snapToContact, squareOnSegment } from '../lib/walls/snapping';
import { connectedNodes, findTies, keepTies, nodeOf, placeByContact, releaseVertex, type Ties } from '../lib/walls/ties';
import { useEditor } from '../stores/editor';
import type { El, Opening, Pt, Separator, Wall } from '../types';

interface Session {
  /** The contact that was grabbed. */
  self: ContactRef;
  from: { clientX: number; clientY: number };
  started: boolean;
  /** What was connected when the drag began, minus whatever Alt has pulled free. */
  ties: Ties;
  /** The drawing when the drag began. Openings and wiring elements are carried from here, so squeezing a wall and pulling it back loses nothing. */
  before: { walls: Wall[]; openings: Opening[]; elements: El[]; separators?: Separator[] };
  /** The segment this end rests on and slides along. */
  host: { id: string; index: number } | null;
}

/**
 * Dragging the ends and bends of the selected wall.
 * upp: plan units per screen pixel. reach: snap distance in plan units.
 */
export function useWallDrag(o: { joints: Ref<Joints>; upp: Ref<number>; reach: Ref<number> }) {
  const ed = useEditor();
  let session: Session | null = null;
  const state = ref<'snapped' | 'tied' | 'resting' | null>(null);
  /** The contacts near the cursor, and the one it is snapped to. */
  const marks = ref<{ near: Pt[]; hit: Pt | null } | null>(null);

  const wall = computed(() => (ed.selection?.type === 'wall' ? ed.design?.walls.find((w) => w.id === ed.selection!.id) : undefined));
  /** Three handles per end or bend, middles last so they draw on top; a closed outline's last point shares its first one's. */
  const handles = computed(() => {
    const w = wall.value;
    if (!w) return [];
    const hidden = isClosed(w) ? w.points.length - 1 : -1;
    return o.joints.value.contacts
      .filter((c) => c.id === w.id && c.idx !== hidden)
      .map((c) => {
        // Shrink the handles when the wall is thin on screen, so the three stay apart.
        const px = Math.max(w.thickness[c.idx - 1] ?? 0, w.thickness[c.idx] ?? 0) / 2 / o.upp.value;
        return { ...c, key: c.idx + c.part, r: Math.min(6, Math.max(3, px * 0.45)) * o.upp.value };
      })
      .sort((a, b) => Number(a.part === 'm') - Number(b.part === 'm'));
  });

  /** Handles can overlap on thin walls, so this takes the one closest to p. */
  function start(p: Pt, e: PointerEvent) {
    const walls = ed.design!.walls;
    const grabbed = [...handles.value].sort((a, b) => dist(p, a.p) - dist(p, b.p))[0];
    if (!grabbed) return false;
    const self: ContactRef = { id: grabbed.id, idx: grabbed.idx, part: grabbed.part };
    session = { self, from: { clientX: e.clientX, clientY: e.clientY }, started: false, ties: findTies(walls), before: JSON.parse(JSON.stringify({ walls, openings: ed.design!.openings, elements: ed.design!.elements, separators: ed.design!.separators })), host: null };
    if (canRest(session)) {
      const seg = restingOn(wall.value!.points[self.idx], walls.filter((w) => w.id !== self.id));
      session.host = seg && { id: seg.wall.id, index: seg.index };
    }
    return true;
  }

  /** Only an open end that is not connected to anything can rest on the body of another wall. */
  function canRest({ self, ties }: Session) {
    const nodes = connectedNodes(ties, self);
    return isEnd(wall.value!, self.idx) && nodes.length === 1 && nodes[0].length === 1;
  }

  /** What the grabbed contact may join: anything on other walls, and middles further along its own. */
  function targets({ self, ties }: Session): Contact[] {
    const moving = connectedNodes(ties, self).flat();
    return o.joints.value.contacts.filter((c) => {
      if (moving.some((v) => isVertex(v, c))) return false;
      return c.id !== self.id || (self.part === 'm' && c.part === 'm' && Math.abs(c.idx - self.idx) > 1);
    });
  }

  function move(p: Pt, e: PointerEvent) {
    const s = session;
    const walls = ed.design?.walls;
    if (!s || !walls || !wall.value?.points[s.self.idx]) return;
    if (!s.started) {
      if (Math.hypot(e.clientX - s.from.clientX, e.clientY - s.from.clientY) < 4) return;
      s.started = true;
      ed.beginGesture();
    }
    moveWalls(s, walls, p, e);
    ed.design!.openings = carryOpenings(s.before.openings, s.before.walls, walls);
    ed.design!.elements = carryElements(s.before.elements, s.before.walls, walls);
    if (s.before.separators) ed.design!.separators = carrySeparators(s.before.separators, s.before.walls, walls);
  }

  function moveWalls(s: Session, walls: Wall[], p: Pt, e: PointerEvent) {
    if (e.altKey) {
      // Alt pulls this one end free: off the wall it rests on, and away from whatever it is connected to.
      s.host = null;
      s.ties = releaseVertex(s.ties, s.self);
      keepTies(walls, s.ties, [{ ref: s.self, target: p }]);
      marks.value = null;
      state.value = null;
      return;
    }
    const near = targets(s);
    const hit = snapToContact(p, s.self.part, near, o.reach.value);
    marks.value = { near: near.filter((c) => dist(c.p, p) < 70 * o.upp.value).map((c) => c.p), hit: hit && { ...hit.p } };
    if (hit) {
      s.host = null;
      keepTies(walls, s.ties, [{ ref: s.self, target: { ...hit.p } }]);
    } else {
      placeByContact(walls, nodeOf(s.ties, s.self), s.self, p);
      keepTies(walls, s.ties, [{ ref: { ...s.self, part: 'm' }, target: settle(s, e.shiftKey) }]);
    }
    state.value = hit ? 'snapped' : s.host ? 'resting' : connectedNodes(s.ties, s.self).length > 1 ? 'tied' : null;
  }

  /** Where the middle comes to rest when it joins no contact: along a wall it rests on, and square to its neighbours. */
  function settle(s: Session, freeAngle: boolean): Pt {
    const walls = ed.design!.walls;
    const { points } = wall.value!;
    const reach = o.reach.value;
    const pt = { ...points[s.self.idx] };
    const neighbours = freeAngle ? [] : [points[s.self.idx - 1], points[s.self.idx + 1]].filter((q) => !!q);
    let seg = s.host && wallSegments(walls).find((x) => x.wall.id === s.host!.id && x.index === s.host!.index);
    if (!seg && reach > 0 && s.self.part === 'm' && canRest(s)) {
      seg = snapToBody(pt, walls.filter((w) => w.id !== s.self.id), reach)?.seg;
      s.host = seg ? { id: seg.wall.id, index: seg.index } : null;
    }
    if (!seg) return alignSquare(pt, neighbours, reach);
    const on = projectOnSegment(pt, seg.a, seg.b).pt;
    return (neighbours[0] && squareOnSegment(on, seg.a, seg.b, neighbours[0], reach)) ?? on;
  }

  function end() {
    const s = session;
    session = null;
    marks.value = null;
    state.value = null;
    if (!s) return;
    if (s.started) ed.finishWallDrag(s.self, s.ties);
    // A click without dragging selects the point.
    else ed.selection = { type: 'wall', id: s.self.id, seg: ed.selection?.seg, point: s.self.idx };
  }

  return { handles, marks, state, start, move, end };
}
