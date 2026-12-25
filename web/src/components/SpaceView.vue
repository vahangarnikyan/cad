<script setup lang="ts">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { hitGround, inFrame, reachOf, rimOf, withinRect, type Ground, type Laid } from '../lib/flooring';
import type { Hatch } from '../lib/hatches';
import type { Region } from '../lib/regions';
import { hitCeiling, stepPanel, type CeilingSheet, type CeilingStep } from '../lib/ceilings';
import { groundFloor, linedUp, wiredDesign } from '../lib/risers';
import { spaceCables, type SpaceCable } from '../lib/space/cables';
import { elementSolids } from '../lib/space/elements';
import { floorOffset, toMeters, type Plate, type Prism, type Solid, type SpaceLayer } from '../lib/space/place';
import { panelPoints, rimPanels, rowPanels, startsLeft, texturePoint, withJoints, type Side } from '../lib/space/coats';
import { facePanels, footOf, heightOf, hitFace, type Panel } from '../lib/space/faces';
import { slabPrisms } from '../lib/space/slabs';
import { leafPose, type LeafMove } from '../lib/space/leaves';
import { gapsBeside, hitOpening, openingSpots, wallPoint, type Edge, type OpeningSpot } from '../lib/space/openings';
import { beamPrisms, columnPrisms, doorParts, openingSolids, wallArches, wallPrisms, windowPlates, type DoorParts } from '../lib/space/walls';
import { underArch } from '../lib/arch';
import { doorTypeOf } from '../lib/doors';
import { lengthText } from '../lib/units';
import { useOpeningInSpace, type Draft, type Sight } from '../composables/useOpeningInSpace';
import { canCount, tileGrid } from '../lib/patterns';
import { JOINT_COLOR, tileSize } from '../lib/tiles';
import { effectiveScale } from '../lib/wiring';
import type { Face } from '../lib/walls/faces';
import { useEditor, type Tool } from '../stores/editor';
import type { Look, Pt, Pt3, TileSetup } from '../types';
import { cutWalls, roomPoints, wallKey, wallsInFront, type Eye } from '../lib/space/cutaway';
import { SIDES, turnView, viewBetween, type Axes, type SideId, type View } from '../lib/view';
import SpaceCube from './SpaceCube.vue';
import SpaceHandles, { type Overlay } from './SpaceHandles.vue';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import IconButton from './ui/IconButton.vue';

/** The building in 3D, to look at, to select wall faces and floors in, and to work with doors and windows. Shapes come from lib/space in meters with z up; here, y is up and z is the plan's y. */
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
type WallMode = 'solid' | 'front' | 'clear';
const wallMode = ref<WallMode>(showWiring.value ? 'clear' : 'solid');
watch(showWiring, (on) => (wallMode.value = on ? 'clear' : 'solid'));
const seeThrough = computed(() => wallMode.value === 'clear');
const WALLS: { value: WallMode; label: string; hint?: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'front', label: 'Hide in front' },
  { value: 'clear', label: 'See-through' },
];
const DOORS = [
  { value: false, label: 'Doors closed' },
  { value: true, label: 'Doors open' },
];
const floors = computed(() => {
  const active = ed.project!.floors.find((f) => f.id === ed.spaceFloorId) ?? ed.floor!;
  return ed.project!.floors.filter((f) => scope.value === 'all' || f.id === active.id || (scope.value === 'upTo' && f.idx < active.idx));
});
const empty = computed(() => floors.value.every((f) => !f.design.walls.length && !(showWiring.value && f.design.elements.length)));
/** Floors that may be drawn in the wrong place. */
const loose = computed(() => {
  const ground = groundFloor(ed.project!);
  return floors.value.length > 1 ? floors.value.filter((f) => f.design.walls.length && !linedUp(f, ground)).map((f) => f.name) : [];
});

type PrismKind = 'wall' | 'slab' | 'column' | 'beam';
type Upright = Pick<CeilingStep, 'a' | 'b' | 'normal' | 'bottom' | 'top'>;
/** Per floor, its shapes in two parts that change apart from each other. */
interface Part {
  key: string;
  floor: string;
  prisms: { kind: PrismKind; list: Prism[] }[];
  ceilings: { scale: number; list: (Pick<CeilingSheet, 'level' | 'thickness' | 'regions'> & { steps: Upright[] })[]; doors: Pick<Hatch, 'leaf' | 'level' | 'thickness'>[] };
  solids: Solid[];
  arches: Omit<Plate, 'color'>[];
  /** Windows with a type. */
  plates: Plate[];
  doors: DoorParts[];
  cables: SpaceCable[];
}
const buildings = computed<Part[]>(() =>
  floors.value.map((f) => ({
    key: f.id + ':building',
    floor: f.id,
    prisms: [
      { kind: 'wall', list: wallPrisms(f) },
      { kind: 'slab', list: slabPrisms(ed.project!, f) },
      { kind: 'column', list: columnPrisms(f) },
      { kind: 'beam', list: beamPrisms(f) },
    ],
    ceilings: { scale: effectiveScale(f), list: ed.ceilingsOf(f).filter((c) => !c.shaft).map(({ level, thickness, laid, steps }) => ({ level: thickness ? level : level - UNDER, thickness, regions: laid.regions, steps: steps.map(({ a, b, normal, bottom, top }) => ({ a, b, normal, bottom, top })) })), doors: ed.hatchesOf(f).map(({ leaf, level, thickness }) => ({ leaf, level, thickness })) },
    solids: openingSolids(f),
    arches: wallArches(f),
    plates: windowPlates(f, ed.windowTypes),
    doors: doorParts(f, ed.doorTypes),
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
      ceilings: { scale: 1, list: [], doors: [] },
      arches: [],
      plates: [],
      doors: [],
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
  column: new THREE.MeshLambertMaterial({ color: '#9aa7ac' }),
  beam: new THREE.MeshLambertMaterial({ color: '#8c9aa0' }),
  /** What is left of a wall that is in the way. */
  ghost: new THREE.MeshLambertMaterial({ color: '#b9c4c8', transparent: true, opacity: 0.07, depthWrite: false }),
  /** Only its front is drawn: from above, one looks through it into the room. */
  ceiling: new THREE.MeshLambertMaterial({ color: '#d3dadc' }),
  clearCeiling: new THREE.MeshLambertMaterial({ color: '#d3dadc', transparent: true, opacity: 0.2, depthWrite: false }),
  /** A lowered one is seen from above as well. */
  lowered: new THREE.MeshLambertMaterial({ color: '#d3dadc', side: THREE.DoubleSide }),
  clearLowered: new THREE.MeshLambertMaterial({ color: '#d3dadc', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
  solid: new THREE.MeshLambertMaterial(),
  glass: new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.35, depthWrite: false }),
  /** Windows and doors have all their parts in one shape, with the colors in its points. */
  window: new THREE.MeshLambertMaterial({ vertexColors: true }),
  pane: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
};
/** Of size 1, for everything that only differs in size and place. */
const shapes = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
  disc: new THREE.CylinderGeometry(0.5, 0.5, 1, 24).rotateZ(Math.PI / 2),
  tube: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true),
  joint: new THREE.SphereGeometry(1, 8, 6),
};

const LAYER_OF_PRISM: Record<PrismKind, SpaceLayer | undefined> = { wall: 'walls', slab: undefined, column: 'structure', beam: 'structure' };
function prismGeometry({ outline, holes = [], from, to }: Prism) {
  const pathOf = (ring: Prism['outline']) => ring.map((p) => new THREE.Vector2(p.x, -p.y));
  const shape = new THREE.Shape(pathOf(outline));
  shape.holes.push(...holes.map((h) => new THREE.Path(pathOf(h))));
  return new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, from, 0);
}
function prismMesh(kind: PrismKind, list: Prism[], floor: string) {
  const group = new THREE.Group();
  for (const prism of list) {
    const mesh = new THREE.Mesh(prismGeometry(prism), materials[kind]);
    mesh.userData = { own: true, ...(prism.wall && { kind, wall: `${floor} ${prism.wall}` }) };
    group.add(mesh);
  }
  group.userData = { kind, layer: LAYER_OF_PRISM[kind] };
  return group;
}

/** The same surface seen from its other side. */
function turned(geometry: THREE.BufferGeometry) {
  const index = geometry.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  return geometry;
}
/** A ceiling that is not lowered is drawn just under the slab, to not lie in the same plane, in meters. */
const UNDER = 0.002;
/** A place for the shapes of a group that is moved as a whole. */
const HERE = { x: 0, y: 0, z: 0 };
function ceilingMesh({ scale, list, doors }: Part['ceilings']) {
  const group = new THREE.Group();
  const on = { scale, at: HERE };
  const add = (geometry: THREE.BufferGeometry, lowered = true) => {
    const mesh = new THREE.Mesh(geometry, lowered ? materials.lowered : materials.ceiling);
    mesh.userData = { own: true, lowered };
    group.add(mesh);
  };
  const board = (regions: Region[], level: number, thickness: number) => {
    for (const { outline, holes } of regions) add(prismGeometry({ outline: outline.map((p) => toMeters(p, scale)), holes: holes.map((h) => h.map((p) => toMeters(p, scale))), from: level, to: level + thickness }));
  };
  for (const { level, thickness, regions, steps } of list) {
    if (thickness) board(regions, level, thickness);
    else if (regions.length) add(turned(groundSheet(on, regions, level)), false);
    for (const s of steps) add(sheet(on, s, [stepAt(s, scale)], 0));
  }
  // The slit around a door shows what it is.
  for (const { leaf, level, thickness } of doors) board(leaf, level, thickness);
  group.userData = { kind: 'ceiling', layer: 'ceilings' };
  return group;
}

function plateGeometry({ x, y, z, angle, outline, holes = [], from, to }: Omit<Plate, 'color'>) {
  const pathOf = (ring: Pt[]) => ring.map((p) => new THREE.Vector2(p.x, p.y));
  const shape = new THREE.Shape(pathOf(outline));
  shape.holes.push(...holes.map((h) => new THREE.Path(pathOf(h))));
  return new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false }).translate(0, 0, from).rotateY(-angle).translate(x, z, y);
}
function plateMeshes(list: Plate[]) {
  return [list.filter((p) => !p.opacity), list.filter((p) => p.opacity)].flatMap((plates, i) => {
    if (!plates.length) return [];
    const parts = plates.map((p) => {
      const geometry = plateGeometry(p);
      const { r, g, b } = new THREE.Color(p.color);
      const color = p.opacity ? [r, g, b, p.opacity] : [r, g, b];
      return geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: geometry.getAttribute('position').count }, () => color).flat(), color.length));
    });
    const mesh = new THREE.Mesh(mergeGeometries(parts), i ? materials.pane : materials.window);
    // Up to which triangle it is which opening.
    let to = 0;
    const ranges = parts.map((g, n) => ({ to: (to += g.getAttribute('position').count / 3), opening: plates[n].opening }));
    for (const g of parts) g.dispose();
    mesh.userData = { layer: 'openings', own: true, ranges };
    return [mesh];
  });
}

/** A leaf of a door that can move. */
interface Leaf {
  opening: string;
  move: LeafMove;
  mesh: THREE.Group;
}
/** Each leaf in the place of its door, so that it only has to be turned or shifted there. */
function leavesOf({ opening, at, plates, moves }: DoorParts, wall?: string): { group: THREE.Group; leaf: Leaf }[] {
  return moves.flatMap((move, i) => {
    if (!move) return [];
    const mesh = new THREE.Group();
    mesh.add(...plateMeshes(plates.filter((p) => p.leaf === i).map((p) => ({ ...p, x: 0, y: 0, z: 0, angle: 0 }))));
    const group = new THREE.Group();
    group.position.set(at.x, at.z, at.y);
    group.rotation.y = -at.angle;
    group.userData = { layer: 'openings', wall };
    group.add(mesh);
    return [{ group, leaf: { opening, move, mesh } }];
  });
}
function pose({ move, mesh }: Leaf, open: number) {
  const { from, to, angle } = leafPose(move, open);
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  mesh.rotation.y = -angle;
  mesh.position.set(to.x - from.x * cos + from.y * sin, 0, to.y - from.x * sin - from.y * cos);
}

/** Many copies of one shape, each with its own place and color. */
function copies(shape: keyof typeof shapes, material: THREE.Material, layer: SpaceLayer, list: { matrix: THREE.Matrix4; color: string; opening?: string }[]) {
  const mesh = new THREE.InstancedMesh(shapes[shape], material, list.length);
  const color = new THREE.Color();
  list.forEach((x, i) => {
    mesh.setMatrixAt(i, x.matrix);
    mesh.setColorAt(i, color.set(x.color));
  });
  mesh.userData = { layer, openings: list.map((x) => x.opening) };
  return mesh;
}
/** The opening that a part belongs to. */
function openingOf({ object, instanceId, faceIndex }: THREE.Intersection): string | undefined {
  const { openings, ranges } = object.userData as { openings?: string[]; ranges?: { to: number; opening: string }[] };
  return ranges ? ranges.find((r) => faceIndex! < r.to)?.opening : openings?.[instanceId!];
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
        opening: s.opening,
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

// ---- wall faces and floors: pointing at one lights it up, a click selects it
interface Spot {
  type: 'face' | 'area' | 'ceiling' | 'ceilingSide' | 'hatch' | 'opening';
  floor: string;
  key: string;
}
const hover = shallowRef<Spot | null>(null);
/** Every face on the floors that are shown, with its panels, and the floors of their areas. */
const faces = computed(() =>
  floors.value.map((f) => {
    const scale = effectiveScale(f);
    return { floor: f.id, scale, at: offsets.value.get(f.id)!, list: ed.facesOf(f).map((face) => ({ face, panels: facePanels(face, scale) })), grounds: ed.groundsIn(f), ceilings: ed.ceilingsOf(f).filter((c) => !c.shaft), hatches: ed.hatchesOf(f), openings: openingSpots(f) };
  }),
);

/** A sheet just in front of a face, facing away from the wall. grow: makes it this much larger past the ends and the lower edge of the face, in meters. */
function sheet(on: { scale: number; at: { x: number; y: number; z: number } }, { a, b, normal }: Pick<Face, 'a' | 'b' | 'normal'>, panels: Panel[], lift: number, grow = { from: 0, to: 0, bottom: 0 }) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const end = length * on.scale;
  const grown = (along: number, up: number) => [along < 1e-6 ? along - grow.from : along > end - 1e-6 ? along + grow.to : along, up < 1e-6 ? up - grow.bottom : up];
  const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const corner = (along: number, up: number) => [on.at.x + a.x * on.scale + dir.x * along + normal.x * lift, on.at.z + up, on.at.y + a.y * on.scale + dir.y * along + normal.y * lift];
  const points = panels.flatMap((p) => [[p.from, footOf(p)[0]], [p.to, footOf(p)[1]], [p.to, p.top], [p.from, p.top]].map(([along, up]) => corner(...(grown(along, up) as [number, number]))));
  const order = startsLeft({ a, b, normal }) ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap(() => [normal.x, 0, normal.y]), 3))
    .setIndex(panels.flatMap((_, i) => order.map((n) => i * 4 + n)));
}

/** A step between two ceilings where it is, above the floor. */
const stepAt = (s: Upright, scale: number): Panel => ({ ...stepPanel(s, scale).panel, bottom: s.bottom, top: s.top });

/** The same for a floor, or a part of one: just above it. */
function groundSheet(on: { scale: number; at: { x: number; y: number; z: number } }, regions: Region[], lift: number, uvOf?: (p: { x: number; y: number }) => [number, number]) {
  const pathOf = (ring: { x: number; y: number }[]) => ring.map((p) => new THREE.Vector2(p.x * on.scale, -p.y * on.scale));
  const geometry = new THREE.ShapeGeometry(
    regions.map((r) => {
      const shape = new THREE.Shape(pathOf(r.outline));
      shape.holes.push(...r.holes.map((h) => new THREE.Path(pathOf(h))));
      return shape;
    }),
  ).rotateX(-Math.PI / 2);
  const at = geometry.getAttribute('position');
  if (uvOf) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: at.count }, (_, i) => uvOf({ x: at.getX(i) / on.scale, y: at.getZ(i) / on.scale })).flat(), 2));
  return geometry.translate(on.at.x, on.at.z + lift, on.at.y);
}

// ---- colors and textures on the faces and floors
const coats = new THREE.Group();
scene.add(coats);
/** In front of the wall or floor, and behind the mark of a selected face, in meters. */
const COAT = 0.003;
type On = 'wall' | 'floor' | 'ceiling';
/** By color, or by texture and joints. Floors have their own: they are never see-through. ready: a picture is not drawn before it is there. */
const paints = new Map<string, { material: THREE.MeshLambertMaterial; ready: boolean; kind: On }>();
const loader = new THREE.ImageLoader();
/** By texture: those that are loaded, or on their way. */
const images = new Map<string, Promise<HTMLImageElement>>();
let gone = false;
/** The picture taken apart into its tiles, with joints between and half a joint around. */
function jointed(image: HTMLImageElement, width: number, { across, down, joint, jointColor }: TileSetup) {
  const gap = joint!;
  const [w, h] = [width + across * gap, (width * image.height) / image.width + down * gap];
  // As sharp as the picture, and enough for the joints to show.
  const scale = Math.min(Math.max(image.width / width, 3 / gap), Math.min(4096, renderer.value!.capabilities.maxTextureSize) / Math.max(w, h));
  const el = document.createElement('canvas');
  Object.assign(el, { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) });
  const g = el.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = jointColor ?? JOINT_COLOR;
  g.fillRect(0, 0, el.width, el.height);
  const [cw, ch] = [el.width / across, el.height / down];
  const [gx, gy] = [(gap * el.width) / w, (gap * el.height) / h];
  const [sw, sh] = [image.width / across, image.height / down];
  for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) g.drawImage(image, i * sw, j * sh, sw, sh, i * cw + gx / 2, j * ch + gy / 2, cw - gx, ch - gy);
  return el;
}
function paintOf({ color, texture }: Look, kind: On) {
  const setup = texture && ed.project!.settings.tiles?.[texture.asset];
  const tiled = setup?.joint ? setup : null;
  const look = texture ? [texture.asset, ...(tiled ? [texture.width, tiled.across, tiled.down, tiled.joint, tiled.jointColor] : [])].join(' ') : color!;
  const key = `${kind} ${look}`;
  const known = paints.get(key);
  if (known) return known;
  const picture = texture && ed.textures.get(texture.asset);
  // Deleted for good: the wall is bare.
  if (texture && !picture) return null;
  const paint = { material: new THREE.MeshLambertMaterial(picture ? {} : { color }), ready: !picture, kind };
  paints.set(key, paint);
  if (picture) {
    const image = images.get(picture.id) ?? loader.loadAsync(`/uploads/${picture.file}`);
    images.set(picture.id, image);
    image.then(
      (img) => {
        // Not needed any more by now.
        if (gone || paints.get(key) !== paint) return;
        const map = new THREE.Texture(tiled ? jointed(img, texture!.width, tiled) : img);
        map.needsUpdate = true;
        map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.anisotropy = renderer.value!.capabilities.getMaxAnisotropy();
        paint.material.map = map;
        paint.material.needsUpdate = true;
        paint.ready = true;
        dressCoats();
      },
      // The next change tries again.
      () => {
        images.delete(picture.id);
        if (paints.get(key) === paint) paints.delete(key);
      },
    );
  }
  return paint;
}
/** A texture as it is drawn: with its joints, and with its tiles when they are laid in shifted rows. */
function laidOut({ texture: t }: Look) {
  const picture = t && ed.textures.get(t.asset);
  if (!picture) return null;
  const ratio = picture.height / picture.width;
  const setup = ed.project!.settings.tiles?.[picture.id];
  const tile = setup && tileSize(t.width, ratio, setup);
  return { t, ...withJoints(t, ratio, setup), rows: t.pattern && tile && canCount(tile) ? { tile, setup } : null };
}
/** Of a floor or a flat ceiling, this far above the floor. */
function groundCoat(on: Parameters<typeof groundSheet>[0], ground: Laid, laid: ReturnType<typeof laidOut>, lift: number) {
  const { regions, frame } = ground;
  if (!laid) return groundSheet(on, regions, lift);
  const { t, texture, ratio, rows } = laid;
  const part = (within: Region[], dx = 0, dy = 0) =>
    groundSheet(on, within, lift, (p) => {
      const { x, y } = inFrame(frame, p);
      return texturePoint({ ...texture, x: texture.x + dx, y: texture.y + dy }, ratio, frame.length, frame.height, x, y);
    });
  if (!rows) return part(regions);
  const parts = [...tileGrid(t, rows.tile, frame.length, frame.height, rows.setup.joint).bands(reachOf(ground), rows.setup)].flatMap((band) => {
    const within = withinRect(ground, band);
    return within.length ? [part(within, band.dx, band.dy)] : [];
  });
  const whole = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return whole;
}
/** Of a wall face, or of a step between ceilings. */
function faceCoat(on: Parameters<typeof sheet>[0], face: Side, panels: Panel[], laid: ReturnType<typeof laidOut>, length: number, height: number, grow?: Parameters<typeof sheet>[4]) {
  const parts = laid?.rows ? rowPanels(face, panels, laid.t, laid.texture, laid.rows.tile, laid.rows.setup, length, height) : panels.map((panel) => ({ panel, texture: laid?.texture }));
  const geometry = sheet(on, face, parts.map((p) => p.panel), COAT, grow);
  if (laid) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(parts.flatMap((p) => panelPoints(face, p.panel, p.texture!, laid.ratio, length, height)).flat(), 2));
  return geometry;
}
/**
 * A finish is a little in front of what it is on, so at the lower edge of a step two of them would leave a gap. That of the
 * step goes on down and around corners, and that of the flat part goes on to it.
 */
function edgesAt(steps: CeilingStep[], scale: number) {
  const near = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) < 1;
  return new Map(
    steps.map((s) => {
      const turns = (p: Pt) => steps.some((t) => t !== s && Math.abs(t.normal.x * s.normal.x + t.normal.y * s.normal.y) < 0.99 && (near(t.a, p) || near(t.b, p)));
      const grow = { from: turns(s.a) ? COAT : 0, to: turns(s.b) ? COAT : 0, bottom: COAT };
      const length = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
      const past = (p: Pt, along: number, out: number): Pt => ({ x: p.x + (((s.b.x - s.a.x) / length) * along + s.normal.x * out) / scale, y: p.y + (((s.b.y - s.a.y) / length) * along + s.normal.y * out) / scale });
      const strip: Region = { outline: [past(s.a, -grow.from, 0), past(s.b, grow.to, 0), past(s.b, grow.to, COAT), past(s.a, -grow.from, COAT)], holes: [] };
      return [s.key, { grow, strip }];
    }),
  );
}
function coat() {
  for (const o of coats.children) (o as THREE.Mesh).geometry.dispose();
  coats.clear();
  const used = new Set<unknown>();
  const put = (geometry: THREE.BufferGeometry, paint: NonNullable<ReturnType<typeof paintOf>>, wall?: string) => {
    used.add(paint);
    const mesh = new THREE.Mesh(geometry, paint.material);
    mesh.userData = { paint, wall };
    coats.add(mesh);
  };
  for (const on of faces.value) {
    const f = floors.value.find((x) => x.id === on.floor)!;
    const finishes = ed.finishesOf(f);
    const flooring = ed.flooringOf(f);
    const looks = ed.ceilingLooksOf(f);
    for (const ground of on.grounds) {
      const finish = flooring.get(ground.area.key);
      const paint = finish && paintOf(finish, 'floor');
      if (paint) put(groundCoat(on, ground, laidOut(finish), COAT), paint);
    }
    for (const { leaf, level, color } of on.hatches) {
      const paint = color && paintOf({ color }, 'ceiling');
      if (paint) put(turned(groundSheet(on, leaf, level - COAT)), paint);
    }
    for (const { key, covered, level, steps } of on.ceilings) {
      const edges = edgesAt(steps, on.scale);
      const flat = looks.get(key);
      const paint = flat && paintOf(flat, 'ceiling');
      if (paint && covered.regions.length) put(turned(groundCoat(on, { ...covered, regions: [...covered.regions, ...[...edges.values()].map((x) => x.strip)] }, laidOut(flat), level - COAT)), paint);
      for (const s of steps) {
        const finish = s.own ?? flat;
        const paint = finish && paintOf(finish, 'ceiling');
        if (!paint) continue;
        const { panel, length, height } = stepPanel(s, on.scale);
        put(faceCoat({ ...on, at: { ...on.at, z: on.at.z + s.bottom } }, s, [panel], laidOut(finish), length, height, edges.get(s.key)!.grow), paint);
      }
    }
    for (const { face, panels } of on.list) {
      const finish = finishes.get(face.key);
      const paint = finish && paintOf(finish, 'wall');
      if (paint) put(faceCoat(on, face, panels, laidOut(finish), Math.hypot(face.b.x - face.a.x, face.b.y - face.a.y) * on.scale, heightOf(face)), paint, `${on.floor} ${wallKey(face.segs[0])}`);
    }
  }
  // Every other size or joint makes a new picture: the old ones go.
  for (const [key, paint] of paints) {
    if (used.has(paint)) continue;
    paint.material.map?.dispose();
    paint.material.dispose();
    paints.delete(key);
  }
  dressCoats();
}
/** See-through like the walls, so that cables behind them stay in sight. */
function dressCoats() {
  const shown = { floor: true, wall: ed.view.walls, ceiling: ed.view.ceilings };
  for (const o of coats.children) o.visible = !hidden.has(o.userData.wall) && o.userData.paint.ready && shown[o.userData.paint.kind as On];
  for (const { material, kind } of paints.values()) {
    const clear = seeThrough.value && kind !== 'floor';
    if (material.transparent !== clear) material.needsUpdate = true;
    Object.assign(material, { transparent: clear, opacity: clear ? 0.4 : 1, depthWrite: !clear });
  }
  redraw();
}

const ray = new THREE.Raycaster();
/** Points the ray to the pointer. */
function aim(e: { clientX: number; clientY: number }): Sight {
  const r = canvas.value!.getBoundingClientRect();
  ray.far = Infinity;
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), cameraOf());
  const { origin: o, direction: d } = ray.ray;
  return { eye: { x: o.x, y: o.z, z: o.y }, way: { x: d.x, y: d.z, z: d.y } };
}
/** What hides what is behind it. */
const solidParts = (openings: boolean) =>
  [...drawn.values()].flatMap(({ group }) =>
    group.children.flatMap((o) => {
      if (!o.visible) return [];
      if (o.userData.kind === 'wall') return seeThrough.value ? [] : o.children.filter((mesh) => !hidden.has(mesh.userData.wall));
      return o.userData.kind === 'slab' || o.userData.layer === 'structure' || o.userData.layer === 'ceilings' || (openings && o.userData.layer === 'openings') ? [o] : [];
    }),
  );

// ---- walls in the way
/** The walls that are left out now, with their floor. */
let hidden = new Set<string>();
const isHidden = (floor: string, seg: Parameters<typeof wallKey>[0]) => hidden.has(`${floor} ${wallKey(seg)}`);
const cuts = computed(() => faces.value.map(({ floor, at, list }) => ({ floor, at, walls: cutWalls(floors.value.find((f) => f.id === floor)!, list.map((x) => x.face)) })));
/** The room in the middle of the view. While the view is turned it stays the same one, so that walls do not come and go. */
let room: { floor: string; key: string } | null = null;
function findRoom() {
  const cam = cameraOf();
  const way = cam.getWorldDirection(new THREE.Vector3());
  let nearest = Infinity;
  for (const { floor, at, grounds } of faces.value) for (const g of grounds) {
    const t = hitGround(g, { x: cam.position.x - at.x, y: cam.position.z - at.y, z: cam.position.y - at.z }, { x: way.x, y: way.z, z: way.y });
    if (t !== null && t < nearest) [room, nearest] = [{ floor, key: g.area.key }, t];
  }
}
/** What should be in sight: what is selected, or else that room. keep: the wall that it is on. */
function focusOf(towards: Pt3): { floor: string; points: Pt3[]; keep: string[] } | null {
  const chosen = work.selected.value;
  if (chosen) {
    const { spot } = chosen;
    const out = (Math.sign(towards.x * spot.normal.x + towards.y * spot.normal.y) || 1) * (spot.depth / 2 + 0.1);
    const mid = (spot.from + spot.to) / 2;
    return { floor: chosen.floor, points: [[mid, (spot.sill + spot.top) / 2], [spot.from, spot.sill + 0.1], [spot.to, spot.sill + 0.1], [spot.from, spot.top], [spot.to, spot.top]].map(([along, up]) => wallPoint(spot, along, up, out)), keep: [wallKey(spot.seg)] };
  }
  const face = ed.selectedFace;
  if (face && ed.floor) {
    const scale = effectiveScale(ed.floor);
    const point = (k: number, z: number) => ({ x: (face.a.x + (face.b.x - face.a.x) * k) * scale + face.normal.x * 0.1, y: (face.a.y + (face.b.y - face.a.y) * k) * scale + face.normal.y * 0.1, z });
    return { floor: ed.floor.id, points: [0.1, 0.5, 0.9].flatMap((k) => [point(k, 0.2), point(k, heightOf(face) - 0.1)]), keep: face.segs.map(wallKey) };
  }
  const at = ed.selectedArea && ed.floor ? { floor: ed.floor.id, key: ed.selectedArea.key } : room;
  const on = at && faces.value.find((f) => f.floor === at.floor);
  const ground = on?.grounds.find((g) => g.area.key === at!.key);
  return on && ground ? { floor: on.floor, points: roomPoints(ground.area.outline, on.scale), keep: [] } : null;
}
function cutAway() {
  const next = new Set<string>();
  if (wallMode.value === 'front') {
    if (!turning) findRoom();
    const cam = cameraOf();
    const look = cam.getWorldDirection(new THREE.Vector3());
    const focus = focusOf({ x: -look.x, y: -look.z, z: -look.y });
    const from = focus && offsets.value.get(focus.floor);
    for (const { floor, at, walls } of cuts.value) {
      const eye: Eye = camera.value === 'perspective' ? { at: { x: cam.position.x - at.x, y: cam.position.z - at.y, z: cam.position.y - at.z } } : { way: { x: look.x, y: look.z, z: look.y } };
      const points = from ? focus.points.map((p) => ({ x: p.x + from.x - at.x, y: p.y + from.y - at.y, z: p.z + from.z - at.z })) : [];
      for (const key of wallsInFront(walls, eye, points, new Set(focus?.floor === floor ? focus.keep : []))) next.add(`${floor} ${key}`);
    }
  }
  if (next.size === hidden.size && [...next].every((x) => hidden.has(x))) return;
  hidden = next;
  dress();
  dressCoats();
}
/** The face or floor under the pointer: the nearest one that points this way and that nothing solid is in front of. */
function faceAt(e: PointerEvent): Spot | null {
  if (!controls) return null;
  aim(e);
  const { origin: eye, direction: way } = ray.ray;
  let best: Spot | null = null;
  let nearest = Infinity;
  let opening: Spot | null = null;
  let there = Infinity;
  for (const { floor, scale, at, list, grounds, ceilings, hatches, openings } of faces.value) {
    const from = { x: eye.x - at.x, y: eye.z - at.y, z: eye.y - at.z };
    for (const ground of grounds) {
      const t = hitGround(ground, from, { x: way.x, y: way.z, z: way.y });
      if (t !== null && t < nearest) [best, nearest] = [{ type: 'area', floor, key: ground.area.key }, t];
    }
    const sight = { x: way.x, y: way.z, z: way.y };
    if (ed.view.openings) for (const o of openings) {
      if (isHidden(floor, o.seg)) continue;
      const t = hitOpening(o, from, sight);
      if (t !== null && t < there) [opening, there] = [{ type: 'opening', floor, key: o.opening.id }, t];
    }
    if (ed.view.ceilings) for (const { boxes, region, level, thickness } of hatches) {
      const t = hitCeiling({ level, thickness, drop: 1, laid: { regions: [region], frame: { scale } } }, from, sight);
      if (t !== null && t < nearest) [best, nearest] = [{ type: 'hatch', floor, key: boxes[0] }, t];
    }
    if (ed.view.ceilings) for (const c of ceilings) {
      const t = hitCeiling(c, from, sight);
      if (t !== null && t < nearest) [best, nearest] = [{ type: 'ceiling', floor, key: c.key }, t];
      for (const s of c.steps) {
        const t = hitFace(s, [stepAt(s, scale)], scale, from, sight);
        if (t !== null && t < nearest) [best, nearest] = [{ type: 'ceilingSide', floor, key: s.key }, t];
      }
    }
    if (ed.view.walls) for (const { face, panels } of list) {
      if (isHidden(floor, face.segs[0])) continue;
      const t = hitFace(face, panels, scale, from, { x: way.x, y: way.z, z: way.y });
      if (t !== null && t < nearest) [best, nearest] = [{ type: 'face', floor, key: face.key }, t];
    }
  }
  const hits = ray.intersectObjects(solidParts(true), true);
  const first = hits.find((h) => !openingOf(h));
  // What sticks out of the wall, such as a door that is open, counts as well.
  const part = hits.find(openingOf);
  if (part && part.distance < there) {
    const key = openingOf(part)!;
    const on = faces.value.find((f) => f.openings.some((o) => o.opening.id === key));
    if (on) [opening, there] = [{ type: 'opening', floor: on.floor, key }, part.distance];
  }
  // Through a wall that one sees through, what is in it or behind it comes first.
  if (opening && (there < nearest || (seeThrough.value && best?.type === 'face')) && !(first && first.distance < there - 0.05)) return opening;
  // The wall that the face is on counts as well, and may be a hair in front of it.
  return first && first.distance < nearest - 0.05 ? null : best;
}

// ---- doors and windows: placing, moving and resizing
const work = useOpeningInSpace({ floors: () => floors.value, at: (id) => offsets.value.get(id)!, hidden: isHidden });
/** The one that was taken hold of: it moves once the pointer does. */
let held: { edge: Edge | null; from: Sight; x: number; y: number } | null = null;
const dragging = ref(false);
/** How far one can see from the pointer, up to the first solid thing that is not a wall. */
const reachAt = () => ray.intersectObjects(solidParts(false).filter((o) => o.userData.kind !== 'wall'), true)[0]?.distance ?? Infinity;
function hold(edge: Edge | null, e: PointerEvent) {
  if (e.button !== 0 || e.pointerType === 'touch' || ed.readOnly || !controls) return;
  held = { edge, from: aim(e), x: e.clientX, y: e.clientY };
  controls.enabled = false;
  canvas.value!.setPointerCapture(e.pointerId);
}
function drag(e: PointerEvent) {
  if (!held) return;
  if (!dragging.value) {
    if (Math.hypot(e.clientX - held.x, e.clientY - held.y) <= STILL) return;
    if (!work.start(held.from, held.edge)) return letGo();
    dragging.value = true;
    setHover(null);
  }
  work.move(aim(e), e.shiftKey);
}
/** keep: whether it stays where it was brought. */
function letGo(keep = false) {
  if (!held) return;
  held = null;
  dragging.value = false;
  if (controls) controls.enabled = true;
  if (keep) work.end();
  else work.cancel();
}

/** Between two handles there is at least this much, in pixels. */
const ROOM = 34;
/** Handles and distances, brought in line with the camera whenever something is drawn. */
const overlay = shallowRef<Overlay | null>(null);
const axes = shallowRef<Axes | null>(null);
/** Where a point of the building is on the screen, in pixels. */
function onScreen(v: THREE.Vector3) {
  const p = v.clone().project(cameraOf());
  return p.z > -1 && p.z < 1 ? { x: ((p.x + 1) / 2) * size.w, y: ((1 - p.y) / 2) * size.h } : null;
}
function layOver() {
  const [right, up, towards] = [0, 1, 2].map((i) => new THREE.Vector3().setFromMatrixColumn(cameraOf().matrixWorld, i));
  axes.value = { right, up, towards };
  const pivot = turning ? onScreen(turning) : null;
  layOverOpening();
  if (pivot) overlay.value = { ...(overlay.value ?? { handles: [], lines: [], size: null }), pivot };
}
function layOverOpening() {
  const now: Draft | null = work.draft.value ?? work.selected.value;
  const at = now && offsets.value.get(now.floor);
  if (!now || !at || !ed.view.openings) return void (overlay.value &&= null);
  const { spot } = now;
  const cam = cameraOf();
  const look = cam.getWorldDirection(new THREE.Vector3());
  const middle = wallPoint(spot, (spot.from + spot.to) / 2, (spot.sill + spot.top) / 2);
  const towards = camera.value === 'perspective' ? { x: cam.position.x - at.x - middle.x, y: cam.position.z - at.y - middle.y, z: cam.position.y - at.z - middle.z } : { x: -look.x, y: -look.z, z: -look.y };
  const facing = (towards.x * spot.normal.x + towards.y * spot.normal.y) / Math.hypot(towards.x, towards.y, towards.z);
  const out = (facing < 0 ? -1 : 1) * (spot.depth / 2 + liftOf(spot));
  const inSpace = (p: Pt3) => new THREE.Vector3(at.x + p.x, at.z + p.z, at.y + p.y);

  const point = (along: number, up: number) => inSpace(wallPoint(spot, along, up, out));
  const text = (m: number) => lengthText(m, ed.prefs.units);
  const next: Overlay = { handles: [], lines: [], size: null, pivot: null };
  if (work.draft.value) {
    const line = (a: THREE.Vector3, b: THREE.Vector3, m: number) => {
      const [p, q] = [onScreen(a), onScreen(b)];
      if (p && q) next.lines.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y, text: text(m) });
    };
    const level = (spot.sill + spot.top) / 2;
    for (const g of gapsBeside(spot)) line(point(g.from, level), point(g.to, level), g.to - g.from);
    if (spot.sill > 0.01) line(point((spot.from + spot.to) / 2, 0), point((spot.from + spot.to) / 2, spot.sill), spot.sill);
    const p = onScreen(point((spot.from + spot.to) / 2, level));
    if (p) next.size = { ...p, text: `${text(spot.to - spot.from)} × ${text(spot.top - spot.sill)}` };
  } else if (!ed.readOnly && !work.tool.value) {
    const [mid, level] = [(spot.from + spot.to) / 2, (spot.sill + spot.top) / 2];
    const edges: [Edge, THREE.Vector3][] = [['a', point(spot.from, level)], ['b', point(spot.to, level)]];
    // From above, heights cannot be told apart.
    if (Math.abs(facing) > 0.12) edges.push(['top', point(mid, spot.top)], ...(spot.opening.type === 'window' ? ([['bottom', point(mid, spot.sill)]] as [Edge, THREE.Vector3][]) : []));
    const parts = solidParts(false);
    /** From one end to the other, in pixels. */
    const across = (a: THREE.Vector3, b: THREE.Vector3) => {
      const [p, q] = [onScreen(a), onScreen(b)];
      return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
    };
    const wide = across(point(spot.from, level), point(spot.to, level)) >= ROOM;
    const high = across(point(mid, spot.sill), point(mid, spot.top)) >= ROOM;
    for (const [edge, v] of edges) {
      const p = onScreen(v);
      // Far away they would leave nothing to move it by.
      if (!p || !(edge === 'a' || edge === 'b' ? wide : high)) continue;
      const away = camera.value === 'perspective' ? v.distanceTo(cam.position) : 1000;
      ray.set(camera.value === 'perspective' ? cam.position : v.clone().addScaledVector(look, -away), camera.value === 'perspective' ? v.clone().sub(cam.position).normalize() : look);
      ray.far = away - 0.05;
      if (!ray.intersectObjects(parts, true).length) next.handles.push({ edge, ...p, cursor: 'move' });
    }
  }
  // Seen in the direction that they go in.
  const [a, b] = [onScreen(point(spot.from, spot.sill)), onScreen(point(spot.to, spot.sill))];
  const flat = !a || !b || Math.abs(a.x - b.x) >= Math.abs(a.y - b.y);
  for (const h of next.handles) h.cursor = h.edge === 'top' || h.edge === 'bottom' || !flat ? 'ns-resize' : 'ew-resize';
  overlay.value = next;
}

// ---- opening doors
/** How far each door is open now, from 0 to 1. */
const opened = new Map<string, number>();
const SWING = 450;
const eased = (k: number) => k * k * (3 - 2 * k);
let swinging = 0;
let last = 0;
function poseLeaves() {
  for (const { leaves } of drawn.values()) for (const leaf of leaves) {
    if (!opened.has(leaf.opening)) opened.set(leaf.opening, Number(ed.isDoorOpen(leaf.opening)));
    pose(leaf, eased(opened.get(leaf.opening)!));
  }
}
/** Brings every door closer to where it should be, until all are there. */
function swing(now: number) {
  const by = last ? (now - last) / SWING : 0;
  last = now;
  let busy = false;
  for (const [id, open] of opened) {
    const to = Number(ed.isDoorOpen(id));
    if (open === to) continue;
    const next = to > open ? Math.min(to, open + by) : Math.max(to, open - by);
    opened.set(id, next);
    busy ||= next !== to;
  }
  poseLeaves();
  redraw();
  swinging = busy ? requestAnimationFrame(swing) : 0;
  if (!busy) last = 0;
}
function swingDoors() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const id of opened.keys()) opened.set(id, Number(ed.isDoorOpen(id)));
    poseLeaves();
    return redraw();
  }
  if (!swinging) swinging = requestAnimationFrame(swing);
}
const anyDoors = computed(() => floors.value.some((f) => f.design.openings.some((o) => o.type === 'door' && doorTypeOf(o, ed.doorTypes)?.opens !== 'passage')));

/** Around what is selected, as it is marked. */
let chosenBox: THREE.Box3 | null = null;
const marks = new THREE.Group();
scene.add(marks);
const markOf = (opacity: number) => new THREE.MeshBasicMaterial({ color: '#b4f02a', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
/** The face itself stays in sight, to see what is chosen for it. */
const markMaterials = { rim: markOf(0.95), selected: markOf(0.3), hover: markOf(0.22) };
/** Width of the line around the selected face, in meters. */
const RIM = 0.04;
/** Just in front of the wall, in meters. */
const LIFT = 0.006;
/** How far something in front of an opening is from the wall, in meters: a leaf that slides there is thicker than trim. */
const liftOf = (o: OpeningSpot) => (o.opening.type === 'door' && doorTypeOf(o.opening, ed.doorTypes)?.opens === 'slide' ? 0.09 : 0.022);
function markOpening({ floor, spot }: Draft, filled: boolean, rim: boolean) {
  const at = offsets.value.get(floor);
  if (!at || !ed.view.openings) return;
  const start = wallPoint(spot, spot.from, spot.sill);
  const [width, height] = [spot.to - spot.from, spot.top - spot.sill];
  const arch = { width, height, rise: spot.rise };
  const outline = underArch(arch, { x1: 0, x2: width, y1: 0, y2: height });
  const inner = underArch(arch, { x1: RIM, x2: width - RIM, y1: RIM, y2: height - RIM }, RIM);
  const lay = (material: THREE.Material, holes?: Pt[][]) => {
    for (const side of [1, -1]) {
      const from = side * (spot.depth / 2 + liftOf(spot));
      const mesh = new THREE.Mesh(plateGeometry({ x: at.x + start.x, y: at.y + start.y, z: at.z + start.z, angle: Math.atan2(spot.dir.y, spot.dir.x), outline, holes, from, to: from + 0.001 }), material);
      mesh.renderOrder = 1;
      marks.add(mesh);
    }
  };
  if (filled) lay(markMaterials.hover);
  if (rim && inner.length > 2) lay(markMaterials.rim, [inner]);
}
function mark() {
  for (const o of marks.children) (o as THREE.Mesh).geometry.dispose();
  marks.clear();
  if (work.draft.value) markOpening(work.draft.value, true, true);
  const add = (spot: Spot, selected: boolean) => {
    const on = faces.value.find((f) => f.floor === spot.floor);
    if (spot.type === 'opening') {
      const found = on?.openings.find((o) => o.opening.id === spot.key);
      if (found) markOpening({ floor: spot.floor, spot: found }, !selected, selected);
      return;
    }
    const ground = spot.type === 'area' && on?.grounds.find((g: Ground) => g.area.key === spot.key);
    if (on && ground) {
      const lay = (regions: Region[], material: THREE.Material) => {
        const mesh = new THREE.Mesh(groundSheet(on, regions, LIFT), material);
        mesh.renderOrder = 1;
        marks.add(mesh);
      };
      if (!selected) return lay(ground.regions, markMaterials.hover);
      lay(rimOf(ground.regions, RIM / on.scale), markMaterials.rim);
      if (!ed.flooringOf(floors.value.find((x) => x.id === spot.floor)!).has(spot.key)) lay(ground.regions, markMaterials.selected);
      return;
    }
    const door = spot.type === 'hatch' && on?.hatches.find((h) => h.boxes.includes(spot.key));
    if (on && door) {
      if (!ed.view.ceilings) return;
      const lay = (regions: Region[], material: THREE.Material) => {
        for (const up of [-LIFT, door.thickness + LIFT]) {
          const mesh = new THREE.Mesh(groundSheet(on, regions, door.level + up), material);
          mesh.renderOrder = 1;
          marks.add(mesh);
        }
      };
      if (!selected) return lay([door.region], markMaterials.hover);
      lay(rimOf([door.region], RIM / 2 / on.scale), markMaterials.rim);
      const part = on.ceilings.find((c) => c.key === door.part)?.ceiling;
      if (!door.color && !part?.color && !part?.texture) lay([door.region], markMaterials.selected);
      return;
    }
    const side = spot.type === 'ceilingSide' && on?.ceilings.flatMap((c) => c.steps).find((s) => s.key === spot.key);
    if (on && side) {
      if (!ed.view.ceilings) return;
      const { panel, length, height } = stepPanel(side, on.scale);
      const lay = (panels: Panel[], material: THREE.Material) => {
        const mesh = new THREE.Mesh(sheet({ ...on, at: { ...on.at, z: on.at.z + side.bottom } }, side, panels, LIFT), material);
        mesh.renderOrder = 1;
        marks.add(mesh);
      };
      if (!selected) return lay([panel], markMaterials.hover);
      lay(rimPanels([panel], length, [{ from: 0, to: length, top: height }], RIM / 2), markMaterials.rim);
      const part = on.ceilings.find((c) => c.key === side.part)?.ceiling;
      if (!side.own && !part?.color && !part?.texture) lay([panel], markMaterials.selected);
      return;
    }
    const ceiling = spot.type === 'ceiling' && on?.ceilings.find((c) => c.key === spot.key);
    if (on && ceiling) {
      if (!ed.view.ceilings) return;
      const put = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = 1;
        marks.add(mesh);
      };
      // Below it, and above it when it is seen from there.
      const sides = ceiling.drop ? [LIFT, -ceiling.thickness - LIFT] : [LIFT];
      const all = (material: THREE.Material) => {
        for (const lift of sides) put(groundSheet(on, ceiling.laid.regions, ceiling.level - lift), material);
      };
      if (!selected) return all(markMaterials.hover);
      for (const lift of sides) put(groundSheet(on, rimOf(ceiling.laid.regions, RIM / on.scale), ceiling.level - lift), markMaterials.rim);
      if (!ceiling.ceiling?.color && !ceiling.ceiling?.texture) all(markMaterials.selected);
      return;
    }
    const found = spot.type === 'face' && on?.list.find((x) => x.face.key === spot.key);
    if (!on || !found || !ed.view.walls) return;
    const put = (panels: Panel[], material: THREE.Material) => {
      const mesh = new THREE.Mesh(sheet(on, found.face, panels, LIFT), material);
      mesh.renderOrder = 1;
      marks.add(mesh);
    };
    if (!selected) return put(found.panels, markMaterials.hover);
    const f = floors.value.find((x) => x.id === spot.floor)!;
    const { a, b } = found.face;
    const tops = found.face.tops.map((t) => ({ from: t.from * on.scale, to: t.to * on.scale, top: t.top }));
    put(rimPanels(found.panels, Math.hypot(b.x - a.x, b.y - a.y) * on.scale, tops, RIM), markMaterials.rim);
    if (!ed.finishesOf(f).has(spot.key)) put(found.panels, markMaterials.selected);
  };
  const chosen: Omit<Spot, 'floor'> | null = ed.selection?.type === 'opening' && !dragging.value
    ? { type: 'opening', key: ed.selection.id }
    : ed.selectedFace
    ? { type: 'face', key: ed.selectedFace.key }
    : ed.selectedHatch
      ? { type: 'hatch', key: ed.selectedHatch.boxes[0] }
      : ed.selectedCeiling
        ? { type: 'ceiling', key: ed.selectedCeiling.key }
        : ed.selectedSide
          ? { type: 'ceilingSide', key: ed.selectedSide.key }
          : ed.selectedArea && { type: 'area', key: ed.selectedArea.key };
  const selected: Spot | null = chosen && ed.activeFloorId ? { ...chosen, floor: ed.activeFloorId } : null;
  if (selected) add(selected, true);
  chosenBox = marks.children.length && selected ? new THREE.Box3().setFromObject(marks) : null;
  if (hover.value && !(selected?.floor === hover.value.floor && selected.type === hover.value.type && selected.key === hover.value.key)) add(hover.value, false);
  redraw();
}
const setHover = (spot: Spot | null) => {
  if (spot?.floor !== hover.value?.floor || spot?.key !== hover.value?.key || spot?.type !== hover.value?.type) hover.value = spot;
};
/** Where the button went down: when it comes up elsewhere, the view was turned. */
let pressed: { id: number; x: number; y: number } | null = null;
const STILL = 5;
function onDown(e: PointerEvent) {
  // This is heard before the camera hears it.
  flight = null;
  if (controls && e.pointerType !== 'touch') {
    const top = camera.value === 'top';
    const slides = e.ctrlKey || e.metaKey || e.shiftKey;
    // Turning is done here, except by touch. With a key held down, "rotate" slides the view.
    controls.mouseButtons.LEFT = top ? THREE.MOUSE.PAN : slides && !spaceDown.value ? THREE.MOUSE.ROTATE : null;
    controls.mouseButtons.MIDDLE = top ? THREE.MOUSE.PAN : null;
    if (!top && (e.button === 1 || (e.button === 0 && (!slides || spaceDown.value)))) grabbed = { id: e.pointerId, x: e.clientX, y: e.clientY };
    else reachFor(e, 0.3);
    if (e.button === 1 || spaceDown.value) return;
  }
  if (!work.tool.value && ed.selection?.type === 'opening' && e.button === 0) {
    const at = faceAt(e);
    if (at?.type === 'opening' && at.key === ed.selection.id) {
      hold(null, e);
      if (held) grabbed = null;
    }
  }
  // A second finger makes it a gesture.
  pressed = e.button === 0 && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
}
function onMove(e: PointerEvent) {
  if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > STILL) pressed = null;
  if (held) return drag(e);
  if (grabbed?.id === e.pointerId) return turn(e);
  if (e.pointerType === 'touch') return;
  if (!work.tool.value) return setHover(e.buttons ? null : faceAt(e));
  const sight = aim(e);
  work.point(e.buttons ? null : sight, reachAt());
}
function onUp(e: PointerEvent) {
  const moved = dragging.value || !!turning;
  stopTurning();
  letGo(true);
  if (!moved && pressed?.id === e.pointerId) {
    if (work.tool.value) {
      const sight = aim(e);
      work.place(sight, reachAt());
    } else ed.selectSurface(faceAt(e));
  }
  pressed = null;
}
function onLeave() {
  stopTurning();
  letGo();
  pressed = null;
  setHover(null);
  if (work.tool.value) work.point(null);
}

function dispose(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    else if (o instanceof THREE.Mesh && o.userData.own) o.geometry.dispose();
  });
}
/** What is in the scene, with what it was made from: a floor that did not change is left alone. */
const drawn = new Map<string, { made: string; group: THREE.Group; leaves: Leaf[] }>();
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
    const made = JSON.stringify([part.prisms, part.ceilings, part.solids, part.arches, part.plates, part.doors, part.cables]);
    let known = drawn.get(part.key);
    if (known?.made !== made) {
      if (known) {
        building.remove(known.group);
        dispose(known.group);
      }
      const group = new THREE.Group();
      const walls = part.prisms.map((p) => prismMesh(p.kind, p.list, part.floor));
      for (const arch of part.arches) {
        const mesh = new THREE.Mesh(plateGeometry(arch), materials.wall);
        mesh.userData = { own: true, kind: 'wall', wall: `${part.floor} ${arch.wall}` };
        walls.find((g) => g.userData.kind === 'wall')!.add(mesh);
      }
      group.add(...walls, ...solidMeshes(part.solids.filter((s) => !s.opening)));
      // Those in one wall together: they are left out along with it.
      const wallOf = new Map(floors.value.find((f) => f.id === part.floor)!.design.openings.map((o) => [o.id, `${part.floor} ${o.wall}:${o.seg}`]));
      const plates = [...part.plates, ...part.doors.flatMap((d) => d.plates.filter((p) => p.leaf === undefined))];
      const inWalls = new Map<string, { plates: Plate[]; solids: Solid[] }>();
      const inWall = (opening: string) => {
        const wall = wallOf.get(opening)!;
        if (!inWalls.has(wall)) inWalls.set(wall, { plates: [], solids: [] });
        return inWalls.get(wall)!;
      };
      for (const p of plates) inWall(p.opening!).plates.push(p);
      for (const s of part.solids) if (s.opening) inWall(s.opening).solids.push(s);
      for (const [wall, own] of inWalls) {
        const g = new THREE.Group();
        g.userData = { layer: 'openings', wall };
        g.add(...plateMeshes(own.plates), ...solidMeshes(own.solids));
        group.add(g);
      }
      const leaves = part.doors.flatMap((d) => leavesOf(d, wallOf.get(d.opening)));
      if (leaves.length) group.add(...leaves.map((l) => l.group));
      if (part.ceilings.list.length) group.add(ceilingMesh(part.ceilings));
      if (part.cables.length) group.add(...cableMeshes(part.cables));
      building.add(group);
      drawn.set(part.key, (known = { made, group, leaves: leaves.map((l) => l.leaf) }));
    }
    const at = offsets.value.get(part.floor)!;
    known.group.position.set(at.x, at.z, at.y);
  }
  poseLeaves();
  dress();
}
/** Layers and see-through walls: nothing has to be built again for those. */
function dress() {
  for (const { group } of drawn.values()) {
    for (const o of group.children) {
      const { layer, kind, wall } = o.userData as { layer?: SpaceLayer; kind?: string; wall?: string };
      if (layer) o.visible = ed.view[layer] && !(wall && hidden.has(wall));
      if (kind === 'ceiling') for (const mesh of o.children) (mesh as THREE.Mesh).material = mesh.userData.lowered ? (seeThrough.value ? materials.clearLowered : materials.lowered) : seeThrough.value ? materials.clearCeiling : materials.ceiling;
      if (kind === 'wall') for (const mesh of o.children) (mesh as THREE.Mesh).material = seeThrough.value ? materials.clearWall : hidden.has(mesh.userData.wall) ? materials.ghost : materials.wall;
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
    cam.updateMatrixWorld();
    cutAway();
    renderer.value.render(scene, cam);
    layOver();
  });
}
function shapeCameras() {
  const aspect = size.w / size.h || 1;
  perspective.aspect = aspect;
  perspective.updateProjectionMatrix();
  Object.assign(parallel, { left: -reach * aspect, right: reach * aspect, top: reach, bottom: -reach });
  parallel.updateProjectionMatrix();
}
/** The middle and size of the building, as it was when all of it was shown last. */
let whole = new THREE.Sphere(new THREE.Vector3(), 5);
const HALF = (ANGLE * Math.PI) / 360;
/** Shows everything, from where the chosen camera looks. */
function fit() {
  if (!controls) return;
  flight = null;
  room = null;
  const box = new THREE.Box3().setFromObject(building);
  const ball = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 5) : box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(ball.radius, 1);
  whole = new THREE.Sphere(ball.center.clone(), radius);
  const narrow = Math.min(1, size.w / size.h || 1);
  const away = camera.value === 'perspective' ? radius / Math.sin(Math.atan(Math.tan(HALF) * narrow)) : radius * 4;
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

  controls.touches.ONE = camera.value === 'top' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  controls.update();
  redraw();
}

// ---- turning the view
/** The pointer that turns the view, and where it was last. */
let grabbed: { id: number; x: number; y: number } | null = null;
/** What the view turns around, once it does. */
let turning: THREE.Vector3 | null = null;
const isTurning = ref(false);
const spaceDown = ref(false);
/** The first thing in sight at a point of the window. */
function seenAt(e: { clientX: number; clientY: number }): THREE.Vector3 | null {
  aim(e);
  return ray.intersectObjects(solidParts(true), true)[0]?.point ?? null;
}
/**
 * Brings what the camera turns and zooms around as far away as what is pointed at: then things follow the pointer when the
 * view slides, and zooming in goes on at an even pace. least: not closer than this, in meters.
 */
function reachFor(e: { clientX: number; clientY: number }, least: number) {
  if (!controls || camera.value !== 'perspective') return;
  const point = seenAt(e);
  const look = perspective.getWorldDirection(new THREE.Vector3());
  const away = point ? point.sub(perspective.position).dot(look) : controls.target.distanceTo(perspective.position);
  controls.target.copy(perspective.position).addScaledVector(look, Math.max(least, away));
}
/** What to turn around where nothing is pointed at. */
const middle = () => chosenBox?.getCenter(new THREE.Vector3()) ?? whole.center.clone();
function turn(e: PointerEvent) {
  if (!grabbed || !controls) return;
  if (!turning) {
    if (Math.hypot(e.clientX - grabbed.x, e.clientY - grabbed.y) <= STILL) return;
    turning = seenAt({ clientX: grabbed.x, clientY: grabbed.y }) ?? middle();
    isTurning.value = true;
    setHover(null);
    if (work.tool.value) work.point(null);
  }
  const step = (2 * Math.PI) / size.h;
  show(turnView(viewNow(), turning, -(e.clientX - grabbed.x) * step, -(e.clientY - grabbed.y) * step));
  Object.assign(grabbed, { x: e.clientX, y: e.clientY });
}
function stopTurning() {
  grabbed = null;
  if (!turning) return;
  turning = null;
  isTurning.value = false;
  redraw();
}
const viewNow = (): View => ({ position: cameraOf().position.clone(), target: controls!.target.clone(), zoom: parallel.zoom });
function show({ position, target, zoom }: View) {
  cameraOf().position.copy(position);
  controls!.target.copy(target);
  if (parallel.zoom !== zoom) {
    parallel.zoom = zoom;
    parallel.updateProjectionMatrix();
  }
  controls!.update();
  redraw();
}

// ---- going to another view
let flight: { from: View; to: View; start: number } | null = null;
const FLIGHT = 380;
function fly(now: number) {
  if (!flight || !controls) return;
  const k = Math.min(1, Math.max(0, now - flight.start) / FLIGHT);
  const { from, to } = flight;
  if (k >= 1) flight = null;
  else requestAnimationFrame(fly);
  show(viewBetween(from, to, eased(k)));
}
/** Looks at a point from this direction. half: half of the width and height that have to fit. most: how far away the camera can be. */
function goTo(target: THREE.Vector3, from: THREE.Vector3, half: { w: number; h: number }, most = Infinity) {
  if (!controls) return;
  const high = Math.max(half.h, half.w / (size.w / size.h || 1));
  const away = camera.value === 'perspective' ? Math.max(0.8, Math.min(most, high / Math.tan(HALF))) : whole.radius * 4;
  const to = { target, position: target.clone().addScaledVector(from.clone().normalize(), away), zoom: camera.value === 'perspective' ? parallel.zoom : reach / high };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return show(to);
  const running = !!flight;
  flight = { from: viewNow(), to, start: performance.now() };
  if (!running) requestAnimationFrame(fly);
}
/** From above, there are no sides to look from. */
async function leaveTop() {
  if (camera.value !== 'top') return;
  camera.value = 'perspective';
  await nextTick();
}
async function lookFrom(side: SideId) {
  if (side === 'top' && camera.value === 'top') return;
  await leaveTop();
  if (!controls) return;
  const r = canvas.value!.getBoundingClientRect();
  // What is in the middle now stays there, as large as it is.
  const target = seenAt({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }) ?? middle();
  const away = camera.value === 'perspective' ? target.distanceTo(perspective.position) * Math.tan(HALF) : reach / parallel.zoom;
  const from = new THREE.Vector3(...SIDES.find((s) => s.id === side)!.n);
  // Not quite straight up or down, so that the front stays at one edge.
  if (from.y) from.z = 2e-3;
  goTo(target, from, { w: 0, h: away });
}
/** Zooms to what is selected, or back to all of it. */
function zoomIn() {
  if (!controls || !chosenBox) return fit();
  const ball = chosenBox.getBoundingSphere(new THREE.Sphere());
  const now = viewNow();
  const size = Math.max(0.6, ball.radius) * 1.35;
  const there = now.target.distanceTo(ball.center) < 0.05 && (camera.value === 'perspective' ? Math.abs(now.position.distanceTo(now.target) - size / Math.tan(HALF)) < 0.05 : Math.abs(now.zoom - reach / size) < 0.01);
  if (there) return fit();
  goTo(ball.center.clone(), now.position.sub(now.target), { w: size, h: size });
}
const canFace = computed(() => !!work.selected.value || !!ed.selectedFace);
/** Straight in front of the selected door, window or wall, on the side that one is on. */
async function faceIt() {
  if (!canFace.value) return;
  await leaveTop();
  if (!controls) return;
  const chosen = work.selected.value;
  const face = ed.selectedFace;
  const at = offsets.value.get(ed.activeFloorId!);
  if (!at || (!chosen && !face)) return;
  const inSpace = (p: Pt3) => new THREE.Vector3(at.x + p.x, at.z + p.z, at.y + p.y);
  let target: THREE.Vector3;
  let from: THREE.Vector3;
  let half: { w: number; h: number };
  let start = 0.15;
  if (chosen) {
    const { spot } = chosen;
    target = inSpace(wallPoint(spot, (spot.from + spot.to) / 2, (spot.sill + spot.top) / 2));
    const eye = camera.value === 'perspective' ? perspective.position.clone().sub(target) : parallel.getWorldDirection(new THREE.Vector3()).negate();
    from = new THREE.Vector3(spot.normal.x, 0, spot.normal.y);
    if (eye.dot(from) < 0) from.negate();
    half = { w: (spot.to - spot.from) / 2, h: (spot.top - spot.sill) / 2 };
    start += spot.depth / 2 + liftOf(spot);
  } else {
    const scale = effectiveScale(ed.floor!);
    const { a, b, normal } = face!;
    const high = heightOf(face!);
    target = inSpace({ x: ((a.x + b.x) / 2) * scale, y: ((a.y + b.y) / 2) * scale, z: high / 2 });
    from = new THREE.Vector3(normal.x, 0, normal.y);
    half = { w: (Math.hypot(b.x - a.x, b.y - a.y) * scale) / 2, h: high / 2 };
  }
  // Not from behind what is in the way: that would hide it. Walls that make way do not count.
  ray.set(target.clone().addScaledVector(from, start), from);
  ray.far = Infinity;
  const parts = solidParts(true).filter((o) => wallMode.value === 'solid' || (o.userData.kind !== 'wall' && o.userData.layer !== 'openings'));
  const free = ray.intersectObjects(parts, true)[0]?.distance ?? Infinity;
  goTo(target, from, { w: half.w * 1.45, h: half.h * 1.45 }, free + start - 0.25);
}

function onWheel(e: WheelEvent) {
  flight = null;
  // One gets through a wall, too: it is not approached ever more slowly.
  if (!held) reachFor(e, 1.5);
}
function onKeyUp(e: KeyboardEvent) {
  if (e.code === 'Space') spaceDown.value = false;
}
const onBlur = () => void (spaceDown.value = false);
function onKeyDown(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (e.code === 'Space' && !t.closest('input:not([type=radio]), textarea, [role=combobox], [contenteditable], dialog')) {
    // Reached with Tab, a button is pressed with it.
    if (t.closest('button, a, input, [role=button]')?.matches(':focus-visible')) return;
    spaceDown.value = true;
    return e.preventDefault();
  }
  if (e.altKey || t.closest('input:not([type=radio]), textarea, [role=combobox], [contenteditable], dialog')) return;
  const key = e.key.toLowerCase();
  if (held) {
    if (key === 'escape') letGo();
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) ed.redo();
    else ed.undo();
    return;
  }
  if (key === 'escape') ed.tool === 'select' ? ed.selectSurface(null) : ed.setTool('select');
  else if (key === 'delete' || key === 'backspace') {
    if (ed.selection?.type === 'opening') ed.removeSelection();
  } else if (key === 'f') zoomIn();
  else if (key === 'l') faceIt();
  else if (ed.mode === 'plan' && KEYS[key]) ed.setTool(KEYS[key]);
}
/** The tools that work here, with the same keys as on the plan. */
const KEYS: Record<string, Tool> = { v: 'select', d: 'door', n: 'window', o: 'roller' };
const TOOL_NAME = { door: 'a door', window: 'a window', roller: 'a roller door' };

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
  watch([() => ({ ...ed.view }), wallMode], () => (dress(), dressCoats()));
  const finishes = () => JSON.stringify(floors.value.map((f) => [f.design.finishes, f.design.flooring, f.design.ceilings, f.design.ceilingSides]));
  watch([faces, finishes, () => ed.textures, () => JSON.stringify(ed.project?.settings.tiles)], coat, { immediate: true });
  watch([faces, finishes, hover, () => ed.selectedFace, () => ed.selectedArea, () => ed.selectedCeiling, () => ed.selectedSide, () => ed.selectedHatch, () => ed.view.walls, () => ed.view.ceilings, () => ed.view.openings, () => ed.selection, work.draft, dragging, () => ed.doorTypes], mark, { immediate: true });
  watch(work.tool, () => (work.point(null), setHover(null), redraw()));
  watch([() => ed.doorsOpen, () => floors.value.map((f) => f.design.openings.map((o) => ed.isDoorOpen(o.id)).join()).join()], swingDoors);
  watch([camera, scope, () => ed.spaceFloorId], fit, { flush: 'post' });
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
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
});
onBeforeUnmount(() => {
  gone = true;
  observer?.disconnect();
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('blur', onBlur);
  flight = null;
  cancelAnimationFrame(frame);
  cancelAnimationFrame(swinging);
  controls?.dispose();
  for (const { group } of drawn.values()) dispose(group);
  drawn.clear();
  Object.values(shapes).forEach((s) => s.dispose());
  for (const o of marks.children) (o as THREE.Mesh).geometry.dispose();
  for (const o of coats.children) (o as THREE.Mesh).geometry.dispose();
  for (const { material } of paints.values()) {
    material.map?.dispose();
    material.dispose();
  }
  Object.values(markMaterials).forEach((m) => m.dispose());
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
      <canvas ref="canvas" class="space" :class="{ pointing: hover, placing: work.tool.value, own: hover?.type === 'opening' && hover.key === ed.selection?.id && !ed.readOnly, dragging, free: spaceDown, turning: isTurning }" role="img" aria-label="The building in 3D" @wheel="onWheel" @mousedown.middle.prevent @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onLeave" @pointerleave="onLeave"></canvas>
      <SpaceHandles v-if="overlay" :overlay="overlay" @grab="hold" />
      <SpaceCube v-if="axes && !empty" :axes="axes" @look="lookFrom" />
      <div v-if="dragging" class="hint-bar floating" role="status">Hold Shift to move it freely · Esc to put it back</div>
      <div v-else-if="work.tool.value && !empty" class="hint-bar floating" role="status">Click a wall to put {{ TOOL_NAME[work.tool.value] }} there · Esc when done</div>
      <div v-else-if="empty" class="hint-bar floating" role="status">Nothing to show yet: draw walls in 2D first</div>
      <div v-else-if="loose.length" class="hint-bar floating" role="status">The place of {{ loose.join(', ') }} is a guess: line up the floors in 1 · Plan</div>
      <div class="views">
        <ChoiceGroup v-model="camera" class="floating" label="Camera" :options="CAMERAS" />
        <ChoiceGroup v-if="ed.project!.floors.length > 1" v-model="scope" class="floating" label="Floors" :options="SCOPES" />
        <ChoiceGroup v-model="wallMode" class="floating" label="Walls" :options="WALLS" />
        <ChoiceGroup v-if="anyDoors" class="floating" label="Doors" :options="DOORS" :model-value="ed.doorsOpen" @update:model-value="ed.openDoors" />
        <div class="group floating"><IconButton v-if="canFace" icon="straight" label="Look straight at it" keys="L" tip="up" @click="faceIt" /><IconButton icon="fit" :label="canFace ? 'Zoom to it, or to all' : 'Fit to view'" keys="F" tip="up" @click="zoomIn" /></div>
      </div>
    </template>
  </main>
</template>
