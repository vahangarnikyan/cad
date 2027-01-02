import type { PanelSetup } from '../types';
import { RANGES } from './enclosures';
import { deviceName, modulesOf, type Busbar, type Device } from './panel';

/** One line of the parts list of a main box. */
export interface Part {
  part: string;
  spec: string;
  count: number;
  /** What it is for; empty when that is clear. */
  use: string;
}

/** Everything to buy for a main box, also what does not fit in it. Parts that are the same share a line. generator: a cable from one comes in. */
export function partsOf(devices: Device[], setup: PanelSetup, buses: Busbar[] = [], generator = false): Part[] {
  const parts: Part[] = [];
  const add = (part: string, spec: string, use = '', count = 1) => {
    const same = parts.find((p) => p.part === part && p.spec === spec);
    if (!same) return void parts.push({ part, spec, count, use });
    same.count += count;
    if (use) same.use += `, ${use}`;
  };
  const range = RANGES.find((r) => r.id === setup.range);
  add('Enclosure', `${range ? `${range.maker} ${range.name}, ` : ''}${setup.rows} × ${setup.cols} modules`);

  const of = (kind: Device['kind']) => devices.filter((d) => d.kind === kind);
  const breakers = of('breaker');
  for (const d of of('main')) add('Main breaker', `2-pole, ${d.rating} A`);
  for (const d of of('block')) add('Distribution block', `1-pole, ${d.rating} A, at least ${d.outputs} outputs`, d.pole);
  for (const d of of('transfer')) add('Changeover switch', `2-pole, ${d.rating} A, ${d.auto ? 'automatic' : 'manual (I-0-II)'}`, 'utility / generator');
  for (const d of of('isolator')) add('Isolator', `2-pole, ${d.rating} A`, deviceName(d));
  for (const d of of('rcd')) add('RCD', `2-pole, ${d.rating} A, 30 mA, type A`, deviceName(d));
  for (const d of [...breakers].sort((a, b) => b.rating - a.rating)) add('Circuit breaker', `1-pole, ${d.rating} A`, deviceName(d));

  for (const b of [...buses].sort((x, y) => y.poles - x.poles || y.width - x.width)) {
    const source = devices.find((d) => d.kind !== 'breaker' && d.id === b.devices[0].feeder);
    add('Busbar', `${b.poles}-pole, ${b.width} modules, at least ${b.rating} A`, `${b.devices.length} ${b.poles === 2 ? 'RCDs' : 'breakers'}${source ? ` behind ${deviceName(source)}` : ''}`);
  }
  // As in the wiring: a neutral bar for each device that feeds breakers itself, with one more terminal for its own wire.
  // The first one is for breakers right behind the main breaker, or the supply cable in a box without one. Those on distribution blocks use the one for neutral.
  const bars = [undefined, ...of('transfer'), ...of('isolator'), ...of('rcd')]
    .map((f) => ({ name: f ? deviceName(f) : 'without isolator', wires: breakers.filter((b) => b.feeder === f?.id).length }))
    .filter((b) => b.wires);
  for (const b of bars.sort((x, y) => y.wires - x.wires)) add('Neutral bar', `at least ${b.wires + 1} terminals`, b.name);
  if (breakers.length) add('Earth bar', `at least ${breakers.length + (generator ? 2 : 1)} terminals`);
  const free = setup.rows * setup.cols - modulesOf(devices);
  if (free > 0) add('Blank cover', '1 module', 'free places', free);
  return parts;
}

/** As a table that spreadsheets and most messengers take over from the clipboard. */
export const partsText = (parts: Part[]) => [['Part', 'Type', 'Qty', 'For'], ...parts.map((p) => [p.part, p.spec, String(p.count), p.use])].map((r) => r.map((c) => c.replace(/\s+/g, ' ')).join('\t')).join('\n');
