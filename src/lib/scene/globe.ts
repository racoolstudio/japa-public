/**
 * The japa globe: a low-poly toon Earth for the world map (WorldMap.svelte, /play/world).
 *
 * Country shapes come from the processed Natural Earth data (src/lib/game/geo, public domain).
 * Land is extruded a little above a toon ocean, each country a soft green, Nigeria raised and
 * striped green-white-green, the African countries that know japa (or have their own word for it)
 * raised in gold, the three destinations tinted in their city colours. The six game cities are
 * pins; the player's journey is a great-circle arc (dashed while planned, solid once flown) and
 * a small plane can fly it. Everything is a handful of merged meshes and instanced pins (about a
 * dozen draw calls), rendered on demand: an idle globe draws nothing.
 *
 * Like toon.ts, three.js is always passed in, so this module never pulls it into a chunk; the
 * types and pure helpers at the top are safe to import anywhere, the server included.
 */
import type * as THREE_NS from 'three';
import type { OrbitControls as OrbitControlsT } from 'three/addons/controls/OrbitControls.js';
import { DESTS } from '../game/config.ts';
import type { City, Dest, NgCity, Phase, Plan, VisaStage } from '../game/types.ts';
import { isNgCity } from '../game/types.ts';
import type { Country, WorldGeo } from '../game/geo/index.ts';
import { greatCircle, spherePoint, type LonLat } from '../game/geo/sphere.ts';
import { controlsDisposer } from './controls.ts';
import { isKin, KIN_CLIFF, KIN_GOLD } from './kin.ts';

type Three = typeof THREE_NS;

// ---------------------------------------------------------------- shared data and helpers

export interface PinInfo {
	lat: number;
	lon: number;
	name: string;
	/** a short name for tight labels */
	short: string;
	country: string;
	a2: string;
	flag: string;
	/** the city's colour in the game (app.css [data-city]) */
	color: string;
	/** IANA time zone, for the local time on the card */
	tz: string;
	dest?: Dest;
}

/** the six cities of the game, at their centres (the same points as world.json's `cities`) */
export const WORLD_PINS: Record<City, PinInfo> = {
	lagos: { lat: 6.455, lon: 3.394, name: 'Lagos', short: 'Lagos', country: 'Nigeria', a2: 'NG', flag: '🇳🇬', color: '#137d4b', tz: 'Africa/Lagos' },
	abuja: { lat: 9.058, lon: 7.489, name: 'Abuja', short: 'Abuja', country: 'Nigeria', a2: 'NG', flag: '🇳🇬', color: '#0f766e', tz: 'Africa/Lagos' },
	ph: { lat: 4.815, lon: 7.05, name: 'Port Harcourt', short: 'PH', country: 'Nigeria', a2: 'NG', flag: '🇳🇬', color: '#7c3aed', tz: 'Africa/Lagos' },
	london: { lat: 51.507, lon: -0.128, name: 'London', short: 'London', country: 'United Kingdom', a2: 'GB', flag: '🇬🇧', color: '#e32017', tz: 'Europe/London', dest: 'uk' },
	toronto: { lat: 43.653, lon: -79.383, name: 'Toronto', short: 'Toronto', country: 'Canada', a2: 'CA', flag: '🇨🇦', color: '#d80621', tz: 'America/Toronto', dest: 'ca' },
	houston: { lat: 29.76, lon: -95.369, name: 'Houston', short: 'Houston', country: 'United States', a2: 'US', flag: '🇺🇸', color: '#ff7a1a', tz: 'America/Chicago', dest: 'us' }
};
export const WORLD_CITIES: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
export const lonLatOf = (c: City): LonLat => [WORLD_PINS[c].lon, WORLD_PINS[c].lat];
const DEST_A2: Record<Dest, string> = { uk: 'GB', ca: 'CA', us: 'US' };

/** per city: everybody living there, how many were around in the last 10 minutes, and arrivals this week */
export interface CityStat {
	players: number;
	online: number;
	/** players who landed here from Nigeria in the last 7 days (0 for Nigerian cities) */
	landedWeek: number;
}
/** GET /api/world: public counts only, no handles or anything else about a player */
export interface WorldStats {
	/** when the counts were taken (ms epoch); the server keeps them for about a minute */
	at: number;
	total: number;
	online: number;
	abroad: number;
	/** players who japa'd (landed abroad) in the last 7 days and still live there: the sum of the cities' landedWeek */
	japaWeek: number;
	cities: Record<City, CityStat>;
}

export interface JourneyRoute {
	from: City;
	to: City;
	/** planned: dashed, the trip you are working towards; flown: solid, the trip you made */
	kind: 'planned' | 'flown';
}

/** the fields of a player the journey needs (a PlayerState will do) */
export interface JourneyPlayer {
	phase: Phase;
	city: City;
	homeCity?: NgCity;
	plan: Pick<Plan, 'dest'> | null;
}

/** the Nigerian city a player comes from */
export const homeOf = (p: JourneyPlayer): NgCity => p.homeCity ?? (isNgCity(p.city) ? p.city : 'lagos');

/**
 * The player's journey on the map: home → where they live now once they have flown,
 * or where they are → the planned destination while still in Nigeria.
 */
export function journeyOf(p: JourneyPlayer): JourneyRoute | null {
	const home = homeOf(p);
	if (p.phase !== 'ng') return p.city !== home ? { from: home, to: p.city, kind: 'flown' } : null;
	if (p.plan && DESTS[p.plan.dest]) return { from: p.city, to: DESTS[p.plan.dest].city, kind: 'planned' };
	if (p.city !== home) return { from: home, to: p.city, kind: 'flown' };
	return null;
}

/** what the world map needs to know about the viewer, for "you are here" and the city cards */
export interface WorldMe {
	city: City;
	home: NgCity;
	phase: Phase;
	/** the planned destination while still in Nigeria */
	dest: Dest | null;
	visa: VisaStage | null;
	ticket: boolean;
	landedAt: number | null;
}
export const meOf = (p: Omit<JourneyPlayer, 'plan'> & { plan: Pick<Plan, 'dest' | 'visa' | 'ticket'> | null; landedAt: number | null }): WorldMe => ({
	city: p.city,
	home: homeOf(p),
	phase: p.phase,
	dest: p.phase === 'ng' ? (p.plan?.dest ?? null) : null,
	visa: p.phase === 'ng' ? (p.plan?.visa ?? null) : null,
	ticket: p.phase === 'ng' ? !!p.plan?.ticket : false,
	landedAt: p.landedAt
});

/** a regional-indicator flag from an ISO alpha-2 code ('' for Natural Earth's X.. units) */
export const flagOf = (a2: string) => (/^[A-Z]{2}$/.test(a2) && !a2.startsWith('X') ? String.fromCodePoint(...[...a2].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');

/** even-odd point-in-polygon on [lon, lat] rings; tries lon ± 360 for rings that run past the antimeridian */
export function countryAt(world: WorldGeo, [lon, lat]: LonLat): Country | null {
	const inRings = (x: number, rings: LonLat[][]) => {
		let inside = false;
		for (const r of rings) {
			for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
				const a = r[i], b = r[j];
				if (a[1] > lat !== b[1] > lat && x < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
			}
		}
		return inside;
	};
	for (const c of world.countries) {
		const [w, s, e, n] = c.bbox;
		if (lat < s || lat > n) continue;
		for (const x of [lon, lon + 360, lon - 360]) {
			if (x < w || x > e) continue;
			if (c.polygons.some((p) => inRings(x, p))) return c;
		}
	}
	return null;
}

// ---------------------------------------------------------------- the scene

export interface GlobeDeps {
	THREE: Three;
	OrbitControls: typeof OrbitControlsT;
}

export type GlobeTap =
	| { kind: 'city'; city: City; x: number; y: number }
	| { kind: 'country'; country: Country; x: number; y: number }
	| { kind: 'none' };

export interface GlobeOpts {
	host: HTMLElement;
	world: WorldGeo;
	mode: 'full' | 'mini';
	/** drag to rotate, wheel / pinch to zoom (mini maps are usually still: taps only) */
	interactive: boolean;
	highlight: Dest | null;
	route: JourneyRoute | null;
	/** the city the viewer is in: a white ring around its pin */
	me: City | null;
	/** where the camera looks first (default: the route, else the viewer, else the Atlantic) */
	focus: City | null;
	stats: WorldStats | null;
	reducedMotion: boolean;
	/** after every frame: move the HTML labels */
	onRender?: () => void;
	onTap?: (hit: GlobeTap) => void;
	/** the WebGL context went away (GPU reset...): the caller can switch to the flat map */
	onLost?: () => void;
	/** the plane touched down (before the pin's little bounce) */
	onLanded?: () => void;
	/** the 1:50m map, fetched the first time the viewer zooms in close (full maps) */
	loadDetailed?: () => Promise<WorldGeo>;
}

export interface Projected {
	/** CSS pixels inside the host: the top of the pin (a label sits on it) */
	x: number;
	y: number;
	/** where the pin stands on the ground (a label pushed under the pin hangs from here) */
	by: number;
	/** how much the point faces the camera: 1 straight on, ≤ 0 behind the globe */
	front: number;
}

export interface GlobeController {
	canvas: HTMLCanvasElement;
	/** where a city's pin head is on screen */
	project(city: City): Projected;
	/** the globe's radius on screen in CSS pixels (for the halo) */
	radiusPx(): number;
	setRoute(route: JourneyRoute | null): void;
	setHighlight(dest: Dest | null): void;
	setMe(city: City | null): void;
	setStats(stats: WorldStats | null): void;
	/** fly the plane along a route (the current one by default); resolves when it lands */
	fly(route?: JourneyRoute | null): Promise<void>;
	/** park the plane on the route, `k` of the way along (0..1), or hide it with null: a still frame for a flight screen */
	park(k: number | null): void;
	/** turn the camera to a city or a point; `zoom` is a camera distance from the globe's centre (1 = the
	 *  surface), or `{ span }`: close enough that `span` degrees either side of the point fill the short side */
	focus(target: City | LonLat, zoom?: number | { span: number }): void;
	/** multiply the camera distance (0.8 = closer); zooming in also turns part of the way to `toward` when it is in view */
	zoomBy(f: number, toward?: City | LonLat | null): void;
	/** the camera distance (1 = the surface) and its limits */
	zoom(): { d: number; min: number; max: number };
	resize(): void;
	requestRender(): void;
	/** draw calls and triangles of the last frame, frames drawn so far */
	info(): { calls: number; triangles: number; frames: number };
	dispose(): void;
}

// heights above the ocean (radius 1): low enough that nothing pokes past the globe's edge
const H_LAND = 0.007;
const H_DEST = 0.01;
/** gold countries: above ordinary land, under Nigeria */
const H_KIN = 0.012;
const H_NG = 0.016;
const R_BASE = 0.996;
/** longest edge of a land triangle, in degrees (keeps big countries on the curve) */
const MAXDEG = 3;
const FOV = 30;
const MIN_D = 1.22;
/** closer than this, the borders of the light map look blocky: the detailed one is built */
const DETAIL_D = 2.2;
/** the japa half of the world, Houston to Port Harcourt and up to London: the first view of the full map */
const JAPA_VIEW: LonLat = [-41, 31];

const OCEAN = '#5fb4e6';
const LAND = ['#a8d88b', '#b8df90', '#9ecf80', '#c3e49e', '#b0d683', '#97cb87'];
const CLIFF = '#e3cc94';
const ICE = '#f4f8fc';
const ICE_CLIFF = '#c9d8e6';
const NG_GREEN = '#14a05a';
const NG_WHITE = '#fbfdfb';
const NG_CLIFF = '#0b6b3a';
const DEST_SOFT: Record<Dest, string> = { uk: '#f4b9b1', ca: '#f3b0b7', us: '#ffcda6' };
const DEST_STRONG: Record<Dest, string> = { uk: '#ee6b5f', ca: '#ea5d6c', us: '#ff9b55' };

const heightOf = (a2: string) => (a2 === 'NG' ? H_NG : isKin(a2) ? H_KIN : a2 === 'GB' || a2 === 'CA' || a2 === 'US' ? H_DEST : H_LAND);
const destOfA2 = (a2: string): Dest | null => (a2 === 'GB' ? 'uk' : a2 === 'CA' ? 'ca' : a2 === 'US' ? 'us' : null);
const hash = (s: string) => {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return h >>> 0;
};
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** a flat buffer of triangles: position, normal, colour */
class Tris {
	pos: number[] = [];
	nor: number[] = [];
	col: number[] = [];
	get count() {
		return this.pos.length / 3;
	}
	push(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE_NS.Color) {
		this.pos.push(x, y, z);
		this.nor.push(nx, ny, nz);
		this.col.push(c.r, c.g, c.b);
	}
	geometry(THREE: Three) {
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
		g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
		g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
		g.computeBoundingSphere();
		return g;
	}
}

const sp = (ll: LonLat, r: number): [number, number, number] => {
	const p = spherePoint(ll, r);
	return [p.x, p.y, p.z];
};
const lonLatOfPoint = (x: number, y: number, z: number): LonLat => {
	const r = Math.hypot(x, y, z) || 1;
	return [(Math.atan2(x, z) * 180) / Math.PI, (Math.asin(clamp(y / r, -1, 1)) * 180) / Math.PI];
};
/** squared length of an edge in degrees, longitude shrunk by the cosine of the latitude */
const edge2 = (a: LonLat, b: LonLat) => {
	const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
	const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
	return dx * dx + dy * dy;
};
const mid = (a: LonLat, b: LonLat): LonLat => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** splits a triangle in lon/lat until no edge is longer than MAXDEG (longest edge first) */
function subdivide(a: LonLat, b: LonLat, c: LonLat, out: (a: LonLat, b: LonLat, c: LonLat) => void, depth = 0) {
	const ab = edge2(a, b), bc = edge2(b, c), ca = edge2(c, a);
	const m = Math.max(ab, bc, ca);
	if (m <= MAXDEG * MAXDEG || depth > 14) return out(a, b, c);
	if (m === ab) {
		const p = mid(a, b);
		subdivide(a, p, c, out, depth + 1);
		subdivide(p, b, c, out, depth + 1);
	} else if (m === bc) {
		const p = mid(b, c);
		subdivide(a, b, p, out, depth + 1);
		subdivide(a, p, c, out, depth + 1);
	} else {
		const p = mid(c, a);
		subdivide(a, b, p, out, depth + 1);
		subdivide(p, b, c, out, depth + 1);
	}
}

/** keeps the part of a convex polygon left (or right) of the meridian lon = x */
function clipLon(poly: LonLat[], x: number, keepWest: boolean): LonLat[] {
	const out: LonLat[] = [];
	for (let i = 0; i < poly.length; i++) {
		const a = poly[i], b = poly[(i + 1) % poly.length];
		const ina = keepWest ? a[0] <= x : a[0] >= x;
		const inb = keepWest ? b[0] <= x : b[0] >= x;
		if (ina) out.push(a);
		if (ina !== inb) {
			const t = (x - a[0]) / (b[0] - a[0]);
			out.push([x, a[1] + t * (b[1] - a[1])]);
		}
	}
	return out;
}

/** signed area of a ring in lon/lat: > 0 counter-clockwise (east right, north up, seen from outside) */
const ringArea = (r: LonLat[]) => {
	let s = 0;
	for (let i = 0; i < r.length; i++) {
		const a = r[i], b = r[(i + 1) % r.length];
		s += a[0] * b[1] - b[0] * a[1];
	}
	return s / 2;
};
const normLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
/** a point to a thousandth of a degree (integers stringify much faster than toFixed) */
const ptKey = (p: LonLat) => `${Math.round(normLon(p[0]) * 1000)},${Math.round(p[1] * 1000)}`;
const edgeKey = (a: LonLat, b: LonLat) => {
	const ka = ptKey(a), kb = ptKey(b);
	return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
};

interface LandBuild {
	geometry: THREE_NS.BufferGeometry;
	lines: THREE_NS.BufferGeometry;
	/** vertex ranges of each destination country, for recolouring on setHighlight */
	ranges: Record<Dest, { top: [number, number][]; wall: [number, number][] }>;
}

/** the land mesh in one go */
export function buildLand(THREE: Three, world: WorldGeo, highlight: Dest | null): LandBuild {
	const it = buildLandSteps(THREE, world, highlight);
	for (;;) {
		const r = it.next();
		if (r.done) return r.value;
	}
}

/** the land mesh a few milliseconds at a time between frames (the detailed map is a big job for a phone); null if `alive` turns false */
export async function buildLandSliced(THREE: Three, world: WorldGeo, highlight: Dest | null, alive: () => boolean, budgetMs = 7): Promise<LandBuild | null> {
	const it = buildLandSteps(THREE, world, highlight);
	for (;;) {
		const t0 = performance.now();
		let r = it.next();
		while (!r.done && performance.now() - t0 < budgetMs) r = it.next();
		if (r.done) return r.value;
		await new Promise((res) => setTimeout(res, 0));
		if (!alive()) return null;
	}
}

/** builds the land, yielding after every country */
function* buildLandSteps(THREE: Three, world: WorldGeo, highlight: Dest | null): Generator<void, LandBuild, void> {
	const tris = new Tris();
	const lines: number[] = [];
	const ranges: LandBuild['ranges'] = { uk: { top: [], wall: [] }, ca: { top: [], wall: [] }, us: { top: [], wall: [] } };
	const ngGreen = new THREE.Color(NG_GREEN), ngWhite = new THREE.Color(NG_WHITE);

	// which countries share each border edge, and at what heights
	const owners = new Map<string, number[]>();
	for (let ci = 0; ci < world.countries.length; ci++) {
		const c = world.countries[ci];
		for (const poly of c.polygons) for (const r of poly) for (let i = 0; i < r.length; i++) {
			const k = edgeKey(r[i], r[(i + 1) % r.length]);
			const o = owners.get(k);
			if (!o) owners.set(k, [ci]);
			else if (!o.includes(ci)) o.push(ci);
		}
		if (ci % 16 === 15) yield;
	}
	const lineDone = new Set<string>();
	const pushLine = (a: LonLat, b: LonLat, r: number) => {
		const n = Math.max(1, Math.ceil(Math.sqrt(edge2(a, b)) / 1.5));
		for (let s = 0; s < n; s++) {
			const p = sp([a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n], r);
			const q = sp([a[0] + ((b[0] - a[0]) * (s + 1)) / n, a[1] + ((b[1] - a[1]) * (s + 1)) / n], r);
			lines.push(...p, ...q);
		}
	};

	const ngBox = world.byA2.NG?.bbox ?? [2.7, 4.25, 14.6, 13.85];
	const ngL1 = ngBox[0] + (ngBox[2] - ngBox[0]) / 3, ngL2 = ngBox[0] + ((ngBox[2] - ngBox[0]) * 2) / 3;

	for (let ci = 0; ci < world.countries.length; ci++) {
		const c = world.countries[ci];
		const a2 = c.a2;
		const h = heightOf(a2);
		const rTop = 1 + h;
		const dest = destOfA2(a2);
		const ice = a2 === 'AQ' || a2 === 'GL' || c.name === 'Antarctica' || c.name === 'Greenland';
		const topHex = a2 === 'NG' ? NG_GREEN : dest ? (dest === highlight ? DEST_STRONG[dest] : DEST_SOFT[dest]) : isKin(a2) ? KIN_GOLD : ice ? ICE : LAND[hash(a2 + c.name) % LAND.length];
		const wallHex = a2 === 'NG' ? NG_CLIFF : isKin(a2) ? KIN_CLIFF : ice ? ICE_CLIFF : dest ? shadeHex(topHex, 0.72) : CLIFF;
		const topCol = new THREE.Color(topHex);
		const wallCol = new THREE.Color(wallHex);
		const topStart = tris.count;

		// ---- tops
		const emit = (a: LonLat, b: LonLat, cc: LonLat) => {
			const [ax, ay, az] = sp(a, rTop);
			let [bx, by, bz] = sp(b, rTop), [cx, cy, cz] = sp(cc, rTop);
			// outward winding
			const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
			const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
			if (nx * (ax + bx + cx) + ny * (ay + by + cy) + nz * (az + bz + cz) < 0) {
				[bx, cx] = [cx, bx];
				[by, cy] = [cy, by];
				[bz, cz] = [cz, bz];
			}
			let col = topCol;
			if (a2 === 'NG') {
				const lon = (a[0] + b[0] + cc[0]) / 3;
				col = lon > ngL1 && lon < ngL2 ? ngWhite : ngGreen;
			}
			let l = Math.hypot(ax, ay, az);
			tris.push(ax, ay, az, ax / l, ay / l, az / l, col);
			l = Math.hypot(bx, by, bz);
			tris.push(bx, by, bz, bx / l, by / l, bz / l, col);
			l = Math.hypot(cx, cy, cz);
			tris.push(cx, cy, cz, cx / l, cy / l, cz / l, col);
		};
		for (const poly of c.polygons) {
			if (!poly.length || poly[0].length < 3) continue;
			// triangulateShape wants real Vector2s (it calls .equals on them)
			const contour = poly[0].map(([x, y]) => new THREE.Vector2(x, y));
			const holes = poly.slice(1).filter((r) => r.length >= 3).map((r) => r.map(([x, y]) => new THREE.Vector2(x, y)));
			const all: LonLat[] = [...contour, ...holes.flat()].map((p) => [p.x, p.y]);
			let faces: number[][] = [];
			try {
				faces = THREE.ShapeUtils.triangulateShape(contour, holes);
			} catch {
				continue;
			}
			for (const f of faces) {
				const A = all[f[0]], B = all[f[1]], C = all[f[2]];
				if (!A || !B || !C) continue;
				if (a2 === 'NG') {
					// cut along the flag's stripes so no triangle straddles two colours
					const parts: LonLat[][] = [];
					for (const piece of [clipLon([A, B, C], ngL1, true), clipLon(clipLon([A, B, C], ngL1, false), ngL2, true), clipLon([A, B, C], ngL2, false)])
						if (piece.length >= 3) parts.push(piece);
					for (const pc of parts) for (let k = 1; k + 1 < pc.length; k++) subdivide(pc[0], pc[k], pc[k + 1], emit);
				} else subdivide(A, B, C, emit);
			}
		}
		const topEnd = tris.count;

		// ---- cliffs: coasts, and borders with lower neighbours
		const col = wallCol;
		for (const poly of c.polygons) {
			poly.forEach((r, ri) => {
				if (r.length < 3) return;
				// interior on the left of each edge for a counter-clockwise outline (clockwise hole)
				const ccw = ringArea(r) > 0;
				const outwardRight = ri === 0 ? ccw : !ccw;
				for (let i = 0; i < r.length; i++) {
					const a = r[i], b = r[(i + 1) % r.length];
					const k = edgeKey(a, b);
					const others = (owners.get(k) ?? []).filter((o) => o !== ci);
					const otherH = others.map((o) => heightOf(world.countries[o].a2));
					// a border line, once, on the lower side
					if (others.length && !lineDone.has(k)) {
						lineDone.add(k);
						pushLine(a, b, 1 + Math.min(h, ...otherH) + 0.0008);
					}
					if (a2 === 'NG' || isKin(a2)) pushLine(a, b, rTop + 0.0008);
					if (otherH.some((oh) => oh >= h)) continue;
					const n = Math.max(1, Math.ceil(Math.sqrt(edge2(a, b)) / MAXDEG));
					for (let s = 0; s < n; s++) {
						const p: LonLat = [a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n];
						const q: LonLat = [a[0] + ((b[0] - a[0]) * (s + 1)) / n, a[1] + ((b[1] - a[1]) * (s + 1)) / n];
						const [p0, q0] = outwardRight ? [p, q] : [q, p];
						const A0 = sp(p0, R_BASE), B0 = sp(q0, R_BASE), B1 = sp(q0, rTop), A1 = sp(p0, rTop);
						// face normal of (A0, B0, B1)
						const ux = B0[0] - A0[0], uy = B0[1] - A0[1], uz = B0[2] - A0[2];
						const vx = B1[0] - B0[0], vy = B1[1] - B0[1], vz = B1[2] - B0[2];
						let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
						const l = Math.hypot(nx, ny, nz);
						if (l < 1e-12) continue;
						nx /= l; ny /= l; nz /= l;
						for (const v of [A0, B0, B1, A0, B1, A1]) tris.push(v[0], v[1], v[2], nx, ny, nz, col);
					}
				}
			});
		}
		const wallEnd = tris.count;
		if (dest) {
			ranges[dest].top.push([topStart, topEnd]);
			ranges[dest].wall.push([topEnd, wallEnd]);
		}
		yield;
	}

	const lg = new THREE.BufferGeometry();
	lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
	return { geometry: tris.geometry(THREE), lines: lg, ranges };
}

function shadeHex(h: string, f: number) {
	const n = parseInt(h.slice(1), 16);
	const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
	return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
}

/** appends a (non-indexed copy of a) geometry, transformed and coloured, to a triangle buffer */
function appendGeo(THREE: Three, out: Tris, src: THREE_NS.BufferGeometry, m: THREE_NS.Matrix4, hex: string) {
	const g = (src.index ? src.toNonIndexed() : src.clone()).applyMatrix4(m);
	g.computeVertexNormals();
	const p = g.getAttribute('position'), n = g.getAttribute('normal');
	const c = new THREE.Color(hex);
	for (let i = 0; i < p.count; i++) out.push(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), c);
	g.dispose();
}

/** a little low-poly airliner, nose along +z, wings along x, 1 unit long */
function buildPlane(THREE: Three, tail: string) {
	const t = new Tris();
	const m = new THREE.Matrix4();
	const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string) => {
		const g = new THREE.BoxGeometry(w, h, d);
		appendGeo(THREE, t, g, m.makeTranslation(x, y, z), hex);
		g.dispose();
	};
	const nose = new THREE.ConeGeometry(0.07, 0.18, 6);
	appendGeo(THREE, t, nose, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, 0.52), '#ffffff');
	nose.dispose();
	box(0.14, 0.14, 0.86, 0, 0, 0, '#ffffff');
	box(1.0, 0.03, 0.2, 0, -0.02, 0.04, '#e9eef5');
	box(0.36, 0.025, 0.12, 0, 0.0, -0.38, '#e9eef5');
	box(0.03, 0.22, 0.16, 0, 0.13, -0.36, tail);
	box(0.06, 0.06, 0.16, 0.26, -0.07, 0.08, '#c5cfdb');
	box(0.06, 0.06, 0.16, -0.26, -0.07, 0.08, '#c5cfdb');
	return t.geometry(THREE);
}

/** an outline shell for a small mesh: every vertex pushed out along the average normal at its position (drawn back faces only) */
function hullOf(THREE: Three, src: THREE_NS.BufferGeometry, e: number) {
	const p = src.getAttribute('position'), n = src.getAttribute('normal');
	const sum = new Map<string, [number, number, number]>();
	const key = (i: number) => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
	for (let i = 0; i < p.count; i++) {
		const k = key(i);
		const s = sum.get(k) ?? [0, 0, 0];
		s[0] += n.getX(i);
		s[1] += n.getY(i);
		s[2] += n.getZ(i);
		sum.set(k, s);
	}
	const out = new Float32Array(p.count * 3);
	for (let i = 0; i < p.count; i++) {
		const s = sum.get(key(i))!;
		const l = Math.hypot(s[0], s[1], s[2]) || 1;
		out[i * 3] = p.getX(i) + (s[0] / l) * e;
		out[i * 3 + 1] = p.getY(i) + (s[1] / l) * e;
		out[i * 3 + 2] = p.getZ(i) + (s[2] / l) * e;
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.BufferAttribute(out, 3));
	g.computeBoundingSphere();
	return g;
}

export function createGlobe(deps: GlobeDeps, opts: GlobeOpts): GlobeController {
	const { THREE, OrbitControls } = deps;
	const { host, world, mode } = opts;
	const full = mode === 'full';
	let disposed = false;
	let frames = 0;
	let route = opts.route;
	let highlight = opts.highlight;
	let me = opts.me;
	let stats = opts.stats;

	const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'default' });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setClearColor(0x000000, 0);
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	const canvas = renderer.domElement;
	canvas.className = 'globe-canvas';
	canvas.setAttribute('role', 'img');
	canvas.setAttribute('aria-label', 'A globe with Nigeria, other African countries that know japa, and the United Kingdom, Canada and the United States marked');
	host.appendChild(canvas);
	const onLost = (e: Event) => {
		e.preventDefault();
		if (!disposed) opts.onLost?.();
	};
	canvas.addEventListener('webglcontextlost', onLost);

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 30);
	scene.add(camera);
	scene.add(new THREE.AmbientLight(0xffffff, 1.35));
	const sun = new THREE.DirectionalLight(0xffffff, 1.9);
	sun.position.set(-1.6, 1.8, 2.4);
	camera.add(sun);
	camera.add(sun.target);
	sun.target.position.set(0, 0, -1);

	const grad = new THREE.DataTexture(new Uint8Array([120, 190, 235, 255]), 4, 1, THREE.RedFormat);
	grad.minFilter = grad.magFilter = THREE.NearestFilter;
	grad.generateMipmaps = false;
	grad.needsUpdate = true;
	const toon = (p: THREE_NS.MeshToonMaterialParameters) => new THREE.MeshToonMaterial({ gradientMap: grad, ...p });

	// ---- ocean
	// smooth normals: the toon ramp draws clean day / dusk bands across the sea
	const ocean = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 24), toon({ color: OCEAN }));
	ocean.renderOrder = 0;
	scene.add(ocean);

	// ---- land and borders
	let land = buildLand(THREE, world, highlight);
	/** the map the land was built from (taps ask it which country): the light one, the detailed one once zoomed in */
	let landWorld = world;
	let detail: 'light' | 'loading' | 'detailed' | 'failed' = 'light';
	const landMesh = new THREE.Mesh(land.geometry, toon({ vertexColors: true }));
	scene.add(landMesh);
	const borders = new THREE.LineSegments(land.lines, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
	scene.add(borders);
	/** colours the three destinations for the current highlight */
	const paintHighlight = () => {
		const c = land.geometry.getAttribute('color') as THREE_NS.BufferAttribute;
		for (const dest of Object.keys(land.ranges) as Dest[]) {
			const top = new THREE.Color(dest === highlight ? DEST_STRONG[dest] : DEST_SOFT[dest]);
			const wall = new THREE.Color(shadeHex(dest === highlight ? DEST_STRONG[dest] : DEST_SOFT[dest], 0.72));
			for (const [a, b] of land.ranges[dest].top) for (let i = a; i < b; i++) c.setXYZ(i, top.r, top.g, top.b);
			for (const [a, b] of land.ranges[dest].wall) for (let i = a; i < b; i++) c.setXYZ(i, wall.r, wall.g, wall.b);
		}
		c.needsUpdate = true;
	};
	/** zoomed in: swap in the 1:50m map, built a few milliseconds at a time so a phone never freezes */
	const wantDetail = () => {
		if (detail !== 'light' || !opts.loadDetailed) return;
		detail = 'loading';
		opts
			.loadDetailed()
			.then(async (w) => {
				if (disposed) return;
				const built = await buildLandSliced(THREE, w, highlight, () => !disposed);
				if (!built || disposed) {
					built?.geometry.dispose();
					built?.lines.dispose();
					return;
				}
				landMesh.geometry.dispose();
				borders.geometry.dispose();
				landMesh.geometry = built.geometry;
				borders.geometry = built.lines;
				land = built;
				landWorld = w;
				detail = 'detailed';
				paintHighlight();
				canvas.dataset.detail = '1';
				requestRender();
			})
			.catch((e) => {
				detail = 'failed';
				console.warn('[world] no detailed map, keeping the light one', e);
			});
	};

	// ---- clouds (decoration, kept away from the pins; they fade out as you zoom in, before they turn into blobs)
	const cloudMat = toon({ vertexColors: true, transparent: true });
	// a cloud near the globe's edge sits outside its outline (the clouds float above the ground): it fades out
	// as it turns away from the camera, so none hangs in the sky beside the globe
	cloudMat.customProgramCacheKey = () => 'japa-globe-clouds';
	cloudMat.onBeforeCompile = (sh) => {
		sh.vertexShader = 'varying vec3 vCloudW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvCloudW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
		sh.fragmentShader = 'varying vec3 vCloudW;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a *= smoothstep(0.22, 0.4, dot(normalize(vCloudW), normalize(cameraPosition - vCloudW)));\n#include <opaque_fragment>');
	};
	const clouds = new THREE.Mesh(new THREE.BufferGeometry(), cloudMat);
	clouds.name = 'clouds';
	scene.add(clouds);
	{
		const t = new Tris();
		const puff = new THREE.IcosahedronGeometry(1, 1);
		const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
		let seed = 7;
		const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
		const pins = WORLD_CITIES.map((c) => new THREE.Vector3(...sp(lonLatOf(c), 1)));
		// and away from the flight paths, so no cloud sits on a route
		const lanes: THREE_NS.Vector3[] = [];
		for (const a of ['lagos', 'abuja', 'ph'] as City[]) for (const b of ['london', 'toronto', 'houston'] as City[]) for (const ll of greatCircle(lonLatOf(a), lonLatOf(b), 24)) lanes.push(new THREE.Vector3(...sp(ll, 1)));
		let placed = 0;
		for (let tries = 0; tries < 200 && placed < (full ? 13 : 9); tries++) {
			const ll: LonLat = [rnd() * 360 - 180, rnd() * 120 - 55];
			const at = new THREE.Vector3(...sp(ll, 1.07));
			if (pins.some((p) => p.angleTo(at) < (14 * Math.PI) / 180) || lanes.some((p) => p.angleTo(at) < (8 * Math.PI) / 180)) continue;
			placed++;
			const up = at.clone().normalize();
			q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
			const east = new THREE.Vector3(0, 1, 0).cross(up).normalize();
			if (east.lengthSq() < 1e-6) east.set(1, 0, 0);
			const north = up.clone().cross(east).normalize();
			const k = 0.022 + rnd() * 0.014;
			for (let i = 0; i < 4; i++) {
				const off = east.clone().multiplyScalar((i - 1.5) * k * 1.1).add(north.clone().multiplyScalar((rnd() - 0.5) * k));
				v.copy(at).add(off);
				const r = k * (i === 1 || i === 2 ? 1.25 : 0.85);
				s.set(r, r * 0.8, r);
				m.compose(v, q, s);
				appendGeo(THREE, t, puff, m, '#ffffff');
			}
		}
		puff.dispose();
		clouds.geometry.dispose();
		clouds.geometry = t.geometry(THREE);
	}

	// ---- pins: instanced stems, heads and a white outline (inverted hull)
	const N = WORLD_CITIES.length;
	const surf = (c: City) => 1 + heightOf(WORLD_PINS[c].a2);
	const dirOf = (c: City) => new THREE.Vector3(...sp(lonLatOf(c), 1)).normalize();
	const stemGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 6).translate(0, 0.5, 0);
	const stems = new THREE.InstancedMesh(stemGeo, toon({ color: '#f4f6fa' }), N);
	const headGeo = new THREE.IcosahedronGeometry(1, 1);
	headGeo.computeVertexNormals();
	const heads = new THREE.InstancedMesh(headGeo, toon({ color: '#ffffff' }), N);
	const rims = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.BackSide }), N);
	const tmpC = new THREE.Color();
	WORLD_CITIES.forEach((c, i) => heads.setColorAt(i, tmpC.set(WORLD_PINS[c].color)));
	scene.add(stems, heads, rims);
	const meRing = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 28), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
	scene.add(meRing);
	const pop: Partial<Record<City, number>> = {};

	// ---- live dots around each city: a few for the people there, bright ones for those online
	const DOTS_PER = 24;
	const dotGeo = new THREE.IcosahedronGeometry(1, 0);
	const dots = new THREE.InstancedMesh(dotGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), N * DOTS_PER);
	dots.count = 0;
	scene.add(dots);
	const dotPlan: { c: City; ll: LonLat; on: boolean }[] = [];
	const planDots = () => {
		dotPlan.length = 0;
		if (!stats) return;
		for (const c of WORLD_CITIES) {
			const s = stats.cities[c];
			if (!s || s.players <= 0) continue;
			const n = Math.min(DOTS_PER, Math.ceil(Math.sqrt(s.players)));
			const lit = Math.min(n, Math.ceil(Math.sqrt(s.online)));
			const spread = isNgCity(c) ? 1.1 : 2.2;
			const [lon, lat] = lonLatOf(c);
			for (let i = 0; i < n; i++) {
				// a golden-angle spiral: even, stable as counts change
				const r = spread * (0.45 + 0.55 * Math.sqrt((i + 0.5) / DOTS_PER));
				const a = i * 2.39996 + hash(c) * 0.001;
				dotPlan.push({ c, ll: [lon + (r * Math.cos(a)) / Math.cos((lat * Math.PI) / 180), lat + r * Math.sin(a)], on: i < lit });
			}
		}
	};
	planDots();

	// ---- arcs: faint corridors from home to the three destinations, and the journey
	const corridorMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false });
	const routeMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
	const corridors = new THREE.Mesh(new THREE.BufferGeometry(), corridorMat);
	const routeMesh = new THREE.Mesh(new THREE.BufferGeometry(), routeMat);
	routeMesh.renderOrder = 3;
	scene.add(corridors, routeMesh);
	const angleOf = (a: City, b: City) => dirOf(a).angleTo(dirOf(b));
	/** the flight path: great circle, lifted in a low hump (a high one hangs in the sky past the globe's edge) */
	const arcPoints = (a: City, b: City, n = 96) => {
		const ang = angleOf(a, b);
		const peak = 0.008 + 0.075 * (ang / Math.PI);
		const r0 = surf(a) + 0.004, r1 = surf(b) + 0.004;
		return greatCircle(lonLatOf(a), lonLatOf(b), n).map((ll, i) => {
			const t = i / n;
			return new THREE.Vector3(...sp(ll, r0 + (r1 - r0) * t + peak * Math.sin(Math.PI * t)));
		});
	};
	/** a tube along a polyline, one ring of `sides` per point; dashed keeps every other run of `dash` segments */
	const tube = (pts: THREE_NS.Vector3[], radius: number, out: number[], dash = 0, sides = 6) => {
		const rings: THREE_NS.Vector3[][] = pts.map((p, i) => {
			const tan = pts[Math.min(pts.length - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
			const up = p.clone().normalize();
			const side = new THREE.Vector3().crossVectors(tan, up).normalize();
			const nrm = new THREE.Vector3().crossVectors(side, tan).normalize();
			return Array.from({ length: sides }, (_, k) => {
				const a = (k / sides) * Math.PI * 2;
				return p.clone().addScaledVector(side, Math.cos(a) * radius).addScaledVector(nrm, Math.sin(a) * radius);
			});
		});
		for (let i = 0; i + 1 < rings.length; i++) {
			if (dash && Math.floor(i / dash) % 2 === 1) continue;
			const A = rings[i], B = rings[i + 1];
			for (let k = 0; k < sides; k++) {
				const k2 = (k + 1) % sides;
				for (const v of [A[k], B[k], B[k2], A[k], B[k2], A[k2]]) out.push(v.x, v.y, v.z);
			}
		}
	};
	/** segments in the route mesh, for drawing it bit by bit during a flight */
	let routeSegs = 0;
	const SIDES = 6;
	const setGeo = (mesh: THREE_NS.Mesh, arr: number[]) => {
		mesh.geometry.dispose();
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
		g.computeBoundingSphere();
		mesh.geometry = g;
	};
	/** the pin scale the arcs were last built at: tubes get thinner as you zoom in */
	let arcK = 1;
	const buildArcs = (flying = false) => {
		const r = route;
		const k = (arcK = pinScale());
		const home: City = r && isNgCity(r.from) ? r.from : me && isNgCity(me) ? me : 'lagos';
		const cor: number[] = [];
		if (full) {
			for (const d of ['london', 'toronto', 'houston'] as City[]) {
				if (r && r.to === d && r.from === home) continue;
				if (me && !isNgCity(me)) continue;
				tube(arcPoints(home, d, 64), 0.0016 * Math.max(0.35, k), cor, 0, 4);
			}
		}
		setGeo(corridors, cor);
		const arr: number[] = [];
		routeSegs = 0;
		if (r && r.from !== r.to) {
			const pts = arcPoints(r.from, r.to);
			const dashed = r.kind === 'planned' && !flying;
			tube(pts, (full ? 0.0042 : 0.0055) * Math.max(0.3, k), arr, dashed ? 2 : 0, SIDES);
			routeSegs = pts.length - 1;
			routeMat.color.set(WORLD_PINS[r.to].color);
		}
		setGeo(routeMesh, arr);
	};

	// ---- the plane: white with a dark outline (it reads on sea and on pale land) and a shadow on the ground
	const planeGeo = buildPlane(THREE, '#137d4b');
	const plane = new THREE.Mesh(planeGeo, toon({ vertexColors: true }));
	plane.visible = false;
	plane.renderOrder = 4;
	const planeLine = new THREE.Mesh(hullOf(THREE, planeGeo, 0.035), new THREE.MeshBasicMaterial({ color: '#1d2433', side: THREE.BackSide }));
	plane.add(planeLine);
	const planeShadow = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ color: '#0d2236', transparent: true, opacity: 0.28, depthWrite: false }));
	planeShadow.visible = false;
	planeShadow.renderOrder = 2;
	scene.add(plane, planeShadow);

	// ---------------------------------------------------------------- camera
	let width = 1, height = 1;
	const fitDistance = () => {
		const half = ((FOV / 2) * Math.PI) / 180;
		const halfH = Math.atan(Math.tan(half) * camera.aspect);
		// a portrait phone is narrow: let the globe fill the width (labels are kept inside the box)
		const r = camera.aspect < 0.9 ? 1.03 : full ? 1.1 : 1.08;
		return r / Math.sin(Math.min(half, halfH));
	};
	let maxD = 4;
	const controls = opts.interactive ? new OrbitControls(camera, canvas) : null;
	// the canvas is in the page now: remember where the controls hung their key listeners (see controls.ts)
	const disposeControls = controls ? controlsDisposer(controls) : () => {};
	if (controls) {
		controls.enableDamping = false;
		controls.enablePan = false;
		controls.rotateSpeed = 0.6;
		controls.zoomSpeed = 0.9;
		controls.minDistance = MIN_D;
		controls.minPolarAngle = 0.25;
		controls.maxPolarAngle = Math.PI - 0.25;
	}
	const setCam = (dir: THREE_NS.Vector3, d: number) => {
		camera.position.copy(dir).normalize().multiplyScalar(d);
		camera.lookAt(0, 0, 0);
	};
	/** the middle of a route, on the great circle */
	const midDir = (r: JourneyRoute) => new THREE.Vector3(...sp(greatCircle(lonLatOf(r.from), lonLatOf(r.to), 2)[1], 1)).normalize();
	const startDir = (): THREE_NS.Vector3 => {
		const f = opts.focus ?? null;
		if (f) return dirOf(f);
		// a small embed is about its route; the full map opens on the Atlantic, where all six cities show
		if (!full && route && route.from !== route.to) return midDir(route);
		return new THREE.Vector3(...sp(JAPA_VIEW, 1)).normalize();
	};
	/** margins (CSS px) a pin needs inside the box: room for its label above, the counters and the buttons */
	const MARGIN = { l: 52, r: 60, t: 84, b: 26 };
	const fitTmp = new THREE.Vector3();
	/**
	 * The closest camera distance, looking along `dir`, at which every city in `cities` is on the near
	 * side of the globe and inside the box with room for its label; `fitDistance()` if even that is too close.
	 */
	const frameDistance = (dir: THREE_NS.Vector3, cities: City[]) => {
		const savedPos = camera.position.clone(), savedQ = camera.quaternion.clone();
		const ok = (d: number) => {
			setCam(dir, d);
			camera.updateMatrixWorld();
			return cities.every((c) => {
				const cd = dirOf(c);
				if (cd.dot(dir) < 1 / d + 0.04) return false;
				fitTmp.copy(cd).multiplyScalar(surf(c) + 0.06).project(camera);
				const x = ((fitTmp.x + 1) / 2) * width, y = ((1 - fitTmp.y) / 2) * height;
				return x >= MARGIN.l && x <= width - MARGIN.r && y >= MARGIN.t && y <= height - MARGIN.b;
			});
		};
		let lo = MIN_D + 0.1, hi = fitDistance();
		if (ok(hi)) for (let i = 0; i < 14; i++) {
			const m = (lo + hi) / 2;
			if (ok(m)) hi = m;
			else lo = m;
		}
		camera.position.copy(savedPos);
		camera.quaternion.copy(savedQ);
		camera.updateMatrixWorld();
		return hi;
	};
	/** the view after a flight: both ends of the route, from above its middle */
	const routeView = (r: JourneyRoute) => {
		const dir = midDir(r);
		return { dir, d: Math.max(1.75, frameDistance(dir, [r.from, r.to])) };
	};
	let posed = false;

	// ---------------------------------------------------------------- render on demand
	let raf = 0;
	type Anim = (now: number) => boolean;
	const anims = new Set<Anim>();
	let camAnim: Anim | null = null;
	const dummy = new THREE.Object3D();
	const pinScale = () => {
		const d = camera.position.length();
		return clamp((d - 1) / (fitDistance() - 1), 0.22, 1) * (full ? 1 : 1.25);
	};
	const camAxis = new THREE.Vector3();
	/**
	 * A pin's stem. Towards the globe's edge a full one would stick out past the outline and its head float
	 * in the sky, so it is cut to what still shows against the globe; 0 (the pin and its label hidden) when
	 * there is no room left. The outline is where the camera's rays graze the sphere: a point at angle θ from
	 * the view axis, r from the centre, stays inside it while r·sinθ ≤ tanα·(d − r·cosθ), sinα = 1/d.
	 */
	const stemOf = (c: City, k: number) => {
		const cd = camera.position.length();
		camAxis.copy(camera.position).normalize();
		const cos = dirOf(c).dot(camAxis);
		if (cos < 1 / cd) return 0;
		const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
		const tan = (1 / Math.sqrt(Math.max(1e-6, cd * cd - 1))) * 0.995;
		const top = (tan * cd) / (sin + tan * cos);
		const room = top - surf(c) - 0.032 * k;
		return room < 0.008 * k ? 0 : Math.min(0.05 * k, room);
	};
	const placePins = () => {
		const k = pinScale();
		WORLD_CITIES.forEach((c, i) => {
			const dir = dirOf(c);
			const base = dir.clone().multiplyScalar(surf(c));
			const stemH = stemOf(c, k);
			const hidden = stemH === 0;
			dummy.position.copy(base);
			dummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
			dummy.scale.set(k * 0.1, stemH, k * 0.1);
			if (hidden) dummy.scale.setScalar(0);
			dummy.updateMatrix();
			stems.setMatrixAt(i, dummy.matrix);
			const big = (c === me ? 1.3 : 1) * (pop[c] ?? 1);
			const hr = hidden ? 0 : 0.015 * k * big;
			dummy.position.copy(base).addScaledVector(dir, stemH + hr * 0.6);
			dummy.scale.setScalar(hr);
			dummy.updateMatrix();
			heads.setMatrixAt(i, dummy.matrix);
			dummy.scale.setScalar(hr * 1.32);
			dummy.updateMatrix();
			rims.setMatrixAt(i, dummy.matrix);
		});
		stems.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = rims.instanceMatrix.needsUpdate = true;
		if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
	};
	const layoutPins = () => {
		const k = pinScale();
		placePins();
		meRing.visible = !!me;
		if (me) {
			const dir = dirOf(me);
			meRing.position.copy(dir).multiplyScalar(surf(me) + 0.0015);
			meRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
			meRing.scale.setScalar(0.03 * k);
		}
		let n = 0;
		for (const d of dotPlan) {
			const r = surf(d.c) + 0.003;
			dummy.position.set(...sp(d.ll, r));
			dummy.quaternion.identity();
			dummy.scale.setScalar((d.on ? 0.0042 : 0.003) * k);
			dummy.updateMatrix();
			dots.setMatrixAt(n, dummy.matrix);
			dots.setColorAt(n, tmpC.set(d.on ? '#ffd23f' : '#ffffff'));
			n++;
		}
		dots.count = n;
		dots.instanceMatrix.needsUpdate = true;
		if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
	};
	let lastScale = -1;
	const render = () => {
		if (disposed || width < 2 || height < 2) return;
		const k = pinScale();
		if (Math.abs(k - lastScale) > 0.002) {
			lastScale = k;
			layoutPins();
			if (Math.abs(k - arcK) / arcK > 0.15 && !flight) buildArcs();
		} else placePins();
		const d = camera.position.length();
		if (controls) controls.rotateSpeed = 0.15 + 0.55 * clamp((d - 1) / (fitDistance() - 1), 0, 1);
		// clouds thin out as you zoom in (close up they are just white blobs at the edge)
		cloudMat.opacity = clamp((d - 1.6) / 0.75, 0, 1);
		clouds.visible = cloudMat.opacity > 0.02;
		if (full && d < DETAIL_D) wantDetail();
		renderer.render(scene, camera);
		frames++;
		canvas.dataset.frames = String(frames);
		canvas.dataset.calls = String(renderer.info.render.calls);
		opts.onRender?.();
	};
	const frame = (now: number) => {
		raf = 0;
		for (const a of [...anims]) if (!a(now)) anims.delete(a);
		render();
		if (anims.size && !disposed) raf = requestAnimationFrame(frame);
	};
	const requestRender = () => {
		if (!raf && !disposed) raf = requestAnimationFrame(frame);
	};
	const animate = (a: Anim) => {
		anims.add(a);
		requestRender();
	};
	const relayout = () => {
		lastScale = -1;
		requestRender();
	};

	const moveCamera = (dir: THREE_NS.Vector3, d: number, ms = 900) => {
		if (camAnim) anims.delete(camAnim);
		camAnim = null;
		const toDir = dir.clone().normalize();
		const toD = clamp(d, MIN_D, maxD);
		if (opts.reducedMotion || ms <= 0) {
			setCam(toDir, toD);
			controls?.update();
			requestRender();
			return;
		}
		const fromDir = camera.position.clone().normalize();
		const fromD = camera.position.length();
		const q = new THREE.Quaternion().setFromUnitVectors(fromDir, toDir);
		const id = new THREE.Quaternion();
		const t0 = performance.now();
		const a: Anim = (now) => {
			const k = clamp((now - t0) / ms, 0, 1);
			const e = ease(k);
			setCam(fromDir.clone().applyQuaternion(new THREE.Quaternion().slerpQuaternions(id, q, e)), fromD + (toD - fromD) * e);
			if (k >= 1) {
				controls?.update();
				if (camAnim === a) camAnim = null;
				return false;
			}
			return true;
		};
		camAnim = a;
		animate(a);
	};

	controls?.addEventListener('change', requestRender);
	controls?.addEventListener('start', () => {
		if (camAnim) anims.delete(camAnim);
		camAnim = null;
	});

	const resize = () => {
		width = host.clientWidth;
		height = host.clientHeight;
		if (width < 2 || height < 2) return;
		const d = Math.min(window.devicePixelRatio || 1, 2);
		if (d !== renderer.getPixelRatio()) renderer.setPixelRatio(d);
		renderer.setSize(width, height, false);
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
		const fit = fitDistance();
		maxD = fit * (full ? 1.12 : 1.02);
		if (controls) controls.maxDistance = maxD;
		if (!posed) {
			posed = true;
			setCam(startDir(), fit);
			controls?.update();
		} else if (camera.position.length() > maxD) {
			setCam(camera.position, maxD);
			controls?.update();
		}
		relayout();
	};
	const ro = new ResizeObserver(resize);
	ro.observe(host);
	resize();
	buildArcs();

	// ---------------------------------------------------------------- taps
	const ray = new THREE.Raycaster();
	const ndc = new THREE.Vector2();
	const v3 = new THREE.Vector3();
	const project = (city: City): Projected => {
		const dir = dirOf(city);
		const k = pinScale();
		const stem = stemOf(city, k);
		v3.copy(dir).multiplyScalar(surf(city) + stem + 0.025 * k).project(camera);
		const camDir = camera.position.clone().normalize();
		// facing the camera, and not hidden behind the limb: the angle to the camera's view of the sphere
		// (a pin too close to the edge to stand counts as behind it)
		const front = stem > 0 ? dir.dot(camDir) - 1 / camera.position.length() : -1;
		const x = ((v3.x + 1) / 2) * width, y = ((1 - v3.y) / 2) * height;
		v3.copy(dir).multiplyScalar(surf(city)).project(camera);
		return { x, y, by: ((1 - v3.y) / 2) * height, front: clamp(front * 4, -1, 1) };
	};
	let down: { x: number; y: number; t: number; id: number } | null = null;
	const onDown = (e: PointerEvent) => {
		if (!e.isPrimary) return;
		down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
	};
	const onUp = (e: PointerEvent) => {
		const d = down;
		down = null;
		if (!d || d.id !== e.pointerId || !opts.onTap) return;
		if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7 || performance.now() - d.t > 600) return;
		const rect = canvas.getBoundingClientRect();
		const x = e.clientX - rect.left, y = e.clientY - rect.top;
		// pins first, generously (a thumb is not a mouse)
		let best: City | null = null, bestD = e.pointerType === 'mouse' ? 18 : 28;
		for (const c of WORLD_CITIES) {
			const p = project(c);
			if (p.front <= 0.1) continue;
			const dd = Math.hypot(p.x - x, p.y - y + 6);
			if (dd < bestD) { bestD = dd; best = c; }
		}
		if (best) return opts.onTap({ kind: 'city', city: best, x, y });
		ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
		ray.setFromCamera(ndc, camera);
		const hit = ray.intersectObjects([landMesh, ocean], false)[0];
		if (hit && hit.object === landMesh) {
			const c = countryAt(landWorld, lonLatOfPoint(hit.point.x, hit.point.y, hit.point.z));
			if (c) return opts.onTap({ kind: 'country', country: c, x, y });
		}
		opts.onTap({ kind: 'none' });
	};
	canvas.addEventListener('pointerdown', onDown);
	canvas.addEventListener('pointerup', onUp);

	// ---------------------------------------------------------------- flights
	let flight: { resolve: () => void } | null = null;
	const fwd = new THREE.Vector3(), upV = new THREE.Vector3(), rightV = new THREE.Vector3(), basis = new THREE.Matrix4();
	/** the shadow lies just above the highest land, so no coast hides it */
	const SHADOW_R = 1 + H_NG + 0.002;
	const camRight = new THREE.Vector3(), camUp = new THREE.Vector3(), shadowAt = new THREE.Vector3();
	const showPlane = (v: boolean) => {
		plane.visible = v;
		planeShadow.visible = v;
	};
	/** puts the plane at fractional index f along pts, nose along the path, and its shadow under it; returns its position */
	const placePlane = (pts: THREE_NS.Vector3[], f: number, size: number) => {
		const i = Math.max(0, Math.min(pts.length - 2, Math.floor(f)));
		const pos = pts[i].clone().lerp(pts[i + 1], Math.min(1, f - i));
		fwd.copy(pts[i + 1]).sub(pts[i]).normalize();
		upV.copy(pos).normalize();
		rightV.crossVectors(upV, fwd).normalize();
		upV.crossVectors(fwd, rightV).normalize();
		basis.makeBasis(rightV, upV, fwd);
		plane.quaternion.setFromRotationMatrix(basis);
		plane.position.copy(pos);
		plane.scale.setScalar(size);
		// the sun is up and to the left of the camera, so the shadow falls down and to the right, further the higher the plane
		const alt = Math.max(0, pos.length() - SHADOW_R) + size * 0.15;
		camRight.setFromMatrixColumn(camera.matrixWorld, 0);
		camUp.setFromMatrixColumn(camera.matrixWorld, 1);
		shadowAt.copy(pos).normalize().addScaledVector(camRight, alt * 0.8).addScaledVector(camUp, -alt * 0.8).normalize().multiplyScalar(SHADOW_R);
		planeShadow.position.copy(shadowAt);
		planeShadow.quaternion.copy(plane.quaternion);
		planeShadow.scale.set(size, size * 0.04, size);
		return { pos, i };
	};
	/** plane sizes: big enough to read at a glance (it was a tiny white cross) */
	const planeSize = (cruise?: number) => (full ? 0.1 : 0.15) * (cruise ? clamp(cruise / 3, 0.7, 1.15) : Math.max(0.6, Math.min(1, pinScale())));
	let parked: number | null = null;
	const park = (k: number | null) => {
		parked = k;
		const r = route;
		if (k === null || !r || r.from === r.to || flight) {
			showPlane(false);
			requestRender();
			return;
		}
		const pts = arcPoints(r.from, r.to, 160);
		camera.updateMatrixWorld();
		placePlane(pts, clamp(k, 0, 1) * (pts.length - 1), planeSize());
		showPlane(true);
		requestRender();
	};
	const fly = (r: JourneyRoute | null = route): Promise<void> => {
		if (!r || r.from === r.to || disposed) return Promise.resolve();
		flight?.resolve();
		const prev = route;
		route = r;
		buildArcs(true);
		routeMat.color.set(WORLD_PINS[r.to].color);
		const done = () => {
			showPlane(false);
			parked = null;
			routeMesh.geometry.setDrawRange(0, Infinity);
			route = prev && prev.from === r.from && prev.to === r.to ? prev : r;
			buildArcs();
			relayout();
		};
		if (opts.reducedMotion) {
			// no flight: straight to the view of both ends
			done();
			const v = routeView(r);
			moveCamera(v.dir, v.d, 0);
			opts.onLanded?.();
			opts.onRender?.();
			return Promise.resolve();
		}
		return new Promise<void>((resolve) => {
			const pts = arcPoints(r.from, r.to, 160);
			const ang = angleOf(r.from, r.to);
			const ms = 2600 + 2200 * (ang / Math.PI);
			const d0 = camera.position.length();
			const cruise = clamp(1.55 + ang * 2.1, 1.55, fitDistance());
			// the clock starts on the first frame: a frame's timestamp can be older than this call after a long task,
			// and a negative step once threw the camera over the North Pole
			let t0 = -1;
			let last = 0;
			const camDir = camera.position.clone().normalize();
			if (camAnim) anims.delete(camAnim);
			camAnim = null;
			if (controls) controls.enabled = false;
			let landedAt = 0;
			const finish = () => {
				if (controls) {
					controls.enabled = true;
					controls.update();
				}
				delete pop[r.to];
				flight = null;
				resolve();
			};
			flight = {
				resolve: () => {
					anims.delete(step);
					done();
					finish();
				}
			};
			const step: Anim = (now) => {
				if (t0 < 0) t0 = last = now;
				// slow frames (a busy phone) catch up in bigger steps; never a negative one
				const dt = clamp(now - last, 0, 400);
				last = Math.max(last, now);
				if (!landedAt) {
					const k = clamp((now - t0) / ms, 0, 1);
					const e = ease(k);
					const f = e * (pts.length - 1);
					const { pos, i } = placePlane(pts, f, planeSize(cruise));
					showPlane(true);
					// the trail behind the plane
					routeMesh.geometry.setDrawRange(0, Math.floor(f) * SIDES * 6);
					// the camera rides along, looking a little ahead
					const want = pos.clone().normalize().lerp(pts[Math.min(pts.length - 1, i + 12)].clone().normalize(), 0.5).normalize();
					camDir.lerp(want, 1 - Math.exp(-dt / 260)).normalize();
					const d = k < 0.2 ? d0 + (cruise - d0) * ease(k / 0.2) : cruise;
					setCam(camDir, d);
					if (k >= 1) {
						landedAt = now;
						showPlane(false);
						routeMesh.geometry.setDrawRange(0, Infinity);
						opts.onLanded?.();
						// pull back to show where you came from and where you are now
						const v = routeView(r);
						moveCamera(v.dir, v.d, 1300);
					}
					return true;
				}
				// a little bounce on the pin you landed at
				const k = clamp((now - landedAt) / 650, 0, 1);
				pop[r.to] = 1 + 0.9 * Math.sin(Math.PI * k) * (1 - k * 0.5);
				lastScale = -1;
				if (k >= 1) {
					done();
					finish();
					return false;
				}
				return true;
			};
			animate(step);
		});
	};
	// ---------------------------------------------------------------- the controller
	const ctl: GlobeController = {
		canvas,
		project,
		radiusPx() {
			const d = camera.position.length();
			const ang = Math.asin(clamp(1 / d, -1, 1));
			const half = ((FOV / 2) * Math.PI) / 180;
			return (Math.tan(ang) / Math.tan(half)) * (height / 2);
		},
		setRoute(r) {
			route = r;
			buildArcs();
			if (parked !== null) park(parked);
			requestRender();
		},
		setHighlight(d) {
			if (d === highlight) return;
			highlight = d;
			paintHighlight();
			requestRender();
		},
		setMe(c) {
			me = c;
			buildArcs();
			relayout();
		},
		setStats(s) {
			stats = s;
			planDots();
			relayout();
		},
		fly,
		park,
		focus(target, zoom) {
			const dir = typeof target === 'string' ? dirOf(target) : new THREE.Vector3(...sp(target, 1));
			let d = camera.position.length();
			if (typeof zoom === 'number') d = zoom;
			else if (zoom) {
				const half = ((FOV / 2) * Math.PI) / 180;
				const short = Math.min(Math.tan(half), Math.tan(half) * camera.aspect);
				d = 1 + ((zoom.span * Math.PI) / 180) / short;
			}
			moveCamera(dir, d);
		},
		zoomBy(f, toward) {
			const d = camera.position.length();
			const dir = camera.position.clone().normalize();
			// zooming in leans towards the city that matters (if it is in view), not into the middle of the Sahara
			if (f < 1 && toward) {
				const t = typeof toward === 'string' ? dirOf(toward) : new THREE.Vector3(...sp(toward, 1)).normalize();
				if (t.dot(dir) > 1 / d + 0.05) dir.lerp(t, 0.75).normalize();
			}
			moveCamera(dir, d * f, 320);
		},
		zoom: () => ({ d: camera.position.length(), min: MIN_D, max: maxD }),
		resize,
		requestRender,
		info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, frames }),
		dispose() {
			if (disposed) return;
			disposed = true;
			flight?.resolve();
			if (raf) cancelAnimationFrame(raf);
			raf = 0;
			anims.clear();
			ro.disconnect();
			canvas.removeEventListener('pointerdown', onDown);
			canvas.removeEventListener('pointerup', onUp);
			canvas.removeEventListener('webglcontextlost', onLost);
			disposeControls();
			const geos = new Set<THREE_NS.BufferGeometry>();
			const mats = new Set<THREE_NS.Material>();
			scene.traverse((o) => {
				const m = o as THREE_NS.Mesh;
				if (m.geometry) geos.add(m.geometry);
				if (m.material) for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
			});
			for (const g of geos) g.dispose();
			for (const m of mats) m.dispose();
			for (const im of [stems, heads, rims, dots]) im.dispose();
			grad.dispose();
			renderer.renderLists.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
			canvas.remove();
		}
	};
	return ctl;
}
