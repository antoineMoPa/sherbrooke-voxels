/** On-disk layout shared by the pipeline (writer) and the viewer (reader). */
export interface Place { id: string; name: string; note: string; x: number; y: number; z: number; zoom: number }
export interface MapMeta {
  columnsX: number; columnsY: number; voxel: number; baseElevation: number; landmarkCount: number;
  sun: { azimuth: number; altitude: number };
  places: Place[];
  stats: Record<string, number>;
  /** Frame row of the first ordinary building; heroes come before it. */
  firstShapeFrame: number;
  /** Opening view, in columns. */
  start: [number, number];
  /** Wall, roof and trim colours of the hero buildings. */
  paints: string[];
}
/** One run = 6 uint16: x, y, z, height (all in cells), material | visible-face mask << 8 (0 = all five), paint index. */
export const LANDMARK_STRIDE = 6;
/** Cell sizes in metres of landmarks.bin and details.bin. */
export const LANDMARK_CELL = 1, DETAIL_CELL = 0.25;
/** Turned grids: one float32 row each = origin x, origin y, cos, sin, cell size, base height, storey height, seed (lengths in 2 m voxels). Row 0 is the untouched map grid, for trees. */
export const FRAME_STRIDE = 8;
/** Hero runs are landmark runs plus their frame row. */
export const HERO_STRIDE = 7, HERO_CELL = 1;
/** One tree = 5 uint16: x, y, ground, height (all in tree cells), radius (cells) | conifer << 8. */
export const TREE_STRIDE = 5, TREE_CELL = 0.5;
/** One lamp = 4 uint16: x, y, ground (lamp cells), height (m) | cool white << 8. */
export const LAMP_STRIDE = 4, LAMP_CELL = 0.25;
/** Height step of the close-up ground, in metres. columns.bin stores it as a correction to the 2 m ground, plus FINE_BIAS. */
export const FINE_STEP = 0.5, FINE_BIAS = 8;
/** Pavement edges: 128 is the edge itself, 255 is this many metres inside, 0 the same outside. */
export const EDGE_REACH = 3;
/** Position step of roads.bin, in metres. */
export const ROAD_CELL = 0.25;
export const LIGHT_DIVISOR = 2;
