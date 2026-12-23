import type { LandmarkWriter } from "../landmarkWriter";

/** A small dense block of 1 m voxels; only its exposed faces reach the map. */
export class VoxelGrid {
  private readonly paint: Uint16Array;
  private readonly kind: Uint8Array;
  constructor(readonly width: number, readonly depth: number, readonly height: number) { this.paint = new Uint16Array(width * depth * height); this.kind = new Uint8Array(width * depth * height); }

  private index(x: number, y: number, z: number): number { return x < 0 || y < 0 || z < 0 || x >= this.width || y >= this.depth || z >= this.height ? -1 : (y * this.width + x) * this.height + z; }
  put(x: number, y: number, z: number, paint: number, kind: number): void { const i = this.index(x, y, z); if (i >= 0) { this.paint[i] = paint; this.kind[i] = kind; } }
  has(x: number, y: number, z: number): boolean { const i = this.index(x, y, z); return i >= 0 && this.kind[i]! > 0; }
  /** Height of the highest filled voxel plus one, or 0. */
  readTop(x: number, y: number): number { for (let z = this.height - 1; z >= 0; z--) if (this.has(x, y, z)) return z + 1; return 0; }

  /** Merges equal voxels into vertical runs carrying a mask of visible faces (bit 0 top, 1 east, 2 west, 3 south, 4 north). */
  emit(writer: LandmarkWriter, originX: number, originY: number, originZ: number): number {
    let runs = 0;
    for (let y = 0; y < this.depth; y++) for (let x = 0; x < this.width; x++) for (let z = 0; z < this.height; ) {
      const i = this.index(x, y, z);
      if (!this.kind[i]) { z++; continue; }
      const readSides = (h: number) => (this.has(x + 1, y, h) ? 0 : 2) | (this.has(x - 1, y, h) ? 0 : 4) | (this.has(x, y + 1, h) ? 0 : 8) | (this.has(x, y - 1, h) ? 0 : 16);
      const sides = readSides(z); let end = z + 1;
      while (end < this.height && this.kind[i + end - z] === this.kind[i] && this.paint[i + end - z] === this.paint[i] && readSides(end) === sides) end++;
      const mask = sides | (this.has(x, y, end) ? 0 : 1);
      if (mask) { writer.addPaintedRun(originX + x, originY + y, originZ + z, end - z, this.kind[i]!, mask, this.paint[i]!); runs++; }
      z = end;
    }
    return runs;
  }
}
