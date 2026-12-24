<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Area } from '../lib/areas';
import type { CeilingSheet, CeilingStep } from '../lib/ceilings';
import type { Surface } from '../lib/tiles';
import type { Face } from '../lib/walls/faces';
import { useEditor } from '../stores/editor';
import type { Look, Texture } from '../types';
import ColorChoice from './ColorChoice.vue';
import LengthInput from './LengthInput.vue';
import TileSettings from './TileSettings.vue';
import TextureDialog from './TextureDialog.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import IconButton from './ui/IconButton.vue';
import SelectField from './ui/SelectField.vue';

/** The color or texture of the selected wall face, of the floor of the selected area, of the selected part of the ceiling, or of an upright face of it: one of the four is given. */
const props = defineProps<{ face?: Face; area?: Area; ceiling?: CeilingSheet; side?: CeilingStep }>();
const ed = useEditor();
type Placed = NonNullable<Look['texture']>;

/** What is on the walls, on the floors of the areas, or on the ceiling. */
const finishes = computed((): Map<string, Look> => (props.area ? ed.flooringOf(ed.floor!) : props.ceiling ? ed.ceilingLooksOf(ed.floor!) : ed.finishesOf(ed.floor!)));
const finish = computed((): Look | undefined => props.side ? props.side.own : finishes.value.get((props.area ?? props.ceiling ?? props.face!).key));
const kind = computed(() => (finish.value?.texture ? 'texture' : finish.value?.color ? 'color' : 'none'));
const KINDS: { value: 'none' | 'color' | 'texture'; label: string }[] = [
  { value: 'none', label: props.side ? 'Same as ceiling' : 'None' },
  { value: 'color', label: 'Color' },
  { value: 'texture', label: 'Texture' },
];
const choosing = ref(false);
const paint = (look: Look | null) => (props.side ? ed.setSideLook([props.side], look) : props.area ? ed.setFlooring([props.area], look) : props.ceiling ? ed.setCeilingLook([props.ceiling], look) : ed.setFinish([props.face!], look));
function setKind(k: 'none' | 'color' | 'texture') {
  if (k === kind.value) return;
  if (k === 'none') paint(null);
  else if (k === 'color') paint({ color: ed.colors[0] ?? '#e6dfd1' });
  else choosing.value = true;
}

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

const surface = computed((): Surface | undefined => {
  if (props.face) return { face: props.face };
  if (props.ceiling) return { ceiling: props.ceiling };
  if (props.side) return { side: props.side };
  const ground = ed.groundsIn(ed.floor!).find((g) => g.area.key === props.area!.key);
  return ground && { ground };
});
const around = computed(() => (props.face ? ed.facesOf(ed.floor!).filter((f) => f.area?.key === props.face!.area?.key) : []));
const others = computed(() => (props.area ? ed.areas.filter((a) => !a.shaft) : props.ceiling ? ed.ceilings.filter((c) => !c.shaft) : around.value));
/** The upright faces of the same part. */
const sides = computed(() => ed.ceilings.find((c) => c.key === props.side?.part)?.steps ?? []);
/** Without a finish here, there may be nothing to remove from the others. */
const canSpread = computed(() => props.side ? sides.value.length > 1 && (kind.value !== 'none' || sides.value.some((s) => s.own)) : others.value.length > 1 && (kind.value !== 'none' || others.value.some((x) => finishes.value.has(x.key))));
const everywhere = computed(() => (props.side ? 'all vertical faces of this ceiling' : props.area ? 'all rooms on this floor' : props.ceiling ? 'all ceilings on this floor' : props.face!.area ? 'the whole room' : 'all outside walls'));
function paintAround() {
  const { color, texture: t } = finish.value ?? {};
  const look = color || t ? { color, texture: t } : null;
  if (props.side) ed.setSideLook(sides.value, look);
  else if (props.area) ed.setFlooring(ed.areas, look);
  else if (props.ceiling) ed.setCeilingLook(ed.ceilings, look);
  else ed.setFinish(around.value, look);
}
</script>

<template>
  <fieldset class="edits" :disabled="ed.readOnly">
    <h3>{{ area ? 'Floor finish' : 'Finish' }}</h3>
    <ChoiceGroup label="Finish" :options="KINDS" :model-value="kind" @update:model-value="setKind" />
    <ColorChoice v-if="kind === 'color'" :color="finish!.color!" @choose="(color) => paint({ color })" />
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
      <SelectField label="Starts in" :options="CORNERS" :model-value="texture.corner" :disabled="ed.readOnly" :hint="area ? 'As seen from above, as on the plan' : ceiling ? 'As seen from below, with the top of the plan up' : side ? 'As seen from in front of the face' : 'As seen from in front of the wall'" @update:model-value="place({ corner: $event })" />
      <div class="texture-shift">
        <LengthInput label="Shift right" :value="texture.x" @change="(m) => place({ x: m ?? 0 })" />
        <LengthInput label="Shift up" :value="texture.y" @change="(m) => place({ y: m ?? 0 })" />
      </div>
      <TileSettings v-if="picture && surface" :surface="surface" :finish="finish!" :picture="picture" @pattern="place({ pattern: $event })" />
    </template>
    <div v-if="canSpread" class="buttons"><button type="button" class="btn small" @click="paintAround">{{ kind === 'none' ? 'Remove from' : 'Apply to' }} {{ everywhere }}</button></div>
  </fieldset>
  <TextureDialog v-if="choosing" :current="texture?.asset" @close="choosing = false" @use="use" />
</template>
