<script setup lang="ts">
import AppIcon from './AppIcon.vue';

/** A whole number, with buttons for one less and one more. While typing it can be out of range, or empty (''). */
const props = defineProps<{ label: string; modelValue: number | ''; min: number; max: number }>();
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();
const within = (n: number) => Math.min(props.max, Math.max(props.min, Math.round(n) || props.min));
const typed = (e: Event) => {
  const { value } = e.target as HTMLInputElement;
  emit('update:modelValue', (value === '' ? '' : Number(value)) as number);
};
</script>

<template>
  <label class="field">
    <span class="label">{{ label }}</span>
    <span class="input count">
      <button type="button" class="in-button" aria-label="Less" :disabled="Number(modelValue) <= min" @click="emit('update:modelValue', within(Number(modelValue) - 1))"><AppIcon name="minus" :size="14" /></button>
      <input type="number" :value="modelValue" :min="min" :max="max" step="1" required placeholder=" " @input="typed" @change="emit('update:modelValue', within(Number(($event.target as HTMLInputElement).value)))" />
      <button type="button" class="in-button" aria-label="More" :disabled="Number(modelValue) >= max" @click="emit('update:modelValue', within(Number(modelValue) + 1))"><AppIcon name="plus" :size="14" /></button>
    </span>
  </label>
</template>
