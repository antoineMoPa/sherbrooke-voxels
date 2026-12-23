import { LAMP_CELL } from "../src/shared/format";
import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";
import { Mat, type LandmarkWriter } from "./landmarkWriter";
import { AMBER, COOL_WHITE, WARM_WHITE, type Colour, type LightMap } from "./lights";
import { interpolateLine, measureLine, type Feature, type Point } from "./osm";
import { isBridge, measureRoadWidth } from "./surface";
import type { Elevation } from "./terrain";

/** Lamp spacing in metres per road class. OSM only maps a few lamps; the rest are inferred along streets. */
const SPACING: Record<string, number> = { motorway: 55, trunk: 50, primary: 32, secondary: 34, tertiary: 38, residential: 46, pedestrian: 24 };

interface Lamp { point: Point; height: number; colour: Colour; radius: number; strength: number; isolation?: number }

function placeLampsAlong(line: Point[], spacing: number, offset: number, make: (point: Point) => Lamp): Lamp[] {
  const length = measureLine(line) * VOXEL, lamps: Lamp[] = [];
  for (let d = Math.min(spacing, length) / 2, n = 0; d < length; d += spacing, n++) {
    const { point, tangent } = interpolateLine(line, d / VOXEL), side = (n % 2 ? 1 : -1) * (offset / VOXEL);
    lamps.push(make([point[0] - tangent[1] * side, point[1] + tangent[0] * side]));
  }
  return lamps;
}

export function buildStreetLamps(features: Feature[], elevation: Elevation, baseElevation: number, lights: LightMap): { stats: Record<string, number>; lamps: Uint16Array } {
  const packed: number[] = [], lamps: Lamp[] = []; let mapped = 0, placed = 0;
  for (const f of features) {
    const { highway = "", lit } = f.tags, line = f.lines[0];
    if (!line) continue;
    if (highway === "street_lamp") { mapped++; lamps.push({ point: line[0]!, height: 8, colour: AMBER, radius: 15, strength: 0.6 }); }
    else if (f.kind !== "way" || f.tags.tunnel || isBridge(f)) continue;
    else if (SPACING[highway] && lit !== "no") lamps.push(...placeLampsAlong(line, SPACING[highway]!, measureRoadWidth(f.tags) / 2 + 1, (point) => ({ point, height: 8, colour: AMBER, radius: 16, strength: highway === "residential" ? 0.4 : 0.6 })));
    else if (/footway|cycleway|path/.test(highway) && lit === "yes") lamps.push(...placeLampsAlong(line, 30, 2, (point) => ({ point, height: 4, colour: WARM_WHITE, radius: 8, strength: 0.35 })));
    else if (f.tags["piste:type"] === "downhill") lamps.push(...placeLampsAlong(line, 45, 10, (point) => ({ point, height: 9, colour: COOL_WHITE, radius: 24, strength: 0.34, isolation: 30 })));
  }
  const kept: Point[] = [];
  for (const { point: [x, y], height, colour, radius, strength, isolation } of lamps) {
    if (x < 0 || y < 0 || x >= COLUMNS_X || y >= COLUMNS_Y) continue;
    // Ski runs merge near the summit: keep their lamps apart instead of stacking them.
    if (isolation) { if (kept.some((p) => Math.hypot(p[0] - x, p[1] - y) * VOXEL < isolation)) continue; kept.push([x, y]); }
    placed++;
    const ground = elevation.ground[Math.floor(y) * COLUMNS_X + Math.floor(x)]!;
    packed.push(Math.floor((x * VOXEL) / LAMP_CELL), Math.floor((y * VOXEL) / LAMP_CELL), Math.max(0, Math.round((ground - baseElevation) / LAMP_CELL)), height | (colour === COOL_WHITE ? 256 : 0));
    lights.addLamp(x, y, radius, colour, strength);
  }
  return { stats: { lampsMappedInOsm: mapped, lampsInferred: placed - mapped }, lamps: Uint16Array.from(packed) };
}

/** Holiday decorations on the streets named in the City's 13 Nov 2026 release, plus the big tree at Wellington Nord / Frontenac. */
export function hangFestiveLights(features: Feature[], elevation: Elevation, writer: LandmarkWriter, lights: LightMap): Point {
  const isDecorated = (name = "") => /^Rue Wellington (Nord|Sud)$|^Rue Alexandre$|^Pont Montcalm$|^Pont des Grandes Fourches$/.test(name);
  let count = 0;
  for (const f of features) {
    if (!isDecorated(f.tags.name) || !f.tags.highway || f.kind !== "way") continue;
    const line = f.lines[0]!, offset = measureRoadWidth(f.tags) / 2 + 1;
    for (let d = 0; d < measureLine(line) * VOXEL; d += 7) for (const side of [-1, 1]) {
      const { point, tangent } = interpolateLine(line, d / VOXEL), x = point[0] * VOXEL - tangent[1] * side * offset, y = point[1] * VOXEL + tangent[0] * side * offset;
      const i = Math.floor(y / VOXEL) * COLUMNS_X + Math.floor(x / VOXEL), floor = isBridge(f) ? elevation.surface[i]! : elevation.ground[i]!;
      writer.addRun(x, y, floor + 5, 1, Mat.Festive); count++;
    }
  }
  if (!count) throw new Error("No decorated street found: check the street names");
  const wellington = features.filter((f) => f.tags.name === "Rue Wellington Nord" && f.tags.highway).flatMap((f) => f.lines[0]!);
  const frontenac = features.filter((f) => f.tags.name === "Rue Frontenac" && f.tags.highway).flatMap((f) => f.lines[0]!);
  const gap = (p: Point) => Math.min(...frontenac.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
  const [tx, ty] = wellington.reduce((best, p) => (gap(p) < gap(best) ? p : best)), ground = elevation.ground[Math.floor(ty) * COLUMNS_X + Math.floor(tx)]!;
  for (let z = 0; z < 12; z++) { const r = (1 - z / 12) * 3.5; for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) if (Math.hypot(a, b) <= r) writer.addRun(tx * VOXEL + a, ty * VOXEL + b, ground + z, 1, (a * 3 + b * 5 + z * 7) % 6 === 0 ? Mat.Festive : Mat.FestiveTree); }
  lights.addLamp(tx, ty, 14, WARM_WHITE, 0.6);
  return [tx, ty];
}

/** Masts and towers whose height is tagged in OSM; untagged ones are left out rather than invented. */
export function buildMasts(features: Feature[], elevation: Elevation, writer: LandmarkWriter): number {
  const masts = features.filter((f) => f.kind === "node" && /^(mast|tower)$/.test(f.tags.man_made ?? "") && parseFloat(f.tags.height ?? "") > 0);
  for (const f of masts) {
    const [x, y] = f.lines[0]![0]!; if (x < 0 || y < 0 || x >= COLUMNS_X || y >= COLUMNS_Y) continue;
    writer.addRun(x * VOXEL, y * VOXEL, elevation.ground[Math.floor(y) * COLUMNS_X + Math.floor(x)]!, parseFloat(f.tags.height!), Mat.Steel);
  }
  return masts.length;
}
