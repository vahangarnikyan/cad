import type { Floor, Project, Pt } from '../../types';
import { footprint } from '../areas';
import { DEFAULT_SLAB } from '../floors';
import { region, without, type Region } from '../regions';
import { effectiveScale } from '../wiring';
import { toMeters, type Prism } from './place';

/** What a floor stands on: everything within the outer faces of its walls. Its top is the finished level. gaps: the openings in it for stairs, on its plan. */
export function slabPrisms(project: Project, floor: Floor, gaps: Region[] = []): Prism[] {
  const thickness = project.settings.slabThickness ?? DEFAULT_SLAB;
  if (thickness <= 0) return [];
  const scale = effectiveScale(floor);
  const on = (ring: Pt[]) => ring.map((p) => toMeters(p, scale));
  return without(footprint({ walls: floor.design.walls }).map(region), gaps).map(({ outline, holes }) => ({ outline: on(outline), ...(holes.length && { holes: holes.map(on) }), from: -thickness, to: 0 }));
}
