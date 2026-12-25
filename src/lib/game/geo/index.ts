/**
 * Real-world geography for the game: the world map (Natural Earth, public domain) and the six
 * cities (OpenStreetMap, ODbL), built by scripts/geo/build.ts. See docs/MAPS.md.
 *
 * City data is stored in local metres around each city's origin and projected here into the
 * game's map units (the 360×300 box of places.ts / map.ts, y down) with the city's transform,
 * which a caller may override. Anything drawn from city data must show OSM_ATTRIBUTION.
 *
 *   const geo = await loadCity('lagos');          // lazy chunk, 25–110 KB
 *   geo.water / geo.roads / geo.green ...         // map units
 *   venuePoint('lagos', 'ekoHotel')               // real spot of a place, in map units
 *   const world = await loadWorld('light');       // countries as [lon, lat] rings
 */
import type { City } from '../types';
import { metresToMap, project, SLAB_BOX, type GeoTransform, type MapPt } from './transform';
import { CITY_BBOX, CITY_NAMES, CITY_TRANSFORMS } from './cities';
import { lonStep, unwrapRing, type LonLat } from './sphere';
import venuesData from './venues.json';
import landmarksData from './landmarks.json';

export * from './transform';
export * from './sphere';
export { CITY_BBOX, CITY_NAMES, CITY_TRANSFORMS };

/** must be visible wherever city geometry (OSM-derived) is drawn */
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors';
export const NE_ATTRIBUTION = 'Natural Earth';

/** the slab city3d builds on (±35 × ±30 world units), in map units; the city data covers exactly this */
export const SLAB_MAP = SLAB_BOX;
/** map units → city3d world units (x, z), same as city3d's toWorld */
export const mapToWorld = (p: MapPt) => ({ x: (p.x - 180) / 6, z: (p.y - 150) / 6 });

// ---------------- raw file shapes ----------------

export type WaterKind = 'sea' | 'lagoon' | 'lake' | 'river' | 'reservoir' | 'basin' | 'dock' | 'water';
export type GreenKind = 'park' | 'golf' | 'reserve' | 'wood' | 'wetland' | 'grass';
export type RoadClass = 'motorway' | 'trunk' | 'primary' | 'secondary';
export type RailClass = 'rail' | 'light_rail';

export interface CityRaw {
	v: 1;
	city: City;
	name: string;
	attribution: string;
	licence: string;
	fetched: string | null;
	bbox: [number, number, number, number];
	/** metres per stored integer */
	q: number;
	/** the data box in local metres: [west, south, east, north] */
	rect: [number, number, number, number];
	transform: GeoTransform;
	water: { k: WaterKind; n?: string; p: number[][] }[];
	rivers: { k: 'river' | 'canal' | 'stream'; n?: string; a?: 1; p: number[] }[];
	green: { k: GreenKind; n?: string; p: number[][] }[];
	/** b / t: bridge and tunnel vertex ranges as flat [from, to, from, to...]; bn: the bridges' names ('' if unnamed); bw: 1 where the deck crosses water */
	roads: { c: RoadClass; n?: string; r?: string; p: number[]; b?: number[]; bn?: string[]; bw?: number[]; t?: number[] }[];
	rail: { c: RailClass; n?: string; p: number[]; b?: number[]; bw?: number[]; t?: number[] }[];
	airports: { n: string; iata?: string; p: number[][]; rw: { w: number; p: number[] }[] }[];
	places: { t: string; k: string; p: [number, number] }[];
}

// ---------------- decoded city ----------------

/** a filled area: rings[0] is the outline, the rest are holes (islands in a lagoon...). Use even-odd. */
export interface GeoArea<K extends string> {
	kind: K;
	name?: string;
	rings: MapPt[][];
}
/** a stretch of a polyline: every segment from pts[from] to pts[to] (a bridge deck, a tunnel) */
export interface Span {
	from: number;
	to: number;
	/** the bridge's own name, when OSM has one (Third Mainland Bridge, Tower Bridge...) */
	name?: string;
	/** a bridge that crosses water (the others are flyovers over land) */
	overWater?: boolean;
}
export interface GeoRoad {
	cls: RoadClass;
	/** motorway, trunk or primary */
	major: boolean;
	name?: string;
	/** route number (A2, I 10...) */
	ref?: string;
	pts: MapPt[];
	/** bridge decks (flyovers too; spans under 80 m are left out) */
	bridges: Span[];
	/** tunnels (usually not drawn) */
	tunnels: Span[];
}
export interface GeoRail {
	cls: RailClass;
	name?: string;
	pts: MapPt[];
	bridges: Span[];
	tunnels: Span[];
}
export interface GeoRiver {
	kind: 'river' | 'canal' | 'stream';
	name?: string;
	/** the river is (mostly) drawn as a water area already; the line is its centre */
	hasArea: boolean;
	pts: MapPt[];
}
export interface GeoAirport {
	name: string;
	iata?: string;
	rings: MapPt[][];
	/** runway centre lines; width in map units */
	runways: { width: number; pts: MapPt[] }[];
}
export interface GeoLabel extends MapPt {
	name: string;
	/** OSM place kind: city, town, island, suburb, quarter, village, neighbourhood */
	kind: string;
}
export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

export interface CityGeo {
	city: City;
	name: string;
	attribution: string;
	licence: string;
	/** OSM snapshot time of the source data */
	fetched: string | null;
	transform: GeoTransform;
	/** metres per map unit at the centre */
	mPerUnit: number;
	/** the data box in map units (the slab, with the default transform) */
	bounds: Bounds;
	/** biggest first */
	water: GeoArea<WaterKind>[];
	rivers: GeoRiver[];
	green: GeoArea<GreenKind>[];
	/** most important first (motorways, then trunks...) */
	roads: GeoRoad[];
	rail: GeoRail[];
	airports: GeoAirport[];
	/** locality names, most important first */
	labels: GeoLabel[];
}

export interface DecodeOpts {
	/** override parts of the city's default transform (origin, scale, centre); the data only covers the default slab box */
	transform?: Partial<GeoTransform>;
	/** clip everything to this box in map units (e.g. SLAB_MAP); default: no extra clipping */
	clip?: Bounds;
}

function pairs(flat: number[], q: number): [number, number][] {
	const out: [number, number][] = [];
	let x = 0, y = 0;
	for (let i = 0; i + 1 < flat.length; i += 2) {
		x += flat[i];
		y += flat[i + 1];
		out.push([x * q, y * q]);
	}
	return out;
}

/** Sutherland–Hodgman against a box (fine for filling; concave shapes keep edges along the box) */
export function clipRingToBox(ring: MapPt[], b: Bounds): MapPt[] {
	const edges: [(p: MapPt) => boolean, (a: MapPt, c: MapPt) => MapPt][] = [
		[(p) => p.x >= b.minX, (a, c) => ({ x: b.minX, y: a.y + ((c.y - a.y) * (b.minX - a.x)) / (c.x - a.x) })],
		[(p) => p.x <= b.maxX, (a, c) => ({ x: b.maxX, y: a.y + ((c.y - a.y) * (b.maxX - a.x)) / (c.x - a.x) })],
		[(p) => p.y >= b.minY, (a, c) => ({ x: a.x + ((c.x - a.x) * (b.minY - a.y)) / (c.y - a.y), y: b.minY })],
		[(p) => p.y <= b.maxY, (a, c) => ({ x: a.x + ((c.x - a.x) * (b.maxY - a.y)) / (c.y - a.y), y: b.maxY })]
	];
	let out = ring;
	for (const [inside, cut] of edges) {
		const src = out;
		out = [];
		for (let i = 0; i < src.length; i++) {
			const a = src[(i + src.length - 1) % src.length], c = src[i];
			if (inside(c)) {
				if (!inside(a)) out.push(cut(a, c));
				out.push(c);
			} else if (inside(a)) out.push(cut(a, c));
		}
		if (!out.length) break;
	}
	return out;
}

/** clips a polyline to a box; pieces keep the spans (bridges...) remapped onto them */
export function clipLineToBox(pts: MapPt[], b: Bounds, ranges: Span[][] = []): { pts: MapPt[]; ranges: Span[][] }[] {
	const out: { pts: MapPt[]; src: number[] }[] = [];
	let cur: { pts: MapPt[]; src: number[] } | null = null;
	for (let i = 0; i + 1 < pts.length; i++) {
		const a = pts[i], c = pts[i + 1];
		const dx = c.x - a.x, dy = c.y - a.y;
		let t0 = 0, t1 = 1, ok = true;
		const p = [-dx, dx, -dy, dy], q = [a.x - b.minX, b.maxX - a.x, a.y - b.minY, b.maxY - a.y];
		for (let k = 0; k < 4 && ok; k++) {
			if (p[k] === 0) ok = q[k] >= 0;
			else {
				const r = q[k] / p[k];
				if (p[k] < 0) { if (r > t1) ok = false; else if (r > t0) t0 = r; }
				else if (r < t0) ok = false;
				else if (r < t1) t1 = r;
			}
		}
		if (!ok) { cur = null; continue; }
		if (!cur || t0 > 0) {
			cur = { pts: [{ x: a.x + dx * t0, y: a.y + dy * t0 }], src: [i + t0] };
			out.push(cur);
		}
		cur.pts.push({ x: a.x + dx * t1, y: a.y + dy * t1 });
		cur.src.push(i + t1);
		if (t1 < 1) cur = null;
	}
	return out
		.filter((s) => s.pts.length >= 2)
		.map((s) => ({
			pts: s.pts,
			ranges: ranges.map((rs) =>
				rs.flatMap((r) => {
					// segment k of the piece lies in source segment floor(src[k])
					let a = -1, z = -1;
					for (let k = 0; k + 1 < s.pts.length; k++) {
						const seg = Math.floor(s.src[k]);
						if (seg >= r.from && seg < r.to) { if (a < 0) a = k; z = k + 1; }
					}
					return a >= 0 ? [{ ...r, from: a, to: z }] : [];
				})
			)
		}));
}

const toSpans = (flat?: number[], names?: string[], wet?: number[]): Span[] => {
	const out: Span[] = [];
	for (let i = 0; flat && i + 1 < flat.length; i += 2) {
		const name = names?.[i / 2];
		out.push({ from: flat[i], to: flat[i + 1], ...(name ? { name } : {}), ...(wet?.[i / 2] ? { overWater: true } : {}) });
	}
	return out;
};

/** even-odd point in area (outline plus holes) */
export function inArea(p: MapPt, rings: MapPt[][]): boolean {
	let inside = false;
	for (const r of rings) {
		for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
			const a = r[i], b = r[j];
			if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
		}
	}
	return inside;
}

/** Decodes a city file into map units. Pure; works anywhere (scripts can pass a JSON.parse'd file). */
export function decodeCity(raw: CityRaw, opts: DecodeOpts = {}): CityGeo {
	const t: GeoTransform = { ...raw.transform, ...opts.transform };
	const q = raw.q;
	const M = ([e, n]: [number, number]) => metresToMap(t, e, n);
	const line = (flat: number[]) => pairs(flat, q).map(M);
	const ring = (flat: number[]) => pairs(flat, q).map(M);
	const box = opts.clip;
	const area = <K extends string>(a: { k: K; n?: string; p: number[][] }): GeoArea<K> | null => {
		let rings = a.p.map(ring);
		if (box) {
			rings = rings.map((r) => clipRingToBox(r, box)).filter((r, i) => r.length >= 3 || i > 0);
			if (!rings.length || rings[0].length < 3) return null;
			rings = rings.filter((r) => r.length >= 3);
		}
		return { kind: a.k, ...(a.n ? { name: a.n } : {}), rings };
	};
	const lines = <T>(pts: MapPt[], rs: Span[][], make: (pts: MapPt[], rs: Span[][]) => T): T[] =>
		box ? clipLineToBox(pts, box, rs).map((pc) => make(pc.pts, pc.ranges)) : [make(pts, rs)];

	const [w, s, e, n] = raw.rect;
	const sw = M([w, s]), ne = M([e, n]);
	let bounds: Bounds = { minX: sw.x, maxX: ne.x, minY: ne.y, maxY: sw.y };
	if (box) bounds = { minX: Math.max(bounds.minX, box.minX), maxX: Math.min(bounds.maxX, box.maxX), minY: Math.max(bounds.minY, box.minY), maxY: Math.min(bounds.maxY, box.maxY) };

	return {
		city: raw.city,
		name: raw.name,
		attribution: raw.attribution,
		licence: raw.licence,
		fetched: raw.fetched,
		transform: t,
		mPerUnit: t.mPerUnit,
		bounds,
		water: raw.water.map(area).filter((a): a is GeoArea<WaterKind> => !!a),
		green: raw.green.map(area).filter((a): a is GeoArea<GreenKind> => !!a),
		rivers: raw.rivers.flatMap((r) => lines(line(r.p), [], (pts) => ({ kind: r.k, ...(r.n ? { name: r.n } : {}), hasArea: !!r.a, pts }))),
		roads: raw.roads.flatMap((r) =>
			lines(line(r.p), [toSpans(r.b, r.bn, r.bw), toSpans(r.t)], (pts, [bridges, tunnels]) => ({
				cls: r.c, major: r.c !== 'secondary', ...(r.n ? { name: r.n } : {}), ...(r.r ? { ref: r.r } : {}), pts, bridges, tunnels
			}))
		),
		rail: raw.rail.flatMap((r) => lines(line(r.p), [toSpans(r.b, undefined, r.bw), toSpans(r.t)], (pts, [bridges, tunnels]) => ({ cls: r.c, ...(r.n ? { name: r.n } : {}), pts, bridges, tunnels }))),
		airports: raw.airports.map((a) => ({
			name: a.n,
			...(a.iata ? { iata: a.iata } : {}),
			rings: a.p.map(ring),
			runways: a.rw.map((r) => ({ width: r.w / t.mPerUnit, pts: line(r.p) }))
		})),
		labels: raw.places
			.map((p) => ({ name: p.t, kind: p.k, ...M([p.p[0] * q, p.p[1] * q]) }))
			.filter((p) => !box || (p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY))
	};
}

/** is a map point on water (sea, lagoon, lake, river area...)? */
export const isWater = (geo: CityGeo, p: MapPt) => geo.water.some((a) => inArea(p, a.rings));

// The city and world files are plain JSON assets (a build emits them as _app/immutable/assets/<name>.<hash>.json),
// fetched only when loadCity / loadWorld asks. Only their URLs are in the bundle. As assets they keep their
// names, so the service worker can leave them out of its install-time precache and cache them as they are
// used (it precaches world-light only); and JSON.parse reads them faster than a big JS object literal.
let FILES: Record<string, string> = {};
try {
	FILES = import.meta.glob(['./*.json', '!./venues.json', '!./landmarks.json'], { query: '?url', import: 'default', eager: true });
} catch {
	// not under Vite (tsx scripts): read the JSON yourself and call decodeCity / decodeWorld
}

const rawCache = new Map<string, Promise<unknown>>();
function rawFile(name: string): Promise<unknown> {
	const url = FILES[`./${name}.json`];
	if (!url) return Promise.reject(new Error(`geo: no data file ${name}.json (run pnpm tsx scripts/geo/build.ts)`));
	if (!rawCache.has(name)) {
		const p = fetch(url).then((r) => {
			if (!r.ok) throw new Error(`geo: ${name}.json: HTTP ${r.status}`);
			return r.json() as Promise<unknown>;
		});
		// offline or a failed download: the next call tries again
		p.catch(() => rawCache.delete(name));
		rawCache.set(name, p);
	}
	return rawCache.get(name)!;
}

/** the raw file for a city (cached); decode it with decodeCity */
export const loadCityRaw = (city: City) => rawFile(city) as Promise<CityRaw>;

/** a city's real geography in map units (lazy-loaded, 25–110 KB) */
export async function loadCity(city: City, opts?: DecodeOpts): Promise<CityGeo> {
	return decodeCity(await loadCityRaw(city), opts);
}

// ---------------- landmarks ----------------

/** a city's signature structure (not a place you can visit), at the OSM feature's spot (scripts/geo/landmarks.ts) */
export interface GeoLandmark {
	kind: 'cnTower' | 'towerBridge' | 'asoRock';
	name: string;
	lat: number;
	lon: number;
	/** the OSM feature (type/id) and its name there */
	osm: string;
	osmName: string;
}
const LANDMARK_FILE = landmarksData as unknown as Partial<Record<City, GeoLandmark[]>>;
/** the landmarks of a city (© OpenStreetMap contributors, ODbL) */
export const landmarksOf = (city: City): GeoLandmark[] => LANDMARK_FILE[city] ?? [];

// ---------------- venues ----------------

export interface Venue {
	lat: number;
	lon: number;
	/** 'osm': the real feature in OpenStreetMap; 'chosen': a hand-picked spot (fictional or generic places) */
	source: 'osm' | 'chosen';
	note: string;
	/** the OSM feature (type/id) the coordinate came from, and its name there */
	osm?: string;
	osmName?: string;
}

export const VENUES = venuesData as unknown as Record<City, Record<string, Venue>>;

/** the real location of a place (by places.ts id) */
export const venue = (city: City, id: string): Venue | undefined => VENUES[city]?.[id];

/** where a place really is, in map units, with the city's default transform (or one you pass) */
export function venuePoint(city: City, id: string, t?: GeoTransform): MapPt | undefined {
	const v = venue(city, id);
	const tr = t ?? CITY_TRANSFORMS[city];
	return v && tr ? project(tr, v.lat, v.lon) : undefined;
}

/**
 * The places of a city as game spots: each starts at its real location, places beyond the
 * slab are pulled in to its edge along their bearing (offMap, with the real distance), then
 * pins closer than `minGap` map units are nudged apart and any that end up in water step
 * onto the nearest dry ground. `x, y` is the game spot, `trueX, trueY` the real one.
 */
export function spreadVenues(geo: CityGeo, opts: { minGap?: number; ids?: string[]; iterations?: number; margin?: number } = {}) {
	const gap = opts.minGap ?? 18;
	const margin = opts.margin ?? 10;
	const all = VENUES[geo.city] ?? {};
	const ids = (opts.ids ?? Object.keys(all)).filter((id) => all[id]);
	const b = { minX: geo.bounds.minX + margin, maxX: geo.bounds.maxX - margin, minY: geo.bounds.minY + margin, maxY: geo.bounds.maxY - margin };
	const t = geo.transform;
	const slab = geo.bounds;
	const pts = ids.map((id) => {
		const p = project(t, all[id].lat, all[id].lon);
		const out = p.x < slab.minX || p.x > slab.maxX || p.y < slab.minY || p.y > slab.maxY;
		let x = p.x, y = p.y;
		if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) {
			// along the bearing from the centre until the edge
			const dx = p.x - t.cx, dy = p.y - t.cy;
			const k = Math.min(dx > 0 ? (b.maxX - t.cx) / dx : dx < 0 ? (b.minX - t.cx) / dx : Infinity, dy > 0 ? (b.maxY - t.cy) / dy : dy < 0 ? (b.minY - t.cy) / dy : Infinity);
			x = t.cx + dx * k;
			y = t.cy + dy * k;
		}
		return { id, x, y, trueX: p.x, trueY: p.y, offMap: out, km: out ? (Math.hypot(p.x - t.cx, p.y - t.cy) * t.mPerUnit) / 1000 : 0 };
	});
	const dry = (p: MapPt) => !isWater(geo, p);
	const inBox = (c: MapPt) => c.x >= b.minX && c.x <= b.maxX && c.y >= b.minY && c.y <= b.maxY;
	/** onto the nearest dry ground inside the box; true if it had to move */
	const ashore = (p: MapPt) => {
		if (dry(p)) return false;
		for (let r = 1; r < 80; r++) {
			for (let k = 0; k < 16; k++) {
				const a = (k / 16) * Math.PI * 2;
				const c = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
				if (dry(c) && inBox(c)) { p.x = c.x; p.y = c.y; return true; }
			}
		}
		return false;
	};
	for (let it = 0; it < (opts.iterations ?? 300); it++) {
		let moved = false;
		for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
			const a = pts[i], c = pts[j];
			let dx = c.x - a.x, dy = c.y - a.y;
			let d = Math.hypot(dx, dy);
			if (d >= gap) continue;
			if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
			const push = (gap - d) / 2 + 0.01;
			a.x -= (dx / d) * push; a.y -= (dy / d) * push;
			c.x += (dx / d) * push; c.y += (dy / d) * push;
			moved = true;
		}
		for (const p of pts) {
			p.x = Math.min(b.maxX, Math.max(b.minX, p.x));
			p.y = Math.min(b.maxY, Math.max(b.minY, p.y));
			if (ashore(p)) moved = true;
		}
		if (!moved) break;
	}
	// crowded islands may never settle: whatever happened, nobody ends up in the water
	for (const p of pts) ashore(p);
	const r1 = (v: number) => Math.round(v * 10) / 10;
	return pts.map((p) => ({ id: p.id, x: r1(p.x), y: r1(p.y), trueX: r1(p.trueX), trueY: r1(p.trueY), moved: r1(Math.hypot(p.x - p.trueX, p.y - p.trueY)), offMap: p.offMap, km: r1(p.km) }));
}

// ---------------- world ----------------

export interface WorldRaw {
	v: 1;
	source: string;
	/** integer steps per degree */
	q: number;
	arcs: number[][];
	cut: number[];
	countries: { a2: string; a3: string; n: number; name: string; custom?: true; lab: LonLat; bb: [number, number, number, number]; p: number[][][] }[];
	land: number[][][];
	cities: Record<City, { lat: number; lon: number; country: string; name: string }>;
}

export interface Country {
	/** ISO 3166-1 alpha-2 / alpha-3 / numeric (a few Natural Earth units without ISO codes have X.. codes and custom: true) */
	a2: string;
	a3: string;
	numeric: number;
	name: string;
	custom?: true;
	/** a good spot for the name, inside the largest polygon */
	label: LonLat;
	/** [west, south, east, north]; east can pass 180 for a country across the antimeridian (Russia, Fiji) */
	bbox: [number, number, number, number];
	/** polygons; each is rings (outline first, then holes), each ring [lon, lat] points (not closed),
	 *  longitudes continuous (see unwrapRing: may pass ±180) */
	polygons: LonLat[][][];
}

export interface WorldGeo {
	source: string;
	countries: Country[];
	byA2: Record<string, Country>;
	/** merged land polygons (continents and islands) */
	land: LonLat[][][];
	/** every shared arc once, for stroking: coastlines, borders between two countries, and map-edge cuts (skip those); longitudes continuous */
	lines: { kind: 'coast' | 'border' | 'cut'; pts: LonLat[] }[];
	cities: WorldRaw['cities'];
}

/** a polyline with continuous longitudes (no jump across the antimeridian) */
const unwrapLine = (pts: LonLat[]): LonLat[] => {
	const out: LonLat[] = pts.length ? [pts[0]] : [];
	for (let i = 1; i < pts.length; i++) out.push([out[i - 1][0] + lonStep(pts[i - 1], pts[i]), pts[i][1]]);
	return out;
};

export function decodeWorld(raw: WorldRaw): WorldGeo {
	const arcs: LonLat[][] = raw.arcs.map((a) => {
		const out: LonLat[] = [];
		let x = 0, y = 0;
		for (let i = 0; i + 1 < a.length; i += 2) {
			x += a[i];
			y += a[i + 1];
			out.push([x / raw.q, y / raw.q]);
		}
		return out;
	});
	const ringOf = (refs: number[]) => {
		const out: LonLat[] = [];
		for (const ref of refs) {
			const a = ref < 0 ? arcs[~ref].slice().reverse() : arcs[ref];
			for (let i = out.length ? 1 : 0; i < a.length; i++) out.push(a[i]);
		}
		if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
		return unwrapRing(out);
	};
	const uses = new Map<number, number>();
	for (const c of raw.countries) for (const p of c.p) for (const r of p) for (const ref of r) { const i = ref < 0 ? ~ref : ref; uses.set(i, (uses.get(i) ?? 0) + 1); }
	const cut = new Set(raw.cut);
	const countries: Country[] = raw.countries.map((c) => ({
		a2: c.a2, a3: c.a3, numeric: c.n, name: c.name, ...(c.custom ? { custom: true as const } : {}),
		label: c.lab, bbox: c.bb,
		polygons: c.p.map((p) => p.map(ringOf))
	}));
	return {
		source: raw.source,
		countries,
		byA2: Object.fromEntries(countries.map((c) => [c.a2, c])),
		land: raw.land.map((p) => p.map(ringOf)),
		lines: arcs.map((pts, i) => ({ kind: cut.has(i) ? 'cut' : (uses.get(i) ?? 0) >= 2 ? 'border' : 'coast', pts: unwrapLine(pts) })),
		cities: raw.cities
	};
}

/** the world map: 'light' (Natural Earth 1:110m, ~65 KB) or 'detailed' (1:50m, ~240 KB) */
export async function loadWorld(detail: 'light' | 'detailed' = 'light'): Promise<WorldGeo> {
	return decodeWorld((await rawFile(detail === 'light' ? 'world-light' : 'world')) as WorldRaw);
}

