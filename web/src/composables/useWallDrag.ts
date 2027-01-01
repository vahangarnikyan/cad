import { computed, ref, type Ref } from 'vue';
import { dist, projectOnSegment } from '../lib/geometry';
import type { Contact, ContactRef, Joints } from '../lib/walls/joints';
import { isClosed, isEnd, isVertex, wallSegments, type Vertex } from '../lib/walls/model';
import { carryElements } from '../lib/walls/mounts';
import { carryFinishes } from '../lib/walls/finishes';
import { carryWallCuts } from '../lib/walls/patches';
import { carryOpenings } from '../lib/walls/openings';
import { carryDimensions } from '../lib/dimensions';
import { carrySeparators } from '../lib/walls/separators';
import { alignSquare, alignToContacts, AXES, crossingOnSegment, restingOn, snapToBody, snapToContact, squareOnSegment, type Axis } from '../lib/walls/snapping';
import { connectedNodes, contactPos, findTies, keepTies, nodeOf, placeByContact, releaseVertex, type Placement, type Ties } from '../lib/walls/ties';
import { useEditor } from '../stores/editor';
import type { Dimension, El, Finish, Furniture, Opening, Pt, Separator, Wall, WallCut, WallSeg } from '../types';

interface Session {
  /** The contact that was grabbed. */
  self: ContactRef;
  from: { clientX: number; clientY: number };
  started: boolean;
  /** What was connected when the drag began, minus whatever Alt has pulled free. */
  ties: Ties;
  /** The drawing when the drag began. Openings and wiring elements are carried from here, so squeezing a wall and pulling it back loses nothing. */
  before: { walls: Wall[]; openings: Opening[]; elements: El[]; furniture?: Furniture[]; separators?: Separator[]; ceilingSeparators?: Separator[]; floorCuts?: Separator[]; ceilingCuts?: Separator[]; wallCuts?: WallCut[]; dimensions?: Dimension[]; finishes?: Finish[] };
  /** The segment this end rests on and slides along. */
  host: { id: string; index: number } | null;
}

/** The grabbed contact shares its x or y with this one. */
interface Alignment {
  axis: Axis;
  to: Contact;
}
/** Where the drag comes to rest, and the alignments that led there. */
interface Rest extends Placement {
  aligned: Alignment[];
}

/**
 * Dragging the ends and bends of the selected wall.
 * upp: plan units per screen pixel. reach: snap distance in plan units.
 * alignReach: the same for lining up with points further away; 0 turns that off. visible: whether a point is on screen.
 */
export function useWallDrag(o: { joints: Ref<Joints>; upp: Ref<number>; reach: Ref<number>; alignReach: Ref<number>; visible: (p: Pt) => boolean }) {
  const ed = useEditor();
  let session: Session | null = null;
  const state = ref<'snapped' | 'tied' | 'resting' | null>(null);
  /** The contacts near the cursor, and the one it is snapped to. */
  const marks = ref<{ near: Pt[]; hit: Pt | null } | null>(null);
  /** From the grabbed contact to each point it is lined up with. */
  const guides = ref<{ from: Pt; to: Pt }[]>([]);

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
    session = { self, from: { clientX: e.clientX, clientY: e.clientY }, started: false, ties: findTies(walls), before: JSON.parse(JSON.stringify({ walls, openings: ed.design!.openings, elements: ed.design!.elements, furniture: ed.design!.furniture, separators: ed.design!.separators, ceilingSeparators: ed.design!.ceilingSeparators, floorCuts: ed.design!.floorCuts, ceilingCuts: ed.design!.ceilingCuts, wallCuts: ed.design!.wallCuts, dimensions: ed.design!.dimensions, finishes: ed.design!.finishes })), host: null };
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

  /** What the grabbed contact may line up with: anything on screen that the drag itself does not move or turn. */
  function alignTargets({ self, ties }: Session): Contact[] {
    const walls = ed.design!.walls;
    const moving = connectedNodes(ties, self).flat();
    const beside = (vs: Vertex[]) =>
      vs.flatMap(({ id, idx }) => {
        const last = walls.find((w) => w.id === id)!.points.length - 1;
        return [idx - 1, idx + 1].filter((i) => i >= 0 && i <= last).flatMap((i) => nodeOf(ties, { id, idx: i }));
      });
    // Squaring up to the wall's own neighbours is done separately.
    const neighbours = beside(nodeOf(ties, self).filter((v) => v.id === self.id));
    // The far ends of the walls that move stay in place, but their corners turn.
    const turning = beside(moving);
    const has = (vs: Vertex[], c: Contact) => vs.some((v) => isVertex(v, c));
    return o.joints.value.contacts.filter((c) => o.visible(c.p) && !has(moving, c) && !has(neighbours, c) && (c.part === 'm' || !has(turning, c)));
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
    if (s.before.furniture) ed.design!.furniture = ed.carryFurniture(s.before.furniture, s.before.walls, walls);
    if (s.before.separators) ed.design!.separators = carrySeparators(s.before.separators, s.before.walls, walls);
    if (s.before.ceilingSeparators) ed.design!.ceilingSeparators = carrySeparators(s.before.ceilingSeparators, s.before.walls, walls);
    if (s.before.floorCuts) ed.design!.floorCuts = carrySeparators(s.before.floorCuts, s.before.walls, walls);
    if (s.before.ceilingCuts) ed.design!.ceilingCuts = carrySeparators(s.before.ceilingCuts, s.before.walls, walls);
    if (s.before.wallCuts) ed.design!.wallCuts = carryWallCuts(s.before.wallCuts, s.before.walls, walls);
    if (s.before.finishes) ed.design!.finishes = carryFinishes(s.before.finishes, s.before.walls, walls);
    if (s.before.dimensions) ed.design!.dimensions = carryDimensions(s.before.dimensions, s.before, ed.design!);
  }

  function moveWalls(s: Session, walls: Wall[], p: Pt, e: PointerEvent) {
    if (e.altKey) {
      // Alt pulls this one end free: off the wall it rests on, and away from whatever it is connected to.
      s.host = null;
      s.ties = releaseVertex(s.ties, s.self);
      keepTies(walls, s.ties, [{ ref: s.self, target: p }]);
      marks.value = null;
      guides.value = [];
      state.value = null;
      return;
    }
    const near = targets(s);
    const hit = snapToContact(p, s.self.part, near, o.reach.value);
    marks.value = { near: near.filter((c) => dist(c.p, p) < 70 * o.upp.value).map((c) => c.p), hit: hit && { ...hit.p } };
    if (hit) {
      s.host = null;
      keepTies(walls, s.ties, [{ ref: s.self, target: { ...hit.p } }]);
      guides.value = [];
    } else {
      const far = o.alignReach.value > 0 && !e.shiftKey ? alignTargets(s) : [];
      placeByContact(walls, nodeOf(s.ties, s.self), s.self, p);
      const { aligned, ...rest } = settle(s, p, far, e.shiftKey);
      keepTies(walls, s.ties, [rest]);
      // Connected walls may have had the last word, so only show what is true now.
      const from = grabbedPos(s);
      guides.value = aligned.filter(({ axis, to }) => Math.abs(from[axis] - to.p[axis]) < 0.1 * o.upp.value).map(({ to }) => ({ from, to: { ...to.p } }));
    }
    state.value = hit ? 'snapped' : s.host ? 'resting' : connectedNodes(s.ties, s.self).length > 1 ? 'tied' : null;
  }

  const grabbedPos = ({ ties, self }: Session): Pt => ({ ...contactPos(ed.design!.walls, nodeOf(ties, self), self) });

  /**
   * Where the drag comes to rest when it joins no contact: along a wall the end rests on, square to its
   * neighbours, and lined up with one of far. Where the last two disagree, the smaller shift wins.
   */
  function settle(s: Session, p: Pt, far: Contact[], freeAngle: boolean): Rest {
    const walls = ed.design!.walls;
    const { points } = wall.value!;
    const reach = o.reach.value;
    const pt = { ...points[s.self.idx] };
    // Where a closed outline starts and ends, one corner is two points, each with a neighbour of its own.
    const own = nodeOf(s.ties, s.self).filter((v) => v.id === s.self.id);
    const neighbours = freeAngle ? [] : own.flatMap(({ idx }) => [points[idx - 1], points[idx + 1]]).filter((q) => !!q);
    let seg = s.host && wallSegments(walls).find((x) => x.wall.id === s.host!.id && x.index === s.host!.index);
    if (!seg && reach > 0 && s.self.part === 'm' && canRest(s)) {
      seg = snapToBody(pt, walls.filter((w) => w.id !== s.self.id), reach)?.seg;
      s.host = seg ? { id: seg.wall.id, index: seg.index } : null;
    }
    if (!seg) return settleFree(s, p, far, pt, neighbours);
    const on = projectOnSegment(pt, seg.a, seg.b).pt;
    const square = neighbours[0] && squareOnSegment(on, seg.a, seg.b, neighbours[0], reach);
    return slideInLine(s, seg, on, far, square ? dist(square, on) : Infinity) ?? { ref: { ...s.self, part: 'm' }, target: square ?? on, aligned: [] };
  }

  /** pt: where the middle is while the grabbed contact is at p. */
  function settleFree(s: Session, p: Pt, far: Contact[], pt: Pt, neighbours: Pt[]): Rest {
    const walls = ed.design!.walls;
    const square = alignSquare(pt, neighbours, o.reach.value);
    const line = alignToContacts(p, far, o.alignReach.value);
    const aligned = AXES.flatMap((axis): Alignment[] => (line[axis] ? [{ axis, to: line[axis] }] : []));
    const squared = (axis: Axis) => o.reach.value > 0 && neighbours.some((n) => n[axis] === square[axis]);
    const wins = (axis: Axis) => !!line[axis] && (!squared(axis) || Math.abs(line[axis].p[axis] - p[axis]) < Math.abs(square[axis] - pt[axis]));
    if (!AXES.some(wins)) return { ref: { ...s.self, part: 'm' }, target: square, aligned };
    // Placing a corner turns the wall, which shifts the corner against the middle: repeat until both are right.
    let target = p;
    for (let i = 0; i < 12; i++) {
      const at = grabbedPos(s);
      const mid = wall.value!.points[s.self.idx];
      const goal = (axis: Axis) => (wins(axis) ? line[axis]!.p[axis] : squared(axis) ? at[axis] + square[axis] - mid[axis] : p[axis]);
      target = { x: goal('x'), y: goal('y') };
      if (dist(at, target) < 1e-6) break;
      placeByContact(walls, nodeOf(s.ties, s.self), s.self, target);
    }
    return { ref: s.self, target, aligned };
  }

  /** The spot nearest to on, closer than limit, where the end can stop along seg with the grabbed contact lined up. */
  function slideInLine(s: Session, seg: WallSeg, on: Pt, far: Contact[], limit: number): Rest | null {
    const walls = ed.design!.walls;
    const node = nodeOf(s.ties, s.self);
    /** Puts the middle at mid, and tells where along seg it would have to be instead. */
    const spotFrom = (mid: Pt) => {
      placeByContact(walls, node, { ...s.self, part: 'm' }, mid);
      const at = grabbedPos(s);
      return ({ axis, to }: Alignment) => crossingOnSegment(seg.a, seg.b, axis, to.p[axis] - at[axis] + mid[axis]);
    };
    const spotOf = spotFrom(on);
    let best: (Alignment & { spot: Pt }) | null = null;
    let bestD = Math.min(limit, o.alignReach.value);
    for (const to of far) {
      // The ends of the segment it slides along are where it stops anyway.
      if (to.id === seg.wall.id && (to.idx === seg.index || to.idx === seg.index + 1)) continue;
      for (const axis of AXES) {
        const spot = spotOf({ axis, to });
        if (!spot) continue;
        const d = dist(spot, on);
        const same = !!best && Math.abs(d - bestD) <= 1e-3;
        if (same ? dist(on, to.p) >= dist(on, best!.to.p) : d >= bestD) continue;
        best = { axis, to, spot };
        bestD = d;
      }
    }
    if (!best) return null;
    let { spot } = best;
    for (let i = 0; i < 6; i++) spot = spotFrom(spot)(best) ?? spot;
    return { ref: { ...s.self, part: 'm' }, target: spot, aligned: [best] };
  }

  function end() {
    const s = session;
    session = null;
    marks.value = null;
    guides.value = [];
    state.value = null;
    if (!s) return;
    if (s.started) ed.finishWallDrag(s.self, s.ties);
    // A click without dragging selects the point.
    else ed.selection = { type: 'wall', id: s.self.id, seg: ed.selection?.seg, point: s.self.idx };
  }

  return { handles, marks, guides, state, start, move, end };
}
