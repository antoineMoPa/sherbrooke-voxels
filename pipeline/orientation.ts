import { VOXEL } from "./config";
import type { Feature, Point } from "./osm";

/** A grid turned to match one building. Local (0, 0) sits at `origin` (grid columns); angles are in radians. */
export interface Frame { origin: Point; cos: number; sin: number }

const QUARTER = Math.PI / 2, CELL = 24;
/** Houses drawn a few degrees off their street are tracing noise; larger angles are real. */
const SNAP = (7 * Math.PI) / 180, STREET_REACH = 45 / VOXEL;

/** Brings an angle into (-45°, 45°], since a voxel grid looks the same after a quarter turn. */
export function wrapQuarter(angle: number): number { return angle - QUARTER * Math.round(angle / QUARTER); }

export function toWorld({ origin, cos, sin }: Frame, [x, y]: Point): Point { return [origin[0] + x * cos - y * sin, origin[1] + x * sin + y * cos]; }
export function toLocal({ origin, cos, sin }: Frame, [x, y]: Point): Point { const dx = x - origin[0], dy = y - origin[1]; return [dx * cos + dy * sin, dy * cos - dx * sin]; }

/** Finds the direction most of the outline's length agrees with. */
export function findWallAngle(lines: Point[][]): number {
  const edges = lines.flatMap((line) => line.slice(1).map((b, i) => ({ angle: Math.atan2(b[1] - line[i]![1], b[0] - line[i]![0]), length: Math.hypot(b[0] - line[i]![0], b[1] - line[i]![1]) })));
  let best = 0, score = -1;
  for (const candidate of edges) {
    let agreement = 0; for (const e of edges) agreement += e.length * Math.max(0, Math.cos(4 * (e.angle - candidate.angle))) ** 8;
    if (agreement > score) { score = agreement; best = candidate.angle; }
  }
  // Average the edges that agree, so one short edge does not decide alone.
  let x = 0, y = 0; for (const e of edges) if (Math.abs(wrapQuarter(e.angle - best)) < 0.15) { x += e.length * Math.cos(4 * e.angle); y += e.length * Math.sin(4 * e.angle); }
  return wrapQuarter(Math.atan2(y, x) / 4);
}

interface Segment { a: Point; b: Point; angle: number }
/** Finds the bearing of the nearest street around a point. */
export class StreetIndex {
  private readonly cells = new Map<string, Segment[]>();
  constructor(features: Feature[]) {
    for (const f of features) if (f.kind === "way" && /^(primary|secondary|tertiary|residential|unclassified|living_street|trunk)$/.test(f.tags.highway ?? "")) for (const line of f.lines) for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!, segment = { a, b, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) }, steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL) + 1, seen = new Set<string>();
      for (let k = 0; k <= steps; k++) { const key = `${Math.floor((a[0] + ((b[0] - a[0]) * k) / steps) / CELL)},${Math.floor((a[1] + ((b[1] - a[1]) * k) / steps) / CELL)}`; if (seen.has(key)) continue; seen.add(key); const list = this.cells.get(key); if (list) list.push(segment); else this.cells.set(key, [segment]); }
    }
  }
  findAngle([x, y]: Point): number | null {
    let best: number | null = null, near = STREET_REACH;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const { a, b, angle } of this.cells.get(`${Math.floor(x / CELL) + i},${Math.floor(y / CELL) + j}`) ?? []) {
      const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))), d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
      if (d < near) { near = d; best = angle; }
    }
    return best;
  }
}

/** Builds the frame of one building: its own walls decide, and its street straightens small errors. `margin` is in grid columns. */
export function orientBuilding(lines: Point[][], streets: StreetIndex | null, margin = 0): Frame {
  const points = lines.flat(), centre: Point = [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length];
  let angle = findWallAngle(lines); const street = streets?.findAngle(centre) ?? null;
  if (street !== null && Math.abs(wrapQuarter(street - angle)) < SNAP) angle = wrapQuarter(street);
  const frame: Frame = { origin: centre, cos: Math.cos(angle), sin: Math.sin(angle) }, local = points.map((p) => toLocal(frame, p));
  return { ...frame, origin: toWorld(frame, [Math.min(...local.map((p) => p[0])) - margin, Math.min(...local.map((p) => p[1])) - margin]) };
}
