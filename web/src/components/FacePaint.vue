<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Face } from '../lib/walls/faces';
import { useEditor } from '../stores/editor';
import type { Finish, Texture } from '../types';
import LengthInput from './LengthInput.vue';
import TileSettings from './TileSettings.vue';
import TextureDialog from './TextureDialog.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import IconButton from './ui/IconButton.vue';
import SelectField from './ui/SelectField.vue';

/** The color or texture of the selected wall face. */
const props = defineProps<{ face: Face }>();
const ed = useEditor();
type Look = Pick<Finish, 'color' | 'texture'>;
type Placed = NonNullable<Finish['texture']>;

const finish = computed(() => ed.finishesOf(ed.floor!).get(props.face.key));
const kind = computed(() => (finish.value?.texture ? 'texture' : finish.value?.color ? 'color' : 'none'));
const KINDS: { value: 'none' | 'color' | 'texture'; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'color', label: 'Color' },
  { value: 'texture', label: 'Texture' },
];
const choosing = ref(false);
const paint = (look: Look | null) => ed.setFinish([props.face], look);
function setKind(k: 'none' | 'color' | 'texture') {
  if (k === kind.value) return;
  if (k === 'none') paint(null);
  else if (k === 'color') paint({ color: colors.value[0] ?? '#e6dfd1' });
  else choosing.value = true;
}

/** The colors on the walls of this project, the most used one first. */
const colors = computed(() => {
  const count = new Map<string, number>();
  for (const f of ed.project!.floors) for (const { color } of f.design.finishes ?? []) if (color) count.set(color, (count.get(color) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([color]) => color).slice(0, 12);
});

const texture = computed(() => finish.value?.texture);
const picture = computed(() => texture.value && ed.textures.get(texture.value.asset));
const place = (patch: Partial<Placed>) => texture.value && paint({ texture: { ...texture.value, ...patch } });
const setWidth = (m: number | null) => m && m > 0 && place({ width: Math.min(50, Math.max(0.01, Math.round(m * 1000) / 1000)) });
function use(t: Texture) {
  choosing.value = false;
  // Another texture goes in the same place, in its own size.
  const now: Omit<Placed, 'asset' | 'width'> = texture.value ?? { turn: 0, corner: 'bl', x: 0, y: 0 };
  paint({ texture: { ...now, asset: t.id, width: texture.value?.asset === t.id ? texture.value.width : t.tile_width } });
}
const TURNS = ([0, 90, 180, 270] as const).map((value) => ({ value, label: `${value}°` }));
const CORNERS: { value: Placed['corner']; label: string }[] = [
  { value: 'bl', label: 'Bottom left' },
  { value: 'tl', label: 'Top left' },
  { value: 'tr', label: 'Top right' },
  { value: 'br', label: 'Bottom right' },
];

const around = computed(() => ed.facesOf(ed.floor!).filter((f) => f.area?.key === props.face.area?.key));
/** Without a finish on this wall, there may be nothing to remove from the others. */
const canSpread = computed(() => around.value.length > 1 && (kind.value !== 'none' || around.value.some((f) => ed.finishesOf(ed.floor!).has(f.key))));
function paintAround() {
  const { color, texture: t } = finish.value ?? {};
  ed.setFinish(around.value, color || t ? { color, texture: t } : null);
}
</script>

<template>
  <fieldset class="edits" :disabled="ed.readOnly">
    <h3>Finish</h3>
    <ChoiceGroup label="Finish" :options="KINDS" :model-value="kind" @update:model-value="setKind" />
    <template v-if="kind === 'color'">
      <label class="colour"><input type="color" :value="finish!.color" @change="(e) => paint({ color: (e.target as HTMLInputElement).value })" />{{ finish!.color }}</label>
      <div v-if="colors.length > 1 && !ed.readOnly" class="swatches" role="group" aria-label="Colors in this project">
        <button v-for="c in colors" :key="c" type="button" :style="{ background: c }" :aria-label="c" :aria-pressed="c === finish!.color" @click="paint({ color: c })"></button>
      </div>
    </template>
    <template v-else-if="texture">
      <div class="texture-now">
        <img v-if="picture" :src="`/uploads/${picture.file}`" alt="" />
        <span>{{ picture?.name ?? 'This texture is gone' }}</span>
        <button type="button" class="btn small" @click="choosing = true">Change</button>
      </div>
      <div class="texture-size">
        <LengthInput label="Width of one picture" :value="texture.width" :min="0.01" :max="50" @change="setWidth" />
        <div class="group">
          <IconButton icon="minus" label="Smaller" tip="up" @click="setWidth(texture.width / 1.1)" />
          <IconButton icon="plus" label="Larger" tip="up" @click="setWidth(texture.width * 1.1)" />
        </div>
      </div>
      <ChoiceGroup caption label="Turned" :options="TURNS" :model-value="texture.turn" @update:model-value="place({ turn: $event })" />
      <SelectField label="Starts in" :options="CORNERS" :model-value="texture.corner" :disabled="ed.readOnly" hint="As seen from in front of the wall" @update:model-value="place({ corner: $event })" />
      <div class="texture-shift">
        <LengthInput label="Shift right" :value="texture.x" @change="(m) => place({ x: m ?? 0 })" />
        <LengthInput label="Shift up" :value="texture.y" @change="(m) => place({ y: m ?? 0 })" />
      </div>
      <TileSettings v-if="picture" :face="face" :finish="finish!" :picture="picture" />
    </template>
    <div v-if="canSpread" class="buttons"><button type="button" class="btn small" @click="paintAround">{{ kind === 'none' ? 'Remove from' : 'Apply to' }} {{ face.area ? 'the whole room' : 'all outside walls' }}</button></div>
  </fieldset>
  <TextureDialog v-if="choosing" :current="texture?.asset" @close="choosing = false" @use="use" />
</template>
