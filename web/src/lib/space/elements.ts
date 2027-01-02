import type { El, ElKind, Floor, FloorDesign, WiringSettings } from '../../types';
import { levelsOf } from '../ceilings';
import { isFree, isWireOut, socketCount } from '../elements';
import { DEFAULT_SLAB } from '../floors';
import { BOX } from '../hatches';
import { effectiveScale, elementColor, elementHeight } from '../wiring';
import { toMeters, type Solid, type SpaceLayer } from './place';

export const LAYER_OF: Record<ElKind, SpaceLayer> = {
  socket: 'sockets',
  light: 'lights',
  fan: 'fans',
  switch: 'switches',
  local_box: 'boxes',
  main_box: 'boxes',
  power_entry: 'boxes',
  generator: 'boxes',
  riser: 'boxes',
  roller_motor: 'motors',
};

/** Out of the wall, along it, and up, in meters. */
const SIZE: Record<Exclude<ElKind, 'riser'>, Solid['size']> = {
  socket: [0.03, 0.09, 0.09],
  switch: [0.03, 0.09, 0.09],
  light: [0.3, 0.3, 0.05],
  fan: [0.06, 0.2, 0.2],
  local_box: [BOX.side, BOX.side, BOX.high],
  main_box: [0.12, 0.4, 0.6],
  power_entry: [0.12, 0.3, 0.4],
  generator: [0.12, 0.3, 0.4],
  roller_motor: [0.16, 0.16, 0.16],
};
const WIRE_OUT: Solid['size'] = [0.04, 0.07, 0.07];
/** Sockets in one frame are this far apart. */
const NEXT_SOCKET = 0.071;
const PIPE = 0.1;

/** Out of the wall, along it, and up, in meters. */
export function bodySize(el: El): Solid['size'] {
  if (el.kind === 'riser') return [PIPE, PIPE, 0];
  const [out, wide, high] = isWireOut(el) ? WIRE_OUT : SIZE[el.kind];
  return [out, wide + (socketCount(el) - 1) * NEXT_SOCKET, high];
}

/** design: as wiredDesign gives it. color: what an element has on the plan. size: enlarges everything, 1 is about life-size. */
export function elementSolids(floor: Floor, design: FloorDesign, settings: WiringSettings, size = 1, slab = DEFAULT_SLAB): Solid[] {
  const scale = effectiveScale(floor);
  const levels = levelsOf(floor);
  return design.elements.map((el): Solid => {
    const angle = (el.rot * Math.PI) / 180;
    const at = toMeters(el, scale);
    const common = { layer: LAYER_OF[el.kind], color: elementColor(el, design, settings) };
    if (el.kind === 'riser') return { ...common, shape: 'cylinder', ...at, z: (floor.ceiling_height - slab) / 2, angle: 0, size: [PIPE * size, PIPE * size, floor.ceiling_height + slab] };
    const [out, wide, high] = bodySize(el).map((v) => v * size);
    const height = elementHeight(el, settings, floor, levels);
    // Hangs from its height; everything on a wall has its middle there.
    if (isFree(el)) return { ...common, shape: 'cylinder', ...at, z: height - high / 2, angle: 0, size: [out, wide, high] };
    return {
      ...common,
      shape: el.kind === 'fan' || isWireOut(el) ? 'disc' : 'box',
      x: at.x + (Math.cos(angle) * out) / 2,
      y: at.y + (Math.sin(angle) * out) / 2,
      z: height,
      angle,
      size: [out, wide, high],
    };
  });
}
