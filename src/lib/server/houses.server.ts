/**
 * Japa Houses, the server side (PROPERTY-SPEC §1.5, §3.5). The player's state JSON is the truth; the `properties`
 * table is a denormalised copy for map pins and aggregates, rewritten by players.ts persist() only when the
 * signature of what it shows changes (props_sig). No money per row ever leaves the server.
 *
 *   letUnits(prop) · propsSig(p) · syncProperties(tx, p, now)
 *   housesFor(city): HousePin[]            /api/houses: verified owners who have not hidden their houses, newest first, ≤ 200
 *   publicHouses(playerId): ProfileHouse[]  the profile strip: area, kind, use, title, sign (no money), honouring hidden
 *   housesEconomy(now, salt)               /economy: homes and lets by city, Mummy houses, the index and its headlines, this
 *                                          week's quit notices, evictions and sales (prop: metrics), market rent by tier
 *   housesView(p, now, salt, timeScale)    /play/houses: this week's listings (all three cities), lease quotes here, the family
 *                                          price, your houses with marks and quotes, tenants and applicants (public fields only),
 *                                          the news strip, the portfolio header and the fork card
 *
 * Imports no players.ts (players.ts imports this file): verification is read from users.verified, looks from the state JSON.
 */
import { and, desc, eq, sql } from 'drizzle-orm';
import { normalizeLook, type Look } from '#lib/game/avatar.ts';
import { ABROAD_HOUSING, AREAS, LANDLORD_RULES, LANDLORDS, LEASE, PROP_TITLES, PROPERTIES, PROPERTY, QUIRKS, TENANT_TYPES, type PropTier } from '#lib/game/config.ts';
import {
	applicantGapMs, buyQuote, carChip, familyQuote, finishMult, forkQuote, freeUnit, houseVisaPart, isResidence, leaseQuote, listingsFor, marketRent, newsSeries, propName, propRank,
	quickSale, repairCost, tenantUnused, tenantsOf, titleQuote, unitRent, unusedWeeks, valueOf, type BuyQuote, type ForkQuote, type LeaseQuote
} from '#lib/game/houses.ts';
import { lagosWeek, toNaira } from '#lib/game/money.ts';
import { CITY_NAME, fnv1a, rankOf } from '#lib/game/room.ts';
import { NG_CITIES, isNgCity, type City, type Currency, type NgCity, type PlayerState, type Property, type Title } from '#lib/game/types.ts';
import { db, schema, sqlite } from './db';
import { memo, PUBLIC_TTL } from './ratelimit.ts';

/** a transaction handle from db.transaction(...), or the db itself */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/** units with a tenant in them (unit 0 is yours while it is your residence, so it is never let then) */
export const letUnits = (x: Pick<Property, 'units'>) => (x.units ?? []).filter((u) => !!u?.tenant).length;

/**
 * What the properties rows show, hashed: id, key, use, units let, sign, title and the mark to ₦1M. Empty with no houses.
 * The hidden flag is part of it, so turning the map pins off rewrites the rows.
 */
export function propsSig(p: Pick<PlayerState, 'props' | 'hideHouses'>): string {
	const props = p.props ?? [];
	if (!props.length) return '';
	return String(fnv1a(JSON.stringify(props.map((x) => [x.id, x.key, x.use, letUnits(x), x.sign, x.title, Math.round(x.mark / 1e8)])) + (p.hideHouses ? 'h' : '')));
}

/** Rewrites this player's rows (at most 8) inside the caller's transaction: delete them all, insert what p.props holds. */
export function syncProperties(tx: Tx, p: PlayerState, now: number) {
	tx.delete(schema.properties).where(eq(schema.properties.playerId, p.id)).run();
	const rows = (p.props ?? []).slice(0, 8).map((x) => ({
		playerId: p.id,
		propId: x.id,
		city: x.city,
		area: x.area,
		kind: x.key,
		use: x.use,
		units: (x.units ?? []).length,
		letUnits: letUnits(x),
		title: x.title,
		sign: x.sign ? 1 : 0,
		valueNaira: Math.max(0, Math.round(toNaira(x.mark ?? 0, x.cur ?? 'NGN', now) / 100)),
		hidden: p.hideHouses ? 1 : 0,
		since: x.boughtAt ?? now,
		updatedAt: now
	}));
	if (rows.length) tx.insert(schema.properties).values(rows).run();
}

// ---------- public surfaces (no money) ----------

export interface HousePin {
	handle: string;
	/** AREAS key: the map anchor */
	area: string;
	/** PROPERTIES key */
	kind: string;
	use: Property['use'];
	title: Title;
	sign: boolean;
	look: Look | null;
}
/**
 * GET /api/houses?city= (PROPERTY-SPEC §3.5): verified owners who have not hidden their houses (owner decision 5: on by
 * default, opt-out in settings), newest first, at most 200, cached per city for PUBLIC_TTL.homes. Verification is required
 * in dev too: these are pins on a real map.
 */
export function housesFor(city: City): HousePin[] {
	if (!isNgCity(city)) return [];
	return memo(`houses:${city}`, PUBLIC_TTL.homes, () => {
		const rows = db
			.select({ playerId: schema.properties.playerId, handle: schema.players.handle, area: schema.properties.area, kind: schema.properties.kind, use: schema.properties.use, title: schema.properties.title, sign: schema.properties.sign })
			.from(schema.properties)
			.innerJoin(schema.players, eq(schema.players.id, schema.properties.playerId))
			.innerJoin(schema.users, eq(schema.users.id, schema.players.userId))
			.where(and(eq(schema.properties.city, city), eq(schema.properties.hidden, 0), eq(schema.users.verified, 1)))
			.orderBy(desc(schema.properties.since))
			.limit(200)
			.all();
		const looks = looksOf([...new Set(rows.map((r) => r.playerId))]);
		return rows.map((r) => ({ handle: r.handle, area: r.area, kind: r.kind, use: r.use as Property['use'], title: r.title as Title, sign: r.sign === 1, look: looks.get(r.playerId) ?? null }));
	});
}
/** avatar looks for a set of player ids, one query (the state JSON's avatar only) */
function looksOf(ids: number[]): Map<number, Look> {
	const out = new Map<number, Look>();
	if (!ids.length) return out;
	const rows = db.select({ id: schema.players.id, state: schema.players.state }).from(schema.players).where(sql`${schema.players.id} IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`).all();
	for (const r of rows) {
		try {
			out.set(r.id, normalizeLook((JSON.parse(r.state) as { avatar?: Partial<Look> }).avatar));
		} catch {
			// a bad row: no portrait
		}
	}
	return out;
}

export interface ProfileHouse {
	city: City;
	area: string;
	areaName: string;
	kind: string;
	name: string;
	use: Property['use'];
	title: Title;
	sign: boolean;
	units: number;
	letUnits: number;
}
/** the profile's houses strip (§5.2): area, kind, use, title and sign, never money; nothing when the owner hid them */
export function publicHouses(playerId: number): ProfileHouse[] {
	const rows = db.select().from(schema.properties).where(and(eq(schema.properties.playerId, playerId), eq(schema.properties.hidden, 0))).orderBy(desc(schema.properties.since)).all();
	return rows.map((r) => ({
		city: r.city as City, area: r.area, areaName: AREAS[r.area]?.name ?? r.area, kind: r.kind, name: PROPERTIES[r.kind]?.name ?? r.kind, use: r.use as Property['use'],
		title: r.title as Title, sign: r.sign === 1, units: r.units, letUnits: r.letUnits
	}));
}

/** "Houses: 3 (Lekki Phase 1, Yaba, Mushin)" per handle (lower case), visible rows only: the Rich List row (§6) */
export function housesLines(handles: string[]): Record<string, string> {
	const uniq = [...new Set(handles.map((h) => h.toLowerCase()))].slice(0, 50);
	if (!uniq.length) return {};
	const rows = db
		.select({ handle: schema.players.handle, area: schema.properties.area })
		.from(schema.properties)
		.innerJoin(schema.players, eq(schema.players.id, schema.properties.playerId))
		.where(and(eq(schema.properties.hidden, 0), sql`lower(${schema.players.handle}) IN (${sql.join(uniq.map((h) => sql`${h}`), sql`, `)})`))
		.all();
	const by: Record<string, string[]> = {};
	for (const r of rows) (by[r.handle.toLowerCase()] ??= []).push(AREAS[r.area]?.name ?? r.area);
	return Object.fromEntries(Object.entries(by).map(([h, areas]) => [h, `Houses: ${areas.length} (${[...new Set(areas)].join(', ')})`]));
}

/** The /economy houses block (§6): homes and lets by city, Mummy houses, the index and headlines, the week's prop: metrics. */
export function housesEconomy(now = Date.now(), salt?: string) {
	return memo('houses:economy', PUBLIC_TTL.economy, () => {
		const byCity = db
			.select({ city: schema.properties.city, homes: sql<number>`count(*)`, let: sql<number>`coalesce(sum(${schema.properties.letUnits}), 0)`, mummy: sql<number>`coalesce(sum(case when ${schema.properties.use} = 'mummy' then 1 else 0 end), 0)` })
			.from(schema.properties)
			.groupBy(schema.properties.city)
			.all();
		const since = new Date(now - 6 * 86_400_000 + 3_600_000).toISOString().slice(0, 10);
		const metrics: Record<string, number> = {};
		for (const r of sqlite.prepare("SELECT key, SUM(n) AS n FROM metrics WHERE day >= ? AND key LIKE 'prop:%' GROUP BY key").all(since) as { key: string; n: number }[]) metrics[r.key.slice(5)] = r.n;
		const tiers: Record<PropTier, number[]> = { compound: [], selfcon: [], flat: [] };
		for (const d of Object.values(PROPERTIES)) tiers[d.tier].push(ABROAD_HOUSING[d.city][d.shell]?.rent ?? 0);
		const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
		return {
			cities: NG_CITIES.map((c) => {
				const r = byCity.find((x) => x.city === c);
				return { city: c, name: CITY_NAME[c], homes: r?.homes ?? 0, unitsLet: r?.let ?? 0, mummy: r?.mummy ?? 0, news: newsSeries(c, now, salt) };
			}),
			mummyHouses: byCity.reduce((a, r) => a + (r.mummy ?? 0), 0),
			week: { quitReceived: metrics.quitReceived ?? 0, quitServed: metrics.quitServed ?? 0, evicted: metrics.evicted ?? 0, sold: metrics.sell ?? 0, bought: (metrics.buy ?? 0) + (metrics.buyRemote ?? 0) + (metrics.buyRental ?? 0), letStart: metrics.letStart ?? 0, audits: metrics.audit ?? 0 },
			/** naira minor a week */
			marketRent: { compound: avg(tiers.compound), selfcon: avg(tiers.selfcon), flat: avg(tiers.flat) }
		};
	});
}

// ---------- /play/houses ----------

export interface ListingView extends BuyQuote {
	quirkName: string;
	copy: string;
	car: string;
	/** naira you would have left after it, in your currency */
	leftLocal: number;
	/** cash short, but cash + savings would cover it (proof of funds warning) */
	needsSavings: boolean;
}
export interface TenantView {
	id: number;
	name: string;
	type: string;
	typeName: string;
	look: number;
	rent: number;
	since: number;
	paidUntil: number;
	ends: number;
	arrears: number;
	mood: number;
	notice: { at: number; until: number; why: 'arrears' | 'ownUse' } | null;
	rise: number | null;
	release: boolean;
	sitting: boolean;
	signals: string[];
	/** unused advance at the coming Saturday (what a sale or an own-use notice gives back) */
	unused: number;
	holdingOver: boolean;
}
export interface PropView {
	id: number;
	key: string;
	name: string;
	city: NgCity;
	area: string;
	areaName: string;
	shell: string;
	tier: PropTier;
	use: Property['use'];
	residence: boolean;
	title: Title;
	titleName: string;
	titleReadyAt: number | null;
	condition: number;
	/** naira minor */
	mark: number;
	value: number;
	paid: number;
	gainPct: number;
	boughtAt: number;
	/** the first moment a sale is allowed */
	sellableAt: number;
	repairCost: number;
	titleQuote: { to: Title; cost: number; readyIn: number } | null;
	sign: boolean;
	meters: boolean;
	dues: number;
	duesWeekly: number;
	/** unused advance you could not refund to old tenants, naira minor (security review PROP-1) */
	owedTenants: number;
	market: number;
	finishMult: number;
	ask: number;
	rules: string[];
	manager: 'agent' | 'family';
	listing: { since: number; nextAt: number } | null;
	/** the gap between applicants, ÷ TIME_SCALE */
	gapMs: number;
	freeUnit: number;
	units: { label: string; tenant: TenantView | null }[];
	/** `net`: what reaches you of the advance through the agent (null with Uncle Bayo: only he knows); `term`: Saturdays they stay (UX review P2 #11) */
	applicants: { seed: number; type: string; typeName: string; name: string; look: number; offerWeeks: number; signals: string[]; expires: number; rent: number; advance: number; net: number | null; term: number }[];
	ledger: { week: number; inn: number; out: number }[];
}
export interface HousesView {
	now: number;
	week: number;
	city: City;
	currency: Currency;
	/** in a Nigerian city (or home for December in Lagos) */
	here: NgCity | null;
	caps: { homes: number; perCity: number; owned: number; inCity: Record<NgCity, number> };
	listings: Record<NgCity, ListingView[]>;
	rent: { leases: { city: City; key: string; name: string; rent: number; cur: Currency; paidUntil: number; caution: number; arrears: number; notice: { at: number; until: number; why: string } | null; landlord: { key: string; name: string; short: string; onSite: boolean; where: string; board: string; pron: 'he' | 'she' | 'they' }; leave: LeaveView }[]; quotes: { key: string; name: string; rank: number; verified: LeaseQuote; street: LeaseQuote | null; guarantor: LeaseQuote | null }[] };
	family: ReturnType<typeof familyQuote>;
	props: PropView[];
	portfolio: { value: number; paid: number; gain: number; rentRoll: number; arrearsOwed: number };
	news: Record<NgCity, ReturnType<typeof newsSeries>>;
	fork: ForkQuote | null;
	visa: ReturnType<typeof houseVisaPart>;
	rules: { key: string; name: string; mood: number }[];
}
/**
 * What giving notice today puts at stake (UX review P2 #8), from public numbers only: the caution cut and the re-let are
 * rolled when you leave and never shown before. All in the lease's currency.
 */
export interface LeaveView {
	/** prepaid Saturdays still ahead */
	weeks: number;
	/** the most those weeks bring back: all of them abroad, 75 % of them if the landlord re-lets in Nigeria */
	back: number;
	/** the chance they come back at all: 1 abroad, 0.6 in Nigeria ("sell your unexpired months to the next tenant") */
	chance: number;
	caution: number;
	/** the landlord may keep up to 75 % of the caution (never the Colonel) */
	cautionCut: boolean;
	/** "professional cleaning" off the deposit, abroad */
	cleaning: number;
	/** sign again here before this and the days till Saturday are charged (LEASE.resignMs) */
	resignUntil: number;
}
/**
 * Everything the Houses app shows, built on the server with the salt (PROPERTY-SPEC §3.5). Holds nothing hidden: no tenant
 * reliability (never stored), no Uncle Bayo honesty or true skims (secret: cooldowns), no remote-buy condition (rolled on
 * purchase), no news for a week that has not started.
 */
export function housesView(p: PlayerState, now: number, salt: string | undefined, timeScale = 1): HousesView {
	const week = lagosWeek(now);
	const ts = Math.max(1, timeScale);
	const here: NgCity | null = isNgCity(p.city) ? p.city : p.vacationUntil !== null && now < p.vacationUntil ? 'lagos' : null;
	const listings = {} as Record<NgCity, ListingView[]>;
	for (const c of NG_CITIES)
		listings[c] = listingsFor(c, week).map((l) => {
			const q = buyQuote(p, l, now, salt);
			return { ...q, quirkName: QUIRKS[l.quirk].name, copy: QUIRKS[l.quirk].copy, car: carChip(q.price, l.city), leftLocal: p.cash - q.totalLocal, needsSavings: p.cash < q.totalLocal && p.cash + p.savings >= q.totalLocal };
		});
	const leases: HousesView['rent']['leases'] = [];
	for (const [c, l] of Object.entries(p.leases ?? {}) as [City, NonNullable<PlayerState['leases'][City]>][]) {
		if (!l) continue;
		const L = LANDLORDS[l.landlord] ?? LANDLORDS.alhaji;
		const ng = isNgCity(c);
		const weeks = unusedWeeks(l, p.rentDueAt);
		const leave: LeaveView = {
			weeks,
			back: ng ? Math.round(weeks * l.rent * LEASE.relet.share) : weeks * l.rent,
			chance: ng ? LEASE.relet.chance : 1,
			caution: l.caution,
			cautionCut: ng && !L.cautionFull,
			cleaning: ng ? 0 : Math.min(l.caution, Math.round(l.rent * LEASE.abroad.cleaningWeeks)),
			resignUntil: now + LEASE.resignMs
		};
		leases.push({ city: c, key: l.key, name: ABROAD_HOUSING[c][l.key]?.name ?? l.key, rent: l.rent, cur: l.cur, paidUntil: l.paidUntil, caution: l.caution, arrears: l.arrears, notice: l.notice, landlord: { key: l.landlord, name: L.name, short: L.short, onSite: L.onSite, where: L.where, board: L.board, pron: L.pron }, leave });
	}
	leases.sort((a, b) => (a.city === p.city ? -1 : b.city === p.city ? 1 : 0));
	const quotes: HousesView['rent']['quotes'] = Object.keys(ABROAD_HOUSING[p.city] ?? {})
		.filter((k) => rankOf(p.city, k) >= 1)
		.map((k) => ({
			key: k,
			name: ABROAD_HOUSING[p.city][k].name,
			rank: rankOf(p.city, k),
			verified: leaseQuote(p, p.city, k, 'verified', now),
			street: isNgCity(p.city) ? leaseQuote(p, p.city, k, 'street', now) : null,
			guarantor: !isNgCity(p.city) && (p.status === 'student' || p.status === 'graduate') ? leaseQuote(p, p.city, k, 'guarantor', now) : null
		}));
	const props: PropView[] = (p.props ?? []).map((x) => {
		const def = PROPERTIES[x.key];
		const value = valueOf(x, now, salt);
		const tq = titleQuote(x, now, salt);
		const view = (t: NonNullable<Property['units'][number]['tenant']>): TenantView => ({
			id: t.id, name: t.name, type: t.type, typeName: TENANT_TYPES[t.type]?.name ?? t.type, look: t.look, rent: t.rent, since: t.since, paidUntil: t.paidUntil, ends: t.ends,
			arrears: t.arrears, mood: Math.round(t.mood), notice: t.notice, rise: t.rise, release: !!t.release, sitting: !!t.sitting, signals: t.signals, unused: tenantUnused(t, p.rentDueAt), holdingOver: p.rentDueAt > t.ends
		});
		return {
			id: x.id, key: x.key, name: propName(x), city: x.city as NgCity, area: x.area, areaName: AREAS[x.area]?.name ?? x.area, shell: x.shell, tier: def?.tier ?? 'selfcon', use: x.use,
			residence: isResidence(p, x), title: x.title, titleName: PROP_TITLES[x.title].name, titleReadyAt: x.titleReadyAt, condition: Math.round(x.condition), mark: quickSale(x, now, salt, p.rentDueAt), value,
			paid: x.paid, gainPct: x.paid > 0 ? quickSale(x, now, salt, p.rentDueAt) / x.paid - 1 : 0, boughtAt: x.boughtAt, sellableAt: Math.ceil(x.boughtAt + PROPERTY.minHoldMs / ts), repairCost: repairCost(x, now, salt),
			titleQuote: tq ? { to: tq.to, cost: tq.cost, readyIn: Math.round(tq.ms / ts) } : null, sign: x.sign, meters: x.meters, dues: x.dues, duesWeekly: Math.round(value * PROPERTY.dues.weekly), owedTenants: x.owedTenants ?? 0,
			market: marketRent(x), finishMult: finishMult(p, x), ask: x.ask, rules: x.rules, manager: x.manager, listing: x.listing, gapMs: Math.round(applicantGapMs(x) / ts), freeUnit: freeUnit(p, x),
			units: x.units.map((u) => ({ label: u.label, tenant: u.tenant ? view(u.tenant) : null })),
			applicants: (x.applicants ?? []).filter((a) => a.expires > now).map((a) => {
				// the rent they came for (fixed when they arrived; an old save's applicant is priced at today's board)
				const rent = a.rent ?? unitRent(p, x, a.type);
				const advance = rent * a.offerWeeks;
				return {
					seed: a.seed, type: a.type, typeName: TENANT_TYPES[a.type]?.name ?? a.type, name: a.name, look: a.look, offerWeeks: a.offerWeeks, signals: a.signals, expires: a.expires, rent, advance,
					net: x.manager === 'agent' ? advance - Math.round(advance * PROPERTY.agent.finder) : null, term: PROPERTY.letting.termWeeks[propRank(x)] ?? 8
				};
			}),
			ledger: x.ledger ?? []
		};
	});
	const lastWeek = week - 1;
	const rentRoll = (p.props ?? []).reduce((a, x) => a + (x.ledger ?? []).filter((l) => l.week === week || l.week === lastWeek).slice(-1).reduce((b, l) => b + l.inn - l.out, 0), 0);
	const value = props.reduce((a, x) => a + x.mark, 0);
	const paid = props.reduce((a, x) => a + x.paid, 0);
	const news = {} as Record<NgCity, ReturnType<typeof newsSeries>>;
	for (const c of NG_CITIES) news[c] = newsSeries(c, now, salt);
	return {
		now, week, city: p.city, currency: p.currency, here,
		caps: { homes: PROPERTY.maxHomes, perCity: PROPERTY.maxPerCity, owned: (p.props ?? []).length, inCity: Object.fromEntries(NG_CITIES.map((c) => [c, (p.props ?? []).filter((x) => x.city === c).length])) as Record<NgCity, number> },
		listings,
		rent: { leases, quotes },
		family: familyQuote(p, now, salt),
		props,
		portfolio: { value, paid, gain: value - paid, rentRoll, arrearsOwed: (p.props ?? []).reduce((a, x) => a + tenantsOf(x).reduce((b, t) => b + t.arrears, 0), 0) },
		news,
		fork: forkQuote(p, now, salt),
		visa: houseVisaPart(p, now, ts),
		rules: Object.entries(LANDLORD_RULES).map(([key, r]) => ({ key, name: r.name, mood: r.mood }))
	};
}
