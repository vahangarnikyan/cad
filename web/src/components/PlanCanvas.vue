<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useDimensionDrag } from '../composables/useDimensionDrag';
import { useDimensionTool } from '../composables/useDimensionTool';
import { useOpeningDrag } from '../composables/useOpeningDrag';
import { useOpeningTool } from '../composables/useOpeningTool';
import { useBeamDrag } from '../composables/useBeamDrag';
import { useSeparatorDrag } from '../composables/useSeparatorDrag';
import { useWallDrag } from '../composables/useWallDrag';
import { snapToWalls, useWallTool } from '../composables/useWallTool';
import { separatorSides, sizeText } from '../lib/areas';
import { directions, layoutDimension, openingPoints } from '../lib/dimensions';
import { dist, nearestSegmentIndex, projectOnSegment, projectTopDown } from '../lib/geometry';
import { spreadCables } from '../lib/lanes';
import { placement } from '../lib/risers';
import { lengthText, parseLength, toUnit } from '../lib/units';
import { surroundings } from '../lib/routing';
import { beamShapes, beamsAsWalls, columnGuides, columnOutline, columnsAsWalls, snapColumn } from '../lib/structure';
import { aroundMiddle, pullStair, snapStair, stairHandles, stairHeight, stairShape, type StairHandle, type StairShape } from '../lib/stairs';
import { ringsOf } from '../lib/regions';
import { attachEnds } from '../lib/ports';
import { groupOf, switchRole } from '../lib/switches';
import { buildJoints, wallOutlines } from '../lib/walls/joints';
import { wallSegments } from '../lib/walls/model';
import { placeOpenings } from '../lib/walls/openings';
import { snapSeparator } from '../lib/walls/separators';
import { snapToFace } from '../lib/walls/snapping';
import { canBeWireOut, isFree, isWallMounted, type Sort } from '../lib/elements';
import { DIRECT_SOCKET_COLOR, byId, cableColor, cableCut, cableType, cableWidth, connectedTo, effectiveScale, elementColor, elementHeight, isDirectCable, isSupplied, isSwitched, needsSupply, wirePath3D } from '../lib/wiring';
import { shapeOf, textPlace } from '../lib/symbols';
import { levelsOf } from '../lib/ceilings';
import { useEditor, type Mode, type SeparatorKind, type Tool } from '../stores/editor';
import type { Dimension, El, ElKind, Pt, Stair, Wire } from '../types';
import ElementSymbol from './ElementSymbol.vue';

import { CATEGORIES, isCategory } from '../lib/furniture';
import type { Side } from '../lib/furniture/place';
import { useFurnitureDrag } from '../composables/useFurnitureDrag';
import FurnitureSymbol from './FurnitureSymbol.vue';
import OpeningSymbol from './OpeningSymbol.vue';
import IconButton from './ui/IconButton.vue';
import TextField from './ui/TextField.vue';

const ed = useEditor();
const wrap = ref<HTMLDivElement>();
const svg = ref<SVGSVGElement>();

// ---- viewport
const vb = reactive({ x: 0, y: 0, w: 2000, h: 1400 });
const size = reactive({ w: 0, h: 0 });
/** Plan units per screen pixel. */
const upp = computed(() => (size.w ? vb.w / size.w : 1));

function toWorld(e: { clientX: number; clientY: number }): Pt {
  const r = svg.value!.getBoundingClientRect();
  return { x: vb.x + (e.clientX - r.left) * upp.value, y: vb.y + (e.clientY - r.top) * upp.value };
}

/** The part of the plan that shows the whole floor. */
function wholeFloor() {
  const f = ed.floor;
  if (!f || !size.w) return null;
  let b = { x: 0, y: 0, w: 2000, h: 1400 };
  // Everything drawn, and the plan image while it is shown.
  const pts: Pt[] = [...f.design.elements, ...(f.design.furniture ?? []), ...f.design.rooms, ...(f.design.separators ?? []).flatMap((s) => s.points), ...(f.design.columns ?? []).flatMap(columnOutline), ...(ed.stairways.get(f.id)?.own ?? []).flatMap((s) => s.shape.steps.flatMap((x) => x.outline.map((p) => ({ x: p.x / effectiveScale(f), y: p.y / effectiveScale(f) })))), ...beamShapes(f.design.beams).flatMap((b) => b.region.outline)];
  for (const d of ed.view.dimensions ? f.design.dimensions ?? [] : []) {
    const { from, to } = layoutDimension(d);
    pts.push(d.a, d.b, from, to);
  }
  for (const { a, b: end, thickness } of wallSegments(f.design.walls)) {
    const half = thickness / 2;
    for (const p of [a, end]) pts.push({ x: p.x - half, y: p.y - half }, { x: p.x + half, y: p.y + half });
  }
  if (f.plan_width && f.plan_height && (ed.view.plan || !pts.length)) pts.push({ x: 0, y: 0 }, { x: f.plan_width, y: f.plan_height });
  if (pts.length) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    b = { x, y, w: Math.max(Math.max(...xs) - x, 200), h: Math.max(Math.max(...ys) - y, 200) };
  }
  const aspect = size.w / size.h;
  const w = Math.max(b.w, b.h * aspect) * 1.12;
  const h = w / aspect;
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
}
function fit() {
  const all = wholeFloor();
  if (all) Object.assign(vb, all);
}

/** Widest view: wiring needs little more than the floor, but at least 15 m to have room on an empty one. */
const widest = computed(() => {
  const all = ed.mode === 'wiring' ? wholeFloor() : null;
  return all ? Math.max(all.w * 1.5, 15 / effectiveScale(ed.floor!)) : 400000;
});
watch(() => ed.mode, () => {
  if (vb.w > widest.value) zoomCenter(widest.value / vb.w);
});

function zoomAt(factor: number, c: Pt) {
  // A view that is wider already, because something was deleted, stays as it is.
  const w = Math.min(Math.max(vb.w * factor, 30), Math.max(widest.value, factor > 1 ? vb.w : 0));
  const k = w / vb.w;
  vb.x = c.x - (c.x - vb.x) * k;
  vb.y = c.y - (c.y - vb.y) * k;
  vb.w = w;
  vb.h = vb.h * k;
}
/** How large the floor is shown: 100% is when all of it just fits. */
const zoomLevel = computed(() => (wholeFloor()?.w ?? vb.w) / vb.w);
const zoomCenter = (factor: number) => zoomAt(factor, { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 });
const onWheel = (e: WheelEvent) => zoomAt(Math.exp(e.deltaY * 0.0015), toWorld(e));

let observer: ResizeObserver | null = null;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    const first = !size.w;
    const cx = vb.x + vb.w / 2;
    const cy = vb.y + vb.h / 2;
    const scale = upp.value;
    size.w = width;
    size.h = height;
    if (first) return fit();
    vb.w = width * scale;
    vb.h = height * scale;
    vb.x = cx - vb.w / 2;
    vb.y = cy - vb.h / 2;
    // The panel of a main box takes space from the drawing: keep that box in view.
    const box = ed.frontBox;
    if (!box) return;
    const margin = Math.min(sym.value * 1.5, vb.h / 2, vb.w / 2);
    vb.x = Math.min(Math.max(vb.x, box.x + margin - vb.w), box.x - margin);
    vb.y = Math.min(Math.max(vb.y, box.y + margin - vb.h), box.y - margin);
  });
  observer.observe(wrap.value!);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  onUp();
});
watch(() => [ed.activeFloorId, ed.floor?.plan_file], fit);

// ---- derived drawing data
const design = computed(() => ed.design!);
const floor = computed(() => ed.floor!);
const scale = computed(() => effectiveScale(floor.value));
const sym = computed(() => (0.42 / scale.value) * ed.view.symbolScale);
/** The highlight an element gets: selected, belonging to what is selected, or without supply. */
const ringOf = (el: El) => (isSel('element', el.id) || ed.connectFromId === el.id ? 'sel' : linked.value.has(el.id) ? 'link' : orphans.value.has(el.id) ? 'warn' : null);
const wallThickness = computed(() => {
  const t = design.value.walls.flatMap((w) => w.thickness).sort((a, b) => a - b);
  return t.length ? t[Math.floor(t.length / 2)] : 0.2 / scale.value;
});

/** Walls as drawn: one filled outline per segment, with mitred corners. */
const joints = computed(() => buildJoints(design.value.walls));
const wallShapes = computed(() =>
  wallOutlines(joints.value).map((o) => ({ seg: o.seg, key: o.seg.wall.id + ':' + o.seg.index, points: o.points.map((p) => p.x + ',' + p.y).join(' ') })),
);
const pathOf = (points: Pt[]) => points.map((p) => p.x + ',' + p.y).join(' ');
const columns = computed(() => (design.value.columns ?? []).map((c) => ({ id: c.id, points: pathOf(columnOutline(c)) })));
/** Cut through at this height, as plans are: what is above that is drawn with dashes. In meters. */
const CUT = 1.2;
const lineOf = (points: Pt[]) => 'M' + points.map((p) => p.x + ' ' + p.y).join('L');
/** A stair as it is drawn: its steps, a line where it is cut, and an arrow that goes up. */
function drawStair(shape: StairShape) {
  const on = (p: Pt): Pt => ({ x: p.x / scale.value, y: p.y / scale.value });
  const { steps, way, start } = shape;
  const cut = steps.findIndex((s) => s.top > CUT);
  const [low, high] = cut < 0 ? [steps, []] : [steps.slice(0, cut), steps.slice(cut)];
  const front = (list: typeof steps) => list.map((s) => lineOf([s.left[0], s.right[0]].map(on))).join('');
  const sides = (list: typeof steps) => list.map((s) => lineOf(s.left.map(on)) + lineOf(s.right.map(on))).join('');
  const points = way.map(on);
  const [from, end] = points.slice(-2);
  const long = dist(from, end) || 1;
  const u = { x: (end.x - from.x) / long, y: (end.y - from.y) / long };
  const tip = 11 * upp.value;
  const back = { x: end.x - u.x * tip, y: end.y - u.y * tip };
  let zigzag = '';
  if (cut > 0) {
    const [a, b] = [steps[cut].left[0], steps[cut].right[0]].map(on);
    const [w, s] = [{ x: b.x - a.x, y: b.y - a.y }, 6 * upp.value];
    const n = { x: (-w.y / (Math.hypot(w.x, w.y) || 1)) * s, y: (w.x / (Math.hypot(w.x, w.y) || 1)) * s };
    zigzag = lineOf([[-0.08, 0], [0.42, 0], [0.47, 1], [0.53, -1], [0.58, 0], [1.08, 0]].map(([t, k]) => ({ x: a.x + w.x * t + n.x * k, y: a.y + w.y * t + n.y * k })));
  }
  return {
    outlines: steps.map((s) => pathOf(s.outline.map(on))),
    low: front(low), high: front(high), lowSides: sides(low), highSides: sides(high) + lineOf(shape.end.map(on)),
    cut: zigzag,
    way: lineOf([...points.slice(0, -1), back]),
    dot: { x: (on(start[0]).x + on(start[1]).x) / 2, y: (on(start[0]).y + on(start[1]).y) / 2 },
    tip: pathOf([end, { x: back.x - u.y * tip * 0.45, y: back.y + u.x * tip * 0.45 }, { x: back.x + u.y * tip * 0.45, y: back.y - u.x * tip * 0.45 }]),
  };
}
const stairs = computed(() => (ed.stairways.get(floor.value.id)?.own ?? []).map(({ stair, shape }) => ({ id: stair.id, ...drawStair(shape) })));
/** The openings of the stairs that come up to this floor. */
const arrivals = computed(() => (ed.stairways.get(floor.value.id)?.arriving ?? []).map((a) => ({
  id: a.placed.stair.id,
  from: a.from.name,
  gap: ringsOf(a.opening).map((ring) => lineOf(ring) + 'Z').join(''),
  steps: a.steps.map((ring) => lineOf(ring) + 'Z').join(''),
  end: a.end,
})));
const beams = computed(() => beamShapes(design.value.beams).map(({ beam, region }) => ({ id: beam.id, points: pathOf(region.outline) })));
const openings = computed(() => placeOpenings(design.value.openings, design.value.walls));
const selectedOpening = computed(() => (ed.selection?.type === 'opening' ? openings.value.find((o) => o.opening.id === ed.selection!.id) : undefined));

/** The walls of the floor below, with gaps for its doors and windows, moved to where they lie under this floor. */
const silhouette = computed(() => {
  const f = ed.view.below ? ed.below : null;
  if (!f?.design.walls.length) return null;
  const { k, x, y } = placement(f, floor.value);
  return {
    transform: `translate(${x} ${y}) scale(${k})`,
    walls: wallOutlines(buildJoints(f.design.walls)).map((o) => o.points.map((p) => p.x + ',' + p.y).join(' ')),
    gaps: placeOpenings(f.design.openings, f.design.walls).map(({ opening, mid, width, seg }) => ({
      id: opening.id,
      width,
      // A little deeper than the wall, so that no thin line is left along its faces.
      depth: seg.thickness * 1.05,
      transform: `translate(${mid.x} ${mid.y}) rotate(${(Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x) * 180) / Math.PI})`,
    })),
  };
});

const KIND_LAYER: Record<ElKind, 'sockets' | 'lights' | 'fans' | 'switches' | 'motors' | 'boxes'> = {
  socket: 'sockets',
  light: 'lights',
  fan: 'fans',
  switch: 'switches',
  local_box: 'boxes',
  main_box: 'boxes',
  power_entry: 'boxes',
  generator: 'boxes',
  riser: 'boxes',
  roller_motor: 'motors',
};
const showWiring = computed(() => ed.mode === 'wiring');
const levels = computed(() => levelsOf(floor.value));
/** The access doors in lowered ceilings. */
const hatches = computed(() => ((ed.mode === 'ceiling' || ed.mode === 'wiring') && ed.view.ceilings ? ed.hatchesOf(floor.value).map((h) => ({ id: h.boxes[0], points: pathOf(h.region.outline), fits: h.fits && !h.blocked })) : []));
const elements = computed(() => (showWiring.value ? design.value.elements.filter((e) => ed.view[KIND_LAYER[e.kind]]) : []));
/** Cables as drawn: those on a shared route lie side by side. */
const wires = computed(() => {
  if (!showWiring.value || !ed.view.wires) return [];
  const d = ed.wired!;
  const gap = ed.prefs.cableGap;
  const cables = d.wires.flatMap((wire) => {
    const from = byId(d, wire.from);
    const to = byId(d, wire.to);
    if (!from || !to) return [];
    const pts = wirePath3D(d, wire, ed.wiring, floor.value, ed.routes, levels.value).map(projectTopDown);
    return [{ id: wire.id, wire, from, to, pts, width: cableWidth(cableCut(d, wire, ed.wiring)) }];
  });
  const drawn = spreadCables(attachEnds(cables, sym.value, upp.value, gap), upp.value, gap, surroundings(d, ed.wiring, scale.value), ed.wiring.straightenBelow);
  return cables
    .map(({ wire, width }) => {
      const pts = drawn.get(wire.id)!;
      return { wire, width, pts, points: pts.map((p) => `${p.x},${p.y}`).join(' '), color: isDirectCable(d, wire) ? DIRECT_SOCKET_COLOR : cableColor(cableType(d, wire), ed.wiring) };
    })
    // Thick ones first, so that a thin cable stays visible where it crosses one.
    .sort((a, b) => b.width - a.width);
});
/** The cable nearest to the pointer: in a bundle, the areas that react to it overlap. */
function wireAt(e: MouseEvent, hit: Wire) {
  const p = toWorld(e);
  let best = hit;
  let bestD = Infinity;
  for (const { wire, pts } of wires.value) {
    for (let i = 1; i < pts.length; i++) {
      const d = projectOnSegment(p, pts[i - 1], pts[i]).d;
      if (d < bestD) [best, bestD] = [wire, d];
    }
  }
  return best;
}
const orphans = computed(() => new Set(design.value.elements.filter((e) => needsSupply(e) && !isSupplied(ed.wired!, e.id)).map((e) => e.id)));
/** What gets a ring because it belongs to the selected switch, local box or breaker. */
const linked = computed(() => {
  if (ed.frontBox && ed.circuitId && !ed.linkingSwitchId && ed.selectedElement?.kind !== 'switch') {
    if (byId(design.value, ed.circuitId)) return connectedTo(design.value, ed.circuitId).add(ed.circuitId);
    // On another floor: the riser it goes through.
    const legs = ed.wired!.wires.filter((w) => {
      const leg = w.to === ed.frontBox!.id ? w.through?.leg : undefined;
      return leg && ed.project!.floors.find((f) => f.id === leg.floor)?.design.wires.some((x) => x.id === leg.wire && x.from === ed.circuitId);
    });
    return new Set(legs.map((w) => w.from));
  }
  if (!ed.linkingSwitchId && ed.selectedElement?.kind === 'local_box') return connectedTo(design.value, ed.selectedElement.id);
  const id = ed.linkingSwitchId ?? (ed.selectedElement?.kind === 'switch' ? ed.selectedElement.id : null);
  const sw = id && byId(design.value, id);
  return new Set(sw ? [...(sw.controls ?? []), ...groupOf(design.value, sw).map((e) => e.id)] : []);
});
const roles = computed(() => new Map(design.value.elements.filter((e) => e.kind === 'switch').map((e) => [e.id, switchRole(design.value, e)])));
const selectedWire = computed(() => (ed.selection?.type === 'wire' ? design.value.wires.find((w) => w.id === ed.selection!.id) : undefined));
const isSel = (type: string, id: string) => ed.selection?.type === type && ed.selection.id === id;

const elColor = (el: El) => elementColor(el, ed.wired!, ed.wiring);
/** What stands next to an element: the label it was given, never an automatic name, and its height if those are shown. */
function elText(el: El) {
  const height = ed.view.heights && !isFree(el) ? `h ${lengthText(elementHeight(el, ed.wiring, floor.value, levels.value), ed.prefs.units)}` : '';
  return [ed.view.names ? el.label : '', height].filter(Boolean).join(' · ');
}
const elTexts = computed(() =>
  elements.value.flatMap((el) => {
    const text = elText(el);
    return text ? [{ id: el.id, text, ...textPlace(el, shapeOf(el, roles.value.get(el.id)), sym.value, 8 * upp.value, 10.5 * upp.value) }] : [];
  }),
);

// ---- interaction state
const PLACE: ElKind[] = ['power_entry', 'generator', 'main_box', 'local_box', 'socket', 'light', 'fan', 'switch', 'riser'];
const placeKind = computed(() => (PLACE.includes(ed.tool as ElKind) && !ed.linkingSwitchId ? (ed.tool as ElKind) : null));
const hover = ref<Pt | null>(null);
const spaceDown = ref(false);
const altDown = ref(false);
const shiftDown = ref(false);
const calib = reactive({ a: null as Pt | null, b: null as Pt | null, length: '' });
/** Ruler: a measurement on screen only. Points are taken exactly where clicked, with no snapping; with Shift, the line stays level or upright. */
const ruler = reactive({ a: null as Pt | null, b: null as Pt | null });
const rulerEnd = (p: Pt, straight: boolean): Pt => {
  const a = ruler.a;
  if (!a || !straight) return p;
  return Math.abs(p.x - a.x) >= Math.abs(p.y - a.y) ? { x: p.x, y: a.y } : { x: a.x, y: p.y };
};
const rulerLine = computed(() => {
  const a = ruler.a;
  const b = ruler.b ?? (ed.tool === 'ruler' && hover.value ? rulerEnd(hover.value, shiftDown.value) : null);
  if (!a || !b) return null;
  return { a, b, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, label: lengthText(dist(a, b) * scale.value, ed.prefs.units, !!floor.value.scale) };
});

type Drag =
  | { type: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { type: 'el'; id: string; sx: number; sy: number; started: boolean }
  | { type: 'room'; id: string; started: boolean }
  | { type: 'wall' }
  | { type: 'opening' }
  | { type: 'separator'; kind: SeparatorKind }
  | { type: 'beam' }
  | { type: 'column'; id: string; sx: number; sy: number; dx: number; dy: number; started: boolean }
  | { type: 'stair'; id: string; sx: number; sy: number; dx: number; dy: number; started: boolean }
  | { type: 'stairSide'; handle: StairHandle; was: Stair; dx: number; dy: number; started: boolean }
  | { type: 'dimension' }
  | { type: 'furniture' }
  | { type: 'waypoint'; id: string; idx: number; started: boolean };
let drag: Drag | null = null;
const panning = ref(false);

/** Snap distance in plan units (the setting is in screen pixels). */
const snapR = computed(() => ed.prefs.snapDistance * upp.value);
/** The same for lining up with walls further away. */
const alignR = computed(() => (ed.prefs.align ? ed.prefs.alignDistance * upp.value : 0));
const onScreen = (p: Pt) => p.x >= vb.x && p.x <= vb.x + vb.w && p.y >= vb.y && p.y <= vb.y + vb.h;
function toggleAlign() {
  ed.prefs.align = !ed.prefs.align;
  ed.flash(!ed.prefs.align ? 'Aligning to other walls is off.' : ed.prefs.alignDistance ? 'Aligning to other walls is on.' : 'Aligning to other walls is on, but its distance is 0 in Settings.');
}

const wallTool = useWallTool({ tool: 'wall', snapTo: (p, from, reach) => snapToWalls(p, from, design.value.walls, reach), add: (a, b) => ed.addWallSegment(a, b, wallThickness.value), hover, shiftDown, upp, reach: snapR });
const { start: draftStart, preview: draftEnd, target: wallTarget } = wallTool;
/** Beams go from wall to wall, or to a column or another beam. */
const bearers = (except?: string) => [...design.value.walls, ...columnsAsWalls(design.value.columns), ...beamsAsWalls(design.value.beams).filter((b) => b.id !== except)];
const columnMiddles = () => (design.value.columns ?? []).map(({ x, y }) => ({ x, y }));
const snapBeam = (p: Pt, from: Pt | null, reach: number, except?: string) => {
  const middle = columnMiddles().filter((q) => dist(p, q) < reach).sort((a, b) => dist(p, a) - dist(p, b))[0];
  return middle ? { pt: middle, landed: true } : snapToWalls(p, from, bearers(except), reach);
};
const beamTool = useWallTool({ tool: 'beam', snapTo: (p, from, reach) => snapBeam(p, from, reach), add: ed.addBeam, hover, shiftDown, upp, reach: snapR });
const { start: beamStart, preview: beamEnd, target: beamTarget } = beamTool;
const beamDrag = useBeamDrag({ snapTo: snapBeam, reach: snapR });
const { selected: selectedBeam } = beamDrag;
/** Where a column goes at p. id: of the one that is dragged, which does not snap to itself. */
const columnAt = (p: Pt, column: Parameters<typeof snapColumn>[1], turn: boolean, id?: string) =>
  snapColumn(p, column, design.value.walls, altDown.value ? 0 : snapR.value, turn, { columns: design.value.columns?.filter((c) => c.id !== id), beams: design.value.beams });
const toolColumn = computed(() => {
  const { shape, width, depth, rot } = ed.toolOpts.column;
  return { shape, width: width / scale.value, depth: depth / scale.value, rot };
});
const placedColumn = computed(() => (ed.tool === 'column' && hover.value ? { ...toolColumn.value, ...columnAt(hover.value, toolColumn.value, true) } : null));
const columnGhost = computed(() => placedColumn.value && pathOf(columnOutline(placedColumn.value)));
/** The id of the column that is dragged. */
const draggedColumn = ref<string | null>(null);
/** Lines to the columns that the one being placed or dragged is in line with. */
const columnLines = computed(() => {
  const all = design.value.columns ?? [];
  const moving = placedColumn.value ?? all.find((c) => c.id === draggedColumn.value);
  return moving && !altDown.value ? columnGuides(moving, all.filter((c) => c.id !== draggedColumn.value)) : [];
});
// ---- stairs
const stairSetting = computed(() => ({ height: stairHeight(ed.project!, floor.value), scale: scale.value }));
/** Where the stair of the tool goes: along the nearest wall, turned from there by as much as was chosen. */
const placedStair = computed(() => {
  if (ed.tool !== 'stair' || !hover.value) return null;
  const { stair } = ed.toolOpts;
  return { ...stair, ...snapStair(hover.value, stair, design.value.walls, altDown.value ? 0 : snapR.value, stairSetting.value, stair.rot / 90) };
});
const stairGhost = computed(() => placedStair.value && drawStair(stairShape(placedStair.value, stairSetting.value.height, scale.value)));
const stairGrips = computed(() => (ed.selectedStair && ed.mode === 'plan' && ed.view.structure && !ed.readOnly ? stairHandles(ed.selectedStair.stair, ed.selectedStair.shape).map(({ handle, at }) => ({ handle, x: at.x / scale.value, y: at.y / scale.value })) : []));
/** Turned by a quarter, or mirrored: the one of the tool, or the one that is selected. */
function turnStair(key: string) {
  if (ed.readOnly || drag) return;
  const chosen = ed.selectedStair?.stair;
  const { rot, flip } = chosen ?? ed.toolOpts.stair;
  const patch = key === 'x' ? { flip: !flip || undefined } : { rot: rot > 90 ? rot - 270 : rot + 90 };
  if (ed.tool === 'stair') Object.assign(ed.toolOpts.stair, patch);
  else if (chosen) ed.changeStair(chosen.id, aroundMiddle(chosen, patch, stairSetting.value));
}
function onStairGripDown(e: PointerEvent, handle: StairHandle, at: Pt) {
  const was = ed.selectedStair?.stair;
  const p = toWorld(e);
  if (was) onHandleDown(e, { type: 'stairSide', handle, was: { ...was }, dx: at.x - p.x, dy: at.y - p.y, started: false });
}
const separatorTool = useWallTool({ tool: 'separator', snapTo: (p, from, reach) => snapSeparator(p, design.value.walls, design.value.separators ?? [], from ? [from] : [], reach), add: ed.addSeparatorPiece, hover, shiftDown, upp, reach: snapR });
/** Where levels change in a room is often along a beam or a column. */
const structureWalls = () => [...columnsAsWalls(design.value.columns), ...beamsAsWalls(design.value.beams)];
const ceilingTool = useWallTool({
  tool: 'ceilingSeparator',
  snapTo: (p, from, reach) => snapSeparator(p, design.value.walls, design.value.ceilingSeparators ?? [], from ? [from] : [], reach, [], structureWalls()),
  add: (a, b) => ed.addSeparatorPiece(a, b, 'ceilingSeparator'),
  hover, shiftDown, upp, reach: snapR,
});
const separatorDrags: Record<SeparatorKind, ReturnType<typeof useSeparatorDrag>> = {
  separator: useSeparatorDrag({ kind: 'separator', reach: snapR, more: () => [] }),
  ceilingSeparator: useSeparatorDrag({ kind: 'ceilingSeparator', reach: snapR, more: structureWalls }),
};
const separatorDraft = computed(() => {
  const t = ed.mode === 'ceiling' ? ceilingTool : separatorTool;
  return { start: t.start.value, end: t.preview.value, target: t.target.value };
});
/** The separators that the mode is about, and the tool that draws them. */
const separatorKind = computed<SeparatorKind>(() => (ed.mode === 'ceiling' ? 'ceilingSeparator' : 'separator'));
const separatorHandles = computed(() => (canEditBeams.value ? separatorDrags[separatorKind.value].handles.value : []));
const separators = computed(() =>
  ed.mode === 'ceiling'
    ? (design.value.ceilingSeparators ?? []).map((s) => ({ id: s.id, points: pathOf(s.points), idle: !separatorSides(ed.ceilings, s).divides }))
    : (design.value.separators ?? []).map((s) => ({ id: s.id, points: pathOf(s.points), idle: !separatorSides(ed.areas, s).divides })),
);
/** The parts of the ceiling, with the height that is left under each. */
const ceilingShapes = computed(() =>
  ed.mode === 'ceiling' && ed.view.ceilings
    ? ed.ceilings.filter((c) => !c.shaft).map((c) => ({
        part: c,
        path: c.regions.flatMap((r) => [r.outline, ...r.holes]).map((ring) => 'M' + ring.map((p) => p.x + ' ' + p.y).join('L') + 'Z').join(''),
        text: c.drop ? `−${lengthText(c.drop, ed.prefs.units)} · ${lengthText(c.level, ed.prefs.units)} high` : `${lengthText(c.level, ed.prefs.units)} high`,
      }))
    : [],
);
const columnCorners = computed(() => (design.value.columns ?? []).flatMap((c) => (c.shape === 'rect' ? columnOutline(c) : [{ x: c.x, y: c.y }])));
/** Dimensions are measured from walls and separators like the ends of separators, and from the edges of doors and windows. */
const dimensionSnap = (p: Pt, from: Pt | null) => snapSeparator(p, design.value.walls, design.value.separators ?? [], from ? [from] : [], snapR.value, [...openingPoints(openings.value), ...columnCorners.value]);
const dimensionMargin = computed(() => 12 * upp.value);
const dimensionTool = useDimensionTool({ snapTo: dimensionSnap, hover, shiftDown, altDown, upp, reach: snapR, margin: dimensionMargin });
const { start: dimensionStart, second: dimensionSecond, end: dimensionEnd, target: dimensionToolTarget, preview: dimensionPreview } = dimensionTool;
const dimensionDrag = useDimensionDrag({ snapTo: dimensionSnap, upp, reach: snapR, margin: dimensionMargin });
const { selected: selectedDimension, target: dimensionDragTarget } = dimensionDrag;
const dimensionTarget = computed(() => dimensionToolTarget.value ?? dimensionDragTarget.value);
/** A dimension as drawn: thin lines from the two points to the line with the number, which has a slanted tick at both ends. */
function drawDimension(d: Pick<Dimension, 'a' | 'b' | 'dir' | 'off'>) {
  const { dir, from, to, mid, length, angle } = layoutDimension(d);
  const px = upp.value;
  const line = (p: Pt, q: Pt) => `M${p.x} ${p.y}L${q.x} ${q.y}`;
  const extension = (p: Pt, end: Pt) => {
    const len = dist(p, end);
    if (len < 4 * px) return '';
    const at = (d: number) => ({ x: p.x + ((end.x - p.x) * d) / len, y: p.y + ((end.y - p.y) * d) / len });
    return line(at(3 * px), at(len + 5 * px));
  };
  const slope = ((angle - 45) * Math.PI) / 180;
  const [tx, ty] = [Math.cos(slope) * 6 * px, Math.sin(slope) * 6 * px];
  const only = directions(d.a, d.b).length === 1;
  return {
    extensions: extension(d.a, from) + extension(d.b, to),
    line: line(from, to),
    ticks: [from, to].map((p) => line({ x: p.x - tx, y: p.y - ty }, { x: p.x + tx, y: p.y + ty })).join(''),
    label: lengthText(length * scale.value, ed.prefs.units, !!floor.value.scale),
    transform: `translate(${mid.x} ${mid.y}) rotate(${angle})`,
    cursor: !only ? 'move' : dir === 'x' ? 'ns-resize' : 'ew-resize',
  };
}
const dimensions = computed(() => (ed.view.dimensions ? (design.value.dimensions ?? []).map((d) => ({ id: d.id, ...drawDimension(d) })) : []));
const dimensionDraft = computed(() => (dimensionPreview.value ? drawDimension(dimensionPreview.value) : null));
const wallDrag = useWallDrag({ joints, upp, reach: snapR, alignReach: alignR, visible: onScreen });
const { handles: wallHandles, marks: wallMarks, guides: alignGuides } = wallDrag;
const openingTool = useOpeningTool({ hover, scale, reach: snapR });
const { preview: openingPreview } = openingTool;
const openingDrag = useOpeningDrag({ placed: openings, scale });

/** What a click places, if the tool places something. */
const placing = computed(() => placeKind.value && { kind: placeKind.value, wireOut: canBeWireOut(placeKind.value) && ed.toolOpts.wireOut[placeKind.value] });
function mount(el: Sort, p: Pt): { pt: Pt; rot: number } {
  if (isWallMounted(el) && !altDown.value && snapR.value > 0) {
    const s = snapToFace(p, design.value.walls, 1.5 * snapR.value);
    if (s) return s;
  }
  return { pt: p, rot: 0 };
}

const ghost = computed(() => {
  if (!hover.value || !placing.value || drag) return null;
  const m = mount(placing.value, hover.value);
  return { id: 'ghost', ...placing.value, x: m.pt.x, y: m.pt.y, rot: m.rot, boxType: ed.toolOpts.boxType, count: ed.toolOpts.count } as El;
});

// ---- furniture
const furnitureDrag = useFurnitureDrag({ hover, near: snapR, upp, loose: altDown });
const { ghost: furnitureGhost, shown: furniture, grips: furnitureGrips, turner: furnitureTurner } = furnitureDrag;
const toolHangs = computed(() => isCategory(ed.tool) && !!ed.furnitureChoice(ed.tool).look.model.mounted);
const onFurnitureTurnDown = (e: PointerEvent) => void (e.button === 0 && furnitureDrag.startTurn() && onHandleDown(e, { type: 'furniture' }));
function turnFurniture() {
  if (isCategory(ed.tool)) ed.toolOpts.quarter = (ed.toolOpts.quarter + 1) % 4;
  else if (ed.selectedFurniture) ed.turnFurniture(ed.selectedFurniture.id, ed.selectedFurniture.rot + 90);
}
function onFurnitureGripDown(e: PointerEvent, side: Side) {
  if (e.button === 0 && furnitureDrag.startSide(side, toWorld(e))) onHandleDown(e, { type: 'furniture' });
}

// ---- room labels
const ROOM_NAMES = ['Kitchen', 'Living Room', 'Dining Room', 'Bedroom', 'Bathroom', 'Toilet', 'Hall', 'Entrance', 'Office', 'Laundry', 'Storage', 'Wardrobe', 'Balcony', 'Garage', 'Stairs', 'Utility Room'];
/** The label being typed in, and where it goes. */
const newLabel = reactive({ at: null as Pt | null, name: '' });
function finishLabel() {
  const name = newLabel.name.trim();
  if (newLabel.at && name) ed.addRoom(name, newLabel.at);
  cancelLabel();
}
function cancelLabel() {
  newLabel.at = null;
  newLabel.name = '';
}
/** Labels in no enclosed area; without walls there is nothing to be in. */
const strayLabels = computed(() => {
  const inside = new Set(ed.areas.flatMap((a) => a.labels.map((r) => r.id)));
  return new Set(design.value.walls.length ? design.value.rooms.filter((r) => !inside.has(r.id)).map((r) => r.id) : []);
});
const areaShapes = computed(() =>
  ed.areas.map((a) => ({
    area: a,
    path: [a.outline, ...a.holes].map((ring) => 'M' + ring.map((p) => p.x + ' ' + p.y).join('L') + 'Z').join(''),
    // The size goes under the first label, or under the number.
    at: a.labels[0] ?? a.at,
    size: sizeText(a.size, floor.value),
  })),
);

/** Where the matching point goes: on a wall point nearby, else exactly where clicked. */
function anchorAt(p: Pt): Pt {
  const near = design.value.walls.flatMap((w) => w.points).filter((q) => dist(p, q) <= Math.max(snapR.value, wallThickness.value));
  return near.sort((a, b) => dist(p, a) - dist(p, b))[0] ?? p;
}
const anchorPreview = computed(() => (ed.tool === 'anchor' && hover.value ? anchorAt(hover.value) : null));

function startPan(e: PointerEvent) {
  drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: vb.x, vy: vb.y };
}

function onDown(e: PointerEvent) {
  svg.value!.setPointerCapture(e.pointerId);
  if (e.button !== 0 || spaceDown.value) {
    panning.value = true;
    return startPan(e);
  }
  const p = toWorld(e);
  if (ed.linkingSwitchId) return startPan(e);
  if (placing.value) {
    const m = mount(placing.value, p);
    ed.placeElement(placing.value.kind, m.pt, m.rot);
    return;
  }
  if (ed.tool === 'wall') return wallTool.click(p);
  if (ed.tool === 'beam') return beamTool.click(p);
  if (ed.tool === 'column') return ed.addColumn(columnAt(p, toolColumn.value, true));
  if (ed.tool === 'stair') {
    const { stair } = ed.toolOpts;
    return ed.addStair(snapStair(p, stair, design.value.walls, altDown.value ? 0 : snapR.value, stairSetting.value, stair.rot / 90));
  }
  if (isCategory(ed.tool)) return void ed.addFurniture(furnitureDrag.placedAt(p)!.at);
  if (ed.tool === 'separator') return separatorTool.click(p);
  if (ed.tool === 'ceilingSeparator') return ceilingTool.click(p);
  if (ed.tool === 'dimension') return dimensionTool.click(p);
  if (openingTool.type.value) return openingTool.click(p);
  if (ed.tool === 'ruler') {
    if (!ruler.a || ruler.b) {
      ruler.a = p;
      ruler.b = null;
    } else ruler.b = rulerEnd(p, e.shiftKey);
    return;
  }
  if (ed.tool === 'calibrate') {
    if (!calib.a || calib.b) {
      calib.a = p;
      calib.b = null;
    } else calib.b = p;
    return;
  }
  if (ed.tool === 'anchor') return ed.setAnchor(anchorAt(p));
  if (ed.tool === 'room') {
    // A name still being typed in counts.
    finishLabel();
    newLabel.at = p;
    return;
  }
  if (ed.tool === 'connect') ed.connectFromId = null;
  else ed.pickInBox(null);
  startPan(e);
}

function onItemDown(e: PointerEvent, type: 'element' | 'wall' | 'wire' | 'opening' | 'room' | 'area' | 'separator' | 'ceilingSeparator' | 'ceiling' | 'hatch' | 'column' | 'beam' | 'stair' | 'furniture' | 'dimension', id: string, seg?: number) {
  if (e.button !== 0 || spaceDown.value) return;
  if (type === 'element') {
    const el = byId(design.value, id)!;
    if (ed.linkingSwitchId) {
      e.stopPropagation();
      if (isSwitched(el)) ed.toggleSwitchLink(ed.linkingSwitchId, id);
      return;
    }
    if (ed.tool === 'connect') {
      e.stopPropagation();
      if (!ed.connectFromId) {
        if (needsSupply(el)) ed.connectFromId = id;
        else ed.flash(el.kind === 'switch' ? 'Switches are linked to lights and fans: select the switch and use "Link lights and fans".' : el.kind === 'riser' ? 'Click the element first, then the riser that should feed it.' : el.kind === 'generator' ? 'Click the main box first, then its generator.' : 'The power entry has no source.', 'error');
      } else if (ed.connect(ed.connectFromId, id)) ed.connectFromId = null;
      return;
    }
  }
  if (ed.tool !== 'select') return;
  e.stopPropagation();
  svg.value!.setPointerCapture(e.pointerId);
  ed.selection = seg == null ? { type, id } : { type, id, seg };
  // The motor of a roller door is where its door is.
  if (type === 'element' && byId(design.value, id)?.kind === 'roller_motor') return;
  // The ceiling is all over the plan, which is moved by dragging it.
  if (type === 'ceiling' || type === 'hatch') startPan(e);
  else if (type === 'element') drag = { type: 'el', id, sx: e.clientX, sy: e.clientY, started: false };
  else if (type === 'room') drag = { type: 'room', id, started: false };
  else if (type === 'opening' && openingDrag.start(id, toWorld(e), e)) drag = { type: 'opening' };
  else if (type === 'beam' && beamDrag.start(toWorld(e), e)) drag = { type: 'beam' };
  else if (type === 'column') {
    const c = design.value.columns!.find((x) => x.id === id)!;
    const p = toWorld(e);
    drag = { type: 'column', id, sx: e.clientX, sy: e.clientY, dx: c.x - p.x, dy: c.y - p.y, started: false };
  } else if (type === 'stair' && ed.selectedStair) {
    const { middle } = ed.selectedStair.shape;
    const p = toWorld(e);
    drag = { type: 'stair', id, sx: e.clientX, sy: e.clientY, dx: middle.x / scale.value - p.x, dy: middle.y / scale.value - p.y, started: false };
  } else if (type === 'furniture' && furnitureDrag.start(toWorld(e), e)) drag = { type: 'furniture' };
  else if (type === 'dimension' && dimensionDrag.start(id, toWorld(e), e)) drag = { type: 'dimension' };
}

function onHandleDown(e: PointerEvent, d: Drag) {
  if (e.button !== 0) return;
  e.stopPropagation();
  svg.value!.setPointerCapture(e.pointerId);
  drag = d;
}

function onWallHandleDown(e: PointerEvent) {
  if (e.button === 0 && wallDrag.start(toWorld(e), e)) onHandleDown(e, { type: 'wall' });
}

function onSeparatorHandleDown(e: PointerEvent, idx: number) {
  const kind = separatorKind.value;
  if (e.button === 0 && separatorDrags[kind].start(idx, e)) onHandleDown(e, { type: 'separator', kind });
}

function onBeamHandleDown(e: PointerEvent, end: 'a' | 'b') {
  if (e.button === 0 && beamDrag.start(toWorld(e), e, end)) onHandleDown(e, { type: 'beam' });
}

function onDimensionPointDown(e: PointerEvent, id: string, end: 'a' | 'b') {
  if (e.button === 0 && dimensionDrag.start(id, toWorld(e), e, end)) onHandleDown(e, { type: 'dimension' });
}

function onOpeningEdgeDown(e: PointerEvent, id: string, edge: 'a' | 'b') {
  if (e.button === 0 && openingDrag.start(id, toWorld(e), e, edge)) onHandleDown(e, { type: 'opening' });
}

function begin(d: { started: boolean }) {
  if (!d.started) {
    d.started = true;
    ed.beginGesture();
  }
}

function onMove(e: PointerEvent) {
  const p = toWorld(e);
  hover.value = p;
  shiftDown.value = e.shiftKey;
  altDown.value = e.altKey;
  if (!drag) return;
  if (drag.type === 'pan') {
    vb.x = drag.vx - (e.clientX - drag.sx) * upp.value;
    vb.y = drag.vy - (e.clientY - drag.sy) * upp.value;
    if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 3) panning.value = true;
    return;
  }
  // From here on, dragging changes the design.
  if (ed.readOnly) return;
  if (drag.type === 'el') {
    if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    begin(drag);
    const el = byId(design.value, drag.id);
    if (!el) return;
    const m = mount(el, p);
    el.x = m.pt.x;
    el.y = m.pt.y;
    el.rot = m.rot;
  } else if (drag.type === 'room') {
    begin(drag);
    const { id } = drag;
    const room = design.value.rooms.find((r) => r.id === id);
    if (room) Object.assign(room, p);
  } else if (drag.type === 'wall') {
    wallDrag.move(p, e);
  } else if (drag.type === 'opening') {
    openingDrag.move(p, e);
  } else if (drag.type === 'beam') {
    beamDrag.move(p, e);
  } else if (drag.type === 'column') {
    if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    begin(drag);
    const { id, dx, dy } = drag;
    draggedColumn.value = id;
    // With its own direction: it was turned that way for a reason.
    design.value.columns = design.value.columns?.map((c) => (c.id === id ? { ...c, ...columnAt({ x: p.x + dx, y: p.y + dy }, c, false, id) } : c));
  } else if (drag.type === 'stair') {
    if (!drag.started && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    begin(drag);
    const { id, dx, dy } = drag;
    design.value.stairs = design.value.stairs?.map((s) => (s.id === id ? { ...s, ...snapStair({ x: p.x + dx, y: p.y + dy }, s, design.value.walls, altDown.value ? 0 : snapR.value, stairSetting.value) } : s));
  } else if (drag.type === 'stairSide') {
    begin(drag);
    const { was, handle, dx, dy } = drag;
    design.value.stairs = design.value.stairs?.map((s) => (s.id === was.id ? { ...was, ...pullStair(was, handle, { x: p.x + dx, y: p.y + dy }, stairSetting.value) } : s));
  } else if (drag.type === 'separator') {
    separatorDrags[drag.kind].move(p, e);
  } else if (drag.type === 'furniture') {
    furnitureDrag.move(p, e);
  } else if (drag.type === 'dimension') {
    dimensionDrag.move(p, e);
  } else if (drag.type === 'waypoint') {
    begin(drag);
    const { id, idx } = drag;
    const wire = design.value.wires.find((w) => w.id === id);
    if (wire?.waypoints[idx]) wire.waypoints[idx] = p;
  }
}

function onUp(e?: PointerEvent) {
  // A click on a main box, not a drag, opens it. Opening it on press would move the drawing under the pointer.
  if (e?.type === 'pointerup' && drag?.type === 'el' && !drag.started && byId(design.value, drag.id)?.kind === 'main_box') ed.openPanel('main_box', drag.id);
  if (drag?.type === 'wall') wallDrag.end();
  else if (drag?.type === 'opening') openingDrag.end();
  else if (drag?.type === 'separator') separatorDrags[drag.kind].end();
  else if (drag?.type === 'beam') beamDrag.end();
  else if (drag?.type === 'dimension') dimensionDrag.end();
  else if (drag?.type === 'furniture') furnitureDrag.end();
  drag = null;
  draggedColumn.value = null;
  panning.value = false;
  ed.endGesture();
}

function addWaypoint(e: MouseEvent, wire: Wire) {
  if (ed.tool !== 'select' || ed.readOnly) return;
  if (wire.through?.leg) return ed.flash('This cable comes from another floor. Its way from the riser is always automatic.');
  // The cable may be drawn beside its route: put the bend on the route itself, so that it stays straight until dragged.
  const path = ed.routes.get(wire.id) ?? [];
  const idx = nearestSegmentIndex(toWorld(e), path);
  const p = projectOnSegment(toWorld(e), path[idx], path[idx + 1]).pt;
  ed.mutate((d) => {
    const target = d.wires.find((w) => w.id === wire.id);
    if (!target) return;
    const pts = path.slice(1, -1).map((q) => ({ ...q }));
    pts.splice(idx, 0, p);
    target.waypoints = pts;
  });
  ed.selection = { type: 'wire', id: wire.id };
}
/**
 * Double-click adds a bend to a cable or removes one. Pressing captures the pointer, so the browser reports the
 * double-click on the whole drawing: look up what is really under it.
 */
function onDblClick(e: MouseEvent) {
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const bend = under?.getAttribute('data-bend');
  if (bend != null && selectedWire.value) removeWaypoint(selectedWire.value, Number(bend));
  else if (under?.closest('.wire') && wires.value.length) addWaypoint(e, wireAt(e, wires.value[0].wire));
}
function removeWaypoint(wire: Wire, idx: number) {
  ed.mutate((d) => d.wires.find((w) => w.id === wire.id)?.waypoints.splice(idx, 1));
}

function resetCalib() {
  calib.a = calib.b = null;
  calib.length = '';
}
function applyCalib() {
  const meters = parseLength(calib.length, ed.prefs.units);
  if (!calib.a || !calib.b || !meters || meters < 0) return ed.flash(`Enter the real distance in ${ed.prefs.units}.`, 'error');
  const d = dist(calib.a, calib.b);
  if (d < 1) return ed.flash('Pick two points further apart.', 'error');
  ed.patchFloor({ scale: meters / d });
  resetCalib();
  ed.setTool('select');
  ed.flash('Scale set.');
}
watch(
  () => ed.tool,
  () => {
    wallTool.cancel();
    beamTool.cancel();
    separatorTool.cancel();
    ceilingTool.cancel();
    dimensionTool.cancel();
    resetCalib();
    cancelLabel();
    ed.toolOpts.quarter = 0;
    ruler.a = ruler.b = null;
  },
);

// ---- keyboard
const SHORTCUTS: Record<Mode, Record<string, Tool>> = {
  plan: { v: 'select', w: 'wall', s: 'separator', k: 'column', b: 'beam', u: 'stair', d: 'door', n: 'window', o: 'roller', t: 'room', c: 'calibrate', r: 'ruler', l: 'dimension', m: 'anchor' },
  ceiling: { v: 'select', s: 'ceilingSeparator', b: 'beam', r: 'ruler' },
  wiring: { v: 'select', e: 'power_entry', p: 'generator', m: 'main_box', b: 'local_box', s: 'socket', l: 'light', a: 'fan', k: 'switch', c: 'connect', r: 'ruler', u: 'riser' },
  furniture: { v: 'select', s: 'sofa', a: 'armchair', c: 'coffeeTable', u: 'tvUnit', t: 'tv', d: 'diningTable', h: 'chair', l: 'floorLamp', p: 'fireplace', b: 'robotStation', k: 'kitchen', r: 'ruler' },
};
function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Shift') shiftDown.value = true;
  if (e.key === 'Alt') {
    // Alt is a drag modifier here; without this, Chrome on Windows moves focus to its menu.
    altDown.value = true;
    e.preventDefault();
    return;
  }
  const t = e.target as HTMLElement;
  // A choice like Plan or Wiring keeps the focus after a click: the keys of the tools go on working.
  if (t.closest('input:not([type=radio]), textarea, [role=combobox], [contenteditable]')) return;
  if (e.code === 'Space') {
    // Reached with Tab, a button is pressed with it.
    if (t.closest('button, a, input')?.matches(':focus-visible')) return;
    spaceDown.value = true;
    e.preventDefault();
    return;
  }
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 'z') {
      e.preventDefault();
      e.shiftKey ? ed.redo() : ed.undo();
    } else if (key === 'y') {
      e.preventDefault();
      ed.redo();
    }
    return;
  }
  if (e.key === 'Escape') {
    if (calib.a) resetCalib();
    else if (ruler.a) ruler.a = ruler.b = null;
    else if (wallTool.start.value) wallTool.cancel();
    else if (beamTool.start.value) beamTool.cancel();
    else if (separatorTool.start.value) separatorTool.cancel();
    else if (ceilingTool.start.value) ceilingTool.cancel();
    else if (dimensionTool.start.value) dimensionTool.cancel();
    else if (ed.linkingSwitchId) ed.linkingSwitchId = null;
    else if (ed.connectFromId) ed.connectFromId = null;
    else if (ed.tool !== 'select') ed.setTool('select');
    else ed.pickInBox(null);
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (ed.readOnly) return;
    if (!ed.selection && ed.circuitId) ed.flash('Breakers follow the cables: disconnect the cable, or delete what it feeds.');
    else ed.removeSelection();
  }
  else if (key === 'f') fit();
  else if (key === 'g') {
    if (ed.below) ed.view.below = !ed.view.below;
  }
  else if (key === 'a' && ed.mode === 'plan') {
    if (!e.repeat) toggleAlign();
  }
  else if ((key === 'e' || key === 'x') && ed.mode === 'plan' && (ed.tool === 'stair' || ed.selectedStair)) turnStair(key);
  else if (key === 'e' && ed.mode === 'furniture') turnFurniture();
  else if (SHORTCUTS[ed.mode][key]) {
    const tool = SHORTCUTS[ed.mode][key];
    if ((tool !== 'riser' && tool !== 'anchor') || ed.project!.floors.length > 1) ed.setTool(tool);
  }
}
function onKeyUp(e: KeyboardEvent) {
  if (e.key === 'Shift') shiftDown.value = false;
  if (e.key === 'Alt') {
    altDown.value = false;
    e.preventDefault();
  }
  if (e.code === 'Space') spaceDown.value = false;
}

// ---- HUD
const WALL_DRAG_HINT = {
  snapped: 'Release to connect here',
  tied: 'Connected: both walls move together · hold Alt to pull them apart',
  resting: 'Attached: the end slides along that wall · hold Alt to detach',
};
const hint = computed(() => {
  if (wallDrag.state.value) return WALL_DRAG_HINT[wallDrag.state.value];
  if (ed.linkingSwitchId) return 'Click lights and fans to link or unlink them · Esc when done';
  if (ed.tool === 'connect') return ed.connectFromId ? 'Now click what should feed it' : 'Click the element to re-feed';
  if (ed.tool === 'wall') return wallTool.start.value ? 'Click to add a point · click an existing point or wall to finish · Esc to stop · Shift for free angle' : 'Click to start a wall';
  if (ed.tool === 'column') return 'Click to place a column · snaps to walls, beams and in line with other columns · hold Alt to place freely · Esc when done';
  if (ed.tool === 'stair') return 'Click to place the stairs · E turns, X mirrors · snaps to walls · hold Alt to place freely';
  if (isCategory(ed.tool)) return `Click to place ${CATEGORIES[ed.tool].one} · ${toolHangs.value ? 'goes to the nearest wall' : ed.toolOpts.free ? 'E turns' : 'E turns · snaps to walls · hold Alt to place freely'} · Esc when done`;
  if (ed.tool === 'beam') return beamTool.start.value ? 'Click to add a point · click a wall, column or beam to finish · Esc to stop · Shift for free angle' : 'Click the wall or column where the beam starts';
  if (ed.tool === 'separator') return separatorTool.start.value ? 'Click to add a bend · click a wall or another separator to finish · Esc to stop · Shift for free angle' : 'Click a wall where one area ends and the next begins';
  if (ed.tool === 'ceilingSeparator') return ceilingTool.start.value ? 'Click to add a bend · click a wall, beam or separator to finish · Esc to stop · Shift for free angle' : 'Click a wall where the ceiling changes its height';
  if (ed.tool === 'dimension') {
    if (!dimensionStart.value) return 'Click the first point to measure from · Esc when done';
    if (!dimensionSecond.value) return 'Click the second point · Shift for free angle · Esc to cancel';
    const [only, ...more] = directions(dimensionStart.value, dimensionSecond.value);
    if (!more.length) return `Move ${only === 'x' ? 'up or down' : 'left or right'} and click to place the number · Esc to cancel`;
    return 'Straight above or below: horizontal · beside: vertical · square to the points, or between them: diagonal · Shift keeps the direction · click to place';
  }
  if (openingTool.type.value) return `Click a wall to place a ${openingTool.type.value === 'roller' ? 'roller door' : openingTool.type.value} · Esc when done`;
  if (ed.tool === 'ruler') return ruler.a && !ruler.b ? 'Click the second point · hold Shift for a straight line · Esc to clear' : ruler.b ? 'Click to measure again · Esc to clear' : 'Click two points to measure the distance';
  if (ed.tool === 'calibrate') return calib.b ? 'Enter the real distance between the two points' : calib.a ? 'Click the second point' : 'Click two points a known distance apart';
  if (ed.tool === 'anchor') return 'Click a point that is the same on every floor, such as an outer corner of the house';
  if (ed.tool === 'room') return newLabel.at ? 'Enter to add the label · Esc to cancel' : 'Click in a room to name it · a room can have several labels · Esc when done';
  if (ed.twinOfId) return 'Click where the other switch for these lights and fans goes · Esc to cancel';
  if (placeKind.value === 'riser') return 'Click where cables pass through the slab · the riser appears on every floor';
  if (placing.value) return isWallMounted(placing.value) ? 'Click to place · snaps to walls · hold Alt to place freely' : 'Click to place';
  return '';
});
const scaleBar = computed(() => {
  const metersPerPx = upp.value * scale.value;
  const target = metersPerPx * 110;
  const pow = Math.pow(10, Math.floor(Math.log10(target)));
  const nice = [1, 2, 5, 10].map((n) => n * pow).filter((n) => n <= target).pop() ?? pow;
  return { px: nice / metersPerPx, label: `${toUnit(nice, ed.prefs.units)} ${ed.prefs.units}` };
});
const canEditBeams = computed(() => ed.mode === 'plan' || ed.mode === 'ceiling');
const cursor = computed(() => (panning.value || spaceDown.value ? 'grabbing' : ed.tool === 'select' ? 'default' : 'crosshair'));
</script>

<template>
  <main ref="wrap" class="drawing" aria-label="Plan">
    <svg
      v-if="size.w"
      ref="svg"
      class="plan"
      :viewBox="`${vb.x} ${vb.y} ${vb.w} ${vb.h}`"
      :style="{ cursor }"
      @wheel.prevent="onWheel"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
      @pointerleave="hover = null"
      @contextmenu.prevent="wallTool.cancel(), beamTool.cancel(), separatorTool.cancel(), ceilingTool.cancel(), dimensionTool.cancel()"
      @dblclick="onDblClick"
    >
      <defs>
        <pattern id="grid" :width="1 / scale" :height="1 / scale" patternUnits="userSpaceOnUse">
          <path :d="`M ${1 / scale} 0 L 0 0 0 ${1 / scale}`" class="grid" />
        </pattern>
        <pattern id="shaft-lines" :width="7 * upp" :height="7 * upp" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path :d="`M ${3.5 * upp} 0 V ${7 * upp}`" class="shaft-line" />
        </pattern>
      </defs>

      <rect :x="vb.x" :y="vb.y" :width="vb.w" :height="vb.h" fill="url(#grid)" />
      <image v-if="floor.plan_file && ed.view.plan" class="paper" :href="`/uploads/${floor.plan_file}`" x="0" y="0" :width="floor.plan_width!" :height="floor.plan_height!" :opacity="ed.view.planOpacity" />

      <g v-if="ceilingShapes.length">
        <path
          v-for="c in ceilingShapes"
          :key="c.part.key"
          class="ceiling"
          :class="{ selected: isSel('ceiling', c.part.key), lowered: c.part.drop, editable: ed.tool === 'select' }"
          :d="c.path"
          fill-rule="evenodd"
          @pointerdown="onItemDown($event, 'ceiling', c.part.key)"
        />
      </g>
      <g v-if="ed.mode === 'ceiling' ? ed.view.ceilings : ed.view.areas">
        <path v-for="a in ed.mode === 'ceiling' ? [] : areaShapes" :key="a.area.key" class="area" :class="{ selected: ed.selectedArea?.key === a.area.key }" :d="a.path" fill-rule="evenodd" />
        <path v-for="a in areaShapes.filter((x) => x.area.shaft)" :key="a.area.key + ' shaft'" class="shaft" :d="a.path" fill="url(#shaft-lines)" fill-rule="evenodd" />
        <g v-for="s in separators" :key="s.id" class="separator" :class="{ selected: isSel(separatorKind, s.id), idle: s.idle, editable: canEditBeams && ed.tool === 'select' }" @pointerdown="canEditBeams && onItemDown($event, separatorKind, s.id)">
          <polyline class="hit" :points="s.points" />
          <polyline class="line" :points="s.points" />
        </g>
      </g>

      <g v-if="silhouette" class="below" :transform="silhouette.transform" :opacity="ed.view.belowOpacity">
        <mask id="below-gaps">
          <polygon v-for="(points, i) in silhouette.walls" :key="i" :points="points" fill="#fff" stroke="none" />
          <rect v-for="g in silhouette.gaps" :key="g.id" :x="-g.width / 2" :y="-g.depth / 2" :width="g.width" :height="g.depth" :transform="g.transform" fill="#000" />
        </mask>
        <g mask="url(#below-gaps)">
          <polygon v-for="(points, i) in silhouette.walls" :key="i" :points="points" />
        </g>
      </g>

      <g v-if="ed.view.walls">
        <polygon
          v-for="l in wallShapes"
          :key="l.key"
          class="wall"
          :class="{ selected: isSel('wall', l.seg.wall.id), seg: isSel('wall', l.seg.wall.id) && (ed.selection!.seg ?? l.seg.index) === l.seg.index, editable: ed.mode === 'plan' && ed.tool === 'select' }"
          :points="l.points"
          @pointerdown="ed.mode === 'plan' && onItemDown($event, 'wall', l.seg.wall.id, l.seg.index)"
        />
      </g>

      <g v-if="ed.view.structure">
        <g v-for="a in arrivals" :key="a.id" class="stair arriving" @pointerdown="ed.tool === 'select' && ed.mode === 'plan' && $event.button === 0 && ed.flash(`These stairs come up from ${a.from}: change them there.`)">
          <path class="gap" :d="a.gap" fill-rule="evenodd" />
          <path class="steps" :d="a.steps" />
          <line class="arrival" :x1="a.end[0].x" :y1="a.end[0].y" :x2="a.end[1].x" :y2="a.end[1].y" />
        </g>
        <g v-for="s in stairs" :key="s.id" class="stair" :class="{ selected: isSel('stair', s.id), editable: ed.mode === 'plan' && ed.tool === 'select' }" @pointerdown="ed.mode === 'plan' && onItemDown($event, 'stair', s.id)">
          <polygon v-for="(points, i) in s.outlines" :key="i" class="area-of" :points="points" />
          <path class="steps" :d="s.low" /><path class="steps over" :d="s.high" />
          <path class="edge" :d="s.lowSides" /><path class="edge over" :d="s.highSides" />
          <path v-if="s.cut" class="break" :d="s.cut" />
          <path class="way" :d="s.way" /><circle class="head" :cx="s.dot.x" :cy="s.dot.y" :r="3 * upp" /><polygon class="head" :points="s.tip" />
        </g>
      </g>

      <g v-if="ed.view.structure">
        <!-- Only its edges can be grabbed: what is under it can be selected as well. -->
        <g v-for="b in beams" :key="b.id" class="beam" :class="{ selected: isSel('beam', b.id), editable: canEditBeams && ed.tool === 'select' }" @pointerdown="canEditBeams && onItemDown($event, 'beam', b.id)">
          <polygon class="hit" :points="b.points" />
          <polygon class="line" :points="b.points" />
        </g>
      </g>

      <g v-if="ed.view.structure">
        <polygon v-for="c in columns" :key="c.id" class="column" :class="{ selected: isSel('column', c.id), editable: ed.mode === 'plan' && ed.tool === 'select' }" :points="c.points" @pointerdown="ed.mode === 'plan' && onItemDown($event, 'column', c.id)" />
      </g>

      <g v-if="ed.view.furniture" :class="{ faint: ed.mode !== 'furniture' }">
        <FurnitureSymbol
          v-for="x in furniture"
          :key="x.item.id"
          :at="x.at"
          :look="x.look"
          :scale="scale"
          :class="{ selected: isSel('furniture', x.item.id), editable: ed.mode === 'furniture' && ed.tool === 'select' }"
          @pointerdown="ed.mode === 'furniture' && onItemDown($event, 'furniture', x.item.id)"
        />
        <FurnitureSymbol v-if="furnitureGhost" :at="furnitureGhost.at" :look="furnitureGhost.look" :scale="scale" class="ghost" />
      </g>

      <g v-if="ed.view.openings">
        <OpeningSymbol
          v-for="o in openings"
          :key="o.opening.id"
          :at="o"
          :scale="scale"
          :type="ed.typeOf(o.opening)"
          :grab="14 * upp"
          :class="{ selected: isSel('opening', o.opening.id), editable: ed.mode === 'plan' && ed.tool === 'select' }"
          @pointerdown="ed.mode === 'plan' && onItemDown($event, 'opening', o.opening.id)"
        />
        <OpeningSymbol v-if="openingPreview" :at="openingPreview" :scale="scale" :type="openingPreview.opening.type === 'roller' ? undefined : ed.nextType(openingPreview.opening.type) ?? undefined" :grab="0" class="ghost" />
      </g>

      <polygon v-for="h in hatches" :key="h.id" class="hatch" :class="{ bad: !h.fits, selected: ed.selectedHatch?.boxes[0] === h.id, editable: ed.mode === 'ceiling' && ed.tool === 'select' }" :points="h.points" @pointerdown="ed.mode === 'ceiling' && onItemDown($event, 'hatch', h.id)" />
      <g v-for="c in ceilingShapes" :key="c.part.key">
        <text class="room" :class="{ selected: isSel('ceiling', c.part.key) }" :x="c.part.at.x" :y="c.part.at.y" :font-size="13 * upp" text-anchor="middle" pointer-events="none">{{ c.part.name }}</text>
        <text class="room area-size" :x="c.part.at.x" :y="c.part.at.y + 15 * upp" :font-size="11.5 * upp" text-anchor="middle">{{ c.text }}</text>
      </g>

      <g v-if="ed.view.rooms && ed.mode !== 'ceiling'">
        <text
          v-for="r in design.rooms"
          :key="r.id"
          class="room"
          :class="{ selected: isSel('room', r.id), stray: strayLabels.has(r.id) }"
          :x="r.x" :y="r.y"
          :font-size="13 * upp"
          text-anchor="middle"
          @pointerdown="ed.mode === 'plan' && onItemDown($event, 'room', r.id)"
        >{{ r.name }}<title v-if="strayLabels.has(r.id)">Not in a closed area: the walls around it have a gap, or it is outside them.</title></text>
      </g>
      <g v-if="ed.view.areas && ed.mode !== 'ceiling'">
        <template v-for="a in areaShapes" :key="a.area.key">
          <text
            v-if="!a.area.labels.length"
            class="room unnamed"
            :class="{ selected: isSel('area', a.area.key) }"
            :x="a.at.x" :y="a.at.y"
            :font-size="12 * upp"
            text-anchor="middle"
            @pointerdown="ed.mode === 'plan' && onItemDown($event, 'area', a.area.key)"
          >{{ a.area.name }}</text>
          <text class="room area-size" :x="a.at.x" :y="a.at.y + 14 * upp" :font-size="11 * upp" text-anchor="middle">{{ a.size }}</text>
        </template>
      </g>

      <g v-if="dimensions.length">
        <g
          v-for="d in dimensions"
          :key="d.id"
          class="dimension"
          :class="{ selected: isSel('dimension', d.id), editable: ed.mode === 'plan' && ed.tool === 'select' }"
          :style="{ cursor: ed.tool === 'select' ? d.cursor : undefined }"
          @pointerdown="ed.mode === 'plan' && onItemDown($event, 'dimension', d.id)"
        >
          <path class="hit" :d="d.line" />
          <path class="edge" :d="d.extensions + d.line + d.ticks" />
          <path class="extension" :d="d.extensions" />
          <path :d="d.line" />
          <path class="tick" :d="d.ticks" />
          <text :transform="d.transform" :y="-5 * upp" :font-size="12 * upp" text-anchor="middle">{{ d.label }}</text>
        </g>
      </g>

      <g>
        <g v-for="w in wires" :key="w.wire.id" class="wire">
          <polyline v-if="isSel('wire', w.wire.id)" class="halo" :points="w.points" :stroke-width="w.width + 8" />
          <polyline class="line" :points="w.points" :stroke="w.color" :stroke-width="w.width" :stroke-dasharray="w.wire.kind === 'switch' ? '6 4' : undefined" />
          <polyline class="hit" :points="w.points" :stroke-width="Math.max(12, w.width + 6)" @pointerdown="onItemDown($event, 'wire', wireAt($event, w.wire).id)" />
        </g>
      </g>

      <g>
        <g
          v-for="el in elements"
          :key="el.id"
          class="el"
          :class="{ dim: ed.linkingSwitchId && !isSwitched(el) && el.id !== ed.linkingSwitchId }"
          :data-kind="el.kind"
          @pointerdown="onItemDown($event, 'element', el.id)"
        >
          <ElementSymbol :el="el" :size="sym" :color="elColor(el)" :role="roles.get(el.id)" :ring="ringOf(el)" :gap="5 * upp" />
        </g>
        <!-- After all symbols, so that none of them covers a label. -->
        <text v-for="t in elTexts" :key="`text ${t.id}`" class="el-label" :x="t.x" :y="t.y" :font-size="10.5 * upp" :style="{ textAnchor: t.anchor }">{{ t.text }}</text>
      </g>

      <g v-if="ghost" class="ghost">
        <ElementSymbol :el="ghost" :size="sym" :color="elColor(ghost)" :role="ed.twinOfId ? 'two_way' : 'single'" />
      </g>

      <g v-if="ed.mode === 'plan' && !ed.readOnly">
        <g v-for="h in wallHandles" :key="h.key" @pointerdown="onWallHandleDown($event)">
          <circle class="handle-hit" :cx="h.p.x" :cy="h.p.y" :r="8 * upp" />
          <circle v-if="h.part === 'm'" class="handle" :class="{ active: ed.selection?.point === h.idx }" :cx="h.p.x" :cy="h.p.y" :r="h.r" />
          <rect v-else class="handle corner" :x="h.p.x - h.r * 0.8" :y="h.p.y - h.r * 0.8" :width="h.r * 1.6" :height="h.r * 1.6" />
        </g>
      </g>
      <g v-if="selectedOpening && ed.mode === 'plan' && !ed.readOnly">
        <g v-for="edge in (['a', 'b'] as const)" :key="edge" @pointerdown="onOpeningEdgeDown($event, selectedOpening.opening.id, edge)">
          <circle class="handle-hit" :cx="selectedOpening[edge].x" :cy="selectedOpening[edge].y" :r="8 * upp" />
          <circle class="handle" :cx="selectedOpening[edge].x" :cy="selectedOpening[edge].y" :r="5 * upp" />
        </g>
      </g>
      <g v-if="!ed.readOnly">
        <g v-for="(p, i) in separatorHandles" :key="i" @pointerdown="onSeparatorHandleDown($event, i)">
          <circle class="handle-hit" :cx="p.x" :cy="p.y" :r="8 * upp" />
          <circle class="handle" :cx="p.x" :cy="p.y" :r="5 * upp" />
        </g>
      </g>
      <g v-if="selectedBeam && canEditBeams && ed.view.structure && !ed.readOnly">
        <g v-for="end in (['a', 'b'] as const)" :key="end" @pointerdown="onBeamHandleDown($event, end)">
          <circle class="handle-hit" :cx="selectedBeam[end].x" :cy="selectedBeam[end].y" :r="8 * upp" />
          <circle class="handle" :cx="selectedBeam[end].x" :cy="selectedBeam[end].y" :r="5 * upp" />
        </g>
      </g>
      <g v-for="g in stairGrips" :key="g.handle" @pointerdown="onStairGripDown($event, g.handle, g)">
        <circle class="handle-hit" :cx="g.x" :cy="g.y" :r="8 * upp" />
        <circle class="handle" :cx="g.x" :cy="g.y" :r="5 * upp" />
      </g>
      <g v-if="furnitureTurner" class="turner" @pointerdown="onFurnitureTurnDown">
        <title>Turn it · hold Alt for every degree</title>
        <line :x1="furnitureTurner.from.x" :y1="furnitureTurner.from.y" :x2="furnitureTurner.to.x" :y2="furnitureTurner.to.y" />
        <circle class="handle-hit" :cx="furnitureTurner.to.x" :cy="furnitureTurner.to.y" :r="10 * upp" />
        <circle class="handle" :cx="furnitureTurner.to.x" :cy="furnitureTurner.to.y" :r="6 * upp" />
      </g>
      <g v-for="g in furnitureGrips" :key="g.side" @pointerdown="onFurnitureGripDown($event, g.side)">
        <circle class="handle-hit" :cx="g.at.x" :cy="g.at.y" :r="8 * upp" />
        <circle class="handle" :cx="g.at.x" :cy="g.at.y" :r="5 * upp" />
      </g>
      <g v-if="selectedDimension && ed.mode === 'plan' && ed.view.dimensions && !ed.readOnly">
        <g v-for="end in (['a', 'b'] as const)" :key="end" @pointerdown="onDimensionPointDown($event, selectedDimension.id, end)">
          <circle class="handle-hit" :cx="selectedDimension[end].x" :cy="selectedDimension[end].y" :r="8 * upp" />
          <circle class="handle" :cx="selectedDimension[end].x" :cy="selectedDimension[end].y" :r="4 * upp" />
        </g>
      </g>
      <g v-if="dimensionTarget" class="snap-marks">
        <circle class="hit" :cx="dimensionTarget.x" :cy="dimensionTarget.y" :r="6 * upp" />
      </g>
      <g v-if="separatorDraft.target" class="snap-marks">
        <circle class="hit" :cx="separatorDraft.target.x" :cy="separatorDraft.target.y" :r="6 * upp" />
      </g>
      <g v-if="alignGuides.length || columnLines.length" class="align-guides">
        <template v-for="(g, i) in [...alignGuides, ...columnLines]" :key="i">
          <line :x1="g.from.x" :y1="g.from.y" :x2="g.to.x" :y2="g.to.y" />
          <circle :cx="g.to.x" :cy="g.to.y" :r="5 * upp" />
        </template>
      </g>
      <g v-if="wallMarks" class="snap-marks">
        <circle v-for="(q, i) in wallMarks.near" :key="i" :cx="q.x" :cy="q.y" :r="3 * upp" />
        <circle v-if="wallMarks.hit" class="hit" :cx="wallMarks.hit.x" :cy="wallMarks.hit.y" :r="9 * upp" />
      </g>
      <g v-if="selectedWire && !ed.readOnly">
        <circle
          v-for="(p, i) in selectedWire.waypoints"
          :key="i"
          class="handle"
          :cx="p.x" :cy="p.y" :r="5 * upp"
          @pointerdown="onHandleDown($event, { type: 'waypoint', id: selectedWire.id, idx: i, started: false })"
          :data-bend="i"
        />
      </g>

      <g v-if="draftStart" class="draft">
        <line v-if="draftEnd" :x1="draftStart.x" :y1="draftStart.y" :x2="draftEnd.x" :y2="draftEnd.y" :stroke-width="wallThickness" />
        <circle :cx="draftStart.x" :cy="draftStart.y" :r="4 * upp" />
      </g>
      <polygon v-if="columnGhost" class="column ghost" :points="columnGhost" />
      <g v-if="stairGhost" class="stair ghost">
        <polygon v-for="(points, i) in stairGhost.outlines" :key="i" class="area-of" :points="points" />
        <path class="steps" :d="stairGhost.low + stairGhost.high" /><path class="edge" :d="stairGhost.lowSides + stairGhost.highSides" />
        <path class="way" :d="stairGhost.way" /><circle class="head" :cx="stairGhost.dot.x" :cy="stairGhost.dot.y" :r="3 * upp" /><polygon class="head" :points="stairGhost.tip" />
      </g>
      <g v-if="beamStart" class="draft">
        <line v-if="beamEnd" :x1="beamStart.x" :y1="beamStart.y" :x2="beamEnd.x" :y2="beamEnd.y" :stroke-width="ed.toolOpts.beam.width / scale" />
        <circle :cx="beamStart.x" :cy="beamStart.y" :r="4 * upp" />
      </g>
      <g v-if="beamTarget" class="snap-marks">
        <circle class="hit" :cx="beamTarget.x" :cy="beamTarget.y" :r="6 * upp" />
      </g>
      <g v-if="wallTarget" class="snap-marks">
        <circle class="hit" :cx="wallTarget.x" :cy="wallTarget.y" :r="6 * upp" />
      </g>
      <g v-if="separatorDraft.start" class="separator draft">
        <polyline v-if="separatorDraft.end" class="line" :points="pathOf([separatorDraft.start, separatorDraft.end])" />
        <circle :cx="separatorDraft.start.x" :cy="separatorDraft.start.y" :r="4 * upp" />
      </g>
      <g v-if="dimensionStart" class="dimension draft">
        <path v-if="dimensionEnd" class="aim" :d="`M${dimensionStart.x} ${dimensionStart.y}L${dimensionEnd.x} ${dimensionEnd.y}`" />
        <template v-if="dimensionDraft">
          <path class="edge" :d="dimensionDraft.extensions + dimensionDraft.line + dimensionDraft.ticks" />
          <path class="extension" :d="dimensionDraft.extensions" />
          <path :d="dimensionDraft.line" />
          <path class="tick" :d="dimensionDraft.ticks" />
          <text :transform="dimensionDraft.transform" :y="-5 * upp" :font-size="12 * upp" text-anchor="middle">{{ dimensionDraft.label }}</text>
        </template>
        <template v-for="(p, i) in [dimensionStart, dimensionSecond]" :key="i"><circle v-if="p" :cx="p.x" :cy="p.y" :r="3.5 * upp" /></template>
      </g>
      <g v-if="rulerLine" class="ruler">
        <line :x1="rulerLine.a.x" :y1="rulerLine.a.y" :x2="rulerLine.b.x" :y2="rulerLine.b.y" />
        <circle :cx="rulerLine.a.x" :cy="rulerLine.a.y" :r="3.5 * upp" />
        <circle :cx="rulerLine.b.x" :cy="rulerLine.b.y" :r="3.5 * upp" />
        <text :x="rulerLine.mx" :y="rulerLine.my - 8 * upp" :font-size="13 * upp" text-anchor="middle">{{ rulerLine.label }}</text>
      </g>
      <g v-if="ed.mode === 'plan' && ed.project!.floors.length > 1" class="anchor">
        <g v-for="(p, i) in [design.anchor, anchorPreview]" :key="i">
          <template v-if="p">
            <circle :cx="p.x" :cy="p.y" :r="8 * upp" />
            <line :x1="p.x - 13 * upp" :y1="p.y" :x2="p.x + 13 * upp" :y2="p.y" />
            <line :x1="p.x" :y1="p.y - 13 * upp" :x2="p.x" :y2="p.y + 13 * upp" />
          </template>
        </g>
      </g>
      <g v-if="calib.a" class="calib">
        <line v-if="calib.b || hover" :x1="calib.a.x" :y1="calib.a.y" :x2="(calib.b ?? hover!).x" :y2="(calib.b ?? hover!).y" />
        <circle :cx="calib.a.x" :cy="calib.a.y" :r="4 * upp" />
        <circle v-if="calib.b" :cx="calib.b.x" :cy="calib.b.y" :r="4 * upp" />
      </g>
    </svg>

    <div v-if="hint" class="hint-bar floating" role="status">{{ hint }}</div>

    <form v-if="calib.b" class="over-plan floating" @submit.prevent="applyCalib">
      <TextField v-model="calib.length" label="Real distance" :unit="ed.prefs.units" inputmode="decimal" v-focus />
      <button class="btn primary" type="submit">Apply</button>
      <button class="btn" type="button" @click="resetCalib">Cancel</button>
    </form>

    <form v-if="newLabel.at" :key="newLabel.at.x + ',' + newLabel.at.y" class="over-plan label floating" :style="{ left: (newLabel.at.x - vb.x) / upp + 'px', top: (newLabel.at.y - vb.y) / upp + 'px' }" @submit.prevent="finishLabel">
      <TextField v-model="newLabel.name" label="Room name" maxlength="60" list="room-names" v-focus @keydown.esc.stop.prevent="cancelLabel" />
      <button class="btn primary" type="submit">Add</button>
      <datalist id="room-names"><option v-for="n in ROOM_NAMES" :key="n" :value="n" /></datalist>
    </form>

    <div class="group floating" role="group" aria-label="Zoom">
      <IconButton icon="minus" label="Zoom out" tip="up" :disabled="vb.w >= widest * 0.999" @click="zoomCenter(1.25)" />
      <button type="button" class="btn value" title="Zoom to 100%" @click="zoomCenter(zoomLevel)">{{ Math.round(zoomLevel * 100) }}%</button>
      <IconButton icon="plus" label="Zoom in" tip="up" @click="zoomCenter(0.8)" />
      <IconButton icon="fit" label="Fit to view" keys="F" tip="up" @click="fit" />
    </div>
    <div class="scale-bar floating" :class="{ warning: !floor.scale }" :title="floor.scale ? '' : 'Scale is not calibrated yet'">
      <i :style="{ width: scaleBar.px + 'px' }"></i>{{ floor.scale ? '' : '≈ ' }}{{ scaleBar.label }}
    </div>
  </main>
</template>
