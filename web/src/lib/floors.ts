import type { Floor, FloorDesign, Project } from '../types';
import { uid } from './geometry';

export const DEFAULT_SLAB = 0.3;

/** Height of a floor's finished level above the ground floor's, in meters; negative below it. */
export function floorElevation(project: Project, floor: Floor) {
  const slab = project.settings.slabThickness ?? DEFAULT_SLAB;
  const height = (f: Floor) => project.floors.filter((x) => x.idx < f.idx).reduce((z, x) => z + x.ceiling_height + slab, 0);
  const ground = project.floors.find((f) => f.id === project.settings.groundFloor);
  return height(floor) - (ground ? height(ground) : 0);
}

/** The next floor down; null for the lowest one. */
export const floorBelow = (project: Project, floor: Floor) =>
  project.floors.reduce<Floor | null>((best, f) => (f.idx < floor.idx && (!best || f.idx > best.idx) ? f : best), null);

/** The walls, doors and windows of a floor, as a start for another one. */
export function copyOutline(design: FloorDesign): FloorDesign {
  const ids = new Map(design.walls.map((w) => [w.id, uid()]));
  return {
    walls: design.walls.map((w) => ({ ...w, id: ids.get(w.id)!, points: w.points.map((p) => ({ ...p })), thickness: [...w.thickness] })),
    openings: design.openings.filter((o) => ids.has(o.wall)).map((o) => ({ ...o, id: uid(), wall: ids.get(o.wall)! })),
    rooms: [],
    elements: [],
    wires: [],
    ...(design.anchor && { anchor: { ...design.anchor } }),
  };
}

/** A free name for a floor added at a position from the bottom. ground: the position of the ground floor. */
export function suggestFloorName(names: string[], index: number, ground: number) {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  const below = index <= ground;
  let n = below ? 1 : index - ground + 1;
  const name = () => (below ? (n === 1 ? 'Basement' : `Basement ${n}`) : `Floor ${n}`);
  while (taken.has(name().toLowerCase())) n++;
  return name();
}
