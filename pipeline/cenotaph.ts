import { Mat } from "../src/shared/materials";
import { COLUMNS_X, projectLonLatToGrid, VOXEL } from "./config";
import { FINE_CELL, type LandmarkWriter } from "./landmarkWriter";
import type { Point } from "./osm";
import type { Elevation } from "./terrain";

type Vec = [number, number, number];
/** Position from the 2023 aerial and lidar; the figures look down King Street, toward the river (restorer's photo). */
const PLACE: [number, number] = [-71.891436, 45.400755], BEARING = 52;

function measureSegment([x, y, z]: Vec, a: Vec, b: Vec): number {
  const d: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], t = Math.min(1, Math.max(0, ((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
  return Math.hypot(x - a[0] - t * d[0], y - a[1] - t * d[1], z - a[2] - t * d[2]);
}

/** Limbs as [from, to, radius]; u = viewer's right, v = toward the viewer, h = height. Proportions follow the frontal photo. */
function listSoldierLimbs(u: number, v: number, lean: number): [Vec, Vec, number][] {
  const foot = 2.7;
  return [
    [[u - 0.35 - lean, v, foot], [u - 0.12, v, foot + 1.25], 0.2], [[u + 0.4 - lean, v + 0.1, foot], [u + 0.12, v, foot + 1.25], 0.2],
    [[u, v, foot + 1.3], [u + lean * 0.4, v, foot + 2.15], 0.36], [[u + lean * 0.5, v, foot + 2.6], [u + lean * 0.5, v, foot + 2.65], 0.24],
    [[u - 0.42, v + 0.1, foot + 2.1], [u - 0.5, v + 0.35, foot + 1.45], 0.14], [[u + 0.42, v + 0.1, foot + 2.1], [u + 0.6, v + 0.35, foot + 1.6], 0.14],
  ];
}
const BRONZE: [Vec, Vec, number][] = [
  ...listSoldierLimbs(-1.05, 1.15, 0.1), ...listSoldierLimbs(-0.2, 1.4, -0.12), ...listSoldierLimbs(0.95, 1.2, 0.15),
  [[1.35, 1.3, 4.75], [2.05, 1.4, 4.5], 0.13],                                                   // right-hand soldier's outstretched arm
  [[-0.6, 1.8, 2.8], [-0.55, 1.75, 4.6], 0.08], [[0.45, 1.75, 4.1], [1.0, 1.6, 5.4], 0.08],      // rifles
  [[-0.5, 0.5, 5.4], [0.5, 0.5, 5.7], 0.5],                                                       // rock
  [[0.12, 0.5, 6.1], [0.05, 0.5, 7.2], 0.17], [[-0.35, 0.4, 6.3], [-0.05, 0.5, 7.2], 0.28], [[-0.75, 0.2, 6.75], [-0.2, 0.4, 7.1], 0.16], // legs and drapery
  [[0, 0.5, 7.2], [0.2, 0.55, 8.1], 0.29], [[0.3, 0.6, 8.6], [0.32, 0.6, 8.65], 0.2],             // torso and head
  [[0.4, 0.6, 8.15], [0.95, 0.75, 8.25], 0.12], [[0.95, 0.75, 8.25], [1.4, 0.8, 8.75], 0.12],    // raised arm
  [[0.05, 0.6, 8.05], [-0.4, 0.9, 8.0], 0.12], [[-0.4, 0.95, 8.0], [-0.45, 0.95, 8.35], 0.14],   // wreath arm
];

/** The near wing sweeps up to the viewer's left; the far one is folded behind it. */
function isInWing(u: number, v: number, h: number): boolean {
  const t = (-u - 0.05) / 1.55; if (t < 0 || t > 1) return false;
  const lead = 8.1 + 1.25 * t ** 0.8, trail = lead - 0.25 - 1.15 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.15));
  return h <= lead && h >= trail && Math.abs(v - (0.25 - 0.35 * t)) < 0.17;
}

function chooseMaterial(u: number, v: number, h: number): number {
  if (BRONZE.some(([a, b, r]) => measureSegment([u, v, h], a, b) <= r) || isInWing(u, v, h)) return Mat.Bronze;
  const side = Math.abs(u);
  if (h < 0.45) return side < 2.6 && v > -1.4 && v < 2.1 ? Mat.Granite : 0;
  if (h < 2.7) return side < (h < 0.9 ? 2.3 : 1.75) && v > -1 && v < 1.85 ? (v > 1.6 && h > 1.2 && h < 2.4 && side < 1.35 ? Mat.GraniteDark : Mat.Granite) : side < 2.3 && v > -1 && v < 0.6 ? Mat.Granite : 0;
  if (h < 5.4) return side < (h < 4.2 ? 2.3 : h < 5.1 ? 1.95 : 1.6) && v > -1 && v < 0.55 ? Mat.Granite : 0;
  return 0;
}

/** Monument aux Braves (G. W. Hill, 1926): three soldiers and an angel in bronze on Stanstead granite, 9.3 m to the wing tip. */
export function buildCenotaph(elevation: Elevation, writer: LandmarkWriter): Point {
  const [column, row] = projectLonLatToGrid(...PLACE), a = (BEARING * Math.PI) / 180, facing: Point = [Math.sin(a), -Math.cos(a)], right: Point = [facing[1], -facing[0]];
  const ground = elevation.ground[Math.floor(row) * COLUMNS_X + Math.floor(column)]!, cx = Math.round((column * VOXEL) / FINE_CELL), cy = Math.round((row * VOXEL) / FINE_CELL), base = Math.round((writer.snapToVoxel(ground) - writer.baseElevation) / FINE_CELL);
  const reach = Math.ceil(3.6 / FINE_CELL);
  for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
    const px = (x + 0.5) * FINE_CELL, py = (y + 0.5) * FINE_CELL, u = px * right[0] + py * right[1], v = px * facing[0] + py * facing[1];
    let start = 0, material = 0;
    for (let z = 0; z <= 40; z++) {
      const next = z < 40 ? chooseMaterial(u, v, (z + 0.5) * FINE_CELL) : 0;
      if (next === material) continue;
      if (material) writer.addCellRun(cx + x, cy + y, base + start, z - start, material);
      start = z; material = next;
    }
  }
  return [column, row];
}
