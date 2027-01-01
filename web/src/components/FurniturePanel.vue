<script setup lang="ts">
import { computed } from 'vue';
import { liftOf } from '../lib/furniture';
import { AUTO, countOf, valuesFor, type Field } from '../lib/furniture/kit/model';
import { AGAINST, hasSocket } from '../lib/furniture/place';
import { wallSegments } from '../lib/walls/model';
import { mountAt } from '../lib/walls/mounts';
import { lengthText } from '../lib/units';
import { effectiveScale } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import type { Furniture } from '../types';
import ColorChoice from './ColorChoice.vue';
import FurnitureGallery from './FurnitureGallery.vue';
import FurniturePicture from './FurniturePicture.vue';
import LengthInput from './LengthInput.vue';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import CountField from './ui/CountField.vue';
import SelectField from './ui/SelectField.vue';
import TextField from './ui/TextField.vue';

/** What can be set for a piece of furniture: for all of its type, and below that for this one only. */
const props = defineProps<{ item: Furniture }>();
const ed = useEditor();
const scale = computed(() => effectiveScale(ed.floor!));
const look = computed(() => ed.lookOfFurniture(props.item));
const size = computed(() => look.value.model.size(look.value.values));
const len = (m: number) => lengthText(m, ed.prefs.units);

const type = computed(() => ed.furnitureTypes.find((t) => t.id === props.item.type));
const others = computed(() => (type.value ? ed.furnitureUses(type.value.id).length - 1 : 0));
const types = computed(() => ed.furnitureTypesOf(props.item.category).map((t) => {
  const { model } = ed.lookOfFurniture({ category: props.item.category, type: t.id });
  return { value: t.id, label: t.name, detail: `${model.label}, ${ed.furnitureUses(t.id).length} used` };
}));
const unused = computed(() => ed.unusedFurniture(props.item.category).length);
const dark = computed(() => !!look.value.model.power && !hasSocket(props.item, look.value, ed.design!.elements, ed.design!.walls, scale.value));
const tooHigh = computed(() => liftOf(props.item, look.value) + size.value.height > ed.floor!.ceiling_height + 1e-6);

const hangs = computed(() => !!look.value.model.mounted);
const loose = computed(() => hangs.value && !mountAt(props.item, wallSegments(ed.design!.walls), AGAINST / scale.value));
const fields = computed(() => look.value.model.fields.filter((f) => !f.when || f.when(look.value.values)));
const plain = computed(() => fields.value.filter((f) => f.kind !== 'color'));
const colors = computed(() => fields.value.filter((f) => f.kind === 'color'));
const valueOf = (f: Field) => look.value.values[f.key];
function set(key: string, value: number | string | boolean | null) {
  if (value === null || value === '' || Number.isNaN(value)) return;
  const values = { ...look.value.values, [key]: value };
  // Typing the same again is no change, and neither is what would be brought back into range.
  if (JSON.stringify(valuesFor(look.value.model, values)) !== JSON.stringify(look.value.values)) ed.changeFurnitureType(props.item.id, { values: { [key]: value } });
}
function setNumber(f: Field & { range: readonly [number, number] }, e: Event) {
  const field = e.target as HTMLInputElement;
  set(f.key, field.value === '' ? null : Number(field.value));
  field.value = String(valueOf(f));
}
function rename(e: Event) {
  const field = e.target as HTMLInputElement;
  const name = field.value.trim().slice(0, 40);
  if (name && name !== type.value?.name) {
    if (ed.furnitureTypes.some((t) => t.name === name)) ed.flash('There is another type with this name.', 'error');
    else ed.changeFurnitureType(props.item.id, { name });
  }
  field.value = type.value?.name ?? '';
}
const setLift = (m: number | null) => ed.changeFurniture(props.item.id, { lift: m !== null && m >= 0 ? Math.min(m, 10) : undefined });
const turn = (e: Event) => ed.turnFurniture(props.item.id, Number((e.target as HTMLInputElement).value) || 0);
</script>

<template>
  <div class="window-view"><FurniturePicture :look="look" /></div>
  <AppAlert v-if="dark" tone="warning">There is no socket within {{ len(1.5) }} on this side of the wall.</AppAlert>
  <AppAlert v-if="loose" tone="warning">It is not on a wall: drag it on the plan, and it goes to the nearest one.</AppAlert>
  <AppAlert v-if="tooHigh" tone="warning">It is higher than the ceiling.</AppAlert>
  <SelectField label="Type" :options="types" :model-value="type?.id ?? ''" empty="None yet" @update:model-value="ed.setFurnitureType(item.id, $event)" />
  <p v-if="others" class="hint">{{ others }} other{{ others === 1 ? ' has' : 's have' }} this type and {{ others === 1 ? 'changes' : 'change' }} along with this one.</p>
  <div v-if="others || unused" class="buttons">
    <button v-if="others" type="button" class="btn small" @click="ed.separateFurniture(item.id)">Make this one separate</button>
    <button v-if="unused" type="button" class="btn small quiet" @click="ed.removeUnusedFurniture(item.category)">Remove unused types ({{ unused }})</button>
  </div>
  <TextField v-if="type" label="Name" :value="type.name" maxlength="40" @change="rename" />
  <h3>Model</h3>
  <FurnitureGallery :category="item.category" :chosen="look.model.id" @choose="(model) => model !== look.model.id && ed.changeFurnitureType(item.id, { model })" />
  <template v-for="f in plain" :key="f.key">
    <LengthInput v-if="f.kind === 'length'" :label="f.label" :title="f.title" :value="valueOf(f) as number" :min="f.range[0]" :max="f.range[1]" :step="f.step" @change="set(f.key, $event)" />
    <TextField v-else-if="f.kind === 'inches'" :label="f.label" type="number" unit="in" :min="f.range[0]" :max="f.range[1]" step="1" :value="valueOf(f) as number" @change="setNumber(f, $event)" />
    <template v-else-if="f.kind === 'count'">
      <CountField :label="f.label" :title="f.title" :model-value="countOf(f, look.values)" :min="f.range[0]" :max="f.range[1]" @update:model-value="(n) => { if (n >= f.range[0] && n <= f.range[1]) set(f.key, n); }" />
      <label v-if="f.auto" class="check"><input type="checkbox" :aria-label="`${f.label}: as many as fit`" :checked="valueOf(f) === AUTO" @change="set(f.key, ($event.target as HTMLInputElement).checked ? AUTO : countOf(f, look.values))" /><span>Auto: as many as fit</span></label>
    </template>
    <ChoiceGroup v-else-if="f.kind === 'choice'" caption :label="f.label" :title="f.title" :options="[...f.options]" :model-value="valueOf(f) as string" @update:model-value="set(f.key, $event)" />
    <label v-else-if="f.kind === 'toggle'" class="check"><input type="checkbox" :checked="valueOf(f) as boolean" @change="set(f.key, ($event.target as HTMLInputElement).checked)" /><span>{{ f.label }}</span></label>
  </template>
  <div v-for="f in colors" :key="f.key" class="window-colour"><div class="part-name">{{ f.label }}</div><ColorChoice :color="valueOf(f) as string" @choose="set(f.key, $event)" /></div>
  <dl class="values"><div><dt>Takes up</dt><dd>{{ len(size.width) }} × {{ len(size.depth) }} × {{ len(size.height) }}</dd></div><div v-for="x in look.model.facts?.(look.values)" :key="x.label"><dt>{{ x.label }}</dt><dd>{{ len(x.meters) }}</dd></div></dl>
  <h3>This one only</h3>
  <label v-if="!hangs" class="check"><input type="checkbox" :checked="!item.free" @change="ed.changeFurniture(item.id, { free: !($event.target as HTMLInputElement).checked || undefined })" /><span>Snap to walls</span></label>
  <div :class="{ two: !hangs && look.model.lift }">
    <TextField v-if="!hangs" label="Turned" type="number" unit="°" min="-180" max="180" step="5" :value="+item.rot.toFixed(1)" @change="turn" />
    <LengthInput v-if="look.model.lift" label="Above the floor" title="From the floor to its underside" :value="item.lift" :fallback="+look.model.lift(look.values).toFixed(2)" @change="setLift" />
  </div>
  <div v-if="!ed.readOnly" class="buttons">
    <button v-if="!hangs" type="button" class="btn small" title="E" @click="ed.turnFurniture(item.id, item.rot + 90)">Turn by 90°</button>
    <button v-if="ed.space" type="button" class="btn small" @click="ed.showOpeningOnPlan()">Show on plan</button>
  </div>
  <p class="hint how">{{ hangs ? `Drag it on the plan to move it along its wall, or to another one${look.model.pull ? ', and a side to change its size' : ''}.` : `Drag it on the plan to move it, ${look.model.pull ? 'a side to change its size, ' : ''}or the handle before its front to turn it.${item.free ? '' : ' Hold Alt to ignore walls once.'}` }}</p>
  <div class="buttons"><button type="button" class="btn small quiet danger" @click="ed.removeSelection()">Delete</button></div>
</template>
