import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLampRuns, downsampleField, Face, meshChunk, meshLandmarks, refineField, type ColumnField } from "../src/mesher";
import { Mat } from "../src/shared/materials";

function createFlatField(size: number, level: number): ColumnField {
  const n = size * size;
  return { width: size, height: size, ground: new Uint8Array(n).fill(level), top: new Uint8Array(n).fill(level), groundMat: new Uint8Array(n).fill(Mat.Snow), objectMat: new Uint8Array(n), storey: new Uint8Array(n), anchor: new Uint8Array(n) };
}

test("flat ground has one top per column and walls only on the map edge", () => {
  assert.equal(meshChunk(createFlatField(8, 5), 0, 0, 1).count, 64 + 4 * 8);
});

test("a tower adds four merged walls, whatever its height", () => {
  const field = createFlatField(8, 5), i = 3 * 8 + 3;
  field.top[i] = 25; field.objectMat[i] = Mat.Brick;
  const faces = meshChunk(field, 0, 0, 1), walls = [];
  for (let k = 0; k < faces.count; k++) if (faces.look[k * 4] === Mat.Brick && faces.look[k * 4 + 1] !== Face.Top) walls.push(faces.position[k * 4 + 3]);
  assert.deepEqual(walls, [20, 20, 20, 20]);
});

test("downsampling keeps buildings that cover half the block and trees that cover a quarter", () => {
  const field = createFlatField(4, 5);
  for (const i of [0, 1]) { field.top[i] = 15; field.objectMat[i] = Mat.Brick; }
  field.top[2] = 15; field.objectMat[2] = Mat.Conifer; field.top[8] = 15; field.objectMat[8] = Mat.Brick;
  const half = downsampleField(field, 2);
  assert.equal(half.objectMat[0], Mat.Brick); assert.equal(half.top[0], 15);
  assert.equal(half.objectMat[1], Mat.Conifer); assert.equal(half.top[1], 8);   // 10 voxels of tree over a quarter of the block
  assert.equal(half.objectMat[2], 0); assert.equal(half.top[2], 5);
});

test("a landmark run becomes five faces", () => { assert.equal(meshLandmarks(Uint16Array.of(1, 2, 3, 4, Mat.Steel, 0)).count, 5); });

test("a painted run draws only the faces in its mask and keeps its paint", () => {
  const faces = meshLandmarks(Uint16Array.of(1, 2, 3, 4, Mat.Paint | (0b01001 << 8), 300));
  assert.deepEqual([...faces.look], [Mat.Paint, Face.Top, 44, 1, Mat.Paint, Face.South, 44, 1]);
});

test("walls carry their storey height and window anchor", () => {
  const field = createFlatField(8, 5), i = 3 * 8 + 3;
  field.top[i] = 9; field.objectMat[i] = Mat.Brick; field.storey[i] = 36; field.anchor[i] = 4;
  const faces = meshChunk(field, 0, 0, 1), k = [...Array(faces.count).keys()].find((n) => faces.look[n * 4] === Mat.Brick && faces.look[n * 4 + 1] !== Face.Top)!;
  assert.equal(faces.position[k * 4 + 2]! >> 8, 4); assert.equal(faces.position[k * 4 + 2]! & 255, 5); assert.equal(faces.look[k * 4 + 3], (36 << 1) | 1);
});

test("the close-up ground moves in half metres and keeps objects above it", () => {
  const field = createFlatField(4, 5), correction = new Uint8Array(16).fill(8); correction[0] = 9; correction[1] = 6; field.top[5] = 7; field.objectMat[5] = Mat.Structure;
  const fine = refineField(field, correction);
  assert.deepEqual([...fine.ground.slice(0, 3)], [21, 18, 20]); assert.equal(fine.top[5], 28); assert.equal(fine.top[0], 21);
});

test("slim and wide lamps share their place and height", () => {
  const lamp = Uint16Array.of(400, 800, 40, 8), slim = buildLampRuns(lamp, true), wide = buildLampRuns(lamp, false);
  assert.deepEqual([slim[0]! / 4, slim[1]! / 4, (slim[2]! + slim[3]!) / 4], [wide[0], wide[1], wide[2]! + wide[3]!]);
});
