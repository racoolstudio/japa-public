<script lang="ts" module>
	/**
	 * One WebGL renderer for the page's life (docs/SIM-SPEC.md §9 rule 2): made on the first open,
	 * kept while venues open and close (a closed stage parks it), freed after a minute with no venue
	 * open, on pagehide, or by disposeVenueRenderer() (the /play page calls it when it unmounts).
	 */
	import type * as THREE_NS from 'three';
	type Mods = { THREE: typeof THREE_NS; RB: typeof import('three/addons/geometries/RoundedBoxGeometry.js').RoundedBoxGeometry };
	let modsP: Promise<Mods> | null = null;
	let shared: { renderer: THREE_NS.WebGLRenderer; THREE: typeof THREE_NS; users: number; idle: ReturnType<typeof setTimeout> | null } | null = null;
	function loadMods(): Promise<Mods> {
		modsP ??= Promise.all([import('three'), import('three/addons/geometries/RoundedBoxGeometry.js')]).then(([THREE, rb]) => ({ THREE, RB: rb.RoundedBoxGeometry }));
		modsP.catch(() => (modsP = null));
		return modsP;
	}
	function takeRenderer(THREE: typeof THREE_NS, antialias: boolean): THREE_NS.WebGLRenderer {
		if (shared && shared.THREE === THREE) {
			if (shared.idle) clearTimeout(shared.idle);
			shared.idle = null;
			shared.users++;
			return shared.renderer;
		}
		const renderer = new THREE.WebGLRenderer({ antialias, powerPreference: 'default' });
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		renderer.setClearColor(0x1b2333, 1);
		shared = { renderer, THREE, users: 1, idle: null };
		if (typeof window !== 'undefined') window.addEventListener('pagehide', disposeVenueRenderer, { once: true });
		return renderer;
	}
	function giveBack() {
		if (!shared) return;
		shared.users = Math.max(0, shared.users - 1);
		if (shared.users === 0) {
			shared.renderer.domElement.remove();
			shared.idle = setTimeout(disposeVenueRenderer, 60_000);
		}
	}
	/** frees the shared venue renderer and the venue caches (call when the /play page goes away) */
	export function disposeVenueRenderer() {
		if (!shared) return;
		const s = shared;
		shared = null;
		if (s.idle) clearTimeout(s.idle);
		s.renderer.renderLists.dispose();
		s.renderer.dispose();
		s.renderer.forceContextLoss();
		s.renderer.domElement.remove();
		import('#lib/scene/venue3d.ts').then((v) => v.disposeVenueCaches()).catch(() => {});
	}
</script>

<script lang="ts">
	/**
	 * The full-screen interior of a place (docs/SIM-SPEC.md §2.8-2.10): the venue (venue3d.ts), your
	 * animated avatar, the people here (named NPCs, extras, real players), one glowing spot per kind of
	 * thing you can do, and the "All actions" list (C's `list` snippet: the same rows as the place sheet)
	 * in a drawer on phones or a side panel from 900 px.
	 *
	 * Tap a spot (its labelled chip in the row over the list, or its label over the spot): a spot opens its
	 * card first (what it costs, what it does, then a clear second tap: "Buy · ₦60,000"); only a free,
	 * harmless one (gist, Look around, a list section, the shop) runs on the first tap (SpotOption.oneTap).
	 * Quitting a job, crimes and spends over a quarter of your cash ask once more. A tap while you are still
	 * busy with the last thing waits its turn ("Next: …"), never dropped. The avatar walks to the slot
	 * while the action posts to ?/act; on success the clip plays and the stat changes float up; a refusal
	 * shakes the head and the toast says why. The furniture spot opens the shop's own catalogue here
	 * (ShopCatalog.svelte): a piece bought goes to your home storage. The shift view (§2.9) shows over the
	 * venue while a shift runs here: you face the camera at your post, the camera turns to the side that
	 * sees you. Escape and the back button close it (a shallow history entry).
	 * Render: 30 fps while anything moves or animates, nothing while hidden; reduced motion: no walking, no
	 * camera moves, still rings. WebGL missing or lost: the list alone, "3D is off on this device."
	 * Dev hook: window.__venue.stats() → { calls, tris, textures, geometries, figures, scriptMs }.
	 *
	 * Round 4 (owner: the mosque as we pray): a prayer hall or a church has its congregation, venue3d's instanced
	 * crowd (three draw calls for everyone), set by the hall's mode (interiors.ts hallMode: the daily congregations,
	 * Jumu'ah on Friday 13:00-14:30 Lagos, a Sunday service, a midweek service, the vigil). One hall clock drives the
	 * rows, the kit imam's clip and yours (seeked to the same phase), so everyone prays in step. Your places are in the
	 * rows of your section (the men's rows, the women's section behind the screen); in a mosque you are barefoot and
	 * dressed for it (interiors.ts dressFor). With no kit figure (the low tier: a procedural avatar cannot pray) your
	 * double in the rows prays for you. Dev: __venue.hall(), view(), try(spot), crowdRate(k).
	 */
	import { onMount, tick, untrack } from 'svelte';
	import { dev } from '$app/env';
	import { applyAction, deserialize } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { EV, CLIPS, PERF, type ActResult, type SimClip, type Spot, type SpotOption, type VenueStageProps } from '#lib/sim/contract.ts';
	import { PLACES } from '#lib/game/places.ts';
	import { ABROAD_JOBS, NG_JOBS } from '#lib/game/config.ts';
	import { fmtMoney } from '#lib/game/money.ts';
	import { localHour } from '#lib/game/room.ts';
	import { barefootIn, dressFor, hallLine, hallMode, interiorOf, isJumuahSpot, lotAt, peopleSpots, SETTLE_CLIP, shiftCard, signOf, SHOP_PANEL, venueNpcs, venueSpots } from '#lib/game/interiors.ts';
	import { LOT_CATS, lotName, lotOpen, lotOpensText } from '#lib/game/lots.ts';
	import { HIJAB_DEFAULT, isWrap, normalizeLook, SKIN } from '#lib/game/avatar.ts';
	import { hash32 } from '#lib/game/money.ts';
	import ShopCatalog from '#lib/components/ShopCatalog.svelte';
	import { buildFigure, kitPolicy, noteRenderer, type Figure } from '#lib/game/character.ts';
	import { buzz, inertOthers, toast } from '#lib/components/ui.ts';
	import type { PlayerState } from '#lib/game/types.ts';
	import type { Crowd, CrowdAct, CrowdMember, HallInfo, HallScene, VenueHandle, VenueSlot } from '#lib/scene/venue3d.ts';
	import type { Actor } from '#lib/scene/actor.ts';
	// the shift's code (the card, the chip, the panel, the controller, the scheduler) loads when a shift view shows, not on
	// the map's first load (WORK-SPEC §10: the /play entry budget)
	import type WorkOverlayT from '#lib/components/task/WorkOverlay.svelte';
	import { requestFollow } from '#lib/client/shiftWords.ts';
	import { devicePrefs, loadDevicePrefs, setWalk, walkHintSeen, workClothesOn } from '#lib/client/devicePrefs.svelte.ts';
	// WALK MODE (owner, 14 Oct): the toggle, the stick and the action button (walk.ts loads with the first walk)
	import WalkHud, { type WalkAction, type WalkLayout } from '#lib/components/WalkHud.svelte';
	import type { WalkCtl, WalkGrid, WalkInput } from '#lib/scene/walk.ts';
	import { driveShift } from '#lib/game/driveCore.ts';
	import type { Session } from '#lib/game/routine/schedule.ts';
	import { dressForWork } from '#lib/game/routine/clothes.ts';
	import { workroomFor } from '#lib/game/routine/workrooms.ts';
	import { shiftLevel } from '#lib/game/tasks.ts';
	import type { RoutineHook } from '#lib/sim/contract.ts';
	import type { RoutineStage } from '#lib/scene/routine3d.ts';
	// PLACE-CHAT-SPEC phase 2: the place chat over the interior (PlaceThread loads on the first open: §11, nothing added to
	// the map's first load)
	import { activityNow } from '#lib/components/AroundHere.svelte';
	import { isChatPlace } from '#lib/game/placeChat.ts';
	import { CHIP, talkWords } from '#lib/game/placeChatChip.ts';
	import { ageAnswered, isAdult } from '#lib/game/engine.ts';
	import { askAge } from '#lib/components/deadEnds.ts';
	import type { PlaceThreadData } from '#lib/sim/placeChat.ts';
	// SOUND (owner, 15 Oct): the door, the place's bed, your footsteps, a prayer hall's quiet, the shift's NEPA and rain, the radio
	import { hush, installSound, sfx, step as footstep } from '#lib/client/sound.svelte.ts';
	import { applyPlace, placeSound, surfaceOf, worldEvent } from '#lib/client/placeSound.ts';
	import RadioButton from '#lib/components/RadioButton.svelte';

	/**
	 * WORK-SPEC (R1): the dev gallery's clock (a held or sped-up shift) and a forced graphics tier (probes on both tiers,
	 * §2.4, §11.6); the /play page passes neither (its ?tier= query works too)
	 */
	interface StageExtra {
		clock?: () => number;
		tier?: 'high' | 'low';
	}
	let { player, place, now, winter, coat, intent = null, people = [], list, onresult, onexit, clock: clockProp = undefined, tier: tierProp = undefined }: VenueStageProps & StageExtra = $props();

	const PI = Math.PI;
	const FIG_SCALE = 1.35;
	/** the open drawer's height on a phone, as a share of the stage: your figure stays in view above it */
	const DRAWER_OPEN = 0.64;
	/** the shop's catalogue sheet on a phone, as a share of the stage (ShopCatalog .shop height) */
	const SHOP_SHEET = 0.72;
	/** redraws the stage after a layout change (the drawer opened or closed) */
	let kickStage: (() => void) | null = null;
	let popEl = $state<HTMLElement | null>(null);
	$effect(() => {
		void drawerOpen;
		void wide;
		void popEl;
		void chipsEl;
		void shopOpen;
		untrack(() => kickStage?.());
	});
	const placeDef = $derived(PLACES[player.city]?.find((p) => p.id === place) ?? null);
	/** a lot (city-alive §6): its name and emoji, what it is and where, or when it opens while it is shut */
	const lot = $derived(placeDef ? null : lotAt(player.city, place));
	const name = $derived(placeDef?.name ?? (lot ? lotName(lot) : place));
	const emoji = $derived(placeDef?.emoji ?? (lot ? LOT_CATS[lot.cat]?.emoji : ''));
	const lotShut = $derived(!!lot && !lotOpen(lot, now));
	const lotLine = $derived(!lot ? null : lotShut ? `Closed · ${lotOpensText(lot, now) || 'shut for now'}` : `${LOT_CATS[lot.cat]?.label[lot.city] ?? ''}${lot.district ? ` · ${lot.district}` : ''}`);
	const def = $derived(interiorOf(player.city, place));

	// ---------------------------------------------------------------- the place chat (PLACE-CHAT-SPEC §3.1, phase 2)
	/** this place has a group chat (not home); the words wait for the city's activity, which says nothing while place
	 * chats are switched off (then no chip and no row at all) */
	const chatPlace = $derived(isChatPlace(player.city, place));
	let chatTalk = $state<0 | 1 | 2 | null>(null);
	$effect(() => {
		const id = place;
		chatTalk = null;
		if (!chatPlace) return;
		let live = true;
		activityNow().then((a) => {
			if (!live || !a) return;
			const first = chatTalk === null;
			chatTalk = a.talk[id] ?? 0;
			// the row snaps to its first chip: a chip put in front of it would leave the row snapped one chip in, so the
			// chat chip (now first) starts the row
			if (first) tick().then(() => chipsEl?.scrollTo({ left: 0 }));
		});
		return () => {
			live = false;
		};
	});
	/** 'adult' opens the chat; 'ask' goes to the chat page, whose age card is on top; 'minor' says so */
	const chatWho = $derived<'adult' | 'ask' | 'minor'>(isAdult(player, now) ? 'adult' : ageAnswered(player) ? 'minor' : 'ask');
	const chatOn = $derived(chatPlace && chatTalk !== null);
	const chatSub = $derived(lotShut && lot ? `Shut · ${lotOpensText(lot, now)}` : talkWords(chatTalk ?? 0));
	let chatData = $state<PlaceThreadData | null>(null);
	let Thread = $state<typeof import('#lib/components/chat/PlaceThread.svelte').default | null>(null);
	let chatBusy = $state(false);
	let chatFrom: HTMLElement | null = null;
	/** the overlay covers the stage: the 3D loop draws nothing until it closes (read by frame(), not reactive) */
	let chatCover = false;
	/** a voice note is being recorded in the overlay (C's japa:vn-recording): the back button cancels it instead */
	let chatRec = false;
	const chatState = () => (page.state as { chat?: boolean } | undefined)?.chat === true;
	async function openChat(e: Event) {
		if (chatWho === 'ask') {
			// the age question is a sheet (AgeSheet, over the stage): answered, you are still here
			askAge();
			return;
		}
		if (chatWho === 'minor') {
			toast('info', CHIP.ageMinor);
			return;
		}
		if (chatBusy || chatData) return;
		chatFrom = e.currentTarget as HTMLElement;
		chatBusy = true;
		const code = Thread ? null : import('#lib/components/chat/PlaceThread.svelte');
		let j: (PlaceThreadData & { error?: string }) | null = null;
		let ok = false;
		try {
			const r = await fetch('/api/place/chat', { headers: { accept: 'application/json' }, cache: 'no-store' });
			ok = r.ok;
			j = await r.json().catch(() => null);
			if (code) Thread = (await code).default;
		} catch {
			ok = false;
		}
		chatBusy = false;
		if (!ok || !j?.room || !Thread) {
			toast('bad', (!ok && j?.error) || 'The chat did not open. Try again.');
			return;
		}
		chatData = j;
		chatCover = true;
		// a shallow history entry whose URL does not change: the phone's back button returns to the interior
		pushChat();
	}
	function chatGone() {
		if (!chatData) return;
		chatData = null;
		chatCover = false;
		kickStage?.();
		const from = chatFrom;
		queueMicrotask(() => {
			if (from && document.contains(from)) from.focus({ preventScroll: true });
		});
	}
	function closeChat() {
		// our entry goes with it (chatPopped closes the chat); without one, close here
		if (chatPushed) history.back();
		else chatGone();
	}
	/** the chat's shallow history entry is ours and still there (the back button or ‹ takes it away) */
	let chatPushed = false;
	/**
	 * After a popstate (U, place chat round): the chat's entry went, so a recording is cancelled and the chat stays, or the
	 * chat closes and the interior is back. SvelteKit 3 updates page.state for a shallow entry after an await, so this runs
	 * again once that has happened (onPop); page.state alone cannot drive it, since invalidateAll() empties it too.
	 */
	function chatPopped() {
		if (!chatData || !chatPushed || chatState()) return;
		chatPushed = false;
		if (chatRec) {
			window.dispatchEvent(new CustomEvent('japa:vn-cancel'));
			pushChat();
			return;
		}
		chatGone();
	}
	function pushChat() {
		try {
			goto(location.pathname + location.search, { state: { ...(page.state ?? {}), venue: place, chat: true }, shallow: true })
				.then(() => (chatPushed = chatState()))
				.catch(() => {});
		} catch {
			/* router not ready */
		}
	}
	// the chat covers the stage: the scene behind takes no focus or taps
	$effect(() => {
		if (!chatData) return;
		const release = inertOthers(['.venue-stage']);
		const onRec = (e: Event) => (chatRec = !!(e as CustomEvent<{ on?: boolean }>).detail?.on);
		window.addEventListener('japa:vn-recording', onRec);
		return () => {
			release();
			chatRec = false;
			window.removeEventListener('japa:vn-recording', onRec);
		};
	});

	type Tier = 'high' | 'low';
	let host: HTMLDivElement;
	let glHost: HTMLDivElement;
	let drawerEl = $state<HTMLElement | null>(null);
	let closeBtn = $state<HTMLButtonElement | null>(null);
	let mods = $state<Mods | null>(null);
	let failed = $state<'lost' | 'unsupported' | null>(null);
	let ready = $state(false);
	let usedTier = $state<Tier>('high');
	let wide = $state(false);
	let drawerOpen = $state(false);
	let rowCount = $state(0);
	let pop = $state<Spot | null>(null);
	let armed = $state<string | null>(null);
	let busy = $state(false);
	/** carrying out an action: walking there, posting, landing the result (a new tap waits in `queued`) */
	let acting = $state(false);
	let queued = $state<{ s: Spot; o: SpotOption } | null>(null);
	/** the furniture shop's catalogue (ShopCatalog) is open over the stage */
	let shopOpen = $state(false);
	let floats = $state<{ id: number; text: string; bad?: boolean }[]>([]);
	/** follows your head on screen (the 3D loop moves it): the stat floats rise from it */
	let headEl = $state<HTMLElement | null>(null);
	let live = $state('');
	/** a line from the boat while a cruise is playing, and Skip */
	let rideNote = $state('');
	let endCruise: (() => void) | null = $state(null);
	let reduced = $state(false);

	// spots (pure, from the same config as the sheet) and the pills over them
	/** the other real players here (never you: your own figure is the one with the white ring) */
	const others0 = $derived((people ?? []).filter((x) => x.handle.toLowerCase() !== (player.handle ?? '').toLowerCase()));
	const shift = $derived(shiftCard(player, now));
	const shiftHere = $derived.by(() => {
		const s = player.shift;
		if (!s) return false;
		const job = player.phase === 'ng' ? NG_JOBS[s.job] : ABROAD_JOBS[player.city]?.[s.job];
		return !!job && job.place === place;
	});

	// ---------------------------------------------------------------- the routine (WORK-SPEC §2, builder R1)
	/** server time: the page's clock offset at the last load (the dev gallery passes its own clock) */
	let skew = 0;
	$effect(() => {
		const n = now;
		untrack(() => { skew = n - Date.now(); });
	});
	const serverNow = () => (clockProp ? clockProp() : Date.now() + skew);
	/** the shift's routine session (the pure scheduler: the card's Now line works with 3D off too) */
	let sess = $state.raw<Session | null>(null);
	let sessFor = '';
	/** the scheduler, loaded on the first shift view (pure: no three.js) */
	let Sched = $state.raw<typeof import('#lib/game/routine/schedule.ts') | null>(null);
	let schedP: Promise<typeof import('#lib/game/routine/schedule.ts')> | null = null;
	const loadSched = () =>
		(schedP ??= import('#lib/game/routine/schedule.ts').then((m) => {
			Sched = m;
			return m;
		}));
	$effect(() => {
		const s = player.shift, here = shiftHere;
		const id = s && here ? `${s.startedAt}:${s.job}` : '';
		untrack(() => {
			if (id === sessFor) return;
			sessFor = id;
			sess = null;
			if (!s || !id) return;
			void loadSched()
				.then((S) => S.openSession({ phase: player.phase, city: player.city, job: s.job, handle: player.handle ?? '', startedAt: s.startedAt, endsAt: s.endsAt, lvl: shiftLevel(player, s), hot: !!s.hot }))
				.then((x) => { if (sessFor === id) sess = x; })
				.catch(() => { schedP = null; });
		});
	});
	/** the stage's routine hook while the 3D routine runs; else the pure one (a no-op except now()) */
	let stageHook = $state.raw<RoutineHook | null>(null);
	const routineHook = $derived<RoutineHook | null>(stageHook ?? (sess && Sched ? Sched.pureHook(sess, serverNow) : null));
	/** a workroom job (§2.12): its room is built instead of the yard while you work; ‹ Outside shows the yard */
	const workroom = $derived(player.shift && shiftHere ? workroomFor(player.city, place, player.shift.job) : null);
	let outside = $state(false);
	const roomOn = $derived(!!workroom && !outside);
	let work = $state<WorkOverlayT | null>(null);
	/** the shift view's component, imported when a shift runs or this place has your work spot (never on a plain visit) */
	let WorkC = $state.raw<typeof WorkOverlayT | null>(null);
	let workP = false;
	/** a drive shift (§2.15): the card's "Follow on the map ›" (the page closes the venue and follows the vehicle) */
	const drives = $derived(!!player.shift && shiftHere && driveShift(player) !== null);
	/** the workroom's way out to the yard, and the yard's way back in on shift (§2.12): the stage's own spots, no action */
	const ROOM_OUT: Spot = { id: 'room:outside', kind: 'leisure', label: '‹ Outside', emoji: '🚪', clip: 'walk', slot: 'door', options: [{ label: '‹ Outside', oneTap: true }] };
	const ROOM_IN = (door: string): Spot => ({ id: 'room:in', kind: 'work', label: 'Back to work', emoji: '💼', clip: 'walk', slot: 'door', door, options: [{ label: 'Back to work', oneTap: true }] });
	/** WorkOverlay's heights (card, chip, panel): the camera's free band (§2.14) */
	const heights = { card: 0, chip: 0, panel: 0 };
	/** the spots here: inside a workroom only its work and the way out; in a workroom job's yard on shift, the way back in */
	const spots = $derived<Spot[]>(def ? (roomOn ? [...venueSpots(player, place, now, workroom!.door), ROOM_OUT] : [...venueSpots(player, place, now), ...(workroom ? [ROOM_IN(workroom.door)] : []), ...peopleSpots(others0)]) : []);
	const wantWork = $derived(!!player.shift || spots.some((x) => x.kind === 'work'));
	$effect(() => {
		if (!wantWork || WorkC || workP) return;
		workP = true;
		void import('#lib/components/task/WorkOverlay.svelte').then((m) => (WorkC = m.default)).catch(() => { workP = false; });
	});
	/** a stage message: the card's one live region on shift (§8.1), else the stage's own */
	function announce(text: string) {
		if (!text) return;
		if (player.shift && shiftHere && work) work.say(text, 'action');
		else live = text;
	}
	/** what gets the first chip and the clear spot first: things to do, then people, then "Look around" */
	const RANK: Record<string, number> = { work: 0, eat: 0, leisure: 1, buy: 1, clothes: 1, widget: 1, steal: 2, gist: 3, people: 3, hunt: 4 };
	/** the spots on screen: on shift here the work spot goes (the shift card has Clock out) */
	const shown = $derived(spots.filter((s) => !(shiftHere && s.kind === 'work' && s.id !== 'room:in')).map((s, i) => ({ s, i })).sort((a, b) => (RANK[a.s.kind] ?? 2) - (RANK[b.s.kind] ?? 2) || a.i - b.i).map((x) => x.s));
	/** labels over the spots in the scene: not "Look around" (it is everywhere; it sat on your head) */
	const tagged = $derived(shown.filter((s) => s.kind !== 'hunt'));
	let shiftDone = $state(false);
	let nowTick = $state(Date.now());
	/**
	 * A mosque's line under its name (hm M): the qibla its rows face (from its real spot), the local time on the hall's clock
	 * (the page's `now` running on, as the hall reads it) and the congregation on or next ("Asr at 15:55").
	 */
	const lineNow0 = untrack(() => now), lineTick0 = Date.now();
	const qibla = $derived(hallLine(player.city, place, lineNow0 + (nowTick - lineTick0)));

	// ---------------------------------------------------------------- WALK MODE (owner, 14 Oct: "a POV and control like a normal mobile game")
	/** the toggle shows: 3D on, not the low tier (reduced motion may walk: the camera snaps, nothing bobs) */
	const walkCan = $derived(ready && !failed && !!def && usedTier !== 'low');
	const walkOn = $derived(walkCan && devicePrefs.walk);
	/** the controller's input while Walk is live (WalkHud writes the stick, the keys, the drags) */
	let walkInput = $state.raw<WalkInput | null>(null);
	/** the nearest thing to do within 1.2 m: a spot's id, 'door' (the way out), or nothing */
	let walkNear = $state<string | null>(null);
	/** a congregation or a service fills the hall: why the walk stopped (you take your place in it) */
	let hallBusy = $state<string | null>(null);
	/** on shift the routine has your figure; in a congregation the hall has it: Walk waits, as Tap */
	const walkPause = $derived(walkOn ? (player.shift && shiftHere ? 'On shift: you are working' : hallBusy) : null);
	/** the one-time "Try Walk mode" (not under reduced motion) */
	let walkHintNow = $state(false);
	$effect(() => {
		if (!walkCan || reduced) return;
		untrack(() => {
			loadDevicePrefs();
			if (devicePrefs.walkHint || devicePrefs.walk || walkHintNow) return;
			walkHintNow = true;
			walkHintSeen();
			setTimeout(() => (walkHintNow = false), 12_000);
		});
	});
	function toggleWalk(on: boolean) {
		walkHintNow = false;
		if (on === devicePrefs.walk) return;
		setWalk(on);
		pop = null;
		armed = null;
		if (on && !wide) drawerOpen = false;
		announce(on ? 'Walk mode: the stick or WASD moves you; the button bottom right does the nearest thing.' : 'Tap mode: tap a spot to walk there.');
	}
	const walkLayout = $derived<WalkLayout>(
		wide
			? { touch: 'left:0;top:0;right:360px;bottom:0', toggle: 'top:62px;right:368px', hint: 'top:118px;right:368px', act: 'right:376px;bottom:18px', line: '' }
			: { touch: 'left:0;top:0;right:0;bottom:56px', toggle: 'top:62px;right:8px', hint: 'top:118px;right:8px', act: 'right:12px;bottom:72px', line: '' }
	);
	/** the big button: the nearest spot's main option (the same choose() as its card: price, confirm, queue), or the way out */
	const walkAct = $derived.by<WalkAction | null>(() => {
		const id = walkNear;
		if (!walkOn || walkPause || !id) return null;
		if (id === 'door') return { key: 'door', emoji: '🚪', label: 'Go outside', sub: 'Back to the map', run: exit };
		const s = shown.find((x) => x.id === id);
		if (!s) return null;
		if (s.kind === 'people') return { key: s.id, emoji: s.emoji, label: s.label, sub: s.handle ? 'Their profile' : 'Talk', run: () => tapSpot(s) };
		const o = s.options.find((x) => !x.disabled) ?? s.options[0];
		if (!o) return null;
		const isArmed = armed === `${s.id}|${o.label}`;
		const why = s.disabled ?? o.disabled;
		const more = s.options.length > 1 || !!o.sub ? () => { armed = null; pop = s; } : undefined;
		return {
			key: s.id,
			emoji: s.emoji,
			// (closed now: the spot's own name over why, "Jumu'ah prayers · Fridays 13:00–14:30", not a grey "Pray")
			label: why ? s.label : isArmed ? yesOf(o) : ctaOf(o),
			sub: why ?? (isArmed ? o.confirm : o.label !== ctaOf(o) && o.label !== s.label ? o.label : o.sub),
			disabled: !!why,
			armed: isArmed,
			run: () => { if (!why) void choose(s, o); },
			more
		};
	});

	/** the labels over the spots are real buttons; the 3D loop moves them (no Svelte work per frame) */
	const pillEls = new Map<string, HTMLElement>();
	function pillRef(el: HTMLElement, id: string) {
		pillEls.set(id, el);
		return { destroy: () => { if (pillEls.get(id) === el) pillEls.delete(id); } };
	}
	/** the chip row (every spot, labelled): its top bounds the free view */
	let chipsEl = $state<HTMLElement | null>(null);

	// ---------------------------------------------------------------- lifecycle: modules, history, keys
	let ctl: { rebuild(): void; spotFor(it: { type: string; params: Record<string, string | number> }): Spot | null; spots(s: Spot[]): void; play(spot: Spot, opt: SpotOption | null, then?: 'post' | 'show'): Promise<void>; shake(): void; float(text: string, bad?: boolean): void; walkTo(x: number, z: number): void; stats(): object; cheer(): void; replace(): void; routine(s: Session | null): void; band(): void; walk(on: boolean): void; takePlace(): void } | null = null;
	let exiting = false;
	const ourState = () => (page.state as { venue?: string } | undefined)?.venue === place;

	function exit() {
		if (exiting) return;
		exiting = true;
		// the shallow entry we pushed goes first, so the back button is not left pointing at a closed stage
		if (ourState()) history.back();
		onexit();
	}

	onMount(() => {
		reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
		loadDevicePrefs();
		const mq = window.matchMedia('(min-width: 900px)');
		wide = mq.matches;
		const onMq = () => (wide = mq.matches);
		mq.addEventListener('change', onMq);
		let gone = false;
		loadMods().then(
			(m) => { if (!gone) mods = m; },
			() => { if (!gone) failed = 'unsupported'; }
		);
		// a shallow history entry: the Android back button (popstate) closes the stage
		try { goto(location.pathname + location.search, { state: { ...(page.state ?? {}), venue: place }, shallow: true }).catch(() => {}); } catch { /* router not ready */ }
		const onPop = () => {
			const check = () => {
				chatPopped();
				if (!ourState() && !exiting) { exiting = true; onexit(); }
			};
			// (U, place chat round) SvelteKit 3 sets page.state for a shallow entry after an await, and invalidateAll() empties
			// it meanwhile: look once the popped entry's own state is in place, not before (a back press that only takes the
			// chat's entry away must not read an emptied state and close the stage too)
			setTimeout(check, 0);
			setTimeout(check, 150);
		};
		window.addEventListener('popstate', onPop);
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			// the chat over the stage: its menu and sheets take Escape first; then Escape closes the chat, not the stage
			if (chatData) {
				// a recording in the composer: its own Escape cancels it and the chat stays open (§4.2.2, §10)
				if (chatRec || document.querySelector('[data-place-composer]:is([data-vn-state="starting"], [data-vn-state="hold"], [data-vn-state="locked"])')) return;
				if (!e.defaultPrevented && !document.querySelector('[data-place-menu], [data-message-sheet], .sheet[role="dialog"]')) closeChat();
				return;
			}
			if (shopOpen) { shopOpen = false; return; }
			if (pop) { pop = null; return; }
			if (drawerOpen && !wide) { drawerOpen = false; return; }
			exit();
		};
		window.addEventListener('keydown', onKey);
		// SOUND: the door as you come in (an open-air yard has none)
		installSound();
		const door = !!def && def.template !== 'yard';
		if (door) sfx('door_open');
		queueMicrotask(() => closeBtn?.focus({ preventScroll: true }));
		// modal: the map and the nav behind it take no focus or taps (the HUD above stays readable and live)
		const uninert = inertOthers(['.cityview', '.nav']);
		// toasts sit under the stage's header (‹ Map, Close), clear of your figure (G)
		document.body.classList.add('venue-open');
		const clock = setInterval(() => (nowTick = Date.now()), 1000);
		return () => {
			gone = true;
			uninert();
			document.body.classList.remove('venue-open');
			clearInterval(clock);
			mq.removeEventListener('change', onMq);
			window.removeEventListener('popstate', onPop);
			window.removeEventListener('keydown', onKey);
			// SOUND: the door behind you; the place, its quiet and the shift's events stop
			if (door) sfx('door_close');
			applyPlace(null);
			worldEvent(null);
			hush('pray', 0);
			clearTimeout(prayT);
		};
	});
	// SOUND: the place's bed and a prayer hall's quiet, by the hall's clock (silent while a congregation prays or in Jumu'ah)
	$effect(() => {
		const d = def, t = lineNow0 + (nowTick - lineTick0);
		untrack(() => applyPlace(d ? placeSound(d, hallMode(d, player.city, place, t)) : null));
	});
	/** your footfalls (Tap mode's walks and Walk mode): the floor of this place */
	const footfall = (run: boolean) => footstep(surfaceOf(def), run);
	let prayT: ReturnType<typeof setTimeout> | undefined;

	// the 3D stage: built when three is here, rebuilt when the place changes
	$effect(() => {
		const m = mods, pl = place, d = def, room = roomOn;
		if (!m || !d) return;
		return untrack(() => start(m, pl, room));
	});
	// Walk mode live (on, not paused) once the stage is ready; paused or Tap: the stage's own camera and taps
	$effect(() => {
		const on = walkOn && !walkPause, r = ready;
		untrack(() => ctl?.walk(r && on));
	});
	// Walk on and the hall fills (a congregation, Jumu'ah, a service): you take your place in it (shown, never posted)
	$effect(() => {
		const on = walkOn, line = hallBusy, r = ready;
		if (on && line && r) untrack(() => ctl?.takePlace());
	});
	// the routine joins the stage once both are ready; it goes when the shift does (§2.3)
	$effect(() => {
		const s = sess, ok = ready;
		untrack(() => ctl?.routine(ok ? s : null));
	});
	$effect(() => {
		const s = spots;
		void shiftHere;
		untrack(() => ctl?.spots(s));
	});
	// the labels and chips that exist change (a shift starts, a spot comes or goes): place them again
	$effect(() => {
		void tagged;
		void floats.length;
		untrack(() => tick().then(() => ctl?.replace()));
	});
	// an action from the list (an ActForm in the drawer) comes back as a new intent: show the avatar doing it
	let seenIntent: unknown = untrack(() => intent);
	let ownPostUntil = 0;
	$effect(() => {
		const it = intent;
		if (!it || it === seenIntent) return;
		seenIntent = it;
		if (busy || Date.now() < ownPostUntil || it.type === 'go') return;
		untrack(() => {
			const s = ctl?.spotFor(it);
			if (s) void ctl?.play(s, null, 'show');
		});
	});
	// rows in the list: the drawer handle counts them
	$effect(() => {
		void list;
		void player;
		if (!drawerEl) return;
		tick().then(() => { rowCount = drawerEl?.querySelectorAll('.list-body button, .list-body a.btn').length ?? 0; });
	});
	// a shift that ends while you watch: cheer, the pay floats up, the card says so
	// (WORK-SPEC §7.6: the reload comes at once; what landed floats from WorkOverlay's onend, net of tax, not the gross)
	$effect(() => {
		const s = player.shift;
		void nowTick;
		if (!s || !shiftHere) { shiftDone = false; return; }
		if (serverNow() >= s.endsAt && !shiftDone) {
			shiftDone = true;
			untrack(() => ctl?.cheer());
			setTimeout(() => invalidateAll(), 300);
		}
	});

	function autoTier(): Tier {
		// forced: the gallery's prop, or ?tier=low|high on the page (the probes run both tiers, WORK-SPEC §2.4, §11.6)
		const q = page.url.searchParams.get('tier');
		if (tierProp) return tierProp;
		if (q === 'low' || q === 'high') return q;
		const n = navigator as Navigator & { deviceMemory?: number };
		if (!kitPolicy().use && kitPolicy().reason === 'low-end') return 'low';
		if ((n.deviceMemory ?? 8) <= 4 || (n.hardwareConcurrency ?? 8) <= 4) return 'low';
		return 'high';
	}
	const isNight = (t: number) => { const h = localHour(player.city, t); return h >= 19 || h < 6; };

	// ---------------------------------------------------------------- the stage
	function start(m: Mods, pl: string, inRoom = false): () => void {
		const { THREE } = m;
		let stopped = false;
		let lost = false;
		let tier: Tier = autoTier();
		let renderer: THREE_NS.WebGLRenderer;
		try {
			renderer = takeRenderer(THREE, tier === 'high');
		} catch {
			failed = 'unsupported';
			return () => {};
		}
		if (renderer.capabilities.maxTextureSize < 4096) tier = 'low';
		usedTier = tier;
		failed = null;
		const dpr = tier === 'low' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
		renderer.setPixelRatio(dpr);
		renderer.shadowMap.enabled = tier === 'high';
		renderer.shadowMap.type = THREE.PCFShadowMap;
		// the venue is still: its shadow map is drawn once (and on a turn of the view); figures have blob shadows
		renderer.shadowMap.autoUpdate = false;
		renderer.shadowMap.needsUpdate = true;
		const canvas = renderer.domElement;
		canvas.style.touchAction = 'none';
		glHost.appendChild(canvas);
		if (tier === 'high') noteRenderer(renderer);
		const venues = import('#lib/scene/venue3d.ts');
		const actors = import('#lib/scene/actor.ts');
		const pieces = import('#lib/scene/pieces.ts');
		const room3d = import('#lib/scene/room3d.ts');

		let h: VenueHandle | null = null;
		let me: Actor | null = null;
		const others: { actor: Actor; key: string; slot: VenueSlot | null; handle?: string; npc?: string }[] = [];
		const slotOf = new Map<string, VenueSlot>();
		let curSpots: Spot[] = [];
		let raf = 0;
		let last = 0;
		let scriptMs = 0;
		let frames = 0;
		let yawIdx = 0;
		let angle = 0;
		let turnTw: { from: number; to: number; t0: number; switched?: boolean } | null = null;
		let zoom = 1;
		const pan: [number, number] = [0, 0];
		let width = 1, height = 1;
		let camMoved = true;
		const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
		let fitCamera: typeof import('#lib/scene/room3d.ts').fitCamera | null = null;
		let viewYaw: ((i: number) => number) | null = null;
		let workPose: typeof import('#lib/scene/venue3d.ts').workPose | null = null;
		const v3 = new THREE.Vector3();
		// WALK MODE: the controller and its camera (made on the first walk), the grid (built once per stage), live or not
		let wk: WalkCtl | null = null;
		let wgrid: WalkGrid | null = null;
		let walkLive = false;
		/** the scene's background before Walk painted the ceiling's colour over the open top */
		let bg0: THREE_NS.Scene['background'] | undefined;
		/** the camera drawing now: the walk's behind you, else the stage's own */
		const viewCam = (): THREE_NS.Camera => (walkLive && wk ? wk.cam : cam);
		/** in Walk the labels may use the whole view (no chip row) */
		const wband: [number, number] = [58, 1];
		let figuresCalls = 0;
		// the routine on this stage (WORK-SPEC §2): its runtime, the session it plays, your figure dressed for work
		let rt: RoutineStage | null = null;
		let rtFor: Session | null = null;
		/** a routine that stopped (an early clock-out): its people finish walking out, then it goes */
		let rtGone: RoutineStage | null = null;
		/** the routine's own update per frame (EMA and worst, ms): §10's scheduler row; dev: the last 600 frames' script ms */
		let rtMs = 0, rtMax = 0;
		const frameMs = new Float32Array(600);
		let frameAt = 0;
		let meWork = false;
		/** the last touch of the view (a drag, a pinch): 8 s after it the camera eases back to the work zone (§2.14) */
		let touchedAt = 0;
		/** the next follow snaps to the work zone (the routine has just started) */
		let zoneSnap = false;
		// figures live in their own group (the venue's stats count the venue alone) and stand on soft blobs
		const figs = new THREE.Group();
		figs.name = 'figures';
		const blobGeo = new THREE.CircleGeometry(0.3, 20).rotateX(-PI / 2);
		const blobMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false });
		const blobs = new THREE.InstancedMesh(blobGeo, blobMat, 8);
		blobs.count = 0;
		blobs.frustumCulled = false;
		blobs.renderOrder = 1;
		const bm = new THREE.Matrix4();
		// you: a white ring at your feet (G), so your figure is the one to find in a crowd
		const youGeo = new THREE.RingGeometry(0.3, 0.38, 32).rotateX(-PI / 2);
		const youMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
		const youRing = new THREE.Mesh(youGeo, youMat);
		youRing.name = 'you';
		youRing.renderOrder = 2;
		youRing.visible = false;
		const placeBlobs = () => {
			if (me) {
				// on a raised floor (a stage) the ring goes up with you; the walking bob does not move it
				const by = me.root.children[0]?.position.y ?? 0;
				// (out on a run, WORK-SPEC §2.15: your post is empty, no ring)
				youRing.visible = !me.root.userData.gone;
				youRing.position.set(me.root.position.x, 0.016 + (me.pose === 'stand' && by > 0.1 ? by : 0), me.root.position.z);
			}
			let i = 0;
			const put = (a: Actor | null) => { if (!a || i >= 8 || a.root.userData.gone) return; bm.makeTranslation(a.root.position.x, 0.012, a.root.position.z); blobs.setMatrixAt(i++, bm); };
			put(me);
			for (const o of others) put(o.actor);
			rt?.each(put);
			rtGone?.each(put);
			blobs.count = i;
			blobs.instanceMatrix.needsUpdate = true;
		};

		/**
		 * The camera (G): zoom 1 is the whole venue; closer, it follows your figure, so you watch yourself
		 * walk and do things like in a game. The default zoom makes the figure about a fifth of the stage
		 * tall on a phone (zFollow); pinch or the wheel go from the whole venue (1) to a little closer than
		 * that. The followed point lerps after the figure; a drag looks around (`pan`) and drifts back when
		 * you walk. Close up, the figure sits a little below the middle of the free view (the header is on
		 * top, the pills above the head).
		 */
		const fol: [number, number] = [0, 0];
		let folSet = false;
		/**
		 * The free view, in canvas pixels from the top: under the header, over the drawer when it is open and over
		 * the options popover. Measured on a layout change (measureBand), never per frame.
		 */
		const band: [number, number] = [58, 1];
		const measureBand = () => {
			// on shift: under the shift card (measured, §2.14), else under the header
			const cardEl = player.shift && shiftHere ? host?.querySelector('[data-shift]') : null;
			const cardH = cardEl ? cardEl.getBoundingClientRect().height : heights.card;
			const top = cardH > 0 && player.shift && shiftHere ? 60 + cardH + 6 : 58;
			let bottom = drawerOpen && !wide ? Math.max(top + 120, (host?.clientHeight ?? height) * (1 - DRAWER_OPEN)) : height;
			// the chip row over the list: you and the labels stay above it
			if (chipsEl && !(drawerOpen && !wide)) bottom = Math.min(bottom, Math.max(top + 120, chipsEl.offsetTop - 6));
			// the shop's catalogue over the bottom: you browse the shelf in the strip above it
			if (shopOpen && !wide) bottom = Math.min(bottom, Math.max(top + 120, (host?.clientHeight ?? height) * (1 - SHOP_SHEET)));
			// the options popover over the bottom of the view: you stay above it
			if (popEl && !wide) bottom = Math.min(bottom, Math.max(top + 120, popEl.offsetTop - 8));
			// the task chip (its bottom 62 px over the quarter the drawer keeps; 66 px from the bottom wide) and the task panel
			const stageH = host?.clientHeight ?? height;
			if (heights.chip > 0) bottom = Math.min(bottom, Math.max(top + 120, stageH - (wide ? 66 : stageH * 0.25 + 70) - heights.chip - 6));
			if (heights.panel > 0 && !wide) bottom = Math.min(bottom, Math.max(top + 120, stageH - heights.panel - 6));
			band[0] = top;
			band[1] = Math.min(height, bottom);
		};
		const viewBand = () => {
			if (!walkLive) return band;
			wband[1] = height - 6;
			return wband;
		};
		// (on shift the work zone sits in the middle of the free band; following you, a little below it)
		const fyWant = () => { const [a, b] = viewBand(); return Math.max(0.2, Math.min(0.75, ((a + b) / 2 + (rt ? 0 : (b - a) * 0.1)) / height)); };
		let fyCur = 0.58;
		let zFollow = 1;
		let zoomUser = false;
		const FOCUS_Y = 0.8;
		const bc = new THREE.Vector3();
		const fit = () => {
			if (!h || !fitCamera) return null;
			const aspect = width / height;
			const portrait = aspect < 0.9;
			const r = fitCamera(THREE, cam, h.bounds, angle, aspect, { pad: portrait ? 0.02 : 0.06 });
			const L0 = cam.left, R0 = cam.right, T0 = cam.top, B0 = cam.bottom;
			// the figure (projected height ≈ H cos pitch) at about 20 % of the whole stage
			const stageH = Math.max(1, host?.clientHeight ?? height);
			const figH = (me?.height ?? 1.2 * FIG_SCALE) * Math.cos((35 * PI) / 180);
			zFollow = Math.max(1, Math.min(5, (0.2 * stageH * (T0 - B0)) / (figH * height)));
			// on shift (§2.14): your figure 18 to 24 % of the free band, clamped so the work zone fits it; under reduced
			// motion one framing holds every station of the routine (§8.2)
			const zb = rt ? (reduced ? rt.all() : rt.zone()) : null;
			if (zb) {
				const bandH = Math.max(60, band[1] - band[0]);
				const zFig = (0.21 * bandH * (T0 - B0)) / (figH * height);
				cam.updateMatrixWorld(true);
				const e = cam.matrixWorld.elements;
				let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
				for (const cx of [zb.x0, zb.x1]) for (const cz of [zb.z0, zb.z1]) for (const cy of [0, 1.8]) {
					const px = cx * e[0] + cy * e[1] + cz * e[2], py = cx * e[4] + cy * e[5] + cz * e[6];
					x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
				}
				const zFit = Math.min((0.94 * (R0 - L0)) / Math.max(0.1, x1 - x0), (0.9 * (T0 - B0) * (bandH / height)) / Math.max(0.1, y1 - y0));
				zFollow = Math.max(1, Math.min(5, reduced ? zFit : Math.min(zFig, zFit)));
			}
			if (!zoomUser) zoom = zFollow;
			const z = Math.max(1, zoom);
			// (on shift the followed point, the work zone's centre, is the view's centre at any zoom; else zoom 1 is the venue)
			const k = zb ? 1 : 1 - 1 / z;
			h.bounds.getCenter(bc);
			const tx = bc.x + (fol[0] + pan[0] - bc.x) * k, tz = bc.z + (fol[1] + pan[1] - bc.z) * k, ty = bc.y + (FOCUS_Y - bc.y) * k;
			cam.position.x += tx - bc.x;
			cam.position.y += ty - bc.y;
			cam.position.z += tz - bc.z;
			cam.updateMatrixWorld(true);
			const hw = (R0 - L0) / 2 / z, hh = (T0 - B0) / 2 / z;
			const cx0 = ((L0 + R0) / 2) * (1 - k), cy0 = ((T0 + B0) / 2) * (1 - k);
			// where the followed point sits, from the top: the middle of the whole venue at zoom 1; close up,
			// a little below the middle of the free view (under the header, over the drawer)
			const fy = 0.5 + (fyCur - 0.5) * k;
			cam.left = cx0 - hw;
			cam.right = cx0 + hw;
			cam.top = cy0 + 2 * hh * fy;
			cam.bottom = cam.top - 2 * hh;
			cam.zoom = 1;
			cam.updateProjectionMatrix();
			return r;
		};
		/** the followed point catches up with your figure (snaps under reduced motion and at the start) */
		const follow = (dt: number) => {
			if (!me) return false;
			let px = me.root.position.x, pz = me.root.position.z;
			let moved = false;
			// on shift the camera holds the work zone and pans only when your figure leaves it (§2.14); under reduced
			// motion it holds the routine's one framing (§8.2). 8 s after a look around it eases back.
			const zb = rt ? (reduced ? rt.all() : rt.zone()) : null;
			if (zb) {
				const inZone = px >= zb.x0 && px <= zb.x1 && pz >= zb.z0 && pz <= zb.z1;
				// (the routine just started, you may still be walking in: the view opens on the zone itself)
				if (inZone || reduced || zoneSnap) { px = (zb.x0 + zb.x1) / 2; pz = (zb.z0 + zb.z1) / 2; }
				zoneSnap = false;
				if (!gest && touchedAt && performance.now() - touchedAt > 8000) {
					touchedAt = 0;
					if (zoomUser) { zoomUser = false; moved = true; }
				}
				if (!gest && !touchedAt && (pan[0] || pan[1])) { const d = 1 - Math.min(1, dt * 2); pan[0] *= d; pan[1] *= d; if (Math.hypot(pan[0], pan[1]) < 0.01) pan[0] = pan[1] = 0; moved = true; }
			}
			const fw = fyWant();
			if (Math.abs(fw - fyCur) > 0.001) { fyCur = reduced || !folSet ? fw : fyCur + (fw - fyCur) * (1 - Math.exp(-dt * 8)); moved = true; }
			if (!folSet || reduced) { moved ||= fol[0] !== px || fol[1] !== pz; fol[0] = px; fol[1] = pz; folSet = true; return moved; }
			const dx = px - fol[0], dz = pz - fol[1];
			if (Math.abs(dx) < 0.003 && Math.abs(dz) < 0.003) return moved;
			const kk = 1 - Math.exp(-dt * 5);
			let sx = dx * kk, sz = dz * kk;
			// on shift the pan is at most 0.6 m/s (§2.14)
			if (zb) { const l = Math.hypot(sx, sz), cap = 0.6 * dt; if (l > cap) { sx *= cap / l; sz *= cap / l; } }
			fol[0] += sx;
			fol[1] += sz;
			// walking brings a looked-around view back to you
			if (me.busy() && !gest && (pan[0] || pan[1])) { const d = 1 - Math.min(1, dt * 3); pan[0] *= d; pan[1] *= d; if (Math.hypot(pan[0], pan[1]) < 0.01) pan[0] = pan[1] = 0; }
			return true;
		};
		const following = () => {
			if (!me || !folSet) return false;
			let px = me.root.position.x, pz = me.root.position.z;
			const zb = rt ? (reduced ? rt.all() : rt.zone()) : null;
			if (zb && (reduced || (px >= zb.x0 && px <= zb.x1 && pz >= zb.z0 && pz <= zb.z1))) { px = (zb.x0 + zb.x1) / 2; pz = (zb.z0 + zb.z1) / 2; }
			return Math.abs(px - fol[0]) >= 0.003 || Math.abs(pz - fol[1]) >= 0.003 || Math.abs(fyWant() - fyCur) > 0.001 || (!!zb && !touchedAt && !!(pan[0] || pan[1]));
		};
		const invalidate = () => {
			if (!raf && !stopped && !lost) raf = requestAnimationFrame(frame);
		};
		/**
		 * a paid cruise (lagoon, Bonny): you sit on mover:boat and it sails along the jetty and back.
		 * The ferry shift's own sail beats leave this alone while userData.ride is set.
		 */
		let cruise: {
			my: number;
			boat: THREE_NS.Object3D;
			x0: number; y0: number; z0: number; ry0: number; vis0: boolean;
			ms0: number; dur: number;
			lines: { at: number; text: string; eat?: boolean }[];
			said: number;
			done: () => void;
		} | null = null;
		let cruiseAbort = false;
		const smooth = (k: number) => { const t = Math.min(1, Math.max(0, k)); return t * t * (3 - 2 * t); };
		/** park the boat where the cruise found it, and step you back onto the jetty when the ride itself ended */
		function finishCruise(stepOff: boolean) {
			const c = cruise;
			if (!c) return;
			cruise = null;
			cruiseAbort = false;
			endCruise = null;
			rideNote = '';
			c.boat.userData.ride = false;
			c.boat.position.set(c.x0, c.y0, c.z0);
			c.boat.rotation.y = c.ry0;
			c.boat.visible = c.vis0;
			if (stepOff && me && c.my === seq && !stopped) me.place('idle', c.x0, c.z0 + 1.65, Math.PI, { ms: reduced ? 0 : 350 });
			c.done();
			invalidate();
		}
		const anyBusy = () => !!(me?.busy() || others.some((o) => o.actor.busy()) || turnTw || (!walkLive && following()) || rt?.busy() || rtGone?.busy() || (walkLive && wk?.busy()));
		const animating = () => !!(h?.animates() && !reduced) || !!me?.animates() || others.some((o) => o.actor.animates()) || !!crowd?.animates() || steps.length > 0 || anyBusy() || !!rt || !!cruise;

		function frame(ms: number) {
			raf = 0;
			// the place chat covers the stage (PLACE-CHAT-SPEC §3.1): nothing draws until it closes (kickStage restarts)
			if (stopped || lost || !h || chatCover) return;
			const t0 = performance.now();
			const dt = last ? Math.min(0.1, (ms - last) / 1000) : 1 / 30;
			// 30 fps cap; on shift 20 when only loops play, 30 while anyone walks or a prop tweens (§10)
			const fps = rt && !anyBusy() ? PERF.routine.loopFps : PERF.routine.walkFps;
			if (last && ms - last < 1000 / (fps + 1)) { invalidate(); return; }
			last = ms;
			let moved = false;
			if (turnTw && viewYaw) {
				const k = reduced ? 1 : Math.min(1, (ms - turnTw.t0) / 280);
				const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
				angle = turnTw.from + (turnTw.to - turnTw.from) * e;
				if (k >= 0.5 && !turnTw.switched) { turnTw.switched = true; h.setYaw(yawIdx); renderer.shadowMap.needsUpdate = true; }
				if (k >= 1) { angle = viewYaw(yawIdx); turnTw = null; }
				camMoved = true;
			}
			hallFrame(dt);
			// Walk: the stick moves you (before your clip advances), the camera follows; the nearest thing to do
			if (walkLive && wk && wk.update(dt)) { moved = true; camMoved = true; nearNow(); }
			if (me && me.update(dt)) moved = true;
			for (const o of others) if (o.actor.update(dt)) moved = true;
			if (rt) {
				const r0 = performance.now();
				if (rt.update(dt)) moved = true;
				const rs = performance.now() - r0;
				rtMs = rtMs ? rtMs * 0.9 + rs * 0.1 : rs;
				if (rs > rtMax) rtMax = rs;
			}
			if (rtGone && rtGone.update(dt)) moved = true;
			// a cruise sails after the shift's movers, so the boat you are on is the one on screen
			if (cruise && me) {
				const c = cruise;
				// another tap took the figure: put the boat back and leave you to that. Skip steps you off.
				if (c.my !== seq) finishCruise(false);
				else if (cruiseAbort) finishCruise(true);
				else {
					const u = Math.min(1, (ms - c.ms0) / c.dur);
					const along = u < 0.38 ? smooth(u / 0.38) : u < 0.62 ? 1 : 1 - smooth((u - 0.62) / 0.38);
					const bob = reduced ? 0 : Math.sin(ms * 0.004) * 0.045 * (0.35 + along);
					const yaw = reduced ? 0 : Math.sin(ms * 0.0017) * 0.08 * along;
					c.boat.visible = true;
					c.boat.position.x = c.x0 - 4.6 * along;
					c.boat.position.y = c.y0 + bob;
					c.boat.rotation.y = yaw;
					const cy = Math.cos(yaw), sy = Math.sin(yaw), lx = 1.15;
					while (c.said < c.lines.length && u >= c.lines[c.said].at) {
						const line = c.lines[c.said++];
						rideNote = line.text;
						announce(line.text);
						if (line.eat) me.play('sitEat', { y: 0.6 });
					}
					me.root.position.set(c.boat.position.x + cy * lx, bob, c.boat.position.z - sy * lx);
					me.root.rotation.y = yaw;
					moved = true;
					if (u >= 1) finishCruise(true);
				}
			}
			if (!walkLive && follow(dt)) camMoved = true;
			if (moved || camMoved || blobs.count !== (me ? 1 : 0) + others.length + (rt?.figures() ?? 0)) placeBlobs();
			h.tick(ms / 1000, reduced);
			if (camMoved && !walkLive) fit();
			renderer.render(h.scene, viewCam());
			frames++;
			if (moved || camMoved) { placePills(); rt?.placeBubble(); }
			camMoved = false;
			const spent = performance.now() - t0;
			scriptMs = scriptMs ? scriptMs * 0.9 + spent * 0.1 : spent;
			if (dev) { frameMs[frameAt++ % frameMs.length] = spent; }
			// a hidden tab draws what it was asked to once, then stops; visibilitychange starts it again
			if (animating() && !document.hidden) invalidate();
		}

		// ------------------------------------------------------------ pills over the spots
		const spotPos = (s: Spot): [number, number, number] => {
			const o = s.npc ? others.find((x) => x.npc === s.npc) : s.handle ? others.find((x) => x.handle === s.handle) : null;
			if (o) return [o.actor.root.position.x, o.actor.height + 0.45, o.actor.root.position.z];
			const sl = slotOf.get(s.id);
			return sl ? [sl.ax, 1.5, sl.az] : [0, 1.5, 0];
		};
		/**
		 * Labels over the spots (G, update 3): a real button per spot with its emoji and its words, never on
		 * top of another one, never on your figure or under the floats, never cut off. The nearest few things
		 * to do in view get one, each at the first free place round its spot; a label that finds no room, or a
		 * spot off screen, shows none: no bare emoji discs, no edge icons. Every spot, labelled, is always in
		 * the chip row over the list, in the same order, with the colour of its ring on the floor.
		 */
		const pillSize = new Map<string, [number, number]>();
		const OFFS: [number, number][] = [[0, 0], [0, -46], [1, 0], [-1, 0], [1, -46], [-1, -46], [0, 46], [0, -92], [1, 46], [-1, 46], [2, 0], [-2, 0], [2, -46], [-2, -46], [0, -138], [1, -92], [-1, -92], [0, 92]];
		const placedR: number[] = [];
		/** the spots that have a label in the scene (tagged): placed each frame something moves */
		let curTagged: Spot[] = [];
		const hit4 = (x0: number, y0: number, x1: number, y1: number) => {
			for (let i = 0; i < placedR.length; i += 4) if (x0 < placedR[i + 2] && x1 > placedR[i] && y0 < placedR[i + 3] && y1 > placedR[i + 1]) return true;
			return false;
		};
		interface Ord { s: Spot; x: number; y: number; fy: number; behind: boolean; d: number; rank: number }
		const ord: Ord[] = [];
		const byRank = (a: Ord, b: Ord) => a.rank - b.rank || a.d - b.d;
		/** your head on screen (floats rise from it), and your figure's box (pills keep off it) */
		const head = { x: 0, y: 0, feet: 0 };
		function placeHead() {
			if (!me) return;
			const px = me.root.position.x, pz = me.root.position.z;
			const top = me.pose === 'lie' ? 0.9 : me.pose === 'seat' || me.pose === 'kneel' ? me.height * 0.8 : me.height + 0.05;
			v3.set(px, top, pz).project(viewCam());
			head.x = (v3.x * 0.5 + 0.5) * width;
			head.y = (-v3.y * 0.5 + 0.5) * height;
			v3.set(px, 0, pz).project(viewCam());
			head.feet = (-v3.y * 0.5 + 0.5) * height;
			// the floats rise from your head; under the toasts (two at most, under the header) when your head is up there
			const fy = floats.length ? Math.max(head.y, 58 + 112 + floatsTall()) : head.y;
			if (headEl) headEl.style.transform = `translate(${Math.round(head.x)}px, ${Math.round(fy)}px)`;
		}
		/** how tall the stack of stat floats is, risen (each 30 px, the rise 44 px) */
		const floatsTall = () => (floats.length ? 50 + floats.length * 30 : 0);
		function placePills() {
			placeHead();
			const [top, vb] = viewBand();
			const bottom = vb - 6, left = 4, right = width - 4;
			placedR.length = 0;
			// your figure and the floats over your head first: nothing covers you, no label sits under a float
			if (me) {
				const fh = Math.max(20, head.feet - head.y);
				const fy = floats.length ? Math.max(head.y, 58 + 112 + floatsTall()) : head.y;
				placedR.push(head.x - Math.max(fh * 0.3, floats.length ? 70 : 0), Math.min(head.y, fy) - 6 - floatsTall(), head.x + Math.max(fh * 0.3, floats.length ? 70 : 0), head.feet + 4);
			}
			ord.length = 0;
			const mx = me?.root.position.x ?? 0, mz = me?.root.position.z ?? 0;
			for (const s of curTagged) {
				const [x, y, z] = spotPos(s);
				// where it stands on the floor decides whether it is in view; the label goes over it
				v3.set(x, 0, z).project(viewCam());
				const fy = (-v3.y * 0.5 + 0.5) * height;
				v3.set(x, y, z).project(viewCam());
				ord.push({ s, x: (v3.x * 0.5 + 0.5) * width, y: (-v3.y * 0.5 + 0.5) * height, fy, behind: v3.z > 1, d: Math.hypot(x - mx, z - mz), rank: RANK[s.kind] ?? 2 });
			}
			ord.sort(byRank);
			// a few labels in the scene, the nearest things to do first; every spot has its chip in the row anyway
			const maxShown = wide ? 6 : 4;
			let n = 0;
			const sel = pop?.id ?? null;
			for (const o of ord) {
				const el = pillEls.get(o.s.id);
				if (!el) continue;
				// (its ring may sit a little under the chip row: the label still goes over it, above the row)
				const inView = !o.behind && o.x > left + 10 && o.x < right - 10 && o.fy > top + 24 && o.fy < bottom + 36;
				// the spot you are at (eating at that table, at your post) needs no label over you
				const here = o.d < 1.0 && !o.s.npc && !o.s.handle;
				let ok = false, px = o.x, py = o.y;
				if (inView && !here && (n < maxShown || o.s.id === sel)) {
					const [w, hgt] = sizeOf(o.s, el);
					for (const [ox, oy] of OFFS) {
						const cx = Math.max(left + w / 2, Math.min(right - w / 2, o.x + ox * (w / 2 + 6)));
						const cy = Math.max(top + hgt, Math.min(bottom, o.y + oy));
						if (!hit4(cx - w / 2 - 3, cy - hgt - 3, cx + w / 2 + 3, cy + 3)) { px = cx; py = cy; ok = true; break; }
					}
					if (ok) placedR.push(px - w / 2 - 3, py - hgt - 3, px + w / 2 + 3, py + 3);
				}
				if (ok) {
					n++;
					el.style.transform = `translate(${Math.round(px)}px, ${Math.round(py)}px) translate(-50%, -100%)`;
					if (el.style.visibility !== 'visible') el.style.visibility = 'visible';
				} else if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden';
			}
		}
		/** a label's size (measured once per text) */
		function sizeOf(s: Spot, el: HTMLElement): [number, number] {
			const key = `${s.id}|${s.label}|${s.disabled ?? ''}|${s.door ?? ''}`;
			let sz = pillSize.get(key);
			if (!sz) {
				sz = [el.offsetWidth || 120, el.offsetHeight || 44];
				pillSize.set(key, sz);
			}
			return sz;
		}

		// ------------------------------------------------------------ figures
		const kitOk = tier === 'high' && kitPolicy().use;
		const callsOf = (o: THREE_NS.Object3D) => { let n = 0; o.traverse((x) => { if ((x as THREE_NS.Mesh).isMesh && x.visible) n++; }); return n; };
		/** a figure: the kit while the draw-call budget allows it (and the policy wants it), else procedural */
		let kitCost = 16;
		// shoes off in a prayer hall (update 3): the salah is made barefoot; with shoes the knees and palms float by the sole
		const interior = interiorOf(player.city, pl);
		const barefoot = barefootIn(interior);
		/**
		 * `work`: your own figure on shift (WORK-SPEC §2.4, §2.9): the routine's calls are kept out of the kit's budget; a
		 * procedural figure (the low tier, or the kit off by policy) is built high-LOD with its two arms kept, so it can
		 * reach, carry and write; and it wears the job's work clothes when the Me page's switch is on (your view only)
		 */
		async function figure(look: PlayerState['avatar'] | null, wantKit: boolean, extra = false, work = false): Promise<Figure> {
			// rings, blobs, the congregation's three calls and a margin besides the venue itself
			// (on shift the routine's own calls are kept for it, for every figure: §10)
			const budget = PERF.venue[tier].calls - (h?.stats().calls ?? 16) - 3 - crowdCalls - (work || (player.shift && shiftHere) ? PERF.routine[tier].calls : 0);
			const kit = wantKit && kitOk && figuresCalls + kitCost <= budget;
			// extras (and the low tier) are one-mesh crowd figures; a procedural lead is baked to a few meshes
			const lowFig = extra || (tier === 'low' && !work);
			// dressed for a prayer hall (round 4): head covered, long clothes, the hat off; the shoes are in the rack
			let dressed = look && barefoot ? dressFor(interior, normalizeLook(look)) : look;
			if (work && player.shift && workClothesOn()) dressed = dressForWork(sess?.routine ?? (player.phase === 'ng' ? player.shift.job : `${player.city}:${player.shift.job}`), normalizeLook(dressed ?? look));
			// (gate) the hall is heated: the coat and the beanie go on the rack with the shoes
			const f = await buildFigure(THREE, dressed, { scale: FIG_SCALE, winter: barefoot ? false : winter, coat: barefoot ? false : coat, style: 'toon', castShadow: false, kit, wait: kit ? 4500 : 0, lod: lowFig ? 'low' : 'high', merge: true, ...(work && !kit ? { keepArms: true } : {}), ...(barefoot ? { barefoot } : {}) });
			const c = callsOf(f.root);
			if (f.kind === 'kit') kitCost = Math.max(kitCost, c);
			figuresCalls += c;
			return f;
		}

		function maxFigures() { return tier === 'high' ? PERF.venue.high.figures : PERF.venue.low.figures; }

		/** where an actor goes to use a slot with a clip: seated poses onto the seat, the rest stand at the approach point */
		function useSlot(a: Actor, sl: VenueSlot, clip: SimClip, o: { ms?: number; once?: boolean; then?: SimClip } = {}) {
			const pose = CLIPS[clip].pose;
			if ((pose === 'seat' || pose === 'astride') && sl.seat !== undefined) a.place(clip, sl.x, sl.z, sl.yaw, { y: sl.seat, ms: o.ms ?? 0, once: o.once, then: o.then });
			else a.place(clip, sl.ax, sl.az, sl.yaw, { y: sl.floor ?? 0, ms: o.ms ?? 0, once: o.once, then: o.then });
		}

		// ------------------------------------------------------------ the prayer hall (round 4)
		// The congregation is venue3d's instanced crowd; one clock (hallT, seconds) drives it, the kit imam's and your
		// clips (seeked to the same phase), so the rows, the imam and you pray in step. The hall's mode (a daily
		// congregation, Jumu'ah, a Sunday service, the vigil) is read from the wall clock every two seconds.
		let V3: typeof import('#lib/scene/venue3d.ts') | null = null;
		let hall: HallInfo | null = null;
		let crowd: Crowd | null = null;
		let crowdCalls = 0;
		let hallT = 0;
		let hallRate = 1;
		/** the wall clock the hall reads: the page's `now`, running on (the dev gallery's ?now= sets it) */
		const wall0 = untrack(() => now), perf0 = performance.now();
		const wall = () => wall0 + (performance.now() - perf0);
		/** a wall time (ms) on the hall's clock (s) */
		const clock = (ms: number) => hallT + (ms - wall()) / 1000;
		let scene: HallScene | null = null;
		let sceneKey = '';
		let crowdTags = '';
		let nextLook = 0;
		let nextBusy = 0;
		/** the hall moved on but you are in the middle of something (Jumu'ah with the imam): it waits */
		let seqLock = false;
		/** after your Jumu'ah the hall stays in its "after" (the khutbah is over for this visit) */
		let jumuahDone = false;
		/** what the imam or the preacher does now when the stage says so (a sequence), over the hall's mode */
		let seqImam: HallScene['imam'] | null = null;
		/** the kit figure playing the imam (the stage slot's NPC in a mosque), the preacher's (a church's) */
		let imamActor: Actor | null = null;
		let preacherActor: Actor | null = null;
		/** places the crowd leaves empty: yours, and a place you walked into */
		const vacated = new Set<number>();
		/** you in the hall's step: a program your kit figure follows, or your double in the crowd (no kit: the procedural avatar cannot pray) */
		let mine: { act: CrowdAct; at: { x: number; z: number; yaw: number; y: number } } | null = null;
		let double: CrowdMember | null = null;
		/** a sequence on the hall's clock: steps run when hallT reaches them (a frozen hall waits) */
		let steps: { at: number; run: () => void }[] = [];
		const mySection = (): 'men' | 'women' => (normalizeLook(player.avatar).body === 'f' ? 'women' : 'men');
		const placeOf = (sl: VenueSlot | null | undefined) => (sl?.place !== undefined && hall ? hall.places[sl.place] : null);
		/** the hall's mode now (sticky "after" once your Jumu'ah is done) */
		function modeNow() {
			const m = hallMode(interior, player.city, pl, wall());
			if (jumuahDone && m.kind === 'jumuah') return { ...m, phase: 'after' as const };
			return m;
		}
		/** your places that stay empty for you: the one the hall's spot uses now */
		function freePlaces(kind: string): Set<number> {
			const out = new Set<number>(vacated);
			if (!hall) return out;
			for (const s of curSpots.length ? curSpots : spots) {
				const sl = slotOf.get(s.id);
				if (sl?.place === undefined) continue;
				// in a mosque the Jumu'ah place is kept in Jumu'ah, the prayer place otherwise (no gap in a full row)
				if (hall.kind === 'mosque' && isJumuahSpot(s) !== (kind === 'jumuah')) continue;
				out.add(sl.place);
			}
			return out;
		}
		function sceneNow(): HallScene | null {
			if (!hall || !V3) return null;
			const mode = modeNow();
			return V3.hallScene(hall, mode, { now: wall(), clock, seed: hash32(`${player.city}:${pl}`), free: freePlaces(mode.kind), max: tier === 'low' ? 44 : 120 });
		}
		/** what the crowd shows now (copies of the scene's members, their acts kept up to date) */
		let cur: CrowdMember[] = [];
		/** the crowd to the hall's scene: the same people take the new acts; a changed hall is set again */
		function applyScene(sc: HallScene | null = sceneNow(), force = false) {
			if (!sc || !crowd) return;
			scene = sc;
			sceneKey = sc.key;
			const list = sc.members.filter((m) => !(m.tag === 'imam' && imamActor) && !(m.tag === 'preacher' && preacherActor) && !(m.tag?.startsWith('p:') && vacated.has(Number(m.tag.slice(2))))).map((m) => ({ ...m }));
			if (double) list.push(double);
			const tags = list.map((m) => m.tag).join(',');
			if (force || tags !== crowdTags) crowd.set(list, hallT);
			else crowd.acts((_m, i) => list[i].act, hallT, 0.8);
			cur = list;
			crowdTags = tags;
			invalidate();
		}
		/** new acts for the people the stage picks (null: as they are), blended in */
		function hallActs(pick: (m: CrowdMember) => CrowdAct | null, blend = 0.8) {
			if (!crowd) return;
			const next = cur.map((m) => pick(m));
			next.forEach((a, i) => { if (a) cur[i].act = a; });
			crowd.acts((_m, i) => next[i] ?? null, hallT, blend);
			invalidate();
		}
		/** the crowd as `cur` says, at once (someone moved or left) */
		function resetCrowd() {
			if (!crowd) return;
			crowd.set(cur, hallT);
			crowdTags = cur.map((m) => m.tag).join(',');
			invalidate();
		}
		/** your double in the crowd with an act (no kit figure: your procedural figure hides while it prays) */
		function setDouble(act: CrowdAct | null, at?: { x: number; z: number; yaw: number; y?: number }) {
			if (!crowd || !hall) return;
			// already there: a new act, blended
			if (act && at && double && double.x === at.x && double.z === at.z && cur.includes(double)) {
				const d = double;
				hallActs((m) => (m === d ? act : null));
				return;
			}
			cur = cur.filter((m) => m.tag !== 'me');
			if (!act || !at) {
				double = null;
				if (me) me.root.visible = true;
			} else {
				const look = dressFor(interior, normalizeLook(player.avatar));
				const women = look.body === 'f';
				// (her cover in its own colour: the hijab's, or the top's for round 4's gele)
				double = { x: at.x, z: at.z, yaw: at.yaw, ...(at.y ? { y: at.y } : {}), women, cloth: look.topColor, skin: SKIN[look.skin] ?? SKIN[3], cap: women && isWrap(look.hat) ? (look.hijabColor ?? HIJAB_DEFAULT) : women || look.hat === 'fila' ? look.topColor : '#f8fafc', act, tag: 'me' };
				cur.push(double);
				if (me) me.root.visible = false;
			}
			resetCrowd();
		}
		/** a kit figure's clip moved to `time` (seconds into it) when it has drifted: the rows and the imam stay in step */
		function seek(a: Actor, clip: string, time: number) {
			const ch = a.figure.character;
			if (!ch) return;
			const acts = (ch.mixer as unknown as { _actions: THREE_NS.AnimationAction[] })._actions;
			for (const x of acts) {
				if (x.getClip().name !== clip || !x.isRunning() || x.getEffectiveWeight() < 0.5) continue;
				const d = Math.abs(x.time - time);
				if (d > 0.25 && d < x.getClip().duration - 0.25) x.time = time;
			}
		}
		/** a kit actor following an act at a place (the imam, you): its clip, its pose, its phase */
		/** where each kit actor was last sent (a move already under way is not restarted every frame) */
		const sentTo = new WeakMap<Actor, string>();
		function followAct(a: Actor, act: CrowdAct, at: { x: number; z: number; yaw: number; y: number }, snap = false) {
			if (!V3 || a.kind !== 'kit') return;
			const want = V3.kitClipFor(act, hallT);
			// a clip this kit does not have yet plays as its fallback by name (actor.ts lowers a "missing" kneeling clip)
			const ch = a.figure.character;
			const clip: SimClip = ch && !ch.has(want.clip) ? CLIPS[want.clip].fallback : want.clip;
			const key = `${at.x},${at.z},${at.y},${clip}`;
			const far = Math.hypot(a.root.position.x - at.x, a.root.position.z - at.z) > 0.05;
			if ((far || a.clip !== clip) && !(a.busy() && sentTo.get(a) === key)) {
				sentTo.set(a, key);
				a.place(clip, at.x, at.z, at.yaw, { y: CLIPS[clip].pose === 'seat' ? at.y + 0.45 : at.y, ms: far && !snap && !reduced ? 900 : 0, fade: snap ? 0 : 0.3 });
			}
			if (clip === 'salah' || clip === 'salahSit' || clip === 'praise') seek(a, clip, want.time);
		}
		/** each frame: the hall's clock, its sequence, the crowd, the imam and you in step; the mode every two seconds */
		function hallFrame(dt: number) {
			if (!hall || !crowd) return false;
			hallT += dt * hallRate;
			while (steps.length && hallT >= steps[0].at) steps.shift()!.run();
			const now = performance.now();
			if (!seqLock && now >= nextLook) {
				nextLook = now + 2000;
				const sc = sceneNow();
				if (sc && sc.key !== sceneKey) applyScene(sc);
			}
			// Walk mode waits while the hall prays or worships together (you take your place): the line says why
			if (now >= nextBusy) {
				nextBusy = now + 2000;
				const m = modeNow();
				const line = m.kind === 'jamaah' ? 'Prayer time: you join the rows' : m.kind === 'jumuah' && m.phase !== 'after' ? "Jumu'ah: you join the rows" : m.kind === 'service' || m.kind === 'midweek' ? 'Service on: you join the pews' : m.kind === 'vigil' ? 'Vigil on: you join the pews' : null;
				if (line !== hallBusy) hallBusy = line;
			}
			const im = seqImam ?? scene?.imam;
			if (im && imamActor) followAct(imamActor, im.act, hall[im.at]);
			if (mine && me && me.kind === 'kit' && !me.busy()) followAct(me, mine.act, mine.at);
			return crowd.tick(hallT);
		}
		/** you leave your place: your program ends, your double goes, you show again */
		function leaveHall() {
			mine = null;
			if (double) setDouble(null);
		}
		/**
		 * You pray at your place in the hall (the spot's slot): with the congregation when one is praying (in its step),
		 * Jumu'ah with the whole hall (the khutbah's end, the imam down to the mihrab, two rak'ahs together, the
		 * tashahhud), or on your own; in a church you praise with the people, or kneel at the vigil.
		 */
		function hallPlay(spot: Spot, sl: VenueSlot) {
			const p = placeOf(sl);
			if (!hall || !p || !me) return false;
			const at = { x: sl.ax, z: sl.az, yaw: sl.yaw, y: sl.floor ?? 0 };
			// someone of the crowd standing in your place moves on
			if (sl.place !== undefined && !vacated.has(sl.place)) {
				vacated.add(sl.place);
				const n = cur.length;
				cur = cur.filter((m) => m.tag !== `p:${sl.place}`);
				if (cur.length !== n) resetCrowd();
			}
			const kit = me.kind === 'kit';
			const asMe = (act: CrowdAct) => {
				mine = { act, at };
				if (!kit) setDouble(act, at);
			};
			if (hall.kind === 'mosque') {
				const m = modeNow();
				if (isJumuahSpot(spot)) {
					// Jumu'ah: sitting for the khutbah's last words, then standing, then two rak'ahs with the imam and the rows
					seqLock = true;
					const t0 = hallT;
					const sit: CrowdAct = { kind: 'hold', pose: 'J' };
					const stand: CrowdAct = { kind: 'hold', pose: 'I' };
					const pray: CrowdAct = { kind: 'salah', t0: t0 + 7.5, rakahs: 2, before: 'I' };
					if (m.kind !== 'jumuah' || m.phase === 'after' || cur.length < 40) applyScene(V3!.hallScene(hall, { kind: 'jumuah', phase: 'khutbah', start: wall(), prayerAt: wall() + 7500, afterAt: wall() + 60_000, end: wall() + 120_000 }, { now: wall(), clock, seed: hash32(`${player.city}:${pl}`), free: freePlaces('jumuah'), max: tier === 'low' ? 44 : 120 }), true);
					seqImam = { at: 'pulpit', act: { kind: 'hold', pose: 'TALK' } };
					moveImamMember('pulpit', { kind: 'hold', pose: 'TALK' });
					hallActs((mm) => (mm.tag === 'me' || mm.tag === 'imam' ? null : sit));
					asMe(sit);
					steps = [
						{ at: t0 + 5, run: () => { seqImam = { at: 'front', act: stand }; moveImamMember('front', stand); hallActs((mm) => (mm.tag === 'me' ? null : stand), 1.0); asMe(stand); } },
						{ at: t0 + 7.5, run: () => { seqImam = { at: 'front', act: pray }; moveImamMember('front', pray); hallActs((mm) => (mm.tag === 'me' ? null : pray), 0.4); asMe(pray); } },
						{
							at: t0 + 40,
							run: () => {
								// the prayer is over: people stay a while in dhikr; the imam sits with his book; the hall is in its "after"
								seqLock = false;
								jumuahDone = true;
								seqImam = null;
								const rest: CrowdAct = { kind: 'hold', pose: 'READ' };
								if (scene) scene = { ...scene, key: 'jumuah:after', imam: { at: 'rest', act: rest } };
								sceneKey = 'jumuah:after';
								moveImamMember('rest', rest);
							}
						}
					];
					return true;
				}
				// a congregation is praying: you join it, in its step
				const cong = cur.find((x) => x.tag !== 'me' && x.act.kind === 'salah' && !!x.act.cycle && x.act.t0 === (scene?.imam?.act as { t0?: number } | undefined)?.t0);
				if (m.kind === 'jamaah' || (m.kind === 'jumuah' && m.phase === 'prayer')) {
					if (cong && cong.act.kind === 'salah') {
						// one cycle with them from the next rak'ah's start, then sitting
						const local = (((hallT - cong.act.t0) % (cong.act.cycle ?? 1)) + (cong.act.cycle ?? 1)) % (cong.act.cycle ?? 1);
						const start = local < cong.act.rakahs * 10 ? hallT - (local % 10) : hallT + ((cong.act.cycle ?? 0) - local);
						asMe({ kind: 'salah', t0: start, rakahs: local < cong.act.rakahs * 10 ? cong.act.rakahs - Math.floor(local / 10) : cong.act.rakahs, before: 'I' });
						return true;
					}
				}
				// on your own: one rak'ah, then the tashahhud
				asMe({ kind: 'salah', t0: hallT, rakahs: 1, before: 'I' });
				return true;
			}
			// a church: praise with the people (they praise with you), or kneel at the vigil
			const kneel = spot.clip === 'pray';
			const act: CrowdAct = kneel ? { kind: 'hold', pose: 'KP' } : { kind: 'praise', t0: hallT };
			hallActs((mm) => (mm.tag === 'me' || mm.tag === 'preacher' || !mm.tag?.startsWith('p:') ? null : kneel ? { kind: 'hold', pose: 'KP' } : { kind: 'praise', t0: hallT + (Number(mm.tag.slice(2)) % 7) * 0.13, period: 4 }));
			if (!kit) setDouble(act, at);
			else mine = null;
			return kit ? false : true;
		}
		/** the mannequin imam (no kit figure for him) moves between the minbar and the mihrab */
		function moveImamMember(at: 'front' | 'pulpit' | 'rest', act: CrowdAct) {
			if (imamActor || !hall) return;
			const sp = hall[at];
			const im = cur.find((x) => x.tag === 'imam');
			if (!im) return;
			const moved = im.x !== sp.x || im.z !== sp.z;
			Object.assign(im, { x: sp.x, z: sp.z, yaw: sp.yaw, y: sp.y, act });
			if (moved) resetCrowd();
			else hallActs((mm) => (mm === im ? act : null), 0.6);
		}

		// ------------------------------------------------------------ build
		(async () => {
			const [V, A, P, R] = await Promise.all([venues, actors, pieces, room3d]);
			V3 = V;
			if (stopped) return;
			fitCamera = R.fitCamera;
			viewYaw = R.viewYaw;
			workPose = V.workPose;
			P.setRoundedBox(m.RB as unknown as new (w: number, h: number, d: number, seg: number, r: number) => THREE_NS.BufferGeometry);
			const yard = interiorOf(player.city, pl)!;
			// a workroom (§2.12): the room's template instead of the yard, its own sign; the yard's slot rules stay outside
			const wr = inRoom ? workroom : null;
			const d = wr ? { template: wr.room.template, variant: wr.room.variant } : yard;
			// door labels: one door per distinct label, in order (yards: doors 1-4)
			const doors: Record<number, string> = {};
			const labels = wr ? [] : [...new Set(spots.filter((s) => s.slot === 'door' && s.door).map((s) => s.door!))];
			labels.forEach((l, i) => (doors[i + 1] = l));
			h = V.buildVenue(THREE, { ...d, city: player.city, place: pl, sign: wr ? wr.room.sign : signOf(player.city, pl) }, { tier, night: isNight(now), doors, RoundedBoxGeometry: m.RB as never, closed: lotShut && !wr });
			fade = false;
			h.scene.add(figs, blobs, youRing);
			renderer.shadowMap.needsUpdate = true;
			// a prayer hall or a church: its congregation (three draw calls for everyone)
			hall = h.hall;
			if (hall) {
				crowd = V.buildCrowd(THREE, { church: hall.kind !== 'mosque' });
				figs.add(crowd.root);
				crowdCalls = 3;
			}
			// a mirrored lot is seen from the other front corner, as its twin is from this one
			yawIdx = h.view0;
			angle = R.viewYaw(yawIdx);

			// people: named NPCs and extras (venueNpcs), real players (up to 2)
			// (inside a workroom only the routine's cast and the room's own extras: §2.12)
			const ppl = wr ? [] : others0.slice(0, 2);
			const npcList = venueNpcs(player, pl, now, ppl.length, wr?.door ?? null);
			// on shift the routine's people come first (§2.4): up to 3 (2 on the low tier) are kept for them, named NPCs
			// are at most 2, then real players, then extras
			const onShift = !!(player.shift && shiftHere);
			const capOthers = Math.max(0, maxFigures() - 1 - (onShift ? (tier === 'high' ? 3 : 2) : 0));
			const used = new Map<string, number>();
			const takeSlot = (name: VenueSlot['name'], fromEnd = false): VenueSlot | null => {
				const all = h!.slots.filter((s) => s.name === name);
				if (!all.length) return null;
				const order = fromEnd ? [...all].reverse() : all;
				for (const s of order) if (!used.has(`${s.name}:${s.i}`)) { used.set(`${s.name}:${s.i}`, 1); return s; }
				return null;
			};
			// spot slots first (low indices), so extras never sit where you will walk
			assignSpots(spots);
			for (const sl of slotOf.values()) if (sl.name !== 'npc') used.set(`${sl.name}:${sl.i}`, 1);

			// you (on shift: in work clothes, with arms to work with when procedural)
			meWork = onShift;
			const meFig = await figure(player.avatar, true, false, onShift);
			if (stopped) { meFig.dispose(); return; }
			me = A.createActor(THREE, meFig, FIG_SCALE);
			me.still = reduced;
			me.onStep = footfall;
			figs.add(me.root);
			const [ex, ez] = h.entry.from;
			me.set(ex, ez, PI);

			// the others (each one is placed as it arrives)
			let n = 0;
			const named = npcList.filter((x) => x.named);
			const extras = npcList.filter((x) => !x.named);
			const want: { key: string; look: PlayerState['avatar'] | null; slot: VenueSlot | null; clip: SimClip; kit: boolean; npc?: string; handle?: string }[] = [];
			for (const x of onShift ? named.slice(0, 2) : named) want.push({ key: x.key, look: x.look, slot: x.slot === 'npc' ? takeSlot('npc') : takeSlot(x.slot) ?? takeSlot('npc'), clip: x.clip, kit: true, npc: x.key });
			for (const pp of ppl) want.push({ key: `@${pp.handle}`, look: pp.look, slot: takeSlot('npc'), clip: 'idle', kit: true, handle: pp.handle });
			// (a worship role, the imam of a mosque with no named one, is a lead figure: the kit, so he can pray)
			// (a role, a lot's keeper too, is tappable: its spot walks you up to them)
			for (const x of extras) want.push({ key: x.key, look: x.look, slot: takeSlot(x.slot, true) ?? takeSlot('npc', true), clip: x.clip, kit: x.key.startsWith('role:'), ...(x.key.startsWith('role:') ? { npc: x.key } : {}) });
			for (const w of want) {
				if (n >= capOthers || !w.slot) continue;
				n++;
				const f = await figure(w.look, w.kit, !w.kit);
				if (stopped) { f.dispose(); return; }
				// the imam leads the prayer: only a kit figure can; else his mannequin in the crowd does
				if (hall?.kind === 'mosque' && w.slot.name === 'stage' && f.kind !== 'kit') { f.dispose(); continue; }
				const a = A.createActor(THREE, f, FIG_SCALE);
				figs.add(a.root);
				useSlot(a, w.slot, w.clip);
				if (hall && w.slot.name === 'stage') { if (hall.kind === 'mosque') imamActor = a; else preacherActor = a; }
				// people standing about face the room's middle
				if (w.slot.name === 'npc') a.faceTo(0, 0.5, 0);
				others.push({ actor: a, key: w.key, slot: w.slot, npc: w.npc, handle: w.handle });
			}
			if (hall) {
				applyScene(sceneNow(), true);
				// the imam is where the hall's moment puts him from the first frame (the minbar in the khutbah)
				// (read through a cast: TypeScript keeps `scene` narrowed to null across the call that set it)
				const sc0 = scene as HallScene | null;
				if (imamActor && sc0?.imam) followAct(imamActor, sc0.imam.act, hall[sc0.imam.at], true);
			}
			ctl?.spots(spots);
			ready = true;
			resize();
			invalidate();

			// walk in, or show what just happened (go-and-do), or the shift
			const intentNow = untrack(() => intent);
			const shiftSpot = player.shift && shiftHere ? spots.find((s) => s.kind === 'work') : null;
			if (intentNow && intentNow.type !== 'go') {
				const s = spotFor(intentNow);
				if (s) await ctl!.play(s, null, 'show');
				else walkIn();
			} else if (shiftSpot) {
				await ctl!.play(shiftSpot, null, 'show');
			} else walkIn();
		})().catch((e) => {
			if (dev) console.error('venue stage', e);
			if (!stopped) failed = 'unsupported';
		});

		/** your figure again, for work (arms, work clothes) or back in your own look; where it stood, doing what it did (§2.9) */
		async function rebuildMe(forWork: boolean) {
			if (!me || !h) return;
			meWork = forWork;
			const A = await actors;
			const f = await figure(player.avatar, true, false, forWork);
			if (stopped || !me) { f.dispose(); return; }
			const old = me;
			const a = A.createActor(THREE, f, FIG_SCALE);
			a.still = reduced;
			a.onStep = footfall;
			a.set(old.root.position.x, old.root.position.z, old.yaw);
			a.play(old.clip === 'walk' || old.clip === 'run' || old.clip === 'carryWalk' ? (a.figure.character?.rest ?? 'idle') : old.clip, { y: old.root.children[0]?.position.y ?? 0 });
			figs.add(a.root);
			me = a;
			wk?.setActor(walkLive ? a : null);
			old.dispose();
			placeBlobs();
			invalidate();
		}

		function walkIn() {
			if (!me || !h) return;
			const [cx, cz] = [h.slot('center')?.ax ?? 0, h.slot('center')?.az ?? 0];
			if (reduced) { me.set(cx, cz, 0); invalidate(); return; }
			// in from the door in 600 ms (§2.8 step 2)
			void me.walk([h.entry.to, [cx, cz]], { speed: 2.2, maxMs: 600 }).then(() => { me?.face(0, 300); invalidate(); });
			invalidate();
		}

		/** the spot an intent (an action that already ran, or the shift) shows */
		function spotFor(it: { type: string; params: Record<string, string | number> }): Spot | null {
			const ps = it.params ?? {};
			for (const s of curSpots.length ? curSpots : spots) {
				for (const o of s.options) {
					if (!o.act || o.act.type !== it.type) continue;
					const keys = Object.keys(ps);
					if (keys.every((k) => String(o.act!.params[k] ?? '') === String(ps[k]))) return s;
				}
				if (it.type === 'work' && s.kind === 'work') return s;
			}
			return null;
		}

		/** spot → slot instance: labelled doors in label order, gist at its NPC, the rest in turn */
		function assignSpots(list: Spot[]) {
			if (!h) return;
			slotOf.clear();
			const taken = new Map<string, number>();
			const labels = [...new Set(list.filter((s) => s.slot === 'door' && s.door).map((s) => s.door!))];
			for (const s of list) {
				if (s.npc || s.handle) continue;
				let sl: VenueSlot | null = null;
				if (s.slot === 'door') sl = h.slot('door', s.door ? labels.indexOf(s.door) + 1 : 0);
				else if (s.slot === 'mat' && h.hall?.kind === 'mosque') {
					// your place in the rows (round 4): the men's rows or the women's section; Jumu'ah's own place, the daily prayer's
					// (while Jumu'ah fills the hall, one place in the row is yours for both: no second gap)
					const mats = h.slots.filter((x) => x.name === 'mat' && x.section === mySection());
					const m = modeNow();
					sl = (isJumuahSpot(s) || (m.kind === 'jumuah' && m.phase !== 'after') ? mats[1] : mats[0]) ?? mats[0] ?? null;
				} else {
					const all = h.slots.filter((x) => x.name === s.slot);
					const k = taken.get(s.slot) ?? 0;
					sl = all.length ? all[k % all.length] : h.slot('center');
					taken.set(s.slot, k + 1);
				}
				if (sl) slotOf.set(s.id, sl);
			}
		}

		// ------------------------------------------------------------ WALK MODE: the people to keep out of, the nearest spot
		/** a person's room on the floor: with yours (20 cm) shoulders do not overlap even from behind */
		const BODY_R = 0.3;
		let bodyFn: ((x: number, z: number, r: number) => void) | null = null;
		const putBody = (a: Actor | null) => { if (a && bodyFn && a !== me && a.root.visible && !a.root.userData.gone) bodyFn(a.root.position.x, a.root.position.z, BODY_R); };
		/** the named NPCs, extras, real players, the routine's cast and the congregation (no allocation) */
		const visitBodies = (fn: (x: number, z: number, r: number) => void) => {
			bodyFn = fn;
			for (let i = 0; i < others.length; i++) putBody(others[i].actor);
			rt?.each(putBody);
			rtGone?.each(putBody);
			for (let i = 0; i < cur.length; i++) if (cur[i].tag !== 'me') fn(cur[i].x, cur[i].z, BODY_R);
			bodyFn = null;
		};
		/** where a spot is on the floor (its NPC, the player, or its slot's approach point), into sx, sz */
		let sx = 0, sz = 0;
		const spotXZ = (s: Spot) => {
			if (s.npc || s.handle) {
				for (let i = 0; i < others.length; i++) {
					const o = others[i];
					if ((s.npc && o.npc === s.npc) || (s.handle && o.handle === s.handle)) { sx = o.actor.root.position.x; sz = o.actor.root.position.z; return true; }
				}
				return false;
			}
			const sl = slotOf.get(s.id);
			if (!sl) return false;
			sx = sl.ax; sz = sl.az;
			return true;
		};
		/** the nearest spot within 1.2 m (the way out when nothing is nearer); Svelte hears only a change */
		function nearNow() {
			if (!me || !h) return;
			const mx = me.root.position.x, mz = me.root.position.z;
			let best: string | null = null, bd = Infinity;
			for (let i = 0; i < curTagged.length; i++) {
				const s = curTagged[i];
				if (!spotXZ(s)) continue;
				const d = (sx - mx) * (sx - mx) + (sz - mz) * (sz - mz);
				// (a keeper behind a counter or a pastor on the dais is out of reach of the floor: a person counts from 1.8 m)
				const r = s.npc || s.handle ? 1.8 : 1.2;
				if (d < r * r && d < bd) { bd = d; best = s.id; }
			}
			// the door: just inside the doorway (a workroom has its own ‹ Outside spot)
			if (!inRoom) {
				const dx = h.entry.to[0] - mx, dz = h.entry.to[1] + 0.5 - mz, dd = dx * dx + dz * dz;
				if (dd < 1.2 * 1.2 && dd < bd) best = 'door';
			}
			if (best !== walkNear) walkNear = best;
		}
		async function ensureWalk(): Promise<WalkCtl | null> {
			if (wk) return wk;
			const W3 = await import('#lib/scene/walk.ts');
			if (stopped || !h || wk) return wk;
			const hh = h;
			const [W, D] = hh.size;
			wk = W3.createWalk(THREE, {
				grid: () => (wgrid ??= W3.venueGrid(THREE, { root: hh.root, size: hh.size, free: hh.free, from: [hh.entry.to[0], hh.entry.to[1]] })),
				bodies: visitBodies,
				box: hh.info.open ? { x0: -Infinity, x1: Infinity, z0: -Infinity, z1: Infinity } : { x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 },
				view: yawIdx,
				// the walls the camera looks at stand full, the ones behind it drop to stubs (the tap view's own rule)
				setView: (i) => { yawIdx = i; if (viewYaw) angle = viewYaw(i); h?.setYaw(i); renderer.shadowMap.needsUpdate = true; },
				reduced,
				canSteer: () => !acting && !busy && !seqLock && !rt,
				onSteer: () => {
					// you take the figure: a clip winding down or a prayer place ends; the card closes
					seq++;
					if (mine || double) leaveHall();
					if (pop) pop = null;
				},
				kick: invalidate
			});
			wk.resize(width, height);
			return wk;
		}

		// ------------------------------------------------------------ controller
		let seq = 0;
		/**
		 * Lagoon cruise and the Bonny ferry: sit on the jetty's boat, sail along the water, and step off.
		 * False when this place has no boat (the old wave stays).
		 */
		async function sailCruise(my: number, id: string): Promise<boolean> {
			const boat = h?.scene.getObjectByName('mover:boat');
			if (!boat || !me || !h) return false;
			const x0 = boat.position.x, y0 = boat.position.y, z0 = boat.position.z, ry0 = boat.rotation.y, vis0 = boat.visible;
			cruiseAbort = false;
			boat.userData.ride = true;
			boat.visible = true;
			me.place('sit', x0 + 1.15, z0, 0, { y: 0.6, ms: reduced ? 0 : 450 });
			rideNote = id === 'leisure:ferry' ? 'Life jacket on. For the picture.' : 'You step onto the boat.';
			announce(rideNote);
			endCruise = () => {
				cruiseAbort = true;
				if (cruise) finishCruise(true);
				else invalidate();
			};
			invalidate();
			const boardUntil = performance.now() + (reduced ? 80 : 520);
			while (performance.now() < boardUntil && !cruiseAbort && my === seq && !stopped) await wait(40);
			if (!me || stopped || my !== seq || cruiseAbort) {
				boat.userData.ride = false;
				boat.position.set(x0, y0, z0);
				boat.rotation.y = ry0;
				boat.visible = vis0;
				rideNote = '';
				endCruise = null;
				if (cruiseAbort && me && my === seq && !stopped) me.place('idle', x0, z0 + 1.65, Math.PI, { ms: reduced ? 0 : 350 });
				cruiseAbort = false;
				invalidate();
				return true;
			}
			const lines = id === 'leisure:ferry'
				? [
					{ at: 0.02, text: 'The boat pulls off the jetty.' },
					{ at: 0.4, text: 'Creeks and mangroves. A gas flare on the horizon.' },
					{ at: 0.78, text: 'Back alongside.' }
				]
				: [
					{ at: 0.02, text: 'The boat pulls off the jetty.' },
					{ at: 0.4, text: 'Jollof comes round. It is hot.', eat: true },
					{ at: 0.62, text: "Somebody's phone falls in." },
					{ at: 0.84, text: 'Back at the jetty.' }
				];
			await new Promise<void>((resolve) => {
				cruise = { my, boat, x0, y0, z0, ry0, vis0, ms0: performance.now(), dur: reduced ? 3400 : 13000, lines, said: 0, done: resolve };
				invalidate();
			});
			return true;
		}

		ctl = {
			rebuild() {},
			spotFor: (it) => spotFor(it),
			spots(list) {
				curSpots = list;
				if (!h) return;
				assignSpots(list);
				const rings: { x: number; z: number; color: string; off?: boolean }[] = [];
				for (const s of list) {
					// no ring for "Look around" (everywhere), for people (their name is over them) or your post on shift
					if (s.kind === 'hunt' || s.kind === 'people' || (shiftHere && s.kind === 'work')) continue;
					const [x, , z] = spotPos(s);
					rings.push({ x, z, color: KIND_COLOR[s.kind] ?? '#22c55e', off: !!s.disabled });
				}
				h.setRings(rings);
				ctl?.replace();
			},
			replace() {
				curTagged = tagged;
				tick().then(() => { placePills(); invalidate(); });
			},
			async play(spot, opt, then = 'post') {
				if (!me || !h) return;
				const my = ++seq;
				// another spot on shift: the routine lets go of your figure; the customer waits; you walk back after (§2.13)
				if (rt && spot.kind !== 'work') rt.away(20_000);
				const sl = slotOf.get(spot.id);
				// leaving your place in a hall: your prayer there ends
				if (mine || double) leaveHall();
				const npc = spot.npc ? others.find((o) => o.npc === spot.npc) : null;
				const clip: SimClip = spot.clip;
				const settle = SETTLE_CLIP[clip];
				let tx: number, tz: number, face: number;
				if (npc) {
					const p = npc.actor.root.position;
					// stand in front of them (the way they face), 0.9 m off, facing them
					tx = p.x + Math.sin(npc.actor.yaw) * 0.9; tz = p.z + Math.cos(npc.actor.yaw) * 0.9;
					face = Math.atan2(p.x - tx, p.z - tz);
				} else if (sl) {
					tx = sl.ax; tz = sl.az; face = sl.yaw;
				} else { tx = 0; tz = 0.5; face = 0; }
				// at work: your post (beside the stall, out of the doorway, on the okada), facing the camera
				const wp = spot.kind === 'work' && sl && workPose ? workPose(sl, clip) : null;
				if (wp) { tx = wp.x; tz = wp.z; }
				/** a place in a hall's rows (a mosque's, a church's pews) */
				const inHall = !!h.hall && spot.kind === 'leisure' && sl?.place !== undefined;
				[tx, tz] = h.clamp(tx, tz);
				const post = then === 'post' && opt?.act ? send(opt.act) : null;
				// walk there and post at the same moment (§2.8 step 4); the result lands once you are seen
				// doing it (G: the toast and the floats come with the clip, not before you get there)
				if (reduced) me.set(tx, tz, face);
				else {
					const path = route(me.root.position.x, me.root.position.z, tx, tz);
					await me.walk(path, { speed: 1.3, maxMs: 2400 });
				}
				const res = post ? await post : null;
				if (res && !res.ok) {
					await res.land();
					if (my !== seq || !me) return;
					me.face(face, 200);
					me.shake();
					invalidate();
					return;
				}
				if (my !== seq || !me) { await res?.land(); return; }
				// a door in a yard: in for a moment, the scene fades, back out
				if (sl && spot.slot === 'door' && h.info.open && spot.door) {
					fade = true;
					await wait(400);
					fade = false;
				}
				if (my !== seq || !me) { await res?.land(); return; }
				// the cruise is the boat leaving, not a wave at the jetty
				if ((spot.id === 'leisure:boat' || spot.id === 'leisure:ferry') && h.scene.getObjectByName('mover:boat')) {
					if (res) { await wait(reduced ? 0 : 350); if (my === seq) await res.land(); }
					if (my !== seq || !me) return;
					await sailCruise(my, spot.id);
					return;
				}
				if (wp && sl) {
					// the camera turns to the side that sees you at your post (nothing in front, your face if you sit)
					const v = bestView(wp.x, wp.z, wp.seat ?? null, wp.yaw, sl.floor ?? 0);
					if (v !== yawIdx) turnTo(v);
					const yaw = wp.yaw ?? (viewYaw ? viewYaw(v) - 0.3 : face);
					me.place(wp.clip, wp.x, wp.z, yaw, { y: wp.seat ?? sl.floor ?? 0, ms: reduced ? 0 : 350 });
				} else if (inHall && hallPlay(spot, sl!)) {
					// the hall's step plays it (you with the rows, or your double); it lands as you start
				} else if (sl && !npc) useSlot(me, sl, clip, { ms: reduced ? 0 : 350, ...(settle ? { once: true, then: settle } : {}) });
				else { me.face(face, 250); me.play(clip, settle ? { once: true, then: settle } : {}); }
				if (npc) npc.actor.faceTo(me.root.position.x, me.root.position.z, 300);
				invalidate();
				if (res) { await wait(reduced ? 0 : 650); await res.land(); }
				// prayer and praise in a hall go on (the tashahhud, the praise): no going back to idle
				if (inHall) return;
				// the clip plays at least 1.6 s; loops keep going up to 6 s, then idle at the slot (a shift keeps working)
				const hold = CLIPS[clip].loop ? 5400 : Math.max(1000, CLIPS[clip].seconds * 1000 - 650);
				setTimeout(() => {
					if (my !== seq || !me) return;
					if (player.shift && shiftHere && spot.kind === 'work') return;
					// its clip has ended: back to the beat the timeline is on now
					if (rt) { rt.back(); invalidate(); return; }
					if (wp) { me.play(wp.seat !== undefined ? (wp.clip === 'ride' ? 'ride' : 'sit') : 'idle', { y: wp.seat ?? sl?.floor ?? 0 }); invalidate(); return; }
					// a one-shot that settles (the rak'ah into the tashahhud) stays settled, in that clip's own pose
					if (settle) me.play(settle, { y: sl?.floor ?? 0 });
					else if (CLIPS[clip].pose === 'seat' && sl?.seat !== undefined) me.play('sit', { y: sl.seat });
					else me.play(me.figure.character?.rest ?? 'idle');
					invalidate();
				}, hold);
			},
			shake() { me?.shake(); invalidate(); },
			float(text, bad = false) {
				if (!me) return;
				const id = Date.now() + Math.random();
				floats = [...floats, { id, text, bad }];
				// the labels move off the floats while they rise, and back after
				setTimeout(() => { floats = floats.filter((f) => f.id !== id); tick().then(() => { placePills(); invalidate(); }); }, 1800);
				tick().then(() => { placePills(); invalidate(); });
			},
			walkTo(x, z) {
				if (!me || !h || reduced) return;
				const [cx, cz] = h.clamp(x, z);
				seq++;
				// a tap on the floor on shift: you walk there; after 6 s of nothing, back to the routine (§2.13)
				rt?.away(2500 + 6000);
				if (mine || double) leaveHall();
				void me.walk(route(me.root.position.x, me.root.position.z, cx, cz), { speed: 1.1, maxMs: 2500 });
				invalidate();
			},
			cheer() { if (me) { me.play('cheer', { once: true }); invalidate(); } },
			band() { measureBand(); camMoved = true; invalidate(); },
			walk(on) {
				if (on === walkLive) return;
				if (!on) {
					walkLive = false;
					wk?.leave();
					walkInput = null;
					walkNear = null;
					if (h && bg0 !== undefined) { h.scene.background = bg0; bg0 = undefined; }
					// back to the tap view on the side the walk ended on, following you
					if (viewYaw) angle = viewYaw(yawIdx);
					folSet = false;
					pan[0] = pan[1] = 0;
					measureBand();
					camMoved = true;
					tick().then(() => { placePills(); invalidate(); });
					invalidate();
					return;
				}
				void ensureWalk().then((w) => {
					if (!w || !me || !h || stopped || walkLive || !untrack(() => walkOn && !walkPause)) return;
					walkLive = true;
					// indoors, above the far wall is the ceiling's colour, not the night (no geometry: the tap view stays open)
					if (!h.info.open) { bg0 = h.scene.background; h.scene.background = new THREE.Color(h.info.wall).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(0.86); }
					// the grid now (once): the first step should not pay for it
					w.check(0, 0);
					w.setActor(me);
					w.enter();
					walkInput = w.input;
					nearNow();
					camMoved = true;
					invalidate();
				});
			},
			takePlace() {
				// a congregation is on: your place in the rows (the hall's own sequence), shown, never posted
				if (!h?.hall || mine || double || acting) return;
				const m = modeNow();
				const s = curSpots.find((x) => slotOf.get(x.id)?.place !== undefined && x.kind === 'leisure' && (h?.hall?.kind !== 'mosque' || isJumuahSpot(x) === (m.kind === 'jumuah')));
				if (s) void ctl?.play(s, null, 'show');
			},
			routine(s) {
				if (s === rtFor) return;
				rtFor = s;
				if (rt) {
					const old = rt;
					rt = null;
					stageHook = null;
					// an early clock-out (or the natural end): people finish their walk out, nobody new comes (§2.3)
					rtGone?.dispose();
					rtGone = old;
					old.stop();
					setTimeout(() => { if (rtGone === old) { rtGone = null; old.dispose(); invalidate(); } }, 9000);
					// back in your own clothes
					if (!s && meWork) void rebuildMe(false);
					camMoved = true;
					invalidate();
				}
				// the yard of a workroom job has no routine: its room has (§2.12)
				if (!s || !h || !me || (workroom && !inRoom)) return;
				void (async () => {
					const [lines, R3] = await Promise.all([loadSched().then((S) => S.loadLines(s.routine, player.city)), import('#lib/scene/routine3d.ts')]);
					if (stopped || rtFor !== s || !h || !V3) return;
					// clocked in inside this view: your figure for work (its arms, its clothes) at the post
					if (!meWork) await rebuildMe(true);
					if (stopped || rtFor !== s || !h) return;
					// room for the routine's people: extras step out (§2.4)
					const want = tier === 'high' ? 3 : 2;
					for (let i = others.length - 1; i >= 0 && maxFigures() - 1 - others.length < want; i--) {
						const o = others[i];
						if (!o.key.startsWith('extra:')) continue;
						o.actor.dispose();
						others.splice(i, 1);
					}
					const st = await R3.createRoutineStage({
						THREE, h, V: V3, figs, me: () => me, sess: s, lines, tier, reduced, scale: FIG_SCALE, winter, maxCast: Math.max(0, maxFigures() - 1 - others.length),
						npc: (key) => others.find((o) => o.npc === key)?.actor ?? null,
						serverNow, bubble: bubbleEl,
						project: (x, y, z, out) => { v3.set(x, y, z).project(cam); out[0] = (v3.x * 0.5 + 0.5) * width; out[1] = (-v3.y * 0.5 + 0.5) * height; },
						band: () => [band[0], band[1], width] as const,
						invalidate,
						say: (text, kind, id) => work?.say(text, kind, id),
						onEvent: (ev) => { rain = ev === 'rain'; worldEvent(ev, def?.template === 'yard'); }
					});
					if (stopped || rtFor !== s) { st.dispose(); return; }
					rt = st;
					stageHook = st.hook;
					// the camera starts on the work zone at once (then pans at most 0.6 m/s), under the card as it is now
					folSet = false;
					zoneSnap = true;
					measureBand();
					// the camera turns to the side that sees you at your post (§2.14)
					const p = st.post();
					if (p) { const v = workView(p, st.front(), st.spots()); if (v !== yawIdx) turnTo(v); }
					camMoved = true;
					placeBlobs();
					invalidate();
				})().catch((e) => { if (dev) console.error('routine', e); });
			},
			stats() {
				const info = renderer.info;
				return { calls: info.render.calls, tris: info.render.triangles, textures: info.memory.textures, geometries: info.memory.geometries, figures: (me ? 1 : 0) + others.length + (rt?.figures() ?? 0), scriptMs: Math.round(scriptMs * 100) / 100, frames, tier, kit: me?.kind ?? null, arms: me?.arms ?? null, view: yawIdx, zoom: +zoom.toFixed(2), zFollow: +zFollow.toFixed(2), fol: [+fol[0].toFixed(2), +fol[1].toFixed(2)], pan: [+pan[0].toFixed(2), +pan[1].toFixed(2)], size: [width, height], band: [Math.round(band[0]), Math.round(band[1])], zone: rt?.zone() ?? null, shell: h?.stats() ?? null, place: pl, template: h?.info.template, variant: h?.info.variant, room: inRoom, routine: rt?.stats() ?? null };
			}
		};

		/** a walk on the venue's free floor: straight when it can be, round a counter when it has to */
		function route(x0: number, z0: number, x1: number, z1: number): [number, number][] {
			if (!h) return [[x1, z1]];
			const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.25);
			let clear = true;
			for (let i = 1; i < steps; i++) { const t = i / steps; if (!h.free(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) { clear = false; break; } }
			if (clear) return [[x1, z1]];
			const [W, D] = h.size;
			const c = 0.5, gw = Math.round(W / c), gd = Math.round(D / c);
			const cell = (x: number, z: number): [number, number] => [Math.max(0, Math.min(gw - 1, Math.floor((x + W / 2) / c))), Math.max(0, Math.min(gd - 1, Math.floor((z + D / 2) / c)))];
			const free = (cx: number, cz: number) => h!.free(-W / 2 + (cx + 0.5) * c, -D / 2 + (cz + 0.5) * c);
			const path = A_gridPath?.(gw, gd, free, cell(x0, z0), cell(x1, z1)) ?? null;
			if (!path) return [[x1, z1]];
			return [...path.slice(0, -1).map(([cx, cz]) => [-W / 2 + (cx + 0.5) * c, -D / 2 + (cz + 0.5) * c] as [number, number]), [x1, z1]];
		}
		let A_gridPath: typeof import('#lib/scene/actor.ts').gridPath | null = null;
		actors.then((a) => (A_gridPath = a.gridPath));

		// ------------------------------------------------------------ gestures: pan, pinch zoom, tap the floor
		const pointers = new Map<number, { x: number; y: number }>();
		let gest: { kind: 'press'; x0: number; y0: number; pid: number } | { kind: 'pan'; pid: number; lx: number; ly: number } | { kind: 'pinch'; d0: number; z0: number } | null = null;
		const ray = new THREE.Raycaster();
		const ndc = new THREE.Vector2();
		const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
		const hit = new THREE.Vector3();
		const floorAt = (cx: number, cy: number) => {
			const r = canvas.getBoundingClientRect();
			ndc.set(((cx - r.left) / r.width) * 2 - 1, -(((cy - r.top) / r.height) * 2 - 1));
			fit();
			ray.setFromCamera(ndc, cam);
			return ray.ray.intersectPlane(floorPlane, hit) ? hit.clone() : null;
		};
		/** a look-around stays over the venue's floor */
		const clampPan = () => {
			if (!h) return;
			const [W, D] = h.size;
			pan[0] = Math.max(-W / 2 - fol[0], Math.min(W / 2 - fol[0], pan[0]));
			pan[1] = Math.max(-D / 2 - fol[1], Math.min(D / 2 - fol[1], pan[1]));
		};
		const zoomMax = () => Math.max(2, zFollow * 1.35);
		function down(e: PointerEvent) {
			if (lost) return;
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
			if (pointers.size === 2) {
				const [a, b] = [...pointers.values()];
				gest = { kind: 'pinch', d0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), z0: zoom };
				touchedAt = performance.now();
				return;
			}
			gest = { kind: 'press', x0: e.clientX, y0: e.clientY, pid: e.pointerId };
		}
		function move(e: PointerEvent) {
			if (!pointers.has(e.pointerId)) return;
			pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
			const g = gest;
			if (!g) return;
			if (g.kind === 'pinch' && pointers.size >= 2) {
				const [a, b] = [...pointers.values()];
				zoom = Math.max(1, Math.min(zoomMax(), g.z0 * (Math.hypot(a.x - b.x, a.y - b.y) / g.d0)));
				zoomUser = true;
				clampPan(); camMoved = true; invalidate();
				return;
			}
			if (g.kind === 'press' && g.pid === e.pointerId && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > 8) gest = { kind: 'pan', pid: g.pid, lx: g.x0, ly: g.y0 };
			const p = gest;
			if (p?.kind === 'pan' && p.pid === e.pointerId) {
				const a = floorAt(p.lx, p.ly), b = floorAt(e.clientX, e.clientY);
				// the view moves by k of the target's move (fit): divide it out so the floor sticks to the finger
				const k = 1 - 1 / Math.max(1, zoom);
				if (a && b && k > 0.05) { pan[0] += (a.x - b.x) / k; pan[1] += (a.z - b.z) / k; clampPan(); camMoved = true; touchedAt = performance.now(); invalidate(); }
				p.lx = e.clientX; p.ly = e.clientY;
			}
		}
		function up(e: PointerEvent) {
			if (!pointers.has(e.pointerId)) return;
			pointers.delete(e.pointerId);
			const g = gest;
			if (g?.kind === 'pinch') { gest = null; return; }
			gest = null;
			if (g?.kind === 'press' && e.type !== 'pointercancel') {
				pop = null;
				const p = floorAt(e.clientX, e.clientY);
				if (p) ctl?.walkTo(p.x, p.z);
			}
		}
		function wheel(e: WheelEvent) {
			e.preventDefault();
			zoom = Math.max(1, Math.min(zoomMax(), zoom * Math.exp(-e.deltaY * 0.0015)));
			zoomUser = true;
			touchedAt = performance.now();
			clampPan(); camMoved = true; invalidate();
		}
		canvas.addEventListener('pointerdown', down);
		canvas.addEventListener('pointermove', move);
		canvas.addEventListener('pointerup', up);
		canvas.addEventListener('pointercancel', up);
		canvas.addEventListener('wheel', wheel, { passive: false });
		kickStage = () => { measureBand(); camMoved = true; invalidate(); };
		/** the view (0-3) that sees a figure at (x, z): nothing in front of its chest and head, its face if it sits; this one if it can */
		function bestView(x: number, z: number, seat: number | null, yaw: number | null, floor: number): number {
			if (!h || !viewYaw) return yawIdx;
			let best = yawIdx, score = -Infinity;
			for (const v of [yawIdx, 0, 1, 2, 3]) {
				const hid = h.blocked(x, z, seat, v, floor);
				const facing = yaw === null ? 1 : Math.cos(yaw - viewYaw(v));
				const sc = (hid ? -hid * 4 : 10) + (facing > 0.3 ? 5 : facing * 4) + (v === yawIdx ? 0.5 : v === (h?.view0 ?? 0) ? 0.25 : 0);
				if (sc > score) { score = sc; best = v; }
			}
			return best;
		}
		/**
		 * The work view (§2.14): of the four, the one where nothing hides you at your post, your face is seen, and the
		 * customer at `front` covers at most a quarter of you (an orthographic view at 35° pitch: a figure nearer the camera
		 * is drawn lower by 0.57 m a metre nearer; two figures overlap when their screen x is within 0.55 m)
		 */
		function workView(p: { x: number; z: number; yaw: number | null }, f: { x: number; z: number } | null, zone: { x: number; z: number; seat?: number }[] = []): number {
			if (!h || !viewYaw) return yawIdx;
			let best = yawIdx, score = -Infinity;
			for (const v of [yawIdx, 0, 1, 2, 3]) {
				const a = viewYaw(v);
				// your post counts most; the zone's other stations (the bed, the desk) each count too
				let hid = h.blocked(p.x, p.z, null, v, 0);
				for (const z of zone) hid += 0.5 * h.blocked(z.x, z.z, z.seat ?? null, v, 0);
				const facing = p.yaw === null ? 1 : Math.cos(p.yaw - a);
				let occ = 0;
				if (f) {
					const dx = (f.x - p.x) * Math.cos(a) - (f.z - p.z) * Math.sin(a);
					const dd = (f.x - p.x) * Math.sin(a) + (f.z - p.z) * Math.cos(a);
					if (dd > 0) occ = Math.max(0, 1 - Math.abs(dx) / 0.55) * Math.max(0, 1 - (0.57 * dd) / 1.3);
				}
				const sc = (hid ? -hid * 4 : 10) + (facing > 0.3 ? 5 : facing * 4) - (occ > 0.25 ? 8 + occ * 10 : occ * 4) + (v === yawIdx ? 0.5 : v === h.view0 ? 0.25 : 0);
				if (sc > score) { score = sc; best = v; }
			}
			return best;
		}
		function turnTo(v: number) {
			if (!viewYaw || !h) return;
			const from = angle;
			yawIdx = ((v % 4) + 4) % 4;
			let to = viewYaw(yawIdx);
			while (to - from > PI) to -= PI * 2;
			while (to - from < -PI) to += PI * 2;
			turnTw = { from, to, t0: performance.now() };
			invalidate();
		}
		turnView = () => {
			if (!viewYaw || !h) return;
			const from = angle;
			yawIdx = (yawIdx + 1) % 4;
			let to = viewYaw(yawIdx);
			while (to - from > PI) to -= PI * 2;
			while (to - from < -PI) to += PI * 2;
			turnTw = { from, to, t0: performance.now() };
			invalidate();
		};

		// ------------------------------------------------------------ context loss, size, visibility
		const onLost = (e: Event) => { e.preventDefault(); lost = true; if (raf) cancelAnimationFrame(raf); raf = 0; failed = 'lost'; };
		const onRestored = () => { lost = false; failed = null; camMoved = true; invalidate(); };
		canvas.addEventListener('webglcontextlost', onLost);
		canvas.addEventListener('webglcontextrestored', onRestored);
		function resize() {
			width = Math.max(1, glHost.clientWidth);
			height = Math.max(1, glHost.clientHeight);
			// (the zoom follows the size: fit() works out zFollow for this stage until you pinch)
			renderer.setSize(width, height, false);
			wk?.resize(width, height);
			measureBand();
			camMoved = true;
			invalidate();
		}
		const ro = new ResizeObserver(resize);
		ro.observe(glHost);
		resize();
		const onVis = () => { if (!document.hidden) { last = 0; invalidate(); } };
		document.addEventListener('visibilitychange', onVis);
		let api: object | null = null;
		if (dev) {
			api = {
				stats: () => ctl?.stats(),
				/** starts the frame-time average and the frame count again (a probe after the first, shader-compiling frames) */
				resetStats: () => { scriptMs = 0; frames = 0; rtMs = 0; rtMax = 0; frameMs.fill(0); frameAt = 0; },
				/** the script ms of the frames since resetStats (at most the last 600), and the routine's update EMA and worst */
				frameTimes: () => ({ ms: Array.from(frameMs.slice(0, Math.min(frameAt, frameMs.length))).map((x) => Math.round(x * 100) / 100), rtMs: Math.round(rtMs * 1000) / 1000, rtMax: Math.round(rtMax * 1000) / 1000 }),
				spots: () => curSpots.map((s) => ({ id: s.id, kind: s.kind, slot: slotOf.get(s.id) ?? null })),
				me: () => (me ? { x: me.root.position.x, z: me.root.position.z, yaw: me.yaw, clip: me.clip, pose: me.pose, kind: me.kind, barefoot, double: !!double, visible: me.root.visible, armRot: me.figure.root.children.filter((c) => c.name === 'armL' || c.name === 'armR').map((c) => ({ name: c.name, x: +c.position.x.toFixed(3), y: +c.position.y.toFixed(3), rx: +c.rotation.x.toFixed(3), rz: +c.rotation.z.toFixed(3), kids: c.children.map((k) => k.name) })), look: (({ body, top, bottom, hat, hair, shoes }) => ({ body, top, bottom, hat, hair, shoes: barefoot ? null : shoes }))(barefoot ? dressFor(interior, normalizeLook(player.avatar)) : normalizeLook(player.avatar)) } : null),
				/**
				 * The hall (round 4): its kind, mode, places, the crowd's members and their poses, the imam, you. Proofs and the
				 * e2e read it: the rows face the qibla, the imam is alone in front, you are barefoot in your row.
				 */
				hall: () => {
					if (!hall) return null;
					const mem = crowd?.members() ?? [];
					const im = mem.find((m) => m.tag === 'imam');
					return {
						kind: hall.kind, facing: hall.facing, wallZ: hall.wallZ, screenZ: hall.screenZ ?? null, features: hall.features, key: sceneKey, mode: modeNow(), hallT: +hallT.toFixed(3), lock: seqLock,
						style: hall.style ?? null, bearing: hall.bearing ?? null, mapYaw: hall.mapYaw ?? null,
						front: hall.front, pulpit: hall.pulpit,
						places: hall.places.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw, section: p.section, row: p.row, col: p.col })),
						members: mem.map((m, i) => ({ tag: m.tag, x: +m.x.toFixed(3), z: +m.z.toFixed(3), yaw: +m.yaw.toFixed(4), women: !!m.women, pose: crowd?.poseOf(i) ?? null, act: m.act.kind })),
						imam: imamActor ? { kit: imamActor.kind === 'kit', x: +imamActor.root.position.x.toFixed(3), z: +imamActor.root.position.z.toFixed(3), yaw: +imamActor.yaw.toFixed(4), clip: imamActor.clip } : im ? { kit: false, x: im.x, z: im.z, yaw: im.yaw, clip: null } : null,
						crowd: crowd?.stats() ?? null,
						mine: mine ? { act: mine.act.kind, at: mine.at } : null
					};
				},
				/** the hall's clock rate (0 holds the congregation for a still; your kit figure has rate()) */
				crowdRate: (k: number) => { hallRate = k; invalidate(); },
				/** the camera for a proof: view 0-3, zoom (1 the whole venue), a point to look at on the floor */
				view: (o: { view?: number; zoom?: number; at?: [number, number] }) => {
					if (o.view !== undefined && o.view !== yawIdx) turnTo(o.view);
					if (o.zoom !== undefined) { zoom = Math.max(1, o.zoom); zoomUser = true; }
					if (o.at && h) {
						// the point the camera looks at moves by k of the followed point (fit): undo it, so `at` is in the middle
						const k = 1 - 1 / Math.max(1.0001, zoom);
						h.bounds.getCenter(bc);
						pan[0] = bc.x + (o.at[0] - bc.x) / k - fol[0];
						pan[1] = bc.z + (o.at[1] - bc.z) / k - fol[1];
					}
					camMoved = true;
					invalidate();
				},
				/** the clip your figure is really playing and how far into it (s): proofs catch a phase whatever the frame rate */
				anim: () => {
					const ch = me?.figure.character;
					if (!ch) return null;
					const acts = (ch.mixer as unknown as { _actions: THREE_NS.AnimationAction[] })._actions.filter((x) => x.isRunning() && x.getEffectiveWeight() > 0.5);
					const a = acts[acts.length - 1];
					return a ? { name: a.getClip().name, time: +a.time.toFixed(3), wanted: ch.wanted, kit: true } : null;
				},
				/** your figure's animation rate (0 holds the pose for a still) */
				rate: (k: number) => { me?.figure.character?.setRate(k); for (const o of others) o.actor.figure.character?.setRate(k); hallRate = k; invalidate(); },
				/** plays a spot as if its result had come back (no post): the dev gallery's stage has no ?/act */
				try: (id: string) => { const sp = curSpots.find((x) => x.id === id); if (sp) void ctl?.play(sp, null, 'show'); return !!sp; },
				figures: () => [me, ...others.map((o) => o.actor)].filter((a): a is Actor => !!a).map((a) => ({ kind: a.kind, meshes: callsOf(a.root), clip: a.clip, pose: a.pose, x: +a.root.position.x.toFixed(2), z: +a.root.position.z.toFixed(2) })),
				/** the routine (WORK-SPEC §2): its beat, cast, props, calls and triangles by tag, build and path times */
				routine: () => rt?.stats() ?? null,
				/** WALK MODE: the controller (cost, speed, camera), live or not, the nearest spot, the grid's size */
				walk: () => (wk ? { ...wk.stats(), live: walkLive, near: walkNear, pause: hallBusy, door: h ? [h.entry.to[0], h.entry.to[1] + 0.5] : null, spots: curTagged.filter(spotXZ).map((s) => (spotXZ(s), { id: s.id, x: +sx.toFixed(2), z: +sz.toFixed(2) })), cam: [+wk.cam.position.x.toFixed(2), +wk.cam.position.y.toFixed(2), +wk.cam.position.z.toFixed(2)], grid: wgrid ? { w: wgrid.w, d: wgrid.d, x0: wgrid.x0, z0: wgrid.z0, walkable: wgrid.ok.reduce((n, x) => n + x, 0) } : null } : { live: false }),
				walkReset: () => wk?.resetStats(),
				/** whether (x, z) is walkable floor clear of everyone */
				walkCheck: (x: number, z: number) => wk?.check(x, z) ?? null,
				/** the walk grid's cells ('1' walkable), for the specs' routes */
				walkCells: () => (wgrid ? { x0: wgrid.x0, z0: wgrid.z0, w: wgrid.w, d: wgrid.d, cell: wgrid.cell, ok: Array.from(wgrid.ok).join('') } : null),
				/** random stick moves with every step checked (the collision probe) */
				walkProbe: async (o: { moves: number; seed?: number }) => {
					const W3 = await import('#lib/scene/walk.ts');
					if (!wk || !me || !h) return null;
					const hh = h;
					return W3.probeWalk(THREE, wk, me, { ...o, free: hh.free, roots: [hh.root], skip: (x) => /^(wall|stub)\d$/.test(x.name) || x.name === 'rings' || x.name === 'floor' });
				},
				/** a world point on the stage, CSS px (probes: where your figure is drawn) */
				project: (x: number, y: number, z: number) => { v3.set(x, y, z).project(cam); return [Math.round((v3.x * 0.5 + 0.5) * width), Math.round((-v3.y * 0.5 + 0.5) * height)]; },
				/** how much the furniture hides a figure at (x, z) from view v (0 = clear) */
				blocked: (x: number, z: number, seat: number | null, v: number) => h?.blocked(x, z, seat, v, 0) ?? null,
				/** the routine hook as the task panel calls it (probes and e2e) */
				hook: () => stageHook,
				/** runs the frame loop for `ms` on timers (a hidden page gets no animation frames: dev panes and probes) */
				pump: (ms: number) => new Promise<void>((done) => {
					const end = performance.now() + ms;
					const go = () => { if (stopped) return done(); raf = 0; last = 0; frame(performance.now()); if (performance.now() < end) setTimeout(go, 33); else done(); };
					go();
				}),
				lose: () => (renderer.getContext().getExtension('WEBGL_lose_context') as { loseContext(): void } | null)?.loseContext()
			};
			(window as unknown as { __venue?: object }).__venue = api;
		}

		return () => {
			stopped = true;
			if (cruise) finishCruise(false);
			ready = false;
			ctl = null;
			turnView = null;
			kickStage = null;
			walkLive = false;
			wk?.dispose();
			wk = null;
			wgrid = null;
			walkInput = null;
			walkNear = null;
			hallBusy = null;
			if (raf) cancelAnimationFrame(raf);
			ro.disconnect();
			document.removeEventListener('visibilitychange', onVis);
			canvas.removeEventListener('pointerdown', down);
			canvas.removeEventListener('pointermove', move);
			canvas.removeEventListener('pointerup', up);
			canvas.removeEventListener('pointercancel', up);
			canvas.removeEventListener('wheel', wheel);
			canvas.removeEventListener('webglcontextlost', onLost);
			canvas.removeEventListener('webglcontextrestored', onRestored);
			rt?.dispose();
			rt = null;
			rtGone?.dispose();
			rtGone = null;
			stageHook = null;
			rain = false;
			me?.dispose();
			for (const o of others) o.actor.dispose();
			others.length = 0;
			crowd?.dispose();
			crowd = null;
			h?.dispose();
			h = null;
			blobGeo.dispose();
			blobMat.dispose();
			youGeo.dispose();
			youMat.dispose();
			blobs.dispose();
			renderer.renderLists.dispose();
			if (dev && (window as unknown as { __venue?: object }).__venue === api) (window as unknown as { __venue?: object }).__venue = undefined;
			giveBack();
		};
	}

	let turnView: (() => void) | null = null;
	let fade = $state(false);
	const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
	const KIND_COLOR: Record<string, string> = { work: '#f59e0b', eat: '#22c55e', leisure: '#a855f7', buy: '#3b82f6', clothes: '#ec4899', gist: '#06b6d4', steal: '#64748b', hunt: '#facc15', widget: '#14b8a6', people: '#f8fafc' };

	// ---------------------------------------------------------------- posting (same handling as ActForm)
	/**
	 * Posts an action. The answer is held back until `land()` (G): the stage calls it when the avatar is
	 * seen doing the thing (a refusal lands at once). land() applies it like ActForm: the toast, the
	 * page data, the floats over your head.
	 */
	type Sent = { ok: true; data?: ActResult; land: () => Promise<void> } | { ok: false; error: string; land: () => Promise<void> };
	const snap = (p: PlayerState) => ({ cash: p.cash, energy: p.energy, belle: p.belle, vibes: p.vibes, hygiene: p.hygiene, pressure: p.pressure, cur: p.currency });
	const noLand = async () => {};
	async function send(act: { type: string; params: Record<string, string | number> }): Promise<Sent> {
		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			toast('bad', 'No network. Tap to retry.');
			return { ok: false, error: 'offline', land: noLand };
		}
		busy = true;
		const before = snap(player);
		try {
			const fd = new FormData();
			fd.set('type', act.type);
			for (const [k, v] of Object.entries(act.params ?? {})) fd.set(k, String(v));
			// (city-alive §5.4: no `to` here: a stage post never travels, it carries no `go`, so the engine does it where you
			// stand or refuses; `at` turns a stale tab into the 409)
			fd.set('at', place);
			const res = await fetch(`${location.pathname}?/act`, { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } });
			const result = deserialize(await res.text());
			if (result.type === 'success' || result.type === 'failure') {
				const data = (result.data ?? {}) as unknown as ActResult & { error?: string };
				let landed: Promise<void> | null = null;
				const land = () =>
					(landed ??= (async () => {
						// the intent the page derives from this result is ours: the avatar is already doing it
						ownPostUntil = Date.now() + 2500;
						await applyAction(result);
						if (result.type === 'failure') {
							onresult?.({ error: data.error ?? 'Refused.' });
							await invalidateAll();
							announce(data.error ?? '');
							return;
						}
						await invalidateAll();
						onresult?.(data);
						floatDiff(before);
						announce((data.logs ?? []).map((l) => l.text).join(' '));
					})());
				return result.type === 'failure' ? { ok: false, error: data.error ?? 'Refused.', land } : { ok: true, data, land };
			}
			if (result.type === 'redirect') { await goto(result.location); return { ok: false, error: 'redirect', land: noLand }; }
			toast('bad', `Server wahala (${res.status}). Tap to retry.`);
			return { ok: false, error: 'error', land: noLand };
		} catch {
			toast('bad', 'No network. Tap to retry.');
			return { ok: false, error: 'offline', land: noLand };
		} finally {
			busy = false;
		}
	}
	/** "+40🍲 +5✨ −₦1,500": what changed, worked out from the player before and after */
	function floatDiff(b: ReturnType<typeof snap>) {
		const a = snap(player);
		const sg = (x: number) => (x > 0 ? `+${Math.round(x)}` : `−${Math.abs(Math.round(x))}`);
		const parts: string[] = [];
		// whole points only: a decay of 0.3 between the two reads is not a "−0"
		const add = (d: number, e: string) => { if (Math.round(d) !== 0) parts.push(`${sg(d)}${e}`); };
		add(a.belle - b.belle, '🍲');
		add(a.vibes - b.vibes, '✨');
		add(a.energy - b.energy, '⚡');
		add(a.hygiene - b.hygiene, '🧼');
		if (a.cash !== b.cash && a.cur === b.cur) parts.push(`${a.cash > b.cash ? '+' : '−'}${fmtMoney(Math.abs(a.cash - b.cash), a.cur)}`);
		if (parts.length) ctl?.float(parts.join(' '));
	}

	// ---------------------------------------------------------------- spots, options
	/**
	 * A tap on a spot (update 3): its card opens, with what each choice costs and does, and the choice is a
	 * second, clear tap. Only a spot whose one option is free and harmless (oneTap: gist, Look around, a list
	 * section, the shop's catalogue) goes on the first tap.
	 */
	function tapSpot(s: Spot) {
		buzz(8);
		if (s.kind === 'people' && s.handle) {
			window.dispatchEvent(new CustomEvent(EV.profile, { detail: { handle: s.handle } }));
			return;
		}
		const only = s.options.length === 1 ? s.options[0] : null;
		if (only?.oneTap && !only.disabled && !s.disabled) {
			pop = null;
			choose(s, only);
			return;
		}
		armed = null;
		pop = pop?.id === s.id ? null : s;
	}
	/** the button's words: the option's own (with the price), else its label */
	const ctaOf = (o: SpotOption) => o.cta ?? o.label;
	/** the small line under a spot's name: why it is grey, else its door (when the door says more than the name) */
	const subOf = (s: Spot) => s.disabled ?? (s.door && !s.door.toLowerCase().includes(s.label.toLowerCase()) ? s.door : '');
	const yesOf = (o: SpotOption) => { const c = ctaOf(o); return `Yes, ${c.charAt(0).toLowerCase()}${c.slice(1)}`; };
	async function choose(s: Spot, o: SpotOption) {
		if (o.disabled) return;
		if (s.id === 'room:outside' || s.id === 'room:in') {
			// the workroom and its yard (§2.12): the same 400 ms fade as a yard door, then the stage restarts; the shift runs on
			pop = null;
			fade = true;
			await wait(400);
			outside = s.id === 'room:outside';
			return;
		}
		if (o.panel) {
			pop = null;
			if (o.panel === SHOP_PANEL) {
				// the shop's own catalogue, here: you walk to the shelf and browse while you choose
				shopOpen = true;
				if (ctl && !acting) void ctl.play(s, null, 'show');
				return;
			}
			if (o.panel.startsWith('/')) { await goto(o.panel); return; }
			openPanel(o.panel);
			return;
		}
		const key = `${s.id}|${o.label}`;
		if (o.confirm && armed !== key) { armed = key; buzz(12); return; }
		armed = null;
		pop = null;
		// still busy with the last thing: this one waits its turn (and says so), never dropped
		if (acting) {
			queued = { s, o };
			announce(`Next: ${o.label}`);
			return;
		}
		await run(s, o);
	}
	async function run(s: Spot, o: SpotOption) {
		acting = true;
		// SOUND: your own prayer is silent (the effects, the taps, the bed), and stays so a few seconds after
		const praying = s.clip === 'salah' || s.clip === 'pray';
		if (praying) { clearTimeout(prayT); hush('pray', 2); }
		try {
			if (!ctl) {
				// no 3D: post straight away
				if (o.act) await (await send(o.act)).land();
			} else await ctl.play(s, o, 'post');
		} finally {
			acting = false;
			if (praying) prayT = setTimeout(() => hush('pray', 0), 8000);
		}
		const q = queued;
		if (q) {
			queued = null;
			await run(q.s, q.o);
		}
	}
	/**
	 * The in-venue shop's purchase (ShopCatalog): the editor's own engine path (homeEdit on ?/act), a buy and a
	 * box in one commit, so the piece goes to your home storage and you stay here. Resolves once it has landed.
	 */
	async function buyPiece(key: string): Promise<{ ok: boolean; error?: string }> {
		const rev = player.rooms?.[player.city]?.rev ?? 0;
		const json = JSON.stringify({ type: 'homeEdit', rev, ops: [{ op: 'buy', tmp: -1, key }, { op: 'box', id: -1 }] });
		const r = await send({ type: 'homeEdit', params: { json } });
		await r.land();
		if (!r.ok) { ctl?.shake(); return { ok: false, error: r.error }; }
		ctl?.cheer();
		return { ok: true };
	}
	async function openPanel(id: string) {
		if (!wide) drawerOpen = true;
		await tick();
		const el = drawerEl?.querySelector(`#${CSS.escape(id)}`) as HTMLElement | null;
		el?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
	}
	/** Clock out's second tap (the card arms the first, WORK-SPEC §7.2): post it here, so the stage shows it */
	async function clockOut() {
		const r = await send({ type: 'clockOut', params: {} });
		await r.land();
		if (!r.ok) ctl?.shake();
	}
	/** the one speech bubble over the stage (routine3d moves it; aria-hidden: the beat's sentence carries the meaning, §2.7) */
	let bubbleEl = $state<HTMLElement | null>(null);
	/** the task chip's height while one shows (the turn button goes over it) */
	let chipH = $state(0);
	/** the routine's rain (§2.8, open-air venues): a CSS overlay over the canvas, no GPU cost; a still blue tint under reduced motion */
	let rain = $state(false);
</script>

<div
	class="venue-stage"
	class:wide
	class:walk={walkOn && !walkPause}
	data-walk={walkOn ? (walkPause ? 'paused' : 'on') : 'off'}
	class:off3d={!!failed || !def}
	bind:this={host}
	role="dialog"
	aria-modal="true"
	aria-label={name}
	data-place={place}
	data-template={def?.template}
	data-variant={def?.variant}
	data-ready={ready}
	data-tier={usedTier}
	data-fallback={failed ?? undefined}
>
	<div class="gl" bind:this={glHost} class:fade class:rain>
		<div class="sr-only" aria-live="polite">{live}</div>
		{#if rideNote}
			<div class="ride" role="status">
				<span>{rideNote}</span>
				<button type="button" class="ride-skip" onclick={() => endCruise?.()}>Skip</button>
			</div>
		{/if}
	</div>

	<header class="vs-bar">
		<button type="button" class="hb" onclick={exit} aria-label="Back to the map">‹ Map</button>
		<div class="tw">
			<h2 class="title"><span aria-hidden="true">{emoji}</span> {name}</h2>
			{#if qibla}<p class="hl" data-qibla={Math.round(qibla.bearing)}>🧭 {qibla.text}</p>{:else if lotLine}<p class="hl" data-lot={lot?.cat} data-shut={lotShut || undefined}>{lotShut ? '🔒 ' : ''}{lotLine}</p>{/if}
		</div>
		<RadioButton />
		<button type="button" class="hb" bind:this={closeBtn} onclick={exit}>Close</button>
	</header>

	{#if failed || !def}
		<p class="note" role="status">3D is off on this device. Everything is in the list.</p>
	{:else}
		<!-- labels over the spots in the scene (the nearest few; the 3D loop places them): the same taps as the chips -->
		<div class="tags" aria-hidden="true">
			{#each tagged as s (s.id)}
				<button type="button" tabindex="-1" class="tag k-{s.kind}" class:off={!!s.disabled} class:on={pop?.id === s.id} use:pillRef={s.id} data-tag={s.id} data-kind={s.kind} style="--k: {KIND_COLOR[s.kind] ?? '#22c55e'}" onclick={() => tapSpot(s)}>
					<span class="pe">{s.emoji}</span>{' '}<span class="pt">{s.label}</span>
					{#if subOf(s)}<span class="why">{subOf(s)}</span>{/if}
				</button>
			{/each}
		</div>
		<button type="button" class="turn" style:--turn-lift="{chipH > 0 ? chipH + 16 : 0}px" aria-label="Turn the view" onclick={() => turnView?.()}>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 4v4.7h-4.7M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20v-4.7h4.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
		</button>
		<!-- WALK MODE: the toggle, the stick, the nearest thing to do (hidden on the shift card: the routine has you) -->
		<WalkHud can={walkCan && !(player.shift && shiftHere)} on={walkOn} hint={walkHintNow} paused={walkPause} input={walkInput} action={walkAct} layout={walkLayout} ontoggle={toggleWalk} onhint={() => (walkHintNow = false)} keysOff=".drawer, .popover, .shop" />
	{/if}
	{#if walkOn && walkPause}
		<!-- Walk waits (the routine or the hall has you): why, beside the turn button, over the chips -->
		<p class="walkline" role="status" style:--turn-lift="{chipH > 0 ? chipH + 16 : 0}px" data-walk-paused>{walkPause}</p>
	{/if}
	{#if def && (shown.length || chatOn)}
		<!-- every spot, labelled, in one row over the list: the legend of the rings on the floor (same colours) -->
		<nav class="chips" aria-label="Things to do here" bind:this={chipsEl}>
			{#if chatOn}
				<!-- the place chat (PLACE-CHAT-SPEC §3.1): first, outlined (it has no ring on the floor), no dot and no count -->
				<button type="button" class="pill chatpill" data-chat-chip={chatWho} title={chatWho === 'adult' ? `Chat · ${chatSub}` : chatWho === 'ask' ? CHIP.chipAge : CHIP.chipMinor} aria-label={chatWho === 'ask' ? CHIP.chipAge.replace(/^💬 /, '') : undefined} aria-haspopup={chatWho === 'adult' ? 'dialog' : undefined} disabled={chatBusy} onclick={openChat}>
					<span class="pe" aria-hidden="true">💬</span>
					{#if chatWho === 'adult'}
						<span class="ct"><span class="pt">Chat</span><span class="why">{chatSub}</span></span>
					{:else if chatWho === 'ask'}
						<span class="ct"><span class="pt">Chat</span><span class="why">One question first</span></span>
					{:else}
						<span class="ct"><span class="pt">{CHIP.chipMinor.replace(/^💬 /, '')}</span></span>
					{/if}
				</button>
			{/if}
			{#each shown as s (s.id)}
				<button type="button" class="pill k-{s.kind}" class:off={!!s.disabled} class:on={pop?.id === s.id} data-spot={s.id} data-kind={s.kind} style="--k: {KIND_COLOR[s.kind] ?? '#22c55e'}" title={s.disabled ?? s.door ?? ''} onclick={() => tapSpot(s)} aria-haspopup={s.kind === 'people' || (s.options.length === 1 && s.options[0].oneTap) ? undefined : 'dialog'} aria-expanded={s.kind === 'people' || (s.options.length === 1 && s.options[0].oneTap) ? undefined : pop?.id === s.id}>
					<span class="dot" aria-hidden="true"></span><span class="pe">{s.emoji}</span>{' '}<span class="ct"><span class="pt">{s.label}</span>{#if subOf(s)}<span class="why">{subOf(s)}</span>{/if}</span>
				</button>
			{/each}
		</nav>
	{/if}
	{#if queued}
		<div class="queued" role="status">
			<span>{`⏳ Next: ${queued.o.cta ?? queued.o.label}`}</span>
			<button type="button" class="qx" aria-label="Cancel the next action" onclick={() => (queued = null)}>✕</button>
		</div>
	{/if}

	<div class="head-anchor" class:wide bind:this={headEl} aria-hidden="true">
		{#each floats as f, i (f.id)}
			<p class="float" class:bad={f.bad} style="--i: {i}">{f.text}</p>
		{/each}
	</div>

	{#if pop}
		<!-- the spot's card: each choice with its price and effect, and its button (the second, clear tap) -->
		<div class="popover" role="dialog" aria-label={pop.label} bind:this={popEl} data-card={pop.id}>
			<div class="ph"><b class="pht">{`${pop.emoji} ${pop.label}`}</b><button type="button" class="x" aria-label="Close the options" onclick={() => (pop = null)}>✕</button></div>
			{#if !pop.disabled && subOf(pop)}<p class="tiny muted pnote">{subOf(pop)}</p>{/if}
			<div class="opts">
				{#each pop.options as o, i (i)}
					{@const isArmed = armed === `${pop.id}|${o.label}`}
					<button type="button" class="opt" disabled={!!o.disabled} class:armed={isArmed} onclick={() => choose(pop!, o)}>
						<span class="ot">
							{#if o.label !== pop.label}<span class="ol">{o.label}</span>{/if}
							{#if isArmed}<span class="ask">{o.confirm}</span>{:else if o.sub}<span class="os">{o.sub}</span>{/if}
							{#if o.disabled}<span class="od">{o.disabled}</span>{/if}
						</span>
						{#if !o.disabled}<span class="cta">{isArmed ? yesOf(o) : ctaOf(o)}</span>{/if}
					</button>
					{#if isArmed}<button type="button" class="btn sm cancel" onclick={() => (armed = null)}>Cancel</button>{/if}
				{/each}
			</div>
			{#if acting}<p class="tiny muted pnote" role="status">Busy with the last thing: what you tap now goes next.</p>{/if}
		</div>
	{/if}

	{#if shopOpen && def}
		<ShopCatalog {player} {place} title={`${spots.find((x) => x.id === 'furniture')?.label ?? 'Furniture'} · ${name}`} {now} {wide} buy={buyPiece} onclose={() => (shopOpen = false)} />
	{/if}

	<!-- the shift: the card, the task chip and the task panel (U's WorkOverlay, WORK-SPEC §7), over the stage; the routine's
	     hook stages each task (§2.18); its one live region takes the stage's messages on shift (§8.1) -->
	{#if WorkC}
	<WorkC
		bind:this={work}
		{player}
		serverNow={now}
		active={!!shift && shiftHere}
		hook={routineHook}
		nowLine={() => routineHook?.now() ?? ''}
		layout={{ cardTop: '60px', chipBottom: 'calc(25% + 70px)', chipBottomWide: '66px', side: wide ? '360px' : '0px' }}
		{reduced}
		{busy}
		onfollow={drives ? () => requestFollow() : undefined}
		onclockout={clockOut}
		ontip={(t) => { if (!reduced) ctl?.float(t.text); }}
		onend={(e) => { if (!reduced) ctl?.float(e.float); }}
		onheights={(hh) => { heights.card = hh.card; heights.chip = hh.chip; heights.panel = hh.panel; chipH = hh.chip; ctl?.band(); }}
	/>
	{/if}
	<div class="rbubble" bind:this={bubbleEl} aria-hidden="true"></div>

	<!-- (gate, 14 Oct) a keyboard focus into the closed drawer's hidden rows opens it, so the focused row is on screen
	     (review-play kbd.json: Tab 14 scrolled the stage 336 px and the card left the screen) -->
	<aside class="drawer" class:open={drawerOpen || wide} bind:this={drawerEl} aria-label="All actions" onfocusin={(e) => { const t = e.target as Element | null; if (!wide && !drawerOpen && t?.closest?.('.list-body') && t.matches?.(':focus-visible')) drawerOpen = true; }}>
		{#if !wide}
			<button type="button" class="handle" aria-expanded={drawerOpen} onclick={() => (drawerOpen = !drawerOpen)}>
				<span class="grip" aria-hidden="true"></span>{`☰ All actions${rowCount ? ` (${rowCount})` : ''}`}
			</button>
		{:else}
			<h3 class="small side-h">All actions</h3>
		{/if}
		<div class="list-body">
			{#if chatOn}
				<button type="button" class="chatrow" data-chat-row onclick={openChat} disabled={chatBusy}>{chatWho === 'adult' ? CHIP.allActions : chatWho === 'ask' ? CHIP.chipAge : CHIP.chipMinor}</button>
			{/if}
			{@render list?.()}
		</div>
	</aside>
</div>

{#if chatData && Thread}
	<!-- the place chat over the interior (z-index 40 over the stage's 35), with the stage's name on ‹ -->
	<Thread data={chatData} handle={player.handle} onback={closeChat} backLabel="Back to {name}" overlay />
{/if}

<style>
	.venue-stage {
		position: fixed;
		left: 0;
		right: 0;
		top: var(--hud-h, 0px);
		bottom: 0;
		z-index: 35;
		background: #1b2333;
		color: #f8fafc;
		overflow: hidden;
		/* (gate, 14 Oct) clip, not a scroll box: a focus or a scrollIntoView can no longer scroll the stage itself and push
		   the card, ‹ Map and the stage off screen (review-play kbd.json, the 336 px shift); older browsers keep hidden */
		overflow: clip;
		-webkit-user-select: none;
		user-select: none;
		font-family: var(--font-body, system-ui, sans-serif);
	}
	.gl {
		position: absolute;
		left: 0;
		right: 0;
		top: 0;
		bottom: 25%;
		transition: opacity 0.4s;
	}
	.wide .gl { right: 360px; bottom: 0; }
	.gl.fade { opacity: 0.15; }
	.gl.rain::after {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 1;
		pointer-events: none;
		background: repeating-linear-gradient(105deg, rgba(186, 230, 253, 0) 0 9px, rgba(186, 230, 253, 0.35) 9px 10px, rgba(186, 230, 253, 0) 10px 23px), rgba(30, 64, 175, 0.08);
		background-size: 60px 120px;
		animation: rainfall 0.5s linear infinite;
	}
	@keyframes rainfall { from { background-position: 0 0; } to { background-position: -20px 120px; } }
	.gl :global(canvas) { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
	.ride {
		position: absolute;
		z-index: 3;
		left: 50%;
		bottom: 14px;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 10px;
		max-width: min(92%, 460px);
		margin: 0;
		padding: 8px 8px 8px 14px;
		border-radius: 999px;
		background: rgba(15, 23, 42, 0.88);
		color: #f8fafc;
		font: 600 0.95rem/1.35 var(--font-body, system-ui, sans-serif);
		text-align: left;
		pointer-events: none;
	}
	.ride-skip {
		pointer-events: auto;
		flex: none;
		border: 0;
		border-radius: 999px;
		background: #f8fafc;
		color: #0f172a;
		font: 700 0.85rem/1 var(--font-body, system-ui, sans-serif);
		min-height: 36px;
		padding: 0 12px;
		cursor: pointer;
	}
	.off3d .gl { display: none; }
	.vs-bar {
		position: absolute;
		top: 8px;
		left: 8px;
		right: 8px;
		display: flex;
		align-items: center;
		gap: 8px;
		z-index: 4;
		pointer-events: none;
	}
	.wide .vs-bar { right: 368px; }
	.vs-bar .tw { flex: 1; min-width: 0; text-align: center; }
	.vs-bar .hl {
		margin: 2px 0 0;
		font-size: 0.68rem;
		line-height: 1.25;
		font-weight: 600;
		opacity: 0.88;
		text-shadow: 0 1px 3px rgba(0, 0, 0, 0.7);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.vs-bar .title {
		flex: 1;
		margin: 0;
		text-align: center;
		font: 700 1rem/1.2 var(--font-display, system-ui);
		text-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);
		/* a long lot name ('Thames Mutual Bank, East Ham') takes two lines, not an ellipsis (gate) */
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	.hb {
		pointer-events: auto;
		min-width: 44px;
		min-height: 44px;
		padding: 0 14px;
		border: 0;
		border-radius: 999px;
		background: rgba(15, 23, 42, 0.78);
		color: #f8fafc;
		font: 700 0.9rem/1 var(--font-body, system-ui);
		cursor: pointer;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
	}
	.hb:focus-visible, .turn:focus-visible { outline: 3px solid #22c55e; outline-offset: 2px; }
	.note { position: absolute; top: 64px; left: 16px; right: 16px; margin: 0; text-align: center; color: #e2e8f0; font-size: 0.9rem; }
	.wide .note { right: 376px; }
	/* labels over the spots in the scene (the 3D loop places them; hidden when there is no room) */
	.tags { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
	.wide .tags { right: 360px; }
	.tag {
		position: absolute;
		left: 0;
		top: 0;
		pointer-events: auto;
		min-height: 44px;
		min-width: 44px;
		max-width: 172px;
		padding: 5px 12px 5px 9px;
		border: 2px solid var(--k, rgba(255, 255, 255, 0.9));
		border-radius: 22px;
		background: rgba(15, 23, 42, 0.88);
		color: #fff;
		font: 700 0.78rem/1.15 var(--font-body, system-ui);
		display: grid;
		grid-template-columns: auto minmax(0, auto);
		column-gap: 5px;
		align-items: center;
		justify-content: center;
		text-align: left;
		cursor: pointer;
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
		will-change: transform;
		visibility: hidden;
	}
	.tag .pe { font-size: 1rem; line-height: 1; }
	/* two lines at most, never an ellipsis in the middle of a word */
	.tag .pt { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; max-width: 136px; }
	.tag .why { grid-column: 1 / -1; font-size: 0.68rem; font-weight: 600; opacity: 0.85; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 148px; justify-self: center; }
	.tag.off { background: rgba(71, 85, 105, 0.9); border-color: rgba(203, 213, 225, 0.6); color: #e2e8f0; }
	.tag.on { box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.55), 0 3px 10px rgba(0, 0, 0, 0.35); }
	.tag.k-people { background: rgba(255, 255, 255, 0.92); color: #0f172a; }
	/* every spot, labelled, in one row over the list: swipe for more; the dot is the colour of its ring */
	.chips {
		position: absolute;
		left: 0;
		right: 0;
		bottom: calc(25% + 6px);
		z-index: 3;
		display: flex;
		gap: 8px;
		padding: 4px 12px;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x proximity;
		/* (U, place chat) a chip snapped to the start sits clear of the 12 px fade, like the first one at rest */
		scroll-padding-inline: 12px;
		scrollbar-width: none;
		-webkit-mask-image: linear-gradient(90deg, transparent 0, #000 12px, #000 calc(100% - 24px), transparent 100%);
		mask-image: linear-gradient(90deg, transparent 0, #000 12px, #000 calc(100% - 24px), transparent 100%);
	}
	.chips::-webkit-scrollbar { display: none; }
	.wide .chips { right: 360px; bottom: 10px; left: 64px; }
	.pill {
		flex: none;
		scroll-snap-align: start;
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		max-width: 190px;
		padding: 4px 12px 4px 8px;
		border: 1.5px solid rgba(255, 255, 255, 0.85);
		border-radius: 14px;
		background: rgba(15, 23, 42, 0.9);
		color: #fff;
		font: 700 0.8rem/1.15 var(--font-body, system-ui);
		text-align: left;
		cursor: pointer;
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
	}
	.pill .dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: var(--k, #22c55e); box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.25); }
	.pill .pe { flex: none; font-size: 1.05rem; line-height: 1; }
	.pill .ct { display: grid; min-width: 0; }
	.pill .pt { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.pill .why { font-size: 0.66rem; font-weight: 600; opacity: 0.8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.pill.off { background: rgba(71, 85, 105, 0.92); border-color: rgba(203, 213, 225, 0.5); color: #e2e8f0; }
	.pill.off .dot { background: #9ca3af; }
	.pill.on { border-color: #22c55e; box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.45), 0 3px 10px rgba(0, 0, 0, 0.35); }
	.pill.k-people { background: rgba(255, 255, 255, 0.94); color: #0f172a; }
	/* the chat chip is outlined, not filled: it has no ring on the floor (PLACE-CHAT-SPEC §3.1) */
	.pill.chatpill { background: rgba(15, 23, 42, 0.55); border: 2px dashed rgba(255, 255, 255, 0.9); }
	.pill.chatpill:disabled { opacity: 0.7; cursor: progress; }
	.chatrow { display: block; width: 100%; min-height: 48px; margin: 0 0 8px; padding: 8px 14px; border-radius: 12px; border: 1.5px dashed var(--line, #cbd5e1); background: var(--card, #fff); color: var(--fg, #0f172a); font: 700 0.95rem/1.2 var(--font-body, system-ui); text-align: left; cursor: pointer; }
	.chatrow:focus-visible { outline: 3px solid #2f7de1; outline-offset: 1px; }
	/* a tap while busy: it goes next */
	.queued {
		position: absolute;
		left: 50%;
		bottom: calc(25% + 62px);
		transform: translateX(-50%);
		z-index: 4;
		display: flex;
		align-items: center;
		gap: 4px;
		max-width: calc(100% - 120px);
		padding: 2px 4px 2px 14px;
		border-radius: 999px;
		background: rgba(15, 23, 42, 0.92);
		color: #fef3c7;
		font: 700 0.82rem/1.2 var(--font-body, system-ui);
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
	}
	.queued span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.queued .qx { flex: none; min-width: 44px; min-height: 40px; border: 0; background: transparent; color: #fff; font-size: 1rem; cursor: pointer; }
	.wide .queued { bottom: 66px; left: calc((100% - 360px) / 2); }
	.turn {
		position: absolute;
		left: 10px;
		/* lifted over the task chip while one shows (WORK-SPEC §7.3: the chip sits 12 px over the spot chips) */
		bottom: calc(25% + 62px + var(--turn-lift, 0px));
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 0;
		display: grid;
		place-items: center;
		background: rgba(15, 23, 42, 0.78);
		color: #f8fafc;
		cursor: pointer;
		z-index: 3;
	}
	.wide .turn { bottom: 10px; }
	/* WALK MODE: the 3D view to the drawer's handle, the list a handle away, no chip row and no turn button (you turn
	   the camera by dragging); paused, the stage is as in Tap with the line saying why */
	.venue-stage.walk:not(.wide) .gl { bottom: 56px; }
	.venue-stage.walk:not(.wide) .drawer:not(.open) { transform: translateY(calc(100% - 56px)); }
	.venue-stage.walk .chips, .venue-stage.walk .turn { display: none; }
	.venue-stage.walk:not(.wide) .popover { bottom: 68px; }
	.venue-stage.walk:not(.wide) .queued { bottom: 150px; }
	.walkline {
		position: absolute;
		left: 62px;
		bottom: calc(25% + 62px + var(--turn-lift, 0px));
		z-index: 4;
		max-width: calc(100% - 74px);
		min-height: 44px;
		margin: 0;
		display: flex;
		align-items: center;
		padding: 4px 14px;
		border-radius: 22px;
		background: rgba(15, 23, 42, 0.9);
		color: #fef3c7;
		font: 700 0.82rem/1.2 var(--font-body, system-ui);
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
		pointer-events: none;
	}
	.wide .walkline { bottom: 64px; left: 10px; max-width: calc(100% - 380px); }
	.hb:focus-visible, .pill:focus-visible, .tag:focus-visible { outline: 3px solid #22c55e; outline-offset: 2px; }
	/* your head on screen (moved by the 3D loop); the stat floats rise from it */
	.head-anchor { position: absolute; left: 0; top: 0; width: 0; height: 0; z-index: 5; pointer-events: none; }
	.float {
		position: absolute;
		left: 0;
		bottom: calc(6px + var(--i, 0) * 30px);
		margin: 0;
		transform: translateX(-50%);
		padding: 4px 10px;
		border-radius: 999px;
		background: rgba(18, 128, 74, 0.94);
		color: #fff;
		font: 800 0.9rem/1.2 var(--font-body, system-ui);
		pointer-events: none;
		animation: rise 1.8s ease-out forwards;
		white-space: nowrap;
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
	}
	.float.bad { background: rgba(196, 38, 44, 0.94); }
	@keyframes rise { from { opacity: 0; translate: 0 10px; } 12% { opacity: 1; translate: 0 0; } 75% { opacity: 1; } to { opacity: 0; translate: 0 -44px; } }
	.popover {
		position: absolute;
		left: 12px;
		right: 12px;
		bottom: calc(25% + 12px);
		max-height: 40%;
		overflow-y: auto;
		z-index: 6;
		padding: 12px;
		border-radius: 16px;
		background: var(--card, #fff);
		color: var(--fg, #1d2433);
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
		display: grid;
		gap: 8px;
	}
	.wide .popover { right: 372px; left: auto; width: 360px; bottom: 16px; }
	.popover .x { flex: none; min-width: 44px; min-height: 44px; margin: -8px -8px -8px 0; border: 0; background: transparent; font-size: 1.1rem; cursor: pointer; color: inherit; }
	.popover .ph { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.popover .pht { min-width: 0; font-size: 1rem; overflow-wrap: anywhere; }
	.popover .pnote { margin: 0; }
	.opts { display: grid; gap: 6px; }
	/* one row per choice: what it is and what it costs on the left, its button on the right (all rows line up) */
	.opt {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		column-gap: 10px;
		text-align: left;
		min-height: 52px;
		padding: 8px 8px 8px 12px;
		border: 1px solid var(--line, #e3e8ef);
		border-radius: 12px;
		background: var(--bg-2, #f6f8fb);
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.opt .ot { display: grid; gap: 2px; min-width: 0; }
	.opt:disabled { opacity: 0.65; cursor: default; }
	.opt.armed { border-color: var(--bad, #c4262c); background: #fff1f2; }
	.opt .ol { font-weight: 700; overflow-wrap: anywhere; }
	.opt .os, .opt .od { font-size: 0.78rem; color: var(--muted, #5b6472); }
	.opt .ask { font-size: 0.86rem; font-weight: 800; color: var(--bad, #c4262c); }
	.opt .od { color: var(--bad, #c4262c); font-weight: 600; }
	.opt .cta {
		justify-self: end;
		min-width: 92px;
		min-height: 40px;
		padding: 6px 12px;
		border-radius: 10px;
		background: var(--accent, #137d4b);
		color: #fff;
		font: 800 0.82rem/1.15 var(--font-body, system-ui);
		display: grid;
		place-items: center;
		text-align: center;
		white-space: nowrap;
	}
	.opt.armed .cta { background: var(--bad, #c4262c); }
	.opt:active .cta { filter: brightness(0.92); }
	.cancel { justify-self: end; min-height: 44px; }
	/* the routine's speech bubble (§2.7): 14 px, two lines at most, 60 % of the stage wide; routine3d places it */
	.rbubble {
		position: absolute;
		left: 0;
		top: 0;
		z-index: 3;
		max-width: min(60%, 260px);
		padding: 6px 10px;
		border-radius: 14px;
		background: #fff;
		color: #111827;
		font: 600 14px/1.3 var(--font-body, system-ui);
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
		pointer-events: none;
		visibility: hidden;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		will-change: transform;
	}
	.wide .rbubble { max-width: min(60%, 320px); }
	.drawer {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 64%;
		z-index: 7;
		display: flex;
		flex-direction: column;
		background: var(--card, #fff);
		color: var(--fg, #1d2433);
		border-radius: 20px 20px 0 0;
		box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.3);
		/* closed: the handle and the first rows, 25 % of the stage (64 % open: your figure stays above it) */
		transform: translateY(60.9%);
		transition: transform 0.25s ease-out;
		-webkit-user-select: text;
		user-select: text;
	}
	.drawer.open { transform: none; }
	.wide .drawer { top: 0; left: auto; width: 360px; height: auto; border-radius: 0; transform: none; transition: none; box-shadow: -6px 0 18px rgba(0, 0, 0, 0.2); }
	.handle {
		flex: none;
		min-height: 48px;
		border: 0;
		background: transparent;
		color: inherit;
		font: 700 0.95rem/1 var(--font-body, system-ui);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 8px 0 10px;
		cursor: pointer;
	}
	.grip { width: 40px; height: 4px; border-radius: 4px; background: var(--line, #cbd5e1); }
	.side-h { margin: 0; padding: 12px 16px 4px; }
	.list-body { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 4px 14px calc(16px + env(safe-area-inset-bottom)); }
	.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
	/* toasts while a venue is open: under the stage's header, never on ‹ Map or Close, never on you */
	:global(html body.venue-open .toasts) { top: calc(var(--hud-h, 0px) + 58px) !important; bottom: auto !important; }
	:global(html body.venue-open .toasts .toast:nth-child(n + 3)) { display: none; }
	@media (min-width: 900px) {
		:global(html body.venue-open .toasts) { right: 372px; }
	}
	@media (prefers-reduced-motion: reduce) {
		.drawer, .gl { transition: none; }
		.gl.rain::after { animation: none; background: rgba(30, 64, 175, 0.16); }
		.float { animation: none; opacity: 1; }
	}
</style>
