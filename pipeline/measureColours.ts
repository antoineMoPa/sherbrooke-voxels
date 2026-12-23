/**
 * Reads real roof and wall colours off the 2023 aerial mosaic and writes data/colours.json.gz (colours only, no image).
 * The photos were taken around noon, before leaf-out: a south wall in the sun shows as a strip beside the roof wherever the camera leaned that way.
 */
import { fork } from "node:child_process";
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { gzipSync } from "node:zlib";
import sharp from "sharp";
import { alignFootprints } from "./alignFootprints";
import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";
import { AERIAL_PIXEL, AERIAL_TILE, nameAerialTile } from "./fetchAerial";
import { isInsidePolygon, listWalls } from "./heroes/geometry";
import { loadFeatures, type Feature, type Point } from "./osm";
import { createGridSampler, loadRaster } from "./raster";

export type Rgb = [number, number, number];
export interface BuildingColours { roof: Rgb | null; wall: Rgb | null }

const PIXELS = VOXEL / AERIAL_PIXEL, SHIFT_REACH = 3, SHIFT_STEP = 0.4;
/** Largest Lab distance between two readings of one wall. */
const STEADY = 14;

/** Keeps the few decoded tiles around the current building. */
class AerialImage {
  private readonly tiles = new Map<string, Promise<Uint8Array>>();
  private readonly ready = new Map<string, Uint8Array>();
  async prepare(x0: number, y0: number, x1: number, y1: number): Promise<void> {
    for (let ty = Math.floor(y0 / AERIAL_TILE); ty <= Math.floor(y1 / AERIAL_TILE); ty++) for (let tx = Math.floor(x0 / AERIAL_TILE); tx <= Math.floor(x1 / AERIAL_TILE); tx++) {
      const key = `${tx},${ty}`; if (this.ready.has(key) || tx < 0 || ty < 0 || tx * AERIAL_TILE >= COLUMNS_X * PIXELS || ty * AERIAL_TILE >= COLUMNS_Y * PIXELS) continue;
      if (!this.tiles.has(key)) this.tiles.set(key, sharp(nameAerialTile(tx, ty)).removeAlpha().raw().toBuffer().then((b) => new Uint8Array(b)));
      this.ready.set(key, await this.tiles.get(key)!); this.tiles.delete(key);
      if (this.ready.size > 24) this.ready.delete(this.ready.keys().next().value!);
    }
  }
  /** Colour at a map position in columns, or null outside the image. */
  read(column: number, row: number): Rgb | null {
    const px = Math.floor(column * PIXELS), py = Math.floor(row * PIXELS), tile = this.ready.get(`${Math.floor(px / AERIAL_TILE)},${Math.floor(py / AERIAL_TILE)}`);
    if (!tile) return null;
    const o = ((py % AERIAL_TILE) * AERIAL_TILE + (px % AERIAL_TILE)) * 3; return [tile[o]!, tile[o + 1]!, tile[o + 2]!];
  }
}

function toLab([r, g, b]: Rgb): Rgb {
  const linear = [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * linear[0] + 0.3576 * linear[1] + 0.1805 * linear[2]) / 0.95047), y = f(0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]), z = f((0.0193 * linear[0] + 0.1192 * linear[1] + 0.9505 * linear[2]) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function measureColourGap(a: Rgb, b: Rgb): number { const p = toLab(a), q = toLab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }

function findMedianColour(colours: Rgb[]): Rgb | null {
  if (!colours.length) return null;
  return [0, 1, 2].map((c) => colours.map((v) => v[c]!).sort((a, b) => a - b)[colours.length >> 1]!) as Rgb;
}

interface Probe { x: number; y: number; nx: number; ny: number }
function listProbes(lines: Point[][]): Probe[] {
  return lines.flatMap(listWalls).filter((w) => w.length > 1.5).flatMap((w) => { const n = Math.min(24, Math.ceil(w.length / 0.6)); return Array.from({ length: n }, (_, k) => { const u = (k + 0.5) / n; return { x: w.from[0] + (w.to[0] - w.from[0]) * u, y: w.from[1] + (w.to[1] - w.from[1]) * u, nx: w.normal[0], ny: w.normal[1] }; }); });
}

/** Finds how far the roof sits from its outline in the image: cells just inside must look like the roof, those just outside must not. */
function findRoofShift(image: AerialImage, probes: Probe[], inside: Point[]): { shift: Point; roof: Rgb } | null {
  let best: { shift: Point; roof: Rgb } | null = null, score = -Infinity; const edges = probes.filter((_, i) => i % Math.ceil(probes.length / 48) === 0);
  for (let dy = -SHIFT_REACH; dy <= SHIFT_REACH + 0.01; dy += SHIFT_STEP) for (let dx = -SHIFT_REACH; dx <= SHIFT_REACH + 0.01; dx += SHIFT_STEP) {
    const sx = dx / VOXEL, sy = dy / VOXEL, roof = findMedianColour(inside.map(([x, y]) => image.read(x + sx, y + sy)).filter((c): c is Rgb => !!c)); if (!roof) continue;
    let s = 0, n = 0;
    for (const p of edges) { const near = image.read(p.x + sx - p.nx * 0.25, p.y + sy - p.ny * 0.25), far = image.read(p.x + sx + p.nx * 0.25, p.y + sy + p.ny * 0.25); if (!near || !far) continue; s += Math.min(40, measureColourGap(far, roof)) - Math.min(40, measureColourGap(near, roof)); n++; }
    const total = n ? s / n - 0.6 * Math.hypot(dx, dy) : -Infinity;
    if (total > score) { score = total; best = { shift: [sx, sy], roof }; }
  }
  return best;
}

/** Only two kinds of strip are trusted: light siding, brighter than all around it, and red brick, redder than all around it. Dull strips are often shadow, grass or a driveway. */
function rateWallStrip(strip: Rgb, yard: Rgb, roof: Rgb): number {
  const w = toLab(strip), y = toLab(yard), r = toLab(roof), light = w[0] - Math.max(y[0], r[0]), red = w[1] - Math.max(y[1], r[1]);
  if (w[0] > 66 && light > 7) return light;
  return w[0] > 34 && w[0] < 66 && w[1] > 7 && w[2] > 3 && red > 4 ? red * 1.5 : 0;
}

/** Reads the strip beside each wall that faces the midday sun and keeps the clearest one. */
function readSunlitWall(image: AerialImage, lines: Point[][], [sx, sy]: Point, roof: Rgb): Rgb | null {
  let best: Rgb | null = null, score = 0;
  for (const wall of lines.flatMap(listWalls)) {
    const [nx, ny] = wall.normal, metres = wall.length * VOXEL; if (ny < 0.2 || metres < 3) continue;
    const n = Math.min(40, Math.ceil(metres / 0.3)), readBand = (out: number) => findMedianColour(Array.from({ length: n }, (_, k) => { const u = (k + 0.5) / n; return image.read(wall.from[0] + (wall.to[0] - wall.from[0]) * u + sx + (nx * out) / VOXEL, wall.from[1] + (wall.to[1] - wall.from[1]) * u + sy + (ny * out) / VOXEL); }).filter((c): c is Rgb => !!c));
    const yard = readBand(3), bands = [0.1, 0.3, 0.5, 0.7, 0.9, 1.1, 1.3].map(readBand); if (!yard) continue;
    for (let k = 0; k + 1 < bands.length; k++) {
      const a = bands[k], b = bands[k + 1]; if (!a || !b || measureColourGap(a, b) > STEADY) continue;   // one bright band alone is only the gutter
      const s = Math.min(rateWallStrip(a, yard, roof), rateWallStrip(b, yard, roof)) * Math.min(1, metres / 6); if (s > score) { score = s; best = findMedianColour([a, b]); }
    }
  }
  return score > 4 ? best : null;
}

export async function measureBuildingColours(features: Feature[], part = 0, parts = 1): Promise<Map<number, BuildingColours>> {
  const image = new AerialImage(), out = new Map<number, BuildingColours>();
  const order = features.filter((f) => f.tags.building && f.kind !== "node" && f.lines.some((l) => l.length > 3)).map((f) => { const points = f.lines.flat(), xs = points.map((p) => p[0]), ys = points.map((p) => p[1]); return { f, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; });
  const row = (y: number) => Math.floor((y * PIXELS) / AERIAL_TILE);
  order.sort((a, b) => row(a.y0) - row(b.y0) || a.x0 - b.x0);
  for (const { f, x0, x1, y0, y1 } of order.slice(Math.floor((order.length * part) / parts), Math.floor((order.length * (part + 1)) / parts))) {
    if (x0 < 4 || y0 < 4 || x1 > COLUMNS_X - 4 || y1 > COLUMNS_Y - 4) continue;
    await image.prepare((x0 - 4) * PIXELS, (y0 - 4) * PIXELS, (x1 + 4) * PIXELS, (y1 + 4) * PIXELS);
    const lines = f.lines.filter((l) => l.length > 3), probes = listProbes(lines), inside: Point[] = [], step = Math.max(0.35, Math.sqrt(((x1 - x0) * (y1 - y0)) / 60));
    for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) if (isInsidePolygon([x, y], lines)) inside.push([x, y]);
    if (inside.length < 4 || !probes.length) continue;
    const found = findRoofShift(image, probes, inside); if (!found) continue;
    out.set(f.id, { roof: found.roof, wall: readSunlitWall(image, lines, found.shift, found.roof) });
  }
  return out;
}

type Packed = Record<string, [string, string]>;

/** Splits the city between processes: one alone needs six minutes. */
async function measureInParallel(): Promise<Packed> {
  const parts = Math.max(1, Math.min(6, availableParallelism() - 2));
  const runs = Array.from({ length: parts }, (_, k) => new Promise<Packed>((resolve, reject) => {
    const child = fork(process.argv[1]!, [String(k), String(parts)], { execArgv: process.execArgv }); let packed: Packed | null = null;
    child.on("message", (message) => { packed = message as Packed; child.disconnect(); }); child.on("exit", (code) => (packed ? resolve(packed) : reject(new Error(`part ${k} stopped with code ${code}`))));
  }));
  return Object.assign({}, ...(await Promise.all(runs))) as Packed;
}

if (process.argv[1]?.endsWith("measureColours.ts")) {
  if (process.send) {
    const features = loadFeatures(); alignFootprints(features, createGridSampler(loadRaster("dsm")));
    const toHex = (c: Rgb | null) => (c ? c.map((v) => v.toString(16).padStart(2, "0")).join("") : ""), measured = await measureBuildingColours(features, Number(process.argv[2]), Number(process.argv[3]));
    process.send(Object.fromEntries([...measured].map(([id, c]) => [id, [toHex(c.roof), toHex(c.wall)]])));
  } else {
    const packed = await measureInParallel(); writeFileSync("data/colours.json.gz", gzipSync(JSON.stringify(packed), { level: 9 }));
    console.log(Object.keys(packed).length, "roofs,", Object.values(packed).filter((c) => c[1]).length, "walls");
  }
}
