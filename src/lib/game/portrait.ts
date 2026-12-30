/**
 * Avatar portraits: head-and-shoulders images rendered once per look, cached by look in memory and
 * in localStorage. Browser only. They draw through the page's one shared offscreen renderer
 * (scene/offscreen.ts), which queues jobs, yields to the page between them, rebuilds itself after
 * a lost WebGL context and never hands back a blank image, so a blank face is never cached.
 *
 * The face is the rigged Blender character (character.ts) in a fixed idle pose; the procedural
 * avatar is the fallback (kitPolicy says no, or the kit fails or is too slow). Character faces are
 * stored under the kit's revision; a fallback face drawn when the kit was wanted is kept in memory
 * only, so the next visit tries the character again.
 */
import { lookKey, normalizeLook, type Look } from './avatar.ts';
import { buildFigure, kitPolicy, noteRenderer, KIT_REV } from './character.ts';
import { blobToDataUrl, renderOffscreen } from '../scene/offscreen.ts';
import type * as THREE_NS from 'three';

const cache = new Map<string, Promise<string>>();

// faces persist across visits; a small index keeps the store bounded.
// v2: the v1 store could hold blank faces saved after a lost context, so it is dropped once.
// v3: the head shot moved to eye level with a light on the eyes (the old faces read as asleep).
const STORE = 'japa:pt3:';
const OLD_STORES = ['japa:pt:', 'japa:pt2:'];
let purged = false;
function purgeOld() {
	if (purged) return;
	purged = true;
	try {
		const drop: string[] = [];
		for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && OLD_STORES.some((s) => k.startsWith(s))) drop.push(k); }
		for (const k of drop) localStorage.removeItem(k);
	} catch { /* storage blocked */ }
}
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
function stored(key: string): string | null {
	purgeOld();
	try { return localStorage.getItem(STORE + hash(key)); } catch { return null; }
}
function store(key: string, url: string) {
	try {
		const id = hash(key);
		localStorage.setItem(STORE + id, url);
		const idx = JSON.parse(localStorage.getItem(STORE + 'index') ?? '[]') as string[];
		idx.push(id);
		while (idx.length > 150) { const old = idx.shift(); if (old) localStorage.removeItem(STORE + old); }
		localStorage.setItem(STORE + 'index', JSON.stringify(idx));
	} catch { /* storage full or blocked: the in-memory cache still works */ }
}
/** aims the camera; head shots pull back and up for tall headwear (gele, crown, afro, mortarboard) */
function frame(THREE: typeof THREE_NS, camera: THREE_NS.PerspectiveCamera, fig: THREE_NS.Object3D, framing: 'head' | 'full', head: THREE_NS.Object3D | null) {
	if (head) return frameKit(THREE, camera, fig, framing, head);
	if (framing === 'full') {
		camera.position.set(0.55, 0.85, 3.3);
		camera.lookAt(0, 0.62, 0);
		return;
	}
	fig.updateMatrixWorld(true);
	const top = new THREE.Box3().setFromObject(fig).max.y;
	// a plain head tops out near 1.14
	const extra = Math.max(0, top - 1.14);
	const aimY = 0.92 + extra * 0.55;
	const dist = 1 + extra * 1.8;
	camera.position.set(0.32 * dist, aimY + 0.08 * dist, 1.55 * dist);
	camera.lookAt(0, aimY, 0);
}

/**
 * The character's framing. Its head is a smaller share of the figure than the old avatar's, so the
 * head shot is built round the head anchor (eye height, between the ears): from the top of the
 * shoulders to the top of whatever is on the head (gele, crown, afro, mortarboard), a little off-axis.
 */
function frameKit(THREE: typeof THREE_NS, camera: THREE_NS.PerspectiveCamera, fig: THREE_NS.Object3D, framing: 'head' | 'full', head: THREE_NS.Object3D) {
	fig.updateMatrixWorld(true);
	const eye = head.getWorldPosition(new THREE.Vector3());
	if (framing === 'full') {
		const box = new THREE.Box3().setFromObject(fig);
		const h = box.max.y + 0.05;
		const dist = (h / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.08;
		camera.position.set(dist * 0.18, h * 0.55, dist);
		camera.lookAt(0, h * 0.48, 0);
		return;
	}
	// the head parts are rigid and few: their box is cheap and exact
	const top = Math.max(eye.y + 0.1, new THREE.Box3().setFromObject(head).max.y);
	const bottom = eye.y - 0.2;
	const span = top + 0.02 - bottom;
	const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
	const aimY = (top + 0.02 + bottom) / 2;
	// at eye level: from above, the brow and the upper lids hid the eyes and the face read as asleep
	camera.position.set(dist * 0.2, eye.y + 0.005, dist);
	camera.lookAt(0, aimY, 0);
}

/** the portrait studio (two lights and a camera), one per THREE module; the figure comes and goes */
const studios = new WeakMap<object, { scene: THREE_NS.Scene; camera: THREE_NS.PerspectiveCamera; kitLights: THREE_NS.Light[] }>();
function studio(THREE: typeof THREE_NS) {
	let s = studios.get(THREE);
	if (!s) {
		const scene = new THREE.Scene();
		scene.add(new THREE.HemisphereLight(0xffffff, 0xc9b99a, 1.25));
		const key = new THREE.DirectionalLight(0xffffff, 1.6);
		key.position.set(1.5, 2.5, 3);
		scene.add(key);
		// the character's lit (standard) materials take a soft front fill and a cool rim from behind,
		// so dark skin keeps its features in a small face; the toon avatar does not need them
		const fill = new THREE.DirectionalLight(0xfff4e8, 0.6);
		fill.position.set(-1.2, 1.2, 3);
		const rim = new THREE.DirectionalLight(0xdbe8ff, 0.8);
		rim.position.set(-1.5, 2, -2.5);
		// a low light from the camera's side into the eye sockets, as a photographer's reflector would
		const eyes = new THREE.DirectionalLight(0xfff8f0, 0.55);
		eyes.position.set(0.4, -0.15, 3);
		scene.add(fill, rim, eyes);
		s = { scene, camera: new THREE.PerspectiveCamera(26, 1, 0.1, 20), kitLights: [fill, rim, eyes] };
		studios.set(THREE, s);
	}
	return s;
}

/**
 * Eyes that read at a glance: the whites lit a little from within (the lids shade them to grey at this size)
 * and the iris lifted so it never sinks into the pupil. The figure's materials are its own, so this touches
 * nothing else.
 */
function brightEyes(THREE: typeof THREE_NS, root: THREE_NS.Object3D) {
	// the eyes (eyeballs and lids together, so they still fit) a little bigger and more open than on the
	// map, where they are a few pixels: at 600 px a sleepy lid otherwise reads as shut
	root.updateMatrixWorld(true);
	// the lids stretch a little more than the eyeballs, so the opening grows round the iris. (KIT_REV 12's own eyes are
	// already 1.3 wide and 1.48 tall against KIT_REV 11's; the old 1.14 / 1.2 / 1.45 on top of that read as wide-eyed
	// surprise at 72 px: this is the lift that is left, the whites and the lash line still read in a 40 px face)
	const BALL = new THREE.Vector3(1.05, 1.08, 1.05), LID = new THREE.Vector3(1.05, 1.25, 1.05);
	const groups: THREE_NS.Object3D[] = [];
	root.traverse((o) => { if (!(o as THREE_NS.Mesh).isMesh && /^eyes(_[a-z]+(_f)?)?$/.test(o.name)) groups.push(o); });
	for (const g of groups) {
		if (!g.parent) continue;
		const S = g.name === 'eyes' ? BALL : LID;
		const pivot = g.parent.worldToLocal(new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3()));
		g.position.sub(pivot).multiply(S).add(pivot);
		g.scale.multiply(S);
	}
	root.updateMatrixWorld(true);
	// the sleepy lids close right over the eye: in a big portrait they lift a little, heavy-lidded rather than shut
	const ball = groups.find((g) => g.name === 'eyes');
	const sleepy = groups.find((g) => g.name.startsWith('eyes_sleepy'));
	if (ball && sleepy?.parent) {
		const h = new THREE.Box3().setFromObject(ball).getSize(new THREE.Vector3()).y;
		const at = sleepy.getWorldPosition(new THREE.Vector3());
		at.y += h * 0.32;
		sleepy.position.copy(sleepy.parent.worldToLocal(at));
		root.updateMatrixWorld(true);
	}
	root.traverse((o) => {
		const mesh = o as THREE_NS.Mesh;
		if (!mesh.isMesh) return;
		for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
			const s = m as THREE_NS.MeshStandardMaterial;
			if (!s.emissive) continue;
			const role = m.name.split('.')[0].split('~')[0];
			if (role === 'eye_white') { s.emissive = new THREE.Color(0xffffff); s.emissiveIntensity = 0.32; }
			else if (role === 'iris') { s.emissive = s.color.clone(); s.emissiveIntensity = 0.35; }
		}
	});
}

/** draws one face with the shared offscreen renderer (which retries once and never returns a blank image) */
function draw(look: Look, size: number, framing: 'head' | 'full', winter: boolean, coat: boolean, kind: { v: 'kit' | 'avatar' }): Promise<Blob> {
	const w = size, h = framing === 'full' ? Math.round(size * 1.5) : size;
	return renderOffscreen(w, h, async ({ THREE, renderer }) => {
		noteRenderer(renderer);
		const { scene, camera, kitLights } = studio(THREE);
		camera.aspect = w / h;
		// a fixed pose (the idle clip's start), so a look always makes the same picture
		const fig = await buildFigure(THREE, look, { castShadow: false, winter, coat, style: 'soft', clip: winter && !coat ? 'shiver' : 'idle', phase: 0 });
		kind.v = fig.kind;
		for (const l of kitLights) l.visible = fig.kind === 'kit';
		if (fig.kind === 'kit' && framing === 'head') brightEyes(THREE, fig.root);
		frame(THREE, camera, fig.root, framing, fig.character?.head ?? null);
		camera.updateProjectionMatrix();
		scene.add(fig.root);
		// the figure is freed only after the next job has drawn, so the shaders are reused, not rebuilt
		return { scene, camera, after: () => scene.remove(fig.root), dispose: () => fig.dispose() };
	});
}

export function portrait(lookIn: Partial<Look> | null | undefined, size = 96, framing: 'head' | 'full' = 'head', winter = false, coat = false): Promise<string> {
	const look = normalizeLook(lookIn);
	// character faces are stored under the kit's revision; procedural ones (the kit not wanted) as before
	const kitWanted = kitPolicy().use;
	const key = `${kitWanted ? `k${KIT_REV}|` : ''}${lookKey(look, winter, coat)}|${size}|${framing}`;
	const hit = cache.get(key);
	if (hit) return hit;
	const saved = stored(key);
	if (saved) {
		// hand out a short blob: URL, not a 20 KB data: URL, so pages and their DOM stay light
		const p = fetch(saved).then((r) => r.blob()).then((b) => URL.createObjectURL(b));
		cache.set(key, p);
		return p;
	}
	const kind = { v: 'kit' as 'kit' | 'avatar' };
	const job = draw(look, size, framing, winter, coat, kind).then(async (blob) => {
		// a fallback face drawn while the character was wanted stays in memory only, and not for long:
		// the next look at the page draws the character
		if (!kitWanted || kind.v === 'kit') store(key, await blobToDataUrl(blob));
		else setTimeout(() => { if (cache.get(key) === job) cache.delete(key); }, 60_000);
		return URL.createObjectURL(blob);
	});
	cache.set(key, job);
	// a failed face is forgotten, so the next call tries again
	job.catch(() => { if (cache.get(key) === job) cache.delete(key); });
	return job;
}
