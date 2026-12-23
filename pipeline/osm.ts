import { readFileSync } from "node:fs";
import { projectLonLatToGrid } from "./config";

export type Point = [number, number];
interface LonLat { lat: number; lon: number }
interface RawElement { type: string; id: number; lat?: number; lon?: number; tags?: Record<string, string>; geometry?: LonLat[]; members?: { type: string; role: string; geometry?: LonLat[] }[] }
export interface Feature { id: number; tags: Record<string, string>; kind: "node" | "way" | "relation"; lines: Point[][] }

function projectLine(line: LonLat[]): Point[] { return line.filter(Boolean).map((p) => projectLonLatToGrid(p.lon, p.lat)); }

export function loadFeatures(): Feature[] {
  const { elements } = JSON.parse(readFileSync("data/raw/osm.json", "utf8")) as { elements: RawElement[] };
  return elements.map((e): Feature => {
    const lines = e.type === "node" ? [projectLine([{ lat: e.lat!, lon: e.lon! }])]
      : e.type === "way" ? [projectLine(e.geometry ?? [])]
      : (e.members ?? []).filter((m) => m.type === "way" && m.geometry).map((m) => projectLine(m.geometry!));
    return { id: e.id, tags: e.tags ?? {}, kind: e.type as Feature["kind"], lines };
  });
}

export function findFeature(features: Feature[], id: number): Feature {
  const found = features.find((f) => f.id === id);
  if (!found) throw new Error(`OSM feature ${id} is missing from the extract`);
  return found;
}

export function measureLine(line: Point[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
  return total;
}

/** Point and unit tangent at a distance along a line (grid units). */
export function interpolateLine(line: Point[], distance: number): { point: Point; tangent: Point } {
  let left = Math.max(0, distance);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d > 0 && (left <= d || i === line.length - 1)) {
      const f = Math.min(1, left / d);
      return { point: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], tangent: [(b[0] - a[0]) / d, (b[1] - a[1]) / d] };
    }
    left -= d;
  }
  return { point: line[0]!, tangent: [1, 0] };
}
