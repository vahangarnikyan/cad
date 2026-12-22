<script lang="ts">
/** Kept while the page is open, for every main box. */
const showWires = ref(true);
</script>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CUSTOM, CUSTOM_LIMITS, RANGES, sizesOf } from '../lib/enclosures';
import { addBlocks, addIsolator, addRcd, blockSizes, busesOf, circuitWith, BREAKER_RATINGS, MAIN_RATINGS, circuitsOf, connectTo, deviceName, editBuild, feedOf, isSocketCircuit, layoutPanel, maxRating, modulesOf, moveBehind, moveDevice, panelDevices, panelOf, placeKey, placesOf, RCD_RATINGS, ratingsFor, removeGroup, smallestFit, supplyCut, usualRating, type Circuit, type Device } from '../lib/panel';
import { BAR_HEIGHT, boxWiring, CABLE_HEIGHT, CABLE_WIDTH, MODULE, PAD, wireWidth, type BoxWire } from '../lib/boxWiring';
import { partsOf, partsText } from '../lib/parts';
import { cableColor, cutLabel, elementName } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import type { BoxBuild, El, RcdBy } from '../types';

/** The inside of a main box: its rows with the breakers that follow from the cables, and its settings. */
const props = defineProps<{ box: El }>();
/** The width in pixels that shows the whole box. */
const emit = defineEmits<{ need: [width: number] }>();
const ed = useEditor();
const setup = computed(() => panelOf(props.box));
const circuits = computed(() => circuitsOf(ed.project!, ed.floor!, props.box.id, ed.wiring, ed.areasOf));
const supply = computed(() => supplyCut(ed.floor!, props.box.id, ed.wiring));
/** The breaker in another main box that feeds this one, if one does. */
const feed = computed(() => feedOf(ed.project!, ed.floor!, props.box, ed.wiring));
const devices = computed(() => panelDevices(circuits.value, setup.value, supply.value, feed.value?.rating));
const hasMain = computed(() => devices.value.some((d) => d.kind === 'main'));
/** The distribution blocks: the one for phase stands for both. */
const blocks = computed(() => devices.value.find((d) => d.kind === 'block' && !d.pair));
const idOf = (d: Device) => d.pair ?? d.id;
const nameOf = (d: Device) => (d.kind === 'block' ? (d.name ?? 'Distribution blocks') : deviceName(d));
/** Without a main breaker, only isolators can turn things off by hand. */
const noSwitch = computed(() => (hasMain.value ? 0 : devices.value.filter((d) => d.kind !== 'isolator' && d.kind !== 'block' && (!d.feeder || d.feeder === blocks.value?.id)).length));
function setMain(on: boolean) {
  if (ed.circuitId === 'main') ed.pickInBox(null);
  ed.updatePanel(props.box.id, { noMain: !on || undefined });
}
const layout = computed(() => layoutPanel(devices.value, [setup.value.rows, setup.value.cols], setup.value.places));
const buses = computed(() => busesOf(layout.value, setup.value));
const total = computed(() => setup.value.rows * setup.value.cols);
const used = computed(() => modulesOf(layout.value.rows.flat().map((s) => s.device)));
const missing = computed(() => modulesOf(layout.value.overflow));
const better = computed(() => (missing.value ? smallestFit(devices.value, setup.value.range, setup.value.cols, setup.value.places) : null));
const openSockets = computed(() => devices.value.filter((d) => d.circuit && isSocketCircuit(d.circuit) && !d.group).length);

// ---- parts list
const view = ref<'box' | 'parts'>('box');
const parts = computed(() => partsOf(devices.value, setup.value, buses.value));
function show(v: 'box' | 'parts') {
  ed.circuitId = ed.groupId = null;
  view.value = v;
}
async function copyParts() {
  try {
    await navigator.clipboard.writeText(partsText(parts.value));
    ed.flash('Parts list copied.');
  } catch {
    ed.flash('The browser did not allow copying. Select the list and copy it by hand.', 'error');
  }
}

// ---- size
const sizes = computed(() => sizesOf(setup.value.range));
const sizeLabel = (rows: number, cols: number) => `${rows} × ${cols} (${rows * cols} modules)`;
const setSize = ([rows, cols]: [number, number]) => ed.updatePanel(props.box.id, { rows, cols });
function setRange(range: string) {
  if (range === CUSTOM) return ed.updatePanel(props.box.id, { range });
  // The same size if the range has it, else the smallest that holds everything, else its largest.
  const all = sizesOf(range);
  const [rows, cols] = all.find(([r, c]) => r === setup.value.rows && c === setup.value.cols) ?? smallestFit(devices.value, range, undefined, setup.value.places) ?? all[all.length - 1];
  ed.updatePanel(props.box.id, { range, rows, cols });
}
function setCustom(key: 'rows' | 'cols', e: Event) {
  const input = e.target as HTMLInputElement;
  const [min, max] = CUSTOM_LIMITS[key];
  const n = Math.min(max, Math.max(min, Math.round(Number(input.value)) || setup.value[key]));
  input.value = String(n);
  if (n !== setup.value[key]) ed.updatePanel(props.box.id, { [key]: n });
}

// ---- the selected breaker
const selected = computed(() => devices.value.find((d) => (d.kind === 'main' || d.kind === 'breaker') && d.id === ed.circuitId));
const rcds = computed(() => devices.value.filter((d) => d.kind === 'rcd').sort((a, b) => a.no - b.no));
const isolators = computed(() => devices.value.filter((d) => d.kind === 'isolator'));
const cut = computed(() => selected.value?.circuit?.cut ?? supply.value);
const ratings = computed(() => ratingsFor(selected.value?.kind === 'main' ? MAIN_RATINGS : BREAKER_RATINGS, cut.value, chosen.value?.rating));
const chosen = computed(() => (selected.value?.circuit ? setup.value.circuits?.[selected.value.id] : { rating: setup.value.mainRating }));
function setRating(e: Event) {
  const rating = Number((e.target as HTMLSelectElement).value) || undefined;
  if (selected.value?.circuit) ed.updateCircuit(props.box.id, selected.value.id, { rating });
  else ed.updatePanel(props.box.id, { mainRating: rating });
}

// ---- isolators, RCDs and what is connected to them
/** The selected isolator, RCD or distribution blocks. */
const groupId = computed(() => ed.groupId);
/** What is clicked on the plan lights up its breaker here. */
watch(
  () => ed.selection,
  (s) => {
    if (!s) return;
    ed.groupId = null;
    ed.circuitId = circuitWith(circuits.value, ed.project!, ed.floor!, props.box.id, s);
  },
  { immediate: true },
);
const group = computed(() => [...(blocks.value ? [blocks.value] : []), ...isolators.value, ...rcds.value].find((d) => d.id === groupId.value));
const rcdOf = (d: Device) => rcds.value.find((r) => r.id === d.group);
/** The isolator or distribution blocks that a device is connected to, a breaker also through its RCD; null for none. */
const sourceOf = (d: Device) => (d.group ? rcdOf(d)?.feeder : d.feeder) ?? null;
/** The breakers behind a device, also through others. */
const behind = (g: Device) => {
  const leadsTo = (d?: Device): boolean => !!d?.feeder && (d.feeder === idOf(g) || leadsTo(devices.value.find((x) => x.kind !== 'breaker' && x.id === d.feeder)));
  return devices.value.filter((d) => d.kind === 'breaker' && leadsTo(d));
};
const isEmpty = (g: Device) => !devices.value.some((d) => d.feeder === g.id);
/** Everything stays where it is, so that nothing jumps away while things are being connected. */
function change<T>(edit: (b: BoxBuild) => T): T {
  let result: T;
  ed.updatePanel(props.box.id, { build: editBuild(circuits.value, setup.value, (b) => (result = edit(b))), places: setup.value.places ?? placesOf(layout.value) });
  return result!;
}
const selectGroup = (id: string | null) => ed.pickInBox(null, id);
const add = (what: (b: BoxBuild) => string) => selectGroup(change(what));
function remove() {
  const g = group.value;
  if (!g) return;
  change((b) => removeGroup(b, g.id));
  selectGroup(null);
}
function rename(e: Event) {
  const name = (e.target as HTMLInputElement).value.trim() || undefined;
  const id = group.value!.id;
  if (name !== group.value!.name) change((b) => [...b.isolators, ...b.rcds, ...(b.cross ? [b.cross] : [])].forEach((x) => x.id === id && (x.name = name)));
}
/** The rating chosen for the selected RCD or distribution blocks, if any. */
const groupRating = computed(() => {
  const b = setup.value.build;
  return [...(b?.rcds ?? []), ...(b?.cross ? [b.cross] : [])].find((x) => x.id === groupId.value)?.rating;
});
/** What is large enough, and what was chosen. */
const groupRatings = computed(() => {
  const g = group.value;
  if (!g) return [];
  const all = g.kind === 'block' ? blockSizes(supply.value).filter((s) => s.outputs >= (g.needed ?? 0)).map((s) => s.rating) : RCD_RATINGS;
  const fit = all.filter((r) => r >= (g.load ?? 0));
  const own = groupRating.value;
  return own && !fit.includes(own) ? [own, ...fit].sort((a, b) => a - b) : fit;
});
function setGroupRating(e: Event) {
  const rating = Number((e.target as HTMLSelectElement).value) || undefined;
  const id = group.value!.id;
  change((b) => [...b.rcds, ...(b.cross ? [b.cross] : [])].forEach((x) => x.id === id && (x.rating = rating)));
}
/** With an RCD selected, breakers can be ticked; with an isolator, RCDs and the breakers that have none; with the distribution blocks, also isolators. */
const canTick = (d: Device) => {
  const by = group.value?.kind;
  if (!by) return false;
  if (d.kind === 'breaker') return by === 'rcd' || !d.group;
  return (d.kind === 'rcd' && by !== 'rcd') || (d.kind === 'isolator' && by === 'block');
};
function tick(d: Device, on: boolean) {
  const g = group.value!;
  change((b) => connectTo(b, d.id, on ? g.id : (g.feeder ?? null)));
}
function setRcd(e: Event) {
  const v = (e.target as HTMLSelectElement).value;
  const d = selected.value!;
  const source = sourceOf(d);
  change((b) => connectTo(b, d.id, v === 'none' ? source : v === 'new' ? addRcd(b, source) : v));
}
function setSource(e: Event) {
  const v = (e.target as HTMLSelectElement).value;
  const d = (group.value ?? selected.value)!;
  change((b) => {
    const to = v === 'none' ? null : v === 'new' ? addIsolator(b) : v;
    if (d.kind !== 'breaker') connectTo(b, d.id, to);
    else moveBehind(b, d.id, to, circuits.value);
  });
}
const keepFresh = (d: Device) => change((b) => connectTo(b, d.id, d.feeder ?? null));
/** Starts over with automatic groups. */
function setPreset(e: Event) {
  const by = (e.target as HTMLSelectElement).value;
  const kept = Object.fromEntries(Object.entries(setup.value.circuits ?? {}).flatMap(([id, c]) => (c.rating ? [[id, { rating: c.rating }]] : [])));
  selectGroup(null);
  ed.updatePanel(props.box.id, { ...(by === 'off' ? { rcd: false } : { rcd: true, rcdBy: by as RcdBy }), build: undefined, places: undefined, circuits: kept });
}
/** Before the plan gets them: there, these keys are about the main box itself. */
function onGroupKey(e: KeyboardEvent) {
  if (!group.value || drag.value?.moving || (e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select')) return;
  if (e.key === 'Escape') selectGroup(null);
  else if (e.key === 'Delete' || e.key === 'Backspace') remove();
  else return;
  e.stopPropagation();
  e.preventDefault();
}
onMounted(() => window.addEventListener('keydown', onGroupKey, true));
onBeforeUnmount(() => window.removeEventListener('keydown', onGroupKey, true));

const captionOf = (d: Device) => (d.kind === 'rcd' && !d.name ? `${nameOf(d)}: ${d.label}` : deviceName(d));
/** On the device itself, which is narrow. */
const shortOf = (d: Device) => d.circuit?.short ?? captionOf(d);
const areasText = (c: Circuit) => c.areas.map((a) => `${a.name}: ${a.count}`).join(' · ');
const isFull = (d: Device) => (d.needed ?? 0) > (d.outputs ?? 0);
const titleOf = (d: Device) =>
  [
    captionOf(d),
    `${d.rating} A`,
    d.kind === 'block' && `${d.pole}, ${d.outputs} outputs`,
    d.kind === 'block' && 'feeds',
    d.kind === 'rcd' && '30 mA, type A',
    d.kind === 'isolator' && 'switches off',
    (d.kind === 'rcd' || d.kind === 'isolator' || d.kind === 'block') && (behind(d).map(nameOf).join(', ') || 'nothing connected'),
    d.group && `behind ${nameOf(rcdOf(d)!)}`,
    d.tooHigh && 'too high for the cable',
    d.tooLow && (d.kind === 'block' ? 'too small for the main breaker' : 'too small for its breakers'),
    isFull(d) && 'too few outputs',
  ].filter(Boolean).join(' · ');
const colorOf = (d: Device) => (d.circuit ? cableColor(d.circuit.type, ed.wiring) : d.kind === 'main' ? ed.wiring.colors.entry : d.pole ? ed.wiring.conductors[d.pole] : d.kind === 'isolator' ? '#64748b' : '#0f766e');
/** Rows as drawn; what does not fit goes into one more, below the box. */
const drawn = computed(() => {
  let at = 0;
  const over = layout.value.overflow.map((device) => ({ device, at: (at += device.width) - device.width }));
  return [...layout.value.rows.map((slots) => ({ slots, over: false })), ...(over.length ? [{ slots: over, over: true }] : [])];
});
const freeIn = (slots: { device: Device; at: number }[]) => {
  const taken = (at: number) => slots.some((s) => at >= s.at && at < s.at + s.device.width);
  return Array.from({ length: setup.value.cols }, (_, i) => i).filter((at) => !taken(at));
};

// ---- dragging
const board = ref<HTMLElement>();
interface Drag {
  device: Device;
  pointer: number;
  /** Where it was taken hold of: on screen, and from the device's corner. */
  start: { x: number; y: number };
  hold: { x: number; y: number };
  x: number;
  y: number;
  moving: boolean;
}
const drag = ref<Drag | null>(null);
/** The row and module under the dragged device, and what dropping it there does. */
const target = computed(() => {
  const g = drag.value;
  if (!g?.moving || !board.value) return null;
  const rows = [...board.value.querySelectorAll('.board-row:not(.over)')].map((r) => r.getBoundingClientRect());
  const row = rows.findIndex((r) => g.y >= r.top && g.y <= r.bottom && g.x >= r.left && g.x <= r.right);
  if (row < 0) return null;
  const at = Math.min(setup.value.cols - g.device.width, Math.max(0, Math.round((g.x - g.hold.x - rows[row].left - PAD) / MODULE)));
  const move = moveDevice(layout.value, g.device, row, at, setup.value.cols);
  return { row, at: move?.at ?? at, move };
});
let dragged = false;
function onDown(e: PointerEvent, device: Device) {
  dragged = false;
  if (e.button !== 0 || drag.value) return;
  const el = e.currentTarget as HTMLElement;
  const r = el.getBoundingClientRect();
  el.setPointerCapture(e.pointerId);
  drag.value = { device, pointer: e.pointerId, start: { x: e.clientX, y: e.clientY }, hold: { x: e.clientX - r.left, y: e.clientY - r.top }, x: e.clientX, y: e.clientY, moving: false };
  window.addEventListener('keydown', onKey, true);
}
function onMove(e: PointerEvent) {
  const g = drag.value;
  if (!g || e.pointerId !== g.pointer) return;
  g.x = e.clientX;
  g.y = e.clientY;
  if (Math.hypot(g.x - g.start.x, g.y - g.start.y) > 4) g.moving = dragged = true;
}
function onUp(e: PointerEvent) {
  if (e.pointerId !== drag.value?.pointer) return;
  const { device } = drag.value;
  const to = target.value;
  endDrag();
  setTimeout(() => (dragged = false)); // after the click that ends the drag
  const now = to && layout.value.rows[to.row].find((s) => placeKey(s.device) === placeKey(device));
  if (to?.move && now?.at !== to.at) ed.updatePanel(props.box.id, { places: to.move.places });
}
function endDrag() {
  drag.value = null;
  window.removeEventListener('keydown', onKey, true);
}
/** Esc only gives up the drag; no other key does anything until it is over. */
function onKey(e: KeyboardEvent) {
  if (!drag.value?.moving) return;
  e.stopPropagation();
  e.preventDefault();
  if (e.key === 'Escape') endDrag();
}
onBeforeUnmount(endDrag);
function onClick(d: Device) {
  if (dragged) return;
  if (d.kind === 'main' || d.kind === 'breaker') return select(d.id);
  selectGroup(groupId.value === idOf(d) ? null : idOf(d));
}
const select = (id: string) => ed.pickInBox(ed.circuitId === id && !ed.selection ? null : id);

// ---- wiring
const wiring = computed(() => (showWires.value && circuits.value.length ? boxWiring(layout.value, setup.value.cols, supply.value, buses.value) : null));
// In steps, so that small changes in the wiring do not move the sidebar.
const needed = computed(() => Math.ceil(((wiring.value?.width ?? setup.value.cols * MODULE + 2 * PAD) + 46) / 40) * 40);
watch(needed, (w) => emit('need', w), { immediate: true });
/** Circuits to highlight; null for all. */
const lit = computed(() => {
  if (group.value) return new Set(behind(group.value).map((d) => d.id));
  return selected.value?.circuit ? new Set([selected.value.id]) : null;
});
const isLit = (ids: string[]) => !lit.value || ids.some((id) => lit.value!.has(id));
/** Highlighted wires last, so that they are on top. */
const wires = computed(() => [...(wiring.value?.wires ?? [])].sort((a, b) => Number(isLit(a.circuits)) - Number(isLit(b.circuits))));
/** Behind devices, wires only shimmer through, unless they are highlighted. */
const passes = computed(() => (wiring.value?.passes ?? []).map((p) => ({ ...p, on: !!lit.value && isLit(p.circuits) })).sort((a, b) => Number(a.on) - Number(b.on)));
const wireStyle = (w: Pick<BoxWire, 'conductor' | 'cut'>) => ({ stroke: ed.wiring.conductors[w.conductor], strokeWidth: wireWidth(w.cut) + (w.conductor === 'earth' ? 1.2 : 0) });
const rowStyle = (i: number, over: boolean) => {
  const w = wiring.value;
  if (!w) return {};
  const at = over ? { x: w.rows[0].x, y: w.height + 10 } : w.rows[i];
  return { position: 'absolute' as const, left: `${at.x}px`, top: `${at.y}px` };
};
</script>

<template>
  <section class="box-panel" aria-label="Main box">
    <header class="box-head">
      <div class="segmented box-view">
        <button type="button" :class="{ active: view === 'box' }" @click="show('box')">Box</button>
        <button type="button" :class="{ active: view === 'parts' }" @click="show('parts')">Parts list</button>
      </div>
      <select class="box-range" aria-label="Manufacturer and range" :value="setup.range" @change="(e) => setRange((e.target as HTMLSelectElement).value)">
        <option v-for="r in RANGES" :key="r.id" :value="r.id">{{ r.maker }} {{ r.name }}</option>
        <option :value="CUSTOM">Custom size</option>
      </select>
      <template v-if="setup.range === CUSTOM">
        <label class="box-num">Rows <input type="number" :min="CUSTOM_LIMITS.rows[0]" :max="CUSTOM_LIMITS.rows[1]" :value="setup.rows" @change="setCustom('rows', $event)" /></label>
        <label class="box-num">Modules per row <input type="number" :min="CUSTOM_LIMITS.cols[0]" :max="CUSTOM_LIMITS.cols[1]" :value="setup.cols" @change="setCustom('cols', $event)" /></label>
      </template>
      <select v-else class="box-size" aria-label="Rows × modules per row" title="Rows × modules per row" :value="`${setup.rows}x${setup.cols}`" @change="(e) => setSize((e.target as HTMLSelectElement).value.split('x').map(Number) as [number, number])">
        <option v-for="[r, c] in sizes" :key="`${r}x${c}`" :value="`${r}x${c}`">{{ sizeLabel(r, c) }}</option>
      </select>
      <label class="box-num" title="Automatic groups to start from. Choosing one replaces your own isolators and RCDs.">
        Start from
        <select :value="setup.build ? 'own' : setup.rcd ? setup.rcdBy : 'off'" @change="setPreset">
          <option v-if="setup.build" value="own" disabled>Your own groups</option>
          <option value="floor">RCDs per floor: sockets, lights</option>
          <option value="boxes">RCDs per local boxes (S+L)</option>
          <option value="off">No RCDs</option>
        </select>
      </label>
      <template v-if="feed">
        <label class="check" title="The breaker in the other main box already protects this cable, so this box may be able to start with an isolator. Ask your electrician whether that is allowed.">
          <input type="checkbox" :checked="hasMain" @change="(e) => setMain((e.target as HTMLInputElement).checked)" /> Main breaker
        </label>
        <span class="muted small">Fed by {{ feed.rating }} A in {{ elementName(feed.floor.design, feed.box) }} ({{ feed.floor.name }})</span>
      </template>
      <button v-if="view === 'box'" class="btn small" title="Add a switch-disconnector, to turn off everything behind it by hand" @click="add(addIsolator)">+ Isolator</button>
      <button v-if="view === 'box'" class="btn small" title="Add a 30 mA residual current device, to protect a group of circuits" @click="add((b) => addRcd(b))">+ RCD</button>
      <button v-if="view === 'box'" class="btn small" :disabled="!!blocks" :title="blocks ? 'This box has them already' : 'Add two distribution blocks after the main breaker, one for phase and one for neutral: what is straight on the main breaker moves to them, and so do breakers for other main boxes'" @click="add((b) => addBlocks(b, circuits))">+ Distribution blocks</button>
      <label class="check" title="Join RCDs, and breakers, that sit side by side and share a feed with a busbar, instead of a wire to each">
        <input type="checkbox" :checked="!!setup.bus" @change="(e) => ed.updatePanel(box.id, { bus: (e.target as HTMLInputElement).checked || undefined })" /> Busbars
      </label>
      <label v-if="view === 'box'" class="check"><input v-model="showWires" type="checkbox" /> Show wiring</label>
      <span class="muted small">{{ used }} of {{ total }} modules used</span>
      <div class="spacer"></div>
      <button v-if="view === 'parts'" class="btn small" @click="copyParts">Copy list</button>
      <button v-if="view === 'box' && setup.places" class="btn small" title="Put all devices in their automatic places: each next to what it is connected to" @click="ed.updatePanel(box.id, { places: undefined })">Reset layout</button>
    </header>

    <div class="box-body">
      <div class="box-main">
        <div v-if="missing" class="callout warn small row wrap">
          <span>{{ layout.overflow.length }} device{{ layout.overflow.length === 1 ? ' does' : 's do' }} not fit ({{ missing }} module{{ missing === 1 ? '' : 's' }}).</span>
          <button v-if="better" class="btn small" @click="setSize(better)">Use {{ sizeLabel(...better) }}</button>
          <span v-else>No size in this range is large enough.</span>
        </div>
        <p v-if="openSockets" class="callout warn small">{{ openSockets }} socket circuit{{ openSockets === 1 ? ' has' : 's have' }} no RCD.</p>
        <p v-if="noSwitch" class="callout warn small">{{ noSwitch }} device{{ noSwitch === 1 ? ' is' : 's are' }} not behind an isolator. Without a main breaker, nothing in this box can switch {{ noSwitch === 1 ? 'it' : 'them' }} off from the supply.</p>
        <p v-if="setup.bus && !buses.length && circuits.length" class="callout small">No busbars yet: they need RCDs, or breakers, side by side with the same feed{{ setup.places ? '. Move them together, or use Reset layout' : '' }}.</p>
        <p v-if="!circuits.length" class="muted small">No cables leave this box yet. Each one gets its own breaker here.</p>
        <template v-if="view === 'parts'">
          <table class="table parts">
            <thead><tr><th>Part</th><th>Type</th><th>Qty</th><th>For</th></tr></thead>
            <tbody>
              <tr v-for="p in parts" :key="p.part + p.spec"><td>{{ p.part }}</td><td>{{ p.spec }}</td><td>{{ p.count }}</td><td>{{ p.use }}</td></tr>
            </tbody>
          </table>
          <p class="muted small">Many enclosures come with an earth and a neutral bar: check before buying more.{{ buses.length ? ' Busbars are sold in fixed lengths and cut to size; take the make of your devices, and check the order of phase and neutral.' : '' }} Ask your electrician which breaker curve (B or C) you need, and have the list checked against local rules.</p>
        </template>
        <div v-else ref="board" class="board">
         <div class="board-in" :class="{ wired: wiring }" :style="wiring ? { width: `${wiring.width}px`, height: `${wiring.height + (missing ? 120 : 0)}px` } : {}">
          <div v-for="(r, i) in drawn" :key="i" class="board-row" :class="{ over: r.over }" :style="{ gridTemplateColumns: `repeat(${r.over ? missing : setup.cols}, ${MODULE}px)`, ...rowStyle(i, r.over) }">
            <button
              v-for="s in r.slots"
              :key="s.device.kind + s.device.id"
              class="device"
              :class="[s.device.kind, { active: idOf(s.device) === (groupId ?? ed.circuitId), bad: s.device.tooHigh || s.device.tooLow || isFull(s.device), ticking: canTick(s.device), dragged: drag?.moving && placeKey(drag.device) === placeKey(s.device) }]"
              :style="{ gridColumn: `${s.at + 1} / span ${s.device.width}`, '--c': colorOf(s.device) }"
              :title="titleOf(s.device)"
              @pointerdown="onDown($event, s.device)"
              @pointermove="onMove"
              @pointerup="onUp"
              @pointercancel="endDrag"
              @click="onClick(s.device)"
            >
              <strong>{{ s.device.rating }} A</strong>
              <i class="lever"></i>
              <span>{{ shortOf(s.device) }}</span>
              <em v-if="s.device.fresh">New</em>
            </button>
            <template v-for="s in r.slots" :key="'t' + s.device.kind + s.device.id">
              <input v-if="canTick(s.device)" class="tick" type="checkbox" :checked="s.device.feeder === groupId" :aria-label="`${nameOf(s.device)} behind ${nameOf(group!)}`" :style="{ gridColumn: `${s.at + 1} / span ${s.device.width}` }" @change="(e) => tick(s.device, (e.target as HTMLInputElement).checked)" />
            </template>
            <template v-if="!r.over"><div v-for="at in freeIn(r.slots)" :key="'free' + at" class="device free" :style="{ gridColumn: at + 1 }"></div></template>
            <div v-if="drag && target && !r.over && target.row === i" class="drop" :class="{ no: !target.move }" :style="{ gridColumn: `${target.at + 1} / span ${drag.device.width}` }"></div>
          </div>
          <template v-if="wiring">
            <svg class="box-wires" :class="{ faded: drag?.moving }" :width="wiring.width" :height="wiring.height" aria-hidden="true">
              <line v-for="(p, i) in passes" :key="'p' + i" class="pass" :class="{ on: p.on, dim: !isLit(p.circuits) }" :x1="p.x" :x2="p.x" :y1="p.y1" :y2="p.y2" :style="p.on ? wireStyle(p) : { stroke: ed.wiring.conductors[p.conductor] }" />
              <template v-for="(w, i) in wires" :key="i">
                <polyline v-for="(piece, k) in w.visible" :key="k" :points="piece.map((p) => `${p.x},${p.y}`).join(' ')" :style="wireStyle(w)" :class="{ dim: !isLit(w.circuits) }" />
              </template>
              <polyline v-for="(w, i) in wires.filter((x) => x.conductor === 'earth')" :key="'s' + i" class="stripes" :points="w.points.map((p) => `${p.x},${p.y}`).join(' ')" :style="{ strokeWidth: wireStyle(w).strokeWidth }" :class="{ dim: !isLit(w.circuits) }" />
              <circle v-for="(j, i) in wiring.joints" :key="'j' + i" :cx="j.x" :cy="j.y" r="2" :fill="ed.wiring.conductors[j.conductor]" :class="{ dim: lit }" />
              <g v-for="(b, i) in wiring.buses" :key="'b' + i" class="bus" :class="{ dim: !isLit(b.circuits) }" :fill="ed.wiring.conductors[b.conductor]">
                <rect :x="b.x" :y="b.y" :width="b.width" :height="b.height" />
                <rect v-for="x in b.teeth" :key="x" :x="x - 1.5" :y="b.y" width="3" :height="b.bottom - b.y" />
              </g>
              <g v-for="b in [wiring.earth, ...wiring.neutral]" :key="b.key" :class="{ dim: !isLit(b.circuits) }">
                <rect :x="b.x" :y="b.y" :width="b.width" :height="BAR_HEIGHT" rx="2" :fill="ed.wiring.conductors[b.key === 'earth' ? 'earth' : 'neutral']" />
                <circle v-for="x in b.terminals" :key="x" :cx="x" :cy="b.y + BAR_HEIGHT / 2" r="2.6" fill="#fff" />
                <text :x="b.text.x" :y="b.text.y">{{ b.label }}</text>
              </g>
            </svg>
            <component
              :is="c.circuit ? 'button' : 'div'"
              v-for="c in wiring.cables"
              :key="c.circuit?.id ?? 'supply'"
              class="cable"
              :class="{ dim: c.circuit && !isLit([c.circuit.id]), active: c.circuit && c.circuit.id === ed.circuitId }"
              :style="{ left: `${c.x}px`, top: `${c.y}px`, width: `${CABLE_WIDTH}px`, height: `${CABLE_HEIGHT}px` }"
              :title="`${c.circuit?.name ?? 'Supply'} · ${cutLabel(c.circuit?.cable ?? supply)} mm²`"
              @click="c.circuit && select(c.circuit.id)"
            >
              <span>{{ c.circuit?.short ?? 'Supply' }}</span>
              <strong>{{ cutLabel(c.circuit?.cable ?? supply) }}</strong>
            </component>
          </template>
         </div>
        </div>
      </div>

      <aside v-if="view === 'box'" class="box-side">
        <template v-if="selected">
          <h3>{{ nameOf(selected) }}</h3>
          <label class="field">
            <span>Rating</span>
            <select :value="chosen?.rating ?? ''" @change="setRating">
              <option value="">Auto ({{ usualRating(cut) }} A)</option>
              <option v-for="a in ratings" :key="a" :value="a" :disabled="a > maxRating(cut)">{{ a }} A</option>
            </select>
          </label>
          <template v-if="selected.circuit">
            <label class="field">
              <span>RCD</span>
              <select :key="selected.id + selected.group" :value="selected.group ?? 'none'" @change="setRcd">
                <option v-for="d in rcds" :key="d.id" :value="d.id">{{ captionOf(d) }}</option>
                <option value="new">New RCD</option>
                <option value="none">Without RCD</option>
              </select>
            </label>
            <label class="field" title="A breaker with an RCD needs another one there: it joins one or gets a new one.">
              <span>{{ selected.group ? 'Behind' : 'Connected to' }}</span>
              <select :key="selected.id + sourceOf(selected)" :value="sourceOf(selected) ?? 'none'" @change="setSource">
                <option v-if="blocks" :value="blocks.id">{{ nameOf(blocks) }}</option>
                <option v-for="d in isolators" :key="d.id" :value="d.id">{{ nameOf(d) }}</option>
                <option value="new">New isolator</option>
                <option value="none">{{ hasMain ? 'Main breaker' : 'Supply cable' }}</option>
              </select>
            </label>
            <div v-if="selected.fresh" class="callout small">
              New cable, not behind an RCD yet.
              <button class="btn small" @click="keepFresh(selected)">Keep without RCD</button>
            </div>
          </template>
          <template v-if="selected.circuit">
            <div v-if="selected.circuit.fed !== selected.circuit.name" class="kv"><span>Feeds</span><strong>{{ selected.circuit.fed }}</strong></div>
            <div v-if="selected.circuit.areas.length" class="kv" title="Sockets, lights and fans on this circuit, per area"><span>Areas</span><strong>{{ areasText(selected.circuit) }}</strong></div>
          </template>
          <div class="kv"><span>{{ selected.circuit ? 'Thinnest cable' : 'Supply cable' }}</span><strong>{{ cut }} mm²</strong></div>
          <p v-if="selected.tooHigh" class="callout warn small">Too high for {{ cut }} mm²: at most {{ maxRating(cut) }} A.</p>
        </template>
        <template v-else-if="group">
          <h3>{{ nameOf(group) }}</h3>
          <label class="field">
            <span>Name</span>
            <input :key="group.id" type="text" maxlength="24" :value="group.name ?? ''" :placeholder="nameOf(group)" @change="rename" />
          </label>
          <label v-if="group.kind !== 'isolator'" class="field" :title="group.kind === 'rcd' ? 'Automatic: the smallest size that carries what the breakers behind it let through together, or the breaker before it if that is less.' : 'Automatic: the smallest size for the main breaker that has an output for every device, thick enough for the wires.'">
            <span>Rating</span>
            <select :key="group.id + groupRating" :value="groupRating ?? ''" @change="setGroupRating">
              <option value="">Auto{{ groupRating ? '' : ` (${group.rating} A)` }}</option>
              <option v-for="a in groupRatings" :key="a" :value="a">{{ a }} A</option>
            </select>
          </label>
          <template v-if="group.kind === 'rcd'">
            <div class="kv"><span>Has to carry</span><strong>{{ group.load }} A</strong></div>
            <p v-if="group.tooLow" class="callout warn small">Too small: up to {{ group.load }} A can flow through it.</p>
          </template>
          <template v-if="group.kind === 'block'">
            <div class="kv" title="On each of the two blocks, of those that take the wires"><span>Outputs used</span><strong>{{ group.needed }} of {{ group.outputs }}</strong></div>
            <p v-if="isFull(group)" class="callout warn small">Too few outputs: each block needs {{ group.needed }}, and this one has {{ group.outputs }} that take the wires.</p>
            <p v-if="group.tooLow" class="callout warn small">Too small: the main breaker lets through {{ group.load }} A.</p>
          </template>
          <label v-if="group.kind === 'rcd' || (group.kind === 'isolator' && blocks)" class="field">
            <span>Connected to</span>
            <select :key="group.id + group.feeder" :value="group.feeder ?? 'none'" @change="setSource">
              <option v-if="blocks" :value="blocks.id">{{ nameOf(blocks) }}</option>
              <template v-if="group.kind === 'rcd'">
                <option v-for="d in isolators" :key="d.id" :value="d.id">{{ nameOf(d) }}</option>
                <option value="new">New isolator</option>
              </template>
              <option value="none">{{ hasMain ? 'Main breaker' : 'Supply cable' }}</option>
            </select>
          </label>
          <p class="small">{{ group.kind === 'rcd' ? 'Tick the breakers that this RCD protects.' : group.kind === 'block' ? 'Tick what is connected to them. They only distribute: they protect and switch off nothing.' : 'Tick the RCDs and breakers that this isolator switches off.' }}</p>
          <p v-if="isEmpty(group)" class="callout warn small">Nothing is connected to {{ group.kind === 'block' ? 'them' : 'it' }} yet.</p>
          <button class="btn small danger-ghost" title="Delete. What is connected moves one step up." @click="remove">Delete {{ group.kind === 'rcd' ? 'RCD' : group.kind === 'block' ? 'both blocks' : 'isolator' }}</button>
        </template>
        <p v-else class="muted small">Click a breaker to see its circuit on the plan and change it. Click an RCD, isolator or distribution block to choose what is behind it.</p>
        <p class="muted small">Single-phase planning defaults. Have an electrician check them against local rules.</p>
      </aside>
    </div>
    <div v-if="drag?.moving" class="device ghost" :class="drag.device.kind" :style="{ left: `${drag.x - drag.hold.x}px`, top: `${drag.y - drag.hold.y}px`, width: `${drag.device.width * MODULE}px`, '--c': colorOf(drag.device) }">
      <strong>{{ drag.device.rating }} A</strong>
      <i class="lever"></i>
      <span>{{ shortOf(drag.device) }}</span>
    </div>
  </section>
</template>
