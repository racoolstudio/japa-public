<script lang="ts" module>
	/** live stages on the page: the last one to go frees the shared room caches (painters, piece atlas, templates) */
	let liveStages = 0;

	/** a home sequence the editor asks for (SIM-SPEC §3.5); `post` sends the action, `away` walks in from the door first */
	export interface UseRequest {
		use: import('#lib/sim/contract.ts').HomeUse;
		/** a piece id or a fixed prop's id; null: the floor of your corner */
		piece: number | null;
		/** sends the action; `land` applies its answer (the toast, the page data): the stage calls it when the thing is seen done */
		post: () => Promise<{ ok: boolean; gain?: number; land?: () => Promise<void> }>;
		away?: boolean;
	}
	/** seat heights (metres) of what you can sit on, by key */
	export const SEAT_Y: Record<string, number> = { plasticChair: 0.44, armchair: 0.48, nylonSofa: 0.5, sofa: 0.51, sectional: 0.5, owambeChairs: 0.47, dining: 0.46, beanBag: 0.32, hostSofa: 0.51, recliner: 0.5, bibleStool: 0.4, desk: 0.48, wfhDesk: 0.48 };
	/** the top of what you lie on, by key */
	export const LIE_Y: Record<string, number> = { mat: 0.03, mattress: 0.2, foam66: 0.35, bed: 0.52, bedOrtho: 0.56, bedKing: 0.62, airbed: 0.22, flatpackBed: 0.4, hostFoam: 0.35, hostSofa: 0.5 };
</script>

<script lang="ts">
	/**
	 * The live 3D room (HOME-SPEC §6.5, §6.6): an orthographic camera at pitch 35° with four yaw snaps
	 * (280 ms tween, cut-away walls recomputed at its midpoint), the room fitted with padding, zoom
	 * 1–2.6× and panning clamped to the room (wheel, pinch, one-finger drag on empty floor, right-drag).
	 * Picking uses the invisible proxies on layer 1 (wall and ceiling items first, then floor, then rugs).
	 * In Edit mode a piece is dragged on the floor plane (wall items on the back walls, window items to
	 * the nearest opening), snapped to cells and checked with room.ts canPlace, the same rule the server
	 * runs: green or red tiles, a solid or dashed outline, a tick or a cross, and the reason in a chip.
	 * The parent decides what a drop means; an invalid drop shakes back.
	 * Render on demand: one frame per change, a loop only during tweens and drags, ambient animation
	 * (fans, TV, the generator puff, rain) at 12 fps in View mode while visible, never on the low tier
	 * or with prefers-reduced-motion. Device tiers, context-loss fallback (`onfallback`), full disposal.
	 */
	import { onMount, untrack } from 'svelte';
	import { dev } from '$app/env';
	import type * as THREE_NS from 'three';
	import type { At, RoomView, Rot } from '#lib/game/homeTypes.ts';
	import { ABROAD_HOUSING } from '#lib/game/config.ts';
	import { itemOf, layerOf } from '#lib/game/home.ts';
	import { canPlace, cellsOf, COOKERS, isWindowKind, lightOn, shapeOf, type PlaceResult } from '#lib/game/room.ts';
	import { hobOf, setDoor } from '#lib/scene/pieces.ts';
	import { bake, basicMat, toonMat } from '#lib/game/toon.ts';
	import { dropOwner, standOwner, standOwnerKit } from '#lib/game/roomshot.ts';
	import { buildFigure, kitPolicy, noteRenderer } from '#lib/game/character.ts';
	import { CLIPS, PIECE_USES, type HomeUse, type SimClip } from '#lib/sim/contract.ts';
	import { FIXED_ID_BASE, FRONT, footprint, isFixedPieceId, walkGrid, type WalkGrid } from '#lib/game/room.ts';
	import type { Actor } from '#lib/scene/actor.ts';
	import { buildRoom, disposeRoomCaches, fitCamera, PITCH, viewYaw, type Ghost, type RoomHandle } from '#lib/scene/room3d.ts';
	// WALK MODE (owner, 14 Oct): the toggle, the stick and the action button (walk.ts loads with the first walk)
	import WalkHud, { type WalkAction, type WalkLayout } from '#lib/components/WalkHud.svelte';
	import type { WalkCtl, WalkGrid as WalkCells, WalkInput } from '#lib/scene/walk.ts';
	import { devicePrefs, loadDevicePrefs, setWalk, walkHintSeen } from '#lib/client/devicePrefs.svelte.ts';
	import { step as footstep } from '#lib/client/sound.svelte.ts';
	import { floorSurface } from '#lib/client/placeSound.ts';

	type Tier = 'high' | 'low';
	/** a room with less free floor than this (m², before the figure's width is taken off its lanes) is a closet: no Walk offered */
	const ROOM_TIGHT = 5;
	/** the walk grid's floor under this (m²) cannot be walked: the stage says so and stays in Tap */
	const WALK_MIN = 3;
	type Cell = [number, number];
	type Fallback = 'lost' | 'unsupported';
	interface Props {
		view: RoomView;
		/** 'view': drag pans, tap picks. 'edit': pieces drag, a tap on a free cell is `ontapcell` */
		mode?: 'view' | 'edit';
		/** the selected piece (outlined); dragging starts on any piece in Edit mode */
		selected?: number | null;
		/** try-before-you-buy pieces (tmp < 0) */
		ghosts?: Ghost[];
		/** view snap 0–3 (bindable); the stage's own rotate button turns it */
		yaw?: number;
		/** device tier: auto (HOME-SPEC §6.5 rules), or forced */
		tier?: 'auto' | Tier;
		/** winter abroad: shorter days, snow on the windows */
		winter?: boolean;
		/** the clock (ms); null follows the real clock, re-read once a minute */
		now?: number | null;
		/** grid power; null = the city's schedule (lightOn with `policy`) */
		powerOn?: boolean | null;
		policy?: string | null;
		/** show the owner (view.look) by the main door */
		owner?: boolean;
		/** the rotate-view button, bottom-left */
		controls?: boolean;
		/** extra room under the room for a dock over the canvas, as a share of its height */
		dock?: number;
		/** 'zoom': the wheel zooms (the editor, a visit). 'ctrl': only Ctrl/⌘ + wheel or a trackpad pinch zooms; a plain wheel scrolls the page (a stage inside a scrolling list) */
		wheel?: 'zoom' | 'ctrl';
		/** aria-label override (default "Self-con in Yaba, 9 items, Style 47") */
		label?: string;
		class?: string;
		onpick?: (id: number | null, cell: Cell | null) => void;
		ondragmove?: (id: number, at: At, res: PlaceResult) => void;
		ondrop?: (id: number, at: At, res: PlaceResult) => void;
		ontapcell?: (cell: Cell) => void;
		/** a touch long-press (350 ms) on a piece: enter Edit with it selected */
		onlongpress?: (id: number) => void;
		/** WebGL is gone ('lost') or missing ('unsupported'): show List mode. null: it came back */
		onfallback?: (why: Fallback | null) => void;
		/** NEPA took light / the generator is carrying the room / night, after every time change */
		onstatus?: (s: { blackout: boolean; gen: boolean; night: boolean; rain?: boolean }) => void;
		onready?: () => void;
		/** the living avatar (SIM-SPEC §3.1): the owner wanders, sits and plays sequences instead of standing by the door */
		living?: boolean;
		/** the owner has a coat: in a winter without one, the living avatar idles shivering (§3.7) */
		coat?: boolean;
		/** pause the wandering (a card or a sheet is open) */
		hold?: boolean;
		/** a sequence started or ended (the editor shows the clock, the shift card) */
		onseq?: (s: { use: string; step: string } | null) => void;
		/**
		 * WORK-SPEC §2.16.16 (R1): the creator's shift running now, so the room plays its routine (the ring light, the tripod,
		 * a seat) on the shift's own timeline; absent: the old loop (talking at the ring light)
		 */
		work?: import('#lib/game/routine/schedule.ts').ShiftRef | null;
		/** the routine's beat and event sentences for the shift card's live region (WorkOverlay `say`) */
		onsay?: (text: string, kind: 'event' | 'beat' | 'close', id?: string) => void;
		/** WALK MODE (owner, 14 Oct): the 🎮 Walk / 👆 Tap toggle on this stage (your room in View mode, a visit) */
		walkable?: boolean;
		/** the big button for what you stand by: a piece's id (yours or a fixed prop), the main door, or nothing */
		walkAct?: (near: number | 'door' | null) => WalkAction | null;
		/** who walks on a visit (no living avatar here): your own look */
		walker?: RoomView['look'] | null;
		/** the toggle's distance from the stage's top (px; a page with its own line up there moves it down) */
		walkTop?: number;
		/** a column of the page's own buttons down the right edge (px wide): on a short stage the action button stands clear of it */
		walkClearR?: number;
	}
	let {
		view,
		mode = 'view',
		selected = null,
		ghosts = [],
		yaw = $bindable(0),
		tier = 'auto',
		winter = false,
		now = null,
		powerOn = null,
		policy = null,
		owner = true,
		controls = true,
		dock = 0,
		wheel: wheelMode = 'zoom',
		label,
		class: cls = '',
		onpick,
		ondragmove,
		ondrop,
		ontapcell,
		onlongpress,
		onfallback,
		onstatus,
		onready,
		living = false,
		coat = true,
		hold = false,
		onseq,
		work = null,
		onsay,
		walkable = false,
		walkAct,
		walker = null,
		walkTop = 10,
		walkClearR = 0
	}: Props = $props();

	const PI = Math.PI;
	const TWEEN_MS = 280;
	const ZOOM_MIN = 1, ZOOM_MAX = 2.6;
	const TAP_PX = 8, LONG_MS = 350, TOUCH_LIFT = 56;
	const OK_C = 0x22b573, BAD_C = 0xef5a6f, SEL_C = 0x2f7de1;

	interface Mods { THREE: typeof THREE_NS; RoundedBoxGeometry: typeof import('three/addons/geometries/RoundedBoxGeometry.js').RoundedBoxGeometry }
	interface Ctl {
		setView(v: RoomView): void;
		setGhosts(g: Ghost[]): void;
		setMode(m: 'view' | 'edit'): void;
		select(id: number | null): void;
		turn(i: number): void;
		setClock(t: number | null, p: boolean | null): void;
		setOwner(on: boolean): void;
		setDock(d: number): void;
		resync(): void;
		setHold(on: boolean): void;
		useSeq(r: UseRequest): Promise<boolean>;
		skipSeq(): void;
		walk(on: boolean): void;
	}

	let host: HTMLDivElement;
	let glHost: HTMLDivElement;
	let mods = $state<Mods | null>(null);
	let ctl: Ctl | null = null;
	let ready = $state(false);
	let failed = $state<Fallback | null>(null);
	let usedTier = $state<Tier>('high');
	let chip = $state<{ x: number; y: number; text: string; ok: boolean } | null>(null);
	let hud = $state({ shape: '', variant: '', window: '', calls: 0, tris: 0, blackout: false, gen: false, night: false });

	const housingName = $derived(ABROAD_HOUSING[view.city]?.[view.housing]?.name ?? view.housing);
	const aria = $derived(label ?? `${housingName.replace(/, /, ' in ')}, ${view.pieces.length} ${view.pieces.length === 1 ? 'item' : 'items'}, Style ${view.style}`);

	/** puts the room back where `view` and `ghosts` say (after a drop the parent did not take) */
	export function resync() {
		ctl?.resync();
	}
	/** plays a home sequence (SIM-SPEC §3.5): walk to the piece, do the thing, post the action; resolves with whether it went through */
	export function useSeq(r: UseRequest): Promise<boolean> {
		return ctl ? ctl.useSeq(r) : r.post().then((x) => x.ok);
	}
	/** ends the running sequence (jumps to its end state; the creator's shift goes back to the room) */
	export function skipSeq() {
		ctl?.skipSeq();
	}
	/** the creator's routine hook while it runs (WORK-SPEC §2.18; RoomEditor's WorkOverlay calls it), else null */
	let rtHook = $state.raw<import('#lib/sim/contract.ts').RoutineHook | null>(null);
	export function routineHook() {
		return rtHook;
	}
	/** the routine's one speech bubble (§2.7; aria-hidden) */
	let bubbleEl = $state<HTMLElement | null>(null);
	/** the running sequence, for the overlays and the dev hook */
	let seqNow = $state<{ use: string; step: string } | null>(null);
	let overlay = $state<{ clock: { gain: number; t0: number } | null; bath: boolean; drops: { x: number; y: number } | null; zzz: { x: number; y: number } | null; rec: { x: number; y: number } | null; puff: { x: number; y: number } | null; sparkle: { x: number; y: number; id: number } | null; steam?: { x: number; y: number } | null }>({ clock: null, bath: false, drops: null, zzz: null, rec: null, puff: null, sparkle: null, steam: null });

	// ------------------------------------------------------------ WALK MODE (owner, 14 Oct: "a POV and control like a normal mobile game")
	/** the toggle shows: walkable here (View mode, a visit), 3D on, not the low tier */
	const walkCan = $derived(walkable && ready && !failed && usedTier !== 'low');
	const walkOn = $derived(walkCan && devicePrefs.walk);
	/** the walkable floor once the pieces and the people's room are taken off (m², the 10 cm grid's cells): a closet cannot be walked */
	let walkTight = $state(false);
	/** the room's own free floor before that (m²: its 0.5 m cells that the door reaches), known as soon as the room is built */
	let roomFloor = $state(99);
	/** the creator's shift: the routine has you (Walk waits, as Tap) */
	const walkPause = $derived(walkOn ? (seqNow?.use === 'work' || !!work ? 'On shift: you are working' : walkTight ? 'Too cramped to walk here: tap a spot' : null) : null);
	let stageW = $state(0), stageH = $state(0);
	let walkInput = $state.raw<WalkInput | null>(null);
	/** what you stand by: a piece's id, the main door, or nothing */
	let walkNear = $state<number | 'door' | null>(null);
	/** the big button (none while a sequence plays: you are doing the thing) */
	const walkActNow = $derived(walkOn && !walkPause && walkNear !== null && !seqNow ? (walkAct?.(walkNear) ?? null) : null);
	let walkHintNow = $state(false);
	let reducedNow = $state(false);
	$effect(() => {
		if (!walkCan || reducedNow || roomFloor < ROOM_TIGHT) return;
		untrack(() => {
			loadDevicePrefs();
			if (devicePrefs.walkHint || devicePrefs.walk || walkHintNow) return;
			walkHintNow = true;
			walkHintSeen();
			setTimeout(() => (walkHintNow = false), 12_000);
		});
	});
	$effect(() => {
		const on = walkOn && !walkPause, r = ready;
		untrack(() => ctl?.walk(r && on));
	});
	function toggleWalk(on: boolean) {
		walkHintNow = false;
		if (on !== devicePrefs.walk) setWalk(on);
	}
	// (a short stage: the page's quick bar runs down the right edge to the bottom, so the button stands left of it; "…" sits
	// above the button, clear of the checklist pill at the bottom left)
	const walkLayout: WalkLayout = $derived({ touch: 'inset:0', toggle: `top:${walkTop}px;left:10px`, hint: `top:${walkTop + 52}px;left:10px`, act: `right:${walkClearR && stageH < 500 ? walkClearR : 10}px;bottom:12px`, line: 'left:50%;transform:translateX(-50%);bottom:64px', rest: 168, stack: true });

	onMount(() => {
		let gone = false;
		reducedNow = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
		loadDevicePrefs();
		(async () => {
			try {
				const THREE = await import('three');
				const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js');
				if (!gone) mods = { THREE, RoundedBoxGeometry };
			} catch {
				if (!gone) fail('unsupported');
			}
		})();
		return () => {
			gone = true;
		};
	});

	function fail(why: Fallback | null) {
		failed = why;
		onfallback?.(why);
	}

	// tier and winter are build options: changing one rebuilds the stage
	$effect(() => {
		const m = mods, t = tier, w = winter;
		if (!m) return;
		return untrack(() => start(m, t, w));
	});
	$effect(() => {
		const v = view;
		untrack(() => ctl?.setView(v));
	});
	$effect(() => {
		const g = ghosts;
		untrack(() => ctl?.setGhosts(g));
	});
	$effect(() => {
		const m = mode;
		untrack(() => ctl?.setMode(m));
	});
	$effect(() => {
		const s = selected;
		untrack(() => ctl?.select(s));
	});
	$effect(() => {
		const y = yaw;
		untrack(() => ctl?.turn(y));
	});
	$effect(() => {
		const t = now, p = powerOn;
		void policy;
		untrack(() => ctl?.setClock(t, p));
	});
	$effect(() => {
		const o = owner;
		untrack(() => ctl?.setOwner(o));
	});
	$effect(() => {
		const d = dock;
		untrack(() => ctl?.setDock(d));
	});
	$effect(() => {
		const hd = hold;
		untrack(() => ctl?.setHold(hd));
	});

	function autoTier(): Tier {
		const n = navigator as Navigator & { deviceMemory?: number };
		if ((n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 3) return 'low';
		return 'high';
	}

	/** stable signatures, so an unchanged prop never rebuilds anything */
	const sigView = (v: RoomView) => JSON.stringify([v.city, v.housing, v.rev, v.paint, v.floor, v.feature, v.flavourClean, v.genOn, v.uni, v.pieces]);
	const sigGhosts = (g: Ghost[]) => JSON.stringify(g);
	const sigLook = (v: RoomView) => JSON.stringify(v.look);

	function start(m: Mods, tierIn: 'auto' | Tier, win: boolean) {
		const { THREE } = m;
		let stopped = false;
		let lost = false;
		let t = tierIn === 'auto' ? autoTier() : tierIn;

		// ---------------------------------------------------------- renderer
		let renderer: THREE_NS.WebGLRenderer;
		try {
			renderer = new THREE.WebGLRenderer({ antialias: t === 'high', powerPreference: 'default' });
		} catch {
			fail('unsupported');
			return () => {};
		}
		if (tierIn === 'auto' && renderer.capabilities.maxTextureSize < 4096) t = 'low';
		usedTier = t;
		let dpr = t === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
		renderer.setPixelRatio(dpr);
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		renderer.shadowMap.enabled = t === 'high';
		renderer.shadowMap.type = THREE.PCFShadowMap;
		renderer.shadowMap.autoUpdate = false;
		renderer.setClearColor(0x1b2333, 1);
		liveStages++;
		const canvas = renderer.domElement;
		canvas.style.touchAction = 'none';
		glHost.appendChild(canvas);

		// ---------------------------------------------------------- room, owner, overlays
		let current = view;
		/** SOUND (owner, 15 Oct): your figure's footfalls on this room's floor (Tap mode's walks and Walk mode) */
		const footfall = (run: boolean) => footstep(floorSurface(current.floor), run);
		let applied = { view: sigView(view), ghosts: sigGhosts(ghosts), look: sigLook(view) };
		let curGhosts = ghosts;
		let curMode = mode;
		let sel: number | null = selected;
		let dockShare = dock;
		let clockT: number | null = now;
		let clockP: boolean | null = powerOn;
		const timeNow = () => clockT ?? Date.now();
		const power = (tm: number) => clockP ?? lightOn(current.city, current.housing, policy, tm);
		const h: RoomHandle = buildRoom(THREE, current, { tier: t, winter: win, now: timeNow(), powerOn: power(timeNow()), RoundedBoxGeometry: m.RoundedBoxGeometry });
		h.setGhosts(curGhosts);
		let yawIdx = ((Math.round(yaw) % 4) + 4) % 4;
		if (yawIdx) h.setYaw(yawIdx);
		let fig: THREE_NS.Object3D | null = null;
		let ownerSeq = 0;
		/**
		 * The owner: the Blender character on a high-tier stage when the kit is wanted (character.ts
		 * kitPolicy), the procedural avatar otherwise or until the character arrives. With the kit most
		 * likely cached the door stays empty for a moment instead of flashing the old figure first.
		 */
		const placeOwner = (on: boolean) => {
			const mine = ++ownerSeq;
			dropOwner(fig);
			fig = null;
			if (live) { placeLiving(on); return; }
			if (!on) return;
			if (t === 'high') noteRenderer(renderer);
			const pol = t === 'high' ? kitPolicy() : null;
			if (!pol?.use) { fig = standOwner(THREE, h, current.look, viewYaw(yawIdx)); return; }
			// (called from callbacks only: placeOwner runs before invalidate exists)
			const fallback = () => { if (!stopped && mine === ownerSeq && !fig) { fig = standOwner(THREE, h, current.look, viewYaw(yawIdx)); invalidate(); } };
			const early = pol.cached ? setTimeout(fallback, 1500) : null;
			if (!pol.cached) fig = standOwner(THREE, h, current.look, viewYaw(yawIdx));
			standOwnerKit(THREE, h, current.look, viewYaw(yawIdx), 30_000).then((k) => {
				if (early) clearTimeout(early);
				if (!k) { fallback(); return; }
				if (stopped || mine !== ownerSeq) { dropOwner(k); return; }
				dropOwner(fig);
				fig = k;
				syncOwner();
				invalidate();
			});
		};
		// ---------------------------------------------------------- the living avatar (SIM-SPEC §3.1, §3.5)
		const live = untrack(() => living);
		const rm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
		let actor: Actor | null = null;
		let actorSeq = 0;
		let grid: WalkGrid | null = null;
		let holdOn = untrack(() => hold);
		let wanderTimer = 0;
		let liveRaf = 0;
		let liveLast = 0;
		let idleTimer = 0;
		let seqBusy = false;
		let skipReq = false;
		let dimNow = 1, dimTo = 1;
		/** dev: the living avatar's own update time per frame (EMA, ms) */
		let avatarMs = 0;
		const CELLM = 0.5;
		const RX = () => h.root.position.x, RZ = () => h.root.position.z;
		// WALK MODE: the controller (made on the first walk), its 10 cm grid (again when the pieces move), the things to use
		let wk: WalkCtl | null = null;
		let wgrid: WalkCells | null = null;
		let walkLive = false;
		/** Walk is wanted (it goes live once the figure is here) */
		let walkWant = false;
		/** the scene's background before Walk painted a ceiling's colour over the open top */
		let bg0: THREE_NS.Scene['background'] | undefined;
		/** a visit's walker (no living avatar): your figure, in while Walk is on */
		let visitor = false;
		/** the pieces you can use and the main door, as floor rectangles (rebuilt with the grid) */
		let nearList: { id: number | 'door'; key?: string; x0: number; z0: number; x1: number; z1: number }[] | null = null;
		const regrid = () => {
			try { grid = walkGrid({ city: current.city, housing: current.housing, pieces: current.pieces }); } catch { grid = null; }
			wgrid = null;
			nearList = null;
			// (the pieces moved: the floor is counted again at the next walk)
			walkTight = false;
			roomFloor = grid ? grid.walk.reduce((n, x) => n + x, 0) * CELLM * CELLM : 99;
		};
		const cellXZ = (c: number): [number, number] => { const g = grid!; return [((c % g.w) + 0.5) * CELLM + RX(), (Math.floor(c / g.w) + 0.5) * CELLM + RZ()]; };
		const cellAtW = (x: number, z: number) => { const g = grid; if (!g) return -1; const cx = Math.floor((x - RX()) / CELLM), cz = Math.floor((z - RZ()) / CELLM); return cx < 0 || cz < 0 || cx >= g.w || cz >= g.d ? -1 : cz * g.w + cx; };
		const hasMine = () => !!grid && grid.zone.some((zn, c) => zn === 'mine' && grid!.walk[c]);
		/** cells the wander may pick: your corner in a shared home, else every free cell */
		const wanderable = (c: number) => !!grid && grid.walk[c] === 1 && (!hasMine() || grid.zone[c] === 'mine');
		/** breadth-first over free cells and through open doors; the corners of the path only */
		function pathCells(from: number, to: number): number[] | null {
			const g = grid;
			if (!g || from < 0 || to < 0) return null;
			if (from === to) return [];
			const prev = new Int32Array(g.w * g.d).fill(-1);
			const q = [from];
			prev[from] = from;
			for (let i = 0; i < q.length; i++) {
				const c = q[i];
				if (c === to) break;
				for (let r = 0; r < 4; r++) {
					const n = g.steps[c * 4 + r];
					if (n < 0 || prev[n] !== -1 || (!g.walk[n] && n !== to)) continue;
					prev[n] = c;
					q.push(n);
				}
			}
			if (prev[to] === -1) return null;
			const out: number[] = [];
			for (let c = to; c !== from; c = prev[c]) out.push(c);
			out.reverse();
			// keep the turns
			return out.filter((c, i) => {
				const a = i ? out[i - 1] : from, b = out[i + 1];
				if (b === undefined) return true;
				return b - c !== c - a;
			});
		}
		const nearestFree = (x: number, z: number): number => {
			const g = grid;
			if (!g) return -1;
			let best = -1, bd = Infinity;
			for (let c = 0; c < g.w * g.d; c++) {
				if (!g.walk[c]) continue;
				const [cx, cz] = cellXZ(c);
				const d = (cx - x) ** 2 + (cz - z) ** 2;
				if (d < bd) { bd = d; best = c; }
			}
			return best;
		};
		/** where the actor stands now, as a cell (snapped to a free one) */
		const actorCell = () => (actor ? (() => { const c = cellAtW(actor!.root.position.x, actor!.root.position.z); return c >= 0 && grid?.walk[c] ? c : nearestFree(actor!.root.position.x, actor!.root.position.z); })() : -1);
		async function walkCell(to: number, o: { speed?: number; maxMs?: number } = {}) {
			if (!actor || to < 0) return;
			// a hidden tab draws nothing: jump (like reduced motion)
			const fast = skipReq || !!rm?.matches || document.hidden;
			const [tx, tz] = cellXZ(to);
			if (fast) { actor.set(tx, tz, actor.yaw); return; }
			const cells = pathCells(actorCell(), to) ?? [to];
			kick();
			await actor.walk(cells.map(cellXZ), { speed: o.speed ?? 0.9, maxMs: o.maxMs });
		}
		const waitMs = (ms: number) => new Promise<void>((res) => {
			if (skipReq || rm?.matches || document.hidden) return res();
			const t0 = performance.now();
			const tick = () => (skipReq || performance.now() - t0 >= ms ? res() : setTimeout(tick, 50));
			setTimeout(tick, Math.min(ms, 50));
		});

		/** a piece's footprint, facing and kind, from the view (or the shape, for a fixed prop) */
		function pieceRef(id: number): { id: number; key: string; cells: number[]; cx: number; cz: number; ry: number; r: number; fw: number; fd: number; front: [number, number]; wall: number | null } | null {
			const g = grid;
			if (!g) return null;
			let key: string, x: number, z: number, r: number, fw = 1, fd = 1, wall: number | null = null;
			if (isFixedPieceId(id)) {
				const f = shapeOf(current.city, current.housing).fixed[FIXED_ID_BASE - id];
				if (!f) return null;
				key = f.key; [x, z, r] = f.at;
				if (f.fp[0] > 0 && f.fp[1] > 0) { fw = f.fp[0]; fd = f.fp[1]; } else wall = r;
			} else {
				const pc = current.pieces.find((q) => q.id === id);
				const it = pc ? itemOf(pc.key) : undefined;
				if (!pc || !it) return null;
				key = pc.key; [x, z, r] = pc.at;
				const layer = layerOf(it);
				if (layer === 'wall') { wall = r; fw = r % 2 ? 1 : Math.max(1, it.fp[0]); fd = r % 2 ? Math.max(1, it.fp[0]) : 1; }
				else [fw, fd] = footprint(it, r as 0 | 1 | 2 | 3);
			}
			const cells: number[] = [];
			for (let dz = 0; dz < fd; dz++) for (let dx = 0; dx < fw; dx++) if (x + dx >= 0 && z + dz >= 0 && x + dx < g.w && z + dz < g.d) cells.push((z + dz) * g.w + x + dx);
			const cx = (x + fw / 2) * CELLM + RX(), cz = (z + fd / 2) * CELLM + RZ();
			const ry = (-r * PI) / 2;
			return { id, key, cells, cx, cz, ry, r, fw, fd, front: [FRONT[r][0], FRONT[r][1]], wall };
		}
		const WALL_DIR: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
		/** the cell the avatar uses a piece from (in front of it, facing it; beds: the long side) and the way it faces */
		function useCell(ref: NonNullable<ReturnType<typeof pieceRef>>, side = false): { cell: number; face: number } {
			const g = grid!;
			const inside = new Set(ref.cells);
			const cand: number[] = [];
			const add = (c: number) => { if (c >= 0 && !inside.has(c) && g.walk[c] && !cand.includes(c)) cand.push(c); };
			if (ref.wall !== null) {
				// a wall item: the cells it hangs over, facing the wall
				for (const c of ref.cells) if (g.walk[c]) cand.push(c);
				const d = WALL_DIR[ref.wall];
				if (cand.length) {
					cand.sort((a, b) => { const [ax, az] = cellXZ(a), [bx, bz] = cellXZ(b); return (ax - ref.cx) ** 2 + (az - ref.cz) ** 2 - ((bx - ref.cx) ** 2 + (bz - ref.cz) ** 2); });
					return { cell: cand[0], face: Math.atan2(d[0], d[1]) };
				}
			}
			const [fx, fz] = ref.front;
			for (const c of ref.cells) {
				for (let r = 0; r < 4; r++) {
					const n = g.steps[c * 4 + r];
					if (n < 0) continue;
					const dx = WALL_DIR[r][0], dz = WALL_DIR[r][1];
					const isFront = dx === fx && dz === fz;
					const isSide = dx * fx + dz * fz === 0;
					if (side ? isSide : isFront) add(n);
				}
			}
			if (!cand.length) for (const c of ref.cells) for (let r = 0; r < 4; r++) add(g.steps[c * 4 + r]);
			if (!cand.length) { const c = nearestFree(ref.cx, ref.cz); cand.push(c); }
			cand.sort((a, b) => { const [ax, az] = cellXZ(a), [bx, bz] = cellXZ(b); return (ax - ref.cx) ** 2 + (az - ref.cz) ** 2 - ((bx - ref.cx) ** 2 + (bz - ref.cz) ** 2); });
			const [ux, uz] = cellXZ(cand[0]);
			return { cell: cand[0], face: Math.atan2(ref.cx - ux, ref.cz - uz) };
		}
		/** where you sit on a seat piece: on it, facing its front (the dining table's front chair faces the table; the desk's chair too) */
		function seatOf(ref: NonNullable<ReturnType<typeof pieceRef>>): { x: number; z: number; yaw: number; y: number } {
			const [fx, fz] = ref.front;
			const y = SEAT_Y[ref.key] ?? 0.45;
			if (ref.key === 'dining') return { x: ref.cx + fx * 0.62, z: ref.cz + fz * 0.62, yaw: ref.ry + PI, y };
			if (ref.key === 'desk' || ref.key === 'wfhDesk') return { x: ref.cx + fx * 0.2, z: ref.cz + fz * 0.2, yaw: ref.ry + PI, y };
			return { x: ref.cx + fx * 0.08, z: ref.cz + fz * 0.08, yaw: ref.ry, y };
		}
		const SITTABLE = new Set(['plasticChair', 'armchair', 'nylonSofa', 'sofa', 'sectional', 'owambeChairs', 'dining', 'beanBag', 'hostSofa', 'recliner']);
		/** placed seats (yours and the host's), nearest to a point first */
		function seatsNear(x: number, z: number): number[] {
			const ids: number[] = [];
			for (const pc of current.pieces) if (SITTABLE.has(pc.key)) ids.push(pc.id);
			shapeOf(current.city, current.housing).fixed.forEach((f, i) => { if (SITTABLE.has(f.key)) ids.push(FIXED_ID_BASE - i); });
			return ids.map((id) => ({ id, ref: pieceRef(id) })).filter((q) => q.ref).sort((a, b) => (a.ref!.cx - x) ** 2 + (a.ref!.cz - z) ** 2 - ((b.ref!.cx - x) ** 2 + (b.ref!.cz - z) ** 2)).map((q) => q.id);
		}
		/** a seat that faces a screen from 1 to 4.5 m away, the best placed first (update 3: Watch TV faces the screen) */
		function watchSeat(tv: NonNullable<ReturnType<typeof pieceRef>>): NonNullable<ReturnType<typeof pieceRef>> | null {
			let best: NonNullable<ReturnType<typeof pieceRef>> | null = null, bestS = -Infinity;
			for (const id of seatsNear(tv.cx, tv.cz)) {
				const sr = pieceRef(id);
				if (!sr || sr.key === 'dining') continue;
				const st = seatOf(sr), dx = tv.cx - st.x, dz = tv.cz - st.z, d = Math.hypot(dx, dz);
				const cosA = Math.cos(Math.atan2(dx, dz) - st.yaw), inFront = (st.x - tv.cx) * tv.front[0] + (st.z - tv.cz) * tv.front[1] > 0.3;
				if (d < 1 || d > 4.5 || cosA < 0.55 || !inFront) continue;
				const sc = cosA * 2 - Math.abs(d - 2.2) * 0.5;
				if (sc > bestS) { bestS = sc; best = sr; }
			}
			return best;
		}
		/** a free cell about 1.5 m straight in front of a screen (1-2 m, a cell either side), facing it */
		function watchSpot(tv: NonNullable<ReturnType<typeof pieceRef>>): { cell: number; face: number } | null {
			const g = grid;
			if (!g) return null;
			const [fx, fz] = tv.front, half = (fx ? tv.fw : tv.fd) * CELLM / 2;
			const from = actorCell();
			for (const dist of [1.5, 1.0, 2.0, 1.25, 1.75])
				for (const lat of [0, -0.5, 0.5]) {
					const x = tv.cx + fx * (half + dist) - fz * lat, z = tv.cz + fz * (half + dist) + fx * lat;
					const c = cellAtW(x, z);
					if (c < 0 || !g.walk[c] || (from >= 0 && c !== from && !pathCells(from, c))) continue;
					const [ux, uz] = cellXZ(c);
					return { cell: c, face: Math.atan2(tv.cx - ux, tv.cz - uz) };
				}
			return null;
		}
		/** the edge of a bed you can sit on to eat (Tunde's foam, a bed, the host's sofa is a seat already): the long side you reach */
		function bedEdge(): { cell: number; x: number; z: number; yaw: number; y: number } | null {
			const ids: number[] = [];
			for (const pc of current.pieces) if ((LIE_Y[pc.key] ?? 0) >= 0.3) ids.push(pc.id);
			shapeOf(current.city, current.housing).fixed.forEach((f, i) => { if ((LIE_Y[f.key] ?? 0) >= 0.3 && !SITTABLE.has(f.key)) ids.push(FIXED_ID_BASE - i); });
			const ax = actor?.root.position.x ?? 0, az = actor?.root.position.z ?? 0;
			let best: { cell: number; x: number; z: number; yaw: number; y: number } | null = null, bd = Infinity;
			for (const id of ids) {
				const br = pieceRef(id);
				if (!br) continue;
				const su = useCell(br, true);
				const [sx, sz] = cellXZ(su.cell);
				// the side axis is across the bed's front; sit 15 cm in from that edge, facing out
				const alongX = br.front[0] === 0, n = alongX ? Math.sign(sx - br.cx) || 1 : Math.sign(sz - br.cz) || 1;
				const half = (alongX ? br.fw : br.fd) * CELLM / 2 - 0.15;
				const x = alongX ? br.cx + n * half : sx, z = alongX ? sz : br.cz + n * half;
				const d = (x - ax) ** 2 + (z - az) ** 2;
				if (d < bd) { bd = d; best = { cell: su.cell, x, z, yaw: alongX ? (n > 0 ? PI / 2 : -PI / 2) : n > 0 ? 0 : PI, y: LIE_Y[br.key] ?? 0.35 }; }
			}
			return best;
		}
		/** the best piece for a quick-bar use: the best bed by sleep, the nearest stove, bucket... (null: the floor of your corner) */
		function bestFor(use: HomeUse): number | null {
			let best: number | null = null, score = -Infinity;
			const consider = (id: number, key: string) => {
				if (use === 'cook') {
					// the heat source the engine cooks on (room.ts cookerOf, by COOKERS rank), not the mortar or the kitchenette
					const ck = COOKERS[key];
					if (ck && -ck.rank > score) { score = -ck.rank; best = id; }
					return;
				}
				if (!(PIECE_USES[key] ?? []).includes(use)) return;
				const sc = use === 'sleep' ? (key === 'hostFoam' ? (itemOf('foam66')?.fx.sleep ?? 7) : (itemOf(key)?.fx.sleep ?? (key === 'hostSofa' ? 1.5 : 1))) : 1;
				if (sc > score) { score = sc; best = id; }
			};
			for (const pc of current.pieces) consider(pc.id, pc.key);
			shapeOf(current.city, current.housing).fixed.forEach((f, i) => consider(FIXED_ID_BASE - i, f.key));
			return best;
		}

		// the loop while the avatar walks or a sequence plays: 30 fps
		const kick = () => { if (!liveRaf && !stopped && !lost) liveRaf = requestAnimationFrame(liveFrame); };
		function liveFrame(ms: number) {
			liveRaf = 0;
			if (stopped || lost || !actor) return;
			const dt = liveLast ? Math.min(0.1, (ms - liveLast) / 1000) : 1 / 30;
			// the creator's routine: 20 fps while only loops play, 30 while you walk (WORK-SPEC §10)
			const fps = rt && !rt.busy() && !actor.busy() ? 20 : 30;
			if (liveLast && ms - liveLast < 1000 / (fps + 1)) { kick(); return; }
			liveLast = ms;
			const at0 = performance.now();
			// Walk: the stick moves you (before your clip advances), the camera follows; what you stand by
			if (walkLive && wk && wk.update(dt)) nearNow();
			actor.update(dt);
			if (rt) { rt.update(dt); rt.placeBubble(); }
			avatarMs = avatarMs ? avatarMs * 0.9 + (performance.now() - at0) * 0.1 : performance.now() - at0;
			if (dimNow !== dimTo) {
				dimNow += Math.sign(dimTo - dimNow) * Math.min(Math.abs(dimTo - dimNow), dt / 0.6);
				h.setDim(dimNow);
			}
			stepKitchen(dt);
			if (seqBusy || overlay.zzz || overlay.rec || overlay.puff || overlay.drops || overlay.steam) placeOverlays();
			invalidate();
			if ((actor.busy() || seqBusy || dimNow !== dimTo || (walkLive && wk?.busy())) && !document.hidden) kick();
			else liveLast = 0;
		}
		const headAt = () => {
			if (!actor) return null;
			const v = new THREE.Vector3(actor.root.position.x, actor.pose === 'lie' ? (overlayY ?? 0.6) + 0.5 : actor.height + 0.25, actor.root.position.z).project(viewCam());
			const r = canvas.getBoundingClientRect(), hr = host.getBoundingClientRect();
			return { x: r.left - hr.left + (v.x * 0.5 + 0.5) * r.width, y: r.top - hr.top + (-v.y * 0.5 + 0.5) * r.height };
		};
		let overlayY: number | null = null;
		function placeOverlays() {
			const p = headAt();
			if (!p) return;
			if (overlay.zzz) overlay.zzz = p;
			if (overlay.drops) overlay.drops = p;
			if (overlay.rec) overlay.rec = p;
			if (overlay.puff) overlay.puff = p;
			if (overlay.steam && pot) {
				const v = tmpV.copy(pot.position);
				v.y += potTop;
				v.project(viewCam());
				const r = canvas.getBoundingClientRect(), hr = host.getBoundingClientRect();
				overlay.steam = { x: r.left - hr.left + (v.x * 0.5 + 0.5) * r.width, y: r.top - hr.top + (-v.y * 0.5 + 0.5) * r.height };
			}
		}
		// ------------------------------------------------------ the kitchen (update 3): a pot on the cooker, its flame, the steam, a fridge door
		const tmpV = new THREE.Vector3();
		let pot: THREE_NS.Group | null = null;
		let potFlame: THREE_NS.Object3D | null = null;
		let potTop = 0.16;
		let potT = 0;
		let potElectric = false;
		let door: { obj: THREE_NS.Object3D; k: number; to: number } | null = null;
		/** the pot (steel, lid, handles) and a ring of flames licking its sides, baked to two meshes; `withPot` false: steam only */
		function makePot(withPot: boolean, electric = false): THREE_NS.Group {
			const g = new THREE.Group();
			const add = (geo: THREE_NS.BufferGeometry, mat: THREE_NS.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); };
			if (withPot) {
				add(new THREE.CylinderGeometry(0.12, 0.105, 0.13, 14), toonMat(THREE, '#9ca3af'), 0, 0.065, 0);
				add(new THREE.CylinderGeometry(0.124, 0.124, 0.014, 14), toonMat(THREE, '#6b7280'), 0, 0.137, 0);
				add(new THREE.SphereGeometry(0.02, 8, 6), toonMat(THREE, '#1f2937'), 0, 0.152, 0);
				add(new THREE.BoxGeometry(0.05, 0.018, 0.03), toonMat(THREE, '#1f2937'), 0.145, 0.11, 0);
				add(new THREE.BoxGeometry(0.05, 0.018, 0.03), toonMat(THREE, '#1f2937'), -0.145, 0.11, 0);
				if (electric) {
					// an electric hob: its ring glows red round the pot's base (no flames)
					const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.012, 4, 24), basicMat(THREE, '#ef4444'));
					ring.rotation.x = Math.PI / 2;
					ring.position.y = 0.004;
					g.add(ring);
				} else
					for (let i = 0; i < 7; i++) {
						const a = (i / 7) * Math.PI * 2;
						add(new THREE.ConeGeometry(0.03, 0.08, 6), basicMat(THREE, i % 2 ? '#fbbf24' : '#f97316'), Math.sin(a) * 0.1, 0.02, Math.cos(a) * 0.1);
					}
			}
			const out = bake(THREE, g, { castShadow: false });
			out.name = 'stage-pot';
			return out;
		}
		/** a low wooden stool (the eat sequence pulls one up when the room has nothing to sit on) */
		const STOOL_Y = 0.44;
		function makeStool(): THREE_NS.Group {
			const g = new THREE.Group();
			const wood = toonMat(THREE, '#9a6b43'), dark = toonMat(THREE, '#7a4e2d');
			const top = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 12), wood);
			top.position.y = STOOL_Y - 0.02;
			g.add(top);
			for (let i = 0; i < 3; i++) {
				const a = (i / 3) * Math.PI * 2, leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, STOOL_Y - 0.04, 6), dark);
				leg.position.set(Math.sin(a) * 0.11, (STOOL_Y - 0.04) / 2, Math.cos(a) * 0.11);
				g.add(leg);
			}
			const out = bake(THREE, g);
			out.name = 'stage-stool';
			return out;
		}
		/** puts the pot on a cooker (its hob: pieces.ts hobOf), flames on; false when the cooker has no hob point */
		function cookOn(ref: NonNullable<ReturnType<typeof pieceRef>>): boolean {
			const W = (ref.r % 2 ? ref.fd : ref.fw) * CELLM, D = (ref.r % 2 ? ref.fw : ref.fd) * CELLM;
			const hob = hobOf(ref.key, W, D);
			if (!hob) return false;
			cookDone();
			pot = makePot(hob.pot, !!hob.electric);
			potElectric = !!hob.electric;
			potTop = hob.pot ? 0.17 : 0.05;
			potFlame = pot.children.find((c) => c.userData.kind === 'e') ?? null;
			const [lx, ly, lz] = hob.at, c = Math.cos(ref.ry), sn = Math.sin(ref.ry);
			pot.position.set(ref.cx + lx * c + lz * sn, ly, ref.cz - lx * sn + lz * c);
			pot.scale.setScalar(rm?.matches || skipReq ? 1 : 0.01);
			h.scene.add(pot);
			potT = 0;
			overlay = { ...overlay, steam: { x: 0, y: 0 } };
			placeOverlays();
			return true;
		}
		/** the flame goes out (the pot stays, steaming, while you eat) */
		const flameOff = () => { if (potFlame) potFlame.visible = false; };
		/** the pot and the steam go; a fridge door left open shuts */
		function cookDone() {
			if (pot) {
				pot.removeFromParent();
				pot.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) m.geometry.dispose(); });
			}
			pot = null;
			potFlame = null;
			if (overlay.steam) overlay = { ...overlay, steam: null };
			if (door) { setDoor(door.obj, 0); door = null; }
		}
		/** opens (1) or shuts (0) a fridge's door over about a third of a second */
		function openDoor(id: number, to: number) {
			const obj = h.pieces.get(id);
			if (!obj || !obj.children.some((c) => c.userData.anim === 'door')) return;
			if (!door || door.obj !== obj) door = { obj, k: to ? 0 : 1, to };
			else door.to = to;
			if (rm?.matches || skipReq) { door.k = to; setDoor(obj, to); }
			kick();
		}
		/** per frame while a sequence plays: the pot grows in, the flames flicker (still under reduced motion), the door swings */
		function stepKitchen(dt: number) {
			if (pot) {
				potT += dt;
				const s = Math.min(1, pot.scale.x + dt * 5);
				if (s !== pot.scale.x) pot.scale.setScalar(s);
				if (potFlame && potFlame.visible && !rm?.matches && !potElectric) potFlame.scale.set(1, 0.75 + 0.3 * Math.abs(Math.sin(potT * 17)) + 0.15 * Math.sin(potT * 5.3), 1);
			}
			if (door && door.k !== door.to) {
				door.k += Math.sign(door.to - door.k) * Math.min(Math.abs(door.to - door.k), dt / 0.35);
				setDoor(door.obj, door.k);
				if (door.k === 0 && door.to === 0) door = null;
			}
		}
		// a kit figure idles at the ambient 12 fps while nothing else moves
		const syncIdle = () => {
			const want = !!actor && actor.kind === 'kit' && !stopped && !lost && curMode === 'view' && !document.hidden && t === 'high';
			if (want && !idleTimer) idleTimer = window.setInterval(() => { if (!liveRaf && actor) { actor.update(1 / 12); invalidate(); } }, 1000 / 12);
			else if (!want && idleTimer) { clearInterval(idleTimer); idleTimer = 0; }
		};
		const canWander = () => !!actor && live && !holdOn && curMode === 'view' && !document.hidden && !rm?.matches && !seqBusy && !!grid && !walkLive;
		function scheduleWander() {
			clearTimeout(wanderTimer);
			wanderTimer = 0;
			if (!canWander()) return;
			wanderTimer = window.setTimeout(wander, 8000 + Math.random() * 12000);
		}
		async function wander() {
			wanderTimer = 0;
			if (!canWander() || !actor) return;
			const my = actorSeq;
			const seats = seatsNear(actor.root.position.x, actor.root.position.z);
			if (seats.length && Math.random() < 0.3) {
				const ref = pieceRef(seats[Math.floor(Math.random() * Math.min(3, seats.length))]);
				if (ref) {
					const u = useCell(ref);
					await walkCell(u.cell);
					if (my !== actorSeq || !actor || seqBusy) return;
					const st = seatOf(ref);
					actor.place('sit', st.x, st.z, st.yaw, { y: st.y, ms: 350 });
					kick();
					await waitMs(6000 + Math.random() * 6000);
					if (my !== actorSeq || !actor || seqBusy) return;
					const [ux, uz] = cellXZ(u.cell);
					actor.place(actor.figure.character?.rest ?? 'idle', ux, uz, u.face + PI, { ms: 350 });
					kick();
				}
			} else {
				const g = grid!;
				const here = actorCell();
				const opts: number[] = [];
				for (let c = 0; c < g.w * g.d; c++) if (wanderable(c) && c !== here) opts.push(c);
				if (opts.length) {
					const to = opts[Math.floor(Math.random() * opts.length)];
					await walkCell(to, { speed: 0.9 });
				}
			}
			scheduleWander();
		}
		/** puts the living avatar in (or takes it out) */
		function placeLiving(on: boolean) {
			const mine = ++actorSeq;
			clearTimeout(wanderTimer);
			wanderTimer = 0;
			actor?.dispose();
			actor = null;
			syncIdle();
			if (!on) return;
			regrid();
			if (t === 'high') noteRenderer(renderer);
			const pol = t === 'high' ? kitPolicy() : null;
			const cold = untrack(() => ({ winter: win, coat }));
			// (WORK-SPEC §2.4: a procedural avatar keeps its two arms out of the bake, so it reaches, carries and holds a phone)
			const build = (kit: boolean) => buildFigure(THREE, current.look, { scale: 1.35, style: 'toon', castShadow: false, kit, wait: kit ? 30_000 : 0, merge: true, keepArms: true, winter: cold.winter, coat: cold.coat });
			const put = async (kit: boolean) => {
				const [A, f] = await Promise.all([import('#lib/scene/actor.ts'), build(kit)]);
				if (stopped || mine !== actorSeq) { f.dispose(); return; }
				if (kit && f.kind !== 'kit') { f.dispose(); return; }
				const prev = actor;
				const a = A.createActor(THREE, f, 1.35);
				a.onStep = footfall;
				h.scene.add(a.root);
				if (prev) {
					a.set(prev.root.position.x, prev.root.position.z, prev.yaw);
					if (prev.pose !== 'stand') a.play(prev.clip);
					prev.dispose();
				} else {
					const at = h.cellPos(h.entry[0], h.entry[1]);
					a.set(at.x, at.z, viewYaw(yawIdx));
				}
				actor = a;
				// Walk follows the new figure (the kit arrived), or goes live now that there is one
				if (walkLive) wk?.setActor(a);
				else if (walkWant) ctl?.walk(true);
				syncIdle();
				scheduleWander();
				invalidate();
			};
			void put(false).then(() => { if (pol?.use) void put(true); });
		}
		placeOwner(owner);
		/** the room moves the owner's spot off any piece put down on it */
		const syncOwner = () => {
			if (live) {
				regrid();
				if (actor && grid && !seqBusy) {
					const c = cellAtW(actor.root.position.x, actor.root.position.z);
					if (c < 0 || !grid.walk[c]) {
						const n = nearestFree(actor.root.position.x, actor.root.position.z);
						if (n >= 0) { const [x, z] = cellXZ(n); actor.set(x, z, actor.yaw); }
					}
				}
				return;
			}
			if (!fig) return;
			fig.position.copy(h.cellPos(h.entry[0], h.entry[1]));
			fig.updateMatrixWorld(true);
		};
		let showOwner = owner;

		// ---------------------------------------------------------- sequences (SIM-SPEC §3.5)
		const setSeq = (use: string | null, step = '') => {
			seqNow = use ? { use, step } : null;
			onseq?.(seqNow);
		};
		/**
		 * A home sequence (SIM-SPEC §3.5; G: made to read on a phone). The camera eases in on the avatar and
		 * follows it; the action posts as the walk starts, but its answer lands (the toast, the HUD) when
		 * the thing is done: sleep at the wake-up, the rest as they end; a refusal lands at once and the
		 * avatar shakes its head. Sleep: walk to the bed (the taped mat when squatting), lie down on it,
		 * the lights dim, zZz, the clock spins while the energy counts up, wake, get up beside it: about
		 * 5-6 s. Every step is skippable by a tap (the end state, then the result).
		 */
		async function runSeq(req: UseRequest): Promise<boolean> {
			if (!actor || !grid) return req.post().then(async (r) => { await r.land?.(); return r.ok; });
			const my = ++actorSeq;
			seqBusy = true;
			skipReq = false;
			clearTimeout(wanderTimer);
			wanderTimer = 0;
			const use = req.use;
			setSeq(use, 'walk');
			const sent = req.post();
			const a = actor;
			const alive = () => my === actorSeq && actor === a && !stopped;
			// coming home: in through the door first
			if (req.away) { const d = h.cellPos(h.entry[0], h.entry[1]); a.set(d.x, d.z + 0.6, PI); }
			setFocus(true);
			let id = req.piece ?? bestFor(use);
			let ref = id !== null ? pieceRef(id) : null;
			if (use === 'cook' && (!ref || !COOKERS[ref.key])) { const c = bestFor('cook'); if (c !== null) { id = c; ref = pieceRef(c); } }
			// watching: a seat that faces the screen, else a spot about 1.5 m in front of it (never its side)
			const tvSeat = use === 'watch' && ref ? watchSeat(ref) : null;
			const tvSpot = use === 'watch' && ref && !tvSeat ? watchSpot(ref) : null;
			// the net hangs over a bed: sleep on the bed under it
			if (ref && ref.key === 'net') { const bed = bestFor('sleep'); ref = bed !== null && bed !== id ? pieceRef(bed) : null; id = bed; }
			const corner = (): number => { const g = grid!; const here = actorCell(); let best = here; for (let c = 0; c < g.w * g.d; c++) if (wanderable(c)) { best = c; break; } return best; };
			const u = tvSeat ? useCell(tvSeat) : tvSpot ?? (ref ? useCell(ref, use === 'sleep' && ref.key !== 'mat') : { cell: corner(), face: 0 });
			kick();
			await walkCell(u.cell, { speed: 1.2, maxMs: use === 'sleep' ? 1700 : 2200 });
			if (!alive()) { void sent.then((r) => r.land?.()); return false; }
			a.face(u.face, 200);
			const r = await sent;
			if (!alive()) { await r.land?.(); return r.ok; }
			if (!r.ok) {
				await r.land?.();
				a.shake();
				kick();
				await waitMs(700);
				end();
				return false;
			}
			const [ux, uz] = cellXZ(u.cell);
			const ms = (x: number) => (skipReq || rm?.matches ? 0 : x);
			const stand = (t = 400) => { a.place(a.figure.character?.rest ?? 'idle', ux, uz, u.face, { ms: ms(t) }); kick(); };
			const nearSeat = () => { const sid = seatsNear(a.root.position.x, a.root.position.z)[0]; return sid !== undefined ? pieceRef(sid) : null; };
			/** sit on a seat piece, play a seated clip, then stand up in front of it */
			const sitThen = async (seat: NonNullable<ReturnType<typeof pieceRef>>, clip: SimClip, hold: number, walk = true) => {
				const su = useCell(seat);
				if (walk) await walkCell(su.cell, { speed: 1.2, maxMs: 1800 });
				if (!alive()) return false;
				const st = seatOf(seat);
				a.place(clip, st.x, st.z, st.yaw, { y: st.y, ms: ms(350) });
				kick();
				await waitMs(hold);
				const [sx, sz] = cellXZ(su.cell);
				a.place('idle', sx, sz, su.face + PI, { ms: ms(350) });
				kick();
				return true;
			};
			/** where you eat: the nearest seat (the dining table first), else the edge of a bed (Tunde's foam), else a low stool pulled up by the cooker; a bowl in hand */
			const eatSomewhere = async (hold: number, A2: typeof import('#lib/scene/actor.ts')): Promise<boolean> => {
				const bowl = A2.bowlProp(THREE);
				a.hold('L', bowl);
				const done = () => { a.hold('L', null); A2.disposeProp(bowl); };
				const seat = nearSeat();
				if (seat) { const ok = await sitThen(seat, 'sitEat', hold); done(); return ok; }
				const edge = bedEdge();
				if (edge) {
					await walkCell(edge.cell, { speed: 1.2, maxMs: 1800 });
					if (!alive()) { done(); return false; }
					a.place('sitEat', edge.x, edge.z, edge.yaw, { y: edge.y, ms: ms(350) });
					kick();
					await waitMs(hold);
					const [ex, ez] = cellXZ(edge.cell);
					a.place('idle', ex, ez, edge.yaw, { ms: ms(350) });
					kick();
					done();
					return true;
				}
				// nothing to sit on: a stool by the stove (no legs through the floor), facing the pot
				const stool = makeStool();
				const back = 0.12, sx = ux - Math.sin(u.face) * back, sz = uz - Math.cos(u.face) * back;
				stool.position.set(sx, 0, sz);
				stool.rotation.y = u.face;
				h.scene.add(stool);
				a.place('sitEat', sx, sz, u.face, { y: STOOL_Y, ms: ms(350) });
				kick();
				await waitMs(hold);
				done();
				stand();
				stool.removeFromParent();
				stool.traverse((o) => { const m = o as THREE_NS.Mesh; if (m.isMesh) m.geometry.dispose(); });
				return true;
			};
			switch (use) {
				case 'sleep': {
					setSeq(use, 'lie');
					const y = ref ? (LIE_Y[ref.key] ?? 0.5) : 0.02;
					overlayY = y;
					const yaw = ref ? ref.ry : u.face;
					let lx = ref ? ref.cx : ux, lz = ref ? ref.cz : uz;
					// keep the sleeper clear of props (the playtest saw legs through the wig stand's pole): when the feet or
					// the head end over a cell that is not the bed and not free, slide along the bed away from it (≤ 30 cm)
					if (ref && grid) {
						const ax = Math.sin(yaw), az = Math.cos(yaw), reach = 0.85 * (actor?.height ?? 1.62) / 1.62;
						const blocked = (x: number, z: number) => { const c = cellAtW(x, z); return c >= 0 && !grid!.walk[c] && !ref!.cells.includes(c); };
						for (const [sgn, step] of [[1, -0.1], [-1, 0.1]] as const)
							for (let k = 0; k < 3 && blocked(lx + ax * reach * sgn, lz + az * reach * sgn); k++) { lx += ax * step; lz += az * step; }
					}
					// onto the mattress, turning so the head is at the headboard, crossfading to sleep
					a.place('sleep', lx, lz, yaw, { y, ms: ms(600), fade: 0.4 });
					kick();
					await waitMs(500);
					// lights down, zZz, the clock runs while the energy counts up
					setSeq(use, 'sleep');
					dimTo = 0.25;
					overlay = { ...overlay, zzz: headAt(), clock: { gain: r.gain ?? 0, t0: performance.now() } };
					kick();
					await waitMs(2300);
					// wake: the stretch, the lights come back, the answer lands as you get up
					overlay = { ...overlay, clock: null };
					setSeq(use, 'wake');
					a.place('wake', lx, lz, yaw, { y, once: true, then: 'sleep', fade: 0.25 });
					dimTo = 1;
					kick();
					await waitMs(1000);
					overlay = { ...overlay, zzz: null };
					void r.land?.();
					setSeq(use, 'up');
					stand(550);
					await waitMs(600);
					break;
				}
				case 'cook': {
					// update 3: at the cooker, facing it, the pot goes on, the flames and the steam, a spoon stirring (~3.2 s);
					// then the flame goes out and you eat sitting down (a seat, a bed's edge, else the mat); the toast lands at the end
					setSeq(use, 'cook');
					const A2 = await import('#lib/scene/actor.ts');
					const spoon = A2.spoonProp(THREE);
					a.place('cook', ux, uz, u.face, { ms: 0 });
					a.hold('R', spoon);
					if (ref) cookOn(ref);
					kick();
					await waitMs(3200);
					a.hold('R', null);
					A2.disposeProp(spoon);
					flameOff();
					if (!alive()) return true;
					setSeq(use, 'eat');
					if (!(await eatSomewhere(2200, A2))) return true;
					break;
				}
				case 'eat': {
					// at the fridge the door opens first; you take something out, shut it, then eat sitting down
					setSeq(use, 'browse');
					const fridge = ref && ref.key !== 'dining' && !SITTABLE.has(ref.key) ? ref : null;
					if (fridge) openDoor(fridge.id, 1);
					a.place('browse', ux, uz, u.face);
					kick();
					await waitMs(1100);
					if (fridge) { openDoor(fridge.id, 0); await waitMs(350); }
					if (!alive()) return true;
					setSeq(use, 'eat');
					const A2 = await import('#lib/scene/actor.ts');
					if (ref && SITTABLE.has(ref.key)) {
						const bowl = A2.bowlProp(THREE);
						a.hold('L', bowl);
						const ok = await sitThen(ref, 'sitEat', 2200, false);
						a.hold('L', null);
						A2.disposeProp(bowl);
						if (!ok) return true;
					} else if (!(await eatSomewhere(2200, A2))) return true;
					break;
				}
				case 'bathe': {
					// at the bucket, the drum, the shower or the tap: the water comes down on you (you stay in view),
					// a cold one (no heater) makes you shiver; then you come out sparkling
					setSeq(use, 'bath');
					a.place(ref?.key === 'heater' || ref?.key === 'shower' ? 'idle' : 'shiver', ux, uz, u.face);
					overlay = { ...overlay, bath: true, drops: headAt() };
					kick();
					await waitMs(2000);
					overlay = { ...overlay, bath: false, drops: null, sparkle: { ...(headAt() ?? { x: 0, y: 0 }), id: performance.now() } };
					setSeq(use, 'fresh');
					a.place('cheer', ux, uz, u.face, { once: true });
					kick();
					await waitMs(1000);
					overlay = { ...overlay, sparkle: null };
					stand(0);
					break;
				}
				case 'watch':
				case 'play':
				case 'relax':
				case 'study': {
					const clip: SimClip = use === 'watch' || use === 'relax' ? 'sit' : 'sitType';
					// on the piece itself (a seat), at a desk's chair, else the nearest seat that faces it, else stand in front
					let seat = ref && (SITTABLE.has(ref.key) || ref.key === 'desk' || ref.key === 'wfhDesk') ? ref : null;
					if (!seat && use === 'watch') seat = tvSeat;
					if (!seat && ref && use === 'play') {
						const near = nearSeat();
						if (near) { const st = seatOf(near); const tv = Math.atan2(ref.cx - st.x, ref.cz - st.z); if (Math.cos(tv - st.yaw) > 0.3) seat = near; }
					}
					let prop: import('three').Object3D | null = null;
					if (use === 'play' && ref?.key === 'ps5') { const A2 = await import('#lib/scene/actor.ts'); prop = A2.padProp(THREE); a.hold('R', prop); }
					setSeq(use, clip);
					if (seat) { if (!(await sitThen(seat, clip, 3000, seat !== ref && seat !== tvSeat))) return true; }
					else {
						a.place(use === 'watch' ? 'idle' : clip, ux, uz, u.face, { y: clip === 'sitType' ? 0.15 : 0, ms: ms(250) });
						kick();
						await waitMs(3000);
						stand();
					}
					if (prop) { a.hold('R', null); (await import('#lib/scene/actor.ts')).disposeProp(prop); }
					break;
				}
				case 'listen': {
					setSeq(use, 'dance');
					a.place('dance', ux, uz, u.face);
					kick();
					await waitMs(3000);
					stand();
					break;
				}
				case 'pray': {
					// update 3 (owner): the prayer mat and the Qur'an stand get the real salah, one rak'ah (qiyam, ruku, i'tidal,
					// sujud, julus, sujud) that settles into the tashahhud; the Bible on the stool keeps the kneeling prayer.
					// The sujud reaches about 1 m ahead of the feet (forehead 0.94 m at this figure scale): on the mat you stand
					// near its foot facing its top; at the rehal you step back that far when the floor behind is free, else you
					// sit in the tashahhud before it (never the forehead through the stand)
					const SALAH_REACH = 0.94, HEEL = 0.2;
					let clip: SimClip = 'pray';
					let px = ux, pz = uz, pyaw = u.face;
					if (ref && ref.key === 'prayerMat') {
						clip = 'salah';
						// the mat's top (its ornament) is its local -z: face it, stand near the foot (local +z)
						pyaw = ref.ry + PI;
						const along = (Math.max(ref.fw, ref.fd) * CELLM) / 2 - 0.25;
						px = ref.cx + Math.sin(ref.ry) * along;
						pz = ref.cz + Math.cos(ref.ry) * along;
					} else if (ref && ref.key === 'quranRehal') {
						const fx = Math.sin(u.face), fz = Math.cos(u.face);
						// the use cell's centre is half a cell from the rehal's edge; back off until the forehead lands short of it
						const back = SALAH_REACH - CELLM / 2 + 0.05;
						const free = (d: number) => { const c = cellAtW(ux - fx * d, uz - fz * d); return c >= 0 && !!grid?.walk[c]; };
						if (free(back) && free(back + HEEL) && free(back / 2)) { clip = 'salah'; px = ux - fx * back; pz = uz - fz * back; }
						else clip = 'salahSit';
					}
					setSeq(use, clip);
					if (clip === 'salah') {
						a.place('salah', px, pz, pyaw, { ms: ms(400), once: true, then: 'salahSit' });
						kick();
						await waitMs(10_000);
						if (!alive()) return true;
						// settled in the tashahhud (its kneeling pose), a moment, then up
						a.place('salahSit', px, pz, pyaw);
						kick();
						await waitMs(1500);
					} else {
						a.place(clip, ux, uz, u.face);
						kick();
						await waitMs(3000);
					}
					stand();
					break;
				}
				case 'refuel': {
					setSeq(use, 'lift');
					a.place('lift', ux, uz, u.face);
					overlay = { ...overlay, puff: headAt() };
					kick();
					await waitMs(1800);
					overlay = { ...overlay, puff: null };
					stand();
					break;
				}
				case 'dress': {
					setSeq(use, 'browse');
					a.place('browse', ux, uz, u.face);
					kick();
					await waitMs(1200);
					stand();
					break;
				}
				case 'call': {
					setSeq(use, 'talk');
					const A2 = await import('#lib/scene/actor.ts');
					const phone = A2.phoneProp(THREE);
					a.hold('R', phone);
					a.place('talk', ux, uz, u.face);
					kick();
					await waitMs(2400);
					a.hold('R', null);
					A2.disposeProp(phone);
					stand();
					break;
				}
				case 'work': {
					setSeq(use, 'talk');
					a.place('talk', ux, uz, u.face);
					overlay = { ...overlay, rec: headAt() };
					kick();
					await r.land?.();
					// the creator's shift: its routine (WORK-SPEC §2.16.16) plays from the ring light until the editor ends it
					// (skipSeq); with no routine the avatar keeps talking at the ring light
					void startCreator({ x: ux, z: uz, yaw: u.face });
					return true;
				}
			}
			await r.land?.();
			end();
			return true;

			function end() {
				if (my !== actorSeq) return;
				seqBusy = false;
				skipReq = false;
				dimTo = 1;
				overlay = { clock: null, bath: false, drops: null, zzz: null, rec: null, puff: null, sparkle: null, steam: null };
				overlayY = null;
				cookDone();
				setSeq(null);
				setFocus(false);
				kick();
				scheduleWander();
			}
		}
		function skipSeq() {
			if (!seqBusy) return;
			skipReq = true;
			actor?.stop();
			if (seqNow?.use === 'work') {
				stopCreator();
				// the shift is over (or you left it): back to the room
				seqBusy = false;
				skipReq = false;
				overlay = { clock: null, bath: false, drops: null, zzz: null, rec: null, puff: null, sparkle: null, steam: null };
				cookDone();
				setSeq(null);
				setFocus(false);
				actor?.play(actor.figure.character?.rest ?? 'idle');
				scheduleWander();
				kick();
			}
		}

		// ------------------------------------------------------ the creator's routine (WORK-SPEC §2.16.16, builder R1)
		let rt: import('#lib/scene/routine3d.ts').RoutineStage | null = null;
		let rtFor = '';
		/** the routine from the ring light (or where you stand): a seat for editing, the tripod in front, the timeline's beats */
		async function startCreator(ring: { x: number; z: number; yaw: number }) {
			// (the editor sets `work` as it starts the sequence: give the prop a moment to arrive)
			let w = untrack(() => work);
			for (let i = 0; !w && i < 20 && !stopped; i++) { await new Promise((res) => setTimeout(res, 50)); w = untrack(() => work); }
			if (!w || !actor || !grid || stopped) return;
			const id = `${w.startedAt}:${w.job}`;
			if (rtFor === id && rt) return;
			stopCreator();
			rtFor = id;
			const [S, R3] = await Promise.all([import('#lib/game/routine/schedule.ts'), import('#lib/scene/routine3d.ts')]);
			const sess = await S.openSession(w);
			if (!sess || stopped || rtFor !== id || !actor) return;
			const lines = await S.loadLines(sess.routine, w.city);
			if (stopped || rtFor !== id || !actor) return;
			// a seat for editing: the nearest chair or sofa (sat on from in front), else a bed's edge, else where you stand
			const sid = seatsNear(ring.x, ring.z)[0];
			const sref = sid !== undefined ? pieceRef(sid) : null;
			let seat: { x: number; z: number; yaw: number | null; seat?: number; sx?: number; sz?: number } = { x: ring.x, z: ring.z, yaw: ring.yaw };
			if (sref) {
				const st = seatOf(sref), uc = useCell(sref), [ax, az] = cellXZ(uc.cell);
				seat = { x: ax, z: az, yaw: st.yaw, seat: st.y, sx: st.x, sz: st.z };
			} else {
				const be = bedEdge();
				if (be) { const [ax, az] = cellXZ(be.cell); seat = { x: ax, z: az, yaw: be.yaw, seat: be.y, sx: be.x, sz: be.z }; }
			}
			const g = grid;
			const ent = h.cellPos(h.entry[0], h.entry[1]);
			const hostR: import('#lib/scene/routine3d.ts').RoutineHost & { setPower(k: number): void } = {
				scene: h.scene,
				size: [g.w * CELLM, g.d * CELLM],
				free: (x, z) => { const c = cellAtW(x, z); return c >= 0 && !!grid?.walk[c]; },
				clamp: (x, z) => { const c = cellAtW(x, z); if (c >= 0 && grid?.walk[c]) return [x, z]; const n = nearestFree(x, z); return n >= 0 ? cellXZ(n) : [x, z]; },
				slot: () => null,
				entry: { from: [ent.x, ent.z + 0.6], to: [ent.x, ent.z] },
				setNight: () => {},
				// NEPA in the room: the lights dim (the room's own blackout and generator rules stay the clock's)
				setPower: (k) => { dimTo = Math.max(0.3, k); kick(); },
				path: (x0, z0, x1, z1) => { const c0 = cellAtW(x0, z0), c1 = cellAtW(x1, z1); const p = c0 >= 0 && c1 >= 0 ? pathCells(c0, c1) : null; return p ? [...p.slice(0, -1).map(cellXZ), [x1, z1]] : null; }
			};
			const v = new THREE.Vector3();
			const st = await R3.createRoutineStage({
				THREE, h: hostR, figs: h.scene as unknown as THREE_NS.Group, me: () => actor, sess, lines, tier: usedTier, reduced: !!rm?.matches, scale: 1.35, winter: false,
				maxCast: (w.lvl ?? 1) >= 4 ? 1 : 0,
				marks: { ring: { x: ring.x, z: ring.z, yaw: ring.yaw }, seat },
				npc: () => null,
				serverNow: () => Date.now() + (w.skew ?? 0),
				bubble: bubbleEl,
				project: (x, y, z, out) => { v.set(x, y, z).project(cam); const r = canvas.getBoundingClientRect(), hr = host.getBoundingClientRect(); out[0] = r.left - hr.left + (v.x * 0.5 + 0.5) * r.width; out[1] = r.top - hr.top + (-v.y * 0.5 + 0.5) * r.height; },
				band: () => [70, host.clientHeight - 70, host.clientWidth] as const,
				invalidate: () => kick(),
				say: (text, kind, sid2) => onsay?.(text, kind, sid2),
				onBeat: (b) => {
					// the REC card while recording (the existing overlay); the sparkle and the buzzing phone when the post went viral
					overlay = { ...overlay, rec: b.id === 'record' || b.id === 'other' || b.id === 'setup' ? headAt() : null };
					if (b.id === 'post' && w.hot) {
						const p0 = headAt();
						if (p0 && !rm?.matches) overlay = { ...overlay, sparkle: { ...p0, id: Date.now() } };
						rt?.bubble('you', 'The comments are mad!', 3500);
					}
				}
			});
			if (stopped || rtFor !== id) { st.dispose(); return; }
			rt = st;
			rtHook = st.hook;
			kick();
		}
		function stopCreator() {
			rtFor = '';
			rtHook = null;
			if (rt) { rt.dispose(); rt = null; }
		}

		// ------------------------------------------------------ WALK MODE: the grid, what you stand by, your walker on a visit
		/** the pieces you can use (yours and the fixed props) and the main door, as floor rectangles */
		function buildNear() {
			const out: NonNullable<typeof nearList> = [];
			const add = (id: number) => {
				const ref = pieceRef(id);
				if (!ref || !ref.cells.length || !grid) return;
				let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
				for (const cell of ref.cells) { const cx = cell % grid.w, cz = Math.floor(cell / grid.w); a = Math.min(a, cx); b = Math.max(b, cx); c = Math.min(c, cz); d = Math.max(d, cz); }
				out.push({ id, key: ref.key, x0: RX() + a * CELLM, z0: RZ() + c * CELLM, x1: RX() + (b + 1) * CELLM, z1: RZ() + (d + 1) * CELLM });
			};
			// (a visit: every piece, to see what it is and where it is sold; your room: what you can use)
			for (const pc of current.pieces) if (!live || (PIECE_USES[pc.key] ?? []).length) add(pc.id);
			if (live) shapeOf(current.city, current.housing).fixed.forEach((f, i) => { if ((PIECE_USES[f.key] ?? []).length) add(FIXED_ID_BASE - i); });
			const e = h.cellPos(h.entry[0], h.entry[1]);
			out.push({ id: 'door', x0: e.x - CELLM / 2, z0: e.z - CELLM / 2, x1: e.x + CELLM / 2, z1: e.z + CELLM / 2 });
			return out;
		}
		/** the nearest thing within about a metre of its edge (1.2 m from where you would use it); Svelte hears a change only */
		function nearNow() {
			if (!actor) return;
			const L = (nearList ??= buildNear());
			const px = actor.root.position.x, pz = actor.root.position.z;
			let best: number | 'door' | null = null, bd = 0.9;
			for (let i = 0; i < L.length; i++) {
				const r = L[i];
				const dx = Math.max(r.x0 - px, 0, px - r.x1), dz = Math.max(r.z0 - pz, 0, pz - r.z1);
				const d = Math.hypot(dx, dz) + (r.id === 'door' ? 0.2 : 0);
				if (d < bd) { bd = d; best = r.id; }
			}
			if (best !== walkNear) walkNear = best;
		}
		async function ensureWalk(): Promise<WalkCtl | null> {
			if (wk) return wk;
			const W3 = await import('#lib/scene/walk.ts');
			if (stopped || wk) return wk;
			const b = h.bounds;
			wk = W3.createWalk(THREE, {
				grid: () => {
					if (wgrid || !grid) return wgrid;
					const e = h.cellPos(h.entry[0], h.entry[1]);
					// (not the ghosts: pieces being tried, not in the room)
					wgrid = W3.roomGrid(THREE, grid, RX(), RZ(), CELLM, [...h.pieces].filter(([id]) => id > 0 || id <= FIXED_ID_BASE).map(([, ob]) => ob), [e.x, e.z]);
					return wgrid;
				},
				// the outer walls' inside faces (the room is centred on the origin, its walls 12 cm thick)
				box: { x0: b.min.x + 0.12, x1: b.max.x - 0.12, z0: b.min.z + 0.12, z1: b.max.z - 0.12 },
				view: yawIdx,
				// the walls the camera looks at stand full, the ones behind it drop to stubs (the tap view's own rule)
				setView: (i) => { yawIdx = i; angle = viewYaw(i); h.setYaw(i); yaw = i; invalidate(); },
				reduced: !!rm?.matches,
				canSteer: () => !seqBusy,
				onSteer: () => { clearTimeout(wanderTimer); wanderTimer = 0; },
				kick,
				dist: 3.2
			});
			wk.resize(width, height);
			return wk;
		}
		/** a visit: your figure comes in by the door while you walk (the room's owner keeps their place) */
		async function walkerIn(): Promise<void> {
			if (actor || live) return;
			visitor = true;
			const mine = ++actorSeq;
			if (t === 'high') noteRenderer(renderer);
			const look = untrack(() => walker) ?? current.look;
			const pol = t === 'high' ? kitPolicy() : null;
			const [A, f] = await Promise.all([import('#lib/scene/actor.ts'), buildFigure(THREE, look, { scale: 1.35, style: 'toon', castShadow: false, kit: !!pol?.use, wait: pol?.use ? 8000 : 0, merge: true })]);
			if (stopped || mine !== actorSeq || !visitor) { f.dispose(); return; }
			regrid();
			const a = A.createActor(THREE, f, 1.35);
			a.onStep = footfall;
			h.scene.add(a.root);
			const at = h.cellPos(h.entry[0], h.entry[1]);
			a.set(at.x, at.z, PI);
			actor = a;
			syncIdle();
		}
		function walkerOut() {
			if (!visitor) return;
			visitor = false;
			actorSeq++;
			actor?.dispose();
			actor = null;
			syncIdle();
		}

		const over = new THREE.Group();
		over.name = 'stage-overlay';
		h.scene.add(over);
		const tileGeo = new THREE.PlaneGeometry(0.44, 0.44).rotateX(-PI / 2);
		const tileMat = new THREE.MeshBasicMaterial({ color: OK_C, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
		const tiles = new THREE.InstancedMesh(tileGeo, tileMat, 96);
		tiles.count = 0;
		tiles.renderOrder = 3;
		tiles.frustumCulled = false;
		over.add(tiles);
		const lineGeo = new THREE.BufferGeometry();
		lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(15), 3));
		const solidMat = new THREE.LineBasicMaterial({ color: OK_C, depthTest: false, transparent: true });
		const dashMat = new THREE.LineDashedMaterial({ color: BAD_C, dashSize: 0.09, gapSize: 0.07, depthTest: false, transparent: true });
		const outline = new THREE.Line(lineGeo, solidMat);
		outline.renderOrder = 4;
		outline.frustumCulled = false;
		outline.visible = false;
		over.add(outline);
		const dropGeo = new THREE.BufferGeometry();
		dropGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
		const dropLine = new THREE.Line(dropGeo, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.08, gapSize: 0.06, depthTest: false, transparent: true, opacity: 0.9 }));
		dropLine.renderOrder = 4;
		dropLine.frustumCulled = false;
		dropLine.visible = false;
		over.add(dropLine);
		const badge = (good: boolean) => {
			const c = document.createElement('canvas');
			c.width = c.height = 64;
			const g = c.getContext('2d')!;
			g.fillStyle = good ? '#22b573' : '#ef5a6f';
			g.beginPath(); g.arc(32, 32, 29, 0, PI * 2); g.fill();
			g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.lineCap = 'round'; g.lineJoin = 'round';
			g.beginPath();
			if (good) { g.moveTo(18, 33); g.lineTo(28, 43); g.lineTo(46, 22); }
			else { g.moveTo(21, 21); g.lineTo(43, 43); g.moveTo(43, 21); g.lineTo(21, 43); }
			g.stroke();
			const tex = new THREE.CanvasTexture(c);
			tex.colorSpace = THREE.SRGBColorSpace;
			return tex;
		};
		const tickTex = badge(true), crossTex = badge(false);
		const signMat = new THREE.SpriteMaterial({ map: tickTex, depthTest: false, transparent: true });
		const sign = new THREE.Sprite(signMat);
		sign.renderOrder = 5;
		sign.scale.setScalar(0.34);
		sign.visible = false;
		over.add(sign);

		// ---------------------------------------------------------- camera and render on demand
		const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
		/** the camera drawing now: Walk's behind you, else the stage's own */
		const viewCam = (): THREE_NS.Camera => (walkLive && wk ? wk.cam : cam);
		let width = 1, height = 1;
		let angle = viewYaw(yawIdx);
		let tween: { from: number; delta: number; t0: number; idx: number; switched: boolean } | null = null;
		let zoom = 1;
		const pan: [number, number] = [0, 0];
		const size = h.bounds.getSize(new THREE.Vector3());
		const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
		let frames = 0;
		/** dev: the worst frame so far (a shadow-map refresh adds its own pass) */
		let peak = { calls: 0, tris: 0 };
		let raf = 0;
		let shotVersion = -1;
		let holdShadows = false;
		// a portrait phone fits the room by its width: a thinner margin there keeps it from looking small
		/**
		 * The sequence camera (G): while a home sequence plays the camera eases in on the avatar (about a
		 * third of the stage tall) and follows it to the bed, the stove, the bucket; afterwards it eases
		 * back to your own zoom and pan. `focusK` blends the two (0 yours, 1 on the avatar).
		 */
		let focusOn = false;
		let focusK = 0;
		let focusT = 0;
		const panF: [number, number] = [0, 0];
		const panB: [number, number] = [0, 0];
		const ndc0 = new THREE.Vector3();
		const ndc1 = new THREE.Vector3();
		const focusSettled = () => (focusOn ? focusK >= 1 : focusK <= 0);
		const stepFocus = (nowMs: number) => {
			if (focusSettled()) return;
			const k = reduced?.matches ? 1 : Math.min(1, (nowMs - focusT) / 550);
			const e = ease(k);
			focusK = focusOn ? Math.max(focusK, e) : Math.min(focusK, 1 - e);
		};
		const fitBase = (z: number, p: readonly [number, number]) => fitCamera(THREE, cam, h.bounds, angle, width / height, { pad: width / height < 0.9 ? 0.03 : 0.08, bottom: dockShare, zoom: z, pan: p as [number, number] });
		const fit = () => {
			if (focusK <= 0 || !actor) return fitBase(zoom, pan);
			// the avatar (the middle of a standing figure, a lying one's body) a little under the middle of the view
			const ax = actor.root.position.x, az = actor.root.position.z, ay = actor.pose === 'lie' ? 0.45 : 0.75;
			// (the frustum's size does not depend on zoom or pan: read it from the first fit)
			fitBase(zoom, panF);
			const zF = Math.max(zoom, Math.min(ZOOM_MAX, (0.34 * (cam.top - cam.bottom)) / (actor.height * Math.cos(PITCH))));
			const z = zoom + (zF - zoom) * focusK;
			cam.zoom = Math.max(0.2, z);
			cam.updateProjectionMatrix();
			// the point on the avatar's level under the spot it should be at; moving the pan by the gap puts
			// it there (orthographic: one step is exact)
			ndc1.set(0, -0.12, 0).unproject(cam);
			ndc0.set(0, -0.12, 1).unproject(cam);
			const dy = ndc0.y - ndc1.y;
			const t = Math.abs(dy) > 1e-6 ? (ay - ndc1.y) / dy : 0;
			const bx = ndc1.x + (ndc0.x - ndc1.x) * t, bz = ndc1.z + (ndc0.z - ndc1.z) * t;
			panF[0] += ax - bx;
			panF[1] += az - bz;
			panB[0] = pan[0] + (panF[0] - pan[0]) * focusK;
			panB[1] = pan[1] + (panF[1] - pan[1]) * focusK;
			return fitBase(z, panB);
		};
		/** eases the camera in on the avatar (a sequence starts) or back to your view (it ended) */
		const setFocus = (on: boolean) => {
			if (on === focusOn) return;
			focusOn = on;
			focusT = performance.now();
			if (on && focusK <= 0) { panF[0] = pan[0]; panF[1] = pan[1]; }
			invalidate();
		};
		const invalidate = () => {
			if (!raf && !stopped && !lost) raf = requestAnimationFrame(frame);
		};
		const clampPan = () => {
			const k = 1 - 1 / zoom;
			const lx = (size.x / 2) * k + 0.25, lz = (size.z / 2) * k + 0.25;
			pan[0] = Math.max(-lx, Math.min(lx, pan[0]));
			pan[1] = Math.max(-lz, Math.min(lz, pan[1]));
		};
		const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
		let shake: { obj: THREE_NS.Object3D; from: THREE_NS.Vector3; to: THREE_NS.Vector3; t0: number; id: number } | null = null;

		/** dev: the frame's script time (EMA, ms), the living avatar's budget check (§9: ≤ 6 ms under ×4 throttling) */
		let scriptMs = 0;
		/** dev: the slowest frame, and the sum and count, since resetStats() */
		let maxMs = 0, sumMs = 0, nMs = 0;
		function frame(nowMs: number) {
			raf = 0;
			if (stopped || lost) return;
			const st0 = performance.now();
			let more = false;
			if (tween) {
				const k = reduced?.matches ? 1 : Math.min(1, (nowMs - tween.t0) / TWEEN_MS);
				angle = tween.from + tween.delta * ease(k);
				if (k >= 0.5 && !tween.switched) {
					tween.switched = true;
					h.setYaw(tween.idx);
					// the owner turns to face the new view
					if (fig) { fig.rotation.y = viewYaw(tween.idx); fig.updateMatrixWorld(true); }
				}
				if (k >= 1) { angle = viewYaw(tween.idx); tween = null; }
				else more = true;
			}
			if (shake) {
				const k = Math.min(1, (nowMs - shake.t0) / 300);
				const e = ease(k);
				const s = Math.sin(k * PI * 6) * 0.07 * (1 - k);
				shake.obj.position.lerpVectors(shake.from, shake.to, e);
				shake.obj.position.x += Math.cos(angle) * s;
				shake.obj.position.z -= Math.sin(angle) * s;
				shake.obj.updateMatrix();
				shake.obj.updateMatrixWorld(true);
				if (k >= 1) {
					shake.obj.position.copy(shake.to);
					shake.obj.updateMatrix();
					shake.obj.updateMatrixWorld(true);
					shake = null;
					h.solo(null);
					drawSelection();
				} else more = true;
			}
			if (drag && edgePan()) more = true;
			stepFocus(nowMs);
			if (!focusSettled()) more = true;
			if (!walkLive) fit();
			if (h.version !== shotVersion && !holdShadows) {
				shotVersion = h.version;
				renderer.shadowMap.needsUpdate = true;
			}
			renderer.render(h.scene, viewCam());
			frames++;
			if (dev) {
				peak = { calls: Math.max(peak.calls, renderer.info.render.calls), tris: Math.max(peak.tris, renderer.info.render.triangles) };
				hud = { ...hud, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
			}
			placeChip();
			const spent = performance.now() - st0;
			scriptMs = scriptMs ? scriptMs * 0.9 + spent * 0.1 : spent;
			if (dev) { maxMs = Math.max(maxMs, spent); sumMs += spent; nMs++; }
			if (more) invalidate();
		}

		// ---------------------------------------------------------- ambient life: 12 fps in View mode while seen
		let onScreen = true;
		let ambient = 0;
		const t0 = performance.now();
		const syncAmbient = () => {
			const want = !stopped && !lost && curMode === 'view' && onScreen && !document.hidden && !reduced?.matches && t === 'high' && h.animates();
			if (want && !ambient) {
				ambient = window.setInterval(() => {
					h.tick((performance.now() - t0) / 1000);
					invalidate();
				}, 1000 / 12);
			} else if (!want && ambient) {
				clearInterval(ambient);
				ambient = 0;
			}
		};
		const io = new IntersectionObserver((es) => {
			onScreen = es.some((e) => e.isIntersecting);
			syncAmbient();
		});
		io.observe(host);
		const onVis = () => {
			syncAmbient();
			syncIdle();
			if (document.hidden) {
				clearTimeout(wanderTimer);
				wanderTimer = 0;
				// a hidden tab jumps a sequence to its end (it would hang on a walk that never draws)
				if (seqBusy && seqNow?.use !== 'work') skipSeq();
				else actor?.stop();
			} else scheduleWander();
		};
		document.addEventListener('visibilitychange', onVis);
		reduced?.addEventListener?.('change', onVis);

		// ---------------------------------------------------------- clock, NEPA, HUD state
		let lastStatus = '';
		const status = () => {
			const s = { ...h.state };
			hud = { ...hud, shape: h.info.shape, variant: h.info.variant, window: h.info.window, blackout: s.blackout, gen: s.gen, night: s.night };
			const k = `${s.blackout}|${s.gen}|${s.night}|${!!s.rain}`;
			if (k !== lastStatus) { lastStatus = k; onstatus?.(s); }
		};
		const applyClock = () => {
			const tm = timeNow();
			h.setTime(tm, power(tm));
			status();
			syncAmbient();
			invalidate();
		};
		const clock = window.setInterval(() => { if (clockT === null) applyClock(); }, 60_000);

		// ---------------------------------------------------------- picking
		const ray = new THREE.Raycaster();
		ray.layers.set(1);
		const ndc = new THREE.Vector2();
		const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
		const hitP = new THREE.Vector3();
		const aim = (cx: number, cy: number) => {
			const r = canvas.getBoundingClientRect();
			ndc.set(((cx - r.left) / r.width) * 2 - 1, -(((cy - r.top) / r.height) * 2 - 1));
			fit();
			ray.setFromCamera(ndc, cam);
		};
		const floorAt = (cx: number, cy: number): THREE_NS.Vector3 | null => {
			aim(cx, cy);
			return ray.ray.intersectPlane(floor, hitP) ? hitP.clone() : null;
		};
		const cellAtXY = (cx: number, cy: number): Cell | null => {
			const p = floorAt(cx, cy);
			if (!p) return null;
			const c = h.cellAt(p);
			const sh = shapeOf(current.city, current.housing);
			return c[0] >= 0 && c[1] >= 0 && c[0] < sh.w && c[1] < sh.d ? c : null;
		};
		const RANK: Record<string, number> = { wall: 0, ceiling: 0, window: 0, utility: 0, floor: 1, rug: 2 };
		interface Hit { id: number; key: string; layer: string }
		/** a second ray for the pieces' own meshes (layer 0), to settle what the pointer is really on */
		const exact = new THREE.Raycaster();
		/**
		 * The proxies (layer 1) say which pieces the ray passes; each one's own mesh then says whether it
		 * is really under the pointer. Of the real hits, the nearest solid one wins (a see-through
		 * mosquito net does not hide the bed under it; a ghost counts as solid); rugs only when nothing
		 * else is there. With no real hit (a near miss on something thin), the proxies decide: wall and
		 * ceiling items first, then floor items, then rugs (HOME-SPEC §6.5).
		 */
		const pick = (cx: number, cy: number): Hit | null => {
			aim(cx, cy);
			const hits = ray.intersectObjects(h.proxies, false);
			exact.ray.copy(ray.ray);
			exact.near = ray.near;
			exact.far = ray.far;
			let best: Hit | null = null, bestRank = 9;
			let solid: { hit: Hit; d: number } | null = null, clear: { hit: Hit; d: number } | null = null, rug: { hit: Hit; d: number } | null = null;
			const seen = new Set<number>();
			for (const x of hits) {
				const u = x.object.userData as { id: number; key: string; layer: string; ghost?: boolean; hidden?: boolean };
				if (u.hidden || seen.has(u.id)) continue;
				seen.add(u.id);
				const hit: Hit = { id: u.id, key: u.key, layer: u.layer };
				const rk = RANK[u.layer] ?? 1;
				if (rk < bestRank) { best = hit; bestRank = rk; }
				const obj = h.pieces.get(u.id);
				if (!obj) continue;
				const real = exact.intersectObject(obj, true)[0];
				if (!real) continue;
				const mat = (real.object as THREE_NS.Mesh).material as THREE_NS.Material | THREE_NS.Material[];
				const seeThrough = !u.ghost && (Array.isArray(mat) ? mat.every((m) => m.transparent) : mat.transparent);
				const c = { hit, d: real.distance };
				if (u.layer === 'rug') { if (!rug || c.d < rug.d) rug = c; }
				else if (seeThrough) { if (!clear || c.d < clear.d) clear = c; }
				else if (!solid || c.d < solid.d) solid = c;
			}
			const found = (solid ?? clear ?? rug)?.hit ?? best;
			if (found) return found;
			// nothing's box on the ray: a part that sticks out of its box (a pipe, a lamp's flex) still counts
			const shown = h.proxies.filter((x) => !x.userData.hidden).map((x) => h.pieces.get(x.userData.id as number)).filter((o): o is THREE_NS.Object3D => !!o);
			for (const x of exact.intersectObjects(shown, true)) {
				let o: THREE_NS.Object3D | null = x.object;
				while (o && o.userData.id === undefined) o = o.parent;
				const pr = o ? h.proxies.find((q) => q.userData.id === o!.userData.id) : null;
				if (pr) return { id: pr.userData.id as number, key: pr.userData.key as string, layer: pr.userData.layer as string };
			}
			return null;
		};

		// ---------------------------------------------------------- validity feedback
		const pieceOf = (id: number) => current.pieces.find((p) => p.id === id) ?? curGhosts.find((g) => g.tmp === id);
		const atOf = (id: number): At | null => { const p = pieceOf(id); return p ? [p.at[0], p.at[1], p.at[2]] : null; };
		const input = () => ({ city: current.city, housing: current.housing, pieces: [...current.pieces, ...curGhosts.map((g) => ({ id: g.tmp, key: g.key, at: g.at }))] });
		const m4 = new THREE.Matrix4();
		/** tiles under `cells`, an outline round them, and (while dragging) a tick or a cross over the piece */
		function feedback(cells: Cell[], color: number, ok: boolean | null, top: THREE_NS.Vector3 | null, dashed = false) {
			const root = h.root.position;
			const n = Math.min(cells.length, tiles.instanceMatrix.count);
			for (let i = 0; i < n; i++) {
				m4.makeTranslation(root.x + (cells[i][0] + 0.5) * 0.5, 0.02, root.z + (cells[i][1] + 0.5) * 0.5);
				tiles.setMatrixAt(i, m4);
			}
			tiles.count = n;
			tiles.instanceMatrix.needsUpdate = true;
			tileMat.color.setHex(color);
			if (n) {
				let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
				for (const [x, z] of cells) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); z0 = Math.min(z0, z); z1 = Math.max(z1, z + 1); }
				const ax = root.x + x0 * 0.5, bx = root.x + x1 * 0.5, az = root.z + z0 * 0.5, bz = root.z + z1 * 0.5, y = 0.03;
				const pos = lineGeo.getAttribute('position') as THREE_NS.BufferAttribute;
				[[ax, az], [bx, az], [bx, bz], [ax, bz], [ax, az]].forEach(([x, z], i) => pos.setXYZ(i, x, y, z));
				pos.needsUpdate = true;
				lineGeo.computeBoundingSphere();
				outline.material = dashed ? dashMat : solidMat;
				(outline.material as THREE_NS.LineBasicMaterial).color.setHex(color);
				if (dashed) outline.computeLineDistances();
				outline.visible = true;
			} else outline.visible = false;
			if (ok !== null && top) {
				signMat.map = ok ? tickTex : crossTex;
				sign.position.copy(top);
				sign.visible = true;
			} else sign.visible = false;
		}
		function clearFeedback() {
			tiles.count = 0;
			outline.visible = false;
			sign.visible = false;
			dropLine.visible = false;
			chip = null;
		}
		/** the selected piece: blue tiles and a solid outline */
		function drawSelection() {
			if (drag || shake) return;
			clearFeedback();
			if (sel === null || curMode !== 'edit') return;
			const at = atOf(sel), p = pieceOf(sel);
			if (!at || !p) return;
			feedback(cellsOf(p.key, at), SEL_C, null, null);
		}
		/** where the piece's tick sits: above its top */
		const topOf = (id: number) => {
			const o = h.pieces.get(id);
			if (!o) return null;
			const b = new THREE.Box3().setFromObject(o);
			if (b.isEmpty()) return o.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.6, 0));
			return new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y + 0.22, (b.min.z + b.max.z) / 2);
		};
		let chipWant: { text: string; ok: boolean } | null = null;
		function placeChip() {
			if (!chipWant || !sign.visible) { if (chip) chip = null; return; }
			const v = sign.position.clone().project(cam);
			const x = (v.x * 0.5 + 0.5) * width, y = (-v.y * 0.5 + 0.5) * height;
			chip = { x, y, text: chipWant.text, ok: chipWant.ok };
		}

		// ---------------------------------------------------------- dragging a piece
		interface Drag { id: number; key: string; layer: string; from: At; at: At; off: Cell; res: PlaceResult; touch: boolean; cx: number; cy: number }
		let drag: Drag | null = null;
		const winOps = () => shapeOf(current.city, current.housing).openings.map((o, i) => ({ o, i })).filter((x) => isWindowKind(x.o.kind));
		/** the `at` a drag at the pointer means, or null off the room */
		function dragAt(d: Drag, cx: number, cy: number): At | null {
			const y = d.touch ? cy - TOUCH_LIFT : cy;
			const it = itemOf(d.key);
			if (!it) return null;
			const root = h.root.position;
			if (d.layer === 'wall') {
				aim(cx, y);
				let best: { at: At; dist: number } | null = null;
				for (const f of h.backWalls()) {
					if (!ray.ray.intersectPlane(f.plane, hitP)) continue;
					const dist = hitP.distanceTo(ray.ray.origin);
					if (best && dist >= best.dist) continue;
					const along = Math.floor(((f.h ? hitP.x - root.x : hitP.z - root.z) / 0.5)) - (f.h ? d.off[0] : d.off[1]);
					if (!f.cells.includes(along)) continue;
					const r = f.r as Rot;
					const at: At = r === 0 ? [along, f.line, 0] : r === 2 ? [along, f.line - 1, 2] : r === 3 ? [f.line, along, 3] : [f.line - 1, along, 1];
					best = { at, dist };
				}
				return best?.at ?? null;
			}
			const p = floorAt(cx, y);
			if (!p) return null;
			if (d.layer === 'window') {
				let bi = -1, bd = Infinity;
				for (const { o, i } of winOps()) {
					const [[x0, z0], [x1, z1]] = o.seg;
					const wx = root.x + ((x0 + x1) / 2) * 0.5, wz = root.z + ((z0 + z1) / 2) * 0.5;
					const dd = Math.hypot(p.x - wx, p.z - wz);
					if (dd < bd) { bd = dd; bi = i; }
				}
				return bi >= 0 ? [bi, 0, d.at[2]] : null;
			}
			const c = h.cellAt(p);
			return [c[0] + d.off[0], c[1] + d.off[1], d.at[2]];
		}
		function startDrag(hit: Hit, cx: number, cy: number, touch: boolean): boolean {
			const from = atOf(hit.id);
			if (!from || hit.layer === 'utility') return false;
			let off: Cell = [0, 0];
			if (hit.layer === 'wall') {
				// keep the grab point along the wall
				const c = cellAtXY(cx, cy);
				off = c ? [Math.max(0, c[0] - from[0]), Math.max(0, c[1] - from[1])] : [0, 0];
				const len = Math.max(1, itemOf(hit.key)?.fp[0] ?? 1) - 1;
				off = [Math.min(off[0], len), Math.min(off[1], len)];
				if (from[2] % 2) off[0] = 0; else off[1] = 0;
			} else if (hit.layer !== 'window') {
				// the grab offset is taken at the finger itself; moves are cast from TOUCH_LIFT above it,
				// so on a phone the piece pops up to sit above the thumb instead of under it
				const p = floorAt(cx, cy);
				if (p) { const c = h.cellAt(p); off = [from[0] - c[0], from[1] - c[1]]; }
			}
			drag = { id: hit.id, key: hit.key, layer: hit.layer, from, at: from, off, res: { ok: true }, touch, cx, cy };
			holdShadows = true;
			h.solo(hit.id);
			dragTo(cx, cy, true);
			return true;
		}
		function dragTo(cx: number, cy: number, force = false) {
			const d = drag;
			if (!d) return;
			d.cx = cx; d.cy = cy;
			const at = dragAt(d, cx, cy);
			if (at && (force || at[0] !== d.at[0] || at[1] !== d.at[1] || at[2] !== d.at[2])) {
				d.at = at;
				d.res = canPlace(input(), { id: d.id, key: d.key }, at);
				h.move(d.id, at);
				ondragmove?.(d.id, at, d.res);
			}
			const top = topOf(d.id);
			feedback(cellsOf(d.key, d.at), d.res.ok ? OK_C : BAD_C, d.res.ok, top, !d.res.ok);
			chipWant = d.res.ok ? null : { text: d.res.reason, ok: false };
			// ceiling items: a dashed line down to the cells they cover
			const it = itemOf(d.key);
			if (it && layerOf(it) === 'ceiling' && top) {
				const pos = dropGeo.getAttribute('position') as THREE_NS.BufferAttribute;
				pos.setXYZ(0, top.x, top.y - 0.3, top.z);
				pos.setXYZ(1, top.x, 0.03, top.z);
				pos.needsUpdate = true;
				dropGeo.computeBoundingSphere();
				dropLine.computeLineDistances();
				dropLine.visible = true;
			} else dropLine.visible = false;
			invalidate();
		}
		/** a dragged piece near the edge (15 %) pans the camera when zoomed in */
		function edgePan(): boolean {
			if (!drag || zoom <= 1.01) return false;
			const top = topOf(drag.id);
			if (!top) return false;
			const v = top.project(cam);
			const ex = Math.abs(v.x) > 0.7 ? Math.sign(v.x) : 0, ey = Math.abs(v.y) > 0.7 ? Math.sign(v.y) : 0;
			if (!ex && !ey) return false;
			const f = fit();
			const step = 0.03;
			const before = [pan[0], pan[1]];
			pan[0] += (f.right[0] * ex + f.up[0] * ey) * step;
			pan[1] += (f.right[1] * ex + f.up[1] * ey) * step;
			clampPan();
			if (pan[0] === before[0] && pan[1] === before[1]) return false;
			dragTo(drag.cx, drag.cy);
			return true;
		}
		/** Edit mode, zoomed in: the selected piece within 15 % of an edge brings the camera to it (a nudge, a tap-to-place) */
		function ensureVisible() {
			if (curMode !== 'edit' || sel === null || drag || zoom <= 1.01) return;
			const o = h.pieces.get(sel);
			if (!o) return;
			const f = fit();
			const v = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).project(cam);
			const lim = 0.7, to = 0.5;
			const dx = Math.abs(v.x) > lim ? v.x - Math.sign(v.x) * to : 0;
			const dy = Math.abs(v.y) > lim ? v.y - Math.sign(v.y) * to : 0;
			if (!dx && !dy) return;
			// NDC → metres: x along the camera's right; y along the floor's forward, foreshortened by the pitch
			const mx = (dx * f.halfW) / zoom, my = (dy * f.halfH) / zoom / Math.sin(PITCH);
			pan[0] += f.right[0] * mx + f.up[0] * my;
			pan[1] += f.right[1] * mx + f.up[1] * my;
			clampPan();
			invalidate();
		}
		function endDrag(commit: boolean) {
			const d = drag;
			if (!d) return;
			drag = null;
			holdShadows = false;
			chipWant = null;
			clearFeedback();
			if (commit) ondrop?.(d.id, d.at, d.res);
			if (!commit || !d.res.ok) {
				// back to where it was, with a shake
				const obj0 = h.pieces.get(d.id);
				const fromPos = obj0 ? obj0.position.clone() : null;
				h.move(d.id, d.from);
				const obj = h.pieces.get(d.id);
				if (obj && fromPos && !reduced?.matches) {
					shake = { obj, from: fromPos, to: obj.position.clone(), t0: performance.now(), id: d.id };
					obj.position.copy(fromPos);
					obj.updateMatrix();
				} else {
					h.solo(null);
					drawSelection();
				}
			} else {
				h.solo(null);
				drawSelection();
			}
			invalidate();
		}

		// ---------------------------------------------------------- gestures
		const pointers = new Map<number, { x: number; y: number }>();
		type G =
			| { kind: 'press'; pid: number; x0: number; y0: number; t0: number; hit: Hit | null; touch: boolean; button: number; long: number; done: boolean }
			| { kind: 'pan'; pid: number; anchor: THREE_NS.Vector3 | null }
			| { kind: 'drag'; pid: number }
			| { kind: 'pinch'; d0: number; z0: number; anchor: THREE_NS.Vector3 | null };
		let gest: G | null = null;
		let space = false;
		const startPan = (pid: number, cx: number, cy: number) => {
			gest = { kind: 'pan', pid, anchor: floorAt(cx, cy) };
		};
		const panTo = (anchor: THREE_NS.Vector3 | null, cx: number, cy: number) => {
			if (!anchor) return;
			const p = floorAt(cx, cy);
			if (!p) return;
			pan[0] += anchor.x - p.x;
			pan[1] += anchor.z - p.z;
			clampPan();
			invalidate();
		};
		const two = () => {
			const [a, b] = [...pointers.values()];
			return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
		};
		/** zoom about a screen point: the floor under it stays put */
		const zoomAt = (z: number, cx: number, cy: number) => {
			const before = floorAt(cx, cy);
			zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
			clampPan();
			const after = floorAt(cx, cy);
			if (before && after) { pan[0] += before.x - after.x; pan[1] += before.z - after.z; clampPan(); }
			invalidate();
		};
		function down(e: PointerEvent) {
			if (lost || stopped) return;
			// a tap during a home sequence jumps to its end
			if (seqBusy && seqNow?.use !== 'work') { skipSeq(); return; }
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
			if (pointers.size === 2) {
				if (gest?.kind === 'press') clearTimeout(gest.long);
				if (drag) endDrag(false);
				const p = two();
				gest = { kind: 'pinch', d0: Math.max(10, p.d), z0: zoom, anchor: floorAt(p.x, p.y) };
				return;
			}
			if (pointers.size > 2) return;
			if (e.button === 2 || e.button === 1 || space) {
				e.preventDefault();
				startPan(e.pointerId, e.clientX, e.clientY);
				return;
			}
			const touch = e.pointerType === 'touch';
			const hit = pick(e.clientX, e.clientY);
			const g: G = { kind: 'press', pid: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), hit, touch, button: e.button, long: 0, done: false };
			if (touch && hit) {
				g.long = window.setTimeout(() => {
					if (gest !== g || g.done) return;
					g.done = true;
					navigator.vibrate?.(10);
					onlongpress?.(hit.id);
				}, LONG_MS);
			}
			gest = g;
		}
		function move(e: PointerEvent) {
			if (!pointers.has(e.pointerId)) return;
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			const g = gest;
			if (!g) return;
			if (g.kind === 'pinch') {
				if (pointers.size < 2) return;
				const p = two();
				zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, g.z0 * (p.d / g.d0)));
				clampPan();
				panTo(g.anchor, p.x, p.y);
				invalidate();
				return;
			}
			if (g.pid !== e.pointerId) return;
			if (g.kind === 'press') {
				if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) < TAP_PX) return;
				clearTimeout(g.long);
				if (g.done) { gest = null; return; }
				if (curMode === 'edit' && g.hit && g.button === 0) {
					if (sel !== g.hit.id) onpick?.(g.hit.id, cellAtXY(g.x0, g.y0));
					if (startDrag(g.hit, g.x0, g.y0, g.touch)) {
						gest = { kind: 'drag', pid: g.pid };
						dragTo(e.clientX, e.clientY);
						return;
					}
				}
				startPan(g.pid, g.x0, g.y0);
				panTo((gest as { anchor: THREE_NS.Vector3 | null }).anchor, e.clientX, e.clientY);
				return;
			}
			if (g.kind === 'pan') panTo(g.anchor, e.clientX, e.clientY);
			else if (g.kind === 'drag') dragTo(e.clientX, e.clientY);
		}
		function up(e: PointerEvent) {
			if (!pointers.has(e.pointerId)) return;
			pointers.delete(e.pointerId);
			try { canvas.releasePointerCapture(e.pointerId); } catch { /* gone */ }
			const g = gest;
			if (!g) return;
			if (g.kind === 'pinch') {
				// the finger left on the glass carries on as a pan
				const rest = [...pointers.entries()][0];
				gest = rest ? { kind: 'pan', pid: rest[0], anchor: floorAt(rest[1].x, rest[1].y) } : null;
				return;
			}
			if (g.pid !== e.pointerId) return;
			gest = null;
			if (g.kind === 'drag') { endDrag(e.type !== 'pointercancel'); return; }
			if (g.kind !== 'press') return;
			clearTimeout(g.long);
			if (g.done || e.type === 'pointercancel') return;
			const cell = cellAtXY(e.clientX, e.clientY);
			if (g.hit) onpick?.(g.hit.id, cell);
			else if (curMode === 'edit' && sel !== null && cell && ontapcell) ontapcell(cell);
			else onpick?.(null, cell);
		}
		function wheel(e: WheelEvent) {
			if (lost) return;
			if (wheelMode === 'ctrl' && !e.ctrlKey && !e.metaKey) return;
			e.preventDefault();
			zoomAt(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
		}
		const keyDown = (e: KeyboardEvent) => { if (e.code === 'Space' && host.matches(':hover')) space = true; };
		const keyUp = (e: KeyboardEvent) => { if (e.code === 'Space') space = false; };
		const noMenu = (e: Event) => e.preventDefault();
		canvas.addEventListener('pointerdown', down);
		canvas.addEventListener('pointermove', move);
		canvas.addEventListener('pointerup', up);
		canvas.addEventListener('pointercancel', up);
		canvas.addEventListener('wheel', wheel, { passive: false });
		canvas.addEventListener('contextmenu', noMenu);
		window.addEventListener('keydown', keyDown);
		window.addEventListener('keyup', keyUp);

		// ---------------------------------------------------------- context loss
		const onLost = (e: Event) => {
			e.preventDefault();
			lost = true;
			if (raf) { cancelAnimationFrame(raf); raf = 0; }
			// a drag in flight goes back where it was (no GL calls: the picture catches up on restore)
			if (drag) endDrag(false);
			syncAmbient();
			fail('lost');
		};
		const onRestored = () => {
			// three.js re-initialises its state (the clear colour too); everything re-uploads on the next frame
			lost = false;
			renderer.setClearColor(0x1b2333, 1);
			shotVersion = -1;
			fail(null);
			syncAmbient();
			invalidate();
		};
		canvas.addEventListener('webglcontextlost', onLost);
		canvas.addEventListener('webglcontextrestored', onRestored);

		// ---------------------------------------------------------- size
		const resize = () => {
			width = Math.max(1, host.clientWidth);
			height = Math.max(1, host.clientHeight);
			const d = t === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
			if (d !== dpr) { dpr = d; renderer.setPixelRatio(d); }
			renderer.setSize(width, height, false);
			invalidate();
		};
		const ro = new ResizeObserver(resize);
		ro.observe(host);
		resize();

		// ---------------------------------------------------------- dev hooks
		let api: object | null = null;
		// fetched up front: a lost context hands out no extensions
		const loseExt = dev ? (renderer.getContext().getExtension('WEBGL_lose_context') as { loseContext(): void; restoreContext(): void } | null) : null;
		if (dev) {
			const cellToScreen = (x: number, z: number) => {
				fit();
				const v = h.cellPos(x, z).project(cam);
				const r = canvas.getBoundingClientRect();
				return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
			};
			/** meshes the shadow pass draws: visible, casting, on layer 0 (by name of their piece or group) */
			const casters = () => {
				const out: Record<string, number> = {};
				h.scene.traverseVisible((o) => {
					const m = o as THREE_NS.Mesh;
					if (!m.isMesh || !m.castShadow || m.layers.mask !== 1) return;
					let p: THREE_NS.Object3D | null = m;
					while (p && p.userData.key === undefined && p.parent && p.parent !== h.root) p = p.parent;
					const k = (p?.userData.key as string | undefined) ?? p?.name ?? '?';
					out[k] = (out[k] ?? 0) + 1;
				});
				return out;
			};
			/** textures the visible scene samples, by the object that uses them (budget: 8) */
			const textures = () => {
				const out = new Map<THREE_NS.Texture, string[]>();
				h.scene.traverseVisible((o) => {
					const m = o as THREE_NS.Mesh;
					if (!m.isMesh || m.layers.mask !== 1) return;
					for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
						const rec = mat as unknown as Record<string, unknown>;
						for (const k of ['map', 'gradientMap', 'alphaMap']) {
							const t = rec[k] as THREE_NS.Texture | null | undefined;
							if (!t?.isTexture) continue;
							let p: THREE_NS.Object3D | null = m;
							while (p && p.userData.key === undefined && p.parent && p.parent !== h.root && p.parent !== h.scene) p = p.parent;
							const who = `${k}:${(p?.userData.key as string | undefined) ?? p?.name ?? m.name}`;
							const l = out.get(t);
							if (l) { if (!l.includes(who) && l.length < 4) l.push(who); } else out.set(t, [who]);
						}
					}
				});
				return [...out.entries()].map(([t, who]) => {
					const img = t.image as { width?: number; height?: number; toDataURL?: () => string } | undefined;
					return { size: img?.width ? `${img.width}x${img.height}` : '?', who, url: dumpTex && typeof img?.toDataURL === 'function' ? img.toDataURL() : undefined };
				});
			};
			let dumpTex = false;
			api = {
				textures,
				/** the painted canvases themselves, as data URLs (visual QA of the painters) */
				textureImages: () => { dumpTex = true; try { return textures(); } finally { dumpTex = false; } },
				get view() { return current; },
				frames: () => frames,
				/** the frame-time window: max and mean of the frames drawn since the last reset (perf probes) */
				frameTimes: () => ({ max: Math.round(maxMs * 100) / 100, mean: nMs ? Math.round((sumMs / nMs) * 100) / 100 : 0, n: nMs }),
				resetStats: () => { maxMs = 0; sumMs = 0; nMs = 0; },
				cellToScreen,
				stats: () => ({ ...h.stats(), scriptMs: Math.round(scriptMs * 100) / 100, avatarMs: Math.round(avatarMs * 100) / 100, casters: casters(), peakCalls: peak.calls, peakTris: peak.tris, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, gpuTextures: renderer.info.memory.textures, programs: renderer.info.programs?.length ?? 0, tier: t, dpr }),
				state: () => ({ ...h.state, yaw: yawIdx, zoom, pan: [...pan], ambient: !!ambient, onScreen, entry: [...h.entry] }),
				/** world → client position of a piece's top or its centre (for clicking it in a test) */
				pieceToScreen: (id: number, where: 'top' | 'centre' = 'top') => {
					const o = h.pieces.get(id);
					const p = where === 'centre' && o ? new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()) : topOf(id);
					if (!p) return null;
					fit();
					const v = p.project(cam);
					const r = canvas.getBoundingClientRect();
					return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
				},
				pick: (cx: number, cy: number) => pick(cx, cy),
				/** the living avatar and the running home sequence (SIM-SPEC §9 dev hook window.__room.seq()) */
				seq: () => (seqNow ? { ...seqNow } : null),
				actor: () => (actor ? { x: actor.root.position.x, z: actor.root.position.z, clip: actor.clip, pose: actor.pose, kind: actor.kind, busy: actor.busy(), yaw: actor.yaw } : null),
				/** the clip the avatar's kit is really playing and how far into it (s); rate(0) holds the pose for a still */
				anim: () => {
					const ch = actor?.figure.character;
					if (!ch) return null;
					const acts = (ch.mixer as unknown as { _actions: THREE_NS.AnimationAction[] })._actions.filter((x) => x.isRunning() && x.getEffectiveWeight() > 0.5);
					const x = acts[acts.length - 1];
					return x ? { name: x.getClip().name, time: +x.time.toFixed(3), wanted: ch.wanted, kit: true } : null;
				},
				rate: (k: number) => { actor?.figure.character?.setRate(k); kick(); },
				/** update 3: the cooking pot (on a cooker, its flame lit), the steam and a fridge door's opening (0-1) */
				kitchen: () => ({ pot: pot ? { x: pot.position.x, y: pot.position.y, z: pot.position.z, scale: pot.scale.x } : null, flame: !!potFlame?.visible && !!pot, steam: !!overlay.steam, door: door ? door.k : 0 }),
				/** a piece's picking proxy: its layer and whether it is hidden at this view (a wall item on a cut wall) */
				proxy: (id: number) => { const p = h.proxies.find((x) => x.userData.id === id); return p ? { ...p.userData } : null; },
				/** WALK MODE: the controller (cost, speed, camera), live or not, what you stand by, the grid's size */
				walk: () => (wk ? { ...wk.stats(), live: walkLive, near: walkNear, cam: [+wk.cam.position.x.toFixed(2), +wk.cam.position.y.toFixed(2), +wk.cam.position.z.toFixed(2)], grid: wgrid ? { w: wgrid.w, d: wgrid.d, x0: wgrid.x0, z0: wgrid.z0, walkable: wgrid.ok.reduce((n, x) => n + x, 0) } : null, near0: (nearList ?? []).map((r) => ({ id: r.id, key: r.key, x: +((r.x0 + r.x1) / 2).toFixed(2), z: +((r.z0 + r.z1) / 2).toFixed(2) })) } : { live: false }),
				walkReset: () => wk?.resetStats(),
				walkCheck: (x: number, z: number) => wk?.check(x, z) ?? null,
				/** the walk grid's cells ('1' walkable), for the specs' routes */
				walkCells: () => (wgrid ? { x0: wgrid.x0, z0: wgrid.z0, w: wgrid.w, d: wgrid.d, cell: wgrid.cell, ok: Array.from(wgrid.ok).join('') } : null),
				/** random stick moves with every step checked (the collision probe): the room's own walk cells are the floor */
				walkProbe: async (o: { moves: number; seed?: number }) => {
					const W3 = await import('#lib/scene/walk.ts');
					if (!wk || !actor) return null;
					return W3.probeWalk(THREE, wk, actor, { ...o, free: (x, z) => { const c = cellAtW(x, z); return c >= 0 && !!grid?.walk[c]; }, roots: [...h.pieces.values()] });
				},
				/** simulate a GPU reset: the stage shows its fallback, then comes back on restore() */
				lose: () => loseExt?.loseContext(),
				restore: () => loseExt?.restoreContext()
			};
			const w = window as unknown as { __japaRoom?: object; __japaRooms?: Set<object>; __room?: object };
			w.__japaRoom = api;
			if (live) w.__room = api;
			(w.__japaRooms ??= new Set()).add(api);
			(host as unknown as { __japaRoom: object }).__japaRoom = api;
		}

		// ---------------------------------------------------------- the controller the props drive
		ctl = {
			setView(v) {
				const s = sigView(v), l = sigLook(v);
				if (s === applied.view && l === applied.look) { current = v; return; }
				const reshell = v.city !== current.city || v.housing !== current.housing;
				current = v;
				if (s !== applied.view) {
					applied.view = s;
					if (drag) endDrag(false);
					h.setView(v);
					if (reshell) { h.setTime(timeNow(), power(timeNow())); size.copy(h.bounds.getSize(new THREE.Vector3())); clampPan(); }
				}
				if (reshell || l !== applied.look) { applied.look = l; placeOwner(showOwner); }
				else syncOwner();
				status();
				drawSelection();
				ensureVisible();
				syncAmbient();
				invalidate();
			},
			setGhosts(g) {
				const s = sigGhosts(g);
				curGhosts = g;
				if (s === applied.ghosts) return;
				applied.ghosts = s;
				if (drag && drag.id < 0 && !g.some((x) => x.tmp === drag?.id)) endDrag(false);
				h.setGhosts(g);
				syncOwner();
				drawSelection();
				ensureVisible();
				invalidate();
			},
			setMode(md) {
				if (md === curMode) return;
				curMode = md;
				if (drag) endDrag(false);
				drawSelection();
				syncAmbient();
				syncIdle();
				if (md === 'view') scheduleWander();
				else { clearTimeout(wanderTimer); wanderTimer = 0; actor?.stop(); }
				invalidate();
			},
			select(id) {
				if (id === sel) return;
				sel = id;
				drawSelection();
				ensureVisible();
				invalidate();
			},
			turn(i) {
				const idx = ((Math.round(i) % 4) + 4) % 4;
				if (idx === (tween ? tween.idx : yawIdx)) return;
				const target = viewYaw(idx);
				let dlt = target - angle;
				dlt = ((((dlt + PI) % (2 * PI)) + 2 * PI) % (2 * PI)) - PI;
				yawIdx = idx;
				tween = { from: angle, delta: dlt, t0: performance.now(), idx, switched: false };
				invalidate();
			},
			setClock(tm, p) {
				if (tm === clockT && p === clockP) return;
				clockT = tm;
				clockP = p;
				applyClock();
			},
			setOwner(on) {
				if (on === showOwner) return;
				showOwner = on;
				placeOwner(on);
				invalidate();
			},
			setDock(dk) {
				if (dk === dockShare) return;
				dockShare = dk;
				invalidate();
			},
			resync() {
				if (drag) endDrag(false);
				h.setView(current);
				h.setGhosts(curGhosts);
				drawSelection();
				invalidate();
			},
			setHold(on) {
				holdOn = on;
				if (on) { clearTimeout(wanderTimer); wanderTimer = 0; }
				else scheduleWander();
			},
			useSeq: (r) => runSeq(r),
			skipSeq: () => skipSeq(),
			walk(on) {
				walkWant = on;
				if (on === walkLive) return;
				if (!on) {
					walkLive = false;
					wk?.leave();
					walkInput = null;
					walkNear = null;
					if (bg0 !== undefined) { h.scene.background = bg0; bg0 = undefined; }
					walkerOut();
					// back to the tap view on the side the walk ended on
					if (!tween) angle = viewYaw(yawIdx);
					scheduleWander();
					invalidate();
					return;
				}
				void (async () => {
					const w = await ensureWalk();
					if (!w || stopped) return;
					// the grid now (once): the first step should not pay for it; a room with no floor to walk says so, and stays in Tap
					w.check(0, 0);
					if (wgrid && wgrid.ok.reduce((n, x) => n + x, 0) * wgrid.cell * wgrid.cell < WALK_MIN) { walkTight = true; return; }
					if (!actor && !live) await walkerIn();
					if (!actor || stopped || walkLive || !walkWant) return;
					walkLive = true;
					// above the far wall is a ceiling's colour, not the night (no geometry: the tap view stays open)
					bg0 = h.scene.background;
					h.scene.background = new THREE.Color(0xd8d0c2);
					clearTimeout(wanderTimer);
					wanderTimer = 0;
					if (!seqBusy) actor.stop();
					w.setActor(actor);
					w.enter();
					walkInput = w.input;
					nearNow();
					kick();
				})();
			}
		};
		status();
		drawSelection();
		syncAmbient();
		// (a visit has no living figure to count the free floor for: Walk's hint and its closet check need it)
		if (!grid) regrid();
		ready = true;
		fail(null);
		invalidate();
		onready?.();

		return () => {
			stopped = true;
			ctl = null;
			ready = false;
			walkLive = false;
			wk?.dispose();
			wk = null;
			walkInput = null;
			walkNear = null;
			if (raf) cancelAnimationFrame(raf);
			if (ambient) clearInterval(ambient);
			clearInterval(clock);
			if (gest?.kind === 'press') clearTimeout(gest.long);
			io.disconnect();
			ro.disconnect();
			document.removeEventListener('visibilitychange', onVis);
			reduced?.removeEventListener?.('change', onVis);
			canvas.removeEventListener('pointerdown', down);
			canvas.removeEventListener('pointermove', move);
			canvas.removeEventListener('pointerup', up);
			canvas.removeEventListener('pointercancel', up);
			canvas.removeEventListener('wheel', wheel);
			canvas.removeEventListener('contextmenu', noMenu);
			canvas.removeEventListener('webglcontextlost', onLost);
			canvas.removeEventListener('webglcontextrestored', onRestored);
			window.removeEventListener('keydown', keyDown);
			window.removeEventListener('keyup', keyUp);
			// the stage's own objects first, then the room, then the context
			over.removeFromParent();
			tileGeo.dispose(); tileMat.dispose(); tiles.dispose();
			lineGeo.dispose(); solidMat.dispose(); dashMat.dispose();
			dropGeo.dispose(); (dropLine.material as THREE_NS.Material).dispose();
			signMat.dispose(); tickTex.dispose(); crossTex.dispose();
			dropOwner(fig);
			fig = null;
			clearTimeout(wanderTimer);
			if (liveRaf) cancelAnimationFrame(liveRaf);
			if (idleTimer) clearInterval(idleTimer);
			actorSeq++;
			actor?.dispose();
			actor = null;
			seqNow = null;
			h.dispose();
			// the last room view on the page frees the module caches (painters, piece atlas, templates, toon
			// materials) while its context is still alive to delete them; a later stage rebuilds them
			if (--liveStages === 0) disposeRoomCaches(THREE);
			renderer.renderLists.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
			canvas.remove();
			if (dev) {
				const w = window as unknown as { __japaRoom?: object; __japaRooms?: Set<object>; __room?: object };
				if (api) w.__japaRooms?.delete(api);
				if (w.__room === api) w.__room = undefined;
				if (w.__japaRoom === api) w.__japaRoom = w.__japaRooms?.size ? [...w.__japaRooms].at(-1) : undefined;
			}
		};
	}
</script>

<div
	class="stage {cls}"
	bind:this={host}
	bind:clientWidth={stageW}
	bind:clientHeight={stageH}
	data-ready={ready}
	data-pieces={view.pieces.length}
	data-shape={hud.shape || view.shape}
	data-variant={hud.variant || view.variant}
	data-window={hud.window}
	data-paint={view.paint}
	data-floor={view.floor}
	data-style={view.style}
	data-tier={usedTier}
	data-yaw={((Math.round(yaw) % 4) + 4) % 4}
	data-blackout={hud.blackout}
	data-gen={hud.gen}
	data-night={hud.night}
	data-fallback={failed ?? undefined}
	data-calls={dev ? hud.calls : undefined}
	data-tris={dev ? hud.tris : undefined}
	data-seq={seqNow?.use}
	data-walk={walkOn ? (walkPause ? 'paused' : 'on') : 'off'}
	data-step={seqNow?.step}
>
	<div class="gl" bind:this={glHost} role="img" aria-label={aria}></div>
	{#if overlay.bath}<div class="bathcard" aria-hidden="true"></div>{/if}
	{#if overlay.drops}<div class="drops" style="left: {overlay.drops.x}px; top: {overlay.drops.y}px" aria-hidden="true"><i>💧</i><i>💧</i><i>💧</i><i>💦</i></div>{/if}
	{#if overlay.zzz}<div class="zzz" style="left: {overlay.zzz.x}px; top: {overlay.zzz.y}px" aria-hidden="true"><i>z</i><i>z</i><i>Z</i></div>{/if}
	{#if overlay.puff}<div class="puff" style="left: {overlay.puff.x}px; top: {overlay.puff.y}px" aria-hidden="true"><i></i><i></i><i></i></div>{/if}
	{#if overlay.steam}<div class="puff steam" style="left: {overlay.steam.x}px; top: {overlay.steam.y}px" aria-hidden="true" data-steam><i></i><i></i><i></i></div>{/if}
	{#if overlay.rec}<div class="rec" style="left: {overlay.rec.x}px; top: {overlay.rec.y}px" aria-hidden="true">● REC</div>{/if}
	{#if overlay.sparkle}{#key overlay.sparkle.id}<div class="sparkle" style="left: {overlay.sparkle.x}px; top: {overlay.sparkle.y}px" aria-hidden="true">✨</div>{/key}{/if}
	{#if overlay.clock}
		<div class="sleepclock" role="status" aria-live="polite">
			<svg viewBox="0 0 40 40" width="56" height="56" aria-hidden="true"><circle cx="20" cy="20" r="18" /><line class="hh" x1="20" y1="20" x2="20" y2="10" /><line class="mm" x1="20" y1="20" x2="20" y2="5" /></svg>
			<b class="gain" style="--gain: {overlay.clock.gain}">+<span></span>⚡</b>
			<span class="sr-only">Sleeping. +{overlay.clock.gain} energy.</span>
		</div>
	{/if}
	{#if chip}
		<div class="why" class:bad={!chip.ok} style="left: {chip.x}px; top: {chip.y}px" role="status">{chip.text}</div>
	{/if}
	{#if !failed}
		<!-- WALK MODE: the toggle, the stick, the nearest thing to do -->
		<WalkHud can={walkCan} on={walkOn} hint={walkHintNow} paused={walkPause} input={walkInput} action={walkActNow} layout={walkLayout} ontoggle={toggleWalk} onhint={() => (walkHintNow = false)} keysOff=".dock, .info, .uselist, .pop" />
	{/if}
	{#if failed}
		<div class="off" role="status">
			<b>3D is off on this phone.</b>
			<span>List mode still works.</span>
		</div>
	{:else if controls && ready && !(walkOn && !walkPause)}
		<button type="button" class="turn" aria-label="Turn the view" title="Turn the view (Q / E)" onclick={() => (yaw = ((((Math.round(yaw) + 1) % 4) + 4) % 4))}>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
		</button>
	{/if}
</div>

<style>
	.stage {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 160px;
		overflow: hidden;
		background: #1b2333;
		border-radius: inherit;
		-webkit-user-select: none;
		user-select: none;
		-webkit-touch-callout: none;
	}
	.gl,
	.gl :global(canvas) {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
	}
	.why {
		position: absolute;
		transform: translate(-50%, calc(-100% - 22px));
		max-width: min(280px, 80%);
		padding: 6px 10px;
		border-radius: 10px;
		background: #ffffff;
		color: #1d2433;
		font: 600 13px/1.3 'Plus Jakarta Sans', system-ui, sans-serif;
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);
		pointer-events: none;
		text-align: center;
		white-space: normal;
	}
	.why.bad {
		border: 2px solid #ef5a6f;
	}
	.why.bad::before {
		content: '✕ ';
		color: #ef5a6f;
		font-weight: 800;
	}
	.off {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 16px;
		text-align: center;
		color: #e2e8f0;
		font: 14px/1.4 'Plus Jakarta Sans', system-ui, sans-serif;
	}
	.turn {
		position: absolute;
		left: 10px;
		bottom: 10px;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 0;
		display: grid;
		place-items: center;
		background: rgba(15, 23, 42, 0.72);
		color: #f8fafc;
		cursor: pointer;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
	}
	.turn:hover {
		background: rgba(15, 23, 42, 0.9);
	}
	.turn:focus-visible {
		outline: 3px solid #22b573;
		outline-offset: 2px;
	}
	/* home sequences (SIM-SPEC §3.5) */
	/* the bath: a soft blue wash over the room (you stay in view) and the water coming down on you */
	.bathcard { position: absolute; inset: 0; background: radial-gradient(circle at 50% 45%, rgba(186, 230, 253, 0.15), rgba(125, 211, 252, 0.45)); animation: fadein 0.3s ease-out; z-index: 1; pointer-events: none; }
	.drops { position: absolute; width: 0; height: 0; pointer-events: none; z-index: 2; }
	.drops i { position: absolute; left: -10px; top: -70px; font-style: normal; font-size: 18px; animation: drop 0.7s linear infinite; opacity: 0; }
	.drops i:nth-child(2) { left: 6px; animation-delay: 0.23s; }
	.drops i:nth-child(3) { left: -24px; animation-delay: 0.46s; }
	.drops i:nth-child(4) { left: 14px; top: -78px; font-size: 22px; animation: splash 1s ease-out infinite; }
	@keyframes drop { 0% { opacity: 0; transform: translateY(0); } 20% { opacity: 1; } 100% { opacity: 0; transform: translateY(70px); } }
	@keyframes splash { 0%, 100% { opacity: 0.4; transform: scale(0.8); } 50% { opacity: 1; transform: scale(1.1); } }
	.zzz, .puff, .rec, .sparkle { position: absolute; transform: translate(-50%, -100%); pointer-events: none; z-index: 2; }
	.zzz i { display: inline-block; font: 800 18px/1 var(--font-display, system-ui); color: #e0e7ff; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6); font-style: normal; animation: zrise 1.8s ease-out infinite; }
	.zzz i:nth-child(2) { animation-delay: 0.6s; font-size: 22px; }
	.zzz i:nth-child(3) { animation-delay: 1.2s; font-size: 26px; }
	@keyframes zrise { from { opacity: 0; transform: translate(0, 10px); } 30% { opacity: 1; } to { opacity: 0; transform: translate(14px, -36px); } }
	.puff i { position: absolute; width: 18px; height: 18px; border-radius: 50%; background: rgba(241, 245, 249, 0.85); animation: puff 1.4s ease-out infinite; }
	.puff i:nth-child(2) { animation-delay: 0.45s; left: 8px; }
	.puff i:nth-child(3) { animation-delay: 0.9s; left: -8px; }
	@keyframes puff { from { opacity: 0.9; transform: translate(0, 0) scale(0.6); } to { opacity: 0; transform: translate(0, -40px) scale(1.6); } }
	/* the pot's steam (update 3): smaller wisps from the lid, a little slower */
	.steam i { width: 14px; height: 14px; left: -7px; background: rgba(248, 250, 252, 0.8); animation-duration: 1.8s; }
	.steam i:nth-child(2) { left: 1px; }
	.steam i:nth-child(3) { left: -15px; }
	.rec { padding: 3px 8px; border-radius: 999px; background: rgba(15, 23, 42, 0.85); color: #f87171; font: 800 12px/1 var(--font-body, system-ui); animation: blink 1s steps(2) infinite; }
	@keyframes blink { 50% { opacity: 0.4; } }
	.sparkle { font-size: 32px; animation: spark 0.9s ease-out forwards; }
	@keyframes spark { from { opacity: 0; transform: translate(-50%, -60%) scale(0.5); } 40% { opacity: 1; } to { opacity: 0; transform: translate(-50%, -140%) scale(1.4); } }
	@keyframes fadein { from { opacity: 0; } }
	.sleepclock { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-radius: 999px; background: rgba(15, 23, 42, 0.85); color: #fef3c7; z-index: 3; }
	.sleepclock circle { fill: #1e293b; stroke: #fef3c7; stroke-width: 2; }
	.sleepclock line { stroke: #fef3c7; stroke-width: 2.4; stroke-linecap: round; transform-origin: 20px 20px; }
	.sleepclock .hh { animation: spin 2.3s linear; }
	.sleepclock .mm { animation: spin 0.38s linear 6; }
	@keyframes spin { to { transform: rotate(360deg); } }
	@property --n { syntax: '<integer>'; inherits: false; initial-value: 0; }
	.gain { font: 800 20px/1 var(--font-display, system-ui); }
	.gain span { counter-reset: n var(--n); animation: count 2.3s ease-out forwards; }
	.gain span::after { content: counter(n); }
	@keyframes count { from { --n: 0; } to { --n: var(--gain); } }
	@media (prefers-reduced-motion: reduce) {
		.zzz i, .puff i, .rec, .sparkle, .sleepclock line, .bathcard, .drops i { animation: none; opacity: 1; }
		.steam i { transform: translateY(-14px); opacity: 0.7; }
		.steam i:nth-child(2) { transform: translateY(-26px); }
		.gain span { animation: none; --n: var(--gain); }
	}
</style>
