/**
 * One shared offscreen WebGLRenderer for still images (HOME-SPEC §6.1): avatar portraits, room
 * thumbnails and the share image all draw through it, so a page never holds a second offscreen
 * WebGL context. Jobs run one at a time, each after an idle slot so a burst of portraits does not
 * block the page.
 *
 * Context loss: if the browser takes the context away (too many contexts, a GPU reset, a phone tab
 * sent to the background), the renderer is dropped and the next job builds a new one. A job whose
 * image comes out blank is retried once on a fresh renderer; a blank image is never returned.
 *
 * Browser only. Three.js is imported lazily on the first job.
 */
import type * as THREE_NS from 'three';

type Three = typeof THREE_NS;

export interface OffscreenCtx {
	THREE: Three;
	renderer: THREE_NS.WebGLRenderer;
	/** the job's size in pixels (pixel ratio 1) */
	w: number;
	h: number;
}
export interface OffscreenShot {
	scene: THREE_NS.Object3D;
	camera: THREE_NS.Camera;
	/** runs right after the draw (take the subject out of a shared scene, say) */
	after?: () => void;
	/**
	 * frees the job's scene; deferred until the NEXT job has drawn, so the shaders it compiled are
	 * reused instead of rebuilt (three.js drops a program when its last material is disposed)
	 */
	dispose?: () => void;
	/** turns the drawn WebGL canvas into the final image (a 2D frame around it, text, a crop) */
	compose?: (gl: HTMLCanvasElement) => HTMLCanvasElement;
}
export type OffscreenSetup = (ctx: OffscreenCtx) => OffscreenShot | Promise<OffscreenShot>;
export interface OffscreenOpts {
	/** 'image/png' (default, keeps transparency) or 'image/jpeg' / 'image/webp' */
	type?: string;
	/** JPEG / WebP quality, 0–1 */
	quality?: number;
	/** clear colour and alpha (default transparent) */
	clear?: [color: number, alpha: number];
	/** draw shadow maps for this job (lights with castShadow) */
	shadows?: boolean;
	/** share of pixels that must have any alpha for the image to count (default 0.02) */
	minCoverage?: number;
}

interface Kit { THREE: Three; renderer: THREE_NS.WebGLRenderer }
let kit: Promise<Kit> | null = null;
let current: Kit | null = null;
let queue: Promise<unknown> = Promise.resolve();
/** the previous job's deferred dispose */
let pending: (() => void) | null = null;
const info = { contexts: 0, lost: 0, jobs: 0, failed: 0 };

/** for a dev check: how many offscreen contexts this page created, lost, and jobs run */
export const offscreenInfo = () => ({ ...info, live: !!current });

/** let the page breathe between jobs */
const idle = () =>
	new Promise<void>((r) => {
		const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
		if (w.requestIdleCallback) w.requestIdleCallback(() => r(), { timeout: 250 });
		else setTimeout(r, 16);
	});

function flushPending() {
	const p = pending;
	pending = null;
	try { p?.(); } catch { /* a dispose never fails a job */ }
}

/** forgets a renderer whose context is gone; the next job builds a new one */
function drop(k: Kit) {
	if (current !== k) return;
	current = null;
	kit = null;
	flushPending();
	try { k.renderer.dispose(); } catch { /* already gone */ }
}

function init(): Promise<Kit> {
	if (!kit) {
		const p: Promise<Kit> = import('three').then((THREE) => {
			const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
			renderer.setPixelRatio(1);
			renderer.outputColorSpace = THREE.SRGBColorSpace;
			info.contexts++;
			const k: Kit = { THREE, renderer };
			// a lost context never draws again
			renderer.domElement.addEventListener('webglcontextlost', () => { info.lost++; drop(k); }, { once: true });
			current = k;
			return k;
		});
		kit = p;
		p.catch(() => { if (kit === p) kit = null; });
	}
	return kit;
}
/** the shared kit, re-created if the browser took its context away */
async function liveKit(): Promise<Kit> {
	const k = await init();
	if (!k.renderer.getContext().isContextLost()) return k;
	drop(k);
	return init();
}

/** share of pixels with any alpha: a lost context or a failed draw leaves none (sampled every 3rd pixel) */
function coverage(renderer: THREE_NS.WebGLRenderer, w: number, h: number) {
	const gl = renderer.getContext();
	if (gl.isContextLost()) return 0;
	const px = new Uint8Array(w * h * 4);
	gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
	let n = 0, all = 0;
	for (let i = 3; i < px.length; i += 12) { all++; if (px[i] > 0) n++; }
	return all ? n / all : 0;
}

const toBlob = (c: HTMLCanvasElement, type: string, quality?: number) =>
	new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), type, quality));

/** one draw; throws rather than hand back a blank image */
async function draw(w: number, h: number, setup: OffscreenSetup, o: OffscreenOpts): Promise<Blob> {
	const k = await liveKit();
	const { THREE, renderer } = k;
	// a known state for every job: callers may change the renderer inside setup
	renderer.setPixelRatio(1);
	renderer.setSize(w, h, false);
	renderer.setClearColor(o.clear?.[0] ?? 0x000000, o.clear?.[1] ?? 0);
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.shadowMap.enabled = !!o.shadows;
	renderer.shadowMap.autoUpdate = true;
	const shot = await setup({ THREE, renderer, w, h });
	let handed = false;
	try {
		renderer.render(shot.scene, shot.camera);
		shot.after?.();
		// the previous job's scene goes only now, so this job reused its shaders
		flushPending();
		pending = shot.dispose ?? null;
		handed = true;
		if (coverage(renderer, w, h) < (o.minCoverage ?? 0.02)) {
			if (renderer.getContext().isContextLost()) drop(k);
			throw new Error('offscreen image came out blank');
		}
		const out = shot.compose ? shot.compose(renderer.domElement) : renderer.domElement;
		// toBlob copies the bitmap synchronously, so the next job may draw straight away
		return await toBlob(out, o.type ?? 'image/png', o.quality);
	} catch (e) {
		if (!handed) shot.dispose?.();
		throw e;
	}
}

/**
 * Renders one still image with the shared offscreen renderer. `setup` builds (or reuses) a scene
 * and a camera for a w × h frame and returns them; the renderer draws once and the canvas becomes
 * a Blob. Jobs are queued, so callers may fire many at once. Rejects if the image is still blank
 * after one retry on a fresh renderer.
 */
export function renderOffscreen(w: number, h: number, setup: OffscreenSetup, opts: OffscreenOpts = {}): Promise<Blob> {
	const W = Math.max(1, Math.round(w)), H = Math.max(1, Math.round(h));
	const job = queue.then(async () => {
		await idle();
		info.jobs++;
		try {
			return await draw(W, H, setup, opts);
		} catch {
			// once more on a fresh renderer, in case the context went away mid-draw
			try {
				return await draw(W, H, setup, opts);
			} catch (e) {
				info.failed++;
				throw e;
			}
		}
	});
	queue = job.catch(() => undefined);
	return job;
}

/** a Blob as a data: URL (for localStorage caches) */
export const blobToDataUrl = (b: Blob) =>
	new Promise<string>((res, rej) => {
		const r = new FileReader();
		r.onload = () => res(r.result as string);
		r.onerror = () => rej(r.error ?? new Error('read failed'));
		r.readAsDataURL(b);
	});
