import type { Finish, TileSetup } from '../../types';
import type { Face } from '../walls/faces';
import type { Panel } from './faces';

/** Whether the face's start is on the left for somebody who stands in front of it. */
export const startsLeft = ({ a, b, normal }: Face) => (b.x - a.x) * normal.y - (b.y - a.y) * normal.x > 0;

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
export function panelPoints(face: Face, panel: Panel, t: NonNullable<Finish['texture']>, ratio: number, length: number, height: number): [number, number][] {
  const right = (along: number) => (startsLeft(face) ? along : length - along);
  return ([[panel.from, panel.bottom], [panel.to, panel.bottom], [panel.to, panel.top], [panel.from, panel.top]] as const).map(([along, up]) => texturePoint(t, ratio, length, height, right(along), up));
}

/** A line of this width along the edges of a face, without its doors and windows. */
export function rimPanels(panels: Panel[], length: number, height: number, width: number): Panel[] {
  const w = Math.min(width, length / 2, height / 2);
  const strips: Panel[] = [
    { from: 0, to: length, bottom: 0, top: w },
    { from: 0, to: length, bottom: height - w, top: height },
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
