/**
 * The drive view on the city map (docs/WORK-SPEC.md §2.15, §2.18, §8.2, §10; builder D). CityScene loads this module by
 * dynamic import when a drive shift is on the map (the /play entry stays light, §10) and hands it what it needs of the scene.
 *
 * Your vehicle drives the legs of drive.ts's timeline (pure, seeded: every device shows the same pin at the same second),
 * followed by the trip camera in follow mode or not ("📍 you" over it either way). Every leg's route is computed once, when the
 * drive starts, one leg per idle slice (routeOn mutates the shared graph and cannot be split); until a leg's route is ready
 * the vehicle waits where the leg starts. Vehicles stop at the kerb by the pin's door and passengers walk between the two.
 * The task controller holds the vehicle at the next pickup or the rank through the hook (§2.18); after a hold the drive
 * catches up with the timeline (stops end at once, legs run faster). Under reduced motion there is no driving: the vehicle is
 * cut to each stop, the leg in progress is a still route line and the camera holds one framing of the base and the stop.
 */
import type * as THREE_NS from 'three';
import type { DriveStats, RoutineHook } from '../sim/contract.ts';
import { keepSide, type Layout } from '../game/city3d.ts';
import { graphNow, nearestEdge, pointAt, roadGraph, routeOn, type Route } from '../game/route.ts';
import { drivePlan, segIndex, segLine, type DrivePlan, type DriveSeg, type DriveShift } from '../game/drive.ts';
import { loadLines, nowWith } from '../game/routine/schedule.ts';
import type { LinePool, Routine } from '../game/routine/types.ts';
import { hash32 } from '../game/money.ts';
import type { City } from '../game/types.ts';
import { METRE, type buildCity, type DriveRig, type TripRun } from './city.ts';

/** what the scene lends the drive (CityScene's own camera, controls and trip camera helpers) */
export interface DriveEnv {
	THREE: typeof THREE_NS;
	built: ReturnType<typeof buildCity>;
	layout: Layout;
	city: City;
	host: HTMLElement;
	canvas: HTMLCanvasElement;
	scene: THREE_NS.Scene;
	camera: THREE_NS.PerspectiveCamera;
	controls: { target: THREE_NS.Vector3; maxDistance: number };
	/** the map camera's offset from its target (its fixed heading) */
	camOffset: { x: number; y: number; z: number };
	size(): { width: number; height: number };
	paused(): boolean;
	tripActive(): boolean;
	/** the OS asks for reduced motion */
	calm(): boolean;
	/** the place you are at (the page's `at`) */
	at(): string;
	requestRender(labels?: boolean): void;
	dirtyShadows(): void;
	labelsDirty(): void;
	/** wake the ambient frame loop (it runs the drive) */
	kick(): void;
	/** the trip camera's helpers */
	follow(x: number, z: number, k: number, dt: number, want?: number): void;
	keepInSight(run: TripRun, dt: number, now: number): void;
	tripDistFor(size: number, upright: boolean): number;
	clampTarget(): void;
	/** following: the part of the map nothing covers (px from its top), which the camera clamp keeps on the map instead of the whole screen; null: the whole screen */
	clampBand(b: { top: number; bottom: number } | null): void;
	/** the scene's own target follows the controls' */
	syncTarget(): void;
	followSun(settled: boolean): void;
	polarNow(): number;
	setPolar(p: number): void;
	POLAR0: number;
	/** the traveller the boards fade for (null: your figure) */
	setTripAim(a: { pos: { x: number; y: number; z: number }; heights: number[] } | null): void;
	/** following starts: the line-of-sight clock restarts */
	resetSight(): void;
	onsay(text: string, kind: 'beat' | 'close', id: string): void;
	onfollowchange(on: boolean): void;
	/** following or not (the place pills step aside while following, as on a trip) */
	onfollowclass(on: boolean): void;
}

export interface DriveView {
	/** a new shift lays out its drive (the same shift again: only the clock offset moves); null: the vehicle goes */
	setShift(s: DriveShift | null): void;
	setFollow(on: boolean): void;
	setReduced(on: boolean): void;
	/** a drive runs */
	readonly active: boolean;
	readonly following: boolean;
	/** the vehicle is away from the base pin: the base's pill no longer says "you" */
	readonly away: boolean;
	/** no driving (reduced motion) */
	readonly still: boolean;
	/** the frame interval while following (30 fps, 20 on the low tier) */
	readonly followMs: number;
	/** advances to `now` (performance clock, ms); `dt` ms since the last frame; true when there was a drive to move */
	step(now: number, dt: number): boolean;
	/** the pill and the bubble where the vehicle is drawn now (after every render) */
	placeUi(): void;
	/** the band of the map nothing covers (every 500 ms while following) */
	band(): void;
	/** a trip starts ("Leave work and go"): the trip takes your figure, the vehicle fades out where it was */
	tripTakesYou(): void;
	/** a trip ended: a refused one (still on shift) brings the drive back */
	tripEnded(outcome: 'arrived' | 'back' | 'none'): void;
	/** your place changed under the drive (the page's `at`): your figure back on the vehicle */
	refresh(): void;
	hook(): RoutineHook | null;
	stats(): DriveStats;
	/** dev checks: the plan with its clocks, where the vehicle and base are on screen, a frame's cost */
	devPlan(): unknown;
	devScreen(): unknown;
	devPerf(reset?: boolean): unknown;
	devFrame(logicMs: number, frameMs: number, info: { calls: number; programs: number; faded: number; shadow: boolean }): void;
	dispose(): void;
}

type Spot = { x: number; z: number };
type Drive = {
	shift: DriveShift;
	plan: DrivePlan;
	rig: DriveRig;
	skew: number;
	/** each pin's door (where passengers come from and go to) and the kerb by it where the vehicle stops */
	doors: Map<string, Spot>;
	spots: Map<string, Spot & { y: number }>;
	/** each leg's route (null until computed) */
	routes: (Route | null)[];
	routed: number;
	routeMsMax: number;
	routeJob: number;
	lines: LinePool | null;
	/** the visual clock (seconds since startedAt): the timeline's, except while held and catching up */
	tv: number;
	held: boolean;
	holdName: string;
	yaw: number;
	/** the 300 ms grow-in at the start and fade-out at the end (performance clock) */
	fade: { dir: 1 | -1; t0: number } | null;
	grow: number;
	/** your figure on the vehicle, and its scale before */
	you: { o: THREE_NS.Object3D; scale: number } | null;
	lastSeg: number;
	/** (gate) the follow distance's factor at the map's edge (1 = the usual distance; less pulls in while clamped) */
	edgeZoom: number;
	/** the follow catches up faster while the vehicle is outside the free band, and for a moment after the band moves (a panel opens) */
	catchUp: boolean;
	boostUntil: number;
	/** when the free band was last measured by this frame loop (the page's own 500 ms measure is too slow to see a panel open) */
	bandAt: number;
	bubble: { text: string; who: 'you' | 'them'; until: number } | null;
	hop: number;
	pos: { x: number; y: number; z: number };
	legNow: number;
	stillSeg: number;
	line: THREE_NS.Mesh | null;
	lineLeg: number;
	ended: boolean;
	/** a trip took your figure ("Leave work and go"): the vehicle fades out alone */
	noYou: boolean;
	/** the segment's bubble, worked out once (undefined: the pools are still loading) */
	segBub: { i: number; b: { text: string; who: 'you' | 'them'; at: number } | null | undefined };
	/** what the camera keeps in sight and the boards fade for (reused every frame) */
	aim: { pos: { x: number; y: number; z: number }; heights: number[] };
	sight: { pos: { x: number; y: number; z: number }; midY: number; pillY: number; vehicle: string; size: number; yaw: number };
};
const EMPTY: DriveStats = { on: false, job: null, lvl: 0, leg: -1, legs: 0, routed: 0, routeMsMax: 0, pos: [0, 0], now: '', calls: 0, tris: 0 };
/** the vehicle's half width (metres): a passenger stands this far and a little more from its middle */
const HALF_W: Record<string, number> = { okada: 0.4, moped: 0.4, keke: 0.75, sedan: 1.05, danfo: 1.15 };

export function createDriveView(env: DriveEnv): DriveView {
	const { THREE, built, layout, camera, controls } = env;
	const C = env.camOffset;
	/** the low graphics tier (§2.4): ?tier=low|high, else a device with 4 GB or 4 cores or fewer */
	const lowTier = (() => {
		const q = new URLSearchParams(location.search).get('tier');
		if (q === 'low' || q === 'high') return q === 'low';
		const n = navigator as Navigator & { deviceMemory?: number };
		return (n.deviceMemory ?? 8) <= 4 || (n.hardwareConcurrency ?? 8) <= 4;
	})();
	let reducedProp = false;
	const stillDrive = () => reducedProp || env.calm();
	let drv: Drive | null = null;
	let following = false;
	let driveAway = false;
	let disposed = false;
	/** the place pills step aside while a drive is followed */
	const cls = () => env.onfollowclass(following && !!drv);
	/** the last shift asked for (a refused trip brings it back) */
	let wanted: DriveShift | null = null;
	const idleCb = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
	const idleCancel = (globalThis as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback;
	const lineMat = new THREE.MeshBasicMaterial({ color: 0x22b573, transparent: true, opacity: 0.75, depthWrite: false });
	const scrV = new THREE.Vector3(), eyeV = new THREE.Vector3(), aimV = new THREE.Vector3(), offV = new THREE.Vector3();
	const ray = new THREE.Raycaster(), ground0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitV = new THREE.Vector3(), ndcV = new THREE.Vector2();
	const LANE = 0.16 * keepSide(env.city);
	const W = () => env.size().width, H = () => env.size().height;

	// ---------------------------------------------------------------- the overlay: "📍 you" and one bubble (§2.7)
	const layer = document.createElement('div');
	layer.className = 'drive-layer';
	layer.setAttribute('aria-hidden', 'true');
	layer.hidden = true;
	const pillEl = document.createElement('span');
	pillEl.className = 'youpill';
	pillEl.textContent = '📍 you';
	const bubbleEl = document.createElement('span');
	bubbleEl.className = 'bubble';
	for (const e of [pillEl, bubbleEl]) { e.style.visibility = 'hidden'; layer.append(e); }
	env.host.append(layer);

	// ---------------------------------------------------------------- pins: doors and kerbs
	/** a pin's door: a lot's door is fixed by its building; a place's stand spot moves round the crowd that comes a moment
	 *  after the map (every device must stop at the same kerb), so a place's pin is its middle */
	const doorOf = (d: Drive, id: string): Spot => {
		let sp = d.doors.get(id);
		if (sp) return sp;
		const lot = built.lotIndex.has(id) ? built.standSpot(id) : null;
		const info = lot ? null : built.placeInfo(id);
		sp = lot ?? (info ? { x: info.x, z: info.z } : null) ?? built.standSpot(id) ?? { x: 0, z: 0 };
		d.doors.set(id, sp);
		return sp;
	};
	/**
	 * Where the vehicle stops for a pin: the kerb by its door, unless the building hides it from the map's camera (a tower's
	 * door often faces away, and the camera cannot turn): then a kerb on the camera's side of it. The door itself until the
	 * road graph is in, or with no road near.
	 */
	const spotOf = (d: Drive, id: string): Spot & { y: number } => {
		let sp = d.spots.get(id);
		if (sp) return sp;
		const door = doorOf(d, id);
		const g = graphNow(layout, 'road');
		if (!g) return { x: door.x, z: door.z, y: 0 };
		const cands: Spot[] = [door];
		const info = built.placeInfo(id);
		if (info) {
			const yaw = Math.atan2(C.x, C.z), r = info.ring + 0.5;
			for (const a of [0, 0.7, -0.7, 1.4, -1.4]) cands.push({ x: info.x + Math.sin(yaw + a) * r, z: info.z + Math.cos(yaw + a) * r });
		}
		const len = Math.hypot(C.x, C.y, C.z);
		let first: (Spot & { y: number }) | null = null;
		for (const c of cands) {
			const re = nearestEdge(g, c, 4);
			if (!re) continue;
			const at = { x: re.x, z: re.z, y: re.y };
			first ??= at;
			// the kerb point and four round it (a vehicle's length): the sight boxes sit a little inside the buildings' corners
			let seen = true;
			for (const [ox, oz] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
				aimV.set(re.x + ox, re.y + 0.25, re.z + oz);
				eyeV.set(aimV.x + (C.x / len) * 20, aimV.y + (C.y / len) * 20, aimV.z + (C.z / len) * 20);
				if (built.sightBlocked(eyeV, aimV)) { seen = false; break; }
			}
			if (seen) { sp = at; break; }
		}
		sp ??= first ?? { x: door.x, z: door.z, y: 0 };
		d.spots.set(id, sp);
		return sp;
	};

	// ---------------------------------------------------------------- routes, one leg per idle slice
	const timeNow = (d: Drive) => Math.max(0, Math.min(d.plan.len, ((d.shift.clock ? d.shift.clock() : Date.now() + d.skew) - d.shift.startedAt) / 1000));
	/** the leg in progress at t, else the next one (-1 after the last) */
	const legOrNext = (d: Drive, t: number) => {
		for (let i = segIndex(d.plan, t); i < d.plan.segs.length; i++) if (d.plan.segs[i].kind === 'leg') return d.plan.segs[i].leg ?? -1;
		return -1;
	};
	const routeSoon = (d: Drive) => {
		if (d.routeJob || d.routed >= d.plan.legs.length) return;
		const run = () => {
			d.routeJob = 0;
			if (disposed || drv !== d) return;
			const g = graphNow(layout, 'road');
			if (!g) {
				// the road graph builds in idle slices of its own once the city is up (the stops move from the doors to the kerbs
				// then: the still camera frames again)
				d.routeJob = -1;
				roadGraph(layout, 'road').then(
					() => { if (drv === d) { d.routeJob = 0; d.stillSeg = -1; routeSoon(d); } },
					() => { if (drv === d) { d.routeJob = 0; d.plan.legs.forEach((L, i) => { if (!d.routes[i]) { d.routes[i] = routeOn(null, spotOf(d, L.at), spotOf(d, L.to)); d.routed++; } }); } }
				);
				return;
			}
			const legs = d.plan.legs;
			const from = Math.max(0, legOrNext(d, timeNow(d)));
			let li = -1;
			for (let k = 0; k < legs.length; k++) {
				const j = (from + k) % legs.length;
				if (!d.routes[j]) { li = j; break; }
			}
			if (li < 0) return;
			const L = legs[li];
			const same = legs.findIndex((x, j) => j !== li && d.routes[j] && x.at === L.at && x.to === L.to);
			if (same >= 0) d.routes[li] = d.routes[same];
			else {
				const t0 = performance.now();
				// kerb to kerb, on the roads only (the passengers walk between the kerb and the door)
				d.routes[li] = routeOn(g, spotOf(d, L.at), spotOf(d, L.to), { onGraph: true });
				d.routeMsMax = Math.max(d.routeMsMax, performance.now() - t0);
			}
			d.routed++;
			routeSoon(d);
		};
		d.routeJob = idleCb ? idleCb(run, { timeout: 50 }) : window.setTimeout(run, 16);
	};

	// ---------------------------------------------------------------- the vehicle, its passengers, your figure
	const ptA = { x: 0, y: 0, z: 0, yaw: 0 }, ptB = { x: 0, y: 0, z: 0, yaw: 0 };
	/** along a leg's route at `ms` of `T`: constant speed, eased in and out over 300 ms (trips' trapezoid) */
	const legS = (L: number, T: number, ms: number) => {
		const R = Math.min(300, T / 3), v = L / Math.max(1, T - R);
		if (ms <= 0) return 0;
		if (ms >= T) return L;
		if (ms < R) return (v * ms * ms) / (2 * R);
		if (ms <= T - R) return v * (R / 2 + (ms - R));
		return L - (v * (T - ms) * (T - ms)) / (2 * R);
	};
	/** where the vehicle is at the visual clock, and how it faces */
	const placeVehicle = (d: Drive, still: boolean) => {
		const seg = d.plan.segs[segIndex(d.plan, d.tv)];
		const k = Math.max(0, Math.min(1, (d.tv - seg.t0) / Math.max(1e-6, seg.t1 - seg.t0)));
		let leg = -1;
		if (seg.kind === 'leg' && seg.leg !== undefined) {
			const r = d.routes[seg.leg];
			if (!still && r && r.pts.length > 1) {
				const T = (seg.t1 - seg.t0) * 1000;
				const sNow = legS(r.len, T, k * T);
				pointAt(r, sNow, ptA);
				pointAt(r, Math.min(r.len, sNow + 0.25), ptB);
				if (Math.hypot(ptB.x - ptA.x, ptB.z - ptA.z) > 1e-4) d.yaw = Math.atan2(ptB.x - ptA.x, ptB.z - ptA.z);
				d.pos.x = ptA.x; d.pos.y = ptA.y; d.pos.z = ptA.z;
				leg = seg.leg;
			} else {
				// no driving: waits where the leg starts (its route still to come, or reduced motion until the next stop)
				const sp = spotOf(d, seg.at);
				d.pos.x = sp.x; d.pos.y = sp.y; d.pos.z = sp.z;
				if (r && r.pts.length > 1 && !still) {
					pointAt(r, Math.min(r.len, 0.25), ptB);
					d.yaw = Math.atan2(ptB.x - sp.x, ptB.z - sp.z);
				}
			}
		} else {
			const sp = spotOf(d, seg.at);
			d.pos.x = sp.x; d.pos.y = sp.y; d.pos.z = sp.z;
		}
		// in its lane, not on the road's middle line (London keeps left)
		d.pos.x -= Math.cos(d.yaw) * LANE;
		d.pos.z += Math.sin(d.yaw) * LANE;
		d.legNow = leg;
		return seg;
	};
	/** beside the vehicle on the door's side (its window, its pillion), a step behind its middle */
	const beside = (d: Drive, pin: string, out: Spot) => {
		const door = doorOf(d, pin);
		const rx = Math.cos(d.yaw), rz = -Math.sin(d.yaw);
		const side = (door.x - d.pos.x) * rx + (door.z - d.pos.z) * rz < 0 ? -1 : 1;
		const w = ((HALF_W[d.rig.kind] ?? 1) + 0.3) * METRE;
		out.x = d.pos.x + rx * side * w - Math.sin(d.yaw) * 0.2 * METRE;
		out.z = d.pos.z + rz * side * w - Math.cos(d.yaw) * 0.2 * METRE;
		return out;
	};
	/** the door, or at most 6 m of the way to it (a far door: the passenger is seen walking, then gone) */
	const toDoor = (d: Drive, pin: string, from: Spot, out: Spot) => {
		const door = doorOf(d, pin);
		const dx = door.x - from.x, dz = door.z - from.z, l = Math.hypot(dx, dz);
		const k = l > 6 * METRE ? (6 * METRE) / l : 1;
		out.x = from.x + dx * k;
		out.z = from.z + dz * k;
		return out;
	};
	const kA: Spot = { x: 0, z: 0 }, kB: Spot = { x: 0, z: 0 };
	let walkT = 0, walkStill = false, walkRig: DriveRig | null = null;
	/** a passenger on foot between two points, `f` of the way (walking, or standing facing back) */
	const stand = (from: Spot, to: Spot, f: number, walking: boolean) => {
		const x = from.x + (to.x - from.x) * f, z = from.z + (to.z - from.z) * f;
		const yaw = Math.atan2(to.x - from.x, to.z - from.z);
		walkRig?.walker(0, true, x, z, walking ? yaw : yaw + Math.PI, walking && !walkStill, walkT);
	};
	/** a stop's people (§2.15): a passenger walks from the door to the kerb and gets on, or gets off and walks to the door */
	const stopPeople = (d: Drive, seg: DriveSeg, k: number, tSec: number, still: boolean) => {
		let seated = 0;
		d.rig.walker(0, false);
		d.rig.walker(1, false);
		walkT = tSec;
		walkStill = still;
		walkRig = d.rig;
		if (seg.kind === 'pickup' || (seg.kind === 'rank' && d.held)) {
			beside(d, seg.at, kB);
			toDoor(d, seg.at, kB, kA);
			if (d.held) stand(kA, kB, 1, false);
			else if (k < 0.6) stand(kA, kB, still ? 1 : k / 0.6, true);
			else seated = seg.pax;
		} else if (seg.kind === 'drop') {
			beside(d, seg.at, kA);
			toDoor(d, seg.at, kA, kB);
			if (d.plan.style.trade === 'food') {
				// the customer comes to the kerb for the order, then goes back in
				if (k < 0.35) stand(kB, kA, still ? 1 : k / 0.35, true);
				else if (k < 0.7) stand(kB, kA, 1, false);
				else if (k < 0.95) stand(kA, kB, still ? 1 : (k - 0.7) / 0.25, true);
			} else if (k > 0.1 && k < 0.85) stand(kA, kB, still ? 0.6 : (k - 0.1) / 0.75, true);
		}
		return seated;
	};
	/** your figure on the vehicle (your plain figure; hidden inside a car), and the green ring under it */
	const seatYou = (d: Drive) => {
		const me = built.meObj;
		if (!me || d.noYou) return;
		// your look changed (a new figure): take the new one as it comes
		if (!d.you || d.you.o !== me) d.you = { o: me, scale: me.scale.x };
		const o = d.you.o;
		o.scale.setScalar(d.you.scale * d.rig.youK * Math.max(0.001, d.grow));
		d.rig.seat(o, null);
		if (d.grow <= 0.002) o.visible = false;
		built.marker.position.set(d.pos.x, d.pos.y + 0.13, d.pos.z);
		built.marker.scale.setScalar(d.rig.you === 'inside' ? 1.3 : 0.7);
	};

	// ---------------------------------------------------------------- bubbles (§2.7)
	const pool = (d: Drive, id: string, who: 'you' | 'them'): string[] => d.lines?.[id]?.[who] ?? [];
	/** a segment's bubble, if it has one (deterministic: about every second segment) */
	const segBubble = (d: Drive, i: number, seg: DriveSeg): { text: string; who: 'you' | 'them'; at: number } | null => {
		if (!d.lines) return null;
		const h = hash32(`${d.plan.seed}:b:${i}`);
		if (h % 100 >= 60) return null;
		const opts: [string, 'you' | 'them'][] =
			seg.kind === 'rank' ? [['rank', 'you']]
			: seg.kind === 'pickup' ? [['board', 'them'], ['board', 'you']]
			: seg.kind === 'drop' ? [['@drop', 'them'], ['@drop', 'you']]
			: seg.pax ? [['@road', 'them'], ['@road', 'you']] : [];
		const ok = opts.filter(([id, w]) => pool(d, id, w).length && (w === 'you' || d.plan.style.trade !== 'food' || seg.kind !== 'leg'));
		if (!ok.length) return null;
		const [id, who] = ok[(h >>> 8) % ok.length];
		const ps = pool(d, id, who);
		return { text: ps[(h >>> 16) % ps.length], who, at: seg.kind === 'leg' ? 0.35 : 0.15 };
	};
	const sayBubble = (d: Drive, text: string, who: 'you' | 'them') => {
		const ms = (2600 + text.length * 45) * (stillDrive() ? 1.5 : 1);
		d.bubble = { text, who, until: performance.now() + ms };
		if (bubbleEl.textContent !== text) bubbleEl.textContent = text;
	};
	const headV = { x: 0, y: 0, z: 0 };
	/** the "📍 you" pill and the bubble over the vehicle (or the passenger who speaks), in screen space */
	const placeUi = () => {
		const d = drv;
		if (!d) return;
		const width = W(), height = H();
		const visible = !env.paused() && !env.tripActive() && d.grow > 0.05;
		scrV.set(d.pos.x, d.pos.y + d.rig.pillY(), d.pos.z).project(camera);
		let x = ((scrV.x + 1) / 2) * width, y = ((1 - scrV.y) / 2) * height;
		const px = x, py = y;
		pillEl.style.visibility = visible && scrV.z < 1 ? 'visible' : 'hidden';
		pillEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
		const live = d.bubble && performance.now() < d.bubble.until ? d.bubble : null;
		if (!live) { bubbleEl.style.visibility = 'hidden'; if (d.bubble) d.bubble = null; return; }
		let ok = false;
		if (live.who === 'them') ok = d.rig.headOf('walker', 0, headV) || d.rig.headOf('seat', 0, headV);
		if (!ok) { headV.x = d.pos.x; headV.y = d.pos.y + d.rig.pillY() + 0.9 * METRE; headV.z = d.pos.z; }
		else headV.y += 0.25 * METRE;
		scrV.set(headV.x, headV.y, headV.z).project(camera);
		x = ((scrV.x + 1) / 2) * width;
		y = ((1 - scrV.y) / 2) * height - (ok ? 0 : 26);
		// never over the pill: a bubble that would cover it sits just above it
		if (Math.abs(x - px) < 70 && y > py - 34 && y < py + 44) y = py - 34;
		bubbleEl.style.visibility = visible && scrV.z < 1 ? 'visible' : 'hidden';
		bubbleEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
	};

	// ---------------------------------------------------------------- reduced motion (§8.2)
	/** the leg in progress drawn as a still line on the road: one mesh, rebuilt per leg */
	const showLine = (d: Drive, leg: number) => {
		const r = leg >= 0 ? d.routes[leg] : null;
		// (a leg whose route is still to come is drawn once it is in)
		if (d.lineLeg === leg && (d.line || !r)) return;
		d.lineLeg = leg;
		if (d.line) { env.scene.remove(d.line); d.line.geometry.dispose(); d.line = null; }
		if (!r || r.pts.length < 2) return;
		const pos: number[] = [];
		const hw = 0.35 * METRE;
		for (let i = 0; i + 1 < r.pts.length; i++) {
			const a = r.pts[i], b = r.pts[i + 1];
			const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
			const nx = (-(b.z - a.z) / l) * hw, nz = ((b.x - a.x) / l) * hw;
			const ya = a.y + 0.16, yb = b.y + 0.16;
			pos.push(a.x + nx, ya, a.z + nz, a.x - nx, ya, a.z - nz, b.x + nx, yb, b.z + nz, b.x + nx, yb, b.z + nz, a.x - nx, ya, a.z - nz, b.x - nx, yb, b.z - nz);
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		g.computeBoundingSphere();
		d.line = new THREE.Mesh(g, lineMat);
		d.line.renderOrder = 2;
		d.line.userData.drive = true;
		env.scene.add(d.line);
	};
	/**
	 * The band of the map nothing covers (the shift card over its top, the chip or the task panel over its bottom), in px from
	 * the map's top: the follow camera keeps your vehicle in its middle (§2.14)
	 */
	const freeBand = { top: 0, bottom: 0 };
	const band = () => {
		const b = env.host.getBoundingClientRect();
		if (b.height < 2) return;
		const x = b.left + b.width / 2;
		const mine = (y: number) => { const e = document.elementFromPoint(x, b.top + y); return !!e && env.host.contains(e); };
		// from each end inwards, every 12 px, to the first stretch of 48 px the map shows (a gap between two bars at the top,
		// the status bar and the shift card, does not count)
		const Hh = b.height;
		let top = 0, bottom = Hh, run = 0, start = 0;
		for (let y = 2; y < Hh * 0.6; y += 12) {
			if (!mine(y)) { run = 0; continue; }
			if (!run) start = y;
			run += 12;
			if (run >= 48) { top = start; break; }
		}
		run = 0;
		for (let y = Hh - 2; y > Hh * 0.35; y -= 12) {
			if (!mine(y)) { run = 0; continue; }
			if (!run) start = y;
			run += 12;
			if (run >= 48) { bottom = start; break; }
		}
		const t2 = Math.round(top), b2 = Math.round(Math.max(top + 80, bottom));
		// the band moved (the task panel opened or closed): the still camera frames again
		if ((Math.abs(t2 - freeBand.top) > 24 || Math.abs(b2 - freeBand.bottom) > 24) && drv) {
			drv.stillSeg = -1;
			// the card or the panel just came or went: the camera hurries to the vehicle's new place in the band
			drv.boostUntil = performance.now() + 2000;
		}
		freeBand.top = t2;
		freeBand.bottom = b2;
	};
	/**
	 * The band the camera clamp keeps on the map while following (CityScene `clampBand`): the free band, so the vehicle can
	 * reach the map's north and south edges in the band between the shift card and the task panel. It widens gently when a
	 * cover goes (the panel closes: the camera is pulled back, not snapped) and narrows at once when one comes.
	 */
	const cb = { on: false, top: 0, bottom: 0 };
	const clampBandFrame = (on: boolean, dt: number) => {
		if (!on) {
			if (cb.on) { cb.on = false; env.clampBand(null); }
			return;
		}
		const height = H();
		const hb = freeBand.bottom > freeBand.top && height > 0;
		const tt = hb ? freeBand.top : 0, tb = hb ? freeBand.bottom : height;
		if (!cb.on) { cb.on = true; cb.top = tt; cb.bottom = tb; }
		else {
			const k = 1 - Math.pow(0.9, Math.max(0.25, dt / (1000 / 60)));
			cb.top = tt > cb.top ? tt : cb.top + (tt - cb.top) * k;
			cb.bottom = tb < cb.bottom ? tb : cb.bottom + (tb - cb.bottom) * k;
		}
		env.clampBand(cb);
	};
	/** the reduced-motion camera: one framing of the base and the current stop, no pans */
	const frameStill = (d: Drive) => {
		const b = spotOf(d, d.plan.base);
		if (Math.abs(env.polarNow() - env.POLAR0) > 1e-3) env.setPolar(env.POLAR0);
		const dir = offV.copy(camera.position).sub(controls.target).normalize().clone();
		const height = H();
		/** the camera at `dist` over (cx, cz), kept on the map; true when every point stands well inside the band */
		const at = (cx: number, cz: number, dist: number, pts: { x: number; z: number }[]) => {
			controls.target.set(cx, 0, cz);
			camera.position.copy(controls.target).addScaledVector(dir, dist);
			env.clampTarget();
			camera.updateMatrixWorld();
			// (room for the pill over the vehicle)
			const hasBand = freeBand.bottom > freeBand.top && height > 0;
			const yTop = Math.min(0.75, hasBand ? 1 - (2 * (freeBand.top + 60)) / height : 0.45);
			const yBot = Math.max(-0.75, hasBand ? 1 - (2 * (freeBand.bottom - 40)) / height : -0.7);
			return pts.every((p) => {
				scrV.set(p.x, 0.3, p.z).project(camera);
				return Math.abs(scrV.x) <= 0.7 && scrV.y >= yBot && scrV.y <= yTop;
			});
		};
		// the nearest distance (16 to the map's farthest) that holds both the base and the vehicle; at the map's edge, where
		// the view cannot centre on them, the vehicle alone
		const both = [b, d.pos];
		const cx = (b.x + d.pos.x) / 2, cz = (b.z + d.pos.z) / 2;
		let lo = 16, hi = controls.maxDistance;
		if (!at(cx, cz, lo, both)) {
			if (at(cx, cz, hi, both)) {
				for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if (at(cx, cz, mid, both)) hi = mid; else lo = mid; }
				at(cx, cz, hi, both);
			} else at(d.pos.x, d.pos.z, 24, [d.pos]);
		}
		env.syncTarget();
		env.followSun(true);
	};

	// ---------------------------------------------------------------- the frame
	/** advances the drive to `now`: the clock, the vehicle, your figure, the stop's people, the camera */
	const step = (now: number, dt: number): boolean => {
		const d = drv;
		if (!d || disposed) return false;
		const still = stillDrive();
		const t = timeNow(d);
		// the visual clock: the timeline's. Held (§2.18): on to the next pickup or the rank (through a drop-off), and the
		// passenger waits at the kerb there. After a hold: a stop waits for nobody (straight to its end), a leg runs up to 3x
		if (d.held) {
			const s = d.plan.segs[segIndex(d.plan, d.tv)];
			if (s.kind !== 'pickup' && s.kind !== 'rank') d.tv = Math.min(t, d.tv + dt / 1000);
		} else {
			const lag = t - d.tv;
			if (lag <= 0.02 || lag > 90 || still) d.tv = t;
			else {
				const s = d.plan.segs[segIndex(d.plan, d.tv)];
				if (s.kind !== 'leg') d.tv = Math.min(t, s.t1 + 1e-4);
				else d.tv = Math.min(t, d.tv + (dt / 1000) * (1 + Math.min(2, lag / 8)));
			}
		}
		// the 300 ms grow in and fade out
		if (d.fade) {
			const k = Math.min(1, (now - d.fade.t0) / 300);
			d.grow = d.fade.dir > 0 ? Math.max(0.001, k) : Math.max(0.001, 1 - k);
			if (k >= 1) {
				const out = d.fade.dir < 0;
				d.fade = null;
				if (out) { endDrive(d); return true; }
			}
		}
		const i = segIndex(d.plan, d.tv);
		const seg = placeVehicle(d, still);
		const k = Math.max(0, Math.min(1, (d.tv - seg.t0) / Math.max(1e-6, seg.t1 - seg.t0)));
		const atBase = seg.kind !== 'leg' && seg.at === d.plan.base;
		if (driveAway === atBase) { driveAway = !atBase; env.labelsDirty(); }
		let n = seg.kind === 'leg' ? Math.min(seg.pax, d.rig.seats) : 0;
		const fromStop = stopPeople(d, seg, k, now / 1000, still);
		if (seg.kind !== 'leg') n = Math.min(fromStop, d.rig.seats);
		// a little hop after a task well done (not under reduced motion)
		if (d.hop > 0) {
			const hk = (now - d.hop) / 300;
			if (hk >= 1 || still) { d.hop = 0; d.rig.hop(0); }
			else d.rig.hop(hk);
		}
		d.rig.pose(d.pos.x, d.pos.y, d.pos.z, d.yaw, n, d.grow);
		seatYou(d);
		// a billboard between the camera and the vehicle (or its pill) turns see-through, as on a trip
		if (!env.tripActive()) {
			d.aim.heights[0] = d.rig.midY();
			d.aim.heights[1] = d.rig.pillY() + 0.05;
			env.setTripAim(d.aim);
		}
		// a new segment: its sentence for the card's live region
		if (i !== d.lastSeg) {
			const first = d.lastSeg < 0;
			d.lastSeg = i;
			if (!first && !d.held) {
				const ln = segLine(d.plan, seg);
				env.onsay(ln.sr, i === d.plan.segs.length - 1 ? 'close' : 'beat', seg.kind === 'leg' ? (seg.back ? 'back' : seg.pax ? 'carry' : 'empty') : seg.kind);
			}
		}
		// its bubble, once
		if (d.segBub.i !== i || (d.segBub.b === undefined && d.lines)) d.segBub = { i, b: d.lines ? segBubble(d, i, seg) : undefined };
		const b = d.segBub.b;
		if (b && !d.held && (!d.bubble || now > d.bubble.until) && k >= b.at && k < b.at + 0.3) {
			sayBubble(d, b.text, b.who);
			d.segBub.b = null;
		}
		if (still) showLine(d, seg.kind === 'leg' ? (seg.leg ?? -1) : -1);
		else if (d.lineLeg !== -1) showLine(d, -1);
		// the camera
		const camOn = following && !env.paused() && !env.tripActive();
		// the band is measured here every 150 ms while following: a panel that opens is seen at once, not within 500 ms
		if (camOn && now - d.bandAt > 150) {
			d.bandAt = now;
			band();
		}
		clampBandFrame(camOn, dt);
		if (camOn) {
			if (still) {
				if (d.stillSeg !== i) { d.stillSeg = i; frameStill(d); }
			} else {
				// close on the vehicle; zoomed out to keep the next stop in frame when it is near
				let tx = d.pos.x, tz = d.pos.z, want: number | undefined;
				const nx = d.plan.segs[seg.kind === 'leg' ? i + 1 : i];
				if (nx) {
					const sp = spotOf(d, nx.at);
					const gap = Math.hypot(sp.x - d.pos.x, sp.z - d.pos.z);
					if (gap > 0.5 && gap < 9) {
						tx += (sp.x - d.pos.x) * 0.4;
						tz += (sp.z - d.pos.z) * 0.4;
						want = Math.min(48, Math.max(env.tripDistFor(d.rig.len, false), gap * 2.4 + 6));
					}
				}
				const height = H();
				// (gate, 14 Oct) the aim toward the next stop moves the camera's point of interest away from the vehicle by up to
				// 40 % of the gap; with a task panel open the free band is a strip about 275 px tall, and zoomed in (edge zoom) that
				// bias took the vehicle out of it (keke seed 1: 42 of 180 samples under the card or the panel). The bias is cut to
				// what the free band holds at this zoom: the vehicle stays between its margins, the next stop only as far as that allows
				if (tx !== d.pos.x || tz !== d.pos.z) {
					const hb0 = freeBand.bottom > freeBand.top && height > 0;
					const yT = hb0 ? 1 - (2 * (freeBand.top + 56)) / height : 0.7, yB = hb0 ? 1 - (2 * (freeBand.bottom - 40)) / height : -0.7;
					if (yT > yB) {
						camera.updateMatrixWorld();
						const at = (nx: number, ny: number) => { ndcV.set(nx, ny); ray.setFromCamera(ndcV, camera); return ray.ray.intersectPlane(ground0, hitV) ? { x: hitV.x, z: hitV.z } : null; };
						const m = (yT + yB) / 2;
						const a = at(0, yT), b = at(0, yB), l = at(-0.7, m), r = at(0.7, m);
						if (a && b && l && r) {
							const hv = Math.hypot(a.x - b.x, a.z - b.z) / 2, hh = Math.hypot(l.x - r.x, l.z - r.z) / 2;
							const bx = tx - d.pos.x, bz = tz - d.pos.z;
							// (the camera looks nearly north: the bias' z is the band's long way, its x the screen's width)
							const k = Math.min(1, hv / Math.max(1e-6, Math.abs(bz)), hh / Math.max(1e-6, Math.abs(bx)));
							tx = d.pos.x + bx * k;
							tz = d.pos.z + bz * k;
						}
					}
				}
				// in the middle of the band nothing covers: the ground point under the band's middle is that far from the one
				// under the screen's middle
				if (freeBand.bottom > freeBand.top && height > 0) {
					ndcV.set(0, 1 - (freeBand.top + freeBand.bottom) / height);
					ray.setFromCamera(ndcV, camera);
					if (ray.ray.intersectPlane(ground0, hitV)) { tx += controls.target.x - hitV.x; tz += controls.target.z - hitV.z; }
				}
				// (the sun's shadow box stays where it was while following, as on a trip; it catches up when following stops)
				// (gate, 14 Oct) the lerp of 0.12 a frame lags a vehicle that is quick, or a band that has just moved, by more than
				// the band's margin: out of the band, or right after it moved, the camera takes 0.4 a frame (0.6 for two seconds after the band moved)
				env.follow(tx, tz, now < d.boostUntil ? 0.6 : d.catchUp ? 0.4 : 0.12, dt, (want ?? env.tripDistFor(d.rig.len, false)) * d.edgeZoom);
				// (gate, 14 Oct) at the map's edge the camera's clamp (the screen stays on the map) cannot centre the vehicle:
				// it sat at the screen's edge with its pill cut, or under the shift card (review-play, the Abuja keke by
				// Gwagwalada on the west edge). While the vehicle is outside the free band the camera pulls in (a smaller
				// footprint lets the clamp come closer); it eases back out once the vehicle sits well inside again
				camera.updateMatrixWorld();
				scrV.set(d.pos.x, 0.3, d.pos.z).project(camera);
				const hb = freeBand.bottom > freeBand.top && height > 0;
				const yIn = (m: number) => scrV.y <= (hb ? 1 - (2 * (freeBand.top + m)) / height : 1 - m / 400) && scrV.y >= (hb ? 1 - (2 * (freeBand.bottom - m)) / height : -1 + m / 400);
				d.catchUp = Math.abs(scrV.x) > 0.7 || !yIn(55);
				const step60 = Math.max(0.25, dt / (1000 / 60));
				if (Math.abs(scrV.x) > 0.8 || !yIn(30)) d.edgeZoom = Math.max(0.45, d.edgeZoom - 0.02 * step60);
				else if (Math.abs(scrV.x) < 0.6 && yIn(70)) d.edgeZoom = Math.min(1, d.edgeZoom + 0.004 * step60);
				d.sight.midY = d.rig.midY();
				d.sight.pillY = d.rig.pillY();
				d.sight.yaw = d.yaw;
				env.keepInSight(d.sight as unknown as TripRun, dt, now);
			}
		}
		return true;
	};
	/** takes the drive off the map: the vehicle hidden, your figure back at your place */
	const endDrive = (d: Drive) => {
		if (d.ended) return;
		d.ended = true;
		clampBandFrame(false, 0);
		if (d.routeJob > 0) (idleCancel ?? clearTimeout)(d.routeJob);
		d.rig.show(false);
		showLine(d, -1);
		if (d.you && !d.noYou) {
			d.you.o.scale.setScalar(d.you.scale);
			d.you.o.visible = true;
		}
		if (!d.noYou) built.marker.scale.setScalar(1);
		if (drv === d) {
			drv = null;
			layer.hidden = true;
			driveAway = false;
			cls();
			env.labelsDirty();
			if (!env.tripActive()) env.setTripAim(null);
			// a trip in progress puts your figure at its end itself
			if (!d.noYou && !env.tripActive()) built.setPlayerAt(env.at());
		}
		env.dirtyShadows();
		env.requestRender(true);
	};
	const setShift = (s: DriveShift | null) => {
		wanted = s;
		const old = drv;
		const p = s ? drivePlan(s) : null;
		if (old && (!p || old.shift.startedAt !== s!.startedAt || old.plan.key !== p.key || old.plan.lvl !== p.lvl)) endDrive(old);
		else if (old && p) {
			// the same shift after a reload: only the clock offset moves
			old.skew = s!.skew ?? 0;
			old.shift = s!;
			return;
		}
		if (!p || !s || disposed) return;
		const rig = built.driveRig(p.style.vehicle);
		const d: Drive = {
			shift: s, plan: p, rig, skew: s.skew ?? 0, doors: new Map(), spots: new Map(), routes: p.legs.map(() => null), routed: 0, routeMsMax: 0, routeJob: 0,
			lines: null, tv: 0, held: false, holdName: '', yaw: 0, fade: { dir: 1, t0: performance.now() }, grow: 0.001, you: null, lastSeg: -1,
			bubble: null, hop: 0, pos: { x: 0, y: 0, z: 0 }, edgeZoom: 1, catchUp: false, boostUntil: 0, bandAt: 0, legNow: -1, stillSeg: -1, line: null, lineLeg: -1, ended: false, noYou: false,
			segBub: { i: -1, b: undefined }, aim: { pos: { x: 0, y: 0, z: 0 }, heights: [0, 0] },
			sight: { pos: { x: 0, y: 0, z: 0 }, midY: 0, pillY: 0, vehicle: rig.kind === 'moped' ? 'okada' : rig.kind === 'danfo' ? 'bus' : rig.kind, size: rig.len, yaw: 0 }
		};
		d.aim.pos = d.pos;
		d.sight.pos = d.pos;
		d.tv = timeNow(d);
		// the first stop's heading: along the kerb, the base's door on the side
		const b0 = doorOf(d, p.base), info = built.placeInfo(p.base);
		if (info) d.yaw = Math.atan2(info.x - b0.x, info.z - b0.z) + Math.PI / 2;
		drv = d;
		cls();
		rig.show(true);
		layer.hidden = false;
		bubbleEl.style.visibility = 'hidden';
		routeSoon(d);
		loadLines({ key: p.key, lines: 'riders' } as Routine, p.city).then((l) => { if (drv === d) d.lines = l; }, () => {});
		if (following) band();
		step(performance.now(), 0);
		env.requestRender(true);
		env.kick();
	};
	/** the reduced-motion clock: the drive moves only at a segment's change (no frames in between) */
	const stillTimer = window.setInterval(() => {
		const d = drv;
		if (!d || disposed || !stillDrive() || env.paused() || env.tripActive() || document.hidden) return;
		const before = `${segIndex(d.plan, d.tv)}|${d.legNow}|${d.routed}`;
		step(performance.now(), 1000);
		const after = `${segIndex(d.plan, d.tv)}|${d.legNow}|${d.routed}`;
		if (before !== after || d.bubble) {
			env.dirtyShadows();
			env.requestRender();
		}
	}, 1000);
	const setFollow = (on: boolean) => {
		if (on === following) return;
		following = on;
		cls();
		if (drv) {
			drv.stillSeg = -1;
			if (on) { env.resetSight(); band(); }
			env.kick();
		}
		if (!on && Math.abs(env.polarNow() - env.POLAR0) > 1e-3) env.setPolar(env.POLAR0);
		if (!on) env.followSun(true);
		env.labelsDirty();
		env.requestRender(true);
	};
	// a drag, a pinch or the wheel on the map stops following (§2.15); a tap does not
	const downs = new Map<number, { x: number; y: number }>();
	const unfollow = () => {
		if (!following) return;
		setFollow(false);
		env.onfollowchange(false);
	};
	const onDown = (e: PointerEvent) => downs.set(e.pointerId, { x: e.clientX, y: e.clientY });
	const onUp = (e: PointerEvent) => downs.delete(e.pointerId);
	const onMove = (e: PointerEvent) => {
		const p = downs.get(e.pointerId);
		if (following && p && (downs.size >= 2 || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= 8)) unfollow();
	};
	env.canvas.addEventListener('pointerdown', onDown);
	env.canvas.addEventListener('pointermove', onMove);
	env.canvas.addEventListener('pointerup', onUp);
	env.canvas.addEventListener('pointercancel', onUp);
	env.canvas.addEventListener('wheel', unfollow, { passive: true });

	const hook: RoutineHook = {
		hold() {
			if (drv) drv.held = true;
		},
		open(view) {
			const d = drv;
			if (!d) return;
			d.held = true;
			d.holdName = (view.who as { name?: string } | undefined)?.name ?? '';
			sayBubble(d, d.lines?.['@hold']?.them?.[0] ?? '…', 'them');
			d.bubble!.until = Infinity;
			env.kick();
		},
		release(outcome) {
			const d = drv;
			if (!d) return;
			d.held = false;
			d.holdName = '';
			if (d.bubble?.until === Infinity) d.bubble = null;
			if (outcome === 'good' || outcome === 'ok') {
				const ps = pool(d, outcome === 'good' ? '@good' : '@ok', 'them');
				if (ps.length) sayBubble(d, ps[Math.floor(Math.random() * ps.length)], 'them');
				if (outcome === 'good' && !stillDrive()) d.hop = performance.now();
			}
			env.kick();
		},
		now() {
			const d = drv;
			if (!d) return '';
			const seg = d.plan.segs[segIndex(d.plan, d.tv)];
			if (d.held && (seg.kind === 'pickup' || seg.kind === 'rank')) return nowWith(d.plan.style.trade === 'food' ? 'Serving a customer' : 'Serving a passenger', d.holdName || undefined);
			return segLine(d.plan, seg).now;
		}
	};
	const stats = (): DriveStats => {
		const d = drv;
		if (!d) return EMPTY;
		const c = d.rig.cost();
		const me = d.you?.o;
		const add = (o: THREE_NS.Object3D) => o.traverseVisible((x) => {
			const m = x as THREE_NS.Mesh;
			if (!m.isMesh || !m.geometry) return;
			c.calls++;
			c.tris += (m.geometry.index ? m.geometry.index.count : (m.geometry.getAttribute('position')?.count ?? 0)) / 3;
		});
		if (me && me.visible) add(me);
		if (d.line) add(d.line);
		return {
			on: following && !d.ended,
			job: d.plan.key,
			lvl: d.plan.lvl,
			leg: d.legNow,
			legs: d.plan.legs.length,
			routed: d.routed,
			routeMsMax: Math.round(d.routeMsMax * 100) / 100,
			pos: [Math.round(d.pos.x * 1000) / 1000, Math.round(d.pos.z * 1000) / 1000],
			now: hook.now(),
			calls: c.calls,
			tris: Math.round(c.tris)
		};
	};
	// dev: the drive's own script per frame and the whole frame's (three.js's render included), and its long frames
	const perf = { n: 0, sum: 0, max: 0, fSum: 0, fMax: 0, slow: 0, spikes: [] as Record<string, unknown>[] };
	const r3 = (x: number) => Math.round(x * 1000) / 1000;

	return {
		setShift,
		setFollow,
		setReduced: (on) => {
			if (on === reducedProp) return;
			reducedProp = on;
			if (drv) { drv.stillSeg = -1; env.kick(); }
		},
		get active() { return !!drv; },
		get following() { return following; },
		get away() { return driveAway; },
		get still() { return stillDrive(); },
		followMs: lowTier ? 50 : 33,
		step,
		placeUi,
		band: () => { if (drv && following) band(); },
		tripTakesYou: () => {
			const d = drv;
			if (!d) return;
			if (d.you) {
				d.you.o.scale.setScalar(d.you.scale);
				d.you.o.visible = true;
			}
			d.noYou = true;
			built.marker.scale.setScalar(1);
			// the pill and the bubble go with you (the trip has its own)
			layer.hidden = true;
			if (stillDrive()) return endDrive(d);
			if (!d.fade || d.fade.dir > 0) d.fade = { dir: -1, t0: performance.now() };
		},
		tripEnded: (outcome) => {
			// turned back (or nothing shown): still on shift, so the drive comes back; arrived, the settle reload ends it
			if (outcome !== 'arrived' && !drv && wanted && !disposed) setShift(wanted);
		},
		refresh: () => { if (drv) step(performance.now(), 0); },
		hook: () => (drv ? hook : null),
		stats,
		devPlan: () => (drv ? { ...drv.plan, tv: drv.tv, t: timeNow(drv), held: drv.held, following } : null),
		devScreen: () => {
			const d = drv;
			if (!d) return null;
			camera.updateMatrixWorld();
			const ndc = (x: number, z: number) => { scrV.set(x, 0.3, z).project(camera); return [Math.round(scrV.x * 100) / 100, Math.round(scrV.y * 100) / 100]; };
			const b = spotOf(d, d.plan.base);
			return { pos: [d.pos.x, d.pos.z], vehicle: ndc(d.pos.x, d.pos.z), base: ndc(b.x, b.z), baseXZ: [b.x, b.z], target: [controls.target.x, controls.target.z], band: { ...freeBand }, clamp: cb.on ? { top: Math.round(cb.top), bottom: Math.round(cb.bottom) } : null, stillSeg: d.stillSeg, edgeZoom: d.edgeZoom };
		},
		devPerf: (reset = false) => {
			const n = perf.n || 1;
			const out = { frames: perf.n, logicAvg: r3(perf.sum / n), logicMax: r3(perf.max), frameAvg: r3(perf.fSum / n), frameMax: r3(perf.fMax), over8: perf.slow, spikes: [...perf.spikes] };
			if (reset) Object.assign(perf, { n: 0, sum: 0, max: 0, fSum: 0, fMax: 0, slow: 0, spikes: [] });
			return out;
		},
		devFrame: (ms, frame, info) => {
			perf.n++;
			perf.sum += ms;
			perf.max = Math.max(perf.max, ms);
			perf.fSum += frame;
			perf.fMax = Math.max(perf.fMax, frame);
			if (frame > 8) perf.slow++;
			if (frame > 20 && perf.spikes.length < 12 && drv) {
				const sg = drv.plan.segs[segIndex(drv.plan, drv.tv)];
				perf.spikes.push({ ms: Math.round(frame * 10) / 10, logic: Math.round(ms * 10) / 10, seg: sg.kind, t: Math.round(drv.tv * 10) / 10, ...info });
			}
		},
		dispose: () => {
			if (drv) endDrive(drv);
			disposed = true;
			clearInterval(stillTimer);
			env.canvas.removeEventListener('pointerdown', onDown);
			env.canvas.removeEventListener('pointermove', onMove);
			env.canvas.removeEventListener('pointerup', onUp);
			env.canvas.removeEventListener('pointercancel', onUp);
			env.canvas.removeEventListener('wheel', unfollow);
			lineMat.dispose();
			layer.remove();
		}
	};
}
