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
/** Also puts the number back in the field when that is what it was before. */
const finish = (e: Event) => {
  const input = e.target as HTMLInputElement;
  const n = within(Number(input.value));
  input.value = String(n);
  emit('update:modelValue', n);
};
</script>

<template>
  <label class="field">
    <span class="label">{{ label }}</span>
    <span class="input count">
      <button type="button" class="in-button" aria-label="Less" :disabled="Number(modelValue) <= min" @click="emit('update:modelValue', within(Number(modelValue) - 1))"><AppIcon name="minus" :size="14" /></button>
      <input type="number" :value="modelValue" :min="min" :max="max" step="1" required placeholder=" " @input="typed" @change="finish" />
      <button type="button" class="in-button" aria-label="More" :disabled="Number(modelValue) >= max" @click="emit('update:modelValue', within(Number(modelValue) + 1))"><AppIcon name="plus" :size="14" /></button>
    </span>
  </label>
</template>
