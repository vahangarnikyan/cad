<script setup lang="ts">
import { computed } from 'vue';
import { JOINT_COLOR, MAX_JOINT, TILE_DEFAULTS, materialsOf, tileSize, type Surface } from '../lib/tiles';
import { MAX_PARTS, SMALLEST, canCount, newSeed, type Pattern } from '../lib/patterns';
import { lengthText } from '../lib/units';
import { useEditor } from '../stores/editor';
import type { Look, Texture, TileSetup } from '../types';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import CountField from './ui/CountField.vue';
import TextField from './ui/TextField.vue';

/** Whether a texture is made of tiles, and how many of them this wall, floor or ceiling takes. The pattern is for this one alone, the other settings for everything with the texture. */
const props = defineProps<{ surface: Surface; finish: Look; picture: Texture }>();
const emit = defineEmits<{ pattern: [pattern: Pattern | undefined] }>();
const ed = useEditor();
const setup = computed(() => ed.project!.settings.tiles?.[props.picture.id]);
const set = (patch: Partial<TileSetup>) => ed.setTiles(props.picture.id, { ...(setup.value ?? TILE_DEFAULTS), ...patch });
const ratio = computed(() => props.picture.height / props.picture.width);
const size = computed(() => setup.value && tileSize(props.finish.texture!.width, ratio.value, setup.value));
const count = computed(() => materialsOf([{ floor: ed.floor!, ...props.surface, finish: props.finish }], ed.project!.settings.tiles, () => ratio.value)[0]?.count);
const about = computed(() => (ed.floor!.scale ? '' : '≈ '));
const len = (m: number) => lengthText(m, ed.prefs.units);
const pattern = computed(() => props.finish.texture!.pattern);
const PATTERNS = [
  { value: 'grid' as const, label: 'Side by side' },
  { value: 'shift' as const, label: 'Shifted' },
  { value: 'random' as const, label: 'Random' },
];
const DIRECTIONS = [
  { value: 'x' as const, label: 'Horizontal' },
  { value: 'y' as const, label: 'Vertical' },
];
function setPattern(kind: 'grid' | Pattern['kind']) {
  if (kind === 'grid') return emit('pattern', undefined);
  emit('pattern', { kind, along: pattern.value?.along ?? 'x', ...(kind === 'shift' ? { parts: 2 } : { seed: newSeed() }) });
}
/** While typing, the number can be out of range. */
const setParts = (parts: number) => parts >= 2 && parts <= MAX_PARTS && parts !== (pattern.value!.parts ?? 2) && emit('pattern', { ...pattern.value!, parts: Math.round(parts) });
/** Joints are given in millimeters everywhere, and half ones exist. */
const joint = computed(() => +((setup.value?.joint ?? 0) * 1000).toFixed(1));
function setJoint(e: Event) {
  const field = e.target as HTMLInputElement;
  const mm = Math.min(MAX_JOINT * 1000, Math.max(0, Math.round((Number(field.value) || 0) * 10) / 10));
  field.value = String(mm);
  set({ joint: mm / 1000 });
}
/** Puts what it became in the field, also when that is the same as before. */
function typed(e: Event, min: number, max: number, empty: number | null, save: (n: number | null) => void) {
  const field = e.target as HTMLInputElement;
  const n = field.value.trim() === '' ? empty : Math.min(max, Math.max(min, Math.round(Number(field.value)) || min));
  field.value = String(n ?? '');
  save(n);
}
</script>

<template>
  <label class="check"><input type="checkbox" :checked="!!setup" @change="(e) => ((e.target as HTMLInputElement).checked ? set({}) : ed.setTiles(picture.id, null))" /><span>Made of tiles<small>For all walls, floors and ceilings with this texture</small></span></label>
  <template v-if="setup && size">
    <div class="texture-shift">
      <CountField label="Tiles across" :model-value="setup.across" :min="1" :max="100" @update:model-value="$event && set({ across: $event })" />
      <CountField label="Tiles down" :model-value="setup.down" :min="1" :max="100" @update:model-value="$event && set({ down: $event })" />
    </div>
    <p class="hint">In one picture. One tile is {{ len(size.w) }} × {{ len(size.h) }}{{ joint ? ', without joints' : '' }}.</p>
    <TextField label="Distance between tiles" type="number" min="0" :max="MAX_JOINT * 1000" step="0.5" unit="mm" hint="0 when the picture already shows the joints" :value="joint" @change="setJoint" />
    <label v-if="joint" class="colour"><input type="color" :value="setup.jointColor ?? JOINT_COLOR" @change="(e) => set({ jointColor: (e.target as HTMLInputElement).value })" />Joint color</label>
    <template v-if="canCount(size)">
      <ChoiceGroup caption label="Pattern" :options="PATTERNS" :model-value="pattern?.kind ?? 'grid'" @update:model-value="setPattern" />
      <template v-if="pattern">
        <ChoiceGroup caption label="Tiles move" :options="DIRECTIONS" :model-value="pattern.along" @update:model-value="emit('pattern', { ...pattern!, along: $event })" />
        <template v-if="pattern.kind === 'shift'">
          <CountField label="Shift: 1 tile divided by" :model-value="pattern.parts ?? 2" :min="2" :max="MAX_PARTS" @update:model-value="setParts" />
          <p class="hint">Each {{ pattern.along === 'x' ? 'row' : 'column' }} moves by 1/{{ pattern.parts ?? 2 }} of a tile more than the one before.</p>
        </template>
        <div v-else class="buttons"><button type="button" class="btn small" @click="emit('pattern', { ...pattern!, seed: newSeed() })">Mix again</button></div>
      </template>
    </template>
    <div class="texture-shift">
      <TextField label="Tiles per box" type="number" min="1" max="1000" placeholder="Not set" raised :value="setup.perBox ?? ''" @change="(e: Event) => typed(e, 1, 1000, null, (perBox) => set({ perBox }))" />
      <TextField label="Reserve" type="number" min="0" max="100" unit="%" :value="setup.reserve" @change="(e: Event) => typed(e, 0, 100, 0, (n) => set({ reserve: n ?? 0 }))" />
    </div>
    <label class="check"><input type="checkbox" :checked="setup.turning" @change="(e) => set({ turning: (e.target as HTMLInputElement).checked })" /><span>Cut pieces may be turned<small>For tiles without a pattern</small></span></label>
    <dl v-if="count" class="values">
      <div><dt>Whole tiles</dt><dd>{{ about }}{{ count.whole }}</dd></div>
      <div><dt>Cut pieces</dt><dd>{{ about }}{{ count.cut }}</dd></div>
      <div title="For this one alone, without the reserve. Together with others it can be less"><dt>Tiles needed</dt><dd>{{ about }}{{ count.tiles }}</dd></div>
    </dl>
    <p v-else class="hint">Tiles smaller than {{ len(SMALLEST) }} are not counted or shifted: they come on sheets. Count a sheet as one tile.</p>
  </template>
</template>
