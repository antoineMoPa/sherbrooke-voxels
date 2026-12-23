/**
 * Lidar also hits overhead wires, which a height field would draw as long hedges.
 * Keeps canopy that fills a 3×3 block (5×5 beside streets, where several wires run abreast) and small lone crowns.
 * Returns how many columns it cleared.
 */
export function clearThinStrands(tall: Uint8Array, width: number, streetside: Uint8Array): number {
  const height = tall.length / width, solid = new Uint8Array(tall.length), visited = new Uint8Array(tall.length); let cleared = 0;
  for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) {
    const i = y * width + x; if (!tall[i]) continue;
    const reach = streetside[i] ? 2 : 1; let n = 0;
    for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) n += tall[i + b * width + a]!;
    if (n >= (reach === 2 ? 21 : 8)) for (let b = -reach; b <= reach; b++) for (let a = -reach; a <= reach; a++) solid[i + b * width + a] = 1;
  }
  const strand: number[] = [];
  for (let start = 0; start < tall.length; start++) {
    if (!tall[start] || solid[start] || visited[start]) continue;
    strand.length = 0; strand.push(start); visited[start] = 1;
    let left = width, right = 0, top = height, bottom = 0;
    for (let k = 0; k < strand.length; k++) {
      const i = strand[k]!, x = i % width, y = Math.floor(i / width);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const u = x + a, v = y + b, j = v * width + u; if (u >= 0 && v >= 0 && u < width && v < height && tall[j] && !solid[j] && !visited[j]) { visited[j] = 1; strand.push(j); } }
    }
    const crown = streetside[start] ? 5 : 3;
    if (right - left < crown && bottom - top < crown) continue;
    for (const i of strand) tall[i] = 0; cleared += strand.length;
  }
  return cleared;
}
