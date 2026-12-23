import { EDGE_REACH } from "../src/shared/format";
import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";
import type { Feature, Point } from "./osm";
import { fillPolygon, visitNearLine } from "./rasterize";
import { isGroundPath, isGroundRoad, isSurfaceParking, measureRoadWidth } from "./surface";

/** Signed distances to pavement edges, one byte per column. The viewer blends them into straight kerbs finer than a column. */
export interface PavementEdges { road: Uint8Array; parking: Uint8Array; path: Uint8Array }

const REACH = EDGE_REACH / VOXEL;
/** Two low bits dropped: 9 cm of precision is enough, and the file compresses better. */
function encodeDistance(inside: number): number { return Math.min(255, Math.max(0, Math.round(128 + (inside / REACH) * 127))) & 0xfc; }

function measureStrip(plane: Uint8Array, line: Point[], halfWidth: number): void {
  visitNearLine(line, halfWidth + REACH, (i, distance) => { plane[i] = Math.max(plane[i]!, encodeDistance(halfWidth - distance)); });
}

function measureArea(plane: Uint8Array, lines: Point[][]): void {
  const inside = new Set<number>(), edge = new Map<number, number>();
  fillPolygon(lines, (i) => inside.add(i));
  for (const line of lines) visitNearLine(line, REACH, (i, distance) => edge.set(i, Math.min(edge.get(i) ?? Infinity, distance)));
  for (const i of inside) plane[i] = Math.max(plane[i]!, encodeDistance(edge.get(i) ?? REACH));
  for (const [i, distance] of edge) if (!inside.has(i)) plane[i] = Math.max(plane[i]!, encodeDistance(-distance));
}

export function measurePavementEdges(features: Feature[]): PavementEdges {
  const create = () => new Uint8Array(COLUMNS_X * COLUMNS_Y), edges: PavementEdges = { road: create(), parking: create(), path: create() };
  for (const f of features) {
    if (isGroundRoad(f)) measureStrip(edges.road, f.lines[0]!, measureRoadWidth(f.tags) / 2 / VOXEL);
    else if (isGroundPath(f)) measureStrip(edges.path, f.lines[0]!, measureRoadWidth(f.tags) / 2 / VOXEL);
    else if (isSurfaceParking(f)) measureArea(edges.parking, f.lines);
  }
  return edges;
}
