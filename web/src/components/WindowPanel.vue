<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { openingArch, openingHeight } from '../lib/walls/openings';
import { effectiveScale } from '../lib/wiring';
import { GLASS, LEAST_SECTION, MATERIALS, OPENS, PLAIN, PRESETS, WINDOW_RANGE, changeSection, equalParts, isSplit, moveBar, newWindow, partAt, removeSection, sectionAt, sectionProblem, sizedBy, splitSection, typeOf, windowShape, type Path, type Preset } from '../lib/windows';
import { useEditor } from '../stores/editor';
import type { Opening, WindowGlass, WindowMaterial, WindowOpens, WindowPart, WindowSection, WindowSplit, WindowType } from '../types';
import ColorChoice from './ColorChoice.vue';
import LengthInput from './LengthInput.vue';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import SelectField from './ui/SelectField.vue';
import TextField from './ui/TextField.vue';
import WindowPicture from './WindowPicture.vue';

/** What a window looks like: its type, seen from the front, and all that can be chosen for it. */
const props = defineProps<{ window: Opening }>();
const ed = useEditor();
const type = computed(() => typeOf(props.window, ed.windowTypes));
const others = computed(() => (type.value ? ed.windowsOf(type.value.id).length - 1 : 0));
const width = computed(() => type.value?.width ?? props.window.width * effectiveScale(ed.floor!));
const height = computed(() => openingHeight(props.window));
const rise = computed(() => openingArch(props.window, width.value, height.value));
const change = (patch: Partial<Omit<WindowType, 'id'>>, sill?: number) => ed.changeWindow(props.window.id, patch, sill);

// ---- types
const types = computed(() => ed.windowTypes.map((t) => ({ value: t.id, label: t.name, detail: `${t.width.toFixed(2)} × ${t.height.toFixed(2)}, ${ed.windowsOf(t.id).length} used` })));
function rename(e: Event) {
  const field = e.target as HTMLInputElement;
  const name = field.value.trim().slice(0, 40);
  if (name && !ed.windowTypes.some((t) => t.name === name && t !== type.value)) change({ name });
  else if (name && name !== type.value?.name) ed.flash('There is another type with this name.', 'error');
  field.value = type.value?.name ?? '';
}

// ---- the picture. A bar that is being dragged is only drawn until it is let go of.
const side = ref<'inside' | 'outside'>('inside');
const SIDES = [{ value: 'inside' as const, label: 'From inside' }, { value: 'outside' as const, label: 'From outside' }];
const draft = ref<WindowPart | null>(null);
const layout = computed(() => type.value?.layout ?? PLAIN.layout);
const look = computed(() => ({ ...(type.value ?? PLAIN), layout: draft.value ?? layout.value }));
const shape = computed(() => windowShape(look.value, width.value, height.value, rise.value));
function onBar(path: Path, index: number, share: number, done: boolean) {
  const split = partAt(layout.value, path) as WindowSplit;
  const all = split.dir === 'x' ? width.value : height.value;
  const next = moveBar(layout.value, path, index, share, LEAST_SECTION / all);
  draft.value = done ? null : next;
  if (done && JSON.stringify(next) !== JSON.stringify(layout.value)) change({ layout: next });
}

// ---- the selected section
const chosen = ref<Path>([]);
const first = (p: WindowPart): Path => (isSplit(p) ? [0, ...first(p.parts[0])] : []);
/** Undo and other presets can take it away. */
const path = computed(() => (sectionAt(layout.value, chosen.value) ? chosen.value : first(layout.value)));
const section = computed(() => sectionAt(layout.value, path.value)!);
const placed = computed(() => shape.value.sections.find((s) => s.path.join() === path.value.join()));
const count = computed(() => shape.value.sections.length);
const setSection = (patch: Partial<WindowSection>) => change({ layout: changeSection(layout.value, path.value, patch) });
const opensOptions = (Object.keys(OPENS) as WindowOpens[]).map((value) => ({ value, label: OPENS[value] }));
const glassOptions = (Object.keys(GLASS) as WindowGlass[]).map((value) => ({ value, label: GLASS[value] }));
const slides = computed(() => section.value.opens.startsWith('slide'));
const problems = computed(() => shape.value.sections.flatMap((s) => {
  const text = sectionProblem(s, shape.value.arch);
  return text ? [{ path: s.path, text }] : [];
}));
const problem = computed(() => problems.value.find((p) => p.path.join() === path.value.join())?.text);
const elsewhere = computed(() => problems.value.find((p) => p.path.join() !== path.value.join()));
function cut(dir: 'x' | 'y') {
  const next = splitSection(layout.value, path.value, dir);
  if (change({ layout: next.layout })) chosen.value = next.path;
}
const canCut = (dir: 'x' | 'y') => !!placed.value && (dir === 'x' ? placed.value.box.x2 - placed.value.box.x1 : placed.value.box.y2 - placed.value.box.y1) >= 2 * LEAST_SECTION;
/** The split that it is in, when its parts are not all the same size. */
const uneven = computed(() => {
  const parent = path.value.length ? (partAt(layout.value, path.value.slice(0, -1)) as WindowSplit) : null;
  return parent && parent.sizes.some((s) => Math.abs(s - parent.sizes[0]) > 1e-4) ? parent : null;
});
const sized = (dir: 'x' | 'y') => {
  const by = sizedBy(layout.value, path.value, dir);
  return by && placed.value ? { ...by, size: dir === 'x' ? placed.value.box.x2 - placed.value.box.x1 : placed.value.box.y2 - placed.value.box.y1 } : null;
};
const own = computed(() => ({ x: sized('x'), y: sized('y') }));
/** What the section gets or gives comes from the one after it; for the last one, from the one before. */
function setSize(dir: 'x' | 'y', m: number | null) {
  const by = own.value[dir];
  if (!by || m === null || m < LEAST_SECTION) return;
  const split = partAt(layout.value, by.path) as WindowSplit;
  const whole = by.size / split.sizes[by.index];
  const last = by.index === split.parts.length - 1;
  const index = last ? by.index - 1 : by.index;
  const share = last ? split.sizes[index] + split.sizes[by.index] - m / whole : m / whole;
  change({ layout: moveBar(layout.value, by.path, index, share, LEAST_SECTION / whole) });
}

// ---- the whole window
function choose({ layout, size }: Preset) {
  chosen.value = [];
  // One with a door reaches the floor.
  change({ layout, ...(size && { height: Math.max(height.value, size.height), width: Math.max(width.value, 1.6) }) }, size && 0);
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const within = (key: keyof typeof WINDOW_RANGE, m: number | null): m is number => m !== null && m >= WINDOW_RANGE[key][0] && m <= WINDOW_RANGE[key][1];
const setSizeOf = (key: keyof typeof WINDOW_RANGE, m: number | null) => within(key, m) && change({ [key]: m });
const TOPS = [{ value: false, label: 'Straight' }, { value: true, label: 'Arched' }];
const materialOptions = (Object.keys(MATERIALS) as WindowMaterial[]).map((value) => ({ value, label: MATERIALS[value].label }));
/** Its color and width come along, unless others were chosen. */
function setMaterial(material: WindowMaterial) {
  const now = type.value ?? newWindow();
  const [from, to] = [MATERIALS[now.material], MATERIALS[material]];
  change({ material, ...(now.inside === from.color && { inside: to.color }), ...(now.outside === from.color && { outside: to.color }), ...(now.profile === from.profile && { profile: to.profile }) });
}
const PANES = [{ value: 2 as const, label: 'Double' }, { value: 3 as const, label: 'Triple' }];
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
watch(layout, () => (draft.value = null));
</script>

<template>
  <template v-if="ed.windowTypes.length && !ed.readOnly">
    <SelectField label="Window type" :options="types" :model-value="type?.id ?? ''" empty="None yet" @update:model-value="ed.setWindowType(window.id, $event)" />
    <p v-if="others" class="hint">{{ others }} other {{ others === 1 ? 'window has' : 'windows have' }} this type and {{ others === 1 ? 'changes' : 'change' }} along with this one.</p>
    <div v-if="others || ed.unusedWindowTypes.length" class="buttons">
      <button v-if="others" type="button" class="btn small" @click="ed.separateWindow(window.id)">Make this one separate</button>
      <button v-if="ed.unusedWindowTypes.length" type="button" class="btn small quiet" @click="ed.removeUnusedWindowTypes()">Remove unused types ({{ ed.unusedWindowTypes.length }})</button>
    </div>
  </template>
  <p v-if="!type && !ed.readOnly" class="hint">A plain window. It gets a type of its own with the first change here{{ ed.windowTypes.length ? ', or choose one above' : '' }}.</p>

  <div v-if="!ed.readOnly" class="presets" role="group" aria-label="Layouts to start from">
    <button v-for="p in PRESETS" :key="p.id" type="button" :title="p.label" :aria-label="p.label" :aria-pressed="same(p.layout, layout)" @click="choose(p)">
      <WindowPicture :look="{ ...look, layout: p.layout, profile: 0.09, board: false, ledge: false }" :width="1.3" :height="1.3" :room="[32, 32]" marks />
    </button>
  </div>

  <div class="window-view">
    <WindowPicture :look="look" :width="width" :height="height" :arch="rise" :side="side" sizes :edit="!ed.readOnly" :selected="ed.readOnly ? null : path" @select="chosen = $event" @bar="onBar" />
    <ChoiceGroup v-if="!ed.readOnly" v-model="side" label="Seen" :options="SIDES" />
  </div>

  <template v-if="!ed.readOnly">
    <h3>{{ count > 1 ? 'Selected section' : 'Section' }}</h3>
    <SelectField label="Opens" :options="opensOptions" :model-value="section.opens" @update:model-value="setSection({ opens: $event })" />
    <ChoiceGroup v-if="section.opens !== 'fixed' && !slides" label="Direction" :options="[{ value: false, label: 'Inward' }, { value: true, label: 'Outward' }]" :model-value="!!section.outward" @update:model-value="setSection({ outward: $event || undefined })" />
    <SelectField label="Glass" :options="glassOptions" :model-value="section.glass" @update:model-value="setSection({ glass: $event })" />
    <label v-if="section.opens !== 'fixed'" class="check"><input type="checkbox" :checked="!section.noHandle" @change="setSection({ noHandle: !checked($event) || undefined })" /><span>Handle</span></label>
    <div v-if="own.x || own.y" class="two">
      <LengthInput v-if="own.x" :key="`x ${path}`" label="Section width" title="To the middle of the bars" :value="own.x.size" :min="LEAST_SECTION" :step="0.05" @change="setSize('x', $event)" />
      <LengthInput v-if="own.y" :key="`y ${path}`" label="Section height" title="To the middle of the bars" :value="own.y.size" :min="LEAST_SECTION" :step="0.05" @change="setSize('y', $event)" />
    </div>
    <AppAlert v-if="problem" tone="warning">{{ problem }}</AppAlert>
    <div v-else-if="elsewhere" class="buttons"><button type="button" class="btn small warning" @click="chosen = elsewhere.path">Check another section</button></div>
    <div class="buttons">
      <button type="button" class="btn small" :disabled="!canCut('x')" @click="cut('x')">Split side by side</button>
      <button type="button" class="btn small" :disabled="!canCut('y')" @click="cut('y')">Split above and below</button>
      <button v-if="uneven" type="button" class="btn small" @click="change({ layout: equalParts(layout, path.slice(0, -1)) })">{{ uneven.dir === 'x' ? 'Equal widths' : 'Equal heights' }}</button>
      <button v-if="path.length" type="button" class="btn small quiet" @click="change({ layout: removeSection(layout, path) })">Remove section</button>
    </div>

    <h3>Whole window</h3>
    <TextField v-if="type" label="Name" :value="type.name" maxlength="40" @change="rename" />
    <div class="two">
      <LengthInput label="Width" :value="width" :min="WINDOW_RANGE.width[0]" :max="WINDOW_RANGE.width[1]" :step="0.05" @change="setSizeOf('width', $event)" />
      <LengthInput label="Height" :value="height" :min="WINDOW_RANGE.height[0]" :max="WINDOW_RANGE.height[1]" :step="0.05" @change="setSizeOf('height', $event)" />
    </div>
    <ChoiceGroup caption label="Top" :options="TOPS" :model-value="rise > 0" @update:model-value="change({ arch: $event ? Math.min(width / 2, height / 4) : undefined })" />
    <LengthInput v-if="rise" label="Height of the arch" title="From the ends of the top to its middle. Half the width makes a half circle" :value="rise" :min="0.01" :max="Math.min(width / 2, height - 0.05)" :step="0.05" @change="(m) => m && m > 0 && change({ arch: Math.min(m, width / 2, height - 0.05) })" />
    <ChoiceGroup caption label="Frame" :options="materialOptions" :model-value="type?.material ?? 'pvc'" @update:model-value="setMaterial" />
    <LengthInput label="Width of the frame" :value="look.profile" :min="WINDOW_RANGE.profile[0]" :max="WINDOW_RANGE.profile[1]" :step="0.005" @change="setSizeOf('profile', $event)" />
    <div class="window-colour"><div class="part-name">Color inside</div><ColorChoice :color="look.inside" @choose="change({ inside: $event })" /></div>
    <div class="window-colour"><div class="part-name">Color outside</div><ColorChoice :color="look.outside" @choose="change({ outside: $event })" /></div>
    <ChoiceGroup caption label="Glass" :options="PANES" :model-value="look.panes" @update:model-value="change({ panes: $event })" />
    <label class="check"><input type="checkbox" :checked="!!look.board" @change="change({ board: checked($event) || undefined })" /><span>Sill board inside</span></label>
    <label class="check"><input type="checkbox" :checked="!!look.ledge" @change="change({ ledge: checked($event) || undefined })" /><span>Ledge outside</span></label>
    <h3>In the wall</h3>
  </template>
  <dl v-else class="values">
    <div v-if="type"><dt>Type</dt><dd>{{ type.name }}</dd></div>
    <div v-if="type"><dt>Frame</dt><dd>{{ MATERIALS[type.material].label }}</dd></div>
    <div v-if="type"><dt>Glass</dt><dd>{{ type.panes === 3 ? 'Triple' : 'Double' }}</dd></div>
  </dl>
</template>
