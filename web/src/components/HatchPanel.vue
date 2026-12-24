<script setup lang="ts">
import { computed } from 'vue';
import { HATCH_SIZE, type Hatch } from '../lib/hatches';
import { byId, elementName } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import ColorChoice from './ColorChoice.vue';
import LengthInput from './LengthInput.vue';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';

/** An access door: its size and color. They are kept with its boxes. */
const props = defineProps<{ hatch: Hatch }>();
const ed = useEditor();
const design = computed(() => ed.design!);
const id = computed(() => props.hatch.boxes[0]);
/** The boxes behind it. */
const boxes = computed(() => props.hatch.boxes.flatMap((x) => byId(design.value, x) ?? []));
const names = computed(() => boxes.value.map((b) => elementName(design.value, b)).join(', '));
const isSet = computed(() => boxes.value.some((b) => b.hatch));
/** null: automatic again. */
function setSize(patch: { width?: number; depth?: number } | null) {
  const door = props.hatch;
  const fit = (m: number) => Math.min(HATCH_SIZE.most, Math.max(HATCH_SIZE.least, m));
  const { width, depth } = { ...door, ...patch };
  ed.mutate((d) => {
    for (const x of d.elements) if (door.boxes.includes(x.id)) delete x.hatch;
    const owner = byId(d, door.boxes[0]);
    if (patch && owner) owner.hatch = { width: fit(width), depth: fit(depth) };
  });
}

const FINISHES = [
  { value: 'ceiling' as const, label: 'Same as ceiling' },
  { value: 'color' as const, label: 'Color' },
];
const WHITE = '#ffffff';
const all = computed(() => ed.hatchesOf(ed.floor!));
const canSpread = computed(() => all.value.some((h) => h.color !== props.hatch.color));
</script>

<template>
  <h3>Access door</h3>
  <div class="two">
    <LengthInput :key="`${id} door width`" label="Width" title="Along the wall" :value="hatch.width" :min="HATCH_SIZE.least" :max="HATCH_SIZE.most" :step="0.05" @change="(m) => m && setSize({ width: m })" />
    <LengthInput :key="`${id} door depth`" label="Depth" title="Out from the wall" :value="hatch.depth" :min="HATCH_SIZE.least" :max="HATCH_SIZE.most" :step="0.05" @change="(m) => m && setSize({ depth: m })" />
  </div>
  <AppAlert v-if="!hatch.fits" tone="warning">There is no room for this door here. Make it smaller, or move the box.</AppAlert>
  <p v-else-if="boxes.length > 1" class="hint">One door for {{ names }}. How close doors have to be to join is in 3 · Wiring, under Setup.</p>
  <p v-else class="hint">In the lowered ceiling below {{ names }}. It moves with the box.</p>
  <div v-if="isSet" class="buttons"><button type="button" class="btn small" @click="setSize(null)">Automatic size</button></div>
  <ChoiceGroup caption label="Door finish" :options="FINISHES" :model-value="hatch.color ? 'color' : 'ceiling'" @update:model-value="(k) => (k === 'color') !== !!hatch.color && ed.setHatchColor([hatch], k === 'color' ? WHITE : null)" />
  <ColorChoice v-if="hatch.color" :color="hatch.color" @choose="(c) => ed.setHatchColor([hatch], c)" />
  <div v-if="canSpread" class="buttons"><button type="button" class="btn small" @click="ed.setHatchColor(all, hatch.color ?? null)">Apply to all access doors on this floor</button></div>
</template>
