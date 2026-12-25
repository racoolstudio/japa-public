/**
 * The trailer runtime: the game's own 3D cities, driven frame by frame from a shot list.
 * Everything is a pure function of time, so a renderer can ask for frame t and get the same
 * picture every time. No game UI: the camera flies, actors walk and ride, lights change,
 * weather falls, and the page draws captions on top.
 */
import type * as THREE_NS from 'three';
import { buildCity, type Bobber, type Mover } from '#lib/scene/city.ts';
import { buildAvatar, type Look } from '#lib/game/avatar.ts';
import { loadCityMap, OSM_ATTRIBUTION } from '#lib/game/map.ts';
import type { City } from '#lib/game/types.ts';

export type Three = typeof THREE_NS;
export type TimeOfDay = 'dawn' | 'day' | 'golden' | 'dusk' | 'night';

export interface CityCtx {
	city: City;
	scene: THREE_NS.Scene;
	sun: THREE_NS.DirectionalLight;
	hemi: THREE_NS.HemisphereLight;
	layout: ReturnType<typeof buildCity>['layout'];
	movers: Mover[];
	bobbers: Bobber[];
	moverT0: number[];
	place: ReturnType<typeof buildCity>['place'];
	lam: ReturnType<typeof buildCity>['lam'];
	pinHeights: Map<string, number>;
	/** actors staged for the current shot, removed on the next */
	stage: THREE_NS.Group;
	lights: THREE_NS.Group;
	weather: THREE_NS.Object3D | null;
	/** the ground slab, for snow */
	slab: THREE_NS.Mesh;
	/** frame width / height: cameras frame tighter in widescreen */
	aspect: number;
	ready: () => Promise<void>;
	/** buildings, trees and billboards with their world boxes, for camera occlusion */
	occluders: { obj: THREE_NS.Object3D; box: THREE_NS.Box3 }[];
}

export interface Cam { x: number; y: number; z: number; tx: number; ty: number; tz: number; fov?: number }
export type Ease = 'inout' | 'out' | 'in' | 'linear';
export const ease = (k: number, e: Ease = 'inout') => (e === 'linear' ? k : e === 'out' ? 1 - Math.pow(1 - k, 3) : e === 'in' ? k * k * k : k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** a camera around a point: yaw in degrees around +z, pitch in degrees from the ground (90 = top-down) */
export function orbitCam(cx: number, cz: number, dist: number, yawDeg: number, pitchDeg: number, ty = 0.6, fov = 38): Cam {
	const yaw = (yawDeg * Math.PI) / 180, pitch = (pitchDeg * Math.PI) / 180;
	return { x: cx + dist * Math.cos(pitch) * Math.sin(yaw), y: ty + dist * Math.sin(pitch), z: cz + dist * Math.cos(pitch) * Math.cos(yaw), tx: cx, ty, tz: cz, fov };
}
export const lerpCam = (a: Cam, b: Cam, k: number): Cam => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k), tx: mix(a.tx, b.tx, k), ty: mix(a.ty, b.ty, k), tz: mix(a.tz, b.tz, k), fov: mix(a.fov ?? 38, b.fov ?? 38, k) });
/** piecewise camera path over [0,1] with eased segments */
export function camPath(keys: { at: number; cam: Cam; ease?: Ease }[], u: number): Cam {
	if (u <= keys[0].at) return keys[0].cam;
	for (let i = 0; i + 1 < keys.length; i++) {
		const a = keys[i], b = keys[i + 1];
		if (u >= a.at && u <= b.at) return lerpCam(a.cam, b.cam, ease((u - a.at) / Math.max(1e-6, b.at - a.at), b.ease ?? 'inout'));
	}
	return keys[keys.length - 1].cam;
}

export interface Caption { text: string; from: number; to: number; size?: 'big' | 'huge' | 'small'; pos?: 'top' | 'mid' | 'low'; accent?: boolean }
export interface Overlay { kind: 'title' | 'phone' | 'event' | 'stamp' | 'end' | 'toast' | 'apps'; from: number; to: number; data?: Record<string, string> }
export interface Shot {
	key: string;
	dur: number;
	city: City;
	time: TimeOfDay;
	weather?: 'rain' | 'snow';
	/** ground colour for this shot (snow) */
	ground?: string;
	/** stage actors for this shot; called once per shot */
	setup?: (ctx: CityCtx, THREE: Three) => void;
	/** camera for local time t (seconds) and u (0..1) */
	camera: (t: number, u: number, ctx: CityCtx) => Cam;
	/** animate actors for local time t */
	update?: (t: number, u: number, ctx: CityCtx) => void;
	captions?: Caption[];
	overlays?: Overlay[];
	/** sound cue at shot start, picked up by the builder: 'whoosh' | 'stamp' | 'siren' | 'none' */
	sfx?: string;
}

const SKY: Record<TimeOfDay, { bg: number; hemi: [number, number, number]; sun: [number, number, number, number, number]; fog: number | null }> = {
	dawn: { bg: 0xf6c7a0, hemi: [0xffe2c4, 0x9a7c66, 1.0], sun: [0xffb070, 1.25, 40, 12, 20], fog: 0.01 },
	day: { bg: 0x3f9fd6, hemi: [0xeaf4ff, 0xc9b99a, 0.9], sun: [0xffffff, 1.6, 16, 28, 12], fog: null },
	golden: { bg: 0xffb36b, hemi: [0xffe6c2, 0xa58463, 1.0], sun: [0xffc37a, 1.7, -24, 18, 18], fog: 0.006 },
	dusk: { bg: 0x4a3f7a, hemi: [0x8a86c8, 0x3a2f45, 0.55], sun: [0xc78bff, 0.7, -36, 5, -10], fog: 0.014 },
	night: { bg: 0x0e1633, hemi: [0x4a5aa0, 0x1c2238, 0.8], sun: [0x8fa2ff, 0.7, 10, 30, -20], fog: 0.012 }
};

export function applyTime(THREE: Three, ctx: CityCtx, time: TimeOfDay, around: { x: number; z: number }) {
	const s = SKY[time];
	ctx.scene.background = new THREE.Color(s.bg);
	ctx.hemi.color.set(s.hemi[0]);
	ctx.hemi.groundColor.set(s.hemi[1]);
	ctx.hemi.intensity = s.hemi[2];
	ctx.sun.color.set(s.sun[0]);
	ctx.sun.intensity = s.sun[1];
	ctx.sun.position.set(around.x + s.sun[2], s.sun[3], around.z + s.sun[4]);
	ctx.sun.target.position.set(around.x, 0, around.z);
	ctx.sun.target.updateMatrixWorld();
	ctx.scene.fog = s.fog ? new THREE.FogExp2(s.bg, s.fog) : null;
	// night: a few warm street lamps and a club glow near the action
	ctx.lights.clear();
	if (time === 'night' || time === 'dusk') {
		for (const [dx, dz, col, inten] of [[0, 0, 0xfff1c0, 9], [4, -3, 0xff4fd8, 11], [-4, 3, 0x47d7ff, 9], [6, 5, 0xffd27a, 7]] as [number, number, number, number][]) {
			const l = new THREE.PointLight(col, inten, 26, 1.4);
			l.position.set(around.x + dx, 3.2, around.z + dz);
			ctx.lights.add(l);
		}
	}
}

export function makeWeather(THREE: Three, kind: 'rain' | 'snow') {
	const n = kind === 'rain' ? 2600 : 1800;
	const R = 14;
	const g = new THREE.Group();
	g.userData.kind = kind;
	if (kind === 'rain') {
		const pos = new Float32Array(n * 6);
		const base = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) {
			base[i * 3] = (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1 * R * 2 - R;
			base[i * 3 + 1] = ((i * 7919) % 1000) / 1000 * 12;
			base[i * 3 + 2] = (((Math.sin(i * 78.233) * 43758.5453) % 1) + 1) % 1 * R * 2 - R;
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xd6e6ff, transparent: true, opacity: 0.55, depthWrite: false }));
		lines.frustumCulled = false;
		lines.userData = { base, n };
		g.add(lines);
	} else {
		const pos = new Float32Array(n * 3);
		const base = new Float32Array(n * 3);
		for (let i = 0; i < n; i++) {
			base[i * 3] = (((Math.sin(i * 12.9898) * 43758.5453) % 1) + 1) % 1 * R * 2 - R;
			base[i * 3 + 1] = ((i * 7919) % 1000) / 1000 * 10;
			base[i * 3 + 2] = (((Math.sin(i * 78.233) * 43758.5453) % 1) + 1) % 1 * R * 2 - R;
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		const c = document.createElement('canvas');
		c.width = c.height = 32;
		const cg = c.getContext('2d')!;
		const grd = cg.createRadialGradient(16, 16, 1, 16, 16, 15);
		grd.addColorStop(0, 'rgba(255,255,255,1)');
		grd.addColorStop(1, 'rgba(255,255,255,0)');
		cg.fillStyle = grd;
		cg.fillRect(0, 0, 32, 32);
		const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), size: 0.16, transparent: true, depthWrite: false, opacity: 0.95 }));
		pts.frustumCulled = false;
		pts.userData = { base, n };
		g.add(pts);
	}
	return g;
}
/** falls through a box that follows the camera, so it always reads on screen */
export function tickWeather(w: THREE_NS.Object3D, t: number, cam: { x: number; z: number }) {
	const kind = w.userData.kind as 'rain' | 'snow';
	w.position.set(cam.x, 0, cam.z);
	const obj = w.children[0] as THREE_NS.LineSegments | THREE_NS.Points;
	const { base, n } = obj.userData as { base: Float32Array; n: number };
	const attr = obj.geometry.getAttribute('position') as THREE_NS.BufferAttribute;
	const arr = attr.array as Float32Array;
	if (kind === 'rain') {
		for (let i = 0; i < n; i++) {
			const y = ((base[i * 3 + 1] - t * 16) % 12 + 12) % 12;
			const x = base[i * 3], z = base[i * 3 + 2];
			arr[i * 6] = x; arr[i * 6 + 1] = y; arr[i * 6 + 2] = z;
			arr[i * 6 + 3] = x + 0.05; arr[i * 6 + 4] = y + 0.55; arr[i * 6 + 5] = z;
		}
	} else {
		for (let i = 0; i < n; i++) {
			arr[i * 3] = base[i * 3] + Math.sin(t * 1.1 + i) * 0.5;
			arr[i * 3 + 1] = ((base[i * 3 + 1] - t * 1.4) % 10 + 10) % 10;
			arr[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.9 + i * 0.7) * 0.4;
		}
	}
	attr.needsUpdate = true;
}

// ---------- actors ----------
export function walker(THREE: Three, look: Partial<Look>, opts: { winter?: boolean; coat?: boolean } = {}) {
	const g = buildAvatar(THREE, look, { ...opts, scale: 1.05 });
	return g;
}
/** swing the limbs: phase in radians, amount in radians */
export function strideAvatar(g: THREE_NS.Object3D, phase: number, amount = 0.6) {
	const L = g.getObjectByName('legL'), R = g.getObjectByName('legR'), AL = g.getObjectByName('armL'), AR = g.getObjectByName('armR');
	if (L) L.rotation.x = Math.sin(phase) * amount;
	if (R) R.rotation.x = -Math.sin(phase) * amount;
	if (AL) AL.rotation.x = -Math.sin(phase) * amount * 0.8;
	if (AR) AR.rotation.x = Math.sin(phase) * amount * 0.8;
}
/** sit the figure (legs forward) for the okada */
export function sitAvatar(g: THREE_NS.Object3D) {
	for (const n of ['legL', 'legR']) { const o = g.getObjectByName(n); if (o) o.rotation.x = -1.3; }
	for (const n of ['armL', 'armR']) { const o = g.getObjectByName(n); if (o) o.rotation.x = -0.9; }
}
export function okada(THREE: Three, look: Partial<Look>) {
	const g = new THREE.Group();
	const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
	// wheels roll along +z: the ring lies in the y/z plane, axle along x
	const wheel = new THREE.TorusGeometry(0.24, 0.06, 8, 18);
	for (const z of [-0.5, 0.52]) {
		const w = new THREE.Mesh(wheel, lam(0x111827));
		w.rotation.y = Math.PI / 2;
		w.position.set(0, 0.25, z);
		w.castShadow = true;
		g.add(w);
		const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 10), lam(0x9ca3af));
		hub.rotation.z = Math.PI / 2;
		hub.position.set(0, 0.25, z);
		g.add(hub);
	}
	const frame = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.95), lam(0xf59e0b)); frame.position.set(0, 0.42, 0); frame.castShadow = true; g.add(frame);
	const fork = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), lam(0x374151)); fork.position.set(0, 0.52, 0.5); fork.rotation.x = 0.35; g.add(fork);
	const tank = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.36), lam(0xdc2626)); tank.position.set(0, 0.57, 0.14); g.add(tank);
	const bars = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 0.05), lam(0x374151)); bars.position.set(0, 0.8, 0.5); g.add(bars);
	const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.44), lam(0x1f2937)); seat.position.set(0, 0.6, -0.22); g.add(seat);
	const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.3), lam(0xf59e0b)); tail.position.set(0, 0.5, -0.55); g.add(tail);
	const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff7b0 })); lamp.position.set(0, 0.72, 0.62); g.add(lamp);
	// the rider sits on the seat with knees out to the sides, hands on the bars
	const rider = buildAvatar(THREE, look, { scale: 0.95 });
	for (const n of ['legL', 'legR']) { const o = rider.getObjectByName(n); if (o) { o.rotation.x = -0.75; o.rotation.z = n === 'legL' ? 0.28 : -0.28; } }
	for (const n of ['armL', 'armR']) { const o = rider.getObjectByName(n); if (o) o.rotation.x = -0.95; }
	// hips (0.34 × 0.95) land on the seat top (~0.64)
	rider.position.set(0, 0.32, -0.26);
	rider.rotation.x = 0.1;
	g.add(rider);
	return g;
}
/** a painted sign on two posts (or a wall), facing +z */
export function sign(THREE: Three, text: string, opts: { bg?: string; fg?: string; w?: number; h?: number; posts?: boolean; sub?: string; lift?: number } = {}) {
	const g = new THREE.Group();
	const w = opts.w ?? 2.4, h = opts.h ?? 0.7;
	const c = document.createElement('canvas');
	c.width = 1024;
	c.height = Math.round(1024 * (h / w));
	const cg = c.getContext('2d')!;
	cg.fillStyle = opts.bg ?? '#1d2433';
	cg.fillRect(0, 0, c.width, c.height);
	cg.fillStyle = opts.fg ?? '#ffffff';
	cg.textAlign = 'center';
	cg.textBaseline = 'middle';
	let size = Math.round(c.height * (opts.sub ? 0.46 : 0.6));
	cg.font = `700 ${size}px "Fredoka", "Plus Jakarta Sans", system-ui, sans-serif`;
	while (cg.measureText(text).width > c.width * 0.92 && size > 20) { size -= 4; cg.font = `700 ${size}px "Fredoka", "Plus Jakarta Sans", system-ui, sans-serif`; }
	cg.fillText(text, c.width / 2, opts.sub ? c.height * 0.4 : c.height / 2);
	if (opts.sub) { cg.font = `600 ${Math.round(c.height * 0.2)}px "Plus Jakarta Sans", system-ui, sans-serif`; cg.globalAlpha = 0.9; cg.fillText(opts.sub, c.width / 2, c.height * 0.78); }
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	const board = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
	const y = opts.posts === false ? 0 : (opts.lift ?? 1.3);
	board.position.y = y + h / 2;
	g.add(board);
	const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.06), new THREE.MeshLambertMaterial({ color: 0x4b5563 }));
	back.position.set(0, y + h / 2, -0.04);
	g.add(back);
	if (opts.posts !== false) for (const dx of [-w * 0.38, w * 0.38]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, y, 0.08), new THREE.MeshLambertMaterial({ color: 0x6b7280 })); post.position.set(dx, y / 2, -0.04); post.castShadow = true; g.add(post); }
	return g;
}
/** a buka stall: table, pots, a striped umbrella */
export function stall(THREE: Three, color = '#ef4444') {
	const g = new THREE.Group();
	const lam = (c: number | string) => new THREE.MeshLambertMaterial({ color: c as number });
	const top = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.08, 0.7), lam(0x8b5a2b)); top.position.y = 0.62; top.castShadow = true; g.add(top);
	for (const [x, z] of [[-0.62, -0.28], [0.62, -0.28], [-0.62, 0.28], [0.62, 0.28]]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.06), lam(0x6b4423)); leg.position.set(x, 0.3, z); g.add(leg); }
	for (const [x, c] of [[-0.42, 0x9ca3af], [0, 0x6b7280], [0.42, 0x9ca3af]] as [number, number][]) { const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.2, 14), lam(c)); pot.position.set(x, 0.76, 0); g.add(pot); const food = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.02, 14), lam(x === 0 ? 0x7c2d12 : x < 0 ? 0xd97706 : 0x65a30d)); food.position.set(x, 0.86, 0); g.add(food); }
	const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.7, 6), lam(0xe5e7eb)); pole.position.set(0, 0.85, -0.2); g.add(pole);
	const umb = new THREE.Mesh(new THREE.ConeGeometry(1.0, 0.45, 8, 1, true), new THREE.MeshLambertMaterial({ color: new THREE.Color(color), side: THREE.DoubleSide })); umb.position.set(0, 1.75, -0.2); umb.castShadow = true; g.add(umb);
	return g;
}
export function flag(THREE: Three, colors: string[]) {
	const g = new THREE.Group();
	const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 3.2, 8), new THREE.MeshLambertMaterial({ color: 0xd1d5db })); pole.position.y = 1.6; g.add(pole);
	colors.forEach((c, i) => { const band = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.6, 0.02), new THREE.MeshLambertMaterial({ color: new THREE.Color(c), side: THREE.DoubleSide })); band.position.set(0.18 + i * 0.3, 2.85, 0); band.name = `band${i}`; g.add(band); });
	return g;
}
export function waveFlag(g: THREE_NS.Object3D, t: number) {
	for (let i = 0; i < 3; i++) { const b = g.getObjectByName(`band${i}`); if (b) b.rotation.y = Math.sin(t * 3 + i * 0.6) * 0.25; }
}
/** a raised hand: the arm pivot swings forward and up */
export function raiseArm(g: THREE_NS.Object3D, which: 'armL' | 'armR', amount = -2.6) { const a = g.getObjectByName(which); if (a) a.rotation.x = amount; }

export function policeCar(THREE: Three) {
	const g = new THREE.Group();
	const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
	const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.42, 1.9), lam(0x1e293b)); body.position.y = 0.4; body.castShadow = true; g.add(body);
	const cab = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.34, 0.9), lam(0xe2e8f0)); cab.position.set(0, 0.78, -0.1); g.add(cab);
	const red = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.22), new THREE.MeshBasicMaterial({ color: 0xff2d2d })); red.position.set(-0.2, 1.0, -0.1); red.name = 'red'; g.add(red);
	const blue = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.22), new THREE.MeshBasicMaterial({ color: 0x3b82f6 })); blue.position.set(0.2, 1.0, -0.1); blue.name = 'blue'; g.add(blue);
	const lr = new THREE.PointLight(0xff2d2d, 0, 10, 1.5); lr.position.set(-0.2, 1.2, 0); lr.name = 'lr'; g.add(lr);
	const lb = new THREE.PointLight(0x3b82f6, 0, 10, 1.5); lb.position.set(0.2, 1.2, 0); lb.name = 'lb'; g.add(lb);
	for (const [x, z] of [[-0.42, 0.6], [0.42, 0.6], [-0.42, -0.6], [0.42, -0.6]]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.14, 10), lam(0x111827)); w.rotation.z = Math.PI / 2; w.position.set(x, 0.18, z); g.add(w); }
	return g;
}
export function flashPolice(g: THREE_NS.Object3D, t: number) {
	const on = Math.floor(t * 6) % 2 === 0;
	const red = g.getObjectByName('red') as THREE_NS.Mesh | undefined, blue = g.getObjectByName('blue') as THREE_NS.Mesh | undefined;
	if (red) (red.material as THREE_NS.MeshBasicMaterial).color.set(on ? 0xff2d2d : 0x5a0f0f);
	if (blue) (blue.material as THREE_NS.MeshBasicMaterial).color.set(on ? 0x1b3f9a : 0x60a5fa);
	const lr = g.getObjectByName('lr') as THREE_NS.PointLight | undefined, lb = g.getObjectByName('lb') as THREE_NS.PointLight | undefined;
	if (lr) lr.intensity = on ? 6 : 0;
	if (lb) lb.intensity = on ? 0 : 6;
}
export function plane(THREE: Three) {
	const g = new THREE.Group();
	const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
	const white = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x4a5060 });
	const green = new THREE.MeshLambertMaterial({ color: 0x22b573, emissive: 0x0d4a2f });
	const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.36, 6.4, 16), white); fus.rotation.x = Math.PI / 2; fus.castShadow = true; g.add(fus);
	const nose = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 12), white); nose.position.z = 3.2; g.add(nose);
	const belly = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.2, 5.8), lam(0x1d4ed8)); belly.position.set(0, -0.3, 0.2); g.add(belly);
	for (let i = 0; i < 9; i++) { for (const sx of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.22), lam(0x0f172a)); w.position.set(sx * 0.5, 0.12, 2.2 - i * 0.5); g.add(w); } }
	for (const sx of [-1, 1]) { const wing = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.1, 1.3), white); wing.position.set(sx * 2.0, -0.05, 0.2); wing.rotation.z = sx * 0.12; wing.castShadow = true; g.add(wing); const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 1.1, 12), lam(0x64748b)); eng.rotation.x = Math.PI / 2; eng.position.set(sx * 1.6, -0.42, 0.5); g.add(eng); const tip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.6), green); tip.position.set(sx * 3.8, 0.2, 0.1); g.add(tip); }
	const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 1.3), green); tail.position.set(0, 1.0, -2.8); g.add(tail);
	const hstab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.8), white); hstab.position.set(0, 0.25, -2.9); g.add(hstab);
	const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.14, 5.6), green); stripe.position.set(0, -0.02, 0.1); g.add(stripe);
	return g;
}
/** a point on a road: walk along the road polyline nearest to a place, parameter s in [0,1] */
export function roadPath(ctx: CityCtx, near: { x: number; z: number }) {
	let best: { pts: { x: number; z: number }[]; d: number } | null = null;
	for (const r of ctx.layout.roads) {
		if (r.kind === 'rail') continue;
		for (const p of r.pts) {
			const d = Math.hypot(p.x - near.x, p.z - near.z);
			if (!best || d < best.d) best = { pts: r.pts, d };
		}
	}
	const pts = best?.pts ?? [near, { x: near.x + 10, z: near.z }];
	const segs: number[] = [];
	let total = 0;
	for (let i = 0; i + 1 < pts.length; i++) { const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z); segs.push(l); total += l; }
	return {
		total,
		at(s: number) {
			let d = Math.max(0, Math.min(total, s * total));
			for (let i = 0; i < segs.length; i++) {
				if (d <= segs[i] || i === segs.length - 1) {
					const k = segs[i] ? d / segs[i] : 0;
					const a = pts[i], b = pts[i + 1];
					return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, heading: Math.atan2(b.x - a.x, b.z - a.z) };
				}
				d -= segs[i];
			}
			const a = pts[pts.length - 2], b = pts[pts.length - 1];
			return { x: b.x, z: b.z, heading: Math.atan2(b.x - a.x, b.z - a.z) };
		}
	};
}
/** the nearest point on a road to p, with the road heading */
export function nearestOnRoad(ctx: CityCtx, p: { x: number; z: number }) {
	let best = { x: p.x, z: p.z, heading: 0, d: Infinity };
	for (const r of ctx.layout.roads) {
		if (r.kind === 'rail') continue;
		for (let i = 0; i + 1 < r.pts.length; i++) {
			const a = r.pts[i], b = r.pts[i + 1];
			const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
			const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
			const x = a.x + dx * k, z = a.z + dz * k, d = Math.hypot(x - p.x, z - p.z);
			if (d < best.d) best = { x, z, heading: Math.atan2(dx, dz), d };
		}
	}
	return best;
}
/** true when the point sits inside a building footprint (venue centres and filler blocks) */
export function blocked(ctx: CityCtx, x: number, z: number, venue: { x: number; z: number }) {
	if (Math.hypot(x - venue.x, z - venue.z) < 2.3) return true;
	for (const f of ctx.layout.fillers) {
		const r = Math.max(f.w, f.d) / 2 + 0.45;
		if (Math.hypot(x - f.x, z - f.z) < r) return true;
	}
	for (const p of ctx.layout.pins) {
		if (p.billboard) continue;
		if (Math.hypot(x - p.x, z - p.z) < 2.1) return true;
	}
	return false;
}
/** a spot on the kerb outside a venue: on the road's edge, on the venue's side, facing the road; slides along the road until it is clear of buildings */
export function curb(ctx: CityCtx, key: string, along = 0) {
	const p = pin(ctx, key);
	const r = nearestOnRoad(ctx, p);
	const toPin = { x: p.x - r.x, z: p.z - r.z };
	const len = Math.hypot(toPin.x, toPin.z) || 1;
	const nx = toPin.x / len, nz = toPin.z / len;
	const fx = Math.sin(r.heading), fz = Math.cos(r.heading);
	const yaw = Math.atan2(-toPin.x, -toPin.z);
	for (const off of [1.25, 1.0, 0.8]) {
		for (const a of [0, 1.2, -1.2, 2.4, -2.4, 3.6, -3.6, 4.8, -4.8]) {
			const x = r.x + nx * off + fx * (along + a), z = r.z + nz * off + fz * (along + a);
			if (!blocked(ctx, x, z, p)) return { x, z, yaw, venue: p, road: r };
		}
	}
	return { x: r.x + nx * 0.8, z: r.z + nz * 0.8, yaw, venue: p, road: r };
}
/** camera that looks across a subject toward a landmark, so the landmark fills the background */
export function faceCam(subject: { x: number; z: number }, landmark: { x: number; z: number }, dist: number, pitchDeg: number, ty = 0.9, fov = 40, yawOffsetDeg = 0): Cam {
	const yaw = (Math.atan2(subject.x - landmark.x, subject.z - landmark.z) * 180) / Math.PI + yawOffsetDeg;
	return orbitCam(subject.x, subject.z, dist, yaw, pitchDeg, ty, fov);
}
export const pin = (ctx: CityCtx, key: string) => { const p = ctx.layout.pins.find((x) => x.key === key); return p ? { x: p.x, z: p.z, h: ctx.pinHeights.get(key) ?? p.h } : { x: 0, z: 0, h: 2 }; };

/** fictional ads for empty billboards in the trailer: no real brands */
export const FILLER_ADS = [
	{ headline: 'IELTS in 2 weeks? Lol.', advertiser: 'Japa Prep Academy', color: '#2f7de1' },
	{ headline: 'Send money home. Mummy is waiting.', advertiser: 'SapaPay · fees "small"', color: '#16a34a' },
	{ headline: 'Your agent is not an agent.', advertiser: 'A public service from Japa', color: '#dc2626' },
	{ headline: 'Jollof like home. Delivered.', advertiser: "Mama Tee's Kitchen", color: '#f59e0b' },
	{ headline: 'Going abroad? Buy a coat.', advertiser: 'Harmattan & Sons', color: '#7c3aed' }
];

// ---------- the player ----------
export interface TrailerOpts { width: number; height: number; look: Partial<Look>; shots: Shot[]; host: HTMLElement; onCaptions: (caps: { text: string; k: number; size: string; pos: string; accent: boolean }[], overlays: { overlay: Overlay; k: number }[]) => void }

export async function createTrailer(THREE: Three, GLTFLoader: typeof import('three/addons/loaders/GLTFLoader.js').GLTFLoader, RoundedBoxGeometry: typeof import('three/addons/geometries/RoundedBoxGeometry.js').RoundedBoxGeometry, opts: TrailerOpts) {
	const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
	renderer.setPixelRatio(1);
	renderer.setSize(opts.width, opts.height, false);
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap ?? THREE.PCFShadowMap;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	opts.host.appendChild(renderer.domElement);
	// the cities are drawn from OpenStreetMap data (ODbL): its credit stays in the corner of every frame
	const credit = document.createElement('div');
	credit.textContent = `Map data ${OSM_ATTRIBUTION}`;
	const fs = Math.round(Math.max(14, Math.min(opts.width, opts.height) / 48));
	credit.style.cssText = `position:absolute;right:${fs}px;bottom:${Math.round(fs * 0.7)}px;font:600 ${fs}px "Plus Jakarta Sans",system-ui,sans-serif;color:rgba(255,255,255,0.82);text-shadow:0 1px 3px rgba(0,0,0,0.6);pointer-events:none;z-index:5`;
	opts.host.appendChild(credit);
	const camera = new THREE.PerspectiveCamera(38, opts.width / opts.height, 0.1, 500);
	const cities = new Map<City, CityCtx>();
	const needed = [...new Set(opts.shots.map((s) => s.city))];
	const maps = await Promise.all(needed.map((c) => loadCityMap(c)));
	for (const [ci, city] of needed.entries()) {
		const b = buildCity(THREE, GLTFLoader, RoundedBoxGeometry, { city, map: maps[ci], avatar: opts.look, isMobile: false, requestRender: () => {}, quiet: false, player: false, crowdLod: 'high', seaPlots: false, fillerAds: FILLER_ADS });
		const hemi = b.scene.children.find((o) => (o as THREE_NS.HemisphereLight).isHemisphereLight) as THREE_NS.HemisphereLight;
		const stage = new THREE.Group(), lights = new THREE.Group();
		b.scene.add(stage, lights);
		b.sun.shadow.mapSize.set(4096, 4096);
		b.sun.shadow.camera.left = -30; b.sun.shadow.camera.right = 30; b.sun.shadow.camera.top = 30; b.sun.shadow.camera.bottom = -30;
		cities.set(city, { city, scene: b.scene, sun: b.sun, hemi, layout: b.layout, movers: b.movers, bobbers: b.bobbers, moverT0: b.movers.map((m) => m.t), place: b.place, lam: b.lam, pinHeights: b.pinHeights, stage, lights, weather: null, ready: b.ready, occluders: [], slab: b.slab as THREE_NS.Mesh, aspect: opts.width / opts.height });
	}
	await Promise.all([...cities.values()].map((c) => c.ready()));
	// models are in: measure every occluder once (they never move)
	for (const c of cities.values()) {
		c.scene.updateMatrixWorld(true);
		for (const o of c.scene.children) if (o.userData.occluder) c.occluders.push({ obj: o, box: new THREE.Box3().setFromObject(o).expandByScalar(0.15) });
	}
	const ray = new THREE.Ray();
	const hit = new THREE.Vector3();
	const camPos = new THREE.Vector3();
	const tgt = new THREE.Vector3();
	/** anything standing between the lens and the subject fades out, the way game cameras do */
	function clearView(ctx: CityCtx, cam: Cam) {
		camPos.set(cam.x, cam.y, cam.z);
		tgt.set(cam.tx, cam.ty, cam.tz);
		const dist = camPos.distanceTo(tgt);
		// close shots: clear the whole line of sight up to just before the subject; wide shots: only near the lens
		const reach = dist < 14 ? dist - 1.0 : Math.min(7, dist * 0.4);
		ray.origin.copy(camPos);
		ray.direction.copy(tgt).sub(camPos).normalize();
		// anything this close to the lens fills the frame edge with a flat block, even off the line of sight
		const nearLens = dist < 14 ? 2.6 : 1.4;
		for (const o of ctx.occluders) {
			if (o.box.distanceToPoint(camPos) < nearLens) { o.obj.visible = false; continue; }
			const p = ray.intersectBox(o.box, hit);
			o.obj.visible = !(p !== null && camPos.distanceTo(p) < reach);
		}
		// people and cars move, so they are tested every frame: near the lens, on the line of sight,
		// or standing inside the space of a staged actor (the hero, the police car)
		const actors: { x: number; z: number }[] = [];
		for (const a of ctx.stage.children) if (a.visible) actors.push({ x: a.position.x, z: a.position.z });
		const blocks = (x: number, y: number, z: number, r: number) => {
			if (Math.hypot(x - camPos.x, y - camPos.y, z - camPos.z) < nearLens + 0.6) return true;
			// distance from the line camera → subject, measured only before the subject
			const dx = x - camPos.x, dy = y - camPos.y, dz = z - camPos.z;
			const along = dx * ray.direction.x + dy * ray.direction.y + dz * ray.direction.z;
			if (along > 0 && along < reach) {
				const px = camPos.x + ray.direction.x * along, py = camPos.y + ray.direction.y * along, pz = camPos.z + ray.direction.z * along;
				if (Math.hypot(x - px, y - py, z - pz) < r) return true;
			}
			for (const a of actors) if (Math.hypot(x - a.x, z - a.z) < actorR) return true;
			return false;
		};
		let actorR = 1.9;
		for (const b of ctx.bobbers) b.obj.visible = !blocks(b.obj.position.x, 0.6, b.obj.position.z, 1.3);
		actorR = 2.2;
		const shown: { x: number; z: number }[] = [];
		for (const m of ctx.movers) {
			const x = m.slot.position.x, z = m.slot.position.z;
			let hide = blocks(x, 0.4, z, 2.0);
			// a car never drives through a building or another car on screen
			if (!hide) for (const o of ctx.occluders) { if (!o.obj.userData.building) continue; if (x > o.box.min.x - 0.5 && x < o.box.max.x + 0.5 && z > o.box.min.z - 0.5 && z < o.box.max.z + 0.5) { hide = true; break; } }
			if (!hide && shown.some((q) => Math.hypot(q.x - x, q.z - z) < 1.6)) hide = true;
			m.slot.visible = !hide;
			if (!hide) shown.push({ x, z });
		}
	}
	const starts: number[] = [];
	let acc = 0;
	for (const s of opts.shots) { starts.push(acc); acc += s.dur; }
	const duration = acc;
	let currentShot = -1;

	function seek(time: number) {
		const T = Math.max(0, Math.min(duration - 1e-3, time));
		let i = opts.shots.length - 1;
		for (let k = 0; k < opts.shots.length; k++) if (T < starts[k] + opts.shots[k].dur) { i = k; break; }
		const shot = opts.shots[i];
		const ctx = cities.get(shot.city)!;
		const t = T - starts[i], u = clamp01(t / shot.dur);
		if (currentShot !== i) {
			currentShot = i;
			for (const c of cities.values()) { c.stage.clear(); if (c.weather) { c.scene.remove(c.weather); c.weather = null; } }
			shot.setup?.(ctx, THREE);
			const c0 = shot.camera(0, 0, ctx);
			applyTime(THREE, ctx, shot.time, { x: c0.tx, z: c0.tz });
			if (shot.weather) { ctx.weather = makeWeather(THREE, shot.weather); ctx.scene.add(ctx.weather); }
			(ctx.slab.material as THREE_NS.MeshStandardMaterial).color.set(shot.ground ?? '#a7cc86');
		}
		// ambient life as a function of time
		for (let m = 0; m < ctx.movers.length; m++) {
			const mv = ctx.movers[m];
			let s = (ctx.moverT0[m] + mv.speed * T * 1.0) % 1; if (s < 0) s += 1;
			const dx = mv.b.x - mv.a.x, dz = mv.b.z - mv.a.z, len = Math.hypot(dx, dz) || 1;
			mv.slot.position.set(mv.a.x + dx * s + (-dz / len) * 0.55 * mv.lane, 0.1, mv.a.z + dz * s + (dx / len) * 0.55 * mv.lane);
			mv.slot.rotation.y = Math.atan2(dx, dz) + (mv.speed < 0 ? Math.PI : 0);
		}
		for (const b of ctx.bobbers) b.obj.position.y = b.base + Math.max(0, Math.sin(T * 2.2 + b.phase)) * 0.06;
		shot.update?.(t, u, ctx);
		const cam = shot.camera(t, u, ctx);
		if (ctx.weather) tickWeather(ctx.weather, t, { x: cam.x, z: cam.z });
		clearView(ctx, cam);
		camera.position.set(cam.x, cam.y, cam.z);
		camera.lookAt(cam.tx, cam.ty, cam.tz);
		camera.fov = cam.fov ?? 38;
		camera.updateProjectionMatrix();
		renderer.render(ctx.scene, camera);
		const caps = (shot.captions ?? []).filter((c) => t >= c.from && t <= c.to).map((c) => ({ text: c.text, k: clamp01(Math.min((t - c.from) / 0.25, (c.to - t) / 0.2)), size: c.size ?? 'big', pos: c.pos ?? 'low', accent: !!c.accent }));
		const ovs = (shot.overlays ?? []).filter((o) => t >= o.from && t <= o.to).map((o) => ({ overlay: o, k: clamp01(Math.min((t - o.from) / 0.3, (o.to - t) / 0.25)) }));
		opts.onCaptions(caps, ovs);
		return { shot: shot.key, index: i, t, u };
	}
	return { seek, duration, shots: opts.shots, starts, renderer, camera, cities };
}
