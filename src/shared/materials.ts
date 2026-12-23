/** Material ids stored in the voxel files. Colours live in src/render/palette.ts. */
export const Mat = {
  None: 0,
  Snow: 1, Road: 2, Path: 3, Ice: 4, Water: 5, Rail: 6, Rock: 7, Parking: 8, SkiRun: 9, Dam: 10,
  Conifer: 20, Deciduous: 21, Structure: 22, Bark: 24, Twig: 25,
  Brick: 30, SidingLight: 31, SidingWarm: 32, Stone: 33, Concrete: 34, Metal: 35, PowerhouseRed: 36, CityHall: 37, Cathedral: 38, RoofStep: 40,
  NeonRed: 60, NeonWhite: 61, LampAmber: 62, ArchWhite: 63, FallsA: 64, FallsB: 65, TrussRed: 66, TrussBlue: 67,
  Steel: 68, DeckConcrete: 69, DeckRoad: 70, DeckWood: 71, Festive: 72, RustedSteel: 73, FestiveTree: 74, NeonOff: 75, FallsWhite: 76, Granite: 77, Bronze: 78, GraniteDark: 79,
  // Christmas market.
  Icicle: 80, PanelLit: 81, PanelDark: 82, GlobeMagenta: 83, GlobeCyan: 84, GlobeTeal: 85, GlobeLime: 86, GlobeWhite: 87, BowRed: 88,
  // Hero buildings: the colour comes from the paint list in meta.json, the material says how light treats it.
  Paint: 128, PaintSteep: 129, GlassDark: 130, GlassLit: 131, SignLit: 132, PaintFloodAmber: 133, PaintFloodWhite: 134,
  CarBody: 140, CarGlass: 141, Headlight: 142, TailLight: 143, Tyre: 144,
} as const;
export type MaterialId = (typeof Mat)[keyof typeof Mat];

export function isBuildingMaterial(material: number): boolean { return material >= 30 && material < 40; }
export function isTreeMaterial(material: number): boolean { return material === Mat.Conifer || material === Mat.Deciduous; }
