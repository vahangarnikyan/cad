import { defineStore } from 'pinia';
import { computed, reactive, ref, watch } from 'vue';
import { api } from '../api';
import { ApiError } from '../http';
import { useSession } from './session';
import { wallFaces, type Face } from '../lib/walls/faces';
import { areaAt, areaOfElement, areaShapes, findAreas, nameAreas, withGaps, withShaft, type Area, type AreaShape } from '../lib/areas';
import { copyOutline, floorAbove, floorBelow } from '../lib/floors';
import { STAIR_DEFAULT, arrivalsOn, stairsOf } from '../lib/stairs';
import { THICKNESS_RANGE, carryCeilings, ceilingShapes, ceilingSheets, sidesOf, withCeiling, type CeilingSheet, type CeilingStep } from '../lib/ceilings';
import { carrySides, withSides, type Sides } from '../lib/ceilingSides';
import { hatchesOf as hatchesIn, type Hatch } from '../lib/hatches';
import { connectGenerators, groundFloor, linedUp, mapRisers, putRisers, risersOf, sourceThrough, viaRiser, wiredDesign } from '../lib/risers';
import { canBeWireOut, isWallMounted } from '../lib/elements';
import { uid } from '../lib/geometry';
import { categoryOf, isCategory, lookOf, modelById, nextFurnitureName, plainLook, type Look as FurnitureLook } from '../lib/furniture';
import { valuesFor } from '../lib/furniture/kit/model';
import { AGAINST, hasBack, turned, type Spot } from '../lib/furniture/place';
import { panelOf } from '../lib/panel';
import { toImageFile } from '../lib/pdf';
import { groupOf } from '../lib/switches';
import * as wallEdit from '../lib/walls/edit';
import { isClosed, isLegacyWalls, normalizeWalls, wallSegments, type Vertex } from '../lib/walls/model';
import { carryBacked, carryElements, reseatElements } from '../lib/walls/mounts';
import { motorInside, syncMotors } from '../lib/walls/motors';
import { attachOpenings, carryOpenings, findRoom, isLoose, openingHeight, openingSill, placeOpenings } from '../lib/walls/openings';
import { TYPE_KINDS, freshLook, kindOf, lookFrom, nextName, sizeFrom, typeIdOf, untyped, type AnyLook, type AnyType, type TypeKind } from '../lib/openingTypes';
import { carryFlooring, carryShafts, flooringOn, groundsOf, withFlooring, type Ground, type Laid } from '../lib/flooring';
import { carryFinishes, finishesOn, recutFinishes, withFinish } from '../lib/walls/finishes';
import { tileSize } from '../lib/tiles';
import { bordersOf, carryWallCuts, divideFaces, dividedFaces, tieLines, type DividedFace, type FacePatch } from '../lib/walls/patches';
import { wholeTiles, type Covered } from '../lib/overlap';
import { ceilingCovers, coverShapes, floorPatches, spacesOf, type CeilingCover, type FloorPatch } from '../lib/patches';
import { addCuts } from '../lib/cuts';
import { carryDimensions } from '../lib/dimensions';
import { resizeDimension, type DimensionEnd } from '../lib/dimensionEdit';
import { BEAM_DEFAULT, COLUMN_DEFAULT } from '../lib/structure';
import { UNITS, type Unit } from '../lib/units';
import { addPiece, asWalls, carrySeparators, dragPoint, tidySeparators } from '../lib/walls/separators';
import { snapToFace } from '../lib/walls/snapping';
import { editWalls, nodeOf, type Ties } from '../lib/walls/ties';
import { planRoutes, type Routes } from '../lib/routing';
import { effectiveScale,
  allowedSource,
  byId,
  connectOrphans,
  elementName,
  joinSwitchBox,
  needsSupply,
  pickSource,
  rebuildSwitchWires,
  removeElement,
  resolveWiring,
  setSource,
  summarize,
  supplyWire,
  wireLength,
} from '../lib/wiring';
import type { Flooring, Separator, BoxType, CircuitSetup, DetectionResult, Beam, Column, Dimension, DoorType, El, ElKind, Floor, FloorDesign, Furniture, FurnitureCategory, FurnitureType, FurnitureValues, LoadedProject, Look, Opening, PanelSetup, Pt, Stair, Texture, TileSetup, Wall, WallCut, WindowType, WiringSettings } from '../types';

/** How far a light may be from the wall that it moves to, in meters. */
const WALL_REACH = 1;

export type Tool = 'select' | 'wall' | Opening['type'] | 'calibrate' | 'ruler' | 'anchor' | 'room' | 'separator' | 'column' | 'beam' | 'stair' | 'ceilingSeparator' | 'dimension' | 'connect' | 'cut' | ElKind | FurnitureCategory;
export type Mode = 'plan' | 'ceiling' | 'wiring' | 'furniture';
/** The lists of separators in a design, by what selects and draws them. Cuts are like separators, but divide finishes only. */
export const SEPARATORS = { separator: 'separators', ceilingSeparator: 'ceilingSeparators', floorCut: 'floorCuts', ceilingCut: 'ceilingCuts' } as const;
export type LineKind = keyof typeof SEPARATORS;
export type SeparatorKind = Exclude<LineKind, 'floorCut' | 'ceilingCut'>;
const isLine = (type: string): type is LineKind => type in SEPARATORS;
/** For a wall: seg is the segment that was clicked, point a selected point of the polyline. For an area, a part of the ceiling or a face (one side of a wall, in 3D): id is its key. Ground and cover are pieces of a floor and a ceiling as they are finished, in 3D. */
/** Those that also work in 3D. */
const SPACE_TOOLS: Tool[] = ['door', 'window', 'roller', 'cut'];
export type Selection = { type: 'face' | 'element' | 'wall' | 'wire' | 'opening' | 'room' | 'area' | 'separator' | 'column' | 'beam' | 'stair' | 'furniture' | 'ceiling' | 'ceilingSide' | 'hatch' | 'ceilingSeparator' | 'dimension' | 'ground' | 'cover' | 'wallCut' | 'floorCut' | 'ceilingCut'; id: string; seg?: number; point?: number } | null;

/** A panel in the sidebar that can be closed. id: the element it is about. */
export interface SidePanelTab {
  kind: 'main_box';
  id: string;
  floor: string;
}

const VIEW_KEY = 'area53.view';
const defaultView = {
  plan: true,
  planOpacity: 0.45,
  walls: true,
  structure: true,
  ceilings: true,
  openings: true,
  rooms: true,
  areas: true,
  dimensions: true,
  furniture: true,
  wires: true,
  sockets: true,
  lights: true,
  fans: true,
  motors: true,
  switches: true,
  boxes: true,
  /** Only labels that were given: not names such as Socket 1. */
  names: true,
  heights: false,
  symbolScale: 1,
  below: false,
  belowOpacity: 0.25,
};

function loadView(): typeof defaultView {
  try {
    return { ...defaultView, ...JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') };
  } catch {
    return { ...defaultView };
  }
}

const PLACES_KEY = 'area53.places';
/** Where one was in a project: it opens there again, in this browser. */
interface Place {
  project: string;
  floor: string | null;
  mode: Mode;
  space: boolean;
}
const MODES: Mode[] = ['plan', 'ceiling', 'wiring', 'furniture'];
/** For this many projects, the last one first. */
const PLACES = 50;
function loadPlaces(): Place[] {
  try {
    const list = JSON.parse(localStorage.getItem(PLACES_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => x && MODES.includes(x.mode)) : [];
  } catch {
    return [];
  }
}
function savePlace(place: Place) {
  try {
    localStorage.setItem(PLACES_KEY, JSON.stringify([place, ...loadPlaces().filter((x) => x.project !== place.project)].slice(0, PLACES)));
  } catch {
    // Not kept, then: it is only for convenience.
  }
}

const PREFS_KEY = 'area53.prefs';
/**
 * Editor preferences kept in this browser, in screen pixels.
 * snapDistance: 0 turns snapping off. align: whether dragged wall points line up with walls further away, and
 * alignDistance: from how close. cableGap: the space between parallel cables; 0 lets them touch.
 * units: what lengths are shown and typed in.
 */
const defaultPrefs = { snapDistance: 12, align: true, alignDistance: 8, cableGap: 5, units: 'm' as Unit };
export const PREF_MAX = { snapDistance: 40, alignDistance: 40, cableGap: 20 };
/** A whole number of pixels within the preference's range. */
export const clampPref = (key: keyof typeof PREF_MAX, value: unknown) => Math.min(PREF_MAX[key], Math.max(0, Math.round(Number(value) || 0)));
function loadPrefs(): typeof defaultPrefs {
  try {
    const p = { ...defaultPrefs, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
    p.snapDistance = clampPref('snapDistance', p.snapDistance);
    p.align = p.align !== false;
    p.alignDistance = clampPref('alignDistance', p.alignDistance);
    p.cableGap = clampPref('cableGap', p.cableGap);
    if (!UNITS.includes(p.units)) p.units = defaultPrefs.units;
    return p;
  } catch {
    return { ...defaultPrefs };
  }
}

function normalize(d: Partial<FloorDesign> | null | undefined): FloorDesign {
  // Walls saved as single segments become polylines, joined where their ends already meet.
  const walls = wallEdit.applyEdit(normalizeWalls(d?.walls), isLegacyWalls(d?.walls) ? wallEdit.mergeWalls() : wallEdit.tidy);
  // Openings saved as two points on the plan go into the wall they lie on.
  const openings = (d?.openings ?? []).flatMap((o) => (isLoose(o) ? attachOpenings([o], walls) : [o]));
  return { walls, openings, rooms: d?.rooms ?? [], separators: d?.separators ?? [], columns: d?.columns ?? [], beams: d?.beams ?? [], ceilingSeparators: d?.ceilingSeparators ?? [], ceilings: (d?.ceilings ?? []).map((c) => (d?.ceilingThickness != null && c.thickness == null ? { ...c, thickness: d.ceilingThickness } : c)), ceilingSides: d?.ceilingSides ?? [], dimensions: d?.dimensions ?? [], finishes: d?.finishes ?? [], flooring: d?.flooring ?? [], shafts: d?.shafts ?? [], ceilingLooks: d?.ceilingLooks, floorCuts: d?.floorCuts, ceilingCuts: d?.ceilingCuts, wallCuts: d?.wallCuts, stairs: d?.stairs ?? [], furniture: d?.furniture ?? [], elements: reseatElements(d?.elements ?? [], walls), wires: d?.wires ?? [], ...(d?.anchor && { anchor: d.anchor }) };
}

export const useEditor = defineStore('editor', () => {
  const project = ref<LoadedProject | null>(null);
  /**
   * Without a place in an active subscription, a project can only be looked at. Every change goes through mutate,
   * a gesture, or one of the functions that talk to the server, and all of those check this.
   */
  const readOnly = computed(() => !project.value?.editable);
  const activeFloorId = ref<string | null>(null);
  const showPlot = ref(false);
  /** The building in 3D instead of the plan of one floor. Nothing can be drawn there. */
  const space = ref(false);
  /** The floor that the 3D view is about: the active one, until a wall on another floor is selected there. */
  const spaceFloorId = ref<string | null>(null);
  const mode = ref<Mode>('plan');
  const tool = ref<Tool>('select');
  const toolOpts = reactive({ boxType: 'sockets' as BoxType, direct: false, height: null as number | null, count: 1, wireOut: { socket: false, light: false }, column: { ...COLUMN_DEFAULT, rot: 0 }, beam: { ...BEAM_DEFAULT }, stair: { ...STAIR_DEFAULT }, furniture: {} as Partial<Record<FurnitureCategory, { type: string | null; model: string }>>, quarter: 0, free: false });
  const selection = ref<Selection>(null);
  const linkingSwitchId = ref<string | null>(null);
  const connectFromId = ref<string | null>(null);
  /** The breaker selected in the main box in front: the id of the element its circuit feeds, or 'main'. */
  const circuitId = ref<string | null>(null);
  /** The isolator, RCD or pair of distribution blocks selected there. */
  const groupId = ref<string | null>(null);
  /** Selects something in the main box, or nothing. What is selected on the plan makes way, so that Delete has one meaning. */
  function pickInBox(circuit: string | null, group: string | null = null) {
    selection.value = null;
    circuitId.value = circuit;
    groupId.value = group;
  }
  /** The switch whose lights the next placed switch will control too. */
  const twinOfId = ref<string | null>(null);
  const notice = ref<{ text: string; kind: 'info' | 'error' } | null>(null);
  const saveState = ref<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const canUndo = ref(false);
  const canRedo = ref(false);
  const view = reactive(loadView());
  watch(view, (v) => localStorage.setItem(VIEW_KEY, JSON.stringify(v)), { deep: true });
  const prefs = reactive(loadPrefs());
  watch(prefs, (v) => localStorage.setItem(PREFS_KEY, JSON.stringify(v)), { deep: true });

  watch([() => project.value?.id, activeFloorId, mode, space], ([id, at, m, on]) => {
    if (id) savePlace({ project: id, floor: at, mode: m, space: on });
  });

  const floor = computed(() => project.value?.floors.find((f) => f.id === activeFloorId.value) ?? null);
  const design = computed(() => floor.value?.design ?? null);

  // ---- panels in the sidebar, as tabs beside Properties
  const panels = ref<SidePanelTab[]>([]);
  const front = ref<string | null>(null);
  /** The open ones, with what they show. One whose element was deleted is left out, and is back when that is undone. */
  const openPanels = computed(() =>
    panels.value.flatMap((p) => {
      const on = project.value?.floors.find((f) => f.id === p.floor);
      const el = on && byId(on.design, p.id);
      return on && el ? [{ ...p, on, el }] : [];
    }),
  );
  /** Null while Properties are in front. */
  const frontPanel = computed(() => openPanels.value.find((p) => p.id === front.value && p.floor === activeFloorId.value) ?? null);
  /** The main box in front. */
  const frontBox = computed(() => (frontPanel.value?.kind === 'main_box' ? frontPanel.value.el : null));
  watch(() => frontPanel.value?.id, () => (circuitId.value = groupId.value = null), { flush: 'sync' });
  /** Brings an open panel to the front, on its floor; null for Properties. */
  function showPanel(id: string | null) {
    const p = openPanels.value.find((x) => x.id === id);
    if (p && p.floor !== activeFloorId.value) setFloor(p.floor);
    front.value = p?.id ?? null;
  }
  /** Opens the panel of an element on the active floor, or brings it to the front. */
  function openPanel(kind: SidePanelTab['kind'], id: string) {
    if (!activeFloorId.value) return;
    if (!panels.value.some((p) => p.id === id)) panels.value.push({ kind, id, floor: activeFloorId.value });
    showPanel(id);
  }
  function closePanel(id: string) {
    panels.value = panels.value.filter((p) => p.id !== id);
    if (front.value === id) front.value = null;
  }
  const shapes = computed(() => (floor.value ? areaShapes(floor.value.design, effectiveScale(floor.value)) : []));
  /** The enclosed areas of the active floor. The shapes are kept apart, so that they stay while only labels change. */
  const areas = computed(() => {
    const all = nameAreas(shapes.value, design.value?.rooms ?? [], design.value?.shafts);
    return floor.value ? withGaps(all, gapsIn(floor.value), effectiveScale(floor.value)) : all;
  });
  /** The stairs that start on each floor, and those that arrive there. */
  const stairways = computed(() => new Map((project.value?.floors ?? []).map((f) => [f.id, { own: stairsOf(project.value!, f), arriving: arrivalsOn(project.value!, f) }])));
  /** The openings for stairs in the floor itself, and those in its ceiling. */
  const gapsIn = (f: Floor) => stairways.value.get(f.id)?.arriving.flatMap((a) => a.opening) ?? [];
  const gapsOver = (f: Floor) => stairways.value.get(f.id)?.own.flatMap((s) => s.opening) ?? [];
  const selectedStair = computed(() => (selection.value?.type === 'stair' && floor.value ? stairways.value.get(floor.value.id)?.own.find((s) => s.stair.id === selection.value!.id) ?? null : null));
  /** The other floors keep their areas until their walls, separators, labels, shafts or scale change. */
  const knownAreas = new Map<string, { key: string; areas: Area[] }>();
  function areasOf(f: Floor): Area[] {
    if (f.id === activeFloorId.value) return areas.value;
    const gaps = gapsIn(f);
    const key = JSON.stringify([f.design.walls, f.design.columns, f.design.separators, f.design.rooms, f.design.shafts, effectiveScale(f), gaps]);
    let known = knownAreas.get(f.id);
    if (known?.key !== key) knownAreas.set(f.id, (known = { key, areas: withGaps(findAreas(f.design, effectiveScale(f)), gaps, effectiveScale(f)) }));
    return known!.areas;
  }
  /** The wall faces of a floor. They are only needed in 3D, and kept until its walls, openings or areas change. */
  const knownFaces = new Map<string, { key: string; faces: Face[] }>();
  function facesOf(f: Floor): Face[] {
    const key = JSON.stringify([f.design.walls, f.design.columns, f.design.beams, f.design.ceilings, f.design.ceilingSeparators, f.design.openings, f.design.separators, f.design.rooms, f.design.shafts, effectiveScale(f), f.ceiling_height]);
    let known = knownFaces.get(f.id);
    if (known?.key !== key) knownFaces.set(f.id, (known = { key, faces: wallFaces(f, spacesOf(f.design, areasOf(f), effectiveScale(f))) }));
    return known!.faces;
  }
  /** The faces in the pieces that cuts make of them, and where those cuts are. */
  const knownDivided = new Map<string, { faces: Face[]; cuts: string; divided: DividedFace[]; patches: FacePatch[] }>();
  function dividedOf(f: Floor) {
    const faces = facesOf(f);
    const cuts = JSON.stringify(f.design.wallCuts ?? []);
    let known = knownDivided.get(f.id);
    if (known?.faces !== faces || known.cuts !== cuts) {
      // By themselves, so that later changes to the design do not reach them.
      const divided = divideFaces(faces, JSON.parse(cuts), effectiveScale(f));
      knownDivided.set(f.id, (known = { faces, cuts, divided, patches: divided.flatMap((x) => x.patches) }));
    }
    return known;
  }
  const wallPatchesOf = (f: Floor) => dividedOf(f).patches;
  /** The floor in the pieces that have a finish of their own. Areas do not matter for that. */
  const knownPatches = new Map<string, { areas: Area[]; key: string; patches: FloorPatch[] }>();
  function floorPatchesOf(f: Floor): FloorPatch[] {
    const areas = areasOf(f);
    const key = JSON.stringify([f.design.floorCuts, f.design.walls, f.design.columns, f.design.separators, effectiveScale(f)]);
    let known = knownPatches.get(f.id);
    if (known?.areas !== areas || known.key !== key) knownPatches.set(f.id, (known = { areas, key, patches: floorPatches(spacesOf(f.design, areas, effectiveScale(f)), f.design.floorCuts ?? [], effectiveScale(f)) }));
    return known.patches;
  }
  /** Those pieces as they are laid, with their doorways: kept in the same way. */
  const knownGrounds = new Map<string, { key: string; grounds: Ground<FloorPatch>[] }>();
  function groundsIn(f: Floor): Ground<FloorPatch>[] {
    const gaps = gapsIn(f);
    const key = JSON.stringify([f.design.walls, f.design.columns, f.design.openings, f.design.separators, f.design.floorCuts, f.design.rooms, f.design.shafts, effectiveScale(f), gaps]);
    let known = knownGrounds.get(f.id);
    if (known?.key !== key) knownGrounds.set(f.id, (known = { key, grounds: groundsOf(f, floorPatchesOf(f), gaps) }));
    return known!.grounds;
  }
  /** The parts of its ceiling, as they are built, and the access doors in it. */
  const knownCeilings = new Map<string, { key: string; ceilings: CeilingSheet[]; hatches: Hatch[] }>();
  function overheadOf(f: Floor) {
    const gaps = gapsOver(f);
    const key = JSON.stringify([gaps, wiring.value.boxCeilingOffset, wiring.value.hatchJoin, f.design.elements.filter((e) => e.kind === 'local_box').map((e) => [e.id, e.x, e.y, e.rot, e.height, e.hatch, e.hatchColor]), f.design.walls, f.design.columns, f.design.beams, f.design.ceilings, f.design.ceilingSides, f.design.ceilingSeparators, f.design.separators, f.design.rooms, f.design.shafts, effectiveScale(f), f.ceiling_height]);
    let known = knownCeilings.get(f.id);
    if (known?.key !== key) {
      const hatches = hatchesIn(f, wiring.value);
      knownCeilings.set(f.id, (known = { key, hatches, ceilings: ceilingSheets(f, areasOf(f), hatches, gaps) }));
    }
    return known!;
  }
  const ceilingsOf = (f: Floor) => overheadOf(f).ceilings;
  const hatchesOf = (f: Floor) => overheadOf(f).hatches;
  /** The ceiling in the pieces that have a finish of their own. */
  const knownCovers = new Map<string, { sheets: CeilingSheet[]; key: string; covers: CeilingCover[] }>();
  function coversOf(f: Floor): CeilingCover[] {
    const sheets = ceilingsOf(f);
    const key = JSON.stringify([f.design.ceilingCuts, f.design.ceilingLooks]);
    let known = knownCovers.get(f.id);
    if (known?.sheets !== sheets || known.key !== key) knownCovers.set(f.id, (known = { sheets, key, covers: ceilingCovers(f, sheets, JSON.parse(key)[1] ?? []) }));
    return known.covers;
  }
  /**
   * The pieces as they are shown and counted: some keep the tiles at their edges whole, across the cuts. Finishes stay tied
   * to the pieces above. kept: what was worked out last, by kind and floor.
   */
  const knownShown = new Map<string, { from: unknown; key: string; list: unknown }>();
  function shown<T>(kind: string, f: Floor, from: T[], looks: Look[] | undefined, work: (rank: (look?: Look) => number) => T[]): T[] {
    if (!looks?.some((l) => l.texture?.fullTiles)) return from;
    const used = [...new Set(looks.flatMap((l) => (l.texture?.fullTiles ? [l.texture.asset] : [])))];
    const key = JSON.stringify([looks, used.map((id) => [project.value?.settings.tiles?.[id], textures.value.get(id)?.width, textures.value.get(id)?.height])]);
    const id = `${kind} ${f.id}`;
    let known = knownShown.get(id);
    if (known?.from !== from || known.key !== key) {
      const order = new Map(looks.map((l, i) => [(l as Flooring).id, i]));
      knownShown.set(id, (known = { from, key, list: work((l) => order.get((l as Flooring | undefined)?.id ?? '') ?? -1) }));
    }
    return known.list as T[];
  }
  /** The tile of a texture that is made of tiles. */
  function tileOf(t: NonNullable<Look['texture']>) {
    const [picture, setup] = [textures.value.get(t.asset), project.value?.settings.tiles?.[t.asset]];
    return picture && setup ? { tile: tileSize(t.width, picture.height / picture.width, setup), joint: setup.joint ?? 0 } : null;
  }
  /** Each surface by itself. */
  function bySurface<T>(list: T[], surfaceOf: (x: T) => unknown, work: (own: T[]) => T[]): T[] {
    const groups = new Map<unknown, T[]>();
    for (const x of list) groups.set(surfaceOf(x), [...(groups.get(surfaceOf(x)) ?? []), x]);
    const out = new Map([...groups.values()].flatMap((own) => work(own).map((x, i) => [own[i], x] as const)));
    return list.map((x) => out.get(x)!);
  }
  function wallsShown(f: Floor): FacePatch[] {
    const list = wallPatchesOf(f);
    return shown('walls', f, list, f.design.finishes, (rank) => {
      const worn = finishesOf(f);
      return bySurface(list, (p) => p.face, (own) => wholeTiles(own.map((laid) => ({ laid, look: worn.get(laid.key), rank: rank(worn.get(laid.key)) })), tileOf));
    });
  }
  function groundsShown(f: Floor): Ground<FloorPatch>[] {
    const list = groundsIn(f);
    return shown('grounds', f, list, f.design.flooring, (rank) => {
      const worn = flooringOf(f);
      return bySurface(list, (g) => g.area.whole, (own) => wholeTiles(own.map((laid) => ({ laid, look: worn.get(laid.area.key), rank: rank(worn.get(laid.area.key)) })), tileOf));
    });
  }
  function coversShown(f: Floor): CeilingCover[] {
    const list = coversOf(f);
    return shown('covers', f, list, f.design.ceilingLooks, (rank) =>
      bySurface(list, (c) => c.parts.join(), (own) => {
        const of = (pick: (c: CeilingCover) => Laid) => wholeTiles(own.map((c): Covered<Laid> => ({ laid: pick(c), look: c.look, rank: rank(c.look) })), tileOf);
        const [laid, covered] = [of((c) => c.laid), of((c) => c.covered)];
        return own.map((c, i) => ({ ...c, laid: laid[i], covered: covered[i] }));
      }));
  }
  const ceilings = computed(() => (floor.value ? ceilingsOf(floor.value) : []));
  /** The selected piece of the ceiling, or the one that the selected part is in. */
  const selectedCover = computed(() => {
    const sel = selection.value;
    if (!floor.value || (sel?.type !== 'cover' && sel?.type !== 'ceiling')) return null;
    const covers = coversShown(floor.value);
    if (sel.type === 'cover') return covers.find((c) => c.key === sel.id) ?? null;
    const part = ceilings.value.find((c) => c.key === sel.id);
    return (part && areaAt(covers, part.at)) ?? null;
  });
  watch(selectedCover, (cover) => {
    if (!cover && selection.value?.type === 'cover') selection.value = null;
  });
  /** The selected part of the ceiling, or the one that the selected piece is in, when that is only one. */
  const selectedCeiling = computed(() => {
    const sel = selection.value;
    const parts = sel?.type === 'ceiling' ? [sel.id] : sel?.type === 'cover' ? selectedCover.value?.parts ?? [] : [];
    return (parts.length === 1 && ceilings.value.find((c) => c.key === parts[0] && !c.shaft)) || null;
  });
  watch(selectedCeiling, (part) => {
    if (!part && selection.value?.type === 'ceiling') selection.value = null;
  });
  /** An upright face between two levels of the ceiling. */
  const selectedSide = computed(() => (selection.value?.type === 'ceilingSide' ? ceilings.value.flatMap((c) => c.steps).find((s) => s.key === selection.value!.id) ?? null : null));
  watch(selectedSide, (side) => {
    if (!side && selection.value?.type === 'ceilingSide') selection.value = null;
  });
  /** An access door is selected by one of its boxes. */
  const selectedHatch = computed(() => (selection.value?.type === 'hatch' && floor.value ? hatchesOf(floor.value).find((h) => h.boxes.includes(selection.value!.id)) ?? null : null));
  watch(selectedHatch, (door) => {
    if (!door && selection.value?.type === 'hatch') selection.value = null;
  });
  /** Of access doors on the active floor; null for what the ceiling wears. All boxes behind a door keep it, for when they get doors of their own. */
  function setHatchColor(doors: Hatch[], color: string | null) {
    const boxes = new Set(doors.flatMap((h) => h.boxes));
    if (!boxes.size || readOnly.value) return;
    mutate((d) => {
      for (const el of d.elements) if (boxes.has(el.id)) {
        if (color) el.hatchColor = color;
        else delete el.hatchColor;
      }
    });
  }
  /** Lowers a part of the ceiling of the active floor by this much, in meters. */
  function setCeilingDrop(part: CeilingSheet, drop: number) {
    if (part.shaft || drop === part.drop) return;
    mutate((d) => (d.ceilings = withCeiling(d.ceilings ?? [], ceilings.value, part, { drop })));
  }
  /** Of a lowered part of the ceiling, in meters. */
  function setCeilingThickness(part: CeilingSheet, m: number) {
    const thickness = Math.min(THICKNESS_RANGE.most, Math.max(THICKNESS_RANGE.least, m));
    if (!part.drop || thickness === part.thickness) return;
    mutate((d) => (d.ceilings = withCeiling(d.ceilings ?? [], ceilings.value, part, { thickness })));
  }
  /** A wall face, or the piece of it that was clicked. */
  const selectedPatch = computed(() => (selection.value?.type === 'face' && floor.value ? wallsShown(floor.value).find((x) => x.key === selection.value!.id) ?? null : null));
  const selectedFace = computed(() => selectedPatch.value?.face ?? null);
  watch(selectedFace, (face) => {
    if (!face && selection.value?.type === 'face') selection.value = null;
  });
  // ---- colors and textures on walls and floors
  /** What can be chosen; null until it is loaded. */
  const library = ref<Texture[] | null>(null);
  const loadLibrary = async () => void (library.value = await api.assets());
  /** Every texture that is known, by id: of the library, and in this project. */
  const textures = computed(() => new Map([...(project.value?.assets ?? []), ...(library.value ?? [])].map((t) => [t.id, t])));
  async function uploadTexture(file: File) {
    const added = await api.addAsset(file, file.name);
    library.value = [added, ...(library.value ?? [])];
    return added;
  }
  async function changeTexture(id: string, patch: Partial<Pick<Texture, 'name' | 'tile_width'>>) {
    const changed = await api.changeAsset(id, patch);
    library.value = library.value?.map((t) => (t.id === id ? changed : t)) ?? null;
  }
  async function removeTexture(id: string) {
    // The server keeps what is on a wall: it has to know about the latest changes.
    await flush();
    if (saveState.value === 'error') throw new Error('The project could not be saved. Try again when it is.');
    await api.removeAsset(id);
    library.value = library.value?.filter((t) => t.id !== id) ?? null;
  }
  /** Without what is in shafts: that is kept, and shows again when they are rooms again. */
  function outsideShafts<T>(worn: Map<string, T>, inShafts: { key: string }[]) {
    for (const { key } of inShafts) worn.delete(key);
    return worn;
  }
  /** The finish of every piece of a wall face that has one, by the key of the piece. */
  const finishesOf = (f: Floor) => outsideShafts(finishesOn(wallPatchesOf(f), f.design.finishes ?? []), wallPatchesOf(f).filter((x) => x.face.area?.shaft));
  const flooringOf = (f: Floor) => outsideShafts(flooringOn(floorPatchesOf(f), f.design.flooring ?? []), floorPatchesOf(f).filter((a) => a.shaft));
  /** The finish of every piece of the ceiling that has one, by its key. */
  const ceilingLooksOf = (f: Floor) => new Map(coversOf(f).flatMap((c): [string, Look][] => (c.look ? [[c.key, c.look]] : [])));
  /** The colors in this project, the most used one first. */
  const colors = computed(() => {
    const count = new Map<string, number>();
    for (const { design: d } of project.value?.floors ?? []) {
      const used = [...(d.finishes ?? []), ...(d.flooring ?? []), ...(d.ceilingLooks ?? []), ...(d.ceilingSides ?? [])].map((x) => x.color);
      for (const color of [...used, ...(d.elements ?? []).map((x) => x.hatchColor)]) if (color) count.set(color, (count.get(color) ?? 0) + 1);
    }
    for (const { design: d } of project.value?.floors ?? []) for (const s of d.stairs ?? []) for (const color of new Set([s.color, s.bodyColor, s.railColor])) count.set(color, (count.get(color) ?? 0) + 1);
    for (const t of [...windowTypes.value, ...doorTypes.value]) for (const color of new Set('frameInside' in t ? [t.inside, t.outside, t.frameInside, t.frameOutside] : [t.inside, t.outside])) count.set(color, (count.get(color) ?? 0) + 1);
    for (const t of furnitureTypes.value) {
      const model = modelById(t.model);
      const values = model && valuesFor(model, t.values);
      if (values) for (const color of new Set(model.fields.flatMap((f) => (f.kind === 'color' ? [values[f.key] as string] : [])))) count.set(color, (count.get(color) ?? 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1]).map(([color]) => color).slice(0, 12);
  });
  /** From now on its texture belongs to the project as well, also when it leaves the library. */
  function keepTexture(look: Look | null) {
    const texture = look?.texture && textures.value.get(look.texture.asset);
    if (texture && !project.value!.assets?.some((t) => t.id === texture.id)) project.value!.assets = [...(project.value!.assets ?? []), texture];
  }
  /** Colors or covers faces of the active floor; null for bare walls. */
  function setFinish(on: FacePatch[], look: Look | null) {
    const faces = on.filter((x) => !x.face.area?.shaft);
    if (!floor.value || !faces.length || readOnly.value) return;
    const all = wallPatchesOf(floor.value);
    keepTexture(look);
    mutate((d) => (d.finishes = withFinish(d.finishes ?? [], all, faces, look)));
  }
  /** The same for pieces of the floor. */
  function setFlooring(on: FloorPatch[], look: Look | null) {
    const rooms = on.filter((a) => !a.shaft);
    if (!floor.value || !rooms.length || readOnly.value) return;
    const all = floorPatchesOf(floor.value);
    keepTexture(look);
    mutate((d) => (d.flooring = withFlooring(d.flooring ?? [], all, rooms, look)));
  }
  /** The same for pieces of the ceiling, with the steps that belong to them. */
  function setCeilingLook(on: CeilingCover[], look: Look | null) {
    if (!floor.value || !on.length || readOnly.value) return;
    const all = coversOf(floor.value);
    keepTexture(look);
    mutate((d) => (d.ceilingLooks = withFlooring(d.ceilingLooks ?? [], all, on, look)));
  }
  /** The same for upright faces between two levels; null for what the ceiling wears. */
  function setSideLook(on: CeilingStep[], look: Look | null) {
    if (!floor.value || !on.length || readOnly.value) return;
    keepTexture(look);
    mutate((d) => (d.ceilingSides = withSides(d.ceilingSides ?? [], ceilings.value.flatMap((c) => c.steps), on, look)));
  }
  // ---- cuts: they divide finishes, and nothing else
  const selectedCut = computed(() => {
    const sel = selection.value;
    const d = design.value;
    if (!sel || !d || !floor.value) return null;
    if (sel.type === 'wallCut') {
      const on = dividedOf(floor.value).divided.find((x) => x.lines.some((l) => l.id === sel.id));
      return on ? { type: sel.type, on, line: on.lines.find((l) => l.id === sel.id)! } : null;
    }
    if (sel.type !== 'floorCut' && sel.type !== 'ceilingCut') return null;
    const line = d[SEPARATORS[sel.type]]?.find((s) => s.id === sel.id);
    return line ? { type: sel.type, line } : null;
  });
  watch(selectedCut, (cut) => {
    if (!cut && (selection.value?.type === 'wallCut' || selection.value?.type === 'floorCut' || selection.value?.type === 'ceilingCut')) selection.value = null;
  });
  /** Every piece keeps what most of it wore. */
  function putWallCuts(d: FloorDesign, cuts: WallCut[]) {
    const before = wallPatchesOf(floor.value!);
    const after = divideFaces(facesOf(floor.value!), cuts, effectiveScale(floor.value!)).flatMap((x) => x.patches);
    d.finishes = recutFinishes(d.finishes ?? [], before, after);
    d.wallCuts = cuts;
  }
  /** With these lines on a face in place of those that it has. */
  const withLines = (cuts: WallCut[], on: DividedFace, lines: Separator[]) => {
    const old = new Set(on.lines.map((l) => l.id));
    return [...cuts.filter((c) => !old.has(c.id)), ...tieLines(on.face, lines, effectiveScale(floor.value!))];
  };
  /** Adds a piece to the cuts of a wall face, in the plane of the face, in plan units. */
  function addWallCut(face: string, a: Pt, b: Pt) {
    const on = floor.value && dividedOf(floor.value).divided.find((x) => x.face.key === face);
    if (!on || readOnly.value) return;
    const lines = addPiece(on.lines, a, b, asWalls(bordersOf(on.face, effectiveScale(floor.value!))));
    mutate((d) => putWallCuts(d, withLines(d.wallCuts ?? [], on, lines)));
  }
  /** Puts a point of the selected cut of a wall somewhere else. */
  function moveWallCutPoint(idx: number, to: Pt) {
    const cut = selectedCut.value;
    if (cut?.type !== 'wallCut' || readOnly.value) return;
    const lines = tidySeparators(dragPoint(cut.on.lines, cut.line.id, idx, to));
    mutate((d) => putWallCuts(d, withLines(d.wallCuts ?? [], cut.on, lines)));
  }
  /** For dragging, within a gesture: puts other lines on the face of the selected cut, always from how things were when that began. */
  function dragWallCuts() {
    const cut = selectedCut.value;
    if (cut?.type !== 'wallCut' || !floor.value || readOnly.value) return null;
    const f = floor.value;
    const { on } = cut;
    const scale = effectiveScale(f);
    const [cuts, finishes] = JSON.parse(JSON.stringify([f.design.wallCuts ?? [], f.design.finishes ?? []])) as [WallCut[], NonNullable<FloorDesign['finishes']>];
    const [faces, before] = [facesOf(f), wallPatchesOf(f)];
    return (lines: Separator[]) => {
      const next = withLines(cuts, on, lines);
      f.design.finishes = recutFinishes(finishes, before, divideFaces(faces, next, scale).flatMap((x) => x.patches));
      f.design.wallCuts = next;
    };
  }
  /** Makes an area of the active floor a shaft, or a room again. */
  function setShaft(area: Area, on: boolean) {
    if (area.shaft === on) return;
    mutate((d) => (d.shafts = withShaft(d.shafts ?? [], areas.value, area, on)));
  }
  /** Has a texture counted as tiles, everywhere in the project; null to stop that. */
  function setTiles(asset: string, setup: TileSetup | null) {
    if (!project.value || readOnly.value) return;
    const { [asset]: _, ...tiles } = project.value.settings.tiles ?? {};
    project.value.settings = { ...project.value.settings, tiles: setup ? { ...tiles, [asset]: setup } : tiles };
    // Saves the settings.
    updateWiring({});
  }
  /** The selected piece of the floor, or the one in the middle of the selected area. */
  const selectedGround = computed((): FloorPatch | null => {
    const sel = selection.value;
    if (!sel || !floor.value || (sel.type !== 'ground' && sel.type !== 'area' && sel.type !== 'room')) return null;
    const patches = floorPatchesOf(floor.value);
    if (sel.type === 'ground') return patches.find((p) => p.key === sel.id) ?? null;
    return (selectedArea.value && areaAt(patches, selectedArea.value.at)) ?? null;
  });
  watch(selectedGround, (ground) => {
    if (!ground && selection.value?.type === 'ground') selection.value = null;
  });
  /** The selected area, or the one around the selected label. */
  const selectedArea = computed(() => {
    const sel = selection.value;
    if (sel?.type === 'area') return areas.value.find((a) => a.key === sel.id) ?? null;
    // A piece of the floor, when it is in one area only.
    if (sel?.type === 'ground') return (selectedGround.value?.areas.length === 1 && areas.value.find((a) => a.key === selectedGround.value!.areas[0].key)) || null;
    return (sel?.type === 'room' && areas.value.find((a) => a.labels.some((r) => r.id === sel.id))) || null;
  });
  /** The floor under the active one. */
  const below = computed(() => (floor.value ? floorBelow(project.value!, floor.value) : null));
  const wiring = computed(() => resolveWiring(project.value?.settings.wiring));
  /** The active floor's design with its cables through risers worked out. */
  const wired = computed(() => (floor.value ? wiredDesign(project.value!, floor.value, wiring.value) : null));
  /** The way of every cable on the active floor; drawing, lengths and summary all use this one. */
  const routes = computed(() => (wired.value ? planRoutes(wired.value, wiring.value, effectiveScale(floor.value!)) : new Map()) as Routes);
  /** Planning takes time: the other floors keep their routes until something on them changes. */
  const planned = new Map<string, { key: string; routes: Routes }>();
  function routesOf(f: Floor, d: FloorDesign): Routes {
    if (f.id === activeFloorId.value) return routes.value;
    const key = JSON.stringify([d.walls, d.elements, d.wires, wiring.value, effectiveScale(f)]);
    let known = planned.get(f.id);
    if (known?.key !== key) planned.set(f.id, (known = { key, routes: planRoutes(d, wiring.value, effectiveScale(f)) }));
    return known!.routes;
  }
  /** Every floor with its summary, from the lowest to the highest. */
  const floorSummaries = computed(() =>
    (project.value?.floors ?? []).map((f) => {
      const d = wiredDesign(project.value!, f, wiring.value);
      return { floor: f, sum: summarize(d, wiring.value, f, routesOf(f, d)) };
    }),
  );
  /** A cable through a riser as a whole: where it runs from and to, and its length over both floors. */
  function throughRiser(id: string) {
    const p = project.value;
    const wire = wired.value?.wires.find((w) => w.id === id);
    if (!p || !wire?.through) return null;
    const origin = wire.through.leg ?? { floor: activeFloorId.value!, wire: id };
    const start = p.floors.find((f) => f.id === origin.floor)!;
    const own = start.design.wires.find((w) => w.id === origin.wire)!;
    const child = byId(start.design, own.from)!;
    const source = sourceThrough(p, start, child, own.to);
    let length = 0;
    for (const f of source ? [start, source.floor] : [start]) {
      const d = wiredDesign(p, f, wiring.value);
      const part = d.wires.find((w) => (f === start ? w.id === origin.wire : w.through?.leg?.wire === origin.wire));
      if (part) length += wireLength(d, part, wiring.value, f, routesOf(f, d));
    }
    return { start, child, source, length };
  }
  const selectedElement = computed(() => (selection.value?.type === 'element' && design.value ? byId(design.value, selection.value.id) ?? null : null));

  // ---- notices
  let noticeTimer = 0;
  function flash(text: string, kind: 'info' | 'error' = 'info') {
    notice.value = { text, kind };
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => (notice.value = null), kind === 'error' ? 7000 : 4000);
  }

  // ---- saving
  const floorTimers = new Map<string, number>();
  let settingsTimer = 0;
  let inFlight = 0;
  async function track(job: Promise<unknown>) {
    inFlight++;
    saveState.value = 'saving';
    try {
      await job;
      inFlight--;
      if (!inFlight && !floorTimers.size && !settingsTimer) saveState.value = 'saved';
    } catch (err) {
      inFlight--;
      if (err instanceof ApiError && err.code === 'READ_ONLY') return void (await lostEditing());
      saveState.value = 'error';
      flash('Saving failed: ' + (err as Error).message, 'error');
    }
  }
  /** The subscription ended while editing: goes back to what was saved, for reading only. */
  async function lostEditing() {
    const p = project.value;
    if (!p?.editable) return;
    p.editable = false;
    for (const timer of floorTimers.values()) clearTimeout(timer);
    floorTimers.clear();
    clearTimeout(settingsTimer);
    settingsTimer = 0;
    gestureFloor = null;
    const at = { floor: activeFloorId.value, mode: mode.value };
    setTool('select');
    flash('This project is read-only now, because it has no active subscription. Your last change was not saved.', 'error');
    void useSession().load().catch(() => {});
    try {
      await load(p.id);
      if (at.floor && project.value?.floors.some((f) => f.id === at.floor)) setFloor(at.floor);
      mode.value = at.mode;
    } catch {
      // Not reachable: what is on the screen can still be looked at.
      project.value = p;
    }
    saveState.value = 'saved';
  }
  function saveFloorNow(id: string) {
    clearTimeout(floorTimers.get(id));
    floorTimers.delete(id);
    const f = project.value?.floors.find((x) => x.id === id);
    if (f) return track(api.patchFloor(id, { design: f.design }));
  }
  function touch(id = activeFloorId.value) {
    if (!id || readOnly.value) return;
    saveState.value = 'dirty';
    clearTimeout(floorTimers.get(id));
    floorTimers.set(id, window.setTimeout(() => saveFloorNow(id), 700));
  }
  function saveSettingsNow() {
    clearTimeout(settingsTimer);
    settingsTimer = 0;
    if (project.value) return track(api.patchProject(project.value.id, { settings: project.value.settings }));
  }
  function touchSettings() {
    if (readOnly.value) return;
    saveState.value = 'dirty';
    clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(saveSettingsNow, 700);
  }
  async function flush() {
    await Promise.all([...[...floorTimers.keys()].map(saveFloorNow), settingsTimer ? saveSettingsNow() : null]);
  }

  // ---- undo / redo (per floor, snapshots of the design)
  /**
   * A design as it was before a change, or after one that was undone. Types of windows, doors and furniture belong to the whole project:
   * those that the change touched are kept with it (null: there was none), and so is what it moved on other floors.
   */
  interface Step {
    design: string;
    types?: Record<string, { kind: TypeKind | 'furniture'; type: AnyType | FurnitureType | null }>;
    others?: Record<string, Record<string, OpeningPlace>>;
  }
  type OpeningPlace = Pick<Opening, 'type' | 'pos' | 'width' | 'height' | 'sill' | 'arch' | 'frame' | 'windowType' | 'doorType'>;
  const placeOf = ({ type, pos, width, height, sill, arch, frame, windowType, doorType }: Opening): OpeningPlace => ({ type, pos, width, height, sill, arch, frame, windowType, doorType });
  const history = new Map<string, { undo: Step[]; redo: Step[] }>();
  function stacks() {
    const id = activeFloorId.value!;
    if (!history.has(id)) history.set(id, { undo: [], redo: [] });
    return history.get(id)!;
  }
  function syncHistory() {
    const h = activeFloorId.value ? stacks() : null;
    canUndo.value = !!h?.undo.length;
    canRedo.value = !!h?.redo.length;
  }
  function pushUndo() {
    if (!design.value) return;
    const h = stacks();
    h.undo.push({ design: JSON.stringify(design.value) });
    if (h.undo.length > 100) h.undo.shift();
    h.redo = [];
    syncHistory();
  }
  /** Of what is there in all modes of the 3D view. */
  const isSurface = () => selection.value?.type === 'face' || !!(selectedArea.value || selectedGround.value || selectedCeiling.value || selectedCover.value || selectedSide.value || selectedHatch.value || selectedCut.value);
  function restore(from: Step[], to: Step[]) {
    if (!floor.value || !from.length || readOnly.value) return;
    const risers = riserKey();
    const anchor = JSON.stringify(floor.value.design.anchor);
    const step = from.pop()!;
    const back: Step = { design: JSON.stringify(floor.value.design) };
    to.push(back);
    floor.value.design = JSON.parse(step.design);
    restoreTypes(step, back);
    if (JSON.stringify(floor.value.design.anchor) !== anchor) lineUp(floor.value);
    else shareRisers(risers);
    // A wall face or an area stays selected if it is still there: colors and textures are tried out with undo.
    if (!isSurface() && !hasType(selection.value)) selection.value = null;
    linkingSwitchId.value = null;
    connectFromId.value = null;
    syncHistory();
    touch();
  }
  /** A window or door that is there: its options are tried out with undo, too. */
  const hasType = (sel: Selection) => (sel?.type === 'opening' && !!design.value?.openings.some((o) => o.id === sel.id && (kindOf(o) || space.value))) || !!selectedStair.value || !!selectedFurniture.value;
  const undo = () => activeFloorId.value && !gestureFloor && restore(stacks().undo, stacks().redo);
  const redo = () => activeFloorId.value && !gestureFloor && restore(stacks().redo, stacks().undo);

  /** Brings the motors of a floor in line with its roller doors, and connects new ones. Returns whether there were any. */
  function updateMotors(f: Floor) {
    const added = syncMotors(f.design);
    for (const motor of added) {
      const src = pickSource(f.design, wiring.value, motor, { viaRiser: viaRiser(project.value!, f) });
      if (src) setSource(f.design, motor.id, src.id);
    }
    return added.length > 0;
  }
  /** One undoable change to the active floor's design. */
  function mutate(fn: (d: FloorDesign) => void) {
    if (!design.value || readOnly.value) return;
    pushUndo();
    const risers = riserKey();
    const before = shapesToKeep();
    fn(design.value);
    settleTypes(floor.value!);
    keepInAreas(before);
    shareRisers(risers);
    updateMotors(floor.value!);
    touch();
  }
  /** The areas and the parts of the ceiling before a change, when something is tied to them. */
  interface Shapes {
    areas: AreaShape[] | null;
    floors: AreaShape[] | null;
    covers: AreaShape[] | null;
    ceilings: AreaShape[] | null;
    sides: Sides | null;
  }
  const ceilingShapesNow = () => ceilingShapes(design.value!, effectiveScale(floor.value!));
  const shapesToKeep = (): Shapes => ({
    areas: design.value?.shafts?.length ? shapes.value : null,
    floors: design.value?.flooring?.length ? floorPatchesOf(floor.value!) : null,
    covers: design.value?.ceilingLooks?.length ? coverShapes(floor.value!) : null,
    ceilings: design.value?.ceilings?.length ? ceilingShapesNow() : null,
    sides: design.value?.ceilingSides?.length ? sidesOf(floor.value!, gapsOver(floor.value!)) : null,
  });
  /** Puts the finishes of floors, shafts, and ceilings in the areas that came in place of those before. */
  function keepInAreas(before: Shapes) {
    const d = design.value!;
    if (before.areas && d.shafts?.length) d.shafts = carryShafts(d.shafts, before.areas, shapes.value);
    // Shafts stay apart from the rooms beside them.
    if (before.floors && d.flooring?.length) d.flooring = carryFlooring(d.flooring, before.floors, floorPatchesOf(floor.value!));
    if (before.ceilings && d.ceilings?.length) d.ceilings = carryCeilings(d.ceilings, before.ceilings, ceilingShapesNow());
    // These follow from the levels, so they come last.
    if (before.covers && d.ceilingLooks?.length) d.ceilingLooks = carryFlooring(d.ceilingLooks, before.covers, coverShapes(floor.value!));
    if (before.sides && d.ceilingSides?.length) d.ceilingSides = carrySides(d.ceilingSides, before.sides, sidesOf(floor.value!, gapsOver(floor.value!)));
  }
  /**
   * For drags: one undoable change made of many small ones. Between beginGesture and endGesture the
   * design is changed directly; undo, redo and deleting wait until the drag is over.
   */
  let gestureFloor: string | null = null;
  let gestureRisers = '';
  let gestureAreas: Shapes = { areas: null, floors: null, covers: null, ceilings: null, sides: null };
  function beginGesture() {
    if (readOnly.value) return;
    pushUndo();
    gestureRisers = riserKey();
    gestureAreas = shapesToKeep();
    gestureFloor = activeFloorId.value;
  }
  function endGesture() {
    if (!gestureFloor) return;
    touch(gestureFloor);
    if (gestureFloor === activeFloorId.value) {
      settleTypes(floor.value!);
      keepInAreas(gestureAreas);
      shareRisers(gestureRisers);
      updateMotors(floor.value!);
      // Moving a switch can change which one of its group comes next.
      rebuildSwitchWires(design.value!, wiring.value);
    }
    gestureFloor = null;
  }

  // ---- risers: every floor has the same ones
  const riserKey = () => JSON.stringify(design.value ? risersOf(design.value) : []);
  /** Puts one floor's risers on another, also in what undo and redo bring back there. */
  function giveRisers(from: Floor, to: Floor) {
    const risers = mapRisers(from, to);
    if (!putRisers(to.design, risers)) return;
    const h = history.get(to.id);
    for (const list of h ? [h.undo, h.redo] : []) {
      list.forEach((saved, i) => {
        const d = JSON.parse(saved.design) as FloorDesign;
        if (putRisers(d, risers)) list[i] = { ...saved, design: JSON.stringify(d) };
      });
    }
    touch(to.id);
  }
  /** Feeds what has no supply on the other floors, now that there may be a way to a source. */
  function connectOtherFloors() {
    for (const f of project.value?.floors ?? []) {
      if (f.id === activeFloorId.value) continue;
      const before = f.design.wires.length;
      connectOrphans(f.design, wiring.value, { viaRiser: viaRiser(project.value!, f) });
      if (f.design.wires.length !== before) touch(f.id);
    }
    if (project.value) connectGenerators(project.value).forEach((id) => touch(id));
  }
  /** Brings the other floors in line after the active one's risers changed. before: riserKey() from before the change. */
  function shareRisers(before: string) {
    const p = project.value;
    const from = floor.value;
    const now = riserKey();
    if (!p || !from || now === before) return;
    for (const f of p.floors) if (f.id !== from.id) giveRisers(from, f);
    const ids = (key: string) => (JSON.parse(key) as El[]).map((r) => r.id).join();
    if (ids(now) !== ids(before)) connectOtherFloors();
  }
  /** After a floor's scale or matching point changed: puts the risers in the right place again, going by the ground floor. */
  function lineUp(f: Floor) {
    const p = project.value;
    if (!p) return;
    const ground = groundFloor(p);
    for (const other of p.floors) {
      if (other.id === ground.id || (f.id !== ground.id && f.id !== other.id)) continue;
      if (linedUp(ground, other)) giveRisers(ground, other);
    }
  }
  function setAnchor(pt: Pt) {
    const f = floor.value;
    const p = project.value;
    if (!f || !p) return;
    mutate((d) => {
      d.anchor = { x: pt.x, y: pt.y };
      lineUp(f);
    });
    setTool('select');
    const ground = groundFloor(p);
    const missing = p.floors.filter((x) => !linedUp(ground, x));
    const next = ground.design.anchor ? missing[0] : ground;
    flash(!missing.length ? 'All floors are lined up.' : `Marked. Now mark the same point on ${next.name}.`);
  }

  // ---- loading / navigation
  async function load(id: string) {
    project.value = null;
    library.value = null;
    space.value = false;
    panels.value = [];
    front.value = null;
    history.clear();
    lastTypes.window = lastTypes.door = null;
    openDoors(false);
    planned.clear();
    const p = await api.getProject(id);
    const converted: string[] = [];
    for (const f of p.floors) {
      const saved = f.design;
      f.design = normalize(saved);
      const reseated = f.design.elements.some((el, i) => el !== saved.elements[i]);
      const cut = addCuts(f);
      if (isLegacyWalls(saved?.walls) || saved?.openings?.some(isLoose) || reseated || cut) converted.push(f.id);
    }
    p.settings ??= {};
    project.value = p;
    // In case the last changes were saved on some floors only.
    const ground = groundFloor(p);
    const ids = (f: Floor) => risersOf(f.design).map((r) => r.id).sort().join();
    for (const f of p.floors) if (ids(f) !== ids(ground) && putRisers(f.design, mapRisers(ground, f))) converted.push(f.id);
    matchTypes();
    const w = resolveWiring(p.settings.wiring);
    for (const f of project.value.floors) {
      const runs = () => f.design.wires.filter((x) => x.kind === 'switch').map((x) => x.id).join();
      const before = runs();
      rebuildSwitchWires(f.design, w);
      if (runs() !== before) converted.push(f.id);
    }
    converted.forEach((fid) => touch(fid));
    showPlot.value = false;
    const last = loadPlaces().find((x) => x.project === p.id);
    activeFloorId.value = spaceFloorId.value = (p.floors.find((f) => f.id === last?.floor) ?? p.floors[0])?.id ?? null;
    mode.value = last?.mode ?? 'plan';
    setTool('select');
    space.value = last?.space === true && p.floors.length > 0;
    selection.value = null;
    syncHistory();
  }
  function setFloor(id: string) {
    showPlot.value = false;
    activeFloorId.value = spaceFloorId.value = id;
    front.value = null;
    selection.value = null;
    setTool('select');
    syncHistory();
  }
  function setTool(t: Tool) {
    if (readOnly.value && t !== 'select' && t !== 'ruler') return;
    if (t === 'stair' && !(floor.value && floorAbove(project.value!, floor.value))) return flash('Stairs lead to the floor above, and there is none yet: add it first, with + beside the floors.', 'error');
    // Finishes are cut in 3D only.
    if (t === 'cut' && !space.value) return;
    // Tools work on the plan; doors and windows can be placed in 3D as well.
    if (t !== 'select' && !(space.value && SPACE_TOOLS.includes(t))) space.value = false;
    tool.value = t;
    twinOfId.value = null;
    linkingSwitchId.value = null;
    connectFromId.value = null;
    // What is selected is what will be cut.
    if (t !== 'select' && !(t === 'cut' && isSurface())) selection.value = null;
  }
  function setSpace(on: boolean) {
    if (on === space.value) return;
    setTool('select');
    if (on) selection.value = null;
    if (!on && selection.value?.type === 'furniture' && mode.value !== 'furniture') selection.value = null;
    // Doors and windows are changed in 1 · Plan there.
    if (!on && (selection.value?.type === 'opening' || selection.value?.type === 'stair') && mode.value !== 'plan') selection.value = null;
    if (!on) {
      const type = selection.value?.type;
      if (type === 'ground') selection.value = selectedArea.value && { type: 'area', id: selectedArea.value.key };
      else if (type === 'cover') selection.value = selectedCeiling.value && { type: 'ceiling', id: selectedCeiling.value.key };
      else if (type === 'face' || type === 'ceilingSide' || selectedCut.value) selection.value = null;
    }
    space.value = on;
  }
  /** Selects a wall face, a piece of the floor or the ceiling, an upright face of it, a cut, an access door, a stair, furniture, or a door or window in 3D, on whichever floor it is; what is shown there stays. Null for none. */
  function selectSurface(at: { type: 'face' | 'ground' | 'cover' | 'ceilingSide' | 'hatch' | 'opening' | 'stair' | 'furniture' | 'wallCut' | 'floorCut' | 'ceilingCut'; floor: string; key: string } | null) {
    if (!at) {
      if (selection.value?.type === 'opening' || selection.value?.type === 'stair' || selection.value?.type === 'furniture' || isSurface()) selection.value = null;
      return;
    }
    toFloorInSpace(at.floor);
    showPanel(null);
    pickInBox(null);
    selection.value = { type: at.type, id: at.key };
  }
  /** Works on another floor in 3D: what is shown there stays, and so does the tool. */
  function toFloorInSpace(id: string) {
    if (id === activeFloorId.value) return;
    const [shown, now] = [spaceFloorId.value, tool.value];
    setFloor(id);
    spaceFloorId.value = shown;
    tool.value = now;
  }
  /** Opens the wall or column of the selected face on the plan, where it can be changed. */
  function showFaceOnPlan() {
    const seg = selectedFace.value?.segs[0];
    if (!seg) return;
    setSpace(false);
    setMode('plan');
    selection.value = design.value!.columns?.some((c) => c.id === seg.wall.id) ? { type: 'column', id: seg.wall.id } : { type: 'wall', id: seg.wall.id, seg: seg.index };
  }
  /** Goes to the plan with the selected door, window, stair or furniture still selected. */
  function showOpeningOnPlan() {
    const at = selection.value;
    if (at?.type !== 'opening' && at?.type !== 'stair' && at?.type !== 'furniture') return;
    setSpace(false);
    setMode(at.type === 'furniture' ? 'furniture' : 'plan');
    selection.value = at;
  }
  /** In 3D: puts a door or window on a floor that may not be the active one, and selects it. The tool stays, for the next one. */
  function placeInSpace(floorId: string, opening: Omit<Opening, 'id'>) {
    if (readOnly.value) return;
    const [shown, now] = [spaceFloorId.value, tool.value];
    if (floorId !== activeFloorId.value) setFloor(floorId);
    spaceFloorId.value = shown;
    tool.value = now;
    selection.value = { type: 'opening', id: addOpening(facingIn(opening)) };
  }
  /** Doors that are shown open in 3D: all of them, or none, except these. Only for looking, so not part of the project. */
  const doorsOpen = ref(false);
  const otherDoors = ref<string[]>([]);
  const isDoorOpen = (id: string) => doorsOpen.value !== otherDoors.value.includes(id);
  function openDoors(on: boolean) {
    doorsOpen.value = on;
    otherDoors.value = [];
  }
  const toggleDoor = (id: string) => void (otherDoors.value = otherDoors.value.includes(id) ? otherDoors.value.filter((x) => x !== id) : [...otherDoors.value, id]);
  function setMode(m: Mode) {
    mode.value = m;
    front.value = null;
    setTool('select');
    // In 3D, wall faces, areas, ceilings, stairs, furniture, doors and windows are there in all of them.
    if (selection.value?.type !== 'face' && !(space.value && (selection.value?.type === 'opening' || selectedStair.value || selectedFurniture.value || isSurface()))) selection.value = null;
  }

  // ---- wiring edits
  function placeElement(kind: ElKind, pt: Pt, rot: number) {
    if (readOnly.value) return;
    const el: El = { id: uid(), kind, x: pt.x, y: pt.y, rot };
    if (kind === 'local_box') el.boxType = toolOpts.boxType;
    if (kind === 'socket' && toolOpts.height != null) el.height = toolOpts.height;
    if (canBeWireOut(kind) && toolOpts.wireOut[kind]) el.wireOut = true;
    else if (kind === 'socket' && toolOpts.count > 1) el.count = toolOpts.count;
    const twin = kind === 'switch' && twinOfId.value ? byId(design.value!, twinOfId.value) : undefined;
    if (kind === 'switch') el.controls = [...(twin?.controls ?? [])];
    const via = viaRiser(project.value!, floor.value!);
    let moved = 0;
    mutate((d) => {
      d.elements.push(el);
      if (needsSupply(el)) {
        const src = pickSource(d, wiring.value, el, { direct: toolOpts.direct, viaRiser: via });
        if (src) setSource(d, el.id, src.id);
      }
      // A main box takes over what went to one on another floor.
      if (kind === 'main_box') {
        const risers = new Set(risersOf(d).map((r) => r.id));
        for (const w of [...d.wires]) if (risers.has(w.to) && w.from !== el.id && byId(d, w.from)?.kind !== 'main_box' && !setSource(d, w.from, el.id)) moved++;
      }
      connectOrphans(d, wiring.value, { viaRiser: via });
      rebuildSwitchWires(d, wiring.value);
    });
    if (kind === 'main_box' || kind === 'power_entry' || kind === 'generator') connectOtherFloors();
    if (moved) flash(`${moved} ${moved === 1 ? 'cable' : 'cables'} now ${moved === 1 ? 'goes' : 'go'} to this main box instead of the riser.`);
    if (kind === 'riser') {
      const others = project.value!.floors.filter((f) => !linedUp(floor.value!, f));
      flash(others.length ? `Riser added to every floor. Its place on ${others.map((f) => f.name).join(', ')} is a guess: line up the floors in 1 · Plan.` : 'Riser added to every floor, in the same place.');
    }
    if (twin) {
      setTool('select');
      selection.value = { type: 'element', id: el.id };
      flash(`${groupOf(design.value!, el).length} switches now control the same lights and fans.`);
    } else if (kind === 'switch') {
      selection.value = { type: 'element', id: el.id };
      linkingSwitchId.value = el.id;
      flash('Click the lights and fans this switch controls. Esc when done.');
    }
    return el;
  }

  function connect(childId: string, sourceId: string) {
    if (!design.value || readOnly.value) return false;
    const child = byId(design.value, childId);
    const riser = !!child && byId(design.value, sourceId)?.kind === 'riser' && needsSupply(child);
    const leadsTo = (generator: boolean) => riser && !!sourceThrough(project.value!, floor.value!, child, sourceId, generator);
    // Utility comes first: to the generator if there is none that way, or if the box has its supply from there already.
    const backup = leadsTo(true) && (!leadsTo(false) || supplyWire(design.value, childId)?.to === sourceId);
    if (riser && !backup && !leadsTo(false)) {
      flash(`This riser does not lead to a ${child.kind === 'main_box' ? 'main box, power entry or generator' : 'main box'} that can feed it from another floor.`, 'error');
      return false;
    }
    pushUndo();
    const err = setSource(design.value, childId, sourceId, backup);
    if (err) {
      stacks().undo.pop();
      syncHistory();
      flash(err, 'error');
      return false;
    }
    rebuildSwitchWires(design.value, wiring.value);
    touch();
    return true;
  }

  function directToMain(id: string) {
    const d = design.value;
    const el = d && byId(d, id);
    if (!d || !el) return;
    const main = pickSource(d, wiring.value, el, { direct: true, viaRiser: viaRiser(project.value!, floor.value!) });
    if (!main) return flash('Place a main box first, or a riser to one on another floor.', 'error');
    connect(id, main.id);
  }

  function toggleSwitchLink(switchId: string, lightId: string) {
    let box: El | null = null;
    mutate((d) => {
      const sw = byId(d, switchId);
      if (!sw) return;
      const linked = sw.controls?.includes(lightId);
      // Switches that work together keep the same lights.
      for (const s of groupOf(d, sw)) s.controls = linked ? s.controls!.filter((id) => id !== lightId) : [...(s.controls ?? []), lightId];
      if (!linked && wiring.value.switchMode === 'via_box') box = joinSwitchBox(d, lightId, sw.controls!);
      rebuildSwitchWires(d, wiring.value);
    });
    if (box) flash(`The fan is now fed from ${elementName(design.value!, box)}, like the lights on this switch.`);
  }
  /** Starts placing another switch for the same lights. */
  function addTwin(switchId: string) {
    setTool('switch');
    twinOfId.value = switchId;
  }
  /** Takes a switch out of its group, by unlinking its lights from it alone. */
  function separateSwitch(switchId: string) {
    mutate((d) => {
      const sw = byId(d, switchId);
      if (sw) sw.controls = [];
      rebuildSwitchWires(d, wiring.value);
    });
  }

  /** Makes a socket or light a cable end, or back. A light moves from the ceiling to a wall close by, if there is one. */
  function setWireOut(id: string, on: boolean) {
    mutate((d) => {
      const el = byId(d, id);
      if (!el || !canBeWireOut(el.kind)) return;
      const mounted = isWallMounted(el);
      el.wireOut = on || undefined;
      const spot = !mounted && on && snapToFace(el, d.walls, WALL_REACH / effectiveScale(floor.value!));
      if (spot) Object.assign(el, spot.pt, { rot: spot.rot });
      // The height was for where it was.
      if (isWallMounted(el) !== mounted) el.height = undefined;
    });
  }

  function setBoxType(id: string, type: BoxType) {
    mutate((d) => {
      const box = byId(d, id);
      if (!box) return;
      box.boxType = type;
      d.wires = d.wires.filter((w) => w.kind === 'switch' || w.to !== id || allowedSource(byId(d, w.from)!, box));
      connectOrphans(d, wiring.value, { viaRiser: viaRiser(project.value!, floor.value!) });
      rebuildSwitchWires(d, wiring.value);
    });
  }

  // ---- main box
  function updatePanel(boxId: string, patch: Partial<PanelSetup>) {
    mutate((d) => {
      const box = byId(d, boxId);
      if (box) box.panel = { ...panelOf(box), ...patch };
    });
  }
  /** undefined in the patch goes back to automatic. */
  function updateCircuit(boxId: string, id: string, patch: CircuitSetup) {
    const box = design.value && byId(design.value, boxId);
    if (!box) return;
    const circuits = { ...panelOf(box).circuits };
    const next = Object.fromEntries(Object.entries({ ...circuits[id], ...patch }).filter(([, v]) => v !== undefined)) as CircuitSetup;
    if (Object.keys(next).length) circuits[id] = next;
    else delete circuits[id];
    updatePanel(boxId, { circuits });
  }

  function removeSelection() {
    const sel = selection.value;
    if (!sel || !design.value || gestureFloor || readOnly.value) return;
    if (sel.type === 'face') return;
    if (sel.type === 'ground' || sel.type === 'cover') return;
    if (sel.type === 'ceiling') return flash('A part of the ceiling follows from the walls and ceiling separators around it: delete a separator, or lower it by 0.');
    if (sel.type === 'ceilingSide') return flash('This face is there because the ceilings beside it have different heights: change those instead.');
    if (sel.type === 'hatch') return flash('An access door belongs to the junction box above it: move or delete the box in 3 · Wiring.');
    if (sel.type === 'area') return flash('An area follows from the walls around it: delete a wall or a label instead.');
    if (sel.type === 'wall') return removeSelectedWallPart(sel);
    if (sel.type === 'wire') {
      const w = design.value.wires.find((x) => x.id === sel.id);
      if (!w) return flash('This cable comes from another floor: disconnect it there.', 'error');
      if (w?.kind === 'switch') return flash('Switch runs follow the switch: unlink the lights or fans on the switch instead.', 'error');
    }
    const motor = selectedElement.value?.kind === 'roller_motor';
    mutate((d) => {
      const door = sel.type === 'element' && d.openings.find((o) => o.id === byId(d, sel.id)?.opening);
      // Without its motor, a roller door is one that is moved by hand.
      if (door) door.manual = true;
      else if (sel.type === 'element') removeElement(d, wiring.value, sel.id);
      else if (sel.type === 'opening') d.openings = d.openings.filter((o) => o.id !== sel.id);
      else if (sel.type === 'room') d.rooms = d.rooms.filter((r) => r.id !== sel.id);
      else if (sel.type === 'wallCut') putWallCuts(d, (d.wallCuts ?? []).filter((c) => c.id !== sel.id));
      else if (isLine(sel.type)) d[SEPARATORS[sel.type]] = d[SEPARATORS[sel.type]]?.filter((s) => s.id !== sel.id);
      else if (sel.type === 'column') {
        d.columns = d.columns?.filter((c) => c.id !== sel.id);
        d.finishes = d.finishes?.filter((f) => f.wall !== sel.id);
        d.wallCuts = d.wallCuts?.filter((c) => !c.points.some((p) => p.wall === sel.id));
      } else if (sel.type === 'beam') d.beams = d.beams?.filter((b) => b.id !== sel.id);
      else if (sel.type === 'stair') d.stairs = d.stairs?.filter((s) => s.id !== sel.id);
      else if (sel.type === 'furniture') d.furniture = d.furniture?.filter((x) => x.id !== sel.id);
      else if (sel.type === 'dimension') d.dimensions = d.dimensions?.filter((x) => x.id !== sel.id);
      else if (sel.type === 'wire') d.wires = d.wires.filter((w) => w.id !== sel.id);
    });
    if (motor) flash('The roller door is now moved by hand. Set it to automatic again in 1 · Plan.');
    selection.value = null;
    linkingSwitchId.value = null;
  }

  // ---- wall edits
  /** Every change to walls other than a drag goes through here: connected walls stay together, and openings, separators, dimensions, furniture and wiring elements follow. */
  function changeWalls(d: FloorDesign, edit: wallEdit.WallEdit, opts?: Parameters<typeof editWalls>[2]) {
    const { walls, follow } = editWalls(d.walls, edit, opts);
    putWalls(d, walls, follow);
  }
  /** Puts changed walls in the drawing, with everything that is attached to them. follow: where each old segment went, if they were cut or joined. */
  function putWalls(d: FloorDesign, walls: Wall[], follow?: wallEdit.FollowSegment) {
    const before = { ...d };
    d.openings = carryOpenings(d.openings, d.walls, walls, follow);
    d.elements = carryElements(d.elements, d.walls, walls, follow);
    if (d.furniture) d.furniture = carryFurniture(d.furniture, d.walls, walls, follow);
    if (d.separators) d.separators = carrySeparators(d.separators, d.walls, walls, follow);
    if (d.ceilingSeparators) d.ceilingSeparators = carrySeparators(d.ceilingSeparators, d.walls, walls, follow);
    if (d.floorCuts) d.floorCuts = carrySeparators(d.floorCuts, d.walls, walls, follow);
    if (d.ceilingCuts) d.ceilingCuts = carrySeparators(d.ceilingCuts, d.walls, walls, follow);
    if (d.finishes) d.finishes = carryFinishes(d.finishes, d.walls, walls, follow);
    if (d.wallCuts) d.wallCuts = carryWallCuts(d.wallCuts, d.walls, walls, follow);
    d.walls = walls;
    if (d.dimensions) d.dimensions = carryDimensions(d.dimensions, before, d, follow);
  }
  /** Deletes the selected point, else the selected segment, else the whole wall. */
  function removeSelectedWallPart({ id, point, seg }: { id: string; point?: number; seg?: number }) {
    const wall = design.value?.walls.find((w) => w.id === id);
    if (!wall) return;
    const whole = seg == null || wall.thickness.length === 1;
    const edit = point != null ? wallEdit.removePoint(id, point) : whole ? wallEdit.removeWall(id) : wallEdit.removeSegment(id, seg);
    mutate((d) => changeWalls(d, edit));
    selection.value = null;
  }
  function removeWall(id: string) {
    removeSelectedWallPart({ id });
  }
  /** Breaks the selected wall at its selected point. */
  function splitWallAtSelection() {
    const sel = selection.value;
    const wall = sel?.type === 'wall' && design.value?.walls.find((w) => w.id === sel.id);
    if (!sel || !wall || sel.point == null) return;
    const closed = isClosed(wall);
    mutate((d) => changeWalls(d, wallEdit.splitWall(wall.id, sel.point!)));
    selection.value = { type: 'wall', id: wall.id };
    flash(`${closed ? 'The outline is open here now' : 'Split into two walls'}. Alt-drag the point to pull the ends apart.`);
  }
  /** thickness in plan units; seg is one segment or 'all'. */
  function setWallThickness(id: string, seg: number | 'all', thickness: number) {
    mutate((d) => changeWalls(d, wallEdit.setThickness(id, seg, thickness)));
  }
  function addWallSegment(a: Pt, b: Pt, thickness: number) {
    mutate((d) => changeWalls(d, wallEdit.addSegment(a, b, thickness), { hold: [a, b] }));
  }
  /**
   * Last step of dragging a wall point: an end dropped on another wall's end joins it.
   * ties: the connections the walls had during the drag.
   */
  function finishWallDrag(v: Vertex, ties: Ties) {
    const d = design.value;
    const at = d?.walls.find((w) => w.id === v.id)?.points[v.idx];
    if (!d || !at) return;
    const shape = () => d.walls.length + ':' + d.walls.find((w) => w.id === v.id)?.points.length;
    const before = shape();
    const alone = nodeOf(ties, v).length === 1;
    changeWalls(d, alone ? wallEdit.mergeWalls({ at: [at], keepId: v.id }) : wallEdit.tidy, { ties, hold: [at] });
    if (!d.walls.some((w) => w.id === v.id)) selection.value = null;
    else if (shape() !== before) selection.value = { type: 'wall', id: v.id };
  }

  // ---- separators
  function addSeparatorPiece(a: Pt, b: Pt, kind: LineKind = 'separator') {
    const list = SEPARATORS[kind];
    mutate((d) => (d[list] = addPiece(d[list] ?? [], a, b, d.walls)));
    if (kind !== 'floorCut') view[kind === 'separator' ? 'areas' : 'ceilings'] = true;
  }
  /** Last step of dragging a point: pieces that were dragged to nothing go away. */
  function finishSeparatorDrag(kind: LineKind) {
    const list = SEPARATORS[kind];
    const tidied = tidySeparators(design.value?.[list] ?? []);
    if (design.value) design.value[list] = tidied;
    if (selection.value?.type === kind && !tidied.some((s) => s.id === selection.value!.id)) selection.value = null;
  }

  // ---- columns and beams
  /** Where a column goes; its shape and size are those chosen for the tool, in meters there. */
  function addColumn(at: Pick<Column, 'x' | 'y' | 'rot'>) {
    if (!floor.value) return;
    const { shape, width, depth } = toolOpts.column;
    const scale = effectiveScale(floor.value);
    mutate((d) => (d.columns = [...(d.columns ?? []), { id: uid(), x: at.x, y: at.y, rot: at.rot, shape, width: width / scale, depth: depth / scale }]));
    view.structure = true;
  }
  function addBeam(a: Pt, b: Pt) {
    if (!floor.value) return;
    const { width, depth } = toolOpts.beam;
    const scale = effectiveScale(floor.value);
    mutate((d) => (d.beams = [...(d.beams ?? []), { id: uid(), a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, width: width / scale, depth }]));
    view.structure = true;
  }
  const changeColumn = (id: string, patch: Partial<Column>) => mutate((d) => (d.columns = d.columns?.map((c) => (c.id === id ? { ...c, ...patch } : c))));
  const changeBeam = (id: string, patch: Partial<Beam>) => mutate((d) => (d.beams = d.beams?.map((b) => (b.id === id ? { ...b, ...patch } : b))));

  // ---- stairs
  /** Where a stair goes; the rest is what was chosen for the tool. The rot there is how far it is turned from the wall that it goes along. */
  function addStair(at: Pick<Stair, 'x' | 'y' | 'rot'>) {
    if (!floor.value || readOnly.value) return;
    const id = uid();
    mutate((d) => (d.stairs = [...(d.stairs ?? []), { ...toolOpts.stair, ...at, id }]));
    view.structure = true;
    // There is rarely more than one: on to its settings.
    setTool('select');
    selection.value = { type: 'stair', id };
  }
  /** What is set to undefined is left to what is usual. */
  function changeStair(id: string, patch: Partial<Stair>) {
    mutate((d) => (d.stairs = d.stairs?.map((s) => (s.id === id ? (JSON.parse(JSON.stringify({ ...s, ...patch })) as Stair) : s))));
    // The next one starts out the same.
    const next = design.value?.stairs?.find((s) => s.id === id);
    if (!next || readOnly.value) return;
    const { id: _, x: _x, y: _y, rot: _rot, count: _count, before: _before, ...look } = next;
    toolOpts.stair = { ...look, rot: toolOpts.stair.rot };
  }

  // ---- dimensions
  function addDimension(dimension: Omit<Dimension, 'id'>) {
    mutate((d) => (d.dimensions = [...(d.dimensions ?? []), { id: uid(), ...dimension }]));
    view.dimensions = true;
  }
  /** Makes a dimension this long, in plan units, by moving the wall, door or window that one of its points is on. */
  function setDimensionLength(id: string, length: number, end: DimensionEnd) {
    const d = design.value;
    const dimension = d?.dimensions?.find((x) => x.id === id);
    if (!d || !dimension || readOnly.value || !floor.value?.scale) return;
    const change = resizeDimension(d, dimension, end, length, 0.2 / floor.value.scale);
    if ('error' in change) flash(change.error, 'error');
    else if ('walls' in change) mutate((x) => putWalls(x, change.walls));
    else if ('opening' in change) updateOpening(change.opening, change.patch);
  }

  // ---- doors and windows
  /** A roller door with its motor indoors, or a window with its inside there, where that is clear; anything else as it is. */
  function facingIn<T extends Omit<Opening, 'id'>>(opening: T): T {
    const walls = design.value!.walls;
    return opening.type !== 'door' ? motorInside(opening, walls, (el) => !!areaOfElement(areas.value, el, wallSegments(walls))) : opening;
  }
  function setOpeningType(id: string, type: Opening['type']) {
    const o = design.value?.openings.find((x) => x.id === id);
    if (!o || o.type === type) return;
    const { flipSide } = facingIn({ ...o, type });
    updateOpening(id, { type, flipSide, height: null, sill: null, arch: undefined, frame: null, windowType: undefined, doorType: undefined });
  }
  /** Returns its id. A window or door gets the type that was used last. */
  function addOpening(opening: Omit<Opening, 'id'>) {
    const id = uid();
    mutate((d) => {
      const o: Opening = { id, ...opening };
      const kind = kindOf(o);
      if (kind) Object.assign(o, sizeFrom(kind, typeForNew(kind), effectiveScale(floor.value!)));
      d.openings.push(o);
    });
    return id;
  }
  function updateOpening(id: string, patch: Partial<Opening>) {
    mutate((d) => {
      const before = { ...d };
      d.openings = d.openings.map((o) => (o.id === id ? { ...o, ...patch } : o));
      if (d.dimensions) d.dimensions = carryDimensions(d.dimensions, before, d);
    });
  }
  /** width in plan units. The opening grows from its middle, and shifts if something is in the way. */
  function setOpeningWidth(id: string, width: number) {
    const d = design.value;
    const at = d && placeOpenings(d.openings, d.walls).find((x) => x.opening.id === id);
    if (!at) return;
    const pos = findRoom(at.seg, d.walls, d.openings, (at.from + at.to) / 2, width, id);
    if (pos === null) return flash('There is not enough free wall for that width.', 'error');
    updateOpening(id, { pos, width });
  }

  // ---- types of windows and doors: they belong to the project, and all of one type are the same
  const windowTypes = computed(() => project.value?.settings.windows ?? []);
  const doorTypes = computed(() => project.value?.settings.doors ?? []);
  const typesOf = (kind: TypeKind): AnyType[] => (kind === 'window' ? windowTypes.value : doorTypes.value);
  function typeOf(o: Opening): AnyType | undefined {
    const [kind, id] = [kindOf(o), typeIdOf(o)];
    return kind && id ? typesOf(kind).find((t) => t.id === id) : undefined;
  }
  const lastTypes = reactive<Record<TypeKind, string | null>>({ window: null, door: null });
  /** For the next one: the type that was used last, or null when there is none yet. */
  const nextType = (kind: TypeKind): AnyType | null => typesOf(kind).find((t) => t.id === lastTypes[kind]) ?? typesOf(kind)[typesOf(kind).length - 1] ?? null;
  interface Typed {
    floor: Floor;
    opening: Opening;
  }
  /** Every window or door of a type, on all floors. */
  const usesOf = (type: string): Typed[] => (project.value?.floors ?? []).flatMap((f) => f.design.openings.filter((o) => typeIdOf(o) === type).map((opening) => ({ floor: f, opening })));
  /** Changes a type, adds it, or takes it away (null). step: of the undo list, that remembers how it was. */
  function putType<K extends TypeKind | 'furniture'>(kind: K, id: string, type: (K extends TypeKind ? AnyType : FurnitureType) | null, step: Step | undefined = stacks().undo[stacks().undo.length - 1]) {
    const p = project.value!;
    const list: (AnyType | FurnitureType)[] = kind === 'furniture' ? furnitureTypes.value : typesOf(kind);
    if (step && !(id in (step.types ??= {}))) step.types[id] = { kind, type: copyOf(list.find((t) => t.id === id) ?? null) };
    const types = !type ? list.filter((t) => t.id !== id) : list.some((t) => t.id === id) ? list.map((t) => (t.id === id ? type : t)) : [...list, type];
    p.settings = { ...p.settings, [kind === 'furniture' ? 'furniture' : TYPE_KINDS[kind as TypeKind].key]: types };
    touchSettings();
  }
  const copyOf = <T>(x: T): T => JSON.parse(JSON.stringify(x));
  const named = (kind: TypeKind, look: AnyLook) => ({ ...copyOf(look), id: uid(), name: nextName(kind, typesOf(kind)) }) as AnyType;
  /** The type for one that is placed now. */
  function typeForNew(kind: TypeKind): AnyType {
    const known = nextType(kind);
    if (known) return known;
    const type = named(kind, freshLook(kind));
    putType(kind, type.id, type);
    lastTypes[kind] = type.id;
    return type;
  }
  /** After a change to the plan or in 3D: windows and doors that got another size there. When all of a type did, it is the type that changes; else they get one of their own. */
  function settleTypes(f: Floor, step?: Step) {
    const scale = effectiveScale(f);
    const changed = new Map<string, { kind: TypeKind; type: AnyType; width: number; height: number; openings: Opening[] }>();
    for (const o of f.design.openings) {
      const [kind, type] = [kindOf(o), typeOf(o)];
      if (!kind || !type || (Math.abs(o.width * scale - type.width) < 5e-4 && Math.abs(openingHeight(o) - type.height) < 5e-4)) continue;
      const [width, height] = [Math.round(o.width * scale * 1000) / 1000, openingHeight(o)];
      const key = `${type.id} ${width} ${height}`;
      const known = changed.get(key);
      if (known) known.openings.push(o);
      else changed.set(key, { kind, type, width, height, openings: [o] });
    }
    for (const { kind, type, width, height, openings } of changed.values()) {
      const all = openings.length === usesOf(type.id).length;
      const next = { ...(all ? type : named(kind, type)), width, height };
      putType(kind, next.id, next, step);
      if (!all) lastTypes[kind] = next.id;
      // They keep the width that they have, to the last digit.
      for (const o of openings) Object.assign(o, sizeFrom(kind, next, scale), { width: o.width });
    }
  }
  /** Changes windows and doors of a floor; the dimensions at them follow. */
  function putOpenings(d: FloorDesign, openings: Opening[]) {
    const before = { ...d };
    d.openings = openings;
    if (d.dimensions) d.dimensions = carryDimensions(d.dimensions, before, d);
  }
  /** Puts back the types, and the windows and doors on other floors, that a step was about. back: remembers how they were until now. */
  function restoreTypes(step: Step, back: Step) {
    const p = project.value!;
    for (const [id, places] of Object.entries(step.others ?? {})) {
      const f = p.floors.find((x) => x.id === id);
      if (!f) continue;
      const was: Record<string, OpeningPlace> = {};
      putOpenings(f.design, f.design.openings.map((o) => {
        const place = places[o.id];
        if (!place || o.type !== place.type) return o;
        was[o.id] = placeOf(o);
        return { ...o, ...place };
      }));
      (back.others ??= {})[id] = was;
      touch(id);
    }
    for (const [id, { kind, type }] of Object.entries(step.types ?? {})) {
      if (kind === 'furniture') {
        // Used on another floor by now, it has to stay.
        putType(kind, id, type || !furnitureUses(id).length ? (type as FurnitureType | null) : furnitureTypes.value.find((t) => t.id === id) ?? null, back);
        continue;
      }
      const inUse = !type && usesOf(id).length > 0;
      putType(kind, id, inUse ? typesOf(kind).find((t) => t.id === id) ?? null : (type as AnyType | null), back);
    }
    // What is put back may be older than the last change to a type, made on another floor.
    matchTypes();
  }
  /** Gives every window and door the size of its type, where that is not so. One whose type is gone becomes a plain one. */
  function matchTypes() {
    for (const f of project.value!.floors) {
      const scale = effectiveScale(f);
      let changed = false;
      const openings = f.design.openings.map((o) => {
        const kind = kindOf(o);
        if (!kind || !typeIdOf(o)) return o;
        const type = typeOf(o);
        const next = type ? sizeFrom(kind, type, scale) : untyped(kind);
        const same = type && Math.abs(o.width - next.width!) * scale < 5e-4 && openingHeight(o) === type.height && (o.arch || undefined) === next.arch && (kind !== 'door' || o.frame === next.frame);
        if (same) return o;
        changed = true;
        return { ...o, ...next };
      });
      if (!changed) continue;
      putOpenings(f.design, openings);
      touch(f.id);
    }
  }
  /**
   * Gives these windows or doors this type, wherever they are, as one change on the active floor. Says so and changes nothing
   * when one of them has no room for its size. sill: for all of them, in meters. more: for each of them.
   */
  function giveType(kind: TypeKind, uses: Typed[], type: AnyType, sill?: number, more?: Partial<Opening>): boolean {
    if (readOnly.value || !floor.value) return false;
    const { one } = TYPE_KINDS[kind];
    const next = new Map<string, Opening[]>();
    for (const { floor: f, opening: o } of uses) {
      const scale = effectiveScale(f);
      const size = sizeFrom(kind, type, scale);
      const now = next.get(f.id) ?? f.design.openings;
      const at = placeOpenings([o], f.design.walls)[0];
      const where = f.id === activeFloorId.value ? '' : ` on ${f.name}`;
      const bottom = sill ?? openingSill(o);
      if (bottom + type.height > f.ceiling_height + 1e-6 && bottom + type.height > openingSill(o) + openingHeight(o) + 1e-6) {
        flash(`A ${one}${where} would be higher than the ceiling.`, 'error');
        return false;
      }
      let pos = o.pos;
      if (at && Math.abs(size.width - o.width) * scale > 5e-4) {
        const room = findRoom(at.seg, f.design.walls, now, (at.from + at.to) / 2, size.width, o.id);
        if (room === null) {
          flash(`There is not enough free wall for that width around a ${one}${where}.`, 'error');
          return false;
        }
        pos = room;
      }
      next.set(f.id, now.map((x) => (x.id === o.id ? { ...x, ...size, pos, ...(sill !== undefined && { sill }), ...more } : x)));
    }
    mutate((d) => {
      const step = stacks().undo[stacks().undo.length - 1];
      putType(kind, type.id, type);
      lastTypes[kind] = type.id;
      for (const [id, openings] of next) {
        const own = id === activeFloorId.value;
        const target = own ? d : project.value!.floors.find((x) => x.id === id)!.design;
        const changed = target.openings.filter((o, i) => JSON.stringify(placeOf(o)) !== JSON.stringify(placeOf(openings[i])));
        if (!changed.length && !(own && more)) continue;
        if (!own) (step.others ??= {})[id] = Object.fromEntries(changed.map((o) => [o.id, placeOf(o)]));
        putOpenings(target, openings);
        if (!own) touch(id);
      }
    });
    return true;
  }
  const openingHere = (id: string) => design.value?.openings.find((o) => o.id === id);
  /** Until it has a type, it did not matter which side of a window is inside. */
  const facingOf = (o: Opening): Partial<Opening> => (typeOf(o) || o.type !== 'window' ? {} : { flipSide: facingIn(o).flipSide });
  function giveOwnType(kind: TypeKind, o: Opening, look: AnyLook, sill?: number) {
    return giveType(kind, [{ floor: floor.value!, opening: o }], named(kind, look), sill, facingOf(o));
  }
  /** Changes what a window or door looks like, together with all others of its type. sill: for all of them, too. */
  function changeType(id: string, patch: Partial<Omit<WindowType, 'id'>> | Partial<Omit<DoorType, 'id'>>, sill?: number) {
    const o = openingHere(id);
    const kind = o && kindOf(o);
    if (!kind || readOnly.value) return false;
    const type = typeOf(o);
    if (type) return giveType(kind, usesOf(type.id), { ...type, ...patch } as AnyType, sill);
    return giveOwnType(kind, o, { ...lookFrom(o, o.width * effectiveScale(floor.value!)), ...patch } as AnyType, sill);
  }
  /** Gives one window or door another type. */
  function setType(id: string, type: string) {
    const o = openingHere(id);
    const kind = o && kindOf(o);
    const to = kind && typesOf(kind).find((t) => t.id === type);
    if (kind && to && typeIdOf(o) !== type) giveType(kind, [{ floor: floor.value!, opening: o }], to, undefined, facingOf(o));
  }
  /** Gives one window or door a type of its own, that starts out the same. */
  function separateType(id: string) {
    const o = openingHere(id);
    const [kind, type] = o ? [kindOf(o), typeOf(o)] : [];
    if (o && kind && type) giveOwnType(kind, o, type);
  }
  const unusedTypes = (kind: TypeKind) => typesOf(kind).filter((t) => !usesOf(t.id).length);
  function removeUnusedTypes(kind: TypeKind) {
    const gone = unusedTypes(kind);
    if (gone.length) mutate(() => gone.forEach((t) => putType(kind, t.id, null)));
  }

  // ---- furniture: all of one type are the same, as with doors. Nothing has to be brought in line when a type changes: it says all.
  const furnitureTypes = computed(() => project.value?.settings.furniture ?? []);
  const lookOfFurniture = (item: Pick<Furniture, 'category' | 'type'>): FurnitureLook => lookOf(item, furnitureTypes.value);
  const selectedFurniture = computed(() => (selection.value?.type === 'furniture' ? design.value?.furniture?.find((x) => x.id === selection.value!.id) ?? null : null));
  /** All of a type, on all floors. */
  const furnitureUses = (type: string) => (project.value?.floors ?? []).flatMap((f) => (f.design.furniture ?? []).filter((x) => x.type === type));
  const furnitureTypesOf = (category: FurnitureCategory) => furnitureTypes.value.filter((t) => categoryOf(t) === category);
  const carryFurniture = (items: Furniture[], before: Wall[], after: Wall[], follow?: wallEdit.FollowSegment) =>
    carryBacked(items, (x) => hasBack(lookOfFurniture(x)) && (!x.free || !!lookOfFurniture(x).model.mounted), AGAINST / effectiveScale(floor.value!), before, after, follow);
  /** What the tool places: a type, or a model that has no type yet (null). */
  function furnitureChoice(category: FurnitureCategory): { type: FurnitureType | null; look: FurnitureLook } {
    const all = furnitureTypesOf(category);
    const chosen = toolOpts.furniture[category];
    const type = chosen && !chosen.type ? null : all.find((t) => t.id === chosen?.type) ?? all[all.length - 1] ?? null;
    return { type, look: type ? lookOfFurniture({ category, type: type.id }) : plainLook(category, (chosen && modelById(chosen.model)) || undefined) };
  }
  const chooseFurniture = (category: FurnitureCategory, model: string, type: string | null = null) => void (toolOpts.furniture[category] = { model, type });
  /** A new type with this look, or the one that there is when it looks exactly the same. */
  function furnitureTypeFor({ model, values }: FurnitureLook, fresh = false): FurnitureType {
    const same = !fresh && furnitureTypes.value.find((t) => t.model === model.id && JSON.stringify(valuesFor(model, t.values)) === JSON.stringify(values));
    if (same) return same;
    const type = { id: uid(), name: nextFurnitureName(model.category, furnitureTypes.value), model: model.id, values: copyOf(values) };
    putType('furniture', type.id, type);
    return type;
  }
  /** Puts the furniture of the tool on the plan. The tool stays, for the next one. */
  function addFurniture(at: Spot) {
    const category = tool.value;
    if (!floor.value || readOnly.value || !isCategory(category)) return;
    const { look, type } = furnitureChoice(category);
    if (look.model.mounted && !design.value?.walls.length) return void flash('This hangs on a wall, and there is none yet.', 'error');
    const id = uid();
    mutate((d) => {
      const own = type ?? furnitureTypeFor(look);
      chooseFurniture(category, own.model, own.id);
      d.furniture = [...(d.furniture ?? []), { id, category, type: own.id, x: at.x, y: at.y, rot: at.rot, ...(toolOpts.free && !look.model.mounted && { free: true }) }];
    });
    view.furniture = true;
    return id;
  }
  const furnitureHere = (id: string) => design.value?.furniture?.find((x) => x.id === id);
  /** Only this one: where it is, or how high. What is set to undefined is as usual for its model. */
  function changeFurniture(id: string, patch: Partial<Pick<Furniture, 'x' | 'y' | 'rot' | 'lift' | 'type' | 'free'>>) {
    if (furnitureHere(id)) mutate((d) => (d.furniture = d.furniture!.map((x) => (x.id === id ? copyOf({ ...x, ...patch }) : x))));
  }
  const turnFurniture = (id: string, rot: number) => {
    const item = furnitureHere(id);
    if (item && !lookOfFurniture(item).model.mounted) changeFurniture(id, turned(item, rot, lookOfFurniture(item), effectiveScale(floor.value!)));
  };
  /** Changes what it looks like, together with all others of its type. One whose type is gone gets a new one. */
  function changeFurnitureType(id: string, patch: { name?: string; model?: string; values?: FurnitureValues }) {
    const item = furnitureHere(id);
    if (!item || readOnly.value) return;
    const now = lookOfFurniture(item);
    const model = (patch.model && modelById(patch.model)) || now.model;
    // What both models have stays as it was set.
    const values = valuesFor(model, { ...now.values, ...patch.values });
    const type = furnitureTypes.value.find((t) => t.id === item.type);
    mutate((d) => {
      if (type) return putType('furniture', type.id, { ...type, ...(patch.name && { name: patch.name }), model: model.id, values });
      const own = furnitureTypeFor({ model, values }, true).id;
      d.furniture = d.furniture!.map((x) => (x.id === id ? { ...x, type: own } : x));
    });
  }
  function setFurnitureType(id: string, type: string) {
    const item = furnitureHere(id);
    if (!item || item.type === type || !furnitureTypesOf(item.category).some((t) => t.id === type)) return;
    changeFurniture(id, { type });
  }
  /** Gives one a type of its own, that starts out the same. */
  function separateFurniture(id: string) {
    const item = furnitureHere(id);
    if (!item || readOnly.value) return;
    mutate((d) => {
      const own = furnitureTypeFor(lookOfFurniture(item), true).id;
      d.furniture = d.furniture!.map((x) => (x.id === id ? { ...x, type: own } : x));
    });
  }
  /** After one of its sides was dragged. When others have its type, it gets one of its own. */
  function resizeFurniture(id: string, values: FurnitureValues, at: Spot) {
    const item = furnitureHere(id);
    if (!item || readOnly.value) return;
    const { model } = lookOfFurniture(item);
    const type = furnitureTypes.value.find((t) => t.id === item.type);
    mutate((d) => {
      const alone = type && furnitureUses(type.id).length === 1;
      if (alone) putType('furniture', type.id, { ...type, values: copyOf(values) });
      const own = alone ? type.id : furnitureTypeFor({ model, values }, true).id;
      d.furniture = d.furniture!.map((x) => (x.id === id ? { ...x, ...at, type: own } : x));
    });
  }
  const unusedFurniture = (category: FurnitureCategory) => furnitureTypesOf(category).filter((t) => !furnitureUses(t.id).length);
  function removeUnusedFurniture(category: FurnitureCategory) {
    const gone = unusedFurniture(category);
    if (gone.length) mutate(() => gone.forEach((t) => putType('furniture', t.id, null)));
  }

  /** Puts a label on the plan; it names the area it is in. Returns its id. */
  function addRoom(name: string, at: Pt) {
    const id = uid();
    mutate((d) => d.rooms.push({ id, name, x: at.x, y: at.y }));
    view.rooms = true;
    return id;
  }

  /** Wipes the active floor's drawing ('all') or only its wiring; the plan image, scale and risers, which all floors share, are kept. */
  function clearFloor(scope: 'all' | 'wiring') {
    if (readOnly.value) return;
    mutate((d) => {
      // Motors belong to their doors, and stay without a cable.
      d.elements = d.elements.filter((e) => e.kind === 'riser' || (scope === 'wiring' && e.kind === 'roller_motor'));
      d.wires = [];
      if (scope === 'all') {
        d.walls = [];
        d.openings = [];
        d.separators = [];
        d.columns = [];
        d.beams = [];
        d.ceilingSeparators = [];
        d.ceilings = [];
        d.ceilingSides = [];
        d.dimensions = [];
        d.finishes = [];
        d.flooring = [];
        d.ceilingLooks = [];
        d.floorCuts = [];
        d.ceilingCuts = [];
        d.wallCuts = [];
        d.shafts = [];
        d.stairs = [];
        d.furniture = [];
        d.rooms = [];
      }
    });
    selection.value = null;
    setTool('select');
    flash(`${scope === 'all' ? 'Floor' : 'Wiring'} cleared. Ctrl+Z brings it back.`);
  }

  function updateWiring(patch: Partial<WiringSettings>) {
    if (!project.value || readOnly.value) return;
    const before = wiring.value.switchMode;
    project.value.settings = { ...project.value.settings, wiring: { ...project.value.settings.wiring, ...patch } };
    if (patch.switchMode && patch.switchMode !== before) {
      for (const f of project.value.floors) {
        rebuildSwitchWires(f.design, wiring.value);
        touch(f.id);
      }
    }
    touchSettings();
  }

  // ---- plan edits
  function patchFloor(patch: { name?: string; ceiling_height?: number; scale?: number | null }) {
    if (!floor.value || readOnly.value) return;
    Object.assign(floor.value, patch);
    if ('scale' in patch) {
      lineUp(floor.value);
      // Windows and doors stay as they are drawn, so in meters they have other sizes now. What undo knows about types was measured with the old scale.
      for (const h of history.values()) for (const step of [...h.undo, ...h.redo]) step.types = step.others = undefined;
      const before = JSON.stringify(floor.value.design.openings);
      settleTypes(floor.value, { design: '' });
      if (JSON.stringify(floor.value.design.openings) !== before) touch();
    }
    return track(api.patchFloor(floor.value.id, patch));
  }

  /** index: position from the bottom. copyFrom: the floor whose walls, doors, windows, columns, beams and shafts to start with. */
  async function addFloor(o: { name: string; ceilingHeight: number; index: number; copyFrom: string | null }) {
    const p = project.value;
    if (!p || readOnly.value) return;
    const from = p.floors.find((f) => f.id === o.copyFrom);
    const copied = from && { design: copyOutline(from.design, effectiveScale(from)), scale: effectiveScale(from) };
    const added = await api.addFloor(p.id, { name: o.name, ceilingHeight: o.ceilingHeight, index: o.index, ...copied });
    if (project.value !== p) return;
    // The first floor below the others must not turn into the ground floor.
    if (added.idx === 0 && !p.floors.some((f) => f.id === p.settings.groundFloor)) {
      p.settings = { ...p.settings, groundFloor: p.floors[0].id };
      saveSettingsNow();
    }
    added.design = normalize(added.design);
    addCuts(added);
    p.floors.splice(added.idx, 0, added);
    p.floors.forEach((f, i) => (f.idx = i));
    // Through the project, so that later changes to the floor are noticed.
    const floorNow = p.floors[added.idx];
    if (putRisers(floorNow.design, mapRisers(groundFloor(p), floorNow))) touch(added.id);
    if (updateMotors(floorNow)) touch(added.id);
    setFloor(added.id);
    setMode('plan');
  }
  async function deleteFloor(id: string) {
    const p = project.value;
    if (!p || readOnly.value) return;
    // Nothing of it is left to save, and a late save would fail.
    clearTimeout(floorTimers.get(id));
    const unsaved = floorTimers.delete(id);
    try {
      await api.deleteFloor(id);
    } catch (err) {
      if (unsaved) touch(id);
      throw err;
    }
    if (project.value !== p) return;
    history.delete(id);
    const at = p.floors.findIndex((f) => f.id === id);
    p.floors.splice(at, 1);
    p.floors.forEach((f, i) => (f.idx = i));
    // The next floor up becomes the ground floor.
    if (p.settings.groundFloor === id) {
      p.settings = { ...p.settings, groundFloor: p.floors[Math.min(at, p.floors.length - 1)].id };
      saveSettingsNow();
    }
    if (!inFlight && !floorTimers.size && !settingsTimer) saveState.value = 'saved';
    if (activeFloorId.value === id) setFloor(p.floors[Math.max(0, at - 1)].id);
  }

  async function uploadPlan(file: File) {
    if (!floor.value || readOnly.value) return;
    const target = floor.value;
    const img = await toImageFile(file);
    Object.assign(target, await api.uploadPlan(target.id, img.blob, img.name));
    // On another image, the matching point is somewhere else.
    if (target.design.anchor) {
      delete target.design.anchor;
      touch(target.id);
    }
  }
  async function uploadPlot(file: File) {
    if (!project.value || readOnly.value) return;
    const img = await toImageFile(file);
    Object.assign(project.value, await api.uploadPlot(project.value.id, img.blob, img.name));
  }

  function applyDetection(result: DetectionResult) {
    mutate((d) => {
      const found = result.walls.map((w) => ({ id: uid(), points: [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }], thickness: [w.thickness], kind: w.kind }));
      d.walls = wallEdit.applyEdit(found, wallEdit.mergeWalls({ loose: true }));
      d.openings = attachOpenings(result.openings.map((o) => ({ type: o.type, a: { x: o.x1, y: o.y1 }, b: { x: o.x2, y: o.y2 } })), d.walls);
      d.separators = [];
      d.ceilingSeparators = [];
      d.ceilings = [];
      d.ceilingSides = [];
      d.dimensions = [];
      d.finishes = [];
      d.flooring = [];
      d.ceilingLooks = [];
      d.floorCuts = [];
      d.ceilingCuts = [];
      d.wallCuts = [];
      d.shafts = [];
      d.rooms = result.rooms.map((r) => ({ id: uid(), name: r.name, x: r.x, y: r.y }));
    });
    if (result.metersPerUnit && !floor.value?.scale) patchFloor({ scale: result.metersPerUnit });
  }

  return {
    project, readOnly, activeFloorId, showPlot, space, spaceFloorId, mode, tool, toolOpts, selection, linkingSwitchId, connectFromId, twinOfId, openPanels, frontPanel, frontBox, circuitId, groupId, notice, saveState, canUndo, canRedo, view, prefs,
    floor, design, areas, areasOf, facesOf, dividedOf, wallPatchesOf, floorPatchesOf, groundsIn, ceilings, ceilingsOf, coversOf, wallsShown, groundsShown, coversShown, selectedPatch, selectedGround, selectedCover, selectedCut, addWallCut, moveWallCutPoint, dragWallCuts, toFloorInSpace, hatchesOf, selectedArea, selectedFace, selectedCeiling, selectedSide, setSideLook, selectedHatch, setHatchColor, colors, setCeilingDrop, setCeilingThickness, below, wired, wiring, routes, routesOf, floorSummaries, throughRiser, selectedElement,
    showPanel, openPanel, closePanel, pickInBox, flash, load, flush, setFloor, setTool, setMode, setSpace, showOpeningOnPlan, placeInSpace, doorsOpen, isDoorOpen, openDoors, toggleDoor, selectSurface, showFaceOnPlan, library, loadLibrary, textures, uploadTexture, changeTexture, removeTexture, finishesOf, setFinish, flooringOf, setFlooring, ceilingLooksOf, setCeilingLook, setShaft, setTiles, undo, redo, mutate, beginGesture, endGesture,
    placeElement, connect, directToMain, toggleSwitchLink, addTwin, separateSwitch, setWireOut, setBoxType, updatePanel, updateCircuit, removeSelection, removeWall, splitWallAtSelection, setWallThickness, addWallSegment, finishWallDrag, addSeparatorPiece, finishSeparatorDrag, addColumn, addBeam, changeColumn, changeBeam, stairways, gapsIn, selectedStair, addStair, changeStair, addDimension, setDimensionLength, facingIn, setOpeningType, addOpening, updateOpening, setOpeningWidth, windowTypes, doorTypes, typesOf, typeOf, nextType, usesOf, changeType, setType, separateType, unusedTypes, removeUnusedTypes, furnitureTypes, furnitureTypesOf, furnitureUses, lookOfFurniture, selectedFurniture, carryFurniture, furnitureChoice, chooseFurniture, addFurniture, changeFurniture, turnFurniture, changeFurnitureType, setFurnitureType, separateFurniture, resizeFurniture, unusedFurniture, removeUnusedFurniture, addRoom, clearFloor, updateWiring,
    setAnchor, addFloor, deleteFloor, patchFloor, uploadPlan, uploadPlot, applyDetection, supplyWire,
  };
});

// While developing, Vite swaps changed code into an open page, but this store would keep running its old
// code next to new components. Save and reload the page instead.
if (import.meta.hot) {
  import.meta.hot.accept(async () => {
    await useEditor().flush();
    location.reload();
  });
}
