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
  const cases: [ElKind, SwitchRole?][] = [['socket'], ['light'], ['fan'], ['switch'], ['switch', 'two_way'], ['switch', 'intermediate'], ['local_box'], ['main_box'], ['riser'], ['roller_motor'], ['power_entry']];
  it.each(cases)('runs at the same distance all around: %s %s', async (kind, role) => {
    const el = { id: 'e', kind, x: 70, y: 30, rot: 90 } as El;
    const html = await renderToString(createSSRApp(ElementSymbol, { el, role, size: 10, color: 'red', ring: 'sel', gap: 5 }));
    // Groups inside the symbol have their own origin, and hold only what is drawn inside its outline.
    const [ring, hit, ...drawn] = html.replace(/(?<!^)<g .*?<\/g>/gs, '').match(/<(rect|circle|line|path)[^>]*>/g)!;
    expect(ring).toContain('ring sel');
    const symbol = around(boxes(drawn.join('')));
    expect(boxes(hit)[0].every((v, i) => Math.abs(v - symbol[i]) < 0.01)).toBe(true);
    boxes(ring)[0].forEach((v, i) => expect(v).toBeCloseTo(symbol[i] + (i < 2 ? -0.5 : 0.5), 1));
  });
});
