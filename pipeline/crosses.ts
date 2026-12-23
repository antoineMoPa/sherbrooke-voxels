import { COLUMNS_X, ORIGIN_X, ORIGIN_Y, VOXEL } from "./config";
import { Mat, type LandmarkWriter } from "./landmarkWriter";
import { findFeature, type Feature } from "./osm";
import { fillPolygon } from "./rasterize";
import type { Elevation } from "./terrain";

/** Centre, height and east-west arm span measured on the 1 m lidar returns (OSM agrees: 33.5 m). */
const BELLEVUE = { x: 741722.8 - ORIGIN_X, y: ORIGIN_Y - 5029885.8, height: 34, armSpan: 17 };

/** Mont Bellevue: steel lattice, arms east-west; one red neon outline, readable from both sides, broken by an unlit oval (photo of 2022-12-20). */
export function buildBellevueCross(elevation: Elevation, writer: LandmarkWriter): [number, number, number] {
  const { x, y, height, armSpan } = BELLEVUE, ground = elevation.ground[Math.floor(y / VOXEL) * COLUMNS_X + Math.floor(x / VOXEL)]!;
  const put = (dx: number, dy: number, z: number, material: number) => writer.addRun(x + dx, y + dy, ground + z, 1, material);
  const legs = 11, armLow = 22, armHigh = 26, half = Math.floor(armSpan / 2);
  // Splayed lattice legs. Above them the 4 m deep lattice is flattened to its neon plane, or its posts would hide the tubes.
  for (let z = 0; z < legs; z++) {
    const spread = 2 + Math.round((1 - z / legs) * 2);
    for (const dx of [-spread, spread]) for (const dy of [-spread, spread]) put(dx, dy, z, Mat.Steel);
  }
  for (let z = legs + 1; z < height - 1; z++) { const zig = Math.abs((z % 4) - 2) - 1; if (z < armLow || z > armHigh) put(zig, 0, z, Mat.Steel); }
  const isInsideOval = (dx: number, z: number) => Math.hypot(dx / 4.5, (z - 24) / 3.6) < 1;
  {
    const outline = (dx: number, z: number) => { if (!isInsideOval(dx, z)) put(dx, 0, z, Mat.NeonRed); };
    for (let z = legs; z < height; z++) if (z < armLow || z > armHigh) { outline(-2, z); outline(2, z); }
    for (let dx = -2; dx <= 2; dx++) { outline(dx, legs); outline(dx, height - 1); }
    for (let dx = 2; dx <= half; dx++) for (const side of [-1, 1]) { outline(side * dx, armLow); outline(side * dx, armHigh); }
    for (let z = armLow; z <= armHigh; z++) { outline(-half, z); outline(half, z); }
    for (let a = 0; a < 40; a++) { const r = (a / 40) * Math.PI * 2; put(Math.round(Math.cos(r) * 4.5), 0, 24 + Math.round(Math.sin(r) * 3.6), Mat.NeonOff); }
  }
  return [x / VOXEL, y / VOXEL, ground];
}

/** Mena'sen: 15 m white-lit lattice on the islet's lidar high point; arms run north-south (seen face-on from the west bank). */
export function buildMenasenCross(features: Feature[], elevation: Elevation, writer: LandmarkWriter): [number, number, number] {
  let best = -1;
  fillPolygon(findFeature(features, 15805911).lines, (i) => { if (best < 0 || elevation.ground[i]! > elevation.ground[best]!) best = i; });
  if (best < 0) throw new Error("Mena'sen rock polygon covers no column");
  const column = best % COLUMNS_X, row = Math.floor(best / COLUMNS_X), ground = elevation.ground[best]!, x = column * VOXEL, y = row * VOXEL;
  for (let z = 0; z < 15; z++) for (const dy of [0, 1]) writer.addRun(x, y + dy, ground + z, 1, z < 2 ? Mat.Steel : Mat.NeonWhite);
  for (let dy = -4; dy <= 5; dy++) for (const z of [10, 11]) writer.addRun(x, y + dy, ground + z, 1, Mat.NeonWhite);
  return [column, row, ground];
}
