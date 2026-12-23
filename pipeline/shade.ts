import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";

const LAT = 45.3945, WINTER_DECLINATION = -23.42;

/** Real sun position over Sherbrooke on 23 December, `hour` in solar time. Azimuth clockwise from north. */
export function computeSunPosition(hour: number): { azimuth: number; altitude: number } {
  const rad = Math.PI / 180, h = (hour - 12) * 15 * rad, lat = LAT * rad, dec = WINTER_DECLINATION * rad;
  const altitude = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(h));
  const azimuth = Math.atan2(-Math.sin(h) * Math.cos(dec), Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(h));
  return { azimuth: (azimuth / rad + 360) % 360, altitude: altitude / rad };
}

/** Height (voxels) under which each column sits in the sun's shadow, swept column by column away from the sun. */
export function castSunShadows(top: Uint8Array, sun: { azimuth: number; altitude: number }): Uint8Array {
  const az = (sun.azimuth * Math.PI) / 180, tan = Math.tan((sun.altitude * Math.PI) / 180);
  const dx = Math.sin(az), dy = -Math.cos(az), scale = 1 / Math.max(Math.abs(dx), Math.abs(dy)), sx = dx * scale, sy = dy * scale, drop = tan * scale;
  const shadow = new Float32Array(top.length);
  const alongY = Math.abs(dy) >= Math.abs(dx), outer = alongY ? COLUMNS_Y : COLUMNS_X, inner = alongY ? COLUMNS_X : COLUMNS_Y;
  const step = alongY ? sy : sx, side = alongY ? sx : sy;
  const at = (o: number, n: number) => (alongY ? o * COLUMNS_X + n : n * COLUMNS_X + o);
  for (let k = 1; k < outer; k++) {
    const o = step > 0 ? outer - 1 - k : k, previous = o + Math.sign(step);
    for (let n = 0; n < inner; n++) {
      const m = Math.min(inner - 1.001, Math.max(0, n + side)), f = Math.floor(m), t = m - f, a = at(previous, f), b = at(previous, f + 1);
      const height = Math.max(shadow[a]!, top[a]!) * (1 - t) + Math.max(shadow[b]!, top[b]!) * t;
      shadow[at(o, n)] = Math.max(0, height - drop);
    }
  }
  return Uint8Array.from(shadow, (v) => Math.round(v));
}

function blurHeights(source: Float32Array, radius: number): Float32Array {
  const pass = (input: Float32Array, step: number, stride: number, length: number, count: number) => {
    const out = new Float32Array(input.length);
    for (let line = 0; line < count; line++) {
      const base = line * stride; let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += input[base + Math.min(length - 1, Math.max(0, k)) * step]!;
      for (let k = 0; k < length; k++) {
        out[base + k * step] = sum / (2 * radius + 1);
        sum += input[base + Math.min(length - 1, k + radius + 1) * step]! - input[base + Math.max(0, k - radius) * step]!;
      }
    }
    return out;
  };
  return pass(pass(source, 1, COLUMNS_X, COLUMNS_X, COLUMNS_Y), COLUMNS_X, 1, COLUMNS_Y, COLUMNS_X);
}

/** Sky openness (255 = open) from how far each column sits under its surroundings at three scales. */
export function estimateSkyOpenness(top: Uint8Array): Uint8Array {
  const heights = Float32Array.from(top), near = blurHeights(heights, 2), mid = blurHeights(heights, 6), far = blurHeights(heights, 18);
  return Uint8Array.from(heights, (h, i) => {
    const sunk = Math.max(0, near[i]! - h) * 0.5 + Math.max(0, mid[i]! - h) * 0.35 + Math.max(0, far[i]! - h) * 0.2;
    return Math.round(255 / (1 + (sunk * VOXEL) / 5));
  });
}
