import type { El, Floor, FloorDesign, Pt, Pt3, WiringSettings } from '../../types';
import { levelsOf } from '../ceilings';
import { isFree } from '../elements';
import { spreadCables } from '../lanes';
import { attachEnds } from '../ports';
import { surroundings, type Routes } from '../routing';
import { shapeOf } from '../symbols';
import { DIRECT_SOCKET_COLOR, byId, cableColor, cableCut, cableType, cableWidth, effectiveScale, isDirectCable, routeHeight, wirePath3D } from '../wiring';
import { bodySize } from './elements';

export interface SpaceCable {
  id: string;
  color: string;
  radius: number;
  path: Pt3[];
}

/** In meters, from a cable's width on the plan in pixels: a little thicker than life, to be seen from a distance. */
const radiusOf = (width: number) => 0.005 + width * 0.0015;
/** Cables are laid out by the rules of the plan, which count in pixels: here, one is this many meters. */
const PIXEL = 0.005;
/** Between cables that run side by side, in those pixels. */
const GAP = 3;
/** Size of the symbols that cables lead to, in meters: about that of the real boxes. */
const SYMBOL = 0.25;

/** Where a cable goes up or down: from its place at the symbol to the same place on the real thing, which is flatter. */
function onBody(q: Pt, el: El, scale: number): Pt {
  if (el.kind === 'riser') return el;
  if (isFree(el)) return q;
  const angle = (el.rot * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const [dx, dy] = [q.x - el.x, q.y - el.y];
  const symbol = shapeOf(el);
  const [out, wide] = bodySize(el);
  const x = (dx * cos + dy * sin) * Math.min(1, out / (symbol.w * SYMBOL));
  const half = wide / 2 / scale;
  const y = Math.min(half, Math.max(-half, dy * cos - dx * sin));
  return { x: el.x + x * cos - y * sin, y: el.y + x * sin + y * cos };
}

/**
 * The cables of a floor along their real way. Those that share a route run side by side at one height, as on the plan,
 * and end at their box. At a riser they go to its middle, to meet their other half on the next floor.
 * design: as wiredDesign gives it.
 */
export function spaceCables(floor: Floor, design: FloorDesign, settings: WiringSettings, routes: Routes): SpaceCable[] {
  const scale = effectiveScale(floor);
  const upp = PIXEL / scale;
  const levels = levelsOf(floor);
  const level = routeHeight(settings, floor, levels);
  const cables = design.wires.flatMap((wire) => {
    const from = byId(design, wire.from);
    const to = byId(design, wire.to);
    const path = wirePath3D(design, wire, settings, floor, routes, levels);
    if (!from || !to || !path.length) return [];
    const radius = radiusOf(cableWidth(cableCut(design, wire, settings)));
    return [{ id: wire.id, wire, from, to, path, radius, width: (2 * radius) / PIXEL, pts: path.map(({ x, y }) => ({ x, y })) }];
  });
  const lanes = spreadCables(attachEnds(cables, SYMBOL / scale, upp, GAP), upp, GAP, surroundings(design, settings, scale), settings.straightenBelow);
  return cables.map(({ id, wire, from, to, path, radius }) => {
    const lane = lanes.get(id)!;
    const flat = [onBody(lane[0], from, scale), ...lane, onBody(lane[lane.length - 1], to, scale)];
    const at = (q: Pt, z: number): Pt3 => ({ x: q.x * scale, y: q.y * scale, z });
    return {
      id,
      color: isDirectCable(design, wire) ? DIRECT_SOCKET_COLOR : cableColor(cableType(design, wire), settings),
      radius,
      path: [at(flat[0], path[0].z), ...flat.map((q) => at(q, level)), at(flat[flat.length - 1], path[path.length - 1].z)],
    };
  });
}
