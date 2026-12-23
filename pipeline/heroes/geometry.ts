import { VOXEL } from "../config";
import type { Point } from "../osm";

export type Side = "N" | "E" | "S" | "W";
export interface Wall { from: Point; to: Point; length: number; side: Side; normal: Point }

/** Lists the walls of a footprint. Lines are in grid columns and may wind either way; rows grow south. */
export function listWalls(line: Point[]): Wall[] {
  let area = 0;
  for (let i = 1; i < line.length; i++) area += line[i - 1]![0] * line[i]![1] - line[i]![0] * line[i - 1]![1];
  const sign = area > 0 ? 1 : -1;
  return line.slice(1).map((to, i) => {
    const from = line[i]!, dx = to[0] - from[0], dy = to[1] - from[1], l = Math.hypot(dx, dy) || 1, normal: Point = [(sign * dy) / l, (-sign * dx) / l];
    const side: Side = Math.abs(normal[0]) > Math.abs(normal[1]) ? (normal[0] > 0 ? "E" : "W") : normal[1] > 0 ? "S" : "N";
    return { from, to, length: l * VOXEL, side, normal };
  });
}

/** Direction that runs left to right for someone facing a wall from outside. */
export function findRightward([x, y]: Point): Point { return [y, -x]; }

export function isInsidePolygon([px, py]: Point, lines: Point[][]): boolean {
  let inside = false;
  for (const line of lines) for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!;
    if (ay <= py !== by <= py && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside;
}
