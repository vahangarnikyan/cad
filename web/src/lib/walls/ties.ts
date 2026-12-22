import type { Pt, Wall } from '../../types';
import { dist } from '../geometry';
import { follower, trace, untrace, type FollowSegment, type WallEdit } from './edit';
import { buildJoints, type ContactRef } from './joints';
import { PointIndex, isEnd, isVertex, type Vertex } from './model';

/**
 * Connections between walls. Walls whose middles meet share a node and move as one. Any other pair of
 * contacts on one spot (a corner on a middle, a corner on a corner) is a tie. Neither is stored: both
 * are read from the drawing before a change and restored after it.
 */
export interface Ties {
  /** Wall points grouped by shared middle. */
  nodes: Vertex[][];
  spots: { p: Pt; refs: ContactRef[] }[];
}

/** Wall points grouped by shared middle. */
function groupVertices(walls: Wall[]): Vertex[][] {
  const nodes: Vertex[][] = [];
  const index = new PointIndex<Vertex[]>();
  for (const w of walls)
    w.points.forEach((p, idx) => {
      let node = index.at(p)[0];
      if (!node) {
        nodes.push((node = []));
        index.add(p, node);
      }
      node.push({ id: w.id, idx });
    });
  return nodes;
}

export function findTies(walls: Wall[]): Ties {
  const nodes = groupVertices(walls);
  const nodeOf = new Map(nodes.flatMap((n) => n.map((v) => [v.id + ':' + v.idx, n] as const)));
  const spots: Ties['spots'] = [];
  const index = new PointIndex<Ties['spots'][number]>();
  for (const { p, ...ref } of buildJoints(walls).contacts) {
    const node = nodeOf.get(ref.id + ':' + ref.idx);
    const spot = index.at(p)[0];
    if (!spot) {
      const s = { p: { ...p }, refs: [ref] };
      spots.push(s);
      index.add(p, s);
    } else if (!spot.refs.some((x) => x.id === ref.id || nodeOf.get(x.id + ':' + x.idx) === node)) spot.refs.push(ref);
  }
  return { nodes, spots: spots.filter((s) => s.refs.length > 1) };
}

export const nodeOf = (t: Ties, v: Vertex): Vertex[] => t.nodes.find((n) => n.some((x) => isVertex(x, v))) ?? [v];

/** Every node that moves along when this point is dragged, its own first. */
export function connectedNodes(t: Ties, v: Vertex): Vertex[][] {
  const out = new Set([nodeOf(t, v)]);
  for (const n of out) for (const s of t.spots) if (s.refs.some((r) => n.some((x) => isVertex(x, r)))) for (const r of s.refs) out.add(nodeOf(t, r));
  return [...out];
}

/** The same connections without this point. */
export function releaseVertex(t: Ties, v: Vertex): Ties {
  return {
    nodes: [...t.nodes.map((n) => n.filter((x) => !isVertex(x, v))).filter((n) => n.length), [{ id: v.id, idx: v.idx }]],
    spots: t.spots.map((s) => ({ ...s, refs: s.refs.filter((r) => !isVertex(r, v)) })).filter((s) => s.refs.length > 1),
  };
}

// ---- moving
const wallOf = (walls: Wall[], id: string) => walls.find((w) => w.id === id)!;

/** Where a contact is now. node: all wall points sharing its middle. */
export function contactPos(walls: Wall[], node: Vertex[], ref: ContactRef): Pt {
  if (ref.part === 'm') return wallOf(walls, ref.id).points[ref.idx];
  const near = walls.filter((w) => node.some((v) => v.id === w.id));
  return buildJoints(near).contacts.find((c) => isVertex(c, ref) && c.part === ref.part)!.p;
}
function moveNode(walls: Wall[], node: Vertex[], p: Pt) {
  for (const v of node) wallOf(walls, v.id).points[v.idx] = { x: p.x, y: p.y };
}

/** Moves a whole wall end or bend so that one of its contacts lands on target. */
export function placeByContact(walls: Wall[], node: Vertex[], ref: ContactRef, target: Pt) {
  if (ref.part === 'm') return moveNode(walls, node, target);
  const w = wallOf(walls, ref.id);
  if (node.length === 1 && isEnd(w, ref.idx)) {
    // Free end: the far point, the middle and the corner form a right triangle.
    const far = w.points[ref.idx === 0 ? 1 : ref.idx - 1];
    const half = w.thickness[ref.idx === 0 ? 0 : ref.idx - 1] / 2;
    const d = dist(far, target);
    if (d <= half * 1.001) return;
    const len = Math.sqrt(d * d - half * half);
    const sign = (ref.part === 'l' ? 1 : -1) * (ref.idx === 0 ? -1 : 1);
    const angle = Math.atan2(target.y - far.y, target.x - far.x) - sign * Math.atan2(half, len);
    return moveNode(walls, node, { x: far.x + len * Math.cos(angle), y: far.y + len * Math.sin(angle) });
  }
  // Bend: its corners depend on the direction of every segment there, so close in on the target.
  let best = w.points[ref.idx];
  let bestD = Infinity;
  for (let i = 0; i < 40 && bestD > 1e-6; i++) {
    const at = contactPos(walls, node, ref);
    const c = w.points[ref.idx];
    const d = dist(at, target);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
    moveNode(walls, node, { x: c.x + target.x - at.x, y: c.y + target.y - at.y });
  }
  moveNode(walls, node, best);
}

/** A contact and where it has to be. */
export interface Placement {
  ref: ContactRef;
  target: Pt;
}
/**
 * Moves wall ends so that every tie holds again. First the given contacts are put in place, and
 * whatever is connected to them follows; all other ties stay where they are.
 */
export function keepTies(walls: Wall[], t: Ties, placements: Placement[] = []) {
  // Moving one end turns its wall, which shifts the corners at the other end a little: repeat until it settles.
  for (let sweep = 0; sweep < 12; sweep++) {
    let moved = 0;
    const placed = new Set<Vertex[]>();
    const done = new Set<Ties['spots'][number]>();
    const place = (ref: ContactRef, target: Pt) => {
      const node = nodeOf(t, ref);
      if (placed.has(node)) return;
      placed.add(node);
      const w = wallOf(walls, ref.id);
      const before = w.points[ref.idx];
      placeByContact(walls, node, ref, target);
      moved = Math.max(moved, dist(before, w.points[ref.idx]));
      for (const s of t.spots) {
        const own = s.refs.find((r) => nodeOf(t, r) === node);
        if (!own || done.has(s)) continue;
        done.add(s);
        s.p = { ...contactPos(walls, node, own) };
        for (const r of s.refs) place(r, s.p);
      }
    };
    for (const x of placements) place(x.ref, x.target);
    for (const s of t.spots) {
      if (done.has(s)) continue;
      done.add(s);
      for (const r of s.refs) place(r, s.p);
    }
    if (moved < 1e-4) break;
  }
}

/**
 * Applies an edit and keeps connected walls together. Every change to walls other than a drag goes
 * through here.
 * ties: the connections to keep, if they are not simply the current ones.
 * hold: middles that must stay exactly where they are; walls tied to them give way instead.
 * Returns the walls, and where each old segment went, for whatever is attached to it.
 */
export function editWalls(walls: Wall[], edit: WallEdit, opts: { ties?: Ties; hold?: Pt[] } = {}): { walls: Wall[]; follow: FollowSegment } {
  const ties = opts.ties ?? findTies(walls);
  const traced = edit(trace(walls));
  const followPoint = follower(traced, 'sources');
  const follow = follower(traced, 'segSources');
  const out = untrace(traced);
  const after: Ties = { nodes: groupVertices(out), spots: [] };
  for (const s of ties.spots) {
    const refs: ContactRef[] = [];
    for (const r of s.refs) {
      const v = followPoint(r.id, r.idx);
      if (!v || refs.some((x) => nodeOf(after, x) === nodeOf(after, v))) continue;
      refs.push({ id: v.id, idx: v.idx, part: r.part === 'm' || !v.flipped ? r.part : r.part === 'l' ? 'r' : 'l' });
    }
    if (refs.length > 1) after.spots.push({ p: { ...s.p }, refs });
  }
  if (!after.spots.length) return { walls: out, follow };
  const index = new PointIndex<Vertex>();
  for (const [v] of after.nodes) index.add(wallOf(out, v.id).points[v.idx], v);
  const held = (opts.hold ?? []).flatMap((p) => index.at(p).slice(0, 1).map((v): Placement => ({ ref: { ...v, part: 'm' }, target: p })));
  keepTies(out, after, held);
  return { walls: out, follow };
}
