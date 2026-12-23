import { FRAME_STRIDE } from "../src/shared/format";
import { VOXEL } from "./config";
import { isInsidePolygon } from "./heroes/geometry";
import type { BuildingLook } from "./buildingLooks";
import { orientBuilding, toLocal, toWorld, type Frame, type StreetIndex } from "./orientation";
import type { Feature, Point } from "./osm";
import { fitRoof, levelPlateaus, smoothRoof } from "./roofFit";

type Sampler = (column: number, row: number) => number;
/** What the surface step already knows about a building. Heights are metres, `base` is above sea level. */
export interface BuildingFacts { base: number; storey: number; wall: number; floors: number; look: BuildingLook; measured: boolean; fallback: number; /** Steeples and naves keep their raw lidar shape. */ isSpired: boolean }
export interface BuildingShape extends BuildingFacts { frame: Frame; cell: number; width: number; depth: number; /** Height of each cell above the base, in cells. 0 = outside. */ cells: Uint8Array; fromFloors: boolean }

export const FINE_AREA = 700, FINE = 0.5, COARSE = 1, FIT_LIMIT = 1.1;
/** Below this area (m²) a poor roof fit means branches, not a complex roof. */
const SIMPLE_AREA = 260;

export function measureArea(line: Point[]): number {
  let sum = 0; for (let i = 1; i < line.length; i++) sum += line[i - 1]![0] * line[i]![1] - line[i]![0] * line[i - 1]![1];
  return (Math.abs(sum) / 2) * VOXEL * VOXEL;
}

/** Shapes one building on its own turned grid: 0.5 m cells for houses, 1 m for big blocks. */
export function shapeBuilding(feature: Feature, facts: BuildingFacts, dsm: Sampler, streets: StreetIndex): BuildingShape | null {
  const lines = feature.lines.filter((l) => l.length > 2); if (!lines.length) return null;
  const isSmall = Math.max(...lines.map(measureArea)) < FINE_AREA, cell = isSmall ? FINE : COARSE, step = cell / VOXEL;
  const frame = orientBuilding(lines, isSmall ? streets : null), local = lines.map((l) => l.map((p) => toLocal(frame, p))), points = local.flat();
  const width = Math.max(1, Math.round(Math.max(...points.map((p) => p[0])) / step)), depth = Math.max(1, Math.round(Math.max(...points.map((p) => p[1])) / step));
  const mask = new Uint8Array(width * depth), raw = new Float32Array(width * depth).fill(NaN); let filled = 0;
  for (let y = 0; y < depth; y++) for (let x = 0; x < width; x++) {
    const p: Point = [(x + 0.5) * step, (y + 0.5) * step]; if (!isInsidePolygon(p, local)) continue;
    const i = y * width + x, [column, row] = toWorld(frame, p); mask[i] = 1; filled++; raw[i] = dsm(column, row) - facts.base;
  }
  if (!filled) return null;
  let heights: Float32Array, fromFloors = false;
  if (!facts.measured) heights = raw.map((v) => (Number.isNaN(v) ? NaN : facts.fallback));
  else if (!isSmall || facts.isSpired) { heights = smoothRoof(raw, mask, width); if (!facts.isSpired) heights = levelPlateaus(heights); }
  else {
    const fit = fitRoof(raw, mask, width, cell); heights = fit.error < FIT_LIMIT || filled * cell * cell < SIMPLE_AREA ? fit.heights : levelPlateaus(smoothRoof(raw, mask, width, 2));
    // A canopy can hide a whole roof: the assessment roll's floor count then sets the height.
    const ceiling = facts.floors ? facts.floors * 3.5 + 4.5 : Infinity;
    if (fit.eave > ceiling) { fromFloors = true; const eave = facts.floors * 2.9 + 0.8; heights = fit.heights.map((h) => (Number.isNaN(h) ? NaN : eave + Math.min(2.5, Math.max(0, h - fit.eave)))); }
    else if (facts.floors) heights = heights.map((h) => Math.min(h, ceiling + 3));
  }
  return { ...facts, frame, cell, width, depth, fromFloors, cells: Uint8Array.from(heights, (h) => (Number.isNaN(h) ? 0 : Math.min(255, Math.max(Math.round(2 / cell), Math.round(h / cell))))) };
}

/** Height above the base at a map position, or 0 outside the building. */
export function readShapeHeight(shape: BuildingShape, column: number, row: number): number {
  const [x, y] = toLocal(shape.frame, [column, row]), u = Math.floor((x * VOXEL) / shape.cell), v = Math.floor((y * VOXEL) / shape.cell);
  return u < 0 || v < 0 || u >= shape.width || v >= shape.depth ? 0 : shape.cells[v * shape.width + u]! * shape.cell;
}

/** Frame row shared by all turned grids: origin, cos, sin, cell size, base height, storey height, seed. Lengths in 2 m voxels. */
export function encodeFrame({ origin, cos, sin }: Frame, cell: number, base: number, storey: number, seed: number): number[] { return [origin[0], origin[1], cos, sin, cell / VOXEL, base / VOXEL, storey / VOXEL, seed]; }

/** Packs shapes as: frame rows (float32), sizes (width, depth, wall material as uint16), then the cells. */
export function encodeShapes(shapes: BuildingShape[], extraFrames: number[][], baseElevation: number): { frames: Float32Array; sizes: Uint16Array; cells: Uint8Array; colours: Uint8Array } {
  const rows = [...extraFrames, ...shapes.map((s, i) => encodeFrame(s.frame, s.cell, s.base - baseElevation, s.storey, (i * 7.13) % 251))];
  const cells = new Uint8Array(shapes.reduce((n, s) => n + s.cells.length, 0)); let offset = 0;
  for (const s of shapes) { cells.set(s.cells, offset); offset += s.cells.length; }
  if (rows.some((r) => r.length !== FRAME_STRIDE)) throw new Error("frame rows must match FRAME_STRIDE");
  return { frames: Float32Array.from(rows.flat()), sizes: Uint16Array.from(shapes.flatMap((s) => [s.width, s.depth, s.wall])), cells, colours: Uint8Array.from(shapes.flatMap(({ look }) => [...look.roof, 255, ...(look.wall ?? [0, 0, 0]), look.wall ? 255 : 0])) };
}
