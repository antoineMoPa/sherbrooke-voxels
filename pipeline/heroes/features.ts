import { Mat } from "../../src/shared/materials";
import type { Point } from "../osm";
import { findRightward, type Side } from "./geometry";
import type { Feature3d } from "./spec";

export interface RimCell { x: number; y: number; side: Side; normal: Point }
/** Writes one voxel; coordinates are local cells and metres above the building's base. */
export type PutVoxel = (x: number, y: number, z: number, hex: string, kind: number) => void;
const FACING: Record<Side, Point> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

/** Finds the wall cell at a percentage along a side, read left to right from outside. */
export function findAnchor(rim: RimCell[], side: Side, alongPct: number): RimCell | null {
  const cells = rim.filter((c) => c.side === side); if (!cells.length) return null;
  const facing = FACING[side], right = findRightward(facing), along = (c: RimCell) => c.x * right[0] + c.y * right[1], out = (c: RimCell) => c.x * facing[0] + c.y * facing[1];
  const all = cells.map(along), low = Math.min(...all), target = low + ((Math.max(...all) - low) * alongPct) / 100;
  return cells.reduce((best, c) => (Math.abs(along(c) - target) - out(c) * 0.15 < Math.abs(along(best) - target) - out(best) * 0.15 ? c : best));
}

export function buildFeature(f: Feature3d, rim: RimCell[], centre: Point, floors: { ground: number; storey: number }, isFlat: boolean, readRoof: (x: number, y: number) => number, put: PutVoxel): void {
  const anchor = f.side === "centre" ? { x: centre[0], y: centre[1], normal: [0, 1] as Point } : findAnchor(rim, f.side, f.alongPct); if (!anchor) return;
  const { normal } = anchor, right = findRightward(normal), half = Math.max(0.5, f.widthM / 2), bottom = Math.round(f.bottomM), top = Math.max(bottom + 1, Math.round(f.topM));
  /** Visits cells of a box: `u` runs along the wall, `v` outward from it. */
  const visit = (u0: number, u1: number, v0: number, v1: number, act: (x: number, y: number, u: number, v: number) => void) => {
    const seen = new Set<string>();
    for (let u = u0; u <= u1 + 0.01; u += 0.5) for (let v = v0; v <= v1 + 0.01; v += 0.5) {
      const x = Math.floor(anchor.x + 0.5 + right[0] * u + normal[0] * v), y = Math.floor(anchor.y + 0.5 + right[1] * u + normal[1] * v), key = `${x},${y}`;
      if (!seen.has(key)) { seen.add(key); act(x, y, u, v); }
    }
  };
  const raise = (x: number, y: number, from: number, to: number, hex = f.hex, kind: number = Mat.Paint) => { for (let z = from; z < to; z++) put(x, y, z, hex, kind); };
  const inset = f.side === "centre" ? half : 0, limit = half - 0.5;
  switch (f.type) {
    case "tower": visit(-limit, limit, inset - 2 * half + 0.5, inset - 0.5, (x, y) => raise(x, y, isFlat ? bottom : Math.max(bottom, readRoof(x, y) - 1), top)); break;   // below a sloped roof the façade already shows its windows
    case "spire": for (let z = bottom; z < top; z++) { const r = Math.max(0, limit * (1 - (z - bottom) / (top - bottom))), middle = inset - half; visit(-r, r, middle - r, middle + r, (x, y) => put(x, y, z, f.hex, Mat.PaintSteep)); } break;
    case "chimney": visit(-Math.min(1, limit), Math.min(1, limit), -2, -1, (x, y) => raise(x, y, Math.max(bottom, Math.min(top - 1, readRoof(x, y))), top)); break;
    case "porch": visit(-limit, limit, 1, 2.5, (x, y, u, v) => { put(x, y, top - 1, f.hex, Mat.Paint); if (v > 2 && (Math.abs(u) > limit - 0.6 || Math.abs(u) % 4 < 0.4)) raise(x, y, bottom, top); }); break;
    case "canopy": visit(-limit, limit, 1, 2.5, (x, y) => put(x, y, top - 1, f.hex, Mat.Paint)); break;
    case "columns": visit(-limit, limit, 1, 1, (x, y, u) => { if (Math.round(u + limit) % 3 === 0) raise(x, y, bottom, top); }); break;
    case "sign": visit(-limit, limit, 1, 1, (x, y) => raise(x, y, bottom, top, f.hex, f.glows ? Mat.SignLit : Mat.Paint)); break;
    case "balconies": for (let z = Math.max(bottom, Math.round(floors.ground)); z < top; z += Math.max(2, Math.round(floors.storey))) visit(-limit, limit, 1, 1.5, (x, y) => put(x, y, z, f.hex, Mat.Paint)); break;
    case "gable": visit(-limit, limit, -0.5, 0, (x, y, u) => raise(x, y, Math.max(bottom, readRoof(x, y) - 1), Math.round(top - ((top - bottom) * Math.abs(u)) / half))); break;
    case "dormers": for (let c = -limit + 1; c <= limit - 0.5; c += 5) visit(c - 0.5, c + 1, -3, -1, (x, y, _, v) => { const roof = readRoof(x, y); raise(x, y, roof - 1, Math.max(roof + 1, Math.min(top, roof + 2))); if (v > -1.4) put(x, y, roof, "#0d1218", Mat.GlassDark); }); break;
  }
}
