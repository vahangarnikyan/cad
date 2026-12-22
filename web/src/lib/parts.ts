import type { PanelSetup } from '../types';
import { RANGES } from './enclosures';
import { deviceName, modulesOf, type Device } from './panel';

/** One line of the parts list of a main box. */
export interface Part {
  part: string;
  spec: string;
  count: number;
  /** What it is for; empty when that is clear. */
  use: string;
}

/** Everything to buy for a main box, also what does not fit in it. Parts that are the same share a line. */
export function partsOf(devices: Device[], setup: PanelSetup): Part[] {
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
  const feeders = [...of('main'), ...of('isolator'), ...of('rcd')];
  for (const d of of('main')) add('Main breaker', `2-pole, ${d.rating} A`);
  for (const d of of('isolator')) add('Isolator', `2-pole, ${d.rating} A`, deviceName(d));
  for (const d of of('rcd')) add('RCD', `2-pole, ${d.rating} A, 30 mA, type A`, deviceName(d));
  for (const d of [...breakers].sort((a, b) => b.rating - a.rating)) add('Circuit breaker', `1-pole, ${d.rating} A`, deviceName(d));

  // As in the wiring: a neutral bar for each device that feeds breakers itself, with one more terminal for its own wire.
  const bars = feeders
    .map((f) => ({ name: f.kind === 'main' ? 'without isolator' : deviceName(f), wires: breakers.filter((b) => b.feeder === (f.kind === 'main' ? undefined : f.id)).length }))
    .filter((b) => b.wires);
  for (const b of bars.sort((x, y) => y.wires - x.wires)) add('Neutral bar', `at least ${b.wires + 1} terminals`, b.name);
  if (breakers.length) add('Earth bar', `at least ${breakers.length + 1} terminals`);
  const free = setup.rows * setup.cols - modulesOf(devices);
  if (free > 0) add('Blank cover', '1 module', 'free places', free);
  return parts;
}

/** As a table that spreadsheets and most messengers take over from the clipboard. */
export const partsText = (parts: Part[]) => [['Part', 'Type', 'Qty', 'For'], ...parts.map((p) => [p.part, p.spec, String(p.count), p.use])].map((r) => r.map((c) => c.replace(/\s+/g, ' ')).join('\t')).join('\n');
