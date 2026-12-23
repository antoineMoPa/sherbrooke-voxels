/** Checks the shipped voxels against independent real-world facts. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { projectLonLatToGrid } from "../pipeline/config";
import { computeSunPosition } from "../pipeline/shade";
import { FRAME_STRIDE, HERO_STRIDE, LANDMARK_STRIDE, type MapMeta } from "../src/shared/format";
import { Mat } from "../src/shared/materials";

const meta = JSON.parse(readFileSync("public/data/meta.json", "utf8")) as MapMeta;
const columns = gunzipSync(readFileSync("public/data/columns.bin")), runs = gunzipSync(readFileSync("public/data/landmarks.bin"));
const landmarks = new Uint16Array(runs.buffer, runs.byteOffset, runs.byteLength / 2), size = meta.columnsX * meta.columnsY;
const readPlane = (plane: number, lon: number, lat: number) => { const [x, y] = projectLonLatToGrid(lon, lat); return columns[plane * size + Math.floor(y) * meta.columnsX + Math.floor(x)]!; };
const readElevation = (lon: number, lat: number) => meta.baseElevation + readPlane(0, lon, lat) * meta.voxel;

test("the summit of Mont Bellevue is near its published 333 m", () => {
  let summit = 0;
  for (let i = -20; i <= 20; i++) for (let j = -20; j <= 20; j++) summit = Math.max(summit, readElevation(-71.91305 + i * 5e-5, 45.37963 + j * 5e-5));
  assert.ok(Math.abs(summit - 333) <= 6, `summit is ${summit} m`);
});
test("the Magog drops into the lower Saint-François", () => { assert.ok(readElevation(-71.9035, 45.396) - readElevation(-71.8885, 45.4035) > 30); });
test("rivers and lake are water or ice", () => { for (const [lon, lat] of [[-71.9035, 45.396], [-71.8815, 45.3951]] as const) assert.ok(([Mat.Ice, Mat.Water] as number[]).includes(readPlane(2, lon, lat))); });
test("floodlit city hall and cathedral runs land where OSM maps them", () => {
  const load = (name: string) => { const bytes = gunzipSync(readFileSync(`public/data/${name}.bin`)); return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); };
  const heroes = new Uint16Array(load("heroes")), frames = new Float32Array(load("frames"));
  for (const [id, material] of [["hotel-de-ville", Mat.PaintFloodAmber], ["cathedrale", Mat.PaintFloodWhite]] as const) {
    const place = meta.places.find((p) => p.id === id)!; let sumX = 0, sumY = 0, runs = 0;
    for (let o = 0; o < heroes.length; o += HERO_STRIDE) if ((heroes[o + 4]! & 255) === material) {
      const [x, y, cos, sin, cell] = frames.subarray(heroes[o + 6]! * FRAME_STRIDE) as unknown as [number, number, number, number, number], u = heroes[o]! * cell, v = heroes[o + 1]! * cell;
      sumX += x + u * cos - v * sin; sumY += y + u * sin + v * cos; runs++;
    }
    assert.ok(runs > 100, `${id}: ${runs} runs`); assert.ok(Math.hypot(sumX / runs - place.x, sumY / runs - place.y) < 12, `${id} is off its footprint`);
  }
});
test("the red cross is 33-34 m tall with a 17 m arm span", () => {
  const cells = []; for (let i = 0; i < landmarks.length; i += LANDMARK_STRIDE) if (landmarks[i + 4] === Mat.NeonRed) cells.push([landmarks[i]!, landmarks[i + 2]!]);
  const xs = cells.map((c) => c[0]!), zs = cells.map((c) => c[1]!);
  assert.equal(Math.max(...xs) - Math.min(...xs) + 1, 17);
  assert.equal(Math.max(...zs) - Math.min(...zs) + 1, 34 - 11);
});
test("solar noon altitude on 23 December is 90 - latitude - 23.4", () => { assert.ok(Math.abs(computeSunPosition(12).altitude - 21.2) < 0.1); });

test("King Street reads as road and the close-up ground stays within 1.5 m of the coarse one", () => {
  const edges = gunzipSync(readFileSync("public/data/edges.bin")), [x, y] = projectLonLatToGrid(-71.891436, 45.400755); let paved = 0;
  for (let b = -8; b <= 8; b++) for (let a = -8; a <= 8; a++) if (edges[(Math.floor(y) + b) * meta.columnsX + Math.floor(x) + a]! > 128) paved++;
  assert.ok(paved > 60, `${paved} paved columns`);
  let far = 0; for (let i = 6 * size; i < 7 * size; i++) if (Math.abs(columns[i]! - 8) > 3) far++;
  assert.ok(far / size < 0.005, `${far} columns drift`);
});

test("the Christmas market is lit where OSM maps the Marché de la Gare", () => {
  const bytes = gunzipSync(readFileSync("public/data/details.bin")), cells = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2), [x, y] = projectLonLatToGrid(-71.89787, 45.39663), found = new Set<number>();
  for (let o = 0; o < cells.length; o += LANDMARK_STRIDE) if (Math.hypot(cells[o]! / 8 - x, cells[o + 1]! / 8 - y) * meta.voxel < 130) found.add(cells[o + 4]! & 255);
  for (const material of [Mat.Icicle, Mat.PanelLit, Mat.BowRed, Mat.Conifer, Mat.GlobeMagenta, Mat.GlobeCyan]) assert.ok(found.has(material), `material ${material} is missing`);
  assert.equal(meta.stats.marketConifers, 2);
});
