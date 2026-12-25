/**
 * 3D layout for each city, from its real-geography map (map.ts: OpenStreetMap water, roads,
 * parks, airports) plus procedural filler. Pure data, no three.js here. World units: 1 unit ≈ a
 * small building. The 2D map's 360×300 box maps to a 60×50 world centred on the origin, y up,
 * and the slab (±35 × ±30) shows the map's x -30..390, y -30..330.
 *
 * Water, shore, parks and airport grounds are rasterised once into a GroundMask (10 cells per
 * unit): the scene draws the ground from it and every "is this wet?" question reads it, so what
 * the layout avoids is exactly what is drawn.
 */
import type { City } from './types';
import type { CityMap } from './map';
import { PLACES, type Part } from './places';
import { BILLBOARD_SLOTS, SEA_PLOTS } from './config';
import type { Lot } from './lotTypes';

export type BuildingKind =
	| 'office' | 'tower' | 'house' | 'shop' | 'mall' | 'club' | 'library' | 'gov' | 'kiosk' | 'airport' | 'church' | 'hospital';

export interface Vec2 { x: number; z: number }
export interface PinObj extends Vec2 {
	key: string; name: string; emoji: string; kind: BuildingKind; h: number; rot: number; parts: Part[]; billboard: boolean;
	/** the place really lies beyond the slab, this far from the city centre (km): the pin stands at the edge */
	km?: number;
	/** for an off-map place: which way it really lies from the centre (radians; 0 east, π/2 south) */
	dir?: number;
}
export interface Filler extends Vec2 {
	w: number; d: number; h: number; color: number; roof: boolean; rot: number;
	/** the Kenney model (picked from its footprint); fillerModel() picks one when missing */
	model?: string;
	/**
	 * CITY-ALIVE §7.4: a lot of the frozen registry (lots.ts) carries its id (`b-xxxxx`) and category; a block of the
	 * generator (no registry: the build script, the dev fallback) a temporary `f-<n>` and no category
	 */
	id?: string;
	cat?: string;
	/** it stands in a row along a road, facing it (the street pass) */
	front?: boolean;
	/** the front door (world units): the middle of the front face, 0.25 out; where you stand and trips end */
	door?: Vec2;
}
export interface Tree extends Vec2 { kind: 'round' | 'cone' | 'palm'; s: number; rot: number }
export interface BillboardObj extends Vec2 {
	rot: number; slot: string | null; w: number; h: number; size: 'mega' | 'default' | 'street';
	/** the place whose board it is (its billboard widget); none for the extra boards along the big roads */
	place?: string;
}
/** A raised stretch of road (a bridge deck): full height from s0 to s1 (arc length), sloping down over `ramp` on each side. */
export interface Lift { s0: number; s1: number; ramp: number }
export type RoadClass = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'rail' | 'light_rail';
export interface Road {
	pts: Vec2[];
	width: number;
	kind: 'road' | 'rail';
	cls: RoadClass;
	name?: string;
	/** arc length at each point, and the total */
	cum: number[];
	len: number;
	/** raised stretches: OSM bridges over water, and anywhere else the road crosses wide water */
	lift: Lift[];
}
/** a filled area: rings[0] the outline, the rest holes (islands); even-odd */
export interface Area { kind: string; name?: string; rings: Vec2[][] }
/** water OSM only has as a line (a bayou, a creek): a ribbon `width` wide */
export interface River { pts: Vec2[]; width: number }
export interface Runway { pts: Vec2[]; width: number }
export interface Airport { rings: Vec2[][]; runways: Runway[] }
export interface GroundLabel extends Vec2 { text: string; rot: number; size: number; water?: boolean }
/**
 * A city's signature structure (map.ts LANDMARKS) where it fits: rot turns it (for Tower Bridge, the line
 * across the river), half is the bridge's half span, r the footprint kept clear around it.
 */
export interface Landmark extends Vec2 { kind: 'cnTower' | 'towerBridge' | 'asoRock'; name: string; rot: number; half: number; r: number }
/**
 * The ground as a raster over the slab: `res` cells per world unit, cell (0, 0) at the slab's
 * north-west corner (x -SLAB.x, z -SLAB.z), rows running south. Four bytes per cell, smoothed so
 * 128 is the edge: water, shore band, parks and woods, airport grounds (see MASK).
 */
export interface GroundMask {
	res: number;
	w: number;
	h: number;
	data: Uint8Array;
	/** 1 per cell where the drawn water is (data's water ≥ 128): the fast water test */
	wetCell: Uint8Array;
}
export const MASK = { water: 0, shore: 1, green: 2, airport: 3 } as const;

/** The slab the city sits on (world units): x ±35, z ±30. Water and roads are clipped to it. */
export const SLAB = { x: 35, z: 30 };
/** top of a road at ground level, and how far a bridge deck rises above it */
export const ROAD_TOP = 0.1;
export const DECK_RISE = 0.5;
/** road widths (world units) by class, before the city's own scale (CITY_ROAD_K) */
export const ROAD_W: Record<RoadClass, number> = { motorway: 0.95, trunk: 0.82, primary: 0.68, secondary: 0.56, rail: 0.34, light_rail: 0.3 };
/** each city's road scale: London's dense A-road net beside a narrow Thames gets slimmer roads */
export const CITY_ROAD_K: Record<City, number> = { lagos: 1, abuja: 0.95, ph: 0.95, london: 0.82, toronto: 0.95, houston: 0.95 };
/** the map camera looks north from a little east of south: a board turned this way faces it */
export const CAM_YAW = Math.atan2(3.75, 26.25);

/** 0 on the ground, 1 on a full-height deck, in between on a ramp */
export function liftAt(r: Road, s: number): number {
	let k = 0;
	for (const l of r.lift) {
		if (s >= l.s0 && s <= l.s1) return 1;
		const d = s < l.s0 ? l.s0 - s : s - l.s1;
		if (d < l.ramp) k = Math.max(k, 1 - d / l.ramp);
	}
	// ease the ramp so the deck meets the road without a kink
	return k * k * (3 - 2 * k);
}
/** road surface height at arc length s */
export const roadTopAt = (r: Road, s: number) => ROAD_TOP + DECK_RISE * liftAt(r, s);
/** point and heading on a polyline (with its arc lengths) at arc length s */
function pointOn(pts: Vec2[], cum: number[], len: number, s: number): { x: number; z: number; dx: number; dz: number } {
	const c = Math.max(0, Math.min(len, s));
	let lo = 0, hi = pts.length - 2;
	// binary search: real roads have hundreds of points
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (cum[mid] <= c) lo = mid;
		else hi = mid - 1;
	}
	const i = Math.max(0, lo);
	const a = pts[i], b = pts[i + 1] ?? pts[i];
	const l = cum[i + 1] - cum[i] || 1;
	const k = (c - cum[i]) / l;
	return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l };
}
/** point and heading on a road polyline at arc length s */
export const roadPoint = (r: Road, s: number) => pointOn(r.pts, r.cum, r.len, s);

export interface Layout {
	city: City;
	water: Area[];
	rivers: River[];
	green: Area[];
	airports: Airport[];
	roads: Road[];
	pins: PinObj[];
	fillers: Filler[];
	trees: Tree[];
	billboards: BillboardObj[];
	groundLabels: GroundLabel[];
	/** boats, docks */
	props: PropObj[];
	/** CN Tower, Tower Bridge, Aso Rock... */
	landmarks: Landmark[];
	/** the corner of the rentable sea-plot grid (Lagos): the open lagoon nearest SEA_PLOTS.origin */
	seaPlots: Vec2 | null;
	/** where the camera may pan (the target point) */
	bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
	/** the map data's credit line ("© OpenStreetMap contributors"), shown wherever it is drawn */
	attribution: string;
	/** the ground raster the scene draws: water, shore, parks, airports */
	ground: GroundMask;
	/** is this ground point on water (lagoon, sea, lake, river)? Exactly what the scene draws. */
	isWater: (p: Vec2) => boolean;
	/** distance from p to the nearest road or runway surface edge (negative inside), searched up to `reach` */
	roadDist: (p: Vec2, reach?: number) => number;
	/** CITY-ALIVE §7.4: the filler buildings are the city's registry lots (false: the generator's blocks) */
	registry: boolean;
	/** registry lots not drawn because something new (a venue, a board, a label) now stands there */
	hiddenLots: string[];
}

const SCALE = 6;
export const toWorld = (px: number, py: number): Vec2 => ({ x: (px - 180) / SCALE, z: (py - 150) / SCALE });

function mulberry32(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function pointInPoly(p: Vec2, poly: Vec2[]): boolean {
	let inside = false;
	for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
		const a = poly[i], b = poly[j];
		if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
	}
	return inside;
}
/** even-odd over an area's rings (outline and holes) */
export function inRings(p: Vec2, rings: Vec2[][]): boolean {
	let inside = false;
	for (const r of rings) if (pointInPoly(p, r)) inside = !inside;
	return inside;
}

function distToSeg(p: Vec2, a: Vec2, b: Vec2): number {
	const dx = b.x - a.x, dz = b.z - a.z;
	const l2 = dx * dx + dz * dz;
	let t = l2 ? ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2 : 0;
	t = Math.max(0, Math.min(1, t));
	const px = a.x + t * dx - p.x, pz = a.z + t * dz - p.z;
	return Math.hypot(px, pz);
}

/** a uniform grid over line segments, for "how far to the nearest road" on real road networks */
class SegGrid {
	private cells = new Map<number, number[]>();
	private segs: { a: Vec2; b: Vec2; hw: number }[] = [];
	private stamp: number[] = [];
	private tick = 0;
	constructor(private cell = 2) {}
	private key(i: number, j: number) { return (i + 512) * 1024 + (j + 512); }
	add(a: Vec2, b: Vec2, hw: number) {
		const id = this.segs.length;
		this.segs.push({ a, b, hw });
		this.stamp.push(0);
		const c = this.cell;
		const i0 = Math.floor((Math.min(a.x, b.x) - hw) / c), i1 = Math.floor((Math.max(a.x, b.x) + hw) / c);
		const j0 = Math.floor((Math.min(a.z, b.z) - hw) / c), j1 = Math.floor((Math.max(a.z, b.z) + hw) / c);
		for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
			const k = this.key(i, j);
			const l = this.cells.get(k);
			if (l) l.push(id);
			else this.cells.set(k, [id]);
		}
	}
	private each(p: Vec2, reach: number, fn: (s: { a: Vec2; b: Vec2; hw: number }) => boolean | void) {
		const c = this.cell;
		this.tick++;
		const i0 = Math.floor((p.x - reach) / c), i1 = Math.floor((p.x + reach) / c);
		const j0 = Math.floor((p.z - reach) / c), j1 = Math.floor((p.z + reach) / c);
		for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
			const l = this.cells.get(this.key(i, j));
			if (!l) continue;
			for (const id of l) {
				if (this.stamp[id] === this.tick) continue;
				this.stamp[id] = this.tick;
				if (fn(this.segs[id]) === true) return;
			}
		}
	}
	/** distance from p to the nearest segment's edge (centre distance minus half width), or `reach` if none is nearer */
	dist(p: Vec2, reach = 8): number {
		let best = reach;
		this.each(p, reach, (s) => {
			const d = distToSeg(p, s.a, s.b) - s.hw;
			if (d < best) best = d;
		});
		return best;
	}
	/** is a segment running alongside p (heading d, within 25°) closer than its half width plus `extra`? */
	alongside(p: Vec2, d: Vec2, extra: number): boolean {
		let hit = false;
		this.each(p, extra + 1.2, (s) => {
			if (distToSeg(p, s.a, s.b) - s.hw >= extra) return;
			const sx = s.b.x - s.a.x, sz = s.b.z - s.a.z;
			const l = Math.hypot(sx, sz) || 1;
			if (Math.abs((sx * d.x + sz * d.z) / l) > 0.9) { hit = true; return true; }
		});
		return hit;
	}
}

// ---------------- the ground raster ----------------

const MASK_RES = 10;
/** fills the even-odd inside of `rings` (world units) into a w×h byte grid: 255 where a cell's centre is inside */
function fillRings(buf: Uint8Array, w: number, h: number, res: number, rings: Vec2[][]) {
	let minZ = Infinity, maxZ = -Infinity;
	for (const r of rings) for (const p of r) { if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z; }
	const j0 = Math.max(0, Math.ceil((minZ + SLAB.z) * res - 0.5)), j1 = Math.min(h - 1, Math.ceil((maxZ + SLAB.z) * res - 0.5) - 1);
	if (j1 < j0) return;
	const rows: number[][] = Array.from({ length: j1 - j0 + 1 }, () => []);
	for (const r of rings) {
		for (let i = 0, n = r.length; i < n; i++) {
			const a = r[i], b = r[(i + 1) % n];
			if (a.z === b.z) continue;
			const lo = Math.min(a.z, b.z), hi = Math.max(a.z, b.z);
			const ja = Math.max(j0, Math.ceil((lo + SLAB.z) * res - 0.5)), jb = Math.min(j1, Math.ceil((hi + SLAB.z) * res - 0.5) - 1);
			for (let j = ja; j <= jb; j++) {
				const zc = (j + 0.5) / res - SLAB.z;
				rows[j - j0].push(a.x + ((b.x - a.x) * (zc - a.z)) / (b.z - a.z));
			}
		}
	}
	for (let j = j0; j <= j1; j++) {
		const xs = rows[j - j0];
		if (xs.length < 2) continue;
		xs.sort((p, q) => p - q);
		for (let k = 0; k + 1 < xs.length; k += 2) {
			const i0 = Math.max(0, Math.ceil((xs[k] + SLAB.x) * res - 0.5)), i1 = Math.min(w - 1, Math.ceil((xs[k + 1] + SLAB.x) * res - 0.5) - 1);
			if (i1 >= i0) buf.fill(255, j * w + i0, j * w + i1 + 1);
		}
	}
}
/** a thick line (round caps) of half width hw */
function stampLine(buf: Uint8Array, w: number, h: number, res: number, pts: Vec2[], hw: number) {
	for (let s = 0; s + 1 < pts.length; s++) {
		const a = pts[s], b = pts[s + 1];
		const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - hw + SLAB.x) * res)), i1 = Math.min(w - 1, Math.floor((Math.max(a.x, b.x) + hw + SLAB.x) * res));
		const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - hw + SLAB.z) * res)), j1 = Math.min(h - 1, Math.floor((Math.max(a.z, b.z) + hw + SLAB.z) * res));
		for (let j = j0; j <= j1; j++) {
			const cz = (j + 0.5) / res - SLAB.z;
			for (let i = i0; i <= i1; i++) {
				if (buf[j * w + i]) continue;
				if (distToSeg({ x: (i + 0.5) / res - SLAB.x, z: cz }, a, b) <= hw) buf[j * w + i] = 255;
			}
		}
	}
}
/**
 * Binary (0 / 255) square dilation by r cells, separable, linear time: a cell is set if a set cell lies
 * within r along the row, then along the column. Shrinking is growing the complement, so cells beyond
 * the slab count as set when shrinking (water reaching the slab's edge stays put).
 */
function grow(buf: Uint8Array, w: number, h: number, r: number) {
	const tmp = new Uint8Array(buf.length);
	for (let j = 0; j < h; j++) {
		const o = j * w;
		let last = -1e9;
		for (let i = 0; i < w; i++) { if (buf[o + i]) last = i; if (i - last <= r) tmp[o + i] = 255; }
		last = 1e9;
		for (let i = w - 1; i >= 0; i--) { if (buf[o + i]) last = i; if (last - i <= r) tmp[o + i] = 255; }
	}
	// the column passes walk rows in order (cache friendly), one "last set row" per column
	buf.fill(0);
	const last = new Int32Array(w).fill(-1e9);
	for (let j = 0; j < h; j++) {
		const o = j * w;
		for (let i = 0; i < w; i++) { if (tmp[o + i]) last[i] = j; if (j - last[i] <= r) buf[o + i] = 255; }
	}
	last.fill(1e9);
	for (let j = h - 1; j >= 0; j--) {
		const o = j * w;
		for (let i = 0; i < w; i++) { if (tmp[o + i]) last[i] = j; if (last[i] - j <= r) buf[o + i] = 255; }
	}
}
function shrink(buf: Uint8Array, w: number, h: number, r: number) {
	for (let i = 0; i < buf.length; i++) buf[i] = buf[i] ? 0 : 255;
	grow(buf, w, h, r);
	for (let i = 0; i < buf.length; i++) buf[i] = buf[i] ? 0 : 255;
}
/** a [1 2 1] blur in both directions */
function blur(buf: Uint8Array, w: number, h: number) {
	const tmp = new Uint8Array(buf.length);
	for (let j = 0; j < h; j++) {
		const o = j * w;
		tmp[o] = (3 * buf[o] + buf[o + 1] + 2) >> 2;
		for (let i = 1; i < w - 1; i++) tmp[o + i] = (buf[o + i - 1] + 2 * buf[o + i] + buf[o + i + 1] + 2) >> 2;
		tmp[o + w - 1] = (buf[o + w - 2] + 3 * buf[o + w - 1] + 2) >> 2;
	}
	for (let j = 0; j < h; j++) {
		const o = j * w, up = Math.max(0, j - 1) * w, dn = Math.min(h - 1, j + 1) * w;
		for (let i = 0; i < w; i++) buf[o + i] = (tmp[up + i] + 2 * tmp[o + i] + tmp[dn + i] + 2) >> 2;
	}
}
function* buildMask(water: Area[], rivers: River[], green: Area[], airports: Airport[]): Generator<void, GroundMask, void> {
	const res = MASK_RES, w = Math.round(SLAB.x * 2 * res), h = Math.round(SLAB.z * 2 * res);
	const N = w * h;
	const wet = new Uint8Array(N);
	for (const a of water) fillRings(wet, w, h, res, a.rings);
	// tidy the shore: slivers of land under ~0.4 units (piers, jetties, slips) close up; the blur below drops
	// water slivers under ~0.2 units (ditches, drains)
	grow(wet, w, h, 2);
	yield;
	shrink(wet, w, h, 2);
	// ...but every island the data has stays land, however slim (the Toronto Islands, the lagoon's islets)
	const isle = new Uint8Array(N);
	for (const a of water) for (const r of a.rings.slice(1)) fillRings(isle, w, h, res, [r]);
	for (let i = 0; i < N; i++) if (isle[i]) wet[i] = 0;
	yield;
	// rivers OSM only has as lines, and a minimum width for the big ones: after the tidy, so they survive it
	for (const r of rivers) stampLine(wet, w, h, res, r.pts, r.width / 2);
	// the shore band: 0.3 units of beach round the water, only a sliver round the islands (or a slim one is all beach)
	const shore = wet.slice();
	grow(shore, w, h, 3);
	if (isle.some((v) => v)) {
		const rim = wet.slice();
		grow(rim, w, h, 1);
		for (let i = 0; i < N; i++) if (isle[i]) shore[i] = rim[i];
	}
	yield;
	const park = new Uint8Array(N);
	for (const g of green) fillRings(park, w, h, res, g.rings);
	const apt = new Uint8Array(N);
	for (const a of airports) fillRings(apt, w, h, res, a.rings);
	const data = new Uint8Array(N * 4);
	const chans = [wet, shore, park, apt];
	for (let ch = 0; ch < 4; ch++) {
		const buf = chans[ch];
		if (ch >= 2 && !buf.some((v) => v)) continue;
		yield;
		blur(buf, w, h);
		// the water's edge is the one you look at: a second pass rounds it
		if (ch === 0) blur(buf, w, h);
		for (let i = 0; i < N; i++) data[i * 4 + ch] = buf[i];
	}
	// the water test reads this: one byte per cell, set where the drawn water is
	const wetCell = new Uint8Array(N);
	for (let i = 0; i < N; i++) wetCell[i] = data[i * 4] >= 128 ? 1 : 0;
	return { res, w, h, data, wetCell };
}
/** a mask channel at a world point, bilinear like the GPU samples it: 0–255, 128 on the edge */
export function maskAt(m: GroundMask, ch: number, x: number, z: number): number {
	const fx = (x + SLAB.x) * m.res - 0.5, fz = (z + SLAB.z) * m.res - 0.5;
	const i = Math.floor(fx), j = Math.floor(fz);
	const tx = fx - i, tz = fz - j;
	const i0 = Math.max(0, Math.min(m.w - 1, i)), i1 = Math.max(0, Math.min(m.w - 1, i + 1));
	const r0 = Math.max(0, Math.min(m.h - 1, j)) * m.w, r1 = Math.max(0, Math.min(m.h - 1, j + 1)) * m.w;
	const d = m.data;
	const a = d[4 * (r0 + i0) + ch], b = d[4 * (r0 + i1) + ch], c = d[4 * (r1 + i0) + ch], e = d[4 * (r1 + i1) + ch];
	const top = a + (b - a) * tx, bot = c + (e - c) * tx;
	return top + (bot - top) * tz;
}

/** is any water within r of p? (the centre, and two rings of eight: a creek can't slip between the samples) */
export function wetWithin(isWater: (p: Vec2) => boolean, p: Vec2, r: number): boolean {
	if (isWater(p)) return true;
	for (const k of r > 0.6 ? [0.34, 0.67, 1] : r > 0.3 ? [0.5, 1] : [1]) {
		for (let i = 0; i < 8; i++) {
			const a = (i / 8) * Math.PI * 2 + k;
			if (isWater({ x: p.x + Math.cos(a) * r * k, z: p.z + Math.sin(a) * r * k })) return true;
		}
	}
	return false;
}

/** Bounding box [x, y, z] of each Kenney model in its own units (measured from the GLBs), so layout checks know real footprints. */
export const MODEL_DIMS: Record<string, [number, number, number]> = {
	'car/sedan.glb': [1.5, 1.3, 2.55], 'car/suv.glb': [1.5, 1.3, 2.7], 'car/taxi.glb': [1.5, 1.5, 2.75], 'car/van.glb': [1.5, 1.35, 2.75],
	'commercial/building-a.glb': [0.884, 1.293, 0.94], 'commercial/building-b.glb': [0.97, 1.293, 0.94], 'commercial/building-c.glb': [0.884, 0.893, 1.09],
	'commercial/building-d.glb': [0.84, 1.293, 0.9], 'commercial/building-e.glb': [1.64, 0.893, 1.008], 'commercial/building-g.glb': [0.97, 1.693, 0.922],
	'commercial/building-h.glb': [0.884, 1.293, 1.008], 'commercial/building-k.glb': [2.084, 1.47, 0.942],
	'commercial/building-skyscraper-a.glb': [1.36, 2.88, 1.36], 'commercial/building-skyscraper-b.glb': [1.36, 4.48, 1.36],
	'commercial/building-skyscraper-c.glb': [1.28, 4.08, 1.388], 'commercial/building-skyscraper-e.glb': [1.295, 4.08, 1.242],
	'commercial/detail-awning-wide.glb': [0.8, 0.4, 0.148], 'commercial/detail-parasol-a.glb': [0.346, 0.45, 0.4], 'commercial/detail-parasol-b.glb': [0.346, 0.45, 0.4],
	'nature/tree_palmBend.glb': [0.935, 1.38, 1.013], 'nature/tree_palmTall.glb': [1.034, 1.356, 1.034],
	'pirate/boat-row-small.glb': [2.749, 0.848, 2.372], 'pirate/structure-platform-dock.glb': [2.5, 1.312, 2.513],
	'suburban/building-type-a.glb': [1.3, 0.834, 1.028], 'suburban/building-type-c.glb': [1.286, 1.034, 1.028], 'suburban/building-type-f.glb': [1.428, 1.138, 1.406],
	'suburban/building-type-k.glb': [0.921, 1.15, 1.02], 'suburban/building-type-t.glb': [1.314, 1.156, 1.406], 'suburban/planter.glb': [0.4, 0.177, 0.3],
	'suburban/tree-large.glb': [0.21, 0.767, 0.243], 'suburban/tree-small.glb': [0.21, 0.567, 0.243]
};
/** where a pin's part stands in the world (the scene turns parts with the pin) */
export function partPos(p: { x: number; z: number; rot: number }, part: Part): Vec2 {
	const cos = Math.cos(p.rot), sin = Math.sin(p.rot);
	const dx = part.dx ?? 0, dz = part.dz ?? 0;
	return { x: p.x + dx * cos + dz * sin, z: p.z - dx * sin + dz * cos };
}
/** half the larger side of a part's footprint, at the height it is drawn */
export function partRadius(part: Part): number {
	const d = MODEL_DIMS[part.model];
	if (!d) return 0.5;
	const s = part.height / d[1];
	// trees: the crown is wider than the trunk box says
	return part.model.includes('tree') ? 0.45 * part.height : (Math.max(d[0], d[2]) * s) / 2;
}
/** where the player's figure and parked car stand, relative to Home */
export const HOME_SPOTS = { me: { dx: -1.9, dz: 1.3 }, car: { dx: 2.2, dz: 1.6 } };
/** parts that belong on the water's edge */
const wetOk = (model: string) => model.includes('boat') || model.includes('dock');

const PALETTE = [0xf1f2f4, 0xe5e8ec, 0xd5dae1, 0xc8ced8, 0xf6e7c1, 0xf3c33d, 0xe7a65b, 0xb7c9e6, 0xe9d1c4];
/** the city's high-rise cores: filler blocks near these places are often towers */
const CORE: Record<City, string[]> = {
	lagos: ['marina', 'ekoHotel', 'quilox', 'balogun'],
	abuja: ['cbd', 'transcorp', 'secretariat'],
	ph: ['phGra', 'phMall'],
	london: ['canary', 'shoreditch', 'oxford'],
	toronto: ['bay', 'downtown', 'eaton', 'ttc'],
	houston: ['downtown', 'midtown', 'medcenter', 'galleria']
};
/** places that get a boat on the water beside them */
const BOATS: Record<City, string[]> = {
	lagos: ['boat', 'marina', 'unilag', 'elegushi'],
	abuja: ['jabi'],
	ph: ['bonny', 'creekRoad'],
	london: ['canary', 'tube'],
	toronto: ['bay', 'downtown'],
	houston: []
};
/**
 * Filler blocks per city: each is ~1–1.7k triangles, so this is the city's triangle budget. The
 * ones nearest the places (and the city's high-rise cores) win; the rest of the map gets trees.
 */
export const MAX_FILLERS = 118;

/** how wide a label's words run on the ground (world units, either side of its centre) */
export const labelHalf = (text: string, size: number) => Math.min(5.8, text.length * 0.46 + 0.3) * size;

/** a stretch of real road before it is split, deduplicated and given decks */
interface Proto { kind: 'road' | 'rail'; cls: RoadClass; name?: string; pts: Vec2[]; cum: number[]; len: number; width: number; decks: [number, number][] }
const RANK: Record<RoadClass, number> = { motorway: 0, trunk: 1, primary: 2, secondary: 3, rail: 4, light_rail: 5 };
function arcLengths(pts: Vec2[]) {
	const cum = [0];
	for (let i = 0; i + 1 < pts.length; i++) cum.push(cum[i] + Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z));
	return cum;
}
/** the stretch of p from arc length s0 to s1, decks carried over */
function subProto(p: Proto, s0: number, s1: number): Proto {
	if (s0 <= 1e-6 && s1 >= p.len - 1e-6) return p;
	const a = pointOn(p.pts, p.cum, p.len, s0), b = pointOn(p.pts, p.cum, p.len, s1);
	const pts: Vec2[] = [{ x: a.x, z: a.z }];
	for (let i = 0; i < p.pts.length; i++) if (p.cum[i] > s0 + 1e-6 && p.cum[i] < s1 - 1e-6) pts.push(p.pts[i]);
	pts.push({ x: b.x, z: b.z });
	const cum = arcLengths(pts);
	const decks = p.decks
		.map(([d0, d1]) => [Math.max(d0, s0) - s0, Math.min(d1, s1) - s0] as [number, number])
		.filter(([d0, d1]) => d1 - d0 > 0.05);
	return { ...p, pts, cum, len: cum[cum.length - 1], decks };
}

/**
 * The layout of a city, built once per map and then reused (opening /play again, travelling back). `lots`: the city's
 * frozen registry (lots.ts lotsOf; CITY-ALIVE §2.1): the filler buildings are exactly those lots. Without it (the
 * build script that cuts the registry, a dev fallback) the generator places its own blocks.
 */
const layoutCache = new WeakMap<CityMap, Layout>();
const fits = (l: Layout | undefined, city: City, lots: readonly Lot[] | null | undefined): l is Layout => !!l && l.city === city && l.registry === !!lots?.length;
export function layoutFor(city: City, map: CityMap, lots: readonly Lot[] | null = null): Layout {
	let l = layoutCache.get(map);
	if (!fits(l, city, lots)) {
		l = buildLayout(city, map, lots);
		layoutCache.set(map, l);
	}
	return l;
}
const layoutPending = new WeakMap<CityMap, Promise<Layout>>();
/** layoutFor, a step per task: the page keeps drawing while a city is laid out */
export function layoutForAsync(city: City, map: CityMap, lots: readonly Lot[] | null = null): Promise<Layout> {
	const have = layoutCache.get(map);
	if (fits(have, city, lots)) return Promise.resolve(have);
	let p = layoutPending.get(map);
	if (!p) {
		p = new Promise<Layout>((resolve, reject) => {
			const steps = layoutSteps(city, map, lots);
			const step = () => {
				try {
					const r = steps.next();
					if (r.done) {
						layoutCache.set(map, r.value);
						layoutPending.delete(map);
						resolve(r.value);
					} else setTimeout(step, 0);
				} catch (e) {
					layoutPending.delete(map);
					reject(e);
				}
			};
			step();
		});
		layoutPending.set(map, p);
	}
	return p;
}

/** Lays a city out from its map (see layoutFor / layoutForAsync, which keep the result); `lots` as layoutFor. */
export function buildLayout(city: City, map: CityMap, lots: readonly Lot[] | null = null): Layout {
	const steps = layoutSteps(city, map, lots);
	for (;;) {
		const r = steps.next();
		if (r.done) return r.value;
	}
}
/** the layout as a few steps of a few dozen ms each (on a desktop), so a phone can draw frames between them */
function* layoutSteps(city: City, map: CityMap, lots: readonly Lot[] | null = null): Generator<void, Layout, void> {
	const rng = mulberry32(city.length * 1000 + city.charCodeAt(0) * 7 + city.charCodeAt(1));
	const W = (p: { x: number; y: number }) => toWorld(p.x, p.y);
	const onSlabPt = (p: Vec2) => Math.abs(p.x) <= SLAB.x && Math.abs(p.z) <= SLAB.z;

	// ---------- the ground: water (with islands), rivers, parks, airports, as one raster ----------
	const water: Area[] = map.water.map((a) => ({ kind: a.kind, ...(a.name ? { name: a.name } : {}), rings: a.rings.map((r) => r.map(W)) }));
	const rivers: River[] = map.rivers.map((r) => ({ pts: r.pts.map(W), width: r.width / SCALE }));
	const green: Area[] = map.green.map((g) => ({ kind: g.kind, rings: g.rings.map((r) => r.map(W)) }));
	const airports: Airport[] = map.airports.map((a) => ({ rings: a.rings.map((r) => r.map(W)), runways: a.runways.map((w) => ({ pts: w.pts.map(W), width: Math.max(0.45, Math.min(0.9, w.width / SCALE)) })) }));
	const ground = yield* buildMask(water, rivers, green, airports);
	const gw = ground.w, gh = ground.h, gres = ground.res, wetCell = ground.wetCell;
	const isWater = (p: Vec2) => {
		const i = Math.floor((p.x + SLAB.x) * gres), j = Math.floor((p.z + SLAB.z) * gres);
		return i >= 0 && j >= 0 && i < gw && j < gh && wetCell[j * gw + i] === 1;
	};
	const nearWater = (p: Vec2, r: number) => wetWithin(isWater, p, r);
	const greenAt = (p: Vec2) => onSlabPt(p) && maskAt(ground, MASK.green, p.x, p.z) >= 128;
	const onAirport = (p: Vec2) => onSlabPt(p) && maskAt(ground, MASK.airport, p.x, p.z) >= 110;

	yield;
	// ---------- roads and railways: one road where OSM has two carriageways, decks over water ----------
	const kRoad = CITY_ROAD_K[city];
	const protos: Proto[] = map.roads.map((m) => {
		const pts = m.pts.map(W);
		const cum = arcLengths(pts);
		const cls = m.cls as RoadClass;
		return {
			kind: m.kind, cls, ...(m.name ? { name: m.name } : {}), pts, cum, len: cum[cum.length - 1],
			width: (ROAD_W[cls] ?? 0.6) * (m.kind === 'road' ? kRoad : 1),
			decks: m.decks.map((d) => [cum[d.from], cum[d.to]] as [number, number])
		};
	});
	protos.sort((a, b) => RANK[a.cls] - RANK[b.cls] || b.len - a.len);
	const kept = { road: new SegGrid(2), rail: new SegGrid(2) };
	const pieces: Proto[] = [];
	for (const p of protos) {
		if (p.len < 0.6) continue;
		const grid = kept[p.kind];
		// a stretch running beside a road already kept (the other carriageway, a slip road, a frontage road) would
		// draw as one wide smear: only the stretches that run on their own are kept, joined back onto the junctions
		const n = Math.max(1, Math.ceil(p.len / 0.3));
		const dup: boolean[] = [];
		for (let k = 0; k <= n; k++) {
			const q = pointOn(p.pts, p.cum, p.len, (k / n) * p.len);
			dup.push(grid.alongside(q, { x: q.dx, z: q.dz }, p.width / 2 + 0.3));
		}
		const mine: Proto[] = [];
		for (let k = 0; k <= n; ) {
			if (dup[k]) { k++; continue; }
			let e = k;
			while (e + 1 <= n && !dup[e + 1]) e++;
			const s0 = k > 0 ? Math.max(0, (k / n) * p.len - 0.35) : 0, s1 = e < n ? Math.min(p.len, (e / n) * p.len + 0.35) : p.len;
			if (s1 - s0 >= 1.2 || (k === 0 && e === n)) mine.push(subProto(p, s0, s1));
			k = e + 1;
		}
		for (const m of mine) {
			for (let i = 0; i + 1 < m.pts.length; i++) grid.add(m.pts[i], m.pts[i + 1], m.width / 2);
			pieces.push(m);
		}
	}
	const roads: Road[] = [];
	for (const p of pieces) {
		const road: Road = { pts: p.pts, width: p.width, kind: p.kind, cls: p.cls, ...(p.name ? { name: p.name } : {}), cum: p.cum, len: p.len, lift: [] };
		// OSM's decks, trimmed to where they really cross water (a long viaduct stays on the ground over land)
		const lifts: Lift[] = [];
		for (const [d0, d1] of p.decks) {
			let a = Infinity, b = -Infinity;
			for (let s = d0; s <= d1 + 1e-6; s += 0.2) {
				const q = pointOn(p.pts, p.cum, p.len, s);
				if (isWater(q)) { a = Math.min(a, s); b = Math.max(b, s); }
			}
			if (a > b) continue;
			const s0 = Math.max(d0, a - 0.6), s1 = Math.min(d1, b + 0.6);
			lifts.push({ s0, s1, ramp: Math.min(1.6, Math.max(0.9, (s1 - s0) * 0.6)) });
		}
		// wide water the data has no bridge for (a causeway, a simplified shore): a deck too
		const step = 0.25;
		let wet: [number, number] | null = null;
		const flush = () => {
			if (wet && wet[1] - wet[0] > 0.9) lifts.push({ s0: Math.max(0, wet[0] - 0.4), s1: Math.min(road.len, wet[1] + 0.4), ramp: 1.4 });
			wet = null;
		};
		for (let s = 0; s <= road.len; s += step) {
			const q = roadPoint(road, s);
			// a crossing: water under the road and on both sides of it (a road along a bank is not a bridge)
			const o = road.width / 2 + 0.3;
			const across = isWater(q) && isWater({ x: q.x - q.dz * o, z: q.z + q.dx * o }) && isWater({ x: q.x + q.dz * o, z: q.z - q.dx * o });
			if (!across) { if (wet && s - wet[1] > 0.75) flush(); continue; }
			if (wet) wet[1] = s;
			else wet = [s, s];
		}
		flush();
		// one deck per stretch: overlapping decks (and their ramps) merge
		lifts.sort((a, b) => a.s0 - b.s0);
		for (const l of lifts) {
			const last = road.lift[road.lift.length - 1];
			if (last && l.s0 - l.ramp <= last.s1 + last.ramp) {
				last.s1 = Math.max(last.s1, l.s1);
				last.ramp = Math.max(last.ramp, l.ramp);
			} else road.lift.push({ ...l });
		}
		// a deck that starts at the road's very end keeps its ramp on the road
		for (const l of road.lift) {
			if (l.s0 - l.ramp < 0 && l.s0 < road.len * 0.5) l.s0 = Math.min(l.s1, l.ramp);
			if (l.s1 + l.ramp > road.len && l.s1 > road.len * 0.5) l.s1 = Math.max(l.s0, road.len - l.ramp);
		}
		road.lift = road.lift.filter((l) => l.s1 > l.s0 + 0.05);
		roads.push(road);
	}
	const roadGrid = new SegGrid(2);
	for (const r of roads) for (let i = 0; i + 1 < r.pts.length; i++) roadGrid.add(r.pts[i], r.pts[i + 1], r.width / 2);
	for (const a of airports) for (const w of a.runways) for (let i = 0; i + 1 < w.pts.length; i++) roadGrid.add(w.pts[i], w.pts[i + 1], w.width / 2);
	const roadDist = (p: Vec2, reach = 8) => roadGrid.dist(p, reach);
	/** points along every deck, for keeping words and boards out from under them */
	const deckPts: Vec2[] = [];
	for (const r of roads) for (const l of r.lift) for (let s = Math.max(0, l.s0 - l.ramp); s <= Math.min(r.len, l.s1 + l.ramp); s += 0.5) deckPts.push(roadPoint(r, s));

	yield;
	// ---------- places: at their real spot, nudged off roads and water and apart ----------
	const pins: PinObj[] = [];
	const placedParts: { x: number; z: number; r: number }[] = [];
	const EDGE = 1.2;
	const onSlab = (p: Vec2, r: number) => Math.abs(p.x) <= SLAB.x - EDGE - r && Math.abs(p.z) <= SLAB.z - EDGE - r;
	// the landmarks first: they stand where they really are, the places make room
	const landmarks: Landmark[] = [];
	for (const lm of map.landmarks ?? []) {
		const at = toWorld(lm.x, lm.y);
		if (lm.kind === 'towerBridge') {
			// the nearest water, then the shortest way across it: the bridge spans the river there
			let c: Vec2 | null = isWater(at) ? at : null;
			for (let r = 0.2; !c && r <= 3; r += 0.2) for (let k = 0; k < 24 && !c; k++) {
				const q = { x: at.x + Math.cos((k / 24) * Math.PI * 2) * r, z: at.z + Math.sin((k / 24) * Math.PI * 2) * r };
				if (isWater(q)) c = q;
			}
			if (!c) continue;
			let best: { a: number; len: number; mid: number } | null = null;
			for (let a = 0; a < Math.PI; a += Math.PI / 36) {
				const dx = Math.cos(a), dz = Math.sin(a);
				let s1 = 0, s0 = 0;
				while (s1 < 6 && isWater({ x: c.x + dx * s1, z: c.z + dz * s1 })) s1 += 0.04;
				while (s0 < 6 && isWater({ x: c.x - dx * s0, z: c.z - dz * s0 })) s0 += 0.04;
				if (!best || s0 + s1 < best.len) best = { a, len: s0 + s1, mid: (s1 - s0) / 2 };
			}
			if (!best || best.len > 5) continue;
			const half = Math.max(0.75, best.len / 2 + 0.15);
			const x = c.x + Math.cos(best.a) * best.mid, z = c.z + Math.sin(best.a) * best.mid;
			// the scene turns the bridge by rot about y: its local x runs along (cos rot, -sin rot)
			landmarks.push({ kind: lm.kind, name: lm.name, x, z, rot: -best.a, half, r: 0.7 });
			for (const s of [-1, 0, 1]) placedParts.push({ x: x + Math.cos(best.a) * half * 0.8 * s, z: z + Math.sin(best.a) * half * 0.8 * s, r: 0.7 });
			continue;
		}
		const r = lm.kind === 'asoRock' ? 3.0 : 0.6;
		search: for (let d = 0; d <= 8; d += 0.3) {
			const n = d === 0 ? 1 : Math.max(8, Math.round(d * 6));
			for (let k = 0; k < n; k++) {
				const p = { x: at.x + Math.cos((k / n) * Math.PI * 2) * d, z: at.z + Math.sin((k / n) * Math.PI * 2) * d };
				if (!onSlab(p, r) || nearWater(p, r * 0.85) || roadDist(p, r + 1) < r * 0.75 + 0.2) continue;
				landmarks.push({ kind: lm.kind, name: lm.name, x: p.x, z: p.z, rot: 0.3, half: 0, r });
				placedParts.push({ x: p.x, z: p.z, r: r + 0.2 });
				break search;
			}
		}
	}
	for (const def of PLACES[city]) {
		const spot = map.spots[def.id];
		const start = toWorld(spot?.x ?? def.x, spot?.y ?? def.y);
		const isBoard = !!def.widgets?.includes('billboard') && def.parts.length === 0;
		const tallest = def.parts.reduce((a, p) => Math.max(a, p.height), 0);
		const rot0 = (rng() - 0.5) * 0.3;
		const home = def.id === 'home';
		/** level 0: the whole place clear of everything; 1 and 2 relax the margins where the city is crowded (Lagos Island) */
		const fits = (x: number, z: number, rot: number, level: number) => {
			const c = { x, z };
			if (level === 3) {
				// last resort: dry and off the roads, whatever the neighbours
				if (!onSlab(c, 0.5) || nearWater(c, 0.2) || roadDist(c, 2) < 0.3) return false;
				return def.parts.every((part) => {
					const pp = partPos({ x, z, rot }, part), r = partRadius(part);
					return onSlab(pp, r) && roadDist(pp, r + 1) > r * 0.5 && (wetOk(part.model) || !nearWater(pp, r * 0.5)) && placedParts.every((o) => Math.hypot(o.x - pp.x, o.z - pp.z) > o.r * 0.6 + r * 0.6);
				});
			}
			if (!onSlab(c, 0.5) || pins.some((o) => Math.hypot(o.x - x, o.z - z) < (level === 2 ? 2.4 : 2.6))) return false;
			if (roadDist(c, 2) < (isBoard ? 0.3 : 0.6) || nearWater(c, level ? 0.1 : 0.3)) return false;
			for (const part of def.parts) {
				const pp = partPos({ x, z, rot }, part), r = partRadius(part);
				if (!onSlab(pp, r)) return false;
				if (roadDist(pp, r + 1) < r * 0.85 + 0.15) return false;
				// the whole footprint on dry land (boats and docks belong on the water's edge)
				if (!wetOk(part.model) && nearWater(pp, r * (level ? 0.5 : 0.75))) return false;
				if (placedParts.some((o) => Math.hypot(o.x - pp.x, o.z - pp.z) < o.r + r + (level === 2 ? 0.05 : 0.25))) return false;
			}
			if (home) {
				for (const [o, r] of [[HOME_SPOTS.me, 0.45], [HOME_SPOTS.car, 0.85]] as const) {
					const p = { x: x + o.dx, z: z + o.dz };
					if (roadDist(p, 2) < r || nearWater(p, r) || !onSlab(p, 0.5)) return false;
				}
			}
			return true;
		};
		let at = { x: start.x, z: start.z, rot: rot0 };
		// as near the real spot as can be: at each distance the strict fit first, then the relaxed ones; the
		// last resort only once nothing else fits anywhere near
		const ring = (r: number, levels: number[]) => {
			const n = r === 0 ? 1 : Math.max(8, Math.round(r * 7));
			for (const level of levels) {
				for (let k = 0; k < n; k++) {
					const a = (k / n) * Math.PI * 2 + r;
					const x = start.x + Math.cos(a) * r, z = start.z + Math.sin(a) * r;
					for (const dr of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
						if (fits(x, z, rot0 + dr, level)) return { x, z, rot: rot0 + dr };
					}
				}
			}
			return null;
		};
		let found: { x: number; z: number; rot: number } | null = null;
		for (let r = 0; r <= 12 && !found; r += 0.35) found = ring(r, r <= 4 ? [0, 1, 2] : [1, 2]);
		for (let r = 0; r <= 14 && !found; r += 0.35) found = ring(r, [3]);
		if (found) at = found;
		const off = spot?.offMap ? { km: spot.km, dir: Math.atan2(spot.trueY - 150, spot.trueX - 180) } : {};
		const pin: PinObj = { x: at.x, z: at.z, key: def.id, name: def.name, emoji: def.emoji, kind: 'office', h: isBoard ? 0 : tallest, rot: at.rot, parts: def.parts, billboard: isBoard, ...off };
		pins.push(pin);
		for (const part of def.parts) placedParts.push({ ...partPos(pin, part), r: partRadius(part) });
	}

	yield;
	// ---------- billboards: every board turned to face the map camera ----------
	const slotsLeft = Object.entries(BILLBOARD_SLOTS).filter(([, s]) => s.city === city).map(([k]) => k);
	const billboards: BillboardObj[] = [];
	/** the two legs of a billboard (as drawn by the scene: group turned by 0.12 + rot*0.45) */
	const legs = (b: { x: number; z: number; rot: number; w: number }) => {
		const ang = 0.12 + b.rot * 0.45;
		return [-1, 1].map((s) => ({ x: b.x + s * b.w * 0.35 * Math.cos(ang), z: b.z - s * b.w * 0.35 * Math.sin(ang) }));
	};
	/** slides a billboard to the nearest spot where both legs clear roads, water and buildings */
	const clearBoard = (b: BillboardObj, reach = 5) => {
		const ok = (c: BillboardObj) =>
			onSlab(c, c.w / 2) &&
			legs(c).every((l) => roadDist(l, 2) > 0.35 && !nearWater(l, 0.2) && placedParts.every((s) => Math.hypot(s.x - l.x, s.z - l.z) > s.r + 0.2)) &&
			deckPts.every((d) => Math.hypot(d.x - c.x, d.z - c.z) > c.w / 2 + 0.6) &&
			// never in front of a landmark (the camera looks north: in front is the south side)
			landmarks.every((l) => Math.hypot(l.x - c.x, Math.min(0, l.z - c.z) * 0.5 + Math.max(0, l.z - c.z)) > c.w / 2 + l.r + 0.8) &&
			// a place's own board (a mega board carries its pin) stays clear of the other pins
			(c.size !== 'mega' || pins.every((p) => p.billboard || Math.hypot(p.x - c.x, p.z - c.z) > 2.6)) &&
			billboards.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > (o.w + c.w) / 2 + 0.4);
		if (ok(b)) return b;
		for (let r = 0.5; r <= reach; r += 0.5) {
			const n = Math.max(12, Math.round(r * 4));
			for (let k = 0; k < n; k++) {
				const a = (k / n) * Math.PI * 2;
				const c = { ...b, x: b.x + Math.cos(a) * r, z: b.z + Math.sin(a) * r };
				if (ok(c)) return c;
			}
		}
		return null;
	};
	const boardPins = pins.filter((p) => PLACES[city].find((d) => d.id === p.key)?.widgets?.includes('billboard'));
	// each paid slot on the board of the place it is named after (lagos_danfo on the Danfo park), the rest in order
	const slotOf = new Map<string, string>();
	for (const pin of boardPins) {
		const k = `${city}_${pin.key}`;
		if (slotsLeft.includes(k)) { slotOf.set(pin.key, k); slotsLeft.splice(slotsLeft.indexOf(k), 1); }
	}
	for (const pin of boardPins) if (!slotOf.has(pin.key) && slotsLeft.length) slotOf.set(pin.key, slotsLeft.shift()!);
	for (const pin of boardPins) {
		const slot = slotOf.get(pin.key) ?? null;
		if (pin.billboard) {
			const want: BillboardObj = { x: pin.x, z: pin.z, rot: 0.4, slot, w: 5.2, h: 2.6, size: 'mega', place: pin.key };
			const b = clearBoard(want, 9) ?? want;
			// the pin's label rides on the board
			pin.x = b.x;
			pin.z = b.z;
			billboards.push(b);
		} else {
			// beside the place, on whichever side has room
			let b: BillboardObj | null = null;
			for (const [dx, dz] of [[3.6, 2.6], [-3.6, 2.6], [3.6, -2.6], [-3.6, -2.6]]) {
				b = clearBoard({ x: pin.x + dx, z: pin.z + dz, rot: -0.3, slot, w: 4.2, h: 2.1, size: 'default', place: pin.key });
				if (b) break;
			}
			billboards.push(b ?? { x: pin.x + 3.6, z: pin.z + 2.6, rot: -0.3, slot, w: 4.2, h: 2.1, size: 'default', place: pin.key });
		}
	}
	// a few more along the big roads near the places, on the far side of the road so they face both the traffic and the camera
	{
		const want = 4;
		const majors = roads.filter((r) => r.kind === 'road' && r.cls !== 'secondary').sort((a, b) => b.len - a.len);
		const cands: { x: number; z: number; ang: number; score: number }[] = [];
		for (const r of majors) {
			for (let s = 2; s < r.len - 2; s += 1.55) {
				if (liftAt(r, s) > 0) continue;
				const p = roadPoint(r, s);
				for (const side of [-1, 1]) {
					const nx = -p.dz * side, nz = p.dx * side;
					// the board's face looks back across the road: keep the ones whose face points toward the camera
					const fx = -nx, fz = -nz;
					if (fz < 0.45) continue;
					const off = r.width / 2 + 1.5;
					const c = { x: p.x + nx * off, z: p.z + nz * off };
					const near = Math.min(...pins.map((q) => Math.hypot(q.x - c.x, q.z - c.z)));
					if (near < 3 || near > 9) continue;
					const face = Math.atan2(fx, fz);
					const ang = CAM_YAW + Math.max(-0.5, Math.min(0.5, face - CAM_YAW));
					cands.push({ ...c, ang, score: Math.abs(near - 5) + rng() * 2 });
				}
			}
		}
		cands.sort((a, b) => a.score - b.score);
		let added = 0;
		for (const c of cands) {
			if (added >= want) break;
			if (billboards.some((b) => Math.hypot(b.x - c.x, b.z - c.z) < 9)) continue;
			const size = added % 3 === 2 ? 'street' : 'default';
			const b: BillboardObj = { x: c.x, z: c.z, rot: (c.ang - 0.12) / 0.45, slot: null, w: size === 'street' ? 2.6 : 4.2, h: size === 'street' ? 1.3 : 2.1, size };
			if (nearWater(b, 1.2)) continue;
			const cb = clearBoard(b);
			if (!cb || Math.hypot(cb.x - b.x, cb.z - b.z) > 1.6) continue;
			billboards.push(cb);
			added++;
		}
	}

	yield;
	// ---------- boats beside the waterside places ----------
	const props: PropObj[] = [];
	for (const key of BOATS[city]) {
		const pin = pins.find((p) => p.key === key);
		if (!pin) continue;
		let spot: Vec2 | null = null;
		search: for (let r = 1.5; r <= 9; r += 0.5) {
			for (let k = 0; k < 16; k++) {
				const a = (k / 16) * Math.PI * 2;
				const c = { x: pin.x + Math.cos(a) * r, z: pin.z + Math.sin(a) * r };
				// open water: the whole boat afloat, clear of decks and other boats
				if (!onSlab(c, 1) || ![0, 1, 2, 3, 4, 5, 6, 7].every((i) => isWater({ x: c.x + Math.cos(i * 0.785) * 1.1, z: c.z + Math.sin(i * 0.785) * 1.1 }))) continue;
				if (roadDist(c, 3) < 1.2 || props.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 3)) continue;
				spot = c;
				break search;
			}
		}
		if (spot) props.push({ ...spot, rot: rng() * Math.PI * 2, model: 'pirate/boat-row-small.glb', footprint: 1.6, y: 0.05 });
	}

	// the sea plots: the configured spot if every cell is open water, else the nearest spot that is
	let seaPlots: Vec2 | null = null;
	if (city === 'lagos') {
		const cell = SEA_PLOTS.cell;
		const open = (o: Vec2) => {
			for (let r = -1; r <= SEA_PLOTS.rows * 2 + 1; r++) for (let c = -1; c <= SEA_PLOTS.cols * 2 + 1; c++) {
				const p = { x: o.x + (c / 2) * cell, z: o.z + (r / 2) * cell };
				if (!isWater(p) || roadDist(p, 2) < 0.6 || props.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 1.4)) return false;
			}
			return true;
		};
		const o0 = toWorld(SEA_PLOTS.origin.x, SEA_PLOTS.origin.y);
		search: for (let r = 0; r <= 14; r += 0.5) {
			const n = r === 0 ? 1 : Math.round(r * 8);
			for (let k = 0; k < n; k++) {
				const o = { x: o0.x + Math.cos((k / n) * Math.PI * 2) * r, z: o0.z + Math.sin((k / n) * Math.PI * 2) * r };
				if (open(o)) { seaPlots = o; break search; }
			}
		}
	}
	const plotBox = seaPlots && { x0: seaPlots.x - 0.6, x1: seaPlots.x + SEA_PLOTS.cols * SEA_PLOTS.cell + 0.6, z0: seaPlots.z - 0.6, z1: seaPlots.z + SEA_PLOTS.rows * SEA_PLOTS.cell + 0.6 };

	// ---------- ground labels: in the open, never on top of each other, a place, a board or a deck ----------
	const groundLabels: GroundLabel[] = [];
	const circles = [
		...pins.map((p) => ({ x: p.x, z: p.z, r: p.billboard ? 2.8 : 1.9 })),
		...placedParts.map((p) => ({ x: p.x, z: p.z, r: p.r + 0.2 })),
		...billboards.map((b) => ({ x: b.x, z: b.z, r: b.w / 2 + 0.3 })),
		...props.map((p) => ({ x: p.x, z: p.z, r: p.footprint / 2 + 0.3 })),
		...deckPts.map((p) => ({ x: p.x, z: p.z, r: 0.8 }))
	];
	/** the label's footprint as sample points (and its corners), turned by rot (the scene's rotation: words run along (cos rot, -sin rot)) */
	const labelPts = (x: number, z: number, half: number, hz: number, rot: number) => {
		const ux = Math.cos(rot), uz = -Math.sin(rot), vx = Math.sin(rot), vz = Math.cos(rot);
		const out: Vec2[] = [];
		for (let u = -half; u <= half + 1e-6; u += Math.max(0.45, half / 7)) for (const v of [-hz, 0, hz]) out.push({ x: x + ux * u + vx * v, z: z + uz * u + vz * v });
		return out;
	};
	const fitLabel = (text: string, at: Vec2, size: number, wet: boolean, reach: number, rots: number[]): GroundLabel | null => {
		const half = labelHalf(text, size), hz = 0.55 * size;
		const ok = (x: number, z: number, rot: number) => {
			if (wet !== isWater({ x, z })) return false;
			// both ends of the words: on the slab, and (for water names) on the water
			const ex = Math.cos(rot) * half, ez = -Math.sin(rot) * half;
			if (Math.abs(x) + Math.abs(ex) > SLAB.x - 1.2 || Math.abs(z) + Math.abs(ez) > SLAB.z - 1.2) return false;
			if (wet && (!isWater({ x: x + ex, z: z + ez }) || !isWater({ x: x - ex, z: z - ez }))) return false;
			const pts = labelPts(x, z, half, hz, rot);
			if (pts.some((p) => Math.abs(p.x) > SLAB.x - 1.2 || Math.abs(p.z) > SLAB.z - 1.2)) return false;
			const r = Math.hypot(half, hz);
			for (const c of circles) {
				if (Math.hypot(c.x - x, c.z - z) > r + c.r) continue;
				if (pts.some((p) => Math.hypot(c.x - p.x, c.z - p.z) < c.r)) return false;
			}
			for (const l of groundLabels) {
				if (Math.hypot(l.x - x, l.z - z) > r + Math.hypot(labelHalf(l.text, l.size), 0.55 * l.size) + 0.6) continue;
				const lh = labelHalf(l.text, l.size) + 0.9, lz = 0.55 * l.size + 1.2;
				const ux = Math.cos(l.rot), uz = -Math.sin(l.rot);
				if (pts.some((p) => Math.abs((p.x - l.x) * ux + (p.z - l.z) * uz) < lh && Math.abs((p.x - l.x) * -uz + (p.z - l.z) * ux) < lz)) return false;
			}
			if (plotBox && pts.some((p) => p.x > plotBox.x0 && p.x < plotBox.x1 && p.z > plotBox.z0 && p.z < plotBox.z1)) return false;
			// water names wholly on the water; district names (mostly) on dry land
			const wetN = pts.filter((p) => isWater(p)).length;
			return wet ? wetN === pts.length : wetN <= pts.length * 0.35;
		};
		for (let r = 0; r <= reach; r += 0.6) {
			const n = r === 0 ? 1 : Math.round(r * 5);
			for (let k = 0; k < n; k++) {
				const a = (k / n) * Math.PI * 2;
				const x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r * 0.7;
				for (const rot of rots) if (ok(x, z, rot)) return { x, z, text, rot, size, ...(wet ? { water: true } : {}) };
			}
		}
		return null;
	};
	const FLAT = [0];
	// a river's name follows the river: it may lean either way
	const LEAN = [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9, 1.25, -1.25];
	const LEAN_FINE = [0, ...Array.from({ length: 7 }, (_, i) => [(i + 1) * 0.2, -(i + 1) * 0.2]).flat()];
	for (const l of [...map.labels].sort((a, b) => Number(!!b.water) - Number(!!a.water))) {
		const size = l.size ?? 1;
		const at = toWorld(l.x, l.y);
		// smaller and further away before giving up: crowded districts and narrow rivers still get their name
		const tries: [number, number, number[]][] = l.water
			? [[size, 14, FLAT], [size * 0.8, 16, LEAN], [size * 0.6, 18, LEAN_FINE], [size * 0.45, 8, LEAN_FINE]]
			: [[size, 8, FLAT], [size * 0.8, 9, FLAT], [size * 0.65, 10, FLAT]];
		for (const [sz, reach, rots] of tries) {
			const g = fitLabel(l.text, at, sz, !!l.water, reach, rots);
			if (g) { groundLabels.push(g); break; }
		}
	}

	yield;
	// ---------- filler: buildings and trees in the gaps ----------
	const placed: { x: number; z: number; r: number }[] = [
		...pins.map((p) => ({ x: p.x, z: p.z, r: p.billboard ? 2.4 : 2.2 })),
		...placedParts,
		...billboards.map((b) => ({ x: b.x, z: b.z, r: b.w / 2 + 0.4 })),
		...props.map((p) => ({ x: p.x, z: p.z, r: p.footprint / 2 + 0.2 }))
	];
	// keep the district names readable: no blocks on top of the words
	for (const l of groundLabels) {
		if (l.water) continue;
		const half = labelHalf(l.text, l.size);
		for (let dx = -half; dx <= half + 1e-6; dx += 1.2) placed.push({ x: l.x + dx, z: l.z, r: 0.7 * l.size });
	}
	const clear = (p: Vec2, r: number, list: { x: number; z: number; r: number }[] = placed) => list.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > o.r + r);
	const free = (p: Vec2, r: number) => !nearWater(p, Math.max(0.6, r * 0.55)) && roadDist(p, r + 1) > r * 0.6 && clear(p, r);
	const cores = CORE[city].map((k) => pins.find((p) => p.key === k)).filter((p): p is PinObj => !!p);
	const coreAt = (p: Vec2) => cores.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 6);
	const nearestPin = (p: Vec2) => pins.reduce((a, q) => Math.min(a, Math.hypot(q.x - p.x, q.z - p.z)), Infinity);
	const fillers: Filler[] = [];
	const trees: Tree[] = [];
	const palms = city === 'lagos' || city === 'houston' || city === 'ph';
	const G = { minX: -SLAB.x + 1.6, maxX: SLAB.x - 1.6, minZ: -SLAB.z + 1.6, maxZ: SLAB.z - 1.6 };
	const inG = (p: Vec2) => Math.abs(p.x) <= G.maxX && Math.abs(p.z) <= G.maxZ;
	/** a block: its model and drawn height, and the footprint that model really has at that height */
	const block = (tall: boolean, roof: boolean, pick: number, hk: number) => {
		const list = tall ? FILLER_MODELS.tall : roof ? FILLER_MODELS.suburban : FILLER_MODELS.commercial;
		const model = list[Math.floor(pick * 997) % list.length];
		const h = tall ? 4 + hk * 3.5 : 0.9 + hk * 2.2;
		const dims = MODEL_DIMS[model] ?? [1, 1, 1];
		const k = fillerHeight(h) / dims[1];
		return { model, h, w: dims[0] * k, d: dims[2] * k };
	};
	/** every block that would fit, scored (low is better): the ones near the places win the budget */
	const cands: (Filler & { rad: number; score: number })[] = [];
	// streets: blocks in rows along both sides of every road, turned to face it
	for (const r of roads) {
		if (r.kind !== 'road') continue;
		const hw = r.width / 2;
		const major = r.cls === 'motorway' || r.cls === 'trunk';
		for (const side of [-1, 1]) {
			let s = 0.6 + rng() * 1.2;
			while (s < r.len - 0.6) {
				const roll = rng(), r2 = rng(), r3 = rng(), r4 = rng(), gap = rng();
				const p0 = roadPoint(r, Math.min(r.len, s + 0.8));
				const c0 = { x: p0.x - p0.dz * side * (hw + 1.2), z: p0.z + p0.dx * side * (hw + 1.2) };
				const core = coreAt(c0);
				const tall = r2 < (core ? 0.5 : 0.05);
				// shrink to fit: a big block where there is room, a smaller one where another road is near
				let b = block(tall, !tall && !core && r4 < 0.4, r4, r3);
				if (b.w > 2.6 || b.d > 2.3) b = block(tall, false, (r4 + 0.37) % 1, r3 * 0.5);
				const sc = s + b.w / 2;
				s += b.w + 0.3 + gap * 0.9;
				if (sc > r.len - 0.4 || liftAt(r, sc) > 0 || roll > 0.85) continue;
				const p = roadPoint(r, sc);
				const nx = -p.dz * side, nz = p.dx * side;
				for (const shrink of [1, 0.75]) {
					const w = b.w * shrink, d = b.d * shrink;
					const off = hw + 0.3 + d / 2;
					const c = { x: p.x + nx * off, z: p.z + nz * off };
					if (!inG(c)) break;
					// the block's corners: dry, off every road, nowhere near anything already standing
					const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1]].map(([u, v]) => ({ x: c.x + p.dx * u * w / 2 + nx * v * d / 2, z: c.z + p.dz * u * w / 2 + nz * v * d / 2 }));
					if (isWater(c) || corners.some((q) => isWater(q) || roadDist(q, 1.5) < 0.08) || onAirport(c) || greenAt(c)) continue;
					const rad = Math.hypot(w, d) / 2;
					if (!clear(c, rad * 0.7)) continue;
					const h = shrink < 1 ? b.h * 0.75 : b.h;
					cands.push({
						...c, w, d, h, model: b.model,
						color: PALETTE[Math.floor(r4 * 997) % PALETTE.length],
						roof: b.model.startsWith('suburban'),
						front: true,
						// the front (+z of the model) towards the road
						rot: Math.atan2(-nx, -nz),
						rad: rad * 0.7,
						score: nearestPin(c) - (core ? 5 : 0) - (major ? 1.5 : 0) + rng() * 3
					});
					break;
				}
			}
		}
	}
	// then the gaps behind the streets: parks, trees, houses
	const treeSpots: (Tree & { r: number })[] = [];
	for (let gx = G.minX; gx < G.maxX; gx += 2.5) {
		for (let gz = G.minZ; gz < G.maxZ; gz += 2.5) {
			const p = { x: gx + (rng() - 0.5) * 1.4, z: gz + (rng() - 0.5) * 1.4 };
			const roll = rng();
			const r2 = rng(), r3 = rng(), r4 = rng();
			if (Math.abs(p.x) > G.maxX || Math.abs(p.z) > G.maxZ || isWater(p)) continue;
			if (onAirport(p)) continue;
			if (greenAt(p)) {
				// parks, woods, mangroves: trees, not buildings
				if (roll < 0.6) treeSpots.push({ ...p, kind: palms && r2 < 0.3 ? 'palm' : r2 < 0.55 ? 'round' : 'cone', s: 0.75 + r3 * 0.6, rot: r4 * Math.PI * 2, r: 0.7 });
				continue;
			}
			if (nearWater(p, 2.0) && !nearWater(p, 0.7) && roll < 0.45) {
				treeSpots.push({ ...p, kind: palms ? 'palm' : r2 < 0.5 ? 'round' : 'cone', s: 0.8 + r3 * 0.5, rot: r4 * Math.PI * 2, r: 0.8 });
				continue;
			}
			if (roll < 0.5) {
				const core = coreAt(p);
				const tall = r4 < (core ? 0.45 : 0.04);
				const b = block(tall, !tall && !core && r2 < 0.7, r2, r3);
				const rad = Math.max(b.w, b.d) * 0.62;
				if (!free(p, rad)) continue;
				cands.push({ ...p, w: b.w, d: b.d, h: b.h, model: b.model, color: PALETTE[Math.floor(r2 * 997) % PALETTE.length], roof: b.model.startsWith('suburban'), front: false, rot: (r4 - 0.5) * 0.5, rad, score: nearestPin(p) + 2 - (core ? 5 : 0) + rng() * 3 });
				// where the budget runs out, a tree stands in for the house
				if (r3 < 0.45) treeSpots.push({ ...p, kind: palms && r3 < 0.15 ? 'palm' : r2 < 0.5 ? 'round' : 'cone', s: 0.7 + r3 * 0.6, rot: r4 * Math.PI * 2, r: 0.7 });
			} else if (roll < 0.75) {
				treeSpots.push({ ...p, kind: palms && r3 < 0.35 ? 'palm' : r2 < 0.5 ? 'round' : 'cone', s: 0.7 + r3 * 0.6, rot: r4 * Math.PI * 2, r: 0.7 });
			}
		}
	}
	cands.sort((a, b) => a.score - b.score);
	const taken: { x: number; z: number; r: number }[] = [];
	const hiddenLots: string[] = [];
	if (lots?.length) {
		// CITY-ALIVE §7.4: the registry's lots where they were cut (the candidates above still ran, so the trees come out
		// the same); a lot where something new now stands (a venue, its board, a label) is hidden, not moved. Water and
		// roads come from the frozen geo files: they cannot move under a lot (lot-rules checks them)
		for (const lot of lots) {
			const c = toWorld(lot.x, lot.y);
			if (!clear(c, lotRad(lot))) {
				hiddenLots.push(lot.id);
				continue;
			}
			// the block the generator would have put here (the registry was cut from it): its paint, so the map looks as before
			const was = cands.find((q) => Math.abs(q.x - c.x) < 0.02 && Math.abs(q.z - c.z) < 0.02);
			fillers.push({
				...c, w: lot.w, d: lot.d, h: lot.h, rot: lot.rot, model: lot.model,
				color: was?.color ?? PALETTE[Math.abs(lot.x * 7 + lot.y * 13) % PALETTE.length | 0],
				roof: lot.model.startsWith('suburban'),
				id: lot.id, cat: lot.cat, front: lot.front,
				door: toWorld(lot.door.x, lot.door.y)
			});
			// the room it keeps clear is the generator's (a row block: its half diagonal × 0.7; a block behind: 0.62 × its
			// longer side), so the trees that follow stand exactly where they did
			taken.push({ x: c.x, z: c.z, r: lot.front ? (Math.hypot(lot.w, lot.d) / 2) * 0.7 : Math.max(lot.w, lot.d) * 0.62 });
		}
	} else {
		for (const c of cands) {
			if (fillers.length >= MAX_FILLERS) break;
			if (!clear(c, c.rad, taken)) continue;
			const { rad, score: _s, ...f } = c;
			fillers.push({ ...f, id: `f-${fillers.length}`, door: fillerDoor(f) });
			taken.push({ x: c.x, z: c.z, r: rad });
		}
	}
	placed.push(...taken);
	for (const t of treeSpots) {
		if (!free(t, 0.55)) continue;
		const { r, ...tree } = t;
		trees.push(tree);
		placed.push({ x: t.x, z: t.z, r });
	}

	// the camera may wander as far as the places go (plus a little)
	const xs = pins.map((p) => p.x), zs = pins.map((p) => p.z);
	const bounds = {
		minX: Math.max(-SLAB.x + 5, Math.min(...xs) - 2),
		maxX: Math.min(SLAB.x - 5, Math.max(...xs) + 2),
		minZ: Math.max(-SLAB.z + 5, Math.min(...zs) - 2),
		maxZ: Math.min(SLAB.z - 4, Math.max(...zs) + 2)
	};
	return { city, water, rivers, green, airports, roads, pins, fillers, trees, billboards, groundLabels, props, landmarks, seaPlots, bounds, attribution: map.attribution, ground, isWater, roadDist, registry: !!lots?.length, hiddenLots };
}

/**
 * A building's front door (world units; CITY-ALIVE §2.1): the middle of its front face, 0.25 out. The front is the
 * model's +z turned by rot: (sin rot, cos rot). lots.ts computes the same point (map units) for the registry.
 */
export function fillerDoor(f: { x: number; z: number; d: number; rot: number }): Vec2 {
	const k = f.d / 2 + 0.25;
	return { x: f.x + Math.sin(f.rot) * k, z: f.z + Math.cos(f.rot) * k };
}
/** how much room a registry lot needs clear of everything else for it to be drawn (a touch under what it was cut with) */
const lotRad = (l: { w: number; d: number }) => (Math.hypot(l.w, l.d) / 2) * 0.7 - 0.05;

// ---------- Kenney model mapping (CC0 kits, served from /models/world/...) ----------

export const MODEL_BASE = '/models/world';

/** filler models: the kits' lighter blocks (~1.1–1.7k triangles; the 2–3k ones are kept for the places) */
export const FILLER_MODELS = {
	commercial: ['commercial/building-a.glb', 'commercial/building-b.glb', 'commercial/building-c.glb', 'commercial/building-d.glb', 'commercial/building-e.glb', 'commercial/building-h.glb'],
	suburban: ['suburban/building-type-a.glb', 'suburban/building-type-c.glb', 'suburban/building-type-f.glb', 'suburban/building-type-k.glb'],
	tall: ['commercial/building-skyscraper-a.glb', 'commercial/building-skyscraper-b.glb', 'commercial/building-skyscraper-c.glb', 'commercial/building-skyscraper-e.glb'],
	tree: ['suburban/tree-small.glb', 'suburban/tree-large.glb'],
	palm: ['nature/tree_palmBend.glb', 'nature/tree_palmTall.glb'],
	car: ['car/sedan.glb', 'car/suv.glb', 'car/taxi.glb', 'car/van.glb']
};

/** a driving car: on road `road` at arc length `s`, heading along it (dir 1) or against it (dir -1) */
export interface CarObj extends Vec2 { rot: number; model: string; road: number; s: number; dir: 1 | -1 }
export interface PropObj extends Vec2 { rot: number; model: string; footprint: number; y?: number }

/** the height a filler block is drawn at: ordinary blocks 1–2.6, the odd tower up to 4.4 (like Lagos Life) */
export const fillerHeight = (h: number) => (h > 3.8 ? 3.2 + (h - 3.8) * 0.35 : 0.9 + (h - 0.9) * 0.7);
/** A filler's model: the one its footprint was measured from, or one picked from its position. */
export function fillerModel(f: Filler): string {
	if (f.model) return f.model;
	const seed = Math.abs(Math.floor(f.x * 31 + f.z * 17 + f.w * 7));
	if (f.h > 3.8) return FILLER_MODELS.tall[seed % FILLER_MODELS.tall.length];
	if (f.roof) return FILLER_MODELS.suburban[seed % FILLER_MODELS.suburban.length];
	return FILLER_MODELS.commercial[seed % FILLER_MODELS.commercial.length];
}

/** which side of the road traffic keeps to: +1 right, -1 left (London) */
export const keepSide = (city: City) => (city === 'london' ? -1 : 1);
/** lane centre offset from the road's middle */
export const laneOffset = (r: Road) => r.width * 0.22;
/** how long a driving car is drawn on road r: sized to its lanes */
export const carFootprint = (r: Road) => Math.max(0.72, Math.min(1.0, r.width * 1.12));
/** where a car on road r at arc length s, driving dir, sits (its lane) and which way it faces */
export function carPose(r: Road, s: number, dir: 1 | -1, side: number) {
	const p = roadPoint(r, s);
	const tx = p.dx * dir, tz = p.dz * dir;
	// the driver's right, looking along (tx, tz) with y up, is (-tz, tx)
	const o = laneOffset(r) * side;
	return { x: p.x - tz * o, z: p.z + tx * o, rot: Math.atan2(tx, tz), y: roadTopAt(r, s) };
}

/** how many cars drive at once: each one is a draw call */
export const MAX_CARS = 28;
/** Cars on the roads (never on rails or bridge decks), spread out so cars in one lane never overlap. */
export function carsFor(layout: Layout, city: City): CarObj[] {
	const rng = mulberry32(city.charCodeAt(2) * 131 + 7);
	const cars: CarObj[] = [];
	const side = keepSide(city);
	const rank: Record<string, number> = { motorway: 0, trunk: 1, primary: 2, secondary: 3 };
	// big roads first, then long ones; a car every ~7 units, up to MAX_CARS in all
	const order = layout.roads
		.map((r, ri) => ({ r, ri }))
		.filter(({ r }) => r.kind === 'road' && r.len >= 6)
		.sort((a, b) => (rank[a.r.cls] ?? 4) - (rank[b.r.cls] ?? 4) || b.r.len - a.r.len);
	const total = order.reduce((a, { r }) => a + r.len, 0) || 1;
	const per = Math.max(7, total / MAX_CARS);
	for (const { r, ri } of order) {
		const n = Math.max(1, Math.floor(r.len / per));
		for (let k = 0; k < n && cars.length < MAX_CARS; k++) {
			const s = ((k + 0.25 + rng() * 0.5) / n) * r.len;
			const dir: 1 | -1 = rng() < 0.5 ? -1 : 1;
			const model = FILLER_MODELS.car[Math.floor(rng() * FILLER_MODELS.car.length)];
			if (liftAt(r, s) > 0 || s < 1 || s > r.len - 1) continue;
			// same road, same lane: keep 3 units apart (cyclically, since they loop at the same speed)
			if (cars.some((c) => c.road === ri && c.dir === dir && Math.min(Math.abs(c.s - s), r.len - Math.abs(c.s - s)) < 3)) continue;
			const pose = carPose(r, s, dir, side);
			cars.push({ x: pose.x, z: pose.z, rot: pose.rot, model, road: ri, s, dir });
		}
	}
	return cars;
}

/**
 * Things in a layout that would look broken: buildings or billboard legs on a road, venues in water,
 * the player standing in traffic, pins on top of each other. Used by the dev build (console) and the QA scripts.
 */
export function layoutIssues(layout: Layout, _city?: City): string[] {
	const out: string[] = [];
	/** distance from p to the drawn road surface (the ribbon), negative inside it */
	const roadClear = (p: Vec2) => {
		let best = Infinity, kind = '';
		for (const r of layout.roads) for (let i = 0; i + 1 < r.pts.length; i++) {
			const d = distToSeg(p, r.pts[i], r.pts[i + 1]) - r.width / 2;
			if (d < best) { best = d; kind = r.kind; }
		}
		for (const a of layout.airports) for (const w of a.runways) for (let i = 0; i + 1 < w.pts.length; i++) {
			const d = distToSeg(p, w.pts[i], w.pts[i + 1]) - w.width / 2;
			if (d < best) { best = d; kind = 'runway'; }
		}
		return { d: best, kind };
	};
	const wet = layout.isWater;
	/** any of the footprint's rim (at radius r) or centre in the water */
	const wetRim = (p: Vec2, r: number) => wetWithin(wet, p, r);
	for (const pin of layout.pins) {
		if (pin.billboard) continue;
		pin.parts.forEach((part, i) => {
			const p = partPos(pin, part), r = partRadius(part);
			const c = roadClear(p);
			if (c.d < r * 0.85) out.push(`pin ${pin.key} part${i} (${part.model}) on ${c.kind}: clearance ${(c.d - r).toFixed(2)}`);
			if (!wetOk(part.model) && wetRim(p, r * 0.5)) out.push(`pin ${pin.key} part${i} (${part.model}) in water`);
			if (Math.abs(p.x) > SLAB.x - r || Math.abs(p.z) > SLAB.z - r) out.push(`pin ${pin.key} part${i} off the slab`);
		});
	}
	for (let i = 0; i < layout.pins.length; i++) for (let j = i + 1; j < layout.pins.length; j++) {
		const a = layout.pins[i], b = layout.pins[j];
		const d = Math.hypot(a.x - b.x, a.z - b.z);
		if (d < 2.35) out.push(`pins ${a.key} and ${b.key} only ${d.toFixed(2)} apart`);
	}
	const home = layout.pins.find((p) => p.key === 'home');
	if (home) {
		for (const [name, o, r] of [['player', HOME_SPOTS.me, 0.35], ['car spot', HOME_SPOTS.car, 0.75]] as const) {
			const p = { x: home.x + o.dx, z: home.z + o.dz };
			const c = roadClear(p);
			if (c.d < r) out.push(`home ${name} on ${c.kind}: clearance ${(c.d - r).toFixed(2)}`);
			if (wet(p)) out.push(`home ${name} in water`);
		}
	}
	for (const b of layout.billboards) {
		const ang = 0.12 + b.rot * 0.45;
		for (const s of [-1, 1]) {
			const p = { x: b.x + s * b.w * 0.35 * Math.cos(ang), z: b.z - s * b.w * 0.35 * Math.sin(ang) };
			const c = roadClear(p);
			if (c.d < 0.1) out.push(`billboard ${b.slot ?? 'extra'} @(${b.x.toFixed(1)},${b.z.toFixed(1)}) leg on ${c.kind}`);
			if (wet(p)) out.push(`billboard ${b.slot ?? 'extra'} leg in water`);
		}
		// the face must look roughly at the map camera, never its back or its edge
		if (Math.abs(ang - CAM_YAW) > 0.75) out.push(`billboard ${b.slot ?? 'extra'} @(${b.x.toFixed(1)},${b.z.toFixed(1)}) turned ${((ang - CAM_YAW) * 57.3).toFixed(0)}° from the camera`);
	}
	for (const pr of layout.props) {
		const c = roadClear(pr);
		if (c.d < pr.footprint / 2) out.push(`prop ${pr.model} on ${c.kind}: clearance ${(c.d - pr.footprint / 2).toFixed(2)}`);
		if (Math.abs(pr.x) > SLAB.x - pr.footprint / 2 || Math.abs(pr.z) > SLAB.z - pr.footprint / 2) out.push(`prop ${pr.model} off the slab`);
		if (pr.model.includes('boat') && !wet(pr)) out.push(`boat on land at (${pr.x.toFixed(1)},${pr.z.toFixed(1)})`);
	}
	for (const f of layout.fillers) {
		if (wet(f)) out.push(`filler in water at (${f.x.toFixed(1)},${f.z.toFixed(1)})`);
	}
	for (const id of layout.hiddenLots) out.push(`lot ${id} hidden: something new stands where it was cut (rebuild the registry if a city has more than 2)`);
	for (let i = 0; i < layout.groundLabels.length; i++) for (let j = i + 1; j < layout.groundLabels.length; j++) {
		const a = layout.groundLabels[i], b = layout.groundLabels[j];
		if (Math.abs(a.x - b.x) < labelHalf(a.text, a.size) + labelHalf(b.text, b.size) && Math.abs(a.z - b.z) < 0.55 * (a.size + b.size)) out.push(`labels ${a.text} and ${b.text} overlap`);
	}
	return out;
}

/** City set dressing (boats on the water by the waterside places). */
export const propsFor = (layout: Layout): PropObj[] => layout.props;
