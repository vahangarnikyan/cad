import { describe, expect, it } from 'vitest';
import type { El, ElKind, Pt } from '../types';
import { spreadCables } from './lanes';
import { attachEnds, portOf, type Cable } from './ports';

const SIZE = 20;
const el = (id: string, x: number, y: number, kind: ElKind = 'light', rot = 0): El => ({ id, kind, x, y, rot });
/** A cable between two elements over the given corners. */
const cable = (id: string, from: El, to: El, via: number[][] = [], width = 3): Cable => ({
  id, from, to, width, pts: [{ x: from.x, y: from.y }, ...via.map(([x, y]) => ({ x, y })), { x: to.x, y: to.y }],
});
const draw = (cables: Cable[], { upp = 1, gap = 2, size = SIZE } = {}) => spreadCables(attachEnds(cables, size, upp, gap), upp, gap);
const flat = (pts: Pt[]) => pts.map((p) => [+p.x.toFixed(2) + 0, +p.y.toFixed(2) + 0]);
/** Where a drawn cable crosses the vertical line at x. */
const yAt = (pts: Pt[], x: number) => pts.find((p, i) => i && Math.min(p.x, pts[i - 1].x) < x && Math.max(p.x, pts[i - 1].x) > x)!.y;
const sorted = (v: number[]) => [...v].sort((a, b) => a - b);

/**
 * The spaces, in pixels, between the edges of parallel pieces. entry: one of them is a cable's last bit into a symbol.
 * Where cables of one port go into it together is left out.
 */
function gaps(cables: Cable[], opts: { upp?: number; gap?: number; size?: number } = {}) {
  const { upp = 1, gap = 2 } = opts;
  const drawn = draw(cables, opts);
  const segs = cables.flatMap((c) => {
    const pts = drawn.get(c.id)!.map((p) => ({ x: p.x / upp, y: p.y / upp }));
    return pts.slice(1).map((b, i) => ({ a: pts[i], b, w: c.width, id: c.id, entry: !i || i === pts.length - 2, ports: [pts[0], pts[pts.length - 1]] }));
  });
  const found: { gap: number; entry: boolean }[] = [];
  segs.forEach((s, i) => {
    const l = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
    if (l < 0.5) return;
    const d = { x: (s.b.x - s.a.x) / l, y: (s.b.y - s.a.y) / l };
    for (const q of segs.slice(i + 1)) {
      const m = Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y);
      if (q.id === s.id || m < 0.5 || Math.abs((d.x * (q.b.y - q.a.y) - d.y * (q.b.x - q.a.x)) / m) > 0.02) continue;
      const t = (p: Pt) => (p.x - s.a.x) * d.x + (p.y - s.a.y) * d.y;
      const off = (p: Pt) => Math.abs((p.y - s.a.y) * d.x - (p.x - s.a.x) * d.y);
      const lo = Math.max(0, Math.min(t(q.a), t(q.b)));
      const hi = Math.min(l, Math.max(t(q.a), t(q.b)));
      if (hi - lo < 0.6) continue;
      const common = s.ports.filter((p) => q.ports.some((r) => Math.hypot(p.x - r.x, p.y - r.y) < 0.01));
      if (common.some((p) => off(p) < 0.01 && Math.max(Math.abs(lo - t(p)), Math.abs(hi - t(p))) < 7 + cables.length * (10 + gap))) continue;
      found.push({ gap: Math.min(off(q.a), off(q.b)) - (s.w + q.w) / 2, entry: s.entry || q.entry });
    }
  });
  return found;
}
const smallestGap = (...args: Parameters<typeof gaps>) => Math.min(...gaps(...args).map((g) => g.gap));

describe('portOf', () => {
  const at = (e: El, x: number, y: number) => {
    const p = portOf(e, 100, { x, y });
    return flat([p.at, p.out]);
  };
  it('is the center of the edge a cable comes from', () => {
    const box = el('b', 0, 0, 'local_box');
    expect(at(box, 0, -1)).toEqual([[36, -36], [0, -1]]);
    expect(at(box, 0, 1)).toEqual([[36, 36], [0, 1]]);
    expect(at(box, 1, 0)).toEqual([[72, 0], [1, 0]]);
    expect(at(box, -1, 0)).toEqual([[0, 0], [-1, 0]]);
    expect(at(el('l', 0, 0, 'light', 90), 0, 1)).toEqual([[0, 12], [0, 1]]);
  });
  it('turns with the symbol', () => {
    expect(at(el('b', 10, 20, 'main_box', 90), 1, 0)).toEqual([[90, 50], [1, 0]]);
    expect(at(el('b', 0, 0, 'local_box', 180), 0, 1)).toEqual([[-36, 36], [0, 1]]);
  });
  it('is on the circle of a wire-out, whether for power or a light', () => {
    for (const kind of ['socket', 'light'] as const) {
      const e: El = { ...el('w', 0, 0, kind, 90), wireOut: true };
      expect(at(e, 0, 1)).toEqual([[0, 20], [0, 1]]);
      expect(at(e, 1, 0)).toEqual([[10, 10], [1, 0]]);
      expect(portOf(e, 100, { x: 1, y: 0 }).flush).toBe(false);
    }
  });
  it('is on the wall for a socket reached along the wall', () => {
    const s = el('s', 0, 0, 'socket');
    expect(at(s, 0, 1)[0]).toEqual([0, 0]);
    expect(at(s, 1, 0)[0]).toEqual([12.5, 0]);
  });
});

describe('cables', () => {
  it('stay on their route when alone', () => {
    const out = draw([cable('a', el('1', 0, 0), el('2', 200, 150), [[100, 0], [200, 0]])]);
    expect(flat(out.get('a')!)).toEqual([[2.4, 0], [200, 0], [200, 147.6]]);
  });
  it('turn a corner in front of an edge that is not on their route', () => {
    const out = draw([cable('a', el('s', 0, 0, 'socket'), el('b', 0, 200, 'local_box'))]);
    const top = 200 - 0.36 * SIZE;
    expect(flat(out.get('a')!)).toEqual([[0, 0], [0, top]]);
  });
  it('leave a cable beside a bundle on its own route when there is room', () => {
    // Eight cables on one line, 35 wide together, and two lights 30 beside it.
    const c = Array.from({ length: 8 }, (_, i) => cable('c' + i, el('a' + i, 0, 0), el('b' + i, 0, 600)));
    const out = draw([...c, cable('next', el('l', 30, 200), el('k', 30, 400))]);
    expect(flat(out.get('next')!)).toEqual([[30, 202.4], [30, 397.6]]);
  });
  it('lie side by side at any width, gap and zoom, centered on their route', () => {
    for (const upp of [0.1, 1, 7]) {
      for (const gap of [0, 2, 5, 20]) {
        const [p, q] = [el('1', 0, 0), el('2', 1000 * upp, 0)];
        const out = draw([cable('a', p, q, [], 3), cable('b', p, q, [], 8)], { upp, gap, size: SIZE * upp });
        const [a, b] = ['a', 'b'].map((id) => yAt(out.get(id)!, 500 * upp) / upp);
        expect(Math.abs(a - b)).toBeCloseTo(5.5 + gap);
        expect(a + b).toBeCloseTo(0);
      }
    }
  });
  it('are kept apart when close or almost parallel', () => {
    const a = cable('a', el('1', 0, 0), el('2', 600, 0));
    expect(smallestGap([a, cable('b', el('3', 100, 2), el('4', 500, 2))])).toBeGreaterThan(1.9);
    expect(smallestGap([a, cable('b', el('3', 100, 0), el('4', 500, 4))])).toBeGreaterThan(1.9);
  });
  it('lie on the side where they turn off, with right-angled corners', () => {
    const from = el('1', 0, 0);
    const out = draw([cable('down', from, el('2', 200, 200), [[200, 0]]), cable('up', from, el('3', 200, -200), [[200, 0]]), cable('on', from, el('4', 400, 0))]);
    expect(['down', 'up', 'on'].map((id) => yAt(out.get(id)!, 120))).toEqual([5, -5, 0].map((y) => expect.closeTo(y)));
    for (const pts of out.values()) pts.forEach((p, i) => i && expect(Math.min(Math.abs(p.x - pts[i - 1].x), Math.abs(p.y - pts[i - 1].y))).toBeLessThan(0.01));
  });
  it('end exactly at the edge center of a symbol when shifted, the outer ones turning last', () => {
    const [from, to] = [el('b', 0, 0), el('m', 0, 600)];
    const c = Array.from({ length: 5 }, (_, i) => cable('c' + i, from, to));
    const out = draw(c);
    for (const { id } of c) {
      const pts = flat(out.get(id)!);
      expect(pts[0]).toEqual([0, 2.4]);
      expect(pts.at(-1)).toEqual([0, 597.6]);
    }
    expect(smallestGap(c)).toBeGreaterThan(1.9);
  });
  it('run straight on to the edge of a box, side by side', () => {
    const box = el('m', 0, 600, 'main_box', 270);
    const c = Array.from({ length: 5 }, (_, i) => cable('c' + i, el('l' + i, -400 + i * 200, 0), box, [[-400 + i * 200, 300], [0, 300]]));
    const out = draw(c);
    const ends = c.map(({ id }) => flat(out.get(id)!).slice(-2));
    for (const [a, b] of ends) expect([a[0], b[1]]).toEqual([b[0], 588]);
    const xs = sorted(ends.map(([, b]) => b[0]));
    expect(xs).toEqual([-10, -5, 0, 5, 10].map((x) => expect.closeTo(x)));
  });
  it('fit onto the edge if they can, and otherwise turn into the side of the box', () => {
    const box = el('b', 0, 600, 'local_box', 270);
    const go = (count: number) => {
      const c = Array.from({ length: count }, (_, i) => cable('c' + i, el('l' + i, (i - count / 2) * 100, 0), box, [[(i - count / 2) * 100, 300], [6, 300], [6, 600]]));
      const out = draw(c);
      expect(smallestGap(c)).toBeGreaterThan(-3);
      return c.map(({ id }) => flat(out.get(id)!).at(-1)!);
    };
    // The box reaches from -7.2 to 7.2, and from 600 up to 585.6.
    for (const [x, y] of go(2)) expect([Math.abs(x) <= 7.2, y]).toEqual([true, 585.6]);
    const many = go(7);
    expect(many.filter(([, y]) => y === 585.6).length).toBeGreaterThan(1);
    for (const [x, y] of many) if (y !== 585.6) expect([Math.abs(x), y > 585.6 && y < 600]).toEqual([7.2, true]);
  });
  it('pass a symbol without touching the cable that ends there', () => {
    const box = el('b', 0, 0, 'light');
    const c = [200, 400, 600].map((x) => cable('c' + x, el('l' + x, x, 0), box));
    expect(smallestGap(c)).toBeGreaterThan(1.9);
  });
  it('go straight between symbols that are too close for a corner', () => {
    const out = draw([cable('a', el('1', 0, 0), el('2', 7.6, 0))]);
    expect(flat(out.get('a')!)).toEqual([[2.4, 0], [5.2, 0]]);
  });
  it('never overlap when parallel and always end on an edge, whatever the layout', () => {
    // A small box is narrower than the bundles it takes: then there is too little room next to each other in its side.
    for (const [size, share] of [[SIZE, 0.1], [100, 0.005]]) {
      let seed = 7;
      const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
      const kinds: ElKind[] = ['socket', 'light', 'switch', 'local_box', 'main_box', 'power_entry'];
      const bad: string[] = [];
      let total = 0;
      let squeezed = 0;
      for (let n = 0; n < 400; n++) {
        const cells = sorted([...new Set(Array.from({ length: 6 + rnd(18) }, () => rnd(64)))]);
        const els = cells.map((c) => el('e' + c, (c % 8) * 200, Math.floor(c / 8) * 200, kinds[rnd(6)], rnd(4) * 90));
        const cables = els.slice(3).map((a, i) => {
          const b = els[rnd(3)];
          return cable('c' + i, a, b, a.x === b.x || a.y === b.y ? [] : [rnd(2) ? [b.x, a.y] : [a.x, b.y]], [1.5, 3, 4.5, 6][rnd(4)]);
        });
        total += cables.length;
        for (const g of gaps(cables, { size })) {
          if (!g.entry && g.gap < 1.9) bad.push(n + ': ' + g.gap.toFixed(2));
          // Next to a symbol that is almost in line with another one, there can be too little room to pass.
          if (g.entry && g.gap < 0) squeezed++;
        }
        const out = draw(cables, { size });
        for (const c of cables) {
          const pts = out.get(c.id)!;
          for (const [e, p] of [[c.from, pts[0]], [c.to, pts[pts.length - 1]]] as [El, Pt][]) {
            // A box: anywhere on its edge.
            const [w, h] = e.kind === 'local_box' ? [0.72, 0.36] : e.kind === 'main_box' ? [0.6, 0.8] : [0, 0];
            const a = (e.rot * Math.PI) / 180;
            const u = ((p.x - e.x) * Math.cos(a) + (p.y - e.y) * Math.sin(a)) / size;
            const v = ((p.y - e.y) * Math.cos(a) - (p.x - e.x) * Math.sin(a)) / size;
            const onEdge = w && u > -0.001 && u < w + 0.001 && Math.abs(v) < h + 0.001 && Math.min(u, w - u, h - Math.abs(v)) < 0.001;
            const ok = onEdge || [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([x, y]) => {
              const { at } = portOf(e, size, { x, y });
              return Math.hypot(at.x - p.x, at.y - p.y) < 0.01;
            });
            if (!ok) bad.push(n + ': ' + c.id + ' misses ' + e.kind);
          }
        }
      }
      expect(bad).toEqual([]);
      expect(squeezed / total).toBeLessThan(share);
    }
  });
});
