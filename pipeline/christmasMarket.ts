import { Mat } from "../src/shared/materials";
import { COLUMNS_X, projectLonLatToGrid, VOXEL } from "./config";
import { listWalls, type Wall } from "./heroes/geometry";
import { FINE_CELL, type LandmarkWriter } from "./landmarkWriter";
import { type Colour, type LightMap } from "./lights";
import { findFeature, type Feature, type Point } from "./osm";
import type { Elevation } from "./terrain";
import type { Tree } from "./trees";

/**
 * Marché de Noël at the Marché de la Gare, 14 November to 20 December 2026.
 * Event photos (Bonjour Québec) show icicle lights on the eaves, closed shelters with paper lanterns, a garland arch, cut firs and glowing globes by the lake.
 */
const STATION = 12666426, SHELTERS = [803114048, 803114047], ARCH_SHELTER = 803114047;
/** Lakeside conifers seen on the 2023 aerial photos; the event photo shows them wrapped in white lights. */
const LIT_CONIFERS: Point[] = [[-71.898368, 45.397275], [-71.898342, 45.396843]];
const LAKESIDE: Point = [-71.8984, 45.39705], LAKESIDE_REACH = 45;
const GLOBES: { material: number; glow: Colour }[] = [
  { material: Mat.GlobeMagenta, glow: [0.9, 0.12, 1] }, { material: Mat.GlobeCyan, glow: [0.15, 0.7, 1] }, { material: Mat.GlobeTeal, glow: [0.1, 0.95, 0.85] }, { material: Mat.GlobeLime, glow: [0.75, 1, 0.25] }, { material: Mat.GlobeWhite, glow: [0.8, 0.88, 1] },
];
const LANTERN: Colour = [1, 0.68, 0.34];
const EAVE = 3, STATION_EAVE = 3, PAVILION_EAVE = 8;

function hash(n: number): number { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }

class MarketBuilder {
  constructor(private readonly elevation: Elevation, private readonly writer: LandmarkWriter, private readonly lights: LightMap) {}

  /** Ground height at a position in metres from the map's corner. */
  readGround(x: number, y: number): number { return this.elevation.ground[Math.floor(y / VOXEL) * COLUMNS_X + Math.floor(x / VOXEL)]!; }
  fill(x: number, y: number, bottom: number, height: number, material: number): void {
    this.writer.addCellRun(Math.floor(x / FINE_CELL), Math.floor(y / FINE_CELL), Math.round((bottom - this.writer.baseElevation) / FINE_CELL), Math.max(1, Math.round(height / FINE_CELL)), material);
  }
  glow(x: number, y: number, radius: number, colour: Colour, strength: number): void { this.lights.addLamp(x / VOXEL, y / VOXEL, radius, colour, strength); }

  /** Visits points along a wall, `offset` metres in front of it. */
  private walkWall(wall: Wall, offset: number, step: number, visit: (x: number, y: number, along: number) => void): void {
    for (let d = 0; d <= wall.length; d += step) { const t = d / wall.length; visit((wall.from[0] + (wall.to[0] - wall.from[0]) * t) * VOXEL + wall.normal[0] * offset, (wall.from[1] + (wall.to[1] - wall.from[1]) * t) * VOXEL + wall.normal[1] * offset, d); }
  }

  /** Strings of small white lights with drops of uneven length. */
  hangIcicles(wall: Wall, offset: number, eave: number, isWithin: (x: number, y: number) => boolean = () => true): void {
    this.walkWall(wall, offset, 0.5, (x, y, along) => { if (!isWithin(x, y)) return; const drop = 0.25 * (1 + Math.floor(hash(along * 2 + wall.from[0]) * 3)); this.fill(x, y, eave - drop, drop, Mat.Icicle); });
  }

  /** Closes a shelter with dark lower panels and frosted ones, lit from inside by the lanterns. */
  closeShelter(line: Point[], ground: number): void {
    for (const wall of listWalls(line)) {
      this.walkWall(wall, 0.2, 0.2, (x, y, along) => { this.fill(x, y, ground, 1.25, Mat.PanelDark); this.fill(x, y, ground + 1.25, EAVE - 1.25, along % 3 < 0.25 ? Mat.PanelDark : Mat.PanelLit); });
      this.hangIcicles(wall, 0.6, ground + EAVE + 0.25);
      this.walkWall(wall, 3, 5, (x, y) => this.glow(x, y, 6, LANTERN, 0.13));
    }
  }

  /** Green garland arch with red bows in the middle of a wall. Painted parking lines at its foot in the photo place it on the car park side. */
  raiseArch(wall: Wall, ground: number): void {
    const middle = wall.length / 2;
    this.walkWall(wall, 0.9, 0.2, (x, y, along) => {
      const u = Math.abs(along - middle); if (u > 1.75) return;
      const isPost = u > 1.1, bottom = isPost ? 0 : 2.5; this.fill(x, y, ground + bottom, 3.25 - bottom, Mat.FestiveTree);
      if (!isPost) this.fill(x, y, ground, 2.5, u < 0.8 ? Mat.PanelLit : Mat.PanelDark);
    });
    this.walkWall(wall, 1.15, 0.2, (x, y, along) => {
      const u = Math.abs(along - middle); if (u > 1.1 && u < 1.75) { this.fill(x, y, ground + 2.75, 0.5, Mat.BowRed); this.fill(x, y, ground + 0.5 + 0.25 * Math.round(hash(along) * 7), 0.25, Mat.Icicle); }
      if (u < 0.9) this.fill(x, y, ground + 2.25, 0.5, Mat.BowRed);   // the "Marché de Noël" banner
    });
  }

  /** The cut firs for sale stand in loose rows in front of the pavilion. */
  standFirs(centre: Point, right: Point, facing: Point): number {
    let count = 0;
    for (let row = 0; row < 3; row++) for (let k = -4; k <= 4; k++) {
      if (k === 0) continue;   // the way through to the door
      const u = k * 1.9 + hash(k + row * 17) * 0.7, v = row * 2 + hash(k * 3 + row) * 0.6, x = centre[0] + right[0] * u + facing[0] * v, y = centre[1] + right[1] * u + facing[1] * v;
      this.growFir(x, y, this.readGround(x, y), 1.75 + hash(k * 7 + row * 5) * 1.25, 0.85); count++;
    }
    return count;
  }
  private growFir(x: number, y: number, ground: number, height: number, radius: number): void {
    const cells = Math.ceil(radius / FINE_CELL);
    for (let b = -cells; b <= cells; b++) for (let a = -cells; a <= cells; a++) { const d = Math.hypot(a, b) * FINE_CELL; if (d <= radius) this.fill(x + a * FINE_CELL, y + b * FINE_CELL, ground, Math.max(0.25, height * (1 - d / radius) * 0.95), Mat.Conifer); }
  }

  /** Winds white lights around a conifer drawn by the viewer. */
  wrapConifer({ x, y, ground, height, radius }: Tree): void {
    for (let k = 0; k < 90; k++) { const t = 0.12 + 0.82 * (k / 90), a = k * 0.9, r = radius * (1 - t) + 0.6; this.fill(x * VOXEL + Math.cos(a) * r, y * VOXEL + Math.sin(a) * r, ground + t * height, 0.25, Mat.Icicle); }
    this.glow(x * VOXEL, y * VOXEL, 7, [0.8, 0.88, 1], 0.45);
  }

  /** Hangs a lit globe from a branch. */
  hangGlobe(x: number, y: number, height: number, size: number, index: number): void {
    const { material, glow } = GLOBES[index % GLOBES.length]!, r = size / 2, cells = Math.ceil(r / FINE_CELL), middle = this.readGround(x, y) + height;
    for (let b = -cells; b <= cells; b++) for (let a = -cells; a <= cells; a++) { const d = Math.hypot(a, b) * FINE_CELL; if (d > r) continue; const half = Math.sqrt(r * r - d * d); this.fill(x + a * FINE_CELL, y + b * FINE_CELL, middle - half, Math.max(0.25, half * 2), material); }
    this.glow(x, y, 5, glow, 0.3);
  }
}

function findLongestWall(line: Point[], side: Wall["side"]): Wall { return listWalls(line).filter((w) => w.side === side).reduce((best, w) => (w.length > best.length ? w : best)); }
function measureGap(tree: Tree, [lon, lat]: Point): number { const [x, y] = projectLonLatToGrid(lon, lat); return Math.hypot(tree.x - x, tree.y - y) * VOXEL; }

export function decorateChristmasMarket(features: Feature[], elevation: Elevation, trees: Tree[], writer: LandmarkWriter, lights: LightMap): Record<string, number> {
  const market = new MarketBuilder(elevation, writer, lights), station = findFeature(features, STATION).lines[0]!, walls = listWalls(station).filter((w) => w.side === "N" && w.length > 2);
  const xs = station.map((p) => p[0] * VOXEL), left = Math.min(...xs), front = left + (Math.max(...xs) - left) * 0.64;   // the pavilion's middle, from the aerial photos
  const grounds = station.map(([x, y]) => market.readGround(x * VOXEL, y * VOXEL)).sort((a, b) => a - b), ground = grounds[grounds.length >> 1]!, isPavilion = (x: number) => Math.abs(x - front) < 5.5;
  for (const wall of walls) { market.hangIcicles(wall, 2.7, ground + STATION_EAVE, (x) => !isPavilion(x)); market.hangIcicles(wall, 1.3, ground + PAVILION_EAVE, isPavilion); }

  for (const id of SHELTERS) {
    const line = findFeature(features, id).lines[0]!, at = line.map(([x, y]) => market.readGround(x * VOXEL, y * VOXEL)), floor = Math.min(...at);
    market.closeShelter(line, floor); if (id === ARCH_SHELTER) market.raiseArch(findLongestWall(line, "E"), floor);
  }

  const door = walls.reduce((best, w) => (Math.abs(((w.from[0] + w.to[0]) / 2) * VOXEL - front) < Math.abs(((best.from[0] + best.to[0]) / 2) * VOXEL - front) ? w : best)), t = (front / VOXEL - door.from[0]) / (door.to[0] - door.from[0]), facing = door.normal;
  const threshold: Point = [front, (door.from[1] + (door.to[1] - door.from[1]) * t) * VOXEL];
  const firs = market.standFirs([threshold[0] + facing[0] * 7, threshold[1] + facing[1] * 7], [-facing[1], facing[0]], facing);
  for (const d of [4, 10, 16]) market.glow(threshold[0] + facing[0] * d, threshold[1] + facing[1] * d, 9, LANTERN, 0.3);

  let globes = 0, wrapped = 0;
  for (const spot of LIT_CONIFERS) {
    const tree = trees.reduce((best, other) => (measureGap(other, spot) < measureGap(best, spot) ? other : best)); if (measureGap(tree, spot) > 8) continue;
    tree.isConifer = true; market.wrapConifer(tree); wrapped++;
  }
  for (const tree of trees) {
    if (tree.isConifer || tree.height < 4 || measureGap(tree, LAKESIDE) > LAKESIDE_REACH) continue;
    const x = tree.x * VOXEL, y = tree.y * VOXEL, turn = hash(x) * 6.28, reach = Math.min(2, tree.radius * 0.6) + 0.6;
    for (const k of [0, 1]) market.hangGlobe(x + Math.cos(turn + k * 2.6) * reach, y + Math.sin(turn + k * 2.6) * reach, Math.max(2.5, tree.height * (0.45 + 0.2 * k)), 0.75 + 0.5 * hash(y + k), globes++);
  }
  return { marketGlobes: globes, marketFirs: firs, marketConifers: wrapped };
}
