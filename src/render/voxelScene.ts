import * as THREE from "three";
import type { VoxelMap } from "../data";
import { meshHeroes, type BoxBuffers } from "../boxMesher";
import { buildLampRuns, CHUNK, meshLandmarks, type FaceBuffers } from "../mesher";
import type { DetailLevel, MeshReply, WorkerMessage } from "../mesher.worker";
import { DETAIL_CELL, EDGE_REACH, FINE_STEP, FRAME_STRIDE, LAMP_CELL, LANDMARK_CELL, LIGHT_DIVISOR } from "../shared/format";
import { computeSunDirection, mixAtmosphere, mixFallsColour } from "./atmosphere";
import { buildPaintTexels, buildPaletteTexels, PALETTE_SIZE } from "./palette";
import { TrafficLayer } from "./trafficLayer";
import { FRAGMENT, VERTEX } from "./shaders";

/** Phones have far less memory for meshes. */
const MAX_CACHED_MESHES = matchMedia("(pointer: coarse)").matches ? 180 : 420, FRAMES_PER_ROW = 1024, LEVELS: DetailLevel[] = [0, 1, 2, 4, 8];
/** Buildings may reach past the edge of their chunk, in columns. */
const OVERHANG = 40;
interface Chunk { x: number; y: number; box: THREE.Box3; shown: string | null }

function createDataTexture(data: Uint8Array | Float32Array, width: number, height: number, type: THREE.TextureDataType, filter: THREE.MagnificationTextureFilter): THREE.DataTexture {
  const texture = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, width, height, THREE.RGBAFormat, type);
  texture.magFilter = filter; texture.minFilter = filter as THREE.MinificationTextureFilter; texture.needsUpdate = true;
  return texture;
}

function packRgba(size: number, ...planes: ((i: number) => number)[]): Uint8Array {
  const out = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) planes.forEach((read, c) => { out[i * 4 + c] = read(i); });
  return out;
}

export class VoxelScene {
  readonly scene = new THREE.Scene();
  private readonly shared: Record<string, THREE.IUniform>;
  private readonly worker = new Worker(new URL("../mesher.worker.ts", import.meta.url), { type: "module" });
  private readonly meshes = new Map<string, THREE.Group>();
  private readonly pending = new Set<string>();
  private readonly chunks: Chunk[] = [];
  private readonly materials = new Map<number, THREE.RawShaderMaterial>();
  private readonly lamps: { slim: THREE.Mesh; wide: THREE.Mesh };
  private readonly turned: THREE.RawShaderMaterial;
  private readonly quad = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
  readonly traffic: TrafficLayer;
  private lastSeconds = 0;
  private night = 1;
  /** Visible chunks still waiting for their mesh at the current zoom. */
  private missing = Infinity;

  constructor(private readonly map: VoxelMap) {
    const { columnsX: w, columnsY: h, sun, places } = map.meta, lw = w / LIGHT_DIVISOR, lh = h / LIGHT_DIVISOR;
    const spots = ["croix", "menasen", "abenaquis"].map((id) => places.find((p) => p.id === id)!);
    this.shared = {
      uPalette: { value: createDataTexture(buildPaletteTexels(), PALETTE_SIZE, 3, THREE.FloatType, THREE.NearestFilter) },
      uPaints: { value: createDataTexture(buildPaintTexels(map.meta.paints), Math.max(1, map.meta.paints.length), 1, THREE.FloatType, THREE.NearestFilter) },
      uShade: { value: createDataTexture(packRgba(w * h, (i) => map.shadow[i]!, (i) => map.openness[i]!, (i) => map.ground[i]!, (i) => map.edges.road[i]!), w, h, THREE.UnsignedByteType, THREE.LinearFilter) },
      uEdges: { value: this.createEdgeTexture() }, uEdgeReach: { value: EDGE_REACH / map.meta.voxel },
      uLight: { value: createDataTexture(packRgba(lw * lh, (i) => map.light[i * 3]!, (i) => map.light[i * 3 + 1]!, (i) => map.light[i * 3 + 2]!), lw, lh, THREE.UnsignedByteType, THREE.LinearFilter) },
      uMapSize: { value: new THREE.Vector2(w, h) }, uSunDirection: { value: computeSunDirection(sun) }, uSunColour: { value: new THREE.Color() }, uSkyColour: { value: new THREE.Color() },
      uViewForward: { value: new THREE.Vector3(0, 0, 1) }, uNight: { value: 1 }, uTime: { value: 0 },
      uSpotPosition: { value: [...spots.map((p, i) => new THREE.Vector3(p.x, p.z + [12, 6, 4][i]!, p.y)), new THREE.Vector3(0, -999, 0)] },
      uSpotColour: { value: [new THREE.Color(1.5, 0.05, 0.04), new THREE.Color(0.4, 0.47, 0.58), new THREE.Color(), new THREE.Color(0, 0, 0)] },
      uSpotRadius: { value: [30, 14, 26, 1] }, uFallsA: { value: new THREE.Color() }, uFallsB: { value: new THREE.Color() },
    };
    for (let y = 0; y < h / CHUNK; y++) for (let x = 0; x < w / CHUNK; x++)
      this.chunks.push({ x, y, box: new THREE.Box3(new THREE.Vector3(x * CHUNK - OVERHANG, 0, y * CHUNK - OVERHANG), new THREE.Vector3((x + 1) * CHUNK + OVERHANG, 170, (y + 1) * CHUNK + OVERHANG)), shown: null });
    const { ground, top, groundMat, objectMat, storey, anchor } = map;
    this.post({ kind: "load", field: { width: w, height: h, ground, top, groundMat, objectMat, storey, anchor }, fineGround: map.fineGround, shapes: map.shapes, trees: map.trees });
    this.turned = this.createTurnedMaterial();
    this.worker.onmessage = ({ data }: MessageEvent<MeshReply>) => this.receiveMesh(data);
    this.traffic = new TrafficLayer(map.roads, w, h, this.shared); this.scene.add(this.traffic.group);
    this.lamps = { slim: this.createFaceMesh(meshLandmarks(buildLampRuns(map.lamps, true)), this.createMaterial(LAMP_CELL / map.meta.voxel, 1)), wide: this.createFaceMesh(meshLandmarks(buildLampRuns(map.lamps, false)), this.createMaterial(LANDMARK_CELL / map.meta.voxel, 1)) };
    this.scene.add(this.lamps.slim, this.lamps.wide, this.createFaceMesh(meshHeroes(map.heroes), this.turned), this.createFaceMesh(meshLandmarks(map.landmarks), this.createMaterial(LANDMARK_CELL / map.meta.voxel, 1)), this.createFaceMesh(meshLandmarks(map.details), this.createMaterial(DETAIL_CELL / map.meta.voxel, 1)));
  }

  private post(message: WorkerMessage): void { this.worker.postMessage(message); }

  private createEdgeTexture(): THREE.DataTexture {
    const { edges, meta } = this.map, texels = new Uint8Array(edges.path.length * 2);
    for (let i = 0; i < edges.path.length; i++) { texels[i * 2] = edges.parking[i]!; texels[i * 2 + 1] = edges.path[i]!; }
    const texture = new THREE.DataTexture(texels, meta.columnsX, meta.columnsY, THREE.RGFormat, THREE.UnsignedByteType);
    texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
    return texture;
  }

  /** `rise` is the height of one stored step, in units. */
  private createMaterial(unit: number, size: number, rise = 1): THREE.RawShaderMaterial {
    return new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, uniforms: { ...this.shared, uUnit: { value: unit }, uSize: { value: size }, uRise: { value: rise } } });
  }

  private createTurnedMaterial(): THREE.RawShaderMaterial {
    const { frames } = this.map.shapes, rows = Math.ceil(frames.length / FRAME_STRIDE / FRAMES_PER_ROW), texels = new Float32Array(rows * FRAMES_PER_ROW * FRAME_STRIDE); texels.set(frames);
    const material = this.createMaterial(1, 1); material.defines = { TURNED: "" };
    material.uniforms.uFrames = { value: createDataTexture(texels, FRAMES_PER_ROW * 2, rows, THREE.FloatType, THREE.NearestFilter) };
    const colours = new Uint8Array(rows * FRAMES_PER_ROW * FRAME_STRIDE); colours.set(this.map.colours, this.map.shapes.firstFrame * 8);
    material.uniforms.uColours = { value: createDataTexture(colours, FRAMES_PER_ROW * 2, rows, THREE.UnsignedByteType, THREE.NearestFilter) };
    return material;
  }

  private createFaceMesh(faces: FaceBuffers | BoxBuffers, material: THREE.Material): THREE.Mesh {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(this.quad.index); geometry.setAttribute("position", this.quad.getAttribute("position"));
    const position = new THREE.InstancedBufferAttribute(faces.position, 4), look = new THREE.InstancedBufferAttribute(faces.look, 4);
    position.gpuType = look.gpuType = THREE.IntType;
    geometry.setAttribute("aPosition", position); geometry.setAttribute("aLook", look);
    if ("frame" in faces) { const frame = new THREE.InstancedBufferAttribute(faces.frame, 1); frame.gpuType = THREE.IntType; geometry.setAttribute("aFrame", frame); }
    geometry.instanceCount = faces.count;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    return mesh;
  }

  private receiveMesh({ key, level, faces, boxes }: MeshReply): void {
    const factor = level || 1, rise = level <= 1 ? FINE_STEP / this.map.meta.voxel : 1, group = new THREE.Group();
    if (!this.materials.has(factor)) this.materials.set(factor, this.createMaterial(1, factor, rise));
    group.add(this.createFaceMesh(faces, this.materials.get(factor)!), ...boxes.filter((b) => b.count).map((b) => this.createFaceMesh(b, this.turned)));
    group.visible = false; this.meshes.set(key, group); this.pending.delete(key); this.scene.add(group);
  }

  /** Shows the right level of detail per visible chunk and asks the worker for missing ones, nearest first. */
  updateDetail(camera: THREE.OrthographicCamera, pixelsPerColumn: number): void {
    const level: DetailLevel = pixelsPerColumn >= 4.5 ? 0 : pixelsPerColumn >= 2.4 ? 1 : pixelsPerColumn >= 0.7 ? 2 : pixelsPerColumn >= 0.35 ? 4 : 8;
    this.traffic.updateDetail(pixelsPerColumn);
    this.lamps.slim.visible = level === 0; this.lamps.wide.visible = level !== 0;
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const wanted: { key: string; chunk: Chunk; distance: number }[] = [], forward = camera.getWorldDirection(new THREE.Vector3());
    for (const chunk of this.chunks) {
      if (chunk.shown) this.meshes.get(chunk.shown)!.visible = false;
      if (!frustum.intersectsBox(chunk.box)) { chunk.shown = null; continue; }
      const key = `${level}:${chunk.x}:${chunk.y}`, fallback = LEVELS.map((f) => `${f}:${chunk.x}:${chunk.y}`).find((k) => this.meshes.has(k));
      const shown = this.meshes.has(key) ? key : fallback ?? null;
      chunk.shown = shown;
      if (shown) { const mesh = this.meshes.get(shown)!; mesh.visible = true; this.meshes.delete(shown); this.meshes.set(shown, mesh); }
      if (shown !== key && !this.pending.has(key)) wanted.push({ key, chunk, distance: new THREE.Vector3().crossVectors(chunk.box.getCenter(new THREE.Vector3()).sub(camera.position), forward).length() });
    }
    this.missing = wanted.length;
    wanted.sort((a, b) => a.distance - b.distance);
    for (const { key, chunk } of wanted.slice(0, Math.max(0, 4 - this.pending.size))) { this.pending.add(key); this.post({ kind: "mesh", key, chunkX: chunk.x, chunkY: chunk.y, level }); }
    this.evictMeshes();
  }

  private evictMeshes(): void {
    for (const [key, mesh] of this.meshes) {
      if (this.meshes.size <= MAX_CACHED_MESHES) return;
      if (mesh.visible) continue;
      this.scene.remove(mesh); for (const part of mesh.children) (part as THREE.Mesh).geometry.dispose(); this.meshes.delete(key);
    }
  }

  isSettled(): boolean { return this.pending.size === 0 && this.missing === 0; }
  countVisibleFaces(): number { let n = 0; for (const m of this.meshes.values()) if (m.visible) for (const part of m.children) n += ((part as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount; return n; }

  setTimeOfDay(time: number): void {
    const mood = mixAtmosphere(time);
    this.night = mood.night;
    this.scene.background = mood.background;
    this.shared.uSunColour!.value = mood.sun; this.shared.uSkyColour!.value = mood.sky; this.shared.uNight!.value = mood.night;
  }

  animate(seconds: number, camera: THREE.Camera): void {
    this.traffic.animate(seconds - this.lastSeconds); this.lastSeconds = seconds;
    this.shared.uTime!.value = seconds;
    camera.getWorldDirection(this.shared.uViewForward!.value as THREE.Vector3);
    const main = mixFallsColour(seconds), second = mixFallsColour(seconds + 9);
    this.shared.uFallsA!.value = main; this.shared.uFallsB!.value = second;
    (this.shared.uSpotColour!.value as THREE.Color[])[2] = main.clone().multiplyScalar(0.8 * this.night);
  }

  readGroundHeight(x: number, y: number): number {
    const { columnsX: w, columnsY: h } = this.map.meta, c = Math.min(w - 1, Math.max(0, Math.floor(x))), r = Math.min(h - 1, Math.max(0, Math.floor(y)));
    return this.map.ground[r * w + c]!;
  }
}
