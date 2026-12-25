<script lang="ts" module>
	import type { At, HomeRoom, Rank, RoomView } from '#lib/game/homeTypes.ts';
	import type { Checklist, PowerInfo, RoomHint, StyleResult } from '#lib/game/room.ts';
	import type { City, Currency, PlayerState } from '#lib/game/types.ts';

	/** A piece of the player's home in this city, placed (`at`) or boxed (null). */
	export interface MinePiece {
		id: number;
		key: string;
		at: At | null;
		tint?: number;
		/** what selling it pays now (0: a starter or earned piece, never sellable) */
		sell: number;
	}
	export interface CatalogueEntry {
		key: string;
		/** minor units of the player's currency, server-computed (homePrice) */
		price: number;
		/** a shop in this city sells it */
		soldHere: boolean;
		/** "Balogun Market, Lagos Island" (first shop, this city first) */
		where: string;
		/** a place id in this city to open on the map, if it is sold here */
		placeId: string | null;
		/** short card label, e.g. "Needs your own room"; null when it can be bought */
		lock: string | null;
		/** the server's full message for that lock */
		why: string | null;
	}
	export interface FinishEntry {
		key: string;
		part: 'paint' | 'floor';
		feature: boolean;
		name: string;
		color: string;
		/** cost to apply now (0 = free: the default, or already paid for in this home); null = not sold here */
		price: number | null;
		owned: boolean;
		lock: string | null;
		why: string | null;
		style: number;
		set?: string;
	}
	const ICON = 96;
	const icons = new Map<string, Promise<string>>();
	/**
	 * A catalogue card's 3D icon: the piece alone, drawn by the page's one shared offscreen renderer
	 * (scene/offscreen.ts, so no extra WebGL context), cached for the session as a blob: URL.
	 * Rejects without WebGL; the card keeps its emoji then.
	 */
	export function pieceIcon(key: string): Promise<string> {
		const hit = icons.get(key);
		if (hit) return hit;
		const job = (async () => {
			const [{ renderOffscreen }, pieces, rb] = await Promise.all([import('#lib/scene/offscreen.ts'), import('#lib/scene/pieces.ts'), import('three/addons/geometries/RoundedBoxGeometry.js')]);
			pieces.setRoundedBox(rb.RoundedBoxGeometry);
			const blob = await renderOffscreen(
				ICON,
				ICON,
				({ THREE }) => {
					const obj = pieces.buildPiece(THREE, key, { lod: 'high' });
					const scene = new THREE.Scene();
					scene.add(new THREE.HemisphereLight(0xffffff, 0xcdbf9e, 1.1));
					const sun = new THREE.DirectionalLight(0xfffaf0, 1.5);
					sun.position.set(2, 5, 3);
					scene.add(sun, obj);
					obj.updateMatrixWorld(true);
					const box = new THREE.Box3().setFromObject(obj);
					const c = box.getCenter(new THREE.Vector3());
					const r = Math.max(0.12, box.getSize(new THREE.Vector3()).length() / 2) * 1.02;
					const cam = new THREE.OrthographicCamera(-r, r, r, -r, 0.01, 100);
					const yaw = Math.PI / 4, pitch = 0.55;
					cam.position.set(c.x + Math.sin(yaw) * Math.cos(pitch) * 20, c.y + Math.sin(pitch) * 20, c.z + Math.cos(yaw) * Math.cos(pitch) * 20);
					cam.lookAt(c);
					return { scene, camera: cam, dispose: () => pieces.releasePiece(obj) };
				},
				{ type: 'image/png', minCoverage: 0.004 }
			);
			return URL.createObjectURL(blob);
		})();
		icons.set(key, job);
		job.catch(() => icons.delete(key));
		return job;
	}

	/** Everything the editor needs from the server: the saved room, prices and locks (all computed there). */
	export interface EditorHome {
		/** server time of this snapshot: a newer one wins (the draft rebases when rev moved) */
		t: number;
		handle: string;
		city: City;
		housing: string;
		housingName: string;
		rank: Rank;
		phase: PlayerState['phase'];
		currency: Currency;
		cash: number;
		/** naira per one unit of the currency, for the "≈ ₦" lines */
		fx: number;
		room: HomeRoom;
		pieces: MinePiece[];
		view: RoomView;
		/** energy cap without home effects: the housing's plus the start bonus (the engine adds homeFx on top) */
		baseCap: number;
		baseVibes: number;
		policy: string | null;
		checklist: Checklist;
		catalogue: CatalogueEntry[];
		finishes: FinishEntry[];
		/** proof of funds in the player's currency when a plan exists (the cart's "% of proof of funds") */
		pof: number | null;
		/** why buying is off right now (detained, on holiday, run finished) */
		blocked: string | null;
		/** the server refuses every home action, moves included (run finished, December holiday): look, don't touch */
		readOnly: boolean;
		/** why painting over the current feature wall would be refused (the server's dry run), or null */
		clearFeature: string | null;
		/** money, style and power for the saved room (the client recomputes them live for the draft) */
		power: PowerInfo;
		style: StyleResult;
		hints: RoomHint[];
	}
</script>

<script lang="ts">
	/**
	 * The room designer (HOME-SPEC §6.5–6.7), mobile-first and one-thumb.
	 *
	 * The draft is the saved room (`base`, a server snapshot) plus local changes: `overlay` (moved or
	 * boxed pieces, by id), `tints`, the cart's ghosts (try before you buy, tmp ids < 0, kept in
	 * sessionStorage) and a finish preview. Every stat chip is recomputed from the draft with the same
	 * room.ts homeFx / styleOf / power the server runs, so the deltas are what the server will say.
	 * Moves flush as one homeEdit after 1.2 s idle, on Done and on pagehide; the server answers with a
	 * fresh snapshot. A newer snapshot with the same rev (invalidateAll) leaves the draft alone; when
	 * the rev moved (another tab, eviction) the draft rebases and drops changes to pieces that are gone.
	 * Undo is a stack of 30 inverse steps, so it works across flushes. List mode mirrors everything
	 * with plain buttons (accessibility, Playwright, phones without WebGL).
	 */
	import { onMount, untrack } from 'svelte';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { deserialize } from '$app/forms';
	import { page } from '$app/state';
	import RoomStage from '#lib/components/RoomStage.svelte';
	import type { WalkAction } from '#lib/components/WalkHud.svelte';
	import { devicePrefs } from '#lib/client/devicePrefs.svelte.ts';
	import { stillsOn, whenIdle } from '#lib/components/RoomCard.svelte';
	import { buzz, isTyping, toast } from '#lib/components/ui.ts';
	import { eatOut, fmtMoney as rawMoney, hasWinterCover, isWinter, piecePowered } from '#lib/game/engine.ts';
	import { showCash } from '#lib/game/origins.ts';
	import { applyAction } from '$app/forms';
	import { goto } from '$app/navigation';
	import { HOME_USE, NG_ONLY_USES, PIECE_USES, POWERED, type HomeUse } from '#lib/sim/contract.ts';
	import { ABROAD_FOOD, ABROAD_LEISURE, HOME_USE_FX, NG_JOBS, REST, STUDY, TIME } from '#lib/game/config.ts';
	import { COOKERS, cookerOf, FIXED_ID_BASE, fixedPieceId, fuelNeeded, genOn, isFixedPieceId, shapeOf } from '#lib/game/room.ts';
	import { quoteTrips } from '#lib/game/location.ts';
	// WORK-SPEC §7.7: the creator's shift card, task chip and panel in the room
	import WorkOverlay from '#lib/components/task/WorkOverlay.svelte';
	import { WEEK_MS } from '#lib/game/config.ts';
	import { HOME, homePrice, itemOf, layerOf, type HomeCat, type HomeItem } from '#lib/game/home.ts';
	import type { HomeAction, HomeOp, Piece, Rot } from '#lib/game/homeTypes.ts';
	import { canPlace, footprint, fuelCost, homeFxFresh, power as powerOf, roomHints, styleOf, suggestSpot, turnPiece, validateHome, type HomeEffects, type PlaceResult } from '#lib/game/room.ts';
	import { shareImage } from '#lib/game/roomshot.ts';
	import { CAM_DIRS, type Ghost } from '#lib/scene/room3d.ts';
	import { isNgCity, type LogLine } from '#lib/game/types.ts';
	// SOUND (owner, 15 Oct): the door, NEPA and the generator, the rain on the window, cooking, the radio
	import { bed, installSound, sfx } from '#lib/client/sound.svelte.ts';
	import { homeSound } from '#lib/client/placeSound.ts';
	import RadioButton from '#lib/components/RadioButton.svelte';

	type Tab = 'mine' | 'shop' | 'walls' | 'floor' | 'list';
	interface CartItem {
		tmp: number;
		key: string;
		at: At | null;
		tint?: number;
	}
	type Step =
		| { k: 'move'; id: number; from: At | null; to: At | null }
		| { k: 'tint'; id: number; from: number | undefined; to: number | undefined }
		| { k: 'add'; g: CartItem }
		| { k: 'drop'; g: CartItem; i: number };
	interface Props {
		home: EditorHome;
		/** one-time lines from the load (the "now 3D" migration note) */
		notes?: LogLine[];
		/** open on this tab (?tab=shop from the phone's Furniture app) */
		tab?: string | null;
		/** who the room belongs to (PROPERTY-SPEC §5.2): your own house keeps its finishes; a rental resets when you leave */
		tenure?: 'owned' | 'rented' | 'staying' | null;
	}
	let { home, notes = [], tab: startTab = null, tenure = null }: Props = $props();

	const TABS: { key: Tab; label: string }[] = [
		{ key: 'mine', label: 'Mine' },
		{ key: 'shop', label: 'Shop' },
		{ key: 'walls', label: 'Walls' },
		{ key: 'floor', label: 'Floor' },
		{ key: 'list', label: 'List' }
	];
	const CATS: { key: HomeCat; label: string }[] = [
		{ key: 'sleep', label: 'Sleep' },
		{ key: 'sit', label: 'Sit' },
		{ key: 'store', label: 'Storage' },
		{ key: 'kitchen', label: 'Kitchen' },
		{ key: 'power', label: 'Power' },
		{ key: 'cooling', label: 'Cooling' },
		{ key: 'fun', label: 'Fun' },
		{ key: 'light', label: 'Light' },
		{ key: 'decor', label: 'Decor' },
		{ key: 'wall', label: 'Wall art' },
		{ key: 'rug', label: 'Rugs' },
		{ key: 'culture', label: 'Faith' },
		{ key: 'abroad', label: 'Abroad' }
	];
	const WALLS = ['North wall', 'East wall', 'South wall', 'West wall'];
	/** outward normals of the four walls, by wall index (room3d.ts SIDE_N): a wall faces the camera's side when the dot is negative */
	const SIDE_N: readonly [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
	const FLAG: Record<City, string> = { lagos: '🇳🇬', abuja: '🇳🇬', ph: '🇳🇬', london: '🇬🇧', toronto: '🇨🇦', houston: '🇺🇸' };
	const FLUSH_MS = 1200;
	const UNDO_MAX = 30;
	const GRID_DIRS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
	const COACH = [
		'Drag a piece to move it, or tap it and then tap a free spot.',
		'Turn it with Rotate. The round button in the corner turns the view.',
		'Try before you buy: tap anything in Shop. It costs nothing until Buy all.'
	];

	// ------------------------------------------------------------------ server snapshot and local draft
	let base = $state.raw<EditorHome>(untrack(() => home));
	let overlay = $state.raw<Record<number, At | null>>({});
	let tints = $state.raw<Record<number, number | undefined>>({});
	let cart = $state.raw<CartItem[]>([]);
	let preview = $state.raw<{ paint?: string; floor?: string; feature?: { wall: Rot; paint: string } | null }>({});
	let undoStack = $state.raw<Step[]>([]);
	let redoStack = $state.raw<Step[]>([]);

	let tab = $state<Tab | null>(untrack(() => (!home.readOnly && TABS.some((t) => t.key === startTab) ? (startTab as Tab) : null)));
	let editing = $state(untrack(() => tab !== null));
	let selected = $state<number | null>(null);
	let info = $state<number | null>(null);
	let yaw = $state(0);
	let cat = $state<HomeCat | 'all'>('all');
	let filters = $state({ here: false, fits: false, afford: false });
	let featureWall = $state<Rot>(untrack(() => home.room.feature?.wall ?? 0));
	let panel = $state<'style' | 'checklist' | null>(null);
	let fallback = $state<'lost' | 'unsupported' | null>(null);
	let status = $state({ blackout: false, gen: false, night: false });
	let saved = $state(true);
	let busy = $state(false);
	let armed = $state<string | null>(null);
	let coach = $state(-1);
	let mounted = $state(false);
	let stage = $state<ReturnType<typeof RoomStage> | undefined>();
	/** a short note in the canvas for a refused nudge, turn or tap (a toast would sit on the header for 10 s) */
	let bubble = $state<{ id: number; text: string } | null>(null);
	/** what a purchase did, floating up over the room; the first-room checklist's celebration */
	let cheer = $state<{ id: number; lines: string[]; cap: boolean } | null>(null);
	let party = $state<{ id: number; text: string } | null>(null);
	/** the selected piece's colour tray */
	let paintOpen = $state(false);
	let dockEl = $state<HTMLElement | null>(null);

	const city = $derived(base.city);
	const cur = $derived(base.currency);
	const abroad = $derived(!isNgCity(base.city));
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? (page.data.player as PlayerState | undefined)?.origin : 'NG');
	const money = (x: number) => fmtMoney(x, cur);
	const naira = (x: number) => rawMoney(Math.round(x * base.fx), 'NGN');
	const sameAt = (a: At | null | undefined, b: At | null | undefined) => (!a && !b) || (!!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
	const catalogue = $derived(new Map(base.catalogue.map((c) => [c.key, c])));
	const nameOf = (key: string) => itemOf(key)?.name ?? key;
	const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

	/** every piece of this home with local changes applied (boxed ones have at null) */
	const pieces = $derived(
		base.pieces.map((p) => {
			const at = Object.hasOwn(overlay, p.id) ? overlay[p.id] : p.at;
			const tint = Object.hasOwn(tints, p.id) ? tints[p.id] : p.tint;
			return at === p.at && tint === p.tint ? p : { ...p, at, tint };
		})
	);
	const placed = $derived(pieces.filter((p) => p.at));
	const boxed = $derived(pieces.filter((p) => !p.at));
	const ghosts = $derived<Ghost[]>(cart.filter((g) => g.at).map((g) => ({ tmp: g.tmp, key: g.key, at: g.at!, ...(g.tint !== undefined ? { tint: g.tint } : {}) })));
	/** the ghosts the room shows and counts: only while designing (after Done the room and its Style are what you own) */
	const live = $derived(editing ? ghosts : []);
	/** what canPlace sees: placed pieces and placed ghosts */
	const input = $derived({ city, housing: base.housing, pieces: [...placed.map((p) => ({ id: p.id, key: p.key, at: p.at })), ...live.map((g) => ({ id: g.tmp, key: g.key, at: g.at }))] });

	const room = $derived.by<HomeRoom>(() => {
		const r = base.room;
		const feature = preview.feature !== undefined ? preview.feature : r.feature;
		const paint = preview.paint ?? r.paint;
		const floor = preview.floor ?? r.floor;
		// a paid repaint clears the damp, soot or mould (the server sets flavourClean when it charges)
		const repaint = (preview.paint !== undefined && preview.paint !== r.paint) || (preview.feature !== undefined && !!preview.feature);
		return { ...r, paint, floor, feature, flavourClean: r.flavourClean || repaint };
	});
	const styleInput = (withGhosts: boolean, rm: HomeRoom, ps: readonly { id: number; key: string; at: At | null; tint?: number }[]) => ({
		city,
		housing: base.housing,
		paint: rm.paint,
		feature: rm.feature,
		floor: rm.floor,
		flavourClean: !!rm.flavourClean,
		pieces: [
			...ps.filter((p) => p.at).map((p) => ({ id: p.id, key: p.key, at: p.at! })),
			...(withGhosts ? live.map((g) => ({ id: g.tmp, key: g.key, at: g.at })) : [])
		]
	});
	const draftStyle = $derived(styleOf(styleInput(true, room, pieces)));
	const baseStyle = $derived(base.style);
	/** the draft as a home for homeFx and power: real pieces, placed ghosts, the previewed finishes */
	const asPieces = (ps: readonly { id: number; key: string; at: At | null; tint?: number }[], withGhosts: boolean): Piece[] => [
		...ps.map((p) => ({ id: p.id, key: p.key, at: p.at, city, paid: 0, cur, boughtAt: 0, ...(p.tint !== undefined ? { tint: p.tint } : {}) })),
		...(withGhosts ? live.map((g) => ({ id: g.tmp, key: g.key, at: g.at, city, paid: 0, cur, boughtAt: 0 })) : [])
	];
	const fxState = (ps: Piece[], rm: HomeRoom, style: number) => ({ pieces: ps, rooms: { [city]: { ...rm, style } }, city, housing: base.housing, phase: base.phase });
	let clock = $state(Date.now());
	/** a generator in the cart comes with its first tank (the server fuels the room when one is bought) */
	const genInCart = $derived(live.some((g) => !!itemOf(g.key)?.src?.fuel));
	const draftRoom = $derived(genInCart && room.fuelPaidUntil <= clock ? { ...room, fuelPaidUntil: clock + WEEK_MS } : room);
	const draftFx = $derived<HomeEffects>(homeFxFresh(fxState(asPieces(pieces, true), draftRoom, draftStyle.score), base.policy, clock));
	const baseFx = $derived<HomeEffects>(homeFxFresh(fxState(asPieces(base.pieces, false), base.room, base.room.style), base.policy, clock));
	const draftPower = $derived(powerOf(fxState(asPieces(pieces, true), draftRoom, draftStyle.score), base.policy, clock));

	/** the stage's room: the draft's real pieces and finishes (ghosts go in through `ghosts`) */
	const draftView = $derived<RoomView>({
		...base.view,
		paint: room.paint,
		feature: room.feature,
		floor: room.floor,
		flavourClean: !!room.flavourClean,
		pieces: placed.map((p) => (p.tint === undefined ? { id: p.id, key: p.key, at: p.at! } : { id: p.id, key: p.key, at: p.at!, tint: p.tint })),
		style: draftStyle.score
	});

	// ------------------------------------------------------------------ stat chips with live deltas
	interface Chip {
		key: string;
		label: string;
		value: string;
		delta: number;
		/** positive deltas are good (false: a smaller number is better) */
		up?: boolean;
		title?: string;
		tone?: 'good' | 'bad' | 'warn';
		/** a ▲ for a change that is not a number (the cart's generator switches the room on) */
		mark?: string;
	}
	const pct = (x: number) => Math.round(x * 100);
	const chips = $derived.by<Chip[]>(() => {
		const d = draftFx, b = baseFx;
		const out: Chip[] = [
			{ key: 'cap', label: 'cap', value: `⚡${base.baseCap + d.energyCap}`, delta: d.energyCap - b.energyCap, title: `Energy cap: ${base.baseCap} from your room and start, +${d.energyCap} from your best bed` },
			{ key: 'vibes', label: '/wk', value: `${base.baseVibes + d.weeklyVibes >= 0 ? '+' : ''}${Math.round((base.baseVibes + d.weeklyVibes) * 10) / 10}✨`, delta: Math.round((d.weeklyVibes - b.weeklyVibes) * 10) / 10, title: 'Weekly vibes from your home' }
		];
		if (d.belleSlow || b.belleSlow) out.push({ key: 'belle', label: 'hunger', value: `−${pct(d.belleSlow)}%`, delta: pct(d.belleSlow - b.belleSlow), title: 'You get hungry this much slower' });
		if (d.hygieneSlow || b.hygieneSlow) out.push({ key: 'clean', label: 'clean', value: `+${pct(d.hygieneSlow)}%`, delta: pct(d.hygieneSlow - b.hygieneSlow), title: 'You stay clean this much longer' });
		if (d.cook || b.cook) out.push({ key: 'cook', label: 'cook', value: `+${Math.round(d.cook)}`, delta: Math.round(d.cook - b.cook), title: 'Extra hunger filled when you cook at home' });
		if (d.heating || b.heating) out.push({ key: 'heat', label: 'warm', value: `${pct(d.heating)}%`, delta: pct(d.heating - b.heating), title: 'Share of the winter penalty your heaters remove' });
		if (draftPower.ng) {
			out.push({ key: 'light', label: 'Light', value: `${draftPower.gridHours} h`, delta: 0, title: draftPower.lines[0] });
			const isGen = (s: { key: string }) => s.key === 'gen' || s.key === 'genBig';
			const gen = draftPower.sources.find(isGen);
			const wasOn = !!base.power.sources.find((s) => isGen(s) && s.on);
			if (gen && gen.standby) {
				// solar or an inverter already carries everything the gen could: it rests, burns no fuel, still counts
				out.push({ key: 'gen', label: 'Gen', value: 'resting', delta: 0, tone: 'good', title: 'Your solar or inverter carries everything. The gen rests: no fuel this week.' });
			} else if (gen) {
				const fresh = gen.on && !wasOn;
				const fuel = fmtMoney(fuelCost(fxState(asPieces(pieces, true), draftRoom, 0), base.policy), 'NGN');
				out.push({
					key: 'gen',
					label: 'Gen',
					value: gen.on ? (fresh ? `ON · fuel ${fuel}/wk` : 'ON') : 'off',
					mark: fresh ? '▲' : undefined,
					delta: 0,
					tone: gen.on ? 'good' : 'bad',
					title: !gen.on ? 'No fuel: the gen is decoration' : !draftPower.fuelNeeded ? 'Nothing here needs the gen right now, so it burns no fuel.' : fresh ? `The first tank comes with it, until rent day. Then ${fuel} a week from your cash.` : `Fuelled until rent day. ${fuel} a week.`
				});
			}
			else if (draftPower.sources.length) out.push({ key: 'gen', label: draftPower.sources[0].name.split(' ')[0], value: 'ON', delta: 0, tone: 'good' });
		}
		if (status.blackout) out.push({ key: 'nepa', label: isNgCity(city) ? 'NEPA took light' : 'Power cut', value: '', delta: 0, tone: 'bad' });
		return out;
	});
	const styleDelta = $derived(draftStyle.score - baseStyle.score);

	// ------------------------------------------------------------------ cart
	const cartKey = $derived(`japa:cart:${base.handle}:${base.city}`);
	const cartTotal = $derived(cart.reduce((a, g) => a + (catalogue.get(g.key)?.price ?? 0), 0));
	const noCartStyle = $derived(cart.length ? styleOf(styleInput(false, room, pieces)) : null);
	const cartStyle = $derived(noCartStyle ? draftStyle.score - noCartStyle.score : 0);
	/** a style penalty the cart brings with it (a new fan standing in front of the mat), said before Buy: the score
	 * is floored at 0, so at Style 0 the cart's ▲/▼ alone never showed it */
	const cartHurts = $derived.by(() => {
		if (!noCartStyle) return null;
		const before = new Map(noCartStyle.parts.map((x) => [x.label, x.delta]));
		return draftStyle.parts.find((x) => x.delta < 0 && x.delta < (before.get(x.label) ?? 0)) ?? null;
	});
	const cartCap = $derived.by(() => {
		if (!cart.length) return 0;
		const without = homeFxFresh(fxState(asPieces(pieces, false), room, draftStyle.score), base.policy, clock);
		return draftFx.energyCap - without.energyCap;
	});
	/** each ghost's placement problem, if any */
	const ghostWhy = $derived.by(() => {
		const out: Record<number, string> = {};
		for (const g of cart) {
			if (!g.at) continue;
			const r = canPlace(input, { id: g.tmp, key: g.key }, g.at);
			if (!r.ok) out[g.tmp] = r.reason;
		}
		return out;
	});
	const buyWhy = $derived.by<string | null>(() => {
		if (!cart.length) return 'Your cart is empty.';
		if (base.blocked) return base.blocked;
		for (const g of cart) {
			const c = catalogue.get(g.key);
			if (!c) return `${nameOf(g.key)} is not sold in this country.`;
			if (c.why) return c.why;
			if (ghostWhy[g.tmp]) return `${nameOf(g.key)}: ${ghostWhy[g.tmp]}`;
		}
		for (const key of new Set(cart.map((g) => g.key))) {
			const it = itemOf(key)!;
			const have = pieces.filter((p) => p.key === key).length + cart.filter((g) => g.key === key).length;
			if (have > (it.max ?? 2)) return key === 'plasticChair' ? 'You have enough plastic chairs. This is not an owambe.' : `You have enough of those (${it.max ?? 2} per home).`;
		}
		const counted = (k: string) => layerOf(itemOf(k) ?? itemOf('plant')!) !== 'utility';
		const n = pieces.filter((p) => counted(p.key)).length + cart.filter((g) => counted(g.key)).length;
		if (n > HOME.capByRank[base.rank]) return `Your room holds ${HOME.capByRank[base.rank]} things at this size. Sell something first.`;
		if (cartTotal > base.cash) return `Need ${money(cartTotal - base.cash)} more.`;
		return null;
	});
	const bigOrder = $derived(cartTotal > base.cash * 0.25);

	function nextTmp(): number {
		for (let t = -1; t >= -64; t--) if (!cart.some((g) => g.tmp === t)) return t;
		return -64;
	}
	function saveCart(items: CartItem[]) {
		try {
			if (items.length) sessionStorage.setItem(cartKey, JSON.stringify(items));
			else sessionStorage.removeItem(cartKey);
		} catch {
			/* private mode: the cart lives for this page only */
		}
	}
	function restoreCart() {
		let raw: unknown = null;
		try {
			raw = JSON.parse(sessionStorage.getItem(cartKey) ?? 'null');
		} catch {
			raw = null;
		}
		if (!Array.isArray(raw)) return;
		const out: CartItem[] = [];
		for (const x of raw.slice(0, HOME.ops.maxBuys)) {
			if (!x || typeof x !== 'object' || typeof x.key !== 'string' || !catalogue.has(x.key)) continue;
			const tmp = -1 - out.length;
			let at: At | null = Array.isArray(x.at) && x.at.length === 3 && x.at.every((n: unknown) => Number.isInteger(n)) ? ([x.at[0], x.at[1], x.at[2]] as At) : null;
			const pi = { city, housing: base.housing, pieces: [...input.pieces, ...out.filter((g) => g.at).map((g) => ({ id: g.tmp, key: g.key, at: g.at }))] };
			if (at && !canPlace(pi, { id: tmp, key: x.key }, at).ok) at = suggestSpot(pi, x.key);
			const item: CartItem = { tmp, key: x.key, at };
			if (Number.isInteger(x.tint)) item.tint = x.tint;
			out.push(item);
		}
		cart = out;
	}
	$effect(() => {
		const c = cart;
		if (mounted) untrack(() => saveCart(c));
	});

	// ------------------------------------------------------------------ edits
	let bubbleTimer: ReturnType<typeof setTimeout> | undefined;
	/** a refused nudge, turn or tap: a short note in the room and a buzz (no 3D: a toast) */
	function say(text: string) {
		buzz(30);
		if (fallback) {
			toast('bad', text);
			return;
		}
		bubble = { id: Date.now(), text };
		clearTimeout(bubbleTimer);
		bubbleTimer = setTimeout(() => (bubble = null), 2600);
	}
	function record(s: Step) {
		undoStack = [...undoStack, s].slice(-UNDO_MAX);
		redoStack = [];
	}
	function atOf(id: number): At | null {
		if (id < 0) return cart.find((g) => g.tmp === id)?.at ?? null;
		return pieces.find((p) => p.id === id)?.at ?? null;
	}
	function keyOf(id: number): string | null {
		if (id < 0) return cart.find((g) => g.tmp === id)?.key ?? null;
		return pieces.find((p) => p.id === id)?.key ?? null;
	}
	function setAt(id: number, at: At | null) {
		if (id < 0) {
			cart = cart.map((g) => (g.tmp === id ? { ...g, at } : g));
			return;
		}
		if (!base.pieces.some((p) => p.id === id)) return;
		overlay = { ...overlay, [id]: at };
		schedule();
	}
	function setTint(id: number, t: number | undefined) {
		if (id < 0) {
			cart = cart.map((g) => (g.tmp === id ? { ...g, tint: t } : g));
			return;
		}
		tints = { ...tints, [id]: t };
		schedule();
	}
	/** checks the whole draft after a change that canPlace cannot see (boxing the bed under a net) */
	function draftOkWith(id: number, at: At | null): PlaceResult {
		// real pieces only: a ghost that does not fit yet must not block boxing something else
		const ps = input.pieces.filter((p) => p.id > 0 && p.id !== id);
		const k = keyOf(id);
		if (at && k) ps.push({ id, key: k, at });
		const v = validateHome({ city, housing: base.housing, pieces: ps });
		return v.ok ? { ok: true } : { ok: false, reason: v.reason };
	}
	/** move (or box with null) a piece or a ghost, checked with the server's rules; undoable */
	function moveTo(id: number, at: At | null, checked = false): boolean {
		const key = keyOf(id);
		if (!key || base.readOnly) return false;
		const from = atOf(id);
		if (sameAt(from, at)) return true;
		if (at && !checked) {
			const r = canPlace(input, { id, key }, at);
			if (!r.ok) {
				say(r.reason);
				return false;
			}
		}
		if (!at && id > 0) {
			const r = draftOkWith(id, null);
			if (!r.ok) {
				say(r.reason);
				return false;
			}
		}
		setAt(id, at);
		record({ k: 'move', id, from, to: at });
		return true;
	}
	function nudge(id: number, dx: number, dz: number) {
		const key = keyOf(id);
		const at = atOf(id);
		if (!key || !at) return;
		const it = itemOf(key)!;
		const layer = layerOf(it);
		if (layer === 'utility') return;
		if (layer === 'window') {
			moveTo(id, [Math.max(0, at[0] + (dx + dz > 0 ? 1 : -1)), 0, 0]);
			return;
		}
		moveTo(id, [at[0] + dx, at[1] + dz, at[2]]);
	}
	function rotate(id: number) {
		const key = keyOf(id);
		const at = atOf(id);
		if (!key || !at) return;
		const r = turnPiece(input, { id, key }, at);
		if (!r.ok) {
			say(r.reason);
			return;
		}
		moveTo(id, r.at, true);
	}
	function placeBoxed(id: number) {
		const key = keyOf(id);
		if (!key) return;
		const at = suggestSpot(input, key);
		if (!at) {
			say(`No space for the ${lc(nameOf(key))}. Box something first.`);
			return;
		}
		if (moveTo(id, at, true)) select(id);
	}
	function boxIt(id: number) {
		if (id < 0) return dropGhost(id);
		if (moveTo(id, null) && selected === id) selected = null;
	}
	function addGhost(key: string) {
		const c = catalogue.get(key);
		if (!c || base.readOnly) return;
		// a locked card cannot be bought, so it is not tried on either: the server's reason, once
		if (c.why) {
			toast('info', c.why);
			buzz(30);
			return;
		}
		if (cart.length >= HOME.ops.maxBuys) {
			toast('bad', `Your cart holds ${HOME.ops.maxBuys} things at a time. Buy these first.`);
			return;
		}
		const tmp = nextTmp();
		const at = suggestSpot(input, key);
		const g: CartItem = { tmp, key, at };
		cart = [...cart, g];
		record({ k: 'add', g });
		editing = true;
		if (at) select(tmp);
		else toast('info', `No space for the ${lc(nameOf(key))} right now. Buy it and it waits in a box.`);
	}
	function dropGhost(tmp: number) {
		const i = cart.findIndex((g) => g.tmp === tmp);
		if (i < 0) return;
		const g = cart[i];
		cart = cart.filter((x) => x.tmp !== tmp);
		record({ k: 'drop', g, i });
		if (selected === tmp) selected = null;
	}
	function clearCart() {
		cart = [];
		undoStack = undoStack.filter((s) => (s.k === 'move' || s.k === 'tint' ? s.id > 0 : false));
		redoStack = [];
		if (selected !== null && selected < 0) selected = null;
	}
	function run(s: Step, back: boolean): boolean {
		switch (s.k) {
			case 'move': {
				const to = back ? s.from : s.to;
				const key = keyOf(s.id);
				if (!key) return false;
				if (to) {
					const r = canPlace(input, { id: s.id, key }, to);
					if (!r.ok) {
						say(r.reason);
						return false;
					}
				}
				setAt(s.id, to);
				return true;
			}
			case 'tint':
				if (!keyOf(s.id)) return false;
				setTint(s.id, back ? s.from : s.to);
				return true;
			case 'add':
			case 'drop': {
				const remove = (s.k === 'add') === back;
				if (remove) {
					cart = cart.filter((x) => x.tmp !== s.g.tmp);
					if (selected === s.g.tmp) selected = null;
				} else if (!cart.some((x) => x.tmp === s.g.tmp)) {
					const at = s.g.at && canPlace(input, { id: s.g.tmp, key: s.g.key }, s.g.at).ok ? s.g.at : null;
					const next = [...cart];
					next.splice(s.k === 'drop' ? Math.min(s.i, next.length) : next.length, 0, { ...s.g, at });
					cart = next;
				}
				return true;
			}
		}
	}
	function undo() {
		const s = undoStack.at(-1);
		if (!s) return;
		undoStack = undoStack.slice(0, -1);
		if (run(s, true)) redoStack = [...redoStack, s];
	}
	function redo() {
		const s = redoStack.at(-1);
		if (!s) return;
		redoStack = redoStack.slice(0, -1);
		if (run(s, false)) undoStack = [...undoStack, s];
	}
	function select(id: number | null) {
		if (id !== null && base.readOnly) return;
		if (id !== selected) paintOpen = false;
		selected = id;
		armed = null;
		if (id !== null) editing = true;
	}
	/** the colour tray: an undoable tint */
	function recolour(id: number, i: number) {
		const from = id < 0 ? cart.find((g) => g.tmp === id)?.tint : pieces.find((p) => p.id === id)?.tint;
		if (from === i) return;
		setTint(id, i);
		record({ k: 'tint', id, from, to: i });
	}
	function cycle(dir: 1 | -1) {
		const ids = [...placed.map((p) => p.id), ...ghosts.map((g) => g.tmp)];
		if (!ids.length) return;
		const i = selected === null ? -1 : ids.indexOf(selected);
		select(ids[(i + dir + ids.length) % ids.length]);
	}

	// ------------------------------------------------------------------ talking to the server
	async function post(a: HomeAction, keepalive = false) {
		const fd = new FormData();
		fd.set('json', JSON.stringify(a));
		const res = await fetch('/play/home?/home', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true' }, keepalive });
		return deserialize(await res.text());
	}
	/** the place/box/tint ops that bring the saved room to the draft */
	function pendingOps(): HomeOp[] {
		const ops: HomeOp[] = [];
		for (const p of base.pieces) {
			if (Object.hasOwn(overlay, p.id) && !sameAt(overlay[p.id], p.at)) {
				const at = overlay[p.id];
				ops.push(at ? { op: 'place', id: p.id, at: [...at] as At } : { op: 'box', id: p.id });
			}
			if (Object.hasOwn(tints, p.id) && tints[p.id] !== undefined && tints[p.id] !== p.tint) ops.push({ op: 'tint', id: p.id, tint: tints[p.id]! });
		}
		return ops;
	}
	const pendingCount = $derived.by(() => {
		let n = 0;
		for (const p of base.pieces) if ((Object.hasOwn(overlay, p.id) && !sameAt(overlay[p.id], p.at)) || (Object.hasOwn(tints, p.id) && tints[p.id] !== undefined && tints[p.id] !== p.tint)) n++;
		return n;
	});
	let timer: ReturnType<typeof setTimeout> | undefined;
	function schedule(ms = FLUSH_MS) {
		saved = false;
		clearTimeout(timer);
		timer = setTimeout(() => void flush(), ms);
	}
	/** drop local changes that the snapshot already has, and changes to pieces that are gone */
	function prune(): number {
		let dropped = 0;
		const o: Record<number, At | null> = {};
		const t: Record<number, number | undefined> = {};
		for (const [k, at] of Object.entries(overlay)) {
			const p = base.pieces.find((x) => x.id === Number(k));
			if (!p) dropped++;
			else if (!sameAt(p.at, at)) o[p.id] = at;
		}
		for (const [k, v] of Object.entries(tints)) {
			const p = base.pieces.find((x) => x.id === Number(k));
			if (!p) dropped++;
			else if (v !== undefined && v !== p.tint) t[p.id] = v;
		}
		overlay = o;
		tints = t;
		const gone = (id: number) => id > 0 && !base.pieces.some((p) => p.id === id);
		undoStack = undoStack.filter((s) => !((s.k === 'move' || s.k === 'tint') && gone(s.id)));
		redoStack = redoStack.filter((s) => !((s.k === 'move' || s.k === 'tint') && gone(s.id)));
		if (selected !== null && gone(selected)) selected = null;
		return dropped;
	}
	/** take a server snapshot: newer wins; a moved rev from elsewhere rebases the draft */
	function adopt(h: EditorHome, mine: boolean) {
		if (h.t < base.t && !mine) return;
		const moved = h.room.rev !== base.room.rev || h.housing !== base.housing || h.city !== base.city;
		const reshell = h.housing !== base.housing || h.city !== base.city;
		base = h;
		if (reshell) {
			// moved house or city: the old draft means nothing here
			overlay = {};
			tints = {};
			preview = {};
			undoStack = [];
			redoStack = [];
			selected = null;
			restoreCart();
			return;
		}
		const dropped = prune();
		if (moved && !mine && dropped) toast('bad', 'Your room changed somewhere else. Your edits to things that are gone were dropped.');
	}
	$effect(() => {
		const h = home;
		untrack(() => {
			if (h !== base) adopt(h, false);
		});
	});

	let inflight: Promise<boolean> | null = null;
	/** send pending moves (plus `extra` ops: buys, finishes) as one homeEdit. True on success. */
	async function flush(extra: HomeOp[] = [], keep = false): Promise<boolean> {
		clearTimeout(timer);
		while (inflight) await inflight.catch(() => false);
		const moves = pendingOps();
		const ops = [...moves.slice(0, HOME.ops.maxOps - extra.length), ...extra];
		if (!ops.length) {
			saved = true;
			return true;
		}
		const sent = { ...overlay };
		const sentT = { ...tints };
		busy = true;
		inflight = (async () => {
			try {
				const r = await post({ type: 'homeEdit', rev: base.room.rev, ops }, keep);
				// a refused buy or finish keeps the moves that rode along (they get their own flush)
				return extra.length ? handle(r, {}, {}) : handle(r, sent, sentT);
			} catch {
				toast('bad', 'No network. Tap to retry.', () => void flush(extra));
				return false;
			}
		})();
		let ok = false;
		try {
			ok = await inflight;
		} finally {
			inflight = null;
			busy = false;
		}
		// after a stale rev the fresh room is in: try again soon; after a network error, later
		if (pendingOps().length) schedule(ok || stale ? FLUSH_MS : 4000);
		else saved = ok;
		stale = false;
		return ok;
	}
	/** the last answer was a 409 (set by handle) */
	let stale = false;
	type Result = Awaited<ReturnType<typeof post>>;
	function handle(r: Result, sent: Record<number, At | null>, sentT: Record<number, number | undefined>): boolean {
		if (r.type === 'success') {
			const d = (r.data ?? {}) as { logs?: LogLine[]; home?: EditorHome };
			const cap0 = baseFx.energyCap, vibes0 = baseFx.weeklyVibes;
			if (d.home) adopt(d.home, true);
			for (const l of d.logs ?? []) {
				// the checklist reward gets its own moment in the room, not a second toast
				if (/checklist done/i.test(l.text)) celebrate(l.text);
				else toast(l.kind, l.text);
			}
			// a moved or boxed bed changes the cap the HUD shows: refresh the layout's numbers now
			if (baseFx.energyCap !== cap0 || baseFx.weeklyVibes !== vibes0) refresh();
			return true;
		}
		if (r.type === 'failure') {
			const d = (r.data ?? {}) as { error?: string; home?: EditorHome };
			const msg = d.error ?? 'Bad plan.';
			if (r.status === 429) {
				toast('bad', msg);
				return false;
			}
			if (r.status !== 409) {
				// refused: take back what was sent, keep anything changed since
				const o = { ...overlay };
				for (const [k, at] of Object.entries(sent)) if (sameAt(o[Number(k)], at)) delete o[Number(k)];
				overlay = o;
				const t = { ...tints };
				for (const [k, v] of Object.entries(sentT)) if (t[Number(k)] === v) delete t[Number(k)];
				tints = t;
			}
			if (d.home) adopt(d.home, true);
			if (r.status === 409) stale = true;
			toast('bad', msg);
			stage?.resync();
			return false;
		}
		toast('bad', 'Server wahala. Tap to retry.', () => void flush());
		return false;
	}
	let refreshT: ReturnType<typeof setTimeout> | undefined;
	/** reload the page and layout data (cash and cap in the HUD) once, however many saves asked for it */
	function refresh() {
		clearTimeout(refreshT);
		refreshT = setTimeout(() => void invalidateAll(), 60);
	}
	let partyTimer: ReturnType<typeof setTimeout> | undefined;
	function celebrate(text: string) {
		party = { id: Date.now(), text };
		buzz([20, 60, 20, 60, 40]);
		clearTimeout(partyTimer);
		partyTimer = setTimeout(() => (party = null), 4500);
	}
	let cheerTimer: ReturnType<typeof setTimeout> | undefined;
	/** what a purchase or a finish did, floating up over the room (Style, cap, weekly vibes) */
	function cheerFrom(style0: number, cap0: number, vibes0: number) {
		const lines: string[] = [];
		const ds = base.style.score - style0;
		const dc = baseFx.energyCap - cap0;
		const dv = Math.round((baseFx.weeklyVibes - vibes0) * 10) / 10;
		if (ds > 0) lines.push(`Style ▲${ds}`);
		if (dc > 0) lines.push(`cap ▲${dc}⚡`);
		if (dv > 0) lines.push(`▲${dv}✨ a week`);
		cheer = { id: Date.now(), lines: lines.length ? lines : ['Done ✓'], cap: dc > 0 };
		clearTimeout(cheerTimer);
		cheerTimer = setTimeout(() => (cheer = null), 2200);
	}
	/** a one-off action (sell, tidy), after the pending moves are saved */
	async function act(a: HomeAction): Promise<boolean> {
		if (base.readOnly) return false;
		if (!(await flush())) return false;
		busy = true;
		try {
			const r = await post(a);
			const ok = handle(r, {}, {});
			if (ok) refresh();
			return ok;
		} catch {
			toast('bad', 'No network. Try again.');
			return false;
		} finally {
			busy = false;
		}
	}
	async function sell(id: number) {
		const p = pieces.find((x) => x.id === id);
		if (!p) return;
		if (armed !== `sell:${id}`) {
			armed = `sell:${id}`;
			setTimeout(() => {
				if (armed === `sell:${id}`) armed = null;
			}, 4000);
			return;
		}
		armed = null;
		if (await act({ type: 'homeSell', id })) {
			if (selected === id) selected = null;
		}
	}
	async function tidyUp() {
		await act({ type: 'homeTidy' });
	}
	async function buyAll() {
		if (base.readOnly) return;
		if (buyWhy || busy) {
			if (buyWhy) toast('bad', buyWhy);
			return;
		}
		if (bigOrder && armed !== 'buy') {
			armed = 'buy';
			setTimeout(() => {
				if (armed === 'buy') armed = null;
			}, 4000);
			return;
		}
		armed = null;
		const buys: HomeOp[] = cart.map((g) => {
			const op: HomeOp = { op: 'buy', tmp: g.tmp, key: g.key };
			if (g.at) op.at = [...g.at] as At;
			if (g.tint !== undefined) op.tint = g.tint;
			return op;
		});
		const style0 = base.style.score, cap0 = baseFx.energyCap, vibes0 = baseFx.weeklyVibes;
		const ok = await flush(buys);
		if (ok) {
			cart = [];
			undoStack = undoStack.filter((s) => (s.k === 'move' || s.k === 'tint') && s.id > 0);
			redoStack = [];
			if (selected !== null && selected < 0) selected = null;
			buzz([10, 40, 10]);
			cheerFrom(style0, cap0, vibes0);
			refresh();
		}
	}

	// ------------------------------------------------------------------ finishes (Walls, Floor)
	const finishes = $derived(new Map(base.finishes.map((f) => [`${f.part}:${f.key}`, f])));
	const paints = $derived(base.finishes.filter((f) => f.part === 'paint' && !f.feature));
	const papers = $derived(base.finishes.filter((f) => f.part === 'paint' && f.feature));
	const floors = $derived(base.finishes.filter((f) => f.part === 'floor'));
	/** the finish ops the preview would apply, with their cost and the first lock */
	const finishPlan = $derived.by(() => {
		const ops: HomeOp[] = [];
		let cost = 0;
		let why: string | null = null;
		const add = (part: 'paint' | 'feature' | 'floor', key: string, wall?: Rot) => {
			const f = finishes.get(`${part === 'floor' ? 'floor' : 'paint'}:${key}`);
			const op: HomeOp = { op: 'finish', part, key };
			if (wall !== undefined) op.wall = wall;
			ops.push(op);
			if (!f) {
				why ??= 'Not sold here.';
				return;
			}
			why ??= f.why;
			if (f.price === null) why ??= 'Not sold in this country.';
			else cost += f.price;
		};
		if (preview.paint !== undefined && preview.paint !== base.room.paint) add('paint', preview.paint);
		if (preview.feature !== undefined) {
			const was = base.room.feature;
			const now = preview.feature;
			if (now && (!was || was.paint !== now.paint || was.wall !== now.wall)) add('feature', now.paint, now.wall);
			else if (!now && was) {
				// painting over it is free, but the server decides whether it is allowed (an abroad landlord may say no)
				ops.push({ op: 'finish', part: 'feature', key: base.room.paint });
				why ??= base.clearFeature;
			}
		}
		if (preview.floor !== undefined && preview.floor !== base.room.floor) add('floor', preview.floor);
		if (!why && base.blocked && cost > 0) why = base.blocked;
		if (!why && cost > base.cash) why = `Need ${money(cost - base.cash)} more.`;
		return { ops, cost, why };
	});
	function previewPaint(key: string) {
		preview = { ...preview, paint: key };
	}
	function previewFeature(key: string | null) {
		// a feature wall goes on a wall you can see from here
		if (key && !sideWalls.some((w) => w.side === featureWall)) featureWall = sideWalls[1].side;
		preview = { ...preview, feature: key ? { wall: featureWall, paint: key } : null };
	}
	/** the two walls this view shows (the other two are cut away), left then right on screen */
	const sideWalls = $derived.by(() => {
		const i = ((Math.round(yaw) % 4) + 4) % 4;
		const [cx, cz] = CAM_DIRS[i];
		const a = Math.atan2(cx, cz);
		const right: [number, number] = [Math.cos(a), -Math.sin(a)];
		const out = SIDE_N.map(([nx, nz], side) => ({ side: side as Rot, back: nx * cx + nz * cz < 0, x: nx * right[0] + nz * right[1] })).filter((w) => w.back);
		out.sort((p, q) => p.x - q.x);
		return out.map((w, k) => ({ side: w.side, label: k === 0 ? 'Left wall' : 'Right wall' }));
	});
	const featureSeen = $derived(sideWalls.some((w) => w.side === featureWall));
	/** turn the view so the feature wall is one of the two you can see */
	function showFeature() {
		for (const d of [1, -1, 2]) {
			const i = (((Math.round(yaw) + d) % 4) + 4) % 4;
			const [cx, cz] = CAM_DIRS[i];
			if (SIDE_N[featureWall][0] * cx + SIDE_N[featureWall][1] * cz < 0) {
				yaw = i;
				return;
			}
		}
	}
	function previewFloor(key: string) {
		preview = { ...preview, floor: key };
	}
	function revert() {
		preview = {};
	}
	async function applyFinish() {
		const plan = finishPlan;
		if (!plan.ops.length || busy || base.readOnly) return;
		if (plan.why) {
			toast('bad', plan.why);
			return;
		}
		const style0 = base.style.score, cap0 = baseFx.energyCap, vibes0 = baseFx.weeklyVibes;
		if (await flush(plan.ops)) {
			preview = {};
			cheerFrom(style0, cap0, vibes0);
			refresh();
		}
	}
	$effect(() => {
		const w = featureWall;
		untrack(() => {
			if (preview.feature) preview = { ...preview, feature: { ...preview.feature, wall: w } };
		});
	});

	// ------------------------------------------------------------------ tabs and modes
	function openTab(t: Tab | null) {
		if (t && base.readOnly) {
			toast('info', base.blocked ?? 'Nothing in the room can change now.');
			return;
		}
		if (t !== tab) {
			// leaving Walls or Floor without applying puts the room back
			if (tab === 'walls' || tab === 'floor') revert();
		}
		tab = t;
		if (t) {
			editing = true;
			if (coach < 0) startCoach();
		}
	}
	async function done() {
		revert();
		selected = null;
		tab = null;
		editing = false;
		info = null;
		await flush();
	}
	function onPick(id: number | null, _cell: [number, number] | null) {
		// the host's and landlord's props are used, never moved
		if (editing) select(id !== null && isFixedPieceId(id) ? null : id);
		else info = id;
	}
	function onTapCell(cell: [number, number]) {
		if (selected === null) return;
		const key = keyOf(selected);
		const at0 = atOf(selected);
		if (!key) return;
		const it = itemOf(key)!;
		const layer = layerOf(it);
		if (layer === 'window' || layer === 'utility') {
			say(layer === 'window' ? 'Drag it to a window.' : 'That one stays where it is installed.');
			return;
		}
		const r = (at0?.[2] ?? 0) as Rot;
		let at: At;
		if (layer === 'wall') at = [cell[0], cell[1], r];
		else {
			const [w, d] = footprint(it, r);
			at = [cell[0] - Math.floor((w - 1) / 2), cell[1] - Math.floor((d - 1) / 2), r];
		}
		if (layer === 'wall' && !canPlace(input, { id: selected, key }, at).ok) {
			// a wall piece goes on whichever wall that cell touches
			for (const rr of [0, 1, 2, 3] as Rot[]) {
				const t: At = [cell[0], cell[1], rr];
				if (canPlace(input, { id: selected, key }, t).ok) {
					at = t;
					break;
				}
			}
		}
		moveTo(selected, at);
	}
	function onDrop(id: number, at: At, res: PlaceResult) {
		if (!res.ok) return;
		moveTo(id, at, true);
		if (selected !== id) select(id);
	}

	/** arrow keys and the nudge pad move along the grid direction that looks closest on screen */
	function screenDirs(i: number) {
		const [cx, cz] = CAM_DIRS[((i % 4) + 4) % 4];
		const fx = -cx, fz = -cz;
		const rx = -fz, rz = fx;
		return GRID_DIRS.map(([dx, dz]) => ({ dx, dz, ang: (Math.atan2(dx * fx + dz * fz, dx * rx + dz * rz) * 180) / Math.PI }));
	}
	function dirFor(nominal: number): [number, number] {
		const ds = screenDirs(yaw);
		let best = ds[0];
		let bd = 999;
		for (const d of ds) {
			const diff = Math.abs((((d.ang - nominal) % 360) + 540) % 360 - 180);
			if (diff < bd) {
				bd = diff;
				best = d;
			}
		}
		return [best.dx, best.dz];
	}
	/** the pad's four buttons: up-left, up-right, down-left, down-right on screen */
	const pad = $derived([
		{ label: 'Nudge up-left', arrow: '↖', d: dirFor(135) },
		{ label: 'Nudge up-right', arrow: '↗', d: dirFor(45) },
		{ label: 'Nudge down-left', arrow: '↙', d: dirFor(-135) },
		{ label: 'Nudge down-right', arrow: '↘', d: dirFor(-45) }
	]);

	function onKey(e: KeyboardEvent) {
		if (e.defaultPrevented || e.altKey || isTyping(e)) return;
		// WALK MODE: WASD, the arrows, Q and E walk and turn you (WalkHud), not the designer's shortcuts
		if (devicePrefs.walk && !editing && /^(Key[WASDQE]|Arrow(Up|Down|Left|Right))$/.test(e.code) && !e.metaKey && !e.ctrlKey) return;
		const mod = e.metaKey || e.ctrlKey;
		const k = e.key;
		const take = () => {
			e.preventDefault();
			e.stopPropagation();
		};
		if (mod && (k === 'z' || k === 'Z')) {
			take();
			if (e.shiftKey) redo();
			else undo();
			return;
		}
		if (mod && (k === 'y' || k === 'Y')) {
			take();
			redo();
			return;
		}
		if (mod) return;
		const target = e.target as HTMLElement | null;
		const onButton = !!target?.closest?.('button, a, [role="button"]');
		switch (k) {
			case 'b':
			case 'B':
				take();
				openTab('shop');
				return;
			case 'd':
			case 'D':
				// D opens the designer from anywhere; here it is already open
				take();
				return;
			case 'q':
			case 'Q':
				take();
				yaw = (((Math.round(yaw) - 1) % 4) + 4) % 4;
				return;
			case 'e':
			case 'E':
				take();
				yaw = (((Math.round(yaw) + 1) % 4) + 4) % 4;
				return;
			case 'r':
			case 'R':
				if (selected === null) return;
				take();
				rotate(selected);
				return;
			case 'Delete':
			case 'Backspace':
				if (selected === null) return;
				take();
				if (e.shiftKey && selected > 0) void sell(selected);
				else boxIt(selected);
				return;
			case '[':
			case ']':
				take();
				if (base.readOnly) return;
				editing = true;
				cycle(k === ']' ? 1 : -1);
				return;
			case 'ArrowUp':
			case 'ArrowDown':
			case 'ArrowLeft':
			case 'ArrowRight': {
				if (selected === null) return;
				take();
				const d = dirFor(k === 'ArrowUp' ? 89 : k === 'ArrowRight' ? -1 : k === 'ArrowDown' ? -91 : 179);
				nudge(selected, d[0], d[1]);
				return;
			}
			case 'Escape':
				if (panel) {
					take();
					panel = null;
				} else if (selected !== null) {
					take();
					selected = null;
				} else if (tab) {
					take();
					openTab(null);
				} else if (editing || info !== null) {
					take();
					info = null;
					void done();
				}
				return;
			case 'Enter':
				if (onButton || !editing) return;
				take();
				void done();
				return;
		}
		if (tab === 'shop' && /^[1-9]$/.test(k)) {
			const cats = shopCats;
			const c = cats[Number(k) - 1];
			if (c) {
				take();
				cat = c.key;
			}
		}
	}

	// ------------------------------------------------------------------ shop list
	const fxLines = (it: HomeItem): string[] => {
		const f = (abroad && it.fxAbroad) || it.fx;
		const out: string[] = [];
		if (f.sleep) out.push(`+${f.sleep}⚡ cap`);
		if (f.vibes) out.push(`+${f.vibes}✨/wk`);
		if (f.belleSlow) out.push(`hunger −${pct(f.belleSlow)}%`);
		if (f.hs) out.push(`clean +${pct(f.hs)}%`);
		if (f.cook) out.push(`cook +${f.cook}`);
		if (f.cookFree) out.push('cooking costs no ⚡');
		if (f.bathe) out.push(`bath +${f.bathe}`);
		if (f.heating) out.push(`warmth ${pct(f.heating)}%`);
		if (f.study) out.push(`study +${pct(f.study)}%`);
		if (f.creator) out.push(`skits +${pct(f.creator)}%`);
		if (f.seats) out.push(`${f.seats} seat${f.seats > 1 ? 's' : ''}`);
		if (f.light) out.push('light');
		if (f.net) out.push('malaria −60%');
		if (f.noBill) out.push('no estimated bill');
		if (f.pressureSlow) out.push('calmer family');
		if (it.src && !abroad) out.push(`${it.src.W} W power`);
		if (it.W && !abroad && !it.self) out.push(`needs ${it.W} W`);
		if (it.style) out.push(`Style ${it.style > 0 ? '+' : '−'}${Math.abs(it.style)}`);
		return out;
	};
	const shopCats = $derived(CATS.filter((c) => base.catalogue.some((e) => itemOf(e.key)?.cat === c.key)));
	let fits = $state.raw<Record<string, boolean>>({});
	let fitsSig = '';
	const placeSig = $derived(JSON.stringify(input.pieces.map((p) => [p.id, p.at])));
	$effect(() => {
		if (!filters.fits || !mounted) return;
		const sig = `${placeSig}|${base.housing}`;
		if (sig === fitsSig) return;
		fitsSig = sig;
		const keys = base.catalogue.map((c) => c.key);
		const inp = untrack(() => input);
		const out: Record<string, boolean> = {};
		let i = 0;
		// suggestSpot is a few ms a key: work through the shop in slices so the page stays responsive
		const step = () => {
			if (fitsSig !== sig) return;
			const t0 = performance.now();
			while (i < keys.length && performance.now() - t0 < 12) {
				out[keys[i]] = !!suggestSpot(inp, keys[i]);
				i++;
			}
			fits = { ...out };
			if (i < keys.length) setTimeout(step, 0);
		};
		step();
	});
	/** what you can have now comes first: unlocked, fits and affordable; then unlocked but not now; the locked last */
	const reach = (c: (typeof base.catalogue)[number]) => (c.lock ? 2 : fits[c.key] === false || c.price > base.cash ? 1 : 0);
	const shown = $derived(
		base.catalogue
			.filter((c) => {
				const it = itemOf(c.key);
				if (!it) return false;
				if (cat !== 'all' && it.cat !== cat) return false;
				if (filters.here && !c.soldHere) return false;
				if (filters.afford && c.price > base.cash) return false;
				if (filters.fits && fits[c.key] === false) return false;
				return true;
			})
			.map((c, i) => ({ c, i, r: reach(c) }))
			.sort((a, b) => a.r - b.r || a.i - b.i)
			.map((x) => x.c)
	);

	// ------------------------------------------------------------------ misc UI state
	const selPiece = $derived(selected === null ? null : selected < 0 ? cart.find((g) => g.tmp === selected) ?? null : pieces.find((p) => p.id === selected) ?? null);
	const selItem = $derived(selPiece ? itemOf(selPiece.key) ?? null : null);
	const infoPiece = $derived(info === null ? null : isFixedPieceId(info) ? null : info < 0 ? cart.find((g) => g.tmp === info) ?? null : pieces.find((p) => p.id === info) ?? null);

	// ------------------------------------------------------------------ using the room (SIM-SPEC §3.2-3.5)
	/** names for the host's and landlord's props you can use */
	const FIXED_LABEL: Record<string, [string, string]> = {
		hostFoam: ["Host's foam", '🛏️'], hostSofa: ["Host's sofa", '🛋️'], hostTvStool: ["Host's TV", '📺'], recliner: ['Recliner', '🛋️'], bigTv: ['Big TV', '📺'],
		counterHob: ['Kitchen', '🍳'], counter: ['Kitchen', '🍳'], kitchenCounter: ['Kitchen counter', '🍳'], island: ['Kitchen island', '🍳'], kitchenIsland: ['Kitchen island', '🍳'],
		fittedKitchen: ['Kitchen', '🍳'], hostStove: ["Tunde's kerosene stove", '🔥'], sharedKitchen: ['Corridor kitchen', '🔥'], kitchenette: ['Kitchenette', '🍽️'],
		shower: ['Shower', '🚿'], tap: ['Tap', '🚰'], wigStand: ['Wig stand', '💇🏾‍♀️'], suitcase: ['Suitcase', '🧳']
	};
	const me = $derived(page.data.player as PlayerState | undefined);
	const capNow = $derived((page.data.view as { cap?: number } | undefined)?.cap ?? 100);
	/** the fixed props of this room you can use, by fixed id */
	const usableFixed = $derived(shapeOf(city, base.housing).fixed.map((f, i) => ({ id: fixedPieceId(i), key: f.key })).filter((f) => (PIECE_USES[f.key] ?? []).length > 0));
	const infoFixed = $derived(info !== null && isFixedPieceId(info) ? (usableFixed.find((f) => f.id === info) ?? null) : null);
	/** the piece the card is about: yours (placed) or a fixed prop */
	const useTarget = $derived.by(() => {
		if (info === null) return null;
		if (infoFixed) { const [name, emoji] = FIXED_LABEL[infoFixed.key] ?? [infoFixed.key, '🏠']; return { id: info, key: infoFixed.key, name, emoji, fixed: true }; }
		const pc = info > 0 ? pieces.find((p) => p.id === info && p.at) : null;
		const it = pc ? itemOf(pc.key) : null;
		return pc && it ? { id: pc.id, key: pc.key, name: it.name, emoji: it.emoji, fixed: false } : null;
	});
	/** the uses a piece offers here (study is a Nigerian thing; content is the creator's job) */
	const usesOf = (key: string): HomeUse[] => (PIECE_USES[key] ?? []).filter((u) => !(NG_ONLY_USES.includes(u) && abroad) && !(u === 'work' && me?.job !== 'creator'));
	const away = $derived(!!me && me.at !== 'home');
	// ---- update 3: real kitchens. What you cook on (room.ts cookerOf, the engine's own rule), or what to do without one
	const cooker = $derived(me ? cookerOf(me, base.policy, clock) : null);
	/** a burner of yours still in its box in this city: place it instead of buying another */
	const boxedStove = $derived(me ? (me.pieces ?? []).find((c) => c.city === me.city && !c.at && !!COOKERS[c.key]) ?? null : null);
	/** the kerosene stove's price here (Nigeria; null abroad or where the room cannot take one) */
	const stovePrice = $derived.by(() => {
		const it = itemOf('keroStove');
		if (!me || !it || abroad || base.rank < it.min) return null;
		return homePrice(it, city, cur);
	});
	const eatPick = $derived(me ? eatOut(me) : null);
	let noStove = $state(false);
	/** "Buy a kerosene stove": the shop, on its Kitchen tab */
	function shopStove() {
		noStove = false;
		info = null;
		cat = 'kitchen';
		openTab('shop');
	}
	/** "Eat out": the nearest place that sells food, on the map, where one tap goes there and eats */
	async function goEatOut() {
		noStove = false;
		info = null;
		if (eatPick) await goto(`/play?open=${eatPick.place}`);
	}
	/** "Place it": the box with your stove, in Mine */
	function placeStove() {
		noStove = false;
		info = null;
		openTab('mine');
	}
	const goHome = $derived.by(() => {
		if (!me || !away) return null;
		try {
			const q = quoteTrips(me, 'home', clock).find((x) => x.best) ?? quoteTrips(me, 'home', clock).find((x) => x.ok);
			return q ? `${q.emoji} ${q.fare ? fmtMoney(q.fare, q.cur) : 'free'}` : null;
		} catch {
			return null;
		}
	});
	const minsLeft = (until: number) => { const ms = Math.max(0, until - clock); return ms >= 3_600_000 ? `${Math.floor(ms / 3_600_000)} h ${Math.ceil((ms % 3_600_000) / 60_000)} min` : `${Math.max(1, Math.ceil(ms / 60_000))} min`; };
	/** what a use does (the button's second line) */
	function useFx(u: HomeUse): string {
		const p = me;
		if (!p) return '';
		switch (u) {
			case 'sleep': return `+${Math.max(0, Math.min(Math.round(capNow * REST.share), Math.floor(capNow - p.energy)))}⚡`;
			case 'cook': case 'eat': {
				const f = ABROAD_FOOD[city]?.cook;
				if (!f) return '';
				const fee = cooker?.fee ?? 0;
				return `+${f.belle}🍲 · ${f.price ? fmtMoney(f.price, cur) : 'free'}${fee ? ` + ${fmtMoney(fee, 'NGN')} kerosene` : ''}`;
			}
			case 'bathe': { const l = ABROAD_LEISURE[city]?.bathe; return l ? `${l.hygiene ? `+${l.hygiene}🧼` : ''}${l.vibes ? ` +${l.vibes}✨` : ''}` : ''; }
			case 'call': { const l = ABROAD_LEISURE[city]?.call; return l ? `+${l.vibes}✨ −${Math.abs(l.pressure ?? 0)}📞` : ''; }
			case 'study': return `${fmtMoney(STUDY.price, 'NGN')} · −${STUDY.energy}⚡`;
			case 'work': return 'A shift of content';
			case 'dress': return 'Your look';
			default: {
				const fx = HOME_USE_FX[u as keyof typeof HOME_USE_FX];
				if (!fx) return '';
				return [fx.vibes ? `+${fx.vibes}✨` : '', fx.energy ? `${fx.energy > 0 ? '+' : '−'}${Math.abs(fx.energy)}⚡` : '', fx.pressure ? `−${-fx.pressure}📞` : '', u === 'refuel' ? 'fuel to Saturday' : ''].filter(Boolean).join(' ');
			}
		}
	}
	/** why a use cannot run now (the same numbers the engine checks), or null */
	function whyNot(u: HomeUse, target: { id: number; key: string; fixed: boolean }): string | null {
		const p = me;
		if (!p) return null;
		if (p.phase === 'done') return 'Your run is over.';
		if (p.detainedUntil !== null && clock < p.detainedUntil) return 'You are in a cell.';
		if (p.vacationUntil !== null && clock < p.vacationUntil) return 'You are away for December.';
		const cd = (k: string) => p.cooldowns[k] ?? 0;
		switch (u) {
			case 'sleep':
				if (p.shift) return 'You are on shift.';
				if (cd('rest') > clock) return `Next nap in ${minsLeft(cd('rest'))}.`;
				if (p.energy >= capNow - 1) return 'You are not tired.';
				if (p.belle < TIME.hungryBelow) return 'Too hungry to sleep. Eat first.';
				return null;
			case 'cook':
			case 'eat': {
				const f = ABROAD_FOOD[city]?.cook;
				if (!cooker) return 'No stove.';
				const need = (f?.price ?? 0) + cooker.fee;
				if (f && p.cash < need) return `Need ${fmtMoney(need, cur)} cash.`;
				if ((POWERED[target.key] ?? []).includes(u) && !piecePowered(p, target, base.policy, clock)) return 'NEPA took light.';
				return null;
			}
			case 'bathe':
			case 'call': {
				const l = ABROAD_LEISURE[city]?.[u === 'bathe' ? 'bathe' : 'call'];
				if (l?.cooldownMs && cd(u) > clock) return `Again in ${minsLeft(cd(u))}.`;
				if (l?.price && p.cash < l.price) return `Need ${fmtMoney(l.price, cur)} cash.`;
				return null;
			}
			case 'study':
				if (p.cash < STUDY.price) return `Need ${fmtMoney(STUDY.price, 'NGN')} cash.`;
				if (p.energy < STUDY.energy) return 'Too tired to study.';
				return null;
			case 'work': {
				if (p.shift) return null;
				const j = NG_JOBS.creator;
				if (j && p.energy < j.energy) return 'Too tired to film.';
				return null;
			}
			case 'dress':
				return null;
			case 'refuel': {
				const room = p.rooms?.[p.city];
				if (abroad || !room || !fuelNeeded(p, base.policy) || genOn(room, clock)) return 'Tank is full till Saturday.';
				return null;
			}
			default: {
				const fx = HOME_USE_FX[u as keyof typeof HOME_USE_FX];
				if (!fx) return null;
				if ((POWERED[target.key] ?? []).includes(u) && !piecePowered(p, target, base.policy, clock)) return 'NEPA took light.';
				if (fx.cooldown && cd(fx.cooldown) > clock) return `Again in ${minsLeft(cd(fx.cooldown))}.`;
				if (fx.energy < 0 && p.energy < -fx.energy) return 'Too tired.';
				return null;
			}
		}
	}
	/** the best piece for a quick-bar use (the best bed by sleep; else the first that offers it); null: the floor */
	function bestPiece(u: HomeUse): { id: number; key: string; fixed: boolean } | null {
		if (u === 'cook') return cooker ? { id: cooker.id, key: cooker.key, fixed: cooker.fixed } : null;
		let best: { id: number; key: string; fixed: boolean } | null = null, score = -Infinity;
		for (const pc of placed) if (usesOf(pc.key).includes(u)) { const sc = u === 'sleep' ? (itemOf(pc.key)?.fx.sleep ?? 1) : 1; if (sc > score) { score = sc; best = { id: pc.id, key: pc.key, fixed: false }; } }
		// the host's foam is a real bed (SIM-SPEC §3.7: squatters sleep on it, not on the mat); the host's sofa beats the mat too
		for (const f of usableFixed) if (usesOf(f.key).includes(u)) { const sc = u === 'sleep' ? (f.key === 'hostFoam' ? (itemOf('foam66')?.fx.sleep ?? 7) : f.key === 'hostSofa' ? 1.5 : 1) : 0.5; if (sc > score) { score = sc; best = { id: f.id, key: f.key, fixed: true }; } }
		return best;
	}
	const QUICK: HomeUse[] = ['sleep', 'cook', 'bathe', 'call'];
	let using = $state(false);
	let listOpen = $state(false);
	/**
	 * Posts a home use through ?/act (go=auto when you are out). The answer is held: `land()` applies it
	 * (the toast, the HUD) and the stage calls it when the avatar is seen done (G: the sleep's toast comes
	 * as you wake, not while you walk to the bed). A refusal lands at once. `gain` is the energy the
	 * answer gives (from its "+33⚡"), for the sleep clock.
	 */
	async function postUse(u: HomeUse, target: { id: number; key: string } | null): Promise<{ ok: boolean; gain?: number; land?: () => Promise<void> }> {
		const spec = HOME_USE[u];
		if (!spec.act) return { ok: true };
		const fd = new FormData();
		fd.set('type', spec.act.type);
		for (const [k, v] of Object.entries(spec.act.params ?? {})) fd.set(k, v);
		if (spec.act.type === 'useHome' && target) fd.set('piece', String(target.id));
		if (away) fd.set('go', 'auto');
		if (me?.at) fd.set('at', me.at);
		try {
			const res = await fetch('/play/home?/act', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true' } });
			const result = deserialize(await res.text());
			if (result.type === 'success' || result.type === 'failure') {
				const ok = result.type === 'success';
				const logs = ((result.data ?? {}) as { logs?: { text: string }[] }).logs ?? [];
				const gain = Number(logs.map((l) => l.text).join(' ').match(/\+(\d+)\s*⚡/)?.[1] ?? 0);
				let landed: Promise<void> | null = null;
				const land = () => (landed ??= (async () => { await applyAction(result); await invalidateAll(); })());
				if (!ok) await land();
				return { ok, gain, land };
			}
			toast('bad', `Server wahala (${res.status}). Tap to retry.`);
			return { ok: false };
		} catch {
			toast('bad', 'No network. Tap to retry.');
			return { ok: false };
		}
	}
	/** a use: the avatar walks over and does it while the action posts (SIM-SPEC §3.2) */
	async function doUse(u: HomeUse, target: { id: number; key: string; fixed: boolean } | null) {
		if (using) return;
		using = true;
		info = null;
		listOpen = false;
		// SOUND: cooking: the pot on the stove and the frying (abroad: the kettle's click and its boil) while you cook
		const cooking = u === 'cook';
		if (cooking) {
			const ng = isNgCity(city);
			sfx(ng ? 'pot_clang' : 'kettle_click', { delay: 0.6 });
			bed('cook', ng ? 'amb_sizzle' : 'amb_kettle');
		}
		try {
			let sent: Awaited<ReturnType<typeof postUse>> | null = null;
			const post = async () => (sent = await postUse(u, target));
			const ok = await (stage?.useSeq({ use: u, piece: target?.id ?? null, post, away }) ?? post().then((r) => r.ok));
			// the stage lands the answer when the avatar is done; this makes sure it always does
			await (sent as Awaited<ReturnType<typeof postUse>> | null)?.land?.();
			if (ok && u === 'dress') await goto('/play/me#look');
		} finally {
			using = false;
			if (cooking) bed('cook', null);
		}
	}
	/**
	 * WALK MODE (owner, 14 Oct): the big button for what you stand by: the piece's first use you can do now (the same
	 * doUse as its card and the quick bar: same action, same price), "…" opens its card; by the main door, Go outside
	 */
	function walkActFor(near: number | 'door' | null): WalkAction | null {
		if (near === 'door') return { key: 'door', emoji: '🚪', label: 'Go outside', sub: 'Back to the city', run: () => void goto('/play') };
		if (near === null) return null;
		const fx = usableFixed.find((f) => f.id === near);
		const pc = fx ? null : placed.find((p) => p.id === near);
		const key = fx?.key ?? pc?.key;
		if (!key) return null;
		const name = fx ? (FIXED_LABEL[fx.key]?.[0] ?? fx.key) : (itemOf(key)?.name ?? key);
		const target = { id: near, key, fixed: !!fx };
		// cooking with no stove is the quick bar's own card
		const uses = usesOf(key).filter((u) => !((u === 'cook' || u === 'eat') && me && !cooker));
		if (!uses.length) return null;
		const u = uses.find((x) => !whyNot(x, target)) ?? uses[0];
		const why = whyNot(u, target);
		return {
			key: `piece:${near}`,
			emoji: HOME_USE[u].emoji,
			label: away && HOME_USE[u].act ? `Go home first · ${HOME_USE[u].label}` : HOME_USE[u].label,
			sub: why ?? `${name} · ${useFx(u)}`,
			disabled: !!why || using,
			run: () => void doUse(u, target),
			more: () => (info = near)
		};
	}
	/** the creator's Clock out: the shift card asks the confirm tap itself (WORK-SPEC §7.2) */
	async function clockOutDirect() {
		using = true;
		try {
			const fd = new FormData();
			fd.set('type', 'clockOut');
			const res = await fetch('/play/home?/act', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true' } });
			const result = deserialize(await res.text());
			if (result.type === 'success' || result.type === 'failure') { await applyAction(result); await invalidateAll(); }
		} catch {
			toast('bad', 'No network. Tap to retry.');
		} finally {
			using = false;
		}
	}
	/** List mode's "Use": leave designing, open the piece's card */
	async function useFromList(id: number) {
		await done();
		info = id;
	}
	// the creator's shift plays in the room: the avatar talks to the ring light until it ends
	let creatorShift = $state(false);
	/** the creator's card, chip and panel (WORK-SPEC §7.7); the room's routine speaks through its live region */
	let workOverlay = $state<WorkOverlay | null>(null);
	$effect(() => {
		const p = me;
		const on = !!p?.shift && p.job === 'creator' && !editing && p.at === 'home';
		if (on && !creatorShift && stage) {
			creatorShift = true;
			const rl = placed.find((x) => x.key === 'ringLight');
			untrack(() => void stage?.useSeq({ use: 'work', piece: rl?.id ?? null, post: async () => ({ ok: true }) }));
		} else if (!on && creatorShift) {
			creatorShift = false;
			untrack(() => stage?.skipSeq());
		}
	});
	const hints = $derived(panel === 'style' ? roomHints(styleInput(true, room, pieces)) : []);
	const readout = (at: At | null, key: string) => {
		if (!at) return 'in a box';
		const l = layerOf(itemOf(key)!);
		if (l === 'window') return `window ${at[0] + 1}`;
		if (l === 'utility') return 'installed';
		if (l === 'wall') return `x ${at[0]} · z ${at[1]} · ${WALLS[at[2]].toLowerCase()}`;
		return `x ${at[0]} · z ${at[1]} · ${at[2] * 90}°`;
	};
	const sellOf = (id: number) => base.pieces.find((p) => p.id === id)?.sell ?? 0;
	const powerLine = (id: number) => draftPower.loads.find((l) => l.id === id)?.line ?? null;
	const tintsOf = (key: string) => itemOf(key)?.tints ?? [];
	/** what a swatch costs: the saved finish is "Current" (no lock: nothing to apply), owned ones are free */
	const finishLabel = (f: FinishEntry, part: 'paint' | 'feature' | 'floor') => {
		const cur = part === 'floor' ? base.room.floor : part === 'feature' ? base.room.feature?.paint : base.room.paint;
		if (cur === f.key) return 'Current';
		if (f.lock) return `🔒 ${f.lock}`;
		if (f.owned) return 'Owned';
		return f.price === null ? '—' : money(f.price);
	};
	const swatch = (c: string) => (c.startsWith('fabric:') ? `repeating-linear-gradient(45deg, #e0782b 0 6px, #2f4b8a 6px 12px)` : c);

	function startCoach() {
		try {
			if (localStorage.getItem('japa:coach:home') === 'done') return;
		} catch {
			return;
		}
		coach = 0;
	}
	function nextCoach() {
		coach++;
		if (coach >= COACH.length) {
			coach = -2;
			try {
				localStorage.setItem('japa:coach:home', 'done');
			} catch {
				/* private mode */
			}
		}
	}

	/** the visit link printed in the share picture's bottom margin, so a forwarded picture still leads somewhere */
	async function stampLink(blob: Blob, text: string): Promise<Blob> {
		try {
			const bmp = await createImageBitmap(blob);
			const c = document.createElement('canvas');
			c.width = bmp.width;
			c.height = bmp.height;
			const g = c.getContext('2d');
			if (!g) return blob;
			g.drawImage(bmp, 0, 0);
			bmp.close();
			const k = c.width / 1080;
			g.font = `600 ${Math.round(28 * k)}px 'Plus Jakarta Sans', system-ui, sans-serif`;
			g.fillStyle = 'rgba(248, 250, 252, 0.62)';
			g.fillText(text, 40 * k, c.height - 36 * k);
			return await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? blob), 'image/jpeg', 0.92));
		} catch {
			return blob;
		}
	}
	async function share() {
		try {
			const link = `${location.origin}/u/${encodeURIComponent(base.handle)}/home`;
			const raw = await shareImage(draftView, { flag: FLAG[city], housing: base.housingName, style: draftStyle.score });
			const blob = await stampLink(raw, link.replace(/^https?:\/\//, ''));
			const file = new File([blob], `japa-room-${base.handle}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, { type: blob.type });
			const text = `My ${base.housingName} on Japa. Style ${draftStyle.score}. Come and look: ${link}`;
			if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
			else {
				const a = document.createElement('a');
				a.href = URL.createObjectURL(blob);
				a.download = file.name;
				a.click();
				setTimeout(() => URL.revokeObjectURL(a.href), 4000);
			}
		} catch (e) {
			if ((e as Error)?.name !== 'AbortError') toast('bad', 'Could not draw the picture on this phone.');
		}
	}

	function onFallback(why: 'lost' | 'unsupported' | null) {
		fallback = why;
		if (why && !base.readOnly) {
			editing = true;
			tab = 'list';
		}
	}
	// the run ended or the December holiday started while the page was open: look, don't touch
	$effect(() => {
		if (!base.readOnly) return;
		untrack(() => {
			editing = false;
			tab = null;
			selected = null;
		});
	});
	// a phone gives the designer the whole screen while you edit: the HUD and the tab bar step aside
	// (cash and energy ride in the chips), and toasts sit just above the dock instead of on the header
	$effect(() => {
		const b = document.body;
		b.classList.add('home-editor');
		return () => b.classList.remove('home-editor', 'home-edit');
	});
	$effect(() => {
		document.body.classList.toggle('home-edit', editing);
	});
	// the dock's top, for the toasts: it moves when the dock resizes or the editor goes full screen (editing)
	$effect(() => {
		const el = dockEl;
		void editing;
		if (!el) return;
		const root = document.documentElement;
		let raf = 0;
		const set = () => {
			cancelAnimationFrame(raf);
			raf = requestAnimationFrame(() => root.style.setProperty('--home-dock', `${Math.max(0, Math.round(window.innerHeight - el.getBoundingClientRect().top))}px`));
		};
		const ro = new ResizeObserver(set);
		ro.observe(el);
		window.addEventListener('resize', set);
		set();
		return () => {
			cancelAnimationFrame(raf);
			ro.disconnect();
			window.removeEventListener('resize', set);
		};
	});
	$effect(() => () => document.documentElement.style.removeProperty('--home-dock'));
	/** "54/75" from the layout's player (the HUD's numbers), for the phone's edit chips */
	const hudLine = $derived.by(() => {
		const pl = page.data.player as { energy?: number } | undefined;
		const cap = (page.data.view as { cap?: number } | undefined)?.cap;
		return pl && typeof pl.energy === 'number' && typeof cap === 'number' ? `${Math.floor(pl.energy)}/${cap}` : null;
	});

	beforeNavigate(() => {
		// leaving the page: save what is pending without waiting
		if (pendingOps().length) void flush([], true);
	});
	onMount(() => {
		mounted = true;
		restoreCart();
		installSound();
		sfx('door_open');
		// after the layout's toast list has mounted (children mount first)
		const noteTimer = setTimeout(() => {
			for (const l of notes) toast(l.kind, l.text);
		}, 300);
		const tick = setInterval(() => (clock = Date.now()), 60_000);
		window.addEventListener('keydown', onKey, true);
		const hide = () => {
			const ops = pendingOps();
			if (!ops.length) return;
			const fd = new FormData();
			fd.set('json', JSON.stringify({ type: 'homeEdit', rev: base.room.rev, ops: ops.slice(0, HOME.ops.maxOps) }));
			try {
				void fetch('/play/home?/home', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true' }, keepalive: true });
			} catch {
				/* the page is going away */
			}
		};
		window.addEventListener('pagehide', hide);
		if (tab) startCoach();
		return () => {
			clearTimeout(noteTimer);
			clearInterval(tick);
			clearTimeout(timer);
			window.removeEventListener('keydown', onKey, true);
			window.removeEventListener('pagehide', hide);
			sfx('door_close');
			homeSound(null);
			bed('cook', null);
		};
	});

	const tabCount = (t: Tab) => (t === 'mine' ? pieces.length : 0);

	// 3D icons for the catalogue cards, drawn when a card scrolls into view
	let iconUrl = $state<Record<string, string>>({});
	let noIcons = false;
	function icon(node: HTMLElement, key: string) {
		if (noIcons || iconUrl[key]) return;
		// under automation (software WebGL) an icon each would stall the page; the emoji does the job
		if (!stillsOn()) {
			noIcons = true;
			return;
		}
		const io = new IntersectionObserver((es) => {
			if (!es.some((e) => e.isIntersecting)) return;
			io.disconnect();
			whenIdle(() =>
				pieceIcon(key)
					.then((u) => (iconUrl = { ...iconUrl, [key]: u }))
					.catch(() => {
						// no WebGL for stills on this device: emoji from now on
						if (!Object.keys(iconUrl).length) noIcons = true;
					})
			);
		}, { rootMargin: '120px' });
		io.observe(node);
		return { destroy: () => io.disconnect() };
	}
</script>

<div
	class="editor"
	class:editing
	class:fallback={!!fallback}
	data-readonly={base.readOnly}
	data-city={city}
	data-rank={base.rank}
	data-rev={base.room.rev}
	data-cash={base.cash}
	data-saved={saved && pendingCount === 0 && !busy}
	data-pending={pendingCount}
	data-tab={tab ?? ''}
	data-editing={editing}
	data-flavour-clean={!!room.flavourClean}
	data-style={draftStyle.score}
	data-mounted={mounted}
>
	<header class="top">
		<a class="back" href="/play" aria-label="Back to the city">←</a>
		<div class="title grow">
			<b>{base.housingName}</b>
		</div>
		{#if tenure === 'owned'}
			<span class="tenure owned" data-tenure-chip="owned" title="Your house. Your finishes stay when you move out and back.">OWNED</span>
		{:else if tenure === 'rented'}
			<a class="tenure rented" data-tenure-chip="rented" href="/play/houses?tab=rent#family" title="Rented. Finishes reset when you leave. Buy the place?">RENTED</a>
		{/if}
		<button type="button" class="stylechip" class:pulse={!!cheer} data-style-chip aria-expanded={panel === 'style'} title="Style: how good your room looks · tap for tips" aria-label="Style {draftStyle.score} of 100: how good your room looks. Tap for tips" onclick={() => (panel = panel === 'style' ? null : 'style')}>
			Style {draftStyle.score}{#if styleDelta}<span class="d {styleDelta > 0 ? 'up' : 'down'}">{styleDelta > 0 ? '▲' : '▼'}{Math.abs(styleDelta)}</span>{/if} ▸
		</button>
		<RadioButton tone="light" />
		<button type="button" class="icon" aria-label="Share a picture of your room" title="Snap and share" onclick={share}>📸</button>
	</header>

	<div class="chips" role="list" aria-label="What your room does for you">
		<!-- on a phone the HUD steps aside while you design: your cash and energy ride here -->
		<span class="chip stat cashchip money" role="listitem" data-chip="cash">{money(base.cash)}</span>
		{#if hudLine}<span class="chip stat cashchip" role="listitem" data-chip="energy" title="Energy">⚡{hudLine}</span>{/if}
		{#each chips as c (c.key)}
			<span class="chip stat {c.tone ?? ''}" class:pulse={!!cheer?.cap && c.key === 'cap'} role="listitem" data-chip={c.key} data-value={c.value} data-delta={c.delta} title={c.title}>
				{c.key === 'cap' ? `cap ${c.value}` : c.key === 'vibes' ? `${c.value}/wk` : `${c.label} ${c.value}`.trim()}{#if c.delta}<span class="d {c.delta > 0 ? 'up' : 'down'}">{c.delta > 0 ? '▲' : '▼'}{Math.abs(c.delta)}</span>{:else if c.mark}<span class="d up">{c.mark}</span>{/if}
			</span>
		{/each}
	</div>

	{#if panel === 'style'}
		<div class="pop card" role="dialog" aria-label="Style breakdown">
			<div class="row between"><h3>Style {draftStyle.score} / 100</h3><button type="button" class="btn sm ghost" onclick={() => (panel = null)} aria-label="Close">✕</button></div>
			<p class="small" data-style-what>Style is how good your room looks: paint, floor, the things in it and how they go together. Every 20 Style adds +1✨ a week, and it puts your room on the Rooms board.</p>
			<ul class="parts">
				{#each draftStyle.parts as part, i (i)}<li><span>{part.label}</span><b class={part.delta >= 0 ? 'good' : 'bad'}>{part.delta >= 0 ? '+' : ''}{part.delta}</b></li>{/each}
			</ul>
			<p class="tiny muted">{Math.max(0, Math.round(draftStyle.raw))} points of the {draftStyle.par} a room this size needs for 100.</p>
			{#if hints.length}
				<p class="tiny muted">Try next</p>
				<ul class="hints">{#each hints as h, i (i)}<li data-hint>{h.text}</li>{/each}</ul>
			{/if}
		</div>
	{/if}

	<div class="stagebox">
		<RoomStage
			bind:this={stage}
			work={creatorShift && me?.shift ? { phase: me.phase, city: me.city, job: me.shift.job, handle: me.handle ?? '', startedAt: me.shift.startedAt, endsAt: me.shift.endsAt, lvl: me.shift.lvl ?? me.jobLevel ?? 1, hot: !!me.shift.hot, skew: ((page.data as { view?: { now?: number } }).view?.now ?? Date.now()) - Date.now() } : null}
			onsay={(text, kind, id) => workOverlay?.say(text, kind, id)}
			view={draftView}
			ghosts={live}
			mode={editing ? 'edit' : 'view'}
			owner={!editing}
			living={true}
			hold={info !== null || panel !== null || listOpen || noStove || using}
			{selected}
			bind:yaw
			winter={isWinter(clock, city)}
			coat={me ? hasWinterCover(me) : true}
			policy={base.policy}
			onpick={onPick}
			ondrop={onDrop}
			ontapcell={onTapCell}
			onlongpress={(id) => {
				if (base.readOnly) return;
				editing = true;
				select(id);
				buzz(10);
			}}
			onfallback={onFallback}
			onstatus={(s) => {
				status = s;
				homeSound(s);
			}}
			walkable={!editing}
			walkAct={walkActFor}
			walkClearR={72}
		/>
		{#if fallback}
			<div class="off3d" role="status">
				<p><b>3D is off on this device.</b></p>
				<p class="small">List mode still works: everything is in the List tab.</p>
			</div>
		{/if}
		<div class="corner tr">
			{#if editing}
				<button type="button" class="fab" onclick={undo} disabled={!undoStack.length} aria-label="Undo" title="Undo (Ctrl+Z)">↶</button>
				<button type="button" class="fab" onclick={redo} disabled={!redoStack.length} aria-label="Redo" title="Redo (Shift+Ctrl+Z)">↷</button>
				<button type="button" class="fab done" onclick={done} data-done>Done</button>
			{:else if !base.readOnly}
				<button type="button" class="fab edit" onclick={() => openTab('mine')} aria-label="Edit your room">✏️ Edit</button>
			{/if}
		</div>
		<button type="button" class="corner bl checklist" class:full={base.checklist.complete} onclick={() => (panel = panel === 'checklist' ? null : 'checklist')} aria-expanded={panel === 'checklist'} data-checklist={base.checklist.done}>
			✓ {base.checklist.done}/{base.checklist.steps.length}
		</button>
		{#if panel === 'checklist'}
			<div class="pop card check" role="dialog" aria-label="First room checklist">
				<div class="row between"><h3>First room</h3><button type="button" class="btn sm ghost" onclick={() => (panel = null)} aria-label="Close">✕</button></div>
				<ol>
					{#each base.checklist.steps as s (s.key)}<li class:done={s.done}>{s.done ? '✓' : '○'} {s.label}</li>{/each}
				</ol>
				<p class="tiny muted">{base.checklist.rewarded ? 'Done. The +10✨ is yours.' : 'All five pays +10✨ once.'}</p>
			</div>
		{/if}
		{#if bubble}
			{#key bubble.id}<p class="bubble" role="status" data-bubble>{bubble.text}</p>{/key}
		{/if}
		{#if cheer}
			{#key cheer.id}<div class="cheer" aria-hidden="true" data-cheer>{#each cheer.lines as l, i (i)}<span>{l}</span>{/each}</div>{/key}
		{/if}
		{#if party}
			{#key party.id}
				<div class="party" role="status" data-celebrate>
					<b>🎉 Your first room is done</b>
					<span>{party.text}</span>
				</div>
			{/key}
		{/if}
		{#if coach >= 0 && editing}
			<div class="coach" role="status">
				<p class="small"><span class="tiny muted">{coach + 1}/{COACH.length}</span> {COACH[coach]}</p>
				<button type="button" class="btn sm" onclick={nextCoach}>{coach < COACH.length - 1 ? 'Next' : 'Got it'}</button>
			</div>
		{/if}
		{#if !editing && useTarget}
			{@const it = itemOf(useTarget.key)}
			{@const shop = useTarget.fixed ? null : catalogue.get(useTarget.key)}
			{@const uses = usesOf(useTarget.key)}
			<div class="info card" role="dialog" aria-label={useTarget.name} data-info={useTarget.key} data-use-card>
				<div class="row between">
					<p><b>{useTarget.emoji} {useTarget.name}</b>{#if useTarget.fixed}<span class="tiny muted"> · comes with the room</span>{/if}</p>
					<button type="button" class="btn sm ghost" aria-label="Close" onclick={() => (info = null)}>✕</button>
				</div>
				{#if uses.length}
					<div class="uses" role="group" aria-label="Use it">
						{#each uses as u (u)}
							{@const why = whyNot(u, useTarget)}
							{#if (u === 'cook' || u === 'eat') && me && !cooker}
								{@render stoveless(u)}
							{:else}
								<button type="button" class="btn usebtn" class:primary={!why} disabled={!!why || using} data-use={u} title={why ?? ''} onclick={() => doUse(u, useTarget)}>
									<span class="ul">{HOME_USE[u].emoji} {away && HOME_USE[u].act ? `Go home first · ${goHome ?? ''}` : HOME_USE[u].label}</span>
									<span class="us">{why ?? (away && HOME_USE[u].act ? HOME_USE[u].label : u === 'cook' && cooker?.fee ? `${cooker.name} · ${useFx(u)}` : useFx(u))}</span>
								</button>
							{/if}
						{/each}
					</div>
				{:else if !useTarget.fixed}
					<p class="tiny muted">Decoration. It makes the room yours.</p>
				{/if}
				{#if it && fxLines(it).length}<p class="tiny">{fxLines(it).join(' · ')}</p>{/if}
				{#if info !== null && !useTarget.fixed && powerLine(info)}<p class="tiny muted">{powerLine(info)}</p>{/if}
				{#if shop?.where}<p class="tiny muted" data-sold>Sold at {shop.where}{#if shop.placeId} · <a href="/play?open={shop.placeId}" data-go-shop>Go there</a>{/if}</p>{/if}
				{#if !base.readOnly && !useTarget.fixed}<button type="button" class="btn sm" onclick={() => { const id = info; info = null; select(id); }}>Move it</button>{/if}
			</div>
		{:else if !editing && infoPiece}
			{@const it = itemOf(infoPiece.key)}
			{@const shop = catalogue.get(infoPiece.key)}
			{#if it}
				<div class="info card" role="status" data-info={infoPiece.key}>
					<div class="row between">
						<p><b>{it.emoji} {it.name}</b></p>
						<button type="button" class="btn sm ghost" aria-label="Close" onclick={() => (info = null)}>✕</button>
					</div>
					{#if fxLines(it).length}<p class="tiny">{fxLines(it).join(' · ')}</p>{/if}
					{#if info !== null && powerLine(info)}<p class="tiny muted">{powerLine(info)}</p>{/if}
					{#if shop?.where}<p class="tiny muted" data-sold>Sold at {shop.where}{#if shop.placeId} · <a href="/play?open={shop.placeId}" data-go-shop>Go there</a>{/if}</p>{/if}
					{#if !base.readOnly}<button type="button" class="btn sm" onclick={() => { const id = info; info = null; select(id); }}>Move it</button>{/if}
				</div>
			{/if}
		{/if}
		<!-- the creator's shift (WORK-SPEC §7.7): the same card, chip and panel as a venue; the chip hides while you edit -->
		{#if me && me.job === 'creator' && (creatorShift || me.lastShift)}
			<WorkOverlay
				bind:this={workOverlay}
				player={me}
				serverNow={(page.data as { view?: { now?: number } }).view?.now ?? Date.now()}
				active={creatorShift && !!me.shift}
				hook={() => stage?.routineHook?.() ?? null}
				hideChip={editing}
				busy={using}
				layout={{ cardTop: '10px', chipBottom: '12px', chipBottomWide: '12px', side: '66px', panelFixed: true }}
				onclockout={() => clockOutDirect()}
			/>
		{/if}
		{#if !editing && !useTarget && !fallback}
			<!-- the quick bar (SIM-SPEC §3.1): the best piece for each, or the floor of your corner -->
			<div class="quickbar" role="toolbar" aria-label="Quick actions" data-quickbar>
				{#each QUICK as u (u)}
					{@const tgt = bestPiece(u)}
					{#if u === 'cook' && me && !cooker}
						<button type="button" class="qb nostove" disabled={using} title={stovePrice !== null ? `No stove · Buy a kerosene stove ${fmtMoney(stovePrice, cur)}, or eat out` : 'No stove · Eat out'} aria-label="Cook: no stove. {boxedStove ? 'Place your stove, ' : stovePrice !== null ? `Buy a kerosene stove ${fmtMoney(stovePrice, cur)}, ` : ''}or eat out" aria-expanded={noStove} data-quick="cook" data-no-stove onclick={() => (noStove = !noStove)}><span class="qi" aria-hidden="true">🍳</span>No stove</button>
					{:else}
					{@const why = tgt ? whyNot(u, tgt) : u === 'sleep' ? whyNot(u, { id: 0, key: 'floor', fixed: false }) : null}
					<button type="button" class="qb" disabled={using || !!why} title={why ?? (away ? `Go home first · ${goHome ?? ''}` : u === 'cook' && cooker ? `${cooker.name} · ${useFx(u)}` : useFx(u))} aria-label="{HOME_USE[u].label}{why ? `: ${why}` : away ? ', go home first' : u === 'cook' && cooker?.fee ? `: ${cooker.name}, ${useFx(u)}` : ''}" data-quick={u} onclick={() => doUse(u, tgt)}><span class="qi" aria-hidden="true">{HOME_USE[u].emoji}</span>{u === 'call' ? 'Call' : HOME_USE[u].label}</button>
					{/if}
				{/each}
				<button type="button" class="qb" aria-label="Things in your room" aria-expanded={listOpen} onclick={() => (listOpen = !listOpen)} data-quick="list"><span class="qi" aria-hidden="true">☰</span>Things</button>
			</div>
			{#if noStove && !cooker}
				<div class="info card nostovecard" role="dialog" aria-label="No stove" data-no-stove-card>
					<div class="row between">
						<p><b>🍳 No stove here</b></p>
						<button type="button" class="btn sm ghost" aria-label="Close" onclick={() => (noStove = false)}>✕</button>
					</div>
					<p class="tiny muted">{abroad ? 'Cooking needs a hob.' : 'The kitchenette is a table and a shelf. The burner is yours to buy.'}</p>
					<div class="uses" role="group" aria-label="Cook or eat">{@render stoveless('cook')}</div>
				</div>
			{/if}
			{#if listOpen}
				<div class="uselist card" role="dialog" aria-label="Things in your room" data-use-list>
					<div class="row between"><b class="small">Things in your room</b><button type="button" class="btn sm ghost" aria-label="Close" onclick={() => (listOpen = false)}>✕</button></div>
					{#each [...placed.filter((p) => usesOf(p.key).length).map((p) => ({ id: p.id, key: p.key, name: itemOf(p.key)?.name ?? p.key, emoji: itemOf(p.key)?.emoji ?? '' })), ...usableFixed.filter((f) => usesOf(f.key).length).map((f) => ({ id: f.id, key: f.key, name: (FIXED_LABEL[f.key] ?? [f.key])[0], emoji: (FIXED_LABEL[f.key] ?? [f.key, '🏠'])[1] }))] as row (row.id)}
						<button type="button" class="btn sm userow" data-use-piece={row.key} onclick={() => { listOpen = false; info = row.id; }}>{row.emoji} {row.name} <span class="tiny muted">{usesOf(row.key).map((u) => HOME_USE[u].label).join(' · ')}</span></button>
					{:else}
						<p class="tiny muted">Nothing to use yet. The floor still works for sleeping.</p>
					{/each}
				</div>
			{/if}
		{/if}
	</div>

	<section class="dock" class:hasbar={editing && !!selPiece && !!selItem && tab !== 'list'} aria-label="Designer" bind:this={dockEl}>
		{#if base.rank === 0}
			<div class="banner" data-squat>
				<p class="small">This is Tunde's room. Your corner is the taped bit. Get your own room to decorate.</p>
				<a class="btn sm" href="/play?open=home&tab=housing">See rooms</a>
			</div>
		{/if}
		{#if base.readOnly}
			<div class="banner bad" data-readonly-banner><p class="small">{base.blocked} Look around; nothing in the room can change now.</p></div>
		{:else if base.blocked}<div class="banner bad"><p class="small">{base.blocked}</p></div>{/if}
		{#if fallback}<div class="banner"><p class="small"><b>3D is off on this device.</b> List mode still works.</p></div>{/if}

		{#if editing && selPiece && selItem && tab !== 'list'}
			{@const sid = selected ?? 0}
			{@const isGhost = sid < 0}
			{@const canNudge = !!selPiece.at && layerOf(selItem) !== 'utility' && !fallback}
			{@const tintList = tintsOf(selPiece.key)}
			<div class="actionbar" role="toolbar" aria-label="Selected piece" data-actionbar>
				<div class="ab-main">
					<p class="ab-name"><b>{selItem.emoji} {selItem.name}</b><span class="tiny muted">{isGhost ? `in your cart · ${money(catalogue.get(selPiece.key)?.price ?? 0)}` : readout(selPiece.at, selPiece.key)}</span></p>
					<div class="ab-btns">
						{#if armed === `sell:${sid}`}
							<button type="button" class="btn sm" onclick={() => (armed = null)}>Keep it</button>
							<button type="button" class="btn sm sellnow" onclick={() => sell(sid)} data-act="sell" data-armed>Sell · {money(sellOf(sid))}</button>
						{:else}
							{#if selPiece.at}<button type="button" class="btn sm tb" onclick={() => rotate(sid)} data-act="rotate"><span class="big" aria-hidden="true">↻</span><small>Rotate</small></button>{/if}
							{#if isGhost}
								<button type="button" class="btn sm tb" onclick={() => dropGhost(sid)} data-act="remove"><span aria-hidden="true">✕</span><small>Remove</small></button>
							{:else if selPiece.at}
								<button type="button" class="btn sm tb" onclick={() => boxIt(sid)} data-act="box"><span aria-hidden="true">📦</span><small>Box</small></button>
							{:else}
								<button type="button" class="btn sm tb" onclick={() => placeBoxed(sid)} data-act="place"><span aria-hidden="true">⤓</span><small>Place</small></button>
							{/if}
							{#if !isGhost && sellOf(sid) > 0}
								<button type="button" class="btn sm tb" onclick={() => sell(sid)} data-act="sell"><span aria-hidden="true">💰</span><small>Sell</small></button>
							{/if}
							{#if tintList.length}
								<button type="button" class="btn sm tb" class:on={paintOpen} aria-expanded={paintOpen} aria-label="Colour" onclick={() => (paintOpen = !paintOpen)} data-act="colour"><span aria-hidden="true">🎨</span><small>Colour</small></button>
							{/if}
						{/if}
						<button type="button" class="btn sm primary tb" onclick={() => select(null)} aria-label="Deselect" title="Deselect (Esc)"><span aria-hidden="true">✓</span><small>OK</small></button>
					</div>
				</div>
				{#if canNudge}
					<div class="nudge" role="group" aria-label="Nudge">
						{#each pad as b (b.arrow)}
							<button type="button" aria-label={b.label} onclick={() => nudge(sid, b.d[0], b.d[1])}>{b.arrow}</button>
						{/each}
					</div>
				{/if}
				{#if paintOpen && tintList.length}
					<div class="tray" role="group" aria-label="Colour">
						{#each tintList as c, i (i)}
							<button type="button" class="tint" class:on={selPiece.tint === i} style="background: {swatch(c)}" aria-label="Colour {i + 1}" aria-pressed={selPiece.tint === i} onclick={() => recolour(sid, i)}></button>
						{/each}
					</div>
				{/if}
			</div>
		{:else if !base.readOnly}
			<div class="tabs" role="tablist" aria-label="Designer tabs">
				{#each TABS as t (t.key)}
					<button type="button" role="tab" class="btn sm" class:on={tab === t.key} aria-selected={tab === t.key} data-tab-key={t.key} onclick={() => openTab(tab === t.key ? null : t.key)}>
						{t.label}{#if t.key === 'mine'}<span class="n">({tabCount('mine')})</span>{/if}
					</button>
				{/each}
			</div>
		{/if}

		{#if tab}
			<div class="panel" role="tabpanel" data-panel={tab}>
				{#if tab === 'shop'}
					<div class="cats">
						<span class="grp" role="group" aria-label="Categories">
							<button type="button" class="btn sm" class:on={cat === 'all'} onclick={() => (cat = 'all')}>All</button>
							{#each shopCats as c (c.key)}<button type="button" class="btn sm" class:on={cat === c.key} data-cat={c.key} onclick={() => (cat = c.key)}>{c.label}</button>{/each}
						</span>
						<span class="sep" aria-hidden="true"></span>
						<span class="grp" role="group" aria-label="Filters">
							<button type="button" class="btn sm" class:on={filters.here} aria-pressed={filters.here} onclick={() => (filters.here = !filters.here)}>✓ Sold here</button>
							<button type="button" class="btn sm" class:on={filters.fits} aria-pressed={filters.fits} onclick={() => (filters.fits = !filters.fits)}>Fits</button>
							<button type="button" class="btn sm" class:on={filters.afford} aria-pressed={filters.afford} onclick={() => (filters.afford = !filters.afford)}>Afford</button>
						</span>
					</div>
					<div class="cards" data-cards>
						{#each shown as c (c.key)}
							{@const it = itemOf(c.key)!}
							<button type="button" class="card88" class:locked={!!c.lock} data-card={c.key} data-lock={c.lock ?? ''} title={c.why ?? it.blurb} aria-label="Try {it.name}, {money(c.price)}{c.lock ? `, ${c.lock}` : ''}" onclick={() => addGhost(c.key)}>
								<span class="ic" aria-hidden="true" use:icon={c.key}>{#if iconUrl[c.key]}<img src={iconUrl[c.key]} alt="" width="48" height="48" />{:else}{it.emoji}{/if}</span>
								<span class="nm">{it.name}</span>
								<span class="pr">{money(c.price)}{#if abroad}<span class="nr"> ≈ {naira(c.price)}</span>{/if}</span>
								{#if fxLines(it)[0]}<span class="fx1">{fxLines(it).slice(0, 2).join(' · ')}</span>{/if}
								{#if c.lock}<span class="lk">🔒 {c.lock}</span>{/if}
							</button>
						{:else}
							<p class="tiny muted">Nothing here with those filters.</p>
						{/each}
					</div>
				{:else if tab === 'walls'}
					{#if base.rank === 0}<p class="small muted">It's not your room to paint.</p>{/if}
					<p class="tiny muted">Room paint</p>
					<div class="swatches">
						{#each paints as f (f.key)}
							<button type="button" class="sw" class:on={room.paint === f.key} aria-pressed={room.paint === f.key} data-finish={f.key} title={f.why ?? f.name} onclick={() => previewPaint(f.key)}>
								<i style="background: {f.color}"></i>
								<span class="nm">{f.name}</span>
								<span class="pr">{finishLabel(f, 'paint')}</span>
							</button>
						{/each}
					</div>
					<p class="tiny muted">Feature wall</p>
					<div class="walls" role="group" aria-label="Which wall">
						{#each sideWalls as w (w.side)}<button type="button" class="btn sm" class:on={featureWall === w.side} aria-pressed={featureWall === w.side} data-wall={w.side} onclick={() => (featureWall = w.side)}>{w.label === 'Left wall' ? '◧' : '◨'} {w.label}</button>{/each}
						{#if !featureSeen && room.feature}<button type="button" class="btn sm" onclick={showFeature} data-show-feature>⟳ Show the feature wall</button>{/if}
					</div>
					<div class="swatches">
						<button type="button" class="sw" class:on={!room.feature} onclick={() => previewFeature(null)} data-finish="none" title={base.room.feature ? (base.clearFeature ?? 'Paint over it') : 'No feature wall'}><i style="background: {paints.find((p) => p.key === room.paint)?.color ?? '#eee'}"></i><span class="nm">No feature wall</span><span class="pr">{!base.room.feature ? 'Current' : base.clearFeature ? `🔒 ${base.clearFeature}` : 'Free'}</span></button>
						{#each papers as f (f.key)}
							<button type="button" class="sw" class:on={room.feature?.paint === f.key} aria-pressed={room.feature?.paint === f.key} data-finish={f.key} title={f.why ?? f.name} onclick={() => previewFeature(f.key)}>
								<i style="background: {f.color}"></i>
								<span class="nm">{f.name.replace(/ \(feature( wall)?\)/, '')}</span>
								<span class="pr">{finishLabel(f, 'feature')}</span>
							</button>
						{/each}
					</div>
				{:else if tab === 'floor'}
					<div class="swatches">
						{#each floors as f (f.key)}
							<button type="button" class="sw" class:on={room.floor === f.key} aria-pressed={room.floor === f.key} data-finish={f.key} title={f.why ?? f.name} onclick={() => previewFloor(f.key)}>
								<i style="background: {f.color}"></i>
								<span class="nm">{f.name}</span>
								<span class="pr">{finishLabel(f, 'floor')}</span>
							</button>
						{/each}
					</div>
				{:else if tab === 'mine'}
					<div class="row between">
						<p class="tiny muted">{placed.length} placed · {boxed.length} in boxes</p>
						{#if boxed.length}<button type="button" class="btn sm" onclick={tidyUp} disabled={busy} data-tidy>Tidy</button>{/if}
					</div>
					<div class="mine">
						{#each [...placed, ...boxed] as p (p.id)}
							{@const it = itemOf(p.key)}
							{#if it}
								<div class="mrow" class:boxed={!p.at} class:sel={selected === p.id}>
									<span class="ic" aria-hidden="true">{it.emoji}</span>
									<span class="grow"><b class="small">{it.name}</b><span class="tiny muted">{p.at ? 'placed' : 'in a box'}</span></span>
									{#if p.at}<button type="button" class="btn sm" onclick={() => select(p.id)}>Select</button>{:else}<button type="button" class="btn sm" onclick={() => placeBoxed(p.id)}>Place</button>{/if}
								</div>
							{/if}
						{:else}
							<p class="tiny muted">Nothing yet. Try something from the Shop.</p>
						{/each}
					</div>
				{:else if tab === 'list'}
					<div class="list2" data-list>
						{#each [...pieces, ...cart.map((g) => ({ id: g.tmp, key: g.key, at: g.at, tint: g.tint, sell: 0 }))] as p (p.id)}
							{@const it = itemOf(p.key)}
							{#if it}
								<div class="lrow" class:sel={selected === p.id} class:ghost={p.id < 0} data-piece-id={p.id} data-key={p.key} data-at={p.at ? p.at.join(',') : ''} data-placed={!!p.at} data-ghost={p.id < 0 ? p.id : undefined}>
									<div class="row between">
										<span><b class="small">{it.emoji} {it.name}</b>{#if p.id < 0}<span class="tiny muted"> · cart {money(catalogue.get(p.key)?.price ?? 0)}{ghostWhy[p.id] ? ` · ✕ ${ghostWhy[p.id]}` : ''}</span>{/if}</span>
										<span class="tiny muted" data-readout>{readout(p.at, p.key)}</span>
									</div>
									<div class="lbtns">
										<button type="button" class="btn sm" class:on={selected === p.id} aria-pressed={selected === p.id} onclick={() => select(selected === p.id ? null : p.id)}>Select</button>
										{#if p.at && layerOf(it) !== 'utility'}
											<button type="button" class="btn sm" aria-label="Nudge left" onclick={() => nudge(p.id, -1, 0)}>←</button>
											<button type="button" class="btn sm" aria-label="Nudge right" onclick={() => nudge(p.id, 1, 0)}>→</button>
											{#if layerOf(it) !== 'window'}
												<button type="button" class="btn sm" aria-label="Nudge up" onclick={() => nudge(p.id, 0, -1)}>↑</button>
												<button type="button" class="btn sm" aria-label="Nudge down" onclick={() => nudge(p.id, 0, 1)}>↓</button>
												<button type="button" class="btn sm" onclick={() => rotate(p.id)}>Rotate</button>
											{/if}
										{/if}
										{#if p.id < 0}
											<button type="button" class="btn sm" onclick={() => dropGhost(p.id)}>Remove</button>
										{:else if p.at}
											<button type="button" class="btn sm" onclick={() => boxIt(p.id)}>Box</button>
										{:else}
											<button type="button" class="btn sm" onclick={() => placeBoxed(p.id)}>Place</button>
										{/if}
										{#if p.id > 0 && p.sell > 0}
											<button type="button" class="btn sm {armed === `sell:${p.id}` ? 'armed' : ''}" onclick={() => sell(p.id)}>{armed === `sell:${p.id}` ? `Tap again: ${money(p.sell)}` : 'Sell'}</button>
										{/if}
										{#if p.id > 0 && p.at && usesOf(p.key).length}
											<button type="button" class="btn sm" data-act="use" onclick={() => useFromList(p.id)}>Use</button>
										{/if}
									</div>
								</div>
							{/if}
						{/each}
					</div>
				{/if}
			</div>
		{/if}

		{#if !tab}
			<!-- desktop: the panel shows how the room works for you while no tab is open -->
			<div class="overview" data-overview>
				<h3 class="small">Power</h3>
				<ul class="lines">
					{#each draftPower.lines as l, i (i)}<li data-power-line>{l}</li>{/each}
					{#each draftPower.loads as l (l.id)}<li class="muted" data-power-load={l.key}>{l.line}</li>{/each}
				</ul>
				<h3 class="small">First room · {base.checklist.done}/{base.checklist.steps.length}</h3>
				<ol class="lines">
					{#each base.checklist.steps as st (st.key)}<li class:good={st.done}>{st.done ? '✓' : '○'} {st.label}</li>{/each}
				</ol>
				{#if base.hints.length}
					<h3 class="small">Style {draftStyle.score}: try next</h3>
					<ul class="lines">{#each base.hints as hnt, i (i)}<li>{hnt.text}</li>{/each}</ul>
				{/if}
				<p class="tiny muted keys">Tap a tab to start. Shortcuts: B shop, R rotate, Del box, Q/E turn the view, arrows nudge, Ctrl+Z undo.</p>
			</div>
		{/if}

		{#if (tab === 'walls' || tab === 'floor') && finishPlan.ops.length}
			<div class="applybar" data-applybar>
				<button type="button" class="btn sm" onclick={revert}>Revert</button>
				<button type="button" class="btn primary grow" disabled={!!finishPlan.why || busy} title={finishPlan.why ?? ''} onclick={applyFinish} data-apply>
					{finishPlan.why ? finishPlan.why : finishPlan.cost > 0 ? `Apply ${money(finishPlan.cost)}` : 'Free (owned)'}
				</button>
			</div>
		{/if}

		{#if cart.length && !editing && !base.readOnly}
			<!-- after Done the room shows what you own; the cart waits here -->
			<button type="button" class="cartpill" onclick={() => openTab('shop')} data-cart-pill={cart.length}>🛒 Cart {cart.length} · <span class="money">{money(cartTotal)}</span> <b>Open ›</b></button>
		{:else if cart.length && editing && tab !== 'walls' && tab !== 'floor'}
			<div class="cartbar" data-cart={cart.length}>
				<div class="cartline">
					<p class="tiny">
						<b>Cart {cart.length}</b> · <span class="money">{money(cartTotal)}</span>{#if cartCap} · cap <span class="up">▲{cartCap}</span>{/if}{#if cartStyle} · Style <span class={cartStyle > 0 ? 'up' : 'down'}>{cartStyle > 0 ? '▲' : '▼'}{Math.abs(cartStyle)}</span>{/if}{#if cartHurts}{' · '}<span class="down" data-cart-hurts>⚠ {cartHurts.label} {cartHurts.delta}</span>{/if}{#if base.pof} · <span data-pof>{Math.max(1, Math.round((cartTotal / base.pof) * 100))} % of proof of funds</span>{/if}
					</p>
					<p class="gh" aria-label="In your cart">
						{#each cart as g (g.tmp)}<span class="ghostchip" class:bad={!!ghostWhy[g.tmp]} data-ghost={g.tmp} data-ghost-key={g.key} title="{nameOf(g.key)}{ghostWhy[g.tmp] ? `: ${ghostWhy[g.tmp]}` : ''}">{itemOf(g.key)?.emoji}</span>{/each}
					</p>
				</div>
				<button type="button" class="btn sm" onclick={clearCart} aria-label="Empty the cart">✕</button>
				<button type="button" class="btn primary buy" class:confirm={armed === 'buy'} disabled={!!buyWhy || busy} title={buyWhy ?? ''} onclick={buyAll} data-buy-all>
					{#if buyWhy}{buyWhy}{:else if armed === 'buy'}Tap again to pay {money(cartTotal)}{:else}Buy all · {money(cartTotal)}{/if}
				</button>
			</div>
		{/if}
	</section>
</div>

<!-- update 3: no cooker in the room. Your stove in its box: place it; else buy a kerosene stove (Nigeria) and/or eat out -->
{#snippet stoveless(u: HomeUse)}
	{#if boxedStove}
		<button type="button" class="btn usebtn primary" disabled={using} data-use={u} data-place-stove onclick={placeStove}>
			<span class="ul">📦 No stove out · Place yours</span>
			<span class="us">Your {itemOf(boxedStove.key)?.name.toLowerCase() ?? 'stove'} is in a box</span>
		</button>
	{:else if stovePrice !== null}
		<button type="button" class="btn usebtn primary" disabled={using} data-use={u} data-buy-stove onclick={shopStove}>
			<span class="ul">🔥 No stove · Buy a kerosene stove {fmtMoney(stovePrice, cur)}</span>
			<span class="us">Shop · Kitchen</span>
		</button>
	{/if}
	{#if eatPick}
		<button type="button" class="btn usebtn" disabled={using} data-eat-out onclick={goEatOut}>
			<span class="ul">🍲 Eat out</span>
			<span class="us">{eatPick.name} · {fmtMoney(eatPick.price, cur)} + the ride</span>
		</button>
	{/if}
{/snippet}

<style>
	.editor {
		position: relative;
		display: flex;
		flex-direction: column;
		height: calc(100dvh - 64px);
		padding-top: calc(var(--hud-h, 118px) + 4px);
		background: var(--bg);
		overflow: hidden;
	}
	.top {
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
		padding: 0 12px;
	}
	.top .back {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		margin: 0 -6px 0 -10px;
		text-decoration: none;
		font-size: 1.3rem;
	}
	.top .tenure {
		flex: none;
		padding: 3px 8px;
		border-radius: 999px;
		font: 800 0.62rem var(--font-body);
		letter-spacing: 0.06em;
		text-decoration: none;
	}
	.top .tenure.owned {
		background: color-mix(in srgb, var(--good) 16%, #fff);
		color: color-mix(in srgb, var(--good) 75%, #000);
	}
	.top .tenure.rented {
		background: #fef3c7;
		color: #92400e;
	}
	.top .title {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 0.92rem;
	}
	.stylechip {
		min-height: 44px;
		border: 0;
		border-radius: 999px;
		padding: 0 14px;
		background: #1d2433;
		color: #fff;
		font: 700 0.82rem var(--font-body);
		cursor: pointer;
		white-space: nowrap;
	}
	.icon {
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 1px solid var(--line);
		background: var(--card);
		font-size: 1.1rem;
		cursor: pointer;
	}
	.chips {
		flex: 0 0 auto;
		display: flex;
		gap: 6px;
		overflow-x: auto;
		padding: 2px 12px 6px;
		scrollbar-width: none;
	}
	.chip.stat {
		font-variant-numeric: tabular-nums;
	}
	.chip.warn {
		background: #fff7e6;
	}
	.d {
		font-weight: 800;
		margin-left: 2px;
	}
	.d.up,
	.up {
		color: #12804a;
	}
	.d.down,
	.down {
		color: #c4262c;
	}
	.stylechip .d.up {
		color: #4ade80;
	}
	.stylechip .d.down {
		color: #fca5a5;
	}
	.pop {
		position: absolute;
		z-index: 15;
		right: 12px;
		top: calc(var(--hud-h, 118px) + 52px);
		width: min(340px, calc(100% - 24px));
		max-height: 60vh;
		overflow: auto;
		display: flex;
		flex-direction: column;
		gap: 6px;
		box-shadow: 0 12px 30px rgba(16, 24, 40, 0.25);
	}
	.pop.check {
		top: auto;
		bottom: 64px;
		left: 12px;
		right: auto;
	}
	.parts,
	.hints,
	.check ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 0.82rem;
	}
	.parts li {
		display: flex;
		justify-content: space-between;
		gap: 8px;
	}
	.hints li {
		padding: 6px 8px;
		border-radius: 8px;
		background: color-mix(in srgb, var(--good) 10%, var(--bg-2));
	}
	.check li.done {
		color: var(--good);
	}
	.stagebox {
		position: relative;
		flex: 1 1 auto;
		min-height: max(200px, 30dvh);
	}
	.off3d {
		position: absolute;
		inset: 0;
		z-index: 4;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 16px;
		text-align: center;
		background: #1b2333;
		color: #f1f5f9;
	}
	.corner {
		position: absolute;
		z-index: 5;
		display: flex;
		gap: 6px;
	}
	.corner.tr {
		right: 10px;
		top: 10px;
	}
	.corner.bl {
		left: 64px;
		bottom: 10px;
	}
	.fab {
		min-width: 44px;
		min-height: 44px;
		padding: 0 12px;
		border-radius: 22px;
		border: 0;
		background: rgba(15, 23, 42, 0.78);
		color: #fff;
		font: 700 0.9rem var(--font-body);
		cursor: pointer;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
	}
	.fab:disabled {
		opacity: 0.55;
		background: rgba(15, 23, 42, 0.5);
	}
	.fab:not(.done):not(.edit) {
		font-size: 1.15rem;
		border: 1.5px solid rgba(255, 255, 255, 0.55);
	}
	.fab.done,
	.fab.edit {
		background: var(--accent);
	}
	.checklist {
		align-items: center;
		justify-content: center;
		min-height: 44px;
		padding: 0 12px;
		border-radius: 22px;
		border: 0;
		background: rgba(255, 255, 255, 0.92);
		color: #1d2433;
		font: 700 0.82rem var(--font-body);
		cursor: pointer;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2);
	}
	.checklist.full {
		background: #dcfce7;
	}
	/* the nudge pad sits in the action bar, beside the buttons: nothing covers the room */
	.nudge {
		flex: 0 0 auto;
		align-self: center;
		display: grid;
		grid-template-columns: 44px 44px;
		gap: 4px;
	}
	.nudge button {
		width: 44px;
		height: 44px;
		border-radius: 10px;
		border: 1px solid var(--line);
		background: var(--bg-2);
		color: var(--fg);
		font-size: 1.1rem;
		cursor: pointer;
	}
	.bubble {
		position: absolute;
		z-index: 7;
		left: 50%;
		bottom: 64px;
		transform: translateX(-50%);
		max-width: min(300px, calc(100% - 24px));
		margin: 0;
		padding: 7px 12px;
		border-radius: 12px;
		border: 2px solid #ef5a6f;
		background: #fff;
		color: #1d2433;
		font: 600 0.82rem/1.3 var(--font-body);
		text-align: center;
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25);
		pointer-events: none;
		animation: shake 0.36s ease-in-out;
	}
	@keyframes shake {
		20% { transform: translateX(calc(-50% - 6px)); }
		45% { transform: translateX(calc(-50% + 5px)); }
		70% { transform: translateX(calc(-50% - 3px)); }
		100% { transform: translateX(-50%); }
	}
	.cheer {
		position: absolute;
		z-index: 7;
		left: 50%;
		top: 42%;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		pointer-events: none;
		animation: rise 2.2s ease-out forwards;
	}
	.cheer span {
		padding: 4px 12px;
		border-radius: 999px;
		background: #12804a;
		color: #fff;
		font: 800 1rem var(--font-body);
		box-shadow: 0 6px 16px rgba(0, 0, 0, 0.3);
		white-space: nowrap;
	}
	@keyframes rise {
		0% { transform: translate(-50%, 16px) scale(0.8); opacity: 0; }
		15% { transform: translate(-50%, 0) scale(1.08); opacity: 1; }
		25% { transform: translate(-50%, 0) scale(1); }
		75% { opacity: 1; }
		100% { transform: translate(-50%, -48px); opacity: 0; }
	}
	.party {
		position: absolute;
		z-index: 8;
		left: 50%;
		top: 18%;
		transform: translateX(-50%);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding: 12px 18px;
		border-radius: 16px;
		background: #fffbea;
		border: 2px solid #f5d77a;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
		text-align: center;
		animation: pop-in 0.4s cubic-bezier(0.2, 1.4, 0.4, 1);
		pointer-events: none;
	}
	.party b {
		font-size: 1rem;
	}
	.party span {
		font-size: 0.85rem;
		color: #12804a;
		font-weight: 700;
	}
	@keyframes pop-in {
		from { transform: translateX(-50%) scale(0.6); opacity: 0; }
		to { transform: translateX(-50%) scale(1); opacity: 1; }
	}
	.pulse {
		animation: pulse-chip 0.9s ease-out 2;
	}
	@keyframes pulse-chip {
		0% { box-shadow: 0 0 0 0 rgba(34, 181, 115, 0.7); transform: scale(1); }
		30% { transform: scale(1.12); }
		100% { box-shadow: 0 0 0 12px rgba(34, 181, 115, 0); transform: scale(1); }
	}
	@media (prefers-reduced-motion: reduce) {
		.bubble, .cheer, .party, .pulse { animation: none; }
		.cheer { transform: translateX(-50%); }
	}
	.coach .btn {
		min-height: 44px;
		flex: 0 0 auto;
	}
	.coach p {
		flex: 1;
	}
	.coach {
		position: absolute;
		z-index: 6;
		left: 10px;
		right: 10px;
		top: 62px;
		max-width: 360px;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 12px;
		border-radius: 12px;
		background: #fffbea;
		border: 1px solid #f5d77a;
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
	}
	.info {
		position: absolute;
		z-index: 6;
		left: 10px;
		right: 10px;
		bottom: 64px;
		max-width: 360px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 10px 12px;
	}
	.uses { display: grid; gap: 6px; margin: 4px 0; }
	.usebtn { display: grid; justify-items: start; gap: 1px; min-height: 48px; text-align: left; }
	.usebtn .ul { font-weight: 700; }
	.usebtn .us { font-size: 0.75rem; opacity: 0.85; font-weight: 500; }
	/* a column under the Edit button: clear of the turn button and the checklist at the bottom */
	.quickbar { position: absolute; z-index: 5; right: 10px; top: 64px; display: flex; flex-direction: column; gap: 6px; }
	/* icon over a small label: 52 px wide, so the column keeps the room in view */
	.qb { width: 52px; min-height: 48px; padding: 4px 2px; border: 0; border-radius: 14px; background: rgba(255, 255, 255, 0.95); color: #1d2433; font: 700 0.66rem/1.1 var(--font-body); cursor: pointer; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; text-align: center; }
	.qb .qi { font-size: 1.15rem; line-height: 1; }
	.qb:disabled { opacity: 0.55; cursor: default; }
	/* update 3: Cook with no stove reads as an offer, not a dead button */
	.qb.nostove { background: #fff7ed; color: #9a3412; box-shadow: 0 0 0 2px #fdba74, 0 2px 8px rgba(0, 0, 0, 0.18); }
	.usebtn .ul { overflow-wrap: anywhere; }
	.uselist { position: absolute; z-index: 6; left: 10px; right: 10px; bottom: 64px; max-width: 380px; max-height: 60%; overflow-y: auto; display: grid; gap: 6px; padding: 10px 12px; }
	.userow { justify-content: flex-start; text-align: left; min-height: 44px; display: flex; gap: 6px; flex-wrap: wrap; }
	.dock {
		flex: 0 1 auto;
		min-height: 0;
		max-height: 52dvh;
		display: flex;
		flex-direction: column;
		background: var(--card);
		border-top: 1px solid var(--line);
		box-shadow: 0 -6px 20px rgba(16, 24, 40, 0.08);
	}
	.banner {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		background: #fff7e6;
		border-bottom: 1px solid var(--line);
	}
	.banner p {
		flex: 1;
	}
	.banner .btn {
		min-height: 44px;
	}
	.banner.bad {
		background: color-mix(in srgb, var(--bad) 10%, var(--card));
	}
	.tabs {
		display: flex;
		gap: 6px;
		padding: 6px 10px;
		overflow-x: auto;
		flex: 0 0 auto;
		scrollbar-width: none;
	}
	/* two rows: what is selected, then its buttons (they wrap, never run off the screen); the pad on the right */
	.actionbar {
		position: relative;
		display: flex;
		gap: 8px;
		padding: 6px 10px;
		flex: 0 0 auto;
		border-bottom: 1px solid var(--line);
	}
	.ab-main {
		flex: 1 1 auto;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.ab-name {
		display: flex;
		flex-direction: column;
		margin: 0;
		min-width: 0;
		font-size: 0.8rem;
		line-height: 1.2;
	}
	.ab-name b {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ab-btns {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.ab-btns .tb {
		flex-direction: column;
		gap: 0;
		padding: 2px 4px;
		min-width: 48px;
		line-height: 1.05;
	}
	.tb span {
		font-size: 1.05rem;
	}
	.tb .big {
		font-size: 1.4rem;
		line-height: 0.9;
		font-weight: 700;
	}
	.tb small {
		font-size: 0.6rem;
		font-weight: 700;
	}
	.tb.on {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent);
	}
	.ab-btns .sellnow {
		background: var(--bad);
		color: #fff;
		border-color: transparent;
	}
	.tray {
		position: absolute;
		z-index: 9;
		left: 10px;
		bottom: calc(100% + 6px);
		display: flex;
		gap: 6px;
		padding: 6px;
		border-radius: 28px;
		background: var(--card);
		border: 1px solid var(--line);
		box-shadow: 0 8px 24px rgba(16, 24, 40, 0.25);
	}
	.tabs .btn,
	.actionbar .btn,
	.cats .btn,
	.walls .btn,
	.lbtns .btn,
	.mrow .btn,
	.panel .btn,
	.applybar .btn,
	.cartbar .btn {
		min-height: 44px;
		min-width: 44px;
	}
	.tabs .n {
		opacity: 0.7;
		font-weight: 500;
	}
	.tint {
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 2px solid var(--line);
		cursor: pointer;
	}
	.tint.on {
		border-color: #1d2433;
		box-shadow: 0 0 0 2px #fff inset;
	}
	.panel {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		padding: 4px 10px 10px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.cats,
	.walls,
	.grp {
		display: flex;
		gap: 6px;
		flex: 0 0 auto;
	}
	.cats,
	.walls {
		overflow-x: auto;
		scrollbar-width: none;
	}
	.cats .btn,
	.walls .btn,
	.tabs .btn,
	.actionbar .btn {
		flex: 0 0 auto;
	}
	.sep {
		flex: 0 0 1px;
		align-self: stretch;
		margin: 6px 2px;
		background: var(--line);
	}
	.cards {
		display: flex;
		gap: 8px;
		overflow-x: auto;
		padding-bottom: 4px;
		flex: 0 0 auto;
	}
	.card88 {
		flex: 0 0 88px;
		width: 88px;
		min-height: 120px;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 2px;
		padding: 6px;
		border-radius: 12px;
		border: 1px solid var(--line);
		background: var(--bg-2);
		text-align: left;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	.card88 .ic {
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		font-size: 30px;
		line-height: 1;
		align-self: center;
	}
	.card88 .ic img {
		width: 48px;
		height: 48px;
		object-fit: contain;
	}
	.card88 .nm {
		font-size: 0.68rem;
		font-weight: 700;
		line-height: 1.2;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.card88 .pr {
		font-size: 0.7rem;
		font-weight: 700;
		color: var(--money);
	}
	.card88 .nr {
		display: block;
		font-weight: 500;
		color: var(--muted);
		font-size: 0.62rem;
	}
	.card88 .fx1 {
		font-size: 0.6rem;
		color: var(--good);
		line-height: 1.2;
	}
	.card88 .lk {
		font-size: 0.6rem;
		color: var(--bad);
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	.card88.locked {
		background: #f3f4f6;
	}
	.swatches {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
		gap: 6px;
	}
	.sw {
		min-height: 44px;
		display: grid;
		grid-template-columns: 22px 1fr;
		grid-template-rows: auto auto;
		column-gap: 6px;
		align-items: center;
		padding: 6px;
		border-radius: 10px;
		border: 1px solid var(--line);
		background: var(--bg-2);
		text-align: left;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	.sw.on {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent);
	}
	.sw i {
		grid-row: 1 / 3;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		border: 1px solid rgba(0, 0, 0, 0.15);
	}
	.sw .nm {
		font-size: 0.66rem;
		font-weight: 700;
		line-height: 1.15;
		overflow: hidden;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
	}
	.sw .pr {
		font-size: 0.62rem;
		color: var(--muted);
	}
	.mine,
	.list2 {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.mrow {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 4px 0;
		border-top: 1px solid var(--line);
	}
	.mrow .grow {
		display: flex;
		flex-direction: column;
	}
	.mrow .ic {
		font-size: 22px;
	}
	.mrow.boxed {
		opacity: 0.75;
	}
	.mrow.sel,
	.lrow.sel {
		background: color-mix(in srgb, var(--accent) 8%, transparent);
	}
	.lrow {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 6px 4px;
		border-top: 1px solid var(--line);
		border-radius: 6px;
	}
	.lrow.ghost {
		border-left: 3px dashed var(--accent);
		padding-left: 6px;
	}
	.lbtns {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.applybar,
	.cartbar {
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px 10px;
		border-top: 1px solid var(--line);
		background: var(--card);
	}
	.cartline {
		flex: 1 1 auto;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.cartbar .buy {
		flex: 0 1 auto;
		max-width: 62%;
		font-size: 0.85rem;
		padding: 6px 12px;
		line-height: 1.15;
	}
	/* the second tap pays: a confirm, not an error */
	.cartbar .buy.confirm {
		background: #12804a;
		box-shadow: 0 0 0 3px color-mix(in srgb, #12804a 30%, transparent);
	}
	.cartpill {
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		margin: 0 10px 8px;
		padding: 0 14px;
		border-radius: 999px;
		border: 2px dashed var(--accent);
		background: var(--bg-2);
		color: inherit;
		font: 600 0.82rem var(--font-body);
		cursor: pointer;
	}
	.cartpill b {
		margin-left: auto;
		color: var(--accent);
	}
	.cashchip {
		display: none;
	}
	.gh {
		display: flex;
		gap: 3px;
		overflow: hidden;
	}
	.ghostchip {
		display: inline-grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border-radius: 7px;
		border: 2px dashed var(--accent);
		background: var(--bg-2);
		font-size: 14px;
	}
	.ghostchip.bad {
		border-color: var(--bad);
	}
	.overview {
		display: none;
	}
	.lines {
		list-style: none;
		margin: 0 0 6px;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
		font-size: 0.8rem;
	}
	/* the keyboard hint sits where the cart's Buy all button is */
	:global(body:has(.editor) .keyhint) {
		display: none !important;
	}
	/* (Safari before 15.4 has no :has(): the same, by the class the editor puts on the body; a separate rule, as one
	   selector it cannot read would drop the whole list) */
	:global(body.home-editor .keyhint) {
		display: none !important;
	}
	/* toasts sit just above the dock, never on the header, the Style chip or Done */
	:global(body.home-editor .toasts) {
		top: auto !important;
		bottom: calc(var(--home-dock, 120px) + 10px);
	}
	@media (max-width: 899px) {
		/* designing on a phone: the room gets the screen (no HUD, no tab bar; cash and energy are chips) */
		:global(body.home-edit .hudwrap),
		:global(body.home-edit .nav) {
			display: none !important;
		}
		:global(body.home-edit .wrap.full.page) {
			padding-bottom: 0;
		}
		.editor.editing {
			height: 100dvh;
		}
		.editor.editing .cashchip {
			display: inline-flex;
		}
		/* a fixed dock: opening Shop, a cart or a selection never resizes the room */
		.editor.editing .dock {
			flex: 0 0 auto;
			height: clamp(270px, 39dvh, 360px);
			max-height: none;
		}
		.editor.editing.fallback .dock {
			flex: 1 1 auto;
			height: auto;
		}
		.editor.editing.fallback .stagebox {
			flex: 0 0 120px;
			min-height: 120px;
		}
		/* designing with no tab open: how the room works for you fills the dock */
		.editor.editing .overview {
			display: flex;
			flex-direction: column;
			gap: 4px;
			flex: 1 1 auto;
			min-height: 0;
			overflow-y: auto;
			padding: 6px 12px 10px;
		}
		.editor.editing .overview .keys {
			display: none;
		}
		/* a piece is selected: its bar takes the categories' row, the cards stay in view */
		.dock:has(.actionbar) .cats {
			display: none;
		}
		/* (Safari before 15.4 has no :has(): the same, by class) */
		.dock.hasbar .cats {
			display: none;
		}
	}
	@media (min-width: 900px) {
		/* in the canvas column, above the tab bar (64 px): never on the panel's header, Style or Done */
		:global(body.home-editor .toasts) {
			right: 380px;
			bottom: 80px;
		}
		.overview {
			display: flex;
			flex-direction: column;
			gap: 4px;
			padding: 6px 14px 14px;
			overflow-y: auto;
			min-height: 0;
		}
		/* the side panel runs to the top; beside the floating HUD the band is the stage's navy, not a grey gap */
		.editor {
			display: grid;
			grid-template-columns: minmax(0, 1fr) 380px;
			grid-template-rows: auto auto minmax(0, 1fr);
			column-gap: 0;
			padding-top: 0;
			background: linear-gradient(90deg, #1b2333 calc(100% - 380px), var(--card) 0);
		}
		.stagebox {
			grid-column: 1;
			grid-row: 1 / -1;
			min-height: 0;
			margin-top: calc(var(--hud-h, 118px) + 4px);
		}
		/* the HUD in the same place whichever page you came from (the map's own CSS moves it otherwise) */
		:global(body.home-editor .hud.float > .wrap) {
			margin: 8px 0 0 16px !important;
			max-width: min(540px, calc(100vw - 420px)) !important;
		}
		.top,
		.chips,
		.dock {
			grid-column: 2;
			background: var(--card);
		}
		.top {
			grid-row: 1;
			padding-top: 10px;
			border-left: 1px solid var(--line);
		}
		.chips {
			grid-row: 2;
			flex-wrap: wrap;
			border-left: 1px solid var(--line);
		}
		.dock {
			grid-row: 3;
			max-height: none;
			min-height: 0;
			border-top: 0;
			border-left: 1px solid var(--line);
			box-shadow: none;
		}
		.cards {
			display: grid;
			grid-template-columns: repeat(3, minmax(0, 1fr));
			overflow: visible;
		}
		.card88 {
			width: auto;
		}
		.pop {
			right: 392px;
		}
	}
</style>
