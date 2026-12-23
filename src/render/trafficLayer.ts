import * as THREE from "three";
import { Mat } from "../shared/materials";
import { buildRoadGraph, TrafficSimulation } from "../traffic/simulation";
import { BEAM_FRAGMENT, BEAM_VERTEX, CAR_VERTEX, FRAGMENT } from "./shaders";

const CAR_COUNT = 3200, VOXEL = 2;
/** Rough shares, by eye from a few car parks on the 2023 aerial photos: mostly white, black and grey, then red and blue. */
const TINTS: [string, number][] = [["#e4e6e8", 26], ["#17191d", 22], ["#6e747b", 18], ["#a9aeb4", 13], ["#9c1f1d", 9], ["#1f3c70", 8], ["#3f4a43", 2], ["#7a5a3a", 2]];

/** Boxes of one car in metres: x forward, y up, z to the right. */
const PARTS: { material: number; from: [number, number, number]; to: [number, number, number] }[] = [
  { material: Mat.CarBody, from: [-2.2, 0.35, -0.9], to: [2.2, 0.95, 0.9] }, { material: Mat.CarGlass, from: [-1.7, 0.95, -0.78], to: [0.9, 1.42, 0.78] }, { material: Mat.CarBody, from: [-1.55, 1.42, -0.78], to: [0.7, 1.56, 0.78] },
  ...([-1.4, 1.4] as const).flatMap((x) => ([-0.92, 0.62] as const).map((z) => ({ material: Mat.Tyre, from: [x - 0.33, 0, z] as [number, number, number], to: [x + 0.33, 0.62, z + 0.3] as [number, number, number] }))),
  ...([-0.82, 0.42] as const).flatMap((z) => [{ material: Mat.Headlight, from: [2.2, 0.55, z] as [number, number, number], to: [2.27, 0.8, z + 0.4] as [number, number, number] }, { material: Mat.TailLight, from: [-2.27, 0.6, z] as [number, number, number], to: [-2.2, 0.84, z + 0.4] as [number, number, number] }]),
];
/** Face id, normal and the four corners (0 = from, 1 = to). */
const SIDES: { face: number; normal: [number, number, number]; corners: [number, number, number][] }[] = [
  { face: 0, normal: [0, 1, 0], corners: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]] }, { face: 1, normal: [1, 0, 0], corners: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]] }, { face: 2, normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { face: 3, normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] }, { face: 4, normal: [0, 0, -1], corners: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] },
];

function buildCarGeometry(): THREE.InstancedBufferGeometry {
  const position: number[] = [], normal: number[] = [], look: number[] = [], index: number[] = [];
  for (const { material, from, to } of PARTS) for (const side of SIDES) {
    const first = position.length / 3;
    for (const corner of side.corners) { corner.forEach((c, axis) => position.push(c ? to[axis]! : from[axis]!)); normal.push(...side.normal); look.push(material, side.face); }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(index); geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute("aNormal", new THREE.Float32BufferAttribute(normal, 3)); geometry.setAttribute("aPart", new THREE.Float32BufferAttribute(look, 2));
  return geometry;
}

/** Draws the cars and, at night, the light they throw on the road. */
export class TrafficLayer {
  readonly group = new THREE.Group();
  readonly simulation: TrafficSimulation;
  private readonly places: THREE.InstancedBufferAttribute;
  private readonly isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(roads: Uint16Array, columnsX: number, columnsY: number, shared: Record<string, THREE.IUniform>) {
    this.simulation = new TrafficSimulation(buildRoadGraph(roads, columnsX * VOXEL, columnsY * VOXEL), CAR_COUNT);
    const count = this.simulation.cars.length, shapes = new Float32Array(count * 4), total = TINTS.reduce((n, [, share]) => n + share, 0);
    this.places = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < count; i++) {
      let pick = Math.random() * total; const tint = new THREE.Color((TINTS.find(([, share]) => (pick -= share) <= 0) ?? TINTS[0]!)[0]), isTall = Math.random() < 0.55;   // SUVs and pickups
      shapes.set([tint.r, tint.g, tint.b, isTall ? 1.2 : 1], i * 4);
    }
    const cars = buildCarGeometry(), beams = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    beams.setIndex(quad.index); beams.setAttribute("position", quad.getAttribute("position"));
    cars.setAttribute("aPlace", this.places); cars.setAttribute("aShape", new THREE.InstancedBufferAttribute(shapes, 4)); beams.setAttribute("aPlace", this.places); cars.instanceCount = beams.instanceCount = count;
    const body = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: CAR_VERTEX, fragmentShader: FRAGMENT, defines: { CAR: "" }, side: THREE.DoubleSide, uniforms: { ...shared, uUnit: { value: 0.5 }, uSize: { value: 1 }, uRise: { value: 1 } } });
    const glow = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: shared });
    for (const mesh of [new THREE.Mesh(cars, body), new THREE.Mesh(beams, glow)]) { mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; this.group.add(mesh); }
    this.writePlaces();
  }

  /** Hides cars once they shrink under two pixels. */
  updateDetail(pixelsPerColumn: number): void { this.group.visible = pixelsPerColumn > 1.1; }

  animate(delta: number): void {
    if (this.isStill || !this.group.visible) return;
    this.simulation.step(Math.min(0.1, delta)); this.writePlaces();
  }

  private writePlaces(): void {
    const { array } = this.places;
    this.simulation.cars.forEach((car, i) => { array[i * 4] = car.x / VOXEL; array[i * 4 + 1] = car.z / VOXEL; array[i * 4 + 2] = car.y / VOXEL; array[i * 4 + 3] = car.heading; });
    this.places.needsUpdate = true;
  }
}
