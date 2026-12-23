import { BoxMesher, type BoxBuffers, type ShapeTable } from "./boxMesher";
import { clearObjects, downsampleField, meshChunk, type ColumnField, type FaceBuffers } from "./mesher";
import { isBuildingMaterial, isTreeMaterial } from "./shared/materials";

/** Level 0 draws turned houses and single trees, 1 the same with simpler trees, 2 turned houses, 4 and 8 only the height field. */
export type DetailLevel = 0 | 1 | 2 | 4 | 8;
export interface MeshRequest { kind: "mesh"; key: string; chunkX: number; chunkY: number; level: DetailLevel }
export interface MeshReply { key: string; level: DetailLevel; faces: FaceBuffers; boxes: BoxBuffers[] }
export type WorkerMessage = { kind: "load"; field: ColumnField; shapes: ShapeTable; trees: Uint16Array } | MeshRequest;

const fields = new Map<DetailLevel, ColumnField>(); let full: ColumnField, boxMesher: BoxMesher;

function prepareField(level: DetailLevel): ColumnField {
  if (level >= 4) return downsampleField(full, level);
  const open = clearObjects(full, (m) => isBuildingMaterial(m) || (level <= 1 && isTreeMaterial(m)));
  return level === 2 ? downsampleField(open, 2) : open;
}

self.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
  if (data.kind === "load") { full = data.field; boxMesher = new BoxMesher(data.shapes, data.trees); return; }
  const { key, level, chunkX, chunkY } = data;
  let field = fields.get(level);
  if (!field) { field = prepareField(level); fields.set(level, field); }
  const faces = meshChunk(field, chunkX, chunkY, level || 1), boxes = level <= 2 ? [boxMesher.meshBuildings(chunkX, chunkY)] : [];
  if (level <= 1) boxes.push(boxMesher.meshTrees(chunkX, chunkY, level === 1));
  const buffers = [faces.position.buffer, faces.look.buffer, ...boxes.flatMap((b) => [b.position.buffer, b.look.buffer, b.frame.buffer])] as ArrayBuffer[];
  self.postMessage({ key, level, faces, boxes } satisfies MeshReply, { transfer: buffers });
};
