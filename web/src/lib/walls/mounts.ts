import type { El, Pt, Wall, WallSeg } from '../../types';
import { isWallMounted } from '../elements';
import type { FollowSegment } from './edit';
import { along, clamp, lengthOf, placeFollower, usableRange } from './follow';
import { SAME, wallSegments } from './model';

/**
 * Sockets, switches and boxes on walls. Like connections between walls, this is not stored: an element
 * is mounted when it lies on a wall's face and points straight away from it.
 */
export interface Mount {
  seg: WallSeg;
  /** Distance from the segment's start. */
  pos: number;
  /** 1: on the side of the segment's normal (-dy, dx); -1: on the other side. */
  side: 1 | -1;
}

/**
 * The wall an element is mounted on, or null if it stands free. It may also be inside the wall, or up to
 * half the wall's thickness in front of it: that is where it ends up when only the thickness changed.
 */
export const findMount = (el: El, segs: WallSeg[]): Mount | null => (isWallMounted(el) ? mountAt(el, segs) : null);

/** Something with a back, and the direction that it points away from it in degrees. */
type Backed = Pt & { rot: number };
/** The wall that the back of something is on. most: how far in front of the wall it may be, in plan units; without it, half its thickness. */
export function mountAt(el: Backed, segs: WallSeg[], most = Infinity): Mount | null {
  const angle = (el.rot * Math.PI) / 180;
  let best: Mount | null = null;
  let bestGap = Infinity;
  for (const seg of segs) {
    const len = lengthOf(seg);
    if (!len) continue;
    const dx = (seg.b.x - seg.a.x) / len;
    const dy = (seg.b.y - seg.a.y) / len;
    const facing = -dy * Math.cos(angle) + dx * Math.sin(angle);
    if (Math.abs(facing) < 0.999) continue;
    const side = facing > 0 ? 1 : -1;
    const x = el.x - seg.a.x;
    const y = el.y - seg.a.y;
    const pos = x * dx + y * dy;
    if (pos < -SAME || pos > len + SAME) continue;
    const half = seg.thickness / 2;
    const gap = (y * dx - x * dy) * side - half;
    if (gap < -2 * half - SAME || gap > Math.min(half, most) + SAME || Math.abs(gap) >= bestGap) continue;
    bestGap = Math.abs(gap);
    best = { seg, pos: clamp(pos, 0, len), side };
  }
  return best;
}

/** The element put on the wall's face; the same object if it is there already. */
function mount<T extends Backed>(el: T, { seg, pos, side }: Mount): T {
  const len = lengthOf(seg) || 1;
  const n = { x: (-(seg.b.y - seg.a.y) / len) * side, y: ((seg.b.x - seg.a.x) / len) * side };
  const c = along(seg, pos);
  const x = c.x + (n.x * seg.thickness) / 2;
  const y = c.y + (n.y * seg.thickness) / 2;
  const rot = (Math.atan2(n.y, n.x) * 180) / Math.PI;
  const same = Math.hypot(x - el.x, y - el.y) < 1e-6 && Math.abs(Math.sin(((rot - el.rot) * Math.PI) / 360)) < 1e-6;
  return same ? el : { ...el, x, y, rot };
}

/**
 * The elements after the walls changed: mounted ones move with their wall, on the same side.
 * The others stay, and so do those whose segment was removed.
 */
export const carryElements = (elements: El[], before: Wall[], after: Wall[], follow?: FollowSegment): El[] => carry(elements, findMount, before, after, follow);

/** The same for furniture that stands with its back to a wall, or hangs there. hasBack: whether it has one; most: as above. */
export const carryBacked = <T extends Backed>(items: T[], hasBack: (item: T) => boolean, most: number, before: Wall[], after: Wall[], follow?: FollowSegment): T[] =>
  carry(items, (item, segs) => (hasBack(item) ? mountAt(item, segs, most) : null), before, after, follow);

function carry<T extends Backed>(items: T[], mountOf: (item: T, segs: WallSeg[]) => Mount | null, before: Wall[], after: Wall[], follow?: FollowSegment): T[] {
  const segs = wallSegments(before);
  const find = placeFollower(before, after, follow);
  return items.map((el) => {
    const was = mountOf(el, segs);
    const at = was && find(was.seg.wall.id, was.seg.index, was.pos);
    if (!was || !at) return el;
    // Keep clear of the walls at the segment's ends, unless it was not clear of them before.
    const [from, to] = usableRange(was.seg, before);
    const [lo, hi] = was.pos >= from && was.pos <= to ? usableRange(at.seg, after) : [0, lengthOf(at.seg)];
    return mount(el, { seg: at.seg, pos: clamp(at.pos, lo, hi), side: at.flipped ? (was.side === 1 ? -1 : 1) : was.side });
  });
}

/** Puts elements that a change of thickness left inside or in front of their wall back on its face. */
export const reseatElements = (elements: El[], walls: Wall[]) => carryElements(elements, walls, walls);
