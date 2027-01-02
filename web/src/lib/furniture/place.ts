import type { El, Furniture, FurnitureValues, Pt, Wall } from '../../types';
import { dist, projectOnSegment, segmentsCross } from '../geometry';
import type { Prism } from '../space/place';
import { wallSegments } from '../walls/model';
import { liftOf, type Look } from './index';
import { numberIn, valuesFor, type Pull } from './kit/model';
import { outlineOf, type Piece } from './kit/pieces';

/** Where furniture is on the plan. Places are in plan units, and sizes in meters; scale: meters per plan unit. */
export type Spot = Pick<Furniture, 'x' | 'y' | 'rot'>;

/** To the right as seen from in front of it, and to where its front is. */
export function axesAt(rot: number): { right: Pt; front: Pt } {
  const a = (rot * Math.PI) / 180;
  return { right: { x: Math.sin(a), y: -Math.cos(a) }, front: { x: Math.cos(a), y: Math.sin(a) } };
}
/** From its own meters to where that is, with so many of the units there in a meter. */
function putter({ x, y, rot }: Spot, unit: number) {
  const { right, front } = axesAt(rot);
  return (p: Pt): Pt => ({ x: x + (p.x * right.x + p.y * front.x) * unit, y: y + (p.x * right.y + p.y * front.y) * unit });
}
/** Its middle, from its anchor. */
const middleY = ({ model, values }: Look) => (model.anchor === 'back' ? model.size(values).depth / 2 : 0);
export const middleOf = (at: Spot, look: Look, scale: number): Pt => putter(at, 1 / scale)({ x: 0, y: middleY(look) });
/** The anchor of one that has its middle at p. */
export const fromMiddle = (p: Pt, rot: number, look: Look, scale: number): Spot => ({ ...putter({ ...p, rot }, 1 / scale)({ x: 0, y: -middleY(look) }), rot });
/** Turned around its middle. */
export const turned = (at: Spot, rot: number, look: Look, scale: number): Spot => fromMiddle(middleOf(at, look, scale), rot - 360 * Math.ceil((rot - 180) / 360), look, scale);
/** The corners of the space that it takes up. */
export function cornersOf(at: Spot, look: Look, scale: number): Pt[] {
  const { width, depth } = look.model.size(look.values);
  const m = middleY(look);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => putter(at, 1 / scale)({ x: (i * width) / 2, y: m + (j * depth) / 2 }));
}

/** All of it in meters, on the plan of its floor. ceiling: how high that is, for what goes up to it. */
export function piecesAt(item: Furniture, look: Look, scale: number, ceiling = 0): Piece[] {
  const put = putter({ x: item.x * scale, y: item.y * scale, rot: item.rot }, 1);
  const up = liftOf(item, look);
  const { model, values } = look;
  const rise = ceiling - up > model.size(values).height + 0.01 ? model.rise?.(values, ceiling - up) ?? [] : [];
  return [...model.parts(values), ...rise].map(({ rings, color, opacity, holes }) => ({ color, opacity, holes, rings: rings.map(({ outline, z }) => ({ outline: outline.map(put), z: z + up })) }));
}
/** What one bumps into, in meters. */
export const furniturePrisms = (item: Furniture, look: Look, scale: number, ceiling?: number): Prism[] =>
  piecesAt(item, look, scale, ceiling).map((p) => ({ outline: outlineOf(p), from: p.rings[0].z, to: p.rings[p.rings.length - 1].z }));

// ---- placing
/** Whether its back is on a wall, so that it goes along with that. */
export const hasBack = (look: Look) => look.model.anchor === 'back';
/** Its back is this close to a wall that it stands against, in meters. */
export const AGAINST = 0.02;

/**
 * Where it goes with its middle at p: out of the walls there, and with its sides on their faces when those are near. quarter: when given, its back turns to
 * the nearest wall, and then by so many quarters.
 */
export function snapFurniture(p: Pt, rot: number, look: Look, walls: Wall[], reach: number, scale: number, quarter?: number): Spot {
  const { width, depth } = look.model.size(look.values);
  const [w, d] = [width / scale, depth / scale];
  const near = (most: number) =>
    wallSegments(walls).flatMap((s) => {
      const long = dist(s.a, s.b);
      if (!long) return [];
      const gap = projectOnSegment(p, s.a, s.b).d - s.thickness / 2;
      if (gap > most) return [];
      const n = { x: -(s.b.y - s.a.y) / long, y: (s.b.x - s.a.x) / long };
      const across = (p.x - s.a.x) * n.x + (p.y - s.a.y) * n.y;
      const along = ((p.x - s.a.x) * (s.b.x - s.a.x) + (p.y - s.a.y) * (s.b.y - s.a.y)) / long;
      // Away from the wall, on the side where p is.
      const out = across < 0 ? { x: -n.x, y: -n.y } : n;
      return [{ out, gap, across: Math.abs(across), face: s.thickness / 2, beside: along >= 0 && along <= long }];
    }).sort((a, b) => a.gap - b.gap);
  if (quarter !== undefined) {
    // What hangs on a wall goes to the nearest one, however far away.
    const wall = (look.model.mounted ? near(Infinity) : reach > 0 ? near(d / 2 + 2 * reach) : []).find((x) => x.beside);
    rot = (wall && hasBack(look) ? (Math.atan2(wall.out.y, wall.out.x) * 180) / Math.PI : 90) + quarter * 90;
    if (wall && look.model.mounted && !quarter) p = { x: p.x + wall.out.x * (wall.face + d / 2 - wall.across), y: p.y + wall.out.y * (wall.face + d / 2 - wall.across) };
  }
  rot -= 360 * Math.ceil((rot - 180) / 360);
  if (reach > 0) {
    const { right, front } = axesAt(rot);
    const lines = near(Math.max(w, d) / 2 + reach)
      .map((x) => {
        const half = look.model.round ? w / 2 : (Math.abs(right.x * x.out.x + right.y * x.out.y) * w + Math.abs(front.x * x.out.x + front.y * x.out.y) * d) / 2;
        return { out: x.out, by: x.face + half - x.across, in: x.beside };
      })
      .filter((x) => Math.abs(x.by) < reach || (x.by > 0 && x.in))
      .sort((a, b) => Math.abs(a.by) - Math.abs(b.by));
    const first = lines[0];
    const second = first && lines.find((x) => Math.abs(x.out.x * first.out.y - x.out.y * first.out.x) > 0.3);
    if (first && second) {
      const det = first.out.x * second.out.y - first.out.y * second.out.x;
      p = { x: p.x + (first.by * second.out.y - second.by * first.out.y) / det, y: p.y + (second.by * first.out.x - first.by * second.out.x) / det };
    } else if (first) p = { x: p.x + first.out.x * first.by, y: p.y + first.out.y * first.by };
  }
  return fromMiddle(p, rot, look, scale);
}

// ---- turning
/** Close to one of these, in degrees, it turns to it. */
const [EVERY, CLOSE] = [45, 3];
/** What it is turned to when its front is pulled towards p: whole degrees. exact: also close to straight and diagonal. */
export function pullFront(was: Spot, look: Look, p: Pt, scale: number, exact: boolean): Spot {
  const mid = middleOf(was, look, scale);
  const angle = (Math.atan2(p.y - mid.y, p.x - mid.x) * 180) / Math.PI;
  const even = Math.round(angle / EVERY) * EVERY;
  return turned(was, !exact && Math.abs(angle - even) <= CLOSE ? even : Math.round(angle), look, scale);
}
/** Where one takes hold of it to turn it: this far before its front, in plan units. */
export const turnGrip = (at: Spot, look: Look, scale: number, away: number): { from: Pt; to: Pt } => {
  const put = putter(at, 1 / scale);
  const y = middleY(look) + look.model.size(look.values).depth / 2;
  return { from: put({ x: 0, y }), to: put({ x: 0, y: y + away * scale }) };
};

// ---- resizing
export type Side = 'left' | 'right' | 'front' | 'back';
/** The sides that can be dragged. What is against a wall stays there. */
export function gripsOf(at: Spot, look: Look, scale: number): { side: Side; at: Pt }[] {
  if (!look.model.pull) return [];
  const { width, depth } = look.model.size(look.values);
  const m = middleY(look);
  const put = putter(at, 1 / scale);
  const all: [Side, Pt][] = [['left', { x: -width / 2, y: m }], ['right', { x: width / 2, y: m }], ['front', { x: 0, y: m + depth / 2 }], ['back', { x: 0, y: m - depth / 2 }]];
  return all.filter(([side]) => side !== 'back' || !hasBack(look)).map(([side, p]) => ({ side, at: put(p) }));
}
const pullOf = ({ model, values }: Look): Pull => (typeof model.pull === 'function' ? model.pull(values) : model.pull!);
/** What a side brought to p makes of it: other values, and where it is then, as the side across from it stays. */
export function pullSide(was: Spot, look: Look, side: Side, p: Pt, scale: number): { values: FurnitureValues; at: Spot } {
  const { model, values } = look;
  const { right, front } = axesAt(was.rot);
  const across = side === 'left' || side === 'right';
  const axis = across ? right : front;
  const sign = side === 'left' || side === 'back' ? -1 : 1;
  const size = (v: FurnitureValues) => model.size(v)[across ? 'width' : 'depth'];
  const mid = middleOf(was, look, scale);
  const out = ((p.x - mid.x) * axis.x + (p.y - mid.y) * axis.y) * sign * scale + size(values) / 2;
  const key = pullOf(look)[across ? 'x' : 'y'];
  const next = valuesFor(model, { ...values, [key]: Math.round(out * 100) / 100 });
  const by = (((numberIn(next, key) - numberIn(values, key)) / 2) * sign) / scale;
  const shift = !across && hasBack(look) ? 0 : by;
  return { values: next, at: { x: was.x + axis.x * shift, y: was.y + axis.y * shift, rot: was.rot } };
}

// ---- power
/** How far a cable reaches, in meters. */
const CABLE = 1.5;
/** Whether there is a socket close enough, on the same side of the walls. */
export function hasSocket(item: Furniture, look: Look, elements: El[], walls: Wall[], scale: number): boolean {
  const { right, front } = axesAt(item.rot);
  const half = look.model.size(look.values).width / 2;
  const off = (p: Pt, n: Pt, by: number) => ({ x: p.x + (n.x * by) / scale, y: p.y + (n.y * by) / scale });
  const from = off(item, front, 0.03);
  const lines = wallSegments(walls);
  return elements.some((el) => {
    if (el.kind !== 'socket') return false;
    const d = { x: (el.x - item.x) * scale, y: (el.y - item.y) * scale };
    const [x, y] = [d.x * right.x + d.y * right.y, d.x * front.x + d.y * front.y];
    if (Math.hypot(Math.max(0, Math.abs(x) - half), y) > CABLE) return false;
    const a = (el.rot * Math.PI) / 180;
    const to = off(el, { x: Math.cos(a), y: Math.sin(a) }, 0.03);
    return !lines.some((s) => segmentsCross(from, to, s.a, s.b));
  });
}
