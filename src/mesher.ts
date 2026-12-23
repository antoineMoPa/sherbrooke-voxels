import { FINE_BIAS, FINE_STEP, LAMP_CELL, LAMP_STRIDE, LANDMARK_STRIDE } from "./shared/format";
import { isTreeMaterial, Mat } from "./shared/materials";

export const CHUNK = 256;
export const EDGE_MATERIAL = 90;
export const Face = { Top: 0, East: 1, West: 2, South: 3, North: 4 } as const;

export interface ColumnField { width: number; height: number; /** Heights in voxels, or in FINE_STEP units when `isFine`. */ ground: Uint8Array | Uint16Array; top: Uint8Array | Uint16Array; isFine?: boolean; groundMat: Uint8Array; objectMat: Uint8Array; storey: Uint8Array; anchor: Uint8Array }
/**
 * One instance per visible face.
 * Terrain: position (x, y, z | windowAnchor << 8, run), look (material, face, occlusion, touchesGround | storeyDecimetres << 1).
 * Landmarks: position (x, y, z, run), look (material, face, paint low byte, paint high byte).
 */
export interface FaceBuffers { position: Uint16Array; look: Uint8Array; count: number }

class FaceWriter {
  private position = new Uint16Array(4 * 65536);
  private look = new Uint8Array(4 * 65536);
  private count = 0;

  addFace(x: number, y: number, z: number, run: number, material: number, face: number, third: number, fourth: number): void {
    const o = this.count * 4;
    if (o === this.position.length) {
      const position = new Uint16Array(o * 2), look = new Uint8Array(o * 2);
      position.set(this.position); look.set(this.look); this.position = position; this.look = look;
    }
    this.position[o] = x; this.position[o + 1] = y; this.position[o + 2] = z; this.position[o + 3] = run;
    this.look[o] = material; this.look[o + 1] = face; this.look[o + 2] = third; this.look[o + 3] = fourth;
    this.count++;
  }

  finish(): FaceBuffers { return { position: this.position.slice(0, this.count * 4), look: this.look.slice(0, this.count * 4), count: this.count }; }
}

/** Copies a field without the objects whose material matches; their columns fall back to the ground. */
export function clearObjects(field: ColumnField, isCleared: (material: number) => boolean): ColumnField {
  const top = field.top.slice(), objectMat = field.objectMat.slice();
  for (let i = 0; i < top.length; i++) if (objectMat[i] && isCleared(objectMat[i]!)) { objectMat[i] = 0; top[i] = field.ground[i]!; }
  return { ...field, top, objectMat };
}

/** Rebuilds the 0.5 m ground of the close-up view. It holds no building, so it needs no windows. */
export function refineField(field: ColumnField, correction: Uint8Array): ColumnField {
  const steps = 2 / FINE_STEP, size = field.ground.length, ground = new Uint16Array(size), top = new Uint16Array(size);
  for (let i = 0; i < size; i++) { ground[i] = Math.max(0, field.ground[i]! * steps + correction[i]! - FINE_BIAS); top[i] = field.objectMat[i] ? Math.max(ground[i]! + 1, field.top[i]! * steps) : ground[i]!; }
  return { ...field, ground, top, storey: new Uint8Array(size), anchor: new Uint8Array(size), isFine: true };
}

/** Merges `factor`² columns into one: buildings win when they cover half the block, trees a quarter, materials go by majority. */
export function downsampleField(field: ColumnField, factor: number): ColumnField {
  if (factor === 1) return field;
  const width = Math.floor(field.width / factor), height = Math.floor(field.height / factor), size = width * height, area = factor * factor;
  const out: ColumnField = { width, height, ground: new Uint8Array(size), top: new Uint8Array(size), groundMat: new Uint8Array(size), objectMat: new Uint8Array(size), storey: new Uint8Array(size), anchor: new Uint8Array(size) };
  const votes = new Float32Array(256);
  for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o++) {
    let ground = 0, top = 0, objects = 0, storey = 0, anchor = 0, bestGround = 0, bestObject = 0;
    votes.fill(0);
    for (let b = 0; b < factor; b++) for (let a = 0; a < factor; a++) {
      const i = (y * factor + b) * field.width + x * factor + a, g = field.groundMat[i]!, m = field.objectMat[i]!;
      ground += field.ground[i]!;
      votes[g] = votes[g]! + (g === Mat.Road || g === Mat.Water ? 1.6 : 1);
      if (votes[g]! > votes[bestGround]!) bestGround = g;
      if (field.storey[i]) { storey = field.storey[i]!; anchor = field.anchor[i]!; }
      if (m) { objects++; top += field.top[i]!; votes[m] = votes[m]! + (m >= 30 ? 1.5 : 1); if (votes[m]! > votes[bestObject]! || !bestObject) bestObject = m; }
    }
    out.ground[o] = Math.round(ground / area); out.groundMat[o] = bestGround;
    const isObject = objects * (isTreeMaterial(bestObject) ? 4 : 2) >= area && objects > 0;
    out.objectMat[o] = isObject ? bestObject : 0;
    if (isObject && bestObject >= 30) { out.storey[o] = storey; out.anchor[o] = anchor; }
    // Far trees spread their volume over the whole block, so woods do not bulk up when the view zooms out.
    const share = isTreeMaterial(bestObject) ? objects / area : 1, mean = isObject ? top / objects : 0;
    out.top[o] = isObject ? Math.max(out.ground[o]! + 1, Math.round(out.ground[o]! + (mean - out.ground[o]!) * share)) : out.ground[o]!;
  }
  return out;
}

const NEIGHBOURS = [[Face.East, 1, 0], [Face.West, -1, 0], [Face.South, 0, 1], [Face.North, 0, -1]] as const;

/** Emits only visible faces of one chunk. Vertical runs of one material become a single face. */
export function meshChunk(field: ColumnField, chunkX: number, chunkY: number, factor: number): FaceBuffers {
  const writer = new FaceWriter(), span = CHUNK / factor, { width, height, top, ground, groundMat, objectMat, storey, anchor } = field;
  const read = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : top[y * width + x]!), shy = field.isFine ? 1 : 0;   // half-metre steps cast no corner shade
  for (let y = chunkY * span; y < Math.min(height, (chunkY + 1) * span); y++) for (let x = chunkX * span; x < Math.min(width, (chunkX + 1) * span); x++) {
    const i = y * width + x, h = top[i]!, g = ground[i]!, object = objectMat[i]!, floor = groundMat[i]!;
    const n = +(read(x, y - 1) > h + shy), s = +(read(x, y + 1) > h + shy), w = +(read(x - 1, y) > h + shy), e = +(read(x + 1, y) > h + shy);
    const corner = (a: number, b: number, dx: number, dy: number) => (a && b ? 3 : a + b + +(read(x + dx, y + dy) > h + shy));
    const occlusion = corner(w, n, -1, -1) | (corner(e, n, 1, -1) << 2) | (corner(w, s, -1, 1) << 4) | (corner(e, s, 1, 1) << 6);
    writer.addFace(x * factor, y * factor, h, 0, object || floor, Face.Top, occlusion, 0);
    for (const [face, dx, dy] of NEIGHBOURS) {
      const isEdge = x + dx < 0 || y + dy < 0 || x + dx >= width || y + dy >= height, low = read(x + dx, y + dy);
      if (low >= h) continue;
      if (low < g) writer.addFace(x * factor, y * factor, low, g - low, isEdge ? EDGE_MATERIAL : floor, face, 0, 1);
      if (h > g) writer.addFace(x * factor, y * factor, Math.max(low, g) | (anchor[i]! << 8), h - Math.max(low, g), object, face, 0, (low <= g ? 1 : 0) | (Math.min(127, storey[i]!) << 1));
    }
  }
  return writer.finish();
}

/** Expands landmark runs into their visible faces. */
export function meshLandmarks(runs: Uint16Array): FaceBuffers {
  const writer = new FaceWriter();
  for (let o = 0; o < runs.length; o += LANDMARK_STRIDE) {
    const x = runs[o]!, y = runs[o + 1]!, z = runs[o + 2]!, h = runs[o + 3]!, material = runs[o + 4]! & 255, faces = runs[o + 4]! >> 8 || 31, low = runs[o + 5]! & 255, high = runs[o + 5]! >> 8;
    if (faces & 1) writer.addFace(x, y, z + h, 0, material, Face.Top, low, high);
    for (const [face] of NEIGHBOURS) if (faces & (1 << face)) writer.addFace(x, y, z, h, material, face, low, high);
  }
  return writer.finish();
}

/** Expands lamps into runs: slim posts for close views, 1 m posts that still show from afar. */
export function buildLampRuns(lamps: Uint16Array, isSlim: boolean): Uint16Array {
  const runs: number[] = [], scale = 1 / LAMP_CELL;
  for (let o = 0; o < lamps.length; o += LAMP_STRIDE) {
    const x = lamps[o]!, y = lamps[o + 1]!, ground = lamps[o + 2]!, height = lamps[o + 3]! & 255, head = lamps[o + 3]! >> 8 ? Mat.NeonWhite : Mat.LampAmber;
    if (!isSlim) { const u = Math.floor(x / scale), v = Math.floor(y / scale), z = Math.round(ground / scale); runs.push(u, v, z, height, Mat.Steel, 0, u, v, z + height, 1, head, 0); continue; }
    runs.push(x, y, Math.max(0, ground - 4), height * scale + 4, Mat.Steel, 0);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (x + a >= 0 && y + b >= 0) runs.push(x + a, y + b, ground + height * scale, 2, head, 0);
  }
  return Uint16Array.from(runs);
}
