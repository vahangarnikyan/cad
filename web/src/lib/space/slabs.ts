import type { Floor, Project } from '../../types';
import { footprint } from '../areas';
import { DEFAULT_SLAB } from '../floors';
import { effectiveScale } from '../wiring';
import { toMeters, type Prism } from './place';

/** What a floor stands on: everything within the outer faces of its walls. Its top is the finished level. */
export function slabPrisms(project: Project, floor: Floor): Prism[] {
  const thickness = project.settings.slabThickness ?? DEFAULT_SLAB;
  if (thickness <= 0) return [];
  const scale = effectiveScale(floor);
  return footprint({ walls: floor.design.walls }).map((outline) => ({ outline: outline.map((p) => toMeters(p, scale)), from: -thickness, to: 0 }));
}
