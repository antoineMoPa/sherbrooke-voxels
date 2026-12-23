import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { Mat } from "../src/shared/materials";
import type { Feature } from "./osm";

export type Rgb = [number, number, number];
/** Colours of one building. `wall` is null where the material's own colour is right (landmarks). */
export interface BuildingLook { material: number; roof: Rgb; wall: Rgb | null; isWallMeasured: boolean }

const REACH = 100, PLAIN_ROOF: Rgb = [104, 106, 110];
const parseHex = (hex: string): Rgb => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** The mosaic leans green: known grey walls and roofs read about 5 too green and 3 too little blue. */
function removeGreenCast([r, g, b]: Rgb): Rgb { return [r, Math.max(0, g - 5), Math.min(255, b + 3)]; }

export function classifyWall([r, g, b]: Rgb): number { return r - b > 35 && r - g > 18 ? Mat.Brick : r - b > 16 ? Mat.SidingWarm : Mat.SidingLight; }

function findCentre(f: Feature): [number, number] { const line = f.lines[0]!; return [line.reduce((n, p) => n + p[0], 0) / line.length, line.reduce((n, p) => n + p[1], 0) / line.length]; }

/** Wall colours read on photos for the detailed buildings, sorted by kind. */
function loadPhotoWalls(): Map<number, Rgb[]> {
  const shades = new Map<number, Rgb[]>();
  for (const file of readdirSync("data/heroes").filter((n) => n.endsWith(".json"))) {
    const colour = parseHex((JSON.parse(readFileSync(`data/heroes/${file}`, "utf8")) as { wallHex: string }).wallHex.slice(1)), kind = classifyWall(colour);
    shades.set(kind, [...(shades.get(kind) ?? []), colour]);
  }
  return shades;
}

/** Gives each building its measured colours. Where a wall could not be read, it borrows a real shade of the likely material. */
export class BuildingLooks {
  private readonly measured: Record<string, [string, string]> = existsSync("data/colours.json.gz") ? JSON.parse(gunzipSync(readFileSync("data/colours.json.gz")).toString()) : {};
  private readonly photoWalls = loadPhotoWalls();
  private readonly lightWalls = new Map<string, { x: number; y: number; colour: Rgb }[]>();

  constructor(features: Feature[]) {
    for (const f of features) {
      const wall = this.readWall(f.id); if (!wall || classifyWall(wall) !== Mat.SidingLight) continue;
      const [x, y] = findCentre(f), key = `${Math.floor(x / REACH)}:${Math.floor(y / REACH)}`; this.lightWalls.set(key, [...(this.lightWalls.get(key) ?? []), { x, y, colour: wall }]);
    }
  }

  private readWall(id: number): Rgb | null { const hex = this.measured[id]?.[1]; return hex ? removeGreenCast(parseHex(hex)) : null; }

  private borrowNearbySiding(f: Feature): Rgb | null {
    const [x, y] = findCentre(f), cx = Math.floor(x / REACH), cy = Math.floor(y / REACH); let best: Rgb | null = null, distance = Infinity;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const wall of this.lightWalls.get(`${cx + a}:${cy + b}`) ?? []) { const d = Math.hypot(wall.x - x, wall.y - y); if (d < distance) { distance = d; best = wall.colour; } }
    return best;
  }

  /** `guess` is the material suggested by the tags. Large buildings keep it: their bright strips are often canopies or trim, not walls. */
  chooseLook(f: Feature, guess: number, isHouseSized: boolean): BuildingLook {
    const roofHex = this.measured[f.id]?.[0], roof = roofHex ? removeGreenCast(parseHex(roofHex)) : PLAIN_ROOF, isTagged = !!f.tags["building:material"], seen = isHouseSized && !isTagged ? this.readWall(f.id) : null;
    if (seen) return { material: classifyWall(seen), roof, wall: seen, isWallMeasured: true };
    const shades = this.photoWalls.get(guess) ?? [], wall = guess === Mat.SidingLight ? this.borrowNearbySiding(f) : guess === Mat.Brick || guess === Mat.SidingWarm ? shades[(f.id * 7) % shades.length] ?? null : null;
    return { material: guess, roof, wall, isWallMeasured: false };
  }
}
