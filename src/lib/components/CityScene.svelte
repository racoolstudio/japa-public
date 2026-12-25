<script lang="ts" module>
	/** what playTrip hands back (SIM-SPEC §1.8) */
	export interface TripControl {
		/** resolves when the trip is over and the camera has settled: arrived, turned back, or nothing to show */
		done: Promise<'arrived' | 'back' | 'none'>;
		skip(): void;
		/** the server said yes (the optimistic start goes on) */
		confirm(): void;
		/** the server said no: back to the start */
		refuse(): void;
	}
	export interface TripOpts {
		/** depart and wait for confirm() or refuse() (the request is still in flight) */
		pending?: boolean;
		/** no travel animation: a 300 ms crossfade (prefers-reduced-motion) */
		reduced?: boolean;
		/** the screen-reader line: "Travelling to Amala joint by danfo. ₦440." */
		line?: string;
	}
</script>

<script lang="ts">
	import { dev } from '$app/env';
	import type { Look } from '#lib/game/avatar.ts';
	import { flushSync, onMount, untrack } from 'svelte';
	import type * as THREE_NS from 'three';
	import { layoutForAsync, layoutIssues, partPos, SLAB, toWorld } from '#lib/game/city3d.ts';
	import type { HomePin } from '#lib/components/houses/fmt.ts';
	import { loadCityMap, OSM_ATTRIBUTION, OSM_COPYRIGHT_URL, type CityMap } from '#lib/game/map.ts';
	import { placeTitle, withHomeLabels, type OriginId } from '#lib/game/origins.ts';
	import { buildCity, driveCars, FIGURE_SCALE, METRE, type CarLook, type TripFigure, type TripRun } from '#lib/scene/city.ts';
	import type { DriveEnv, DriveView } from '#lib/scene/drive3d.ts';
	import { dropGraphs, graphNow, railReaches, roadGraph, routeOn, type Route } from '#lib/game/route.ts';
	import { buildFigure, CLIP_SPEED, kitPolicy, noteRenderer, type Character } from '#lib/game/character.ts';
	import type { DriveStats, RoutineHook, TripResult } from '#lib/sim/contract.ts';
	import type { DrivePlan, DriveShift } from '#lib/game/drive.ts';
	import { isLotId, lotById, lotKeeper, lotName, lotOpen, lotsOf, LOT_CATS } from '#lib/game/lots.ts';
	import { roadKm } from '#lib/game/location.ts';
	import { controlsDisposer } from '#lib/scene/controls.ts';
	type Place = string;
	import type { City } from '#lib/game/types.ts';
	import type { Billboard } from '#lib/server/billboards.ts';
	import type { Lot } from '#lib/game/lotTypes.ts';
	import { adSeen } from '#lib/components/adBeacon.ts';
	// SOUND (owner, 15 Oct): a trip's engine, your drive shift's engine while you follow it
	import { driveSound, tripSound, vehicleOff } from '#lib/client/vehicleSound.ts';
	import { driveStyle } from '#lib/game/driveCore.ts';
	/** a house pin; with `lot` (bindHomes, CITY-ALIVE §3.3) it stands on that lot and a tap selects the lot */
	type LotPin = HomePin & { lot?: string };
	const CITY_NAMES: Record<string, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' };

	let {
		city,
		origin = 'NG',
		hidden = [],
		badges = {},
		selected = null,
		ads = {},
		car = null,
		jet = null,
		plots = [],
		avatar = null,
		winter = false,
		coat = false,
		handle = '',
		hour = undefined,
		homes = [],
		onhome = undefined,
		at = 'home',
		paused = false,
		counts = {},
		onlandmark = undefined,
		driving = null,
		follow = false,
		onfollowchange = undefined,
		reduced = false,
		onsay = undefined,
		onselect
	}: {
		city: City;
		/** the country this life started in: renames the home board outside Nigeria */
		origin?: OriginId;
		hidden?: Place[];
		badges?: Partial<Record<Place, boolean>>;
		selected?: Place | null;
		ads?: Record<string, Billboard | null>;
		/** the player's car, parked at home (pass `id`, the CARS key, when you have it) */
		car?: CarLook | null;
		/** the player's jet (JETS key), parked at the airport */
		jet?: string | null;
		/** rented sea plots (Lagos) */
		plots?: { col: number; row: number; handle: string }[];
		avatar?: Partial<Look> | null;
		winter?: boolean;
		coat?: boolean;
		handle?: string;
		/** fixed hour of day for the light (dev/QA); default: the city's own clock */
		hour?: number;
		/**
		 * house pins (PROPERTY-SPEC §5.2): yours (the stencil, the TO LET board) and other players' by area. A pin with
		 * `lot` (CITY-ALIVE §3.3, bindHomes) stands at that lot's door instead of its area's anchor; another player's is
		 * an icon pill there, under the lot pills' cap
		 */
		homes?: LotPin[];
		onhome?: (h: HomePin) => void;
		/** the place you are at (SIM-SPEC §1.7): your figure stands at its pin */
		at?: Place;
		/** a venue is open over the map (SIM-SPEC §9 rule 3): no render loop, no controls, the canvas hidden */
		paused?: boolean;
		/** real players per place now (the page's data.counts): a lot pill adds "👥 n" (CITY-ALIVE §7.3) */
		counts?: Record<string, number>;
		/** a tap on a landmark (Aso Rock, Tower Bridge, CN Tower): the page shows its info card (CITY-ALIVE §3.4) */
		onlandmark?: (name: string) => void;
		/**
		 * WORK-SPEC §2.15 (builder D): the running drive shift (drive.ts `driveShift(p, skew)`), or null. While set, your work
		 * vehicle drives its legs on the map, followed or not ("📍 you" over it)
		 */
		driving?: DriveShift | null;
		/** follow mode (contract CitySceneFollowProps): the trip camera frames your vehicle; a drag, pinch or wheel turns it off */
		follow?: boolean;
		onfollowchange?: (on: boolean) => void;
		/** the game's own reduced-motion setting (the OS's is read too): the drive becomes still stops (§8.2) */
		reduced?: boolean;
		/** the drive's sentences for the shift card's one live region (WorkOverlay `say(text, kind, id)`, §8.1) */
		onsay?: (text: string, kind: 'beat' | 'close', id: string) => void;
		/** a tap on a place: a venue, a lot (residential too: the page applies CITY-ALIVE §4), your figure (`at`) */
		onselect: (p: Place) => void;
	} = $props();


	type Mods = {
		THREE: typeof THREE_NS;
		GLTFLoader: typeof import('three/addons/loaders/GLTFLoader.js').GLTFLoader;
		MapControls: typeof import('three/addons/controls/MapControls.js').MapControls;
		RoundedBoxGeometry: typeof import('three/addons/geometries/RoundedBoxGeometry.js').RoundedBoxGeometry;
	};
	/** what the live scene exposes to the prop effects below */
	interface Ctl {
		requestRender: (labels?: boolean) => void;
		setCar: (c: CarLook | null) => void;
		setPlots: (p: { col: number; row: number; handle: string }[]) => void;
		setAds: (a: Record<string, Billboard | null>) => void;
		setJet: (j: string | null) => void;
		rebuildMe: (l: Partial<Look> | null, w: boolean, c: boolean) => void;
		focus: (key: string) => void;
		setPlayerAt: (key: string) => void;
		setPaused: (on: boolean) => void;
		trip: (trip: TripResult, o: TripOpts) => TripControl;
		/** the drive view (WORK-SPEC §2.15) */
		setDrive: (s: DriveShift | null) => void;
		setFollow: (on: boolean) => void;
		setReduced: (on: boolean) => void;
		driveStats: () => DriveStats | null;
		driveHook: () => RoutineHook | null;
	}

	let host: HTMLDivElement;
	/** the trip overlay (SIM-SPEC §1.8): the "📍 you" pill, Skip, the screen-reader line, the reduced-motion fade */
	let tripUi = $state<{ line: string; reduced: boolean; pill: boolean } | null>(null);
	/** following a drive (WORK-SPEC §2.15): the place pills step aside, as on a trip */
	let driveFollowing = $state(false);
	let pillEl = $state<HTMLElement | null>(null);
	/** skips the trip now playing (the Skip button) */
	let skipTrip: (() => void) | null = null;
	/** how far up the Skip button sits: clear of whatever the page lays over the map's bottom edge */
	let skipBottom = $state(26);
	let glHost: HTMLDivElement;
	let mods = $state.raw<Mods | null>(null);
	let ctl: Ctl | null = null;
	/** a lot's pill (CITY-ALIVE §7.3): icon only unless selected or yours; closed lots dim with "zZ"; players there */
	type LotTag = { icon: boolean; closed: boolean; n: number; aria: string };
	type Label = { key: Place; name: string; emoji: string; x: number; y: number; visible: boolean; me?: boolean; km?: number; dir?: number; home?: LotPin; lot?: LotTag };
	// replaced whole on every label pass, never mutated: raw (no deep proxies) keeps the pass and the DOM update cheap
	let labels = $state.raw<Label[]>([]);
	/** the screen-reader line for a selection made on the map (CITY-ALIVE §8) */
	let selLine = $state('');
	let ready = $state(false);
	/** how far the map credit sits above the bottom edge (px): clear of a bar drawn over the map */
	let osmLift = $state(0);
	let modelsIn = $state(false);
	let progress = $state({ done: 0, total: 0 });

	// what the scene currently shows, so the 90 s data refresh (new objects, same values) never rebuilds anything
	const sigCar = (c: CarLook | null) => (c ? `${c.model}|${c.tint}|${c.id ?? ''}` : '');
	const sigPlots = (p: { col: number; row: number; handle: string }[]) => p.map((x) => `${x.col},${x.row},${x.handle}`).join(';');
	const sigLook = (l: Partial<Look> | null, w: boolean, c: boolean) => `${JSON.stringify(l ?? null)}|${w}|${c}`;
	let applied = { car: '', plots: '', jet: '', look: '' };

	// Lagos Life's camera: perspective, fov 38, sitting 37.5 up and 26 back, tilted 56°.
	const CAM_OFFSET = { x: 3.75, y: 37.5, z: 26.25 };
	const FOV = 38;
	const TZ: Record<City, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
	/** the city's own clock, as a fractional hour */
	function localHour(c: City) {
		try {
			const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ[c], hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
			const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 12), m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
			return h + m / 60;
		} catch {
			return 12;
		}
	}

	onMount(() => {
		let gone = false;
		(async () => {
			const THREE = await import('three');
			const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
			const { MapControls } = await import('three/addons/controls/MapControls.js');
			const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js');
			if (!gone) mods = { THREE, GLTFLoader, MapControls, RoundedBoxGeometry };
		})();
		return () => {
			gone = true;
		};
	});

	/**
	 * The city as a plain value. The page passes `city={p.city}` off the player object, which is replaced after
	 * every form action; read directly, the prop would re-run the effects below (a full teardown and rebuild of
	 * the scene) each time. A derived only tells its readers when the value itself changes.
	 */
	const cityKey = $derived(city);
	// the city's real map (OpenStreetMap), fetched alongside three.js; a failed fetch can be retried
	let geo = $state.raw<CityMap | null>(null);
	let geoFailed = $state(false);
	let geoTry = $state(0);
	$effect(() => {
		const c = cityKey;
		const born = origin;
		void geoTry;
		let gone = false;
		geo = null;
		geoFailed = false;
		loadCityMap(c).then(
			(m) => {
				m = withHomeLabels(born, m);
				if (gone) return;
				// lay the city out a step per task, and only then build the scene (in a task of its own): short
				// pauses on a phone instead of one long freeze. The layout is kept, so coming back costs nothing.
				layoutForAsync(c, m, lotsOf(c)).then(
					() => setTimeout(() => { if (!gone) geo = m; }, 0),
					(e) => { if (!gone) { geoFailed = true; console.error('[japa] city layout failed', e); } }
				);
			},
			(e) => { if (!gone) { geoFailed = true; console.error('[japa] city map failed to load', e); } }
		);
		return () => { gone = true; };
	});
	// the whole scene belongs to one city: travelling tears it down and builds the new one
	$effect(() => {
		const m = mods, g = geo;
		if (!m || !g || g.city !== cityKey) return;
		return untrack(() => start(m, g.city, g));
	});
	$effect(() => {
		const s = sigCar(car);
		if (ctl && s !== applied.car) {
			applied.car = s;
			ctl.setCar(car);
		}
	});
	$effect(() => {
		const s = sigPlots(plots);
		if (ctl && s !== applied.plots) {
			applied.plots = s;
			ctl.setPlots(plots);
		}
	});
	$effect(() => {
		const j = jet ?? '';
		if (ctl && j !== applied.jet) {
			applied.jet = j;
			ctl.setJet(jet);
		}
	});
	$effect(() => {
		const a = ads;
		ctl?.setAds(a);
	});
	$effect(() => {
		const l = avatar, w = winter, c = coat;
		const s = sigLook(l, w, c);
		if (ctl && s !== applied.look) {
			applied.look = s;
			ctl.rebuildMe(l, w, c);
		}
	});
	// your figure stands where you are (a trip in progress puts it there itself when it ends)
	$effect(() => {
		const a = at;
		if (ctl) untrack(() => ctl?.setPlayerAt(a));
	});
	$effect(() => {
		const on = paused;
		untrack(() => ctl?.setPaused(on));
	});
	// the drive view (WORK-SPEC §2.15): a new shift lays out its drive; the 90 s data refresh (same shift) changes nothing
	const driveSig = $derived(driving ? `${driving.phase}|${driving.city}|${driving.job}|${driving.lvl}|${driving.handle}|${driving.startedAt}|${driving.endsAt}|${Math.round((driving.skew ?? 0) / 1000)}` : '');
	$effect(() => {
		const sig = driveSig;
		untrack(() => ctl?.setDrive(sig ? driving : null));
	});
	$effect(() => {
		const on = follow;
		untrack(() => ctl?.setFollow(on));
	});
	/** the follow prop as it is now (inside the scene, `follow` is the trip camera's own function) */
	const followProp = () => untrack(() => follow);
	$effect(() => {
		const on = reduced;
		untrack(() => ctl?.setReduced(on));
	});
	/** the drive's hook (contract RoutineHook, §2.18): the task controller holds the vehicle at the next stop; null with no drive */
	export function driveHook(): RoutineHook | null {
		return ctl?.driveHook() ?? null;
	}
	/** the drive's plan without the scene (WebGL off or lost, still loading): the card's Now line still says where you drive (§8.3) */
	let purePlan: { sig: string; plan: DrivePlan | null } = { sig: '', plan: null };
	/** the drive timeline (drive.ts), imported when a drive shift is on: the map's first load does not carry it (§10) */
	let driveMod: typeof import('#lib/game/drive.ts') | null = null;
	$effect(() => {
		if (!driveSig || driveMod) return;
		void import('#lib/game/drive.ts').then((m) => { driveMod = m; purePlan = { sig: '', plan: null }; }).catch(() => {});
	});
	/** the drive view's stats (contract DriveStats; e2e 12 and the §10 probes read `window.__city.drive()` in dev) */
	export function drive(): DriveStats {
		// the scene's drive when it has one loaded (job null: no drive runs, a trip took you); else the pure timeline
		const s = ctl?.driveStats();
		if (s) return s;
		const sh = untrack(() => driving);
		let now = '';
		if (sh && driveMod) {
			const sig = untrack(() => driveSig);
			if (purePlan.sig !== sig) purePlan = { sig, plan: driveMod.drivePlan(sh) };
			const pl = purePlan.plan;
			if (pl) now = driveMod.driveNow(pl, Math.max(0, Math.min(pl.len, ((sh.clock ? sh.clock() : Date.now() + (sh.skew ?? 0)) - sh.startedAt) / 1000)));
		}
		return { on: false, job: purePlan.plan?.key ?? null, lvl: purePlan.plan?.lvl ?? 0, leg: -1, legs: purePlan.plan?.legs.length ?? 0, routed: 0, routeMsMax: 0, pos: [0, 0], now, calls: 0, tris: 0 };
	}
	/**
	 * Plays a trip on the map (SIM-SPEC §1.8): the traveller along the real roads, the camera following, skippable.
	 * With no scene (WebGL off, still loading) `done` resolves with 'none' at once.
	 */
	export function playTrip(trip: TripResult, o: TripOpts = {}): TripControl {
		if (ctl) return ctl.trip(trip, o);
		return { done: Promise.resolve('none'), skip() {}, confirm() {}, refuse() {} };
	}

	// desktop: the sheet is a side panel, so bring the picked place out from under it (or onto the screen)
	$effect(() => {
		const k = selected;
		if (k) untrack(() => ctl?.focus(k));
	});
	$effect(() => {
		void selected;
		void hidden;
		void badges;
		void handle;
		void homes;
		void counts;
		ctl?.requestRender(true);
	});

	/**
	 * A drag or a wheel that starts on a place pill moves the map, as it would anywhere else: on a phone the middle
	 * of the view is often a pill. A tap still opens the place; past a few pixels the pointer is handed to the map's
	 * controls (a pointerdown on the canvas where it began, then they hold the pointer).
	 */
	let pillPress: { id: number; x: number; y: number; init: PointerEventInit } | null = null;
	const canvasEl = () => glHost?.querySelector('canvas') ?? null;
	function pillDown(e: PointerEvent) {
		e.stopPropagation();
		if (e.button !== 0) return;
		pillPress = { id: e.pointerId, x: e.clientX, y: e.clientY, init: { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, button: e.button, buttons: e.buttons, bubbles: true, cancelable: true } };
		window.addEventListener('pointermove', pillMove);
		window.addEventListener('pointerup', pillUp);
		window.addEventListener('pointercancel', pillUp);
	}
	function pillUp() {
		pillPress = null;
		window.removeEventListener('pointermove', pillMove);
		window.removeEventListener('pointerup', pillUp);
		window.removeEventListener('pointercancel', pillUp);
	}
	function pillMove(e: PointerEvent) {
		const p = pillPress;
		if (!p || e.pointerId !== p.id || Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
		pillUp();
		const c = canvasEl();
		if (!c) return;
		c.dispatchEvent(new PointerEvent('pointerdown', p.init));
		c.dispatchEvent(new PointerEvent('pointermove', { ...p.init, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, buttons: e.buttons }));
	}
	function pillWheel(e: WheelEvent) {
		const c = canvasEl();
		if (!c) return;
		e.preventDefault();
		c.dispatchEvent(new WheelEvent('wheel', { deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, bubbles: true, cancelable: true }));
	}

	function start(m: Mods, cityNow: City, map: CityMap) {
		const { THREE, GLTFLoader, MapControls, RoundedBoxGeometry } = m;
		let stopped = false;
		/** a venue is open over the map: nothing renders, the controls are off (SIM-SPEC §9 rule 3) */
		let pausedNow = untrack(() => paused);
		/** a trip is playing: its own loop draws every frame, the ambient one rests */
		let tripActive = false;
		/** the traveller and the heights above it to keep in sight (the vehicle, the pill): boards in the way fade */
		let tripAim: { pos: { x: number; y: number; z: number }; heights: number[] } | null = null;
		let isMobile = window.innerWidth < 720;
		let dpr = Math.min(window.devicePixelRatio || 1, 2);

		const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
		// reading every shader's log forces each compile to finish on the spot; only the dev build wants the errors
		renderer.debug.checkShaderErrors = dev;
		renderer.setPixelRatio(dpr);
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = THREE.PCFShadowMap;
		// shadows only change when the camera (and the sun that follows it) moves or a model arrives;
		// ambient frames (cars, bobbing people) reuse the last shadow map
		renderer.shadowMap.autoUpdate = false;
		let shadowDirty = true;
		const dirtyShadows = () => { shadowDirty = true; };
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		glHost.appendChild(renderer.domElement);

		// near plane at 1 (the camera never comes closer than 12, 8 on a trip): enough depth precision that thin
		// layers (water over the shore band, labels over roads) never z-fight when zoomed out
		const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
		const target = new THREE.Vector3(0, 0, 0);
		/**
		 * The sun (and its 80-unit shadow box) follows the camera target. Moving it means redrawing the shadow map,
		 * which on a pan costs as much again as the frame itself (every caster drawn twice), so while the camera
		 * moves the sun only catches up once the target is a good way off; when the camera comes to rest it is
		 * put back exactly. The light's direction never changes, so nothing but the box's edge moves meanwhile.
		 */
		const shadowAt = new THREE.Vector3(Infinity, 0, Infinity);
		let sun: THREE_NS.DirectionalLight | null = null;
		const followSun = (settled: boolean) => {
			if (!sun) return;
			const off = Math.hypot(target.x - shadowAt.x, target.z - shadowAt.z);
			if (off < (settled ? 0.05 : 9)) return;
			shadowAt.copy(target);
			sun.position.set(target.x + 16, 28, target.z + 12);
			sun.target.position.copy(target);
			sun.target.updateMatrixWorld();
			dirtyShadows();
		};
		const dolly = isMobile ? 1.05 : 0.95;

		progress = { done: 0, total: 0 };
		modelsIn = false;
		let labelsDirty = true;
		// render on demand (defined before the city is built: it asks for a frame as models arrive)
		let raf = 0;
		let renderFn = () => {};
		const requestRender = (labelsToo = false) => {
			if (labelsToo) labelsDirty = true;
			if (!raf && !stopped) raf = requestAnimationFrame(() => renderFn());
		};
		const built = buildCity(THREE, GLTFLoader, RoundedBoxGeometry, {
			city: cityNow, map, lots: lotsOf(cityNow), ads, plots, car, jet, avatar, winter, coat, isMobile, markPlayer: !!handle,
			hour: hour ?? localHour(cityNow),
			lazyCrowd: true,
			onProgress: (done, total) => { if (!stopped) progress = { done, total }; },
			requestRender: () => { dirtyShadows(); labelsDirty = true; requestRender(); }
		});
		applied = { car: sigCar(car), plots: sigPlots(plots), jet: jet ?? '', look: sigLook(avatar, winter, coat) };
		const { scene, pinHeights, movers, bobbers, layout } = built;
		sun = built.sun;
		built.ready().then(() => { if (!stopped) modelsIn = true; });
		if (dev) {
			// later, in a task of its own: the check isn't part of what opening the map costs
			setTimeout(() => {
				if (stopped) return;
				const issues = layoutIssues(layout, cityNow);
				if (issues.length) console.warn(`[japa] ${cityNow} layout has ${issues.length} problem(s):\n${issues.join('\n')}`);
			}, 2500);
		}
		renderer.setClearColor(built.seaColor);

		// your figure where you are (SIM-SPEC §1.7)
		const atStart = untrack(() => at);
		if (atStart && atStart !== 'home') built.setPlayerAt(atStart);
		const ps = layout.pins;
		const homeStart = ps.find((p) => p.key === 'home');
		// a player opens on themselves (standing beside the house, a little left of the middle so the house shows too)
		if (handle && built.playerSpot) target.set(built.playerSpot.x + 1.2, 0, built.playerSpot.z - 0.6);
		else if (homeStart) target.set(homeStart.x + 3, 0, homeStart.z - 2);
		else target.set(ps.reduce((a, p) => a + p.x, 0) / ps.length, 0, ps.reduce((a, p) => a + p.z, 0) / ps.length);

		// one pass (three draws a see-through two-sided material twice, back faces then front): the ring is one draw call
		const ringMat = new THREE.MeshBasicMaterial({ color: 0x22b573, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true });
		const ring = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.3, 32), ringMat);
		ring.rotation.x = -Math.PI / 2;
		// above the road surface (0.1) and the ground labels, so a road never cuts the ring
		ring.position.y = 0.14;
		ring.renderOrder = 2;
		ring.visible = false;
		scene.add(ring);

		// ---------- camera, labels, render on demand ----------
		let width = 1, height = 1;
		let posed = false;
		let clampReady = false;
		const updateCamera = () => {
			camera.aspect = width / height;
			if (!posed) {
				camera.position.set(target.x + CAM_OFFSET.x * dolly, CAM_OFFSET.y * dolly, target.z + CAM_OFFSET.z * dolly);
				camera.lookAt(target);
				posed = true;
			}
			camera.updateProjectionMatrix();
			followSun(true);
		};
		const resize = () => {
			dirtyShadows();
			labelsDirty = true;
			width = host.clientWidth || 1;
			height = host.clientHeight || 1;
			// moved to another screen, or zoomed: keep the canvas sharp
			const d = Math.min(window.devicePixelRatio || 1, 2);
			if (d !== dpr) {
				dpr = d;
				renderer.setPixelRatio(d);
			}
			const mob = window.innerWidth < 720;
			if (mob !== isMobile) {
				isMobile = mob;
				built.sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
				built.sun.shadow.map?.dispose();
				built.sun.shadow.map = null;
			}
			renderer.setSize(width, height, false);
			updateCamera();
			// a new shape of screen sees a different stretch of ground
			if (clampReady) { fitMaxDistance(); clampTarget(); target.copy(controls.target); }
			requestRender();
		};

		// labels: the pills that fit, highest priority first; none under the HUD, the cards or the screen edge
		const tmp = new THREE.Vector3();
		let frames = 0;
		const pillW = new Map<string, number>();
		let covered = new Set<string>();
		const PILL_H = 26;
		/** dev perf counters (CITY-ALIVE §7.5): the label pass (script) and the DOM update after it, picks */
		const perfStat = { labelN: 0, labelMs: 0, labelMax: 0, flushMs: 0, flushMax: 0, pickN: 0, pickMs: 0, pickMax: 0 };
		const labelTimes: number[] = [], pickTimes: number[] = [];
		const layoutLabels = () => {
			const t0 = dev ? performance.now() : 0;
			layoutLabelsNow();
			if (dev) {
				const t1 = performance.now();
				perfStat.labelN++;
				perfStat.labelMs += t1 - t0;
				perfStat.labelMax = Math.max(perfStat.labelMax, t1 - t0);
				labelTimes.push(Math.round((t1 - t0) * 100) / 100);
				// the pills' DOM update, done now instead of in the next microtask so it can be timed (dev only)
				flushSync();
				const ms = performance.now() - t1;
				perfStat.flushMs += ms;
				perfStat.flushMax = Math.max(perfStat.flushMax, ms);
			}
		};
		const notePick = (ms: number) => {
			perfStat.pickN++;
			perfStat.pickMs += ms;
			perfStat.pickMax = Math.max(perfStat.pickMax, ms);
			pickTimes.push(Math.round(ms * 1000) / 1000);
		};
		/**
		 * Lot pills (CITY-ALIVE §7.3): how many icon pills may show at this camera distance. At the default view (about 46,
		 * 48 on a phone) at most 6, zoomed in (34 or nearer) at most 10, zoomed out past 50 none: the buildings stay tappable.
		 */
		const lotCap = (d: number) => (d <= 34 ? 10 : d <= 50 ? 6 : 0);
		/** the lots near the camera target that may carry a pill (none residential: their homes have their own pins) */
		const LOT_NEAR = 12;
		/**
		 * The registry lots a pill can stand on, with what never changes worked out once (CITY-ALIVE §7.5: the label pass
		 * stays under 2 ms): name, emoji, category word, where the pill sits. What a pill says to a screen reader is kept
		 * until you move to another place (the distance) or the minute turns (lotOpen reads the city's clock through Intl,
		 * which is slow on a phone).
		 */
		type LotFacts = { id: string; iconKey: string; x: number; z: number; top: number; name: string; emoji: string; res: boolean; word: string; lot: Lot };
		let lotFacts: LotFacts[] | null = null;
		const lotFactsOf = new Map<string, LotFacts>();
		const lotList = (): LotFacts[] => {
			if (lotFacts) return lotFacts;
			const out: LotFacts[] = [];
			for (const f of built.lotIndex.values()) {
				const lot = f.id && isLotId(f.id) ? lotById(cityNow, f.id) : null;
				if (!lot) continue;
				const def = LOT_CATS[lot.cat];
				const fa = { id: lot.id, iconKey: `${lot.id}#i`, x: f.x, z: f.z, top: (built.placeInfo(lot.id)?.top ?? 1) + 0.35, name: lotName(lot), emoji: def.emoji, res: !!def.residential, word: def.label[cityNow].toLowerCase(), lot };
				out.push(fa);
				lotFactsOf.set(fa.id, fa);
			}
			return (lotFacts = out);
		};
		let ariaFrom = '', ariaMinute = -1;
		const ariaMemo = new Map<string, { aria: string; closed: boolean }>();
		/** what a lot pill says to a screen reader: "Divine Favour Pharmacy, pharmacy, 0.6 km, open" */
		const lotAria = (fa: LotFacts, now: number): { aria: string; closed: boolean } => {
			const minute = Math.floor(now / 60_000);
			if (ariaFrom !== built.playerAt || ariaMinute !== minute) {
				ariaFrom = built.playerAt;
				ariaMinute = minute;
				ariaMemo.clear();
			}
			let a = ariaMemo.get(fa.id);
			if (a) return a;
			const km = roadKm(cityNow, built.playerAt, fa.id).toFixed(1);
			// a home has no hours, and its name already says what it is ("Compound, Surulere")
			if (fa.res) a = { closed: false, aria: `${fa.name}, ${km} km` };
			else {
				const open = lotOpen(fa.lot, now);
				a = { closed: !open, aria: `${fa.name}, ${fa.word}, ${km} km, ${open ? 'open' : 'closed'}` };
			}
			ariaMemo.set(fa.id, a);
			return a;
		};
		// Object.is, not ===, in the per-pill code below: Svelte's dev build wraps every === in a component in a proxy
		// check, and this runs for every pill on every frame the camera moves (the budget is measured on the dev server)
		const is = Object.is;
		const sameLabel = (a: Label, b: Label) =>
			is(a.x, b.x) && is(a.y, b.y) && is(a.visible, b.visible) && is(a.name, b.name) && is(a.emoji, b.emoji) && is(a.me, b.me) && is(a.home, b.home) && is(a.km, b.km) && is(a.dir, b.dir) &&
			(is(a.lot, b.lot) || (!!a.lot && !!b.lot && is(a.lot.icon, b.lot.icon) && is(a.lot.closed, b.lot.closed) && is(a.lot.n, b.lot.n) && is(a.lot.aria, b.lot.aria)));
		/** a pill that may show, with how it ranks (lower first), its width, the gap it keeps, and whether the lot cap counts it */
		type Cand = { l: Label; pri: number; w: number; gap: number; capped: boolean };
		const byPri = (a: Cand, b: Cand) => a.pri - b.pri;
		const band = (l: Label) => Math.round(l.y / 40);
		const readingOrder = (a: Label, b: Label) => band(a) - band(b) || a.x - b.x;
		/** where a house pin stands (its lot, or a spot round its area's anchor), worked out once per pin */
		type HomeSpot = { key: string; iconKey: string; x: number; z: number; y: number; bound: boolean };
		const homeSpots = new WeakMap<LotPin, HomeSpot | null>();
		const homeSpot = (hp: LotPin): HomeSpot | null => {
			let hs = homeSpots.get(hp);
			if (hs !== undefined) return hs;
			const f = hp.lot ? built.lotIndex.get(hp.lot) : undefined;
			const key = `home:${hp.key}`;
			if (f && hp.lot) hs = { key, iconKey: `${key}#i`, x: f.x, z: f.z, y: (built.placeInfo(hp.lot)?.top ?? 1) + 0.35, bound: true };
			else {
				const a = map.areas?.[hp.area];
				hs = null;
				if (a) {
					const hsh = [...hp.key].reduce((x, ch) => (Math.imul(x, 31) + ch.charCodeAt(0)) | 0, 7);
					const ang = ((hsh >>> 0) % 360) * (Math.PI / 180);
					const r = hp.mine ? 4 : 0;
					const w = toWorld(a.x + Math.cos(ang) * r + (hp.mine ? 0 : 7), a.y + Math.sin(ang) * r);
					hs = { key, iconKey: `${key}#i`, x: w.x, z: w.z, y: 1.4, bound: false };
				}
			}
			homeSpots.set(hp, hs);
			return hs;
		};
		const layoutLabelsNow = () => {
			labelsDirty = false;
			// the props, read once a pass (each read is a signal read, and the pass runs on every frame the camera moves)
			const selNow = selected, badgesNow = badges, countsNow = counts, handleNow = handle, homesNow = homes;
			const hiddenNow = new Set(hidden);
			const cands: Cand[] = [];
			const add = (l: Label, pri: number, w: number, gap = 6, capped = false) => cands.push({ l, pri, w, gap, capped });
			const prev = new Map<string, Label>();
			for (const l of labels) prev.set(l.key, l);
			/**
			 * pills that cannot show this pass (too far from the camera's target): kept as they were, not projected; a new one
			 * waits hidden where the last pass left it
			 */
			const idle: Label[] = [];
			const idleAs = (l: Label) => {
				const o = prev.get(l.key);
				l.visible = false;
				l.x = o?.x ?? 0;
				l.y = o?.y ?? 0;
				idle.push(o && sameLabel(l, o) ? o : l);
			};
			const project = (x: number, y: number, z: number) => {
				tmp.set(x, y, z).project(camera);
				return { x: ((tmp.x + 1) / 2) * width, y: ((1 - tmp.y) / 2) * height, front: tmp.z < 1 };
			};
			const tx = target.x, tz = target.z;
			const spot = built.playerSpot;
			// you stand beside your home: its pill is yours ("Home · YOU", first after the selected place), so the
			// two never fight for the same spot and a new player always finds themselves; at a lot, the lot's pill is
			const meKey = built.playerAt;
			// out on a drive (WORK-SPEC §2.15) the vehicle's own pill says "you", not the base's
			const homeIsMe = !dv?.away && !!(spot && handleNow && !hiddenNow.has(meKey) && layout.pins.some((p) => is(p.key, meKey)));
			const lotIsMe = !dv?.away && !!(spot && handleNow && built.lotIndex.has(meKey) && isLotId(meKey));
			for (const p of layout.pins) {
				if (hiddenNow.has(p.key)) continue;
				// only label what is near the camera target
				const dist = Math.hypot(p.x - tx, p.z - tz);
				const mine = homeIsMe && is(p.key, meKey);
				if (dist >= 26 && !mine) {
					// far and hidden last pass too: the same pill, untouched
					const o = prev.get(p.key);
					if (o && !o.visible && !o.me) { idle.push(o); continue; }
				}
				const shown = placeTitle(origin, p.key, p.name);
				const l: Label = { key: p.key, name: shown, emoji: p.emoji, x: 0, y: 0, visible: true };
				if (p.km) { l.km = p.km; l.dir = p.dir ?? 0; }
				if (mine) l.me = true;
				if (dist >= 26 && !mine) { idleAs(l); continue; }
				const h = p.billboard ? 1.9 + 2.6 : (pinHeights.get(p.key) ?? p.h);
				const s = project(p.x, h + 0.6, p.z);
				l.x = s.x;
				l.y = s.y;
				l.visible = s.front;
				add(l, is(p.key, selNow) ? 0 : mine ? 0.5 : badgesNow[p.key] ? 1 : 3 + dist / 100, pillW.get(p.key) ?? shown.length * 6.6 + 38 + (p.km ? 52 : 0) + (mine ? 34 : 0));
			}
			const now = Date.now();
			const dCam = camera.position.distanceTo(target);
			// house pins (PROPERTY-SPEC §5.2) at their area's anchor: yours just after the badges, other players' after the
			// places (they never push a place's pill off the map); each house a little apart, by its key. A pin bound to a
			// lot (CITY-ALIVE §3.3) stands on it: yours as ever, another player's an icon under the lot pills' cap
			const bound = new Set<string>();
			for (const hp of homesNow) {
				const hs = homeSpot(hp);
				if (!hs) continue;
				if (hs.bound) bound.add(hp.lot!);
				const dist = Math.hypot(hs.x - tx, hs.z - tz);
				const sel = !!hp.lot && is(hp.lot, selNow);
				const icon = !hp.mine && hs.bound && !sel;
				const far = !hp.mine && !sel && dist >= (icon ? LOT_NEAR : 24);
				if (far) {
					// far and hidden last pass too (most other players' houses): the same pill, untouched
					const o = prev.get(hs.key);
					if (o && !o.visible && is(o.home, hp) && is(!!o.lot, icon)) { idle.push(o); continue; }
				}
				const name = hp.name;
				const l: Label = { key: hs.key, name, emoji: hp.mine ? '🏠' : hs.bound ? '🚪' : '🏘️', x: 0, y: 0, visible: true, home: hp };
				if (icon) l.lot = { icon: true, closed: false, n: 0, aria: name };
				// yours show wherever they are on screen; other players' only near the camera's target
				if (far) { idleAs(l); continue; }
				const sp = project(hs.x, hs.y, hs.z);
				l.x = sp.x;
				l.y = sp.y;
				l.visible = sp.front;
				const pri = sel ? 0 : hp.mine ? 1.5 : (icon ? 5 : 4) + dist / 100;
				if (icon) add(l, pri, pillW.get(hs.iconKey) ?? 28, 9, true);
				else add(l, pri, pillW.get(hs.key) ?? name.length * 6.6 + 38 + (hp.sign ? 92 : 0) + (hp.toLet ? 52 : 0));
			}
			// the lots' icon pills (CITY-ALIVE §7.3), nearest first, after the venues and the homes; the selected lot and the
			// one you stand at carry their full name. A player's map only: the landing page shows the places alone.
			if (handleNow) {
				const pushLot = (fa: LotFacts, sel: boolean, mine: boolean, dist: number) => {
					const info = lotAria(fa, now);
					const sp = project(fa.x, fa.top, fa.z);
					const n = Math.max(0, (countsNow[fa.id] ?? 0) - (mine ? 1 : 0));
					const icon = !sel && !mine;
					const aria = n ? `${info.aria}, ${n} ${n > 1 ? 'players' : 'player'} here` : info.aria;
					const l: Label = { key: fa.id, name: fa.name, emoji: mine && !sel ? '📍' : fa.emoji, x: sp.x, y: sp.y, visible: sp.front, lot: { icon, closed: info.closed, n, aria } };
					if (mine) l.me = true;
					if (icon) add(l, 5 + dist / 100, pillW.get(fa.iconKey) ?? 28 + (n ? 30 : 0) + (info.closed ? 16 : 0), 9, true);
					else add(l, sel ? 0 : 0.5, pillW.get(fa.id) ?? fa.name.length * 6.6 + 38 + (mine ? 34 : 0));
				};
				// the selected lot and the one you stand at, wherever they are; then the shops near the camera's target
				// (homes have their own pins), a cheap square test first
				const all = lotList();
				const selLot = selNow ? lotFactsOf.get(selNow) : undefined;
				const myLot = lotIsMe ? lotFactsOf.get(meKey) : undefined;
				if (selLot && !bound.has(selLot.id)) pushLot(selLot, true, is(selLot, myLot), Math.hypot(selLot.x - tx, selLot.z - tz));
				if (myLot && !is(myLot, selLot) && !bound.has(myLot.id)) pushLot(myLot, false, true, Math.hypot(myLot.x - tx, myLot.z - tz));
				for (const fa of all) {
					if (fa.res) continue;
					const dx = fa.x - tx, dz = fa.z - tz;
					if (dx >= LOT_NEAR || dx <= -LOT_NEAR || dz >= LOT_NEAR || dz <= -LOT_NEAR) continue;
					const dist = Math.hypot(dx, dz);
					if (dist < LOT_NEAR && !is(fa, selLot) && !is(fa, myLot) && !bound.has(fa.id)) pushLot(fa, false, false, dist);
				}
			}
			// your own tag, when there is no home or lot pill to carry it (logged-out visitors on the landing map have no "you")
			if (spot && handleNow && !homeIsMe && !lotIsMe && !dv?.away) {
				const s = project(spot.x, built.figureH + 0.25, spot.z);
				const name = `@${handleNow}`;
				add({ key: '__me', name, emoji: '📍', x: s.x, y: s.y, visible: s.front, me: true }, 2, pillW.get('__me') ?? name.length * 6 + 34);
			}
			const taken: number[] = [];
			const cap = lotCap(dCam);
			let capped = 0;
			for (const c of cands.slice().sort(byPri)) {
				const l = c.l;
				if (!l.visible) continue;
				if (c.capped && capped >= cap) { l.visible = false; continue; }
				// the selected place's pill always shows (CITY-ALIVE §7.2): pulled in from the screen's edge when its building
				// stands near it
				if (c.pri < 0.25 && l.x > -40 && l.x < width + 40 && l.y > -60 && l.y < height + 20) {
					l.x = Math.max(c.w / 2 + 4, Math.min(width - c.w / 2 - 4, l.x));
					l.y = Math.max(PILL_H + 4, Math.min(height - 4, l.y));
				}
				const x0 = l.x - c.w / 2, y0 = l.y - PILL_H, x1 = l.x + c.w / 2, y1 = l.y;
				// the whole pill on screen, not just its anchor
				if (x0 < 4 || x1 > width - 4 || y0 < 4 || y1 > height - 4 || covered.has(l.key)) { l.visible = false; continue; }
				// pills keep 6px apart so each one's enlarged tap zone (::after, 6px; an icon pill's 9px) never lands on a
				// neighbour's face
				const g = c.gap;
				let clash = false;
				for (let i = 0; i < taken.length; i += 4) {
					if (x0 < taken[i + 2] + g && x1 > taken[i] - g && y0 < taken[i + 3] + g && y1 > taken[i + 1] - g) { clash = true; break; }
				}
				if (clash) { l.visible = false; continue; }
				taken.push(x0, y0, x1, y1);
				if (c.capped) capped++;
			}
			// a pill out of sight keeps where it was (no DOM write for it while the map pans), and a pill that did not
			// change keeps its old object, so the DOM update skips it. The ones on screen go first, in reading order (left
			// to right, top to bottom), so Tab walks them the way the eye does (CITY-ALIVE §8); the hidden ones after them in
			// a steady order (no DOM moves for them)
			const shown: Label[] = [], out: Label[] = [];
			for (const c of cands) {
				const l = c.l, o = prev.get(l.key);
				if (o && !l.visible && !o.visible) { l.x = o.x; l.y = o.y; }
				const k = o && sameLabel(l, o) ? o : l;
				if (k.visible) shown.push(k);
				else out.push(k);
			}
			shown.sort(readingOrder);
			labels = shown.concat(out, idle);
		};
		/** which pills sit under something drawn over the map (HUD, cards, sheets): hit-test a few points of each */
		const hitTest = () => {
			const box = host.getBoundingClientRect();
			for (const el of host.querySelectorAll<HTMLElement>('.pill[data-key]')) {
				// a lot's icon pill and its full-name pill (selected, yours) are two widths
				if (el.offsetWidth) pillW.set(el.dataset.key! + (el.classList.contains('lotpill') ? '#i' : ''), el.offsetWidth);
			}
			const next = new Set<string>();
			for (const l of labels) {
				const w = pillW.get(l.lot?.icon ? `${l.key}#i` : l.key) ?? (l.lot?.icon ? 28 : 80);
				// six points: both ends and the middle, near the top and the bottom edge of the pill
				hit: for (const y of [l.y - PILL_H + 5, l.y - 5]) {
					for (const x of [l.x - w / 2 + 6, l.x, l.x + w / 2 - 6]) {
						const top = document.elementFromPoint(box.left + x, box.top + y);
						// under something drawn over the map, or under the map's own credit line
						if (top && (!host.contains(top) || top.closest('.osm'))) { next.add(l.key); break hit; }
					}
				}
			}
			const same = next.size === covered.size && [...next].every((k) => covered.has(k));
			covered = next;
			if (!same) { labelsDirty = true; requestRender(); }
		};
		let lastHit = 0;

		// shaders compile in the background (KHR_parallel_shader_compile where there is one) before the first frame
		let compiled = false;
		renderer.compileAsync(scene, camera).catch(() => {}).finally(() => {
			compiled = true;
			if (stopped) return;
			requestRender(true);
			// the crowds come a moment later, in a task of their own
			setTimeout(() => {
				if (stopped) return;
				built.addCrowd();
				dirtyShadows();
				requestRender(true);
			}, 80);
			// the tap boxes and the lot pills' facts in an idle moment of their own: the first tap is a pick, not a build
			setTimeout(() => {
				if (stopped) return;
				built.warmPick();
				if (handle) lotList();
			}, 400);
		});
		const render = () => {
			raf = 0;
			if (stopped || !compiled || pausedNow) return;
			// one ring under whatever is selected (CITY-ALIVE §7.2): a venue's as before, a lot's sized to it; a slow pulse
			// on the frames the map draws anyway (none under reduced motion)
			const sel = selected ? built.placeInfo(selected) : null;
			ring.visible = !!sel;
			if (sel) {
				ring.position.set(sel.x, 0.14, sel.z);
				const k = sel.ring / 2.1;
				const pulse = calm?.matches ? 0 : Math.sin(performance.now() / 260);
				ring.scale.setScalar(k * (1 + 0.04 * pulse));
				ringMat.opacity = 0.8 + 0.1 * pulse;
			}
			lastShadowFrame = shadowDirty;
			if (shadowDirty) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
			// a billboard between the camera and your figure (or the traveller and its pill, on a trip) turns see-through
			if (handle) built.revealPlayer(camera, tripAim?.pos ?? null, tripAim?.heights);
			renderer.render(scene, camera);
			frames++;
			// the drive's "📍 you" and bubble go where the vehicle is now drawn (a pan of the map moves them too)
			dv?.placeUi();
			// (following a drive the pills are hidden, as on a trip: they are laid out again when following stops)
			if (labelsDirty && !driveFollowing) layoutLabels();
		};
		renderFn = render;

		// ambient life (cars drive, people bob) at ~30 fps on the display's own clock; paused while the
		// tab is hidden, the map is scrolled away, or something covers it (a sheet, the phone)
		let onScreen = true, hiddenUnder = false;
		const io = new IntersectionObserver((es) => { onScreen = es.some((e) => e.isIntersecting); });
		io.observe(host);
		const coverCheck = () => {
			const b = host.getBoundingClientRect();
			if (b.width < 2 || b.height < 2) { hiddenUnder = true; return; }
			const pts = [[0.5, 0.5], [0.2, 0.25], [0.8, 0.25], [0.2, 0.8], [0.8, 0.8]];
			hiddenUnder = pts.every(([fx, fy]) => {
				const e = document.elementFromPoint(b.left + b.width * fx, b.top + b.height * fy);
				return !e || !host.contains(e);
			});
		};
		// paid boards count a view only once one has really been on screen (the server dedupes per viewer per hour)
		const boardSpot = new THREE.Vector3();
		const adCheck = () => {
			if (document.hidden || !onScreen || hiddenUnder || !modelsIn) return;
			for (const b of layout.billboards) {
				const id = b.slot ? ads[b.slot]?.id : undefined;
				if (!id) continue;
				boardSpot.set(b.x, 1.9 + b.h / 2, b.z).project(camera);
				if (boardSpot.z < 1 && Math.abs(boardSpot.x) < 0.9 && Math.abs(boardSpot.y) < 0.9) adSeen(id);
			}
		};
		const creditCheck = () => {
			const b = host.getBoundingClientRect();
			let lift = 0;
			// the credit's whole box (about 15px tall), not one line through it: a chip over its top half hid it too
			for (const x of [b.right - 12, b.right - 70, b.right - 140, b.right - 200]) {
				for (const dy of [5, 10, 17]) {
					const stack = document.elementsFromPoint(x, b.bottom - dy);
					const mine = stack.findIndex((e) => host.contains(e));
					const cover = (mine < 0 ? stack : stack.slice(0, mine)).find((e) => !host.contains(e) && e !== document.documentElement && e !== document.body);
					if (cover) lift = Math.max(lift, b.bottom - cover.getBoundingClientRect().top + 4);
				}
			}
			lift = Math.min(Math.round(lift), Math.round(b.height * 0.6));
			if (lift !== osmLift) osmLift = lift;
		};
		const coverTimer = window.setInterval(() => {
			coverCheck();
			creditCheck();
			adCheck();
			dv?.band();
			// belt and braces for the density watcher below: not every browser fires it
			if (Math.min(window.devicePixelRatio || 1, 2) !== dpr) resize();
			const now = performance.now();
			if (now - lastHit > 450) { lastHit = now; hitTest(); }
		}, 500);
		let ambient = 0, ambientTimer = 0, last = performance.now(), lastFrame = 0, prevTick = 0, gap = 16, drew = false;
		/** the drive's frame clock (dev: the §10 drive row's "≤ 8 ms script" is measured on frames that drove) */
		let driveLast = 0;
		let lastShadowFrame = false;
		// "reduce motion": the city stands still (cars parked, nobody bobbing); panning still works
		const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
		/**
		 * How often the ambient life moves (ms per frame). 30 fps on a desktop; 20 on a phone and behind the landing
		 * page's card; 10 once nobody has touched the map for 20 s; asleep (the last frame stays up) after 90 s,
		 * until a touch, a wheel or a key on the map wakes it. A slow GPU (old phone, software GL) gets fewer still.
		 * Between frames the loop waits on a timer, not on every display refresh.
		 */
		let lastInput = performance.now();
		const frameMs = () => {
			const idle = performance.now() - lastInput;
			// a drive shift on the map (WORK-SPEC §2.15, §10): 30 fps following (20 on the low tier), never asleep while it drives
			if (dv?.active && !dv.still) {
				let ms = dv.following ? dv.followMs : idle > 20_000 ? 100 : isMobile || !handle ? 50 : 33;
				if (gap > 24) ms = Math.max(ms, Math.min(250, gap * 3));
				return ms;
			}
			if (idle > 90_000) return Infinity;
			let ms = idle > 20_000 ? 100 : isMobile || !handle ? 50 : 33;
			if (gap > 24) ms = Math.max(ms, Math.min(250, gap * 3));
			return ms;
		};
		const nextAmbient = () => {
			ambientTimer = 0;
			if (!stopped && !ambient) ambient = requestAnimationFrame(ambientTick);
		};
		const ambientTick = (now: number) => {
			ambient = 0;
			if (stopped) return;
			// how long the frame after a draw took to come back: a slow GPU (old phone, software GL) gets fewer frames
			if (drew) gap = gap * 0.8 + Math.min(500, now - prevTick) * 0.2;
			prevTick = now;
			drew = false;
			const every = frameMs();
			if (document.hidden || !onScreen || hiddenUnder || calm?.matches || every === Infinity || pausedNow || tripActive) {
				last = now;
				ambientTimer = window.setTimeout(nextAmbient, 400);
				return;
			}
			const wait = every - (now - lastFrame) - 2;
			if (wait > 0) {
				// wake a little early: the frame itself waits for the display's next refresh
				ambientTimer = window.setTimeout(nextAmbient, Math.max(0, wait - 8));
				return;
			}
			lastFrame = now;
			drew = true;
			const f0 = performance.now();
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			driveCars(movers, dt);
			const tt = now / 1000;
			// a 5 % bob, whatever the figure's size
			for (const b of bobbers) b.obj.position.y = b.base + Math.max(0, Math.sin(tt * 2.2 + b.phase)) * 0.06 * b.obj.scale.y;
			// the drive view: the vehicle on its leg, the camera when following (WORK-SPEC §2.15)
			const d0 = performance.now();
			const drove = dv?.step(now, Math.min(250, now - (driveLast || now))) ?? false;
			driveLast = now;
			const d1 = performance.now();
			if (raf) { cancelAnimationFrame(raf); raf = 0; }
			render();
			if (drove && dev) dv?.devFrame(d1 - d0, performance.now() - f0, { calls: renderer.info.render.calls, programs: renderer.info.programs?.length ?? 0, faded: built.boardsFaded(), shadow: lastShadowFrame });
			// straight on to the next refresh, to time this frame (see gap)
			ambient = requestAnimationFrame(ambientTick);
		};
		const wake = () => {
			const asleep = performance.now() - lastInput > 20_000;
			lastInput = performance.now();
			if (asleep && ambientTimer) { clearTimeout(ambientTimer); nextAmbient(); }
		};
		for (const ev of ['pointerdown', 'wheel', 'keydown'] as const) host.addEventListener(ev, wake, { capture: true, passive: true });
		ambient = requestAnimationFrame(ambientTick);

		// the light follows the city's clock
		const clock = window.setInterval(() => {
			built.setTime(hour ?? localHour(cityNow));
			renderer.setClearColor(built.seaColor);
		}, 60_000);

		// pan & zoom: MapControls, like Lagos Life (one finger pans, two fingers dolly, no rotate)
		const controls = new MapControls(camera, renderer.domElement);
		// the canvas is in the page now: remember where the controls hung their key listeners
		const disposeControls = controlsDisposer(controls);
		controls.target.copy(target);
		controls.enableRotate = false;
		controls.enableDamping = true;
		controls.dampingFactor = 0.1;
		controls.screenSpacePanning = false;
		controls.zoomToCursor = true;
		// close enough to see a 1.75 m person beside a house (C2: true scale), far enough for the ground's detail
		controls.minDistance = 12;
		controls.maxDistance = 90;
		controls.minPolarAngle = controls.maxPolarAngle = Math.atan2(Math.hypot(CAM_OFFSET.x, CAM_OFFSET.z), CAM_OFFSET.y);
		renderer.domElement.style.touchAction = 'none';
		let animating = 0;
		// keep the view on the map: the ground the screen's edges and corners look at may run past the slab by a unit,
		// never more (fitMaxDistance keeps the camera from pulling back so far that the slab fits inside the screen;
		// if it ever does, the slab stays centred)
		const ray = new THREE.Raycaster(), ground0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitV = new THREE.Vector3(), ndcV = new THREE.Vector2();
		const SEA = { side: 1, far: 1, near: 1 };
		/**
		 * Following a drive (drive3d.ts): the part of the map nothing covers, px from the map's top. The clamp then keeps THAT part
		 * on the map instead of the whole screen, so the vehicle can stand at the map's north and south edges in the band
		 * between the shift card and the task panel, and the map's edge shows under them (gate, 14 Oct: keke seed 1, 42 of 180
		 * samples outside the band). null: the whole screen, as always.
		 */
		let clampBand: { top: number; bottom: number } | null = null;
		/** the band as NDC y of its top and bottom, less a margin where something covers (room for the pill over the vehicle) */
		const bandNdc = (): { t: number; b: number } => {
			const cb = clampBand;
			if (!cb || height < 2) return { t: 1, b: -1 };
			const span = cb.bottom - cb.top;
			if (span < 60) return { t: 1, b: -1 };
			const mt = Math.min(64, span * 0.3) * Math.min(1, Math.max(0, cb.top) / 40);
			const mb = Math.min(44, span * 0.2) * Math.min(1, Math.max(0, height - cb.bottom) / 40);
			return { t: 1 - (2 * (Math.max(0, cb.top) + mt)) / height, b: 1 - (2 * (Math.min(height, cb.bottom) - mb)) / height };
		};
		/** where the screen's edges meet the ground, relative to the camera target (`banded`: the clamp's own, the free band only) */
		const footprint = (banded = false) => {
			camera.updateMatrixWorld();
			const band = banded ? bandNdc() : { t: 1, b: -1 };
			const mid = (band.t + band.b) / 2;
			const at = (nx: number, ny: number) => {
				ndcV.set(nx, ny);
				ray.setFromCamera(ndcV, camera);
				return ray.ray.intersectPlane(ground0, hitV) ? { x: hitV.x - controls.target.x, z: hitV.z - controls.target.z } : null;
			};
			// the corners too: the far edge of a tilted view is its widest, and the camera looks a little across the map
			// (it sits 8° off north), so a far corner reaches past the top edge's middle; a corner of the map showed there
			const pts = [at(-1, mid), at(1, mid), at(0, band.t), at(0, band.b), at(-1, band.t), at(1, band.t), at(-1, band.b), at(1, band.b)].filter((p) => p !== null);
			if (pts.length < 8) return { minX: -20, maxX: 20, minZ: -25, maxZ: 15 };
			return { minX: Math.min(...pts.map((p) => p.x)), maxX: Math.max(...pts.map((p) => p.x)), minZ: Math.min(...pts.map((p) => p.z)), maxZ: Math.max(...pts.map((p) => p.z)) };
		};
		/**
		 * The farthest the camera may pull back: the whole screen still on the map and its strip of sea, so the slab's
		 * edge and the haze beyond it never show. The ground the screen covers grows in step with the distance.
		 */
		const fitMaxDistance = () => {
			const d0 = camera.position.distanceTo(controls.target);
			const f = footprint();
			const k = Math.min((2 * SLAB.x + 2 * SEA.side) / Math.max(1, f.maxX - f.minX), (2 * SLAB.z + SEA.far + SEA.near) / Math.max(1, f.maxZ - f.minZ));
			controls.maxDistance = Math.max(controls.minDistance + 6, Math.min(90, d0 * k));
			if (d0 > controls.maxDistance + 0.01) controls.update();
		};
		const clampPoint = (x: number, z: number) => {
			const f = footprint(true);
			const x0 = -SLAB.x - SEA.side - f.minX, x1 = SLAB.x + SEA.side - f.maxX;
			const z0 = -SLAB.z - SEA.far - f.minZ, z1 = SLAB.z + SEA.near - f.maxZ;
			return { x: x0 > x1 ? (x0 + x1) / 2 : Math.max(x0, Math.min(x1, x)), z: z0 > z1 ? (z0 + z1) / 2 : Math.max(z0, Math.min(z1, z)) };
		};
		const clampTarget = () => {
			const t = controls.target;
			const c = clampPoint(t.x, t.z);
			if (Math.abs(c.x - t.x) > 1e-4 || Math.abs(c.z - t.z) > 1e-4) {
				camera.position.x += c.x - t.x;
				camera.position.z += c.z - t.z;
				t.x = c.x;
				t.z = c.z;
			}
			t.y = 0;
		};
		const tick = () => {
			animating = 0;
			if (controls.update()) {
				clampTarget();
				target.copy(controls.target);
				followSun(false);
				requestRender(true);
				animating = requestAnimationFrame(tick);
			} else {
				// at rest: the shadows catch up with wherever the camera stopped
				followSun(true);
				requestRender();
			}
		};
		let detail = true;
		controls.addEventListener('change', () => {
			clampTarget();
			target.copy(controls.target);
			followSun(false);
			// zoomed well out, the lane dashes and sleepers go (they only add noise at that size)
			const far = camera.position.distanceTo(controls.target) > 68;
			if (far === detail) { detail = !far; built.setDetail(detail); }
			requestRender(true);
		});
		controls.addEventListener('start', () => {
			if (!animating) animating = requestAnimationFrame(tick);
		});
		controls.addEventListener('end', () => {
			if (!animating) animating = requestAnimationFrame(tick);
			// once the camera settles, re-check what the overlays cover
			setTimeout(() => { if (!stopped) { lastHit = performance.now(); hitTest(); } }, 350);
		});
		const onWheel = () => {
			if (!animating) animating = requestAnimationFrame(tick);
		};
		renderer.domElement.addEventListener('wheel', onWheel, { passive: true });
		/**
		 * A tap on the map (CITY-ALIVE §7.1): a press that moves less than 8 px is a tap, quick or held (a still press over
		 * half a second counts too: motor accessibility); more is a pan or a pinch and picks nothing. The building under
		 * it (or within the pad: 14 CSS px at its depth) is selected: a venue's part, a lot, your figure; a landmark shows
		 * its card. The page decides what a selection opens (§4).
		 */
		let tapAt: { id: number; x: number; y: number; moved: number } | null = null;
		let pointersDown = 0;
		const TAP = { slop: 8, padPx: 14 };
		const onTapDown = (e: PointerEvent) => {
			pointersDown++;
			tapAt = pointersDown === 1 && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 } : null;
		};
		const onTapMove = (e: PointerEvent) => {
			const d = tapAt;
			if (d && d.id === e.pointerId) d.moved = Math.max(d.moved, Math.hypot(e.clientX - d.x, e.clientY - d.y));
		};
		/** what a tap at client (x, y) lands on, and the pick's script time */
		const pickAtClient = (x: number, y: number) => {
			const box = renderer.domElement.getBoundingClientRect();
			ndcV.set(((x - box.left) / box.width) * 2 - 1, -((y - box.top) / box.height) * 2 + 1);
			ray.setFromCamera(ndcV, camera);
			// the pad in world units per unit of depth: 14 CSS px of a view `height` px tall
			const padK = ((2 * Math.tan((FOV * Math.PI) / 360)) / Math.max(1, box.height)) * TAP.padPx;
			const t0 = performance.now();
			const hit = built.pick(ray.ray, padK);
			return { hit, ms: performance.now() - t0 };
		};
		const onTapUp = (e: PointerEvent) => {
			pointersDown = Math.max(0, pointersDown - 1);
			const d = tapAt;
			tapAt = null;
			if (!d || d.id !== e.pointerId || tripActive || pausedNow || stopped) return;
			if (Math.max(d.moved, Math.hypot(e.clientX - d.x, e.clientY - d.y)) >= TAP.slop) return;
			const { hit, ms } = pickAtClient(e.clientX, e.clientY);
			if (dev) notePick(ms);
			if (!hit) return;
			if (hit.kind === 'landmark') {
				onlandmark?.(hit.name);
				return;
			}
			if (hit.kind !== 'place') return;
			const key = hit.id;
			// the generator's blocks (a city with no registry: dev only) are not lots
			if (hidden.includes(key) || key.startsWith('f-')) return;
			// a short buzz on Android when motion is welcome (CITY-ALIVE §7.2)
			if (!calm?.matches) navigator.vibrate?.(8);
			const t0 = dev ? performance.now() : 0;
			selLine = selectedLine(key);
			const t1 = dev ? performance.now() : 0;
			onselect(key);
			// dev: the map's own part of tap -> card (the pick, the live line) and the page's handler run in this task
			if (dev) lastTap = { pickMs: Math.round(ms * 1000) / 1000, lineMs: Math.round((t1 - t0) * 1000) / 1000, onselectMs: Math.round((performance.now() - t1) * 1000) / 1000 };
		};
		let lastTap: { pickMs: number; lineMs: number; onselectMs: number } | null = null;
		/** "Selected Divine Favour Pharmacy. Pharmacy, 0.6 km, open." (CITY-ALIVE §8) */
		const selectedLine = (key: string): string => {
			if (isLotId(key)) {
				const lot = lotById(cityNow, key);
				if (!lot) return '';
				const def = LOT_CATS[lot.cat];
				const km = `${roadKm(cityNow, built.playerAt, key).toFixed(1)} km`;
				if (def.residential) return `Selected ${lotName(lot)}. ${km}.`;
				const fa = lotFactsOf.get(key);
				const closed = fa ? lotAria(fa, Date.now()).closed : !lotOpen(lot, Date.now());
				return `Selected ${lotName(lot)}. ${def.label[cityNow]}, ${km}, ${closed ? 'closed' : 'open'}.`;
			}
			const pin = layout.pins.find((p) => p.key === key);
			return pin ? `Selected ${placeTitle(origin, pin.key, pin.name)}.` : '';
		};
		const onTapCancel = () => {
			pointersDown = 0;
			tapAt = null;
		};
		renderer.domElement.addEventListener('pointerdown', onTapDown);
		renderer.domElement.addEventListener('pointermove', onTapMove);
		renderer.domElement.addEventListener('pointerup', onTapUp);
		renderer.domElement.addEventListener('pointercancel', onTapCancel);

		// dev-only camera rig for recordings: window.__japaCam.fly({ place|x,z, dist, yaw, pitch, ms })
		let camApi: object | null = null;
		if (dev) {
			const r0 = Math.hypot(CAM_OFFSET.x, CAM_OFFSET.y, CAM_OFFSET.z);
			const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
			const current = () => {
				const off = camera.position.clone().sub(target);
				return { x: target.x, z: target.z, r: off.length(), yaw: Math.atan2(off.x, off.z), pitch: Math.acos(off.y / off.length()) };
			};
			const apply = (st: { x: number; z: number; r: number; yaw: number; pitch: number }) => {
				target.set(st.x, 0, st.z);
				controls.target.copy(target);
				camera.position.set(st.x + st.r * Math.sin(st.pitch) * Math.sin(st.yaw), st.r * Math.cos(st.pitch), st.z + st.r * Math.sin(st.pitch) * Math.cos(st.yaw));
				camera.lookAt(target);
				followSun(true);
				requestRender(true);
			};
			camApi = {
				city: cityNow,
				pins: () => layout.pins.map((p) => ({ key: p.key, x: p.x, z: p.z, ...(p.km ? { km: p.km } : {}) })),
				landmarks: () => layout.landmarks.map((l) => ({ kind: l.kind, x: l.x, z: l.z })),
				/** layout problems (pins on roads, boards in water...), as the console warning lists them */
				issues: () => layoutIssues(layout, cityNow),
				bounds: () => ({ ...layout.bounds }),
				/** draw calls, triangles and live GPU objects, for perf checks */
				zoom: () => ({ d: camera.position.distanceTo(controls.target), min: controls.minDistance, max: controls.maxDistance }),
				stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0 }),
				/** preview another hour of the day */
				time: (h: number) => { built.setTime(h); renderer.setClearColor(built.seaColor); },
				movers: () => movers.map((mv) => ({ x: mv.slot.position.x, y: mv.slot.position.y, z: mv.slot.position.z, kind: mv.road.kind, lift: mv.slot.position.y > 0.12 })),
				labels: () => labels.filter((l) => l.visible).map((l) => l.key),
				/** crowd sanity: anybody standing in water, in a tree, on a road, or on you or your car spot */
				crowd: () => {
					const home = layout.pins.find((p) => p.key === 'home');
					const out = { people: 0, wet: 0, inTree: 0, onRoad: 0, onPlayerOrCar: 0 };
					for (const b of bobbers) {
						if (!b.obj.userData.crowd) continue;
						const x = b.obj.position.x, z = b.obj.position.z;
						out.people++;
						if (layout.isWater({ x, z })) out.wet++;
						if (layout.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 0.45 * t.s)) out.inTree++;
						if (layout.roadDist({ x, z }, 1) < 0) out.onRoad++;
						if (home && (Math.hypot(home.x - 1.9 - x, home.z + 1.3 - z) < 0.6 || Math.hypot(home.x + 2.2 - x, home.z + 1.6 - z) < 1.0)) out.onPlayerOrCar++;
					}
					return out;
				},
				/** park a jet at the airport (the page passes `jet` for real players) */
				jet: (j: string | null) => ctl?.setJet(j),
				/** frames drawn so far and the canvas's pixel ratio, for pacing and DPR checks */
				frames: () => ({ frames, dpr: renderer.getPixelRatio(), ambientPaused: document.hidden || !onScreen || hiddenUnder }),
				shown: () => ({ ...built.shown, ads: Object.fromEntries(Object.entries(ads).map(([k, b]) => [k, b?.headline ?? null])) }),
				set: (o: { place?: string; x?: number; z?: number; dist?: number; yaw?: number; pitch?: number }) => {
					const c = current();
					const pin = o.place ? layout.pins.find((p) => p.key === o.place) : null;
					apply({ x: pin?.x ?? o.x ?? c.x, z: pin?.z ?? o.z ?? c.z, r: (o.dist ?? c.r / r0) * r0, yaw: o.yaw !== undefined ? (o.yaw * Math.PI) / 180 : c.yaw, pitch: o.pitch !== undefined ? (o.pitch * Math.PI) / 180 : c.pitch });
				},
				fly: (o: { place?: string; x?: number; z?: number; dist?: number; yaw?: number; pitch?: number; ms?: number; ease?: 'inout' | 'out' | 'linear' }) =>
					new Promise<void>((resolve) => {
						const a = current();
						const pin = o.place ? layout.pins.find((p) => p.key === o.place) : null;
						const b = { x: pin?.x ?? o.x ?? a.x, z: pin?.z ?? o.z ?? a.z, r: (o.dist ?? a.r / r0) * r0, yaw: o.yaw !== undefined ? (o.yaw * Math.PI) / 180 : a.yaw, pitch: o.pitch !== undefined ? (o.pitch * Math.PI) / 180 : a.pitch };
						const ms = o.ms ?? 1500;
						const ease = o.ease === 'linear' ? (t: number) => t : o.ease === 'out' ? (t: number) => 1 - Math.pow(1 - t, 3) : easeInOut;
						const t0 = performance.now();
						const step = () => {
							if (stopped) return resolve();
							const k = Math.min(1, (performance.now() - t0) / ms);
							const e = ease(k);
							apply({ x: a.x + (b.x - a.x) * e, z: a.z + (b.z - a.z) * e, r: a.r + (b.r - a.r) * e, yaw: a.yaw + (b.yaw - a.yaw) * e, pitch: a.pitch + (b.pitch - a.pitch) * e });
							if (k < 1) requestAnimationFrame(step);
							else resolve();
						};
						step();
					})
			};
			(window as unknown as { __japaCam: unknown }).__japaCam = camApi;
		}

		const ro = new ResizeObserver(resize);
		ro.observe(host);
		// a new screen density (dragged to another display, browser zoom) doesn't resize the element
		let mq: MediaQueryList | null = null;
		const onDpr = () => {
			mq?.removeEventListener('change', onDpr);
			mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
			mq.addEventListener('change', onDpr);
			resize();
		};
		mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
		mq.addEventListener('change', onDpr);
		resize();
		// the first view (home, or the places' middle) kept on the map
		fitMaxDistance();
		clampTarget();
		target.copy(controls.target);
		followSun(true);
		clampReady = true;


		// ---------- trips (SIM-SPEC §1.8) ----------
		// the road graph (and the rail one where trains run) is built in idle slices once the city is up
		const graphTimer = window.setTimeout(() => {
			// only a player travels (the landing page's map has nobody to move)
			if (stopped || !handle) return;
			roadGraph(layout, 'road').catch(() => {});
			if (cityNow === 'london' || cityNow === 'toronto') roadGraph(layout, 'rail').catch(() => {});
			// the vehicles too, their shaders compiled in the background: the first trip starts without a stall
			const ng = cityNow === 'lagos' || cityNow === 'abuja' || cityNow === 'ph';
			const objs = built.warmTrips(['bus', 'ride', ...(ng ? (['bike'] as const) : []), ...(cityNow === 'london' || cityNow === 'toronto' ? (['train'] as const) : []), ...(car ? (['car'] as const) : [])], car);
			// once their models are in: their shaders compiled and their painted textures on the GPU (each is a hitch
			// on the frame that first draws it otherwise)
			built.ready().then(() => {
				if (stopped) return;
				for (const o of objs) o.visible = true;
				const job = renderer.compileAsync(scene, camera).catch(() => {});
				for (const o of objs) o.visible = false;
				const seen = new Set<unknown>();
				for (const o of objs)
					o.traverse((x) => {
						const mats = (x as THREE_NS.Mesh).material;
						for (const mat of mats ? (Array.isArray(mats) ? mats : [mats]) : []) {
							const map = (mat as THREE_NS.MeshStandardMaterial).map;
							if (map && !seen.has(map)) {
								seen.add(map);
								renderer.initTexture(map);
							}
						}
					});
				void job;
			});
		}, 1500);
		/** your kit character for walking and riding (the procedural figure when there is none) */
		let traveller: { ch: Character; fig: TripFigure } | null = null;
		let travellerSig = '';
		let travellerBusy = false;
		const wantTraveller = (force = false) => {
			const sig = sigLook(avatar, winter, coat);
			if (stopped || travellerBusy || (traveller && travellerSig === sig)) return;
			const pol = kitPolicy();
			// only when the kit is already on this device (or asked for): the map never waits on a download
			if (!pol.use || (!pol.cached && !force)) return;
			travellerBusy = true;
			buildFigure(THREE, avatar, { scale: FIGURE_SCALE, winter, coat, kit: true, wait: 8000 }).then((f) => {
				travellerBusy = false;
				if (stopped || f.kind !== 'kit' || !f.character) { f.dispose(); return; }
				const ch = f.character;
				const body = ch.look.body;
				// map distance: the face is a few pixels, so its parts (eyes, lids, brows, mouth) are not drawn; what is
				// left must fit the trip's budget (SIM-SPEC §9: ≤ 12 extra draw calls), else your plain figure walks
				let calls = 0;
				ch.root.traverse((o) => {
					const m = o as THREE_NS.Mesh;
					m.castShadow = false;
					if (!m.isMesh) return;
					if (/^(eyes|brows?|mouth|lids?|lash)/i.test(m.name)) m.visible = false;
					else if (m.visible) calls++;
				});
				if (calls > 12) { f.dispose(); return; }
				traveller?.ch.dispose();
				travellerSig = sig;
				traveller = {
					ch,
					fig: {
						root: ch.root,
						play: (c) => ch.play(c, 0.2),
						setRate: (k) => ch.setRate(k),
						update: (dt) => ch.update(dt),
						walkSpeed: CLIP_SPEED.walk[body] * FIGURE_SCALE,
						runSpeed: CLIP_SPEED.run[body] * FIGURE_SCALE,
						rideY: (ch.has('ride') ? ch.pose.ride.y : ch.pose.seat.y) * ch.unit,
						seatY: ch.pose.seat.y * ch.unit
					}
				};
			}, () => { travellerBusy = false; });
		};
		noteRenderer(renderer);
		const travellerTimer = window.setTimeout(() => { if (handle) wantTraveller(); }, 4000);

		/** the trip now playing, and what the dev hook reports (window.__city.trip()) */
		type TripStat = { size: { len: number; w: number; h: number } | null; from: string; to: string; mode: string; vehicle: string; ms: number; reduced: boolean; phase: string; k: number; route: { road: boolean; len: number; pts: number; why?: string } | null; frames: number; scriptMsAvg: number; scriptMsMax: number; logicMsAvg: number; logicMsMax: number; renderMsAvg: number; slowFrames: number; callsBase: number; callsMax: number; ownCalls: number; startedAt: number; endedAt: number | null; outcome: string | null; boardsFadedMax: number; liftDegMax: number };
		let tripNow: { stat: TripStat; run: TripRun | null; skip: () => void } | null = null;
		let lastTrip: TripStat | null = null;
		let tripRaf = 0;
		const pillV = new THREE.Vector3();
		const offV = new THREE.Vector3();
		const placePill = (run: TripRun) => {
			const el = pillEl;
			if (!el) return;
			// (G) every traveller carries it, the walking or riding figure too: you are the one to watch
			pillV.set(run.pos.x, run.pos.y + run.pillY, run.pos.z).project(camera);
			const x = ((pillV.x + 1) / 2) * width, y = ((1 - pillV.y) / 2) * height;
			el.style.visibility = pillV.z < 1 ? 'visible' : 'hidden';
			el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
		};
		/**
		 * The trip camera comes in close (C2): every traveller is drawn at its real size (a 2 m okada, a 1.75 m walker), so
		 * the camera, not the model, makes it visible. It sits where the traveller fills TRIP_PX on this canvas (a figure
		 * its height, a vehicle its length), never nearer than 8 (the street, not the pavement) nor farther than the map's
		 * own 48. The "📍 you" pill over it is screen-space: it finds you at any distance.
		 */
		const TRIP_PX = { figure: 24, vehicle: 56 };
		/** the traveller's size that has to show (world units) and how much of it the view's tilt keeps (a standing
		 * figure is seen from above: its height shrinks by the cosine of the camera's elevation; a vehicle's length less) */
		let tripH = 1.4;
		let tripUpright = true;
		const tripDistFor = (size: number, upright: boolean) => {
			offV.copy(camera.position).sub(controls.target);
			const elev = Math.asin(Math.max(-1, Math.min(1, offV.y / Math.max(1e-6, offV.length()))));
			const keep = upright ? Math.max(0.35, Math.cos(elev)) : 0.85;
			const px = upright ? TRIP_PX.figure : TRIP_PX.vehicle;
			return Math.max(8, Math.min(48, (size * keep * Math.max(200, height)) / (px * 2 * Math.tan((FOV * Math.PI) / 360))));
		};
		const tripDist = () => tripDistFor(tripH, tripUpright);
		/** the camera follows: the target lerps toward the traveller (0.12 a 60 Hz frame), the distance eased to tripDist() (or `wantD`) */
		const follow = (x: number, z: number, k = 0.12, dt = 1000 / 60, wantD?: number) => {
			// the same pull per second whatever the frame rate
			if (k < 1) k = 1 - Math.pow(1 - k, Math.max(0.25, dt / (1000 / 60)));
			const dx = (x - controls.target.x) * k, dz = (z - controls.target.z) * k;
			controls.target.x += dx;
			controls.target.z += dz;
			camera.position.x += dx;
			camera.position.z += dz;
			const want = wantD ?? tripDist();
			offV.copy(camera.position).sub(controls.target);
			const d = offV.length();
			if (Math.abs(want - d) > 0.01) {
				offV.setLength(d + (want - d) * Math.min(1, 0.08 * Math.max(0.25, dt / (1000 / 60))));
				camera.position.copy(controls.target).add(offV);
			}
			clampTarget();
			target.copy(controls.target);
			// the sun's 80-unit shadow box stays where it was until the trip ends (a shadow redraw is a frame twice over)
		};
		// ----- keep the traveller in sight (update 3): boards in the way fade (tripAim); over a building, the camera rises -----
		/** the map's own tilt: the angle between straight down and the camera (MapControls keeps it fixed) */
		const POLAR0 = Math.atan2(Math.hypot(CAM_OFFSET.x, CAM_OFFSET.z), CAM_OFFSET.y);
		/** the steepest the trip camera goes (about 10° off straight down) */
		const POLAR_MIN = 0.17;
		const polarNow = () => {
			offV.copy(camera.position).sub(controls.target);
			return Math.acos(Math.max(-1, Math.min(1, offV.y / Math.max(1e-6, offV.length()))));
		};
		/** puts the camera at this tilt around its target, keeping its heading and distance */
		const eyeAt = (polar: number, out: THREE_NS.Vector3) => {
			offV.copy(camera.position).sub(controls.target);
			const d = offV.length();
			const yaw = Math.atan2(offV.x, offV.z);
			return out.set(controls.target.x + d * Math.sin(polar) * Math.sin(yaw), controls.target.y + d * Math.cos(polar), controls.target.z + d * Math.sin(polar) * Math.cos(yaw));
		};
		const eyeV = new THREE.Vector3(), aimV = new THREE.Vector3();
		const setPolar = (polar: number) => {
			camera.position.copy(eyeAt(polar, eyeV));
			camera.lookAt(controls.target);
		};
		/** from this tilt, the traveller and its pill both show past every building (a long vehicle: both its ends too) */
		const clearFrom = (polar: number, run: TripRun) => {
			eyeAt(polar, eyeV);
			for (const h of [run.midY, run.pillY + 0.05]) {
				aimV.set(run.pos.x, run.pos.y + h, run.pos.z);
				if (built.sightBlocked(eyeV, aimV)) return false;
			}
			if (run.vehicle !== 'figure' && run.size > 1.5) {
				const hx = Math.sin(run.yaw) * run.size * 0.4, hz = Math.cos(run.yaw) * run.size * 0.4;
				for (const e of [1, -1]) {
					aimV.set(run.pos.x + hx * e, run.pos.y + run.midY, run.pos.z + hz * e);
					if (built.sightBlocked(eyeV, aimV)) return false;
				}
			}
			return true;
		};
		/** when the view at the map's own tilt was last blocked (it waits 600 ms clear before it eases back down) */
		let sightClearAt = 0;
		/** the least rise that clears the line of sight, eased (a 60 Hz frame closes 8 % of the gap) */
		const keepInSight = (run: TripRun, dt: number, now: number) => {
			const cur = polarNow();
			let want = POLAR0;
			if (!clearFrom(POLAR0, run)) {
				want = POLAR_MIN;
				for (let a = POLAR0 - 0.1; a > POLAR_MIN; a -= 0.1) {
					if (clearFrom(a, run)) { want = a; break; }
				}
				sightClearAt = now;
			} else if (now - sightClearAt < 600) want = Math.min(POLAR0, cur);
			const k = 1 - Math.pow(1 - 0.08, Math.max(0.25, dt / (1000 / 60)));
			const next = cur + (want - cur) * k;
			if (Math.abs(next - cur) > 1e-4) setPolar(next);
		};
		/** eases the camera target onto a point (300 ms), and its distance back to `dist` (the view before the trip), then calls back */
		const easeTo = (x: number, z: number, ms: number, then: () => void, dist?: number) => {
			const fx = controls.target.x, fz = controls.target.z;
			const d0 = camera.position.distanceTo(controls.target);
			// a trip camera that rose over a building comes back down to the map's tilt on the way
			const p0 = polarNow();
			const t0 = performance.now();
			const step = (now: number) => {
				if (stopped) return then();
				const k = Math.min(1, (now - t0) / ms);
				const e = 1 - Math.pow(1 - k, 3);
				const nx = fx + (x - fx) * e, nz = fz + (z - fz) * e;
				const dx = nx - controls.target.x, dz = nz - controls.target.z;
				controls.target.x = nx;
				controls.target.z = nz;
				camera.position.x += dx;
				camera.position.z += dz;
				if (dist !== undefined) {
					if (Math.abs(p0 - POLAR0) > 1e-3) setPolar(p0 + (POLAR0 - p0) * e);
					offV.copy(camera.position).sub(controls.target);
					offV.setLength(d0 + (dist - d0) * e);
					camera.position.copy(controls.target).add(offV);
				}
				clampTarget();
				target.copy(controls.target);
				followSun(k >= 1);
				if (raf) { cancelAnimationFrame(raf); raf = 0; }
				render();
				if (k < 1) tripRaf = requestAnimationFrame(step);
				else then();
			};
			tripRaf = requestAnimationFrame(step);
		};
		const startTrip = (tr: TripResult, o: TripOpts): TripControl => {
			// one trip at a time: a new one ends the old
			tripNow?.skip();
			// "Leave work and go" (WORK-SPEC §2.15): the trip starts from the base; the drive's vehicle fades out where it was
			dv?.tripTakesYou();
			let settle: (v: 'arrived' | 'back' | 'none') => void = () => {};
			const done = new Promise<'arrived' | 'back' | 'none'>((r) => (settle = r));
			const stat: TripStat = { size: null, from: tr.from, to: tr.to, mode: tr.mode, vehicle: tr.mode === 'walk' ? 'figure' : '', ms: tr.ms, reduced: !!o.reduced, phase: o.pending ? 'depart' : 'travel', k: 0, route: null, frames: 0, scriptMsAvg: 0, scriptMsMax: 0, logicMsAvg: 0, logicMsMax: 0, renderMsAvg: 0, slowFrames: 0, callsBase: renderer.info.render.calls, callsMax: 0, ownCalls: 0, startedAt: Date.now(), endedAt: null, outcome: null, boardsFadedMax: 0, liftDegMax: 0 };
			const q = { confirmed: !o.pending, refused: false, skipped: false };
			const dist0 = camera.position.distanceTo(controls.target);
			let run: TripRun | null = null;
			let ended = false;
			const me: { stat: TripStat; run: TripRun | null; skip: () => void } = { stat, run: null, skip: () => control.skip() };
			tripNow = me;
			tripActive = true;
			// the Skip button goes above the bars the page lays over the map's bottom (the work bar, the place strip)
			{
				const b = host.getBoundingClientRect();
				let dy = 4;
				for (; dy < b.height * 0.6; dy += 8) {
					const e = document.elementFromPoint(b.right - 60, b.bottom - dy);
					if (e && host.contains(e) && !e.closest('.osm')) break;
				}
				skipBottom = Math.round(dy + 10);
			}
			tripUi = { line: o.line ?? '', reduced: !!o.reduced, pill: false };
			skipTrip = () => control.skip();
			// the first 1.5 s ignore input: a thumb still down from Go, a double tap or a drag's tail ended the ride at once
			// ("the bike just teleports"); the Skip button always works
			const GRACE = 1500;
			const onInput = () => { if (Date.now() - stat.startedAt > GRACE) control.skip(); };
			const onKey = (e: KeyboardEvent) => { if (!e.metaKey && !e.ctrlKey && !e.altKey && Date.now() - stat.startedAt > GRACE) control.skip(); };
			const onVis = () => { if (document.hidden) control.skip(); };
			host.addEventListener('pointerdown', onInput, { capture: true });
			host.addEventListener('wheel', onInput, { capture: true, passive: true });
			window.addEventListener('keydown', onKey);
			document.addEventListener('visibilitychange', onVis);
			const end = (outcome: 'arrived' | 'back' | 'none') => {
				if (ended) return;
				ended = true;
				host.removeEventListener('pointerdown', onInput, { capture: true });
				host.removeEventListener('wheel', onInput, { capture: true });
				window.removeEventListener('keydown', onKey);
				document.removeEventListener('visibilitychange', onVis);
				stat.outcome = outcome;
				stat.endedAt = Date.now();
				tripSound(null);
				stat.phase = 'done';
				lastTrip = stat;
				// dev checks read the last trip after the map has moved on; a hot reload that rebuilds this scene keeps it
				if (dev) (window as unknown as { __cityLastTrip?: TripStat }).__cityLastTrip = stat;
				tripAim = null;
				// the view the trip camera rose to (over a building) goes back to the map's own tilt
				if (!stopped && Math.abs(polarNow() - POLAR0) > 1e-3) setPolar(POLAR0);
				if (tripNow === me) {
					tripNow = null;
					tripActive = false;
					tripUi = null;
					skipTrip = null;
					// turned back (or nothing shown): still on shift, so the drive comes back; arrived, the reload ends it
					if (!stopped) queueMicrotask(() => { if (!tripActive && !stopped) dv?.tripEnded(outcome); });
				}
				dirtyShadows();
				requestRender(true);
				settle(outcome);
			};
			/** the traveller is at the end (or back at the start): the figure stands there, the camera eases to the pin */
			const arrive = () => {
				if (!run) return end('none');
				const outcome = run.outcome ?? 'arrived';
				stat.k = run.k;
				cancelAnimationFrame(tripRaf);
				run.dispose();
				// the pill rode with the traveller; it would float where the trip ended while the camera eases away
				if (tripUi) tripUi = { ...tripUi, pill: false };
				// a venue's pin or a lot (CITY-ALIVE §5.2: the trip ends at its door)
				const pin = built.placeInfo(outcome === 'arrived' ? tr.to : tr.from);
				const spot = built.playerSpot;
				if ((pin || spot) && !o.reduced && !stopped) {
					const fx = pin ? pin.x : spot!.x, fz = pin ? pin.z : spot!.z;
					// back out to the map's view as you arrive (the close trip camera was for the ride)
					easeTo(fx, fz, 450, () => end(outcome), Math.max(34, dist0));
				} else end(outcome);
			};
			const control: TripControl = {
				done,
				skip: () => {
					if (ended) return;
					q.skipped = true;
					if (run) {
						run.skip();
						if (run.outcome) arrive();
					} else if (o.reduced && q.confirmed) {
						// the crossfade is only 300 ms: let it finish
					} else if (!q.confirmed && !q.refused) {
						// nothing on the road yet and no answer: the jump happens with the answer
					} else end(q.refused ? 'back' : 'none');
				},
				confirm: () => {
					if (ended || q.confirmed) return;
					q.confirmed = true;
					if (o.reduced) crossfade();
					else if (run) { run.confirm(); if (run.outcome) arrive(); }
				},
				refuse: () => {
					if (ended || q.refused) return;
					q.refused = true;
					if (o.reduced || !run) end('back');
					else { run.refuse(); if (run.outcome) arrive(); }
				}
			};
			/** reduced motion: no travel, a 300 ms fade with the figure moved under it */
			const crossfade = () => {
				stat.phase = 'travel';
				setTimeout(() => {
					if (stopped || ended) return end('none');
					built.setPlayerAt(q.refused ? tr.from : tr.to);
					const pin = built.placeInfo(tr.to);
					if (pin && !q.refused) follow(pin.x, pin.z, 1);
					dirtyShadows();
					requestRender(true);
				}, 150);
				setTimeout(() => end(q.refused ? 'back' : 'arrived'), 300);
			};
			if (o.reduced) {
				if (q.confirmed) crossfade();
				return control;
			}
			const a = built.standSpot(tr.from), b = built.standSpot(tr.to);
			if (!a || !b) {
				// nowhere to draw it (no such pin): nothing to watch
				queueMicrotask(() => (q.confirmed || q.refused ? end(q.refused ? 'back' : 'none') : undefined));
				const wait = setInterval(() => { if (ended) clearInterval(wait); else if (q.confirmed || q.refused) { clearInterval(wait); end(q.refused ? 'back' : 'none'); } }, 100);
				return control;
			}
			const within = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
			(async () => {
				let mode = tr.mode;
				let route: Route | null = null;
				if (mode === 'train') {
					const rails = graphNow(layout, 'rail') ?? (await within(roadGraph(layout, 'rail'), 300).catch(() => null));
					if (rails && railReaches(rails, a, b)) {
						// on the rails only: the train appears at the line by the station and stops at the one by the place
						const r = routeOn(rails, a, b, { onGraph: true });
						if (r.road) route = r;
					}
					// no rail line near both ends: the bus takes you
					if (!route) mode = 'bus';
				}
				if (!route) {
					const roads = graphNow(layout, 'road') ?? (await within(roadGraph(layout, 'road'), 300).catch(() => null));
					// a lot's door may face away from the road: the last (or first) few steps go round the building
					route = routeOn(roads, a, b, { from: built.footprint(tr.from), to: built.footprint(tr.to) });
				}
				if (stopped || ended) return end('none');
				stat.route = { road: route.road, len: Math.round(route.len * 10) / 10, pts: route.pts.length, ...(route.why ? { why: route.why } : {}) };
				if (mode === 'walk' || mode === 'bike') wantTraveller(true);
				const fig = mode === 'walk' || mode === 'bike' ? (traveller?.fig ?? null) : null;
				run = built.playTrip({ from: tr.from, to: tr.to, mode, ms: tr.ms, route, pending: !q.confirmed, figure: fig, car });
				me.run = run;
				stat.vehicle = run.vehicle;
				tripSound(run.vehicle === 'figure' ? null : run.vehicle, cityNow === 'lagos' || cityNow === 'abuja' || cityNow === 'ph');
				// what has to fill TRIP_PX: a walking figure's height, a vehicle's length (the okada under its rider too)
				tripH = run.size;
				tripUpright = run.vehicle === 'figure';
				tripAim = { pos: run.pos, heights: [run.midY, run.pillY + 0.05] };
				sightClearAt = 0;
				if (tripUi) tripUi = { ...tripUi, pill: true };
				if (q.refused) run.refuse();
				else if (q.confirmed) run.confirm();
				if (q.skipped) run.skip();
				if (run.outcome) return arrive();
				let lastNow = -1;
				const loop = (now: number) => {
					tripRaf = 0;
					if (stopped || ended || !run) return;
					const t0 = performance.now();
					const dt = lastNow < 0 ? 1000 / 60 : Math.min(250, now - lastNow);
					lastNow = now;
					const alive = run.step(now);
					driveCars(movers, dt / 1000);
					dv?.step(now, dt);
					follow(run.pos.x, run.pos.z, 0.12, dt);
					keepInSight(run, dt, now);
					if (raf) { cancelAnimationFrame(raf); raf = 0; }
					// a frame that redraws the shadow map (the sun caught up with the camera) draws every caster twice
					const shadowFrame = shadowDirty;
					const t1 = performance.now();
					render();
					const t2 = performance.now();
					placePill(run);
					const ms = performance.now() - t0, logic = ms - (t2 - t1);
					stat.frames++;
					// script per frame: the whole frame (three.js's render included), and the trip's own logic without it
					stat.scriptMsAvg += (ms - stat.scriptMsAvg) / stat.frames;
					stat.scriptMsMax = Math.max(stat.scriptMsMax, ms);
					stat.logicMsAvg += (logic - stat.logicMsAvg) / stat.frames;
					stat.logicMsMax = Math.max(stat.logicMsMax, logic);
					stat.renderMsAvg += (t2 - t1 - stat.renderMsAvg) / stat.frames;
					if (ms > 16.7) stat.slowFrames++;
					if (!shadowFrame) stat.callsMax = Math.max(stat.callsMax, renderer.info.render.calls);
					stat.ownCalls = Math.max(stat.ownCalls, run.calls());
					// keeping the traveller in sight: boards faded out of the way, and how far the camera rose over buildings
					stat.boardsFadedMax = Math.max(stat.boardsFadedMax, built.boardsFaded());
					stat.liftDegMax = Math.max(stat.liftDegMax, Math.round(((POLAR0 - polarNow()) * 180) / Math.PI));
					stat.phase = run.phase;
					stat.k = run.k;
					// the traveller's real size (metres), once, when it is well on its way (dev checks: within 20 % of real)
					if (dev && !stat.size && run.k > 0.3) stat.size = run.measure();
					if (alive) tripRaf = requestAnimationFrame(loop);
					else arrive();
				};
				tripRaf = requestAnimationFrame(loop);
			})();
			return control;
		};

		// ---------- the drive view (WORK-SPEC §2.15; builder D): src/lib/scene/drive3d.ts, loaded when a drive shift is on ----------
		let dv: DriveView | null = null;
		let dvLoad: Promise<void> | null = null;
		let dvShift: DriveShift | null = null;
		let dvFollow = followProp();
		let dvReduced = untrack(() => reduced);
		const driveEnv = (): DriveEnv => ({
			THREE, built, layout, city: cityNow, host, canvas: renderer.domElement, scene, camera, controls, camOffset: CAM_OFFSET,
			size: () => ({ width, height }),
			paused: () => pausedNow,
			tripActive: () => tripActive,
			calm: () => !!calm?.matches,
			at: () => untrack(() => at),
			requestRender,
			dirtyShadows,
			labelsDirty: () => { labelsDirty = true; },
			kick: () => {
				lastInput = Math.max(lastInput, performance.now() - 19_000);
				if (ambientTimer) { clearTimeout(ambientTimer); ambientTimer = 0; }
				if (!ambient && !stopped) ambient = requestAnimationFrame(ambientTick);
			},
			follow,
			keepInSight,
			tripDistFor,
			clampTarget,
			clampBand: (b) => { clampBand = b; },
			syncTarget: () => { target.copy(controls.target); },
			followSun,
			polarNow,
			setPolar,
			POLAR0,
			setTripAim: (a) => { tripAim = a; },
			resetSight: () => { sightClearAt = 0; },
			onsay: (text, kind, id) => onsay?.(text, kind, id),
			onfollowchange: (on) => { dvFollow = on; onfollowchange?.(on); },
			onfollowclass: (on) => { driveFollowing = on; }
		});
		const setDrive = (sh: DriveShift | null) => {
			dvShift = sh;
			if (dv) return dv.setShift(sh);
			if (!sh || !handle) return;
			dvLoad ??= import('#lib/scene/drive3d.ts').then((m) => {
				if (stopped) return;
				dv = m.createDriveView(driveEnv());
				dv.setReduced(dvReduced);
				dv.setFollow(dvFollow);
				dv.setShift(dvShift);
			}, (e) => console.error('[japa] the drive view failed to load', e));
		};

		if (dev) {
			(window as unknown as { __city: unknown }).__city = {
				/** the trip now playing, else the last one (SIM-SPEC §9 dev hooks) */
				trip: () => {
					const t = tripNow?.stat ?? lastTrip ?? (window as unknown as { __cityLastTrip?: TripStat }).__cityLastTrip ?? null;
					// extraCalls: what the trip itself draws (its traveller); the frame's own total moves with what the camera sees
					return t ? { playing: !!tripNow, ...t, extraCalls: t.ownCalls, budget: { calls: 12, scriptMs: 8 } } : { playing: false };
				},
				at: () => built.playerAt,
				/** WORK-SPEC §2.15, §10, e2e 12: the drive view's stats (contract DriveStats) */
				drive: () => drive(),
				/** the drive's hook (§2.18), for checks: hold, open, release, now */
				driveHook: () => dv?.hook() ?? null,
				/** the drive's own script per frame and the whole frame's (ms), its long frames; the plan; where things are on screen */
				drivePerf: (reset = false) => dv?.devPerf(reset) ?? null,
				drivePlan: () => dv?.devPlan() ?? null,
				driveScreen: () => dv?.devScreen() ?? null,
				/** the camera clamp now: the footprint it keeps on the map, the target's bounds, the camera's distance (drive-camera probe) */
				clampInfo: () => {
					const f = footprint(true);
					return { band: clampBand, f, x: [-SLAB.x - SEA.side - f.minX, SLAB.x + SEA.side - f.maxX], z: [-SLAB.z - SEA.far - f.minZ, SLAB.z + SEA.near - f.maxZ], dist: camera.position.distanceTo(controls.target), maxDist: controls.maxDistance, target: [controls.target.x, controls.target.z] };
				},
				/** CITY-ALIVE §7.5: label pass and pick timings (ms, script), since the last perfReset */
				perf: () => {
					const avg = (t: number, n: number) => (n ? Math.round((t / n) * 1000) / 1000 : 0);
					return { ...perfStat, labelAvg: avg(perfStat.labelMs, perfStat.labelN), flushAvg: avg(perfStat.flushMs, perfStat.labelN), pickAvg: avg(perfStat.pickMs, perfStat.pickN), labelTimes: [...labelTimes], pickTimes: [...pickTimes], lastTap };
				},
				perfReset: () => {
					for (const k of Object.keys(perfStat) as (keyof typeof perfStat)[]) perfStat[k] = 0;
					labelTimes.length = 0;
					pickTimes.length = 0;
				},
				/** what a tap at this client point picks, and the pick's script time */
				pickAt: (x: number, y: number) => {
					const r = pickAtClient(x, y);
					notePick(r.ms);
					return r;
				},
				/** forces a label pass now (perf probes) */
				relabel: () => { layoutLabels(); return labels.filter((l) => l.visible).length; },
				/** CITY-ALIVE §12.3: the drawn lots (registry ids; the generator's f-<n> when a city has no registry) */
				lots: () => [...built.lotIndex.values()].map((f) => ({ id: f.id!, cat: f.cat ?? null, x: Math.round(f.x * 100) / 100, z: Math.round(f.z * 100) / 100 })),
				hiddenLots: () => [...layout.hiddenLots],
				/** CITY-ALIVE §7.5: the selection ring's own cost, the same frame drawn with it and without it */
				ringCost: () => {
					const was = ring.visible;
					const draw = (on: boolean) => {
						ring.visible = on;
						renderer.render(scene, camera);
						return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
					};
					const on = draw(true), off = draw(false);
					ring.visible = was;
					requestRender(true);
					return { on, off, extraCalls: on.calls - off.calls, extraTriangles: on.triangles - off.triangles };
				},
				/**
				 * where on the screen (client CSS px) a tap lands on this lot's own building with nothing drawn over it, or
				 * null (off screen, behind another building, under the HUD or a card: pan there first with lookAt)
				 */
				lotScreen: (id: string) => {
					const info = built.placeInfo(id);
					const fp = built.footprint(id);
					if (!info || !fp) return null;
					const box = host.getBoundingClientRect();
					// the middle of the building up and down its face, then towards its corners, low first (its own pill floats
					// over the roof when it is selected or you stand there)
					const c = Math.cos(fp.rot), s = Math.sin(fp.rot);
					const spots: [number, number, number][] = [];
					for (const y of [0.5, 0.3, 0.75, 0.15, 0.9]) spots.push([0, 0, y]);
					for (const y of [0.3, 0.6, 0.15]) for (const [u, v] of [[0.6, 0.6], [-0.6, 0.6], [0.6, -0.6], [-0.6, -0.6], [0, 0.7], [0.7, 0], [-0.7, 0]]) spots.push([u * fp.hx, v * fp.hz, y]);
					for (const [lx, lz, y] of spots) {
						tmp.set(fp.x + lx * c + lz * s, info.top * y, fp.z - lx * s + lz * c).project(camera);
						if (tmp.z >= 1) continue;
						const sx = ((tmp.x + 1) / 2) * width, sy = ((1 - tmp.y) / 2) * height;
						if (sx < 2 || sy < 2 || sx > width - 2 || sy > height - 2) continue;
						const cx = box.left + sx, cy = box.top + sy;
						const r = pickAtClient(cx, cy);
						if (r.hit?.kind !== 'place' || r.hit.id !== id) continue;
						if (document.elementFromPoint(cx, cy) !== renderer.domElement) continue;
						return { x: Math.round(cx), y: Math.round(cy) };
					}
					return null;
				},
				/** puts this place (a lot or a venue) in the middle of the view, at the map's own distance; true when it did */
				lookAt: (id: string) => {
					const info = built.placeInfo(id);
					if (!info) return false;
					const dx = info.x - controls.target.x, dz = info.z - controls.target.z;
					controls.target.x += dx;
					controls.target.z += dz;
					camera.position.x += dx;
					camera.position.z += dz;
					clampTarget();
					target.copy(controls.target);
					followSun(true);
					requestRender(true);
					return true;
				},
				/** CITY-ALIVE §7.5: decodes all six registries with their names and keepers (ms per city, first decode) */
				warmLots: () => {
					const ms: Record<string, number> = {};
					let n = 0;
					const now = Date.now();
					for (const c of ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'] as const) {
						const t0 = performance.now();
						const ls = lotsOf(c);
						ms[c] = Math.round((performance.now() - t0) * 100) / 100;
						for (const l of ls) {
							lotName(l);
							lotKeeper(l, now);
							n++;
						}
					}
					return { decodeMs: ms, lots: n };
				},
				/** what stands and drives on the map, in metres (C2: true scale) */
				sizes: () => built.sizes(),
				/** the kit traveller's meshes (name, material, bounding radius): what it draws on the map */
				traveller: () => {
					if (!traveller) return null;
					const out: { name: string; mat: string; r: number; visible: boolean }[] = [];
					traveller.ch.root.traverse((o) => {
						const m = o as THREE_NS.Mesh;
						if (!m.isMesh) return;
						m.geometry.computeBoundingSphere();
						const mat = Array.isArray(m.material) ? m.material.map((x) => x.name).join('+') : m.material.name;
						out.push({ name: m.name, mat, r: Math.round((m.geometry.boundingSphere?.radius ?? 0) * 1000) / 1000, visible: m.visible });
					});
					return out;
				},
				spot: () => built.playerSpot,
				/** where on the screen (client px) a tap lands on this place's building, uncovered: null when none does */
				tapPoint: (key: string) => {
					const p = layout.pins.find((q) => q.key === key);
					if (!p) return null;
					const box = host.getBoundingClientRect();
					const cands = p.parts.length ? p.parts.map((part) => ({ ...partPos(p, part), y: part.height * 0.45 })) : [{ x: p.x, z: p.z, y: 1 }];
					for (const c of cands) {
						tmp.set(c.x, c.y, c.z).project(camera);
						if (tmp.z >= 1) continue;
						const sx = ((tmp.x + 1) / 2) * width, sy = ((1 - tmp.y) / 2) * height;
						ndcV.set(tmp.x, tmp.y);
						ray.setFromCamera(ndcV, camera);
						if (built.pickPlace(ray.ray) !== key) continue;
						if (document.elementFromPoint(box.left + sx, box.top + sy) !== renderer.domElement) continue;
						return { x: Math.round(box.left + sx), y: Math.round(box.top + sy) };
					}
					return null;
				},
				route: (from: string, to: string, kind: 'road' | 'rail' = 'road') => {
					const a = built.standSpot(from), b = built.standSpot(to);
					if (!a || !b) return null;
					const r = kind === 'rail' ? routeOn(graphNow(layout, kind), a, b) : routeOn(graphNow(layout, kind), a, b, { from: built.footprint(from), to: built.footprint(to) });
					return { road: r.road, len: r.len, pts: r.pts.length, why: r.why ?? null, built: !!graphNow(layout, kind) };
				},
				graph: (kind: 'road' | 'rail' = 'road') =>
					roadGraph(layout, kind).then((g) => {
						// connected parts, biggest first: one big part means the roads join up
						const seen = new Int32Array(g.xs.length).fill(-1);
						const sizes: number[] = [];
						for (let i = 0; i < g.xs.length; i++) {
							if (seen[i] >= 0) continue;
							const stack = [i];
							seen[i] = sizes.length;
							let n = 0;
							while (stack.length) {
								const c = stack.pop()!;
								n++;
								for (const nb of g.adj[c]) if (seen[nb] < 0) { seen[nb] = sizes.length; stack.push(nb); }
							}
							sizes.push(n);
						}
						return { nodes: g.xs.length, edges: g.adj.reduce((a, x) => a + x.length, 0) / 2, parts: sizes.length, biggest: sizes.sort((a, b) => b - a).slice(0, 8) };
					})
			};
		}

		ctl = {
			requestRender,
			setCar: (c) => { built.setCar(c); dirtyShadows(); requestRender(); },
			setPlots: (p) => { built.setPlots(p); dirtyShadows(); requestRender(); },
			setAds: (a) => built.setAds(a),
			setJet: (j) => { built.setJet(j); dirtyShadows(); requestRender(); },
			rebuildMe: (l, w, c) => { built.rebuildMe?.(l, w, c); dirtyShadows(); if (traveller) wantTraveller(); },
			setPlayerAt: (key) => {
				// a trip in progress puts your figure at its end itself
				if (tripActive) return;
				built.setPlayerAt(key);
				// on a drive your figure is on the vehicle (WORK-SPEC §2.15)
				dv?.refresh();
				dirtyShadows();
				requestRender(true);
			},
			setPaused: (on) => {
				if (on === pausedNow) return;
				pausedNow = on;
				controls.enabled = !on;
				if (on) tripNow?.skip();
				else { dirtyShadows(); requestRender(true); }
			},
			trip: startTrip,
			setDrive,
			setFollow: (on) => { dvFollow = on; dv?.setFollow(on); },
			setReduced: (on) => { dvReduced = on; dv?.setReduced(on); },
			driveStats: () => dv?.stats() ?? null,
			driveHook: () => dv?.hook() ?? null,
			focus: (key) => {
				// only where the sheet sits beside the map; on phones it covers the map anyway
				if (!window.matchMedia('(min-width: 1100px)').matches) return;
				const pin = built.placeInfo(key) ?? (key === 'home' ? built.playerSpot : null);
				if (!pin) return;
				const box = host.getBoundingClientRect();
				const freeW = box.width - 440; // the 420 px panel and a little air
				if (freeW < 300) return;
				tmp.set(pin.x, 0, pin.z).project(camera);
				const sx = ((tmp.x + 1) / 2) * box.width, sy = ((1 - tmp.y) / 2) * box.height;
				if (tmp.z < 1 && sx > 80 && sx < freeW - 80 && sy > 160 && sy < box.height - 140) return; // already in clear view
				// the ground point now under the middle of the free area: moving the camera by (pin − it) puts the pin there
				const ndc = new THREE.Vector2((freeW / 2 / box.width) * 2 - 1, -((box.height * 0.5) / box.height) * 2 + 1);
				const ray = new THREE.Raycaster();
				ray.setFromCamera(ndc, camera);
				const hit = new THREE.Vector3();
				if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) return;
				const from = controls.target.clone();
				const to = from.clone().add(new THREE.Vector3(pin.x - hit.x, 0, pin.z - hit.z));
				const tc = clampPoint(to.x, to.z);
				to.x = tc.x;
				to.z = tc.z;
				const off = camera.position.clone().sub(controls.target);
				const place = (k: number) => {
					controls.target.lerpVectors(from, to, k);
					camera.position.copy(controls.target).add(off);
					target.copy(controls.target);
					followSun(k === 1);
					requestRender(true);
				};
				if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return place(1);
				const t0 = performance.now();
				const step = (t: number) => {
					if (stopped) return;
					const k = Math.min(1, (t - t0) / 450);
					place(1 - Math.pow(1 - k, 3));
					if (k < 1) requestAnimationFrame(step);
					else setTimeout(() => { if (!stopped) hitTest(); }, 50);
				};
				requestAnimationFrame(step);
			}
		};
		ready = true;
		// the drive shift running as the map opens (WORK-SPEC §2.15)
		setDrive(untrack(() => driving));
		// SOUND: your work vehicle's engine while you follow it (idling at the rank); none under a venue or on a trip
		const driveSnd = setInterval(() => {
			const st = dv && dv.active && dv.following && !pausedNow && !tripActive && !document.hidden ? dv.stats() : null;
			driveSound(st?.job ? (driveStyle(st.job, st.lvl)?.vehicle ?? null) : null, !st || st.leg < 0);
		}, 1000);

		return () => {
			clearInterval(driveSnd);
			vehicleOff();
			dv?.dispose();
			dv = null;
			stopped = true;
			ctl = null;
			ready = false;
			labels = [];
			ro.disconnect();
			io.disconnect();
			mq?.removeEventListener('change', onDpr);
			clearInterval(coverTimer);
			clearInterval(clock);
			disposeControls();
			renderer.domElement.removeEventListener('wheel', onWheel);
			renderer.domElement.removeEventListener('pointerdown', onTapDown);
			renderer.domElement.removeEventListener('pointermove', onTapMove);
			renderer.domElement.removeEventListener('pointerup', onTapUp);
			renderer.domElement.removeEventListener('pointercancel', onTapCancel);
			if (animating) cancelAnimationFrame(animating);
			if (ambient) cancelAnimationFrame(ambient);
			if (ambientTimer) clearTimeout(ambientTimer);
			for (const ev of ['pointerdown', 'wheel', 'keydown'] as const) host.removeEventListener(ev, wake, { capture: true });
			if (raf) cancelAnimationFrame(raf);
			// free the scene's GPU objects while the context is still alive, then the context itself
			clearTimeout(graphTimer);
			clearTimeout(travellerTimer);
			if (tripRaf) cancelAnimationFrame(tripRaf);
			tripNow?.skip();
			traveller?.ch.dispose();
			traveller = null;
			dropGraphs(layout);
			const wc = window as unknown as { __city?: unknown };
			if (dev) delete wc.__city;
			built.dispose();
			ring.geometry.dispose();
			(ring.material as THREE_NS.Material).dispose();
			renderer.renderLists.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
			renderer.domElement.remove();
			const w = window as unknown as { __japaCam?: unknown };
			if (dev && w.__japaCam === camApi) delete w.__japaCam;
		};
	}
</script>

<div class="scene" bind:this={host} class:ready class:paused class:tripping={!!tripUi || driveFollowing}>
	<div class="gl" bind:this={glHost} role="img" aria-label="3D map of {CITY_NAMES[city] ?? city}"></div>
	<div class="labels">
		{#each labels as l (l.key)}
			<button
				type="button"
				class="pill"
				class:on={selected === l.key || (!!l.home?.lot && selected === l.home.lot)}
				class:me={l.me}
				class:hiddenpill={!l.visible}
				class:house={!!l.home}
				class:mine={!!l.home?.mine}
				class:lotpill={!!l.lot?.icon}
				class:closed={!!l.lot?.closed}
				data-key={l.key}
				data-lot={l.lot && !l.home ? l.key : undefined}
				data-house-pin={l.home ? (l.home.mine ? 'mine' : 'other') : undefined}
				aria-label={l.lot ? `${l.lot.aria}${l.me ? ', you are here' : ''}` : undefined}
				style="transform: translate3d({l.x}px, {l.y}px, 0) translate(-50%, -100%)"
				onclick={() => (l.home?.lot ? onselect(l.home.lot) : l.home ? onhome?.(l.home) : onselect(l.key === '__me' ? at : l.key))}
				onpointerdown={pillDown}
				onwheel={pillWheel}
			>
				<span class="em">{l.emoji}</span>{#if !l.lot?.icon}{l.name}{/if}{#if l.lot?.closed}<span class="zz" aria-hidden="true">zZ</span>{/if}{#if l.lot?.n}<span class="n" aria-hidden="true">👥 {l.lot.n}</span>{/if}{#if l.home?.sign}<span class="stencil">NOT FOR SALE</span>{/if}{#if l.home?.toLet}<span class="tolet" title="TO LET · NO AGENT · (there is an agent)">TO LET</span>{/if}{#if l.me}<span class="you">you</span>{/if}{#if l.km}<span class="km" title="{Math.round(l.km)} km away, off the edge of the map">{Math.round(l.km)} km <span class="arrow" style:transform="rotate({l.dir ?? 0}rad)" aria-hidden="true">→</span></span>{/if}
				{#if badges[l.key]}<i class="dot"></i>{/if}
			</button>
		{/each}
	</div>
	{#if tripUi}
		<!-- a trip on the map (SIM-SPEC §1.8): skippable by any tap, drag, wheel or key -->
		<div class="trip-layer" class:reduced={tripUi.reduced} data-reduced={tripUi.reduced ? '1' : undefined}>
			{#if tripUi.reduced}<div class="fade" aria-hidden="true"></div>{/if}
			<span class="youpill" bind:this={pillEl} aria-hidden="true" style:visibility={tripUi.pill ? 'visible' : 'hidden'}>📍 you</span>
			{#if !tripUi.reduced}<button type="button" class="skip" style:bottom="max(calc(var(--ov-bottom-h, 0px) + 26px), {Math.max(skipBottom, 26 + osmLift)}px)" onclick={() => skipTrip?.()}>Skip ›</button>{/if}
		</div>
	{/if}
	<p class="sr-only" aria-live="polite">{tripUi?.line ?? ''}</p>
	<p class="sr-only" aria-live="polite">{selLine}</p>
	{#if geo}
		<!-- above the page's bottom overlay stack (--ov-bottom-h, set by /play), or above whatever covers it -->
		<a class="osm" style:bottom="max(calc(var(--ov-bottom-h, 0px) + 4px), {4 + osmLift}px)" href={OSM_COPYRIGHT_URL} target="_blank" rel="noopener noreferrer" onpointerdown={(e) => e.stopPropagation()}>{OSM_ATTRIBUTION}</a>
	{/if}
	{#if geoFailed}
		<div class="loading">
			<p>The map didn't load. Check your connection.</p>
			<button type="button" class="btn sm" onclick={() => geoTry++}>Try again</button>
		</div>
	{:else if !ready}
		<div class="loading">Loading the city…</div>
	{:else if !modelsIn && progress.total > 0 && progress.done < progress.total}
		<div class="progress" role="status">Building the city… {progress.done}/{progress.total}</div>
	{/if}
</div>

<style>
	.scene {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 320px;
		background: #9fd083;
		overflow: hidden;
	}
	.gl {
		position: absolute;
		inset: 0;
	}
	.scene :global(canvas) {
		display: block;
		width: 100% !important;
		height: 100% !important;
		cursor: grab;
	}
	.scene :global(canvas:active) {
		cursor: grabbing;
	}
	.labels {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
	}
	.pill {
		position: absolute;
		top: 0;
		left: 0;
		pointer-events: auto;
		will-change: transform;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 5px 10px 5px 8px;
		border-radius: 999px;
		border: 0;
		background: rgba(255, 255, 255, 0.95);
		color: #1d2433;
		font: 600 11.5px var(--font-body);
		white-space: nowrap;
		box-shadow: 0 4px 10px rgba(0, 0, 0, 0.18), 0 1px 2px rgba(0, 0, 0, 0.12);
		cursor: pointer;
		/* the page never scrolls from a pill: a drag on it pans the map instead (see pillDown) */
		touch-action: none;
	}
	/* a bigger tap zone than the pill itself (about 38px tall) */
	.pill::after {
		content: '';
		position: absolute;
		/* a 44 px tap zone round the 25 px pill (SIM-SPEC §7.3) */
		inset: -10px -6px;
		border-radius: 999px;
	}
	.pill .em {
		font-size: 13px;
		line-height: 1;
	}
	.pill:hover {
		background: #fff;
	}
	.pill.on {
		background: var(--accent);
		color: #fff;
	}
	.pill.me {
		background: #1d2433;
		color: #fff;
		box-shadow: 0 0 0 2px #22b573, 0 4px 10px rgba(0, 0, 0, 0.25);
	}
	.pill.me .you {
		font-weight: 700;
		font-size: 10px;
		color: #22b573;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	/* house pins: yours carry the stencil or the agent's board; other players' are quieter */
	.pill.house {
		background: #fff8e7;
		color: #3b2a12;
		font-weight: 700;
	}
	.pill.house.mine {
		background: #fff;
		box-shadow: 0 0 0 2px #c2410c, 0 4px 10px rgba(0, 0, 0, 0.2);
	}
	.pill .stencil {
		padding: 1px 5px;
		border: 1.5px solid #c4262c;
		border-radius: 3px;
		color: #c4262c;
		font: 900 9px 'Courier New', ui-monospace, monospace;
		letter-spacing: 0.04em;
		transform: rotate(-3deg);
	}
	.pill .tolet {
		padding: 1px 5px;
		border-radius: 3px;
		background: #fff;
		border: 1px solid #111827;
		color: #c4262c;
		font: 900 9px var(--font-display);
	}
	.pill.hiddenpill {
		visibility: hidden;
	}
	/* a lot's icon pill (CITY-ALIVE §7.3): 28 x 26, a 44 px tap zone */
	.pill.lotpill {
		height: 26px;
		min-width: 28px;
		padding: 0 7px;
		justify-content: center;
		gap: 3px;
	}
	.pill.lotpill::after {
		inset: -9px;
	}
	.pill.lotpill .em {
		font-size: 14px;
	}
	/* closed: a dimmed pill and "zZ" (the word "closed" is in its label) */
	.pill.closed:not(.on):not(.me) {
		background: rgba(255, 255, 255, 0.62);
	}
	.pill.closed:not(.on):not(.me) .em {
		opacity: 0.5;
	}
	.pill .zz {
		font: 800 9px var(--font-body);
		color: #3b4352;
	}
	.pill.on .zz,
	.pill.me .zz {
		color: inherit;
	}
	.pill .n {
		font-size: 10px;
		font-weight: 700;
	}
	.pill .dot {
		position: absolute;
		top: -3px;
		right: -3px;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--bad);
		border: 2px solid #fff;
	}
	.pill .km {
		margin-left: 2px;
		padding: 1px 6px;
		border-radius: 999px;
		background: #eef1f5;
		color: #5a6573;
		font-size: 10px;
		font-weight: 700;
	}
	.pill .km .arrow {
		display: inline-block;
		margin-left: 1px;
	}
	.pill.on .km {
		background: rgba(255, 255, 255, 0.25);
		color: #fff;
	}
	/* a venue open over the map: the map rests out of sight (SIM-SPEC §9 rule 3) */
	.scene.paused .gl,
	.scene.paused .labels {
		visibility: hidden;
	}
	/* a venue open over the map: the drive's pill and bubble rest with it */
	.scene.paused :global(.drive-layer) {
		visibility: hidden;
	}
	/* a trip: the place pills step aside for the traveller */
	.scene.tripping .labels {
		visibility: hidden;
	}
	.trip-layer {
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
	}
	/* the drive view's layer (built by drive3d.ts): "📍 you" over your vehicle and one speech bubble (§2.7) */
	.scene :global(.drive-layer) {
		position: absolute;
		inset: 0;
		pointer-events: none;
		overflow: hidden;
	}
	.scene :global(.drive-layer[hidden]) {
		display: none;
	}
	.scene :global(.drive-layer .youpill),
	.scene :global(.drive-layer .bubble) {
		position: absolute;
		top: 0;
		left: 0;
		will-change: transform;
	}
	.scene :global(.drive-layer .youpill) {
		padding: 4px 10px;
		border-radius: 999px;
		background: #1d2433;
		color: #fff;
		font: 700 12px var(--font-body);
		white-space: nowrap;
		box-shadow: 0 0 0 2px #22b573, 0 4px 10px rgba(0, 0, 0, 0.25);
	}
	/* dark text on white, at most 220 px wide, a tail pointing down */
	.scene :global(.drive-layer .bubble) {
		max-width: 220px;
		padding: 6px 10px;
		border-radius: 12px;
		background: #fff;
		color: #1d2433;
		font: 600 13px/1.3 var(--font-body);
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.22);
		margin-top: -8px;
	}
	.scene :global(.drive-layer .bubble::after) {
		content: '';
		position: absolute;
		left: 50%;
		bottom: -6px;
		margin-left: -6px;
		border: 6px solid transparent;
		border-bottom: 0;
		border-top-color: #fff;
	}
	.trip-layer .youpill {
		position: absolute;
		top: 0;
		left: 0;
		padding: 4px 10px;
		border-radius: 999px;
		background: #1d2433;
		color: #fff;
		font: 700 12px var(--font-body);
		white-space: nowrap;
		box-shadow: 0 0 0 2px #22b573, 0 4px 10px rgba(0, 0, 0, 0.25);
		will-change: transform;
	}
	.trip-layer .skip {
		position: absolute;
		right: 12px;
		min-width: 88px;
		min-height: 44px;
		padding: 0 16px;
		border: 0;
		border-radius: 999px;
		background: rgba(29, 36, 51, 0.88);
		color: #fff;
		font: 700 14px var(--font-body);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
		pointer-events: auto;
		cursor: pointer;
	}
	.trip-layer .fade {
		position: absolute;
		inset: 0;
		background: var(--bg, #f4f1ea);
		opacity: 0;
		animation: tripfade 0.3s ease-in-out both;
	}
	@keyframes tripfade {
		0% { opacity: 0; }
		50% { opacity: 1; }
		100% { opacity: 0; }
	}
	/* the map data's credit (OpenStreetMap, ODbL): small, always on the map */
	.osm {
		position: absolute;
		right: 4px;
		bottom: 4px;
		/* after the trip layer in the page, at its level: the credit stays visible during trips too */
		z-index: 1;
		padding: 1px 6px;
		border-radius: 4px;
		background: rgba(255, 255, 255, 0.72);
		color: #3b4554;
		font: 500 10px/1.5 var(--font-body);
		text-decoration: none;
		white-space: nowrap;
	}
	.osm:hover {
		background: #fff;
		text-decoration: underline;
	}
	.loading {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 8px;
		text-align: center;
		color: #234;
		font-weight: 600;
		font-size: 0.9rem;
	}
	.progress {
		position: absolute;
		left: 50%;
		bottom: 14px;
		transform: translateX(-50%);
		padding: 6px 12px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.92);
		color: #1d2433;
		font: 600 11.5px var(--font-body);
		box-shadow: 0 4px 10px rgba(0, 0, 0, 0.15);
		pointer-events: none;
	}
</style>
