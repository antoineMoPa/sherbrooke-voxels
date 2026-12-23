import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { buildRoadGraph, locateOnLane, TrafficSimulation } from "../src/traffic/simulation";

const bytes = new Uint8Array(gunzipSync(readFileSync("public/data/roads.bin"))), graph = buildRoadGraph(new Uint16Array(bytes.buffer), 9216, 8192);
function createSeededRandom(): () => number { let seed = 7; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

test("cars keep to the right of a two-way street", () => {
  const data = Uint16Array.from([50, 1 << 1, 80, 2, 400, 400, 0, 800, 400, 0]), { lanes } = buildRoadGraph(data, 1000, 1000);
  assert.equal(lanes.length, 2); assert.equal(locateOnLane(lanes[0]!, 50).y, 102); assert.equal(locateOnLane(lanes[1]!, 50).y, 98);   // map y grows southward
});

test("traffic keeps moving for five minutes, on the road and without pile-ups", () => {
  const traffic = new TrafficSimulation(graph, 3200, createSeededRandom()); assert.equal(traffic.cars.length, 3200);
  let farthest = 0;
  for (let i = 0; i < 6000; i++) { const before = i % 50 ? null : traffic.cars.map((c) => [c.x, c.y, c.lane] as const); traffic.step(0.05); if (before) traffic.cars.forEach((c, k) => { if (before[k]![2] === c.lane) farthest = Math.max(farthest, Math.hypot(c.x - before[k]![0], c.y - before[k]![1])); }); }
  const moving = traffic.cars.filter((c) => c.speed > 1).length, off = traffic.cars.filter((c) => { const p = locateOnLane(graph.lanes[c.lane]!, c.s); return Math.hypot(p.x - c.x, p.y - c.y) > 12; }).length;
  let overlaps = 0; const byLane = new Map<number, typeof traffic.cars>(); for (const c of traffic.cars) byLane.set(c.lane, [...(byLane.get(c.lane) ?? []), c]); for (const cars of byLane.values()) { const s = cars.map((c) => c.s).sort((a, b) => a - b); for (let i = 1; i < s.length; i++) if (s[i]! - s[i - 1]! < 4) overlaps++; }
  console.log({ moving, off, overlaps, farthest });
  assert.ok(moving > 3200 * 0.6, `${moving} cars moving`); assert.ok(off < 32, `${off} cars off their lane`); assert.ok(overlaps < 64, `${overlaps} cars overlap`); assert.ok(farthest < 3);
});
