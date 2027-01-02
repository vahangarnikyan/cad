<script setup lang="ts">
import { AUTO, countOf, type Field } from '../lib/furniture/kit/model';
import type { FurnitureValues } from '../types';
import LengthInput from './LengthInput.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import CountField from './ui/CountField.vue';
import TextField from './ui/TextField.vue';

/** One thing that can be set for furniture, or for a section of it. values: all of them, as some depend on others. */
const props = defineProps<{ field: Field; values: FurnitureValues }>();
const emit = defineEmits<{ set: [value: number | string | boolean | null] }>();
function setNumber(e: Event) {
  const input = e.target as HTMLInputElement;
  emit('set', input.value === '' ? null : Number(input.value));
  input.value = String(props.values[props.field.key]);
}
</script>

<template>
  <LengthInput v-if="field.kind === 'length'" :label="field.label" :title="field.title" :value="values[field.key] as number" :min="field.range[0]" :max="field.range[1]" :step="field.step" @change="emit('set', $event)" />
  <TextField v-else-if="field.kind === 'inches'" :label="field.label" type="number" unit="in" :min="field.range[0]" :max="field.range[1]" step="1" :value="values[field.key] as number" @change="setNumber" />
  <template v-else-if="field.kind === 'count'">
    <CountField :label="field.label" :title="field.title" :model-value="countOf(field, values)" :min="field.range[0]" :max="field.range[1]" @update:model-value="(n) => { if (field.kind === 'count' && n >= field.range[0] && n <= field.range[1]) emit('set', n); }" />
    <label v-if="field.auto" class="check"><input type="checkbox" :aria-label="`${field.label}: as many as fit`" :checked="values[field.key] === AUTO" @change="emit('set', ($event.target as HTMLInputElement).checked ? AUTO : countOf(field, values))" /><span>Auto: as many as fit</span></label>
  </template>
  <ChoiceGroup v-else-if="field.kind === 'choice'" caption :label="field.label" :title="field.title" :options="[...field.options]" :model-value="values[field.key] as string" @update:model-value="emit('set', $event)" />
  <label v-else-if="field.kind === 'toggle'" class="check"><input type="checkbox" :checked="values[field.key] as boolean" @change="emit('set', ($event.target as HTMLInputElement).checked)" /><span>{{ field.label }}</span></label>
</template>
