/**
 * Cuts the lot registry (docs/CITY-ALIVE-SPEC.md §2.1, §10.4) from the layout the map draws today:
 * one frozen JSON per city, src/lib/game/lots/<city>.json, stable ids, categories by the §2.3 quotas
 * and the §2.4 placement rules. Deterministic: a rerun on the same layout writes the same bytes.
 *
 *   sh scripts/heavy.sh caL-lots npx tsx scripts/lots/build.ts [--check] [city ...]
 *
 * --check: build and report, write nothing. Exits 1 when a category misses its scaled quota by more than 1,
 * or a placement rule cannot be met. The pure helpers (pools, quotas, flags) are exported for scripts/lot-rules.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodeCity, SLAB_MAP, unproject, type CityRaw } from '../../src/lib/game/geo/index.ts';
import { CITY_TRANSFORMS } from '../../src/lib/game/geo/cities.ts';
import { cityMap, type CityMap } from '../../src/lib/game/map.ts';
import { buildLayout, partPos, type Filler, type Layout } from '../../src/lib/game/city3d.ts';
import { AREAS } from '../../src/lib/game/property.ts';
import { hash32 } from '../../src/lib/game/money.ts';
import { isNgCity, type City } from '../../src/lib/game/types.ts';
import type { LotCat } from '../../src/lib/game/lotTypes.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const LOTS_DIR = path.join(ROOT, 'src/lib/game/lots');
export const CITIES: readonly City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
export type Pool = 'suburban' | 'commercial' | 'tall';
export const POOLS: readonly Pool[] = ['suburban', 'commercial', 'tall'];

// ---------------------------------------------------------------- tables (§1.1, §2.3, §2.4)

/** the filler pools the quotas of §2.3 were written for (§1.1, at f7e5bd9) */
export const SPEC_POOLS: Record<City, Record<Pool, number>> = {
	lagos: { suburban: 39, commercial: 69, tall: 10 },
	abuja: { suburban: 28, commercial: 80, tall: 10 },
	ph: { suburban: 42, commercial: 71, tall: 5 },
	london: { suburban: 31, commercial: 81, tall: 6 },
	toronto: { suburban: 13, commercial: 90, tall: 15 },
	houston: { suburban: 24, commercial: 85, tall: 9 }
};
/** §2.3, column order lagos, abuja, ph, london, toronto, houston */
const Q: Record<LotCat, [number, number, number, number, number, number]> = {
	house: [15, 12, 16, 18, 9, 16],
	compound: [18, 8, 18, 8, 2, 2],
	flats: [3, 7, 4, 16, 14, 14],
	tower: [2, 2, 0, 3, 8, 3],
	kiosk: [7, 7, 7, 6, 7, 6],
	eatery: [7, 6, 6, 8, 10, 10],
	grill: [3, 5, 5, 0, 2, 3],
	market: [4, 4, 3, 3, 3, 3],
	pharmacy: [4, 4, 4, 4, 4, 4],
	salon: [3, 3, 3, 3, 3, 3],
	barber: [3, 3, 3, 5, 4, 3],
	tailor: [3, 4, 3, 2, 2, 2],
	phone: [3, 3, 3, 0, 0, 0],
	money: [6, 6, 6, 5, 5, 4],
	bank: [4, 4, 3, 2, 4, 3],
	bar: [3, 1, 4, 6, 5, 5],
	carLot: [1, 2, 1, 1, 2, 5],
	gym: [1, 2, 1, 2, 3, 3],
	laundry: [1, 2, 1, 3, 3, 3],
	clinic: [2, 3, 2, 3, 3, 3],
	school: [3, 4, 3, 4, 2, 3],
	church: [7, 5, 11, 7, 7, 8],
	mosque: [4, 8, 1, 2, 1, 1],
	office: [4, 6, 6, 4, 8, 5],
	officeTower: [5, 7, 4, 3, 7, 6],
	hotel: [2, 0, 0, 0, 0, 0]
};
export const CAT_ORDER = Object.keys(Q) as LotCat[];
export const QUOTA = (city: City, cat: LotCat) => Q[cat][CITIES.indexOf(city)];
const ONLY: Record<Pool, LotCat[]> = {
	suburban: ['house', 'compound'],
	tall: ['tower', 'officeTower', 'hotel'],
	commercial: ['flats', 'kiosk', 'eatery', 'grill', 'market', 'pharmacy', 'salon', 'barber', 'tailor', 'phone', 'money', 'bar', 'carLot', 'gym', 'laundry', 'clinic', 'office']
};
/** categories that may stand in more than one kit: §2.2 "Kit" */
const SHARED_SUBURBAN: LotCat[] = ['church', 'mosque', 'school'];
const SHARED_TALL: LotCat[] = ['bank'];
/** mirrors city3d.ts CORE (the high-rise cores; that table is not exported) */
export const CORE_KEYS: Record<City, string[]> = {
	lagos: ['marina', 'ekoHotel', 'quilox', 'balogun'],
	abuja: ['cbd', 'transcorp', 'secretariat'],
	ph: ['phGra', 'phMall'],
	london: ['canary', 'shoreditch', 'oxford'],
	toronto: ['bay', 'downtown', 'eaton', 'ttc'],
	houston: ['downtown', 'midtown', 'medcenter', 'galleria']
};
export const CORE_R = 6;
/** §2.4.2: market stalls only beside a market venue (abroad: the diaspora strip) */
export const MARKET_VENUES: Record<City, string[]> = { lagos: ['balogun', 'computerVillage'], abuja: ['wuse'], ph: ['creekRoad'], london: ['peckham'], toronto: ['brampton'], houston: ['alief'] };
/**
 * Deviation from §2.4.2 ("within 3 units"): a venue keeps 2.2 units clear around its pin (city3d's filler pass), so no
 * block stands within 3 units of a market venue's centre in Lagos, PH or London today. "Beside" is measured as 3.8 units
 * from that clear ring: 6 units from the pin (logged in .qa/ca/orchestrator/requests.md).
 */
export const MARKET_R = 6;
/** §2.4.4 wealthy districts (flag 16) */
export const WEALTHY = new Set(['Ikoyi', 'Victoria Island', 'Lekki', 'Maitama', 'Asokoro', 'GRA', 'Old GRA']);
/** §2.4.6 spread (world units) */
export const SPREAD: Partial<Record<LotCat, number>> = { pharmacy: 2.5, bank: 2.5, clinic: 2.5, laundry: 2.5, gym: 2.5, carLot: 2.5, mosque: 2.5, church: 1.5 };
/** §2.4.1: these go to lots that face a road first */
const FRONT_FIRST = new Set<LotCat>(['kiosk', 'eatery', 'grill', 'market', 'pharmacy', 'salon', 'barber', 'tailor', 'phone', 'money', 'bank', 'bar', 'carLot', 'gym', 'laundry', 'clinic']);
const FOOD: LotCat[] = ['eatery', 'kiosk', 'grill'];
export const FLAG = { front: 1, core: 2, market: 4, hq: 8, wealthy: 16 } as const;
export const AREA_R = 6;

export const kitOf = (model: string): Pool => (model.includes('skyscraper') ? 'tall' : model.startsWith('suburban') ? 'suburban' : 'commercial');

/** largest remainder: integers summing to `total`, proportional to `w` (ties to the earlier key) */
export function largestRemainder<K extends string>(w: [K, number][], total: number): Map<K, number> {
	const sum = w.reduce((a, [, x]) => a + x, 0);
	const out = new Map<K, number>();
	if (sum <= 0 || total <= 0) {
		for (const [k] of w) out.set(k, 0);
		return out;
	}
	const raw = w.map(([k, x], i) => ({ k, i, q: (x * total) / sum }));
	let left = total;
	for (const r of raw) {
		const f = Math.floor(r.q + 1e-9);
		out.set(r.k, f);
		left -= f;
	}
	const order = [...raw].sort((a, b) => b.q - Math.floor(b.q + 1e-9) - (a.q - Math.floor(a.q + 1e-9)) || a.i - b.i);
	for (let i = 0; i < left; i++) out.set(order[i % order.length].k, (out.get(order[i % order.length].k) ?? 0) + 1);
	return out;
}

/** each pool's quotas at the spec's pool sizes (§2.3 Lagos worked example), then scaled to `pools` by largest remainder */
export function poolQuotas(city: City, pools: Record<Pool, number>): Record<Pool, Map<LotCat, number>> {
	const spec = SPEC_POOLS[city];
	const q = (c: LotCat) => QUOTA(city, c);
	const tallFixed = ONLY.tall.reduce((a, c) => a + q(c), 0);
	const bankTall = Math.max(0, Math.min(q('bank'), spec.tall - tallFixed));
	const subFree = spec.suburban - ONLY.suburban.reduce((a, c) => a + q(c), 0);
	const subShared = largestRemainder(SHARED_SUBURBAN.map((c) => [c, q(c)] as [LotCat, number]), Math.max(0, Math.min(subFree, SHARED_SUBURBAN.reduce((a, c) => a + q(c), 0))));
	const at: Record<Pool, [LotCat, number][]> = {
		tall: [...ONLY.tall.map((c) => [c, q(c)] as [LotCat, number]), ['bank', bankTall]],
		suburban: [...ONLY.suburban.map((c) => [c, q(c)] as [LotCat, number]), ...SHARED_SUBURBAN.map((c) => [c, subShared.get(c) ?? 0] as [LotCat, number])],
		commercial: [
			...ONLY.commercial.map((c) => [c, q(c)] as [LotCat, number]),
			['bank', q('bank') - bankTall],
			...SHARED_SUBURBAN.map((c) => [c, q(c) - (subShared.get(c) ?? 0)] as [LotCat, number])
		]
	};
	void SHARED_TALL;
	const out = {} as Record<Pool, Map<LotCat, number>>;
	for (const pool of POOLS) {
		const w = at[pool].filter(([, n]) => n > 0);
		out[pool] = largestRemainder(w, pools[pool]);
	}
	return out;
}
/** the per-category totals over the pools */
export function cityQuotas(city: City, pools: Record<Pool, number>): Map<LotCat, number> {
	const pq = poolQuotas(city, pools);
	const out = new Map<LotCat, number>();
	for (const pool of POOLS) for (const [c, n] of pq[pool]) out.set(c, (out.get(c) ?? 0) + n);
	return out;
}

// ---------------------------------------------------------------- the layout today

export interface CityCut {
	city: City;
	map: CityMap;
	layout: Layout;
}
export function readCity(city: City): CityCut {
	const raw = JSON.parse(fs.readFileSync(path.join(ROOT, `src/lib/game/geo/${city}.json`), 'utf8')) as CityRaw;
	const map = cityMap(decodeCity(raw, { clip: SLAB_MAP }));
	const layout = buildLayout(city, map);
	return { city, map, layout };
}
const toMap = (wx: number, wz: number) => ({ x: wx * 6 + 180, y: wz * 6 + 150 });
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r5 = (x: number) => Math.round(x * 1e5) / 1e5;
/** the door: the middle of the front face (+z of the model, turned by rot), 0.25 units out (world units) */
export const doorWorld = (f: { x: number; z: number; d: number; rot: number }) => ({ x: f.x + Math.sin(f.rot) * (f.d / 2 + 0.25), z: f.z + Math.cos(f.rot) * (f.d / 2 + 0.25) });

// ---------------------------------------------------------------- registry file

/**
 * A lot row. Deviation from §2.1: no lat/lon in the file. They are exactly r5(unproject(transform, x, y)) of the row's own
 * x, y (what this script computed them from), so lots.ts derives them at load: the six files are 17 KB gzip as one chunk
 * instead of 23 KB (§7.5). A file with the old 14-field rows still loads (lots.ts reads both).
 */
export type Row = [id: string, x: number, y: number, w: number, d: number, rot: number, h: number, model: number, cat: number, flags: number, district: number, area: string];
export interface Registry {
	v: 1;
	city: City;
	built: string;
	from: string;
	models: string[];
	cats: LotCat[];
	districts: string[];
	lots: Row[];
	retired: string[];
	over: Record<string, { cat: LotCat }>;
	/** (addition to §2.1, for bindHomes §3.3) each AREAS key's anchor on this map: map units, 2 dp */
	anchors: Record<string, [number, number]>;
}
export const readRegistry = (city: City): Registry | null => {
	const f = path.join(LOTS_DIR, `${city}.json`);
	return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as Registry) : null;
};
export const lotIdOf = (city: City, lat: number, lon: number, k: number) => `b-${(hash32(`${city}|${lat.toFixed(4)}|${lon.toFixed(4)}${k ? `|${k}` : ''}`) % 36 ** 5).toString(36).padStart(5, '0')}`;

interface Cand {
	f: Filler;
	model: string;
	pool: Pool;
	mx: number;
	my: number;
	lat: number;
	lon: number;
	district: string;
	area: string;
	flags: number;
	marketD: number;
	coreD: number;
	id: string;
	cat: LotCat | null;
	tie: number;
}

export interface BuildResult {
	reg: Registry;
	report: string[];
	errors: string[];
}

export function buildCity(cut: CityCut, prev: Registry | null, from: string): BuildResult {
	const { city, map, layout } = cut;
	const report: string[] = [];
	const errors: string[] = [];
	const T = CITY_TRANSFORMS[city];
	const labels = map.labels.filter((l) => !l.water);
	const pin = (k: string) => layout.pins.find((p) => p.key === k);
	const cores = CORE_KEYS[city].map(pin).filter((p): p is NonNullable<typeof p> => !!p);
	const markets = MARKET_VENUES[city].map(pin).filter((p): p is NonNullable<typeof p> => !!p);
	const areas = Object.entries(map.areas ?? {}).filter(([k]) => Object.hasOwn(AREAS, k) && AREAS[k].city === city);
	const ng = isNgCity(city);

	// 1-2. every filler: map position, lat/lon, district, area, flags
	const cands: Cand[] = layout.fillers.map((f) => {
		const model = f.model ?? '';
		const m = toMap(f.x, f.z);
		const mx = r2(m.x), my = r2(m.y);
		const ll = unproject(T, mx, my);
		const lat = r5(ll.lat), lon = r5(ll.lon);
		let district = '', bd = Infinity;
		for (const l of labels) {
			const d = Math.hypot(l.x - mx, l.y - my);
			if (d < bd) { bd = d; district = l.text; }
		}
		let area = '', ad = Infinity;
		for (const [k, a] of areas) {
			const d = Math.hypot(a.x - mx, a.y - my) / 6;
			if (d <= AREA_R && d < ad) { ad = d; area = k; }
		}
		const door = doorWorld({ x: f.x, z: f.z, d: f.d, rot: f.rot });
		// the street pass marks its blocks (city3d Filler.front); an older generator without it: the door within 0.6 of a road
		const front = f.front ?? layout.roadDist(door, 2) < 0.6;
		const coreD = cores.reduce((a, c) => Math.min(a, Math.hypot(c.x - f.x, c.z - f.z)), Infinity);
		const marketD = markets.reduce((a, c) => Math.min(a, Math.hypot(c.x - f.x, c.z - f.z), ...c.parts.map((pt) => Math.hypot(partPos(c, pt).x - f.x, partPos(c, pt).z - f.z))), Infinity);
		let flags = 0;
		if (front) flags |= FLAG.front;
		if (coreD < CORE_R) flags |= FLAG.core;
		if (marketD <= MARKET_R) flags |= FLAG.market;
		if (WEALTHY.has(district)) flags |= FLAG.wealthy;
		return { f, model, pool: kitOf(model), mx, my, lat, lon, district, area, flags, marketD, coreD, id: '', cat: null, tie: 0 };
	});

	// 3. ids, carried over from the last registry (same model, within 0.15 units)
	const used = new Set<string>();
	const retired = new Set(prev?.retired ?? []);
	const over: Record<string, { cat: LotCat }> = { ...(prev?.over ?? {}) };
	const prevRows = (prev?.lots ?? []).map((r) => ({ id: r[0], x: r[1], y: r[2], model: prev!.models[r[7]], cat: prev!.cats[r[8]], taken: false }));
	let carried = 0;
	for (const c of cands) {
		let best: (typeof prevRows)[number] | null = null, bd = Infinity;
		for (const p of prevRows) {
			if (p.taken || p.model !== c.model) continue;
			const d = Math.hypot(p.x - c.mx, p.y - c.my) / 6;
			if (d < 0.15 && d < bd) { bd = d; best = p; }
		}
		if (best) {
			best.taken = true;
			c.id = best.id;
			c.cat = best.cat;
			used.add(c.id);
			carried++;
		}
	}
	for (const p of prevRows) if (!p.taken) retired.add(p.id);
	for (const c of cands) {
		if (c.id) continue;
		for (let k = 0; ; k++) {
			const id = lotIdOf(city, c.lat, c.lon, k);
			if (!used.has(id) && !retired.has(id)) { c.id = id; used.add(id); break; }
		}
	}
	for (const c of cands) c.tie = hash32(c.id);
	for (const k of Object.keys(over)) if (!used.has(k)) delete over[k];
	for (const c of cands) if (Object.hasOwn(over, c.id)) c.cat = over[c.id].cat;

	// 4. categories: the §2.3 quotas scaled to today's pools, placed by §2.4
	const pools = { suburban: 0, commercial: 0, tall: 0 } as Record<Pool, number>;
	for (const c of cands) pools[c.pool]++;
	const pq = poolQuotas(city, pools);
	const left: Record<Pool, Map<LotCat, number>> = { suburban: new Map(pq.suburban), commercial: new Map(pq.commercial), tall: new Map(pq.tall) };
	for (const c of cands) if (c.cat) left[c.pool].set(c.cat, (left[c.pool].get(c.cat) ?? 0) - 1);
	// market: only where a market venue is near; what does not fit becomes a kiosk
	const nearMarket = cands.filter((c) => c.pool === 'commercial' && !c.cat && c.flags & FLAG.market).length;
	const wantMarket = left.commercial.get('market') ?? 0;
	if (wantMarket > nearMarket) {
		report.push(`market: ${wantMarket - nearMarket} of ${wantMarket} moved to kiosk (only ${nearMarket} lots within ${MARKET_R} units of ${MARKET_VENUES[city].join(', ')})`);
		left.commercial.set('kiosk', (left.commercial.get('kiosk') ?? 0) + wantMarket - nearMarket);
		left.commercial.set('market', nearMarket);
	}
	const byCat = (cat: LotCat) => cands.filter((c) => c.cat === cat);
	const spreadOk = (c: Cand, cat: LotCat) => {
		const r = SPREAD[cat];
		if (!r) return true;
		return byCat(cat).every((o) => Math.hypot(o.f.x - c.f.x, o.f.z - c.f.z) >= r);
	};
	const take = (pool: Pool, cat: LotCat, n: number, score: (c: Cand) => number, filter: (c: Cand) => boolean = () => true): number => {
		let got = 0;
		for (let i = 0; i < n; i++) {
			const free = cands.filter((c) => c.pool === pool && !c.cat && filter(c) && spreadOk(c, cat)).sort((a, b) => score(a) - score(b) || a.tie - b.tie);
			if (!free.length) break;
			free[0].cat = cat;
			got++;
		}
		left[pool].set(cat, (left[pool].get(cat) ?? 0) - got);
		return got;
	};
	const need = (pool: Pool, cat: LotCat) => Math.max(0, left[pool].get(cat) ?? 0);
	const frontFirst = (c: Cand) => (c.flags & FLAG.front ? 0 : 1);
	const behindFirst = (c: Cand) => (c.flags & FLAG.front ? 1 : 0);

	// tall: the head-office bank tower in the core, office towers in the core, hotels, residential towers outside it
	take('tall', 'bank', need('tall', 'bank'), (c) => c.coreD);
	take('tall', 'officeTower', need('tall', 'officeTower'), (c) => (c.flags & FLAG.core ? 0 : 1));
	take('tall', 'hotel', need('tall', 'hotel'), (c) => (c.flags & FLAG.core ? 0 : 1));
	take('tall', 'tower', need('tall', 'tower'), (c) => (c.flags & FLAG.core ? 1 : 0));

	// commercial: markets beside the market venues, then every big district its food, pharmacy or clinic and (Nigeria) money
	take('commercial', 'market', need('commercial', 'market'), (c) => c.marketD, (c) => !!(c.flags & FLAG.market));
	const counts = new Map<string, number>();
	for (const c of cands) counts.set(c.district, (counts.get(c.district) ?? 0) + 1);
	// biggest districts first: when a city has more big districts than pharmacies and clinics, the smallest waits
	const bigDistricts = [...counts].filter(([, n]) => n >= 8).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([d]) => d);
	const ESSENTIAL = new Set<LotCat>([...FOOD, 'pharmacy', 'clinic', 'money', 'market']);
	const quotaAll = cityQuotas(city, pools);
	for (const d of bigDistricts) {
		const inD = (c: Cand) => c.district === d;
		const has = (cats: LotCat[]) => cands.some((c) => inD(c) && c.cat && cats.includes(c.cat));
		const pick = (cats: LotCat[]) => {
			for (const cat of [...cats].sort((a, b) => need('commercial', b) - need('commercial', a))) {
				if (need('commercial', cat) <= 0) continue;
				if (take('commercial', cat, 1, frontFirst, inD)) return true;
			}
			// every one of them is placed already: one more (quota + 1 at most), paid for by the commonest other shop
			for (const cat of [...cats].sort((a, b) => byCat(a).length - (quotaAll.get(a) ?? 0) - (byCat(b).length - (quotaAll.get(b) ?? 0)))) {
				if (byCat(cat).length - (quotaAll.get(cat) ?? 0) >= 1) continue;
				if (!take('commercial', cat, 1, frontFirst, inD)) continue;
				const donor = [...left.commercial.keys()].filter((k) => !ESSENTIAL.has(k)).sort((a, b) => need('commercial', b) - need('commercial', a))[0];
				if (donor) left.commercial.set(donor, (left.commercial.get(donor) ?? 0) - 1);
				report.push(`district ${d}: one more ${cat} than the quota (one ${donor} fewer)`);
				return true;
			}
			return false;
		};
		/** a district with fewer commercial lots than the rule needs keeps what fits (the rule is about streets, not a border) */
		const commIn = () => cands.filter((c) => inD(c) && c.pool === 'commercial' && !c.cat).length;
		const short = (what: string) => {
			if (commIn() === 0) report.push(`district ${d}: no ${what} (no commercial lot left there)`);
			else errors.push(`district ${d}: no ${what}`);
		};
		if (!has(FOOD) && !pick(FOOD)) short('food lot');
		if (!has(['pharmacy', 'clinic']) && !pick(['pharmacy', 'clinic'])) short('pharmacy or clinic');
		if (ng && !has(['money']) && !pick(['money'])) short('money lot');
	}
	// suburban: worship on the models the venues use (type-f church, type-k mosque), schools, then homes
	take('suburban', 'church', need('suburban', 'church'), (c) => (c.model.endsWith('type-f.glb') ? 0 : 1));
	take('suburban', 'mosque', need('suburban', 'mosque'), (c) => (c.model.endsWith('type-k.glb') ? 0 : 1));
	take('suburban', 'school', need('suburban', 'school'), behindFirst);
	take('suburban', 'house', need('suburban', 'house'), (c) => (ng ? (c.flags & FLAG.wealthy ? 0 : 1) : 0) * 2 + behindFirst(c));
	take('suburban', 'compound', need('suburban', 'compound'), (c) => (c.flags & FLAG.wealthy ? 1 : 0) * 2 + behindFirst(c));
	// commercial: the spread categories first (they are the hardest to fit), then the rest of the shops on the street, flats behind
	const comm = [...left.commercial.keys()];
	const spreadCats = comm.filter((c) => SPREAD[c]).sort((a, b) => (SPREAD[b] ?? 0) - (SPREAD[a] ?? 0) || CAT_ORDER.indexOf(a) - CAT_ORDER.indexOf(b));
	for (const cat of spreadCats) take('commercial', cat, need('commercial', cat), FRONT_FIRST.has(cat) ? frontFirst : () => 0);
	for (const cat of comm.filter((c) => !SPREAD[c] && FRONT_FIRST.has(c))) take('commercial', cat, need('commercial', cat), frontFirst);
	for (const cat of comm.filter((c) => !SPREAD[c] && !FRONT_FIRST.has(c) && c !== 'flats')) take('commercial', cat, need('commercial', cat), () => 0);
	take('commercial', 'flats', need('commercial', 'flats'), behindFirst);
	// the head office (flag 8): the bank tower nearest the high-rise core (carried-over lots get it again here)
	const hq = cands.filter((c) => c.cat === 'bank' && c.pool === 'tall').sort((a, b) => a.coreD - b.coreD || a.tie - b.tie)[0];
	if (hq) hq.flags |= FLAG.hq;
	// anything left (a spread rule that could not be met): the pool's most common category without a spread rule
	for (const c of cands) {
		if (c.cat) continue;
		const fallback: LotCat = c.pool === 'suburban' ? (ng ? 'compound' : 'house') : c.pool === 'tall' ? 'tower' : 'flats';
		c.cat = fallback;
		errors.push(`lot ${c.id} (${c.pool}) left over: made ${fallback}`);
	}

	// 5. the file, in a stable order (north to south, west to east)
	cands.sort((a, b) => a.my - b.my || a.mx - b.mx || a.id.localeCompare(b.id));
	const models = [...new Set(cands.map((c) => c.model))].sort();
	const cats = CAT_ORDER.filter((c) => cands.some((x) => x.cat === c));
	const districts = [...new Set(cands.map((c) => c.district))].sort();
	const lots: Row[] = cands.map((c) => [c.id, c.mx, c.my, r2(c.f.w), r2(c.f.d), r3(c.f.rot), r2(c.f.h), models.indexOf(c.model), cats.indexOf(c.cat!), c.flags, districts.indexOf(c.district), c.area]);
	const same = prev && JSON.stringify(prev.lots) === JSON.stringify(lots) && JSON.stringify(prev.anchors ?? {}) === JSON.stringify(Object.fromEntries(areas.map(([k, a]) => [k, [r2(a.x), r2(a.y)]]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))) && JSON.stringify(prev.models) === JSON.stringify(models) && JSON.stringify(prev.cats) === JSON.stringify(cats) && JSON.stringify(prev.districts) === JSON.stringify(districts);
	const reg: Registry = {
		v: 1,
		city,
		built: same ? prev!.built : new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
		from: same ? prev!.from : from,
		models,
		cats,
		districts,
		lots,
		retired: [...retired].filter((id) => !used.has(id)).sort(),
		over,
		anchors: Object.fromEntries(areas.map(([k, a]) => [k, [r2(a.x), r2(a.y)] as [number, number]]).sort((a, b) => a[0].localeCompare(b[0])))
	};

	// the report
	const total = cityQuotas(city, pools);
	const moved = wantMarket > nearMarket ? wantMarket - nearMarket : 0;
	if (moved) {
		total.set('kiosk', (total.get('kiosk') ?? 0) + moved);
		total.set('market', (total.get('market') ?? 0) - moved);
	}
	report.push(`pools today: suburban ${pools.suburban}, commercial ${pools.commercial}, tall ${pools.tall} (spec ${SPEC_POOLS[city].suburban}/${SPEC_POOLS[city].commercial}/${SPEC_POOLS[city].tall}); carried ${carried}, retired ${reg.retired.length}`);
	const line: string[] = [];
	for (const cat of CAT_ORDER) {
		const got = cands.filter((c) => c.cat === cat).length;
		const want = total.get(cat) ?? 0;
		if (!got && !want) continue;
		const per = POOLS.map((p) => cands.filter((c) => c.cat === cat && c.pool === p).length).map((n, i) => (n ? `${POOLS[i][0]}${n}` : '')).filter(Boolean).join('+');
		line.push(`${cat} ${got}${got !== want ? `/${want}` : ''} (${per})`);
		if (Math.abs(got - want) > 1) errors.push(`quota ${cat}: ${got}, want ${want}`);
	}
	report.push(line.join(', '));
	report.push(`districts: ${districts.map((d) => `${d} ${counts.get(d)}`).join(', ')}`);
	report.push(`flags: front ${cands.filter((c) => c.flags & FLAG.front).length}, core ${cands.filter((c) => c.flags & FLAG.core).length}, market ${cands.filter((c) => c.flags & FLAG.market).length}, hq ${cands.filter((c) => c.flags & FLAG.hq).length}, wealthy ${cands.filter((c) => c.flags & FLAG.wealthy).length}; areas ${[...new Set(cands.map((c) => c.area).filter(Boolean))].map((a) => `${a} ${cands.filter((c) => c.area === a).length}`).join(', ') || '-'}`);
	return { reg, report, errors };
}

/** the JSON as committed: one lot per line (diffable), everything else compact */
export function stringify(reg: Registry): string {
	const head = { ...reg, lots: '@LOTS@', retired: '@RET@', over: '@OVER@', anchors: '@ANC@' };
	return (
		JSON.stringify(head, null, '\t')
			.replace('"@LOTS@"', `[\n${reg.lots.map((r) => `\t\t${JSON.stringify(r)}`).join(',\n')}\n\t]`)
			.replace('"@RET@"', JSON.stringify(reg.retired))
			.replace('"@OVER@"', JSON.stringify(reg.over))
			.replace('"@ANC@"', JSON.stringify(reg.anchors)) + '\n'
	);
}

function main() {
	const args = process.argv.slice(2);
	const check = args.includes('--check');
	const picked = args.filter((a) => !a.startsWith('--')) as City[];
	let from = 'unknown';
	try {
		from = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
	} catch {
		/* not a checkout */
	}
	fs.mkdirSync(LOTS_DIR, { recursive: true });
	let bad = 0;
	const ids = new Map<string, City>();
	for (const city of CITIES) {
		if (picked.length && !picked.includes(city)) continue;
		const t0 = Date.now();
		const res = buildCity(readCity(city), readRegistry(city), from);
		console.log(`\n== ${city}: ${res.reg.lots.length} lots (${Date.now() - t0} ms)`);
		for (const l of res.report) console.log(`   ${l}`);
		for (const r of res.reg.lots) {
			if (ids.has(r[0])) res.errors.push(`id ${r[0]} also in ${ids.get(r[0])}`);
			ids.set(r[0], city);
		}
		for (const e of res.errors) console.log(`   ERROR ${e}`);
		if (res.errors.length) bad++;
		if (!check) {
			const file = path.join(LOTS_DIR, `${city}.json`);
			const text = stringify(res.reg);
			const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
			if (before !== text) fs.writeFileSync(file, text);
			console.log(`   ${before === text ? 'unchanged' : 'wrote'} ${path.relative(ROOT, file)} (${(text.length / 1024).toFixed(1)} KB)`);
		}
	}
	process.exit(bad ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
