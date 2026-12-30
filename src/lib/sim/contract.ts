/**
 * SIM-SPEC contract: what builders A–F share (docs/SIM-SPEC.md §10).
 * The orchestrator creates this file before any builder starts and is its only owner. Builders never
 * edit it: a change request goes in .qa/sim/<builder>/requests.md, the orchestrator applies it and tells
 * every builder. Types, constants, data and two tiny pure helpers; type-only imports.
 */
import type { Snippet } from 'svelte';
import type { City, Currency, LogLine, Phase, PlayerState } from '#lib/game/types.ts';
import type { Look } from '#lib/game/avatar.ts';
import type { EventKey, TaskKind, TaskResult, TaskView } from '#lib/game/tasks.ts';

// ================================================================ §1 location and in-city travel

/** a place id of PLACES[p.city]; 'home' is wherever you sleep in that city */
export type PlaceId = string;
/** bike: okada or keke (Nigeria only). train: Tube or subway (London, Toronto only). car: your own */
export type Mode = 'walk' | 'bike' | 'bus' | 'train' | 'ride' | 'car';
export const MODES: readonly Mode[] = ['walk', 'bike', 'bus', 'train', 'ride', 'car'];
/** the `go` form field on ?/act and ?/social: a mode, or 'auto' (location.ts autoMode) */
export type GoMode = Mode | 'auto';
export const isGoMode = (x: unknown): x is GoMode => x === 'auto' || (typeof x === 'string' && (MODES as readonly string[]).includes(x));

/** the in-city move; builder A adds it to the Action union in types.ts */
export interface GoAction {
	type: 'go';
	to: PlaceId;
	mode: Mode;
}

/** one card of the transport picker (location.ts quoteTrips) */
export interface TripQuote {
	mode: Mode;
	/** 'Walk', 'Keke', 'Okada', 'Danfo / BRT', 'Bus', 'Tube', 'TTC bus', 'Subway', 'METRO bus', 'Ride-hail', 'Your Corolla' */
	label: string;
	emoji: string;
	/** road km, one decimal */
	km: number;
	/** minor units of `cur`; 0 when walking or covered by a transit pass */
	fare: number;
	cur: Currency;
	/** energy it costs, ≥ 0 */
	energy: number;
	/** hygiene change, ≤ 0 */
	hygiene: number;
	/** flavour: how long it would take in real life, minutes */
	minutes: number;
	ok: boolean;
	/** why not, when !ok: 'Too far to walk (6.2 km)', 'Need ₦430 cash', 'No car', 'Too tired to walk' */
	why?: string;
	/** what 'auto' picks */
	best?: boolean;
	/** a transit pass covers it */
	pass?: boolean;
}

/** a completed move (ActResult.trip); the client animates it */
export interface TripResult {
	from: PlaceId;
	to: PlaceId;
	city: City;
	mode: Mode;
	km: number;
	fare: number;
	cur: Currency;
	energy: number;
	/** server time it happened */
	at: number;
	/** animation length, ms (tripMs) */
	ms: number;
	/** a shift was settled early by leaving */
	leftShift?: boolean;
}

/** animation length for a trip: walk clamp(1500 + 900 km, 2000, 5000), others clamp(1800 + 300 km, 2000, 5000) */
export const tripMs = (mode: Mode, km: number): number =>
	Math.round(Math.min(5000, Math.max(2000, mode === 'walk' ? 1500 + 900 * km : 1800 + 300 * km)));

/** ?/act success (and ?/social when it travelled). Refusals stay { error, t } with 400 / 409 / 429 */
export interface ActResult {
	ok: true;
	logs: LogLine[];
	t: number;
	/** present when the request moved you first (a `go` action, or `go` on a place-bound action) */
	trip?: TripResult;
	/** where the action ran (null: a phone action) */
	at?: PlaceId | null;
	/** the action that ran, for the interior to animate */
	did?: { type: string; params: Record<string, string | number> };
	/** WORK-SPEC §6.5: a task `answer` (and a stale or expired close, `gone: true`) returns its result here */
	task?: TaskResult;
	/** WORK-SPEC §6.5: a task `open` returns the dealt view here too (it is also in p.shift.tk.open.view) */
	view?: TaskView;
}
/** the 409 a stale tab gets when it thinks you are somewhere else */
export interface StaleAt {
	error: string;
	t: number;
	at: PlaceId;
}

// ================================================================ §2 venue interiors

export type VenueTemplate = 'office' | 'classroom' | 'counter' | 'shop' | 'restaurant' | 'club' | 'worship' | 'gym' | 'terminal' | 'lounge' | 'yard';
export const VENUE_TEMPLATES: readonly VenueTemplate[] = ['office', 'classroom', 'counter', 'shop', 'restaurant', 'club', 'worship', 'gym', 'terminal', 'lounge', 'yard'];
export type VenueVariant =
	| 'hub' | 'corporate' | 'studio'
	| 'lecture' | 'prep' | 'court'
	| 'bank' | 'hospital' | 'immigration' | 'govt' | 'remit' | 'care'
	| 'market' | 'mall' | 'electronics' | 'supermarket' | 'salon' | 'warehouse' | 'showroom'
	| 'buka' | 'cafe' | 'grill'
	| 'club' | 'hall' | 'live'
	| 'church' | 'mosque'
	| 'gym' | 'stand'
	| 'airport' | 'platform'
	| 'hotel' | 'rooftop' | 'casino' | 'viewing'
	| 'street' | 'park' | 'beach' | 'jetty' | 'golf' | 'canopy' | 'industrial';
/** which variants each template has (venue3d.ts builds exactly these) */
export const VARIANTS: Record<VenueTemplate, readonly VenueVariant[]> = {
	office: ['hub', 'corporate', 'studio'],
	classroom: ['lecture', 'prep', 'court'],
	counter: ['bank', 'hospital', 'immigration', 'govt', 'remit', 'care'],
	shop: ['market', 'mall', 'electronics', 'supermarket', 'salon', 'warehouse', 'showroom'],
	restaurant: ['buka', 'cafe', 'grill'],
	club: ['club', 'hall', 'live'],
	worship: ['church', 'mosque'],
	gym: ['gym', 'stand'],
	terminal: ['airport', 'platform'],
	lounge: ['hotel', 'rooftop', 'casino', 'viewing'],
	yard: ['street', 'park', 'beach', 'jetty', 'golf', 'canopy', 'industrial']
};
/** template anchors a spot or a figure stands at */
export type SlotName =
	| 'desk' | 'counter' | 'serve' | 'table' | 'floor' | 'stage' | 'pew' | 'mat' | 'bench' | 'shelf' | 'rack'
	| 'screen' | 'mirror' | 'chair' | 'bar' | 'gate' | 'door' | 'corner' | 'center' | 'board' | 'kiosk' | 'water'
	| 'stand' | 'bed' | 'npc';
export type SpotKind = 'work' | 'eat' | 'leisure' | 'buy' | 'clothes' | 'gist' | 'steal' | 'hunt' | 'widget' | 'people';

/** one choice behind a spot: an engine action to post, or the list panel section to open */
export interface SpotOption {
	label: string;
	/** price and effects: '₦1,500 · +40🍲 +5✨' */
	sub?: string;
	act?: { type: string; params: Record<string, string | number> };
	/** open the "All actions" list at this element id (e.g. 'widget-bank') */
	panel?: string;
	/** why it cannot run now */
	disabled?: string;
	/** a confirm tap first, with this text (crimes, big buys) */
	confirm?: string;
	/** the button's words, with the price when it costs money ('Buy · ₦60,000', 'Clock in'); absent: the label */
	cta?: string;
	/**
	 * free and harmless (costs no money, changes no job, plan or shift, nothing lasting): a spot whose only
	 * option this is runs on the first tap; every other spot opens its card first (update 3, builder V)
	 */
	oneTap?: boolean;
}
export interface Spot {
	id: string;
	kind: SpotKind;
	label: string;
	emoji: string;
	clip: SimClip;
	slot: SlotName;
	/** a yard's door label ('Bank', 'Gym') */
	door?: string;
	options: SpotOption[];
	/** NPCS key, for gist spots */
	npc?: string;
	/** a real player's handle, for people spots */
	handle?: string;
	/** why the whole spot is grey ('Opens 21:00') */
	disabled?: string;
}

/** props of VenueStage.svelte (builder B builds it; builder C mounts it on /play) */
export interface VenueStageProps {
	player: PlayerState;
	/** the place shown (p.at when it opens) */
	place: PlaceId;
	now: number;
	winter: boolean;
	coat: boolean;
	/** animate this right away: after a go-and-do the action already ran; the shift view passes { type: 'work' } */
	intent?: { type: string; params: Record<string, string | number> } | null;
	/** real players here in the last 10 minutes (+page.server.ts `here`) */
	people?: { handle: string; look: Look | null }[];
	/** the place's full action list (the place sheet's content), shown in the drawer or side panel */
	list?: Snippet;
	/** the stage posts actions itself through ?/act and reports what came back */
	onresult?: (r: ActResult | { error: string }) => void;
	onexit: () => void;
}

// ================================================================ §3 home interactions

export type HomeUse = 'sleep' | 'cook' | 'eat' | 'bathe' | 'watch' | 'listen' | 'play' | 'relax' | 'study' | 'pray' | 'refuel' | 'dress' | 'call' | 'work';
export type UseHomeKind = 'watch' | 'listen' | 'play' | 'relax' | 'pray' | 'refuel';
/** the new engine action behind six home uses; builder A adds it to the Action union */
export interface UseHomeAction {
	type: 'useHome';
	use: UseHomeKind;
	/** a piece id (yours) or a fixed prop's id in this room's view */
	piece: number;
}
/** how each use runs: an engine action through ?/act (piece id added for useHome), or a page */
export const HOME_USE: Record<HomeUse, { label: string; emoji: string; clip: SimClip; act?: { type: string; params?: Record<string, string> }; href?: string }> = {
	sleep: { label: 'Sleep', emoji: '😴', clip: 'sleep', act: { type: 'rest' } },
	cook: { label: 'Cook', emoji: '🍳', clip: 'cook', act: { type: 'eat', params: { key: 'cook' } } },
	eat: { label: 'Eat', emoji: '🍲', clip: 'sitEat', act: { type: 'eat', params: { key: 'cook' } } },
	bathe: { label: 'Bath', emoji: '🛁', clip: 'idle', act: { type: 'leisure', params: { key: 'bathe' } } },
	watch: { label: 'Watch TV', emoji: '📺', clip: 'sit', act: { type: 'useHome', params: { use: 'watch' } } },
	listen: { label: 'Listen', emoji: '🎶', clip: 'dance', act: { type: 'useHome', params: { use: 'listen' } } },
	play: { label: 'Play', emoji: '🎮', clip: 'sitType', act: { type: 'useHome', params: { use: 'play' } } },
	relax: { label: 'Relax', emoji: '🛋️', clip: 'sit', act: { type: 'useHome', params: { use: 'relax' } } },
	study: { label: 'Study', emoji: '📚', clip: 'sitType', act: { type: 'study' } },
	pray: { label: 'Pray', emoji: '🙏', clip: 'pray', act: { type: 'useHome', params: { use: 'pray' } } },
	refuel: { label: 'Refuel', emoji: '⛽', clip: 'lift', act: { type: 'useHome', params: { use: 'refuel' } } },
	dress: { label: 'Change look', emoji: '👗', clip: 'browse', href: '/play/me#look' },
	call: { label: 'Call home', emoji: '📞', clip: 'talk', act: { type: 'leisure', params: { key: 'call' } } },
	work: { label: 'Make content', emoji: '🤳', clip: 'talk', act: { type: 'work' } }
};
/** every catalogue item (home.ts) and fixed prop (room.ts shapes, pieces.ts FIXED and aliases): what tapping it offers. [] = decoration */
export const PIECE_USES: Readonly<Record<string, readonly HomeUse[]>> = {
	// sleep
	mat: ['sleep'], mattress: ['sleep'], foam66: ['sleep'], bed: ['sleep'], bedOrtho: ['sleep'], bedKing: ['sleep'], net: ['sleep'],
	// sit
	plasticChair: ['relax'], armchair: ['relax'], nylonSofa: ['relax'], sofa: ['relax'], sectional: ['relax'], owambeChairs: ['relax'], dining: ['eat'], beanBag: ['relax'],
	// store
	ghanaMustGo: ['dress'], wardrobe: ['dress'], slidingWardrobe: ['dress'], shoeRack: ['dress'], bookshelf: ['study'], centreTable: [], showglass: [],
	// kitchen
	keroStove: ['cook'], gasCooker: ['cook'], fridge: ['eat'], fridgeDouble: ['eat'], freezer: ['eat'], mortar: ['cook'], airFryer: ['cook'], waterDrum: ['bathe'], bucket: ['bathe'],
	// power
	gen: ['refuel'], genBig: ['refuel'], inverter: [], solar: [], prepaidMeter: [],
	// cooling
	fanStanding: [], fanRechargeable: [], fanCeiling: [], ac: [], heater: ['bathe'], spaceHeater: [], oilRadiator: [],
	// fun
	tvSmall: ['watch'], tv: ['watch'], tvWall: ['watch'], ps5: ['play'], speaker: ['listen'], desk: ['study'], ringLight: ['work'], ayo: ['play'], talkingDrum: ['listen'],
	// decor
	plant: [], mirror: ['dress'], curtains: [], plasticFlowers: [],
	// wall
	shrine: ['call'], calendar: [], wallClock: [], adire: [], painting: [], lastSupper: [], flag: [], afrobeatPoster: [], mask: [],
	// rug
	rug: [], rugAnkara: [], rugPersian: [], prayerMat: ['pray'],
	// light
	lampRechargeable: [], floorLamp: [], fairyLights: [], chandelier: [], ledStrip: [],
	// culture
	bibleStool: ['pray'], quranRehal: ['pray'], gradPhoto: [], visaFrame: [], weddingPortrait: [], govPortrait: [], jetModel: [], roomPlaque: [],
	// abroad
	airbed: ['sleep'], foodBox: ['cook'], flatpackBed: ['sleep'], wfhDesk: ['study'], clothesHorse: [], dehumidifier: [], blinds: [], prFrame: [],
	// fixed props: the host's and the landlord's (yours to use) and the roommate's (not yours)
	hostFoam: ['sleep'], hostSofa: ['sleep', 'relax'], hostTvStool: ['watch'], recliner: ['relax'], bigTv: ['watch'],
	counterHob: ['cook'], counter: ['cook'], kitchenCounter: ['cook'], island: ['cook'], kitchenIsland: ['cook'],
	shower: ['bathe'], tap: ['bathe'], wigStand: ['dress'], suitcase: ['dress'],
	roommateSuitcase: [], roommateBed: [], roommateDesk: [], roommateFlag: [], footballDuvet: [],
	counterSink: [], wc: [], meterBox: [], meterOld: [], analogMeter: [], extensionBox: [], slippers: [], neighbourSlippers: [],
	clothesline: [], clotheslinePoles: [], radiator: [], baseboard: [], baseboardHeater: [], furnace: [], stairs: [], julietRail: [],
	acVent: [], landlordFan: [], popCornice: [], tapeOutline: [],
	// update 3 (builder K): the kitchens every shell now shows. Tunde's stove (squat) and the corridor bench (face-me-I-face-you)
	// cook for a little kerosene; the self-con kitchenette is a slab and a shelf (bring your own burner); fitted kitchens abroad
	hostStove: ['cook'], sharedKitchen: ['cook'], kitchenette: ['cook'], fittedKitchen: ['cook']
};
/** uses that need the room to have power (grid, or a generator, inverter or solar carrying it) */
export const POWERED: Readonly<Record<string, readonly HomeUse[]>> = {
	tvSmall: ['watch'], tv: ['watch'], tvWall: ['watch'], bigTv: ['watch'], hostTvStool: ['watch'], ps5: ['play'], speaker: ['listen'], ringLight: ['work'], airFryer: ['cook']
};
/** uses that only exist in one phase: IELTS study is a Nigerian thing */
export const NG_ONLY_USES: readonly HomeUse[] = ['study'];

// ================================================================ §4 character clips

export type BaseClip = 'idle' | 'walk' | 'run' | 'wave' | 'sit' | 'dance' | 'shiver' | 'cheer';
export type NewClip = 'sleep' | 'wake' | 'sitEat' | 'sitType' | 'talk' | 'pray' | 'lift' | 'browse' | 'ride' | 'cook';
/**
 * prayer clips (update 3, KIT_REV 8): 'salah' one rak'ah (qiyam, ruku, i'tidal, sujud, julus, sujud, back to qiyam; starts
 * and ends standing with the hands folded, so rak'ahs can follow one another; the knees, palms and forehead land up to
 * about 1.1 m (kit metres) ahead of the feet), 'salahSit' the tashahhud sitting (julus held), 'praise' standing with
 * both hands raised (church worship). Root on the floor where the feet stand; best barefoot (CharacterOpts.barefoot)
 */
export type PrayerClip = 'salah' | 'salahSit' | 'praise';
/**
 * worship-hall clips (KIT_REV 9): 'khutbah' the imam standing at the minbar (measured gestures of the right hand, the
 * index raised for emphasis, the gaze moving over the congregation), 'readSeated' sitting cross-legged on the floor
 * with a book held open (the kit's book prop shows while it plays; root on the floor, pose 'kneel'), 'sing' a choir
 * standing: sway and clap on beats two and four
 */
export type WorshipClip = 'khutbah' | 'readSeated' | 'sing';
/**
 * work clips (WORK-SPEC §9.1; K builds them in tools/blender/anims.py). P0: carry, carryWalk, handOver, write. Until the kit
 * ships one, its `fallback` plays (and a procedural figure takes its `arm` key pose, §2.4)
 */
export type WorkClip = 'carry' | 'carryWalk' | 'handOver' | 'write' | 'phone' | 'scan' | 'braid' | 'sweep' | 'tend' | 'count' | 'bow' | 'raiseHand' | 'trayWalk' | 'chop' | 'fan' | 'board' | 'wipe';
export type SimClip = BaseClip | NewClip | PrayerClip | WorshipClip | WorkClip;
export const NEW_CLIPS: readonly NewClip[] = ['sleep', 'wake', 'sitEat', 'sitType', 'talk', 'pray', 'lift', 'browse', 'ride', 'cook'];
export const PRAYER_CLIPS: readonly PrayerClip[] = ['salah', 'salahSit', 'praise'];
export const WORSHIP_CLIPS: readonly WorshipClip[] = ['khutbah', 'readSeated', 'sing'];
export const WORK_CLIPS: readonly WorkClip[] = ['carry', 'carryWalk', 'handOver', 'write', 'phone', 'scan', 'braid', 'sweep', 'tend', 'count', 'bow', 'raiseHand', 'trayWalk', 'chop', 'fan', 'board', 'wipe'];
export const P0_WORK_CLIPS: readonly WorkClip[] = ['carry', 'carryWalk', 'handOver', 'write'];
/**
 * a procedural figure's arm key pose per clip (WORK-SPEC §2.4; actor.ts eases to it over 150 ms, a cut under reduced
 * motion): rest; reach, one forearm forward at chest height; carry, both forearms forward at the waist; ear, the right hand
 * at the ear; write, the left forearm across the chest with the right hand on it
 */
export type ArmPose = 'rest' | 'reach' | 'carry' | 'ear' | 'write';
export interface ClipSpec {
	loop: boolean;
	seconds: number;
	pose: 'stand' | 'seat' | 'lie' | 'kneel' | 'astride';
	/** what plays when the GLB does not have it (docs/SIM-SPEC.md §4.2; a sim clip the GLB lacks too plays idle) */
	fallback: SimClip;
	/** the procedural figure's arm key pose (WORK-SPEC §2.4) */
	arm: ArmPose;
}
export const CLIPS: Record<SimClip, ClipSpec> = {
	idle: { loop: true, seconds: 3, pose: 'stand', fallback: 'idle', arm: 'rest' },
	walk: { loop: true, seconds: 1, pose: 'stand', fallback: 'walk', arm: 'rest' },
	run: { loop: true, seconds: 2 / 3, pose: 'stand', fallback: 'run', arm: 'rest' },
	wave: { loop: true, seconds: 2, pose: 'stand', fallback: 'wave', arm: 'rest' },
	sit: { loop: true, seconds: 2, pose: 'seat', fallback: 'sit', arm: 'rest' },
	dance: { loop: true, seconds: 2, pose: 'stand', fallback: 'dance', arm: 'rest' },
	shiver: { loop: true, seconds: 1, pose: 'stand', fallback: 'shiver', arm: 'rest' },
	cheer: { loop: true, seconds: 2, pose: 'stand', fallback: 'cheer', arm: 'rest' },
	sleep: { loop: true, seconds: 4, pose: 'lie', fallback: 'idle', arm: 'rest' },
	wake: { loop: false, seconds: 1.6, pose: 'lie', fallback: 'idle', arm: 'rest' },
	sitEat: { loop: true, seconds: 2, pose: 'seat', fallback: 'sit', arm: 'reach' },
	sitType: { loop: true, seconds: 2, pose: 'seat', fallback: 'sit', arm: 'reach' },
	talk: { loop: true, seconds: 3, pose: 'stand', fallback: 'idle', arm: 'rest' },
	pray: { loop: true, seconds: 4, pose: 'kneel', fallback: 'idle', arm: 'rest' },
	lift: { loop: true, seconds: 2, pose: 'stand', fallback: 'cheer', arm: 'rest' },
	browse: { loop: true, seconds: 3, pose: 'stand', fallback: 'idle', arm: 'reach' },
	ride: { loop: true, seconds: 1, pose: 'astride', fallback: 'sit', arm: 'carry' },
	cook: { loop: true, seconds: 2, pose: 'stand', fallback: 'idle', arm: 'reach' },
	salah: { loop: false, seconds: 10, pose: 'stand', fallback: 'idle', arm: 'rest' },
	salahSit: { loop: true, seconds: 4, pose: 'kneel', fallback: 'idle', arm: 'rest' },
	praise: { loop: true, seconds: 4, pose: 'stand', fallback: 'idle', arm: 'rest' },
	khutbah: { loop: true, seconds: 6, pose: 'stand', fallback: 'talk', arm: 'rest' },
	readSeated: { loop: true, seconds: 4, pose: 'kneel', fallback: 'salahSit', arm: 'carry' },
	sing: { loop: true, seconds: 2, pose: 'stand', fallback: 'praise', arm: 'rest' },
	// WORK-SPEC §9.1: P0
	carry: { loop: true, seconds: 2, pose: 'stand', fallback: 'idle', arm: 'carry' },
	carryWalk: { loop: true, seconds: 1, pose: 'stand', fallback: 'walk', arm: 'carry' },
	handOver: { loop: false, seconds: 1.2, pose: 'stand', fallback: 'talk', arm: 'reach' },
	write: { loop: true, seconds: 3, pose: 'stand', fallback: 'browse', arm: 'write' },
	// P1
	phone: { loop: true, seconds: 3, pose: 'stand', fallback: 'talk', arm: 'ear' },
	scan: { loop: true, seconds: 2, pose: 'stand', fallback: 'browse', arm: 'reach' },
	braid: { loop: true, seconds: 2, pose: 'stand', fallback: 'browse', arm: 'reach' },
	sweep: { loop: true, seconds: 2, pose: 'stand', fallback: 'browse', arm: 'carry' },
	tend: { loop: true, seconds: 3, pose: 'stand', fallback: 'browse', arm: 'carry' },
	count: { loop: true, seconds: 2, pose: 'stand', fallback: 'browse', arm: 'reach' },
	bow: { loop: false, seconds: 1.2, pose: 'stand', fallback: 'talk', arm: 'rest' },
	raiseHand: { loop: true, seconds: 2, pose: 'seat', fallback: 'sit', arm: 'ear' },
	trayWalk: { loop: true, seconds: 1, pose: 'stand', fallback: 'carryWalk', arm: 'carry' },
	chop: { loop: true, seconds: 1, pose: 'stand', fallback: 'cook', arm: 'reach' },
	fan: { loop: true, seconds: 1, pose: 'stand', fallback: 'cook', arm: 'reach' },
	board: { loop: true, seconds: 3, pose: 'stand', fallback: 'browse', arm: 'reach' },
	wipe: { loop: true, seconds: 2, pose: 'stand', fallback: 'browse', arm: 'reach' }
};
/** manifest pose data (kit metres, the man is 1.72 m) until the new kit ships; manifest values win when present */
export const KIT_POSE_DEFAULTS = {
	seat: { y: 0.47, depth: 0.5 },
	lie: { y: 0.11, head: -0.86, feet: 0.88 },
	ride: { y: 0.62, hands: [0.95, 0.42] as [number, number] },
	grip: {
		L: [0, 0.06, 0.02] as [number, number, number],
		R: [0, 0.06, 0.02] as [number, number, number],
		/**
		 * WORK-SPEC §6.13, §9.1: the two-hand grip in `carry` and `carryWalk`: the middle of the carried thing's BOTTOM face, in
		 * the Chest bone's own space (kit metres; x = the figure's left, y = up, z = forward); the prop rests there (its origin
		 * at its bottom's middle, or its centre raised by half its height). Palms flat on its side faces 5 cm above the bottom,
		 * ~41.6 cm apart. K's measurement on KIT_REV 10's man (.qa/wk/orchestrator/requests.md 19:17): about 0.96 m off the
		 * floor, 34 cm in front of the chest. The manifest's `grip.both` (and `poses[sex].grip.both`) wins
		 */
		both: [0, -0.244, 0.345] as [number, number, number],
		/** the carried thing's width along x in `carry`, metres */
		bothSpan: 0.4
	}
};

// ================================================================ §5–6 chat

export type PublicChannel = 'naija' | 'lagos' | 'abuja' | 'ph' | 'diaspora' | 'uk' | 'london' | 'ca' | 'toronto' | 'us' | 'houston';
export const PUBLIC_CHANNELS: readonly PublicChannel[] = ['naija', 'lagos', 'abuja', 'ph', 'diaspora', 'uk', 'london', 'ca', 'toronto', 'us', 'houston'];
export interface ChannelDef {
	name: string;
	emoji: string;
	group: 'ng' | 'abroad';
	/** stamps that open it: 'all' everyone, 'abroad' any city outside Nigeria, else any of these cities */
	opens: 'all' | 'abroad' | readonly City[];
	/** shown on the locked chip and the peek card */
	unlock: string;
	/** posting needs a verified email (production only) */
	verified: boolean;
}
export const CHANNELS: Record<PublicChannel, ChannelDef> = {
	naija: { name: 'Naija', emoji: '🇳🇬', group: 'ng', opens: 'all', unlock: '', verified: true },
	lagos: { name: 'Lagos', emoji: '🏙️', group: 'ng', opens: ['lagos'], unlock: 'Visit Lagos to join', verified: false },
	abuja: { name: 'Abuja', emoji: '🏛️', group: 'ng', opens: ['abuja'], unlock: 'Visit Abuja to join', verified: false },
	ph: { name: 'PH', emoji: '🌊', group: 'ng', opens: ['ph'], unlock: 'Visit Port Harcourt to join', verified: false },
	diaspora: { name: 'Diaspora lounge', emoji: '✈️', group: 'abroad', opens: 'abroad', unlock: 'Japa to join: land anywhere abroad', verified: true },
	uk: { name: 'UK', emoji: '🇬🇧', group: 'abroad', opens: ['london'], unlock: 'Land in the UK to join', verified: false },
	london: { name: 'London', emoji: '💂', group: 'abroad', opens: ['london'], unlock: 'Land in London to join', verified: false },
	ca: { name: 'Canada', emoji: '🇨🇦', group: 'abroad', opens: ['toronto'], unlock: 'Land in Canada to join', verified: false },
	toronto: { name: 'Toronto', emoji: '🍁', group: 'abroad', opens: ['toronto'], unlock: 'Land in Toronto to join', verified: false },
	us: { name: 'USA', emoji: '🇺🇸', group: 'abroad', opens: ['houston'], unlock: 'Land in the USA to join', verified: false },
	houston: { name: 'Houston', emoji: '🤠', group: 'abroad', opens: ['houston'], unlock: 'Land in Houston to join', verified: false }
};
/** old keys still accepted on reads (an old tab polling c=global) */
export const CHANNEL_ALIAS: Readonly<Record<string, PublicChannel>> = { global: 'naija' };
export type ChannelKey = PublicChannel | `squad:${number}` | `dm:${number}:${number}`;

export type ChatRefusal = 'locked' | 'verify' | 'blocked' | 'slow' | 'empty' | 'long' | 'notFound' | 'self';
/** {unlock}, {handle} and {s} are filled in by the server */
export const CHAT_REFUSAL_COPY: Record<ChatRefusal, string> = {
	locked: '{unlock}',
	verify: 'Verify your email to post in Naija. Your city, squad and DMs are open.',
	blocked: "You can't message @{handle}.",
	slow: 'Slow down small. Try again in {s} s.',
	empty: 'Say something.',
	long: '240 characters max.',
	notFound: 'Nobody called @{handle} lives here.',
	self: 'That is you. Talk to yourself in your head, like everyone else.'
};
export const CHAT_REFUSAL_STATUS: Record<ChatRefusal, 400 | 403 | 404 | 429> = { locked: 403, verify: 403, blocked: 403, slow: 429, empty: 400, long: 400, notFound: 404, self: 400 };
export interface ChatError {
	error: string;
	code: ChatRefusal;
	retryMs?: number;
}

export interface WireMessage {
	id: number;
	channel: string;
	userId: number;
	handle: string;
	body: string;
	at: number;
	kind: 'text' | 'squadInvite';
	meta: { code?: string; squad?: string } | null;
	look: Look | null;
}
export interface ThreadRow {
	channel: string;
	kind: 'public' | 'squad' | 'dm';
	title: string;
	emoji?: string;
	locked: boolean;
	unlock?: string;
	unread: number;
	muted: boolean;
	state: 'ok' | 'request' | 'archived';
	last: { handle: string; body: string; at: number; mine: boolean } | null;
	/** DMs: the other player */
	other?: { handle: string; look: Look | null; city: City };
}
export interface UnreadCounts {
	/** DMs with state ok, not muted */
	dm: number;
	squad: number;
	/** conversations waiting in Requests */
	requests: number;
	/** the nav badge: dm + squad */
	total: number;
}
export interface InboxData {
	requests: ThreadRow[];
	/** DMs and the squad, newest first */
	chats: ThreadRow[];
	/** every public room, locked ones included */
	rooms: ThreadRow[];
	unread: UnreadCounts;
}
export interface PeekData {
	channel: PublicChannel;
	name: string;
	emoji: string;
	unlock: string;
	/** at most CHAT_LIMITS.peek, bodies cut to CHAT_LIMITS.peekChars */
	messages: { handle: string; body: string; at: number }[];
}
export interface ProfileCard {
	handle: string;
	look: Look | null;
	city: City;
	phase: Phase;
	/** 'POS agent · Lagos', 'NHS nurse · London', 'Returnee' */
	status: string;
	partner: string | null;
	squad: string | null;
	/** it is you */
	me: boolean;
	/** you blocked them */
	blocked: boolean;
	canDm: boolean;
	canInvite: boolean;
	homeVisible: boolean;
	/** ms; null when hidden */
	lastSeen: number | null;
}
/** 'child' and 'selfharm' are the urgent ones: /admin/moderation sorts them to the top */
export type ReportReason = 'child' | 'selfharm' | 'spam' | 'abuse' | 'scam' | 'other';
export const CHAT_API = {
	thread: '/api/chat',
	say: '/api/chat/say',
	read: '/api/chat/read',
	inbox: '/api/chat/inbox',
	unread: '/api/chat/unread',
	peek: '/api/chat/peek',
	accept: '/api/chat/accept',
	mute: '/api/chat/mute',
	block: '/api/chat/block',
	report: '/api/chat/report',
	invite: '/api/chat/invite',
	card: '/api/players/card',
	search: '/api/players/search'
} as const;
export const CHAT_LIMITS = {
	body: 240,
	page: 60,
	peek: 3,
	peekChars: 60,
	pollSteps: [3000, 5000, 8000, 13000, 20000] as readonly number[],
	inboxPollMs: 15_000,
	unreadPollMs: 30_000,
	/** consecutive messages from one sender within this gap form a group */
	groupGapMs: 5 * 60_000,
	searchMin: 2,
	searchMax: 8
};

// ================================================================ events and budgets

/** window CustomEvents */
export const EV = { open: 'japa:open', profile: 'japa:profile', trip: 'japa:trip', venue: 'japa:venue' } as const;
export interface OpenEvent {
	place: PlaceId;
	tab: string | null;
}
export interface ProfileEvent {
	handle: string;
}
/** fired by the /play page when a trip starts (detail = the trip) and ends (detail = null) */
export type TripEvent = TripResult | null;
export interface VenueEvent {
	place: PlaceId | null;
}
export const PERF = {
	venue: { high: { calls: 60, tris: 90_000, texMB: 16, figures: 6 }, low: { calls: 30, tris: 45_000, texMB: 8, figures: 4 }, shellTris: 35_000 },
	trip: { calls: 12, tris: 12_000 },
	room: { calls: 12, tris: 10_000 },
	figureTris: 9_600,
	/** script ms per frame under CPU throttling ×4 */
	scriptMs: { venue: 8, trip: 8, room: 6 },
	/** after 10 open/close cycles */
	leak: { geometries: 5, textures: 5, heapMB: 5 },
	/**
	 * WORK-SPEC §10: the routine's own budget inside the venue's (objects tagged userData.routine; the low tier's 8 calls
	 * include your figure's two arm meshes, §2.4). schedMs: the scheduler per frame; loopFps when only loops play, walkFps
	 * while anyone walks or a prop tweens; poolBuildMs per pooled customer build
	 */
	routine: { high: { calls: 10, tris: 7_000, textures: 1 }, low: { calls: 8, tris: 3_500, textures: 1 }, schedMs: 0.5, loopFps: 20, walkFps: 30, poolBuildMs: 10 },
	/** WORK-SPEC §2.15, §10: the drive view on the map: + calls and triangles over the map's own, every leg's routeOn ≤ routeMs */
	drive: { calls: 12, tris: 12_000, routeMs: 20, fps: 30, lowFps: 20 }
};

// ================================================================ WORK-SPEC: the routine hook, the shift UI, the drive view

/**
 * How the routine and tasks meet (WORK-SPEC §2.18). Implemented by the venue (R1), the room (R1) and the drive view (D); the
 * client task controller (U) calls it. With no routine on the page (3D off, the list view) it is a no-op except `now()`.
 */
export interface RoutineHook {
	/** the panel is opening on this task (called by open(), never by a chip): the customer at `front`, or the next to
	 *  reach it, waits there with a "…" bubble */
	hold(): void;
	/** the panel opened on this task: hold(), then go to the beat that hosts its kind (else the hold beat);
	 *  a named regular in the room walks to `front` and the waiting customer steps back to q1 */
	open(view: { kind: TaskKind; who: { npc?: string }; event?: EventKey }): void;
	/** the task closed. good = 3 stars (a bubble and a 0.2 m hop), ok = answered (a bubble), gone = passed:
	 *  the routine serves the waiting customer with its normal beat. Nobody leaves unserved. */
	release(outcome: 'good' | 'ok' | 'gone'): void;
	/** the card's Now line */
	now(): string;
}

/** ShiftCard.svelte (U; mounted by VenueStage, RoomEditor and, over the map in follow mode, +page.svelte), §7.2 */
export interface ShiftCardProps {
	/** the player: the card reads p.shift (job, pay, startedAt, endsAt, lvl, tk) and phase, city and job level for the title */
	player: PlayerState;
	/** server time now (ms), from the page's server-time offset */
	now: number;
	/** row 3, "Now: …": the hook's now() (or the pure scheduler with 3D off) */
	nowLine: () => string;
	/** rows 1 and 2 only, while the task panel is open */
	collapsed?: boolean;
	/** the job is in `tasksLive` (§3.4): show the Tasks switch */
	live?: boolean;
	/** drivers: "Follow on the map ›" (the base venue during a drive shift, §2.15) */
	onfollow?: () => void;
	onclockout: () => void;
	/** the card's height in CSS px, so the stage can frame the free band (§2.14) */
	onheight?: (px: number) => void;
}
/** TaskChip.svelte (U), §7.3 */
export interface TaskChipProps {
	/** "🧾 A customer wants cash · Serve ›" (tasks.ts chipFor) */
	line: string;
	/** the open call is in flight: a small spinner */
	busy?: boolean;
	onopen: () => void;
	/** the ✕: passes this offer only */
	onpass: () => void;
	onheight?: (px: number) => void;
}
/** TaskPanel.svelte (U), §7.4-7.5 */
export interface TaskPanelProps {
	view: TaskView;
	/** the final button: the picks in tap order (option ids; sort alternates item id, place id) */
	onanswer: (picks: string[]) => void;
	/** "Not now", Map, Close, Clock out, another spot chip: pass */
	onpass: () => void;
	/** after an answer; a `retry` result keeps the panel on the same task */
	result: TaskResult | null;
	/** a refusal shown inside the panel ("Pick again.", "Too fast. Wait a moment.") */
	error?: string | null;
	/** a call is in flight */
	busy?: boolean;
	/** OK on the result, or 8 s with no touch */
	ondone?: () => void;
	onheight?: (px: number) => void;
}
/** what `window.__city.drive()` and CityScene's `drive()` report (D, §2.15, §10, e2e 12) */
export interface DriveStats {
	/** following a drive shift right now */
	on: boolean;
	/** the routine key ('okada', 'london:delivery') and level; null when no drive runs */
	job: string | null;
	lvl: number;
	/** the leg in progress (0-based) of `legs`; -1 while waiting at the rank or for a route */
	leg: number;
	legs: number;
	/** routes computed so far and the slowest routeOn, ms */
	routed: number;
	routeMsMax: number;
	/** the vehicle's map position (scene units) */
	pos: [number, number];
	/** the card's Now line */
	now: string;
	/** the drive's own draw calls and triangles over the map's */
	calls: number;
	tris: number;
}
/** CityScene.svelte's follow mode (D), §2.15 */
export interface CitySceneFollowProps {
	/** frame your vehicle with the trip camera; a drag or pinch turns it off (onfollowchange(false)) */
	follow?: boolean;
	onfollowchange?: (on: boolean) => void;
}
