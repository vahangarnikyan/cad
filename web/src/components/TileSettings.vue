<script setup lang="ts">
import { computed } from 'vue';
import { JOINT_COLOR, MAX_JOINT, TILE_DEFAULTS, materialsOf, tileSize } from '../lib/tiles';
import { lengthText } from '../lib/units';
import type { Face } from '../lib/walls/faces';
import { useEditor } from '../stores/editor';
import type { Finish, Texture, TileSetup } from '../types';
import CountField from './ui/CountField.vue';
import TextField from './ui/TextField.vue';

/** Whether a texture is made of tiles, and how many of them this wall takes. The settings are for every wall with the texture. */
const props = defineProps<{ face: Face; finish: Finish; picture: Texture }>();
const ed = useEditor();
const setup = computed(() => ed.project!.settings.tiles?.[props.picture.id]);
const set = (patch: Partial<TileSetup>) => ed.setTiles(props.picture.id, { ...(setup.value ?? TILE_DEFAULTS), ...patch });
const ratio = computed(() => props.picture.height / props.picture.width);
const size = computed(() => setup.value && tileSize(props.finish.texture!.width, ratio.value, setup.value));
const count = computed(() => materialsOf([{ floor: ed.floor!, face: props.face, finish: props.finish }], ed.project!.settings.tiles, () => ratio.value)[0]?.count);
const about = computed(() => (ed.floor!.scale ? '' : '≈ '));
const len = (m: number) => lengthText(m, ed.prefs.units);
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
  <label class="check"><input type="checkbox" :checked="!!setup" @change="(e) => ((e.target as HTMLInputElement).checked ? set({}) : ed.setTiles(picture.id, null))" /><span>Made of tiles<small>For every wall with this texture</small></span></label>
  <template v-if="setup && size">
    <div class="texture-shift">
      <CountField label="Tiles across" :model-value="setup.across" :min="1" :max="100" @update:model-value="$event && set({ across: $event })" />
      <CountField label="Tiles down" :model-value="setup.down" :min="1" :max="100" @update:model-value="$event && set({ down: $event })" />
    </div>
    <p class="hint">In one picture. One tile is {{ len(size.w) }} × {{ len(size.h) }}{{ joint ? ', without joints' : '' }}.</p>
    <TextField label="Distance between tiles" type="number" min="0" :max="MAX_JOINT * 1000" step="0.5" unit="mm" hint="0 when the picture already shows the joints" :value="joint" @change="setJoint" />
    <label v-if="joint" class="colour"><input type="color" :value="setup.jointColor ?? JOINT_COLOR" @change="(e) => set({ jointColor: (e.target as HTMLInputElement).value })" />Joint color</label>
    <div class="texture-shift">
      <TextField label="Tiles per box" type="number" min="1" max="1000" placeholder="Not set" raised :value="setup.perBox ?? ''" @change="(e: Event) => typed(e, 1, 1000, null, (perBox) => set({ perBox }))" />
      <TextField label="Reserve" type="number" min="0" max="100" unit="%" :value="setup.reserve" @change="(e: Event) => typed(e, 0, 100, 0, (n) => set({ reserve: n ?? 0 }))" />
    </div>
    <label class="check"><input type="checkbox" :checked="setup.turning" @change="(e) => set({ turning: (e.target as HTMLInputElement).checked })" /><span>Cut pieces may be turned<small>For tiles without a pattern</small></span></label>
    <dl v-if="count" class="values">
      <div><dt>Whole tiles</dt><dd>{{ about }}{{ count.whole }}</dd></div>
      <div><dt>Cut pieces</dt><dd>{{ about }}{{ count.cut }}</dd></div>
      <div title="For this wall alone, without the reserve. Together with other walls it can be less"><dt>Tiles needed</dt><dd>{{ about }}{{ count.tiles }}</dd></div>
    </dl>
    <p v-else class="hint">Tiles smaller than {{ len(0.02) }} are not counted: they come on sheets. Count a sheet as one tile.</p>
  </template>
</template>
