import type { Finish, TileSetup } from '../../types';
import type { Face } from '../walls/faces';
import { tileGrid, type Piece, type Rect } from '../patterns';
import type { Panel } from './faces';

/** What is needed of a face, or of the step between two ceilings, to cover it. */
export type Side = Pick<Face, 'a' | 'b' | 'normal'>;
/** Whether the face's start is on the left for somebody who stands in front of it. */
export const startsLeft = ({ a, b, normal }: Side) => (b.x - a.x) * normal.y - (b.y - a.y) * normal.x > 0;

/**
 * Which point of a texture is at a place on a face, where 1 is the full width or height of the picture and it repeats.
 * right, up: from the lower left corner of the face as seen from in front of it. ratio: the picture's height for a
 * width of 1. All lengths in meters.
 */
export function texturePoint(t: NonNullable<Finish['texture']>, ratio: number, length: number, height: number, right: number, up: number): [number, number] {
  // A corner of a picture lies on the chosen corner of the face, so the first one there is whole.
  const x = right - (t.corner.endsWith('r') ? length : 0) - t.x;
  const y = up - (t.corner.startsWith('t') ? height : 0) - t.y;
  const [w, h] = [t.width, t.width * ratio];
  switch (t.turn) {
    // Clockwise.
    case 90:
      return [-y / w, x / h];
    case 180:
      return [-x / w, -y / h];
    case 270:
      return [y / w, -x / h];
    default:
      return [x / w, y / h];
  }
}

/**
 * The same texture with joints between its tiles: the picture grows by them, half a joint on each side of every tile.
 * It moves by that half, so that the first tile still lies against its corner of the wall.
 */
export function withJoints(t: NonNullable<Finish['texture']>, ratio: number, setup?: Pick<TileSetup, 'across' | 'down' | 'joint'>): { texture: NonNullable<Finish['texture']>; ratio: number } {
  const joint = setup?.joint ?? 0;
  if (!setup || !joint) return { texture: t, ratio };
  const width = t.width + setup.across * joint;
  const x = t.x + (t.corner.endsWith('r') ? joint : -joint) / 2;
  const y = t.y + (t.corner.startsWith('t') ? joint : -joint) / 2;
  return { texture: { ...t, width, x, y }, ratio: (t.width * ratio + setup.down * joint) / width };
}

/** The texture points of the four corners of a panel: start and end at the bottom, then end and start at the top. */
export function panelPoints(face: Side, panel: Panel, t: NonNullable<Finish['texture']>, ratio: number, length: number, height: number): [number, number][] {
  const right = (along: number) => (startsLeft(face) ? along : length - along);
  return ([[panel.from, panel.bottom], [panel.to, panel.bottom], [panel.to, panel.top], [panel.from, panel.top]] as const).map(([along, up]) => texturePoint(t, ratio, length, height, right(along), up));
}

/** A panel as seen from in front of the face, from its lower left corner; and the other way round. */
export const panelRect = (face: Side, p: Panel, length: number): Rect => (startsLeft(face) ? { x1: p.from, x2: p.to, y1: p.bottom, y2: p.top } : { x1: length - p.to, x2: length - p.from, y1: p.bottom, y2: p.top });
const rectPanel = (face: Side, r: Rect, length: number): Panel => (startsLeft(face) ? { from: r.x1, to: r.x2, bottom: r.y1, top: r.y2 } : { from: length - r.x2, to: length - r.x1, bottom: r.y1, top: r.y2 });
/** What two rectangles have in common, or null. */
export function overlap(a: Rect, b: Rect): Rect | null {
  const r = { x1: Math.max(a.x1, b.x1), x2: Math.min(a.x2, b.x2), y1: Math.max(a.y1, b.y1), y2: Math.min(a.y2, b.y2) };
  return r.x2 - r.x1 > 1e-6 && r.y2 - r.y1 > 1e-6 ? r : null;
}
/** The panels of a face cut into the rows of a tile pattern, each with the texture moved as that row is. laid: the texture with its joints. */
export function rowPanels(face: Side, panels: Panel[], t: NonNullable<Finish['texture']>, laid: NonNullable<Finish['texture']>, tile: Piece, setup: TileSetup, length: number, height: number): { panel: Panel; texture: NonNullable<Finish['texture']> }[] {
  const rects = panels.map((p) => panelRect(face, p, length));
  return [...tileGrid(t, tile, length, height, setup.joint).bands({ x1: 0, x2: length, y1: 0, y2: height }, setup)].flatMap((band) => {
    const texture = { ...laid, x: laid.x + band.dx, y: laid.y + band.dy };
    return rects.flatMap((r) => {
      const part = overlap(r, band);
      return part ? [{ panel: rectPanel(face, part, length), texture }] : [];
    });
  });
}

/** A line of this width along the edges of a face, without its doors and windows. tops: where it ends at the top, in meters. */
export function rimPanels(panels: Panel[], length: number, tops: { from: number; to: number; top: number }[], width: number): Panel[] {
  const height = Math.max(...tops.map((t) => t.top));
  const w = Math.min(width, length / 2, height / 2);
  const strips: Panel[] = [
    { from: 0, to: length, bottom: 0, top: w },
    ...tops.map(({ from, to, top }) => ({ from, to, bottom: top - w, top })),
    { from: 0, to: w, bottom: w, top: height - w },
    { from: length - w, to: length, bottom: w, top: height - w },
  ];
  return strips.flatMap((s) =>
    panels.flatMap((p) => {
      const part = { from: Math.max(s.from, p.from), to: Math.min(s.to, p.to), bottom: Math.max(s.bottom, p.bottom), top: Math.min(s.top, p.top) };
      return part.to - part.from > 1e-4 && part.top - part.bottom > 1e-4 ? [part] : [];
    }),
  );
}
