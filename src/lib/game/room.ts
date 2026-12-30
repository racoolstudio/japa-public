/**
 * Japa Home: the pure room logic (HOME-SPEC §2.1, §4, §5, §6.4 numbers). No Three.js, no DOM.
 * Server and client run the same `canPlace`, `homeFx` and `styleOf`, so they cannot drift.
 * Imports config.ts, home.ts, places.ts and types.ts only; never engine.ts (engine.ts imports this).
 *
 * Inputs are plain data: the HomeState fields plus the PlayerState fields a function needs.
 * Money is in minor units of the player's currency; `at` is [x, z, r] in 0.5 m cells (homeTypes.ts).
 * Piece ids: real ids ≥ 1 (server), batch tmp ids < 0 (client ghosts); 0 is treated as a ghost too.
 *
 * ── Engine: actions (all throw HomeError, a GameError with .status 400, or 409 for a stale rev) ──
 *   parseHomeAction(json: unknown): HomeAction             the ?/home guard: ≤ 4 KB, integers, known keys, no extra fields
 *   runHomeAction(p, ctx, a): HomeChange                   dispatches the five actions below, on a clone
 *     applyHomeOps(p, ctx, ops, rev | null): HomeChange    homeEdit: final-state validation, prices, ids, auto-place, finishes,
 *                                                          delivery vibes, checklist +10. rev null = no stale check (legacy)
 *     sellPiece(p, ctx, id) / tidy(p, ctx) / japaSale(p, ctx) / buyFurnitureLegacy(p, ctx, key)
 *   applyHomeChange(p, ch): LogLine[]                      commits pieces, rooms, nextPieceId, furniture, cash, vibes, cooldowns
 *   HomeCtx = { now, placeIds?: PLACES[p.city] ids, policy?, netWorthNaira?: major naira, fx?: (cur) => naira per unit }
 *   japaSaleValue(p, ctx?): number                         the Japa desk card's "adds ₦X"
 *
 * ── Engine: lifecycle (mutate p in place; return log lines) ──
 *   initHome(p, now)                 newPlayer: room for p.city + starters, auto-placed
 *   migrateHome(s, now)              withDefaults, BEFORE anything defaults s.pieces; runs only when s.pieces === undefined.
 *                                    Pass a stable now (s.lastTickAt) so in-memory reads match the save.
 *   syncHome(p, now): boolean        withDefaults, right after migrateHome: creates/re-lays rooms[p.city] if city or housing
 *                                    changed without the hooks (dev-set); no-op otherwise. Also fitShells(p): a piece on a
 *                                    cell a shell's newer fixed prop now takes (update 3's kitchens) goes to its box, once
 *   takeMigrationLog(p)              next tick: the one-time "now 3D" (+ customs) lines; clears the flags
 *   rehome(p, { evicted?, now?, city?, housing? })   move / eviction, after p.housing is set; no-op when the shell already
 *                                    matches. city/housing default to p.city/p.housing (fly re-lays a Nigerian city whose lease ended)
 *   finishesOf(room) · shellFinishes(city, shell) · applyFinishes(p, city, f) · finishStyle(city, shell, f)
 *                                    PROPERTY-SPEC §1.4: an owned home keeps its five finish fields while you do not live there
 *   onTravel(p, now) / onFly(p, now) / onDeport(p, now)   after p.city and p.housing are set
 *   claimChecklist(p)                after move: pays the checklist +10 once if it just completed
 *   chargeFuel(p, policy, nextDue)   rent loop, after rent and the other bills; nextDue = this due + WEEK_MS; cash only;
 *                                    nothing while the gen is on standby (fuelNeeded false)
 *   refuel(p, policy, now, nextDue, reserve)   every tick after the rent loop, and after a home edit: a needed gen
 *                                    out of fuel comes back on, pro rata, once cash covers it and leaves `reserve`
 *   touchRoom(p, city?)              after any other write: rev++, Style, fx cache, p.furniture
 *   legacyView(p): string[]          denorm: p.furniture (non-starter, non-utility keys in p.city; any HOME_ITEMS key)
 *
 * ── Engine: effects and power (placed pieces in p.city only) ──
 *   homeFx(p, policy?, now?): HomeEffects    cached per (city, rev, housing, phase, policy, genOn); homeFxFresh skips the cache
 *   power(p, policy?, now?): PowerInfo        per-appliance pw, sources (on, standby), fuelNeeded, and the UI lines ("Fridge · 25 % (light 6 h a day)").
 *                                            A gen is on standby (no fuel, still counts) when solar/inverter already carry all it could.
 *   fuelCost(p, policy?) · fuelNeeded(p, policy?) · gridHoursOf(city, housing, policy?) · genOn(room, now) · lightOn(city, housing, policy, t)
 *   cookerOf(p, policy?, now?): Cooker | null   update 3: what "Cook at home" cooks on (COOKERS: your gas cooker or kerosene
 *                                            stove, the room's kitchen, a powered air fryer, else Tunde's or the corridor's stove
 *                                            for ₦300 kerosene); null refuses the cook · noStoveText(city, cur)
 *
 * ── UI / editor (client) ──
 *   placeInput(p, city): PlaceInput · canPlace(input, piece, at): PlaceResult · validateHome(input)
 *   turnPiece(input, piece, at) · suggestSpot(input, key, near?) · autoPlace(s, city, { ids?, near?, budget? })
 *                                    autoPlace counts its work (PLACE_BUDGET, deterministic): past it the rest stays boxed
 *   cellsOf(key, at) · footprint(item, r) · FRONT · shapeOf(city, housing) · resolveShape · zoneAt · rankOf · housingKey · housingRoom
 *   draftView(s, city): StyleInput → styleOf(view): StyleResult (score, parts, info) · roomHints(view): top 3
 *   checklist(p): Checklist · soldAt(shops, city) · defaultRoom(city, housing)
 *   roomView(p, { city?, now?, policy? }): RoomView | null   public-safe: no money, no boxed pieces; ?city= checked (§8)
 *   validRoomView(x): RoomView | null                       the viewer's guard for JSON from /api/room
 *   lightingAt(city, t, winter?) · localHour(city, t)
 *
 * ── Data ── ROOM_SHAPES (9) · HOUSING_ROOM (24) · CITY_ORDER · CITY_NAME · CITY_CURRENCY · isCity · isDoorKind · isWindowKind · fnv1a
 */
import { ABROAD_HOUSING, CURRENCY, degreeClass, FX_BASE, HOUR, LAGOS_UTC_OFFSET_MS, WEEK_MS } from './config.ts';
import { PLACES } from './places.ts';
import { GameError, isNgCity } from './types.ts';
import type { City, Currency, LogLine, PlayerState } from './types.ts';
import {
	FLOOR_CATALOG,
	HARMONY,
	HOME,
	LEGACY_KEYS,
	PAINT_CATALOG,
	RESALE,
	SET_NAMES,
	finishPrice,
	floorOf,
	homePrice,
	itemOf,
	layerOf,
	paintOf,
	HOME_CATALOG,
	type HomeFinish,
	type HomeFx,
	type HomeItem,
	type SetKey
} from './home.ts';
import type { At, FixedProp, HomeAction, HomeOp, HomeRoom, HomeState, HousingRoom, Layer, OpeningKind, Piece, Rank, RoomShape, RoomView, Rot, Zone } from './homeTypes.ts';

// ---------- errors, hashing, money ----------

/** A GameError with an HTTP status: 400 for rule failures, 409 for a stale `rev`. */
export class HomeError extends GameError {
	status: 400 | 409;
	constructor(message: string, status: 400 | 409 = 400) {
		super(message);
		this.name = 'HomeError';
		this.status = status;
	}
}
const badPlan = () => new HomeError('Bad plan.');

/** FNV-1a 32-bit, the same algorithm as engine.hash32 (which is not exported). */
export function fnv1a(s: string): number {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return h >>> 0;
}

export const CITY_ORDER: readonly City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
export const CITY_NAME: Record<City, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' };
export const CITY_CURRENCY: Record<City, Currency> = { lagos: 'NGN', abuja: 'NGN', ph: 'NGN', london: 'GBP', toronto: 'CAD', houston: 'USD' };

/** Same output as engine.fmtMoney. */
function fmt(minor: number, cur: Currency): string {
	const sym = CURRENCY[cur].symbol;
	const major = minor / 100;
	if (cur === 'NGN') return `${sym}${Math.round(major).toLocaleString('en-NG')}`;
	return `${sym}${major.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const cap1 = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const r4 = (x: number) => Math.round(x * 10_000) / 10_000;
const own = <T>(t: Readonly<Record<string, T>> | undefined, k: string | undefined): T | undefined => (t && k && Object.hasOwn(t, k) ? t[k] : undefined);

// ---------- player-facing input types ----------

/** The fields every home function may read. PlayerState & HomeState satisfies it. */
export type HomePlayer = HomeState &
	Pick<PlayerState, 'city' | 'housing' | 'phase' | 'currency' | 'cash' | 'savings' | 'vibes' | 'milestones' | 'homes' | 'jet' | 'detainedUntil' | 'vacationUntil' | 'cooldowns' | 'rentDueAt'>;

export interface HomeCtx {
	now: number;
	/** place ids of the player's city (players.ts sets it); absent = shop rule skipped, like buyCloth */
	placeIds?: string[];
	/** this week's governor policy key, Lagos only */
	policy?: string | null;
	/** net worth in naira, major units (engine: netWorthNaira(p, now) / 100); absent = cash + savings at FX_BASE */
	netWorthNaira?: number;
	/** naira per one unit of `cur` (engine: fxRate); absent = FX_BASE, deterministic */
	fx?: (cur: Currency) => number;
}

/** What an action did. `cash` and `vibes` are deltas; `cooldowns` are keys to set. */
export interface HomeChange {
	home: HomeState;
	cash: number;
	vibes: number;
	cooldowns: Record<string, number>;
	logs: LogLine[];
	/** tmp id → real id for the pieces bought in this batch */
	ids: Record<number, number>;
}

export type PlaceResult = { ok: true } | { ok: false; reason: string };

/** Minimal piece shape for placement checks. RoomView pieces and Piece both fit. */
export interface PieceLike {
	id: number;
	key: string;
	at: At | null;
	city?: City;
}
/** What canPlace / validateHome need: a RoomView, or `placeInput(p, city)`. */
export interface PlaceInput {
	city: City;
	housing: string;
	pieces: readonly PieceLike[];
}

// ---------- shapes (§4) ----------

const F = (key: string, x: number, z: number, r: Rot, fp: [number, number] = [0, 0]): FixedProp => ({ key, at: [x, z, r], fp });

/**
 * The 9 base shapes. `shapeOf(city, housing)` applies the variant patch and swaps window kinds.
 * Fixed-prop `fp` is the occupied extent after rotation; fp [0, 0] props are visual only.
 */
export const ROOM_SHAPES: Record<string, RoomShape> = {
	corner: {
		w: 7, d: 6, ceiling: 2.8, par: 16,
		zones: [
			{ zone: 'mine', x: 0, z: 2, w: 3, d: 4 },
			{ zone: 'host', x: 0, z: 0, w: 7, d: 6 }
		],
		walls: [],
		openings: [
			{ kind: 'louvre', seg: [[3, 0], [5, 0]] },
			{ kind: 'door', seg: [[4, 6], [6, 6]], main: true }
		],
		fixed: [
			F('hostFoam', 3, 0, 0, [4, 4]),
			F('hostTvStool', 6, 5, 2, [1, 1]),
			// the wig stand stood at the foam's foot (6,4): a sleeper's legs went through its pole on screen. Now by the
			// foam's head, out of the way, in Tunde's half
			F('wigStand', 2, 1, 0, [1, 1]),
			F('clothesline', 0, 0, 0),
			F('tapeOutline', 0, 2, 0),
			// update 3: Tunde's kerosene stove by the door, on a tray with a keg. You cook on it for a little kerosene
			F('hostStove', 3, 5, 2, [1, 1])
		],
		hooks: []
	},
	couch: {
		w: 8, d: 7, ceiling: 2.6, par: 16,
		zones: [
			{ zone: 'mine', x: 0, z: 3, w: 3, d: 4 },
			{ zone: 'host', x: 0, z: 0, w: 8, d: 7 }
		],
		walls: [],
		openings: [
			{ kind: 'sash', seg: [[5, 0], [7, 0]] },
			{ kind: 'door', seg: [[5, 7], [7, 7]], main: true }
		],
		// the host's sofa is your bed; update 3: the host's fitted kitchen on the east wall
		fixed: [F('hostSofa', 0, 0, 0, [5, 2]), F('fittedKitchen', 7, 0, 1, [1, 3])],
		hooks: []
	},
	ngRoom: {
		w: 8, d: 7, ceiling: 2.7, par: 40, corridorMax: 3,
		zones: [
			{ zone: 'out', x: 0, z: 0, w: 2, d: 7 },
			{ zone: 'room', x: 2, z: 0, w: 6, d: 7 }
		],
		walls: [[[2, 0], [2, 7]]],
		openings: [
			{ kind: 'louvre', seg: [[5, 0], [7, 0]] },
			{ kind: 'door', seg: [[2, 4], [2, 6]], main: true },
			{ kind: 'neighbourDoor', seg: [[0, 1], [0, 3]] },
			{ kind: 'neighbourDoor', seg: [[0, 5], [0, 7]] },
			// the shared toilet, with the "OCCUPIED" plate
			{ kind: 'toiletDoor', seg: [[0, 0], [2, 0]] }
		],
		fixed: [
			F('meterOld', 1, 3, 1),
			F('extensionBox', 7, 6, 1),
			F('neighbourSlippers', 0, 1, 3),
			F('clothesline', 1, 0, 2),
			// update 3: the corridor kitchen, a bench with two kerosene stoves against the wall between the neighbours' doors.
			// One cell (0,4): the corridor keeps its three places and a way to the toilet past it
			F('sharedKitchen', 0, 4, 3, [1, 1])
		],
		hooks: [[5, 3]]
	},
	selfcon: {
		w: 12, d: 10, ceiling: 2.8, par: 56,
		zones: [
			{ zone: 'room', x: 0, z: 0, w: 8, d: 8 },
			{ zone: 'kitchen', x: 8, z: 0, w: 4, d: 4 },
			{ zone: 'bath', x: 8, z: 4, w: 4, d: 4 },
			{ zone: 'out', x: 0, z: 8, w: 12, d: 2 }
		],
		walls: [[[8, 0], [8, 8]], [[8, 4], [12, 4]], [[0, 8], [12, 8]]],
		openings: [
			{ kind: 'louvre', seg: [[2, 0], [5, 0]] },
			{ kind: 'louvre', seg: [[0, 2], [0, 5]] },
			{ kind: 'louvre', seg: [[9, 0], [11, 0]] },
			{ kind: 'arch', seg: [[8, 1], [8, 3]] },
			{ kind: 'door', seg: [[8, 5], [8, 7]] },
			{ kind: 'ironDoor', seg: [[5, 8], [7, 8]], main: true }
		],
		// update 3: the kitchenette (a table with a shelf of pots and the water drum) on the kitchen's east wall; the burner is yours
		fixed: [F('counterSink', 8, 0, 0, [4, 1]), F('wc', 10, 6, 2, [2, 2]), F('tap', 11, 4, 1, [1, 1]), F('meterBox', 0, 6, 3, [1, 1]), F('kitchenette', 11, 1, 1, [1, 3])],
		hooks: [[4, 4]]
	},
	flat: {
		w: 18, d: 14, ceiling: 3.0, par: 75,
		zones: [
			{ zone: 'room', x: 0, z: 0, w: 10, d: 8 }, // living
			{ zone: 'bed', x: 10, z: 0, w: 8, d: 8 },
			{ zone: 'kitchen', x: 0, z: 8, w: 6, d: 4 },
			{ zone: 'room', x: 6, z: 8, w: 8, d: 4 }, // hall
			{ zone: 'bath', x: 14, z: 8, w: 4, d: 4 },
			{ zone: 'out', x: 0, z: 12, w: 18, d: 2 } // balcony
		],
		// living and hall are open plan (no wall at z = 8 for x 6–10); otherwise the hall, kitchen and bath were unreachable
		walls: [[[10, 0], [10, 8]], [[0, 8], [6, 8]], [[10, 8], [18, 8]], [[6, 8], [6, 12]], [[14, 8], [14, 12]], [[0, 12], [18, 12]]],
		openings: [
			{ kind: 'slider', seg: [[2, 0], [5, 0]] },
			{ kind: 'slider', seg: [[6, 0], [9, 0]] },
			{ kind: 'slider', seg: [[12, 0], [16, 0]] },
			{ kind: 'slider', seg: [[0, 1], [0, 4]] },
			{ kind: 'louvre', seg: [[0, 9], [0, 11]] },
			{ kind: 'door', seg: [[0, 5], [0, 7]], main: true },
			{ kind: 'door', seg: [[10, 5], [10, 7]] },
			{ kind: 'arch', seg: [[6, 9], [6, 11]] },
			{ kind: 'door', seg: [[14, 9], [14, 11]] },
			{ kind: 'slider', seg: [[7, 12], [10, 12]] }
		],
		fixed: [F('kitchenCounter', 0, 8, 0, [6, 1]), F('wc', 17, 8, 3, [1, 1]), F('shower', 16, 10, 0, [2, 2])],
		hooks: [[5, 4], [14, 4], [10, 10]]
	},
	sharedRoom: {
		w: 8, d: 8, ceiling: 2.5, par: 36,
		zones: [
			{ zone: 'room', x: 0, z: 0, w: 4, d: 8 },
			{ zone: 'host', x: 4, z: 0, w: 4, d: 8 }
		],
		walls: [],
		openings: [
			{ kind: 'sash', seg: [[2, 0], [6, 0]] },
			{ kind: 'door', seg: [[1, 8], [3, 8]], main: true }
		],
		// update 3: a fitted kitchenette (hob, sink, kettle, under-counter fridge) on your side's west wall
		fixed: [F('roommateBed', 5, 0, 0, [3, 5]), F('roommateDesk', 6, 6, 2, [2, 2]), F('roommateSuitcase', 4, 7, 0, [1, 1]), F('footballDuvet', 5, 0, 0), F('roommateFlag', 7, 3, 1), F('fittedKitchen', 0, 0, 3, [1, 3])],
		hooks: [[2, 4]]
	},
	abRoom: {
		w: 7, d: 8, ceiling: 2.5, par: 44,
		zones: [{ zone: 'room', x: 0, z: 0, w: 7, d: 8 }],
		walls: [],
		openings: [
			{ kind: 'sash', seg: [[2, 0], [5, 0]] },
			{ kind: 'door', seg: [[5, 8], [7, 8]], main: true }
		],
		// update 3: a fitted kitchenette on the east wall, away from the door
		fixed: [F('fittedKitchen', 6, 0, 1, [1, 3])],
		hooks: [[3, 4]]
	},
	basement: {
		w: 10, d: 8, ceiling: 2.1, par: 44,
		zones: [
			{ zone: 'kitchen', x: 2, z: 0, w: 4, d: 2 },
			{ zone: 'bath', x: 8, z: 0, w: 2, d: 4 },
			{ zone: 'room', x: 0, z: 0, w: 10, d: 8 }
		],
		walls: [[[8, 0], [8, 4]], [[8, 4], [10, 4]]],
		openings: [
			{ kind: 'egress', seg: [[6, 0], [8, 0]] },
			{ kind: 'door', seg: [[8, 2], [8, 4]] },
			{ kind: 'stairs', seg: [[0, 6], [0, 8]], main: true }
		],
		fixed: [F('furnace', 0, 0, 0, [2, 2]), F('counter', 2, 0, 0, [4, 1]), F('shower', 8, 0, 0, [2, 2]), F('wc', 9, 2, 3, [1, 1]), F('stairs', 0, 6, 1, [2, 2])],
		hooks: [[5, 4]]
	},
	studio: {
		w: 12, d: 9, ceiling: 2.6, par: 60,
		zones: [
			{ zone: 'room', x: 0, z: 0, w: 9, d: 9 },
			{ zone: 'kitchen', x: 9, z: 0, w: 3, d: 4 },
			{ zone: 'bath', x: 9, z: 4, w: 3, d: 5 }
		],
		walls: [[[9, 4], [9, 9]], [[9, 4], [12, 4]]],
		openings: [
			{ kind: 'sash', seg: [[2, 0], [6, 0]] },
			{ kind: 'sash', seg: [[0, 2], [0, 5]] },
			{ kind: 'door', seg: [[9, 6], [9, 8]] },
			{ kind: 'door', seg: [[6, 9], [8, 9]], main: true }
		],
		// the spec lists the shower only; a bathroom also gets a WC
		fixed: [F('counterHob', 9, 0, 0, [3, 1]), F('shower', 10, 7, 0, [2, 2]), F('wc', 11, 4, 2, [1, 1])],
		hooks: [[4, 4]]
	}
};

interface ShapePatch {
	d?: number;
	zones?: RoomShape['zones'];
	walls?: RoomShape['walls'];
	openings?: RoomShape['openings'];
	hooks?: RoomShape['hooks'];
	/** added to the base fixed props */
	fixed?: FixedProp[];
	/** base fixed props shown as another key in this variant (same place, same id): the Houston flat's fitted kitchen */
	swap?: Record<string, string>;
}
const POP = [F('popCornice', 0, 0, 0)];
const VARIANTS: Record<string, ShapePatch> = {
	'couch:london': { fixed: [F('radiator', 5, 0, 0, [2, 1])] },
	'couch:toronto': { fixed: [F('recliner', 6, 3, 1, [2, 2])] },
	// the TV sits below the host's kitchen (update 3)
	'couch:houston': { fixed: [F('bigTv', 7, 3, 1, [1, 2])] },
	'flat:lekki': { fixed: POP },
	'flat:maitama': { fixed: POP },
	'flat:oldGra': { fixed: POP },
	// Houston: the counter is a fitted American kitchen (electric hob, oven, fridge), plus the island
	'flat:sugarLand': { fixed: [F('kitchenIsland', 2, 10, 0, [2, 1])], swap: { kitchenCounter: 'fittedKitchen' } },
	'sharedRoom:thamesmead': { fixed: [F('radiator', 2, 0, 0, [2, 1])] },
	'abRoom:peckham': { fixed: [F('radiator', 2, 0, 0, [2, 1])] },
	'abRoom:northYork': { fixed: [F('baseboardHeater', 0, 0, 3)] },
	// the landlord's ceiling fan takes the only hook
	'abRoom:katy': { fixed: [F('acVent', 3, 0, 0), F('landlordFan', 3, 4, 0)], hooks: [] },
	'studio:croydon': { fixed: [F('radiator', 3, 0, 0, [2, 1]), F('julietRail', 0, 2, 3)] },
	// Toronto bachelor: 12×11 with a balcony; the S opening is the balcony slider, so the main door moves to W z6–8
	'studio:bachelor': {
		d: 11,
		zones: [
			{ zone: 'room', x: 0, z: 0, w: 9, d: 9 },
			{ zone: 'kitchen', x: 9, z: 0, w: 3, d: 4 },
			{ zone: 'bath', x: 9, z: 4, w: 3, d: 5 },
			{ zone: 'out', x: 0, z: 9, w: 12, d: 2 }
		],
		walls: [[[9, 4], [9, 9]], [[9, 4], [12, 4]], [[0, 9], [12, 9]]],
		openings: [
			{ kind: 'sash', seg: [[2, 0], [6, 0]] },
			{ kind: 'sash', seg: [[0, 2], [0, 5]] },
			{ kind: 'door', seg: [[9, 6], [9, 8]] },
			{ kind: 'door', seg: [[0, 6], [0, 8]], main: true },
			{ kind: 'slider', seg: [[3, 9], [7, 9]] }
		]
	}
};

/** All 24 housing keys (§4). gridHours 24 = power always on (abroad). */
export const HOUSING_ROOM: Record<City, Record<string, HousingRoom>> = {
	lagos: {
		squat: { shape: 'corner', variant: 'bariga', window: 'louvre', bars: true, gridHours: 8, paint: 'distemper', floor: 'cement', view: 'zinc roofs, black water tank on a stand' },
		facemeface: { shape: 'ngRoom', variant: 'mushin', window: 'louvre', bars: true, gridHours: 6, paint: 'distemper', floor: 'cement', flavour: 'damp', view: "neighbour's wall 1 m away, a strip of sky" },
		selfcon: { shape: 'selfcon', variant: 'yaba', window: 'louvre', bars: true, gridHours: 12, paint: 'distemper', floor: 'ceramic', view: 'rooftops, minaret, overhead wires' },
		miniflat: { shape: 'flat', variant: 'lekki', window: 'slider', gridHours: 20, paint: 'cream', floor: 'porcelain', flavour: 'flood', view: 'lagoon and a cable-stayed bridge' }
	},
	abuja: {
		squat: { shape: 'corner', variant: 'nyanya', window: 'louvre', gridHours: 10, paint: 'distemper', floor: 'cement', view: 'dusty road, hills' },
		kubwa: { shape: 'ngRoom', variant: 'kubwa', window: 'louvre', gridHours: 10, paint: 'distemper', floor: 'cement', view: 'red earth, unfinished blocks' },
		wuseFlat: { shape: 'selfcon', variant: 'wuse', window: 'louvre', gridHours: 16, paint: 'cream', floor: 'ceramic', view: 'market roofs, distant rock' },
		maitama: { shape: 'flat', variant: 'maitama', window: 'slider', gridHours: 20, paint: 'cream', floor: 'porcelain', view: 'rock and a green ridge' }
	},
	ph: {
		squat: { shape: 'corner', variant: 'rumuokoro', window: 'louvre', gridHours: 6, paint: 'distemper', floor: 'cement', flavour: 'soot', view: 'haze' },
		dline: { shape: 'ngRoom', variant: 'dline', window: 'louvre', gridHours: 6, paint: 'distemper', floor: 'cement', flavour: 'soot', view: 'haze; flare glow at night' },
		gra: { shape: 'selfcon', variant: 'gra', window: 'louvre', gridHours: 14, paint: 'cream', floor: 'ceramic', view: 'palms, oil-company fence' },
		oldGra: { shape: 'flat', variant: 'oldGra', window: 'slider', gridHours: 18, paint: 'cream', floor: 'terrazzo', view: 'big compound, generator house' }
	},
	london: {
		couch: { shape: 'couch', variant: 'london', window: 'sash', gridHours: 24, paint: 'magnolia', floor: 'carpetBeige', view: 'brick terrace backs; rain on 55 % of days' },
		shared: { shape: 'sharedRoom', variant: 'thamesmead', window: 'sash', gridHours: 24, paint: 'magnolia', floor: 'carpetBeige', view: 'tower blocks' },
		room: { shape: 'abRoom', variant: 'peckham', window: 'sash', gridHours: 24, paint: 'magnolia', floor: 'carpetBeige', flavour: 'mould', view: 'chimney pots, a fox on the fence' },
		studio: { shape: 'studio', variant: 'croydon', window: 'sash', gridHours: 24, paint: 'magnolia', floor: 'laminate', view: 'tram line, towers' }
	},
	toronto: {
		couch: { shape: 'couch', variant: 'toronto', window: 'picture', gridHours: 24, paint: 'magnolia', floor: 'laminate', view: 'houses; snow in winter' },
		basement: { shape: 'basement', variant: 'scarborough', window: 'egress', gridHours: 24, paint: 'magnolia', floor: 'laminate', flavour: 'dark', view: 'snowbank; boots pass every ~20 s' },
		room: { shape: 'abRoom', variant: 'northYork', window: 'picture', gridHours: 24, paint: 'magnolia', floor: 'laminate', view: 'condo towers, a needle-shaped tower' },
		bachelor: { shape: 'studio', variant: 'bachelor', window: 'picture', gridHours: 24, paint: 'magnolia', floor: 'laminate', view: 'skyline and the lake' }
	},
	houston: {
		couch: { shape: 'couch', variant: 'houston', window: 'blinds', gridHours: 24, paint: 'magnolia', floor: 'carpetBeige', view: 'parking lot, palm, heat haze' },
		shared: { shape: 'sharedRoom', variant: 'alief', window: 'blinds', gridHours: 24, paint: 'magnolia', floor: 'carpetBeige', view: 'the complex pool' },
		room: { shape: 'abRoom', variant: 'katy', window: 'blinds', gridHours: 24, paint: 'magnolia', floor: 'carpetBeige', view: 'suburban cul-de-sac' },
		apt: { shape: 'flat', variant: 'sugarLand', window: 'blinds', gridHours: 24, paint: 'magnolia', floor: 'laminate', view: 'pool, palms, freeway sign' }
	}
};
const AREA: Record<string, string> = { bariga: 'Bariga', nyanya: 'Nyanya', rumuokoro: 'Rumuokoro', london: 'London', toronto: 'Toronto', houston: 'Houston' };

const DOOR_KINDS: ReadonlySet<OpeningKind> = new Set<OpeningKind>(['door', 'ironDoor', 'arch', 'neighbourDoor', 'toiletDoor', 'stairs']);
const WINDOW_KINDS: ReadonlySet<OpeningKind> = new Set<OpeningKind>(['louvre', 'sash', 'slider', 'picture', 'blinds', 'egress']);
export const isWindowKind = (k: OpeningKind) => WINDOW_KINDS.has(k);
export const isDoorKind = (k: OpeningKind) => DOOR_KINDS.has(k);

/** Valid housing key for the city (unknown keys fall back to the first, like housingOf). */
export function housingKey(city: City, housing: string): string {
	const t = ABROAD_HOUSING[city];
	return Object.hasOwn(t, housing) ? housing : Object.keys(t)[0];
}
export const housingRoom = (city: City, housing: string): HousingRoom => HOUSING_ROOM[city][housingKey(city, housing)];
export function rankOf(city: City, housing: string): Rank {
	const i = Object.keys(ABROAD_HOUSING[city]).indexOf(housing);
	return (i < 0 ? 0 : Math.min(3, i)) as Rank;
}

const onOuter = (seg: [[number, number], [number, number]], w: number, d: number) =>
	(seg[0][1] === seg[1][1] && (seg[0][1] === 0 || seg[0][1] === d)) || (seg[0][0] === seg[1][0] && (seg[0][0] === 0 || seg[0][0] === w));

const shapeCache = new Map<string, RoomShape>();
/** A base shape with its variant patch applied. Abroad housings (sash/picture/blinds) swap every outer
 *  window to their kind; Nigerian housings keep the shape's louvres and sliders; egress stays egress. */
export function resolveShape(shapeKey: string, variant: string, window: OpeningKind): RoomShape {
	const id = `${shapeKey}:${variant}:${window}`;
	const hit = shapeCache.get(id);
	if (hit) return hit;
	const base = own(ROOM_SHAPES, shapeKey) ?? ROOM_SHAPES.abRoom;
	const p = own(VARIANTS, `${shapeKey}:${variant}`) ?? {};
	const d = p.d ?? base.d;
	const swap = window === 'sash' || window === 'picture' || window === 'blinds';
	const openings = (p.openings ?? base.openings).map((o) => ({
		...o,
		kind: swap && WINDOW_KINDS.has(o.kind) && o.kind !== 'egress' && onOuter(o.seg, base.w, d) ? window : o.kind
	}));
	const swapKeys = p.swap ?? {};
	const baseFixed = base.fixed.map((f) => (Object.hasOwn(swapKeys, f.key) ? { ...f, key: swapKeys[f.key] } : f));
	const s: RoomShape = { ...base, d, zones: p.zones ?? base.zones, walls: p.walls ?? base.walls, openings, hooks: p.hooks ?? base.hooks, fixed: [...baseFixed, ...(p.fixed ?? [])] };
	shapeCache.set(id, s);
	return s;
}
/** The resolved shape of a housing (cached; treat as read-only). */
export function shapeOf(city: City, housing: string): RoomShape {
	const hr = housingRoom(city, housing);
	return resolveShape(hr.shape, hr.variant, hr.window);
}
/**
 * Fixed props you can use at home (SIM-SPEC §3.3: the host's foam, the shared hob, the shower...)
 * have no piece id of their own; `useHome` and the room's picking name them by their index in
 * shapeOf(city, housing).fixed: FIXED_ID_BASE - index (ghosts in the editor use -1 .. -64).
 */
export const FIXED_ID_BASE = -1000;
export const fixedPieceId = (index: number) => FIXED_ID_BASE - index;
export const isFixedPieceId = (id: number) => Number.isInteger(id) && id <= FIXED_ID_BASE;
/** the fixed prop behind a fixed piece id in this housing, or null */
export function fixedPieceOf(city: City, housing: string, id: number): FixedProp | null {
	if (!isFixedPieceId(id)) return null;
	return shapeOf(city, housing).fixed[FIXED_ID_BASE - id] ?? null;
}
/**
 * A piece you can use in your room in `p.city` (SIM-SPEC §3.4): one of your pieces placed in this
 * city, or a fixed prop of this room (by its fixed id). Null when it is boxed, elsewhere or unknown.
 */
export function homePieceOf(p: Pick<HomeState, 'pieces'> & Pick<PlayerState, 'city' | 'housing'>, id: number): { key: string; at: At; fixed: boolean } | null {
	if (isFixedPieceId(id)) {
		const f = fixedPieceOf(p.city, p.housing, id);
		return f ? { key: f.key, at: f.at, fixed: true } : null;
	}
	const pc = p.pieces.find((x) => x.id === id);
	return pc && pc.at && pc.city === p.city ? { key: pc.key, at: pc.at, fixed: false } : null;
}
export function zoneAt(shape: RoomShape, x: number, z: number): Zone {
	for (const r of shape.zones) if (x >= r.x && x < r.x + r.w && z >= r.z && z < r.z + r.d) return r.zone;
	return 'room';
}

// ---------- geometry ----------

/** Wall/edge direction r: 0 N, 1 E, 2 S, 3 W. */
const DX = [0, 1, 0, -1];
const DZ = [-1, 0, 1, 0];
/** A piece at rotation r faces this way (r 0 → +z). */
export const FRONT: readonly (readonly [number, number])[] = [[0, 1], [-1, 0], [0, -1], [1, 0]];

interface Geo {
	shape: RoomShape;
	w: number;
	d: number;
	zone: Zone[];
	fixedKey: (string | null)[];
	/** fixed but walkable (the stairs) */
	pass: Uint8Array;
	hWall: Uint8Array;
	vWall: Uint8Array;
	hOpen: Int16Array;
	vOpen: Int16Array;
	/** inside cells next to each opening */
	front: number[][];
	passOpen: boolean[];
	doorFront: Uint8Array;
	winFront: Uint8Array;
	mainFront: number[];
	toiletFront: number[];
	hooks: Set<number>;
	hasBath: boolean;
	hasBed: boolean;
}
const geoCache = new WeakMap<RoomShape, Geo>();
function forEdges(seg: [[number, number], [number, number]], fn: (h: boolean, a: number, b: number) => void) {
	const [[x1, z1], [x2, z2]] = seg;
	if (z1 === z2) for (let x = Math.min(x1, x2); x < Math.max(x1, x2); x++) fn(true, x, z1);
	else if (x1 === x2) for (let z = Math.min(z1, z2); z < Math.max(z1, z2); z++) fn(false, x1, z);
}
function geoOf(sh: RoomShape): Geo {
	const hit = geoCache.get(sh);
	if (hit) return hit;
	const { w, d } = sh;
	const n = w * d;
	const inG = (x: number, z: number) => x >= 0 && z >= 0 && x < w && z < d;
	const zone: Zone[] = [];
	for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) zone.push(zoneAt(sh, x, z));
	const fixedKey: (string | null)[] = new Array(n).fill(null);
	const pass = new Uint8Array(n);
	for (const f of sh.fixed)
		for (let z = f.at[1]; z < f.at[1] + f.fp[1]; z++)
			for (let x = f.at[0]; x < f.at[0] + f.fp[0]; x++)
				if (inG(x, z)) {
					fixedKey[z * w + x] = f.key;
					if (f.key === 'stairs') pass[z * w + x] = 1;
				}
	const hWall = new Uint8Array(w * (d + 1));
	const vWall = new Uint8Array((w + 1) * d);
	const hOpen = new Int16Array(w * (d + 1)).fill(-1);
	const vOpen = new Int16Array((w + 1) * d).fill(-1);
	for (let x = 0; x < w; x++) hWall[x] = hWall[d * w + x] = 1;
	for (let z = 0; z < d; z++) vWall[z * (w + 1)] = vWall[z * (w + 1) + w] = 1;
	for (const seg of sh.walls)
		forEdges(seg, (h, a, b) => {
			if (h && a >= 0 && a < w && b >= 0 && b <= d) hWall[b * w + a] = 1;
			if (!h && a >= 0 && a <= w && b >= 0 && b < d) vWall[b * (w + 1) + a] = 1;
		});
	const front: number[][] = [];
	const passOpen: boolean[] = [];
	const doorFront = new Uint8Array(n);
	const winFront = new Uint8Array(n);
	let mainFront: number[] = [];
	const toiletFront: number[] = [];
	sh.openings.forEach((o, i) => {
		const cells: number[] = [];
		let interior = true;
		forEdges(o.seg, (h, a, b) => {
			const pair: [number, number][] = h ? [[a, b - 1], [a, b]] : [[a - 1, b], [a, b]];
			if (h && a >= 0 && a < w && b >= 0 && b <= d) hOpen[b * w + a] = i;
			if (!h && a >= 0 && a <= w && b >= 0 && b < d) vOpen[b * (w + 1) + a] = i;
			for (const [x, z] of pair) {
				if (inG(x, z)) cells.push(z * w + x);
				else interior = false;
			}
		});
		front.push(cells);
		const walk = DOOR_KINDS.has(o.kind) || (o.kind === 'slider' && interior);
		passOpen.push(walk);
		for (const c of cells) {
			if (walk) doorFront[c] = 1;
			if (WINDOW_KINDS.has(o.kind)) winFront[c] = 1;
		}
		if (o.main) mainFront = cells;
		if (o.kind === 'toiletDoor') toiletFront.push(...cells);
	});
	const hooks = new Set(sh.hooks.filter(([x, z]) => inG(x, z)).map(([x, z]) => z * w + x));
	const g: Geo = { shape: sh, w, d, zone, fixedKey, pass, hWall, vWall, hOpen, vOpen, front, passOpen, doorFront, winFront, mainFront, toiletFront, hooks, hasBath: zone.includes('bath'), hasBed: zone.includes('bed') };
	geoCache.set(sh, g);
	return g;
}
const inGrid = (g: Geo, x: number, z: number) => x >= 0 && z >= 0 && x < g.w && z < g.d;
/** Edge of cell (x, z) in wall direction r: is it a wall, and which opening (−1 = none) sits on it. */
function edgeAt(g: Geo, x: number, z: number, r: number): { wall: boolean; open: number } {
	if (r === 0) return { wall: g.hWall[z * g.w + x] === 1, open: g.hOpen[z * g.w + x] };
	if (r === 2) return { wall: g.hWall[(z + 1) * g.w + x] === 1, open: g.hOpen[(z + 1) * g.w + x] };
	if (r === 3) return { wall: g.vWall[z * (g.w + 1) + x] === 1, open: g.vOpen[z * (g.w + 1) + x] };
	return { wall: g.vWall[z * (g.w + 1) + x + 1] === 1, open: g.vOpen[z * (g.w + 1) + x + 1] };
}
/** Can you walk from cell (x, z) one step in direction r? */
function canStep(g: Geo, x: number, z: number, r: number): boolean {
	if (!inGrid(g, x + DX[r], z + DZ[r])) return false;
	const e = edgeAt(g, x, z, r);
	return !e.wall || (e.open >= 0 && g.passOpen[e.open]);
}
const stepCache = new WeakMap<Geo, Int32Array>();
/** canStep as a table: steps[c * 4 + r] = the cell one step from c in direction r, or −1 (walls, the grid edge). */
function stepsOf(g: Geo): Int32Array {
	let t = stepCache.get(g);
	if (!t) {
		t = new Int32Array(g.w * g.d * 4).fill(-1);
		for (let z = 0; z < g.d; z++)
			for (let x = 0; x < g.w; x++)
				for (let r = 0; r < 4; r++) if (canStep(g, x, z, r)) t[(z * g.w + x) * 4 + r] = (z + DZ[r]) * g.w + x + DX[r];
		stepCache.set(g, t);
	}
	return t;
}

/** Footprint at rotation r (odd r swaps w and d). */
export function footprint(it: Pick<HomeItem, 'fp'>, r: Rot): [number, number] {
	return r % 2 ? [it.fp[1], it.fp[0]] : [it.fp[0], it.fp[1]];
}
/** Cells a piece covers: floor/rug/ceiling = its rectangle; wall = the cells it hangs in front of;
 *  window/utility = none (window front cells depend on the shape). */
export function cellsOf(key: string, at: At): [number, number][] {
	const it = itemOf(key);
	if (!it) return [];
	const layer = layerOf(it);
	const [x, z, r] = at;
	const out: [number, number][] = [];
	if (layer === 'window' || layer === 'utility') return out;
	if (layer === 'wall') {
		for (let i = 0; i < Math.max(1, it.fp[0]); i++) out.push(r % 2 ? [x, z + i] : [x + i, z]);
		return out;
	}
	const [fw, fd] = footprint(it, r);
	for (let dz = 0; dz < fd; dz++) for (let dx = 0; dx < fw; dx++) out.push([x + dx, z + dz]);
	return out;
}

// ---------- occupancy and the placement rules (§5.3 steps 5–11) ----------

const MSG = {
	fit: "It doesn't fit there.",
	mine: "This is Tunde's room. Your corner is the taped bit.",
	mineCouch: "This is their living room. Your corner is the bit by the door.",
	host: "That is your roommate's side.",
	overlap: 'Something is already there.',
	door: "Don't block the door. Fire service.",
	toilet: 'Leave a path to the toilet. The neighbours will riot.',
	corridor: 'The corridor is shared. Three things, maximum.',
	window: 'Too tall for in front of the window.',
	noWall: 'No wall there.',
	fanHook: 'Ceiling fans need a hook. It is in the middle.',
	noHook: 'There is no hook in this ceiling.',
	net: 'The net has to hang over a bed.',
	needWindow: 'That needs a window.',
	stale: 'Your room changed in another tab. Reloaded.',
	notYours: 'That is not yours.',
	unknown: 'No such thing in the shop.'
};
const mineMsg = (g: Geo) => (g.shape.fixed.some((f) => f.key === 'hostSofa') ? MSG.mineCouch : MSG.mine);
const hookMsg = (it: HomeItem) => (it.cat === 'cooling' ? MSG.fanHook : `The ${lc(it.name)} needs a hook. It is in the middle.`);
function zoneMsg(it: HomeItem): string {
	const z = it.z;
	if (z === 'O') return 'Generators live outside. Every year somebody forgets.';
	if (!z.includes('R') && z.includes('K')) return 'That belongs in the kitchen.';
	if (!z.includes('R') && z.includes('T')) return 'That belongs in the bathroom.';
	if (!z.includes('O') && !z.includes('K')) return 'That belongs in the room.';
	return 'That does not go there.';
}
const ZONE_LETTER: Record<string, Zone> = { R: 'room', B: 'bed', K: 'kitchen', T: 'bath', O: 'out', M: 'mine' };
const ALL_ZONES: Zone[] = ['room', 'bed', 'kitchen', 'bath', 'out', 'mine'];
const allowCache = new Map<string, Set<Zone>>();
/** Zones an item may cover. In a shape with no bath zone (ngRoom), 'T' items may use the room
 *  (the spec states this for the water heater; it is applied to every 'T' item). */
function allowedZones(g: Geo, it: HomeItem): Set<Zone> {
	const id = `${it.z}|${g.hasBath}`;
	let s = allowCache.get(id);
	if (!s) {
		s = new Set(it.z === '*' ? ALL_ZONES : [...it.z].map((c) => ZONE_LETTER[c]).filter((x): x is Zone => !!x));
		if (s.has('bath') && !g.hasBath) s.add('room');
		allowCache.set(id, s);
	}
	return s;
}
const isSleepFloor = (it: HomeItem) => layerOf(it) === 'floor' && (it.cat === 'sleep' || (it.fx.sleep ?? 0) > 0);
const hideH = (band: number) => (band ? 2.0 : 1.5); // a 1.9 m wardrobe hides a poster, not the AC above it

interface Ent {
	id: number;
	key: string;
	it: HomeItem;
	at: At;
	layer: Layer;
	cells: number[];
	slots: number[];
	out: boolean;
}
interface Occ {
	g: Geo;
	rank: Rank;
	floor: Int32Array;
	rug: Int32Array;
	ceil: Int32Array;
	wall: Map<number, number>;
	win: Map<number, number>;
	util: number;
	ent: Map<number, Ent>;
}
const newOcc = (g: Geo, rank: Rank): Occ => ({ g, rank, floor: new Int32Array(g.w * g.d), rug: new Int32Array(g.w * g.d), ceil: new Int32Array(g.w * g.d), wall: new Map(), win: new Map(), util: 0, ent: new Map() });
/** A well-formed `at`: three integers, r a quarter turn. Anything else covers no cell (and fails `check`). */
const validAt = (at: unknown): at is At =>
	Array.isArray(at) && at.length === 3 && Number.isInteger(at[0]) && Number.isInteger(at[1]) && (at[2] === 0 || at[2] === 1 || at[2] === 2 || at[2] === 3);
/** Occupancy arrays use 0 for "empty", so a piece with id 0 (a ghost) is stored under this sentinel. */
const GHOST_ID = -2_147_483_647;
const nz = (id: number) => (id === 0 ? GHOST_ID : id);
function makeEnt(g: Geo, rawId: number, key: string, it: HomeItem, at: At): Ent {
	const id = nz(rawId);
	const layer = layerOf(it);
	const ok = validAt(at);
	const [x, z, r]: At = ok ? at : [0, 0, 0];
	const cells: number[] = [];
	const slots: number[] = [];
	if (!ok) {
		// malformed input from a client: no cells; `check` reports it
	} else if (layer === 'wall') {
		const band = it.band === 'high' ? 1 : 0;
		for (let i = 0; i < Math.max(1, it.fp[0]); i++) {
			const cx = r % 2 ? x : x + i;
			const cz = r % 2 ? z + i : z;
			if (!inGrid(g, cx, cz)) continue;
			const c = cz * g.w + cx;
			cells.push(c);
			slots.push((c * 4 + r) * 2 + band);
		}
	} else if (layer === 'window') {
		if (x >= 0 && x < g.front.length) cells.push(...g.front[x]);
	} else if (layer !== 'utility') {
		const [fw, fd] = footprint(it, r);
		for (let dz = 0; dz < fd; dz++) for (let dx = 0; dx < fw; dx++) if (inGrid(g, x + dx, z + dz)) cells.push((z + dz) * g.w + x + dx);
	}
	const out = (layer === 'floor' || layer === 'rug') && cells.some((c) => g.zone[c] === 'out');
	return { id, key, it, at: ok ? at : [0, 0, 0], layer, cells, slots, out };
}
function addEnt(o: Occ, e: Ent) {
	if (e.layer === 'floor') for (const c of e.cells) o.floor[c] = e.id;
	else if (e.layer === 'rug') for (const c of e.cells) o.rug[c] = e.id;
	else if (e.layer === 'ceiling') for (const c of e.cells) o.ceil[c] = e.id;
	else if (e.layer === 'wall') for (const s of e.slots) o.wall.set(s, e.id);
	else if (e.layer === 'window') {
		if (e.cells.length) o.win.set(e.at[0], e.id);
	}
	else o.util = e.id;
	o.ent.set(e.id, e);
}
function removeEnt(o: Occ, e: Ent) {
	const clear = (a: Int32Array) => {
		for (const c of e.cells) if (a[c] === e.id) a[c] = 0;
	};
	if (e.layer === 'floor') clear(o.floor);
	else if (e.layer === 'rug') clear(o.rug);
	else if (e.layer === 'ceiling') clear(o.ceil);
	else if (e.layer === 'wall') for (const s of e.slots) (o.wall.get(s) === e.id ? o.wall.delete(s) : 0);
	else if (e.layer === 'window') (o.win.get(e.at[0]) === e.id ? o.win.delete(e.at[0]) : 0);
	else if (o.util === e.id) o.util = 0;
	o.ent.delete(e.id);
}

/** Steps 5–11 for one piece against everything already in `o`. Returns the reason, or null if it fits. */
function check(o: Occ, rawId: number, it: HomeItem, at: At): string | null {
	const id = nz(rawId);
	const g = o.g;
	const sh = g.shape;
	const layer = layerOf(it);
	if (!validAt(at)) return MSG.fit;
	const [x, z, r] = at;
	const allow = allowedZones(g, it);
	/** step 5 (zone, rank 0) and step 6 (host) for one cell */
	const cellWhy = (c: number): string | null => {
		const zn = g.zone[c];
		if (o.rank === 0 && zn !== 'mine') return mineMsg(g);
		if (zn === 'host') return MSG.host;
		if (!allow.has(zn)) return zoneMsg(it);
		return null;
	};
	if (layer === 'utility') {
		if (x !== 0 || z !== 0 || r !== 0) return MSG.fit;
		if (o.rank === 0) return mineMsg(g);
		if (o.util && o.util !== id) return MSG.overlap;
		return null;
	}
	if (layer === 'window') {
		if (z !== 0 || r !== 0 || x < 0 || x >= sh.openings.length) return MSG.fit;
		if (!WINDOW_KINDS.has(sh.openings[x].kind)) return MSG.needWindow;
		let why: string | null = MSG.needWindow;
		for (const c of g.front[x]) {
			why = cellWhy(c);
			if (!why) break;
		}
		if (why) return why;
		const cur = o.win.get(x);
		if (cur !== undefined && cur !== id) return MSG.overlap;
		return null;
	}
	if (layer === 'wall') {
		const L = Math.max(1, it.fp[0]);
		const band = it.band === 'high' ? 1 : 0;
		const cells: [number, number][] = [];
		for (let i = 0; i < L; i++) cells.push(r % 2 ? [x, z + i] : [x + i, z]);
		for (const [cx, cz] of cells) if (!inGrid(g, cx, cz)) return MSG.fit;
		// a long frame cannot wrap round a partition wall
		for (let i = 1; i < cells.length; i++) if (edgeAt(g, cells[i - 1][0], cells[i - 1][1], r % 2 ? 2 : 1).wall) return MSG.fit;
		for (const [cx, cz] of cells) {
			const why = cellWhy(cz * g.w + cx);
			if (why) return why;
		}
		for (const [cx, cz] of cells) {
			const e = edgeAt(g, cx, cz, r);
			if (!e.wall || e.open >= 0) return MSG.noWall;
		}
		// then the rules that involve other pieces
		for (const [cx, cz] of cells) {
			const cur = o.wall.get((cz * g.w + cx) * 8 + r * 2 + band);
			if (cur !== undefined && cur !== id) return MSG.overlap;
		}
		for (const [cx, cz] of cells) {
			const f = o.floor[cz * g.w + cx];
			const fe = f && f !== id ? o.ent.get(f) : undefined;
			if (fe && fe.it.h >= hideH(band)) return `Hidden behind the ${lc(fe.it.name)}.`;
		}
		return null;
	}
	// floor, rug, ceiling
	const [fw, fd] = footprint(it, r);
	if (fw < 1 || fd < 1 || x < 0 || z < 0 || x + fw > g.w || z + fd > g.d) return MSG.fit;
	const cells: number[] = [];
	for (let dz = 0; dz < fd; dz++) for (let dx = 0; dx < fw; dx++) cells.push((z + dz) * g.w + x + dx);
	// no piece straddles an interior wall
	for (let dz = 0; dz < fd; dz++)
		for (let dx = 0; dx < fw; dx++) {
			if (dx + 1 < fw && edgeAt(g, x + dx, z + dz, 1).wall) return MSG.fit;
			if (dz + 1 < fd && edgeAt(g, x + dx, z + dz, 2).wall) return MSG.fit;
		}
	for (const c of cells) {
		const why = cellWhy(c);
		if (why) return why;
	}
	if (layer !== 'ceiling') for (const c of cells) if (g.fixedKey[c] !== null) return MSG.overlap;
	if (layer === 'floor') {
		for (const c of cells) if (g.doorFront[c]) return MSG.door;
		if (it.h >= 1.5) for (const c of cells) if (g.winFront[c]) return MSG.window;
	}
	if (layer === 'ceiling' && it.anchor === 'hook' && !cells.some((c) => g.hooks.has(c))) return g.hooks.size ? hookMsg(it) : MSG.noHook;
	// then the rules that involve other pieces (rules about this piece alone come first, so the client,
	// checking the piece being moved, and the server, checking the final state in id order, give the same reason)
	const layerArr = layer === 'floor' ? o.floor : layer === 'rug' ? o.rug : o.ceil;
	for (const c of cells) if (layerArr[c] && layerArr[c] !== id) return MSG.overlap;
	if (layer === 'floor') {
		for (const c of cells)
			for (let k = 0; k < 8; k++) {
				const wid = o.wall.get(c * 8 + k);
				const we = wid !== undefined && wid !== id ? o.ent.get(wid) : undefined;
				// same words as the wall-side check, so client (this piece moving) and server (final state) agree
				if (we && it.h >= hideH(k & 1)) return `Hidden behind the ${lc(it.name)}.`;
			}
	}
	return null;
}

/** Walkable: no floor piece and no fixed prop (the stairs are walkable). */
const walkable = (o: Occ, c: number, extra?: ReadonlySet<number>) => !o.floor[c] && (o.g.fixedKey[c] === null || o.g.pass[c] === 1) && !extra?.has(c);
/** Cells reachable from the main door. */
function reachFromDoor(o: Occ, extra?: ReadonlySet<number>): Uint8Array {
	const g = o.g;
	const steps = stepsOf(g);
	const seen = new Uint8Array(g.w * g.d);
	const q = new Int32Array(g.w * g.d);
	let qn = 0;
	for (const c of g.mainFront)
		if (!seen[c] && walkable(o, c, extra)) {
			seen[c] = 1;
			q[qn++] = c;
		}
	for (let i = 0; i < qn; i++) {
		const c4 = q[i] * 4;
		for (let r = 0; r < 4; r++) {
			const n = steps[c4 + r];
			if (n < 0 || seen[n] || !walkable(o, n, extra)) continue;
			seen[n] = 1;
			q[qn++] = n;
		}
	}
	return seen;
}
function netCovers(o: Occ, net: Ent): boolean {
	const cells = new Set(net.cells);
	for (const e of o.ent.values()) {
		if (!isSleepFloor(e.it) || !e.cells.length) continue;
		let hit = 0;
		for (const c of e.cells) if (cells.has(c)) hit++;
		if (hit >= e.cells.length * 0.5) return true;
	}
	return false;
}
/** Rules that depend on the whole room: corridor count and toilet path (ngRoom), nets over beds.
 *  `focus` = the piece just added; skips the parts it cannot affect. */
function globalCheck(o: Occ, focus?: Ent): { id: number; reason: string } | null {
	const g = o.g;
	const sh = g.shape;
	if (sh.corridorMax !== undefined && (!focus || focus.out)) {
		const outs = [...o.ent.values()].filter((e) => e.out).sort((a, b) => a.id - b.id);
		if (outs.length > sh.corridorMax) return { id: focus?.id ?? outs[outs.length - 1].id, reason: MSG.corridor };
		if (g.toiletFront.length) {
			const seen = reachFromDoor(o);
			if (!g.toiletFront.some((c) => seen[c])) {
				const blockers = outs.filter((e) => e.layer === 'floor');
				return { id: focus?.id ?? blockers[blockers.length - 1]?.id ?? 0, reason: MSG.toilet };
			}
		}
	}
	if (!focus || focus.it.anchor === 'sleep' || isSleepFloor(focus.it)) {
		for (const e of o.ent.values()) if (e.it.anchor === 'sleep' && !netCovers(o, e)) return { id: e.id, reason: MSG.net };
	}
	return null;
}

const LAYER_ORDER: Record<Layer, number> = { floor: 0, rug: 1, wall: 2, ceiling: 3, window: 4, utility: 5 };
interface Built {
	o: Occ;
	error: { id: number; reason: string } | null;
}
/** Builds the occupancy of `city` from `pieces`, validating as it goes (final-state check). */
function build(g: Geo, rank: Rank, pieces: readonly PieceLike[], city: City, skip?: number): Built {
	const o = newOcc(g, rank);
	let error: Built['error'] = null;
	const list = pieces
		.filter((p) => p.at && (p.city ?? city) === city && p.id !== skip)
		.map((p) => ({ p, it: itemOf(p.key) }))
		.sort((a, b) => (a.it && b.it ? LAYER_ORDER[layerOf(a.it)] - LAYER_ORDER[layerOf(b.it)] : 0) || a.p.id - b.p.id);
	for (const { p, it } of list) {
		if (!it) {
			error ??= { id: p.id, reason: MSG.unknown };
			continue;
		}
		const why = check(o, p.id, it, p.at!);
		if (why) error ??= { id: p.id, reason: why };
		addEnt(o, makeEnt(g, p.id, p.key, it, p.at!));
	}
	error ??= globalCheck(o);
	return { o, error };
}
function geoFor(city: City, housing: string): { g: Geo; rank: Rank } {
	const hk = housingKey(city, housing);
	return { g: geoOf(shapeOf(city, hk)), rank: rankOf(city, hk) };
}

/** The placement input for a city's home: its shell and every piece. */
export function placeInput(s: Pick<HomeState, 'pieces' | 'rooms'>, city: City): PlaceInput {
	return { city, housing: s.rooms[city]?.housing ?? Object.keys(ABROAD_HOUSING[city])[0], pieces: s.pieces };
}

/**
 * Would `piece` fit at `at`, with everything else in the room where it is? (§5.3 steps 5–11.)
 * The editor runs this on every drag; the server runs the same rules on the final state.
 */
export function canPlace(input: PlaceInput, piece: { id: number; key: string }, at: At): PlaceResult {
	const it = itemOf(piece.key);
	if (!it) return { ok: false, reason: MSG.unknown };
	const { g, rank } = geoFor(input.city, input.housing);
	const { o } = build(g, rank, input.pieces, input.city, piece.id);
	const why = check(o, piece.id, it, at);
	if (why) return { ok: false, reason: why };
	const e = makeEnt(g, piece.id, piece.key, it, at);
	addEnt(o, e);
	const gl = globalCheck(o, e);
	return gl ? { ok: false, reason: gl.reason } : { ok: true };
}
/**
 * The room's walk grid (SIM-SPEC §3.1, the living avatar): cells with no floor piece and no fixed
 * prop (the same footprints canPlace uses) that can be reached from the main door, the steps between
 * cells (walls and closed openings stop a step), each cell's zone, and the cells inside the main door.
 */
export interface WalkGrid {
	w: number;
	d: number;
	/** 1: free and reachable from the door */
	walk: Uint8Array;
	/** steps[c * 4 + r] = the cell one step from c in direction r (0 N, 1 E, 2 S, 3 W), or -1 */
	steps: Int32Array;
	zone: Zone[];
	/** the fixed prop on each cell, if any */
	fixedKey: (string | null)[];
	/** the cells just inside the main door */
	door: number[];
}
export function walkGrid(input: PlaceInput): WalkGrid {
	const { g, rank } = geoFor(input.city, input.housing);
	const { o } = build(g, rank, input.pieces, input.city);
	const seen = reachFromDoor(o);
	return { w: g.w, d: g.d, walk: seen, steps: stepsOf(g), zone: g.zone, fixedKey: g.fixedKey, door: [...g.mainFront] };
}

/** Final-state check of every placed piece in the room. */
export function validateHome(input: PlaceInput): { ok: true } | { ok: false; reason: string; id: number } {
	const { g, rank } = geoFor(input.city, input.housing);
	const { error } = build(g, rank, input.pieces, input.city);
	return error ? { ok: false, reason: error.reason, id: error.id } : { ok: true };
}

/** Shifts tried after a turn, nearest first: (0,0), then up to 2 cells each way. */
const SHIFTS: readonly [number, number][] = (() => {
	const out: [number, number][] = [];
	for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) out.push([dx, dz]);
	return out.sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) - (Math.abs(b[0]) + Math.abs(b[1])) || Math.max(Math.abs(a[0]), Math.abs(a[1])) - Math.max(Math.abs(b[0]), Math.abs(b[1])));
})();
/**
 * The editor's turn (R, action bar): 90° clockwise about the footprint centre; on a collision it tries
 * shifts of up to 2 cells, nearest first, with the same rules as canPlace. A wall piece moves onto the
 * next wall of the same cell (round a corner). Window and utility pieces do not turn.
 */
export function turnPiece(input: PlaceInput, piece: { id: number; key: string }, at: At): { ok: true; at: At } | { ok: false; reason: string } {
	const it = itemOf(piece.key);
	if (!it) return { ok: false, reason: MSG.unknown };
	if (!validAt(at)) return { ok: false, reason: MSG.fit };
	const layer = layerOf(it);
	if (layer === 'window' || layer === 'utility') return { ok: false, reason: 'That one does not turn.' };
	const [x, z, r] = at;
	const tries: At[] = [];
	if (layer === 'wall') for (let k = 1; k < 4; k++) tries.push([x, z, ((r + k) % 4) as Rot]);
	else {
		const nr = ((r + 1) % 4) as Rot;
		const [fw, fd] = footprint(it, r);
		const [nw, nd] = footprint(it, nr);
		const bx = Math.round(x + (fw - nw) / 2);
		const bz = Math.round(z + (fd - nd) / 2);
		for (const [dx, dz] of SHIFTS) tries.push([bx + dx, bz + dz, nr]);
	}
	const { g, rank } = geoFor(input.city, input.housing);
	const { o } = build(g, rank, input.pieces, input.city, piece.id);
	for (const t of tries) {
		if (check(o, piece.id, it, t)) continue;
		const e = makeEnt(g, piece.id, piece.key, it, t);
		addEnt(o, e);
		const bad = globalCheck(o, e);
		removeEnt(o, e);
		if (!bad) return { ok: true, at: t };
	}
	return { ok: false, reason: 'No space to turn it.' };
}

// ---------- auto-placement ----------

const prio = (it: HomeItem) => (isSleepFloor(it) ? 0 : it.anchor === 'sleep' ? 6 : it.cat === 'store' ? 1 : it.cat === 'kitchen' ? 2 : it.cat === 'sit' ? 3 : it.cat === 'power' ? 4 : 5);
const prefZone = (it: HomeItem): Zone | null => (isSleepFloor(it) ? 'bed' : it.cat === 'kitchen' ? 'kitchen' : it.src && it.z.includes('O') ? 'out' : null);
/** A seat or bed nobody can reach from the main door (given the reachable cells). */
function entCut(g: Geo, e: Ent, seen: Uint8Array): boolean {
	if (e.layer !== 'floor' || !((e.it.fx.seats ?? 0) > 0 || isSleepFloor(e.it))) return false;
	const steps = stepsOf(g);
	for (const c of e.cells) {
		if (g.mainFront.includes(c)) return false;
		for (let r = 0; r < 4; r++) {
			const n = steps[c * 4 + r];
			if (n >= 0 && seen[n]) return false;
		}
	}
	return true;
}
/** Seats and beds nobody can reach from the main door, and how many free cells you can walk to. */
function reachStats(o: Occ, seen = reachFromDoor(o)): { cut: number; free: number } {
	const g = o.g;
	let cut = 0;
	let free = 0;
	for (let c = 0; c < g.w * g.d; c++) if (seen[c] && g.zone[c] !== 'host') free++;
	for (const e of o.ent.values()) if (entCut(g, e, seen)) cut++;
	return { cut, free };
}
/** Where rugs aim: the middle of the open floor they may cover (depends on the shell only, so once per findSpot). */
function rugCentre(o: Occ, it: HomeItem): [number, number] {
	const g = o.g;
	let sx = 0;
	let sz = 0;
	let n = 0;
	const allow = allowedZones(g, it);
	for (let c = 0; c < g.w * g.d; c++)
		if (allow.has(g.zone[c]) && g.zone[c] !== 'host' && (o.rank > 0 || g.zone[c] === 'mine') && g.fixedKey[c] === null) {
			sx += (c % g.w) + 0.5;
			sz += Math.floor(c / g.w) + 0.5;
			n++;
		}
	return [sx / Math.max(1, n), sz / Math.max(1, n)];
}
function score(o: Occ, e: Ent, near?: [number, number], blocked = 0, rugAt?: [number, number]): number {
	const g = o.g;
	const [x, z, r] = e.at;
	const cx = (c: number) => c % g.w;
	const cz = (c: number) => Math.floor(c / g.w);
	let mx = 0;
	let mz = 0;
	for (const c of e.cells) {
		mx += cx(c) + 0.5;
		mz += cz(c) + 0.5;
	}
	if (e.cells.length) {
		mx /= e.cells.length;
		mz /= e.cells.length;
	} else {
		mx = x;
		mz = z;
	}
	const dist = near ? Math.abs(mx - near[0] - 0.5) + Math.abs(mz - near[1] - 0.5) : 0;
	if (e.layer === 'wall') return (r === 0 || r === 3 ? 2 : 0) - dist * 2;
	if (e.layer === 'ceiling') {
		if (e.it.anchor !== 'sleep') return -dist * 2;
		// the net goes over the best bed
		let best = 0;
		const mine = new Set(e.cells);
		for (const s of o.ent.values())
			if (isSleepFloor(s.it) && s.cells.length) best = Math.max(best, (s.cells.filter((c) => mine.has(c)).length / s.cells.length) * (1 + (s.it.fx.sleep ?? 0)));
		return best * 10 - dist;
	}
	if (e.layer === 'rug') {
		// rugs go on open floor in the middle of the room
		const [ax, az] = rugAt ?? rugCentre(o, e.it);
		const under = e.cells.filter((c) => o.floor[c] !== 0).length;
		return -(Math.abs(mx - ax) + Math.abs(mz - az)) - under * 2 - dist * 2;
	}
	// floor: hug walls and neighbours, back to a wall, in its natural zone, never cut off a bed or seat
	// (a floor piece that passed `check` covers exactly its in-grid rectangle, so "one of mine" is a bounds test)
	const [fw, fd] = footprint(e.it, r);
	const mineAt = (nx: number, nz: number) => nx >= x && nx < x + fw && nz >= z && nz < z + fd;
	let contact = 0;
	let back = true;
	for (const c of e.cells) {
		const px = cx(c);
		const pz = cz(c);
		for (let k = 0; k < 4; k++) {
			const nx = px + DX[k];
			const nz = pz + DZ[k];
			const n = nz * g.w + nx;
			if (inGrid(g, nx, nz) && mineAt(nx, nz)) continue;
			const ed = edgeAt(g, px, pz, k);
			const solid = (ed.wall && ed.open < 0) || !inGrid(g, nx, nz) || (inGrid(g, nx, nz) && (o.floor[n] !== 0 || (g.fixedKey[n] !== null && !g.pass[n])));
			if (solid) contact++;
			if (k === r && !(ed.wall && ed.open < 0)) back = false;
		}
	}
	const pz = prefZone(e.it);
	const zoneBonus = pz && e.cells.every((c) => g.zone[c] === pz) ? 6 : 0;
	// suitcases and plants ('*') stay out of the bathroom and off the balcony
	const stray = e.cells.some((c) => (g.zone[c] === 'bath' && !e.it.z.includes('T')) || (g.zone[c] === 'out' && pz !== 'out' && !e.it.z.includes('O'))) ? 4 : 0;
	return contact + (back ? 3 : 0) + zoneBonus - stray - blocked - dist * 2;
}
/**
 * Work units for one autoPlace call (security review: it runs inside a request, ~2 µs a unit). A spot
 * that reaches `check` costs 1, a room-wide test (door reach, corridor, net) costs `HEAVY`. Re-laying a
 * full mini flat (60 pieces) from boxes takes ~33k; past the budget the movers stop and the rest stays
 * boxed, for Tidy to place later. Counted, not timed, so the same input always gives the same room.
 */
export const PLACE_BUDGET = 48_000;
const HEAVY = 12;
interface Work {
	left: number;
}
/**
 * Cells a floor, rug or ceiling piece can never cover, whatever else is in the room: the zone rules
 * (rank 0, host, allowed zones), fixed props, door fronts, and window fronts for tall pieces. `check`
 * refuses any rectangle touching one, so findSpot skips those rectangles without calling it.
 */
function staticBad(o: Occ, it: HomeItem, layer: Layer): Uint8Array {
	const g = o.g;
	const allow = allowedZones(g, it);
	const bad = new Uint8Array(g.w * g.d);
	for (let c = 0; c < g.w * g.d; c++) {
		const zn = g.zone[c];
		if ((o.rank === 0 && zn !== 'mine') || zn === 'host' || !allow.has(zn)) bad[c] = 1;
		else if (layer !== 'ceiling' && g.fixedKey[c] !== null) bad[c] = 1;
		else if (layer === 'floor' && (g.doorFront[c] || (it.h >= 1.5 && g.winFront[c]))) bad[c] = 1;
	}
	return bad;
}
/** Is this rectangle out of the room, on a never-cell, or already taken on its layer by another piece? (`check` would refuse it too.) */
function taken(o: Occ, id: number, layer: Layer, it: HomeItem, at: At, bad: Uint8Array): boolean {
	const g = o.g;
	const [x, z, r] = at;
	const [fw, fd] = footprint(it, r);
	if (fw < 1 || fd < 1 || x + fw > g.w || z + fd > g.d) return true;
	const arr = layer === 'floor' ? o.floor : layer === 'rug' ? o.rug : o.ceil;
	for (let dz = 0; dz < fd; dz++)
		for (let dx = 0; dx < fw; dx++) {
			const c = (z + dz) * g.w + x + dx;
			if (bad[c]) return true;
			const v = arr[c];
			if (v && v !== id) return true;
		}
	return false;
}
const wallCache = new WeakMap<Geo, Uint8Array>();
/** wallOk[c * 4 + r] = 1 when cell c has a plain wall (no door or window in it) on side r: where wall pieces hang. */
function wallOkOf(g: Geo): Uint8Array {
	let t = wallCache.get(g);
	if (!t) {
		t = new Uint8Array(g.w * g.d * 4);
		for (let z = 0; z < g.d; z++)
			for (let x = 0; x < g.w; x++)
				for (let r = 0; r < 4; r++) {
					const e = edgeAt(g, x, z, r);
					if (e.wall && e.open < 0) t[(z * g.w + x) * 4 + r] = 1;
				}
		wallCache.set(g, t);
	}
	return t;
}
/** A wall spot `check` would refuse anyway: off the grid, no plain wall behind a cell, or a slot already taken. */
function wallTaken(o: Occ, id: number, it: HomeItem, at: At): boolean {
	const g = o.g;
	const ok = wallOkOf(g);
	const [x, z, r] = at;
	const band = it.band === 'high' ? 1 : 0;
	for (let i = 0; i < Math.max(1, it.fp[0]); i++) {
		const cx = r % 2 ? x : x + i;
		const cz = r % 2 ? z + i : z;
		if (!inGrid(g, cx, cz)) return true;
		const c = cz * g.w + cx;
		if (!ok[c * 4 + r]) return true;
		const cur = o.wall.get(c * 8 + r * 2 + band);
		if (cur !== undefined && cur !== id) return true;
	}
	return false;
}
/**
 * The best spot for a piece: the highest score, ties to the first in (r, z, x) order. Candidates are scored
 * cheaply first, then the room-wide tests run in score order until no remaining spot can win (those tests
 * only lower a score or reject a spot), which gives the same answer as testing every spot in order.
 */
function findSpot(o: Occ, id: number, key: string, it: HomeItem, near?: [number, number], work?: Work): At | null {
	const g = o.g;
	const layer = layerOf(it);
	if (layer === 'utility') return check(o, id, it, [0, 0, 0]) ? null : [0, 0, 0];
	if (layer === 'window') {
		for (let i = 0; i < g.shape.openings.length; i++) if (!check(o, id, it, [i, 0, 0])) return [i, 0, 0];
		return null;
	}
	const hasNet = [...o.ent.values()].some((e) => e.it.anchor === 'sleep');
	const rugAt = layer === 'rug' ? rugCentre(o, it) : undefined;
	const rots: Rot[] = layer === 'wall' ? [0, 3, 1, 2] : it.fp[0] === it.fp[1] && layer !== 'floor' ? [0] : [0, 1, 2, 3];
	const nid = nz(id);
	const bad = layer === 'wall' ? null : staticBad(o, it, layer);
	const cands: { at: At; e: Ent; sc0: number; i: number }[] = [];
	let i = 0;
	for (const r of rots)
		for (let z = 0; z < g.d; z++)
			for (let x = 0; x < g.w; x++) {
				const at: At = [x, z, r];
				const idx = i++;
				if (bad ? taken(o, nid, layer, it, at, bad) : wallTaken(o, nid, it, at)) continue;
				if (work) {
					if (work.left <= 0) return null;
					work.left--;
				}
				if (check(o, id, it, at)) continue;
				const e = makeEnt(g, id, key, it, at);
				cands.push({ at, e, sc0: score(o, e, near, 0, rugAt), i: idx });
			}
	// highest cheap score first; equal scores keep (r, z, x) order
	cands.sort((a, b) => b.sc0 - a.sc0 || a.i - b.i);
	const baseSeen = layer === 'floor' ? reachFromDoor(o) : null;
	const base = baseSeen ? reachStats(o, baseSeen) : { cut: 0, free: 0 };
	let best: { at: At; sc: number; i: number } | null = null;
	for (const c of cands) {
		if (best && (c.sc0 < best.sc || (c.sc0 === best.sc && c.i > best.i))) {
			if (c.sc0 < best.sc) break;
			continue;
		}
		let blocked = 0;
		if (layer === 'floor' || (g.shape.corridorMax !== undefined && c.e.out) || it.anchor === 'sleep' || (hasNet && isSleepFloor(it))) {
			// a floor piece on cells nobody could walk to leaves the walkable area as it was: only the piece itself can be cut off
			const walled = !!baseSeen && !c.e.cells.some((x) => baseSeen[x]);
			if (work) {
				if (work.left <= 0) return null;
				work.left -= walled ? 2 : HEAVY;
			}
			addEnt(o, c.e);
			const bad = globalCheck(o, c.e);
			if (!bad && baseSeen) {
				// never cut off a bed or a seat; avoid walling off dead floor
				const after = walled ? { cut: base.cut + (entCut(g, c.e, baseSeen) ? 1 : 0), free: base.free } : reachStats(o);
				blocked = Math.max(0, after.cut - base.cut) * 15 + Math.max(0, base.free - after.free - c.e.cells.length) * 1.5;
			}
			removeEnt(o, c.e);
			if (bad) continue;
		}
		const sc = c.sc0 - blocked;
		if (!best || sc > best.sc || (sc === best.sc && c.i < best.i)) best = { at: c.at, sc, i: c.i };
	}
	return best ? best.at : null;
}

/**
 * Places boxed pieces of `city` (all, or only `ids`) in priority order: sleep, storage, kitchen,
 * seats, power, the rest; nets last. Whatever does not fit stays boxed. Mutates `s.pieces`.
 * When a real bed is placed, the movers roll up a starter mat that is down (`rolled`); if the bed
 * does not fit, the mat stays where it was. The result always validates.
 * At most `budget` work units (PLACE_BUDGET): it runs inside a request, so past that the rest stays boxed.
 */
export function autoPlace(
	s: Pick<HomeState, 'pieces' | 'rooms'>,
	city: City,
	opts: { ids?: readonly number[]; near?: [number, number]; budget?: number } = {}
): { placed: number[]; boxed: number[]; rolled: number[]; spent: number } {
	const room = s.rooms[city];
	const res = { placed: [] as number[], boxed: [] as number[], rolled: [] as number[], spent: 0 };
	if (!room) return res;
	const budget = opts.budget ?? PLACE_BUDGET;
	const work: Work = { left: budget };
	const { g, rank } = geoFor(city, room.housing);
	const { o } = build(g, rank, s.pieces, city);
	const want = s.pieces
		.filter((p) => p.city === city && p.at === null && (!opts.ids || opts.ids.includes(p.id)))
		.map((p) => ({ p, it: itemOf(p.key) }))
		.filter((x): x is { p: Piece; it: HomeItem } => !!x.it)
		.sort(
			(a, b) =>
				prio(a.it) - prio(b.it) ||
				LAYER_ORDER[layerOf(a.it)] - LAYER_ORDER[layerOf(b.it)] ||
				(b.it.fx.sleep ?? 0) - (a.it.fx.sleep ?? 0) ||
				b.it.fp[0] * b.it.fp[1] - a.it.fp[0] * a.it.fp[1] ||
				a.p.id - b.p.id
		);
	const isMat = (x: HomeItem) => !!x.starter && isSleepFloor(x) && !(x.fx.sleep ?? 0);
	const hasBed = () => [...o.ent.values()].some((e) => (e.it.fx.sleep ?? 0) > 0);
	const kn = kitchenNear(g);
	for (const { p, it } of want) {
		// the movers roll up the starter mat once there is a real bed
		if (isMat(it) && hasBed()) {
			res.boxed.push(p.id);
			continue;
		}
		// a real bed arriving: lift any starter mat that is down, so it neither takes the space nor gets cut off
		const mats = (it.fx.sleep ?? 0) > 0 && layerOf(it) === 'floor' ? [...o.ent.values()].filter((e) => isMat(e.it)) : [];
		for (const e of mats) removeEnt(o, e);
		const at = findSpot(o, p.id, p.key, it, opts.near ?? (NEAR_KITCHEN.has(p.key) ? kn : undefined), work);
		if (at) {
			p.at = at;
			addEnt(o, makeEnt(g, p.id, p.key, it, at));
			res.placed.push(p.id);
			for (const e of mats) {
				const mp = s.pieces.find((x) => x.city === city && nz(x.id) === e.id);
				if (mp) {
					mp.at = null;
					res.rolled.push(mp.id);
				}
			}
		} else {
			for (const e of mats) addEnt(o, e);
			res.boxed.push(p.id);
		}
	}
	res.spent = budget - work.left;
	return res;
}
/** Where a new piece would go (the editor's "tap a card" ghost). */
export function suggestSpot(input: PlaceInput, key: string, near?: [number, number]): At | null {
	const it = itemOf(key);
	if (!it) return null;
	const { g, rank } = geoFor(input.city, input.housing);
	const { o } = build(g, rank, input.pieces, input.city);
	return findSpot(o, 0, key, it, near ?? (NEAR_KITCHEN.has(key) ? kitchenNear(g) : undefined));
}
/** update 3: your cooker and fridge go by the room's own kitchen (the kitchenette, the counter, the corridor kitchen) */
const NEAR_KITCHEN: ReadonlySet<string> = new Set(['keroStove', 'gasCooker', 'airFryer', 'fridge', 'fridgeDouble', 'freezer']);
const KITCHEN_PROPS: ReadonlySet<string> = new Set(['hostStove', 'sharedKitchen', 'kitchenette', 'kitchenCounter', 'fittedKitchen', 'counter', 'counterHob']);
/** the cell in front of the middle of the shell's kitchen prop (undefined: none, or the shell has a kitchen zone, which
 *  already gathers them there along its walls) */
function kitchenNear(g: Geo): [number, number] | undefined {
	if (g.zone.includes('kitchen')) return undefined;
	const f = g.shape.fixed.find((x) => KITCHEN_PROPS.has(x.key) && x.fp[0] > 0 && x.fp[1] > 0);
	if (!f) return undefined;
	const [x, z, r] = f.at, [fx, fz] = FRONT[r];
	const mx = x + (f.fp[0] - 1) / 2, mz = z + (f.fp[1] - 1) / 2;
	return [Math.round(mx + fx * ((f.fp[0] + 1) / 2) * Math.abs(fx)), Math.round(mz + fz * ((f.fp[1] + 1) / 2) * Math.abs(fz))];
}
/** Boxes pieces that no longer fit (after a sale or a rehome), until the room validates. */
function boxInvalid(s: Pick<HomeState, 'pieces' | 'rooms'>, city: City): number[] {
	const boxed: number[] = [];
	for (let guard = 0; guard < 200; guard++) {
		const v = validateHome(placeInput(s, city));
		if (v.ok) break;
		const p = s.pieces.find((c) => c.id === v.id && c.city === city);
		if (!p || !p.at) break;
		p.at = null;
		boxed.push(p.id);
	}
	return boxed;
}

// ---------- the room record ----------

export function defaultRoom(city: City, housing: string): HomeRoom {
	const hk = housingKey(city, housing);
	const hr = HOUSING_ROOM[city][hk];
	return { housing: hk, paint: hr.paint, feature: null, floor: hr.floor, owned: [], rev: 0, style: 0, fuelPaidUntil: 0 };
}
const STARTERS = (city: City) => (isNgCity(city) ? ['mat', 'bucket', 'ghanaMustGo'] : ['foodBox']);
function grantStarters(s: HomeState, city: City, now: number) {
	for (const key of STARTERS(city)) s.pieces.push({ id: s.nextPieceId++, key, city, at: null, paid: 0, cur: CITY_CURRENCY[city], boughtAt: now });
}
/** Creates the room (with starters, auto-placed) if the city has none. Returns true if created. */
function ensureRoom(s: HomeState, city: City, housing: string, now: number): boolean {
	if (s.rooms[city]) return false;
	s.rooms[city] = defaultRoom(city, housing);
	grantStarters(s, city, now);
	autoPlace(s, city);
	refreshStyle(s, city);
	return true;
}
/** Placed pieces in `city` that count (rank 0: only those inside your corner). */
function placedEnts(s: Pick<HomeState, 'pieces' | 'rooms'>, city: City): { g: Geo; rank: Rank; ents: Ent[] } {
	const room = s.rooms[city];
	const { g, rank } = geoFor(city, room?.housing ?? '');
	const ents: Ent[] = [];
	for (const p of s.pieces) {
		if (p.city !== city || !p.at) continue;
		const it = itemOf(p.key);
		if (!it) continue;
		const e = makeEnt(g, p.id, p.key, it, p.at);
		if (rank === 0 && !(e.cells.length && e.cells.every((c) => g.zone[c] === 'mine'))) continue;
		ents.push(e);
	}
	return { g, rank, ents };
}
/** Pieces as the public sees them: placed, counted, no money. */
function viewPieces(s: Pick<HomeState, 'pieces' | 'rooms'>, city: City): RoomView['pieces'] {
	const ids = new Set(placedEnts(s, city).ents.map((e) => e.id));
	return s.pieces
		.filter((p) => p.city === city && p.at && ids.has(nz(p.id)))
		.sort((a, b) => a.id - b.id)
		.map((p) => (p.tint === undefined ? { id: p.id, key: p.key, at: [...p.at!] as At } : { id: p.id, key: p.key, at: [...p.at!] as At, tint: p.tint }));
}
/** Style input for a city's home from state. */
export function draftView(s: Pick<HomeState, 'pieces' | 'rooms'>, city: City): StyleInput {
	const room = s.rooms[city] ?? defaultRoom(city, '');
	return { city, housing: room.housing, paint: room.paint, feature: room.feature, floor: room.floor, flavourClean: !!room.flavourClean, pieces: viewPieces(s, city) };
}
function refreshStyle(s: Pick<HomeState, 'pieces' | 'rooms'>, city: City) {
	const room = s.rooms[city];
	if (room) room.style = styleOf(draftView(s, city)).score;
}
/** v1 `furniture`: unique keys of non-starter, non-utility pieces (placed or boxed) in `city`, by id.
 *  Utility is left out so a migrated free prepaid meter is not a 4th "piece" on the Home sheet. */
export function legacyView(s: Pick<HomeState, 'pieces'> & Pick<PlayerState, 'city'>): string[] {
	const keys: string[] = [];
	for (const p of [...s.pieces].sort((a, b) => a.id - b.id)) {
		if (p.city !== s.city) continue;
		const it = itemOf(p.key);
		if (!it || it.starter || layerOf(it) === 'utility' || keys.includes(p.key)) continue;
		keys.push(p.key);
	}
	return keys;
}
const fxCache = new WeakMap<object, { key: string; fx: HomeEffects }>();
function touch(s: HomeState, city: City, curCity: City) {
	const room = s.rooms[city];
	if (!room) return;
	room.rev += 1;
	refreshStyle(s, city);
	s.furniture = legacyView({ pieces: s.pieces, city: curCity });
}
/** Every write: rev++, recompute Style, clear the effects cache, sync p.furniture. */
export function touchRoom(p: HomeState & Pick<PlayerState, 'city'>, city: City = p.city) {
	touch(p, city, p.city);
	fxCache.delete(p);
}

// ---------- power, NEPA and fuel (§5.4) ----------

export function gridHoursOf(city: City, housing: string, policy?: string | null): number {
	if (!isNgCity(city)) return 24;
	return Math.min(24, housingRoom(city, housing).gridHours + (city === 'lagos' && policy === 'light' ? 4 : 0));
}
export const genOn = (room: Pick<HomeRoom, 'fuelPaidUntil'>, now: number) => room.fuelPaidUntil > now;
/** Shared blackout schedule (visual only): everyone in the same light band goes dark together. */
export function lightOn(city: City, housing: string, policy: string | null | undefined, t: number): boolean {
	if (!isNgCity(city)) return true;
	const gh = gridHoursOf(city, housing, policy);
	return fnv1a(`${city}:${gh}:${Math.floor((t + LAGOS_UTC_OFFSET_MS) / (2 * HOUR))}`) % 1000 < (1000 * gh) / 24;
}
/** light < fans < cold storage < screens and sound < kitchen gadgets < water heater < AC */
function loadRank(key: string, it: HomeItem): number {
	if (it.cat === 'light') return 0;
	if (key === 'fanStanding' || key === 'fanCeiling') return 1;
	if ((it.fx.belleSlow ?? 0) > 0) return 2;
	if (key === 'airFryer') return 4;
	if (key === 'heater') return 5;
	if (key === 'ac') return 6;
	return 3;
}
const SHORT: Record<string, string> = {
	floorLamp: 'lamp', fairyLights: 'fairy lights', chandelier: 'chandelier', ledStrip: 'LED strip', fanStanding: 'fan', fanCeiling: 'ceiling fan',
	fridge: 'fridge', fridgeDouble: 'fridge', freezer: 'freezer', tvSmall: 'TV', tv: 'TV', tvWall: 'TV', ps5: 'PS5', speaker: 'speaker',
	ringLight: 'ring light', airFryer: 'air fryer', heater: 'water heater', ac: 'AC'
};
const shortName = (key: string, it: HomeItem) => SHORT[key] ?? lc(it.name);
type Via = 'mains' | 'grid' | 'self' | 'gen' | 'solar' | 'inverter';
const srcVia = (key: string, it: HomeItem): Via => (it.src?.fuel ? 'gen' : it.src?.inverter ? 'inverter' : key === 'solar' ? 'solar' : 'solar');
interface PowerModel {
	ng: boolean;
	gridHours: number;
	genOn: boolean;
	capacity: number;
	used: number;
	pw: Map<number, number>;
	/** generators with no fuel: decoration, no effects */
	off: Set<number>;
	/** generators nobody needs (the other sources already carry every load they could): no fuel, not decoration */
	standby: Set<number>;
	/** the generators would carry something the other sources leave on NEPA, so they burn fuel */
	needed: boolean;
	via: Map<number, Via>;
	covered: Set<number>;
	sources: Ent[];
	loads: Ent[];
}
function powerModel(city: City, room: HomeRoom, ents: Ent[], policy: string | null | undefined, now: number): PowerModel {
	const ng = isNgCity(city);
	const gh = gridHoursOf(city, room.housing, policy);
	const gOn = genOn(room, now);
	const off = new Set<number>();
	const standby = new Set<number>();
	const sources = ents.filter((e) => e.it.src).sort((a, b) => a.id - b.id);
	const loads = ents.filter((e) => (e.it.W ?? 0) > 0).sort((a, b) => loadRank(a.key, a.it) - loadRank(b.key, b.it) || (a.it.W ?? 0) - (b.it.W ?? 0) || a.id - b.id);
	const capOf = (src: NonNullable<HomeItem['src']>) => (src.inverter && gh < 8 ? src.W / 2 : src.W);
	// the loads a set of sources carries (the greedy rule below), as a comparable string
	const carried = (srcs: Ent[]) => {
		let left = srcs.reduce((a, e) => a + capOf(e.it.src!), 0);
		const ids: number[] = [];
		for (const e of loads)
			if (!e.it.self && left >= (e.it.W ?? 0)) {
				left -= e.it.W ?? 0;
				ids.push(e.id);
			}
		return ids.join(',');
	};
	const gens = sources.filter((e) => e.it.src!.fuel);
	// a generator only runs (and only burns fuel) when it carries something the solar or inverter cannot (HOME-SPEC §5.4, review fix)
	const needed = ng && gens.length > 0 && carried(sources) !== carried(sources.filter((e) => !e.it.src!.fuel));
	const cap = new Map<number, number>();
	for (const e of sources) {
		const src = e.it.src!;
		if (src.fuel && !needed) {
			standby.add(e.id);
			continue;
		}
		if (src.fuel && !gOn) {
			off.add(e.id);
			continue;
		}
		cap.set(e.id, capOf(src));
	}
	const capacity = [...cap.values()].reduce((a, b) => a + b, 0);
	const pw = new Map<number, number>();
	const via = new Map<number, Via>();
	const covered = new Set<number>();
	let left = capacity;
	// attribution: fill solar, then inverter, then generators
	const order = [...cap.keys()].sort((a, b) => {
		const va = srcVia(sources.find((s) => s.id === a)!.key, sources.find((s) => s.id === a)!.it);
		const vb = srcVia(sources.find((s) => s.id === b)!.key, sources.find((s) => s.id === b)!.it);
		const o = { solar: 0, inverter: 1, gen: 2 } as Record<string, number>;
		return (o[va] ?? 3) - (o[vb] ?? 3) || a - b;
	});
	const rest = new Map(cap);
	for (const e of loads) {
		const W = e.it.W ?? 0;
		if (!ng) {
			pw.set(e.id, 1);
			via.set(e.id, 'mains');
		} else if (e.it.self) {
			pw.set(e.id, 1);
			via.set(e.id, 'self');
		} else if (left >= W) {
			left -= W;
			covered.add(e.id);
			pw.set(e.id, 1);
			let sid = order.find((id) => (rest.get(id) ?? 0) >= W);
			sid ??= order.reduce((m, id) => ((rest.get(id) ?? 0) > (rest.get(m) ?? 0) ? id : m), order[0]);
			rest.set(sid, (rest.get(sid) ?? 0) - W);
			const se = sources.find((s) => s.id === sid)!;
			via.set(e.id, srcVia(se.key, se.it));
		} else {
			pw.set(e.id, Math.max(HOME.minPw, gh / 24));
			via.set(e.id, 'grid');
		}
	}
	for (const e of ents) if (!pw.has(e.id)) pw.set(e.id, 1);
	return { ng, gridHours: gh, genOn: gOn, capacity, used: capacity - left, pw, off, standby, needed, via, covered, sources, loads };
}

export interface PowerLoad {
	id: number;
	key: string;
	name: string;
	W: number;
	pw: number;
	covered: boolean;
	via: Via;
	/** "Fridge · 25 % (light 6 h a day)", "Fridge · 100 % (gen)" */
	line: string;
}
export interface PowerInfo {
	ng: boolean;
	gridHours: number;
	share: number;
	genOn: boolean;
	lightOn: boolean;
	capacity: number;
	used: number;
	/** on: not decoration (fuelled, or on standby); standby: a generator nobody needs right now, so it burns no fuel */
	sources: { id: number; key: string; name: string; W: number; on: boolean; standby: boolean }[];
	/** the generators carry something the other sources cannot, so they burn fuel (fuelCost a week) */
	fuelNeeded: boolean;
	loads: PowerLoad[];
	/** "Light here: 6 h a day. Fridge 25 %.", "Gen covers: lamp, fan, fridge (250 W of 900 W).", "Your 'I better pass my neighbour' no fit carry AC." */
	lines: string[];
}
/** The power picture of the player's current home, for UI copy. */
export function power(p: Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city'>, policy: string | null = null, now = Date.now()): PowerInfo {
	const room = p.rooms[p.city] ?? defaultRoom(p.city, '');
	const { ents } = placedEnts(p, p.city);
	const m = powerModel(p.city, room, ents, policy, now);
	const pct = (x: number) => Math.round(x * 100);
	const onSources = m.sources.filter((s) => !m.off.has(s.id) && !m.standby.has(s.id));
	const onlySmallGen = onSources.length > 0 && onSources.every((s) => s.key === 'gen');
	const srcWord = onSources.length && onSources.every((s) => s.it.src?.fuel) ? 'gen' : onSources.length === 1 ? srcVia(onSources[0].key, onSources[0].it) : 'power';
	const label = srcWord === 'power' ? 'Your power' : cap1(srcWord);
	const loads: PowerLoad[] = m.loads.map((e) => {
		const pwv = m.pw.get(e.id) ?? 1;
		const v = m.via.get(e.id) ?? 'grid';
		const covered = m.covered.has(e.id);
		let line = `${e.it.name} · ${pct(pwv)} %`;
		if (v === 'grid') line += onSources.length ? ` (${srcWord} no fit carry ${shortName(e.key, e.it)})` : ` (light ${m.gridHours} h a day)`;
		else if (v === 'self') line += ' (rechargeable)';
		else if (v !== 'mains') line += ` (${v})`;
		return { id: e.id, key: e.key, name: e.it.name, W: e.it.W ?? 0, pw: pwv, covered, via: v, line };
	});
	const lines: string[] = [];
	if (!m.ng) lines.push('Power is always on here.');
	else {
		const short = loads.filter((l) => l.via === 'grid').map((l) => ` ${cap1(shortName(l.key, itemOf(l.key)!))} ${pct(l.pw)} %.`);
		lines.push(`Light here: ${m.gridHours} h a day.${short.join('')}`);
		const cov = loads.filter((l) => l.covered);
		if (onSources.length && cov.length) lines.push(`${label} covers: ${cov.map((l) => shortName(l.key, itemOf(l.key)!)).join(', ')} (${Math.round(m.used)} W of ${Math.round(m.capacity)} W).`);
		else if (onSources.length) lines.push(`${label} is ready: ${Math.round(m.capacity)} W.`);
		if (onSources.length)
			for (const l of loads.filter((x) => x.via === 'grid')) lines.push(`Your ${onlySmallGen ? "'I better pass my neighbour'" : srcWord} no fit carry ${shortName(l.key, itemOf(l.key)!)}.`);
		if (m.off.size) lines.push('Fuel finished. The gen is decoration until your cash covers the fuel; then it comes back on by itself.');
		if (m.standby.size) {
			const grid = loads.filter((l) => l.via === 'grid').map((l) => shortName(l.key, itemOf(l.key)!));
			lines.push(
				onSources.length
					? `The gen is resting: your ${srcWord === 'power' ? 'solar' : srcWord} already carries all it could. No fuel to buy.`
					: grid.length
						? `The gen is resting: it no fit carry ${grid.join(', ')}, so it burns no fuel.`
						: 'The gen is resting: nothing here needs it. No fuel to buy.'
			);
		}
	}
	return {
		ng: m.ng,
		gridHours: m.gridHours,
		share: m.gridHours / 24,
		genOn: m.genOn,
		lightOn: lightOn(p.city, room.housing, policy, now),
		capacity: m.capacity,
		used: m.used,
		sources: m.sources.map((s) => ({ id: s.id, key: s.key, name: s.it.name, W: s.it.src!.W, on: !m.off.has(s.id), standby: m.standby.has(s.id) })),
		fuelNeeded: m.needed,
		loads,
		lines
	};
}
/** Weekly fuel for placed generators in p.city's home, minor units of naira (halved by the Lagos fuel policy). */
export function fuelCost(p: Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city'>, policy: string | null = null): number {
	if (!isNgCity(p.city) || !p.rooms[p.city]) return 0;
	const naira = placedEnts(p, p.city).ents.reduce((a, e) => a + (e.it.src?.fuel ?? 0), 0);
	return Math.round(naira * 100 * (p.city === 'lagos' && policy === 'fuel' ? 0.5 : 1));
}
/** Do the placed generators in p.city's home carry something the solar or inverter cannot? Only then do they burn fuel. */
export function fuelNeeded(p: Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city'>, policy: string | null = null): boolean {
	const room = p.rooms[p.city];
	if (!isNgCity(p.city) || !room) return false;
	return powerModel(p.city, room, placedEnts(p, p.city).ents, policy, 0).needed;
}
const hasGen = (p: Pick<HomeState, 'pieces'> & Pick<PlayerState, 'city'>) => p.pieces.some((c) => c.city === p.city && c.at && !!itemOf(c.key)?.src?.fuel);
/**
 * The Saturday fuel line. Call it in the rent loop AFTER rent and every other weekly bill, with nextDue = that
 * week's due + WEEK_MS: fuel is cash only, never savings, and so it can never cause an eviction (review fix).
 * Paid: fuelPaidUntil = nextDue. Unpaid: the gen is off until `refuel` finds the cash.
 * Nothing is charged while fuelPaidUntil already reaches nextDue (a new gen's first tank, the migration's free
 * weeks), or while the gen is on standby (solar or an inverter already carries every load it could).
 */
export function chargeFuel(p: HomeState & Pick<PlayerState, 'city' | 'cash'>, policy: string | null, nextDue: number): LogLine[] {
	const room = p.rooms[p.city];
	if (!room || !hasGen(p)) return [];
	const cost = fuelCost(p, policy);
	if (!cost) return [];
	// already fuelled through the coming week (the migration's two free weeks): nothing to buy yet
	if (room.fuelPaidUntil >= nextDue) return [];
	if (!fuelNeeded(p, policy)) return [];
	fxCache.delete(p);
	if (p.cash >= cost) {
		p.cash -= cost;
		room.fuelPaidUntil = Math.max(room.fuelPaidUntil, nextDue);
		return [{ kind: 'money', text: `⛽ Fuel for the gen: ${fmt(cost, 'NGN')}. It costs more than your neighbour's rent.` }];
	}
	// unpaid: off from this rent day, even if a tank was recorded past it (a moved rent day, dev-set)
	room.fuelPaidUntil = Math.min(room.fuelPaidUntil, nextDue - WEEK_MS);
	return [{ kind: 'bad', text: 'Fuel scarcity. The gen is now decoration. It comes back on once your cash covers the fuel.' }];
}
/**
 * The mid-week top-up (review fix: an unpaid Saturday no longer means a dark week). A needed generator that is
 * out of fuel is refuelled as soon as cash covers the rest of the week (pro rata, whole naira), as long as cash
 * and savings still cover `reserve` (this Saturday's rent) afterwards. Call it on every tick after the rent loop,
 * and after a home edit, with nextDue = p.rentDueAt.
 */
export function refuel(p: HomeState & Pick<PlayerState, 'city' | 'cash' | 'savings'>, policy: string | null, now: number, nextDue: number, reserve = 0): LogLine[] {
	const room = p.rooms[p.city];
	if (!room || !isNgCity(p.city) || genOn(room, now) || nextDue <= now || !hasGen(p)) return [];
	const cost = fuelCost(p, policy);
	if (!cost || !fuelNeeded(p, policy)) return [];
	const due = Math.ceil((cost * Math.min(1, (nextDue - now) / WEEK_MS)) / 100) * 100;
	if (p.cash < due || p.cash + p.savings - due < reserve) return [];
	p.cash -= due;
	room.fuelPaidUntil = nextDue;
	fxCache.delete(p);
	return [{ kind: 'money', text: `⛽ Fuel for the gen: ${fmt(due, 'NGN')} for the rest of the week. The gen is back on.` }];
}

// ---------- cooking (update 3: real kitchens) ----------

/**
 * Heat sources: what makes "Cook at home" possible. PIECE_USES lists 'cook' on more (the mortar, the food box, the
 * self-con kitchenette): those need one of these. `fee` is minor units of naira paid on top of the food (the host's or
 * the corridor's kerosene); `rank` orders them, best first; `power`: only while the room has power for it.
 */
export const COOKERS: Readonly<Record<string, { rank: number; fee: number; name: string; power?: true }>> = {
	gasCooker: { rank: 0, fee: 0, name: 'your gas cooker' },
	keroStove: { rank: 1, fee: 0, name: 'your kerosene stove' },
	kitchenCounter: { rank: 2, fee: 0, name: 'the kitchen' },
	fittedKitchen: { rank: 2, fee: 0, name: 'the kitchen' },
	counterHob: { rank: 2, fee: 0, name: 'the kitchen' },
	counter: { rank: 2, fee: 0, name: 'the kitchen' },
	kitchenIsland: { rank: 3, fee: 0, name: 'the island hob' },
	island: { rank: 3, fee: 0, name: 'the island hob' },
	airFryer: { rank: 4, fee: 0, name: 'your air fryer', power: true },
	hostStove: { rank: 5, fee: 300_00, name: "Tunde's kerosene stove" },
	sharedKitchen: { rank: 5, fee: 300_00, name: 'the corridor kitchen' }
};
export interface Cooker {
	/** a piece id, or a fixed prop's id (fixedPieceId) */
	id: number;
	key: string;
	fixed: boolean;
	/** naira minor units on top of the food: kerosene for a stove that is not yours */
	fee: number;
	name: string;
}
/**
 * The heat source "Cook at home" uses in p.city's room, best first (your gas cooker, your kerosene stove, the room's own
 * kitchen, the island, your air fryer while it has power, then the host's or the corridor's stove for a little kerosene);
 * null: none, and cooking is refused (buy a stove or eat out). `except` skips one key (the UI asking "what if not this").
 */
export function cookerOf(p: Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city' | 'housing'>, policy: string | null = null, now = Date.now()): Cooker | null {
	const room = p.rooms?.[p.city];
	const housing = room?.housing ?? p.housing;
	let best: Cooker | null = null, bestRank = Infinity;
	const consider = (id: number, key: string, fixed: boolean) => {
		const c = own(COOKERS, key);
		if (!c || c.rank >= bestRank) return;
		if (c.power && !cookerPowered(p, id, policy, now)) return;
		bestRank = c.rank;
		best = { id, key, fixed, fee: isNgCity(p.city) ? c.fee : 0, name: c.name };
	};
	if (room) {
		// rank 0 (squat, couch): only what stands inside your corner counts, like everything else (placedEnts)
		const ids = new Set(placedEnts(p, p.city).ents.map((e) => e.id));
		for (const c of p.pieces ?? []) if (c.city === p.city && c.at && ids.has(nz(c.id))) consider(c.id, c.key, false);
	}
	shapeOf(p.city, housing).fixed.forEach((f, i) => consider(fixedPieceId(i), f.key, true));
	return best;
}
function cookerPowered(p: Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city'>, id: number, policy: string | null, now: number): boolean {
	const info = power(p, policy, now);
	if (!info.ng || info.lightOn) return true;
	const load = info.loads.find((l) => l.id === id);
	return !!load && load.via !== 'grid';
}
/** what the room says when nothing cooks (the engine's refusal and the button's reason) */
export function noStoveText(city: City, cur: Currency): string {
	const it = itemOf('keroStove');
	const price = it ? homePrice(it, city, cur) : null;
	return isNgCity(city) && price !== null
		? `No stove here. A kerosene stove is ${fmt(price, cur)} at the market, or eat out.`
		: 'No stove here. Eat out.';
}

// ---------- effects (§5.5) ----------

export interface HomeEffects {
	energyCap: number;
	weeklyVibes: number;
	belleSlow: number;
	hygieneSlow: number;
	pressureSlow: number;
	cook: number;
	cookFree: boolean;
	cookVibes: number;
	bathe: number;
	heating: number;
	study: number;
	creator: number;
	seats: number;
	light: number;
	party: number;
	net: boolean;
	noBill: boolean;
	antiMould: boolean;
}
const ZERO_FX: HomeEffects = { energyCap: 0, weeklyVibes: 0, belleSlow: 0, hygieneSlow: 0, pressureSlow: 0, cook: 0, cookFree: false, cookVibes: 0, bathe: 0, heating: 0, study: 0, creator: 0, seats: 0, light: 0, party: 0, net: false, noBill: false, antiMould: false };
export type FxInput = Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city' | 'housing' | 'phase'>;

const centre = (g: Geo, e: Ent): [number, number] => {
	if (e.layer === 'wall') {
		// a wall item sits on the wall line itself
		const [x, z, r] = e.at;
		const L = Math.max(1, e.it.fp[0]);
		if (r === 0) return [x + L / 2, z];
		if (r === 2) return [x + L / 2, z + 1];
		if (r === 3) return [x, z + L / 2];
		return [x + 1, z + L / 2];
	}
	let sx = 0;
	let sz = 0;
	for (const c of e.cells) {
		sx += (c % g.w) + 0.5;
		sz += Math.floor(c / g.w) + 0.5;
	}
	return [sx / Math.max(1, e.cells.length), sz / Math.max(1, e.cells.length)];
};
/** tv: +1 vibe if a seat cell lies in its front cone within 4 cells */
function seatInCone(g: Geo, tv: Ent, seats: Ent[]): boolean {
	const [fx, fz] = FRONT[tv.at[2]];
	const [cx, cz] = centre(g, tv);
	const [fw, fd] = tv.layer === 'wall' ? [Math.max(1, tv.it.fp[0]), 0] : footprint(tv.it, tv.at[2]);
	const halfDepth = tv.layer === 'wall' ? 0 : (fx !== 0 ? fw : fd) / 2;
	const halfWidth = (tv.layer === 'wall' ? fw : fx !== 0 ? fd : fw) / 2;
	for (const s of seats)
		for (const c of s.cells) {
			const vx = (c % g.w) + 0.5 - cx;
			const vz = Math.floor(c / g.w) + 0.5 - cz;
			const a = vx * fx + vz * fz - halfDepth;
			const lat = Math.abs(vx * fz - vz * fx);
			if (a > 0 && a <= 4 && lat <= a + halfWidth) return true;
		}
	return false;
}
const near2 = (g: Geo, a: Ent, b: Ent) => {
	for (const c of a.cells)
		for (const d of b.cells) if (Math.max(Math.abs((c % g.w) - (d % g.w)), Math.abs(Math.floor(c / g.w) - Math.floor(d / g.w))) <= 2) return true;
	return false;
};
function computeFx(p: FxInput, room: HomeRoom, policy: string | null | undefined, now: number): HomeEffects {
	const { g, ents: all } = placedEnts(p, p.city);
	const m = powerModel(p.city, room, all, policy, now);
	const ents = all.filter((e) => !m.off.has(e.id));
	const abroad = p.phase === 'abroad';
	const fxOf = (e: Ent): HomeFx => (abroad && e.it.fxAbroad ? e.it.fxAbroad : e.it.fx);
	const pw = (e: Ent) => m.pw.get(e.id) ?? 1;
	const fx: HomeEffects = { ...ZERO_FX };
	const seats = ents.filter((e) => (fxOf(e).seats ?? 0) > 0);
	const tvs = ents.filter((e) => e.key === 'tv' || e.key === 'tvWall');
	const vib: number[] = [];
	let cold = 0;
	let bestCool = 0;
	let bestStore = 0;
	let bestBath = 0;
	let otherHs = 0;
	const press = new Map<string, number>();
	const heat: number[] = [];
	let belle = 0;
	for (const e of ents) {
		const f = fxOf(e);
		const k = pw(e);
		fx.energyCap = Math.max(fx.energyCap, f.sleep ?? 0);
		let v = (f.vibes ?? 0) * k;
		if ((e.key === 'tv' || e.key === 'tvSmall' || e.key === 'tvWall') && seatInCone(g, e, seats)) v += 1 * k;
		if (e.key === 'ps5' && !tvs.some((t) => near2(g, e, t))) v *= 0.5;
		if (v > 0) vib.push(v);
		if ((f.belleSlow ?? 0) > 0) {
			cold++;
			belle = Math.max(belle, (f.belleSlow ?? 0) * k);
		}
		const hs = f.hs ?? 0;
		if (hs > 0) {
			if ((f.bathe ?? 0) > 0) bestBath = Math.max(bestBath, hs * k);
			else if (e.it.cat === 'cooling') bestCool = Math.max(bestCool, hs * k);
			else if (e.it.cat === 'store') bestStore = Math.max(bestStore, hs);
			else otherHs += hs;
		}
		if ((f.pressureSlow ?? 0) > 0) press.set(e.key, Math.max(press.get(e.key) ?? 0, f.pressureSlow ?? 0));
		fx.cook += (f.cook ?? 0) * k;
		if (f.cookFree) fx.cookFree = true;
		fx.cookVibes += f.cookVibes ?? 0;
		fx.bathe += (f.bathe ?? 0) * k;
		if ((f.heating ?? 0) > 0) heat.push(f.heating ?? 0);
		fx.study += f.study ?? 0;
		fx.creator += (f.creator ?? 0) * k;
		fx.seats += f.seats ?? 0;
		fx.light += (f.light ?? 0) * k;
		fx.party += f.party ?? 0;
		if (f.noBill) fx.noBill = true;
		if (f.antiMould) fx.antiMould = true;
		if (f.net) {
			const o = newOcc(g, 1);
			for (const s of ents) if (isSleepFloor(s.it)) addEnt(o, s);
			if (netCovers(o, e)) fx.net = true;
		}
	}
	vib.sort((a, b) => b - a);
	const dimmed = vib.reduce((a, v, i) => a + v * (HOME.dim[i] ?? 0), 0);
	heat.sort((a, b) => b - a);
	fx.energyCap = Math.min(HOME.energyCap, fx.energyCap);
	fx.weeklyVibes = r4(Math.min(HOME.weeklyVibes, dimmed + Math.floor(room.style / 20)));
	fx.belleSlow = r4(Math.min(HOME.belleSlow, belle + (cold >= 2 ? 0.05 : 0)));
	fx.hygieneSlow = r4(Math.min(HOME.hygieneSlow, bestCool + bestStore + bestBath + Math.min(0.05, otherHs)));
	fx.pressureSlow = r4(Math.min(HOME.pressureSlow, [...press.values()].reduce((a, b) => a + b, 0)));
	fx.cook = r4(Math.min(HOME.cook, fx.cook));
	fx.cookVibes = Math.min(HOME.cookVibes, fx.cookVibes);
	fx.bathe = r4(Math.min(HOME.bathe, fx.bathe));
	fx.heating = r4(Math.min(HOME.heating, (heat[0] ?? 0) + 0.2 * (heat[1] ?? 0)));
	fx.study = r4(Math.min(HOME.study, fx.study));
	fx.creator = r4(Math.min(HOME.creator, fx.creator));
	fx.light = r4(fx.light);
	return fx;
}
/** Effects of placed pieces in p.city only, cached per (city, rev, housing, phase, policy, genOn). */
export function homeFx(p: FxInput, policy: string | null = null, now = Date.now()): HomeEffects {
	const room = p.rooms?.[p.city];
	if (!room || !p.pieces) return { ...ZERO_FX };
	const key = `${p.city}|${room.rev}|${p.housing}|${p.phase}|${policy}|${genOn(room, now)}`;
	const hit = fxCache.get(p);
	if (hit && hit.key === key) return hit.fx;
	const fx = computeFx(p, room, policy, now);
	fxCache.set(p, { key, fx });
	return fx;
}
/** Same as homeFx without the cache: for drafts the editor mutates without bumping rev. */
export function homeFxFresh(p: FxInput, policy: string | null = null, now = Date.now()): HomeEffects {
	const room = p.rooms?.[p.city];
	return room && p.pieces ? computeFx(p, room, policy, now) : { ...ZERO_FX };
}

// ---------- Style 0–100 (§5.6) ----------

export type StyleInput = Pick<RoomView, 'city' | 'housing' | 'paint' | 'feature' | 'floor' | 'flavourClean' | 'pieces'>;
export interface StylePart {
	label: string;
	delta: number;
}
export interface StyleResult {
	score: number;
	raw: number;
	par: number;
	parts: StylePart[];
	/** facts the hints use */
	info: { fill: number; light: number; hasLight: boolean; hasPlant: boolean; topSet: SetKey | null; setCount: number; unreachable: { id: number; key: string }[]; parlourBed: boolean; flavour: HousingRoom['flavour'] | null };
}
const scoreOf = (raw: number, par: number) => Math.min(100, Math.round((100 * Math.max(0, raw)) / par));
const FLAVOUR_NAME: Record<string, string> = { damp: 'damp', soot: 'soot', mould: 'mould' };

export function styleOf(view: StyleInput): StyleResult {
	const city = view.city;
	const hk = housingKey(city, view.housing);
	const hr = HOUSING_ROOM[city][hk];
	const { g, rank } = geoFor(city, hk);
	const o = newOcc(g, rank);
	const ents: Ent[] = [];
	for (const p of [...view.pieces].sort((a, b) => a.id - b.id)) {
		if (!p.at) continue;
		const it = itemOf(p.key);
		if (!it) continue;
		const e = makeEnt(g, p.id, p.key, it, p.at);
		if (rank === 0 && !(e.cells.length && e.cells.every((c) => g.zone[c] === 'mine'))) continue;
		ents.push(e);
		addEnt(o, e);
	}
	const parts: StylePart[] = [];
	const push = (label: string, delta: number) => {
		if (delta) parts.push({ label, delta: Math.round(delta * 10) / 10 });
	};
	// items: the second copy of a key counts half, the third and later nothing
	const copies = new Map<string, number>();
	let items = 0;
	for (const e of ents) {
		const n = copies.get(e.key) ?? 0;
		copies.set(e.key, n + 1);
		items += e.it.style * (n === 0 ? 1 : n === 1 ? 0.5 : 0);
	}
	push('Furniture', items);
	const paint = paintOf(view.paint);
	const feat = view.feature ? paintOf(view.feature.paint) : undefined;
	const floor = floorOf(view.floor);
	push('Walls and floor', (paint?.style ?? 0) + (feat?.style ?? 0) + (floor?.style ?? 0));
	for (const h of HARMONY)
		if ((h.paints.includes(view.paint) || (view.feature && h.paints.includes(view.feature.paint))) && h.floors.includes(view.floor)) push(`"${h.name}"`, h.style);
	// set bonus: distinct keys (so twelve plastic chairs are one Naija member), plus finishes
	const members = new Map<SetKey, Set<string>>();
	const addSet = (set: SetKey | undefined, k: string) => {
		if (!set) return;
		if (!members.has(set)) members.set(set, new Set());
		members.get(set)!.add(k);
	};
	for (const e of ents) addSet(e.it.set, e.key);
	addSet(paint?.set, `paint:${view.paint}`);
	if (view.feature) addSet(feat?.set, `paint:${view.feature.paint}`);
	addSet(floor?.set, `floor:${view.floor}`);
	let topSet: SetKey | null = null;
	let setCount = 0;
	for (const [k, v] of [...members.entries()].sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : 1)))
		if (v.size > setCount) {
			topSet = k;
			setCount = v.size;
		}
	const setBonus = Math.min(12, 3 * Math.max(0, setCount - 2));
	if (topSet && setBonus) push(`${SET_NAMES[topSet]} ×${setCount}`, setBonus);
	// light
	const light = ents.reduce((a, e) => a + (e.it.fx.light ?? 0), 0);
	const hasLight = ents.some((e) => (e.it.fx.light ?? 0) > 0);
	if (hasLight) push('Light', 4);
	if (hr.flavour === 'dark' && light < 2) push('Dark basement', -6);
	if ((paint?.darkPenalty || feat?.darkPenalty) && !hasLight) push('Navy with no light', -2);
	const hasPlant = ents.some((e) => e.key === 'plant');
	if (hasPlant) push('Plant', 3);
	// fill ratio: floor-layer cells ÷ editable floor cells
	let editable = 0;
	for (let c = 0; c < g.w * g.d; c++) if (g.zone[c] !== 'host' && (rank > 0 || g.zone[c] === 'mine') && g.fixedKey[c] === null) editable++;
	let filled = 0;
	for (let c = 0; c < g.w * g.d; c++) if (o.floor[c]) filled++;
	const fill = editable ? filled / editable : 0;
	if (fill >= 0.25 && fill <= 0.55) push('Balanced floor', 8);
	else if ((fill >= 0.15 && fill < 0.25) || (fill > 0.55 && fill <= 0.7)) push('Floor space', 3);
	else if (fill > 0.7) push('Cramped. Even Lagos traffic moves.', -6);
	else if (fill < 0.1) push('Empty', -4);
	// reachability: every seat and bed reachable from the main door
	const seen = reachFromDoor(o);
	const unreachable: { id: number; key: string }[] = [];
	for (const e of ents) {
		if (e.layer !== 'floor' || !((e.it.fx.seats ?? 0) > 0 || isSleepFloor(e.it))) continue;
		let ok = false;
		for (const c of e.cells) {
			const x = c % g.w;
			const z = Math.floor(c / g.w);
			if (g.mainFront.includes(c)) ok = true;
			for (let r = 0; r < 4 && !ok; r++) if (canStep(g, x, z, r) && seen[(z + DZ[r]) * g.w + x + DX[r]]) ok = true;
			if (ok) break;
		}
		if (!ok) {
			unreachable.push({ id: e.id, key: e.key });
			push(`Can't reach the ${lc(e.it.name)}`, -5);
		}
	}
	// layout
	const parlourBed = g.hasBed && ents.some((e) => isSleepFloor(e.it) && e.cells.some((c) => g.zone[c] === 'room'));
	if (parlourBed) push('Parlour is not for sleeping', -3);
	const fl = hr.flavour && FLAVOUR_NAME[hr.flavour] && !view.flavourClean ? hr.flavour : null;
	if (fl) push(cap1(FLAVOUR_NAME[fl]), -3);
	const raw = Math.round(parts.reduce((a, p) => a + p.delta, 0) * 10) / 10;
	return {
		score: scoreOf(raw, g.shape.par),
		raw,
		par: g.shape.par,
		parts,
		info: { fill, light, hasLight, hasPlant, topSet, setCount, unreachable, parlourBed, flavour: fl }
	};
}

export interface RoomHint {
	text: string;
	/** Style points (0–100 scale) the change would add */
	delta: number;
}
/** The best few single changes, top 3: "Add a light: +7", "Clear a path to the bed: +9", ... */
export function roomHints(view: StyleInput): RoomHint[] {
	const s = styleOf(view);
	const par = s.par;
	const gain = (rawDelta: number) => scoreOf(s.raw + rawDelta, par) - s.score;
	const hints: RoomHint[] = [];
	const add = (text: string, delta: number) => {
		if (delta > 0) hints.push({ text: `${text}: +${delta}`, delta });
	};
	const city = view.city;
	const rank = rankOf(city, housingKey(city, view.housing));
	const navy = paintOf(view.paint) === PAINT_CATALOG.navy || (view.feature && paintOf(view.feature.paint) === PAINT_CATALOG.navy);
	if (!s.info.hasLight) add('Add a light', gain(4 + 1 + (navy ? 2 : 0)));
	else if (housingRoom(city, view.housing).flavour === 'dark' && s.info.light < 2) add('More light for the basement', gain(6));
	for (const u of s.info.unreachable.slice(0, 2)) add(`Clear a path to the ${lc(itemOf(u.key)!.name)}`, gain(5));
	if (s.info.flavour && rank > 0) add(`Repaint: removes the ${s.info.flavour}`, gain(3));
	if (s.info.topSet && s.info.setCount >= 2 && s.info.setCount < 6) add(`One more ${SET_NAMES[s.info.topSet]} piece`, gain(3));
	if (s.info.fill > 0.7) {
		let best: { name: string; d: number } | null = null;
		for (const p of view.pieces) {
			const it = itemOf(p.key);
			if (!it || layerOf(it) !== 'floor' || it.starter) continue;
			const d = styleOf({ ...view, pieces: view.pieces.filter((x) => x.id !== p.id) }).score - s.score;
			if (!best || d > best.d) best = { name: lc(it.name), d };
		}
		if (best) add(`Too packed: box the ${best.name}`, best.d);
	} else if (s.info.fill < 0.25) add('Fill the floor a little', gain(s.info.fill < 0.1 ? 12 : s.info.fill < 0.15 ? 8 : 5));
	if (!s.info.hasPlant) add('Add a plant', gain(6));
	if (s.info.parlourBed) add('Move the bed to the bedroom', gain(3));
	return hints.sort((a, b) => b.delta - a.delta).slice(0, 3);
}

// ---------- checklist ----------

export interface ChecklistStep {
	key: 'room' | 'sleep' | 'buy' | 'finish' | 'style';
	label: string;
	done: boolean;
}
export interface Checklist {
	steps: ChecklistStep[];
	done: number;
	complete: boolean;
	rewarded: boolean;
}
/** The first-room checklist, read from state. Completing it pays +10 vibes once (cooldowns.homeChecklist). */
export function checklist(p: Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city' | 'housing' | 'cooldowns'>): Checklist {
	const room = p.rooms[p.city];
	const hr = housingRoom(p.city, room?.housing ?? p.housing);
	const ents = room ? placedEnts(p, p.city).ents : [];
	const steps: ChecklistStep[] = [
		{ key: 'room', label: 'Get your own room', done: rankOf(p.city, housingKey(p.city, p.housing)) >= 1 },
		{ key: 'sleep', label: 'Place something to sleep on', done: ents.some((e) => isSleepFloor(e.it)) },
		{ key: 'buy', label: 'Buy anything for your home', done: p.pieces.some((c) => c.paid > 0) || Object.values(p.rooms).some((r) => (r?.owned.length ?? 0) > 0) },
		{ key: 'finish', label: 'Paint a wall or lay a rug', done: !!room && (room.paint !== hr.paint || !!room.feature || room.floor !== hr.floor || ents.some((e) => e.layer === 'rug')) },
		{ key: 'style', label: 'Reach Style 40', done: (room?.style ?? 0) >= 40 }
	];
	const done = steps.filter((s) => s.done).length;
	return { steps, done, complete: done === steps.length, rewarded: (p.cooldowns?.homeChecklist ?? 0) === 1 };
}
/** Pays the checklist's +10 vibes once, in place (call after move/rehome; edits and tidy pay it themselves). */
export function claimChecklist(p: Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city' | 'housing' | 'cooldowns' | 'vibes'>): LogLine[] {
	const cl = checklist(p);
	if (!cl.complete || cl.rewarded) return [];
	p.vibes = Math.max(0, Math.min(100, p.vibes + 10));
	p.cooldowns = { ...(p.cooldowns ?? {}), homeChecklist: 1 };
	return [{ kind: 'good', text: 'Room checklist done: +10✨' }];
}

// ---------- lifecycle (§2.1, §2.2) ----------

/** newPlayer: the room for p.city and its starters. */
export function initHome<T extends Pick<PlayerState, 'city' | 'housing'> & Partial<HomeState>>(p: T, now: number): T & HomeState {
	const s = p as T & HomeState;
	s.pieces = [];
	s.rooms = {};
	s.nextPieceId = 1;
	ensureRoom(s, s.city, s.housing, now);
	s.furniture = legacyView(s);
	return s;
}

type MigrateInput = Pick<PlayerState, 'city' | 'housing' | 'currency' | 'homes'> & { cooldowns?: Record<string, number>; furniture?: string[] } & Partial<Omit<HomeState, 'furniture'>>;
/**
 * v1 → 3D rooms (§2.1). Runs only when `s.pieces === undefined`, so it is idempotent; fixed ordering
 * makes it deterministic. Pass a stable `now` (e.g. s.lastTickAt) so in-memory reads match the save.
 * No refunds: legacy pieces keep a paid price at or below what was actually paid.
 */
export function migrateHome<T extends MigrateInput>(s: T, now: number): T & HomeState {
	const h = s as T & HomeState;
	if (s.pieces !== undefined) return h;
	const legacy = [...new Set(Array.isArray(s.furniture) ? s.furniture : [])].filter((k) => {
		const it = typeof k === 'string' ? itemOf(k) : undefined;
		return !!it && !it.starter && !it.earned;
	});
	h.pieces = [];
	h.rooms = {};
	h.nextPieceId = 1;
	h.cooldowns ??= {};
	const city = s.city;
	h.rooms[city] = defaultRoom(city, s.housing);
	grantStarters(h, city, now);
	const ngHome = (): City => {
		if (isNgCity(city)) return city;
		for (const c of CITY_ORDER) if (isNgCity(c) && s.homes?.[c]) return c;
		return 'lagos';
	};
	const customs = new Set<number>();
	const genCities = new Set<City>();
	const gensMigrated = new Set<City>();
	for (const k of legacy) {
		const it = itemOf(k)!;
		const price = homePrice(it, city, s.currency);
		let target: City = city;
		let paid: number;
		let cur: Currency = s.currency;
		if (price === null) {
			// not sold in this country (a gen abroad): boxed in your Nigerian room, no refund
			target = ngHome();
			if (!h.rooms[target]) {
				h.rooms[target] = defaultRoom(target, s.homes?.[target] ?? 'squat');
				grantStarters(h, target, now);
			}
			paid = (it.ng ?? 0) * 100;
			cur = 'NGN';
			customs.add(h.nextPieceId);
		} else {
			// legacy prices were naira; abroad they were paid at the FX rate, so cap at FX_BASE (rates only rise)
			const legacyNaira = (it.ng ?? 0) * 100;
			paid = s.currency === 'NGN' ? price : Math.min(price, Math.round(legacyNaira / FX_BASE[s.currency]));
		}
		h.pieces.push({ id: h.nextPieceId++, key: k, city: target, at: null, paid, cur, boughtAt: now });
		if (k === 'gen' || k === 'solar') genCities.add(target);
		if (k === 'gen') gensMigrated.add(target);
	}
	// gen and solar owners keep their protection from estimated bills
	for (const c of CITY_ORDER)
		if (genCities.has(c) && !h.pieces.some((x) => x.city === c && x.key === 'prepaidMeter'))
			h.pieces.push({ id: h.nextPieceId++, key: 'prepaidMeter', city: c, at: null, paid: 0, cur: 'NGN', boughtAt: now });
	// customs items arrive boxed in the Nigerian room; everything else is arranged (what does not fit stays boxed)
	for (const c of CITY_ORDER) {
		const ids = h.pieces.filter((x) => x.city === c && !customs.has(x.id)).map((x) => x.id);
		if (ids.length) autoPlace(h, c, { ids });
	}
	for (const c of gensMigrated) h.rooms[c]!.fuelPaidUntil = now + 2 * WEEK_MS;
	for (const c of CITY_ORDER) refreshStyle(h, c);
	h.cooldowns.homeMigrated = h.pieces.filter((x) => x.city === city && x.at).length + 1;
	if (customs.size) h.cooldowns.homeCustoms = 1;
	h.furniture = legacyView(h);
	return h;
}
const CUSTOMS_NAME: Record<string, string> = { gen: 'generator', solar: 'solar panels', heater: 'water heater' };
/** The one-time migration lines, written by the next tick. Clears the flags. */
export function takeMigrationLog(p: Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'city' | 'cooldowns'>): LogLine[] {
	const n = p.cooldowns?.homeMigrated ?? 0;
	if (n <= 0) return [];
	// what is still in boxes here (not the starters): in a corner (squat, couch) only the corner counts, so say so
	// and say how to get it back, instead of "we arranged 3 things" when those 3 were the mat, bucket and bag (review fix)
	const mine = p.pieces.filter((x) => {
		const it = itemOf(x.key);
		return x.city === p.city && !!it && !it.starter && layerOf(it) !== 'utility';
	});
	const boxed = mine.filter((x) => !x.at).length;
	const placed = mine.length - boxed;
	const corner = rankOf(p.city, p.rooms?.[p.city]?.housing ?? '') === 0;
	const thing = (k: number) => `${k} ${k === 1 ? 'thing' : 'things'}`;
	const what = !mine.length
		? `We arranged ${thing(n - 1)}.`
		: !boxed
			? `We arranged ${thing(placed)} of yours.`
			: corner
				? `${placed ? `We arranged ${thing(placed)} of yours; ` : ''}${placed ? '' : 'Your '}${thing(boxed)} ${boxed === 1 ? 'is' : 'are'} in boxes, because a corner only fits a few and only the corner counts. Rent a room and the movers unpack them.`
				: `We arranged ${thing(placed)} of yours; ${thing(boxed)} did not fit and ${boxed === 1 ? 'is' : 'are'} in boxes. Tap Tidy or place ${boxed === 1 ? 'it' : 'them'} yourself.`;
	const logs: LogLine[] = [
		{
			kind: 'info',
			text: `Your room is now 3D. ${what} Two changes: only your best bed counts, and appliances in Nigeria need light. Effects are per city, and home weekly vibes are capped at 14. Tap Design your room.`
		}
	];
	if (p.cooldowns.homeCustoms) {
		const away = p.pieces.filter((x) => x.city !== p.city && !itemOf(x.key)?.starter && x.key !== 'prepaidMeter');
		const where = away[0]?.city;
		if (away.length && where)
			logs.push({ kind: 'bad', text: `Customs did not let the ${away.map((x) => CUSTOMS_NAME[x.key] ?? lc(itemOf(x.key)!.name)).join(', ')} through. ${away.length > 1 ? 'They are' : 'It is'} in your ${CITY_NAME[where]} room.` });
	}
	p.cooldowns.homeMigrated = 0;
	p.cooldowns.homeCustoms = 0;
	return logs;
}

/**
 * Move or eviction: if the shell does not match p.housing, reset paint, floor and owned finishes to the
 * new housing's defaults, box everything in this city and let the movers auto-place it.
 * A no-op when the shell already matches, so it is idempotent.
 */
export function rehome(p: HomeState & Pick<PlayerState, 'city' | 'housing'>, opts: { evicted?: boolean; now?: number; city?: City; housing?: string } = {}): LogLine[] {
	// PROPERTY-SPEC §1.4: `city` and `housing` default to p.city and p.housing, so fly can re-lay a Nigerian city whose lease ended
	const city = opts.city ?? p.city;
	const hk = housingKey(city, opts.housing ?? (city === p.city ? p.housing : (p.rooms[city]?.housing ?? '')));
	const old = p.rooms[city];
	if (!old) {
		ensureRoom(p, city, hk, opts.now ?? Date.now());
		touchRoom(p, city);
		return [];
	}
	if (old.housing === hk) return [];
	p.rooms[city] = { ...defaultRoom(city, hk), rev: old.rev, fuelPaidUntil: old.fuelPaidUntil };
	for (const c of p.pieces) if (c.city === city) c.at = null;
	const { placed, boxed } = autoPlace(p, city);
	touchRoom(p, city);
	if (opts.evicted) return [{ kind: 'bad', text: `Your things are in Ghana-must-go bags. ${placed.length} fit in your corner, ${boxed.length} in boxes. 🛍️` }];
	if (!placed.length && !boxed.length) return [];
	return [{ kind: 'info', text: `The movers placed ${placed.length} ${placed.length === 1 ? 'thing' : 'things'}. ${boxed.length ? `${boxed.length} ${boxed.length === 1 ? 'is' : 'are'} in boxes.` : 'Nothing is in boxes.'}` }];
}
/**
 * Safety net for withDefaults (after migrateHome): makes rooms[p.city] exist and match p.housing when
 * something changed city or housing without the lifecycle hooks (dev-set, older code paths). Cheap,
 * deterministic and idempotent: a no-op when the room already matches. Returns true if it changed anything.
 */
export function syncHome(p: HomeState & Pick<PlayerState, 'city' | 'housing'>, now: number): boolean {
	const room = p.rooms[p.city];
	// a shell that gained a fixed prop (update 3's kitchens) where a piece already stood: that piece goes to its box
	const refit = fitShells(p);
	if (room && room.housing === housingKey(p.city, p.housing)) return refit;
	if (!room) {
		ensureRoom(p, p.city, p.housing, now);
		touchRoom(p, p.city);
	} else rehome(p, { now });
	return true;
}
/**
 * Saves from before a shell gained a fixed prop (update 3: Tunde's stove, the corridor kitchen, the kitchenette, the fitted
 * kitchens abroad) can have a piece on its cells. Cheap check on every read (cells against the shell's fixed cells); only
 * when one overlaps does the full validation run and box what no longer fits (rev bumps, so an open editor reloads).
 */
export function fitShells(p: HomeState & Pick<PlayerState, 'city'>): boolean {
	let changed = false;
	for (const city of CITY_ORDER) {
		const room = p.rooms?.[city];
		if (!room) continue;
		const { g } = geoFor(city, room.housing);
		let hit = false;
		for (const c of p.pieces ?? []) {
			if (c.city !== city || !c.at) continue;
			const it = itemOf(c.key);
			if (!it) continue;
			const layer = layerOf(it);
			if (layer !== 'floor' && layer !== 'rug') continue;
			const [fw, fd] = footprint(it, c.at[2]);
			for (let dz = 0; dz < fd && !hit; dz++)
				for (let dx = 0; dx < fw && !hit; dx++) {
					const x = c.at[0] + dx, z = c.at[1] + dz;
					if (inGrid(g, x, z) && g.fixedKey[z * g.w + x] !== null) hit = true;
				}
			if (hit) break;
		}
		if (!hit) continue;
		if (boxInvalid(p, city).length) {
			touch(p, city, p.city);
			fxCache.delete(p);
			changed = true;
		}
	}
	return changed;
}
/** The five finish fields a home keeps while you do not live there (PROPERTY-SPEC §1.4, §2.4). */
export type Finishes = Pick<HomeRoom, 'paint' | 'feature' | 'floor' | 'owned' | 'flavourClean'>;
/** A copy of a room's finishes: paint, feature wall, floor, the finishes paid for in this shell, and a cleaned decal. */
export function finishesOf(room: Pick<HomeRoom, 'paint' | 'feature' | 'floor' | 'owned'> & { flavourClean?: boolean }): Finishes {
	return { paint: room.paint, feature: room.feature ? { ...room.feature } : null, floor: room.floor, owned: [...room.owned], flavourClean: !!room.flavourClean };
}
/** The shell's own finishes (what a home you never decorated looks like). */
export const shellFinishes = (city: City, shell: string): Finishes => finishesOf(defaultRoom(city, shell));
/** Sets the five finish fields on rooms[city] (it must exist), then touchRoom. Pieces do not move. */
export function applyFinishes(p: HomeState & Pick<PlayerState, 'city'>, city: City, f: Finishes) {
	const room = p.rooms[city];
	if (!room) return;
	room.paint = f.paint;
	room.feature = f.feature ? { ...f.feature } : null;
	room.floor = f.floor;
	room.owned = [...f.owned];
	room.flavourClean = !!f.flavourClean;
	touchRoom(p, city);
}
/** Style of a bare shell with these finishes: the bare-let rent multiplier's input (PROPERTY-SPEC §2.5 finishMult). */
export function finishStyle(city: City, shell: string, f: Finishes | null): number {
	const ff = f ?? shellFinishes(city, shell);
	return styleOf({ city, housing: housingKey(city, shell), paint: ff.paint, feature: ff.feature, floor: ff.floor, flavourClean: !!ff.flavourClean, pieces: [] }).score;
}
/** travel (after p.city and p.housing are set): nothing moves; a first visit creates the room with starters. */
export function onTravel(p: HomeState & Pick<PlayerState, 'city' | 'housing'>, now: number): LogLine[] {
	const city = p.city;
	if (ensureRoom(p, city, p.housing, now)) {
		touchRoom(p, city);
		const hr = housingRoom(city, p.housing);
		return isNgCity(city) && rankOf(city, housingKey(city, p.housing)) === 0 ? [{ kind: 'info', text: `Your friend in ${AREA[hr.variant] ?? CITY_NAME[city]} lent you a mat.` }] : [];
	}
	const logs = rehome(p, { now });
	fxCache.delete(p);
	p.furniture = legacyView(p);
	return logs;
}
/** fly (after p.city = dest and p.housing = its first rented key): new room with the foodstuff suitcase. */
export function onFly(p: HomeState & Pick<PlayerState, 'city' | 'housing'>, now: number): LogLine[] {
	const logs = onTravel(p, now);
	if (p.pieces.some((c) => isNgCity(c.city) && !itemOf(c.key)?.starter)) logs.push({ kind: 'info', text: 'Your family is keeping your room.' });
	return logs;
}
/** deportHome (after p.city = 'lagos', p.housing = 'squat'): the abroad rooms and pieces are gone. */
export function onDeport(p: HomeState & Pick<PlayerState, 'city' | 'housing'>, now: number): LogLine[] {
	const logs: LogLine[] = [];
	const lost = p.pieces.filter((c) => !isNgCity(c.city)).length;
	p.pieces = p.pieces.filter((c) => isNgCity(c.city));
	for (const c of CITY_ORDER) if (!isNgCity(c)) delete p.rooms[c];
	// a fail-state line: a digit and an emoji (share-checks §4)
	if (lost) logs.push({ kind: 'bad', text: `Your landlord kept your things: ${lost} ${lost === 1 ? 'piece' : 'pieces'}, and the duvet. 🧳` });
	logs.push(...onTravel(p, now));
	return logs;
}

// ---------- actions (§5.2, §5.3, §5.7) ----------

function cloneHome(p: HomeState): HomeState {
	const rooms: HomeState['rooms'] = {};
	for (const c of CITY_ORDER) {
		const r = p.rooms?.[c];
		if (r) rooms[c] = { ...r, owned: [...r.owned], feature: r.feature ? { ...r.feature } : null };
	}
	return {
		pieces: (p.pieces ?? []).map((c) => ({ ...c, at: c.at ? ([...c.at] as At) : null })),
		rooms,
		nextPieceId: p.nextPieceId ?? 1,
		furniture: [...(p.furniture ?? [])]
	};
}
const fxRate = (ctx: HomeCtx, cur: Currency) => ctx.fx?.(cur) ?? (cur === 'NGN' ? 1 : FX_BASE[cur]);
function guard(p: HomePlayer, ctx: HomeCtx, buying: boolean) {
	if (p.phase === 'done') throw new HomeError('This life is finished. Start a new one from your profile.');
	if (p.vacationUntil !== null && p.vacationUntil !== undefined && ctx.now < p.vacationUntil) throw new HomeError('You are in Lagos for December. Your room will wait.');
	if (buying && p.detainedUntil !== null && p.detainedUntil !== undefined && ctx.now < p.detainedUntil) throw new HomeError('You are detained.');
}
/** Every shop of an item, with names, for "Sold at" copy (same-country cities first). */
export function soldAt(shops: readonly string[], city: City): { city: City; id: string; name: string; area: string }[] {
	const order = [...CITY_ORDER].sort((a, b) => Number(isNgCity(b) === isNgCity(city)) - Number(isNgCity(a) === isNgCity(city)) || Number(b === city) - Number(a === city));
	const out: { city: City; id: string; name: string; area: string }[] = [];
	for (const c of order)
		for (const id of shops) {
			const pl = PLACES[c].find((x) => x.id === id);
			if (pl) out.push({ city: c, id, name: pl.name, area: pl.area });
		}
	return out;
}
function netWorth(p: HomePlayer, ctx: HomeCtx) {
	return ctx.netWorthNaira ?? ((p.cash + p.savings) / 100) * fxRate(ctx, p.currency);
}
/** Step 4 gates shared by buys and finishes. */
function shopGate(p: HomePlayer, ctx: HomeCtx, shops: readonly string[], needs: HomeItem['needs']) {
	if (needs?.cities && !needs.cities.includes(p.city)) throw new HomeError('Not sold in this city.');
	if (ctx.placeIds && !shops.some((id) => ctx.placeIds!.includes(id))) {
		const s = soldAt(shops, p.city).slice(0, 2);
		throw new HomeError(s.length ? `Sold at ${s.map((x) => `${x.name} in ${x.area}`).join(' or ')} only.` : 'Not sold in this city.');
	}
	if (needs?.milestone && !p.milestones.includes(needs.milestone)) throw new HomeError('You have not earned this one yet.');
	if (needs?.minNetWorthNaira && netWorth(p, ctx) < needs.minNetWorthNaira)
		throw new HomeError(`Security at the door looked at your shoes and said "you no fit enter". Net worth ₦${needs.minNetWorthNaira.toLocaleString()} and above, please.`);
	if (needs?.months && !needs.months.includes(new Date(ctx.now + LAGOS_UTC_OFFSET_MS).getUTCMonth())) throw new HomeError('Not in season.');
	if (needs?.jet && !p.jet) throw new HomeError('You need a jet for this one.');
}
function buyGate(p: HomePlayer, ctx: HomeCtx, rank: Rank, it: HomeItem): number {
	// earned and free starters first, so buying a `mat` gets its own message, not "Not sold in this country".
	// (ghanaMustGo is a starter that is also sold, so only priceless starters are refused here)
	if (it.earned || (it.starter && it.ng === null && it.ab === null)) throw new HomeError("You earn this one, you don't buy it.");
	const price = homePrice(it, p.city, p.currency);
	if (price === null) throw new HomeError('Not sold in this country.');
	shopGate(p, ctx, it.shops, it.needs);
	if (rank < it.min) throw new HomeError(rank === 0 ? 'You are squatting. Where will you put it? Get a room first.' : it.min === 3 ? 'That one needs a flat. Your room cannot carry this flex.' : 'That one needs a self-con or bigger.');
	return price;
}
function finishGate(p: HomePlayer, ctx: HomeCtx, rank: Rank, room: HomeRoom, op: Extract<HomeOp, { op: 'finish' }>): { cost: number; f: HomeFinish } {
	const abroad = !isNgCity(p.city);
	const hr = housingRoom(p.city, room.housing);
	if (rank === 0) throw new HomeError("It's not your room to paint.");
	let f: HomeFinish | undefined;
	if (op.part === 'floor') {
		f = floorOf(op.key);
		if (!f) throw badPlan();
		if (abroad && rank < 3) throw new HomeError('Landlord said no. Deposit.');
	} else {
		const pf = paintOf(op.key);
		if (!pf) throw badPlan();
		if (abroad && rank === 1 && !(op.part === 'feature' && op.key === 'peelStick')) throw new HomeError('Landlord said no. Deposit.');
		if (op.part === 'paint' && pf.feature) throw new HomeError('That one is for a feature wall.');
		f = pf;
	}
	const isDefault = op.key === (op.part === 'floor' ? hr.floor : hr.paint);
	const clearing = op.part === 'feature' && op.key === room.paint;
	if (isDefault || clearing || room.owned.includes(op.key)) return { cost: 0, f };
	const cost = finishPrice(f, p.city, p.currency, rank);
	if (cost === null) throw new HomeError('Not sold in this country.');
	// landlord finishes (distemper, magnolia, cement, carpet) are free and sold nowhere: always allowed
	if (cost > 0) shopGate(p, ctx, f.shops, f.needs);
	return { cost, f };
}
/** "The movers rolled up the raffia mat." for mats lifted by autoPlace when a real bed arrived. */
function rolledLogs(s: Pick<HomeState, 'pieces'>, rolled: readonly number[]): LogLine[] {
	return rolled.map((id) => ({ kind: 'info', text: `The movers rolled up the ${lc(itemOf(s.pieces.find((c) => c.id === id)?.key)?.name ?? 'mat')}. It is in a box, in case.` }));
}
/** Delivery vibes (once per checkout, 2 h cooldown) and the checklist reward. */
function rewards(p: HomePlayer, ctx: HomeCtx, s: HomeState, subtotal: number, logs: LogLine[]): { vibes: number; cooldowns: Record<string, number> } {
	let vibes = 0;
	const cooldowns: Record<string, number> = {};
	if (subtotal > 0 && ctx.now >= (p.cooldowns?.homeVibesAt ?? 0)) {
		const naira = (subtotal / 100) * fxRate(ctx, p.currency);
		vibes += Math.min(HOME.deliveryVibes.max, Math.ceil(naira / HOME.deliveryVibes.perNaira));
		cooldowns.homeVibesAt = ctx.now + HOME.deliveryVibes.cooldownMs;
	}
	const cl = checklist({ pieces: s.pieces, rooms: s.rooms, city: p.city, housing: p.housing, cooldowns: p.cooldowns ?? {} });
	if (cl.complete && !cl.rewarded) {
		vibes += 10;
		cooldowns.homeChecklist = 1;
		logs.push({ kind: 'good', text: 'Room checklist done: +10✨' });
	}
	return { vibes, cooldowns };
}

/**
 * The editor's one atomic commit (§5.3). Validates the whole batch on a clone, the final state is
 * checked (so swaps work), then prices, ids, auto-placement, finishes, delivery vibes and logs.
 * `rev` null skips the stale-tab check (legacy quick buy). Throws HomeError.
 */
export function applyHomeOps(p: HomePlayer, ctx: HomeCtx, ops: readonly HomeOp[], rev: number | null): HomeChange {
	if (!Array.isArray(ops) || ops.length > HOME.ops.maxOps) throw badPlan();
	const nBuys = ops.filter((o) => o?.op === 'buy').length;
	const nFin = ops.filter((o) => o?.op === 'finish').length;
	if (nBuys > HOME.ops.maxBuys || nFin > HOME.ops.maxFinish) throw badPlan();
	guard(p, ctx, nBuys + nFin > 0);
	const s = cloneHome(p);
	const city = p.city;
	if (!s.rooms[city]) ensureRoom(s, city, p.housing, ctx.now);
	const room = s.rooms[city]!;
	if (rev !== null && rev !== room.rev) throw new HomeError(MSG.stale, 409);
	const rank = rankOf(city, room.housing);
	const tmp = new Map<number, Piece>();
	const bought: Piece[] = [];
	const auto = new Set<number>();
	const finishLogs: LogLine[] = [];
	let subtotal = 0;
	let finishTotal = 0;
	const findPiece = (id: number): { piece: Piece; it: HomeItem } => {
		if (!Number.isInteger(id)) throw badPlan();
		const piece = id < 0 ? tmp.get(id) : s.pieces.find((c) => c.id === id);
		if (!piece) throw new HomeError(MSG.notYours);
		if (piece.city !== city) throw new HomeError(`That is in your ${CITY_NAME[piece.city]} home. You are in ${CITY_NAME[city]}.`);
		const it = itemOf(piece.key);
		if (!it) throw badPlan();
		return { piece, it };
	};
	const tintOk = (it: HomeItem, t: unknown) => typeof t === 'number' && Number.isInteger(t) && t >= 0 && t < (it.tints?.length ?? 0);
	for (const op of ops) {
		if (!op || typeof op !== 'object') throw badPlan();
		switch (op.op) {
			case 'buy': {
				if (!Number.isInteger(op.tmp) || op.tmp >= 0 || tmp.has(op.tmp)) throw badPlan();
				if (op.at !== undefined && (!Array.isArray(op.at) || op.at.length !== 3)) throw badPlan();
				const it = itemOf(op.key);
				if (!it) throw badPlan();
				const price = buyGate(p, ctx, rank, it);
				if (op.tint !== undefined && !tintOk(it, op.tint)) throw new HomeError('That colour is not available.');
				const piece: Piece = { id: op.tmp, key: op.key, city, at: op.at ? ([...op.at] as At) : null, paid: price, cur: p.currency, boughtAt: ctx.now };
				if (op.tint !== undefined) piece.tint = op.tint;
				s.pieces.push(piece);
				tmp.set(op.tmp, piece);
				bought.push(piece);
				if (!op.at) auto.add(op.tmp);
				subtotal += price;
				break;
			}
			case 'place': {
				const { piece } = findPiece(op.id);
				if (!Array.isArray(op.at) || op.at.length !== 3) throw badPlan();
				piece.at = [...op.at] as At;
				auto.delete(piece.id);
				break;
			}
			case 'box': {
				const { piece } = findPiece(op.id);
				piece.at = null;
				auto.delete(piece.id);
				break;
			}
			case 'tint': {
				const { piece, it } = findPiece(op.id);
				if (!tintOk(it, op.tint)) throw new HomeError('That colour is not available.');
				piece.tint = op.tint;
				break;
			}
			case 'finish': {
				if ((op.part !== 'paint' && op.part !== 'feature' && op.part !== 'floor') || (op.wall !== undefined && !(op.wall === 0 || op.wall === 1 || op.wall === 2 || op.wall === 3))) throw badPlan();
				const { cost, f } = finishGate(p, ctx, rank, room, op);
				const what = cost ? fmt(cost, p.currency) : 'free, you already paid';
				if (op.part === 'paint') {
					room.paint = op.key;
					finishLogs.push({ kind: 'money', text: `🎨 Painted the walls ${lc(f.name)}: ${what}.` });
				} else if (op.part === 'feature') {
					room.feature = op.key === room.paint ? null : { wall: op.wall ?? 0, paint: op.key }; // no wall given = the north (back) wall
					finishLogs.push({ kind: 'money', text: room.feature ? `🎨 Feature wall: ${lc(f.name)}, ${what}.` : '🎨 Feature wall painted over.' });
				} else {
					room.floor = op.key;
					finishLogs.push({ kind: 'money', text: `🧱 New floor: ${lc(f.name)}, ${what}.` });
				}
				if (cost > 0) {
					if (!room.owned.includes(op.key)) room.owned.push(op.key);
					if (op.part !== 'floor') room.flavourClean = true;
				}
				finishTotal += cost;
				break;
			}
			default:
				throw badPlan();
		}
	}
	// copies and caps (buys only; rehoming may already be over the cap)
	if (bought.length) {
		for (const key of new Set(bought.map((b) => b.key))) {
			const it = itemOf(key)!;
			const max = it.max ?? 2;
			if (s.pieces.filter((c) => c.city === city && c.key === key).length > max)
				throw new HomeError(key === 'plasticChair' ? 'You have enough plastic chairs. This is not an owambe.' : `You have enough of those (${max} per home). This is not an owambe.`);
		}
		const counted = (c: Piece) => layerOf(itemOf(c.key) ?? HOME_CATALOG.plant) !== 'utility';
		const capHere = HOME.capByRank[rank];
		if (s.pieces.filter((c) => c.city === city && counted(c)).length > capHere) throw new HomeError(`Your room holds ${capHere} things at this size. Sell something first.`);
		if (s.pieces.filter(counted).length > HOME.capTotal) throw new HomeError(`You own ${HOME.capTotal} things already. Sell something first.`);
	}
	// steps 5–11 on the final state
	const v = validateHome(placeInput(s, city));
	if (!v.ok) throw new HomeError(v.reason);
	const total = subtotal + finishTotal;
	if (total > p.cash) throw new HomeError(`You need ${fmt(total, p.currency)} in cash for your order. You have ${fmt(p.cash, p.currency)}.`);
	// real ids, then auto-place the buys that came without a spot
	const ids: Record<number, number> = {};
	const autoReal: number[] = [];
	for (const b of bought) {
		const real = s.nextPieceId++;
		ids[b.id] = real;
		if (auto.has(b.id)) autoReal.push(real);
		b.id = real;
	}
	const { boxed, rolled } = autoPlace(s, city, { ids: autoReal });
	// a new generator comes with a first tank, until rent day (fuel is then charged with the rent)
	if (bought.some((b) => itemOf(b.key)!.src?.fuel) && room.fuelPaidUntil <= ctx.now) room.fuelPaidUntil = p.rentDueAt > ctx.now ? p.rentDueAt : ctx.now + WEEK_MS;
	// an empty commit (Done with nothing pending) leaves rev alone, so other tabs do not go stale
	if (ops.length) touch(s, city, p.city);
	const logs: LogLine[] = [];
	if (bought.length) {
		const names = bought.map((b) => itemOf(b.key)!.name).join(', ');
		if (isNgCity(city)) {
			const it0 = itemOf(bought[0].key)!;
			const shop = soldAt(it0.shops, city).find((x) => x.city === city && (!ctx.placeIds || ctx.placeIds.includes(x.id)));
			logs.push({ kind: 'money', text: `Delivered${shop ? ` from ${shop.name}` : ''}: ${names}. The okada man wants ₦500 "for fuel". ${fmt(subtotal, p.currency)} paid.` });
		} else logs.push({ kind: 'money', text: `Delivered: ${names}. The driver left it in the hallway and ran. ${fmt(subtotal, p.currency)} paid.` });
		for (const id of boxed) logs.push({ kind: 'info', text: `No space for the ${lc(itemOf(s.pieces.find((c) => c.id === id)!.key)!.name)}. It is in a box.` });
		logs.push(...rolledLogs(s, rolled));
	}
	logs.push(...finishLogs);
	const r = rewards(p, ctx, s, subtotal, logs);
	return { home: s, cash: -total, vibes: r.vibes, cooldowns: r.cooldowns, logs, ids };
}

/** Sell one piece at RESALE[tier] of what was paid (§5.3 homeSell). */
export function sellPiece(p: HomePlayer, ctx: HomeCtx, id: number): HomeChange {
	guard(p, ctx, false);
	if (!Number.isInteger(id)) throw badPlan();
	const s = cloneHome(p);
	const piece = s.pieces.find((c) => c.id === id);
	if (!piece) throw new HomeError(MSG.notYours);
	if (piece.city !== p.city) throw new HomeError(`That is in your ${CITY_NAME[piece.city]} home. You are in ${CITY_NAME[p.city]}.`);
	const it = itemOf(piece.key);
	if (!it) throw badPlan();
	if (piece.paid <= 0) throw new HomeError(`Mummy will ask where the ${lc(it.name)} went.`);
	let refund = Math.round(piece.paid * RESALE[it.tier]);
	// pieces only exist in their own country; if that ever fails, convert with a 20 % haircut
	if (piece.cur !== p.currency) refund = Math.floor(((refund * fxRate(ctx, piece.cur)) / fxRate(ctx, p.currency)) * 0.8);
	s.pieces = s.pieces.filter((c) => c.id !== id);
	boxInvalid(s, p.city);
	touch(s, p.city, p.city);
	const text = isNgCity(p.city)
		? `Sold the ${it.name} to the Aboki with a wheelbarrow for ${fmt(refund, p.currency)}.`
		: `Sold the ${it.name} on Marketplace for ${fmt(refund, p.currency)}. He haggled anyway.`;
	return { home: s, cash: refund, vibes: 0, cooldowns: {}, logs: [{ kind: 'money', text }], ids: {} };
}

/** Auto-place every boxed piece that fits (§5.3 homeTidy). No rev check. */
export function tidy(p: HomePlayer, ctx: HomeCtx): HomeChange {
	guard(p, ctx, false);
	const s = cloneHome(p);
	if (!s.rooms[p.city]) ensureRoom(s, p.city, p.housing, ctx.now);
	const { placed, boxed, rolled } = autoPlace(s, p.city);
	// nothing moved: leave rev alone so other tabs stay current
	if (placed.length || rolled.length) touch(s, p.city, p.city);
	const logs: LogLine[] = placed.length || boxed.length ? [{ kind: 'info', text: `Tidied up: ${placed.length} placed${boxed.length ? `, ${boxed.length} still in boxes` : ''}.` }] : [];
	logs.push(...rolledLogs(s, rolled));
	const r = rewards(p, ctx, s, 0, logs);
	return { home: s, cash: 0, vibes: r.vibes, cooldowns: r.cooldowns, logs, ids: {} };
}

/** What a japa sale would pay, minor units of naira. */
export function japaSaleValue(p: Pick<HomeState, 'pieces'>, ctx?: Pick<HomeCtx, 'fx'>): number {
	let total = 0;
	for (const c of p.pieces ?? []) {
		if (!isNgCity(c.city) || c.paid <= 0) continue;
		const it = itemOf(c.key);
		if (!it) continue;
		let v = Math.round(c.paid * RESALE[it.tier] * HOME.japaSaleCut);
		if (c.cur !== 'NGN') v = Math.floor(v * (ctx?.fx?.(c.cur) ?? FX_BASE[c.cur as Exclude<Currency, 'NGN'>]) * 0.8);
		total += v;
	}
	return total;
}
/** Sell every sellable piece in every Nigerian city before you fly (§5.3 japaSale). */
export function japaSale(p: HomePlayer, ctx: HomeCtx): HomeChange {
	guard(p, ctx, false);
	if (p.phase !== 'ng') throw new HomeError('The japa sale is for before you fly.');
	const s = cloneHome(p);
	const total = japaSaleValue(s, ctx);
	const sold = s.pieces.filter((c) => isNgCity(c.city) && c.paid > 0 && itemOf(c.key));
	if (!sold.length) throw new HomeError('Nothing to sell. Mummy will not buy the mat back.');
	const gone = new Set(sold.map((c) => c.id));
	s.pieces = s.pieces.filter((c) => !gone.has(c.id));
	const cash = p.currency === 'NGN' ? total : Math.floor((total / fxRate(ctx, p.currency)) * 0.8);
	for (const c of CITY_ORDER)
		if (isNgCity(c) && s.rooms[c]) {
			boxInvalid(s, c);
			touch(s, c, p.city);
		}
	return { home: s, cash, vibes: 0, cooldowns: {}, logs: [{ kind: 'money', text: `Japa sale: ${fmt(cash, p.currency)}. Put it in savings before Mummy hears.` }], ids: {} };
}

/** Legacy quick buy on ?/act (§5.7): one of the 13 legacy keys, one each per home, auto-placed or boxed. */
export function buyFurnitureLegacy(p: HomePlayer, ctx: HomeCtx, key: string): HomeChange {
	if (!(LEGACY_KEYS as readonly string[]).includes(key)) throw new HomeError(MSG.unknown);
	const it = itemOf(key)!;
	if ((p.pieces ?? []).some((c) => c.city === p.city && c.key === key)) throw new HomeError('You already have one.');
	const ch = applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key }], null);
	const extra = ch.logs.filter((l) => !l.text.startsWith('Delivered'));
	ch.logs = [{ kind: 'money', text: `${it.emoji} ${it.name} delivered. ${it.blurb}` }, ...extra];
	return ch;
}

/** Dispatch one of the five home actions. */
export function runHomeAction(p: HomePlayer, ctx: HomeCtx, a: HomeAction): HomeChange {
	switch (a.type) {
		case 'homeEdit':
			return applyHomeOps(p, ctx, a.ops, a.rev);
		case 'homeSell':
			return sellPiece(p, ctx, a.id);
		case 'homeTidy':
			return tidy(p, ctx);
		case 'japaSale':
			return japaSale(p, ctx);
		case 'buyFurniture':
			return buyFurnitureLegacy(p, ctx, a.key);
	}
}
/** Commit a HomeChange to the player. Returns its logs. */
export function applyHomeChange(p: HomePlayer, ch: HomeChange): LogLine[] {
	p.pieces = ch.home.pieces;
	p.rooms = ch.home.rooms;
	p.nextPieceId = ch.home.nextPieceId;
	p.furniture = ch.home.furniture;
	p.cash += ch.cash;
	p.vibes = Math.max(0, Math.min(100, p.vibes + ch.vibes));
	p.cooldowns = { ...(p.cooldowns ?? {}), ...ch.cooldowns };
	fxCache.delete(p);
	return ch.logs;
}

// ---------- the parseHome guard (§5.2 transport) ----------

const KEY_RE = /^[A-Za-z][A-Za-z0-9]{0,23}$/;
const MAX_ID = 2 ** 31 - 1;
const isPlain = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype;
function onlyKeys(o: Record<string, unknown>, allowed: readonly string[]) {
	for (const k of Object.keys(o)) if (!allowed.includes(k)) throw badPlan();
}
function int(v: unknown, lo: number, hi: number): number {
	if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw badPlan();
	return v;
}
function keyIn(v: unknown, table: Readonly<Record<string, unknown>>): string {
	if (typeof v !== 'string' || !KEY_RE.test(v) || !Object.hasOwn(table, v)) throw badPlan();
	return v;
}
function atOf(v: unknown): At {
	if (!Array.isArray(v) || v.length !== 3) throw badPlan();
	return [int(v[0], -64, 64), int(v[1], -64, 64), int(v[2], 0, 3) as Rot];
}
/**
 * Hand-rolled guard for the `home` form action: a JSON string (≤ 4,096 chars) or a parsed value.
 * Coordinates, tints and tmp ids are integers in −64..64; rev and piece ids are non-negative
 * integers (they grow past 64 over a long game, so the spec's coarse bound is not applied to them).
 * Unknown properties, unknown keys and malformed input throw HomeError('Bad plan.').
 */
export function parseHomeAction(input: unknown): HomeAction {
	let raw = input;
	if (typeof input === 'string') {
		if (input.length > HOME.ops.jsonChars) throw badPlan();
		try {
			raw = JSON.parse(input);
		} catch {
			throw badPlan();
		}
	}
	if (!isPlain(raw)) throw badPlan();
	switch (raw.type) {
		case 'homeEdit': {
			onlyKeys(raw, ['type', 'rev', 'ops']);
			const rev = int(raw.rev, 0, MAX_ID);
			if (!Array.isArray(raw.ops) || raw.ops.length > HOME.ops.maxOps) throw badPlan();
			let buys = 0;
			let fins = 0;
			const tmps = new Set<number>();
			const placing = new Set<number>();
			const ops: HomeOp[] = raw.ops.map((o: unknown): HomeOp => {
				if (!isPlain(o)) throw badPlan();
				const pid = (v: unknown) => {
					const id = int(v, -64, MAX_ID);
					if (id === 0) throw badPlan();
					return id;
				};
				switch (o.op) {
					case 'buy': {
						onlyKeys(o, ['op', 'tmp', 'key', 'tint', 'at']);
						const t = int(o.tmp, -64, -1);
						if (tmps.has(t)) throw badPlan();
						tmps.add(t);
						if (++buys > HOME.ops.maxBuys) throw badPlan();
						const op: HomeOp = { op: 'buy', tmp: t, key: keyIn(o.key, HOME_CATALOG) };
						if (o.tint !== undefined) op.tint = int(o.tint, 0, 64);
						if (o.at !== undefined) {
							op.at = atOf(o.at);
							placing.add(t);
						}
						return op;
					}
					case 'place': {
						onlyKeys(o, ['op', 'id', 'at']);
						const id = pid(o.id);
						if (placing.has(id)) throw badPlan();
						placing.add(id);
						return { op: 'place', id, at: atOf(o.at) };
					}
					case 'box':
						onlyKeys(o, ['op', 'id']);
						return { op: 'box', id: pid(o.id) };
					case 'tint':
						onlyKeys(o, ['op', 'id', 'tint']);
						return { op: 'tint', id: pid(o.id), tint: int(o.tint, 0, 64) };
					case 'finish': {
						onlyKeys(o, ['op', 'part', 'key', 'wall']);
						if (++fins > HOME.ops.maxFinish) throw badPlan();
						if (o.part !== 'paint' && o.part !== 'feature' && o.part !== 'floor') throw badPlan();
						const op: HomeOp = { op: 'finish', part: o.part, key: keyIn(o.key, o.part === 'floor' ? FLOOR_CATALOG : PAINT_CATALOG) };
						if (o.wall !== undefined) op.wall = int(o.wall, 0, 3) as Rot;
						return op;
					}
					default:
						throw badPlan();
				}
			});
			return { type: 'homeEdit', rev, ops };
		}
		case 'homeSell':
			onlyKeys(raw, ['type', 'id']);
			return { type: 'homeSell', id: int(raw.id, 1, MAX_ID) };
		case 'homeTidy':
			onlyKeys(raw, ['type']);
			return { type: 'homeTidy' };
		case 'japaSale':
			onlyKeys(raw, ['type']);
			return { type: 'japaSale' };
		case 'buyFurniture':
			onlyKeys(raw, ['type', 'key']);
			return { type: 'buyFurniture', key: keyIn(raw.key, HOME_CATALOG) };
		default:
			throw badPlan();
	}
}

// ---------- public view (§6.1) ----------

type ViewPlayer = Pick<HomeState, 'pieces' | 'rooms'> & Pick<PlayerState, 'handle' | 'city' | 'avatar' | 'uni'>;
/** Is `x` one of the six cities (an own key, so '__proto__' and 'constructor' are not)? */
export const isCity = (x: unknown): x is City => typeof x === 'string' && (CITY_ORDER as readonly string[]).includes(x);
/**
 * Public-safe room: no cash, no boxed pieces, no paid amounts, one city. null if there is no room there.
 * `opts.city` may be untrusted (?city=): only p.city, or a Nigerian room of a player who is abroad (§8),
 * is shown; anything else is null.
 */
export function roomView(p: ViewPlayer, opts: { city?: City | string | null; now?: number; policy?: string | null } = {}): RoomView | null {
	const city = opts.city ?? p.city;
	if (!isCity(city) || (city !== p.city && !(isNgCity(city) && !isNgCity(p.city)))) return null;
	const room = p.rooms && Object.hasOwn(p.rooms, city) ? p.rooms[city] : undefined;
	if (!room) return null;
	const hk = housingKey(city, room.housing);
	const hr = HOUSING_ROOM[city][hk];
	const v: RoomView = {
		handle: p.handle,
		city,
		housing: hk,
		rank: rankOf(city, hk),
		shape: hr.shape,
		variant: hr.variant,
		paint: room.paint,
		feature: room.feature ? { wall: room.feature.wall, paint: room.feature.paint } : null,
		floor: room.floor,
		flavourClean: !!room.flavourClean,
		pieces: viewPieces(p, city),
		style: room.style,
		rev: room.rev,
		gridHours: gridHoursOf(city, hk, opts.policy ?? null),
		genOn: genOn(room, opts.now ?? Date.now()),
		look: p.avatar
	};
	if (p.uni?.done) {
		const g = p.uni.grades;
		const cgpa = g.length ? Math.round((g.reduce((a, b) => a + b, 0) / g.length) * 100) / 100 : 0;
		v.uni = { dept: p.uni.dept, cls: degreeClass(cgpa) };
	}
	return v;
}
/** The viewer's guard: a RoomView of the right shape, pieces capped at the rank's cap; null otherwise. */
export function validRoomView(x: unknown): RoomView | null {
	if (!isPlain(x)) return null;
	const v = x as Record<string, unknown>;
	if (!isCity(v.city)) return null;
	const city = v.city as City;
	if (typeof v.housing !== 'string' || !Object.hasOwn(HOUSING_ROOM[city], v.housing)) return null;
	if (typeof v.handle !== 'string' || typeof v.paint !== 'string' || !paintOf(v.paint) || typeof v.floor !== 'string' || !floorOf(v.floor)) return null;
	if (!Array.isArray(v.pieces) || typeof v.style !== 'number' || typeof v.rev !== 'number' || !isPlain(v.look)) return null;
	const rank = rankOf(city, v.housing);
	const pieces: RoomView['pieces'] = [];
	for (const p of v.pieces.slice(0, HOME.capByRank[rank] + 8)) {
		if (!isPlain(p) || typeof p.id !== 'number' || typeof p.key !== 'string' || !itemOf(p.key) || !Array.isArray(p.at) || p.at.length !== 3) continue;
		if (!p.at.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= 64) || ![0, 1, 2, 3].includes(p.at[2] as number)) continue;
		const piece: RoomView['pieces'][number] = { id: p.id, key: p.key, at: [p.at[0], p.at[1], p.at[2]] as At };
		if (typeof p.tint === 'number' && Number.isInteger(p.tint) && p.tint >= 0) piece.tint = p.tint;
		pieces.push(piece);
	}
	const feat = isPlain(v.feature) && typeof v.feature.paint === 'string' && paintOf(v.feature.paint) && [0, 1, 2, 3].includes(v.feature.wall as number) ? { wall: v.feature.wall as Rot, paint: v.feature.paint } : null;
	const hr = HOUSING_ROOM[city][v.housing];
	const out: RoomView = {
		handle: v.handle,
		city,
		housing: v.housing,
		rank,
		shape: hr.shape,
		variant: hr.variant,
		paint: v.paint,
		feature: feat,
		floor: v.floor,
		flavourClean: v.flavourClean === true,
		pieces,
		style: Math.max(0, Math.min(100, Math.round(v.style))),
		rev: v.rev,
		gridHours: typeof v.gridHours === 'number' ? Math.max(0, Math.min(24, v.gridHours)) : gridHoursOf(city, v.housing),
		genOn: v.genOn === true,
		look: v.look as unknown as RoomView['look']
	};
	if (isPlain(v.uni) && typeof v.uni.dept === 'string' && typeof v.uni.cls === 'string') out.uni = { dept: v.uni.dept, cls: v.uni.cls };
	return out;
}

// ---------- lighting keyframes (§6.4): pure numbers and colours ----------

const TZ: Record<City, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
const TZ_FALLBACK: Record<City, number> = { lagos: 1, abuja: 1, ph: 1, london: 0, toronto: -5, houston: -6 };
const dtf = new Map<string, Intl.DateTimeFormat>();
/** Local clock hour (0–24, fractional) in the city at time t. */
export function localHour(city: City, t: number): number {
	try {
		let f = dtf.get(TZ[city]);
		if (!f) {
			f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ[city], hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
			dtf.set(TZ[city], f);
		}
		let h = 0;
		let m = 0;
		for (const part of f.formatToParts(t)) {
			if (part.type === 'hour') h = Number(part.value);
			else if (part.type === 'minute') m = Number(part.value);
		}
		return (h % 24) + m / 60;
	} catch {
		const d = new Date(t + TZ_FALLBACK[city] * HOUR);
		return d.getUTCHours() + d.getUTCMinutes() / 60;
	}
}
interface Key {
	h: number;
	sky: string;
	ground: string;
	hemi: number;
	sun: string;
	sunI: number;
	patch: number;
	lamps: number;
}
// "–" sun colours are #ff7a50 at intensity 0, so dusk and dawn blend without a colour jump
const KEYS: Key[] = [
	{ h: 0, sky: '#1b2440', ground: '#0e1220', hemi: 0.25, sun: '#ff7a50', sunI: 0, patch: 0.15, lamps: 1 },
	{ h: 5.5, sky: '#3a4a6b', ground: '#1c1a24', hemi: 0.35, sun: '#ffb27a', sunI: 0.2, patch: 0.1, lamps: 0.8 },
	{ h: 7, sky: '#cfe0ff', ground: '#b9a88a', hemi: 0.85, sun: '#ffd9a8', sunI: 1.1, patch: 0.55, lamps: 0 },
	{ h: 12, sky: '#ffffff', ground: '#cdbf9e', hemi: 1.0, sun: '#fffaf0', sunI: 1.4, patch: 0.35, lamps: 0 },
	{ h: 17, sky: '#ffe7c7', ground: '#b9a07a', hemi: 0.9, sun: '#ffb070', sunI: 1.3, patch: 0.7, lamps: 0 },
	{ h: 19, sky: '#6a5a8a', ground: '#2a2230', hemi: 0.5, sun: '#ff7a50', sunI: 0.4, patch: 0.25, lamps: 0.6 },
	{ h: 20.5, sky: '#24304f', ground: '#10131c', hemi: 0.3, sun: '#ff7a50', sunI: 0, patch: 0, lamps: 1 },
	{ h: 24, sky: '#1b2440', ground: '#0e1220', hemi: 0.25, sun: '#ff7a50', sunI: 0, patch: 0.15, lamps: 1 }
];
const SUNRISE = 6.25;
const SUNSET = 18;
/** Winter abroad shifts sunrise and sunset (London in December: 8:00–16:00). */
const WINTER_DAY: Partial<Record<City, [number, number]>> = { london: [8, 16], toronto: [7.75, 16.75] };
const hex = (c: string) => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255];
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const toHex = (lin: number[]) => '#' + lin.map((c) => Math.round(Math.max(0, Math.min(1, toSrgb(c))) * 255).toString(16).padStart(2, '0')).join('');
function mixLin(a: string, b: string, t: number): number[] {
	const A = hex(a).map(toLin);
	const B = hex(b).map(toLin);
	return A.map((x, i) => x + (B[i] - x) * t);
}
export interface Lighting {
	/** local clock hour */
	hour: number;
	sky: string;
	ground: string;
	hemi: number;
	sun: string;
	sunIntensity: number;
	/** unit vector towards the sun (x east, y up, z south); the moon at night */
	sunDir: [number, number, number];
	/** window light patch strength; moonlight when `moon` */
	patch: number;
	patchColor: string;
	moon: boolean;
	/** 0–1: how much lamps should glow */
	lamps: number;
	night: boolean;
}
/** Interpolated §6.4 keyframes for the city's local time, in linear colour space. */
export function lightingAt(city: City, t: number, winter = false): Lighting {
	const hour = localHour(city, t);
	const [sr, ss] = winter ? (WINTER_DAY[city] ?? [7.25, 17.25]) : [SUNRISE, SUNSET];
	// warp the clock so the keyframes' sunrise/sunset land on this city's
	const k = hour < sr ? (hour / sr) * SUNRISE : hour < ss ? SUNRISE + ((hour - sr) / (ss - sr)) * (SUNSET - SUNRISE) : SUNSET + ((hour - ss) / (24 - ss)) * (24 - SUNSET);
	let i = 0;
	while (i < KEYS.length - 2 && KEYS[i + 1].h <= k) i++;
	const a = KEYS[i];
	const b = KEYS[i + 1];
	const f = Math.max(0, Math.min(1, (k - a.h) / (b.h - a.h)));
	const lerp = (x: number, y: number) => x + (y - x) * f;
	let sky = mixLin(a.sky, b.sky, f);
	if (winter && !isNgCity(city)) {
		const lum = 0.2126 * sky[0] + 0.7152 * sky[1] + 0.0722 * sky[2];
		sky = sky.map((c) => c + (lum - c) * 0.4);
	}
	const moon = k >= 20.5 || k < 5.5;
	const day = Math.max(0, Math.min(1, (k - SUNRISE) / (SUNSET - SUNRISE)));
	let dir: [number, number, number];
	if (k >= SUNRISE && k <= SUNSET) {
		const x = Math.cos(Math.PI * day);
		const y = Math.max(0.08, Math.sin(Math.PI * day) * (winter ? 0.6 : 0.95));
		const z = 0.5 * Math.sin(Math.PI * day);
		const n = Math.hypot(x, y, z);
		dir = [x / n, y / n, z / n];
	} else dir = [-0.35, 0.8, 0.48];
	const lamps = lerp(a.lamps, b.lamps);
	return {
		hour,
		sky: toHex(sky),
		ground: toHex(mixLin(a.ground, b.ground, f)),
		hemi: r4(lerp(a.hemi, b.hemi)),
		sun: toHex(mixLin(a.sun, b.sun, f)),
		sunIntensity: r4(lerp(a.sunI, b.sunI)),
		sunDir: [r4(dir[0]), r4(dir[1]), r4(dir[2])],
		patch: r4(lerp(a.patch, b.patch)),
		patchColor: moon ? '#9fb4ff' : '#ffd59a',
		moon,
		lamps: r4(lamps),
		night: lamps >= 0.5
	};
}
