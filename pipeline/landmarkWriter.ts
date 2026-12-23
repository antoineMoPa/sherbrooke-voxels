import { DETAIL_CELL, HERO_CELL, LANDMARK_CELL, LANDMARK_STRIDE } from "../src/shared/format";
import { Mat } from "../src/shared/materials";
import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";
import { interpolateLine, measureLine, type Point } from "./osm";

export const FINE_CELL = DETAIL_CELL;
const paints = new Map<string, number>();
export function listPaints(): string[] { return [...paints.keys()]; }

/** Collects vertical runs of small voxels for things a 2 m height field cannot hold: bridges, crosses, lamps, hero buildings. */
export class LandmarkWriter {
  private readonly runs = new Map<string, [number, number, number, number, number, number]>();
  constructor(readonly baseElevation: number, private readonly cell: number = LANDMARK_CELL) {}

  /** Elevation of the drawn ground, which moves in 2 m steps. */
  snapToVoxel(elevation: number): number { return this.baseElevation + Math.round((elevation - this.baseElevation) / VOXEL) * VOXEL; }
  registerPaint(hex: string): number { const key = hex.toLowerCase(), known = paints.get(key); if (known !== undefined) return known; paints.set(key, paints.size); return paints.size - 1; }

  /** x, y in metres from the map's north-west corner; `elevation` in metres above sea level. */
  addRun(x: number, y: number, elevation: number, height: number, material: number): void {
    const cx = Math.floor(x), cy = Math.floor(y), z = Math.round(elevation - this.baseElevation), h = Math.max(1, Math.round(height));
    this.addPaintedRun(cx, cy, z, h, material, 0, 0);
  }
  /** Same, in whole cells. */
  addCellRun(x: number, y: number, z: number, height: number, material: number): void { this.addPaintedRun(x, y, z, height, material, 0, 0); }
  addPaintedRun(x: number, y: number, z: number, height: number, material: number, faces: number, paint: number): void {
    if (x < 0 || y < 0 || x * this.cell >= COLUMNS_X * VOXEL || y * this.cell >= COLUMNS_Y * VOXEL || z < 0) return;
    this.runs.set(`${x},${y},${z}`, [x, y, z, height, material | (faces << 8), paint]);
  }

  encode(): { data: Uint16Array; count: number } { return { data: Uint16Array.from([...this.runs.values()].flat()), count: this.runs.size }; }
}

/** Collects hero runs: each building writes in the cells of its own turned grid. */
export class HeroWriter extends LandmarkWriter {
  constructor(baseElevation: number, private readonly frame: number) { super(baseElevation, HERO_CELL); }
  listFramedRuns(): number[] { const { data } = this.encode(), out: number[] = []; for (let o = 0; o < data.length; o += LANDMARK_STRIDE) out.push(...data.subarray(o, o + LANDMARK_STRIDE), this.frame); return out; }
}

export interface DeckCell { x: number; y: number; along: number; across: number; t: number }

/** Lists the 1 m cells of a ribbon following a line given in grid columns; `across` is signed, right side positive. */
export function listRibbonCells(line: Point[], width: number): DeckCell[] {
  const cells = new Map<string, DeckCell>(), length = measureLine(line) * VOXEL;
  for (let along = 0; along <= length; along += 0.5) {
    const { point, tangent } = interpolateLine(line, along / VOXEL);
    for (let across = -width / 2; across <= width / 2 + 0.01; across += 0.5) {
      const x = point[0] * VOXEL - tangent[1] * across, y = point[1] * VOXEL + tangent[0] * across, key = `${Math.floor(x)},${Math.floor(y)}`;
      const previous = cells.get(key);
      if (!previous || Math.abs(across) > Math.abs(previous.across)) cells.set(key, { x, y, along, across, t: along / length });
    }
  }
  return [...cells.values()];
}

/** Is this cell on a Warren-truss diagonal? `rise` is the height above the bottom chord. */
export function isTrussDiagonal(along: number, rise: number, height: number, bay: number): boolean {
  const phase = (along % bay) / bay, target = (phase < 0.5 ? phase * 2 : 2 - phase * 2) * height;
  return Math.abs(target - rise) < Math.max(0.75, height / bay);
}

export { Mat };
