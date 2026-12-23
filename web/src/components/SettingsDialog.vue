<script setup lang="ts">
import { ref } from 'vue';
import { UNITS } from '../lib/units';
import { PREF_MAX, clampPref, useEditor } from '../stores/editor';
import AppDialog from './ui/AppDialog.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import SliderField from './ui/SliderField.vue';

const emit = defineEmits<{ close: [] }>();
const ed = useEditor();
const units = ref(ed.prefs.units);
const snapDistance = ref(ed.prefs.snapDistance);
const align = ref(ed.prefs.align);
const alignDistance = ref(ed.prefs.alignDistance);
const cableGap = ref(ed.prefs.cableGap);

function save() {
  ed.prefs.units = units.value;
  ed.prefs.snapDistance = clampPref('snapDistance', snapDistance.value);
  ed.prefs.align = align.value;
  ed.prefs.alignDistance = clampPref('alignDistance', alignDistance.value);
  ed.prefs.cableGap = clampPref('cableGap', cableGap.value);
  emit('close');
}
</script>

<template>
  <AppDialog title="Settings" wide long @close="emit('close')" @submit="save">
    <h3>Units</h3>
    <ChoiceGroup v-model="units" label="Units" :options="UNITS.map((u) => ({ value: u, label: u }))" />
    <p class="hint">For lengths on the plan and in the panels, also where you type them in. Areas stay in m², and cable lengths in m.</p>
    <h3>Drawing walls</h3>
    <SliderField v-model="snapDistance" label="Snap distance" unit="px" :min="0" :max="PREF_MAX.snapDistance" hint="How close, on screen, a wall point must be to a point, a wall, or a level or plumb line before it snaps. 0 turns this off. Hold Shift while dragging to skip level and plumb lines." />
    <label class="check"><input v-model="align" type="checkbox" /><span>Line up with other walls <kbd>A</kbd><small>A pink line shows which point it lines up with. Hold Shift while dragging to skip it.</small></span></label>
    <SliderField v-model="alignDistance" label="Line-up distance" unit="px" :min="0" :max="PREF_MAX.alignDistance" :disabled="!align" hint="How close, on screen, a dragged point must be to the height or the upright line of a point on another wall, however far away." />
    <h3>Cables</h3>
    <SliderField v-model="cableGap" label="Gap between parallel cables" unit="px" :min="0" :max="PREF_MAX.cableGap" hint="Stays the same at every zoom. At 0 they touch, but never overlap." />
    <p class="hint">These settings are saved in this browser.</p>
    <template #action><button class="btn primary">Save</button></template>
  </AppDialog>
</template>
