/**
 * Japa Houses data (PROPERTY-SPEC §2): data only, like home.ts. Re-exported from config.ts, so
 * scripts/share-checks.ts walks every string here. Imports types only (config.ts re-exports this file,
 * so importing config here would be a cycle). Money in minor units.
 *
 * Phase 0 + 1a (renting): LEASE, LANDLORDS, LANDLORD_CANDIDATES, PROP_METRICS.
 * Phase 1b/1c (owning, letting): PROPERTIES, AREAS, QUIRKS, TENANT_TYPES, LANDLORD_RULES, TENANT_NAMES, PROPERTY, HPI, HPI_NEWS.
 */
import type { Ask, City, Currency, NgCity, Title } from './types.ts';

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK = 7 * DAY_MS;
/** major → minor units */
const M = (x: number) => Math.round(x * 100);

// ---------- renting (§2.1) ----------

/**
 * The landlord's terms. Nigeria: an advance of 2 / 4 / 8 Saturdays by rank (Chief ×1.5, rounded up), agency and legal
 * at 10 % of the advance each (Agent Jide: a ₦5,000 inspection fee and 5 % each), one week of caution. Abroad: one week
 * upfront and a one-week deposit; no credit file (student, graduate): four weeks upfront, or the guarantor's fee.
 * The days before the coming Saturday are always free: paidUntil = rentDueAt + advance weeks.
 * Every real-time wait here is divided by TIME_SCALE; Saturdays are never scaled.
 */
export const LEASE = {
	/** Saturdays prepaid in Nigeria, by rank (index 0 is the squat: no lease) */
	advanceWeeks: [0, 2, 4, 8] as readonly number[],
	/** verified agent: agency and legal, each a share of the advance */
	agencyPct: 0.1,
	legalPct: 0.1,
	/** weeks of rent held as caution (a deposit abroad) */
	cautionWeeks: 1,
	/** Agent Jide, no office: the fee is paid whatever happens; a quarter of the flats he shows are "not for rent" */
	street: { inspection: M(5_000), agencyPct: 0.05, legalPct: 0.05, notForRent: 0.25 },
	/** after an eviction (badTenantUntil): two more Saturdays upfront in Nigeria, the deposit doubles abroad */
	badTenant: { extraWeeks: 2, depositMult: 2, ms: 2 * WEEK },
	abroad: {
		/** worker, PR or citizen */
		creditWeeks: 1,
		/** student or graduate: no credit file */
		studentWeeks: 4,
		/** Guarantor of Your Dreams Ltd: a fee of this many weeks, then the credit terms */
		guarantorWeeks: 1,
		/** "professional cleaning" off the deposit when you leave */
		cleaningWeeks: 0.5
	},
	/** added to the arrears when a notice is served: Barrister O. Notice, Esq. at home, an "admin fee" abroad */
	noticeFee: { NGN: M(5_000), GBP: M(50), CAD: M(50), USD: M(50) } as Record<Currency, number>,
	/** from the Saturday that was missed to the locks, ÷ TIME_SCALE */
	graceMs: { ng: 3 * DAY_MS, abroad: 7 * DAY_MS },
	/** the held piece: redeemable this long after the eviction, ÷ TIME_SCALE */
	heldMs: 14 * DAY_MS,
	/** caution deductions in Nigeria ("repainting", "a missing louvre blade"); the Colonel always takes 0 */
	cautionCuts: [0, 0.25, 0.5, 0.75] as readonly number[],
	/** selling your unexpired months to the next tenant: a 60 % chance to get 75 % of them back (Nigeria; abroad: all) */
	relet: { chance: 0.6, share: 0.75 },
	/**
	 * The free days before the coming Saturday are for moving in, not for cycling: sign again in a city within this long of
	 * giving up a lease there (move, endLease, travel giveUp) and the days till Saturday are charged pro rata. Real time, like
	 * the Saturdays (never ÷ TIME_SCALE). Without it, ending a lease on Friday night and signing again on Saturday morning
	 * paid half rent abroad, where unused weeks come back in full (exploits review, finding 1).
	 */
	resignMs: 4 * WEEK,
	/** at most one Quit card per this long, ÷ TIME_SCALE (and once per lease) */
	quitLetterGapMs: 7 * DAY_MS,
	/** the push before the locks change, ÷ TIME_SCALE */
	pushBeforeMs: 24 * HOUR_MS,
	/** eviction: vibes and family pressure */
	evicted: { vibes: -15, pressure: 10 }
} as const;

export interface LandlordDef {
	name: string;
	/** how a feed line names them: "Alhaji", "the Colonel" */
	short: string;
	/** lives in the compound (gate events; tenants pay 5 % more reliably to an on-site landlord in phase 1c) */
	onSite: boolean;
	/** where they are, for the landlord card */
	where: string;
	/** the rules board on the landlord card (copy only) */
	board: string;
	/** the covered-Saturday line: "Rent: covered till Sat 14 Nov (advance). {covered}" */
	covered: string;
	/** advance × this, rounded up (Chief) */
	advanceMult?: number;
	/** caution always back in full (the Colonel) */
	cautionFull?: true;
	/** the quit notice is signed for them by */
	signer: string;
	/** how feed lines refer to them after the name: "he", "she", "they" (Pastor and Mrs Okafor: the Pastor acts, "he") */
	pron: 'he' | 'she' | 'they';
	/** who is physically there to hold your things or hand them back (Chief is "in London": Baba Caretaker); else `short` */
	keeper?: string;
}

/** All satire is aimed at landlord power. The names span groups. */
export const LANDLORDS: Record<string, LandlordDef> = {
	alhaji: {
		name: 'Alhaji Lukmon',
		short: 'Alhaji',
		onSite: true,
		where: 'Ground floor. The balcony is his office.',
		board: "Gate closes 10 pm. No cooking with smell. No 'travelling people'.",
		covered: 'Alhaji waved from the balcony. It was not friendly.',
		signer: 'Barrister O. Notice, Esq.',
		pron: 'he'
	},
	chief: {
		name: 'Chief (Mrs) Bamidele',
		short: 'Chief',
		onSite: false,
		where: '"In London." Baba Caretaker is on the bench by the gate.',
		board: 'Pay to the caretaker. Complaints to the caretaker. The caretaker does not take complaints.',
		covered: 'Baba Caretaker nodded from his bench. Chief is still "in London".',
		advanceMult: 1.5,
		signer: 'Barrister O. Notice, Esq.',
		pron: 'she',
		keeper: 'Baba Caretaker'
	},
	pastorLL: {
		name: 'Pastor and Mrs Okafor',
		short: 'Pastor',
		onSite: true,
		where: 'Upstairs, with the church bus.',
		board: '5 am prayers (attendance is taken). No visitors after 9 pm.',
		covered: 'Pastor prayed for your prosperity at your door. Loudly. At 5 am.',
		signer: 'Barrister O. Notice, Esq.',
		pron: 'he'
	},
	colonel: {
		name: 'Col. (rtd) Iliya',
		short: 'the Colonel',
		onSite: true,
		where: 'The bungalow by the gate. He salutes the generator.',
		board: 'Generator 7–10 pm. Park like a soldier.',
		covered: 'The Colonel inspected your door and said "carry on".',
		cautionFull: true,
		signer: 'Barrister O. Notice, Esq.',
		pron: 'he'
	},
	tamuno: {
		name: 'Madam Tamuno',
		short: 'Madam Tamuno',
		onSite: true,
		where: 'The flat with the cleanest windows in D-Line.',
		board: 'Sweep your soot. Soot sweeping is billed.',
		covered: 'Madam Tamuno checked your windows for soot. She found soot.',
		signer: 'Barrister O. Notice, Esq.',
		pron: 'she'
	},
	ukAgent: {
		name: 'Lettings of Your Dreams',
		short: 'the letting agent',
		onSite: false,
		where: 'An office above a chicken shop. Nobody answers the phone.',
		board: 'No pets, no nails, no Blu-Tack.',
		covered: 'The letting agent emailed about an inspection "in due course".',
		signer: 'Lettings of Your Dreams',
		pron: 'they'
	},
	kunle: {
		name: 'Brother Kunle, upstairs (also Nigerian)',
		short: 'Brother Kunle',
		onSite: true,
		where: 'Upstairs. You can hear him praying and you can hear him counting.',
		board: 'Come and help me carry.',
		covered: 'Brother Kunle asked you to help him carry. You helped him carry.',
		signer: 'Brother Kunle (upstairs)',
		pron: 'he'
	},
	complex: {
		name: 'Sunrise Villas of Your Dreams',
		short: 'Sunrise Villas',
		onSite: false,
		where: 'The leasing office, open 10 to 4, closed for lunch from 11.',
		board: 'Rent rises when the pool is repainted.',
		covered: 'The pool is being repainted again. Be afraid.',
		signer: 'Sunrise Villas of Your Dreams',
		pron: 'they'
	}
};

/** pickLandlord(pid, city, key) = LANDLORD_CANDIDATES[city][rank][hash32(`${pid}:${city}:${key}`) % n]: public, so the card shows before you move */
export const LANDLORD_CANDIDATES: Record<City, readonly (readonly string[])[]> = {
	lagos: [[], ['alhaji', 'pastorLL'], ['alhaji', 'pastorLL'], ['chief']],
	abuja: [[], ['colonel', 'pastorLL'], ['colonel', 'chief'], ['chief']],
	ph: [[], ['tamuno', 'pastorLL'], ['tamuno', 'colonel'], ['colonel']],
	london: [[], ['ukAgent'], ['ukAgent'], ['ukAgent']],
	toronto: [[], ['kunle'], ['kunle'], ['kunle']],
	houston: [[], ['complex'], ['complex'], ['complex']]
};

/** `prop:<k>` metric keys the engine may bump (metrics.ts metricKeyOk); counted after the transaction commits */
export const PROP_METRICS = ['buy', 'buyRemote', 'buyRental', 'sell', 'letStart', 'quitReceived', 'quitServed', 'evicted', 'audit', 'sign', 'mummy'] as const;
export type PropMetric = (typeof PROP_METRICS)[number];

// ---------- owning (§2.2-§2.4) ----------

/** what a home is, for the listing weights, the tenant types and the unit labels */
export type PropTier = 'compound' | 'selfcon' | 'flat';

export interface PropertyDef {
	/** "Self-con, Yaba": the feed, the deed and the Keys card */
	name: string;
	/** "Yaba self-con": the weekly FX line ("Your Yaba self-con is up 1.5 % this week in naira") */
	short: string;
	city: NgCity;
	/** the housing key the room system draws when you live there (an existing ABROAD_HOUSING shell) */
	shell: string;
	/** AREAS key: where the pin goes */
	area: string;
	tier: PropTier;
	units: number;
	/** value at index 1.0 and full condition, naira minor: market rent per unit × units × 125 (compound) / 200 (self-con) / 220 (flat) */
	base: number;
	/** expat tenants apply (Lekki, Maitama, Old GRA) */
	expat?: true;
	/** a greyed "in real Lagos" price next to the game price. Owner decision 8: left empty until the owner checks the numbers. */
	real?: string;
}

/**
 * Phase 1: Nigerian homes on existing shells, so the room system needs no change. Base value at index 1.0 = market rent
 * per unit (ABROAD_HOUSING[city][shell].rent) × units × the multiple. Market rent stays the table rent: "prices up, rents flat".
 */
export const PROPERTIES: Record<string, PropertyDef> = {
	// TODO(owner decision 8): fill `real` with checked real-world prices before any of them print
	'lagos.mushin': { name: 'Face-me-I-face-you compound, Mushin', short: 'Mushin compound', city: 'lagos', shell: 'facemeface', area: 'mushin', tier: 'compound', units: 8, base: M(3_000_000) },
	'lagos.yaba': { name: 'Self-con, Yaba', short: 'Yaba self-con', city: 'lagos', shell: 'selfcon', area: 'yaba', tier: 'selfcon', units: 1, base: M(1_600_000) },
	'lagos.lekki': { name: 'Mini flat, Lekki Phase 1', short: 'Lekki mini flat', city: 'lagos', shell: 'miniflat', area: 'lekki', tier: 'flat', units: 1, base: M(6_600_000), expat: true },
	'abuja.kubwa': { name: 'Room block, Kubwa', short: 'Kubwa room block', city: 'abuja', shell: 'kubwa', area: 'kubwa', tier: 'compound', units: 7, base: M(3_500_000) },
	'abuja.wuse': { name: 'Self-con, Wuse', short: 'Wuse self-con', city: 'abuja', shell: 'wuseFlat', area: 'wuse', tier: 'selfcon', units: 1, base: M(2_000_000) },
	'abuja.maitama': { name: 'Flat, Maitama', short: 'Maitama flat', city: 'abuja', shell: 'maitama', area: 'maitama', tier: 'flat', units: 1, base: M(9_900_000), expat: true },
	'ph.dline': { name: 'Room compound, D-Line', short: 'D-Line compound', city: 'ph', shell: 'dline', area: 'dline', tier: 'compound', units: 8, base: M(3_500_000) },
	'ph.gra': { name: 'Self-con, GRA', short: 'GRA self-con', city: 'ph', shell: 'gra', area: 'gra', tier: 'selfcon', units: 1, base: M(1_800_000) },
	'ph.oldGra': { name: 'Flat, Old GRA', short: 'Old GRA flat', city: 'ph', shell: 'oldGra', area: 'oldGra', tier: 'flat', units: 1, base: M(7_040_000), expat: true }
};

export interface AreaDef {
	name: string;
	city: NgCity;
	/** the OSM locality label (geo labels `t`) the pin sits on */
	label?: string;
	/** else this PLACES id in the city (Kubwa has no label: the Abuja home place; GRA: the PH tech hub) */
	place?: string;
}
/** Map anchors for pins (§5.2): the decoded label, else the place, clamped to the slab, jittered by property id. */
export const AREAS: Record<string, AreaDef> = {
	mushin: { name: 'Mushin', city: 'lagos', label: 'Mushin' },
	yaba: { name: 'Yaba', city: 'lagos', label: 'Yaba' },
	lekki: { name: 'Lekki Phase 1', city: 'lagos', label: 'Lekki Phase I' },
	kubwa: { name: 'Kubwa', city: 'abuja', place: 'home' },
	wuse: { name: 'Wuse', city: 'abuja', label: 'Wuse II District' },
	maitama: { name: 'Maitama', city: 'abuja', label: 'Maitama District' },
	dline: { name: 'D-Line', city: 'ph', label: 'Diobu' },
	gra: { name: 'GRA', city: 'ph', place: 'phHub' },
	oldGra: { name: 'Old GRA', city: 'ph', label: 'Old GRA' }
};

export interface QuirkDef {
	/** the badge */
	name: string;
	/** % of listings */
	weight: number;
	/** condition on the listing: [lo, hi], a public hash picks inside it */
	cond: readonly [number, number];
	title: Title;
	/** price adjustment on the listing (never on the value: a sale is at value) */
	adj: number;
	copy: string;
	/** the C of O fee is halved */
	cofoHalf?: true;
	/** comes with sitting tenants: half the units (at least one) at 70 % of market, 6 Saturdays, no notice for 2 */
	sitting?: true;
}
export const QUIRKS: Record<string, QuirkDef> = {
	standard: { name: 'Standard', weight: 40, cond: [85, 95], title: 'deed', adj: 0, copy: 'Deed of Assignment, two signatures, no story. Suspicious.' },
	// −6 %, not the spec's −8 %: the index follows the cyclic FX trend (houses.ts hpi), which climbs about 5.7 % in 26 days and
	// then resets. At −8 % a distress house bought at the reset and sold empty 26 days later made +1 % (sale/cost 1.0101), so
	// the public FX cycle alone paid for the round trip. At −6 % that trip loses 1.1 % (scripts/sim.ts checks, 1b).
	distress: { name: 'Distress sale', weight: 12, cond: [75, 75], title: 'deed', adj: -0.06, copy: "Owner japa'd. Must sell this week." },
	needsWork: { name: 'Needs work', weight: 12, cond: [40, 40], title: 'deed', adj: -0.03, copy: "Needs work. The 'work' is everything." },
	receiptOnly: { name: 'Receipt only', weight: 12, cond: [85, 85], title: 'receipt', adj: -0.07, copy: 'Family land. Fourteen signatories. Receipt only.' },
	newBuild: { name: 'New build', weight: 12, cond: [100, 100], title: 'deed', adj: 0.06, copy: "Smells of cement. 'C of O in view.'", cofoHalf: true },
	sittingTenant: { name: 'Sitting tenant', weight: 12, cond: [80, 80], title: 'deed', adj: -0.06, copy: "Comes with a tenant who 'has an arrangement' with the old owner.", sitting: true }
};

/** "Deed of Assignment", "Certificate of Occupancy", "Receipt" */
export const PROP_TITLES: Record<Title, { name: string; doc: string; short: string }> = {
	receipt: { name: 'Receipt', doc: 'RECEIPT', short: 'Receipt' },
	deed: { name: 'Deed of Assignment', doc: 'DEED OF ASSIGNMENT', short: 'Deed' },
	cofo: { name: 'Certificate of Occupancy', doc: 'CERTIFICATE OF OCCUPANCY', short: 'C of O' }
};

// ---------- letting (§2.5) ----------

export interface TenantTypeDef {
	/** "banker": the applicant line ("Tolu, banker") */
	name: string;
	/** reliability: the chance to pay a Saturday, before mood and rules. Hidden per tenant (± 0.08, a server roll) */
	rel: number;
	/** condition wear when let */
	wear: number;
	/** chance a week to japa at 3 am */
	japa: number;
	/** listing weight by tier */
	where: Partial<Record<PropTier, number>>;
	/** only expat-eligible homes */
	expatOnly?: true;
	rentMult: number;
	/** what you see: the reference and the question */
	signals: readonly [string, string];
	/** filtered by "No travelling people" */
	traveller?: true;
}
/** Reliability comes from income systems (a state salary "when it enters", the NYSC allowance), never from identity. */
export const TENANT_TYPES: Record<string, TenantTypeDef> = {
	corper: { name: 'corper', rel: 0.85, wear: 1.0, japa: 0, where: { compound: 3, selfcon: 2 }, rentMult: 1, signals: ['NYSC allowance plus a side hustle', 'Service ends in 12 weeks'] },
	banker: { name: 'banker', rel: 0.92, wear: 0.8, japa: 0.02, where: { selfcon: 3, flat: 3 }, rentMult: 1, signals: ['Reference: payslip', 'Asks: "Is there light?"'] },
	trader: { name: 'trader', rel: 0.88, wear: 1.3, japa: 0, where: { compound: 3, selfcon: 1 }, rentMult: 1, signals: ['Pays cash, counts it twice', 'Will sell provisions from the window'] },
	civilServant: { name: 'civil servant', rel: 0.8, wear: 0.9, japa: 0, where: { compound: 2, selfcon: 2 }, rentMult: 1, signals: ['State salary, "when it enters"', 'The state owes three months'] },
	techie: { name: 'techie', rel: 0.93, wear: 0.7, japa: 0.06, where: { selfcon: 2, flat: 3 }, rentMult: 1, signals: ['Remote job, paid in dollars', 'IELTS book on the back seat'], traveller: true },
	nurse: { name: 'nurse', rel: 0.9, wear: 0.8, japa: 0.05, where: { compound: 2, selfcon: 2 }, rentMult: 1, signals: ['Night shifts', 'UK nursing exam next month'], traveller: true },
	expat: { name: 'expat', rel: 0.97, wear: 0.6, japa: 0.03, where: { flat: 2 }, expatOnly: true, rentMult: 1.25, signals: ['Company lease', 'Wants 24-hour light'] },
	student: { name: 'student', rel: 0.75, wear: 1.3, japa: 0.01, where: { compound: 3, selfcon: 1 }, rentMult: 1, signals: ['Parents pay', 'Will bring "only one" roommate'] }
};

export interface LandlordRuleDef {
	name: string;
	/** tenant mood a week (negative: they mind) */
	mood: number;
	/** pay probability × (1 + pay) */
	pay?: number;
	/** applicant gap × gap */
	gap?: number;
	/** condition wear × (1 + wear) */
	wear?: number;
	/** these tenant types read the board and leave */
	filters?: readonly string[];
	/** the advance × this */
	advanceMult?: number;
	/** only binds while you live on site */
	onSite?: true;
}
/**
 * Pick up to 3. There are no rules about tribe, religion, gender or marriage, for players or NPCs. The picker says:
 * "Landlords in real Lagos have written worse. Not here." Real-world lists are never printed.
 */
export const LANDLORD_RULES: Record<string, LandlordRuleDef> = {
	noPets: { name: 'No pets', mood: -2, gap: 1.05 },
	gate10: { name: 'Gate closes 10 pm', mood: -4, pay: 0.03 },
	noNoise: { name: 'No noise after 9 pm', mood: -2, wear: -0.2 },
	noTravel: { name: 'No "travelling people"', mood: 0, gap: 1.43, filters: ['techie', 'nurse'] },
	twoYears: { name: 'Two years upfront', mood: 0, gap: 2, advanceMult: 2 },
	greet: { name: 'Greet the landlord every morning', mood: -5, pay: 0.05, onSite: true }
};
export const RULES_LINE = 'Landlords in real Lagos have written worse. Not here.';

/** One mixed pool, not tied to type (no family characters: no Dayo, no Bayo, no landlord names). */
export const TENANT_NAMES: readonly string[] = [
	'Tolu', 'Kelvin', 'Seun', 'Amaka', 'Chidi', 'Musa', 'Aisha', 'Ngozi', 'Ibrahim', 'Funmi', 'Emeka', 'Halima', 'Tunde', 'Blessing', 'Yusuf', 'Chioma',
	'Femi', 'Zainab', 'Ifeanyi', 'Bola', 'Ebere', 'Hauwa', 'Obinna', 'Sade', 'Ini', 'Efosa', 'Nneka', 'Abdul', 'Temi', 'Uche', 'Fatima', 'Segun',
	'Ada', 'Precious', 'Godwin', 'Rukayat', 'Kemi', 'Ikenna', 'Salamatu', 'Damilola', 'Ese', 'Victor', 'Gift', 'Babajide', 'Nkechi', 'Suleiman', 'Ronke', 'Tari'
];

// ---------- the numbers (§2.2-§2.8) ----------

export const PROPERTY = {
	/** caps: 8 homes, 4 per city */
	maxHomes: 8,
	maxPerCity: 4,
	/** buy 7 %: agency 5, lawyer 2. Sell 5 %: agency 3, "omo onile release fee" 2. A round trip costs 12 % */
	buyFee: { agency: 0.05, lawyer: 0.02 },
	sellFee: { agency: 0.03, omoOnile: 0.02 },
	/** remote buy (not here): +5 % "the agent heard your accent"; condition arrives up to 20 points worse than the video */
	remote: { premium: 0.05, condMax: 20 },
	/** buying the place you rent: value at condition 85 × 1.15, then the 7 % fee */
	familyPrice: { cond: 85, mult: 1.15 },
	/** the ink on the deed is still wet: no sale before this, ÷ TIME_SCALE */
	minHoldMs: 3 * DAY_MS,
	/** value × (floor + span × condition / 100); rent × (0.8 + 0.2 × condition / 100) */
	condValue: { floor: 0.85, span: 0.15 },
	condRent: { floor: 0.8, span: 0.2 },
	/** the quick-sale haircut (the sell fee): mark = value × 0.95 − dues − tenants' unused advance */
	quickSale: 0.05,
	/** estate dues, a share of value a week; above 4 weeks owed the estate blocks your gate pass */
	dues: { weekly: 0.0005, blockWeeks: 4, blockVibes: -5, blockMood: -5 },
	/** condition points lost a Saturday */
	decay: { here: 0.25, away: 1, vacant: 1, family: 1.5, mummy: 0.5, letMin: 0.3, letPerWear: 0.1 },
	/** repair to 100: 0.16 % of full-condition value per point (each point adds 0.15 %): a repair never profits on value alone */
	repairPerPoint: 0.0016,
	repairMood: 10,
	/** below this nobody can live there: tenants leave */
	uninhabitable: 20,
	/** perfecting: receipt → deed 5 % of value, 2 days; deed → C of O 3 %, 3 days (halved fee on a new build); ÷ TIME_SCALE */
	title: { deed: { pct: 0.05, ms: 2 * DAY_MS }, cofo: { pct: 0.03, ms: 3 * DAY_MS } },
	/** THIS HOUSE IS NOT FOR SALE, stencilled */
	sign: M(5_000),
	/** Mummy's house: family pressure × 0.9; sending her out +40. Uncle Dayo: −15 when he first moves into a house (once per house), +20 out, +10 when you move in on him */
	mummy: { pressure: 0.9, out: 40 },
	family: { in: -15, out: 20, moveIn: 10 },
	/** every property pressure multiplier together (Mummy, Bayo) stops here */
	pressureFloor: 0.8,
	/** owner's pride: vibes a week in your own house, inside the home cap */
	pride: 2,
	letting: {
		/** applicant gap: 12 h × ASK_GAP × Π rule.gap × (Bayo 1.5) ÷ TIME_SCALE */
		gapMs: 12 * HOUR_MS,
		askGap: { 85: 0.6, 100: 1, 115: 1.6, 130: 2.5 } as Record<Ask, number>,
		asks: [85, 100, 115, 130] as readonly Ask[],
		bayoGap: 1.5,
		maxApplicants: 3,
		expiryMs: 48 * HOUR_MS,
		/** lazy generation: at most this many arrivals a tick */
		perTick: 10,
		/** an applicant's seed is week × seedK + k (the k-th arrival that Lagos week) */
		seedK: 65_536,
		maxRules: 3,
		/** Saturdays upfront and the term, by rank (compound room, self-con, flat) */
		offerWeeks: [0, 2, 4, 8] as readonly number[],
		termWeeks: [0, 8, 12, 16] as readonly number[],
		/** rent per unit never above market × 1.75 */
		rentCap: 1.75,
		/** finishMult = min(1.10, 1 + 0.002 × finishStyle): "Paint it before you let it." */
		finishMax: 1.1,
		finishPer: 0.002,
		moodStart: 60,
		/** the hidden reliability spread: type.rel + (roll − 0.5) × 0.16 */
		relSpread: 0.16,
		onSitePay: 1.05,
		payMin: 0.05,
		payMax: 0.99,
		/** a tenant in arrears pays it all back with pPay × 0.5 a Saturday */
		backShare: 0.5,
		/** sitting tenants (the listing quirk): half the units, at least one, 70 % of market, 6 Saturdays, no notice for 2 */
		sitting: { share: 0.5, rent: 0.7, weeks: 6, noNoticeWeeks: 2 },
		/** your quit notice: the lawyer, 3 days for arrears or holding over, 7 for own use (the unused advance refunded at serving) */
		notice: { fee: M(15_000), arrearsMs: 3 * DAY_MS, ownUseMs: 7 * DAY_MS, otherMood: -5 },
		remind: { chance: 0.3, mood: -2 },
		forgiveMood: 15,
		rises: [0, 5, 10, 20] as readonly number[],
		/** unit rent rounds to ₦100 */
		round: M(100)
	},
	/** Trust Me Estates & Co.: finder fee on each advance, a cut of rent collected, renewal commission */
	agent: { finder: 0.1, collect: 0.1, renewal: 0.1 },
	/**
	 * Uncle Bayo: "transport money" on what he collects (5 % on average; a secret weekly rate in transport ± transportSpan / 2,
	 * because fuel), the hidden skim, cadence × 1.5, no finder fee. The ledger shows only what he sent, so the weekly numbers
	 * mix honest transport with the skim: only an audit separates them (exploits review, finding 4).
	 */
	bayo: { transport: 0.05, transportSpan: 0.06, hMin: 0.2, hSpan: 0.8, skimMax: 0.5, mummyHalf: 0.5, perk: 0.95, perkMax: 2, keepWeeks: 4, revealUp: 0.2, fire: 15 },
	/** Audits, once a week per property per method ÷ TIME_SCALE: call ₦5,000, lawyer ₦50,000, visit free (here, or IJGB for Lagos) */
	audit: { call: M(5_000), lawyer: M(50_000), visit: 0, gapMs: 7 * DAY_MS, callShare: 0.1, callChance: 0.6, weeks: 4 },
	/** a manager change, once a week per property ÷ TIME_SCALE */
	managerGapMs: 7 * DAY_MS,
	/** property events: at most one a week ÷ TIME_SCALE, at most a quarter of the pool */
	eventGapMs: 7 * DAY_MS,
	eventShare: 0.25,
	/** visa part "A house in your name": title ≥ deed held ≥ 7 days ÷ TIME_SCALE; +3, or +5 with a C of O */
	visa: { holdMs: 7 * DAY_MS, deed: 3, cofo: 5 },
	/** the ledger keeps this many Saturdays */
	ledgerWeeks: 8,
	/** a 'sale' or 'leave' notice from a landlord event (buildingSold, "then move"), ÷ TIME_SCALE */
	eventNoticeMs: 7 * DAY_MS
} as const;

/**
 * The price index (§2.2): hpi(city, t) = fxTrend(start of the Lagos day)^β × Π (1 + s_k) over the Lagos weeks since
 * FX_EPOCH. fxTrend is money.ts's FX trend (the cyclic one, never the hourly wobble), so a Nigerian house is about flat in
 * pounds (owner decision 7): +1.3 to +1.5 % a week in naira while the naira weakens, back down when the central bank
 * "defends" it. s_k: a secret, permanent news shock in 12 % of weeks (roll on `hpi:<city>:<week>`), its headline public
 * from Saturday 00:00 of that week. Without a salt (sim, pure tests) there is no news.
 */
export const HPI = {
	beta: { lagos: 0.85, abuja: 0.8, ph: 0.75 } as Record<NgCity, number>,
	newsChance: 0.12
} as const;
/** All fictional. size: the permanent step, ±1-3 %. */
export const HPI_NEWS: Record<NgCity, readonly { text: string; size: number }[]> = {
	lagos: [
		{ text: 'Coastal road "approved" near Lekki', size: 0.03 },
		{ text: 'Flood season', size: -0.02 },
		{ text: 'Third Mainland Bridge closed "for six months"', size: -0.03 },
		{ text: 'The same bridge was commissioned again', size: 0.02 }
	],
	abuja: [
		{ text: 'Revocation letters from the Ministry of Approvals of Your Dreams', size: -0.03 },
		{ text: 'A minister moved to Maitama', size: 0.02 }
	],
	ph: [
		{ text: 'Soot season', size: -0.02 },
		{ text: 'Oil price up', size: 0.03 },
		{ text: 'Another oil major "divested"', size: -0.02 }
	]
};

/**
 * PROPERTY-SPEC §3.6, fixed now so phases 1-2 never need to change: a real player's rent is a transfer through the
 * "Rent Escrow of Your Dreams"; the landlord receives this share of market rent (the rest is a sink). It must stay below
 * what an NPC tenant nets (scripts/property-rules.ts measures that, about 0.73-0.79), so a colluding pair is strictly
 * worse off than letting to an NPC. No milestones, score or awards come from player tenancies.
 */
export const PLAYER_TENANT_SHARE = 0.7;
