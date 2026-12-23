/** Downloads the leaf-off 2023 aerial mosaic (GéoMont, 20 cm, CC BY 4.0) in tiles on the map's own grid. Git ignores them. */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { COLUMNS_X, COLUMNS_Y, ORIGIN_X, ORIGIN_Y, VOXEL } from "./config";

/** Pixels per tile side, and metres per pixel. */
export const AERIAL_TILE = 2048, AERIAL_PIXEL = 0.2;
const SPAN = AERIAL_TILE * AERIAL_PIXEL, FOLDER = "data/raw/aerial", PARALLEL = 4;
const SERVICE = "https://servicesmatriciels.mern.gouv.qc.ca/erdas-iws/ogc/wms/Imagerie";

export function nameAerialTile(x: number, y: number): string { return `${FOLDER}/${x}_${y}.jpg`; }

async function downloadTile(x: number, y: number): Promise<void> {
  const left = ORIGIN_X + x * SPAN, top = ORIGIN_Y - y * SPAN;
  const query = new URLSearchParams({ SERVICE: "WMS", VERSION: "1.3.0", REQUEST: "GetMap", LAYERS: "Orthomosaique_2023_2023_Partenariat_Estrie_20cm_RVB", STYLES: "", CRS: "EPSG:32618", FORMAT: "image/jpeg", WIDTH: String(AERIAL_TILE), HEIGHT: String(AERIAL_TILE), BBOX: [left, top - SPAN, left + SPAN, top].join(",") });
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${SERVICE}?${query}`, { signal: AbortSignal.timeout(60_000) });
      if (!response.ok || !response.headers.get("content-type")?.includes("jpeg")) throw new Error(`HTTP ${response.status} ${response.headers.get("content-type")}`);
      writeFileSync(nameAerialTile(x, y), new Uint8Array(await response.arrayBuffer())); return;
    } catch (error) { if (attempt === 5) throw error; await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt)); }
  }
}

export async function downloadAerial(): Promise<void> {
  mkdirSync(FOLDER, { recursive: true });
  const missing: [number, number][] = [];
  for (let y = 0; y * SPAN < COLUMNS_Y * VOXEL; y++) for (let x = 0; x * SPAN < COLUMNS_X * VOXEL; x++) if (!existsSync(nameAerialTile(x, y))) missing.push([x, y]);
  console.log(missing.length, "aerial tiles to fetch");
  await Promise.all(Array.from({ length: PARALLEL }, async () => { for (let tile = missing.pop(); tile; tile = missing.pop()) await downloadTile(...tile); }));
}

if (process.argv[1]?.endsWith("fetchAerial.ts")) await downloadAerial();
