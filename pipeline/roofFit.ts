/** Fits simple roofs to noisy 1 m lidar, ignoring branches that hang over the house. */
export interface RoofFit { heights: Float32Array; form: "flat" | "gable" | "hip" | "raw"; error: number; eave: number }

const MIN_RISE = 0.8, FLAT_BONUS = 0.08;

/** Distance in cells from each inside cell to the outline (two-pass chamfer). */
export function measureInset(mask: Uint8Array, width: number): Float32Array {
  const depth = mask.length / width, out = new Float32Array(mask.length), read = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= depth ? 0 : out[y * width + x]!);
  for (let i = 0; i < mask.length; i++) out[i] = mask[i] ? 1e6 : 0;
  for (let y = 0; y < depth; y++) for (let x = 0; x < width; x++) { const i = y * width + x; if (mask[i]) out[i] = Math.min(out[i]!, read(x - 1, y) + 1, read(x, y - 1) + 1, read(x - 1, y - 1) + 1.41, read(x + 1, y - 1) + 1.41); }
  for (let y = depth - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) { const i = y * width + x; if (mask[i]) out[i] = Math.min(out[i]!, read(x + 1, y) + 1, read(x, y + 1) + 1, read(x + 1, y + 1) + 1.41, read(x - 1, y + 1) + 1.41); }
  return out;
}

/** Robust line fit of height against a 0..1 roof profile. Points far above it (branches) lose their say. */
function fitProfile(samples: number[], raw: Float32Array, profile: Float32Array | null): { eave: number; rise: number; error: number } {
  const start = samples.map((i) => raw[i]!).sort((a, b) => a - b); let eave = start[Math.floor(start.length * 0.4)]!, rise = 0;
  for (let round = 0; round < 8; round++) {
    let w = 0, wt = 0, wz = 0, wtt = 0, wtz = 0;
    for (const i of samples) { const t = profile ? profile[i]! : 0, z = raw[i]!, r = z - eave - rise * t, weight = 1 / Math.max(0.15, Math.abs(r)) / (r > 1.5 ? 6 : 1); w += weight; wt += weight * t; wz += weight * z; wtt += weight * t * t; wtz += weight * t * z; }
    const spread = w * wtt - wt * wt;
    rise = profile && spread > 1e-6 ? Math.max(0, (w * wtz - wt * wz) / spread) : 0; eave = (wz - rise * wt) / w;
  }
  const errors = samples.map((i) => Math.abs(raw[i]! - eave - rise * (profile ? profile[i]! : 0))).sort((a, b) => a - b), kept = Math.max(1, Math.floor(errors.length * 0.75));
  return { eave, rise, error: errors.slice(0, kept).reduce((a, b) => a + b, 0) / kept };
}

/** Picks the best of flat, gable (either way) and hip. `raw` holds metres above the base inside `mask`. */
export function fitRoof(raw: Float32Array, mask: Uint8Array, width: number, cell: number): RoofFit {
  const depth = raw.length / width, inset = measureInset(mask, width), inside: number[] = [];
  for (let i = 0; i < raw.length; i++) if (mask[i]) inside.push(i);
  // Lidar cells on the outline mix roof and yard.
  const core = inside.filter((i) => inset[i]! * cell > 1), samples = core.length >= 12 ? core : inside, deepest = Math.max(1, ...inside.map((i) => inset[i]!));
  const profiles: [RoofFit["form"], Float32Array | null][] = [["flat", null],
    ["gable", raw.map((_, i) => 1 - Math.abs((Math.floor(i / width) + 0.5) / depth - 0.5) * 2)], ["gable", raw.map((_, i) => 1 - Math.abs(((i % width) + 0.5) / width - 0.5) * 2)],
    ["hip", raw.map((_, i) => Math.max(0, inset[i]! - 0.5) / deepest)]];
  let best = { form: "flat" as RoofFit["form"], profile: null as Float32Array | null, eave: 0, rise: 0, error: Infinity }, score = Infinity;
  for (const [form, profile] of profiles) { const fit = fitProfile(samples, raw, profile), s = fit.error - (profile ? 0 : FLAT_BONUS); if ((!profile || fit.rise >= MIN_RISE) && s < score) { score = s; best = { ...fit, form, profile }; } }
  const { profile, eave, rise, form, error } = best;
  return { form, error, eave, heights: raw.map((_, i) => (mask[i] ? eave + rise * (profile ? profile[i]! : 0) : NaN)) };
}

/** Smooths measured heights with a median over `radius` cells, for big or irregular roofs. */
export function smoothRoof(raw: Float32Array, mask: Uint8Array, width: number, radius = 1): Float32Array {
  const inset = measureInset(mask, width), depth = raw.length / width;
  return raw.map((_, i) => {
    if (!mask[i]) return NaN;
    const x = i % width, y = Math.floor(i / width), near: number[] = [];
    // The outline cells copy their inner neighbours.
    for (let reach = radius; reach <= radius + 1 && near.length < 3; reach++) { near.length = 0; for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) { const u = x + a, v = y + b, j = v * width + u; if (u >= 0 && v >= 0 && u < width && v < depth && mask[j] && (inset[j]! > 1.5 || inset[i]! > 2)) near.push(raw[j]!); } }
    if (!near.length) return raw[i]!;
    near.sort((a, b) => a - b); return near[near.length >> 1]!;
  });
}

/** Snaps heights onto the roof's big flat levels and drops ragged lumps standing well above them (leaning crowns). */
export function levelPlateaus(heights: Float32Array): Float32Array {
  const counts = new Map<number, number>(); let cells = 0;
  for (const h of heights) if (!Number.isNaN(h)) { const level = Math.round(h); counts.set(level, (counts.get(level) ?? 0) + 1); cells++; }
  const plateaus = [...counts].filter(([, n]) => n > cells * 0.07).sort((a, b) => b[1] - a[1]).map(([h]) => h);
  if (!plateaus.length) return heights;
  const ceiling = Math.max(...plateaus) + 3.5;
  return heights.map((h) => (Number.isNaN(h) ? NaN : h > ceiling ? plateaus[0]! : plateaus.find((p) => Math.abs(p - h) <= 1.3) ?? h));
}
