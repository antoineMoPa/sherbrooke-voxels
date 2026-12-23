import { VOXEL } from "./config";
import { listWalls } from "./heroes/geometry";
import type { Feature, Point } from "./osm";

type Sampler = (column: number, row: number) => number;
/** Typical offset between OSM outlines and lidar roofs, in metres (east, south): the starting guess and the fallback. */
const TYPICAL: Point = [0, 1];
const REACH = 5, CLEAR_STEP = 1.2;

/**
 * Slides every footprint (never more than 5 m) to where the lidar height drops most sharply across its walls.
 * OSM outlines are traced on imagery with its own offset, which otherwise smears roofs into the yards.
 */
export function alignFootprints(features: Feature[], dsm: Sampler): { aligned: number; medianShift: number } {
  const shifts: number[] = [];
  for (const f of features) {
    if (!f.tags.building || f.kind === "node") continue;
    const probes = f.lines.filter((l) => l.length > 3).flatMap(listWalls).filter((w) => w.length > 3).slice(0, 24).flatMap((w) => [0.25, 0.5, 0.75].map((u) => ({ x: w.from[0] + (w.to[0] - w.from[0]) * u, y: w.from[1] + (w.to[1] - w.from[1]) * u, n: w.normal })));
    const measureStep = (dx: number, dy: number) => {
      let sum = 0;
      for (const p of probes) { const x = p.x + dx / VOXEL, y = p.y + dy / VOXEL; sum += Math.min(4, Math.max(-4, dsm(x - p.n[0] * 0.75, y - p.n[1] * 0.75) - dsm(x + p.n[0] * 0.75, y + p.n[1] * 0.75))); }
      return probes.length ? sum / probes.length - 0.03 * Math.hypot(dx - TYPICAL[0], dy - TYPICAL[1]) : 0;
    };
    let best = TYPICAL, step = measureStep(...TYPICAL);
    const tryShift = (dx: number, dy: number) => { if (Math.hypot(dx, dy) > REACH) return; const s = measureStep(dx, dy); if (s > step) { step = s; best = [dx, dy]; } };
    for (let dx = -4; dx <= 4; dx += 2) for (let dy = -3; dy <= 5; dy += 2) tryShift(dx, dy);
    const [cx, cy] = best; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) tryShift(cx + dx, cy + dy);
    if (step < CLEAR_STEP) best = TYPICAL; else shifts.push(Math.hypot(...best));
    f.lines = f.lines.map((l) => l.map(([x, y]): Point => [x + best[0] / VOXEL, y + best[1] / VOXEL]));
  }
  return { aligned: shifts.length, medianShift: shifts.sort((a, b) => a - b)[shifts.length >> 1] ?? 0 };
}
