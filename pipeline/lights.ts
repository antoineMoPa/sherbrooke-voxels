import { LIGHT_DIVISOR } from "../src/shared/format";
import { COLUMNS_X, COLUMNS_Y, VOXEL } from "./config";

export type Colour = [number, number, number];
export const AMBER: Colour = [1, 0.55, 0.16];
export const WARM_WHITE: Colour = [1, 0.8, 0.52];
export const COOL_WHITE: Colour = [0.78, 0.92, 1];
export const NEON_RED: Colour = [1, 0.06, 0.05];

const WIDTH = COLUMNS_X / LIGHT_DIVISOR, HEIGHT = COLUMNS_Y / LIGHT_DIVISOR;

/** Baked night glow: one RGB cell per 4 m, square-root encoded. */
export class LightMap {
  private readonly light = new Float32Array(WIDTH * HEIGHT * 3);

  /** Adds one lamp. Position in grid columns, radius in metres. */
  addLamp(x: number, y: number, radius: number, colour: Colour, strength: number): void {
    const cx = x / LIGHT_DIVISOR, cy = y / LIGHT_DIVISOR, r = radius / VOXEL / LIGHT_DIVISOR, reach = Math.ceil(r * 2.5);
    for (let b = Math.max(0, Math.floor(cy - reach)); b <= Math.min(HEIGHT - 1, cy + reach); b++)
      for (let a = Math.max(0, Math.floor(cx - reach)); a <= Math.min(WIDTH - 1, cx + reach); a++) {
        const d = Math.hypot(a + 0.5 - cx, b + 0.5 - cy) / r, glow = strength * Math.exp(-d * d * 1.2), i = (b * WIDTH + a) * 3;
        for (let c = 0; c < 3; c++) this.light[i + c]! += glow * colour[c]!;
      }
  }

  encode(): Uint8Array { return Uint8Array.from(this.light, (v) => Math.round(255 * Math.min(1, Math.sqrt(v / 2)))); }
}
