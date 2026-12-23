import { COLUMNS_X, VOXEL } from "./config";
import { listRibbonCells, Mat, type LandmarkWriter } from "./landmarkWriter";
import { WARM_WHITE, type LightMap } from "./lights";
import { interpolateLine, measureLine, type Feature, type Point } from "./osm";
import type { Elevation } from "./terrain";

/** OSM segments that together form the Abénaquis dam crest. */
const ABENAQUIS = new Set([803051490, 803051491, 871450099]);

function readGround(elevation: Elevation, x: number, y: number): number { return elevation.ground[Math.floor(y) * COLUMNS_X + Math.floor(x)] ?? 0; }

/** Water levels on each side of a dam, read from lidar 6-16 m away from the crest. */
function measureLevels(line: Point[], elevation: Elevation, t: number): { high: number; low: number; downstream: number } {
  const { point, tangent } = interpolateLine(line, t * measureLine(line));
  const read = (side: number) => [3, 4, 5, 6, 8].map((d) => readGround(elevation, point[0] - tangent[1] * d * side, point[1] + tangent[0] * d * side)).sort((a, b) => a - b);
  const right = read(1), left = read(-1), downstream = right[2]! < left[2]! ? 1 : -1;
  // Median upstream (ignores the banks), lowest downstream (the plunge pool).
  return { high: (downstream === 1 ? left : right)[2]!, low: (downstream === 1 ? right : left)[0]!, downstream };
}

export function buildDams(features: Feature[], elevation: Elevation, water: Uint8Array, writer: LandmarkWriter, lights: LightMap): string[] {
  const report: string[] = [];
  for (const f of features) {
    if (f.tags.waterway !== "dam" || f.kind !== "way") continue;
    const line = f.lines[0]!, isAbenaquis = ABENAQUIS.has(f.id), middle = measureLevels(line, elevation, 0.5);
    report.push(`${f.tags.name ?? (isAbenaquis ? "Barrage Abénaquis" : "Barrage sans nom")} (${f.id}): ${middle.high.toFixed(1)} m -> ${middle.low.toFixed(1)} m`);
    for (const cell of listRibbonCells(line, 7)) {
      const { high, low, downstream } = measureLevels(line, elevation, cell.t), across = cell.across * downstream;
      if (Math.abs(across) <= 1) writer.addRun(cell.x, cell.y, low, Math.max(1, high - low), Mat.DeckConcrete);
      // Concrete piers split the falls in four, as photographed at Frontenac.
      const isPier = !isAbenaquis && Math.abs(((cell.t * 4) % 1) - 0.5) > 0.44;
      if (isPier && Math.abs(across) <= 2) writer.addRun(cell.x, cell.y, low, high - low + 3, Mat.DeckConcrete);
      else if (across > 1 && across <= 3 && high - low >= 2 && water[Math.floor(cell.y / VOXEL) * COLUMNS_X + Math.floor(cell.x / VOXEL)])
        writer.addRun(cell.x, cell.y, low, (high - low) * (across > 2 ? 0.6 : 0.95), isAbenaquis ? (f.id === 803051491 ? Mat.FallsB : Mat.FallsA) : Mat.FallsWhite);
    }
    if (!isAbenaquis) for (const t of [0.25, 0.75]) { const { point } = interpolateLine(line, t * measureLine(line)); lights.addLamp(point[0], point[1], 14, WARM_WHITE, 0.35); }
  }
  return report;
}
