/**
 * CITY-ALIVE-SPEC §12.1: the lot registry, its placement on today's map, the quotas and spread rules, what every lot offers,
 * the value caps of the four lot services and the seven new food keys, names, needsAt with opening hours, the engine at
 * lots (fares, lotUse refusals, go-and-do with a target, rollback, retired lots) and bindHomes. Pure: no database, no server.
 *
 *   npx tsx scripts/lot-rules.ts          exits 1 on any failure (run it through sh scripts/heavy.sh: it builds 12 layouts)
 *   npx tsx scripts/lot-rules.ts --names  prints every lot name as JSON (the "same in two runs" check runs this in a child)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decodeCity, SLAB_MAP, type CityRaw } from '../src/lib/game/geo/index.ts';
import { cityMap } from '../src/lib/game/map.ts';
import { buildLayout, maskAt, MASK, SLAB, toWorld, wetWithin, type Layout, type Vec2 } from '../src/lib/game/city3d.ts';
import { act, actWithGo, newPlayer, tick, type Ctx } from '../src/lib/game/engine.ts';
import { ABROAD_FOOD, ABROAD_JOBS, ABROAD_LEISURE, CRIMES, DAY, FX_BASE, HOUR, ITEMS, NG_JOBS, TRANSPORT } from '../src/lib/game/config.ts';
import { PLACES } from '../src/lib/game/places.ts';
import { isPlace, modesFor, nearestOf, needsAt, placeName, quoteMode, roadKm, settleAt } from '../src/lib/game/location.ts';
import {
	bindHomes,
	isLotId,
	jobsFor,
	LOT,
	LOT_CAT_KEYS,
	LOT_CATS,
	LOT_ID_RE,
	LOT_SERVICES,
	lotById,
	lotKeeper,
	lotLines,
	lotName,
	lotOffer,
	lotOpen,
	lotOpensText,
	lotsOf,
	lotsWith,
	lotSign,
	missingKeys,
	offersSomething,
	servicePrice,
	serviceFx,
	WIDGETS_AT_LOTS,
	type Lot,
	type LotCat,
	type LotServiceKey
} from '../src/lib/game/lots.ts';
import { buildCity, cityQuotas, CITIES, FLAG, kitOf, lotIdOf, readRegistry, SPREAD, type Pool, type Registry } from './lots/build.ts';
import { lagosDay } from '../src/lib/game/money.ts';
import { GameError, isNgCity, type Action, type City, type Currency, type PlayerState } from '../src/lib/game/types.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** every lot's name, sign and keeper tag by id (the --names child prints this; the parent compares) */
function allNames(): Record<string, string> {
	const out: Record<string, string> = {};
	for (const c of CITIES) for (const l of lotsOf(c)) out[l.id] = `${lotName(l)}|${lotSign(l).name}|${lotKeeper(l, T0)?.tag ?? ''}`;
	return out;
}
const T0 = Date.UTC(2026, 9, 7, 11); // a Wednesday, 12:00 Lagos

if (process.argv.includes('--names')) {
	process.stdout.write(JSON.stringify(allNames()));
	process.exit(0);
}

let passed = 0;
const failed: string[] = [];
function ok(cond: boolean, what: string) {
	if (cond) passed++;
	else {
		failed.push(what);
		console.log(`FAIL ${what}`);
	}
}
const info = (s: string) => console.log(`     ${s}`);
const section = (s: string) => console.log(`\n== ${s}`);
function refused(fn: () => unknown): string | null {
	try {
		fn();
		return null;
	} catch (e) {
		if (e instanceof GameError) return e.message;
		throw e;
	}
}
const CUR: Record<City, Currency> = { lagos: 'NGN', abuja: 'NGN', ph: 'NGN', london: 'GBP', toronto: 'CAD', houston: 'USD' };
const SALT = 'lot-rules-salt';
const ctx = (now = T0, extra: Partial<Ctx> = {}): Ctx => ({ now, rng: () => 0.5, timeScale: 1, betSalt: SALT, ...extra });
/** a player standing in `city` (Nigeria: a fresh start there; abroad: landed, renting a shared room) */
function player(city: City, patch: Partial<PlayerState> = {}): PlayerState {
	const ng = isNgCity(city);
	const base = Object.assign({ id: 1, ...newPlayer(1, 'lotrules', 'uncle', T0, ng ? city : 'lagos') } as PlayerState, { loan: null });
	if (!ng) Object.assign(base, { phase: 'abroad', city, currency: CUR[city], housing: 'shared' });
	return Object.assign(base, { energy: 60, cash: 50_000_000, lastTickAt: T0 }, patch);
}
/** the first hour of the week (from T0) when the lot is open, and when it is closed (null: never) */
function openClosed(lot: Lot): { open: number | null; closed: number | null } {
	let open: number | null = null, closed: number | null = null;
	for (let h = 0; h < 7 * 24 && (open === null || closed === null); h++) {
		const t = T0 + h * HOUR;
		if (lotOpen(lot, t)) open ??= t;
		else closed ??= t;
	}
	return { open, closed };
}
const byCity = new Map<City, Registry>();
for (const c of CITIES) {
	const r = readRegistry(c);
	if (r) byCity.set(c, r);
}

// ---------------------------------------------------------------- §12.1.1 the registry
section('1. registry files');
{
	const ids = new Map<string, City>();
	const venueIds = new Set(CITIES.flatMap((c) => PLACES[c].map((p) => p.id)));
	for (const c of CITIES) {
		const reg = byCity.get(c);
		ok(!!reg, `${c}: src/lib/game/lots/${c}.json exists`);
		if (!reg) continue;
		ok(reg.v === 1 && reg.city === c && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(reg.built) && /^[0-9a-f]{7,}$/.test(reg.from), `${c}: v 1, city, built ${reg.built}, cut from ${reg.from}`);
		const bad = reg.lots.filter((r) => r.length !== 12 || !LOT_ID_RE.test(r[0]) || !reg.cats[r[8]] || !reg.models[r[7]] || reg.districts[r[10]] === undefined || typeof r[11] !== 'string');
		ok(!bad.length, `${c}: ${reg.lots.length} rows, each [id, x, y, w, d, rot, h, model, cat, flags, district, area] (bad: ${bad.map((r) => r[0]).join(', ') || 'none'})`);
		// lat/lon are derived at load (exactly what build.ts hashed the ids from): the id of each lot comes back from them
		const reId = lotsOf(c).filter((l) => ![0, 1, 2, 3].some((k) => lotIdOf(c, l.lat, l.lon, k) === l.id));
		ok(!reId.length && lotsOf(c).every((l) => Number.isFinite(l.lat) && Number.isFinite(l.lon)), `${c}: lat/lon derived at load reproduce every id's hash${reId.length ? ` (not: ${reId.map((l) => l.id).join(', ')})` : ''}`);
		const dup = reg.lots.filter((r) => ids.has(r[0]) && ids.get(r[0]) !== undefined).map((r) => `${r[0]} (also ${ids.get(r[0])})`);
		for (const r of reg.lots) ids.set(r[0], c);
		ok(!dup.length, `${c}: ids unique across all six cities ${dup.length ? dup.join(', ') : ''}`);
		ok(reg.lots.every((r) => !venueIds.has(r[0])), `${c}: no lot id equals a venue id`);
		ok(reg.cats.every((k) => (LOT_CAT_KEYS as readonly string[]).includes(k)), `${c}: every category is one of the 26`);
		ok(reg.retired.every((id) => LOT_ID_RE.test(id) && !lotById(c, id)), `${c}: ${reg.retired.length} retired ids, none active`);
		ok(lotsOf(c).length === reg.lots.filter((r) => !reg.retired.includes(r[0])).length, `${c}: lotsOf gives every active row (${lotsOf(c).length})`);
		ok(Object.keys(reg.over).every((id) => reg.lots.some((r) => r[0] === id)), `${c}: overrides name live lots`);
	}
	ok(lotById('lagos', '__proto__') === null && lotById('lagos', 'constructor') === null && lotById('lagos', 'b-') === null && !isLotId('B-ABCDE') && !isLotId('b-abcde1'), 'forged ids are never lots (regex, Object.hasOwn on a null-prototype map)');
	ok(['__proto__', 'constructor', 'toString', 'b-xxxxx', 'B-abcde', ' b-abcde'].every((id) => !isPlace('lagos', id)) && isPlace('lagos', lotsOf('lagos')[0].id), 'isPlace (the `to` field, p.at) takes active lots of the city and nothing forged');
	const other = lotsOf('abuja')[0];
	ok(!!other && lotById('lagos', other.id) === null, "an Abuja lot is not a place of Lagos (lotById by city)");
}

// ---------------------------------------------------------------- §12.1.2 placement on today's layout
section('2. placement (today’s layout, the registry drawn)');
const layouts = new Map<City, Layout>();
{
	for (const c of CITIES) {
		const t0 = Date.now();
		const raw = JSON.parse(fs.readFileSync(path.join(ROOT, `src/lib/game/geo/${c}.json`), 'utf8')) as CityRaw;
		const map = cityMap(decodeCity(raw, { clip: SLAB_MAP }));
		const reg = byCity.get(c)!;
		// the registry is exactly what build.ts cuts from the generator's layout today (no drift since it was cut)
		const fresh = buildCity({ city: c, map, layout: buildLayout(c, map) }, reg, reg.from);
		ok(JSON.stringify(fresh.reg.lots) === JSON.stringify(reg.lots) && JSON.stringify(fresh.reg.cats) === JSON.stringify(reg.cats), `${c}: a rebuild from today's layout gives the same registry (${fresh.errors.length} build errors${fresh.errors.length ? `: ${fresh.errors.join('; ')}` : ''})`);
		const layout = buildLayout(c, map, lotsOf(c));
		layouts.set(c, layout);
		ok(layout.registry && layout.hiddenLots.length <= 2, `${c}: ${layout.hiddenLots.length} lots hidden by something new (at most 2)${layout.hiddenLots.length ? `: ${layout.hiddenLots.join(', ')}` : ''}`);
		const drawn = new Set(layout.fillers.map((f) => f.id));
		ok(lotsOf(c).every((l) => drawn.has(l.id) || layout.hiddenLots.includes(l.id)) && layout.fillers.every((f) => !!f.id && !!lotById(c, f.id!)), `${c}: the map's buildings are exactly the registry's lots (${layout.fillers.length} drawn)`);
		const bad: string[] = [];
		let wetDoors = 0, roadDoors = 0;
		const rads: { id: string; x: number; z: number; r: number }[] = [];
		for (const l of lotsOf(c)) {
			if (layout.hiddenLots.includes(l.id)) continue;
			const p = toWorld(l.x, l.y);
			const half = Math.hypot(l.w, l.d) / 2;
			/** the footprint's corners (u along the width, v along the depth; v = 1 the back), pulled in by `k` world units */
			const T = { x: Math.cos(l.rot), z: -Math.sin(l.rot) }, N = { x: -Math.sin(l.rot), z: -Math.cos(l.rot) };
			const corner = (u: number, v: number, k = 0) => ({ x: p.x + (T.x * u * (l.w / 2 - k)) + (N.x * v * (l.d / 2 - k)), z: p.z + (T.z * u * (l.w / 2 - k)) + (N.z * v * (l.d / 2 - k)) });
			if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].some(([u, v]) => { const q = corner(u, v); return Math.abs(q.x) > SLAB.x || Math.abs(q.z) > SLAB.z; })) bad.push(`${l.id} off the slab`);
			if (layout.isWater(p)) bad.push(`${l.id} centre in water`);
			if (maskAt(layout.ground, MASK.airport, p.x, p.z) >= 110) bad.push(`${l.id} on the airport`);
			if (maskAt(layout.ground, MASK.green, p.x, p.z) >= 128) bad.push(`${l.id} in a park`);
			if (l.front) {
				// the street pass's own test: four corners and the back middle dry and off every road (0.08), measured 0.01 inside
				// the corners and 0.02 under the limit (the registry keeps 2 dp: a shoreline corner moves by up to 0.003)
				const uv = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1]];
				const pts: Vec2[] = uv.map(([u, v]) => corner(u, v, 0.01));
				// wet only when the corner is wet on it and just inside it (the generator tested the unrounded corner only)
				const wet = uv.filter(([u, v]) => layout.isWater(corner(u, v)) && layout.isWater(corner(u, v, 0.01))).length;
				const onRoad = pts.filter((q) => layout.roadDist(q, 1.5) < 0.06).length;
				if (wet) bad.push(`${l.id} ${wet} corner(s) in water`);
				if (onRoad) bad.push(`${l.id} ${onRoad} corner(s) on a road`);
				rads.push({ id: l.id, ...p, r: half * 0.7 });
			} else {
				// the gaps behind the streets: the generator's free() test
				const r = Math.max(l.w, l.d) * 0.62;
				if (wetWithin(layout.isWater, p, Math.max(0.6, r * 0.55))) bad.push(`${l.id} too near the water`);
				if (layout.roadDist(p, r + 1) <= r * 0.6 - 0.02) bad.push(`${l.id} too near a road (${layout.roadDist(p, r + 1).toFixed(2)})`);
				rads.push({ id: l.id, ...p, r });
			}
			const door = toWorld(l.door.x, l.door.y);
			if (layout.isWater(door)) wetDoors++;
			else if (layout.roadDist(door, 1) < 0) roadDoors++;
		}
		for (let i = 0; i < rads.length; i++) for (let j = i + 1; j < rads.length; j++) {
			const a = rads[i], b = rads[j];
			if (Math.hypot(a.x - b.x, a.z - b.z) <= a.r + b.r - 0.02) bad.push(`${a.id} and ${b.id} overlap`);
		}
		ok(!bad.length, `${c}: every drawn lot on the slab, dry, off roads and parks, clear of the others${bad.length ? `: ${bad.slice(0, 8).join('; ')}${bad.length > 8 ? ` (+${bad.length - 8})` : ''}` : ''}`);
		info(`${c}: doors in water ${wetDoors}, on a road ${roadDoors} (the map stands the figure on a clear spot round the building); ${Date.now() - t0} ms`);
	}
}

// ---------------------------------------------------------------- §12.1.3 quotas and spread
section('3. quotas (§2.3 scaled to today’s pools) and placement rules (§2.4)');
{
	const FOOD: LotCat[] = ['eatery', 'grill', 'kiosk'];
	const ESSENTIAL = new Set<LotCat>([...FOOD, 'pharmacy', 'clinic', 'money', 'market']);
	const FRONT_FIRST = new Set<LotCat>(['kiosk', 'eatery', 'grill', 'market', 'pharmacy', 'salon', 'barber', 'tailor', 'phone', 'money', 'bank', 'bar', 'carLot', 'gym', 'laundry', 'clinic']);
	for (const c of CITIES) {
		const reg = byCity.get(c)!;
		const rows = reg.lots.map((r) => ({ id: r[0], x: r[1] / 6, z: r[2] / 6, model: reg.models[r[7]], pool: kitOf(reg.models[r[7]]) as Pool, cat: reg.cats[r[8]] as LotCat, flags: r[9], district: reg.districts[r[10]] }));
		const pools = { suburban: 0, commercial: 0, tall: 0 } as Record<Pool, number>;
		for (const r of rows) pools[r.pool]++;
		const want = cityQuotas(c, pools);
		const nearMarket = rows.filter((r) => r.pool === 'commercial' && r.flags & FLAG.market).length;
		const moved = Math.max(0, (want.get('market') ?? 0) - nearMarket);
		if (moved) {
			want.set('market', (want.get('market') ?? 0) - moved);
			want.set('kiosk', (want.get('kiosk') ?? 0) + moved);
		}
		const off: string[] = [];
		const line: string[] = [];
		for (const cat of LOT_CAT_KEYS) {
			const got = rows.filter((r) => r.cat === cat).length;
			const w = want.get(cat) ?? 0;
			if (got || w) line.push(`${cat} ${got}${got !== w ? `/${w}` : ''}`);
			if (Math.abs(got - w) > 1) off.push(`${cat} ${got} (want ${w})`);
		}
		info(`${c} (pools s${pools.suburban} c${pools.commercial} t${pools.tall}${moved ? `; ${moved} market → kiosk` : ''}): ${line.join(', ')}`);
		ok(!off.length, `${c}: every category within ±1 of its scaled quota${off.length ? `: ${off.join(', ')}` : ''}`);
		ok(rows.every((r) => LOT_CATS[r.cat].kits.includes(r.pool)), `${c}: every lot's category fits its kit (§2.2)`);
		// spread (§2.4.6)
		const close: string[] = [];
		for (const [cat, d] of Object.entries(SPREAD) as [LotCat, number][]) {
			const same = rows.filter((r) => r.cat === cat);
			for (let i = 0; i < same.length; i++) for (let j = i + 1; j < same.length; j++) if (Math.hypot(same[i].x - same[j].x, same[i].z - same[j].z) < d - 0.01) close.push(`${cat} ${same[i].id}/${same[j].id}`);
		}
		ok(!close.length, `${c}: no two pharmacies, banks, clinics, laundries, gyms, car lots or mosques within 2.5 units, churches within 1.5${close.length ? `: ${close.join(', ')}` : ''}`);
		// market stalls only beside a market venue (§2.4.2)
		ok(rows.filter((r) => r.cat === 'market').every((r) => r.flags & FLAG.market), `${c}: every market lot is beside a market venue (flag 4)`);
		// the high-rise core (§2.4.3): no tower in the core while an office tower or tall bank stands outside it
		const tallIn = (cats: LotCat[], core: boolean) => rows.filter((r) => r.pool === 'tall' && cats.includes(r.cat) && !!(r.flags & FLAG.core) === core).length;
		ok(!(tallIn(['tower'], true) && tallIn(['officeTower', 'bank'], false)), `${c}: office towers and the bank tower take the core first (core towers ${tallIn(['tower'], true)}, office towers outside ${tallIn(['officeTower', 'bank'], false)})`);
		ok(rows.filter((r) => r.flags & FLAG.hq).length === (rows.some((r) => r.cat === 'bank' && r.pool === 'tall') ? 1 : 0) && rows.filter((r) => r.flags & FLAG.hq).every((r) => r.cat === 'bank'), `${c}: one head-office bank tower when the city has a tall bank (flag 8)`);
		// houses in wealthy districts (Nigeria, §2.4.4): no compound in a wealthy district while a house stands outside one
		if (isNgCity(c)) {
			const compW = rows.filter((r) => r.cat === 'compound' && r.flags & FLAG.wealthy).length, houseOut = rows.filter((r) => r.cat === 'house' && !(r.flags & FLAG.wealthy)).length;
			ok(!(compW && houseOut), `${c}: houses take the wealthy districts first (compounds there ${compW}, houses elsewhere ${houseOut})`);
		}
		// worship on the venues' models (§2.4.5)
		const worship = (cat: LotCat, end: string) => !(rows.some((r) => r.cat === cat && r.pool === 'suburban' && !r.model.endsWith(end)) && rows.some((r) => (r.cat === 'house' || r.cat === 'compound') && r.model.endsWith(end)));
		ok(worship('church', 'type-f.glb') && worship('mosque', 'type-k.glb'), `${c}: suburban churches on type-f, mosques on type-k, while those models are free`);
		// commerce faces the road first (§2.4.1)
		// (market stalls go by the market venue, not the road; a district's own food, chemist or POS goes where the district has room)
		const swap = rows.filter((r) => r.pool === 'commercial' && FRONT_FIRST.has(r.cat) && r.cat !== 'market' && !SPREAD[r.cat] && !(r.flags & FLAG.front) && rows.some((f) => f.cat === 'flats' && f.flags & FLAG.front && f.district === r.district));
		ok(!swap.length, `${c}: shops face the road before flats do (a shop behind where its district has flats on the road: ${swap.map((r) => `${r.id} ${r.cat} ${r.district}`).join(', ') || 'none'})`);
		// districts of 8 or more lots (§2.4.7)
		const counts = new Map<string, number>();
		for (const r of rows) counts.set(r.district, (counts.get(r.district) ?? 0) + 1);
		const miss: string[] = [];
		for (const [d, n] of counts) {
			if (n < 8) continue;
			const inD = rows.filter((r) => r.district === d);
			const has = (cats: LotCat[]) => inD.some((r) => cats.includes(r.cat));
			const full = inD.filter((r) => r.pool === 'commercial').every((r) => ESSENTIAL.has(r.cat));
			const need = [...(has(FOOD) ? [] : ['food']), ...(has(['pharmacy', 'clinic']) ? [] : ['pharmacy or clinic']), ...(!isNgCity(c) || has(['money']) ? [] : ['money'])];
			if (need.length && !full) miss.push(`${d}: no ${need.join(', ')}`);
			else if (need.length) info(`${c} ${d} (${n} lots, ${inD.filter((r) => r.pool === 'commercial').length} commercial, all essentials): no ${need.join(', ')} (deviation logged)`);
		}
		ok(!miss.length, `${c}: every district of 8+ lots has food, a pharmacy or clinic${isNgCity(c) ? ' and a money lot' : ''}${miss.length ? `: ${miss.join('; ')}` : ''}`);
	}
}

// ---------------------------------------------------------------- §12.1.4 offers
section('4. offers');
{
	/** keys named after a brand or another place: never at a lot (§3.2) */
	const BANNED_KEYS: Partial<Record<City, string[]>> = {
		lagos: ['chicken', 'liveshow', 'underBridge', 'stadium', 'golf', 'boat', 'canopy', 'concert', 'club', 'cinema', 'onair', 'campus', 'planes', 'hubtalk', 'beach', 'olosho', 'sugarBrunch', 'hookup', 'vigil', 'owambe'],
		abuja: ['chicken', 'brunch', 'pool', 'jumuah', 'jabi', 'park', 'cinema', 'lounge', 'stadium', 'zuma', 'onair', 'campus'],
		ph: ['chicken', 'fisherman', 'pleasure', 'ferry', 'cinema', 'club', 'stadium', 'campus', 'hubtalk'],
		london: ['mealdeal', 'chicken', 'nando', 'jumuah', 'owambe', 'club'],
		toronto: ['timmies', 'jumuah', 'owambe', 'club'],
		houston: ['whataburger', 'jumuah', 'owambe', 'club', 'brunch']
	};
	const ITEM_BRAND = /\b(iPhone|MacBook|Pioneer|Oyster|Presto|Peak|Computer Village)\b/i;
	const BRAND = /\b(Chicken Republic|Tesco|Morley'?s|Nando'?s|Tim Hortons|Whataburger|Transcorp|Shrine|Jabi|Millennium|Maitama|Bonny|Liberation|UPTH|PureGym|GoodLife|24 Hour Fitness|National Stadium|Zuma)\b/i;
	const issues: string[] = [];
	for (const c of CITIES) {
		const venues = new Set(PLACES[c].map((p) => p.id));
		const offered = { eat: new Set<string>(), leisure: new Set<string>() };
		for (const l of lotsOf(c)) {
			const o = lotOffer(l);
			const miss = missingKeys(l);
			if (miss.length) issues.push(`${l.id} ${l.cat}: ${miss.join(', ')}`);
			const res = !!LOT_CATS[l.cat].residential;
			if (res === offersSomething(o)) issues.push(`${l.id} ${l.cat}: ${res ? 'a home offers things' : 'offers nothing besides its keeper'}`);
			for (const w of o.widgets) if (!WIDGETS_AT_LOTS.includes(w)) issues.push(`${l.id}: widget ${w} is not a lot widget`);
			for (const s of o.services) if (servicePrice(s, CUR[c]) === null) issues.push(`${l.id}: ${s} has no ${CUR[c]} price`);
			// the engine's own place checks: a buy needs a shop venue in the city, a crime one of its venues
			for (const k of o.buy) if (!ITEMS[k].shop.some((s) => venues.has(s))) issues.push(`${l.id}: ${k} has no shop venue in ${c} (the engine would refuse it)`);
			for (const k of o.crimes) if (!CRIMES[k].places.some((s) => venues.has(s))) issues.push(`${l.id}: ${k} has no venue in ${c} (the engine would refuse it)`);
			// the job board lists rows, and never a lot as a workplace
			if (o.jobs.length) {
				const rows = jobsFor(c, o.jobs, isNgCity(c) ? 'ng' : 'abroad');
				if (!rows.length) issues.push(`${l.id} ${l.cat}: a job board with no jobs (${o.jobs.join(', ')})`);
				for (const r of rows) if (r.place !== 'home' && !venues.has(r.place)) issues.push(`${l.id}: job ${r.key} at ${r.place}, not a venue`);
			}
			o.eat.forEach((k) => offered.eat.add(k));
			o.leisure.forEach((k) => offered.leisure.add(k));
			// gate: the items a lot sells name no brand and no other place either (phone, laptop, decks, pass)
			for (const k of o.buy) if (BRAND.test(ITEMS[k].name) || BRAND.test(ITEMS[k].blurb) || ITEM_BRAND.test(ITEMS[k].name) || ITEM_BRAND.test(ITEMS[k].blurb)) issues.push(`${l.id}: item ${k} (${ITEMS[k].name}) names a brand or a place`);
			if (c === 'houston' && o.eat.includes('suya') && l.district !== 'Alief') issues.push(`${l.id}: "Suya spot in Alief" outside Alief`);
		}
		const banned = BANNED_KEYS[c] ?? [];
		for (const k of offered.eat) {
			if (banned.includes(k) || BRAND.test(ABROAD_FOOD[c][k].name) || (BRAND.test(ABROAD_FOOD[c][k].blurb ?? '') && !(c === 'houston' && k === 'suya'))) issues.push(`${c}: food ${k} (${ABROAD_FOOD[c][k].name}) is a brand or names a place`);
		}
		for (const k of offered.leisure) {
			const l = ABROAD_LEISURE[c][k];
			if (banned.includes(k) || BRAND.test(l.name) || BRAND.test(l.blurb)) issues.push(`${c}: leisure ${k} (${l.name}) is a brand or names a place`);
		}
		info(`${c}: food at lots ${[...offered.eat].join(', ')}; leisure ${[...offered.leisure].join(', ')}`);
	}
	ok(!issues.length, `every offered key exists in its city, proxies are venues, homes offer nothing and every other lot something, no brand keys, job boards list venues${issues.length ? `:\n       ${issues.slice(0, 20).join('\n       ')}` : ''}`);
	// work never moves to a lot (§5.5 income)
	const lotWork: string[] = [];
	for (const c of CITIES) {
		const p = player(c);
		const keys = isNgCity(c) ? Object.keys(NG_JOBS).filter((k) => NG_JOBS[k].city === c) : Object.keys(ABROAD_JOBS[c]);
		for (const k of keys) {
			const need = needsAt({ ...p, job: isNgCity(c) ? k : null }, { type: 'work', job: k }) ?? [];
			if (need.some((id) => isLotId(id))) lotWork.push(`${c}.${k}`);
		}
	}
	ok(!lotWork.length, `no shift runs at a lot: every job keeps its place${lotWork.length ? ` (${lotWork.join(', ')})` : ''}`);
	ok(needsAt(player('lagos'), { type: 'hunt', place: lotsOf('lagos')[0].id }) === null && JSON.stringify(needsAt(player('lagos'), { type: 'hunt', place: 'buka' })) === '["buka"]', 'the hunt stays at the venues (a lot id is nowhere to hunt)');
}

// ---------------------------------------------------------------- §12.1.5 value
section('5. value caps (§3.6, §3.7) and the shared cooldown');
{
	const naira = (minor: number, cur: Currency) => (cur === 'NGN' ? minor / 100 : (minor / 100) * FX_BASE[cur as 'GBP' | 'CAD' | 'USD']);
	const ck = ABROAD_LEISURE.lagos.checkup, fc = ABROAD_LEISURE.lagos.freshcut;
	const energyCap = ck.energy / naira(ck.price, 'NGN'), vibesCap = fc.vibes / naira(fc.price, 'NGN');
	info(`caps: check-up ${(energyCap * 10_000).toFixed(1)}⚡ per ₦10,000, fresh cut ${(vibesCap * 10_000).toFixed(1)}✨ per ₦10,000`);
	for (const [use, s] of Object.entries(LOT_SERVICES) as [LotServiceKey, (typeof LOT_SERVICES)[LotServiceKey]][]) {
		for (const [cur, price] of Object.entries(s.price) as [Currency, number][]) {
			const city = (Object.keys(CUR) as City[]).find((c) => CUR[c] === cur)!;
			const fx = serviceFx(use, city);
			const n = naira(price, cur);
			ok((fx.energy ?? 0) / n <= energyCap + 1e-12 && (fx.vibes ?? 0) / n <= vibesCap + 1e-12, `${use} in ${cur}: ${(((fx.energy ?? 0) / n) * 10_000).toFixed(2)}⚡ and ${(((fx.vibes ?? 0) / n) * 10_000).toFixed(2)}✨ per ₦10,000 at FX_BASE, under the caps`);
		}
	}
	ok(LOT_SERVICES.meds.cooldownKey === 'checkup' && LOT_SERVICES.gp.cooldownKey === 'checkup' && Object.values(ABROAD_LEISURE).every((m) => !m.checkup || m.checkup.cooldownMs === 24 * HOUR), 'meds, the GP and the check-up share one 24 h key: one paid energy top-up a day');
	ok(LOT_SERVICES.groom.cooldownKey === 'groom' && LOT_SERVICES.wash.cooldownKey === 'wash' && LOT_SERVICES.wash.cooldownMs === 12 * HOUR && LOT.maxPerDay === 6, 'groom 24 h, wash 12 h, 6 lot services a Lagos day');
	ok(!servicePrice('gp', 'NGN') && LOT_CATS.pharmacy.offer.lagos.services.join() === 'meds' && !LOT_CATS.clinic.offer.lagos.services.length && LOT_CATS.clinic.offer.london.services.join() === 'gp', 'no GP in Nigeria (the check-up is the clinic there); a pharmacy is never a second check-up');
	// §3.7: the new food keys are at or below the city's best existing value
	for (const c of ['london', 'toronto', 'houston'] as City[]) {
		const all = Object.entries(ABROAD_FOOD[c]).filter(([k]) => k !== 'cook');
		const old = all.filter(([, f]) => f.places.length);
		const best = { belle: Math.max(...old.map(([, f]) => f.belle / (f.price / 100))), vibes: Math.max(...old.map(([, f]) => f.vibes / (f.price / 100))) };
		for (const [k, f] of all.filter(([, f]) => !f.places.length)) {
			const b = f.belle / (f.price / 100), v = f.vibes / (f.price / 100);
			ok(b <= best.belle + 1e-9 && v <= best.vibes + 1e-9, `${c} ${k} (${f.name}): ${b.toFixed(2)} belle and ${v.toFixed(2)} vibes a unit, at or under the best today (${best.belle.toFixed(2)}, ${best.vibes.toFixed(2)})`);
			ok(lotsWith(c, 'eat', k).length > 0, `${c} ${k} is sold at ${lotsWith(c, 'eat', k).length} lots`);
		}
	}
	ok((['lagos', 'abuja', 'ph'] as City[]).every((c) => Object.entries(ABROAD_FOOD[c]).every(([, f]) => f.places.length)), 'no new Nigerian food keys (Nigeria reuses its own)');
}

// ---------------------------------------------------------------- §12.1.6 names
section('6. names, signs, keepers');
{
	// case-sensitive: brands are proper nouns ("Boots" the chain, not "snowy boots")
	const BANNED = /\b(Shoprite|Mr ?Biggs|Chicken Republic|GTBank|GTCO|Guaranty|Tesco|Tim Hortons|Walgreens|NHS|Boots|Shoppers|Barclays|RCCG|Redeemed|MFM|Mountain of Fire|Ansar|Winners|Living Faith|Deeper Life|Christ Embassy|Zenith|Access Bank|First ?Bank|UBA|Ecobank|Sterling|Wema|Fidelity|Union Bank|Stanbic|Polaris|Keystone|Unity Bank|Jaiz|HSBC|Lloyds|NatWest|Santander|Halifax|Nationwide|Monzo|RBC|TD|Scotiabank|BMO|CIBC|Chase|Wells Fargo|Bank of America|Citi|Capital One|Maple Trust|Lake ?Shore Savings|Federal Savings|Lagoon Home|Capital Trust|Garden City Bank|Superdrug|Rexall|CVS|H-E-B|HEB|Kroger|Walmart|Sainsbury|Asda|Morrisons|Aldi|Lidl|Morley|Nando|KFC|McDonald'?s|Burger King|Domino'?s|Popeyes|Whataburger|Church'?s Chicken|Taco Bell|Starbucks|Costa Coffee|Greggs|PureGym|GoodLife|24 Hour Fitness|Planet Fitness|Western Union|MoneyGram|WorldRemit|Lemfi|Opay|Moniepoint|Palmpay|Bet9ja|SportyBet|Indomie|Maggi|Peak Milk|Lucozade|Panadol|Oyster|Presto|OHIP|Interac|National Mosque|Christian Centre|Central Mosque|Masjid Al-Mizan|Grand Unity|One Body|Living Waters Church|Eko Hotel|Quilox|Costa|Brampton Library|Lewisham Library|East Ham Library|Woolwich Library|Greenwich Islamic Centre|Etobicoke Walk-in Clinic|North York Pharmacy|Brampton Walk-in Clinic|Al-Furqan)\b/;
	const second = JSON.parse(execFileSync(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), '--names'], { encoding: 'utf8', maxBuffer: 1 << 24 })) as Record<string, string>;
	const first = allNames();
	ok(JSON.stringify(first) === JSON.stringify(second), `names, signs and keepers are the same in two runs (${Object.keys(first).length} lots)`);
	for (const c of CITIES) {
		const names = lotsOf(c).filter((l) => !LOT_CATS[l.cat].residential).map((l) => lotName(l));
		const dup = names.filter((n, i) => names.indexOf(n) !== i);
		ok(!dup.length, `${c}: ${names.length} shop names, unique${dup.length ? ` (twice: ${dup.join(', ')})` : ''}`);
		const long = lotsOf(c).map((l) => lotName(l)).filter((n) => n.length > 28);
		ok(!long.length, `${c}: every name at most 28 characters${long.length ? ` (${long.join(', ')})` : ''}`);
		const venueNames = new Set(PLACES[c].map((p) => p.name.toLowerCase()));
		const bad = lotsOf(c).map((l) => lotName(l)).filter((n) => BANNED.test(n) || venueNames.has(n.toLowerCase()) || /\b[0-9a-z]{5}$/.test(n) && /\d/.test(n.slice(-5)));
		ok(!bad.length, `${c}: no name on the banned list, none a venue's name, no id fallbacks${bad.length ? ` (${bad.join(', ')})` : ''}`);
		const lines = new Set<string>();
		for (const l of lotsOf(c)) for (const s of lotLines(l)) lines.add(s);
		const badLines = [...lines].filter((s) => BANNED.test(s) || s.length > 90);
		ok(!badLines.length, `${c}: ${lines.size} keeper lines, none naming a brand, team or body, none over 90 characters${badLines.length ? ` (${badLines.join(' | ')})` : ''}`);
		// a line that belongs to one city never reaches another (gate: "Bag is 10p" in Toronto, "Winter tyres" in Houston)
		const ELSEWHERE: Partial<Record<City, RegExp>> = {
			london: /health card|toque|\btires\b|Texas|Katy|kolache|sweet tea/i,
			toronto: /\b\d+p\b|£|pence|football|\btyres\b|paracetamol|travelcard|meal deal|Texas|Katy|kolache|sweet tea/i,
			houston: /\b\d+p\b|£|pence|football|\btyres\b|paracetamol|travelcard|meal deal|health card|toque/i
		};
		const astray = [...lines].filter((s) => ELSEWHERE[c]?.test(s));
		ok(!astray.length, `${c}: no keeper line from another city${astray.length ? ` (${astray.join(' | ')})` : ''}`);
		const pools = new Map<LotCat, number>();
		for (const l of lotsOf(c)) if (!LOT_CATS[l.cat].residential) pools.set(l.cat, lotLines(l).length);
		const thin = [...pools].filter(([, n]) => n < 6);
		ok(!thin.length, `${c}: at least 6 lines per category${thin.length ? ` (${thin.map(([k, n]) => `${k} ${n}`).join(', ')})` : ''}`);
		const k = lotsOf(c).filter((l) => !LOT_CATS[l.cat].residential).map((l) => lotKeeper(l, T0)!);
		ok(k.every((x) => !!x && !!x.name && !!x.role && !!x.look && !!x.line && !BANNED.test(x.tag)), `${c}: every shop has a keeper with a name, role, look and today's line`);
		ok(lotsOf(c).filter((l) => l.cat === 'mosque').every((l) => lotKeeper(l, T0)!.look!.body !== 'f'), `${c}: every mosque keeper is an imam (a man)`);
	}
	const l0 = lotsOf('lagos').find((l) => l.cat === 'pharmacy')!;
	ok(lotKeeper(l0, T0)!.line !== '' && lotKeeper(l0, T0 + HOUR)!.line === lotKeeper(l0, T0)!.line, 'a keeper says the same line all day (it changes with the Lagos day)');
	info(`sample: ${CITIES.map((c) => lotsOf(c).filter((l) => !LOT_CATS[l.cat].residential).slice(0, 4).map((l) => `${lotName(l)} (${lotKeeper(l, T0)!.tag}, ${lotKeeper(l, T0)!.role})`).join('; ')).join(' / ')}`);
}

// ---------------------------------------------------------------- §12.1.7 needsAt with hours
section('7. needsAt: every offered action, open and closed');
{
	const bad: string[] = [];
	let checks = 0;
	for (const c of CITIES) {
		const p = player(c);
		for (const l of lotsOf(c)) {
			const o = lotOffer(l);
			const acts: Action[] = [
				...o.eat.map((key) => ({ type: 'eat', key }) as Action),
				...o.leisure.map((key) => ({ type: 'leisure', key }) as Action),
				...o.buy.map((key) => ({ type: 'buy', key }) as Action),
				...o.crimes.map((key) => ({ type: 'steal', key }) as Action),
				...o.services.map((use) => ({ type: 'lotUse', lot: l.id, use }) as Action),
				...(o.widgets.includes('bank') ? [{ type: 'buyLand', count: 1 } as Action, { type: 'sellLand', count: 1 } as Action] : []),
				...(o.widgets.includes('study') ? [{ type: 'study' } as Action, { type: 'sitTest' } as Action] : [])
			];
			const { open, closed } = openClosed(l);
			for (const a of acts) {
				checks++;
				const any = needsAt(p, a) ?? [];
				if (!any.includes(l.id)) bad.push(`${l.id} ${a.type} not listed without a time`);
				if (open !== null && !(needsAt(p, a, open) ?? []).includes(l.id)) bad.push(`${l.id} ${a.type} not listed when open`);
				if (closed !== null && (needsAt(p, a, closed) ?? []).includes(l.id)) bad.push(`${l.id} ${a.type} listed when closed (${lotOpensText(l, closed)})`);
			}
		}
	}
	ok(!bad.length, `${checks} lot × action pairs: listed when open, left out when closed${bad.length ? `: ${bad.slice(0, 10).join('; ')}` : ''}`);
	// closed everywhere: [] (the engine says when it opens), never null (that would make it a phone thing)
	const sat = Date.UTC(2026, 9, 10, 11);
	const ph = player('ph');
	ok(JSON.stringify(needsAt(ph, { type: 'sitTest' }, sat)) === '["phHub"]', 'PH on a Saturday: the IELTS only at the tech hub (the tutorial colleges are shut)');
	const hospital = (now: number) => needsAt(player('lagos'), { type: 'leisure', key: 'checkup' }, now) ?? [];
	ok(hospital(Date.UTC(2026, 9, 7, 2))[0] === 'hospital' && hospital(Date.UTC(2026, 9, 7, 2)).length === 1 && hospital(T0).length > 1, 'a check-up at 03:00 Lagos only at the hospital; at noon also at the clinic lots');
}

// ---------------------------------------------------------------- §12.1.8 the engine at lots
section('8. engine: fares, lotUse, go-and-do with a target, rollback, retired lots');
{
	const rad = (d: number) => (d * Math.PI) / 180;
	const hav = (a: Lot, b: Lot) => {
		const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
		return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
	};
	for (const c of CITIES) {
		const ls = lotsOf(c);
		const a = ls[3], b = ls[ls.length - 5];
		const km = roadKm(c, a.id, b.id);
		ok(km === Math.max(TRANSPORT.minKm, Math.round(hav(a, b) * TRANSPORT.roadFactor * 10) / 10), `${c}: road km between two lots from the registry's lat/lon (${km} km)`);
		const p = player(c, { at: a.id });
		const mode = modesFor(p).find((m) => m !== 'walk' && m !== 'car' && quoteMode(p, m, km, T0).ok && quoteMode(p, m, km, T0).fare > 0) ?? 'walk';
		const q = quoteMode(p, mode, km, T0);
		const cash0 = p.cash;
		act(p, { type: 'go', to: b.id, mode }, ctx(T0));
		ok(p.at === b.id && cash0 - p.cash === q.fare, `${c}: go to a lot by ${mode} charges the quoted ${q.fare} (${q.cur}) and stands you at it`);
	}
	// lotUse
	const lagos = lotsOf('lagos');
	const pharm = lagos.filter((l) => l.cat === 'pharmacy').sort((x, y) => (x.id < y.id ? -1 : 1))[0];
	const barber = lagos.find((l) => l.cat === 'barber')!;
	const clinicLot = lagos.find((l) => l.cat === 'clinic')!;
	const at = (l: Lot, patch: Partial<PlayerState> = {}) => player('lagos', { at: l.id, ...patch });
	const meds: Action = { type: 'lotUse', lot: pharm.id, use: 'meds' };
	{
		const p = at(pharm, { energy: 40, vibes: 50 });
		const c0 = p.cash;
		const r = refused(() => act(p, meds, ctx()));
		ok(r === null && c0 - p.cash === LOT_SERVICES.meds.price.NGN && p.energy === 48 && p.vibes === 52 && p.cooldowns.checkup === T0 + DAY && p.cooldowns.lotUses === 1 && p.cooldowns.lotDay === lagosDay(T0), `meds at ${lotName(pharm)}: −₦3,500, +8⚡ +2✨, the check-up key set (${r ?? 'ran'})`);
		ok(/^Not yet\. Try again in \d+ min\.$/.test(refused(() => act(p, meds, ctx(T0 + 60_000))) ?? ''), 'meds twice (a replay): "Not yet. Try again in … min."');
		const p2 = at(clinicLot, { cooldowns: { ...p.cooldowns } });
		ok(/^Not yet/.test(refused(() => act(p2, { type: 'leisure', key: 'checkup' }, ctx(T0 + 60_000))) ?? ''), 'after meds, the check-up waits too (one key)');
		const p3 = at(clinicLot);
		act(p3, { type: 'leisure', key: 'checkup' }, ctx());
		p3.at = pharm.id;
		ok(/^Not yet/.test(refused(() => act(p3, meds, ctx(T0 + 60_000))) ?? ''), 'after a check-up, the pharmacy waits (never a second top-up a day)');
	}
	const closedAt = openClosed(pharm).closed!;
	ok(refused(() => act(at(pharm), meds, ctx(closedAt))) === `Closed. ${lotOpensText(pharm, closedAt)}.` && /^Opens (\w{3} )?\d\d:00$/.test(lotOpensText(pharm, closedAt)), `meds at a closed pharmacy: "Closed. ${lotOpensText(pharm, closedAt)}."`);
	ok(/detained/.test(refused(() => act(at(pharm, { detainedUntil: T0 + HOUR }), meds, ctx())) ?? ''), 'meds from a cell: refused');
	const londonPh = lotsOf('london').find((l) => l.cat === 'pharmacy')!;
	ok(/You are in Lagos till/.test(refused(() => act(player('london', { at: londonPh.id, vacationUntil: T0 + DAY }), { type: 'lotUse', lot: londonPh.id, use: 'meds' }, ctx())) ?? ''), 'meds in London while on the December holiday: refused');
	ok(/This life is finished/.test(refused(() => act(at(pharm, { phase: 'done' }), meds, ctx())) ?? ''), 'meds after the run is done: refused');
	{
		const p = at(pharm, { cash: 3_000 * 100, savings: 10_000_000 });
		const r = refused(() => act(p, meds, ctx()));
		ok(/^You need ₦3,500 in cash/.test(r ?? '') && p.savings === 10_000_000 && p.cash === 300_000, `short cash, rich savings: refused, savings untouched (${r})`);
	}
	{
		const p = at(pharm, { insuranceUntil: T0 + DAY });
		const c0 = p.cash;
		act(p, meds, ctx());
		ok(c0 - p.cash === 350_000, 'insurance does not cover meds (it covers the check-up)');
	}
	ok(refused(() => act(at(pharm), { type: 'lotUse', lot: pharm.id, use: 'groom' }, ctx())) === 'They do not do that here.', 'a haircut at a pharmacy: "They do not do that here."');
	ok(refused(() => act(at(pharm), { type: 'lotUse', lot: lotsOf('abuja').find((l) => l.cat === 'pharmacy')!.id, use: 'meds' }, ctx())) === 'No such place in Lagos.', 'an Abuja pharmacy id from Lagos: "No such place in Lagos."');
	ok(/Tap Go\.$/.test(refused(() => act(player('lagos'), meds, ctx())) ?? ''), 'meds from home without go: "… Tap Go." (a far lot needs the trip)');
	ok(refused(() => act(at(pharm, { cooldowns: { lotDay: lagosDay(T0), lotUses: LOT.maxPerDay } }), meds, ctx())) === 'That is enough errands for today. Come back tomorrow.', `the ${LOT.maxPerDay + 1}th lot service of a Lagos day: refused`);
	{
		const p = at(pharm, { cooldowns: { lotDay: lagosDay(T0) - 1, lotUses: LOT.maxPerDay } });
		ok(refused(() => act(p, meds, ctx())) === null && p.cooldowns.lotUses === 1, 'the count starts again the next Lagos day');
	}
	{
		// a barber's haircut, a laundry's wash: the effects of §3.6
		const p = at(barber, { hygiene: 40, vibes: 50 });
		act(p, { type: 'lotUse', lot: barber.id, use: 'groom' }, ctx());
		const wash = lagos.find((l) => l.cat === 'laundry')!;
		const q = at(wash, { hygiene: 40, vibes: 50 });
		act(q, { type: 'lotUse', lot: wash.id, use: 'wash' }, ctx());
		ok(p.hygiene === 55 && p.vibes === 55 && q.hygiene === 55 && q.vibes === 51, 'groom +15 hygiene +5✨, wash +15 hygiene +1✨');
		const lp = player('london', { at: lotsOf('london').find((l) => l.cat === 'clinic')!.id, energy: 30 });
		const c0 = lp.cash;
		act(lp, { type: 'lotUse', lot: lp.at, use: 'gp' }, ctx(Date.UTC(2026, 9, 7, 10)));
		ok(c0 - lp.cash === 990 && lp.energy === 38, 'the GP in London: −£9.90, +8⚡');
	}
	// go-and-do with a chosen target (§5.4)
	{
		const p = player('lagos');
		const need = needsAt(p, { type: 'eat', key: 'bread' }, T0)!;
		const nearest = nearestOf(p, need);
		const far = need.filter((id) => id !== nearest).sort((x, y) => roadKm('lagos', 'home', y) - roadKm('lagos', 'home', x))[0];
		const out = actWithGo(p, { type: 'eat', key: 'bread' }, ctx(), 'auto', far);
		ok(out.trip?.to === far && p.at === far && far !== nearest, `go-and-do with to: bread at ${placeName('lagos', far)} (${roadKm('lagos', 'home', far)} km), not the nearest ${placeName('lagos', nearest)}`);
		const q = player('lagos');
		const out2 = actWithGo(q, { type: 'eat', key: 'bread' }, ctx(), 'auto', 'quilox');
		ok(out2.trip?.to === nearest, 'a `to` that does not sell it is ignored: the nearest seller');
	}
	{
		// gate: the lot you tapped has closed by the server's clock while others are open: say so before any trip, never
		// the nearest other seller at a fare the card did not show
		const evening = Date.UTC(2026, 9, 13, 18, 30); // 19:30 Lagos: the market stalls shut at 19:00, the kiosks are open
		const p = player('lagos');
		const mk = lotsOf('lagos').find((l) => l.cat === 'market' && lotOffer(l).eat.includes('bread') && !lotOpen(l, evening));
		const need = needsAt(p, { type: 'eat', key: 'bread' }, evening) ?? [];
		const c0 = p.cash;
		const r = mk ? refused(() => actWithGo(p, { type: 'eat', key: 'bread' }, ctx(evening), 'auto', mk.id)) : null;
		ok(!!mk && need.length > 0 && r === `${placeName('lagos', mk.id)} is closed now. ${lotOpensText(mk, evening)}.` && p.cash === c0 && p.at === 'home', `go-and-do to a lot that has closed while others are open: refused before any trip ("${r}")`);
	}
	{
		// a refusal after the trip puts everything back
		const p = player('lagos', { cooldowns: { checkup: T0 + HOUR } });
		const before = { cash: p.cash, energy: p.energy, at: p.at, hygiene: p.hygiene };
		const r = refused(() => actWithGo(p, meds, ctx(), 'auto', pharm.id));
		ok(/^Not yet/.test(r ?? '') && p.cash === before.cash && p.energy === before.energy && p.at === before.at && p.hygiene === before.hygiene, `go-and-do to a pharmacy while the key waits: refused after the trip, cash, energy and place unchanged (${r})`);
		const q = player('lagos');
		const c0 = q.cash;
		const r2 = refused(() => actWithGo(q, meds, ctx(closedAt), 'auto', pharm.id));
		ok(r2 === `Closed now. ${placeName('lagos', pharm.id)}: ${lotOpensText(pharm, closedAt)}.` && q.cash === c0 && q.at === 'home', `go-and-do to a closed pharmacy: no trip ("${r2}")`);
		const s = player('lagos');
		const c1 = s.cash;
		const out = actWithGo(s, meds, ctx(), 'auto', pharm.id);
		ok(out.trip?.to === pharm.id && s.at === pharm.id && c1 - s.cash === out.trip.fare + 350_000, `go-and-do meds: the trip (₦${out.trip!.fare / 100}) then ₦3,500`);
	}
	{
		// the hunt stays at the venues; buying at a lot is the item's own price
		const p = at(lagos.find((l) => l.cat === 'phone')!);
		const c0 = p.cash;
		act(p, { type: 'buy', key: 'laptop' }, ctx(T0, { placeIds: PLACES.lagos.map((x) => x.id) }));
		ok(c0 - p.cash === ITEMS.laptop.price && p.items.includes('laptop'), 'a laptop at a phone lot: the item, at its own price (the server ctx checks the city has a shop)');
		const h = at(pharm);
		ok(refused(() => act(h, { type: 'hunt', place: pharm.id }, ctx(T0, { placeIds: PLACES.lagos.map((x) => x.id) }))) === 'Nowhere like that in this city.', 'no hunt at a lot (§0.3.7)');
	}
	{
		// withDefaults (players.ts calls settleAt): an active lot stays, a retired one sends you home with a line
		const keep = player('lagos', { at: pharm.id });
		ok(settleAt(keep) === false && keep.at === pharm.id, 'withDefaults keeps a lot `at`');
		const gone = player('lagos', { at: 'b-zzzz0' });
		ok(settleAt(gone) === true && gone.at === 'home' && gone.cooldowns['lotGone:b-zzzz0'] === 1, 'a lot that is no longer in the registry: home');
		const lines = tick(gone, ctx(T0 + 60_000));
		ok(lines.some((l) => l.text === 'The place you were at closed down. You went home.') && !('lotGone:b-zzzz0' in gone.cooldowns), 'the next tick says "… closed down. You went home." once');
		const other = player('lagos', { at: lotsOf('abuja')[0].id });
		ok(settleAt(other) && other.at === 'home', "another city's lot: home");
		const src = fs.readFileSync(path.join(ROOT, 'src/lib/server/players.ts'), 'utf8');
		ok(/\n\tsettleAt\(s\);/.test(src.slice(src.indexOf('function withDefaults'))), 'players.ts withDefaults calls settleAt');
		const acts = fs.readFileSync(path.join(ROOT, 'src/routes/play/actions.ts'), 'utf8');
		ok(acts.includes("case 'lotUse'") && acts.includes('/^b-[0-9a-z]{5}$/') && /f\.get\('to'\)[^\n]*slice\(0, 40\)/.test(acts), '?/act parses lotUse (id by regex, use by list) and `to` (≤ 40 characters)');
	}
}

// ---------------------------------------------------------------- §12.1.9 bindHomes
section('9. homes on lots');
{
	for (const c of ['lagos', 'abuja', 'ph'] as City[]) {
		const res = lotsOf(c).filter((l) => LOT_CATS[l.cat].residential && l.area);
		const areas = [...new Set(res.map((l) => l.area!))];
		ok(areas.length > 0, `${c}: residential lots in ${areas.length} areas (${areas.join(', ')})`);
		const area = areas[0];
		const inArea = res.filter((l) => l.area === area);
		const props = [{ id: 7, area }, { id: 3, area, residence: true }];
		const others = Array.from({ length: inArea.length + 3 }, (_, i) => ({ handle: `owner${i}`, area }));
		const a = bindHomes(c, props, others);
		const b = bindHomes(c, [...props], others.map((o) => ({ ...o })));
		ok(JSON.stringify([...a]) === JSON.stringify([...b]), `${c}: bindHomes is deterministic`);
		const bound = [...a.values()];
		ok(bound.length === inArea.length && bound.every((h) => lotById(c, h.lot)?.area === area && LOT_CATS[lotById(c, h.lot)!.cat].residential), `${c} ${area}: ${inArea.length} homes bound, every one a residential lot of the area; ${others.length + 2 - inArea.length} stay on the area pin`);
		ok(bound.filter((h) => h.mine).map((h) => h.propId).join() === '3,7' && bound.find((h) => h.propId === 3)?.residence === true, `${c}: your properties take the nearest lots first (by id), the residence marked`);
		const hidden = bindHomes(c, [], others.filter((o) => o.handle !== 'owner0'));
		ok(![...hidden.values()].some((h) => h.handle === 'owner0'), `${c}: an owner who hid their house (left out by /api/houses) is never bound`);
	}
	ok(bindHomes('london', [{ id: 1, area: 'yaba' }], [{ handle: 'x', area: 'yaba' }]).size === 0, 'abroad: no homes bound this round (§16.4)');
}

console.log(`\nlot-rules: ${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
