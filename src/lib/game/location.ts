/**
 * Where you are and how you get somewhere else in your city (SIM-SPEC §1): distances from the real coordinates,
 * transport quotes and fares, the 'auto' pick, and which places each action runs at (`needsAt`).
 * Pure: imports config, places, money and the contract (types and one helper). The engine (`go`, `requireAt`,
 * `actWithGo`), the server (go-and-do) and the client (the place card, the transport picker, the workbar's commute)
 * all quote from here, so the card always shows what the server charges.
 */
import venues from './geo/venues.json';
import { CITY_TRANSFORMS } from './geo/cities.ts';
import { ABROAD_FOOD, ABROAD_JOBS, ABROAD_LEISURE, CARS, CRIMES, DESTS, ITEMS, LAGOS_UTC_OFFSET_MS, NG_CITY_INFO, NG_JOBS, NPCS, TRANSPORT } from './config.ts';
import { PLACES, PLACE_BY_ID, type Widget } from './places.ts';
import { fmtMoney } from './money.ts';
import { isLot, isLotId, lotById, lotName, lotOffer, lotOpen, lotsWith, type LotKind } from './lots.ts';
import { policeStationId } from './policeLots.ts';
import { isNgCity, type Action, type City, type Currency, type PlayerState } from './types.ts';
import { originOf, placeTitle } from './origins.ts';
import type { Mode, PlaceId, TripQuote } from '../sim/contract.ts';

// ---------------------------------------------------------------- distance (§1.2)

type LatLon = { lat: number; lon: number };
const VENUES = venues as unknown as Record<City, Record<string, LatLon>>;
const own = <T>(t: Record<string, T> | undefined, k: string | undefined): T | undefined => (t && k && Object.hasOwn(t, k) ? t[k] : undefined);
const R_EARTH_KM = 6371.0088;
const rad = (d: number) => (d * Math.PI) / 180;
function haversineKm(a: LatLon, b: LatLon): number {
	const dLat = rad(b.lat - a.lat);
	const dLon = rad(b.lon - a.lon);
	const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
	return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** is `id` a place of this city ('home' included): a venue, or an active lot of the city (CITY-ALIVE §5.1) */
export const isPlace = (city: City, id: string): boolean => !!PLACE_BY_ID(city, id) || isLot(city, id);
/** a place's real coordinates: a venue's from geo/venues.json, a lot's from the registry */
const latLonOf = (city: City, id: PlaceId): LatLon | undefined => own(VENUES[city], id) ?? lotById(city, id) ?? undefined;
/** a place's spot in map units (places.ts, or the lot's own) */
const mapXY = (city: City, id: PlaceId): { x: number; y: number } | undefined => PLACE_BY_ID(city, id) ?? lotById(city, id) ?? undefined;
const round1 = (x: number) => Math.round(x * 10) / 10;

/** crow distance between two places of `city`, km (haversine on geo/venues.json; places.ts x, y as the fallback) */
export function placeKm(city: City, a: PlaceId, b: PlaceId): number {
	if (a === b) return 0;
	const va = latLonOf(city, a);
	const vb = latLonOf(city, b);
	if (va && vb) return haversineKm(va, vb);
	const pa = mapXY(city, a);
	const pb = mapXY(city, b);
	if (!pa || !pb) return 0;
	return (Math.hypot(pa.x - pb.x, pa.y - pb.y) * CITY_TRANSFORMS[city].mPerUnit) / 1000;
}
/** road distance: crow × 1.3, one decimal, at least 0.3 km between two different places */
export function roadKm(city: City, a: PlaceId, b: PlaceId): number {
	if (a === b) return 0;
	return Math.max(TRANSPORT.minKm, round1(placeKm(city, a, b) * TRANSPORT.roadFactor));
}

// ---------------------------------------------------------------- time of day

const TZ: Record<City, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
const hourFmt = new Map<string, Intl.DateTimeFormat>();
/** the local hour (0-23) in `city` at `now` */
export function localHour(city: City, now: number): number {
	if (isNgCity(city)) return Math.floor(((now + LAGOS_UTC_OFFSET_MS) % 86_400_000) / 3_600_000);
	let f = hourFmt.get(city);
	if (!f) {
		f = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ[city] });
		hourFmt.set(city, f);
	}
	const h = Number(f.formatToParts(new Date(now)).find((x) => x.type === 'hour')?.value ?? 0);
	return Number.isFinite(h) ? h % 24 : 0;
}
const inWindow = (h: number, from: number, to: number) => (from <= to ? h >= from && h < to : h >= from || h < to);
/** 22:00–05:00 local time */
export const isNight = (city: City, now: number) => inWindow(localHour(city, now), TRANSPORT.night.from, TRANSPORT.night.to);
/** Lagos go-slow: 07:00–10:00 and 16:00–20:00 Lagos time, Lagos only */
export const isRush = (city: City, now: number) => city === 'lagos' && TRANSPORT.rush.windows.some(([a, b]) => inWindow(localHour(city, now), a, b));

// ---------------------------------------------------------------- modes and labels

/** the modes this city has for this player, in picker order (bike: Nigeria; train: London and Toronto; car: yours) */
export function modesFor(p: Pick<PlayerState, 'city' | 'car'>): Mode[] {
	const out: Mode[] = ['walk'];
	if (isNgCity(p.city)) out.push('bike');
	out.push('bus');
	if (TRANSPORT.train.fares[p.city]) out.push('train');
	out.push('ride');
	if (p.car && own(CARS, p.car)) out.push('car');
	return out;
}
const CAR_SHORT: Record<string, string> = { boxer: 'okada', corolla: 'old saloon', accord: 'saloon', camry: 'saloon', sienna: 'minivan', lexus: 'crossover', bmw3: 'saloon', prado: 'SUV', hilux: 'pickup', x5: 'SUV', gwagon: 'SUV', m5: 'saloon', lx: 'SUV', range: 'SUV', bentayga: 'SUV', urus: 'super SUV', maybach: 'limo', cullinan: 'SUV', phantom: 'limo', chiron: 'hypercar' };
/** 'Family saloon' → 'saloon' */
export function carShort(key: string): string {
	const c = own(CARS, key);
	if (!c) return 'car';
	return CAR_SHORT[key] ?? (c.name.replace(/\s+\d{4}$/, '').split(/\s+/).slice(1).join(' ') || c.name);
}
/** what the picker calls a mode here: 'Keke', 'Okada', 'Danfo / BRT', 'Tube', 'City bus', 'Your saloon' */
export function modeLabel(p: Pick<PlayerState, 'city' | 'car'>, m: Mode): { label: string; emoji: string } {
	switch (m) {
		case 'walk':
			return { label: 'Walk', emoji: '🚶' };
		case 'bike':
			return p.city === 'ph' ? { label: 'Okada', emoji: '🏍️' } : { label: 'Keke', emoji: '🛺' };
		case 'bus':
			return { label: p.city === 'lagos' ? 'Danfo / BRT' : p.city === 'toronto' || p.city === 'houston' ? 'City bus' : 'Bus', emoji: '🚌' };
		case 'train':
			return { label: p.city === 'toronto' ? 'Subway' : 'Tube', emoji: '🚇' };
		case 'ride':
			return { label: 'Ride-hail', emoji: '🚕' };
		case 'car':
			return { label: `Your ${carShort(p.car ?? '')}`, emoji: own(CARS, p.car ?? '')?.emoji ?? '🚗' };
	}
}
/** the word in a sentence: 'the danfo', 'the keke', 'the Tube', 'a ride' */
export function modeWord(p: Pick<PlayerState, 'city' | 'car'>, m: Mode): string {
	switch (m) {
		case 'walk':
			return 'the walk';
		case 'bike':
			return p.city === 'ph' ? 'the okada' : 'the keke';
		case 'bus':
			return p.city === 'lagos' ? 'the danfo' : 'the bus';
		case 'train':
			return p.city === 'toronto' ? 'the subway' : 'the Tube';
		case 'ride':
			return 'the ride';
		case 'car':
			return 'fuel';
	}
}

// ---------------------------------------------------------------- quotes (§1.3)

type QuoteInput = Pick<PlayerState, 'city' | 'at' | 'car' | 'cash' | 'energy' | 'currency' | 'cooldowns' | 'travelPref'>;
/** a transit pass covers buses and trains (London, Toronto) */
export const passCovers = (p: Pick<PlayerState, 'cooldowns'>, now: number) => (p.cooldowns?.passUntil ?? 0) > now;
const roundFare = (minor: number, cur: Currency) => (minor <= 0 ? 0 : cur === 'NGN' ? Math.max(1000, Math.round(minor / 1000) * 1000) : Math.max(5, Math.round(minor / 5) * 5));

/** One mode's quote for `km` road km now. Validity (ok, why) included. */
export function quoteMode(p: QuoteInput, m: Mode, km: number, now: number): TripQuote {
	const cur = p.currency;
	const { label, emoji } = modeLabel(p, m);
	const rush = isRush(p.city, now);
	const k = TRANSPORT.k;
	let fare = 0;
	let energy = 0;
	let hygiene = 0;
	let minutes = 0;
	let pass = false;
	let why: string | undefined;
	switch (m) {
		case 'walk': {
			energy = Math.ceil(TRANSPORT.walk.energyPerKm * km);
			hygiene = -Math.round(km);
			minutes = TRANSPORT.walk.minutesPerKm * km;
			if (km > TRANSPORT.walk.maxKm) why = `Too far to walk (${km.toFixed(1)} km)`;
			break;
		}
		case 'bike': {
			const b = TRANSPORT.bike;
			fare = (b.base + b.perKm * km) * k;
			hygiene = b.hygiene;
			minutes = b.minutes[0] + b.minutes[1] * km;
			if (!isNgCity(p.city)) why = `No ${label.toLowerCase()} here`;
			else if (km > b.maxKm) why = `Too far for a ${label.toLowerCase()} (${km.toFixed(1)} km)`;
			break;
		}
		case 'bus': {
			minutes = (TRANSPORT.busMinutes[0] + TRANSPORT.busMinutes[1] * km) * (rush ? TRANSPORT.rush.busMinutes : 1);
			if (isNgCity(p.city)) {
				const b = TRANSPORT.busNg;
				fare = Math.min(b.max, b.base + b.perKm * km) * k;
				energy = Math.min(b.maxEnergy, Math.ceil(km / b.kmPerEnergy)) + (rush ? TRANSPORT.rush.busEnergy : 0);
				hygiene = b.hygiene;
			} else {
				const b = TRANSPORT.busAbroad[p.city];
				if (!b) {
					why = 'No bus here';
					break;
				}
				pass = b.pass && passCovers(p, now);
				fare = pass ? 0 : b.fare * k;
				energy = Math.min(b.maxEnergy, Math.ceil(km / b.kmPerEnergy));
				hygiene = b.hygiene;
			}
			break;
		}
		case 'train': {
			const base = TRANSPORT.train.fares[p.city];
			minutes = TRANSPORT.train.minutes[0] + TRANSPORT.train.minutes[1] * km;
			energy = TRANSPORT.train.energy;
			if (!base) {
				why = 'No train here';
				break;
			}
			pass = passCovers(p, now);
			fare = pass ? 0 : base * k;
			if (km < TRANSPORT.train.minKm) why = `Too close for the ${label} (${km.toFixed(1)} km)`;
			break;
		}
		case 'ride': {
			const [base, perKm] = TRANSPORT.ride[cur];
			fare = (base + perKm * km) * k * (isNight(p.city, now) ? TRANSPORT.night.ride : 1) * (rush ? TRANSPORT.rush.ride : 1);
			minutes = (TRANSPORT.rideMinutes[0] + TRANSPORT.rideMinutes[1] * km) * (rush ? TRANSPORT.rush.rideMinutes : 1);
			break;
		}
		case 'car': {
			const car = own(CARS, p.car ?? '');
			minutes = (TRANSPORT.rideMinutes[0] + TRANSPORT.rideMinutes[1] * km) * (rush ? TRANSPORT.rush.rideMinutes : 1);
			if (!car) {
				why = 'No car';
				break;
			}
			const c = TRANSPORT.car;
			const perKm = cur === 'NGN' ? Math.min(c.ngMax, Math.max(c.ngMin, car.upkeep / 100)) : c.abroadPerKm[cur] * (1 + car.flex / c.flexDiv);
			fare = perKm * km * k;
			break;
		}
	}
	fare = roundFare(fare, cur);
	if (!why && energy > 0 && p.energy < energy) why = m === 'walk' ? 'Too tired to walk' : 'Too tired';
	if (!why && fare > 0 && p.cash < fare) why = `Need ${fmtMoney(fare, cur)} cash`;
	const q: TripQuote = { mode: m, label, emoji, km, fare, cur, energy, hygiene, minutes: Math.max(1, Math.round(minutes)), ok: !why };
	if (why) q.why = why;
	if (pass) q.pass = true;
	return q;
}

/** every mode this city offers you for the trip from p.at to `to`, each with ok or a short why; `best` marks what 'auto' picks */
export function quoteTrips(p: QuoteInput, to: PlaceId, now: number): TripQuote[] {
	if (!isPlace(p.city, to) || to === p.at) return [];
	const km = roadKm(p.city, p.at, to);
	const qs = modesFor(p).map((m) => quoteMode(p, m, km, now));
	const best = pickAuto(p, qs, km);
	if (best) for (const q of qs) if (q.mode === best) q.best = true;
	return qs;
}

function pickAuto(p: QuoteInput, qs: TripQuote[], km: number): Mode | null {
	const q = (m: Mode) => qs.find((x) => x.mode === m);
	const ok = (m: Mode) => !!q(m)?.ok;
	// 1. the transport you picked last, when it works for this trip
	if (p.travelPref && ok(p.travelPref)) return p.travelPref;
	// 2. a short walk when you have energy to spare
	const walk = q('walk');
	if (walk?.ok && km <= TRANSPORT.walk.autoMaxKm && p.energy >= TRANSPORT.walk.autoSpare + walk.energy) return 'walk';
	// 3. your own car
	if (ok('car')) return 'car';
	if (!isNgCity(p.city)) {
		// 4. abroad: what the pass covers, else the cheaper of train and bus
		const train = q('train');
		const bus = q('bus');
		if (train?.ok && train.pass) return 'train';
		if (bus?.ok && bus.pass) return 'bus';
		const cands = [train, bus].filter((x): x is TripQuote => !!x?.ok).sort((a, b) => a.fare - b.fare);
		if (cands.length) return cands[0].mode;
	} else {
		// 5. Nigeria: the danfo, then the keke
		if (ok('bus')) return 'bus';
		if (ok('bike')) return 'bike';
	}
	// 6. a ride; 7. a long walk
	if (ok('ride')) return 'ride';
	if (walk?.ok) return 'walk';
	return null;
}

/**
 * The commute (the workbar's Clock in): the cheapest sensible way to `to`, whatever you took last. One late-night
 * ride-hail must not become every morning's ₦4,800 trip to a ₦5,000 shift (playtest, update 3), so `travelPref` is
 * ignored here. `keep` is the energy the action after the trip needs: a mode that would leave you short of it is not
 * sensible. Order: a short walk with energy to spare; the cheapest fare of bus, keke/okada, train and your car (a
 * transit pass makes bus and train free; a tie goes to the quicker); a ride; a long walk. Null when nothing works
 * (`autoRefusal` says why). The client sends the mode it shows, so the fare on the button is the fare charged.
 */
export function commuteQuote(p: QuoteInput, to: PlaceId, now: number, keep = 0): TripQuote | null {
	const qs = quoteTrips(p, to, now);
	if (!qs.length) return null;
	const left = (q: TripQuote) => p.energy - q.energy;
	const fits = (q: TripQuote | undefined): q is TripQuote => !!q?.ok && left(q) >= keep;
	const walk = qs.find((q) => q.mode === 'walk');
	if (fits(walk) && walk.km <= TRANSPORT.walk.autoMaxKm && left(walk) >= Math.max(keep, TRANSPORT.walk.autoSpare)) return walk;
	const paid = qs.filter((q) => q.mode !== 'walk' && q.mode !== 'ride' && fits(q)).sort((a, b) => a.fare - b.fare || a.minutes - b.minutes);
	if (paid.length) return paid[0];
	const ride = qs.find((q) => q.mode === 'ride');
	if (fits(ride)) return ride;
	if (fits(walk)) return walk;
	return null;
}
/** the mode's short name on a button: 'Danfo', 'Keke', 'Okada', 'City bus', 'Tube', 'Ride-hail', 'Walk', 'Your saloon' */
export const modeShort = (p: Pick<PlayerState, 'city' | 'car'>, m: Mode): string => modeLabel(p, m).label.split(' / ')[0];

/** the mode 'auto' means for this trip (§1.4), or null when nothing works (`autoRefusal` says why) */
export function autoMode(p: QuoteInput, to: PlaceId, now: number): Mode | null {
	const qs = quoteTrips(p, to, now);
	return qs.find((q) => q.best)?.mode ?? null;
}
/** the best reason no mode works: "Need ₦430 for the danfo. Withdraw on your bank app, or walk part of it." */
export function autoRefusal(p: QuoteInput, to: PlaceId, now: number): string {
	const qs = quoteTrips(p, to, now);
	const cheapest = qs.filter((q) => q.fare > 0 && /^Need /.test(q.why ?? '')).sort((a, b) => a.fare - b.fare)[0];
	if (cheapest) return `Need ${fmtMoney(cheapest.fare, cheapest.cur)} for ${modeWord(p, cheapest.mode)}. Withdraw on your bank app, or walk part of it.`;
	if (qs.some((q) => /tired/i.test(q.why ?? ''))) return 'Too tired for that. Take a ride or rest first.';
	return 'No way to get there from here right now.';
}

// ---------------------------------------------------------------- where actions run (§1.6)

/** the places of the city with this widget: venues, then the lots that have it (CITY-ALIVE §5.3); with `now`, open lots only */
export const placesWith = (city: City, w: Widget, now?: number): PlaceId[] => [...(PLACES[city] ?? []).filter((x) => x.widgets?.includes(w)).map((x) => x.id), ...lotsWith(city, 'widget', w, now)];
/** the ones of `ids` that are places of this city */
const inCity = (city: City, ids: readonly string[] | undefined): PlaceId[] => (ids ?? []).filter((id) => isPlace(city, id));
/** a list, or null (the engine refuses with its own message) when the city has none */
const orNull = (ids: PlaceId[]) => (ids.length ? ids : null);
const STUDY_PIECES = new Set(['desk', 'wfhDesk', 'bookshelf']);
/** a desk, work-from-home desk or bookshelf placed in your home in this city */
export const hasStudyPiece = (p: Pick<PlayerState, 'pieces' | 'city'>) => (p.pieces ?? []).some((c) => c.city === p.city && !!c.at && STUDY_PIECES.has(c.key));

type Rule<T extends Action['type']> = (p: PlayerState, a: Extract<Action, { type: T }>, now?: number) => PlaceId[] | null;
type Rules = { [T in Action['type']]: Rule<T> };
const phone = () => null;
const home = () => ['home'];
const bank = (p: PlayerState, _a: unknown, now?: number) => orNull(placesWith(p.city, 'bank', now));
/**
 * A key sold at venues and at lots (CITY-ALIVE §5.3): the venues, then the lots offering it (open ones only, with `now`).
 * Sold here but every seller closed now: [] (the engine says when it opens). Sold nowhere in the city: null, as before,
 * except a lots-only key (no venue at all), which is [] so it never becomes a phone thing.
 */
function sellers(p: PlayerState, venues: readonly string[] | undefined, kind: LotKind, key: string, now?: number): PlaceId[] | null {
	const out = [...inCity(p.city, venues), ...lotsWith(p.city, kind, key, now)];
	if (out.length) return out;
	if (now !== undefined && lotsWith(p.city, kind, key).length) return [];
	return venues && venues.length ? null : [];
}

/**
 * Every action type has a rule (a Record over Action['type']: a new action without one does not compile).
 * null: anywhere (a phone thing, or the engine refuses it with its own message). Otherwise the places in p.city.
 */
const RULES: Rules = {
	go: phone,
	work: (p, a) => {
		if (p.phase === 'ng') {
			const job = own(NG_JOBS, p.job ?? '');
			return job && job.city === p.city && isPlace(p.city, job.place) ? [job.place] : null;
		}
		const job = own(ABROAD_JOBS[p.city], a.job ?? '');
		return job && isPlace(p.city, job.place) ? [job.place] : null;
	},
	clockOut: phone,
	rest: home,
	// CITY-ALIVE §0.3.7: the hunt stays at the venues (a lot id is nowhere to hunt: the engine refuses it, no trip first)
	hunt: (p, a) => (PLACE_BY_ID(p.city, a.place) ? [a.place] : null),
	gist: (p, a) => orNull(inCity(p.city, own(NPCS[p.city], a.npc)?.haunts)),
	steal: (p, a, now) => {
		const c = own(CRIMES, a.key);
		return c ? sellers(p, c.places, 'crime', a.key, now) : null;
	},
	enrol: (p) => orNull(placesWith(p.city, 'campus')),
	lecture: (p) => orNull(placesWith(p.city, 'campus')),
	exam: (p) => orNull(placesWith(p.city, 'campus')),
	eat: (p, a, now) => {
		if (a.key === 'cook') return ['home'];
		const f = own(ABROAD_FOOD[p.city], a.key);
		return f ? sellers(p, f.places, 'eat', a.key, now) : null;
	},
	leisure: (p, a, now) => {
		if (a.key === 'call') return null;
		if (a.key === 'bathe') return ['home'];
		const l = own(ABROAD_LEISURE[p.city], a.key);
		return l ? sellers(p, l.places, 'leisure', a.key, now) : null;
	},
	buyCar: phone,
	sellCar: phone,
	buyBusiness: bank,
	buyLand: bank,
	sellLand: bank,
	daily: phone,
	// Wave 0.3: the one-time age question is answered from the HUD, wherever you are
	declareAge: phone,
	applyPassport: phone,
	hustle: phone,
	// the night bus leaves from a park that is not on the map: a bus ticket is bought and boarded from anywhere
	travel: (p, a) => (a.mode === 'bus' ? null : orNull(placesWith(p.city, 'travel'))),
	buyJet: (p) => orNull(placesWith(p.city, 'jets')),
	buyFurniture: phone,
	homeEdit: phone,
	homeSell: phone,
	homeTidy: phone,
	japaSale: phone,
	setAvatar: phone,
	buyCloth: phone,
	casino: (p) => orNull(placesWith(p.city, 'casino')),
	bet: phone,
	study: (p, _a, now) => {
		if (p.phase !== 'ng') return null;
		const ids = placesWith(p.city, 'study', now);
		if (hasStudyPiece(p)) ids.push('home');
		return orNull(ids);
	},
	sitTest: (p, _a, now) => (p.phase === 'ng' ? orNull(placesWith(p.city, 'study', now)) : null),
	buy: (p, a, now) => {
		const it = own(ITEMS, a.key);
		return it ? sellers(p, it.shop, 'buy', a.key, now) : null;
	},
	move: phone,
	endLease: phone,
	payArrears: phone,
	buyHome: phone,
	buyMyRental: phone,
	moveIn: phone,
	sellHome: phone,
	listHome: phone,
	unlistHome: phone,
	pickTenant: phone,
	passApplicant: phone,
	tenant: phone,
	repairHome: phone,
	perfectTitle: phone,
	paintSign: phone,
	homeUse: phone,
	setManager: phone,
	audit: phone,
	houseSettings: phone,
	deposit: phone,
	withdraw: phone,
	takeJob: phone,
	quitJob: phone,
	borrow: phone,
	choosePlan: phone,
	dropPlan: phone,
	applyOffer: phone,
	enterPool: phone,
	payDeposit: phone,
	applyVisa: phone,
	answerInterview: phone,
	buyTicket: phone,
	fly: (p) => (p.phase === 'ng' ? orNull(placesWith(p.city, 'japa')) : null),
	sendHome: phone,
	resolveEvent: phone,
	applyPr: (p) => orNull(placesWith(p.city, 'status')),
	applyCitizenship: (p) => orNull(placesWith(p.city, 'status')),
	ijgb: phone,
	returnHome: phone,
	// the shared justice path (justice.ts): bail, court and jail actions are phone things (you are held, or on bail)
	payBail: phone,
	court: phone,
	jailAct: phone,
	// the police station's desk (police.ts): the station of this city; open round the clock
	police: (p) => {
		const id = policeStationId(p.city);
		return id && isLot(p.city, id) ? [id] : null;
	},
	useHome: home,
	// a lot's service runs at that lot, when the lot offers it; closed (with `now`): nowhere until it opens
	lotUse: (p, a, now) => {
		const lot = lotById(p.city, a.lot);
		if (!lot || !lotOffer(lot).services.includes(a.use)) return null;
		return now === undefined || lotOpen(lot, now) ? [lot.id] : [];
	}
};
/** every action type, from the rule table: sim-rules checks it against the Action union */
export const NEEDS_AT_TYPES = Object.keys(RULES) as Action['type'][];

/** Where a street crime can run in p.city: the venues it names plus the lots whose category offers it (lots index 'crime:<key>'); with `now`, closed lots left out. The Shady app and the spots read it. */
export function crimePlaces(p: Pick<PlayerState, 'city' | 'phase' | 'at'>, key: string, now?: number): PlaceId[] {
	const c = own(CRIMES, key);
	if (!c || !!c.abroad !== (p.phase === 'abroad')) return [];
	return [...inCity(p.city, c.places), ...lotsWith(p.city, 'crime', key, now)];
}
/**
 * where this action can run in p.city: null = anywhere (a phone thing), else the place ids. With `now` (the engine and the
 * server pass ctx.now, the client Date.now(), the sim its clock) closed lots are left out (CITY-ALIVE §5.3): [] means
 * every place that does it is closed now.
 */
export function needsAt(p: PlayerState, a: Action, now?: number): PlaceId[] | null {
	const rule = RULES[a.type] as Rule<Action['type']> | undefined;
	if (!rule) return null;
	return rule(p, a as never, now);
}
/** the nearest of `ids` by road km from p.at (the first on a tie); p.at itself when it is one of them */
export function nearestOf(p: Pick<PlayerState, 'city' | 'at'>, ids: readonly PlaceId[]): PlaceId {
	if (ids.includes(p.at)) return p.at;
	let best = ids[0];
	let bestKm = Infinity;
	for (const id of ids) {
		const km = roadKm(p.city, p.at, id);
		if (km < bestKm) {
			best = id;
			bestKm = km;
		}
	}
	return best;
}

/** a place's short name: 'Amala joint', 'Home', a lot's 'Divine Favour Pharmacy' */
export const placeName = (city: City, id: PlaceId): string => {
	const v = PLACE_BY_ID(city, id);
	if (v) return v.name;
	if (id === 'home') return 'Home';
	const lot = lotById(city, id);
	return lot ? lotName(lot) : id;
};
/** '📍 Ojuelegba', '🏠 Home', '🚓 In a cell', '🎄 In Lagos for December' (the HUD pill, the profile) */
export function atLabel(p: Pick<PlayerState, 'city' | 'at' | 'detainedUntil' | 'vacationUntil' | 'homeCity' | 'origin'>, now: number): string {
	if (p.detainedUntil !== null && p.detainedUntil !== undefined && now < p.detainedUntil) return '🚓 In a cell';
	if (p.vacationUntil !== null && p.vacationUntil !== undefined && now < p.vacationUntil) return `🎄 In ${originOf(p).id === 'NG' ? NG_CITY_INFO[p.homeCity ?? 'lagos'].name : originOf(p).capital} for December`;
	if (p.at === 'home') return '🏠 Home';
	const pl = PLACE_BY_ID(p.city, p.at);
	if (pl) return `📍 ${placeTitle(p.origin, pl.id, pl.name)}`;
	const lot = lotById(p.city, p.at);
	return lot ? `📍 ${lotName(lot)}` : '🏠 Home';
}
/**
 * CITY-ALIVE §5.1, for withDefaults (server/players.ts): `at` stays when it is a place of the city (a venue, home, an active
 * lot); else the running shift's workplace, else home. A lot a registry rebuild retired leaves `lotGone:<id>` in the
 * cooldowns, and the next tick says "… closed down. You went home." True when `at` changed.
 */
export function settleAt(s: PlayerState): boolean {
	if (typeof s.at === 'string' && isPlace(s.city, s.at)) return false;
	if (isLotId(s.at) && s.cooldowns && typeof s.cooldowns === 'object') s.cooldowns[`lotGone:${s.at}`] = 1;
	const sh = s.shift;
	const work = sh ? (s.phase === 'ng' ? own(NG_JOBS, sh.job)?.place : own(ABROAD_JOBS[s.city], sh.job)?.place) : undefined;
	s.at = work && isPlace(s.city, work) ? work : 'home';
	return true;
}

// ---------------------------------------------------------------- stamps (§5.3)

const CITIES: readonly City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
const isCity = (c: unknown): c is City => typeof c === 'string' && (CITIES as readonly string[]).includes(c);
type StampInput = Partial<Pick<PlayerState, 'homeCity' | 'rooms' | 'leases' | 'letters' | 'city' | 'plan' | 'landedAt'>>;
/**
 * The passport stamps an old save gets (SIM-SPEC §5.3), in this order: the birth city, every city with a room, every city
 * with a lease, the city of every landed and deported letter, the current city, and the plan's destination when you landed.
 * Deduplicated. Pure: withDefaults and the boot backfill both use it.
 */
export function deriveStamps(s: StampInput): City[] {
	const out: City[] = [];
	const add = (c: unknown) => {
		if (isCity(c) && !out.includes(c)) out.push(c);
	};
	add(s.homeCity);
	for (const c of Object.keys(s.rooms ?? {})) add(c);
	for (const c of Object.keys(s.leases ?? {})) add(c);
	for (const l of s.letters ?? []) if (l && (l.kind === 'landed' || l.kind === 'deported')) add(l.city);
	add(s.city);
	if (s.landedAt && s.plan && Object.hasOwn(DESTS, s.plan.dest)) add(DESTS[s.plan.dest].city);
	return out;
}
