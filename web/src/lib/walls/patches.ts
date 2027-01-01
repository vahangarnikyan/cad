import type { Floor, Pt, WallCut } from '../../types';
import { uid } from '../geometry';
import type { Side } from '../space/coats';
import { cutPanel, facePanels, heightOf, type Panel } from '../space/faces';
import { effectiveScale } from '../wiring';
import type { Face, FaceTop } from './faces';
import { clamp, lengthOf } from './follow';

/**
 * What wall faces are divided into for their finishes. Each cut divides the one piece that it was made in, from edge to
 * edge, in the order in which they were made: so cuts end at each other, and go on to the edges when a wall is resized.
 * It is tied to a place on a side of a wall, as a finish is. In meters: along the face from its start, and up.
 */
export interface FacePatch {
  /** That of the face while it is in one piece. */
  key: string;
  face: Face;
  /** Within the face. */
  rect: Panel;
  divided: boolean;
  /** The piece as a face of its own size, which starts at its lower edge. */
  side: Side;
  length: number;
  height: number;
  panels: Panel[];
  tops: FaceTop[];
}
/** Where a cut runs: from edge to edge of within, the piece that it divides. at: its distance from the start of the face, or its height. */
export interface CutLine {
  cut: WallCut;
  face: Face;
  within: Panel;
  at: number;
}

const sub = (p: Pt, q: Pt): Pt => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: Pt, q: Pt) => p.x * q.x + p.y * q.y;
type Place = Pick<WallCut, 'wall' | 'seg' | 'side' | 'pos'>;
/** The side of a wall that points along n: 1 for that of its normal (-dy, dx). */
export const sideOf = (s: { a: Pt; b: Pt }, n: Pt): Place['side'] => (dot({ x: -(s.b.y - s.a.y), y: s.b.x - s.a.x }, n) > 0 ? 1 : -1);
const wayOf = (s: { a: Pt; b: Pt }): Pt => {
  const len = lengthOf(s) || 1;
  return { x: (s.b.x - s.a.x) / len, y: (s.b.y - s.a.y) / len };
};
/** How far along a face a place on its wall is, in plan units; null when it is not on that side of that wall. It may be past the ends. */
export function alongFace(face: Face, place: Place): number | null {
  const seg = face.segs.find((s) => s.wall.id === place.wall && s.index === place.seg);
  if (!seg || sideOf(seg, face.normal) !== place.side) return null;
  const way = wayOf(seg);
  return dot(sub({ x: seg.a.x + way.x * place.pos, y: seg.a.y + way.y * place.pos }, face.a), wayOf(face));
}
/** The place on the walls of a face that is this far along it, in plan units. */
export function placeAlong(face: Face, along: number): Place {
  const way = wayOf(face);
  const p = { x: face.a.x + way.x * along, y: face.a.y + way.y * along };
  let best: { place: Place; off: number } | null = null;
  for (const seg of face.segs) {
    const d = dot(sub(p, seg.a), wayOf(seg));
    const pos = clamp(d, 0, lengthOf(seg));
    const off = Math.abs(d - pos);
    if (!best || off < best.off - 1e-6) best = { place: { wall: seg.wall.id, seg: seg.index, side: sideOf(seg, face.normal), pos }, off };
  }
  return best!.place;
}
/** For each place, the face that it is on, or else the nearest one on that side of its wall. off: how far that is, in plan units. */
export function faceOf(faces: Face[], place: Place): { face: Face; along: number; off: number } | null {
  let best: { face: Face; along: number; off: number } | null = null;
  for (const face of faces) {
    const along = alongFace(face, place);
    if (along === null) continue;
    const off = Math.max(0, -along, along - lengthOf(face));
    if (!best || off < best.off) best = { face, along, off };
  }
  return best;
}

/** No piece is smaller than this. */
export const SMALLEST = 0.01;
const TINY = 1e-6;
const isIn = (v: number, from: number, to: number) => v >= from + SMALLEST - TINY && v <= to - SMALLEST + TINY;

function patchOf(face: Face, rect: Panel, divided: boolean, scale: number): FacePatch {
  const way = wayOf(face);
  const at = (m: number): Pt => ({ x: face.a.x + (way.x * m) / scale, y: face.a.y + (way.y * m) / scale });
  const shift = (p: Panel): Panel => ({ from: p.from - rect.from, to: p.to - rect.from, bottom: p.bottom - rect.bottom, top: p.top - rect.bottom, ...(p.slant && { slant: [p.slant[0] - rect.bottom, p.slant[1] - rect.bottom] as [number, number] }) });
  if (!divided) return { key: face.key, face, rect, divided, side: face, length: rect.to, height: rect.top, panels: facePanels(face, scale), tops: face.tops.map((t) => ({ from: t.from * scale, to: t.to * scale, top: t.top })) };
  const tops = face.tops.flatMap((t): FaceTop[] => {
    const [from, to] = [Math.max(rect.from, t.from * scale), Math.min(rect.to, t.to * scale)];
    return to - from > TINY ? [{ from: from - rect.from, to: to - rect.from, top: Math.max(0, Math.min(rect.top, t.top) - rect.bottom) }] : [];
  });
  return {
    key: `${face.key} ${[rect.from, rect.bottom, rect.to, rect.top].map((v) => v.toFixed(3)).join(' ')}`,
    face, rect, divided, tops,
    side: { a: at(rect.from), b: at(rect.to), normal: face.normal },
    length: rect.to - rect.from,
    height: Math.max(...tops.map((t) => t.top)),
    panels: facePanels(face, scale).flatMap((p) => cutPanel(p, rect)).map(shift),
  };
}
export const wholePatch = (face: Face, scale: number): FacePatch => patchOf(face, { from: 0, to: lengthOf(face) * scale, bottom: 0, top: heightOf(face) }, false, scale);

export interface DividedFace {
  face: Face;
  patches: FacePatch[];
  lines: CutLine[];
}
/** All faces of a floor in their pieces. */
export function divideFaces(faces: Face[], cuts: WallCut[], scale: number): DividedFace[] {
  const own = new Map<Face, { cut: WallCut; along: number }[]>();
  for (const cut of cuts) {
    const at = faceOf(faces, cut);
    // Past the end of a wall that is shorter now, an upright cut waits until it is longer again.
    if (at && !(cut.dir === 'up' && at.off > TINY)) own.set(at.face, [...(own.get(at.face) ?? []), { cut, along: at.along }]);
  }
  return faces.map((face) => {
    const list = own.get(face) ?? [];
    if (!list.length) return { face, patches: [wholePatch(face, scale)], lines: [] };
    const all: Panel = { from: 0, to: lengthOf(face) * scale, bottom: 0, top: heightOf(face) };
    const rects = [all];
    const lines: CutLine[] = [];
    for (const { cut, along } of list) {
      const x = clamp(along * scale, all.from, all.to);
      const y = clamp(cut.height, all.bottom, all.top);
      const flat = cut.dir === 'along';
      if (flat ? cut.height !== y : false) continue;
      const i = rects.findIndex((r) => (flat ? isIn(y, r.bottom, r.top) && x >= r.from - TINY && x <= r.to + TINY : isIn(x, r.from, r.to) && y >= r.bottom - TINY && y <= r.top + TINY));
      if (i < 0) continue;
      const within = rects[i];
      rects.splice(i, 1, ...(flat ? [{ ...within, top: y }, { ...within, bottom: y }] : [{ ...within, to: x }, { ...within, from: x }]));
      lines.push({ cut, face, within, at: flat ? y : x });
    }
    const patches = rects.length > 1 ? rects.map((r) => patchOf(face, r, true, scale)).filter((p) => p.panels.length) : [wholePatch(face, scale)];
    return { face, patches, lines };
  });
}

/** A cut through a piece: at this height, or this far along the face. Across its own direction it is tied to the middle of the piece. */
export function cutThrough({ face, rect }: Pick<FacePatch, 'face' | 'rect'>, dir: WallCut['dir'], at: number, scale: number): WallCut {
  const [x, y] = dir === 'along' ? [(rect.from + rect.to) / 2, at] : [at, (rect.bottom + rect.top) / 2];
  return { id: uid(), ...placeAlong(face, x / scale), dir, height: y };
}

/** How far a cut can be moved: within the piece that it divides, and not past later cuts beside it. */
export function rangeOf(line: CutLine, lines: CutLine[]): [number, number] {
  const flat = line.cut.dir === 'along';
  const { within: w } = line;
  let [lo, hi] = flat ? [w.bottom, w.top] : [w.from, w.to];
  for (const x of inside(line, lines)) if (x.cut.dir === line.cut.dir) {
    if (x.at < line.at) lo = Math.max(lo, x.at);
    else hi = Math.min(hi, x.at);
  }
  return [lo + SMALLEST, hi - SMALLEST];
}
/** The later cuts in the two pieces that a cut makes. */
function inside(line: CutLine, lines: CutLine[]): CutLine[] {
  const { within: w } = line;
  const later = lines.slice(lines.indexOf(line) + 1);
  return later.filter((x) => x.face === line.face && x.within.from >= w.from - TINY && x.within.to <= w.to + TINY && x.within.bottom >= w.bottom - TINY && x.within.top <= w.top + TINY);
}
/** The cuts with one of them somewhere else. Those that end at it still do. lines: of its face. */
export function moveCut(cuts: WallCut[], lines: CutLine[], id: string, to: number, scale: number): WallCut[] {
  const line = lines.find((l) => l.cut.id === id);
  if (!line) return cuts;
  const flat = line.cut.dir === 'along';
  const [lo, hi] = rangeOf(line, lines);
  const at = clamp(to, lo, hi);
  const changed = new Map<string, WallCut>();
  const put = (l: CutLine, within: Panel, v: number) => changed.set(l.cut.id, { ...cutThrough({ face: line.face, rect: within }, l.cut.dir, v, scale), id: l.cut.id });
  put(line, line.within, at);
  for (const l of inside(line, lines)) {
    const w = { ...l.within };
    for (const edge of flat ? (['bottom', 'top'] as const) : (['from', 'to'] as const)) if (Math.abs(w[edge] - line.at) < TINY) w[edge] = at;
    put(l, w, l.at);
  }
  return cuts.map((c) => changed.get(c.id) ?? c);
}

export const dividedFaces = (floor: Floor, faces: Face[]) => divideFaces(faces, floor.design.wallCuts ?? [], effectiveScale(floor));

/** A piece as it is laid: from its own corner, or from that of the whole face. bottom: of what it is measured from, above the floor. */
export const layingOf = (patch: FacePatch, whole: boolean | undefined, scale: number): { side: Side; panels: Panel[]; length: number; height: number; bottom: number } =>
  whole && patch.divided
    ? { side: patch.face, panels: facePanels(patch.face, scale).flatMap((p) => cutPanel(p, patch.rect)), length: lengthOf(patch.face) * scale, height: heightOf(patch.face), bottom: 0 }
    : { side: patch.side, panels: patch.panels, length: patch.length, height: patch.height, bottom: patch.rect.bottom };
