/** Picks up to 60 buildings with the best street-level evidence and writes one fact sheet each. Finished and rejected specs keep their verdict. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { COLUMNS_X, projectLonLatToGrid, VOXEL } from "../config";
import { loadFeatures, type Feature } from "../osm";
import { createGridSampler, loadRaster } from "../raster";
import { fillPolygon } from "../rasterize";
import { matchRollToBuildings } from "../roll";
import { loadHeroSpecs } from "./voxeliseHeroes";
import { listWalls, type Side } from "./geometry";

const BUDGET = 60, HALF_FOV = 29.5, MAX_DISTANCE = 60;
/** The dashcam's GPS trails its true position by up to 35 m, so a building must stay in view with and without that lag. */
const GPS_LAG = 35;
/** Landmarks documented by geotagged Wikimedia Commons photos instead of street photos. */
const COMMONS: Record<number, string[]> = JSON.parse(readFileSync("pipeline/heroes/commons.json", "utf8")) as Record<number, string[]>;
interface Photo { id: string; geometry: { coordinates: [number, number] }; properties: { "view:azimuth": number; datetime: string }; assets: { hd: { href: string } } }
interface View { photo: string; url: string; date: string; distance: number; left: number; right: number; sides: Side[] }

const photos = JSON.parse(readFileSync("data/raw/panoramax/index.json", "utf8")) as Photo[];
const buildings = loadFeatures().filter((f) => f.tags.building && f.kind !== "node" && (f.lines[0]?.length ?? 0) > 3);
const boxes = buildings.map((f) => { const p = f.lines.flat(); return { x: (Math.min(...p.map((q) => q[0])) + Math.max(...p.map((q) => q[0]))) / 2, y: (Math.min(...p.map((q) => q[1])) + Math.max(...p.map((q) => q[1]))) / 2, r: Math.hypot(Math.max(...p.map((q) => q[0])) - Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1])) - Math.min(...p.map((q) => q[1]))) / 2 }; });
const walls = buildings.map((f) => f.lines.flatMap(listWalls));

/** Casts one ray per degree of the photo; the first wall hit is what the camera sees. */
function findVisibleBuildings(photo: Photo, lag: number): Map<number, View> {
  const azimuth = photo.properties["view:azimuth"], [px, py] = projectLonLatToGrid(...photo.geometry.coordinates), cx = px + (Math.sin((azimuth * Math.PI) / 180) * lag) / VOXEL, cy = py - (Math.cos((azimuth * Math.PI) / 180) * lag) / VOXEL, reach = MAX_DISTANCE / VOXEL;
  const near = boxes.flatMap((b, i) => (Math.hypot(b.x - cx, b.y - cy) < reach + b.r ? [i] : [])), views = new Map<number, View>();
  for (let angle = -HALF_FOV; angle <= HALF_FOV; angle++) {
    const a = ((azimuth + angle) * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a); let best = reach, hit = -1, side: Side = "N";
    for (const i of near) for (const w of walls[i]!) {
      const ex = w.to[0] - w.from[0], ey = w.to[1] - w.from[1], d = dx * ey - dy * ex; if (Math.abs(d) < 1e-9) continue;
      const u = ((w.from[0] - cx) * ey - (w.from[1] - cy) * ex) / d, v = ((w.from[0] - cx) * dy - (w.from[1] - cy) * dx) / d;
      if (u > 0.5 && u < best && v >= 0 && v <= 1) { best = u; hit = i; side = w.side; }
    }
    if (hit < 0) continue;
    const view = views.get(hit) ?? { photo: photo.id, url: photo.assets.hd.href, date: photo.properties.datetime.slice(0, 10), distance: Infinity, left: angle, right: angle, sides: [] };
    view.right = angle; view.distance = Math.min(view.distance, Math.round(best * VOXEL)); if (!view.sides.includes(side)) view.sides.push(side);
    views.set(hit, view);
  }
  return views;
}

const seen = new Map<number, View[]>();
for (const photo of photos) {
  const lagged = findVisibleBuildings(photo, GPS_LAG);
  for (const [i, view] of findVisibleBuildings(photo, 0)) if (view.right - view.left >= 7 && (lagged.get(i)?.right ?? 0) - (lagged.get(i)?.left ?? 0) >= 7) { const list = seen.get(i); if (list) list.push(view); else seen.set(i, [view]); }
}

/** Prefers views where the building is wide in frame and not glued to the lens, then a second one from another side. */
function chooseViews(views: View[]): View[] {
  const rate = (v: View) => (v.right - v.left) * (v.distance < 10 ? 0.6 : v.distance > 45 ? 0.7 : 1), chosen: View[] = [];
  for (const v of [...views].sort((a, b) => rate(b) - rate(a))) {
    if (chosen.length === 3) break;
    if (chosen.every((c) => c.sides.some((s) => !v.sides.includes(s)) || v.sides.some((s) => !c.sides.includes(s)) || Math.abs(c.distance - v.distance) > 8)) chosen.push(v);
  }
  return chosen;
}

const dsm = createGridSampler(loadRaster("dsm")), dtm = createGridSampler(loadRaster("dtm"));
function measureRoof(f: Feature): { heights: number[]; ground: number } {
  const heights: number[] = [], grounds: number[] = [];
  fillPolygon(f.lines, (i) => { const x = (i % COLUMNS_X) + 0.5, y = Math.floor(i / COLUMNS_X) + 0.5; grounds.push(dtm(x, y)); heights.push(dsm(x, y)); });
  const ground = grounds.sort((a, b) => a - b)[grounds.length >> 1] ?? 0;
  return { heights: heights.map((h) => h - ground).sort((a, b) => a - b), ground };
}

const roll = matchRollToBuildings(buildings), finished = new Set(loadHeroSpecs().keys()), rejected = new Set((existsSync("data/heroes") ? readdirSync("data/heroes") : []).map((name) => parseInt(name)).filter((id) => !finished.has(id))), wanted = new Set([...finished, ...Object.keys(COMMONS).map(Number)]);
const candidates = buildings.flatMap((f, i) => {
  const { heights } = measureRoof(f), median = heights[heights.length >> 1] ?? 0, area = heights.length * VOXEL * VOXEL, views = chooseViews(seen.get(i) ?? []);
  if (rejected.has(f.id) || !wanted.has(f.id) && (!views.length || area < 90 || median < 2.5)) return [];
  const width = Math.max(0, ...views.map((v) => v.right - v.left)), score = wanted.has(f.id) ? 1e6 : width + 8 * views.length + 7 * Math.log2(area / 100) + 1.5 * median;
  const at = (q: number) => Number((heights[Math.floor(q * (heights.length - 1))] ?? 0).toFixed(1));
  return [{ f, score, sheet: {
    osmId: f.id, name: f.tags.name ?? null, building: f.tags.building, area, footprint: f.lines.map((l) => l.map(([x, y]) => [Number((x * VOXEL).toFixed(1)), Number((y * VOXEL).toFixed(1))])),
    walls: f.lines.flatMap(listWalls).filter((w) => w.length >= 3).map((w) => ({ side: w.side, length: Math.round(w.length) })),
    lidar: { p10: at(0.1), median: at(0.5), p90: at(0.9), max: at(1) },
    roll: (roll.get(f.id) ?? []).slice(0, 4).map(({ floors, year, use, dwellings, floorArea }) => ({ floors, year, use, dwellings, floorArea })),
    views, commons: COMMONS[f.id] ?? [],
  } }];
}).sort((a, b) => b.score - a.score).slice(0, BUDGET);
writeFileSync("data/raw/panoramax/heroes.json", JSON.stringify(candidates.map((c) => c.sheet), null, 1));

// How far apart are the roll's floor counts and the lidar heights? This validates the match before anything uses it.
const perFloor = buildings.flatMap((f) => { const u = roll.get(f.id), floors = Math.max(0, ...(u ?? []).map((x) => x.floors ?? 0)), h = measureRoof(f).heights; return floors && h.length > 15 ? [{ floors, h: h[h.length >> 1]! }] : []; });
for (const n of [1, 2, 3, 4, 5, 6]) { const h = perFloor.filter((p) => p.floors === n).map((p) => p.h).sort((a, b) => a - b); console.log(`${n} floors: ${h.length} buildings, lidar median ${h[h.length >> 1]?.toFixed(1)} m (p25 ${h[h.length >> 2]?.toFixed(1)}, p75 ${h[Math.floor(h.length * 0.75)]?.toFixed(1)})`); }
console.log("buildings", buildings.length, "matched to roll", roll.size, "| seen by a street photo", seen.size, "| chosen", candidates.length, "views", candidates.reduce((n, c) => n + c.sheet.views.length, 0));
console.log(candidates.map((c) => `${c.f.id} ${c.sheet.name ?? "?"} [${c.sheet.views.length}+${c.sheet.commons.length}] ${c.sheet.area}m2 ${c.sheet.lidar.median}m`).join("\n"));
