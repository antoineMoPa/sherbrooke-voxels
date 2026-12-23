import { TREE_CELL } from "../src/shared/format";
import { Mat } from "../src/shared/materials";
import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";

/** Position in grid columns, sizes in metres. */
export interface Tree { x: number; y: number; ground: number; height: number; radius: number; isConifer: boolean }

/** Share of a crown radius kept in the far view: bare winter crowns let the snow and the houses show. */
const BARE_CORE = 0.55;
const HARD_GROUND = new Set<number>([Mat.Road, Mat.Parking, Mat.Rail, Mat.Water, Mat.Ice]);

function hashCell(i: number): number { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

/** Moves a trunk off the pavement: street trees lean over the road, but do not grow in it. */
function findPlantingCell(i: number, groundMat: Uint8Array, blocked: Uint8Array): number {
  if (!HARD_GROUND.has(groundMat[i]!) && !blocked[i]) return i;
  for (let reach = 1; reach <= 3; reach++) for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) { const j = i + b * COLUMNS_X + a; if (j >= 0 && j < groundMat.length && !HARD_GROUND.has(groundMat[j]!) && !blocked[j]) return j; }
  return -1;
}

/** Splits the canopy into single trees: one per lidar peak, spaced by a crown radius that grows with height. */
export function findTrees(objectMat: Uint8Array, top: Float32Array, ground: Float32Array, groundMat: Uint8Array, blocked: Uint8Array): Tree[] {
  const isTree = (i: number) => objectMat[i] === Mat.Conifer || objectMat[i] === Mat.Deciduous, peaks: number[] = [];
  for (let y = 1; y < COLUMNS_Y - 1; y++) for (let x = 1; x < COLUMNS_X - 1; x++) {
    const i = y * COLUMNS_X + x; if (!isTree(i)) continue;
    let isPeak = true;
    for (let b = -1; b <= 1 && isPeak; b++) for (let a = -1; a <= 1; a++) { const j = i + b * COLUMNS_X + a; if (j !== i && isTree(j) && (top[j]! > top[i]! || (top[j] === top[i] && j < i))) { isPeak = false; break; } }
    if (isPeak) peaks.push(i);
  }
  peaks.sort((a, b) => top[b]! - ground[b]! - top[a]! + ground[a]!);
  const taken = new Uint8Array(objectMat.length), trees: Tree[] = [];
  for (const i of peaks) {
    if (taken[i]) continue;
    const height = Math.min(35, top[i]! - ground[i]!), isConifer = objectMat[i] === Mat.Conifer, radius = Math.min(isConifer ? 3 : 4.5, Math.max(1.5, height * (isConifer ? 0.17 : 0.24))), reach = Math.ceil((radius * 0.9) / VOXEL);
    for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) if (Math.hypot(a, b) * VOXEL <= radius * 0.9 + 0.5) { const j = i + b * COLUMNS_X + a; if (j >= 0 && j < taken.length) taken[j] = 1; }
    const spot = findPlantingCell(i, groundMat, blocked); if (spot < 0) continue;
    trees.push({ x: (spot % COLUMNS_X) + 0.2 + 0.6 * hashCell(spot), y: Math.floor(spot / COLUMNS_X) + 0.2 + 0.6 * hashCell(spot + 77), ground: ground[spot]!, height, radius, isConifer });
  }
  return trees;
}

/** Clears bare canopy from the height field except around each crown's middle. */
export function thinBareCanopy(trees: Tree[], objectMat: Uint8Array, top: Float32Array, ground: Float32Array): number {
  const keep = new Uint8Array(objectMat.length); let cleared = 0;
  for (const t of trees) if (!t.isConifer) {
    const r = Math.max(0.75, (t.radius * BARE_CORE) / VOXEL);
    for (let y = Math.floor(t.y - r); y <= t.y + r; y++) for (let x = Math.floor(t.x - r); x <= t.x + r; x++) if (Math.hypot(x + 0.5 - t.x, y + 0.5 - t.y) <= r && x >= 0 && y >= 0 && x < COLUMNS_X && y < COLUMNS_Y) keep[y * COLUMNS_X + x] = 1;
  }
  for (let i = 0; i < objectMat.length; i++) if (objectMat[i] === Mat.Deciduous && !keep[i]) { objectMat[i] = 0; top[i] = ground[i]!; cleared++; }
  return cleared;
}

/** Four uint16 per tree: x, y (tree cells), drawn ground (voxels) | height << 8 (cells), radius (cells) | conifer << 8. */
export function encodeTrees(trees: Tree[], quantise: (metres: number) => number): Uint16Array {
  const scale = VOXEL / TREE_CELL;
  return Uint16Array.from(trees.flatMap((t) => [Math.floor(t.x * scale), Math.floor(t.y * scale), quantise(t.ground) | (Math.min(255, Math.round(t.height / TREE_CELL)) << 8), Math.round(t.radius / TREE_CELL) | (t.isConifer ? 256 : 0)]));
}
