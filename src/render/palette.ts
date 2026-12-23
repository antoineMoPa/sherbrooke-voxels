import { Mat } from "../shared/materials";
import { EDGE_MATERIAL } from "../mesher";

type Entry = { top: string; side: string; glow?: [string, number] };
const SNOW = "#e9eff8";

/** Landmark colours were picked from the reference photos; plain houses use a small neutral set. */
const PALETTE: Record<number, Entry> = {
  [Mat.Snow]: { top: SNOW, side: "#cfd9e8" }, [Mat.Road]: { top: "#6d717b", side: "#8d929c" }, [Mat.Path]: { top: "#cdd3dd", side: "#c0c8d5" },
  [Mat.Ice]: { top: "#d3e2ef", side: "#a9c3da" }, [Mat.Water]: { top: "#14263a", side: "#7f98ab" }, [Mat.Rail]: { top: "#8b827c", side: "#8b827c" },
  [Mat.Rock]: { top: "#b9bdc6", side: "#565a63" }, [Mat.Parking]: { top: "#a3a8b2", side: "#a9aeb8" }, [Mat.SkiRun]: { top: "#f6f9fe", side: "#dbe5f2" }, [Mat.Dam]: { top: "#a8a8a4", side: "#87877f" },
  [Mat.Conifer]: { top: "#5d7a6c", side: "#23402f" }, [Mat.Deciduous]: { top: "#a59c9b", side: "#5a514f" }, [Mat.Structure]: { top: "#d5dbe5", side: "#8d9099" },
  [Mat.Bark]: { top: "#6a5c55", side: "#54473f" }, [Mat.Twig]: { top: "#b9b4b6", side: "#75675f" }, [Mat.RoofStep]: { top: SNOW, side: "#aab3c2" },
  [Mat.Brick]: { top: SNOW, side: "#8e4a37" }, [Mat.SidingLight]: { top: SNOW, side: "#c9c4b8" }, [Mat.SidingWarm]: { top: SNOW, side: "#a98f72" }, [Mat.Stone]: { top: "#d5dce6", side: "#7e7d7a" },
  [Mat.Concrete]: { top: "#dfe5ee", side: "#a09c94" }, [Mat.Metal]: { top: "#dde4ee", side: "#838b95" }, [Mat.PowerhouseRed]: { top: "#e0573f", side: "#a5382c" },
  [Mat.CityHall]: { top: "#7f9a8d", side: "#a39a86" }, [Mat.Cathedral]: { top: "#8b8784", side: "#9b9a93" },
  [Mat.NeonRed]: { top: "#ff2a22", side: "#ff2a22", glow: ["#ff0d08", 2.3] }, [Mat.NeonWhite]: { top: "#ffffff", side: "#ffffff", glow: ["#dceaff", 0.95] },
  [Mat.LampAmber]: { top: "#ffc46b", side: "#ffc46b", glow: ["#ff8a26", 2.1] }, [Mat.ArchWhite]: { top: "#dcdcd8", side: "#dcdcd8", glow: ["#f4f2ea", 0.62] },
  [Mat.FallsA]: { top: "#eef6fb", side: "#dcebf5" }, [Mat.FallsB]: { top: "#eef6fb", side: "#dcebf5" }, [Mat.FallsWhite]: { top: "#f1f7fb", side: "#dbe8f1", glow: ["#fff1dc", 0.45] },
  [Mat.TrussRed]: { top: "#b3343b", side: "#b3343b", glow: ["#ff1c38", 2.0] }, [Mat.TrussBlue]: { top: "#3f6fa8", side: "#3f6fa8", glow: ["#2487ff", 2.0] },
  [Mat.Steel]: { top: "#7a808a", side: "#4f545d" }, [Mat.DeckConcrete]: { top: "#c3c6cb", side: "#8f9195" }, [Mat.DeckRoad]: { top: "#666a74", side: "#7d7f85" }, [Mat.DeckWood]: { top: "#cfd4dc", side: "#7d6550" },
  [Mat.Festive]: { top: "#fff0c0", side: "#fff0c0", glow: ["#ffffff", 2.0] }, [Mat.RustedSteel]: { top: "#5a4338", side: "#4a342b" }, [Mat.FestiveTree]: { top: "#3f6a50", side: "#1f4530" }, [Mat.NeonOff]: { top: "#3a3d44", side: "#3a3d44" },
  [Mat.CarGlass]: { top: "#161c24", side: "#161c24" }, [Mat.Tyre]: { top: "#15161a", side: "#15161a" }, [Mat.Headlight]: { top: "#eef2f6", side: "#eef2f6", glow: ["#fff1d6", 2.4] }, [Mat.TailLight]: { top: "#8e1512", side: "#8e1512", glow: ["#ff1a10", 1.6] },
  [Mat.Granite]: { top: "#cfccc6", side: "#aaa69e" }, [Mat.GraniteDark]: { top: "#8b867d", side: "#7d786f" }, [Mat.Bronze]: { top: "#5d5145", side: "#43382e" },
  [Mat.Icicle]: { top: "#f3f6fb", side: "#f3f6fb", glow: ["#f0e9dc", 0.8] }, [Mat.PanelLit]: { top: "#c9c7c0", side: "#c9c7c0", glow: ["#ff9a3c", 0.5] }, [Mat.PanelDark]: { top: "#2a2d33", side: "#2a2d33" }, [Mat.BowRed]: { top: "#c4161f", side: "#c4161f", glow: ["#ff1420", 0.12] },
  [Mat.GlobeMagenta]: { top: "#e58bea", side: "#d873e0", glow: ["#e81cff", 1.7] }, [Mat.GlobeCyan]: { top: "#8fd0f2", side: "#78c0e8", glow: ["#24a8ff", 1.7] }, [Mat.GlobeTeal]: { top: "#8ee6dd", side: "#74d8ce", glow: ["#12e8cf", 1.5] },
  [Mat.GlobeLime]: { top: "#dcef9a", side: "#cde37e", glow: ["#bfff3a", 1.4] }, [Mat.GlobeWhite]: { top: "#eef2fa", side: "#e2e8f4", glow: ["#d6e2ff", 1.4] },
  [EDGE_MATERIAL]: { top: "#3b3f4c", side: "#3b3f4c" },
};

function parseLinear(hex: string): [number, number, number] {
  const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
}

export const PALETTE_SIZE = 256;

/** One linear RGBA texel per hero paint. */
export function buildPaintTexels(paints: string[]): Float32Array {
  return Float32Array.from(paints.length ? paints.flatMap((hex) => [...parseLinear(hex), 1]) : [0, 0, 0, 1]);
}

/** RGBA float texture rows: 0 = top colour, 1 = side colour, 2 = glow. */
export function buildPaletteTexels(): Float32Array {
  const texels = new Float32Array(PALETTE_SIZE * 3 * 4);
  for (const [id, { top, side, glow }] of Object.entries(PALETTE)) {
    const put = (row: number, rgb: number[], scale = 1) => rgb.forEach((v, c) => { texels[(row * PALETTE_SIZE + Number(id)) * 4 + c] = v * scale; });
    put(0, parseLinear(top)); put(1, parseLinear(side)); if (glow) put(2, parseLinear(glow[0]), glow[1]);
  }
  return texels;
}
