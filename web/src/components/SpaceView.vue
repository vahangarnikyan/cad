<script setup lang="ts">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { groundFloor, linedUp, wiredDesign } from '../lib/risers';
import { spaceCables, type SpaceCable } from '../lib/space/cables';
import { elementSolids } from '../lib/space/elements';
import { floorOffset, type Prism, type Solid, type SpaceLayer } from '../lib/space/place';
import { slabPrisms } from '../lib/space/slabs';
import { openingSolids, wallPrisms } from '../lib/space/walls';
import { useEditor } from '../stores/editor';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import IconButton from './ui/IconButton.vue';

/** The building in 3D, to look at. Shapes come from lib/space in meters with z up; here, y is up and z is the plan's y. */
const ed = useEditor();
const canvas = ref<HTMLCanvasElement>();
const failed = ref(false);

// ---- what is shown
type Scope = 'all' | 'upTo' | 'one';
const scope = ref<Scope>('upTo');
const SCOPES: { value: Scope; label: string }[] = [
  { value: 'all', label: 'All floors' },
  { value: 'upTo', label: 'Up to this one' },
  { value: 'one', label: 'Only this one' },
];
const showWiring = computed(() => ed.mode === 'wiring');
/** Cables run along and in the walls: in Wiring, those start out see-through. */
const seeThrough = ref(showWiring.value);
watch(showWiring, (on) => (seeThrough.value = on));
const WALLS = [
  { value: false, label: 'Solid' },
  { value: true, label: 'See-through' },
];
const floors = computed(() => {
  const active = ed.floor!;
  return ed.project!.floors.filter((f) => scope.value === 'all' || f.id === active.id || (scope.value === 'upTo' && f.idx < active.idx));
});
const empty = computed(() => floors.value.every((f) => !f.design.walls.length && !(showWiring.value && f.design.elements.length)));
/** Floors that may be drawn in the wrong place. */
const loose = computed(() => {
  const ground = groundFloor(ed.project!);
  return floors.value.length > 1 ? floors.value.filter((f) => f.design.walls.length && !linedUp(f, ground)).map((f) => f.name) : [];
});

/** Per floor, its shapes in two parts that change apart from each other. */
interface Part {
  key: string;
  floor: string;
  prisms: { kind: 'wall' | 'slab'; list: Prism[] }[];
  solids: Solid[];
  cables: SpaceCable[];
}
const buildings = computed<Part[]>(() =>
  floors.value.map((f) => ({
    key: f.id + ':building',
    floor: f.id,
    prisms: [
      { kind: 'wall', list: wallPrisms(f) },
      { kind: 'slab', list: slabPrisms(ed.project!, f) },
    ],
    solids: openingSolids(f),
    cables: [],
  })),
);
const wirings = computed<Part[]>(() => {
  if (!showWiring.value) return [];
  return floors.value.map((f) => {
    const design = f.id === ed.activeFloorId ? ed.wired! : wiredDesign(ed.project!, f, ed.wiring);
    return {
      key: f.id + ':wiring',
      floor: f.id,
      prisms: [],
      solids: elementSolids(f, design, ed.wiring, ed.view.symbolScale, ed.project!.settings.slabThickness),
      cables: spaceCables(f, design, ed.wiring, ed.routesOf(f, design)),
    };
  });
});
const offsets = computed(() => new Map(floors.value.map((f) => [f.id, floorOffset(ed.project!, f)])));

// ---- the scene
const scene = new THREE.Scene();
const building = new THREE.Group();
scene.add(building);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7a80, 2));
/** Moves along with the camera, so that no side is ever dark. */
const lamp = new THREE.DirectionalLight(0xffffff, 1.6);
scene.add(lamp, lamp.target);

const materials = {
  wall: new THREE.MeshLambertMaterial({ color: '#b9c4c8' }),
  clearWall: new THREE.MeshLambertMaterial({ color: '#b9c4c8', transparent: true, opacity: 0.2, depthWrite: false }),
  slab: new THREE.MeshLambertMaterial({ color: '#66757b' }),
  solid: new THREE.MeshLambertMaterial(),
  glass: new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.35, depthWrite: false }),
};
/** Of size 1, for everything that only differs in size and place. */
const shapes = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
  disc: new THREE.CylinderGeometry(0.5, 0.5, 1, 24).rotateZ(Math.PI / 2),
  tube: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true),
  joint: new THREE.SphereGeometry(1, 8, 6),
};

function prismMesh(kind: 'wall' | 'slab', list: Prism[]) {
  const group = new THREE.Group();
  for (const { outline, from, to } of list) {
    const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, -p.y)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, from, 0);
    const mesh = new THREE.Mesh(geometry, materials[kind]);
    mesh.userData.own = true;
    group.add(mesh);
  }
  group.userData = { kind, layer: kind === 'wall' ? 'walls' : undefined };
  return group;
}

/** Many copies of one shape, each with its own place and color. */
function copies(shape: keyof typeof shapes, material: THREE.Material, layer: SpaceLayer, list: { matrix: THREE.Matrix4; color: string }[]) {
  const mesh = new THREE.InstancedMesh(shapes[shape], material, list.length);
  const color = new THREE.Color();
  list.forEach((x, i) => {
    mesh.setMatrixAt(i, x.matrix);
    mesh.setColorAt(i, color.set(x.color));
  });
  mesh.userData = { layer };
  return mesh;
}
function solidMeshes(solids: Solid[]) {
  const groups = new Map<string, Solid[]>();
  for (const s of solids) {
    const key = [s.layer, s.shape, !!s.glass].join();
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const up = new THREE.Vector3(0, 1, 0);
  return [...groups.values()].map((list) =>
    copies(
      list[0].shape,
      list[0].glass ? materials.glass : materials.solid,
      list[0].layer,
      list.map((s) => ({
        color: s.color,
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.z, s.y), new THREE.Quaternion().setFromAxisAngle(up, -s.angle), new THREE.Vector3(s.size[0], s.size[2], s.size[1])),
      })),
    ),
  );
}
function cableMeshes(cables: SpaceCable[]) {
  const tubes: { matrix: THREE.Matrix4; color: string }[] = [];
  const joints: typeof tubes = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (const { path, radius, color } of cables) {
    const pts = path.map((p) => new THREE.Vector3(p.x, p.z, p.y));
    pts.forEach((p, i) => {
      joints.push({ color, matrix: new THREE.Matrix4().makeScale(radius, radius, radius).setPosition(p) });
      const way = i ? p.clone().sub(pts[i - 1]) : null;
      const length = way?.length() ?? 0;
      if (!way || length < 1e-6) return;
      const turn = new THREE.Quaternion().setFromUnitVectors(up, way.divideScalar(length));
      tubes.push({ color, matrix: new THREE.Matrix4().compose(p.clone().add(pts[i - 1]).multiplyScalar(0.5), turn, new THREE.Vector3(radius, length, radius)) });
    });
  }
  return [copies('tube', materials.solid, 'wires', tubes), copies('joint', materials.solid, 'wires', joints)];
}

function dispose(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    else if (o instanceof THREE.Mesh && o.userData.own) o.geometry.dispose();
  });
}
/** What is in the scene, with what it was made from: a floor that did not change is left alone. */
const drawn = new Map<string, { made: string; group: THREE.Group }>();
function update() {
  const parts = [...buildings.value, ...wirings.value];
  const keep = new Set(parts.map((p) => p.key));
  for (const [key, { group }] of drawn) {
    if (keep.has(key)) continue;
    building.remove(group);
    dispose(group);
    drawn.delete(key);
  }
  for (const part of parts) {
    const made = JSON.stringify([part.prisms, part.solids, part.cables]);
    let known = drawn.get(part.key);
    if (known?.made !== made) {
      if (known) {
        building.remove(known.group);
        dispose(known.group);
      }
      const group = new THREE.Group();
      group.add(...part.prisms.map((p) => prismMesh(p.kind, p.list)), ...solidMeshes(part.solids));
      if (part.cables.length) group.add(...cableMeshes(part.cables));
      building.add(group);
      drawn.set(part.key, (known = { made, group }));
    }
    const at = offsets.value.get(part.floor)!;
    known.group.position.set(at.x, at.z, at.y);
  }
  dress();
}
/** Layers and see-through walls: nothing has to be built again for those. */
function dress() {
  for (const { group } of drawn.values()) {
    for (const o of group.children) {
      const { layer, kind } = o.userData as { layer?: SpaceLayer; kind?: string };
      if (layer) o.visible = ed.view[layer];
      if (kind === 'wall') for (const mesh of o.children) (mesh as THREE.Mesh).material = seeThrough.value ? materials.clearWall : materials.wall;
    }
  }
  redraw();
}

// ---- cameras
type Camera = 'perspective' | 'isometric' | 'top';
const CAMERAS: { value: Camera; label: string }[] = [
  { value: 'perspective', label: 'Perspective' },
  { value: 'isometric', label: 'Isometric' },
  { value: 'top', label: 'Top' },
];
const camera = ref<Camera>('perspective');
/** From the middle of the building to the camera. From exactly above, there would be no telling which way is up. */
const FROM: Record<Camera, THREE.Vector3> = {
  perspective: new THREE.Vector3(0.6, 0.9, 1).normalize(),
  isometric: new THREE.Vector3(1, 1, 1).normalize(),
  top: new THREE.Vector3(0, 1, 1e-5).normalize(),
};
const ANGLE = 45;
const perspective = new THREE.PerspectiveCamera(ANGLE, 1, 0.1, 1000);
const parallel = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
const cameraOf = () => (camera.value === 'perspective' ? perspective : parallel);
const size = { w: 0, h: 0 };
/** Half the height that a parallel view shows at zoom 1, in meters. */
let reach = 10;

const renderer = shallowRef<THREE.WebGLRenderer>();
let controls: OrbitControls | null = null;
let frame = 0;
/** Draws once, soon: nothing moves by itself, so there is no need to keep drawing. */
function redraw() {
  if (frame || !renderer.value) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!size.w || !renderer.value) return;
    const cam = cameraOf();
    lamp.position.copy(cam.position);
    lamp.target.position.copy(controls!.target);
    renderer.value.render(scene, cam);
  });
}
function shapeCameras() {
  const aspect = size.w / size.h || 1;
  perspective.aspect = aspect;
  perspective.updateProjectionMatrix();
  Object.assign(parallel, { left: -reach * aspect, right: reach * aspect, top: reach, bottom: -reach });
  parallel.updateProjectionMatrix();
}
/** Shows everything, from where the chosen camera looks. */
function fit() {
  if (!controls) return;
  const box = new THREE.Box3().setFromObject(building);
  const ball = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 5) : box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(ball.radius, 1);
  const narrow = Math.min(1, size.w / size.h || 1);
  const half = (ANGLE * Math.PI) / 360;
  const away = camera.value === 'perspective' ? radius / Math.sin(Math.atan(Math.tan(half) * narrow)) : radius * 4;
  const cam = cameraOf();
  reach = radius / narrow;
  parallel.zoom = 1;
  cam.near = camera.value === 'perspective' ? Math.max(radius / 200, 0.02) : -radius * 20;
  cam.far = radius * 40;
  shapeCameras();
  cam.position.copy(ball.center).addScaledVector(FROM[camera.value], away);
  controls.object = cam;
  controls.target.copy(ball.center);
  controls.maxDistance = radius * 15;
  controls.minZoom = 0.2;
  controls.maxZoom = 60;
  // Seen from above, it works like the plan: dragging moves it.
  controls.enableRotate = camera.value !== 'top';
  controls.mouseButtons.LEFT = camera.value === 'top' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  controls.touches.ONE = camera.value === 'top' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  controls.update();
  redraw();
}

function onKeyDown(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (e.ctrlKey || e.metaKey || e.altKey || t.closest('input:not([type=radio]), textarea, [role=combobox], [contenteditable], dialog')) return;
  if (e.key.toLowerCase() === 'f') fit();
}

let observer: ResizeObserver | null = null;
onMounted(() => {
  try {
    renderer.value = new THREE.WebGLRenderer({ canvas: canvas.value!, antialias: true, alpha: true });
  } catch {
    failed.value = true;
    return;
  }
  controls = new OrbitControls(cameraOf(), canvas.value!);
  controls.zoomToCursor = true;
  controls.addEventListener('change', redraw);
  canvas.value!.addEventListener('webglcontextrestored', redraw);
  watch([buildings, wirings, offsets], update, { immediate: true });
  watch([() => ({ ...ed.view }), seeThrough], dress);
  watch([camera, scope, () => ed.activeFloorId], fit, { flush: 'post' });
  observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    const first = !size.w;
    Object.assign(size, { w: width, h: height });
    renderer.value!.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.value!.setSize(width, height, false);
    if (first) return fit();
    shapeCameras();
    redraw();
  });
  observer.observe(canvas.value!.parentElement!);
  window.addEventListener('keydown', onKeyDown);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener('keydown', onKeyDown);
  cancelAnimationFrame(frame);
  controls?.dispose();
  for (const { group } of drawn.values()) dispose(group);
  drawn.clear();
  Object.values(shapes).forEach((s) => s.dispose());
  Object.values(materials).forEach((m) => m.dispose());
  renderer.value?.dispose();
  // Browsers allow only a few of these at a time, and are slow to clean up.
  renderer.value?.forceContextLoss();
  renderer.value = undefined;
});
</script>

<template>
  <main class="drawing" aria-label="3D view">
    <div v-if="failed" class="message"><AppAlert tone="warning" title="3D is not available">This browser cannot show 3D (WebGL). Try turning on hardware acceleration in its settings, or another browser.</AppAlert></div>
    <template v-else>
      <canvas ref="canvas" class="space" role="img" aria-label="The building in 3D"></canvas>
      <div v-if="empty" class="hint-bar floating" role="status">Nothing to show yet: draw walls in 2D first</div>
      <div v-else-if="loose.length" class="hint-bar floating" role="status">The place of {{ loose.join(', ') }} is a guess: line up the floors in 1 · Plan</div>
      <div class="views">
        <ChoiceGroup v-model="camera" class="floating" label="Camera" :options="CAMERAS" />
        <ChoiceGroup v-if="ed.project!.floors.length > 1" v-model="scope" class="floating" label="Floors" :options="SCOPES" />
        <ChoiceGroup v-model="seeThrough" class="floating" label="Walls" :options="WALLS" />
        <div class="group floating"><IconButton icon="fit" label="Fit to view" keys="F" tip="up" @click="fit" /></div>
      </div>
    </template>
  </main>
</template>
