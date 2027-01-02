<script lang="ts">
type Tab = 'item' | 'floor' | 'ceilings' | 'materials' | 'summary' | 'setup' | 'cables' | 'view';
/** The tab of each stage to go back to from Item; kept until the page is reloaded. */
const lastTab = reactive<Record<Mode, Tab>>({ plan: 'floor', ceiling: 'ceilings', wiring: 'summary', furniture: 'materials' });
</script>
<script setup lang="ts">
import { areaOfElement, areaReport, separatorSides, sizeText, type Area } from '../lib/areas';
import { THICKNESS_RANGE, levelOver, mostDrop, stepPanel } from '../lib/ceilings';
import { HATCH_SIZE, isBoxInBeam, isBoxTight } from '../lib/hatches';
import { dimensionProblem, type DimensionEnd } from '../lib/dimensionEdit';
import { layoutDimension } from '../lib/dimensions';
import { lengthText } from '../lib/units';
import { DEFAULT_SLAB, floorAbove, floorElevation } from '../lib/floors';
import { aroundMiddle, stairHeight, stairProblems, withWidth } from '../lib/stairs';
import { boxesOn, generatorOf, groundFloor, linedUp, risersOf, sourceThrough, supplyFloor } from '../lib/risers';
import { ROLE_LABEL, cableCores, groupOf, switchRole } from '../lib/switches';
import DeleteFloorDialog from './DeleteFloorDialog.vue';
import { perimeterOf } from '../lib/flooring';
import { startsLeft } from '../lib/space/coats';
import { heightOf } from '../lib/space/faces';
import FacePaint from './FacePaint.vue';
import HatchPanel from './HatchPanel.vue';
import LengthInput from './LengthInput.vue';
import MaterialsPanel from './MaterialsPanel.vue';
import DoorPanel from './DoorPanel.vue';
import { CATEGORIES, isCategory } from '../lib/furniture';
import FurnitureGallery from './FurnitureGallery.vue';
import FurniturePanel from './FurniturePanel.vue';
import StairPanel from './StairPanel.vue';
import WindowPanel from './WindowPanel.vue';
import AppAlert from './ui/AppAlert.vue';
import AppIcon from './ui/AppIcon.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import CountField from './ui/CountField.vue';
import SelectField from './ui/SelectField.vue';
import SliderField from './ui/SliderField.vue';
import TabBar from './ui/TabBar.vue';
import TextField from './ui/TextField.vue';
import { computed, reactive, ref, watch } from 'vue';
import { api } from '../api';
import {
  KIND_LABEL,
  CABLE_LABEL,
  CABLE_TYPES,
  CUTS,
  addSummaries,
  byId,
  cableColor,
  cableCut,
  cableType,
  cableWidth,
  countKey,
  cutLabel,
  effectiveScale,
  elementHeight,
  elementName,
  needsSupply,
  summarize,
  supplyWire,
  wireLength,
} from '../lib/wiring';
import { MAX_SOCKETS, canBeWireOut, isFree, isWireOut, socketCount } from '../lib/elements';
import { dist } from '../lib/geometry';
import { doorTypeOf } from '../lib/doors';
import { openingHeight, openingSill, placeOpenings } from '../lib/walls/openings';
import { structureAt } from '../lib/structure';
import { elementsOn, faceSize, plinthOf } from '../lib/walls/faces';
import { wallSegments } from '../lib/walls/model';
import { useEditor, type Mode } from '../stores/editor';
import type { BoxType, El, ElKind, Floor, Opening, Stair, Wall, WireKind, WiringSettings } from '../types';

const ed = useEditor();
const floor = computed(() => ed.floor!);
const design = computed(() => ed.design!);
const w = computed(() => ed.wiring);
const num = (e: Event) => Number((e.target as HTMLInputElement).value);
const textOf = (e: Event) => (e.target as HTMLInputElement).value.trim();
const set = (patch: Partial<WiringSettings>) => ed.updateWiring(patch);
const len = (meters: number, exact = true) => lengthText(meters, ed.prefs.units, exact);
type HeightSetting = 'socketHeight' | 'switchHeight' | 'mainBoxHeight' | 'boxCeilingOffset';
const HEIGHTS: [HeightSetting, string][] = [['socketHeight', 'Socket height'], ['switchHeight', 'Switch height'], ['mainBoxHeight', 'Main box height'], ['boxCeilingOffset', 'Box below the slab']];
function setDefaultHeight(key: HeightSetting, meters: number | null) {
  if (meters !== null && meters >= 0) set({ [key]: meters });
}

// ---- tabs
const TABS: Record<typeof ed.mode, [Tab, string][]> = {
  plan: [['item', 'Item'], ['floor', 'Floor'], ['materials', 'Materials'], ['view', 'View']],
  ceiling: [['item', 'Item'], ['ceilings', 'Ceilings'], ['materials', 'Materials'], ['view', 'View']],
  wiring: [['item', 'Item'], ['summary', 'Summary'], ['setup', 'Setup'], ['cables', 'Cables'], ['view', 'View']],
  furniture: [['item', 'Item'], ['materials', 'Materials'], ['view', 'View']],
};
const side = ref<HTMLElement>();
const TOOLS_WITH_OPTIONS = ['socket', 'light', 'fan', 'local_box'];
const hasToolOptions = computed(() => ed.tool === 'column' || ed.tool === 'beam' || ed.tool === 'stair' || isCategory(ed.tool) || (ed.mode === 'wiring' && TOOLS_WITH_OPTIONS.includes(ed.tool)));
/** What the Item tab is about; null for nothing. */
const itemKey = computed(() => (ed.selection ? `${ed.selection.type} ${ed.selection.id}` : hasToolOptions.value ? ed.tool : null));
const onItem = ref(!!itemKey.value);
const tab = computed<Tab>(() => (onItem.value ? 'item' : lastTab[ed.mode]));
/** A value that is still being typed in counts, also when its tab goes away. */
function finishTyping() {
  const active = document.activeElement as HTMLElement | null;
  if (!onItem.value && active && side.value?.contains(active)) active.blur();
}
watch(itemKey, (key) => {
  finishTyping();
  onItem.value = !!key;
});
watch(() => ed.mode, () => (onItem.value = !!itemKey.value));
function openTab(t: Tab) {
  onItem.value = t === 'item';
  if (t !== 'item') lastTab[ed.mode] = t;
}

// ---- plan
const planOver = ref(false);
const uploading = ref(false);
const detecting = ref(false);
const detectNote = ref('');
function onPlanFile(e: Event) {
  const input = e.target as HTMLInputElement;
  void uploadPlan(input.files?.[0]);
  input.value = '';
}
async function uploadPlan(file?: File) {
  planOver.value = false;
  if (!file || uploading.value) return;
  uploading.value = true;
  try {
    await ed.uploadPlan(file);
  } catch (err) {
    ed.flash((err as Error).message, 'error');
  } finally {
    uploading.value = false;
  }
}
async function detect() {
  detecting.value = true;
  detectNote.value = '';
  const target = floor.value.id;
  try {
    const result = await api.detectWalls(target);
    // The floor may have been deleted meanwhile.
    if (!ed.project?.floors.some((f) => f.id === target)) return;
    if (ed.activeFloorId !== target) ed.setFloor(target);
    ed.applyDetection(result);
    detectNote.value = `${result.walls.length} walls, ${result.openings.length} openings, ${result.rooms.length} rooms (${result.model}). ${result.notes} Scale: ${result.scaleBasis}`;
  } catch (err) {
    ed.flash((err as Error).message, 'error');
  } finally {
    detecting.value = false;
  }
}
const scaleText = computed(() => (floor.value.scale ? `1 m = ${(1 / floor.value.scale).toFixed(1)} px` : 'Not calibrated'));
const elevation = computed(() => (ed.project ? floorElevation(ed.project, floor.value) : 0));
function setSlab(v: number | null) {
  if (!ed.project || ed.readOnly || v === null || v < 0) return;
  ed.project.settings = { ...ed.project.settings, slabThickness: v };
  ed.updateWiring({});
}

// ---- clear floor (two clicks: the first arms the button for a few seconds)
const clearArmed = ref(false);
let clearTimer = 0;
const hasWiring = computed(() => design.value.elements.some((e) => e.kind !== 'riser' && e.kind !== 'roller_motor') || design.value.wires.length > 0);
const hasDrawing = computed(() => hasWiring.value || design.value.walls.length + design.value.openings.length + design.value.rooms.length + (design.value.separators?.length ?? 0) + (design.value.columns?.length ?? 0) + (design.value.beams?.length ?? 0) + (design.value.stairs?.length ?? 0) + (design.value.furniture?.length ?? 0) + (design.value.dimensions?.length ?? 0) > 0);
function clearClick(scope: 'all' | 'wiring') {
  clearTimeout(clearTimer);
  if (!clearArmed.value) {
    clearArmed.value = true;
    clearTimer = window.setTimeout(() => (clearArmed.value = false), 4000);
    return;
  }
  clearArmed.value = false;
  ed.clearFloor(scope);
}
watch(() => [ed.activeFloorId, ed.mode, tab.value], () => (clearArmed.value = false));

const deletingFloor = ref(false);

// ---- selection
const el = computed(() => ed.selectedElement);
const elName = computed(() => (el.value ? elementName(design.value, el.value) : ''));
const nameOn = (f: Floor, e: El) => `${elementName(f.design, e)} (${f.name})`;
const source = computed(() => {
  const wire = el.value && supplyWire(design.value, el.value.id);
  const src = wire && byId(design.value, wire.to);
  if (src?.kind === 'riser') {
    const far = sourceThrough(ed.project!, floor.value, el.value!, src.id);
    return far && `${nameOn(far.floor, far.el)}, via ${elementName(design.value, src)}`;
  }
  return src ? elementName(design.value, src) : null;
});
/** Of a main box: its generator. Of a generator: the main boxes that it feeds. */
const backup = computed(() => {
  const found = el.value?.kind === 'main_box' ? [generatorOf(ed.project!, floor.value, el.value)] : el.value?.kind === 'generator' ? boxesOn(ed.project!, el.value.id) : [];
  return found.flatMap((s) => (s ? [s.floor.id === floor.value.id ? elementName(s.floor.design, s.el) : nameOn(s.floor, s.el)] : [])).join(', ');
});
const controlled = computed(() => (el.value?.controls ?? []).map((id) => byId(design.value, id)).filter((x) => !!x));
const partners = computed(() => (el.value?.kind === 'switch' ? groupOf(design.value, el.value).filter((s) => s.id !== el.value!.id) : []));
const selWall = computed(() => (ed.selection?.type === 'wall' ? design.value.walls.find((x) => x.id === ed.selection!.id) : undefined));
const selSeg = computed(() => Math.min(Math.max(ed.selection?.seg ?? 0, 0), (selWall.value?.thickness.length ?? 1) - 1));
const selPoint = computed(() => (selWall.value && ed.selection?.point != null && selWall.value.points[ed.selection.point] ? ed.selection.point : null));
const segLength = (w: Wall, i: number) => dist(w.points[i], w.points[i + 1]);
function setWallThickness(meters: number | null, whole: boolean) {
  if (selWall.value && meters && meters > 0) ed.setWallThickness(selWall.value.id, whole ? 'all' : selSeg.value, meters / scale.value);
}
/** The wall face that was clicked in 3D. */
const selFace = computed(() => ed.selectedFace);
const selPatch = computed(() => ed.selectedPatch);
/** A cut and its length. Of a wall also where its points are, as seen from in front: from the left end and above the floor. All in meters. */
const selCut = computed(() => {
  const cut = ed.selectedCut;
  if (!cut) return null;
  const length = cut.line.points.reduce((sum, p, i, all) => (i ? sum + dist(all[i - 1], p) : 0), 0) * scale.value;
  if (cut.type !== 'wallCut') return { on: cut.type === 'floorCut' ? 'floor' : 'ceiling', length };
  const { face } = cut.on;
  const end = dist(face.a, face.b);
  const across = (x: number) => (startsLeft(face) ? x : end - x);
  const { id, points } = cut.line;
  const closed = points.length > 3 && dist(points[0], points[points.length - 1]) < 0.5;
  const places = (closed ? points.slice(0, -1) : points).map((p, idx) => ({
    idx,
    left: across(p.x) * scale.value,
    up: p.y * scale.value,
    toLeft: (m: number) => ed.moveWallCutPoint(idx, { x: across(Math.min(end, Math.max(0, m / scale.value))), y: p.y }),
    toUp: (m: number) => ed.moveWallCutPoint(idx, { x: p.x, y: Math.min(heightOf(face), Math.max(0, m)) / scale.value }),
  }));
  return { on: 'wall', id, length, places };
});
/** Of the selected piece of the floor, without doorways; tiles that go on across cuts count. */
const groundSize = computed(() => {
  const on = ed.selectedGround;
  if (!on) return 0;
  const sizeIn = (list: { area: { key: string }; size: number }[]) => list.find((g) => g.area.key === on.key)?.size ?? 0;
  return on.size + sizeIn(ed.groundsShown(floor.value)) - sizeIn(ed.groundsIn(floor.value));
});
const faceInfo = computed(() => {
  const face = selFace.value;
  if (!face) return null;
  const size = faceSize(face, floor.value);
  const elements = ed.mode === 'wiring' ? elementsOn(face, design.value.elements, wallSegments(design.value.walls)) : [];
  return { ...size, elements: elements.map((x) => ({ id: x.id, name: elementName(design.value, x), height: elementHeight(x, w.value, floor.value) })) };
});
const selRoom = computed(() => (ed.selection?.type === 'room' ? design.value.rooms.find((x) => x.id === ed.selection!.id) : undefined));
const selArea = computed(() => ed.selectedArea);
const perimeter = computed(() => perimeterOf(selArea.value!, scale.value));
const plinth = computed(() => plinthOf(selArea.value!, floor.value));
const report = computed(() => areaReport(floor.value, ed.areas));
const totalOf = (areas: Area[]) => areas.reduce((s, a) => s + a.size, 0);
const rooms = computed(() => ed.areas.filter((a) => !a.shaft));
const shafts = computed(() => ed.areas.filter((a) => a.shaft));
const AREA_KINDS = [{ value: false, label: 'Room' }, { value: true, label: 'Shaft' }];
const SHAFT_HINT = 'For ventilation, plumbing and other ducts and pipes. Its floor and walls take no colors or textures; those it had come back when it is a room again.';
/** What is in the selected area, by kind. */
const areaContents = computed(() => {
  const els = report.value.areas.find((x) => x.area.key === selArea.value?.key)?.elements ?? [];
  const groups = els.filter((e) => countKey(e) === 'socket');
  const sockets = groups.reduce((n, e) => n + socketCount(e), 0);
  const countOf = (key: string) => {
    if (key === 'socket') return sockets;
    if (key === 'socket_groups') return groups.length === sockets ? 0 : groups.length;
    return els.filter((e) => countKey(e) === key).length;
  };
  return COUNT_ROWS.map(([key, label]) => ({ label, n: countOf(key) })).filter((r) => r.n);
});
// ---- ceilings
const selCeiling = computed(() => ed.selectedCeiling);
/** An upright face between two levels, with the ceiling below it. */
const selSide = computed(() => {
  const side = ed.selectedSide;
  return side && { side, name: ed.ceilings.find((c) => c.key === side.part)!.name, ...stepPanel(side, scale.value) };
});
const ceilingParts = computed(() => ed.ceilings.filter((c) => !c.shaft));
const selCeilingSeparator = computed(() => (ed.selection?.type === 'ceilingSeparator' ? design.value.ceilingSeparators?.find((s) => s.id === ed.selection!.id) : undefined));
const ceilingSeparated = computed(() => (selCeilingSeparator.value ? separatorSides(ed.ceilings, selCeilingSeparator.value) : null));
const levelText = (c: { drop: number; level: number }) => (c.drop ? `−${len(c.drop)} · ${len(c.level)}` : len(c.level));
function setDrop(m: number | null) {
  if (selCeiling.value) ed.setCeilingDrop(selCeiling.value, Math.min(mostDrop(floor.value, selCeiling.value.ceiling), Math.max(0, m ?? 0)));
}
const selSeparator = computed(() => (ed.selection?.type === 'separator' ? design.value.separators?.find((s) => s.id === ed.selection!.id) : undefined));
const separated = computed(() => (selSeparator.value ? separatorSides(ed.areas, selSeparator.value) : null));
const separatorLength = computed(() => (selSeparator.value?.points ?? selCeilingSeparator.value?.points ?? []).reduce((sum, p, i, all) => (i ? sum + dist(all[i - 1], p) : 0), 0) * scale.value);
// ---- columns and beams
const COLUMN_SHAPES = [{ value: 'rect' as const, label: 'Rectangular' }, { value: 'round' as const, label: 'Round' }];
const selColumn = computed(() => (ed.selection?.type === 'column' ? design.value.columns?.find((c) => c.id === ed.selection!.id) : undefined));
const selBeam = computed(() => (ed.selection?.type === 'beam' ? design.value.beams?.find((b) => b.id === ed.selection!.id) : undefined));
// ---- furniture: what the tool places
const toolChoice = computed(() => (isCategory(ed.tool) ? ed.furnitureChoice(ed.tool) : null));
const toolTypes = computed(() => {
  const category = ed.tool;
  return isCategory(category) ? ed.furnitureTypesOf(category).map((t) => ({ value: t.id, label: t.name, detail: ed.lookOfFurniture({ category, type: t.id }).model.label })) : [];
});
function chooseType(id: string) {
  const type = ed.furnitureTypes.find((t) => t.id === id);
  if (type && isCategory(ed.tool)) ed.chooseFurniture(ed.tool, type.model, id);
}

// ---- stairs
const stairAbove = computed(() => floorAbove(ed.project!, floor.value));
const stairSetting = computed(() => ({ height: stairHeight(ed.project!, floor.value), scale: scale.value }));
const stairIssues = computed(() => (ed.selectedStair ? stairProblems(ed.project!, floor.value, ed.selectedStair, ed.prefs.units, [...ed.routes.values()]) : []));
/** Another width leaves it against its wall; to turn to the other side, it stays in its place. */
function changeStair(patch: Partial<Stair>) {
  const { stair } = ed.selectedStair!;
  ed.changeStair(stair.id, patch.width !== undefined ? withWidth(stair, patch.width, design.value.walls, stairSetting.value) : 'flip' in patch ? aroundMiddle(stair, patch, stairSetting.value) : patch);
}
const turnStair = (rot: number) => ed.changeStair(ed.selectedStair!.stair.id, aroundMiddle(ed.selectedStair!.stair, { rot: rot - 360 * Math.ceil((rot - 180) / 360) }, stairSetting.value));
const inRange = (m: number | null, from: number, to: number): m is number => m !== null && m >= from && m <= to;
/** Room to stand up straight is left under every beam. */
const deepest = computed(() => floor.value.ceiling_height - 1);
function setColumn(patch: { width?: number | null; depth?: number | null }) {
  for (const [key, m] of Object.entries(patch)) if (inRange(m, 0.05, 5)) ed.changeColumn(selColumn.value!.id, { [key]: m / scale.value });
}
const blocked = computed(() => design.value.openings.length && (selColumn.value || selBeam.value) ? placeOpenings(design.value.openings, design.value.walls).filter((o) => {
  const own = structureAt(o, { columns: selColumn.value && [selColumn.value], beams: selBeam.value && [selBeam.value] });
  return own.column || openingSill(o.opening) + openingHeight(o.opening) > floor.value.ceiling_height - own.beam + 1e-6;
}).map((o) => OPENING_LABEL[o.opening.type].toLowerCase()) : []);
const selDimension = computed(() => {
  const d = ed.selection?.type === 'dimension' && design.value.dimensions?.find((x) => x.id === ed.selection!.id);
  return d ? { ...layoutDimension(d), d } : null;
});
/** The point of the selected dimension that moves when its length is typed in. */
const movingEnd = ref<DimensionEnd>('b');
watch(() => selDimension.value?.d.id, () => (movingEnd.value = 'b'));
/** Both points, the left or upper one first. */
const dimensionEnds = computed(() => {
  const { dir, from, to } = selDimension.value!;
  if (dir === 'slant') return [];
  const names = dir === 'x' ? ['Left', 'Right'] : ['Top', 'Bottom'];
  const order: DimensionEnd[] = from[dir] <= to[dir] ? ['a', 'b'] : ['b', 'a'];
  return order.map((value, i) => ({ value, label: names[i] }));
});
/** Why the length cannot be typed in, if so. */
const dimensionFixed = computed(() => {
  if (!floor.value.scale) return 'Set the scale of the plan to change the distance here.';
  return dimensionProblem(design.value, selDimension.value!.d, movingEnd.value);
});
const DIRECTION_LABEL = { x: 'Horizontal distance', y: 'Vertical distance', slant: 'Diagonal distance' };
const elArea = computed(() => (el.value ? areaOfElement(ed.areas, el.value, wallSegments(design.value.walls)) : undefined));
/** Names an area that has no label yet. */
function nameArea(area: Area, e: Event) {
  const name = (e.target as HTMLInputElement).value.trim();
  if (name) ed.selection = { type: 'room', id: ed.addRoom(name, area.at) };
}
const selOpening = computed(() => (ed.selection?.type === 'opening' ? design.value.openings.find((x) => x.id === ed.selection!.id) : undefined));
const canOpen = computed(() => selOpening.value?.type === 'door' && doorTypeOf(selOpening.value, ed.doorTypes)?.opens !== 'passage');
const openingAt = computed(() => (selOpening.value ? placeOpenings([selOpening.value], design.value.walls)[0] : undefined));
const openingGaps = computed(() => {
  const at = openingAt.value;
  return at ? [at.from, dist(at.seg.a, at.seg.b) - at.to].map((d) => len(d * scale.value)).join(' / ') : '';
});
/** What is in the way of the selected door or window. */
const openingTop = computed(() => (openingAt.value ? levelOver(openingAt.value, floor.value) : floor.value.ceiling_height));
const openingMeets = computed(() => (openingAt.value ? structureAt(openingAt.value, design.value) : { column: false, beam: 0 }));
const OPENING_LABEL: Record<Opening['type'], string> = { door: 'Door', window: 'Window', roller: 'Roller door' };
const OPENING_TYPES = (['door', 'window', 'roller'] as const).map((value) => ({ value, label: value === 'roller' ? 'Roller' : OPENING_LABEL[value] }));
const typesOf = (kind: 'socket' | 'light') => [{ value: false, label: kind === 'socket' ? 'Socket' : 'Ceiling light' }, { value: true, label: 'Wire-out' }];
const WIRE_OUT_HINT = { socket: 'A cable out of the wall, for an oven, a boiler or a lamp with its own switch.', light: 'A cable out of the wall for a lamp that a wall switch controls.' };
const BOX_TYPES: { value: BoxType; label: string }[] = [{ value: 'sockets', label: 'Sockets' }, { value: 'lighting', label: 'Lighting' }];
const editOpening = (patch: Partial<Opening>) => ed.updateOpening(selOpening.value!.id, patch);
function setOpeningWidth(m: number | null) {
  if (m !== null && m >= 0.2) ed.setOpeningWidth(selOpening.value!.id, m / scale.value);
}
const selWire = computed(() => (ed.selection?.type === 'wire' ? ed.wired!.wires.find((x) => x.id === ed.selection!.id) : undefined));
const through = computed(() => (selWire.value ? ed.throughRiser(selWire.value.id) : null));
const wireEnds = computed(() => {
  const wire = selWire.value;
  if (through.value) {
    const { start, child, source: src } = through.value;
    return `${nameOn(start, child)} → ${src ? nameOn(src.floor, src.el) : 'no source'}`;
  }
  const a = wire && byId(design.value, wire.from);
  const b = wire && byId(design.value, wire.to);
  return a && b ? `${elementName(design.value, a)} → ${elementName(design.value, b)}` : '';
});
function setCableCut(cut: number | null) {
  const id = selWire.value?.id;
  ed.mutate((d) => {
    const wire = d.wires.find((x) => x.id === id);
    if (wire) wire.cut = cut;
  });
}
const wireCores = computed(() => (selWire.value ? cableCores(ed.wired!, selWire.value, w.value) : 3));
const CORES: ['two_way' | 'intermediate', string][] = [['two_way', 'Two-way switches'], ['intermediate', 'Intermediate switches']];
const scale = computed(() => effectiveScale(floor.value));

function editEl(fn: (e: NonNullable<typeof el.value>) => void) {
  const id = el.value?.id;
  if (id) ed.mutate((d) => { const target = byId(d, id); if (target) fn(target); });
}
function setHeight(meters: number | null) {
  editEl((x) => (x.height = meters !== null && meters >= 0 ? meters : null));
}
/** The access door below the selected box, when it is above a lowered ceiling. */
const elHatch = computed(() => (el.value?.kind === 'local_box' ? ed.hatchesOf(floor.value).find((h) => h.boxes.includes(el.value!.id)) : undefined));
const boxTight = computed(() => el.value?.kind === 'local_box' && isBoxTight(el.value, w.value, floor.value));
const boxInBeam = computed(() => el.value?.kind === 'local_box' && isBoxInBeam(el.value, w.value, floor.value));
/** While typing, a number can be out of range: that waits until the field is left. */
const isSocketCount = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_SOCKETS;
function setSockets(n: number) {
  if (el.value?.kind === 'socket' && isSocketCount(n) && n !== socketCount(el.value)) editEl((x) => (x.count = n > 1 ? n : undefined));
}
function startConnect() {
  const id = el.value!.id;
  ed.setTool('connect');
  ed.connectFromId = id;
}
function linkLights() {
  ed.linkingSwitchId = el.value!.id;
}

// ---- summary
const floors = computed(() => ed.project?.floors ?? []);
const scope = ref<'floor' | 'house'>('floor');
const wholeHouse = computed(() => scope.value === 'house' && floors.value.length > 1);
const wholeName = computed(() => (ed.project?.type === 'house' ? 'Whole house' : 'Whole building'));
const perFloor = computed(() => (wholeHouse.value ? ed.floorSummaries : []));
const sum = computed(() => (wholeHouse.value ? addSummaries(perFloor.value.map((f) => f.sum)) : summarize(ed.wired!, w.value, floor.value, ed.routes)));
const unsupplied = computed(() => perFloor.value.filter((f) => f.sum.unconnected));
const unscaled = computed(() => perFloor.value.filter((f) => !f.floor.scale && f.floor.design.elements.length));
/** Things to look at, for the Summary tab. */
const issues = computed(() => sum.value.unconnected + sum.value.unlinked + sum.value.clashing);
/** The floor with the main box, when boxes here wait for a riser to it. */
const riserTo = computed(() => {
  const supply = ed.project && supplyFloor(ed.project);
  const waiting = supply && supply.id !== floor.value.id && !risersOf(design.value).length && design.value.elements.some((e) => (e.kind === 'local_box' || e.kind === 'roller_motor') && !supplyWire(design.value, e.id));
  return waiting ? supply : null;
});

// ---- risers
const ground = computed(() => groundFloor(ed.project!));
const others = computed(() => floors.value.filter((f) => f.id !== ground.value.id));
const throughCount = computed(() => floors.value.reduce((n, f) => n + f.design.wires.filter((x) => x.to === el.value?.id).length, 0));
const notLinedUp = computed(() => others.value.filter((f) => !linedUp(ground.value, f)));
const COUNT_ROWS: [string, string][] = [
  ['socket', 'Sockets'],
  ['socket_groups', 'Socket groups'],
  ['wire_out:socket', 'Power wire-outs'],
  ['light', 'Lights'],
  ['wire_out:light', 'Light wire-outs'],
  ['fan', 'Fans'],
  ['roller_motor', 'Automatic roller doors'],
  ['switch', 'Switches'],
  ['switch:two_way', 'Two-way switches'],
  ['switch:intermediate', 'Intermediate switches'],
  ['local_box:sockets', 'Socket boxes'],
  ['local_box:lighting', 'Lighting boxes'],
  ['main_box', 'Main boxes'],
  ['generator', 'Generators'],
  ['riser', 'Risers'],
];
/** Rows that say something: some kinds are only listed when there are any. */
function hasRow(key: string) {
  if (key.startsWith('switch:') || key.startsWith('wire_out:') || key === 'generator') return !!sum.value.counts[key];
  if (key === 'socket_groups') return sum.value.counts.socket_groups !== sum.value.counts.socket;
  return key !== 'riser' || floors.value.length > 1;
}
const COLORS: [WireKind, string][] = [
  ['entry', 'Supply'],
  ['generator', 'Generator'],
  ['feeder', 'Main box'],
  ['socket', 'Sockets'],
  ['light', 'Lighting'],
  ['fan', 'Fans'],
  ['motor', 'Roller doors'],
  ['switch', 'Switch runs'],
];
const LAYERS: [keyof typeof ed.view, string][] = [
  ['walls', 'Walls'],
  ['structure', 'Columns, beams & stairs'],
  ['ceilings', 'Ceilings'],
  ['openings', 'Doors & windows'],
  ['rooms', 'Room names'],
  ['areas', 'Areas'],
  ['dimensions', 'Dimensions'],
  ['furniture', 'Furniture'],
  ['wires', 'Wiring'],
  ['sockets', 'Sockets'],
  ['lights', 'Lights'],
  ['fans', 'Fans'],
  ['motors', 'Roller door motors'],
  ['switches', 'Switches'],
  ['boxes', 'Boxes & entry'],
  ['names', 'Labels'],
  ['heights', 'Heights'],
];
</script>

<template>
  <div ref="side" class="side-in">
    <TabBar :label="{ plan: 'Plan panel', ceiling: 'Ceiling panel', wiring: 'Wiring panel', furniture: 'Furniture panel' }[ed.mode]" :tabs="TABS[ed.mode].map(([value, label]) => ({ value, label, ...(value === 'summary' && issues ? { badge: issues, badgeTitle: `${issues} to look at` } : {}) }))" :model-value="tab" @update:model-value="openTab" />
    <div :key="ed.mode + tab" class="scroll" role="tabpanel">
    <template v-if="tab === 'item'">
    <section v-if="selFace && faceInfo" class="panel">
      <h3>{{ faceInfo.thickness ? 'Wall face' : 'Side of a column' }}</h3>
      <!-- The finish comes first: the rest is only information. -->
      <template v-if="selFace.area?.shaft">
        <ChoiceGroup caption label="This side is in a" :options="AREA_KINDS" :model-value="true" :disabled="ed.readOnly" @update:model-value="ed.setShaft(selFace.area, $event)" />
        <p class="hint">{{ SHAFT_HINT }}</p>
      </template>
      <FacePaint v-else-if="selPatch" :key="selPatch.key" :patch="selPatch" />
      <template v-if="selPatch?.divided">
        <h3>This piece</h3>
        <dl class="values">
          <div><dt>Length</dt><dd>{{ len(selPatch.frame.length, !!floor.scale) }}</dd></div>
          <div><dt>Height</dt><dd>{{ len(selPatch.frame.height) }}</dd></div>
          <div><dt>Surface</dt><dd>{{ sizeText(selPatch.size, floor) }}</dd></div>
        </dl>
      </template>
      <h3>{{ selPatch?.divided ? 'Whole wall face' : 'Size' }}</h3>
      <dl class="values">
        <div><dt>Area</dt><dd>{{ selFace.area?.name ?? 'Outside' }}</dd></div>
        <div><dt>Floor</dt><dd>{{ floor.name }}</dd></div>
        <div><dt>Length</dt><dd>{{ len(faceInfo.length, !!floor.scale) }}</dd></div>
        <div><dt>Height</dt><dd>{{ len(faceInfo.height) }}</dd></div>
        <div v-if="faceInfo.thickness"><dt>Wall thickness</dt><dd>{{ len(faceInfo.thickness[0], !!floor.scale) }}<template v-if="faceInfo.thickness[1] - faceInfo.thickness[0] > 0.001"> to {{ len(faceInfo.thickness[1], !!floor.scale) }}</template></dd></div>
        <div><dt>Surface</dt><dd>{{ sizeText(faceInfo.gross, floor) }}</dd></div>
        <div v-if="selFace.openings.length"><dt>Without openings</dt><dd>{{ sizeText(faceInfo.net, floor) }}</dd></div>
      </dl>
      <template v-if="selFace.openings.length">
        <h3>Doors and windows</h3>
        <dl class="values">
          <div v-for="o in selFace.openings" :key="o.at.opening.id"><dt>{{ OPENING_LABEL[o.at.opening.type] }}</dt><dd>{{ len((o.to - o.from) * scale, !!floor.scale) }} × {{ len(o.top - o.bottom) }}</dd></div>
        </dl>
      </template>
      <template v-if="ed.mode === 'wiring'">
        <h3>On this wall</h3>
        <dl v-if="faceInfo.elements.length" class="values">
          <div v-for="x in faceInfo.elements" :key="x.id"><dt>{{ x.name }}</dt><dd>{{ len(x.height) }} high</dd></div>
        </dl>
        <p v-else class="hint">No sockets, switches or boxes on this side.</p>
      </template>
      <div class="buttons"><button type="button" class="btn small" @click="ed.showFaceOnPlan()">Show {{ faceInfo.thickness ? 'wall' : 'column' }} in 2D</button></div>
    </section>
    <section v-else-if="selSide" class="panel">
      <h3>Vertical face · {{ selSide.name }}</h3>
      <FacePaint :key="selSide.side.key" :side="selSide.side" />
      <h3>Size</h3>
      <dl class="values">
        <div><dt>Length</dt><dd>{{ len(selSide.length, !!floor.scale) }}</dd></div>
        <div><dt>Height</dt><dd>{{ len(selSide.height) }}</dd></div>
        <div><dt>Surface</dt><dd>{{ sizeText(selSide.length * selSide.height, floor) }}</dd></div>
      </dl>
      <div class="buttons"><button type="button" class="btn small" @click="ed.selection = { type: 'ceiling', id: selSide.side.part }">Select its ceiling</button></div>
    </section>
    <section v-else-if="selCut" class="panel">
      <h3>Cut of a {{ selCut.on }}</h3>
      <template v-if="selCut.places">
        <template v-for="p in selCut.places" :key="`${selCut.id} ${p.idx}`">
          <h3>Point {{ p.idx + 1 }}</h3>
          <div class="two">
            <LengthInput label="From the left" :value="p.left" :min="0" :step="0.01" @change="(m) => m !== null && p.toLeft(m)" />
            <LengthInput label="Above the floor" :value="p.up" :min="0" :step="0.01" @change="(m) => m !== null && p.toUp(m)" />
          </div>
        </template>
      </template>
      <dl class="values"><div><dt>Length</dt><dd>{{ len(selCut.length, !!floor.scale) }}</dd></div></dl>
      <p class="hint">Only divides the finish of this {{ selCut.on }}: each piece can have its own color or texture. Drag its points to change it.</p>
      <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
    </section>
    <section v-else-if="ed.selection?.type === 'ground' && ed.selectedGround && !selArea" class="panel">
      <h3>Floor · {{ ed.selectedGround.name }}</h3>
      <FacePaint :key="ed.selectedGround.key" :ground="ed.selectedGround" />
      <h3>Size</h3>
      <dl class="values"><div><dt>Surface</dt><dd>{{ sizeText(groundSize, floor) }}</dd></div></dl>
    </section>
    <section v-else-if="ed.selection?.type === 'cover' && ed.selectedCover && !selCeiling" class="panel">
      <h3>Ceiling · {{ ed.selectedCover.name }}</h3>
      <FacePaint :key="ed.selectedCover.key" :ceiling="ed.selectedCover" />
      <h3>Size</h3>
      <dl class="values">
        <div><dt>Height under it</dt><dd>{{ len(ed.selectedCover.level) }}</dd></div>
        <div><dt>Surface</dt><dd>{{ sizeText(ed.selectedCover.laid.size, floor) }}</dd></div>
      </dl>
      <p class="hint">To change its height, select one of its parts in 2D.</p>
    </section>
    <fieldset v-else class="edits" :disabled="ed.readOnly">
    <!-- selection -->
    <section v-if="el" class="panel">
      <h3>{{ elName }}</h3>
      <TextField label="Label" :value="el.label ?? ''" :placeholder="elName" raised maxlength="40" @change="(e: Event) => editEl((x) => (x.label = textOf(e) || undefined))" />
      <ChoiceGroup v-if="canBeWireOut(el.kind)" caption label="Type" :options="typesOf(el.kind)" :model-value="isWireOut(el)" @update:model-value="ed.setWireOut(el.id, $event)" />
      <p v-if="canBeWireOut(el.kind) && isWireOut(el)" class="hint">{{ WIRE_OUT_HINT[el.kind] }}</p>
      <LengthInput v-if="!isFree(el)" :key="el.id" label="Height above floor" :value="el.height" :fallback="elementHeight({ ...el, height: null }, w, floor)" @change="setHeight" />
      <CountField v-if="el.kind === 'socket' && !isWireOut(el)" :key="`${el.id} count`" label="Sockets in group" :model-value="socketCount(el)" :min="1" :max="MAX_SOCKETS" @update:model-value="setSockets" />
      <ChoiceGroup v-if="el.kind === 'local_box'" caption label="Box type" :options="BOX_TYPES" :model-value="el.boxType ?? 'sockets'" @update:model-value="ed.setBoxType(el.id, $event)" />
      <AppAlert v-if="boxTight" tone="warning">Too little room for the box: it is 6 cm high, and has to fit between the lowered ceiling and the slab.</AppAlert>
      <AppAlert v-if="boxInBeam" tone="warning">This box is inside a beam. Move it out from under the beam, or set its height below it.</AppAlert>
      <HatchPanel v-if="elHatch" :hatch="elHatch" />
      <label v-if="el.kind === 'fan'" class="check" title="The fan keeps running for a few minutes after it is switched off. It then needs a constant phase as well: 4 wires instead of 3, unless the switch has its own cable to the fan.">
        <input type="checkbox" :checked="el.timer" @change="(e) => editEl((x) => (x.timer = (e.target as HTMLInputElement).checked || undefined))" /><span>Run-on timer<small>Needs a constant live wire.</small></span>
      </label>
      <dl class="values">
        <div v-if="ed.areas.length"><dt>Area</dt><dd>{{ elArea?.name ?? 'Outside' }}</dd></div>
        <div v-if="el.kind === 'riser'"><dt>Cables through it</dt><dd>{{ throughCount }}</dd></div>
        <div v-if="needsSupply(el)"><dt>Fed from</dt><dd :class="{ danger: !source }">{{ source ?? 'Not connected' }}</dd></div>
        <div v-if="el.kind === 'main_box' && backup"><dt>Generator</dt><dd>{{ backup }}</dd></div>
        <div v-if="el.kind === 'generator'"><dt>Feeds</dt><dd :class="{ danger: !backup }">{{ backup || 'No main box' }}</dd></div>
        <template v-if="el.kind === 'switch'">
          <div><dt>Type</dt><dd>{{ ROLE_LABEL[switchRole(design, el)] }}</dd></div>
          <div v-if="partners.length"><dt>Works with</dt><dd>{{ partners.map((s) => elementName(design, s)).join(', ') }}</dd></div>
          <div v-if="!controlled.length"><dt>Controls</dt><dd class="danger">Nothing linked</dd></div>
        </template>
      </dl>
      <template v-if="el.kind === 'riser'">
        <p class="hint">Cables pass through the slab here. The riser is on every floor: moving or deleting it does the same on the others.</p>
        <AppAlert v-if="notLinedUp.length" tone="warning">Not lined up with {{ ground.name }}: {{ notLinedUp.map((f) => f.name).join(', ') }}. The riser's place there is a guess. Mark a matching point in 1 · Plan.</AppAlert>
      </template>
      <p v-if="el.kind === 'generator'" class="hint">The generator, or the inlet that it is plugged into. To connect it to another main box, use Connect: click the box, then the generator. What it powers is chosen with a changeover switch in the box.</p>
      <p v-if="el.kind === 'roller_motor'" class="hint">The motor of a roller door. It moves with the door: change its side and end in 1 · Plan. Deleting it makes the door a manual one.</p>
      <div v-if="needsSupply(el)" class="buttons">
        <button type="button" class="btn small" @click="startConnect">Change source</button>
        <button v-if="el.kind === 'socket' || el.kind === 'light' || el.kind === 'fan' || el.kind === 'roller_motor'" type="button" class="btn small" @click="ed.directToMain(el.id)">Direct to main box</button>
      </div>
      <template v-if="el.kind === 'switch'">
        <div v-if="controlled.length">
          <div class="part-name">Controls</div>
          <ul class="chips">
            <li v-for="l in controlled" :key="l.id">{{ elementName(design, l) }}<button type="button" title="Unlink" :aria-label="`Unlink ${elementName(design, l)}`" @click="ed.toggleSwitchLink(el.id, l.id)"><AppIcon name="close" :size="14" /></button></li>
          </ul>
        </div>
        <div class="buttons">
          <button type="button" class="btn small" :class="{ success: ed.linkingSwitchId === el.id }" @click="ed.linkingSwitchId === el.id ? (ed.linkingSwitchId = null) : linkLights()">{{ ed.linkingSwitchId === el.id ? 'Done linking' : 'Link lights and fans' }}</button>
          <button type="button" class="btn small" :disabled="!controlled.length" :title="controlled.length ? 'To control the same lights and fans from one more place' : 'Link something to this switch first'" @click="ed.addTwin(el.id)">Add another switch for these</button>
          <button v-if="partners.length" type="button" class="btn small" title="Unlinks the lights and fans from this switch only" @click="ed.separateSwitch(el.id)">Separate from the others</button>
        </div>
      </template>
      <button v-if="el.kind === 'main_box'" type="button" class="btn small block" @click="ed.openPanel('main_box', el.id)">Show breakers</button>
      <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
    </section>

    <section v-else-if="selWire" class="panel">
      <h3>Cable · {{ CABLE_LABEL[cableType(design, selWire)] }}</h3>
      <SelectField v-if="!selWire.through?.leg" label="Size, mm²" :options="[{ value: null as number | null, label: `Default (${cutLabel(w.cuts[cableType(design, selWire)], wireCores)})` }, ...CUTS.map((c) => ({ value: c as number | null, label: cutLabel(c, wireCores) }))]" :model-value="selWire.cut ?? null" @update:model-value="setCableCut" />
      <dl class="values">
        <div v-if="selWire.through?.leg"><dt>Size</dt><dd>{{ cutLabel(cableCut(ed.wired!, selWire, w), wireCores) }}</dd></div>
        <div><dt>Run</dt><dd>{{ wireEnds }}</dd></div>
        <div><dt>Length</dt><dd>{{ (through?.length ?? wireLength(design, selWire, w, floor, ed.routes)).toFixed(1) }} m</dd></div>
      </dl>
      <p v-if="through" class="hint">The length is for the whole cable, over both floors.</p>
      <template v-if="selWire.through?.leg">
        <p class="hint">Change its size, route or source on the floor it comes from.</p>
        <div class="buttons"><button type="button" class="btn small" @click="ed.setFloor(selWire.through!.leg!.floor)">Open {{ through?.start.name }}</button></div>
      </template>
      <template v-else>
        <p class="hint how">Double-click the cable to add a bend; drag bends to shape the route; double-click a bend to remove it.</p>
        <div class="buttons">
          <button type="button" class="btn small" :disabled="!selWire.waypoints.length" @click="ed.mutate((d) => { const x = d.wires.find((y) => y.id === selWire!.id); if (x) x.waypoints = []; })">Reset route</button>
          <button v-if="selWire.kind !== 'switch'" type="button" class="btn small quiet danger" @click="ed.removeSelection()">Disconnect</button>
        </div>
      </template>
    </section>

    <section v-else-if="selWall" class="panel">
      <h3>{{ selWall.thickness.length > 1 ? `Wall · segment ${selSeg + 1} of ${selWall.thickness.length}` : 'Wall' }}</h3>
      <LengthInput label="Thickness" :value="selWall.thickness[selSeg] * scale" :min="0.01" :step="0.01" @change="(m) => setWallThickness(m, false)" />
      <div v-if="selWall.thickness.some((t) => Math.abs(t - selWall!.thickness[selSeg]) > 1e-6)" class="buttons"><button type="button" class="btn small" @click="setWallThickness(selWall.thickness[selSeg] * scale, true)">Apply to whole wall</button></div>
      <dl class="values">
        <div><dt>Length</dt><dd>{{ len(segLength(selWall, selSeg) * scale) }}</dd></div>
        <div v-if="selWall.thickness.length > 1"><dt>Whole wall</dt><dd>{{ len(selWall.thickness.reduce((s, _, i) => s + segLength(selWall!, i), 0) * scale) }}</dd></div>
      </dl>
      <template v-if="selPoint != null">
        <h3>Point {{ selPoint + 1 }}</h3>
        <div class="buttons">
          <button v-if="selPoint > 0 && selPoint < selWall.points.length - 1" type="button" class="btn small" @click="ed.splitWallAtSelection()">Split here</button>
          <button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Remove point</button>
        </div>
      </template>
      <template v-else>
        <p class="hint how">Click a point to split the wall there or remove it. Alt-drag moves a point on its own.</p>
        <div class="buttons">
          <button v-if="selWall.thickness.length > 1" type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete segment</button>
          <button type="button" class="btn small quiet danger" @click="ed.removeWall(selWall.id)">Delete {{ selWall.thickness.length > 1 ? 'whole wall' : 'wall' }}</button>
        </div>
      </template>
    </section>

    <section v-else-if="selSeparator && separated" class="panel">
      <h3>Separator</h3>
      <AppAlert v-if="!separated.divides" tone="warning">It does not divide anything: the same area is on both sides. Drag its ends onto walls or other separators.</AppAlert>
      <dl class="values">
        <template v-if="separated.divides"><div v-for="a in separated.areas" :key="a.key"><dt>{{ a.name }}</dt><dd>{{ sizeText(a.size, floor) }}</dd></div></template>
        <div><dt>Length</dt><dd>{{ len(separatorLength, !!floor.scale) }}</dd></div>
      </dl>
      <p class="hint">Only divides areas. Cables, sockets, doors and finishes ignore it. To give parts of a floor or a wall another finish, cut them in 3D. Drag its points to change it.</p>
      <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
    </section>

    <section v-else-if="selColumn" class="panel">
      <h3>Column</h3>
      <AppAlert v-if="blocked.length" tone="danger">In the way of a {{ blocked.join(' and a ') }}.</AppAlert>
      <ChoiceGroup label="Shape" :options="COLUMN_SHAPES" :model-value="selColumn.shape" @update:model-value="ed.changeColumn(selColumn.id, { shape: $event })" />
      <div class="two">
        <LengthInput :label="selColumn.shape === 'round' ? 'Diameter' : 'Width'" :value="selColumn.width * scale" :min="0.05" :max="5" :step="0.05" @change="(m) => setColumn({ width: m })" />
        <LengthInput v-if="selColumn.shape === 'rect'" label="Depth" :value="selColumn.depth * scale" :min="0.05" :max="5" :step="0.05" @change="(m) => setColumn({ depth: m })" />
      </div>
      <TextField v-if="selColumn.shape === 'rect'" label="Turned" type="number" unit="°" min="-180" max="180" step="5" :value="+selColumn.rot.toFixed(1)" @change="(e: Event) => ed.changeColumn(selColumn!.id, { rot: num(e) || 0 })" />
      <p class="hint how">From the floor to the slab. It takes the place of the walls it is in. Drag it to move it; hold Alt to place it freely.</p>
      <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
    </section>

    <section v-else-if="selBeam" class="panel">
      <h3>Beam</h3>
      <AppAlert v-if="blocked.length" tone="danger">Lower than the top of a {{ blocked.join(' and a ') }}.</AppAlert>
      <div class="two">
        <LengthInput label="Width" :value="selBeam.width * scale" :min="0.05" :max="3" :step="0.05" @change="(m) => { if (inRange(m, 0.05, 3)) ed.changeBeam(selBeam!.id, { width: m / scale }); }" />
        <LengthInput label="Depth" title="Down from the slab" :value="selBeam.depth" :min="0.05" :max="deepest" :step="0.05" @change="(m) => { if (inRange(m, 0.05, deepest)) ed.changeBeam(selBeam!.id, { depth: m }); }" />
      </div>
      <dl class="values">
        <div><dt>Length</dt><dd>{{ len(dist(selBeam.a, selBeam.b) * scale, !!floor.scale) }}</dd></div>
        <div><dt>Height under it</dt><dd>{{ len(floor.ceiling_height - selBeam.depth) }}</dd></div>
      </dl>
      <p class="hint how">Hangs from the slab. Walls under it end at its underside. Drag it, or one of its ends.</p>
      <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
    </section>

    <section v-else-if="ed.selectedStair" class="panel">
      <h3>Stairs</h3>
      <AppAlert v-if="!stairAbove" tone="warning">There is no floor above them yet.</AppAlert>
      <AppAlert v-else-if="stairAbove.design.walls.length && !linedUp(floor, stairAbove)" tone="warning">Where they arrive is a guess: line up the floors in 1 · Plan.</AppAlert>
      <StairPanel :key="ed.selectedStair.stair.id" :stair="ed.selectedStair.stair" :problems="stairIssues" @change="changeStair" />
      <template v-if="!ed.readOnly">
        <h3>On the plan</h3>
        <TextField label="Turned" type="number" unit="°" min="-180" max="180" step="5" :value="+ed.selectedStair.stair.rot.toFixed(1)" @change="(e: Event) => turnStair(num(e) || 0)" />
        <div class="buttons">
          <button type="button" class="btn small" title="E" @click="turnStair(ed.selectedStair.stair.rot + 90)">Turn by 90°</button>
          <button type="button" class="btn small" title="X" @click="changeStair({ flip: !ed.selectedStair.stair.flip || undefined })">Mirror</button>
          <button v-if="ed.space" type="button" class="btn small" @click="ed.showOpeningOnPlan()">Show on plan</button>
        </div>
        <p class="hint how">{{ stairAbove ? `They lead to ${stairAbove.name}, with an opening in its floor.` : 'They lead to the next floor up.' }} Drag them on the plan to move them, or a side to change their size; hold Alt to place them freely.</p>
        <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
      </template>
    </section>

    <section v-else-if="ed.selectedFurniture" class="panel">
      <h3>{{ CATEGORIES[ed.selectedFurniture.category]?.label ?? 'Furniture' }}</h3>
      <FurniturePanel :key="ed.selectedFurniture.id" :item="ed.selectedFurniture" />
    </section>

    <section v-else-if="selCeiling" class="panel">
      <h3>Ceiling · {{ selCeiling.name }}</h3>
      <div class="two">
        <LengthInput :key="selCeiling.key" label="Lowered by" title="From the slab down to the top of the ceiling" :value="selCeiling.drop" :min="0" :max="mostDrop(floor, selCeiling.ceiling)" :step="0.05" @change="setDrop" />
        <LengthInput v-if="selCeiling.drop" :key="`${selCeiling.key} thickness`" label="Thickness" title="Of this part. It is below the height that it is lowered to" :value="selCeiling.thickness" :min="THICKNESS_RANGE.least" :max="THICKNESS_RANGE.most" :step="0.001" @change="(m) => m && ed.setCeilingThickness(selCeiling!, m)" />
      </div>
      <AppAlert v-if="selCeiling.drop && selCeiling.beam" tone="warning">A beam comes out {{ len(selCeiling.beam - selCeiling.drop) }} below this ceiling.</AppAlert>
      <div v-if="selCeiling.beam && selCeiling.beam <= mostDrop(floor, selCeiling.ceiling)" class="buttons"><button type="button" class="btn small" @click="setDrop(selCeiling.beam)">Lower to hide the beam ({{ len(selCeiling.beam) }})</button></div>
      <dl class="values">
        <div><dt>Height under it</dt><dd>{{ len(selCeiling.level) }}</dd></div>
        <div><dt>Surface</dt><dd>{{ sizeText(selCeiling.laid.size, floor) }}</dd></div>
      </dl>
      <p class="hint how">0 for no lowered ceiling. To give a part of the room another height, divide it with a separator first.</p>
      <FacePaint v-if="ed.selectedCover" :key="ed.selectedCover.key" :ceiling="ed.selectedCover" />
      <p v-if="ed.selectedCover && ed.selectedCover.parts.length > 1" class="hint">The finish goes on over all ceilings beside it at this height. To divide it, cut it in 3D.</p>
    </section>

    <section v-else-if="ed.selectedHatch" class="panel">
      <HatchPanel :hatch="ed.selectedHatch" />
    </section>

    <section v-else-if="selCeilingSeparator && ceilingSeparated" class="panel">
      <h3>Ceiling separator</h3>
      <AppAlert v-if="!ceilingSeparated.divides" tone="warning">It does not divide anything: the same ceiling is on both sides. Drag its ends onto walls or other separators.</AppAlert>
      <dl class="values">
        <template v-if="ceilingSeparated.divides"><div v-for="c in ceilingSeparated.areas" :key="c.key"><dt>{{ c.name }}</dt><dd>{{ levelText(c) }}</dd></div></template>
        <div><dt>Length</dt><dd>{{ len(separatorLength, !!floor.scale) }}</dd></div>
      </dl>
      <p class="hint">Only divides the ceiling into heights, not the room. To give parts of it another finish, cut it in 3D. Drag its points to change it.</p>
      <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
    </section>

    <section v-else-if="selDimension" class="panel">
      <h3>Dimension</h3>
      <LengthInput v-if="!ed.readOnly && !dimensionFixed" :key="selDimension.d.id" :label="DIRECTION_LABEL[selDimension.dir]" :value="selDimension.length * scale" :min="0.01" :step="0.05" @change="(m) => m !== null && ed.setDimensionLength(selDimension!.d.id, m / scale, movingEnd)" />
      <dl v-else class="values"><div><dt>{{ DIRECTION_LABEL[selDimension.dir] }}</dt><dd>{{ len(selDimension.length * scale, !!floor.scale) }}</dd></div></dl>
      <template v-if="!ed.readOnly">
        <ChoiceGroup v-if="dimensionEnds.length && floor.scale" v-model="movingEnd" caption label="Moves" :options="dimensionEnds" />
        <p class="hint">{{ dimensionFixed ?? 'Type a distance to move the wall, door or window on that side. The other side stays.' }}</p>
      </template>
      <p class="hint how">Drag the number to move it, or one of the two points to measure from somewhere else. Between points that are not level, the number shows the horizontal distance when it is straight above or below them, the vertical one beside them, and the diagonal one in between; Shift keeps the direction.</p>
      <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
    </section>

    <section v-else-if="selRoom || selArea" class="panel">
      <h3>{{ selRoom ? 'Room label' : selArea?.shaft ? 'Shaft' : 'Area' }}</h3>
      <TextField v-if="selRoom" :key="selRoom.id" label="Name" :value="selRoom.name" maxlength="60" @change="(e: Event) => { const v = textOf(e); if (v) ed.mutate((d) => { const x = d.rooms.find((y) => y.id === selRoom!.id); if (x) x.name = v; }); }" />
      <TextField v-else-if="selArea && !selArea.labels.length" :key="selArea.key" label="Name" :placeholder="selArea.name" raised maxlength="60" @change="nameArea(selArea, $event)" />
      <template v-if="selArea">
        <ChoiceGroup caption label="Used as" :options="AREA_KINDS" :model-value="selArea.shaft" :disabled="ed.readOnly" @update:model-value="ed.setShaft(selArea, $event)" />
        <p v-if="selArea.shaft" class="hint">{{ SHAFT_HINT }}</p>
        <template v-else-if="ed.selectedGround">
          <FacePaint :key="ed.selectedGround.key" :ground="ed.selectedGround" />
          <p v-if="ed.selectedGround.areas.length > 1" class="hint">The finish goes on over {{ ed.selectedGround.areas.map((a) => a.name).join(', ') }}. To divide it, cut the floor in 3D.</p>
          <dl v-if="ed.selectedGround.divided" class="values"><div><dt>Surface of this piece</dt><dd>{{ sizeText(groundSize, floor) }}</dd></div></dl>
        </template>
        <h3>Size</h3>
        <dl class="values">
          <div v-if="selArea.labels.length"><dt>Area</dt><dd>{{ selArea.name }}</dd></div>
          <div><dt>Surface</dt><dd>{{ sizeText(selArea.size, floor) }}</dd></div>
          <div><dt>Perimeter</dt><dd>{{ len(perimeter, !!floor.scale) }}</dd></div>
          <div v-if="!selArea.shaft" title="Along walls and columns, without doors and windows that reach the floor"><dt>Plinth</dt><dd>{{ len(plinth, !!floor.scale) }}</dd></div>
          <div v-for="r in areaContents" :key="r.label"><dt>{{ r.label }}</dt><dd>{{ r.n }}</dd></div>
        </dl>
        <p v-if="!areaContents.length" class="hint">No sockets, lights or other wiring in it yet.</p>
      </template>
      <AppAlert v-else-if="design.walls.length" tone="warning">Not in a closed area: the walls around it have a gap, or it is outside them.</AppAlert>
      <div v-if="selRoom" class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete label</button></div>
    </section>

    <section v-else-if="selOpening" class="panel">
      <h3>{{ OPENING_LABEL[selOpening.type] }}</h3>
      <ChoiceGroup label="Type" :options="OPENING_TYPES" :model-value="selOpening.type" @update:model-value="ed.setOpeningType(selOpening.id, $event)" />
      <WindowPanel v-if="selOpening.type === 'window'" :key="selOpening.id" :window="selOpening" />
      <DoorPanel v-else-if="selOpening.type === 'door'" :key="selOpening.id" :door="selOpening" />
      <div v-else class="two">
        <LengthInput label="Width" :value="selOpening.width * scale" :min="0.2" :step="0.05" @change="setOpeningWidth" />
        <LengthInput label="Height" :value="openingHeight(selOpening)" :min="0.1" :step="0.05" @change="(m) => editOpening({ height: m && m > 0 ? m : null })" />
      </div>

      <LengthInput v-if="selOpening.type === 'window'" label="Sill height" title="Of this window only" :value="openingSill(selOpening)" :min="0" :step="0.05" @change="(m) => editOpening({ sill: m !== null && m >= 0 ? m : null })" />
      <AppAlert v-if="openingSill(selOpening) + openingHeight(selOpening) > floor.ceiling_height" tone="danger">Higher than the ceiling ({{ len(floor.ceiling_height) }}).</AppAlert>
      <AppAlert v-else-if="openingMeets.beam && openingSill(selOpening) + openingHeight(selOpening) > floor.ceiling_height - openingMeets.beam + 1e-6" tone="danger">Higher than the underside of the beam above it ({{ len(floor.ceiling_height - openingMeets.beam) }}).</AppAlert>
      <AppAlert v-else-if="openingSill(selOpening) + openingHeight(selOpening) > openingTop + 1e-6" tone="danger">Higher than the lowered ceiling beside it ({{ len(openingTop) }}).</AppAlert>
      <AppAlert v-if="openingMeets.column" tone="danger">There is a column in it.</AppAlert>
      <label v-if="selOpening.type === 'roller'" class="check" title="Has a motor, which gets its own cable from the main box.">
        <input type="checkbox" :checked="!selOpening.manual" @change="(e) => editOpening({ manual: !(e.target as HTMLInputElement).checked || undefined })" /><span>Automatic<small>Needs power.</small></span>
      </label>
      <dl class="values">

        <div><dt>To wall ends</dt><dd>{{ openingGaps }}</dd></div>
      </dl>
      <div v-if="selOpening.type !== 'door'" class="buttons">
        <button type="button" class="btn small" @click="editOpening({ flipSide: !selOpening.flipSide })">{{ selOpening.type === 'window' ? 'Swap inside and outside' : 'Flip side' }}</button>
        <button v-if="selOpening.type === 'roller' && !selOpening.manual" type="button" class="btn small" @click="editOpening({ flipHinge: !selOpening.flipHinge })">Motor at other end</button>
      </div>
      <p v-if="!ed.space" class="hint how">Drag it along the wall or onto another wall; drag an edge to resize.</p>
      <p v-else-if="!ed.readOnly" class="hint how">Drag it along the wall or onto another wall{{ selOpening.type === 'window' ? ', or up and down' : '' }}; drag a dot to resize.</p>
      <div v-if="ed.space && !ed.readOnly" class="buttons">
        <button v-if="canOpen" type="button" class="btn small" title="Only shown here: this is not part of the project" @click="ed.toggleDoor(selOpening.id)">{{ ed.isDoorOpen(selOpening.id) ? 'Close door' : 'Open door' }}</button>
        <button type="button" class="btn small" @click="ed.showOpeningOnPlan()">Show on plan</button>
      </div>
      <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
    </section>

    <section v-if="hasToolOptions" class="panel">
      <h3>{{ ed.tool === 'column' ? 'Column' : ed.tool === 'beam' ? 'Beam' : ed.tool === 'stair' ? 'Stairs' : isCategory(ed.tool) ? CATEGORIES[ed.tool].label : KIND_LABEL[ed.tool as ElKind] }} tool</h3>
      <template v-if="ed.tool === 'column'">
        <ChoiceGroup v-model="ed.toolOpts.column.shape" label="Shape" :options="COLUMN_SHAPES" />
        <div class="two">
          <LengthInput :label="ed.toolOpts.column.shape === 'round' ? 'Diameter' : 'Width'" :value="ed.toolOpts.column.width" :min="0.05" :max="5" :step="0.05" @change="(m) => { if (inRange(m, 0.05, 5)) ed.toolOpts.column.width = m; }" />
          <LengthInput v-if="ed.toolOpts.column.shape === 'rect'" label="Depth" :value="ed.toolOpts.column.depth" :min="0.05" :max="5" :step="0.05" @change="(m) => { if (inRange(m, 0.05, 5)) ed.toolOpts.column.depth = m; }" />
        </div>
      </template>
      <StairPanel v-else-if="ed.tool === 'stair'" :stair="ed.toolOpts.stair" @change="(patch) => Object.assign(ed.toolOpts.stair, patch)" />
      <template v-else-if="isCategory(ed.tool)">
        <template v-if="toolTypes.length">
          <h3>In this project</h3>
          <SelectField label="Type" :options="toolTypes" :model-value="toolChoice!.type?.id ?? ''" empty="A new one" @update:model-value="chooseType" />
        </template>
        <h3>New, by model</h3>
        <FurnitureGallery :category="ed.tool" :chosen="toolChoice!.type ? null : toolChoice!.look.model.id" @choose="(model) => isCategory(ed.tool) && ed.chooseFurniture(ed.tool, model)" />
        <label v-if="!toolChoice!.look.model.mounted" class="check"><input type="checkbox" :checked="!ed.toolOpts.free" @change="ed.toolOpts.free = !($event.target as HTMLInputElement).checked" /><span>Snap to walls</span></label>
        <p class="hint">Sizes, colors and the rest can be set once it is placed.</p>
      </template>
      <div v-else-if="ed.tool === 'beam'" class="two">
        <LengthInput label="Width" :value="ed.toolOpts.beam.width" :min="0.05" :max="3" :step="0.05" @change="(m) => { if (inRange(m, 0.05, 3)) ed.toolOpts.beam.width = m; }" />
        <LengthInput label="Depth" title="Down from the slab" :value="ed.toolOpts.beam.depth" :min="0.05" :max="deepest" :step="0.05" @change="(m) => { if (inRange(m, 0.05, deepest)) ed.toolOpts.beam.depth = m; }" />
      </div>
      <ChoiceGroup v-else-if="ed.tool === 'local_box'" v-model="ed.toolOpts.boxType" label="Box type" :options="[{ value: 'sockets' as BoxType, label: 'For sockets' }, { value: 'lighting' as BoxType, label: 'For lighting' }]" />
      <template v-else>
        <template v-if="ed.tool === 'socket' || ed.tool === 'light'">
          <ChoiceGroup v-model="ed.toolOpts.wireOut[ed.tool]" caption label="Type" :options="typesOf(ed.tool)" />
          <p v-if="ed.toolOpts.wireOut[ed.tool]" class="hint">{{ WIRE_OUT_HINT[ed.tool] }}</p>
        </template>
        <label class="check"><input v-model="ed.toolOpts.direct" type="checkbox" /><span>Feed directly from the main box</span></label>
        <CountField v-if="ed.tool === 'socket' && !ed.toolOpts.wireOut.socket" label="Sockets in group" :model-value="ed.toolOpts.count" :min="1" :max="MAX_SOCKETS" @update:model-value="(n) => { if (isSocketCount(n)) ed.toolOpts.count = n; }" />
        <LengthInput v-if="ed.tool === 'socket'" label="Height" :value="ed.toolOpts.height" :fallback="w.socketHeight" @change="(m) => (ed.toolOpts.height = m !== null && m >= 0 ? m : null)" />
      </template>
    </section>
    <section v-if="!itemKey" class="panel">
      <h3>Nothing selected</h3>
      <p class="muted">{{ ed.mode === 'plan' ? 'Click a wall, separator, column, beam, stair, dimension, door, window, area or room name on the plan to see and change it here.' : ed.mode === 'ceiling' ? 'Click a part of the ceiling to lower it, or a separator, beam or access door to change it.' : ed.mode === 'furniture' ? 'Choose what to place on the left, or click furniture on the plan to see and change it here.' : 'Click a socket, light, switch, box or cable on the plan to see and change it here.' }}</p>
    </section>
    </fieldset>
    <!-- Ways to other places stay when nothing can be changed. -->
    <div v-if="ed.readOnly && ed.space && selOpening" class="panel buttons">
      <button v-if="canOpen" type="button" class="btn small" @click="ed.toggleDoor(selOpening.id)">{{ ed.isDoorOpen(selOpening.id) ? 'Close door' : 'Open door' }}</button>
      <button type="button" class="btn small" @click="ed.showOpeningOnPlan()">Show on plan</button>
    </div>
    <div v-else-if="ed.readOnly && ed.space && ed.selectedFurniture" class="panel buttons"><button type="button" class="btn small" @click="ed.showOpeningOnPlan()">Show on plan</button></div>
    <div v-else-if="ed.readOnly && el?.kind === 'main_box'" class="panel"><button type="button" class="btn small block" @click="ed.openPanel('main_box', el.id)">Show breakers</button></div>
    <div v-else-if="ed.readOnly && selWire?.through?.leg" class="panel"><button type="button" class="btn small block" @click="ed.setFloor(selWire.through.leg.floor)">Open {{ through?.start.name }}</button></div>
    </template>

    <!-- plan stage -->
    <fieldset v-else-if="tab === 'floor'" class="edits" :disabled="ed.readOnly">
      <section class="panel">
        <h3>Floor</h3>
        <TextField label="Name" :value="floor.name" maxlength="60" @change="(e: Event) => { const v = textOf(e); if (v) ed.patchFloor({ name: v }); }" />
        <div class="two">
          <LengthInput label="Height to the slab" title="From the finished floor to the slab above. Beams and lowered ceilings are measured down from there." :value="floor.ceiling_height" :min="1.5" :max="20" :step="0.05" @change="(m) => { if (m !== null && m >= 1.5 && m <= 20) ed.patchFloor({ ceiling_height: m }); }" />
          <LengthInput label="Slab thickness" :value="ed.project?.settings.slabThickness ?? DEFAULT_SLAB" :min="0" :max="2" :step="0.05" @change="setSlab" />
        </div>
        <dl class="values"><div><dt>Floor level</dt><dd>{{ elevation < 0 ? '−' : '+' }}{{ len(Math.abs(elevation)) }}</dd></div></dl>
        <div class="buttons">
          <button type="button" class="btn small danger" :class="{ quiet: !clearArmed }" :disabled="!hasDrawing" title="Removes walls, columns, beams, stairs, furniture, openings, separators, dimensions, room labels and wiring. The plan image and scale stay." @click="clearClick('all')">{{ clearArmed ? 'Click again to clear' : 'Clear floor' }}</button>
          <button type="button" class="btn small quiet danger" :disabled="(ed.project?.floors.length ?? 0) < 2" :title="(ed.project?.floors.length ?? 0) < 2 ? 'The last floor of a project cannot be deleted.' : 'Removes the whole floor from the project.'" @click="deletingFloor = true">Delete floor…</button>
        </div>
        <DeleteFloorDialog v-if="deletingFloor" :floor="floor" @close="deletingFloor = false" />
      </section>

      <section v-if="!ed.readOnly" class="panel">
        <h3>Floor plan</h3>
        <label class="upload" :class="{ over: planOver }" @dragover.prevent="planOver = true" @dragleave="planOver = false" @drop.prevent="uploadPlan($event.dataTransfer?.files[0])">
          <AppIcon name="upload" />
          <strong>{{ uploading ? 'Uploading…' : floor.plan_file ? 'Replace plan' : 'Upload plan' }}</strong>
          <span class="hint">PNG, JPEG, WebP or PDF (first page)</span>
          <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" :disabled="uploading" @change="onPlanFile" />
        </label>
        <button type="button" class="btn block" :disabled="!floor.plan_file || detecting" :aria-busy="detecting" @click="detect"><AppIcon v-if="!detecting" name="spark" :size="18" />{{ detecting ? 'Detecting walls…' : 'Detect walls with AI' }}</button>
        <p v-if="detecting" class="hint">This can take a minute or two.</p>
        <AppAlert v-else-if="detectNote">{{ detectNote }}</AppAlert>
        <p v-else class="hint">{{ design.walls.length ? 'Detection replaces the current walls (undo restores them).' : 'Or draw walls yourself with the Wall tool.' }}</p>
      </section>

      <section class="panel">
        <h3>Scale</h3>
        <dl class="values"><div><dt>Current</dt><dd :class="{ danger: !floor.scale }">{{ scaleText }}</dd></div></dl>
        <p v-if="!floor.scale" class="hint">Until calibrated, lengths assume the plan is about 15 m across.</p>
        <button type="button" class="btn small block" :class="{ success: ed.tool === 'calibrate' }" @click="ed.setTool('calibrate')">Calibrate: pick two points</button>
      </section>

      <section v-if="design.walls.length || design.rooms.length" class="panel">
        <h3>Areas</h3>
        <table v-if="ed.areas.length" class="table">
          <tbody>
            <tr v-for="a in ed.areas" :key="a.key" class="opens" title="Show on the plan" @click="ed.setTool('select'), (ed.selection = { type: 'area', id: a.key })"><td><a href="#" @click.prevent>{{ a.name }}</a><template v-if="a.shaft && a.labels.length"> <span class="badge">Shaft</span></template></td><td class="num">{{ sizeText(a.size, floor) }}</td></tr>
            <tr v-if="rooms.length" class="total"><td>{{ shafts.length ? 'Total without shafts' : 'Total' }}</td><td class="num">{{ sizeText(totalOf(rooms), floor) }}</td></tr>
            <tr v-if="shafts.length" class="total"><td>Total of shafts</td><td class="num">{{ sizeText(totalOf(shafts), floor) }}</td></tr>
          </tbody>
        </table>
        <p v-else class="hint">None yet. An area needs walls or separators all around it, without gaps; doors and windows are fine.</p>
        <AppAlert v-if="design.walls.length && report.outside.labels.length" tone="warning">Not in a closed area: {{ report.outside.labels.map((r) => r.name).join(', ') }}. The walls around {{ report.outside.labels.length === 1 ? 'it have a gap, or it is outside them' : 'them have a gap, or they are outside' }}.</AppAlert>
        <div class="buttons">
          <button type="button" class="btn small" :class="{ success: ed.tool === 'room' }" @click="ed.setTool('room')">Add room label</button>
          <button type="button" class="btn small" :class="{ success: ed.tool === 'separator' }" title="Divides an open space into areas, without a wall" @click="ed.setTool('separator')">Draw a separator</button>
        </div>
      </section>

      <section v-if="others.length" class="panel">
        <h3>Line up floors</h3>
        <dl class="values"><div v-for="f in others" :key="f.id"><dt>{{ f.name }}</dt><dd :class="{ warning: !linedUp(ground, f) }">{{ linedUp(ground, f) ? 'Lined up' : 'Not lined up' }}</dd></div></dl>
        <p class="hint how">Risers must be in the same place on every floor. A floor started as a copy is lined up already. For the others, mark the same point, such as an outer corner of the house, here and on {{ floor.id === ground.id ? 'that floor' : ground.name }}.</p>
        <button type="button" class="btn small block" :class="{ success: ed.tool === 'anchor' }" @click="ed.setTool('anchor')">{{ design.anchor ? 'Move matching point' : 'Mark matching point' }}</button>
      </section>
    </fieldset>

    <!-- ceiling stage -->
    <fieldset v-else-if="tab === 'ceilings'" class="edits" :disabled="ed.readOnly">
      <section class="panel">
        <h3>Ceilings</h3>
        <table v-if="ceilingParts.length" class="table">
          <thead><tr><th>Part</th><th class="num">Lowered · height</th></tr></thead>
          <tbody>
            <tr v-for="c in ceilingParts" :key="c.key" class="opens" title="Show on the plan" @click="ed.setTool('select'), (ed.selection = { type: 'ceiling', id: c.key })"><td><a href="#" @click.prevent>{{ c.name }}</a></td><td class="num">{{ levelText(c) }}</td></tr>
          </tbody>
        </table>
        <p v-else class="hint">None yet. A ceiling needs walls all around it, without gaps; doors and windows are fine.</p>
        <p class="hint">The slab is {{ len(floor.ceiling_height) }} above the floor. Click a part to lower its ceiling.</p>
        <div class="buttons"><button type="button" class="btn small" :class="{ success: ed.tool === 'ceilingSeparator' }" title="Divides the ceiling of a room, to give its parts different heights" @click="ed.setTool('ceilingSeparator')">Draw a separator</button></div>
      </section>
    </fieldset>

    <!-- wiring stage -->
    <MaterialsPanel v-else-if="tab === 'materials'" />
    <template v-else-if="tab === 'summary'">
      <section class="panel">
        <h3>{{ wholeHouse ? wholeName : floor.name }}</h3>
        <ChoiceGroup v-if="floors.length > 1" label="Show" :options="[{ value: 'floor' as const, label: 'This floor' }, { value: 'house' as const, label: wholeName }]" :model-value="wholeHouse ? 'house' : 'floor'" @update:model-value="scope = $event" />
        <template v-if="wholeHouse">
          <AppAlert v-if="unsupplied.length" tone="warning">Without supply: {{ unsupplied.map((f) => `${f.sum.unconnected} on ${f.floor.name}`).join(', ') }}. Their cables are missing from the totals.</AppAlert>
          <AppAlert v-if="unscaled.length" tone="warning">No scale set on {{ unscaled.map((f) => f.floor.name).join(', ') }}, so the lengths are rough.</AppAlert>
        </template>
        <AppAlert v-else-if="sum.unconnected" tone="warning">{{ sum.unconnected }} element{{ sum.unconnected === 1 ? ' has' : 's have' }} no supply (red ring).</AppAlert>
        <AppAlert v-if="riserTo && !wholeHouse" tone="warning">The main box is on {{ riserTo.name }}. Place a riser to connect this floor to it.</AppAlert>
        <AppAlert v-if="sum.unlinked" tone="warning">{{ sum.unlinked }} switch{{ sum.unlinked === 1 ? ' controls' : 'es control' }} nothing.</AppAlert>
        <AppAlert v-if="sum.clashing" tone="warning">{{ sum.clashing }} switches share only some of their lights or fans. That cannot be wired: link them to exactly the same ones, or to different ones.</AppAlert>
        <table class="table">
          <tbody>
            <template v-for="[key, label] in COUNT_ROWS" :key="key">
              <tr v-if="hasRow(key)"><td>{{ label }}</td><td class="num">{{ sum.counts[key] ?? 0 }}</td></tr>
            </template>
          </tbody>
        </table>
      </section>
      <section class="panel">
        <h3>Cables</h3>
        <table v-if="wholeHouse" class="table">
          <thead><tr><th>Per floor</th><th class="num">m</th></tr></thead>
          <tbody>
            <tr v-for="f in [...perFloor].reverse()" :key="f.floor.id" class="opens" :title="`Open ${f.floor.name}`" @click="ed.setFloor(f.floor.id)"><td><a href="#" @click.prevent>{{ f.floor.name }}</a></td><td class="num">{{ f.floor.scale || !f.sum.total ? '' : '≈ ' }}{{ f.sum.total.toFixed(1) }}</td></tr>
          </tbody>
        </table>
        <table class="table">
          <thead><tr><th>By use</th><th class="num">m</th></tr></thead>
          <tbody>
            <tr v-for="k in CABLE_TYPES.filter((k) => k !== 'generator' || sum.lengths[k])" :key="k"><td><i class="swatch" :style="{ '--c': cableColor(k, w) }"></i>{{ CABLE_LABEL[k] }}</td><td class="num">{{ sum.lengths[k].toFixed(1) }}</td></tr>
            <tr class="total"><td>Total</td><td class="num">{{ sum.total.toFixed(1) }}</td></tr>
            <tr title="Ceiling route that needs clips. Where cables of one box run together, it counts once."><td>Clipped route</td><td class="num">{{ sum.clipped.toFixed(1) }}</td></tr>
          </tbody>
        </table>
        <table v-if="sum.sizes.length" class="table">
          <thead><tr><th>By size, mm²</th><th class="num">m</th></tr></thead>
          <tbody>
            <tr v-for="s in sum.sizes" :key="cutLabel(s.cut, s.cores)"><td>{{ cutLabel(s.cut, s.cores) }}</td><td class="num">{{ s.length.toFixed(1) }}</td></tr>
          </tbody>
        </table>
        <p class="hint">Plan route + vertical drops + {{ w.slackPercent }}% slack{{ wholeHouse ? ', with the way between floors' : '' }}{{ wholeHouse || floor.scale ? '' : '. Scale is not calibrated, so lengths are rough' }}.</p>
        <div v-if="!wholeHouse && !ed.readOnly" class="buttons">
          <button type="button" class="btn small danger" :class="{ quiet: !clearArmed }" :disabled="!hasWiring" title="Removes all wiring elements and cables on this floor. Walls stay." @click="clearClick('wiring')">{{ clearArmed ? 'Click again to clear' : 'Clear wiring' }}</button>
        </div>
      </section>
    </template>

    <fieldset v-else-if="tab === 'setup'" class="edits" :disabled="ed.readOnly">
      <section class="panel">
        <h3>Connections</h3>
        <ChoiceGroup caption label="Sockets" :options="[{ value: 'local_box' as const, label: 'Via local box' }, { value: 'chain' as const, label: 'Socket to socket' }]" :model-value="w.socketMode" @update:model-value="set({ socketMode: $event })" />
        <ChoiceGroup caption label="Lights" :options="[{ value: 'local_box' as const, label: 'Via local box' }, { value: 'chain' as const, label: 'Light to light' }]" :model-value="w.lightMode" @update:model-value="set({ lightMode: $event })" />
        <ChoiceGroup caption label="Switches" :options="[{ value: 'via_box' as const, label: 'To lighting box' }, { value: 'direct' as const, label: 'Direct to light' }]" :model-value="w.switchMode" @update:model-value="set({ switchMode: $event })" />
        <p class="hint how">Applies to elements you place from now on; existing links stay as they are.</p>
      </section>
      <section class="panel">
        <h3>Default heights</h3>
        <div class="two"><LengthInput v-for="[key, label] in HEIGHTS" :key="key" :label="label" :value="w[key]" :min="0" :step="0.05" @change="(m) => setDefaultHeight(key, m)" /></div>
      </section>
      <section class="panel">
        <h3>Access doors</h3>
        <LengthInput label="Join doors closer than" title="Measured between the edges of the doors" :value="w.hatchJoin" :min="0" :max="HATCH_SIZE.most" :step="0.05" @change="(m) => m !== null && set({ hatchJoin: Math.min(HATCH_SIZE.most, Math.max(0, m)) })" />
        <p class="hint how">Below a lowered ceiling, each junction box has a door. Doors that are close together become one for all their boxes. 0 keeps them apart.</p>
      </section>
    </fieldset>

    <fieldset v-else-if="tab === 'cables'" class="edits" :disabled="ed.readOnly">
      <section class="panel">
        <h3>Route</h3>
        <ChoiceGroup caption label="Cables run along" :options="[{ value: 'ceiling' as const, label: 'Ceiling' }, { value: 'floor' as const, label: 'Floor' }]" :model-value="w.routing" @update:model-value="set({ routing: $event })" />
        <ChoiceGroup caption label="Route style" :options="[{ value: 'orthogonal' as const, label: 'Right angles' }, { value: 'straight' as const, label: 'Straight' }]" :model-value="w.wireStyle" @update:model-value="set({ wireStyle: $event })" />
        <div class="two">
          <template v-if="w.wireStyle === 'orthogonal'">
            <LengthInput label="Distance to walls" title="How far from the walls cables run. They only come closer to reach a socket, switch or box, or to pass through a wall." :value="w.wallDistance" :min="0" :max="1" :step="0.05" @change="(m) => { if (m !== null) set({ wallDistance: Math.min(1, Math.max(0, m)) }); }" />
            <TextField label="Extra to group" title="How much longer a cable may get to run together with the others of its box. 0 keeps every cable as short as possible." type="number" unit="%" min="0" max="100" step="5" :value="w.groupExtraPercent" @change="(e: Event) => set({ groupExtraPercent: Math.min(100, Math.max(0, num(e))) })" />
            <TextField label="Straighten below" title="Where a cable steps aside so little that it stays within this angle of a straight line, it runs slightly slanted instead of turning two corners. 0 keeps every cable at right angles." type="number" unit="°" min="0" max="15" step="1" :value="w.straightenBelow" @change="(e: Event) => set({ straightenBelow: Math.min(15, Math.max(0, num(e))) })" />
          </template>
          <TextField label="Slack" type="number" unit="%" min="0" max="100" step="1" :value="w.slackPercent" @change="(e: Event) => set({ slackPercent: num(e) })" />
        </div>
      </section>
      <section class="panel">
        <h3>Default sizes, mm²</h3>
        <div v-for="k in CABLE_TYPES" :key="k" class="cable-size">
          <i :style="{ background: cableColor(k, w), height: cableWidth(w.cuts[k]) + 'px' }"></i>
          <SelectField :label="CABLE_LABEL[k]" :options="CUTS.map((c) => ({ value: c, label: cutLabel(c) }))" :model-value="w.cuts[k]" @update:model-value="set({ cuts: { ...w.cuts, [k]: $event } })" />
        </div>
        <div v-for="[k, label] in CORES" :key="k" class="cable-size">
          <i :style="{ background: cableColor('switch', w), height: cableWidth(w.cuts.switch) + 'px' }"></i>
          <SelectField :label="label" title="With 3 wires there is none left for the earth." :options="(k === 'two_way' ? [3, 4, 5] : [4, 5]).map((n) => ({ value: n, label: cutLabel(w.cuts.switch, n) }))" :model-value="w.switchCores[k]" @update:model-value="set({ switchCores: { ...w.switchCores, [k]: $event } })" />
        </div>
      </section>
      <section class="panel">
        <h3>Colours</h3>
        <div>
          <div class="part-name">On the plan</div>
          <div class="colours">
            <label v-for="[k, label] in COLORS" :key="k" class="colour"><input type="color" :value="w.colors[k]" @change="(e) => set({ colors: { ...w.colors, [k]: (e.target as HTMLInputElement).value } })" />{{ label }}</label>
          </div>
        </div>
        <div>
          <div class="part-name">Wires inside a cable</div>
          <div class="colours">
            <label v-for="k in (['phase', 'neutral', 'earth'] as const)" :key="k" class="colour"><input type="color" :value="w.conductors[k]" @change="(e) => set({ conductors: { ...w.conductors, [k]: (e.target as HTMLInputElement).value } })" />{{ k[0].toUpperCase() + k.slice(1) }}</label>
          </div>
        </div>
      </section>
    </fieldset>

    <template v-else>
      <section class="panel">
        <h3>Show on the plan</h3>
        <label v-for="[key, label] in LAYERS" :key="key" class="check"><input v-model="ed.view[key] as boolean" type="checkbox" /><span>{{ label }}</span></label>
      </section>
      <section class="panel">
        <h3>Plan image</h3>
        <label class="check"><input v-model="ed.view.plan" type="checkbox" /><span>Show the image</span></label>
        <SliderField label="Opacity" unit="%" :min="5" :max="100" :step="5" :disabled="!ed.view.plan" :model-value="Math.round(ed.view.planOpacity * 100)" @update:model-value="ed.view.planOpacity = $event / 100" />
      </section>
      <section v-if="ed.below" class="panel">
        <h3>Floor below</h3>
        <label class="check"><input v-model="ed.view.below" type="checkbox" /><span>Show {{ ed.below.name }} <kbd>G</kbd></span></label>
        <template v-if="ed.view.below">
          <SliderField label="Opacity" unit="%" :min="5" :max="100" :step="5" :model-value="Math.round(ed.view.belowOpacity * 100)" @update:model-value="ed.view.belowOpacity = $event / 100" />
          <p v-if="!ed.below.design.walls.length" class="hint">{{ ed.below.name }} has no walls yet.</p>
          <AppAlert v-else-if="!linedUp(ed.below, ed.floor!)" tone="warning">Not lined up with {{ ed.below.name }}, so its position is a guess. Mark the same point on both floors with Line up in 1 · Plan.</AppAlert>
        </template>
      </section>
      <section class="panel">
        <h3>Symbols</h3>
        <SliderField label="Size" unit="%" :min="40" :max="300" :step="10" :model-value="Math.round(ed.view.symbolScale * 100)" @update:model-value="ed.view.symbolScale = $event / 100" />
      </section>
    </template>
    </div>
  </div>
</template>
