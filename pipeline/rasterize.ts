import { COLUMNS_X, COLUMNS_Y } from "./config";
import type { Point } from "./osm";

type Visit = (index: number) => void;

/** Even-odd scanline fill. Unordered multipolygon members work because only edge crossings matter. */
export function fillPolygon(lines: Point[][], visit: Visit): void {
  let top = Infinity, bottom = -Infinity;
  for (const line of lines) for (const [, y] of line) { top = Math.min(top, y); bottom = Math.max(bottom, y); }
  for (let row = Math.max(0, Math.floor(top)); row <= Math.min(COLUMNS_Y - 1, Math.ceil(bottom)); row++) {
    const y = row + 0.5, crossings: number[] = [];
    for (const line of lines) for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!;
      if (ay <= y !== by <= y) crossings.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = Math.max(0, Math.ceil(crossings[i]! - 0.5)), to = Math.min(COLUMNS_X - 1, Math.floor(crossings[i + 1]! - 0.5));
      for (let column = from; column <= to; column++) visit(row * COLUMNS_X + column);
    }
  }
}

/** Visits every column whose centre is within `radius` grid units of the line. */
export function strokeLine(line: Point[], radius: number, visit: Visit): void { visitNearLine(line, radius, visit); }

/** Same, and tells how far each centre is from the current segment, in grid units. */
export function visitNearLine(line: Point[], radius: number, visit: (index: number, distance: number) => void): void {
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1]!, [bx, by] = line[i]!, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - radius)), x1 = Math.min(COLUMNS_X - 1, Math.ceil(Math.max(ax, bx) + radius));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - radius)), y1 = Math.min(COLUMNS_Y - 1, Math.ceil(Math.max(ay, by) + radius));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const f = Math.min(1, Math.max(0, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / l2));
      const distance = Math.hypot(x + 0.5 - ax - f * dx, y + 0.5 - ay - f * dy);
      if (distance <= radius) visit(y * COLUMNS_X + x, distance);
    }
  }
}
