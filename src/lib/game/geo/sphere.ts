/** Spherical helpers for the world map: antimeridian unwrapping, a globe projection, great circles. */

export type LonLat = [number, number];

/** wraps a longitude difference into (-180, 180] */
const wrap = (d: number) => d - 360 * Math.round(d / 360);
/** the longitude step from a to b: the short way round, except along the pole line, where an edge
 *  from 180 to -180 really does run the whole way (Natural Earth closes Antarctica like that) */
export const lonStep = (a: LonLat, b: LonLat) => (Math.abs(a[1]) > 89.9 && Math.abs(b[1]) > 89.9 ? b[0] - a[0] : wrap(b[0] - a[0]));

/**
 * Makes a ring's longitudes continuous: a ring that crosses the antimeridian (Russia's
 * Chukotka, Fiji) comes back with longitudes past ±180 instead of a jump across the map.
 * A ring that goes all the way round a pole (Antarctica) is closed through the pole.
 * Rings stay within one lap of where they start, so draw a polygon twice (λ and λ − 360)
 * on a flat map that wraps; on a globe it needs nothing.
 */
export function unwrapRing(r: LonLat[]): LonLat[] {
	if (r.length < 2) return r.slice();
	const out: LonLat[] = [[r[0][0], r[0][1]]];
	for (let i = 1; i < r.length; i++) out.push([out[i - 1][0] + lonStep(r[i - 1], r[i]), r[i][1]]);
	const last = out[out.length - 1];
	const lap = last[0] + lonStep(r[r.length - 1], r[0]) - out[0][0];
	if (Math.abs(lap) > 180) {
		// round a pole: go down to it and back along the map edge
		const pole = r.reduce((s, p) => s + p[1], 0) / r.length < 0 ? -90 : 90;
		out.push([last[0], pole], [out[0][0], pole]);
	}
	return out;
}

/** orthographic globe projection: [lon, lat] → unit-disc x, y (y up) and whether it faces the viewer */
export function globePoint([lon, lat]: LonLat, centre: LonLat): { x: number; y: number; visible: boolean } {
	const r = Math.PI / 180;
	const l = (lon - centre[0]) * r, p = lat * r, p0 = centre[1] * r;
	const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l);
	return { x: Math.cos(p) * Math.sin(l), y: Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l), visible: cosc >= 0 };
}

/** [lon, lat] → a point on a sphere of radius `radius`, three.js style (y up, lon 0 facing +z) */
export function spherePoint([lon, lat]: LonLat, radius = 1): { x: number; y: number; z: number } {
	const r = Math.PI / 180;
	const c = Math.cos(lat * r);
	return { x: radius * c * Math.sin(lon * r), y: radius * Math.sin(lat * r), z: radius * c * Math.cos(lon * r) };
}

/** points along the great circle from a to b (flight arcs on the japa map) */
export function greatCircle(a: LonLat, b: LonLat, steps = 64): LonLat[] {
	const r = Math.PI / 180;
	const [l1, p1, l2, p2] = [a[0] * r, a[1] * r, b[0] * r, b[1] * r];
	const v1 = [Math.cos(p1) * Math.cos(l1), Math.cos(p1) * Math.sin(l1), Math.sin(p1)];
	const v2 = [Math.cos(p2) * Math.cos(l2), Math.cos(p2) * Math.sin(l2), Math.sin(p2)];
	const d = Math.acos(Math.min(1, Math.max(-1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2])));
	const out: LonLat[] = [];
	for (let i = 0; i <= steps; i++) {
		const f = i / steps;
		const A = d ? Math.sin((1 - f) * d) / Math.sin(d) : 1 - f, B = d ? Math.sin(f * d) / Math.sin(d) : f;
		const v = [A * v1[0] + B * v2[0], A * v1[1] + B * v2[1], A * v1[2] + B * v2[2]];
		out.push([Math.atan2(v[1], v[0]) / r, Math.atan2(v[2], Math.hypot(v[0], v[1])) / r]);
	}
	return out;
}

/** great-circle distance in km */
export function distanceKm(a: LonLat, b: LonLat): number {
	const r = Math.PI / 180;
	const h = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2;
	return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
