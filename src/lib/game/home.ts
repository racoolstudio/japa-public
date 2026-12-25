/**
 * Japa Home catalog (HOME-SPEC §3): 90 items, 16 wall paints, 10 floors, harmony pairs, prices.
 * Types-only imports and a local N(), like avatar.ts, so config.ts can `export * from './home.ts'`
 * without a circular-import TDZ. Every shop id below exists in places.ts (checked by scripts/room-rules.ts).
 */
import type { City, Currency, NgCity } from './types.ts';
import type { Tier } from './avatar.ts';
import type { Layer, Rank } from './homeTypes.ts';

const N = (naira: number) => naira * 100;

export type HomeCat = 'sleep' | 'sit' | 'store' | 'kitchen' | 'power' | 'cooling' | 'fun' | 'decor' | 'wall' | 'rug' | 'light' | 'culture' | 'abroad';
export type SetKey = 'naija' | 'heritage' | 'owambe' | 'minimal' | 'techbro' | 'faith';
export interface HomeNeeds {
	cities?: City[];
	milestone?: string;
	minNetWorthNaira?: number;
	months?: number[];
	jet?: boolean;
}
export interface HomeFx {
	/** energy-cap bonus; only the best placed sleep item counts */
	sleep?: number;
	/** weekly vibes, diminishing */
	vibes?: number;
	/** best of, +0.05 for a second cold item */
	belleSlow?: number;
	/** hygiene slowdown; best per group (cooling | storage | bath) + extras (others, Σ ≤ .05) */
	hs?: number;
	/** Σ over distinct keys, cap .08 */
	pressureSlow?: number;
	cook?: number;
	cookFree?: boolean;
	cookVibes?: number;
	bathe?: number;
	/** share of the winter regen penalty removed */
	heating?: number;
	study?: number;
	creator?: number;
	seats?: number;
	light?: number;
	party?: number;
	net?: boolean;
	noBill?: boolean;
	antiMould?: boolean;
}
export interface HomeItem {
	name: string;
	emoji: string;
	cat: HomeCat;
	tier: Tier;
	/** naira, major units, Lagos price; null = not sold in Nigeria */
	ng: number | null;
	/** pounds, major units; null = not sold abroad */
	ab: number | null;
	abLocal?: Partial<Record<'CAD' | 'USD', number>>;
	/** cells (0.5 m) at r = 0; wall: [length, 0]; window/utility: [0, 0] */
	fp: readonly [number, number];
	/** metres */
	h: number;
	layer?: Layer;
	band?: 'mid' | 'high';
	anchor?: 'hook' | 'sleep' | 'window';
	/** R room, B bedroom, K kitchen, T bath, O outside/corridor, M your corner; '*' any */
	z: string;
	min: Rank;
	/** copies per home, default 2 */
	max?: number;
	shops: readonly string[];
	needs?: HomeNeeds;
	/** watts drawn in Nigeria */
	W?: number;
	/** rechargeable: runs in a blackout */
	self?: true;
	/** power source; fuel = naira a week */
	src?: { W: number; fuel?: number; inverter?: true };
	fx: HomeFx;
	/** replaces fx when p.phase === 'abroad' */
	fxAbroad?: HomeFx;
	style: number;
	set?: SetKey;
	/** hex colours, or 'fabric:ankara' etc. (fabricTexture) */
	tints?: readonly string[];
	starter?: 'ng' | 'abroad';
	/** milestone key | 'jet' | 'roomOfWeek' */
	earned?: string;
	ph: 1 | 2 | 3;
	blurb: string;
}

/** Anything with a price row: items and finishes. */
export type Priced = Pick<HomeItem, 'ng' | 'ab' | 'abLocal'>;

export const NG_CITY_PRICE: Record<NgCity, number> = { lagos: 1, abuja: 1.1, ph: 1.05 };
/** Goods priced in shifts: a warehouse shift is £96, C$130, $120, so the multipliers keep "one shift ≈ one mattress" in every city. */
export const ABROAD_PRICE = { GBP: 1, CAD: 1.5, USD: 1.3 } as const;
export const nice = (x: number) => (x < 20 ? Math.round(x) : x < 100 ? Math.round(x / 5) * 5 : Math.round(x / 10) * 10);
/** Server-side price in minor units of `cur`, or null when not sold in that country. */
export function homePrice(it: Priced, city: City, cur: Currency): number | null {
	// `?? 1` guards an NGN price asked for a city abroad (cannot happen in play)
	if (cur === 'NGN') return it.ng === null ? null : N(Math.round((it.ng * (NG_CITY_PRICE[city as NgCity] ?? 1)) / 500) * 500);
	if (it.ab === null) return null;
	const local = cur === 'GBP' ? it.ab : (it.abLocal?.[cur] ?? nice(it.ab * ABROAD_PRICE[cur]));
	return N(local);
}
export const RESALE: Record<Tier, number> = { free: 0, street: 0.4, premium: 0.5, luxury: 0.6 };
export const HOME = {
	cell: 0.5,
	capByRank: [8, 24, 40, 60],
	capTotal: 150,
	energyCap: 15,
	weeklyVibes: 14,
	belleSlow: 0.35,
	hygieneSlow: 0.6,
	pressureSlow: 0.08,
	cook: 12,
	cookVibes: 3,
	bathe: 15,
	heating: 0.8,
	study: 0.2,
	creator: 0.2,
	dim: [1, 0.8, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1],
	deliveryVibes: { perNaira: 50_000, max: 6, cooldownMs: 2 * 3_600_000 },
	japaSaleCut: 0.9,
	finishRank: [0, 1, 1.6, 2.5],
	minPw: 0.2,
	ops: { maxOps: 40, maxBuys: 12, maxFinish: 3, jsonChars: 4096 }
};
const S = {
	market: ['balogun', 'ojuelegba', 'wuse', 'gwagwalada', 'creekRoad'],
	tech: ['computerVillage', 'wuse', 'phMall'],
	mall: ['palms', 'jabi', 'phMall'],
	lux: ['ekoHotel', 'transcorp', 'phGra'],
	art: ['freedomPark', 'shrine', 'wuse', 'creekRoad'],
	church: ['church', 'christianCentre', 'phChurch'],
	mosque: ['mosque', 'nationalMosque', 'creekRoad'], // PH has no mosque on the map; Creek Road sells them
	hall: ['hall', 'maitama', 'rumuola', 'dagenham', 'mississauga', 'katy'], // every place with the party widget
	abBudget: ['tesco', 'brampton', 'heb'],
	abStore: ['oxford', 'eaton', 'galleria'],
	afroAb: ['peckham', 'brampton', 'alief', 'katy'],
	abFaith: ['church', 'alief'] // Woolwich, Fountain of Increase Parish (Brampton), Alief
} as const;
/** Shop groups by name, for the rules test and the "Sold at" copy. */
export const SHOP_GROUPS: Readonly<Record<keyof typeof S, readonly string[]>> = S;
const sh = (...g: (keyof typeof S)[]) => [...new Set(g.flatMap((k) => S[k]))];
const NG_HOU: City[] = ['lagos', 'abuja', 'ph', 'houston'];
const COLD: City[] = ['london', 'toronto'];
const WOOD = ['#c8a27a', '#7a4e2d', '#3b2a20', '#f3efe4'];
const SOFT = ['#1d2433', '#7c2d12', '#0f766e', '#c9a227', '#6b7280', 'fabric:ankara', 'fabric:adire'];
export const LEGACY_KEYS = ['mattress', 'bed', 'fridge', 'gen', 'solar', 'ac', 'tv', 'sofa', 'rug', 'wardrobe', 'ps5', 'heater', 'shrine'] as const;
export type LegacyKey = (typeof LEGACY_KEYS)[number];

export const HOME_ITEMS = {
	// ---------- sleep ----------
	mat: { name: 'Raffia mat', emoji: '🧺', cat: 'sleep', tier: 'free', ng: null, ab: null, fp: [2, 4], h: 0.03, z: 'RBM', min: 0, max: 1, shops: [], starter: 'ng', fx: {}, style: 0, ph: 1, blurb: 'Mummy packed it. It still smells of home.' },
	mattress: { name: 'Mattress on the floor', emoji: '🛏️', cat: 'sleep', tier: 'street', ng: 25_000, ab: 90, fp: [3, 4], h: 0.2, z: 'RB', min: 1, shops: sh('market', 'abBudget'), fx: { sleep: 5 }, style: 0, ph: 1, blurb: 'Better than the mat. The mat was bad.' },
	foam66: { name: '6-by-6 foam on pallets', emoji: '🛏️', cat: 'sleep', tier: 'street', ng: 60_000, ab: 140, fp: [4, 4], h: 0.35, z: 'RB', min: 1, shops: sh('market', 'mall', 'abBudget'), fx: { sleep: 7 }, style: 1, ph: 2, blurb: 'The pallets were free. The foam was not.' },
	bed: { name: 'Proper bed', emoji: '🛌', cat: 'sleep', tier: 'street', ng: 120_000, ab: 220, fp: [4, 5], h: 0.9, z: 'RB', min: 1, shops: sh('mall', 'market', 'abStore'), tints: WOOD, fx: { sleep: 10 }, style: 2, ph: 1, blurb: 'Orthopaedic, allegedly.' },
	bedOrtho: { name: 'Orthopaedic bed, padded headboard', emoji: '🛌', cat: 'sleep', tier: 'premium', ng: 350_000, ab: 450, fp: [4, 5], h: 1.1, z: 'RB', min: 2, shops: sh('mall', 'abStore'), tints: SOFT, fx: { sleep: 12, vibes: 1 }, style: 4, set: 'minimal', ph: 1, blurb: 'Actually orthopaedic. The receipt says so.' },
	bedKing: { name: 'King bed, tufted headboard', emoji: '👑', cat: 'sleep', tier: 'luxury', ng: 1_200_000, ab: 1_100, fp: [5, 5], h: 1.3, z: 'BR', min: 3, max: 1, shops: sh('lux', 'abStore'), needs: { minNetWorthNaira: 5_000_000 }, tints: SOFT, fx: { sleep: 15, vibes: 2 }, style: 8, set: 'owambe', ph: 1, blurb: 'You need a bigger room for this flex.' },
	net: { name: 'Mosquito net', emoji: '🦟', cat: 'sleep', tier: 'street', ng: 6_000, ab: null, fp: [3, 4], h: 1.9, layer: 'ceiling', anchor: 'sleep', z: 'RBM', min: 0, max: 1, shops: sh('market'), fx: { net: true }, style: 0, ph: 1, blurb: 'The clinic lecture, in fabric form.' },
	// ---------- sit ----------
	plasticChair: { name: 'White plastic chair', emoji: '🪑', cat: 'sit', tier: 'street', ng: 4_500, ab: 15, fp: [1, 1], h: 0.8, z: 'RKO', min: 1, max: 12, shops: sh('market', 'hall', 'abBudget'), tints: ['#f4f4f0', '#dc2626', '#2563eb', '#16a34a'], fx: { seats: 1 }, style: 0, set: 'naija', ph: 1, blurb: 'Stackable. Borrowable. Never returned.' },
	armchair: { name: "Daddy's armchair with lace doily", emoji: '💺', cat: 'sit', tier: 'street', ng: 85_000, ab: 150, fp: [2, 2], h: 0.9, z: 'RB', min: 1, shops: sh('mall', 'abStore'), tints: SOFT, fx: { seats: 1, vibes: 1 }, style: 2, set: 'naija', ph: 1, blurb: 'Nobody else sits there.' },
	nylonSofa: { name: 'Sofa with the nylon still on', emoji: '🛋️', cat: 'sit', tier: 'street', ng: 90_000, ab: null, fp: [5, 2], h: 0.85, z: 'R', min: 1, max: 1, shops: sh('market'), fx: { seats: 3, vibes: 1 }, style: 2, set: 'naija', ph: 1, blurb: 'It squeaks. It will squeak for ten years.' },
	sofa: { name: 'Sofa set', emoji: '🛋️', cat: 'sit', tier: 'premium', ng: 200_000, ab: 350, fp: [5, 2], h: 0.85, z: 'R', min: 1, shops: sh('mall', 'abStore'), tints: SOFT, fx: { seats: 3, vibes: 2 }, style: 3, ph: 1, blurb: 'Visitors now sit on something.' },
	sectional: { name: 'L-shaped sectional', emoji: '🛋️', cat: 'sit', tier: 'premium', ng: 950_000, ab: 900, fp: [6, 4], h: 0.85, z: 'R', min: 3, max: 1, shops: sh('mall', 'abStore'), tints: SOFT, fx: { seats: 5, vibes: 3 }, style: 6, set: 'minimal', ph: 2, blurb: 'L for Lekki.' },
	owambeChairs: { name: 'Owambe chairs with gold covers (pair)', emoji: '✨', cat: 'sit', tier: 'street', ng: 40_000, ab: 45, fp: [2, 1], h: 0.95, z: 'RO', min: 1, max: 6, shops: sh('hall'), fx: { seats: 2, party: 4 }, style: 3, set: 'owambe', ph: 2, blurb: 'Rented from the hall. Never returned.' },
	dining: { name: 'Dining table and four chairs', emoji: '🍽️', cat: 'sit', tier: 'premium', ng: 280_000, ab: 300, fp: [4, 4], h: 0.78, z: 'RK', min: 2, max: 1, shops: sh('mall', 'abStore'), tints: WOOD, fx: { seats: 4, cook: 3 }, style: 3, ph: 1, blurb: 'For Sunday rice. Weekdays, it holds clothes.' },
	beanBag: { name: 'Bean bag', emoji: '🫘', cat: 'sit', tier: 'street', ng: 35_000, ab: 45, fp: [2, 2], h: 0.5, z: 'RB', min: 1, shops: sh('mall', 'abBudget'), tints: SOFT, fx: { seats: 1 }, style: 2, set: 'techbro', ph: 2, blurb: 'Seen in a startup office once.' },
	// ---------- store ----------
	ghanaMustGo: { name: 'Ghana-must-go bag', emoji: '🧳', cat: 'store', tier: 'street', ng: 2_500, ab: 8, fp: [1, 1], h: 0.5, z: '*', min: 0, max: 6, shops: sh('market', 'afroAb'), starter: 'ng', fx: {}, style: 0, set: 'naija', ph: 1, blurb: 'Luggage, wardrobe, emergency exit.' },
	wardrobe: { name: 'Wardrobe', emoji: '🚪', cat: 'store', tier: 'street', ng: 80_000, ab: 120, fp: [3, 1], h: 1.9, z: 'RB', min: 1, shops: sh('market', 'mall', 'abBudget'), tints: WOOD, fx: { hs: 0.15 }, style: 1, ph: 1, blurb: 'Clothes off the chair.' },
	slidingWardrobe: { name: 'Sliding wardrobe with mirror', emoji: '🪞', cat: 'store', tier: 'premium', ng: 280_000, ab: 380, fp: [4, 1], h: 2.1, z: 'RB', min: 2, max: 1, shops: sh('mall', 'abStore'), fx: { hs: 0.2 }, style: 4, set: 'minimal', ph: 1, blurb: 'Outfit checks without leaving the room.' },
	shoeRack: { name: 'Shoe rack by the door', emoji: '👟', cat: 'store', tier: 'street', ng: 15_000, ab: 25, fp: [2, 1], h: 0.6, z: 'RO', min: 1, max: 1, shops: sh('market', 'abBudget'), fx: { hs: 0.03 }, style: 1, ph: 1, blurb: 'Shoes off. Yes, you too.' },
	bookshelf: { name: 'Bookshelf', emoji: '📚', cat: 'store', tier: 'street', ng: 60_000, ab: 70, fp: [2, 1], h: 1.8, z: 'RB', min: 1, shops: sh('mall', 'tech', 'abBudget'), tints: WOOD, fx: { study: 0.05 }, style: 2, set: 'techbro', ph: 1, blurb: 'IELTS books on top, novels for show.' },
	centreTable: { name: 'Glass centre table with lace doily', emoji: '🫖', cat: 'store', tier: 'street', ng: 60_000, ab: 70, fp: [2, 1], h: 0.45, z: 'R', min: 1, max: 1, shops: sh('mall', 'market', 'abStore'), fx: {}, style: 2, set: 'naija', ph: 1, blurb: 'Coasters are mandatory. Visitors are not.' },
	showglass: { name: 'Showglass of plates nobody uses', emoji: '🏺', cat: 'store', tier: 'premium', ng: 240_000, ab: null, fp: [3, 1], h: 1.8, z: 'R', min: 2, max: 1, shops: sh('mall'), fx: { vibes: 1 }, style: 6, set: 'naija', ph: 2, blurb: 'The good plates. For a visitor who never comes.' },
	// ---------- kitchen ----------
	keroStove: { name: 'Kerosene stove', emoji: '🔥', cat: 'kitchen', tier: 'street', ng: 8_000, ab: null, fp: [1, 1], h: 0.3, z: 'KO', min: 1, max: 1, shops: sh('market'), fx: { cook: 3 }, style: -1, set: 'naija', ph: 1, blurb: 'Soot on the ceiling is a feature.' },
	gasCooker: { name: 'Gas cooker and cylinder', emoji: '🍳', cat: 'kitchen', tier: 'street', ng: 120_000, ab: null, fp: [2, 1], h: 0.9, z: 'KO', min: 1, max: 1, shops: sh('market', 'mall'), fx: { cook: 8, cookFree: true }, style: 1, ph: 1, blurb: '"Cook at home" no longer costs energy.' },
	fridge: { name: 'Fridge', emoji: '🧊', cat: 'kitchen', tier: 'street', ng: 180_000, ab: 150, fp: [1, 1], h: 1.7, z: 'RK', min: 1, shops: sh('tech', 'mall', 'abBudget'), W: 150, fx: { belleSlow: 0.25 }, style: 1, ph: 1, blurb: 'Cold water is a human right.' },
	fridgeDouble: { name: 'Double-door fridge', emoji: '🧊', cat: 'kitchen', tier: 'premium', ng: 650_000, ab: 700, fp: [2, 1], h: 1.8, z: 'KR', min: 2, max: 1, shops: sh('mall', 'abStore'), W: 250, fx: { belleSlow: 0.3, vibes: 1 }, style: 3, set: 'minimal', ph: 2, blurb: 'Ice dispenser. You will show everyone.' },
	freezer: { name: 'Chest freezer', emoji: '🥶', cat: 'kitchen', tier: 'street', ng: 280_000, ab: 180, fp: [2, 1], h: 0.9, z: 'RKO', min: 1, max: 1, shops: sh('market', 'mall', 'afroAb'), W: 200, fx: { belleSlow: 0.3, cook: 3 }, style: 0, set: 'naija', ph: 1, blurb: 'Half meat, half pure water for the neighbours.' },
	mortar: { name: 'Mortar and pestle', emoji: '🥣', cat: 'kitchen', tier: 'street', ng: 18_000, ab: 25, fp: [1, 1], h: 0.6, z: 'KRO', min: 1, max: 1, shops: sh('market', 'afroAb'), fx: { cookVibes: 2 }, style: 2, set: 'naija', ph: 2, blurb: 'Pounded yam is cardio.' },
	airFryer: { name: 'Air fryer', emoji: '🍟', cat: 'kitchen', tier: 'street', ng: 95_000, ab: 80, fp: [1, 1], h: 0.35, z: 'KR', min: 1, max: 1, shops: sh('mall', 'abBudget'), W: 1_400, fx: { cook: 3 }, style: 1, set: 'techbro', ph: 2, blurb: 'Plantain without oil. Your mother disapproves.' },
	waterDrum: { name: 'Water drum and jerrycans', emoji: '🛢️', cat: 'kitchen', tier: 'street', ng: 12_000, ab: null, fp: [1, 1], h: 0.9, z: 'OTK', min: 1, max: 2, shops: sh('market'), fx: { bathe: 6 }, style: 0, set: 'naija', ph: 1, blurb: 'For when the tap remembers it is a tap.' },
	bucket: { name: 'Bucket and bowl', emoji: '🪣', cat: 'kitchen', tier: 'free', ng: null, ab: null, fp: [1, 1], h: 0.35, z: 'TOM', min: 0, max: 1, shops: [], starter: 'ng', fx: {}, style: 0, ph: 1, blurb: 'Bucket bath, Lagos edition.' },
	// ---------- power (Nigeria only) ----------
	gen: { name: '"I better pass my neighbour" generator', emoji: '⚡', cat: 'power', tier: 'street', ng: 90_000, ab: null, fp: [1, 1], h: 0.55, z: 'O', min: 1, max: 1, shops: sh('market', 'tech'), src: { W: 900, fuel: 6_000 }, fx: { vibes: 2 }, style: -1, ph: 1, blurb: 'Loud, small, loyal. Carries your fan and fridge. Not the AC.' },
	genBig: { name: 'Soundproof "big boy" generator', emoji: '🏭', cat: 'power', tier: 'luxury', ng: 1_500_000, ab: null, fp: [2, 2], h: 1.2, z: 'O', min: 3, max: 1, shops: sh('tech', 'lux'), needs: { minNetWorthNaira: 3_000_000 }, src: { W: 5_000, fuel: 30_000 }, fx: { vibes: 4 }, style: 2, ph: 2, blurb: 'Carries the AC, the freezer and the street.' },
	inverter: { name: 'Inverter and batteries', emoji: '🔋', cat: 'power', tier: 'premium', ng: 450_000, ab: null, fp: [1, 1], h: 0.6, z: 'RK', min: 1, max: 1, shops: sh('tech'), src: { W: 1_000, inverter: true }, fx: { vibes: 3 }, style: 0, ph: 1, blurb: 'Silent. Charges when NEPA remembers you.' },
	solar: { name: 'Solar & inverter', emoji: '☀️', cat: 'power', tier: 'premium', ng: 850_000, ab: null, fp: [1, 1], h: 0.6, z: 'RKO', min: 1, max: 1, shops: sh('tech'), src: { W: 1_500 }, fx: { vibes: 4 }, style: 2, ph: 1, blurb: 'Silence. Neighbours are suspicious.' },
	prepaidMeter: { name: 'Prepaid meter', emoji: '🧾', cat: 'power', tier: 'street', ng: 75_000, ab: null, fp: [0, 0], h: 0, layer: 'utility', z: 'R', min: 1, max: 1, shops: sh('tech', 'market'), fx: { noBill: true }, style: 0, ph: 1, blurb: 'No more estimated bills for light you never saw.' },
	// ---------- cooling and heating ----------
	fanStanding: { name: 'Standing fan', emoji: '🌀', cat: 'cooling', tier: 'street', ng: 25_000, ab: 30, fp: [1, 1], h: 1.3, z: 'RBKM', min: 0, shops: sh('tech', 'market', 'abBudget'), W: 60, fx: { hs: 0.08, vibes: 1 }, style: 0, ph: 1, blurb: 'Point it at your face. Pray for light.' },
	fanRechargeable: { name: 'Rechargeable fan', emoji: '🌬️', cat: 'cooling', tier: 'street', ng: 30_000, ab: null, fp: [1, 1], h: 0.6, z: 'RBM', min: 0, max: 1, shops: sh('tech', 'market'), self: true, fx: { hs: 0.06 }, style: 0, ph: 1, blurb: 'Works in a blackout. For about four hours.' },
	fanCeiling: { name: 'Ceiling fan', emoji: '💨', cat: 'cooling', tier: 'street', ng: 45_000, ab: 90, fp: [1, 1], h: 0.4, layer: 'ceiling', anchor: 'hook', z: 'RB', min: 1, max: 1, shops: [...sh('market', 'tech'), 'heb', 'galleria'], needs: { cities: NG_HOU }, W: 75, fx: { hs: 0.1, vibes: 1 }, style: 1, ph: 1, blurb: 'Wobbles. Has always wobbled.' },
	ac: { name: 'Air conditioner', emoji: '❄️', cat: 'cooling', tier: 'premium', ng: 260_000, ab: 400, fp: [2, 0], h: 0.3, layer: 'wall', band: 'high', z: 'RB', min: 1, max: 1, shops: [...sh('tech', 'mall'), 'heb', 'galleria'], needs: { cities: NG_HOU }, W: 1_200, fx: { hs: 0.3, vibes: 2 }, style: 2, ph: 1, blurb: 'Works when there is light. See generator.' },
	heater: { name: 'Water heater', emoji: '🚿', cat: 'cooling', tier: 'street', ng: 70_000, ab: null, fp: [1, 0], h: 0.6, layer: 'wall', band: 'high', z: 'T', min: 1, max: 1, shops: sh('market', 'mall'), W: 1_500, fx: { bathe: 10, hs: 0.2 }, style: 1, ph: 1, blurb: 'Hot bath in Lagos. Decadent.' },
	spaceHeater: { name: 'Space heater', emoji: '♨️', cat: 'cooling', tier: 'street', ng: null, ab: 45, fp: [1, 1], h: 0.5, z: 'RBM', min: 0, max: 1, shops: sh('abBudget'), needs: { cities: COLD }, fx: { heating: 0.5 }, style: 0, ph: 1, blurb: 'Your shins are warm. The rest of you is in Canada.' },
	oilRadiator: { name: 'Oil-filled radiator', emoji: '🌡️', cat: 'cooling', tier: 'street', ng: null, ab: 90, fp: [1, 1], h: 0.65, z: 'RB', min: 1, max: 1, shops: sh('abBudget', 'abStore'), needs: { cities: COLD }, fx: { heating: 0.6, vibes: 1 }, style: 1, ph: 1, blurb: "Slow, silent, and better than the landlord's." },
	// ---------- entertainment and work ----------
	tvSmall: { name: 'Small TV on a stool', emoji: '📺', cat: 'fun', tier: 'street', ng: 45_000, ab: null, fp: [1, 1], h: 0.9, z: 'RB', min: 1, max: 1, shops: sh('tech', 'market'), W: 60, fx: { vibes: 1 }, style: 0, set: 'naija', ph: 2, blurb: 'Fourteen inches of national-team heartbreak.' },
	tv: { name: 'Flat screen TV', emoji: '📺', cat: 'fun', tier: 'street', ng: 150_000, ab: 250, fp: [3, 1], h: 1.1, z: 'RB', min: 1, max: 1, shops: sh('tech', 'mall', 'abBudget'), W: 100, fx: { vibes: 3 }, style: 2, ph: 1, blurb: "Satellite TV not included. Streaming from a cousin's login." },
	tvWall: { name: '65-inch wall TV', emoji: '🖥️', cat: 'fun', tier: 'premium', ng: 1_100_000, ab: 900, abLocal: { CAD: 1_300, USD: 1_000 }, fp: [3, 0], h: 0.9, layer: 'wall', z: 'R', min: 2, max: 1, shops: sh('tech', 'mall', 'abStore'), W: 250, fx: { vibes: 5 }, style: 4, set: 'minimal', ph: 2, blurb: 'Bigger than your first room.' },
	ps5: { name: 'PS5', emoji: '🎮', cat: 'fun', tier: 'premium', ng: 650_000, ab: 480, abLocal: { CAD: 650, USD: 500 }, fp: [1, 1], h: 0.4, z: 'RB', min: 1, max: 1, shops: sh('tech', 'abStore'), W: 200, fx: { vibes: 5 }, style: 1, set: 'techbro', ph: 1, blurb: 'FIFA with the boys. Your Saturdays are gone.' },
	speaker: { name: 'Party speaker with LED', emoji: '🔊', cat: 'fun', tier: 'street', ng: 60_000, ab: 80, fp: [1, 1], h: 0.9, z: 'RO', min: 1, max: 2, shops: sh('tech', 'market', 'hall', 'abBudget'), W: 80, fx: { vibes: 2, party: 2 }, style: 1, ph: 1, blurb: 'The neighbours now know your playlist.' },
	desk: { name: 'Work desk and chair', emoji: '🖥️', cat: 'fun', tier: 'street', ng: 120_000, ab: 160, fp: [3, 2], h: 0.75, z: 'RB', min: 1, max: 1, shops: sh('tech', 'mall', 'abBudget'), fx: { seats: 1, study: 0.1 }, style: 2, set: 'techbro', ph: 1, blurb: 'IELTS prep goes 10 % faster here.' },
	ringLight: { name: 'Ring light and tripod', emoji: '💡', cat: 'fun', tier: 'street', ng: 35_000, ab: 40, fp: [1, 1], h: 1.6, z: 'RBM', min: 0, max: 1, shops: sh('tech', 'abBudget'), W: 30, fx: { creator: 0.15, light: 1 }, style: 1, set: 'techbro', ph: 1, blurb: 'Skits look 15 % more viral.' },
	ayo: { name: 'Ayo board', emoji: '🎲', cat: 'fun', tier: 'street', ng: 15_000, ab: 20, fp: [1, 1], h: 0.45, z: 'RO', min: 1, max: 1, shops: sh('market', 'art', 'afroAb'), fx: { vibes: 1 }, style: 3, set: 'heritage', ph: 2, blurb: 'Grandpa still wins.' },
	talkingDrum: { name: 'Talking drum', emoji: '🪘', cat: 'fun', tier: 'street', ng: 30_000, ab: 45, fp: [1, 1], h: 0.7, z: 'R', min: 1, max: 1, shops: sh('art', 'afroAb'), fx: { vibes: 1 }, style: 3, set: 'heritage', ph: 2, blurb: 'It says your name. Rudely.' },
	// ---------- decor ----------
	plant: { name: 'Snake plant', emoji: '🪴', cat: 'decor', tier: 'street', ng: 12_000, ab: 18, fp: [1, 1], h: 0.8, z: '*', min: 0, max: 6, shops: sh('market', 'mall', 'abBudget'), fx: { vibes: 1 }, style: 3, ph: 1, blurb: 'Impossible to kill. You will try.' },
	mirror: { name: 'Full-length mirror', emoji: '🪞', cat: 'decor', tier: 'street', ng: 25_000, ab: 40, fp: [1, 1], h: 1.6, z: 'RBM', min: 0, max: 2, shops: sh('market', 'abBudget'), fx: { hs: 0.02 }, style: 2, ph: 1, blurb: 'Outfit check before the danfo.' },
	curtains: { name: 'Ankara curtains', emoji: '🪟', cat: 'decor', tier: 'street', ng: 18_000, ab: 25, fp: [0, 0], h: 0, layer: 'window', anchor: 'window', z: 'RBK', min: 1, max: 6, shops: sh('market', 'afroAb'), tints: ['fabric:ankara', 'fabric:adire', 'fabric:asooke', '#c9a227'], fx: {}, style: 3, set: 'heritage', ph: 1, blurb: 'Sized to the window by the tailor. Mostly.' },
	plasticFlowers: { name: 'Plastic flowers in a vase', emoji: '💐', cat: 'decor', tier: 'street', ng: 6_000, ab: null, fp: [1, 1], h: 0.5, z: 'RK', min: 1, max: 2, shops: sh('market'), fx: {}, style: 2, set: 'naija', ph: 2, blurb: 'Dusted every Christmas.' },
	// ---------- wall ----------
	shrine: { name: 'Family photo wall', emoji: '🖼️', cat: 'wall', tier: 'street', ng: 30_000, ab: 40, fp: [3, 0], h: 0.6, layer: 'wall', z: 'RB', min: 1, max: 1, shops: sh('market', 'afroAb'), fx: { vibes: 2, pressureSlow: 0.03 }, style: 2, set: 'naija', ph: 1, blurb: 'Mummy, Daddy, the uncle in Canada.' },
	calendar: { name: "Councillor's 2026 calendar", emoji: '📅', cat: 'wall', tier: 'street', ng: 1_000, ab: 2, fp: [1, 0], h: 0.5, layer: 'wall', z: 'RBK', min: 1, max: 2, shops: sh('market', 'afroAb'), fx: {}, style: 1, set: 'naija', ph: 1, blurb: 'His face is on every month.' },
	wallClock: { name: "Wall clock with the pastor's face", emoji: '🕰️', cat: 'wall', tier: 'street', ng: 8_000, ab: null, fp: [1, 0], h: 0.35, layer: 'wall', band: 'high', z: 'RK', min: 1, max: 1, shops: sh('church', 'market'), fx: {}, style: 1, set: 'faith', ph: 1, blurb: 'Shows the real time in your city. He watches.' },
	adire: { name: 'Adire wall hanging', emoji: '🟦', cat: 'wall', tier: 'street', ng: 45_000, ab: 60, fp: [2, 0], h: 1.0, layer: 'wall', z: 'RB', min: 1, shops: sh('art', 'afroAb'), fx: { vibes: 1 }, style: 4, set: 'heritage', ph: 1, blurb: 'Abeokuta indigo.' },
	painting: { name: 'Lagos street painting', emoji: '🎨', cat: 'wall', tier: 'premium', ng: 120_000, ab: 150, fp: [2, 0], h: 0.8, layer: 'wall', z: 'RB', min: 1, shops: sh('art', 'abStore'), fx: { vibes: 1 }, style: 6, set: 'heritage', ph: 1, blurb: 'Danfos, umbrellas, one okada going against traffic.' },
	lastSupper: { name: '"The Last Supper" print', emoji: '🍞', cat: 'wall', tier: 'street', ng: 7_000, ab: null, fp: [2, 0], h: 0.6, layer: 'wall', z: 'RK', min: 1, max: 1, shops: sh('church', 'market'), fx: {}, style: 1, set: 'faith', ph: 2, blurb: 'Every Nigerian dining room, by law.' },
	flag: { name: 'Nigerian flag', emoji: '🇳🇬', cat: 'wall', tier: 'street', ng: 5_000, ab: 8, fp: [2, 0], h: 0.6, layer: 'wall', z: 'RBM', min: 0, max: 1, shops: sh('market', 'afroAb'), fx: {}, fxAbroad: { vibes: 1, pressureSlow: 0.03 }, style: 1, ph: 1, blurb: 'Abroad, it means more.' },
	afrobeatPoster: { name: 'Afrobeat legend poster', emoji: '🎷', cat: 'wall', tier: 'street', ng: 6_000, ab: 10, fp: [2, 0], h: 0.8, layer: 'wall', z: 'RBM', min: 0, max: 1, shops: sh('art', 'market', 'afroAb'), fx: { vibes: 1 }, style: 2, set: 'heritage', ph: 1, blurb: 'A sax silhouette. Everybody knows who.' },
	mask: { name: 'Carved wooden mask', emoji: '🎭', cat: 'wall', tier: 'premium', ng: 60_000, ab: 80, fp: [1, 0], h: 0.5, layer: 'wall', z: 'R', min: 1, shops: sh('art', 'afroAb'), fx: {}, style: 4, set: 'heritage', ph: 2, blurb: 'Visitors ask if it is "spiritual". It is from Lekki market.' },
	// ---------- rugs ----------
	rug: { name: 'Centre rug', emoji: '🧶', cat: 'rug', tier: 'street', ng: 45_000, ab: 60, fp: [4, 3], h: 0.01, layer: 'rug', z: 'RB', min: 1, shops: sh('market', 'mall', 'abBudget'), tints: SOFT, fx: { vibes: 1 }, style: 2, ph: 1, blurb: 'Shoes off. Yes, you too.' },
	rugAnkara: { name: 'Ankara rug', emoji: '🟧', cat: 'rug', tier: 'street', ng: 90_000, ab: 95, fp: [4, 3], h: 0.01, layer: 'rug', z: 'RB', min: 1, shops: sh('market', 'afroAb'), fx: { vibes: 1 }, style: 4, set: 'heritage', ph: 1, blurb: "Matches your aunty's gele." },
	rugPersian: { name: 'Persian-style rug', emoji: '🟥', cat: 'rug', tier: 'premium', ng: 350_000, ab: 300, fp: [6, 4], h: 0.01, layer: 'rug', z: 'R', min: 2, max: 1, shops: sh('mall', 'lux', 'abStore'), fx: { vibes: 1 }, style: 6, set: 'owambe', ph: 2, blurb: 'From Dubai, via a cousin.' },
	prayerMat: { name: 'Prayer mat', emoji: '🕌', cat: 'rug', tier: 'street', ng: 8_000, ab: 12, fp: [2, 3], h: 0.01, layer: 'rug', z: 'RBM', min: 0, max: 1, shops: sh('mosque', 'market', 'afroAb'), fx: { pressureSlow: 0.03 }, style: 1, set: 'faith', ph: 1, blurb: 'Faces east. The compass app agrees.' },
	// ---------- lighting ----------
	lampRechargeable: { name: 'Rechargeable lamp', emoji: '🏮', cat: 'light', tier: 'street', ng: 7_000, ab: null, fp: [1, 1], h: 0.3, z: '*', min: 0, max: 2, shops: sh('market', 'tech'), self: true, fx: { light: 1 }, style: 1, ph: 1, blurb: 'Glows when NEPA takes light.' },
	floorLamp: { name: 'Floor lamp', emoji: '💡', cat: 'light', tier: 'street', ng: 40_000, ab: 45, fp: [1, 1], h: 1.6, z: 'RB', min: 1, max: 2, shops: sh('mall', 'abBudget'), W: 40, fx: { light: 2 }, style: 2, set: 'minimal', ph: 1, blurb: 'Mood lighting. The mood is "bills".' },
	fairyLights: { name: 'Owambe fairy lights', emoji: '✨', cat: 'light', tier: 'street', ng: 12_000, ab: 15, fp: [3, 0], h: 0.1, layer: 'wall', band: 'high', z: 'RB', min: 1, max: 2, shops: sh('mall', 'hall', 'abBudget'), W: 20, fx: { light: 1, vibes: 1 }, style: 3, set: 'owambe', ph: 1, blurb: 'Christmas is a state of mind.' },
	chandelier: { name: 'Crystal chandelier', emoji: '💎', cat: 'light', tier: 'luxury', ng: 1_500_000, ab: 800, fp: [2, 2], h: 0.7, layer: 'ceiling', anchor: 'hook', z: 'R', min: 3, max: 1, shops: sh('lux', 'abStore'), needs: { minNetWorthNaira: 10_000_000 }, W: 300, fx: { light: 3, vibes: 2 }, style: 10, set: 'owambe', ph: 1, blurb: 'Your visitors will look up. That is the point.' },
	ledStrip: { name: 'LED strip lights', emoji: '🌈', cat: 'light', tier: 'street', ng: 15_000, ab: 15, fp: [3, 0], h: 0.05, layer: 'wall', band: 'high', z: 'RB', min: 1, max: 2, shops: sh('tech', 'abBudget'), W: 20, tints: ['#a855f7', '#22d3ee', '#ef4444', '#22c55e'], fx: { light: 1 }, style: 3, set: 'techbro', ph: 2, blurb: 'Purple. Always purple.' },
	// ---------- culture and earned ----------
	bibleStool: { name: 'Bible on the stool', emoji: '📖', cat: 'culture', tier: 'street', ng: 6_000, ab: 12, fp: [1, 1], h: 0.45, z: 'RBM', min: 0, max: 1, shops: sh('church', 'market', 'abFaith'), fx: { vibes: 1, pressureSlow: 0.03 }, style: 2, set: 'faith', ph: 1, blurb: 'Open to Psalm 91.' },
	quranRehal: { name: "Qur'an on a rehal", emoji: '📗', cat: 'culture', tier: 'street', ng: 10_000, ab: 15, fp: [1, 1], h: 0.35, z: 'RBM', min: 0, max: 1, shops: sh('mosque', 'afroAb'), fx: { vibes: 1, pressureSlow: 0.03 }, style: 2, set: 'faith', ph: 1, blurb: 'Carved stand from the market by the mosque.' },
	gradPhoto: { name: 'Framed degree', emoji: '🎓', cat: 'culture', tier: 'free', ng: null, ab: null, fp: [1, 0], h: 0.5, layer: 'wall', z: 'RB', min: 1, max: 1, shops: [], earned: 'degree', fx: { vibes: 1 }, style: 3, ph: 1, blurb: 'Your department and your class, in gold letters.' },
	visaFrame: { name: 'The visa page, framed', emoji: '🛂', cat: 'culture', tier: 'free', ng: null, ab: null, fp: [1, 0], h: 0.4, layer: 'wall', z: 'RB', min: 1, max: 1, shops: [], earned: 'visa', fx: { vibes: 1 }, style: 4, ph: 2, blurb: 'Photocopy. The original is in the safe.' },
	weddingPortrait: { name: 'Wedding portrait', emoji: '💍', cat: 'culture', tier: 'free', ng: null, ab: null, fp: [2, 0], h: 0.8, layer: 'wall', z: 'RB', min: 1, max: 1, shops: [], earned: 'married', fx: { vibes: 2 }, style: 3, ph: 2, blurb: 'Both of you, rendered on the big day.' },
	govPortrait: { name: 'Official governor portrait', emoji: '🏛️', cat: 'culture', tier: 'free', ng: null, ab: null, fp: [2, 0], h: 0.9, layer: 'wall', z: 'R', min: 1, max: 1, shops: [], earned: 'governor', fx: { vibes: 2 }, style: 5, ph: 2, blurb: 'Hung in every office. Including yours.' },
	jetModel: { name: 'Model of your jet', emoji: '🛩️', cat: 'culture', tier: 'free', ng: null, ab: null, fp: [1, 1], h: 0.5, z: 'R', min: 1, max: 1, shops: [], earned: 'jet', fx: {}, style: 8, ph: 2, blurb: 'Scale 1:72. The real one is in the hangar.' },
	roomPlaque: { name: 'Interior Odogwu plaque', emoji: '🏆', cat: 'culture', tier: 'free', ng: null, ab: null, fp: [1, 0], h: 0.4, layer: 'wall', z: 'RB', min: 0, max: 1, shops: [], earned: 'roomOfWeek', fx: {}, style: 4, ph: 2, blurb: 'Room of the Week. Engraved.' },
	// ---------- abroad (diaspora) ----------
	airbed: { name: 'Air mattress', emoji: '🫧', cat: 'abroad', tier: 'street', ng: null, ab: 25, fp: [2, 4], h: 0.25, z: 'RBM', min: 0, max: 1, shops: sh('abBudget'), fx: { sleep: 3 }, style: 0, ph: 1, blurb: 'Flat by morning. Every morning.' },
	foodBox: { name: 'Suitcase of foodstuff', emoji: '🧳', cat: 'abroad', tier: 'free', ng: null, ab: null, fp: [2, 1], h: 0.4, z: '*', min: 0, max: 1, shops: [], starter: 'abroad', fx: { cook: 4 }, style: 0, set: 'naija', ph: 1, blurb: 'Garri, crayfish, and a dried fish that cleared customs by prayer.' },
	flatpackBed: { name: 'Flat-pack bed', emoji: '🔩', cat: 'abroad', tier: 'street', ng: null, ab: 149, fp: [4, 5], h: 0.8, z: 'RB', min: 1, shops: sh('abBudget'), fx: { sleep: 9 }, style: 2, set: 'minimal', ph: 2, blurb: 'Forty screws. Thirty-nine used.' },
	wfhDesk: { name: 'Dual-monitor work-from-home setup', emoji: '🧑‍💻', cat: 'abroad', tier: 'premium', ng: null, ab: 450, fp: [3, 2], h: 0.75, z: 'RB', min: 1, max: 1, shops: sh('abStore'), fx: { seats: 1, study: 0.12, vibes: 1 }, style: 3, set: 'techbro', ph: 2, blurb: 'Camera on, trousers optional.' },
	clothesHorse: { name: 'Clothes horse', emoji: '🧺', cat: 'abroad', tier: 'street', ng: null, ab: 20, fp: [2, 1], h: 1.2, z: 'RB', min: 1, max: 1, shops: sh('abBudget'), needs: { cities: COLD }, fx: { hs: 0.05 }, style: -1, ph: 2, blurb: 'Everything dries indoors. Slowly.' },
	dehumidifier: { name: 'Dehumidifier', emoji: '💧', cat: 'abroad', tier: 'street', ng: null, ab: 110, fp: [1, 1], h: 0.6, z: 'RB', min: 1, max: 1, shops: sh('abBudget'), needs: { cities: ['london'] }, fx: { antiMould: true }, style: 0, ph: 2, blurb: 'Two litres of your wall, every day.' },
	blinds: { name: 'Blackout blinds', emoji: '🌑', cat: 'abroad', tier: 'street', ng: null, ab: 35, fp: [0, 0], h: 0, layer: 'window', anchor: 'window', z: 'RB', min: 1, max: 6, shops: sh('abBudget'), fx: {}, style: 1, set: 'minimal', ph: 2, blurb: 'Summer sunrise at 4:43 am, cancelled.' },
	prFrame: { name: 'PR card, framed', emoji: '🪪', cat: 'abroad', tier: 'free', ng: null, ab: null, fp: [1, 0], h: 0.3, layer: 'wall', z: 'RB', min: 1, max: 1, shops: [], earned: 'pr', fx: { vibes: 1 }, style: 3, ph: 2, blurb: 'You can stop checking the expiry at 2 am.' }
} satisfies Record<string, HomeItem>;
export type HomeKey = keyof typeof HOME_ITEMS;

/** The catalog as a plain record, for lookups by an untrusted string key (use `itemOf`). */
export const HOME_CATALOG: Readonly<Record<string, HomeItem>> = HOME_ITEMS;
/** Own-property lookup: '__proto__' and 'constructor' never resolve. */
export const itemOf = (key: string | undefined): HomeItem | undefined => (key && Object.hasOwn(HOME_CATALOG, key) ? HOME_CATALOG[key] : undefined);
/** Layer with the default filled in. */
export const layerOf = (it: HomeItem): Layer => it.layer ?? 'floor';

// ---------- wall paints and floors (§3.3) ----------

export interface HomeFinish extends Priced {
	name: string;
	/** base colour */
	color: string;
	tier: Tier;
	shops: readonly string[];
	style: number;
	set?: SetKey;
	needs?: HomeNeeds;
}
export interface WallPaint extends HomeFinish {
	/** wallpaper or stripes: only as a feature wall */
	feature?: true;
	/** painter for patterned walls; plain paint has none */
	pattern?: 'greenWhite' | 'fabric' | 'damask' | 'herringbone';
	/** fabricTexture key for pattern 'fabric' */
	fabric?: 'ankara' | 'adire' | 'asooke';
	/** gloss dado on the lower part of the wall */
	dado?: { color: string; h: number };
	/** −2 Style with no light item */
	darkPenalty?: true;
}
export interface FloorFinish extends HomeFinish {
	pattern: 'cement' | 'linoleum' | 'ceramic' | 'terrazzo' | 'porcelain' | 'parquet' | 'marble' | 'carpet' | 'laminate' | 'herringbone';
}

export const WALL_PAINTS = {
	distemper: { name: 'Landlord white (distemper)', color: '#efece4', ng: 0, ab: null, tier: 'free', shops: [], style: 0 },
	magnolia: { name: 'Landlord magnolia', color: '#efe4cf', ng: null, ab: 0, tier: 'free', shops: [], style: 0 },
	cream: { name: 'Cream emulsion', color: '#f3e9d2', ng: 15_000, ab: 30, tier: 'street', shops: sh('market', 'abBudget'), style: 1 },
	skyBlue: { name: 'Sky blue', color: '#a9d4f0', ng: 15_000, ab: 30, tier: 'street', shops: sh('market', 'abBudget'), style: 1 },
	lagosLime: { name: 'Lagos lime', color: '#c6e27f', ng: 15_000, ab: null, tier: 'street', shops: sh('market'), style: 1, set: 'naija' },
	peach: { name: 'Owambe peach', color: '#f6c7a6', ng: 20_000, ab: 35, tier: 'street', shops: sh('market', 'abBudget'), style: 2, set: 'owambe' },
	hospital: { name: 'Hospital green with gloss dado', color: '#e3efe0', dado: { color: '#3f7d5a', h: 0.4 }, ng: 18_000, ab: null, tier: 'street', shops: sh('market'), style: 2, set: 'naija' },
	terracotta: { name: 'Terracotta', color: '#c4664a', ng: 30_000, ab: 45, tier: 'premium', shops: sh('market', 'mall', 'abStore'), style: 3, set: 'heritage' },
	sage: { name: 'Sage', color: '#a7b79a', ng: 30_000, ab: 45, tier: 'premium', shops: sh('mall', 'abStore'), style: 3, set: 'minimal' },
	navy: { name: 'Midnight navy', color: '#23324d', ng: 30_000, ab: 45, tier: 'premium', shops: sh('mall', 'abStore'), style: 3, set: 'minimal', darkPenalty: true },
	greenWhite: { name: 'Green-white-green (feature wall)', color: '#008751', pattern: 'greenWhite', feature: true, ng: 25_000, ab: 40, tier: 'street', shops: sh('market', 'afroAb'), style: 3, set: 'naija' },
	ankaraPaper: { name: 'Ankara wallpaper (feature)', color: '#e0782b', pattern: 'fabric', fabric: 'ankara', feature: true, ng: 60_000, ab: 80, tier: 'premium', shops: sh('market', 'afroAb'), style: 5, set: 'heritage' },
	adirePaper: { name: 'Adire indigo wallpaper (feature)', color: '#2f4b8a', pattern: 'fabric', fabric: 'adire', feature: true, ng: 60_000, ab: 80, tier: 'premium', shops: sh('art', 'afroAb'), style: 5, set: 'heritage' },
	asookePaper: { name: 'Aso-oke stripe wallpaper (feature)', color: '#7c2d12', pattern: 'fabric', fabric: 'asooke', feature: true, ng: 70_000, ab: 90, tier: 'premium', shops: sh('market', 'afroAb'), style: 5, set: 'owambe' },
	goldDamask: { name: 'Gold damask wallpaper (feature)', color: '#c9a227', pattern: 'damask', feature: true, ng: 250_000, ab: 220, tier: 'luxury', shops: sh('lux', 'abStore'), needs: { minNetWorthNaira: 5_000_000 }, style: 7, set: 'owambe' },
	// abroad ranks 1–3 only: ng is null and rank 0 cannot paint
	peelStick: { name: 'Peel-and-stick wallpaper (feature)', color: '#d8cfc0', pattern: 'herringbone', feature: true, ng: null, ab: 60, tier: 'street', shops: sh('abBudget'), style: 3, set: 'minimal' }
} satisfies Record<string, WallPaint>;

export const FLOORS = {
	cement: { name: 'Bare cement screed', color: '#9a968e', pattern: 'cement', ng: 0, ab: null, tier: 'free', shops: [], style: -2 },
	linoleum: { name: 'Linoleum ("rubber carpet")', color: '#8a6d4b', pattern: 'linoleum', ng: 15_000, ab: null, tier: 'street', shops: sh('market'), style: 1, set: 'naija' },
	ceramic: { name: 'White ceramic tiles', color: '#eeede8', pattern: 'ceramic', ng: 80_000, ab: 200, tier: 'street', shops: sh('market', 'mall', 'abBudget'), style: 2 },
	terrazzo: { name: 'Terrazzo', color: '#d6cfc2', pattern: 'terrazzo', ng: 120_000, ab: null, tier: 'premium', shops: sh('market'), style: 4, set: 'heritage' },
	porcelain: { name: 'Grey porcelain 60×60', color: '#a3a6a8', pattern: 'porcelain', ng: 160_000, ab: 320, tier: 'premium', shops: sh('mall', 'abStore'), style: 4, set: 'minimal' },
	parquet: { name: 'Wood parquet', color: '#a0683a', pattern: 'parquet', ng: 220_000, ab: 400, tier: 'premium', shops: sh('mall', 'abStore'), style: 5 },
	marble: { name: 'Marble', color: '#ece8e1', pattern: 'marble', ng: 900_000, ab: 900, tier: 'luxury', shops: sh('lux', 'abStore'), needs: { minNetWorthNaira: 10_000_000 }, style: 7, set: 'owambe' },
	carpetBeige: { name: 'Landlord beige carpet', color: '#cbb894', pattern: 'carpet', ng: null, ab: 0, tier: 'free', shops: [], style: 0 },
	laminate: { name: 'Oak laminate', color: '#b98d5c', pattern: 'laminate', ng: 180_000, ab: 260, tier: 'street', shops: sh('mall', 'abBudget'), style: 3, set: 'minimal' },
	herringbone: { name: 'Herringbone vinyl', color: '#8a6a4a', pattern: 'herringbone', ng: null, ab: 340, tier: 'premium', shops: sh('abStore'), style: 5, set: 'minimal' }
} satisfies Record<string, FloorFinish>;

export const PAINT_CATALOG: Readonly<Record<string, WallPaint>> = WALL_PAINTS;
export const FLOOR_CATALOG: Readonly<Record<string, FloorFinish>> = FLOORS;
export const paintOf = (key: string | undefined): WallPaint | undefined => (key && Object.hasOwn(PAINT_CATALOG, key) ? PAINT_CATALOG[key] : undefined);
export const floorOf = (key: string | undefined): FloorFinish | undefined => (key && Object.hasOwn(FLOOR_CATALOG, key) ? FLOOR_CATALOG[key] : undefined);

/** base × HOME.finishRank[rank]; NGN rounds to ₦500, abroad to nice(). null = not sold in this country. */
export function finishPrice(f: HomeFinish, city: City, cur: Currency, rank: Rank): number | null {
	const base = homePrice(f, city, cur);
	if (base === null || base === 0) return base;
	const major = (base / 100) * HOME.finishRank[rank];
	return N(cur === 'NGN' ? Math.round(major / 500) * 500 : nice(major));
}

/** Paint (or feature wall) plus floor pairs (§3.3). */
export const HARMONY: readonly { name: string; paints: readonly string[]; floors: readonly string[]; style: number }[] = [
	{ name: 'Old Lagos', paints: ['peach'], floors: ['terrazzo'], style: 2 },
	{ name: 'Quiet money', paints: ['sage', 'navy'], floors: ['parquet'], style: 2 },
	{ name: 'Owambe', paints: ['goldDamask'], floors: ['marble'], style: 3 },
	{ name: 'Naija proud', paints: ['greenWhite'], floors: ['ceramic'], style: 2 },
	{ name: 'Afro modern', paints: ['ankaraPaper', 'adirePaper'], floors: ['parquet'], style: 2 },
	{ name: 'General hospital chic', paints: ['hospital'], floors: ['terrazzo'], style: 1 },
	{ name: 'Gold walls, nylon floor. Choose a lane.', paints: ['goldDamask'], floors: ['linoleum'], style: -3 }
];

export const SET_NAMES: Record<SetKey, string> = { naija: 'Naija', heritage: 'Heritage', owambe: 'Owambe', minimal: 'Minimal', techbro: 'Tech bro', faith: 'Faith' };
