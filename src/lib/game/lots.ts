/**
 * Lots (docs/CITY-ALIVE-SPEC.md §2, §3, §10.2): the generic buildings of every city map made usable from data.
 * The frozen registry (lots/<city>.json, cut by scripts/lots/build.ts) gives each filler building a stable id,
 * a category and its spot; everything else here is a pure function of the lot: what it offers (existing keys at
 * existing prices, plus the four lot services of §3.6), its name, sign, keeper and line, its hours, its interior.
 * Pure: no DOM, no three. Imports config, money, avatar, places and the registry files (never location.ts or
 * interiors.ts at run time: they import this module).
 */
import { ABROAD_FOOD, ABROAD_JOBS, ABROAD_LEISURE, CRIMES, HOUR, ITEMS, LAGOS_UTC_OFFSET_MS, M, NG_JOBS, TRANSPORT } from './config';
import { POLICE_LOT_IDS } from './policeLots';
import { hash32, lagosDay } from './money';
import { normalizeLook, randomLook, type Look } from './avatar';
import { PLACES, type Widget } from './places';
import { CITY_TRANSFORMS } from './geo/cities';
import { unproject } from './geo/transform';
import { isNgCity, type City, type Currency } from './types';
import type { InteriorDef, SpotAt } from './interiors';
import type { SimClip, SlotName } from '../sim/contract';
import type { HomeBinding, Lot, LotCat, LotCatDef, LotId, LotOffer, LotService, LotServiceKey, Sector } from './lotTypes';
import lagosReg from './lots/lagos.json';
import abujaReg from './lots/abuja.json';
import phReg from './lots/ph.json';
import londonReg from './lots/london.json';
import torontoReg from './lots/toronto.json';
import houstonReg from './lots/houston.json';

export type { HomeBinding, Lot, LotCat, LotCatDef, LotId, LotOffer, LotService, LotServiceKey, Sector } from './lotTypes';

const CITIES: readonly City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
const own = <T>(t: Record<string, T> | undefined, k: string | undefined): T | undefined => (t && k && Object.hasOwn(t, k) ? t[k] : undefined);
const per = <T>(f: (c: City) => T): Record<City, T> => Object.fromEntries(CITIES.map((c) => [c, f(c)])) as Record<City, T>;
const same = (s: string) => per(() => s);

/** a lot service a Lagos day (all four together), on top of each one's cooldown (§3.6) */
export const LOT = { maxPerDay: 6 } as const;
export const LOT_ID_RE = /^b-[0-9a-z]{5}$/;
export const LOT_CAT_KEYS: readonly LotCat[] = ['house', 'compound', 'flats', 'tower', 'kiosk', 'eatery', 'grill', 'market', 'pharmacy', 'salon', 'barber', 'tailor', 'phone', 'money', 'bank', 'bar', 'carLot', 'gym', 'laundry', 'clinic', 'school', 'church', 'mosque', 'office', 'officeTower', 'hotel', 'police'];
/** the registry's flag bits (§2.1) */
export const LOT_FLAG = { front: 1, core: 2, market: 4, hq: 8, wealthy: 16 } as const;

// ---------------------------------------------------------------- what each category offers (§3.2)

const EMPTY = (): LotOffer => ({ eat: [], leisure: [], buy: [], clothesAt: null, clothesFabric: false, furnitureAt: null, widgets: [], services: [], crimes: [], jobs: [] });
type OfferIn = Partial<LotOffer>;
/** the offer of a category in each city: `ng` and `abroad` defaults, then the city's own entry on top */
const offers = (o: { all?: OfferIn; ng?: OfferIn; abroad?: OfferIn } & Partial<Record<City, OfferIn>>): Record<City, LotOffer> =>
	per((c) => ({ ...EMPTY(), ...o.all, ...(isNgCity(c) ? o.ng : o.abroad), ...o[c] }));
/** proxies (§3.2): the venue whose clothes and furniture a market or tailor lot sells */
const STREET_PROXY: Record<City, string> = { lagos: 'balogun', abuja: 'wuse', ph: 'aba', london: 'peckham', toronto: 'brampton', houston: 'alief' };
const FURN_PROXY: Record<City, string> = { lagos: 'balogun', abuja: 'wuse', ph: 'creekRoad', london: 'peckham', toronto: 'brampton', houston: 'alief' };

export const LOT_CATS: Record<LotCat, LotCatDef> = {
	house: { emoji: '🏠', label: { lagos: 'House', abuja: 'House', ph: 'House', london: 'Terraced house', toronto: 'Detached house', houston: 'Family home' }, kits: ['suburban'], residential: true, offer: offers({}) },
	compound: { emoji: '🏘️', label: { lagos: 'Compound', abuja: 'Compound', ph: 'Compound', london: 'House share', toronto: 'Rooming house', houston: 'Rooming house' }, kits: ['suburban'], residential: true, offer: offers({}) },
	flats: { emoji: '🏢', label: { lagos: 'Block of flats', abuja: 'Estate flats', ph: 'Block of flats', london: 'Flats', toronto: 'Low-rise condo', houston: 'Apartments' }, kits: ['commercial'], residential: true, offer: offers({}) },
	tower: { emoji: '🏙️', label: { lagos: 'Residential tower', abuja: 'Residential tower', ph: 'Residential tower', london: 'Council tower', toronto: 'Condo tower', houston: 'Apartment tower' }, kits: ['tall'], residential: true, offer: offers({}) },
	kiosk: {
		emoji: '🏪',
		label: { lagos: 'Provisions shop', abuja: 'Provisions shop', ph: 'Supermarket', london: 'Food & wine', toronto: 'Variety store', houston: 'Food mart' },
		kits: ['commercial'],
		interior: { template: 'shop', ng: 'supermarket', abroad: 'supermarket' },
		hours: { ng: { from: 7, to: 22 }, abroad: { from: 7, to: 22 } },
		offer: offers({ all: { jobs: ['street'] }, abroad: { crimes: ['shoplift'] }, lagos: { eat: ['bread'] }, abuja: { eat: ['tea', 'fura'] }, ph: { eat: ['boli'] }, london: { eat: ['snackLdn'], buy: ['pass'] }, toronto: { eat: ['snackTo'], buy: ['pass'] }, houston: { eat: ['snackHou'] } })
	},
	eatery: {
		emoji: '🍲',
		label: { lagos: 'Buka', abuja: 'Masa spot', ph: 'Chop bar', london: 'Takeaway', toronto: 'Restaurant', houston: 'Restaurant' },
		kits: ['commercial'],
		interior: { template: 'restaurant', ng: 'buka', abroad: 'cafe' },
		hours: { ng: { from: 7, to: 20 }, abroad: { from: 8, to: 21 } },
		offer: offers({ all: { jobs: ['food'] }, lagos: { eat: ['amala', 'mamaput'] }, abuja: { eat: ['masa'] }, ph: { eat: ['native'] }, london: { eat: ['chips', 'jollofLdn'] }, toronto: { eat: ['jollof', 'shawarma'] }, houston: { eat: ['bbq', 'taco'] } })
	},
	grill: {
		emoji: '🍢',
		label: { lagos: 'Suya spot', abuja: 'Suya spot', ph: 'Bole spot', london: 'Grill', toronto: 'Jerk & shawarma grill', houston: 'BBQ & tacos' },
		kits: ['commercial'],
		interior: { template: 'restaurant', ng: 'grill', abroad: 'grill' },
		hours: { ng: { from: 16, to: 2 }, toronto: { from: 11, to: 2 }, houston: { from: 11, to: 22 }, abroad: { from: 11, to: 22 } },
		offer: offers({ all: { jobs: ['food'] }, lagos: { eat: ['suya', 'boli'] }, abuja: { eat: ['suya', 'kilishi'] }, ph: { eat: ['bole', 'boli'] }, toronto: { eat: ['shawarma', 'jerk'] }, houston: { eat: ['taco', 'bbq'] } })
	},
	market: {
		emoji: '🧺',
		label: { lagos: 'Market stalls', abuja: 'Market stalls', ph: 'Market stalls', london: 'African & Caribbean store', toronto: 'African & Caribbean store', houston: 'African & Caribbean store' },
		kits: ['commercial'],
		interior: { template: 'shop', ng: 'market', abroad: 'supermarket' },
		hours: { ng: { from: 7, to: 19 }, abroad: { from: 9, to: 20 } },
		offer: per((c) => ({
			...EMPTY(),
			jobs: ['street'],
			clothesAt: STREET_PROXY[c],
			furnitureAt: FURN_PROXY[c],
			...(isNgCity(c) ? { leisure: ['haggle'], crimes: ['pickpocket'] } : {}),
			// abroad: the store's hot counter where a generic lot food fits it (London takeaway jollof, Toronto patties)
			eat: c === 'lagos' ? ['bread', 'mamaput'] : c === 'abuja' ? ['masa', 'kilishi'] : c === 'ph' ? ['native'] : c === 'london' ? ['jollofLdn'] : c === 'toronto' ? ['snackTo'] : []
		}))
	},
	pharmacy: {
		emoji: '💊',
		label: { lagos: 'Chemist', abuja: 'Pharmacy', ph: 'Patent medicine store', london: 'Pharmacy', toronto: 'Pharmacy', houston: 'Pharmacy' },
		kits: ['commercial'],
		interior: { template: 'shop', ng: 'electronics', abroad: 'electronics' },
		hours: { ng: { from: 8, to: 21 }, abroad: { from: 8, to: 21 } },
		offer: offers({ all: { services: ['meds'], jobs: ['health'] }, ng: { buy: ['insurance'] } })
	},
	salon: {
		emoji: '💇🏾‍♀️',
		label: same('Hair salon'),
		kits: ['commercial'],
		interior: { template: 'shop', ng: 'salon', abroad: 'salon' },
		hours: { ng: { from: 8, to: 20 }, abroad: { from: 8, to: 20 } },
		offer: offers({ all: { services: ['groom'], jobs: ['beauty'] }, lagos: { leisure: ['freshcut'], services: [] } })
	},
	barber: {
		emoji: '💈',
		label: { lagos: 'Barbing saloon', abuja: 'Barbing salon', ph: 'Barbing saloon', london: 'Barbershop', toronto: 'Barbershop', houston: 'Barbershop' },
		kits: ['commercial'],
		interior: { template: 'shop', ng: 'salon', abroad: 'salon' },
		hours: { ng: { from: 8, to: 21 }, abroad: { from: 8, to: 21 } },
		offer: offers({ all: { services: ['groom'], jobs: ['beauty'] } })
	},
	tailor: {
		emoji: '🧵',
		label: { lagos: 'Tailor', abuja: 'Tailor', ph: 'Fashion designer', london: 'African fabrics', toronto: 'Fabrics & tailoring', houston: 'African boutique' },
		kits: ['commercial'],
		interior: { template: 'shop', ng: 'salon', abroad: 'salon' },
		hours: { ng: { from: 9, to: 19 }, abroad: { from: 9, to: 19 } },
		// clothesFabric: every WARDROBE piece with `fabric: true` sold anywhere in the city; clothesAt is the street proxy the panel opens on
		offer: per((c) => ({ ...EMPTY(), clothesAt: STREET_PROXY[c], clothesFabric: true }))
	},
	phone: {
		emoji: '📱',
		label: same('Phone shop'),
		kits: ['commercial'],
		interior: { template: 'shop', ng: 'electronics', abroad: 'electronics' },
		hours: { ng: { from: 9, to: 19 }, abroad: { from: 9, to: 19 } },
		offer: offers({ ng: { buy: ['phone', 'laptop', 'decks'], jobs: ['tech'] } })
	},
	money: {
		emoji: '💳',
		label: { lagos: 'POS & bet kiosk', abuja: 'POS kiosk', ph: 'POS point', london: 'Money transfer', toronto: 'Money transfer', houston: 'Money transfer' },
		kits: ['commercial'],
		interior: { template: 'counter', ng: 'remit', abroad: 'remit' },
		hours: { ng: { from: 7, to: 21 }, abroad: { from: 9, to: 20 } },
		offer: offers({ all: { jobs: ['street'] }, ng: { widgets: ['bet'], crimes: ['posScam'] }, abroad: { widgets: ['send'] } })
	},
	bank: {
		emoji: '🏦',
		label: same('Bank'),
		kits: ['commercial', 'tall'],
		interior: { template: 'counter', ng: 'bank', abroad: 'bank' },
		hours: { ng: { from: 8, to: 16, days: [1, 2, 3, 4, 5] }, abroad: { from: 8, to: 16, days: [1, 2, 3, 4, 5] } },
		offer: offers({ all: { widgets: ['bank'], jobs: ['finance'] }, ng: { buy: ['ican'] } })
	},
	bar: {
		emoji: '🍺',
		label: { lagos: 'Viewing centre', abuja: 'Viewing centre', ph: 'Pepper soup joint', london: 'Pub', toronto: 'Sports bar', houston: 'Icehouse' },
		kits: ['commercial'],
		interior: { template: 'lounge', ng: 'viewing', abroad: 'viewing' },
		hours: { ng: { from: 12, to: 2 }, london: { from: 11, to: 23 }, abroad: { from: 11, to: 2 } },
		// `match` is a Lagos key only (Abuja and PH have no viewing-centre leisure in config): their bars sell food and the bet panel
		offer: offers({ all: { jobs: ['food', 'security'] }, ng: { widgets: ['bet'] }, lagos: { eat: ['suya'], leisure: ['match'] }, abuja: { eat: ['suya'] }, ph: { eat: ['native'] }, london: { leisure: ['pub'] }, toronto: { leisure: ['patio'] }, houston: { eat: ['bbq'] } })
	},
	carLot: {
		emoji: '🚗',
		label: { lagos: 'Tokunbo car lot', abuja: 'Car lot', ph: 'Car lot', london: 'Used cars', toronto: 'Used cars', houston: 'Used cars' },
		kits: ['commercial'],
		interior: { template: 'shop', ng: 'showroom', abroad: 'showroom' },
		hours: { ng: { from: 9, to: 18 }, abroad: { from: 9, to: 18 } },
		offer: offers({ all: { widgets: ['cars'], jobs: ['street'] } })
	},
	gym: {
		emoji: '🏋️',
		label: same('Gym'),
		kits: ['commercial'],
		interior: { template: 'gym', ng: 'gym', abroad: 'gym' },
		hours: { ng: { from: 5, to: 22 }, abroad: { from: 5, to: 22 } },
		offer: offers({ all: { leisure: ['gym'] } })
	},
	laundry: {
		emoji: '🧺',
		label: { lagos: 'Dry cleaner', abuja: 'Dry cleaner', ph: 'Dry cleaner', london: 'Launderette', toronto: 'Laundromat', houston: 'Washateria' },
		kits: ['commercial'],
		interior: { template: 'counter', ng: 'remit', abroad: 'remit' },
		hours: { ng: { from: 7, to: 21 }, abroad: { from: 7, to: 21 } },
		offer: offers({ all: { services: ['wash'] } })
	},
	clinic: {
		emoji: '🩺',
		label: { lagos: 'Private clinic', abuja: 'Private clinic', ph: 'Private clinic', london: 'GP surgery', toronto: 'Walk-in clinic', houston: 'Urgent care' },
		kits: ['commercial'],
		interior: { template: 'counter', ng: 'hospital', abroad: 'hospital' },
		hours: { ng: { from: 8, to: 20 }, london: { from: 8, to: 18, days: [1, 2, 3, 4, 5] }, toronto: { from: 8, to: 20 }, houston: { from: 8, to: 22 } },
		offer: offers({ all: { jobs: ['health'] }, ng: { leisure: ['checkup'], buy: ['insurance'] }, abroad: { services: ['gp'] } })
	},
	school: {
		emoji: '📚',
		label: { lagos: 'Lesson centre', abuja: 'Academy', ph: 'Tutorial college', london: 'Library', toronto: 'Library', houston: 'Library' },
		kits: ['commercial', 'suburban'],
		interior: { template: 'classroom', ng: 'prep', abroad: 'prep' },
		hours: { ng: { from: 8, to: 16, days: [1, 2, 3, 4, 5] }, abroad: { from: 9, to: 20 } },
		offer: offers({ ng: { widgets: ['study'], jobs: ['education'] }, abroad: { jobs: ['street', 'food', 'security', 'finance', 'tech', 'health', 'energy'] } })
	},
	church: {
		emoji: '⛪',
		label: same('Church'),
		kits: ['suburban', 'commercial'],
		interior: { template: 'worship', ng: 'church', abroad: 'church' },
		hours: { ng: { from: 6, to: 21 }, abroad: { from: 6, to: 21 } },
		offer: offers({ ng: { leisure: ['worship'] }, abroad: { leisure: ['church'] } })
	},
	mosque: {
		emoji: '🕌',
		label: { lagos: 'Mosque', abuja: 'Mosque', ph: 'Mosque', london: 'Islamic centre', toronto: 'Islamic centre', houston: 'Mosque' },
		kits: ['suburban', 'commercial'],
		interior: { template: 'worship', ng: 'mosque', abroad: 'mosque' },
		hours: { ng: { from: 5, to: 22 }, abroad: { from: 5, to: 22 } },
		// Jumu'ah only at Lagos lot mosques: the Abuja and abroad keys describe their own mosque (§3.2, §16.5)
		offer: offers({ all: { leisure: ['worship'] }, lagos: { leisure: ['worship', 'jumuah'] } })
	},
	office: {
		emoji: '🏬',
		label: same('Office block'),
		kits: ['commercial'],
		interior: { template: 'office', ng: 'corporate', abroad: 'corporate' },
		hours: { ng: { from: 8, to: 18, days: [1, 2, 3, 4, 5] }, abroad: { from: 8, to: 18, days: [1, 2, 3, 4, 5] } },
		// sectors by place (lotOffer): finance, tech and media in the high-rise core, street and logistics elsewhere
		offer: offers({ all: { jobs: ['street', 'energy'] } })
	},
	officeTower: {
		emoji: '🏢',
		label: same('Corporate tower'),
		kits: ['tall'],
		interior: { template: 'office', ng: 'corporate', abroad: 'corporate' },
		hours: { ng: { from: 8, to: 18, days: [1, 2, 3, 4, 5] }, abroad: { from: 8, to: 18, days: [1, 2, 3, 4, 5] } },
		offer: offers({ all: { jobs: ['finance', 'tech', 'energy'] } })
	},
	hotel: {
		emoji: '🏨',
		label: same('Hotel'),
		kits: ['tall'],
		interior: { template: 'lounge', ng: 'hotel', abroad: 'hotel' },
		offer: offers({ lagos: { eat: ['brunch', 'shawarma'], leisure: ['cocktails'], jobs: ['food', 'security'] } })
	},
	// the police station (gc C): the front desk of a counter hall, benches and a notice board; open round the clock (no hours).
	// No registry row has this category: POLICE_LOT re-badges one existing office lot per city in decode()
	police: {
		emoji: '🚓',
		label: same('Police station'),
		kits: ['commercial'],
		interior: { template: 'counter', ng: 'govt', abroad: 'govt' },
		offer: offers({ all: { widgets: ['police'] } })
	}
};

/**
 * The police station of each city (gc C, 15 Oct): ONE existing low-rise office lot per city is re-badged to category
 * 'police' when the registry is decoded. The frozen registry files and every lot id stay exactly as cut (lot-rules
 * rebuilds them byte for byte); only the decoded category of these six lots differs. None is a core or head-office lot,
 * so none loses a job board it had.
 */
export const POLICE_LOT: Readonly<Record<City, LotId>> = POLICE_LOT_IDS;

// ---------------------------------------------------------------- the four lot services (§3.6)

export const LOT_SERVICES: Record<LotServiceKey, LotService> = {
	meds: {
		name: 'Meds',
		emoji: '💊',
		price: { NGN: M(3_500), GBP: M(6), CAD: M(8), USD: M(9) },
		fx: { energy: 8, vibes: 2 },
		fxAbroad: { energy: 6, vibes: 1 },
		cooldownKey: 'checkup',
		cooldownMs: 24 * HOUR,
		clip: 'talk',
		slot: 'counter',
		lines: ['{K} sold you paracetamol and a glucose drink.', '{K} counted out your tablets twice and wrote the dose on the pack.', '{K} said rest and water. Then sold you something anyway.']
	},
	gp: {
		name: 'See the GP',
		emoji: '🩺',
		price: { GBP: 990, CAD: M(12), USD: M(40) },
		fx: { energy: 8, vibes: 3 },
		cooldownKey: 'checkup',
		cooldownMs: 24 * HOUR,
		clip: 'sit',
		slot: 'bed',
		lines: ['{K} listened to your chest and said it is the weather.', '{K} checked your blood pressure. Twice. It is fine.', '{K} said fluids and sleep, and printed a leaflet.']
	},
	groom: {
		name: 'Haircut',
		emoji: '✂️',
		price: { NGN: M(3_000), GBP: M(15), CAD: M(25), USD: M(20) },
		fx: { hygiene: 15, vibes: 5 },
		cooldownKey: 'groom',
		cooldownMs: 24 * HOUR,
		clip: 'sit',
		slot: 'mirror',
		lines: ['{K} gave you a clean line-up. You look like money.', '{K} finished, held up the mirror, and waited for praise.', '{K} did your hair and told you everybody\'s business.']
	},
	wash: {
		name: 'Wash & iron',
		emoji: '🧺',
		price: { NGN: M(3_000), GBP: M(5), CAD: M(6), USD: M(5) },
		fx: { hygiene: 15, vibes: 1 },
		cooldownKey: 'wash',
		cooldownMs: 12 * HOUR,
		clip: 'talk',
		slot: 'counter',
		lines: ['{K} handed back your clothes, folded sharp.', '{K} got the stain out. Do not ask how.', '{K} ironed your shirt so straight it could stand alone.']
	}
};
/** the service's price in this currency, or null when the lot does not sell it to that currency */
export const servicePrice = (use: LotServiceKey, cur: Currency): number | null => LOT_SERVICES[use].price[cur] ?? null;
/** what a service is called at this lot: a salon does your hair, a barber cuts it (same key, price and cooldown, §3.6) */
export const serviceName = (use: LotServiceKey, cat?: LotCat): { name: string; emoji: string } =>
	use === 'groom' && cat === 'salon' ? { name: 'Hair done', emoji: '💇🏾‍♀️' } : { name: LOT_SERVICES[use].name, emoji: LOT_SERVICES[use].emoji };
/** the service's effects where you are: abroad, `fxAbroad` when set */
export const serviceFx = (use: LotServiceKey, city: City) => (!isNgCity(city) && LOT_SERVICES[use].fxAbroad) || LOT_SERVICES[use].fx;

// ---------------------------------------------------------------- the registry (§2.1)

/**
 * A registry row: [id, x, y, w, d, rot, h, model, cat, flags, district, area]. lat/lon are not stored: they are exactly
 * r5(unproject(transform, x, y)) (what build.ts derived them from), computed here at load. Rows of the first cut carried
 * them as fields 10 and 11 (14 fields): both shapes load the same.
 */
type Row = (string | number)[];
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
/** a row's fields by name, whichever shape it has */
function fields(raw: Row, city: City) {
	const long = raw.length >= 14;
	const [id, x, y, w, d, rot, h, mi, ci, flags] = raw as [string, number, number, number, number, number, number, number, number, number];
	const di = Number(raw[long ? 12 : 10]);
	const area = String(raw[long ? 13 : 11] ?? '');
	const ll = long ? { lat: Number(raw[10]), lon: Number(raw[11]) } : unproject(CITY_TRANSFORMS[city], x, y);
	return { id, x, y, w, d, rot, h, mi, ci, flags, di, area, lat: r5(ll.lat), lon: r5(ll.lon) };
}
interface RegFile { v: number; city: string; models: string[]; cats: string[]; districts: string[]; lots: unknown[]; retired: string[]; over?: Record<string, { cat: string }>; anchors?: Record<string, number[]> }
const REG: Record<City, RegFile> = { lagos: lagosReg as RegFile, abuja: abujaReg as RegFile, ph: phReg as RegFile, london: londonReg as RegFile, toronto: torontoReg as RegFile, houston: houstonReg as RegFile };

interface CityLots {
	list: readonly Lot[];
	byId: Readonly<Record<string, Lot>>;
	anchors: Readonly<Record<string, { x: number; y: number }>>;
	index: Map<string, LotId[]>;
}
const decoded = new Map<City, CityLots>();
/** world units → map units and back (city3d: 6 map units per world unit, the box centred on 180, 150) */
const doorOf = (x: number, y: number, d: number, rot: number) => ({ x: Math.round((x + Math.sin(rot) * (d / 2 + 0.25) * 6) * 100) / 100, y: Math.round((y + Math.cos(rot) * (d / 2 + 0.25) * 6) * 100) / 100 });

function decode(city: City): CityLots {
	const hit = decoded.get(city);
	if (hit) return hit;
	const reg = REG[city];
	const retired = new Set(reg.retired ?? []);
	const list: Lot[] = [];
	const byId = Object.create(null) as Record<string, Lot>;
	for (const raw of reg.lots as Row[]) {
		const { id, x, y, w, d, rot, h, mi, ci, flags, lat, lon, di, area } = fields(raw, city);
		if (!LOT_ID_RE.test(id) || retired.has(id) || Object.hasOwn(byId, id)) continue;
		const cat = (POLICE_LOT[city] === id ? 'police' : (reg.cats[ci] ?? 'house')) as LotCat;
		if (!Object.hasOwn(LOT_CATS, cat)) continue;
		const lot: Lot = Object.freeze({
			id,
			city,
			x,
			y,
			lat,
			lon,
			w,
			d,
			rot,
			h,
			model: reg.models[mi] ?? '',
			cat,
			district: reg.districts[di] ?? '',
			area: area || null,
			front: !!(flags & LOT_FLAG.front),
			core: !!(flags & LOT_FLAG.core),
			hq: !!(flags & LOT_FLAG.hq),
			door: Object.freeze(doorOf(x, y, d, rot))
		});
		list.push(lot);
		byId[id] = lot;
	}
	const anchors = Object.create(null) as Record<string, { x: number; y: number }>;
	for (const [k, [x, y]] of Object.entries(reg.anchors ?? {})) if (Number.isFinite(x) && Number.isFinite(y)) anchors[k] = { x, y };
	const out: CityLots = { list: Object.freeze(list), byId: Object.freeze(byId), anchors: Object.freeze(anchors), index: new Map() };
	decoded.set(city, out);
	return out;
}

let lotsOff = false;
/** the sim harness's LOTS=0 (CITY-ALIVE §13): the registry ignored, every city exactly as before lots. Scripts only. */
export const setLotsOff = (off: boolean) => {
	lotsOff = off;
};
export const isLotId = (id: unknown): id is LotId => typeof id === 'string' && LOT_ID_RE.test(id);
/** active lots of the city (registry minus retired), decoded once */
export const lotsOf = (city: City): readonly Lot[] => (!lotsOff && Object.hasOwn(REG, city) ? decode(city).list : []);
/** the lot by id: a frozen null-prototype map, so '__proto__' or 'constructor' are never lots */
export const lotById = (city: City, id: string): Lot | null => {
	if (lotsOff || !isLotId(id) || !Object.hasOwn(REG, city)) return null;
	const m = decode(city).byId;
	return Object.hasOwn(m, id) ? m[id] : null;
};
export const isLot = (city: City, id: string): boolean => !!lotById(city, id);
/** a retired lot's words for "… closed down" (withDefaults sends anyone there home): 'The chemist in Yaba' */
export function retiredLotName(city: City, id: string): string | null {
	if (!isLotId(id) || !Object.hasOwn(REG, city) || !(REG[city].retired ?? []).includes(id)) return null;
	const raw = (REG[city].lots as Row[]).find((r) => r[0] === id);
	const row = raw ? fields(raw, city) : null;
	const cat = row ? (REG[city].cats[row.ci] as LotCat | undefined) : undefined;
	if (!row || !cat || !Object.hasOwn(LOT_CATS, cat)) return null;
	const district = REG[city].districts[row.di];
	return `The ${LOT_CATS[cat].label[city].toLowerCase()}${district ? ` in ${district}` : ''}`;
}
/** the lot of any city (an id is unique across all six) */
export const anyLot = (id: string): Lot | null => {
	if (!isLotId(id)) return null;
	for (const c of CITIES) {
		const l = lotById(c, id);
		if (l) return l;
	}
	return null;
};
export const isResidential = (lot: Pick<Lot, 'cat'>) => !!LOT_CATS[lot.cat].residential;

// ---------------------------------------------------------------- offers (§3.2)

const offerMemo = new Map<string, LotOffer>();
/** what this lot offers: its category's offer in its city, with the per-place rules (office sectors, the head office, Alief suya) */
export function lotOffer(lot: Lot): LotOffer {
	const hit = offerMemo.get(lot.id);
	if (hit) return hit;
	const base = LOT_CATS[lot.cat].offer[lot.city];
	const o: LotOffer = { ...base, eat: [...base.eat], leisure: [...base.leisure], buy: [...base.buy], widgets: [...base.widgets], services: [...base.services], crimes: [...base.crimes], jobs: [...base.jobs] };
	if (lot.cat === 'office' && lot.core) o.jobs = ['finance', 'tech', 'beauty'];
	if ((lot.cat === 'officeTower' || lot.cat === 'bank') && lot.hq && !o.widgets.includes('bank')) o.widgets.push('bank');
	// "Suya spot in Alief" is named after Alief: offered at Alief's eateries only (§3.2)
	if (lot.city === 'houston' && lot.cat === 'eatery' && lot.district === 'Alief') o.eat.push('suya');
	// a job board only lists sectors with jobs in this city (no teaching jobs outside Lagos, no beauty jobs abroad)
	o.jobs = o.jobs.filter((s) => jobsFor(lot.city, [s], isNgCity(lot.city) ? 'ng' : 'abroad').length > 0);
	const frozen = Object.freeze(o);
	offerMemo.set(lot.id, frozen);
	return frozen;
}
/** does the lot offer anything besides its keeper (lot-rules: every non-residential lot must) */
export const offersSomething = (o: LotOffer) => !!(o.eat.length || o.leisure.length || o.buy.length || o.clothesAt || o.furnitureAt || o.widgets.length || o.services.length || o.crimes.length || o.jobs.length);

// ---------------------------------------------------------------- hours (§2.6)

const TZ: Record<City, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const clockFmt = new Map<City, Intl.DateTimeFormat>();
/** the city's local weekday (0 Sunday) and hour at `now` */
export function lotClock(city: City, now: number): { day: number; hour: number } {
	if (isNgCity(city)) {
		const t = now + LAGOS_UTC_OFFSET_MS;
		return { day: (Math.floor(t / 86_400_000) + 4) % 7, hour: Math.floor((t % 86_400_000) / 3_600_000) };
	}
	let f = clockFmt.get(city);
	if (!f) {
		f = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: 'numeric', hourCycle: 'h23', timeZone: TZ[city] });
		clockFmt.set(city, f);
	}
	const parts = f.formatToParts(new Date(now));
	const hour = Number(parts.find((x) => x.type === 'hour')?.value ?? 0);
	const day = WD[parts.find((x) => x.type === 'weekday')?.value ?? 'Sun'] ?? 0;
	return { day, hour: Number.isFinite(hour) ? hour % 24 : 0 };
}
/** the lot's local hours [from, to) and days, or null when it never closes */
export function lotHours(lot: Pick<Lot, 'cat' | 'city'>): { from: number; to: number; days?: number[] } | null {
	const h = LOT_CATS[lot.cat].hours;
	if (!h) return null;
	return h[lot.city] ?? h[isNgCity(lot.city) ? 'ng' : 'abroad'] ?? null;
}
/** open now, in the city's own time (a window past midnight belongs to the day it opened) */
export function lotOpen(lot: Pick<Lot, 'cat' | 'city'>, now: number): boolean {
	const h = lotHours(lot);
	if (!h) return true;
	const { day, hour } = lotClock(lot.city, now);
	if (h.from <= h.to) return hour >= h.from && hour < h.to && (!h.days || h.days.includes(day));
	if (hour >= h.from) return !h.days || h.days.includes(day);
	if (hour < h.to) return !h.days || h.days.includes((day + 6) % 7);
	return false;
}
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
/**
 * The open state in words: open, "Open till 21:00" ("Open 24 hours" for a hotel); closed, "Opens 08:00" when it opens within a
 * day, else "Opens Mon 08:00". The card chip reads "Closed · opens 08:00", the engine "Closed. Opens 08:00."
 */
export function lotOpensText(lot: Pick<Lot, 'cat' | 'city'>, now: number): string {
	const h = lotHours(lot);
	if (!h) return 'Open 24 hours';
	if (lotOpen(lot, now)) return `Open till ${hh(h.to)}`;
	// every city's offset from UTC is whole hours, so local hours start on UTC hours
	const start = Math.ceil(now / HOUR) * HOUR;
	for (let k = 0; k < 8 * 24; k++) {
		const t = start + k * HOUR;
		if (!lotOpen(lot, t)) continue;
		const { day } = lotClock(lot.city, t);
		return t - now <= 24 * HOUR - HOUR ? `Opens ${hh(h.from)}` : `Opens ${DAY_NAMES[day]} ${hh(h.from)}`;
	}
	return 'Closed';
}

// ---------------------------------------------------------------- the index: which lots offer what (§5.3)

export type LotKind = 'eat' | 'leisure' | 'buy' | 'crime' | 'widget' | 'service' | 'study';
function index(city: City): Map<string, LotId[]> {
	const c = decode(city);
	if (c.index.size) return c.index;
	const add = (k: string, id: LotId) => {
		const a = c.index.get(k);
		if (a) a.push(id);
		else c.index.set(k, [id]);
	};
	for (const lot of c.list) {
		const o = lotOffer(lot);
		for (const k of o.eat) add(`eat:${k}`, lot.id);
		for (const k of o.leisure) add(`leisure:${k}`, lot.id);
		for (const k of o.buy) add(`buy:${k}`, lot.id);
		for (const k of o.crimes) add(`crime:${k}`, lot.id);
		for (const k of o.widgets) add(`widget:${k}`, lot.id);
		for (const k of o.services) add(`service:${k}`, lot.id);
		if (lot.cat === 'school' && isNgCity(city)) add('study:study', lot.id);
	}
	c.index.set('', []);
	return c.index;
}
/** the lots of the city that offer `key` of this kind; with `now`, only the open ones */
export function lotsWith(city: City, kind: LotKind, key: string, now?: number): LotId[] {
	if (lotsOff || !Object.hasOwn(REG, city)) return [];
	const ids = index(city).get(`${kind}:${key}`) ?? [];
	if (now === undefined) return [...ids];
	return ids.filter((id) => lotOpen(lotById(city, id)!, now));
}

// ---------------------------------------------------------------- names, signs, keepers, lines (§2.5)

interface Pools { n: string[]; f: string[]; m: string[] }
const NAMES: Record<City, Pools> = {
	lagos: {
		n: ['Adebayo', 'Adeyemi', 'Ogunleye', 'Olawale', 'Adekunle', 'Oyelaran', 'Akinola', 'Bamidele', 'Ogundipe', 'Adesanya', 'Oladipo', 'Ajayi', 'Alade', 'Ilesanmi', 'Oyewole', 'Babatunde', 'Kehinde', 'Taiwo', 'Bisola', 'Kunle', 'Tunde', 'Ronke', 'Funmi', 'Yemisi', 'Okafor', 'Nwosu', 'Chukwu', 'Ibrahim', 'Ekanem', 'Bassey', 'Folake', 'Jide', 'Shola', 'Omolara'],
		f: ['Ronke', 'Funmi', 'Bisi', 'Yemisi', 'Kemi', 'Folake', 'Bukola', 'Titi', 'Adaeze', 'Ngozi', 'Omolara', 'Shade', 'Toyin', 'Iyabo', 'Morenike', 'Halima'],
		m: ['Tunde', 'Kunle', 'Segun', 'Wale', 'Femi', 'Dayo', 'Jide', 'Lanre', 'Chidi', 'Emeka', 'Musa', 'Sola', 'Gbenga', 'Rotimi', 'Tobi', 'Kayode']
	},
	abuja: {
		n: ['Bello', 'Abubakar', 'Danjuma', 'Garba', 'Lawal', 'Sani', 'Yusuf', 'Aminu', 'Usman', 'Idris', 'Haruna', 'Shehu', 'Tanko', 'Dauda', 'Jibril', 'Kabir', 'Mahmud', 'Suleiman', 'Zubairu', 'Umaru', 'Gambo', 'Audu', 'Okeke', 'Nnamdi', 'Obinna', 'Uche', 'Adewale', 'Folorunsho', 'Ibekwe', 'Akpan', 'Ishaku', 'Yakubu'],
		f: ['Hauwa', 'Zainab', 'Aisha', 'Hadiza', 'Fatima', 'Amina', 'Rakiya', 'Binta', 'Maryam', 'Halima', 'Ngozi', 'Chioma', 'Funke', 'Salamatu'],
		m: ['Abdullahi', 'Musa', 'Sani', 'Garba', 'Ibrahim', 'Umar', 'Bashir', 'Kabiru', 'Nuhu', 'Obinna', 'Tunde', 'Emeka', 'Yakubu', 'Danladi']
	},
	ph: {
		n: ['Amadi', 'Nwachukwu', 'Ihunwo', 'Ebiere', 'Tamuno', 'Ibiba', 'Opuene', 'Dagogo', 'Briggs', 'Jumbo', 'George', 'Horsfall', 'Wokoma', 'Obuah', 'Nwankwo', 'Chinda', 'Elechi', 'Ogbonna', 'Akuru', 'Owhonda', 'Iwuoha', 'Tonye', 'Boma', 'Ibim', 'Soye', 'Ekine', 'Douglas', 'Harry', 'Kalio', 'Eke', 'Ogan', 'Wosu'],
		f: ['Ibiba', 'Tamuno', 'Boma', 'Ebiere', 'Soye', 'Chinyere', 'Nkechi', 'Blessing', 'Ibim', 'Data', 'Ibinabo', 'Ngozi', 'Adanna', 'Preye'],
		m: ['Tonye', 'Dagogo', 'Opuene', 'Soala', 'Chinedu', 'Ikechukwu', 'Obinna', 'Emeka', 'Ebi', 'Tari', 'Sotonye', 'Ifeanyi', 'Kelechi', 'Ibifuro']
	},
	london: {
		n: ['Adeyemi', 'Okafor', 'Mensah', 'Boateng', 'Patel', 'Shah', 'Hussain', 'Ahmed', 'Khan', 'Murphy', 'Walsh', 'Nowak', 'Davies', 'Evans', 'Hughes', 'Clarke', 'Bennett', 'Campbell', 'Ellis', 'Okonkwo', 'Babatunde', 'Osei', 'Kamara', 'Silva', 'Pereira', 'Demir', 'Yilmaz', 'Owusu', 'Adebayo', 'Fofana', 'Reid'],
		f: ['Grace', 'Precious', 'Amara', 'Chloe', 'Priya', 'Fatima', 'Zara', 'Aisha', 'Sophie', 'Kemi', 'Shanice', 'Ruth', 'Lola', 'Esther'],
		m: ['Kwame', 'Tunde', 'Dev', 'Jamal', 'Liam', 'Callum', 'Marcus', 'Femi', 'Tomasz', 'Kofi', 'Ryan', 'Imran', 'Daniel', 'Chidi']
	},
	toronto: {
		n: ['Singh', 'Patel', 'Wong', 'Chen', 'Nguyen', 'Tremblay', 'Gagnon', 'Roy', 'MacDonald', 'Campbell', 'Thompson', 'Silva', 'Ferreira', 'Santos', 'Rossi', 'Ricci', 'Okafor', 'Adebayo', 'Mensah', 'Asante', 'Ali', 'Haddad', 'Khoury', 'Sharma', 'Gill', 'Grewal', 'Morrison', 'Clarke', 'Nwosu', 'Oyelaran', 'Boateng', 'Fraser'],
		f: ['Priya', 'Mei', 'Jasmine', 'Grace', 'Chioma', 'Leila', 'Sofia', 'Emily', 'Funmi', 'Hana', 'Simran', 'Tanya', 'Ama', 'Olivia'],
		m: ['Raj', 'Kevin', 'Arjun', 'Daniel', 'Kwame', 'Ahmed', 'Marco', 'Tunde', 'Liam', 'Jun', 'Harpreet', 'Omar', 'Emeka', 'Lucas']
	},
	houston: {
		n: ['Garcia', 'Martinez', 'Hernandez', 'Lopez', 'Gonzalez', 'Rodriguez', 'Nguyen', 'Tran', 'Johnson', 'Williams', 'Jackson', 'Davis', 'Walker', 'Okafor', 'Adeyemi', 'Eze', 'Okonkwo', 'Oyelaran', 'Patel', 'Shah', 'Ramirez', 'Torres', 'Flores', 'Rivera', 'Mendoza', 'Cooper', 'Bryant', 'Reyes', 'Castillo', 'Ibekwe', 'Ogunbiyi', 'Ward'],
		f: ['Maria', 'Lupe', 'Rosa', 'Linh', 'Keisha', 'Tasha', 'Chioma', 'Bisi', 'Ashley', 'Brianna', 'Ngozi', 'Carmen', 'Mai', 'Shante'],
		m: ['Jose', 'Carlos', 'Miguel', 'Luis', 'Tuan', 'Darnell', 'Andre', 'Tunde', 'Chidi', 'Tyrone', 'Bao', 'Ricardo', 'Emeka', 'Dwayne']
	}
};
/** keepers of a mosque (men) and of a church, so the name fits the house */
const IMAMS: Record<City, string[]> = {
	lagos: ['Abdulrasheed', 'Ridwan', 'Mustapha', 'Lukman', 'Akeem', 'Tajudeen', 'Kamaldeen', 'Ismail', 'Rasheed', 'Sulaimon', 'Abdulganiyu', 'Habeeb'],
	abuja: ['Abdullahi', 'Musa', 'Sani', 'Ibrahim', 'Umar', 'Bashir', 'Kabiru', 'Nuhu', 'Aminu', 'Shehu', 'Abubakar', 'Lawal'],
	ph: ['Abubakar', 'Yusuf', 'Ibrahim', 'Aliyu', 'Lawal', 'Ridwan', 'Mustapha', 'Abdullahi', 'Sani', 'Haruna'],
	london: ['Imran', 'Yusuf', 'Ibrahim', 'Abdul', 'Hamza', 'Bilal', 'Tariq', 'Ridwan', 'Mustafa', 'Idris'],
	toronto: ['Omar', 'Ahmed', 'Yusuf', 'Hamza', 'Bilal', 'Imran', 'Tariq', 'Abdullah', 'Idris', 'Ismail'],
	houston: ['Omar', 'Ahmed', 'Abdullahi', 'Yusuf', 'Bilal', 'Hamza', 'Ibrahim', 'Kareem', 'Jamal', 'Idris']
};
const PASTORS: Record<City, { f: string[]; m: string[] }> = {
	lagos: { f: ['Funmi', 'Bisi', 'Kemi', 'Folake', 'Bukola', 'Titi', 'Adaeze', 'Ngozi', 'Toyin', 'Iyabo'], m: ['Tunde', 'Kunle', 'Segun', 'Femi', 'Dayo', 'Gbenga', 'Chidi', 'Emeka', 'Tobi', 'Rotimi'] },
	abuja: { f: ['Ngozi', 'Chioma', 'Funke', 'Blessing', 'Grace', 'Ladi', 'Rifkatu', 'Comfort'], m: ['Obinna', 'Emeka', 'Tunde', 'Yakubu', 'Daniel', 'Joseph', 'Ishaya', 'Bitrus'] },
	ph: { f: ['Ibiba', 'Tamuno', 'Boma', 'Chinyere', 'Nkechi', 'Blessing', 'Ibinabo', 'Preye'], m: ['Tonye', 'Dagogo', 'Opuene', 'Chinedu', 'Ikechukwu', 'Sotonye', 'Ifeanyi', 'Kelechi'] },
	london: { f: ['Grace', 'Precious', 'Kemi', 'Esther', 'Ruth', 'Abena', 'Funke', 'Joy'], m: ['Kwame', 'Tunde', 'Femi', 'Chidi', 'Daniel', 'Kofi', 'Samuel', 'Emmanuel'] },
	toronto: { f: ['Grace', 'Chioma', 'Funmi', 'Ama', 'Esther', 'Joy', 'Abena', 'Ruth'], m: ['Kwame', 'Daniel', 'Tunde', 'Emeka', 'Samuel', 'Kofi', 'Joseph', 'David'] },
	houston: { f: ['Chioma', 'Bisi', 'Ngozi', 'Keisha', 'Grace', 'Esther', 'Joy', 'Shante'], m: ['Tunde', 'Chidi', 'Emeka', 'Darnell', 'Andre', 'Samuel', 'Femi', 'Joseph'] }
};
/** the keepers of the shops the diaspora runs abroad (the {X} names: stores, fabrics, braids, Toronto's jollof houses) */
const DIASPORA_FIRST: Partial<Record<City, { f: string[]; m: string[] }>> = {
	london: { f: ['Abena', 'Kemi', 'Ngozi', 'Ama', 'Funmi', 'Adaeze', 'Esi', 'Yetunde'], m: ['Kwame', 'Femi', 'Chidi', 'Kofi', 'Tunde', 'Emeka', 'Yaw', 'Segun'] },
	toronto: { f: ['Chioma', 'Ama', 'Funmi', 'Abena', 'Shanice', 'Kemi', 'Tamika', 'Yetunde'], m: ['Kwame', 'Emeka', 'Tunde', 'Kofi', 'Andre', 'Dwayne', 'Femi', 'Chidi'] },
	houston: { f: ['Chioma', 'Bisi', 'Ngozi', 'Adaeze', 'Kemi', 'Funke', 'Ifeoma', 'Yetunde'], m: ['Tunde', 'Chidi', 'Emeka', 'Femi', 'Obinna', 'Segun', 'Kelechi', 'Uche'] }
};
/** churches ({V}) and mosques ({Q}) are named for a virtue, as most are, never for a person */
const CHURCH_V = ['Grace', 'Mercy', 'Glory', 'Favour', 'Covenant', 'Zion', 'Shiloh', 'Bethel', 'Hosanna', 'Victory', 'Restoration', 'Harvest', 'Goodness', 'Abundance', 'Cornerstone', 'Morning Star'];
const MOSQUE_Q = ['Al-Huda', 'An-Noor', 'Al-Itqan', 'Al-Ikhlas', 'As-Salam', 'Al-Hikmah', 'Al-Falah', 'Al-Iman', 'Ar-Rahmah', 'Al-Amin', 'As-Sabr', 'Al-Hidayah'];
/** London pubs: "The {A} & {T}" (Nigerian-flavoured on purpose: no real pub is called that) */
const PUB_A = ['Tortoise', 'Cockerel', 'Goat', 'Parrot', 'Weaverbird', 'Heron', 'Hornbill', 'Pigeon'];
const PUB_T = ['Calabash', 'Drum', 'Lantern', 'Kettle', 'Umbrella', 'Gourd', 'Ladder', 'Compass'];
/** {X}: diaspora surnames abroad (West African and Caribbean), for the shops the diaspora runs: stores, fabrics, braids, jollof */
const DIASPORA: Partial<Record<City, string[]>> = {
	london: ['Owusu', 'Mensah', 'Boateng', 'Adeyemi', 'Okafor', 'Osei', 'Kamara', 'Okonkwo', 'Babatunde', 'Fofana', 'Adebayo', 'Campbell', 'Reid', 'Asante', 'Nwosu', 'Ojo'],
	toronto: ['Campbell', 'Thompson', 'Clarke', 'Morrison', 'Mensah', 'Asante', 'Okafor', 'Adebayo', 'Nwosu', 'Boateng', 'Oyelaran', 'Grant', 'Henry', 'Ogunleye', 'Eze', 'Bailey'],
	houston: ['Okafor', 'Adeyemi', 'Eze', 'Okonkwo', 'Oyelaran', 'Ibekwe', 'Ogunbiyi', 'Mensah', 'Boateng', 'Nwosu', 'Adewale', 'Obi', 'Ojo', 'Akande', 'Udeh', 'Onyeka']
};

/**
 * the people a shop is named after, so the keeper is that person (gate fix): {Y} a Yoruba woman ('Iya {Y} Shop'), {G} a Hausa
 * woman ('Hajia {G} Provisions'), {H} a Hausa man ('Mallam {H} Suya': suya is the Hausa trade, in Lagos as in Abuja)
 */
const YORUBA_F = ['Ronke', 'Funmi', 'Bisi', 'Yemisi', 'Kemi', 'Folake', 'Bukola', 'Titi', 'Omolara', 'Shade', 'Toyin', 'Iyabo', 'Morenike', 'Simbi'];
const HAUSA_F = ['Hauwa', 'Zainab', 'Aisha', 'Hadiza', 'Fatima', 'Amina', 'Rakiya', 'Binta', 'Maryam', 'Halima', 'Salamatu', 'Jamila'];
const HAUSA_M = ['Abdullahi', 'Musa', 'Sani', 'Garba', 'Ibrahim', 'Umar', 'Bashir', 'Kabiru', 'Nuhu', 'Aminu', 'Shehu', 'Danladi', 'Haruna', 'Yakubu'];
/** a person placeholder: the pool, the sex, and the title the pattern puts before it (or the category's own) */
const PERSON: Record<string, { pool: (c: City) => string[]; sex: 'f' | 'm' }> = {
	'{F}': { pool: (c) => NAMES[c].f, sex: 'f' },
	'{M}': { pool: (c) => NAMES[c].m, sex: 'm' },
	'{Y}': { pool: () => YORUBA_F, sex: 'f' },
	'{G}': { pool: () => HAUSA_F, sex: 'f' },
	'{H}': { pool: () => HAUSA_M, sex: 'm' }
};
/** name patterns (§2.5): {N} a surname from the city's pool, {F}/{M} a first name ({Y}/{G}/{H} above), {X} a diaspora surname, {V}/{Q} a virtue, {D} the district, {A} & {T} the pub words */
const PAT: Partial<Record<LotCat, Partial<Record<City, string[]>>>> = {
	kiosk: { lagos: ['{N} Provisions', 'Iya {Y} Shop'], abuja: ['Hajia {G} Provisions', '{N} Provisions'], ph: ['{N} Supermarket'], london: ['{N} Food & Wine'], toronto: ['{N} Variety'], houston: ['{N} Food Mart'] },
	eatery: { lagos: ['Mama {F} Buka', '{N} Kitchen'], abuja: ['{N} Masa & Tea'], ph: ['{N} Native Kitchen'], london: ['{N} Chicken & Chips', 'Jollof Corner'], toronto: ['{X} Jollof House'], houston: ['{N} Kitchen'] },
	grill: { lagos: ['Mallam {H} Suya Spot'], abuja: ['Mallam {H} Suya'], ph: ['{N} Bole & Fish'], toronto: ['{N} Jerk & Shawarma'], houston: ['{N} BBQ & Tacos'] },
	market: { lagos: ['{N} Market Stalls'], abuja: ['{N} Market Stalls'], ph: ['{N} Market Stalls'], london: ['{X} African Store'], toronto: ['{X} Caribbean Store'], houston: ['{X} African Store'] },
	pharmacy: { lagos: ['Good Health Chemist', '{N} Pharmacy'], abuja: ['{N} Pharmacy'], ph: ['{N} Patent Medicine'], london: ['{N} Pharmacy'], toronto: ['{N} Pharmacy'], houston: ['{N} Pharmacy'] },
	salon: { lagos: ['Divine Touch Salon', "{F}'s Hair Palace"], abuja: ['{N} Beauty Palace'], ph: ['{N} Hair Studio'], london: ['{X} Hair & Beauty'], toronto: ['{X} Braids'], houston: ['{X} Braiding'] },
	barber: { lagos: ['Fresh Cut Barbing Saloon', '{N} Cutz'], abuja: ['Kings Barbing Salon', '{N} Barbing Salon'], ph: ['{N} Barbing Saloon'], london: ["{M}'s Barbers"], toronto: ['{N} Barbershop'], houston: ['{N} Cuts'] },
	tailor: { lagos: ['{N} Fashion House', 'Blessed Hands Tailoring'], abuja: ['{N} Kaftan & Tailoring'], ph: ['{N} Fashion Designer'], london: ['{X} African Fabrics'], toronto: ['{X} Fabrics & Tailoring'], houston: ['{X} African Boutique'] },
	phone: { lagos: ["God's Time Phones", '{N} Gadgets'], abuja: ['{N} Phones'], ph: ['{N} Phone World'] },
	money: { lagos: ['{N} POS & Bet', 'Quick Cash POS'], abuja: ['{N} POS'], ph: ['{N} POS Point'], london: ['{N} Mobile & Money'], toronto: ['{N} Money Transfer'], houston: ['{N} Money Transfer'] },
	// banks: invented names that no real bank, trust or savings company uses (web-searched 13 Oct: no match)
	bank: { lagos: ['Eko Trust Bank', 'Third Mainland Bank'], abuja: ['Zuba Trust Bank', 'Gurara Savings Bank'], ph: ['Bonny Light Bank', 'Kalabari Trust Bank'], london: ['Thames Mutual Bank'], toronto: ['Two Seasons Bank', 'Snowbelt Savings', 'Streetcar Savings'], houston: ['Bayou Savings Bank', 'Lone Prairie Bank', 'Armadillo Savings'] },
	bar: { lagos: ['{N} Joint & Viewing', 'Point & Kill Spot'], abuja: ['{N} Viewing Centre'], ph: ['{N} Pepper Soup Joint'], london: ['The {A} & {T}'], toronto: ["{M}'s Sports Bar"], houston: ['{N} Icehouse'] },
	carLot: { lagos: ['{N} Motors (Tokunbo)', '{N} Motors'], abuja: ['{N} Autos'], ph: ['{N} Motors'], london: ['{N} Car Sales'], toronto: ['{N} Auto Sales'], houston: ['{N} Auto Sales'] },
	gym: { lagos: ['{N} Fitness'], abuja: ['{N} Fitness'], ph: ['{N} Gym'], london: ['{N} Gym'], toronto: ['{N} Fitness'], houston: ['{N} Gym'] },
	laundry: { lagos: ['{N} Dry Cleaners'], abuja: ['{N} Dry Cleaners'], ph: ['{N} Dry Cleaners'], london: ['{N} Launderette'], toronto: ['{N} Laundromat'], houston: ['{N} Washateria'] },
	clinic: { lagos: ['{N} Medical Centre', 'Hope Clinic'], abuja: ['{N} Specialist Clinic'], ph: ['{N} Hospital & Maternity'], london: ['{N} Surgery'], toronto: ['{N} Walk-in Clinic'], houston: ['{N} Urgent Care'] },
	school: { lagos: ['{N} Lesson Centre', 'Bright Future Academy'], abuja: ['{N} Academy'], ph: ['{N} Tutorial College'], london: ['{N} Road Library'], toronto: ['{N} Street Library'], houston: ['{N} Street Library'] },
	church: { lagos: ['Christ Glory Assembly', 'Redemption Chapel', '{V} Bible Church', '{V} Chapel'], abuja: ['{V} Bible Church'], ph: ['Rivers of Mercy Chapel', '{V} Revival Ministries'], london: ['{V} Revival Centre'], toronto: ['{V} Gospel Chapel', '{V} Praise Assembly'], houston: ['{V} Gospel Church', '{V} Fellowship Center'] },
	mosque: { lagos: ['Masjid Al-Taqwa', 'Nurul Huda Mosque', 'Masjid {Q}'], abuja: ['Masjid {Q}'], ph: ['Masjid An-Noor', 'Masjid {Q}'], london: ['Masjid {Q}'], toronto: ['Masjid {Q}'], houston: ['Masjid {Q}'] },
	office: { lagos: ['{N} Plaza', '{N} House'], abuja: ['{N} House'], ph: ['{N} Towers'], london: ['{N} House'], toronto: ['{N} Centre'], houston: ['{N} Plaza'] },
	officeTower: { lagos: ['{N} Towers'], abuja: ['{N} Towers'], ph: ['{N} Towers'], london: ['{N} Tower'], toronto: ['{N} Tower'], houston: ['{N} Tower'] },
	hotel: { lagos: ['{N} Suites', '{N} Hotel & Suites'] },
	// the district's own: 'Ikeja Police Station' (a pattern with {D} never repeats the district)
	police: { lagos: ['{D} Police Station'], abuja: ['{D} Police Station'], ph: ['{D} Police Station'], london: ['{D} Police Station'], toronto: ['{D} Police Station'], houston: ['{D} Police Station'] }
};
const MAX_NAME = 28;
/** the person in a filled pattern ('Iya {Y} Shop' → Iya Kemi, a woman), null when the name is not a person's */
function personOf(pat: string, lot: Lot, k: number): { title: string; name: string; sex: 'f' | 'm' } | null {
	const m = /^(?:(Iya|Mama|Hajia|Mallam) )?(\{[FMYGH]\})/.exec(pat) ?? /(\{[FMYGH]\})'s /.exec(pat);
	const key = m ? (m[2] ?? m[1]) : null;
	if (!key || !PERSON[key]) return null;
	const pool = PERSON[key].pool(lot.city);
	return { title: m && m[2] ? (m[1] ?? '') : '', name: pool[hash32(`name:${lot.id}:${k}`) % pool.length], sex: PERSON[key].sex };
}
function fill(pat: string, lot: Lot, k: number): string {
	const P = NAMES[lot.city];
	const h = hash32(`name:${lot.id}:${k}`);
	return pat
		.replace('{N}', P.n[h % P.n.length])
		.replace('{F}', P.f[h % P.f.length])
		.replace('{M}', P.m[h % P.m.length])
		.replace('{Y}', YORUBA_F[h % YORUBA_F.length])
		.replace('{G}', HAUSA_F[h % HAUSA_F.length])
		.replace('{H}', HAUSA_M[h % HAUSA_M.length])
		.replace('{V}', CHURCH_V[h % CHURCH_V.length])
		.replace('{Q}', MOSQUE_Q[h % MOSQUE_Q.length])
		.replace('{D}', lot.district || P.n[(h >>> 8) % P.n.length])
		.replace('{A}', PUB_A[(h >>> 4) % PUB_A.length])
		.replace('{T}', PUB_T[(h >>> 12) % PUB_T.length])
		.replace('{X}', (DIASPORA[lot.city] ?? P.n)[(h >>> 3) % (DIASPORA[lot.city] ?? P.n).length]);
}
const nameMemo = new Map<City, Map<LotId, string>>();
/** the person a shop is named after (Mama Kemi Buka, Mallam Sani Suya, Kwame's Barbers): its keeper */
const ownerMemo = new Map<LotId, { title: string; name: string; sex: 'f' | 'm' }>();
/** every name of the city at once, in id order: on a clash the later one adds its district, then picks another name */
function cityNames(city: City): Map<LotId, string> {
	const hit = nameMemo.get(city);
	if (hit) return hit;
	const out = new Map<LotId, string>();
	const taken = new Set<string>();
	for (const lot of [...lotsOf(city)].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
		const def = LOT_CATS[lot.cat];
		if (def.residential) {
			const full = `${def.label[city]}, ${lot.district}`;
			out.set(lot.id, lot.district && full.length <= MAX_NAME ? full : def.label[city]);
			continue;
		}
		const pats = PAT[lot.cat]?.[city] ?? [`{N} ${def.label[city]}`];
		const h = hash32(`name:${lot.id}`);
		let name = '';
		// another name first (another pattern, another surname), so a fixed name is not a chain; then "…, District"
		search: for (let k = 0; k < 40; k++) {
			const pat = pats[(h + k) % pats.length];
			const base = fill(pat, lot, k);
			// a name that already says its district never repeats it
			const withD = pat.includes('{D}') || !lot.district ? base : `${base}, ${lot.district}`;
			for (const t of k < 8 ? [base] : [base, withD]) {
				if (t.length <= MAX_NAME && !taken.has(t) && !t.endsWith(', ')) {
					name = t;
					const who = personOf(pat, lot, k);
					if (who) ownerMemo.set(lot.id, who);
					else ownerMemo.delete(lot.id);
					break search;
				}
			}
		}
		// still nothing (two fixed names, long district names): a name from the pool and the category's word
		const P = NAMES[city];
		for (let j = 0; !name && j < P.n.length; j++) {
			const t = `${P.n[(h + j) % P.n.length]} ${def.label[city]}`;
			if (t.length <= MAX_NAME && !taken.has(t)) name = t;
		}
		if (!name) name = `${def.label[city]} ${lot.id.slice(2)}`;
		taken.add(name);
		out.set(lot.id, name);
	}
	nameMemo.set(city, out);
	return out;
}
/** 'Divine Favour Pharmacy'; a residential lot reads 'Compound, Surulere' */
export const lotName = (lot: Pick<Lot, 'id' | 'city' | 'cat' | 'district'>): string => cityNames(lot.city).get(lot.id) ?? LOT_CATS[lot.cat].label[lot.city];
/** the sign: the name in capitals, the category word under it */
export const lotSign = (lot: Lot): { name: string; sub: string } => ({ name: lotName(lot).replace(/, [^,]+$/, '').toUpperCase(), sub: LOT_CATS[lot.cat].label[lot.city].toUpperCase() });
/** the label people see: '💊 Divine Favour Pharmacy' */
export const lotLabel = (lot: Lot) => `${LOT_CATS[lot.cat].emoji} ${lotName(lot)}`;

/** keeper titles in Nigeria by category, women's and men's (§2.5) */
const TITLE: Partial<Record<LotCat, { f: string; m: string; role: string; only?: 'f' | 'm' }>> = {
	kiosk: { f: 'Iya', m: 'Baba', role: 'shopkeeper' },
	eatery: { f: 'Mama', m: 'Baba', role: 'cook' },
	// suya is a Hausa man's trade (Lagos and Abuja: 'Mallam {H} Suya', TITLE_AT); PH's grills roast bole
	grill: { f: 'Mama', m: 'Baba', role: 'grill cook' },
	market: { f: 'Mama', m: 'Oga', role: 'trader' },
	pharmacy: { f: 'Pharm.', m: 'Pharm.', role: 'pharmacist' },
	salon: { f: 'Madam', m: 'Bros', role: 'stylist' },
	barber: { f: 'Sis', m: 'Bros', role: 'barber' },
	tailor: { f: 'Madam', m: 'Oga', role: 'tailor' },
	phone: { f: 'Sis', m: 'Bros', role: 'phone repairer' },
	money: { f: 'Sis', m: 'Bros', role: 'POS agent' },
	bank: { f: 'Mrs', m: 'Mr', role: 'teller' },
	bar: { f: 'Madam', m: 'Oga', role: 'bar owner' },
	carLot: { f: 'Madam', m: 'Oga', role: 'car dealer' },
	gym: { f: 'Coach', m: 'Coach', role: 'trainer' },
	laundry: { f: 'Mama', m: 'Baba', role: 'dry cleaner' },
	clinic: { f: 'Dr', m: 'Dr', role: 'doctor' },
	school: { f: 'Aunty', m: 'Uncle', role: 'lesson teacher' },
	church: { f: 'Pastor', m: 'Pastor', role: 'pastor' },
	mosque: { f: 'Imam', m: 'Imam', role: 'imam', only: 'm' },
	office: { f: 'Aunty', m: 'Mr', role: 'receptionist' },
	officeTower: { f: 'Aunty', m: 'Mr', role: 'receptionist' },
	hotel: { f: 'Aunty', m: 'Mr', role: 'front desk' },
	police: { f: 'Sergeant', m: 'Sergeant', role: 'desk sergeant' }
};
/** a city's own keepers where the category's differ (PH's grills are bole spots) */
const SUYA = { f: 'Mallam', m: 'Mallam', role: 'suya man', only: 'm' as const };
const TITLE_AT: Partial<Record<City, Partial<typeof TITLE>>> = { lagos: { grill: SUYA }, abuja: { grill: SUYA }, ph: { grill: { f: 'Mama', m: 'Baba', role: 'bole seller' } } };
const ROLE_ABROAD: Partial<Record<LotCat, string>> = {
	kiosk: 'shopkeeper', eatery: 'cook', grill: 'grill cook', market: 'shopkeeper', pharmacy: 'pharmacist', salon: 'stylist', barber: 'barber', tailor: 'tailor', money: 'agent', bank: 'teller', bar: 'bartender', carLot: 'salesperson', gym: 'trainer', laundry: 'attendant', clinic: 'doctor', school: 'librarian', church: 'pastor', mosque: 'imam', office: 'receptionist', officeTower: 'receptionist', hotel: 'front desk', police: 'desk officer'
};
/** a small seeded random (mulberry32), as interiors.ts uses for figures */
function seeded(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
export interface LotKeeper {
	title: string;
	name: string;
	role: string;
	look: Look | null;
	/** today's line (changes every Lagos day) */
	line: string;
	/** the name tag: 'Pharm. Ronke' in Nigeria, 'Kwame' abroad */
	tag: string;
}
const keeperMemo = new Map<LotId, Omit<LotKeeper, 'line'>>();
/** the lot's keeper: a title, a name, a role and a look (randomLook seeded by the lot, the body matching the title); null for homes */
export function lotKeeper(lot: Lot, now: number): LotKeeper | null {
	if (LOT_CATS[lot.cat].residential) return null;
	let k = keeperMemo.get(lot.id);
	if (!k) {
		const t = TITLE_AT[lot.city]?.[lot.cat] ?? TITLE[lot.cat] ?? { f: 'Aunty', m: 'Mr', role: 'keeper' };
		// a shop named after a person (Mama Kemi Buka, Mallam Sani Suya, Kwame's Barbers) is kept by that person
		cityNames(lot.city);
		const owner = ownerMemo.get(lot.id) ?? null;
		const want = owner?.sex ?? t.only;
		// the seed whose first draw (randomLook's body) gives the body the title needs: 'keeper:<id>', then '…:1', '…:2'
		let salt = 0;
		let seed = hash32(`keeper:${lot.id}`);
		if (want) {
			while (salt < 16 && (seeded(seed)() < 0.5 ? 'f' : 'm') !== want) seed = hash32(`keeper:${lot.id}:${++salt}`);
		}
		const sex: 'f' | 'm' = seeded(seed)() < 0.5 ? 'f' : 'm';
		const look = normalizeLook(randomLook(seeded(seed)));
		const P = NAMES[lot.city];
		// an imam from a Muslim pool, a pastor from a Christian one (per city); everyone else from the city's pool
		const diaspora = DIASPORA_FIRST[lot.city] && (['market', 'tailor', 'salon'].includes(lot.cat) || (lot.city === 'toronto' && lot.cat === 'eatery'));
		const pool = lot.cat === 'mosque' ? IMAMS[lot.city] : lot.cat === 'church' ? PASTORS[lot.city][sex] : diaspora ? DIASPORA_FIRST[lot.city]![sex] : sex === 'f' ? P.f : P.m;
		const name = owner ? owner.name : pool[hash32(`keeper-name:${lot.id}`) % pool.length];
		const ng = isNgCity(lot.city);
		const title = ng ? owner?.title || (sex === 'f' ? t.f : t.m) : '';
		const role = ng ? t.role : (ROLE_ABROAD[lot.cat] ?? 'keeper');
		k = Object.freeze({ title, name, role, look, tag: title ? `${title} ${name}` : name });
		keeperMemo.set(lot.id, k);
	}
	const pool = lotLines(lot);
	const line = pool.length ? pool[hash32(`${lot.id}:${lagosDay(now)}`) % pool.length] : '';
	return { ...k, line };
}

/** what keepers say (§2.5): Nigeria's lines and each Nigerian city's, abroad's and each foreign city's; 6+ per category and city */
type LinePool = Partial<Record<City | 'ng' | 'abroad', string[]>>;
const LINES: Partial<Record<LotCat, LinePool>> = {
	kiosk: {
		ng: ['No change today. Take sweet instead.', 'Bread is fresh. Fresh this morning. Believe me.', 'You want sachet water or bottle? Bottle is for big men.', 'Pay with transfer, show me the alert first.'],
		lagos: ['Light went off at six, so the drinks are cool, not cold.', 'Agege bread finished at seven. Come early tomorrow.'],
		abuja: ['Noodles are up again. Everything is up again.', 'The tea man is outside. I sell the bread.'],
		ph: ['Soot entered the biscuits. I wiped them.', 'Garri is in the back. Ijebu or yellow?'],
		abroad: ['Card machine is working today. Mostly.', 'Plantain came in this morning. Green or yellow?', 'Phone top-up? Which network?', 'Your accent is from Lagos. I can hear it.'],
		london: ['Meal deal is down the road. Mine is cheaper.', 'Travelcard top-up? Machine is on the left.', 'Bag is 10p. Or bring your own.'],
		toronto: ['Lottery is not here. Patties are here.', 'You need a toque. I have toques.'],
		houston: ['Ice is in the freezer. You need ice. Trust me.', 'Kolaches came at six. Two left.']
	},
	eatery: {
		ng: ['Rice is ready. Stew is coming.', 'Two meat or one meat? Do not lie.', 'Sit down, the fan is on that side.', 'Pay first. Last week somebody ran.'],
		lagos: ['Amala is hot. Gbegiri is hotter.', 'Ewedu finished. Take efo, it is the same love.'],
		abuja: ['Masa is fresh. The miyan kuka is the secret.', 'Civil servants come at one. Come before.'],
		ph: ['Native soup is ready. The periwinkle is complete.', 'This fish was swimming this morning. Respect it.'],
		abroad: ['Jollof is not party jollof, but it is close.', 'Plantain is extra. I know. I know.', 'Pepper level? Say "small" if you are new here.', 'Eat here or takeaway? The tables are clean.'],
		london: ['Chips are fresh. Salt and vinegar on the counter.', 'Your mum would say it needs more pepper. She is right.'],
		toronto: ['Goat meat is tender today. Tender.', 'Big tray for the party Saturday? Order now.'],
		houston: ['Brisket is sliced. Tacos are next door. Same owner.', 'Sweet tea or unsweet? This is Texas, so sweet.']
	},
	grill: {
		ng: ['Suya is on fire. Literally. Stand back.', 'Yaji is extra hot today. You were warned.', 'Onions and tomato on top? Yes or yes?', 'Wrap it in paper or eat it here?'],
		lagos: ['Night is when suya tastes best. Do not ask me why.', 'Kidney or beef? Kidney finished.'],
		abuja: ['This yaji came from Kano. The real thing.', 'Kilishi is fresh. Do not eat it in the car.'],
		ph: ['Bole and fish. The pepper sauce will finish you.', 'Bole is roasting. Five minutes. Sit.'],
		abroad: ['Grill is hot. Wait small.', 'Extra sauce is free today. Do not tell anybody.', 'Spicy means spicy here. Be careful.', 'We close when the meat finishes.'],
		toronto: ['Jerk is smoking. Shawarma is spinning. Choose.', 'Garlic sauce? Everybody says yes.'],
		houston: ['Brisket smoked twelve hours. Respect the brisket.', 'Three tacos, five dollars. Still.']
	},
	market: {
		ng: ['Customer! Come and buy. Fine price.', 'Last price? I will dash you something.', 'Feel the fabric. Original.', 'My sister, my brother, come and see.'],
		lagos: ['Owambe on Saturday? I have the aso ebi.', 'Do not mind that one. Buy from me.'],
		abuja: ['Kilishi, fabric, phone case. One stop.', 'Civil servants pay end of month. You?'],
		ph: ['Crayfish is dry. Very dry. Smell it.', 'Okrika is first grade. First grade, I said.'],
		abroad: ['Egusi came in yesterday. Ground or whole?', 'Stockfish price went up again. Not my fault.', 'Palm oil, yam, plantain. Home is here.', 'Ask your aunty. She buys from me.'],
		london: ['Yam is from Ghana, the plantain is from Colombia. Life.', 'Ogbono is behind you. Top shelf.'],
		toronto: ['Snow outside. Pepper inside. Balance.', 'Garri, yam flour, seasoning cubes. Everything.'],
		houston: ['Big bag of rice for the party? I have the big bag.', 'Your aunty in Katy sent you? Welcome.']
	},
	pharmacy: {
		ng: ['Malaria again? Take this one. Do not ask me why it works.', 'Finish the dose this time. All of it.', 'No prescription? We will manage.', 'Drink water. Plenty water. Then come back.'],
		lagos: ['Lagos traffic gave you headache? I have the cure.', 'The heat is not playing. Take ORS.'],
		abuja: ['Harmattan dust? Take this and cover your nose.', 'You look tired. Is it the dry air?'],
		ph: ['The soot is in your chest? Take this. And leave PH small.', 'Catarrh season. Everybody is coughing.'],
		abroad: ['Painkillers are on aisle two.', 'Take it with food. Not with coffee.', 'If it lasts three days, see a doctor.', 'Rest is free. The tablets are not.'],
		london: ['The GP is booked till next week. Let me see.', 'Cold and flu? It is October. Of course.'],
		toronto: ['Winter cough? Everybody has it.', 'Your hands are dry. Lotion, aisle four.'],
		houston: ['Allergies? It is the pollen. Always the pollen.', 'Drink water in this heat. Real water.']
	},
	salon: {
		ng: ['Sit. The dryer is coming.', 'Braids or wig? Choose fast, my customer is waiting.', 'Who did your last hair? Tell me the truth.', 'Do not move your head. I am almost done.'],
		lagos: ['Owambe on Saturday? Your gele will fall if I do not help you.', 'That your ex was here last week. I am just saying.'],
		abuja: ['Abuja women like neat hair. Neat.', 'Light is stable today. The dryer will work.'],
		ph: ['Humidity will scatter it. Use edge control.', 'Your braids will last three weeks. Promise.'],
		abroad: ['Knotless or box braids? Six hours either way.', 'Bring your own hair, it is cheaper.', 'The kettle is on. Long day ahead.', 'Your edges need rest. I am serious.'],
		london: ['Booking only on Saturday. Today you are lucky.', 'Rain will ruin it. Take a hood.'],
		toronto: ['Toque will flatten it. Choose.', 'Winter is hard on hair. Moisturise.'],
		houston: ['Humidity is wild. Braids are the answer.', 'We open late Friday. Come with snacks.']
	},
	barber: {
		ng: ['Low cut or fade? Sit.', 'Generator is on. Clippers are ready.', 'Who cut your hair last? Never go there again.', 'Hold still. This side is not equal yet.'],
		lagos: ['Football is on. We cut during the match.', 'Your line-up will shine for the interview.'],
		abuja: ['Clean cut for the ministry. Respect.', 'Beard trim free today. Do not tell anybody.'],
		ph: ['Light came. Quick, sit before it goes.', 'Fresh cut for Sunday? Come back Saturday.'],
		abroad: ['Sit down. You are next after him.', 'Waiting list is three. Have a seat.', 'Hot towel is extra. Worth it.', 'Your line-up is crooked. Who did this?'],
		london: ['Cash or card? Cash is faster.', 'Red or blue? Choose wisely.', 'Skin fade, yeah? Sit down, the football is on in a minute.'],
		toronto: ['Basketball is on tonight. You staying?', 'Beanie hair is real. I will fix it.'],
		houston: ['Basketball talk is free. Cuts are not.', 'AC is on. Sit and cool down.']
	},
	tailor: {
		ng: ['Your cloth will be ready Friday. Friday by God\'s grace.', 'Stand straight. Let me measure.', 'You added weight. I will adjust.', 'Agbada or senator? Choose.'],
		lagos: ['Owambe season. Everybody wants aso ebi yesterday.', 'Light went off. Pedal machine is working.'],
		abuja: ['Kaftan with embroidery? It will take time.', 'Big men wear my kaftans. Small men too.'],
		ph: ['Ankara or lace? Lace is for Sunday.', 'Fitting on Thursday. Do not disappoint me.'],
		abroad: ['Ankara just came from Lagos.', 'Wedding outfit? Three weeks, minimum.', 'Your measurements, please. Honest ones.', 'Lace is expensive here. Very expensive.'],
		london: ['Nigerian wedding in Dagenham? I know the family.', 'Gele tying class on Sundays.'],
		toronto: ['Wear it under your winter coat. It will survive.', 'Graduation outfit? Book early.'],
		houston: ['Wedding in Katy? I have done ten this year.', 'Aso ebi for twelve people. Yes, I can.']
	},
	phone: {
		ng: ['Screen or battery? Both? Okay.', 'This charger is original. Original.', 'Your phone fell inside water? Rice will not help.', 'Come back in one hour.'],
		lagos: ['Market price, without the market traffic.', 'Tokunbo phones, clean. Very clean.'],
		abuja: ['Screen guard is free with the case.', 'Data is cheaper on this network. Trust me.'],
		ph: ['The soot entered the charging port. I will clean it.', 'This phone has seen things. I can fix it.']
	},
	money: {
		ng: ['Network is there today. Come quick before it goes.', 'Withdrawal charges are fixed. Fixed.', 'Transfer is pending. Wait small.', 'Odds are fine today. Play small.'],
		lagos: ['Cash is scarce again. I have small.', 'Your alert has not come. Wait.'],
		abuja: ['Ministry salary is in. Everybody is here.', 'Withdraw small. Big notes finished.'],
		ph: ['Light is off but POS is on battery.', 'Charges are small. Small, I said.'],
		abroad: ['Rate is good today. Send now.', 'Your mum will get it in ten minutes.', 'ID please. It is the rule.', 'Small fee. Fast transfer.'],
		london: ['Pounds to naira? Good rate today.', 'Family in Lagos? They will smile today.'],
		toronto: ['Send before Friday. Rates change.', 'Card machine is down? Cash works.'],
		houston: ['Dollar is strong. Your people will be happy.', 'Wire it or cash pickup? Your choice.']
	},
	bank: {
		ng: ['Your BVN, please.', 'Network is slow. Have a seat.', 'Fill the form in blue ink. Blue.', 'Token is not working? Go to customer care.'],
		lagos: ['Marina traffic is the real queue.', 'The ATM is fine. Mostly.'],
		abuja: ['Account officer is in a meeting. Wait.', 'Civil service salary account? Floor two.'],
		ph: ['Oil money comes, oil money goes. Save small.', 'Light is off. Generator is on. We are working.'],
		abroad: ['Proof of address, please.', 'Your credit score will grow. Slowly.', 'Next customer, please.', 'Online banking is easier. Really.'],
		london: ['Appointments only for mortgages.', 'Your card will arrive in seven working days.'],
		toronto: ['Newcomer account? We have a package.', 'Your credit history starts today.'],
		houston: ['Checking or savings? Both is fine.', 'Drive-through is faster. Just saying.']
	},
	bar: {
		ng: ['Pepper soup is hot. The generator is not. We manage.', 'Match starts in ten. Sit.', 'Cold drinks finished. Cool ones remain.', 'Do not shout at the TV. It cannot hear you.'],
		lagos: ['Point and kill, or pepper soup? Both is better.', 'Away fans sit on that side.'],
		abuja: ['Suya is outside. Drinks are inside.', 'Big men watch here too. Quietly.'],
		ph: ['Catfish pepper soup is the best in PH. Ask anybody.', 'Light is stable tonight. Watch in peace.'],
		abroad: ['First round is on you. House rules.', 'Match is on the big screen.', 'Kitchen closes at nine.', 'ID, please. Even you.'],
		london: ['Quiz night on Tuesday. Bring your brain.', 'Last orders at quarter to. Do not rush.'],
		toronto: ['The hockey team is losing. As usual.', 'Patio is open till the snow.'],
		houston: ['Cold beer, hot day, loud TV.', 'Baseball tonight. Grab a seat.']
	},
	carLot: {
		ng: ['Tokunbo. Belgium. Clean title.', 'Test drive is free. Fuel is not.', 'This one is a lady driven. Promise.', 'Bring cash, I will dash you a fuel.'],
		lagos: ['Lagos roads will test it. It will pass.', 'The old saloon is the people\'s car.'],
		abuja: ['Clean car for clean roads.', 'SUVs are going fast this month.'],
		ph: ['Floods? This one has high clearance.', 'Engine is sound. Listen.'],
		abroad: ['Low mileage, one owner.', 'Financing available, if your credit is right.', 'Ask me about the warranty. Go on.', 'Test drive round the block?'],
		london: ['Low emission zone compliant. Promise.', 'Parking is the real cost here.'],
		toronto: ['Block heater included.', 'Salt eats cars here. This one survived.', 'Winter tires included. Maybe.'],
		houston: ['Truck or sedan? This is Texas, so truck.', 'AC works. That is the main thing.']
	},
	gym: {
		ng: ['First day? Start small.', 'Generator is on, treadmill is working.', 'Mirror selfie is free. Workout is not.', 'Drink water. Plenty.'],
		lagos: ['Lagos heat is the best sauna.', 'Beach body season is every season.'],
		abuja: ['Morning run crowd is gone. Your turn.', 'Big men come at six. Small men at seven.'],
		ph: ['Treadmill is working today. Use it.', 'No soot in here. Breathe.'],
		abroad: ['Wipe the bench after.', 'Leg day? Do not skip it.', 'Free trial is one week.', 'Membership is monthly. Cancel any time.'],
		london: ['Busy at six. Come at eight.', 'Squat rack is free. For once.'],
		toronto: ['Winter bulk season. Eat well.', 'Treadmills face the snow. Enjoy.'],
		houston: ['AC is strong. Lift strong.', 'Everybody is bigger here. Do not compare.']
	},
	laundry: {
		ng: ['Your clothes will be ready Thursday.', 'Starch or no starch?', 'That stain is stubborn. I will try.', 'Iron only, or wash and iron?'],
		lagos: ['Owambe clothes need special care. I know.', 'No light, but the charcoal iron works.'],
		abuja: ['Kaftan needs starch. Plenty starch.', 'Civil servants bring shirts on Monday.'],
		ph: ['Soot entered your white shirt. I will remove it.', 'Rainy season. Drying takes time.'],
		abroad: ['Machines take coins or card.', 'Dryer number three is broken.', 'Fold service is extra.', 'Sixty minutes for wash and dry.'],
		london: ['Your trainers cannot go in the dryer.', 'Rain all week. Use our dryers.'],
		toronto: ['Winter coats? Dry clean only.', 'Snowy boots stay at the door, please.'],
		houston: ['AC is on. Wait inside.', 'Big load? Use the big machine.']
	},
	clinic: {
		ng: ['Sit, the doctor will call you.', 'Malaria test first. Then we talk.', 'Bring your card next time.', 'Rest. Drink water. Come back if it continues.'],
		lagos: ['Typhoid and malaria. The Lagos combo.', 'Stress? Lagos is the diagnosis.'],
		abuja: ['Your blood pressure is high. Is it the ministry?', 'Dry season. Drink water.'],
		ph: ['The soot is in your chest again.', 'Cough syrup and rest.'],
		abroad: ['Photo ID and your date of birth, please.', 'The wait is about forty minutes.', 'Fill this form and take a seat.', 'Any allergies?'],
		london: ['Appointments open at eight. They go by five past.', 'The receptionist will triage you.'],
		toronto: ['Walk-in wait is two hours today.', 'Health card? Okay. Sit.', 'Health card, please.'],
		houston: ['Insurance card? No? Okay. Sit, sit.', 'Urgent care, not emergency. Sit.']
	},
	school: {
		ng: ['Lessons start at eight. Do not be late.', 'IELTS prep is on Saturdays.', 'Bring your own pen. And your brain.', 'Pay before the class, not after.'],
		lagos: ['Lagos traffic is no excuse for late coming.', 'Our students pass. Mostly.'],
		abuja: ['Quiet classroom. Quiet.', 'Exam season. Everybody is here.'],
		ph: ['Light is stable for exams. Pray.', 'Your English is good. Make it better.'],
		abroad: ['Library card is free.', 'Quiet, please. Somebody is reading.', 'Wi-Fi password is on the board.', 'Job help on Thursdays.'],
		london: ['Printing is ten pence a page.', 'Warm space on cold days. Stay.'],
		toronto: ['Newcomer help desk is upstairs.', 'Borrow a laptop for two hours.'],
		houston: ['AC is free. Reading is free. Stay.', 'Resume workshop on Wednesdays.']
	},
	church: {
		ng: ['Welcome. God bless you.', 'Service starts at eight. Come early.', 'Your visa will come. Believe.', 'Offering is not by force. But give.'],
		lagos: ['Night vigil on Friday. Bring your mat.', 'Thanksgiving next Sunday. Come with your family.'],
		abuja: ['Choir practice is on Thursday.', 'Big men worship here too.'],
		ph: ['Crusade this weekend. Come.', 'Prayer against the soot is on Wednesday.'],
		abroad: ['Service is at ten. Come early, the parking is a test of faith.', 'Jollof after service. Stay.', 'Welcome. Where are you from?', 'We pray for visas and jobs on Wednesdays.'],
		london: ['Three hours, but the jollof is worth it.', 'Bring a coat. The hall is cold.'],
		toronto: ['Winter does not stop service.', 'Newcomers ministry meets after service.'],
		houston: ['Pastor is from Ikorodu. He knows your mother.', 'Sunday school at nine.']
	},
	mosque: {
		ng: ['Assalamu alaikum. Shoes on the rack.', 'Wudu is behind. Water is running today.', 'Jamaah is in fifteen minutes.', 'Friday prayer starts at one.'],
		lagos: ['The hall is full on Friday. Come early.', 'Ramadan iftar is here every evening.'],
		abuja: ['Quiet please. The imam is reading.', 'Wudu water is cold. Good.'],
		ph: ['Small mosque, big welcome.', 'Prayer times are on the board.'],
		abroad: ['Assalamu alaikum. Shoes on the rack, please.', 'Prayer times are on the screen.', 'Wudu area is downstairs.', 'Welcome, brother. Welcome, sister.'],
		london: ['Jumu\'ah is full. Overflow room upstairs.', 'Tea after Isha. Stay.'],
		toronto: ['Shoes and boots on the rack. Warm carpet inside.', 'Weekend Arabic class for children.'],
		houston: ['Courtyard is cool in the evening.', 'Community dinner on Saturday.']
	},
	office: {
		ng: ['Who are you here to see?', 'Sign the visitors book, please.', 'The lift is not working. Stairs.', 'Wait at reception. Somebody will come.'],
		lagos: ['Lagos traffic made everybody late. Including me.', 'Interviews are on the third floor.'],
		abuja: ['Files move when they are followed up.', 'The director is not on seat.'],
		ph: ['Oil company visitors, floor two.', 'Light is from the generator. Do not touch anything.'],
		abroad: ['Visitor pass, please.', 'Sign in on the tablet.', 'Meetings are on the second floor.', 'Can I help you?'],
		london: ['Hybrid day. Half the desks are empty.', 'Fire drill at eleven.'],
		toronto: ['Elevator is on the left.', 'Lunch-and-learn at noon.'],
		houston: ['Parking validation at the desk.', 'Energy company floors are upstairs.']
	},
	officeTower: {
		ng: ['Security check first.', 'Thirty floors. The lift is working today.', 'Who are you here to see?', 'Visitors tag, please.'],
		lagos: ['Marina view from the top. Nice.', 'Big men offices are upstairs.'],
		abuja: ['Ministry people come here for meetings.', 'Central area. Very central.'],
		ph: ['Oil companies on every floor.', 'Generator runs the lift. Pray.'],
		abroad: ['Badge in at the turnstile.', 'Forty floors. Ears will pop.', 'Visitor pass, please.', 'Reception is on the ground floor.'],
		london: ['Tower people. Busy people.', 'Lift to the top floor is express.'],
		toronto: ['The tunnel connects to the next tower.', 'Bank floors need a pass.'],
		houston: ['Energy companies, every floor.', 'Tunnels connect downtown. Stay cool.']
	},
	police: {
		ng: ['Sit. Somebody will attend to you.', 'Is it a report or a complaint? They are different books.', 'No be here you go dey beg, oga.', 'Statement forms are on the bench. Pens are not.'],
		lagos: ['The generator is on. The suspect is in the next room.', 'Traffic offences: the other window.'],
		abuja: ['Speak slowly. The register is old.', 'The DPO is in a meeting with the Commissioner.'],
		ph: ['Bring a witness. A real one.', 'Your matter is on the board. The board is outside.'],
		abroad: ['Take a number and a seat.', 'Is this about a crime or a lost wallet?', 'Statements are taken at this desk.', 'Please keep your voice down.'],
		london: ['Take a seat. The kettle is not for the public.', 'Crime number first, then the form.'],
		toronto: ['Have a seat. Someone will be with you shortly.', 'The coffee machine is out of order. So is the other one.'],
		houston: ['Sign in on the clipboard, please.', 'Is this about a report? Window two.']
	},
	hotel: {
		lagos: ['Welcome. Checking in?', 'Pool is for guests only. Brunch is for everybody.', 'The lounge is upstairs.', 'Generator is twenty-four hours. Relax.', 'Aircon in every room.', 'Big men stay here. You too, today.']
	}
};
/** the keeper's line pool for this lot's category and city: the country's lines plus the city's own */
export function lotLines(lot: Pick<Lot, 'cat' | 'city'>): string[] {
	const p = LINES[lot.cat];
	if (!p) return [];
	return [...(p[isNgCity(lot.city) ? 'ng' : 'abroad'] ?? []), ...(p[lot.city] ?? [])];
}
/** a doorstep's flavour line (§3.3), stable per lot */
const FLAVOUR: Partial<Record<LotCat, Partial<Record<'ng' | 'abroad', string[]>>>> = {
	house: { ng: ['Gate, generator, and a dog that does not bark.', 'Two storeys, one landlord, many rules.', 'Bungalow with a mango tree. The mangoes are the landlord\'s.'], abroad: ['Neat front garden. The bins go out on Tuesday.', 'Three bedrooms, one bathroom, many opinions.', 'The neighbours wave. Sometimes.'] },
	compound: { ng: ['Eight rooms, one toilet, a landlord in Abeokuta.', 'Face-me-I-face-you. Everybody knows your business.', 'Twelve rooms, one tap, a queue at six.'], abroad: ['Six rooms, one kitchen, a rota nobody follows.', 'Shared house. Label your food.', 'The landlord lives abroad. Abroad from abroad.'] },
	flats: { ng: ['Four floors, no lift, plenty stairs.', 'Estate gate closes at ten.', 'Water is pumped at six. Fill your buckets.'], abroad: ['Buzzer is broken. Call from outside.', 'Laundry room in the basement.', 'Parcel lockers in the lobby.'] },
	tower: { ng: ['Twenty floors, two lifts, one working.', 'The view is the rent.', 'Security at the gate asks your name twice.'], abroad: ['Concierge at the desk. Fob to enter.', 'The lifts are slow. The rent is not.', 'Balcony with a view of other balconies.'] }
};
export function lotFlavour(lot: Pick<Lot, 'id' | 'cat' | 'city'>): string {
	const pool = FLAVOUR[lot.cat]?.[isNgCity(lot.city) ? 'ng' : 'abroad'] ?? [];
	return pool.length ? pool[hash32(`flavour:${lot.id}`) % pool.length] : '';
}
/** the feed line of a service (§3.6), naming the keeper: "💊 Pharm. Ronke sold you paracetamol and a glucose drink." */
export function lotServiceLine(lot: Lot, use: LotServiceKey, now: number): string {
	const s = LOT_SERVICES[use];
	const k = lotKeeper(lot, now);
	const line = s.lines[hash32(String(now)) % s.lines.length];
	return `${s.emoji} ${line.replace('{K}', k?.tag ?? 'The keeper')}`;
}

// ---------------------------------------------------------------- interiors (§6.1)

const at = (slot: SlotName, clip?: SimClip): SpotAt => ({ slot, ...(clip ? { clip } : {}) });
const SPOTS: Partial<Record<LotCat, Record<string, SpotAt>>> = {
	kiosk: { eat: at('counter', 'sitEat'), buy: at('shelf', 'browse'), steal: at('corner') },
	eatery: { eat: at('table', 'sitEat') },
	grill: { eat: at('table', 'sitEat') },
	market: { 'leisure:haggle': at('shelf', 'browse'), eat: at('table', 'sitEat'), clothes: at('rack'), furniture: at('shelf'), steal: at('corner') },
	pharmacy: { 'service:meds': at('counter', 'talk'), buy: at('shelf', 'browse') },
	salon: { 'leisure:freshcut': at('mirror', 'sit'), 'service:groom': at('mirror', 'sit') },
	barber: { 'service:groom': at('mirror', 'sit') },
	tailor: { clothes: at('rack', 'browse') },
	phone: { buy: at('shelf', 'browse') },
	money: { 'widget:bet': at('counter', 'talk'), 'widget:send': at('counter', 'talk'), steal: at('corner') },
	bank: { 'widget:bank': at('counter', 'talk'), buy: at('counter', 'talk') },
	bar: { 'leisure:match': at('screen', 'sit'), 'leisure:pub': at('screen', 'sit'), 'leisure:patio': at('screen', 'sit'), eat: at('table', 'sitEat'), 'widget:bet': at('counter', 'talk') },
	carLot: { 'widget:cars': at('shelf', 'browse') },
	gym: { 'leisure:gym': at('bench', 'lift') },
	laundry: { 'service:wash': at('counter', 'talk') },
	clinic: { 'leisure:checkup': at('bed', 'sit'), 'service:gp': at('bed', 'sit'), buy: at('counter', 'talk') },
	school: { 'widget:study': at('desk', 'sitType') },
	church: { 'leisure:worship': at('pew', 'praise'), 'leisure:church': at('pew', 'praise') },
	mosque: { 'leisure:worship': at('mat', 'salah'), 'leisure:jumuah': at('mat', 'salah') },
	office: { 'widget:bank': at('counter', 'talk') },
	officeTower: { 'widget:bank': at('counter', 'talk') },
	hotel: { eat: at('table', 'sitEat'), 'leisure:cocktails': at('bar', 'talk') },
	police: { 'widget:police': at('counter', 'talk') }
};
/** the mosque hall abroad: the city's own (interiors.ts INTERIORS, hm M) */
const HALL: Partial<Record<City, 'victorian' | 'centre' | 'courtyard'>> = { london: 'victorian', toronto: 'centre', houston: 'courtyard' };
/** the keeper's slot: the template's serve or counter (§2.5) */
export const KEEPER_SLOT: Partial<Record<LotCat, SlotName>> = { eatery: 'serve', grill: 'serve', salon: 'serve', barber: 'serve', tailor: 'serve', gym: 'serve', church: 'stage', mosque: 'stage' };
const interiorMemo = new Map<LotId, InteriorDef | null>();
/** the InteriorDef a lot opens into (§6.1): the venues' templates, the spots its offer has, the job board when it has sectors */
export function lotInterior(lot: Lot): InteriorDef | null {
	if (interiorMemo.has(lot.id)) return interiorMemo.get(lot.id)!;
	const def = LOT_CATS[lot.cat];
	if (!def.interior) {
		interiorMemo.set(lot.id, null);
		return null;
	}
	const ng = isNgCity(lot.city);
	const o = lotOffer(lot);
	const spots = SPOTS[lot.cat] ?? {};
	const want = new Set<string>([
		...(o.eat.length ? ['eat'] : []),
		...(o.buy.length ? ['buy'] : []),
		...(o.clothesAt || o.clothesFabric ? ['clothes'] : []),
		...(o.furnitureAt ? ['furniture'] : []),
		...(o.crimes.length ? ['steal'] : []),
		...o.leisure.map((k) => `leisure:${k}`),
		...o.widgets.map((w) => `widget:${w}`),
		...o.services.map((s) => `service:${s}`)
	]);
	const spotAt: Record<string, SpotAt> = {};
	for (const k of want) spotAt[k] = spots[k] ?? (k.startsWith('service:') ? at(LOT_SERVICES[k.slice(8) as LotServiceKey].slot, LOT_SERVICES[k.slice(8) as LotServiceKey].clip) : at('counter', 'talk'));
	if (o.jobs.length) spotAt['widget:jobs'] = at('board');
	const seed = hash32(lot.id);
	const out: InteriorDef = {
		template: def.interior.template,
		variant: ng ? def.interior.ng : def.interior.abroad,
		sign: lotSign(lot).name,
		...(lot.cat === 'church' ? { style: ng && seed % 10 < 7 ? ('pentecostal' as const) : ('parish' as const) } : {}),
		...(lot.cat === 'mosque' && HALL[lot.city] ? { hall: HALL[lot.city] } : {}),
		at: spotAt
	};
	interiorMemo.set(lot.id, out);
	return out;
}

// ---------------------------------------------------------------- around here (§8), homes (§3.3), job boards (§3.5)

const rad = (d: number) => (d * Math.PI) / 180;
function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
	const dLat = rad(b.lat - a.lat);
	const dLon = rad(b.lon - a.lon);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
	return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** road km as location.ts reckons it: crow × 1.3, one decimal, at least 0.3 */
const roadKmLL = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => Math.max(TRANSPORT.minKm, Math.round(haversineKm(a, b) * TRANSPORT.roadFactor * 10) / 10);
/** the city's lots within `km` road km of `from`, nearest first */
export function lotsNear(city: City, from: { lat: number; lon: number }, km: number): { lot: Lot; km: number }[] {
	return lotsOf(city)
		.map((lot) => ({ lot, km: roadKmLL(from, lot) }))
		.filter((x) => x.km <= km)
		.sort((a, b) => a.km - b.km || (a.lot.id < b.lot.id ? -1 : 1));
}

/**
 * Homes on lots (§3.3), deterministic: for each AREAS key, its residential lots by distance from the area's anchor; your
 * properties (by id) take the nearest first, then other players' houses in the order given (/api/houses). Overflow stays
 * on the area's pin. Owners who hid their houses never reach here (the API leaves them out). Nigeria only this round.
 */
export function bindHomes(city: City, props: readonly { id: number; area: string; residence?: boolean }[], others: readonly { handle: string; area: string }[]): Map<LotId, HomeBinding> {
	const out = new Map<LotId, HomeBinding>();
	if (!isNgCity(city)) return out;
	const c = decode(city);
	const byArea = new Map<string, Lot[]>();
	for (const lot of c.list) {
		if (!lot.area || !LOT_CATS[lot.cat].residential) continue;
		const a = byArea.get(lot.area);
		if (a) a.push(lot);
		else byArea.set(lot.area, [lot]);
	}
	for (const [area, lots] of byArea) {
		const anchor = Object.hasOwn(c.anchors, area) ? c.anchors[area] : { x: lots.reduce((s, l) => s + l.x, 0) / lots.length, y: lots.reduce((s, l) => s + l.y, 0) / lots.length };
		lots.sort((a, b) => Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y) || (a.id < b.id ? -1 : 1));
		let i = 0;
		for (const p of [...props].filter((q) => q.area === area).sort((a, b) => a.id - b.id)) {
			if (i >= lots.length) break;
			out.set(lots[i++].id, { lot: lots[i - 1].id, mine: true, propId: p.id, ...(p.residence ? { residence: true } : {}) });
		}
		for (const o of others) {
			if (o.area !== area) continue;
			if (i >= lots.length) break;
			out.set(lots[i++].id, { lot: lots[i - 1].id, mine: false, handle: o.handle });
		}
	}
	return out;
}

/** §3.5: the job lists by sector */
export const SECTOR_JOBS: Record<Sector, { ng: string[]; abroad: string[] }> = {
	street: { ng: ['okada', 'pos', 'trader', 'abjKeke', 'abjTrader', 'abjTea', 'phTrader', 'phFerry'], abroad: ['delivery', 'uber'] },
	food: { ng: ['waiter', 'chef', 'abjWaiter', 'phWaiter', 'phBole'], abroad: ['timmies', 'retail'] },
	beauty: { ng: ['stylist', 'presenter', 'abjPresenter', 'creator', 'dj', 'phDj'], abroad: [] },
	security: { ng: ['bouncer', 'lifeguard', 'phSecurity'], abroad: ['security'] },
	finance: { ng: ['banker', 'accountant', 'lawyer', 'abjBanker', 'abjAccountant', 'abjCivil', 'abjContract', 'phAccountant'], abroad: ['accountant'] },
	tech: { ng: ['techbro', 'abjTech', 'phTech'], abroad: ['techbro'] },
	health: { ng: ['nurse', 'abjNurse', 'phNurse'], abroad: ['nurse', 'care', 'psw', 'cna'] },
	education: { ng: ['teacher'], abroad: [] },
	energy: { ng: ['phOil'], abroad: ['oil', 'warehouse'] }
};
export const SECTOR_LABEL: Record<Sector, string> = { street: 'street', food: 'food & hospitality', beauty: 'beauty & media', security: 'security', finance: 'finance & law', tech: 'tech', health: 'health & care', education: 'education', energy: 'energy & logistics' };
export interface JobRow {
	key: string;
	sector: Sector;
	/** the workplace (a venue id): the shift happens there, never at the lot */
	place: string;
	name: string;
	emoji: string;
	/** a shift's base pay in the city's currency (minor units): level 1 in Nigeria, the shift abroad */
	pay: number;
	/** Nigeria: the item keys the job needs ('ican'), or null */
	needs: string[] | null;
}
/** the job board's rows (§3.5): this city's jobs in these sectors, in sector then config order (the page sorts by distance) */
export function jobsFor(city: City, sectors: readonly Sector[], phase: 'ng' | 'abroad' | string): JobRow[] {
	const out: JobRow[] = [];
	const seen = new Set<string>();
	const ng = isNgCity(city);
	void phase;
	for (const s of sectors) {
		if (!Object.hasOwn(SECTOR_JOBS, s)) continue;
		for (const key of SECTOR_JOBS[s][ng ? 'ng' : 'abroad']) {
			if (seen.has(key)) continue;
			if (ng) {
				const j = own(NG_JOBS, key);
				if (!j || j.city !== city) continue;
				seen.add(key);
				out.push({ key, sector: s, place: j.place, name: j.name, emoji: j.emoji, pay: j.levels[0]?.pay ?? 0, needs: j.needs?.length ? [...j.needs] : null });
			} else {
				const j = own(ABROAD_JOBS[city], key);
				if (!j) continue;
				seen.add(key);
				out.push({ key, sector: s, place: j.place, name: j.name, emoji: '💼', pay: j.pay, needs: null });
			}
		}
	}
	return out;
}

// ---------------------------------------------------------------- checks used by scripts/lot-rules.ts

/** every key a lot offers exists in its city's config (lot-rules §12.1.4); returns the missing ones */
export function missingKeys(lot: Lot): string[] {
	const o = lotOffer(lot);
	const bad: string[] = [];
	for (const k of o.eat) if (!own(ABROAD_FOOD[lot.city], k)) bad.push(`eat:${k}`);
	for (const k of o.leisure) if (!own(ABROAD_LEISURE[lot.city], k)) bad.push(`leisure:${k}`);
	for (const k of o.buy) {
		const it = own(ITEMS, k);
		if (!it || (it.cities && !it.cities.includes(lot.city)) || (it.phase === 'ng' && !isNgCity(lot.city)) || (it.phase === 'abroad' && isNgCity(lot.city))) bad.push(`buy:${k}`);
	}
	for (const k of o.crimes) {
		const c = own(CRIMES, k);
		if (!c || !!c.abroad === isNgCity(lot.city)) bad.push(`crime:${k}`);
	}
	const venues = new Set(PLACES[lot.city].map((p) => p.id));
	if (o.clothesAt && !venues.has(o.clothesAt)) bad.push(`clothesAt:${o.clothesAt}`);
	if (o.furnitureAt && !venues.has(o.furnitureAt)) bad.push(`furnitureAt:${o.furnitureAt}`);
	return bad;
}
export const WIDGETS_AT_LOTS: readonly Widget[] = ['bet', 'send', 'bank', 'cars', 'study', 'police'];
