<script setup lang="ts" generic="T extends string | number | boolean">
import { nextTick, useId } from 'vue';

/** One of a few, side by side. caption: shows the label above it. With a hint in the options, each gets a frame. */
const props = defineProps<{ label: string; options: { value: T; label: string; hint?: string }[]; modelValue: T; caption?: boolean; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();
const name = useId();
async function choose(value: T, e: Event) {
  emit('update:modelValue', value);
  // Shows what it is, also when the change was refused.
  await nextTick();
  const all = (e.target as HTMLElement).closest('[role=radiogroup]')?.querySelectorAll('input');
  all?.forEach((x, i) => (x.checked = props.options[i].value === props.modelValue));
}
</script>

<template>
  <div>
    <div v-if="caption" class="part-name">{{ label }}</div>
    <div v-if="options.some((o) => o.hint)" class="choices across" role="radiogroup" :aria-label="label">
      <label v-for="o in options" :key="String(o.value)" class="check">
        <input type="radio" :name="name" :checked="o.value === modelValue" :disabled="disabled" @change="choose(o.value, $event)" /><span>{{ o.label }}<small>{{ o.hint }}</small></span>
      </label>
    </div>
    <div v-else class="segmented" role="radiogroup" :aria-label="label">
      <label v-for="o in options" :key="String(o.value)">
        <input type="radio" :name="name" :checked="o.value === modelValue" :disabled="disabled" @change="choose(o.value, $event)" /><span>{{ o.label }}</span>
      </label>
    </div>
  </div>
</template>
