<script setup lang="ts">
import { computed, nextTick } from 'vue';
import { parseLength, toUnit } from '../lib/units';
import { useEditor } from '../stores/editor';

/**
 * A field for a length, in the unit chosen in Settings. Everything here is in meters.
 * fallback: shown as the default while the field is empty. step: for the arrows of the field.
 */
const props = defineProps<{ value: number | null | undefined; fallback?: number; min?: number; max?: number; step?: number }>();
/** null: the field was emptied, or holds no number. */
const emit = defineEmits<{ change: [meters: number | null] }>();

const ed = useEditor();
const show = (meters: number | null | undefined) => (meters == null ? undefined : toUnit(meters, ed.prefs.units));
const shown = computed(() => show(props.value) ?? '');

async function onChange(e: Event) {
  const field = e.target as HTMLInputElement;
  emit('change', parseLength(field.value, ed.prefs.units));
  // Shows what it became, also when that is the same as before.
  await nextTick();
  field.value = String(shown.value);
}
</script>

<template>
  <input
    v-if="fallback != null"
    type="text"
    inputmode="decimal"
    :value="shown"
    :placeholder="`${show(fallback)} (default)`"
    @change="onChange"
  />
  <input v-else type="number" :min="show(min)" :max="show(max)" :step="show(step) ?? 'any'" :value="shown" @change="onChange" />
</template>
