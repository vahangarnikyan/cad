<script lang="ts">
type Tab = 'item' | 'floor' | 'summary' | 'setup' | 'cables' | 'view';
/** The tab of each stage to go back to from Item; kept until the page is reloaded. */
const lastTab = reactive<{ plan: Tab; wiring: Tab }>({ plan: 'floor', wiring: 'summary' });
</script>
<script setup lang="ts">
import { areaOfElement, areaReport, separatorSides, sizeText, type Area } from '../lib/areas';
import { layoutDimension } from '../lib/dimensions';
import { lengthText } from '../lib/units';
import { DEFAULT_SLAB, floorElevation } from '../lib/floors';
import { groundFloor, linedUp, risersOf, sourceThrough, supplyFloor } from '../lib/risers';
import { ROLE_LABEL, cableCores, groupOf, switchRole } from '../lib/switches';
import DeleteFloorDialog from './DeleteFloorDialog.vue';
import LengthInput from './LengthInput.vue';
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
  cutLabel,
  effectiveScale,
  elementHeight,
  elementName,
  needsSupply,
  summarize,
  supplyWire,
  wireLength,
} from '../lib/wiring';
import { dist } from '../lib/geometry';
import { doorFrame, openingHeight, openingSill, placeOpenings } from '../lib/walls/openings';
import { wallSegments } from '../lib/walls/model';
import { useEditor } from '../stores/editor';
import type { BoxType, CableType, El, ElKind, Floor, Opening, Wall, WireKind, WiringSettings } from '../types';

const ed = useEditor();
const floor = computed(() => ed.floor!);
const design = computed(() => ed.design!);
const w = computed(() => ed.wiring);
const num = (e: Event) => Number((e.target as HTMLInputElement).value);
const set = (patch: Partial<WiringSettings>) => ed.updateWiring(patch);
const unit = computed(() => ed.prefs.units);
const len = (meters: number, exact = true) => lengthText(meters, unit.value, exact);
type HeightSetting = 'socketHeight' | 'switchHeight' | 'mainBoxHeight' | 'boxCeilingOffset';
const HEIGHTS: [HeightSetting, string][] = [['socketHeight', 'Socket height'], ['switchHeight', 'Switch height'], ['mainBoxHeight', 'Main box height'], ['boxCeilingOffset', 'Box below ceiling']];
function setDefaultHeight(key: HeightSetting, meters: number | null) {
  if (meters !== null && meters >= 0) set({ [key]: meters });
}

// ---- tabs
const TABS: Record<typeof ed.mode, [Tab, string][]> = {
  plan: [['item', 'Item'], ['floor', 'Floor'], ['view', 'View']],
  wiring: [['item', 'Item'], ['summary', 'Summary'], ['setup', 'Setup'], ['cables', 'Cables'], ['view', 'View']],
};
const side = ref<HTMLElement>();
const TOOLS_WITH_OPTIONS = ['socket', 'light', 'fan', 'local_box'];
const hasToolOptions = computed(() => ed.mode === 'wiring' && TOOLS_WITH_OPTIONS.includes(ed.tool));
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
const planInput = ref<HTMLInputElement>();
const uploading = ref(false);
const detecting = ref(false);
const detectNote = ref('');
async function onPlanFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!file) return;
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
  if (!ed.project || v === null || v < 0) return;
  ed.project.settings = { ...ed.project.settings, slabThickness: v };
  ed.updateWiring({});
}

// ---- clear floor (two clicks: the first arms the button for a few seconds)
const clearArmed = ref(false);
let clearTimer = 0;
const hasWiring = computed(() => design.value.elements.some((e) => e.kind !== 'riser' && e.kind !== 'roller_motor') || design.value.wires.length > 0);
const hasDrawing = computed(() => hasWiring.value || design.value.walls.length + design.value.openings.length + design.value.rooms.length + (design.value.separators?.length ?? 0) + (design.value.dimensions?.length ?? 0) > 0);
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
const controlled = computed(() => (el.value?.controls ?? []).map((id) => byId(design.value, id)).filter((x) => !!x));
const partners = computed(() => (el.value?.kind === 'switch' ? groupOf(design.value, el.value).filter((s) => s.id !== el.value!.id) : []));
const selWall = computed(() => (ed.selection?.type === 'wall' ? design.value.walls.find((x) => x.id === ed.selection!.id) : undefined));
const selSeg = computed(() => Math.min(Math.max(ed.selection?.seg ?? 0, 0), (selWall.value?.thickness.length ?? 1) - 1));
const selPoint = computed(() => (selWall.value && ed.selection?.point != null && selWall.value.points[ed.selection.point] ? ed.selection.point : null));
const segLength = (w: Wall, i: number) => dist(w.points[i], w.points[i + 1]);
function setWallThickness(meters: number | null, whole: boolean) {
  if (selWall.value && meters && meters > 0) ed.setWallThickness(selWall.value.id, whole ? 'all' : selSeg.value, meters / scale.value);
}
const selRoom = computed(() => (ed.selection?.type === 'room' ? design.value.rooms.find((x) => x.id === ed.selection!.id) : undefined));
const selArea = computed(() => ed.selectedArea);
const report = computed(() => areaReport(floor.value, ed.areas));
const areaTotal = computed(() => ed.areas.reduce((s, a) => s + a.size, 0));
/** What is in the selected area, by kind. */
const areaContents = computed(() => {
  const els = report.value.areas.find((x) => x.area.key === selArea.value?.key)?.elements ?? [];
  return COUNT_ROWS.map(([key, label]) => ({ label, n: els.filter((e) => key === (e.kind === 'local_box' ? `local_box:${e.boxType ?? 'sockets'}` : e.kind)).length })).filter((r) => r.n);
});
const selSeparator = computed(() => (ed.selection?.type === 'separator' ? design.value.separators?.find((s) => s.id === ed.selection!.id) : undefined));
const separated = computed(() => (selSeparator.value ? separatorSides(ed.areas, selSeparator.value) : null));
const separatorLength = computed(() => (selSeparator.value?.points ?? []).reduce((sum, p, i, all) => (i ? sum + dist(all[i - 1], p) : 0), 0) * scale.value);
const selDimension = computed(() => {
  const d = ed.selection?.type === 'dimension' && design.value.dimensions?.find((x) => x.id === ed.selection!.id);
  return d ? layoutDimension(d) : null;
});
const DIRECTION_LABEL = { x: 'Horizontal distance', y: 'Vertical distance', slant: 'Diagonal distance' };
const elArea = computed(() => (el.value ? areaOfElement(ed.areas, el.value, wallSegments(design.value.walls)) : undefined));
/** Names an area that has no label yet. */
function nameArea(area: Area, e: Event) {
  const name = (e.target as HTMLInputElement).value.trim();
  if (name) ed.selection = { type: 'room', id: ed.addRoom(name, area.at) };
}
const selOpening = computed(() => (ed.selection?.type === 'opening' ? design.value.openings.find((x) => x.id === ed.selection!.id) : undefined));
const openingAt = computed(() => (selOpening.value ? placeOpenings([selOpening.value], design.value.walls)[0] : undefined));
const openingGaps = computed(() => {
  const at = openingAt.value;
  return at ? [at.from, dist(at.seg.a, at.seg.b) - at.to].map((d) => len(d * scale.value)).join(' / ') : '';
});
const OPENING_LABEL: Record<Opening['type'], string> = { door: 'Door', window: 'Window', roller: 'Roller door' };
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
function setCableCut(e: Event) {
  const id = selWire.value?.id;
  const cut = Number((e.target as HTMLSelectElement).value) || null;
  ed.mutate((d) => {
    const wire = d.wires.find((x) => x.id === id);
    if (wire) wire.cut = cut;
  });
}
const wireCores = computed(() => (selWire.value ? cableCores(ed.wired!, selWire.value, w.value) : 3));
const CORES: ['two_way' | 'intermediate', string][] = [['two_way', 'Two-way switches'], ['intermediate', 'Intermediate switches']];
const setDefaultCut = (type: CableType, e: Event) => set({ cuts: { ...w.value.cuts, [type]: Number((e.target as HTMLSelectElement).value) } });
const scale = computed(() => effectiveScale(floor.value));

function editEl(fn: (e: NonNullable<typeof el.value>) => void) {
  const id = el.value?.id;
  if (id) ed.mutate((d) => { const target = byId(d, id); if (target) fn(target); });
}
function setHeight(meters: number | null) {
  editEl((x) => (x.height = meters !== null && meters >= 0 ? meters : null));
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
  ['light', 'Lights'],
  ['fan', 'Fans'],
  ['roller_motor', 'Automatic roller doors'],
  ['switch', 'Switches'],
  ['switch:two_way', 'Two-way switches'],
  ['switch:intermediate', 'Intermediate switches'],
  ['local_box:sockets', 'Socket boxes'],
  ['local_box:lighting', 'Lighting boxes'],
  ['main_box', 'Main boxes'],
  ['riser', 'Risers'],
];
const COLORS: [WireKind, string][] = [
  ['entry', 'Supply'],
  ['feeder', 'Main box'],
  ['socket', 'Sockets'],
  ['light', 'Lighting'],
  ['fan', 'Fans'],
  ['motor', 'Roller doors'],
  ['switch', 'Switch runs'],
];
const LAYERS: [keyof typeof ed.view, string][] = [
  ['walls', 'Walls'],
  ['openings', 'Doors & windows'],
  ['rooms', 'Room names'],
  ['areas', 'Areas'],
  ['dimensions', 'Dimensions'],
  ['wires', 'Wiring'],
  ['sockets', 'Sockets'],
  ['lights', 'Lights'],
  ['fans', 'Fans'],
  ['motors', 'Roller door motors'],
  ['switches', 'Switches'],
  ['boxes', 'Boxes & entry'],
  ['labels', 'Labels & heights'],
];
</script>

<template>
  <div ref="side" class="side-in">
    <div class="side-tabs" role="tablist">
      <button v-for="[id, label] in TABS[ed.mode]" :key="id" type="button" role="tab" :aria-selected="tab === id" :class="{ active: tab === id }" @click="openTab(id)">
        {{ label }}<b v-if="id === 'summary' && issues" class="badge" :title="`${issues} to look at`">{{ issues }}</b>
      </button>
    </div>
    <div :key="ed.mode + tab" class="side-body" role="tabpanel">
    <template v-if="tab === 'item'">
    <!-- selection -->
    <section v-if="el" class="panel">
      <h3>{{ elName }}</h3>
      <label class="field">
        <span>Label</span>
        <input type="text" :value="el.label ?? ''" :placeholder="elName" maxlength="40" @change="(e) => editEl((x) => (x.label = (e.target as HTMLInputElement).value.trim() || undefined))" />
      </label>
      <div v-if="ed.areas.length" class="kv"><span>Area</span><strong>{{ elArea?.name ?? 'Outside' }}</strong></div>
      <template v-if="el.kind === 'riser'">
        <p class="muted small">Cables pass through the slab here. The riser is on every floor: moving or deleting it does the same on the others.</p>
        <div class="kv"><span>Cables through it</span><strong>{{ throughCount }}</strong></div>
        <p v-if="notLinedUp.length" class="callout warn small">Not lined up with {{ ground.name }}: {{ notLinedUp.map((f) => f.name).join(', ') }}. The riser's place there is a guess. Mark a matching point in 1 · Plan.</p>
      </template>
      <label v-if="el.kind !== 'light' && el.kind !== 'riser'" class="field">
        <span>Height above floor, {{ unit }}</span>
        <LengthInput :key="el.id" :value="el.height" :fallback="elementHeight({ ...el, height: null }, w, floor)" @change="setHeight" />
      </label>
      <label v-if="el.kind === 'fan'" class="check" title="The fan keeps running for a few minutes after it is switched off. It then needs a constant phase as well: 4 wires instead of 3, unless the switch has its own cable to the fan.">
        <input type="checkbox" :checked="el.timer" @change="(e) => editEl((x) => (x.timer = (e.target as HTMLInputElement).checked || undefined))" /> Run-on timer (needs a constant live wire)
      </label>
      <div v-if="el.kind === 'local_box'" class="field">
        <span>Box type</span>
        <div class="segmented">
          <button v-for="t in (['sockets', 'lighting'] as BoxType[])" :key="t" type="button" :class="{ active: el.boxType === t }" @click="ed.setBoxType(el.id, t)">{{ t === 'sockets' ? 'Sockets' : 'Lighting' }}</button>
        </div>
      </div>
      <p v-if="el.kind === 'roller_motor'" class="muted small">The motor of a roller door. It moves with the door: change its side and end in 1 · Plan. Deleting it makes the door a manual one.</p>
      <template v-if="needsSupply(el)">
        <div class="kv"><span>Fed from</span><strong :class="{ bad: !source }">{{ source ?? 'Not connected' }}</strong></div>
        <div class="row wrap">
          <button class="btn small" @click="startConnect">Change source</button>
          <button v-if="el.kind === 'socket' || el.kind === 'light' || el.kind === 'fan' || el.kind === 'roller_motor'" class="btn small" @click="ed.directToMain(el.id)">Direct to main box</button>
        </div>
      </template>
      <template v-if="el.kind === 'switch'">
        <div class="kv"><span>Type</span><strong>{{ ROLE_LABEL[switchRole(design, el)] }}</strong></div>
        <div v-if="partners.length" class="kv"><span>Works with</span><strong>{{ partners.map((s) => elementName(design, s)).join(', ') }}</strong></div>
        <div class="kv"><span>Controls</span><strong :class="{ bad: !controlled.length }">{{ controlled.length ? '' : 'Nothing linked' }}</strong></div>
        <ul v-if="controlled.length" class="chips">
          <li v-for="l in controlled" :key="l.id">{{ elementName(design, l) }}<button title="Unlink" @click="ed.toggleSwitchLink(el.id, l.id)">×</button></li>
        </ul>
        <button class="btn small" :class="{ primary: ed.linkingSwitchId === el.id }" @click="ed.linkingSwitchId === el.id ? (ed.linkingSwitchId = null) : linkLights()">
          {{ ed.linkingSwitchId === el.id ? 'Done linking' : 'Link lights and fans' }}
        </button>
        <button class="btn small" :disabled="!controlled.length" :title="controlled.length ? 'To control the same lights and fans from one more place' : 'Link something to this switch first'" @click="ed.addTwin(el.id)">Add another switch for these</button>
        <button v-if="partners.length" class="btn small" title="Unlinks the lights and fans from this switch only" @click="ed.separateSwitch(el.id)">Separate from the others</button>
      </template>
      <button v-if="el.kind === 'main_box'" class="btn small" @click="ed.openPanel('main_box', el.id)">Show breakers</button>
      <button class="btn small danger-ghost" @click="ed.removeSelection()">Delete</button>
    </section>

    <section v-else-if="selWire" class="panel">
      <h3>Cable · {{ CABLE_LABEL[cableType(design, selWire)] }}</h3>
      <div v-if="selWire.through?.leg" class="kv"><span>Size</span><strong>{{ cutLabel(cableCut(ed.wired!, selWire, w), wireCores) }}</strong></div>
      <label v-else class="field">
        <span>Size, mm²</span>
        <select :value="selWire.cut ?? ''" @change="setCableCut">
          <option value="">Default ({{ cutLabel(w.cuts[cableType(design, selWire)], wireCores) }})</option>
          <option v-for="c in CUTS" :key="c" :value="c">{{ cutLabel(c, wireCores) }}</option>
        </select>
      </label>
      <div class="kv"><span>Run</span><strong>{{ wireEnds }}</strong></div>
      <div class="kv"><span>Length</span><strong>{{ (through?.length ?? wireLength(design, selWire, w, floor, ed.routes)).toFixed(1) }} m</strong></div>
      <p v-if="through" class="muted small">The length is for the whole cable, over both floors.</p>
      <template v-if="selWire.through?.leg">
        <p class="muted small">Change its size, route or source on the floor it comes from.</p>
        <button class="btn small" @click="ed.setFloor(selWire.through!.leg!.floor)">Open {{ through?.start.name }}</button>
      </template>
      <p v-else class="muted small">Double-click the cable to add a bend; drag bends to shape the route; double-click a bend to remove it.</p>
      <div v-if="!selWire.through?.leg" class="row wrap">
        <button class="btn small" :disabled="!selWire.waypoints.length" @click="ed.mutate((d) => { const x = d.wires.find((y) => y.id === selWire!.id); if (x) x.waypoints = []; })">Reset route</button>
        <button v-if="selWire.kind !== 'switch'" class="btn small danger-ghost" @click="ed.removeSelection()">Disconnect</button>
      </div>
    </section>

    <section v-else-if="selWall" class="panel">
      <h3>{{ selWall.thickness.length > 1 ? `Wall · segment ${selSeg + 1} of ${selWall.thickness.length}` : 'Wall' }}</h3>
      <label class="field">
        <span>Thickness, {{ unit }}</span>
        <LengthInput :value="selWall.thickness[selSeg] * scale" :min="0.01" :step="0.01" @change="(m) => setWallThickness(m, false)" />
      </label>
      <button v-if="selWall.thickness.some((t) => Math.abs(t - selWall!.thickness[selSeg]) > 1e-6)" class="btn small" @click="setWallThickness(selWall.thickness[selSeg] * scale, true)">Apply to whole wall</button>
      <div class="kv"><span>Length</span><strong>{{ len(segLength(selWall, selSeg) * scale) }}</strong></div>
      <div v-if="selWall.thickness.length > 1" class="kv"><span>Whole wall</span><strong>{{ len(selWall.thickness.reduce((s, _, i) => s + segLength(selWall!, i), 0) * scale) }}</strong></div>
      <template v-if="selPoint != null">
        <h3>Point {{ selPoint + 1 }}</h3>
        <div class="row">
          <button v-if="selPoint > 0 && selPoint < selWall.points.length - 1" class="btn small" @click="ed.splitWallAtSelection()">Split here</button>
          <button class="btn small danger-ghost" @click="ed.removeSelection()">Remove point</button>
        </div>
      </template>
      <template v-else>
        <p class="muted small">Click a point to split the wall there or remove it. Alt-drag moves a point on its own.</p>
        <div class="row">
          <button v-if="selWall.thickness.length > 1" class="btn small danger-ghost" @click="ed.removeSelection()">Delete segment</button>
          <button class="btn small danger-ghost" @click="ed.removeWall(selWall.id)">Delete {{ selWall.thickness.length > 1 ? 'whole wall' : 'wall' }}</button>
        </div>
      </template>
    </section>

    <section v-else-if="selSeparator && separated" class="panel">
      <h3>Separator</h3>
      <template v-if="separated.divides">
        <div v-for="a in separated.areas" :key="a.key" class="kv"><span>{{ a.name }}</span><strong>{{ sizeText(a.size, floor) }}</strong></div>
      </template>
      <p v-else class="callout warn small">It does not divide anything: the same area is on both sides. Drag its ends onto walls or other separators.</p>
      <div class="kv"><span>Length</span><strong>{{ len(separatorLength, !!floor.scale) }}</strong></div>
      <p class="muted small">Only divides areas. Cables, sockets and doors ignore it. Drag its points to change it.</p>
      <button class="btn small danger-ghost" @click="ed.removeSelection()">Delete</button>
    </section>

    <section v-else-if="selDimension" class="panel">
      <h3>Dimension</h3>
      <div class="kv"><span>{{ DIRECTION_LABEL[selDimension.dir] }}</span><strong>{{ len(selDimension.length * scale, !!floor.scale) }}</strong></div>
      <p class="muted small">Drag the number to move it, or one of the two points to measure from somewhere else. Between points that are not level, the number shows the horizontal distance when it is straight above or below them, the vertical one beside them, and the diagonal one in between; Shift keeps the direction.</p>
      <button class="btn small danger-ghost" @click="ed.removeSelection()">Delete</button>
    </section>

    <section v-else-if="selRoom || selArea" class="panel">
      <h3>{{ selRoom ? 'Room label' : 'Area' }}</h3>
      <label v-if="selRoom" class="field">
        <span>Name</span>
        <input type="text" :value="selRoom.name" maxlength="60" @change="(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) ed.mutate((d) => { const x = d.rooms.find((y) => y.id === selRoom!.id); if (x) x.name = v; }); }" />
      </label>
      <label v-else-if="selArea && !selArea.labels.length" class="field">
        <span>Name</span>
        <input :key="selArea.key" type="text" :placeholder="selArea.name" maxlength="60" @change="nameArea(selArea, $event)" />
      </label>
      <template v-if="selArea">
        <div v-if="selArea.labels.length" class="kv"><span>Area</span><strong>{{ selArea.name }}</strong></div>
        <div class="kv"><span>Size</span><strong>{{ sizeText(selArea.size, floor) }}</strong></div>
        <div v-for="r in areaContents" :key="r.label" class="kv"><span>{{ r.label }}</span><strong>{{ r.n }}</strong></div>
        <p v-if="!areaContents.length" class="muted small">No sockets, lights or other wiring in it yet.</p>
      </template>
      <p v-else-if="design.walls.length" class="callout warn small">Not in a closed area: the walls around it have a gap, or it is outside them.</p>
      <button v-if="selRoom" class="btn small danger-ghost" @click="ed.removeSelection()">Delete label</button>
    </section>

    <section v-else-if="selOpening" class="panel">
      <h3>{{ OPENING_LABEL[selOpening.type] }}</h3>
      <div class="segmented">
        <button v-for="(label, t) in OPENING_LABEL" :key="t" type="button" :class="{ active: selOpening.type === t }" @click="ed.setOpeningType(selOpening.id, t)">{{ label }}</button>
      </div>
      <div class="grid2">
        <label class="field">
          <span>Width, {{ unit }}</span>
          <LengthInput :value="selOpening.width * scale" :min="0.2" :step="0.05" @change="setOpeningWidth" />
        </label>
        <label class="field">
          <span>Height, {{ unit }}</span>
          <LengthInput :value="openingHeight(selOpening)" :min="0.1" :step="0.05" @change="(m) => editOpening({ height: m && m > 0 ? m : null })" />
        </label>
        <label v-if="selOpening.type === 'door'" class="field">
          <span>Frame each side, {{ unit }}</span>
          <LengthInput :value="doorFrame(selOpening, scale) * scale" :min="0" :step="0.01" @change="(m) => editOpening({ frame: m !== null && m >= 0 ? m : null })" />
        </label>
        <label v-if="selOpening.type === 'window'" class="field">
          <span>Sill height, {{ unit }}</span>
          <LengthInput :value="openingSill(selOpening)" :min="0" :step="0.05" @change="(m) => editOpening({ sill: m !== null && m >= 0 ? m : null })" />
        </label>
      </div>
      <p v-if="openingSill(selOpening) + openingHeight(selOpening) > floor.ceiling_height" class="bad small">Higher than the ceiling ({{ len(floor.ceiling_height) }}).</p>
      <div v-if="selOpening.type === 'door'" class="kv"><span>{{ selOpening.width * scale > 1.4 ? 'Both leaves' : 'Leaf' }}</span><strong>{{ len((selOpening.width - 2 * doorFrame(selOpening, scale)) * scale) }}</strong></div>
      <div class="kv"><span>To wall ends</span><strong>{{ openingGaps }}</strong></div>
      <div v-if="selOpening.type === 'door'" class="row">
        <button class="btn small" @click="editOpening({ flipSide: !selOpening.flipSide })">Flip side</button>
        <button v-if="selOpening.width * scale <= 1.4" class="btn small" @click="editOpening({ flipHinge: !selOpening.flipHinge })">Flip hinge</button>
      </div>
      <template v-if="selOpening.type === 'roller'">
        <label class="check" title="Has a motor, which gets its own cable from the main box.">
          <input type="checkbox" :checked="!selOpening.manual" @change="(e) => editOpening({ manual: !(e.target as HTMLInputElement).checked || undefined })" /> Automatic (needs power)
        </label>
        <div class="row wrap">
          <button class="btn small" @click="editOpening({ flipSide: !selOpening.flipSide })">Flip side</button>
          <button v-if="!selOpening.manual" class="btn small" @click="editOpening({ flipHinge: !selOpening.flipHinge })">Motor at other end</button>
        </div>
      </template>
      <p class="muted small">Drag it along the wall or onto another wall; drag an edge to resize.</p>
      <button class="btn small danger-ghost" @click="ed.removeSelection()">Delete</button>
    </section>

    <section v-if="hasToolOptions" class="panel">
      <h3>{{ KIND_LABEL[ed.tool as ElKind] }} tool</h3>
      <div v-if="ed.tool === 'local_box'" class="segmented">
        <button v-for="t in (['sockets', 'lighting'] as BoxType[])" :key="t" type="button" :class="{ active: ed.toolOpts.boxType === t }" @click="ed.toolOpts.boxType = t">{{ t === 'sockets' ? 'For sockets' : 'For lighting' }}</button>
      </div>
      <template v-else>
        <label class="check"><input v-model="ed.toolOpts.direct" type="checkbox" /> Feed directly from the main box</label>
        <label v-if="ed.tool === 'socket'" class="field">
          <span>Height, {{ unit }}</span>
          <LengthInput :value="ed.toolOpts.height" :fallback="w.socketHeight" @change="(m) => (ed.toolOpts.height = m !== null && m >= 0 ? m : null)" />
        </label>
      </template>
    </section>
    <p v-if="!itemKey" class="panel muted">{{ ed.mode === 'plan' ? 'Click a wall, separator, dimension, door, window, area or room name on the plan to see and change it here.' : 'Click a socket, light, switch, box or cable on the plan to see and change it here.' }}</p>
    </template>

    <!-- plan stage -->
    <template v-else-if="tab === 'floor'">
      <section class="panel">
        <h3>Floor</h3>
        <label class="field">
          <span>Name</span>
          <input type="text" :value="floor.name" maxlength="60" @change="(e) => { const v = (e.target as HTMLInputElement).value.trim(); if (v) ed.patchFloor({ name: v }); }" />
        </label>
        <div class="grid2">
          <label class="field">
            <span>Ceiling height, {{ unit }}</span>
            <LengthInput :value="floor.ceiling_height" :min="1.5" :max="20" :step="0.05" @change="(m) => { if (m !== null && m >= 1.5 && m <= 20) ed.patchFloor({ ceiling_height: m }); }" />
          </label>
          <label class="field">
            <span>Slab thickness, {{ unit }}</span>
            <LengthInput :value="ed.project?.settings.slabThickness ?? DEFAULT_SLAB" :min="0" :max="2" :step="0.05" @change="setSlab" />
          </label>
        </div>
        <div class="kv"><span>Floor level</span><strong>{{ elevation < 0 ? '−' : '+' }}{{ len(Math.abs(elevation)) }}</strong></div>
        <button class="btn small" :class="clearArmed ? 'danger' : 'danger-ghost'" :disabled="!hasDrawing" title="Removes walls, openings, separators, dimensions, room labels and wiring. The plan image and scale stay." @click="clearClick('all')">
          {{ clearArmed ? 'Click again to clear' : 'Clear floor' }}
        </button>
        <button class="btn small danger-ghost" :disabled="(ed.project?.floors.length ?? 0) < 2" :title="(ed.project?.floors.length ?? 0) < 2 ? 'The last floor of a project cannot be deleted.' : 'Removes the whole floor from the project.'" @click="deletingFloor = true">Delete floor…</button>
        <DeleteFloorDialog v-if="deletingFloor" :floor="floor" @close="deletingFloor = false" />
      </section>

      <section class="panel">
        <h3>Floor plan</h3>
        <input ref="planInput" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" hidden @change="onPlanFile" />
        <button class="btn block" :disabled="uploading" @click="planInput?.click()">{{ uploading ? 'Uploading…' : floor.plan_file ? 'Replace plan' : 'Upload plan' }}</button>
        <p class="muted small">PNG, JPEG, WebP or PDF (first page).</p>
        <button class="btn primary block" :disabled="!floor.plan_file || detecting" @click="detect">{{ detecting ? 'Detecting walls…' : 'Detect walls with AI' }}</button>
        <p v-if="detecting" class="muted small">This can take a minute or two.</p>
        <p v-else-if="detectNote" class="callout small">{{ detectNote }}</p>
        <p v-else class="muted small">{{ design.walls.length ? 'Detection replaces the current walls (undo restores them).' : 'Or draw walls yourself with the Wall tool.' }}</p>
      </section>

      <section class="panel">
        <h3>Scale</h3>
        <div class="kv"><span>Current</span><strong :class="{ bad: !floor.scale }">{{ scaleText }}</strong></div>
        <p v-if="!floor.scale" class="muted small">Until calibrated, lengths assume the plan is about 15 m across.</p>
        <button class="btn block" :class="{ primary: ed.tool === 'calibrate' }" @click="ed.setTool('calibrate')">Calibrate: pick two points</button>
      </section>

      <section v-if="design.walls.length || design.rooms.length" class="panel">
        <h3>Areas</h3>
        <table v-if="ed.areas.length" class="table">
          <tbody>
            <tr v-for="a in ed.areas" :key="a.key" class="link" title="Show on the plan" @click="ed.setTool('select'), (ed.selection = { type: 'area', id: a.key })"><td>{{ a.name }}</td><td>{{ sizeText(a.size, floor) }}</td></tr>
            <tr class="total"><td>Total</td><td>{{ sizeText(areaTotal, floor) }}</td></tr>
          </tbody>
        </table>
        <p v-else class="muted small">None yet. An area needs walls or separators all around it, without gaps; doors and windows are fine.</p>
        <p v-if="design.walls.length && report.outside.labels.length" class="callout warn small">Not in a closed area: {{ report.outside.labels.map((r) => r.name).join(', ') }}. The walls around {{ report.outside.labels.length === 1 ? 'it have a gap, or it is outside them' : 'them have a gap, or they are outside' }}.</p>
        <button class="btn block" :class="{ primary: ed.tool === 'room' }" @click="ed.setTool('room')">Add room label</button>
        <button class="btn block" :class="{ primary: ed.tool === 'separator' }" title="Divides an open space into areas, without a wall" @click="ed.setTool('separator')">Draw a separator</button>
      </section>

      <section v-if="others.length" class="panel">
        <h3>Line up floors</h3>
        <div v-for="f in others" :key="f.id" class="kv"><span>{{ f.name }}</span><strong :class="{ bad: !linedUp(ground, f) }">{{ linedUp(ground, f) ? 'Lined up' : 'Not lined up' }}</strong></div>
        <p class="muted small">Risers must be in the same place on every floor. A floor started as a copy is lined up already. For the others, mark the same point, such as an outer corner of the house, here and on {{ floor.id === ground.id ? 'that floor' : ground.name }}.</p>
        <button class="btn block" :class="{ primary: ed.tool === 'anchor' }" @click="ed.setTool('anchor')">{{ design.anchor ? 'Move matching point' : 'Mark matching point' }}</button>
      </section>
    </template>

    <!-- wiring stage -->
      <section v-else-if="tab === 'summary'" class="panel">
        <h3>{{ wholeHouse ? wholeName : floor.name }}</h3>
        <div v-if="floors.length > 1" class="segmented">
          <button type="button" :class="{ active: !wholeHouse }" @click="scope = 'floor'">This floor</button>
          <button type="button" :class="{ active: wholeHouse }" @click="scope = 'house'">{{ wholeName }}</button>
        </div>
        <template v-if="wholeHouse">
          <p v-if="unsupplied.length" class="callout warn small">Without supply: {{ unsupplied.map((f) => `${f.sum.unconnected} on ${f.floor.name}`).join(', ') }}. Their cables are missing from the totals.</p>
          <p v-if="unscaled.length" class="callout warn small">No scale set on {{ unscaled.map((f) => f.floor.name).join(', ') }}, so the lengths are rough.</p>
        </template>
        <p v-else-if="sum.unconnected" class="callout warn small">{{ sum.unconnected }} element{{ sum.unconnected === 1 ? ' has' : 's have' }} no supply (red ring).</p>
        <p v-if="riserTo && !wholeHouse" class="callout warn small">The main box is on {{ riserTo.name }}. Place a riser to connect this floor to it.</p>
        <p v-if="sum.unlinked" class="callout warn small">{{ sum.unlinked }} switch{{ sum.unlinked === 1 ? ' controls' : 'es control' }} nothing.</p>
        <p v-if="sum.clashing" class="callout warn small">{{ sum.clashing }} switches share only some of their lights or fans. That cannot be wired: link them to exactly the same ones, or to different ones.</p>
        <table class="table">
          <tbody>
            <template v-for="[key, label] in COUNT_ROWS" :key="key">
              <tr v-if="key.startsWith('switch:') ? sum.counts[key] : key !== 'riser' || floors.length > 1"><td>{{ label }}</td><td>{{ sum.counts[key] ?? 0 }}</td></tr>
            </template>
          </tbody>
        </table>
        <table v-if="wholeHouse" class="table">
          <thead><tr><th>Cable per floor</th><th>m</th></tr></thead>
          <tbody>
            <tr v-for="f in [...perFloor].reverse()" :key="f.floor.id" class="link" :title="`Open ${f.floor.name}`" @click="ed.setFloor(f.floor.id)"><td>{{ f.floor.name }}</td><td>{{ f.floor.scale || !f.sum.total ? '' : '≈ ' }}{{ f.sum.total.toFixed(1) }}</td></tr>
          </tbody>
        </table>
        <table class="table">
          <thead><tr><th>Cable</th><th>m</th></tr></thead>
          <tbody>
            <tr v-for="k in CABLE_TYPES" :key="k"><td><i class="swatch" :style="{ background: cableColor(k, w) }"></i>{{ CABLE_LABEL[k] }}</td><td>{{ sum.lengths[k].toFixed(1) }}</td></tr>
            <tr class="total"><td>Total</td><td>{{ sum.total.toFixed(1) }}</td></tr>
            <tr title="Ceiling route that needs clips. Where cables of one box run together, it counts once."><td>Clipped route</td><td>{{ sum.clipped.toFixed(1) }}</td></tr>
            <tr v-if="sum.sizes.length"><th>By size, mm²</th><th>m</th></tr>
            <tr v-for="s in sum.sizes" :key="cutLabel(s.cut, s.cores)"><td>{{ cutLabel(s.cut, s.cores) }}</td><td>{{ s.length.toFixed(1) }}</td></tr>
          </tbody>
        </table>
        <p class="muted small">Plan route + vertical drops + {{ w.slackPercent }}% slack{{ wholeHouse ? ', with the way between floors' : '' }}{{ wholeHouse || floor.scale ? '' : '. Scale is not calibrated, so lengths are rough' }}.</p>
        <button v-if="!wholeHouse" class="btn small" :class="clearArmed ? 'danger' : 'danger-ghost'" :disabled="!hasWiring" title="Removes all wiring elements and cables on this floor. Walls stay." @click="clearClick('wiring')">
          {{ clearArmed ? 'Click again to clear' : 'Clear wiring' }}
        </button>
      </section>

    <template v-else-if="tab === 'setup'">
      <section class="panel">
        <h3>Connections</h3>
        <div class="field">
          <span>Sockets</span>
          <div class="segmented">
            <button type="button" :class="{ active: w.socketMode === 'local_box' }" @click="set({ socketMode: 'local_box' })">Via local box</button>
            <button type="button" :class="{ active: w.socketMode === 'chain' }" @click="set({ socketMode: 'chain' })">Socket to socket</button>
          </div>
        </div>
        <div class="field">
          <span>Lights</span>
          <div class="segmented">
            <button type="button" :class="{ active: w.lightMode === 'local_box' }" @click="set({ lightMode: 'local_box' })">Via local box</button>
            <button type="button" :class="{ active: w.lightMode === 'chain' }" @click="set({ lightMode: 'chain' })">Light to light</button>
          </div>
        </div>
        <div class="field">
          <span>Switches</span>
          <div class="segmented">
            <button type="button" :class="{ active: w.switchMode === 'via_box' }" @click="set({ switchMode: 'via_box' })">To lighting box</button>
            <button type="button" :class="{ active: w.switchMode === 'direct' }" @click="set({ switchMode: 'direct' })">Direct to light</button>
          </div>
        </div>
        <p class="muted small">Applies to elements you place from now on; existing links stay as they are.</p>
      </section>
      <section class="panel">
        <h3>Default heights</h3>
        <div class="grid2">
          <label v-for="[key, label] in HEIGHTS" :key="key" class="field"><span>{{ label }}, {{ unit }}</span><LengthInput :value="w[key]" :min="0" :step="0.05" @change="(m) => setDefaultHeight(key, m)" /></label>
        </div>
      </section>
    </template>

    <template v-else-if="tab === 'cables'">
      <section class="panel">
        <h3>Route</h3>
        <div class="field">
          <span>Cables run along</span>
          <div class="segmented">
            <button type="button" :class="{ active: w.routing === 'ceiling' }" @click="set({ routing: 'ceiling' })">Ceiling</button>
            <button type="button" :class="{ active: w.routing === 'floor' }" @click="set({ routing: 'floor' })">Floor</button>
          </div>
        </div>
        <div class="field">
          <span>Route style</span>
          <div class="segmented">
            <button type="button" :class="{ active: w.wireStyle === 'orthogonal' }" @click="set({ wireStyle: 'orthogonal' })">Right angles</button>
            <button type="button" :class="{ active: w.wireStyle === 'straight' }" @click="set({ wireStyle: 'straight' })">Straight</button>
          </div>
        </div>
        <label v-if="w.wireStyle === 'orthogonal'" class="field" title="How much longer a cable may get to run together with the others of its box. 0 keeps every cable as short as possible.">
          <span>Extra cable for grouping, %</span>
          <input type="number" min="0" max="100" step="5" :value="w.groupExtraPercent" @change="(e) => set({ groupExtraPercent: Math.min(100, Math.max(0, num(e))) })" />
        </label>
        <label v-if="w.wireStyle === 'orthogonal'" class="field" title="How far from the walls cables run. They only come closer to reach a socket, switch or box, or to pass through a wall.">
          <span>Distance from walls, {{ unit }}</span>
          <LengthInput :value="w.wallDistance" :min="0" :max="1" :step="0.05" @change="(m) => { if (m !== null) set({ wallDistance: Math.min(1, Math.max(0, m)) }); }" />
        </label>
        <label v-if="w.wireStyle === 'orthogonal'" class="field" title="Where a cable steps aside so little that it stays within this angle of a straight line, it runs slightly slanted instead of turning two corners. 0 keeps every cable at right angles.">
          <span>Straighten below, °</span>
          <input type="number" min="0" max="15" step="1" :value="w.straightenBelow" @change="(e) => set({ straightenBelow: Math.min(15, Math.max(0, num(e))) })" />
        </label>
        <label class="field"><span>Slack, %</span><input type="number" min="0" max="100" step="1" :value="w.slackPercent" @change="(e) => set({ slackPercent: num(e) })" /></label>
      </section>
      <section class="panel">
        <h3>Default sizes, mm²</h3>
        <div class="field">
          <label v-for="k in CABLE_TYPES" :key="k" class="cable-size">
            <i :style="{ background: cableColor(k, w), height: cableWidth(w.cuts[k]) + 'px' }"></i>
            <span>{{ CABLE_LABEL[k] }}</span>
            <select :value="w.cuts[k]" @change="setDefaultCut(k, $event)">
              <option v-for="c in CUTS" :key="c" :value="c">{{ cutLabel(c) }}</option>
            </select>
          </label>
          <label v-for="[k, label] in CORES" :key="k" class="cable-size" title="With 3 wires there is none left for the earth.">
            <i :style="{ background: cableColor('switch', w), height: cableWidth(w.cuts.switch) + 'px' }"></i>
            <span>{{ label }}</span>
            <select :value="w.switchCores[k]" @change="(e) => set({ switchCores: { ...w.switchCores, [k]: Number((e.target as HTMLSelectElement).value) } })">
              <option v-for="n in k === 'two_way' ? [3, 4, 5] : [4, 5]" :key="n" :value="n">{{ cutLabel(w.cuts.switch, n) }}</option>
            </select>
          </label>
        </div>
      </section>
      <section class="panel">
        <h3>Colors</h3>
        <div class="field">
          <span>On the plan</span>
          <div class="colors">
            <label v-for="[k, label] in COLORS" :key="k"><input type="color" :value="w.colors[k]" @change="(e) => set({ colors: { ...w.colors, [k]: (e.target as HTMLInputElement).value } })" />{{ label }}</label>
          </div>
        </div>
        <div class="field">
          <span>Wires inside the cable</span>
          <div class="colors">
            <label v-for="k in (['phase', 'neutral', 'earth'] as const)" :key="k"><input type="color" :value="w.conductors[k]" @change="(e) => set({ conductors: { ...w.conductors, [k]: (e.target as HTMLInputElement).value } })" />{{ k[0].toUpperCase() + k.slice(1) }}</label>
          </div>
        </div>
      </section>
    </template>

    <section v-else class="panel">
      <h3>Show on the plan</h3>
      <label class="check"><input v-model="ed.view.plan" type="checkbox" /> Plan image</label>
      <label class="field inline"><span>Opacity</span><input v-model.number="ed.view.planOpacity" type="range" min="0.05" max="1" step="0.05" /></label>
      <label v-for="[key, label] in LAYERS" :key="key" class="check"><input v-model="ed.view[key] as boolean" type="checkbox" /> {{ label }}</label>
      <template v-if="ed.below">
        <label class="check" title="Floor below (G)"><input v-model="ed.view.below" type="checkbox" /> Floor below ({{ ed.below.name }})</label>
        <template v-if="ed.view.below">
          <label class="field inline"><span>Opacity</span><input v-model.number="ed.view.belowOpacity" type="range" min="0.05" max="1" step="0.05" /></label>
          <p v-if="!ed.below.design.walls.length" class="muted small">{{ ed.below.name }} has no walls yet.</p>
          <p v-else-if="!linedUp(ed.below, ed.floor!)" class="callout warn small">Not lined up with {{ ed.below.name }}, so its position is a guess. Mark the same point on both floors with Line up in 1 · Plan.</p>
        </template>
      </template>
      <label class="field inline"><span>Symbol size</span><input v-model.number="ed.view.symbolScale" type="range" min="0.4" max="3" step="0.1" /></label>
    </section>
    </div>
  </div>
</template>
