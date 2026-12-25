<script setup lang="ts">
import { computed } from 'vue';
import { STAIR_RANGE, STAIR_SHAPES, countOf, leastCount, stairHeight, turnAt } from '../lib/stairs';
import { lengthText, smallText } from '../lib/units';
import { useEditor } from '../stores/editor';
import type { Stair } from '../types';
import ColorChoice from './ColorChoice.vue';
import LengthInput from './LengthInput.vue';
import StairPicture from './StairPicture.vue';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import CountField from './ui/CountField.vue';
import SelectField from './ui/SelectField.vue';

/** What can be chosen for a stair, with a picture of it. For the tool, before there is one, just as well. */
const props = defineProps<{ stair: Omit<Stair, 'id' | 'x' | 'y'>; problems?: string[] }>();
const emit = defineEmits<{ change: [patch: Partial<Stair>] }>();
const ed = useEditor();
const height = computed(() => stairHeight(ed.project!, ed.floor!));
const len = (m: number) => lengthText(m, ed.prefs.units);
const count = computed(() => countOf(props.stair, height.value));
const turn = computed(() => turnAt(props.stair, height.value));

const SHAPES = (Object.keys(STAIR_SHAPES) as Stair['shape'][]).map((value) => ({ value, label: STAIR_SHAPES[value] }));
const TURNS = [{ value: true, label: 'Left' }, { value: false, label: 'Right' }];
const BUILDS = [{ value: 'solid' as const, label: 'Concrete' }, { value: 'beams' as const, label: 'Side beams' }];
const STEPS = [{ value: false, label: 'Closed' }, { value: true, label: 'Open' }];
const RAILINGS = [{ value: 'both' as const, label: 'On both sides' }, { value: 'left' as const, label: 'Left, going up' }, { value: 'right' as const, label: 'Right, going up' }, { value: 'none' as const, label: 'None' }];
const COLORS = computed(() => [['color', 'Steps'], ['bodyColor', props.stair.build === 'solid' ? 'Concrete' : 'Beams'], ['railColor', 'Railing']] as const);
/** The steps before the turn go along with the shape and the count. */
const setCount = (n: number | '') => n !== '' && n >= leastCount(props.stair.shape) && n <= 60 && emit('change', { count: n, before: undefined });
function setLength(key: keyof typeof STAIR_RANGE, m: number | null) {
  if (m !== null && m >= STAIR_RANGE[key][0] && m <= STAIR_RANGE[key][1]) emit('change', { [key]: m });
}
</script>

<template>
  <div class="window-view"><StairPicture :stair="stair" :height="height" /></div>
  <AppAlert v-for="p in problems" :key="p" tone="warning">{{ p }}</AppAlert>
  <template v-if="!ed.readOnly">
    <SelectField label="Shape" :options="SHAPES" :model-value="stair.shape" @update:model-value="emit('change', { shape: $event, before: undefined })" />
    <ChoiceGroup v-if="stair.shape !== 'straight'" caption label="Turns to the" :options="TURNS" :model-value="!!stair.flip" @update:model-value="emit('change', { flip: $event || undefined })" />
    <div class="two">
      <LengthInput label="Width" :value="stair.width" :min="STAIR_RANGE.width[0]" :max="STAIR_RANGE.width[1]" :step="0.05" @change="setLength('width', $event)" />
      <LengthInput label="Step depth" :title="stair.shape === 'spiral' ? 'Where one walks, at two thirds of the width' : 'From the front of one step to the front of the next'" :value="stair.going" :min="STAIR_RANGE.going[0]" :max="STAIR_RANGE.going[1]" :step="0.01" @change="setLength('going', $event)" />
    </div>
    <CountField label="Steps" :model-value="count" :min="leastCount(stair.shape)" :max="60" @update:model-value="setCount" />
    <CountField v-if="turn" label="Steps before the turn" :model-value="turn.at" :min="1" :max="turn.most" @update:model-value="(n) => { if (n >= 1 && n <= turn!.most) emit('change', { before: n }); }" />
    <div v-if="stair.count" class="buttons"><button type="button" class="btn small" @click="emit('change', { count: undefined, before: undefined })">Choose the number of steps for me</button></div>
  </template>
  <dl class="values">
    <div v-if="ed.readOnly"><dt>Shape</dt><dd>{{ STAIR_SHAPES[stair.shape] }}</dd></div>
    <div v-if="ed.readOnly"><dt>Width</dt><dd>{{ len(stair.width) }}</dd></div>
    <div v-if="ed.readOnly"><dt>Steps</dt><dd>{{ count }}</dd></div>
    <div><dt>Height of a step</dt><dd>{{ smallText(height / count, ed.prefs.units) }}</dd></div>
    <div><dt>From floor to floor</dt><dd>{{ len(height) }}</dd></div>
  </dl>
  <template v-if="!ed.readOnly">
    <h3>Look</h3>
    <ChoiceGroup caption label="Built" :options="BUILDS" :model-value="stair.build" @update:model-value="emit('change', { build: $event, open: undefined })" />
    <ChoiceGroup v-if="stair.build === 'beams'" caption label="Between the steps" :options="STEPS" :model-value="!!stair.open" @update:model-value="emit('change', { open: $event || undefined })" />
    <SelectField label="Railing" :options="RAILINGS" :model-value="stair.railing" @update:model-value="emit('change', { railing: $event })" />
    <div v-for="[key, label] in COLORS" :key="key" class="window-colour"><div class="part-name">{{ label }}</div><ColorChoice :color="stair[key]" @choose="emit('change', { [key]: $event })" /></div>
  </template>
</template>
