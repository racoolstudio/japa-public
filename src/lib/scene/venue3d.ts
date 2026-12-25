/**
 * Venue interiors in 3D (docs/SIM-SPEC.md §2.2): the 11 parametric templates and their variants,
 * built from pieces.ts recipes (the same chunky toon furniture as the rooms) and toon.ts materials.
 *
 * Layout: metres, the venue centred on the origin, x east, z south; the back walls are north
 * (z = -D/2) and west (x = -W/2), so view 0 (CAM_DIRS[0], from the south-east, room3d's convention)
 * looks into the room. The way in is a gap in the south wall near the east corner.
 *
 *   shell   floor (a painted canvas, flat colour headless), four walls each as a full wall and a
 *           0.3 m stub swapped per view snap (open-air variants have none), windows (their own
 *           material: sky by day, dark blue at night), the sign (a 512×128 canvas)
 *   props   one cached recipe per template | variant | city wash | lod (pieces.ts buildRecipe):
 *           baked by material kind, so a whole venue's furniture is a handful of draw calls
 *   slots   every place a figure stands, sits or works: a position and facing for the pose, an
 *           approach point where the avatar stops, a seat height for seats (interiors.ts slotsOf
 *           names how many of each; this file builds exactly those)
 *   rings   one instanced ring per spot on the floor (emissive accent, pulsing 0.95-1.05 over
 *           1.6 s, grey when the spot is off)
 *   light   hemisphere + sun (one 1024 shadow map on the high tier); night (19:00-06:00 local)
 *           dims them, darkens the windows and turns on two warm point lights (high tier)
 * Builds headlessly (Node, no DOM): painters fall back to flat colours, so venue-rules can count.
 *
 * Round 4: the worship template is two buildings now, a prayer hall (mosqueLayout: the qibla wall, the mihrab, the
 * minbar, the carpet's rows, the women's section, the lobby with its wudu and shoe racks) and a church (churchLayout:
 * a parish or a Pentecostal hall); `handle.hall` describes its rows and places. buildCrowd draws the congregation as
 * instanced mannequins with the salah's key poses as morph targets; hallScene says who is where doing what.
 */
import type * as THREE_NS from 'three';
import type { City } from '../game/types.ts';
import { gradientMap, shade, type Three } from '../game/toon.ts';
import { mosqueBearing, slotsOf, TEMPLATE_SIZE, type HallMode, type InteriorDef, type MosqueHall, type Trade, type VenueDress } from '../game/interiors.ts';
import { CLIPS, type SimClip, type SlotName, type VenueTemplate, type VenueVariant } from '../sim/contract.ts';
import { buildRecipe, PIECES, pieceDims, releasePiece, sceneStats, setRunning, tickPiece, tickScreens, type Kit, type Recipe } from './pieces.ts';
import { CAM_DIRS } from './room3d.ts';

type Obj = THREE_NS.Object3D;
const PI = Math.PI;

// ---------------------------------------------------------------- public types

export interface VenueSlot {
	name: SlotName;
	/** index among the slots of this name */
	i: number;
	/** where a seated or astride figure's root goes (the chair, the stool, the bed edge) */
	x: number;
	z: number;
	/** the way a figure using it faces (radians, 0 = +z) */
	yaw: number;
	/** where the avatar stops (and stands, for standing clips) */
	ax: number;
	az: number;
	/** seat height (sitting, eating, typing, astride); absent: stand there */
	seat?: number;
	/** a raised floor to stand on (a stage, an altar step): standing clips play at this height */
	floor?: number;
	/** a yard's door or kiosk label */
	label?: string;
	/** where a worker stands on shift when it is not the approach point (beside a stall, out of a doorway) */
	work?: { x: number; z: number };
	/** a prayer hall's place: whose it is (the men's rows, the women's section) and its index in hall.places */
	section?: HallSection;
	place?: number;
	/** a vehicle here to ride on shift (the okada by the kiosks): the saddle, the way it faces, its height */
	ride?: { x: number; z: number; yaw: number; seat: number };
}
/**
 * Where and how a worker stands on shift at a slot (update 3: the shift view shows you, facing the camera,
 * not your back behind a stall). Standing clips get yaw null: the stage turns them to face its camera.
 * A seated clip where there is no seat (a doorway) stands idle instead; ride goes on the slot's vehicle.
 */
export function workPose(sl: VenueSlot, clip: SimClip): { x: number; z: number; yaw: number | null; seat?: number; clip: SimClip } {
	if (clip === 'ride' && sl.ride) return { x: sl.ride.x, z: sl.ride.z, yaw: sl.ride.yaw, seat: sl.ride.seat, clip };
	const pose = CLIPS[clip].pose;
	const seated = pose === 'seat' || pose === 'astride';
	if (seated && sl.seat !== undefined && !sl.work) return { x: sl.x, z: sl.z, yaw: sl.yaw, seat: sl.seat, clip };
	const at = sl.work ?? { x: sl.ax, z: sl.az };
	return { x: at.x, z: at.z, yaw: null, clip: seated || pose === 'lie' ? 'idle' : clip };
}
export interface VenueBuildOpts {
	tier?: 'high' | 'low';
	/** local night (19:00-06:00): windows dark, lamps on */
	night?: boolean;
	/** yard door labels by door index (1..4), from the spots */
	doors?: Record<number, string>;
	RoundedBoxGeometry?: new (w: number, h: number, d: number, seg: number, r: number) => THREE_NS.BufferGeometry;
	/**
	 * a lot's dressing (city-alive §6.2; default: the def's own): the walls' paint, the accent (sign, a band round the
	 * walls) and the layout mirrored. The props recipe is never dressed, so lots share the piece cache with each other.
	 */
	dress?: VenueDress;
	/** a shut lot (city-alive §2.6): a CLOSED board across the doorway */
	closed?: boolean;
}
export interface VenueHandle {
	scene: THREE_NS.Scene;
	root: THREE_NS.Group;
	/** world box of the venue (walls included), for fitting the camera */
	bounds: THREE_NS.Box3;
	/** floor size, metres */
	size: [number, number];
	slots: VenueSlot[];
	slot(name: SlotName, i?: number): VenueSlot | null;
	/** where the avatar comes in (outside the door) and the door itself */
	entry: { from: [number, number]; to: [number, number] };
	/** the floor at (x, z) is walkable (inside the bounds, not under a counter or a stage) */
	free(x: number, z: number): boolean;
	/** clamps a point to the walkable floor */
	clamp(x: number, z: number): [number, number];
	/** spot rings: one per spot (position, colour, off) */
	setRings(r: readonly { x: number; z: number; color: string; off?: boolean }[]): void;
	setNight(night: boolean): void;
	/**
	 * NEPA (WORK-SPEC §2.8): the light level, 1 normal, 0.3 the power cut, 0.8 on the generator. Scales the venue's lights
	 * (over night or day) and stops the props' fans below 1. The routine tweens it over at least 1 s (never a flash).
	 */
	setPower(level: number): void;
	/** 0-3: the camera's corner; the walls towards it drop to stubs */
	setYaw(i: number): void;
	/** ambient: ring pulse, screens, fans (seconds); reduced motion: no pulse */
	tick(t: number, still?: boolean): void;
	animates(): boolean;
	/** what the scene would draw: draw calls, triangles, distinct textures (shell and props, no figures) */
	stats(): { calls: number; tris: number; textures: number };
	/**
	 * How much of a figure standing (or seated at `seat`) at (x, z) the furniture hides from view `view`
	 * (0-3, CAM_DIRS): rays from its chest and head towards that camera, 0 = all clear. Walls are left out
	 * (the ones towards the camera are stubs in that view); glass does not count.
	 */
	blocked(x: number, z: number, seat: number | null, view: number, floor?: number): number;
	/** the dressing's sign text (dev, tests); a lot's accent and wall paint, whether it is mirrored and shut */
	info: { template: VenueTemplate; variant: VenueVariant; sign: string; open: boolean; accent: string; wall: string; mirror: boolean; closed: boolean };
	/**
	 * the view the stage starts from (0, CAM_DIRS): 0 looks in from the south-east at the north and west walls; a mirrored
	 * lot starts from 1 (the south-west), so it is seen exactly as its unmirrored twin
	 */
	view0: number;
	/** a prayer hall's or a church's rows and places (worship), else null */
	hall: HallInfo | null;
	dispose(): void;
}

// ---------------------------------------------------------------- palettes (§2.2)

interface Pal { wall: string; floor: string; accent: string; trim: string; pattern: Pattern }
type Pattern = 'tiles' | 'carpet' | 'wood' | 'concrete' | 'terrazzo' | 'sand' | 'grass' | 'asphalt' | 'boards' | 'marble' | 'rubber' | 'forest';
const PAL: Record<VenueVariant, Pal> = {
	hub: { wall: '#eef2f7', floor: '#5b6b8c', accent: '#f59e0b', trim: '#1f2937', pattern: 'carpet' },
	corporate: { wall: '#e5e7eb', floor: '#6b7280', accent: '#2563eb', trim: '#111827', pattern: 'carpet' },
	studio: { wall: '#3b4252', floor: '#4b5563', accent: '#ef4444', trim: '#111827', pattern: 'carpet' },
	lecture: { wall: '#f3ead7', floor: '#b9a888', accent: '#166534', trim: '#7a4e2d', pattern: 'terrazzo' },
	prep: { wall: '#e0f2fe', floor: '#cbd5e1', accent: '#1d4ed8', trim: '#334155', pattern: 'tiles' },
	court: { wall: '#efe6d2', floor: '#8a5a33', accent: '#7f1d1d', trim: '#3b2a20', pattern: 'wood' },
	bank: { wall: '#f1f5f9', floor: '#d6d3d1', accent: '#0f766e', trim: '#1e293b', pattern: 'marble' },
	hospital: { wall: '#ecfdf5', floor: '#e2e8f0', accent: '#0ea5e9', trim: '#475569', pattern: 'tiles' },
	immigration: { wall: '#e2e8f0', floor: '#cbd5e1', accent: '#1e3a8a', trim: '#334155', pattern: 'tiles' },
	govt: { wall: '#f5f0e1', floor: '#a8a29e', accent: '#166534', trim: '#78350f', pattern: 'marble' },
	remit: { wall: '#fef3c7', floor: '#d6d3d1', accent: '#ca8a04', trim: '#44403c', pattern: 'tiles' },
	care: { wall: '#fdf4ff', floor: '#d6c7b0', accent: '#a855f7', trim: '#57534e', pattern: 'wood' },
	market: { wall: '#d6b88a', floor: '#a8a29e', accent: '#ea580c', trim: '#7c2d12', pattern: 'concrete' },
	mall: { wall: '#f8fafc', floor: '#e5e7eb', accent: '#db2777', trim: '#334155', pattern: 'terrazzo' },
	electronics: { wall: '#e2e8f0', floor: '#94a3b8', accent: '#06b6d4', trim: '#0f172a', pattern: 'tiles' },
	supermarket: { wall: '#f8fafc', floor: '#e5e7eb', accent: '#16a34a', trim: '#1e3a8a', pattern: 'tiles' },
	salon: { wall: '#fce7f3', floor: '#f5f5f4', accent: '#db2777', trim: '#831843', pattern: 'tiles' },
	warehouse: { wall: '#d1d5db', floor: '#9ca3af', accent: '#f97316', trim: '#374151', pattern: 'concrete' },
	showroom: { wall: '#f1f5f9', floor: '#e5e7eb', accent: '#1d4ed8', trim: '#0f172a', pattern: 'marble' },
	buka: { wall: '#f5d0a9', floor: '#9a8478', accent: '#16a34a', trim: '#7c2d12', pattern: 'concrete' },
	cafe: { wall: '#fde8d7', floor: '#a16207', accent: '#b91c1c', trim: '#451a03', pattern: 'wood' },
	grill: { wall: '#8b7d6b', floor: '#8b7d6b', accent: '#ea580c', trim: '#292524', pattern: 'concrete' },
	club: { wall: '#1e1b4b', floor: '#111827', accent: '#a855f7', trim: '#0f172a', pattern: 'rubber' },
	hall: { wall: '#fef3c7', floor: '#d6d3d1', accent: '#c9a227', trim: '#7c2d12', pattern: 'marble' },
	live: { wall: '#3f2a1d', floor: '#57534e', accent: '#f59e0b', trim: '#1c1917', pattern: 'concrete' },
	church: { wall: '#f8f5ee', floor: '#d6d3d1', accent: '#7f1d1d', trim: '#78350f', pattern: 'terrazzo' },
	mosque: { wall: '#f0fdf4', floor: '#15803d', accent: '#166534', trim: '#ca8a04', pattern: 'carpet' },
	gym: { wall: '#e5e7eb', floor: '#1f2937', accent: '#ef4444', trim: '#111827', pattern: 'rubber' },
	stand: { wall: '#9ca3af', floor: '#9ca3af', accent: '#16a34a', trim: '#374151', pattern: 'concrete' },
	airport: { wall: '#f1f5f9', floor: '#e2e8f0', accent: '#0369a1', trim: '#334155', pattern: 'terrazzo' },
	platform: { wall: '#e5e7eb', floor: '#9ca3af', accent: '#dc2626', trim: '#1f2937', pattern: 'concrete' },
	hotel: { wall: '#fef9ef', floor: '#d6c7a1', accent: '#b45309', trim: '#44403c', pattern: 'marble' },
	rooftop: { wall: '#1f2937', floor: '#8b5e3c', accent: '#f472b6', trim: '#1f2937', pattern: 'boards' },
	casino: { wall: '#450a0a', floor: '#7f1d1d', accent: '#eab308', trim: '#1c1917', pattern: 'carpet' },
	viewing: { wall: '#d6d3d1', floor: '#78716c', accent: '#16a34a', trim: '#292524', pattern: 'concrete' },
	street: { wall: '#e7dccb', floor: '#4b5563', accent: '#f59e0b', trim: '#374151', pattern: 'asphalt' },
	park: { wall: '#e7dccb', floor: '#65a30d', accent: '#f59e0b', trim: '#78350f', pattern: 'grass' },
	beach: { wall: '#e7dccb', floor: '#e7d3a5', accent: '#0ea5e9', trim: '#78350f', pattern: 'sand' },
	jetty: { wall: '#e7dccb', floor: '#2563eb', accent: '#f59e0b', trim: '#78350f', pattern: 'boards' },
	golf: { wall: '#e7dccb', floor: '#4d7c0f', accent: '#f8fafc', trim: '#78350f', pattern: 'grass' },
	canopy: { wall: '#e7dccb', floor: '#3f6212', accent: '#a16207', trim: '#3f2a1d', pattern: 'forest' },
	industrial: { wall: '#d1d5db', floor: '#9ca3af', accent: '#f97316', trim: '#1f2937', pattern: 'concrete' }
};
/** each city's wash on walls (city.ts CITY_LOOK.build, averaged): a London hall does not look like a Lagos one */
const WASH: Record<City, string> = { lagos: '#fff0dc', abuja: '#f9efe2', ph: '#eeebe5', london: '#efd2c4', toronto: '#e9eef4', houston: '#fff2de' };
const mul = (a: string, b: string) => {
	const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
	const c = (s: number) => Math.round((((pa >> s) & 255) * ((pb >> s) & 255)) / 255);
	return `#${[16, 8, 0].map((s) => c(s).toString(16).padStart(2, '0')).join('')}`;
};
/** variants with no walls and no roof */
const OPEN: ReadonlySet<VenueVariant> = new Set(['market', 'grill', 'stand', 'rooftop', 'street', 'park', 'beach', 'jetty', 'golf', 'canopy', 'industrial']);

// ---------------------------------------------------------------- painters (floors and signs)

const floorTex = new Map<string, THREE_NS.CanvasTexture>();
function rng(seed: number) {
	let s = seed >>> 0 || 1;
	return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
/** a 256² repeat of a floor pattern (browser only; cached for the page like the room painters) */
function paintFloor(THREE: Three, p: Pattern, base: string): THREE_NS.CanvasTexture | null {
	if (typeof document === 'undefined') return null;
	const key = `${p}|${base}`;
	const hit = floorTex.get(key);
	if (hit) return hit;
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const g = c.getContext('2d')!;
	const r = rng(key.length * 7919 + base.charCodeAt(2));
	g.fillStyle = base;
	g.fillRect(0, 0, 256, 256);
	const dots = (n: number, cols: string[], s0: number, s1: number) => {
		for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; const s = s0 + r() * (s1 - s0); g.fillRect(r() * 256, r() * 256, s, s); }
	};
	switch (p) {
		case 'tiles':
		case 'marble':
			if (p === 'marble') { g.strokeStyle = shade(base, 0.86); g.lineWidth = 1.5; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(r() * 256, r() * 256); g.bezierCurveTo(r() * 256, r() * 256, r() * 256, r() * 256, r() * 256, r() * 256); g.stroke(); } }
			g.strokeStyle = shade(base, 0.78); g.lineWidth = 2;
			for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
			break;
		case 'carpet': dots(2400, [shade(base, 0.85), shade(base, 1.12)], 1, 2.5); break;
		case 'rubber': dots(1800, [shade(base, 1.25), shade(base, 0.8)], 1, 2); break;
		case 'wood':
		case 'boards':
			for (let y = 0; y < 256; y += 32) {
				g.fillStyle = shade(base, 0.9 + r() * 0.2); g.fillRect(0, y + 1, 256, 30);
				g.fillStyle = shade(base, 0.62); g.fillRect(0, y, 256, 2);
				const off = r() * 256; g.fillRect(off, y, 2, 32);
			}
			break;
		case 'terrazzo': dots(900, [shade(base, 0.7), shade(base, 1.2), '#ffffff', shade(base, 0.85)], 2, 5); break;
		case 'concrete':
		case 'asphalt': dots(1600, [shade(base, 0.82), shade(base, 1.15)], 1, 3); if (p === 'concrete') { g.strokeStyle = shade(base, 0.8); g.lineWidth = 1; g.strokeRect(0, 0, 256, 256); } break;
		case 'sand': dots(2600, [shade(base, 0.9), shade(base, 1.08), '#d6c08a'], 1, 2); break;
		case 'grass':
		case 'forest':
			dots(2600, [shade(base, 0.8), shade(base, 1.18), shade(base, 0.92)], 1, 3);
			if (p === 'forest') dots(60, ['#78350f', '#a16207'], 3, 7);
			break;
	}
	const t = new THREE.CanvasTexture(c);
	t.wrapS = t.wrapT = THREE.RepeatWrapping;
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 2;
	floorTex.set(key, t);
	return t;
}
/** the sign: white bold capitals on the accent colour (browser only) */
function paintSign(THREE: Three, text: string, bg: string): THREE_NS.CanvasTexture | null {
	if (typeof document === 'undefined') return null;
	const c = document.createElement('canvas');
	c.width = 512;
	c.height = 128;
	const g = c.getContext('2d')!;
	g.fillStyle = bg;
	g.fillRect(0, 0, 512, 128);
	g.strokeStyle = 'rgba(255,255,255,0.85)';
	g.lineWidth = 6;
	g.strokeRect(8, 8, 496, 112);
	g.fillStyle = '#ffffff';
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	const lines = text.split(' · ');
	let size = lines.length > 1 ? 40 : 54;
	g.font = `800 ${size}px 'Plus Jakarta Sans', system-ui, sans-serif`;
	while (size > 18 && Math.max(...lines.map((l) => g.measureText(l).width)) > 470) {
		size -= 2;
		g.font = `800 ${size}px 'Plus Jakarta Sans', system-ui, sans-serif`;
	}
	if (lines.length > 1) {
		g.fillText(lines[0], 256, 50);
		g.font = `700 ${Math.round(size * 0.6)}px 'Plus Jakarta Sans', system-ui, sans-serif`;
		g.fillText(lines.slice(1).join(' · '), 256, 94);
	} else g.fillText(text, 256, 66);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
}
/** frees the cached floor textures (the last 3D view on the page) */
export function disposeVenueCaches() {
	for (const t of floorTex.values()) t.dispose();
	floorTex.clear();
}

// ---------------------------------------------------------------- recipe helpers

/** a catalogue piece's own recipe at (x, z) turned ry, inside a venue recipe */
function piece(k: Kit, three: Three, key: string, x: number, z: number, ry = 0, y = 0, tint: string | null = null) {
	const r = PIECES[key];
	if (!r) return;
	const d = pieceDims(key);
	k.at(x, z, ry, (kk) => r({ k: kk, three, key, W: d.W, D: d.D, H: d.H, T: tint, ctx: {}, seed: 0 }), y);
}
/** a table top on four legs */
function table(k: Kit, x: number, z: number, w: number, d: number, h: number, top: string, leg: string, round = false) {
	if (round) {
		k.cyl(w / 2, w / 2, 0.04, top, x, h - 0.04, z, { seg: 20 });
		k.cyl(0.04, 0.05, h - 0.04, leg, x, 0, z, { seg: 8 });
		k.cyl(0.22, 0.24, 0.03, leg, x, 0, z, { seg: 12 });
	} else {
		k.box(w, 0.045, d, top, x, h - 0.045, z);
		k.legs(w - 0.06, d - 0.06, h - 0.045, 0.045, leg, 0, x, z);
	}
}
/** a simple chair facing ry (0 = +z), seat at 0.45 */
function chair(k: Kit, x: number, z: number, ry: number, c: string) {
	k.at(x, z, ry, (kk) => {
		kk.box(0.42, 0.05, 0.42, c, 0, 0.4, 0);
		kk.box(0.42, 0.45, 0.05, shade(c, 0.85), 0, 0.45, -0.19);
		kk.legs(0.38, 0.38, 0.4, 0.035, shade(c, 0.6));
	});
}
/** a bench (seat at 0.45) along x, length w */
function bench(k: Kit, x: number, z: number, ry: number, w: number, c: string, back = false) {
	k.at(x, z, ry, (kk) => {
		kk.box(w, 0.06, 0.4, c, 0, 0.39, 0);
		kk.many(2, (i) => kk.box(0.06, 0.39, 0.34, shade(c, 0.7), (i ? 1 : -1) * (w / 2 - 0.12), 0, 0));
		if (back) kk.box(w, 0.42, 0.06, shade(c, 0.85), 0, 0.45, -0.19, { rx: -0.08, pb: true });
	});
}
/** a long counter (top at h) along x, with a darker kick */
function counter(k: Kit, x: number, z: number, w: number, d: number, h: number, body: string, top: string) {
	k.box(w, h - 0.05, d, body, x, 0, z);
	k.box(w + 0.06, 0.05, d + 0.06, top, x, h - 0.05, z);
	k.box(w, 0.1, d - 0.06, shade(body, 0.7), x, 0, z + 0.04);
}
/** shelving: a frame with rows of coloured boxes (goods) */
function shelf(k: Kit, x: number, z: number, ry: number, w: number, h: number, frame: string, goods: readonly string[], levels = 4, d = 0.45) {
	k.at(x, z, ry, (kk) => {
		kk.many(2, (i) => kk.box(0.04, h, d, frame, (i ? 1 : -1) * (w / 2 - 0.02), 0, 0));
		kk.box(w, h, 0.02, shade(frame, 0.8), 0, 0, -d / 2 + 0.01);
		for (let l = 0; l < levels; l++) {
			const y = 0.08 + (l * (h - 0.15)) / Math.max(1, levels - 1);
			kk.box(w - 0.04, 0.025, d, frame, 0, y, 0);
			if (l < levels - 1) kk.row(Math.max(2, Math.round(w / 0.16)), 0.12, Math.min(0.26, (h - 0.15) / levels - 0.06), d * 0.7, goods, -w / 2 + 0.12, w / 2 - 0.12, y + 0.025, 0.02, { vary: true });
		}
	});
}
/** a clothes rail with hanging garments */
function rack(k: Kit, x: number, z: number, ry: number, w: number, cols: readonly string[]) {
	k.at(x, z, ry, (kk) => {
		kk.many(2, (i) => kk.cyl(0.02, 0.02, 1.5, '#9ca3af', (i ? 1 : -1) * (w / 2), 0, 0, { seg: 6 }));
		kk.cyl(0.015, 0.015, w, '#9ca3af', 0, 1.48, 0, { rz: PI / 2, cy: true, seg: 6 });
		kk.many(2, (i) => kk.box(0.06, 0.03, 0.5, '#4b5563', (i ? 1 : -1) * (w / 2), 0, 0));
		kk.row(Math.max(3, Math.round(w / 0.14)), 0.05, 0.75, 0.36, cols, -w / 2 + 0.12, w / 2 - 0.12, 0.7, 0, { vary: true });
	});
}
/** a potted plant (catalogue snake plant) or a tree */
function tree(k: Kit, x: number, z: number, s: number, leaf = '#2f7a45') {
	k.cyl(0.08 * s, 0.11 * s, 1.4 * s, '#6b4423', x, 0, z, { seg: 7 });
	k.sph(0.75 * s, leaf, x, 1.4 * s, z, { seg: 8, s: [1, 0.85, 1] });
	k.sph(0.5 * s, shade(leaf, 1.15), x + 0.3 * s, 1.85 * s, z - 0.2 * s, { seg: 7, fine: true });
}
/** a wall screen (emissive, colour-cycling like the room TVs) at height y on a wall facing ry */
function screen(k: Kit, x: number, z: number, ry: number, w: number, h: number, y: number, frame = '#111827', cycle = true) {
	k.at(x, z, ry, (kk) => {
		kk.box(w + 0.08, h + 0.08, 0.06, frame, 0, y - 0.04, 0.03);
		if (cycle) kk.anim('screen', (a) => a.plane(w, h, null, 0, 0, 0, { m: 'e', c: '#ffffff', cy: true }), [0, y + h / 2, 0.061]);
		else kk.plane(w, h, null, 0, y, 0.062, { m: 'e', c: '#1e3a5f' });
	});
}
/** a stall with a striped awning (markets, kiosks) */
function stall(k: Kit, x: number, z: number, ry: number, w: number, d: number, awn: string, goods: readonly string[]) {
	k.at(x, z, ry, (kk) => {
		kk.box(w, 0.8, d, '#8b6b4a', 0, 0, 0);
		kk.box(w + 0.05, 0.04, d + 0.05, '#a47c55', 0, 0.8, 0);
		kk.row(Math.max(3, Math.round(w / 0.22)), 0.16, 0.14, d * 0.6, goods, -w / 2 + 0.15, w / 2 - 0.15, 0.84, 0, { vary: true });
		kk.many(4, (i) => kk.cyl(0.025, 0.025, 2.1, '#6b4423', (i % 2 ? 1 : -1) * (w / 2), 0, (i < 2 ? -1 : 1) * (d / 2), { seg: 6 }));
		const n = Math.max(3, Math.round(w / 0.3));
		kk.many(n, (i) => kk.box(w / n, 0.03, d + 0.5, i % 2 ? awn : '#f8fafc', -w / 2 + (w / n) * (i + 0.5), 2.08, 0.15, { rx: 0.18 }));
	});
}
/** a beach / patio umbrella */
function umbrella(k: Kit, x: number, z: number, c: string) {
	k.cyl(0.025, 0.025, 2.1, '#e5e7eb', x, 0, z, { seg: 6 });
	k.cyl(0.02, 1.0, 0.35, c, x, 1.85, z, { seg: 10, open: true });
}
/** a facade with a door and a label board (yards): ry turns its front (into the yard) */
function facade(k: Kit, x: number, z: number, ry: number, w: number, h: number, wall: string, door: string, trim: string) {
	k.at(x, z, ry, (kk) => {
		kk.box(w, h, 0.3, wall, 0, 0, -0.15);
		kk.box(1.0, 2.1, 0.06, door, 0, 0, 0.02);
		kk.box(1.16, 0.08, 0.1, trim, 0, 2.1, 0.03);
		kk.many(2, (i) => kk.box(0.9, 0.8, 0.04, '#9ec5e8', (i ? 1 : -1) * (w / 2 - 0.85), 1.0, 0.01, { m: 'g' }));
		kk.box(w, 0.12, 0.12, trim, 0, h - 0.12, 0.05);
	});
}
/** a person-height lamp post */
function lamp(k: Kit, x: number, z: number) {
	k.cyl(0.04, 0.05, 3.0, '#374151', x, 0, z, { seg: 6 });
	k.sph(0.13, '#fff3c4', x, 3.0, z, { m: 'e', seg: 8 });
}
// ---------------------------------------------------------------- a lot's trade (city-alive §6.1)

/** medicine boxes on a chemist's shelves: white packs with green, blue and red bands */
const MEDS = ['#f8fafc', '#16a34a', '#e0f2fe', '#2563eb', '#ffffff', '#ef4444', '#dcfce7'];
/** a barber's (or a salon's) chair, seat at 0.5, facing ry: a chrome column, a padded seat, back and arms, a footrest */
function barberChair(k: Kit, x: number, z: number, ry: number, c: string) {
	k.at(x, z, ry, (kk) => {
		kk.cyl(0.24, 0.27, 0.05, '#9ca3af', 0, 0, 0, { seg: 14 });
		kk.cyl(0.05, 0.05, 0.36, '#d1d5db', 0, 0.05, 0, { seg: 8 });
		kk.rbox(0.5, 0.1, 0.48, 0.04, c, 0, 0.4, 0);
		kk.rbox(0.48, 0.62, 0.09, 0.04, c, 0, 0.5, -0.22, { rx: -0.12, pb: true });
		kk.box(0.2, 0.12, 0.08, shade(c, 0.8), 0, 1.12, -0.29, { fine: true });
		kk.many(2, (i) => kk.box(0.07, 0.05, 0.4, '#d1d5db', (i ? 1 : -1) * 0.27, 0.62, 0));
		kk.box(0.36, 0.04, 0.16, '#9ca3af', 0, 0.12, 0.34);
	});
}
/** a free-standing mirror station facing ry: a mirror on a cabinet, clippers and bottles on the ledge */
function mirrorStation(k: Kit, x: number, z: number, ry: number, frame: string) {
	k.at(x, z, ry, (kk) => {
		kk.box(0.7, 0.8, 0.32, frame, 0, 0, 0);
		kk.box(0.72, 0.03, 0.36, '#e5e7eb', 0, 0.8, 0);
		kk.box(0.66, 0.9, 0.04, frame, 0, 0.83, -0.12);
		kk.plane(0.56, 0.78, null, 0, 1.28, -0.095, { c: '#cfe7f5', cy: true });
		kk.row(3, 0.06, 0.16, 0.06, ['#111827', '#f59e0b', '#22c55e'], -0.22, 0.22, 0.83, 0.05, { fine: true });
	});
}
/** a salon's hood dryer behind a chair facing ry: a column, an arm and the hood over the sitter's head */
function hoodDryer(k: Kit, x: number, z: number, ry: number, c: string) {
	k.at(x, z, ry, (kk) => {
		kk.cyl(0.18, 0.2, 0.04, '#9ca3af', 0, 0, -0.42, { seg: 12 });
		kk.cyl(0.03, 0.03, 1.15, '#d1d5db', 0, 0.04, -0.42, { seg: 6 });
		kk.box(0.06, 0.06, 0.3, '#d1d5db', 0, 1.13, -0.3);
		kk.sph(0.26, c, 0, 1.22, -0.08, { s: [1, 0.85, 1.05], seg: 10 });
	});
}
/** a tailor's sewing table facing ry: the table, the machine, a spool and the chair */
function sewingTable(k: Kit, x: number, z: number, ry: number, cloth: string) {
	k.at(x, z, ry, (kk) => {
		table(kk, 0, 0, 1.0, 0.55, 0.74, '#9a6b43', '#3b2a20');
		kk.box(0.42, 0.2, 0.2, '#111827', 0.05, 0.74, -0.05);
		kk.box(0.12, 0.12, 0.18, '#111827', -0.12, 0.94, -0.05);
		kk.box(0.34, 0.06, 0.16, '#111827', 0.0, 1.04, -0.05);
		kk.cyl(0.03, 0.03, 0.07, '#dc2626', 0.18, 1.1, -0.05, { seg: 6, fine: true });
		kk.box(0.5, 0.012, 0.4, cloth, -0.2, 0.745, 0.06, { ry: 0.25 });
		chair(kk, 0, 0.5, PI, '#374151');
	});
}
/** a dress form (a tailor's mannequin) in a half-sewn wrapper */
function dressForm(k: Kit, x: number, z: number, cloth: string) {
	k.cyl(0.18, 0.2, 0.03, '#3b2a20', x, 0, z, { seg: 10 });
	k.cyl(0.02, 0.02, 0.9, '#3b2a20', x, 0.03, z, { seg: 6 });
	k.sph(0.2, cloth, x, 1.12, z, { s: [1, 1.35, 0.75], seg: 10 });
	k.cyl(0.05, 0.05, 0.12, '#e7d7c1', x, 1.42, z, { seg: 8 });
}
/** a tall drinks fridge, glass front to +z, bottles on four shelves */
function fridge(k: Kit, x: number, z: number, ry: number, w: number, brand: string) {
	k.at(x, z, ry, (kk) => {
		// a hollow cabinet (back, sides, the lit top and the plinth) so the bottles show through the glass door
		kk.box(w, 1.9, 0.06, '#e5e7eb', 0, 0, -0.28);
		kk.many(2, (i) => kk.box(0.06, 1.9, 0.62, '#e5e7eb', (i ? 1 : -1) * (w / 2 - 0.03), 0, 0));
		kk.box(w, 0.3, 0.62, '#e5e7eb', 0, 1.6, 0);
		kk.box(w, 0.12, 0.62, '#9ca3af', 0, 0, 0);
		kk.box(w - 0.1, 0.22, 0.02, brand, 0, 1.64, 0.315);
		for (let l = 0; l < 4; l++) {
			kk.box(w - 0.12, 0.02, 0.5, '#f8fafc', 0, 0.12 + l * 0.36, 0);
			kk.row(Math.round(w / 0.11), 0.07, 0.24, 0.07, ['#7c2d12', '#16a34a', '#dc2626', '#f59e0b', '#1d4ed8'], -w / 2 + 0.12, w / 2 - 0.12, 0.14 + l * 0.36, 0.05);
		}
		kk.box(w - 0.12, 1.46, 0.02, '#cfe7f5', 0, 0.13, 0.3, { m: 'g' });
	});
}
/** a standing pegboard of phone covers, chargers and earpieces facing ry */
function pegboard(k: Kit, x: number, z: number, ry: number, w: number) {
	k.at(x, z, ry, (kk) => {
		kk.many(2, (i) => kk.box(0.05, 1.7, 0.4, '#374151', (i ? 1 : -1) * (w / 2), 0, 0));
		kk.box(w, 1.2, 0.03, '#f3f4f6', 0, 0.45, 0);
		for (let l = 0; l < 4; l++) kk.row(Math.round(w / 0.16), 0.08, 0.15, 0.03, ['#111827', '#e11d48', '#2563eb', '#f8fafc', '#16a34a', '#f59e0b'], -w / 2 + 0.12, w / 2 - 0.12, 0.55 + l * 0.27, 0.03);
	});
}
/** car tyres in two stacks */
function tyres(k: Kit, x: number, z: number) {
	for (const [dx, n] of [[-0.4, 3], [0.4, 2]] as const) for (let i = 0; i < n; i++) k.cyl(0.33, 0.33, 0.22, '#1f2937', x + dx, i * 0.23, z, { seg: 14 });
	k.cyl(0.16, 0.16, 0.012, '#9ca3af', x - 0.4, 0.69, z, { seg: 10, fine: true });
}
/** the hairstyle chart on a stand facing ry: rows of styles, every Nigerian barber's poster */
function styleChart(k: Kit, x: number, z: number, ry: number) {
	k.at(x, z, ry, (kk) => {
		kk.many(2, (i) => kk.cyl(0.02, 0.02, 1.9, '#4b5563', (i ? 1 : -1) * 0.52, 0, -0.02, { seg: 6 }));
		kk.box(1.0, 1.2, 0.03, '#fef3c7', 0, 0.65, 0);
		for (let r = 0; r < 3; r++) {
			kk.row(4, 0.16, 0.24, 0.01, ['#fde68a', '#bfdbfe', '#fecaca', '#bbf7d0'], -0.36, 0.36, 1.48 - r * 0.38, 0.02);
			kk.row(4, 0.1, 0.12, 0.012, ['#3b2a20', '#1f2937', '#3b2a20', '#111827'], -0.36, 0.36, 1.58 - r * 0.38, 0.024, { fine: true });
		}
	});
}
/** wig heads on stands (a salon's) */
function wigStands(k: Kit, x: number, z: number, w: number) {
	const hair = ['#111827', '#7c2d12', '#831843'];
	k.many(3, (i) => {
		const px = x - w / 2 + (w * (i + 0.5)) / 3;
		k.cyl(0.12, 0.14, 0.03, '#d1d5db', px, 0, z, { seg: 10 });
		k.cyl(0.02, 0.02, 1.25, '#d1d5db', px, 0.03, z, { seg: 6 });
		k.sph(0.13, '#e7d7c1', px, 1.38, z, { s: [0.9, 1.15, 0.95], seg: 10 });
		k.sph(0.15, hair[i], px, 1.45, z - 0.02, { s: [1, 1.1, 1], seg: 10 });
	});
}
/** a front-loading washing machine (front to +z) */
function washer(k: Kit, x: number, z: number, body = '#f8fafc') {
	k.box(0.6, 0.85, 0.6, body, x, 0, z);
	k.cyl(0.2, 0.2, 0.03, '#1f2937', x, 0.42, z + 0.3, { rx: PI / 2, cy: true, seg: 16 });
	k.cyl(0.15, 0.15, 0.02, '#93c5fd', x, 0.42, z + 0.315, { rx: PI / 2, cy: true, seg: 16, fine: true });
	k.box(0.5, 0.08, 0.02, '#cbd5e1', x, 0.74, z + 0.3, { fine: true });
}
/** the chemist's green cross, lit, on a back wall facing ry */
function greenCross(k: Kit, x: number, z: number, ry: number, y: number) {
	k.at(x, z, ry, (kk) => {
		kk.box(0.9, 0.9, 0.05, '#111827', 0, y - 0.45, 0.025);
		kk.box(0.7, 0.22, 0.03, '#22c55e', 0, y - 0.11, 0.06, { m: 'e' });
		kk.box(0.22, 0.7, 0.03, '#22c55e', 0, y - 0.35, 0.06, { m: 'e' });
	});
}

/** emissive pendant bulbs in a row (lamps on at night look) */
function bulbs(k: Kit, n: number, x0: number, x1: number, y: number, z: number) {
	k.many(n, (i) => {
		const x = n > 1 ? x0 + ((x1 - x0) * i) / (n - 1) : x0;
		k.cyl(0.006, 0.006, 0.5, '#1f2937', x, y, z, { seg: 4 });
		k.sph(0.07, '#fff3c4', x, y - 0.05, z, { m: 'e', seg: 8 });
	});
}

// ---------------------------------------------------------------- routine dressing and moving parts (WORK-SPEC §2.6, §9.3)

/**
 * The station dressing a routine adds (WORK-SPEC §9.3), by helper name: built from the venue's own helpers so it looks
 * like the room. Each takes the point and the facing (ry, 0 = +z). `callBell` and `ticketScreen` keep one named part
 * ('callBell', 'ticket') the routine fades or paints; their material is a shared cached one, so clone it before
 * changing it.
 */
export const DRESS_HELPERS: Record<string, (k: Kit, x: number, z: number, ry: number) => void> = {
	/** the POS stand's umbrella */
	umbrella: (k, x, z) => umbrella(k, x, z, '#2563eb'),
	/** a tall stand umbrella (the POS stand's): its canopy clears a standing figure's head (figures are 1.35 × kit size) */
	standUmbrella: (k, x, z) => { k.cyl(0.03, 0.03, 2.75, '#e5e7eb', x, 0, z, { seg: 6 }); k.cyl(0.02, 1.1, 0.4, '#2563eb', x, 2.5, z, { seg: 10, open: true }); k.cyl(0.12, 0.14, 0.08, '#374151', x, 0, z, { seg: 8 }); },
	/** a small table (the POS terminal's) */
	smallTable: (k, x, z, ry) => k.at(x, z, ry, (kk) => table(kk, 0, 0, 0.6, 0.45, 0.72, '#d6d3d1', '#374151')),
	/** an enamel washing basin on a low stool (the buka's and the tea corner's washing up): opaque parts only, one call */
	basin: (k, x, z) => { k.cyl(0.16, 0.18, 0.3, '#6b4423', x, 0, z, { seg: 8 }); k.cyl(0.3, 0.22, 0.16, '#e5e7eb', x, 0.3, z, { seg: 14 }); k.cyl(0.28, 0.28, 0.01, '#93c5fd', x, 0.44, z, { seg: 14, fine: true }); },
	/** a chair (the bank's client chair) */
	chair: (k, x, z, ry) => chair(k, x, z, ry, '#374151'),
	/** three manila file jackets stacked on a desk top */
	fileStack: (k, x, z, ry) => k.at(x, z, ry, (kk) => kk.many(3, (i) => kk.box(0.32, 0.04, 0.24, ['#d6b27a', '#e7c98f', '#c9a227'][i], 0, 0.75 + i * 0.045, 0, { ry: (i - 1) * 0.08 }))),
	/** a shelf of medicine boxes (hospitals, the care home) */
	medShelf: (k, x, z, ry) => shelf(k, x, z, ry, 1.2, 1.8, '#f8fafc', MEDS, 4, 0.35),
	/** a shelf of parcels (the condo lobby) */
	parcelShelf: (k, x, z, ry) => shelf(k, x, z, ry, 1.4, 1.6, '#9ca3af', ['#c08a45', '#d6a35c', '#a16207', '#e0b878'], 4, 0.45),
	/** the care home's call bell: a small red light on the wall at 2 m (named 'callBell') */
	callBell: (k, x, z, ry) => k.at(x, z, ry, (kk) => { kk.box(0.24, 0.16, 0.03, '#e5e7eb', 0, 1.92, 0.015); kk.plane(0.18, 0.1, null, 0, 2.0, 0.035, { m: 'e', c: '#ef4444', id: 'callBell', cy: true }); }),
	/** the bank's ticket screen ("Now serving A047"): a frame and a named plane ('ticket', 0..1 UVs) for a canvas */
	ticketScreen: (k, x, z, ry) => k.at(x, z, ry, (kk) => { kk.box(1.08, 0.58, 0.05, '#111827', 0, 1.86, 0.025); kk.plane(1.0, 0.5, null, 0, 2.15, 0.055, { m: 'e', c: '#1e3a5f', id: 'ticket', cy: true }); })
};
/** one item of a routine's dressing, resolved to a point in the venue's frame (routine3d.ts resolves stations) */
export interface DressItem { kind: 'piece' | 'helper' | 'prop'; name: string; x: number; z: number; yaw?: number }
/** a dressing item this file can build (a helper or a pieces.ts key); 'prop' items are the routine's hand props */
export const canDress = (kind: DressItem['kind'], name: string) => (kind === 'helper' ? Object.hasOwn(DRESS_HELPERS, name) : kind === 'piece' ? Object.hasOwn(PIECES, name) : false);
/**
 * A routine's station dressing as one group (WORK-SPEC §2.6): its own group, never merged into the venue's static mesh,
 * one cached recipe per `key` and item list (baked by material kind: one to three draw calls for the lot, plus a
 * piece's animated parts, such as the generator's puff, which starts hidden: setRunning(group, true) shows it). Every
 * mesh carries `userData.routine = true`, so its calls and triangles are counted by tag. Dispose with releasePiece.
 */
export function buildDressing(THREE: Three, key: string, items: readonly DressItem[], opts: { tier?: 'high' | 'low' } = {}): THREE_NS.Group {
	const list = items.filter((it) => canDress(it.kind, it.name));
	const sig = list.map((it) => `${it.kind}:${it.name}@${it.x.toFixed(2)},${it.z.toFixed(2)},${(it.yaw ?? 0).toFixed(2)}`).join(';');
	const recipe: Recipe = ({ k, three }) => {
		for (const it of list) {
			if (it.kind === 'helper') DRESS_HELPERS[it.name](k, it.x, it.z, it.yaw ?? 0);
			else piece(k, three, it.name, it.x, it.z, it.yaw ?? 0);
		}
	};
	const g = buildRecipe(THREE, `dress|${key}|${sig}`, recipe, { W: 14, D: 10, H: 3 }, { lod: opts.tier === 'low' ? 'low' : 'high' });
	g.name = `routine:dress:${key}`;
	setRunning(g, false);
	g.traverse((o) => (o.userData.routine = true));
	return g;
}

/**
 * The moving parts a routine animates (WORK-SPEC §2.6), built as their own named objects instead of inside the merged
 * props, so the routine can move or hide them: `mover:boat` (the jetty's boat, yard / jetty), `mover:belt` (the
 * conveyor's boxes, shop / warehouse), `mover:onair` (the studio's ON AIR light, office / studio). Off shift they
 * stand where they always stood. Each is one cached recipe: 1 to 2 draw calls.
 */
const MOVERS: Partial<Record<VenueVariant, readonly { name: string; at: (W: number, D: number) => [number, number, number]; build: (k: Kit) => void }[]>> = {
	jetty: [{ name: 'boat', at: (_W, D) => [0.8, 0, -D / 2 + 0.9], build: (k) => { k.rbox(4.0, 0.6, 1.4, 0.3, '#f8fafc', 0, 0, 0); k.box(1.8, 0.8, 1.0, '#0ea5e9', -0.4, 0.6, 0); k.box(1.6, 0.4, 1.02, '#bae6fd', -0.4, 0.8, 0, { m: 'g' }); } }],
	warehouse: [{ name: 'belt', at: () => [0, 0.7, 0.9], build: (k) => k.row(8, 0.4, 0.3, 0.4, ['#d6a35c', '#c08a45'], -3.5, 2.5, 0, 0) }],
	studio: [{ name: 'onair', at: (_W, D) => [0, 2.49, -D / 2 + 0.075], build: (k) => k.plane(0.44, 0.13, null, 0, 0, 0, { m: 'e', c: '#ef4444', cy: true }) }]
};
/** the mover names a variant has (venue-rules, routine3d) */
export const moversOf = (v: VenueVariant): string[] => (MOVERS[v] ?? []).map((m) => `mover:${m.name}`);

// ---------------------------------------------------------------- layouts (§2.2)

interface SlotDef { name: SlotName; x: number; z: number; yaw: number; ax?: number; az?: number; seat?: number; floor?: number; work?: { x: number; z: number }; ride?: { x: number; z: number; yaw: number; seat: number }; section?: HallSection; place?: number }
/** who a place in a prayer hall is for: the men's rows, the women's section, a church's pews (all), the choir, the band */
export type HallSection = 'men' | 'women' | 'all' | 'choir' | 'band';
/** one place in a hall's rows: where a worshipper stands (and prays, or sits on the pew behind it) */
export interface HallPlace { x: number; z: number; yaw: number; y?: number; section: HallSection; row: number; col: number }
/**
 * A prayer hall or a church (round 4): its rows and the places in them, facing the qibla wall or the altar (both
 * the north wall), where the imam or the priest stands, the minbar or the pulpit, and what the hall has.
 */
export interface HallInfo {
	kind: 'mosque' | 'parish' | 'pentecostal';
	/** the way the rows face (the north wall: yaw π) */
	facing: number;
	/** the qibla (or altar) wall's z */
	wallZ: number;
	places: HallPlace[];
	/** the imam at the mihrab facing the qibla; the priest behind the altar facing the people */
	front: { x: number; z: number; yaw: number; y: number };
	/** the minbar's top step (the khutbah) or the pulpit (the sermon), facing the people */
	pulpit: { x: number; z: number; yaw: number; y: number };
	/** where the imam sits between the prayers, facing the hall */
	rest: { x: number; z: number; yaw: number; y: number };
	/** the women's screen (the mosque): a z line the men's rows are in front of and the women's behind */
	screenZ?: number;
	/** what the hall has (checked by venue-rules): 'mihrab', 'minbar', 'carpet', 'shoeRacks', 'wudu', 'womenScreen', ... */
	features: string[];
	/** a mosque's building (hm M): 'hall' (round 4's), 'victorian' (London), 'centre' (Toronto), 'courtyard' (Houston) */
	style?: 'hall' | MosqueHall;
	/**
	 * a mosque's qibla (hm M): the compass bearing its rows face (degrees from true north, from its real spot), and the
	 * hall's turn on the game map (x east, z south, north −z): yaw = −bearing (radians) about the up axis carries the
	 * hall's −z (the mihrab wall) onto (sin b, 0, −cos b), the way to Makkah
	 */
	bearing?: number;
	mapYaw?: number;
}
interface Layout {
	slots: SlotDef[];
	/** a prayer hall's rows and places (worship) */
	hall?: HallInfo;
	/** a floor painted for this room alone (the mosque's carpet with its rows), one texture over the whole floor */
	floor?: (THREE: Three, W: number, D: number) => THREE_NS.CanvasTexture | null;
	props: (k: Kit, three: Three, pal: Pal, W: number, D: number) => void;
	/** the way in, x on the south edge */
	doorX: number;
	/** windows on the back walls (x or z centres along the north and west walls) */
	windows?: { north: number[]; west: number[]; w?: number; h?: number; y?: number };
	/** areas a tap does not walk into: [x0, z0, x1, z1] */
	blocked?: [number, number, number, number][];
	/** sign position (on the north wall unless given) */
	sign?: { x: number; y: number; z: number; ry: number; w?: number };
	/** an indoor sign somewhere else on a back wall (side 0 north, 3 west): a mosque's qibla wall carries no sign */
	signAt?: { side: 0 | 3; x: number; y: number; z: number; ry: number };
}
const S = (name: SlotName, x: number, z: number, yaw: number, o: { ax?: number; az?: number; seat?: number; floor?: number } = {}): SlotDef => ({ name, x, z, yaw, ...o });
/** facing helpers: the yaw that looks north, south, east, west */
const N = PI, SO = 0, E = PI / 2, Wd = -PI / 2;
/** a seated slot on a chair whose front faces `yaw`, the avatar stopping beside it */
const seatAt = (name: SlotName, x: number, z: number, yaw: number, seat = 0.45, side = 0.6): SlotDef => {
	// beside the chair: to the figure's right
	const rx = Math.cos(yaw), rz = -Math.sin(yaw);
	return S(name, x, z, yaw, { ax: x - rx * side, az: z - rz * side, seat });
};
/** the five standing npc spots, given in pairs */
const npcs = (pts: [number, number, number][]): SlotDef[] => pts.map(([x, z, y]) => S('npc', x, z, y));

const GOODS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#f472b6', '#a855f7', '#f8fafc'];
const CLOTHES = ['#1d4ed8', '#be185d', '#f59e0b', '#0f766e', '#7c2d12', '#e5e7eb', '#111827'];

// ---------------------------------------------------------------- the prayer hall (round 4)
//
// 12 × 10. The qibla wall is the north wall (the back wall the default view looks at), the mihrab centred in it, the
// minbar to its right (as the rows face it: east). Wall-to-wall carpet with a saff line and a prayer-space arch for each
// place, the rows parallel to the qibla wall; the imam alone at the mihrab, about a metre ahead of the first row (his
// sujud reaches into the mihrab's foot). Four men's rows of 16, a low lattice screen, two women's rows of 12 behind it.
// The way in is the lobby in the south-west corner, tiled, with the shoe racks and the wudu: taps over a trough on the
// west wall and a low bench to sit at. No tables, no chairs, no loose mats.

/** the mosque's rows (z of the feet), places (x), the screen, the imam (world metres) */
export const MOSQUE = {
	menRows: [-2.55, -1.3, -0.05, 1.2],
	menX: (i: number) => -5.1 + 0.68 * i,
	menCols: 16,
	screenZ: 1.95,
	womenRows: [3.1, 4.35],
	womenX: (i: number) => -1.95 + 0.66 * i,
	/** (gate: 11, was 12; the section's east end is the sisters' wudu) */
	womenCols: 11,
	/**
	 * the sisters' wudu (gate): wudu uncovers the arms, the feet and the hair, so the women wash in their own screened
	 * corner at the east end of their section (east of x0, south of z0 to the south wall), not at the men's trough
	 */
	sistersWudu: { x0: 5.05, z0: 2.4, door: 0.55 },
	imam: [0, -3.8] as [number, number],
	/** the minbar: its x span, the platform's height and the khutbah step */
	minbar: { x0: 1.25, x1: 2.05, top: 1.0, z: -4.62 },
	/** the lobby: west of x0, south of the screen */
	lobbyX: -2.6,
	doorX: -4.3,
	/**
	 * the player's places: [men, women] for the daily prayer and for Jumu'ah (row, col). Jumu'ah's hall is already full
	 * and sitting when you come in (gate): your place is the one by the way in, the men's last row by the lobby, the
	 * women's first place by their door, so you never step over the people sitting for the khutbah
	 */
	pray: { men: [1, 5], women: [0, 3] } as Record<'men' | 'women', [number, number]>,
	jumuah: { men: [3, 1], women: [0, 0] } as Record<'men' | 'women', [number, number]>
};

/**
 * How each mosque is dressed (hm M): the same prayer hall (MOSQUE: its rows, places, screen, lobby), in the materials of
 * its building. 'hall' is round 4's (Lagos, Abuja); the others are the mosques abroad (interiors.ts InteriorDef.hall).
 */
interface MosqueLook {
	/** the walls (no city wash: the building's own paint or stone) and the skirting */
	wall: string;
	trim: string;
	carpet: { base: string; pile: [string, string]; field: string; line: string; cream: string; border: string; inner: string };
	/** the lobby's floor: round 4's cool tiles, Victorian encaustic tiles, big porcelain tiles, a courtyard's sandstone */
	lobby: 'tiles' | 'encaustic' | 'porcelain' | 'paving';
	/** the qibla and west walls' lower band (1 m), its tile row, the frieze under the cornice and its gold */
	dado: string;
	dadoRow: string[] | null;
	frieze: string;
	friezeRow: string[];
	/** the mihrab: its surround, the niche, the half-dome, the arch, the tile ring */
	mihrab: { surround: string; niche: string; dome: string; dome2: string; arch: string; ring: string[] };
	/** the minbar's wood (or marble) and its rails */
	wood: string;
	wood2: string;
	gold: string;
	/** the women's screen: rails and slats */
	screen: [string, string];
	windows: { north: number[]; west: number[]; w: number; h: number; y: number };
	/** the sign's z on the west wall over the lobby */
	signZ: number;
}
const MOSQUE_LOOKS: Record<'hall' | MosqueHall, MosqueLook> = {
	hall: {
		wall: '#f0fdf4', trim: '#ca8a04',
		carpet: { base: '#17603f', pile: ['#1a6b47', '#145536'], field: '#124d33', line: '#d6b25e', cream: '#efe3bf', border: '#7f1d1d', inner: '#d6b25e' },
		lobby: 'tiles', dado: '#cdeae3', dadoRow: ['#0f766e', '#1e3a8a', '#0f766e', '#c9a227'], frieze: '#0f3d2e', friezeRow: ['#c9a227', '#e3c068'],
		mihrab: { surround: '#e9dfc7', niche: '#0f3d2e', dome: '#0f3d2e', dome2: '#14532d', arch: '#c9a227', ring: ['#0f766e', '#c9a227'] },
		wood: '#6b4423', wood2: '#8a5a33', gold: '#c9a227', screen: ['#6b4423', '#8a5a33'],
		windows: { north: [-4.8], west: [-3.65, -1.55], w: 0.9, h: 1.6, y: 0.95 }, signZ: 3.2
	},
	// London: a converted Victorian building. Cream walls over a dark green dado with a timber rail, tall sash windows,
	// cast-iron columns where the old floor's beams were, radiators, the old fireplace kept as a shelf; a red carpet
	victorian: {
		wall: '#f1e6d0', trim: '#3b2a20',
		carpet: { base: '#7f1d1d', pile: ['#8c2222', '#701818'], field: '#681515', line: '#d6b25e', cream: '#f3e3bf', border: '#14532d', inner: '#d6b25e' },
		lobby: 'encaustic', dado: '#2f4a3a', dadoRow: null, frieze: '#2f4a3a', friezeRow: ['#c9a227', '#e3c068'],
		mihrab: { surround: '#5b3a22', niche: '#14532d', dome: '#0f3d2e', dome2: '#166534', arch: '#c9a227', ring: ['#7f1d1d', '#c9a227'] },
		wood: '#5b3a22', wood2: '#7a4e2d', gold: '#b8902f', screen: ['#5b3a22', '#7a4e2d'],
		windows: { north: [-4.8], west: [-3.75, -1.45], w: 0.82, h: 1.95, y: 0.75 }, signZ: 3.2
	},
	// Toronto: a large Islamic centre. White walls, a pale stone dado with a band of blue tile, tall windows, a white
	// marble mihrab and minbar, a white geometric screen for the women's section, a three-tier chandelier; a blue carpet
	centre: {
		wall: '#f8fafc', trim: '#94a3b8',
		carpet: { base: '#1e3a8a', pile: ['#22409a', '#1b3479'], field: '#1a3172', line: '#d6b25e', cream: '#e0e7ff', border: '#c9a227', inner: '#93c5fd' },
		lobby: 'porcelain', dado: '#dbe4ee', dadoRow: ['#1d4ed8', '#e0f2fe', '#0ea5e9', '#c9a227'], frieze: '#1e3a8a', friezeRow: ['#c9a227', '#e0f2fe'],
		mihrab: { surround: '#f1f5f9', niche: '#1e3a8a', dome: '#1e3a8a', dome2: '#1d4ed8', arch: '#c9a227', ring: ['#0ea5e9', '#1d4ed8'] },
		wood: '#e7e5e4', wood2: '#d6d3d1', gold: '#c9a227', screen: ['#e2e8f0', '#f8fafc'],
		windows: { north: [-4.7], west: [-3.95, -1.25], w: 1.15, h: 2.0, y: 0.7 }, signZ: 3.2
	},
	// Houston: a purpose-built masjid round a courtyard. Sandstone walls, a zellige dado, pointed windows of coloured
	// glass, a horseshoe-arched mihrab, an arcade onto the courtyard (sandstone paving, the wudu fountain, a palm); teal carpet
	courtyard: {
		wall: '#f2e3c6', trim: '#8a5a33',
		carpet: { base: '#115e59', pile: ['#136b65', '#0f4f4b'], field: '#0e4b47', line: '#d6b25e', cream: '#f5e6c8', border: '#9a3412', inner: '#d6b25e' },
		lobby: 'paving', dado: '#ead9b5', dadoRow: ['#0f766e', '#1e3a8a', '#b45309', '#f8fafc', '#0f766e', '#ca8a04'], frieze: '#9a3412', friezeRow: ['#e3c068', '#f5e6c8'],
		mihrab: { surround: '#f5e6c8', niche: '#0f4f4b', dome: '#0f4f4b', dome2: '#115e59', arch: '#c9a227', ring: ['#0f766e', '#1e3a8a'] },
		wood: '#4a2c17', wood2: '#6b4423', gold: '#c9a227', screen: ['#4a2c17', '#6b4423'],
		windows: { north: [-4.8], west: [-3.65, -1.55], w: 0.9, h: 1.75, y: 0.85 }, signZ: 2.9
	}
};

/** the carpet: a saff line and an arch per place, pointing to the qibla; the lobby's floor; painted once per page and look */
function paintMosqueFloor(THREE: Three, W: number, D: number, style: 'hall' | MosqueHall = 'hall'): THREE_NS.CanvasTexture | null {
	if (typeof document === 'undefined') return null;
	const key = `mosque|${W}|${D}|${style}`;
	const hit = floorTex.get(key);
	if (hit) return hit;
	const L = MOSQUE_LOOKS[style];
	const c = document.createElement('canvas');
	const ppm = 85;
	c.width = Math.round(W * ppm);
	c.height = Math.round(D * ppm);
	const g = c.getContext('2d')!;
	const X = (x: number) => (x + W / 2) * ppm, Z = (z: number) => (z + D / 2) * ppm;
	const { base: CARPET, field: FIELD, line: GOLD, cream: CREAM, border: RED, inner } = L.carpet;
	g.fillStyle = CARPET;
	g.fillRect(0, 0, c.width, c.height);
	// a fine pile
	const r = rng(91);
	for (let i = 0; i < 9000; i++) { g.fillStyle = r() < 0.5 ? L.carpet.pile[0] : L.carpet.pile[1]; g.fillRect(r() * c.width, r() * c.height, 1.5, 1.5); }
	// the border round the hall
	g.strokeStyle = RED; g.lineWidth = 10; g.strokeRect(5, 5, c.width - 10, c.height - 10);
	g.strokeStyle = inner; g.lineWidth = 3; g.strokeRect(13, 13, c.width - 26, c.height - 26);
	/** one place: the arch from the toes forward to where the forehead goes, its top pointed toward the qibla */
	const arch = (x: number, zFeet: number, w: number) => {
		const x0 = X(x - w / 2), x1 = X(x + w / 2), zb = Z(zFeet - 0.16), zt = Z(zFeet - 1.12), zs = Z(zFeet - 0.84);
		g.beginPath();
		g.moveTo(x0, zb);
		g.lineTo(x0, zs);
		g.quadraticCurveTo(x0, zt + (zs - zt) * 0.2, (x0 + x1) / 2, zt);
		g.quadraticCurveTo(x1, zt + (zs - zt) * 0.2, x1, zs);
		g.lineTo(x1, zb);
		g.closePath();
		g.fillStyle = FIELD;
		g.fill();
		g.strokeStyle = GOLD;
		g.lineWidth = 2;
		g.stroke();
		// a small lamp motif in the arch
		g.fillStyle = CREAM;
		g.beginPath();
		g.arc((x0 + x1) / 2, zs - 4, 3.5, 0, Math.PI * 2);
		g.fill();
	};
	const band = (zFeet: number, x0: number, x1: number) => {
		// the saff line: just ahead of the toes, the whole row's width
		g.fillStyle = CREAM;
		g.fillRect(X(x0), Z(zFeet - 0.2) - 2, X(x1) - X(x0), 4);
		g.fillStyle = GOLD;
		g.fillRect(X(x0), Z(zFeet + 0.06) - 1, X(x1) - X(x0), 2);
	};
	for (const z of MOSQUE.menRows) {
		band(z, -W / 2 + 0.15, W / 2 - 0.15);
		for (let i = 0; i < MOSQUE.menCols; i++) arch(MOSQUE.menX(i), z, 0.6);
	}
	for (const z of MOSQUE.womenRows) {
		band(z, MOSQUE.lobbyX + 0.25, MOSQUE.sistersWudu.x0 - 0.1);
		for (let i = 0; i < MOSQUE.womenCols; i++) arch(MOSQUE.womenX(i), z, 0.58);
	}
	{
		// the sisters' wudu (gate): its corner tiled, a marble step at its edge, a drain under the trough
		const sw = MOSQUE.sistersWudu, x0 = X(sw.x0), z0 = Z(sw.z0), x1 = c.width, z1 = c.height, step = 0.4 * ppm;
		g.fillStyle = '#e7e2d6';
		g.fillRect(x0, z0, x1 - x0, z1 - z0);
		g.strokeStyle = '#c9c2b2';
		g.lineWidth = 2;
		for (let x = x0; x <= x1; x += step) { g.beginPath(); g.moveTo(x, z0); g.lineTo(x, z1); g.stroke(); }
		for (let z = z0; z <= z1; z += step) { g.beginPath(); g.moveTo(x0, z); g.lineTo(x1, z); g.stroke(); }
		g.fillStyle = '#d6d3d1';
		g.fillRect(x0 - 4, z0, 8, z1 - z0);
		g.fillRect(x0, z0 - 4, x1 - x0, 8);
		g.fillStyle = '#9aa3a8';
		// the drain along the trough's foot (the trough stands on the west screen, facing east)
		g.fillRect(X(sw.x0 + 0.42), Z(sw.z0 + 0.7), 0.1 * ppm, 1.4 * ppm);
	}
	// the lobby (or the courtyard): its floor, the drain along the wudu
	const lx0 = 0, lz0 = Z(MOSQUE.screenZ), lx1 = X(MOSQUE.lobbyX), lz1 = c.height;
	const grid = (step: number, fill: string, line: string, lw = 2) => {
		g.fillStyle = fill;
		g.fillRect(lx0, lz0, lx1 - lx0, lz1 - lz0);
		g.strokeStyle = line;
		g.lineWidth = lw;
		for (let x = lx0; x <= lx1; x += step * ppm) { g.beginPath(); g.moveTo(x, lz0); g.lineTo(x, lz1); g.stroke(); }
		for (let z = lz0; z <= lz1; z += step * ppm) { g.beginPath(); g.moveTo(lx0, z); g.lineTo(lx1, z); g.stroke(); }
	};
	if (L.lobby === 'tiles') grid(0.4, '#e7e2d6', '#c9c2b2');
	else if (L.lobby === 'porcelain') grid(0.6, '#e5e7eb', '#cbd5e1', 1.5);
	else if (L.lobby === 'encaustic') {
		// a Victorian hallway: red and black quarry squares on the diagonal, a cream border
		const s = 0.22 * ppm;
		g.fillStyle = '#efe3c8';
		g.fillRect(lx0, lz0, lx1 - lx0, lz1 - lz0);
		g.save();
		g.beginPath();
		g.rect(lx0 + 10, lz0 + 10, lx1 - lx0 - 20, lz1 - lz0 - 20);
		g.clip();
		// diamonds corner to corner, the rows alternating red and black (the cream shows between them as smaller diamonds)
		for (let j = 0; j * s * 0.5 <= lz1 - lz0 + s; j++)
			for (let i = -1; i * s <= lx1 - lx0 + s; i++) {
				const cx = lx0 + i * s + (j % 2) * s * 0.5, cz = lz0 + j * s * 0.5, h = s * 0.42;
				g.fillStyle = j % 2 ? '#8c2f1c' : '#1f1b18';
				g.beginPath();
				g.moveTo(cx, cz - h); g.lineTo(cx + h, cz); g.lineTo(cx, cz + h); g.lineTo(cx - h, cz);
				g.closePath();
				g.fill();
			}
		g.restore();
		g.strokeStyle = '#1f1b18'; g.lineWidth = 3; g.strokeRect(lx0 + 9, lz0 + 9, lx1 - lx0 - 18, lz1 - lz0 - 18);
	} else {
		// a courtyard: big sandstone flags, a star of darker stone in the middle
		grid(0.55, '#e9d8b4', '#c8b48a', 2.5);
		const sr = rng(7);
		for (let i = 0; i < 1400; i++) { g.fillStyle = sr() < 0.5 ? '#dcc8a0' : '#f1e3c4'; g.fillRect(lx0 + sr() * (lx1 - lx0), lz0 + sr() * (lz1 - lz0), 2, 2); }
		const cx = (lx0 + lx1) / 2 + 0.3 * ppm, cz = (lz0 + lz1) / 2;
		g.fillStyle = '#b45309';
		g.beginPath();
		for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, rr = (k % 2 ? 0.22 : 0.42) * ppm; g.lineTo(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr); }
		g.closePath();
		g.fill();
		g.fillStyle = '#0f766e';
		g.beginPath(); g.arc(cx, cz, 0.12 * ppm, 0, Math.PI * 2); g.fill();
	}
	g.fillStyle = '#9aa3a8';
	g.fillRect(X(-W / 2 + 0.55), Z(2.2), 0.12 * ppm, (4.15 - 2.2) * ppm);
	// the carpet's edge at the lobby: a step of marble
	g.fillStyle = '#d6d3d1';
	g.fillRect(lx0, lz0 - 4, lx1 - lx0, 8);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 4;
	floorTex.set(key, t);
	return t;
}

/** an arched frame round a window (or a niche): two jambs and a half ring */
function archFrame(k: Kit, w: number, h: number, y: number, c: string, t = 0.08, d = 0.06) {
	k.box(t, h, d, c, -w / 2 - t / 2, y, 0);
	k.box(t, h, d, c, w / 2 + t / 2, y, 0);
	k.tor(w / 2 + t / 2, t / 2, c, 0, y + h, 0, { arc: PI, seg: 14 });
}
/**
 * A geometric roundel (gate): a gold ring on deep green round an eight-pointed star (the khatam: two squares a quarter
 * turn apart), a green heart and a gold boss. Round 4's free 'calligraphy' strokes read as a '£' at phone size, and real
 * calligraphy is only drawn from a vetted source, so the wall carries geometry, as many mosques' walls do.
 */
function roundel(k: Kit, r: number) {
	k.cyl(r, r, 0.03, '#0f3d2e', 0, 0, 0, { rx: PI / 2, cy: true, seg: 24 });
	k.tor(r, 0.022, '#c9a227', 0, 0, 0.016, { seg: 28 });
	k.tor(r * 0.86, 0.008, '#c9a227', 0, 0, 0.02, { seg: 24 });
	khatam(k, r * 0.72, '#e3c068', '#0f3d2e', 0, 0.022);
}
/** an eight-pointed star of points `R` from its centre (x, y) on a wall (z out of it): two squares, a heart, a boss */
function khatam(k: Kit, R: number, gold: string, heart: string, y: number, z: number) {
	const side = R * Math.SQRT2;
	k.many(2, (i) => k.box(side, side, 0.01, gold, 0, y, z, { rz: (i * PI) / 4, cy: true }));
	k.cyl(R * 0.62, R * 0.62, 0.01, heart, 0, y, z + 0.008, { rx: PI / 2, cy: true, seg: 8 });
	k.sph(R * 0.16, gold, 0, y, z + 0.014, { cy: true, seg: 6 });
}
/** a low lattice screen along x (z fixed) from x0 to x1, height h */
function lattice(k: Kit, x0: number, x1: number, z: number, h: number, alongZ = false, [wood, light]: [string, string] = ['#6b4423', '#8a5a33']) {
	const len = x1 - x0, mid = (x0 + x1) / 2;
	const put = (w: number, hh: number, d: number, c: string, a: number, y: number) => (alongZ ? k.box(d, hh, w, c, z, y, a) : k.box(w, hh, d, c, a, y, z));
	put(len, 0.08, 0.06, wood, mid, 0);
	put(len, 0.06, 0.07, wood, mid, h - 0.06);
	put(len, 0.03, 0.04, light, mid, h * 0.62);
	const n = Math.max(2, Math.round(len / 0.13));
	k.many(n, (i) => put(0.025, h - 0.12, 0.03, light, x0 + (len * (i + 0.5)) / n, 0.07));
	const posts = Math.max(2, Math.round(len / 1.4) + 1);
	k.many(posts, (i) => put(0.06, h + 0.06, 0.08, wood, x0 + (len * i) / (posts - 1), 0));
}

/** a sash window's joinery round a window opening: the frame, the meeting rail, the glazing bars, a sill */
function sash(k: Kit, w: number, h: number, y: number) {
	const F = '#f5f3ec', t = 0.06;
	k.box(w + 2 * t, t, 0.05, F, 0, y - t, 0.02);
	k.box(w + 2 * t, t, 0.05, F, 0, y + h, 0.02);
	k.box(t, h, 0.05, F, -w / 2 - t / 2, y, 0.02);
	k.box(t, h, 0.05, F, w / 2 + t / 2, y, 0.02);
	k.box(w, 0.045, 0.05, F, 0, y + h / 2 - 0.02, 0.03);
	k.many(2, (i) => k.box(0.022, h, 0.03, F, (i ? 1 : -1) * w / 6, y, 0.025));
	// the stone sill and a segmental head of the plaster reveal
	k.box(w + 0.24, 0.05, 0.12, '#d6cfc0', 0, y - t - 0.05, 0.05);
	k.tor(w / 2 + t, 0.03, F, 0, y + h + 0.02, 0.02, { arc: PI, seg: 12, s: [1, 0.35, 1] });
}
/** a cast-iron column radiator under a window, along x */
function radiator(k: Kit, w: number) {
	const C = '#f3f4f6';
	k.box(w, 0.05, 0.08, C, 0, 0.12, 0.05);
	k.box(w, 0.05, 0.08, C, 0, 0.62, 0.05);
	k.row(Math.round(w / 0.06), 0.035, 0.5, 0.07, C, -w / 2 + 0.03, w / 2 - 0.03, 0.14, 0.05);
	k.many(2, (i) => k.box(0.04, 0.14, 0.04, '#9ca3af', (i ? 1 : -1) * (w / 2 - 0.08), 0, 0.05));
}
/** a Victorian cast-iron column (painted), floor to cornice */
function ironColumn(k: Kit, x: number, z: number, h = 2.95) {
	const C = '#1f3b2d', G = '#b8902f';
	k.box(0.24, 0.18, 0.24, C, x, 0, z);
	k.cyl(0.09, 0.11, 0.12, C, x, 0.18, z, { seg: 10 });
	k.cyl(0.065, 0.075, h - 0.55, C, x, 0.3, z, { seg: 10 });
	k.tor(0.08, 0.018, G, x, h - 0.27, z, { rx: PI / 2, seg: 12 });
	k.cyl(0.17, 0.075, 0.2, C, x, h - 0.25, z, { seg: 10 });
	k.box(0.36, 0.06, 0.36, C, x, h - 0.05, z);
}
/** a hanging lamp on a rod: a brass gallery and a glass globe */
function pendant(k: Kit, x: number, z: number, drop = 0.5, top = 3.0) {
	k.cyl(0.008, 0.008, drop, '#78350f', x, top - drop, z, { seg: 4 });
	k.cyl(0.07, 0.04, 0.06, '#a8822f', x, top - drop - 0.05, z, { seg: 10 });
	k.sph(0.13, '#fff3c4', x, top - drop - 0.17, z, { m: 'e', seg: 10, cy: true });
}
/** a palm in a stone planter (the courtyard's one tree) */
function palm(k: Kit, x: number, z: number) {
	k.cyl(0.36, 0.32, 0.42, '#c8b48a', x, 0, z, { seg: 12 });
	k.cyl(0.31, 0.31, 0.04, '#6b4f2a', x, 0.4, z, { seg: 12 });
	const trunk = 2.0;
	k.many(7, (i) => k.cyl(0.085 - i * 0.004, 0.095 - i * 0.004, trunk / 7 + 0.01, i % 2 ? '#8a6a45' : '#7a5c3a', x + i * 0.018, 0.42 + (i * trunk) / 7, z - i * 0.01, { seg: 8 }));
	const tx = x + 0.13, ty = 0.42 + trunk, tz = z - 0.07;
	k.sph(0.12, '#6b4f2a', tx, ty, tz, { seg: 8, cy: true });
	k.many(9, (i) => {
		const a = (i / 9) * PI * 2;
		k.at(tx, tz, -a, (kk) => {
			kk.box(0.95, 0.02, 0.2, i % 2 ? '#2f7a45' : '#3f8f52', 0.45, ty - 0.12, 0, { rz: -0.42 });
			kk.box(0.5, 0.02, 0.12, '#245f36', 0.95, ty - 0.42, 0, { rz: -0.9 });
		});
	});
}
/** a pierced brass lantern (the courtyard mosque's lights): a lit glass body, a cap, a chain */
function lantern(k: Kit, x: number, z: number, y: number, s = 1) {
	k.cyl(0.008, 0.008, 3.0 - y - 0.35 * s, '#78350f', x, y + 0.35 * s, z, { seg: 4 });
	k.cyl(0.13 * s, 0.1 * s, 0.32 * s, '#ffe7a8', x, y, z, { m: 'e', seg: 8 });
	k.cyl(0.0, 0.15 * s, 0.14 * s, '#a8822f', x, y + 0.32 * s, z, { seg: 8 });
	k.cyl(0.11 * s, 0.13 * s, 0.04 * s, '#a8822f', x, y - 0.03 * s, z, { seg: 8 });
	k.sph(0.025 * s, '#a8822f', x, y + 0.47 * s, z, { seg: 6 });
}
/** a ceiling fan (Houston): a rod, a motor, five blades */
function fan(k: Kit, x: number, z: number) {
	k.cyl(0.015, 0.015, 0.4, '#3f3f46', x, 2.6, z, { seg: 5 });
	k.cyl(0.12, 0.12, 0.1, '#52525b', x, 2.52, z, { seg: 10 });
	k.many(5, (i) => { const a = (i / 5) * PI * 2; k.box(0.62, 0.015, 0.13, '#5b3a22', x + Math.cos(a) * 0.4, 2.55, z + Math.sin(a) * 0.4, { ry: -a }); });
}
/** coloured glass in a pointed window (lit by the day; emissive so it glows at night too) */
function stainedGlass(k: Kit, w: number, h: number, y: number) {
	const cols = ['#1e40af', '#0f766e', '#b45309', '#7c2d12', '#ca8a04', '#0e7490'];
	const n = 3, m = 5, cw = w / n, ch = h / m;
	k.many(n * m, (i) => { const a = i % n, b = Math.floor(i / n); k.box(cw - 0.03, ch - 0.03, 0.01, cols[(a * 2 + b) % cols.length], -w / 2 + cw * (a + 0.5), y + ch * b + 0.015, 0.012, { m: 'e', fine: true }); });
	// the pointed head: two leaning bars meeting at its apex (gate: 0.22 w / sin 0.62 long; at 0.62 w they crossed past the
	// centre and drew an X, a church window's saltire), and a small eight-pointed star of lit glass inside it
	k.box(0.05, w * 0.38, 0.04, '#78350f', -w * 0.22, y + h - 0.02, 0.02, { rz: -0.62, pb: true });
	k.box(0.05, w * 0.38, 0.04, '#78350f', w * 0.22, y + h - 0.02, 0.02, { rz: 0.62, pb: true });
	// (in front of the frieze, which crosses the head on the west wall)
	const side = w * 0.08 * Math.SQRT2;
	k.many(2, (i) => k.box(side, side, 0.01, '#ca8a04', 0, y + h + w * 0.07, 0.035, { rz: (i * PI) / 4, cy: true, m: 'e', fine: true }));
}

function mosqueLayout(W: number, D: number, style?: MosqueHall): Layout {
	const hw = W / 2, hd = D / 2;
	const M = MOSQUE;
	const look = style ?? 'hall';
	const LK = MOSQUE_LOOKS[look];
	const places: HallPlace[] = [];
	M.menRows.forEach((z, row) => { for (let col = 0; col < M.menCols; col++) places.push({ x: M.menX(col), z, yaw: N, section: 'men', row, col }); });
	M.womenRows.forEach((z, row) => { for (let col = 0; col < M.womenCols; col++) places.push({ x: M.womenX(col), z, yaw: N, section: 'women', row, col }); });
	const at = (section: 'men' | 'women', [row, col]: [number, number]) => places.findIndex((p) => p.section === section && p.row === row && p.col === col);
	const mat = (section: 'men' | 'women', rc: [number, number]): SlotDef => {
		const i = at(section, rc);
		return { ...S('mat', places[i].x, places[i].z, N), section, place: i };
	};
	const mb = M.minbar;
	/** what each building has besides the prayer hall itself (venue-rules reads these) */
	const EXTRA: Record<'hall' | MosqueHall, string[]> = {
		hall: [],
		victorian: ['sashWindows', 'ironColumns', 'radiators', 'fireplace', 'ledTimetable', 'encausticTiles'],
		centre: ['bigChandelier', 'geometricScreen', 'noticeScreen', 'donationKiosk', 'marbleMihrab'],
		courtyard: ['courtyard', 'arcade', 'palm', 'stainedGlass', 'ceilingFans', 'horseshoeMihrab']
	};
	const hall: HallInfo = {
		kind: 'mosque',
		facing: N,
		wallZ: -hd,
		places,
		front: { x: M.imam[0], z: M.imam[1], yaw: N, y: 0 },
		pulpit: { x: (mb.x0 + mb.x1) / 2, z: mb.z, yaw: SO, y: mb.top },
		rest: { x: -1.25, z: -4.2, yaw: SO, y: 0 },
		screenZ: M.screenZ,
		// the hall's light: round 4's chandelier (Toronto's, three tiers), London's pendants, Houston's lanterns
		features: ['mihrab', 'minbar', 'carpet', 'saff', 'shoeRacks', 'wudu', 'sistersWudu', 'womenScreen', 'calligraphy', look === 'victorian' ? 'pendants' : look === 'courtyard' ? 'lanterns' : 'chandelier', 'windows', 'imamRug', 'prayerTimes', ...EXTRA[look]],
		style: look
	};
	const blocked: [number, number, number, number][] = [
		// the minbar, the mihrab's foot, the screens (thick enough to stop a walk), the wudu and its bench, the racks, the shelf
		[mb.x0 - 0.1, -hd, mb.x1 + 0.1, -3.6], [-0.85, -hd, 0.85, -4.9],
		[M.lobbyX, M.screenZ - 0.2, hw, M.screenZ + 0.2], [M.lobbyX - 0.25, M.screenZ - 0.2, M.lobbyX + 0.25, 2.3], [M.lobbyX - 0.25, 3.2, M.lobbyX + 0.25, hd],
		[-hw, 2.1, -4.8, 4.15], [-3.25, 3.35, M.lobbyX - 0.25, 4.85], [-hw, -3.15, -5.45, -2.05]
	];
	// the south-west corner: the second shoe rack (round 4), the palm's planter (Houston), the shoe rack and kiosk elsewhere
	// (Houston: and the arcade's piers on the lobby's edge, the way into the men's rows open between them)
	if (look === 'courtyard') blocked.push([-hw, 4.1, -4.95, hd], [-3.55, 4.4, -2.85, hd], [-hw, 1.83, -hw + 0.26, 2.11], [-4.94, 1.83, -4.66, 2.11]);
	else blocked.push([-hw, 4.55, -4.95, hd]);
	// the sisters' wudu (gate): its screens, the trough and the stool
	blocked.push([M.sistersWudu.x0 - 0.05, M.sistersWudu.z0 - 0.05, hw, hd]);
	// London's fireplace on the west wall; Toronto's donation kiosk by the women's way in
	if (look === 'victorian') blocked.push([-hw, -0.25, -5.65, 1.15]);
	if (look === 'centre') blocked.push([-3.45, 4.45, -3.05, 4.8]);
	return {
		doorX: M.doorX,
		hall,
		floor: (T, w, d) => paintMosqueFloor(T, w, d, look),
		// the name over the lobby, not on the qibla wall
		signAt: { side: 3, x: -hw + 0.012, y: 2.4, z: LK.signZ, ry: PI / 2 },
		windows: LK.windows,
		blocked,
		slots: [
			// the player's places in the rows: the daily prayer (men, women), Jumu'ah (men, women)
			mat('men', M.pray.men), mat('women', M.pray.women), mat('men', M.jumuah.men), mat('women', M.jumuah.women),
			S('stage', M.imam[0], M.imam[1], N),
			S('board', -hw + 0.6, 0.45, Wd),
			S('corner', -hw + 0.7, -hd + 0.7, PI * 0.75),
			S('center', M.doorX, 3.0, N),
			S('door', M.doorX, hd - 0.6, N),
			...npcs([[-3.3, 2.6, E], [-4.6, 3.75, N], [5.6, -1.9, Wd], [5.6, 0.6, Wd], [-3.55, 4.3, N]])
		],
		props: (k, three) => {
			const GOLD = LK.gold, TEAL = '#0f766e', WOOD = LK.wood, WOOD2 = LK.wood2;
			const MH = LK.mihrab;
			const win = LK.windows;
			// ---- the qibla wall: the dado (tiles, or a Victorian painted dado and its rail), the frieze, the mihrab, the roundels, the prayer times
			k.box(W, 1.0, 0.04, LK.dado, 0, 0, -hd + 0.02);
			if (LK.dadoRow) k.row(30, 0.36, 0.05, 0.05, LK.dadoRow, -hw + 0.2, hw - 0.2, 0.92, -hd + 0.035);
			else k.box(W, 0.06, 0.06, WOOD, 0, 0.97, -hd + 0.04);
			k.box(W, 0.18, 0.05, LK.frieze, 0, 2.62, -hd + 0.03);
			k.row(36, 0.12, 0.05, 0.06, LK.friezeRow, -hw + 0.2, hw - 0.2, 2.68, -hd + 0.05, { fine: true });
			if (look === 'victorian') k.box(W, 0.12, 0.1, '#f5f3ec', 0, 2.88, -hd + 0.05);
			// (in front of the dado: its back panel just touches the dado's face)
			k.at(0, -hd + 0.09, 0, (kk) => {
				// the mihrab: a surround, the niche (dark, its half-dome darker still), an arch on two slender columns, a lamp
				// hanging inside; nothing stands out from the wall where the imam's sujud reaches
				kk.box(1.75, 2.88, 0.02, MH.surround, 0, 0, -0.04);
				kk.row(7, 0.2, 0.2, 0.02, MH.ring, -0.75, 0.75, 2.62, -0.025, { fine: true });
				kk.box(1.3, 2.05, 0.02, MH.niche, 0, 0.06, -0.02);
				kk.cyl(0.65, 0.65, 0.02, MH.dome, 0, 2.11, -0.02, { rx: PI / 2, cy: true, seg: 18 });
				kk.cyl(0.5, 0.5, 0.022, MH.dome2, 0, 2.11, -0.015, { rx: PI / 2, cy: true, seg: 16 });
				// (only the disc's upper half shows: the half-dome over the niche)
				kk.box(1.02, 0.52, 0.012, MH.niche, 0, 1.59, -0.002);
				kk.row(5, 0.16, 0.1, 0.02, [shade(MH.niche, 1.35), MH.dome2], -0.4, 0.4, 2.0, -0.012, { fine: true });
				if (look === 'courtyard') {
					// a horseshoe arch of red and cream voussoirs (Andalusian), its ring past the half circle
					kk.many(17, (i) => {
						const a = -0.42 + (i / 16) * (PI + 0.84);
						kk.box(0.205, 0.12, 0.04, i % 2 ? '#9a3412' : '#f5e6c8', Math.cos(a) * 0.71, 2.11 + Math.sin(a) * 0.71, 0.02, { rz: a + PI / 2, cy: true });
					});
					kk.many(2, (i) => kk.cyl(0.045, 0.045, 1.75, '#f5e6c8', (i ? 1 : -1) * 0.69, 0.06, 0.03, { seg: 8 }));
				} else {
					kk.at(0, 0, 0, (k2) => archFrame(k2, 1.3, 2.05, 0.06, MH.arch, 0.07, 0.06), 0);
					kk.many(2, (i) => kk.cyl(0.035, 0.035, 2.0, MH.arch, (i ? 1 : -1) * 0.69, 0.06, 0.03, { seg: 8 }));
				}
				if (look === 'victorian') {
					// a carved timber frame round the old wall's new mihrab: a cornice and two pilasters
					kk.box(1.95, 0.12, 0.06, WOOD, 0, 2.88, 0.0);
					kk.many(2, (i) => kk.box(0.1, 2.88, 0.05, WOOD2, (i ? 1 : -1) * 0.92, 0, 0.0));
				}
				if (look === 'centre') {
					// a white marble frame with a band of blue tile up both sides
					const BLUE = ['#1d4ed8', '#e0f2fe', '#0ea5e9'];
					kk.many(18, (i) => kk.box(0.1, 0.24, 0.02, BLUE[i % 3], (i < 9 ? -1 : 1) * 0.82, 0.15 + (i % 9) * 0.29, -0.01, { fine: true }));
				}
				kk.cyl(0.006, 0.006, 0.42, '#78350f', 0, 1.72, 0.0, { seg: 4 });
				kk.sph(0.065, '#fff3c4', 0, 1.6, 0.0, { m: 'e', seg: 8 });
			});
			for (const x of [-2.8, 3.55]) k.at(x, -hd + 0.06, 0, (kk) => kk.at(0, 0, 0, (k2) => roundel(k2, 0.42), 2.05));
			// the prayer times: six lit rows on a dark board (London: a red LED timetable, as in a British mosque)
			k.at(4.9, -hd + 0.05, 0, (kk) => {
				kk.box(0.8, 0.95, 0.04, '#111827', 0, 1.35, 0);
				const [a, b] = look === 'victorian' ? ['#f87171', '#fbbf24'] : ['#fde68a', '#4ade80'];
				kk.many(6, (i) => { kk.box(0.24, 0.07, 0.01, a, -0.2, 2.15 - i * 0.13, 0.025, { m: 'e' }); kk.box(0.3, 0.07, 0.01, b, 0.18, 2.15 - i * 0.13, 0.025, { m: 'e' }); });
			});
			// the imam's own rug in front of the mihrab (the one rug in the hall: the carpet is the prayer space)
			k.box(0.92, 0.012, 1.12, '#7f1d1d', M.imam[0], 0.003, M.imam[1] - 0.5);
			k.box(0.74, 0.013, 0.94, look === 'victorian' ? '#14532d' : '#9f1239', M.imam[0], 0.004, M.imam[1] - 0.5);
			k.box(0.36, 0.014, 0.3, '#c9a227', M.imam[0], 0.005, M.imam[1] - 0.86);
			// ---- the minbar: steep steps up to a seat under a small dome, a gate at the foot, rails both sides
			k.at((mb.x0 + mb.x1) / 2, 0, 0, (kk) => {
				const w = mb.x1 - mb.x0;
				kk.box(w, mb.top, 0.5, WOOD, 0, 0, -hd + 0.27);
				for (let i = 0; i < 4; i++) kk.box(w - 0.08, mb.top - 0.2 * (i + 1) + 0.0, 0.2, WOOD2, 0, 0, -hd + 0.62 + 0.2 * i);
				for (const sd of [-1, 1]) {
					// the side panels, stepping down with the stairs, and the sloping rail
					kk.box(0.05, mb.top + 0.5, 0.5, WOOD, (sd * w) / 2, 0, -hd + 0.27);
					for (let i = 0; i < 4; i++) kk.box(0.05, mb.top - 0.2 * (i + 1) + 0.5, 0.2, WOOD, (sd * w) / 2, 0, -hd + 0.62 + 0.2 * i);
					kk.box(0.06, 0.06, 1.0, GOLD, (sd * w) / 2, 1.22, -hd + 0.93, { rx: 0.66, cy: true });
				}
				// the canopy over the top
				kk.many(4, (i) => kk.cyl(0.03, 0.03, 1.85, GOLD, ((i % 2 ? 1 : -1) * (w - 0.08)) / 2, mb.top, -hd + 0.1 + (i < 2 ? 0 : 0.36), { seg: 6 }));
				kk.box(w + 0.06, 0.08, 0.5, WOOD, 0, mb.top + 1.85, -hd + 0.28);
				kk.sph(0.3, look === 'centre' ? '#1e3a8a' : look === 'courtyard' ? '#0f766e' : '#14532d', 0, mb.top + 1.8, -hd + 0.28, { s: [1, 0.85, 1], seg: 10 });
				kk.cyl(0.015, 0.015, 0.16, GOLD, 0, mb.top + 2.28, -hd + 0.28, { seg: 5 });
				// the gate at the foot
				kk.many(2, (i) => kk.box(0.06, 1.7, 0.06, GOLD, (i ? 1 : -1) * (w / 2 - 0.02), 0, -hd + 1.3));
				kk.tor(w / 2 - 0.02, 0.03, GOLD, 0, 1.7, -hd + 1.3, { arc: PI, seg: 10 });
			});
			// ---- the windows: round 4's gold arches; London's sash windows; Toronto's tall frames; Houston's coloured glass
			const frame = (kk: Kit) => {
				if (look === 'victorian') sash(kk, win.w, win.h, win.y);
				else if (look === 'courtyard') { stainedGlass(kk, win.w, win.h, win.y); archFrame(kk, win.w, win.h, win.y, '#9a3412', 0.08); }
				else if (look === 'centre') { archFrame(kk, win.w, win.h, win.y, '#cbd5e1', 0.06); kk.box(win.w, 0.03, 0.03, '#cbd5e1', 0, win.y + win.h * 0.62, 0.02); }
				else archFrame(kk, win.w, win.h, win.y, GOLD);
			};
			for (const z of win.west) k.at(-hw + 0.03, z, PI / 2, frame);
			for (const x of win.north) k.at(x, -hd + 0.03, 0, frame);
			// ---- the west wall: the dado and its frieze, the Qur'an shelf, the notice board (or the fireplace, or a screen)
			k.box(0.04, 1.0, M.screenZ + hd, LK.dado, -hw + 0.02, 0, (M.screenZ - hd) / 2);
			if (LK.dadoRow) k.row(18, 0.05, 0.05, 0.36, LK.dadoRow, -hd + 0.2, M.screenZ - 0.2, 0.92, -hw + 0.035, { axis: 'z' });
			else k.box(0.06, 0.06, M.screenZ + hd, WOOD, -hw + 0.04, 0.97, (M.screenZ - hd) / 2);
			k.box(0.05, 0.18, M.screenZ + hd, LK.frieze, -hw + 0.03, 2.62, (M.screenZ - hd) / 2);
			if (look === 'victorian') k.box(0.1, 0.12, D, '#f5f3ec', -hw + 0.05, 2.88, 0);
			piece(k, three, 'bookshelf', -hw + 0.3, -2.6, PI / 2, 0, look === 'centre' ? '#e7e5e4' : '#5b3a22');
			if (look === 'victorian') {
				// the old house's fireplace, kept: a marble surround, the iron grate boarded, a mantel with a clock and the Qur'ans
				k.at(-hw + 0.02, 0.45, PI / 2, (kk) => {
					kk.box(1.2, 1.12, 0.08, '#e7e2d6', 0, 0, 0.04);
					kk.box(0.7, 0.75, 0.04, '#1f1b18', 0, 0.08, 0.09);
					kk.box(0.6, 0.66, 0.02, '#3f2a1c', 0, 0.12, 0.11);
					kk.box(1.36, 0.06, 0.24, '#d6d0c2', 0, 1.12, 0.12);
					kk.box(1.0, 0.08, 0.2, '#efe9dc', 0, 0, 0.17);
					kk.cyl(0.09, 0.09, 0.04, '#b8902f', 0, 1.36, 0.1, { rx: PI / 2, cy: true, seg: 14 });
					kk.cyl(0.075, 0.075, 0.045, '#fef3c7', 0, 1.36, 0.1, { rx: PI / 2, cy: true, seg: 14 });
					kk.row(5, 0.05, 0.2, 0.14, ['#14532d', '#7f1d1d', '#1e3a8a', '#14532d', '#78350f'], -0.55, -0.25, 1.18, 0.12, { vary: true });
					// a framed calligraphy over the mantel, where the mirror was
					kk.box(0.8, 0.6, 0.03, '#b8902f', 0, 1.6, 0.03);
					kk.box(0.7, 0.5, 0.01, '#0f3d2e', 0, 1.65, 0.05);
					khatam(kk, 0.19, '#e3c068', '#0f3d2e', 1.9, 0.055);
				});
				// radiators under the windows
				for (const z of win.west) k.at(-hw + 0.04, z, PI / 2, (kk) => radiator(kk, win.w));
				for (const x of win.north) k.at(x, -hd + 0.04, 0, (kk) => radiator(kk, win.w));
			} else if (look === 'centre') {
				// the announcements screen (weekend school, the food bank, Jumu'ah times) where the notice board was
				k.at(-hw + 0.02, 0.45, PI / 2, (kk) => { kk.box(1.25, 0.75, 0.05, '#111827', 0, 1.15, 0.025); kk.box(1.15, 0.65, 0.01, '#1d4ed8', 0, 1.2, 0.055, { m: 'e' }); kk.row(3, 0.8, 0.06, 0.01, ['#e0f2fe', '#93c5fd', '#e0f2fe'], -0.1, 0.1, 1.6, 0.062, { m: 'e', axis: 'x' }); });
			} else {
				k.at(-hw + 0.02, 0.45, PI / 2, (kk) => { kk.box(1.0, 0.75, 0.03, '#14532d', 0, 1.2, 0.015); kk.row(3, 0.24, 0.3, 0.01, ['#fef3c7', '#ffffff', '#dcfce7'], -0.3, 0.3, 1.4, 0.035); });
			}
			// ---- the light: round 4's brass chandelier; London's pendants; Toronto's three tiers; Houston's lanterns and fans
			if (look === 'victorian') {
				for (const x of [-2.6, 2.6]) for (const z of [-2.2, 0.4]) pendant(k, x, z, 0.32);
			} else if (look === 'courtyard') {
				// (hung high and off the imam's line: nothing between the camera and the mihrab)
				lantern(k, 0, -0.6, 2.3, 1.4);
				for (const [x, z] of [[-3.0, -1.6], [3.0, -1.6], [-3.0, 0.9], [3.0, 0.9]] as const) lantern(k, x, z, 2.45, 0.9);
				fan(k, -1.7, 0.6);
				fan(k, 3.8, -0.4);
			} else {
				const big = look === 'centre';
				k.at(0, -1.0, 0, (kk) => {
					kk.cyl(0.012, 0.012, 0.5, '#78350f', 0, 2.55, 0, { seg: 4 });
					const rings: [number, number, number][] = big ? [[1.1, 2.68, 18], [0.74, 2.78, 12], [0.4, 2.87, 6]] : [[0.72, 2.6, 12], [0.42, 2.72, 6]];
					for (const [r, y, n] of rings) {
						kk.tor(r, 0.03, '#a8822f', 0, y, 0, { rx: PI / 2, seg: 24, m: 'e' });
						kk.many(n, (i) => { const a = (i / n) * PI * 2 + y; kk.sph(0.055, '#fff3c4', Math.cos(a) * r, y, Math.sin(a) * r, { m: 'e', seg: 6 }); });
					}
					kk.sph(0.09, '#a8822f', 0, big ? 2.56 : 2.42, 0, { seg: 8, m: 'e' });
				});
			}
			if (look !== 'victorian') {
				bulbs(k, 3, -5.0, -2.0, 2.9, 3.5);
				bulbs(k, 3, 0.5, 5.0, 2.9, 3.6);
			} else {
				pendant(k, -4.3, 3.4, 0.45);
				pendant(k, 2.0, 3.6, 0.45);
			}
			// London's cast-iron columns, standing in the screen's line where the old building's walls came out
			if (look === 'victorian') for (const x of [0.95, 4.2]) ironColumn(k, x, M.screenZ);
			// ---- the women's section: a low screen (wood; white geometric panels at the centre), its side to the lobby
			lattice(k, M.lobbyX, hw, M.screenZ, 1.15, false, LK.screen);
			lattice(k, M.screenZ, 2.3, M.lobbyX, 1.15, true, LK.screen);
			lattice(k, 3.2, hd, M.lobbyX, 1.15, true, LK.screen);
			// ---- the sisters' wudu (gate): a taller screen round the section's east end, the way in from the women's front
			// aisle; inside, against its west screen and facing the room (the camera sees in from the open corner), a tiled
			// splashback, a trough with two taps, and a stool to sit on for the feet
			{
				const sw = M.sistersWudu, cz = (sw.z0 + hd) / 2 + 0.1;
				lattice(k, sw.z0, hd, sw.x0, 1.6, true, LK.screen);
				lattice(k, sw.x0 + sw.door, hw, sw.z0, 1.6, false, LK.screen);
				const tile = look === 'courtyard' ? '#e8d5b0' : look === 'victorian' ? '#f1f5f9' : '#bfe3dc';
				const stone = look === 'courtyard' ? '#d6c3a0' : '#e5e7eb';
				k.at(sw.x0 + 0.05, cz, PI / 2, (kk) => {
					kk.box(1.5, 1.2, 0.04, tile, 0, 0, 0.02);
					kk.row(7, 0.2, 0.05, 0.05, look === 'courtyard' ? ['#0f766e', '#b45309', '#1e3a8a'] : [TEAL, '#ffffff'], -0.6, 0.6, 1.12, 0.04);
					kk.box(1.4, 0.08, 0.34, stone, 0, 0.68, 0.19);
					kk.box(1.4, 0.16, 0.04, stone, 0, 0.6, 0.35);
					kk.box(1.3, 0.02, 0.26, '#93c5fd', 0, 0.72, 0.17, { m: 'g' });
					kk.many(2, (i) => kk.box(0.05, 0.6, 0.05, look === 'courtyard' ? '#b9a27a' : '#9ca3af', -0.6 + i * 1.2, 0, 0.3));
					kk.cyl(0.018, 0.018, 1.4, '#9ca3af', 0, 1.02, 0.05, { rz: PI / 2, cy: true, seg: 6 });
					kk.many(2, (i) => {
						const x = -0.35 + i * 0.7;
						kk.cyl(0.016, 0.016, 0.16, '#d1d5db', x, 1.0, 0.13, { rx: PI / 2, cy: true, seg: 6 });
						kk.cyl(0.016, 0.014, 0.08, '#d1d5db', x, 0.9, 0.2, { seg: 6 });
						kk.box(0.07, 0.02, 0.02, '#d1d5db', x, 1.07, 0.1);
					});
				});
				k.cyl(0.15, 0.15, 0.32, look === 'courtyard' ? '#c8b48a' : '#a8a29e', sw.x0 + 0.66, 0, cz, { seg: 10 });
			}
			// ---- the lobby: the wudu (a tiled wall, a trough, four taps, a low bench) and the shoe racks by the door
			const wuduTile = look === 'courtyard' ? '#e8d5b0' : look === 'victorian' ? '#f1f5f9' : '#bfe3dc';
			k.at(-hw + 0.02, 3.17, PI / 2, (kk) => {
				kk.box(2.05, 1.35, 0.04, wuduTile, 0, 0, 0.02);
				kk.row(9, 0.2, 0.05, 0.05, look === 'courtyard' ? ['#0f766e', '#b45309', '#1e3a8a'] : [TEAL, '#ffffff'], -0.9, 0.9, 1.25, 0.04);
				// the trough on its legs (Houston: a stone basin)
				const stone = look === 'courtyard' ? '#d6c3a0' : '#e5e7eb';
				kk.box(2.0, 0.08, 0.36, stone, 0, 0.68, 0.2);
				kk.box(2.0, 0.16, 0.04, stone, 0, 0.6, 0.37);
				kk.box(1.9, 0.02, 0.28, '#93c5fd', 0, 0.72, 0.18, { m: 'g' });
				kk.many(3, (i) => kk.box(0.05, 0.6, 0.05, look === 'courtyard' ? '#b9a27a' : '#9ca3af', -0.9 + i * 0.9, 0, 0.3));
				// the taps: a pipe along the wall, four spouts, four handles
				kk.cyl(0.018, 0.018, 2.0, '#9ca3af', 0, 1.02, 0.05, { rz: PI / 2, cy: true, seg: 6 });
				kk.many(4, (i) => {
					const x = -0.72 + i * 0.48;
					kk.cyl(0.016, 0.016, 0.16, '#d1d5db', x, 1.0, 0.13, { rx: PI / 2, cy: true, seg: 6 });
					kk.cyl(0.016, 0.014, 0.08, '#d1d5db', x, 0.9, 0.2, { seg: 6 });
					kk.box(0.07, 0.02, 0.02, '#d1d5db', x, 1.07, 0.1);
				});
				// the low bench to sit on while washing the feet
				kk.box(1.9, 0.06, 0.32, look === 'courtyard' ? '#c8b48a' : '#a8a29e', 0, 0.3, 1.0);
				kk.many(3, (i) => kk.box(0.08, 0.3, 0.28, look === 'courtyard' ? '#a8916a' : '#78716c', -0.85 + i * 0.85, 0, 1.0));
				if (look === 'courtyard') {
					// the court's fountain: a tiled half-basin set in the wall above the taps, water falling from a spout
					kk.cyl(0.38, 0.38, 0.05, '#0f766e', 0, 1.35, 0.02, { rx: PI / 2, cy: true, seg: 14, arc: PI });
					kk.cyl(0.3, 0.3, 0.06, '#93c5fd', 0, 1.36, 0.03, { rx: PI / 2, cy: true, seg: 12, arc: PI, m: 'g' });
				}
			});
			const rack = (x: number, z: number, ry: number, n: number, each = 0.55) =>
				k.at(x, z, ry, (kk) => {
					const w = each * n;
					kk.box(w, 0.04, 0.32, WOOD, 0, 0, 0);
					for (let r = 0; r < 3; r++) {
						kk.box(w, 0.025, 0.32, WOOD, 0, 0.32 * (r + 1), 0);
						// the shoes and sandals left in the racks (boots in Toronto)
						kk.row(n * 2, 0.11, look === 'centre' ? 0.12 : 0.08, 0.24, ['#1f2937', '#7c2d12', '#e5e7eb', '#111827', '#a16207', '#1e3a8a'], -w / 2 + 0.14, w / 2 - 0.14, 0.04 + 0.32 * r + 0.025, 0.01, { vary: true });
					}
					kk.many(n + 1, (i) => kk.box(0.03, 1.0, 0.32, WOOD2, -w / 2 + (w * i) / n, 0, 0));
				});
			rack(M.lobbyX - 0.45, 4.1, -PI / 2, 2);
			if (look === 'courtyard') {
				// the courtyard: a palm in the corner, the rack moved beside the gate, an arcade onto the hall
				palm(k, -5.45, 4.55);
				rack(-3.2, hd - 0.2, 0, 1, 0.6);
				const PIER = '#e9d8b4';
				for (const x of [-hw + 0.12, -4.8, -2.75]) {
					k.box(0.2, 2.25, 0.2, PIER, x, 0, M.screenZ + 0.02);
					k.box(0.28, 0.1, 0.28, '#c8b48a', x, 2.25, M.screenZ + 0.02);
				}
				for (const [x0, x1] of [[-hw + 0.12, -4.8], [-4.8, -2.75]] as const) {
					const w = x1 - x0;
					k.box(w, 0.42, 0.18, PIER, (x0 + x1) / 2, 2.35, M.screenZ + 0.02);
					k.at((x0 + x1) / 2, M.screenZ + 0.12, 0, (kk) => kk.tor(w / 2 - 0.1, 0.05, '#9a3412', 0, 2.25, 0, { arc: PI, seg: 14, s: [1, 0.55, 1] }));
				}
			} else if (look === 'centre') {
				rack(-hw + 0.5, hd - 0.22, 0, 2, 0.48);
				// the donation kiosk (tap to give) at the women's way in
				k.at(-3.25, 4.62, 0, (kk) => { kk.box(0.3, 1.05, 0.25, '#334155', 0, 0, 0); kk.box(0.24, 0.3, 0.02, '#38bdf8', 0, 0.82, 0.13, { m: 'e' }); });
			} else rack(-hw + 0.5, hd - 0.22, 0, 2, 0.48);
			// a mat at the door for the feet (the carpet starts at the marble step, not here)
			k.box(0.9, 0.012, 0.6, look === 'centre' ? '#334155' : '#57534e', M.doorX, 0.003, hd - 0.45);
		}
	};
}

// ---------------------------------------------------------------- churches (round 4): a parish and a Pentecostal hall
//
// 12 × 10, the altar end north. Pews in two blocks either side of a centre aisle, facing the altar; the way in at the
// back, on the aisle. A parish (Catholic in style): an altar with its cloth and candles, a wooden cross on the wall,
// the tabernacle and its red lamp, an ambo, choir stalls with an organ, coloured glass, a stand of votive candles.
// A Pentecostal or Redemption-style hall: a wide stage, a clear pulpit, choir risers, a keyboard and a drum kit,
// speakers, two screens, a lit cross on the wall.

/** the church's rows (z of the standing place; the pew seat is behind it), places along each pew (x) */
export const CHURCH = {
	rows: { parish: [-2.25, -1.25, -0.25, 0.75, 1.75, 2.75], pentecostal: [-1.75, -0.75, 0.25, 1.25, 2.25, 3.25] },
	/** places from the aisle outward (left block negative x) */
	placeX: (j: number) => 1.15 + 0.65 * j,
	cols: 7,
	/** the player's pews: [row, col] (col < 7 the left block, ≥ 7 the right) */
	mine: [[2, 0], [1, 7], [3, 7]] as [number, number][]
};

function churchLayout(W: number, D: number, style: 'parish' | 'pentecostal'): Layout {
	const hw = W / 2, hd = D / 2;
	const pent = style === 'pentecostal';
	const rows = CHURCH.rows[style];
	const stageH = pent ? 0.6 : 0.45;
	const stageZ = pent ? -2.9 : -3.3;
	const places: HallPlace[] = [];
	rows.forEach((z, row) => {
		for (let col = 0; col < CHURCH.cols * 2; col++) {
			const left = col < CHURCH.cols;
			const x = (left ? -1 : 1) * CHURCH.placeX(col % CHURCH.cols);
			places.push({ x, z, yaw: N, section: 'all', row, col });
		}
	});
	// the choir: Pentecostal risers at the back of the stage facing the people; parish stalls on the west of the sanctuary
	if (pent) for (let r = 0; r < 2; r++) for (let j = 0; j < 4; j++) places.push({ x: -4.6 + 0.62 * j, z: -3.95 - 0.6 * r, yaw: SO, y: stageH + 0.2 * (r + 1), section: 'choir', row: r, col: j });
	// (a seated chorister's feet are 0.28 ahead of the stall: the stalls stand at z -4.25 and -3.65)
	else for (let r = 0; r < 2; r++) for (let j = 0; j < 3; j++) places.push({ x: -4.1 + 0.62 * j, z: -3.97 + 0.6 * r, yaw: SO, y: stageH, section: 'choir', row: r, col: j });
	// the band: the keyboard (standing) and the drums (on a stool)
	if (pent) places.push({ x: 2.0, z: -4.25, yaw: SO, y: stageH, section: 'band', row: 0, col: 0 }, { x: 4.05, z: -4.02, yaw: -0.5, y: stageH, section: 'band', row: 0, col: 1 });
	const at = (row: number, col: number) => places.findIndex((p) => p.section === 'all' && p.row === row && p.col === col);
	const pew = ([row, col]: [number, number]): SlotDef => { const i = at(row, col); return { ...S('pew', places[i].x, places[i].z, N), section: 'all', place: i }; };
	const pulpit = pent ? { x: 0, z: -3.75, yaw: SO, y: stageH } : { x: 2.65, z: -4.2, yaw: SO, y: stageH };
	const hall: HallInfo = {
		kind: style,
		facing: N,
		wallZ: -hd,
		places,
		front: pent ? { ...pulpit } : { x: 0, z: -4.75, yaw: SO, y: stageH },
		pulpit,
		rest: { x: pent ? -1.4 : -2.4, z: pent ? -3.4 : -3.6, yaw: SO, y: stageH },
		features: pent ? ['pews', 'cross', 'stage', 'pulpit', 'choir', 'keyboard', 'drums', 'speakers', 'screens'] : ['pews', 'cross', 'altar', 'ambo', 'choir', 'organ', 'tabernacle', 'stainedGlass', 'candles']
	};
	const pewBlocks: [number, number, number, number][] = rows.flatMap((z) => [[-hw + 0.7, z + 0.15, -0.8, z + 0.6], [0.8, z + 0.15, hw - 0.7, z + 0.6]] as [number, number, number, number][]);
	return {
		doorX: 0,
		hall,
		// the name beside the cross, not across it
		signAt: pent ? { side: 3, x: -hw + 0.012, y: 2.4, z: 3.4, ry: PI / 2 } : { side: 0, x: -3.2, y: 2.45, z: -hd + 0.012, ry: 0 },
		windows: pent ? { north: [], west: [-1.8, 1.2], w: 1.0, h: 1.4, y: 1.0 } : { north: [], west: [-2.75, -0.75, 1.25, 3.25], w: 0.75, h: 2.0, y: 0.8 },
		blocked: [[-hw, -hd, hw, stageZ + (pent ? 0.4 : 0.3)], ...pewBlocks, [hw - 0.9, 3.85, hw, 4.85]],
		slots: [
			...CHURCH.mine.map(pew),
			S('stage', pulpit.x, pulpit.z, SO, { floor: stageH }),
			S('table', hw - 1.15, 4.35, E, { ax: hw - 1.75, az: 4.35, seat: 0.45 }),
			S('board', -hw + 0.6, 4.2, Wd),
			S('corner', -hw + 0.6, hd - 0.6, PI * 0.75),
			S('center', 0, 4.2, N),
			S('door', 0, hd - 0.6, N),
			...npcs([[-5.65, -1.0, E], [5.65, -0.4, Wd], [-2.6, 4.3, N], [2.6, 4.3, N], [5.65, 2.3, Wd]])
		],
		props: (k, three, pal) => {
			const WOOD = '#6b4423', WOOD2 = '#8a5a33', GOLD = '#c9a227';
			// pews with backs (and a kneeler on the back of each for the row behind), the aisle runner
			for (const z of rows) for (const [x0, x1] of [[-hw + 0.7, -0.8], [0.8, hw - 0.7]] as const) {
				const x = (x0 + x1) / 2, w = x1 - x0;
				k.at(x, z + 0.4, PI, (kk) => {
					kk.box(w, 0.06, 0.38, WOOD2, 0, 0.4, 0);
					kk.box(w, 0.5, 0.05, WOOD, 0, 0.45, -0.19, { rx: -0.08, pb: true });
					kk.many(2, (i) => kk.box(0.06, 0.95, 0.42, WOOD, (i ? 1 : -1) * (w / 2 - 0.03), 0, -0.02));
					kk.box(w - 0.1, 0.06, 0.12, '#7f1d1d', 0, 0.12, -0.42);
				});
			}
			k.box(1.5, 0.008, hd - stageZ - 0.2, '#991b1b', 0, 0.002, (hd + stageZ + 0.2) / 2 + 0.1);
			if (!pent) {
				// the sanctuary: a raised floor with a step, the altar, the cross, the tabernacle and its lamp, the ambo
				k.box(9.2, stageH, hd + stageZ, '#e7e0d0', 0, 0, (-hd + stageZ) / 2);
				k.box(9.2, 0.22, 0.32, '#d6cfbf', 0, 0, stageZ + 0.16);
				k.at(0, -4.3, 0, (kk) => {
					kk.box(2.0, 0.95, 0.85, '#f5f0e6', 0, stageH, 0);
					kk.box(2.1, 0.05, 0.95, '#ffffff', 0, stageH + 0.95, 0);
					kk.box(0.5, 0.75, 0.02, '#7f1d1d', 0, stageH + 0.15, 0.44);
					kk.box(0.36, 0.08, 0.025, GOLD, 0, stageH + 0.62, 0.45);
					kk.box(0.08, 0.36, 0.025, GOLD, 0, stageH + 0.46, 0.45);
					kk.many(2, (i) => { kk.cyl(0.03, 0.035, 0.32, '#f8fafc', (i ? 1 : -1) * 0.75, stageH + 1.0, 0, { seg: 6 }); kk.sph(0.028, '#fde68a', (i ? 1 : -1) * 0.75, stageH + 1.32, 0, { m: 'e', seg: 6 }); });
					kk.box(0.28, 0.03, 0.2, '#7f1d1d', 0.3, stageH + 1.0, 0.05);
				});
				k.at(0, -hd + 0.05, 0, (kk) => {
					kk.box(0.16, 1.4, 0.08, '#5b3a22', 0, 1.55, 0);
					kk.box(0.8, 0.16, 0.08, '#5b3a22', 0, 2.42, 0);
					// the tabernacle on its pillar and the sanctuary lamp
					kk.box(0.4, 0.95, 0.4, '#e7e0d0', 0, stageH, 0.2);
					kk.box(0.42, 0.4, 0.34, GOLD, 0, stageH + 0.95, 0.2);
					kk.box(0.12, 0.12, 0.01, '#fde68a', 0, stageH + 1.08, 0.375, { m: 'e' });
				});
				k.cyl(0.004, 0.004, 0.9, '#78350f', 1.0, 1.9, -4.7, { seg: 4 });
				k.cyl(0.06, 0.05, 0.12, '#dc2626', 1.0, 1.78, -4.7, { m: 'e', seg: 8 });
				k.at(pulpit.x, pulpit.z + 0.42, 0, (kk) => {
					kk.box(0.55, 1.05, 0.4, WOOD, 0, stageH, 0);
					kk.box(0.65, 0.05, 0.5, WOOD2, 0, stageH + 1.05, 0.02, { rx: 0.3 });
					kk.box(0.3, 0.3, 0.02, GOLD, 0, stageH + 0.45, 0.21);
				});
				// choir stalls and the organ on the west of the sanctuary
				for (const z of [-4.25, -3.65]) k.box(2.0, 0.06, 0.36, WOOD2, -3.5, stageH + 0.4, z, {});
				for (const z of [-4.25, -3.65]) k.box(2.0, 0.4, 0.3, WOOD, -3.5, stageH, z);
				k.at(-4.4, -3.15, 0, (kk) => { kk.box(0.9, 0.85, 0.5, WOOD, 0, stageH, 0); kk.box(0.8, 0.04, 0.22, '#f8fafc', 0, stageH + 0.85, 0.1); kk.row(10, 0.03, 0.02, 0.1, ['#111827'], -0.35, 0.35, stageH + 0.89, 0.06, { fine: true }); kk.box(0.9, 0.7, 0.06, WOOD2, 0, stageH + 0.85, -0.2); });
				// coloured glass in the west windows
				for (const z of [-2.75, -0.75, 1.25, 3.25]) k.at(-hw + 0.012, z, PI / 2, (kk) => {
					kk.many(8, (i) => kk.box(0.37, 0.49, 0.01, ['#1d4ed8', '#dc2626', '#facc15', '#16a34a', '#7c3aed', '#0ea5e9', '#f97316', '#be185d'][i], (i % 2 ? 1 : -1) * 0.19, 0.8 + Math.floor(i / 2) * 0.5, 0.01, { m: 'e' }));
					archFrame(kk, 0.75, 2.0, 0.8, '#57534e', 0.06, 0.05);
					kk.box(0.03, 2.0, 0.03, '#57534e', 0, 0.8, 0.02);
				});
				// votive candles by the east wall
				k.at(hw - 0.55, -2.4, -PI / 2, (kk) => { kk.box(1.0, 0.75, 0.35, '#3f2a1d', 0, 0, 0); kk.box(1.0, 0.25, 0.25, '#3f2a1d', 0, 0.75, -0.06); kk.row(8, 0.04, 0.06, 0.04, ['#fde68a', '#fef3c7'], -0.42, 0.42, 0.76, 0.12, { m: 'e' }); kk.row(7, 0.04, 0.06, 0.04, ['#fde68a', '#fef3c7'], -0.38, 0.38, 1.01, -0.02, { m: 'e' }); });
			} else {
				// the stage: wide, with steps at the centre, a coloured skirt
				k.box(10.8, stageH, hd + stageZ, '#3b3150', 0, 0, (-hd + stageZ) / 2);
				k.box(10.8, 0.12, 0.04, pal.accent, 0, stageH - 0.14, stageZ + 0.01);
				k.box(3.0, 0.4, 0.2, '#4c4266', 0, 0, stageZ + 0.1);
				k.box(3.0, 0.2, 0.2, '#4c4266', 0, 0, stageZ + 0.3);
				// the lit cross between two screens
				k.at(0, -hd + 0.04, 0, (kk) => {
					kk.box(0.2, 1.5, 0.06, '#fff7d6', 0, 1.35, 0, { m: 'e' });
					kk.box(0.85, 0.2, 0.06, '#fff7d6', 0, 2.3, 0, { m: 'e' });
					kk.box(0.36, 1.7, 0.03, '#2a2340', 0, 1.25, -0.02);
				});
				for (const x of [-3.3, 3.3]) k.at(x, -hd + 0.03, 0, (kk) => { kk.box(2.1, 1.25, 0.05, '#111827', 0, 1.35, 0); kk.box(1.95, 1.1, 0.01, '#1e3a8a', 0, 1.42, 0.03, { m: 'e' }); kk.box(1.2, 0.12, 0.01, '#f8fafc', 0, 2.05, 0.04, { m: 'e' }); kk.box(1.5, 0.07, 0.01, '#bfdbfe', 0, 1.8, 0.04, { m: 'e' }); kk.box(1.0, 0.07, 0.01, '#bfdbfe', 0, 1.65, 0.04, { m: 'e' }); });
				// the pulpit: clear, with a wooden top
				k.at(pulpit.x, pulpit.z + 0.45, 0, (kk) => { kk.box(0.7, 1.1, 0.45, '#dbeafe', 0, stageH, 0, { m: 'g' }); kk.box(0.76, 0.05, 0.5, WOOD2, 0, stageH + 1.1, 0, { rx: 0.22 }); kk.box(0.3, 0.3, 0.02, GOLD, 0, stageH + 0.6, 0.235); });
				// the choir risers
				for (let r = 0; r < 2; r++) k.box(2.8, 0.2 * (r + 1), 0.6, '#4c4266', -3.67, stageH, -3.95 - 0.6 * r);
				// the keyboard on its stand
				k.at(2.0, -3.9, 0, (kk) => {
					kk.many(2, (i) => kk.box(0.05, 0.85, 0.05, '#374151', 0, stageH, 0, { rz: (i ? 1 : -1) * 0.5 }));
					kk.box(1.2, 0.1, 0.36, '#111827', 0, stageH + 0.78, 0);
					kk.box(1.1, 0.02, 0.15, '#f8fafc', 0, stageH + 0.88, 0.08);
					kk.row(14, 0.025, 0.02, 0.08, ['#111827'], -0.5, 0.5, stageH + 0.9, 0.05, { fine: true });
				});
				// the drum kit: bass drum, snare, toms, floor tom, hi-hat and cymbals, the stool
				k.at(3.95, -3.85, -0.5, (kk) => {
					kk.cyl(0.28, 0.28, 0.4, '#b91c1c', 0, stageH + 0.28, 0.1, { rx: PI / 2, cy: true, seg: 14 });
					kk.cyl(0.27, 0.27, 0.41, '#f8fafc', 0, stageH + 0.28, 0.1, { rx: PI / 2, cy: true, seg: 14 });
					kk.cyl(0.17, 0.17, 0.14, '#e5e7eb', -0.35, stageH + 0.55, -0.15, { seg: 12 });
					kk.many(2, (i) => kk.cyl(0.13, 0.13, 0.16, '#b91c1c', (i ? 1 : -1) * 0.16, stageH + 0.62, 0.0, { rx: 0.3, seg: 10 }));
					kk.cyl(0.18, 0.18, 0.4, '#b91c1c', 0.42, stageH, -0.2, { seg: 12 });
					kk.many(3, (i) => { const x = [-0.5, -0.3, 0.45][i], y = [0.85, 1.15, 1.1][i]; kk.cyl(0.008, 0.008, y, '#9ca3af', x, stageH, 0.2, { seg: 4 }); kk.cyl(0.2, 0.2, 0.01, '#d4a72c', x, stageH + y, 0.2, { seg: 14 }); });
					kk.cyl(0.16, 0.14, 0.5, '#111827', 0, stageH, -0.48, { seg: 10 });
				});
				// speakers on the stage's front corners
				for (const x of [-5.0, 5.0]) k.at(x, stageZ - 0.35, 0, (kk) => { kk.box(0.5, 0.9, 0.4, '#111827', 0, stageH, 0); kk.cyl(0.14, 0.14, 0.02, '#374151', 0, stageH + 0.35, 0.2, { rx: PI / 2, cy: true, seg: 12 }); kk.cyl(0.07, 0.07, 0.02, '#374151', 0, stageH + 0.72, 0.2, { rx: PI / 2, cy: true, seg: 10 }); });
				for (const z of [-1.8, 1.2]) k.at(-hw + 0.03, z, PI / 2, (kk) => archFrame(kk, 1.0, 1.4, 1.0, '#57534e', 0.06, 0.05));
			}
			// the usher's table at the back (the offering), the notice board, lamps
			table(k, hw - 0.55, 4.35, 0.6, 0.9, 0.74, '#e5e7eb', '#374151');
			chair(k, hw - 1.15, 4.35, E, '#7f1d1d');
			k.at(-hw + 0.02, 4.2, PI / 2, (kk) => { kk.box(1.0, 0.75, 0.03, '#a16207', 0, 1.2, 0.015); kk.row(3, 0.24, 0.3, 0.01, ['#fef3c7', '#dbeafe', '#ffffff'], -0.3, 0.3, 1.4, 0.035); });
			bulbs(k, 3, -3.6, 3.6, 2.95, 0.0);
			bulbs(k, 3, -3.6, 3.6, 2.95, 2.6);
		}
	};
}

function layoutOf(t: VenueTemplate, v: VenueVariant, W: number, D: number, flavour?: InteriorDef['flavour'], style?: InteriorDef['style'], hallStyle?: MosqueHall, trade?: Trade): Layout {
	const hw = W / 2, hd = D / 2;
	switch (t) {
		// ------------------------------------------------------------ office 10 × 7
		case 'office': {
			const desks: [number, number][] = [[-2.8, -1.6], [-0.8, -1.6], [-2.8, 0.5], [-0.8, 0.5]];
			return {
				doorX: hw - 1.4,
				windows: v === 'studio' ? { north: [], west: [-1.5], h: 1.0 } : { north: [-3.4, -1.7, 0, 1.7, 3.4], west: [-1.5, 0.8], w: 1.5, h: 1.7, y: 0.6 },
				blocked: [[1.8, -2.4, 3.8, -1.4]],
				slots: [
					...desks.map(([x, z]) => seatAt('desk', x - 0.1, z + 0.2, N, 0.48, 0.65)),
					S('counter', 2.8, -0.9, N),
					S('screen', 2.9, -2.6, N),
					seatAt('table', 3.4, 1.9, Wd, 0.42),
					S('board', -hw + 0.6, 2.2, Wd),
					S('corner', -hw + 0.7, hd - 0.7, PI * 0.75),
					S('center', 1.2, 1.0, SO),
					S('door', hw - 1.4, hd - 0.6, N),
					...npcs([[4.2, -0.2, Wd], [1.0, -2.6, SO], [-4.2, -2.6, E], [0.6, 2.6, N], [-2.0, 2.6, N]])
				],
				props: (k, three, pal) => {
					for (const [x, z] of desks) {
						piece(k, three, 'desk', x, z, 0);
						if (v === 'studio') { k.cyl(0.012, 0.012, 0.5, '#111827', x + 0.3, 0.75, z - 0.2, { seg: 5 }); k.sph(0.05, '#111827', x + 0.3, 1.25, z - 0.2, { seg: 8 }); }
					}
					counter(k, 2.8, -1.9, 2.0, 0.6, 1.05, pal.trim, pal.accent);
					k.box(1.4, 0.3, 0.02, pal.accent, 2.8, 0.55, -1.59, { m: 'o' });
					screen(k, 2.9, -hd + 0.02, 0, 1.6, 0.9, 1.3);
					table(k, 3.4, 2.5, 0.8, 0.8, 0.42, '#d6d3d1', '#374151');
					piece(k, three, 'armchair', 3.4, 1.85, PI, 0, v === 'hub' ? '#f59e0b' : '#1d2433');
					piece(k, three, 'plant', -hw + 0.4, -hd + 0.4);
					piece(k, three, 'plant', hw - 0.4, -hd + 0.4);
					piece(k, three, 'plant', -hw + 0.4, hd - 1.4);
					// the notice board on the west wall
					k.at(-hw + 0.02, 2.2, PI / 2, (kk) => { kk.box(1.2, 0.8, 0.03, '#a16207', 0, 1.2, 0.015); kk.row(4, 0.22, 0.28, 0.01, ['#fef3c7', '#dbeafe', '#fce7f3', '#dcfce7'], -0.4, 0.4, 1.4, 0.035); });
					if (v === 'hub') { piece(k, three, 'beanBag', 1.0, 2.2, 0.4, 0, '#f59e0b'); piece(k, three, 'beanBag', -0.2, 2.6, -0.3, 0, '#0f766e'); }
					if (v === 'studio') {
						// the ON AIR sign's backing; its light is a mover ('mover:onair', MOVERS) the routine switches off in music breaks
						k.box(0.5, 0.18, 0.06, '#7f1d1d', 0, 2.4, -hd + 0.04);
						k.row(6, 0.5, 0.5, 0.06, ['#4b5563', '#374151'], -4.2, 1.6, 1.4, -hd + 0.04);
					}
					bulbs(k, 3, -2.5, 1.5, 2.9, -0.5);
				}
			};
		}
		// ------------------------------------------------------------ classroom 10 × 8
		case 'classroom': {
			const xs = [-2.6, 0, 2.6], zs = [-1.0, 0.6, 2.2];
			const court = v === 'court';
			return {
				doorX: hw - 1.2,
				windows: { north: court ? [-3.6, 3.6] : [3.2], west: [-1.8, 0.4, 2.4], w: 1.3, h: 1.4, y: 0.9 },
				blocked: [[-1.4, -hd, 1.4, -2.3]],
				slots: [
					...zs.slice(0, 2).flatMap((z) => xs.map((x) => seatAt('desk', x, z + 0.45, N, 0.45, 0.6))),
					S('stage', 0, -2.0, SO),
					S('counter', 3.7, -1.9, N),
					seatAt('table', -3.55, 2.6, Wd, 0.45),
					S('board', -hw + 0.6, -0.6, Wd),
					S('corner', hw - 0.7, 1.0, Wd),
					S('center', 1.3, 3.0, N),
					S('door', hw - 1.2, hd - 0.6, N),
					...npcs([[4.3, -0.4, Wd], [-4.3, 1.8, E], [1.6, -3.0, SO], [-1.8, -3.0, SO], [4.3, 2.4, Wd]])
				],
				props: (k, three, pal) => {
					if (court) {
						// the bench: a raised desk for the judge, the coat of arms on the wall
						k.box(3.2, 0.3, 1.2, pal.trim, 0, 0, -hd + 0.8);
						counter(k, 0, -hd + 1.3, 3.0, 0.5, 1.25, pal.trim, '#5b3a22');
						k.box(0.7, 1.1, 0.6, '#7f1d1d', 0, 0.3, -hd + 0.55);
						k.cyl(0.35, 0.35, 0.04, '#c9a227', 0, 2.2, -hd + 0.03, { rx: PI / 2, cy: true, seg: 16 });
						// the dock
						k.box(1.2, 1.0, 0.06, pal.trim, -3.8, 0, -1.2); k.box(0.06, 1.0, 1.2, pal.trim, -4.4, 0, -1.8);
						for (const z of zs) for (const x of xs) bench(k, x, z + 0.45, PI, 1.6, '#7a4e2d', true);
						for (const x of xs) table(k, x, zs[0], 1.6, 0.5, 0.74, '#5b3a22', '#3b2a20');
					} else {
						// the board, the lectern
						k.box(4.4, 1.3, 0.05, v === 'prep' ? '#f8fafc' : '#14532d', 0, 0.95, -hd + 0.03);
						k.box(4.6, 0.06, 0.12, pal.trim, 0, 0.9, -hd + 0.07);
						k.box(0.6, 1.1, 0.45, pal.trim, 0.6, 0, -2.5);
						k.box(0.66, 0.05, 0.5, shade(pal.trim, 1.2), 0.6, 1.1, -2.5, { rx: -0.2 });
						for (const z of zs) for (const x of xs) {
							table(k, x, z, 1.1, 0.5, 0.72, v === 'prep' ? '#e5e7eb' : '#c8a27a', '#374151');
							chair(k, x, z + 0.48, PI, v === 'prep' ? '#1d4ed8' : '#7a4e2d');
							if (v === 'prep') { k.box(0.34, 0.02, 0.24, '#cbd5e1', x, 0.72, z - 0.05); k.plane(0.3, 0.18, null, x, 0.76, z - 0.14, { rx: -0.3, m: 'e', c: '#93c5fd' }); }
						}
						if (v === 'prep') { piece(k, three, 'bookshelf', -hw + 0.3, -2.4, PI / 2); piece(k, three, 'bookshelf', -hw + 0.3, -1.2, PI / 2); }
					}
					// clerk's desk
					table(k, 3.7, -2.5, 1.2, 0.6, 0.74, '#9a6b43', '#3b2a20');
					chair(k, 3.7, -3.0, 0, '#374151');
					table(k, -4.15, 2.6, 0.6, 0.7, 0.72, '#c8a27a', '#374151');
					chair(k, -3.55, 2.6, Wd, '#7a4e2d');
					k.at(-hw + 0.02, -0.6, PI / 2, (kk) => { kk.box(1.3, 0.9, 0.03, '#a16207', 0, 1.15, 0.015); kk.row(5, 0.2, 0.26, 0.01, ['#fef3c7', '#dbeafe', '#fce7f3', '#dcfce7', '#ffffff'], -0.48, 0.48, 1.4, 0.035); });
					piece(k, three, 'wallClock', 2.6, -hd + 0.02, 0, 2.2);
					piece(k, three, 'fanCeiling', 0, 0.6, 0, 2.55);
				}
			};
		}
		// ------------------------------------------------------------ counter 10 × 7
		case 'counter': {
			const wins = [-2.6, 0, 2.6];
			const med = v === 'hospital' || v === 'care';
			return {
				doorX: hw - 1.2,
				windows: { north: [], west: [0.6, 2.2], w: 1.2, h: 1.3, y: 1.0 },
				// the counter alone: staff walk round its ends to the windows and the desk behind
				blocked: [[-4.05, -1.6, 4.05, -0.8]],
				slots: [
					...wins.map((x) => S('counter', x, -0.45, N)),
					S('serve', 0, -1.9, SO),
					seatAt('bench', -2.6, 1.5, N, 0.45, 0.55),
					seatAt('bench', -2.6, 2.7, N, 0.45, 0.55),
					seatAt('desk', -3.9, -2.4, N, 0.45, 0.6),
					{ ...S('bed', 3.6, 1.7, Wd, { ax: 2.7, az: 1.7, seat: 0.55 }) },
					seatAt('table', 1.0, 2.6, N, 0.44),
					S('board', -hw + 0.6, 0.2, Wd),
					S('corner', -hw + 0.7, hd - 0.6, PI * 0.75),
					S('center', 0.4, 1.2, SO),
					S('door', hw - 1.2, hd - 0.6, N),
					...npcs([[4.3, -0.4, Wd], [-1.3, -0.6, N], [1.4, -0.6, N], [-4.2, 1.0, E], [2.0, 2.9, N]])
				],
				props: (k, three, pal) => {
					counter(k, 0, -1.2, W - 2.0, 0.7, 1.05, pal.trim, '#e5e7eb');
					if (trade === 'laundry') {
						// a laundry (city-alive §6.1): folded piles on the counter, the machines along the back wall, a rail
						// of pressed clothes in their bags behind the counter
						for (const [x, n] of [[-2.8, 4], [-1.9, 3], [1.6, 5], [2.6, 3]] as const) k.many(n, (i) => k.box(0.42, 0.06, 0.32, CLOTHES[(i + n) % CLOTHES.length], x, 1.05 + i * 0.06, -1.2, { ry: i % 2 ? 0.08 : -0.05 }));
						for (let i = 0; i < 6; i++) washer(k, -2.3 + i * 0.7, -hd + 0.4);
						rack(k, 2.9, -2.4, 0, 1.6, ['#e0f2fe', '#f1f5f9', '#dbeafe', '#ede9fe']);
					} else {
						// three windows: glass partitions with a number over each
						for (const x of wins) {
							k.box(1.6, 0.9, 0.03, '#bfdbfe', x, 1.05, -1.2, { m: 'g' });
							k.box(0.36, 0.24, 0.04, pal.accent, x, 2.05, -1.2);
						}
						k.many(4, (i) => k.box(0.05, 2.0, 0.06, pal.trim, -3.9 + i * 2.6, 1.05, -1.2));
					}
					// the staff's way round at the counter's ends: a hinged flap
					k.many(2, (i) => k.box(0.9, 0.04, 0.6, shade(pal.trim, 1.2), (i ? 1 : -1) * 4.5, 1.0, -1.2, { fine: true }));
					if (trade !== 'laundry') {
						// queue rope (a bank's; a clinic lot's waiting room has none: gate)
						if (trade !== 'clinic') {
							k.many(4, (i) => k.cyl(0.03, 0.04, 0.95, '#c9a227', -1.6 + i * 1.1, 0, 0.4, { seg: 6 }));
							k.cyl(0.012, 0.012, 3.3, '#7f1d1d', 0.05, 0.85, 0.4, { rz: PI / 2, cy: true, seg: 5 });
						}
						// ticket screen
						screen(k, -hw + 0.02, -0.9, PI / 2, 1.0, 0.5, 1.9, '#111827', false);
					}
					for (const z of [1.5, 2.7]) bench(k, -2.6, z, PI, 2.2, pal.accent, true);
					// staff desk
					table(k, -3.9, -2.85, 1.2, 0.6, 0.74, '#9a6b43', '#3b2a20');
					chair(k, -3.9, -2.4, PI, '#374151');
					if (med) {
						piece(k, three, 'bed', 3.95, 1.7, PI / 2, 0, '#e2e8f0');
						k.cyl(0.015, 0.015, 2.4, '#9ca3af', 3.0, 2.0, 1.7, { rx: PI / 2, cy: true, seg: 5 });
						k.cloth(2.2, 1.7, '#bae6fd', 3.0, 0.3, 1.7, { ry: PI / 2, folds: 5 });
						k.plane(0.5, 0.5, null, 2.2, 2.2, -1.19, { m: 'e', c: '#ef4444' });
					} else if (trade === 'laundry') {
						// two machines by the door with a folded pile on one, so the first view says laundry (gate)
						for (const z of [1.3, 2.0]) k.at(4.55, z, -PI / 2, (kk) => washer(kk, 0, 0));
						k.many(3, (i) => k.box(0.42, 0.06, 0.32, CLOTHES[(i + 2) % CLOTHES.length], 4.55, 0.86 + i * 0.06, 1.3, { ry: i % 2 ? 0.08 : -0.05 }));
					} else {
						piece(k, three, 'sofa', 3.95, 1.7, -PI / 2, 0, pal.accent);
					}
					table(k, 1.0, 2.15, 0.7, 0.6, 0.72, '#d6d3d1', '#374151');
					chair(k, 1.0, 2.6, PI, pal.trim);
					k.at(-hw + 0.02, 0.2, PI / 2, (kk) => { kk.box(1.0, 0.8, 0.03, '#a16207', 0, 1.15, 0.015); kk.row(3, 0.24, 0.3, 0.01, ['#fef3c7', '#dbeafe', '#ffffff'], -0.3, 0.3, 1.35, 0.035); });
					piece(k, three, 'plant', hw - 0.4, -0.5);
					piece(k, three, 'wallClock', 0, -hd + 0.02, 0, 2.3);
				}
			};
		}
		// ------------------------------------------------------------ shop 10 × 8
		case 'shop': {
			const aisles = [-3.0, -1.2, 0.6];
			return {
				doorX: hw - 1.4,
				windows: v === 'market' ? undefined : { north: v === 'mall' ? [] : [3.2], west: [2.4], w: 1.2, h: 1.3, y: 1.0 },
				blocked: [[2.25, -2.3, 4.35, -1.5]],
				slots: [
					...aisles.map((x) => (v === 'market' ? S('shelf', x, (x === -1.2 ? 0 : -0.6) + 0.85, N) : S('shelf', x + 0.55, -0.6 + (x === -1.2 ? 0.6 : 0), Wd))),
					S('rack', 3.1, 1.2, N),
					S('counter', 3.3, -1.2, N),
					S('serve', 3.3, -2.9, SO),
					seatAt('mirror', -3.8, 2.9, Wd, 0.5),
					S('screen', -0.2, -3.0, N),
					seatAt('table', 1.0, 2.9, N, 0.45),
					S('board', -hw + 0.6, 1.0, Wd),
					S('corner', -hw + 0.6, -hd + 0.6, PI * 0.25),
					S('center', 1.6, 1.5, SO),
					S('door', hw - 1.4, hd - 0.6, N),
					...npcs([[4.3, 0.2, Wd], [-2.1, 1.8, N], [-0.3, 1.9, N], [2.0, -0.4, Wd], [-4.2, -0.6, E]])
				],
				props: (k, three, pal) => {
					const sh = (x: number, z: number, ry: number) => {
						if (v === 'market') stall(k, x, z, ry, 1.4, 0.8, pal.accent, GOODS);
						else if (v === 'electronics' && trade === 'pharmacy') shelf(k, x, z, ry, 1.0, 1.6, '#f8fafc', MEDS, 4);
						else if (v === 'electronics') { k.at(x, z, ry, (kk) => { kk.box(1.2, 0.85, 0.6, '#0f172a', 0, 0, 0); kk.box(1.2, 0.3, 0.6, '#bae6fd', 0, 0.85, 0, { m: 'g' }); kk.row(5, 0.1, 0.16, 0.02, ['#111827', '#e5e7eb', '#1d4ed8'], -0.45, 0.45, 0.88, 0); }); }
						else if (v === 'warehouse') { shelf(k, x, z, ry, 1.0, 3.0, '#1d4ed8', ['#d6a35c', '#c08a45', '#e0b878'], 5, 0.9); }
						else if (v === 'showroom') { k.at(x, z, ry, (kk) => { kk.cyl(0.6, 0.6, 0.12, '#e5e7eb', 0, 0, 0, { seg: 20 }); }); }
						else shelf(k, x, z, ry, 1.0, v === 'supermarket' ? 1.8 : 1.6, v === 'salon' ? '#f9a8d4' : '#e5e7eb', GOODS, v === 'supermarket' ? 5 : 4);
					};
					if (v === 'showroom') {
						// a car on a plinth
						k.cyl(1.7, 1.7, 0.18, '#cbd5e1', -1.0, 0, -1.2, { seg: 28 });
						k.at(-1.0, -1.2, 0.5, (kk) => {
							kk.rbox(1.8, 0.55, 4.2, 0.2, '#1d4ed8', 0, 0.42, 0);
							kk.rbox(1.6, 0.5, 2.1, 0.2, '#1e3a8a', 0, 0.95, -0.2);
							kk.box(1.5, 0.42, 2.0, '#bfdbfe', 0, 0.98, -0.2, { m: 'g' });
							kk.many(4, (i) => kk.cyl(0.33, 0.33, 0.25, '#111827', (i % 2 ? 1 : -1) * 0.85, 0.5, (i < 2 ? -1 : 1) * 1.35, { rz: PI / 2, cy: true, seg: 14 }));
						});
						for (const x of aisles) sh(x, 1.8, 0);
					} else if (v === 'salon' && trade === 'tailor') {
						// a tailor (city-alive §6.1): the sewing machine, a dress form, the cutting table, bolts of cloth on the wall
						sewingTable(k, -3.0, -0.6, 0, '#be185d');
						dressForm(k, -1.2, 0, '#0f766e');
						table(k, 0.6, -0.6, 1.3, 0.8, 0.86, '#d6c4a8', '#3b2a20');
						k.box(1.0, 0.015, 0.6, '#1d4ed8', 0.5, 0.86, -0.6, { ry: 0.12 });
						k.many(3, (i) => k.cyl(0.07, 0.07, 0.7, ['#f59e0b', '#7c2d12', '#15803d'][i], 0.6, 0.94, -0.85 + i * 0.16, { rz: PI / 2, cy: true, seg: 8 }));
						shelf(k, 0, -hd + 0.3, 0, 2.0, 1.5, '#a16207', CLOTHES, 4, 0.35);
					} else if (v === 'salon' && (trade === 'barber' || trade === 'salon')) {
						// a barber's or a hair salon (city-alive §6.1): chairs at mirror stations; the salon's hood dryers
						const seatC = trade === 'barber' ? '#111827' : '#831843';
						for (const x of aisles) {
							barberChair(k, x, -0.6, N, seatC);
							mirrorStation(k, x, -1.35, 0, trade === 'barber' ? '#334155' : '#f9a8d4');
							if (trade === 'salon') hoodDryer(k, x, -0.6, N, '#f5d0e6');
						}
						shelf(k, 0, -hd + 0.3, 0, 2.0, 1.5, trade === 'barber' ? '#d4d4d8' : '#f9a8d4', GOODS, 4, 0.35);
					} else if (v === 'salon') {
						for (const x of aisles) { piece(k, three, 'armchair', x, -0.6, Wd + PI, 0, '#831843'); }
						shelf(k, 0, -hd + 0.3, 0, 2.0, 1.5, '#f9a8d4', GOODS, 4, 0.35);
					} else {
						for (const x of aisles) sh(x, x === -1.2 ? 0 : -0.6, v === 'market' ? 0 : PI / 2);
					}
					// the clothes rail (the rack slot), or what a lot's trade puts there instead
					if (!trade || trade === 'tailor') rack(k, 3.1, 1.9, 0, 1.6, CLOTHES);
					else if (trade === 'kiosk') fridge(k, 3.1, 1.9, 0, 1.3, '#dc2626');
					else if (trade === 'pharmacy') shelf(k, 3.1, 1.9, 0, 1.4, 1.2, '#f8fafc', MEDS, 3);
					else if (trade === 'phone') pegboard(k, 3.1, 1.9, 0, 1.3);
					else if (trade === 'carLot') tyres(k, 3.1, 1.9);
					else if (trade === 'barber') styleChart(k, 3.1, 1.9, 0);
					else if (trade === 'salon') wigStands(k, 3.1, 1.9, 1.4);
					counter(k, 3.3, -1.9, 2.0, 0.7, 1.0, v === 'market' ? '#8b6b4a' : pal.trim, pal.accent);
					k.box(0.4, 0.25, 0.3, '#111827', 3.6, 1.0, -1.9);
					// the mirror and its chair (a barber's or a salon's: its own chair)
					k.at(-hw + 0.02, 2.9, PI / 2, (kk) => { kk.box(1.2, 1.4, 0.03, '#d4d4d8', 0, 0.6, 0.015); kk.plane(1.1, 1.3, null, 0, 0.65, 0.035, { c: '#cfe7f5' }); });
					if (trade === 'barber' || trade === 'salon') barberChair(k, -3.8, 2.9, Wd, trade === 'barber' ? '#111827' : '#831843');
					else piece(k, three, 'armchair', -3.8, 2.9, PI / 2, 0, v === 'salon' ? '#831843' : '#1d2433');
					if (trade === 'pharmacy') greenCross(k, -0.2, -hd + 0.02, 0, 1.95);
					else if (v !== 'market') screen(k, -0.2, -hd + 0.02, 0, 1.8, 0.7, 1.7);
					else { k.many(6, (i) => k.box(0.9, 0.06, 0.06, '#7c2d12', -4.5 + i * 1.8, 2.8, -hd + 0.2)); }
					table(k, 1.0, 2.45, 0.7, 0.6, 0.72, '#d6d3d1', '#374151');
					chair(k, 1.0, 2.9, PI, pal.accent);
					k.at(-hw + 0.02, 1.0, PI / 2, (kk) => { kk.box(1.0, 0.7, 0.03, '#a16207', 0, 1.2, 0.015); kk.row(3, 0.22, 0.28, 0.01, ['#fef3c7', '#dbeafe', '#ffffff'], -0.28, 0.28, 1.4, 0.035); });
					if (v === 'mall') {
						// shopfronts and the cinema door along the north wall
						for (const [x, c] of [[-3.6, '#be185d'], [-1.4, '#0f766e'], [1.4, '#1d4ed8']] as const) { k.box(1.8, 2.4, 0.08, '#bfdbfe', x, 0, -hd + 0.1, { m: 'g' }); k.box(1.9, 0.35, 0.12, c, x, 2.4, -hd + 0.1); }
						k.box(1.2, 2.2, 0.06, '#111827', 3.6, 0, -hd + 0.06); k.box(1.5, 0.4, 0.1, '#facc15', 3.6, 2.3, -hd + 0.08);
					}
					// the conveyor; its boxes are a mover ('mover:belt', MOVERS) that slides along it on shift
					if (v === 'warehouse') k.box(W - 2, 0.7, 0.6, '#374151', 0, 0, 0.9);
					if (v === 'supermarket') bulbs(k, 1, 0, 0, 2.9, 0);
				}
			};
		}
		// ------------------------------------------------------------ restaurant 9 × 7
		case 'restaurant': {
			const tables: [number, number][] = [[-2.6, -0.4], [-0.2, -0.4], [-2.6, 1.8], [-0.2, 1.8]];
			const buka = v === 'buka', cafe = v === 'cafe';
			const chairC = buka ? '#f4f4f0' : cafe ? '#7c2d12' : '#1f2937';
			return {
				doorX: hw - 1.2,
				windows: v === 'grill' ? undefined : { north: [-2.6, 2.6], west: [0.8], w: 1.2, h: 1.2, y: 1.0 },
				// WORK-SPEC §2.5: the serving counter stands 0.25 m off the back wall's walking line, so the cooks behind it
				// have a walkable strip (one 0.5 m cell) from the pots round its west end to the room
				blocked: [[-1.05, -2.7, 2.65, -2.0], [2.2, -1.9, 3.8, -1.3]],
				slots: [
					...tables.map(([x, z]) => seatAt('table', x, z + 0.55, N, 0.44, 0.6)),
					S('serve', 0.8, -3.0, SO),
					S('counter', 3.0, -0.9, N),
					S('board', -hw + 0.6, -1.6, Wd),
					S('corner', hw - 0.6, 0.6, Wd),
					S('center', 1.4, 0.8, SO),
					S('door', hw - 1.2, hd - 0.6, N),
					...npcs([[3.6, 1.6, Wd], [1.6, -1.6, N], [-4.0, 0.6, E], [-1.4, 3.0, N], [2.6, 2.8, N]])
				],
				props: (k, three, pal) => {
					for (const [x, z] of tables) {
						table(k, x, z, 1.1, 0.75, 0.74, buka ? '#e5e7eb' : cafe ? '#a16207' : '#57534e', '#374151', cafe);
						if (buka) { piece(k, three, 'plasticChair', x, z + 0.58, PI); piece(k, three, 'plasticChair', x, z - 0.58, 0, 0, '#dc2626'); }
						else { chair(k, x, z + 0.55, PI, chairC); chair(k, x, z - 0.55, 0, chairC); }
						k.cyl(0.11, 0.09, 0.05, '#f8fafc', x - 0.15, 0.74, z + 0.15, { seg: 10 });
					}
					// serving counter with pots
					counter(k, 0.8, -2.35, 3.6, 0.7, 0.95, buka ? '#9a6b43' : pal.trim, cafe ? '#f5f5f4' : '#d6d3d1');
					k.many(3, (i) => k.cyl(0.2, 0.18, 0.3, i === 1 ? '#78350f' : '#9ca3af', -0.3 + i * 0.8, 0.95, -2.35, { seg: 12 }));
					if (cafe) { k.box(0.5, 0.55, 0.4, '#111827', 2.2, 0.95, -2.45); k.box(1.6, 0.45, 0.04, '#111827', 0.8, 2.3, -hd + 0.03); k.plane(1.5, 0.38, null, 0.8, 2.33, -hd + 0.055, { c: '#fef3c7' }); }
					// pay counter
					counter(k, 3.0, -1.6, 1.6, 0.6, 1.0, pal.trim, pal.accent);
					if (buka) { k.box(0.6, 0.8, 0.5, '#2563eb', 3.6, 0, 0.2); k.box(0.62, 0.06, 0.52, '#f8fafc', 3.6, 0.8, 0.2); }
					if (v === 'grill') {
						// the roadside grill, a smoke puff
						k.box(1.4, 0.75, 0.6, '#292524', 2.4, 0, -2.9);
						k.box(1.3, 0.04, 0.5, '#ef4444', 2.4, 0.76, -2.9, { m: 'e' });
						k.anim('puff', (a) => a.sph(0.18, '#e5e7eb', 0, 0, 0, { seg: 8 }), [2.4, 1.2, -2.9]);
						umbrella(k, -2.6, 0.7, pal.accent);
						umbrella(k, -0.2, 0.7, '#16a34a');
					}
					k.at(-hw + 0.02, -1.6, PI / 2, (kk) => { kk.box(1.0, 0.7, 0.03, buka ? '#1f2937' : '#a16207', 0, 1.2, 0.015); kk.row(4, 0.18, 0.12, 0.01, ['#f8fafc'], -0.3, 0.3, 1.45, 0.035); });
					if (!v.includes('grill')) piece(k, three, 'fanStanding', -hw + 0.5, hd - 0.6, PI * 0.75);
				}
			};
		}
		// ------------------------------------------------------------ club 11 × 9
		case 'club': {
			const hall = v === 'hall', live = v === 'live';
			return {
				doorX: hw - 1.2,
				windows: hall ? { north: [], west: [-1.5, 1.5], w: 1.2, h: 1.6, y: 1.0 } : undefined,
				blocked: [[-1.8, -hd, 1.8, -2.6], [-hw + 0.65, -1.6, -hw + 1.35, 1.6]],
				slots: [
					S('floor', -0.8, -0.6, SO), S('floor', 0.8, -0.2, -0.3), S('floor', 0, 0.9, SO),
					S('stage', 0, -3.0, SO, { floor: 0.45 }),
					S('bar', -hw + 1.7, 0.0, Wd),
					S('serve', -hw + 0.45, -1.0, E),
					// the hall's round table and its chair; the club's sofa (the seat itself, hips on the cushion, not in front of it)
					hall ? seatAt('table', 3.6, 2.4, N, 0.44) : S('table', 3.6, 3.05, N, { ax: 2.95, az: 2.45, seat: 0.48 }),
					S('board', 2.6, -hd + 0.6, N),
					S('corner', hw - 0.6, -hd + 0.6, PI * 1.25),
					S('center', 0.2, 2.2, SO),
					S('door', hw - 1.2, hd - 0.6, N),
					...npcs([[-3.6, 2.6, E], [4.4, -0.8, Wd], [-2.2, -2.2, SO], [2.4, -1.6, Wd], [1.6, 3.2, N]])
				],
				props: (k, three, pal) => {
					// the floor: emissive tiles (club, live) or a tiled dance floor (hall)
					const tiles = hall ? ['#fde68a', '#fef3c7'] : ['#a855f7', '#ec4899', '#22d3ee', '#4f46e5'];
					for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) k.box(0.78, 0.02, 0.78, tiles[(i + j) % tiles.length], -1.2 + i * 0.8, 0, -1.2 + j * 0.8 + 0.4, { m: hall ? 'o' : 'e' });
					// the stage and the booth (or the high table, or the bandstand)
					k.box(3.6, 0.45, 1.8, pal.trim, 0, 0, -hd + 0.9);
					if (hall) {
						counter(k, 0, -hd + 1.2, 3.0, 0.6, 0.76 + 0.45, '#f8fafc', '#c9a227');
						k.many(3, (i) => chair(k, -1 + i, -hd + 0.6, 0, '#c9a227'));
						k.cloth(3.6, 2.4, pal.accent, 0, 0.5, -hd + 0.08, { folds: 8 });
					} else if (live) {
						k.many(3, (i) => k.cyl(0.25, 0.25, 0.5, '#7c2d12', -1.1 + i * 1.1, 0.45, -hd + 0.6, { seg: 12 }));
						k.cyl(0.015, 0.015, 1.4, '#111827', 0.6, 0.45, -hd + 1.2, { seg: 5 });
						piece(k, three, 'speaker', -1.6, -hd + 0.4, 0, 0.45);
						piece(k, three, 'speaker', 1.6, -hd + 0.4, 0, 0.45);
					} else {
						counter(k, 0, -hd + 1.3, 1.8, 0.6, 0.45 + 0.95, '#111827', '#a855f7');
						k.box(1.0, 0.06, 0.4, '#e5e7eb', 0, 1.4, -hd + 1.3);
						piece(k, three, 'speaker', -1.5, -hd + 0.4, 0, 0.45);
						piece(k, three, 'speaker', 1.5, -hd + 0.4, 0, 0.45);
					}
					// the bar along the west wall
					counter(k, -hw + 1.0, 0, 0.7, 3.2, 1.1, hall ? '#7c2d12' : '#111827', pal.accent);
					shelf(k, -hw + 0.25, 0, PI / 2, 2.6, 1.8, '#1f2937', ['#16a34a', '#b91c1c', '#f59e0b', '#e5e7eb'], 4, 0.3);
					k.many(3, (i) => k.cyl(0.18, 0.15, 0.75, '#374151', -hw + 1.6, 0, -1.0 + i, { seg: 10 }));
					// lounge seats / round tables
					if (hall) for (const [x, z] of [[3.0, 0.4], [3.6, 2.4], [1.4, 2.8]] as const) { table(k, x, z - 0.45, 1.0, 1.0, 0.74, '#f8fafc', '#c9a227', true); chair(k, x, z, PI, '#c9a227'); chair(k, x + 0.55, z - 0.9, -PI / 2, '#c9a227'); }
					else { piece(k, three, 'sofa', 3.6, 3.0, PI, 0, '#4c1d95'); table(k, 3.6, 2.0, 1.0, 0.6, 0.42, '#111827', '#374151'); piece(k, three, 'armchair', 4.6, 1.2, -PI / 2, 0, '#4c1d95'); }
					// the gist wall / notice board
					k.at(2.6, -hd + 0.02, 0, (kk) => { kk.box(1.4, 0.9, 0.03, '#1f2937', 0, 1.3, 0.015); kk.row(4, 0.24, 0.3, 0.01, ['#fef3c7', '#fbcfe8', '#a5f3fc', '#ffffff'], -0.45, 0.45, 1.6, 0.035); });
					bulbs(k, 4, -1.5, 1.5, 3.0, -0.4);
					if (!hall) k.many(4, (i) => k.cyl(0.04, 0.12, 0.25, ['#a855f7', '#22d3ee', '#ec4899', '#facc15'][i], -1.5 + i, 2.75, -hd + 0.6, { m: 'e', rx: 0.5, seg: 8 }));
				}
			};
		}
		// ------------------------------------------------------------ worship 12 × 10: a prayer hall or a church (round 4)
		case 'worship':
			return v === 'mosque' ? mosqueLayout(W, D, hallStyle) : churchLayout(W, D, style ?? 'pentecostal');
		// ------------------------------------------------------------ gym 10 × 8
		case 'gym': {
			const stand = v === 'stand';
			if (stand) {
				return {
					doorX: hw - 1.2,
					blocked: [[-hw, -hd, hw, -2.6]],
					slots: [
						seatAt('stand', -2.4, 0.4, N, 0.45, 0.6), seatAt('stand', 0, 1.4, N, 0.9, 0.6), seatAt('stand', 2.4, 0.4, N, 0.45, 0.6),
						S('counter', 3.4, 2.6, Wd),
						seatAt('table', -3.6, 3.0, N, 0.44),
						S('board', -hw + 0.8, -1.8, E),
						S('corner', -hw + 0.6, hd - 0.6, PI * 0.75),
						S('center', 0.8, 2.8, N),
						S('door', hw - 1.2, hd - 0.6, N),
						...npcs([[-1.2, 0.4, N], [1.2, 0.4, N], [-3.4, 1.4, N], [3.6, 1.4, N], [-0.8, 2.6, N]])
					],
					props: (k, three, pal) => {
						// the pitch beyond a rail, then the terrace steps
						k.box(W, 0.02, 2.4, '#16a34a', 0, 0, -hd + 1.2);
						k.many(4, (i) => k.box(W, 0.021, 0.3, '#15803d', 0, 0, -hd + 0.3 + i * 0.6));
						k.box(0.06, 0.02, 2.4, '#f8fafc', 0, 0.022, -hd + 1.2);
						k.box(W, 1.0, 0.05, '#e5e7eb', 0, 0, -1.5);
						k.box(W, 0.06, 0.08, pal.accent, 0, 1.0, -1.5);
						for (let i = 0; i < 3; i++) { k.box(W, 0.45 * (i + 1), 1.0, '#9ca3af', 0, 0, -0.6 + i * 1.0 + 0.5); k.row(10, 0.42, 0.06, 0.38, ['#16a34a', '#facc15', '#f8fafc'], -4.4, 4.4, 0.45 * (i + 1), -0.6 + i * 1.0 + 0.5); }
						// the betting kiosk
						k.at(3.9, 2.6, -PI / 2, (kk) => { kk.box(1.6, 1.1, 0.6, '#1d4ed8', 0, 0, 0); kk.box(1.6, 0.9, 0.6, '#bfdbfe', 0, 1.1, 0, { m: 'g' }); kk.box(1.7, 0.1, 0.7, '#facc15', 0, 2.0, 0); });
						table(k, -3.6, 2.55, 0.7, 0.6, 0.72, '#d6d3d1', '#374151');
						chair(k, -3.6, 3.0, PI, '#16a34a');
						k.at(-hw + 0.3, -1.8, PI / 2, (kk) => { kk.box(1.6, 1.0, 0.06, '#111827', 0, 1.2, 0); kk.plane(1.5, 0.9, null, 0, 1.25, 0.035, { m: 'e', c: '#14532d' }); });
						lamp(k, -hw + 0.4, 1.0); lamp(k, hw - 0.4, 1.0);
					}
				};
			}
			return {
				doorX: hw - 1.2,
				windows: { north: [], west: [0.8, 2.6], w: 1.2, h: 1.2, y: 1.2 },
				blocked: [[2.4, -hd, 4.6, -2.4]],
				slots: [
					seatAt('bench', -3.0, 0.2, SO, 0.45, 0.6), seatAt('bench', -1.0, 0.2, SO, 0.45, 0.6), seatAt('bench', 1.0, 0.2, SO, 0.45, 0.6),
					S('mirror', -1.0, -2.6, N),
					S('counter', 3.4, -1.7, N),
					seatAt('table', 3.6, 2.6, N, 0.44),
					S('board', -hw + 0.6, 2.2, Wd),
					S('corner', -hw + 0.6, hd - 0.6, PI * 0.75),
					S('center', 0.4, 2.0, SO),
					S('door', hw - 1.2, hd - 0.6, N),
					...npcs([[4.2, 0.6, Wd], [-2.0, 2.4, N], [2.2, -1.0, Wd], [-4.2, -1.2, E], [1.4, 3.0, N]])
				],
				props: (k, three, pal) => {
					// the mirror wall
					k.box(6.0, 2.0, 0.04, '#d4d4d8', -1.0, 0.4, -hd + 0.03);
					k.plane(5.9, 1.9, null, -1.0, 0.45, -hd + 0.055, { c: '#cfe7f5' });
					for (const x of [-3.0, -1.0, 1.0]) {
						k.at(x, 0.2, 0, (kk) => {
							kk.box(0.35, 0.42, 1.3, '#111827', 0, 0, 0);
							kk.box(0.4, 0.06, 1.3, '#ef4444', 0, 0.42, 0);
							kk.many(2, (i) => kk.cyl(0.03, 0.03, 1.5, '#9ca3af', (i ? 1 : -1) * 0.55, 0, -0.55, { seg: 6 }));
							kk.cyl(0.018, 0.018, 1.6, '#d1d5db', 0, 1.2, -0.55, { rz: PI / 2, cy: true, seg: 6 });
							kk.many(2, (i) => kk.cyl(0.2, 0.2, 0.06, '#111827', (i ? 1 : -1) * 0.65, 1.2, -0.55, { rz: PI / 2, cy: true, seg: 12 }));
						});
					}
					// treadmills, dumbbell rack
					for (const z of [0.6, 2.0]) k.at(-4.0, z, PI / 2, (kk) => { kk.box(0.7, 0.2, 1.6, '#1f2937', 0, 0, 0); kk.many(2, (i) => kk.box(0.06, 1.2, 0.06, '#374151', (i ? 1 : -1) * 0.32, 0.2, -0.7)); kk.box(0.7, 0.3, 0.1, '#374151', 0, 1.3, -0.7, { rx: 0.4 }); kk.plane(0.3, 0.14, null, 0, 1.38, -0.64, { rx: 0.4, m: 'e', c: '#22c55e' }); });
					k.box(2.0, 0.6, 0.5, '#374151', 1.8, 0, -hd + 0.35);
					k.row(8, 0.18, 0.12, 0.3, ['#111827'], 0.95, 2.65, 0.6, -hd + 0.35);
					counter(k, 3.4, -2.4, 1.8, 0.6, 1.05, pal.trim, pal.accent);
					piece(k, three, 'fridge', 4.5, -2.5, 0);
					table(k, 3.6, 2.15, 0.7, 0.6, 0.72, '#d6d3d1', '#374151');
					chair(k, 3.6, 2.6, PI, pal.accent);
					k.at(-hw + 0.02, 2.2, PI / 2, (kk) => { kk.box(1.0, 0.7, 0.03, '#a16207', 0, 1.2, 0.015); kk.row(3, 0.24, 0.3, 0.01, ['#fef3c7', '#dbeafe', '#ffffff'], -0.3, 0.3, 1.4, 0.035); });
					bulbs(k, 3, -2.5, 1.5, 3.0, 0.2);
				}
			};
		}
		// ------------------------------------------------------------ terminal 12 × 9
		case 'terminal': {
			const platform = v === 'platform';
			return {
				doorX: hw - 1.2,
				windows: platform ? undefined : { north: [-4.8, -3.2, 3.8, 5.0], west: [-2.0, 0.0, 2.0], w: 1.3, h: 2.0, y: 0.6 },
				blocked: platform ? [[-hw, -hd, hw, -1.8]] : [[-4.6, -2.6, -0.6, -1.6]],
				slots: platform
					? [
							S('counter', 4.2, 1.2, Wd),
							S('gate', 0, -1.3, N),
							S('screen', -2.0, -1.0, N),
							seatAt('bench', 1.6, 1.6, N, 0.45, 0.6),
							seatAt('table', -3.6, 2.8, N, 0.44),
							S('board', -hw + 0.6, 0.6, Wd),
							S('corner', -hw + 0.6, hd - 0.6, PI * 0.75),
							S('center', 0.4, 0.6, SO),
							S('door', hw - 1.2, hd - 0.6, N),
							...npcs([[-1.0, -1.1, N], [2.8, -1.0, N], [-4.0, -1.0, N], [3.4, 2.6, N], [-1.6, 2.4, N]])
						]
					: [
							S('counter', -2.6, -1.0, N),
							S('gate', 3.8, -2.6, N),
							S('screen', 0.8, -3.2, N),
							seatAt('bench', 1.4, 1.5, N, 0.45, 0.6),
							seatAt('table', -4.2, 2.8, N, 0.44),
							S('board', -hw + 0.6, 1.0, Wd),
							S('corner', hw - 0.6, 1.0, Wd),
							S('center', 0.2, 0.2, SO),
							S('door', hw - 1.2, hd - 0.6, N),
							...npcs([[-1.2, -0.9, N], [-3.6, -0.9, N], [4.6, -1.4, Wd], [-4.6, 0.6, E], [3.0, 2.8, N]])
						],
				props: (k, three, pal) => {
					if (platform) {
						// the platform edge, the rails, a train (or a streetcar) at the platform
						k.box(W, 0.02, 0.35, '#facc15', 0, 0.001, -1.75);
						k.box(W, 0.5, 2.0, '#4b5563', 0, -0.48, -hd + 1.0);
						k.at(0, -hd + 1.0, 0, (kk) => {
							kk.rbox(9.0, 2.6, 2.2, 0.3, v === 'platform' ? '#e5e7eb' : '#dc2626', 0, 0.1, 0);
							kk.box(9.02, 0.5, 2.22, pal.accent, 0, 0.4, 0);
							kk.row(6, 0.9, 0.8, 2.24, ['#1e3a8a'], -3.6, 3.6, 1.3, 0, { m: 'g' });
							kk.many(2, (i) => kk.box(1.0, 2.0, 2.24, '#9ca3af', (i ? 1 : -1) * 2.4, 0.2, 0, { m: 'g' }));
						});
						for (const x of [1.6, -1.2]) bench(k, x, 1.6, PI, 2.0, pal.accent, true);
						k.at(-2.0, -1.6, 0, (kk) => { kk.many(2, (i) => kk.cyl(0.04, 0.04, 2.6, '#374151', (i ? 1 : -1) * 0.9, 0, 0, { seg: 6 })); kk.box(2.0, 0.6, 0.08, '#111827', 0, 2.3, 0); kk.plane(1.9, 0.5, null, 0, 2.35, 0.045, { m: 'e', c: '#f59e0b' }); });
						k.at(4.6, 1.2, -PI / 2, (kk) => { kk.box(1.2, 1.2, 0.5, pal.accent, 0, 0, 0); kk.plane(0.6, 0.4, null, 0, 0.8, 0.26, { m: 'e', c: '#e0f2fe' }); });
						table(k, -3.6, 2.35, 0.7, 0.6, 0.72, '#d6d3d1', '#374151');
						chair(k, -3.6, 2.8, PI, pal.accent);
						k.at(-hw + 0.02, 0.6, PI / 2, (kk) => { kk.box(1.6, 1.0, 0.03, '#111827', 0, 1.0, 0.015); kk.plane(1.5, 0.9, null, 0, 1.05, 0.035, { c: '#fde68a' }); });
						lamp(k, -hw + 0.5, 2.0); lamp(k, hw - 0.5, -0.6);
					} else {
						// check-in counters with bag belts, the departures board, rows of seats, the gate, the hangar door
						for (const x of [-4.0, -2.6, -1.2]) { counter(k, x, -2.0, 1.2, 0.7, 1.05, '#e5e7eb', pal.accent); k.box(0.5, 0.25, 0.7, '#374151', x + 0.6, 0, -1.3); }
						k.box(4.4, 0.4, 0.06, pal.accent, -2.6, 2.4, -2.4);
						screen(k, 0.8, -hd + 0.02, 0, 2.4, 1.0, 1.8, '#111827', false);
						k.row(6, 0.3, 0.05, 0.01, ['#fde68a'], -0.2, 1.8, 2.5, -hd + 0.07);
						for (const z of [1.5, 2.7]) for (const x of [1.4, -0.8]) bench(k, x, z, PI, 1.8, '#1e3a8a', true);
						k.at(3.8, -hd + 0.05, 0, (kk) => { kk.box(1.6, 2.4, 0.1, '#0f172a', 0, 0, 0); kk.box(1.2, 2.1, 0.12, '#bfdbfe', 0, 0, 0.01, { m: 'g' }); kk.box(1.0, 0.35, 0.1, '#facc15', 0, 2.5, 0); });
						k.box(2.6, 2.8, 0.08, '#9ca3af', -hw + 1.4 + 3.6, 0, -hd + 0.06);
						k.row(8, 2.5, 0.06, 0.1, ['#6b7280'], 0.4, 2.6, 0, -hd + 0.11, { axis: 'z' });
						table(k, -4.2, 2.35, 0.7, 0.6, 0.72, '#d6d3d1', '#374151');
						chair(k, -4.2, 2.8, PI, pal.accent);
						k.at(-hw + 0.02, 1.0, PI / 2, (kk) => { kk.box(1.6, 1.0, 0.03, '#111827', 0, 1.0, 0.015); kk.plane(1.5, 0.9, null, 0, 1.05, 0.035, { c: '#fde68a' }); });
						piece(k, three, 'plant', hw - 0.4, -hd + 0.4);
						bulbs(k, 4, -4.0, 3.0, 3.2, 0.4);
					}
				}
			};
		}
		// ------------------------------------------------------------ lounge 11 × 8
		case 'lounge': {
			const tables: [number, number][] = v === 'viewing' ? [[-2.8, 2.6], [0, 2.6], [2.8, 2.6]] : [[-1.8, 0.4], [0.6, 1.6], [-1.8, 2.6]];
			return {
				doorX: hw - 1.2,
				windows: v === 'rooftop' ? undefined : { north: v === 'casino' ? [] : [-1.0, 1.0], west: v === 'casino' ? [] : [-1.0, 1.2], w: 1.3, h: 1.5, y: 0.9 },
				blocked: [[-hw, -2.0, -hw + 1.4, 1.2]],
				slots: [
					S('bar', -hw + 1.8, -0.4, Wd),
					...tables.map(([x, z]) => seatAt('table', x, z + 0.5, N, 0.44, 0.6)),
					seatAt('chair', 3.0, -0.6, Wd, 0.42, 0.6), seatAt('chair', 3.0, 0.6, Wd, 0.42, 0.6),
					v === 'viewing' ? seatAt('screen', 1.4, 1.2, N, 0.44, 0.6) : S('screen', 1.2, -3.0, N),
					S('counter', 4.3, -2.2, N),
					S('water', v === 'rooftop' ? 0 : 4.6, v === 'rooftop' ? -3.3 : 2.6, v === 'rooftop' ? N : E),
					S('board', -hw + 0.6, 2.0, Wd),
					S('corner', -hw + 0.6, hd - 0.6, PI * 0.75),
					S('center', 0.8, 0.0, SO),
					S('door', hw - 1.2, hd - 0.6, N),
					...npcs([[2.0, -2.0, SO], [-2.4, -2.6, SO], [4.6, 0.0, Wd], [-0.6, 3.4, N], [2.2, 3.2, N]])
				],
				props: (k, three, pal) => {
					counter(k, -hw + 1.0, -0.4, 0.7, 3.0, 1.1, v === 'hotel' ? '#78350f' : '#1f2937', pal.accent);
					shelf(k, -hw + 0.25, -0.4, PI / 2, 2.4, 1.8, '#1f2937', ['#16a34a', '#b91c1c', '#f59e0b', '#e5e7eb'], 4, 0.3);
					for (const [x, z] of tables) {
						if (v === 'casino') {
							// roulette tables
							k.box(1.6, 0.76, 0.9, '#14532d', x, 0, z);
							k.cyl(0.3, 0.3, 0.05, '#7f1d1d', x - 0.4, 0.76, z, { seg: 20 });
							k.cyl(0.08, 0.08, 0.08, '#c9a227', x - 0.4, 0.8, z, { seg: 8 });
							chair(k, x, z + 0.55, PI, '#7f1d1d');
						} else if (v === 'viewing') {
							table(k, x, z - 0.3, 1.0, 0.4, 0.5, '#e5e7eb', '#9ca3af');
							piece(k, three, 'plasticChair', x, z + 0.5, PI);
							piece(k, three, 'plasticChair', x - 0.6, z + 0.5, PI, 0, '#dc2626');
							piece(k, three, 'plasticChair', x + 0.6, z + 0.5, PI, 0, '#2563eb');
						} else {
							table(k, x, z, 0.8, 0.8, 0.74, v === 'rooftop' ? '#111827' : '#f8fafc', '#c9a227', true);
							chair(k, x, z + 0.5, PI, v === 'rooftop' ? '#f472b6' : '#78350f');
							chair(k, x, z - 0.5, 0, v === 'rooftop' ? '#f472b6' : '#78350f');
						}
					}
					// the lobby sofas / armchairs
					piece(k, three, 'armchair', 3.0, -0.6, -PI / 2, 0, pal.accent);
					piece(k, three, 'armchair', 3.0, 0.6, -PI / 2, 0, pal.accent);
					table(k, 2.2, 0, 0.6, 1.0, 0.4, '#d6d3d1', '#78350f');
					if (v === 'viewing') {
						screen(k, 0, -hd + 0.02, 0, 3.6, 2.0, 0.9);
						piece(k, three, 'gen', 4.6, 3.2, -PI / 2);
					} else screen(k, 1.2, -hd + 0.02, 0, 1.8, 1.0, 1.4);
					counter(k, 4.3, -2.9, 1.6, 0.6, 1.0, pal.trim, pal.accent);
					if (v === 'casino') { k.many(5, (i) => k.at(-3.4 + i * 1.0, -hd + 0.4, 0, (kk) => { kk.box(0.7, 1.6, 0.5, '#7f1d1d', 0, 0, 0); kk.plane(0.5, 0.5, null, 0, 0.95, 0.26, { m: 'e', c: ['#facc15', '#ec4899', '#22d3ee'][i % 3] }); })); }
					if (v === 'hotel') { k.box(1.6, 0.04, 1.4, '#38bdf8', 4.5, 0.01, 2.6, { m: 'e' }); k.box(2.0, 0.12, 1.8, '#e5e7eb', 4.5, 0, 2.6); table(k, -0.4, -2.8, 2.2, 0.7, 0.85, '#f8fafc', '#78350f'); k.many(4, (i) => k.cyl(0.16, 0.14, 0.14, '#9ca3af', -1.2 + i * 0.55, 0.85, -2.8, { seg: 10 })); }
					if (v === 'rooftop') {
						k.many(2, (i) => k.box(i ? 0.06 : W, 1.05, i ? D : 0.06, '#e5e7eb', i ? -hw + 0.03 : 0, 0, i ? 0 : -hd + 0.03, { m: 'g' }));
						k.box(W, 0.06, 0.1, '#111827', 0, 1.05, -hd + 0.03);
						// skyline backdrop
						k.row(9, 1.0, 4.0, 0.8, ['#1e293b', '#334155', '#0f172a'], -hw + 0.6, hw - 0.6, -2.0, -hd - 3.0, { vary: true });
						k.row(18, 0.18, 0.18, 0.02, ['#fde68a'], -hw + 0.6, hw - 0.6, 1.0, -hd - 2.58, { m: 'e' });
						bulbs(k, 6, -4, 4, 2.6, -1.0);
					} else bulbs(k, 3, -2.0, 2.0, 2.9, 0.6);
					k.at(-hw + 0.02, 2.0, PI / 2, (kk) => { kk.box(1.0, 0.7, 0.03, '#a16207', 0, 1.2, 0.015); kk.row(3, 0.24, 0.3, 0.01, ['#fef3c7', '#dbeafe', '#ffffff'], -0.3, 0.3, 1.4, 0.035); });
					piece(k, three, 'plant', hw - 0.4, -hd + 0.4);
				}
			};
		}
		// ------------------------------------------------------------ yard 14 × 10, open air
		case 'yard':
		default: {
			const doors: [number, number, number][] = [[-4.2, -hd + 0.9, N], [-0.2, -hd + 0.9, N], [3.8, -hd + 0.9, N], [-hw + 0.9, 0.6, Wd]];
			const water = v === 'beach' || v === 'jetty';
			// the street's okada, parked east of the stalls facing the camera (a car downtown): the rider's saddle
			const BIKE = { x: 4.5, z: -0.9, yaw: 0.35 };
			const bike = v === 'street' && flavour !== 'towers' ? { x: BIKE.x - Math.sin(BIKE.yaw) * 0.12, z: BIKE.z - Math.cos(BIKE.yaw) * 0.12, yaw: BIKE.yaw, seat: 0.8 } : null;
			return {
				doorX: hw - 1.6,
				blocked: water ? [[-hw, -hd, hw, -hd + 2.2]] : [[-hw, -hd, hw, -hd + 0.5]],
				sign: { x: 0, y: 3.4, z: -hd + 0.05, ry: 0, w: 3.6 },
				slots: [
					// a kiosk: the customer's stool; its worker stands at the stall's east end, in front of nothing
					...([[2.0, 1.2], [-2.6, 1.6]] as const).map(([x, z]) => ({ ...seatAt('kiosk', x, z, N, 0.55, 0.55), work: { x: x + 1.05, z: z - 0.45 }, ...(bike ? { ride: bike } : {}) })),
					S('door', hw - 1.6, hd - 0.6, N),
					// shopfront doors: on shift you stand out front, facing the yard
					...doors.map(([x, z, y]) => ({ ...S('door', x, z, y), work: y === N ? { x, z: z + 0.7 } : { x: x + 0.7, z } })),
					seatAt('bench', 0.2, 3.2, SO, 0.45, 0.55),
					S('stage', -4.6, -1.6, SO),
					S('water', water ? 0.8 : 5.4, water ? -hd + 2.5 : -2.2, water ? N : E),
					seatAt('table', 4.6, 2.6, N, 0.44),
					S('board', -hw + 0.8, 3.2, Wd),
					S('corner', hw - 0.7, -hd + 1.0, PI * 1.25),
					S('center', -0.4, 0.6, SO),
					...npcs([[-5.6, 2.6, E], [6.0, 1.5, Wd], [-1.6, -1.6, SO], [3.0, -1.6, SO], [-4.0, 3.6, N]])
				],
				props: (k, three, pal) => {
					const shops = v === 'street' || v === 'industrial';
					// the back: shopfronts (street), a site office (industrial), trees (park, golf, canopy), the sea (beach), the lagoon (jetty)
					if (shops) {
						const walls = ['#fde68a', '#bfdbfe', '#fecaca', '#d9f99d'];
						doors.slice(0, 3).forEach(([x], i) => facade(k, x, -hd + 0.3, 0, 3.6, v === 'industrial' ? 3.2 : 3.4 + (i % 2) * 0.6, v === 'industrial' ? '#d1d5db' : walls[i], i === 1 ? '#111827' : '#7c2d12', pal.trim));
						facade(k, -hw + 0.3, 0.6, PI / 2, 3.4, 3.0, walls[3], '#1e3a8a', pal.trim);
						// the curb and the road
						k.box(W, 0.12, 0.6, '#9ca3af', 0, 0, -hd + 0.9 + 0.5);
						k.row(6, 1.0, 0.012, 0.12, ['#f8fafc'], -5.5, 5.5, 0.001, 2.2);
					} else if (v === 'park' || v === 'golf' || v === 'canopy') {
						for (const [x, z, s] of [[-5.8, -4.0, 1.3], [-3.0, -4.2, 1.1], [0.4, -4.3, 1.4], [3.6, -4.0, 1.2], [6.0, -3.8, 1.3], [-6.2, -1.0, 1.0]] as const) tree(k, x, z, s, v === 'canopy' ? '#166534' : '#2f7a45');
						doors.forEach(([x, z, y]) => k.at(x, z - (y === N ? 0.5 : 0), y === N ? 0 : PI / 2, (kk) => { kk.box(1.2, 2.2, 0.15, '#a16207', 0, 0, 0); kk.box(1.0, 0.3, 0.17, pal.accent, 0, 2.2, 0); }));
					} else if (v === 'beach') {
						k.box(W, 0.04, 2.2, '#0ea5e9', 0, -0.02, -hd + 1.1, { m: 'o' });
						k.row(7, 1.4, 0.03, 0.2, ['#e0f2fe'], -6, 6, 0.01, -hd + 2.1);
						k.at(4.6, -1.6, 0.4, (kk) => { kk.box(0.5, 0.9, 1.4, '#7c2d12', 0, 0.5, 0); kk.box(0.3, 0.6, 0.35, '#7c2d12', 0, 1.2, 0.75, { rx: -0.5 }); kk.many(4, (i) => kk.cyl(0.05, 0.05, 0.7, '#5b3a22', (i % 2 ? 1 : -1) * 0.18, 0, (i < 2 ? -1 : 1) * 0.5, { seg: 5 })); });
						umbrella(k, -1.2, 0.0, pal.accent); umbrella(k, 3.4, 1.0, '#f43f5e');
						doors.forEach(([x, z, y]) => k.at(x, y === N ? z + 1.4 : z, y === N ? 0 : PI / 2, (kk) => { kk.box(1.6, 2.2, 1.0, '#a16207', 0, 0, -0.5); kk.box(1.8, 0.1, 1.2, '#facc15', 0, 2.2, -0.5); }));
					} else if (v === 'jetty') {
						k.box(W, 0.04, 2.2, '#1d4ed8', 0, -0.02, -hd + 1.1);
						// the boat at the jetty is a mover ('mover:boat', MOVERS): the ferry routine sails it out and back
						k.many(10, (i) => k.cyl(0.08, 0.08, 1.4, '#5b3a22', -6 + i * 1.3, -0.9, -hd + 2.25, { seg: 6 }));
						doors.forEach(([x, z, y]) => k.at(x, y === N ? z + 1.4 : z, y === N ? 0 : PI / 2, (kk) => { kk.box(1.6, 2.4, 1.0, '#a16207', 0, 0, -0.5); kk.box(1.8, 0.1, 1.2, pal.accent, 0, 2.4, -0.5); }));
					}
					if (v === 'golf') {
						k.cyl(2.6, 2.6, 0.02, '#65a30d', -0.4, 0.001, 0.6, { seg: 28 });
						k.cyl(0.08, 0.08, 0.02, '#111827', -0.4, 0.02, 0.6, { seg: 10 });
						k.cyl(0.012, 0.012, 1.5, '#f8fafc', -0.25, 0, 0.6, { seg: 5 });
						k.box(0.4, 0.26, 0.01, '#dc2626', -0.05, 1.22, 0.6);
					}
					if (v === 'canopy') {
						// planks between platforms in the trees
						k.box(9.0, 0.08, 0.9, '#a16207', -0.5, 2.2, -1.6);
						k.many(2, (i) => k.box(9.0, 0.04, 0.04, '#78350f', -0.5, 3.0, -1.6 + (i ? 0.45 : -0.45)));
						k.many(2, (i) => k.cyl(0.8, 0.8, 0.12, '#78350f', (i ? 4.4 : -5.2), 2.1, -1.6, { seg: 12 }));
					}
					if (v === 'industrial') {
						k.many(3, (i) => k.rbox(2.4, 2.4, 1.0, 0.04, ['#b91c1c', '#1d4ed8', '#15803d'][i], 5.0, i < 2 ? 0 : 2.4, -1.2 + i * 1.1 - (i === 2 ? 1.1 : 0), { ry: PI / 2 }));
						k.cyl(0.25, 0.25, W - 2, '#9ca3af', 0, 1.8, -hd + 1.6, { rz: PI / 2, cy: true, seg: 10 });
						k.many(4, (i) => k.box(0.15, 1.8, 0.15, '#6b7280', -5 + i * 3.3, 0, -hd + 1.6));
					}
					// the kiosks with stools, the bench, a small stage, a notice board, lamps
					const ks: [number, number][] = [[2.0, 0.6], [-2.6, 1.0]];
					for (const [x, z] of ks) {
						if (v === 'industrial') {
							// Trans Amadi (WORK-SPEC §2.6, on and off shift): a workbench with a toolbox and a vice, and a tool rack
							// with tyres, where the market stalls stood (an oil worker at a stall of goods read wrong)
							if (x > 0) {
								table(k, x, z - 0.1, 1.4, 0.6, 0.9, '#6b7280', '#374151');
								k.box(0.45, 0.22, 0.25, '#b91c1c', x - 0.35, 0.9, z - 0.15);
								k.box(0.16, 0.14, 0.2, '#1f2937', x + 0.45, 0.9, z - 0.1);
								k.box(0.6, 0.03, 0.12, '#9ca3af', x + 0.1, 0.9, z + 0.05, { ry: 0.3, fine: true });
							} else {
								pegboard(k, x, z - 0.2, 0, 1.3);
								tyres(k, x - 1.05, z - 0.1);
							}
						} else if (v === 'beach' || v === 'park' || v === 'golf' || v === 'canopy') stall(k, x, z - 0.1, 0, 1.4, 0.6, pal.accent, GOODS);
						else stall(k, x, z - 0.1, 0, 1.4, 0.6, v === 'street' ? '#f59e0b' : pal.accent, GOODS);
						k.cyl(0.18, 0.15, 0.55, '#374151', x, 0, z + 0.6, { seg: 10 });
					}
					bench(k, 0.2, 3.2, 0, 2.0, '#7a4e2d', true);
					k.box(2.6, 0.5, 1.6, pal.trim, -4.6, 0, -2.4);
					if (v === 'street') {
						// the bus stop and an okada (downtown: a parked rideshare car), east of the stalls where it hides nobody
						k.at(-4.6, 3.6, 0, (kk) => { kk.many(2, (i) => kk.cyl(0.04, 0.04, 2.4, '#374151', (i ? 1 : -1) * 0.9, 0, 0, { seg: 6 })); kk.box(2.0, 0.06, 1.0, '#16a34a', 0, 2.4, 0.2); kk.box(1.8, 0.05, 0.35, '#e5e7eb', 0, 0.45, 0); });
						if (flavour === 'towers')
							k.at(BIKE.x + 0.4, BIKE.z - 0.6, BIKE.yaw + PI / 2, (kk) => {
								kk.rbox(1.7, 0.6, 4.0, 0.18, '#1f2937', 0, 0.3, 0);
								kk.rbox(1.5, 0.5, 2.0, 0.18, '#111827', 0, 0.85, -0.1);
								kk.box(1.45, 0.4, 1.9, '#93c5fd', 0, 0.9, -0.1, { m: 'g' });
								kk.many(4, (i) => kk.cyl(0.32, 0.32, 0.22, '#0f172a', (i % 2 ? 1 : -1) * 0.8, 0.32, (i < 2 ? -1 : 1) * 1.3, { rz: PI / 2, cy: true, seg: 12 }));
							});
						else
							k.at(BIKE.x, BIKE.z, BIKE.yaw + PI, (kk) => { kk.box(0.18, 0.5, 1.5, '#111827', 0, 0.35, 0); kk.many(2, (i) => kk.cyl(0.3, 0.3, 0.1, '#1f2937', 0, 0.3, (i ? 1 : -1) * 0.6, { rz: PI / 2, cy: true, seg: 12 })); kk.box(0.7, 0.04, 0.04, '#9ca3af', 0, 0.95, -0.55); kk.box(0.3, 0.1, 0.6, '#b91c1c', 0, 0.72, 0.1); });
						umbrella(k, -1.8, 2.8, '#2563eb');
					}
					table(k, 4.6, 2.15, 0.7, 0.6, 0.72, '#d6d3d1', '#374151');
					chair(k, 4.6, 2.6, PI, pal.accent);
					k.at(-hw + 0.4, 3.2, PI / 2, (kk) => { kk.many(2, (i) => kk.cyl(0.04, 0.04, 1.8, '#5b3a22', (i ? 1 : -1) * 0.6, 0, 0, { seg: 5 })); kk.box(1.4, 0.9, 0.05, '#a16207', 0, 0.9, 0); kk.row(3, 0.3, 0.35, 0.01, ['#fef3c7', '#dbeafe', '#ffffff'], -0.35, 0.35, 1.15, 0.035); });
					lamp(k, -hw + 0.4, -1.4); lamp(k, hw - 0.4, 0.4);
					// the street's own dressing
					if (flavour === 'bridge' || flavour === 'freeway') {
						// a concrete flyover across the back (Ojuelegba bridge, the Katy Freeway)
						k.box(W + 6, 0.7, 2.6, '#9ca3af', 0, 4.4, -hd - 1.6);
						k.box(W + 6, 0.5, 0.12, '#d1d5db', 0, 5.1, -hd - 0.35);
						k.many(4, (i) => k.box(0.7, 4.4, 0.9, '#a8a29e', -6 + i * 4, 0, -hd - 1.6));
						if (flavour === 'freeway') { k.many(2, (i) => k.cyl(0.1, 0.1, 3.0, '#374151', 4.0 + i * 2.0, 5.1, -hd - 1.0, { seg: 6 })); k.box(3.2, 1.4, 0.15, '#f8fafc', 5.0, 7.6, -hd - 1.0); }
					} else if (flavour === 'park') {
						// the motor park: yellow danfos in a row
						for (const [x, z] of [[-4.6, 0.8], [5.2, -1.0]] as const) k.at(x, z, PI / 2, (kk) => { kk.rbox(1.7, 1.7, 4.0, 0.15, '#f4c20d', 0, 0.35, 0); kk.box(1.72, 0.12, 4.02, '#111827', 0, 0.95, 0); kk.row(4, 0.7, 0.5, 1.74, ['#1e3a5f'], -1.4, 1.2, 1.3, 0, { axis: 'z', m: 'g' }); kk.many(4, (i) => kk.cyl(0.32, 0.32, 0.22, '#111827', (i % 2 ? 1 : -1) * 0.8, 0.32, (i < 2 ? -1 : 1) * 1.3, { rz: PI / 2, cy: true, seg: 12 })); });
					} else if (flavour === 'towers') {
						k.row(5, 2.4, 9.0, 2.4, ['#93c5fd', '#cbd5e1', '#64748b'], -6, 6, 0, -hd - 3.4, { vary: true, m: 'g' });
					} else if (flavour === 'strip') {
						k.box(W, 0.4, 0.8, '#1f2937', 0, 3.6, -hd + 0.5);
					}
				}
			};
		}
	}
}

// ---------------------------------------------------------------- the congregation (round 4, owner: "the mosque as we pray")
//
// A full prayer hall is 60-90 people; a kit figure is 15 draw calls, so the worshippers are mannequins drawn as
// instances: one draw call for the men (kaftan, trousers, kufi), one for the women (abaya, hijab), one for their
// soft shadows. Everyone is barefoot. Each mannequin is one geometry whose 14 key poses are morph targets (the
// salah's own: Q qiyam, R ruku, I i'tidal, D half way down, K up on the knees, S sujud, J julus; and the hall's:
// READ, CROSS sitting cross-legged, PA/PB praise, KP kneeling in prayer, SEAT on a pew, TALK the khutbah) with
// per-instance weights, so the whole congregation prays in step, or each one at their own pace, in one call.
// The salah's timeline is the kit clip's (tools/blender/anims.py SALAH_TORSO), so the rows move with the imam.
// Proportions are the kit's (the man 1.72 kit metres), scaled like the figures (FIG_SCALE 1.35).

type V3 = [number, number, number];
const vadd = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vsub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vmul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const vdot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vlen = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const vnorm = (a: V3): V3 => { const l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mir = (a: V3): V3 => [-a[0], a[1], a[2]];
/** the same joint for the left (+x, the figure's left) and the right */
const sym = (l: V3): [V3, V3] => [l, mir(l)];

/** a worshipper's key pose */
export type CrowdPose = 'I' | 'Q' | 'R' | 'D' | 'K' | 'S' | 'J' | 'READ' | 'CROSS' | 'PA' | 'PB' | 'KP' | 'SEAT' | 'TALK';
/** every pose; 'I' (standing, the arms at the sides) is the base, the rest are morph targets in this order */
export const CROWD_POSES: readonly CrowdPose[] = ['I', 'Q', 'R', 'D', 'K', 'S', 'J', 'READ', 'CROSS', 'PA', 'PB', 'KP', 'SEAT', 'TALK'];
const MORPHS = CROWD_POSES.slice(1);
const MORPH_AT = new Map<CrowdPose, number>(MORPHS.map((p, i) => [p, i]));
/** one rak'ah of the kit's salah clip, seconds */
export const RAKAH_S = 10;
/** the salah's timeline (anims.py SALAH_TORSO): seconds into a rak'ah and the key pose there; eased between */
export const SALAH_KEYS: readonly (readonly [number, CrowdPose])[] = [
	[0, 'Q'], [1.3, 'Q'], [2.0, 'R'], [3.0, 'R'], [3.6, 'I'], [4.2, 'I'], [4.6, 'D'], [4.95, 'K'], [5.6, 'S'], [6.45, 'S'],
	[7.05, 'J'], [7.6, 'J'], [8.2, 'S'], [8.85, 'S'], [9.2, 'K'], [9.5, 'D'], [9.8, 'I'], [10, 'Q']
];
/** after the last rak'ah: down into the sitting of the tashahhud (the kit's salah ends in qiyam, then salahSit) */
const SIT_DOWN: readonly (readonly [number, CrowdPose])[] = [[0, 'Q'], [0.45, 'D'], [0.85, 'K'], [1.3, 'J']];
/** at the end of a looping congregation: back up from the sitting, ready for the next prayer */
const STAND_UP: readonly (readonly [number, CrowdPose])[] = [[0, 'J'], [0.4, 'K'], [0.8, 'D'], [1.2, 'I'], [1.6, 'Q']];

/** a mannequin's joints for one pose (kit metres, the man; +z ahead, +x its left, the root on the floor under the ankles) */
interface PoseDef {
	pelvis: V3;
	/** the base of the neck (between the shoulders) */
	neck: V3;
	/** the head's centre */
	head: V3;
	/** which way the top of the head points (default: from the neck to the head) */
	headUp?: V3;
	wrist: [V3, V3];
	elbowPole?: [V3, V3];
	/** where the hands point from the wrists (default: along the forearms) */
	hand?: [V3, V3];
	ankle: [V3, V3];
	toe: [V3, V3];
	/** the knees, when the pose puts them somewhere exact (on the floor); else solved from the hips and ankles */
	knee?: [V3, V3];
	/** the book held open (READ): its centre and its face's normal */
	book?: { at: V3; up: V3 };
	/** the imam's staff in the right hand (TALK, the khutbah) */
	staff?: boolean;
}
const ANKLE: [V3, V3] = sym([0.09, 0.08, 0]);
const TOE: [V3, V3] = sym([0.1, 0.03, 0.18]);
const KNEEL_ANKLE: [V3, V3] = sym([0.09, 0.17, 0.1]);
const KNEEL_TOE: [V3, V3] = sym([0.1, 0.02, 0.19]);
const KNEEL_KNEE: [V3, V3] = sym([0.09, 0.06, 0.5]);
/** julus: the left foot laid flat under the seat, the right one upright on its toes */
const JULUS_LEGS = { knee: sym([0.09, 0.06, 0.48]), ankle: [[0.09, 0.07, 0.06], [-0.1, 0.14, 0.02]] as [V3, V3], toe: [[0.08, 0.03, -0.12], [-0.11, 0.02, 0.15]] as [V3, V3] };
const POSE: Record<CrowdPose, PoseDef> = {
	I: { pelvis: [0, 0.95, 0], neck: [0, 1.45, 0], head: [0, 1.6, 0.02], wrist: sym([0.21, 0.88, 0.03]), elbowPole: sym([0.3, 0, -1]), ankle: ANKLE, toe: TOE },
	// the right hand over the left on the chest, the eyes on the place of sujud
	Q: { pelvis: [0, 0.95, 0], neck: [0, 1.45, 0], head: [0, 1.585, 0.055], headUp: [0, 1, 0.3], wrist: [[0.035, 1.15, 0.16], [-0.025, 1.17, 0.18]], elbowPole: sym([1, -0.2, -0.4]), hand: [[-1, 0.15, 0.2], [1, 0.15, 0.25]], ankle: ANKLE, toe: TOE },
	// bowed from the hips, the back flat and level, the hands on the knees
	R: { pelvis: [0, 0.9, -0.1], neck: [0, 0.96, 0.39], head: [0, 0.935, 0.54], headUp: [0, -0.1, 1], wrist: sym([0.11, 0.55, 0.08]), elbowPole: sym([0.4, 0, -1]), hand: sym([0, -0.7, 0.7]), ankle: ANKLE, toe: TOE },
	D: { pelvis: [0, 0.62, 0.18], neck: [0, 1.1, 0.32], head: [0, 1.24, 0.37], wrist: sym([0.2, 0.56, 0.42]), elbowPole: sym([0.4, 0, -1]), hand: sym([0, -0.7, 0.7]), ankle: sym([0.09, 0.13, 0.05]), toe: KNEEL_TOE },
	K: { pelvis: [0, 0.52, 0.52], neck: [0, 1.02, 0.55], head: [0, 1.17, 0.59], wrist: sym([0.22, 0.44, 0.64]), elbowPole: sym([0.4, 0, -1]), hand: sym([0, -0.7, 0.7]), ankle: KNEEL_ANKLE, toe: KNEEL_TOE, knee: KNEEL_KNEE },
	// knees, palms, forehead and nose on the floor, the elbows raised off it, the toes bent toward the qibla
	S: { pelvis: [0, 0.5, 0.6], neck: [0, 0.23, 0.97], head: [0, 0.118, 1.06], headUp: [0, -0.3, 1], wrist: sym([0.17, 0.035, 0.87]), elbowPole: sym([1, 0.9, -0.2]), hand: sym([0, -0.08, 1]), ankle: KNEEL_ANKLE, toe: KNEEL_TOE, knee: KNEEL_KNEE },
	J: { pelvis: [0, 0.3, 0.12], neck: [0, 0.8, 0.12], head: [0, 0.95, 0.17], headUp: [0, 1, 0.25], wrist: sym([0.12, 0.31, 0.38]), elbowPole: sym([0.2, 0, -1]), hand: sym([0, -0.25, 1]), ...JULUS_LEGS },
	READ: { pelvis: [0, 0.3, 0.12], neck: [0, 0.79, 0.17], head: [0, 0.93, 0.24], headUp: [0, 1, 0.55], wrist: sym([0.1, 0.52, 0.36]), elbowPole: sym([0.6, -0.3, -0.6]), hand: sym([-0.2, 0.5, 0.8]), ...JULUS_LEGS, book: { at: [0, 0.57, 0.42], up: [0, 0.65, -0.76] } },
	CROSS: { pelvis: [0, 0.17, -0.02], neck: [0, 0.67, -0.03], head: [0, 0.82, 0.01], headUp: [0, 1, 0.12], wrist: sym([0.27, 0.18, 0.24]), elbowPole: sym([0.5, 0, -1]), hand: sym([0.2, -0.5, 0.7]), knee: sym([0.34, 0.11, 0.26]), ankle: [[-0.12, 0.06, 0.3], [0.12, 0.05, 0.22]], toe: [[-0.28, 0.03, 0.26], [0.27, 0.03, 0.18]] },
	// standing worship, both hands raised, a slow sway between PA and PB
	PA: { pelvis: [0, 0.95, 0], neck: [0, 1.45, -0.02], head: [0, 1.61, -0.01], headUp: [0, 1, -0.25], wrist: sym([0.4, 1.92, 0.12]), elbowPole: sym([1, -0.3, -0.3]), hand: sym([0.15, 1, 0.1]), ankle: ANKLE, toe: TOE },
	PB: { pelvis: [0.02, 0.95, 0], neck: [0.05, 1.45, -0.02], head: [0.065, 1.61, 0], headUp: [0.15, 1, -0.2], wrist: [[0.47, 1.88, 0.14], [-0.33, 1.95, 0.1]], elbowPole: sym([1, -0.3, -0.3]), hand: sym([0.2, 1, 0.1]), ankle: ANKLE, toe: TOE },
	// kneeling at the pew in prayer, the hands together at the chest, the head bowed
	KP: { pelvis: [0, 0.52, 0.52], neck: [0, 1.01, 0.57], head: [0, 1.155, 0.63], headUp: [0, 1, 0.35], wrist: [[0.02, 0.86, 0.7], [-0.02, 0.87, 0.71]], elbowPole: sym([1, -0.5, 0]), hand: [[-0.25, 0.95, 0.2], [0.25, 0.95, 0.2]], ankle: KNEEL_ANKLE, toe: KNEEL_TOE, knee: KNEEL_KNEE },
	// on a pew: the seat 0.45 world behind the place where one stands
	SEAT: { pelvis: [0, 0.54, -0.3], neck: [0, 1.03, -0.36], head: [0, 1.18, -0.33], wrist: sym([0.14, 0.58, 0.02]), elbowPole: sym([0.3, 0, -1]), hand: sym([0, -0.3, 1]), knee: sym([0.1, 0.52, 0.13]), ankle: sym([0.1, 0.08, 0.17]), toe: sym([0.11, 0.03, 0.35]) },
	// the khutbah: standing, the staff in the right hand, the left hand open toward the people
	TALK: { pelvis: [0, 0.95, 0], neck: [0, 1.45, 0], head: [0, 1.6, 0.03], wrist: [[0.2, 1.08, 0.22], [-0.24, 1.0, 0.16]], elbowPole: sym([0.6, -0.4, -1]), hand: [[0, 0.5, 1], [0, 1, 0.1]], ankle: ANKLE, toe: TOE, staff: true }
};
/** bone lengths, kit metres */
const UPPER_ARM = 0.28, FOREARM = 0.25, THIGH = 0.43, SHIN = 0.42;

/** the elbow or knee between a and its end target t (two bones l1, l2), bent toward `pole` */
function ik2(a: V3, t: V3, l1: number, l2: number, pole: V3): { mid: V3; end: V3 } {
	const d = vsub(t, a);
	let len = vlen(d);
	const dir = vmul(d, 1 / (len || 1));
	len = Math.max(0.05, Math.min(len, l1 + l2 - 1e-4));
	const x = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
	const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
	const p = vnorm(vsub(pole, vmul(dir, vdot(pole, dir))));
	return { mid: vadd(a, vadd(vmul(dir, x), vmul(p, h))), end: vadd(a, vmul(dir, len)) };
}

/** builds one mannequin pose's vertices; every pose emits the same parts in the same order (so they morph) */
class Emit {
	p: number[] = [];
	n: number[] = [];
	c: number[] = [];
	part: number[] = [];
	idx: number[] = [];
	private v(pos: V3, nor: V3, shade: number, part: number) {
		const i = this.p.length / 3;
		this.p.push(pos[0], pos[1], pos[2]);
		this.n.push(nor[0], nor[1], nor[2]);
		this.c.push(shade, shade, shade);
		this.part.push(part);
		return i;
	}
	/**
	 * A tube along a→b with rings (t along it 0..1, radius across `right`, radius across the third axis), closed by a tip
	 * past each end (tipA/tipB metres; 0: a flat cap; negative: open). `centre`: normals from that point (a sphere).
	 * `skip(ring, j)` leaves out a quad (the face opening of a hijab). `shade(ring, j, normal)` darkens a vertex (hair).
	 */
	tube(a: V3, b: V3, rings: readonly (readonly [number, number, number?])[], radial: number, part: number, shade: number, o: { tipA?: number; tipB?: number; right?: V3; centre?: V3; skip?: (k: number, j: number) => boolean; shadeAt?: (k: number, nor: V3) => number } = {}) {
		const axis = vnorm(vsub(b, a));
		const L = vlen(vsub(b, a));
		const ref: V3 = o.right ?? [1, 0, 0];
		let u = vsub(ref, vmul(axis, vdot(ref, axis)));
		if (vlen(u) < 0.2) u = vsub([0, 0, 1], vmul(axis, vdot([0, 0, 1], axis)));
		u = vnorm(u);
		const w = vcross(axis, u);
		const base = this.p.length / 3;
		rings.forEach(([t, rx, rz], k) => {
			const at = vadd(a, vmul(axis, t * L));
			for (let j = 0; j < radial; j++) {
				const th = (j / radial) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
				const off = vadd(vmul(u, cs * rx), vmul(w, sn * (rz ?? rx)));
				const pos = vadd(at, off);
				const nor = o.centre ? vnorm(vsub(pos, o.centre)) : vnorm(vadd(vmul(u, cs / Math.max(1e-3, rx)), vmul(w, sn / Math.max(1e-3, rz ?? rx))));
				this.v(pos, nor, o.shadeAt ? o.shadeAt(k, nor) : shade, part);
			}
		});
		const R = rings.length;
		for (let k = 0; k < R - 1; k++) for (let j = 0; j < radial; j++) {
			if (o.skip?.(k, j)) continue;
			const j1 = (j + 1) % radial;
			const A0 = base + k * radial + j, A1 = base + k * radial + j1, B0 = base + (k + 1) * radial + j, B1 = base + (k + 1) * radial + j1;
			this.idx.push(A0, A1, B1, A0, B1, B0);
		}
		const tip = (end: V3, ring: number, len: number | undefined, dirSign: number) => {
			if (len === undefined || len < 0) return;
			const c = this.v(vadd(end, vmul(axis, dirSign * len)), vmul(axis, dirSign), o.shadeAt ? o.shadeAt(dirSign > 0 ? R : -1, vmul(axis, dirSign)) : shade, part);
			for (let j = 0; j < radial; j++) {
				const j1 = (j + 1) % radial, r0 = base + ring * radial;
				if (dirSign > 0) this.idx.push(r0 + j, r0 + j1, c);
				else this.idx.push(r0 + j1, r0 + j, c);
			}
		};
		tip(vadd(a, vmul(axis, rings[0][0] * L)), 0, o.tipA, -1);
		tip(vadd(a, vmul(axis, rings[R - 1][0] * L)), R - 1, o.tipB, 1);
	}
	/** a limb: a tapered tube with rounded ends (r0 at a, r1 at b) */
	limb(a: V3, b: V3, r0: number, r1: number, radial: number, part: number, shade: number) {
		this.tube(a, b, [[0, r0], [1, r1]], radial, part, shade, { tipA: r0 * 0.7, tipB: r1 * 0.7 });
	}
	/** a box (a book, a staff) along `axis` with `up`, centred at c; size along (right, axis, up) */
	box(c: V3, axis: V3, up: V3, sx: number, sy: number, sz: number, part: number, shade: number) {
		const ay = vnorm(axis), az = vnorm(vsub(up, vmul(ay, vdot(up, ay)))), ax = vcross(ay, az);
		const corner = (i: number, j: number, k: number): V3 => vadd(c, vadd(vmul(ax, (i - 0.5) * sx), vadd(vmul(ay, (j - 0.5) * sy), vmul(az, (k - 0.5) * sz))));
		// six faces, four vertices each (flat normals)
		const faces: [V3, [number, number, number][]][] = [
			[ax, [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [vmul(ax, -1), [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
			[ay, [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [vmul(ay, -1), [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
			[az, [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [vmul(az, -1), [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]]]
		];
		for (const [nor, q] of faces) {
			const i0 = this.v(corner(...q[0]), nor, shade, part);
			for (let s = 1; s < 4; s++) this.v(corner(...q[s]), nor, shade, part);
			// winding: outward whatever the frame's handedness
			const e1 = vsub(corner(...q[1]), corner(...q[0])), e2 = vsub(corner(...q[2]), corner(...q[0]));
			if (vdot(vcross(e1, e2), nor) >= 0) this.idx.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
			else this.idx.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
		}
	}
}

/** the mannequin's parts: 0 its clothes (tinted per person), 1 skin, 2 the cap or hijab, 3 fixed colours (a book, a staff) */
const P_CLOTH = 0, P_SKIN = 1, P_CAP = 2, P_FIXED = 3;

/** one pose of a mannequin into `e` (women: abaya and hijab, men: kaftan, trousers and kufi) */
function emitFigure(e: Emit, def: PoseDef, women: boolean, church = false) {
	const s = women ? 1.64 / 1.72 : 1;
	const S = (v: V3): V3 => vmul(v, s);
	const pelvis = S(def.pelvis), neck = S(def.neck), head = S(def.head);
	const up = vnorm(vsub(neck, pelvis));
	const X: V3 = [1, 0, 0];
	const right = vnorm(vsub(X, vmul(up, vdot(X, up))));
	const fwd = vcross(right, up);
	const hu = vnorm(def.headUp ?? vsub(head, neck));
	let hr = vsub(X, vmul(hu, vdot(X, hu)));
	hr = vnorm(vlen(hr) > 0.2 ? hr : right);
	const hf = vcross(hr, hu);
	// the torso: hips, waist, chest, shoulders (women a little narrower in the shoulders, fuller at the hips)
	const T = vlen(vsub(neck, pelvis));
	const torsoRings: [number, number, number][] = women
		? [[0, 0.16 * s, 0.115 * s], [0.4, 0.135 * s, 0.1 * s], [0.75, 0.155 * s, 0.11 * s], [1, 0.135 * s, 0.085 * s]]
		: [[0, 0.15, 0.11], [0.4, 0.145, 0.1], [0.75, 0.17, 0.115], [1, 0.155, 0.09]];
	e.tube(vsub(pelvis, vmul(up, 0.04 * s)), neck, torsoRings, 10, P_CLOTH, 1, { tipA: 0.05 * s, tipB: 0.03 * s, right });
	// the neck
	e.tube(neck, vsub(head, vmul(hu, 0.055 * s)), [[0, 0.05 * s], [1, 0.046 * s]], 6, women && !church ? P_CAP : P_SKIN, 1, { tipA: -1, tipB: -1, right: hr });
	// the head: a sphere; short hair darkens its back (and its top where no cap covers it)
	const hrad = 0.1 * s;
	const hRings: [number, number][] = [0.12, 0.3, 0.5, 0.7, 0.88].map((t) => [t, hrad * Math.sin(Math.PI * t) * 1.02]);
	const top = vadd(head, vmul(hu, hrad * 1.08)), bottom = vsub(head, vmul(hu, hrad * 1.08));
	const hair = (_k: number, nor: V3) => ((vdot(nor, hf) < -0.2 && vdot(nor, hu) > -0.35) || (church && vdot(nor, hu) > 0.5) ? 0.2 : 1);
	e.tube(bottom, top, hRings, 10, P_SKIN, 1, { tipA: hrad * 1.08 * (1 - Math.cos(Math.PI * 0.12)) * 0.9, tipB: hrad * 1.08 * (1 - Math.cos(Math.PI * 0.12)) * 0.9, right: hr, centre: head, shadeAt: women && !church ? undefined : hair });
	// the eyes
	for (const sd of [1, -1]) {
		const c = vadd(head, vadd(vmul(hr, sd * 0.034 * s), vadd(vmul(hu, 0.012 * s), vmul(hf, 0.088 * s))));
		e.tube(vsub(c, vmul(hf, 0.008)), vadd(c, vmul(hf, 0.008)), [[0, 0.013 * s]], 4, P_SKIN, 0.12, { tipA: 0.004, tipB: 0.006, right: hr });
	}
	if (church) {
		if (women) {
			// a gele: a tall head-tie flaring up and back, its fan on top
			const gu = vnorm(vsub(hu, vmul(hf, 0.35)));
			e.tube(vadd(head, vmul(gu, 0.01 * s)), vadd(head, vmul(gu, 0.15 * s)), [[0, 0.112 * s], [0.5, 0.13 * s], [1, 0.15 * s, 0.13 * s]], 10, P_CAP, 1, { tipA: -1, tipB: 0.0, right: hr });
			e.tube(vadd(head, vmul(gu, 0.13 * s)), vadd(head, vmul(gu, 0.22 * s)), [[0, 0.2 * s, 0.07 * s], [1, 0.16 * s, 0.03 * s]], 8, P_CAP, 0.85, { tipA: 0.01, tipB: 0.01, right: hr });
		}
	} else if (women) {
		// the hijab: round the head with the face open, then the khimar over the shoulders
		const R = hrad * 1.18;
		const hc = vsub(head, vmul(hf, 0.01 * s));
		const rings: [number, number][] = [0.1, 0.25, 0.42, 0.58, 0.75, 0.9].map((t) => [t, R * Math.sin(Math.PI * t)]);
		const radial = 10;
		// the face: the quads facing ahead between the brow and the chin (j where the ring points ahead: sin(th) < 0)
		const front = (j: number) => -Math.sin(((j + 0.5) / radial) * Math.PI * 2) > 0.55;
		// (gate) the crown closes at the sphere's pole: the last ring (t 0.9) is 0.8 R up, the pole 0.2 R above it (0.69 R drew
		// a pointed peak, a white hood in the paler caps)
		e.tube(vsub(hc, vmul(hu, R)), vadd(hc, vmul(hu, R)), rings, radial, P_CAP, 1, { tipA: -1, tipB: R * 0.2 + 0.004, right: hr, centre: hc, skip: (k, j) => k >= 1 && k <= 3 && front(j) });
		const chin = vsub(head, vmul(hu, 0.06 * s));
		e.tube(chin, vsub(neck, vmul(up, 0.2 * s)), [[0, 0.085 * s, 0.09 * s], [0.45, 0.17 * s, 0.13 * s], [1, 0.24 * s, 0.15 * s]], 10, P_CAP, 0.92, { tipA: 0, tipB: -1, right });
	} else {
		// the kufi
		e.tube(vadd(head, vmul(hu, 0.035)), vadd(head, vmul(hu, 0.105)), [[0, 0.104], [1, 0.099]], 8, P_CAP, 1, { tipA: -1, tipB: 0.008, right: hr });
	}
	// arms: shoulder → elbow → wrist → hand (long sleeves)
	const shoulders: [V3, V3] = [vadd(neck, vadd(vmul(right, 0.165 * s), vmul(up, -0.05 * s))), vadd(neck, vadd(vmul(right, -0.165 * s), vmul(up, -0.05 * s)))];
	for (let i = 0; i < 2; i++) {
		const sh = shoulders[i];
		const pole = def.elbowPole?.[i] ?? (i ? [-0.3, 0, -1] : [0.3, 0, -1]);
		const { mid: el, end: wr } = ik2(sh, S(def.wrist[i]), UPPER_ARM * s, FOREARM * s, pole as V3);
		e.limb(sh, el, 0.055 * s, 0.048 * s, 7, P_CLOTH, 1);
		e.limb(el, wr, 0.047 * s, 0.04 * s, 7, P_CLOTH, 1);
		const hd = vnorm(def.hand?.[i] ?? vsub(wr, el));
		e.limb(vadd(wr, vmul(hd, 0.02 * s)), vadd(wr, vmul(hd, 0.13 * s)), 0.033 * s, 0.028 * s, 5, P_SKIN, 0.95);
	}
	// legs: hip → knee → ankle → foot (barefoot)
	const hips: [V3, V3] = [vadd(pelvis, vadd(vmul(right, 0.09 * s), vmul(up, -0.03 * s))), vadd(pelvis, vadd(vmul(right, -0.09 * s), vmul(up, -0.03 * s)))];
	const knees: V3[] = [], ankles: V3[] = [];
	for (let i = 0; i < 2; i++) {
		const an = S(def.ankle[i]);
		const kn = def.knee ? S(def.knee[i]) : ik2(hips[i], an, THIGH * s, SHIN * s, [0, 0, 1]).mid;
		knees.push(kn);
		ankles.push(an);
		if (!women) {
			e.limb(hips[i], kn, 0.08, 0.06, 8, P_CLOTH, 0.82);
			e.limb(kn, an, 0.058, 0.045, 7, P_CLOTH, 0.7);
		}
		const toe = S(def.toe[i]);
		const fd = vnorm(vsub(toe, an));
		const heel = vsub(vsub(an, vmul(fd, 0.05 * s)), [0, 0.035 * s, 0]);
		e.tube(heel, toe, [[0, 0.036 * s, 0.03 * s], [0.6, 0.042 * s, 0.026 * s], [1, 0.032 * s, 0.018 * s]], 5, P_SKIN, 0.92, { tipA: 0.02 * s, tipB: 0.02 * s });
	}
	const kneeMid = vmul(vadd(knees[0], knees[1]), 0.5), ankleMid = vmul(vadd(ankles[0], ankles[1]), 0.5);
	const hipMid = vsub(pelvis, vmul(up, 0.03 * s));
	if (women) {
		// the abaya: to the knees over the thighs, then on down over the shins to the ankles
		e.tube(hipMid, vadd(hipMid, vmul(vsub(kneeMid, hipMid), 1.06)), [[0, 0.165 * s, 0.13 * s], [1, 0.2 * s, 0.17 * s]], 12, P_CLOTH, 0.95, { tipA: 0.02, tipB: -1, right });
		e.tube(kneeMid, vadd(kneeMid, vmul(vsub(ankleMid, kneeMid), 1.08)), [[0, 0.19 * s, 0.16 * s], [1, 0.22 * s, 0.18 * s]], 12, P_CLOTH, 0.9, { tipA: -1, tipB: -1, right });
	} else {
		// the kaftan's skirt past the knees (in church a jacket's hem over the hips)
		e.tube(hipMid, vadd(hipMid, vmul(vsub(kneeMid, hipMid), church ? 0.38 : 1.18)), church ? [[0, 0.165, 0.125], [1, 0.175, 0.13]] : [[0, 0.165, 0.125], [1, 0.2, 0.15]], 12, P_CLOTH, 0.97, { tipA: 0.02, tipB: -1, right });
	}
	// a book held open (READ) or the imam's staff (TALK); in every other pose folded away inside the chest
	const chest = vadd(pelvis, vmul(up, T * 0.6));
	const book = def.book ? { at: S(def.book.at), up: def.book.up } : { at: chest, up: fwd };
	const bs = def.book ? 1 : 0.001;
	e.box(book.at, right, book.up, 0.24 * s * bs, 0.012 * s * bs + 0.0001, 0.17 * s * bs, P_FIXED, 0.95);
	const staffTop = def.staff ? vadd(S(def.wrist[1]), [0, 0.12, 0]) : chest;
	const staffBottom = def.staff ? [staffTop[0] - 0.02, 0.0, staffTop[2] + 0.12] as V3 : vadd(chest, [0, -0.001, 0]);
	e.box(vmul(vadd(staffTop, staffBottom), 0.5), vsub(staffTop, staffBottom), fwd, def.staff ? 0.025 : 0.0001, Math.max(0.0001, vlen(vsub(staffTop, staffBottom))), def.staff ? 0.025 : 0.0001, P_FIXED, 0.4);
}

/** one mannequin geometry: the base pose I, a morph target per other pose, parts and shades */
function crowdGeometry(THREE: Three, women: boolean, max: number, church = false): THREE_NS.BufferGeometry {
	const unit = (1.2 / 1.72) * CROWD_SCALE;
	const out = CROWD_POSES.map((p) => {
		const e = new Emit();
		emitFigure(e, POSE[p], women, church);
		return e;
	});
	const base = out[0];
	const g = new THREE.BufferGeometry();
	const sc = (a: number[]) => new Float32Array(a.map((x) => x * unit));
	g.setAttribute('position', new THREE.BufferAttribute(sc(base.p), 3));
	g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(base.n), 3));
	g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(base.c), 3));
	g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(base.part), 1));
	g.setIndex(base.idx);
	const bp = sc(base.p);
	g.morphAttributes.position = out.slice(1).map((e) => {
		const a = sc(e.p);
		for (let i = 0; i < a.length; i++) a[i] -= bp[i];
		return new THREE.BufferAttribute(a, 3);
	});
	g.morphAttributes.normal = out.slice(1).map((e) => {
		const a = new Float32Array(e.n);
		for (let i = 0; i < a.length; i++) a[i] -= base.n[i];
		return new THREE.BufferAttribute(a, 3);
	});
	g.morphTargetsRelative = true;
	for (const name of ['iCloth', 'iSkin', 'iCap']) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3));
	return g;
}
/** the figures' scale (VenueStage FIG_SCALE): a mannequin is as tall as a kit figure */
export const CROWD_SCALE = 1.35;

/** what a worshipper is doing; times are the hall's clock (seconds) */
export type CrowdAct =
	| { kind: 'hold'; pose: CrowdPose }
	/** salah from t0: `rakahs` rak'ahs, then sitting (the tashahhud); with `cycle` it starts again every cycle seconds */
	| { kind: 'salah'; t0: number; rakahs: number; cycle?: number; before?: CrowdPose }
	/** standing praise, swaying from t0 (period seconds) */
	| { kind: 'praise'; t0: number; period?: number };
export interface CrowdMember {
	x: number;
	z: number;
	yaw: number;
	/** a raised floor (the choir's risers) */
	y?: number;
	women?: boolean;
	cloth: string;
	skin: string;
	cap: string;
	act: CrowdAct;
	/** a name to find them by (the imam, your double) */
	tag?: string;
}
/** the two key poses either side of the moment and the blend between them */
export type PoseAt = readonly [CrowdPose, CrowdPose, number];
const smooth = (u: number) => u * u * (3 - 2 * u);
function track(keys: readonly (readonly [number, CrowdPose])[], t: number): PoseAt {
	if (t <= keys[0][0]) return [keys[0][1], keys[0][1], 0];
	for (let i = 1; i < keys.length; i++) {
		const [t1, b] = keys[i];
		if (t <= t1) {
			const [t0, a] = keys[i - 1];
			return [a, b, t1 > t0 ? smooth((t - t0) / (t1 - t0)) : 1];
		}
	}
	const l = keys[keys.length - 1][1];
	return [l, l, 0];
}
/** where a worshipper is in their act at hall time t */
export function crowdPose(act: CrowdAct, t: number): PoseAt {
	if (act.kind === 'hold') return [act.pose, act.pose, 0];
	if (act.kind === 'praise') {
		const u = 0.5 + 0.5 * Math.sin(((t - act.t0) / (act.period ?? 4)) * Math.PI * 2);
		return ['PA', 'PB', u];
	}
	let local = t - act.t0;
	if (local < 0) {
		const b = act.before ?? 'I';
		return [b, b, 0];
	}
	if (act.cycle) {
		local %= act.cycle;
		if (local > act.cycle - 1.6) return track(STAND_UP, local - (act.cycle - 1.6));
	}
	const r = Math.floor(local / RAKAH_S);
	if (r < act.rakahs) return track(SALAH_KEYS, local - r * RAKAH_S);
	return track(SIT_DOWN, local - act.rakahs * RAKAH_S);
}
/** a clip the contract has (builder E4's worship clips arrive with the kit: 'khutbah', 'readSeated'), else the fallback */
const clipOr = (name: string, fallback: SimClip): SimClip => (Object.hasOwn(CLIPS, name) ? (name as SimClip) : fallback);
/** the kit clip and its time that match an act (VenueStage keeps a kit imam or player in step with the rows) */
export function kitClipFor(act: CrowdAct, t: number): { clip: SimClip; time: number } {
	if (act.kind === 'praise') return { clip: 'praise', time: (((t - act.t0) % 4) + 4) % 4 };
	if (act.kind === 'hold') {
		const p = act.pose;
		const clip: SimClip = p === 'READ' ? clipOr('readSeated', 'salahSit') : p === 'J' || p === 'CROSS' ? 'salahSit' : p === 'KP' ? 'pray' : p === 'SEAT' ? 'sit' : p === 'PA' || p === 'PB' ? 'praise' : p === 'TALK' ? clipOr('khutbah', 'talk') : 'idle';
		return { clip, time: 0 };
	}
	let local = t - act.t0;
	if (local < 0) return { clip: act.before && act.before !== 'I' && act.before !== 'Q' ? 'salahSit' : 'idle', time: 0 };
	if (act.cycle) local %= act.cycle;
	const r = Math.floor(local / RAKAH_S);
	if (r < act.rakahs) return { clip: 'salah', time: local - r * RAKAH_S };
	return { clip: 'salahSit', time: (local - act.rakahs * RAKAH_S) % 4 };
}

export interface Crowd {
	root: THREE_NS.Group;
	/** everyone, posed at hall time t */
	set(list: readonly CrowdMember[], t: number): void;
	/** a new act for the members `pick` chooses (by index), blended in over `blend` seconds */
	acts(pick: (m: CrowdMember, i: number) => CrowdAct | null, t: number, blend?: number): void;
	/** advances the poses to hall time t; true when something moved */
	tick(t: number): boolean;
	animates(): boolean;
	members(): readonly CrowdMember[];
	/** the pose of member i at the last tick */
	poseOf(i: number): PoseAt | null;
	stats(): { calls: number; tris: number; members: number };
	dispose(): void;
}
/** how many each mesh holds at most (a full Jumu'ah: four men's rows of 16, two women's rows of 12) */
export const CROWD_MAX = { men: 72, women: 48 } as const;

/**
 * The instanced congregation (see above). Pure three: no DOM. The material is the toon ramp of the room, with the
 * clothes, skin and cap colours per instance (a vertex attribute picks which); one call per mesh.
 */
export function buildCrowd(THREE: Three, opts: { church?: boolean } = {}): Crowd {
	const root = new THREE.Group();
	root.name = 'crowd';
	const grad = gradientMap(THREE);
	const mat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: grad });
	mat.name = 'crowd';
	mat.customProgramCacheKey = () => 'japa-crowd';
	mat.onBeforeCompile = (sh) => {
		sh.vertexShader = sh.vertexShader
			.replace('#include <common>', '#include <common>\nattribute float aPart;\nattribute vec3 iCloth;\nattribute vec3 iSkin;\nattribute vec3 iCap;')
			.replace('#include <color_vertex>', '#include <color_vertex>\n\tvColor.rgb *= aPart < 0.5 ? iCloth : aPart < 1.5 ? iSkin : aPart < 2.5 ? iCap : vec3(1.0);');
	};
	const geos: THREE_NS.BufferGeometry[] = [];
	const meshes = (['men', 'women'] as const).map((sex) => {
		const g = crowdGeometry(THREE, sex === 'women', CROWD_MAX[sex], !!opts.church);
		geos.push(g);
		const m = new THREE.InstancedMesh(g, mat, CROWD_MAX[sex]);
		m.name = `crowd-${sex}`;
		// the per-instance morph weights live in a texture sized on the first setMorphAt by the count then: make it full size
		m.setMorphAt(0, { morphTargetInfluences: new Array<number>(MORPHS.length).fill(0) } as unknown as THREE_NS.Mesh);
		m.count = 0;
		m.frustumCulled = false;
		m.castShadow = false;
		m.receiveShadow = false;
		root.add(m);
		return m;
	});
	// soft shadows: one flat disc per person, stretched along the body when it kneels or bows
	const blobGeo = new THREE.CircleGeometry(1, 18).rotateX(-PI / 2);
	geos.push(blobGeo);
	const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
	const blobs = new THREE.InstancedMesh(blobGeo, blobMat, CROWD_MAX.men + CROWD_MAX.women);
	blobs.name = 'crowd-blobs';
	blobs.count = 0;
	blobs.frustumCulled = false;
	blobs.renderOrder = 1;
	root.add(blobs);

	const unit = (1.2 / 1.72) * CROWD_SCALE;
	/** a pose's footprint: the blob's centre ahead of the feet and its half length (kit metres) */
	const FOOT: Partial<Record<CrowdPose, [number, number]>> = { R: [0.12, 0.42], D: [0.25, 0.4], K: [0.35, 0.42], S: [0.55, 0.66], J: [0.22, 0.42], READ: [0.24, 0.42], CROSS: [0.12, 0.4], KP: [0.35, 0.42], SEAT: [0.0, 0.42] };
	let list: CrowdMember[] = [];
	/** per member: its mesh, its index there, the pose shown, and a blend from an old act */
	interface Slot { mesh: 0 | 1; i: number; b: number; pose: PoseAt; from: PoseAt | null; t0: number; dur: number }
	let slots: Slot[] = [];
	const weights = { morphTargetInfluences: new Array<number>(MORPHS.length).fill(0) };
	const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), scl = new THREE.Vector3(), yAx = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
	let moving = false;
	const weigh = (p: PoseAt, k: number) => {
		const [a, b, u] = p;
		const ia = MORPH_AT.get(a), ib = MORPH_AT.get(b);
		if (ia !== undefined) weights.morphTargetInfluences[ia] += (1 - u) * k;
		if (ib !== undefined) weights.morphTargetInfluences[ib] += u * k;
	};
	const footOf = (p: PoseAt): [number, number] => {
		const fa = FOOT[p[0]] ?? [0.05, 0.3], fb = FOOT[p[1]] ?? [0.05, 0.3];
		return [fa[0] + (fb[0] - fa[0]) * p[2], fa[1] + (fb[1] - fa[1]) * p[2]];
	};
	const write = (m: CrowdMember, s: Slot, t: number) => {
		const pose = crowdPose(m.act, t);
		s.pose = pose;
		weights.morphTargetInfluences.fill(0);
		let foot: [number, number];
		if (s.from && t < s.t0 + s.dur) {
			const f = smooth(Math.max(0, (t - s.t0) / s.dur));
			weigh(s.from, 1 - f);
			weigh(pose, f);
			const a = footOf(s.from), b = footOf(pose);
			foot = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
		} else {
			s.from = null;
			weigh(pose, 1);
			foot = footOf(pose);
		}
		meshes[s.mesh].setMorphAt(s.i, weights as unknown as THREE_NS.Mesh);
		// the shadow: under the body, ahead of the feet as it kneels
		const fx = Math.sin(m.yaw), fz = Math.cos(m.yaw);
		pos.set(m.x + fx * foot[0] * unit, (m.y ?? 0) + 0.011, m.z + fz * foot[0] * unit);
		q.setFromAxisAngle(yAx, m.yaw);
		scl.set(0.3 * unit * (m.women ? 1.05 : 1), 1, foot[1] * unit);
		m4.compose(pos, q, scl);
		blobs.setMatrixAt(s.b, m4);
	};
	const dynamic = (m: CrowdMember, s: Slot) => m.act.kind !== 'hold' || !!s.from;
	const crowd: Crowd = {
		root,
		set(next, t) {
			const n = [0, 0];
			slots = [];
			list = [];
			for (const m0 of next) {
				const k = m0.women ? 1 : 0;
				if (n[k] >= CROWD_MAX[k ? 'women' : 'men']) continue;
				const m = { ...m0 };
				list.push(m);
				const s: Slot = { mesh: k as 0 | 1, i: n[k]++, b: slots.length, pose: ['I', 'I', 0], from: null, t0: 0, dur: 0 };
				slots.push(s);
				pos.set(m.x, m.y ?? 0, m.z);
				q.setFromAxisAngle(yAx, m.yaw);
				scl.setScalar(1);
				m4.compose(pos, q, scl);
				const mesh = meshes[k];
				mesh.setMatrixAt(s.i, m4);
				const g = mesh.geometry;
				for (const [name, hex] of [['iCloth', m.cloth], ['iSkin', m.skin], ['iCap', m.cap]] as const) {
					col.set(hex);
					(g.getAttribute(name) as THREE_NS.InstancedBufferAttribute).setXYZ(s.i, col.r, col.g, col.b);
				}
			}
			meshes.forEach((mesh, k) => {
				mesh.count = n[k];
				mesh.instanceMatrix.needsUpdate = true;
				for (const name of ['iCloth', 'iSkin', 'iCap']) mesh.geometry.getAttribute(name).needsUpdate = true;
			});
			blobs.count = slots.length;
			list.forEach((m, i) => write(m, slots[i], t));
			for (const mesh of meshes) if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
			blobs.instanceMatrix.needsUpdate = true;
			moving = true;
		},
		acts(pick, t, blend = 0.7) {
			list.forEach((m, i) => {
				const a = pick(m, i);
				if (!a) return;
				const s = slots[i];
				s.from = blend > 0 ? crowdPose(m.act, t) : null;
				s.t0 = t;
				s.dur = blend;
				m.act = a;
			});
			moving = true;
		},
		tick(t) {
			let any = false;
			list.forEach((m, i) => {
				const s = slots[i];
				if (!moving && !dynamic(m, s)) return;
				write(m, s, t);
				any = true;
			});
			moving = false;
			if (any) {
				for (const mesh of meshes) if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
				blobs.instanceMatrix.needsUpdate = true;
			}
			return any;
		},
		animates: () => moving || list.some((m, i) => dynamic(m, slots[i])),
		members: () => list,
		poseOf: (i) => slots[i]?.pose ?? null,
		stats() {
			let tris = 0, calls = 0;
			for (const m of [...meshes, blobs]) {
				if (!m.count) continue;
				calls++;
				tris += ((m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3) * m.count;
			}
			return { calls, tris: Math.round(tris), members: list.length };
		},
		dispose() {
			root.removeFromParent();
			for (const m of meshes) m.dispose();
			blobs.dispose();
			for (const g of geos) g.dispose();
			mat.dispose();
			blobMat.dispose();
		}
	};
	return crowd;
}

// ---------------------------------------------------------------- who is in the hall (pure: venue-rules checks it)

const SKINS = ['#b97a4b', '#8d5524', '#6b3f1d', '#4a2a14', '#8d5524', '#6b3f1d', '#3b2314', '#a8693c'];
/** Jumu'ah whites and creams, then the colours men wear to the mosque; caps mostly white */
const MOSQUE_MEN = { cloth: ['#f8fafc', '#f3efe4', '#f8fafc', '#e7e5e4', '#dbeafe', '#d1fae5', '#f3efe4', '#9ca3af', '#1e3a8a', '#7c2d12', '#0f766e', '#a8a29e', '#fef3c7', '#cbd5e1'], cap: ['#f8fafc', '#f8fafc', '#f3efe4', '#111827', '#7f1d1d', '#0f766e', '#c9a227', '#1e3a8a'] };
const MOSQUE_WOMEN = { cloth: ['#111827', '#1e1b4b', '#3f1d38', '#14532d', '#78350f', '#1f2937', '#4c1d95', '#7f1d1d', '#0f766e', '#d6c7a1', '#334155'], cap: ['#111827', '#f5f5f4', '#7c2d12', '#1e3a8a', '#9d174d', '#d6c7a1', '#065f46', '#111827'] };
const CHURCH_MEN = { cloth: ['#1f2937', '#111827', '#1e3a8a', '#f8fafc', '#374151', '#7c2d12', '#0f766e', '#ca8a04', '#6b7280', '#f3efe4'], cap: ['#111827'] };
const CHURCH_WOMEN = { cloth: ['#be185d', '#7c3aed', '#ea580c', '#16a34a', '#0ea5e9', '#ca8a04', '#dc2626', '#0f766e', '#f472b6', '#1d4ed8'], cap: ['#ca8a04', '#be185d', '#7c3aed', '#f59e0b', '#16a34a', '#f8fafc', '#dc2626'] };
/** the imam: white kaftan and cap */
const IMAM = { cloth: '#f3efe4', skin: '#6b3f1d', cap: '#f8fafc' };

/** who is in the hall and what each one does; the key changes when the hall moves on (the stage blends to the new acts) */
export interface HallScene {
	key: string;
	members: CrowdMember[];
	/** the mosque's imam: where he is and what he does (a kit figure follows it, else a member tagged 'imam' does) */
	imam?: { at: 'front' | 'pulpit' | 'rest'; act: CrowdAct };
	/** the church's preacher at the pulpit (the sermon, the vigil) */
	preacher?: { act: CrowdAct };
}
/**
 * The congregation for a mode (pure). `clock` turns a wall time (ms) into the hall's clock (s); `free` are the places
 * the crowd leaves empty (yours); `max` caps the count (the low tier). Who sits where is seeded by the mode, so the
 * same people stay in their places while the hall moves from the khutbah to the prayer.
 */
export function hallScene(hall: HallInfo, mode: HallMode, o: { now: number; clock: (ms: number) => number; seed: number; free: ReadonlySet<number>; max: number }): HallScene {
	const mosque = hall.kind === 'mosque';
	// the session's draw (who is here this hour, this prayer) and each place's own person (the same clothes all prayer long)
	const salt = mode.kind === 'quiet' ? Math.floor(o.now / 3_600_000) : 'start' in mode ? Math.floor(mode.start / 60_000) : 0;
	const r = rng(((o.seed * 2654435761) ^ salt) >>> 0);
	const u = (i: number, k: number) => rng(((o.seed * 31 + salt) * 7919 + i * 104729 + k * 15485863) >>> 0)();
	const members: CrowdMember[] = [];
	const person = (i: number, act: CrowdAct, women = hall.places[i].section === 'women'): CrowdMember => {
		const p = hall.places[i];
		const pal = mosque ? (women ? MOSQUE_WOMEN : MOSQUE_MEN) : women ? CHURCH_WOMEN : CHURCH_MEN;
		const of = <T,>(a: readonly T[], k: number) => a[Math.floor(u(i, k) * a.length) % a.length];
		const cloth = of(pal.cloth, 1);
		// a woman's hijab: often the abaya's own colour
		const cap = women && mosque && u(i, 2) < 0.4 ? cloth : of(pal.cap, 3);
		return { x: p.x, z: p.z, yaw: p.yaw, ...(p.y ? { y: p.y } : {}), women, cloth, skin: of(SKINS, 4), cap, act, tag: `p:${i}` };
	};
	/** the places of a section and row, from the middle outward (rows fill from behind the imam) */
	const rowOf = (section: HallSection, row: number) => {
		const ps = hall.places.map((p, i) => ({ p, i })).filter((x) => x.p.section === section && x.p.row === row && !o.free.has(x.i));
		const mid = ps.reduce((a, x) => a + x.p.x, 0) / Math.max(1, ps.length);
		return ps.sort((a, b) => Math.abs(a.p.x - mid) - Math.abs(b.p.x - mid) || a.p.x - b.p.x).map((x) => x.i);
	};
	const rowsOf = (section: HallSection) => [...new Set(hall.places.filter((p) => p.section === section).map((p) => p.row))].sort((a, b) => a - b);
	const add = (i: number, act: CrowdAct) => members.push(person(i, act));
	const T = (ms: number) => o.clock(ms);
	let key: string = mode.kind;
	let imam: HallScene['imam'];
	let preacher: HallScene['preacher'];
	if (mosque) {
		if (mode.kind === 'jumuah') {
			key = `jumuah:${mode.phase}`;
			const pray: CrowdAct = { kind: 'salah', t0: T(mode.prayerAt), rakahs: 2, cycle: 30, before: 'J' };
			if (mode.phase === 'after') {
				// the hall empties: 80 % at 14:00 down to 25 % at 14:30; the sunnah, dhikr, reading
				const f = 0.8 - 0.55 * Math.min(1, Math.max(0, (o.now - mode.afterAt) / Math.max(1, mode.end - mode.afterAt)));
				for (const sec of ['men', 'women'] as const) for (const row of rowsOf(sec)) for (const i of rowOf(sec, row)) {
					if (u(i, 5) > f) continue;
					const w = u(i, 6);
					add(i, w < 0.35 ? { kind: 'salah', t0: T(mode.afterAt) + u(i, 7) * 30, rakahs: 2, cycle: 32, before: 'J' } : { kind: 'hold', pose: w < 0.65 ? 'J' : w < 0.85 ? 'READ' : 'CROSS' });
				}
				imam = { at: 'rest', act: { kind: 'hold', pose: 'READ' } };
			} else {
				// the hall full: the khutbah sitting, then the two rak'ahs in step with the imam
				for (const row of rowsOf('men')) for (const i of rowOf('men', row)) add(i, mode.phase === 'khutbah' ? { kind: 'hold', pose: u(i, 6) < 0.6 ? 'CROSS' : 'J' } : pray);
				for (const row of rowsOf('women')) for (const i of rowOf('women', row)) if (u(i, 5) < 0.85) add(i, mode.phase === 'khutbah' ? { kind: 'hold', pose: u(i, 6) < 0.5 ? 'CROSS' : 'J' } : pray);
				imam = mode.phase === 'khutbah' ? { at: 'pulpit', act: { kind: 'hold', pose: 'TALK' } } : { at: 'front', act: pray };
			}
		} else if (mode.kind === 'jamaah') {
			key = `jamaah:${mode.prayer}`;
			const pray: CrowdAct = { kind: 'salah', t0: T(mode.start), rakahs: mode.rakahs, cycle: mode.rakahs * RAKAH_S + 10, before: 'I' };
			const counts = [10 + Math.floor(r() * 7), 4 + Math.floor(r() * 7)];
			counts.forEach((n, row) => rowOf('men', row).slice(0, n).forEach((i) => add(i, pray)));
			rowOf('women', 0).slice(0, 3 + Math.floor(r() * 5)).forEach((i) => add(i, pray));
			imam = { at: 'front', act: pray };
		} else {
			// between the prayers: a few praying on their own, one reading the Qur'an, one sitting in dhikr
			const men = rowsOf('men').flatMap((row) => rowOf('men', row));
			const women = rowsOf('women').flatMap((row) => rowOf('women', row));
			const take = (list: number[]) => list.splice(Math.floor(r() * list.length), 1)[0];
			const t0 = T(o.now);
			if (men.length) add(take(men), { kind: 'salah', t0: t0 - r() * 30, rakahs: 2, cycle: 34, before: 'J' });
			if (men.length) add(take(men), { kind: 'hold', pose: 'READ' });
			if (men.length && r() < 0.7) add(take(men), { kind: 'hold', pose: r() < 0.5 ? 'CROSS' : 'J' });
			if (men.length && r() < 0.5) add(take(men), { kind: 'salah', t0: t0 - r() * 30, rakahs: 2, cycle: 30, before: 'J' });
			if (women.length) add(take(women), r() < 0.5 ? { kind: 'salah', t0: t0 - r() * 30, rakahs: 2, cycle: 32, before: 'J' } : { kind: 'hold', pose: 'READ' });
			if (women.length && r() < 0.5) add(take(women), { kind: 'hold', pose: 'READ' });
			imam = { at: 'rest', act: { kind: 'hold', pose: 'READ' } };
		}
		// the imam as a mannequin (the stage drops him when a kit figure plays him)
		const im = imam!;
		const spot = hall[im.at];
		members.unshift({ x: spot.x, z: spot.z, yaw: spot.yaw, ...(spot.y ? { y: spot.y } : {}), cloth: IMAM.cloth, skin: IMAM.skin, cap: IMAM.cap, act: im.act, tag: 'imam' });
	} else {
		const pent = hall.kind === 'pentecostal';
		const pews = rowsOf('all').flatMap((row) => rowOf('all', row));
		const fill = mode.kind === 'service' ? 0.85 : mode.kind === 'vigil' ? 0.5 : mode.kind === 'midweek' ? 0.35 : 0;
		const t0 = 'start' in mode ? T(mode.start) : T(o.now);
		// the service: praise and worship standing for a minute, then the sermon sitting, in turns
		const sermon = mode.kind === 'service' && Math.floor((o.now - mode.start) / 60_000) % 2 === 1;
		if (mode.kind === 'service') key = `service:${sermon ? 'sermon' : 'praise'}`;
		const praise = (): CrowdAct => ({ kind: 'praise', t0: t0 + r() * 0.8, period: 3.6 + r() * 0.8 });
		if (fill) {
			for (const i of pews) {
				if (u(i, 5) > fill) continue;
				const w = u(i, 6);
				const act: CrowdAct =
					mode.kind === 'service' ? (sermon ? { kind: 'hold', pose: 'SEAT' } : pent || w < 0.4 ? praise() : { kind: 'hold', pose: 'Q' })
						: mode.kind === 'vigil' ? (w < 0.6 ? { kind: 'hold', pose: 'KP' } : praise())
							: { kind: 'hold', pose: w < 0.8 ? 'SEAT' : 'KP' };
				members.push(person(i, act, u(i, 8) < 0.55));
			}
			hall.places.forEach((p, i) => {
				if (p.section === 'choir') members.push(person(i, mode.kind === 'service' && !sermon ? (pent ? praise() : { kind: 'hold', pose: 'Q' }) : pent ? { kind: 'hold', pose: 'I' } : { kind: 'hold', pose: 'SEAT' }, u(i, 8) < 0.6));
				if (p.section === 'band') members.push(person(i, { kind: 'hold', pose: p.col === 1 ? 'SEAT' : 'I' }, false));
			});
			if (sermon || mode.kind === 'vigil' || mode.kind === 'midweek') preacher = { act: { kind: 'hold', pose: 'TALK' } };
		} else {
			// a quiet church: a few people praying in the pews
			const n = 2 + Math.floor(r() * 3);
			for (let k = 0; k < n && pews.length; k++) { const i = pews.splice(Math.floor(r() * pews.length), 1)[0]; members.push(person(i, { kind: 'hold', pose: u(i, 6) < 0.5 ? 'SEAT' : 'KP' }, u(i, 8) < 0.6)); }
		}
		if (preacher) {
			const sp = hall.pulpit;
			members.unshift({ x: sp.x, z: sp.z, yaw: sp.yaw, y: sp.y, cloth: hall.kind === 'parish' ? '#f8fafc' : '#1d2433', skin: '#6b3f1d', cap: '#111827', act: preacher.act, tag: 'preacher' });
		}
	}
	// the low tier's cap: the leaders, then the men's and the women's rows in their share (front rows first)
	let kept = members;
	if (members.length > o.max) {
		const lead = members.filter((m) => !m.tag?.startsWith('p:'));
		const rest = members.filter((m) => m.tag?.startsWith('p:'));
		const w = rest.filter((m) => m.women), mn = rest.filter((m) => !m.women);
		const room = Math.max(0, o.max - lead.length);
		const nw = Math.min(w.length, Math.round((room * w.length) / Math.max(1, rest.length)));
		kept = [...lead, ...mn.slice(0, room - nw), ...w.slice(0, nw)];
	}
	return { key, members: kept, ...(imam ? { imam } : {}), ...(preacher ? { preacher } : {}) };
}

// ---------------------------------------------------------------- build

const NIGHT_WIN = 0x1e3a8a, DAY_WIN = 0xbfe3ff;

/**
 * Builds a venue into its own scene. `def` comes from interiors.ts (INTERIORS). Shared caches stay
 * (piece templates, toon materials, floor painters); everything this venue makes itself is freed by
 * dispose().
 */
export function buildVenue(THREE: Three, def: InteriorDef & { city: City; place: string; sign: string }, opts: VenueBuildOpts = {}): VenueHandle {
	const tier = opts.tier ?? 'high';
	const lod = tier === 'low' ? 'low' : 'high';
	const [W, D] = TEMPLATE_SIZE[def.template];
	const hw = W / 2, hd = D / 2;
	const open = OPEN.has(def.variant);
	const base = PAL[def.variant];
	// a mosque abroad (hm M) has its own building's walls (stone, paint), not the city's wash
	const hallLook = def.variant === 'mosque' && def.hall ? MOSQUE_LOOKS[def.hall] : null;
	const pal: Pal = hallLook ? { ...base, wall: hallLook.wall, trim: hallLook.trim } : { ...base, wall: mul(base.wall, WASH[def.city]) };
	// a lot's dressing (city-alive §6.2): the shell's paint and accent, and the whole layout mirrored left to right. The
	// props recipe keeps `pal` (its cache key has no lot in it); a hall is never mirrored (the minbar's side is the rule)
	const dress = opts.dress ?? def.dress;
	const mirror = !!dress?.mirror && def.template !== 'worship';
	const mx = mirror ? -1 : 1;
	const shell: Pal = dress ? { ...pal, wall: hallLook ? pal.wall : mul(dress.wall, WASH[def.city]), accent: dress.accent } : pal;
	const L = layoutOf(def.template, def.variant, W, D, def.flavour, def.style, def.hall, def.trade);
	if (L.hall?.kind === 'mosque') {
		const b = mosqueBearing(def.city, def.place);
		if (b !== null) { L.hall.bearing = b; L.hall.mapYaw = (-b * PI) / 180; }
	}
	const scene = new THREE.Scene();
	scene.name = `venue:${def.place}`;
	const root = new THREE.Group();
	root.name = 'venue';
	// mirrored: everything under the root (floor, walls, props, slots' marks) flips; signs flip back so they read
	if (mirror) root.scale.x = -1;
	scene.add(root);
	const geos: THREE_NS.BufferGeometry[] = [];
	const mats: THREE_NS.Material[] = [];
	const texs: THREE_NS.Texture[] = [];
	const own = <T extends THREE_NS.BufferGeometry>(g: T) => (geos.push(g), g);
	const ownM = <T extends THREE_NS.Material>(m: T) => (mats.push(m), m);

	// ------------------------------------------------------------ floor
	const painted = L.floor ? L.floor(THREE, W, D) : null;
	const ftex = painted ?? (L.floor ? null : paintFloor(THREE, base.pattern, base.floor));
	const fgeo = own(new THREE.PlaneGeometry(W, D).rotateX(-PI / 2));
	if (ftex && !painted) {
		const uv = fgeo.getAttribute('uv') as THREE_NS.BufferAttribute;
		for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (W / 2.5), uv.getY(i) * (D / 2.5));
	}
	const floorMat = ownM(new THREE.MeshToonMaterial({ color: ftex ? 0xffffff : new THREE.Color(base.floor), map: ftex }));
	const floor = new THREE.Mesh(fgeo, floorMat);
	floor.name = 'floor';
	floor.receiveShadow = true;
	root.add(floor);
	// open air: the ground runs on past the edges
	if (open) {
		const skirt = new THREE.Mesh(own(new THREE.PlaneGeometry(W + 30, D + 30).rotateX(-PI / 2).translate(0, -0.01, 0)), ownM(new THREE.MeshToonMaterial({ color: new THREE.Color(shade(base.floor, 0.85)) })));
		skirt.name = 'ground';
		skirt.receiveShadow = true;
		root.add(skirt);
	}

	// ------------------------------------------------------------ walls (indoor): full and stub per side
	const WALL_H = 3.0, STUB = 0.3, T = 0.15;
	const wallMat = ownM(new THREE.MeshToonMaterial({ color: new THREE.Color(shell.wall) }));
	/** a lot's painted frieze round the top of the walls, in its accent (above the signs and the windows; a hall has its own; the low tier saves the draw calls) */
	const bandMat = dress && !open && def.template !== 'worship' && tier === 'high' ? ownM(new THREE.MeshToonMaterial({ color: new THREE.Color(dress.accent) })) : null;
	const trimMat = ownM(new THREE.MeshToonMaterial({ color: new THREE.Color(pal.trim) }));
	const winMat = ownM(new THREE.MeshBasicMaterial({ color: opts.night ? NIGHT_WIN : DAY_WIN }));
	/** per side (0 N, 1 E, 2 S, 3 W): the full wall group and the stub group */
	const sides: { full: THREE_NS.Group; stub: THREE_NS.Group }[] = [];
	if (!open) {
		const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE_NS.Material) => {
			const mesh = new THREE.Mesh(own(new THREE.BoxGeometry(w, h, d)), m);
			mesh.position.set(x, y + h / 2, z);
			mesh.castShadow = tier === 'high';
			mesh.receiveShadow = true;
			return mesh;
		};
		const segs = (side: number): [number, number][] => {
			// the wall's runs along its length (the south wall leaves the door gap)
			const len = side % 2 ? D : W;
			if (side === 2) return [[-hw - T, L.doorX - 0.7], [L.doorX + 0.7, hw + T]];
			return [[-len / 2 - T, len / 2 + T]];
		};
		for (let s = 0; s < 4; s++) {
			const full = new THREE.Group(), stub = new THREE.Group();
			full.name = `wall${s}`;
			stub.name = `stub${s}`;
			for (const [a, b] of segs(s)) {
				const l = b - a, c = (a + b) / 2;
				const at = (h: number, m: THREE_NS.Material) => (s % 2 ? box(T, h, l, s === 1 ? hw + T / 2 : -hw - T / 2, 0, c, m) : box(l, h, T, c, 0, s === 2 ? hd + T / 2 : -hd - T / 2, m));
				full.add(at(WALL_H, wallMat));
				const sk = at(0.1, trimMat);
				sk.scale.set(s % 2 ? 1.2 : 1, 1, s % 2 ? 1 : 1.2);
				full.add(sk);
				if (bandMat) {
					// the frieze stands proud of the wall's inside face, under the ceiling line (signs top out at 2.78 m)
					const band = at(0.15, bandMat);
					band.position.y = 2.8 + 0.075;
					band.scale.set(s % 2 ? 1.3 : 1, 1, s % 2 ? 1 : 1.3);
					band.castShadow = false;
					full.add(band);
				}
				stub.add(at(STUB, wallMat));
			}
			// windows on the back walls: one merged set of quads per wall
			const list = s === 0 ? (L.windows?.north ?? []) : s === 3 ? (L.windows?.west ?? []) : [];
			if (list.length) {
				const ww = L.windows?.w ?? 1.2, wh = L.windows?.h ?? 1.3, wy = L.windows?.y ?? 1.0;
				const parts: THREE_NS.BufferGeometry[] = [];
				for (const c of list) {
					const g = new THREE.PlaneGeometry(ww, wh);
					if (s === 3) g.rotateY(PI / 2).translate(-hw + 0.005, wy + wh / 2, c);
					else g.translate(c, wy + wh / 2, -hd + 0.005);
					parts.push(g);
				}
				const merged = mergeQuads(THREE, parts);
				const wm = new THREE.Mesh(own(merged), winMat);
				wm.name = 'windows';
				full.add(wm);
			}
			sides.push({ full, stub });
			root.add(full, stub);
		}
	}

	// ------------------------------------------------------------ props (one cached recipe)
	const ck = `venue|${def.template}|${def.variant}|${def.city}|${def.flavour ?? ''}|${def.style ?? ''}|${def.hall ?? ''}${def.trade ? `|${def.trade}` : ''}`;
	const recipe: Recipe = ({ k, three }) => L.props(k, three, pal, W, D);
	const props = buildRecipe(THREE, ck, recipe, { W, D, H: 3 }, { lod });
	props.name = 'props';
	setRunning(props, true);
	props.traverse((o) => {
		const m = o as THREE_NS.Mesh;
		if (!m.isMesh) return;
		// lamps, screens and lit glass cast no shadow (a chandelier's ring drew a dark ring on the carpet)
		const lit = (Array.isArray(m.material) ? m.material : [m.material]).every((x) => x.type === 'MeshBasicMaterial');
		m.castShadow = tier === 'high' && m.castShadow && !lit;
		m.receiveShadow = true;
	});
	root.add(props);
	// the moving parts (WORK-SPEC §2.6): their own named objects so a routine can move or hide them
	const movers: THREE_NS.Group[] = [];
	for (const m of MOVERS[def.variant] ?? []) {
		const g = buildRecipe(THREE, `mover|${m.name}`, ({ k }) => m.build(k), { W: 4, D: 2, H: 2 }, { lod });
		g.name = `mover:${m.name}`;
		g.userData.mover = m.name;
		g.position.set(...m.at(W, D));
		g.traverse((o) => {
			const mesh = o as THREE_NS.Mesh;
			if (mesh.isMesh) { mesh.castShadow = tier === 'high' && m.name === 'boat'; mesh.receiveShadow = true; }
		});
		root.add(g);
		movers.push(g);
	}

	// ------------------------------------------------------------ the sign
	const signTex = paintSign(THREE, def.sign, shell.accent);
	if (signTex) texs.push(signTex);
	const signMat = ownM(new THREE.MeshBasicMaterial({ color: signTex ? 0xffffff : new THREE.Color(shell.accent), map: signTex }));
	const sw = L.sign?.w ?? 2.6;
	const signGeo = own(new THREE.PlaneGeometry(sw, sw / 4));
	const signs: THREE_NS.Mesh[] = [];
	const addSign = (x: number, y: number, z: number, ry: number, parent: THREE_NS.Object3D) => {
		const m = new THREE.Mesh(signGeo, signMat);
		m.position.set(x, y, z);
		m.rotation.y = ry;
		// under a mirrored root the board flips back, so its words read left to right
		if (mirror) m.scale.x = -1;
		m.name = 'sign';
		parent.add(m);
		signs.push(m);
	};
	if (L.sign) {
		// a sign board on posts over the yard's back edge
		const post = own(new THREE.CylinderGeometry(0.05, 0.05, L.sign.y + 0.2, 6));
		for (const sx of [-1, 1]) {
			const p = new THREE.Mesh(post, trimMat);
			p.position.set(L.sign.x + sx * (sw / 2 - 0.1), (L.sign.y + 0.2) / 2, L.sign.z - 0.05);
			root.add(p);
		}
		addSign(L.sign.x, L.sign.y + 0.2, L.sign.z, L.sign.ry, root);
	} else if (open) {
		addSign(0, 2.8, -hd + 0.06, 0, root);
		const post = own(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6));
		for (const sx of [-1, 1]) { const p = new THREE.Mesh(post, trimMat); p.position.set(sx * (sw / 2 - 0.1), 1.4, -hd); root.add(p); }
	} else {
		// on the north wall (or where the layout says), and a copy on the south wall for the views from the other side
		if (L.signAt) addSign(L.signAt.x, L.signAt.y, L.signAt.z, L.signAt.ry, sides[L.signAt.side].full);
		else addSign(0, 2.45, -hd + 0.01, 0, sides[0].full);
		addSign(-hw + 2.2, 2.45, hd - 0.01, PI, sides[2].full);
	}

	// ------------------------------------------------------------ yard door labels: small boards over the doors
	const labelTex: THREE_NS.CanvasTexture[] = [];
	const doorSlots = L.slots.filter((s) => s.name === 'door');
	for (const [iStr, text] of Object.entries(opts.doors ?? {})) {
		const i = Number(iStr);
		const sd = doorSlots[i];
		if (!sd || typeof document === 'undefined') continue;
		const t = paintSign(THREE, text.toUpperCase(), pal.trim);
		if (!t) continue;
		labelTex.push(t);
		texs.push(t);
		const m = new THREE.Mesh(own(new THREE.PlaneGeometry(1.4, 0.35)), ownM(new THREE.MeshBasicMaterial({ map: t })));
		const back = sd.yaw === N ? [sd.x, sd.z - 0.62] : [sd.x - 0.62, sd.z];
		m.position.set(back[0], 2.55, back[1]);
		m.rotation.y = sd.yaw === N ? 0 : PI / 2;
		if (mirror) m.scale.x = -1;
		m.name = 'doorLabel';
		root.add(m);
	}

	// ------------------------------------------------------------ a shut lot: a CLOSED board on a post by the way in
	// (outside the edge of an open-air place; just inside the door of a room, beside the path in, so it stands on the
	// floor in every view: a board over the doorway floated where the front wall drops to a stub)
	if (opts.closed) {
		const t = paintSign(THREE, 'CLOSED', '#b91c1c');
		if (t) texs.push(t);
		const bx = open ? L.doorX : L.doorX - 0.85, bz = open ? hd + 0.04 : hd - 0.4, by = open ? 1.5 : 1.2;
		const board = new THREE.Mesh(own(new THREE.PlaneGeometry(1.3, 0.34)), ownM(new THREE.MeshBasicMaterial({ color: t ? 0xffffff : 0xb91c1c, map: t })));
		board.position.set(bx, by, bz);
		if (mirror) board.scale.x = -1;
		board.name = 'closed';
		root.add(board);
		const post = new THREE.Mesh(own(new THREE.CylinderGeometry(0.04, 0.04, by, 6)), trimMat);
		post.position.set(bx, by / 2, bz - 0.02);
		root.add(post);
	}

	// ------------------------------------------------------------ light
	const hemi = new THREE.HemisphereLight(0xffffff, 0xcdbf9e, 1.0);
	scene.add(hemi);
	const sun = new THREE.DirectionalLight(0xfffaf0, 1.4);
	sun.position.set(6, 12, 8);
	sun.target.position.set(0, 0, 0);
	scene.add(sun, sun.target);
	if (tier === 'high') {
		sun.castShadow = true;
		sun.shadow.mapSize.set(1024, 1024);
		const c = sun.shadow.camera;
		c.left = -hw - 1; c.right = hw + 1; c.top = hd + 1; c.bottom = -hd - 1; c.near = 1; c.far = 40;
		sun.shadow.bias = -0.0006;
		sun.shadow.normalBias = 0.02;
	}
	const points: THREE_NS.PointLight[] = [];
	if (tier === 'high') {
		for (const [x, z] of [[-hw / 2, -0.5], [hw / 2, 1.0]] as const) {
			const pl = new THREE.PointLight(0xffd29a, 0, 9, 1.6);
			pl.position.set(x * mx, 2.6, z);
			scene.add(pl);
			points.push(pl);
		}
	}
	let night = !!opts.night;
	/** NEPA's light level (setPower): multiplies whatever setNight set */
	let power = 1;
	/**
	 * Night must stay readable (an exposure floor): indoors the lamps are on, so the room is lit warm,
	 * a little lower than by day; open air gets dusk (a blue sky, warm street light), never murk.
	 * The toon ramp turns anything under about half the day's light into its dark band, so the sum of
	 * hemisphere and key never drops below ~1.35 (day 2.4); the low tier has no point lights and gets
	 * a brighter hemisphere instead.
	 */
	const setNight = (n: boolean) => {
		night = n;
		const lowBoost = points.length ? 0 : 0.2;
		hemi.intensity = n ? (open ? 0.95 : 1.0) + lowBoost : 1.0;
		hemi.color.set(n ? (open ? 0xc9d4ff : 0xfff0dc) : 0xffffff);
		hemi.groundColor.set(n ? (open ? 0x8a7a66 : 0xb9a37f) : 0xcdbf9e);
		sun.intensity = n ? (open ? 0.55 : 0.7) : 1.4;
		sun.color.set(n ? (open ? 0xffd9a8 : 0xffe4c2) : 0xfffaf0);
		winMat.color.setHex(n ? NIGHT_WIN : DAY_WIN);
		for (const p of points) p.intensity = n ? 2.2 : 0;
		scene.background = open ? new THREE.Color(n ? 0x2a3a66 : 0x9fd3f5) : null;
		if (power !== 1) {
			hemi.intensity *= power;
			sun.intensity *= power;
			for (const p of points) p.intensity *= power;
		}
	};
	const setPower = (level: number) => {
		const l = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 1));
		if (l === power) return;
		power = l;
		// the fans stop when the grid goes (tickPiece spins only powered pieces); the lights follow the level
		props.userData.powered = l >= 1;
		setNight(night);
	};
	setNight(night);

	// ------------------------------------------------------------ slots
	const counts = slotsOf(def.template, def.variant);
	const seen = new Map<SlotName, number>();
	const slots: VenueSlot[] = [];
	for (const s of L.slots) {
		const i = seen.get(s.name) ?? 0;
		if (i >= (counts[s.name] ?? 0)) continue;
		seen.set(s.name, i + 1);
		const lbl = s.name === 'door' ? opts.doors?.[i] : undefined;
		// mirrored: x and the facing flip (yaw 0 is +z, so a turn to the east becomes a turn to the west); -0 stays 0
		const fx = (x: number) => (mirror ? -x || 0 : x), fy = (y: number) => (mirror ? -y || 0 : y);
		slots.push({ name: s.name, i, x: fx(s.x), z: s.z, yaw: fy(s.yaw), ax: fx(s.ax ?? s.x), az: s.az ?? s.z, ...(s.seat !== undefined ? { seat: s.seat } : {}), ...(s.floor ? { floor: s.floor } : {}), ...(lbl ? { label: lbl } : {}), ...(s.work ? { work: { x: fx(s.work.x), z: s.work.z } } : {}), ...(s.ride ? { ride: { ...s.ride, x: fx(s.ride.x), yaw: fy(s.ride.yaw) } } : {}), ...(s.section ? { section: s.section } : {}), ...(s.place !== undefined ? { place: s.place } : {}) });
	}

	// ------------------------------------------------------------ rings: one instanced ring per spot
	const MAX_RINGS = 24;
	const ringGeo = own(new THREE.RingGeometry(0.34, 0.45, 32).rotateX(-PI / 2));
	const ringMat = ownM(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
	const rings = new THREE.InstancedMesh(ringGeo, ringMat, MAX_RINGS);
	rings.count = 0;
	rings.frustumCulled = false;
	rings.renderOrder = 2;
	rings.name = 'rings';
	root.add(rings);
	const ringAt: { x: number; z: number; off: boolean }[] = [];
	const m4 = new THREE.Matrix4();
	const q0 = new THREE.Quaternion();
	const v3 = new THREE.Vector3();
	const s3 = new THREE.Vector3();
	const col = new THREE.Color();
	const placeRings = (k: number) => {
		for (let i = 0; i < rings.count; i++) {
			const r = ringAt[i];
			const s = r.off ? 1 : k;
			m4.compose(v3.set(r.x, 0.02, r.z), q0, s3.set(s, 1, s));
			rings.setMatrixAt(i, m4);
		}
		rings.instanceMatrix.needsUpdate = true;
	};

	// ------------------------------------------------------------ the walkable floor
	const inset = 0.35;
	const blocked = (L.blocked ?? []).map(([x0, z0, x1, z1]) => (mirror ? [-x1, z0, -x0, z1] : [x0, z0, x1, z1]) as [number, number, number, number]);
	const free = (x: number, z: number) => {
		if (x < -hw + inset || x > hw - inset || z < -hd + inset || z > hd - inset) return false;
		for (const [x0, z0, x1, z1] of blocked) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return false;
		return true;
	};

	// ------------------------------------------------------------ handle
	const bounds = new THREE.Box3(new THREE.Vector3(-hw - 0.2, 0, -hd - 0.2), new THREE.Vector3(hw + 0.2, open ? 2.2 : WALL_H, hd + 0.2));
	let yaw = 0;
	const setYaw = (i: number) => {
		yaw = ((i % 4) + 4) % 4;
		const [cx, cz] = CAM_DIRS[yaw];
		// each side's outward normal in the world (a mirrored root puts the east wall in the west)
		const NRM: [number, number][] = [[0, -1], [mx, 0], [0, 1], [-mx, 0]];
		sides.forEach((sd, s) => {
			// a wall whose outside faces the camera drops to a stub
			const front = NRM[s][0] * cx + NRM[s][1] * cz > 0;
			sd.full.visible = !front;
			sd.stub.visible = front;
		});
	};
	const view0 = mirror ? 1 : 0;
	setYaw(view0);
	const animated = props.children.some((c) => c.userData.anim);
	let occluders: THREE_NS.Mesh[] | null = null;
	let caster: THREE_NS.Raycaster | null = null;
	const handle: VenueHandle = {
		scene,
		root,
		bounds,
		size: [W, D],
		slots,
		slot: (name, i = 0) => slots.find((s) => s.name === name && s.i === i) ?? slots.find((s) => s.name === name) ?? null,
		entry: { from: [L.doorX * mx, hd + 0.9], to: [L.doorX * mx, hd - 1.0] },
		free,
		clamp(x, z) {
			let cx = Math.max(-hw + inset, Math.min(hw - inset, x));
			let cz = Math.max(-hd + inset, Math.min(hd - inset, z));
			for (const [x0, z0, x1, z1] of blocked) {
				if (cx >= x0 && cx <= x1 && cz >= z0 && cz <= z1) {
					// out by the nearest edge
					const d = [cx - x0, x1 - cx, cz - z0, z1 - cz];
					const k = d.indexOf(Math.min(...d));
					if (k === 0) cx = x0 - 0.05; else if (k === 1) cx = x1 + 0.05; else if (k === 2) cz = z0 - 0.05; else cz = z1 + 0.05;
				}
			}
			return [cx, cz];
		},
		setRings(list) {
			const n = Math.min(MAX_RINGS, list.length);
			ringAt.length = 0;
			for (let i = 0; i < n; i++) {
				const r = list[i];
				// (the rings sit under the root: a mirrored root flips them, so they are given its own x)
				ringAt.push({ x: r.x * mx, z: r.z, off: !!r.off });
				rings.setColorAt(i, col.set(r.off ? '#9ca3af' : r.color));
			}
			rings.count = n;
			if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
			placeRings(1);
		},
		setNight,
		setPower,
		setYaw,
		tick(t, still = false) {
			if (rings.count) placeRings(still ? 1 : 1 + 0.05 * Math.sin((t * TWO_PI) / 1.6));
			if (animated) {
				tickPiece(props, t);
				tickScreens(THREE, t);
			}
		},
		animates: () => rings.count > 0 || animated,
		stats() {
			const s = sceneStats(root);
			const t = new Set<THREE_NS.Texture>();
			root.traverseVisible((o) => {
				const m = o as THREE_NS.Mesh;
				if (!m.isMesh) return;
				for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
					const r = mat as unknown as Record<string, THREE_NS.Texture | null | undefined>;
					for (const key of ['map', 'gradientMap', 'alphaMap']) if (r[key]?.isTexture) t.add(r[key]!);
				}
			});
			return { calls: s.calls, tris: s.tris, textures: t.size };
		},
		blocked(x, z, seat, view, floor = 0) {
			if (!occluders) {
				const list: THREE_NS.Mesh[] = [];
				props.traverse((o) => {
					const m = o as THREE_NS.Mesh;
					if (!m.isMesh) return;
					const ms = Array.isArray(m.material) ? m.material : [m.material];
					if (ms.every((mt) => mt.transparent && mt.opacity < 0.9)) return;
					list.push(m);
				});
				root.updateMatrixWorld(true);
				occluders = list;
			}
			const occ = occluders;
			const [cx, cz] = CAM_DIRS[((view % 4) + 4) % 4];
			const n = Math.hypot(cx, cz);
			const P = (35 * PI) / 180;
			const dir = new THREE.Vector3((cx / n) * Math.cos(P), Math.sin(P), (cz / n) * Math.cos(P));
			const ys = seat !== null ? [seat + 0.6, seat + 1.05] : [floor + 1.2, floor + 1.75];
			const ray = (caster ??= new THREE.Raycaster());
			ray.far = 30;
			let hit = 0;
			for (const y of ys) for (const side of [-0.15, 0.15]) {
				// across the figure's width, as the camera sees it
				ray.set(new THREE.Vector3(x + side * (cz / n), y, z - side * (cx / n)), dir);
				if (ray.intersectObjects(occ, false).some((i) => i.distance > 0.25)) hit++;
			}
			return hit;
		},
		info: { template: def.template, variant: def.variant, sign: def.sign, open, accent: shell.accent, wall: shell.wall, mirror, closed: !!opts.closed },
		view0,
		hall: L.hall ?? null,
		dispose() {
			releasePiece(props);
			props.removeFromParent();
			for (const m of movers) { releasePiece(m); m.removeFromParent(); }
			rings.dispose();
			for (const g of geos) g.dispose();
			for (const m of mats) m.dispose();
			for (const t of texs) t.dispose();
			sun.dispose();
			hemi.dispose();
			for (const p of points) p.dispose();
			if (sun.shadow.map) sun.shadow.map.dispose();
			scene.clear();
		}
	};
	void night;
	return handle;
}
const TWO_PI = PI * 2;

/** joins plane quads into one geometry (positions, normals, uvs) */
function mergeQuads(THREE: Three, parts: THREE_NS.BufferGeometry[]): THREE_NS.BufferGeometry {
	const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
	let base = 0;
	for (const g of parts) {
		const p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv');
		for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); uv.push(u.getX(i), u.getY(i)); }
		const ix = g.index!;
		for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + base);
		base += p.count;
		g.dispose();
	}
	const out = new THREE.BufferGeometry();
	out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
	out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
	out.setIndex(idx);
	return out;
}
