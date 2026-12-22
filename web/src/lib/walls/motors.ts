import type { El, FloorDesign, Opening, Wall } from '../../types';
import { uid } from '../geometry';
import { placeOpenings, type PlacedOpening } from './openings';

/** Whether the opening needs power. */
export const isAutomatic = (o: Opening) => o.type === 'roller' && !o.manual;

/** Where a door's motor sits: on the face of the wall, at one end of the opening. */
function motorSeat({ opening, seg, a, b }: PlacedOpening): Pick<El, 'x' | 'y' | 'rot'> {
  const len = Math.hypot(seg.b.x - seg.a.x, seg.b.y - seg.a.y) || 1;
  const side = opening.flipSide ? -1 : 1;
  const n = { x: (-(seg.b.y - seg.a.y) / len) * side, y: ((seg.b.x - seg.a.x) / len) * side };
  const end = opening.flipHinge ? b : a;
  return { x: end.x + (n.x * seg.thickness) / 2, y: end.y + (n.y * seg.thickness) / 2, rot: (Math.atan2(n.y, n.x) * 180) / Math.PI };
}

/**
 * Gives every automatic roller door its motor, puts all motors where their doors are, and removes those without a door,
 * with their cables. Returns the motors that are new and have no supply yet.
 */
export function syncMotors(design: FloorDesign): El[] {
  const doors = design.openings.filter(isAutomatic);
  if (!doors.length && !design.elements.some((e) => e.kind === 'roller_motor')) return [];
  const added: El[] = [];
  const kept = new Set<string>();
  for (const at of placeOpenings(doors, design.walls)) {
    const seat = motorSeat(at);
    const motor = design.elements.find((e) => e.kind === 'roller_motor' && e.opening === at.opening.id);
    if (motor) Object.assign(motor, seat);
    else added.push({ id: uid(), kind: 'roller_motor', opening: at.opening.id, ...seat });
    kept.add(at.opening.id);
  }
  const gone = new Set(design.elements.filter((e) => e.kind === 'roller_motor' && !kept.has(e.opening ?? '')).map((e) => e.id));
  if (gone.size) {
    design.elements = design.elements.filter((e) => !gone.has(e.id));
    design.wires = design.wires.filter((w) => !gone.has(w.from) && !gone.has(w.to));
  }
  design.elements.push(...added);
  return added.map((m) => design.elements.find((e) => e.id === m.id)!);
}

/** The door turned so that its motor is indoors, if only one side of the wall is. */
export function motorInside<T extends Omit<Opening, 'id'>>(opening: T, walls: Wall[], isInside: (motor: El) => boolean): T {
  const inside = (flipSide: boolean) => {
    const [at] = placeOpenings([{ ...opening, id: 'motor', flipSide }], walls);
    return !!at && isInside({ id: 'motor', kind: 'roller_motor', ...motorSeat(at) });
  };
  const [as, flipped] = [inside(false), inside(true)];
  return as === flipped ? opening : { ...opening, flipSide: flipped };
}
