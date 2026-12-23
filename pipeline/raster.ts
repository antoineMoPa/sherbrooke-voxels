import { readFileSync } from "node:fs";
import proj4 from "proj4";
import { COLUMNS_X, COLUMNS_Y, ORIGIN_X, ORIGIN_Y, UTM, VOXEL } from "./config";

interface RasterMeta { crs: string; width: number; height: number; left: number; top: number; rx: number; ry: number; scale: number }
export interface Raster extends RasterMeta { data: Uint16Array }

export function loadRaster(name: string): Raster {
  const meta = JSON.parse(readFileSync(`data/raw/${name}.json`, "utf8")) as RasterMeta;
  const bytes = readFileSync(`data/raw/${name}.u16`);
  return { ...meta, data: new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2) };
}

const STEP = 64;

/**
 * Returns a sampler mapping fractional grid coordinates to raster pixels.
 * Projects a coarse lattice exactly and interpolates inside it (error is far below 1 cm).
 * `smooth` interpolates between pixels, for sources coarser than the grid.
 */
export function createGridSampler(raster: Raster, smooth = false): (column: number, row: number) => number {
  const project = proj4(UTM, raster.crs);
  const nx = Math.ceil(COLUMNS_X / STEP) + 1, ny = Math.ceil(COLUMNS_Y / STEP) + 1;
  const px = new Float64Array(nx * ny), py = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const [x, y] = project.forward([ORIGIN_X + i * STEP * VOXEL, ORIGIN_Y - j * STEP * VOXEL]);
    px[j * nx + i] = (x - raster.left) / raster.rx;
    py[j * nx + i] = (y - raster.top) / raster.ry;
  }
  return (column, row) => {
    const u = Math.min(nx - 1.001, Math.max(0, column / STEP)), v = Math.min(ny - 1.001, Math.max(0, row / STEP));
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * nx + i;
    const mix = (p: Float64Array) => (p[k]! * (1 - a) + p[k + 1]! * a) * (1 - b) + (p[k + nx]! * (1 - a) + p[k + nx + 1]! * a) * b;
    if (smooth) {
      const fx = Math.min(raster.width - 1.001, Math.max(0, mix(px) - 0.5)), fy = Math.min(raster.height - 1.001, Math.max(0, mix(py) - 0.5));
      const cx = Math.floor(fx), cy = Math.floor(fy), s = fx - cx, t = fy - cy, o = cy * raster.width + cx, d = raster.data;
      return ((d[o]! * (1 - s) + d[o + 1]! * s) * (1 - t) + (d[o + raster.width]! * (1 - s) + d[o + raster.width + 1]! * s) * t) / raster.scale;
    }
    const c = Math.min(raster.width - 1, Math.max(0, Math.floor(mix(px))));
    const r = Math.min(raster.height - 1, Math.max(0, Math.floor(mix(py))));
    return raster.data[r * raster.width + c]! / raster.scale;
  };
}
