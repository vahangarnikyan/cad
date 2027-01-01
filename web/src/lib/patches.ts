import { ClipType, EndType, JoinType, inflatePaths } from 'clipper2-ts';
import type { Flooring, Floor, FloorDesign, Look, Separator } from '../types';
import { HAIRLINE, areaAt, areaShapes, middle, strips, type Area, type AreaShape } from './areas';
import { ceilingParts, type CeilingPart, type CeilingSheet, type CeilingStep } from './ceilings';
import { frameOf, fromBelow, wornBy, type Laid } from './flooring';
import { STEPS, common, fuse, pathsOf, regionsOf, sizeOf, type Region } from './regions';
import { effectiveScale } from './wiring';

/**
 * What floors and ceilings are divided into for their finishes. Separators of areas do not count here: the floor of a room
 * goes on across them. Nor do those of ceilings, as long as both sides are at one level. Only cuts divide a finish: lines
 * like separators, those of floors apart from those of ceilings, that nothing else knows about.
 */

/** Smaller pieces, in m², are leftovers. */
const LEAST = 0.001;
/** What is this close together has only a separator in between, in plan units. */
const NEAR = 3 * HAIRLINE;

const regionOf = ({ outline, holes }: AreaShape): Region => ({ outline, holes });
export function shapeOf({ outline, holes }: Region, scale: number): AreaShape {
  return { outline, holes, size: sizeOf([{ outline, holes }]) * scale ** 2, at: middle(outline, holes) };
}
/** Joins what only separators divide. */
const joined = (regions: Region[], scale: number): AreaShape[] => fuse(regions, NEAR).map((r) => shapeOf(r, scale));

/** The pieces that cuts make of a shape; the shape itself when they do not divide it. */
export function cutShape(shape: AreaShape, cuts: Separator[], scale: number): AreaShape[] {
  const lines = cuts.flatMap(strips);
  if (!lines.length) return [shape];
  const pieces = regionsOf(ClipType.Difference, pathsOf(regionOf(shape)), lines).filter((r) => sizeOf([r]) * scale ** 2 >= LEAST);
  // A line that ends halfway only makes a slit.
  if (pieces.length < 2) return [shape];
  // Up to the middle of the line, so that nothing bare stays between them.
  return pieces.flatMap((r) => regionsOf(ClipType.Intersection, inflatePaths(pathsOf(r), HAIRLINE * STEPS, JoinType.Miter, EndType.Polygon), pathsOf(regionOf(shape)))).filter((r) => sizeOf([r]) * scale ** 2 >= LEAST).map((r) => shapeOf(r, scale));
}

// ---- floors
/** An area as far as its floor and walls go on: with those beside it that only a separator divides it from. */
export interface Space extends Area {
  areas: Area[];
}
const joinedName = (areas: Area[]) => [...new Set(areas.map((a) => a.name))].join(', ');

/** areas: all of the floor. Shafts stay apart: nothing in them is finished. */
export function spacesOf(design: Pick<FloorDesign, 'walls' | 'columns' | 'separators'>, areas: Area[], scale: number): Space[] {
  const alone = (area: Area): Space => ({ ...area, areas: [area] });
  if (!design.separators?.length) return areas.map(alone);
  const walled = areaShapes({ walls: design.walls, columns: design.columns }, scale);
  const groups = new Map<AreaShape | undefined, Area[]>();
  for (const area of areas) if (!area.shaft) {
    const around = areaAt(walled, area.at);
    groups.set(around, [...(groups.get(around) ?? []), area]);
  }
  const shafts = areas.filter((a) => a.shaft);
  const spaces = [...groups].flatMap(([around, own]): Space[] => {
    if (own.length === 1) return [alone(own[0])];
    // Without a shaft in it, the walls say exactly where it ends.
    const shapes = around && !shafts.some((s) => areaAt([around], s.at)) ? [around] : joined(own.map(regionOf), scale);
    return shapes.flatMap((shape) => {
      const within = own.filter((a) => areaAt([shape], a.at));
      if (within.length === 1) return [alone(within[0])];
      return within.length ? [{ ...shape, key: within.map((a) => a.key).join('+'), name: joinedName(within), labels: within.flatMap((a) => a.labels), shaft: false, areas: within }] : [];
    });
  });
  const order = (s: Space) => Math.min(...s.areas.map((a) => areas.indexOf(a)));
  return [...spaces, ...shafts.map(alone)].sort((a, b) => order(a) - order(b));
}

/** A piece of the floor with a finish of its own. */
export interface FloorPatch extends Space {
  /** What it is a piece of. */
  whole: AreaShape;
  divided: boolean;
}
export function floorPatches(spaces: Space[], cuts: Separator[], scale: number): FloorPatch[] {
  return spaces.flatMap((space): FloorPatch[] => {
    const pieces = space.shaft ? [space] : cutShape(space, cuts, scale);
    if (pieces.length < 2) return [{ ...space, whole: space, divided: false }];
    return pieces.map((piece, i) => {
      const on = space.areas.filter((a) => space.areas.length === 1 || sizeOf(common([regionOf(a)], [regionOf(piece)])) * scale ** 2 > LEAST);
      return { ...space, ...piece, areas: on, key: `${space.key}/${i}`, name: `${joinedName(on.length ? on : space.areas)} · ${i + 1}`, whole: space, divided: true };
    });
  });
}

// ---- ceilings
/** A piece of the ceiling with a finish of its own: in one plane, but it can go on over several parts that are at the same level. */
export interface CeilingCover extends CeilingSheet {
  /** The keys of those parts. */
  parts: string[];
  look?: Flooring;
  divided: boolean;
}
type CoverShape = AreaShape & { key: string; parts: string[]; whole: AreaShape; divided: boolean };
/** The pieces alone, without what is in them. */
export function coverShapes(floor: Floor): CoverShape[] {
  const scale = effectiveScale(floor);
  const levels = new Map<string, CeilingPart[]>();
  for (const part of ceilingParts(floor)) if (!part.shaft) {
    const level = `${part.drop.toFixed(4)} ${part.thickness.toFixed(4)}`;
    levels.set(level, [...(levels.get(level) ?? []), part]);
  }
  const all = ceilingParts(floor).map((p) => p.key);
  return [...levels.values()]
    .flatMap((parts) => {
      const exact = (p: CeilingPart) => ({ shape: p as AreaShape, parts: [p] });
      if (parts.length === 1) return [exact(parts[0])];
      return joined(parts.flatMap((p) => p.regions), scale).flatMap((shape) => {
        const on = parts.filter((p) => p.regions.some((r) => areaAt([shape], middle(r.outline, r.holes))));
        return on.length === 1 ? [exact(on[0])] : on.length ? [{ shape, parts: on }] : [];
      });
    })
    // One that a shaft divides is there once for each of its pieces.
    .filter((x, i, list) => list.findIndex((y) => y.parts[0] === x.parts[0]) === i || x.parts.length > 1)
    .sort((a, b) => all.indexOf(a.parts[0].key) - all.indexOf(b.parts[0].key))
    .flatMap(({ shape, parts }) => {
      const keys = parts.map((p) => p.key);
      const pieces = cutShape(shape, floor.design.ceilingCuts ?? [], scale);
      return pieces.map((piece, i) => ({ outline: piece.outline, holes: piece.holes, size: piece.size, at: piece.at, key: keys.join('+') + (pieces.length > 1 ? `/${i}` : ''), parts: keys, whole: shape, divided: pieces.length > 1 }));
    });
}
/** From the edge of a part into it, in plan units. */
const INSIDE = 1;
const besideStep = ({ a, b, normal }: CeilingStep) => ({ x: (a.x + b.x) / 2 - normal.x * INSIDE, y: (a.y + b.y) / 2 - normal.y * INSIDE });

/** sheets: all parts of the ceiling as they are built. */
export function ceilingCovers(floor: Floor, sheets: CeilingSheet[], looks: Flooring[]): CeilingCover[] {
  const scale = effectiveScale(floor);
  const shapes = coverShapes(floor);
  const worn = wornBy(shapes, looks);
  const covers = shapes.map((shape): CeilingCover => {
    const of = sheets.filter((s) => shape.parts.includes(s.key));
    const [first] = of;
    const frame = fromBelow(frameOf(shape, scale));
    const whole = fromBelow(frameOf(shape.whole, scale));
    const within = (pick: (s: CeilingSheet) => Laid): Laid => {
      if (of.length === 1 && !shape.divided) return { ...pick(first), frame, whole };
      const all = of.length === 1 ? pick(first).regions : fuse(of.flatMap((s) => pick(s).regions), NEAR);
      const regions = common(all, [regionOf(shape)]);
      return { regions, size: sizeOf(regions) * scale ** 2, frame, whole };
    };
    return {
      ...first,
      outline: shape.outline, holes: shape.holes, size: shape.size, at: shape.at,
      key: shape.key,
      name: of.length > 1 ? [...new Set(of.map((s) => s.name.replace(/ · \d+$/, '')))].join(', ') : first.name,
      parts: shape.parts,
      divided: shape.divided,
      laid: within((s) => s.laid),
      covered: within((s) => s.covered),
      steps: of.flatMap((s) => s.steps),
      beam: Math.max(0, ...of.map((s) => s.beam)),
      look: worn.get(shape.key),
    };
  });
  // Each step goes with the piece that it is beside.
  const home = new Map<string, string>();
  for (const c of covers) for (const s of c.steps) if (!home.has(s.key) || areaAt([c], besideStep(s))) home.set(s.key, c.key);
  return covers.map((c) => ({ ...c, steps: c.steps.filter((s) => home.get(s.key) === c.key) }));
}

/** Whether two finishes look the same; none is one, too. */
export const sameLook = (a?: Look, b?: Look) => JSON.stringify([a?.color ?? null, a?.texture ?? null]) === JSON.stringify([b?.color ?? null, b?.texture ?? null]);
