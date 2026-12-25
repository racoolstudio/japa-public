/**
 * Avatars: a Bitmoji-style 3D character built from primitives with cel shading.
 * Face (shape, eyes, brows, mouth, beard), a dozen Nigerian hairstyles, and a wardrobe of
 * tops, bottoms, shoes, hats, glasses and jewellery, each with a price and a tier. Clothes can
 * be cut from Ankara, Adire or Aso-oke. The same figure is used on the map, in the trailer,
 * on profiles, in the look editor and (rendered small) as portraits.
 * Winter abroad: the coat goes on if you own one; otherwise the figure shivers.
 */
import type * as THREE_NS from 'three';
import { fabricTexture, gradientMap, shade, type Three } from './toon.ts';

export type Body = 'm' | 'f';
export type FaceShape = 'round' | 'oval' | 'square';
export type Eyes = 'round' | 'almond' | 'sleepy';
export type Brows = 'soft' | 'bold' | 'arched';
export type Mouth = 'smile' | 'grin' | 'smirk' | 'neutral';
export type Beard = 'none' | 'stubble' | 'goatee' | 'full' | 'moustache';
export type HairKey = 'bald' | 'lowcut' | 'fade' | 'waves' | 'afro' | 'puff' | 'curls' | 'locs' | 'braids' | 'cornrows' | 'bun' | 'ponytail' | 'long' | 'gele' | 'durag';
export type FabricKey = 'plain' | 'ankara' | 'adire' | 'asooke' | 'stripes';
export type Slot = 'top' | 'bottom' | 'shoes' | 'hat' | 'glasses' | 'jewelry';

export interface Look {
	body: Body;
	skin: number;
	face: FaceShape;
	eyes: Eyes;
	brows: Brows;
	mouth: Mouth;
	hair: HairKey;
	hairColor: string;
	beard: Beard;
	top: string;
	topColor: string;
	fabric: FabricKey;
	bottom: string;
	bottomColor: string;
	shoes: string;
	hat: string;
	glasses: string;
	jewelry: string;
	/** the hijab's or the khimar's colour (KIT_REV 10; normalizeLook fills it in) */
	hijabColor?: string;
	/** a print for it in that colour, or plain */
	hijabFabric?: FabricKey;
}

export const SKIN = ['#f1c7a1', '#d9a074', '#b97a4b', '#8d5524', '#6b3f1d', '#4a2a14', '#3b2314'];
export const HAIR_COLORS = ['#15100c', '#2b1a10', '#4a2b17', '#7a4a21', '#b5722e', '#d1b26f', '#9ca3af', '#5b21b6', '#dc2626', '#2563eb'];
export const CLOTH_COLORS = ['#2f7de1', '#22b573', '#ef4444', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#1d2433', '#f3efe4', '#c9a227', '#7c2d12', '#0f766e', '#ffffff', '#6b7280'];

export const FACES: Record<FaceShape, string> = { round: 'Round', oval: 'Oval', square: 'Square' };
export const EYES: Record<Eyes, string> = { round: 'Round', almond: 'Almond', sleepy: 'Sleepy' };
export const BROWS: Record<Brows, string> = { soft: 'Soft', bold: 'Bold', arched: 'Arched' };
export const MOUTHS: Record<Mouth, string> = { smile: 'Smile', grin: 'Grin', smirk: 'Smirk', neutral: 'Straight face' };
export const BEARDS: Record<Beard, string> = { none: 'None', stubble: 'Stubble', goatee: 'Goatee', full: 'Full beard', moustache: 'Moustache' };
export const FABRICS: Record<FabricKey, { name: string; emoji: string }> = {
	plain: { name: 'Plain', emoji: '⬜' },
	ankara: { name: 'Ankara', emoji: '🟠' },
	adire: { name: 'Adire', emoji: '🔵' },
	asooke: { name: 'Aso-oke', emoji: '🟨' },
	stripes: { name: 'Stripes', emoji: '🦓' }
};
/** the head coverings worn in the hat slot (a hijab, a khimar): skinned to the body, nothing on the head shows under them */
export const WRAPS = ['hijab', 'khimar'] as const;
export const isWrap = (hat: string | undefined | null): boolean => hat === 'hijab' || hat === 'khimar';
/** scarf colours as Nigerian hijabis wear them: black, cream, navy, wine, emerald, dusty rose, nude, grey, purple, teal, mustard */
export const HIJAB_COLORS = ['#15151a', '#f3efe4', '#1e3a5f', '#6d1f2e', '#0f5c46', '#c98b98', '#c9a98a', '#6b7280', '#5b2a86', '#0f766e', '#b7862c'];
export const HIJAB_DEFAULT = '#1e3a5f';
/** prints a hijab or a khimar comes in (in its colour), as the tops' fabrics */
export const HIJAB_FABRICS: FabricKey[] = ['plain', 'ankara', 'adire', 'asooke'];

export const HAIRSTYLES: Record<HairKey, { name: string; body?: Body }> = {
	bald: { name: 'Bald' },
	lowcut: { name: 'Low cut' },
	fade: { name: 'Fade' },
	waves: { name: '360 waves' },
	afro: { name: 'Afro' },
	puff: { name: 'Afro puff' },
	curls: { name: 'Curls' },
	locs: { name: 'Locs' },
	braids: { name: 'Box braids' },
	cornrows: { name: 'Cornrows' },
	bun: { name: 'Bun' },
	ponytail: { name: 'Ponytail' },
	long: { name: 'Long weave', body: 'f' },
	gele: { name: 'Gele', body: 'f' },
	durag: { name: 'Durag' }
};

export type Tier = 'free' | 'street' | 'premium' | 'luxury';
export interface WardrobeItem {
	slot: Slot;
	name: string;
	emoji: string;
	/** naira, in kobo; 0 = free */
	price: number;
	tier: Tier;
	blurb: string;
	/** extra flex when worn */
	drip: number;
	body?: Body;
	/** can be cut from a fabric (Ankara, Adire, Aso-oke...) */
	fabric?: boolean;
	/** shops (place ids) that sell it */
	shops?: string[];
	/** extra conditions to buy */
	needs?: { phase?: 'ng' | 'abroad'; milestone?: string; minNetWorthNaira?: number };
}
const N = (naira: number) => naira * 100;
const STREET = ['balogun', 'computerVillage', 'wuse', 'phMall', 'aba', 'peckham', 'brampton', 'alief'];
const PREMIUM = ['palms', 'lcc', 'jabi', 'phGra', 'oxford', 'eaton', 'galleria'];
const LUXURY = ['ekoHotel', 'transcorp', 'oxford', 'galleria'];

export const TIERS: Record<Tier, { name: string; color: string }> = {
	free: { name: 'Free', color: '#6b7280' },
	street: { name: 'Street', color: '#22b573' },
	premium: { name: 'Premium', color: '#2f7de1' },
	luxury: { name: 'Luxury', color: '#c9a227' }
};

export const WARDROBE: Record<string, WardrobeItem> = {
	// tops
	tee: { slot: 'top', name: 'T-shirt', emoji: '👕', price: 0, tier: 'free', drip: 0, fabric: true, blurb: 'Lagos default.' },
	singlet: { slot: 'top', name: 'Singlet', emoji: '🎽', price: 0, tier: 'free', drip: 0, blurb: 'The heat is personal.' },
	polo: { slot: 'top', name: 'Polo', emoji: '👔', price: N(8_000), tier: 'street', drip: 2, fabric: true, shops: STREET, blurb: 'Collar up or collar down. Choose your fighter.' },
	hoodie: { slot: 'top', name: 'Hoodie', emoji: '🧥', price: N(15_000), tier: 'street', drip: 3, shops: STREET, blurb: 'Tech bro uniform. Also, the AC in the office.' },
	jersey: { slot: 'top', name: 'Green-white jersey', emoji: '⚽', price: N(25_000), tier: 'street', drip: 4, shops: STREET, blurb: 'Green-white-green. Nobody knows the current coach.' },
	gucchi: { slot: 'top', name: 'Designer-ish tee (Oja Nla)', emoji: '🏷️', price: N(12_000), tier: 'street', drip: 1, shops: ['balogun', 'aba'], blurb: 'The logo has one letter too many. Nobody will notice.' },
	shirtTie: { slot: 'top', name: 'Shirt & tie', emoji: '👔', price: N(30_000), tier: 'street', drip: 4, shops: STREET.concat(PREMIUM), blurb: 'Embassy-ready. The tie is clip-on.' },
	buba: { slot: 'top', name: 'Buba blouse', emoji: '👚', price: N(35_000), tier: 'street', drip: 5, fabric: true, body: 'f', shops: STREET, blurb: 'Wide sleeves, matching iro, owambe energy.' },
	senator: { slot: 'top', name: 'Senator kaftan', emoji: '🥻', price: N(80_000), tier: 'premium', drip: 9, fabric: true, shops: PREMIUM, blurb: 'Long, tailored, quietly expensive. Sunday service approved.' },
	dress: { slot: 'top', name: 'Ankara dress', emoji: '👗', price: N(90_000), tier: 'premium', drip: 10, fabric: true, body: 'f', shops: PREMIUM, blurb: 'Fitted, flared, and somebody will ask for the tailor\'s number.' },
	blazer: { slot: 'top', name: 'Blazer', emoji: '🧑‍💼', price: N(120_000), tier: 'premium', drip: 10, shops: PREMIUM, blurb: 'Interview at the bank. Or at the embassy. Same blazer.' },
	agbada: { slot: 'top', name: 'Agbada', emoji: '👘', price: N(250_000), tier: 'premium', drip: 16, fabric: true, body: 'm', shops: PREMIUM, blurb: 'Three pieces, one flick of the sleeve, entire hall goes quiet.' },
	puffer: { slot: 'top', name: 'Puffer jacket', emoji: '🧥', price: N(220_000), tier: 'premium', drip: 8, shops: ['oxford', 'eaton', 'galleria', 'brampton'], needs: { phase: 'abroad' }, blurb: 'You look like a sleeping bag. A warm sleeping bag.' },
	gown: { slot: 'top', name: 'Graduation gown', emoji: '🎓', price: N(40_000), tier: 'premium', drip: 12, shops: ['unilag', 'uniport', 'gwagwalada'], needs: { milestone: 'degree' }, blurb: 'Four semesters, one strike, many handouts. Wear it everywhere.' },
	designer: { slot: 'top', name: 'Designer jacket', emoji: '🕶️', price: N(1_800_000), tier: 'luxury', drip: 30, shops: LUXURY, needs: { minNetWorthNaira: 10_000_000 }, blurb: 'Real logo. Real receipt. Your landlord saw it and raised rent.' },
	// bottoms
	jeans: { slot: 'bottom', name: 'Jeans', emoji: '👖', price: 0, tier: 'free', drip: 0, blurb: 'The one pair.' },
	shorts: { slot: 'bottom', name: 'Shorts', emoji: '🩳', price: 0, tier: 'free', drip: 0, fabric: true, blurb: 'Weekend. Or sapa.' },
	trousers: { slot: 'bottom', name: 'Trousers', emoji: '👖', price: N(15_000), tier: 'street', drip: 2, fabric: true, shops: STREET.concat(PREMIUM), blurb: 'Ironed. Mummy checked.' },
	joggers: { slot: 'bottom', name: 'Joggers', emoji: '🏃', price: N(12_000), tier: 'street', drip: 2, shops: STREET, blurb: 'You have not jogged.' },
	skirt: { slot: 'bottom', name: 'Skirt', emoji: '👗', price: N(14_000), tier: 'street', drip: 2, fabric: true, body: 'f', shops: STREET, blurb: 'Knee length. Church length.' },
	iro: { slot: 'bottom', name: 'Iro wrapper', emoji: '🧣', price: N(30_000), tier: 'street', drip: 5, fabric: true, body: 'f', shops: STREET, blurb: 'Tied twice. Re-tied in the toilet.' },
	// shoes
	sneakers: { slot: 'shoes', name: 'Sneakers', emoji: '👟', price: 0, tier: 'free', drip: 0, blurb: 'White once.' },
	slides: { slot: 'shoes', name: 'Slides', emoji: '🩴', price: 0, tier: 'free', drip: 0, blurb: 'Pure water, slides, and a dream.' },
	loafers: { slot: 'shoes', name: 'Loafers', emoji: '👞', price: N(25_000), tier: 'street', drip: 3, shops: STREET.concat(PREMIUM), blurb: 'No socks. Bold.' },
	heels: { slot: 'shoes', name: 'Heels', emoji: '👠', price: N(45_000), tier: 'premium', drip: 6, body: 'f', shops: PREMIUM, blurb: 'Owambe heels. Back-up slippers in the bag.' },
	boots: { slot: 'shoes', name: 'Winter boots', emoji: '🥾', price: N(90_000), tier: 'premium', drip: 4, shops: ['oxford', 'eaton', 'galleria', 'brampton', 'peckham'], needs: { phase: 'abroad' }, blurb: 'Lagos has never needed these. Toronto needs nothing else.' },
	jordans: { slot: 'shoes', name: 'Jordans', emoji: '👟', price: N(380_000), tier: 'luxury', drip: 14, shops: PREMIUM, blurb: 'Retro 1s. You walk around puddles like they owe you money.' },
	// hats
	none: { slot: 'hat', name: 'No hat', emoji: '🚫', price: 0, tier: 'free', drip: 0, blurb: '' },
	cap: { slot: 'hat', name: 'Face cap', emoji: '🧢', price: N(5_000), tier: 'street', drip: 1, shops: STREET, blurb: 'Backwards on Friday.' },
	beanie: { slot: 'hat', name: 'Beanie', emoji: '🧶', price: N(8_000), tier: 'street', drip: 1, shops: STREET.concat(['oxford', 'eaton']), blurb: 'For harmattan. And for London, every day.' },
	fila: { slot: 'hat', name: 'Fila', emoji: '🎩', price: N(20_000), tier: 'street', drip: 4, fabric: true, body: 'm', shops: STREET, blurb: 'Folded to the left: married. To the right: looking. Choose.' },
	bucket: { slot: 'hat', name: 'Bucket hat', emoji: '👒', price: N(15_000), tier: 'street', drip: 3, shops: STREET.concat(PREMIUM), blurb: 'Afrobeats concert, front row, no water.' },
	crown: { slot: 'hat', name: 'Gold crown', emoji: '👑', price: N(50_000_000), tier: 'luxury', drip: 60, shops: LUXURY, needs: { minNetWorthNaira: 200_000_000 }, blurb: 'Odogwu. Literally. Security follows you.' },
	// head coverings (KIT_REV 10): free, in a colour or print of your own; a woman's (gate: as the buba and the iro are)
	hijab: { slot: 'hat', name: 'Hijab', emoji: '🧕', price: 0, tier: 'free', drip: 0, body: 'f', blurb: 'Wrapped neat: hair, ears and neck covered, pinned under the chin.' },
	khimar: { slot: 'hat', name: 'Khimar', emoji: '🧕', price: 0, tier: 'free', drip: 0, body: 'f', blurb: 'The long one: over the shoulders, down the back. Jumu\'ah ready.' },
	// glasses
	noGlasses: { slot: 'glasses', name: 'No glasses', emoji: '🚫', price: 0, tier: 'free', drip: 0, blurb: '' },
	round: { slot: 'glasses', name: 'Round glasses', emoji: '👓', price: N(10_000), tier: 'street', drip: 2, shops: STREET.concat(PREMIUM), blurb: 'You read. Allegedly.' },
	square: { slot: 'glasses', name: 'Square frames', emoji: '🤓', price: N(15_000), tier: 'street', drip: 2, shops: STREET.concat(PREMIUM), blurb: 'Senior developer energy.' },
	shades: { slot: 'glasses', name: 'Shades', emoji: '🕶️', price: N(25_000), tier: 'premium', drip: 5, shops: PREMIUM.concat(STREET), blurb: 'Indoors too. Especially indoors.' },
	// jewellery
	noJewelry: { slot: 'jewelry', name: 'No jewellery', emoji: '🚫', price: 0, tier: 'free', drip: 0, blurb: '' },
	beads: { slot: 'jewelry', name: 'Coral beads', emoji: '📿', price: N(60_000), tier: 'premium', drip: 8, shops: PREMIUM.concat(['balogun']), blurb: 'Royalty adjacent. Your grandmother approves.' },
	earrings: { slot: 'jewelry', name: 'Gold earrings', emoji: '💎', price: N(80_000), tier: 'premium', drip: 6, shops: PREMIUM, blurb: 'Small, gold, catches the light at the right angle.' },
	chain: { slot: 'jewelry', name: 'Gold chain', emoji: '⛓️', price: N(2_500_000), tier: 'luxury', drip: 25, shops: LUXURY, needs: { minNetWorthNaira: 15_000_000 }, blurb: 'Cuban link. You now speak only in voice notes.' },
	rolex: { slot: 'jewelry', name: 'Luxury watch', emoji: '⌚', price: N(15_000_000), tier: 'luxury', drip: 40, shops: LUXURY, needs: { minNetWorthNaira: 60_000_000 }, blurb: 'You check the time when nobody asked.' }
};

export const DEFAULT_LOOK: Look = { body: 'm', skin: 3, face: 'round', eyes: 'round', brows: 'soft', mouth: 'smile', hair: 'lowcut', hairColor: '#15100c', beard: 'none', top: 'tee', topColor: '#22b573', fabric: 'plain', bottom: 'jeans', bottomColor: '#1d4ed8', shoes: 'sneakers', hat: 'none', glasses: 'noGlasses', jewelry: 'noJewelry', hijabColor: HIJAB_DEFAULT, hijabFabric: 'plain' };

/** what each old (v1) outfit becomes */
const LEGACY: Record<string, Partial<Look>> = {
	casual: { top: 'tee', bottom: 'jeans', shoes: 'sneakers' },
	hoodie: { top: 'hoodie', bottom: 'joggers', shoes: 'sneakers' },
	smart: { top: 'shirtTie', bottom: 'trousers', shoes: 'loafers' },
	chill: { top: 'singlet', bottom: 'shorts', shoes: 'slides' },
	party: { top: 'tee', bottom: 'jeans', shoes: 'sneakers', jewelry: 'chain' },
	work: { top: 'tee', bottom: 'trousers', shoes: 'boots', hat: 'cap' },
	street: { top: 'hoodie', bottom: 'joggers', shoes: 'sneakers', hat: 'cap' },
	native: { top: 'senator', bottom: 'trousers', shoes: 'loafers', fabric: 'ankara' }
};

const own = <T,>(o: Record<string, T>, k: unknown): k is string => typeof k === 'string' && Object.hasOwn(o, k);
const hex = /^#[0-9a-f]{6}$/i;

/** turns anything (old v1 looks, junk from a form) into a valid Look */
export function normalizeLook(raw: Partial<Look> & { outfit?: string } | null | undefined): Look {
	const r = (raw ?? {}) as Partial<Look> & { outfit?: string; top?: string; bottom?: string };
	const l = { ...DEFAULT_LOOK } as Look;
	// v1: {body, skin(0-4), hair, hairColor, outfit, top: colour, bottom: colour}
	if (typeof r.outfit === 'string') {
		Object.assign(l, r.outfit === 'native' && r.body === 'f' ? { top: 'buba', bottom: 'iro', shoes: 'slides', fabric: 'ankara' } : (LEGACY[r.outfit] ?? {}));
		if (typeof r.top === 'string' && hex.test(r.top)) l.topColor = r.top;
		if (typeof r.bottom === 'string' && hex.test(r.bottom)) l.bottomColor = r.bottom;
		if (typeof r.skin === 'number') l.skin = [1, 2, 3, 4, 5][Math.max(0, Math.min(4, Math.floor(r.skin)))] ?? 3;
	}
	if (r.body === 'f' || r.body === 'm') l.body = r.body;
	if (typeof r.skin === 'number' && r.outfit === undefined) l.skin = Math.max(0, Math.min(SKIN.length - 1, Math.floor(r.skin)));
	if (own(FACES, r.face)) l.face = r.face as FaceShape;
	if (own(EYES, r.eyes)) l.eyes = r.eyes as Eyes;
	if (own(BROWS, r.brows)) l.brows = r.brows as Brows;
	if (own(MOUTHS, r.mouth)) l.mouth = r.mouth as Mouth;
	if (own(BEARDS, r.beard)) l.beard = r.beard as Beard;
	if (own(HAIRSTYLES, r.hair)) l.hair = r.hair as HairKey;
	else if (r.hair === 'classic') l.hair = 'waves';
	if (typeof r.hairColor === 'string' && hex.test(r.hairColor)) l.hairColor = r.hairColor;
	if (own(FABRICS, r.fabric)) l.fabric = r.fabric as FabricKey;
	if (typeof r.topColor === 'string' && hex.test(r.topColor)) l.topColor = r.topColor;
	if (typeof r.bottomColor === 'string' && hex.test(r.bottomColor)) l.bottomColor = r.bottomColor;
	if (typeof r.hijabColor === 'string' && hex.test(r.hijabColor)) l.hijabColor = r.hijabColor;
	if (own(FABRICS, r.hijabFabric) && HIJAB_FABRICS.includes(r.hijabFabric as FabricKey)) l.hijabFabric = r.hijabFabric as FabricKey;
	const slot = (k: unknown, s: Slot) => own(WARDROBE, k) && WARDROBE[k as string].slot === s;
	if (r.outfit === undefined) {
		if (slot(r.top, 'top')) l.top = r.top as string;
		if (slot(r.bottom, 'bottom')) l.bottom = r.bottom as string;
	}
	if (slot(r.shoes, 'shoes')) l.shoes = r.shoes as string;
	if (slot(r.hat, 'hat')) l.hat = r.hat as string;
	if (slot(r.glasses, 'glasses')) l.glasses = r.glasses as string;
	if (slot(r.jewelry, 'jewelry')) l.jewelry = r.jewelry as string;
	// body-locked items and hairstyles fall back to neutral ones
	if (HAIRSTYLES[l.hair].body && HAIRSTYLES[l.hair].body !== l.body) l.hair = 'lowcut';
	for (const s of ['top', 'bottom', 'shoes', 'hat'] as const) {
		const it = WARDROBE[l[s]];
		if (it.body && it.body !== l.body) l[s] = DEFAULT_LOOK[s];
	}
	if (l.body === 'f' && l.beard !== 'none') l.beard = 'none';
	// the fabric is kept even under a top that cannot take one (a hoodie), so it comes back with the next fabric top
	return l;
}

export const lookKey = (l: Look, winter = false, coat = false) =>
	[l.body, l.skin, l.face, l.eyes, l.brows, l.mouth, l.hair, l.hairColor, l.beard, l.top, l.topColor, l.fabric, l.bottom, l.bottomColor, l.shoes, l.hat, l.glasses, l.jewelry, winter ? (coat ? 'coat' : 'cold') : '']
		// (the covering's colour and print only when one is worn: every other look keeps its key)
		.concat(isWrap(l.hat) ? [l.hijabColor ?? HIJAB_DEFAULT, l.hijabFabric ?? 'plain'] : []).join('|');

/** the slots worn and whether each is free or owned */
export const wornItems = (l: Look) => [l.top, l.bottom, l.shoes, l.hat, l.glasses, l.jewelry];
export const dripOf = (l: Look) => wornItems(l).reduce((a, k) => a + (WARDROBE[k]?.drip ?? 0), 0);
export const isFree = (k: string) => (WARDROBE[k]?.price ?? 0) === 0;
export function describeLook(l: Look) {
	const t = WARDROBE[l.top];
	const fab = l.fabric !== 'plain' && t.fabric && !t.name.toLowerCase().includes(FABRICS[l.fabric].name.toLowerCase()) ? FABRICS[l.fabric].name + ' ' : '';
	return `${t.emoji} ${fab}${t.name.toLowerCase()}, ${HAIRSTYLES[l.hair].name.toLowerCase()}`;
}
/** a random everyday look from free and street items, for crowds */
export function randomLook(rnd: () => number): Look {
	const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length) % a.length];
	const body: Body = rnd() < 0.5 ? 'f' : 'm';
	const ok = (s: Slot) => Object.entries(WARDROBE).filter(([, it]) => it.slot === s && (it.tier === 'free' || it.tier === 'street' || (it.tier === 'premium' && rnd() < 0.3)) && (!it.body || it.body === body) && !it.needs).map(([k]) => k);
	const hairs = (Object.keys(HAIRSTYLES) as HairKey[]).filter((h) => !HAIRSTYLES[h].body || HAIRSTYLES[h].body === body);
	const top = pick(ok('top'));
	const look = normalizeLook({
		body, skin: 2 + Math.floor(rnd() * 5), face: pick(['round', 'oval', 'square']), eyes: pick(['round', 'almond', 'sleepy']), brows: pick(['soft', 'bold', 'arched']), mouth: pick(['smile', 'grin', 'smirk', 'neutral']),
		hair: pick(hairs), hairColor: pick(HAIR_COLORS.slice(0, 2)), beard: body === 'm' ? pick(['none', 'none', 'stubble', 'goatee', 'full', 'moustache']) : 'none',
		top, topColor: pick(CLOTH_COLORS), fabric: WARDROBE[top].fabric ? pick(['plain', 'ankara', 'adire', 'asooke', 'plain']) : 'plain',
		bottom: pick(ok('bottom')), bottomColor: pick(CLOTH_COLORS), shoes: pick(ok('shoes')), hat: rnd() < 0.3 ? pick(ok('hat')) : 'none', glasses: rnd() < 0.2 ? pick(ok('glasses')) : 'noGlasses', jewelry: 'noJewelry'
	});
	// a gele is the headwear: no hat on top
	if (look.hair === 'gele') look.hat = 'none';
	// a crowd's hijabs and khimars are women's, in a scarf colour
	if (isWrap(look.hat) && body === 'm') look.hat = 'none';
	if (isWrap(look.hat)) look.hijabColor = pick(HIJAB_COLORS);
	return look;
}

// ---------------------------------------------------------------- rendering

export interface BuildOpts {
	winter?: boolean;
	coat?: boolean;
	/** overall height; the figure is about 1.2 tall at scale 1 */
	scale?: number;
	castShadow?: boolean;
	/** 'low' (crowds): fewer segments, everything merged into one mesh with baked colours, one draw call */
	lod?: 'high' | 'low';
	/** no shoes (a prayer hall): bare feet in the skin colour, as the Blender kit's `barefoot` (round 4, the low tier in a mosque) */
	barefoot?: boolean;
}

// the toon helpers (gradient map, shading, fabric prints) are shared with the room kit in toon.ts

/** jersey number on the back; one per THREE, so rebuilding a look does not leak textures */
const jerseys = new WeakMap<object, THREE_NS.CanvasTexture>();
function jerseyTexture(THREE: Three) {
	const hit = jerseys.get(THREE);
	if (hit) return hit;
	const c = document.createElement('canvas');
	c.width = c.height = 128;
	const g = c.getContext('2d')!;
	g.fillStyle = '#0f8a4a'; g.fillRect(0, 0, 128, 128);
	g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 18); g.fillRect(0, 110, 128, 18);
	g.font = '700 54px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('9', 64, 84);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	jerseys.set(THREE, t);
	return t;
}

/** a soft white blob for cold breath */
const puffs = new WeakMap<object, THREE_NS.CanvasTexture>();
function puffTexture(THREE: Three) {
	let t = puffs.get(THREE);
	if (!t) {
		const c = document.createElement('canvas');
		c.width = c.height = 64;
		const g = c.getContext('2d')!;
		const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
		grd.addColorStop(0, 'rgba(240,248,255,1)');
		grd.addColorStop(0.5, 'rgba(240,248,255,0.55)');
		grd.addColorStop(1, 'rgba(240,248,255,0)');
		g.fillStyle = grd;
		g.fillRect(0, 0, 64, 64);
		t = new THREE.CanvasTexture(c);
		t.colorSpace = THREE.SRGBColorSpace;
		puffs.set(THREE, t);
	}
	return t;
}

/** Builds the figure facing +z, feet at y=0, about 1.2 tall at scale 1. Limb pivots are named legL/legR/armL/armR. */
export function buildAvatar(THREE: Three, lookIn: Partial<Look> | null | undefined, opts: BuildOpts = {}): THREE_NS.Group {
	const look = normalizeLook(lookIn);
	if (opts.lod === 'low') return buildLite(THREE, look, opts);
	const low = false;
	const hi = true;
	const shadow = opts.castShadow ?? true;
	const grad = gradientMap(THREE);
	const toon = (hexc: string, map?: THREE_NS.Texture) => {
		const m = new THREE.MeshToonMaterial({ color: map ? 0xffffff : parseInt(hexc.slice(1), 16), map: map ?? null, gradientMap: grad });
		m.userData.flat = hexc;
		return m;
	};
	const basic = (hexc: string) => new THREE.MeshBasicMaterial({ color: parseInt(hexc.slice(1), 16) });
	const g = new THREE.Group();
	const f = look.body === 'f';

	// winter swaps
	const winterCoat = !!opts.winter && !!opts.coat;
	const winterCold = !!opts.winter && !opts.coat;
	const top = winterCoat && look.top !== 'puffer' && look.top !== 'designer' ? 'puffer' : look.top;
	const shoes = opts.barefoot ? 'bare' : winterCoat ? 'boots' : look.shoes;
	const hat = winterCoat && look.hat === 'none' && look.hair !== 'gele' ? 'beanie' : look.hat;
	// one thing on the head: a hat replaces the gele, and the gown's mortarboard counts as a hat
	const gele = look.hair === 'gele' && hat === 'none';
	const board = top === 'gown' && hat === 'none' && look.hair !== 'gele';
	// a hijab or a khimar: no hair, beard, earrings or neck chain under it
	const wrap = isWrap(hat);

	const skinHex = SKIN[look.skin] ?? SKIN[3];
	const skin = toon(skinHex);
	const skinDark = toon(shade(skinHex, 0.8));
	const hairM = toon(look.hairColor);
	const topTex = WARDROBE[top]?.fabric && look.fabric !== 'plain' && typeof document !== 'undefined' ? fabricTexture(THREE, look.fabric, look.topColor) : undefined;
	const topM = top === 'jersey' && typeof document !== 'undefined' ? toon('#ffffff', jerseyTexture(THREE)) : top === 'puffer' ? toon(winterCoat && look.top !== 'puffer' ? '#334155' : look.topColor) : toon(look.topColor, topTex);
	const bottomTex = WARDROBE[look.bottom]?.fabric && WARDROBE[top]?.fabric && look.fabric !== 'plain' && (look.bottom === 'iro' || look.bottom === 'skirt') && typeof document !== 'undefined' ? fabricTexture(THREE, look.fabric, look.bottomColor) : undefined;
	const botM = toon(look.bottomColor, bottomTex);
	const dark = toon('#1f2937');
	const white = toon('#ffffff');

	// where parts go by default: the figure, or the head group for hair and hats
	let into: THREE_NS.Object3D = g;
	const add = (geo: THREE_NS.BufferGeometry, m: THREE_NS.Material, x: number, y: number, z: number, parent: THREE_NS.Object3D = into) => {
		const mesh = new THREE.Mesh(geo, m);
		mesh.position.set(x, y, z);
		mesh.castShadow = shadow;
		parent.add(mesh);
		return mesh;
	};
	const seg = (n: number) => (low ? Math.max(5, Math.round(n * 0.5)) : n);
	const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, low ? 2 : 4, seg(10));
	const sph = (r: number, w = 16, h = 12) => new THREE.SphereGeometry(r, seg(w), seg(h));

	// --- proportions (chibi: big head, short body)
	const hipY = 0.34, torsoY = 0.53, shoulderY = 0.69, neckY = 0.76, headY = 0.94, headR = 0.185;
	const torsoW = f ? 0.125 : 0.14;

	// --- legs (pivot at hip)
	const longDress = top === 'dress' || top === 'agbada' || top === 'senator' || top === 'gown' || look.bottom === 'iro';
	const bareLegs = look.bottom === 'shorts' || look.bottom === 'skirt' || top === 'dress';
	const legs: THREE_NS.Group[] = [];
	for (const s of [-1, 1]) {
		const pivot = new THREE.Group();
		pivot.name = s < 0 ? 'legL' : 'legR';
		pivot.position.set(s * 0.065, hipY, 0);
		g.add(pivot);
		legs.push(pivot);
		if (look.bottom === 'shorts') {
			add(cap(0.062, 0.08), botM, 0, -0.07, 0, pivot);
			add(cap(0.048, 0.14), skin, 0, -0.2, 0, pivot);
		} else {
			add(cap(0.055, 0.2), bareLegs ? skin : top === 'gown' ? toon('#1f2937') : botM, 0, -0.15, 0, pivot);
		}
		// shoes
		const sm = shoes === 'sneakers' ? white : shoes === 'jordans' ? toon('#dc2626') : shoes === 'loafers' ? toon('#7c2d12') : shoes === 'heels' ? toon('#be123c') : shoes === 'boots' ? toon('#5b3a1e') : skin;
		if (shoes === 'slides') {
			add(new THREE.BoxGeometry(0.1, 0.025, 0.17), toon('#111827'), 0, -0.32, 0.03, pivot);
			add(new THREE.BoxGeometry(0.1, 0.03, 0.05), toon(look.topColor), 0, -0.295, 0.04, pivot);
			add(cap(0.04, 0.06), skin, 0, -0.29, 0.04, pivot).rotation.x = Math.PI / 2;
		} else {
			const shoe = add(cap(0.055, 0.1), sm, 0, -0.3, 0.035, pivot);
			shoe.rotation.x = Math.PI / 2;
			shoe.scale.set(1, 1, 0.75);
			if (shoes === 'sneakers' || shoes === 'jordans') add(new THREE.BoxGeometry(0.098, 0.016, 0.16), shoes === 'jordans' ? white : toon('#e5e7eb'), 0, -0.338, 0.035, pivot);
			if (shoes === 'jordans' && hi) add(new THREE.BoxGeometry(0.112, 0.04, 0.08), toon('#111827'), 0, -0.29, 0.06, pivot);
			if (shoes === 'heels') add(new THREE.CylinderGeometry(0.012, 0.008, 0.07, 6), sm, 0, -0.33, -0.04, pivot);
			if (shoes === 'boots') add(cap(0.06, 0.08), sm, 0, -0.24, 0, pivot);
		}
	}

	// --- hips and torso
	add(cap(torsoW * 0.86, 0.03), longDress ? topM : botM, 0, hipY + 0.05, 0).scale.set(1, 0.85, 0.72);
	const torso = add(cap(torsoW, 0.12), topM, 0, torsoY, 0);
	torso.scale.set(1, 1, 0.78);
	if (top === 'singlet' && hi) {
		// singlet straps over bare shoulders
		for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.08, 0.1), topM, s * (torsoW * 0.55), shoulderY - 0.01, 0);
	}
	if (top === 'puffer') for (const y of [0.45, 0.53, 0.61]) add(new THREE.TorusGeometry(torsoW * 1.02, 0.018, 6, 20), topM, 0, y, 0).rotation.x = Math.PI / 2;
	if (top === 'puffer') torso.scale.set(1.12, 1.03, 0.9);
	if (top === 'hoodie') {
		// the hood, down: a roll around the back of the neck, open at the throat
		const hood = add(new THREE.TorusGeometry(0.085, 0.035, 8, 18, Math.PI * 1.2), topM, 0, shoulderY + 0.03, -0.02);
		hood.rotation.set(Math.PI / 2, 0, Math.PI * 0.9);
		// round off the open ends of the roll
		for (const a of [Math.PI * 0.9, Math.PI * 2.1]) add(sph(0.035, 10, 8), topM, Math.cos(a) * 0.085, shoulderY + 0.03, -0.02 + Math.sin(a) * 0.085);
		// its bulk on the upper back, unless long hair already hangs there
		if (look.hair !== 'long' && look.hair !== 'locs' && look.hair !== 'braids') add(sph(0.095, 12, 8), topM, 0, shoulderY - 0.03, -0.1).scale.set(1.15, 0.7, 0.45);
		if (hi) add(new THREE.BoxGeometry(0.16, 0.07, 0.02), toon(shade(look.topColor, 0.78)), 0, 0.47, torsoW * 0.79);
	}
	if (top === 'shirtTie' && hi) {
		add(new THREE.BoxGeometry(0.03, 0.17, 0.02), toon('#b91c1c'), 0, 0.6, torsoW * 0.8);
		add(new THREE.BoxGeometry(0.1, 0.03, 0.03), white, 0, shoulderY + 0.02, torsoW * 0.65);
	}
	if (top === 'polo' && hi) {
		const cm = toon(shade(look.topColor, 1.5));
		for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.07, 0.025, 0.04), cm, s * 0.035, shoulderY + 0.025, torsoW * 0.62).rotation.z = s * -0.35;
		add(new THREE.BoxGeometry(0.025, 0.08, 0.01), cm, 0, shoulderY - 0.04, torsoW * 0.79);
	}
	if (top === 'blazer' || top === 'designer') {
		// open jacket: shirt V, lapels, buttons
		add(new THREE.ConeGeometry(0.06, 0.16, 3), top === 'designer' ? toon('#111827') : white, 0, shoulderY - 0.07, torsoW * 0.77).rotation.set(0, 0, Math.PI);
		const lap = toon(shade(look.topColor, 0.72));
		for (const s of [-1, 1]) { const l = add(new THREE.BoxGeometry(0.035, 0.15, 0.02), lap, s * 0.042, shoulderY - 0.07, torsoW * 0.8); l.rotation.z = s * 0.38; }
		if (hi) for (const y of [0.5, 0.45]) add(sph(0.009, 6, 4), toon('#111827'), 0.012, y, torsoW * 0.8);
		if (top === 'designer' && hi) add(new THREE.BoxGeometry(0.05, 0.03, 0.01), toon('#c9a227'), 0.07, 0.62, torsoW * 0.8);
	}
	if (top === 'dress' || top === 'gown' || top === 'senator' || top === 'agbada') {
		// long hem down the legs
		const len = top === 'dress' ? 0.2 : 0.28;
		const flare = top === 'dress' ? 0.2 : top === 'agbada' ? 0.24 : 0.16;
		const skirt = add(new THREE.CylinderGeometry(torsoW * 0.95, flare, len, 18, 1, true), topM, 0, hipY - len / 2 + 0.04, 0);
		skirt.scale.set(1, 1, 0.85);
		(skirt.material as THREE_NS.Material).side = THREE.DoubleSide;
	}
	if (look.bottom === 'skirt' && top !== 'dress' && !longDress) {
		const sk = add(new THREE.CylinderGeometry(torsoW * 0.95, 0.17, 0.16, 18, 1, true), botM, 0, hipY - 0.04, 0);
		(sk.material as THREE_NS.Material).side = THREE.DoubleSide;
	}
	if (look.bottom === 'iro' && top !== 'dress') {
		const wr = add(new THREE.CylinderGeometry(torsoW * 0.95, 0.15, 0.3, 18, 1, true), botM, 0, hipY - 0.12, 0);
		(wr.material as THREE_NS.Material).side = THREE.DoubleSide;
	}
	if (top === 'agbada') {
		// the robe: a wide flare from the shoulders to the shins, worn over the kaftan
		const robeM = toon(look.topColor, look.fabric !== 'plain' && typeof document !== 'undefined' ? fabricTexture(THREE, look.fabric, look.topColor, look.fabric === 'asooke' || look.fabric === 'stripes') : undefined);
		const robe = add(new THREE.CylinderGeometry(torsoW + 0.05, 0.27, 0.5, 22, 1, true), robeM, 0, shoulderY - 0.25, 0);
		robe.scale.set(1.25, 1, 0.62);
		(robe.material as THREE_NS.Material).side = THREE.DoubleSide;
		add(new THREE.TorusGeometry(torsoW + 0.03, 0.02, 6, 20), topM, 0, shoulderY + 0.005, 0).rotation.x = Math.PI / 2;
	}
	if (top === 'gown' && hi) add(new THREE.BoxGeometry(0.06, 0.2, 0.02), toon('#c9a227'), 0, 0.58, torsoW * 0.8);

	// --- arms (pivot at shoulder): sleeve, forearm, hand
	const sleeve: 'none' | 'short' | 'long' = top === 'singlet' ? 'none' : top === 'tee' || top === 'polo' || top === 'jersey' || top === 'gucchi' || top === 'dress' ? 'short' : 'long';
	const wide = top === 'buba' || top === 'agbada' || top === 'senator';
	for (const s of [-1, 1]) {
		if (top === 'agbada') {
			// arms under the robe; the hands show, and so does the watch
			add(sph(0.042), skin, s * 0.24, 0.43, 0.05);
			if (look.jewelry === 'rolex' && s > 0 && hi) add(new THREE.TorusGeometry(0.04, 0.013, 6, 12), toon('#d4af37'), s * 0.24, 0.47, 0.05).rotation.x = Math.PI / 2;
			continue;
		}
		const pivot = new THREE.Group();
		pivot.name = s < 0 ? 'armL' : 'armR';
		pivot.position.set(s * (torsoW + 0.035), shoulderY - 0.02, 0);
		pivot.rotation.z = s * 0.12;
		g.add(pivot);
		add(cap(wide ? 0.058 : 0.043, 0.09), sleeve === 'none' ? skin : topM, 0, -0.085, 0, pivot);
		add(cap(0.038, 0.08), sleeve === 'long' ? topM : skin, 0, -0.19, 0, pivot);
		add(sph(0.042), skin, 0, -0.27, 0, pivot);
		if (look.jewelry === 'rolex' && s > 0 && hi) add(new THREE.TorusGeometry(0.04, 0.012, 6, 12), toon('#d4af37'), 0, -0.23, 0, pivot).rotation.x = Math.PI / 2;
	}

	// --- neck and head
	add(new THREE.CylinderGeometry(0.05, 0.055, 0.07, 10), skin, 0, neckY, 0);
	const hsx = look.face === 'oval' ? 0.93 : look.face === 'square' ? 1.03 : 1, hsy = look.face === 'oval' ? 1.07 : look.face === 'square' ? 0.97 : 1, hsz = 0.95;
	// (under a hijab the face's edge is where the shell meets the head: rounder with more segments)
	const head = add(wrap ? sph(headR, 40, 30) : sph(headR, 24, 18), skin, 0, headY, 0);
	head.scale.set(hsx, hsy, hsz);
	const fz = headR * hsz; // front of the face
	/** depth of the head's surface at (x, y) from the head centre */
	const faceZ = (x: number, y: number) => headR * hsz * Math.sqrt(Math.max(0.05, 1 - (x / (headR * hsx)) ** 2 - (y / (headR * hsy)) ** 2));
	/** sits a face feature on the curved head at (x, y) from the head centre, turned to the surface, `lift` out from it */
	const onFace = (m: THREE_NS.Mesh, x: number, y: number, lift = 0, tilt = 0) => {
		const z = faceZ(x, y);
		const n = new THREE.Vector3(x / (hsx * hsx), y / (hsy * hsy), z / (hsz * hsz)).normalize();
		m.position.set(x + n.x * lift, headY + y + n.y * lift, z + n.z * lift);
		m.rotation.set(Math.atan2(-n.y, n.z), Math.asin(n.x), tilt);
		return m;
	};
	const feature = (geo: THREE_NS.BufferGeometry, mat: THREE_NS.Material, x: number, y: number, lift = 0, tilt = 0) => onFace(add(geo, mat, 0, 0, 0), x, y, lift, tilt);
	// ears
	for (const s of [-1, 1]) add(sph(0.034, 10, 8), skin, s * headR * 0.97 * hsx, headY - 0.005, -0.01).scale.set(0.6, 1, 0.8);
	if (hi) {
		// eyes: white, iris, highlight
		const eyeY = 0.015, eyeX = 0.068;
		const es = look.eyes === 'almond' ? [1.25, 0.82] : look.eyes === 'sleepy' ? [1.15, 0.6] : [1, 1.1];
		for (const s of [-1, 1]) {
			feature(sph(0.036, 12, 10), basic('#ffffff'), s * eyeX, eyeY, 0.001).scale.set(es[0], es[1], 0.45);
			feature(sph(0.022, 12, 10), basic('#2b1a10'), s * eyeX, eyeY - 0.002, 0.015).scale.set(1, look.eyes === 'sleepy' ? 0.75 : 1, 0.4);
			feature(sph(0.0075, 6, 4), basic('#ffffff'), s * eyeX + 0.009, eyeY + 0.01, 0.024);
			if (f) feature(new THREE.BoxGeometry(0.06 * es[0], 0.008, 0.01), basic('#111111'), s * eyeX, eyeY + 0.036 * es[1], 0.008, s * -0.1);
			// brows: just above the eyes, standing a little proud so a low hairline does not swallow them
			const bw = look.brows === 'bold' ? 0.02 : 0.014;
			feature(new THREE.BoxGeometry(0.064, bw, 0.012), basic('#120c08'), s * eyeX, eyeY + 0.053, 0.012, look.brows === 'arched' ? s * -0.22 : s * -0.06);
		}
		// nose
		feature(sph(0.022, 10, 8), skinDark, 0, -0.03, 0.004).scale.set(1.25, 0.9, 0.7);
		// mouth: deep red reads on light skin, a warm rose on the darkest tones
		const mouthY = -0.085;
		const lip = basic(look.skin >= 5 ? '#b5574f' : !f && (look.beard === 'full' || look.beard === 'goatee') ? '#2a0d0d' : '#6b1d1d');
		if (look.mouth === 'smile') {
			feature(new THREE.TorusGeometry(0.034, 0.0075, 6, 14, Math.PI), lip, 0, mouthY + 0.012, 0.004, Math.PI);
		} else if (look.mouth === 'grin') {
			feature(new THREE.CircleGeometry(0.036, 14, Math.PI, Math.PI), basic('#ffffff'), 0, mouthY + 0.01, 0.002).scale.set(1.1, 0.8, 1);
			feature(new THREE.TorusGeometry(0.039, 0.006, 6, 14, Math.PI), lip, 0, mouthY + 0.01, -0.004, Math.PI);
		} else if (look.mouth === 'smirk') {
			feature(new THREE.TorusGeometry(0.03, 0.007, 6, 12, Math.PI * 0.7), lip, 0.008, mouthY + 0.012, 0.002, Math.PI + 0.35);
		} else {
			feature(new THREE.BoxGeometry(0.05, 0.009, 0.01), lip, 0, mouthY, 0.002);
		}
		if (f) for (const s of [-1, 1]) feature(sph(0.022, 8, 6), basic(shade(skinHex, 1.12)), s * 0.1, -0.045, -0.004).scale.set(1, 0.6, 0.3);
	}
	// beard, hair and hats follow the face shape: an oval head is taller, a square one wider
	const hg = new THREE.Group();
	hg.position.y = headY * (1 - hsy);
	hg.scale.set(hsx, hsy, 1);
	g.add(hg);
	into = hg;
	if (!f && look.beard !== 'none' && !wrap) {
		const bm = toon(look.hairColor);
		if (look.beard === 'full' || look.beard === 'stubble') {
			const b = add(new THREE.SphereGeometry(headR * 1.01, 18, 12, 0, Math.PI * 2, Math.PI * 0.66, Math.PI * 0.34), look.beard === 'stubble' ? new THREE.MeshToonMaterial({ color: parseInt(look.hairColor.slice(1), 16), gradientMap: grad, transparent: true, opacity: 0.45 }) : bm, 0, headY + 0.005, 0.004);
			b.scale.set(1, look.beard === 'full' ? 1.08 : 1, 0.97);
		}
		into = g;
		if (look.beard === 'goatee' && hi) feature(sph(0.03, 8, 6), bm, 0, -0.13, -0.006).scale.set(1, 1.3, 0.8);
		if ((look.beard === 'moustache' || look.beard === 'full' || look.beard === 'goatee') && hi) feature(new THREE.BoxGeometry(0.075, 0.016, 0.02), bm, 0, -0.062, 0.002);
		into = hg;
	}

	// --- hair
	const hairCap = (r: number, theta = Math.PI / 2.1, y = headY + 0.008, tilt = -0.18) => {
		const m = add(new THREE.SphereGeometry(r, 22, 12, 0, Math.PI * 2, 0, theta), hairM, 0, y, -0.005);
		m.rotation.x = tilt;
		return m;
	};
	const hatOn = hat !== 'none' || board;
	if (!wrap) switch (look.hair) {
		case 'bald': break;
		case 'lowcut': hairCap(headR * 1.03, Math.PI / 2.3); break;
		case 'fade': hairCap(headR * 1.03, Math.PI / 2.9); hairCap(headR * 1.015, Math.PI / 2.15).scale.set(1, 1, 1); break;
		case 'waves': {
			hairCap(headR * 1.035, Math.PI / 2.2);
			if (hi && !hatOn) for (let i = 0; i < 4; i++) { const t = add(new THREE.TorusGeometry(headR * (0.3 + i * 0.17), 0.006, 4, 24), toon(shade(look.hairColor, 1.4)), 0, headY + headR * 0.95 - i * 0.02, -0.01); t.rotation.x = Math.PI / 2; }
			break;
		}
		case 'afro': hairCap(headR * 1.04, Math.PI / 2.1); if (!hatOn) { const a = add(sph(headR * 1.45, 18, 14), hairM, 0, headY + 0.1, -0.1); a.scale.set(1.05, 0.88, 0.82); } break;
		case 'puff': hairCap(headR * 1.03, Math.PI / 2.1); if (!hatOn) add(sph(headR * 0.75, 14, 12), hairM, 0, headY + headR * 1.05, -0.05); break;
		case 'curls': hairCap(headR * 1.05, Math.PI / 2); if (!hatOn) for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; add(sph(0.045, 8, 6), hairM, Math.cos(a) * headR * 0.85, headY + 0.12 + (i % 2) * 0.03, Math.sin(a) * headR * 0.8 - 0.02); } break;
		case 'locs': hairCap(headR * 1.04, Math.PI / 1.9); for (let i = 0; i < 11; i++) { const a = Math.PI + (i / 10) * Math.PI; add(cap(0.019, 0.2), hairM, Math.cos(a) * headR * 0.98, headY - 0.06, Math.sin(a) * headR * 0.8 - 0.02); } break;
		case 'braids': { hairCap(headR * 1.04, Math.PI / 1.9); const back = add(new THREE.CylinderGeometry(headR * 0.98, headR * 1.02, 0.3, 18, 1, true, Math.PI * 0.5, Math.PI), hairM, 0, headY - 0.13, -0.01); (back.material as THREE_NS.Material).side = THREE.DoubleSide; for (let i = 0; i < 9; i++) { const a = Math.PI * 1.08 + (i / 8) * Math.PI * 0.84; add(cap(0.02, 0.3), hairM, Math.cos(a) * headR * 1.0, headY - 0.13, Math.sin(a) * headR * 0.85 - 0.01); } break; }
		case 'cornrows': {
			hairCap(headR * 1.02, Math.PI / 2.1);
			// rows from the hairline to the nape, each hugging the scalp at its own width
			if (hi && !hatOn) for (let i = -3; i <= 3; i++) {
				const x = i * 0.034, r = Math.sqrt((headR * 1.02) ** 2 - x * x) + 0.002;
				const t = add(new THREE.TorusGeometry(r, 0.009, 5, 22, Math.PI - 0.15), hairM, x, headY + 0.008, -0.005);
				t.rotation.set(0, Math.PI / 2, -0.15);
			}
			break;
		}
		case 'bun': hairCap(headR * 1.03, Math.PI / 2); if (!hatOn) add(sph(0.075, 12, 10), hairM, 0, headY + headR * 1.08, -0.05); break;
		case 'ponytail': hairCap(headR * 1.03, Math.PI / 2); add(cap(0.04, 0.16), hairM, 0, headY - 0.04, -headR * 1.05).rotation.x = 0.3; break;
		case 'long': { hairCap(headR * 1.05, Math.PI / 1.8); const back = add(new THREE.CylinderGeometry(headR * 1.02, headR * 1.12, 0.36, 22, 1, true, Math.PI * 0.42, Math.PI * 1.16), hairM, 0, headY - 0.13, -0.01); (back.material as THREE_NS.Material).side = THREE.DoubleSide; break; }
		case 'gele': {
			// under a hat, the gele comes off: short hair shows instead
			if (!gele) { hairCap(headR * 1.03, Math.PI / 2.1); break; }
			const gm = toon(look.topColor, topTex);
			const base = add(new THREE.CylinderGeometry(headR * 1.08, headR * 1.0, 0.11, 18), gm, 0, headY + 0.1, -0.01);
			base.rotation.x = -0.15;
			for (const [x, y, rz, w] of [[0, 0.22, 0.2, 0.48], [0.04, 0.27, -0.35, 0.38], [-0.08, 0.25, 0.6, 0.3]] as [number, number, number, number][]) {
				const fold = add(new THREE.BoxGeometry(w, 0.1, 0.18), gm, x, headY + y - 0.04, -0.02);
				fold.rotation.z = rz;
				fold.rotation.x = -0.25;
			}
			break;
		}
		case 'durag': {
			const d = hairCap(headR * 1.05, Math.PI / 2, headY + 0.008, -0.1);
			d.material = toon(look.topColor);
			for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.035, 0.16, 0.012), d.material as THREE_NS.Material, s * 0.022, headY - 0.06, -headR * 1.02).rotation.x = 0.12;
			break;
		}
	}

	// --- hats
	if (hat === 'cap') {
		hairCap(headR * 1.08, Math.PI / 2.2, headY + 0.03).material = toon('#1d2433');
		add(new THREE.BoxGeometry(0.2, 0.018, 0.14), toon('#1d2433'), 0, headY + 0.09, headR * 0.95).rotation.x = 0.12;
	} else if (hat === 'beanie') {
		const b = hairCap(headR * 1.1, Math.PI / 2.0, headY + 0.03, -0.05);
		b.material = toon(winterCoat && look.hat === 'none' ? '#be123c' : '#334155');
		b.scale.y = 1.15;
		add(sph(0.04, 8, 6), white, 0, headY + headR * 1.25, -0.01);
		add(new THREE.TorusGeometry(headR * 1.05, 0.025, 6, 22), b.material as THREE_NS.Material, 0, headY + 0.05, 0).rotation.x = Math.PI / 2 - 0.08;
	} else if (hat === 'fila') {
		const fm = toon(look.topColor, topTex);
		add(new THREE.CylinderGeometry(headR * 1.0, headR * 1.05, 0.1, 20), fm, 0, headY + 0.13, -0.01);
		const crown = add(sph(headR * 1.0, 18, 12), fm, 0.035, headY + 0.17, -0.01);
		crown.scale.set(1.08, 0.5, 1.0);
		crown.rotation.z = -0.3;
	} else if (hat === 'bucket') {
		const bm = toon('#f3efe4');
		const crown = add(sph(headR * 1.05, 18, 12), bm, 0, headY + 0.08, 0);
		crown.scale.set(1, 0.72, 1);
		const brim = add(new THREE.CylinderGeometry(headR * 1.05, headR * 1.5, 0.07, 22, 1, true), bm, 0, headY + 0.05, 0);
		(brim.material as THREE_NS.Material).side = THREE.DoubleSide;
	} else if (hat === 'crown') {
		const gold = toon('#e5b53a');
		add(new THREE.CylinderGeometry(headR * 0.85, headR * 0.9, 0.08, 16, 1, true), gold, 0, headY + 0.2, 0).material.side = THREE.DoubleSide;
		for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add(new THREE.ConeGeometry(0.025, 0.07, 6), gold, Math.cos(a) * headR * 0.85, headY + 0.27, Math.sin(a) * headR * 0.85); }
		if (hi) add(sph(0.022, 8, 6), basic('#dc2626'), 0, headY + 0.2, headR * 0.86);
	}

	if (wrap) {
		// the hijab: a shell over the head a little behind it, so the face comes out of it in an oval from the brow to
		// the chin (the ears and the jaw's sides stay under it), and the cloth from under the jaw falling over the
		// shoulders; the khimar falls further, over the back
		const hc = look.hijabColor ?? HIJAB_DEFAULT;
		const hjM = toon(hc, look.hijabFabric && look.hijabFabric !== 'plain' && typeof document !== 'undefined' ? fabricTexture(THREE, look.hijabFabric, hc) : undefined);
		const shellH = add(sph(headR * 1.07, 40, 30), hjM, 0, headY - 0.01, -0.026);
		shellH.scale.set(1.04, 1.04, 1);
		into = g;
		const long = hat === 'khimar';
		const neckTop = headY - headR * 0.78;
		const drapeBot = long ? torsoY - 0.02 : shoulderY - 0.07;
		const drape = add(new THREE.CylinderGeometry(headR * 0.7, long ? torsoW + 0.075 : torsoW + 0.06, neckTop - drapeBot, 22, 1, true), hjM, 0, (neckTop + drapeBot) / 2, -0.02);
		drape.scale.set(1, 1, 0.82);
		(drape.material as THREE_NS.Material).side = THREE.DoubleSide;
		into = hg;
	}
	if (board) {
		// mortarboard: a skull cap over the hair, the board on top, a gold tassel
		const bm = toon('#111827');
		hairCap(headR * 1.09, Math.PI / 2.4, headY + 0.03, -0.1).material = bm;
		add(new THREE.BoxGeometry(0.4, 0.02, 0.4), bm, 0, headY + 0.225, 0).rotation.y = Math.PI / 4;
		add(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 4), toon('#e5b53a'), 0.2, headY + 0.155, 0.05);
	}
	into = g;
	// --- glasses
	if (hi && look.glasses !== 'noGlasses') {
		// rigid frames just in front of the eyes, with arms back to the ears
		const eyeY = headY + 0.015, gz = faceZ(0.068, 0.015) + 0.018;
		const fm = look.glasses === 'shades' ? toon('#111827') : toon('#1f2937');
		for (const s of [-1, 1]) {
			if (look.glasses === 'round') add(new THREE.TorusGeometry(0.038, 0.006, 6, 16), fm, s * 0.068, eyeY, gz);
			else if (look.glasses === 'square') {
				for (const [w, h, dx, dy] of [[0.078, 0.009, 0, 0.028], [0.078, 0.009, 0, -0.028], [0.009, 0.056, 0.035, 0], [0.009, 0.056, -0.035, 0]] as [number, number, number, number][]) add(new THREE.BoxGeometry(w, h, 0.008), fm, s * 0.068 + dx, eyeY + dy, gz);
			}
			else add(new THREE.BoxGeometry(0.08, 0.045, 0.01), basic('#0b0f19'), s * 0.068, eyeY, gz + 0.002);
			const ax = s * 0.106, bx = s * headR * hsx * 1.01, az = gz - 0.004, bz = -0.01;
			const len = Math.hypot(bx - ax, bz - az);
			add(new THREE.BoxGeometry(0.006, 0.007, len), fm, (ax + bx) / 2, eyeY + 0.008, (az + bz) / 2).rotation.y = Math.atan2(bx - ax, bz - az);
		}
		add(new THREE.BoxGeometry(0.04, 0.007, 0.008), fm, 0, eyeY + 0.005, gz + 0.002);
	}
	// --- jewellery
	if (hi && look.jewelry === 'chain' && !wrap) add(new THREE.TorusGeometry(0.075, 0.012, 6, 22), toon('#e5b53a'), 0, neckY - 0.04, 0.03).rotation.x = Math.PI / 2 - 0.5;
	if (hi && look.jewelry === 'beads' && !wrap) for (const r of [0.07, 0.082]) add(new THREE.TorusGeometry(r, 0.012, 6, 22), toon('#e11d48'), 0, neckY - 0.03 - (r - 0.07), 0.025).rotation.x = Math.PI / 2 - 0.45;
	if (hi && look.jewelry === 'earrings' && !wrap) for (const s of [-1, 1]) add(sph(0.014, 8, 6), toon('#e5b53a'), s * headR * 0.98 * hsx, headY - 0.04, 0);

	// --- winter: shivering breath if you never bought the coat
	// soft puffs that leave the mouth and drift out past the cheek (the stage animates them)
	if (winterCold && typeof document !== 'undefined') {
		for (const [i, x, y, z, size, alpha] of [[0, 0.04, -0.105, 0.05, 0.05, 0.45], [1, 0.14, -0.1, 0.1, 0.08, 0.5], [2, 0.25, -0.085, 0.12, 0.1, 0.4]] as const) {
			const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(THREE), transparent: true, opacity: alpha, depthWrite: false }));
			p.name = 'breath';
			p.position.set(x, headY + y, fz + z);
			p.scale.setScalar(size);
			p.userData = { base: p.position.clone(), phase: i / 3, size, alpha: alpha * 1.3 };
			g.add(p);
		}
	}
	g.userData.cold = winterCold;
	g.scale.setScalar(opts.scale ?? 1);
	return g;
}

/**
 * Crowd figure for the live map: the same silhouette, colours, hair, hats and outfit read at a
 * distance, a few thousand vertices merged into a single draw call. It follows the same rules as
 * the full figure: the coat swaps in a puffer and boots, a hat replaces the gele, the gown brings
 * its mortarboard, and a figure without a coat hugs itself in the cold.
 */
function buildLite(THREE: Three, look: Look, opts: BuildOpts) {
	const grad = gradientMap(THREE);
	const g = new THREE.Group();
	const mats = new Map<string, THREE_NS.MeshToonMaterial>();
	const mat = (hexc: string) => { let m = mats.get(hexc); if (!m) { m = new THREE.MeshToonMaterial({ color: parseInt(hexc.slice(1), 16), gradientMap: grad }); mats.set(hexc, m); } return m; };
	const add = (geo: THREE_NS.BufferGeometry, m: THREE_NS.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
		const mesh = new THREE.Mesh(geo, m);
		mesh.position.set(x, y, z);
		mesh.scale.set(sx, sy, sz);
		g.add(mesh);
		return mesh;
	};
	const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 3, 8);
	const sph = (r: number, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);
	const shell = (r: number, theta: number) => new THREE.SphereGeometry(r, 12, 5, 0, Math.PI * 2, 0, theta);
	/** a capsule from a to b */
	const limb = (r: number, m: THREE_NS.Material, a: [number, number, number], b: [number, number, number]) => {
		const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
		const mesh = add(cap(r, Math.max(0.01, d.length() - r)), m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
		mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
		return mesh;
	};
	const f = look.body === 'f';
	const coatOn = !!opts.winter && !!opts.coat, cold = !!opts.winter && !opts.coat;
	const swapTop = coatOn && look.top !== 'puffer' && look.top !== 'designer';
	const topKey = swapTop ? 'puffer' : look.top;
	const hat = coatOn && look.hat === 'none' && look.hair !== 'gele' ? 'beanie' : look.hat;
	const gele = look.hair === 'gele' && hat === 'none';
	const board = topKey === 'gown' && hat === 'none' && look.hair !== 'gele';
	const hatOn = hat !== 'none' || board;
	const wrap = isWrap(hat);
	const skinHex = SKIN[look.skin] ?? SKIN[3];
	const skin = mat(skinHex), top = mat(swapTop ? '#334155' : look.topColor), bot = mat(look.bottomColor), hair = mat(look.hairColor);
	const shoesKey = coatOn ? 'boots' : look.shoes;
	const shoe = opts.barefoot ? skin : mat(shoesKey === 'sneakers' ? '#f3f4f6' : shoesKey === 'jordans' ? '#dc2626' : shoesKey === 'heels' ? '#be123c' : shoesKey === 'boots' ? '#5b3a1e' : '#3f2a1d');
	const long = ['dress', 'agbada', 'senator', 'gown'].includes(topKey) || look.bottom === 'iro';
	const bare = look.bottom === 'shorts' || look.bottom === 'skirt' || topKey === 'dress';
	const torsoW = f ? 0.125 : 0.14;
	const sleeve = topKey === 'singlet' ? skin : top;
	for (const s of [-1, 1]) {
		add(cap(0.052, 0.2), bare ? skin : topKey === 'gown' ? mat('#1f2937') : bot, s * 0.065, 0.19, 0);
		add(cap(0.05, 0.08), shoe, s * 0.065, 0.04, 0.03).rotation.x = Math.PI / 2;
		if (cold) {
			// arms wrapped round the chest
			limb(0.042, sleeve, [s * (torsoW + 0.03), 0.66, 0], [s * (torsoW - 0.01), 0.5, 0.07]);
			limb(0.04, sleeve, [s * (torsoW - 0.01), 0.5, 0.08], [-s * 0.05, 0.56 + s * 0.02, 0.12]);
		} else {
			add(cap(0.042, 0.17), sleeve, s * (torsoW + 0.035), 0.55, 0).rotation.z = s * 0.12;
			add(sph(0.04, 8, 6), skin, s * (torsoW + 0.05), 0.42, 0);
		}
	}
	if (look.jewelry === 'rolex' && !cold) add(new THREE.TorusGeometry(0.044, 0.013, 4, 10), mat('#d4af37'), torsoW + 0.047, 0.47, 0).rotation.x = Math.PI / 2;
	add(cap(torsoW, 0.14), top, 0, 0.53, 0, topKey === 'puffer' ? 1.12 : 1, 1, topKey === 'puffer' ? 0.9 : 0.78);
	if (long) add(new THREE.CylinderGeometry(0.13, topKey === 'agbada' ? 0.26 : 0.18, 0.3, 10, 1, true), ['dress', 'agbada', 'senator', 'gown'].includes(topKey) ? top : bot, 0, 0.24, 0, 1, 1, 0.8);
	if (topKey === 'agbada') add(new THREE.CylinderGeometry(torsoW + 0.05, 0.27, 0.5, 12, 1, true), top, 0, 0.44, 0, 1.25, 1, 0.62);
	// neck and head
	add(new THREE.CylinderGeometry(0.05, 0.055, 0.08, 8), skin, 0, 0.76, 0);
	const hsx = look.face === 'oval' ? 0.93 : look.face === 'square' ? 1.03 : 1, hsy = look.face === 'oval' ? 1.07 : look.face === 'square' ? 0.97 : 1;
	add(sph(0.185, 12, 10), skin, 0, 0.94, 0, hsx, hsy, 0.95);
	for (const s of [-1, 1]) add(sph(0.028, 5, 4), mat('#ffffff'), s * 0.068, 0.955, 0.162, 1, 1.1, 0.5);
	for (const s of [-1, 1]) add(sph(0.016, 5, 4), mat('#2b1a10'), s * 0.068, 0.952, 0.175, 1, 1, 0.5);
	// hair, scaled with the head like the full figure
	const hy = 0.948;
	const hairShell = (r: number, theta: number, m: THREE_NS.Material = hair, y = hy, tilt = -0.18) => { const h = add(shell(r, theta), m, 0, y, -0.005, hsx, hsy, 1); h.rotation.x = tilt; return h; };
	const h = wrap ? 'bald' : look.hair;
	if (wrap) {
		// the hijab: a shell over the head behind the face, the cloth over the shoulders (the khimar's down the back)
		const hm_ = mat(look.hijabColor ?? HIJAB_DEFAULT);
		add(sph(0.198, 12, 10), hm_, 0, 0.94, -0.026, 1.04 * hsx, 1.04 * hsy, 1);
		const bot_ = hat === 'khimar' ? 0.51 : 0.62;
		add(new THREE.CylinderGeometry(0.13, torsoW + (hat === 'khimar' ? 0.075 : 0.06), 0.796 - bot_, 12, 1, true), hm_, 0, (0.796 + bot_) / 2, -0.02, 1, 1, 0.82);
	} else if (gele) {
		const gm = mat(look.topColor);
		add(new THREE.CylinderGeometry(0.2, 0.185, 0.11, 10), gm, 0, 1.04, -0.01, hsx, 1, 1).rotation.x = -0.15;
		add(new THREE.BoxGeometry(0.46, 0.1, 0.18), gm, 0, 1.12, -0.02).rotation.z = 0.2;
		add(new THREE.BoxGeometry(0.34, 0.1, 0.18), gm, 0.04, 1.17, -0.02).rotation.z = -0.35;
	} else if (h === 'durag') hairShell(0.194, Math.PI / 2, mat(look.topColor), hy, -0.1);
	else if (h !== 'bald') hairShell(h === 'curls' ? 0.197 : 0.192, h === 'long' || h === 'locs' || h === 'braids' ? Math.PI / 1.9 : Math.PI / 2.1);
	if (!hatOn && !wrap) {
		if (h === 'afro') add(sph(0.27, 12, 9), hair, 0, 1.04, -0.1, 1.05, 0.88, 0.82);
		if (h === 'puff') add(sph(0.14, 8, 6), hair, 0, 0.94 + 0.194 * hsy, -0.05);
		if (h === 'bun') add(sph(0.075, 8, 6), hair, 0, 0.94 + 0.2 * hsy, -0.05);
		if (h === 'curls') for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add(sph(0.05, 6, 4), hair, Math.cos(a) * 0.15, 1.06, Math.sin(a) * 0.14 - 0.02); }
	}
	if (h === 'long' || h === 'braids' || h === 'locs') add(new THREE.CylinderGeometry(0.19, h === 'long' ? 0.205 : 0.19, h === 'locs' ? 0.22 : 0.32, 12, 1, true, Math.PI * 0.42, Math.PI * 1.16), hair, 0, h === 'locs' ? 0.87 : 0.81, -0.01, hsx, 1, 1);
	if (h === 'ponytail') add(cap(0.04, 0.12), hair, 0, 0.9, -0.195).rotation.x = 0.3;
	// hats
	const hm = (hexc: string) => mat(hexc);
	if (hat === 'cap') {
		hairShell(0.2, Math.PI / 2.2, hm('#1d2433'), 0.97);
		add(new THREE.BoxGeometry(0.2, 0.018, 0.14), hm('#1d2433'), 0, 1.03, 0.176).rotation.x = 0.12;
	} else if (hat === 'beanie') {
		hairShell(0.204, Math.PI / 2, hm(coatOn && look.hat === 'none' ? '#be123c' : '#334155'), 0.97, -0.05).scale.y = 1.15 * hsy;
		add(sph(0.04, 6, 4), hm('#ffffff'), 0, 0.94 + 0.23 * hsy, -0.01);
	} else if (hat === 'fila') {
		const fm = hm(look.topColor);
		add(new THREE.CylinderGeometry(0.185, 0.194, 0.1, 10), fm, 0, 1.07, -0.01, hsx, 1, 1);
		add(sph(0.185, 10, 6), fm, 0.035, 1.11, -0.01, 1.08 * hsx, 0.5, 1).rotation.z = -0.3;
	} else if (hat === 'bucket') {
		const bm = hm('#f3efe4');
		add(sph(0.194, 10, 6), bm, 0, 1.02, 0, hsx, 0.72, 1);
		add(new THREE.CylinderGeometry(0.194, 0.28, 0.07, 12, 1, true), bm, 0, 0.99, 0, hsx, 1, 1);
	} else if (hat === 'crown') {
		const gold = hm('#e5b53a');
		add(new THREE.CylinderGeometry(0.157, 0.167, 0.08, 10, 1, true), gold, 0, 1.14, 0);
		for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + Math.PI / 2; add(new THREE.ConeGeometry(0.028, 0.07, 5), gold, Math.cos(a) * 0.157, 1.21, Math.sin(a) * 0.157); }
	}
	if (board) {
		const bm = hm('#111827');
		hairShell(0.202, Math.PI / 2.4, bm, 0.97, -0.1);
		add(new THREE.BoxGeometry(0.4, 0.02, 0.4), bm, 0, 1.165, 0).rotation.y = Math.PI / 4;
	}
	// shades and frames, chains and beads
	if (look.glasses === 'shades') add(new THREE.BoxGeometry(0.17, 0.045, 0.02), hm('#0b0f19'), 0, 0.955, 0.178);
	else if (look.glasses !== 'noGlasses') add(new THREE.BoxGeometry(0.17, 0.012, 0.012), hm('#1f2937'), 0, 0.985, 0.178);
	if ((look.jewelry === 'chain' || look.jewelry === 'beads') && !wrap) add(new THREE.TorusGeometry(0.075, 0.014, 4, 12), hm(look.jewelry === 'chain' ? '#e5b53a' : '#e11d48'), 0, 0.72, 0.03).rotation.x = Math.PI / 2 - 0.5;
	g.updateMatrixWorld(true);
	const merged = mergeFigure(THREE, g, grad);
	merged.userData.cold = cold;
	merged.scale.setScalar(opts.scale ?? 1);
	return merged;
}

/** bakes every part's colour into one vertex-coloured mesh: a crowd figure becomes a single draw call */
function mergeFigure(THREE: Three, g: THREE_NS.Group, grad: THREE_NS.DataTexture) {
	g.updateMatrixWorld(true);
	const pos: number[] = [], nor: number[] = [], col: number[] = [];
	const nm = new THREE.Matrix3();
	g.traverse((o) => {
		const mesh = o as THREE_NS.Mesh;
		if (!mesh.isMesh) return;
		const mat = mesh.material as THREE_NS.MeshToonMaterial;
		if (mat.transparent) return;
		const c = mat.map && mat.userData.flat ? new THREE.Color(mat.userData.flat as string) : mat.color;
		const geo = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone());
		geo.applyMatrix4(mesh.matrixWorld);
		nm.getNormalMatrix(mesh.matrixWorld);
		const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
		for (let i = 0; i < p.count; i++) {
			pos.push(p.getX(i), p.getY(i), p.getZ(i));
			if (n) { const v = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); } else nor.push(0, 1, 0);
			col.push(c.r, c.g, c.b);
		}
		geo.dispose();
	});
	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
	geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
	const out = new THREE.Group();
	out.add(new THREE.Mesh(geo, new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: grad, side: THREE.DoubleSide })));
	g.traverse((o) => { const m = o as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void } }; m.geometry?.dispose(); m.material?.dispose(); });
	return out;
}
