/**
 * Frame-cost and screenshot harness for the character kit (development only; not imported by any page).
 *
 * Builds N kit figures with the game's own buildCharacter + createActor, in the venues' room (the same two
 * lights, the orthographic camera at 35 degrees pitch) or as one face filling the canvas (the look editor and
 * the portraits: soft style, the editor's lights), and times frames. Driven by .qa/kitA/R/perf/run.mjs through
 * Playwright (CPU throttling by CDP, then window.__kitperf.run(frames)):
 *   - cpu   : actor updates + renderer.render() as the JS thread sees them (what CPU x4 stretches)
 *   - total : the same plus a gl.readPixels(1x1) that waits for the GPU to finish (software GL: the raster cost)
 */
import * as THREE from 'three';
import { buildCharacter, type Character, type ClipName } from '../../../lib/game/character.ts';
import { createActor, type Actor } from '../../../lib/scene/actor.ts';
import type { Look } from '../../../lib/game/avatar.ts';

/** eight looks that between them take every material path: both bodies, light and dark tones, hair maps, cloth maps, a covering */
export const LOOKS: { look: Partial<Look>; clip: ClipName }[] = [
	{ look: { body: 'm', skin: 5, hair: 'lowcut', top: 'tee', topColor: '#22b573', bottom: 'jeans', bottomColor: '#1d4ed8', shoes: 'sneakers', beard: 'stubble' }, clip: 'walk' },
	{ look: { body: 'f', skin: 6, hair: 'puff', top: 'buba', topColor: '#e0782b', fabric: 'ankara', bottom: 'iro', bottomColor: '#e0782b', shoes: 'slides' }, clip: 'idle' },
	{ look: { body: 'm', skin: 3, hair: 'locs', top: 'senator', topColor: '#f3efe4', bottom: 'trousers', bottomColor: '#f3efe4', shoes: 'loafers', glasses: 'round' }, clip: 'idle' },
	{ look: { body: 'f', skin: 4, hair: 'braids', top: 'hoodie', topColor: '#8b5cf6', bottom: 'joggers', bottomColor: '#1d2433', shoes: 'sneakers', jewelry: 'earrings' }, clip: 'walk' },
	{ look: { body: 'm', skin: 2, hair: 'afro', top: 'polo', topColor: '#f59e0b', bottom: 'shorts', bottomColor: '#1d2433', shoes: 'jordans', beard: 'full' }, clip: 'idle' },
	{ look: { body: 'f', skin: 5, hair: 'long', top: 'tee', topColor: '#ec4899', bottom: 'jeans', bottomColor: '#2f7de1', shoes: 'heels', glasses: 'square' }, clip: 'walk' },
	{ look: { body: 'm', skin: 6, hair: 'durag', top: 'hoodie', topColor: '#1d2433', bottom: 'joggers', bottomColor: '#6b7280', shoes: 'sneakers' }, clip: 'idle' },
	{ look: { body: 'f', skin: 1, hair: 'braids', hat: 'hijab', hijabColor: '#0f5c46', top: 'gown', topColor: '#0f5c46', shoes: 'slides' }, clip: 'idle' }
];

interface Opts {
	/** room: the venues' view of n figures; close: one face (look editor) */
	mode?: 'room' | 'close';
	n?: number;
	dpr?: number;
	width?: number;
	height?: number;
	/** 'toon' (rooms) or 'soft' (editor, portraits, map) */
	style?: 'toon' | 'soft';
	/** which of LOOKS the close mode shows */
	which?: number;
	tier?: 'low' | 'high';
}

interface Rig {
	renderer: THREE.WebGLRenderer;
	scene: THREE.Scene;
	camera: THREE.Camera;
	actors: Actor[];
	chars: Character[];
	draw(): void;
	info(): Record<string, unknown>;
}
let rig: Rig | null = null;

/** bytes a texture occupies on the GPU (RGBA8 / R8, with its mip chain) */
function texBytes(t: THREE.Texture): number {
	const img = t.image as { width?: number; height?: number } | undefined;
	const w = img?.width ?? 0, h = img?.height ?? 0;
	if (!w || !h) return 0;
	const bpp = t.format === THREE.RedFormat ? 1 : 4;
	return Math.round(w * h * bpp * (t.generateMipmaps || t.minFilter === THREE.LinearMipmapLinearFilter ? 4 / 3 : 1));
}

export async function setup(o: Opts = {}) {
	if (rig) { rig.renderer.dispose(); rig.renderer.domElement.remove(); rig = null; }
	const mode = o.mode ?? 'room';
	// a bare document lays out 980 px wide on an emulated phone: ask for the device's width
	if (!document.querySelector('meta[name=viewport]')) {
		const mv = document.createElement('meta');
		mv.name = 'viewport';
		mv.content = 'width=device-width, initial-scale=1';
		document.head.appendChild(mv);
	}
	const W = o.width ?? innerWidth, H = o.height ?? innerHeight;
	const style = o.style ?? (mode === 'room' ? 'toon' : 'soft');
	const renderer = new THREE.WebGLRenderer({ antialias: o.tier === 'high' || mode === 'close', powerPreference: 'default', preserveDrawingBuffer: true });
	renderer.setPixelRatio(o.dpr ?? 1);
	renderer.setSize(W, H);
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.setClearColor(mode === 'room' ? 0xe9e6e1 : 0xeef2f7, 1);
	document.body.style.margin = '0';
	document.body.innerHTML = '';
	document.body.appendChild(renderer.domElement);
	renderer.domElement.style.display = 'block';
	const scene = new THREE.Scene();
	let camera: THREE.Camera;
	if (mode === 'room') {
		// venue3d.ts lights
		const hemi = new THREE.HemisphereLight(0xffffff, 0xcdbf9e, 1.0);
		const sun = new THREE.DirectionalLight(0xfffaf0, 1.4);
		sun.position.set(6, 12, 8);
		scene.add(hemi, sun, sun.target);
		const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshToonMaterial({ color: new THREE.Color('#d8d2c7') }));
		floor.rotation.x = -Math.PI / 2;
		scene.add(floor);
	} else {
		// AvatarStage.svelte lights
		scene.add(new THREE.HemisphereLight(0xeaf4ff, 0xc9b99a, 1.0));
		const sun = new THREE.DirectionalLight(0xffffff, 1.6);
		sun.position.set(2, 4, 3);
		scene.add(sun);
		const back = new THREE.DirectionalLight(0xdbe8ff, 0.7);
		back.position.set(-2, 2.5, -3);
		scene.add(back);
	}
	const chars: Character[] = [];
	const actors: Actor[] = [];
	const n = mode === 'room' ? (o.n ?? 8) : 1;
	for (let i = 0; i < n; i++) {
		const spec = LOOKS[(mode === 'room' ? i : (o.which ?? 0)) % LOOKS.length];
		const ch = await buildCharacter(THREE, spec.look, { style, castShadow: false, scale: 1.35, clip: spec.clip, phase: (i * 0.137) % 1, ...(o.tier ? { tier: o.tier } : {}) });
		const actor = createActor(THREE, { root: ch.root, kind: 'kit', character: ch, dispose: () => ch.dispose() }, 1.35);
		actor.play(spec.clip);
		chars.push(ch);
		actors.push(actor);
		scene.add(actor.root);
	}
	if (mode === 'room') {
		// two rows of four, facing the camera; the room camera: orthographic, 35 degrees down, the diagonal view
		const PX_PER_UNIT = 140;
		const aspect = W / H;
		const cam = new THREE.OrthographicCamera(-W / PX_PER_UNIT / 2, W / PX_PER_UNIT / 2, W / PX_PER_UNIT / 2 / aspect, -W / PX_PER_UNIT / 2 / aspect, 0.1, 100);
		const a = Math.atan2(1, 1), R = 20, pitch = (35 * Math.PI) / 180;
		const target = new THREE.Vector3(0, 0.7, 0);
		cam.position.set(target.x + Math.sin(a) * Math.cos(pitch) * R, target.y + Math.sin(pitch) * R, target.z + Math.cos(a) * Math.cos(pitch) * R);
		cam.lookAt(target);
		cam.updateProjectionMatrix();
		camera = cam;
		const perp = new THREE.Vector3(1, 0, -1).normalize(), away = new THREE.Vector3(-1, 0, -1).normalize();
		actors.forEach((ac, i) => {
			const col = i % 4, row = Math.floor(i / 4);
			const p = perp.clone().multiplyScalar((col - 1.5) * 0.95).add(away.clone().multiplyScalar((row - 0.5) * 2.4));
			ac.set(p.x, p.z, 0);
		});
	} else {
		// the look editor's face framing: the head anchor, a 30 degree lens, the head and shoulders
		const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 50);
		const ch = chars[0];
		scene.updateMatrixWorld(true);
		const head = (ch.head ?? ch.root).getWorldPosition(new THREE.Vector3());
		const span = 0.62;
		const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(15));
		cam.position.set(head.x + dist * 0.18, head.y - 0.02, head.z + dist);
		cam.lookAt(head.x, head.y - 0.07, head.z);
		cam.updateProjectionMatrix();
		camera = cam;
	}
	const gl = renderer.getContext();
	const px = new Uint8Array(4);
	const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
	const step = (dt: number) => { for (const ac of actors) ac.update(dt); };
	const draw = () => { renderer.render(scene, camera); };
	const info = () => {
		const seen = new Set<THREE.Texture>();
		scene.traverse((ob) => {
			const m = (ob as THREE.Mesh).material;
			for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
				for (const v of Object.values(mat as unknown as Record<string, unknown>)) if (v && (v as THREE.Texture).isTexture) seen.add(v as THREE.Texture);
				// textures only the style shader holds (uniform samplers)
				const u = (mat as THREE.Material & { userData: { styleTextures?: THREE.Texture[] } }).userData.styleTextures;
				if (u) for (const t of u) seen.add(t);
			}
		});
		let bytes = 0;
		const list: string[] = [];
		for (const t of seen) { const b = texBytes(t); bytes += b; list.push(`${(t.image as { width?: number })?.width ?? '?'}x${(t.image as { height?: number })?.height ?? '?'}:${Math.round(b / 1024)}K`); }
		const ext = gl.getExtension('WEBGL_debug_renderer_info');
		return {
			calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
			programs: renderer.info.programs?.length ?? 0, texCount: seen.size, texBytes: bytes, texList: list,
			gl: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : gl.getParameter(gl.RENDERER), size: [W, H], dpr: o.dpr ?? 1, mode, style
		};
	};
	// first frames compile every program; a figure's first frame is not its cost
	const t0 = performance.now();
	step(1 / 30); draw(); sync();
	const first = performance.now() - t0;
	for (let i = 0; i < 12; i++) { step(1 / 30); draw(); sync(); }
	rig = { renderer, scene, camera, actors, chars, draw, info };
	(window as unknown as Record<string, unknown>).__kitperf = {
		first,
		info,
		run: async (frames = 90) => {
			const cpu: number[] = [], tot: number[] = [];
			for (let i = 0; i < frames; i++) {
				const a = performance.now();
				step(1 / 30);
				draw();
				const b = performance.now();
				sync();
				const c = performance.now();
				cpu.push(b - a);
				tot.push(c - a);
				await new Promise((r) => requestAnimationFrame(r));
			}
			const med = (v: number[]) => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)];
			const p90 = (v: number[]) => [...v].sort((x, y) => x - y)[Math.floor(v.length * 0.9)];
			return { frames, cpuMed: med(cpu), cpuP90: p90(cpu), totMed: med(tot), totP90: p90(tot), first, info: info() };
		}
	};
	return { first, info: info() };
}

/** what the style layer loaded (dev diagnostics for .qa/kitA/R/perf/eval.mjs) */
export async function probe(sex: 'm' | 'f' = 'f') {
	const { loadCharacterKit, KIT_REV } = await import('../../../lib/game/character.ts');
	const kit = await loadCharacterKit(THREE);
	const st = kit.style ? await kit.style.ready(sex) : null;
	return {
		rev: KIT_REV,
		hasStyle: !!kit.manifest.style,
		loader: !!kit.style,
		maps: st ? Object.keys(st.maps).map((k) => `${k}:${(st.maps[k]?.image as { width?: number } | undefined)?.width ?? null}`) : null,
		face: st?.face ? [(st.face.image as { width: number }).width, (st.face.image as { height: number }).height] : null
	};
}

/**
 * Face shots of a list of looks, one canvas, as PNG data URLs (dev: .qa/kitA/R/gallery.mjs). The look editor's lights and a
 * 30 degree lens aimed at the head anchor, turned 0.35 rad as the editor rests; `span` metres of the figure fill the frame.
 */
export async function gallery(looks: Partial<Look>[], o: { size?: number; span?: number; style?: 'toon' | 'soft'; yaw?: number; tier?: 'low' | 'high'; aim?: number } = {}) {
	const size = o.size ?? 256;
	document.body.innerHTML = '';
	const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
	renderer.setPixelRatio(1);
	renderer.setSize(size, size);
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.setClearColor(0xeef2f7, 1);
	document.body.appendChild(renderer.domElement);
	const style = o.style ?? 'soft';
	const scene = new THREE.Scene();
	if (style === 'soft') {
		scene.add(new THREE.HemisphereLight(0xeaf4ff, 0xc9b99a, 1.0));
		const sun = new THREE.DirectionalLight(0xffffff, 1.6);
		sun.position.set(2, 4, 3);
		const back = new THREE.DirectionalLight(0xdbe8ff, 0.7);
		back.position.set(-2, 2.5, -3);
		scene.add(sun, back);
	} else {
		const sun = new THREE.DirectionalLight(0xfffaf0, 1.4);
		sun.position.set(6, 12, 8);
		scene.add(new THREE.HemisphereLight(0xffffff, 0xcdbf9e, 1.0), sun, sun.target);
	}
	const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
	const out: string[] = [];
	for (const look of looks) {
		const ch = await buildCharacter(THREE, look, { style, castShadow: false, scale: 1, clip: 'idle', phase: 0, ...(o.tier ? { tier: o.tier } : {}) });
		ch.root.rotation.y = o.yaw ?? 0.35;
		scene.add(ch.root);
		scene.updateMatrixWorld(true);
		const head = (ch.head ?? ch.root).getWorldPosition(new THREE.Vector3());
		const dist = (o.span ?? 0.5) / 2 / Math.tan(THREE.MathUtils.degToRad(15));
		cam.position.set(head.x, head.y + (o.aim ?? 0.03), head.z + dist);
		cam.lookAt(head.x, head.y + (o.aim ?? 0.03), head.z);
		cam.updateProjectionMatrix();
		renderer.render(scene, cam);
		renderer.render(scene, cam);
		out.push(renderer.domElement.toDataURL('image/png'));
		scene.remove(ch.root);
		ch.dispose();
	}
	renderer.dispose();
	return out;
}
