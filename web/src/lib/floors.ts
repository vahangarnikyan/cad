import type { Floor, FloorDesign, Project } from '../types';
import { areaAt, areaShapes } from './areas';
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

/** The next floor up; null for the highest one. */
export const floorAbove = (project: Project, floor: Floor) =>
  project.floors.reduce<Floor | null>((best, f) => (f.idx > floor.idx && (!best || f.idx < best.idx) ? f : best), null);

/** The shafts with walls all around: separators are not copied, and without them another one could take up a whole room. */
function walledShafts({ walls, separators, columns, shafts = [] }: FloorDesign, scale: number) {
  if (!shafts.length) return [];
  const [all, walled] = [areaShapes({ walls, separators, columns }, scale), areaShapes({ walls, columns }, scale)];
  return shafts.filter((s) => {
    const [now, then] = [areaAt(all, s), areaAt(walled, s)];
    // Separators are a hairline wide.
    return now && then && then.size - now.size < 0.01 * now.size;
  });
}

/** The walls, doors, windows, columns, beams and shafts of a floor, as a start for another one. Not its stairs: those are drawn on one floor only. scale: meters per plan unit. */
export function copyOutline(design: FloorDesign, scale: number): FloorDesign {
  const shafts = walledShafts(design, scale);
  const ids = new Map(design.walls.map((w) => [w.id, uid()]));
  return {
    walls: design.walls.map((w) => ({ ...w, id: ids.get(w.id)!, points: w.points.map((p) => ({ ...p })), thickness: [...w.thickness] })),
    openings: design.openings.filter((o) => ids.has(o.wall)).map((o) => ({ ...o, id: uid(), wall: ids.get(o.wall)! })),
    rooms: [],
    elements: [],
    wires: [],
    ...(design.columns?.length && { columns: design.columns.map((c) => ({ ...c, id: uid() })) }),
    ...(design.beams?.length && { beams: design.beams.map((b) => ({ ...b, id: uid(), a: { ...b.a }, b: { ...b.b } })) }),
    ...(shafts.length && { shafts: shafts.map((s) => ({ ...s, id: uid() })) }),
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
