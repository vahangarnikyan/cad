import type { El, FloorDesign, Wire, WiringSettings } from '../types';
import { dist } from './geometry';

/**
 * Lights (and fans) controlled from several places. Switches that control exactly the same ones work as one: the first and the
 * last of them are two-way switches, those in between intermediate ones. This follows from the links alone and is not saved.
 */
export type SwitchRole = 'single' | 'two_way' | 'intermediate';
export const ROLE_LABEL: Record<SwitchRole, string> = { single: 'Ordinary switch', two_way: 'Two-way switch', intermediate: 'Intermediate switch' };

const keyOf = (sw: El) => [...new Set(sw.controls ?? [])].sort().join();

/** Every set of switches with the same lights, each in the order in which their cable would run from one to the next. */
export function switchGroups(design: FloorDesign): El[][] {
  const groups = new Map<string, El[]>();
  for (const sw of design.elements) {
    if (sw.kind !== 'switch') continue;
    const key = keyOf(sw) || sw.id;
    groups.set(key, [...(groups.get(key) ?? []), sw]);
  }
  return [...groups.values()].map((g) => (g.length > 1 ? inOrder(design, g) : g));
}
export const groupOf = (design: FloorDesign, sw: El): El[] => {
  const key = keyOf(sw);
  const same = key ? design.elements.filter((e) => e.kind === 'switch' && keyOf(e) === key) : [sw];
  return same.length > 1 ? inOrder(design, same) : same;
};

/** The shortest way past all switches that ends near one of their lights. */
function inOrder(design: FloorDesign, group: El[]): El[] {
  const controls = group[0].controls!;
  // Lights fed from another of them get their switched current from there.
  const chained = new Set(design.wires.filter((w) => w.kind !== 'switch' && controls.includes(w.to)).map((w) => w.from));
  const lights = design.elements.filter((e) => controls.includes(e.id) && !chained.has(e.id));
  const toLight = (e: El) => Math.min(...lights.map((l) => dist(e, l)), Infinity);
  // Starting from the light, as the last switch is the one next to it. Beyond a few switches, always go to the nearest.
  let best: El[] = group;
  let shortest = Infinity;
  const visit = (way: El[], left: El[], length: number) => {
    if (length >= shortest) return;
    if (!left.length) {
      best = way;
      shortest = length;
      return;
    }
    const step = (e: El) => (way.length ? dist(way[way.length - 1], e) : lights.length ? toLight(e) : 0);
    const next = [...left].sort((a, b) => step(a) - step(b));
    for (const e of group.length > 7 ? next.slice(0, 1) : next) visit([...way, e], left.filter((x) => x !== e), length + step(e));
  };
  visit([], group, 0);
  return [...best].reverse();
}

export function switchRole(design: FloorDesign, sw: El): SwitchRole {
  const group = groupOf(design, sw);
  if (group.length < 2) return 'single';
  return group[0].id === sw.id || group[group.length - 1].id === sw.id ? 'two_way' : 'intermediate';
}

/** Switches that share some of their lights with another one, but not all: that cannot be wired. */
export function clashingSwitches(design: FloorDesign): El[] {
  const all = design.elements.filter((e) => e.kind === 'switch' && e.controls?.length);
  return all.filter((a) => all.some((b) => a !== b && keyOf(a) !== keyOf(b) && a.controls!.some((id) => b.controls!.includes(id))));
}

/**
 * The cables of a group, as pairs of ids. targets: the boxes and lights its switched current goes to.
 * With a box, every switch has its own cable to it. Without one, the cable goes from switch to switch and on to the light.
 */
export function groupRuns(group: El[], targets: El[]): [from: string, to: string][] {
  const last = group[group.length - 1];
  const total = (t: El) => group.reduce((sum, sw) => sum + dist(sw, t), 0);
  const hub = targets.filter((t) => t.kind === 'local_box').sort((a, b) => total(a) - total(b))[0];
  const runs: [string, string][] = hub ? group.map((sw) => [sw.id, hub.id]) : group.slice(1).map((sw, i) => [group[i].id, sw.id]);
  // The last switch passes the switched current on to whatever is elsewhere.
  for (const t of targets) if (t !== hub) runs.push([last.id, t.id]);
  return runs;
}

/** Conductors in a cable: phase, neutral and earth, or more between switches that work together. */
export function cableCores(design: FloorDesign, wire: Wire, settings: WiringSettings): number {
  if (wire.through?.cores) return wire.through.cores;
  if (wire.kind === 'fan') {
    // The constant phase and the switched one, unless the switch has its own cable to the fan.
    const timer = design.elements.find((e) => e.id === wire.from)?.timer;
    return timer && !design.wires.some((w) => w.kind === 'switch' && w.to === wire.from) ? 4 : 3;
  }
  if (wire.kind !== 'switch') return 3;
  const sw = design.elements.find((e) => e.id === wire.from);
  const group = sw ? groupOf(design, sw) : [];
  if (!sw || group.length < 2) return 3;
  // Between switches: two to change over, the phase and the earth.
  if (group.some((e) => e.id === wire.to)) return settings.switchCores.two_way;
  // The switched current going on from the last switch needs no more than usual.
  if (!design.wires.some((w) => w.kind === 'switch' && w.from === group[0].id && w.to === wire.to)) return 3;
  return settings.switchCores[switchRole(design, sw) === 'intermediate' ? 'intermediate' : 'two_way'];
}
