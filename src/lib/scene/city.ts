/**
 * Builds the low-poly city into a three.js scene: lights, the slab on the sea, water, roads,
 * every venue and filler building (Kenney models with primitive fallbacks), trees, cars that
 * drive, props, the player's car and avatar, crowds, billboards and ground labels.
 * Shared by the map component and the trailer renderer.
 */
import type * as THREE_NS from 'three';
import {
	carFootprint, carsFor, carPose, fillerHeight, fillerModel, keepSide, layoutFor, liftAt, partPos, partRadius, roadPoint, roadTopAt, wetWithin,
	FILLER_MODELS, HOME_SPOTS, MODEL_BASE, MODEL_DIMS, SLAB, type BuildingKind, type Filler, type Road, type Vec2
} from '#lib/game/city3d.ts';
import type { Lot, PickHit } from '#lib/game/lotTypes.ts';
import type { CityMap } from '#lib/game/map.ts';
import { BILLBOARD_SLOTS, CARS, SEA_PLOTS } from '#lib/game/config.ts';
import { buildAvatar, randomLook, type Look } from '#lib/game/avatar.ts';
import type { City } from '#lib/game/types.ts';
import type { Billboard } from '#lib/server/billboards.ts';
import type { Mode } from '#lib/sim/contract.ts';
import { pointAt, type Route } from '#lib/game/route.ts';
import type { DriveVehicle } from '#lib/game/drive.ts';

type Place = string;
export interface CarLook { model: string; tint: string; /** the CARS key; looked up from model + tint when missing */ id?: string }
export interface CityOpts {
	city: City;
	/** the city's real-geography map (loadCityMap): its OpenStreetMap credit must be shown with the scene */
	map: CityMap;
	/** the city's frozen lot registry (lots.ts lotsOf; CITY-ALIVE §7.4): the filler buildings; none: the generator's */
	lots?: readonly Lot[] | null;
	ads?: Record<string, Billboard | null>;
	plots?: { col: number; row: number; handle: string }[];
	car?: CarLook | null;
	/** the player's private jet (JETS key), parked at the airport */
	jet?: string | null;
	avatar?: Partial<Look> | null;
	winter?: boolean;
	coat?: boolean;
	isMobile?: boolean;
	/** don't build the crowds yet: the owner calls addCrowd() once the first frame is up (spreads the work) */
	lazyCrowd?: boolean;
	/** called whenever an async model arrives; the owner re-renders */
	requestRender: () => void;
	/** skip the crowds and the driving cars (the trailer stages its own) */
	quiet?: boolean;
	/** draw the player's figure at home (default true) */
	player?: boolean;
	/** a ring at the player's feet (default true; off for the logged-out landing map) */
	markPlayer?: boolean;
	/** crowd detail: 'low' merges each figure into one draw call (the live map); 'high' for close-up renders */
	crowdLod?: 'high' | 'low';
	/** draw the rentable sea-plot grid on the lagoon (default true) */
	seaPlots?: boolean;
	/** fills empty billboards with these instead of "Your ad here" (the trailer) */
	fillerAds?: { headline: string; advertiser: string; color?: string }[];
	/**
	 * draw identical trees and filler blocks as instanced batches (a handful of draw calls). Default on for the
	 * live map; off when crowdLod is 'high' (the trailer fades single buildings out of the camera's way).
	 */
	batch?: boolean;
	/** local hour of day (0-24) for the light; omitted = noon */
	hour?: number;
	/** models arrived so far, out of all requested */
	onProgress?: (done: number, total: number) => void;
	/**
	 * people, the parked car and the street traffic at their real size against the buildings (METRE). Default on;
	 * off for close-up renders (crowdLod 'high': the trailer stages its own toy-scale figures beside them)
	 */
	trueScale?: boolean;
}
/**
 * A driving car. `road`/`s`/`dir`/`v` move it along its whole road (the map); `a`/`b`/`t`/`speed`/`lane` are the
 * same car as a loop over one stretch of ground road, for renderers that only know segments (the trailer).
 */
export interface Mover {
	slot: THREE_NS.Group;
	a: { x: number; z: number };
	b: { x: number; z: number };
	t: number;
	speed: number;
	lane: number;
	road: Road;
	s: number;
	dir: 1 | -1;
	/** world units per second */
	v: number;
	/** +1 keep right, -1 keep left */
	side: number;
}
export interface Bobber { obj: THREE_NS.Object3D; base: number; phase: number }

type TripMode = Mode;
/** what carries you on a trip */
export type TripVehicle = 'okada' | 'keke' | 'bus' | 'train' | 'sedan' | 'car';
/** a figure the owner built for the trip (the kit character when there is one), driven clip by clip */
export interface TripFigure {
	root: THREE_NS.Object3D;
	play?: (clip: 'walk' | 'run' | 'idle' | 'ride' | 'sit') => unknown;
	setRate?: (k: number) => void;
	update?: (dt: number) => void;
	/** ground speed of the walk and run clips at rate 1, world units a second (CLIP_SPEED × scale) */
	walkSpeed?: number;
	runSpeed?: number;
	/** how high above its root the figure sits when riding (world units) */
	rideY?: number;
	/** how high above its root the hips are in the sit clip (world units): the keke's bench */
	seatY?: number;
}
export interface TripStart {
	from: string;
	to: string;
	mode: Mode;
	/** animation length (contract tripMs) */
	ms: number;
	route: Route;
	/** depart (600 ms) and wait for confirm() or refuse(): the optimistic start */
	pending?: boolean;
	figure?: TripFigure | null;
	/** your own car (mode 'car') */
	car?: CarLook | null;
}
/** a trip playing on the map: the owner steps it every frame and follows `pos` with the camera */
export interface TripRun {
	readonly mode: Mode;
	readonly vehicle: TripVehicle | 'figure';
	/** where the traveller is (the camera follows it) */
	pos: { x: number; y: number; z: number };
	/** how high the "📍 you" pill floats above pos, and whether it shows (you are inside a vehicle) */
	pillY: number;
	showPill: boolean;
	/** what the trip camera frames (world units): a vehicle's length, a walking figure's height; and its middle's height */
	size: number;
	/** which way it faces (radians about y: 0 is +z) */
	yaw: number;
	midY: number;
	/** the traveller's real size now (metres, in its own frame: length along the way, width, height) */
	measure(): { len: number; w: number; h: number } | null;
	phase: 'depart' | 'hold' | 'travel' | 'back' | 'done';
	outcome: 'arrived' | 'back' | null;
	/** how far along, 0..1, and the clock (ms since departure) */
	k: number;
	t: number;
	/** advances to `now` (ms); false once the trip is over (outcome set) */
	step(now: number): boolean;
	/** the server said yes (optionally with its own length) */
	confirm(ms?: number): void;
	/** the server said no: the traveller turns back to the start */
	refuse(): void;
	/** jump to the end (or back to the start when refused or unconfirmed) */
	skip(): void;
	/** draw calls the trip adds (its visible meshes) */
	calls(): number;
	/** takes the traveller off the map and puts your figure where the trip left you */
	dispose(): void;
}

/**
 * Your work vehicle in the drive view (WORK-SPEC §2.15; builder D): built once per kind on first use and kept for the scene's
 * life (hidden between drives), apart from the trips' own travellers, so "Leave work and go" can start a trip while it fades.
 * The owner (CityScene) poses it every frame from the drive timeline (src/lib/game/drive.ts) and puts your figure on it.
 */
export interface DriveRig {
	readonly kind: DriveVehicle;
	/** where you are on it: astride (okada, moped), at the keke's front seat, or hidden inside (the danfo, a car) */
	readonly you: 'ride' | 'drive' | 'inside';
	/** passengers it can show seated (the okada's pillion, the keke's bench); none inside a car */
	readonly seats: number;
	/** its length (world units): what the trip camera frames */
	readonly len: number;
	/** how high the "📍 you" pill floats over its root, and its middle's height (world units) */
	pillY(): number;
	midY(): number;
	/** the vehicle at (x, y, z) facing `yaw`, `n` passengers on its seats, grown to `grow` (0.001..1: the 300 ms fade in and out) */
	pose(x: number, y: number, z: number, yaw: number, n: number, grow: number): void;
	/** your figure on it where it stands now: your plain figure or the kit traveller's root (`fig` set), at `k` of its own scale */
	seat(o: THREE_NS.Object3D, fig: TripFigure | null): void;
	/** your figure's scale on it (the keke's seat is a little small for a grown person: KEKE_K) */
	readonly youK: number;
	/** a passenger on foot, two at most: shown at (x, z) facing `yaw`, `walking` with a step's bob at `t` s; or hidden */
	walker(i: number, on: boolean, x?: number, z?: number, yaw?: number, walking?: boolean, t?: number): void;
	/** where passenger `i` stands (walker) or sits (seat, i ≥ 10): for a bubble; null when hidden */
	headOf(who: 'walker' | 'seat', i: number, out: { x: number; y: number; z: number }): boolean;
	/** a passenger's little hop after a task (0..1 through the 300 ms), on walker 0 or else the first seat */
	hop(h: number): void;
	show(on: boolean): void;
	/** what it draws now, its passengers included (not your figure): meshes and triangles (§10's drive row) */
	cost(): { calls: number; tris: number };
}

/**
 * True scale (C2). The map has two scales. Its geography is compressed: between places a world unit is 6 map units,
 * 300-780 m of real ground (CITY_TRANSFORMS mPerUnit × 6: Lagos 444 m, Abuja 300, Port Harcourt 330, London 360,
 * Toronto 690, Houston 780). Its buildings are not: Home, a two-storey house (Kenney suburban type C), stands 1.4 units,
 * so a building's unit is about 5 m and a metre is METRE world units. Everything that stands or drives among the
 * buildings is drawn at its real size on that scale, at every zoom (nothing grows with the camera's distance): a person
 * 1.75 m, an okada 2 m, a keke 2.6 m, a danfo 5 m, a bus 12 m, a sedan 4.6 m. The "📍 you" pill and the ring at your
 * feet (screen-space and a ground mark, not a bigger model) and a trip camera that comes in close keep you easy to find.
 */
export const METRE = 0.2;
/** real sizes, metres */
export const REAL = { person: 1.75, okada: 2.0, keke: 2.6, danfo: 5.0, bus: 12, sedan: 4.6, suv: 4.8, van: 5.0 } as const;
/** buildAvatar's (and the kit's) figure is 1.2 tall at scale 1: this scale makes it a 1.75 m person */
export const FIGURE_SCALE = (REAL.person * METRE) / 1.2;
/** the old toy figure (scale 1.15) to the true one: the okada and the keke were built round that rider, so they shrink with it */
const TOY = FIGURE_SCALE / 1.15;
/** each garage car's real length (metres) */
const CAR_LEN: Record<string, number> = {
	boxer: 2.0, corolla: 4.54, accord: 4.9, camry: 4.88, sienna: 5.17, lexus: 4.89, bmw3: 4.71, prado: 4.84, hilux: 5.33,
	x5: 4.92, gwagon: 4.87, m5: 4.98, lx: 5.1, range: 5.26, bentayga: 5.14, urus: 5.11, maybach: 5.47, cullinan: 5.34,
	phantom: 5.76, chiron: 4.54
};
/** the street traffic's real length (metres) by kit model: Lagos's yellow vans are danfos */
const TRAFFIC_LEN: Record<string, number> = { 'car/sedan.glb': REAL.sedan, 'car/taxi.glb': REAL.sedan, 'car/suv.glb': REAL.suv, 'car/van.glb': REAL.van };
/**
 * The kit's cars are toys: at a sedan's real 4.6 m length the model is 2.7 m wide and 2.35 m tall. At true scale they
 * are drawn this much narrower and lower (x, y), length kept: a 2 m wide car, under 2 m tall, beside a 1.75 m person.
 */
const KIT_CAR_SQUASH = [0.75, 0.8] as const;
/** a train car's real size (metres): a deep Tube car, a Toronto subway car */
const TRAIN_CAR: Record<string, { len: number; w: number; h: number }> = { london: { len: 16.5, w: 2.65, h: 2.9 }, toronto: { len: 23, w: 3.1, h: 3.65 }, other: { len: 20, w: 3, h: 3.6 } };

/** How each car in the garage looks parked at home: model, size, and squash/stretch for a distinct silhouette. */
const CAR_STYLE: Record<string, { foot: number; sx?: number; sy?: number; sz?: number; okada?: boolean; wing?: boolean }> = {
	boxer: { foot: 0.95, okada: true },
	corolla: { foot: 1.3 }, accord: { foot: 1.32 }, camry: { foot: 1.38 }, bmw3: { foot: 1.38, sy: 0.92 },
	sienna: { foot: 1.45 }, lexus: { foot: 1.45 }, prado: { foot: 1.52, sy: 1.06 }, hilux: { foot: 1.55, sy: 0.96, sz: 1.08 },
	x5: { foot: 1.5, sy: 0.98 }, gwagon: { foot: 1.52, sx: 0.94, sy: 1.2 }, m5: { foot: 1.45, sx: 1.05, sy: 0.84 },
	lx: { foot: 1.62, sy: 1.08 }, range: { foot: 1.62, sy: 1.04, sz: 1.04 }, bentayga: { foot: 1.62, sx: 1.04 },
	urus: { foot: 1.58, sx: 1.1, sy: 0.8 }, maybach: { foot: 1.7, sy: 0.9, sz: 1.18 }, cullinan: { foot: 1.72, sx: 1.04, sy: 1.14 },
	phantom: { foot: 1.78, sy: 0.94, sz: 1.22 }, chiron: { foot: 1.5, sx: 1.18, sy: 0.6, wing: true }
};
const carIdOf = (c: CarLook) => c.id ?? Object.entries(CARS).find(([, d]) => d.model === c.model && d.tint.toLowerCase() === c.tint.toLowerCase())?.[0] ?? null;

/**
 * Each city's own look, so landing in London does not look like Lagos: the grass and the parks, the shore, the
 * paint on its ordinary buildings (multiplied into the kit's colours: a green roof under a warm wash turns rusty,
 * walls under a brick wash turn red-brown) and its street vehicle (Lagos's yellow danfo, London's red bus).
 */
const CITY_LOOK: Record<City, { ground: number; green: number; shore: number; build: number[]; van?: string }> = {
	// harmattan-warm grass, cream and peach walls, rust on the roofs, yellow danfos
	lagos: { ground: 0xb3c97c, green: 0x93c96c, shore: 0xe2e2b8, build: [0xffffff, 0xffe6c4, 0xffd5a6, 0xf8e3a2, 0xffecd8], van: '#f4c20d' },
	// savanna: drier, browner grass, sand and white walls
	abuja: { ground: 0xbcc283, green: 0x9cc673, shore: 0xe6dfbd, build: [0xffffff, 0xf7e9d2, 0xffdcbc, 0xeef0f6], van: '#f4c20d' },
	// the delta: lush green, walls dulled by soot
	ph: { ground: 0x9cc87b, green: 0x84c26a, shore: 0xd7e6c3, build: [0xffffff, 0xe9e3d9, 0xd9d5cd, 0xf6eadb], van: '#f4c20d' },
	// grey-green, brick terraces, red buses
	london: { ground: 0x9fbe8c, green: 0x86bf78, shore: 0xd2ddcc, build: [0xe3a38b, 0xd58f79, 0xefc5b0, 0xffffff, 0xe5ddd4], van: '#d6262b' },
	// cool lawns, pale brick and glass-grey
	toronto: { ground: 0xa6c48e, green: 0x8fc57d, shore: 0xd8e3d4, build: [0xffffff, 0xdde6f0, 0xf0e1d0, 0xd3dbe6], van: '#e03a2f' },
	// sun-dried grass, stucco and sand
	houston: { ground: 0xbcc786, green: 0xa0c874, shore: 0xe6e2c2, build: [0xfff0d4, 0xffe3bd, 0xffffff, 0xf2dec4], van: '#f8fafc' }
};

/** Light through the day: [hour, hemi sky, hemi ground, hemi intensity, sun colour, sun intensity, sea] (presets from the trailer) */
const SKY: [number, number, number, number, number, number, number][] = [
	[0, 0x8796d6, 0x34405e, 0.95, 0xa9b6ff, 0.6, 0x2a5282],
	[5, 0x8796d6, 0x34405e, 0.95, 0xa9b6ff, 0.6, 0x2a5282],
	[6.3, 0xffe2c4, 0x9a7c66, 0.95, 0xffb070, 1.2, 0x5f9cc8],
	[8, 0xeaf4ff, 0xc9b99a, 0.9, 0xffffff, 1.6, 0x3f9fd6],
	[16.5, 0xeaf4ff, 0xc9b99a, 0.9, 0xffffff, 1.6, 0x3f9fd6],
	[17.8, 0xffe6c2, 0xa58463, 1.0, 0xffc37a, 1.6, 0x4f93c4],
	[18.8, 0x9c95d6, 0x4a3d58, 0.9, 0xd19bff, 0.85, 0x3a5a8c],
	[19.8, 0x8796d6, 0x34405e, 0.95, 0xa9b6ff, 0.6, 0x2a5282],
	[24, 0x8796d6, 0x34405e, 0.95, 0xa9b6ff, 0.6, 0x2a5282]
];

/** Flat-shaded triangles collected into one geometry: roads, decks, dashes and billboard frames become a few draw calls. */
class Geo {
	p: number[] = [];
	n: number[] = [];
	c: number[] = [];
	/** the colour (linear rgb) of the triangles that follow; set it before the first one to give the geometry vertex colours */
	rgb: [number, number, number] | null = null;
	tri(a: number[], b: number[], c: number[], nx: number, ny: number, nz: number) {
		this.p.push(...a, ...b, ...c);
		for (let i = 0; i < 3; i++) this.n.push(nx, ny, nz);
		if (this.rgb) for (let i = 0; i < 3; i++) this.c.push(this.rgb[0], this.rgb[1], this.rgb[2]);
	}
	/** a quad a-b-c-d with normals `n`, its front face turned toward `face` (default: n) */
	quad(a: number[], b: number[], c: number[], d: number[], n: number[], face = n) {
		const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
		const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
		if (fx * face[0] + fy * face[1] + fz * face[2] < 0) [b, d] = [d, b];
		this.tri(a, b, c, n[0], n[1], n[2]);
		this.tri(a, c, d, n[0], n[1], n[2]);
	}
	/** a box centred at c, sized s, turned rotY about y (local x runs along cos/−sin) */
	box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rotY = 0) {
		const co = Math.cos(rotY), si = Math.sin(rotY);
		const w = (lx: number, ly: number, lz: number) => [cx + lx * co + lz * si, cy + ly, cz - lx * si + lz * co];
		const nv = (lx: number, ly: number, lz: number) => [lx * co + lz * si, ly, -lx * si + lz * co];
		const hx = sx / 2, hy = sy / 2, hz = sz / 2;
		this.quad(w(-hx, hy, -hz), w(hx, hy, -hz), w(hx, hy, hz), w(-hx, hy, hz), [0, 1, 0]);
		this.quad(w(-hx, -hy, -hz), w(hx, -hy, -hz), w(hx, -hy, hz), w(-hx, -hy, hz), [0, -1, 0]);
		this.quad(w(hx, -hy, -hz), w(hx, hy, -hz), w(hx, hy, hz), w(hx, -hy, hz), nv(1, 0, 0));
		this.quad(w(-hx, -hy, -hz), w(-hx, hy, -hz), w(-hx, hy, hz), w(-hx, -hy, hz), nv(-1, 0, 0));
		this.quad(w(-hx, -hy, hz), w(hx, -hy, hz), w(hx, hy, hz), w(-hx, hy, hz), nv(0, 0, 1));
		this.quad(w(-hx, -hy, -hz), w(hx, -hy, -hz), w(hx, hy, -hz), w(-hx, hy, -hz), nv(0, 0, -1));
	}
	mesh(THREE: typeof THREE_NS, mat: THREE_NS.Material) {
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
		g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
		if (this.c.length === this.p.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
		g.computeBoundingSphere();
		return new THREE.Mesh(g, mat);
	}
	get empty() { return this.p.length === 0; }
}

/** Frees everything under `root`: geometries, materials and every texture they hold. */
export function disposeTree(root: THREE_NS.Object3D) {
	const seen = new Set<unknown>();
	root.traverse((o) => {
		// a batch owns data textures (its matrices) beside its geometry
		if ((o as THREE_NS.BatchedMesh).isBatchedMesh && !seen.has(o)) { seen.add(o); (o as THREE_NS.BatchedMesh).dispose(); }
		const m = o as THREE_NS.Mesh;
		if (m.geometry && !seen.has(m.geometry) && !m.geometry.userData.keep) { seen.add(m.geometry); m.geometry.dispose(); }
		const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
		for (const mat of mats) {
			if (seen.has(mat) || mat.userData.keep) continue;
			seen.add(mat);
			for (const v of Object.values(mat)) if (v && (v as THREE_NS.Texture).isTexture && !seen.has(v)) { seen.add(v); (v as THREE_NS.Texture).dispose(); }
			mat.dispose();
		}
	});
}

export function buildCity(
	THREE: typeof THREE_NS,
	GLTFLoader: typeof import('three/addons/loaders/GLTFLoader.js').GLTFLoader,
	RoundedBoxGeometry: typeof import('three/addons/geometries/RoundedBoxGeometry.js').RoundedBoxGeometry,
	opts: CityOpts
) {
	const { city, requestRender } = opts;
	const avatar = opts.avatar ?? null;
	const winter = !!opts.winter, coat = !!opts.coat;
	const isMobile = !!opts.isMobile;
	const batch = opts.batch ?? opts.crowdLod !== 'high';
	const trueScale = opts.trueScale ?? opts.crowdLod !== 'high';
	/** your figure's scale, and its height (world units) */
	const meScale = trueScale ? FIGURE_SCALE : 1.15;
	const figureH = 1.2 * meScale;
	const layout = layoutFor(city, opts.map, opts.lots ?? null);
	/** the drawn lots by id (CITY-ALIVE §7): registry lots, or the generator's blocks (temporary ids f-<n>) */
	const lotIndex = new Map<string, Filler>();
	for (const f of layout.fillers) if (f.id) lotIndex.set(f.id, f);
	const scene = new THREE.Scene();
	const pending: Promise<unknown>[] = [];
	let disposed = false;
	let rebuildMe: ((l: Partial<Look> | null, w: boolean, c: boolean) => void) | null = null;
	// one download per file, one decoded image per kit texture, shared by every model that uses it
	THREE.Cache.enabled = true;

	// Lights, same recipe as theirs
	const hemi = new THREE.HemisphereLight(0xeaf4ff, 0xc9b99a, 0.9);
	scene.add(hemi);
	const sun = new THREE.DirectionalLight(0xffffff, 1.6);
	sun.castShadow = true;
	sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
	sun.shadow.camera.left = -40;
	sun.shadow.camera.right = 40;
	sun.shadow.camera.top = 40;
	sun.shadow.camera.bottom = -40;
	sun.shadow.camera.near = 1;
	sun.shadow.camera.far = 120;
	sun.shadow.bias = -0.0005;
	sun.shadow.normalBias = 0.03;
	scene.add(sun, sun.target);

	// the city is a rounded green slab sitting on the sea, the way Lagos Life draws it
	const seaMat = new THREE.MeshStandardMaterial({ color: 0x3f9fd6, roughness: 1 });
	const sea = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), seaMat);
	sea.rotation.x = -Math.PI / 2;
	sea.position.y = -0.5;
	// the sea does not receive shadows: the slab's shadow edge aliases into stair-steps on open water
	sea.receiveShadow = false;
	scene.add(sea);
	const look = CITY_LOOK[city] ?? CITY_LOOK.lagos;
	const slab = new THREE.Mesh(new RoundedBoxGeometry(SLAB.x * 2, 0.6, SLAB.z * 2, 3, 0.6), new THREE.MeshStandardMaterial({ color: look.ground, roughness: 1 }));
	slab.position.set(0, -0.3, 0);
	slab.receiveShadow = true;
	slab.castShadow = true;
	scene.add(slab);

	// ---------- the ground: one sheet painted from the layout's ground raster (water, shore, parks, airports) ----------
	const gm = layout.ground;
	const waterMat = new THREE.MeshStandardMaterial({ color: 0x3f9fd6, roughness: 1, side: THREE.DoubleSide });
	/** a flat ribbon along a polyline (mitred bends), its top at y */
	const ribbon = (g: Geo, pts: Vec2[], hw: number, y: number) => {
		const n = pts.length;
		if (n < 2) return;
		const off = pts.map((p, i) => {
			const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
			const d0 = i > 0 ? Math.hypot(p.x - a.x, p.z - a.z) || 1 : 0, d1 = i < n - 1 ? Math.hypot(b.x - p.x, b.z - p.z) || 1 : 0;
			const t0 = i > 0 ? { x: (p.x - a.x) / d0, z: (p.z - a.z) / d0 } : null, t1 = i < n - 1 ? { x: (b.x - p.x) / d1, z: (b.z - p.z) / d1 } : null;
			let tx = (t0?.x ?? 0) + (t1?.x ?? 0), tz = (t0?.z ?? 0) + (t1?.z ?? 0);
			const l = Math.hypot(tx, tz) || 1;
			tx /= l;
			tz /= l;
			const ref = t1 ?? t0!;
			const m = 1 / Math.max(0.5, tx * ref.x + tz * ref.z);
			return { x: -tz * hw * m, z: tx * hw * m };
		});
		for (let i = 0; i + 1 < n; i++) {
			const p = pts[i], q = pts[i + 1], o = off[i], u = off[i + 1];
			g.quad([p.x + o.x, y, p.z + o.z], [p.x - o.x, y, p.z - o.z], [q.x - u.x, y, q.z - u.z], [q.x + u.x, y, q.z + u.z], [0, 1, 0]);
		}
	};
	const groundU = {
		groundMask: { value: null as THREE_NS.DataTexture | null },
		cWater: { value: new THREE.Color(0x3f9fd6) },
		cShore: { value: new THREE.Color(look.shore) },
		cGreen: { value: new THREE.Color(look.green) },
		cAirport: { value: new THREE.Color(0xd2d6cf) },
		/** at night the water keeps a little light of its own (the city's lights on it), so rivers don't read as cracks */
		waterGlow: { value: 0 }
	};
	{
		const tex = new THREE.DataTexture(gm.data, gm.w, gm.h, THREE.RGBAFormat, THREE.UnsignedByteType);
		tex.magFilter = THREE.LinearFilter;
		tex.minFilter = THREE.LinearFilter;
		tex.generateMipmaps = false;
		tex.needsUpdate = true;
		groundU.groundMask.value = tex;
		const mat = new THREE.MeshLambertMaterial({ color: look.ground });
		// the sheet's own uv (vUv); each layer is an edge at 0.5 in its mask channel, antialiased by its screen-space slope
		mat.defines = { USE_UV: '' };
		mat.onBeforeCompile = (sh) => {
			Object.assign(sh.uniforms, groundU);
			sh.fragmentShader = sh.fragmentShader
				.replace('#include <common>', `#include <common>
uniform sampler2D groundMask;
uniform vec3 cWater, cShore, cGreen, cAirport;
uniform float waterGlow;
float groundEdge(float v) { float w = max(fwidth(v), 0.015); return smoothstep(0.5 - w, 0.5 + w, v); }`)
				.replace('#include <map_fragment>', `#include <map_fragment>
	vec4 gmk = texture2D(groundMask, vUv);
	float waterK = groundEdge(gmk.r);
	diffuseColor.rgb = mix(diffuseColor.rgb, cGreen, groundEdge(gmk.b));
	diffuseColor.rgb = mix(diffuseColor.rgb, cAirport, groundEdge(gmk.a));
	diffuseColor.rgb = mix(diffuseColor.rgb, cShore, groundEdge(gmk.g));
	diffuseColor.rgb = mix(diffuseColor.rgb, cWater, waterK);`)
				.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	totalEmissiveRadiance += cWater * waterK * waterGlow;`);
		};
		mat.customProgramCacheKey = () => 'japa-ground-v2';
		const geo = new THREE.BufferGeometry();
		const X = SLAB.x, Z = SLAB.z, y = 0.004;
		// row 0 of the raster is the north edge (z = -SLAB.z): texture t = 0 there
		geo.setAttribute('position', new THREE.Float32BufferAttribute([-X, y, -Z, -X, y, Z, X, y, Z, X, y, -Z], 3));
		geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
		geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1, 1, 0], 2));
		geo.setIndex([0, 1, 2, 0, 2, 3]);
		geo.computeBoundingSphere();
		const sheet = new THREE.Mesh(geo, mat);
		sheet.receiveShadow = true;
		scene.add(sheet);

		// runways: dark strips with a white centre line
		const runways = new Geo(), runwayLines = new Geo();
		for (const a of layout.airports) for (const w of a.runways) {
			ribbon(runways, w.pts, w.width / 2, 0.02);
			for (let i = 0; i + 1 < w.pts.length; i++) {
				const p = w.pts[i], q = w.pts[i + 1];
				const L = Math.hypot(q.x - p.x, q.z - p.z);
				for (let s = 0.6; s < L - 0.3; s += 1.2) {
					const k = s / L;
					runwayLines.box(p.x + (q.x - p.x) * k, 0.025, p.z + (q.z - p.z) * k, 0.6, 0.01, 0.07, -Math.atan2(q.z - p.z, q.x - p.x));
				}
			}
		}
		if (!runways.empty) {
			const m = runways.mesh(THREE, new THREE.MeshLambertMaterial({ color: 0x6f7782 }));
			m.receiveShadow = true;
			scene.add(m);
			if (!runwayLines.empty) scene.add(runwayLines.mesh(THREE, new THREE.MeshLambertMaterial({ color: 0xf8fafc })));
		}

		// what lies beyond each edge of the slab: water where a big water body (sea, lagoon, lake) runs off the edge,
		// land everywhere else. Sampled along the outermost cells, smoothed over ±3 units so a creek doesn't count.
		const N = { x: gm.w, z: gm.h };
		const profile = (side: 'n' | 's' | 'w' | 'e') => {
			const n = side === 'n' || side === 's' ? N.x : N.z;
			const raw = new Float32Array(n);
			for (let k = 0; k < n; k++) {
				let sum = 0;
				for (let d = 0; d < 3; d++) {
					const i = side === 'w' ? d : side === 'e' ? gm.w - 1 - d : k, j = side === 'n' ? d : side === 's' ? gm.h - 1 - d : k;
					sum += gm.data[4 * (j * gm.w + i)] / 255;
				}
				raw[k] = sum / 3;
			}
			const out = new Float32Array(n), R = Math.round(6 * gm.res);
			let acc = 0;
			for (let k = -R; k < n + R; k++) {
				acc += raw[Math.max(0, Math.min(n - 1, k + R))] - (k - R - 1 >= -R ? raw[Math.max(0, Math.min(n - 1, k - R - 1))] : 0);
				if (k >= 0 && k < n) {
					const v = acc / (2 * R + 1);
					// only a big water body (sea, lagoon, lake: a run of 6+ units) carries on past the edge
					out[k] = v < 0.5 ? 0 : v > 0.8 ? 1 : (v - 0.5) / 0.3;
				}
			}
			return out;
		};
		const edge = { n: profile('n'), s: profile('s'), w: profile('w'), e: profile('e') };
		/** water beyond the slab edge nearest a point outside it: 0 land … 1 water */
		const beyond = (x: number, z: number) => {
			const cx = Math.max(-X, Math.min(X, x)), cz = Math.max(-Z, Math.min(Z, z));
			const ix = Math.max(0, Math.min(N.x - 1, Math.floor((cx + X) * gm.res))), iz = Math.max(0, Math.min(N.z - 1, Math.floor((cz + Z) * gm.res)));
			const outX = Math.abs(x) > X ? Math.abs(x) - X : 0, outZ = Math.abs(z) > Z ? Math.abs(z) - Z : 0;
			const vx = x < -X ? edge.w[iz] : x > X ? edge.e[iz] : null, vz = z < -Z ? edge.n[ix] : z > Z ? edge.s[ix] : null;
			if (vx !== null && vz !== null) return (vx * outX + vz * outZ) / (outX + outZ || 1);
			return vx ?? vz ?? 0;
		};
		// beyond the edges: the land (a darker green) or the big water carries on a little, then both fade into a
		// pale haze, so an inland city doesn't read as an island and the map plainly ends there
		const OUT = 170, RES = 160;
		const px = new Uint8Array(RES * RES * 4);
		const near = new THREE.Color(look.ground).multiplyScalar(0.94), haze = new THREE.Color(0xc6d4cf);
		const nr = near.r * 255, ng = near.g * 255, nb = near.b * 255, dr = haze.r * 255 - nr, dg = haze.g * 255 - ng, db = haze.b * 255 - nb;
		for (let j = 0; j < RES; j++) {
			// row 0 at the plane's v = 0, which lies south (+z)
			const z = OUT - ((j + 0.5) / RES) * OUT * 2;
			const oz = Math.max(0, Math.abs(z) - Z);
			for (let i = 0; i < RES; i++) {
				const x = ((i + 0.5) / RES) * OUT * 2 - OUT;
				const ox = Math.max(0, Math.abs(x) - X);
				const o = 4 * (j * RES + i);
				if (ox === 0 && oz === 0) { px[o + 3] = 255; continue; }
				let k = Math.min(1, Math.max(0, (Math.hypot(ox, oz) - 3) / 34));
				k = k * k * (3 - 2 * k);
				const wet = beyond(x, z);
				// water fades into the haze too: it shows the sea under it until the haze closes in
				const t = wet > 0.5 ? 1 : k;
				px[o] = nr + dr * t;
				px[o + 1] = ng + dg * t;
				px[o + 2] = nb + db * t;
				px[o + 3] = Math.max(1 - wet, k) * 255;
			}
		}
		const outTex = new THREE.DataTexture(px, RES, RES, THREE.RGBAFormat, THREE.UnsignedByteType);
		outTex.magFilter = THREE.LinearFilter;
		outTex.minFilter = THREE.LinearFilter;
		outTex.generateMipmaps = false;
		outTex.needsUpdate = true;
		const outer = new THREE.Mesh(new THREE.PlaneGeometry(OUT * 2, OUT * 2), new THREE.MeshLambertMaterial({ map: outTex, transparent: true, depthWrite: false }));
		outer.rotation.x = -Math.PI / 2;
		outer.position.y = -0.47;
		outer.renderOrder = -1;
		scene.add(outer);

		// the skirt: where a lagoon or the sea runs off the slab, the water runs down its side to the sea
		// (normals point up so it shades exactly like the flat water)
		const skirt = new Geo();
		for (const side of ['n', 's', 'w', 'e'] as const) {
			const horiz = side === 'n' || side === 's';
			const n = horiz ? N.x : N.z;
			let run = -1;
			for (let k = 0; k <= n; k++) {
				const i = horiz ? k : side === 'w' ? 0 : gm.w - 1, j = horiz ? (side === 'n' ? 0 : gm.h - 1) : k;
				const wetHere = k < n && gm.data[4 * (j * gm.w + Math.min(gm.w - 1, i))] >= 128 && edge[side][Math.min(n - 1, k)] > 0.5;
				if (wetHere && run < 0) run = k;
				if (!wetHere && run >= 0) {
					const a = run / gm.res - (horiz ? X : Z), b = k / gm.res - (horiz ? X : Z);
					const sx = side === 'e' ? 1 : -1, sz = side === 's' ? 1 : -1;
					const P = (t: number, inset: number, y: number) => (horiz ? [t, y, sz * (Z + inset)] : [sx * (X + inset), y, t]);
					const out = horiz ? [0, 0, sz] : [sx, 0, 0];
					// starts just inside the sheet's edge (tucked under it) and slopes out past the slab's rounded side
					skirt.quad(P(a, -0.06, 0.02), P(b, -0.06, 0.02), P(b, 0.06, -0.5), P(a, 0.06, -0.5), [0, 1, 0], out);
					run = -1;
				}
			}
		}
		if (!skirt.empty) scene.add(skirt.mesh(THREE, waterMat));
	}

	const fineDetail: THREE_NS.Object3D[] = [];
	// ---------- roads: one ribbon per road with mitred bends; decks rise over water on ramps ----------
	// motorways darker than the streets, so the big roads read at a glance (Houston's loops, London's ring roads)
	const roadMat = new THREE.MeshLambertMaterial({ vertexColors: true });
	const ROAD_RGB: Record<string, [number, number, number]> = Object.fromEntries(
		Object.entries({ motorway: 0xa3abb6, trunk: 0xb6bdc6, primary: 0xd0d4d9, secondary: 0xdadde1 }).map(([k, hex]) => {
			const c = new THREE.Color(hex);
			return [k, [c.r, c.g, c.b]];
		})
	);
	const railMat = new THREE.MeshLambertMaterial({ color: 0x8e949c });
	const dashMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
	const bridgeMat = new THREE.MeshLambertMaterial({ color: 0xc9ced6 });
	const tieMat = new THREE.MeshLambertMaterial({ color: 0x6b5a48 });
	const barrierMat = new THREE.MeshLambertMaterial({ color: 0xf3c33d, side: THREE.DoubleSide });
	{
		const ground = { road: new Geo(), rail: new Geo() };
		const raised = { road: new Geo(), rail: new Geo() };
		const dashes = new Geo(), ties = new Geo(), barriers = new Geo(), piers = new Geo(), lines = new Geo();
		const segDir = (r: Road, i: number) => {
			const a = r.pts[i], b = r.pts[i + 1];
			const l = r.cum[i + 1] - r.cum[i] || 1;
			return { x: (b.x - a.x) / l, z: (b.z - a.z) / l };
		};
		// each road's box, so "is another road here" only looks at roads nearby
		const boxes = layout.roads.map((r) => {
			let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
			for (const p of r.pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
			const m = r.width / 2 + 0.4;
			return { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m };
		});
		const nearOtherRoad = (self: Road, x: number, z: number) => {
			for (let oi = 0; oi < layout.roads.length; oi++) {
				const o = layout.roads[oi], b = boxes[oi];
				if (o === self || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
				for (let i = 0; i + 1 < o.pts.length; i++) {
					const a = o.pts[i], c = o.pts[i + 1];
					const dx = c.x - a.x, dz = c.z - a.z, l2 = dx * dx + dz * dz || 1;
					const k = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
					if (Math.hypot(a.x + dx * k - x, a.z + dz * k - z) < o.width / 2 + 0.35) return true;
				}
			}
			return false;
		};
		// where roads cross, the bigger road is drawn on top; railways run under the roads
		const LEVEL: Record<string, number> = { motorway: 0.006, trunk: 0.004, primary: 0.002, secondary: 0, rail: -0.03, light_rail: -0.03 };
		/** on (or past) the slab's edge: a road that leaves the map stops dead there */
		const atEdge = (p: Vec2) => Math.abs(p.x) > SLAB.x - 0.3 || Math.abs(p.z) > SLAB.z - 0.3;
		for (const r of layout.roads) {
			const hw = r.width / 2;
			const dy = LEVEL[r.cls] ?? 0;
			ground.road.rgb = ROAD_RGB[r.cls] ?? ROAD_RGB.secondary;
			// sample points: every bend, plus every 0.4 along ramps and decks so the deck can rise
			const ss = [...r.cum];
			for (const l of r.lift) {
				const from = Math.max(0, l.s0 - l.ramp), to = Math.min(r.len, l.s1 + l.ramp);
				for (let s = from; s < to; s += 0.4) ss.push(s);
				ss.push(to, Math.max(0, l.s0), Math.min(r.len, l.s1));
			}
			ss.sort((a, b) => a - b);
			// at a bend the inner edge of the ribbon pulls back by hw·tan(θ/2): keep extra samples clear of
			// that, or the inner edge folds over itself and leaves a hole in the deck
			const keepOut = r.cum.map((c, vi) => {
				if (vi === 0 || vi === r.pts.length - 1) return 0;
				const d0 = segDir(r, vi - 1), d1 = segDir(r, vi);
				const cosA = Math.max(-1, Math.min(1, d0.x * d1.x + d0.z * d1.z));
				return hw * Math.tan(Math.acos(cosA) / 2) + 0.1;
			});
			const vertexAt = new Map(r.cum.map((c, vi) => [c, vi]));
			const vertexOf = (s: number) => {
				const hit = vertexAt.get(s);
				if (hit !== undefined) return hit;
				return r.cum.findIndex((c) => Math.abs(c - s) < 1e-3);
			};
			const uniq = ss
				.filter((s, i) => i === 0 || s - ss[i - 1] > 1e-3)
				.filter((s) => vertexOf(s) >= 0 || r.cum.every((c, vi) => Math.abs(c - s) >= keepOut[vi]));
			const ext = r.width * 0.45;
			const pts = uniq.map((s, k) => {
				const vi = vertexOf(s);
				let tx: number, tz: number, m = 1;
				if (vi > 0 && vi < r.pts.length - 1) {
					const d0 = segDir(r, vi - 1), d1 = segDir(r, vi);
					tx = d0.x + d1.x;
					tz = d0.z + d1.z;
					const l = Math.hypot(tx, tz) || 1;
					tx /= l;
					tz /= l;
					m = 1 / Math.max(0.5, tx * d1.x + tz * d1.z);
				} else {
					const p = roadPoint(r, s);
					tx = p.dx;
					tz = p.dz;
				}
				const p = roadPoint(r, s);
				let x = p.x, z = p.z;
				// the ends run on a little, so roads meet cleanly at junctions (not where a road leaves the map)
				if (k === 0 && !atEdge(p)) { x -= tx * ext; z -= tz * ext; }
				if (k === uniq.length - 1 && !atEdge(p)) { x += tx * ext; z += tz * ext; }
				return { s, x, z, nx: -tz * m, nz: tx * m, ux: -tz, uz: tx, y: roadTopAt(r, s) + dy, lift: liftAt(r, s) };
			});
			/** a ribbon corner, kept on the slab */
			const onSlab = (v: number[]) => [Math.max(-SLAB.x, Math.min(SLAB.x, v[0])), v[1], Math.max(-SLAB.z, Math.min(SLAB.z, v[2]))];
			for (let i = 0; i + 1 < pts.length; i++) {
				const p = pts[i], q = pts[i + 1];
				const g = (p.lift > 0 || q.lift > 0 ? raised : ground)[r.kind];
				const L = (o: typeof p, y: number, k = hw) => onSlab([o.x + o.nx * k, y, o.z + o.nz * k]);
				const R = (o: typeof p, y: number, k = hw) => onSlab([o.x - o.nx * k, y, o.z - o.nz * k]);
				g.quad(L(p, p.y), R(p, p.y), R(q, q.y), L(q, q.y), [0, 1, 0]);
				g.quad(L(p, p.y), L(q, q.y), L(q, q.y - 0.1), L(p, p.y - 0.1), [p.ux, 0, p.uz]);
				g.quad(R(p, p.y), R(q, q.y), R(q, q.y - 0.1), R(p, p.y - 0.1), [-p.ux, 0, -p.uz]);
				// white edge lines on the motorways and trunk roads
				if (r.kind === 'road' && (r.cls === 'motorway' || r.cls === 'trunk')) {
					for (const side of [L, R]) lines.quad(side(p, p.y + 0.008, hw - 0.06), side(q, q.y + 0.008, hw - 0.06), side(q, q.y + 0.008, hw - 0.11), side(p, p.y + 0.008, hw - 0.11), [0, 1, 0]);
				}
				// railings along the deck's edges where the road crosses water (decks are only ever over water)
				if (p.lift > 0.02 || q.lift > 0.02) {
					for (const side of [L, R]) barriers.quad(side(p, p.y, hw - 0.03), side(q, q.y, hw - 0.03), side(q, q.y + 0.16, hw - 0.03), side(p, p.y + 0.16, hw - 0.03), [p.ux, 0, p.uz]);
				}
			}
			// centre dashes on roads (not on ramps, not across junctions); sleepers on rails
			if (r.kind === 'road') {
				const dl = Math.min(0.6, r.width * 0.5), dw = Math.max(0.06, r.width * 0.07);
				for (let s = 0.7; s < r.len - 0.4; s += 1.4) {
					const lf = liftAt(r, s);
					if (lf > 0 && lf < 1) continue;
					const p = roadPoint(r, s);
					if (nearOtherRoad(r, p.x, p.z)) continue;
					dashes.box(p.x, roadTopAt(r, s) + dy + 0.012, p.z, dl, 0.02, dw, -Math.atan2(p.dz, p.dx));
				}
			} else {
				for (let s = 0.35; s < r.len; s += 0.7) {
					const p = roadPoint(r, s);
					ties.box(p.x, roadTopAt(r, s) + dy - 0.03, p.z, 0.1, 0.07, r.width + 0.16, -Math.atan2(p.dz, p.dx));
				}
			}
			// piers under full-height decks
			for (const l of r.lift) {
				const n = Math.max(1, Math.round((l.s1 - l.s0) / 3));
				for (let k = 0; k <= n; k++) {
					const s = l.s0 + ((l.s1 - l.s0) * k) / n;
					const p = roadPoint(r, s);
					const top = roadTopAt(r, s) + dy - 0.1;
					piers.box(p.x, (top - 0.3) / 2, p.z, 0.32, top + 0.3, r.width * 0.75, -Math.atan2(p.dz, p.dx));
				}
			}
		}
		const add = (g: Geo, mat: THREE_NS.Material, cast: boolean) => {
			if (g.empty) return null;
			const m = g.mesh(THREE, mat);
			m.receiveShadow = true;
			m.castShadow = cast;
			scene.add(m);
			return m;
		};
		add(ground.road, roadMat, false);
		add(ground.rail, railMat, false);
		add(raised.road, bridgeMat, true);
		add(raised.rail, railMat, true);
		const dashMesh = add(dashes, dashMat, false);
		add(lines, dashMat, false);
		const tieMesh = add(ties, tieMat, false);
		// the fine print (lane dashes, sleepers) only close up: zoomed out it is just noise
		if (dashMesh) fineDetail.push(dashMesh);
		if (tieMesh) fineDetail.push(tieMesh);
		add(barriers, barrierMat, true);
		add(piers, bridgeMat, true);
	}

	// ---------- model loading with fallbacks ----------
	const loader = new GLTFLoader();
	const cache = new Map<string, Promise<THREE_NS.Group | null>>();
	const sharedTex = new Map<unknown, THREE_NS.Texture>();
	let done = 0;
	const progress = () => opts.onProgress?.(done, cache.size);
	/** a model whose meshes share one material becomes a single mesh: a parked car is one draw call, not five */
	const mergeMeshes = (root: THREE_NS.Group): THREE_NS.Group => {
		root.updateMatrixWorld(true);
		const meshes: THREE_NS.Mesh[] = [];
		root.traverse((o) => { if ((o as THREE_NS.Mesh).isMesh) meshes.push(o as THREE_NS.Mesh); });
		if (meshes.length < 2) return root;
		const mat = meshes[0].material;
		if (Array.isArray(mat) || meshes.some((m) => m.material !== mat)) return root;
		const names = Object.keys(meshes[0].geometry.attributes).sort().join();
		if (meshes.some((m) => Object.keys(m.geometry.attributes).sort().join() !== names || m.geometry.morphAttributes.position)) return root;
		const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
		const geos = meshes.map((m) => {
			const g = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
			return g.index ? g.toNonIndexed() : g;
		});
		const merged = new THREE.BufferGeometry();
		for (const name of Object.keys(geos[0].attributes)) {
			const size = geos[0].attributes[name].itemSize;
			const total = geos.reduce((a, g) => a + g.attributes[name].count, 0);
			const arr = new Float32Array(total * size);
			let off = 0;
			for (const g of geos) {
				const at = g.attributes[name];
				for (let i = 0; i < at.count; i++) for (let c = 0; c < size; c++) arr[off++] = at.getComponent(i, c);
			}
			merged.setAttribute(name, new THREE.BufferAttribute(arr, size));
		}
		for (const g of geos) g.dispose();
		const out = new THREE.Group();
		const mesh = new THREE.Mesh(merged, mat);
		mesh.castShadow = true;
		mesh.receiveShadow = true;
		out.add(mesh);
		return out;
	};
	const loadModel = (rel: string) => {
		if (!cache.has(rel)) {
			cache.set(
				rel,
				new Promise((resolve) => {
					// a flaky connection gets two more tries before the placeholder box stays
					const attempt = (n: number) =>
						loader.load(
							`${MODEL_BASE}/${rel}`,
							(g) => {
								g.scene.traverse((o) => {
									const m = o as THREE_NS.Mesh;
									if (!m.isMesh) return;
									m.castShadow = true;
									m.receiveShadow = true;
									for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
										const sm = mat as THREE_NS.MeshStandardMaterial;
										// the palms ship as fully metallic; with no environment map that renders black
										if (sm.isMeshStandardMaterial && sm.metalness > 0.2) {
											sm.metalness = 0;
											sm.roughness = 1;
										}
										// every model in a kit shares its colormap: one texture on the GPU, not one per model
										const map = (mat as THREE_NS.MeshStandardMaterial).map;
										if (map?.image) {
											const twin = sharedTex.get(map.image);
											if (twin && twin !== map && twin.flipY === map.flipY && twin.wrapS === map.wrapS && twin.wrapT === map.wrapT) {
												(mat as THREE_NS.MeshStandardMaterial).map = twin;
												map.dispose();
											} else if (!twin) sharedTex.set(map.image, map);
										}
									}
								});
								done++;
								progress();
								resolve(mergeMeshes(g.scene));
							},
							undefined,
							() => {
								if (n < 2 && !disposed) setTimeout(() => attempt(n + 1), 1200 * 3 ** n);
								else {
									done++;
									progress();
									resolve(null);
								}
							}
						);
					attempt(0);
				})
			);
			progress();
		}
		return cache.get(rel)!;
	};

	/** car paint: recolour the saturated body swatches of the kit texture, keeping windows, tyres and shading */
	const paintCache = new Map<string, THREE_NS.Texture>();
	const paintTexture = (src: THREE_NS.Texture, tint: string) => {
		const key = `${src.uuid}|${tint}`;
		const hit = paintCache.get(key);
		if (hit) return hit;
		const img = src.image as CanvasImageSource & { width: number; height: number };
		const c = document.createElement('canvas');
		c.width = img.width;
		c.height = img.height;
		const g = c.getContext('2d', { willReadFrequently: true })!;
		g.drawImage(img, 0, 0);
		const data = g.getImageData(0, 0, c.width, c.height);
		const hex = parseInt(tint.replace('#', ''), 16);
		let tr = ((hex >> 16) & 255) / 255, tg = ((hex >> 8) & 255) / 255, tb = (hex & 255) / 255;
		// never a featureless black blob: very dark paint is lifted to a deep gunmetal
		const lum = 0.299 * tr + 0.587 * tg + 0.114 * tb;
		if (lum < 0.16) {
			const k = (0.16 - lum) / 0.16;
			tr += (0.16 - tr) * k;
			tg += (0.18 - tg) * k;
			tb += (0.22 - tb) * k;
		}
		const d = data.data;
		for (let i = 0; i < d.length; i += 4) {
			const r = d[i], gg = d[i + 1], b = d[i + 2];
			const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
			if (mx - mn < 70 || mx < 90) continue;
			const shade = Math.max(0.6, Math.min(1.35, (0.299 * r + 0.587 * gg + 0.114 * b) / 140));
			d[i] = Math.min(255, tr * 255 * shade);
			d[i + 1] = Math.min(255, tg * 255 * shade);
			d[i + 2] = Math.min(255, tb * 255 * shade);
		}
		g.putImageData(data, 0, 0);
		const t = src.clone();
		t.source = new THREE.TextureSource(c);
		t.needsUpdate = true;
		paintCache.set(key, t);
		return t;
	};
	const box3 = new THREE.Box3();
	const size = new THREE.Vector3();
	/** Clone, scale so that the footprint (or height) matches, and sit on the ground. */
	const instance = (model: THREE_NS.Group, opts: { footprint?: number; height?: number; tint?: string; paint?: boolean; squash?: readonly [number, number] }) => {
		const m = model.clone(true);
		if (opts.tint) {
			const tint = new THREE.Color(opts.tint);
			m.traverse((o) => {
				const mesh = o as THREE_NS.Mesh;
				if (!mesh.isMesh) return;
				const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
				const out = mats.map((mat) => {
					const c = (mat as THREE_NS.MeshStandardMaterial).clone();
					// cars get a paint job; buildings get a wash of colour
					if (opts.paint && c.map) c.map = paintTexture(c.map, opts.tint!);
					else if ('color' in c) c.color.multiply(tint);
					return c;
				});
				mesh.material = out.length === 1 ? out[0] : out;
			});
		}
		box3.setFromObject(m);
		box3.getSize(size);
		let s = 1;
		if (opts.footprint) s = opts.footprint / Math.max(size.x, size.z, 0.001);
		else if (opts.height) s = opts.height / Math.max(size.y, 0.001);
		m.scale.setScalar(s);
		// narrower and lower than the model, its length kept (KIT_CAR_SQUASH)
		if (opts.squash) { m.scale.x *= opts.squash[0]; m.scale.y *= opts.squash[1]; }
		box3.setFromObject(m);
		const center = box3.getCenter(new THREE.Vector3());
		m.position.set(-center.x, -box3.min.y, -center.z);
		const g = new THREE.Group();
		g.add(m);
		return { group: g, height: box3.max.y - box3.min.y };
	};
	const modelDone = () => {
		if (!disposed) requestRender();
	};
	/** Places a model at x,z (rotated), keeping `fallback` until it arrives. Returns the slot group. */
	const place = (rel: string, x: number, z: number, rot: number, opts: { footprint?: number; height?: number; y?: number; tint?: string; paint?: boolean; squash?: readonly [number, number]; parent?: THREE_NS.Object3D }, fallback?: THREE_NS.Object3D, onHeight?: (h: number) => void) => {
		const slot = new THREE.Group();
		slot.position.set(x, opts.y ?? 0, z);
		slot.rotation.y = rot;
		if (fallback) slot.add(fallback);
		(opts.parent ?? scene).add(slot);
		const p = loadModel(rel).then((model) => {
			if (!model || disposed || !slot.parent) return;
			const { group, height } = instance(model, opts);
			if (fallback) {
				slot.remove(fallback);
				disposeTree(fallback);
			}
			slot.add(group);
			// moving things do not cast shadows: the shadow map can then be cached between ambient frames
			if (slot.userData.mover) group.traverse((o) => { (o as THREE_NS.Mesh).castShadow = false; });
			onHeight?.(height);
			modelDone();
		});
		pending.push(p);
		return slot;
	};
	/** Many copies of one model as instanced meshes (one draw call per sub-mesh); fallbacks until it arrives. */
	const placeMany = (rel: string, items: { x: number; z: number; rot: number; height: number; fallback: THREE_NS.Object3D }[]) => {
		const fb = new THREE.Group();
		for (const it of items) {
			it.fallback.position.set(it.x, 0, it.z);
			it.fallback.rotation.y = it.rot;
			fb.add(it.fallback);
		}
		scene.add(fb);
		const p = loadModel(rel).then((model) => {
			if (!model || disposed) return;
			model.updateMatrixWorld(true);
			box3.setFromObject(model);
			box3.getSize(size);
			const c = box3.getCenter(new THREE.Vector3());
			const base = new THREE.Matrix4().makeTranslation(-c.x, -box3.min.y, -c.z);
			const meshes: THREE_NS.Mesh[] = [];
			model.traverse((o) => { if ((o as THREE_NS.Mesh).isMesh) meshes.push(o as THREE_NS.Mesh); });
			const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
			for (const mesh of meshes) {
				const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, items.length);
				items.forEach((it, i) => {
					const s = it.height / Math.max(size.y, 0.001);
					m4.compose(v.set(it.x, 0, it.z), q.setFromAxisAngle(up, it.rot), sc.set(s, s, s)).multiply(base).multiply(mesh.matrixWorld);
					im.setMatrixAt(i, m4);
				});
				im.castShadow = true;
				im.receiveShadow = true;
				im.computeBoundingSphere();
				scene.add(im);
			}
			scene.remove(fb);
			disposeTree(fb);
			modelDone();
		});
		pending.push(p);
	};

	/**
	 * Many copies of several models from one kit as a single BatchedMesh: one material (the kit's shared
	 * colour map), each copy culled on its own, so a phone only draws the blocks on its screen. Models
	 * that can't join a batch (several materials) go to placeMany instead.
	 */
	const placeBatch = (items: { rel: string; x: number; z: number; rot: number; height: number; fallback: THREE_NS.Object3D; tint?: number }[]) => {
		if (!items.length) return;
		const fb = new THREE.Group();
		for (const it of items) {
			it.fallback.position.set(it.x, 0, it.z);
			it.fallback.rotation.y = it.rot;
			fb.add(it.fallback);
		}
		scene.add(fb);
		const rels = [...new Set(items.map((i) => i.rel))];
		const p = Promise.all(rels.map(loadModel)).then((models) => {
			if (disposed) return;
			const src = new Map<string, { geo: THREE_NS.BufferGeometry; base: THREE_NS.Matrix4; sizeY: number; mat: THREE_NS.Material }>();
			let attrs = '';
			rels.forEach((rel, i) => {
				const model = models[i];
				if (!model) return;
				model.updateMatrixWorld(true);
				const meshes: THREE_NS.Mesh[] = [];
				model.traverse((o) => { if ((o as THREE_NS.Mesh).isMesh) meshes.push(o as THREE_NS.Mesh); });
				if (meshes.length !== 1 || Array.isArray(meshes[0].material)) return;
				let geo = meshes[0].geometry;
				const names = Object.keys(geo.attributes).sort().join();
				if (attrs && names !== attrs) return;
				attrs = names;
				if (!geo.index) {
					geo = geo.clone();
					geo.setIndex(Array.from({ length: geo.attributes.position.count }, (_, k) => k));
				}
				box3.setFromObject(model);
				box3.getSize(size);
				const c = box3.getCenter(new THREE.Vector3());
				src.set(rel, { geo, base: new THREE.Matrix4().makeTranslation(-c.x, -box3.min.y, -c.z).multiply(meshes[0].matrixWorld), sizeY: size.y, mat: meshes[0].material as THREE_NS.Material });
			});
			const inBatch = items.filter((it) => src.has(it.rel));
			if (inBatch.length) {
				let verts = 0, idx = 0;
				for (const g of src.values()) { verts += g.geo.attributes.position.count; idx += g.geo.index!.count; }
				const bm = new THREE.BatchedMesh(inBatch.length, verts, idx, src.values().next().value!.mat);
				const gid = new Map([...src].map(([rel, g]) => [rel, bm.addGeometry(g.geo)]));
				const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
				const paint = new THREE.Color();
				for (const it of inBatch) {
					const g = src.get(it.rel)!;
					const k = it.height / Math.max(g.sizeY, 0.001);
					const id = bm.addInstance(gid.get(it.rel)!);
					bm.setMatrixAt(id, m4.compose(v.set(it.x, 0, it.z), q.setFromAxisAngle(up, it.rot), sc.set(k, k, k)).multiply(g.base));
					// the city's paint on its ordinary buildings (white: the kit's own colours)
					if (it.tint !== undefined) bm.setColorAt(id, paint.setHex(it.tint));
				}
				bm.castShadow = true;
				bm.receiveShadow = true;
				scene.add(bm);
			}
			scene.remove(fb);
			const rest = items.filter((it) => !src.has(it.rel));
			for (const it of inBatch) disposeTree(it.fallback);
			if (rest.length) {
				// keep their fallbacks until placeMany swaps them
				const byRel = new Map<string, typeof rest>();
				for (const it of rest) { if (!byRel.has(it.rel)) byRel.set(it.rel, []); byRel.get(it.rel)!.push(it); }
				for (const [rel, its] of byRel) placeMany(rel, its);
			}
			modelDone();
		});
		pending.push(p);
	};

	// ---------- fallback primitives (used until a model loads, or if it never does) ----------
	const lam = (color: number) => new THREE.MeshLambertMaterial({ color });
	const legMat = lam(0x3a3f47);
	const steelMat = lam(0x8a9099);
	const backMat = new THREE.MeshLambertMaterial({ color: 0xdfe3e8 });
	// the placeholders share their geometry and materials (hundreds of them stand in for a second while the
	// models load); disposeTree leaves anything marked keep, and dispose() frees these at the end
	const shared: { dispose: () => void }[] = [];
	const keep = <T extends THREE_NS.BufferGeometry | THREE_NS.Material>(o: T) => {
		o.userData.keep = true;
		shared.push(o);
		return o;
	};
	const unitBox = keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
	const fbMats = new Map<number, THREE_NS.Material>();
	const fbMat = (color: number) => {
		let m = fbMats.get(color);
		if (!m) fbMats.set(color, (m = keep(lam(color))));
		return m;
	};
	const fbBox = (w: number, h: number, d: number, color: number) => {
		const m = new THREE.Mesh(unitBox, fbMat(color));
		m.scale.set(w, h, d);
		m.castShadow = true;
		m.receiveShadow = true;
		return m;
	};
	const FB_COLORS = [0xf1e3c2, 0xdbe4f0, 0xfde68a, 0xe9d1c4, 0xd1fae5, 0xe0f2fe, 0xf4efe6];
	const fbBuilding = (kind: BuildingKind, h: number, tint?: string, seed = 0) => {
		const g = new THREE.Group();
		const w = kind === 'airport' ? 5 : kind === 'mall' ? 3.6 : 2.0;
		g.add(fbBox(w, Math.max(h, 1), 1.8, tint ? new THREE.Color(tint).getHex() : FB_COLORS[seed % FB_COLORS.length]));
		return g;
	};
	const fbTrunk = keep(new THREE.CylinderGeometry(0.08, 0.12, 1, 6).translate(0, 0.5, 0));
	const fbCone = keep(new THREE.ConeGeometry(0.55, 1.3, 6));
	const fbBall = keep(new THREE.IcosahedronGeometry(0.6, 0));
	const fbTree = (kind: 'round' | 'cone' | 'palm', s: number) => {
		const g = new THREE.Group();
		const trunk = new THREE.Mesh(fbTrunk, fbMat(0x8a6342));
		trunk.scale.set(s, (kind === 'palm' ? 2 : 0.6) * s, s);
		g.add(trunk);
		const crown = new THREE.Mesh(kind === 'cone' ? fbCone : fbBall, fbMat(kind === 'cone' ? 0x2e9e5b : 0x3bb36a));
		crown.scale.setScalar(s);
		crown.position.y = kind === 'palm' ? 2 * s : kind === 'round' ? 0.95 * s : 1.1 * s;
		crown.castShadow = true;
		g.add(crown);
		return g;
	};

	// ---------- landmarks and signature places, built from primitives so each city reads at a glance ----------
	const vcMat = new THREE.MeshLambertMaterial({ vertexColors: true });
	const rgb = (hex: number): [number, number, number] => {
		const c = new THREE.Color(hex);
		return [c.r, c.g, c.b];
	};
	/** a tapered tube from radius r0 at y0 to r1 at y1 around (cx, cz), its top capped */
	const tube = (g: Geo, cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, seg = 14, cap = true) => {
		const at = (a: number, r: number, y: number) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
		for (let i = 0; i < seg; i++) {
			const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
			const slope = (r0 - r1) / Math.max(0.01, y1 - y0);
			const l = Math.hypot(1, slope);
			g.quad(at(a0, r0, y0), at(a1, r0, y0), at(a1, r1, y1), at(a0, r1, y1), [Math.cos(am) / l, slope / l, Math.sin(am) / l]);
			if (cap && r1 > 0.001) g.quad(at(a0, r1, y1), at(a1, r1, y1), [cx, y1, cz], [cx, y1, cz], [0, 1, 0]);
		}
	};
	/** a dome of radius r sitting on y */
	const dome = (g: Geo, cx: number, cz: number, y: number, r: number, bands = 6) => {
		for (let j = 0; j < bands; j++) {
			const p0 = (j / bands) * (Math.PI / 2), p1 = ((j + 1) / bands) * (Math.PI / 2);
			tube(g, cx, cz, y + Math.sin(p0) * r, y + Math.sin(p1) * r, Math.cos(p0) * r, Math.cos(p1) * r, 16, false);
		}
	};
	const solid = (g: Geo, x: number, z: number, rot: number) => {
		const m = g.mesh(THREE, vcMat);
		m.position.set(x, 0, z);
		m.rotation.y = rot;
		m.castShadow = true;
		m.receiveShadow = true;
		m.userData.occluder = true;
		m.userData.building = true;
		scene.add(m);
		return m;
	};
	/** a football stadium: an oval bowl of stands in green and white around the pitch */
	const stadium = (x: number, z: number, rot: number) => {
		const g = new Geo();
		const N = 28, ax = 1.55, az = 1.25, ix = 1.0, iz = 0.74, hOut = 0.6, hIn = 0.14;
		const P = (a: number, kx: number, kz: number, y: number) => [Math.cos(a) * kx, y, Math.sin(a) * kz];
		for (let i = 0; i < N; i++) {
			const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, am = (a0 + a1) / 2;
			g.rgb = rgb(i % 2 ? 0x2f9e62 : 0xf2f4f2);
			// the raked seating, sloping up and out
			g.quad(P(a0, ix, iz, hIn), P(a1, ix, iz, hIn), P(a1, ax, az, hOut), P(a0, ax, az, hOut), [-Math.cos(am) * 0.6, 0.8, -Math.sin(am) * 0.6]);
			g.rgb = rgb(0xdfe3e6);
			g.quad(P(a0, ax, az, 0), P(a1, ax, az, 0), P(a1, ax, az, hOut), P(a0, ax, az, hOut), [Math.cos(am), 0, Math.sin(am)]);
			g.quad(P(a0, ax, az, hOut), P(a1, ax, az, hOut), P(a1, ax + 0.08, az + 0.08, hOut), P(a0, ax + 0.08, az + 0.08, hOut), [0, 1, 0]);
			g.quad(P(a0, ix, iz, 0.03), P(a1, ix, iz, 0.03), P(a1, ix, iz, hIn), P(a0, ix, iz, hIn), [-Math.cos(am), 0, -Math.sin(am)]);
			// running track, then the pitch
			g.rgb = rgb(0xc8674f);
			g.quad(P(a0, ix * 0.84, iz * 0.8, 0.035), P(a1, ix * 0.84, iz * 0.8, 0.035), P(a1, ix, iz, 0.035), P(a0, ix, iz, 0.035), [0, 1, 0]);
			g.rgb = rgb(0x5cb85c);
			g.quad(P(a0, ix * 0.84, iz * 0.8, 0.04), P(a1, ix * 0.84, iz * 0.8, 0.04), [0, 0.04, 0], [0, 0.04, 0], [0, 1, 0]);
		}
		g.rgb = rgb(0xffffff);
		g.box(0, 0.045, 0, 0.03, 0.01, iz * 1.4);
		solid(g, x, z, rot);
	};
	/** a mosque: a white hall under a dome, minarets at the corners */
	const mosque = (x: number, z: number, rot: number, domeHex: number, minarets: number) => {
		const g = new Geo();
		g.rgb = rgb(0xf6f3ec);
		g.box(0, 0.32, 0, 1.4, 0.64, 1.4);
		tube(g, 0, 0, 0.64, 0.84, 0.46, 0.46, 16, false);
		g.rgb = rgb(domeHex);
		dome(g, 0, 0, 0.84, 0.5);
		tube(g, 0, 0, 1.33, 1.55, 0.05, 0.0, 6);
		const corners = [[0.82, 0.82], [-0.82, -0.82], [-0.82, 0.82], [0.82, -0.82]].slice(0, minarets);
		for (const [cx, cz] of corners) {
			g.rgb = rgb(0xf6f3ec);
			tube(g, cx, cz, 0, 1.75, 0.09, 0.07, 8);
			tube(g, cx, cz, 1.4, 1.48, 0.13, 0.13, 8);
			g.rgb = rgb(domeHex);
			tube(g, cx, cz, 1.75, 2.05, 0.08, 0.0, 8);
		}
		solid(g, x, z, rot);
	};
	/**
	 * London's Masjid al-Bayan: a converted Victorian building off the Old Kent Road. Two storeys of London brick under
	 * a slate roof, a green fascia over the door, and what the congregation added: a small green dome on the ridge and
	 * a slim minaret at the corner. About 400 triangles, like the domed mosque.
	 */
	const victorianMosque = (x: number, z: number, rot: number) => {
		const g = new Geo();
		const W = 1.6, D = 1.05, H = 1.1;
		g.rgb = rgb(0xcfc6b4);
		g.box(0, 0.06, 0, W + 0.06, 0.12, D + 0.06);
		g.rgb = rgb(0x9a4b35);
		g.box(0, H / 2 + 0.06, 0, W, H - 0.12, D);
		// the stone cornice and the string course between the floors
		g.rgb = rgb(0xe9e1cf);
		g.box(0, H + 0.03, 0, W + 0.08, 0.06, D + 0.08);
		g.box(0, 0.62, D / 2 + 0.01, W, 0.04, 0.02);
		// the slate roof, ridge along the front, and its brick gable ends
		const ex = W / 2 + 0.02, ez = D / 2 + 0.04, ey = H + 0.06, ry = H + 0.42;
		g.rgb = rgb(0x4a5160);
		for (const sz of [1, -1]) {
			const l = Math.hypot(ez, ry - ey);
			g.quad([-ex, ey, sz * ez], [ex, ey, sz * ez], [ex, ry, 0], [-ex, ry, 0], [0, ez / l, (sz * (ry - ey)) / l]);
		}
		g.rgb = rgb(0x9a4b35);
		for (const sx of [1, -1]) {
			const gx = sx * (W / 2);
			const a = [gx, ey, -D / 2], b = [gx, ey, D / 2], c = [gx, ry - 0.02, 0];
			// wound to face outward (+x on the east end)
			if (sx > 0) g.tri(a, c, b, 1, 0, 0);
			else g.tri(a, b, c, -1, 0, 0);
		}
		// sash windows: three up, two down either side of the door; two on the east side the camera sees
		g.rgb = rgb(0x26303c);
		const fz = D / 2 + 0.015;
		for (const wx of [-0.52, 0, 0.52]) g.box(wx, 0.86, fz, 0.2, 0.3, 0.03);
		for (const wx of [-0.52, 0.52]) g.box(wx, 0.36, fz, 0.2, 0.3, 0.03);
		for (const wz of [-0.22, 0.22]) g.box(W / 2 + 0.015, 0.86, wz, 0.03, 0.3, 0.2);
		// the door under a green fascia
		g.box(0, 0.28, fz, 0.28, 0.44, 0.03);
		g.rgb = rgb(0x2f7d4f);
		g.box(0, 0.55, fz + 0.01, 0.62, 0.09, 0.03);
		// the dome on the ridge: a white drum, a green dome, a gold finial
		const dx = 0.32;
		g.rgb = rgb(0xf2efe6);
		tube(g, dx, 0, ry - 0.1, ry + 0.06, 0.2, 0.2, 12, false);
		g.rgb = rgb(0x2f9e62);
		dome(g, dx, 0, ry + 0.06, 0.21, 4);
		g.rgb = rgb(0xd9a830);
		tube(g, dx, 0, ry + 0.26, ry + 0.4, 0.03, 0.0, 6);
		// the minaret at the front corner, on the eaves
		const mx = -W / 2 + 0.1, mz = D / 2 - 0.08;
		g.rgb = rgb(0xf2efe6);
		tube(g, mx, mz, ey, 1.9, 0.07, 0.06, 8, false);
		tube(g, mx, mz, 1.62, 1.68, 0.1, 0.1, 8);
		g.rgb = rgb(0x2f9e62);
		tube(g, mx, mz, 1.9, 2.1, 0.07, 0.0, 8);
		// square to its plot, its windowed front turned the quarter that faces the map camera (south)
		solid(g, x, z, rot - Math.round(rot / (Math.PI / 2)) * (Math.PI / 2));
	};
	/** Toronto's CN Tower: the tallest thing on any map */
	const cnTower = (x: number, z: number) => {
		const g = new Geo();
		g.rgb = rgb(0xe8e4da);
		tube(g, 0, 0, 0, 0.5, 0.46, 0.24);
		tube(g, 0, 0, 0.5, 3.9, 0.24, 0.13);
		tube(g, 0, 0, 3.78, 3.96, 0.13, 0.44, 16);
		g.rgb = rgb(0x50677e);
		tube(g, 0, 0, 3.96, 4.16, 0.44, 0.44, 16);
		g.rgb = rgb(0xe8e4da);
		tube(g, 0, 0, 4.16, 4.3, 0.44, 0.13, 16);
		tube(g, 0, 0, 4.3, 5.0, 0.13, 0.09);
		tube(g, 0, 0, 5.0, 5.14, 0.09, 0.18);
		tube(g, 0, 0, 5.14, 5.24, 0.18, 0.08);
		g.rgb = rgb(0xc7ccd3);
		tube(g, 0, 0, 5.24, 6.7, 0.06, 0.012, 8);
		solid(g, x, z, 0);
	};
	/** London's Tower Bridge: two stone towers on the river, the high walkways, the blue chains to the banks */
	const towerBridge = (x: number, z: number, rot: number, half: number) => {
		const g = new Geo();
		const tx = Math.max(0.42, half * 0.42);
		g.rgb = rgb(0xb8bec7);
		g.box(0, 0.3, 0, half * 2 + 0.5, 0.12, 0.5);
		g.rgb = rgb(0x5f8db3);
		for (const sz of [-0.27, 0.27]) g.box(0, 0.42, sz, half * 2 + 0.5, 0.1, 0.05);
		for (const sx of [-tx, tx]) {
			g.rgb = rgb(0xcfc2a5);
			g.box(sx, -0.05, 0, 0.62, 0.4, 0.62);
			g.box(sx, 0.85, 0, 0.44, 1.6, 0.48);
			g.rgb = rgb(0x4f5b6a);
			tube(g, sx, 0, 1.65, 2.05, 0.3, 0.0, 4);
			for (const [cx, cz] of [[0.2, 0.22], [-0.2, 0.22], [0.2, -0.22], [-0.2, -0.22]]) tube(g, sx + cx, cz, 1.65, 1.95, 0.06, 0.0, 6);
			// the chains: from the tower's shoulder down to the bank
			g.rgb = rgb(0x5f8db3);
			const end = Math.sign(sx) * (half + 0.25);
			for (const sz of [-0.25, 0.25]) {
				const a = [sx + Math.sign(sx) * 0.22, 1.15, sz], b = [end, 0.45, sz];
				g.quad(a, b, [b[0], b[1] - 0.08, sz], [a[0], a[1] - 0.08, sz], [0, 0, Math.sign(sz)]);
			}
		}
		g.rgb = rgb(0x8fb6d6);
		g.box(0, 1.36, 0, tx * 2 - 0.44, 0.14, 0.2);
		g.box(0, 1.2, 0, tx * 2 - 0.44, 0.05, 0.2);
		// a little larger than life in height, like every building here
		solid(g, x, z, rot).scale.set(1, 1.35, 1.2);
	};
	/** Abuja's Aso Rock: a great bare granite dome with bush round its foot */
	const asoRock = (x: number, z: number, rot: number) => {
		const ico = new THREE.IcosahedronGeometry(1, 2);
		const pos = ico.getAttribute('position');
		const v = new THREE.Vector3();
		// a fixed lumpy shape (no randomness between visits): bulges from a few sines, squashed and flattened at the base
		for (let i = 0; i < pos.count; i++) {
			v.fromBufferAttribute(pos, i);
			const bump = 1 + 0.16 * Math.sin(v.x * 4.1 + 1.3) * Math.cos(v.z * 3.3) + 0.1 * Math.sin(v.y * 5.2 + v.x * 2.0) + 0.07 * Math.cos(v.z * 7.3 - v.y * 3.1);
			v.multiplyScalar(bump);
			// two summits, the higher to the north-west, a sheer face to the south
			const peak = 1 + 0.35 * Math.exp(-((v.x + 0.35) ** 2 + (v.z + 0.2) ** 2) * 2.5);
			pos.setXYZ(i, v.x * 3.0, Math.max(-0.05, (v.y * 1.9 + 0.45) * (v.y > 0 ? peak : 1)), v.z * 2.3);
		}
		ico.computeVertexNormals();
		const col: number[] = [];
		const lo = new THREE.Color(0x6f8d58), hi = new THREE.Color(0x968b7e), c = new THREE.Color();
		for (let i = 0; i < pos.count; i++) {
			const k = Math.max(0, Math.min(1, (pos.getY(i) - 0.1) / 0.8));
			c.copy(lo).lerp(hi, k);
			col.push(c.r, c.g, c.b);
		}
		ico.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
		const m = new THREE.Mesh(ico, vcMat);
		m.position.set(x, 0, z);
		m.rotation.y = rot;
		m.castShadow = true;
		m.receiveShadow = true;
		m.userData.occluder = true;
		scene.add(m);
	};
	for (const lm of layout.landmarks) {
		if (lm.kind === 'cnTower') cnTower(lm.x, lm.z);
		else if (lm.kind === 'towerBridge') towerBridge(lm.x, lm.z, lm.rot, lm.half);
		else if (lm.kind === 'asoRock') asoRock(lm.x, lm.z, lm.rot);
	}
	/** places drawn as their own thing instead of their Kenney parts (which still set the room they need) */
	const SIGNATURE: Record<string, { h: number; draw: (x: number, z: number, rot: number) => void }> = {
		stadium: { h: 0.7, draw: stadium },
		abjStadium: { h: 0.7, draw: stadium },
		phStadium: { h: 0.7, draw: stadium },
		nationalMosque: { h: 2.1, draw: (x, z, rot) => mosque(x, z, rot, 0xd9a830, 4) },
		mosque: { h: 2.1, draw: (x, z, rot) => mosque(x, z, rot, 0x2f9e62, 2) }
	};

	// pins
	const pinHeights = new Map<Place, number>();
	layout.pins.forEach((p, pi) => {
		if (p.billboard) return;
		pinHeights.set(p.key, p.h);
		// London's mosque is a converted Victorian building, not the domed hall the other cities' mosques are
		const sig = city === 'london' && p.key === 'mosque' ? { h: 2.1, draw: victorianMosque } : SIGNATURE[p.key];
		if (sig) {
			// centred on the room the parts take (the middle of their footprints)
			const ps = p.parts.map((part) => partPos(p, part));
			const cx = ps.reduce((a, q) => a + q.x, 0) / (ps.length || 1), cz = ps.reduce((a, q) => a + q.z, 0) / (ps.length || 1);
			sig.draw(ps.length ? cx : p.x, ps.length ? cz : p.z, p.rot);
			pinHeights.set(p.key, sig.h);
			return;
		}
		p.parts.forEach((part, i) => {
			const { x, z } = partPos(p, part);
			const fb = i === 0 ? fbBuilding(p.kind, p.h, part.tint, pi) : fbBox(0.8, part.height, 0.8, 0xd5dae1);
			// a car on a place's lot (the dealership, the taxi rank, the vans at the warehouse) is its real size too
			const car = part.model.startsWith('car/');
			const size = car && trueScale ? { footprint: (TRAFFIC_LEN[part.model] ?? REAL.sedan) * METRE, squash: KIT_CAR_SQUASH } : { height: part.height };
			const slot = place(part.model, x, z, p.rot + (part.rot ?? 0), { ...size, tint: part.tint, paint: car }, fb, (h) => {
				if (i === 0) {
					pinHeights.set(p.key, h);
					requestRender();
				}
			});
			slot.userData.occluder = true;
			slot.userData.building = true;
		});
	});
	// fillers: scale by height, like Lagos Life: ordinary blocks 1–2.6, the odd tower up to 4.4
	const fillerH = fillerHeight;
	/** one of the city's wall paints, fixed per building */
	const buildPaint = (f: { x: number; z: number }) => look.build[Math.abs(Math.floor(f.x * 7.3 + f.z * 13.1)) % look.build.length];
	const treeRel = (t: (typeof layout.trees)[number]) => (t.kind === 'palm' ? FILLER_MODELS.palm[Math.floor(Math.abs(t.x * 3 + t.z)) % 2] : FILLER_MODELS.tree[t.s > 1 ? 1 : 0]);
	const treeH = (t: (typeof layout.trees)[number]) => (t.kind === 'palm' ? 2.6 : 1.5) * t.s;
	if (batch) {
		const groups = new Map<string, { x: number; z: number; rot: number; height: number; fallback: THREE_NS.Object3D; tint?: number }[]>();
		const add = (rel: string, it: { x: number; z: number; rot: number; height: number; fallback: THREE_NS.Object3D; tint?: number }) => {
			if (!groups.has(rel)) groups.set(rel, []);
			groups.get(rel)!.push(it);
		};
			for (const f of layout.fillers) add(fillerModel(f), { x: f.x, z: f.z, rot: f.rot, height: fillerH(f.h), fallback: fbBox(f.w, f.h, f.d, f.color), tint: buildPaint(f) });
		for (const t of layout.trees) add(treeRel(t), { x: t.x, z: t.z, rot: t.rot, height: treeH(t), fallback: fbTree(t.kind, t.s) });
		// one batch per kit (its models share a colour map); the palms (two materials each) stay instanced
		const kits = new Map<string, { rel: string; x: number; z: number; rot: number; height: number; fallback: THREE_NS.Object3D; tint?: number }[]>();
		for (const [rel, items] of groups) {
			const kit = rel.split('/')[0];
			if (kit === 'nature') { placeMany(rel, items); continue; }
			if (!kits.has(kit)) kits.set(kit, []);
			kits.get(kit)!.push(...items.map((it) => ({ ...it, rel })));
		}
		for (const items of kits.values()) placeBatch(items);
	} else {
		for (const f of layout.fillers) {
			const fs = place(fillerModel(f), f.x, f.z, f.rot, { height: fillerH(f.h), tint: `#${buildPaint(f).toString(16).padStart(6, '0')}` }, fbBox(f.w, f.h, f.d, f.color));
			fs.userData.occluder = true;
			fs.userData.building = true;
		}
		for (const t of layout.trees) place(treeRel(t), t.x, t.z, t.rot, { height: treeH(t) }, fbTree(t.kind, t.s)).userData.occluder = true;
	}
	// cars: they drive along the roads, every car in a lane at the same speed so none ever drives through another
	const movers: Mover[] = [];
	{
		const side = keepSide(city);
		for (const c of opts.quiet ? [] : carsFor(layout, city)) {
			const road = layout.roads[c.road];
			// its real length (a toy size, sized to the lanes, for the trailer)
			const foot = trueScale ? (TRAFFIC_LEN[c.model] ?? REAL.sedan) * METRE : carFootprint(road);
			const fb = fbBox(0.46 * foot, 0.27 * foot, 0.92 * foot, [0xe74c3c, 0xf1c40f, 0x3498db, 0xffffff][Math.floor(Math.abs(c.x * 5 + c.z)) % 4]);
			// the city's street vehicle: vans are Lagos danfos, London buses
			const vanPaint = look.van && c.model === 'car/van.glb' ? { tint: look.van, paint: true } : {};
			const slot = place(c.model, c.x, c.z, c.rot, { footprint: foot, y: roadTopAt(road, c.s), ...vanPaint, ...(trueScale ? { squash: KIT_CAR_SQUASH } : {}) }, fb);
			slot.userData.mover = true;
			slot.userData.model = c.model;
			const v = 1.1 + (c.road % 3) * 0.2;
			// the stretch of ground road around the car, for segment-based renderers
			const seg = Math.max(0, road.cum.findIndex((cc, i) => i + 1 < road.cum.length && c.s >= cc && c.s <= road.cum[i + 1]));
			let sa = c.s, sb = c.s;
			while (sa - 0.25 >= road.cum[seg] && liftAt(road, sa - 0.25) === 0) sa -= 0.25;
			while (sb + 0.25 <= road.cum[seg + 1] && liftAt(road, sb + 0.25) === 0) sb += 0.25;
			const A = roadPoint(road, sa), B = roadPoint(road, sb);
			const span = Math.max(0.5, sb - sa);
			movers.push({ slot, a: { x: A.x, z: A.z }, b: { x: B.x, z: B.z }, t: (c.s - sa) / span, speed: (c.dir * v) / span, lane: c.dir * side, road, s: c.s, dir: c.dir, v, side });
		}
	}
	// props
	for (const pr of layout.props) place(pr.model, pr.x, pr.z, pr.rot, { footprint: pr.footprint, y: pr.y ?? 0 });

	const home = layout.pins.find((p) => p.key === 'home');
	/** clear of every road and runway by `pad` */
	const roadClear = (x: number, z: number, pad: number) => layout.roadDist({ x, z }, pad + 1) >= pad;
	const wet = (x: number, z: number) => layout.isWater({ x, z });
	const partSpots = [
		...layout.pins.flatMap((p) => (p.billboard ? [] : p.parts.map((part) => ({ ...partPos(p, part), r: partRadius(part) })))),
		...layout.landmarks.flatMap((l) => (l.kind === 'towerBridge' ? [-1, 0, 1].map((s) => ({ x: l.x + Math.cos(l.rot) * l.half * 0.8 * s, z: l.z - Math.sin(l.rot) * l.half * 0.8 * s, r: 0.7 })) : [{ x: l.x, z: l.z, r: l.r }]))
	];
	const billboardLegs = layout.billboards.flatMap((b) => {
		const ang = 0.12 + b.rot * 0.45;
		return [-1, 1].map((s) => ({ x: b.x + s * b.w * 0.35 * Math.cos(ang), z: b.z - s * b.w * 0.35 * Math.sin(ang) }));
	});

	// ---------- your car, parked outside home ----------
	const carGroup = new THREE.Group();
	scene.add(carGroup);
	const okadaModel = (tint: string) => {
		const g = new THREE.Group();
		const wheel = new THREE.TorusGeometry(0.24, 0.07, 8, 16);
		for (const z of [-0.5, 0.52]) {
			const w = new THREE.Mesh(wheel, lam(0x111827));
			w.rotation.y = Math.PI / 2;
			w.position.set(0, 0.3, z);
			w.castShadow = true;
			g.add(w);
		}
		const frame = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.95), lam(new THREE.Color(tint).getHex()));
		frame.position.set(0, 0.47, 0);
		const tank = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.38), lam(0xdc2626));
		tank.position.set(0, 0.62, 0.14);
		const seat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.46), lam(0x1f2937));
		seat.position.set(0, 0.66, -0.24);
		const fork = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 0.08), lam(0x374151));
		fork.position.set(0, 0.56, 0.5);
		fork.rotation.x = 0.35;
		const bars = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.05, 0.05), lam(0x374151));
		bars.position.set(0, 0.84, 0.52);
		const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff7b0 }));
		lamp.position.set(0, 0.76, 0.64);
		// side stand: parked, leaning a little
		for (const o of [frame, tank, seat, fork, bars, lamp]) { o.castShadow = true; g.add(o); }
		g.rotation.z = 0.12;
		const holder = new THREE.Group();
		holder.add(g);
		// built round the old toy rider: a real 2 m bike at true scale
		if (trueScale) g.scale.setScalar(TOY);
		return holder;
	};
	const shown = { car: null as string | null, plots: 0, jet: null as string | null };
	const setCar = (car: CarLook | null) => {
		for (const o of [...carGroup.children]) { carGroup.remove(o); disposeTree(o); }
		shown.car = car ? (carIdOf(car) ?? car.model) : null;
		if (!car || !home) return;
		const x = home.x + HOME_SPOTS.car.dx, z = home.z + HOME_SPOTS.car.dz;
		const id = carIdOf(car);
		const st0 = (id && CAR_STYLE[id]) || { foot: 1.4 };
		// its real length beside the house (the style's squash and stretch still give each car its own shape)
		const st = trueScale ? { ...st0, foot: ((id && CAR_LEN[id]) || REAL.sedan) * METRE / (st0.sz ?? 1) } : st0;
		if (st.okada) {
			const bike = okadaModel(car.tint);
			bike.position.set(x, 0, z);
			bike.rotation.y = 0.4;
			carGroup.add(bike);
			requestRender();
			return;
		}
		const slot = place(car.model, x, z, 0.4, { footprint: st.foot, y: 0.02, tint: car.tint, paint: true, parent: carGroup, ...(trueScale ? { squash: KIT_CAR_SQUASH } : {}) }, fbBox(0.6, 0.35, 1.2, 0x1f2937));
		slot.scale.set(st.sx ?? 1, st.sy ?? 1, st.sz ?? 1);
		if (st.wing) {
			// a hypercar gets its rear wing
			const wing = new THREE.Group();
			const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.22), lam(0x111827));
			blade.position.set(0, 0.62, -0.62);
			for (const sx of [-0.3, 0.3]) {
				const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.05), lam(0x111827));
				strut.position.set(sx, 0.52, -0.62);
				wing.add(strut);
			}
			wing.add(blade);
			wing.position.set(x, 0.02, z);
			wing.rotation.y = 0.4;
			// drawn for the 1.5-long toy car
			wing.scale.setScalar(st.foot / 1.5);
			carGroup.add(wing);
		}
		requestRender();
	};
	setCar(opts.car ?? null);

	// ---------- your jet, on the apron at the airport ----------
	const jetGroup = new THREE.Group();
	scene.add(jetGroup);
	const airport = layout.pins.find((p) => /^(airport|abjAirport|phAirport)$/.test(p.key));
	// the apron: a clear patch near the terminal, kept free (no crowd) whether or not you own a jet
	const APRON_R = 1.8;
	const apron = (() => {
		if (!airport) return null;
		for (let r = 3; r <= 7; r += 0.5) {
			for (let k = 0; k < 16; k++) {
				const a = (k / 16) * Math.PI * 2;
				const x = airport.x + Math.cos(a) * r, z = airport.z + Math.sin(a) * r;
				if (Math.abs(x) > SLAB.x - 2 || Math.abs(z) > SLAB.z - 2 || wet(x, z) || !roadClear(x, z, APRON_R)) continue;
				if (partSpots.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + APRON_R + 0.2)) continue;
				if (layout.fillers.some((f) => Math.hypot(f.x - x, f.z - z) < Math.max(f.w, f.d) / 2 + APRON_R)) continue;
				if (billboardLegs.some((l) => Math.hypot(l.x - x, l.z - z) < APRON_R + 0.3)) continue;
				return { x, z };
			}
		}
		return null;
	})();
	const setJet = (jet: string | null) => {
		for (const o of [...jetGroup.children]) { jetGroup.remove(o); disposeTree(o); }
		shown.jet = null;
		if (!jet || !airport || !apron) return;
		const len = jet === 'large' ? 3.4 : jet === 'mid' ? 3.0 : 2.6;
		const spot = apron;
		const white = lam(0xf8fafc), accent = lam(0x22b573), dark = lam(0x1f2937);
		const g = new THREE.Group();
		const k = len / 3;
		const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * k, 0.18 * k, 2.6 * k, 12), white);
		body.rotation.x = Math.PI / 2;
		body.position.y = 0.45 * k;
		const nose = new THREE.Mesh(new THREE.SphereGeometry(0.22 * k, 12, 8), white);
		nose.position.set(0, 0.45 * k, 1.3 * k);
		const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.46 * k, 0.06 * k, 2.2 * k), accent);
		stripe.position.set(0, 0.42 * k, 0.1 * k);
		const glass = new THREE.Mesh(new THREE.BoxGeometry(0.3 * k, 0.1 * k, 0.22 * k), dark);
		glass.position.set(0, 0.6 * k, 1.12 * k);
		const wing = new THREE.Mesh(new THREE.BoxGeometry(2.6 * k, 0.05 * k, 0.6 * k), white);
		wing.position.set(0, 0.38 * k, 0.05 * k);
		const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06 * k, 0.6 * k, 0.5 * k), accent);
		tail.position.set(0, 0.8 * k, -1.15 * k);
		const stab = new THREE.Mesh(new THREE.BoxGeometry(1.0 * k, 0.04 * k, 0.32 * k), white);
		stab.position.set(0, 1.08 * k, -1.22 * k);
		for (const sx of [-1, 1]) {
			const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.11 * k, 0.11 * k, 0.5 * k, 10), lam(0x94a3b8));
			eng.rotation.x = Math.PI / 2;
			eng.position.set(sx * 0.32 * k, 0.6 * k, -0.75 * k);
			g.add(eng);
		}
		for (const [gx, gz] of [[0, 1.0], [-0.5, -0.1], [0.5, -0.1]]) {
			const gear = new THREE.Mesh(new THREE.BoxGeometry(0.06 * k, 0.24 * k, 0.06 * k), dark);
			gear.position.set(gx * k, 0.12 * k, gz * k);
			g.add(gear);
		}
		for (const o of [body, nose, stripe, glass, wing, tail, stab]) g.add(o);
		g.traverse((o) => { (o as THREE_NS.Mesh).castShadow = true; });
		g.position.set(spot.x, 0, spot.z);
		g.rotation.y = Math.atan2(airport.x - spot.x, airport.z - spot.z) + Math.PI / 2;
		jetGroup.add(g);
		shown.jet = jet;
		requestRender();
	};
	setJet(opts.jet ?? null);

	// ---------- sea plots on the lagoon ----------
	const plotGroup = new THREE.Group();
	scene.add(plotGroup);
	const freeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 });
	const deckMat = lam(0xd9b98a);
	const setPlots = (plots: { col: number; row: number; handle: string }[]) => {
		for (const o of [...plotGroup.children]) {
			plotGroup.remove(o);
			o.traverse((x) => {
				const m = x as THREE_NS.Mesh;
				m.geometry?.dispose();
				// the free/deck materials are shared; only the sign's own material and canvas go
				const mat = m.material as THREE_NS.Material | undefined;
				if (mat && mat !== freeMat && mat !== deckMat && mat !== legMat) { (mat as THREE_NS.MeshBasicMaterial).map?.dispose(); mat.dispose(); }
			});
		}
		shown.plots = 0;
		if (city !== 'lagos' || opts.seaPlots === false || !layout.seaPlots) return;
		// on the open lagoon (the layout finds the spot nearest SEA_PLOTS.origin where every cell is water)
		const ox = layout.seaPlots.x, oz = layout.seaPlots.z;
		const cell = SEA_PLOTS.cell;
		for (let r = 0; r < SEA_PLOTS.rows; r++) {
			for (let c = 0; c < SEA_PLOTS.cols; c++) {
				const x = ox + c * cell + cell / 2, z = oz + r * cell + cell / 2;
				const taken = plots.find((pl) => pl.col === c && pl.row === r);
				if (!taken) {
					const sq = new THREE.Mesh(new THREE.PlaneGeometry(cell * 0.86, cell * 0.86), freeMat);
					sq.rotation.x = -Math.PI / 2;
					sq.position.set(x, 0.05, z);
					plotGroup.add(sq);
					continue;
				}
				shown.plots++;
				const deck = new THREE.Mesh(new THREE.BoxGeometry(cell * 0.86, 0.18, cell * 0.86), deckMat);
				deck.position.set(x, 0.12, z);
				deck.castShadow = true;
				deck.receiveShadow = true;
				plotGroup.add(deck);
				const sc = document.createElement('canvas');
				sc.width = 256;
				sc.height = 96;
				const sg = sc.getContext('2d')!;
				sg.fillStyle = '#ffffff';
				sg.fillRect(0, 0, 256, 96);
				sg.fillStyle = '#1d2433';
				sg.font = '700 40px "Plus Jakarta Sans", system-ui, sans-serif';
				sg.textAlign = 'center';
				sg.fillText(`@${taken.handle}`.slice(0, 14), 128, 62);
				const st = new THREE.CanvasTexture(sc);
				st.colorSpace = THREE.SRGBColorSpace;
				const sign = new THREE.Mesh(new THREE.PlaneGeometry(cell * 0.8, cell * 0.3), new THREE.MeshBasicMaterial({ map: st, side: THREE.DoubleSide }));
				sign.position.set(x, 0.75, z - cell * 0.3);
				sign.rotation.y = 0.12;
				plotGroup.add(sign);
				const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.06), legMat);
				post.position.set(x, 0.45, z - cell * 0.3);
				plotGroup.add(post);
			}
		}
		requestRender();
	};
	setPlots(opts.plots ?? []);

	// ---------- people: your avatar and the crowds ----------
	const bobbers: Bobber[] = [];
	/** not inside a building, a tree or a prop, not on a road, not in water, not on you or your car */
	const standable = (x: number, z: number, skipHome = false) => {
		if (wetWithin(layout.isWater, { x, z }, 0.3) || !roadClear(x, z, 0.25)) return false;
		if (Math.abs(x) > SLAB.x - 0.8 || Math.abs(z) > SLAB.z - 0.8) return false;
		for (const f of layout.fillers) if (Math.hypot(x - f.x, z - f.z) < Math.max(f.w, f.d) / 2 + 0.35) return false;
		for (const p of layout.pins) if (!p.billboard && !(skipHome && p.key === 'home') && Math.hypot(x - p.x, z - p.z) < 1.8) return false;
		for (const s of partSpots) if (Math.hypot(x - s.x, z - s.z) < s.r + 0.25) return false;
		for (const t of layout.trees) if (Math.hypot(x - t.x, z - t.z) < 0.45 * t.s + 0.2) return false;
		for (const pr of layout.props) if (Math.hypot(x - pr.x, z - pr.z) < pr.footprint / 2 + 0.3) return false;
		for (const l of billboardLegs) if (Math.hypot(x - l.x, z - l.z) < 0.35) return false;
		if (apron && Math.hypot(x - apron.x, z - apron.z) < APRON_R + 0.3) return false;
		if (home && !skipHome) {
			if (Math.hypot(x - (home.x + HOME_SPOTS.me.dx), z - (home.z + HOME_SPOTS.me.dz)) < 0.8) return false;
			// the car spot stays clear even with no car yet, so buying one never lands it on somebody
			if (Math.hypot(x - (home.x + HOME_SPOTS.car.dx), z - (home.z + HOME_SPOTS.car.dz)) < 1.2) return false;
		}
		return true;
	};
	let playerSpot: Vec2 | null = null;
	/** the place your figure stands at (SIM-SPEC §1.7): 'home' until setPlayerAt moves it */
	let playerAt = 'home';
	let playerYaw = 0.5;
	/** your figure (null when the player isn't drawn); playTrip hides it while a traveller is on the road */
	let meObj: THREE_NS.Object3D | null = null;
	const markerMat = new THREE.MeshBasicMaterial({ color: 0x22b573, transparent: true, opacity: 0.85, depthWrite: false });
	const marker = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 28), markerMat);
	marker.rotation.x = -Math.PI / 2;
	marker.visible = false;
	scene.add(marker);
	/** the people of the crowd, placed so far */
	const placed: { x: number; z: number }[] = [];
	/** the crowd near a spot (people placed so far), so you never stand inside somebody */
	const crowdNear = (x: number, z: number, r: number) => placed.some((q) => Math.hypot(q.x - x, q.z - z) < r);
	/**
	 * Where you stand at a lot (CITY-ALIVE §2.1, §7.4): its front door, the middle of the front face 0.25 out. Should the
	 * door ever be wet or on a road, a spot round the building that is clear.
	 */
	const lotSpot = (f: Filler): Vec2 => {
		const door = f.door ?? { x: f.x + Math.sin(f.rot) * (f.d / 2 + 0.25), z: f.z + Math.cos(f.rot) * (f.d / 2 + 0.25) };
		if (!layout.isWater(door) && layout.roadDist(door, 1) > 0) return door;
		const r = Math.max(f.w, f.d) / 2 + 0.45;
		for (let i = 0; i < 12; i++) {
			const a = f.rot + (i / 12) * Math.PI * 2;
			const x = f.x + Math.sin(a) * r, z = f.z + Math.cos(a) * r;
			if (standable(x, z)) return { x, z };
		}
		return door;
	};
	/** where you stand at a place: beside its pin like at home (HOME_SPOTS.me), another side when that one is taken; at a lot, its door */
	const spotAt = (key: string): Vec2 | null => {
		const lot = lotIndex.get(key);
		if (lot) return lotSpot(lot);
		const pin = layout.pins.find((p) => p.key === key) ?? (key === 'home' ? null : home);
		if (!pin) return null;
		const tries = [HOME_SPOTS.me, { dx: 1.9, dz: 1.3 }, { dx: -1.9, dz: -1.3 }, { dx: 0, dz: 2.1 }, { dx: -2.1, dz: 0 }, { dx: 2.1, dz: 0 }, { dx: 1.9, dz: -1.3 }, { dx: 0, dz: -2.1 }];
		const isHome = pin === home;
		const t = tries.find((o) => standable(pin.x + o.dx, pin.z + o.dz, isHome) && !crowdNear(pin.x + o.dx, pin.z + o.dz, 0.8)) ?? HOME_SPOTS.me;
		return { x: pin.x + t.dx, z: pin.z + t.dz };
	};
	if (home && opts.player !== false) {
		// your spot beside the house; another side if that one is taken
		playerSpot = spotAt('home');
		const spot = playerSpot!;
		const shadowed = (g: THREE_NS.Object3D) => g.traverse((o) => { (o as THREE_NS.Mesh).castShadow = true; });
		let me = buildAvatar(THREE, avatar, { winter, coat, scale: meScale, lod: 'low' });
		me.position.set(spot.x, 0, spot.z);
		me.rotation.y = playerYaw;
		shadowed(me);
		scene.add(me);
		meObj = me;
		// a ring at your feet, so you can find yourself in the crowd
		marker.position.set(spot.x, 0.13, spot.z);
		marker.visible = opts.markPlayer !== false;
		const bob = { obj: me as THREE_NS.Object3D, base: 0, phase: 0 };
		bobbers.push(bob);
		// the figure follows your look, the season and the coat without a reload
		rebuildMe = (l, w, c) => {
			const vis = me.visible;
			scene.remove(me);
			disposeTree(me);
			me = buildAvatar(THREE, l, { winter: w, coat: c, scale: meScale, lod: 'low' });
			const at = playerSpot ?? spot;
			me.position.set(at.x, 0, at.z);
			me.rotation.y = playerYaw;
			me.visible = vis;
			shadowed(me);
			scene.add(me);
			bob.obj = me;
			meObj = me;
			requestRender();
		};
	}
	/**
	 * Your figure stands at this place's pin (SIM-SPEC §1.7): not always at home. The parked car stays at home.
	 * Returns where it stands now (null when the player isn't drawn).
	 */
	const setPlayerAt = (key: string, yaw?: number): Vec2 | null => {
		if (!meObj || opts.player === false) return null;
		const spot = spotAt(key) ?? spotAt('home');
		if (!spot) return null;
		playerAt = layout.pins.some((p) => p.key === key) || lotIndex.has(key) ? key : 'home';
		playerSpot = spot;
		const pin = layout.pins.find((p) => p.key === playerAt) ?? lotIndex.get(playerAt);
		// facing the place's door, a little turned toward the camera
		playerYaw = yaw ?? (pin && playerAt !== 'home' ? Math.atan2(pin.x - spot.x, pin.z - spot.z) * 0.5 + 0.25 : 0.5);
		meObj.position.set(spot.x, 0, spot.z);
		meObj.rotation.y = playerYaw;
		marker.position.set(spot.x, 0.13, spot.z);
		requestRender();
		return spot;
	};
	const CROWD_PLACES = new Set([
		'buka', 'balogun', 'quilox', 'viewingCentre', 'airport', 'stadium', 'ojuelegba', 'elegushi', 'palms', 'hall',
		'wuse', 'secretariat', 'maitama', 'jabi', 'cbd', 'millennium', 'abjStadium', 'ventures',
		'creekRoad', 'phMall', 'rumuola', 'boleSpot', 'phStadium',
		'tesco', 'peckham', 'shoreditch', 'warehouse', 'oxford', 'canary',
		'brampton', 'downtown', 'eaton', 'timmies', 'bay', 'ttc', 'mississauga',
		'heb', 'galleria', 'midtown', 'alief'
	]);
	let seed = 7;
	const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	let crowdIn = false;
	/** the people standing about the busy places (the live map adds them a moment after the first frame) */
	const addCrowd = () => {
		if (crowdIn || disposed) return;
		crowdIn = true;
		for (const pin of opts.quiet ? [] : layout.pins) {
			if (!CROWD_PLACES.has(pin.key)) continue;
			const n = 2 + Math.floor(rnd() * 3);
			for (let i = 0; i < n; i++) {
				let x = 0, z = 0, ok = false;
				for (let tries = 0; tries < 8 && !ok; tries++) {
					const a = rnd() * Math.PI * 2, r = 2.0 + rnd() * 1.4;
					x = pin.x + Math.cos(a) * r;
					z = pin.z + Math.sin(a) * r;
					ok = standable(x, z) && placed.every((q) => Math.hypot(q.x - x, q.z - z) > 0.8) && !(playerSpot && Math.hypot(playerSpot.x - x, playerSpot.z - z) < 0.9);
				}
				if (!ok) continue;
				placed.push({ x, z });
				// 1.55 to 1.85 m tall at true scale (the look first: the same people as ever)
				const lk = randomLook(rnd);
				const k = rnd();
				const npc = buildAvatar(THREE, lk, { scale: trueScale ? FIGURE_SCALE * (0.885 + k * 0.17) : 0.9 + k * 0.12, castShadow: false, lod: opts.crowdLod ?? 'low' });
				npc.position.set(x, 0, z);
				npc.rotation.y = Math.atan2(pin.x - x, pin.z - z) + (rnd() - 0.5) * 1.2;
				npc.userData.crowd = true;
				scene.add(npc);
				bobbers.push({ obj: npc, base: 0, phase: rnd() * Math.PI * 2 });
			}
		}
	};
	if (!opts.lazyCrowd) addCrowd();

	// ---------- billboards ----------
	/** the longest text that fits `maxW` on at most `lines` lines, shrinking the font down to `minPx` first, then an ellipsis */
	const wrapText = (g: CanvasRenderingContext2D, text: string, font: (px: number) => string, px: number, minPx: number, maxW: number, lines: number) => {
		const words = text.trim().split(/\s+/);
		for (let size = px; ; size -= 2) {
			g.font = font(size);
			const out: string[] = [];
			let line = '';
			for (const w of words) {
				const next = line ? `${line} ${w}` : w;
				if (g.measureText(next).width <= maxW || !line) line = next;
				else { out.push(line); line = w; }
			}
			if (line) out.push(line);
			const fits = out.length <= lines && out.every((l) => g.measureText(l).width <= maxW);
			if (fits) return { lines: out, size };
			if (size - 2 < minPx) {
				const kept = out.slice(0, lines);
				let last = kept[lines - 1] ?? '';
				if (out.length > lines || g.measureText(last).width > maxW) {
					while (last.length && g.measureText(`${last}…`).width > maxW) last = last.slice(0, -1).trimEnd();
					kept[lines - 1] = `${last}…`;
				}
				return { lines: kept, size };
			}
		}
	};
	let fillerIdx = 0;
	const adTexture = (b: Billboard | null, slot: string | null) => {
		const c = document.createElement('canvas');
		c.width = 512;
		c.height = 256;
		const g = c.getContext('2d')!;
		const display = (px: number) => `700 ${px}px "Fredoka", "Plus Jakarta Sans", system-ui, sans-serif`;
		if (!b && opts.fillerAds?.length) {
			const f = opts.fillerAds[fillerIdx++ % opts.fillerAds.length];
			g.fillStyle = f.color ?? '#22b573';
			g.fillRect(0, 0, 512, 256);
			g.fillStyle = '#ffffff';
			const w = wrapText(g, f.headline, display, 50, 34, 460, 3);
			w.lines.forEach((l, i) => g.fillText(l, 26, 92 + i * (w.size + 6)));
			g.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
			g.globalAlpha = 0.85;
			g.fillText(f.advertiser, 26, 232);
		} else {
			g.fillStyle = '#ffffff';
			g.fillRect(0, 0, 512, 256);
			g.fillStyle = '#1d2433';
			if (b) {
				// the whole paid headline, on up to two lines
				const w = wrapText(g, b.headline, display, 46, 24, 456, 2);
				const top = w.lines.length > 1 ? 104 - w.size * 0.55 : 110;
				w.lines.forEach((l, i) => g.fillText(l, 28, top + i * (w.size + 8)));
				g.font = '500 26px "Plus Jakarta Sans", system-ui, sans-serif';
				g.fillStyle = '#5a6573';
				const adv = wrapText(g, b.advertiser, (px) => `500 ${px}px "Plus Jakarta Sans", system-ui, sans-serif`, 26, 20, 456, 1);
				g.fillText(adv.lines[0] ?? '', 28, 200);
			} else {
				g.font = display(46);
				g.fillText('Your ad here', 28, 110);
				g.fillStyle = '#5a6573';
				// the slot's real name and real weekly price; a board with no slot just points at /advertise
				const def = slot ? BILLBOARD_SLOTS[slot] : undefined;
				const sub = def ? `${def.name} · ₦${def.priceNaira.toLocaleString('en-NG')} / week` : 'Book it: Phone › Advertise';
				const w = wrapText(g, sub, (px) => `500 ${px}px "Plus Jakarta Sans", system-ui, sans-serif`, 26, 18, 456, 1);
				g.fillText(w.lines[0] ?? '', 28, 160);
			}
			g.fillStyle = '#22b573';
			g.fillRect(0, 236, 512, 20);
		}
		const t = new THREE.CanvasTexture(c);
		t.colorSpace = THREE.SRGBColorSpace;
		return t;
	};
	const adSig = (b: Billboard | null) => (b ? `${b.id}|${b.headline}|${b.advertiser}|${b.imageUrl ?? ''}` : '');
	const panels: { slot: string | null; mat: THREE_NS.MeshBasicMaterial; sig: string }[] = [];
	const applyAd = (pnl: (typeof panels)[number], ad: Billboard | null) => {
		pnl.sig = adSig(ad);
		pnl.mat.map?.dispose();
		pnl.mat.map = adTexture(ad, pnl.slot);
		pnl.mat.needsUpdate = true;
		if (ad?.imageUrl) {
			const want = pnl.sig;
			new THREE.TextureLoader().setCrossOrigin('anonymous').load(ad.imageUrl, (t) => {
				// a newer ad may have replaced this one while the image loaded
				if (disposed || pnl.sig !== want) { t.dispose(); return; }
				t.colorSpace = THREE.SRGBColorSpace;
				pnl.mat.map?.dispose();
				pnl.mat.map = t;
				pnl.mat.needsUpdate = true;
				requestRender();
			});
		}
	};
	const tagTex = (() => {
		const tagC = document.createElement('canvas');
		tagC.width = 64;
		tagC.height = 32;
		const tg = tagC.getContext('2d')!;
		tg.fillStyle = '#1d2433';
		tg.fillRect(0, 0, 64, 32);
		tg.fillStyle = '#fff';
		tg.font = '700 18px system-ui';
		tg.fillText('AD', 16, 23);
		return new THREE.CanvasTexture(tagC);
	})();
	const tagMat = new THREE.MeshBasicMaterial({ map: tagTex });
	const initialAds = opts.ads ?? {};
	/**
	 * Your figure is never lost behind a billboard: a board standing between the camera and you fades to a ghost
	 * (its shared steel, back and tag swap to see-through copies; its own ad panel turns see-through in place).
	 */
	const boards: { box: THREE_NS.Box3; meshes: THREE_NS.Mesh[]; solid: THREE_NS.Material[]; panel: THREE_NS.MeshBasicMaterial; faded: boolean }[] = [];
	const fadeMats = new Map<THREE_NS.Material, THREE_NS.Material>();
	const fadeOf = (m: THREE_NS.Material) => {
		let f = fadeMats.get(m);
		if (!f) {
			f = keep(m.clone());
			f.transparent = true;
			f.opacity = 0.22;
			f.depthWrite = false;
			fadeMats.set(m, f);
		}
		return f;
	};
	// the solid ones may be off every board while it is faded: freed with the shared things, never by disposeTree
	keep(steelMat);
	keep(backMat);
	keep(tagMat);
	const sightRay = new THREE.Ray(), sightHit = new THREE.Vector3(), sightTo = new THREE.Vector3();
	/**
	 * Fades the boards that hide your figure from `camera` and restores the rest; true when anything changed. On a trip
	 * the owner passes the traveller (`at`, its ground point) and the heights to keep in sight above it: the vehicle's
	 * middle and the "📍 you" pill over it (update 3: a board covered both the danfo and the pill mid-trip).
	 */
	const revealPlayer = (camera: THREE_NS.Camera, at?: { x: number; y?: number; z: number } | null, heights: readonly number[] = [figureH * 0.55, figureH * 1.1]): boolean => {
		const spot = at ?? playerSpot;
		if (!spot || !boards.length) return false;
		const base = at?.y ?? 0;
		let changed = false;
		const eye = camera.position;
		for (const b of boards) {
			let hides = false;
			// the chest and the head (or the vehicle and its pill): a board covering either one hides you
			for (const y of heights) {
				sightTo.set(spot.x, base + y, spot.z);
				const d = eye.distanceTo(sightTo);
				sightRay.origin.copy(eye);
				sightRay.direction.copy(sightTo).sub(eye).normalize();
				if (sightRay.intersectBox(b.box, sightHit) && eye.distanceTo(sightHit) < d - 0.4) { hides = true; break; }
			}
			if (hides === b.faded) continue;
			b.faded = hides;
			b.meshes.forEach((m, i) => { m.material = hides ? fadeOf(b.solid[i]) : b.solid[i]; });
			b.panel.transparent = hides;
			b.panel.opacity = hides ? 0.22 : 1;
			b.panel.depthWrite = !hides;
			b.panel.needsUpdate = true;
			changed = true;
		}
		return changed;
	};
	/** how many boards are see-through right now (the trip's dev stat) */
	const boardsFaded = () => boards.reduce((n, b) => n + (b.faded ? 1 : 0), 0);
	for (const b of layout.billboards) {
		const ad = b.slot ? (initialAds[b.slot] ?? null) : null;
		const g = new THREE.Group();
		g.userData.occluder = true;
		g.position.set(b.x, 0, b.z);
		g.rotation.y = 0.12 + b.rot * 0.45;
		// legs, frame, bracing and catwalk: one steel mesh
		const steel = new Geo();
		for (const dx of [-b.w * 0.35, b.w * 0.35]) steel.box(dx, 0.95, 0, 0.14, 1.9, 0.14);
		steel.box(0, 1.9 + b.h / 2, 0, b.w + 0.2, b.h + 0.2, 0.16);
		for (const k of [0.25, 0.75]) steel.box(0, 1.9 + b.h * k, -0.13, b.w, 0.07, 0.07);
		steel.box(0, 1.86, 0.12, b.w * 0.9, 0.05, 0.35);
		const steelMesh = steel.mesh(THREE, steelMat);
		steelMesh.castShadow = true;
		g.add(steelMesh);
		// the back of the sign: a painted sheet with bracing, so it never reads as a black slab
		const back = new THREE.Mesh(new THREE.PlaneGeometry(b.w + 0.1, b.h + 0.1), backMat);
		back.position.set(0, 1.9 + b.h / 2, -0.085);
		back.rotation.y = Math.PI;
		g.add(back);
		const pnl = { slot: b.slot, mat: new THREE.MeshBasicMaterial(), sig: '' };
		applyAd(pnl, ad);
		panels.push(pnl);
		const panel = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.h), pnl.mat);
		panel.position.set(0, 1.9 + b.h / 2, 0.09);
		g.add(panel);
		const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), tagMat);
		tag.position.set(b.w / 2 - 0.3, 1.9 + b.h - 0.18, 0.1);
		g.add(tag);
		scene.add(g);
		g.updateMatrixWorld(true);
		boards.push({ box: new THREE.Box3().setFromObject(panel).union(new THREE.Box3().setFromObject(back)).expandByScalar(0.12), meshes: [steelMesh, back, tag], solid: [steelMat, backMat, tagMat], panel: pnl.mat, faded: false });
	}
	/** new bookings show up without a reload; only boards whose ad changed are redrawn */
	const setAds = (ads: Record<string, Billboard | null>) => {
		let changed = false;
		for (const pnl of panels) {
			if (!pnl.slot) continue;
			const ad = ads[pnl.slot] ?? null;
			if (adSig(ad) === pnl.sig) continue;
			applyAd(pnl, ad);
			changed = true;
		}
		if (changed) requestRender();
	};

	// ground labels: just above the road surface, so roads never cut through the words
	for (const l of layout.groundLabels) {
		const c = document.createElement('canvas');
		c.width = 1024;
		c.height = 160;
		const g = c.getContext('2d')!;
		const text = l.text.toUpperCase();
		// districts in dark green on the grass, water names in white on the water; long names shrink to fit
		let px = 96;
		const font = (n: number) => `${l.water ? '600 italic' : '700'} ${n}px "Fredoka", "Plus Jakarta Sans", system-ui, sans-serif`;
		g.letterSpacing = '16px';
		g.font = font(px);
		const wide = g.measureText(text).width;
		if (wide > 990) { px = Math.max(48, Math.floor((px * 990) / wide)); g.font = font(px); }
		g.fillStyle = l.water ? 'rgba(255, 255, 255, 0.62)' : 'rgba(20, 70, 40, 0.38)';
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		g.fillText(text, 512, 84);
		const t = new THREE.CanvasTexture(c);
		t.colorSpace = THREE.SRGBColorSpace;
		const m = new THREE.Mesh(new THREE.PlaneGeometry(12 * l.size, 1.9 * l.size), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
		// laid flat, then turned in its plane: the words run along (cos rot, -sin rot)
		m.rotation.set(-Math.PI / 2, 0, l.rot);
		m.position.set(l.x, 0.135, l.z);
		m.renderOrder = 1;
		scene.add(m);
	}

	// ---------- trips (SIM-SPEC §1.8): what moves along the road while a trip plays ----------
	/** every traveller lives here, built once per kind and hidden between trips (nothing is freed mid-session) */
	const tripGroup = new THREE.Group();
	tripGroup.name = 'trip';
	scene.add(tripGroup);
	/** a train car: one box with windows and a roof stripe (one geometry and material for the three cars) */
	let trainGeo: THREE_NS.BufferGeometry | null = null;
	let colourMat: THREE_NS.Material | null = null;
	const vertexColourMat = () => (colourMat ??= keep(new THREE.MeshLambertMaterial({ vertexColors: true })));
	/** the city's train car at its real size (TRAIN_CAR, metres), and the gap a coupling leaves between two cars */
	const TC = TRAIN_CAR[city] ?? TRAIN_CAR.other;
	const TRAIN_GAP = (TC.len + 0.8) * METRE;
	const trainCar = () => {
		if (!trainGeo) {
			const g = new Geo();
			const col = (hex: number) => { const c = new THREE.Color(hex); g.rgb = [c.r, c.g, c.b]; };
			// (G) reads as a train on a phone at night too: a body in the city's colours, a lit window band, a stripe
			// low along the side, a grey roof, darker ends. C2: built in metres, at its real size
			const L = TC.len * METRE, W = TC.w * METRE, H = TC.h * METRE, m = METRE;
			col(city === 'london' ? 0xdc2626 : city === 'toronto' ? 0xe5e7eb : 0x16a34a);
			g.box(0, 0.35 * m + (H - 0.55 * m) / 2, 0, W, H - 0.55 * m, L);
			col(0xfde68a);
			g.box(0, H * 0.62, 0, W + 0.04 * m, H * 0.26, L - 2.2 * m);
			col(city === 'toronto' ? 0xdc2626 : city === 'london' ? 0x1d4ed8 : 0xfacc15);
			g.box(0, H * 0.3, 0, W + 0.04 * m, 0.3 * m, L + 0.05 * m);
			col(0x9ca3af);
			g.box(0, H - 0.1 * m, 0, W * 0.8, 0.2 * m, L - 0.6 * m);
			col(0x1f2937);
			for (const ez of [-1, 1]) g.box(0, H * 0.55, ez * (L / 2 + 0.03 * m), W * 0.86, H * 0.6, 0.06 * m);
			// the bogies under each end
			for (const ez of [-1, 1]) g.box(0, 0.35 * m, ez * L * 0.34, W * 0.7, 0.7 * m, 2.6 * m);
			const mesh = g.mesh(THREE, vertexColourMat());
			trainGeo = keep(mesh.geometry);
		}
		return new THREE.Mesh(trainGeo, vertexColourMat());
	};
	/**
	 * The city bus abroad at its real size (12 m; London's double-decker 11.2 m and 4.4 m tall), one mesh with vertex
	 * colours: the body, the window bands, the roof, the wheels. Lagos, Abuja and Port Harcourt ride the 5 m danfo instead.
	 */
	const busMerged = () => {
		const g = new Geo();
		const col = (hex: number) => { const c = new THREE.Color(hex); g.rgb = [c.r, c.g, c.b]; };
		const dd = city === 'london';
		const m = METRE;
		const L = (dd ? 11.2 : REAL.bus) * m, W = 2.55 * m, H = (dd ? 4.4 : 3.2) * m, floor = 0.45 * m;
		const body = dd ? 0xd6262b : city === 'toronto' ? 0xe5e7eb : 0xf8fafc;
		const stripe = dd ? 0xfde68a : city === 'toronto' ? 0xdc2626 : 0x1d4ed8;
		col(0x111827);
		for (const wz of [-L * 0.3, L * 0.32]) for (const wx of [-W / 2 + 0.12 * m, W / 2 - 0.12 * m]) wheelDisc(g, wx, wz, 0.5 * m, 0.14 * m);
		col(body);
		g.box(0, floor + (H - floor) / 2, 0, W, H - floor, L);
		// the window bands: one for a single-decker, one per deck for London
		col(0x1e3a5f);
		const bands = dd ? [H * 0.42, H * 0.8] : [H * 0.62];
		for (const y of bands) g.box(0, y, -0.2 * m, W + 0.04 * m, 0.95 * m, L - 1.6 * m);
		// the windscreen and the destination sign up front
		g.box(0, dd ? H * 0.42 : H * 0.58, L / 2 + 0.02 * m, W * 0.86, dd ? 1.1 * m : 1.5 * m, 0.04 * m);
		col(0xfacc15);
		g.box(0, dd ? H * 0.62 : H * 0.88, L / 2 + 0.03 * m, W * 0.7, 0.28 * m, 0.04 * m);
		col(stripe);
		g.box(0, floor + 0.55 * m, 0, W + 0.05 * m, 0.2 * m, L + 0.02 * m);
		col(0x9ca3af);
		g.box(0, H + 0.08 * m, -0.4 * m, W * 0.8, 0.16 * m, L * 0.6);
		return g.mesh(THREE, vertexColourMat());
	};
	/** the okada (SIM-SPEC: CAR_STYLE.boxer), one mesh with vertex colours: a single draw call. Its geometry is in the
	 *  old toy units (built round a rider at scale 1.15); the mesh is drawn at TOY of that, a real 2 m bike */
	/** where a rider's hips sit on the okada, along it (the saddle's front half), and the saddle's top */
	const OKADA_SEAT_Z = -0.2 * TOY;
	const OKADA_SADDLE = 0.67 * TOY;
	/** the keke's passenger bench (its top and how far back it sits) and its roof's height; you ride there at KEKE_K of
	 *  your size, so a seated figure fits under its roof */
	/** the keke is drawn at KEKE_S of its model below: a real 2.6 m tricycle (the model is 1.72 long) */
	const KEKE_S = 1.2 * TOY;
	const KEKE_BENCH = { y: 0.46 * KEKE_S, z: -0.42 * KEKE_S };
	const KEKE_ROOF = 1.27 * KEKE_S;
	const KEKE_K = 0.72 * 1.2;
	const okadaMerged = (tint: string, box = false) => {
		const g = new Geo();
		const col = (hex: number) => { const c = new THREE.Color(hex); g.rgb = [c.r, c.g, c.b]; };
		// wheels: octagonal discs standing on the ground
		col(0x111827);
		for (const wz of [-0.55, 0.55]) {
			const r = 0.26, cy = 0.26, n = 8;
			for (let i = 0; i < n; i++) {
				const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
				const p0 = [0, cy + Math.sin(a0) * r, wz + Math.cos(a0) * r], p1 = [0, cy + Math.sin(a1) * r, wz + Math.cos(a1) * r];
				for (const sx of [-0.06, 0.06]) g.tri([sx, cy, wz], [sx, p0[1], p0[2]], [sx, p1[1], p1[2]], Math.sign(sx), 0, 0);
				g.quad([-0.06, p0[1], p0[2]], [0.06, p0[1], p0[2]], [0.06, p1[1], p1[2]], [-0.06, p1[1], p1[2]], [0, Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2)]);
			}
		}
		// (G) built round the rider (OKADA_SEAT_Z): the saddle under the hips, the grips where the ride clip's hands
		// reach (kit ride.hands ≈ 0.32 forward, 0.93 up at the map's scale), the fork from the steering head down to
		// the front hub; it used to put the bars 0.26 beyond the hands and the rider on the tank
		col(new THREE.Color(tint).getHex());
		g.box(0, 0.5, -0.05, 0.16, 0.14, 0.9);
		col(0xdc2626);
		g.box(0, 0.64, 0.08, 0.28, 0.18, 0.26);
		col(0x1f2937);
		g.box(0, 0.63, -0.3, 0.32, 0.08, 0.5);
		col(0x374151);
		// the fork: two slanted bars from the steering head (z 0.26, y 0.92) to the front hub (z 0.55, y 0.26)
		for (const fx of [-0.07, 0.07]) {
			// a square bar in the y-z plane: x sides and the two faces across the slant
			const y0 = 0.92, z0 = 0.26, y1 = 0.26, z1 = 0.55, w = 0.025;
			const dl = Math.hypot(z1 - z0, y1 - y0), ny = (z1 - z0) / dl, nz = -(y1 - y0) / dl;
			const P = (sx: number, sn: number, y: number, z: number) => [fx + sx * w, y + sn * w * ny, z + sn * w * nz];
			g.quad(P(-1, 1, y0, z0), P(1, 1, y0, z0), P(1, 1, y1, z1), P(-1, 1, y1, z1), [0, ny, nz]);
			g.quad(P(-1, -1, y0, z0), P(1, -1, y0, z0), P(1, -1, y1, z1), P(-1, -1, y1, z1), [0, -ny, -nz]);
			g.quad(P(1, -1, y0, z0), P(1, 1, y0, z0), P(1, 1, y1, z1), P(1, -1, y1, z1), [1, 0, 0]);
			g.quad(P(-1, -1, y0, z0), P(-1, 1, y0, z0), P(-1, 1, y1, z1), P(-1, -1, y1, z1), [-1, 0, 0]);
		}
		g.box(0, 0.93, 0.22, 0.08, 0.06, 0.1);
		g.box(0, 0.95, 0.18, 0.7, 0.05, 0.05);
		col(0xfff7b0);
		g.box(0, 0.84, 0.32, 0.12, 0.1, 0.06);
		// the drive view's moped (WORK-SPEC §2.15): an unbranded delivery box on a rack behind the saddle, one box (12 triangles)
		if (box) {
			col(0x0f766e);
			g.box(0, 0.86, -0.66, 0.4, 0.36, 0.36);
		}
		return g.mesh(THREE, vertexColourMat());
	};
	/** a wheel: an octagonal disc standing on the ground, its axle along x */
	const wheelDisc = (g: Geo, x: number, z: number, r: number, hw: number) => {
		const cy = r, n = 8;
		for (let i = 0; i < n; i++) {
			const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
			const p0 = [cy + Math.sin(a0) * r, z + Math.cos(a0) * r], p1 = [cy + Math.sin(a1) * r, z + Math.cos(a1) * r];
			for (const sx of [-hw, hw]) g.tri([x + sx, cy, z], [x + sx, p0[0], p0[1]], [x + sx, p1[0], p1[1]], Math.sign(sx), 0, 0);
			g.quad([x - hw, p0[0], p0[1]], [x + hw, p0[0], p0[1]], [x + hw, p1[0], p1[1]], [x - hw, p1[0], p1[1]], [0, Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2)]);
		}
	};
	/**
	 * The keke (update 3: the Lagos and Abuja 'bike' mode is a tricycle, not an okada): one front wheel and two at the
	 * back, a yellow (Lagos) or green (Abuja) body with a stripe, the driver up front, an open bench at the back where you
	 * sit (KEKE_BENCH), and a dark canvas roof drawn see-through so the map's camera still sees you under it. Two meshes:
	 * the body with its driver (vertex colours, one draw call) and the roof (one more).
	 */
	const kekeMerged = (driver = true) => {
		const out = new THREE.Group();
		const g = new Geo();
		const col = (hex: number) => { const c = new THREE.Color(hex); g.rgb = [c.r, c.g, c.b]; };
		const body = city === 'abuja' ? 0x15803d : 0xf4c20d;
		const stripe = city === 'abuja' ? 0xf8fafc : 0x15803d;
		col(0x111827);
		wheelDisc(g, 0, 0.72, 0.17, 0.05);
		for (const wx of [-0.44, 0.44]) wheelDisc(g, wx, -0.48, 0.18, 0.05);
		// the floor pan and the rear axle box
		col(0x374151);
		g.box(0, 0.24, -0.05, 0.82, 0.06, 1.42);
		g.box(0, 0.22, -0.48, 0.92, 0.08, 0.16);
		// the body: the nose up to the dash, the low sides and the back of the passenger box
		col(body);
		g.box(0, 0.52, 0.62, 0.62, 0.52, 0.3);
		g.box(0, 0.38, 0.82, 0.34, 0.26, 0.22);
		g.box(0, 0.47, -0.74, 0.86, 0.42, 0.06);
		for (const sx of [-0.42, 0.42]) g.box(sx, 0.36, -0.36, 0.04, 0.2, 0.72);
		col(stripe);
		for (const sx of [-0.44, 0.44]) g.box(sx, 0.48, -0.36, 0.02, 0.05, 0.72);
		g.box(0, 0.6, 0.78, 0.63, 0.06, 0.02);
		// the windscreen frame, the handlebar and the headlamp
		col(0x9cc6e0);
		g.box(0, 0.98, 0.7, 0.6, 0.38, 0.03);
		col(0x1f2937);
		g.box(0, 0.8, 0.5, 0.5, 0.04, 0.04);
		for (const sx of [-0.3, 0.3]) g.box(sx, 0.9, 0.68, 0.03, 0.74, 0.03);
		for (const sx of [-0.4, 0.4]) g.box(sx, 0.9, -0.72, 0.03, 0.74, 0.03);
		col(0xfff7b0);
		g.box(0, 0.6, 0.93, 0.12, 0.09, 0.03);
		// the seats: the driver's saddle and the passengers' bench with its back
		col(0x1f2937);
		g.box(0, 0.42, 0.24, 0.3, 0.06, 0.26);
		g.box(0, 0.43, -0.42, 0.76, 0.06, 0.3);
		g.box(0, 0.66, -0.69, 0.76, 0.36, 0.05);
		// the driver: shirt, arms to the bar, trousers, head and a cap (none in the drive view: you drive, WORK-SPEC §2.15)
		if (driver) {
			col(0x2563eb);
			g.box(0, 0.64, 0.22, 0.26, 0.38, 0.16);
			for (const sx of [-0.14, 0.14]) g.box(sx, 0.74, 0.36, 0.06, 0.06, 0.28);
			col(0x3f3f46);
			for (const sx of [-0.07, 0.07]) g.box(sx, 0.45, 0.38, 0.09, 0.08, 0.26);
			col(0x6b4423);
			g.box(0, 0.9, 0.22, 0.15, 0.16, 0.15);
			col(0xdc2626);
			g.box(0, 0.99, 0.24, 0.16, 0.04, 0.18);
		}
		const inner = new THREE.Group();
		inner.scale.setScalar(KEKE_S);
		inner.add(g.mesh(THREE, vertexColourMat()));
		// the canvas roof on its four posts' tops: see-through, so you are seen sitting under it
		const roof = new Geo();
		roof.box(0, 1.27, -0.02, 0.92, 0.05, 1.5);
		const roofMesh = roof.mesh(THREE, kekeRoofMat());
		roofMesh.renderOrder = 2;
		inner.add(roofMesh);
		out.add(inner);
		return out;
	};
	let roofMat: THREE_NS.Material | null = null;
	const kekeRoofMat = () => (roofMat ??= keep(new THREE.MeshLambertMaterial({ color: 0x1f2937, transparent: true, opacity: 0.42, depthWrite: false })));

	const vehicles = new Map<string, THREE_NS.Object3D>();
	/** the own car's look the 'car' traveller was built for */
	let ownCarSig = '';
	const NG = city === 'lagos' || city === 'abuja' || city === 'ph';
	/** the traveller for a mode, built on first use */
	const vehicleFor = (mode: TripMode, carLook: CarLook | null): { obj: THREE_NS.Object3D; kind: TripVehicle } | null => {
		let kind: TripVehicle;
		if (mode === 'walk') return null;
		// the 'bike' mode is a keke (tricycle) in Lagos and Abuja and an okada (motorbike) in Port Harcourt (location.ts modeLabel)
		if (mode === 'bike') kind = city === 'ph' ? 'okada' : 'keke';
		else if (mode === 'train') kind = 'train';
		else if (mode === 'bus') kind = 'bus';
		else if (mode === 'ride') kind = 'sedan';
		else kind = 'car';
		if (kind === 'car') {
			const sig = carLook ? `${carLook.model}|${carLook.tint}|${carLook.id ?? ''}` : '';
			if (!carLook) kind = 'sedan';
			else if (sig !== ownCarSig) {
				const old = vehicles.get('car');
				if (old) { tripGroup.remove(old); disposeTree(old); vehicles.delete('car'); }
				ownCarSig = sig;
			}
		}
		let obj = vehicles.get(kind);
		/** the okada mesh at its real size (its geometry is in toy units) */
		const okada = (tint: string) => {
			const o = new THREE.Group();
			const mesh = okadaMerged(tint);
			mesh.scale.setScalar(TOY);
			o.add(mesh);
			return o;
		};
		if (!obj) {
			if (kind === 'okada') {
				obj = okada(carLook && mode === 'car' ? carLook.tint : '#1f2937');
			} else if (kind === 'keke') {
				obj = kekeMerged();
			} else if (kind === 'train') {
				obj = new THREE.Group();
				for (let i = 0; i < 3; i++) obj.add(trainCar());
			} else if (kind === 'bus' && !NG) {
				// abroad: a 12 m city bus (London's double-decker)
				obj = new THREE.Group();
				obj.add(busMerged());
			} else {
				const id = kind === 'car' && carLook ? carIdOf(carLook) : null;
				const st = (id && CAR_STYLE[id]) || null;
				if (kind === 'car' && st?.okada) {
					obj = okada(carLook!.tint);
					vehicles.set('car', obj);
					tripGroup.add(obj);
					obj.visible = false;
					obj.userData.okada = true;
					return { obj, kind };
				}
				const model = kind === 'bus' ? 'car/van.glb' : kind === 'sedan' ? 'car/sedan.glb' : carLook!.model;
				const tint = kind === 'bus' ? (look.van ?? '#f4c20d') : kind === 'sedan' ? (NG ? '#16a34a' : '#111827') : carLook!.tint;
				// real lengths: the danfo 5 m, the ride-hail sedan 4.6 m, your own car its own (the style's stretch included)
				const foot = (kind === 'bus' ? REAL.danfo : kind === 'sedan' ? REAL.sedan : (id && CAR_LEN[id]) || REAL.sedan) * METRE / (st?.sz ?? 1);
				// the trip grows and shrinks the holder: the slot keeps the style's squash and stretch
				const holder = new THREE.Group();
				tripGroup.add(holder);
				const slot = place(model, 0, 0, 0, { footprint: foot, y: 0, tint, paint: true, parent: holder, squash: KIT_CAR_SQUASH }, fbBox(0.4 * foot, 0.3 * foot, foot, kind === 'bus' ? 0xf4c20d : 0x1f2937));
				slot.userData.mover = true;
				if (st) slot.scale.set(st.sx ?? 1, st.sy ?? 1, st.sz ?? 1);
				obj = holder;
			}
			obj.traverse((o) => { (o as THREE_NS.Mesh).castShadow = false; });
			obj.visible = false;
			if (!obj.parent) tripGroup.add(obj);
			vehicles.set(kind, obj);
		}
		return { obj, kind };
	};
	const sizeBox = new THREE.Box3(), sizeV = new THREE.Vector3();
	/**
	 * An object's size in its own frame (x across, y up, z along its heading), measured where it stands and put back:
	 * `unscaled` measures a vehicle at full size (its own scale is the trip's grow-in), a figure keeps its scale.
	 */
	const localSize = (o: THREE_NS.Object3D, out = sizeV, unscaled = false) => {
		const px = o.position.x, py = o.position.y, pz = o.position.z, rx = o.rotation.x, ry = o.rotation.y, rz = o.rotation.z;
		const sx = o.scale.x, sy = o.scale.y, sz = o.scale.z;
		o.position.set(0, 0, 0);
		o.rotation.set(0, 0, 0);
		if (unscaled) o.scale.setScalar(1);
		// in the frame of its parent (a trip group at the origin, the scene)
		o.updateMatrix();
		o.updateMatrixWorld(true);
		sizeBox.setFromObject(o);
		if (o.parent) sizeBox.applyMatrix4(new THREE.Matrix4().copy(o.parent.matrixWorld).invert());
		sizeBox.getSize(out);
		o.position.set(px, py, pz);
		o.rotation.set(rx, ry, rz);
		o.scale.set(sx, sy, sz);
		o.updateMatrix();
		o.updateMatrixWorld(true);
		return out;
	};
	const meshCount = (o: THREE_NS.Object3D) => {
		let n = 0;
		o.traverseVisible((x) => { if ((x as THREE_NS.Mesh).isMesh) n++; });
		return n;
	};

	/**
	 * Starts a trip on the map (SIM-SPEC §1.8): your figure walks, or a vehicle carries you, along `route` in
	 * `ms`, constant speed eased in and out over 300 ms. The owner calls step(now) every frame and moves the
	 * camera to `pos`. With `pending`, it departs (600 ms) and waits there for confirm() or refuse().
	 */
	const playTrip = (o: TripStart): TripRun => {
		const { route } = o;
		const L = Math.max(0.001, route.len);
		let T = Math.max(600, o.ms);
		const RAMP = 300, HOLD = 600;
		const veh = vehicleFor(o.mode, o.car ?? null);
		const fig = o.figure ?? null;
		// the figure that walks or rides: the kit one the owner built, else your own procedural figure
		const walker: THREE_NS.Object3D | null = fig?.root ?? meObj;
		const usingMe = walker === meObj;
		const rides = veh?.kind === 'okada';
		// in a keke you sit on the back bench, a little smaller so you fit under its roof
		const seated = veh?.kind === 'keke';
		const hidesFigure = !!veh && !rides && !seated;
		const walkerScale = walker ? walker.scale.x : 1;
		// sizes in their own frames, before anything is shrunk for the start: the walker standing, the vehicle (one train car)
		const walkerSize = walker ? localSize(walker).clone() : null;
		const vehObj = veh ? (veh.kind === 'train' ? veh.obj.children[0] : veh.obj) : null;
		const vehSize = vehObj ? localSize(vehObj, undefined, true).clone() : null;
		if (walker && seated) walker.scale.setScalar(walkerScale * KEKE_K);
		if (fig && fig.root.parent !== tripGroup) tripGroup.add(fig.root);
		if (fig) fig.root.visible = !hidesFigure;
		if (meObj && !usingMe) meObj.visible = false;
		if (meObj && usingMe) meObj.visible = !hidesFigure;
		// (G) your green ring rides along under the traveller, a little wider under a long vehicle: you are easy to find
		marker.visible = opts.markPlayer !== false;
		marker.scale.setScalar(!veh || veh.kind === 'okada' || veh.kind === 'keke' ? 0.7 : veh.kind === 'bus' || veh.kind === 'train' ? 2.2 : 1.3);
		const carWasVisible = carGroup.visible;
		if (o.mode === 'car') carGroup.visible = false;
		/** how far the vehicle has grown in (0.001 → 1 over 200 ms) */
		let growK = 0.001;
		if (veh) {
			veh.obj.visible = true;
			if (veh.kind === 'train') for (const c of veh.obj.children) c.scale.setScalar(0.001);
			else veh.obj.scale.setScalar(0.001);
		}
		// cruise speed (units per ms) so the trapezoid covers L in T
		let v = L / (T - RAMP);
		const sAt = (t: number) => {
			if (t <= 0) return 0;
			if (t >= T) return L;
			if (t < RAMP) return (v * t * t) / (2 * RAMP);
			if (t <= T - RAMP) return v * (RAMP / 2 + (t - RAMP));
			return L - (v * (T - t) * (T - t)) / (2 * RAMP);
		};
		const pt = { x: 0, y: 0, z: 0, yaw: 0 }, pt2 = { x: 0, y: 0, z: 0, yaw: 0 }, pt3 = { x: 0, y: 0, z: 0, yaw: 0 };
		pointAt(route, 0, pt);
		pointAt(route, Math.min(L, 0.3), pt2);
		const run: TripRun = {
			mode: o.mode,
			vehicle: veh?.kind ?? 'figure',
			pos: { x: pt.x, y: pt.y, z: pt.z },
			pillY: 1.9,
			showPill: hidesFigure,
			size: 1,
			yaw: 0,
			midY: 0.5,
			measure: () => null,
			phase: o.pending ? 'depart' : 'travel',
			outcome: null,
			k: 0,
			t: 0,
			step: () => false,
			confirm: () => {},
			refuse: () => {},
			skip: () => {},
			calls: () => meshCount(tripGroup),
			dispose: () => {}
		};
		let t = 0, last = -1, held = !!o.pending, backFrom = -1, tBack = 0;
		let clip = '';
		const walkV = (fig?.walkSpeed ?? 1.2) / 1000, runV = (fig?.runSpeed ?? 2.9) / 1000;
		const setClip = (name: 'walk' | 'run' | 'idle' | 'ride' | 'sit') => { if (clip !== name && fig?.play) { fig.play(name); clip = name; } };
		const placeAt = (s: number, now: number, dir: 1 | -1) => {
			pointAt(route, s, pt);
			// heading: along the way (backwards when turning back)
			pointAt(route, Math.max(0, Math.min(L, s + 0.25 * dir)), pt2);
			const yaw = Math.hypot(pt2.x - pt.x, pt2.z - pt.z) > 1e-4 ? Math.atan2(pt2.x - pt.x, pt2.z - pt.z) : pt.yaw;
			run.pos.x = pt.x;
			run.pos.y = pt.y;
			run.pos.z = pt.z;
			run.yaw = yaw;
			marker.position.set(pt.x, pt.y + 0.13, pt.z);
			const tSec = now / 1000;
			if (veh && veh.kind === 'train') {
				// the cars follow one another along the way (each placed in the world: the group stays at the origin)
				veh.obj.position.set(0, 0, 0);
				veh.obj.rotation.y = 0;
				const cars = veh.obj.children;
				for (let i = 0; i < cars.length; i++) {
					// a car that has not left the station yet (its place is behind the start) is not drawn
					const raw = s - i * TRAIN_GAP * dir;
					const si = Math.max(0, Math.min(L, raw));
					cars[i].scale.setScalar(raw < -1e-3 || raw > L + 1e-3 ? 0.001 : growK);
					pointAt(route, si, pt2);
					pointAt(route, Math.max(0, Math.min(L, si + 0.3 * dir)), pt3);
					cars[i].position.set(pt2.x, pt2.y, pt2.z);
					if (Math.hypot(pt3.x - pt2.x, pt3.z - pt2.z) > 1e-4) cars[i].rotation.y = Math.atan2(pt3.x - pt2.x, pt3.z - pt2.z);
				}
			} else if (veh) {
				veh.obj.position.set(pt.x, pt.y, pt.z);
				veh.obj.rotation.y = yaw;
			}
			if (walker && !hidesFigure) {
				walker.position.set(pt.x, pt.y, pt.z);
				walker.rotation.y = yaw;
				if (rides) {
					// astride the okada: the kit sits on the saddle (its hips over OKADA_SEAT_Z, the hands on the grips);
					// the plain figure sinks to it
					walker.position.x += Math.sin(yaw) * OKADA_SEAT_Z;
					walker.position.z += Math.cos(yaw) * OKADA_SEAT_Z;
					walker.position.y = pt.y + (fig ? Math.max(0, OKADA_SADDLE - (fig.rideY ?? 0.5 * TOY)) : -0.18 * TOY);
				} else if (seated) {
					// on the keke's back bench, facing forward: the kit sits (its hips on the bench); the plain figure,
					// which cannot sit, stands in the back with the sides up to its waist
					walker.position.x += Math.sin(yaw) * KEKE_BENCH.z;
					walker.position.z += Math.cos(yaw) * KEKE_BENCH.z;
					walker.position.y = pt.y + (fig ? KEKE_BENCH.y - (fig.seatY ?? 0.54) * KEKE_K : 0.12 * KEKE_S);
				} else if (!fig) {
					// the plain figure slides with a 6 Hz bob
					walker.position.y = pt.y + Math.abs(Math.sin(tSec * Math.PI * 6)) * 0.022 * (walkerSize?.y ?? 1.38);
				}
			}
		};
		const finish = (outcome: 'arrived' | 'back') => {
			if (run.outcome) return;
			run.outcome = outcome;
			run.phase = 'done';
			run.k = outcome === 'arrived' ? 1 : 0;
		};
		run.step = (now: number) => {
			if (run.outcome) return false;
			// wall time: a slow device drops frames, not seconds (a stall over 250 ms, a background tab, is cut)
			const dt = last < 0 ? 0 : Math.min(250, now - last);
			last = now;
			let s: number, dir: 1 | -1 = 1;
			if (backFrom >= 0) {
				// turning back: the way home, as long as the way out took
				tBack += dt;
				const k = Math.min(1, tBack / Math.max(250, backFrom));
				s = sAt(backFrom) * (1 - k * k * (3 - 2 * k));
				dir = -1;
				run.phase = 'back';
				if (k >= 1) { placeAt(0, now, -1); finish('back'); return false; }
			} else {
				t += dt;
				if (held && t >= HOLD) { t = HOLD; run.phase = 'hold'; }
				else if (!held) run.phase = 'travel';
				s = sAt(t);
				if (t >= T) { placeAt(L, now, 1); finish('arrived'); return false; }
			}
			run.t = t;
			run.k = s / L;
			// a vehicle grows in as you step in and shrinks away at the far end
			if (veh) {
				const grow = Math.min(1, (backFrom >= 0 ? tBack + 200 : t) / 200);
				const shrink = backFrom >= 0 ? Math.min(1, Math.max(0, (Math.max(250, backFrom) - tBack) / 200)) : Math.min(1, (T - t) / 200);
				growK = Math.max(0.001, Math.min(grow, shrink));
				// the train's cars are scaled where they are placed (one waiting at the station is not drawn)
				if (veh.kind !== 'train') veh.obj.scale.setScalar(growK);
			}
			// the walk clip's feet match the ground: run above 1.8 × walking speed
			if (fig && !hidesFigure) {
				if (rides) setClip('ride');
				else if (seated) setClip('sit');
				else {
					const speed = held && t >= HOLD ? 0 : backFrom >= 0 ? sAt(backFrom) / Math.max(250, backFrom) : v;
					if (speed <= 1e-5) { setClip('idle'); fig.setRate?.(1); }
					else if (speed > 1.8 * walkV) { setClip('run'); fig.setRate?.(Math.min(3, Math.max(0.4, speed / runV))); }
					else { setClip('walk'); fig.setRate?.(Math.min(3, Math.max(0.4, speed / walkV))); }
				}
				fig.update?.(dt / 1000);
			}
			placeAt(s, now, dir);
			return true;
		};
		let wantSkip = false;
		run.confirm = () => {
			if (run.outcome || backFrom >= 0) return;
			held = false;
			// skipped while the request was in flight: straight to the end now that it is a yes
			if (wantSkip) { placeAt(L, last < 0 ? 0 : last, 1); finish('arrived'); }
		};
		run.refuse = () => {
			if (run.outcome || backFrom >= 0) return;
			backFrom = Math.max(1, t);
			tBack = 0;
			if (wantSkip) { placeAt(0, last < 0 ? 0 : last, -1); finish('back'); }
		};
		run.skip = () => {
			if (run.outcome) return;
			if (backFrom >= 0) { placeAt(0, last < 0 ? 0 : last, -1); finish('back'); return; }
			// still waiting for the server: the jump happens when it answers
			if (held) { wantSkip = true; return; }
			placeAt(L, last < 0 ? 0 : last, 1);
			finish('arrived');
		};
		run.dispose = () => {
			if (veh) veh.obj.visible = false;
			if (walker && seated) walker.scale.setScalar(walkerScale);
			if (fig) {
				fig.root.visible = false;
				tripGroup.remove(fig.root);
			}
			if (o.mode === 'car') carGroup.visible = carWasVisible;
			if (meObj) {
				meObj.visible = true;
				const at = run.outcome === 'back' ? o.from : o.to;
				setPlayerAt(at, run.outcome === 'arrived' ? undefined : playerYaw);
			}
			marker.scale.setScalar(1);
			marker.visible = opts.markPlayer !== false && !!meObj;
			requestRender();
		};
		placeAt(0, 0, 1);
		// over the roof, over the rider's head (G: the pill shows for every traveller), over a walking figure's head:
		// a little above the real thing (C2: the sizes are the traveller's own, not a fixed toy height)
		const figH = walkerSize?.y ?? figureH;
		const vehH = vehSize?.y ?? 0;
		const air = 0.35 * METRE;
		run.pillY = !veh ? figH + air : veh.kind === 'okada' ? Math.max(vehH, figH + (walker ? walker.position.y - pt.y : 0)) + air : veh.kind === 'keke' ? KEKE_ROOF + air : vehH + air;
		// what the trip camera frames: a vehicle's length (one train car), a walking figure's height
		run.size = vehSize ? vehSize.z : figH;
		run.midY = vehSize ? vehH / 2 : figH * 0.6;
		run.measure = () => {
			const o = veh ? (veh.kind === 'train' ? veh.obj.children[0] : veh.obj) : walker;
			if (!o) return null;
			// the grow-in scale is the trip's, not the vehicle's: measured at full size
			const sz = localSize(o, undefined, !!veh);
			return { len: sz.z / METRE, w: sz.x / METRE, h: sz.y / METRE };
		};
		requestRender();
		return run;
	};
	/** builds the travellers for these modes now (hidden), so the first trip does not wait on them; returns them */
	const warmTrips = (modes: Mode[], carLook: CarLook | null): THREE_NS.Object3D[] => {
		const out: THREE_NS.Object3D[] = [];
		for (const m of modes) {
			const v = vehicleFor(m, carLook);
			if (v && !out.includes(v.obj)) out.push(v.obj);
		}
		return out;
	};
	/** the spot your figure stands at for a place (the trip starts and ends there) */
	const standSpot = (key: string): Vec2 | null => spotAt(key);

	// ---------- the drive view (WORK-SPEC §2.15): your work vehicle and its passengers ----------
	const driveGroup = new THREE.Group();
	driveGroup.name = 'drive';
	scene.add(driveGroup);
	let paxSeed = 90_210;
	const paxRnd = () => ((paxSeed = (paxSeed * 1103515245 + 12345) % 2147483648) / 2147483648);
	/** one of the map's own small people (one merged mesh, no shadow), 1.55 to 1.85 m like the crowd */
	const paxFigure = () => {
		const k = paxRnd();
		const o = buildAvatar(THREE, randomLook(paxRnd), { scale: (trueScale ? FIGURE_SCALE : 0.9) * (0.885 + k * 0.17), castShadow: false, lod: opts.crowdLod ?? 'low' });
		o.visible = false;
		o.userData.drive = true;
		return o;
	};
	const triCount = (o: THREE_NS.Object3D) => {
		let calls = 0, tris = 0;
		o.traverseVisible((x) => {
			const m = x as THREE_NS.Mesh;
			if (!m.isMesh || !m.geometry) return;
			calls++;
			const g = m.geometry;
			tris += (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;
		});
		return { calls, tris };
	};
	const driveRigs = new Map<DriveVehicle, DriveRig>();
	/** the drive's vehicle of this kind, built on first ask (WORK-SPEC §2.15) */
	const driveRig = (kind: DriveVehicle): DriveRig => {
		const have = driveRigs.get(kind);
		if (have) return have;
		const holder = new THREE.Group();
		holder.name = `drive:${kind}`;
		holder.visible = false;
		driveGroup.add(holder);
		/** seats in the vehicle's own frame (x across, y up from the road, z forward) */
		let seatPts: { x: number; y: number; z: number }[] = [];
		let seatK = 1;
		let you: DriveRig['you'] = 'inside';
		/** your hips' place along the vehicle, and the saddle's top under them */
		let youZ = 0, youSeatY = 0;
		let youK = 1;
		let len = REAL.sedan * METRE, h = 1.5 * METRE;
		if (kind === 'okada' || kind === 'moped') {
			// the okada in Lagos red; the moped dark, with its delivery box (P0)
			const mesh = okadaMerged(kind === 'moped' ? '#111827' : '#b91c1c', kind === 'moped');
			mesh.scale.setScalar(TOY);
			holder.add(mesh);
			you = 'ride';
			youZ = OKADA_SEAT_Z;
			youSeatY = OKADA_SADDLE;
			len = REAL.okada * METRE;
			h = 1.0 * TOY;
			// the pillion on the saddle's back half, behind your hips; the plain figure sinks to it as you do
			if (kind === 'okada') seatPts = [{ x: 0, y: -0.18 * TOY, z: OKADA_SEAT_Z - 0.27 * TOY }];
		} else if (kind === 'keke') {
			holder.add(kekeMerged(false));
			you = 'drive';
			youZ = 0.22 * KEKE_S;
			youSeatY = 0.45 * KEKE_S;
			youK = KEKE_K;
			seatK = KEKE_K;
			len = REAL.keke * METRE;
			h = KEKE_ROOF;
			// the back bench, up to three: the plain figures stand in the back with the sides up to their waists
			seatPts = [-0.27, 0.27, 0].map((sx) => ({ x: sx * KEKE_S, y: 0.12 * KEKE_S, z: KEKE_BENCH.z }));
		} else {
			// the danfo (the city's yellow van) or a sedan at its real length; you are inside
			const danfo = kind === 'danfo';
			const tint = danfo ? (look.van ?? '#f4c20d') : NG ? '#cbd5e1' : city === 'toronto' ? '#1e3a8a' : '#111827';
			len = (danfo ? REAL.danfo : REAL.sedan) * METRE;
			h = (danfo ? 2.2 : 1.5) * METRE;
			const slot = place(danfo ? 'car/van.glb' : 'car/sedan.glb', 0, 0, 0, { footprint: len, y: 0, tint, paint: true, parent: holder, squash: KIT_CAR_SQUASH }, fbBox(0.4 * len, 0.3 * len, len, danfo ? 0xf4c20d : 0x1f2937), (ht) => { h = ht; });
			slot.userData.mover = true;
		}
		holder.traverse((o) => { (o as THREE_NS.Mesh).castShadow = false; });
		const seated = seatPts.map((p) => {
			const f = paxFigure();
			f.position.set(p.x, p.y, p.z);
			f.scale.multiplyScalar(seatK);
			holder.add(f);
			return f;
		});
		const walkers = [paxFigure(), paxFigure()];
		for (const w of walkers) driveGroup.add(w);
		const at = { x: 0, y: 0, z: 0, yaw: 0 };
		const seatBase = seated.map((f) => f.position.y);
		const rig: DriveRig = {
			kind,
			you,
			seats: seatPts.length,
			len,
			youK,
			pillY: () => (you === 'ride' ? Math.max(h, youSeatY + figureH * 0.75) : h) + 0.35 * METRE,
			midY: () => h / 2,
			pose: (x, y, z, yaw, n, grow) => {
				at.x = x; at.y = y; at.z = z; at.yaw = yaw;
				holder.position.set(x, y, z);
				holder.rotation.y = yaw;
				holder.scale.setScalar(Math.max(0.001, Math.min(1, grow)));
				for (let i = 0; i < seated.length; i++) seated[i].visible = i < n;
			},
			seat: (o, fig) => {
				if (you === 'inside') { o.visible = false; return; }
				o.visible = true;
				o.position.set(at.x + Math.sin(at.yaw) * youZ, at.y, at.z + Math.cos(at.yaw) * youZ);
				o.rotation.y = at.yaw;
				if (you === 'ride') o.position.y = at.y + (fig ? Math.max(0, youSeatY - (fig.rideY ?? 0.5 * TOY)) : -0.18 * TOY);
				else o.position.y = at.y + (fig ? youSeatY - (fig.seatY ?? 0.54) * youK : 0.12 * KEKE_S);
			},
			walker: (i, on, x = 0, z = 0, yaw = 0, walking = false, t = 0) => {
				const w = walkers[i];
				if (!w) return;
				w.visible = on;
				if (!on) return;
				w.position.set(x, walking ? Math.abs(Math.sin(t * Math.PI * 6)) * 0.022 * figureH : 0, z);
				w.rotation.y = yaw;
			},
			headOf: (who, i, out) => {
				const f = who === 'walker' ? walkers[i] : seated[i];
				if (!f || !f.visible || !holder.visible) return false;
				f.getWorldPosition(sizeV);
				out.x = sizeV.x;
				out.y = sizeV.y + figureH * (who === 'seat' ? seatK : 1) * 1.02;
				out.z = sizeV.z;
				return true;
			},
			hop: (k) => {
				const y = Math.sin(Math.max(0, Math.min(1, k)) * Math.PI) * 0.2 * METRE;
				if (walkers[0].visible) walkers[0].position.y = y;
				else if (seated[0]) seated[0].position.y = seatBase[0] + y / Math.max(0.001, holder.scale.x);
			},
			show: (on) => {
				holder.visible = on;
				if (!on) for (const w of walkers) w.visible = false;
			},
			cost: () => {
				const a = holder.visible ? triCount(holder) : { calls: 0, tris: 0 };
				for (const w of walkers) if (w.visible) { const b = triCount(w); a.calls += b.calls; a.tris += b.tris; }
				return a;
			}
		};
		driveRigs.set(kind, rig);
		return rig;
	};

	/**
	 * The buildings as boxes (the fillers and the places' parts, footprints a little inside their corners), built on the
	 * first ask: the trip camera tests its line of sight against them (update 3). The fillers are batched into a few
	 * meshes on the live map, so a building in the way is not faded: the camera rises over it instead.
	 */
	let sightBoxes: THREE_NS.Box3[] | null = null;
	const buildingBoxes = () => {
		if (sightBoxes) return sightBoxes;
		const out: THREE_NS.Box3[] = [];
		for (const f of layout.fillers) {
			const r = (Math.max(f.w, f.d) / 2) * 0.85;
			out.push(new THREE.Box3(new THREE.Vector3(f.x - r, 0, f.z - r), new THREE.Vector3(f.x + r, fillerHeight(f.h), f.z + r)));
		}
		for (const p of layout.pins) {
			if (p.billboard) continue;
			for (const part of p.parts) {
				const q = partPos(p, part), r = partRadius(part) * 0.85;
				out.push(new THREE.Box3(new THREE.Vector3(q.x - r, 0, q.z - r), new THREE.Vector3(q.x + r, part.height, q.z + r)));
			}
		}
		// the trees too (C2): the trip camera comes close, and a crown hid a 1.75 m walker
		for (const t of layout.trees) {
			const h = treeH(t), r = (t.kind === 'palm' ? 0.3 : 0.38) * t.s;
			out.push(new THREE.Box3(new THREE.Vector3(t.x - r, h * 0.3, t.z - r), new THREE.Vector3(t.x + r, h, t.z + r)));
		}
		sightBoxes = out;
		return out;
	};
	/**
	 * A tap on the map (CITY-ALIVE §7.1; C2 began it with the venues): boxes by kind, built on the first tap. Your figure,
	 * the venues' parts (a billboard place: its board), the lots (their footprint turned with them, at their drawn
	 * height), the landmarks, and the boards that belong to a place. Trees, boats, docks and cars are props: a tap goes
	 * through them to whatever building stands behind.
	 */
	/** a box to pick: its kind and id, centre, turn, half sizes, base and top; `cy`/`r` its middle and bounding sphere */
	type PickBox = { kind: number; id: string; x: number; z: number; cos: number; sin: number; hx: number; hz: number; y0: number; y1: number; cy: number; r: number };
	/** the order a near tie is settled in (lower first) */
	const PK = { me: 0, place: 1, lot: 2, landmark: 3, board: 4 } as const;
	let pickList: PickBox[] | null = null;
	const box = (kind: number, id: string, x: number, z: number, rot: number, hx: number, hz: number, y0: number, y1: number): PickBox => ({
		kind, id, x, z, cos: Math.cos(rot), sin: Math.sin(rot), hx, hz, y0, y1, cy: (y0 + y1) / 2, r: Math.hypot(hx, hz, (y1 - y0) / 2)
	});
	/** a lot's footprint and height as drawn (its model's own proportions at the drawn height) */
	const lotSize = (f: Filler) => {
		const dims = MODEL_DIMS[fillerModel(f)];
		const h = fillerHeight(f.h);
		if (!dims) return { hx: f.w / 2, hz: f.d / 2, h };
		const k = h / dims[1];
		return { hx: (dims[0] * k) / 2, hz: (dims[2] * k) / 2, h };
	};
	const pickBoxes = () => {
		if (pickList) return pickList;
		const out: PickBox[] = [];
		for (const p of layout.pins) {
			const top = pinHeights.get(p.key) ?? p.h;
			if (p.billboard || !p.parts.length) {
				out.push(box(PK.place, p.key, p.x, p.z, 0, 2.2, 2.2, 0, Math.max(top, 4.5)));
				continue;
			}
			for (const part of p.parts) {
				const q = partPos(p, part), r = Math.max(0.35, partRadius(part));
				out.push(box(PK.place, p.key, q.x, q.z, 0, r, r, 0, Math.max(0.4, part.height, part === p.parts[0] ? top : 0)));
			}
		}
		for (const f of layout.fillers) {
			if (!f.id) continue;
			const sz = lotSize(f);
			out.push(box(PK.lot, f.id, f.x, f.z, f.rot, sz.hx, sz.hz, 0, sz.h));
		}
		for (const l of layout.landmarks) {
			if (l.kind === 'cnTower') out.push(box(PK.landmark, l.name, l.x, l.z, 0, 0.5, 0.5, 0, 6.7));
			// the deck from bank to bank, the towers 2.8 high (drawn 1.35 times life)
			else if (l.kind === 'towerBridge') out.push(box(PK.landmark, l.name, l.x, l.z, l.rot, l.half + 0.5, 0.42, 0, 2.8));
			else out.push(box(PK.landmark, l.name, l.x, l.z, l.rot, 2.6, 2.0, 0, 2.4));
		}
		// a place's board (drawn turned by 0.12 + rot * 0.45, its face 1.9 up): that place's billboard widget
		for (const b of layout.billboards) {
			if (!b.place || layout.pins.some((p) => p.key === b.place && p.billboard)) continue;
			out.push(box(PK.board, b.place, b.x, b.z, 0.12 + b.rot * 0.45, b.w / 2, 0.2, 0, 1.9 + b.h));
		}
		pickList = out;
		return out;
	};
	/**
	 * Where along the ray (origin o, unit direction d) it enters box b grown by `pad`: Infinity when it misses. Plain
	 * arithmetic, no closures or vectors: a pick runs it for every box (about 300) and must not feed the collector.
	 */
	const rayHit = (o: THREE_NS.Vector3, d: THREE_NS.Vector3, b: PickBox, pad: number): number => {
		// a cheap miss first: the ray passes wide of the box's bounding sphere (grown so it holds the padded box: √3 × pad)
		const cx = b.x - o.x, cy = b.cy - o.y, cz = b.z - o.z;
		const along = cx * d.x + cy * d.y + cz * d.z;
		const rr = b.r + pad * 1.75;
		if (cx * cx + cy * cy + cz * cz - along * along > rr * rr) return Infinity;
		// into the box's own frame: undo its turn about y; then the three slabs
		const px = o.x - b.x, pz = o.z - b.z;
		const lx = px * b.cos - pz * b.sin, lz = px * b.sin + pz * b.cos;
		const dx = d.x * b.cos - d.z * b.sin, dz = d.x * b.sin + d.z * b.cos;
		let t0 = 0, t1 = Infinity, a: number, c: number;
		if (Math.abs(dx) < 1e-9) { if (lx < -b.hx - pad || lx > b.hx + pad) return Infinity; }
		else {
			a = (-b.hx - pad - lx) / dx; c = (b.hx + pad - lx) / dx;
			if (a > c) { const t = a; a = c; c = t; }
			if (a > t0) t0 = a;
			if (c < t1) t1 = c;
			if (t0 > t1) return Infinity;
		}
		if (Math.abs(d.y) < 1e-9) { if (o.y < b.y0 || o.y > b.y1 + pad) return Infinity; }
		else {
			a = (b.y0 - o.y) / d.y; c = (b.y1 + pad - o.y) / d.y;
			if (a > c) { const t = a; a = c; c = t; }
			if (a > t0) t0 = a;
			if (c < t1) t1 = c;
			if (t0 > t1) return Infinity;
		}
		if (Math.abs(dz) < 1e-9) { if (lz < -b.hz - pad || lz > b.hz + pad) return Infinity; }
		else {
			a = (-b.hz - pad - lz) / dz; c = (b.hz + pad - lz) / dz;
			if (a > c) { const t = a; a = c; c = t; }
			if (a > t0) t0 = a;
			if (c < t1) t1 = c;
			if (t0 > t1) return Infinity;
		}
		return t0;
	};
	/**
	 * What a ray from the camera through a tap lands on (CITY-ALIVE §7.1). The nearest box it hits wins; within 0.3 of
	 * that, the kind first in the order (you, a venue, a lot, a landmark, a board). With no hit, every box grows by
	 * `padK` × its distance from the camera (the pad, 14 CSS px at that depth) and the one whose centre passes nearest
	 * the ray wins: a thumb between two buildings still lands. Your figure is a box too: it opens where you are.
	 */
	const pick = (ray: THREE_NS.Ray, padK = 0): PickHit | null => {
		const o = ray.origin, d = ray.direction;
		const list = pickBoxes();
		const me = meObj?.visible && playerSpot ? box(PK.me, playerAt, playerSpot.x, playerSpot.z, 0, Math.max(0.3, figureH * 0.6), Math.max(0.3, figureH * 0.6), 0, figureH * 1.3) : null;
		let best = Infinity, hit: PickBox | null = null;
		const n = list.length + (me ? 1 : 0);
		for (let i = 0; i < n; i++) {
			const b = i < list.length ? list[i] : me!;
			const t = rayHit(o, d, b, 0);
			if (t === Infinity) continue;
			// clearly nearer wins; within 0.3 of each other, the kind first in the order (then the nearer)
			if (!hit || t < best - 0.3 || (t <= best + 0.3 && (b.kind < hit.kind || (b.kind === hit.kind && t < best)))) {
				best = t;
				hit = b;
			}
		}
		if (!hit && padK > 0) {
			let near = Infinity;
			for (let i = 0; i < n; i++) {
				const b = i < list.length ? list[i] : me!;
				const cx = b.x - o.x, cy = b.cy - o.y, cz = b.z - o.z;
				const along = cx * d.x + cy * d.y + cz * d.z;
				if (along <= 0) continue;
				// how far the box's centre passes from the ray
				const off = Math.sqrt(Math.max(0, cx * cx + cy * cy + cz * cz - along * along));
				if (off >= near || rayHit(o, d, b, padK * along) === Infinity) continue;
				near = off;
				hit = b;
			}
		}
		if (!hit) return null;
		return hit.kind === PK.landmark ? { kind: 'landmark', name: hit.id } : { kind: 'place', id: hit.id };
	};
	/** the place a ray lands on (a venue, a lot, or where you are), or null: pick() without the pad */
	const pickPlace = (ray: THREE_NS.Ray): string | null => {
		const h = pick(ray);
		return h?.kind === 'place' ? h.id : null;
	};
	/**
	 * A place's spot on the map (CITY-ALIVE §7.2): its centre, the selection ring's radius (a lot: half its larger side
	 * + 0.3; a venue: 2.1 as before) and its top. Null for a place that is not drawn.
	 */
	const placeInfo = (key: string): { x: number; z: number; ring: number; top: number; lot: boolean } | null => {
		const f = lotIndex.get(key);
		if (f) {
			const sz = lotSize(f);
			return { x: f.x, z: f.z, ring: Math.max(sz.hx, sz.hz) + 0.3, top: sz.h, lot: true };
		}
		const p = layout.pins.find((q) => q.key === key);
		return p ? { x: p.x, z: p.z, ring: 2.1, top: p.billboard ? 4.5 : (pinHeights.get(p.key) ?? p.h), lot: false } : null;
	};
	/** a lot's footprint as drawn (route.ts routeOn: the walk to its door goes round it); null for anything else */
	const footprint = (key: string): { x: number; z: number; rot: number; hx: number; hz: number } | null => {
		const f = lotIndex.get(key);
		if (!f) return null;
		const sz = lotSize(f);
		return { x: f.x, z: f.z, rot: f.rot, hx: sz.hx, hz: sz.hz };
	};
	const losRay = new THREE.Ray(), losHit = new THREE.Vector3(), losSeg = new THREE.Box3();
	/** true when a building stands between `eye` and `to` (more than 0.3 short of it); a box `to` is inside does not count */
	const sightBlocked = (eye: THREE_NS.Vector3, to: THREE_NS.Vector3): boolean => {
		const d = eye.distanceTo(to);
		if (d < 1e-3) return false;
		losRay.origin.copy(eye);
		losRay.direction.copy(to).sub(eye).normalize();
		losSeg.makeEmpty().expandByPoint(eye).expandByPoint(to);
		for (const b of buildingBoxes()) {
			if (!b.intersectsBox(losSeg) || b.containsPoint(to)) continue;
			if (losRay.intersectBox(b, losHit) && eye.distanceTo(losHit) < d - 0.3) return true;
		}
		return false;
	};

	// ---------- time of day ----------
	const ca = new THREE.Color(), cb = new THREE.Color();
	const mixHex = (a: number, b: number, k: number) => ca.setHex(a).lerp(cb.setHex(b), k);
	const seaColor = new THREE.Color(0x3f9fd6);
	/** dawn, day, golden hour, dusk and night: light and water follow the city's local clock */
	const setTime = (hour: number) => {
		const h = ((hour % 24) + 24) % 24;
		let i = 0;
		while (i + 2 < SKY.length && SKY[i + 1][0] <= h) i++;
		const a = SKY[i], b = SKY[i + 1];
		const k = Math.max(0, Math.min(1, (h - a[0]) / (b[0] - a[0] || 1)));
		hemi.color.copy(mixHex(a[1], b[1], k));
		hemi.groundColor.copy(mixHex(a[2], b[2], k));
		hemi.intensity = a[3] + (b[3] - a[3]) * k;
		sun.color.copy(mixHex(a[4], b[4], k));
		sun.intensity = a[5] + (b[5] - a[5]) * k;
		seaColor.copy(mixHex(a[6], b[6], k));
		seaMat.color.copy(seaColor);
		waterMat.color.copy(seaColor);
		groundU.cWater.value.copy(seaColor);
		// how dark it is: 0 by day, 1 at night (the sun's strength runs 1.6 → 0.6)
		groundU.waterGlow.value = 0.45 * Math.max(0, Math.min(1, (1.6 - sun.intensity) / 1.0));
		requestRender();
	};
	if (opts.hour !== undefined) setTime(opts.hour);

	/** frees every GPU object the city made; late model arrivals are dropped */
	const dispose = () => {
		disposed = true;
		disposeTree(scene);
		for (const o of shared) o.dispose();
		sun.dispose();
		for (const t of sharedTex.values()) t.dispose();
		for (const t of paintCache.values()) t.dispose();
		cache.forEach((p) => p.then((m) => m && disposeTree(m)));
		scene.clear();
	};

	return {
		scene, sun, hemi, slab, layout, pinHeights, movers, bobbers, place, lam, fbBox, loadModel, instance,
		get rebuildMe() { return rebuildMe; },
		/** your figure's height (world units): the tag over your head floats just above it */
		figureH,
		/**
		 * What stands and drives on the map, in metres (dev checks, C2): your figure, the crowd, Home's height, the parked
		 * car, the street traffic by kit model (each measured in its own frame, at full size)
		 */
		sizes: () => {
			const r1 = (x: number) => Math.round(x * 100) / 100;
			const crowd = bobbers.filter((b) => b.obj.userData.crowd).map((b) => localSize(b.obj).y / METRE);
			const traffic: Record<string, number[]> = {};
			for (const mv of movers) {
				const model = (mv.slot.userData.model as string | undefined) ?? '?';
				(traffic[model] ??= []).push(r1(localSize(mv.slot, undefined, true).z / METRE));
			}
			const car = carGroup.children[0];
			return {
				metre: METRE,
				player: meObj ? r1(localSize(meObj).y / METRE) : null,
				crowd: crowd.length ? { n: crowd.length, min: r1(Math.min(...crowd)), max: r1(Math.max(...crowd)) } : null,
				home: r1((pinHeights.get('home') ?? 0) / METRE),
				car: car ? { len: r1(localSize(car).z / METRE), h: r1(localSize(car).y / METRE) } : null,
				traffic: Object.fromEntries(Object.entries(traffic).map(([k, v]) => [k, { n: v.length, min: Math.min(...v), max: Math.max(...v) }]))
			};
		},
		/** where your figure stands (null when the player isn't drawn) */
		get playerSpot() { return playerSpot; },
		/** the place your figure stands at ('home' until setPlayerAt) */
		get playerAt() { return playerAt; },
		setPlayerAt,
		/** trips (SIM-SPEC §1.8) */
		playTrip,
		warmTrips,
		standSpot,
		/** the drive view's vehicle of a kind (WORK-SPEC §2.15), built on first ask and kept */
		driveRig,
		/** your plain figure (null when the player isn't drawn): the drive puts it on the vehicle */
		get meObj() { return meObj; },
		/** the green ring at your feet (the drive moves it with the vehicle) */
		marker,
		revealPlayer,
		boardsFaded,
		sightBlocked,
		pick,
		/** builds the pick boxes now (an idle moment after the first frame), so the first tap costs a pick, not a build */
		warmPick: () => void pickBoxes(),
		pickPlace,
		placeInfo,
		footprint,
		/** the drawn lots (CITY-ALIVE §7): registry lots by id (generator blocks: temporary f-<n> ids) */
		lotIndex,
		setCar, setPlots, setAds, setJet, setTime,
		/** builds the crowds now (a no-op if they're in); see lazyCrowd */
		addCrowd,
		/** shows or hides the fine print (lane dashes, sleepers): the map hides it when zoomed far out */
		setDetail: (on: boolean) => { for (const o of fineDetail) o.visible = on; },
		/** what the scene is showing right now (the parked car's id, rented plots, the jet), for checks */
		shown,
		/** the water colour for the current time, for the renderer's clear colour */
		seaColor,
		dispose,
		/** resolves when every model requested so far has arrived */
		ready: () => Promise.all(pending).then(() => undefined)
	};
}

/** advances the driving cars by dt seconds along their roads: up and over bridge decks, shrinking away at a road's end */
export function driveCars(movers: Mover[], dt: number) {
	for (const m of movers) {
		const L = m.road.len;
		m.s += m.dir * m.v * dt;
		if (m.s > L) m.s -= L;
		if (m.s < 0) m.s += L;
		const p = carPose(m.road, m.s, m.dir, m.side);
		m.slot.position.set(p.x, p.y, p.z);
		m.slot.rotation.y = p.rot;
		const edge = Math.min(m.s, L - m.s);
		m.slot.scale.setScalar(Math.max(0.001, Math.min(1, edge / 1.2)));
	}
}
