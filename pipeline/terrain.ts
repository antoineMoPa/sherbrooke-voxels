import { COLUMNS_X, COLUMNS_Y } from "./config";
import { createGridSampler, loadRaster } from "./raster";

const SIZE = COLUMNS_X * COLUMNS_Y;
export interface Elevation { ground: Float32Array; surface: Float32Array; roughness: Float32Array }

/** Resamples the 1 m lidar models to 2 m columns. Roughness (std-dev of heights) separates roofs from tree canopy. */
export function sampleElevation(): Elevation {
  const dtm = createGridSampler(loadRaster("dtm")), dsm = createGridSampler(loadRaster("dsm"));
  const ground = new Float32Array(SIZE), surface = new Float32Array(SIZE), roughness = new Float32Array(SIZE);
  for (let y = 0, i = 0; y < COLUMNS_Y; y++) for (let x = 0; x < COLUMNS_X; x++, i++) {
    const s = [dsm(x + 0.25, y + 0.25), dsm(x + 0.75, y + 0.25), dsm(x + 0.25, y + 0.75), dsm(x + 0.75, y + 0.75)];
    ground[i] = (dtm(x + 0.25, y + 0.25) + dtm(x + 0.75, y + 0.75)) / 2;
    s.sort((a, b) => a - b);
    surface[i] = (s[1]! + s[2]!) / 2;
  }
  for (let y = 1; y < COLUMNS_Y - 1; y++) for (let x = 1; x < COLUMNS_X - 1; x++) {
    const i = y * COLUMNS_X + x; let sum = 0, squares = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const h = surface[i + b * COLUMNS_X + a]! - surface[i]!; sum += h; squares += h * h; }
    roughness[i] = Math.sqrt(Math.max(0, squares / 9 - (sum / 9) ** 2));
  }
  return { ground, surface, roughness };
}

/** What the clear winter satellite pass of 6 Feb 2024 says about each column. */
export interface WinterScene { ndvi: Float32Array; snowIndex: Float32Array; brightness: Float32Array }

export function sampleWinterScene(): WinterScene {
  const bands = Object.fromEntries(["blue", "green", "red", "nir", "swir16"].map((b) => [b, createGridSampler(loadRaster(`winter-${b}`), true)]));
  const ndvi = new Float32Array(SIZE), snowIndex = new Float32Array(SIZE), brightness = new Float32Array(SIZE);
  for (let y = 0, i = 0; y < COLUMNS_Y; y++) for (let x = 0; x < COLUMNS_X; x++, i++) {
    const read = (band: string) => bands[band]!(x + 0.5, y + 0.5) / 10000;
    const red = read("red"), green = read("green"), nir = read("nir"), swir = read("swir16");
    ndvi[i] = (nir - red) / (nir + red + 1e-6);
    snowIndex[i] = (green - swir) / (green + swir + 1e-6);
    brightness[i] = (read("blue") + green + red) / 3;
  }
  return { ndvi, snowIndex, brightness };
}
