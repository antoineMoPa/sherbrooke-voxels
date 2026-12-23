/** Downloads only the needed windows of the lidar and Sentinel-2 cloud-optimised GeoTIFFs. */
import { mkdirSync, writeFileSync } from "node:fs";
import { fromUrl, type GeoTIFFImage } from "geotiff";
import proj4 from "proj4";
import { COLUMNS_X, COLUMNS_Y, LAMBERT, ORIGIN_X, ORIGIN_Y, UTM, VOXEL } from "./config";

const HRDEM = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/9_2-mosaic-1m";
const S2 = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/18/T/YR";
const WINTER = `${S2}/2024/2/S2A_18TYR_20240206_0_L2A`;

interface Source { name: string; url: string; crs: string }
const SOURCES: Source[] = [
  { name: "dsm", url: `${HRDEM}-dsm.tif`, crs: LAMBERT },
  { name: "dtm", url: `${HRDEM}-dtm.tif`, crs: LAMBERT },
  ...["blue", "green", "red", "nir", "swir16"].map((band) => ({ name: `winter-${band}`, url: `${WINTER}/${{ blue: "B02", green: "B03", red: "B04", nir: "B08", swir16: "B11" }[band]}.tif`, crs: UTM })),
];

const BLOCK = 1024, PARALLEL_BLOCKS = 4;

/** Reads a window block by block: the lidar server resets connections when a large window arrives as one burst. */
async function readBlocks(image: GeoTIFFImage, [x0, y0, x1, y1]: number[], scale: number): Promise<Uint16Array> {
  const width = x1! - x0!, data = new Uint16Array(width * (y1! - y0!)), blocks: number[][] = [];
  for (let y = Math.floor(y0! / BLOCK) * BLOCK; y < y1!; y += BLOCK) for (let x = Math.floor(x0! / BLOCK) * BLOCK; x < x1!; x += BLOCK) blocks.push([Math.max(x, x0!), Math.max(y, y0!), Math.min(x + BLOCK, x1!), Math.min(y + BLOCK, y1!)]);
  const copyBlock = async (block: number[]): Promise<void> => {
    for (let attempt = 1; ; attempt++) {
      try {
        const source = (await image.readRasters({ window: block, interleave: true })) as unknown as ArrayLike<number>, w = block[2]! - block[0]!;
        for (let i = 0; i < source.length; i++) data[(block[1]! - y0! + Math.floor(i / w)) * width + block[0]! - x0! + (i % w)] = Math.max(0, Math.round(source[i]! * scale));
        return;
      } catch (error) { if (attempt === 6) throw error; await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt)); }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_BLOCKS }, async () => { for (let block = blocks.pop(); block; block = blocks.pop()) await copyBlock(block); }));
  return data;
}

async function downloadWindow({ name, url, crs }: Source): Promise<void> {
  const image = await (await fromUrl(url)).getImage();
  const [left, top] = image.getOrigin() as [number, number];
  const [rx, ry] = image.getResolution() as [number, number];
  const project = proj4(UTM, crs);
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
    const [x, y] = project.forward([ORIGIN_X + (i / 20) * COLUMNS_X * VOXEL, ORIGIN_Y - (j / 20) * COLUMNS_Y * VOXEL]);
    xs.push((x - left) / rx); ys.push((y - top) / ry);
  }
  const window = [Math.floor(Math.min(...xs)) - 3, Math.floor(Math.min(...ys)) - 3, Math.ceil(Math.max(...xs)) + 3, Math.ceil(Math.max(...ys)) + 3];
  // Centimetres for heights, raw digital numbers for the satellite bands: both fit 16 bits.
  const scale = crs === LAMBERT ? 100 : 1, data = await readBlocks(image, window, scale);
  const width = window[2]! - window[0]!, height = window[3]! - window[1]!;
  writeFileSync(`data/raw/${name}.u16`, data);
  writeFileSync(`data/raw/${name}.json`, JSON.stringify({ url, crs, width, height, left: left + window[0]! * rx, top: top + window[1]! * ry, rx, ry, scale }));
  let missing = 0; let min = Infinity, max = -Infinity;
  for (const v of data) if (!v) missing++; else { min = Math.min(min, v); max = Math.max(max, v); }
  console.log(name, width, height, "min", min, "max", max, "missing", missing);
}

mkdirSync("data/raw", { recursive: true });
// Name some sources to fetch only those.
const wanted = process.argv.slice(2);
for (const source of SOURCES) if (!wanted.length || wanted.includes(source.name)) await downloadWindow(source);
