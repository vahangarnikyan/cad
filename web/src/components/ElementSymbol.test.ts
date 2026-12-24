import { describe, expect, it } from 'vitest';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import type { SwitchRole } from '../lib/switches';
import type { El, ElKind } from '../types';
import ElementSymbol from './ElementSymbol.vue';

type Box = [left: number, top: number, right: number, bottom: number];
const around = (boxes: Box[]) => [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...boxes.map((b) => b[i])));

/** The bounds of every shape in the markup, leaving out what is drawn inside others (arcs, glyphs, blades). */
function boxes(html: string): Box[] {
  return [...html.matchAll(/<(rect|circle|line|path)([^>]*)>/g)].flatMap(([, tag, rest]): Box[] => {
    const n = (name: string) => Number(rest.match(new RegExp('\\s' + name + '="([^"]*)"'))?.[1] ?? 0);
    if (tag === 'rect') return [[n('x'), n('y'), n('x') + n('width'), n('y') + n('height')]];
    if (tag === 'circle') return [[n('cx') - n('r'), n('cy') - n('r'), n('cx') + n('r'), n('cy') + n('r')]];
    if (tag === 'line') return [[Math.min(n('x1'), n('x2')), Math.min(n('y1'), n('y2')), Math.max(n('x1'), n('x2')), Math.max(n('y1'), n('y2'))]];
    const d = rest.match(/\sd="([^"]*)"/)![1];
    if (/[^MLZ\d\s.,-]/.test(d) || rest.includes('transform')) return [];
    return [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(([, x, y]): Box => [+x, +y, +x, +y]);
  });
}

describe('symbol highlight', () => {
  const cases: [ElKind, (SwitchRole | 'wire_out')?][] = [['socket'], ['socket', 'wire_out'], ['light', 'wire_out'], ['light'], ['fan'], ['switch'], ['switch', 'two_way'], ['switch', 'intermediate'], ['local_box'], ['main_box'], ['riser'], ['roller_motor'], ['power_entry']];
  it.each(cases)('runs at the same distance all around: %s %s', async (kind, sort) => {
    const role = sort === 'wire_out' ? undefined : sort;
    const el = { id: 'e', kind, x: 70, y: 30, rot: 90, wireOut: sort === 'wire_out' } as El;
    const html = await renderToString(createSSRApp(ElementSymbol, { el, role, size: 10, color: 'red', ring: 'sel', gap: 5 }));
    // Groups inside the symbol have their own origin, and hold only what is drawn inside its outline.
    const [ring, hit, ...drawn] = html.replace(/(?<!^)<g .*?<\/g>/gs, '').match(/<(rect|circle|line|path)[^>]*>/g)!;
    expect(ring).toContain('ring sel');
    const symbol = around(boxes(drawn.join('')));
    expect(boxes(hit)[0].every((v, i) => Math.abs(v - symbol[i]) < 0.01)).toBe(true);
    boxes(ring)[0].forEach((v, i) => expect(v).toBeCloseTo(symbol[i] + (i < 2 ? -0.5 : 0.5), 1));
  });
});

describe('number of sockets', () => {
  const draw = (count: number | undefined, rot: number) => renderToString(createSSRApp(ElementSymbol, { el: { id: 'e', kind: 'socket', x: 70, y: 30, rot, count } as El, size: 10, color: 'red', ring: 'sel', gap: 5 }));
  it('is not shown for a single one', async () => {
    expect(await draw(undefined, 0)).not.toContain('<text');
    expect(await draw(1, 0)).not.toContain('<text');
  });
  it('is not shown for a wire-out, which turns with its wall also for a light', async () => {
    for (const kind of ['socket', 'light']) {
      const html = await renderToString(createSSRApp(ElementSymbol, { el: { id: 'e', kind, x: 70, y: 30, rot: 90, count: 3, wireOut: true } as El, size: 10, color: 'red' }));
      expect(html).not.toContain('<text');
      expect(html).toContain('rotate(90)');
    }
  });
  it.each([0, 45, 90, 180, 270].flatMap((rot) => [2, 10].map((count) => [count, rot])))('%s is upright, clear of the symbol and inside the highlight at %s degrees', async (count, rot) => {
    const html = await draw(count, rot);
    expect(html).toMatch(new RegExp(`<text[^>]*>${count}</text>`));
    const [, x, y, turn] = html.match(/translate\(([\d.-]+) ([\d.-]+)\) rotate\(([\d.-]+)\)"[^>]*><text/)!.map(Number);
    expect(turn + rot).toBe(0);
    // The corners of the number, about as large as it is drawn, in the turned symbol.
    const [w, h] = [count > 9 ? 0.11 : 0.055, 0.073];
    const a = (-rot * Math.PI) / 180;
    const [dx, dy] = [w * Math.abs(Math.cos(a)) + h * Math.abs(Math.sin(a)), w * Math.abs(Math.sin(a)) + h * Math.abs(Math.cos(a))];
    expect(y - dy).toBeGreaterThan(0);
    expect(x - dx).toBeGreaterThan(0);
    const [ring, hit] = boxes(html);
    expect(ring[0]).toBeLessThan(hit[0]);
    expect(x + dx).toBeLessThan(ring[2]);
    expect(y + dy).toBeLessThan(ring[3]);
  });
});
