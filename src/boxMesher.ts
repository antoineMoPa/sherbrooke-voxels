import { CHUNK, Face } from "./mesher";
import { FRAME_STRIDE, HERO_STRIDE, TREE_CELL, TREE_STRIDE } from "./shared/format";
import { Mat } from "./shared/materials";

/**
 * Faces on turned grids, one instance each.
 * position (x, y, z, run) in local cells; look (material, face, span, second span) or (material, face, paint low, paint high) for hero paints; frame = row in the frame table.
 */
export interface BoxBuffers { position: Uint16Array; look: Uint8Array; frame: Uint32Array; count: number }
export interface ShapeTable { frames: Float32Array; sizes: Uint16Array; cells: Uint8Array; /** Frame row of the first building. */ firstFrame: number }

const MAX_SPAN = 255, VOXEL = 2;
/** Height differences below this are roof slopes, above it they are walls. In metres. */
const ROOF_STEP = 1.6;

export class BoxWriter {
  private readonly position: number[] = []; private readonly look: number[] = []; private readonly frame: number[] = [];
  addFace(x: number, y: number, z: number, run: number, material: number, face: number, third: number, fourth: number, frame: number): void { this.position.push(x, y, z, run); this.look.push(material, face, third, fourth); this.frame.push(frame); }
  /** Adds the top and four sides of a box; nothing in the city is seen from below. */
  addBox(x: number, y: number, z: number, w: number, d: number, h: number, material: number, frame: number): void {
    this.addFace(x, y, z + h, 0, material, Face.Top, w, d, frame);
    this.addFace(x + w - 1, y, z, h, material, Face.East, d, 1, frame); this.addFace(x, y, z, h, material, Face.West, d, 1, frame);
    this.addFace(x, y + d - 1, z, h, material, Face.South, w, 1, frame); this.addFace(x, y, z, h, material, Face.North, w, 1, frame);
  }
  finish(): BoxBuffers { return { position: Uint16Array.from(this.position), look: Uint8Array.from(this.look), frame: Uint32Array.from(this.frame), count: this.frame.length }; }
}

/** Meshes one building's height grid, merging flat roof patches and equal wall strips. */
export function meshShape(writer: BoxWriter, cells: Uint8Array, width: number, depth: number, cell: number, wall: number, frame: number): void {
  const read = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= depth ? 0 : cells[y * width + x]!), done = new Uint8Array(cells.length);
  for (let y = 0; y < depth; y++) for (let x = 0; x < width; x++) {
    const h = read(x, y); if (!h || done[y * width + x]) continue;
    const isFree = (u: number, v: number) => read(u, v) === h && !done[v * width + u];
    let w = 1, d = 1; while (w < MAX_SPAN && isFree(x + w, y)) w++;
    grow: while (d < MAX_SPAN) { for (let u = x; u < x + w; u++) if (!isFree(u, y + d)) break grow; d++; }
    for (let v = y; v < y + d; v++) done.fill(1, v * width + x, v * width + x + w);
    writer.addFace(x, y, h, 0, wall, Face.Top, w, d, frame);
  }
  for (const [face, dx, dy] of [[Face.East, 1, 0], [Face.West, -1, 0], [Face.South, 0, 1], [Face.North, 0, -1]] as const) {
    const lanes = dx ? width : depth, length = dx ? depth : width;
    for (let lane = 0; lane < lanes; lane++) for (let k = 0; k < length; ) {
      const at = (n: number) => (dx ? [lane, n] : [n, lane]) as [number, number], [x, y] = at(k), h = read(x, y), low = read(x + dx, y + dy);
      if (h <= low) { k++; continue; }
      let span = 1; for (; k + span < length && span < MAX_SPAN; span++) { const [u, v] = at(k + span); if (read(u, v) !== h || read(u + dx, v + dy) !== low) break; }
      writer.addFace(x, y, low, h - low, low && (h - low) * cell < ROOF_STEP ? Mat.RoofStep : wall, face, span, 1, frame); k += span;
    }
  }
}

/** Groups shapes and trees by map chunk once, then meshes chunks on demand. */
export class BoxMesher {
  private readonly shapesByChunk = new Map<string, { index: number; offset: number }[]>(); private readonly treesByChunk = new Map<string, number[]>();
  constructor(private readonly shapes: ShapeTable, private readonly trees: Uint16Array) {
    const file = <T>(map: Map<string, T[]>, x: number, y: number, item: T) => { const key = `${Math.floor(x / CHUNK)}:${Math.floor(y / CHUNK)}`, list = map.get(key); if (list) list.push(item); else map.set(key, [item]); };
    for (let i = 0, offset = 0; i * 3 < shapes.sizes.length; i++) { const f = (shapes.firstFrame + i) * FRAME_STRIDE; file(this.shapesByChunk, shapes.frames[f]!, shapes.frames[f + 1]!, { index: i, offset }); offset += shapes.sizes[i * 3]! * shapes.sizes[i * 3 + 1]!; }
    for (let o = 0; o < trees.length; o += TREE_STRIDE) file(this.treesByChunk, (trees[o]! * TREE_CELL) / VOXEL, (trees[o + 1]! * TREE_CELL) / VOXEL, o);
  }

  meshBuildings(chunkX: number, chunkY: number): BoxBuffers {
    const writer = new BoxWriter(), { sizes, cells, frames, firstFrame } = this.shapes;
    for (const { index, offset } of this.shapesByChunk.get(`${chunkX}:${chunkY}`) ?? []) {
      const width = sizes[index * 3]!, depth = sizes[index * 3 + 1]!, frame = firstFrame + index;
      meshShape(writer, cells.subarray(offset, offset + width * depth), width, depth, frames[frame * FRAME_STRIDE + 4]! * VOXEL, sizes[index * 3 + 2]!, frame);
    }
    return writer.finish();
  }

  /** `isSimple` draws far trees with fewer limbs. */
  meshTrees(chunkX: number, chunkY: number, isSimple: boolean): BoxBuffers {
    const writer = new BoxWriter();
    for (const o of this.treesByChunk.get(`${chunkX}:${chunkY}`) ?? []) {
      const [x, y, rise, crown] = this.trees.subarray(o, o + TREE_STRIDE) as unknown as [number, number, number, number], z = ((rise & 255) * VOXEL) / TREE_CELL, height = Math.max(4, rise >> 8), radius = Math.max(2, crown & 255);
      if (crown & 256) growConifer(writer, x, y, z, height, radius); else growBareTree(writer, x, y, z, height, radius, isSimple);
    }
    return writer.finish();
  }
}

/** Stacks shrinking square tiers around a short trunk. */
function growConifer(writer: BoxWriter, x: number, y: number, z: number, height: number, radius: number): void {
  const tiers = Math.min(6, Math.max(3, Math.round(height / 5))), skirt = Math.max(1, Math.round(height * 0.12)), tall = (height - skirt) / tiers;
  writer.addBox(x, y, z, 1, 1, skirt, Mat.Bark, 0);
  for (let t = 0; t < tiers; t++) { const r = Math.max(0, Math.round(radius * (1 - t / tiers))), from = Math.round(skirt + t * tall), to = Math.round(skirt + (t + 1) * tall); writer.addBox(Math.max(0, x - r), Math.max(0, y - r), z + from, 2 * r + 1, 2 * r + 1, Math.max(1, to - from), Mat.Conifer, 0); }
}

/** Draws a trunk with limbs that rise as they spread. Position, height and spread are measured; the limbs are not. */
function growBareTree(writer: BoxWriter, x: number, y: number, z: number, height: number, radius: number, isSimple: boolean): void {
  const random = (k: number) => { const v = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453; return v - Math.floor(v); };
  writer.addBox(x, y, z, 1, 1, Math.max(3, Math.round(height * 0.85)), Mat.Bark, 0);
  const limbs = isSimple ? 4 : Math.min(9, 4 + Math.round(radius / 2)), turn = random(0) * 6.283;
  for (let k = 0; k < limbs; k++) {
    const angle = turn + k * 2.4, start = height * (0.32 + (0.45 * k) / limbs), reach = radius * (1 - (0.55 * k) / limbs) * (0.8 + 0.35 * random(k + 1)), climb = Math.min(height - start, reach * (0.9 + 0.7 * random(k + 20)));
    for (const [from, to] of isSimple ? [[0.3, 0.8]] as const : [[0.15, 0.55], [0.55, 1]] as const) {
      const u = Math.round(Math.cos(angle) * reach * to), v = Math.round(Math.sin(angle) * reach * to), low = Math.round(start + climb * from), high = Math.max(low + 1, Math.round(start + climb * to)), px = x + u, py = y + v;
      if (px >= 0 && py >= 0) writer.addBox(px, py, z + low, 1, 1, high - low, Mat.Twig, 0);
    }
  }
}

/** Expands hero runs (landmark runs plus a frame row) into their visible faces. */
export function meshHeroes(runs: Uint16Array): BoxBuffers {
  const writer = new BoxWriter();
  for (let o = 0; o < runs.length; o += HERO_STRIDE) {
    const [x, y, z, h, look, paint, frame] = runs.subarray(o, o + HERO_STRIDE) as unknown as [number, number, number, number, number, number, number], faces = look >> 8 || 31;
    for (let face = 0; face < 5; face++) if (faces & (1 << face)) writer.addFace(x, y, face ? z : z + h, face ? h : 0, look & 255, face, paint & 255, paint >> 8, frame);
  }
  return writer.finish();
}
