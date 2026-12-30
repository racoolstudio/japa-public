import type { Look } from './avatar.ts';
import type { HomeOp, HomeRoom, Piece } from './homeTypes.ts';
import type { GoAction, Mode, UseHomeAction } from '../sim/contract.ts';
import type { LotUseAction } from './lotTypes.ts';
import type { Level, ShiftTasks, Stars, TaskFamily } from './tasks.ts';
import type { Funds } from './funds.ts';
import type { JailActionKey, JusticeCase, WarrantCase } from './justice.ts';
/** Japa Home domain types (HOME-SPEC §2, §4, §5.2, §6.1) live in homeTypes.ts; re-exported here. */
export type { At, FixedProp, HomeAction, HomeOp, HomeRoom, HomeState, HousingRoom, Layer, OpeningKind, Piece, Rank, Rect, RoomShape, RoomView, Rot, Zone } from './homeTypes.ts';
export type Phase = 'ng' | 'abroad' | 'done';
export type Dest = 'uk' | 'ca' | 'us';
export type Route = 'study' | 'work';
export type Currency = 'NGN' | 'GBP' | 'CAD' | 'USD';
export type City = 'lagos' | 'abuja' | 'ph' | 'london' | 'toronto' | 'houston';
export type NgCity = 'lagos' | 'abuja' | 'ph';
/** where a life starts. NG keeps the three Nigerian cities. The rest play the home board in their own money and habits. */
export type OriginId = 'NG' | 'SN' | 'GM' | 'SL' | 'LR' | 'CI' | 'GH' | 'TG' | 'BJ' | 'CM' | 'CD' | 'ET' | 'SO' | 'KE' | 'UG' | 'TZ' | 'ZM' | 'MW' | 'ZW' | 'ZA';
export const NG_CITIES: NgCity[] = ['lagos', 'abuja', 'ph'];
export const isNgCity = (c: City): c is NgCity => c === 'lagos' || c === 'abuja' || c === 'ph';
export type StartKey = 'uncle' | 'hustler' | 'trustfund';
export type Status = 'none' | 'student' | 'graduate' | 'worker' | 'pr' | 'citizen';
export type VisaStage = 'none' | 'applied' | 'processing' | 'interview' | 'granted' | 'refused';

export interface Plan {
	dest: Dest;
	route: Route;
	/** admission (study) or job offer / ITA / H-1B selection (work) */
	hasOffer: boolean;
	offerApps: number;
	depositPaid: boolean;
	visa: VisaStage;
	/** when the pending stage resolves, ms epoch */
	visaReadyAt: number | null;
	/** pre-rolled, hidden until visaReadyAt */
	visaOutcome: boolean | null;
	visaNotified: boolean;
	/** odds in [0,1] computed at application time */
	visaOdds: number;
	/** pool-based offers (Express Entry, H-1B) */
	inPool: boolean;
	nextDrawAt: number | null;
	draws: number;
	ticket: boolean;
	/** US interview question key once the appointment arrives */
	interviewQ: string | null;
	/** hustle side effects */
	fakeOffer?: boolean;
	pofWaived?: boolean;
	pofFlagged?: boolean;
	slotAgent?: boolean;
	oddsBonus?: number;
	/** what the officer saw: taken in applyVisa, read by the refusal-reason engine (letters.ts) */
	appSnap?: AppSnap;
	/** refusals on this plan so far */
	refusals?: number;
	/** the hustle key that got you the offer, real or fake (set for both, so it reveals nothing) */
	offerBy?: string;
}

/**
 * The application as the officer saw it on the day you applied. Money in naira minor units
 * (you always apply from Nigeria). A decision can drop days later; the letter describes this, not today.
 */
export interface AppSnap {
	at: number;
	/** savings shown on the statement (the full POF on a 48-hour "loan") */
	savingsNaira: number;
	/** savings that had been there through the season window: your own money only */
	seasonedNaira: number;
	/** the proof of funds the route asked for, in naira on the day */
	pofNaira: number;
	/** the visa fee you paid, in the destination currency (minor units) and in naira */
	fee: number;
	feeNaira: number;
	english: number;
	housing: string;
	/** the housing's display name ('Squatting at a friend's') */
	housingName: string;
	job: string | null;
	jobLevel: number;
	land: number;
	businesses: number;
	married: boolean;
	vibes: number;
	pressure: number;
	record: number;
	/** the charge on your last arrest, if any ('phone snatching') */
	lastCrime: string | null;
	borrowed: boolean;
	start: StartKey;
	dream: Dest | 'stay' | null;
	/** a prophecy, seed or charm was riding on this application */
	prophecy: boolean;
	/** a big deposit inside the season window (item 7); absent until that ships */
	lumpSum?: { naira: number; at: number; explained?: boolean } | null;
	/** visaOdds parts on the day, for the grant letter's officer's note */
	parts: { key: string; label: string; delta: number }[];
	/** visaOdds on the day, in [0, 1] */
	odds: number;
	/** Japa Houses (PROPERTY-SPEC §3.4): Nigerian homes in your name with title ≥ deed, held ≥ 7 days ÷ TS, and whether one has a C of O */
	houses?: number;
	cofo?: boolean;
}

/**
 * A decision letter, affidavit, boarding pass or passport page. Pushed by the engine only when its outcome
 * is revealed, so it is safe to send to the browser. Newest first in PlayerState.letters, at most 12.
 */
export interface Letter {
	/** 'EYD/UK/26/048213': issuer prefix, dest code (NG when none), yy, 6 digits from hash32(`${p.id}:${at}`) */
	id: string;
	kind: 'granted' | 'refused' | 'scammed' | 'deported' | 'turnedBack' | 'landed' | 'fx' | 'quit' | 'keys' | 'bayo';
	at: number;
	dest?: Dest;
	route?: Route;
	/** percent, 3–97 */
	odds?: number;
	attempt?: number;
	/** refused: primary first, at most 3 */
	reasons?: { official: string; joke: string; key?: string }[];
	/** granted: the officer's note */
	note?: string;
	/** interview contradiction (item 6) */
	quote?: { q: string; a: string; fact: string };
	/** refused: visa fee in the destination currency; scammed: price paid; landed: japaSpent; deported: cash + savings on arrival (NGN) */
	amount?: number;
	cur?: Currency;
	/** scammed: hustle name; deported: why you were removed */
	who?: string;
	/** the headline caption, used as the share text (≤ 140 chars) */
	line?: string;
	// ---- additions to the BLUEPRINT-GAPS §3.B contract, all optional ----
	/** `amount` in naira minor units, when `cur` is not NGN (refused: "Your fee of $535 (₦829,250)") */
	naira?: number;
	/** banned from `dest` until (refused for deception, deported) */
	until?: number;
	/** the city on the card: deported FROM, landed IN, granted TO */
	city?: City;
	/** the Nigerian home city at the time, for homeLine() ("Goodbye, Third Mainland Bridge!") */
	home?: NgCity;
	/** deported: whole weeks abroad */
	weeks?: number;
	/** landed: leave to enter as */
	status?: Status;
	/** landed: winter on arrival */
	winter?: boolean;
	/** landed: the run so far. spent is japaSpent in naira minor units */
	stats?: { days: number; apps: number; refusals: number; spent: number };
	/** scammed: what happened (the hustle outcome's text) */
	story?: string;
	/** scammed: what you are back to ("POS agent", "selling chin-chin") */
	back?: string;
	/** refused for deception: offer letter faked or POF flagged */
	deception?: boolean;
	// ---- Japa Houses (PROPERTY-SPEC §1.2, §4.5), all optional ----
	/** keys: the house on the deed */
	house?: { name: string; area: string; city: City; key: string; title: Title; how: 'bought' | 'remote' | 'fromLandlord' | 'mummy' };
	/** keys: lifetime rent and advances paid to landlords, naira minor, at keys time */
	rentPaid?: number;
	/** quit: what the notice on the door says. arrears in the lease currency (`cur`), `until` when the landlord takes it back */
	notice?: { arrears: number; until: number; landlord: string; unit: string };
	/** bayo: what Uncle Bayo reported and what the lawyer found, naira minor, over `weeks` */
	bayo?: { said: number; found: number; weeks: number; camry?: boolean };
}

export interface Bet {
	/** Lagos day number and fixture index */
	day: number;
	fixture: number;
	pick: 'home' | 'draw' | 'away';
	stake: number;
	odds: number;
	resolvesAt: number;
	/** the currency the stake was paid in; the win is converted from it. Absent on old bets: NGN */
	currency?: Currency;
}

export interface PendingEvent {
	key: string;
	text: string;
	/** amount in naira the family is asking for, if any */
	askNaira: number;
	options: { key: string; label: string }[];
	at: number;
	/** Japa Houses (PROPERTY-SPEC §4.2): the property, unit and amount (naira minor) a house event is about, set at roll time */
	prop?: number;
	unit?: number;
	amount?: number;
}

export interface PlayerState {
	id: number;
	userId: number;
	handle: string;
	start: StartKey;
	phase: Phase;
	city: City;
	currency: Currency;
	cash: number;
	savings: number;
	energy: number;
	belle: number;
	vibes: number;
	pressure: number;
	english: number;
	englishProgress: number;
	/** 0–100, decays; restored at home or the salon */
	hygiene: number;
	/** skill points per key; level = floor(points / 8) */
	skills: Record<string, number>;
	car: string | null;
	businesses: string[];
	land: number;
	/** one purchase date that values all your plots fairly (old ones keep their growth); value grows from here. null with no land */
	landSince: number | null;
	dailyStreak: number;
	lastDailyDay: number;
	bets: Bet[];
	/** relationship with another player, mirrored on both sides */
	partner: { handle: string; status: 'dating' | 'engaged' | 'married'; since: number } | null;
	governorWeeks: number;
	passport: 'none' | 'pending' | 'ok';
	passportReadyAt: number | null;
	/** destination bans from getting caught, until timestamp */
	bans: Partial<Record<Dest, number>>;
	detainedUntil: number | null;
	/** arrests, all time */
	record: number;
	/** arrests since you last landed abroad; CRIME.deportAtRecord of them means deportation */
	recordAbroad: number;
	/** travelled on borrowed proof of funds; reportable */
	tainted: boolean;
	// ---------- the shared justice path (justice.ts) ----------
	/** a live court case after any arrest (the cell, bail, court, the verdict, jail); null when free */
	justice?: JusticeCase | null;
	/** skipped a court date: wanted, passport frozen, next police contact is an arrest with no bail */
	warrant?: boolean;
	/** what the skipped case was, kept so handing yourself in (the police station) reopens the same charge; absent on older warrants */
	warrantCase?: WarrantCase | null;
	/**
	 * @deprecated (PROPERTY-SPEC §1.6) DERIVED in denorm for one release: the lease key or residence shell per Nigerian city.
	 * Never written by the engine any more; its only readers are migrateHome (very old saves) and room-rules.
	 */
	homes: Partial<Record<City, string>>;
	/** the Nigerian city you were born in: where you come back to, and where a new life starts */
	homeCity?: NgCity;
	/** the country this life started in. Missing on older saves: Nigeria. */
	origin?: OriginId;
	jet: string | null;
	/** Japa Home (HOME-SPEC §2): everything you own for your homes. A piece lives in one city's home and never travels. */
	pieces: Piece[];
	/** one room per city you have lived in, keyed like `homes`; rooms[p.city] is where effects come from */
	rooms: Partial<Record<City, HomeRoom>>;
	/** per-player piece id sequence; never client-supplied */
	nextPieceId: number;
	/** @deprecated v1. DERIVED on save (room.ts legacyView): keys of non-starter pieces, placed or boxed, in p.city. */
	furniture: string[];
	avatar: Look;
	/** clothes bought; free items are always available */
	wardrobe: string[];
	/** the shift you are clocked in to, paid when it ends */
	shift: {
		job: string; startedAt: number; endsAt: number; pay: number; partTime: boolean; taxFree?: boolean; /** currency the pay is in; absent on old shifts: your currency */ cur?: Currency; /** the ride to work abroad, taken from the pay when it lands */ ride?: number;
		// ---- WORK-SPEC §6.4 (all optional: old shifts have none) ----
		/** pay before the random extra, minor units of `cur`: the tip base (§5.2) */
		base?: number;
		/** the routine's level and the tasks' difficulty, fixed at clock-in */
		lvl?: Level;
		/** the clock-in roll was above 0.85 (viral post, the crowd is mad) */
		hot?: true;
		/** a timed pay event's multiplier, already in `pay` (the shift card says it); absent without an event */
		ev?: number;
		/** created by the first task op; absent if you never tap */
		tk?: ShiftTasks;
	} | null;
	/** the country you said you dreamed of at signup; small odds bonus there */
	dream: Dest | 'stay' | null;
	/** two personality traits chosen at birth; see TRAITS */
	traits: string[];
	/** gross pay this rent week, for the tax-free allowance */
	weekEarned: number;
	/** income tax paid, all time, in your currency's minor units */
	taxPaid: number;
	/** health insurance cover until this timestamp */
	insuranceUntil: number | null;
	/** university record, if you enrolled */
	uni: { dept: string; semester: number; lectures: number; grades: number[]; done: boolean } | null;
	huntDay: number;
	/** the LAPO microfinance loan the Hustler start comes with */
	loan: { owed: number; weekly: number } | null;
	housing: string;
	job: string | null;
	jobLevel: number;
	jobShifts: number;
	status: Status;
	items: string[];
	plan: Plan | null;
	pendingEvent: PendingEvent | null;
	milestones: string[];
	cooldowns: Record<string, number>;
	/** part-time shifts used this rent week (student cap) */
	weekShifts: number;
	rentDueAt: number;
	lastTickAt: number;
	landedAt: number | null;
	vacationUntil: number | null;
	borrowed: boolean;
	totalEarned: number;
	sentHomeNaira: number;
	/**
	 * Money you were given and cannot send to another player (moneyRules.ts, security review ECON-1), naira minor:
	 * the starting cash, Uncle's support, daily blessings, the hunt, winnings, stipends, party picks. Shrinks to your net
	 * worth when that falls below it. Server-side only (players.ts); undefined on saves from before it (the start's gift).
	 */
	giftLock?: number;
	/**
	 * The savings statement the embassy reads for proof of funds (funds.ts): savings steps over the last 28 days, money
	 * other players gave you still in cash, and deposits it went into. Kept by the engine's ledger marks (ledger.ts).
	 */
	funds?: Funds;
	shiftsWorked: number;
	createdAt: number;
	japaAt: number | null;
	finishedAt: number | null;
	score: number;
	/** decision letters and other share cards, newest first, at most 12 (letters.ts) */
	letters?: Letter[];
	/** visa refusals, all time, every plan */
	refusalsTotal?: number;
	/** naira minor units spent getting out: offer fees, deposits, visa fees, tickets, hustles */
	japaSpent?: number;
	/** the charge on your last arrest ('phone snatching'), for the refusal letter */
	lastCrime?: string | null;
	// ---------- Japa Houses (PROPERTY-SPEC §1.2); withDefaults fills them (propertyDefaults) ----------
	/** rented homes, at most one per city. Not yours: stop paying or leave and the landlord takes it back */
	leases: Partial<Record<City, Lease>>;
	/** homes you bought (phase 1: Nigerian), at most 8, 4 per city */
	props: Property[];
	/** the property you live in when you are in that city (its id) */
	residence: Partial<Record<City, number>>;
	nextPropId: number;
	nextTenantId: number;
	/** the one piece a landlord holds "for the balance" after an eviction, redeemable until `until` (owed in `cur`) */
	held: { piece: Piece; city: City; owed: number; cur: Currency; until: number; landlord: string } | null;
	/** lifetime rent and advances paid to landlords, naira minor (Keys card stat) */
	rentPaidNaira: number;
	/** on the 'Tenants of Concern' group chat until then: +2 advance weeks in Nigeria, double deposit abroad */
	badTenantUntil: number | null;
	/** keep your houses off the map and your profile */
	hideHouses?: boolean;
	// ---------- Japa Sim (SIM-SPEC §1.1, §5); newPlayer sets them, withDefaults fills old saves ----------
	/** where you are in p.city: a place id of PLACES[p.city]. 'home' is wherever you sleep in this city */
	at: string;
	/** when you got there (ms) */
	atSince: number;
	/** the transport you picked last; 'auto' picks it first when it is valid */
	travelPref: Mode | null;
	/** places the player wants surfaced first in the place strip */
	placePins?: string[];
	/** successful place-bound actions by place id, used to surface regular stops */
	placeVisits?: Record<string, number>;
	/** passport stamps: every city you have been in, in the order you first arrived (§5). Never removed */
	stamps: City[];
	/** lifetime in-city km travelled and fares paid in naira minor (profile stats) */
	travelKm: number;
	faresNaira: number;
	// ---------- job tasks (WORK-SPEC §6.4); all optional, withDefaults leaves them undefined on old saves ----------
	/** the Tasks switch; undefined = on */
	tasksOn?: boolean;
	/** Nigeria: stars banked toward the next promotion (reset on promotion and on a job switch) */
	jobStars?: number;
	/** lagosDay(now) and the tipped tasks that day (the day cap) */
	tipDay?: { day: number; n: number };
	/** server-only (toClientState deletes it): the last 40 cards opened per family, as 6-character base-36 hash32s of the card ids;
	 *  this family and the previous one only */
	taskSeen?: Partial<Record<TaskFamily, string[]>>;
	/** the Me page; no rank, no streak. tipsNaira in naira minor */
	taskLife?: { done: number; stars: number; tipsNaira: number };
	/** NPC key → your last stars with them (a regular recalls only 2 or 3) */
	taskRegulars?: Record<string, Stars>;
	/** the end card (§7.6): what actually landed, after tax. net and tips in minor units of `cur` (the currency it landed in) */
	lastShift?: { at: number; job: string; cur: Currency; net: number; tips: number; stars: number; early: boolean; /** tasks answered this shift; absent when none */ done?: number };
}

// ---------- Japa Houses (PROPERTY-SPEC §1.2) ----------
export type Title = 'receipt' | 'deed' | 'cofo';
export type PropUse = 'self' | 'vacant' | 'let' | 'family' | 'mummy';
export type Ask = 85 | 100 | 115 | 130;
export type Manager = 'agent' | 'family';
export type Rise = 0 | 5 | 10 | 20;
/** derived, never stored: tenureOf(p, c) in houses.ts */
export type Tenure = 'owned' | 'rented' | 'staying';

/** A rented home. At most one per city. Not yours. Money in minor units of `cur`. */
export interface Lease {
	/** ABROAD_HOUSING[city] key, rank >= 1 */
	key: string;
	/** weekly; fixed at signing (rentReview can change it) */
	rent: number;
	/** CITY_CURRENCY[city] (room.ts) */
	cur: Currency;
	since: number;
	/** a Saturday `due` is covered iff due < paidUntil (the advance) */
	paidUntil: number;
	/** advance + caution actually paid: the refund cap */
	paid: number;
	/** held by the landlord */
	caution: number;
	/** includes the notice fee once a notice is served */
	arrears: number;
	notice: { at: number; until: number; why: 'arrears' | 'sale' | 'leave' } | null;
	/** LANDLORDS key, picked by pickLandlord (public, deterministic) */
	landlord: string;
	/** the Quit card was pushed for this lease (once per lease) */
	quitLetter?: true;
}

export interface Tenant {
	/** p.nextTenantId++, never client-supplied */
	id: number;
	/** TENANT_TYPES key */
	type: string;
	/** TENANT_NAMES draw (one mixed pool; not tied to type) */
	name: string;
	/** portrait seed for avatar.ts */
	look: number;
	/** the applicant draw; hidden reliability = server secretRoll on it, never stored */
	src: [week: number, k: number];
	/** weekly, prop.cur; fixed for the term */
	rent: number;
	since: number;
	/** their advance: Saturday `due` covered iff due < paidUntil */
	paidUntil: number;
	/** advance received, for refunds */
	paid: number;
	/** a Saturday: the term's last covered week */
	ends: number;
	arrears: number;
	/** 0-100, starts 60 */
	mood: number;
	notice: { at: number; until: number; why: 'arrears' | 'ownUse' } | null;
	/** renewal offer set by you; null = hold over at `ends` */
	rise: Rise | null;
	/** you will not renew: they leave at `ends` */
	release?: true;
	/** came with the listing (quirk): no notice for 2 Saturdays */
	sitting?: true;
	signals: string[];
	/** the ask they signed at (their mood reads it, not the board's ask today); absent on old saves: the board's */
	ask?: Ask;
}
export interface Applicant {
	/** week × SEED_K + k (houses.ts; the k-th arrival that Lagos week) */
	seed: number;
	type: string;
	name: string;
	look: number;
	offerWeeks: number;
	signals: string[];
	expires: number;
	/** the weekly rent and the ask they came for, fixed when they arrive (like offerWeeks): relisting cannot reprice them */
	rent?: number;
	ask?: Ask;
}
export interface Unit {
	label: string;
	tenant: Tenant | null;
}

export interface Property {
	/** p.nextPropId++ */
	id: number;
	/** PROPERTIES key, e.g. 'lagos.yaba' */
	key: string;
	/** phase 1: Nigerian cities only */
	city: City;
	/** AREAS key */
	area: string;
	/** housing key: what the room system draws when you live there */
	shell: string;
	/** 'NGN' in phase 1 */
	cur: Currency;
	boughtAt: number;
	/** all-in naira minor (price + fees): "gain since you bought" only */
	paid: number;
	/** null: bought from your landlord */
	from: { week: number; i: number; quirk: string } | null;
	title: Title;
	titleReadyAt: number | null;
	use: PropUse;
	/** 0-100 */
	condition: number;
	/** units[0] is yours while it is your residence */
	units: Unit[];
	ask: Ask;
	/** <= 3 LANDLORD_RULES keys */
	rules: string[];
	manager: Manager;
	managerSince: number;
	listing: { since: number; nextAt: number } | null;
	/** applicant sequence position; survives relisting */
	draw: { week: number; k: number };
	/** <= 3 */
	applicants: Applicant[];
	/** finishes while you do not live there (null: the shell's defaults) */
	room: Pick<HomeRoom, 'paint' | 'feature' | 'floor' | 'owned' | 'flavourClean'> | null;
	/** THIS HOUSE IS NOT FOR SALE */
	sign: boolean;
	/** prepaid meters (nepaSplit) */
	meters: boolean;
	/** unpaid estate dues, prop.cur */
	dues: number;
	/**
	 * Unused advance you could not refund to tenants who had to leave (a collapse, a notice, an event), naira minor
	 * (security review PROP-1): a debt. It comes off the quick-sale value (and so net worth) at once, is collected from
	 * cash and savings every Saturday and by payArrears, and while any house has one you cannot list, take a tenant,
	 * sell that house or send money.
	 */
	owedTenants?: number;
	/** quick-sale value at markAt (server tick); net worth reads this */
	mark: number;
	markAt: number;
	repairedWeek?: number;
	/** last 8 Saturdays, naira minor */
	ledger: { week: number; inn: number; out: number }[];
}

export interface LogLine {
	kind: 'info' | 'good' | 'bad' | 'money' | 'event';
	text: string;
}

export class GameError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'GameError';
	}
}

export type LeaseAgent = 'verified' | 'street' | 'guarantor';

export type Action =
	| { type: 'work'; job?: string }
	| { type: 'clockOut' }
	| { type: 'rest' }
	| { type: 'hunt'; place: string }
	| { type: 'gist'; npc: string }
	| { type: 'steal'; key: string }
	/** the shared justice path (justice.ts): post bail, go to court with a plea and defence, a jail action */
	| { type: 'payBail' }
	| { type: 'court'; plea: 'guilty' | 'notGuilty'; defence: 'legalAid' | 'lawyer'; bribe?: boolean }
	| { type: 'jailAct'; key: JailActionKey }
	/** the police station's desk (police.ts): report a crime (flavour), hand yourself in on a warrant, collect the passport when no case is open */
	| { type: 'police'; op: 'report' | 'handIn' | 'collect' }
	| { type: 'enrol'; dept: string }
	| { type: 'lecture' }
	| { type: 'exam' }
	| { type: 'eat'; key: string }
	| { type: 'leisure'; key: string }
	| { type: 'buyCar'; key: string }
	| { type: 'sellCar' }
	| { type: 'buyBusiness'; key: string }
	| { type: 'buyLand'; count: number }
	| { type: 'sellLand'; count: number }
	/** fill today's slot on the Blessing card (Wave 0.5) */
	| { type: 'daily' }
	/**
	 * Wave 0.3: a player from before the age question answers it once (the HUD card). `had18` only matters for the year
	 * that turns 18 this year. The engine keeps the moment the age gates open (cooldowns.adultAt), never the year.
	 */
	| { type: 'declareAge'; year: number; had18?: boolean }
	| { type: 'applyPassport' }
	| { type: 'hustle'; key: string }
	/** giveUp: end the lease in the city you leave first (refunds as endLease) */
	| { type: 'travel'; to: City; mode: 'bus' | 'economy' | 'business' | 'first' | 'jet'; giveUp?: boolean }
	| { type: 'buyJet'; key: string }
	/** legacy quick buy (HOME-SPEC §5.7): one item through the room pipeline, auto-placed or boxed */
	| { type: 'buyFurniture'; key: string }
	/** the room editor's one atomic commit (≤ 40 ops, ≤ 12 buys, ≤ 3 finishes); `rev` must match rooms[p.city].rev */
	| { type: 'homeEdit'; rev: number; ops: HomeOp[] }
	/** sell a piece (two-tap in the UI); starters and earned pieces are refused */
	| { type: 'homeSell'; id: number }
	/** auto-place every boxed piece that fits */
	| { type: 'homeTidy' }
	/** sell every sellable Nigerian piece before you fly (90 % of resale) */
	| { type: 'japaSale' }
	| { type: 'setAvatar'; look: Partial<Look> }
	| { type: 'buyCloth'; key: string }
	| { type: 'casino'; stake: number }
	| { type: 'bet'; fixture: number; pick: 'home' | 'draw' | 'away'; stake: number }
	| { type: 'study' }
	| { type: 'sitTest' }
	| { type: 'buy'; key: string }
	/** rent a home in this city (PROPERTY-SPEC §2.1). agent: Nigeria 'verified' (default) or 'street' (Agent Jide, no office);
	 *  abroad, a student or graduate may take 'guarantor' (Guarantor of Your Dreams Ltd) instead of 4 weeks upfront */
	| { type: 'move'; key: string; agent?: LeaseAgent }
	/** give notice and leave a rented home now: caution and unexpired months back per §2.1 */
	| { type: 'endLease'; city: City }
	/** lease arrears (and the held piece) in `city`, or a property's estate dues (`prop`) */
	| { type: 'payArrears'; city?: City; prop?: number }
	// ---- Japa Houses, owning and letting (PROPERTY-SPEC §3.1); engine.act routes them to houses.ts actHouses ----
	/** buy listing `listing` (0-4) of this Lagos week in a Nigerian city; remote (+5 %) when you are not there */
	| { type: 'buyHome'; city: NgCity; week: number; listing: number }
	/** buy the place you rent here from your landlord, at "family price" */
	| { type: 'buyMyRental' }
	| { type: 'moveIn'; prop: number }
	| { type: 'sellHome'; prop: number }
	| { type: 'listHome'; prop: number; ask: Ask; rules: string[]; manager: Manager }
	| { type: 'unlistHome'; prop: number }
	/** `seed` is the applicant's (week × SEED_K + k) */
	| { type: 'pickTenant'; prop: number; seed: number }
	| { type: 'passApplicant'; prop: number; seed: number }
	| { type: 'tenant'; prop: number; unit: number; do: 'remind' | 'notice' | 'forgive' | 'renew' | 'release'; rise?: Rise }
	| { type: 'repairHome'; prop: number }
	| { type: 'perfectTitle'; prop: number }
	| { type: 'paintSign'; prop: number }
	| { type: 'homeUse'; prop: number; use: 'vacant' | 'family' | 'mummy' }
	| { type: 'setManager'; prop: number; manager: Manager }
	| { type: 'audit'; prop: number; how: 'call' | 'lawyer' | 'visit' }
	/** keep your houses off the map and your profile */
	| { type: 'houseSettings'; hide: boolean }
	| { type: 'deposit'; amount: number }
	| { type: 'withdraw'; amount: number }
	| { type: 'takeJob'; key: string }
	| { type: 'quitJob' }
	| { type: 'borrow' }
	| { type: 'choosePlan'; dest: Dest; route: Route }
	| { type: 'dropPlan' }
	| { type: 'applyOffer' }
	| { type: 'enterPool' }
	| { type: 'payDeposit' }
	| { type: 'applyVisa' }
	| { type: 'answerInterview'; choice: string }
	| { type: 'buyTicket' }
	| { type: 'fly' }
	| { type: 'sendHome'; naira: number }
	| { type: 'resolveEvent'; choice: string }
	| { type: 'applyPr' }
	| { type: 'applyCitizenship' }
	| { type: 'ijgb' }
	| { type: 'returnHome' }
	/** the in-city move (SIM-SPEC §1.5) */
	| GoAction
	/** a home piece's use: watch, listen, play, relax, pray, refuel (SIM-SPEC §3.4) */
	| UseHomeAction
	/** a lot's paid service (CITY-ALIVE-SPEC §3.6): meds, gp, groom, wash, at the lot you stand in */
	| LotUseAction;
