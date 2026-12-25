/**
 * Japa Houses: tenure, leases and (phase 1b/1c) owned homes (PROPERTY-SPEC). Pure: no DOM, no database, no engine import
 * (engine.ts imports this; money.ts broke the old engine → houses → engine cycle). Imports money.ts, config.ts, room.ts,
 * letters.ts and types.ts only.
 *
 * The owner's rule: a rented home is never yours. Stop paying (after the grace period) or leave (move, give notice,
 * fly, deport) and the landlord takes it back. A home you buy is yours: live in it rent-free, sell it, or let it.
 *
 * ── Views ──
 *   tenureOf(p, c): 'owned' | 'rented' | 'staying'   residence ? owned : lease ? rented : staying (derived, never stored)
 *   homeKeyOf(p, c)                    residence shell ?? lease key ?? rank 0 (squat / couch). T1: p.housing === homeKeyOf(p, p.city)
 *   residenceOf(p, c) · rank0Of(c) · landlordOf(key) · pickLandlord(pid, city, key) (public, deterministic)
 *   leaseQuote(p, city, key, agent, now): LeaseQuote   advance, agency, legal, caution, Jide's fee, the guarantor; Total today
 *   coveredTill(lease) · unusedWeeks(lease, rentDueAt) · billsThisWeek(p, now) (rentThisWeek's lease and dues part)
 *   noticeAt(p, timeScale): number | null              the push 24 h ÷ TS before the first quit notice ends (denorm)
 *   derivedHomes(p)                    the deprecated `homes` field, derived in denorm for one release
 *   housePressure(p) · homePride(p)    pressure multiplier (Mummy ×0.9, Bayo ×0.95 each, at most 2; floor 0.8) · +2 vibes owning
 *   hpi(city, t, salt?) · newsFor(city, week, salt?) · tDay(t)     the index: fxTrend(start of the Lagos day)^β × secret news
 *   valueOf(prop, t, salt?) · quickSale(prop, t, salt, rentDueAt) · refreshMarks(p, ctx) · repairCost · titleQuote
 *   listingsFor(city, week) · listingPrice(l, t, salt?) · buyQuote(p, l, now, salt?) · familyQuote(p, now, salt?)
 *   unitRent(p, prop, type) · finishMult(p, prop) · applicantGapMs(prop) · freeUnit(p, prop) · tenantUnused(tenant, rentDueAt)
 *   bayoBooks(p, prop, now) (server only: reads secret skims) · houseVisaPart(p, now, timeScale) · forkQuote(p, now, salt?)
 *   propDef · propName · areaName · propRank · marketRent · isResidence · tenantsOf · isHere
 * ── Lifecycle ──
 *   propertyDefaults(s): boolean       withDefaults, once (s.leases undefined): rented homes become leases, no money moves
 *   syncTenure(s, now): boolean        withDefaults and tick: repairs T1/T2/T5 when something (dev-set) changed housing
 *   takeTenureLog(p)                   next tick: "New: landlords now give notice." once
 * ── Tick (engine.ts rent loop, per Saturday `due`) ──
 *   replayExpiries(p, upTo, ctx, logs) step 0: evictions, ended 'sale'/'leave' notices, the held piece, tenants' notices, titles
 *   leaseWeek(p, due, ctx, logs)       step 1: covered, paid, or short (arrears + notice fee + quit notice + Quit card once)
 *   propertyWeek(p, due, ctx, logs)    step 2: dues, condition, tenants, managers and skims, ledger, the FX line; net rent (naira)
 *   rentIncomeLine(p, naira, local)    step 3: "Alert don land"
 *   autoPay(p, ctx, logs)              step 4: lease arrears, then estate dues, from cash + savings
 *   propertyTick(p, ctx, upTo, logs)   after the loop: expiries up to now, applicant arrivals, pruned cooldowns, refreshMarks
 * ── Actions (engine.act routes HOUSE_ACTIONS here) ──
 *   actHouses(p, a, ctx): LogLine[]    move, endLease, payArrears, buyHome, buyMyRental, moveIn, sellHome, listHome, unlistHome,
 *                                      pickTenant, passApplicant, tenant, repairHome, perfectTitle, paintSign, homeUse, setManager,
 *                                      audit, houseSettings. Validates before it mutates; refreshes the marks.
 *   endLeaseIn(p, city, how, ctx, logs)   shared by move, endLease, travel giveUp, fly, deport, return, buy; refunds per §2.1
 *   evictLease(p, city, at, ctx, logs)    caution against arrears, the held piece, the flag, then home or rank 0
 *   occupy(p, prop, ctx, logs) · vacate(p, city)   move into / out of a home you own (finishes persist, T3/T4)
 * ── Events (engine's pool, applyEffect) ──
 *   isHouseEvent(e) · eventEligible(p, e, ctx) · eventWeight(p, e) · pickEventTarget(p, e, r, ctx) · fillEvent(text, vars)
 *   applyHouseEffect(p, effect, pendingEvent, ctx, logs): { log? }
 * ── Engine lifecycle hooks ──
 *   travelHouses(p, from, to, giveUp, ctx, logs) · flyHouses(p, ctx, logs) · flyLease(p, city, key, now) ·
 *   deportHouses(p, ctx, logs) · returnHouses(p, ctx, logs) · settleResidence(p, city)
 *
 * Secrets never leave the server: Uncle Bayo's honesty and his true skims live in `secret:` cooldowns (toClientState drops
 * them); tenants' reliability, the remote-buy condition, Jide, caution cuts, relets, renewals and notices are rolled when
 * they happen and never stored; news shocks are computed only for weeks that have started.
 * Rolls: roll(ctx, label) = secretRoll(ctx.betSalt, 'prop:' + label); without a salt (sim and pure tests only) the public
 * hash32(label) / 2^32. Nothing hidden is stored on the player: caution cuts, relets and Jide are rolled when they happen.
 * Money is in minor units of the field's currency; Saturdays are never scaled, every real-time wait is ÷ ctx.timeScale.
 */
import {
	ABROAD, ABROAD_HOUSING, AREAS, CARS, CURRENCY, DESTS, FX_EPOCH, HOUSE_EVENTS, HPI, HPI_NEWS, LAGOS_UTC_OFFSET_MS, LANDLORD_CANDIDATES, LANDLORD_RULES, LANDLORDS, LEASE, MILESTONE_POINTS,
	PROP_TITLES, PROPERTIES, PROPERTY, QUIRKS, RESALE, ROUTES, RULES_LINE, TENANT_NAMES, TENANT_TYPES, WEEK_MS, itemOf,
	type EventDef, type EventEffect, type LandlordDef, type PropertyDef, type PropMetric, type PropTier
} from './config.ts';
import { bayoLine, forkLine, fromPhrase, keysLine, placePhrase, pushLetter, quitLine } from './letters.ts';
import { convert, fmtMoney, fromNaira, fxRate, fxTrend, hash32, lagosDate, lagosDay, lagosWeek, nextRentDue, secretRoll, toNaira } from './money.ts';
import { CITY_CURRENCY, CITY_NAME, CITY_ORDER, applyFinishes, claimChecklist, finishStyle, finishesOf, housingKey, rankOf, rehome, shellFinishes, touchRoom, type Finishes } from './room.ts';
import { GameError, isNgCity } from './types.ts';
import type { Action, Applicant, City, Currency, Dest, Lease, LeaseAgent, LogLine, Manager, NgCity, PendingEvent, Piece, PlayerState, Property, Rise, Route, Tenant, Tenure, Title } from './types.ts';

/** What houses.ts needs from the engine's Ctx (structurally a subset of it). */
export interface HouseCtx {
	now: number;
	/** divides every real-time wait; 1 in production */
	timeScale: number;
	/** server secret for the rolls; absent on the client and in the sim */
	betSalt?: string;
	/** metric keys (`prop:<k>`) the server counts after the transaction commits (PROPERTY-SPEC §1.5) */
	bumps?: string[];
	policy?: string | null;
}

// ---------- small helpers ----------

const own = <T>(t: Readonly<Record<string, T>> | undefined, k: string | undefined): T | undefined => (t && k && Object.hasOwn(t, k) ? t[k] : undefined);
const clamp = (x: number, lo: number, hi: number) => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : x === Infinity ? hi : lo);
const cap1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const lc1 = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
/** "squatting at a friend's", "on the couch at a cousin's" (the engine's nowLiving) */
const nowLiving = (name: string) => (/^couch/i.test(name) ? `on the ${lc1(name)}` : lc1(name));
/** whole major units: fees never show kobo or pence */
const whole = (minor: number) => Math.round(minor / 100) * 100;
/** "Sat 14 Nov", Lagos time */
export const satLabel = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
const housingName = (c: City, key: string) => own(ABROAD_HOUSING[c], key)?.name ?? key;
const bump = (ctx: Pick<HouseCtx, 'bumps'>, k: PropMetric) => {
	ctx.bumps?.push(`prop:${k}`);
};

/** A secret roll in [0, 1) for anything a player could profit from predicting (PROPERTY-SPEC §2 conventions). */
export function roll(ctx: Pick<HouseCtx, 'betSalt'>, label: string): number {
	return ctx.betSalt ? secretRoll(ctx.betSalt, `prop:${label}`) : hash32(label) / 2 ** 32;
}

function addMilestone(p: PlayerState, key: string, logs: LogLine[], text: string) {
	if (p.milestones.includes(key)) return;
	p.milestones.push(key);
	const pts = MILESTONE_POINTS[key] ?? 0;
	logs.push({ kind: pts < 0 ? 'bad' : 'good', text: `Milestone: ${text} (${pts < 0 ? '−' : '+'}${Math.abs(pts)} pts)${pts < 0 ? ' 🫣' : ''}` });
}

/** Takes `amount` (your currency) from cash, then savings. False, and nothing taken, if both together are short. */
function takeMoney(p: PlayerState, amount: number): 'cash' | 'savings' | false {
	if (amount <= 0) return 'cash';
	if (p.cash >= amount) {
		p.cash -= amount;
		return 'cash';
	}
	if (p.cash + p.savings >= amount) {
		p.savings -= amount - p.cash;
		p.cash = 0;
		return 'savings';
	}
	return false;
}

// ---------- tenure (PROPERTY-SPEC §1.2) ----------

export const rank0Of = (c: City) => Object.keys(ABROAD_HOUSING[c])[0];
export const landlordOf = (key: string | undefined): LandlordDef => own(LANDLORDS, key) ?? LANDLORDS.alhaji;
/** a landlord's pronouns: Chief and Madam Tamuno are "she", the companies "they", the rest "he" (Pastor and Mrs Okafor: the Pastor acts) */
export function pronOf(L: Pick<LandlordDef, 'pron'>): { he: string; his: string; him: string } {
	const he = L.pron ?? 'he';
	return he === 'she' ? { he, his: 'her', him: 'her' } : he === 'they' ? { he, his: 'their', him: 'them' } : { he, his: 'his', him: 'him' };
}
/** who is there to hold your things and hand them back: Baba Caretaker for Chief ("in London"), else the landlord, capitalised */
export const keeperOf = (L: Pick<LandlordDef, 'short' | 'keeper'>) => L.keeper ?? cap1(L.short);
/** "the self-con in Yaba", "the studio in Croydon": a home's name in the middle of a sentence */
const thePlace = (c: City, key: string) => `the ${placePhrase(housingName(c, key))}`;
/** the property you live in when you are in `c`, if any */
export function residenceOf(p: Pick<PlayerState, 'residence' | 'props'>, c: City): Property | undefined {
	const id = p.residence?.[c];
	return id === undefined ? undefined : (p.props ?? []).find((x) => x.id === id);
}
export function tenureOf(p: Pick<PlayerState, 'residence' | 'props' | 'leases'>, c: City): Tenure {
	return residenceOf(p, c) ? 'owned' : p.leases?.[c] ? 'rented' : 'staying';
}
/** what the room system draws in `c`: your own house's shell, the rented key, or rank 0 (a friend's floor, a couch) */
export function homeKeyOf(p: Pick<PlayerState, 'residence' | 'props' | 'leases'>, c: City): string {
	return residenceOf(p, c)?.shell ?? p.leases?.[c]?.key ?? rank0Of(c);
}
/** T5: in phase `ng` leases are Nigerian, in `abroad` they are not; a finished life keeps its own country's */
const inPhaseCountry = (p: Pick<PlayerState, 'phase' | 'city'>, c: City) => (p.phase === 'abroad' ? !isNgCity(c) : p.phase === 'ng' ? isNgCity(c) : isNgCity(c) === isNgCity(p.city));

/** LANDLORD_CANDIDATES[city][rank][hash32(`${pid}:${city}:${key}`) % n]. Public, so the landlord card shows before you move. */
export function pickLandlord(pid: number, city: City, key: string): string {
	const list = LANDLORD_CANDIDATES[city]?.[rankOf(city, key)] ?? [];
	return list.length ? list[hash32(`${pid}:${city}:${key}`) % list.length] : '';
}

/** A Saturday `due` is covered iff due < paidUntil. "Covered till Sat 21 Nov": rent is next due then. */
export const coveredTill = (lease: Pick<Lease, 'paidUntil'>) => lease.paidUntil;
/** whole prepaid Saturdays still ahead: weeks in [rentDueAt, paidUntil) */
export const unusedWeeks = (lease: Pick<Lease, 'paidUntil'>, rentDueAt: number) => Math.max(0, Math.floor((lease.paidUntil - rentDueAt) / WEEK_MS));
/** prepaid Saturdays already used up since signing (refund cap: paid − these × rent) */
function consumedWeeks(lease: Lease, rentDueAt: number): number {
	const end = Math.min(rentDueAt, lease.paidUntil);
	return Math.max(0, Math.ceil((end - nextRentDue(lease.since)) / WEEK_MS));
}

export interface LeaseQuote {
	city: City;
	key: string;
	name: string;
	rank: number;
	/** weekly, in `cur` */
	rent: number;
	cur: Currency;
	landlord: string;
	agent: LeaseAgent;
	/** Saturdays prepaid */
	weeks: number;
	advance: number;
	agency: number;
	legal: number;
	/** Agent Jide's inspection fee, paid whatever happens */
	inspection: number;
	/** Guarantor of Your Dreams Ltd's fee (abroad, no credit file) */
	guarantor: number;
	/** caution in Nigeria, deposit abroad */
	caution: number;
	/**
	 * the days till the coming Saturday, pro rata: only when you gave up a lease in this city within LEASE.resignMs. Moving
	 * day is free once; cycling a lease over the weekend is not (exploits review, finding 1).
	 */
	prorata: number;
	/** everything due today, in `cur` */
	total: number;
	/** `total` in the player's currency */
	totalLocal: number;
	/** the first Saturday not covered by the advance */
	paidUntil: number;
	/** the bad-tenant flag added weeks (Nigeria) or doubled the deposit (abroad) */
	flagged: boolean;
}

/**
 * Total today for renting `key` in `city` (PROPERTY-SPEC §2.1). Nigeria: the advance (2 / 4 / 8 Saturdays by rank, Chief
 * ×1.5 rounded up, +2 on the bad-tenant flag), agency and legal at 10 % of it each (Jide: ₦5,000 plus 5 % each), one week of
 * caution. Abroad: one week upfront plus a deposit; a student or graduate pays 4 weeks, or the guarantor's week instead.
 */
export function leaseQuote(p: Pick<PlayerState, 'id' | 'status' | 'currency' | 'rentDueAt' | 'badTenantUntil'> & { cooldowns?: PlayerState['cooldowns'] }, city: City, key: string, agent: LeaseAgent | undefined, now: number): LeaseQuote {
	const h = own(ABROAD_HOUSING[city], key);
	const rank = h ? rankOf(city, key) : 0;
	const rent = h?.rent ?? 0;
	const cur = CITY_CURRENCY[city];
	const landlord = rank ? pickLandlord(p.id, city, key) : '';
	const L = landlordOf(landlord);
	const flagged = (p.badTenantUntil ?? 0) > now;
	const ng = isNgCity(city);
	const a: LeaseAgent = ng ? (agent === 'street' ? 'street' : 'verified') : agent === 'guarantor' && (p.status === 'student' || p.status === 'graduate') ? 'guarantor' : 'verified';
	let weeks = 0, agency = 0, legal = 0, inspection = 0, guarantor = 0, caution = 0;
	if (rank > 0) {
		if (ng) {
			weeks = Math.ceil((LEASE.advanceWeeks[rank] ?? 2) * (L.advanceMult ?? 1)) + (flagged ? LEASE.badTenant.extraWeeks : 0);
			const advance = weeks * rent;
			const st = a === 'street';
			agency = whole(advance * (st ? LEASE.street.agencyPct : LEASE.agencyPct));
			legal = whole(advance * (st ? LEASE.street.legalPct : LEASE.legalPct));
			inspection = st ? LEASE.street.inspection : 0;
			caution = LEASE.cautionWeeks * rent;
		} else {
			const noCredit = p.status === 'student' || p.status === 'graduate';
			weeks = noCredit && a !== 'guarantor' ? LEASE.abroad.studentWeeks : LEASE.abroad.creditWeeks;
			guarantor = a === 'guarantor' ? LEASE.abroad.guarantorWeeks * rent : 0;
			caution = LEASE.cautionWeeks * rent * (flagged ? LEASE.badTenant.depositMult : 1);
		}
	}
	const advance = weeks * rent;
	const left = p.cooldowns?.[`leftLease:${city}`];
	const prorata = rank > 0 && typeof left === 'number' && now < left + LEASE.resignMs ? whole((rent * clamp(p.rentDueAt - now, 0, WEEK_MS)) / WEEK_MS) : 0;
	const total = advance + agency + legal + inspection + guarantor + caution + prorata;
	return { city, key, name: h?.name ?? key, rank, rent, cur, landlord, agent: a, weeks, advance, agency, legal, inspection, guarantor, caution, prorata, total, totalLocal: convert(total, cur, p.currency, now), paidUntil: p.rentDueAt + weeks * WEEK_MS, flagged };
}

/** "8 weeks upfront, agency, legal and caution" */
function quoteParts(q: LeaseQuote): string {
	const parts = [`${q.weeks} week${q.weeks === 1 ? '' : 's'} upfront`];
	if (q.inspection) parts.push("Jide's inspection fee");
	if (q.agency) parts.push('agency');
	if (q.legal) parts.push('legal');
	if (q.guarantor) parts.push("the guarantor's fee");
	if (q.prorata) parts.push('the days till Saturday');
	parts.push(isNgCity(q.city) ? 'caution' : 'a deposit');
	return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
}

/**
 * This Saturday's bills in your currency (engine rentThisWeek): every lease rent the advance does not cover at
 * p.rentDueAt, arrears already owed, and estate dues (phase 1b). refuel keeps this much back.
 */
export function billsThisWeek(p: PlayerState, now: number): number {
	let due = 0;
	for (const lease of Object.values(p.leases ?? {})) {
		if (!lease) continue;
		if (!(p.rentDueAt < lease.paidUntil)) due += convert(lease.rent, lease.cur, p.currency, now);
		if (lease.arrears > 0) due += convert(lease.arrears, lease.cur, p.currency, now);
	}
	for (const x of p.props ?? []) if (x.dues > 0) due += convert(x.dues, x.cur, p.currency, now);
	return due;
}

/** When the push goes out: 24 h ÷ TS before the first quit notice with arrears ends (players.notice_at). */
export function noticeAt(p: PlayerState, timeScale: number): number | null {
	let first: number | null = null;
	for (const lease of Object.values(p.leases ?? {})) if (lease?.notice && lease.arrears > 0 && (first === null || lease.notice.until < first)) first = lease.notice.until;
	return first === null ? null : Math.round(first - LEASE.pushBeforeMs / Math.max(1, timeScale));
}
/** The soonest notice with arrears, for the push copy. */
export function firstNotice(p: PlayerState): { city: City; lease: Lease } | null {
	let best: { city: City; lease: Lease } | null = null;
	for (const c of CITY_ORDER) {
		const lease = p.leases?.[c];
		if (lease?.notice && lease.arrears > 0 && (!best || lease.notice.until < best.lease.notice!.until)) best = { city: c, lease };
	}
	return best;
}
/** "Quit notice: Alhaji takes the room back in 24 hours. Pay ₦13,000." */
export function noticePush(p: PlayerState): { title: string; body: string } | null {
	const n = firstNotice(p);
	if (!n) return null;
	const L = landlordOf(n.lease.landlord);
	return { title: 'Quit notice', body: `Quit notice: ${cap1(L.short)} takes the room back in 24 hours. Pay ${fmtMoney(n.lease.arrears, n.lease.cur)}.` };
}

/** The deprecated `homes` field (PROPERTY-SPEC §1.6): the lease key or residence shell per Nigerian city. */
export function derivedHomes(p: PlayerState): Partial<Record<City, string>> {
	const out: Partial<Record<City, string>> = {};
	for (const c of CITY_ORDER) {
		if (!isNgCity(c)) continue;
		const k = residenceOf(p, c)?.shell ?? p.leases?.[c]?.key;
		if (k) out[c] = k;
	}
	return out;
}

/**
 * Family pressure multiplier from your houses (§2.4, §2.6): Mummy's house ×0.9, ×0.95 per house Uncle Bayo manages with a
 * tenant in it (at most 2: an empty listing is no job, exploits review finding 6); floor 0.8.
 */
export function housePressure(p: Pick<PlayerState, 'props'>): number {
	const props = p.props ?? [];
	let m = props.some((x) => x.use === 'mummy') ? 0.9 : 1;
	m *= Math.pow(0.95, Math.min(2, props.filter((x) => x.manager === 'family' && (x.units ?? []).some((u) => !!u?.tenant)).length));
	return Math.max(0.8, m);
}
/** Owner's pride (§2.4): +2 vibes a week while you live in your own house, inside the home cap. */
export const homePride = (p: Pick<PlayerState, 'residence' | 'props' | 'city'>) => (residenceOf(p, p.city) ? 2 : 0);

// ---------- lifecycle (PROPERTY-SPEC §1.6) ----------

type DefaultsInput = PlayerState;

function newLease(s: Pick<PlayerState, 'id'>, c: City, key: string, since: number, paidUntil: number): Lease {
	return { key, rent: own(ABROAD_HOUSING[c], key)?.rent ?? 0, cur: CITY_CURRENCY[c], since, paidUntil, paid: 0, caution: 0, arrears: 0, notice: null, landlord: pickLandlord(s.id, c, key) };
}

/**
 * The rented-homes model becomes leases, once (s.leases undefined). Deterministic, moves no money: every rented home in
 * `homes` (Nigeria, not this city, rank ≥ 1) and the one you live in (rank ≥ 1) becomes a lease with this Saturday due, no
 * caution and nothing prepaid, so the first Saturday charges exactly what it did before (the golden test).
 */
export function propertyDefaults(s: DefaultsInput): boolean {
	const raw = s as unknown as Record<string, unknown>;
	if (raw.leases !== undefined && raw.leases !== null && typeof raw.leases === 'object') {
		s.props ??= [];
		s.residence ??= {};
		s.nextPropId ??= 1;
		s.nextTenantId ??= 1;
		s.held ??= null;
		s.rentPaidNaira ??= 0;
		s.badTenantUntil ??= null;
		return false;
	}
	s.leases = {};
	const since = s.lastTickAt ?? s.createdAt ?? 0;
	const due = s.rentDueAt ?? since;
	for (const [c, key] of Object.entries(s.homes ?? {}) as [City, string][]) {
		if (!isNgCity(c) || c === s.city || typeof key !== 'string' || !own(ABROAD_HOUSING[c], key) || rankOf(c, key) < 1) continue;
		if (!inPhaseCountry(s, c)) continue;
		s.leases[c] = newLease(s, c, key, since, due);
	}
	if (s.city && own(ABROAD_HOUSING[s.city], s.housing) && rankOf(s.city, s.housing) >= 1) s.leases[s.city] = newLease(s, s.city, s.housing, since, due);
	s.props = [];
	s.residence = {};
	s.nextPropId = 1;
	s.nextTenantId = 1;
	s.held = null;
	s.rentPaidNaira = 0;
	s.badTenantUntil = null;
	s.cooldowns ??= {};
	s.cooldowns.tenureNew = 1;
	return true;
}

/**
 * The dev-set safety net (like syncHome), on every load and every tick; a no-op when the state agrees with itself.
 * T5: leases outside the phase's country are dropped (repair only, no refunds). T2: a city with a residence keeps no lease.
 * T1: when p.housing disagrees with the tenure in p.city, housing wins: a residence that does not match becomes vacant,
 * a mismatched lease is re-keyed at the table rent, and a rank ≥ 1 housing with no lease gets one (this Saturday due).
 */
export function syncTenure(s: PlayerState, now: number): boolean {
	let changed = false;
	s.leases ??= {};
	s.residence ??= {};
	s.props ??= [];
	for (const c of Object.keys(s.leases) as City[]) {
		if (!s.leases[c] || !(CITY_ORDER as readonly string[]).includes(c) || !inPhaseCountry(s, c)) {
			delete s.leases[c];
			changed = true;
		}
	}
	for (const c of Object.keys(s.residence) as City[]) {
		const prop = residenceOf(s, c);
		if (!prop || prop.city !== c) {
			delete s.residence[c];
			changed = true;
		} else if (s.leases[c]) {
			delete s.leases[c];
			changed = true;
		}
	}
	const c = s.city;
	if (!c || !ABROAD_HOUSING[c]) return changed;
	if (s.housing === homeKeyOf(s, c)) return changed;
	const res = residenceOf(s, c);
	if (res && res.shell !== s.housing) {
		// housing wins: the house you owned and lived in is now standing empty (or let, if it has tenants or a listing)
		const room = s.rooms?.[c];
		res.room = room && room.housing === housingKey(c, res.shell) ? finishesOf(room) : null;
		res.use = (res.units ?? []).some((u) => u?.tenant) || res.listing ? 'let' : 'vacant';
		delete s.residence[c];
		changed = true;
	}
	if (s.housing === homeKeyOf(s, c)) return changed;
	const lease = s.leases[c];
	const ranked = !!own(ABROAD_HOUSING[c], s.housing) && rankOf(c, s.housing) >= 1;
	if (lease && !ranked) {
		delete s.leases[c];
	} else if (lease) {
		lease.key = s.housing;
		lease.rent = own(ABROAD_HOUSING[c], s.housing)?.rent ?? lease.rent;
		lease.landlord = pickLandlord(s.id, c, s.housing);
	} else if (ranked) {
		s.leases[c] = newLease(s, c, s.housing, now, s.rentDueAt);
	}
	return true;
}

/** The one-time line after the migration (written by the next tick). */
export function takeTenureLog(p: PlayerState): LogLine[] {
	if (!p.cooldowns?.tenureNew) return [];
	p.cooldowns.tenureNew = 0;
	return [{ kind: 'info', text: 'New: landlords now give notice. They still do not give change. 🔑' }];
}

// ---------- the Saturday (PROPERTY-SPEC §2.1, §3.3) ----------

/** current city first, then CITY_ORDER */
function leaseCities(p: PlayerState): City[] {
	const out: City[] = [];
	if (p.leases?.[p.city]) out.push(p.city);
	for (const c of CITY_ORDER) if (c !== p.city && p.leases?.[c]) out.push(c);
	return out;
}
const graceOf = (c: City, ts: number) => (isNgCity(c) ? LEASE.graceMs.ng : LEASE.graceMs.abroad) / Math.max(1, ts);
/** what the notice says you must deliver up: a room, a self-con is a "SELF-CONTAINED ROOM", a Lekki mini flat a room and parlour self-contained */
const UNIT_WORD = ['CORNER', 'ROOM', 'SELF-CONTAINED ROOM', 'FLAT'];
const UNIT_BY_KEY: Readonly<Record<string, string>> = { facemeface: 'ROOM', kubwa: 'ROOM', dline: 'ROOM', selfcon: 'SELF-CONTAINED ROOM', wuseFlat: 'SELF-CONTAINED ROOM', gra: 'SELF-CONTAINED ROOM', miniflat: 'ROOM AND PARLOUR SELF-CONTAINED', maitama: 'FLAT', oldGra: 'FLAT' };
export const unitWord = (c: City, key: string) => (isNgCity(c) ? (own(UNIT_BY_KEY, key) ?? UNIT_WORD[rankOf(c, key)]) : rankOf(c, key) >= 3 ? 'APARTMENT' : 'ROOM');

/**
 * Step 1, per lease (current city first): covered by the advance, paid from cash then savings, or short. Short takes
 * nothing: the rent goes on the arrears with the notice fee, the quit notice runs `grace` ÷ TS from the Saturday,
 * and the Quit card is pushed once per lease (at most one a week ÷ TS).
 */
export function leaseWeek(p: PlayerState, due: number, ctx: HouseCtx, logs: LogLine[]) {
	const { now } = ctx;
	for (const c of leaseCities(p)) {
		const lease = p.leases[c]!;
		const L = landlordOf(lease.landlord);
		const name = housingName(c, lease.key);
		const here = c === p.city;
		const where = CITY_NAME[c];
		if (due < lease.paidUntil) {
			logs.push({ kind: 'info', text: here ? `Rent: covered till ${satLabel(lease.paidUntil)} (advance). ${L.covered}` : `Rent on your place in ${where}: covered till ${satLabel(lease.paidUntil)} (advance). Empty rooms still pay, in advance.` });
			continue;
		}
		const local = convert(lease.rent, lease.cur, p.currency, now);
		const have = p.cash + p.savings;
		const how = takeMoney(p, local);
		if (how) {
			p.rentPaidNaira = (p.rentPaidNaira ?? 0) + toNaira(local, p.currency, now);
			if (!here) logs.push({ kind: 'money', text: `Rent paid on your place in ${where}: ${fmtMoney(local, p.currency)} for ${name}. Empty rooms still pay.` });
			else if (how === 'cash') logs.push({ kind: 'money', text: `Rent paid: ${fmtMoney(local, p.currency)} for ${name}.` });
			else logs.push({ kind: 'money', text: `Rent paid from savings: ${fmtMoney(local, p.currency)}. ${p.phase === 'ng' ? 'Proof of funds took a hit.' : 'Your savings took a hit.'}` });
			continue;
		}
		const short = fmtMoney(local - have, p.currency);
		lease.arrears += lease.rent;
		if (!lease.notice) {
			const fee = LEASE.noticeFee[lease.cur];
			lease.arrears += fee;
			lease.notice = { at: due, until: Math.round(due + graceOf(c, ctx.timeScale)), why: 'arrears' };
			const owed = fmtMoney(lease.arrears, lease.cur);
			const by = lagosDate(lease.notice.until);
			const text = isNgCity(c)
				? here
					? `Rent day, ${short} short. ${cap1(L.short)} pasted a quit notice on your door in red biro, signed by Barrister O. Notice, Esq.: pay ${owed} (the rent and ${fmtMoney(fee, 'NGN')} for the barrister) by ${by}, or ${L.short} takes the room back. 📜`
					: `Your landlord in ${where} sent a quit notice for ${name}: ${owed} (the rent and ${fmtMoney(fee, 'NGN')} for the barrister) by ${by}, or the locks change. You are not even there. 📜`
				: `Rent day, ${short} short. ${cap1(L.short)} emailed a notice to quit with a ${fmtMoney(fee, lease.cur)} "admin fee": pay ${owed} by ${by}, or the locks change. 📜`;
			logs.push({ kind: 'bad', text });
			bump(ctx, 'quitReceived');
			const gap = LEASE.quitLetterGapMs / Math.max(1, ctx.timeScale);
			const last = p.cooldowns?.quitLetterAt ?? 0;
			if (!lease.quitLetter && !(last && due < last + gap)) {
				lease.quitLetter = true;
				p.cooldowns.quitLetterAt = due;
				pushLetter(p, {
					kind: 'quit',
					at: due,
					city: c,
					amount: lease.arrears,
					cur: lease.cur,
					until: lease.notice.until,
					notice: { arrears: lease.arrears, until: lease.notice.until, landlord: L.name, unit: unitWord(c, lease.key) },
					line: quitLine(lease.arrears, lease.cur, isNgCity(c))
				});
			}
		} else {
			logs.push({ kind: 'bad', text: `Rent day again, ${short} short. Arrears on ${name}: ${fmtMoney(lease.arrears, lease.cur)}. The notice on the door has not moved: ${lagosDate(lease.notice.until)}. 📜` });
		}
	}
}

/**
 * Step 4: lease arrears (current city first), then estate dues, paid automatically when cash and savings cover them.
 * "Paid ₦13,000: ₦8,000 rent and ₦5,000 for the barrister who wrote the notice."
 */
export function autoPay(p: PlayerState, ctx: HouseCtx, logs: LogLine[]) {
	for (const c of leaseCities(p)) {
		const lease = p.leases[c]!;
		if (lease.arrears <= 0) continue;
		const local = convert(lease.arrears, lease.cur, p.currency, ctx.now);
		if (!takeMoney(p, local)) continue;
		logs.push({ kind: 'money', text: paidLine(lease, local, p.currency) });
		p.rentPaidNaira = (p.rentPaidNaira ?? 0) + toNaira(local, p.currency, ctx.now);
		lease.arrears = 0;
		lease.notice = null;
	}
	for (const x of p.props ?? []) {
		if (x.dues <= 0) continue;
		const local = convert(x.dues, x.cur, p.currency, ctx.now);
		if (!takeMoney(p, local)) continue;
		logs.push({ kind: 'money', text: `${duesWord(x)} cleared: −${fmtMoney(local, p.currency)}. ${isCompound(x) ? 'The vigilante nodded at you again.' : 'The gateman gave you your gate pass back.'}` });
		x.dues = 0;
	}
	// old tenants' advance you could not refund (PROP-1): whatever cash and savings cover, a part if that is all there is
	for (const x of p.props ?? []) payTenantDebt(p, x, ctx, logs);
}
/** pays what you owe a house's old tenants from cash then savings, all of it or as much as there is; true if any was paid */
function payTenantDebt(p: PlayerState, x: Property, ctx: Pick<HouseCtx, 'now'>, logs: LogLine[]): boolean {
	const owed = x.owedTenants ?? 0;
	if (owed <= 0) return false;
	// in pounds a few kobo round to 0p: the whole debt is at least one minor unit, so it can always be cleared
	const full = Math.max(1, fromNaira(owed, p.currency, ctx.now));
	const local = Math.min(p.cash + p.savings, full);
	if (local <= 0) return false;
	const naira = local >= full ? owed : Math.min(owed, toNaira(local, p.currency, ctx.now));
	takeMoney(p, local);
	x.owedTenants = naira >= owed ? 0 : owed - naira;
	book(x, lagosWeek(ctx.now), 0, naira);
	logs.push({ kind: 'money', text: x.owedTenants ? `Paid ${fmtMoney(local, p.currency)} to ${propName(x)}'s old tenants. ${fmtMoney(x.owedTenants, 'NGN')} still owed. 🧾` : `Paid ${propName(x)}'s old tenants the ${fmtMoney(local, p.currency)} of advance you owed. The street has moved on to other gist. 🧾` });
	return true;
}
function paidLine(lease: Lease, local: number, cur: Currency): string {
	const L = landlordOf(lease.landlord);
	const fee = lease.notice?.why === 'arrears' ? LEASE.noticeFee[lease.cur] : 0;
	const rent = Math.max(0, lease.arrears - fee);
	if (lease.cur !== 'NGN')
		return `Paid ${fmtMoney(local, cur)}: the rent and the "admin fee". ${cap1(L.short)} replied "Noted" and nothing else.`;
	return `Paid ${fmtMoney(local, cur)}: ${fmtMoney(rent, 'NGN')} rent${fee ? ` and ${fmtMoney(fee, 'NGN')} for the barrister who wrote the notice` : ''}. ${cap1(L.short)} took the notice down and kept the drawing pin. 📌`;
}

/**
 * Step 0 and after the loop: everything that ends at a true time up to `upTo`. A notice with arrears evicts at its
 * `until`; a 'sale' or 'leave' notice ends the lease (full refunds for a sale); the held piece goes to the mechanic.
 */
export function replayExpiries(p: PlayerState, upTo: number, ctx: HouseCtx, logs: LogLine[]) {
	for (const c of leaseCities(p)) {
		const lease = p.leases[c];
		if (!lease?.notice || lease.notice.until > upTo) continue;
		if (lease.arrears > 0) {
			// the last chance: cash and savings that cover the arrears pay them at the gate, as on a Saturday (autoPay)
			const local = convert(lease.arrears, lease.cur, p.currency, ctx.now);
			if (takeMoney(p, local)) {
				logs.push({ kind: 'money', text: `Deadline. ${cap1(landlordOf(lease.landlord).short)}'s boys came to the gate, and the money came out of your account. ${paidLine(lease, local, p.currency)}` });
				p.rentPaidNaira = (p.rentPaidNaira ?? 0) + toNaira(local, p.currency, ctx.now);
				lease.arrears = 0;
				lease.notice = null;
			} else evictLease(p, c, lease.notice.until, ctx, logs);
		} else if (lease.notice.why !== 'arrears') {
			const at = lease.notice.until;
			const place = thePlace(c, lease.key);
			endLeaseIn(p, c, lease.notice.why === 'sale' ? 'sale' : 'leave', { ...ctx, now: at }, logs);
			// the landlord ended it ("then move"): no re-sign window, the next lease here gets its free days
			delete p.cooldowns[`leftLease:${c}`];
			logs.push({ kind: 'bad', text: `The notice on ${place} ran out on ${lagosDate(at)}. The landlord's boys came with a padlock. 🔒` });
			landOnFeet(p, c, { ...ctx, now: at }, logs, false);
		} else lease.notice = null;
	}
	if (p.held && p.held.until <= upTo) {
		const it = itemOf(p.held.piece.key);
		logs.push({ kind: 'bad', text: `Your ${lc1(it?.name ?? 'thing')} now lives with the mechanic at the junction. The ${fmtMoney(p.held.owed, p.held.cur)} is written off. So is the ${lc1(it?.name ?? 'thing')}. 🔧` });
		p.held = null;
	}
	// your houses: tenants' notices (pay up and stay, or go) and titles finishing, at their true times
	houseExpiries(p, upTo, ctx, logs);
}

/**
 * The landlord takes it back (PROPERTY-SPEC §2.1 "Eviction"): caution against the arrears; in Nigeria the cheapest placed,
 * sellable piece worth the rest is held "for the balance" (at most one, else the debt is forgiven); abroad it is all
 * forgiven. The lease ends, the bad-tenant flag goes up, vibes −15, pressure +10, milestone `evicted` once. You move into
 * your own empty house in that city if you have one, else rank 0 (re-laid now if it is this city; T6 otherwise).
 */
export function evictLease(p: PlayerState, city: City, at: number, ctx: HouseCtx, logs: LogLine[]) {
	const lease = p.leases[city];
	if (!lease) return;
	const L = landlordOf(lease.landlord);
	const keeper = keeperOf(L);
	const ng = isNgCity(city);
	const place = thePlace(city, lease.key);
	const here = city === p.city;
	const owed = Math.max(0, lease.arrears - lease.caution);
	const unpaid = fmtMoney(lease.arrears, lease.cur);
	delete p.leases[city];
	p.badTenantUntil = Math.max(p.badTenantUntil ?? 0, Math.round(at + LEASE.badTenant.ms / Math.max(1, ctx.timeScale)));
	p.vibes = clamp(p.vibes + LEASE.evicted.vibes, 0, 100);
	p.pressure = clamp(p.pressure + LEASE.evicted.pressure, 0, 100);
	const home = vacantHomeIn(p, city);
	const to = home ? null : housingName(city, rank0Of(city));
	const landing = home ? 'Your own house was empty. You moved in. Landlord who?' : here ? `You are now ${nowLiving(to!)}.` : 'You were not even there.';
	logs.push({
		kind: 'bad',
		text: ng
			? `Quit notice expired with ${unpaid} unpaid. ${cap1(L.short)} took back ${place}: your mattress is in the corridor and your bucket is with the neighbour. ${landing} Your name is on the "Tenants of Concern" group chat. 🏚️`
			: `Your landlord gave notice by voice note, then changed the locks on ${place}: ${unpaid} unpaid. ${landing} Bring your own duvet. 🏚️`
	});
	if (ng && owed > 0) {
		const piece = p.held ? null : heldPieceFor(p, city, owed, lease.cur, ctx.now);
		if (piece) {
			p.pieces = p.pieces.filter((x) => x.id !== piece.id);
			const until = Math.round(at + LEASE.heldMs / Math.max(1, ctx.timeScale));
			p.held = { piece: { ...piece, at: null }, city, owed, cur: lease.cur, until, landlord: lease.landlord };
			if (p.rooms?.[city]) touchRoom(p, city);
			logs.push({ kind: 'bad', text: `${keeper} is holding your ${lc1(itemOf(piece.key)?.name ?? 'thing')} "for the balance" of ${fmtMoney(owed, lease.cur)}. Pay by ${lagosDate(until)} or it goes to the mechanic at the junction. 📺` });
		} else logs.push({ kind: 'bad', text: `${keeper} looked around your room and sighed. The ${fmtMoney(owed, lease.cur)} balance is forgiven. Your reputation is not. 🫥` });
	} else if (!ng) logs.push({ kind: 'bad', text: `Your things were in bin bags on the pavement. Aunty Funke has them. She has opinions about your shoes.${owed > 0 ? ` The ${fmtMoney(owed, lease.cur)} is written off.` : ''} 🛍️` });
	addMilestone(p, 'evicted', logs, 'Evicted. The landlord took it back.');
	bump(ctx, 'evicted');
	landOnFeet(p, city, ctx, logs, true, home);
}

/** a vacant or family home of yours in `city`, if any (you move in when the landlord throws you out) */
function vacantHomeIn(p: PlayerState, city: City): Property | undefined {
	if (residenceOf(p, city)) return undefined;
	return (p.props ?? []).find((x) => x.city === city && x.use === 'vacant') ?? (p.props ?? []).find((x) => x.city === city && x.use === 'family');
}
/** step 6 of an eviction, or the end of a 'sale'/'leave' notice: your own empty house, else rank 0 */
function landOnFeet(p: PlayerState, city: City, ctx: HouseCtx, logs: LogLine[], evicted: boolean, home = vacantHomeIn(p, city)) {
	if (home) {
		if (home.use === 'family') {
			p.pressure = clamp(p.pressure + 10, 0, 100);
			logs.push({ kind: 'info', text: 'Uncle Dayo left your house. Slowly. With your extension box.' });
		}
		occupy(p, home, ctx, logs);
		return;
	}
	if (city !== p.city) return;
	p.housing = rank0Of(city);
	logs.push(...rehome(p, { evicted, now: ctx.now }));
}

/** the piece a landlord holds: the cheapest placed, sellable piece in `city` worth ≥ owed, else the most valuable one */
function heldPieceFor(p: PlayerState, city: City, owed: number, cur: Currency, now: number): Piece | null {
	const worth = (x: Piece) => {
		const it = itemOf(x.key);
		return it ? convert(Math.round(x.paid * RESALE[it.tier]), x.cur, cur, now) : 0;
	};
	const pool = (p.pieces ?? []).filter((x) => x.city === city && x.at && x.paid > 0 && itemOf(x.key) && worth(x) > 0);
	if (!pool.length) return null;
	const covers = pool.filter((x) => worth(x) >= owed).sort((a, b) => worth(a) - worth(b) || a.id - b.id);
	if (covers.length) return covers[0];
	return [...pool].sort((a, b) => worth(b) - worth(a) || a.id - b.id)[0];
}

export type LeaveHow = 'move' | 'leave' | 'fly' | 'deport' | 'sale' | 'buy' | 'return';

/**
 * Ends the lease in `city` with the refunds of PROPERTY-SPEC §2.1 "Leaving voluntarily". Arrears must be cleared first
 * (callers check), except at fly (the eviction rules apply, you board anyway) and return (netted, the rest forgiven).
 * Caution back × (1 − d) (Nigeria: d from a roll, the Colonel 0; abroad: minus half a week of cleaning); unexpired
 * Saturdays back (Nigeria: 60 % chance of 75 %; abroad: all); a sale or your own purchase refunds everything; deport
 * refunds nothing. The total never exceeds `paid` minus the Saturdays already used. Does not touch housing or rooms.
 */
export function endLeaseIn(p: PlayerState, city: City, how: LeaveHow, ctx: HouseCtx, logs: LogLine[]) {
	const lease = p.leases?.[city];
	if (!lease) return;
	const L = landlordOf(lease.landlord);
	const ng = isNgCity(city);
	if (how === 'deport') {
		delete p.leases[city];
		logs.push(lease.caution > 0 ? { kind: 'bad', text: `The landlord kept your ${fmtMoney(lease.caution, lease.cur)} deposit and your duvet. 🧳` } : { kind: 'info', text: 'The landlord re-let your room before your plane landed, and kept your duvet. 🧳' });
		return;
	}
	if (lease.arrears > 0 && how === 'fly') {
		evictLease(p, city, ctx.now, ctx, logs);
		return;
	}
	if (lease.arrears > 0 && how !== 'return') throw new GameError(`${cap1(L.short)}'s boys are at the gate. Clear ${fmtMoney(lease.arrears, lease.cur)} first.`);
	// giving up a lease starts the re-sign window: the next lease here within LEASE.resignMs pays the days till Saturday
	if (how === 'move' || how === 'leave') p.cooldowns[`leftLease:${city}`] = ctx.now;
	const full = how === 'sale' || how === 'buy';
	const u = unusedWeeks(lease, p.rentDueAt);
	const cap = Math.max(0, lease.paid - consumedWeeks(lease, p.rentDueAt) * lease.rent);
	let d = 0;
	if (!full && ng && !L.cautionFull) d = LEASE.cautionCuts[Math.min(LEASE.cautionCuts.length - 1, Math.floor(roll(ctx, `caution:${p.id}:${city}:${lease.since}`) * LEASE.cautionCuts.length))];
	const cleaning = !full && !ng ? Math.min(lease.caution, Math.round(lease.rent * LEASE.abroad.cleaningWeeks)) : 0;
	const cautionBack = Math.max(0, Math.round(lease.caution * (1 - d)) - cleaning);
	const relet = full || !ng || roll(ctx, `relet:${p.id}:${city}:${lease.since}`) < LEASE.relet.chance;
	const unusedBack = !u ? 0 : full || !ng ? u * lease.rent : relet ? Math.round(u * lease.rent * LEASE.relet.share) : 0;
	let total = Math.min(cap, cautionBack + unusedBack);
	// the lines show what actually comes back: when the cap binds (after a rent review), the unused weeks give way first
	const unusedPaid = Math.max(0, Math.min(unusedBack, total - cautionBack));
	const cautionPaid = total - unusedPaid;
	let netted = 0;
	if (how === 'return' && lease.arrears > 0) {
		netted = Math.min(total, lease.arrears);
		total -= netted;
	}
	delete p.leases[city];
	if (total > 0) p.cash += convert(total, lease.cur, p.currency, ctx.now);
	const m = (x: number) => fmtMoney(x, lease.cur);
	const lines: string[] = [];
	if (full) {
		if (total > 0) lines.push(`${cap1(L.short)} refunded ${m(total)}: your caution and every Saturday you had paid for.`);
	} else if (ng) {
		if (lease.caution > 0) {
			if (d === 0 && cautionPaid === lease.caution) lines.push(`Caution refund: ${m(cautionPaid)} in full. ${L.cautionFull ? `${cap1(L.short)} counted it out and saluted.` : `${cap1(L.short)} counted it twice.`}`);
			else if (d === 0) lines.push(`Caution refund: ${m(cautionPaid)} of ${m(lease.caution)}, after ${L.short} "recalculated" everything at the new rent.`);
			else {
				const why = ['"repainting" (you did not paint)', '"a missing louvre blade"', `"general wear and tear of the landlord's mood"`].slice(0, Math.round(d / 0.25));
				lines.push(`Caution refund: ${m(cautionPaid)} of ${m(lease.caution)}, after ${why.length > 1 ? `${why.slice(0, -1).join(', ')} and ${why[why.length - 1]}` : why[0]}.`);
			}
		}
		if (u > 0)
			lines.push(
				relet && unusedPaid > 0
					? `You cannot sell a rented flat, but you can sell your unexpired months to the next tenant: ${m(unusedPaid)} for ${u} week${u === 1 ? '' : 's'}. ${city === 'lagos' ? 'Lagos' : 'Nigeria'}.`
					: `Nobody bought your ${u} unexpired week${u === 1 ? '' : 's'}. The landlord re-let the room the same afternoon.`
			);
	} else {
		if (lease.caution > 0) lines.push(`Deposit back: ${m(cautionPaid)} of ${m(lease.caution)}${cleaning ? `, after ${m(cleaning)} for "professional cleaning"` : ''}.`);
		if (unusedPaid > 0) lines.push(`Unused rent back: ${m(unusedPaid)}.`);
	}
	if (netted > 0) lines.push(`${m(netted)} of it went on the arrears${lease.arrears > netted ? `; the other ${m(lease.arrears - netted)} left the country with you` : ''}.`);
	if (lines.length) logs.push({ kind: 'money', text: lines.join(' ') });
}

// ---------- owned homes you live in (T3, T4; the shared part of moveIn, phase 1b) ----------

/** Move out of the house you live in here: its finishes are stored on the property and it stands vacant (let, if a compound you lived in has tenants or a listing). */
export function vacate(p: PlayerState, city: City) {
	const prop = residenceOf(p, city);
	if (!prop) return;
	const room = p.rooms?.[city];
	prop.room = room && room.housing === housingKey(city, prop.shell) ? finishesOf(room) : null;
	prop.use = (prop.units ?? []).some((u) => u?.tenant) || prop.listing ? 'let' : 'vacant';
	delete p.residence[city];
}
/**
 * Move into a house you own in prop.city: a lease there ends first (with refunds), another house you live in there is
 * vacated. If that city's room exists it is re-laid for the shell (any city: rehome takes a city) and the stored finishes
 * come back, so T3 holds (a residence keeps no finishes of its own). A city you have never been to gets its room on arrival.
 */
export function occupy(p: PlayerState, prop: Property, ctx: HouseCtx, logs: LogLine[]) {
	const c = prop.city;
	if (p.leases?.[c]) endLeaseIn(p, c, 'move', ctx, logs);
	const was = residenceOf(p, c);
	if (was && was !== prop) vacate(p, c);
	p.residence[c] = prop.id;
	prop.use = 'self';
	if (c === p.city) p.housing = prop.shell;
	if (p.rooms?.[c]) {
		const moved = rehome(p, { city: c, housing: prop.shell, now: ctx.now });
		if (c === p.city) logs.push(...moved);
		applyFinishes(p, c, prop.room ?? shellFinishes(c, prop.shell));
		prop.room = null;
	}
}
/** On arrival (travel, deport, return): a residence whose finishes were stored before its room existed gets them now (T3). */
export function settleResidence(p: PlayerState, city: City) {
	const prop = residenceOf(p, city);
	const room = p.rooms?.[city];
	if (!prop?.room || !room || room.housing !== housingKey(city, prop.shell)) return;
	applyFinishes(p, city, prop.room);
	prop.room = null;
}

// ---------- actions (PROPERTY-SPEC §3.1, §3.2) ----------

/** every action engine.act routes here (PROPERTY-SPEC §3.1) */
export const HOUSE_ACTIONS = ['move', 'endLease', 'payArrears', 'buyHome', 'buyMyRental', 'moveIn', 'sellHome', 'listHome', 'unlistHome', 'pickTenant', 'passApplicant', 'tenant', 'repairHome', 'perfectTitle', 'paintSign', 'homeUse', 'setManager', 'audit', 'houseSettings'] as const;
export type HouseAction = Extract<Action, { type: (typeof HOUSE_ACTIONS)[number] }>;

/**
 * The houses half of engine.act: every houses action, and the whole of `move` (lease, room, checklist). Throws GameError
 * before it changes anything. Every action ends with the marks refreshed (net worth reads them).
 */
export function actHouses(p: PlayerState, a: HouseAction, ctx: HouseCtx): LogLine[] {
	const logs = actHouse(p, a, ctx);
	refreshMarks(p, ctx);
	return logs;
}
function actHouse(p: PlayerState, a: HouseAction, ctx: HouseCtx): LogLine[] {
	switch (a.type) {
		case 'move':
			return move(p, a.key, a.agent, ctx);
		case 'endLease':
			return endLease(p, a.city, ctx);
		case 'payArrears':
			return payArrears(p, a, ctx);
		case 'buyHome':
			return buyHome(p, a, ctx);
		case 'buyMyRental':
			return buyMyRental(p, ctx);
		case 'moveIn':
			return moveIn(p, mine(p, a.prop), ctx);
		case 'sellHome':
			return sellHome(p, mine(p, a.prop), ctx);
		case 'listHome':
			return listHome(p, mine(p, a.prop), a, ctx);
		case 'unlistHome':
			return unlistHome(p, mine(p, a.prop));
		case 'pickTenant':
			return pickTenant(p, mine(p, a.prop), a.seed, ctx);
		case 'passApplicant':
			return passApplicant(mine(p, a.prop), a.seed, ctx.now);
		case 'tenant':
			return tenantAction(p, mine(p, a.prop), a, ctx);
		case 'repairHome':
			return repairHome(p, mine(p, a.prop), ctx);
		case 'perfectTitle':
			return startPerfect(p, mine(p, a.prop), ctx);
		case 'paintSign':
			return paintSign(p, mine(p, a.prop), ctx);
		case 'homeUse':
			return homeUse(p, mine(p, a.prop), a.use, ctx);
		case 'setManager':
			return setManager(p, mine(p, a.prop), a.manager, ctx);
		case 'audit':
			return audit(p, mine(p, a.prop), a.how, ctx);
		case 'houseSettings':
			p.hideHouses = !!a.hide;
			return [{ kind: 'info', text: a.hide ? 'Your houses are off the map and your profile. The omo onile will have to ask around. 🙈' : 'Your houses are on the map and your profile again. THIS HOUSE IS NOT FOR SALE, and everybody can see it. 📍' }];
	}
}

/** Rent `key` in this city (or move to rank 0). As before, plus: no arrears; cash for the whole quote; Agent Jide. */
function move(p: PlayerState, key: string, agent: LeaseAgent | undefined, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	const c = p.city;
	const h = own(ABROAD_HOUSING[c], key);
	if (!h) throw new GameError('No such place.');
	if (key === p.housing) throw new GameError('You already live there.');
	const lease = p.leases[c];
	if (lease && lease.arrears > 0) throw new GameError(`${cap1(landlordOf(lease.landlord).short)}'s boys are at the gate. Clear ${fmtMoney(lease.arrears, lease.cur)} first.`);
	const logs: LogLine[] = [];
	const rank = rankOf(c, key);
	const q = rank ? leaseQuote(p, c, key, agent, now) : null;
	if (q && p.cash < q.totalLocal) throw new GameError(`This ${rank >= 3 ? 'flat' : rank === 2 && isNgCity(c) ? 'self-con' : 'room'} needs ${fmtMoney(q.totalLocal, p.currency)} today: ${quoteParts(q)}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
	if (q && q.agent === 'street') {
		const today = lagosDay(now);
		if (p.cooldowns[`jide:${key}`] === today) throw new GameError('Jide has no other flats today. Try the verified agent.');
		if (roll(ctx, `jide:${p.id}:${today}:${key}`) < LEASE.street.notForRent) {
			// the fee is the point: this is not a GameError, which would roll the fee back
			p.cash -= q.inspection;
			p.cooldowns[`jide:${key}`] = today;
			return [{ kind: 'bad', text: `Agent Jide, no office, showed you a ${placePhrase(h.name)}. It is "not for rent": the owner's cousin lives there. Inspection fee ${fmtMoney(q.inspection, 'NGN')}, non-refundable. "No other flats today." 🕴️` }];
		}
	}
	// leave what you have here: a lease ends with refunds, a house you own stands vacant with its finishes stored
	if (lease) endLeaseIn(p, c, 'move', ctx, logs);
	vacate(p, c);
	let text = `Moved to ${h.name}. ${h.blurb}`;
	if (q) {
		p.cash -= q.totalLocal;
		p.rentPaidNaira = (p.rentPaidNaira ?? 0) + toNaira(q.advance + q.prorata, q.cur, now);
		p.leases[c] = { key, rent: q.rent, cur: q.cur, since: now, paidUntil: q.paidUntil, paid: q.advance + q.caution, caution: q.caution, arrears: 0, notice: null, landlord: q.landlord };
		const L = landlordOf(q.landlord);
		text += ` ${fmtMoney(q.totalLocal, p.currency)} today: ${quoteParts(q)}. Covered till ${satLabel(q.paidUntil)}; then ${fmtMoney(q.rent, q.cur)} a week to ${L.name}.`;
		if (q.prorata) text += ` The days till Saturday cost ${fmtMoney(q.prorata, q.cur)}: you gave up a place in ${CITY_NAME[c]} this month, and landlords talk.`;
		if (isNgCity(c)) text += q.agent === 'street' ? ' Agent Jide got you the keys. His "cousin the lawyer" stamped the agreement.' : q.prorata ? '' : ' Moving day was free. It was the only free thing.';
		if (q.flagged) text += isNgCity(c) ? ' The extra two weeks are for the "Tenants of Concern" group.' : ' The double deposit is for your "rental history".';
	}
	p.housing = key;
	logs.push({ kind: 'info', text });
	logs.push(...rehome(p, { now }), ...claimChecklist(p));
	return logs;
}

/** Give notice and leave now (PROPERTY-SPEC §3.2 endLease): no arrears; this city moves you to rank 0. */
function endLease(p: PlayerState, city: City, ctx: HouseCtx): LogLine[] {
	const lease = p.leases[city];
	if (!lease) throw new GameError(`You do not rent anything in ${CITY_NAME[city] ?? 'that city'}.`);
	if (lease.arrears > 0) throw new GameError(`${cap1(landlordOf(lease.landlord).short)}'s boys are at the gate. Clear ${fmtMoney(lease.arrears, lease.cur)} first.`);
	const logs: LogLine[] = [];
	const place = thePlace(city, lease.key);
	const L = landlordOf(lease.landlord);
	endLeaseIn(p, city, 'leave', ctx, logs);
	if (city === p.city) {
		p.housing = homeKeyOf(p, city);
		logs.unshift({ kind: 'info', text: `You gave notice on ${place} and handed ${L.short} the keys. ${isNgCity(city) ? 'Every louvre was counted.' : 'Every wall was photographed.'} You are now ${nowLiving(housingName(city, p.housing))}. 🔑` });
		logs.push(...rehome(p, { now: ctx.now }));
	} else logs.unshift({ kind: 'info', text: `You gave up ${place}. Your things in ${CITY_NAME[city]} are boxed until you come back. 🔑` });
	return logs;
}

/** "You have ₦2,000 in cash and ₦5,000 in savings." and what to do about it */
const shortOf = (p: PlayerState) => `You have ${fmtMoney(p.cash, p.currency)} in cash${p.savings > 0 ? ` and ${fmtMoney(p.savings, p.currency)} in savings` : ''}. Work a shift or sell something.`;
/**
 * Lease arrears in `city` (clears the notice) and the held piece there (back boxed, same id), or a house's estate dues.
 * Cash first, then savings, like rent on a Saturday (the Bank says so; UX review P1 #4).
 */
function payArrears(p: PlayerState, a: Extract<Action, { type: 'payArrears' }>, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	if (a.prop !== undefined) {
		const prop = (p.props ?? []).find((x) => x.id === a.prop);
		if (!prop) throw new GameError('That is not yours.');
		const debt = prop.owedTenants ?? 0;
		if (prop.dues <= 0 && debt <= 0) throw new GameError('No estate dues owed on that house. The gateman is surprised too.');
		const local = prop.dues > 0 ? convert(prop.dues, prop.cur, p.currency, now) : 0;
		const owedLocal = debt > 0 ? fromNaira(debt, p.currency, now) : 0;
		if (p.cash + p.savings < local + owedLocal) throw new GameError(`${prop.dues > 0 ? `${duesWord(prop)} are ${fmtMoney(local, p.currency)}` : ''}${prop.dues > 0 && debt > 0 ? ' and ' : ''}${debt > 0 ? `${prop.dues > 0 ? 'the' : 'The'} old tenants want ${fmtMoney(owedLocal, p.currency)}` : ''}. ${shortOf(p)}`);
		const logs: LogLine[] = [];
		if (prop.dues > 0) {
			takeMoney(p, local);
			prop.dues = 0;
			logs.push({ kind: 'money', text: `${duesWord(prop)} cleared: −${fmtMoney(local, p.currency)}. ${isCompound(prop) ? 'The vigilante nodded at you again.' : 'The gateman gave you your gate pass back.'} 🧾` });
		}
		if (debt > 0) payTenantDebt(p, prop, ctx, logs);
		return logs;
	}
	const city = a.city ?? p.city;
	const lease = p.leases?.[city];
	const held = p.held && p.held.city === city && now < p.held.until ? p.held : null;
	const rent = lease && lease.arrears > 0 ? convert(lease.arrears, lease.cur, p.currency, now) : 0;
	const redeem = held ? convert(held.owed, held.cur, p.currency, now) : 0;
	if (!rent && !held) throw new GameError(`Nothing owed in ${CITY_NAME[city] ?? 'that city'}. Enjoy it.`);
	if (p.cash + p.savings < rent + redeem) throw new GameError(`You owe ${fmtMoney(rent + redeem, p.currency)}. ${shortOf(p)}`);
	const logs: LogLine[] = [];
	if (lease && rent) {
		takeMoney(p, rent);
		p.rentPaidNaira = (p.rentPaidNaira ?? 0) + toNaira(rent, p.currency, now);
		logs.push({ kind: 'money', text: paidLine(lease, rent, p.currency) });
		lease.arrears = 0;
		lease.notice = null;
	}
	if (held) {
		takeMoney(p, redeem);
		p.pieces.push({ ...held.piece, city: held.city, at: null });
		p.held = null;
		if (p.rooms?.[held.city]) touchRoom(p, held.city);
		const it = itemOf(held.piece.key);
		const watching = it?.cat === 'fun' ? 'watching' : it?.cat === 'sleep' ? 'sleeping on' : 'using';
		const HL = landlordOf(held.landlord);
		logs.push({ kind: 'money', text: `Paid ${fmtMoney(redeem, p.currency)}. ${cap1(lc1(it?.name ?? 'Your thing'))} back, in a box. ${HL.keeper ?? cap1(pronOf(HL).he)} had been ${watching} it. 📦` });
	}
	return logs;
}

// ---------- engine lifecycle hooks (PROPERTY-SPEC §3.4) ----------

/** travel: `giveUp` ends the lease in the city you leave (arrears first; checked by the caller before paying for the trip). */
export function travelHouses(p: PlayerState, from: City, giveUp: boolean, ctx: HouseCtx, logs: LogLine[]) {
	if (!giveUp || !p.leases?.[from]) return;
	const place = thePlace(from, p.leases[from]!.key);
	endLeaseIn(p, from, 'leave', ctx, logs);
	logs.push({ kind: 'info', text: `You gave up ${place}. Your things in ${CITY_NAME[from]} are boxed until you come back. 🔑` });
}
/** travel's refusal before anything is paid: giving up a room you owe on */
export function giveUpBlocked(p: PlayerState, from: City): string | null {
	const lease = p.leases?.[from];
	return lease && lease.arrears > 0 ? `${cap1(landlordOf(lease.landlord).short)}'s boys are at the gate. Clear ${fmtMoney(lease.arrears, lease.cur)} first.` : null;
}

/**
 * fly, before changeCurrency: every Nigerian lease ends (refunds in naira; arrears follow the eviction rules and you board
 * anyway) and that city's room is re-laid as the rank-0 corner: your things are boxed at Mummy's. Houses you own stay,
 * locked up; Mummy has the spare key.
 */
export function flyHouses(p: PlayerState, ctx: HouseCtx, logs: LogLine[]) {
	for (const c of CITY_ORDER) {
		if (!isNgCity(c)) continue;
		const lease = p.leases?.[c];
		if (lease) {
			const name = housingName(c, lease.key);
			endLeaseIn(p, c, 'fly', ctx, logs);
			if (p.rooms?.[c] && !residenceOf(p, c)) rehome(p, { city: c, housing: rank0Of(c), now: ctx.now });
			logs.push({ kind: 'info', text: `Your landlord in ${CITY_NAME[c]} has re-let your ${lc1(name.split(',')[0])}. Your things are boxed at Mummy's.` });
		}
		const res = residenceOf(p, c);
		if (res) logs.push({ kind: 'info', text: `Your house in ${areaName(res)} is locked up. Mummy has the spare key. Uncle Dayo has already asked for it.` });
	}
}
/** fly, after p.city and p.housing are set: the first room abroad, "arranged by your cousin", costs nothing upfront. */
export function flyLease(p: PlayerState, city: City, key: string, now: number) {
	if (!own(ABROAD_HOUSING[city], key) || rankOf(city, key) < 1) return;
	p.leases[city] = newLease(p, city, key, now, p.rentDueAt);
}

/**
 * deportHome, after p.city = 'lagos' and phase 'ng': the abroad lease ends with no refund; then, in order, your house in
 * Lagos, a vacant one, a family one (Uncle Dayo out), Mummy's ("Her rules"), else the squat. Sets p.housing and lays the
 * room out (occupy); the caller runs onDeport and then settleResidence.
 */
export function deportHouses(p: PlayerState, ctx: HouseCtx, logs: LogLine[]) {
	for (const c of Object.keys(p.leases ?? {}) as City[]) if (!isNgCity(c)) endLeaseIn(p, c, 'deport', ctx, logs);
	const props = (p.props ?? []).filter((x) => x.city === 'lagos');
	const home = residenceOf(p, 'lagos') ?? props.find((x) => x.use === 'vacant') ?? props.find((x) => x.use === 'family') ?? props.find((x) => x.use === 'mummy');
	if (!home) {
		p.housing = rank0Of('lagos');
		return;
	}
	if (home.use === 'family') {
		p.pressure = clamp(p.pressure + 10, 0, 100);
		logs.push({ kind: 'info', text: 'Uncle Dayo left your house. Slowly. With your extension box.' });
	}
	const mummy = home.use === 'mummy';
	occupy(p, home, ctx, logs);
	logs.push({ kind: 'good', text: mummy ? 'You moved in with Mummy. In your own house. Her rules. 🏠' : `Deported, but the house in ${areaName(home)} is yours. The goats did not move in. 🏠` });
}

/**
 * returnHome, after p.city = homeCity: the abroad lease ends (deposit and unused rent back, arrears netted and the rest
 * forgiven); then your house there, a vacant, family or Mummy's one, else a friend's floor (owner decision 2).
 * Sets p.housing; returns the end-card line.
 */
export function returnHouses(p: PlayerState, abroad: City, ctx: HouseCtx, logs: LogLine[]): string {
	for (const c of Object.keys(p.leases ?? {}) as City[]) if (!isNgCity(c)) endLeaseIn(p, c, c === abroad ? 'return' : 'deport', ctx, logs);
	const c = p.city;
	const props = (p.props ?? []).filter((x) => x.city === c);
	const home = residenceOf(p, c) ?? props.find((x) => x.use === 'vacant') ?? props.find((x) => x.use === 'family') ?? props.find((x) => x.use === 'mummy');
	if (!home) {
		p.housing = rank0Of(c);
		logs.push({ kind: 'info', text: 'Your old landlord let your room to a corper. Mummy kept your things.' });
		return 'slept';
	}
	if (home.use === 'family') {
		p.pressure = clamp(p.pressure + 10, 0, 100);
		logs.push({ kind: 'info', text: 'Uncle Dayo left your house. Slowly. With your extension box.' });
	}
	occupy(p, home, ctx, logs);
	return 'own';
}

// ---------- the tick, after the loop ----------

/**
 * After the rent loop, every tick: expiries up to now, applicants arriving at the houses you list (lazily, at their true
 * times), old Jide, listing, reminder, manager and audit cooldowns pruned, marks refreshed.
 */
export function propertyTick(p: PlayerState, ctx: HouseCtx, upTo: number, logs: LogLine[]) {
	replayExpiries(p, upTo, ctx, logs);
	for (const x of p.props ?? []) arrivals(p, x, upTo, ctx, logs);
	const today = lagosDay(ctx.now);
	const week = lagosWeek(ctx.now);
	const weekGap = 7 * 86_400_000 / Math.max(1, ctx.timeScale);
	for (const k of Object.keys(p.cooldowns ?? {})) {
		const v = p.cooldowns[k];
		if (k.startsWith('jide:') && v !== today) delete p.cooldowns[k];
		else if (k.startsWith('buy:') && Number(k.split(':')[2]) < week - 1) delete p.cooldowns[k];
		else if (k.startsWith('remind:') && v !== today) delete p.cooldowns[k];
		else if ((k.startsWith('mgr:') || k.startsWith('audit:')) && v + weekGap <= ctx.now) delete p.cooldowns[k];
		else if (k.startsWith('leftLease:') && v + LEASE.resignMs <= ctx.now) delete p.cooldowns[k];
	}
	refreshMarks(p, ctx);
}

// ======================================================================================================
// ---------- owning and letting (PROPERTY-SPEC §2.2-§2.8: phase 1b owning, 1c letting) ----------

const DAYMS = 86_400_000;
const LET = PROPERTY.letting;
const ts1 = (ctx: Pick<HouseCtx, 'timeScale'>) => Math.max(1, ctx.timeScale);

/** the PROPERTIES entry of a house */
export const propDef = (x: Pick<Property, 'key'>): PropertyDef | undefined => own(PROPERTIES, x.key);
/** "Self-con, Yaba" */
export const propName = (x: Pick<Property, 'key'>) => propDef(x)?.name ?? x.key;
/** a compound (Mushin, Kubwa, D-Line) is not an estate: its dues go to the landlords' association */
const isCompound = (x: Pick<Property, 'key'>) => propDef(x)?.tier === 'compound';
const duesWord = (x: Pick<Property, 'key'>) => (isCompound(x) ? "Landlords' association dues" : 'Estate dues');
/** "Yaba self-con" */
const propShort = (x: Pick<Property, 'key'>) => propDef(x)?.short ?? propName(x);
/** "Yaba" */
export const areaName = (x: Pick<Property, 'area' | 'city'>) => own(AREAS, x.area)?.name ?? CITY_NAME[x.city];
/** 1 compound room, 2 self-con, 3 flat (the shell's rank in its city) */
export const propRank = (x: Pick<Property, 'city' | 'shell'>) => Math.max(1, rankOf(x.city, x.shell));
/** market rent per unit a week: the city's table rent for the shell, prop.cur minor ("prices up, rents flat") */
export const marketRent = (x: Pick<Property, 'city' | 'shell'>) => own(ABROAD_HOUSING[x.city], x.shell)?.rent ?? 0;
/** you live in it (T3: use 'self', unit 0 yours) */
export const isResidence = (p: Pick<PlayerState, 'residence'>, x: Pick<Property, 'id' | 'city'>) => p.residence?.[x.city] === x.id;
export const tenantsOf = (x: Pick<Property, 'units'>) => (x.units ?? []).flatMap((u) => (u?.tenant ? [u.tenant] : []));
/** "In Lagos" for buying: there, or home for December and buying in Lagos ("You are in Lagos anyway") */
export const isHere = (p: Pick<PlayerState, 'city' | 'vacationUntil'>, city: City, now: number) => p.city === city || (city === 'lagos' && p.vacationUntil !== null && p.vacationUntil !== undefined && now < p.vacationUntil);
const round100 = (minor: number) => Math.round(minor / LET.round) * LET.round;
const round2 = (x: number) => Math.round(x * 100) / 100;
/** a full stop unless it already ends a sentence (quotes included) */
const sentence = (s: string) => (/[.!?]["”’']?$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const pctText = (x: number) => `${Math.abs(x * 100).toFixed(1)} %`;
const mine = (p: PlayerState, id: number): Property => {
	const x = (p.props ?? []).find((y) => y.id === id);
	if (!x) throw new GameError('That is not yours.');
	return x;
};
const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.max(0, Math.floor(r * list.length)))];

// ---------- the price index (§2.2) ----------

/** start of the Lagos day: prices move once a day (and at the Saturday news) */
export const tDay = (t: number) => lagosDay(t) * DAYMS - LAGOS_UTC_OFFSET_MS;
/**
 * Week `week`'s news in `city`: a secret roll decides whether there is any (12 %) and which headline. Public from Saturday
 * 00:00 of that week; only ever asked about weeks that have started. Without a salt there is no news.
 */
export function newsFor(city: NgCity, week: number, salt?: string): { text: string; size: number } | null {
	if (!salt) return null;
	if (roll({ betSalt: salt }, `hpi:${city}:${week}`) >= HPI.newsChance) return null;
	return pick(HPI_NEWS[city], roll({ betSalt: salt }, `hpiH:${city}:${week}`));
}
/** Π (1 + s_k) over the Lagos weeks from FX_EPOCH's to t's, memoised per (salt, city) */
const NEWS = new Map<string, number[]>();
function newsIndex(city: NgCity, t: number, salt?: string): number {
	if (!salt) return 1;
	const w0 = lagosWeek(FX_EPOCH);
	const w = lagosWeek(t);
	if (w < w0) return 1;
	const key = `${hash32(salt)}:${city}`;
	let cum = NEWS.get(key);
	if (!cum) NEWS.set(key, (cum = []));
	while (cum.length <= w - w0) {
		const s = newsFor(city, w0 + cum.length, salt)?.size ?? 0;
		cum.push((cum.length ? cum[cum.length - 1] : 1) * (1 + s));
	}
	return cum[w - w0];
}
/**
 * The house price index: the FX trend (money.ts fxTrend, the cyclic one, never the hourly wobble) at the start of the
 * Lagos day, raised to β, times the permanent news shocks. Positive; constant within a Lagos day; 1 outside Nigeria.
 */
export function hpi(city: City, t: number, salt?: string): number {
	if (!isNgCity(city)) return 1;
	return Math.pow(fxTrend(tDay(t)), HPI.beta[city]) * newsIndex(city, t, salt);
}

// ---------- value (§2.2) ----------

const condValue = (c: number) => PROPERTY.condValue.floor + (PROPERTY.condValue.span * clamp(c, 0, 100)) / 100;
const condRent = (c: number) => PROPERTY.condRent.floor + (PROPERTY.condRent.span * clamp(c, 0, 100)) / 100;
export const baseOf = (key: string) => own(PROPERTIES, key)?.base ?? 0;
/** base × hpi × (0.85 + 0.15 × condition / 100), naira minor. Title never changes value (no "perfect, then flip"). */
export function valueOf(x: Pick<Property, 'key' | 'city' | 'condition'>, t: number, salt?: string): number {
	return Math.round(baseOf(x.key) * hpi(x.city, t, salt) * condValue(x.condition));
}
/** a tenant's unused advance at `rentDueAt`: whole prepaid Saturdays still ahead × rent */
export const tenantUnused = (tn: Pick<Tenant, 'paidUntil' | 'rent'>, rentDueAt: number) => Math.max(0, Math.floor((tn.paidUntil - rentDueAt) / WEEK_MS)) * tn.rent;
/**
 * what a sale pays today: value × 0.95 − dues − every tenant's unused advance (no "take the advance, then sell"), at least 0;
 * then minus what you owe old tenants (PROP-1), which can take it below 0: the mark (net worth) shows the debt in full
 */
export function quickSale(x: Property, t: number, salt: string | undefined, rentDueAt: number): number {
	const owed = tenantsOf(x).reduce((a, tn) => a + tenantUnused(tn, rentDueAt), 0);
	return Math.max(0, Math.round(valueOf(x, t, salt) * (1 - PROPERTY.quickSale)) - (x.dues ?? 0) - owed) - (x.owedTenants ?? 0);
}
/** Each house's quick-sale value at the server tick (`mark`), which net worth reads. The browser never computes the index. */
export function refreshMarks(p: PlayerState, ctx: HouseCtx) {
	for (const x of p.props ?? []) {
		x.mark = quickSale(x, ctx.now, ctx.betSalt, p.rentDueAt);
		x.markAt = ctx.now;
	}
}
/** repairing to 100: 0.16 % of full-condition value per point */
export function repairCost(x: Property, t: number, salt?: string): number {
	const pts = Math.max(0, 100 - x.condition);
	return Math.round(valueOf({ ...x, condition: 100 }, t, salt) * PROPERTY.repairPerPoint * pts);
}
/** the next title and what it costs: 5 % of value for receipt → deed, 3 % for deed → C of O (halved on a new build) */
export function titleQuote(x: Property, t: number, salt?: string): { to: Title; cost: number; ms: number } | null {
	if (x.title === 'cofo') return null;
	const to: Title = x.title === 'receipt' ? 'deed' : 'cofo';
	const def = PROPERTY.title[to === 'deed' ? 'deed' : 'cofo'];
	const pct = to === 'cofo' && own(QUIRKS, x.from?.quirk)?.cofoHalf ? def.pct / 2 : def.pct;
	return { to, cost: Math.round(valueOf(x, t, salt) * pct), ms: def.ms };
}

// ---------- this week's listings (§2.3) ----------

export interface Listing {
	city: NgCity;
	week: number;
	/** 0-4 */
	i: number;
	/** PROPERTIES key */
	key: string;
	quirk: string;
	/** the condition on the video */
	cond: number;
	title: Title;
}
const TIER_WEIGHT: Record<PropTier, number> = { compound: 1, selfcon: 2, flat: 1.5 };
/** Five per city per Lagos week, from the public hash32(city:week:i): the same for everyone, like the football fixtures. */
export function listingsFor(city: NgCity, week: number): Listing[] {
	const keys = Object.keys(PROPERTIES).filter((k) => PROPERTIES[k].city === city);
	const total = keys.reduce((a, k) => a + TIER_WEIGHT[PROPERTIES[k].tier], 0);
	const quirks = Object.entries(QUIRKS);
	const qTotal = quirks.reduce((a, [, q]) => a + q.weight, 0);
	return Array.from({ length: 5 }, (_, i) => {
		const h = `${city}:${week}:${i}`;
		let r = ((hash32(h) % 100_000) / 100_000) * total;
		let key = keys[keys.length - 1];
		for (const k of keys) if ((r -= TIER_WEIGHT[PROPERTIES[k].tier]) < 0) { key = k; break; }
		let q = ((hash32(`quirk:${h}`) % 100_000) / 100_000) * qTotal;
		let quirk = 'standard';
		for (const [qk, qd] of quirks) if ((q -= qd.weight) < 0) { quirk = qk; break; }
		const [lo, hi] = QUIRKS[quirk].cond;
		const cond = lo + (hash32(`cond:${h}`) % (hi - lo + 1));
		return { city, week, i, key, quirk, cond, title: QUIRKS[quirk].title };
	});
}
/** base × hpi(start of the Lagos day) × condition × (1 + quirk adj), naira minor */
export function listingPrice(l: Pick<Listing, 'key' | 'city' | 'cond' | 'quirk'>, t: number, salt?: string): number {
	return Math.round(baseOf(l.key) * hpi(l.city, t, salt) * condValue(l.cond) * (1 + (own(QUIRKS, l.quirk)?.adj ?? 0)));
}
export interface BuyQuote {
	listing: Listing;
	name: string;
	/** naira minor */
	price: number;
	agency: number;
	lawyer: number;
	/** "the agent heard your accent": +5 % when you are not here */
	premium: number;
	total: number;
	/** `total` in your currency at today's rate */
	totalLocal: number;
	here: boolean;
	/** the house's mark the moment you own it (at the video's condition): net worth falls by total − this */
	markAfter: number;
	/** you already bought this listing this week */
	bought: boolean;
}
export function buyQuote(p: PlayerState, l: Listing, now: number, salt?: string): BuyQuote {
	const price = listingPrice(l, now, salt);
	const here = isHere(p, l.city, now);
	const agency = Math.round(price * PROPERTY.buyFee.agency);
	const lawyer = Math.round(price * PROPERTY.buyFee.lawyer);
	const premium = here ? 0 : Math.round(price * PROPERTY.remote.premium);
	const total = price + agency + lawyer + premium;
	const markAfter = Math.round(valueOf({ key: l.key, city: l.city, condition: l.cond }, now, salt) * (1 - PROPERTY.quickSale));
	return { listing: l, name: own(PROPERTIES, l.key)?.name ?? l.key, price, agency, lawyer, premium, total, totalLocal: fromNaira(total, p.currency, now), here, markAfter, bought: !!p.cooldowns?.[`buy:${l.city}:${l.week}:${l.i}`] };
}
/** Buying the place you rent here: value at condition 85 × 1.15 "family price", then the 7 % fee. Null if you cannot. */
export function familyQuote(p: PlayerState, now: number, salt?: string): { key: string; name: string; price: number; agency: number; lawyer: number; total: number; totalLocal: number; refund: number; landlord: string } | null {
	const c = p.city;
	const lease = p.leases?.[c];
	if (!lease || !isNgCity(c)) return null;
	const key = Object.keys(PROPERTIES).find((k) => PROPERTIES[k].city === c && PROPERTIES[k].shell === lease.key);
	if (!key) return null;
	const price = Math.round(valueOf({ key, city: c, condition: PROPERTY.familyPrice.cond }, now, salt) * PROPERTY.familyPrice.mult);
	const agency = Math.round(price * PROPERTY.buyFee.agency);
	const lawyer = Math.round(price * PROPERTY.buyFee.lawyer);
	const total = price + agency + lawyer;
	const refund = Math.min(Math.max(0, lease.paid - consumedWeeks(lease, p.rentDueAt) * lease.rent), lease.caution + unusedWeeks(lease, p.rentDueAt) * lease.rent);
	return { key, name: PROPERTIES[key].name, price, agency, lawyer, total, totalLocal: fromNaira(total, p.currency, now), refund, landlord: lease.landlord };
}

// ---------- houses: creation, units, tenants ----------

function unitLabels(def: PropertyDef): string[] {
	if (def.units <= 1) return [def.tier === 'flat' ? 'The flat' : 'The self-con'];
	return Array.from({ length: def.units }, (_, i) => `Room ${i + 1}`);
}
function newProperty(p: PlayerState, key: string, now: number, patch: Partial<Property>): Property {
	const def = PROPERTIES[key];
	const x: Property = {
		id: p.nextPropId++, key, city: def.city, area: def.area, shell: def.shell, cur: 'NGN', boughtAt: now, paid: 0, from: null, title: 'deed', titleReadyAt: null,
		use: 'vacant', condition: 90, units: unitLabels(def).map((label) => ({ label, tenant: null })), ask: 100, rules: [], manager: 'agent', managerSince: now,
		listing: null, draw: { week: lagosWeek(now), k: 0 }, applicants: [], room: null, sign: false, meters: false, dues: 0, mark: 0, markAt: now, ledger: [], ...patch
	};
	p.props.push(x);
	return x;
}
/** a weighted tenant type for this house (tier weights; expat only where expats apply) */
function tenantType(x: Pick<Property, 'key'>, r: number): string {
	const def = propDef(x);
	const tier = def?.tier ?? 'selfcon';
	const pool = Object.entries(TENANT_TYPES).filter(([, t]) => (t.where[tier] ?? 0) > 0 && (!t.expatOnly || !!def?.expat));
	const total = pool.reduce((a, [, t]) => a + (t.where[tier] ?? 0), 0);
	let q = r * total;
	for (const [k, t] of pool) if ((q -= t.where[tier] ?? 0) < 0) return k;
	return pool[pool.length - 1]?.[0] ?? 'trader';
}
/** Sitting tenants: the listing quirk (70 % of market) or the neighbours of a compound you buy from your landlord (market). */
function seatTenants(p: PlayerState, x: Property, units: number[], rentShare: number, ctx: HouseCtx) {
	const w = lagosWeek(ctx.now);
	for (const u of units) {
		if (!x.units[u] || x.units[u].tenant) continue;
		const type = tenantType(x, roll(ctx, `sit:${p.id}:${x.id}:${u}`));
		const t = TENANT_TYPES[type];
		x.units[u].tenant = {
			id: p.nextTenantId++, type, name: pick(TENANT_NAMES, roll(ctx, `sitName:${p.id}:${x.id}:${u}`)), look: hash32(`look:${p.id}:${x.id}:${u}:${w}`), src: [w, 100 + u],
			rent: round100(marketRent(x) * rentShare), since: ctx.now, paidUntil: p.rentDueAt, paid: 0, ends: p.rentDueAt + (LET.sitting.weeks - 1) * WEEK_MS, arrears: 0,
			mood: LET.moodStart, notice: null, rise: null, sitting: true, signals: ['Has "an arrangement" with the old owner', t.signals[0]], ask: 100
		};
	}
}
/** the finishes a bare let shows: your room's while you live there, else the stored ones (null: the shell's) */
export function finishesFor(p: PlayerState, x: Property): Finishes | null {
	const room = p.rooms?.[x.city];
	if (isResidence(p, x) && room && room.housing === housingKey(x.city, x.shell)) return finishesOf(room);
	return x.room;
}
/** "Paint it before you let it": min(1.10, 1 + 0.002 × Style of the bare shell with these finishes) */
export const finishMult = (p: PlayerState, x: Property) => Math.min(LET.finishMax, 1 + LET.finishPer * finishStyle(x.city, x.shell, finishesFor(p, x)));
const rentCapOf = (x: Property) => Math.floor((marketRent(x) * LET.rentCap) / LET.round) * LET.round;
/** rent per unit for a tenant of `type`, fixed for the term: market × ask × condition × finishes × type, capped at ×1.75, to ₦100 */
export function unitRent(p: PlayerState, x: Property, type: string): number {
	const t = own(TENANT_TYPES, type);
	const raw = marketRent(x) * (x.ask / 100) * condRent(x.condition) * finishMult(p, x) * (t?.rentMult ?? 1);
	return Math.max(LET.round, Math.min(rentCapOf(x), round100(raw)));
}
/** the applicant gap: 12 h × ASK_GAP × Π rule gaps × (Uncle Bayo 1.5), before ÷ TIME_SCALE */
export function applicantGapMs(x: Pick<Property, 'ask' | 'rules' | 'manager'>): number {
	let g = LET.gapMs * (LET.askGap[x.ask] ?? 1);
	for (const r of x.rules ?? []) g *= own(LANDLORD_RULES, r)?.gap ?? 1;
	return x.manager === 'family' ? g * LET.bayoGap : g;
}
/** Saturdays upfront: 2 / 4 / 8 by rank, doubled under "Two years upfront" */
const offerWeeksOf = (x: Property) => (LET.offerWeeks[propRank(x)] ?? 2) * ((x.rules ?? []).reduce((m, r) => m * (own(LANDLORD_RULES, r)?.advanceMult ?? 1), 1));
const termOf = (x: Property) => LET.termWeeks[propRank(x)] ?? 8;
/** the first unit you can let (unit 0 stays yours while you live there), or -1 */
export function freeUnit(p: PlayerState, x: Property): number {
	return (x.units ?? []).findIndex((u, i) => !u.tenant && !(i === 0 && isResidence(p, x)));
}
/** the hidden reliability: type.rel ± 0.08 from a server roll on the applicant draw. Never stored, never sent. */
function relOf(p: PlayerState, x: Property, tn: Pick<Tenant, 'type' | 'src'>, ctx: Pick<HouseCtx, 'betSalt'>): number {
	const t = own(TENANT_TYPES, tn.type) ?? TENANT_TYPES.trader;
	return clamp(t.rel + (roll(ctx, `rel:${p.id}:${x.id}:${tn.src[0]}:${tn.src[1]}`) - 0.5) * LET.relSpread, 0.05, 1);
}
const onSite = (p: PlayerState, x: Property) => isResidence(p, x) && p.city === x.city;
function rulesActive(p: PlayerState, x: Property) {
	return (x.rules ?? []).map((r) => own(LANDLORD_RULES, r)).filter((d): d is NonNullable<typeof d> => !!d && (!d.onSite || onSite(p, x)));
}
/** pPay = clamp(rel × (0.85 + 0.003 mood) × (1 + rule pay) × (on site 1.05), 0.05, 0.99) */
function payChance(p: PlayerState, x: Property, tn: Tenant, ctx: Pick<HouseCtx, 'betSalt'>): number {
	const pay = rulesActive(p, x).reduce((a, d) => a + (d.pay ?? 0), 0);
	return clamp(relOf(p, x, tn, ctx) * (0.85 + 0.003 * tn.mood) * (1 + pay) * (onSite(p, x) ? LET.onSitePay : 1), LET.payMin, LET.payMax);
}

// ---------- managers: the agent and Uncle Bayo (§2.6) ----------

/**
 * Uncle Bayo's hidden honesty: 0.2 + 0.8 × roll on (player, house), kept in a `secret:` cooldown (toClientState drops it).
 * He is the same uncle every time you hand him the keys: firing and re-appointing him never draws a new one, and what a
 * confrontation changed stays changed (exploits review, finding 4). Only selling the house forgets him.
 */
export function bayoHonesty(p: PlayerState, x: Pick<Property, 'id'>, ctx: Pick<HouseCtx, 'betSalt'>): number {
	const k = `secret:bayo:${x.id}`;
	const h = p.cooldowns?.[k];
	if (typeof h === 'number' && Number.isFinite(h)) return clamp(h, 0, 1);
	const v = PROPERTY.bayo.hMin + PROPERTY.bayo.hSpan * roll(ctx, `bayo:${p.id}:${x.id}`);
	p.cooldowns[k] = v;
	return v;
}
const mummyIn = (p: PlayerState, city: City) => (p.props ?? []).some((y) => y.city === city && y.use === 'mummy');
/** the week's skim: min(0.5, (1 − h) × 0.5 × (0.6 + 0.8 roll)), halved while Mummy lives in one of your houses in that city */
function skimRate(p: PlayerState, x: Property, week: number, ctx: Pick<HouseCtx, 'betSalt'>): number {
	const h = bayoHonesty(p, x, ctx);
	const s = Math.min(PROPERTY.bayo.skimMax, (1 - h) * 0.5 * (0.6 + 0.8 * roll(ctx, `skim:${p.id}:${x.id}:${week}`)));
	return mummyIn(p, x.city) ? s * PROPERTY.bayo.mummyHalf : s;
}
/**
 * Uncle Bayo's books stay on the server, the last 4 weeks: secret:skim:<prop>:<week> (what he kept: a sink, never paid to
 * anyone) and secret:said:<prop>:<week> (what he says the tenants paid). The ledger shows only what reached you.
 */
function addSecret(p: PlayerState, x: Property, what: 'skim' | 'said', week: number, v: number) {
	if (v <= 0) return;
	const k = `secret:${what}:${x.id}:${week}`;
	p.cooldowns[k] = (p.cooldowns[k] ?? 0) + v;
	const re = new RegExp(`^secret:${what}:(\\d+):(\\d+)$`);
	for (const key of Object.keys(p.cooldowns)) {
		const m = re.exec(key);
		if (m && Number(m[1]) === x.id && Number(m[2]) <= week - PROPERTY.bayo.keepWeeks) delete p.cooldowns[key];
	}
}
/** his "transport money" this week: 5 % on average, a secret ±3 % with the price of fuel, so one week's numbers prove nothing */
const bayoTransport = (p: PlayerState, x: Property, week: number, ctx: Pick<HouseCtx, 'betSalt'>) => PROPERTY.bayo.transport + PROPERTY.bayo.transportSpan * (roll(ctx, `bayoT:${p.id}:${x.id}:${week}`) - 0.5);
/** the ledger keeps the last 8 Saturdays (naira minor): reported money in, fees and dues out */
function book(x: Property, week: number, inn: number, out: number) {
	x.ledger ??= [];
	let e = x.ledger.find((l) => l.week === week);
	if (!e) {
		e = { week, inn: 0, out: 0 };
		x.ledger.push(e);
		x.ledger.sort((a, b) => a.week - b.week);
		while (x.ledger.length > PROPERTY.ledgerWeeks) x.ledger.shift();
	}
	e.inn += inn;
	e.out += out;
}
/**
 * Money a manager collects for you, naira minor: the agent's cut (finder fee on an advance, 10 % of rent, renewal
 * commission; the ledger shows the gross and the cut), or Uncle Bayo's: his hidden skim, then his "transport" on what he
 * says came in. Under Uncle Bayo the ledger shows only what he sent, so the skim cannot be read off it: that is the
 * lawyer's job (exploits review, finding 4).
 */
function collect(p: PlayerState, x: Property, gross: number, kind: 'advance' | 'rent' | 'renewal', week: number, ctx: Pick<HouseCtx, 'betSalt'>): { net: number; fee: number; reported: number } {
	if (gross <= 0) return { net: 0, fee: 0, reported: 0 };
	if (x.manager === 'family') {
		const skim = Math.round(gross * skimRate(p, x, week, ctx));
		const reported = gross - skim;
		const fee = Math.round(reported * bayoTransport(p, x, week, ctx));
		addSecret(p, x, 'skim', week, skim);
		addSecret(p, x, 'said', week, reported);
		book(x, week, reported - fee, 0);
		return { net: reported - fee, fee, reported };
	}
	const fee = Math.round(gross * (kind === 'advance' ? PROPERTY.agent.finder : kind === 'renewal' ? PROPERTY.agent.renewal : PROPERTY.agent.collect));
	book(x, week, gross, fee);
	return { net: gross - fee, fee, reported: gross };
}
/** what Uncle Bayo reported and what was really collected over the last 4 Lagos weeks (an audit's numbers) */
export function bayoBooks(p: PlayerState, x: Property, now: number): { said: number; found: number; share: number; weeks: number } {
	const cur = lagosWeek(now);
	const from = cur - PROPERTY.audit.weeks + 1;
	let said = 0, skim = 0;
	for (let w = from; w <= cur; w++) {
		// what he said came in that week (a save from before secret:said kept it in the ledger)
		said += p.cooldowns?.[`secret:said:${x.id}:${w}`] ?? (x.ledger ?? []).filter((l) => l.week === w).reduce((a, l) => a + l.inn, 0);
		skim += p.cooldowns?.[`secret:skim:${x.id}:${w}`] ?? 0;
	}
	const found = said + skim;
	return { said, found, share: found > 0 ? skim / found : 0, weeks: PROPERTY.audit.weeks };
}

// ---------- tenants coming and going ----------

const LEAVE_LINES = [
	'{name} left. They took the curtains and left a ring light.',
	'{name} left. They took the bulbs and left a phone charger in every socket.',
	'{name} left, with the extension box. The key came back in an envelope with a 2019 calendar.'
];
/** a tenant leaves the unit; a house with nobody in it, not listed and not yours to live in, stands vacant */
function vacateUnit(p: PlayerState, x: Property, u: number) {
	if (x.units[u]) x.units[u].tenant = null;
	if (!tenantsOf(x).length && !x.listing && !isResidence(p, x) && x.use === 'let') x.use = 'vacant';
}
/**
 * A tenant your notice (or a fellowship) moves out takes back their unused advance, less what they still owe: a renewal keeps
 * old arrears, and the landlord does not keep a fresh advance on top (exploits review, finding 5). Cash, then savings.
 */
function leaveRefund(p: PlayerState, x: Property, tn: Tenant, ctx: HouseCtx, logs: LogLine[]) {
	const back = Math.max(0, tenantUnused(tn, p.rentDueAt) - tn.arrears);
	if (back <= 0) return;
	if (takeMoney(p, fromNaira(back, p.currency, ctx.now))) {
		book(x, lagosWeek(ctx.now), 0, back);
		logs.push({ kind: 'money', text: `${tn.name} took back ${fmtMoney(back, 'NGN')} of unused advance${tn.arrears > 0 ? ', after the arrears' : ''}. Fair is fair. 🧾` });
	} else oweTenant(x, tn, back, logs);
}
/** refund a leaving tenant's unused advance from cash then savings (else it is a debt on the house, loudly) */
function refundUnused(p: PlayerState, x: Property, tn: Tenant, ctx: HouseCtx, logs: LogLine[]): number {
	const back = tenantUnused(tn, p.rentDueAt);
	if (back <= 0) return 0;
	if (takeMoney(p, fromNaira(back, p.currency, ctx.now))) return back;
	oweTenant(x, tn, back, logs);
	return 0;
}
/**
 * A refund you cannot pay is a debt on the house, never a gift (security review PROP-1: let a house that is about to fall
 * down, take the advance, hold no cash on Saturday, keep it). It comes off the house's quick-sale value (net worth) at once,
 * Saturday's autoPay takes what cash and savings cover, and until it is paid you cannot list, take a tenant, sell this house
 * or send money (players.ts).
 */
function oweTenant(x: Property, tn: Tenant, back: number, logs: LogLine[]) {
	x.owedTenants = (x.owedTenants ?? 0) + back;
	logs.push({ kind: 'bad', text: `${tn.name} wanted ${fmtMoney(back, 'NGN')} of unused advance back. You did not have it, so you owe it: Saturday's money goes to them first, and no agent will list for you until it is paid. The whole street has heard. 🗣️` });
}
/** what you owe old tenants across every house (naira minor) */
export const tenantDebt = (p: Pick<PlayerState, 'props'>) => (p.props ?? []).reduce((a, x) => a + (x.owedTenants ?? 0), 0);
/** a house that would be below PROPERTY.uninhabitable after this week's decay (at least a point): nobody moves in */
const fallingDown = (p: PlayerState, x: Property) => x.condition - Math.max(decayOf(p, x), PROPERTY.decay.vacant) < PROPERTY.uninhabitable;

// ---------- the Saturday (§2.4, §2.5, §3.3 step 2) ----------

/** condition points a Saturday: residence here 0.25, away or vacant 1, family 1.5, Mummy 0.5, let max(0.3, 0.1 × Σ wear) */
function decayOf(p: PlayerState, x: Property): number {
	const d = PROPERTY.decay;
	const wearMult = 1 + rulesActive(p, x).reduce((a, r) => a + (r.wear ?? 0), 0);
	const wear = tenantsOf(x).reduce((a, tn) => a + (own(TENANT_TYPES, tn.type)?.wear ?? 1), 0) * wearMult;
	const let_ = Math.max(d.letMin, d.letPerWear * wear);
	if (isResidence(p, x)) return Math.max(p.city === x.city ? d.here : d.away, tenantsOf(x).length ? let_ : 0);
	if (x.use === 'family') return d.family;
	if (x.use === 'mummy') return d.mummy;
	return tenantsOf(x).length ? let_ : d.vacant;
}
/** the estate dues line, a different one each week (no gateman is named: he gets "something for the weekend") */
const DUES_LINES = ['Security, diesel, and "something for the weekend" for the gateman.', 'The security levy now has its own security levy.', 'Diesel went up. So did the dues.'];
/** what the weekly line says about where the rent came from */
const INCOME = new WeakMap<PlayerState, { units: number; areas: string[]; unit: string }>();
/**
 * Step 2 of the Saturday: per house, estate dues (cash, then savings, else owed), condition, every tenant (covered, a
 * paid or missed Saturday, arrears paid back, a 3 am japa, mood, the end of a term: release, renewal or holding over),
 * the manager's cut and Uncle Bayo's skim, the ledger. Abroad, the diaspora FX line. Returns net rent, naira minor.
 */
export function propertyWeek(p: PlayerState, due: number, ctx: HouseCtx, logs: LogLine[]): number {
	const props = p.props ?? [];
	if (!props.length) return 0;
	const W = lagosWeek(due);
	let income = 0, units = 0;
	const areas = new Set<string>();
	let unitLabel = '';
	let duesPaid = 0, duesOwed = 0, estatePaid = false;
	let blockedHere = false;
	for (const x of [...props]) {
		const value = valueOf(x, due, ctx.betSalt);
		// 1. estate dues: "service charge, estate dues, 'something for the weekend' for the gateman"
		const dues = Math.round(value * PROPERTY.dues.weekly);
		if (dues > 0) {
			if (takeMoney(p, fromNaira(dues, p.currency, ctx.now))) {
				duesPaid += dues;
				estatePaid ||= !isCompound(x);
				book(x, W, 0, dues);
			} else {
				x.dues += dues;
				duesOwed += dues;
			}
		}
		const blocked = dues > 0 && x.dues > PROPERTY.dues.blockWeeks * dues;
		if (blocked && onSite(p, x)) blockedHere = true;
		// 2. condition
		x.condition = clamp(round2(x.condition - decayOf(p, x)), 0, 100);
		// 3. tenants
		const fStyle = tenantsOf(x).length ? finishStyle(x.city, x.shell, finishesFor(p, x)) : 0;
		for (let u = 0; u < x.units.length; u++) {
			const tn = x.units[u].tenant;
			if (!tn) continue;
			const t = own(TENANT_TYPES, tn.type) ?? TENANT_TYPES.trader;
			if (roll(ctx, `japa:${p.id}:${x.id}:${tn.id}:${W}`) < t.japa) {
				logs.push({ kind: 'bad', text: `${tn.name} japa'd at 3 am. ${tn.arrears > 0 ? `They left ${fmtMoney(tn.arrears, 'NGN')} of arrears and a note` : 'They left a note'}: "Landlord, God will pay you." You have become the landlord in somebody's japa story. ✈️` });
				vacateUnit(p, x, u);
				continue;
			}
			const pPay = payChance(p, x, tn, ctx);
			const before = tn.arrears;
			let got = 0;
			if (!(due < tn.paidUntil)) {
				if (roll(ctx, `rent:${p.id}:${x.id}:${tn.id}:${W}`) < pPay) got += tn.rent;
				else tn.arrears += tn.rent;
			}
			if (before > 0 && roll(ctx, `back:${p.id}:${x.id}:${tn.id}:${W}`) < pPay * LET.backShare) {
				got += before;
				tn.arrears -= before;
			}
			if (got > 0) {
				income += collect(p, x, got, 'rent', W, ctx).net;
				units++;
				areas.add(areaName(x));
				unitLabel ||= x.units.length > 1 ? x.units[u].label : '';
			}
			// mood: condition, finishes, rules, the ask they signed at (not the board's today), you on site, the estate's gate pass
			let dm = (x.condition - 60) / 10 + fStyle / 25 - ((tn.ask ?? x.ask) - 100) / 5 - (onSite(p, x) ? 3 : 0) + (blocked ? PROPERTY.dues.blockMood : 0);
			for (const r of rulesActive(p, x)) dm += r.mood;
			tn.mood = clamp(round2(tn.mood + dm), 0, 100);
			// the end of the term: release, a renewal with a rise, or holding over week to week
			if (due >= tn.ends) {
				if (tn.release) {
					logs.push({ kind: 'info', text: `${pick(LEAVE_LINES, hash32(`${tn.id}:${W}`) / 2 ** 32).replace('{name}', tn.name)} (${x.units[u].label}, ${propName(x)}.)` });
					vacateUnit(p, x, u);
				} else if (tn.rise !== null && tn.rise !== undefined) {
					const ok = roll(ctx, `renew:${p.id}:${tn.id}:${tn.ends}`) < (tn.mood / 100) * (1 - tn.rise / 40);
					if (ok) {
						const rent = Math.min(rentCapOf(x), round100(tn.rent * (1 + tn.rise / 100)));
						const weeks = offerWeeksOf(x);
						const advance = rent * weeks;
						const c = collect(p, x, advance, 'renewal', W, ctx);
						income += c.net;
						const rise = tn.rise;
						Object.assign(tn, { rent, paid: advance, paidUntil: due + WEEK_MS + weeks * WEEK_MS, ends: due + termOf(x) * WEEK_MS, rise: null });
						logs.push({ kind: 'money', text: `${tn.name} renewed ${propName(x)}${rise ? ` at +${rise} %` : ''}: ${fmtMoney(rent, 'NGN')} a week, ${weeks} weeks upfront${x.manager === 'family' ? `. Uncle Bayo collected it and sent ${fmtMoney(c.net, 'NGN')} after "transport"` : `, ${fmtMoney(advance, 'NGN')}${c.fee ? `; the agent took ${fmtMoney(c.fee, 'NGN')}` : ''}`}. 🔑` });
					} else {
						logs.push({ kind: 'info', text: `${tn.name} did not renew on ${propName(x)}. "The rent is not rising alone." 🧳` });
						vacateUnit(p, x, u);
					}
				}
			}
		}
		// below 20 nobody can live there: the board comes down (no applicant moves into a ruin), and everyone leaves
		if (x.condition < PROPERTY.uninhabitable) {
			if (x.listing) {
				x.listing = null;
				x.applicants = [];
				logs.push({ kind: 'bad', text: `The agent took the TO LET board off ${propName(x)}: condition ${Math.round(x.condition)}, nobody can live there. Repair it first. 🏚️` });
			}
			for (let u = 0; u < x.units.length; u++) {
				const tn = x.units[u].tenant;
				if (!tn) continue;
				refundUnused(p, x, tn, ctx, logs);
				logs.push({ kind: 'bad', text: `The roof of ${propName(x)} finally came in. ${tn.name} left before it did. Condition ${Math.round(x.condition)}. 🏚️` });
				vacateUnit(p, x, u);
			}
			// no tenants and no board: it stands vacant (the board may have come down with nobody in it)
			if (!tenantsOf(x).length && !isResidence(p, x) && x.use === 'let') x.use = 'vacant';
		}
	}
	if (duesPaid > 0) {
		const paid = fmtMoney(fromNaira(duesPaid, p.currency, ctx.now), p.currency);
		logs.push({ kind: 'money', text: estatePaid ? `Estate dues: −${paid}. ${pick(DUES_LINES, hash32(`dues:${p.id}:${W}`) / 2 ** 32)} 🧾` : `Landlords' association dues: −${paid}. The vigilante, the gutter, and a meeting nobody attends. 🧾` });
	}
	if (duesOwed > 0) logs.push({ kind: 'bad', text: `Dues of ${fmtMoney(duesOwed, 'NGN')} unpaid. The gateman has started writing your name in a book. 🧾` });
	if (blockedHere) {
		p.vibes = clamp(p.vibes + PROPERTY.dues.blockVibes, 0, 100);
		logs.push({ kind: 'bad', text: `The estate blocked your gate pass: more than ${PROPERTY.dues.blockWeeks} weeks of dues owed. −${Math.abs(PROPERTY.dues.blockVibes)}✨ 🚧` });
	}
	if (units > 0) INCOME.set(p, { units, areas: [...areas], unit: unitLabel });
	// the diaspora FX line: the most valuable house, up in naira, down (or up) in your money
	if (p.phase === 'abroad' && p.currency !== 'NGN' && props.length) {
		const x = [...props].sort((a, b) => b.mark - a.mark)[0];
		const nNow = hpi(x.city, due, ctx.betSalt), nThen = hpi(x.city, due - WEEK_MS, ctx.betSalt);
		const inNaira = nNow / nThen - 1;
		const inLocal = nNow / fxRate(p.currency, due) / (nThen / fxRate(p.currency, due - WEEK_MS)) - 1;
		logs.push({ kind: 'info', text: `Your ${propShort(x)} is ${inNaira >= 0 ? 'up' : 'down'} ${pctText(inNaira)} this week in naira. In ${CURRENCY[p.currency].name} it is ${inLocal >= 0 ? 'up' : 'down'} ${pctText(inLocal)}. Diaspora investing. ${inLocal >= 0 ? '📈' : '📉'}` });
	}
	return income;
}
/** Step 3's own line for rent income: "Alert don land: +₦18,900 from 7 tenants in Mushin. Room 5 paid, then sent a voice note about the gate." A different line each week. */
export function rentIncomeLine(p: PlayerState, _naira: number, local: number): LogLine {
	const n = INCOME.get(p);
	INCOME.delete(p);
	const from = n ? ` from ${n.units} ${n.units === 1 ? 'tenant' : 'tenants'} in ${n.areas.length > 1 ? `${n.areas.slice(0, -1).join(', ')} and ${n.areas[n.areas.length - 1]}` : n.areas[0]}` : ' from your tenants';
	const who = n?.unit || (n && n.units > 1 ? 'One of them' : 'The tenant');
	const flavour = pick([
		`${who} paid. Narration: "rent. abeg the tap".`,
		`${who} paid, then sent a voice note about the gate.`,
		`${who} sent "Happy weekend, Landlord" with a sunflower GIF.`,
		'"Landlord, we thank God." So do you.',
		`${who} sent a Bible verse with it.`,
		n && n.units > 1 ? 'One of them paid in two transfers and a voice note.' : 'It came in two transfers and a voice note.'
	], hash32(`${p.id}:${p.rentDueAt}`) / 2 ** 32);
	return { kind: 'money', text: `Alert don land: +${fmtMoney(local, p.currency)}${from}. ${flavour} 💸` };
}

// ---------- applicants (§2.5), lazily, in propertyTick ----------

/**
 * The k-th arrival in Lagos week W is fixed: type, name and look are secret rolls on (player, house, W, k); its seed is
 * W × SEED_K + k (the spec's W × 64 + k, widened so a TIME_SCALE test server's week can hold every arrival).
 * prop.draw survives unlisting and relisting, so nothing can be rerolled; an applicant your rules turn away is a no-show
 * that still uses up its k. At most 3 waiting (arrivals pause), each gone 48 h ÷ TS after arriving, at most 10 a tick,
 * none while every unit is let. Arrivals that would have come and gone while nobody looked are skipped in one step:
 * they still use up their k (so a late tick neither skips ahead in the sequence nor falls behind it).
 */
export const SEED_K = PROPERTY.letting.seedK;
function arrivals(p: PlayerState, x: Property, upTo: number, ctx: HouseCtx, logs: LogLine[]) {
	if (!x.listing) return;
	// nobody applies to live in a ruin (PROP-1); the board comes down on Saturday
	if (x.condition < PROPERTY.uninhabitable) {
		x.applicants = [];
		return;
	}
	const ts = ts1(ctx);
	const gap = applicantGapMs(x) / ts;
	const expiry = LET.expiryMs / ts;
	// everyone who would have arrived before `floor` was gone by now
	const floor = upTo - expiry;
	if (x.listing.nextAt < floor && freeUnit(p, x) >= 0) {
		const from = x.listing.nextAt;
		const n = Math.ceil((floor - from) / gap);
		const to = from + n * gap;
		const W = lagosWeek(to);
		const inWeek = Math.max(0, Math.ceil((to - Math.max(weekStartOf(W), from)) / gap));
		x.draw = x.draw.week === W && lagosWeek(from) === W ? { week: W, k: x.draw.k + n } : { week: W, k: inWeek };
		x.listing.nextAt = Math.round(to);
	}
	let made = 0;
	for (let guard = 0; guard < 40 && made < LET.perTick; guard++) {
		const at = x.listing.nextAt;
		if (at > upTo) break;
		x.applicants = (x.applicants ?? []).filter((a) => a.expires > at);
		if (freeUnit(p, x) < 0) {
			x.listing.nextAt = Math.round(upTo + gap);
			break;
		}
		if (x.applicants.length >= LET.maxApplicants) {
			x.listing.nextAt = Math.min(...x.applicants.map((a) => a.expires));
			continue;
		}
		const W = lagosWeek(at);
		if (x.draw.week !== W) x.draw = { week: W, k: 0 };
		if (x.draw.k >= SEED_K) {
			x.listing.nextAt = weekStartOf(W + 1);
			continue;
		}
		const k = x.draw.k++;
		x.listing.nextAt = Math.round(at + gap);
		made++;
		const type = tenantType(x, roll(ctx, `app:${p.id}:${x.id}:${W}:${k}`));
		const t = TENANT_TYPES[type];
		const name = pick(TENANT_NAMES, roll(ctx, `appName:${p.id}:${x.id}:${W}:${k}`));
		if ((x.rules ?? []).some((r) => own(LANDLORD_RULES, r)?.filters?.includes(type))) {
			logs.push({ kind: 'info', text: `${name}, ${t.name}, came to see ${propName(x)}, read your rules board and left. 📋` });
			continue;
		}
		// the rent and the ask are fixed when they arrive, like the offer: relisting at a higher ask cannot reprice who is waiting
		const a: Applicant = { seed: W * SEED_K + k, type, name, look: Math.floor(roll(ctx, `appLook:${p.id}:${x.id}:${W}:${k}`) * 2 ** 31), offerWeeks: offerWeeksOf(x), signals: [...t.signals], expires: Math.round(at + expiry), rent: unitRent(p, x, type), ask: x.ask };
		x.applicants.push(a);
		logs.push({ kind: 'info', text: `New applicant for ${propName(x)}: ${name}, ${t.name}. Offers ${a.offerWeeks} weeks upfront. ${a.signals.map(sentence).join(' ')} 🚪` });
	}
	x.applicants = (x.applicants ?? []).filter((a) => a.expires > upTo);
}

// ---------- expiries at their true times: tenants' notices, titles (step 0 and after the loop) ----------

function houseExpiries(p: PlayerState, upTo: number, ctx: HouseCtx, logs: LogLine[]) {
	for (const x of p.props ?? []) {
		for (let u = 0; u < x.units.length; u++) {
			const tn = x.units[u].tenant;
			if (!tn?.notice || tn.notice.until > upTo) continue;
			const n = tn.notice;
			if (n.why === 'ownUse') {
				logs.push({ kind: 'info', text: `${tn.name} has moved out of ${x.units.length > 1 ? `${x.units[u].label}, ` : ''}${propName(x)}. The notice worked. The place is yours again. 🔑` });
				vacateUnit(p, x, u);
				continue;
			}
			const stays = roll(ctx, `notice:${p.id}:${tn.id}:${n.at}`) < 0.5 * relOf(p, x, tn, ctx) + tn.mood / 200;
			if (stays) {
				const owed = tn.arrears;
				tn.arrears = 0;
				tn.notice = null;
				const c = collect(p, x, owed, 'rent', lagosWeek(n.until), ctx);
				if (c.net > 0) p.cash += fromNaira(c.net, p.currency, ctx.now);
				logs.push({ kind: 'money', text: `${tn.name} paid everything the morning the notice ran out${owed ? `: ${fmtMoney(owed, 'NGN')}` : ''}. And stayed. The red biro won. 🖊️` });
			} else {
				const lost = Math.max(0, tn.arrears - tenantUnused(tn, p.rentDueAt));
				logs.push({ kind: 'bad', text: `${tn.name} left when the notice ran out${lost ? `. The ${fmtMoney(lost, 'NGN')} of arrears left with them` : ''}. You got the room back and a story. 🧳` });
				leaveRefund(p, x, tn, ctx, logs);
				vacateUnit(p, x, u);
			}
		}
		if (x.titleReadyAt !== null && x.titleReadyAt <= upTo) {
			const to: Title = x.title === 'receipt' ? 'deed' : 'cofo';
			x.title = to;
			x.titleReadyAt = null;
			logs.push({
				kind: 'good',
				text: to === 'cofo'
					? `Governor's consent on ${propName(x)}: GRANTED. Certificate of Occupancy. It took three days and three visits. In real life, three years. 📜`
					: `${propName(x)}: Deed of Assignment registered at the Deeds Office of Your Dreams. Fourteen signatories, fourteen "transport fares". 📜`
			});
		}
	}
}

// ---------- owning: actions (§2.3, §2.4, §3.2) ----------

/** the Keys card and the milestone, once per life; every buy pushes its card */
function keys(p: PlayerState, x: Property, how: 'bought' | 'remote' | 'fromLandlord' | 'mummy', ctx: HouseCtx, logs: LogLine[], amount: number, from?: string) {
	pushLetter(p, {
		kind: 'keys', at: ctx.now, city: x.city, amount, cur: 'NGN', rentPaid: p.rentPaidNaira ?? 0,
		house: { name: propName(x), area: areaName(x), city: x.city, key: x.key, title: x.title, how },
		line: keysLine({ how, name: propName(x), rentPaid: p.rentPaidNaira ?? 0, from, abroad: CITY_NAME[p.city] })
	});
	if (how !== 'mummy') addMilestone(p, 'firstHome', logs, 'Keys to a home in your name. The landlord era is over. Yours is starting.');
}
/** "a face-me-I-face-you in Mushin": where you live now, for the Keys card */
const fromHere = (p: PlayerState) => fromPhrase(own(ABROAD_HOUSING[p.city], p.housing)?.name ?? '');

function buyHome(p: PlayerState, a: Extract<Action, { type: 'buyHome' }>, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	if (!isNgCity(a.city)) throw new GameError('Houses abroad are coming. For now, Nigeria.');
	if (a.week !== lagosWeek(now)) throw new GameError("This week's listings changed. Reloaded.");
	const l = listingsFor(a.city, a.week)[a.listing];
	if (!l) throw new GameError('No such listing.');
	if ((p.props ?? []).length >= PROPERTY.maxHomes) throw new GameError('Eight houses. Even Alhaji stopped at eight.');
	if ((p.props ?? []).filter((x) => x.city === a.city).length >= PROPERTY.maxPerCity) throw new GameError(`Four houses in ${CITY_NAME[a.city]}. The omo onile have started a group chat about you.`);
	const q = buyQuote(p, l, now, ctx.betSalt);
	if (q.bought) throw new GameError('You already bought that one this week. The agent is still counting.');
	if (p.cash < q.totalLocal) throw new GameError(`Banks of Your Dreams do not do mortgages for this. Pay cash like everybody else: ${fmtMoney(q.totalLocal, p.currency)} with agency and the lawyer${q.premium ? ' and the "accent" premium' : ''}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
	const remote = !q.here;
	const worse = remote ? Math.floor(roll(ctx, `remote:${p.id}:${a.city}:${a.week}:${a.listing}`) * (PROPERTY.remote.condMax + 1)) : 0;
	const from = fromHere(p);
	p.cash -= q.totalLocal;
	p.cooldowns[`buy:${a.city}:${a.week}:${a.listing}`] = now;
	const quirk = QUIRKS[l.quirk];
	const x = newProperty(p, l.key, now, { boughtAt: now, paid: q.total, from: { week: a.week, i: a.listing, quirk: l.quirk }, title: quirk.title, condition: Math.max(0, l.cond - worse) });
	const logs: LogLine[] = [];
	if (quirk.sitting) {
		const n = Math.max(1, Math.round(x.units.length * LET.sitting.share));
		seatTenants(p, x, Array.from({ length: n }, (_, i) => x.units.length - 1 - i), LET.sitting.rent, ctx);
		x.use = 'let';
	}
	refreshMarks(p, ctx);
	const nw = x.mark - q.total;
	const paper = PROP_TITLES[x.title].name;
	logs.push({
		kind: 'money',
		text: remote
			? `Bought ${propName(x)} from ${CITY_NAME[p.city]} by video call: ${fmtMoney(q.totalLocal, p.currency)} with agency, the lawyer and the "accent" premium. Condition on arrival: ${Math.round(x.condition)}. The video said ${l.cond}. The agent says "na filter". 🔑`
			: `Keys collected: ${propName(x)}. ${fmtMoney(q.totalLocal, p.currency)} with agency and the lawyer. ${paper} stamped by the Deeds Office of Your Dreams. The neighbours asked when you will paint THIS HOUSE IS NOT FOR SALE. 🔑`
	});
	logs.push({ kind: 'info', text: `Net worth after: −${fmtMoney(Math.abs(Math.min(0, nw)), 'NGN')} today, the fees and what a quick sale would lose. ${x.title === 'receipt' ? 'Receipt only: perfect the title before anybody will buy it from you.' : 'A house is not a quick flip.'}` });
	if (quirk.sitting) logs.push({ kind: 'info', text: `It came with ${tenantsOf(x).length === 1 ? 'a sitting tenant who "has an arrangement"' : `${tenantsOf(x).length} sitting tenants who "have an arrangement"`} with the old owner: ${fmtMoney(tenantsOf(x)[0]?.rent ?? 0, 'NGN')} a week, until ${satLabel(tenantsOf(x)[0]?.ends ?? now)}. No notice for two Saturdays.` });
	keys(p, x, remote ? 'remote' : 'bought', ctx, logs, q.total, from);
	bump(ctx, remote ? 'buyRemote' : 'buy');
	return logs;
}

/** Buy the place you rent here from your landlord at "family price": refunds in full, the room unchanged, a compound's neighbours become your tenants. */
function buyMyRental(p: PlayerState, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	const c = p.city;
	const lease = p.leases?.[c];
	if (!lease || !isNgCity(c)) throw new GameError(isNgCity(c) ? 'You do not rent here. Nothing to buy from a landlord.' : 'Houses abroad are coming. For now, Nigeria. Your landlord here is not selling.');
	const L = landlordOf(lease.landlord);
	if (lease.arrears > 0) throw new GameError(`${cap1(L.short)}'s boys are at the gate. Clear ${fmtMoney(lease.arrears, lease.cur)} first.`);
	if (lease.notice) throw new GameError(`${cap1(L.short)} has already given notice. No sale now.`);
	if ((p.props ?? []).length >= PROPERTY.maxHomes) throw new GameError('Eight houses. Even Alhaji stopped at eight.');
	if ((p.props ?? []).filter((x) => x.city === c).length >= PROPERTY.maxPerCity) throw new GameError(`Four houses in ${CITY_NAME[c]}. The omo onile have started a group chat about you.`);
	const q = familyQuote(p, now, ctx.betSalt);
	if (!q) throw new GameError('Your landlord is not selling this one.');
	if (p.cash < q.totalLocal) throw new GameError(`"Family price" is ${fmtMoney(q.totalLocal, p.currency)} with agency and the lawyer. ${cap1(L.short)} does not do instalments. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
	const logs: LogLine[] = [];
	p.cash -= q.totalLocal;
	endLeaseIn(p, c, 'buy', ctx, logs);
	const x = newProperty(p, q.key, now, { boughtAt: now, paid: q.total, from: null, title: 'deed', condition: PROPERTY.familyPrice.cond, use: 'self' });
	p.residence[c] = x.id;
	// the room is unchanged: same shell, same key (T1, T3: rooms[c] is the live state)
	p.housing = x.shell;
	const compound = x.units.length > 1;
	if (compound) seatTenants(p, x, Array.from({ length: x.units.length - 1 }, (_, i) => i + 1), 1, ctx);
	refreshMarks(p, ctx);
	const pr = pronOf(L);
	logs.unshift({
		kind: 'money',
		text: compound
			? `You bought the whole compound from ${L.short} at "family price": ${fmtMoney(q.totalLocal, p.currency)} with agency and the lawyer. Your neighbours are now your tenants. Mama Ronke asked if rent will reduce. It will not. 🔑`
			: `${cap1(L.short)} sold you the ${propName(x).split(',')[0].toLowerCase()} you rent, at "family price": ${fmtMoney(q.totalLocal, p.currency)} with agency and the lawyer. ${cap1(pr.he)} refunded your caution in full. Witnesses say ${pr.his} hand shook. 🔑`
	});
	logs.push({ kind: 'info', text: `Net worth after: −${fmtMoney(Math.max(0, q.total - x.mark), 'NGN')} today, the fees, the 15 % and what a quick sale would lose. That is what "family price" means.` });
	keys(p, x, 'fromLandlord', ctx, logs, q.total);
	bump(ctx, 'buyRental');
	return logs;
}

/** Move into a house you own here: the lease ends with refunds, another house you live in is stored, your finishes come back. */
function moveIn(p: PlayerState, x: Property, ctx: HouseCtx): LogLine[] {
	if (x.city !== p.city) throw new GameError(`${propName(x)} is in ${CITY_NAME[x.city]}. Travel there first.`);
	if (isResidence(p, x)) throw new GameError('You already live there.');
	if (x.use === 'mummy') throw new GameError('Mummy lives there. Find your own house.');
	const t0 = x.units[0]?.tenant;
	if (t0) throw new GameError(`${t0.name}'s lease ends ${satLabel(t0.ends)}. Serve notice or wait.`);
	const lease = p.leases?.[p.city];
	if (lease && lease.arrears > 0) throw new GameError(`${cap1(landlordOf(lease.landlord).short)}'s boys are at the gate. Clear ${fmtMoney(lease.arrears, lease.cur)} first.`);
	const logs: LogLine[] = [];
	if (x.use === 'family') {
		p.pressure = clamp(p.pressure + PROPERTY.family.moveIn, 0, 100);
		logs.push({ kind: 'info', text: `Uncle Dayo left. Slowly. With your extension box. +${PROPERTY.family.moveIn}📞` });
	}
	if (x.listing && x.units.length === 1) {
		x.listing = null;
		x.applicants = [];
	}
	const kept = !!x.room;
	occupy(p, x, ctx, logs);
	logs.unshift({ kind: 'info', text: `Moved into your own ${propName(x)}. No rent. ${kept ? 'The finishes you left are still on the walls.' : 'The walls are the builder\'s colours. They are yours to change now.'} 🏠` });
	logs.push(...claimChecklist(p));
	return logs;
}

/** Sell at today's quick-sale value: held 3 days ÷ TS, a deed or better, not mid-perfecting. Tenants pass to the buyer. */
function sellHome(p: PlayerState, x: Property, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	const minHold = PROPERTY.minHoldMs / ts1(ctx);
	if (now - x.boughtAt < minHold) throw new GameError(`The ink on the deed is still wet. You can sell from ${lagosDate(Math.ceil(x.boughtAt + minHold))}.`);
	if (x.title === 'receipt') throw new GameError('No buyer touches a receipt. Perfect the title first.');
	if (x.titleReadyAt !== null) throw new GameError(`The lawyer is still at the Deeds Office with your file, till ${lagosDate(x.titleReadyAt)}. Sell after.`);
	if ((x.owedTenants ?? 0) > 0) throw new GameError(`You owe ${propName(x)}'s old tenants ${fmtMoney(x.owedTenants ?? 0, 'NGN')} of advance. The buyer's lawyer found out. Pay them first.`);
	const proceeds = quickSale(x, now, ctx.betSalt, p.rentDueAt);
	const local = fromNaira(proceeds, p.currency, now);
	const logs: LogLine[] = [];
	if (isResidence(p, x)) {
		delete p.residence[x.city];
		if (x.city === p.city) {
			p.housing = homeKeyOf(p, p.city);
			logs.push(...rehome(p, { now }));
			logs.push({ kind: 'info', text: `You are now ${nowLiving(housingName(p.city, p.housing))} until you find a place. 🧳` });
		}
	}
	if (x.use === 'mummy') {
		p.pressure = clamp(p.pressure + PROPERTY.mummy.out, 0, 100);
		logs.push({ kind: 'bad', text: `You sold the house with Mummy in it. "You have done what?" The whole family heard. +${PROPERTY.mummy.out}📞 😶` });
	} else if (x.use === 'family') {
		p.pressure = clamp(p.pressure + PROPERTY.family.out, 0, 100);
		logs.push({ kind: 'bad', text: `Uncle Dayo is out: you sold the house under him. The family group renamed itself "Those Who Remember Where They Came From". +${PROPERTY.family.out}📞` });
	}
	p.props = p.props.filter((y) => y !== x);
	for (const k of Object.keys(p.cooldowns)) if (k === `secret:bayo:${x.id}` || k.startsWith(`secret:skim:${x.id}:`) || k === `mgr:${x.id}` || (k.startsWith('audit:') && k.endsWith(`:${x.id}`))) delete p.cooldowns[k];
	if (p.pendingEvent?.prop === x.id) p.pendingEvent = null;
	p.cash += local;
	const gain = x.paid > 0 ? proceeds / x.paid - 1 : 0;
	const tenants = tenantsOf(x).length;
	logs.unshift({ kind: 'money', text: `Sold ${propName(x)} for ${fmtMoney(local, p.currency)} after the agent and the "omo onile release fee". ${gain >= 0 ? '+' : '−'}${Math.abs(Math.round(gain * 100))} % since you bought.${tenants ? ` ${tenants === 1 ? 'The tenant comes' : `The ${tenants} tenants come`} with it.` : ''} 🤝` });
	bump(ctx, 'sell');
	return logs;
}

function repairHome(p: PlayerState, x: Property, ctx: HouseCtx): LogLine[] {
	if (x.condition >= 99.5) throw new GameError('Nothing to repair. The caretaker is disappointed.');
	const cost = repairCost(x, ctx.now, ctx.betSalt);
	const local = fromNaira(cost, p.currency, ctx.now);
	if (p.cash < local) throw new GameError(`The repair is ${fmtMoney(local, p.currency)}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
	p.cash -= local;
	const from = Math.round(x.condition);
	x.condition = 100;
	x.repairedWeek = lagosWeek(ctx.now);
	for (const tn of tenantsOf(x)) tn.mood = clamp(tn.mood + PROPERTY.repairMood, 0, 100);
	book(x, lagosWeek(ctx.now), 0, cost);
	return [{ kind: 'money', text: `Repaired ${propName(x)} from ${from} to 100: ${fmtMoney(local, p.currency)}. New louvres, a roof that is a roof, and a caretaker who has stopped selling things.${tenantsOf(x).length ? ' The tenants noticed.' : ''} 🔨` }];
}

/** start perfecting the title (receipt → deed 2 days, deed → C of O 3 days, ÷ TS); its fee from cash */
function startPerfect(p: PlayerState, x: Property, ctx: HouseCtx): LogLine[] {
	if (x.title === 'cofo') throw new GameError('Already a C of O. The Governor has nothing left to consent to.');
	if (x.titleReadyAt !== null) throw new GameError(`The lawyer is already at the Deeds Office with your file, till ${lagosDate(x.titleReadyAt)}.`);
	const q = titleQuote(x, ctx.now, ctx.betSalt)!;
	const local = fromNaira(q.cost, p.currency, ctx.now);
	if (p.cash < local) throw new GameError(`The lawyer wants ${fmtMoney(local, p.currency)} before going anywhere. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
	p.cash -= local;
	x.titleReadyAt = Math.round(ctx.now + q.ms / ts1(ctx));
	book(x, lagosWeek(ctx.now), 0, q.cost);
	return [{
		kind: 'money',
		text: q.to === 'deed'
			? `Perfecting the title on ${propName(x)}: ${fmtMoney(local, p.currency)} to the Deeds Office of Your Dreams. Fourteen signatories to find. Ready ${lagosDate(x.titleReadyAt)}. 📜`
			: `Applied for the Governor's consent of Your Dreams on ${propName(x)}: ${fmtMoney(local, p.currency)}. "Six weeks", which is never six weeks. Ready ${lagosDate(x.titleReadyAt)}. 📜`
	}];
}

function paintSign(p: PlayerState, x: Property, ctx: HouseCtx): LogLine[] {
	if (x.sign) throw new GameError('Already stencilled. In red. Twice.');
	const local = fromNaira(PROPERTY.sign, p.currency, ctx.now);
	if (p.cash < local) throw new GameError(`The painter wants ${fmtMoney(local, p.currency)}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
	p.cash -= local;
	x.sign = true;
	bump(ctx, 'sign');
	return [{ kind: 'money', text: `THIS HOUSE IS NOT FOR SALE, stencilled in red on the gate of ${propName(x)}: ${fmtMoney(local, p.currency)}. The fake listings will have to try harder. 🖌️` }];
}

/** the Mummy, family and vacant switch, shared by homeUse and the events; returns the lines */
function setUse(p: PlayerState, x: Property, use: 'vacant' | 'family' | 'mummy', ctx: HouseCtx, viaEvent: boolean): LogLine[] {
	const logs: LogLine[] = [];
	if (isResidence(p, x)) vacate(p, x.city);
	const was = x.use;
	if (was === use) return logs;
	if (x.listing) {
		x.listing = null;
		x.applicants = [];
	}
	if (was === 'mummy') {
		p.pressure = clamp(p.pressure + PROPERTY.mummy.out, 0, 100);
		logs.push({ kind: 'bad', text: `You moved Mummy out of your ${propShort(x)}. "You have done what?" The whole family heard. +${PROPERTY.mummy.out}📞 😶` });
	} else if (was === 'family' && !viaEvent) {
		p.pressure = clamp(p.pressure + PROPERTY.family.out, 0, 100);
		logs.push({ kind: 'bad', text: `Uncle Dayo is out of your ${propShort(x)}. The family group renamed itself "Those Who Remember Where They Came From". +${PROPERTY.family.out}📞` });
	}
	x.use = use;
	if (use === 'family') {
		// the family thanks you once per house: moving in on him (+10) and handing it back again is not a pressure tap
		const first = !p.cooldowns[`dayo:${x.id}`];
		p.cooldowns[`dayo:${x.id}`] = 1;
		if (!viaEvent && first) {
			p.pressure = clamp(p.pressure + PROPERTY.family.in, 0, 100);
			logs.push({ kind: 'info', text: `Uncle Dayo moved into your ${propShort(x)}. No rent. He prayed for you, loudly, in your parlour. −${Math.abs(PROPERTY.family.in)}📞 🙏` });
		} else if (!viaEvent) logs.push({ kind: 'info', text: `Uncle Dayo is back in your ${propShort(x)}, with the same generator. The family thanked you the first time. They will not thank you twice. 🙏` });
	} else if (use === 'mummy') {
		logs.push({ kind: 'good', text: `Mummy moved into your ${propShort(x)}. She has already rearranged the kitchen and the family group chat. The "landlord increased rent" call can never come again. 🏠` });
		bump(ctx, 'mummy');
		if (!p.cooldowns.mummyLetter) {
			p.cooldowns.mummyLetter = ctx.now;
			pushLetter(p, { kind: 'keys', at: ctx.now, city: x.city, cur: 'NGN', rentPaid: p.rentPaidNaira ?? 0, house: { name: propName(x), area: areaName(x), city: x.city, key: x.key, title: x.title, how: 'mummy' }, line: keysLine({ how: 'mummy', name: propName(x), rentPaid: p.rentPaidNaira ?? 0 }) });
		}
	} else if (use === 'vacant' && was !== 'mummy' && was !== 'family') logs.push({ kind: 'info', text: `${propName(x)} is locked up. The caretaker has the key and your trust. 🔒` });
	return logs;
}
function homeUse(p: PlayerState, x: Property, use: 'vacant' | 'family' | 'mummy', ctx: HouseCtx): LogLine[] {
	if (tenantsOf(x).length) throw new GameError('Tenants live there. Their leases come first.');
	if (x.listing) throw new GameError('It is on the market. Unlist it first.');
	if (isResidence(p, x) && p.city === x.city) throw new GameError('You live there. Move out first.');
	if (x.use === use) throw new GameError(use === 'mummy' ? 'Mummy already lives there.' : use === 'family' ? 'Uncle Dayo already lives there.' : 'It is already locked up.');
	if (use === 'mummy' && (p.props ?? []).some((y) => y.use === 'mummy')) throw new GameError('Mummy already has a house. She is not moving twice.');
	return setUse(p, x, use, ctx, false);
}

// ---------- letting: actions (§2.5) ----------

function listHome(p: PlayerState, x: Property, a: Extract<Action, { type: 'listHome' }>, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	if (x.use === 'mummy') throw new GameError('Mummy lives there. She is not a tenant.');
	if (x.use === 'family') throw new GameError('Uncle Dayo lives there. Send him out first.');
	// PROP-1: no letting a house about to fall down, and no new tenants while old ones are owed their advance
	if (fallingDown(p, x)) throw new GameError(`${propName(x)} is at condition ${Math.round(x.condition)}. By Saturday nobody could live there. Repair it first.`);
	const debt = tenantDebt(p);
	if (debt > 0) throw new GameError(`You owe old tenants ${fmtMoney(debt, 'NGN')} of advance. No agent will list for you until it is paid.`);
	const res = isResidence(p, x);
	if (res && p.city === x.city && x.units.length === 1) throw new GameError('You live there. Move out first.');
	if (!LET.asks.includes(a.ask)) throw new GameError('Ask 85, 100, 115 or 130 % of market.');
	const rules = [...new Set(a.rules)];
	if (rules.length > LET.maxRules || rules.some((r) => !own(LANDLORD_RULES, r))) throw new GameError(`Up to ${LET.maxRules} rules from the board. ${RULES_LINE}`);
	if (a.manager !== 'agent' && a.manager !== 'family') throw new GameError('The agent or Uncle Bayo.');
	if (freeUnit(p, x) < 0 && !(res && p.city !== x.city)) throw new GameError('Every unit is let. Nothing to list.');
	const logs: LogLine[] = [];
	const oldGap = applicantGapMs(x) / ts1(ctx);
	if (a.manager !== x.manager) logs.push(...setManager(p, x, a.manager, ctx));
	if (res && p.city !== x.city) {
		vacate(p, x.city);
		logs.push({ kind: 'info', text: 'The agent is showing it bare. Your things are at Mummy\'s.' });
	}
	const relist = !!x.listing;
	x.ask = a.ask;
	x.rules = rules;
	if (!relist) {
		x.listing = { since: now, nextAt: Math.round(now + applicantGapMs(x) / ts1(ctx)) };
		x.applicants = [];
	} else if (x.listing) {
		// new terms on the board: the next applicant comes one new gap after the last one, never sooner than now, so a high
		// ask put up just before an arrival waits like a high ask (and who already waits keeps the rent they came for)
		x.listing.nextAt = Math.round(Math.max(now, x.listing.nextAt - oldGap + applicantGapMs(x) / ts1(ctx)));
	}
	if (!isResidence(p, x)) x.use = 'let';
	const gapH = applicantGapMs(x) / 3_600_000;
	const who = x.manager === 'family' ? 'Uncle Bayo' : 'Trust Me Estates & Co.';
	logs.unshift({ kind: 'info', text: relist ? `New terms on the board for ${propName(x)}: ${a.ask} % of market${rules.length ? `, ${rules.map((r) => LANDLORD_RULES[r].name).join(', ')}` : ''}. 📋` : `Listed ${propName(x)} at ${a.ask} % of market through ${who.replace(/\.$/, '')}${rules.length ? `. Rules: ${rules.map((r) => LANDLORD_RULES[r].name).join(', ')}` : ''}. Applicants about every ${gapH >= 1.5 ? `${Math.round(gapH)} h` : `${Math.round(gapH * 60)} min`}${ctx.timeScale > 1 ? ' (game time)' : ''}. 📋` });
	return logs;
}
function unlistHome(p: PlayerState, x: Property): LogLine[] {
	if (!x.listing) throw new GameError('It is not on the market.');
	x.listing = null;
	const gone = (x.applicants ?? []).length;
	x.applicants = [];
	if (!tenantsOf(x).length && !isResidence(p, x) && x.use === 'let') x.use = 'vacant';
	return [{ kind: 'info', text: `${propName(x)} is off the market.${gone ? ` ${gone === 1 ? 'The applicant went' : `The ${gone} applicants went`} elsewhere.` : ''} The agent took the TO LET board and left the nail. 📋` }];
}
function pickTenant(p: PlayerState, x: Property, seed: number, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	const a = (x.applicants ?? []).find((y) => y.seed === seed && y.expires > now);
	if (!a) throw new GameError('That applicant has gone. Lagos does not wait.');
	const u = freeUnit(p, x);
	if (u < 0) throw new GameError('Every unit is let.');
	// PROP-1: an advance for a house that falls down on Saturday, or while old tenants are still owed theirs, is refused
	if (fallingDown(p, x)) throw new GameError(`${propName(x)} is at condition ${Math.round(x.condition)}. ${a.name} took one look at the roof and left. Repair it first.`);
	const debt = tenantDebt(p);
	if (debt > 0) throw new GameError(`You owe old tenants ${fmtMoney(debt, 'NGN')} of advance. ${a.name} heard about it. Pay them first.`);
	const rent = a.rent ?? unitRent(p, x, a.type);
	const advance = rent * a.offerWeeks;
	const W = lagosWeek(now);
	const c = collect(p, x, advance, 'advance', W, ctx);
	p.cash += fromNaira(c.net, p.currency, now);
	x.applicants = x.applicants.filter((y) => y !== a);
	const src: [number, number] = [Math.floor(a.seed / SEED_K), a.seed % SEED_K];
	x.units[u].tenant = {
		id: p.nextTenantId++, type: a.type, name: a.name, look: a.look, src, rent, since: now, paidUntil: p.rentDueAt + a.offerWeeks * WEEK_MS, paid: advance,
		ends: p.rentDueAt + (termOf(x) - 1) * WEEK_MS, arrears: 0, mood: LET.moodStart, notice: null, rise: null, signals: [...a.signals], ask: a.ask ?? x.ask
	};
	if (!isResidence(p, x)) x.use = 'let';
	if (freeUnit(p, x) < 0) x.applicants = [];
	const logs: LogLine[] = [{
		kind: 'money',
		text: `${a.name} moved into ${x.units.length > 1 ? `${x.units[u].label} of ` : ''}${propName(x)}. ${fmtMoney(rent, 'NGN')} a week. ${x.manager === 'family' ? `Uncle Bayo collected the advance and sent ${fmtMoney(c.net, 'NGN')} after "transport"` : `Advance ${fmtMoney(advance, 'NGN')}; agent ${fmtMoney(c.fee, 'NGN')}`}. You are now somebody's landlord. Behave. 🔑`
	}];
	addMilestone(p, 'landlord', logs, 'Landlord. You have become what you feared, with better manners.');
	bump(ctx, 'letStart');
	return logs;
}
function passApplicant(x: Property, seed: number, now: number): LogLine[] {
	const a = (x.applicants ?? []).find((y) => y.seed === seed && y.expires > now);
	if (!a) throw new GameError('That applicant has gone. Lagos does not wait.');
	x.applicants = x.applicants.filter((y) => y !== a);
	return [{ kind: 'info', text: `You passed on ${a.name}. They said "God dey" and meant it both ways. 🚪` }];
}
/** your quit notice on a tenant: arrears or holding over 3 days; own use 7 days with the unused advance refunded now */
function serveNotice(p: PlayerState, x: Property, u: number, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	const tn = x.units[u]?.tenant;
	if (!tn) throw new GameError('Nobody lives in that unit.');
	if (tn.notice) throw new GameError(`${tn.name} already has your notice, till ${lagosDate(tn.notice.until)}.`);
	if (tn.sitting) {
		const okAt = nextRentDue(tn.since) + (LET.sitting.noNoticeWeeks - 1) * WEEK_MS;
		if (now < okAt) throw new GameError(`${tn.name} "has an arrangement" with the old owner. The lawyer says wait till ${satLabel(okAt)}.`);
	}
	const arrears = tn.arrears > 0 || p.rentDueAt > tn.ends;
	const refund = arrears ? 0 : tenantUnused(tn, p.rentDueAt);
	const fee = fromNaira(LET.notice.fee, p.currency, now);
	const back = fromNaira(refund, p.currency, now);
	if (p.cash < fee + back) throw new GameError(`The lawyer wants ${fmtMoney(fee, p.currency)}${back ? `, and ${tn.name}'s unused advance of ${fmtMoney(back, p.currency)} goes back with the notice` : ''}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
	p.cash -= fee + back;
	if (refund) {
		tn.paidUntil = p.rentDueAt;
		tn.paid = Math.max(0, tn.paid - refund);
	}
	const until = Math.round(now + (arrears ? LET.notice.arrearsMs : LET.notice.ownUseMs) / ts1(ctx));
	tn.notice = { at: now, until, why: arrears ? 'arrears' : 'ownUse' };
	for (const o of tenantsOf(x)) if (o !== tn) o.mood = clamp(o.mood + LET.notice.otherMood, 0, 100);
	book(x, lagosWeek(now), 0, LET.notice.fee + refund);
	bump(ctx, 'quitServed');
	return [{ kind: 'bad', text: `You served a quit notice on ${tn.name}${x.units.length > 1 ? ` in ${x.units[u].label}` : ''}: out by ${lagosDate(until)}${refund ? `, with ${fmtMoney(back, p.currency)} of unused advance back` : arrears && tn.arrears ? ` unless ${fmtMoney(tn.arrears, 'NGN')} lands first` : ''}. Lawyer ${fmtMoney(fee, p.currency)}. You are now the one with the red biro. 🖊️` }];
}
function tenantAction(p: PlayerState, x: Property, a: Extract<Action, { type: 'tenant' }>, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	const tn = x.units[a.unit]?.tenant;
	if (!tn) throw new GameError('Nobody lives in that unit.');
	switch (a.do) {
		case 'remind': {
			if (tn.arrears <= 0) throw new GameError(`${tn.name} owes nothing. Reminding them would be rude, even for a landlord.`);
			const today = lagosDay(now);
			if (p.cooldowns[`remind:${tn.id}`] === today) throw new GameError(`You reminded ${tn.name} today already. Even landlords sleep.`);
			p.cooldowns[`remind:${tn.id}`] = today;
			tn.mood = clamp(tn.mood + LET.remind.mood, 0, 100);
			if (roll(ctx, `remind:${p.id}:${tn.id}:${today}`) < LET.remind.chance * relOf(p, x, tn, ctx)) {
				const owed = tn.arrears;
				tn.arrears = 0;
				const c = collect(p, x, owed, 'rent', lagosWeek(now), ctx);
				p.cash += fromNaira(c.net, p.currency, now);
				return [{ kind: 'money', text: `${tn.name} paid the ${fmtMoney(owed, 'NGN')} after your "gentle reminder". You got ${fmtMoney(fromNaira(c.net, p.currency, now), p.currency)} after ${x.manager === 'family' ? 'Uncle Bayo' : 'the agent'}. 📲` }];
			}
			return [{ kind: 'info', text: `You reminded ${tn.name}. They replied "I'm coming" at 11:58 pm. ${LET.remind.mood} mood. 📲` }];
		}
		case 'forgive': {
			if (tn.arrears <= 0) throw new GameError(`${tn.name} owes nothing to forgive.`);
			const owed = tn.arrears;
			tn.arrears = 0;
			tn.mood = clamp(tn.mood + LET.forgiveMood, 0, 100);
			return [{ kind: 'info', text: `You forgave ${tn.name} ${fmtMoney(owed, 'NGN')}. They told the whole compound you are "not like other landlords". +${LET.forgiveMood} mood. 🙏` }];
		}
		case 'notice':
			return serveNotice(p, x, a.unit, ctx);
		case 'renew': {
			const rise = a.rise ?? 0;
			if (!(LET.rises as readonly number[]).includes(rise)) throw new GameError('A rise of 0, 5, 10 or 20 %.');
			tn.rise = rise as Rise;
			delete tn.release;
			return [{ kind: 'info', text: `Offered ${tn.name} a renewal at +${rise} % from ${satLabel(Math.max(tn.ends, p.rentDueAt))}. ${rise >= 10 ? 'They went quiet.' : 'They said they will "think about it".'} 📝` }];
		}
		case 'release': {
			tn.release = true;
			tn.rise = null;
			return [{ kind: 'info', text: `${tn.name} will leave at the end of the term, ${satLabel(Math.max(tn.ends, p.rentDueAt))}. No renewal. 📝` }];
		}
	}
}
function setManager(p: PlayerState, x: Property, manager: Manager, ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	if (manager !== 'agent' && manager !== 'family') throw new GameError('The agent or Uncle Bayo.');
	if (x.manager === manager) throw new GameError(manager === 'family' ? 'Uncle Bayo already manages it. He has told everybody.' : 'The agent already manages it.');
	// after an audit the choice (confront, fire, keep) is answered on the phone, not dodged here (exploits review, finding 4)
	if (p.pendingEvent?.key === 'bayoReveal' && p.pendingEvent.prop === x.id) throw new GameError('Uncle Bayo is waiting by the phone about this house. Answer him first.');
	const last = p.cooldowns[`mgr:${x.id}`] ?? 0;
	const gap = PROPERTY.managerGapMs / ts1(ctx);
	if (last && now < last + gap) throw new GameError(`You changed managers this week. Let the dust settle till ${lagosDate(last + gap)}.`);
	x.manager = manager;
	x.managerSince = now;
	p.cooldowns[`mgr:${x.id}`] = now;
	if (manager === 'family') {
		bayoHonesty(p, x, ctx);
		return [{ kind: 'info', text: `Uncle Bayo now manages ${propName(x)}. Retired. Knows people at the Ministry. Has a car fund. No relation to the proof-of-funds Mr Bayo. Probably. About 5 % "transport money", no finder fee. The family is quieter. 👴🏾` }];
	}
	// taking the keys back from Uncle Bayo is firing him, whichever button you press: the same +15 as the reveal's "Fire"
	p.pressure = clamp(p.pressure + PROPERTY.bayo.fire, 0, 100);
	return [{ kind: 'info', text: `Trust Me Estates & Co. now manages ${propName(x)}. 10 % of everything, and receipts. Uncle Bayo has been told. The family group renamed itself "Those Who Remember Where They Came From". +${PROPERTY.bayo.fire}📞 🧾` }];
}
/** the Uncle Bayo reveal: the card, then (if the phone is free) the choice */
function reveal(p: PlayerState, x: Property, ctx: HouseCtx, logs: LogLine[], visit: boolean) {
	const b = bayoBooks(p, x, ctx.now);
	const lawyerDear = !visit && b.found > b.said && PROPERTY.audit.lawyer > b.found - b.said;
	const camry = b.share >= 0.2;
	pushLetter(p, { kind: 'bayo', at: ctx.now, city: x.city, amount: b.found, cur: 'NGN', bayo: { said: b.said, found: b.found, weeks: b.weeks, ...(camry ? { camry: true } : {}) }, line: bayoLine(b.said, b.found, camry) });
	logs.push({
		kind: b.found > b.said ? 'bad' : 'good',
		text: b.found > b.said
			? `UNCLE BAYO SAYS ${fmtMoney(b.said, 'NGN')}. THE LAWYER FOUND ${fmtMoney(b.found, 'NGN')} over ${b.weeks} weeks on ${propName(x)}.${visit ? ` ${x.units.length > 1 ? 'Room 2' : 'The flat'} has a tenant Uncle Bayo said left in August. The tenant has a receipt. Signed: Uncle Bayo.` : ''}${camry ? ' The saloon is explained.' : ''}${lawyerDear ? ' The lawyer cost more than Uncle took. Family business.' : ''} 🧾`
			: `The lawyer found exactly what Uncle Bayo reported: ${fmtMoney(b.said, 'NGN')} over ${b.weeks} weeks. You feel bad for suspecting him. Slightly. 🧾`
	});
	if (!p.pendingEvent && b.found > b.said) {
		const def = HOUSE_EVENTS.find((e) => e.key === 'bayoReveal')!;
		p.pendingEvent = { key: def.key, text: fillEvent(def.text, { area: areaName(x) }), askNaira: 0, options: def.options.map((o) => ({ key: o.key, label: o.label })), at: ctx.now, prop: x.id };
		logs.push({ kind: 'event', text: `Message: ${p.pendingEvent.text}` });
	}
}
function audit(p: PlayerState, x: Property, how: 'call' | 'lawyer' | 'visit', ctx: HouseCtx): LogLine[] {
	const { now } = ctx;
	if (x.manager !== 'family') throw new GameError('The agent sends receipts. Uncle Bayo sends voice notes. Audit Uncle Bayo.');
	if (how !== 'call' && how !== 'lawyer' && how !== 'visit') throw new GameError('Call, the lawyer, or a visit.');
	const k = `audit:${how}:${x.id}`;
	const gap = PROPERTY.audit.gapMs / ts1(ctx);
	if ((p.cooldowns[k] ?? 0) && now < p.cooldowns[k] + gap) throw new GameError(`You already audited Uncle Bayo by ${how === 'call' ? 'phone' : how} this week. He has noticed.`);
	if (how === 'visit' && !isHere(p, x.city, now)) throw new GameError(`A visit means a visit. You are not in ${CITY_NAME[x.city]}.`);
	const fee = fromNaira(PROPERTY.audit[how], p.currency, now);
	if (p.cash < fee) throw new GameError(`${how === 'lawyer' ? 'The Lawyer of Your Dreams' : 'The call'} costs ${fmtMoney(fee, p.currency)}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
	p.cash -= fee;
	p.cooldowns[k] = now;
	bump(ctx, 'audit');
	const logs: LogLine[] = [];
	if (how === 'call') {
		const b = bayoBooks(p, x, now);
		const off = b.share > PROPERTY.audit.callShare && roll(ctx, `call:${p.id}:${x.id}:${lagosDay(now)}`) < PROPERTY.audit.callChance;
		logs.push({ kind: 'info', text: off ? `You called Uncle Bayo about ${propName(x)}: ${fmtMoney(fee, p.currency)} of airtime. Something is off. He said "network is bad" four times. 📞` : `You called Uncle Bayo about ${propName(x)}: ${fmtMoney(fee, p.currency)} of airtime. He sounded fine. Too fine. 📞` });
		return logs;
	}
	logs.push({ kind: 'money', text: how === 'lawyer' ? `The Lawyer of Your Dreams went through four weeks of ${propName(x)}: ${fmtMoney(fee, p.currency)}.` : `You visited ${propName(x)} yourself and counted the tenants.` });
	reveal(p, x, ctx, logs, how === 'visit');
	return logs;
}

// ---------- events (§4.2, §4.3) ----------

const HOUSE_REQUIRES: ReadonlySet<string> = new Set(['renter', 'owner', 'landlord', 'vacantOwner', 'bayo']);
export const isHouseEvent = (e: Pick<EventDef, 'requires'>) => !!e.requires && HOUSE_REQUIRES.has(e.requires);
export interface HouseTarget {
	prop?: number;
	unit?: number;
	/** naira minor (bayoRoof) */
	amount?: number;
	vars: Record<string, string>;
}
/** {area} {unit} {name} {amount} {n} */
export const fillEvent = (text: string, vars: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? vars[k] : m));
/** who and what a house event is about; empty when it cannot happen to you now (PROPERTY-SPEC §4.2) */
function eventTargets(p: PlayerState, e: EventDef, ctx: Pick<HouseCtx, 'now' | 'betSalt'>): HouseTarget[] {
	const props = p.props ?? [];
	switch (e.requires) {
		case 'renter': {
			const lease = p.leases?.[p.city];
			if (!lease || lease.notice || lease.arrears > 0 || !isNgCity(p.city)) return [];
			if (e.landlords && !e.landlords.includes(lease.landlord)) return [];
			if (e.key === 'rentReview' && rankOf(p.city, lease.key) < 2) return [];
			return [{ vars: { landlord: landlordOf(lease.landlord).short } }];
		}
		case 'owner':
			return props.filter((x) => x.title !== 'cofo' && !(e.key === 'notForSale' && x.sign)).map((x) => ({ prop: x.id, vars: { area: areaName(x) } }));
		case 'vacantOwner':
			if (e.key === 'mummyMoveIn' && props.some((x) => x.use === 'mummy')) return [];
			return props
				.filter((x) => !tenantsOf(x).length && !x.listing && (x.use === 'vacant' || (isResidence(p, x) && p.city !== x.city)))
				// Uncle Dayo's "two weeks" happen once per house: the −15 is a thank-you, not a tap (exploits review, finding 2)
				.filter((x) => e.key !== 'familySquat' || !p.cooldowns?.[`dayo:${x.id}`])
				.map((x) => ({ prop: x.id, vars: { area: areaName(x) } }));
		case 'landlord': {
			const out: HouseTarget[] = [];
			for (const x of props) {
				const ts = tenantsOf(x);
				if (!ts.length) continue;
				if (e.compound) {
					if (x.units.length > 1 && !x.meters) out.push({ prop: x.id, vars: { area: areaName(x), n: String(ts.length) } });
					continue;
				}
				x.units.forEach((u, i) => {
					if (u.tenant && !u.tenant.notice) out.push({ prop: x.id, unit: i, vars: { area: areaName(x), unit: x.units.length > 1 ? u.label : `your ${propShort(x)}`, name: u.tenant.name, n: String(ts.length) } });
				});
			}
			return out;
		}
		case 'bayo':
			return props
				.filter((x) => x.manager === 'family' && (x.use === 'let' || tenantsOf(x).length > 0))
				.filter((x) => (e.key === 'bayoCamry' ? bayoHonesty(p, x, ctx) < 0.6 : e.key === 'bayoRoof' ? x.condition < 70 : true))
				.map((x) => {
					// the true repair × (2 − h), with a secret ±10 % so the ask alone does not give his honesty away; to ₦1,000
					const jitter = 0.9 + 0.2 * roll(ctx, `roof:${p.id}:${x.id}:${lagosWeek(ctx.now)}`);
					const amount = e.key === 'bayoRoof' ? Math.max(100_000, Math.round((repairCost(x, ctx.now, ctx.betSalt) * (2 - bayoHonesty(p, x, ctx)) * jitter) / 100_000) * 100_000) : undefined;
					return { prop: x.id, amount, vars: { area: areaName(x), ...(amount ? { amount: fmtMoney(amount, 'NGN') } : {}) } };
				});
	}
	return [];
}
/** the event pool filter (engine): property events need a target, wait out the weekly cap; Mummy's house ends the rent ask */
export function eventEligible(p: PlayerState, e: EventDef, ctx: Pick<HouseCtx, 'now' | 'betSalt'>): boolean {
	if (e.key === 'landlord' && (p.props ?? []).some((x) => x.use === 'mummy')) return false;
	if (!isHouseEvent(e)) return true;
	if (!(e.weight > 0)) return false;
	if ((p.cooldowns?.propEventAt ?? 0) > ctx.now) return false;
	return eventTargets(p, e, ctx).length > 0;
}
/** omo onile come three times as often for a receipt */
export function eventWeight(p: PlayerState, e: EventDef): number {
	if (e.key === 'omoOnileHouse' && (p.props ?? []).some((x) => x.title === 'receipt')) return e.weight * 3;
	return e.weight;
}
/** at roll time: the target (pendingEvent.prop / unit / amount), the filled text, and the weekly cap starts */
export function pickEventTarget(p: PlayerState, e: EventDef, r: number, ctx: Pick<HouseCtx, 'now' | 'betSalt' | 'timeScale'>): HouseTarget | null {
	if (!isHouseEvent(e)) return null;
	const t = eventTargets(p, e, ctx);
	if (!t.length) return null;
	p.cooldowns.propEventAt = Math.round(ctx.now + PROPERTY.eventGapMs / ts1(ctx));
	return pick(t, r);
}
/** the cheapest sellable piece of yours in this city, placed or boxed (the caretaker's "security") */
function cheapestPiece(p: PlayerState, city: City): Piece | null {
	const pool = (p.pieces ?? []).filter((x) => x.city === city && x.paid > 0 && !itemOf(x.key)?.starter && !itemOf(x.key)?.earned);
	return pool.sort((a, b) => a.paid - b.paid || a.id - b.id)[0] ?? null;
}
/** takes up to `local` from cash, then savings (an event bill: it cleans you out rather than failing) */
function drain(p: PlayerState, local: number) {
	if (local <= 0) return;
	if (p.cash >= local) p.cash -= local;
	else {
		p.savings = Math.max(0, p.savings - (local - p.cash));
		p.cash = 0;
	}
}
/**
 * The house fields of an event option (engine applyEffect calls this after the plain fields, before the delta): the
 * target is pendingEvent.prop / .unit. Returns a log that replaces the option's line when the outcome needs its own.
 */
export function applyHouseEffect(p: PlayerState, e: EventEffect, ev: Pick<PendingEvent, 'prop' | 'unit' | 'amount'> | null, ctx: HouseCtx, logs: LogLine[]): { log?: string } {
	const { now } = ctx;
	const x = ev?.prop !== undefined ? (p.props ?? []).find((y) => y.id === ev.prop) : undefined;
	const u = ev?.unit;
	const tn = x && u !== undefined ? (x.units[u]?.tenant ?? undefined) : undefined;
	const lease = p.leases?.[p.city];
	let log: string | undefined;
	if (e.leaseRent && lease) {
		lease.rent = Math.max(LET.round, round100(lease.rent * e.leaseRent));
		logs.push({ kind: 'money', text: `New rent on ${housingName(p.city, lease.key)}: ${fmtMoney(lease.rent, lease.cur)} a week from the first Saturday your advance does not cover. 📈` });
	}
	if (e.notice && lease && !lease.notice) {
		const until = Math.round(now + PROPERTY.eventNoticeMs / ts1(ctx));
		lease.notice = { at: now, until, why: e.notice };
		logs.push({ kind: 'bad', text: `Notice on ${housingName(p.city, lease.key)}: out by ${lagosDate(until)}. ${e.notice === 'sale' ? 'Your caution and every Saturday you paid for come back then.' : 'Your caution comes back, minus the landlord\'s mood.'} 📜` });
	}
	if (x) {
		if (e.cashPctValue) drain(p, fromNaira(Math.round(valueOf(x, now, ctx.betSalt) * e.cashPctValue), p.currency, now));
		if (e.condition) x.condition = clamp(round2(x.condition + e.condition), 0, 100);
		if (e.mood) for (const t of tn ? [tn] : tenantsOf(x)) t.mood = clamp(t.mood + e.mood, 0, 100);
		if (e.tenantRent && tn) tn.rent = Math.min(rentCapOf(x), round100(tn.rent * e.tenantRent));
		if (e.tenantLeaves && tn && u !== undefined) {
			leaveRefund(p, x, tn, ctx, logs);
			vacateUnit(p, x, u);
		}
		if (e.tenantNotice && tn && u !== undefined) logs.push(...serveNotice(p, x, u, ctx));
		if (e.use) {
			// the house may have changed since the event rang (a tenant, Mummy elsewhere, you moved in): then nobody moves
			const why = tenantsOf(x).length ? 'saw the tenants' : x.listing ? 'saw the TO LET board' : isResidence(p, x) && p.city === x.city ? 'found you living there' : e.use === 'mummy' && (p.props ?? []).some((y) => y !== x && y.use === 'mummy') ? 'remembered Mummy already has a house' : '';
			if (why) {
				// no thank-you from the family either (applyEffect gave the option's pressure before this)
				if (e.pressure && e.pressure < 0) p.pressure = clamp(p.pressure - e.pressure, 0, 100);
				log = `${e.use === 'mummy' ? 'Mummy' : 'Uncle Dayo'} ${why}, and went back to ${e.use === 'mummy' ? 'her landlord' : "Mummy's"}. Nobody moved in.`;
			} else logs.push(...setUse(p, x, e.use, ctx, true));
		}
		if (e.sign && !x.sign) {
			x.sign = true;
			bump(ctx, 'sign');
		}
		if (e.meters) x.meters = true;
		if (e.perfect) logs.push(...startPerfect(p, x, ctx));
		if (e.repairByHonesty) {
			const h = bayoHonesty(p, x, ctx);
			x.condition = clamp(round2(x.condition + (100 - x.condition) * h), 0, 100);
			log = `He sent a photo of the new roof.${h < 0.6 ? ' There is a goat in the photo. It is the same goat as in March. 🐐' : ' It is a new roof. You feel bad for doubting him. 🏠'}`;
		}
		if (e.audit) logs.push(...audit(p, x, e.audit, ctx));
		if (e.bayo) log = bayoChoice(p, x, e.bayo, ctx, logs) ?? log;
	}
	if (e.pieceLose) {
		const piece = cheapestPiece(p, p.city);
		if (piece) {
			p.pieces = p.pieces.filter((y) => y.id !== piece.id);
			if (p.rooms?.[p.city]) touchRoom(p, p.city);
			log = `Your ${lc1(itemOf(piece.key)?.name ?? 'thing')} "grew legs".`;
		}
	}
	if (e.send) {
		const cost = Math.ceil(fromNaira(e.send * 100, p.currency, now) * (1 + ABROAD.sendFeePct));
		if (p.cash < cost) throw new GameError(`Sending ₦${e.send.toLocaleString('en-US')} costs ${fmtMoney(cost, p.currency)}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
		p.cash -= cost;
		p.sentHomeNaira += e.send;
		p.pressure = clamp(p.pressure - 20, 0, 100);
		p.vibes = clamp(p.vibes + 5, 0, 100);
	}
	if (e.payAmount && ev?.amount) {
		const local = fromNaira(ev.amount, p.currency, now);
		if (p.cash < local) throw new GameError(`Uncle Bayo asked for ${fmtMoney(local, p.currency)}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
		p.cash -= local;
	}
	return { log };
}
/** after a reveal: confront (50 % honesty +0.2, 20 % "the keys are with his pastor"), fire, or keep */
function bayoChoice(p: PlayerState, x: Property, how: 'confront' | 'fire' | 'keep', ctx: HouseCtx, logs: LogLine[]): string | undefined {
	if (x.manager !== 'family') return 'Uncle Bayo no longer manages it. He sends his regards anyway.';
	// the same uncle if you ever hand him the keys again: his honesty stays (bayoHonesty)
	const toAgent = () => {
		x.manager = 'agent';
		x.managerSince = ctx.now;
	};
	if (how === 'fire') {
		toAgent();
		return undefined;
	}
	if (how === 'keep') return undefined;
	const r = roll(ctx, `confront:${p.id}:${x.id}:${ctx.now}`);
	if (r < 0.5) {
		p.cooldowns[`secret:bayo:${x.id}`] = Math.min(1, bayoHonesty(p, x, ctx) + PROPERTY.bayo.revealUp);
		return 'He cried on the phone and blamed "the economy". The skim will be smaller. For now. 📞';
	}
	if (r < 0.7) {
		const week = tenantsOf(x).reduce((a, t) => a + t.rent, 0);
		drain(p, fromNaira(week, p.currency, ctx.now));
		toAgent();
		return `You confronted Uncle Bayo. He hung up and gave the keys to his pastor "for safekeeping". The agent took over; the pastor kept ${fmtMoney(week, 'NGN')} as "seed". 🙏`;
	}
	return 'He said sorry. He did not say what for. 📞';
}

// ---------- the views the Houses app shows (§5.1; built on the server, the browser never computes the index) ----------

const aCar = (n: string) => `${/^[aeiou]/i.test(n) ? 'an' : 'a'} ${n}`;
/** the car chip (§2.3): "Costs less than a Lexus RX 350. Your uncle still says buy the car." / "A BMW 330i and change. The eternal Abuja question." */
export function carChip(priceNaira: number, city: City = 'lagos'): string {
	const cars = Object.values(CARS).sort((a, b) => a.price - b.price);
	const below = [...cars].reverse().find((c) => c.price <= priceNaira);
	const above = cars.find((c) => c.price > priceNaira);
	if (below && priceNaira - below.price <= below.price * 0.3) return `${cap1(aCar(below.name))} and change. The eternal ${CITY_NAME[city] ?? 'Lagos'} question.`;
	if (above) return `Costs less than ${aCar(above.name)}. Your uncle still says buy the car.`;
	return 'Costs more than any car on the lot. Your uncle has gone quiet.';
}
/** Saturday 00:00 Lagos that starts Lagos week w */
export const weekStartOf = (w: number) => w * WEEK_MS - LAGOS_UTC_OFFSET_MS - 5 * DAYMS;
/**
 * The index for the last `weeks` Lagos weeks (at each week's start, and now), with the naira-in-pounds overlay (the index over
 * the pound, both 1 at the first point) and the headlines of weeks that have started. Never a week ahead.
 */
export function newsSeries(city: NgCity, now: number, salt?: string, weeks = 8): { points: { week: number; at: number; index: number; inPounds: number }[]; headlines: { week: number; text: string; size: number }[]; weekChange: number } {
	const cur = lagosWeek(now);
	const ats = Array.from({ length: weeks }, (_, i) => weekStartOf(cur - weeks + 1 + i));
	ats.push(now);
	const first = { i: hpi(city, ats[0], salt), gbp: fxRate('GBP', ats[0]) };
	const points = ats.map((at) => ({ week: lagosWeek(at), at, index: hpi(city, at, salt), inPounds: hpi(city, at, salt) / first.i / (fxRate('GBP', at) / first.gbp) }));
	const headlines: { week: number; text: string; size: number }[] = [];
	// only weeks the index counts (from FX_EPOCH's): an older headline never moved a price
	for (let w = Math.max(cur - weeks + 1, lagosWeek(FX_EPOCH)); w <= cur; w++) {
		const n = newsFor(city, w, salt);
		if (n) headlines.push({ week: w, text: n.text, size: n.size });
	}
	return { points, headlines, weekChange: hpi(city, now, salt) / hpi(city, now - WEEK_MS, salt) - 1 };
}

// ---------- the visa part, the fork (§3.4, §4.5) ----------

/** "A house in your name": a Nigerian home with title ≥ deed held ≥ 7 days ÷ TS: +3, or +5 with a C of O */
export function houseVisaPart(p: Pick<PlayerState, 'props'>, now: number, timeScale = 1): { key: 'house'; label: string; delta: number; houses: number; cofo: boolean } | null {
	const hold = PROPERTY.visa.holdMs / Math.max(1, timeScale);
	const ok = (p.props ?? []).filter((x) => isNgCity(x.city) && x.title !== 'receipt' && now - x.boughtAt >= hold);
	if (!ok.length) return null;
	const cofo = ok.some((x) => x.title === 'cofo');
	return { key: 'house', label: cofo ? 'A house in your name (C of O)' : 'A house in your name', delta: cofo ? PROPERTY.visa.cofo : PROPERTY.visa.deed, houses: ok.length, cofo };
}
export interface ForkQuote {
	dest: Dest;
	route: Route;
	/** "a UK student visa" */
	visa: string;
	parts: { key: string; label: string; naira: number }[];
	/** the plan at today's rate, naira minor */
	totalNaira: number;
	city: NgCity;
	listing: { i: number; week: number; key: string; name: string; quirk: string; total: number } | null;
	car: { key: string; name: string; price: number } | null;
	restNaira: number;
	line: string;
}
const VISA_WORD: Record<Dest, string> = { uk: 'UK', ca: 'Canadian', us: 'US' };
/**
 * "Japa or Landlord? SAME MONEY. CHOOSE." The plan's offer fee, deposit, proof of funds, visa fee and ticket at today's
 * rate; the most expensive listing in your Nigerian city this week that costs no more (all in); the rest as the best car.
 */
export function forkQuote(p: PlayerState, now: number, salt?: string): ForkQuote | null {
	const plan = p.plan;
	const r = plan ? own(own(ROUTES, plan.dest), plan.route) : undefined;
	if (!plan || !r) return null;
	const cur = DESTS[plan.dest].currency;
	const parts = [
		{ key: 'offerFee', label: 'Application fee', naira: toNaira(r.offerFee, cur, now) },
		{ key: 'deposit', label: 'Tuition deposit', naira: toNaira(r.deposit, cur, now) },
		{ key: 'pof', label: 'Proof of funds', naira: toNaira(r.proofOfFunds, cur, now) },
		{ key: 'visaFee', label: 'Visa fee', naira: toNaira(r.visaFee, cur, now) },
		{ key: 'ticket', label: 'Ticket', naira: toNaira(r.ticket, cur, now) }
	].filter((x) => x.naira > 0);
	const totalNaira = parts.reduce((a, x) => a + x.naira, 0);
	const city: NgCity = isNgCity(p.city) ? p.city : (p.homeCity ?? 'lagos');
	const week = lagosWeek(now);
	let listing: ForkQuote['listing'] = null;
	for (const l of listingsFor(city, week)) {
		const total = Math.round(listingPrice(l, now, salt) * (1 + PROPERTY.buyFee.agency + PROPERTY.buyFee.lawyer));
		if (total <= totalNaira && (!listing || total > listing.total)) listing = { i: l.i, week, key: l.key, name: PROPERTIES[l.key].name, quirk: l.quirk, total };
	}
	const restAfter = totalNaira - (listing?.total ?? 0);
	let car: ForkQuote['car'] = null;
	for (const [key, c] of Object.entries(CARS)) if (c.price <= restAfter && (!car || c.price > car.price)) car = { key, name: c.name, price: c.price };
	const visa = `a ${VISA_WORD[plan.dest]} ${plan.route === 'study' ? 'student' : 'work'} visa`;
	return { dest: plan.dest, route: plan.route, visa, parts, totalNaira, city, listing, car, restNaira: restAfter - (car?.price ?? 0), line: forkLine(totalNaira, visa, listing?.name ?? null, car?.name ?? null) };
}
