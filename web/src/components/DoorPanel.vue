<script setup lang="ts">
import { computed, ref } from 'vue';
import { DOOR_MATERIALS, DOOR_OPENS, DOOR_PRESETS, DOOR_RANGE, HANDLES, LEAF_STYLES, LEAST_FIXED, PLAIN_DOOR, doorProblem, doorShape, doorTypeOf, isHanded, isMirrored, newDoor, slideProblem, swings, type DoorPreset } from '../lib/doors';
import { isWide, lookFrom } from '../lib/openingTypes';
import { lengthText } from '../lib/units';
import { openingArch, openingHeight, placeOpenings } from '../lib/walls/openings';
import { effectiveScale } from '../lib/wiring';
import { GLASS } from '../lib/windows';
import { useEditor } from '../stores/editor';
import type { DoorHandle, DoorMaterial, DoorOpens, DoorType, LeafStyle, Opening } from '../types';
import ColorChoice from './ColorChoice.vue';
import DoorPicture from './DoorPicture.vue';
import LengthInput from './LengthInput.vue';
import TypeName from './TypeName.vue';
import TypePicker from './TypePicker.vue';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import SelectField from './ui/SelectField.vue';

/** What a door looks like and how it opens: its type, seen from the front, and all that can be chosen for it. */
const props = defineProps<{ door: Opening }>();
const ed = useEditor();
const scale = computed(() => effectiveScale(ed.floor!));
const type = computed(() => doorTypeOf(props.door, ed.doorTypes));
const width = computed(() => type.value?.width ?? props.door.width * scale.value);
const height = computed(() => openingHeight(props.door));
const rise = computed(() => openingArch(props.door, width.value, height.value));
/** Without a type, what the first change starts from, in the color that it is drawn in until then. */
const look = computed(() => type.value ?? ({ ...lookFrom(props.door, width.value), ...PLAIN_DOOR } as DoorType));
const shape = computed(() => doorShape(look.value, width.value, height.value, rise.value));
const change = (patch: Partial<Omit<DoorType, 'id'>>) => ed.changeType(props.door.id, patch);
const mirrored = computed(() => isMirrored(props.door));
const flip = (key: 'flipSide' | 'flipHinge') => ed.updateOpening(props.door.id, { [key]: !props.door[key] });
const len = (m: number) => lengthText(m, ed.prefs.units);

const back = ref(false);
const turns = computed(() => swings(look.value.opens));
const sides = computed(() => [{ value: false, label: turns.value ? 'Opening side' : 'Front' }, { value: true, label: turns.value ? 'Other side' : 'Back' }]);
const placed = computed(() => placeOpenings([props.door], ed.design!.walls)[0]);
const problems = computed(() => [doorProblem(look.value, shape.value), placed.value && slideProblem(placed.value, look.value, ed.design!, scale.value)].filter((x): x is string => !!x));
const optionsOf = <T extends string>(labels: Record<T, string>) => (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
const opensOptions = optionsOf<DoorOpens>(DOOR_OPENS);
const styleOptions = optionsOf<LeafStyle>(LEAF_STYLES);
const handleOptions = optionsOf<DoorHandle>(HANDLES);
const glassOptions = (['clear', 'frosted', 'tinted'] as const).map((value) => ({ value, label: GLASS[value] }));
const materialOptions = (Object.keys(DOOR_MATERIALS) as DoorMaterial[]).map((value) => ({ value, label: DOOR_MATERIALS[value].label }));
const hasLeaf = computed(() => look.value.opens !== 'passage');
const isGlass = computed(() => look.value.material === 'glass');
const hasGlass = computed(() => shape.value.fixed.length > 0 || shape.value.leaves.some((l) => l.panes.some((p) => p.glass)));

function choose({ look: patch, width: [least, most], height: high }: DoorPreset) {
  change({ ...patch, width: Math.min(most, Math.max(least, width.value)), ...(high && { height: Math.max(high, height.value) }) });
}
const isPreset = (p: DoorPreset) => !!type.value && Object.entries(p.look).every(([key, value]) => (type.value as unknown as Record<string, unknown>)[key] === value);
/** Its colors come along, unless others were chosen. */
function setMaterial(material: DoorMaterial) {
  const now = type.value ?? newDoor();
  const [from, to] = [DOOR_MATERIALS[now.material].color, DOOR_MATERIALS[material].color];
  const colors = (['inside', 'outside', 'frameInside', 'frameOutside'] as const).filter((key) => now[key] === from).map((key) => [key, to]);
  change({ material, ...Object.fromEntries(colors) });
}
function setLength(key: keyof typeof DOOR_RANGE, m: number | null) {
  if (m !== null && m >= DOOR_RANGE[key][0] && m <= DOOR_RANGE[key][1]) change({ [key]: m });
}
/** 0 or nothing takes it away. */
const setFixed = (key: 'hingeSide' | 'handleSide' | 'top', m: number | null) => change({ [key]: m ? Math.max(LEAST_FIXED, m) : undefined });
const sideLabels = computed(() => (look.value.opens === 'hinged' || look.value.opens === 'uneven' ? ['Panel, hinge side', 'Panel, handle side'] : mirrored.value ? ['Panel right', 'Panel left'] : ['Panel left', 'Panel right']));
const TOPS = [{ value: false, label: 'Straight' }, { value: true, label: 'Arched' }];
const COLORS = computed(() => [
  ...(hasLeaf.value && !isGlass.value ? ([['inside', turns.value ? 'Leaf, opening side' : 'Leaf, front'], ['outside', turns.value ? 'Leaf, other side' : 'Leaf, back']] as const) : []),
  ...([['frameInside', turns.value ? 'Frame, opening side' : 'Frame, front'], ['frameOutside', turns.value ? 'Frame, other side' : 'Frame, back']] as const),
]);
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
</script>

<template>
  <TypePicker v-if="!ed.readOnly" kind="door" :opening="door" />
  <div v-if="!ed.readOnly" class="presets doors" role="group" aria-label="Doors to start from">
    <button v-for="p in DOOR_PRESETS" :key="p.id" type="button" :title="p.label" :aria-label="p.label" :aria-pressed="isPreset(p)" @click="choose(p)">
      <DoorPicture :look="{ ...look, ...p.look, trim: 0.05, frame: 0.06 }" :width="p.width[0] === 0.6 ? 1 : 1.6" :height="2.1" :mirrored="mirrored" :room="[30, 36]" />
    </button>
  </div>

  <div class="window-view">
    <DoorPicture :look="look" :width="width" :height="height" :arch="rise" :mirrored="mirrored" :back="back" sizes />
    <ChoiceGroup v-if="!ed.readOnly" v-model="back" label="Seen" :options="sides" />
  </div>
  <AppAlert v-for="p in problems" :key="p" tone="warning">{{ p }}</AppAlert>
  <template v-if="!ed.readOnly">
    <div v-if="hasLeaf || isHanded(look)" class="buttons" role="group" aria-label="Of this door only">
      <button v-if="turns || look.opens === 'slide' || look.opens.startsWith('fold')" type="button" class="btn small" @click="flip('flipSide')">{{ turns ? 'Open to the other side' : 'Other side of the wall' }}</button>
      <button v-if="type ? isHanded(look) : !isWide(width)" type="button" class="btn small" @click="flip('flipHinge')">{{ turns ? 'Hinge at the other end' : 'Other way round' }}</button>
    </div>

    <h3>Door</h3>
    <SelectField label="Opens" :options="opensOptions" :model-value="look.opens" @update:model-value="change({ opens: $event })" />
    <SelectField label="Material" :options="materialOptions" :model-value="look.material" @update:model-value="setMaterial" />
    <SelectField v-if="hasLeaf && !isGlass" label="Leaf" :options="styleOptions" :model-value="look.style" @update:model-value="change({ style: $event })" />
    <SelectField v-if="hasGlass" label="Glass" :options="glassOptions" :model-value="look.glass" @update:model-value="change({ glass: $event })" />
    <SelectField v-if="hasLeaf" label="Handle" :options="handleOptions" :model-value="look.handle" @update:model-value="change({ handle: $event })" />

    <h3>Size</h3>
    <TypeName v-if="type" kind="door" :opening="door.id" :type="type" />
    <div class="two">
      <LengthInput label="Width" title="Of the opening in the wall" :value="width" :min="DOOR_RANGE.width[0]" :max="DOOR_RANGE.width[1]" :step="0.05" @change="setLength('width', $event)" />
      <LengthInput label="Height" title="Of the opening in the wall" :value="height" :min="DOOR_RANGE.height[0]" :max="DOOR_RANGE.height[1]" :step="0.05" @change="setLength('height', $event)" />
      <LengthInput label="Frame" title="Width of the frame. 0 for none" :value="look.frame" :min="DOOR_RANGE.frame[0]" :max="DOOR_RANGE.frame[1]" :step="0.01" @change="setLength('frame', $event)" />
      <LengthInput label="Trim" title="Width of the trim on the wall around it. 0 for none" :value="look.trim ?? 0" :min="DOOR_RANGE.trim[0]" :max="DOOR_RANGE.trim[1]" :step="0.01" @change="setLength('trim', $event)" />
      <LengthInput :label="sideLabels[0]" title="Fixed, beside the leaf. 0 for none" :value="look.hingeSide ?? 0" :min="0" :max="3" :step="0.05" @change="setFixed('hingeSide', $event)" />
      <LengthInput :label="sideLabels[1]" title="Fixed, beside the leaf. 0 for none" :value="look.handleSide ?? 0" :min="0" :max="3" :step="0.05" @change="setFixed('handleSide', $event)" />
      <LengthInput label="Light above" title="Height of fixed glass above the leaf. 0 for none" :value="look.top ?? 0" :min="0" :max="2" :step="0.05" @change="setFixed('top', $event)" />
    </div>
    <ChoiceGroup caption label="Top" :options="TOPS" :model-value="rise > 0" @update:model-value="change({ arch: $event ? Math.min(width / 2, height / 4) : undefined })" />
    <LengthInput v-if="rise" label="Height of the arch" title="From the ends of the top to its middle. Half the width makes a half circle" :value="rise" :min="0.01" :max="Math.min(width / 2, height - 0.05)" :step="0.05" @change="(m) => m && m > 0 && change({ arch: Math.min(m, width / 2, height - 0.05) })" />
    <label class="check"><input type="checkbox" :checked="!!look.threshold" @change="change({ threshold: checked($event) || undefined })" /><span>Threshold</span></label>

    <h3>Colors</h3>
    <div v-for="[key, label] in COLORS" :key="key" class="window-colour"><div class="part-name">{{ label }}</div><ColorChoice :color="look[key]" @choose="change({ [key]: $event })" /></div>
    <h3>In the wall</h3>
  </template>
  <dl class="values">
    <div v-if="ed.readOnly && type"><dt>Type</dt><dd>{{ type.name }}</dd></div>
    <div v-if="ed.readOnly"><dt>Opens</dt><dd>{{ DOOR_OPENS[look.opens] }}</dd></div>
    <div v-if="hasLeaf"><dt>{{ shape.leaves.length > 1 ? 'Leaves' : 'Leaf' }}</dt><dd>{{ [...new Set(shape.leaves.map((l) => len(l.box.x2 - l.box.x1)))].join(' + ') }}</dd></div>
  </dl>
</template>
