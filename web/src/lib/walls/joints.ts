import type { Pt, Wall, WallSeg } from '../../types';
import { dist, lineIntersection, projectOnSegment } from '../geometry';
import { PointIndex, SAME, wallSegments, type Vertex } from './model';

/**
 * Every wall end and bend has three points that can be grabbed and connected ("contacts"):
 * its middle, and the corners on the left and right, seen along the wall.
 */
export type Part = 'l' | 'm' | 'r';
export interface ContactRef extends Vertex {
  part: Part;
}
export interface Contact extends ContactRef {
  p: Pt;
}

/** One end of one segment. */
interface SegEnd {
  seg: number;
  /** The middle of the edge. */
  c: Pt;
  /** Unit direction along the segment, away from this end. */
  dir: Pt;
  half: number;
  /** Corner on the side of the normal (-dir.y, dir.x), and the one opposite. */
  plus: Pt;
  minus: Pt;
}
export interface Joints {
  segs: WallSeg[];
  /** Per segment: its end at a, and its end at b. */
  ends: [SegEnd, SegEnd][];
  /** Segment ends that meet at one point. */
  nodes: SegEnd[][];
  contacts: Contact[];
}

const corner = (e: SegEnd, sign: 1 | -1): Pt => ({ x: e.c.x - e.dir.y * e.half * sign, y: e.c.y + e.dir.x * e.half * sign });
function squareOff(e: SegEnd) {
  e.plus = corner(e, 1);
  e.minus = corner(e, -1);
}

/** Works out how all segments meet. */
export function buildJoints(walls: Wall[]): Joints {
  const segs = wallSegments(walls);
  const nodes: SegEnd[][] = [];
  const index = new PointIndex<SegEnd[]>();
  const makeEnd = (s: WallSeg, seg: number, c: Pt, far: Pt): SegEnd => {
    const len = dist(c, far) || 1;
    const end = { seg, c, dir: { x: (far.x - c.x) / len, y: (far.y - c.y) / len }, half: s.thickness / 2 } as SegEnd;
    squareOff(end);
    let node = index.at(c)[0];
    if (!node) {
      nodes.push((node = []));
      index.add(c, node);
    }
    node.push(end);
    return end;
  };
  const ends = segs.map((s, i): [SegEnd, SegEnd] => [makeEnd(s, i, s.a, s.b), makeEnd(s, i, s.b, s.a)]);
  for (const node of nodes) if (node.length > 1) mitre(node);
  return { segs, ends, nodes, contacts: listContacts(walls, ends) };
}

/** Where segments meet, the corner of each is where its face crosses the face of the next one around the point. */
function mitre(node: SegEnd[]) {
  const around = [...node].sort((a, b) => Math.atan2(a.dir.y, a.dir.x) - Math.atan2(b.dir.y, b.dir.x));
  around.forEach((a, i) => {
    const b = around[(i + 1) % around.length];
    const cross = lineIntersection(corner(a, 1), a.dir, corner(b, -1), b.dir, 0.05);
    // Nearly straight on, or so sharp that the corner would grow a long spike: keep the ends square.
    if (!cross || dist(cross, node[0].c) > 3 * Math.max(a.half, b.half)) return;
    a.plus = cross;
    b.minus = cross;
  });
}

function listContacts(walls: Wall[], ends: [SegEnd, SegEnd][]): Contact[] {
  const out: Contact[] = [];
  let first = 0;
  for (const w of walls) {
    w.points.forEach((m, idx) => {
      const v = { id: w.id, idx };
      const next = idx < w.thickness.length ? ends[first + idx][0] : null;
      // Seen along the wall, a segment's far end has its corners the other way round.
      const [l, r] = next ? [next.plus, next.minus] : [ends[first + idx - 1][1].minus, ends[first + idx - 1][1].plus];
      out.push({ ...v, part: 'l', p: l }, { ...v, part: 'm', p: m }, { ...v, part: 'r', p: r });
    });
    first += w.thickness.length;
  }
  return out;
}

/**
 * The polygon of every wall segment. A free end resting in the body of another wall is cut at that
 * wall's centerline, unless one of its contacts is connected: then it is drawn exactly where it was put.
 */
export function wallOutlines({ segs, ends, nodes, contacts }: Joints): { seg: WallSeg; points: Pt[] }[] {
  const index = new PointIndex<Contact>();
  for (const c of contacts) index.add(c.p, c);
  const drawn = ends.map((pair) => pair.map((e) => ({ ...e })));
  for (const [end, ...others] of nodes) {
    if (others.length) continue;
    const { wall, a, b } = segs[end.seg];
    if ([end.plus, end.c, end.minus].some((p) => index.at(p).some((c) => c.id !== wall.id))) continue;
    const reach = reachIntoWalls(end, segs);
    if (reach === null) continue;
    const e = drawn[end.seg][ends[end.seg].indexOf(end)];
    const ext = Math.max(reach, -dist(a, b) / 2);
    e.c = { x: e.c.x - e.dir.x * ext, y: e.c.y - e.dir.y * ext };
    squareOff(e);
  }
  return segs.map((seg, i) => {
    const [a, b] = drawn[i];
    return { seg, points: [a.minus, a.c, a.plus, b.minus, b.c, b.plus] };
  });
}

/** Walls that meet at less than 30° run alongside each other: neither ends at the other's face. */
const ALONGSIDE = 0.5;

/** How far to lengthen (or, if negative, shorten) a free end so it closes against the walls it rests in; null if none. */
function reachIntoWalls(end: SegEnd, segs: WallSeg[]): number | null {
  let reach: number | null = null;
  segs.forEach((o, i) => {
    if (i === end.seg) return;
    const half = o.thickness / 2;
    const { pt, d } = projectOnSegment(end.c, o.a, o.b);
    if (d > half + SAME) return;
    const len = dist(o.a, o.b) || 1;
    // The other wall's normal, on the side this end points to.
    let n = { x: -(o.b.y - o.a.y) / len, y: (o.b.x - o.a.x) / len };
    if (end.dir.x * n.x + end.dir.y * n.y > 0) n = { x: -n.x, y: -n.y };
    const sin = Math.abs(end.dir.x * n.x + end.dir.y * n.y);
    if (sin < ALONGSIDE) return;
    const past = ((end.c.x - pt.x) * n.x + (end.c.y - pt.y) * n.y) / sin;
    // Near the other wall's end it runs on to the far face, to fill the corner.
    const nearEnd = Math.min(dist(end.c, o.a), dist(end.c, o.b)) <= half + SAME;
    reach = Math.max(reach ?? -Infinity, (nearEnd ? half * sin : 0) - past);
  });
  return reach;
}
