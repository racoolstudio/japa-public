/**
 * Real geography to game map coordinates. Shared by the loader (src/lib/game/geo/index.ts)
 * and the build scripts (scripts/geo), so both project the same way.
 *
 * Three spaces:
 *  - lat/lon (WGS84 degrees)
 *  - local metres: east (e) and north (n) of the city's origin, equirectangular
 *    (a city box is at most ~55 km across, where this is exact to well under 0.5 %)
 *  - map units: the 360×300 box places.ts and map.ts use, x to the east, y to the SOUTH
 *    (y grows downwards, like SVG). city3d.ts turns map units into world units with
 *    x = (px - 180) / 6, z = (py - 150) / 6, and its slab spans map x -30..390, y -30..330.
 *
 * The transform is plain and uniform: north up, one scale, no distortion. Places farther out
 * than the slab reaches (an airport 20 km away) are pulled to the edge by spreadVenues.
 */

export interface GeoTransform {
	/** projection origin (lands on cx, cy) */
	lat0: number;
	lon0: number;
	/** metres per map unit */
	mPerUnit: number;
	/** map position of the origin (180, 150 is the centre of the slab) */
	cx: number;
	cy: number;
}

export interface MapPt {
	x: number;
	y: number;
}

/** the slab city3d builds on, in map units */
export const SLAB_BOX = { minX: -30, maxX: 390, minY: -30, maxY: 330 };

const M_PER_DEG_LAT = 110_574;
const M_PER_DEG_LON_EQ = 111_320;

/** metres per degree of longitude at the origin's latitude */
export const mPerDegLon = (lat0: number) => M_PER_DEG_LON_EQ * Math.cos((lat0 * Math.PI) / 180);

/** lat/lon → local metres east/north of the transform's origin */
export function toMetres(t: Pick<GeoTransform, 'lat0' | 'lon0'>, lat: number, lon: number): { e: number; n: number } {
	return { e: (lon - t.lon0) * mPerDegLon(t.lat0), n: (lat - t.lat0) * M_PER_DEG_LAT };
}

/** local metres → lat/lon */
export function fromMetres(t: Pick<GeoTransform, 'lat0' | 'lon0'>, e: number, n: number): { lat: number; lon: number } {
	return { lat: t.lat0 + n / M_PER_DEG_LAT, lon: t.lon0 + e / mPerDegLon(t.lat0) };
}

/** local metres → map units */
export const metresToMap = (t: GeoTransform, e: number, n: number): MapPt => ({ x: t.cx + e / t.mPerUnit, y: t.cy - n / t.mPerUnit });

/** map units → local metres */
export const mapToMetres = (t: GeoTransform, x: number, y: number): { e: number; n: number } => ({ e: (x - t.cx) * t.mPerUnit, n: (t.cy - y) * t.mPerUnit });

/** lat/lon → map units */
export const project = (t: GeoTransform, lat: number, lon: number): MapPt => {
	const m = toMetres(t, lat, lon);
	return metresToMap(t, m.e, m.n);
};

/** map units → lat/lon */
export const unproject = (t: GeoTransform, x: number, y: number): { lat: number; lon: number } => {
	const m = mapToMetres(t, x, y);
	return fromMetres(t, m.e, m.n);
};

/** the lat/lon box [south, west, north, east] a map-unit box covers under a transform */
export function boxToBBox(t: GeoTransform, b: { minX: number; maxX: number; minY: number; maxY: number }): [number, number, number, number] {
	const sw = unproject(t, b.minX, b.maxY), ne = unproject(t, b.maxX, b.minY);
	const r = (v: number) => Math.round(v * 1e5) / 1e5;
	return [r(sw.lat), r(sw.lon), r(ne.lat), r(ne.lon)];
}
