import assert from "node:assert/strict";
import { test } from "node:test";
import { findWallAngle, orientBuilding, toLocal, toWorld } from "../pipeline/orientation";
import type { Point } from "../pipeline/osm";
import { fitRoof } from "../pipeline/roofFit";
import { BoxWriter, meshShape } from "../src/boxMesher";
import { Mat } from "../src/shared/materials";

const turnedBox = (degrees: number, w: number, d: number): Point[] => { const a = (degrees * Math.PI) / 180; return ([[0, 0], [w, 0], [w, d], [0, d], [0, 0]] as Point[]).map(([x, y]) => [50 + x * Math.cos(a) - y * Math.sin(a), 80 + x * Math.sin(a) + y * Math.cos(a)]); };

test("a building's grid follows its walls", () => {
  for (const degrees of [-40, -12, 0, 27, 44]) assert.ok(Math.abs((findWallAngle([turnedBox(degrees, 9, 5)]) * 180) / Math.PI - degrees) < 0.01);
  const frame = orientBuilding([turnedBox(27, 9, 5)], null), local = turnedBox(27, 9, 5).map((p) => toLocal(frame, p));
  assert.ok(Math.abs(Math.max(...local.map((p) => p[0])) - 9) < 1e-6 && Math.abs(Math.max(...local.map((p) => p[1])) - 5) < 1e-6);
  const back = toWorld(frame, toLocal(frame, [3, 4])); assert.ok(Math.hypot(back[0] - 3, back[1] - 4) < 1e-9);
});

test("a gable is recovered under a branch that hides a fifth of the roof", () => {
  const width = 24, depth = 16, truth = (y: number) => 3 + 2.5 * (1 - Math.abs((y + 0.5) / depth - 0.5) * 2), raw = new Float32Array(width * depth);
  for (let y = 0; y < depth; y++) for (let x = 0; x < width; x++) raw[y * width + x] = truth(y) + (x < 5 ? 5 : 0);
  const fit = fitRoof(raw, new Uint8Array(width * depth).fill(1), width, 0.5);
  assert.equal(fit.form, "gable");
  for (let y = 0; y < depth; y++) assert.ok(Math.abs(fit.heights[y * width + 12]! - truth(y)) < 0.35, `row ${y}: ${fit.heights[y * width + 12]} vs ${truth(y)}`);
});

test("a flat house is one roof and four walls", () => {
  const writer = new BoxWriter(); meshShape(writer, new Uint8Array(20 * 16).fill(8), 20, 16, 0.5, Mat.Brick, 1);
  const faces = writer.finish(); assert.equal(faces.count, 5); assert.deepEqual([faces.look[2], faces.look[3]], [20, 16]);
});
