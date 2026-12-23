<script setup lang="ts">
import { computed, nextTick } from 'vue';
import { parseLength, toUnit } from '../lib/units';
import { useEditor } from '../stores/editor';
import TextField from './ui/TextField.vue';

/**
 * A field for a length, in the unit chosen in Settings. Everything here is in meters.
 * fallback: shown as the default while the field is empty. step: for the arrows of the field.
 */
defineOptions({ inheritAttrs: false });
const props = defineProps<{ label: string; value: number | null | undefined; fallback?: number; min?: number; max?: number; step?: number; hint?: string; title?: string }>();
/** null: the field was emptied, or holds no number. */
const emit = defineEmits<{ change: [meters: number | null] }>();

const ed = useEditor();
const show = (meters: number | null | undefined) => (meters == null ? undefined : toUnit(meters, ed.prefs.units));
const shown = computed(() => show(props.value) ?? '');
const kind = computed(() =>
  props.fallback != null
    ? { type: 'text', inputmode: 'decimal' as const, placeholder: `${show(props.fallback)} (default)` }
    : { type: 'number', min: show(props.min), max: show(props.max), step: show(props.step) ?? 'any' },
);

async function onChange(e: Event) {
  const field = e.target as HTMLInputElement;
  emit('change', parseLength(field.value, ed.prefs.units));
  // Shows what it became, also when that is the same as before.
  await nextTick();
  field.value = String(shown.value);
}
</script>

<template>
  <TextField v-bind="{ ...$attrs, ...kind }" :label="label" :unit="ed.prefs.units" :hint="hint" :title="title" :raised="fallback != null" :value="shown" @change="onChange" />
</template>
