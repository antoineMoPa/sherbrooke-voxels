/** Turns the raw lidar, OSM and Sentinel-2 windows into the compact voxel files served to the viewer. */
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { FINE_BIAS, FINE_STEP, HERO_CELL, HERO_STRIDE, TREE_CELL, type MapMeta, type Place } from "../src/shared/format";
import { Mat } from "../src/shared/materials";
import { alignFootprints } from "./alignFootprints";
import { buildBridges } from "./bridges";
import { COLUMNS_X, COLUMNS_Y, ORIGIN_X, ORIGIN_Y, projectLonLatToGrid, VOXEL } from "./config";
import { buildBellevueCross, buildMenasenCross } from "./crosses";
import { buildDams } from "./dams";
import { decorateChristmasMarket } from "./christmasMarket";
import { buildCenotaph } from "./cenotaph";
import { measurePavementEdges } from "./edges";
import { encodeFrame, encodeShapes } from "./buildingShapes";
import { loadHeroSpecs, voxeliseTurnedHero } from "./heroes/voxeliseHeroes";
import { FINE_CELL, LandmarkWriter, listPaints } from "./landmarkWriter";
import { AMBER, COOL_WHITE, LightMap } from "./lights";
import { findFeature, loadFeatures } from "./osm";
import { createGridSampler, loadRaster } from "./raster";
import { fillPolygon } from "./rasterize";
import { encodeRoadNetwork } from "./roadNetwork";
import { castSunShadows, computeSunPosition, estimateSkyOpenness } from "./shade";
import { buildStreetLamps, buildMasts, hangFestiveLights } from "./streetlife";
import { buildSurface } from "./surface";
import { encodeTrees } from "./trees";
import { sampleElevation, sampleWinterScene } from "./terrain";

const BASE = 130, OUT = "public/data";
const features = loadFeatures(), elevation = sampleElevation(), dsm = createGridSampler(loadRaster("dsm")), dtm = createGridSampler(loadRaster("dtm"));
const alignment = alignFootprints(features, dsm);
const specs = loadHeroSpecs();
const quantise = (metres: number) => Math.min(255, Math.max(1, Math.round((metres - BASE) / VOXEL)));
const { columns, water, shapes, trees, stats } = buildSurface(features, elevation, sampleWinterScene(), new Set(specs.keys()), dsm, (metres) => BASE + Math.floor((metres - BASE) / FINE_STEP) * FINE_STEP);
const ground = Uint8Array.from(columns.ground, quantise);
// The close-up ground moves in 0.5 m steps. A light blur keeps lidar noise from speckling it.
const fineGround = Uint8Array.from(columns.ground, (metres, i) => {
  if (water[i]) return FINE_BIAS;   // still water stays level: lidar noise would ripple it
  const smooth = i > COLUMNS_X && i < columns.ground.length - COLUMNS_X - 1 ? metres * 0.4 + (columns.ground[i - 1]! + columns.ground[i + 1]! + columns.ground[i - COLUMNS_X]! + columns.ground[i + COLUMNS_X]!) * 0.15 : metres;
  return Math.min(2 * FINE_BIAS, Math.max(0, Math.round((smooth - BASE) / FINE_STEP) - ground[i]! * (VOXEL / FINE_STEP) + FINE_BIAS));
});
const top = Uint8Array.from(columns.top, (metres, i) => (columns.objectMat[i] ? Math.max(ground[i]! + 1, quantise(metres)) : ground[i]!));

const anchor = Uint8Array.from(columns.base, (metres) => (metres ? quantise(metres) : 0));

const writer = new LandmarkWriter(BASE), lights = new LightMap();
stats.bridges = buildBridges(features, elevation, writer, lights);
const dams = buildDams(features, elevation, water, writer, lights);
const streetLamps = buildStreetLamps(features, elevation, BASE, lights), edges = measurePavementEdges(features);
Object.assign(stats, streetLamps.stats);
stats.masts = buildMasts(features, elevation, writer);
const tree = hangFestiveLights(features, elevation, writer, lights);
const [crossX, crossY] = buildBellevueCross(elevation, writer), [menasenX, menasenY] = buildMenasenCross(features, elevation, writer);

const detail = new LandmarkWriter(BASE, FINE_CELL), [bravesX, bravesY] = buildCenotaph(elevation, detail);
Object.assign(stats, decorateChristmasMarket(features, elevation, trees, detail, lights));
const heroes = features.filter((f) => f.tags.building && f.kind !== "node" && specs.has(f.id));
stats.footprintsAligned = alignment.aligned;
stats.heroBuildings = heroes.length;
const turned = heroes.map((f, i) => voxeliseTurnedHero(f, specs.get(f.id)!, dsm, dtm, BASE, i + 1)), heroRuns = Uint16Array.from(turned.flatMap((t) => t.runs));
stats.heroRuns = heroRuns.length / HERO_STRIDE;
const mapFrame = [0, 0, 1, 0, TREE_CELL / VOXEL, 0, 0, 0], packed = encodeShapes(shapes, [mapFrame, ...turned.map((t, i) => encodeFrame(t.frame, HERO_CELL, 0, 0, i))], BASE);

const locate = (lon: number, lat: number) => projectLonLatToGrid(lon, lat);
for (const [lon, lat, colour] of [[-71.89345, 45.4042, AMBER], [-71.8929, 45.4042, AMBER], [-71.8929, 45.4039, AMBER], [-71.8942, 45.4032, COOL_WHITE], [-71.8937, 45.4032, COOL_WHITE]] as const) { const [x, y] = locate(lon, lat); lights.addLamp(x, y, 14, colour, 0.6); }

function describePlace(id: string, name: string, note: string, [x, y]: [number, number], zoom: number): Place {
  return { id, name, note, x, y, z: ground[Math.floor(y) * COLUMNS_X + Math.floor(x)]!, zoom };
}
function findCentre(id: number): [number, number] {
  const points = findFeature(features, id).lines.flat();
  const middle = (axis: 0 | 1) => (Math.min(...points.map((p) => p[axis])) + Math.max(...points.map((p) => p[axis]))) / 2;
  return [middle(0), middle(1)];
}
const places: Place[] = [
  describePlace("croix", "Croix du mont Bellevue", "Acier, 33,5 m, 1950. Néons rouges, visibles de toute la ville.", [crossX, crossY], 9),
  describePlace("fourches", "Pont des Grandes-Fourches", "Ouvert en décembre 2023. Lampadaires ambrés et arches éclairées en blanc.", locate(-71.8919, 45.4052), 9),
  describePlace("abenaquis", "Barrage Abénaquis", "Les chutes passent du vert au rouge, puis du bleu au violet.", locate(-71.8952, 45.4041), 11),
  describePlace("frontenac", "Barrage Frontenac", "Centrale au toit rouge, sous le pont Hubert-C.-Cabana.", locate(-71.8985, 45.402), 10),
  describePlace("menasen", "Rocher Mena'sen", "Croix blanche de 15 m sur son îlot, 1934.", [menasenX, menasenY], 11),
  describePlace("hotel-de-ville", "Hôtel de ville", "Façade de pierre éclairée en ambre.", findCentre(178827260), 9),
  describePlace("cathedrale", "Cathédrale Saint-Michel", "Éclairée en blanc froid.", findCentre(358618265), 7),
  describePlace("braves", "Monument aux Braves", "« L'ange à trois pattes », bronze et granit de Stanstead, 1926.", [bravesX, bravesY], 26),
  describePlace("marche", "Marché de Noël de la Gare", "Du 14 novembre au 20 décembre 2026 : préaux chauffés, sapins coupés et globes lumineux au bord du lac.", locate(-71.89795, 45.39687), 15),
  describePlace("lac", "Lac des Nations", "Glace et eau libre tirées de l'image satellite du 6 février 2024.", locate(-71.9035, 45.3955), 4),
];

const sun = computeSunPosition(9.5), landmarks = writer.encode(), details = detail.encode();
const meta: MapMeta = { columnsX: COLUMNS_X, columnsY: COLUMNS_Y, voxel: VOXEL, baseElevation: BASE, landmarkCount: landmarks.count, sun, places, stats, firstShapeFrame: turned.length + 1, start: [(742444 - ORIGIN_X) / VOXEL, (ORIGIN_Y - 5031308) / VOXEL], paints: listPaints() };

mkdirSync(OUT, { recursive: true });
const save = (name: string, ...planes: Uint8Array[]) => { const file = gzipSync(Buffer.concat(planes), { level: 9 }); writeFileSync(`${OUT}/${name}.bin`, file); console.log(name, (file.length / 1e6).toFixed(2), "MB"); };
save("shade", castSunShadows(top, sun), estimateSkyOpenness(top).map((v) => Math.min(255, v + 4) & 0xf8));
// Hero buildings cast shade like the others, then leave the height field: landmarks.bin draws them at 1 m.
for (const f of heroes) fillPolygon(f.lines, (i) => { top[i] = ground[i]!; columns.objectMat[i] = 0; columns.groundMat[i] = Mat.Snow; });
save("columns", ground, top, columns.groundMat, columns.objectMat, columns.storey, anchor, fineGround);
save("edges", edges.road, edges.parking, edges.path);
const roads = encodeRoadNetwork(features, elevation, BASE);
console.log("roads", roads.stretches, "stretches", roads.kilometres, "km");
save("roads", new Uint8Array(roads.data.buffer));
save("lamps", new Uint8Array(streetLamps.lamps.buffer));
save("light", lights.encode());
save("landmarks", new Uint8Array(landmarks.data.buffer));
save("heroes", new Uint8Array(heroRuns.buffer));
save("frames", new Uint8Array(packed.frames.buffer));
save("colours", packed.colours);
save("shapes", new Uint8Array(packed.sizes.buffer), packed.cells);
save("trees", new Uint8Array(encodeTrees(trees, BASE).buffer));
save("details", new Uint8Array(details.data.buffer));
writeFileSync(`${OUT}/meta.json`, JSON.stringify(meta, null, 1));
console.log(alignment, stats, dams, "sun", sun, "tree", tree, "landmark runs", landmarks.count);
