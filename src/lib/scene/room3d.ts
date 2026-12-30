/**
 * Japa Home in 3D: builds a RoomView into a three.js scene (HOME-SPEC §6.1, §6.3, §6.4).
 * The shell (floor across zones with world-metre UVs, back walls built around their openings with
 * no CSG, cut-away front stubs recomputed per view angle, skirting, wall caps, parapets on 'out'
 * edges, doors, iron doors, burglar bars, louvres, sash and egress windows, the neighbours' doors
 * and the OCCUPIED plate), the landlord's fixed props, canvas painters for floors, walls, decals
 * and six city window views, the lighting rig driven by lightingAt keyframes (exactly two point
 * lights on the high tier, switched by intensity only), the NEPA blackout look, window light
 * patches, invisible picking proxies on layer 1, and full disposal.
 *
 * Camera convention (shared with RoomStage): view i puts the camera on the CAM_DIRS[i] side of
 * the room, so view 0 looks north-west and the north and west walls are the full back walls.
 * Without a DOM (Node, the server) the painters return null and everything else still builds.
 */
import type * as THREE_NS from 'three';
import type { City } from '../game/types.ts';
import type { At, HousingRoom, OpeningKind, RoomShape, RoomView, Rot, Zone } from '../game/homeTypes.ts';
import { fixedPieceId, fnv1a, footprint, housingRoom, isDoorKind, isWindowKind, lightingAt, resolveShape, zoneAt } from '../game/room.ts';
import { PIECE_USES } from '../sim/contract.ts';
import { floorOf, itemOf, layerOf, paintOf, type FloorFinish, type HomeItem, type WallPaint } from '../game/home.ts';
import { CAMPUS } from '../game/config.ts';
import { disposeToonCache, fabricTexture, gradientMap, hasCanvas, kindMat, shade, type Three } from '../game/toon.ts';
import {
	buildFixed, buildFixedWall, buildPiece, buildRecipe, CELL, clearPieceCache, disposePieceTextures, drawClock, FIXED, FIXED_WALL_TOP, hexOf, instanceable, releasePiece, sceneStats,
	setGhost, setPowered, setRoundedBox, setRunning, tickPiece, tickScreens, type PieceCtx, type PieceLod, type Recipe
} from './pieces.ts';

type V3 = THREE_NS.Vector3;
type Obj = THREE_NS.Object3D;
type Mesh = THREE_NS.Mesh;
const PI = Math.PI;

// ---------------------------------------------------------------- public types

/** a try-before-you-buy piece: tmp < 0, shown see-through and pickable like an owned one */
export interface Ghost { tmp: number; key: string; at: At; tint?: number }
export interface RoomOpts {
	/** 'low': no shadows, no point lights, low-LOD pieces (HOME-SPEC §6.5 device tiers) */
	tier?: 'high' | 'low';
	/** winter abroad: shorter days, desaturated sky, snow on London and Toronto windows */
	winter?: boolean;
	/** time used for the first lighting pass (default Date.now()) */
	now?: number;
	/** NEPA state for the first lighting pass (the caller computes lightOn with the city policy) */
	powerOn?: boolean;
	/** InstancedMesh for 4+ identical copies (default true) */
	instancing?: boolean;
	/** three/addons RoundedBoxGeometry, lazily imported by the caller */
	RoundedBoxGeometry?: new (w: number, h: number, d: number, seg: number, r: number) => THREE_NS.BufferGeometry;
}
/** a full-height wall face at the current view angle, for dragging wall items (HOME-SPEC §6.5) */
export interface WallFace {
	/** the wall index a wall item hung here uses (its at[2]) */
	r: Rot;
	h: boolean;
	/** grid line (z for horizontal walls, x for vertical ones) and the cells along it */
	line: number;
	cells: number[];
	/** world-space plane of the room face, normal pointing into the room */
	plane: THREE_NS.Plane;
}
export interface RoomHandle {
	scene: THREE_NS.Scene;
	/** the room's root: grid cell (x, z) has its min corner at root-local (x·0.5, 0, z·0.5); the room is centred on the origin */
	root: THREE_NS.Group;
	/** placed pieces and ghosts by id (ghosts use their negative tmp ids) */
	pieces: Map<number, Obj>;
	/** invisible picking boxes on layer 1 (never rendered): userData { id, key, layer, ghost, hidden }; hidden ones (wall items on a cut wall) move to layer 2 */
	proxies: Obj[];
	/** world-space box of the room (walls included), for fitting the camera */
	bounds: THREE_NS.Box3;
	/** the sun; on the high tier it casts shadows (renderer.shadowMap.autoUpdate = false: set needsUpdate when `version` moves) */
	sun: THREE_NS.DirectionalLight;
	/** HUD state after setTime: NEPA took light, a generator is carrying the room, lamps are on */
	state: { blackout: boolean; gen: boolean; night: boolean; rain?: boolean };
	/** where the avatar stands: the free cell nearest the main door, in front of it (recomputed whenever pieces change) */
	entry: [number, number];
	/** for the stage's dev hooks: data-shape, data-variant, data-window */
	info: { shape: string; variant: string; window: OpeningKind; ceiling: number; w: number; d: number };
	/** goes up whenever the picture changes (render on demand, shadow map refresh) */
	version: number;
	setView(view: RoomView): void;
	/** 0–3: which corner the camera is on (CAM_DIRS); recomputes the cut-away walls (call at the tween's midpoint) */
	setYaw(i: number): void;
	/** the city clock (ms) and whether the grid is on (`lightOn` with the city policy; always true abroad) */
	setTime(t: number, powerOn: boolean): void;
	/** dims every light to k (0–1) of what the clock says: the sleep sequence (SIM-SPEC §3.5); 1 restores */
	setDim(k: number): void;
	setGhosts(g: Ghost[]): void;
	/** re-reads instanced pieces' transforms after the caller moved their Object3D */
	sync(): void;
	/** draws one piece on its own (out of its instanced batch) while it is being dragged; null ends it */
	solo(id: number | null): void;
	/** shows a placed piece or ghost at `at` in the picture only (a drag preview, a shake back); setView and setGhosts put it where the data says */
	move(id: number, at: At): void;
	/** ambient animation: fans, TV screens, the generator puff, rain, the basement boots (seconds) */
	tick(t: number): void;
	/** true when tick() would move something (the stage keeps a 12 fps loop only then) */
	animates(): boolean;
	/** world position of a cell's centre, and the cell under a world point */
	cellPos(x: number, z: number, y?: number): V3;
	cellAt(p: V3): [number, number];
	/** full-height wall faces at the current view angle */
	backWalls(): WallFace[];
	/** what the scene would draw: draw calls, triangles, distinct textures, point lights */
	stats(): { tris: number; calls: number; textures: number; lights: number };
	dispose(): void;
}

/** where the camera sits for each of the 4 view snaps (x east, z south); view 0 = south-east, looking north-west */
export const CAM_DIRS: readonly (readonly [number, number])[] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
/** the camera's yaw (radians about +y) for a view snap, matching CAM_DIRS */
export const viewYaw = (i: number) => Math.atan2(CAM_DIRS[((i % 4) + 4) % 4][0], CAM_DIRS[((i % 4) + 4) % 4][1]);
/** the stage's camera pitch (HOME-SPEC §6.5) */
export const PITCH = (35 * Math.PI) / 180;
export interface FitOpts {
	/** padding on every side, as a share of the room's projected size (default 0.08) */
	pad?: number;
	/** extra room at the bottom (a dock over the canvas), as a share of the projected height */
	bottom?: number;
	/** 1 = the whole room fits; up to 2.6 in the stage */
	zoom?: number;
	/** look-at shift on the floor, world metres (x east, z south) */
	pan?: readonly [number, number];
}
/**
 * Aims an orthographic camera at the room from yaw angle `a` (radians; viewYaw(i) at the four
 * snaps, anything between during a tween) at PITCH, and fits the frustum to the room's projected
 * box with padding. Returns the camera's floor axes (for panning) and the fitted half size.
 */
export function fitCamera(THREE: Three, cam: THREE_NS.OrthographicCamera, bounds: THREE_NS.Box3, a: number, aspect: number, o: FitOpts = {}) {
	const pad = o.pad ?? 0.08, bottom = o.bottom ?? 0;
	const c = bounds.getCenter(new THREE.Vector3());
	const size = bounds.getSize(new THREE.Vector3());
	const R = size.length() * 2 + 5;
	const cp = Math.cos(PITCH), sp = Math.sin(PITCH);
	const target = new THREE.Vector3(c.x + (o.pan?.[0] ?? 0), c.y, c.z + (o.pan?.[1] ?? 0));
	cam.up.set(0, 1, 0);
	cam.position.set(target.x + Math.sin(a) * cp * R, target.y + sp * R, target.z + Math.cos(a) * cp * R);
	cam.lookAt(target);
	cam.near = 0.1;
	cam.far = R * 2 + size.length() * 2;
	cam.updateMatrixWorld(true);
	// the room's 8 corners in view space; the frustum is fitted around the unpanned room
	const inv = cam.matrixWorldInverse;
	const v = new THREE.Vector3();
	let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
	const pv = new THREE.Vector3(o.pan?.[0] ?? 0, 0, o.pan?.[1] ?? 0).transformDirection(inv).multiplyScalar(Math.hypot(o.pan?.[0] ?? 0, o.pan?.[1] ?? 0));
	for (let i = 0; i < 8; i++) {
		v.set(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? bounds.max.y : bounds.min.y, i & 4 ? bounds.max.z : bounds.min.z).applyMatrix4(inv);
		v.add(pv);
		x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
	}
	const w = x1 - x0, h = y1 - y0;
	const W = w * (1 + 2 * pad), H = h * (1 + 2 * pad + bottom);
	const halfW = Math.max(W, H * aspect) / 2, halfH = halfW / aspect;
	const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - (h * bottom) / 2;
	cam.left = cx - halfW; cam.right = cx + halfW; cam.top = cy + halfH; cam.bottom = cy - halfH;
	cam.zoom = Math.max(0.2, o.zoom ?? 1);
	cam.updateProjectionMatrix();
	return { right: [Math.cos(a), -Math.sin(a)] as [number, number], up: [-Math.sin(a), -Math.cos(a)] as [number, number], halfW, halfH, target };
}

/** outward normals of the four outer walls, by wall index (0 N, 1 E, 2 S, 3 W) */
const SIDE_N: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const isBack = (side: number, yaw: number) => SIDE_N[side][0] * CAM_DIRS[yaw][0] + SIDE_N[side][1] * CAM_DIRS[yaw][1] < 0;

// ---------------------------------------------------------------- painters
// 256² canvases (views 256×128), cached by key with reference counts; at most 8 unreferenced
// ones stay alive. Floors cover 2 m × 2 m, walls 2 m wide × 3 m tall (UVs are world metres).

const WT = 0.12; // outer wall thickness
const IT = 0.1; // interior wall thickness
const STUB = 0.25; // cut-away height
const FLOOR_M = 2; // metres per floor texture repeat
const WALL_U = 2, WALL_V = 3; // metres per wall texture repeat (u along the wall, v up)

interface PaintEntry { tex: THREE_NS.CanvasTexture; refs: number; used: number }
const painted = new Map<string, PaintEntry>();
let paintClock = 0;
function trimPainters() {
	const idle = [...painted.entries()].filter(([, e]) => e.refs <= 0).sort((a, b) => a[1].used - b[1].used);
	while (painted.size > 8 && idle.length) {
		const [k, e] = idle.shift()!;
		e.tex.dispose();
		painted.delete(k);
	}
}
function canvas(w: number, h: number) {
	const c = document.createElement('canvas');
	c.width = w; c.height = h;
	return { c, g: c.getContext('2d')! };
}
/** a cached painter texture; `owner` records it so the room can release it on dispose */
function painter(THREE: Three, owner: Set<string>, key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, wrap = true): THREE_NS.CanvasTexture | null {
	if (!hasCanvas()) return null;
	let e = painted.get(key);
	if (!e) {
		const { c, g } = canvas(w, h);
		draw(g, w, h);
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		if (wrap) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
		tex.anisotropy = 4;
		e = { tex, refs: 0, used: 0 };
		painted.set(key, e);
	}
	e.used = ++paintClock;
	if (!owner.has(key)) { owner.add(key); e.refs++; }
	trimPainters();
	return e.tex;
}
function releasePainters(owner: Set<string>) {
	for (const k of owner) { const e = painted.get(k); if (e) e.refs--; }
	owner.clear();
	trimPainters();
}
/** frees every cached painter texture (call when the last room view on the page goes away) */
export function disposeRoomTextures() {
	for (const e of painted.values()) e.tex.dispose();
	painted.clear();
}

/** seeded noise so painters are stable between renders */
function rng(seed: number) {
	let s = seed >>> 0 || 1;
	return () => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; s ^= s >>> 13; return (s >>> 0) / 4294967296; };
}
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
function speckle(g: CanvasRenderingContext2D, w: number, h: number, n: number, cols: string[], r: () => number, s0 = 1, s1 = 3) {
	for (let i = 0; i < n; i++) { g.fillStyle = cols[Math.floor(r() * cols.length)]; const s = s0 + r() * (s1 - s0); g.fillRect(r() * w, r() * h, s, s); }
}

/** floors: 256 px = 2 m */
const FLOOR_PAINT: Record<FloorFinish['pattern'], (g: CanvasRenderingContext2D, base: string) => void> = {
	cement(g, base) {
		const r = rng(11);
		g.fillStyle = base; g.fillRect(0, 0, 256, 256);
		for (let i = 0; i < 40; i++) { g.fillStyle = rgba(r() > 0.5 ? '#ffffff' : '#000000', 0.04); g.beginPath(); g.arc(r() * 256, r() * 256, 10 + r() * 30, 0, PI * 2); g.fill(); }
		speckle(g, 256, 256, 1800, [rgba('#ffffff', 0.18), rgba('#000000', 0.16)], r, 1, 2);
		g.strokeStyle = rgba('#3b3833', 0.35); g.lineWidth = 1;
		g.beginPath(); g.moveTo(30, 0); g.lineTo(52, 60); g.lineTo(44, 120); g.lineTo(70, 170); g.stroke();
		g.beginPath(); g.moveTo(256, 190); g.lineTo(200, 205); g.lineTo(160, 240); g.stroke();
	},
	linoleum(g, base) { // "rubber carpet": faux tiles with a flower in each
		g.fillStyle = base; g.fillRect(0, 0, 256, 256);
		for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
			const cx = x * 64 + 32, cy = y * 64 + 32;
			g.fillStyle = shade(base, 1.18); g.fillRect(x * 64 + 3, y * 64 + 3, 58, 58);
			g.fillStyle = shade(base, 0.8);
			for (let k = 0; k < 6; k++) { const a = (k / 6) * PI * 2; g.beginPath(); g.ellipse(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11, 9, 5, a, 0, PI * 2); g.fill(); }
			g.fillStyle = '#c9a227'; g.beginPath(); g.arc(cx, cy, 5, 0, PI * 2); g.fill();
		}
		g.strokeStyle = rgba('#ffffff', 0.12); g.lineWidth = 6; g.beginPath(); g.moveTo(0, 200); g.lineTo(200, 0); g.stroke();
	},
	ceramic(g, base) { // 0.4 m white tiles
		g.fillStyle = '#cfcac0'; g.fillRect(0, 0, 256, 256);
		const r = rng(5);
		for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) { g.fillStyle = shade(base, 0.97 + r() * 0.05); g.fillRect(x * 51.2 + 1.2, y * 51.2 + 1.2, 49, 49); }
	},
	porcelain(g, base) { // large grey tiles, three per 2 m
		g.fillStyle = shade(base, 0.8); g.fillRect(0, 0, 256, 256);
		const r = rng(9);
		for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
			g.fillStyle = shade(base, 0.96 + r() * 0.06); g.fillRect(x * 85.33 + 1, y * 85.33 + 1, 83.3, 83.3);
			speckle(g, 0, 0, 0, [], r);
		}
		speckle(g, 256, 256, 500, [rgba('#ffffff', 0.12), rgba('#000000', 0.06)], r, 1, 2);
	},
	terrazzo(g, base) {
		const r = rng(21);
		g.fillStyle = base; g.fillRect(0, 0, 256, 256);
		const chips = ['#8a7f73', '#f5f1ea', '#b8a48a', '#5f6b5a', '#c0a27a', '#2b2b2b', '#a8b4b8'];
		for (let i = 0; i < 900; i++) {
			g.fillStyle = chips[Math.floor(r() * chips.length)];
			const x = r() * 256, y = r() * 256, s = 1.5 + r() * 4;
			g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y + r() * s); g.lineTo(x + r() * s, y + s); g.fill();
		}
		g.fillStyle = '#b8892b'; g.fillRect(0, 0, 256, 2); g.fillRect(0, 0, 2, 256); g.fillRect(0, 127, 256, 2); g.fillRect(127, 0, 2, 256);
	},
	parquet(g, base) { // basket weave, 0.25 m squares of four slats
		for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
			const v = (x + y) % 2 === 0;
			for (let s = 0; s < 4; s++) {
				g.fillStyle = shade(base, 0.86 + ((x * 7 + y * 3 + s * 5) % 6) * 0.05);
				if (v) g.fillRect(x * 32 + s * 8, y * 32, 8, 32); else g.fillRect(x * 32, y * 32 + s * 8, 32, 8);
			}
			g.strokeStyle = rgba('#000000', 0.25); g.lineWidth = 1; g.strokeRect(x * 32 + 0.5, y * 32 + 0.5, 31, 31);
		}
	},
	marble(g, base) {
		const r = rng(33);
		g.fillStyle = base; g.fillRect(0, 0, 256, 256);
		for (let i = 0; i < 9; i++) {
			g.strokeStyle = rgba(i % 3 ? '#9ca3af' : '#c9a227', 0.35 + r() * 0.25); g.lineWidth = 0.6 + r() * 1.6;
			g.beginPath(); let x = r() * 256, y = 0; g.moveTo(x, y);
			while (y < 256) { x += (r() - 0.5) * 40; y += 12 + r() * 20; g.lineTo(x, y); }
			g.stroke();
		}
		g.fillStyle = rgba('#000000', 0.12); g.fillRect(0, 0, 256, 1); g.fillRect(0, 0, 1, 256); g.fillRect(0, 128, 256, 1); g.fillRect(128, 0, 1, 256);
	},
	carpet(g, base) {
		const r = rng(3);
		g.fillStyle = base; g.fillRect(0, 0, 256, 256);
		speckle(g, 256, 256, 6000, [rgba('#ffffff', 0.1), rgba('#000000', 0.1), rgba(shade(base, 0.7), 0.3)], r, 1, 1.6);
		for (let i = 0; i < 6; i++) { g.fillStyle = rgba('#5b4a2f', 0.05); g.beginPath(); g.arc(r() * 256, r() * 256, 12 + r() * 20, 0, PI * 2); g.fill(); }
	},
	laminate(g, base) { // 0.2 m planks, staggered
		const r = rng(17);
		for (let row = 0; row < 10; row++) {
			const off = (row * 97) % 154;
			for (let x = -off; x < 256; x += 154) {
				g.fillStyle = shade(base, 0.84 + r() * 0.24); g.fillRect(x, row * 25.6, 154, 25.6);
				g.strokeStyle = rgba('#000000', 0.08); g.lineWidth = 1;
				for (let k = 0; k < 3; k++) { const yy = row * 25.6 + 4 + r() * 18; g.beginPath(); g.moveTo(x + 4, yy); g.bezierCurveTo(x + 50, yy + 3, x + 100, yy - 3, x + 150, yy); g.stroke(); }
				g.fillStyle = rgba('#000000', 0.3); g.fillRect(x, row * 25.6, 1.2, 25.6);
			}
			g.fillStyle = rgba('#000000', 0.22); g.fillRect(0, row * 25.6, 256, 1);
		}
	},
	herringbone(g, base) {
		const r = rng(29);
		g.fillStyle = shade(base, 0.7); g.fillRect(0, 0, 256, 256);
		for (let y = -64; y < 320; y += 32) for (let x = -64; x < 320; x += 64) {
			for (const s of [0, 1]) {
				g.save(); g.translate(x + s * 32, y + s * 0); g.rotate(s ? -PI / 4 : PI / 4);
				g.fillStyle = shade(base, 0.85 + r() * 0.25); g.fillRect(0, 0, 44, 15);
				g.strokeStyle = rgba('#000000', 0.25); g.strokeRect(0, 0, 44, 15);
				g.restore();
			}
		}
	}
};

/** wall grain (white, multiplied by the paint colour) plus the housing's flavour decal; 256 px = 2 m across, 3 m up */
function paintWall(g: CanvasRenderingContext2D, flavour: string) {
	const r = rng(7);
	g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256);
	speckle(g, 256, 256, 2200, [rgba('#000000', 0.035), rgba('#ffffff', 0.5), rgba('#6b5b45', 0.03)], r, 1, 2.5);
	for (let i = 0; i < 14; i++) { g.fillStyle = rgba('#000000', 0.018); g.beginPath(); g.ellipse(r() * 256, r() * 256, 20 + r() * 40, 8 + r() * 20, r() * PI, 0, PI * 2); g.fill(); }
	paintDecal(g, flavour, r);
}

/** the housing's flavour decal (damp, soot, mould, flood) over whatever is painted already */
function paintDecal(g: CanvasRenderingContext2D, flavour: string, r = rng(7)) {
	const yOf = (m: number) => 256 - (m / WALL_V) * 256; // canvas y of a height in metres
	// a wavy line that wraps every 256 px (the texture repeats every 2 m), so stains never show a seam
	const wave = (seed: number, amps: readonly number[]) => {
		const q = rng(seed), ph = amps.map(() => q() * PI * 2), fr = amps.map((_, i) => [1, 2, 3, 5, 7, 11, 13][i] ?? i + 2);
		return (x: number) => amps.reduce((s, a, i) => s + a * Math.sin((x / 256) * PI * 2 * fr[i] + ph[i]), 0);
	};
	/** fills between the floor and a wavy top edge (metres) with a vertical gradient; returns the edge's canvas y per x */
	const band = (top: (x: number) => number, stops: [number, string][]) => {
		const ys = Array.from({ length: 257 }, (_, x) => yOf(top(x)));
		const y0 = Math.min(...ys);
		const gr = g.createLinearGradient(0, y0, 0, 256);
		for (const [o, c] of stops) gr.addColorStop(o, c);
		g.fillStyle = gr;
		g.beginPath(); g.moveTo(0, 256);
		for (let x = 0; x <= 256; x += 2) g.lineTo(x, ys[x]);
		g.lineTo(256, 256); g.closePath(); g.fill();
		return ys;
	};
	const edge = (ys: number[], col: string, w: number, dy = 0) => {
		g.strokeStyle = col; g.lineWidth = w; g.beginPath();
		for (let x = 0; x <= 256; x += 2) (x ? g.lineTo(x, ys[x] + dy) : g.moveTo(x, ys[x] + dy));
		g.stroke();
	};
	if (flavour === 'damp') { // rising damp: a ragged brown band with tide lines and white salt, never a repeating arc
		const h = wave(31, [0.12, 0.07, 0.05, 0.035, 0.02]);
		const ys = band((x) => Math.max(0.22, 0.52 + h(x)), [[0, rgba('#8a7350', 0.1)], [0.35, rgba('#7a6648', 0.26)], [1, rgba('#4f412c', 0.5)]]);
		edge(ys, rgba('#5a4a33', 0.5), 2.2);
		edge(ys, rgba('#5a4a33', 0.22), 1.4, 7 + r() * 3);
		const h2 = wave(37, [0.05, 0.04, 0.02]);
		edge(Array.from({ length: 257 }, (_, x) => yOf(Math.max(0.15, 0.3 + h2(x)))), rgba('#4f412c', 0.25), 1.2);
		// salt bloom just under the tide line, and mottling in the wet band
		for (let i = 0; i < 260; i++) { const x = Math.floor(r() * 256); g.fillStyle = rgba('#f3efe6', 0.25 + r() * 0.3); g.fillRect(x, ys[x] + 1 + r() * 9, 1 + r() * 2, 1 + r() * 1.5); }
		for (let i = 0; i < 26; i++) { const x = r() * 256, y = 256 - r() * (256 - Math.min(...ys)) * 0.8; g.fillStyle = rgba('#3f3424', 0.05 + r() * 0.08); g.beginPath(); g.ellipse(x, y, 4 + r() * 12, 3 + r() * 7, r() * PI, 0, PI * 2); g.fill(); }
	} else if (flavour === 'soot') { // kerosene smoke: black under the ceiling fading down a ragged, smoky edge, and plumes over the lamps
		const h = wave(41, [0.12, 0.07, 0.05, 0.03]);
		const ys = Array.from({ length: 257 }, (_, x) => yOf(Math.min(2.55, 2.15 + h(x))));
		g.filter = 'blur(5px)'; // soft edges where the canvas supports it; hard ones elsewhere still read
		const gr = g.createLinearGradient(0, yOf(2.85), 0, Math.max(...ys) + 16);
		gr.addColorStop(0, rgba('#1a1816', 0.7)); gr.addColorStop(0.45, rgba('#1a1816', 0.38)); gr.addColorStop(1, rgba('#1a1816', 0));
		g.fillStyle = gr; g.beginPath(); g.moveTo(-8, -8);
		for (let x = -8; x <= 264; x += 4) g.lineTo(x, ys[Math.max(0, Math.min(256, x))] + 14);
		g.lineTo(264, -8); g.closePath(); g.fill();
		// plumes where a lamp or the stove smoked: a soft cone widening up into the band
		for (const [x, base, w] of [[46, 1.05, 30], [178, 1.45, 18]] as const) {
			const y0 = yOf(base), y1 = ys[x] + 8;
			const sg = g.createLinearGradient(0, y0, 0, y1); sg.addColorStop(0, rgba('#1a1816', 0)); sg.addColorStop(1, rgba('#1a1816', 0.22 + r() * 0.1));
			g.fillStyle = sg; g.beginPath(); g.moveTo(x - 3, y0); g.quadraticCurveTo(x - w * 0.2, (y0 + y1) / 2, x - w, y1); g.lineTo(x + w, y1); g.quadraticCurveTo(x + w * 0.2, (y0 + y1) / 2, x + 3, y0); g.closePath(); g.fill();
		}
		g.filter = 'none';
		speckle(g, 256, Math.max(...ys), 400, [rgba('#000000', 0.07)], r, 1, 2);
	} else if (flavour === 'mould') { // black mould: patches spreading from the ceiling line and the skirting, each in a grey-green stain
		const colony = (cx: number, cy: number, rx: number, ry: number, n: number) => {
			g.filter = 'blur(4px)';
			g.fillStyle = rgba('#4a5a3a', 0.16); g.beginPath(); g.ellipse(cx, cy, rx * 1.1, ry * 1.2, 0, 0, PI * 2); g.fill();
			g.filter = 'none';
			for (let i = 0; i < n; i++) {
				const a = r() * PI * 2, d = Math.pow(r(), 1.5);
				g.fillStyle = rgba(i % 3 ? '#16201a' : '#34402c', 0.2 + r() * 0.5);
				g.beginPath(); g.arc(cx + Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry, 0.6 + r() * 1.8 * (1 - d * 0.6), 0, PI * 2); g.fill();
			}
		};
		// under the ceiling: two spreading patches and a thin line, then a gap
		colony(60, yOf(2.42), 46, 14, 260);
		colony(150, yOf(2.4), 20, 9, 90);
		colony(210, yOf(2.36), 30, 16, 170);
		colony(40, yOf(0.2), 24, 10, 110);
		colony(190, yOf(0.16), 14, 8, 60);
	} else if (flavour === 'flood') { // the line the last flood left: a muddy band under a hard brown tide mark
		const h = wave(61, [0.012, 0.008, 0.005]);
		// drawn knee-low (~0.3 m) rather than at the literal 10 cm, where the skirting would swallow it
		const ys = band((x) => 0.3 + h(x) * 3, [[0, rgba('#6b5a3e', 0.3)], [1, rgba('#4a3a22', 0.48)]]);
		edge(ys, rgba('#4a3722', 0.85), 3);
		edge(ys, rgba('#6b5a3e', 0.35), 1.4, -4);
		// water wicked above the mark in places
		for (let i = 0; i < 18; i++) { const x = r() * 256, w = 6 + r() * 16, y = ys[Math.floor(x)]; g.fillStyle = rgba('#6b5a3e', 0.12 + r() * 0.1); g.beginPath(); g.ellipse(x, y, w, 2 + r() * 5, 0, PI, 0); g.fill(); }
	}
}

/** patterned feature walls; plain feature paints use the grain */
function paintFeature(THREE: Three, g: CanvasRenderingContext2D, p: WallPaint) {
	if (p.pattern === 'greenWhite') {
		g.fillStyle = '#008751'; g.fillRect(0, 0, 256, 256); g.fillStyle = '#f8fafc'; g.fillRect(256 / 3, 0, 256 / 3, 256);
	} else if (p.pattern === 'fabric' && p.fabric) {
		const t = fabricTexture(THREE, p.fabric, p.color);
		const img = t.image as HTMLCanvasElement;
		for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) g.drawImage(img, x, y, 64, 64);
	} else if (p.pattern === 'damask') {
		g.fillStyle = shade(p.color, 0.62); g.fillRect(0, 0, 256, 256);
		for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
			const cx = x * 64 + (y % 2) * 32 + 16, cy = y * 64 + 32;
			g.fillStyle = p.color;
			g.beginPath(); g.ellipse(cx, cy, 9, 20, 0, 0, PI * 2); g.fill();
			for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * 12, cy - 6, 7, 12, s * 0.6, 0, PI * 2); g.fill(); g.beginPath(); g.ellipse(cx + s * 10, cy + 14, 5, 9, -s * 0.5, 0, PI * 2); g.fill(); }
			g.fillStyle = shade(p.color, 1.35); g.beginPath(); g.arc(cx, cy - 22, 3, 0, PI * 2); g.fill();
		}
	} else if (p.pattern === 'herringbone') {
		FLOOR_PAINT.herringbone(g, p.color);
		g.fillStyle = rgba('#ffffff', 0.25); g.fillRect(0, 0, 256, 256);
	} else {
		paintWall(g, '');
	}
}


// ---------------------------------------------------------------- the six city window views
// 256×128; `variant` picks the layers, `night` darkens the sky and lights windows. Time of day
// within day or night is a colour multiply on the material, not a repaint.

type VG = CanvasRenderingContext2D;
function sky(g: VG, night: boolean, day: [string, string] = ['#8ec5f0', '#e8f3fb'], haze = 0) {
	const gr = g.createLinearGradient(0, 0, 0, 128);
	if (night) { gr.addColorStop(0, '#0b1230'); gr.addColorStop(1, '#27325a'); } else { gr.addColorStop(0, day[0]); gr.addColorStop(1, day[1]); }
	g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
	if (night) { const r = rng(4); speckle(g, 256, 60, 40, ['#ffffff', '#c7d2fe'], r, 0.8, 1.6); g.fillStyle = '#f8fafc'; g.beginPath(); g.arc(210, 22, 8, 0, PI * 2); g.fill(); }
	if (haze) { g.fillStyle = rgba(night ? '#3b3550' : '#d6cfc2', haze); g.fillRect(0, 0, 256, 128); }
}
/** a block of buildings with lit windows at night */
function blocks(g: VG, night: boolean, list: [number, number, number, string][], base = 128, win = '#fde68a') {
	const r = rng(list.length * 31);
	for (const [x, w, h, c] of list) {
		g.fillStyle = night ? shade(c, 0.32) : c; g.fillRect(x, base - h, w, h);
		for (let y = base - h + 5; y < base - 6; y += 9) for (let xx = x + 3; xx < x + w - 4; xx += 7) {
			if (night) { if (r() < 0.45) { g.fillStyle = win; g.fillRect(xx, y, 3, 4); } } else { g.fillStyle = rgba('#1f2937', 0.25); g.fillRect(xx, y, 3, 4); }
		}
	}
}
function roofs(g: VG, night: boolean, y0: number, n: number, cols: string[], seed: number) {
	const r = rng(seed);
	for (let i = 0; i < n; i++) {
		const x = -10 + i * (276 / n) + r() * 8, w = 276 / n + 10, h = 10 + r() * 14, y = y0 + r() * 10;
		g.fillStyle = night ? shade(cols[i % cols.length], 0.3) : cols[i % cols.length];
		g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w * 0.1, y); g.lineTo(x + w * 0.9, y); g.lineTo(x + w, y + h); g.fill();
		g.fillStyle = rgba('#000000', 0.12); for (let k = 0; k < w; k += 4) g.fillRect(x + k, y, 1, h);
		g.fillStyle = night ? '#1f1b17' : shade(cols[(i + 1) % cols.length], 0.7); g.fillRect(x, y + h, w, 128);
	}
}
function palm(g: VG, x: number, y: number, s: number, night: boolean) {
	g.strokeStyle = night ? '#1a1410' : '#6b4f2a'; g.lineWidth = 3 * s; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 6 * s, y - 25 * s, x + 2 * s, y - 50 * s); g.stroke();
	g.fillStyle = night ? '#0f1f14' : '#2f7a45';
	for (let k = 0; k < 7; k++) { const a = -PI / 2 + (k - 3) * 0.5; g.beginPath(); g.ellipse(x + 2 * s + Math.cos(a) * 12 * s, y - 50 * s + Math.sin(a) * 6 * s + 4 * s, 14 * s, 3.5 * s, a, 0, PI * 2); g.fill(); }
}
function wires(g: VG, night: boolean) {
	g.strokeStyle = night ? '#000000' : '#1f2937'; g.lineWidth = 1;
	for (const y of [34, 40, 47]) { g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(128, y + 14, 256, y + 2); g.stroke(); }
	g.fillStyle = night ? '#000000' : '#3f3a33'; g.fillRect(36, 30, 4, 98);
}
function hills(g: VG, night: boolean, c: string, y: number, amp: number, seed: number) {
	const r = rng(seed);
	g.fillStyle = night ? shade(c, 0.35) : c; g.beginPath(); g.moveTo(0, 128); g.lineTo(0, y);
	for (let x = 0; x <= 256; x += 32) g.lineTo(x, y - r() * amp);
	g.lineTo(256, 128); g.fill();
}
function water(g: VG, night: boolean, y: number, c = '#4f9fc9') {
	g.fillStyle = night ? '#0d1a33' : c; g.fillRect(0, y, 256, 128 - y);
	g.fillStyle = rgba('#ffffff', night ? 0.15 : 0.35); const r = rng(8); for (let i = 0; i < 30; i++) g.fillRect(r() * 256, y + 3 + r() * (124 - y), 8 + r() * 14, 1);
}

const VIEWS: Record<string, (g: VG, night: boolean) => void> = {
	// Lagos
	bariga(g, n) { sky(g, n); roofs(g, n, 70, 7, ['#9ca3af', '#a16207', '#b45309', '#78716c'], 3); g.fillStyle = n ? '#060606' : '#111111'; g.fillRect(150, 30, 34, 28); g.fillRect(154, 58, 3, 18); g.fillRect(177, 58, 3, 18); g.fillRect(150, 66, 34, 2); },
	mushin(g, n) { sky(g, n); g.fillStyle = n ? '#2a2622' : '#b9ab95'; g.fillRect(0, 14, 256, 114); const r = rng(2); speckle(g, 256, 128, 500, [rgba('#000000', 0.12), rgba('#ffffff', 0.1)], r, 1, 3); g.fillStyle = rgba('#5a4a33', 0.3); g.fillRect(0, 100, 256, 28); if (n) { g.fillStyle = rgba('#fde68a', 0.2); g.fillRect(120, 40, 20, 26); } },
	yaba(g, n) { sky(g, n); blocks(g, n, [[10, 40, 46, '#d6c7a1'], [60, 30, 36, '#c4b49a'], [200, 46, 52, '#cbbf9f']]); g.fillStyle = n ? '#1a1a1a' : '#e5e7eb'; g.fillRect(150, 20, 10, 70); g.beginPath(); g.arc(155, 20, 7, PI, 0); g.fill(); g.fillStyle = n ? '#14532d' : '#16a34a'; g.beginPath(); g.arc(155, 13, 3, 0, PI * 2); g.fill(); roofs(g, n, 84, 6, ['#a16207', '#9ca3af', '#b45309'], 6); wires(g, n); },
	lekki(g, n) { sky(g, n, ['#7cc4ef', '#eef7fb']); water(g, n, 76); g.strokeStyle = n ? '#e2e8f0' : '#f8fafc'; g.lineWidth = 2; g.fillStyle = n ? '#cbd5e1' : '#f1f5f9'; g.fillRect(140, 18, 6, 58); for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(143, 20 + k * 3); g.lineTo(60 + k * 10, 72); g.stroke(); g.beginPath(); g.moveTo(143, 20 + k * 3); g.lineTo(226 - k * 10, 72); g.stroke(); } g.fillRect(20, 70, 236, 4); if (n) { g.fillStyle = '#fde68a'; for (let x = 24; x < 256; x += 12) g.fillRect(x, 69, 2, 2); } blocks(g, n, [[0, 18, 30, '#e2e8f0'], [230, 26, 40, '#e5e7eb']], 76); },
	// Abuja
	nyanya(g, n) { sky(g, n, ['#a6cbe3', '#f1e7d0'], 0.15); hills(g, n, '#8a7a5a', 60, 20, 4); g.fillStyle = n ? '#2a2016' : '#c8a676'; g.fillRect(0, 86, 256, 42); g.fillStyle = rgba('#e7d3a8', n ? 0.1 : 0.5); g.beginPath(); g.ellipse(80, 90, 70, 6, 0, 0, PI * 2); g.fill(); roofs(g, n, 96, 5, ['#9ca3af', '#78716c'], 12); },
	kubwa(g, n) { sky(g, n, ['#a6cbe3', '#f3e5cc'], 0.1); hills(g, n, '#6f7d55', 66, 14, 7); g.fillStyle = n ? '#2a140c' : '#b5552d'; g.fillRect(0, 84, 256, 44); for (const [x, h] of [[30, 28], [120, 34], [190, 22]] as const) { g.fillStyle = n ? '#2f2f2f' : '#9ca3af'; g.fillRect(x, 84 - h, 46, h); g.fillStyle = n ? '#1a1a1a' : '#6b7280'; for (let k = 0; k < 46; k += 9) g.fillRect(x + k, 84 - h - 6, 2, 6); } },
	wuse(g, n) { sky(g, n); g.fillStyle = n ? '#22201c' : '#6b6255'; g.beginPath(); g.ellipse(200, 70, 70, 34, 0, PI, 0); g.fill(); roofs(g, n, 74, 8, ['#2563eb', '#16a34a', '#9ca3af', '#dc2626'], 9); },
	maitama(g, n) { sky(g, n, ['#7fb9e6', '#eaf4fb']); hills(g, n, '#4f7d4a', 70, 18, 11); g.fillStyle = n ? '#1f1d1a' : '#7a6f60'; g.beginPath(); g.ellipse(70, 72, 60, 44, 0, PI, 0); g.fill(); blocks(g, n, [[150, 40, 30, '#f5f5f4'], [200, 50, 36, '#e7e5e4']], 110); g.fillStyle = n ? '#0f1f14' : '#3f7d4a'; g.fillRect(0, 110, 256, 18); },
	// Port Harcourt
	rumuokoro(g, n) { sky(g, n, ['#b8b4ac', '#d8d2c6'], 0.35); roofs(g, n, 80, 7, ['#78716c', '#57534e', '#a8a29e'], 13); g.fillStyle = rgba('#3f3a35', 0.25); g.fillRect(0, 0, 256, 128); },
	// the gas flare stands near the middle, where every window's crop of the view can see it; at night its glow fills the sky
	dline(g, n) { sky(g, n, ['#b4aea5', '#d6cfc4'], 0.35); const fx = 138; if (n) { const gr = g.createRadialGradient(fx, 62, 4, fx, 62, 110); gr.addColorStop(0, rgba('#ff8a3d', 0.95)); gr.addColorStop(0.45, rgba('#ff6a2a', 0.45)); gr.addColorStop(1, rgba('#ff8a3d', 0)); g.fillStyle = gr; g.fillRect(0, 0, 256, 128); g.fillStyle = '#ffd27a'; g.beginPath(); g.ellipse(fx, 58, 6, 13, 0, 0, PI * 2); g.fill(); g.fillStyle = '#fff3c4'; g.beginPath(); g.ellipse(fx, 61, 3, 6, 0, 0, PI * 2); g.fill(); } else { g.fillStyle = rgba('#3f3a35', 0.35); g.beginPath(); g.ellipse(fx + 10, 40, 30, 12, -0.3, 0, PI * 2); g.fill(); g.fillStyle = '#f59e0b'; g.beginPath(); g.ellipse(fx, 66, 3, 7, 0, 0, PI * 2); g.fill(); } g.fillStyle = n ? '#111' : '#4b4743'; g.fillRect(fx - 2, 72, 4, 56); roofs(g, n, 88, 6, ['#57534e', '#78716c'], 14); g.fillStyle = rgba('#2b2724', n ? 0.12 : 0.25); g.fillRect(0, 0, 256, 128); },
	gra(g, n) { sky(g, n); for (const [x, s] of [[40, 1], [90, 0.8], [180, 1.1]] as const) palm(g, x, 112, s, n); g.fillStyle = n ? '#111' : '#9ca3af'; g.fillRect(0, 104, 256, 3); for (let x = 0; x < 256; x += 10) g.fillRect(x, 96, 2, 32); g.fillStyle = n ? '#0f1f14' : '#4f8a4a'; g.fillRect(0, 112, 256, 16); },
	oldGra(g, n) { sky(g, n); g.fillStyle = n ? '#14261a' : '#5a9a50'; g.fillRect(0, 84, 256, 44); blocks(g, n, [[20, 90, 44, '#f1ead8']], 84); g.fillStyle = n ? '#1f2937' : '#3f6b3f'; g.fillRect(170, 64, 50, 22); g.fillStyle = n ? '#0b0b0b' : '#1f2937'; g.fillRect(176, 70, 38, 3); g.fillRect(176, 76, 38, 3); palm(g, 140, 100, 0.9, n); },
	// London
	london(g, n) { sky(g, n, ['#a9b4bf', '#d9dde1']); for (let i = 0; i < 4; i++) { const x = i * 66; g.fillStyle = n ? '#2b1712' : '#8a4b32'; g.fillRect(x, 34, 62, 94); g.fillStyle = n ? '#170b08' : '#6d3a27'; for (let y = 38; y < 128; y += 5) g.fillRect(x, y, 62, 1); for (const wx of [8, 36]) { g.fillStyle = n ? (i % 2 ? '#fde68a' : '#111827') : '#cbd5e1'; g.fillRect(x + wx, 50, 16, 20); g.fillRect(x + wx, 86, 16, 20); } g.fillStyle = n ? '#120a07' : '#5a2f20'; g.fillRect(x + 50, 22, 8, 12); } },
	thamesmead(g, n) { sky(g, n, ['#a9b4bf', '#d9dde1']); blocks(g, n, [[10, 50, 100, '#9ca3af'], [80, 40, 76, '#a8a29e'], [140, 56, 108, '#8b8f94'], [210, 40, 64, '#a1a1aa']]); },
	peckham(g, n) { sky(g, n, ['#a9b4bf', '#dcdfe2']); roofs(g, n, 60, 5, ['#57534e', '#44403c'], 15); for (let i = 0; i < 6; i++) { g.fillStyle = n ? '#1a0f0b' : '#7c3f2b'; g.fillRect(20 + i * 42, 44, 10, 18); g.fillStyle = n ? '#111' : '#b45309'; g.fillRect(21 + i * 42, 40, 3, 5); g.fillRect(26 + i * 42, 40, 3, 5); } g.fillStyle = n ? '#1f1b17' : '#7a5b3a'; g.fillRect(0, 104, 256, 5); g.fillStyle = n ? '#4a2a12' : '#c2410c'; g.beginPath(); g.ellipse(170, 98, 12, 6, 0, 0, PI * 2); g.fill(); g.beginPath(); g.moveTo(160, 96); g.lineTo(150, 92); g.lineTo(158, 100); g.fill(); g.fillRect(180, 92, 6, 6); },
	croydon(g, n) { sky(g, n, ['#a9b4bf', '#dfe3e6']); blocks(g, n, [[20, 40, 90, '#cbd5e1'], [150, 60, 110, '#94a3b8'], [90, 30, 60, '#a1a1aa']]); g.fillStyle = n ? '#111' : '#52525b'; g.fillRect(0, 112, 256, 16); g.fillStyle = n ? '#14532d' : '#84cc16'; g.fillRect(60, 98, 90, 14); g.fillStyle = n ? '#fde68a' : '#e5e7eb'; for (let x = 66; x < 146; x += 12) g.fillRect(x, 101, 8, 5); g.strokeStyle = n ? '#000' : '#27272a'; g.beginPath(); g.moveTo(0, 92); g.lineTo(256, 92); g.stroke(); },
	// Toronto
	toronto(g, n) { sky(g, n, ['#8fb8de', '#e2edf6']); for (let i = 0; i < 4; i++) { const x = i * 66 + 4; g.fillStyle = n ? '#22201f' : ['#b45309', '#a8a29e', '#7c2d12', '#d6d3d1'][i]; g.fillRect(x, 60, 56, 68); g.fillStyle = n ? '#171513' : '#44403c'; g.beginPath(); g.moveTo(x - 4, 60); g.lineTo(x + 28, 38); g.lineTo(x + 60, 60); g.fill(); g.fillStyle = n ? (i % 2 ? '#fde68a' : '#0b0b0b') : '#cbd5e1'; g.fillRect(x + 10, 74, 14, 14); g.fillRect(x + 32, 74, 14, 14); } },
	scarborough(g, n) { g.fillStyle = n ? '#141a2a' : '#c9d6e3'; g.fillRect(0, 0, 256, 40); g.fillStyle = n ? '#5f6b80' : '#f8fafc'; g.beginPath(); g.moveTo(0, 128); g.lineTo(0, 46); g.quadraticCurveTo(80, 30, 140, 50); g.quadraticCurveTo(200, 62, 256, 44); g.lineTo(256, 128); g.fill(); g.fillStyle = rgba('#94a3b8', 0.35); g.fillRect(0, 80, 256, 48); g.fillStyle = n ? '#3f3a35' : '#6b5b45'; g.fillRect(0, 118, 256, 10); },
	northYork(g, n) { sky(g, n, ['#8fb8de', '#e2edf6']); blocks(g, n, [[10, 34, 90, '#cbd5e1'], [60, 28, 70, '#bfdbfe'], [170, 40, 100, '#e2e8f0'], [220, 30, 80, '#cbd5e1']]); g.fillStyle = n ? '#1e293b' : '#94a3b8'; g.fillRect(126, 8, 4, 120); g.beginPath(); g.ellipse(128, 44, 9, 5, 0, 0, PI * 2); g.fill(); if (n) { g.fillStyle = '#ef4444'; g.fillRect(127, 6, 2, 2); } },
	bachelor(g, n) { sky(g, n, ['#7fb3df', '#e8f1f8']); water(g, n, 92, '#5b8fb9'); blocks(g, n, [[0, 24, 50, '#94a3b8'], [26, 20, 64, '#cbd5e1'], [50, 30, 44, '#a1a1aa'], [150, 26, 70, '#cbd5e1'], [180, 34, 56, '#94a3b8'], [220, 36, 48, '#e2e8f0']], 92); g.fillStyle = n ? '#1e293b' : '#9ca3af'; g.fillRect(110, 4, 5, 88); g.beginPath(); g.ellipse(112, 40, 10, 6, 0, 0, PI * 2); g.fill(); },
	// Houston
	houston(g, n) { sky(g, n, ['#86c3ef', '#f6efe0']); g.fillStyle = n ? '#1c1c1c' : '#6b7280'; g.fillRect(0, 84, 256, 44); g.fillStyle = n ? '#e5e7eb' : '#f8fafc'; for (let x = 10; x < 256; x += 34) g.fillRect(x, 96, 2, 22); for (const [x, c] of [[20, '#dc2626'], [90, '#f8fafc'], [160, '#1d4ed8']] as const) { g.fillStyle = n ? shade(c, 0.3) : c; g.fillRect(x, 100, 28, 12); g.fillRect(x + 5, 95, 18, 6); } palm(g, 220, 96, 1, n); if (!n) { g.fillStyle = rgba('#ffffff', 0.12); g.fillRect(0, 70, 256, 14); } },
	alief(g, n) { sky(g, n, ['#86c3ef', '#f6efe0']); blocks(g, n, [[0, 70, 46, '#d6c7a1'], [180, 76, 46, '#d6c7a1']], 70); g.fillStyle = n ? '#3f3a35' : '#e7e5e4'; g.fillRect(0, 70, 256, 58); g.fillStyle = n ? '#0e3a5a' : '#38bdf8'; g.beginPath(); g.ellipse(128, 100, 80, 18, 0, 0, PI * 2); g.fill(); g.fillStyle = rgba('#ffffff', 0.4); g.fillRect(80, 98, 30, 2); palm(g, 30, 96, 0.8, n); },
	katy(g, n) { sky(g, n, ['#86c3ef', '#f3efe6']); g.fillStyle = n ? '#14261a' : '#86b56a'; g.fillRect(0, 84, 256, 44); for (let i = 0; i < 3; i++) { const x = 20 + i * 80; g.fillStyle = n ? '#262321' : ['#e7d8c0', '#d6c7a1', '#f1ead8'][i]; g.fillRect(x, 54, 60, 34); g.fillStyle = n ? '#171513' : '#57534e'; g.beginPath(); g.moveTo(x - 6, 54); g.lineTo(x + 30, 34); g.lineTo(x + 66, 54); g.fill(); g.fillStyle = n ? '#fde68a' : '#cbd5e1'; g.fillRect(x + 8, 64, 12, 10); } g.fillStyle = n ? '#1c1c1c' : '#a8a29e'; g.beginPath(); g.ellipse(128, 118, 90, 10, 0, 0, PI * 2); g.fill(); },
	sugarLand(g, n) { sky(g, n, ['#86c3ef', '#f6efe0']); g.fillStyle = n ? '#0e3a5a' : '#38bdf8'; g.fillRect(0, 96, 150, 32); palm(g, 170, 110, 1, n); palm(g, 30, 100, 0.8, n); g.fillStyle = n ? '#14532d' : '#15803d'; g.fillRect(190, 30, 56, 22); g.fillStyle = '#f8fafc'; g.font = '700 9px system-ui, sans-serif'; g.fillText('US-59', 202, 44); g.fillStyle = n ? '#111' : '#52525b'; g.fillRect(214, 52, 3, 50); }
};
const CITY_VIEW: Record<City, string> = { lagos: 'yaba', abuja: 'wuse', ph: 'gra', london: 'london', toronto: 'toronto', houston: 'houston' };
const viewKey = (city: City, variant: string) => (Object.hasOwn(VIEWS, variant) ? variant : CITY_VIEW[city]);

/** overlays: rain streaks, snow, the boots that pass the basement window */
/** rain on the glass: an overcast wash, streaks light and dark (so they read on a pale sky and a dark one), drops */
function paintRain(g: VG) {
	const r = rng(12);
	g.fillStyle = rgba('#7d8a99', 0.2); g.fillRect(0, 0, 256, 256);
	g.lineCap = 'round';
	for (let i = 0; i < 70; i++) {
		const x = r() * 256, y = r() * 256, l = 16 + r() * 14;
		g.strokeStyle = i % 3 ? rgba('#f1f7ff', 0.75) : rgba('#4b5868', 0.55); g.lineWidth = 2 + r();
		g.beginPath(); g.moveTo(x, y); g.lineTo(x - l * 0.25, y + l); g.stroke();
	}
	for (let i = 0; i < 26; i++) {
		const x = r() * 256, y = r() * 256, d = 2.5 + r() * 3;
		g.fillStyle = rgba('#4b5868', 0.45); g.beginPath(); g.arc(x, y, d, 0, PI * 2); g.fill();
		g.fillStyle = rgba('#ffffff', 0.8); g.beginPath(); g.arc(x - d * 0.3, y - d * 0.3, d * 0.45, 0, PI * 2); g.fill();
	}
}
function paintSnow(g: VG) { const r = rng(13); for (let i = 0; i < 120; i++) { g.fillStyle = rgba('#ffffff', 0.6 + r() * 0.4); g.beginPath(); g.arc(r() * 256, r() * 256, 0.8 + r() * 1.8, 0, PI * 2); g.fill(); } }
function paintBoots(g: VG) {
	for (const [x, c] of [[30, '#3b2a20'], [74, '#3b2a20']] as const) {
		g.fillStyle = c; g.fillRect(x, 10, 22, 34); g.beginPath(); g.ellipse(x + 18, 46, 20, 9, 0, 0, PI * 2); g.fill();
		g.fillStyle = '#111827'; g.fillRect(x - 2, 52, 42, 5); g.fillStyle = '#c8a27a'; g.fillRect(x, 16, 22, 3);
	}
	g.fillStyle = '#1e3a8a'; g.fillRect(28, 0, 26, 12); g.fillRect(72, 0, 26, 12);
}

// ---------------------------------------------------------------- geometry buffer
// Boxes and quads with world-metre UVs (u along each face, v up), optionally vertex-coloured,
// merged into one geometry per material: walls need no CSG, just boxes around the openings.

class Buf {
	p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = [];
	private col: [number, number, number] = [1, 1, 1];
	constructor(private U = WALL_U, private V = WALL_V) {}
	color(THREE: Three, hex: string) { const c = new THREE.Color(hex); this.col = [c.r, c.g, c.b]; return this; }
	private quad(o: [number, number, number], a: [number, number, number], b: [number, number, number], nrm: [number, number, number], vertical: boolean) {
		const pts = [o, [o[0] + a[0], o[1] + a[1], o[2] + a[2]], [o[0] + a[0] + b[0], o[1] + a[1] + b[1], o[2] + a[2] + b[2]], [o[0] + b[0], o[1] + b[1], o[2] + b[2]]];
		const la = Math.hypot(...a) || 1, lb = Math.hypot(...b) || 1;
		const ad = a.map((x) => x / la), bd = b.map((x) => x / lb);
		const uv = pts.map((q) => [(q[0] * ad[0] + q[1] * ad[1] + q[2] * ad[2]) / this.U, vertical ? q[1] / this.V : (q[0] * bd[0] + q[1] * bd[1] + q[2] * bd[2]) / this.U]);
		for (const i of [0, 1, 2, 0, 2, 3]) {
			this.p.push(...pts[i]); this.n.push(...nrm); this.u.push(...uv[i]); this.c.push(...this.col);
		}
	}
	/** an axis-aligned box; `skip` drops faces by name (hidden ones) */
	box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, skip = '') {
		if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4 || z1 - z0 < 1e-4) return;
		const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
		if (!skip.includes('px')) this.quad([x1, y0, z1], [0, 0, -dz], [0, dy, 0], [1, 0, 0], true);
		if (!skip.includes('nx')) this.quad([x0, y0, z0], [0, 0, dz], [0, dy, 0], [-1, 0, 0], true);
		if (!skip.includes('pz')) this.quad([x0, y0, z1], [dx, 0, 0], [0, dy, 0], [0, 0, 1], true);
		if (!skip.includes('nz')) this.quad([x1, y0, z0], [-dx, 0, 0], [0, dy, 0], [0, 0, -1], true);
		if (!skip.includes('py')) this.quad([x0, y1, z1], [dx, 0, 0], [0, 0, -dz], [0, 1, 0], false);
		if (!skip.includes('ny')) this.quad([x0, y0, z0], [dx, 0, 0], [0, 0, dz], [0, -1, 0], false);
	}
	/** a floor-facing-up rectangle at height y */
	floor(x0: number, z0: number, x1: number, z1: number, y: number) {
		this.quad([x0, y, z1], [x1 - x0, 0, 0], [0, 0, -(z1 - z0)], [0, 1, 0], false);
	}
	get empty() { return this.p.length === 0; }
	geometry(THREE: Three) {
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
		g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
		g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
		g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
		g.computeBoundingSphere();
		return g;
	}
}

// ---------------------------------------------------------------- openings

interface OpenSpec { sill: number; top: number }
const OPEN: Record<OpeningKind, OpenSpec> = {
	door: { sill: 0, top: 2.05 }, ironDoor: { sill: 0, top: 2.05 }, neighbourDoor: { sill: 0, top: 2.0 }, toiletDoor: { sill: 0, top: 2.0 },
	arch: { sill: 0, top: 2.15 }, stairs: { sill: 0, top: 2.0 },
	louvre: { sill: 0.9, top: 2.1 }, sash: { sill: 0.85, top: 2.1 }, slider: { sill: 0.35, top: 2.25 }, picture: { sill: 0.55, top: 2.2 }, blinds: { sill: 0.9, top: 2.1 }, egress: { sill: 1.45, top: 1.95 }
};
interface Opening {
	i: number;
	kind: OpeningKind;
	/** outer wall index (0 N, 1 E, 2 S, 3 W), or -1 for an interior wall */
	side: number;
	horizontal: boolean;
	/** grid line (cells) and the cell range along it */
	line: number;
	a0: number;
	a1: number;
	sill: number;
	top: number;
	main: boolean;
}
function openingsOf(sh: RoomShape): Opening[] {
	return sh.openings.map((o, i) => {
		const [[x0, z0], [x1, z1]] = o.seg;
		const horizontal = z0 === z1;
		const line = horizontal ? z0 : x0;
		const a0 = horizontal ? Math.min(x0, x1) : Math.min(z0, z1), a1 = horizontal ? Math.max(x0, x1) : Math.max(z0, z1);
		const side = horizontal ? (z0 === 0 ? 0 : z0 === sh.d ? 2 : -1) : x0 === 0 ? 3 : x0 === sh.w ? 1 : -1;
		const spec = OPEN[o.kind] ?? OPEN.door;
		let sill = spec.sill, top = Math.min(spec.top, sh.ceiling - 0.2);
		if (o.kind === 'egress') { sill = sh.ceiling - 0.66; top = sh.ceiling - 0.16; }
		// a slider on an inside wall is a balcony door
		if (o.kind === 'slider' && side < 0) sill = 0.02;
		return { i, kind: o.kind, side, horizontal, line, a0, a1, sill, top, main: !!o.main };
	});
}
const IRON = '#374151';

/** door props in the opening's frame: x along it (centred), z = 0 on the room face, the wall behind (−z) */
function doorRecipe(kind: OpeningKind): Recipe {
	return ({ k, W, H }) => {
		const jt = 0.06, depth = WT + 0.03, zc = -WT / 2;
		const fc = kind === 'ironDoor' ? '#2b2f36' : kind === 'arch' ? '#efe9dc' : '#5b3a24';
		k.box(jt, H + jt, depth, fc, -W / 2 + jt / 2, 0, zc);
		k.box(jt, H + jt, depth, fc, W / 2 - jt / 2, 0, zc);
		k.box(W, jt, depth, fc, 0, H, zc);
		k.box(W - 2 * jt, 0.016, depth, kind === 'arch' ? '#b8892b' : '#6b5b45', 0, 0, zc);
		const lw = W - 2 * jt, lh = H - 0.01;
		if (kind === 'arch') {
			k.box(0.14, 0.16, depth + 0.02, '#e5dccb', 0, H - 0.1, zc);
			k.many(2, (i) => k.tor(0.1, 0.025, '#e5dccb', (i ? 1 : -1) * (lw / 2 - 0.1), H - 0.1, 0.01, { arc: PI / 2, rz: i ? 0 : PI / 2 }));
			return;
		}
		if (kind === 'stairs') {
			k.box(lw, lh, 0.01, '#1c1917', 0, 0.01, -WT + 0.006);
			k.many(4, (i) => k.box(lw, 0.02, 0.06, '#8a5a35', 0, 0.25 + i * 0.25, -WT + 0.04));
			return;
		}
		if (kind === 'ironDoor') {
			// the burglar-proof iron door; behind it, darkness
			k.box(lw, lh, 0.01, '#1c1917', 0, 0.01, -WT + 0.006);
			k.row(Math.max(4, Math.round(lw / 0.12)), 0.022, lh - 0.06, 0.022, IRON, -lw / 2 + 0.05, lw / 2 - 0.05, 0.03, zc + 0.01);
			k.slats(4, lw, 0.05, 0.03, IRON, 0, 0.06, lh - 0.04, zc + 0.01, 0);
			k.box(lw, 0.72, 0.012, '#3f4650', 0, 0.04, zc + 0.026);
			k.many(3, (i) => k.box(0.1, 0.1, 0.006, '#4b5563', -0.2 + i * 0.2, 0.3, zc + 0.034, { rz: PI / 4 }));
			k.box(0.06, 0.08, 0.03, '#b8892b', lw / 2 - 0.12, 1.0, zc + 0.04);
			k.tor(0.022, 0.006, '#9ca3af', lw / 2 - 0.12, 1.09, zc + 0.04, { arc: PI });
			return;
		}
		const leaf = kind === 'toiletDoor' ? '#3b6ea5' : kind === 'neighbourDoor' ? '#8a5a35' : '#7a4e2d';
		k.box(lw, lh, 0.045, leaf, 0, 0.01, zc);
		k.many(4, (i) => k.box(lw / 2 - 0.12, lh / 2 - 0.2, 0.012, shade(leaf, 1.14), ((i % 2) ? 1 : -1) * (lw / 4), 0.12 + (i < 2 ? 0 : lh / 2), zc + 0.028));
		k.cyl(0.014, 0.014, 0.12, '#c9a227', lw / 2 - 0.09, 0.98, zc + 0.05, { rz: PI / 2, cy: true });
		if (kind === 'toiletDoor') {
			k.plane(0.42, 0.13, 'occupied', 0, 1.45, zc + 0.036, { sub: [0, 0.34, 1, 0.66] });
			k.box(0.05, 0.03, 0.03, '#9ca3af', -lw / 2 + 0.08, 1.0, zc + 0.04);
		}
		if (kind === 'neighbourDoor') {
			// a curtain on a string across the door, slippers outside, a mat
			k.cyl(0.006, 0.006, W + 0.1, '#e5e7eb', 0, H + 0.04, 0.1, { rz: PI / 2, cy: true });
			k.cloth(W - 0.02, H - 0.25, 'fabric:ankara', 0, 0.25, 0.09, { folds: 4, amp: 0.03 });
			k.box(W - 0.1, 0.012, 0.36, '#7c2d12', 0, 0, 0.3);
			k.many(2, (i) => k.box(0.09, 0.025, 0.24, i ? '#16a34a' : '#1d4ed8', -0.12 + i * 0.12, 0.012, 0.32, { ry: (i ? -1 : 1) * 0.2 }));
		}
	};
}

/** window props: frame, glass, louvre blades, sashes, sliders, blinds and Lagos burglar bars */
function windowRecipe(kind: OpeningKind, bars: boolean, soot: boolean): Recipe {
	return ({ k, W, ctx }) => {
		const sill = ctx.sill ?? 0.9, top = ctx.top ?? 2.1, h = top - sill, zc = -WT / 2;
		const fc = kind === 'louvre' ? '#e8e2d6' : kind === 'slider' || kind === 'picture' || kind === 'egress' ? '#9ca3af' : '#f8fafc';
		const glass = soot ? '#8f8a7e' : '#bfe3ef';
		k.box(0.05, h, WT + 0.01, fc, -W / 2 + 0.025, sill, zc);
		k.box(0.05, h, WT + 0.01, fc, W / 2 - 0.025, sill, zc);
		k.box(W, 0.05, WT + 0.01, fc, 0, top - 0.05, zc);
		k.box(W + 0.1, 0.035, WT + 0.08, '#d6d3d1', 0, sill - 0.035, zc + 0.04);
		const iw = W - 0.1;
		if (kind === 'louvre') {
			k.slats(Math.max(4, Math.round((h - 0.1) / 0.1)), iw, 0.006, 0.1, glass, 0, sill + 0.07, top - 0.1, zc, 0.55, 'g');
			if (W > 1.1) k.box(0.04, h, WT, fc, 0, sill, zc);
			k.many(2, (i) => k.box(0.012, h - 0.1, 0.02, '#9ca3af', (i ? 1 : -1) * (iw / 2 - 0.02), sill + 0.05, zc + 0.05));
			k.box(0.02, 0.12, 0.02, '#4b5563', iw / 2 - 0.08, sill + h / 2, zc + 0.07, { fine: true });
		} else if (kind === 'sash') {
			k.box(iw, h - 0.06, 0.01, glass, 0, sill + 0.01, zc, { m: 'g' });
			k.box(iw, 0.05, 0.06, fc, 0, sill + h / 2 - 0.025, zc + 0.01);
			k.many(2, (i) => k.box(0.022, h / 2 - 0.05, 0.03, fc, 0, sill + 0.02 + i * (h / 2), zc + (i ? -0.015 : 0.015)));
			k.box(0.08, 0.02, 0.03, '#b8892b', 0, sill + h / 2 + 0.03, zc + 0.04, { fine: true });
		} else if (kind === 'slider') {
			k.box(iw / 2 + 0.03, h - 0.06, 0.012, glass, -iw / 4, sill + 0.01, zc - 0.02, { m: 'g' });
			k.box(iw / 2 + 0.03, h - 0.06, 0.012, glass, iw / 4 - 0.12, sill + 0.01, zc + 0.02, { m: 'g' });
			k.many(2, (i) => k.box(0.04, h - 0.06, 0.04, fc, i ? iw / 2 - 0.12 - iw / 4 + 0.015 : 0.0, sill + 0.01, zc + (i ? 0.02 : -0.02)));
			k.box(0.02, 0.18, 0.03, '#4b5563', -0.08, sill + h / 2, zc + 0.04);
		} else if (kind === 'picture' || kind === 'egress') {
			k.box(iw, h - 0.06, 0.012, glass, 0, sill + 0.01, zc, { m: 'g' });
			k.box(iw, 0.035, 0.04, fc, 0, sill + h * 0.72, zc);
			k.box(0.1, 0.02, 0.03, '#4b5563', 0, sill + 0.1, zc + 0.03, { fine: true });
		} else if (kind === 'blinds') {
			k.box(iw, h - 0.06, 0.01, glass, 0, sill + 0.01, zc, { m: 'g' });
			k.box(iw + 0.04, 0.05, 0.05, '#f8fafc', 0, top - 0.1, 0.03);
			k.slats(Math.max(5, Math.round(h * 0.55 / 0.05)), iw, 0.004, 0.05, '#eef2f6', 0, sill + h * 0.42, top - 0.14, 0.03, 0.35);
			k.cyl(0.003, 0.003, h * 0.6, '#e5e7eb', iw / 2 - 0.05, sill + h * 0.3, 0.06, { fine: true });
		}
		if (bars) {
			k.row(Math.max(3, Math.round(iw / 0.15)), 0.016, h - 0.04, 0.016, IRON, -iw / 2 + 0.07, iw / 2 - 0.07, sill + 0.02, 0.03);
			k.many(2, (i) => k.box(iw, 0.02, 0.016, IRON, 0, i ? top - 0.17 : sill + 0.15, 0.03));
			k.many(2, (i) => k.tor(0.07, 0.008, IRON, (i ? 1 : -1) * iw / 4, sill + h / 2, 0.03, { fine: true }));
		}
	};
}

/** the threshold left when a door's wall is cut away (stubs, partitions); the main door gets a mat */
function thresholdRecipe(depth: number, zc: number, mat: boolean): Recipe {
	return ({ k, W }) => {
		k.box(W - 0.02, 0.016, depth, '#8a7f73', 0, 0, zc);
		k.box(W - 0.08, 0.006, depth - 0.04, '#a39787', 0, 0.016, zc);
		if (mat) {
			k.box(Math.min(0.7, W - 0.2), 0.012, 0.42, '#7c2d12', 0, 0, zc + depth / 2 + 0.26);
			k.box(Math.min(0.6, W - 0.3), 0.004, 0.06, '#facc15', 0, 0.012, zc + depth / 2 + 0.26);
		}
	};
}
/** the roommate's football duvet, laid over the bed it belongs to */
const duvetRecipe: Recipe = ({ k, W, D }) => {
	// laid over the bed's own blanket (top 0.585 at z 0.42): a little wider, deeper and higher, so no face is shared
	const zc = 0.42, dd = D * 0.58 + 0.06, top = 0.61;
	k.box(W - 0.05, top - 0.5, dd, '#f8fafc', 0, 0.5, zc);
	k.box(W - 0.04, top - 0.5 + 0.008, 0.12, '#16a34a', 0, 0.5, zc - dd / 2 + 0.06);
	k.many(7, (i) => k.sph(0.06, '#111827', -W / 2 + 0.2 + ((i * 0.37) % 1) * (W - 0.4), top + 0.003, zc - dd * 0.38 + ((i * 0.61) % 1) * dd * 0.76, { s: [1, 0.12, 1], seg: 6, cy: true }));
	k.sph(0.1, '#f8fafc', W / 2 - 0.28, 0.6, -D / 2 + 0.6, { seg: 8 });
	k.many(3, (i) => k.sph(0.035, '#111827', W / 2 - 0.28 + (i - 1) * 0.06, 0.66, -D / 2 + 0.6 + (i % 2) * 0.05, { seg: 5, fine: true }));
};

// ---------------------------------------------------------------- shell layout
// Every wall is a list of unit edges. Outer edges sit on the room's boundary (the wall box runs
// outward from the grid line, so the room face is exactly on the line); interior edges come from
// shape.walls and are centred on their line. An interior edge between an 'out' zone and the home
// is a facade and behaves like an outer wall (full height when it is a back wall for the view, a
// stub otherwise). An edge between two indoor zones is a partition and is always cut to a stub, so
// it never hides the room behind it. 'out' cells along an outer wall get a 0.9 m parapet unless
// that stretch has an opening (the ngRoom corridor keeps its neighbours' doors).

const SKIRT = 0.08, CAP = 0.03, PARAPET = 0.9, SLAB = 0.12;
const EXT_C = '#cfc8ba', SILL_C = '#e6dfd1', CAP_C = '#3b3833', SLAB_C = '#5a554e', TAPE_C = '#facc15', CORNICE_C = '#f7f4ee';
/** metres of the outside one view canvas covers */
const VIEW_W = 4, VIEW_H = 2;
/** keys whose every colour comes from the tint: mixed tints share one InstancedMesh through instanceColor */
const TINT_MUL: ReadonlySet<string> = new Set(['plasticChair']);
const FACES = ['px', 'nx', 'pz', 'nz', 'py', 'ny'] as const;
type Face = (typeof FACES)[number];
/** the box face whose normal points towards outer-wall index s (0 N, 1 E, 2 S, 3 W) */
const faceTo = (s: number): Face => (s === 0 ? 'nz' : s === 1 ? 'px' : s === 2 ? 'pz' : 'nx');
const only = (f: Face) => FACES.filter((x) => x !== f).join(',');
/** the way a wall item on wall r faces (into the room), as (x, z) */
const FACING: readonly (readonly [number, number])[] = [[0, 1], [-1, 0], [0, -1], [1, 0]];

type EdgeCls = 'outer' | 'facade' | 'part';
interface Edge {
	h: boolean;
	/** grid line: z for horizontal edges, x for vertical ones */
	line: number;
	/** cell index along the line */
	a: number;
	cls: EdgeCls;
	/** outer: the wall index; facade: the side its 'out' zone is on; partition: -1 */
	side: number;
	open: number;
	parapet: boolean;
}
const ek = (h: boolean, line: number, a: number) => `${h ? 'h' : 'v'}${line}|${a}`;
function eachEdge(seg: [[number, number], [number, number]], fn: (h: boolean, line: number, a: number) => void) {
	const [[x0, z0], [x1, z1]] = seg;
	if (z0 === z1) for (let x = Math.min(x0, x1); x < Math.max(x0, x1); x++) fn(true, z0, x);
	else if (x0 === x1) for (let z = Math.min(z0, z1); z < Math.max(z0, z1); z++) fn(false, x0, z);
}
/** the edge a wall item on cell (x, z) and wall r hangs on */
const wallEdgeOf = (x: number, z: number, r: number): [boolean, number, number] => (r === 0 ? [true, z, x] : r === 2 ? [true, z + 1, x] : r === 3 ? [false, x, z] : [false, x + 1, z]);

function edgesOf(sh: RoomShape): Edge[] {
	const { w, d } = sh;
	const openAt = new Map<string, number>();
	sh.openings.forEach((o, i) => eachEdge(o.seg, (h, line, a) => openAt.set(ek(h, line, a), i)));
	const zn = (x: number, z: number): Zone | null => (x < 0 || z < 0 || x >= w || z >= d ? null : zoneAt(sh, x, z));
	const out: Edge[] = [];
	const seen = new Set<string>();
	const push = (e: Omit<Edge, 'open'>) => {
		const k = ek(e.h, e.line, e.a);
		if (seen.has(k)) return;
		seen.add(k);
		out.push({ ...e, open: openAt.get(k) ?? -1 });
	};
	// an 'out' zone with doors of its own (the face-me corridor: the neighbours' doors, the shared
	// toilet) is part of the picture, so the wall between it and the room is cut like a partition
	let corridor = false;
	for (let side = 0; side < 4; side++) {
		const h = side % 2 === 0, L = h ? w : d, line = side === 0 ? 0 : side === 2 ? d : side === 3 ? 0 : w;
		const isOut = (a: number) => (side === 0 ? zn(a, 0) : side === 2 ? zn(a, d - 1) : side === 3 ? zn(0, a) : zn(w - 1, a)) === 'out';
		let openOut = false;
		for (let a = 0; a < L; a++) if (isOut(a) && openAt.has(ek(h, line, a))) openOut = true;
		if (openOut) corridor = true;
		for (let a = 0; a < L; a++) push({ h, line, a, cls: 'outer', side, parapet: isOut(a) && !openOut });
	}
	for (const seg of sh.walls)
		eachEdge(seg, (h, line, a) => {
			if (h ? line <= 0 || line >= d || a < 0 || a >= w : line <= 0 || line >= w || a < 0 || a >= d) return;
			const ao = (h ? zn(a, line - 1) : zn(line - 1, a)) === 'out'; // north / west cell
			const bo = (h ? zn(a, line) : zn(line, a)) === 'out'; // south / east cell
			if (ao !== bo && !corridor) push({ h, line, a, cls: 'facade', side: h ? (ao ? 0 : 2) : ao ? 3 : 1, parapet: false });
			else push({ h, line, a, cls: 'part', side: -1, parapet: false });
		});
	return out;
}

/** takes an object out of the shadow pass */
const noShadow = (o: Obj) => o.traverse((m) => { m.castShadow = false; });

/** where an opening's props stand: centre of its room face, turned so +z points into the room */
interface Frame { x: number; z: number; ry: number; nx: number; nz: number; W: number; cls: EdgeCls; side: number }
function frameOf(o: Opening, e: Edge | undefined): Frame {
	const along = ((o.a0 + o.a1) / 2) * CELL, W = (o.a1 - o.a0) * CELL, L = o.line * CELL;
	const cls: EdgeCls = e?.cls ?? (o.side >= 0 ? 'outer' : 'part');
	const side = e ? e.side : o.side;
	const [nx, nz] = cls === 'part' || side < 0 ? (o.horizontal ? [0, 1] : [1, 0]) : [-SIDE_N[side][0], -SIDE_N[side][1]];
	const off = cls === 'facade' ? IT / 2 : 0;
	return { x: (o.horizontal ? along : L) + nx * off, z: (o.horizontal ? L : along) + nz * off, ry: Math.atan2(nx, nz), nx, nz, W, cls, side };
}
/** wall items: high band under the ceiling, mid band at eye level */
function wallY(it: HomeItem | undefined, ceiling: number) {
	const H = it?.h ?? 0.5;
	if (it?.band === 'high') return ceiling - 0.2 - H;
	return Math.min(ceiling - 0.3 - H, Math.max(0.5, 1.45 - H / 2));
}

/** a merged set of flat discs (light pools, blob shadows): colour fades from the centre to the rim */
function discs(THREE: Three, list: { x: number; z: number; r: number; c: [number, number, number, number] }[], y: number, alpha: boolean, clip?: [number, number]) {
	const n = 14, pos: number[] = [], col: number[] = [];
	// a light pool stays on the floor: clipped to the room's rectangle, never spilling past the walls
	const cx = (v: number) => (clip ? Math.max(0, Math.min(clip[0], v)) : v), cz = (v: number) => (clip ? Math.max(0, Math.min(clip[1], v)) : v);
	for (const d of list) {
		const rim = alpha ? [d.c[0], d.c[1], d.c[2], 0] : [0, 0, 0];
		const mid = alpha ? d.c : d.c.slice(0, 3);
		for (let i = 0; i < n; i++) {
			const a0 = (i / n) * PI * 2, a1 = ((i + 1) / n) * PI * 2;
			pos.push(cx(d.x), y, cz(d.z), cx(d.x + Math.cos(a1) * d.r), y, cz(d.z + Math.sin(a1) * d.r), cx(d.x + Math.cos(a0) * d.r), y, cz(d.z + Math.sin(a0) * d.r));
			col.push(...mid, ...rim, ...rim);
		}
	}
	const g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
	g.setAttribute('color', new THREE.Float32BufferAttribute(col, alpha ? 4 : 3));
	g.computeBoundingSphere();
	return g;
}

/** wall texture: the paint colour over grain, the flavour decal and a gloss dado (hospital green) */
function paintWallIn(g: CanvasRenderingContext2D, p: WallPaint, flavour: string, ceiling: number) {
	paintWall(g, flavour);
	g.globalCompositeOperation = 'multiply';
	g.fillStyle = p.color;
	g.fillRect(0, 0, 256, 256);
	g.globalCompositeOperation = 'source-over';
	if (p.dado) {
		const y = 256 - ((p.dado.h * ceiling) / WALL_V) * 256;
		g.fillStyle = p.dado.color; g.fillRect(0, y, 256, 256 - y);
		g.fillStyle = rgba('#ffffff', 0.18); g.fillRect(0, y + 4, 256, 3);
		g.fillStyle = shade(p.dado.color, 0.7); g.fillRect(0, y - 2, 256, 3);
	}
}

// ---------------------------------------------------------------- the room

const PAINT_FALLBACK: Pick<WallPaint, 'color'> = { color: '#efece4' };
const FLOOR_FALLBACK: Pick<FloorFinish, 'color' | 'pattern'> = { color: '#9a968e', pattern: 'cement' };

interface Place {
	x: number; y: number; z: number; ry: number;
	/** wall items: the edge they hang on and the way they face */
	edge: [boolean, number, number] | null;
	facing: [number, number] | null;
	/** window items: the opening; utility: the main door's opening */
	open: number;
	/** picking box, axis-aligned in room space: centre x, base y, centre z, size x, y, z */
	box: [number, number, number, number, number, number];
	/** where its light pool lands */
	floor: [number, number];
	/** light height for a point light */
	lightY: number;
}
interface Rec {
	id: number; key: string; at: At; tint: number; ghost: boolean; sig: string;
	it: HomeItem | undefined; obj: Obj; proxy: Mesh; place: Place;
	/** shown at this view angle (wall items on cut walls are hidden) */
	vis: boolean;
}
interface FixedRec { obj: Obj; edge: [boolean, number, number] | null; facing: [number, number] | null; open: number; top: number; meter: boolean; grid: boolean; idx: number; key: string; proxy: Mesh | null }
interface OpenRec { full: Obj | null; sill: Obj | null }

/**
 * Builds a RoomView into a scene. The room is centred on the origin; grid cell (x, z) has its min
 * corner at root-local (x·0.5, 0, z·0.5). Call setTime once a minute (and on a NEPA change),
 * setYaw at the camera tween's midpoint, setView after every server or draft change, setGhosts for
 * try-before-you-buy, and dispose on unmount. `version` goes up whenever the picture changes, so
 * a render-on-demand stage can compare it (and refresh the shadow map, which is not auto-updated).
 */
export function buildRoom(THREE: Three, view0: RoomView, opts: RoomOpts = {}): RoomHandle {
	if (opts.RoundedBoxGeometry) setRoundedBox(opts.RoundedBoxGeometry);
	const tier = opts.tier ?? 'high';
	const lod: PieceLod = tier === 'low' ? 'low' : 'high';
	const winter = !!opts.winter;
	const instancing = opts.instancing !== false;
	const canvasOk = hasCanvas();

	const scene = new THREE.Scene();
	const root = new THREE.Group();
	root.name = 'room';
	scene.add(root);
	const mk = (name: string) => { const g = new THREE.Group(); g.name = name; root.add(g); return g; };
	const shellG = mk('shell'), wallsG = mk('walls'), propsG = mk('props'), piecesG = mk('pieces'), fxG = mk('fx'), proxyG = mk('proxies');

	// lights: a hemisphere, the sun, and on the high tier exactly two point lights (switched by intensity only)
	const hemi = new THREE.HemisphereLight(0xffffff, 0xcdbf9e, 1);
	const sun = new THREE.DirectionalLight(0xffffff, 1.4);
	scene.add(hemi, sun, sun.target);
	if (tier === 'high') {
		sun.castShadow = true;
		sun.shadow.mapSize.set(1024, 1024);
		sun.shadow.bias = -0.0006;
		sun.shadow.normalBias = 0.045;
	}
	const points: THREE_NS.PointLight[] = [];
	if (tier === 'high')
		for (let i = 0; i < 2; i++) {
			const p = new THREE.PointLight(0xffc98a, 0, 5, 1.6);
			p.name = `lamp${i}`;
			points.push(p);
			root.add(p);
		}

	// everything the room owns on the GPU (template geometry belongs to the piece cache)
	const geos = new Set<THREE_NS.BufferGeometry>();
	const own = <T extends THREE_NS.BufferGeometry>(g: T) => (geos.add(g), g);
	const freeGeo = (g: THREE_NS.BufferGeometry | null | undefined) => { if (g && geos.delete(g)) g.dispose(); };
	const ownFin = new Set<string>(), ownView = new Set<string>();
	const grad = gradientMap(THREE);
	const paintMat = new THREE.MeshToonMaterial({ gradientMap: grad });
	const featMat = new THREE.MeshToonMaterial({ gradientMap: grad });
	const floorMat = new THREE.MeshToonMaterial({ gradientMap: grad, vertexColors: true });
	const viewMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
	const overMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
	const bootsMat = new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.3 });
	// light on the floor brightens what is there (dst × (1 + c)) instead of adding a haze: a lamp pool on a
	// navy rug reads as a lit navy rug, not a grey smudge, and pale tiles never burn to white
	const lightBlend = { vertexColors: true, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 } as const;
	const patchMat = new THREE.MeshBasicMaterial(lightBlend);
	const poolMat = new THREE.MeshBasicMaterial(lightBlend);
	const blobMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
	const proxyMat = new THREE.MeshBasicMaterial({ color: 0xff00ff });
	const ownedMats: THREE_NS.Material[] = [paintMat, featMat, floorMat, viewMat, overMat, bootsMat, patchMat, poolMat, blobMat, proxyMat];
	const proxyGeo = own(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));

	let view = view0;
	let yaw = 0;
	let tNow = opts.now ?? Date.now();
	let powerOn = opts.powerOn ?? true;
	let lastNight: boolean | null = null;
	let overlay: 'rain' | 'snow' | null = null;
	let soloId: number | null = null;
	let disposed = false;
	const state = { blackout: false, gen: false, night: false, rain: false };

	// ------------------------------------------------------------ shell state (rebuilt when the housing changes)
	interface Shell {
		key: string; hr: HousingRoom; sh: RoomShape; ops: Opening[]; frames: Frame[]; edges: Edge[]; edgeAt: Map<string, Edge>;
		W: number; D: number; ceiling: number; flavour: string; pop: boolean; main: Opening | undefined; vk: string;
	}
	let S!: Shell;
	const fixed: FixedRec[] = [];
	const openRecs: OpenRec[] = [];
	const recs = new Map<number, Rec>();
	let floorMesh: Mesh | null = null, slabMesh: Mesh | null = null;
	let wallShell: Mesh | null = null, wallPaint: Mesh | null = null, wallFeat: Mesh | null = null;
	let viewMesh: Mesh | null = null, overMesh: Mesh | null = null, bootsMesh: Mesh | null = null;
	let poolMesh: Mesh | null = null, blobMesh: Mesh | null = null;
	const patches: Mesh[] = [];
	const bounds = new THREE.Box3();
	const entry: [number, number] = [0, 0];
	/** the cell just inside the main door; `entry` is the nearest free cell to it */
	const door: [number, number, number, number] = [0, 0, 0, 1];
	const bulbAt: [number, number] = [0, 0];
	const info = { shape: '', variant: '', window: 'louvre' as OpeningKind, ceiling: 2.7, w: 0, d: 0 };

	const cam = () => CAM_DIRS[yaw];
	const edgeHeight = (e: Edge) => (e.cls === 'part' ? STUB : isBack(e.side, yaw) ? (e.parapet ? PARAPET : S.ceiling) : STUB);
	const openFull = (i: number) => { const f = S.frames[i]; return !!f && f.cls !== 'part' && isBack(f.side, yaw); };
	/** wall-hung things show when their wall stands full behind them and they face the camera */
	function onWallVisible(edge: [boolean, number, number] | null, facing: [number, number] | null, top: number) {
		if (!edge || !facing) return true;
		const e = S.edgeAt.get(ek(...edge));
		if (!e) return true;
		const c = cam();
		return edgeHeight(e) >= top - 0.05 && facing[0] * c[0] + facing[1] * c[1] > 0;
	}
	function clearProps() {
		for (const f of fixed) { releasePiece(f.obj); f.obj.removeFromParent(); f.proxy?.removeFromParent(); }
		fixed.length = 0;
		for (const o of openRecs) for (const x of [o.full, o.sill]) if (x) { releasePiece(x); x.removeFromParent(); }
		openRecs.length = 0;
	}

	function layout() {
		clearProps();
		const hr = housingRoom(view.city, view.housing);
		const sh = resolveShape(hr.shape, hr.variant, hr.window);
		const ops = openingsOf(sh);
		const edges = edgesOf(sh);
		const edgeAt = new Map(edges.map((e) => [ek(e.h, e.line, e.a), e] as const));
		const frames = ops.map((o) => {
			let e: Edge | undefined;
			const [[x0, z0], [x1, z1]] = sh.openings[o.i].seg;
			if (z0 === z1) e = edgeAt.get(ek(true, z0, Math.min(x0, x1)));
			else e = edgeAt.get(ek(false, x0, Math.min(z0, z1)));
			return frameOf(o, e);
		});
		const W = sh.w * CELL, D = sh.d * CELL;
		const flavour = hr.flavour === 'flood' || (hr.flavour && hr.flavour !== 'dark' && !view.flavourClean) ? hr.flavour : '';
		S = { key: `${view.city}|${view.housing}`, hr, sh, ops, frames, edges, edgeAt, W, D, ceiling: sh.ceiling, flavour, pop: sh.fixed.some((f) => f.key === 'popCornice'), main: ops.find((o) => o.main), vk: viewKey(view.city, hr.variant) };
		Object.assign(info, { shape: hr.shape, variant: hr.variant, window: hr.window, ceiling: sh.ceiling, w: sh.w, d: sh.d });
		root.position.set(-W / 2, 0, -D / 2);
		bounds.set(new THREE.Vector3(-W / 2 - WT, -SLAB, -D / 2 - WT), new THREE.Vector3(W / 2 + WT, sh.ceiling + CAP, D / 2 + WT));
		const ext = Math.max(W, D) / 2 + 1.5, sc = sun.shadow.camera;
		sc.left = sc.bottom = -ext; sc.right = sc.top = ext; sc.near = 0.5; sc.far = 40;
		sc.updateProjectionMatrix();
		// the cell inside the main door, where the avatar stands
		if (S.main) {
			const f = frames[S.main.i], o = S.main;
			if (o.horizontal) { entry[0] = o.a0; entry[1] = o.line + (f.nz > 0 ? 0 : -1); }
			else { entry[0] = o.line + (f.nx > 0 ? 0 : -1); entry[1] = o.a0; }
			entry[0] = Math.max(0, Math.min(sh.w - 1, entry[0]));
			entry[1] = Math.max(0, Math.min(sh.d - 1, entry[1]));
		}
		door[0] = entry[0]; door[1] = entry[1];
		// the landlord's bulb hangs from the first hook, or over the middle of the room
		const hk = sh.hooks[0];
		bulbAt[0] = hk ? (hk[0] + 0.5) * CELL : W / 2; bulbAt[1] = hk ? (hk[1] + 0.5) * CELL : D / 2;
		if (S.main) { const f = frames[S.main.i]; door[2] = Math.sign(f.nx); door[3] = Math.sign(f.nz); }

		// floor: one merged mesh across every zone, UVs in world metres; 'out' cells a shade darker
		freeGeo(floorMesh?.geometry);
		floorMesh?.removeFromParent();
		const fb = new Buf(FLOOR_M, FLOOR_M);
		for (let z = 0; z < sh.d; z++) {
			let x = 0;
			while (x < sh.w) {
				const out = zoneAt(sh, x, z) === 'out';
				let x1 = x + 1;
				while (x1 < sh.w && (zoneAt(sh, x1, z) === 'out') === out) x1++;
				fb.color(THREE, out ? '#c4bfb6' : '#ffffff').floor(x * CELL, z * CELL, x1 * CELL, (z + 1) * CELL, 0);
				x = x1;
			}
		}
		floorMesh = new THREE.Mesh(own(fb.geometry(THREE)), floorMat);
		floorMesh.name = 'floor';
		floorMesh.receiveShadow = true;
		shellG.add(floorMesh);

		// the slab under the room, and the tape round your corner on a rank-0 floor
		freeGeo(slabMesh?.geometry);
		slabMesh?.removeFromParent();
		const sb = new Buf();
		sb.color(THREE, SLAB_C).box(-WT, -SLAB, -WT, W + WT, 0, D + WT, 'py,ny');
		if (sh.fixed.some((f) => f.key === 'tapeOutline')) {
			const mine = sh.zones.find((zz) => zz.zone === 'mine');
			if (mine) {
				const [x0, z0, x1, z1] = [mine.x * CELL, mine.z * CELL, (mine.x + mine.w) * CELL, (mine.z + mine.d) * CELL], t = 0.05, y = 0.003;
				sb.color(THREE, TAPE_C);
				if (x0 > 0.01) sb.box(x0, 0, z0, x0 + t, y, z1, 'ny');
				if (x1 < W - 0.01) sb.box(x1 - t, 0, z0, x1, y, z1, 'ny');
				if (z0 > 0.01) sb.box(x0, 0, z0, x1, y, z0 + t, 'ny');
				if (z1 < D - 0.01) sb.box(x0, 0, z1 - t, x1, y, z1, 'ny');
			}
		}
		slabMesh = new THREE.Mesh(own(sb.geometry(THREE)), kindMat(THREE, 'o'));
		slabMesh.name = 'slab';
		// its sides face outward: a shadow there is a prop's ghost on the outside of the room
		slabMesh.receiveShadow = false;
		shellG.add(slabMesh);

		// landlord and host props
		const addFixed = (obj: Obj, rec: Partial<FixedRec> = {}) => {
			propsG.add(obj);
			// the host's TV and the landlord's fan run on the grid too: off (and still) when NEPA takes light
			const grid = obj.children.some((c) => c.userData.anim === 'spin' || c.userData.anim === 'screen');
			fixed.push({ obj, edge: rec.edge ?? null, facing: rec.facing ?? null, open: rec.open ?? -1, top: rec.top ?? 0, meter: !!rec.meter, grid, idx: rec.idx ?? fi, key: sh.fixed[fi]?.key ?? '', proxy: null });
		};
		let fi = -1;
		for (const f of sh.fixed) {
			fi++;
			const [x, z, r] = f.at;
			const cx = (x + 0.5) * CELL, cz = (z + 0.5) * CELL;
			if (f.fp[0] > 0 && f.fp[1] > 0) {
				const un: [number, number] = r % 2 ? [f.fp[1], f.fp[0]] : [f.fp[0], f.fp[1]];
				const o = buildFixed(THREE, f.key, un, { lod });
				o.position.set((x + f.fp[0] / 2) * CELL, 0, (z + f.fp[1] / 2) * CELL);
				o.rotation.y = (-r * PI) / 2;
				addFixed(o, { meter: f.key === 'meterBox' });
				// update 3: a kitchen's shelf or wall cupboards hang on the wall behind it, shown with that wall like any wall
				// item (on a wall cut away for the camera they would float); not a use target of their own (idx -1)
				const ow = buildFixedWall(THREE, f.key, un, { lod });
				if (ow) {
					ow.position.copy(o.position);
					ow.rotation.y = o.rotation.y;
					noShadow(ow);
					const bx = r === 1 ? x + f.fp[0] - 1 : r === 3 ? x : x + (f.fp[0] >> 1), bz = r === 0 ? z : r === 2 ? z + f.fp[1] - 1 : z + (f.fp[1] >> 1);
					addFixed(ow, { edge: wallEdgeOf(bx, bz, r), facing: [FACING[r][0], FACING[r][1]], top: FIXED_WALL_TOP, idx: -1 });
				}
				continue;
			}
			switch (f.key) {
				case 'popCornice':
				case 'tapeOutline':
					break; // part of the shell
				case 'extensionBox':
				case 'neighbourSlippers': {
					const o = buildFixed(THREE, f.key, [1, 1], { lod });
					o.position.set(cx, 0, cz);
					o.rotation.y = (-r * PI) / 2;
					addFixed(o);
					break;
				}
				case 'meterOld': {
					// on a wall that is always cut (the face-me corridor's side of the room), the meter moves
					// across the corridor to the first standing wall it faces, so it is never lost
					let [mx, mz, mr]: [number, number, number] = [x, z, r];
					const cut = (xx: number, zz: number, rr: number) => { const e = edgeAt.get(ek(...wallEdgeOf(xx, zz, rr))); return !e || e.cls === 'part' || e.open >= 0; };
					if (cut(x, z, r)) {
						const [fx, fz] = FACING[r];
						for (let n = 1; n < Math.max(sh.w, sh.d); n++) {
							const xx = x + fx * n, zz = z + fz * n;
							if (xx < 0 || zz < 0 || xx >= sh.w || zz >= sh.d) break;
							if (!cut(xx, zz, (r + 2) % 4)) { [mx, mz, mr] = [xx, zz, (r + 2) % 4]; break; }
						}
					}
					const [h, line, a] = wallEdgeOf(mx, mz, mr), e = edgeAt.get(ek(h, line, a)), [fx, fz] = FACING[mr];
					const off = e && e.cls !== 'outer' ? IT / 2 : 0;
					const o = buildFixed(THREE, f.key, [1, 1], { lod });
					o.position.set((mx + 0.5) * CELL + fx * off, 1.0, (mz + 0.5) * CELL + fz * off);
					o.rotation.y = (-mr * PI) / 2;
					addFixed(o, { edge: [h, line, a], facing: [fx, fz], top: 1.55, meter: true });
					break;
				}
				case 'acVent': {
					// a supply register high on its wall, shown with the wall like any wall item
					const [h, line, a] = wallEdgeOf(x, z, r), [fx, fz] = FACING[r];
					const e = edgeAt.get(ek(h, line, a)), off = (e && e.cls !== 'outer' ? IT / 2 : 0) + 0.005;
					const o = buildFixed(THREE, f.key, [1, 1], { lod });
					o.position.set(h ? (a + 0.5) * CELL : line * CELL + fx * off, sh.ceiling - 0.3, h ? line * CELL + fz * off : (a + 0.5) * CELL);
					o.rotation.y = (-r * PI) / 2;
					noShadow(o);
					addFixed(o, { edge: [h, line, a], facing: [fx, fz], top: sh.ceiling - 0.1 });
					break;
				}
				case 'landlordFan': {
					const o = buildFixed(THREE, f.key, [1, 1], { lod });
					o.position.set(cx, sh.ceiling - (itemOf('fanCeiling')?.h ?? 0.4), cz);
					noShadow(o); // its blades' shadow would sit on the bed as two dark blobs
					addFixed(o);
					break;
				}
				case 'roommateFlag': {
					const o = buildPiece(THREE, 'flag', { lod });
					const p = placeOf('flag', [x, z, r]);
					o.position.set(p.x, p.y, p.z);
					o.rotation.y = p.ry;
					addFixed(o, { edge: p.edge, facing: p.facing, top: p.y + (itemOf('flag')?.h ?? 0.6) });
					break;
				}
				case 'baseboardHeater': {
					const along = r % 2 === 1, len = (along ? sh.d : sh.w) * CELL;
					const o = buildRecipe(THREE, `baseboard|${len}|${along ? 'v' : 'h'}`, FIXED.baseboard, { W: along ? 0.08 : len, D: along ? len : 0.08, H: 0.2 }, { lod });
					o.position.set(along ? (r === 3 ? 0.06 : W - 0.06) : W / 2, 0, along ? D / 2 : r === 0 ? 0.06 : D - 0.06);
					addFixed(o);
					break;
				}
				case 'julietRail': {
					const i = ops.findIndex((o) => !o.horizontal === (r % 2 === 1) && o.line === (r === 1 ? x + 1 : r === 2 ? z + 1 : r === 0 ? z : x) && (o.horizontal ? x : z) >= o.a0 && (o.horizontal ? x : z) < o.a1);
					if (i < 0) break;
					const fr = frames[i];
					const o = buildRecipe(THREE, `juliet|${fr.W}`, FIXED.julietRail, { W: fr.W, D: 0, H: 1 }, { lod });
					o.position.set(fr.x - fr.nx * (WT + 0.1), Math.max(0, ops[i].sill - 0.08), fr.z - fr.nz * (WT + 0.1));
					o.rotation.y = fr.ry;
					addFixed(o, { open: i });
					break;
				}
				case 'clothesline': {
					const [h, line, a] = wallEdgeOf(x, z, r);
					const e = edgeAt.get(ek(h, line, a));
					if (e && e.cls !== 'part') {
						// hangs on that wall, three cells long
						const n = Math.min(3, (h ? sh.w : sh.d) - a), along = (a + n / 2) * CELL, [fx, fz] = FACING[r];
						const o = buildFixed(THREE, f.key, [n, 1], { lod });
						const off = e.cls === 'facade' ? IT / 2 : 0;
						o.position.set(h ? along : line * CELL + fx * off, 0, h ? line * CELL + fz * off : along);
						o.rotation.y = (-r * PI) / 2;
						addFixed(o, { edge: [h, line, a], facing: [fx, fz], top: 1.7 });
					} else {
						// runs along the corridor in direction r until a wall
						const dx = [0, 1, 0, -1][r], dz = [-1, 0, 1, 0][r];
						let n = 1;
						while (n < 12) {
							const nx = x + dx * n, nz = z + dz * n;
							if (nx < 0 || nz < 0 || nx >= sh.w || nz >= sh.d) break;
							const [hh, ll, aa] = wallEdgeOf(x + dx * (n - 1), z + dz * (n - 1), r);
							const ee = edgeAt.get(ek(hh, ll, aa));
							if (ee && ee.open < 0) break;
							n++;
						}
						// nothing to hook it to at the ends when those walls are cut: it stands on two sticks, kept to
						// the room's side of the corridor so the far stick is not planted in front of a door
						const o = buildFixed(THREE, 'clotheslinePoles', [n, 1], { lod });
						const inb = (xx: number, zz: number) => xx >= 0 && zz >= 0 && xx < sh.w && zz < sh.d;
						const sd = inb(x + dz, z - dx) && zoneAt(sh, x + dz, z - dx) !== 'out' ? 1 : -1, off = 0.16;
						o.position.set(cx + (dx * (n - 1) * CELL) / 2 + dz * sd * off, 0, cz + (dz * (n - 1) * CELL) / 2 - dx * sd * off);
						o.rotation.y = Math.atan2(-dz, dx);
						addFixed(o);
					}
					break;
				}
				case 'footballDuvet': {
					const bed = sh.fixed.find((b) => b.key === 'roommateBed');
					if (!bed) break;
					const br = bed.at[2], un: [number, number] = br % 2 ? [bed.fp[1], bed.fp[0]] : [bed.fp[0], bed.fp[1]];
					const o = buildRecipe(THREE, `duvet|${un[0]}x${un[1]}`, duvetRecipe, { W: un[0] * CELL, D: un[1] * CELL, H: 0.6 }, { lod });
					o.position.set((bed.at[0] + bed.fp[0] / 2) * CELL, 0, (bed.at[1] + bed.fp[1] / 2) * CELL);
					o.rotation.y = (-br * PI) / 2;
					addFixed(o);
					break;
				}
				default: {
					const o = buildFixed(THREE, f.key, [1, 1], { lod });
					o.position.set(cx, 0, cz);
					o.rotation.y = (-r * PI) / 2;
					addFixed(o);
				}
			}
		}

		// doors and windows: the full prop for standing walls, a threshold when the wall is cut
		const soot = hr.flavour === 'soot' && !view.flavourClean;
		ops.forEach((o, i) => {
			const fr = frames[i];
			const rec: OpenRec = { full: null, sill: null };
			const W2 = Math.round(fr.W * 100) / 100;
			if (fr.cls !== 'part') {
				const door = isDoorKind(o.kind);
				const ck = door ? `door|${o.kind}|${W2}|${o.top}` : `win|${o.kind}|${W2}|${o.sill}|${o.top}|${hr.bars ? 1 : 0}|${soot ? 1 : 0}`;
				const recipe = door ? doorRecipe(o.kind) : windowRecipe(o.kind, !!hr.bars, soot);
				const full = buildRecipe(THREE, ck, recipe, { W: fr.W, D: 0, H: o.top, ctx: { sill: o.sill, top: o.top, span: fr.W } }, { lod });
				full.position.set(fr.x, 0, fr.z);
				full.rotation.y = fr.ry;
				// frames and doors sit in the wall, which casts nothing: their shadows would be draw calls for nothing
				noShadow(full);
				propsG.add(full);
				rec.full = full;
			}
			if (isDoorKind(o.kind) || o.sill < 0.1) {
				const depth = fr.cls === 'outer' ? WT + 0.03 : IT + 0.04, zc = fr.cls === 'outer' ? -WT / 2 : fr.cls === 'facade' ? -IT / 2 : 0;
				const s = buildRecipe(THREE, `sill|${W2}|${depth}|${zc}|${o.main ? 1 : 0}`, thresholdRecipe(depth, zc, o.main), { W: fr.W, D: 0, H: 0.02 }, { lod });
				s.position.set(fr.x, 0, fr.z);
				s.rotation.y = fr.ry;
				noShadow(s);
				propsG.add(s);
				rec.sill = s;
			}
			openRecs.push(rec);
		});
	}

	/** paint, feature wall and floor finishes; painters fall back to flat colours without a DOM */
	function finishes() {
		releasePainters(ownFin);
		const p = paintOf(view.paint) ?? paintOf(S.hr.paint) ?? (PAINT_FALLBACK as WallPaint);
		const fl = floorOf(view.floor) ?? floorOf(S.hr.floor) ?? (FLOOR_FALLBACK as FloorFinish);
		const fp = view.feature ? paintOf(view.feature.paint) : undefined;
		const setMap = (m: THREE_NS.MeshToonMaterial, tex: THREE_NS.Texture | null, hex: string) => {
			if (!!m.map !== !!tex) m.needsUpdate = true;
			m.map = tex;
			m.color.set(tex ? '#ffffff' : hex);
		};
		const dadoKey = p.dado ? `|${S.ceiling}` : '';
		setMap(paintMat, painter(THREE, ownFin, `wall|${view.paint}|${S.flavour}${dadoKey}`, 256, 256, (g) => paintWallIn(g, p, S.flavour, S.ceiling)), p.color);
		// a fresh feature paint covers damp, soot and mould, but the flood mark runs across it too
		const fl2 = S.flavour === 'flood' ? 'flood' : '';
		if (fp) setMap(featMat, painter(THREE, ownFin, `feat|${view.feature!.paint}${fp.dado ? `|${S.ceiling}` : ''}|${fl2}`, 256, 256, (g) => { if (fp.pattern) { paintFeature(THREE, g, fp); if (fl2) paintDecal(g, fl2); } else paintWallIn(g, fp, fl2, S.ceiling); }), fp.color);
		setMap(floorMat, painter(THREE, ownFin, `floor|${view.floor}`, 256, 256, (g) => FLOOR_PAINT[fl.pattern](g, fl.color)), fl.color);
		skirtC = shade(p.color, 0.62);
		featSkirtC = fp ? shade(fp.color, 0.62) : skirtC;
		// the flood left its mud on the skirting too
		if (S.flavour === 'flood') skirtC = featSkirtC = '#6e5c40';
	}
	let skirtC = '#8a8478', featSkirtC = skirtC;

	/** the walls for this view angle, and everything whose visibility follows them */
	function walls() {
		for (const m of [wallShell, wallPaint, wallFeat, viewMesh, overMesh, bootsMesh]) if (m) { freeGeo(m.geometry); m.removeFromParent(); }
		wallShell = wallPaint = wallFeat = viewMesh = overMesh = bootsMesh = null;
		const { W, D, ceiling, ops } = S;
		const shell = new Buf(), paintB = new Buf(), featB = new Buf();
		const featSide = view.feature ? view.feature.wall : -1;
		const lines = new Map<string, Edge[]>();
		for (const e of S.edges) {
			const k = `${e.h ? 'h' : 'v'}${e.line}`;
			const l = lines.get(k);
			if (l) l.push(e); else lines.set(k, [e]);
		}
		for (const list of lines.values()) {
			list.sort((a, b) => a.a - b.a);
			let i = 0;
			while (i < list.length) {
				const e0 = list[i], H = edgeHeight(e0);
				let j = i + 1;
				while (j < list.length && list[j].a === list[j - 1].a + 1 && list[j].cls === e0.cls && list[j].side === e0.side && list[j].open === e0.open && edgeHeight(list[j]) === H) j++;
				run(list.slice(i, j), H);
				i = j;
			}
		}
		function run(r: Edge[], H: number) {
			const e0 = r[0], last = r[r.length - 1], h = e0.h, L = e0.line * CELL;
			let a0 = e0.a * CELL, a1 = (last.a + 1) * CELL;
			let p0: number, p1: number;
			if (e0.cls === 'outer') {
				[p0, p1] = e0.side === 0 || e0.side === 3 ? [L - WT, L] : [L, L + WT];
				// the corners belong to the north and south walls
				if (h && e0.a === 0) a0 -= WT;
				if (h && last.a === S.sh.w - 1) a1 += WT;
			} else [p0, p1] = [L - IT / 2, L + IT / 2];
			// faces: room faces take paint; outer faces, ends and the out side of a facade are render
			const roomFaces: Face[] = e0.cls === 'outer' ? [faceTo((e0.side + 2) % 4)] : e0.cls === 'facade' ? [faceTo((e0.side + 2) % 4)] : h ? ['pz', 'nz'] : ['px', 'nx'];
			const target = e0.cls === 'outer' && e0.side === featSide ? featB : paintB;
			const sk = target === featB ? featSkirtC : skirtC;
			const box = (y0: number, y1: number, cap: boolean, col: string) => {
				if (y1 - y0 < 1e-3) return;
				const [x0, x1, z0, z1] = h ? [a0, a1, p0, p1] : [p0, p1, a0, a1];
				shell.color(THREE, col).box(x0, y0, z0, x1, y1, z1, [...roomFaces, ...(cap ? ['py'] : []), ...(y0 < 1e-3 ? ['ny'] : [])].join(','));
				for (const f of roomFaces) target.box(x0, y0, z0, x1, y1, z1, only(f));
				if (cap) shell.color(THREE, CAP_C).box(x0, y1, z0, x1, y1 + CAP, z1, 'ny');
			};
			const o = e0.open >= 0 ? ops[e0.open] : null;
			if (!o || H <= o.sill + 1e-3) box(0, H, true, EXT_C);
			else {
				if (o.sill > 1e-3) box(0, o.sill, false, SILL_C);
				if (o.top < H - 1e-3) box(o.top, H, true, EXT_C);
				// an opening that reaches the end of a north or south wall still needs the corner post
				if (e0.cls === 'outer' && h) {
					const post = (q0: number, q1: number) => {
						shell.color(THREE, EXT_C).box(q0, 0, p0, q1, H, p1, 'ny,py');
						shell.color(THREE, CAP_C).box(q0, H, p0, q1, H + CAP, p1, 'ny');
					};
					if (e0.a === 0) post(-WT, 0);
					if (last.a === S.sh.w - 1) post(S.W, S.W + WT);
				}
			}
			// skirting (not across doorways), and the POP cornice on full Nigerian walls
			const [x0, x1, z0, z1] = h ? [a0, a1, p0, p1] : [p0, p1, a0, a1];
			for (const f of roomFaces) {
				const out = f[0] === 'p' ? 1 : -1, axisZ = f[1] === 'z';
				const at = axisZ ? (out > 0 ? z1 : z0) : out > 0 ? x1 : x0;
				const slab = (y0: number, y1: number, depth: number, col: string) => {
					const [q0, q1] = out > 0 ? [at, at + depth] : [at - depth, at];
					if (axisZ) shell.color(THREE, col).box(x0 + (e0.cls === 'outer' && h && e0.a === 0 ? WT : 0), y0, q0, x1 - (e0.cls === 'outer' && h && last.a === S.sh.w - 1 ? WT : 0), y1, q1, 'ny');
					else shell.color(THREE, col).box(q0, y0, z0, q1, y1, z1, 'ny');
				};
				if (!o || o.sill > 1e-3) slab(0, Math.min(SKIRT, H), 0.012, sk);
				if (S.pop && H >= ceiling - 1e-3) { slab(ceiling - 0.1, ceiling, 0.035, CORNICE_C); slab(ceiling - 0.16, ceiling - 0.1, 0.015, CORNICE_C); }
			}
		}
		const add = (b: Buf, mat: THREE_NS.Material, name: string) => {
			if (b.empty) return null;
			const m = new THREE.Mesh(own(b.geometry(THREE)), mat);
			m.name = name;
			// walls take furniture shadows but cast none: a wall shadowing itself at a grazing sun is acne
			m.receiveShadow = true;
			wallsG.add(m);
			return m;
		};
		wallShell = add(shell, kindMat(THREE, 'o'), 'wallShell');
		// the shell is the outside render, caps and trims: walls cast nothing, so a prop's shadow would
		// land on the outer face of a stub as a ghost
		if (wallShell) wallShell.receiveShadow = false;
		wallPaint = add(paintB, paintMat, 'wallPaint');
		wallFeat = add(featB, featMat, 'wallFeature');

		// door and window props
		openRecs.forEach((r, i) => {
			const full = openFull(i);
			if (r.full) r.full.visible = full;
			if (r.sill) r.sill.visible = !full;
		});
		// window views behind the glass of standing outer windows: one merged mesh, plus overlays
		const vpos: number[] = [], vuv: number[] = [], opos: number[] = [], ouv: number[] = [];
		let egress: Frame | null = null;
		ops.forEach((o, i) => {
			const fr = S.frames[i];
			if (fr.cls !== 'outer' || !isWindowKind(o.kind) || !openFull(i)) return;
			const w = fr.W - 0.06, hh = o.top - o.sill - 0.04, tx = fr.nz, tz = -fr.nx;
			const quad = (pos: number[], uv: number[], back: number, u0: number, u1: number, v0: number, v1: number) => {
				const cx = fr.x - fr.nx * back, cz = fr.z - fr.nz * back, y0 = o.sill + 0.02, y1 = y0 + hh;
				const P = [[cx - tx * w / 2, y0, cz - tz * w / 2], [cx + tx * w / 2, y0, cz + tz * w / 2], [cx + tx * w / 2, y1, cz + tz * w / 2], [cx - tx * w / 2, y1, cz - tz * w / 2]];
				const U = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
				for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...P[k]); uv.push(...U[k]); }
			};
			const span = Math.min(1, w / VIEW_W), uc = 0.5 + (((fr.x + fr.z) % 2) - 1) * 0.12, u0 = Math.max(0, Math.min(1 - span, uc - span / 2));
			// the horizon sits in the lower part of the window: rooftops and skyline, not just sky
			const vs = Math.min(1, hh / VIEW_H), v0 = o.kind === 'egress' ? 0.02 : Math.max(0, Math.min(1 - vs, 0.1)), v1 = v0 + vs;
			quad(vpos, vuv, WT + 0.04, u0, u0 + span, v0, v1);
			quad(opos, ouv, WT + 0.02, 0, w / 1.5, 0, hh / 1.5);
			if (o.kind === 'egress') egress = fr;
		});
		const flat = (pos: number[], uv: number[]) => {
			const g = new THREE.BufferGeometry();
			g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
			g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map(() => 0), 3));
			g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
			g.computeVertexNormals();
			g.computeBoundingSphere();
			return own(g);
		};
		if (vpos.length) {
			viewMesh = new THREE.Mesh(flat(vpos, vuv), viewMat);
			viewMesh.name = 'views';
			viewMat.side = THREE.DoubleSide;
			fxG.add(viewMesh);
			overMesh = new THREE.Mesh(flat(opos, ouv), overMat);
			overMesh.name = 'weather';
			overMat.side = THREE.DoubleSide;
			overMesh.renderOrder = 1;
			fxG.add(overMesh);
		}
		const eg = egress as Frame | null;
		if (eg && S.hr.variant === 'scarborough' && canvasOk) {
			bootsMat.map = painter(THREE, ownView, 'ov|boots', 128, 64, paintBoots, false);
			bootsMat.needsUpdate = true;
			// big enough to read as boots and jeans at phone size: half the egress window's height
			const g = own(new THREE.PlaneGeometry(0.46, 0.23));
			bootsMesh = new THREE.Mesh(g, bootsMat);
			bootsMesh.name = 'boots';
			const egOp = ops[S.frames.indexOf(eg)];
			bootsMesh.position.set(eg.x - eg.nx * (WT + 0.03), (egOp?.sill ?? 1.5) + 0.135, eg.z - eg.nz * (WT + 0.03));
			bootsMesh.rotation.y = eg.ry;
			bootsMesh.userData.frame = eg;
			bootsMesh.visible = false;
			fxG.add(bootsMesh);
		}
		applyOverlay();
		// fixed props hung on walls follow their wall
		for (const f of fixed) f.obj.visible = f.open >= 0 ? openFull(f.open) : onWallVisible(f.edge, f.facing, f.top);
	}

	function applyOverlay() {
		const london = view.city === 'london', snow = winter && (london || view.city === 'toronto');
		const rain = london && fnv1a(`rain|${Math.floor(tNow / 86_400_000)}`) % 100 < 55;
		overlay = snow ? 'snow' : rain ? 'rain' : null;
		// (SOUND: the room's rain on the window is heard too, RoomStage's status)
		state.rain = overlay === 'rain';
		if (!overMesh) return;
		const tex = overlay && canvasOk ? painter(THREE, ownView, `ov|${overlay}`, 256, 256, overlay === 'snow' ? paintSnow : paintRain) : null;
		if (overMat.map !== tex) { overMat.map = tex; overMat.needsUpdate = true; }
		overMesh.visible = !!tex;
	}

	// ------------------------------------------------------------ pieces
	const degree = () => (view.uni ? `B.Sc. ${CAMPUS.depts[view.uni.dept]?.name ?? view.uni.dept} · ${view.uni.cls}` : undefined);
	function ctxOf(id: number, key: string, at: At): PieceCtx {
		const it = itemOf(key);
		if (it && layerOf(it) === 'window') {
			const o = S.ops[at[0]], f = S.frames[at[0]];
			return o && f ? { span: f.W, sill: o.sill, top: o.top } : {};
		}
		if (key === 'gradPhoto') return { degree: degree() };
		if (key === 'net') return { drop: Math.round((S.ceiling - (it?.h ?? 1.9)) * 100) / 100 };
		if (key === 'bookshelf') return { id };
		return {};
	}
	function placeOf(key: string, at: At): Place {
		const it = itemOf(key);
		const layer = it ? layerOf(it) : 'floor';
		const H = it?.h ?? 0.5;
		const [x, z, r] = at;
		const ry = (-r * PI) / 2;
		if (layer === 'wall') {
			const L = Math.max(1, it?.fp[0] ?? 1);
			const [h, line, a] = wallEdgeOf(x, z, r);
			const e = S.edgeAt.get(ek(h, line, a));
			const off = (e && e.cls !== 'outer' ? IT / 2 : 0) + 0.01;
			const [fx, fz] = FACING[r];
			const along = ((h ? x : z) + L / 2) * CELL;
			const px = h ? along : line * CELL + fx * off, pz = h ? line * CELL + fz * off : along;
			const y = wallY(it, S.ceiling), len = L * CELL, dep = 0.1, bh = Math.max(H, 0.12);
			const box: Place['box'] = h ? [px, y, pz + (fz * dep) / 2, len, bh, dep] : [px + (fx * dep) / 2, y, pz, dep, bh, len];
			return { x: px, y, z: pz, ry, edge: [h, line, a], facing: [fx, fz], open: -1, box, floor: [px + fx * 0.7, pz + fz * 0.7], lightY: y + H / 2 };
		}
		if (layer === 'window' || layer === 'utility') {
			const i = layer === 'window' ? x : (S.main?.i ?? 0);
			const o = S.ops[i], f = S.frames[i];
			if (!o || !f) return { x: 0, y: 0, z: 0, ry: 0, edge: null, facing: null, open: -1, box: [0, 0, 0, 0.1, 0.1, 0.1], floor: [0, 0], lightY: 1 };
			const tx = f.nz, tz = -f.nx;
			if (layer === 'window') {
				const box: Place['box'] = [f.x + f.nx * 0.08, o.sill, f.z + f.nz * 0.08, Math.abs(tx) * f.W + Math.abs(f.nx) * 0.16, o.top - o.sill + 0.2, Math.abs(tz) * f.W + Math.abs(f.nz) * 0.16];
				return { x: f.x, y: 0, z: f.z, ry: f.ry, edge: null, facing: [f.nx, f.nz], open: i, box, floor: [f.x + f.nx, f.z + f.nz], lightY: 1.5 };
			}
			// the prepaid meter: on the wall beside the main door
			const s = f.W / 2 + 0.3, px = f.x + tx * s + f.nx * 0.01, pz = f.z + tz * s + f.nz * 0.01;
			return { x: px, y: 1.3, z: pz, ry: f.ry, edge: null, facing: [f.nx, f.nz], open: i, box: [px + f.nx * 0.05, 1.3, pz + f.nz * 0.05, Math.abs(tx) * 0.3 + 0.1, 0.3, Math.abs(tz) * 0.3 + 0.1], floor: [px, pz], lightY: 1.4 };
		}
		const [fw, fd] = it ? footprint(it, r) : [1, 1];
		const cx = (x + fw / 2) * CELL, cz = (z + fd / 2) * CELL;
		const y = layer === 'ceiling' ? S.ceiling - H : layer === 'rug' ? 0.004 : 0;
		const box: Place['box'] = [cx, y, cz, fw * CELL, layer === 'rug' ? 0.03 : Math.max(H, 0.06), fd * CELL];
		return { x: cx, y, z: cz, ry, edge: null, facing: null, open: -1, box, floor: [cx, cz], lightY: layer === 'ceiling' ? S.ceiling - H * 0.6 : Math.max(0.3, H * 0.85) };
	}
	function applyPlace(rec: Rec) {
		const p = rec.place;
		rec.obj.position.set(p.x, p.y, p.z);
		rec.obj.rotation.set(0, p.ry, 0);
		rec.obj.updateMatrix();
		const [bx, by, bz, sx, sy, sz] = p.box;
		rec.proxy.position.set(bx, by, bz);
		rec.proxy.scale.set(Math.max(sx, 0.05), Math.max(sy, 0.03), Math.max(sz, 0.05));
		rec.proxy.updateMatrix();
	}
	function applyVis(rec: Rec) {
		const layer = rec.it ? layerOf(rec.it) : 'floor';
		const p = rec.place;
		rec.vis = layer === 'wall' ? onWallVisible(p.edge, p.facing, p.y + (rec.it?.h ?? 0.5)) : layer === 'window' || layer === 'utility' ? openFull(p.open) : true;
		rec.obj.visible = rec.vis && !rec.obj.userData.batched;
		rec.proxy.layers.set(rec.vis ? 1 : 2);
		rec.proxy.userData.hidden = !rec.vis;
	}
	function upsert(id: number, key: string, at: At, tint: number, ghost: boolean) {
		const ctx = ctxOf(id, key, at);
		const sig = `${key}|${tint}|${ctx.span ?? ''}|${ctx.sill ?? ''}|${ctx.top ?? ''}|${ctx.degree ?? ''}|${ctx.id ?? ''}|${ctx.drop ?? ''}`;
		let rec = recs.get(id);
		if (rec && rec.sig !== sig) { drop(rec); rec = undefined; }
		if (!rec) {
			const obj = buildPiece(THREE, key, { tint, ghost, lod, ctx });
			obj.userData.id = id;
			// wall, window and utility pieces hang on walls that cast nothing, rugs are flat, and a ceiling
			// piece's shadow (a chandelier's rings on the dining table, a net over the bed) reads as a pattern
			const lay = itemOf(key) ? layerOf(itemOf(key)!) : 'floor';
			if (lay !== 'floor') noShadow(obj);
			piecesG.add(obj);
			const proxy = new THREE.Mesh(proxyGeo, proxyMat);
			proxy.visible = false;
			proxy.matrixAutoUpdate = false;
			proxyG.add(proxy);
			const it = itemOf(key);
			rec = { id, key, at, tint, ghost, sig, it, obj, proxy, place: placeOf(key, at), vis: true };
			proxy.userData = { id, key, layer: it ? layerOf(it) : 'floor', ghost, hidden: false };
			recs.set(id, rec);
		}
		if (rec.ghost !== ghost) { setGhost(THREE, rec.obj, ghost); rec.ghost = ghost; rec.proxy.userData.ghost = ghost; }
		rec.at = at;
		rec.place = placeOf(key, at);
		applyPlace(rec);
	}
	function drop(rec: Rec) {
		releasePiece(rec.obj);
		rec.obj.removeFromParent();
		rec.proxy.removeFromParent();
		recs.delete(rec.id);
	}

	// ------------------------------------------------------------ instancing: 4+ identical copies share one InstancedMesh
	interface Batch { meshes: THREE_NS.InstancedMesh[]; recs: Rec[] }
	let batches: Batch[] = [];
	const m4 = new THREE.Matrix4();
	function unbatch() {
		for (const b of batches) {
			for (const m of b.meshes) { m.removeFromParent(); m.dispose(); }
			for (const r of b.recs) { r.obj.userData.batched = false; r.obj.visible = r.vis; }
		}
		batches = [];
	}
	function fillBatch(b: Batch) {
		const src = b.recs[0].obj.children as Mesh[];
		b.meshes.forEach((im, k) => {
			src[k].updateMatrix();
			b.recs.forEach((r, i) => { r.obj.updateMatrix(); im.setMatrixAt(i, m4.multiplyMatrices(r.obj.matrix, src[k].matrix)); });
			im.instanceMatrix.needsUpdate = true;
			im.computeBoundingSphere();
		});
	}
	function rebatch() {
		unbatch();
		if (!instancing) return;
		const groups = new Map<string, Rec[]>();
		for (const r of recs.values()) {
			if (r.ghost || r.id === soloId || !r.vis || !r.it) continue;
			const layer = layerOf(r.it);
			if ((layer !== 'floor' && layer !== 'rug' && layer !== 'ceiling') || !instanceable(r.obj)) continue;
			const k = `${TINT_MUL.has(r.key) ? `${r.key}|${lod}` : r.obj.userData.ck}|${r.obj.userData.powered}`;
			const l = groups.get(k);
			if (l) l.push(r); else groups.set(k, [r]);
		}
		for (const list of groups.values()) {
			if (list.length < 4) continue;
			const base = list.find((r) => r.tint === 0) ?? list[0];
			list.splice(list.indexOf(base), 1);
			list.unshift(base);
			const meshes = (base.obj.children as Mesh[]).map((src) => {
				const im = new THREE.InstancedMesh(src.geometry, src.material, list.length);
				im.name = `batch:${base.key}`;
				im.castShadow = src.castShadow;
				im.receiveShadow = src.receiveShadow;
				if (TINT_MUL.has(base.key)) {
					const tints = base.it?.tints ?? [];
					const b0 = new THREE.Color(hexOf(tints[base.tint] ?? '#ffffff'));
					const c = new THREE.Color();
					list.forEach((r, i) => {
						c.set(hexOf(tints[r.tint] ?? '#ffffff'));
						c.setRGB(c.r / Math.max(0.02, b0.r), c.g / Math.max(0.02, b0.g), c.b / Math.max(0.02, b0.b));
						im.setColorAt(i, c);
					});
					if (im.instanceColor) im.instanceColor.needsUpdate = true;
				}
				piecesG.add(im);
				return im;
			});
			const b: Batch = { meshes, recs: list };
			fillBatch(b);
			for (const r of list) { r.obj.userData.batched = true; r.obj.visible = false; }
			batches.push(b);
		}
	}

	// ------------------------------------------------------------ time of day, NEPA, lamps
	const white = new THREE.Color(0xffffff), tmpC = new THREE.Color(), gndC = new THREE.Color();
	const MOON_SKY = new THREE.Color('#9db2f0'), MOON_GND = new THREE.Color('#2c3658'), BULB_SKY = new THREE.Color('#fff0d6'), BULB_GND = new THREE.Color('#c2ae92'), BULB_KEY = new THREE.Color('#ffe2b0');
	/** the owner stands on the free cell nearest the main door: never inside the stairs, a fixed prop, a piece or a hanging net */
	function placeEntry() {
		const { w, d } = S.sh;
		const busy = new Uint8Array(w * d);
		const mark = (x0: number, z0: number, fw: number, fd: number) => {
			for (let z = Math.max(0, z0); z < Math.min(d, z0 + fd); z++) for (let x = Math.max(0, x0); x < Math.min(w, x0 + fw); x++) busy[z * w + x] = 1;
		};
		for (const f of S.sh.fixed) if (f.fp[0] > 0 && f.fp[1] > 0) mark(f.at[0], f.at[1], f.fp[0], f.fp[1]);
		// tall things (a wardrobe, the fridge, a net hung to the floor) hide whoever stands just behind them
		const tall = new Uint8Array(w * d);
		for (const r of recs.values()) {
			if (!r.it) continue;
			const layer = layerOf(r.it);
			// a ceiling piece that hangs down past head height (the mosquito net, draped to the floor) is in the way too
			const hangs = layer === 'ceiling' && S.ceiling - (r.it.h ?? 0) < 1.9;
			if (layer !== 'floor' && !hangs) continue;
			const [fw, fd] = footprint(r.it, r.at[2]);
			mark(r.at[0], r.at[1], fw, fd);
			if (hangs || (r.it.h ?? 0) >= 1.4) {
				for (let z = Math.max(0, r.at[1]); z < Math.min(d, r.at[1] + fd); z++) for (let x = Math.max(0, r.at[0]); x < Math.min(w, r.at[0] + fw); x++) tall[z * w + x] = 1;
			}
		}
		/** a tall piece within three cells between this cell and the camera: the owner would be seen through or behind it */
		const [cx, cz] = CAM_DIRS[yaw];
		const behind = (x: number, z: number) => {
			for (let k = 1; k <= 3; k++) {
				for (const [ax, az] of [[k, k], [k, k - 1], [k - 1, k]] as const) {
					const nx = x + ax * cx, nz = z + az * cz;
					if (nx >= 0 && nz >= 0 && nx < w && nz < d && tall[nz * w + nx]) return true;
				}
			}
			return false;
		};
		// walk out from the door (through pieces, never through walls); the best free cell is near the
		// door and in front of it, so at the foot of the stairs rather than beside them
		const dist = new Int16Array(w * d).fill(-1), q: [number, number][] = [[door[0], door[1]]];
		dist[door[1] * w + door[0]] = 0;
		let best = Infinity;
		entry[0] = door[0]; entry[1] = door[1];
		for (let i = 0; i < q.length; i++) {
			const [x, z] = q[i], k = dist[z * w + x];
			if (0.4 * k > best) break;
			if (!busy[z * w + x]) {
				const score = k - 0.6 * ((x - door[0]) * door[2] + (z - door[1]) * door[3]) + (behind(x, z) ? 4 : 0);
				if (score < best) { best = score; entry[0] = x; entry[1] = z; }
			}
			for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
				const nx = x + dx, nz = z + dz;
				if (nx < 0 || nz < 0 || nx >= w || nz >= d || dist[nz * w + nx] >= 0) continue;
				const e = S.edgeAt.get(dx ? ek(false, Math.max(x, nx), z) : ek(true, Math.max(z, nz), x));
				if (e && e.open < 0) continue;
				dist[nz * w + nx] = k + 1;
				q.push([nx, nz]);
			}
		}
	}
	function afterPieces() {
		placeEntry();
		for (const r of recs.values()) applyVis(r);
		applyTime();
		blobs();
		root.updateMatrixWorld(true);
		handle.version++;
	}
	function lightOf(r: Rec) { return r.it?.fx.light ?? 0; }
	function applyTime() {
		const L = lightingAt(view.city, tNow, winter);
		const live = [...recs.values()].filter((r) => !r.ghost);
		const genRec = live.find((r) => r.key === 'gen' || r.key === 'genBig');
		const gen = !powerOn && !!genRec && view.genOn;
		const backup = !powerOn && !gen && live.some((r) => r.key === 'solar' || r.key === 'inverter');
		const blackout = !powerOn && !gen && !backup;
		Object.assign(state, { blackout, gen, night: L.night });
		const dark = S.hr.flavour === 'dark' ? 0.72 : 1;

		// sky light: at night the landlord's bulb fills the room warm (from above, and bounced off the
		// floor so the walls read); a blackout drops it to a cool moonlight that still shows the room
		let hemiI = L.hemi * dark;
		tmpC.set(L.sky);
		gndC.set(L.ground);
		let sunI = L.sunIntensity * (dark < 1 ? 0.5 : 1), bulb = false;
		sun.color.set(L.sun);
		if (blackout && L.lamps > 0) {
			hemiI += (0.78 * dark - hemiI) * L.lamps;
			tmpC.lerp(MOON_SKY, L.lamps);
			gndC.lerp(MOON_GND, L.lamps);
			// the moon through the windows: a soft key light, so shapes keep their sides
			if (L.moon) { sun.color.copy(MOON_SKY); sunI = Math.max(sunI, 0.7 * L.lamps); }
		} else if (L.lamps > 0) {
			hemiI += 0.85 * L.lamps * dark;
			tmpC.lerp(BULB_SKY, 0.85 * L.lamps);
			gndC.lerp(BULB_GND, 0.8 * L.lamps);
			// the ceiling bulb as a soft key straight above: tops lighter than sides, a shadow under each piece
			if (L.lamps > sunI) { sun.color.copy(BULB_KEY); sunI = 0.5 * L.lamps * dark; bulb = true; }
		}
		hemi.color.copy(tmpC);
		hemi.groundColor.copy(gndC);
		hemi.intensity = hemiI;
		sun.intensity = sunI;
		if (bulb) sun.position.set(1.5, 12, 2.5);
		else sun.position.set(L.sunDir[0] * 12, Math.max(0.5, L.sunDir[1] * 12), L.sunDir[2] * 12);

		// window views: day and night are two paintings; the hour is a colour multiply
		if (lastNight !== L.night) {
			lastNight = L.night;
			releasePainters(ownView);
			const tex = canvasOk ? painter(THREE, ownView, `view|${S.vk}|${L.night ? 1 : 0}`, 256, 128, (g) => VIEWS[S.vk](g, L.night), false) : null;
			if (!!viewMat.map !== !!tex) viewMat.needsUpdate = true;
			viewMat.map = tex;
			applyOverlay();
			if (bootsMesh) bootsMat.map = painter(THREE, ownView, 'ov|boots', 128, 64, paintBoots, false);
		}
		if (viewMat.map) viewMat.color.set(L.night ? '#c9d0f0' : L.sky).lerp(white, L.night ? 0.25 : 0.5);
		else viewMat.color.set(L.night ? '#1b2440' : L.sky);

		// power per piece: lights follow the clock, appliances the grid, rechargeables neither
		for (const r of recs.values()) {
			const it = r.it;
			if (!it) continue;
			const isLight = lightOf(r) > 0, needs = !!it.W || isLight || layerOf(it) === 'utility';
			if (!needs) continue;
			setPowered(THREE, r.obj, (!!it.self || !blackout) && (!isLight || L.lamps > 0.05));
		}
		for (const f of fixed) if (f.meter || f.grid) setPowered(THREE, f.obj, !blackout);
		if (genRec) setRunning(genRec.obj, gen);
		if (canvasOk) drawClock(Math.floor(L.hour), Math.floor((L.hour % 1) * 60));

		// lamps: two point lights on the brightest powered ones, light pools under every powered one
		const lit = [...recs.values()].filter((r) => lightOf(r) > 0 && r.obj.userData.powered !== false).sort((a, b) => lightOf(b) - lightOf(a) || a.id - b.id);
		// a point light no lamp needs becomes the landlord's ceiling bulb: bright under it, dimmer in the corners
		let bulbOn = false;
		points.forEach((p, i) => {
			const r = lit[i];
			if (!r) {
				if (!bulbOn && !blackout && L.lamps > 0.05) {
					bulbOn = true;
					p.position.set(bulbAt[0], S.ceiling - 0.35, bulbAt[1]);
					p.distance = Math.max(S.W, S.D) * 1.2; p.decay = 1.1; p.color.copy(BULB_KEY);
					// a bare bulb fills a small room on its own: scaled by the room's size
					p.intensity = L.lamps * dark * Math.max(1.1, Math.min(2.0, 0.9 + 0.08 * Math.max(S.W, S.D)));
				} else p.intensity = 0;
				return;
			}
			const q = r.place;
			p.position.set(q.edge ? q.x + (q.facing?.[0] ?? 0) * 0.3 : q.x, q.lightY, q.edge ? q.z + (q.facing?.[1] ?? 0) * 0.3 : q.z);
			p.distance = 5; p.decay = 1.6; p.color.set(0xffc98a);
			p.intensity = L.lamps * (2.2 + 1.2 * lightOf(r));
		});
		if (bulbOn) hemi.intensity = Math.max(L.hemi * dark, hemi.intensity - 0.35 * L.lamps * dark);
		freeGeo(poolMesh?.geometry);
		poolMesh?.removeFromParent();
		poolMesh = null;
		if (lit.length && L.lamps > 0.05) {
			const warm = new THREE.Color('#ffcf7a');
			poolMesh = new THREE.Mesh(own(discs(THREE, lit.map((r) => ({ x: r.place.floor[0], z: r.place.floor[1], r: 0.6 + 0.3 * lightOf(r), c: [warm.r, warm.g, warm.b, 1] as [number, number, number, number] })), 0.005, false, [S.W, S.D])), poolMat);
			poolMesh.name = 'pools';
			poolMat.color.setScalar(Math.min(1, L.lamps * 0.95));
			fxG.add(poolMesh);
		}

		// window light patches: each opening projected on the floor along the light (at most 4)
		for (const m of patches) { freeGeo(m.geometry); m.removeFromParent(); }
		patches.length = 0;
		const strength = (L.moon && blackout ? Math.max(L.patch, 0.16) : L.patch) * (dark < 1 ? 0.6 : 1);
		if (strength > 0.01) {
			// multiplies the lit floor: about ×1.5 in the sun, a blue ×1.3–1.7 under the moon
			const pc = new THREE.Color(L.patchColor).multiplyScalar(Math.min(0.36, strength) * (L.moon ? 3.2 : 0.9));
			const dir = L.sunDir;
			const wins = S.ops.map((o, i) => ({ o, i, f: S.frames[i] })).filter((w) => w.f.cls === 'outer' && isWindowKind(w.o.kind)).sort((a, b) => Number(openFull(b.i)) - Number(openFull(a.i))).slice(0, 4);
			for (const { o, f } of wins) {
				const g = patchGeo(o, f, dir, pc);
				if (!g) continue;
				const m = new THREE.Mesh(own(g), patchMat);
				m.name = 'patch';
				m.renderOrder = 2;
				fxG.add(m);
				patches.push(m);
			}
		}
		rebatch();
		// the lights as the clock set them, then the sleep dim on top (setDim)
		baseLight.hemi = hemi.intensity;
		baseLight.sun = sun.intensity;
		baseLight.points = points.map((p) => p.intensity);
		applyDim();
		handle.version++;
	}
	/** the lights' intensities before the sleep dim (setDim multiplies them) */
	const baseLight: { hemi: number; sun: number; points: number[] } = { hemi: 1, sun: 1, points: [] };
	let dimK = 1;
	function applyDim() {
		hemi.intensity = baseLight.hemi * dimK;
		sun.intensity = baseLight.sun * dimK;
		points.forEach((p, i) => (p.intensity = (baseLight.points[i] ?? p.intensity) * dimK));
	}
	/** the floor quad a window's light makes, in bands for louvres and blinds */
	function patchGeo(o: Opening, f: Frame, dir: [number, number, number], pc: THREE_NS.Color) {
		const tx = f.nz, tz = -f.nx;
		// light travels against the sun; keep it going into the room so north windows still glow
		let lx = -dir[0], lz = -dir[2];
		const ly = -Math.max(0.25, dir[1]);
		const tc = lx * tx + lz * tz;
		const nc = Math.max(0.35, Math.abs(lx * f.nx + lz * f.nz));
		lx = tc * tx + nc * f.nx; lz = tc * tz + nc * f.nz;
		// a low sun would throw the patch across the room: the window head lands at most 2.4 m in
		const reach = (Math.min(o.top, S.ceiling) / -ly) * Math.hypot(lx, lz);
		if (reach > 2.4) { lx *= 2.4 / reach; lz *= 2.4 / reach; }
		// louvre blades and blind slats stripe the light; a sash's meeting rail and a picture window's transom cut it in two
		const bands = o.kind === 'louvre' ? 7 : o.kind === 'blinds' ? 9 : o.kind === 'sash' || o.kind === 'picture' ? 3 : 1;
		const pos: number[] = [], col: number[] = [];
		const { W, D } = S;
		const at = (s: number, y: number): [number, number, number] => {
			const k = y / -ly;
			const x = f.x + tx * s * (f.W / 2 - 0.05) + lx * k, z = f.z + tz * s * (f.W / 2 - 0.05) + lz * k;
			return [Math.max(0, Math.min(W, x)), 0.006, Math.max(0, Math.min(D, z))];
		};
		const h0 = o.sill, h1 = Math.min(o.top, S.ceiling);
		for (let b = 0; b < bands; b++) {
			let y0 = h0 + ((h1 - h0) * b) / bands, y1 = h0 + ((h1 - h0) * (b + 1)) / bands;
			if (bands === 3) { const mid = h0 + (h1 - h0) * 0.5; [y0, y1] = b === 0 ? [h0, mid - 0.04] : b === 1 ? [mid - 0.04, mid + 0.04] : [mid + 0.04, h1]; }
			const k = bands === 3 ? (b === 1 ? 0 : b ? 0.9 : 1) : bands > 2 ? (b % 2 ? 0.35 : 1) : 1;
			if (k === 0) continue;
			const q = [at(-1, y0), at(1, y0), at(1, y1), at(-1, y1)];
			// brightest by the window, fading as it reaches into the room
			const f0 = 1 - 0.55 * (b / bands), f1 = 1 - 0.55 * ((b + 1) / bands), fk = [f0, f0, f1, f1];
			for (const i of [0, 2, 1, 0, 3, 2]) { pos.push(...q[i]); col.push(pc.r * k * fk[i], pc.g * k * fk[i], pc.b * k * fk[i]); }
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
		g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
		g.computeBoundingSphere();
		patchMat.side = THREE.DoubleSide;
		return g;
	}
	/** low tier: soft blob shadows under floor pieces, merged into one mesh */
	function blobs() {
		freeGeo(blobMesh?.geometry);
		blobMesh?.removeFromParent();
		blobMesh = null;
		if (tier !== 'low') return;
		const list: { x: number; z: number; r: number; c: [number, number, number, number] }[] = [];
		for (const r of recs.values()) {
			if (!r.it || layerOf(r.it) !== 'floor' || !r.vis) continue;
			list.push({ x: r.place.x, z: r.place.z, r: Math.max(r.place.box[3], r.place.box[5]) * 0.62, c: [0, 0, 0, r.ghost ? 0.12 : 0.3] });
		}
		if (!list.length) return;
		blobMesh = new THREE.Mesh(own(discs(THREE, list, 0.002, true)), blobMat);
		blobMesh.name = 'blobs';
		fxG.add(blobMesh);
	}

	// ------------------------------------------------------------ the handle
	const handle: RoomHandle = {
		scene, root, bounds, sun, state, entry, info,
		pieces: new Map(),
		proxies: [],
		version: 0,
		setView(v: RoomView) {
			if (disposed) return;
			const prev = view;
			view = v;
			const finish = (x: RoomView) => `${x.paint}|${x.floor}|${x.feature?.wall ?? ''}|${x.feature?.paint ?? ''}|${x.flavourClean}`;
			if (`${v.city}|${v.housing}` !== S.key || (prev.flavourClean !== v.flavourClean)) { lastNight = null; layout(); finishes(); walls(); }
			else if (finish(v) !== finish(prev)) { finishes(); walls(); }
			const keep = new Set<number>();
			for (const p of v.pieces) {
				keep.add(p.id);
				upsert(p.id, p.key, p.at, p.tint ?? 0, false);
			}
			for (const r of [...recs.values()]) {
				if (!r.ghost && !keep.has(r.id)) drop(r);
				else if (r.ghost) upsert(r.id, r.key, r.at, r.tint, true);
			}
			syncMaps();
			afterPieces();
		},
		setYaw(i: number) {
			if (disposed) return;
			yaw = ((Math.round(i) % 4) + 4) % 4;
			walls();
			afterPieces();
		},
		setDim(k: number) {
			if (disposed) return;
			const v = Math.max(0, Math.min(1, Number.isFinite(k) ? k : 1));
			if (v === dimK) return;
			dimK = v;
			applyDim();
			handle.version++;
		},
		setTime(t: number, on: boolean) {
			if (disposed) return;
			const dayChanged = Math.floor(t / 86_400_000) !== Math.floor(tNow / 86_400_000);
			tNow = t;
			powerOn = on;
			if (dayChanged) applyOverlay();
			applyTime();
		},
		setGhosts(list: Ghost[]) {
			if (disposed) return;
			const keep = new Set<number>();
			for (const g of list) {
				if (!(g.tmp < 0)) continue;
				keep.add(g.tmp);
				upsert(g.tmp, g.key, g.at, g.tint ?? 0, true);
			}
			for (const r of [...recs.values()]) if (r.ghost && !keep.has(r.id)) drop(r);
			syncMaps();
			afterPieces();
		},
		sync() {
			for (const b of batches) fillBatch(b);
			for (const r of recs.values()) { r.obj.updateMatrix(); }
			handle.version++;
		},
		solo(id: number | null) {
			if (soloId === id) return;
			soloId = id;
			rebatch();
			handle.version++;
		},
		move(id: number, at: At) {
			if (disposed) return;
			const r = recs.get(id);
			if (!r) return;
			// a window piece moved to another opening is rebuilt for its span, so the maps are re-read
			upsert(id, r.key, at, r.tint, r.ghost);
			syncMaps();
			afterPieces();
		},
		tick(t: number) {
			for (const r of recs.values()) if (r.vis && r.obj.children.some((c) => c.userData.anim)) tickPiece(r.obj, t);
			for (const f of fixed) if (f.obj.visible) tickPiece(f.obj, t);
			tickScreens(THREE, t);
			if (overMesh?.visible && overMat.map) {
				overMat.map.offset.y = (t * (overlay === 'snow' ? 0.07 : 0.9)) % 1;
				overMat.map.offset.x = overlay === 'snow' ? Math.sin(t * 0.4) * 0.03 : (t * 0.12) % 1;
			}
			if (bootsMesh) {
				const ph = t % 20, f = bootsMesh.userData.frame as Frame;
				bootsMesh.visible = ph < 4;
				if (bootsMesh.visible) {
					const s = (ph / 4 - 0.5) * (f.W - 0.2), base = f;
					const o = S.ops[S.frames.indexOf(base)];
					bootsMesh.position.set(base.x - base.nx * (WT + 0.03) + base.nz * s, (o?.sill ?? 1.5) + 0.135 + Math.abs(Math.sin(t * 9)) * 0.015, base.z - base.nz * (WT + 0.03) - base.nx * s);
				}
			}
		},
		animates() {
			if (overMesh?.visible || bootsMesh || state.gen) return true;
			for (const r of recs.values()) if (r.vis && r.obj.userData.powered !== false && r.obj.children.some((c) => c.userData.anim === 'spin' || c.userData.anim === 'screen')) return true;
			return fixed.some((f) => f.obj.visible && f.obj.userData.powered !== false && f.grid);
		},
		cellPos(x: number, z: number, y = 0) {
			return new THREE.Vector3((x + 0.5) * CELL + root.position.x, y, (z + 0.5) * CELL + root.position.z);
		},
		cellAt(p: V3): [number, number] {
			return [Math.floor((p.x - root.position.x) / CELL), Math.floor((p.z - root.position.z) / CELL)];
		},
		backWalls() {
			const out: WallFace[] = [];
			const lines = new Map<string, Edge[]>();
			for (const e of S.edges) {
				if (e.cls === 'part' || edgeHeight(e) < S.ceiling - 1e-3) continue;
				const k = `${e.h ? 'h' : 'v'}${e.line}|${e.side}`;
				const l = lines.get(k);
				if (l) l.push(e); else lines.set(k, [e]);
			}
			for (const list of lines.values()) {
				const e = list[0], [fx, fz] = FACING[e.side];
				const c = (e.line * CELL) + (e.cls === 'facade' ? IT / 2 : 0) * (e.h ? fz : fx);
				const normal = new THREE.Vector3(fx, 0, fz);
				const point = e.h ? new THREE.Vector3(root.position.x, 0, c + root.position.z) : new THREE.Vector3(c + root.position.x, 0, root.position.z);
				out.push({ r: e.side as Rot, h: e.h, line: e.line, cells: list.map((x) => x.a).sort((a, b) => a - b), plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point) });
			}
			return out;
		},
		stats() {
			root.updateMatrixWorld(true);
			const s = sceneStats(scene);
			const tex = new Set<THREE_NS.Texture>();
			scene.traverseVisible((o) => {
				const m = o as Mesh;
				if (!m.isMesh || o.layers.mask !== 1) return;
				for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
					const rec = mat as unknown as Record<string, unknown>;
					for (const k of ['map', 'gradientMap', 'alphaMap']) { const t = rec[k] as THREE_NS.Texture | null | undefined; if (t?.isTexture) tex.add(t); }
				}
			});
			return { ...s, textures: tex.size, lights: points.length };
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			unbatch();
			// free every GPU buffer this scene touched; cached templates and materials stay usable and re-upload if reused
			const gs = new Set<THREE_NS.BufferGeometry>(), ms = new Set<THREE_NS.Material>(), ts = new Set<THREE_NS.Texture>();
			scene.traverse((o) => {
				const m = o as Mesh;
				if (!m.isMesh) return;
				gs.add(m.geometry);
				for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
					ms.add(mat);
					const rec = mat as unknown as Record<string, unknown>;
					for (const k of ['map', 'gradientMap', 'alphaMap']) { const t = rec[k] as THREE_NS.Texture | null | undefined; if (t?.isTexture) ts.add(t); }
				}
			});
			for (const r of [...recs.values()]) drop(r);
			clearProps();
			for (const g of gs) g.dispose();
			for (const g of geos) g.dispose();
			geos.clear();
			for (const m of ms) m.dispose();
			for (const m of ownedMats) m.dispose();
			for (const t of ts) t.dispose();
			for (const set of [ownFin, ownView]) releasePainters(set);
			sun.dispose();
			hemi.dispose();
			for (const p of points) p.dispose();
			handle.pieces.clear();
			handle.proxies.length = 0;
			scene.clear();
		}
	};
	function syncMaps() {
		handle.pieces.clear();
		handle.proxies.length = 0;
		for (const r of recs.values()) { handle.pieces.set(r.id, r.obj); handle.proxies.push(r.proxy); }
		// the host's and landlord's props you can use (SIM-SPEC §3.3) pick like pieces, under their fixed ids
		if (fixed.some((f) => !f.proxy && PIECE_USES[f.key]?.length)) root.updateMatrixWorld(true);
		for (const f of fixed) {
			if (!(PIECE_USES[f.key]?.length) || f.idx < 0) continue;
			if (!f.proxy) {
				const box = new THREE.Box3().setFromObject(f.obj);
				if (box.isEmpty()) continue;
				const lo = root.worldToLocal(box.min.clone()), hi = root.worldToLocal(box.max.clone());
				const proxy = new THREE.Mesh(proxyGeo, proxyMat);
				proxy.visible = false;
				proxy.matrixAutoUpdate = false;
				proxy.position.set((lo.x + hi.x) / 2, lo.y, (lo.z + hi.z) / 2);
				proxy.scale.set(Math.max(0.05, hi.x - lo.x), Math.max(0.05, hi.y - lo.y), Math.max(0.05, hi.z - lo.z));
				proxy.updateMatrix();
				proxy.layers.set(1);
				proxy.userData = { id: fixedPieceId(f.idx), key: f.key, layer: 'floor', ghost: false, hidden: false, fixed: true };
				proxyG.add(proxy);
				f.proxy = proxy;
			}
			handle.pieces.set(fixedPieceId(f.idx), f.obj);
			handle.proxies.push(f.proxy);
		}
	}

	layout();
	finishes();
	walls();
	for (const p of view.pieces) upsert(p.id, p.key, p.at, p.tint ?? 0, false);
	syncMaps();
	afterPieces();
	return handle;
}

/** frees every module-level cache (painters, the piece atlas, templates, shared toon materials); call when the last 3D room view on the page goes away */
export function disposeRoomCaches(THREE: Three) {
	disposeRoomTextures();
	disposePieceTextures(THREE);
	clearPieceCache();
	disposeToonCache(THREE);
}
