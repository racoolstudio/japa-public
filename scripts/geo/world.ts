/**
 * World outlines from Natural Earth (world-atlas TopoJSON, public domain) → a compact, shared-arc
 * format for the japa journey map / globe. Borders are simplified once per shared arc, so
 * neighbours still meet exactly.
 *
 * Output (see WorldRaw in src/lib/game/geo/index.ts):
 *   { v, q, arcs: [[x0, y0, dx1, dy1, ...]], cut: [arc ids that are map-edge cuts, not coasts],
 *     countries: [{ a2, a3, n, name, lab, bb, p: [[[arc refs of ring], holes...], ...] }],
 *     land: [[[arc refs]]], cities }
 *   Coordinates are integer degrees × q, delta-encoded per arc; ~i refers to arc i reversed.
 */
import fs from 'node:fs';
import { decodeArcs, polygonsOf, ringPoints, type Topology } from './topojson.ts';
import { isoFor } from './iso.ts';
import { labelPoint, ringArea, round, simplifyLine, type P } from './lib.ts';
import { unwrapRing } from '../../src/lib/game/geo/sphere.ts';

export interface WorldOpts {
	/** integer steps per degree */
	q: number;
	/** Douglas–Peucker tolerance in degrees (longitude scaled by cos(latitude)) */
	tol: number;
	/** polygons smaller than this (deg², scaled) are dropped unless they are a country's largest */
	minArea: number;
}

/** the game's six cities, for pins on the world map */
export const WORLD_CITIES = {
	lagos: { lat: 6.455, lon: 3.394, country: 'NG', name: 'Lagos' },
	abuja: { lat: 9.058, lon: 7.489, country: 'NG', name: 'Abuja' },
	ph: { lat: 4.815, lon: 7.05, country: 'NG', name: 'Port Harcourt' },
	london: { lat: 51.507, lon: -0.128, country: 'GB', name: 'London' },
	toronto: { lat: 43.653, lon: -79.383, country: 'CA', name: 'Toronto' },
	houston: { lat: 29.76, lon: -95.369, country: 'US', name: 'Houston' }
};

/** area in degrees², longitude scaled by cos(latitude); measured on continuous longitudes, so a ring
 *  across the antimeridian or round the pole (Antarctica) is not mistaken for a sliver */
const scaledArea = (r: P[]) => {
	if (r.length < 3) return 0;
	const u = unwrapRing(r);
	const lat = u.reduce((a, p) => a + p[1], 0) / u.length;
	return Math.abs(ringArea(u)) * Math.cos((lat * Math.PI) / 180);
};

export function buildWorld(topoPath: string, o: WorldOpts) {
	const topo = JSON.parse(fs.readFileSync(topoPath, 'utf8')) as Topology;
	const raw = decodeArcs(topo);
	// simplify each arc once, in a frame where a degree of longitude is as long as it is on the ground
	const arcs: P[][] = raw.map((a) => {
		const lat = a.reduce((s, p) => s + p[1], 0) / a.length;
		const c = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
		const scaled = a.map(([x, y]) => [x * c, y] as P);
		const closed = a.length > 3 && a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1];
		let keep: Set<number> | undefined;
		if (closed) {
			// anchor a closed arc at its farthest point too, or DP would collapse it to a line
			let far = 0, fd = -1;
			for (let i = 1; i < a.length; i++) {
				const d = (scaled[i][0] - scaled[0][0]) ** 2 + (scaled[i][1] - scaled[0][1]) ** 2;
				if (d > fd) { fd = d; far = i; }
			}
			keep = new Set([far]);
		}
		const s = simplifyLine(scaled, o.tol, keep);
		return s.map(([x, y]) => [x / c, y] as P);
	});
	// snap to the output grid now, so areas and label points see what the game will see
	const snap = (p: P): P => [Math.round(p[0] * o.q) / o.q, Math.round(p[1] * o.q) / o.q];
	const snapped = arcs.map((a) => a.map(snap));

	const used = new Map<number, number>();
	const newArcs: P[][] = [];
	const remap = (ref: number) => {
		const i = ref < 0 ? ~ref : ref;
		let j = used.get(i);
		if (j === undefined) {
			j = newArcs.length;
			used.set(i, j);
			newArcs.push(snapped[i]);
		}
		return ref < 0 ? ~j : j;
	};
	/** keeps a country's (or land's) polygons that survive simplification; holes too */
	const keepPolys = (polys: number[][][], always: boolean) => {
		// world-atlas 1:50m draws Antarctica as a ring along the pole line with the coast as its hole
		// (spherical winding); in the plane, drop the pole-line ring and let the coast close through the pole
		const poleLine = (r: number[]) => ringPoints(r, snapped).every((p) => Math.abs(p[1]) > 89.9);
		polys = polys.map((rings) => rings.filter((r) => !poleLine(r))).filter((rings) => rings.length);
		const scored = polys.map((rings) => {
			const pts = rings.map((r) => ringPoints(r, snapped));
			return { rings, pts, area: pts[0].length >= 3 ? scaledArea(pts[0]) : 0 };
		});
		const big = scored.reduce((a, b) => (b.area > a.area ? b : a), scored[0]);
		return scored.filter((s) => (s.area >= o.minArea && new Set(s.pts[0].map((p) => p.join())).size >= 3) || (always && s === big)).map((s) => {
			const keptHoles = s.rings.slice(1).filter((_, i) => scaledArea(s.pts[i + 1]) >= o.minArea && s.pts[i + 1].length >= 3);
			return { rings: [s.rings[0], ...keptHoles], pts: [s.pts[0], ...s.pts.slice(1).filter((_, i) => scaledArea(s.pts[i + 1]) >= o.minArea && s.pts[i + 1].length >= 3)], area: s.area };
		});
	};

	const countries = [];
	const missing: string[] = [];
	for (const g of topo.objects.countries.geometries) {
		const name = g.properties?.name ?? '?';
		const iso = isoFor(g.id, name);
		if (!iso) missing.push(`${g.id}:${name}`);
		const polys = keepPolys(polygonsOf(g), true);
		if (!polys.length) continue;
		const largest = polys.reduce((a, b) => (b.area > a.area ? b : a));
		// label and box on continuous longitudes, so Russia and Fiji are not split across the map
		const big = largest.pts.map((r) => unwrapRing(r));
		const lat = big[0].reduce((s, p) => s + p[1], 0) / big[0].length;
		let lab = labelPoint(big, Math.cos((lat * Math.PI) / 180));
		if (lab[0] > 180) lab = [lab[0] - 360, lab[1]];
		let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
		const lon0 = big[0][0][0];
		for (const pl of polys) {
			const r = unwrapRing(pl.pts[0]);
			// keep every polygon within half a lap of the largest one
			const shift = 360 * Math.round((lon0 - r[0][0]) / 360);
			for (const [x, y] of r) { w = Math.min(w, x + shift); e = Math.max(e, x + shift); s = Math.min(s, y); n = Math.max(n, y); }
		}
		// all the way round (Antarctica)
		if (e - w >= 359) [w, e] = [-180, 180];
		countries.push({
			a2: iso?.a2 ?? '??', a3: iso?.a3 ?? '???', n: g.id ? Number(g.id) : 0, name,
			...(iso?.custom ? { custom: true } : {}),
			lab: [round(lab[0], 2), round(lab[1], 2)],
			bb: [round(w, 2), round(s, 2), round(e, 2), round(n, 2)],
			p: polys.map((pl) => pl.rings.map((r) => r.map(remap)))
		});
	}
	const land = (topo.objects.land?.geometries ?? []).flatMap((g) => keepPolys(polygonsOf(g), false).map((pl) => pl.rings.map((r) => r.map(remap))));

	const enc = newArcs.map((a) => {
		const out: number[] = [];
		let px = 0, py = 0;
		a.forEach(([x, y], i) => {
			const ix = Math.round(x * o.q), iy = Math.round(y * o.q);
			out.push(i ? ix - px : ix, i ? iy - py : iy);
			px = ix;
			py = iy;
		});
		return out;
	});
	// arcs that are cuts of the map (the antimeridian, Antarctica's bottom edge), not real coasts
	const cut = newArcs.map((a, i) => (a.every(([x, y]) => Math.abs(x) >= 179.99 || y <= -89.9) ? i : -1)).filter((i) => i >= 0);
	const points = newArcs.reduce((s, a) => s + a.length, 0);
	return {
		data: {
			v: 1,
			source: 'Natural Earth via world-atlas@2 (public domain)',
			q: o.q,
			arcs: enc,
			cut,
			countries,
			land,
			cities: WORLD_CITIES
		},
		stats: { countries: countries.length, arcs: enc.length, points, missing }
	};
}
