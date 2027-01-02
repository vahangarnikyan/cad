<script lang="ts">
/** Kept while the page is open, for every main box. */
const showWires = ref(true);
</script>
<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CUSTOM, CUSTOM_LIMITS, RANGES, sizesOf } from '../lib/enclosures';
import { addBlocks, addIsolator, addRcd, addTransfer, blockSizes, busesOf, circuitWith, BREAKER_RATINGS, MAIN_RATINGS, circuitsOf, connectTo, deviceName, editBuild, feedOf, generatorCut, isSocketCircuit, layoutPanel, maxRating, modulesOf, moveBehind, moveDevice, panelDevices, panelOf, placeKey, placesOf, RCD_RATINGS, ratingsFor, removeGroup, smallestFit, supplyCut, TRANSFER_RATINGS, usualRating, utilityOf, type Circuit, type Device } from '../lib/panel';
import { BAR_HEIGHT, boxWiring, CABLE_HEIGHT, CABLE_WIDTH, MODULE, PAD, wireWidth, type BoxWire, type BoxWiring } from '../lib/boxWiring';
import { partsOf, partsText } from '../lib/parts';
import { cableColor, cutLabel, elementName } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import AppAlert from './ui/AppAlert.vue';
import AppIcon from './ui/AppIcon.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import SelectField from './ui/SelectField.vue';
import TextField from './ui/TextField.vue';
import type { BoxBuild, El, RcdBy } from '../types';

/** The inside of a main box: its rows with the breakers that follow from the cables, and its settings. */
const props = defineProps<{ box: El }>();
/** The width in pixels that shows the whole box. */
const emit = defineEmits<{ need: [width: number] }>();
const ed = useEditor();
const setup = computed(() => panelOf(props.box));
const circuits = computed(() => circuitsOf(ed.project!, ed.floor!, props.box.id, ed.wiring, ed.areasOf));
const supply = computed(() => supplyCut(ed.floor!, props.box.id, ed.wiring));
/** The size of the cable from a generator, if there is one. */
const generator = computed(() => generatorCut(ed.floor!, props.box.id, ed.wiring));
/** The breaker in another main box that feeds this one, if one does. */
const feed = computed(() => feedOf(ed.project!, ed.floor!, props.box, ed.wiring));
const devices = computed(() => panelDevices(circuits.value, setup.value, supply.value, feed.value?.rating, generator.value));
const hasMain = computed(() => devices.value.some((d) => d.kind === 'main'));
/** The distribution blocks: the one for phase stands for both. */
const blocks = computed(() => devices.value.find((d) => d.kind === 'block' && !d.pair));
const transfer = computed(() => devices.value.find((d) => d.kind === 'transfer'));
const idOf = (d: Device) => d.pair ?? d.id;
const nameOf = (d: Device) => (d.kind === 'block' ? (d.name ?? 'Distribution blocks') : deviceName(d));
/** Without a main breaker, only isolators and a changeover switch with a 0 can turn things off by hand. */
const noSwitch = computed(() => (hasMain.value ? 0 : devices.value.filter((d) => d.kind !== 'isolator' && d.kind !== 'block' && (d.kind !== 'transfer' || d.auto) && (!d.feeder || d.feeder === blocks.value?.id)).length));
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
const parts = computed(() => partsOf(devices.value, setup.value, buses.value, !!generator.value));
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
function setRating(value: number | null) {
  const rating = value ?? undefined;
  if (selected.value?.circuit) ed.updateCircuit(props.box.id, selected.value.id, { rating });
  else ed.updatePanel(props.box.id, { mainRating: rating });
}

// ---- isolators, RCDs and what is connected to them
/** The selected isolator, RCD, changeover switch or distribution blocks. */
const groupId = computed(() => ed.groupId);
/** What is clicked on the plan lights up its breaker here. */
watch(
  () => ed.selection,
  (s) => {
    if (!s) return;
    const id = circuitWith(circuits.value, ed.project!, ed.floor!, props.box.id, s);
    ed.groupId = id === 'generator' ? (transfer.value?.id ?? null) : null;
    ed.circuitId = id === 'generator' ? null : id;
  },
  { immediate: true },
);
const group = computed(() => [...(blocks.value ? [blocks.value] : []), ...(transfer.value ? [transfer.value] : []), ...isolators.value, ...rcds.value].find((d) => d.id === groupId.value));
const rcdOf = (d: Device) => rcds.value.find((r) => r.id === d.group);
/** The isolator or distribution blocks that a device is connected to, a breaker also through its RCD; null for none. */
const sourceOf = (d: Device) => (d.group ? rcdOf(d)?.feeder : d.feeder) ?? null;
/** Whether a device is fed by another, also through others. */
const isBehind = (d: Device | undefined, g: Device): boolean => !!d?.feeder && (d.feeder === idOf(g) || isBehind(devices.value.find((x) => x.kind !== 'breaker' && x.id === d.feeder), g));
/** The breakers behind a device. */
const behind = (g: Device) => devices.value.filter((d) => d.kind === 'breaker' && isBehind(d, g));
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
/** Everything in a build that has a name of its own. */
const named = (b: BoxBuild) => [...b.isolators, ...b.rcds, ...(b.cross ? [b.cross] : []), ...(b.transfer ? [b.transfer] : [])];
function rename(e: Event) {
  const name = (e.target as HTMLInputElement).value.trim() || undefined;
  const id = group.value!.id;
  if (name !== group.value!.name) change((b) => named(b).forEach((x) => x.id === id && (x.name = name)));
}
const setAuto = (auto: boolean) => change((b) => b.transfer && (b.transfer.auto = auto || undefined));
/** What has a rating that can be chosen, apart from breakers. */
const rated = (b: BoxBuild) => [...b.rcds, ...(b.cross ? [b.cross] : []), ...(b.transfer ? [b.transfer] : [])];
/** The rating chosen for the selected device, if any. */
const groupRating = computed(() => {
  const b = setup.value.build;
  return b && rated(b).find((x) => x.id === groupId.value)?.rating;
});
/** What is large enough, and what was chosen. */
const groupRatings = computed(() => {
  const g = group.value;
  if (!g) return [];
  const all = g.kind === 'block' ? blockSizes(supply.value).filter((s) => s.outputs >= (g.needed ?? 0)).map((s) => s.rating) : g.kind === 'transfer' ? TRANSFER_RATINGS : RCD_RATINGS;
  const fit = all.filter((r) => r >= (g.load ?? 0));
  const own = groupRating.value;
  return own && !fit.includes(own) ? [own, ...fit].sort((a, b) => a - b) : fit;
});
function setGroupRating(value: number | null) {
  const rating = value ?? undefined;
  const id = group.value!.id;
  change((b) => rated(b).forEach((x) => x.id === id && (x.rating = rating)));
}
/** With an RCD selected, breakers can be ticked; with an isolator, RCDs and the breakers that have none; with the distribution blocks, also isolators and the changeover switch. With that switch, everything after it: a breaker keeps its RCD, or gets another one. */
const canTick = (d: Device) => {
  const by = group.value?.kind;
  if (!by || ed.readOnly) return false;
  if (d.kind === 'breaker') return by === 'rcd' || by === 'transfer' || !d.group;
  return (d.kind === 'rcd' && by !== 'rcd') || (d.kind === 'isolator' && (by === 'block' || by === 'transfer')) || (d.kind === 'transfer' && by === 'block');
};
/** Behind the changeover switch counts however it gets there; for the others, only what is connected to them. */
const isTicked = (d: Device) => (group.value?.kind === 'transfer' ? isBehind(d, group.value) : d.feeder === groupId.value);
function tick(d: Device, on: boolean) {
  const g = group.value!;
  if (g.kind !== 'transfer') return void change((b) => connectTo(b, d.id, on ? g.id : (g.feeder ?? null)));
  change((b) => {
    if (d.kind === 'breaker') moveBehind(b, d.id, on ? g.id : utilityOf(b), circuits.value);
    else connectTo(b, d.id, on ? g.id : d.kind === 'isolator' ? (g.feeder ?? null) : utilityOf(b));
  });
}
function setRcd(v: string) {
  const d = selected.value!;
  const source = sourceOf(d);
  change((b) => connectTo(b, d.id, v === 'none' ? source : v === 'new' ? addRcd(b, source) : v));
}
/** What a device can be connected to. */
const sourcesFor = (withIsolators: boolean, withTransfer = withIsolators) => [
  ...(blocks.value ? [{ value: blocks.value.id, label: nameOf(blocks.value) }] : []),
  ...(withTransfer && transfer.value ? [{ value: transfer.value.id, label: nameOf(transfer.value) }] : []),
  ...(withIsolators ? [...isolators.value.map((d) => ({ value: d.id, label: nameOf(d) })), { value: 'new', label: 'New isolator' }] : []),
  { value: 'none', label: hasMain.value ? 'Main breaker' : 'Supply cable' },
];
function setSource(v: string) {
  const d = (group.value ?? selected.value)!;
  change((b) => {
    const to = v === 'none' ? null : v === 'new' ? addIsolator(b) : v;
    if (d.kind !== 'breaker') connectTo(b, d.id, to);
    else moveBehind(b, d.id, to, circuits.value);
  });
}
const keepFresh = (d: Device) => change((b) => connectTo(b, d.id, d.feeder ?? null));
/** Starts over with automatic groups. */
function setPreset(by: string) {
  const kept = Object.fromEntries(Object.entries(setup.value.circuits ?? {}).flatMap(([id, c]) => (c.rating ? [[id, { rating: c.rating }]] : [])));
  selectGroup(null);
  ed.updatePanel(props.box.id, { ...(by === 'off' ? { rcd: false } : { rcd: true, rcdBy: by as RcdBy }), build: undefined, places: undefined, circuits: kept });
}
/** Before the plan gets them: there, these keys are about the main box itself. */
function onGroupKey(e: KeyboardEvent) {
  // With the generator cable selected on the plan, they are about that.
  if (!group.value || ed.selection || (ed.readOnly && e.key !== 'Escape') || drag.value?.moving || (e.target as HTMLElement).closest('input:not([type=checkbox], [type=radio]), textarea, [role=combobox]')) return;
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
    d.kind === 'transfer' && `${d.auto ? 'automatic' : 'I-0-II, by hand'} · utility or generator for`,
    (d.kind === 'rcd' || d.kind === 'isolator' || d.kind === 'block' || d.kind === 'transfer') && (behind(d).map(nameOf).join(', ') || 'nothing connected'),
    d.group && `behind ${nameOf(rcdOf(d)!)}`,
    d.tooHigh && 'too high for the cable',
    d.tooLow && (d.kind === 'block' ? 'too small for the main breaker' : 'too small for its breakers'),
    isFull(d) && 'too few outputs',
  ].filter(Boolean).join(' · ');
const colorOf = (d: Device) => (d.circuit ? cableColor(d.circuit.type, ed.wiring) : d.kind === 'main' ? ed.wiring.colors.entry : d.kind === 'transfer' ? ed.wiring.colors.generator : d.pole ? ed.wiring.conductors[d.pole] : d.kind === 'isolator' ? '#8fa3aa' : '#8bb536');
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
  const rows = [...board.value.querySelectorAll('.rail:not(.over)')].map((r) => r.getBoundingClientRect());
  const row = rows.findIndex((r) => g.y >= r.top && g.y <= r.bottom && g.x >= r.left && g.x <= r.right);
  if (row < 0) return null;
  const at = Math.min(setup.value.cols - g.device.width, Math.max(0, Math.round((g.x - g.hold.x - rows[row].left - PAD) / MODULE)));
  const move = moveDevice(layout.value, g.device, row, at, setup.value.cols);
  return { row, at: move?.at ?? at, move };
});
let dragged = false;
function onDown(e: PointerEvent, device: Device) {
  dragged = false;
  if (e.button !== 0 || drag.value || ed.readOnly) return;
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
const wiring = computed(() => (showWires.value && (circuits.value.length || generator.value) ? boxWiring(layout.value, setup.value.cols, supply.value, buses.value, generator.value) : null));
// In steps, so that small changes in the wiring do not move the sidebar.
const needed = computed(() => Math.ceil(((wiring.value?.width ?? setup.value.cols * MODULE + 2 * PAD) + 46) / 40) * 40);
watch(needed, (w) => emit('need', w), { immediate: true });
const cableSize = (c: BoxWiring['cables'][number]) => c.circuit?.cable ?? (c.generator ? generator.value! : supply.value);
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
      <div class="line">
        <ChoiceGroup label="View" :options="[{ value: 'box' as const, label: 'Box' }, { value: 'parts' as const, label: 'Parts list' }]" :model-value="view" @update:model-value="show" />
        <SelectField label="Range" title="Manufacturer and range" :disabled="ed.readOnly" :options="[...RANGES.map((r) => ({ value: r.id, label: `${r.maker} ${r.name}` })), { value: CUSTOM, label: 'Custom size' }]" :model-value="setup.range" @update:model-value="setRange" />
        <template v-if="setup.range === CUSTOM">
          <TextField label="Rows" :disabled="ed.readOnly" type="number" :min="CUSTOM_LIMITS.rows[0]" :max="CUSTOM_LIMITS.rows[1]" :value="setup.rows" @change="setCustom('rows', $event)" />
          <TextField label="Modules per row" :disabled="ed.readOnly" type="number" :min="CUSTOM_LIMITS.cols[0]" :max="CUSTOM_LIMITS.cols[1]" :value="setup.cols" @change="setCustom('cols', $event)" />
        </template>
        <SelectField v-else label="Size" title="Rows × modules per row" :disabled="ed.readOnly" :options="sizes.map(([r, c]) => ({ value: `${r}x${c}`, label: sizeLabel(r, c) }))" :model-value="`${setup.rows}x${setup.cols}`" @update:model-value="setSize($event.split('x').map(Number) as [number, number])" />
      </div>
      <div class="line">
        <SelectField
          label="Start from"
          title="Automatic groups to start from. Choosing one replaces your own isolators, RCDs, distribution blocks and changeover switch."
          :disabled="ed.readOnly"
          :options="[...(setup.build ? [{ value: 'own', label: 'Your own groups', disabled: true }] : []), { value: 'floor', label: 'RCDs per floor: sockets, lights' }, { value: 'boxes', label: 'RCDs per local boxes (S+L)' }, { value: 'off', label: 'No RCDs' }]"
          :model-value="setup.build ? 'own' : setup.rcd ? (setup.rcdBy as string) : 'off'"
          @update:model-value="setPreset"
        />
        <div v-if="view === 'box' && !ed.readOnly" class="group" role="group" aria-label="Add">
          <button type="button" class="btn small" title="Add a switch-disconnector, to turn off everything behind it by hand" @click="add(addIsolator)">+ Isolator</button>
          <button type="button" class="btn small" title="Add a 30 mA residual current device, to protect a group of circuits" @click="add((b) => addRcd(b))">+ RCD</button>
          <button type="button" class="btn small" :disabled="!!blocks" :title="blocks ? 'This box has them already' : 'Add two distribution blocks after the main breaker, one for phase and one for neutral: what is straight on the main breaker moves to them, and so do breakers for other main boxes'" @click="add((b) => addBlocks(b, circuits))">+ Distribution blocks</button>
          <button type="button" class="btn small" :disabled="!!transfer" :title="transfer ? 'This box has one already' : 'Add a switch between utility and generator, and choose what it powers'" @click="add(addTransfer)">+ Changeover switch</button>
        </div>
      </div>
      <div class="line">
        <label v-if="feed" class="check" title="The breaker in the other main box already protects this cable, so this box may be able to start with an isolator. Ask your electrician whether that is allowed.">
          <input type="checkbox" :disabled="ed.readOnly" :checked="hasMain" @change="(e) => setMain((e.target as HTMLInputElement).checked)" /><span>Main breaker</span>
        </label>
        <label class="check" title="Join RCDs, and breakers, that sit side by side and share a feed with a busbar, instead of a wire to each">
          <input type="checkbox" :disabled="ed.readOnly" :checked="!!setup.bus" @change="(e) => ed.updatePanel(box.id, { bus: (e.target as HTMLInputElement).checked || undefined })" /><span>Busbars</span>
        </label>
        <label v-if="view === 'box'" class="check"><input v-model="showWires" type="checkbox" /><span>Show wiring</span></label>
        <span class="hint">{{ used }} of {{ total }} modules used</span>
        <span v-if="feed" class="hint">Fed by {{ feed.rating }} A in {{ elementName(feed.floor.design, feed.box) }} ({{ feed.floor.name }})</span>
        <button v-if="view === 'parts'" type="button" class="btn small" @click="copyParts"><AppIcon name="copy" :size="16" />Copy list</button>
        <button v-if="view === 'box' && setup.places && !ed.readOnly" type="button" class="btn small" title="Put all devices in their automatic places: each next to what it is connected to" @click="ed.updatePanel(box.id, { places: undefined })">Reset layout</button>
      </div>
    </header>

    <div :key="view" class="box-main scroll">
      <AppAlert v-if="missing" tone="warning">
        {{ layout.overflow.length }} device{{ layout.overflow.length === 1 ? ' does' : 's do' }} not fit ({{ missing }} module{{ missing === 1 ? '' : 's' }}).{{ better ? '' : ' No size in this range is large enough.' }}
        <template v-if="better && !ed.readOnly" #action><button type="button" class="btn" @click="setSize(better)">Use {{ sizeLabel(...better) }}</button></template>
      </AppAlert>
      <AppAlert v-if="openSockets" tone="warning">{{ openSockets }} socket circuit{{ openSockets === 1 ? ' has' : 's have' }} no RCD.</AppAlert>
      <AppAlert v-if="generator && !transfer" tone="warning">
        The generator's cable is not connected to anything in this box: that takes a changeover switch.
        <template v-if="!ed.readOnly && view === 'box'" #action><button type="button" class="btn" @click="add(addTransfer)">Add changeover switch</button></template>
      </AppAlert>
      <AppAlert v-if="transfer && !generator" tone="warning">No cable from a generator comes into this box. Place a generator on the plan, or connect this box to one: with Connect, click the box, then the generator.</AppAlert>
      <AppAlert v-if="noSwitch" tone="warning">{{ noSwitch }} device{{ noSwitch === 1 ? ' is' : 's are' }} not behind an isolator. Without a main breaker, nothing in this box can switch {{ noSwitch === 1 ? 'it' : 'them' }} off from the supply.</AppAlert>
      <AppAlert v-if="setup.bus && !buses.length && circuits.length">No busbars yet: they need RCDs, or breakers, side by side with the same feed{{ setup.places ? '. Move them together, or use Reset layout' : '' }}.</AppAlert>
      <p v-if="!circuits.length" class="hint">No cables leave this box yet. Each one gets its own breaker here.</p>
      <template v-if="view === 'parts'">
        <table class="table parts">
          <thead><tr><th>Part</th><th>Type</th><th class="num">Qty</th><th>For</th></tr></thead>
          <tbody>
            <tr v-for="p in parts" :key="p.part + p.spec"><td>{{ p.part }}</td><td>{{ p.spec }}</td><td class="num">{{ p.count }}</td><td class="muted">{{ p.use }}</td></tr>
          </tbody>
        </table>
        <p class="hint">Many enclosures come with an earth and a neutral bar: check before buying more.{{ buses.length ? ' Busbars are sold in fixed lengths and cut to size; take the make of your devices, and check the order of phase and neutral.' : '' }} Ask your electrician which breaker curve (B or C) you need, and have the list checked against local rules.</p>
      </template>
      <div v-else ref="board" class="board" :class="{ wired: wiring, fixed: ed.readOnly }" :style="wiring ? { width: `${wiring.width}px`, height: `${wiring.height + (missing ? 120 : 0)}px` } : {}">
        <div v-for="(r, i) in drawn" :key="i" class="rail" :class="{ over: r.over }" :style="{ gridTemplateColumns: `repeat(${r.over ? missing : setup.cols}, ${MODULE}px)`, ...rowStyle(i, r.over) }">
          <button
            v-for="s in r.slots"
            :key="s.device.kind + s.device.id"
            type="button"
            class="device"
            :class="[s.device.kind, { bad: s.device.tooHigh || s.device.tooLow || isFull(s.device), ticking: canTick(s.device), dragged: drag?.moving && placeKey(drag.device) === placeKey(s.device) }]"
            :aria-pressed="idOf(s.device) === (groupId ?? ed.circuitId)"
            :style="{ gridColumn: `${s.at + 1} / span ${s.device.width}`, '--c': colorOf(s.device) }"
            :title="titleOf(s.device)"
            @pointerdown="onDown($event, s.device)"
            @pointermove="onMove"
            @pointerup="onUp"
            @pointercancel="endDrag"
            @click="onClick(s.device)"
          >
            <strong>{{ s.device.rating }} A</strong>
            <i></i>
            <span>{{ shortOf(s.device) }}</span>
            <em v-if="s.device.fresh">New</em>
          </button>
          <template v-for="s in r.slots" :key="'t' + s.device.kind + s.device.id">
            <label v-if="canTick(s.device)" class="check tick" :style="{ gridColumn: `${s.at + 1} / span ${s.device.width}` }"><input type="checkbox" :checked="isTicked(s.device)" :aria-label="`${nameOf(s.device)} behind ${nameOf(group!)}`" @change="(e) => tick(s.device, (e.target as HTMLInputElement).checked)" /></label>
          </template>
          <template v-if="!r.over"><div v-for="at in freeIn(r.slots)" :key="'free' + at" class="device free" :style="{ gridColumn: at + 1 }"></div></template>
          <div v-if="drag && target && !r.over && target.row === i" class="drop" :class="{ no: !target.move }" :style="{ gridColumn: `${target.at + 1} / span ${drag.device.width}` }"></div>
        </div>
        <template v-if="wiring">
          <svg :class="{ faded: drag?.moving }" :width="wiring.width" :height="wiring.height" aria-hidden="true">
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
            <g v-for="b in [wiring.earth, ...wiring.neutral]" :key="b.key" class="bar" :class="{ dim: !isLit(b.circuits) }">
              <rect :x="b.x" :y="b.y" :width="b.width" :height="BAR_HEIGHT" rx="2" :style="{ '--c': ed.wiring.conductors[b.key === 'earth' ? 'earth' : 'neutral'] }" />
              <circle v-for="x in b.terminals" :key="x" :cx="x" :cy="b.y + BAR_HEIGHT / 2" r="2.4" />
              <text :x="b.text.x" :y="b.text.y">{{ b.label }}</text>
            </g>
          </svg>
          <component
            :is="c.circuit ? 'button' : 'div'"
            v-for="c in wiring.cables"
            :key="c.circuit?.id ?? (c.generator ? 'generator' : 'supply')"
            class="cable"
            :class="{ dim: c.circuit && !isLit([c.circuit.id]) }"
            :aria-pressed="c.circuit ? c.circuit.id === ed.circuitId : undefined"
            :style="{ left: `${c.x}px`, top: `${c.y}px`, width: `${CABLE_WIDTH}px`, height: `${CABLE_HEIGHT}px` }"
            :title="`${c.circuit?.name ?? (c.generator ? 'Generator' : 'Supply')} · ${cutLabel(cableSize(c))} mm²`"
            @click="c.circuit && select(c.circuit.id)"
          >
            <span>{{ c.circuit?.short ?? (c.generator ? 'Generator' : 'Supply') }}</span>
            <strong>{{ cutLabel(cableSize(c)) }}</strong>
          </component>
        </template>
      </div>
    </div>

    <aside v-if="view === 'box'" class="box-side scroll">
      <fieldset class="edits" :disabled="ed.readOnly">
        <template v-if="selected">
          <h3>{{ nameOf(selected) }}</h3>
          <div class="fields">
            <SelectField label="Rating" :options="[{ value: null as number | null, label: `Auto (${usualRating(cut)} A)` }, ...ratings.map((a) => ({ value: a as number | null, label: `${a} A`, disabled: a > maxRating(cut) }))]" :model-value="chosen?.rating ?? null" @update:model-value="setRating" />
            <template v-if="selected.circuit">
              <SelectField label="RCD" :options="[...rcds.map((d) => ({ value: d.id, label: captionOf(d) })), { value: 'new', label: 'New RCD' }, { value: 'none', label: 'Without RCD' }]" :model-value="selected.group ?? 'none'" @update:model-value="setRcd" />
              <SelectField :label="selected.group ? 'Behind' : 'Connected to'" title="A breaker with an RCD needs another one there: it joins one or gets a new one." :options="sourcesFor(true)" :model-value="sourceOf(selected) ?? 'none'" @update:model-value="setSource" />
            </template>
          </div>
          <AppAlert v-if="selected.circuit && selected.fresh">
            New cable, not behind an RCD yet.
            <template v-if="!ed.readOnly" #action><button type="button" class="btn" @click="keepFresh(selected)">Keep without RCD</button></template>
          </AppAlert>
          <AppAlert v-if="selected.tooHigh" tone="warning">Too high for {{ cut }} mm²: at most {{ maxRating(cut) }} A.</AppAlert>
          <dl class="values">
            <div v-if="selected.circuit && selected.circuit.fed !== selected.circuit.name"><dt>Feeds</dt><dd>{{ selected.circuit.fed }}</dd></div>
            <div v-if="selected.circuit?.areas.length" title="Sockets, lights and fans on this circuit, per area"><dt>Areas</dt><dd>{{ areasText(selected.circuit) }}</dd></div>
            <div><dt>{{ selected.circuit ? 'Thinnest cable' : 'Supply cable' }}</dt><dd>{{ cut }} mm²</dd></div>
          </dl>
        </template>
        <template v-else-if="group">
          <h3>{{ nameOf(group) }}</h3>
          <div class="fields">
            <TextField :key="group.id" label="Name" maxlength="24" :value="group.name ?? ''" :placeholder="nameOf(group)" raised @change="rename" />
            <SelectField v-if="group.kind === 'transfer'" label="Type" :options="[{ value: 'manual', label: 'Manual (I-0-II)' }, { value: 'auto', label: 'Automatic' }]" :model-value="group.auto ? 'auto' : 'manual'" @update:model-value="setAuto($event === 'auto')" />
            <SelectField
              v-if="group.kind !== 'isolator'"
              label="Rating"
              :title="group.kind === 'transfer' ? 'Automatic: the smallest size that carries what the breakers behind it let through together, or what the main breaker and the generator cable allow if that is less.' : group.kind === 'rcd' ? 'Automatic: the smallest size that carries what the breakers behind it let through together, or the breaker before it if that is less.' : 'Automatic: the smallest size for the main breaker that has an output for every device, thick enough for the wires.'"
              :options="[{ value: null as number | null, label: `Auto${groupRating ? '' : ` (${group.rating} A)`}` }, ...groupRatings.map((a) => ({ value: a as number | null, label: `${a} A` }))]"
              :model-value="groupRating ?? null"
              @update:model-value="setGroupRating"
            />
            <SelectField v-if="group.kind === 'rcd' || (group.kind === 'isolator' && (blocks || transfer)) || (group.kind === 'transfer' && blocks)" label="Connected to" :options="sourcesFor(group.kind === 'rcd', group.kind !== 'transfer')" :model-value="group.feeder ?? 'none'" @update:model-value="setSource" />
          </div>
          <AppAlert v-if="(group.kind === 'rcd' || group.kind === 'transfer') && group.tooLow" tone="warning">Too small: up to {{ group.load }} A can flow through it.</AppAlert>
          <AppAlert v-if="group.kind === 'block' && isFull(group)" tone="warning">Too few outputs: each block needs {{ group.needed }}, and this one has {{ group.outputs }} that take the wires.</AppAlert>
          <AppAlert v-if="group.kind === 'block' && group.tooLow" tone="warning">Too small: the main breaker lets through {{ group.load }} A.</AppAlert>
          <AppAlert v-if="group.kind === 'transfer' ? !behind(group).length : isEmpty(group)" tone="warning">{{ group.kind === 'transfer' ? 'The generator powers nothing yet.' : `Nothing is connected to ${group.kind === 'block' ? 'them' : 'it'} yet.` }}</AppAlert>
          <dl v-if="group.kind !== 'isolator'" class="values">
            <div v-if="group.kind !== 'block'"><dt>Has to carry</dt><dd>{{ group.load }} A</dd></div>
            <div v-else title="On each of the two blocks, of those that take the wires"><dt>Outputs used</dt><dd>{{ group.needed }} of {{ group.outputs }}</dd></div>
          </dl>
          <p class="how">{{ group.kind === 'transfer' ? 'Tick what should run on the generator when utility power fails. The rest stays on utility only.' : group.kind === 'rcd' ? 'Tick the breakers that this RCD protects.' : group.kind === 'block' ? 'Tick what is connected to them. They only distribute: they protect and switch off nothing.' : 'Tick the RCDs and breakers that this isolator switches off.' }}</p>
          <p v-if="group.kind === 'transfer'" class="hint">The generator needs a breaker of its own, at the generator, to protect its cable.{{ group.auto ? ' Starting it automatically also takes control wires to it, which are not counted here. Automatic switches differ in width: check yours.' : '' }}</p>
          <div><button type="button" class="btn small quiet danger" title="Delete. What is connected moves one step up." @click="remove">Delete {{ group.kind === 'rcd' ? 'RCD' : group.kind === 'block' ? 'both blocks' : group.kind === 'transfer' ? 'changeover switch' : 'isolator' }}</button></div>
        </template>
        <p v-else class="hint how">Click a breaker to see its circuit on the plan and change it. Click an RCD, isolator, changeover switch or distribution block to choose what is behind it.</p>
      </fieldset>
      <p class="hint">Single-phase planning defaults. Have an electrician check them against local rules.</p>
    </aside>
    <div v-if="drag?.moving" class="device ghost" :class="drag.device.kind" :style="{ left: `${drag.x - drag.hold.x}px`, top: `${drag.y - drag.hold.y}px`, width: `${drag.device.width * MODULE}px`, '--c': colorOf(drag.device) }">
      <strong>{{ drag.device.rating }} A</strong>
      <i></i>
      <span>{{ shortOf(drag.device) }}</span>
    </div>
  </section>
</template>
