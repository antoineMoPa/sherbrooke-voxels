import { Mat } from "../../src/shared/materials";
import type { Side } from "./geometry";
import type { HeroSpec, Windows } from "./spec";

export interface Brush { hex: string; kind: number }
export interface WallCell { side: Side; along: number; length: number }

export function hashNumbers(...values: number[]): number {
  let h = 2166136261;
  for (const v of values) h = Math.imul(h ^ (v | 0), 16777619) ^ (h >>> 13);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Returns the window column under a point, or -1 on solid wall. Windows are centred along the wall. */
export function findWindowColumn(w: Windows, along: number, length: number): number {
  const pitch = Math.max(2, Math.round(w.widthM + w.gapM)), glass = Math.min(pitch - 1, Math.max(1, Math.round(w.widthM))), count = Math.max(1, Math.floor((length + pitch - glass - 1) / pitch));
  const at = Math.floor(along - (length - (count * pitch - (pitch - glass))) / 2);
  return at < 0 || at >= count * pitch || ((at % pitch) + pitch) % pitch >= glass ? -1 : Math.floor(at / pitch);
}

/** Decides the colour of one wall voxel. `z` and `eave` are metres above the building's base. */
export function paintFacade(spec: HeroSpec, wallKind: number, { side, along, length }: WallCell, z: number, eave: number, wallTop: number): Brush {
  const solid = (hex: string): Brush => ({ hex, kind: wallKind }), wallHex = spec.wallBySide[side] ?? spec.wallHex;
  if (z < 0) return solid(spec.base?.hex ?? wallHex);
  if (z === wallTop - 1 && spec.trim.cornice) return solid(spec.trim.hex);
  const ground = spec.floors === 1 ? eave : Math.min(spec.groundFloorM, eave / 1.5), storey = spec.floors === 1 ? eave : (eave - ground) / (spec.floors - 1);
  const floor = z < ground ? 0 : 1 + Math.floor((z - ground) / storey), floorBase = Math.round(floor === 0 ? 0 : ground + (floor - 1) * storey), rise = z - floorBase;
  const material = spec.upper && floor + 1 >= spec.upper.fromFloor ? spec.upper.hex : spec.base && z < Math.round(spec.base.heightM) ? spec.base.hex : wallHex;
  if (floor >= spec.floors) return solid(spec.upper ? spec.upper.hex : wallHex);
  const shop = spec.storefront, glaze = (seed: number, share: number): Brush => ({ hex: "#0d1218", kind: hashNumbers(spec.osmId, side.charCodeAt(0), floor, seed) < share ? Mat.GlassLit : Mat.GlassDark });
  if (floor === 0 && shop?.sides.includes(side)) {
    const glass = Math.max(2, Math.round(shop.heightM)), bay = Math.floor(along / 4);
    if (z < glass) return along < 0.8 || along > length - 0.8 || Math.floor(along) % 4 === 0 ? solid(spec.frameHex) : glaze(bay, 0.75);
    if (z === glass && shop.bandHex) return solid(shop.bandHex);
    return solid(material);
  }
  if (spec.trim.floorBands && floor > 0 && rise === 0) return solid(spec.trim.hex);
  const windows = spec.windowsBySide[side] ?? spec.windows;
  if (windows.style === "none" || length < 2.5) return solid(material);
  if (windows.style === "curtain") return rise === 0 || Math.floor(along) % Math.max(3, Math.round(windows.widthM)) === 0 ? solid(spec.frameHex) : glaze(Math.floor(along / 3), 0.35);
  const available = floor === 0 ? ground : storey, sill = Math.min(Math.round(windows.sillM), Math.max(0, Math.floor(available) - 2)), high = Math.min(Math.max(1, Math.round(windows.heightM)), Math.max(1, Math.round(available) - sill - 1));
  if (rise < sill || rise >= sill + high) return solid(material);
  const column = findWindowColumn(windows, along, length);
  return column < 0 ? solid(material) : glaze(windows.style === "ribbon" ? Math.floor(along / 3) : column, 0.33);
}
