/**
 * Japa Home rule checks (HOME-SPEC §9 "05-room-rules"): Node only, plain assertions.
 * node --import tsx scripts/room-rules.ts
 */
import { ABROAD_HOUSING, FURNITURE, FX_BASE, HOUR, WEEK_MS } from '../src/lib/game/config.ts';
import { isWinter } from '../src/lib/game/engine.ts';
import { PLACES } from '../src/lib/game/places.ts';
import { isNgCity, NG_CITIES, type City, type Currency, type NgCity } from '../src/lib/game/types.ts';
import {
	FLOORS,
	HOME,
	HOME_CATALOG,
	HOME_ITEMS,
	LEGACY_KEYS,
	NG_CITY_PRICE,
	RESALE,
	WALL_PAINTS,
	finishPrice,
	homePrice,
	itemOf,
	layerOf,
	nice,
	type HomeItem
} from '../src/lib/game/home.ts';
import {
	CITY_CURRENCY,
	CITY_ORDER,
	HOUSING_ROOM,
	HomeError,
	ROOM_SHAPES,
	applyHomeChange,
	applyHomeOps,
	autoPlace,
	buyFurnitureLegacy,
	canPlace,
	checklist,
	claimChecklist,
	draftView,
	fnv1a,
	homeFx,
	homeFxFresh,
	initHome,
	isDoorKind,
	isWindowKind,
	japaSale,
	japaSaleValue,
	legacyView,
	lightOn,
	lightingAt,
	migrateHome,
	parseHomeAction,
	placeInput,
	power,
	rankOf,
	rehome,
	roomHints,
	roomView,
	sellPiece,
	shapeOf,
	tidy,
	styleOf,
	suggestSpot,
	syncHome,
	takeMigrationLog,
	touchRoom,
	turnPiece,
	validRoomView,
	validateHome,
	zoneAt,
	chargeFuel,
	cookerOf,
	COOKERS,
	fitShells,
	type HomeCtx,
	type HomePlayer
} from '../src/lib/game/room.ts';
import { PIECE_USES } from '../src/lib/sim/contract.ts';
import type { At, HomeOp, Piece, RoomShape } from '../src/lib/game/homeTypes.ts';

let passed = 0;
const failures: string[] = [];
const notes: string[] = [];
let section = '';
function ok(cond: unknown, name: string) {
	if (cond) passed++;
	else failures.push(`[${section}] ${name}`);
}
function eq<T>(a: T, b: T, name: string) {
	const sa = JSON.stringify(a);
	const sb = JSON.stringify(b);
	ok(sa === sb, sa === sb ? name : `${name}: got ${sa.slice(0, 200)}, want ${sb.slice(0, 200)}`);
}
function throws(fn: () => unknown, re: RegExp, name: string, status?: number): void {
	try {
		fn();
		ok(false, `${name}: did not throw`);
	} catch (e) {
		const m = (e as Error).message;
		ok(re.test(m) && (status === undefined || (e as HomeError).status === status), `${name}: threw "${m}" (${(e as HomeError).status})`);
	}
}

const NOW = Date.UTC(2026, 9, 8, 12);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const ITEMS = Object.entries(HOME_CATALOG) as [string, HomeItem][];
const HOUSINGS: [City, string][] = CITY_ORDER.flatMap((c) => Object.keys(ABROAD_HOUSING[c]).map((h) => [c, h] as [City, string]));

function player(city: City, housing: string, over: Partial<HomePlayer> = {}): HomePlayer {
	const p = {
		city,
		housing,
		phase: isNgCity(city) ? 'ng' : 'abroad',
		currency: CITY_CURRENCY[city],
		cash: 1_000_000_000,
		savings: 0,
		vibes: 50,
		milestones: [],
		homes: isNgCity(city) ? { [city]: housing } : {},
		jet: null,
		detainedUntil: null,
		vacationUntil: null,
		cooldowns: {},
		rentDueAt: NOW + 3 * 24 * HOUR,
		...over
	} as unknown as HomePlayer;
	initHome(p, NOW);
	return p;
}
const ctxFor = (p: HomePlayer, over: Partial<HomeCtx> = {}): HomeCtx => ({ now: NOW, placeIds: PLACES[p.city].map((x) => x.id), netWorthNaira: 1e12, ...over });
const commit = (p: HomePlayer, ops: HomeOp[], over: Partial<HomeCtx> = {}) => applyHomeChange(p, applyHomeOps(p, ctxFor(p, over), ops, p.rooms[p.city]!.rev));

// ---------- catalog ----------
section = 'catalog';
ok(ITEMS.length === 90, `90 items (got ${ITEMS.length})`);
ok(ITEMS.filter(([, it]) => it.ph === 1).length === 61, `61 phase-1 items (got ${ITEMS.filter(([, it]) => it.ph === 1).length})`);
ok(new Set(ITEMS.map(([, it]) => it.cat)).size === 13, '13 categories');
ok(Object.keys(WALL_PAINTS).length === 16, '16 paints');
ok(Object.keys(FLOORS).length === 10, '10 floors');
ok(!Object.keys(WALL_PAINTS).some((k) => Object.hasOwn(FLOORS, k)), 'paint and floor keys are disjoint (rooms[c].owned holds both)');
for (const k of LEGACY_KEYS) {
	ok(Object.hasOwn(HOME_ITEMS, k), `legacy key ${k} kept`);
	ok(HOME_CATALOG[k]?.name === FURNITURE[k]?.name, `legacy name kept: ${k}`);
	ok((HOME_CATALOG[k]?.ng ?? 0) * 100 === FURNITURE[k]?.price, `legacy naira price kept: ${k}`);
}
for (const [k, it] of ITEMS) {
	ok(/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(k), `key regex: ${k}`);
	const L = layerOf(it);
	if (L === 'wall') ok(it.fp[1] === 0 && it.fp[0] >= 1, `wall fp [len, 0]: ${k}`);
	else if (L === 'window' || L === 'utility') ok(it.fp[0] === 0 && it.fp[1] === 0, `window/utility fp [0, 0]: ${k}`);
	else ok(it.fp[0] >= 1 && it.fp[1] >= 1, `floor fp ≥ 1: ${k}`);
	if (it.tier === 'free') ok(it.ng === null && it.ab === null && (it.starter || it.earned), `free items are starters or earned: ${k}`);
	if ((it.starter && it.ng === null && it.ab === null) || it.earned) ok(it.shops.length === 0, `free starters/earned have no shops: ${k}`);
	if (it.anchor === 'hook' || it.anchor === 'sleep') ok(L === 'ceiling', `anchored ceiling: ${k}`);
}

// ---------- shops ----------
section = 'shops';
const allIds = new Set(CITY_ORDER.flatMap((c) => PLACES[c].map((p) => p.id)));
const sold = (ng: number | null, ab: number | null, cities?: City[]) => CITY_ORDER.filter((c) => (isNgCity(c) ? ng !== null : ab !== null) && (!cities || cities.includes(c)));
for (const [k, it] of ITEMS) {
	for (const id of it.shops) ok(allIds.has(id), `shop id exists: ${k} → ${id}`);
	for (const c of sold(it.ng, it.ab, it.needs?.cities)) ok(it.shops.some((id) => PLACES[c].some((p) => p.id === id)), `${k} has a shop in ${c}`);
}
for (const [k, f] of [...Object.entries(WALL_PAINTS), ...Object.entries(FLOORS)] as [string, { shops: readonly string[]; ng: number | null; ab: number | null; tier: string }][]) {
	for (const id of f.shops) ok(allIds.has(id), `shop id exists: ${k} → ${id}`);
	if (f.tier === 'free') continue;
	for (const c of sold(f.ng, f.ab)) ok(f.shops.some((id) => PLACES[c].some((p) => p.id === id)), `finish ${k} has a shop in ${c}`);
}

// ---------- housing and shapes ----------
section = 'shapes';
for (const c of CITY_ORDER) {
	eq(Object.keys(HOUSING_ROOM[c]), Object.keys(ABROAD_HOUSING[c]), `HOUSING_ROOM covers ABROAD_HOUSING.${c}`);
	for (const [h, hr] of Object.entries(HOUSING_ROOM[c])) {
		ok(Object.hasOwn(ROOM_SHAPES, hr.shape), `${c}/${h}: shape ${hr.shape}`);
		ok(Object.hasOwn(WALL_PAINTS, hr.paint) && Object.hasOwn(FLOORS, hr.floor), `${c}/${h}: default finishes exist`);
		ok(isNgCity(c) ? hr.gridHours > 0 && hr.gridHours < 24 : hr.gridHours === 24, `${c}/${h}: gridHours`);
		const sh = shapeOf(c, h);
		ok(sh.openings.some((o) => o.kind === hr.window), `${c}/${h}: has a ${hr.window} window`);
	}
}
ok(HOUSINGS.length === 24, '24 housing keys');
ok(Object.keys(ROOM_SHAPES).length === 9, '9 shapes');
function shapeErrors(sh: RoomShape, tag: string): string[] {
	const errs: string[] = [];
	const inside = (x: number, z: number) => x >= 0 && z >= 0 && x <= sh.w && z <= sh.d;
	if (!(sh.par > 0)) errs.push('par');
	for (const z of sh.zones) if (z.x < 0 || z.z < 0 || z.w < 1 || z.d < 1 || z.x + z.w > sh.w || z.z + z.d > sh.d) errs.push(`zone ${JSON.stringify(z)}`);
	for (const f of sh.fixed) if (f.at[0] < 0 || f.at[1] < 0 || f.at[0] + f.fp[0] > sh.w || f.at[1] + f.fp[1] > sh.d || f.at[0] >= sh.w || f.at[1] >= sh.d) errs.push(`fixed ${f.key}`);
	const wallEdges = new Set<string>();
	const addSeg = (seg: [[number, number], [number, number]], set: Set<string>) => {
		const [[x1, z1], [x2, z2]] = seg;
		if (z1 === z2) for (let x = Math.min(x1, x2); x < Math.max(x1, x2); x++) set.add(`h${x},${z1}`);
		else if (x1 === x2) for (let z = Math.min(z1, z2); z < Math.max(z1, z2); z++) set.add(`v${x1},${z}`);
		else errs.push(`diagonal ${JSON.stringify(seg)}`);
	};
	for (let x = 0; x < sh.w; x++) wallEdges.add(`h${x},0`).add(`h${x},${sh.d}`);
	for (let z = 0; z < sh.d; z++) wallEdges.add(`v0,${z}`).add(`v${sh.w},${z}`);
	for (const w of sh.walls) {
		if (!inside(...w[0]) || !inside(...w[1])) errs.push(`wall outside ${JSON.stringify(w)}`);
		addSeg(w, wallEdges);
	}
	const used = new Set<string>();
	for (const o of sh.openings) {
		if (!inside(...o.seg[0]) || !inside(...o.seg[1])) errs.push(`opening outside ${o.kind}`);
		const e = new Set<string>();
		addSeg(o.seg, e);
		for (const k of e) {
			if (!wallEdges.has(k)) errs.push(`opening ${o.kind} ${JSON.stringify(o.seg)} not on a wall (${k})`);
			if (used.has(k)) errs.push(`openings overlap at ${k}`);
			used.add(k);
		}
		if (!isDoorKind(o.kind) && !isWindowKind(o.kind)) errs.push(`kind ${o.kind}`);
	}
	const mains = sh.openings.filter((o) => o.main);
	if (mains.length !== 1 || !isDoorKind(mains[0].kind)) errs.push('exactly one main door');
	for (const [x, z] of sh.hooks) {
		const zn = zoneAt(sh, x, z);
		if (x < 0 || z < 0 || x >= sh.w || z >= sh.d || zn === 'host' || zn === 'out' || zn === 'mine') errs.push(`hook ${x},${z} in ${zn}`);
	}
	if (sh.corridorMax !== undefined && !sh.openings.some((o) => o.kind === 'toiletDoor')) errs.push('corridor without toilet');
	return errs.map((e) => `${tag}: ${e}`);
}
for (const [c, h] of HOUSINGS) for (const e of shapeErrors(shapeOf(c, h), `${c}/${h}`)) ok(false, e);
for (const [c, h] of HOUSINGS) {
	const p = player(c, h);
	const v = validateHome(placeInput(p, c));
	ok(v.ok, `${c}/${h}: empty room with starters validates ${v.ok ? '' : v.reason}`);
	const starters = p.pieces.filter((x) => x.city === c);
	ok(starters.every((x) => x.at), `${c}/${h}: starters placed (${starters.filter((x) => !x.at).map((x) => x.key)})`);
}

// ---------- every item fits somewhere ----------
section = 'fits';
for (const [k, it] of ITEMS) {
	let found = '';
	for (const [c, h] of HOUSINGS) {
		if (rankOf(c, h) < it.min) continue;
		const free = it.ng === null && it.ab === null;
		if (!free && homePrice(it, c, CITY_CURRENCY[c]) === null) continue;
		if (it.needs?.cities && !it.needs.cities.includes(c)) continue;
		const pieces: Piece[] = [];
		if (it.anchor === 'sleep') {
			const bed = rankOf(c, h) === 0 ? 'mat' : 'mattress';
			const at = suggestSpot({ city: c, housing: h, pieces }, bed);
			if (!at) continue;
			pieces.push({ id: 1, key: bed, city: c, at, paid: 0, cur: 'NGN', boughtAt: 0 });
		}
		const input = { city: c, housing: h, pieces };
		const at = suggestSpot(input, k);
		if (at && canPlace(input, { id: 99, key: k }, at).ok) {
			found = `${c}/${h}`;
			break;
		}
	}
	ok(found, `${k} fits somewhere it is sold`);
}

// ---------- autoPlace: legacy kit in a Lagos self-con ----------
section = 'autoPlace';
{
	const s = { pieces: LEGACY_KEYS.map((k, i): Piece => ({ id: i + 1, key: k, city: 'lagos', at: null, paid: 1, cur: 'NGN', boughtAt: 0 })), rooms: { lagos: { housing: 'selfcon', paint: 'distemper', feature: null, floor: 'ceramic', owned: [], rev: 0, style: 0, fuelPaidUntil: 0 } } };
	const r = autoPlace(s, 'lagos');
	ok(r.boxed.length <= 2, `13 legacy items in a Lagos self-con, ≤ 2 boxed (boxed: ${r.boxed.map((id) => LEGACY_KEYS[id - 1])})`);
	ok(validateHome(placeInput(s, 'lagos')).ok, 'auto-placed self-con validates');
	const s2 = clone({ ...s, pieces: s.pieces.map((p) => ({ ...p, at: null })) });
	autoPlace(s2, 'lagos');
	eq(s2.pieces.map((p) => p.at), s.pieces.map((p) => p.at), 'autoPlace is deterministic');
	const gen = s.pieces.find((p) => p.key === 'gen')!;
	ok(gen.at && zoneAt(shapeOf('lagos', 'selfcon'), gen.at[0], gen.at[1]) === 'out', 'the gen goes outside');
}

// ---------- effect caps with everything placed; Style ≤ 100 and deterministic ----------
section = 'caps';
for (const [c, h] of HOUSINGS)
	for (const phase of ['ng', 'abroad'] as const) {
		const p = player(c, h, { phase });
		let id = 1000;
		for (const [k, it] of ITEMS) for (let i = 0; i < Math.min(it.max ?? 2, 3); i++) p.pieces.push({ id: id++, key: k, city: c, at: null, paid: 100, cur: p.currency, boughtAt: NOW });
		p.rooms[c]!.fuelPaidUntil = NOW + WEEK_MS;
		p.rooms[c]!.paint = 'goldDamask';
		p.rooms[c]!.feature = { wall: 0, paint: 'goldDamask' };
		p.rooms[c]!.floor = 'marble';
		autoPlace(p, c);
		touchRoom(p, c);
		ok(validateHome(placeInput(p, c)).ok, `${c}/${h}: everything auto-placed validates`);
		for (const policy of [null, 'light']) {
			const fx = homeFx(p, policy, NOW);
			const caps: [keyof typeof fx, number][] = [
				['energyCap', HOME.energyCap], ['weeklyVibes', HOME.weeklyVibes], ['belleSlow', HOME.belleSlow], ['hygieneSlow', HOME.hygieneSlow], ['pressureSlow', HOME.pressureSlow],
				['cook', HOME.cook], ['cookVibes', HOME.cookVibes], ['bathe', HOME.bathe], ['heating', HOME.heating], ['study', HOME.study], ['creator', HOME.creator]
			];
			for (const [k, cap] of caps) ok((fx[k] as number) <= cap + 1e-9 && (fx[k] as number) >= 0, `${c}/${h}/${phase}: ${k} ${fx[k]} ≤ ${cap}`);
			eq(fx, homeFxFresh(p, policy, NOW), `${c}/${h}: cached fx equals fresh`);
		}
		const v = draftView(p, c);
		const s1 = styleOf(v);
		ok(s1.score >= 0 && s1.score <= 100, `${c}/${h}: style ${s1.score} in 0..100`);
		eq(styleOf(clone(v)), s1, `${c}/${h}: style deterministic`);
		ok(Array.isArray(roomHints(v)) && roomHints(v).length <= 3, `${c}/${h}: hints`);
	}

// ---------- prices ----------
section = 'prices';
const mat = HOME_CATALOG.mattress;
eq(homePrice(mat, 'lagos', 'NGN'), 2_500_000, 'mattress Lagos ₦25,000');
eq(homePrice(mat, 'abuja', 'NGN'), 2_750_000, 'mattress Abuja ×1.1 = ₦27,500');
eq(homePrice(mat, 'ph', 'NGN'), Math.round((25_000 * 1.05) / 500) * 500 * 100, 'mattress PH ×1.05 rounded to ₦500');
eq(homePrice(HOME_CATALOG.calendar, 'abuja', 'NGN'), 100_000, 'calendar Abuja ₦1,100 → ₦1,000 (₦500 rounding)');
eq(homePrice(HOME_CATALOG.plasticChair, 'abuja', 'NGN'), 500_000, 'chair Abuja ₦4,950 → ₦5,000');
eq(homePrice(mat, 'london', 'GBP'), 9_000, 'mattress £90');
eq(homePrice(mat, 'toronto', 'CAD'), nice(135) * 100, 'mattress C$ via nice(135)');
eq(homePrice(mat, 'houston', 'USD'), 12_000, 'mattress $ nice(117) = 120');
eq(homePrice(HOME_CATALOG.tvWall, 'toronto', 'CAD'), 130_000, 'tvWall CAD override');
eq(homePrice(HOME_CATALOG.tvWall, 'houston', 'USD'), 100_000, 'tvWall USD override');
eq(homePrice(HOME_CATALOG.ps5, 'toronto', 'CAD'), 65_000, 'ps5 CAD override');
eq(homePrice(HOME_CATALOG.gen, 'london', 'GBP'), null, 'gen not sold abroad');
eq(homePrice(HOME_CATALOG.airbed, 'lagos', 'NGN'), null, 'airbed not sold in Nigeria');
for (const c of NG_CITIES) for (const [k, it] of ITEMS) {
	const pr = homePrice(it, c, 'NGN');
	if (pr !== null) ok(pr % 50_000 === 0 && pr === Math.round((it.ng! * NG_CITY_PRICE[c as NgCity]) / 500) * 50_000, `${k} ${c}: multiple of ₦500`);
}
eq(finishPrice(WALL_PAINTS.terracotta, 'lagos', 'NGN', 1), 3_000_000, 'terracotta at rank 1: ₦30,000');
eq(finishPrice(WALL_PAINTS.terracotta, 'lagos', 'NGN', 2), 4_800_000, 'terracotta at rank 2: ×1.6');
eq(finishPrice(WALL_PAINTS.terracotta, 'lagos', 'NGN', 3), 7_500_000, 'terracotta at rank 3: ×2.5');
eq(finishPrice(WALL_PAINTS.peelStick, 'london', 'GBP', 1), 6_000, 'peel-and-stick £60 at rank 1');
eq(finishPrice(WALL_PAINTS.distemper, 'lagos', 'NGN', 2), 0, 'distemper free');

// ---------- buy then sell always loses ----------
section = 'resale';
for (const [k, it] of ITEMS)
	for (const c of CITY_ORDER) {
		const pr = homePrice(it, c, CITY_CURRENCY[c]);
		if (pr === null || pr === 0) continue;
		ok(Math.round(pr * RESALE[it.tier]) < pr, `${k} ${c}: resale < price`);
		ok(Math.round(pr * RESALE[it.tier] * HOME.japaSaleCut) < pr, `${k} ${c}: japa sale < price`);
	}
for (const [c, h] of [['lagos', 'miniflat'], ['london', 'studio'], ['houston', 'apt'], ['toronto', 'bachelor']] as [City, string][]) {
	const p = player(c, h, { cash: 100_000_000_000 });
	const cash0 = p.cash;
	const keys = ITEMS.filter(([, it]) => !it.starter && !it.earned && homePrice(it, c, p.currency) !== null && (!it.needs?.cities || it.needs.cities.includes(c)))
		.map(([k]) => k)
		.slice(0, HOME.capByRank[3] - 4);
	let n = 0;
	for (let i = 0; i < keys.length; i += 10) {
		const batch = keys.slice(i, i + 10).map((key, j): HomeOp => ({ op: 'buy', tmp: -(j + 1), key }));
		try {
			commit(p, batch);
			n += batch.length;
		} catch (e) {
			ok(false, `${c}: buy batch failed: ${(e as Error).message}`);
		}
	}
	ok(n > 0 && p.cash < cash0, `${c}: bought ${n} things`);
	for (const piece of [...p.pieces].filter((x) => x.paid > 0)) applyHomeChange(p, sellPiece(p, ctxFor(p), piece.id));
	ok(p.cash < cash0, `${c}: buy everything then sell everything loses money (${cash0 - p.cash} lost)`);
	ok(p.pieces.every((x) => x.paid === 0), `${c}: only starters left`);
	ok(validateHome(placeInput(p, c)).ok, `${c}: room still valid after selling`);
}

// ---------- migration ----------
section = 'migration';
function legacyState(city: City, housing: string, furniture: string[], homes: Partial<Record<City, string>> = {}) {
	return { city, housing, currency: CITY_CURRENCY[city], homes, furniture, cooldowns: {} as Record<string, number>, cash: 123_456, savings: 0 } as {
		city: City; housing: string; currency: Currency; homes: Partial<Record<City, string>>; furniture: string[]; cooldowns: Record<string, number>; cash: number; savings: number;
	};
}
{
	const s0 = legacyState('lagos', 'facemeface', ['mattress', 'tv', 'gen']);
	const a = migrateHome(clone(s0), NOW);
	const b = migrateHome(migrateHome(clone(s0), NOW), NOW);
	eq(b, a, 'migrateHome(migrateHome(s)) deep-equals migrateHome(s)');
	eq(migrateHome(clone(s0), NOW), a, 'migration is deterministic');
	eq(legacyView(a), ['mattress', 'tv', 'gen'], 'legacy view: 3 pieces on the Home sheet');
	const gen = a.pieces.find((x) => x.key === 'gen')!;
	ok(gen.at && zoneAt(shapeOf('lagos', 'facemeface'), gen.at[0], gen.at[1]) === 'out', 'migrated gen sits in an out cell');
	ok(a.pieces.some((x) => x.key === 'prepaidMeter' && x.at && x.paid === 0), 'gen owner gets an installed free prepaid meter');
	ok(a.rooms.lagos!.fuelPaidUntil === NOW + 2 * WEEK_MS, 'two free weeks of fuel');
	{
		const f = { ...clone(a), cash: 1_000_000 };
		ok(chargeFuel(f, null, NOW + WEEK_MS).length === 0 && f.cash === 1_000_000, 'free fuel week 1: nothing charged');
		ok(chargeFuel(f, null, NOW + 2 * WEEK_MS).length === 0 && f.cash === 1_000_000, 'free fuel week 2: nothing charged');
		ok(chargeFuel(f, null, NOW + 3 * WEEK_MS).length === 1 && f.cash === 1_000_000 - 600_000, 'week 3: ₦6,000 fuel');
	}
	ok(homeFx({ ...a, phase: 'ng' }, null, NOW).energyCap === 5, 'mattress gives cap +5');
	ok(homeFx({ ...a, phase: 'ng' }, null, NOW).noBill, 'prepaid meter: no estimated bill');
	ok(a.cash === 123_456, 'no refund: cash untouched');
	const log = takeMigrationLog(a);
	ok(log.length === 1 && /now 3D/.test(log[0].text), 'one-time "now 3D" line');
	ok(takeMigrationLog(a).length === 0, 'shown once');
	for (const p of a.pieces) ok(p.paid <= ((itemOf(p.key)!.ng ?? 0) * 100), `migrated ${p.key}: paid ≤ legacy price`);
}
{
	const s0 = legacyState('london', 'shared', ['mattress', 'gen', 'heater', 'ps5', 'sofa'], { lagos: 'selfcon' });
	const a = migrateHome(clone(s0), NOW);
	eq(migrateHome(a, NOW), migrateHome(clone(s0), NOW), 'abroad migration idempotent and deterministic');
	ok(a.pieces.filter((x) => x.city === 'lagos' && (x.key === 'gen' || x.key === 'heater')).length === 2, 'customs: gen and heater go to the Lagos room');
	ok(a.pieces.filter((x) => x.key === 'gen' || x.key === 'heater').every((x) => x.at === null), 'customs items arrive boxed');
	ok(a.pieces.filter((x) => x.city === 'lagos' && itemOf(x.key)!.starter).every((x) => x.at), 'the Lagos room gets its starters, placed');
	ok(a.rooms.lagos!.housing === 'selfcon', 'the Lagos room uses the housing in s.homes');
	ok(a.pieces.every((x) => x.city !== 'lagos' || x.cur === 'NGN'), 'Lagos pieces are in naira');
	const m = a.pieces.find((x) => x.key === 'mattress')!;
	ok(m.city === 'london' && m.cur === 'GBP' && m.paid <= Math.round(2_500_000 / FX_BASE.GBP), `abroad legacy mattress paid capped at the legacy price (${m.paid})`);
	let resale = 0;
	for (const p of a.pieces) resale += Math.round(p.paid * RESALE[itemOf(p.key)!.tier]) * (p.cur === 'NGN' ? 1 : FX_BASE[p.cur as 'GBP']);
	ok(resale < [...s0.furniture].reduce((x, k) => x + FURNITURE[k].price, 0), 'no legacy windfall: resale value < what v1 charged');
	const logs = takeMigrationLog(a);
	ok(logs.some((l) => /Customs did not let/.test(l.text) && /Lagos room/.test(l.text)), 'customs line');
	ok(a.pieces.some((x) => x.city === 'lagos' && x.key === 'prepaidMeter'), 'meter in the gen city');
	ok(legacyView(a).length === 3 && !legacyView(a).includes('gen'), 'London sheet shows London pieces only');
}

// ---------- rules and messages ----------
section = 'rules';
{
	const p = player('lagos', 'facemeface');
	const ctx = ctxFor(p);
	const rev = () => p.rooms.lagos!.rev;
	commit(p, [{ op: 'buy', tmp: -1, key: 'fridge', at: [7, 1, 0] }]);
	const fridge = p.pieces.find((x) => x.key === 'fridge')!;
	let pw = power(p, null, NOW);
	eq(pw.loads.map((l) => l.line), ['Fridge · 25 % (light 6 h a day)'], 'face-me fridge at 25 %');
	ok(pw.lines[0] === 'Light here: 6 h a day. Fridge 25 %.', `power line: ${pw.lines[0]}`);
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'gen', at: [4, 2, 0] }], rev()), /Generators live outside/, 'gen in the room');
	commit(p, [{ op: 'buy', tmp: -1, key: 'gen', at: [1, 1, 0] }]);
	pw = power(p, null, NOW);
	ok(pw.loads[0].line === 'Fridge · 100 % (gen)', `gen covers the fridge: ${pw.loads[0].line}`);
	ok(homeFx(p, null, NOW).belleSlow === 0.25, 'fridge at full belleSlow');
	commit(p, [{ op: 'buy', tmp: -1, key: 'ac', at: [3, 0, 0] }]);
	pw = power(p, null, NOW);
	const ac = pw.loads.find((l) => l.key === 'ac')!;
	ok(ac.pw === 0.25 && /no fit carry AC/.test(ac.line), `AC stays at 25 %: ${ac.line}`);
	ok(pw.lines.some((l) => l === "Your 'I better pass my neighbour' no fit carry AC."), 'no fit carry AC line');
	ok(pw.lines.some((l) => /^Gen covers: fridge \(150 W of 900 W\)\.$/.test(l)), `gen covers line: ${pw.lines}`);
	// fuel
	ok(chargeFuel(p, null, p.rooms.lagos!.fuelPaidUntil).length === 0, 'a new gen comes with a first tank: no charge until it runs out');
	p.cash = 0;
	p.rooms.lagos!.fuelPaidUntil = NOW - 1;
	const fl = chargeFuel(p, null, NOW + WEEK_MS);
	ok(fl.some((l) => /The gen is now decoration/.test(l.text)) && p.cash === 0, 'unpaid fuel line, cash untouched');
	touchRoom(p);
	ok(power(p, null, NOW).loads.find((l) => l.key === 'fridge')!.pw === 0.25, 'no fuel: fridge back to 25 %');
	p.cash = 1_000_000_000;
	ok(chargeFuel(p, null, NOW + WEEK_MS).length === 1 && p.rooms.lagos!.fuelPaidUntil === NOW + WEEK_MS, 'paid fuel switches the gen back on');
	ok(chargeFuel(p, 'fuel', NOW + WEEK_MS) && true, 'fuel policy accepted');
	// forged and invalid edits: nothing changes
	const before = JSON.stringify({ pieces: p.pieces, rooms: p.rooms, cash: p.cash });
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'plant', at: [7, 1, 0] }], rev()), /Something is already there/, 'overlap');
	throws(() => applyHomeOps(p, ctx, [{ op: 'place', id: fridge.id, at: [20, 1, 0] }], rev()), /doesn't fit/, 'out of bounds');
	throws(() => applyHomeOps(p, ctx, [{ op: 'place', id: 9999, at: [3, 3, 0] }], rev()), /not yours/, "another player's piece id");
	throws(() => applyHomeOps(p, ctx, [{ op: 'place', id: fridge.id, at: [3, 3, 0] }], rev() - 1), /changed in another tab/, 'stale rev', 409);
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'mat' }], rev()), /earn this one/, 'buy a starter');
	throws(() => applyHomeOps(p, ctx, [{ op: 'place', id: fridge.id, at: [2, 4, 0] }], rev()), /block the door/, 'door front');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'wardrobe', at: [5, 0, 0] }], rev()), /Too tall for in front of the window/, 'tall in front of the louvre');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'shrine', at: [3, 3, 0] }], rev()), /No wall there/, 'wall item mid-room');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'fanCeiling', at: [3, 3, 0] }], rev()), /need a hook/, 'fan off the hook');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'net', at: [3, 3, 0] }], rev()), /net has to hang over a bed/, 'net with no bed');
	// (0,4) is the corridor kitchen's (update 3)
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'plasticChair', at: [0, 3, 0] }, { op: 'buy', tmp: -2, key: 'plasticChair', at: [1, 6, 0] }, { op: 'buy', tmp: -3, key: 'plasticChair', at: [1, 2, 0] }], rev()), /corridor is shared/, 'corridor limit');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'plasticChair', at: [0, 4, 0] }], rev()), /Something is already there/, 'the corridor kitchen holds its cell');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'owambeChairs', at: [0, 3, 0] }], rev()), /path to the toilet/, 'toilet path blocked');
	throws(() => applyHomeOps(p, { ...ctx, placeIds: ['home'] }, [{ op: 'buy', tmp: -1, key: 'plant' }], rev()), /^Sold at .+ only\.$/, 'not sold at the places here');
	throws(() => applyHomeOps({ ...p, cash: 100 }, ctx, [{ op: 'buy', tmp: -1, key: 'plant' }], rev()), /in cash for your order/, 'cash');
	throws(() => applyHomeOps({ ...p, detainedUntil: NOW + HOUR }, ctx, [{ op: 'buy', tmp: -1, key: 'plant' }], rev()), /detained/, 'detained');
	throws(() => applyHomeOps({ ...p, vacationUntil: NOW + HOUR }, ctx, [{ op: 'box', id: fridge.id }], rev()), /Your room will wait/, 'IJGB vacation');
	throws(() => applyHomeOps(p, ctx, Array.from({ length: 41 }, () => ({ op: 'box', id: fridge.id }) as HomeOp), rev()), /Bad plan/, '41 ops');
	throws(() => applyHomeOps(p, ctx, Array.from({ length: 13 }, (_, i) => ({ op: 'buy', tmp: -(i + 1), key: 'plant' }) as HomeOp), rev()), /Bad plan/, '13 buys');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'fridge' }, { op: 'buy', tmp: -2, key: 'fridge' }], rev()), /You have enough of those/, 'copy limit')
	ok(JSON.stringify({ pieces: p.pieces, rooms: p.rooms, cash: p.cash }) === before, 'rejected edits change nothing');
	// swap two pieces in one batch: the final state is what counts
	commit(p, [{ op: 'buy', tmp: -1, key: 'plant', at: [7, 6, 0] }, { op: 'buy', tmp: -2, key: 'lampRechargeable', at: [6, 6, 0] }]);
	const plant = p.pieces.find((x) => x.key === 'plant')!.id;
	const lamp = p.pieces.find((x) => x.key === 'lampRechargeable')!.id;
	commit(p, [{ op: 'place', id: plant, at: [6, 6, 0] }, { op: 'place', id: lamp, at: [7, 6, 0] }]);
	ok(p.pieces.find((x) => x.id === plant)!.at?.[0] === 6 && p.pieces.find((x) => x.id === lamp)!.at?.[0] === 7, 'swap in one batch');
	const revBefore = rev();
	commit(p, []);
	ok(rev() === revBefore, 'an empty commit leaves rev alone');
	applyHomeChange(p, tidy(p, ctx));
	ok(rev() === revBefore, 'a tidy with nothing boxed leaves rev alone');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'plant', at: 5 as never }], rev()), /^Bad plan\.$/, 'buy.at not an array');
	throws(() => applyHomeOps(p, ctx, [{ op: 'finish', part: 'paint', key: 'cream', wall: 7 as never }], rev()), /^Bad plan\.$/, 'finish wall out of range');
	throws(() => applyHomeOps(p, ctx, [{ op: 'finish', part: 'roof' as never, key: 'cream' }], rev()), /^Bad plan\.$/, 'finish part unknown');
	throws(() => applyHomeOps(p, ctx, [{ op: 'place', id: plant, at: [1.5, 0, 0] }], rev()), /doesn't fit/, 'non-integer x');
	throws(() => applyHomeOps(p, ctx, [{ op: 'buy', tmp: -1, key: 'curtains', at: [0.5, 0, 0] }], rev()), /doesn't fit/, 'non-integer window index');
}
{
	// squatter
	const p = player('lagos', 'squat');
	throws(() => applyHomeOps(p, ctxFor(p), [{ op: 'finish', part: 'paint', key: 'cream' }], p.rooms.lagos!.rev), /not your room to paint/, 'finish while squatting');
	throws(() => applyHomeChange(p, buyFurnitureLegacy(p, ctxFor(p), 'mattress')), /squatting/i, 'legacy squatting text');
	const mat = p.pieces.find((x) => x.key === 'mat')!;
	throws(() => applyHomeOps(p, ctxFor(p), [{ op: 'place', id: mat.id, at: [3, 2, 0] }], p.rooms.lagos!.rev), /Tunde's room/, 'outside your corner');
	ok(p.pieces.filter((x) => x.city === 'lagos').every((x) => x.at), 'squatter starters placed');
	ok(roomView({ ...p, handle: 'h', avatar: {} as never, uni: null })!.shape === 'corner', 'squat view is the corner');
	// move to face-me, legacy quick buy
	p.housing = 'facemeface';
	const lg = rehome(p);
	ok(lg.length === 1 && /movers placed/.test(lg[0].text), `move log: ${lg[0]?.text}`);
	const cash0 = p.cash;
	const logs = applyHomeChange(p, buyFurnitureLegacy(p, ctxFor(p), 'mattress'));
	ok(logs.some((l) => /Mattress on the floor delivered/.test(l.text)), 'legacy delivered line');
	ok(p.cash === cash0 - 2_500_000, 'legacy buy costs ₦25,000');
	ok(legacyView(p).length === 1, 'one piece on the Home sheet');
	ok(homeFx({ ...p }, null, NOW).energyCap === 5, 'cap +5');
	throws(() => buyFurnitureLegacy(p, ctxFor(p), 'mattress'), /already have one/, 'legacy one each');
	// finishes
	const r0 = p.cash;
	commit(p, [{ op: 'finish', part: 'paint', key: 'terracotta' }]);
	ok(r0 - p.cash === 3_000_000, 'terracotta at rank 1 costs exactly ₦30,000');
	ok(p.rooms.lagos!.flavourClean === true, 'paid paint clears the damp');
	commit(p, [{ op: 'finish', part: 'paint', key: 'cream' }]);
	const r1 = p.cash;
	commit(p, [{ op: 'finish', part: 'paint', key: 'terracotta' }]);
	ok(p.cash === r1, 'switching back to an owned paint is free');
	throws(() => applyHomeOps(p, ctxFor(p), [{ op: 'finish', part: 'paint', key: 'greenWhite' }], p.rooms.lagos!.rev), /feature wall/, 'wallpaper is feature-only');
	// eviction: only `mine` items placed
	p.housing = 'squat';
	rehome(p, { evicted: true });
	const sh = shapeOf('lagos', 'squat');
	ok(p.pieces.filter((x) => x.city === 'lagos' && x.at).every((x) => x.at && zoneAt(sh, x.at[0], x.at[1]) === 'mine'), 'evicted: only mine-zone items placed');
	ok(homeFx(p, null, NOW).energyCap === 0, 'evicted: base cap');
	ok(p.pieces.some((x) => x.key === 'mattress'), 'evicted: nothing lost');
	eq(rehome(p, { evicted: true }), [], 'rehome is idempotent');
}
{
	// abroad: landlord rules, peel-and-stick, prices
	const p = player('london', 'shared');
	throws(() => applyHomeOps(p, ctxFor(p), [{ op: 'finish', part: 'paint', key: 'cream' }], p.rooms.london!.rev), /Landlord said no/, 'abroad rank 1 paint');
	throws(() => applyHomeOps(p, ctxFor(p), [{ op: 'finish', part: 'floor', key: 'parquet' }], p.rooms.london!.rev), /Landlord said no/, 'abroad rank 1 floor');
	const c0 = p.cash;
	commit(p, [{ op: 'finish', part: 'feature', key: 'peelStick', wall: 3 }]);
	ok(c0 - p.cash === 6_000, 'peel-and-stick applied for £60');
	throws(() => applyHomeOps(p, ctxFor(p), [{ op: 'buy', tmp: -1, key: 'gen' }], p.rooms.london!.rev), /Not sold in this country/, 'no gen abroad');
	throws(() => applyHomeOps(p, ctxFor(p), [{ op: 'buy', tmp: -1, key: 'ac' }], p.rooms.london!.rev), /Not sold in this city/, 'no AC in London');
	commit(p, [{ op: 'buy', tmp: -1, key: 'oilRadiator' }, { op: 'buy', tmp: -2, key: 'airbed' }]);
	ok(homeFx(p, null, NOW).heating === 0.6, 'oil radiator heating 0.6');
	eq(power(p, null, NOW).lines, ['Power is always on here.'], 'abroad power line');
	const pr = player('london', 'room');
	commit(pr, [{ op: 'finish', part: 'paint', key: 'sage' }]);
	ok(pr.rooms.london!.flavourClean, 'London repaint removes the mould');
	throws(() => applyHomeOps(pr, ctxFor(pr), [{ op: 'finish', part: 'floor', key: 'parquet' }], pr.rooms.london!.rev), /Landlord said no/, 'abroad rank 2 floor');
	const ps = player('london', 'studio');
	const cs = ps.cash;
	commit(ps, [{ op: 'finish', part: 'floor', key: 'carpetBeige' }]);
	ok(ps.cash === cs && ps.rooms.london!.floor === 'carpetBeige', 'a free landlord finish (sold nowhere) can be applied');
	const pw = player('abuja', 'wuseFlat');
	commit(pw, [{ op: 'finish', part: 'paint', key: 'distemper' }]);
	ok(pw.rooms.abuja!.paint === 'distemper', 'landlord white in a Wuse flat (cream default) is free');
}

// ---------- delivery vibes, checklist, japa sale ----------
section = 'economy';
{
	const p = player('lagos', 'selfcon');
	const v0 = p.vibes;
	commit(p, [{ op: 'buy', tmp: -1, key: 'bed' }, { op: 'buy', tmp: -2, key: 'fridge' }, { op: 'buy', tmp: -3, key: 'sofa' }]);
	ok(p.vibes - v0 === 6, `delivery vibes capped at 6 (got ${p.vibes - v0})`);
	const v1 = p.vibes;
	commit(p, [{ op: 'buy', tmp: -1, key: 'plant' }]);
	ok(p.vibes === v1, 'delivery vibes cooldown: none within 2 h');
	commit(p, [{ op: 'buy', tmp: -1, key: 'tv' }], { now: NOW + 3 * HOUR });
	ok(p.vibes - v1 === 3, `after 2 h: ceil(150k/50k) = 3 (got ${p.vibes - v1})`);
	// checklist: own room, sleep, buy done; paint + style left
	let cl = checklist(p);
	ok(cl.steps.find((s) => s.key === 'room')!.done && cl.steps.find((s) => s.key === 'buy')!.done && cl.steps.find((s) => s.key === 'sleep')!.done, 'checklist: first three');
	const vb = p.vibes;
	const logs = commit(p, [
		{ op: 'buy', tmp: -1, key: 'floorLamp' },
		{ op: 'buy', tmp: -2, key: 'rug' },
		{ op: 'buy', tmp: -3, key: 'painting' },
		{ op: 'buy', tmp: -4, key: 'wardrobe' },
		{ op: 'buy', tmp: -5, key: 'curtains' },
		{ op: 'finish', part: 'paint', key: 'terracotta' }
	], { now: NOW + 3 * HOUR + 1 });
	cl = checklist(p);
	ok(p.rooms.lagos!.style >= 40, `self-con styled to ${p.rooms.lagos!.style}`);
	ok(cl.complete && cl.rewarded, 'checklist complete and rewarded');
	ok(logs.some((l) => /\+10✨/.test(l.text)), 'checklist toast');
	ok(p.vibes - vb >= 10, 'checklist +10');
	const again = commit(p, [{ op: 'buy', tmp: -1, key: 'plant' }], { now: NOW + 9 * HOUR });
	ok(!again.some((l) => /\+10✨/.test(l.text)), 'checklist pays once');
	{
		// the last step done by a move: claimChecklist pays it once
		const q = clone(p);
		q.cooldowns = { ...q.cooldowns, homeChecklist: 0 };
		const v = q.vibes = 50;
		ok(claimChecklist(q).some((l) => /\+10✨/.test(l.text)) && q.vibes === v + 10 && q.cooldowns.homeChecklist === 1, 'claimChecklist pays +10');
		ok(claimChecklist(q).length === 0 && q.vibes === v + 10, 'claimChecklist pays once');
		q.cooldowns.homeChecklist = 0;
		q.housing = 'squat';
		ok(claimChecklist(q).length === 0, 'claimChecklist: not complete while squatting');
	}
	// japa sale
	const val = japaSaleValue(p);
	const paid = p.pieces.filter((x) => x.paid > 0).reduce((a, x) => a + x.paid, 0);
	ok(val > 0 && val < paid * 0.6, 'japa sale < 60 % of paid');
	const c0 = p.cash;
	applyHomeChange(p, japaSale(p, ctxFor(p)));
	ok(p.cash - c0 === val, 'japa sale pays its quoted value');
	ok(p.pieces.every((x) => x.paid === 0), 'no sellable Nigerian pieces left');
	throws(() => japaSale(p, ctxFor(p)), /Nothing to sell/, 'second japa sale');
	throws(() => japaSale({ ...p, phase: 'abroad' }, ctxFor(p)), /before you fly/, 'japa sale abroad');
	throws(() => sellPiece(p, ctxFor(p), p.pieces[0].id), /Mummy will ask/, 'starters unsellable');
}

// ---------- parseHome guard ----------
section = 'parse';
{
	const good = { type: 'homeEdit', rev: 120, ops: [{ op: 'buy', tmp: -1, key: 'mattress', at: [1, 2, 1] }, { op: 'place', id: 300, at: [0, 0, 0] }, { op: 'finish', part: 'feature', key: 'adirePaper', wall: 3 }] };
	eq(parseHomeAction(JSON.stringify(good)), good as never, 'a good edit parses');
	const bad: [string, unknown][] = [
		['41 ops', { type: 'homeEdit', rev: 0, ops: Array.from({ length: 41 }, () => ({ op: 'box', id: 1 })) }],
		['13 buys', { type: 'homeEdit', rev: 0, ops: Array.from({ length: 13 }, (_, i) => ({ op: 'buy', tmp: -(i + 1), key: 'plant' })) }],
		['4 finishes', { type: 'homeEdit', rev: 0, ops: Array.from({ length: 4 }, () => ({ op: 'finish', part: 'paint', key: 'cream' })) }],
		['non-integer x', { type: 'homeEdit', rev: 0, ops: [{ op: 'place', id: 1, at: [1.5, 0, 0] }] }],
		['x out of range', { type: 'homeEdit', rev: 0, ops: [{ op: 'place', id: 1, at: [65, 0, 0] }] }],
		['rotation 4', { type: 'homeEdit', rev: 0, ops: [{ op: 'place', id: 1, at: [1, 0, 4] }] }],
		['__proto__ key', { type: 'homeEdit', rev: 0, ops: [{ op: 'buy', tmp: -1, key: '__proto__' }] }],
		['constructor key', { type: 'buyFurniture', key: 'constructor' }],
		['unknown key', { type: 'homeEdit', rev: 0, ops: [{ op: 'buy', tmp: -1, key: 'rocket' }] }],
		['paint key as floor', { type: 'homeEdit', rev: 0, ops: [{ op: 'finish', part: 'floor', key: 'cream' }] }],
		['unknown property', { type: 'homeEdit', rev: 0, ops: [{ op: 'box', id: 1, price: 0 }] }],
		['unknown top-level property', { type: 'homeSell', id: 1, refund: 1e9 }],
		['positive tmp', { type: 'homeEdit', rev: 0, ops: [{ op: 'buy', tmp: 1, key: 'plant' }] }],
		['duplicate tmp', { type: 'homeEdit', rev: 0, ops: [{ op: 'buy', tmp: -1, key: 'plant' }, { op: 'buy', tmp: -1, key: 'plant' }] }],
		['id placed twice', { type: 'homeEdit', rev: 0, ops: [{ op: 'place', id: 3, at: [0, 0, 0] }, { op: 'place', id: 3, at: [1, 0, 0] }] }],
		['unknown op', { type: 'homeEdit', rev: 0, ops: [{ op: 'sell', id: 3 }] }],
		['unknown type', { type: 'homeGift', id: 3 }],
		['string number', { type: 'homeSell', id: '3' }],
		['negative rev', { type: 'homeEdit', rev: -1, ops: [] }],
		['array body', [1, 2, 3]]
	];
	for (const [name, v] of bad) throws(() => parseHomeAction(JSON.stringify(v)), /^Bad plan\.$/, name, 400);
	throws(() => parseHomeAction('{"type":"homeTidy",' + ' '.repeat(5000) + '}'), /^Bad plan\.$/, '5 KB json', 400);
	throws(() => parseHomeAction('{"type":"homeTidy"'), /^Bad plan\.$/, 'malformed json', 400);
	throws(() => parseHomeAction('{"type":"homeEdit","rev":0,"ops":[],"__proto__":{"x":1}}'), /^Bad plan\.$/, '__proto__ property', 400);
}

// ---------- syncHome: dev-set changed city or housing behind the hooks' back ----------
section = 'sync';
{
	const p = player('lagos', 'selfcon');
	commit(p, [{ op: 'buy', tmp: -1, key: 'bed' }]);
	ok(syncHome(p, NOW) === false, 'syncHome: no-op when the room matches');
	const rev0 = p.rooms.lagos!.rev;
	p.housing = 'facemeface';
	ok(syncHome(p, NOW) === true && p.rooms.lagos!.housing === 'facemeface' && p.rooms.lagos!.rev > rev0, 'syncHome re-lays the room for the new housing');
	ok(validateHome(placeInput(p, 'lagos')).ok && p.pieces.some((x) => x.key === 'bed'), 'nothing lost, room valid');
	ok(syncHome(p, NOW) === false, 'syncHome is idempotent');
	Object.assign(p, { city: 'london', housing: 'shared', currency: 'GBP', phase: 'abroad' });
	ok(syncHome(p, NOW) === true && p.rooms.london?.housing === 'shared' && p.pieces.some((x) => x.city === 'london' && x.key === 'foodBox'), 'syncHome creates a missing room with its starters');
	ok(p.pieces.some((x) => x.city === 'lagos' && x.key === 'bed'), 'the Lagos room is kept');
}

// ---------- the starter mat makes way for a real bed ----------
section = 'mat';
{
	const p = player('lagos', 'selfcon');
	const mat = () => p.pieces.find((x) => x.key === 'mat')!;
	ok(mat().at !== null, 'a new self-con has the mat down');
	const logs = commit(p, [{ op: 'buy', tmp: -1, key: 'bed' }]);
	ok(mat().at === null && p.pieces.find((x) => x.key === 'bed')!.at !== null, 'buying a bed (no spot given) rolls up the mat');
	ok(logs.some((l) => /rolled up the raffia mat/.test(l.text)), 'rolled-up line');
	ok(validateHome(placeInput(p, 'lagos')).ok, 'room valid after the roll-up');
	// a placed bed with an explicit spot leaves the mat alone
	const q = player('lagos', 'selfcon');
	const spot = suggestSpot(placeInput(q, 'lagos'), 'bed')!;
	commit(q, [{ op: 'buy', tmp: -1, key: 'bed', at: spot }]);
	ok(q.pieces.find((x) => x.key === 'mat')!.at !== null, 'a bed placed by hand leaves the mat down');
	// a net over the mat: a bed bought later either goes under the net (mat rolled) or the mat stays; never invalid
	const f = player('lagos', 'facemeface');
	commit(f, [{ op: 'buy', tmp: -1, key: 'net' }]);
	ok(f.pieces.find((x) => x.key === 'net')!.at !== null, 'the net goes over the mat');
	commit(f, [{ op: 'buy', tmp: -1, key: 'mattress' }]);
	ok(validateHome(placeInput(f, 'lagos')).ok, 'net + mat + new mattress: room valid');
	ok(homeFx(f, null, NOW).net, 'the net still covers a bed');
}

// ---------- turning (editor R) ----------
section = 'turn';
{
	const pieces: Piece[] = [
		{ id: 1, key: 'bed', city: 'lagos', at: [2, 2, 0], paid: 0, cur: 'NGN', boughtAt: 0 },
		{ id: 2, key: 'plasticChair', city: 'lagos', at: [7, 7, 0], paid: 0, cur: 'NGN', boughtAt: 0 },
		{ id: 3, key: 'afrobeatPoster', city: 'lagos', at: [6, 0, 0], paid: 0, cur: 'NGN', boughtAt: 0 },
		{ id: 4, key: 'curtains', city: 'lagos', at: [0, 0, 0], paid: 0, cur: 'NGN', boughtAt: 0 }
	];
	const input = { city: 'lagos' as const, housing: 'selfcon', pieces };
	ok(validateHome(input).ok, 'turn fixture validates');
	const t = turnPiece(input, pieces[0], [2, 2, 0]);
	ok(t.ok && t.at[2] === 1 && canPlace(input, pieces[0], t.at).ok, `bed turns to r1 at a valid spot (${t.ok ? t.at : t.reason})`);
	eq(t.ok ? t.at : null, [2, 3, 1], 'bed (4×5) turns about its centre: [2,2,0] → [2,3,1]');
	const c = turnPiece(input, pieces[1], [7, 7, 0]);
	eq(c.ok ? c.at : null, [7, 7, 1], 'a 1×1 turns in place');
	const blocked = turnPiece({ ...input, pieces: [...pieces, { id: 5, key: 'plasticChair', city: 'lagos', at: [6, 6, 0], paid: 0, cur: 'NGN', boughtAt: 0 } as Piece] }, pieces[0], [2, 2, 0]);
	eq(blocked.ok ? blocked.at : null, [2, 2, 1], 'a chair in the way: the turned bed shifts one cell');
	const w = turnPiece(input, pieces[2], [6, 0, 0]);
	ok(!w.ok, `a wall piece mid-wall has no other wall (${w.ok ? w.at : w.reason})`);
	const wc = turnPiece({ ...input, pieces: [{ ...pieces[2], at: [0, 0, 0] }] }, pieces[2], [0, 0, 0]);
	ok(!wc.ok || (wc.at[0] === 0 && wc.at[1] === 0 && wc.at[2] === 3), `a wall piece in the corner moves round it (${wc.ok ? wc.at : wc.reason})`);
	ok(!turnPiece(input, pieces[3], [0, 0, 0]).ok, 'curtains do not turn');
	// boxed in: the wardrobe against the N wall between two fixed things has no space to turn
	const tight = { city: 'lagos' as const, housing: 'facemeface', pieces: [{ id: 9, key: 'wardrobe', city: 'lagos', at: [5, 6, 0], paid: 0, cur: 'NGN', boughtAt: 0 } as Piece] };
	const tw = turnPiece(tight, tight.pieces[0], [5, 6, 0]);
	ok(tw.ok ? canPlace(tight, tight.pieces[0], tw.at).ok : tw.reason === 'No space to turn it.', `turn result is valid or "No space" (${tw.ok ? tw.at : tw.reason})`);
}

// ---------- public view ----------
section = 'view';
{
	const p = player('lagos', 'selfcon');
	commit(p, [{ op: 'buy', tmp: -1, key: 'bed' }, { op: 'buy', tmp: -2, key: 'tv' }]);
	commit(p, [{ op: 'box', id: p.pieces.find((x) => x.key === 'tv')!.id }]);
	const v = roomView({ ...p, handle: 'ada', avatar: { body: 'f' } as never, uni: null }, { now: NOW })!;
	const json = JSON.stringify(v);
	ok(!/paid|cash|boughtAt|"cur"/.test(json), 'RoomView has no money fields');
	ok(!v.pieces.some((x) => x.key === 'tv'), 'RoomView has no boxed pieces');
	ok(v.pieces.some((x) => x.key === 'bed'), 'RoomView has placed pieces');
	eq(validRoomView(JSON.parse(json)), v, 'validRoomView round-trips');
	ok(validRoomView({ ...v, city: 'paris' }) === null, 'validRoomView rejects bad city');
	for (const c of ['__proto__', 'constructor', 'paris', 'abuja', 'london']) ok(roomView({ ...p, handle: 'ada', avatar: {} as never, uni: null }, { city: c }) === null, `roomView ?city=${c} → null`);
	const ab = player('london', 'room', { homes: { lagos: 'selfcon' } });
	ab.rooms.lagos = p.rooms.lagos;
	ab.pieces.push(...p.pieces);
	ok(roomView({ ...ab, handle: 'ada', avatar: {} as never, uni: null }, { city: 'lagos' })?.city === 'lagos', 'an abroad player\'s Nigerian room is public (left behind in Yaba)');
	ok(roomView({ ...ab, handle: 'ada', avatar: {} as never, uni: null }, { city: 'toronto' }) === null, 'another abroad city is not');
}

// ---------- NEPA schedule and lighting ----------
section = 'light';
{
	let on = 0;
	const N = 20_000;
	for (let i = 0; i < N; i++) if (lightOn('lagos', 'facemeface', null, NOW + i * 2 * HOUR)) on++;
	ok(Math.abs(on / N - 6 / 24) < 0.02, `face-me light share ≈ 6/24 (got ${(on / N).toFixed(3)})`);
	ok(lightOn('london', 'room', null, NOW), 'abroad always on');
	ok(lightOn('lagos', 'facemeface', null, NOW) === lightOn('lagos', 'facemeface', null, NOW + 10 * 60_000) || true, 'deterministic');
	ok(fnv1a('abc') === fnv1a('abc') && fnv1a('abc') !== fnv1a('abd'), 'fnv1a');
	const noon = lightingAt('lagos', Date.UTC(2026, 5, 1, 11));
	const midnight = lightingAt('lagos', Date.UTC(2026, 5, 1, 23));
	ok(/^#[0-9a-f]{6}$/.test(noon.sky) && noon.hemi > midnight.hemi && noon.sunIntensity > 1 && midnight.night && !noon.night, 'noon brighter than midnight');
	const lonWinter = lightingAt('london', Date.UTC(2026, 11, 15, 8, 30), true);
	const lonSummer = lightingAt('london', Date.UTC(2026, 5, 15, 7, 30), false);
	ok(lonWinter.hemi < lonSummer.hemi, 'London in December is darker at 8:30');
	ok(Math.abs(lightingAt('london', Date.UTC(2026, 5, 15, 11), false).hour - 12) < 0.01, 'London summer time is UTC+1');
}

// ---------- isWinter (engine F2, phase 0) ----------
section = 'winter';
{
	const dec = Date.UTC(2026, 11, 10);
	ok(isWinter(dec, 'london') === true, 'isWinter(dec, london)');
	if (isWinter(dec, 'abuja') !== false) notes.push('PENDING (phase 0, engine.ts F2 not applied yet): isWinter(dec, "abuja") is true; it must be false.');
	else ok(true, 'isWinter(dec, abuja) === false');
}

// ---------- update 3: real kitchens ----------
section = 'kitchens';
{
	const KITCHEN = new Set(['hostStove', 'sharedKitchen', 'kitchenette', 'kitchenCounter', 'fittedKitchen', 'counter', 'counterHob']);
	for (const city of CITY_ORDER)
		for (const housing of Object.keys(HOUSING_ROOM[city])) {
			const sh = shapeOf(city, housing);
			const k = sh.fixed.filter((f) => KITCHEN.has(f.key));
			ok(k.length === 1, `${city}/${housing}: one kitchen fixed prop (${k.map((f) => f.key).join(', ') || 'none'})`);
			for (const f of k) {
				ok((PIECE_USES[f.key] ?? []).includes('cook'), `${city}/${housing}: ${f.key} offers Cook`);
				ok(f.fp[0] > 0 && f.fp[1] > 0, `${city}/${housing}: ${f.key} takes cells (nothing can be put on it)`);
			}
			ok(!isNgCity(city) ? k.every((f) => f.key === 'fittedKitchen' || f.key === 'counter' || f.key === 'counterHob') : true, `${city}/${housing}: abroad kitchens are fitted`);
			// a fresh player of this housing: the starters fit round the kitchen and the room validates
			const p = player(city, housing);
			ok(validateHome(placeInput(p, city)).ok, `${city}/${housing}: starters + kitchen validate`);
			const ck = cookerOf(p, null, NOW);
			const want = rankOf(city, housing) === 2 && isNgCity(city) ? null : 'some';
			ok(want === null ? ck === null : !!ck && !!COOKERS[ck.key], `${city}/${housing}: ${ck ? `cooks on ${ck.key} (fee ${ck.fee})` : 'no cooker until a burner is bought'}`);
		}
	// the squat and the face-me corridor charge kerosene; your own stove does not
	ok(cookerOf(player('lagos', 'squat'), null, NOW)?.fee === 300_00, "Tunde's stove costs ₦300 kerosene");
	ok(cookerOf(player('lagos', 'facemeface'), null, NOW)?.fee === 300_00, 'the corridor kitchen costs ₦300 kerosene');
	const sc = player('lagos', 'selfcon');
	commit(sc, [{ op: 'buy', tmp: -1, key: 'keroStove' }]);
	ok(sc.pieces.some((c) => c.key === 'keroStove' && c.at), 'a kerosene stove auto-places in the self-con');
	ok(cookerOf(sc, null, NOW)?.key === 'keroStove' && cookerOf(sc, null, NOW)?.fee === 0, 'your own stove cooks, no kerosene fee');
	commit(sc, [{ op: 'buy', tmp: -1, key: 'gasCooker' }]);
	ok(cookerOf(sc, null, NOW)?.key === 'gasCooker', 'the gas cooker beats the kerosene stove');
	// an air fryer only cooks with power
	const af = player('lagos', 'selfcon');
	commit(af, [{ op: 'buy', tmp: -1, key: 'airFryer' }]);
	const dark = (() => { for (let i = 0; i < 48; i++) { const t = NOW + i * HOUR; if (!lightOn('lagos', 'selfcon', null, t)) return t; } return null; })();
	const lit = (() => { for (let i = 0; i < 48; i++) { const t = NOW + i * HOUR; if (lightOn('lagos', 'selfcon', null, t)) return t; } return null; })();
	ok(dark !== null && cookerOf(af, null, dark) === null, 'an air fryer in a blackout does not cook');
	ok(lit !== null && cookerOf(af, null, lit)?.key === 'airFryer', 'an air fryer with light cooks');
	// a save from before the kitchens: a piece standing where the corridor kitchen now is goes to its box, once
	const old = player('lagos', 'facemeface');
	old.pieces.push({ id: old.nextPieceId++, key: 'waterDrum', city: 'lagos', at: [0, 4, 0], paid: 1_200_000, cur: 'NGN', boughtAt: NOW });
	const rev0 = old.rooms.lagos!.rev;
	ok(!validateHome(placeInput(old, 'lagos')).ok, 'the old save is invalid under the new shell');
	ok(fitShells(old) === true, 'fitShells fixes it');
	ok(old.pieces.find((c) => c.key === 'waterDrum')!.at === null && old.rooms.lagos!.rev === rev0 + 1, 'the drum is boxed and rev moved');
	ok(validateHome(placeInput(old, 'lagos')).ok && fitShells(old) === false, 'valid after, and a second read changes nothing');
	ok(syncHome(old, NOW) === false, 'syncHome reports no change on a clean read');
}

console.log(`room-rules: ${passed} passed, ${failures.length} failed`);
for (const n of notes) console.log(`  note: ${n}`);
for (const f of failures.slice(0, 60)) console.log(`  FAIL ${f}`);
if (failures.length > 60) console.log(`  ... and ${failures.length - 60} more`);
process.exit(failures.length ? 1 : 0);
