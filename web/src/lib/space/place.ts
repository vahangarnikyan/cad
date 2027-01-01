import type { Floor, Project, Pt } from '../../types';
import { floorElevation } from '../floors';
import { groundFloor, placement } from '../risers';
import { effectiveScale } from '../wiring';

/**
 * The building in space. Everything here is in meters, per floor: x and y as on its plan, z up from its finished
 * level. floorOffset says where a floor goes. Nothing in this folder knows about the library that draws it.
 */

/** An outline that goes straight up from one height to another. */
export interface Prism {
  outline: Pt[];
  holes?: Pt[][];
  from: number;
  to: number;
  /** The segment of a wall that it is part of. */
  wall?: string;
}
/** What switches a part on and off: a layer of the 2D plan. */
export type SpaceLayer = 'walls' | 'structure' | 'furniture' | 'ceilings' | 'openings' | 'wires' | 'sockets' | 'lights' | 'fans' | 'motors' | 'switches' | 'boxes';
/** A box, or a cylinder that fills it. */
export interface Solid {
  layer: SpaceLayer;
  /** cylinder: upright. disc: a cylinder lying on a wall, its axis along x. */
  shape: 'box' | 'cylinder' | 'disc';
  /** The middle. */
  x: number;
  y: number;
  z: number;
  /** Radians on the plan: where the x of the size points. */
  angle: number;
  /** Along x, along y, and up. */
  size: [number, number, number];
  color: string;
  glass?: boolean;
  /** The id of the opening that it is part of. */
  opening?: string;
  /** The curtain of a roller door, which rolls up. */
  curtain?: boolean;
}

/**
 * A flat piece standing upright, such as a frame with its holes: an outline as seen from in front of it, x along and y up,
 * that is as deep as from..to. x, y and z say where its origin is, and angle where its x points on the plan; depth goes
 * to the side of (-sin, cos).
 */
export interface Plate {
  x: number;
  y: number;
  z: number;
  angle: number;
  outline: Pt[];
  holes?: Pt[][];
  from: number;
  to: number;
  color: string;
  /** For glass: how much of what is behind it is hidden, up to 1. */
  opacity?: number;
  /** The id of the opening that it is part of. */
  opening?: string;
  /** The segment of a wall that it is part of. */
  wall?: string;
  /** Which leaf of a door it is part of, when that moves. */
  leaf?: number;
}

export const toMeters = (p: Pt, scale: number): Pt => ({ x: p.x * scale, y: p.y * scale });

/** Where the origin of a floor's plan lies, seen from the ground floor's. */
export function floorOffset(project: Project, floor: Floor) {
  const ground = groundFloor(project) ?? floor;
  const { x, y } = placement(floor, ground);
  const scale = effectiveScale(ground);
  return { x: x * scale, y: y * scale, z: floorElevation(project, floor) };
}
