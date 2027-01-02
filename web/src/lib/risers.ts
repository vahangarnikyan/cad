import type { El, Floor, FloorDesign, Project, Pt, Wire, WiringSettings } from '../types';
import { floorElevation } from './floors';
import { dist } from './geometry';
import { cableCores } from './switches';
import { byId, cableType, effectiveScale, generatorWire, needsSupply, routeHeight, setSource } from './wiring';

const has = (f: Floor, kind: El['kind']) => f.design.elements.some((e) => e.kind === kind);
export const risersOf = (design: FloorDesign) => design.elements.filter((e) => e.kind === 'riser');

// ---- lining floors up
/** The floor the others are lined up with. */
export const groundFloor = (project: Project) => project.floors.find((f) => f.id === project.settings.groundFloor) ?? project.floors[0];

/** A point that lies in the same place on both floors, on each of them; null when nothing says so. */
function common(a: Floor, b: Floor): [Pt, Pt] | null {
  if (a.design.anchor && b.design.anchor) return [a.design.anchor, b.design.anchor];
  // One was started as a copy of the other: they still have wall points in common.
  const [sa, sb] = [effectiveScale(a), effectiveScale(b)];
  if (Math.abs(sa - sb) > 1e-9 * sa) return null;
  const key = (p: Pt) => p.x.toFixed(3) + ' ' + p.y.toFixed(3);
  const points = new Set(a.design.walls.flatMap((w) => w.points.map(key)));
  const same = new Map(b.design.walls.flatMap((w) => w.points.filter((p) => points.has(key(p))).map((p) => [key(p), p] as const)));
  const [first] = same.values();
  return same.size >= 3 ? [first, first] : null;
}
export const linedUp = (a: Floor, b: Floor) => a === b || a.id === b.id || !!common(a, b);

/** How one floor lies on another: scaled by k, then moved by x, y. A guess while the two are not lined up. */
export function placement(from: Floor, to: Floor) {
  const k = effectiveScale(from) / effectiveScale(to);
  const corner = (f: Floor): Pt | null => {
    const pts = f.design.walls.flatMap((w) => w.points);
    return pts.length ? { x: Math.min(...pts.map((p) => p.x)), y: Math.min(...pts.map((p) => p.y)) } : null;
  };
  let pair = common(from, to);
  if (!pair) {
    const [a, b] = [corner(from), corner(to)];
    pair = a && b ? [a, b] : [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  }
  const [a, b] = pair;
  return { k, x: b.x - a.x * k, y: b.y - a.y * k };
}
/** Turns a point of one floor into the same place on another. */
export function between(from: Floor, to: Floor) {
  const { k, x, y } = placement(from, to);
  return (p: Pt): Pt => ({ x: x + p.x * k, y: y + p.y * k });
}

// ---- keeping the risers of all floors the same
/** The risers of one floor as they belong on another. */
export function mapRisers(from: Floor, to: Floor): El[] {
  const at = between(from, to);
  return risersOf(from.design).map((r) => ({ ...r, ...at(r) }));
}
/** Gives a design exactly these risers. Cables to one that is gone are removed. Returns whether anything changed. */
export function putRisers(design: FloorDesign, risers: El[]): boolean {
  let changed = false;
  for (const r of risers) {
    const el = byId(design, r.id);
    if (!el) design.elements.push({ ...r });
    else if (dist(el, r) > 1e-6 || el.label !== r.label) Object.assign(el, { x: r.x, y: r.y, label: r.label });
    else continue;
    changed = true;
  }
  const gone = new Set(risersOf(design).filter((e) => !risers.some((r) => r.id === e.id)).map((e) => e.id));
  if (!gone.size) return changed;
  design.elements = design.elements.filter((e) => !gone.has(e.id));
  design.wires = design.wires.filter((w) => !gone.has(w.to));
  return true;
}

// ---- what feeds a cable that goes to a riser
/** The floor whose main box feeds the other floors: one with a power entry, else the one nearest to the ground floor. */
export function supplyFloor(project: Project): Floor | null {
  const ground = groundFloor(project)?.idx ?? 0;
  const rank = (f: Floor) => (has(f, 'power_entry') ? 0 : 1e6) + Math.abs(f.idx - ground) * 10 + (f.idx < ground ? 0 : 1);
  return project.floors.filter((f) => has(f, 'main_box')).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export interface Source {
  floor: Floor;
  el: El;
}
/**
 * What feeds el when its cable goes to the given riser: the main box of the supply floor or, for that box itself, a power entry
 * elsewhere. generator: for the other cable of a main box, a generator elsewhere.
 */
export function sourceThrough(project: Project, floor: Floor, el: El, riserId: string, generator = false): Source | null {
  if (!needsSupply(el) || (generator && el.kind !== 'main_box')) return null;
  const supply = supplyFloor(project);
  if (!supply) return null;
  const kind = generator ? 'generator' : supply.id !== floor.id ? 'main_box' : el.kind === 'main_box' ? 'power_entry' : null;
  if (!kind) return null;
  const floors = kind === 'main_box' ? [supply] : project.floors.filter((f) => f.id !== floor.id && has(f, kind)).sort((a, b) => Math.abs(a.idx - floor.idx) - Math.abs(b.idx - floor.idx));
  for (const f of floors) {
    const riser = byId(f.design, riserId);
    const found = riser && f.design.elements.filter((e) => e.kind === kind).sort((a, b) => dist(a, riser) - dist(b, riser))[0];
    if (found) return { floor: f, el: found };
  }
  return null;
}
/** For pickSource: the riser that gives the shortest way to a source on another floor. */
export const viaRiser = (project: Project, floor: Floor, generator = false) => (el: El): El | null => {
  let best: El | null = null;
  let shortest = Infinity;
  for (const riser of risersOf(floor.design)) {
    const src = sourceThrough(project, floor, el, riser.id, generator);
    if (!src) continue;
    const way = dist(el, riser) * effectiveScale(floor) + dist(byId(src.floor.design, riser.id)!, src.el) * effectiveScale(src.floor);
    if (way < shortest) [best, shortest] = [riser, way];
  }
  return best;
};

/** The generator that a main box has a cable from, on whichever floor it is. */
export function generatorOf(project: Project, floor: Floor, box: El): Source | null {
  const wire = generatorWire(floor.design, box.id);
  const to = wire && byId(floor.design, wire.to);
  if (!to) return null;
  return to.kind === 'riser' ? sourceThrough(project, floor, box, to.id, true) : { floor, el: to };
}
/** The main boxes that have a cable from a generator. */
export const boxesOn = (project: Project, generatorId: string): Source[] =>
  project.floors.flatMap((floor) => floor.design.elements.filter((e) => e.kind === 'main_box' && generatorOf(project, floor, e)?.el.id === generatorId).map((el) => ({ floor, el })));
/**
 * Gives every generator without a cable the closest main box that has no generator yet: on its own floor, else through a riser.
 * Returns the ids of the floors that got a cable.
 */
export function connectGenerators(project: Project): string[] {
  const changed: string[] = [];
  const free = (f: Floor) => f.design.elements.filter((e) => e.kind === 'main_box' && !generatorWire(f.design, e.id));
  for (const home of project.floors) {
    for (const generator of home.design.elements.filter((e) => e.kind === 'generator')) {
      if (boxesOn(project, generator.id).length) continue;
      const [near] = free(home).sort((a, b) => dist(a, generator) - dist(b, generator));
      if (near) {
        setSource(home.design, near.id, generator.id);
        changed.push(home.id);
        continue;
      }
      const away = project.floors.filter((f) => f !== home).sort((a, b) => Math.abs(a.idx - home.idx) - Math.abs(b.idx - home.idx));
      for (const f of away) {
        const way = free(f).map((box) => ({ box, riser: viaRiser(project, f, true)(box) })).find(({ box, riser }) => riser && sourceThrough(project, f, box, riser.id, true)?.el.id === generator.id);
        if (!way) continue;
        setSource(f.design, way.box.id, way.riser!.id, true);
        changed.push(f.id);
        break;
      }
    }
  }
  return [...new Set(changed)];
}

/**
 * A floor's design with the cables through risers worked out: its own ones know where they end, and those that come
 * from other floors to a source on this one are added, from the riser on. Drawing, lengths and totals all use this.
 */
export function wiredDesign(project: Project, floor: Floor, settings: WiringSettings): FloorDesign {
  const level = (f: Floor) => floorElevation(project, f) + routeHeight(settings, f);
  const design = floor.design;
  const risers = new Set(risersOf(design).map((r) => r.id));
  if (!risers.size) return design;
  const wires = design.wires.map((w): Wire => {
    const el = risers.has(w.to) && byId(design, w.from);
    if (!el) return w;
    const src = sourceThrough(project, floor, el, w.to, w.kind === 'generator');
    const type = cableType(design, w);
    return { ...w, through: src ? { type, z: level(src.floor) - floorElevation(project, floor) } : { type, open: true } };
  });
  for (const f of project.floors) {
    if (f.id === floor.id) continue;
    for (const w of f.design.wires) {
      const el = risers.has(w.to) && byId(f.design, w.from);
      const src = el && sourceThrough(project, f, el, w.to, w.kind === 'generator');
      if (!src || src.floor.id !== floor.id) continue;
      const leg: Wire = { id: w.id + ':leg', from: w.to, to: src.el.id, kind: w.kind, waypoints: [], through: { type: cableType(f.design, w), cores: cableCores(f.design, w, settings), leg: { floor: f.id, wire: w.id } } };
      if (w.cut != null) leg.cut = w.cut;
      wires.push(leg);
    }
  }
  return { ...design, wires };
}
