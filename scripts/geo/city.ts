/**
 * One city from OpenStreetMap (Overpass) → a compact, game-friendly layout:
 * water (sea built from the coastline, lagoons, lakes, river areas), river centrelines,
 * green spaces, roads merged into long polylines with bridge/tunnel spans, railways,
 * airports with runways, and locality labels. Everything is in local metres around the
 * city's origin (east, north; y up), simplified, clipped to the city box, quantised to
 * 10 m and delta-encoded. The loader projects it into map units with the city's transform.
 *
 * The data is derived from OpenStreetMap and is under the ODbL: show
 * "© OpenStreetMap contributors" wherever it is drawn.
 */
import path from 'node:path';
import fs from 'node:fs';
import type { City } from '../../src/lib/game/types.ts';
import { toMetres, type GeoTransform } from '../../src/lib/game/geo/transform.ts';
import { cachePath, overpass, type OsmEl, type OsmRel, type OsmWay } from './overpass.ts';
import { clipLine, clipRing, deckCrossesWater, densify, lineLength, pointInPoly, ringArea, segDist2, simplifyLine, simplifyRing, type P, type Rect } from './lib.ts';

export interface CityConfig {
	name: string;
	/** the area fetched and kept: south, west, north, east */
	bbox: [number, number, number, number];
	/** the default game transform (origin, scale, squeeze) */
	transform: GeoTransform;
	/** Douglas–Peucker tolerances, metres */
	tol: { water: number; green: number; major: number; minor: number; rail: number; river: number };
	/** smallest kept areas, m² */
	minArea: { water: number; green: number };
	/** secondary roads: kept within r metres of this point (Infinity: all, 0: none) */
	minor: { lat: number; lon: number; r: number };
	/** shortest kept road piece, metres */
	minRoad: number;
	/** named streams worth keeping as rivers (Houston's bayous, PH's creeks) */
	streams?: string;
	/** locality kinds kept as labels, and how many at most (most important first) */
	placeKinds: string[];
	maxLabels: number;
}

const Q = 10; // metres per stored integer step

// ---------------- queries ----------------

const bb = (c: CityConfig) => c.bbox.join(',');
export const QUERIES: Record<string, (c: CityConfig) => string> = {
	water: (c) => `[out:json][timeout:180][bbox:${bb(c)}];
(
  way[natural=coastline];
  way[natural=water]; rel[natural=water];
  way[waterway=riverbank]; rel[waterway=riverbank];
  way[landuse=reservoir]; rel[landuse=reservoir];
  way[landuse=basin][basin!=infiltration][basin!=retention][basin!=detention];
  way[waterway=dock];
  way[waterway~"^(river|canal)$"];
  ${c.streams ? `way[waterway~"^(stream|drain|ditch)$"][name~"${c.streams}",i];` : ''}
);
out geom;`,
	green: (c) => `[out:json][timeout:180][bbox:${bb(c)}];
(
  way[leisure~"^(park|golf_course|nature_reserve)$"]; rel[leisure~"^(park|golf_course|nature_reserve)$"];
  way[landuse~"^(forest|grass|recreation_ground|meadow|village_green)$"]; rel[landuse~"^(forest|grass|recreation_ground|meadow)$"];
  way[natural~"^(wood|wetland|scrub|grassland)$"]; rel[natural~"^(wood|wetland|scrub|grassland)$"];
);
out geom;`,
	roads: (c) => `[out:json][timeout:180][bbox:${bb(c)}];
(
  way[highway~"^(motorway|trunk|primary${c.minor.r > 0 ? '|secondary' : ''})$"];
  way[railway~"^(rail|light_rail)$"][service!~"."];
);
out geom;`,
	aero: (c) => `[out:json][timeout:180][bbox:${bb(c)}];
(
  way[aeroway=aerodrome]; rel[aeroway=aerodrome];
  way[aeroway=runway];
);
out geom;`,
	places: (c) => `[out:json][timeout:120][bbox:${bb(c)}];
(
  node[place~"^(${c.placeKinds.join('|')})$"][name];
  way[place=island][name]; rel[place=island][name];
);
out center tags;`
};

export async function fetchCity(city: City, c: CityConfig, rawDir: string) {
	const out: Record<string, OsmEl[]> = {};
	for (const [k, q] of Object.entries(QUERIES)) {
		const text = q(c);
		out[k] = await overpass(text, cachePath(path.join(rawDir, city), k, text));
	}
	return out;
}

/** the osm_base timestamp of the cached responses (for provenance) */
export function fetchedAt(city: City, c: CityConfig, rawDir: string): string | null {
	try {
		const head = fs.readFileSync(cachePath(path.join(rawDir, city), 'roads', QUERIES.roads(c)), 'utf8').slice(0, 600);
		return head.match(/"timestamp_osm_base":\s*"([^"]+)"/)?.[1] ?? null;
	} catch {
		return null;
	}
}

// ---------------- geometry assembly ----------------

type LL = { lat: number; lon: number } | null;
const key = (p: P) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;

/** joins line pieces that share endpoints into rings; returns closed rings and the leftover open chains */
export function joinRings(lines: P[][]): { rings: P[][]; open: P[][] } {
	const pool = lines.filter((l) => l.length >= 2).map((l) => l.slice());
	const ends = new Map<string, Set<number>>();
	const add = (i: number) => {
		for (const p of [pool[i][0], pool[i][pool[i].length - 1]]) {
			const k = key(p);
			if (!ends.has(k)) ends.set(k, new Set());
			ends.get(k)!.add(i);
		}
	};
	const del = (i: number) => {
		for (const p of [pool[i][0], pool[i][pool[i].length - 1]]) ends.get(key(p))?.delete(i);
	};
	pool.forEach((_, i) => add(i));
	const used = new Set<number>();
	const rings: P[][] = [], open: P[][] = [];
	for (let i = 0; i < pool.length; i++) {
		if (used.has(i)) continue;
		used.add(i);
		del(i);
		let cur = pool[i];
		for (;;) {
			if (cur.length > 2 && key(cur[0]) === key(cur[cur.length - 1])) break;
			const endK = key(cur[cur.length - 1]);
			const cand = [...(ends.get(endK) ?? [])].find((j) => !used.has(j));
			if (cand !== undefined) {
				used.add(cand);
				del(cand);
				const l = pool[cand];
				cur = key(l[0]) === endK ? cur.concat(l.slice(1)) : cur.concat(l.slice(0, -1).reverse());
				continue;
			}
			const startK = key(cur[0]);
			const cand2 = [...(ends.get(startK) ?? [])].find((j) => !used.has(j));
			if (cand2 !== undefined) {
				used.add(cand2);
				del(cand2);
				const l = pool[cand2];
				cur = key(l[l.length - 1]) === startK ? l.slice(0, -1).concat(cur) : l.slice(1).reverse().concat(cur);
				continue;
			}
			break;
		}
		if (cur.length > 3 && key(cur[0]) === key(cur[cur.length - 1])) rings.push(cur.slice(0, -1));
		else open.push(cur);
	}
	return { rings, open };
}

export interface Poly { tags: Record<string, string>; rings: P[][] }

/** closed ways and multipolygon relations as polygons (outer ring first, then holes), in metres */
export function polygons(els: OsmEl[], toP: (g: LL[]) => P[], want: (t: Record<string, string>) => boolean): { polys: Poly[]; openOuter: P[][] } {
	const polys: Poly[] = [];
	const openOuter: P[][] = [];
	for (const e of els) {
		const t = e.tags ?? {};
		if (!want(t)) continue;
		if (e.type === 'way') {
			const g = (e as OsmWay).geometry;
			if (!g || g.length < 4) continue;
			const pts = toP(g);
			if (key(pts[0]) !== key(pts[pts.length - 1])) continue;
			polys.push({ tags: t, rings: [pts.slice(0, -1)] });
		} else if (e.type === 'relation') {
			const r = e as OsmRel;
			if (t.type !== 'multipolygon' && t.type !== 'boundary') continue;
			const outers: P[][] = [], inners: P[][] = [];
			for (const m of r.members ?? []) {
				if (m.type !== 'way' || !m.geometry) continue;
				// members outside the bbox can come back without coordinates
				const pts = m.geometry.filter((x) => x && typeof x.lat === 'number');
				if (pts.length < 2) continue;
				(m.role === 'inner' ? inners : outers).push(toP(pts));
			}
			const o = joinRings(outers), inn = joinRings(inners);
			openOuter.push(...o.open);
			for (const ring of o.rings) {
				const holes = inn.rings.filter((h) => pointInPoly(h[0], [ring]));
				polys.push({ tags: t, rings: [ring, ...holes] });
			}
		}
	}
	return { polys, openOuter };
}

/** perimeter position of a point on the rectangle, clockwise from the top-left corner (y up) */
function perim(p: P, b: Rect): number {
	const W = b.x1 - b.x0, H = b.y1 - b.y0, eps = 1e-6;
	if (Math.abs(p[1] - b.y1) < eps) return p[0] - b.x0;
	if (Math.abs(p[0] - b.x1) < eps) return W + (b.y1 - p[1]);
	if (Math.abs(p[1] - b.y0) < eps) return W + H + (b.x1 - p[0]);
	return 2 * W + H + (p[1] - b.y0);
}
const corners = (b: Rect): [number, P][] => {
	const W = b.x1 - b.x0, H = b.y1 - b.y0;
	return [[0, [b.x0, b.y1]], [W, [b.x1, b.y1]], [W + H, [b.x1, b.y0]], [2 * W + H, [b.x0, b.y0]]];
};
/** moves a point that should be on the rectangle edge onto its nearest edge */
function toEdge(p: P, b: Rect): P {
	const d = [p[0] - b.x0, b.x1 - p[0], p[1] - b.y0, b.y1 - p[1]];
	const m = d.indexOf(Math.min(...d));
	return m === 0 ? [b.x0, p[1]] : m === 1 ? [b.x1, p[1]] : m === 2 ? [p[0], b.y0] : [p[0], b.y1];
}

/**
 * The sea from coastline ways (land on the left, water on the right), clipped to the box.
 * Pieces that cross the box are stitched together clockwise along the box edge; closed
 * coastline rings inside the box are islands (holes in the sea).
 */
export function seaFromCoastline(lines: P[][], b: Rect, warn: (s: string) => void): P[][][] {
	// coastline ways are consistently oriented, so join end-to-start only
	const pool = lines.map((l) => l.slice());
	const byStart = new Map<string, number[]>();
	pool.forEach((l, i) => {
		const k = key(l[0]);
		if (!byStart.has(k)) byStart.set(k, []);
		byStart.get(k)!.push(i);
	});
	const used = new Set<number>();
	const chains: P[][] = [];
	for (let i = 0; i < pool.length; i++) {
		if (used.has(i)) continue;
		// walk back to the start of this chain first
		let start = i;
		const seen = new Set([i]);
		for (;;) {
			const k = key(pool[start][0]);
			const prev = pool.findIndex((l, j) => !used.has(j) && !seen.has(j) && key(l[l.length - 1]) === k);
			if (prev < 0) break;
			seen.add(prev);
			start = prev;
		}
		let cur = pool[start].slice();
		used.add(start);
		for (;;) {
			if (cur.length > 2 && key(cur[0]) === key(cur[cur.length - 1])) break;
			const nx = (byStart.get(key(cur[cur.length - 1])) ?? []).find((j) => !used.has(j));
			if (nx === undefined) break;
			used.add(nx);
			cur = cur.concat(pool[nx].slice(1));
		}
		chains.push(cur);
	}
	const islands: P[][] = [];
	const pieces: { pts: P[]; tIn: number; tOut: number }[] = [];
	const inside = (p: P) => p[0] > b.x0 && p[0] < b.x1 && p[1] > b.y0 && p[1] < b.y1;
	for (const ch of chains) {
		const closed = key(ch[0]) === key(ch[ch.length - 1]);
		if (closed && ch.every(inside)) {
			islands.push(ch.slice(0, -1));
			continue;
		}
		let parts = clipLine(ch, b);
		if (closed && parts.length > 1 && parts[0].src[0] === 0 && parts[parts.length - 1].src[parts[parts.length - 1].src.length - 1] === ch.length - 1) {
			// a closed ring cut by the box: the last and first pieces are one
			const last = parts.pop()!;
			parts[0] = { pts: last.pts.concat(parts[0].pts.slice(1)), src: last.src.concat(parts[0].src.slice(1)) };
		}
		for (const pc of parts) {
			let pts = pc.pts;
			if (inside(pts[0])) {
				warn(`coastline starts inside the box at (${pts[0][0].toFixed(0)}, ${pts[0][1].toFixed(0)}); extended to the edge`);
				pts = [toEdge(pts[0], b), ...pts];
			}
			if (inside(pts[pts.length - 1])) {
				warn(`coastline ends inside the box at (${pts[pts.length - 1][0].toFixed(0)}, ${pts[pts.length - 1][1].toFixed(0)}); extended to the edge`);
				pts = [...pts, toEdge(pts[pts.length - 1], b)];
			}
			pieces.push({ pts, tIn: perim(pts[0], b), tOut: perim(pts[pts.length - 1], b) });
		}
	}
	const P_ = 2 * (b.x1 - b.x0 + b.y1 - b.y0);
	const cw = (from: number, to: number) => (((to - from) % P_) + P_) % P_;
	const seas: P[][] = [];
	const done = new Set<number>();
	for (let s = 0; s < pieces.length; s++) {
		if (done.has(s)) continue;
		const ring: P[] = [];
		let i = s;
		for (let guard = 0; guard < pieces.length + 1; guard++) {
			done.add(i);
			ring.push(...pieces[i].pts);
			const t = pieces[i].tOut;
			// the next entry clockwise from here (the start piece included, which closes the ring)
			let next = -1, nd = Infinity;
			for (let j = 0; j < pieces.length; j++) {
				if (done.has(j) && j !== s) continue;
				const d = cw(t, pieces[j].tIn);
				if (d < nd) { nd = d; next = j; }
			}
			for (const [ct, cp] of corners(b).map(([ct, cp]) => [cw(t, ct), cp] as [number, P]).sort((a, c) => a[0] - c[0])) if (ct > 0 && ct < nd) ring.push(cp);
			if (next === s || next < 0) break;
			i = next;
		}
		seas.push(ring);
	}
	if (!pieces.length && islands.length) {
		// coastline only as islands: the box is sea if the islands are counter-clockwise (land on the left)
		seas.push([[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]);
	}
	return seas.map((sea) => [sea, ...islands.filter((isl) => pointInPoly(isl[0], [sea]))]);
}

// ---------------- roads ----------------

const RANK: Record<string, number> = { motorway: 0, trunk: 1, primary: 2, secondary: 3, rail: 4, light_rail: 5 };
const GROUP = (c: string) => (c === 'rail' || c === 'light_rail' ? 'rail' : c === 'secondary' ? 'minor' : 'major');
const BRIDGE = 1, TUNNEL = 2;

interface Seg { pts: P[]; flags: number[]; cls: string; name?: string; ref?: string }

/** chains ways of the same group across shared nodes, preferring the same name/ref and the straightest way on */
function chainWays(ways: Seg[]): Seg[] {
	const ends = new Map<string, number[]>();
	ways.forEach((w, i) => {
		for (const p of [w.pts[0], w.pts[w.pts.length - 1]]) {
			const k = key(p);
			if (!ends.has(k)) ends.set(k, []);
			ends.get(k)!.push(i);
		}
	});
	const used = new Set<number>();
	const order = ways.map((_, i) => i).sort((a, b) => RANK[ways[a].cls] - RANK[ways[b].cls] || lineLength(ways[b].pts) - lineLength(ways[a].pts));
	const out: Seg[] = [];
	const heading = (a: P, b: P) => Math.atan2(b[1] - a[1], b[0] - a[0]);
	const extend = (ch: Seg, names: Map<string, number>) => {
		for (;;) {
			const end = ch.pts[ch.pts.length - 1];
			const prev = ch.pts[ch.pts.length - 2];
			const h0 = heading(prev, end);
			let best = -1, bs = Infinity, rev = false;
			for (const j of ends.get(key(end)) ?? []) {
				if (used.has(j)) continue;
				const w = ways[j];
				const r = key(w.pts[0]) !== key(end);
				const a = r ? w.pts[w.pts.length - 1] : w.pts[0], b = r ? w.pts[w.pts.length - 2] : w.pts[1];
				let turn = Math.abs(heading(a, b) - h0);
				if (turn > Math.PI) turn = 2 * Math.PI - turn;
				if (turn > Math.PI / 3) continue;
				const same = (w.ref && ch.ref && w.ref === ch.ref) || (w.name && ch.name && w.name === ch.name);
				const s = turn - (same ? 1 : 0);
				if (s < bs) { bs = s; best = j; rev = r; }
			}
			if (best < 0) return;
			used.add(best);
			const w = ways[best];
			const pts = rev ? w.pts.slice().reverse() : w.pts;
			const fl = rev ? w.flags.slice().reverse() : w.flags;
			ch.pts.push(...pts.slice(1));
			ch.flags.push(...fl);
			if (RANK[w.cls] < RANK[ch.cls]) ch.cls = w.cls;
			const L = lineLength(w.pts);
			if (w.name) names.set('n:' + w.name, (names.get('n:' + w.name) ?? 0) + L);
			if (w.ref) names.set('r:' + w.ref, (names.get('r:' + w.ref) ?? 0) + L);
		}
	};
	const reverse = (ch: Seg) => { ch.pts.reverse(); ch.flags.reverse(); };
	for (const i of order) {
		if (used.has(i)) continue;
		used.add(i);
		const w = ways[i];
		const ch: Seg = { pts: w.pts.slice(), flags: w.flags.slice(), cls: w.cls, name: w.name, ref: w.ref };
		const names = new Map<string, number>();
		const L = lineLength(w.pts);
		if (w.name) names.set('n:' + w.name, L);
		if (w.ref) names.set('r:' + w.ref, L);
		extend(ch, names);
		reverse(ch);
		extend(ch, names);
		const top = (p: string) => [...names.entries()].filter(([k]) => k.startsWith(p)).sort((a, b) => b[1] - a[1])[0]?.[0].slice(2);
		ch.name = top('n:');
		ch.ref = top('r:');
		out.push(ch);
	}
	return out;
}

/** a coarse grid of kept segments, to find the other carriageway of a dual road */
class SegGrid {
	cell: number;
	map = new Map<string, [P, P, string[]][]>();
	constructor(cell: number) { this.cell = cell; }
	add(a: P, b: P, keys: string[]) {
		const c = this.cell;
		const x0 = Math.floor(Math.min(a[0], b[0]) / c), x1 = Math.floor(Math.max(a[0], b[0]) / c);
		const y0 = Math.floor(Math.min(a[1], b[1]) / c), y1 = Math.floor(Math.max(a[1], b[1]) / c);
		for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
			const k = x + ',' + y;
			if (!this.map.has(k)) this.map.set(k, []);
			this.map.get(k)!.push([a, b, keys]);
		}
	}
	/**
	 * is there a kept segment running roughly parallel to direction (dx, dy) near p: within d if it
	 * carries the same name or route number (the other carriageway, a frontage road), within d/2 otherwise?
	 */
	near(p: P, d: number, dx: number, dy: number, keys: string[]): boolean {
		const c = this.cell, cx = Math.floor(p[0] / c), cy = Math.floor(p[1] / c), d2 = d * d;
		const l = Math.hypot(dx, dy) || 1;
		for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
			for (const [a, b, k2] of this.map.get(x + ',' + y) ?? []) {
				const dd = segDist2(p, a, b);
				if (dd > d2) continue;
				if (dd > d2 / 4 && !keys.some((k) => k2.includes(k))) continue;
				const sx = b[0] - a[0], sy = b[1] - a[1];
				const cos = Math.abs(sx * dx + sy * dy) / (l * (Math.hypot(sx, sy) || 1));
				if (cos > 0.8) return true;
			}
		}
		return false;
	}
}

/** drops the stretches of a chain that run alongside an already-kept chain (dual carriageways, frontage roads, parallel tracks) */
function dedupe(chains: Seg[], dist: number, minRun: number, grid: SegGrid): Seg[] {
	const out: Seg[] = [];
	for (const ch of chains) {
		// densify so every stretch is tested, carrying flags along
		const pts: P[] = [], fl: number[] = [];
		for (let i = 0; i + 1 < ch.pts.length; i++) {
			const a = ch.pts[i], b = ch.pts[i + 1];
			const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40));
			for (let k = 0; k < n; k++) {
				pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
				fl.push(ch.flags[i]);
			}
		}
		pts.push(ch.pts[ch.pts.length - 1]);
		const keys = [ch.name && 'n:' + ch.name, ch.ref && 'r:' + ch.ref].filter((k): k is string => !!k);
		const dup = pts.map((p, i) => {
			const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
			return grid.near(p, dist, b[0] - a[0], b[1] - a[1], keys);
		});
		// runs of non-duplicate points
		let i = 0;
		while (i < pts.length) {
			if (dup[i]) { i++; continue; }
			let j = i;
			while (j + 1 < pts.length && !dup[j + 1]) j++;
			const s = Math.max(0, i - 1), e = Math.min(pts.length - 1, j + 1);
			const run = pts.slice(s, e + 1);
			if (lineLength(run) >= minRun || run.length === pts.length) {
				out.push({ ...ch, pts: run, flags: fl.slice(s, e) });
				// later chains (the other carriageway) are tested against this one
				for (let k = 0; k + 1 < run.length; k++) grid.add(run[k], run[k + 1], keys);
			}
			i = j + 1;
		}
	}
	return out;
}

/**
 * Bridge and tunnel stretches worth a deck: runs shorter than `min` metres (culverts, footbridge
 * crossings, a gap between two halves of a flyover) are dropped, and runs less than `gap` apart are joined.
 */
function cleanFlags(ch: Seg, bit: number, min: number, gap: number) {
	const segLen = ch.pts.slice(1).map((p, i) => Math.hypot(p[0] - ch.pts[i][0], p[1] - ch.pts[i][1]));
	const runs = (on: boolean) => {
		const out: [number, number][] = [];
		for (let i = 0; i < ch.flags.length; i++) {
			if (!!(ch.flags[i] & bit) !== on) continue;
			let j = i;
			while (j + 1 < ch.flags.length && !!(ch.flags[j + 1] & bit) === on) j++;
			out.push([i, j]);
			i = j;
		}
		return out;
	};
	const len = ([a, z]: [number, number]) => segLen.slice(a, z + 1).reduce((x, y) => x + y, 0);
	// join: short gaps between two decks
	for (const r of runs(false)) if (r[0] > 0 && r[1] < ch.flags.length - 1 && len(r) < gap) for (let i = r[0]; i <= r[1]; i++) ch.flags[i] |= bit;
	for (const r of runs(true)) if (len(r) < min) for (let i = r[0]; i <= r[1]; i++) ch.flags[i] &= ~bit;
}

/** simplify keeping flag changes, clip to the box, quantise; returns encodable pieces */
function finishLine(ch: Seg, tol: number, b: Rect, minLen: number): { pts: P[]; flags: number[] }[] {
	cleanFlags(ch, BRIDGE, 80, 40);
	cleanFlags(ch, TUNNEL, 80, 40);
	const keep = new Set<number>();
	for (let i = 1; i < ch.flags.length; i++) if (ch.flags[i] !== ch.flags[i - 1]) keep.add(i);
	// map flags onto the simplified line: a kept vertex range inherits the flag of the first original segment
	const idx: number[] = [];
	const simp = simplifyLine(ch.pts, tol, keep);
	{
		let j = 0;
		for (const p of simp) {
			while (ch.pts[j] !== p) j++;
			idx.push(j);
		}
	}
	const sFlags = simp.slice(0, -1).map((_, k) => ch.flags[idx[k]] ?? 0);
	const out: { pts: P[]; flags: number[] }[] = [];
	for (const pc of clipLine(simp, b)) {
		const flags = pc.pts.slice(0, -1).map((_, k) => sFlags[Math.min(sFlags.length - 1, Math.floor(pc.src[k]))]);
		// quantise and drop repeated points, merging their flags
		const qp: P[] = [], qf: number[] = [];
		pc.pts.forEach((p, k) => {
			const r: P = [Math.round(p[0] / Q) * Q, Math.round(p[1] / Q) * Q];
			if (qp.length && qp[qp.length - 1][0] === r[0] && qp[qp.length - 1][1] === r[1]) return;
			if (qp.length) qf.push(flags[k - 1]);
			qp.push(r);
		});
		if (qp.length < 2) continue;
		const L = lineLength(qp);
		if (L < minLen && !qf.some((f) => f & BRIDGE)) continue;
		out.push({ pts: qp, flags: qf });
	}
	return out;
}

/** vertex ranges [a, b] where every segment between carries the flag */
function spans(flags: number[], bit: number): number[] {
	const out: number[] = [];
	for (let i = 0; i < flags.length; i++) {
		if (!(flags[i] & bit)) continue;
		let j = i;
		while (j + 1 < flags.length && flags[j + 1] & bit) j++;
		out.push(i, j + 1);
		i = j;
	}
	return out;
}

// ---------------- encoding ----------------

const encPts = (pts: P[]) => {
	const out: number[] = [];
	let px = 0, py = 0;
	pts.forEach(([x, y], i) => {
		const ix = Math.round(x / Q), iy = Math.round(y / Q);
		out.push(i ? ix - px : ix, i ? iy - py : iy);
		px = ix;
		py = iy;
	});
	return out;
};
/** quantise a ring, drop repeats, and skip it if it collapsed */
const encRing = (r: P[]) => {
	const q: P[] = [];
	for (const p of r) {
		const s: P = [Math.round(p[0] / Q) * Q, Math.round(p[1] / Q) * Q];
		if (q.length && q[q.length - 1][0] === s[0] && q[q.length - 1][1] === s[1]) continue;
		q.push(s);
	}
	while (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop();
	return q.length >= 3 && Math.abs(ringArea(q)) > 0 ? encPts(q) : null;
};

// ---------------- the build ----------------

function waterKind(t: Record<string, string>): string {
	const w = t.water ?? '';
	if (w === 'lagoon') return 'lagoon';
	if (/^(lake|pond|oxbow|lake;pond)$/.test(w)) return 'lake';
	if (/^(river|canal|stream|stream_pool|rapids|ditch|moat)$/.test(w) || t.waterway === 'riverbank') return 'river';
	if (w === 'reservoir' || t.landuse === 'reservoir') return 'reservoir';
	if (w === 'basin' || t.landuse === 'basin') return 'basin';
	if (w === 'dock' || t.waterway === 'dock') return 'dock';
	// odd or missing water=* tags: go by the name (Abuja's Jabi Lake is tagged water=harbour)
	if (/reservoir|dam\b/i.test(t.name ?? '')) return 'reservoir';
	if (/lake|lagoon/i.test(t.name ?? '')) return /lagoon/i.test(t.name ?? '') ? 'lagoon' : 'lake';
	return 'water';
}
function greenKind(t: Record<string, string>): string | null {
	if (t.leisure === 'golf_course') return 'golf';
	if (t.leisure === 'nature_reserve') return 'reserve';
	if (t.leisure === 'park' || t.landuse === 'recreation_ground' || t.landuse === 'village_green') return 'park';
	if (t.landuse === 'forest' || t.natural === 'wood') return 'wood';
	if (t.natural === 'wetland') return 'wetland';
	if (t.landuse === 'grass' || t.landuse === 'meadow' || t.natural === 'grassland' || t.natural === 'scrub') return 'grass';
	return null;
}

export function buildCity(city: City, c: CityConfig, raw: Record<string, OsmEl[]>, fetched: string | null) {
	const warnings: string[] = [];
	const warn = (s: string) => warnings.push(s);
	const t = c.transform;
	const toP = (g: LL[]): P[] => g.filter((x): x is { lat: number; lon: number } => !!x).map((x) => {
		const m = toMetres(t, x.lat, x.lon);
		return [m.e, m.n];
	});
	const sw = toMetres(t, c.bbox[0], c.bbox[1]), ne = toMetres(t, c.bbox[2], c.bbox[3]);
	const rect: Rect = { x0: sw.e, y0: sw.n, x1: ne.e, y1: ne.n };
	const inRect = (p: P) => p[0] >= rect.x0 && p[0] <= rect.x1 && p[1] >= rect.y0 && p[1] <= rect.y1;

	/** simplify, clip, drop small; returns encoded rings or null */
	const finishPoly = (rings: P[][], tol: number, minArea: number) => {
		const out: number[][] = [];
		for (let i = 0; i < rings.length; i++) {
			let r = simplifyRing(rings[i], tol);
			if (r.length < 3) { if (i === 0) return null; continue; }
			r = clipRing(r, rect);
			if (r.length < 3 || Math.abs(ringArea(r)) < minArea) { if (i === 0) return null; continue; }
			// outer rings counter-clockwise, holes clockwise (y up)
			const ccw = ringArea(r) > 0;
			if ((i === 0) !== ccw) r = r.slice().reverse();
			const e = encRing(r);
			if (e) out.push(e);
			else if (i === 0) return null;
		}
		return out.length ? out : null;
	};

	// ---- water ----
	const W = raw.water;
	const water: { k: string; n?: string; p: number[][] }[] = [];
	const coast = W.filter((e): e is OsmWay => e.type === 'way' && e.tags?.natural === 'coastline' && !!e.geometry).map((e) => toP(e.geometry!));
	const seaPolys = coast.length ? seaFromCoastline(coast, rect, warn) : [];
	for (const rings of seaPolys) {
		const p = finishPoly(rings, c.tol.water, c.minArea.water);
		if (p) water.push({ k: 'sea', p });
	}
	// dry most of the time: Houston's Addicks and Barker flood reservoirs are parkland, not lakes
	const dryBasin = (tg: Record<string, string>) => tg.intermittent === 'yes' || /^(detention|retention|infiltration)$/.test(tg.basin ?? '');
	const isArea = (tg: Record<string, string>) =>
		(tg.natural === 'water' || tg.waterway === 'riverbank' || tg.landuse === 'reservoir' || tg.landuse === 'basin' || tg.waterway === 'dock') && !dryBasin(tg);
	const wp = polygons(W, toP, isArea);
	if (wp.openOuter.length) warn(`water: ${wp.openOuter.length} unclosed outer chains skipped`);
	// keep the polygon area for the river "has an area" test (unsimplified, so narrow rivers count)
	const waterAreas: P[][][] = [];
	for (const pl of wp.polys) {
		const p = finishPoly(pl.rings, c.tol.water, c.minArea.water);
		if (!p) continue;
		const k = waterKind(pl.tags);
		water.push({ k, ...(pl.tags.name ? { n: pl.tags.name } : {}), p });
		waterAreas.push(pl.rings);
	}
	for (const rings of seaPolys) waterAreas.push(rings);
	// biggest first, so renderers can draw in order and lookups hit the sea early
	const area0 = (w: { p: number[][] }) => {
		const r = w.p[0];
		let x = 0, y = 0;
		const pts: P[] = [];
		for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; pts.push([x, y]); }
		return Math.abs(ringArea(pts));
	};
	water.sort((a, b) => area0(b) - area0(a));

	// ---- rivers (centrelines) ----
	const riverWays = W.filter((e): e is OsmWay => e.type === 'way' && !!e.tags?.waterway && /^(river|canal|stream|drain|ditch)$/.test(e.tags.waterway) && !!e.geometry);
	const byName = new Map<string, Seg[]>();
	for (const w of riverWays) {
		const k = (w.tags!.waterway === 'canal' ? 'canal' : w.tags!.waterway === 'river' ? 'river' : 'stream') + '|' + (w.tags!.name ?? '');
		if (!byName.has(k)) byName.set(k, []);
		const pts = toP(w.geometry!);
		byName.get(k)!.push({ pts, flags: pts.slice(1).map(() => 0), cls: 'secondary', name: w.tags!.name });
	}
	const rivers: { k: string; n?: string; a?: 1; p: number[] }[] = [];
	for (const [k, ws] of byName) {
		const [kind, name] = k.split('|');
		for (const ch of chainWays(ws)) {
			for (const pc of finishLine(ch, c.tol.river, rect, 600)) {
				// sample: mostly inside a water area already?
				const samp = densify(pc.pts, 100).filter((_, i) => i % 2 === 0);
				const wet = samp.filter((p) => waterAreas.some((rs) => pointInPoly(p, rs))).length / Math.max(1, samp.length);
				rivers.push({ k: kind, ...(name ? { n: name } : {}), ...(wet > 0.8 ? { a: 1 as const } : {}), p: encPts(pc.pts) });
			}
		}
	}

	// ---- green ----
	const gp = polygons(raw.green, toP, (tg) => !!greenKind(tg));
	const green: { k: string; n?: string; p: number[][] }[] = [];
	for (const pl of gp.polys) {
		const k = greenKind(pl.tags)!;
		// named parks may be a little smaller than anonymous grass
		const min = pl.tags.name && k !== 'grass' ? c.minArea.green * 0.5 : c.minArea.green;
		if (Math.abs(ringArea(pl.rings[0])) < min) continue;
		const p = finishPoly(pl.rings, c.tol.green, min);
		if (p) green.push({ k, ...(pl.tags.name && k !== 'grass' ? { n: pl.tags.name } : {}), p });
	}

	// ---- roads and rail ----
	const segs: Seg[] = [];
	const minorAt = toMetres(t, c.minor.lat, c.minor.lon);
	for (const e of raw.roads) {
		if (e.type !== 'way' || !e.geometry || !e.tags) continue;
		const tg = e.tags;
		const cls = tg.highway ?? tg.railway;
		if (!(cls in RANK)) continue;
		const pts = toP(e.geometry);
		if (pts.length < 2) continue;
		if (cls === 'secondary' && !pts.some((p) => Math.hypot(p[0] - minorAt.e, p[1] - minorAt.n) < c.minor.r)) continue;
		if (!pts.some(inRect)) continue;
		const f = (tg.bridge && tg.bridge !== 'no' ? BRIDGE : 0) | (tg.tunnel && tg.tunnel !== 'no' ? TUNNEL : 0);
		segs.push({ pts, flags: pts.slice(1).map(() => f), cls, name: tg.name, ref: tg.ref });
	}
	const grid = new SegGrid(150);
	const railGrid = new SegGrid(150);
	// named bridges (Third Mainland, Eko, Carter, Tower Bridge...), to name the decks of the merged roads
	const namedBridges = raw.roads
		.filter((e): e is OsmWay => e.type === 'way' && !!e.geometry && !!e.tags?.bridge && e.tags.bridge !== 'no' && !!(e.tags['bridge:name'] ?? e.tags.name))
		.map((e) => ({ name: e.tags!['bridge:name'] ?? e.tags!.name!, pts: toP(e.geometry!) }))
		.filter((bw) => /bridge|flyover|overpass|viaduct|causeway|link/i.test(bw.name));
	const spanName = (pts: P[], a: number, z: number) => {
		const span = pts.slice(a, z + 1);
		const mid = densify(span, 20)[Math.floor(densify(span, 20).length / 2)];
		let best = '', bd = 60 * 60;
		for (const bw of namedBridges) for (let i = 0; i + 1 < bw.pts.length; i++) {
			const d = segDist2(mid, bw.pts[i], bw.pts[i + 1]);
			if (d < bd) { bd = d; best = bw.name; }
		}
		return best;
	};
	const roads: { c: string; n?: string; r?: string; p: number[]; b?: number[]; bn?: string[]; bw?: number[]; t?: number[] }[] = [];
	const rail: { c: string; n?: string; p: number[]; b?: number[]; bw?: number[]; t?: number[] }[] = [];
	for (const group of ['major', 'minor', 'rail'] as const) {
		const chains = chainWays(segs.filter((s) => GROUP(s.cls) === group));
		chains.sort((a, b) => RANK[a.cls] - RANK[b.cls] || lineLength(b.pts) - lineLength(a.pts));
		// parallel tracks of one line (and four-track main lines) are one line on a map this size
		const kept = group === 'rail' ? dedupe(chains, 60, 400, railGrid) : dedupe(chains, 70, 250, grid);
		for (const ch of kept) {
			const tol = group === 'rail' ? c.tol.rail : group === 'major' ? c.tol.major : c.tol.minor;
			for (const pc of finishLine(ch, tol, rect, group === 'rail' ? c.minRoad * 2 : c.minRoad)) {
				const b = spans(pc.flags, BRIDGE), tn = spans(pc.flags, TUNNEL);
				const bn = group === 'rail' ? [] : b.filter((_, i) => i % 2 === 0).map((a, i) => spanName(pc.pts, a, b[i * 2 + 1]));
				// which decks really cross water (the rest are flyovers and interchanges over land, or decks that only
				// touch a shore): see deckCrossesWater
				const bw = b.filter((_, i) => i % 2 === 0).map((a, i) => (deckCrossesWater(pc.pts, a, b[i * 2 + 1], (q) => waterAreas.some((rs) => pointInPoly(q, rs))) ? 1 : 0));
				const o = {
					c: ch.cls, ...(ch.name ? { n: ch.name } : {}), p: encPts(pc.pts),
					...(b.length ? { b } : {}), ...(bn.some(Boolean) ? { bn } : {}), ...(bw.some(Boolean) ? { bw } : {}), ...(tn.length ? { t: tn } : {})
				};
				if (group === 'rail') rail.push(o);
				else roads.push({ ...o, ...(ch.ref ? { r: ch.ref } : {}) });
			}
		}
	}

	// ---- airports ----
	const ap = polygons(raw.aero, toP, (tg) => tg.aeroway === 'aerodrome');
	const runways = raw.aero.filter((e): e is OsmWay => e.type === 'way' && e.tags?.aeroway === 'runway' && !!e.geometry).map((e) => ({ pts: toP(e.geometry!), w: Number.parseFloat(e.tags?.width ?? '') || 45 }));
	const airports: { n: string; iata?: string; p: number[][]; rw: { w: number; p: number[] }[] }[] = [];
	for (const pl of ap.polys) {
		if (Math.abs(ringArea(pl.rings[0])) < 300_000) continue; // airstrips and heliports
		const p = finishPoly([pl.rings[0]], 30, 10_000);
		if (!p) continue;
		const rw = runways.filter((r) => pointInPoly(r.pts[0], [pl.rings[0]]) || pointInPoly(r.pts[r.pts.length - 1], [pl.rings[0]]));
		airports.push({
			n: pl.tags.name ?? 'Airport',
			...(pl.tags.iata ? { iata: pl.tags.iata } : {}),
			p,
			rw: rw.flatMap((r) => clipLine(simplifyLine(r.pts, 10), rect).map((pc) => ({ w: Math.round(r.w), p: encPts(pc.pts) })))
		});
	}

	// ---- locality labels ----
	const places: { t: string; k: string; p: number[] }[] = [];
	const seenNames = new Set<string>();
	for (const e of raw.places) {
		const tg = e.tags ?? {};
		const ll = e.type === 'node' ? { lat: e.lat, lon: e.lon } : (e as OsmWay).center;
		if (!ll || !tg.name) continue;
		const [p] = toP([ll]);
		if (!inRect(p)) continue;
		const kind = tg.place;
		const k = `${tg.name}|${kind}`;
		if (seenNames.has(k)) continue;
		seenNames.add(k);
		places.push({ t: tg['name:en'] ?? tg.name, k: kind, p: [Math.round(p[0] / Q), Math.round(p[1] / Q)] });
	}
	const PR: Record<string, number> = { city: 0, town: 1, island: 2, suburb: 3, quarter: 4, village: 5, neighbourhood: 6 };
	places.sort((a, b) => (PR[a.k] ?? 9) - (PR[b.k] ?? 9));
	// a map this size has room for a couple of hundred names at most
	if (places.length > c.maxLabels) places.length = c.maxLabels;

	return {
		data: {
			v: 1,
			city,
			name: c.name,
			attribution: '© OpenStreetMap contributors',
			licence: 'Derived from OpenStreetMap data, available under the Open Database License (ODbL 1.0): https://www.openstreetmap.org/copyright',
			fetched,
			bbox: c.bbox,
			q: Q,
			rect: [Math.round(rect.x0), Math.round(rect.y0), Math.round(rect.x1), Math.round(rect.y1)],
			transform: c.transform,
			water,
			rivers,
			green,
			roads,
			rail,
			airports,
			places
		},
		warnings
	};
}
