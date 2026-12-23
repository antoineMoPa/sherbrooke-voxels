import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";
import { AMBER, COOL_WHITE, NEON_RED, type LightMap } from "./lights";
import { isTrussDiagonal, listRibbonCells, Mat, type LandmarkWriter } from "./landmarkWriter";
import { interpolateLine, measureLine, type Feature, type Point } from "./osm";
import { isBridge, measureRoadWidth } from "./surface";
import type { Elevation } from "./terrain";

const GRANDES_FOURCHES = 1060671543, CYCLE_TRUSS = 164106619, HUBERT_CABANA = 23138536, PASSERELLE_RAPIDES = 129898691;
/** Four lanes, two cycle lanes and two sidewalks counted on EXP's 2025 photos; OSM has no width. */
const GRANDES_FOURCHES_WIDTH = 20;

const findMedian = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;

function sampleSurface(elevation: Elevation, [x, y]: Point): number {
  const c = Math.min(COLUMNS_X - 1, Math.max(0, Math.floor(x))), r = Math.min(COLUMNS_Y - 1, Math.max(0, Math.floor(y)));
  return elevation.surface[r * COLUMNS_X + c]!;
}

/** Deck height along a bridge: lidar where it hit the deck, straight line between the banks where it did not. */
export function measureDeckProfile(line: Point[], elevation: Elevation): { readDeck: (t: number) => number; trussRise: number } {
  const length = measureLine(line), n = Math.max(4, Math.ceil(length));
  const readBank = (end: 0 | 1) => {
    const { point, tangent } = interpolateLine(line, end ? length : 0), sign = end ? 1 : -1;
    return findMedian([1, 2, 3, 4, 5].map((d) => sampleSurface(elevation, [point[0] + sign * d * tangent[0], point[1] + sign * d * tangent[1]])));
  };
  const from = readBank(0), to = readBank(1), rises: number[] = [];
  const profile = Array.from({ length: n + 1 }, (_, i) => {
    const straight = from + ((to - from) * i) / n, { point, tangent } = interpolateLine(line, (i / n) * length);
    const seen = findMedian([-1, 0, 1].map((w) => sampleSurface(elevation, [point[0] - tangent[1] * w, point[1] + tangent[0] * w])));
    rises.push(seen - straight);
    return Math.abs(seen - straight) < 3 ? seen : straight;
  });
  const smooth = profile.map((_, i) => findMedian(profile.slice(Math.max(0, i - 3), i + 4)));
  return { readDeck: (t) => smooth[Math.round(Math.min(1, Math.max(0, t)) * n)]!, trussRise: findMedian(rises) };
}

function buildDeck(f: Feature, elevation: Elevation, writer: LandmarkWriter): void {
  const line = f.lines[0]!, isRail = !!f.tags.railway, isPath = !isRail && measureRoadWidth(f.tags) < 4;
  const width = f.id === GRANDES_FOURCHES ? GRANDES_FOURCHES_WIDTH : measureRoadWidth(f.tags);
  const { readDeck, trussRise } = measureDeckProfile(line, elevation), thickness = isPath ? 1 : 2;
  const surface = isRail ? Mat.RustedSteel : isPath ? Mat.DeckWood : Mat.DeckRoad;
  for (const cell of listRibbonCells(line, width)) {
    const deck = readDeck(cell.t), isEdge = Math.abs(cell.across) > width / 2 - 0.7;
    writer.addRun(cell.x, cell.y, deck - thickness, thickness + (isEdge && !isPath && !isRail ? 1 : 0), isEdge && !isRail ? (isPath ? Mat.Steel : Mat.DeckConcrete) : surface);
    // Lidar returns well above a rail deck mean a through truss (Pont Noir and the CN crossing).
    if (isRail && trussRise > 4 && isEdge) {
      const height = Math.round(trussRise);
      for (let rise = 1; rise <= height; rise++) if (rise === height || isTrussDiagonal(cell.along, rise, height, 10)) writer.addRun(cell.x, cell.y, deck + rise, 1, Mat.RustedSteel);
    }
  }
}

function lightGrandesFourches(f: Feature, elevation: Elevation, writer: LandmarkWriter, lights: LightMap): void {
  const line = f.lines[0]!, length = measureLine(line) * VOXEL, { readDeck } = measureDeckProfile(line, elevation);
  for (const cell of listRibbonCells(line, GRANDES_FOURCHES_WIDTH + 2)) if (Math.abs(cell.across) > GRANDES_FOURCHES_WIDTH / 2) {
    const depth = 1 + 5 * (2 * cell.t - 1) ** 2;
    writer.addRun(cell.x, cell.y, readDeck(cell.t) - 1 - depth, depth, Mat.ArchWhite);
  }
  for (let i = 0; i < 8; i++) for (const side of [-1, 1]) {
    const t = (i + 0.5) / 8, { point, tangent } = interpolateLine(line, (t * length) / VOXEL), deck = readDeck(t);
    // Each curved post leans over the road, like the "canoe ribs" of the design.
    for (let rise = 0; rise < 9; rise++) {
      const across = side * (GRANDES_FOURCHES_WIDTH / 2 - (rise / 9) ** 2 * 3);
      writer.addRun(point[0] * VOXEL - tangent[1] * across, point[1] * VOXEL + tangent[0] * across, deck + rise, 1, rise > 6 ? Mat.LampAmber : Mat.Steel);
    }
    lights.addLamp(point[0], point[1], 13, AMBER, 0.16);
  }
}

function lightCycleTruss(f: Feature, elevation: Elevation, writer: LandmarkWriter, lights: LightMap): void {
  const line = f.lines[0]!, width = 4, height = 4, { readDeck } = measureDeckProfile(line, elevation);
  for (const cell of listRibbonCells(line, width)) if (Math.abs(cell.across) > width / 2 - 0.7) {
    const bottom = readDeck(cell.t) - 1 - height;
    writer.addRun(cell.x, cell.y, bottom, 1, Mat.Steel);
    for (let rise = 1; rise < height; rise++) if (isTrussDiagonal(cell.along, rise, height, 8)) writer.addRun(cell.x, cell.y, bottom + rise, 1, Mat.TrussRed);
  }
  for (let t = 0.1; t < 1; t += 0.2) { const { point } = interpolateLine(line, t * measureLine(line)); lights.addLamp(point[0], point[1], 9, NEON_RED, 0.25); }
}

/** The footbridge on the Abénaquis dam: truss parapets washed red from the south-east bank, blue at the far end. */
function lightRapidesFootbridge(f: Feature, elevation: Elevation, writer: LandmarkWriter): void {
  const { readDeck } = measureDeckProfile(f.lines[0]!, elevation);
  for (const cell of listRibbonCells(f.lines[0]!, 3)) if (Math.abs(cell.across) > 0.9)
    for (let rise = 0; rise < 3; rise++) if (rise === 2 || isTrussDiagonal(cell.along, rise, 3, 5)) writer.addRun(cell.x, cell.y, readDeck(cell.t) + rise, 1, rise === 2 ? Mat.Steel : cell.t < 0.65 ? Mat.TrussRed : Mat.TrussBlue);
}

/** Slanted leg pairs of the Hubert-C.-Cabana bridge, as photographed from the gorge. */
function buildCabanaLegs(f: Feature, elevation: Elevation, writer: LandmarkWriter): void {
  const { readDeck } = measureDeckProfile(f.lines[0]!, elevation);
  for (const cell of listRibbonCells(f.lines[0]!, 10)) {
    const fromBank = Math.min(cell.t, 1 - cell.t);
    if (Math.abs(cell.across) < 3 || fromBank < 0.12 || fromBank > 0.27) continue;
    const deck = readDeck(cell.t) - 2, i = Math.floor(cell.y / VOXEL) * COLUMNS_X + Math.floor(cell.x / VOXEL), ground = elevation.ground[i]!;
    const foot = ground + ((fromBank - 0.12) / 0.15) * (deck - ground);
    writer.addRun(cell.x, cell.y, Math.max(ground, foot - 3), Math.min(3, deck - foot + 3), Mat.DeckConcrete);
  }
}

export function buildBridges(features: Feature[], elevation: Elevation, writer: LandmarkWriter, lights: LightMap): number {
  const bridges = features.filter(isBridge);
  for (const f of bridges) {
    buildDeck(f, elevation, writer);
    if (f.id === GRANDES_FOURCHES) lightGrandesFourches(f, elevation, writer, lights);
    if (f.id === CYCLE_TRUSS) lightCycleTruss(f, elevation, writer, lights);
    if (f.id === PASSERELLE_RAPIDES) { lightRapidesFootbridge(f, elevation, writer); lights.addLamp(f.lines[0]![0]![0], f.lines[0]![0]![1], 14, COOL_WHITE, 0.3); }
    if (f.id === HUBERT_CABANA) buildCabanaLegs(f, elevation, writer);
  }
  return bridges.length;
}
