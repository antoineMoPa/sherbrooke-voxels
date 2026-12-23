import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { projectLonLatToGrid, VOXEL } from "./config";
import type { Feature, Point } from "./osm";

/** One unit of the 2026 Québec property assessment roll (CC-BY 4.0), reduced by extractRoll.py to the units with a known floor count. */
export interface RollUnit { use: string; floors: number | null; year: string | null; floorArea: number | null; dwellings: number | null; lon: number; lat: number }

const REACH = 18 / VOXEL;

function measurePolygonDistance([px, py]: Point, line: Point[]): number {
  let inside = false, best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!, dx = bx - ax, dy = by - ay;
    if (ay <= py !== by <= py && px < ax + ((py - ay) / (by - ay)) * dx) inside = !inside;
    const f = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - ax - f * dx, py - ay - f * dy));
  }
  return inside ? 0 : best;
}

/** Assigns each assessment unit to the building under it, or to the largest one within 18 m (the point is a lot centre). */
export function matchRollToBuildings(buildings: Feature[]): Map<number, RollUnit[]> {
  const units = JSON.parse(gunzipSync(readFileSync("data/roll.json.gz")).toString()) as RollUnit[], cells = new Map<string, Feature[]>(), matches = new Map<number, RollUnit[]>();
  const areas = new Map<number, number>();
  for (const f of buildings) {
    const points = f.lines.flat(), xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    areas.set(f.id, (x1 - x0) * (y1 - y0));
    for (let x = Math.floor((x0 - REACH) / 32); x <= (x1 + REACH) / 32; x++) for (let y = Math.floor((y0 - REACH) / 32); y <= (y1 + REACH) / 32; y++) { const key = `${x},${y}`; const list = cells.get(key); if (list) list.push(f); else cells.set(key, [f]); }
  }
  for (const unit of units) {
    const point = projectLonLatToGrid(unit.lon, unit.lat); let best: Feature | undefined, score = Infinity;
    for (const f of cells.get(`${Math.floor(point[0] / 32)},${Math.floor(point[1] / 32)}`) ?? []) {
      const distance = Math.min(...f.lines.filter((l) => l.length > 2).map((l) => measurePolygonDistance(point, l)));
      if (distance > REACH) continue;
      const s = distance === 0 ? -1 : distance - Math.min(6, Math.sqrt(areas.get(f.id)!) / 3);
      if (s < score) { score = s; best = f; }
    }
    if (best) { const list = matches.get(best.id); if (list) list.push(unit); else matches.set(best.id, [unit]); }
  }
  return matches;
}
