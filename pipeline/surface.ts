import { isTreeMaterial, Mat } from "../src/shared/materials";
import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";
import type { Feature } from "./osm";
import { fillPolygon, strokeLine } from "./rasterize";
import { BuildingLooks } from "./buildingLooks";
import { FINE_AREA, measureArea, readShapeHeight, shapeBuilding, type BuildingShape } from "./buildingShapes";
import { StreetIndex } from "./orientation";
import { matchRollToBuildings } from "./roll";
import type { Elevation, WinterScene } from "./terrain";
import { findTrees, thinCanopy, type Tree } from "./trees";
import { clearThinStrands } from "./wires";

type Sampler = (column: number, row: number) => number;
/** Everything known about each column, in metres until quantised. */
export interface Columns { ground: Float32Array; top: Float32Array; groundMat: Uint8Array; objectMat: Uint8Array; /** Storey height in decimetres, 0 outside buildings. */ storey: Uint8Array; /** Elevation of the building's lowest ground, so its window rows line up. */ base: Float32Array }

/** Winter thresholds read off the actual histograms of the 6 Feb 2024 pass (see README). */
const ICE_BRIGHTNESS = 0.08;
const CONIFER_NDVI = 0.25;
const TREE_MIN_HEIGHT = 2.5;
const ROOF_ROUGHNESS = 0.35;

const ROAD_LANES: Record<string, number> = { motorway: 2, trunk: 2, primary: 3, secondary: 2.6, tertiary: 2.4, residential: 2.2, unclassified: 2.2, service: 1.4, primary_link: 1.4, secondary_link: 1.4, tertiary_link: 1.4, pedestrian: 2 };
const PATHS = new Set(["footway", "path", "cycleway", "steps", "track"]);

/** Road width in metres: OSM width, else lanes, else a class default at 3.5 m a lane. */
export function measureRoadWidth(tags: Record<string, string>): number {
  if (Number(tags.width) > 0) return Number(tags.width);
  if (tags.service === "driveway") return 3;
  if (tags.highway && PATHS.has(tags.highway)) return 2.4;
  if (tags.railway) return 4;
  return (Number(tags.lanes) || ROAD_LANES[tags.highway ?? ""] || 2) * 3.5;
}

export function isGroundRoad(f: Feature): boolean { return f.kind === "way" && !isBridge(f) && !isUnderground(f) && !!f.tags.highway && !PATHS.has(f.tags.highway) && !!ROAD_LANES[f.tags.highway]; }
export function isGroundPath(f: Feature): boolean { return f.kind === "way" && !isBridge(f) && !isUnderground(f) && PATHS.has(f.tags.highway ?? ""); }
export function isSurfaceParking(f: Feature): boolean { return f.tags.amenity === "parking" && f.kind !== "node" && !isUnderground(f) && !/underground|multi-storey/.test(f.tags.parking ?? ""); }
export function isBridge(f: Feature): boolean { return f.kind === "way" && !!f.tags.bridge && f.tags.bridge !== "no" && !!(f.tags.highway || f.tags.railway); }
export function isUnderground(f: Feature): boolean { return (!!f.tags.tunnel && f.tags.tunnel !== "no") || Number(f.tags.layer) < 0 || f.tags.highway === "corridor" || f.tags.indoor === "yes"; }

function paintGround(features: Feature[], winter: WinterScene, columns: Columns, water: Uint8Array): void {
  const { groundMat } = columns;
  groundMat.fill(Mat.Snow);
  const paint = (material: number) => (i: number) => { groundMat[i] = material; };
  for (const f of features) if (f.tags.natural === "bare_rock" || f.tags.natural === "cliff" || f.tags.natural === "scree") fillPolygon(f.lines, paint(Mat.Rock));
  for (const f of features) if (f.tags["piste:type"] === "downhill") {
    for (const line of f.lines) strokeLine(line, 8 / VOXEL, paint(Mat.SkiRun));
    if (f.lines[0] && f.lines[0].length > 3 && String(f.lines[0][0]) === String(f.lines[0].at(-1))) fillPolygon(f.lines, paint(Mat.SkiRun));
  }
  for (const f of features) if (isSurfaceParking(f)) fillPolygon(f.lines, paint(Mat.Parking));
  for (const f of features) if (f.tags.natural === "water") fillPolygon(f.lines, (i) => { water[i] = 1; groundMat[i] = winter.brightness[i]! > ICE_BRIGHTNESS ? Mat.Ice : Mat.Water; });
  const lines = features.filter((f) => f.kind === "way" && !isBridge(f) && !isUnderground(f));
  for (const f of lines) if (f.tags.highway && PATHS.has(f.tags.highway)) strokeLine(f.lines[0]!, 0.7, (i) => { if (!water[i]) groundMat[i] = Mat.Path; });
  for (const f of lines) if (/^(rail|disused)$/.test(f.tags.railway ?? "")) strokeLine(f.lines[0]!, 1, (i) => { if (!water[i]) groundMat[i] = Mat.Rail; });
  for (const f of lines) if (f.tags.highway && ROAD_LANES[f.tags.highway]) strokeLine(f.lines[0]!, measureRoadWidth(f.tags) / 2 / VOXEL, (i) => { if (!water[i]) groundMat[i] = Mat.Road; });
}

const LANDMARK_WALLS: Record<number, number> = { 178827260: Mat.CityHall, 358618265: Mat.Cathedral, 382141830: Mat.PowerhouseRed };

function chooseWallMaterial(f: Feature): number {
  const { building = "yes", "building:material": material = "" } = f.tags;
  if (LANDMARK_WALLS[f.id]) return LANDMARK_WALLS[f.id]!;
  if (/brick/.test(material)) return Mat.Brick;
  if (/stone|masonry/.test(material)) return Mat.Stone;
  if (/concrete|cement/.test(material)) return Mat.Concrete;
  if (/church|cathedral|chapel|religious|monastery|convent/.test(building)) return Mat.Stone;
  if (/industrial|warehouse|hangar|garage|shed|roof/.test(building)) return Mat.Metal;
  if (/university|hospital|college|public|government|civic|parking/.test(building)) return Mat.Concrete;
  if (/commercial|retail|office|apartments|school|hotel/.test(building)) return Mat.Brick;
  return f.id % 5 < 3 ? Mat.SidingLight : f.id % 5 === 3 ? Mat.SidingWarm : Mat.Brick;
}

function readTaggedHeight(tags: Record<string, string>): number {
  const height = parseFloat(tags.height ?? "");
  return height > 0 ? height : Number(tags["building:levels"]) > 0 ? Number(tags["building:levels"]) * 3 : 0;
}

/** Heights inside footprints come from lidar; tags are used only where the building is newer than the survey. */
function raiseBuildings(features: Feature[], { surface }: Elevation, columns: Columns, footprint: Uint8Array, heroes: ReadonlySet<number>, dsm: Sampler, snap: (metres: number) => number): { stats: Record<string, number>; shapes: BuildingShape[] } {
  const roll = matchRollToBuildings(features.filter((f) => f.tags.building && f.kind !== "node" && (f.lines[0]?.length ?? 0) > 3));
  let measured = 0, tagged = 0, unknown = 0, counted = 0, hidden = 0, coloured = 0;
  const looks = new BuildingLooks(features), streets = new StreetIndex(features), shapes: BuildingShape[] = [];
  for (const f of features) {
    if (!f.tags.building || f.kind === "node") continue;
    const cells: number[] = [];
    fillPolygon(f.lines, (i) => cells.push(i));
    if (!cells.length) continue;
    const heights = cells.map((i) => surface[i]! - columns.ground[i]!).sort((a, b) => a - b);
    const units = roll.get(f.id) ?? [], listed = Math.max(0, ...units.map((u) => u.floors ?? 0));
    const median = heights[heights.length >> 1]!, fromTags = readTaggedHeight(f.tags) || (listed ? listed * 2.9 + 0.8 : 0), look = looks.chooseLook(f, chooseWallMaterial(f), Math.max(...f.lines.map(measureArea)) < FINE_AREA), wall = look.material;
    if (look.isWallMeasured) coloured++;
    if (median >= 2) measured++; else if (fromTags) tagged++; else unknown++;
    const base = Math.min(...cells.map((i) => columns.ground[i]!)), rise = median >= 2 ? Math.max(2, heights[heights.length >> 1]! + columns.ground[cells[0]!]! - base) : Math.max(VOXEL, fromTags);
    const estimated = Math.max(1, Math.round((rise - 1) / 3.1)), isPlausible = listed > 0 && rise / listed >= 2.2 && rise / listed <= 7;
    if (isPlausible) counted++;
    const isHome = units.some((u) => u.dwellings) || /house|detached|terrace|residential|apartments/.test(f.tags.building), storey = Math.min(isHome ? 3.6 : 6, Math.max(2.5, rise / (isPlausible ? listed : estimated)));
    const shape = heroes.has(f.id) ? null : shapeBuilding(f, { base: snap(base), storey, wall, look, floors: listed, measured: median >= 2, fallback: Math.max(VOXEL, fromTags), isSpired: /church|cathedral|chapel|religious/.test(f.tags.building) }, dsm, streets);
    if (shape) { shapes.push(shape); if (shape.fromFloors) hidden++; }
    for (const i of cells) {
      if (!heroes.has(f.id)) { columns.storey[i] = Math.round(storey * 10); columns.base[i] = base; }
      footprint[i] = 1; columns.objectMat[i] = wall;
      const shaped = shape ? readShapeHeight(shape, (i % COLUMNS_X) + 0.5, Math.floor(i / COLUMNS_X) + 0.5) : 0;
      if (shaped) columns.top[i] = Math.max(columns.ground[i]! + VOXEL, shape!.base + shaped);
      else if (median >= 2) {
        const patch = [];
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) patch.push(surface[i + b * COLUMNS_X + a] ?? surface[i]!);
        columns.top[i] = Math.max(columns.ground[i]! + VOXEL, patch.sort((a, b) => a - b)[4]!);
      } else columns.top[i] = columns.ground[i]! + Math.max(VOXEL, fromTags);
    }
  }
  return { shapes, stats: { buildingsFromLidar: measured, buildingsFromTags: tagged, buildingsHeightUnknown: unknown, floorsFromRoll: counted, roofsHiddenByTrees: hidden, wallsMeasured: coloured } };
}

/** Columns touching a building and no taller than it are eaves, not trees. */
function clearRoofEdges({ surface }: Elevation, columns: Columns, blocked: Uint8Array): void {
  const eaves: number[] = [];
  for (let i = COLUMNS_X + 1; i < blocked.length - COLUMNS_X - 1; i++) if (!blocked[i]) for (const j of [i - 1, i + 1, i - COLUMNS_X, i + COLUMNS_X, i - COLUMNS_X - 1, i - COLUMNS_X + 1, i + COLUMNS_X - 1, i + COLUMNS_X + 1]) if (columns.objectMat[j]! >= 30 && surface[i]! <= columns.top[j]! + 0.8) { eaves.push(i); break; }
  for (const i of eaves) blocked[i] = 1;
}

/** Real sheds are low, compact blocks. Smaller or taller flat patches are treetops. Returns how many columns stay structures. */
function dropFalseStructures(columns: Columns): number {
  const { objectMat, top, ground } = columns, seen = new Uint8Array(objectMat.length), patch: number[] = []; let kept = 0;
  for (let start = 0; start < objectMat.length; start++) {
    if (objectMat[start] !== Mat.Structure || seen[start]) continue;
    patch.length = 0; patch.push(start); seen[start] = 1; let trees = 0, rim = 0, height = 0;
    for (let k = 0; k < patch.length; k++) {
      const i = patch[k]!; height += top[i]! - ground[i]!;
      for (const j of [i - 1, i + 1, i - COLUMNS_X, i + COLUMNS_X]) { if (objectMat[j] === Mat.Structure) { if (!seen[j]) { seen[j] = 1; patch.push(j); } } else { rim++; if (isTreeMaterial(objectMat[j] ?? 0)) trees++; } }
    }
    if (patch.length >= 6 && height / patch.length < 9 && trees / rim < 0.5) kept += patch.length; else for (const i of patch) objectMat[i] = Mat.Deciduous;
  }
  return kept;
}

function growTrees(elevation: Elevation, winter: WinterScene, columns: Columns, blocked: Uint8Array, streetside: Uint8Array): Record<string, number> {
  let conifer = 0, deciduous = 0, structure = 0;
  const tall = new Uint8Array(blocked.length);
  for (let i = 0; i < tall.length; i++) tall[i] = +(!blocked[i] && elevation.surface[i]! - elevation.ground[i]! >= TREE_MIN_HEIGHT);
  const wires = clearThinStrands(tall, COLUMNS_X, streetside);
  for (let y = 1; y < COLUMNS_Y - 1; y++) for (let x = 1; x < COLUMNS_X - 1; x++) {
    const i = y * COLUMNS_X + x, height = elevation.surface[i]! - elevation.ground[i]!;
    if (!tall[i]) continue;
    const isFlat = elevation.roughness[i]! < ROOF_ROUGHNESS && height < 25;
    if (isFlat && winter.ndvi[i]! < CONIFER_NDVI) { columns.objectMat[i] = Mat.Structure; structure++; }
    else if (winter.ndvi[i]! > CONIFER_NDVI) { columns.objectMat[i] = Mat.Conifer; conifer++; }
    else { columns.objectMat[i] = Mat.Deciduous; deciduous++; }
    columns.top[i] = elevation.surface[i]!;
  }
  const kept = dropFalseStructures(columns);
  return { coniferColumns: conifer, deciduousColumns: deciduous + structure - kept, unmappedStructureColumns: kept, wireColumnsCleared: wires };
}

export function buildSurface(features: Feature[], elevation: Elevation, winter: WinterScene, heroes: ReadonlySet<number>, dsm: Sampler, snap: (metres: number) => number): { columns: Columns; water: Uint8Array; shapes: BuildingShape[]; trees: Tree[]; stats: Record<string, number> } {
  const size = COLUMNS_X * COLUMNS_Y;
  const columns: Columns = { ground: elevation.ground, top: elevation.ground.slice(), groundMat: new Uint8Array(size), objectMat: new Uint8Array(size), storey: new Uint8Array(size), base: new Float32Array(size) };
  const water = new Uint8Array(size), blocked = new Uint8Array(size);
  paintGround(features, winter, columns, water);
  const buildings = raiseBuildings(features, elevation, columns, blocked, heroes, dsm, snap);
  // Bridges, dams, open water and masts are modelled apart, so their lidar returns must not turn into trees.
  for (const f of features) {
    if (isBridge(f)) strokeLine(f.lines[0]!, measureRoadWidth(f.tags) / 2 / VOXEL + 2, (i) => { if (!blocked[i] || water[i]) { blocked[i] = 1; columns.objectMat[i] = 0; columns.top[i] = columns.ground[i]!; } });
    if (f.tags.waterway === "dam") strokeLine(f.lines[0]!, 3, (i) => { blocked[i] = 1; });
    if (/mast|tower|cross/.test(f.tags.man_made ?? "") && f.kind === "node") { const [x, y] = f.lines[0]![0]!; strokeLine([[x - 0.1, y], [x + 0.1, y]], f.tags.man_made === "cross" ? 7 : 2, (i) => { blocked[i] = 1; }); }
  }
  for (let i = 0; i < size; i++) if (water[i]) blocked[i] = 1;
  const streetside = new Uint8Array(size);
  for (const f of features) if (f.tags.highway && ROAD_LANES[f.tags.highway] && f.kind === "way" && !isUnderground(f)) strokeLine(f.lines[0]!, (measureRoadWidth(f.tags) / 2 + 8) / VOXEL, (i) => { streetside[i] = 1; });
  clearRoofEdges(elevation, columns, blocked);
  const canopy = growTrees(elevation, winter, columns, blocked, streetside), trees = findTrees(columns.objectMat, columns.top, columns.ground, columns.groundMat, blocked);
  thinCanopy(trees, columns.objectMat, columns.top, columns.ground);
  return { columns, water, shapes: buildings.shapes, trees, stats: { ...buildings.stats, ...canopy, trees: trees.length } };
}
