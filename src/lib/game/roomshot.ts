/**
 * Still pictures of a room (HOME-SPEC §6.1, §7 "Snap and share"), drawn with the page's one shared
 * offscreen renderer (scene/offscreen.ts), so no second offscreen WebGL context is ever created.
 *
 *   roomThumb(view, opts?)  → Promise<string>  a 320×200 JPEG (quality 0.8, ~20 KB) as a blob: URL,
 *                                             cached by `${handle}|${city}|${rev}` in memory and,
 *                                             up to 30, in localStorage ('japa:rs:'). Always drawn
 *                                             at the city's local noon with the light on, so the
 *                                             cached picture does not depend on when it was taken.
 *   shareImage(view, meta)  → Promise<Blob>    1080×1350 JPEG (0.92): the room at the city's current time (or
 *                                             meta.now), the owner (the Blender character, or the
 *                                             procedural avatar as fallback) by the door, and a frame
 *                                             with handle, flag, housing name, Style and a "japa"
 *                                             watermark. No upload: the caller hands it to
 *                                             navigator.share({ files }) or a download.
 * Browser only.
 */
import type * as THREE_NS from 'three';
import type { RoomView } from './homeTypes.ts';
import { buildAvatar } from './avatar.ts';
import { buildCharacterWithin, kitPolicy, noteRenderer, type Character } from './character.ts';
import { lightOn, localHour } from './room.ts';
import { blobToDataUrl, renderOffscreen } from '../scene/offscreen.ts';
import { buildRoom, fitCamera, viewYaw, type RoomHandle } from '../scene/room3d.ts';
import { bake } from './toon.ts';

type Three = typeof THREE_NS;
const HOUR = 3_600_000;

let rounded: Promise<void> | null = null;
/** RoundedBoxGeometry is lazily imported, as CityScene does, and handed to buildRoom */
let RBox: (new (w: number, h: number, d: number, seg: number, r: number) => THREE_NS.BufferGeometry) | undefined;
function loadRounded() {
	rounded ??= import('three/addons/geometries/RoundedBoxGeometry.js').then((m) => { RBox = m.RoundedBoxGeometry; }).catch(() => { rounded = null; });
	return rounded;
}

/** the owner's size in the room (the figure is about 1.2 tall at scale 1) */
const OWNER_SCALE = 1.35;

/**
 * The owner, idling on the cell inside the main door (HOME-SPEC §6.6), facing the camera of view
 * `face` (radians, viewYaw). The full figure's ~30 parts are merged with toon's bake() into at most
 * three meshes plus any printed fabric, so it costs a handful of draw calls instead of ~35.
 */
export function standOwner(THREE: Three, h: RoomHandle, look: RoomView['look'] | null | undefined, face = viewYaw(0)): THREE_NS.Object3D | null {
	if (!look) return null;
	const raw = buildAvatar(THREE, look, { castShadow: false });
	const mats = new Set<THREE_NS.Material>();
	raw.traverse((o) => {
		const m = o as THREE_NS.Mesh;
		if (!m.isMesh) return;
		const mat = m.material as THREE_NS.MeshToonMaterial;
		mats.add(mat);
		// Ankara, Adire, Aso-oke and the jersey keep their prints: those parts stay as they are
		if (mat.map) m.userData.keep = true;
		// the face's unlit features (eyes, brows, lenses) are lit with the room here, so the eyes do
		// not glow in a dark room at night or in a blackout
		else if (mat.type === 'MeshBasicMaterial') m.userData.mk = 'o';
	});
	const fig = bake(THREE, raw, { ao: false, castShadow: false });
	// the merged parts now use the shared kind materials; the figure's own ones are done with
	const used = new Set<THREE_NS.Material>();
	fig.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) used.add(m.material as THREE_NS.Material); });
	for (const m of mats) if (!used.has(m)) m.dispose();
	fig.scale.setScalar(OWNER_SCALE);
	fig.position.copy(h.cellPos(h.entry[0], h.entry[1]));
	fig.rotation.y = face;
	fig.name = 'owner';
	h.scene.add(fig);
	return fig;
}
/**
 * The owner as the rigged Blender character (character.ts), toon-shaded like the room and held in
 * a still idle pose (the room draws on demand), standing where standOwner puts the procedural one.
 * Resolves null when the kit is not wanted (kitPolicy: low-end device, slow line, failures) or does
 * not arrive within `wait` ms; the caller then keeps (or puts up) standOwner's figure.
 */
export async function standOwnerKit(THREE: Three, h: RoomHandle, look: RoomView['look'] | null | undefined, face = viewYaw(0), wait = 4000): Promise<THREE_NS.Object3D | null> {
	if (!look || !kitPolicy().use) return null;
	let ch: Character;
	try {
		ch = await buildCharacterWithin(THREE, look, { style: 'toon', castShadow: false, clip: 'idle', phase: 0, scale: OWNER_SCALE }, wait);
	} catch {
		return null;
	}
	const fig = ch.root;
	fig.userData.character = ch;
	fig.position.copy(h.cellPos(h.entry[0], h.entry[1]));
	fig.rotation.y = face;
	fig.name = 'owner';
	h.scene.add(fig);
	fig.updateMatrixWorld(true);
	return fig;
}

/** frees a figure from standOwner or standOwnerKit (shared toon materials, the kit and cached textures stay) */
export function dropOwner(fig: THREE_NS.Object3D | null) {
	if (!fig) return;
	const ch = fig.userData.character as Character | undefined;
	if (ch) { ch.dispose(); return; }
	fig.removeFromParent();
	fig.traverse((o) => {
		const m = o as THREE_NS.Mesh;
		if (!m.isMesh) return;
		m.geometry.dispose();
		for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (!x.userData.shared) x.dispose();
	});
}

/** a time today at the city's local hour h */
function atLocal(city: RoomView['city'], h: number, now = Date.now()) {
	let t = now + (h - localHour(city, now)) * HOUR;
	if (Math.abs(localHour(city, t) - h) > 0.5) t = now; // a DST jump: take what we have
	return t;
}

interface ShotOpts { w: number; h: number; t: number; powerOn: boolean; winter: boolean; owner: boolean; pad?: number }
/** the room drawn into the offscreen renderer at its first view angle; the room is freed after the next job */
function roomSetup(view: RoomView, o: ShotOpts, compose?: (gl: HTMLCanvasElement) => HTMLCanvasElement) {
	return async ({ THREE, renderer }: { THREE: Three; renderer: THREE_NS.WebGLRenderer }) => {
		noteRenderer(renderer);
		await loadRounded();
		const h = buildRoom(THREE, view, { tier: 'high', now: o.t, powerOn: o.powerOn, winter: o.winter, RoundedBoxGeometry: RBox });
		// the character when the kit is wanted and here in time, else the procedural owner
		const fig = o.owner ? ((await standOwnerKit(THREE, h, view.look, viewYaw(0), 6000)) ?? standOwner(THREE, h, view.look)) : null;
		const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
		fitCamera(THREE, cam, h.bounds, viewYaw(0), o.w / o.h, { pad: o.pad ?? 0.04 });
		h.scene.updateMatrixWorld(true);
		return {
			scene: h.scene,
			camera: cam,
			compose,
			dispose: () => { dropOwner(fig); h.dispose(); }
		};
	};
}

// ---------------------------------------------------------------- thumbnails

const STORE = 'japa:rs:';
const MAX_STORED = 30;
const thumbs = new Map<string, Promise<string>>();
const hash = (s: string) => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return (x >>> 0).toString(36); };
function stored(key: string): string | null {
	try { return localStorage.getItem(STORE + hash(key)); } catch { return null; }
}
function store(key: string, url: string) {
	try {
		const id = hash(key);
		const idx = (JSON.parse(localStorage.getItem(STORE + 'index') ?? '[]') as string[]).filter((x) => x !== id);
		idx.push(id);
		while (idx.length > MAX_STORED) { const old = idx.shift(); if (old) localStorage.removeItem(STORE + old); }
		localStorage.setItem(STORE + id, url);
		localStorage.setItem(STORE + 'index', JSON.stringify(idx));
	} catch { /* storage full or blocked: the in-memory cache still works */ }
}
export const thumbKey = (v: Pick<RoomView, 'handle' | 'city' | 'rev'>) => `${v.handle}|${v.city}|${v.rev}`;

/**
 * A 320×200 JPEG of the room as a blob: URL. The same handle, city and rev give the same picture,
 * so it comes from memory or localStorage after the first draw. Rejects if WebGL is unavailable.
 */
export function roomThumb(view: RoomView, opts: { w?: number; h?: number; winter?: boolean } = {}): Promise<string> {
	const w = opts.w ?? 320, h = opts.h ?? 200;
	const key = `${thumbKey(view)}|${w}x${h}|${opts.winter ? 'w' : ''}`;
	const hit = thumbs.get(key);
	if (hit) return hit;
	const saved = stored(key);
	if (saved) {
		const p = fetch(saved).then((r) => r.blob()).then((b) => URL.createObjectURL(b));
		thumbs.set(key, p);
		p.catch(() => { if (thumbs.get(key) === p) thumbs.delete(key); });
		return p;
	}
	const t = atLocal(view.city, 12);
	const job = renderOffscreen(w, h, roomSetup(view, { w, h, t, powerOn: true, winter: !!opts.winter, owner: false }), { type: 'image/jpeg', quality: 0.8, clear: [0xe8eef7, 1], shadows: true }).then(async (blob) => {
		store(key, await blobToDataUrl(blob));
		return URL.createObjectURL(blob);
	});
	thumbs.set(key, job);
	job.catch(() => { if (thumbs.get(key) === job) thumbs.delete(key); });
	return job;
}

// ---------------------------------------------------------------- the share image

export interface ShareMeta {
	/** shown as @handle (defaults to view.handle) */
	handle?: string;
	/** a flag emoji for the city's country */
	flag?: string;
	/** the housing's name ("Self-con, Yaba") */
	housing: string;
	/** Style 0–100 (defaults to view.style) */
	style?: number;
	/** the picture's moment (default now) and whether the grid is on (default the city's schedule) */
	now?: number;
	powerOn?: boolean;
	winter?: boolean;
}
export const SHARE_W = 1080, SHARE_H = 1350;
const FONT = "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
	g.beginPath();
	g.moveTo(x + r, y);
	g.arcTo(x + w, y, x + w, y + h, r);
	g.arcTo(x + w, y + h, x, y + h, r);
	g.arcTo(x, y + h, x, y, r);
	g.arcTo(x, y, x + w, y, r);
	g.closePath();
}
/** shrinks the font until the text fits */
function fit(g: CanvasRenderingContext2D, text: string, weight: number, size: number, max: number) {
	let s = size;
	g.font = `${weight} ${s}px ${FONT}`;
	while (s > 18 && g.measureText(text).width > max) { s -= 2; g.font = `${weight} ${s}px ${FONT}`; }
	return s;
}

/** the frame: a top bar with flag and handle, the room, a bottom bar with the housing, Style and the watermark */
function frameShare(gl: HTMLCanvasElement, view: RoomView, meta: ShareMeta) {
	const c = document.createElement('canvas');
	c.width = SHARE_W; c.height = SHARE_H;
	const g = c.getContext('2d')!;
	const bg = g.createLinearGradient(0, 0, 0, SHARE_H);
	bg.addColorStop(0, '#0f172a'); bg.addColorStop(1, '#1e293b');
	g.fillStyle = bg;
	g.fillRect(0, 0, SHARE_W, SHARE_H);
	// the room, inset with rounded corners
	const M = 36, top = 150, bottom = 250;
	const rw = SHARE_W - 2 * M, rh = SHARE_H - top - bottom;
	g.save();
	roundRect(g, M, top, rw, rh, 36);
	g.clip();
	g.drawImage(gl, 0, 0, gl.width, gl.height, M, top, rw, rh);
	g.restore();
	g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 3;
	roundRect(g, M, top, rw, rh, 36); g.stroke();
	// top bar: flag and @handle
	const handle = `@${meta.handle ?? view.handle}`;
	g.textBaseline = 'middle';
	g.fillStyle = '#f8fafc';
	let x = M + 4;
	if (meta.flag) {
		g.font = `64px ${FONT}`;
		g.fillText(meta.flag, x, 78);
		x += g.measureText(meta.flag).width + 20;
	}
	fit(g, handle, 800, 56, SHARE_W - x - M - 230);
	g.fillText(handle, x, 80);
	// Style chip, top right
	const style = Math.max(0, Math.min(100, Math.round(meta.style ?? view.style)));
	const chipW = 210, chipH = 84, cx = SHARE_W - M - chipW, cy = 38;
	g.fillStyle = style >= 70 ? '#22b573' : style >= 40 ? '#f59e0b' : '#64748b';
	roundRect(g, cx, cy, chipW, chipH, 42); g.fill();
	g.fillStyle = '#ffffff';
	g.font = `700 26px ${FONT}`;
	g.textAlign = 'left';
	g.fillText('STYLE', cx + 30, cy + chipH / 2 + 1);
	g.font = `800 46px ${FONT}`;
	g.textAlign = 'right';
	g.fillText(String(style), cx + chipW - 28, cy + chipH / 2 + 2);
	g.textAlign = 'left';
	// bottom bar: the housing's name, the piece count, the watermark
	const by = SHARE_H - bottom + 40;
	g.fillStyle = '#f8fafc';
	fit(g, meta.housing, 800, 58, SHARE_W - 2 * M);
	g.fillText(meta.housing, M + 4, by + 40);
	g.fillStyle = 'rgba(248,250,252,0.7)';
	g.font = `600 34px ${FONT}`;
	const n = view.pieces.length;
	g.fillText(`${n} ${n === 1 ? 'thing' : 'things'} in the room`, M + 4, by + 110);
	// watermark
	g.textAlign = 'right';
	g.font = `800 64px ${FONT}`;
	g.fillStyle = '#22b573';
	g.fillText('japa', SHARE_W - M - 4, by + 104);
	g.textAlign = 'left';
	return c;
}

/**
 * The 1080×1350 "snap and share" picture. Built in the browser with the shared offscreen
 * renderer; nothing is uploaded.
 */
export async function shareImage(view: RoomView, meta: ShareMeta): Promise<Blob> {
	const t = meta.now ?? Date.now();
	const powerOn = meta.powerOn ?? lightOn(view.city, view.housing, null, t);
	try { await document.fonts?.ready; } catch { /* fonts are a nicety */ }
	// the room fills the frame's picture area (1008 × 950); render it at that aspect, 1.0× size
	const w = SHARE_W - 72, h = SHARE_H - 400;
	return renderOffscreen(w, h, roomSetup(view, { w, h, t, powerOn, winter: !!meta.winter, owner: true, pad: 0.03 }, (gl) => frameShare(gl, view, meta)), {
		type: 'image/jpeg',
		quality: 0.92,
		clear: [0x1b2333, 1],
		shadows: true
	});
}
