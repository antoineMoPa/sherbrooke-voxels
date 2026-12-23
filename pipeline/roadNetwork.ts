import { ROAD_CELL } from "../src/shared/format";
import { measureDeckProfile } from "./bridges";
import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";
import { interpolateLine, measureLine, type Feature, type Point } from "./osm";
import { isBridge, isUnderground, measureRoadWidth } from "./surface";
import type { Elevation } from "./terrain";

/** Usual limits in km/h where OSM has no maxspeed tag, and how busy each class is. The busyness is a guess: no open traffic count covers the city. */
const CLASSES: Record<string, { speed: number; traffic: number }> = {
  motorway: { speed: 100, traffic: 9 }, trunk: { speed: 90, traffic: 8 }, primary: { speed: 50, traffic: 9 }, secondary: { speed: 50, traffic: 6 }, tertiary: { speed: 50, traffic: 4 }, unclassified: { speed: 50, traffic: 2 }, residential: { speed: 40, traffic: 1 },
  motorway_link: { speed: 60, traffic: 4 }, trunk_link: { speed: 60, traffic: 4 }, primary_link: { speed: 40, traffic: 4 }, secondary_link: { speed: 40, traffic: 3 }, tertiary_link: { speed: 40, traffic: 2 },
};
const SAMPLE = 8 / VOXEL;
/** Half a ground step, so wheels never sink into the stepped road. */
const CLEARANCE = 0.25;

function isInside([x, y]: Point): boolean { return x >= 1 && y >= 1 && x < COLUMNS_X - 1 && y < COLUMNS_Y - 1; }

/** Cuts a line at the given vertices and drops the parts outside the map. */
function splitLine(line: Point[], isCut: (p: Point) => boolean): Point[][] {
  const parts: Point[][] = []; let part: Point[] = [];
  for (const p of line) {
    if (!isInside(p)) { if (part.length > 1) parts.push(part); part = []; continue; }
    part.push(p);
    if (part.length > 1 && isCut(p)) { parts.push(part); part = [p]; }
  }
  if (part.length > 1) parts.push(part);
  return parts;
}

/**
 * Exports the drivable streets as a uint16 stream. Each stretch between two junctions = speed, one-way | traffic << 1, width (dm), point count, then x, y, height per point (ROAD_CELL).
 */
export function encodeRoadNetwork(features: Feature[], elevation: Elevation, baseElevation: number): { data: Uint16Array; stretches: number; kilometres: number } {
  const roads = features.filter((f) => f.kind === "way" && CLASSES[f.tags.highway ?? ""] && !isUnderground(f) && f.tags.access !== "private"), uses = new Map<string, number>(), name = (p: Point) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
  for (const f of roads) f.lines[0]!.forEach((p, i, line) => uses.set(name(p), (uses.get(name(p)) ?? 0) + (i === 0 || i === line.length - 1 ? 2 : 1)));
  const out: number[] = []; let stretches = 0, metres = 0;
  for (const f of roads) {
    const { speed, traffic } = CLASSES[f.tags.highway!]!, limit = parseInt(f.tags.maxspeed ?? "") || speed, isReversed = f.tags.oneway === "-1", isOneWay = isReversed || f.tags.oneway === "yes" || f.tags.junction === "roundabout" || /^motorway/.test(f.tags.highway!);
    const line = isReversed ? [...f.lines[0]!].reverse() : f.lines[0]!, deck = isBridge(f) ? measureDeckProfile(line, elevation).readDeck : null, total = measureLine(line);
    let before = 0;
    for (const part of splitLine(line, (p) => (uses.get(name(p)) ?? 0) > 1)) {
      const length = measureLine(part), steps = Math.max(1, Math.ceil(length / SAMPLE)); if (length < 0.2) continue;
      out.push(limit, (isOneWay ? 1 : 0) | (traffic << 1), Math.round(measureRoadWidth(f.tags) * 10), steps + 1);
      for (let k = 0; k <= steps; k++) {
        const [x, y] = k === 0 ? part[0]! : k === steps ? part.at(-1)! : interpolateLine(part, (length * k) / steps).point;
        const height = deck ? Math.round(deck((before + (length * k) / steps) / total)) : elevation.ground[Math.floor(y) * COLUMNS_X + Math.floor(x)]! + CLEARANCE;
        out.push(Math.round((x * VOXEL) / ROAD_CELL), Math.round((y * VOXEL) / ROAD_CELL), Math.max(0, Math.round((height - baseElevation) / ROAD_CELL)));
      }
      before += length; stretches++; metres += length * VOXEL;
    }
  }
  return { data: Uint16Array.from(out), stretches, kilometres: Math.round(metres / 1000) };
}
