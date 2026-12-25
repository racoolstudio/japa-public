/**
 * The city maps, on real geography. Water, rivers, parks, roads, railways, airports and district
 * names come from OpenStreetMap through src/lib/game/geo (built by scripts/geo, see docs/MAPS.md);
 * this file picks what the low-poly city draws and simplifies it. Everything is in map units: the
 * 360×300 box of places.ts, x east, y SOUTH, the slab reaching x -30..390, y -30..330
 * (city3d.ts turns that into world units).
 *
 * The data is © OpenStreetMap contributors (ODbL): anything that draws a CityMap must show
 * OSM_ATTRIBUTION, linked to OSM_COPYRIGHT_URL.
 */
import type { City } from './types';
import { PLACES } from './places';
import { AREAS } from './property.ts';
import { SLAB_BOX } from './geo/transform.ts';
import {
	inArea, landmarksOf, loadCity, OSM_ATTRIBUTION, project, SLAB_MAP, spreadVenues,
	type CityGeo, type GreenKind, type MapPt, type RailClass, type RoadClass, type Span, type WaterKind
} from './geo/index.ts';

export { OSM_ATTRIBUTION };
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';

export interface Pin {
	key: string;
	name: string;
	emoji: string;
	x: number;
	y: number;
}

/** a filled area: rings[0] the outline, the rest holes (islands); even-odd */
export interface MapArea<K extends string = string> {
	kind: K;
	name?: string;
	rings: MapPt[][];
}
export interface MapRoad {
	kind: 'road' | 'rail';
	cls: RoadClass | RailClass;
	name?: string;
	ref?: string;
	pts: MapPt[];
	/** stretches drawn as raised decks: OSM bridges over water, and long named bridges */
	decks: Span[];
}
/** a river or bayou that OSM only has as a line: drawn as a ribbon of water */
export interface MapRiver {
	name?: string;
	pts: MapPt[];
	/** map units */
	width: number;
}
export interface MapAirport {
	name: string;
	iata?: string;
	rings: MapPt[][];
	/** runway centre lines; width in map units */
	runways: { width: number; pts: MapPt[] }[];
}
export interface MapLabel {
	text: string;
	x: number;
	y: number;
	/** 1 = the normal district size */
	size?: number;
	water?: boolean;
}
/** a city's signature structure (not a place you can visit): drawn so the city reads at a glance */
export type LandmarkKind = 'cnTower' | 'towerBridge' | 'asoRock';
export interface MapLandmark { kind: LandmarkKind; name: string; x: number; y: number }
/**
 * Where the landmarks really stand: the OpenStreetMap features themselves (Aso Rock's peak, Tower Bridge's
 * man_made=bridge outline, the CN Tower's man_made=tower), from geo/landmarks.json (scripts/geo/landmarks.ts).
 */
const LANDMARKS = (city: City): { kind: LandmarkKind; name: string; lat: number; lon: number }[] => landmarksOf(city);

/** where a place stands in the game: its real spot, spread from its neighbours and pulled onto the slab */
export interface PlaceSpot {
	x: number;
	y: number;
	/** the real location (may be off the slab) */
	trueX: number;
	trueY: number;
	/** really beyond the slab: the pin stands at the edge, `km` from the centre */
	offMap: boolean;
	km: number;
}
export interface CityMap {
	city: City;
	name: string;
	attribution: string;
	licence: string;
	/** OSM snapshot time */
	fetched: string | null;
	mPerUnit: number;
	water: MapArea<WaterKind>[];
	rivers: MapRiver[];
	green: MapArea<GreenKind>[];
	/** roads first (most important first), then railways */
	roads: MapRoad[];
	airports: MapAirport[];
	labels: MapLabel[];
	/** every place of the city that has a real location (venues.json), by place id */
	spots: Record<string, PlaceSpot>;
	/** the city's signature structures, at their real spot */
	landmarks: MapLandmark[];
	/**
	 * Japa Houses (PROPERTY-SPEC §5.2): where each AREAS key's house pins stand, by area key. The OSM locality label of
	 * that name, else the city's place (Kubwa: the Abuja home place; GRA: the PH tech hub), clamped to the slab.
	 */
	areas?: Record<string, MapPt>;
}

/**
 * What each city draws as roads. The full network is far too dense for buildings to fit between
 * at this scale, so the bigger cities keep only their big roads: London its A-road trunk network,
 * Toronto and Houston their freeways and main arterials.
 */
const ROADS: Record<City, RoadClass[]> = {
	lagos: ['motorway', 'trunk', 'primary'],
	abuja: ['motorway', 'trunk', 'primary', 'secondary'],
	ph: ['motorway', 'trunk', 'primary', 'secondary'],
	london: ['motorway', 'trunk'],
	toronto: ['motorway', 'trunk', 'primary'],
	houston: ['motorway', 'trunk', 'primary']
};
/** railway length kept per city (map units, longest lines first) */
const RAIL_BUDGET: Record<City, number> = { lagos: 600, abuja: 400, ph: 400, london: 1300, toronto: 1100, houston: 900 };
/** river lines (not already drawn as water areas) worth a ribbon */
const RIVER_OK: Record<City, (name: string | undefined, len: number) => boolean> = {
	lagos: () => false,
	abuja: (n, l) => l >= 60,
	ph: (n, l) => l >= 60,
	london: (n, l) => !!n && l >= 18 && !/fleet|tunnel/i.test(n),
	toronto: (n, l) => !!n && l >= 18 && /humber|don river|etobicoke|mimico|rouge|highland|credit/i.test(n),
	houston: (n, l) => !!n && l >= 18 && /bayou$/i.test(n) && !/^old /i.test(n)
};
const RIVER_W: Record<City, number> = { lagos: 2.4, abuja: 2.2, ph: 2.4, london: 2.2, toronto: 2.3, houston: 2.6 };
/**
 * Rivers OSM draws as areas that must never break up at this scale: their centre line is drawn too,
 * at least this wide (map units). The Thames is narrower than a road here without it.
 */
const MAIN_RIVERS: Record<City, [RegExp, number][]> = {
	lagos: [],
	abuja: [],
	ph: [[/^New Calabar River$/, 3]],
	london: [[/^River Thames$/, 4.6]],
	toronto: [],
	houston: [[/^Brazos River$/, 3]]
};

/** district names on the ground: [shown text, OSM place name(s) to look for] */
const LABELS: Record<City, [string, string[]][]> = {
	lagos: [['Ikeja', ['Ikeja']], ['Surulere', ['Surulere']], ['Yaba', ['Yaba']], ['Lagos Island', ['Lagos Island']], ['Ikoyi', ['Ikoyi']], ['Victoria Island', ['Victoria Island']], ['Lekki', ['Lekki Phase I', 'Lekki']], ['Apapa', ['Apapa']]],
	abuja: [['Maitama', ['Maitama District']], ['Wuse', ['Wuse District']], ['Garki', ['Garki District']], ['Asokoro', ['Asokoro District']], ['Jabi', ['Jabi District']], ['Gwarinpa', ['Gwarinpa']], ['Lugbe', ['CBN Quaters Lugbe Phase 2', 'Lugbe']]],
	ph: [['GRA', ['Old GRA']], ['Rumuola', ['Rumu-Ola']], ['Elekahia', ['Elekahia']], ['Borokiri', ['Borokiri']], ['Choba', ['Choba']], ['Trans Amadi', ['Trans Amadi', 'Rumukalagbor']], ['Eliozu', ['Eliozu']]],
	london: [['The City', ['City of London']], ['Westminster', ['Westminster']], ['Greenwich', ['Greenwich']], ['Lewisham', ['Lewisham']], ['Peckham', ['Peckham']], ['Croydon', ['Croydon']], ['Woolwich', ['Woolwich']], ['East Ham', ['East Ham']]],
	toronto: [['Downtown', ['Toronto']], ['North York', ['North York']], ['Scarborough', ['Scarborough']], ['Etobicoke', ['Etobicoke']], ['Mississauga', ['Mississauga']], ['Brampton', ['Brampton']], ['Vaughan', ['Vaughan']]],
	houston: [['Downtown', ['Houston']], ['Katy', ['Katy']], ['Alief', ['Alief']], ['Sugar Land', ['Sugar Land']], ['Med Center', ['Texas Medical Center']], ['The Heights', ['Houston Heights']], ['Greenspoint', ['Greenspoint']]]
};
/** water names on the ground: [shown text, water area name, or its kind] */
const WATER_LABELS: Record<City, [string, string][]> = {
	lagos: [['Lagos Lagoon', 'Lagos Lagoon'], ['Atlantic Ocean', 'sea']],
	abuja: [['Jabi Lake', 'Jabi Reservoir']],
	ph: [['Bonny River', 'river']],
	london: [['River Thames', 'river']],
	toronto: [['Lake Ontario', 'Lake Ontario']],
	houston: []
};

// ---------------- geometry helpers ----------------

/** Douglas–Peucker: the indices of the points to keep (always the ends and anything in `keep`) */
function dpKeep(pts: MapPt[], tol: number, keep: Set<number> = new Set()): number[] {
	const n = pts.length;
	if (n <= 2) return pts.map((_, i) => i);
	const mark = new Uint8Array(n);
	mark[0] = mark[n - 1] = 1;
	for (const k of keep) if (k >= 0 && k < n) mark[k] = 1;
	const fixed = [...mark.keys()].filter((i) => mark[i]);
	const stack: [number, number][] = [];
	for (let i = 0; i + 1 < fixed.length; i++) stack.push([fixed[i], fixed[i + 1]]);
	while (stack.length) {
		const [a, b] = stack.pop()!;
		if (b - a < 2) continue;
		const ax = pts[a].x, ay = pts[a].y, dx = pts[b].x - ax, dy = pts[b].y - ay;
		const l2 = dx * dx + dy * dy;
		let best = -1, bi = -1;
		for (let i = a + 1; i < b; i++) {
			let t = l2 ? ((pts[i].x - ax) * dx + (pts[i].y - ay) * dy) / l2 : 0;
			t = Math.max(0, Math.min(1, t));
			const d = Math.hypot(ax + dx * t - pts[i].x, ay + dy * t - pts[i].y);
			if (d > best) { best = d; bi = i; }
		}
		if (best > tol) {
			mark[bi] = 1;
			stack.push([a, bi], [bi, b]);
		}
	}
	const out: number[] = [];
	for (let i = 0; i < n; i++) if (mark[i]) out.push(i);
	return out;
}
const simplifyLine = (pts: MapPt[], tol: number) => dpKeep(pts, tol).map((i) => pts[i]);
/** Chaikin corner cutting (ends kept): a creek's zigzag at this scale becomes a gentle meander */
function smoothLine(pts: MapPt[], rounds = 2): MapPt[] {
	let out = pts;
	for (let k = 0; k < rounds && out.length > 2; k++) {
		const next: MapPt[] = [out[0]];
		for (let i = 0; i + 1 < out.length; i++) {
			const a = out[i], b = out[i + 1];
			next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
		}
		next.push(out[out.length - 1]);
		out = next;
	}
	return out;
}
/** a closed ring: split at the farthest point so both halves simplify cleanly */
function simplifyRing(r: MapPt[], tol: number): MapPt[] {
	if (r.length <= 4) return r;
	let far = 0, fd = -1;
	for (let i = 1; i < r.length; i++) { const d = Math.hypot(r[i].x - r[0].x, r[i].y - r[0].y); if (d > fd) { fd = d; far = i; } }
	const a = simplifyLine(r.slice(0, far + 1), tol);
	const b = simplifyLine([...r.slice(far), r[0]], tol);
	return [...a, ...b.slice(1, -1)];
}
export const ringArea = (r: MapPt[]) => {
	let s = 0;
	for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j].x * r[i].y - r[i].x * r[j].y;
	return s / 2;
};
export const lineLength = (pts: MapPt[]) => {
	let s = 0;
	for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
	return s;
};
function segDist(p: MapPt, a: MapPt, b: MapPt) {
	const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
	const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
	return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}
/** a point well inside an area (the grid point farthest from its edges), for a name; null if none fits */
function interiorPoint(rings: MapPt[][], clip = SLAB_MAP, inset = 26): MapPt | null {
	let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
	for (const p of rings[0]) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
	minX = Math.max(minX, clip.minX + inset); maxX = Math.min(maxX, clip.maxX - inset);
	minY = Math.max(minY, clip.minY + inset); maxY = Math.min(maxY, clip.maxY - inset);
	let best: MapPt | null = null, bd = 0;
	const step = Math.max(2, Math.min(maxX - minX, maxY - minY) / 40);
	for (let x = minX; x <= maxX; x += step) for (let y = minY; y <= maxY; y += step) {
		const p = { x, y };
		if (!inArea(p, rings)) continue;
		let d = Infinity;
		for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length && d > bd; j = i++) d = Math.min(d, segDist(p, r[j], r[i]));
		// names read across: favour wide spots (the edge distance counts double sideways)
		if (d > bd) { bd = d; best = p; }
	}
	return best;
}

// ---------------- the city map ----------------

/** Picks and simplifies what the 3D city draws from a city's geography (decoded with clip: SLAB_MAP). */
export function cityMap(geo: CityGeo): CityMap {
	const city = geo.city;
	const TOL = 0.55;
	const area = <K extends string>(a: { kind: K; name?: string; rings: MapPt[][] }, minArea: number): MapArea<K> | null => {
		const rings = a.rings.map((r) => simplifyRing(r, TOL)).filter((r) => r.length >= 3);
		if (!rings.length || Math.abs(ringArea(rings[0])) < minArea) return null;
		return { kind: a.kind, ...(a.name ? { name: a.name } : {}), rings: [rings[0], ...rings.slice(1).filter((r) => Math.abs(ringArea(r)) >= 2)] };
	};
	const water = geo.water.map((w) => area(w, 4)).filter((w): w is MapArea<WaterKind> => !!w);
	const green = geo.green.map((g) => area(g, 45)).filter((g): g is MapArea<GreenKind> => !!g);

	const rivers: MapRiver[] = [];
	for (const r of geo.rivers) {
		const main = MAIN_RIVERS[city].find(([re]) => !!r.name && re.test(r.name));
		if (main) {
			rivers.push({ name: r.name, pts: smoothLine(simplifyLine(r.pts, 1.2)), width: main[1] });
			continue;
		}
		if (r.hasArea || r.kind === 'canal') continue;
		const len = lineLength(r.pts);
		if (!RIVER_OK[city](r.name, len)) continue;
		rivers.push({ ...(r.name ? { name: r.name } : {}), pts: smoothLine(simplifyLine(r.pts, 1.4)), width: RIVER_W[city] });
	}

	/** keeps the span ends through simplification and renumbers them */
	const withSpans = (pts: MapPt[], spans: Span[]) => {
		const keep = new Set<number>();
		for (const s of spans) { keep.add(s.from); keep.add(s.to); }
		const idx = dpKeep(pts, TOL, keep);
		const at = new Map(idx.map((v, i) => [v, i]));
		return { pts: idx.map((i) => pts[i]), spans: spans.map((s) => ({ ...s, from: at.get(s.from)!, to: at.get(s.to)! })).filter((s) => s.to > s.from) };
	};
	// decks only where a bridge really crosses water: flyovers and interchanges stay on the ground (Houston has hundreds)
	const deckWorthy = (_pts: MapPt[], s: Span) => !!s.overWater;
	const roads: MapRoad[] = [];
	const classes = ROADS[city];
	for (const r of geo.roads) {
		if (!classes.includes(r.cls)) continue;
		if (lineLength(r.pts) < 4) continue;
		const s = withSpans(r.pts, r.bridges.filter((b) => deckWorthy(r.pts, b)));
		roads.push({ kind: 'road', cls: r.cls, ...(r.name ? { name: r.name } : {}), ...(r.ref ? { ref: r.ref } : {}), pts: s.pts, decks: s.spans });
	}
	// railways: the longest lines up to the city's budget, none underground
	const rails = geo.rail
		.map((r) => ({ r, len: lineLength(r.pts) - r.tunnels.reduce((a, t) => a + lineLength(r.pts.slice(t.from, t.to + 1)), 0) }))
		// no stubs: a short piece of track ending in a field reads as a mistake
		.filter((x) => x.len > 30 && x.r.tunnels.length === 0)
		.sort((a, b) => b.len - a.len);
	let railLeft = RAIL_BUDGET[city];
	for (const { r, len } of rails) {
		if (railLeft <= 0) break;
		railLeft -= len;
		const s = withSpans(r.pts, r.bridges.filter((b) => b.overWater));
		roads.push({ kind: 'rail', cls: r.cls, ...(r.name ? { name: r.name } : {}), pts: s.pts, decks: s.spans });
	}

	const airports: MapAirport[] = geo.airports
		.filter((a) => a.runways.length)
		.map((a) => ({ name: a.name, ...(a.iata ? { iata: a.iata } : {}), rings: a.rings.map((r) => simplifyRing(r, TOL)).filter((r) => r.length >= 3), runways: a.runways.map((w) => ({ width: w.width, pts: w.pts })) }));

	const labels: MapLabel[] = [];
	for (const [text, names] of LABELS[city]) {
		const l = names.map((n) => geo.labels.find((g) => g.name === n)).find(Boolean);
		if (l && l.x > SLAB_MAP.minX + 30 && l.x < SLAB_MAP.maxX - 30 && l.y > SLAB_MAP.minY + 10 && l.y < SLAB_MAP.maxY - 10) labels.push({ text, x: l.x, y: l.y });
	}
	for (const [text, key] of WATER_LABELS[city]) {
		const w = water.find((a) => a.name === key) ?? water.filter((a) => a.kind === key).sort((a, b) => Math.abs(ringArea(b.rings[0])) - Math.abs(ringArea(a.rings[0])))[0];
		const p = w && interiorPoint(w.rings);
		if (p) labels.push({ text, ...p, size: 1.15, water: true });
	}

	const spots: Record<string, PlaceSpot> = {};
	for (const s of spreadVenues(geo, { minGap: 18, margin: 22 })) spots[s.id] = { x: s.x, y: s.y, trueX: s.trueX, trueY: s.trueY, offMap: s.offMap, km: s.km };

	const landmarks: MapLandmark[] = LANDMARKS(city)
		.map((l) => ({ kind: l.kind, name: l.name, ...project(geo.transform, l.lat, l.lon) }))
		.filter((l) => l.x > SLAB_MAP.minX + 12 && l.x < SLAB_MAP.maxX - 12 && l.y > SLAB_MAP.minY + 12 && l.y < SLAB_MAP.maxY - 12);

	const areas: Record<string, MapPt> = {};
	for (const [key, a] of Object.entries(AREAS)) {
		if (a.city !== city) continue;
		const l = a.label ? geo.labels.find((g) => g.name === a.label) : undefined;
		const place = a.place ? (spots[a.place] ?? PLACES[city].find((p) => p.id === a.place)) : undefined;
		const at = l ?? place;
		if (!at) continue;
		areas[key] = { x: Math.max(SLAB_BOX.minX + 12, Math.min(SLAB_BOX.maxX - 12, at.x)), y: Math.max(SLAB_BOX.minY + 12, Math.min(SLAB_BOX.maxY - 12, at.y)) };
	}

	return { city, name: geo.name, attribution: geo.attribution, licence: geo.licence, fetched: geo.fetched, mPerUnit: geo.mPerUnit, water, rivers, green, roads, airports, labels, spots, landmarks, areas };
}

const cache = new Map<City, Promise<CityMap>>();
/** the city's map on real geography (lazy: loads that city's data on first use, then cached) */
export function loadCityMap(city: City): Promise<CityMap> {
	if (!cache.has(city)) {
		const p = loadCity(city, { clip: SLAB_MAP }).then(cityMap);
		// a failed load (offline) can be retried
		p.catch(() => cache.delete(city));
		cache.set(city, p);
	}
	return cache.get(city)!;
}

/** every place's pin in map units: its real-geography spot when the map is known, else places.ts */
export const pinsFor = (city: City, map?: CityMap): Pin[] =>
	PLACES[city].map((p) => ({ key: p.id, name: p.name, emoji: p.emoji, x: map?.spots[p.id]?.x ?? p.x, y: map?.spots[p.id]?.y ?? p.y }));
