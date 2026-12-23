import type { ShapeTable } from "./boxMesher";
import { FRAME_STRIDE, type MapMeta } from "./shared/format";

export interface VoxelMap { meta: MapMeta; ground: Uint8Array; top: Uint8Array; groundMat: Uint8Array; objectMat: Uint8Array; storey: Uint8Array; anchor: Uint8Array; shadow: Uint8Array; openness: Uint8Array; light: Uint8Array; landmarks: Uint16Array; details: Uint16Array; heroes: Uint16Array; shapes: ShapeTable; trees: Uint16Array; lamps: Uint16Array; roads: Uint16Array; /** Roof and wall RGBA of each ordinary building; alpha 0 = use the material. */ colours: Uint8Array; /** Correction to the 2 m ground, see FINE_BIAS. */ fineGround: Uint8Array; edges: { road: Uint8Array; parking: Uint8Array; path: Uint8Array } }

async function loadGzip(name: string): Promise<Uint8Array> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${name}.bin`);
  if (!response.ok || !response.body) throw new Error(`${name}.bin: HTTP ${response.status}`);
  return new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

export async function loadVoxelMap(): Promise<VoxelMap> {
  const [meta, columns, shade, light, landmarks, details, heroes, frames, shapes, trees, lamps, edges, roads, colours] = await Promise.all([
    fetch(`${import.meta.env.BASE_URL}data/meta.json`).then((r) => r.json() as Promise<MapMeta>),
    loadGzip("columns"), loadGzip("shade"), loadGzip("light"), loadGzip("landmarks"), loadGzip("details"), loadGzip("heroes"), loadGzip("frames"), loadGzip("shapes"), loadGzip("trees"), loadGzip("lamps"), loadGzip("edges"), loadGzip("roads"), loadGzip("colours"),
  ]);
  const size = meta.columnsX * meta.columnsY, plane = (from: Uint8Array, n: number) => from.slice(n * size, (n + 1) * size);
  const table = new Float32Array(frames.buffer), sizeBytes = (table.length / FRAME_STRIDE - meta.firstShapeFrame) * 6;
  return {
    meta, light, colours, heroes: new Uint16Array(heroes.buffer), trees: new Uint16Array(trees.buffer),
    shapes: { frames: table, firstFrame: meta.firstShapeFrame, sizes: new Uint16Array(shapes.buffer, 0, sizeBytes / 2), cells: shapes.subarray(sizeBytes) },
    landmarks: new Uint16Array(landmarks.buffer), details: new Uint16Array(details.buffer),
    lamps: new Uint16Array(lamps.buffer), roads: new Uint16Array(roads.buffer), fineGround: plane(columns, 6), edges: { road: plane(edges, 0), parking: plane(edges, 1), path: plane(edges, 2) },
    ground: plane(columns, 0), top: plane(columns, 1), groundMat: plane(columns, 2), objectMat: plane(columns, 3), storey: plane(columns, 4), anchor: plane(columns, 5),
    shadow: plane(shade, 0), openness: plane(shade, 1),
  };
}
