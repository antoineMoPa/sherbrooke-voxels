import proj4 from "proj4";

/** UTM 18N: the native CRS of the Sentinel-2 tile, so all metric maths happens in it. */
export const UTM = "+proj=utm +zone=18 +datum=WGS84 +units=m +no_defs";
/** Canada Atlas Lambert: the native CRS of NRCan HRDEM. */
export const LAMBERT =
  "+proj=lcc +lat_0=49 +lon_0=-95 +lat_1=49 +lat_2=77 +x_0=0 +y_0=0 +datum=NAD83 +units=m +no_defs";

/** Voxel edge, in metres. */
export const VOXEL = 2;
export const COLUMNS_X = 4608;
export const COLUMNS_Y = 4096;
/** Lon/lat of the map centre: covers the Carrefour (W), Bishop's University (SE) and Fleurimont (NE). */
const CENTRE: [number, number] = [-71.8972, 45.3955];
const [cx, cy] = proj4("WGS84", UTM, CENTRE) as [number, number];
/** Grid north-west corner, UTM metres. Columns grow east, rows grow south. */
export const ORIGIN_X = Math.round(cx / VOXEL) * VOXEL - (COLUMNS_X * VOXEL) / 2;
export const ORIGIN_Y = Math.round(cy / VOXEL) * VOXEL + (COLUMNS_Y * VOXEL) / 2;

const toUtm = proj4("WGS84", UTM);

/** Projects lon/lat to fractional grid coordinates (column, row). */
export function projectLonLatToGrid(lon: number, lat: number): [number, number] {
  const [x, y] = toUtm.forward([lon, lat]);
  return [(x - ORIGIN_X) / VOXEL, (ORIGIN_Y - y) / VOXEL];
}
