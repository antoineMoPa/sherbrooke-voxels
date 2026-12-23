import { existsSync, readdirSync, readFileSync } from "node:fs";
import { Mat } from "../../src/shared/materials";
import { VOXEL } from "../config";
import { HeroWriter, type LandmarkWriter } from "../landmarkWriter";
import { orientBuilding, toLocal, toWorld, type Frame } from "../orientation";
import type { Feature, Point } from "../osm";
import type { createGridSampler } from "../raster";
import { paintFacade } from "./facade";
import { buildFeature, type RimCell } from "./features";
import { findRightward, isInsidePolygon, listWalls, type Wall } from "./geometry";
import { cleanRoofHeights } from "./roofs";
import type { HeroSpec } from "./spec";
import { VoxelGrid } from "./voxelGrid";

type Sampler = ReturnType<typeof createGridSampler>;
/** Buildings the city floodlights, from the reference photos. */
const FLOODLIT: Record<number, number> = { 178827260: Mat.PaintFloodAmber, 358618265: Mat.PaintFloodWhite };
const MARGIN = 5, OUTLINE_HEADROOM = 3;

/** Loads the agents' specs, except those they marked as not really seen. */
export function loadHeroSpecs(): Map<number, HeroSpec> {
  if (!existsSync("data/heroes")) return new Map();
  return new Map(readdirSync("data/heroes").filter((f) => f.endsWith(".json")).map((f) => { const spec = JSON.parse(readFileSync(`data/heroes/${f}`, "utf8")) as HeroSpec; return [spec.osmId, spec] as const; }).filter(([, spec]) => spec.confidence !== "low"));
}

interface MetricWall { from: Point; wall: Wall; right: Point; start: number }
function listMetricWalls(lines: Point[][]): MetricWall[] {
  return lines.flatMap(listWalls).map((wall) => {
    const right = findRightward(wall.normal), from: Point = [wall.from[0] * VOXEL, wall.from[1] * VOXEL], to: Point = [wall.to[0] * VOXEL, wall.to[1] * VOXEL];
    return { from, wall, right, start: Math.min(from[0] * right[0] + from[1] * right[1], to[0] * right[0] + to[1] * right[1]) };
  });
}
/** Finds the wall next to a point, both in metres, preferring long walls over tiny jogs. */
function findNearestWall(walls: MetricWall[], x: number, y: number): MetricWall {
  let best = walls[0]!, score = Infinity;
  for (const w of walls) {
    const along = x * w.right[0] + y * w.right[1] - w.start, gap = Math.max(0, -along, along - w.wall.length), across = Math.abs((x - w.from[0]) * w.wall.normal[0] + (y - w.from[1]) * w.wall.normal[1]);
    const s = Math.hypot(gap, across) + (w.wall.length < 2 ? 0.6 : 0);
    if (s < score) { score = s; best = w; }
  }
  return best;
}

/** Builds one building on a grid turned to its own walls. Returns its frame and runs. */
export function voxeliseTurnedHero(feature: Feature, spec: HeroSpec, dsm: Sampler, dtm: Sampler, baseElevation: number, row: number): { frame: Frame; runs: number[] } {
  const lines = feature.lines.filter((l) => l.length > 2), frame = orientBuilding(lines, null, (MARGIN + 1) / VOXEL), writer = new HeroWriter(baseElevation, row);
  const turn = (read: Sampler): Sampler => (x, y) => read(...toWorld(frame, [x, y]));
  voxeliseHero({ ...feature, lines: lines.map((l) => l.map((p) => toLocal(frame, p))) }, spec, turn(dsm), turn(dtm), writer);
  return { frame, runs: writer.listFramedRuns() };
}

/** Builds one building at 1 m: shape from lidar and footprint, colours and details from its spec. */
export function voxeliseHero(feature: Feature, spec: HeroSpec, dsm: Sampler, dtm: Sampler, writer: LandmarkWriter): number {
  const lines = feature.lines.filter((l) => l.length > 2), metric = lines.map((l) => l.map(([x, y]): Point => [x * VOXEL, y * VOXEL])), points = metric.flat();
  const x0 = Math.floor(Math.min(...points.map((p) => p[0]))) - MARGIN, y0 = Math.floor(Math.min(...points.map((p) => p[1]))) - MARGIN;
  const width = Math.ceil(Math.max(...points.map((p) => p[0]))) + MARGIN - x0, depth = Math.ceil(Math.max(...points.map((p) => p[1]))) + MARGIN - y0;
  const raw = new Float32Array(width * depth).fill(NaN), grounds: number[] = [];
  for (let y = 0; y < depth; y++) for (let x = 0; x < width; x++) {
    const px = x0 + x + 0.5, py = y0 + y + 0.5; if (!isInsidePolygon([px, py], metric)) continue;
    raw[y * width + x] = dsm(px / VOXEL, py / VOXEL); grounds.push(dtm(px / VOXEL, py / VOXEL));
  }
  // Ground-level returns inside the outline are courtyards, or wings newer than the lidar: leave them empty.
  if (!spec.heightOverrideM) for (let i = 0; i < raw.length; i++) { const x = x0 + (i % width) + 0.5, y = y0 + Math.floor(i / width) + 0.5; if (raw[i]! - dtm(x / VOXEL, y / VOXEL) < 1) raw[i] = NaN; }
  grounds.sort((a, b) => a - b);
  const base = Math.round((grounds[grounds.length >> 1] ?? 0) - writer.baseElevation), low = Math.floor((grounds[0] ?? 0) - writer.baseElevation) - 2, sink = base - low;
  for (let i = 0; i < raw.length; i++) raw[i] = raw[i]! - writer.baseElevation - base;
  const isFlat = spec.roof.form === "flat", roofs = cleanRoofHeights(raw, width, isFlat);
  if (spec.heightOverrideM) { const sorted = [...roofs].filter((h) => h >= 0).sort((a, b) => a - b), scale = spec.heightOverrideM / sorted[Math.floor(sorted.length * 0.9)]!; for (let i = 0; i < roofs.length; i++) if (roofs[i]! >= 0) roofs[i] = Math.max(2, Math.round(isFlat ? spec.heightOverrideM : roofs[i]! * scale)); }

  const isIn = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < depth && roofs[y * width + x]! >= 0;
  const walls = listMetricWalls(lines), rim: (RimCell & { wall: MetricWall; roof: number })[] = [];
  for (let y = 0; y < depth; y++) for (let x = 0; x < width; x++) if (isIn(x, y) && !(isIn(x + 1, y) && isIn(x - 1, y) && isIn(x, y + 1) && isIn(x, y - 1))) { const wall = findNearestWall(walls, x0 + x + 0.5, y0 + y + 0.5); rim.push({ x, y, side: wall.wall.side, normal: wall.wall.normal, wall, roof: roofs[y * width + x]! }); }
  const eaves = rim.map((c) => c.roof).sort((a, b) => a - b), eave = eaves[eaves.length >> 1] ?? 3, parapet = spec.parapet && isFlat ? Math.max(1, Math.round(spec.parapet.heightM)) : 0;
  const tallest = Math.max(...roofs, ...spec.features.map((f) => Math.round(f.topM)), 3) + parapet + OUTLINE_HEADROOM, grid = new VoxelGrid(width, depth, tallest + sink);
  const put = (x: number, y: number, z: number, hex: string, kind: number) => grid.put(x, y, z + sink, writer.registerPaint(hex), kind);

  const wallKind = FLOODLIT[spec.osmId] ?? Mat.Paint, roofKind = isFlat ? Mat.Paint : Mat.PaintSteep, isOpen = feature.tags.building === "roof";
  for (let y = 0; y < depth; y++) for (let x = 0; x < width; x++) {
    if (!isIn(x, y)) continue;
    const top = roofs[y * width + x]!;
    for (let z = isOpen ? top - 1 : -sink; z < top; z++) put(x, y, z, isFlat && z < top - 1 ? spec.upper?.hex ?? spec.wallHex : spec.roof.hex, isFlat && z < top - 1 ? wallKind : roofKind);
    if (isOpen && x % 7 === 3 && y % 7 === 3) for (let z = -sink; z < top - 1; z++) put(x, y, z, spec.trim.hex, Mat.Paint);
  }
  const mansard = spec.roof.form === "mansard" ? eave - Math.max(2, Math.round((eave - spec.groundFloorM) / Math.max(1, spec.floors))) : Infinity;
  for (const { x, y, roof, wall } of rim) {
    const along = (x0 + x + 0.5) * wall.right[0] + (y0 + y + 0.5) * wall.right[1] - wall.start, cell = { side: wall.wall.side, along: Math.min(wall.wall.length, Math.max(0, along)), length: wall.wall.length }, top = roof + parapet;
    // On sloped roofs the last voxel is the roof edge itself.
    for (let z = isOpen ? top - 1 : -sink; z < top; z++) {
      if (parapet && z >= roof) { put(x, y, z, spec.parapet!.hex, wallKind); continue; }
      const brush = paintFacade(spec, wallKind, cell, z, eave, roof), isSolid = brush.kind === wallKind;
      put(x, y, z, z >= mansard && isSolid && z < roof - 1 ? spec.roof.hex : brush.hex, z >= mansard && isSolid ? Mat.PaintSteep : brush.kind);
    }
  }
  const centre: Point = [Math.floor(width / 2), Math.floor(depth / 2)], ground = spec.floors === 1 ? eave : spec.groundFloorM, storey = spec.floors === 1 ? 3 : (eave - ground) / (spec.floors - 1);
  for (const f of spec.features) buildFeature(f, rim, centre, { ground, storey }, isFlat, (x, y) => Math.max(0, grid.readTop(x, y) - sink), put);
  return grid.emit(writer, x0, y0, low);
}
