/** Cleans 1 m lidar heights inside a footprint. `NaN` marks cells outside. All in metres above the building's base. */
export function cleanRoofHeights(raw: Float32Array, width: number, isFlat: boolean): Int16Array {
  const depth = raw.length / width, out = new Int16Array(raw.length).fill(-1);
  const readAround = (from: ArrayLike<number>, i: number, keep: (j: number) => boolean) => {
    const x = i % width, y = Math.floor(i / width), values: number[] = [];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const u = x + a, v = y + b, j = v * width + u; if (u >= 0 && v >= 0 && u < width && v < depth && !Number.isNaN(from[j]!) && keep(j)) values.push(from[j]!); }
    return values.sort((p, q) => p - q);
  };
  const isRim = (i: number) => { const x = i % width; return x === 0 || x === width - 1 || i < width || i >= raw.length - width || [i - 1, i + 1, i - width, i + width].some((j) => Number.isNaN(raw[j]!)); };
  // Lidar pixels on the outline mix roof and street: trust their inner neighbours instead.
  const patched = raw.slice();
  for (let i = 0; i < raw.length; i++) if (!Number.isNaN(raw[i]!) && isRim(i)) { const inner = readAround(raw, i, (j) => !isRim(j)); patched[i] = inner.length ? Math.max(raw[i]!, inner[Math.floor(inner.length * 0.6)]!) : Math.max(...readAround(raw, i, () => true)); }
  const levels = new Map<number, number>(); let cells = 0;
  for (let i = 0; i < raw.length; i++) if (!Number.isNaN(raw[i]!)) { const near = readAround(patched, i, () => true); out[i] = Math.max(2, Math.round(near[near.length >> 1]!)); levels.set(out[i]!, (levels.get(out[i]!) ?? 0) + 1); cells++; }
  if (!isFlat) return out;
  // Flat roofs: drainage slopes and noise collapse onto the nearest big plateau; penthouses stay.
  const plateaus = [...levels].filter(([, n]) => n > cells * 0.1).sort((a, b) => b[1] - a[1]).map(([h]) => h);
  for (let i = 0; i < out.length; i++) if (out[i]! >= 0) out[i] = plateaus.find((h) => Math.abs(h - out[i]!) <= 1) ?? out[i]!;
  // Ragged lumps well above every plateau are tree crowns leaning over the roof.
  const main = plateaus[0], ceiling = Math.max(...plateaus) + 3;
  if (main !== undefined) for (let i = 0; i < out.length; i++) if (out[i]! > ceiling) out[i] = main;
  return out;
}
