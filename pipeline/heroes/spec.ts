import type { Side } from "./geometry";

export interface Windows { style: "punched" | "ribbon" | "curtain" | "none"; widthM: number; gapM: number; heightM: number; sillM: number }
export interface Feature3d { type: "tower" | "spire" | "chimney" | "porch" | "sign" | "canopy" | "balconies" | "columns" | "gable" | "dormers"; side: Side | "centre"; alongPct: number; widthM: number; bottomM: number; topM: number; hex: string; glows: boolean }
/** What an estimator agent reads off the photos of one building. Lidar and the OSM footprint stay in charge of the shape. */
export interface HeroSpec {
  osmId: number;
  confidence: "high" | "medium" | "low";
  floors: number;
  /** Only when the photos prove the lidar wrong (building newer than the survey); otherwise null. */
  heightOverrideM: number | null;
  groundFloorM: number;
  wallHex: string;
  wallBySide: Partial<Record<Side, string>>;
  base: { heightM: number; hex: string } | null;
  upper: { fromFloor: number; hex: string } | null;
  trim: { hex: string; cornice: boolean; floorBands: boolean };
  windows: Windows;
  windowsBySide: Partial<Record<Side, Windows>>;
  frameHex: string;
  storefront: { sides: Side[]; heightM: number; bandHex: string | null } | null;
  /** Low wall or fascia band above the roof line, on the seen sides. */
  parapet: { heightM: number; hex: string } | null;
  roof: { form: "flat" | "gable" | "hip" | "mansard" | "mixed"; hex: string };
  features: Feature3d[];
  seenSides: Side[];
  notes: string;
}

const SIDES = ["N", "E", "S", "W"], HEX = /^#[0-9a-f]{6}$/i;

export function listSpecProblems(s: HeroSpec, facts: { osmId: number; lidar: { p90: number; max: number } }): string[] {
  const bad: string[] = [], check = (ok: unknown, text: string) => { if (!ok) bad.push(text); };
  const inRange = (v: unknown, low: number, high: number) => typeof v === "number" && v >= low && v <= high;
  const checkWindows = (w: Windows | undefined, where: string) => check(w && ["punched", "ribbon", "curtain", "none"].includes(w.style) && inRange(w.widthM, 0, 60) && inRange(w.gapM, 0, 30) && inRange(w.heightM, 0, 14) && inRange(w.sillM, 0, 4), `${where}: bad windows`);
  check(s.osmId === facts.osmId, "osmId does not match the fact sheet");
  check(["high", "medium", "low"].includes(s.confidence), "confidence");
  check(Number.isInteger(s.floors) && inRange(s.floors, 1, 14), "floors must be 1-14");
  check(s.heightOverrideM === null || inRange(s.heightOverrideM, 3, 60), "heightOverrideM");
  check(inRange(s.groundFloorM, 2, 9), "groundFloorM 2-9");
  for (const [name, hex] of [["wallHex", s.wallHex], ["frameHex", s.frameHex], ["trim.hex", s.trim?.hex], ["roof.hex", s.roof?.hex], ...Object.values(s.wallBySide ?? {}).map((h) => ["wallBySide", h])] as const) check(HEX.test(hex ?? ""), `${name} must be #rrggbb`);
  check(Object.keys({ ...s.wallBySide, ...s.windowsBySide }).every((k) => SIDES.includes(k)), "sides are N, E, S, W");
  check(!s.base || (HEX.test(s.base.hex) && inRange(s.base.heightM, 0.3, 12)), "base");
  check(!s.upper || (HEX.test(s.upper.hex) && inRange(s.upper.fromFloor, 2, 14)), "upper.fromFloor 2-14");
  checkWindows(s.windows, "windows"); for (const [side, w] of Object.entries(s.windowsBySide ?? {})) checkWindows(w, `windowsBySide.${side}`);
  check(!s.storefront || (s.storefront.sides.every((x) => SIDES.includes(x)) && inRange(s.storefront.heightM, 1.5, 7) && (s.storefront.bandHex === null || HEX.test(s.storefront.bandHex))), "storefront");
  check(s.parapet === null || (s.parapet && HEX.test(s.parapet.hex) && inRange(s.parapet.heightM, 0.3, 4)), "parapet must be null or { heightM 0.3-4, hex }");
  check(["flat", "gable", "hip", "mansard", "mixed"].includes(s.roof?.form), "roof.form");
  check(Array.isArray(s.features) && s.features.length <= 10, "at most 10 features");
  for (const f of s.features ?? []) check(["tower", "spire", "chimney", "porch", "sign", "canopy", "balconies", "columns", "gable", "dormers"].includes(f.type) && [...SIDES, "centre"].includes(f.side) && inRange(f.alongPct, 0, 100) && inRange(f.widthM, 0.5, 60) && inRange(f.bottomM, 0, 60) && f.topM > f.bottomM && f.topM < 75 && HEX.test(f.hex) && typeof f.glows === "boolean", `feature ${f.type}: bad values`);
  check(Array.isArray(s.seenSides) && s.seenSides.every((x) => SIDES.includes(x)), "seenSides");
  check(typeof s.notes === "string" && s.notes.length > 20 && s.notes.length < 600, "notes: 20-600 characters");
  const height = s.heightOverrideM ?? facts.lidar.p90;
  check(height / s.floors > 2 && height / s.floors < 16, `${s.floors} floors in ${height} m is implausible: recount, or use heightOverrideM`);
  return bad;
}
