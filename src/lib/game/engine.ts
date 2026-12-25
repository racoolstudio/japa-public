import {
	ABROAD, ABROAD_FOOD, ABROAD_HOUSING, ABROAD_JOBS, ABROAD_LEISURE, BAN_MS, BETTING, HUNT, BUSINESSES, CARS, CASINO, CURRENCY, DAILY, DAY, DESTS, EVENTS, HUSTLES, JETS, NG_CITY_INFO, NG_EVENT_CHANCE_PER_HOUR, PASSPORT, TRAVEL,
	CAMPUS, CRIME, CRIMES, degreeClass, DEPORT_BAN_MS, EMBASSY, EXPORT_CAREERS, FAIL_COPY, GIST_ENERGY, HOUR, INSURANCE_MS, INTERVIEW_QUESTIONS, ITEMS, LAGOS_UTC_OFFSET_MS, LAND, NPCS, npcAround, REST, TAX,
	LOAN, MILESTONE_POINTS, MIN, NIGHT_WINDOW_MS, openAt, NG_JOBS, PROMOTE_AFTER, PROMOTE_AFTER_CAREER, PROMOTE_MIN_VIBES, ROUTES, SHIFT, SKILL_MAX_LEVEL, SKILL_PAY_BONUS, SKILL_POINTS_PER_LEVEL, STARTS, STUDY,
	TEST, TIME, VISA, WEEK_MS, WORK_MIN_VIBES, HOME, HOME_USE_FX, HOME_USE_COOLDOWN_MS, HOME_ITEMS, TRANSPORT, GAMBLE, inWindow, PROGRESS_KEYS, type ProgressKey
} from './config';
import { DEFAULT_LOOK, describeLook, isFree, normalizeLook, WARDROBE, type Look } from './avatar.ts';
import type { SkillKey } from './config';
import { GameError } from './types';
import type { Action, Bet, City, Currency, Dest, LogLine, NgCity, OriginId, PendingEvent, Plan, PlayerState, Route, StartKey } from './types';
import { isNgCity } from './types';
import { originOf } from './origins.ts';
import { PLACE_BY_ID, PLACES, type Widget } from './places';
import type { EventEffect } from './config';
import { backTo, chargeOf, deportedLine, grantedLine, grantNote, landedLine, pushLetter, refusalReasons, refusedLine, scammedLine, snapFromState, variant } from './letters.ts';
import { applyHomeChange, chargeFuel, claimChecklist, cookerOf, fuelCost, fuelNeeded, genOn, homeFx, homePieceOf, initHome, noStoveText, onDeport, onFly, onTravel, power, refuel, rehome, runHomeAction, syncHome, takeMigrationLog, type HomeCtx, type HomeEffects } from './room.ts';
import { autoMode, autoRefusal, isPlace, localHour, modeWord, modesFor, nearestOf, needsAt, placeName, placesWith, quoteMode, roadKm } from './location.ts';
import { creditFor, TASK, taskFamily, taskLevel, tipWord, type Level } from './tasks.ts';
import { LOT, LOT_SERVICES, lotById, lotOffer, lotOpen, lotOpensText, lotServiceLine, retiredLotName, serviceFx, serviceName, servicePrice } from './lots.ts';
import { PIECE_USES, POWERED, tripMs, type GoAction, type GoMode, type Mode, type TripResult, type UseHomeAction } from '../sim/contract.ts';
import { convert, fmtMoney, fromNaira, fxRate, hash32, lagosDate, lagosDay, nextRentDue, secretRoll, toNaira } from './money.ts';
import { ledgerAct, ledgerFx, ledgerMark, ledgerParts, ledgerSnap, ledgerBack, actionLedger, eventLabel } from './ledger.ts';
import { pofCheck } from './funds.ts';
import { actHouses, applyHouseEffect, autoPay, billsThisWeek, deportHouses, eventEligible, eventWeight, fillEvent, flyHouses, flyLease, giveUpBlocked, homeKeyOf, homePride, houseVisaPart, housePressure, isHouseEvent, leaseWeek, pickEventTarget, propertyDefaults, propertyTick, propertyWeek, rentIncomeLine, replayExpiries, returnHouses, settleResidence, syncTenure, takeTenureLog, travelHouses } from './houses.ts';
import { arrest, collectPassport, courtResolve, crimeSentence, handIn, isJailAction, JAIL_ACTIONS, passportHeld, payBail as payBailJustice, reportCrime, tickJustice } from './justice.ts';
export * from './money.ts';

export type Rng = () => number;

/** crypto-strength rolls for anything that pays out money (casino, events, picks); Web Crypto is in Node and browsers */
export const cryptoRng: Rng = () => {
	const b = new Uint32Array(2);
	globalThis.crypto.getRandomValues(b);
	return (b[0] * 2 ** 21 + (b[1] >>> 11)) / 2 ** 53;
};

export interface Ctx {
	now: number;
	rng: Rng;
	/** divides every real-time wait; 1 in production */
	timeScale: number;
	/** server secret that decides match results; absent on the client */
	betSalt?: string;
	/**
	 * WORK-SPEC §6.6: the task salt when it differs from betSalt. Production sets only betSalt (tasks use it); the sim sets
	 * only this, on a copy of its ctx that it passes to task calls (a bot ctx never gets a betSalt: houses, bets, hunts)
	 */
	taskSalt?: string;
	/** sim-only (LATEFIX=0): judge a late shift the old way, at `now` and after the rent loop (WORK-SPEC §5.7) */
	lateSettleOff?: true;
	/** this week's governor policy key, Lagos only */
	policy?: string | null;
	/** place ids of the player's city, for the daily hunt */
	placeIds?: string[];
	/** metric keys the engine pushes (`prop:evicted`); withPlayer counts them after the transaction commits (PROPERTY-SPEC §1.5) */
	bumps?: string[];
	/**
	 * skip the place check (SIM-SPEC §1.6): only scripts and unit checks set it, where travel is not what they test.
	 * The server never does; the casual sim never does (NOTRAVEL=1 does, for the whole run).
	 */
	anywhere?: boolean;
	/** the trip a `go` made in this call (actWithGo, runAction put it on the response) */
	trip?: TripResult;
	/**
	 * a timed pay event's multiplier (1.1 to 2, /admin/controls): only the server's ctxNow sets it, and only while an event runs.
	 * It scales the pay a shift is clocked in with and nothing else (not tips, bonuses or tax); absent, the engine is unchanged.
	 */
	payMult?: number;
	/**
	 * naira minor the engine gave away in this call outside a gift action (the Blessing card's flight and IJGB slots):
	 * players.ts locks it as a gift (moneyRules.ts), so it spends but never sends. The explicit `daily` is a gift action
	 * already and does not add here.
	 */
	gifted?: number;
}

// ---------- money & time helpers (fxRate … secretRoll, hash32, lagosWeek: money.ts) ----------

/** the pay event's multiplier for this call, or 0 (a bad or neutral value counts as no event) */
function payEvent(ctx: Pick<Ctx, 'payMult'>): number {
	const m = ctx.payMult;
	return typeof m === 'number' && Number.isFinite(m) && m > 1 && m <= 2 ? m : 0;
}

/** Winter is a London and Toronto thing. Lagos, Abuja, PH and Houston never get it. */
export function isWinter(now: number, city: City): boolean {
	if (city !== 'london' && city !== 'toronto') return false;
	return ABROAD.winterMonths.includes(new Date(now).getUTCMonth());
}

/** Dressed for winter: the shop coat, or a warm jacket from the wardrobe (the puffer). */
export const hasWinterCover = (p: Pick<PlayerState, 'items' | 'wardrobe'>) => p.items.includes('coat') || (p.wardrobe ?? []).some((k) => ABROAD.warmWear.includes(k));
/** share of energy regen winter takes from you: none with a coat or puffer, half with winter boots, else the full penalty */
export function winterPenalty(p: Pick<PlayerState, 'items' | 'wardrobe'>): number {
	if (hasWinterCover(p)) return 0;
	return (p.wardrobe ?? []).some((k) => ABROAD.warmBoots.includes(k)) ? ABROAD.winterRegenPenalty / 2 : ABROAD.winterRegenPenalty;
}

/** The housing list for where you are. Every city has its own, Abuja and PH included (ABROAD_HOUSING.lagos is NG_HOUSING). */
export const housingTable = (p: Pick<PlayerState, 'city'>) => ABROAD_HOUSING[p.city];

export function housingOf(p: PlayerState) {
	const table = housingTable(p);
	return table[p.housing] ?? Object.values(table)[0];
}

/** House + start + the best placed bed in this city's home (HOME-SPEC §5.5: best bed only, at most +15). */
export function energyCap(p: PlayerState): number {
	return housingOf(p).energyCap + STARTS[p.start].energyCapBonus + homeFx(p).energyCap;
}
/**
 * Energy up or down by `d`. A gain stops at the cap, but energy already above it is never cut: the cap only
 * limits growth. So boxing the bed for a second, moving house, or a trip to a city where your room has no bed
 * costs nothing you already had (review fix; it used to clamp down and lose it for good).
 */
export function addEnergy(p: PlayerState, d: number) {
	if (!(d >= 0)) p.energy = Math.max(0, p.energy + (Number.isFinite(d) ? d : 0));
	else p.energy = Math.max(p.energy, Math.min(p.energy + d, energyCap(p)));
}
/**
 * This Saturday's bills, in your currency (PROPERTY-SPEC §3.3): every lease rent the advance does not cover at p.rentDueAt,
 * arrears already owed, and estate dues. refuel keeps this much back, so fuel never eats the rent.
 */
export function rentThisWeek(p: PlayerState, now: number): number {
	return billsThisWeek(p, now);
}
/**
 * What your home in p.city does for you (HOME-SPEC §5.5): placed pieces only, appliances in Nigeria at the share
 * of the day they have light unless a power source covers them, every cap applied. Pass the tick's policy and
 * time: the Lagos "light" policy adds hours, and whether the generator has fuel depends on `now`.
 */
export const homeEffects = (p: PlayerState, policy: string | null = null, now = Date.now()): HomeEffects => homeFx(p, policy, now);
/** One effect of your home; see homeEffects. */
export const furnitureEffect = <K extends keyof HomeEffects>(p: PlayerState, k: K, policy: string | null = null, now = Date.now()): HomeEffects[K] => homeFx(p, policy, now)[k];

/** room.ts's context from the engine's (HOME-SPEC §5.3 step 4): shops in this city, the Lagos policy, net worth and FX. */
export function homeCtxOf(p: PlayerState, ctx: Pick<Ctx, 'now' | 'policy'>): HomeCtx {
	const now = ctx.now;
	return { now, placeIds: (PLACES[p.city] ?? []).map((x) => x.id), policy: ctx.policy ?? null, netWorthNaira: netWorthNaira(p, now) / 100, fx: (cur: Currency) => fxRate(cur, now) };
}
/**
 * The one engine path for every home action (HOME-SPEC §5.2): the legacy quick buy on ?/act and the editor's
 * homeEdit, homeSell, homeTidy and japaSale on ?/act or ?/home. Validates on a clone (room.ts), then commits.
 * Returns the logs and the tmp → real id map for the editor's ghosts. Throws HomeError (a GameError; 409 for a stale rev).
 */
export function actHome(p: PlayerState, a: Extract<Action, { type: 'buyFurniture' | 'homeEdit' | 'homeSell' | 'homeTidy' | 'japaSale' }>, ctx: Pick<Ctx, 'now' | 'policy'>): { logs: LogLine[]; ids: Record<number, number> } {
	const ch = runHomeAction(p, homeCtxOf(p, ctx), a);
	const logs = applyHomeChange(p, ch);
	// a boxed or sold bed lowers the cap, never the energy you already have (addEnergy)
	// a generator placed (or newly needed) while out of fuel comes back on now if cash covers it
	logs.push(...refuel(p, ctx.policy ?? null, ctx.now, p.rentDueAt, rentThisWeek(p, ctx.now)));
	p.score = computeScore(p, ctx.now);
	return { logs, ids: ch.ids };
}

export function weeksAbroad(p: PlayerState, now: number): number {
	if (!p.landedAt) return 0;
	return Math.floor((now - p.landedAt) / WEEK_MS);
}

/** A term break: every ABROAD.studentBreakEvery-th week abroad on a student visa, part-time shifts are uncapped. */
export const termBreak = (p: PlayerState, now: number) => p.status === 'student' && weeksAbroad(p, now) % ABROAD.studentBreakEvery === ABROAD.studentBreakEvery - 1;
/** Part-time shifts a student may work this rent week: the 20-hour rule in term, no cap in a term break. */
export const studentShiftCap = (p: PlayerState, now: number) => (termBreak(p, now) ? Infinity : ABROAD.studentShiftCapPerWeek);

/** The city this player is from (the one they were born in, where December and the return go). */
export const homeName = (p: Pick<PlayerState, 'homeCity' | 'city' | 'origin'>) => {
	const o = originOf(p);
	if (o.id !== 'NG') return o.capital;
	return NG_CITY_INFO[p.homeCity ?? (isNgCity(p.city) ? p.city : 'lagos')].name;
};

export function destCurrency(dest: Dest): Currency {
	return DESTS[dest].currency;
}

/** price of a foreign amount in the player's current currency */
export function localCost(p: PlayerState, minor: number, cur: Currency, now: number): number {
	return convert(minor, cur, p.currency, now);
}

/** what things fetch when sold: cars and jets trade in at 60 %, worn clothes at half */
export const RESALE = { car: 0.6, jet: 0.6, cloth: 0.5 };

/**
 * What your things would fetch today, in naira minor units: cars and jets at trade-in, businesses at cost
 * (they pay every week and are never dumped), land at today's sale price after the agent's cut, clothes at half.
 */
export function assetsNaira(p: PlayerState, now: number): number {
	let v = 0;
	if (p.car) v += Math.round((own(CARS, p.car)?.price ?? 0) * RESALE.car);
	if (p.jet) v += Math.round((own(JETS, p.jet)?.price ?? 0) * RESALE.jet);
	for (const b of p.businesses ?? []) v += own(BUSINESSES, b)?.price ?? 0;
	if ((p.land ?? 0) > 0) v += landPlotValue(p, now) * p.land;
	for (const k of p.wardrobe ?? []) v += Math.round((own(WARDROBE, k)?.price ?? 0) * RESALE.cloth);
	// houses you own at their quick-sale value, refreshed on the server tick (`mark`; the browser never computes the index)
	for (const x of p.props ?? []) v += toNaira(x.mark, x.cur, now);
	return v;
}

/** Net worth in naira minor units: cash and savings at today's rate, plus what you own, minus what you owe LAPO. */
export function netWorthNaira(p: PlayerState, now: number): number {
	return toNaira(p.cash + p.savings, p.currency, now) + assetsNaira(p, now) - (p.loan?.owed ?? 0);
}

/**
 * What one plot sells for today, in naira minor units, after the agent's cut.
 * Value grows from when you bought (landSince), never from when the account was made.
 */
export function landPlotValue(p: Pick<PlayerState, 'land' | 'landSince' | 'createdAt'>, now: number): number {
	// rows from before landSince existed: their plots count from account creation, once
	const since = p.land > 0 ? (p.landSince ?? p.createdAt) : now;
	const weeks = Math.max(0, Math.floor((now - since) / WEEK_MS));
	return Math.floor(LAND.price * Math.pow(1 + LAND.weeklyGrowth, weeks) * (1 - LAND.sellFee));
}

/** the daily blessing on streak day `streak` (1..maxStreak), in minor units of `cur`; local money abroad */
export function dailyAmount(cur: Currency, streak: number, now: number): number {
	const day = Math.max(1, Math.min(DAILY.maxStreak, streak)) - 1;
	if (cur === 'NGN') return DAILY.base + DAILY.perStreak * day;
	const t = DAILY.abroad[cur];
	return t ? t.base + t.perStreak * day : fromNaira(DAILY.base + DAILY.perStreak * day, cur, now);
}

export function computeScore(p: PlayerState, now: number): number {
	const pts = p.milestones.reduce((a, m) => a + (MILESTONE_POINTS[m] ?? 0), 0);
	return Math.round(netWorthNaira(p, now) / 100 / 1000) + pts;
}

/** a car's daily vibes: half its flex, rounded up (Corolla +1, G-Wagon +5, Chiron +15) */
export const carFlexPerDay = (flex: number) => Math.ceil(flex / 2);

/** NaN-safe: a bad number never reaches the save; it falls to the floor instead. */
const clamp = (x: number, lo: number, hi: number) => (Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : x === Infinity ? hi : lo);

/** shifts at `level` before the next promotion: exportable careers climb faster */
export const promoteAfter = (job: string | null | undefined, level: number) => ((job && own(NG_JOBS, job)?.exportable) ? PROMOTE_AFTER_CAREER : PROMOTE_AFTER)[level - 1] ?? Infinity;

/** The career family a Nigerian job works as abroad: abjNurse and phNurse are 'nurse', phOil is 'oil'. */
export const careerFamily = (job: string | null | undefined): string | null => (job ? (own(NG_JOBS, job)?.exportAs ?? job) : null);
/** 'a nursing background', 'an accounting background' */
export const aCareer = (family: string | undefined) => {
	const name = (family && EXPORT_CAREERS[family]) || 'career';
	return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
};

export const skillLevel = (p: PlayerState, k: SkillKey) => Math.min(SKILL_MAX_LEVEL, Math.floor((p.skills?.[k] ?? 0) / SKILL_POINTS_PER_LEVEL));
export const hasTrait = (p: PlayerState, k: string) => (p.traits ?? []).includes(k);
export const isGraduate = (p: PlayerState) => !!p.uni?.done;
export const cgpaOf = (p: PlayerState) => (p.uni && p.uni.grades.length ? Math.round((p.uni.grades.reduce((a, b) => a + b, 0) / p.uni.grades.length) * 100) / 100 : 0);
export const insured = (p: PlayerState, now: number) => p.insuranceUntil !== null && p.insuranceUntil !== undefined && now < p.insuranceUntil;
/** gross pay this rent week that is still tax-free */
export function taxFreeLeft(p: PlayerState) {
	const free = p.phase === 'ng' ? TAX.ng.freeWeekly : (TAX.abroad.freeWeekly[p.currency] ?? 0);
	return Math.max(0, free - (p.weekEarned ?? 0));
}
/** Income tax on `pay`, given what you already earned this rent week: the allowance, the basic rate, and abroad the higher band. */
export function incomeTax(p: PlayerState, pay: number, home: boolean): number {
	const w = p.weekEarned ?? 0;
	const band = (lo: number, hi: number) => Math.max(0, Math.min(w + pay, hi) - Math.max(w, lo));
	if (home) return Math.round(band(TAX.ng.freeWeekly, Infinity) * TAX.ng.rate);
	const free = TAX.abroad.freeWeekly[p.currency] ?? 0;
	const higher = TAX.abroad.higherWeekly[p.currency] ?? Infinity;
	return Math.round(band(free, higher) * TAX.abroad.rate + band(higher, Infinity) * TAX.abroad.higherRate);
}
function gainSkill(p: PlayerState, k: SkillKey | undefined, n = 1) {
	if (!k) return;
	if (!p.skills) p.skills = {};
	p.skills[k] = (p.skills[k] ?? 0) + n * (hasTrait(p, 'hustler') ? 1.5 : 1);
}
/** the next embassy drop (Lagos time) at or after t */
export function nextEmbassyDrop(t: number): number {
	const local = t + LAGOS_UTC_OFFSET_MS;
	const dayStart = Math.floor(local / DAY) * DAY;
	for (let d = 0; d < 8; d++) {
		const start = dayStart + d * DAY;
		const dow = new Date(start).getUTCDay();
		if (!EMBASSY.days.includes(dow)) continue;
		const drop = start + EMBASSY.hour * HOUR;
		if (drop >= local) return drop - LAGOS_UTC_OFFSET_MS;
	}
	return t;
}
/** where today's hidden money is, per city; server passes a salt so it cannot be predicted */
export function huntPlace(day: number, city: City, placeIds: string[], salt: string) {
	if (!placeIds.length) return null;
	return placeIds[Math.floor(secretRoll(salt, `hunt:${city}:${day}`) * placeIds.length)];
}



/**
 * Today's fixtures. Teams, chances and prices are public; results are rolled with the server `salt`.
 * Prices come from the chances with a bookie's cut, so no pick pays back more than BETTING.payout per ₦1.
 */
export function fixturesFor(day: number, salt = '') {
	const t = BETTING.teams;
	return BETTING.kickoffs.map((hour, i) => {
		const h = hash32(`${day}:${i}`);
		const home = t[h % t.length];
		let away = t[(h >>> 3) % t.length];
		if (away === home) away = t[(h + 1) % t.length];
		const chance = { home: 0.3 + ((h >>> 6) % 26) / 100, draw: 0.22 + ((h >>> 12) % 11) / 100, away: 0 };
		chance.away = 1 - chance.home - chance.draw;
		const price = (pr: number) => Math.floor((10 * BETTING.payout) / pr) / 10;
		const odds = { home: price(chance.home), draw: price(chance.draw), away: price(chance.away) };
		const kickoff = day * DAY - LAGOS_UTC_OFFSET_MS + hour * HOUR;
		let result: 'home' | 'draw' | 'away' | null = null;
		if (salt) {
			const r = secretRoll(salt, `bet:${day}:${i}`);
			result = r < chance.home ? 'home' : r < chance.home + chance.draw ? 'draw' : 'away';
		}
		return { fixture: i, home, away, odds, kickoff, resolvesAt: kickoff + BETTING.matchMs, result };
	});
}

/** every leisure key in every city: their cooldowns are tied to places, so a new country clears them */
const LEISURE_KEYS = new Set(Object.values(ABROAD_LEISURE).flatMap((t) => Object.keys(t)));

/** Own-property lookup: config tables are plain objects, so '__proto__' or 'constructor' must not resolve. */
const own = <T>(table: Record<string, T> | undefined, key: string | undefined): T | undefined => (table && key && Object.hasOwn(table, key) ? table[key] : undefined);

/** Moves all your money to `to`: cash, savings and the earnings counters (tax allowance, totals) together. */
function changeCurrency(p: PlayerState, to: Currency, now: number) {
	const from = p.currency;
	if (from === to) return;
	const before = { cash: p.cash, savings: p.savings, currency: from };
	p.cash = convert(p.cash, from, to, now);
	p.savings = convert(p.savings, from, to, now);
	p.totalEarned = convert(p.totalEarned ?? 0, from, to, now);
	p.taxPaid = convert(p.taxPaid ?? 0, from, to, now);
	p.weekEarned = convert(p.weekEarned ?? 0, from, to, now);
	p.currency = to;
	// the ledger: the old currency closes, the new one opens (the bank statement shows both 'Currency change' rows)
	ledgerFx(p, now, `Changed to ${CURRENCY[to].name}`, before);
}

/** Back to Lagos with your money converted and your reputation gone. The country you left bans you for a while. */
export function deportHome(p: PlayerState, now: number, logs: LogLine[], why: string, timeScale = 1, ctx?: Pick<Ctx, 'betSalt' | 'bumps' | 'policy'>) {
	const from = (Object.keys(DESTS) as Dest[]).find((d) => DESTS[d].city === p.city);
	const fromCity = p.city;
	const weeks = weeksAbroad(p, now);
	if (from) {
		if (!p.bans) p.bans = {};
		p.bans[from] = Math.max(p.bans[from] ?? 0, now + DEPORT_BAN_MS / timeScale);
	}
	changeCurrency(p, 'NGN', now);
	p.city = 'lagos';
	p.phase = 'ng';
	p.status = 'none';
	// SIM-SPEC §1.1, §5.2: you land at home in Lagos; every stamp stays
	arriveAt(p, 'home', now);
	addStamp(p, 'lagos');
	// the abroad lease ends with no refund; your own house in Lagos (or Mummy's) beats the squat (PROPERTY-SPEC §3.4)
	const houseLogs: LogLine[] = [];
	// the salt and the policy come along (security review PROP-2): a deportation's house rolls are salted like any other
	deportHouses(p, { ...ctx, now, timeScale }, houseLogs);
	ledgerMark(p, now, 'house', 'Deported: leases and houses');
	p.tainted = false;
	p.plan = null;
	p.job = null;
	p.jobLevel = 1;
	p.shift = null;
	p.landedAt = null;
	p.vacationUntil = null;
	p.pendingEvent = null;
	p.detainedUntil = null;
	p.recordAbroad = 0;
	p.vibes = Math.max(0, p.vibes - 40);
	p.pressure = Math.min(100, p.pressure + 30);
	p.rentDueAt = nextRentDue(now);
	if (!p.milestones.includes('deported')) p.milestones.push('deported');
	const until = from ? p.bans[from] : undefined;
	// the abroad rooms and everything in them stay with the landlord; the Lagos room is a squat again (HOME-SPEC §2.2)
	const homeLogs = onDeport(p, now);
	settleResidence(p, 'lagos');
	homeLogs.push(...houseLogs);
	logs.push({
		kind: 'bad',
		text: `DEPORTED. ${why} Two officers walked you to seat 34E. Back in Lagos with ${fmtMoney(p.cash, 'NGN')} cash, ${fmtMoney(p.savings, 'NGN')} savings, an accent you did not have before${from && until ? `, and a ban from ${theCountry(from)} until ${lagosDate(until)}` : ''}. ✈️🇳🇬`
	});
	pushLetter(p, { kind: 'deported', at: now, dest: from, city: fromCity, weeks, who: why, until, amount: p.cash + p.savings, cur: 'NGN', home: 'lagos', line: deportedLine(fromCity, weeks) });
	logs.push(...homeLogs);
}
/** 'the United Kingdom', 'Canada', 'the United States' */
const theCountry = (d: Dest) => (d === 'ca' ? DESTS[d].name : `the ${DESTS[d].name}`);
/** your Nigerian job title today, if any */
const jobTitleOf = (p: PlayerState) => (p.job ? (own(NG_JOBS, p.job)?.levels[Math.min(Math.max(p.jobLevel, 1), 5) - 1]?.title ?? null) : null);
/** '24 h', '12 min', '40 s': a wait, scaled for test mode */
const waitText = (ms: number) => (ms >= 1.5 * HOUR ? `${Math.round(ms / HOUR)} h` : ms >= MIN ? `${Math.round(ms / MIN)} min` : `${Math.max(1, Math.round(ms / 1000))} s`);
/** fills {key} placeholders in FAIL_COPY lines */
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));
/** 'squatting at a friend's', 'on the couch at a cousin's': where an eviction leaves you */
const nowLiving = (name: string) => (/^couch/i.test(name) ? `on the ${name[0].toLowerCase()}${name.slice(1)}` : `${name[0].toLowerCase()}${name.slice(1)}`);

/** Validates money and energy together, then applies both. Never mutates on failure. */
function pay(p: PlayerState, amount: number, energy: number, what: string) {
	if (energy > 0 && p.energy < energy) {
		throw new GameError(`Not enough energy. You need ${energy}, you have ${Math.floor(p.energy)}. Take a nap at home, or wait: +1⚡ every ${Math.round(1 / TIME.energyPerMin)} min while you are fed.`);
	}
	if (amount > 0 && p.cash < amount) {
		throw new GameError(`You need ${fmtMoney(amount, p.currency)} in cash for ${what}. You have ${fmtMoney(p.cash, p.currency)}.`);
	}
	if (amount > 0) p.cash -= amount;
	if (energy > 0) p.energy -= energy;
}
const spend = (p: PlayerState, amount: number, what: string) => pay(p, amount, 0, what);
const needEnergy = (p: PlayerState, n: number) => pay(p, 0, n, '');

function addMilestone(p: PlayerState, key: string, logs: LogLine[], text: string) {
	if (p.milestones.includes(key)) return;
	p.milestones.push(key);
	const pts = MILESTONE_POINTS[key] ?? 0;
	logs.push({ kind: pts < 0 ? 'bad' : 'good', text: `Milestone: ${text} (${pts < 0 ? '−' : '+'}${Math.abs(pts)} pts)${pts < 0 ? ' 🫣' : ''}` });
}

// ---------- Wave 0 (ROADMAP §3): the age switch, the measurement keys, the Blessing card, the gambling limits ----------

/** the start of a Lagos calendar year, as a UTC timestamp */
const lagosYearStart = (year: number) => Date.UTC(year, 0, 1) - LAGOS_UTC_OFFSET_MS;
/** this Lagos calendar year */
export const lagosYear = (now: number) => new Date(now + LAGOS_UTC_OFFSET_MS).getUTCFullYear();
/**
 * Wave 0.3: the age answer. From a birth year (and, only for the year that turns 18 this year, whether the 18th birthday
 * has passed) to the moment the 18+ parts of Japa open. Without a birthday we take the latest one possible: someone who
 * turns 18 this year and has not had the birthday yet opens on 1 January next year. Never stores or returns the year.
 * null: not a year (an integer from 1900 to this Lagos year). 'ask': the borderline year without `had18`.
 */
export function adultFrom(year: number, had18: boolean | undefined, now: number): { adultAt: number; adult: boolean } | 'ask' | null {
	const thisYear = lagosYear(now);
	if (!Number.isSafeInteger(year) || year < 1900 || year > thisYear) return null;
	const age = thisYear - year;
	let adultAt: number;
	if (age >= 19) adultAt = lagosYearStart(year + 19);
	else if (age === 18) {
		if (had18 === undefined) return 'ask';
		adultAt = had18 ? Math.min(now, lagosYearStart(year + 19)) : lagosYearStart(year + 19);
	} else adultAt = lagosYearStart(year + 19);
	return { adultAt, adult: adultAt <= now };
}
type AgeView = Pick<PlayerState, 'cooldowns'>;
/** has this player answered the age question (at signup, or the HUD card for players from before it)? */
export const ageAnswered = (p: AgeView) => typeof p.cooldowns?.adultAt === 'number' && Number.isFinite(p.cooldowns.adultAt);
/** 18 or over by their own answer: the casino, JapaBet, the adult nights out and their people open */
export const isAdult = (p: AgeView, now: number) => ageAnswered(p) && now >= p.cooldowns.adultAt;
/** answered, and under 18 (S: no chat, no DMs, no sending money; the engine: no casino, no betting, no adult nights) */
export const isMinor = (p: AgeView, now: number) => ageAnswered(p) && now < p.cooldowns.adultAt;
/** the refusal for an 18+ thing, said the same way everywhere */
function adultOnly(p: PlayerState, now: number, what: string, line = `${what} is for 18 and over.`): GameError {
	if (isMinor(p, now)) return new GameError(`${line} Everything else in Japa is yours.`);
	return new GameError(`${line} Answer the one-time age question first: tap the bar at the top, then 🎂 Age check.`);
}
/**
 * The account's numbers a new life keeps (routes/play/actions.ts newLife passes them to createPlayer as `carry`): the age
 * answer, the Blessing card, and the casino and JapaBet day ledger with its run of losses. Without them a new life would be
 * a way round the loss cap, the cool-off and the age gate, and a reset of a card that never resets.
 */
export const LIFE_CARRY_KEYS = ['adultAt', 'blessSlots', 'blessDay', 'blessCards', 'gambleDay', 'gambleLoss', 'gambleLosses', 'gambleCoolUntil', 'gambleCappedDay'] as const;
export function lifeCarry(old: Pick<PlayerState, 'cooldowns'> & Partial<Pick<PlayerState, 'dailyStreak' | 'lastDailyDay'>>): Record<string, number> {
	const out: Record<string, number> = {};
	const cd = old.cooldowns ?? {};
	for (const k of LIFE_CARRY_KEYS) if (typeof cd[k] === 'number' && Number.isFinite(cd[k])) out[k] = cd[k];
	// a card from before Wave 0 lives in the old fields
	if (out.blessSlots === undefined && (old.dailyStreak ?? 0) > 0) {
		out.blessSlots = Math.min(DAILY.maxStreak, Math.max(0, Math.floor(old.dailyStreak ?? 0)));
		out.blessDay = old.lastDailyDay ?? 0;
	}
	return out;
}

/**
 * Wave 0.1: one step of the arc, once per life (a bit per PROGRESS_KEYS index in cooldowns.pe). The key carries the
 * account and the life (`pe:<userId>:<playerId>:<key>:<at>`): metrics.ts bump() writes it to progress_events after the
 * commit and never to the public counters. A player with no ids (the sim, a browser preview) records nothing.
 */
function track(p: PlayerState, ctx: Pick<Ctx, 'bumps'>, key: ProgressKey, at: number) {
	const i = PROGRESS_KEYS.indexOf(key);
	const bit = 2 ** i;
	const seen = p.cooldowns.pe ?? 0;
	if (i < 0 || Math.floor(seen / bit) % 2 === 1) return;
	p.cooldowns.pe = seen + bit;
	if (ctx.bumps && Number.isSafeInteger(p.userId) && p.userId > 0 && Number.isSafeInteger(p.id) && p.id > 0) ctx.bumps.push(`pe:${p.userId}:${p.id}:${key}:${Math.round(at)}`);
}
/**
 * Wave 0.1: what Japa Wrapped will read. `tl:<userId>:<key>` goes to the player's tally for this Lagos year, `w:<key>` to
 * the world's count for the day (no id). Keys: TALLY_KEYS, with a suffix for refused, granted and landed.
 */
function tally(p: PlayerState, ctx: Pick<Ctx, 'bumps'>, key: string) {
	if (!ctx.bumps) return;
	ctx.bumps.push(`w:${key}`);
	if (Number.isSafeInteger(p.userId) && p.userId > 0) ctx.bumps.push(`tl:${p.userId}:${key}`);
}

/** Wave 0.5: the Blessing card as the HUD and the Home sheet show it */
export interface Blessing {
	/** slots filled on the current card, 0..7 (7: full; the next blessing starts a new card) */
	slots: number;
	/** today's slot is filled */
	today: boolean;
	/** the slot the next blessing fills (1..7) and what it pays, in your money */
	next: number;
	amount: number;
	/** cards completed, all lives */
	cards: number;
}
/** the card's state; a save from before Wave 0 reads its old streak as filled slots (nothing is ever lost) */
function cardOf(p: PlayerState): { slots: number; day: number; cards: number } {
	const cd = p.cooldowns ?? {};
	const slots = typeof cd.blessSlots === 'number' ? cd.blessSlots : Math.min(DAILY.maxStreak, Math.max(0, Math.floor(p.dailyStreak ?? 0)));
	const day = typeof cd.blessDay === 'number' ? cd.blessDay : (p.lastDailyDay ?? 0);
	return { slots: Math.max(0, Math.min(DAILY.maxStreak, Math.floor(slots) || 0)), day, cards: Math.max(0, Math.floor(cd.blessCards ?? 0) || 0) };
}
export function blessingOf(p: PlayerState, now: number): Blessing {
	const c = cardOf(p);
	const next = c.slots >= DAILY.maxStreak ? 1 : c.slots + 1;
	return { slots: c.slots, today: c.day === lagosDay(now), next, amount: dailyAmount(p.currency, next, now), cards: c.cards };
}
/**
 * Fills today's slot (Wave 0.5): the claim at home ('daily'), the day you fly abroad and every IJGB day. Pays the slot,
 * +20⚡ on a claim. Returns false when today's slot is already filled. Copy never says "broke" or "lost".
 */
function fillBlessing(p: PlayerState, ctx: Ctx, logs: LogLine[], how: 'claim' | 'flight' | 'ijgb'): boolean {
	const now = ctx.now;
	const today = lagosDay(now);
	const c = cardOf(p);
	if (c.day === today) return false;
	const slot = c.slots >= DAILY.maxStreak ? 1 : c.slots + 1;
	const local = dailyAmount(p.currency, slot, now);
	p.cash += local;
	ledgerParts(p, now, [{ kind: 'gift', label: how === 'flight' ? 'Mummy blessed the journey' : 'Daily blessing', dc: local }]);
	if (how === 'claim') addEnergy(p, 20);
	else ctx.gifted = (ctx.gifted ?? 0) + toNaira(local, p.currency, now);
	p.cooldowns.blessSlots = slot;
	p.cooldowns.blessDay = today;
	if (slot === DAILY.maxStreak) p.cooldowns.blessCards = c.cards + 1;
	// the old fields mirror the card for anything that still reads them
	p.dailyStreak = slot;
	p.lastDailyDay = today;
	const card = `Card ${slot}/${DAILY.maxStreak}. ${slot === DAILY.maxStreak ? 'Card full! Mummy says well done. Your next blessing starts a new card.' : 'Mummy says well done.'}`;
	const money = fmtMoney(local, p.currency);
	const text = how === 'claim' ? `Daily blessing: +${money} and +20⚡. ${card}` : how === 'flight' ? `Mummy blessed the journey: +${money}. ${card}` : `A December day at home fills your Blessing card: +${money}. ${card}`;
	logs.push({ kind: 'money', text });
	return true;
}

/** Wave 0.2: today's casino and JapaBet ledger, rolled over at Lagos midnight (naira minor; a win makes it go down) */
function gambleLedger(p: PlayerState, now: number): number {
	const today = lagosDay(now);
	if (p.cooldowns.gambleDay !== today) {
		p.cooldowns.gambleDay = today;
		p.cooldowns.gambleLoss = 0;
	}
	return p.cooldowns.gambleLoss ?? 0;
}
/** what the player may still stake today, in naira minor, and until when the cool-off holds (0: none) */
export function gambleRoom(p: PlayerState, now: number): { leftNaira: number; coolUntil: number } {
	const today = lagosDay(now);
	const loss = p.cooldowns.gambleDay === today ? (p.cooldowns.gambleLoss ?? 0) : 0;
	const cool = p.cooldowns.gambleCoolUntil ?? 0;
	return { leftNaira: Math.max(0, GAMBLE.dailyLossCap - loss), coolUntil: cool > now ? cool : 0 };
}
/** the age gate, the cool-off and the shared daily cap, before a stake moves (refusals spend nothing); `minN`: the product's smallest stake */
function gambleGate(p: PlayerState, now: number, stake: number, what: string, minN: number) {
	if (!isAdult(p, now)) throw adultOnly(p, now, what);
	const cool = p.cooldowns.gambleCoolUntil ?? 0;
	if (cool > now) throw new GameError(`Three losses in a row. The floor manager brought water and a chair. The casino and JapaBet open for you again at ${lagosClock(cool)}, Lagos time.`);
	const loss = gambleLedger(p, now);
	const stakeN = toNaira(stake, p.currency, now);
	if (loss + stakeN > GAMBLE.dailyLossCap) {
		const left = Math.max(0, GAMBLE.dailyLossCap - loss);
		const cap = fmtMoney(GAMBLE.dailyLossCap, 'NGN');
		if (left < minN) throw new GameError(`That is today's limit: ${cap} down between the casino and JapaBet. It opens again at midnight, Lagos time.`);
		throw new GameError(`Today you can stake ${fmtMoney(fromNaira(left, p.currency, now), p.currency)} more. ${cap} down a day is the limit, across the casino and JapaBet.`);
	}
}
/** a stake went in (naira minor): the day's ledger counts it as lost until it comes back */
function gambleStake(p: PlayerState, now: number, stakeN: number) {
	p.cooldowns.gambleLoss = gambleLedger(p, now) + stakeN;
}
/** the cap was reached today (less than the casino's smallest stake left): counted once a day, for the guardrail (ROADMAP §4.3) */
function gambleCapped(p: PlayerState, ctx: Ctx) {
	const today = lagosDay(ctx.now);
	if (p.cooldowns.gambleDay === today && GAMBLE.dailyLossCap - (p.cooldowns.gambleLoss ?? 0) < CASINO.minStake && p.cooldowns.gambleCappedDay !== today) {
		p.cooldowns.gambleCappedDay = today;
		ctx.bumps?.push('casino:capped');
	}
}
/**
 * A stake settled (Wave 0.2): `backN` came back (0 for a loss), naira minor. A win pays back into the day's ledger (only
 * the ledger of the Lagos day it was staked, `sameDay`) and ends the run of losses; the third loss in a row starts the
 * 30-minute cool-off.
 */
function gambleSettle(p: PlayerState, ctx: Ctx, backN: number, sameDay: boolean, logs: LogLine[]) {
	const now = ctx.now;
	if (backN > 0) {
		if (sameDay) p.cooldowns.gambleLoss = gambleLedger(p, now) - backN;
		p.cooldowns.gambleLosses = 0;
		return;
	}
	const run = (p.cooldowns.gambleLosses ?? 0) + 1;
	if (run >= GAMBLE.coolOffAfter) {
		p.cooldowns.gambleLosses = 0;
		p.cooldowns.gambleCoolUntil = now + GAMBLE.coolOffMs;
		ctx.bumps?.push('casino:cooloff');
		logs.push({ kind: 'info', text: `Three losses in a row. Take thirty minutes: the casino and JapaBet open for you again at ${lagosClock(now + GAMBLE.coolOffMs)}, Lagos time.` });
	} else p.cooldowns.gambleLosses = run;
	gambleCapped(p, ctx);
}

// ---------- new player ----------

export function pickStart(rng: Rng): StartKey {
	const total = Object.values(STARTS).reduce((a, s) => a + s.weight, 0);
	let r = rng() * total;
	for (const [k, s] of Object.entries(STARTS)) {
		r -= s.weight;
		if (r <= 0) return k as StartKey;
	}
	return 'hustler';
}

export function newPlayer(userId: number, handle: string, start: StartKey, now: number, city: NgCity = 'lagos', dream: Dest | 'stay' | null = null, traits: string[] = [], look: Partial<Look> | null = null, origin: OriginId = 'NG'): Omit<PlayerState, 'id'> {
	const s = STARTS[start];
	const p: Omit<PlayerState, 'id'> = {
		userId,
		handle,
		start,
		phase: 'ng',
		city,
		homeCity: city,
		origin,
		currency: 'NGN',
		cash: s.cash + (start === 'hustler' ? LOAN.cash : 0),
		savings: 0,
		energy: 100,
		belle: 80,
		vibes: 70,
		pressure: s.pressure,
		english: 0,
		englishProgress: 0,
		hygiene: 70,
		skills: {},
		car: null,
		businesses: [],
		land: 0,
		landSince: null,
		dailyStreak: 0,
		lastDailyDay: 0,
		bets: [],
		partner: null,
		governorWeeks: 0,
		passport: 'none',
		passportReadyAt: null,
		bans: {},
		detainedUntil: null,
		tainted: false,
		wardrobe: [],
		record: 0,
		recordAbroad: 0,
		homes: {},
		leases: {},
		props: [],
		residence: {},
		nextPropId: 1,
		nextTenantId: 1,
		held: null,
		rentPaidNaira: 0,
		badTenantUntil: null,
		jet: null,
		pieces: [],
		rooms: {},
		nextPieceId: 1,
		furniture: [],
		avatar: normalizeLook(look),
		shift: null,
		dream,
		traits,
		weekEarned: 0,
		taxPaid: 0,
		insuranceUntil: null,
		uni: null,
		huntDay: 0,
		loan: start === 'hustler' ? { owed: LOAN.owed, weekly: LOAN.weekly } : null,
		housing: 'squat',
		job: null,
		jobLevel: 1,
		jobShifts: 0,
		status: 'none',
		items: [],
		plan: null,
		pendingEvent: null,
		milestones: [],
		cooldowns: {},
		weekShifts: 0,
		rentDueAt: nextRentDue(now),
		lastTickAt: now,
		landedAt: null,
		vacationUntil: null,
		borrowed: false,
		totalEarned: 0,
		sentHomeNaira: 0,
		shiftsWorked: 0,
		createdAt: now,
		japaAt: null,
		finishedAt: null,
		score: 0,
		// Japa Sim (SIM-SPEC §1.1, §5.2): you start at home with your birth city's stamp
		at: 'home',
		atSince: now,
		travelPref: null,
		stamps: [city],
		travelKm: 0,
		faresNaira: 0
	};
	// Japa Home (HOME-SPEC §5.5): the room for your city and its starters (raffia mat, bucket, Ghana-must-go bag)
	initHome(p, now);
	// start full, not over the top: 100 against a squat's cap of 70 or 80 read "⚡ 100/80" on the first screen (release review)
	p.energy = energyCap(p as PlayerState);
	return p;
}

// ---------- tick ----------

/** the three stats a shift is judged on when it settles (WORK-SPEC §6.11) */
export interface JudgedStats { vibes: number; hygiene: number; pressure: number }
/**
 * The tick's decay of hygiene, vibes and pressure over `mins` minutes (WORK-SPEC §6.11), pure: the formulas the tick used
 * inline, in the same order (hygiene first; vibes fall twice as fast under 25 hygiene, and faster above the pressure line
 * judged on the pressure before this decay; no pressure on the December holiday). The tick calls it; the late-settle fix
 * calls it again from a snapshot to judge a shift as you were at its end.
 */
export function decayStats(s: JudgedStats, mins: number, fx: Pick<HomeEffects, 'hygieneSlow' | 'pressureSlow'>, p: PlayerState, onVacation = false): JudgedStats {
	const hygiene = clamp((s.hygiene ?? 70) - (mins / 20) * Math.max(0.4, 1 - fx.hygieneSlow) * (hasTrait(p, 'cleanPikin') ? 0.5 : 1), 0, 100);
	const vibesDecay = mins * TIME.vibesPerMin * (s.pressure > TIME.pressureStallsVibesAbove ? TIME.pressureVibesDecay : 1) * (hygiene < 25 ? 2 : 1);
	const vibes = clamp(s.vibes + vibesDecay, 0, 100);
	let pressure = s.pressure;
	if (!onVacation) {
		const rate = (p.phase === 'ng' ? TIME.pressurePerMinNg : TIME.pressurePerMinAbroad) * (hasTrait(p, 'prayerWarrior') ? 0.75 : 1) * (1 - fx.pressureSlow) * housePressure(p);
		pressure = clamp(s.pressure + mins * rate, 0, 100);
	}
	return { vibes, hygiene, pressure };
}

export function tick(p: PlayerState, ctx: Ctx): LogLine[] {
	const logs: LogLine[] = [];
	const { now } = ctx;
	if (p.phase === 'done') {
		p.lastTickAt = now;
		return logs;
	}
	// the ledger: every money step below marks itself; anything that does not is filed as 'other' (ledger-rules finds it)
	ledgerAct(p, 'other', 'Other');
	// a plan saved with a bad dest or route (an old '__proto__' POST) would break the Japa desk: drop it
	if (p.plan && !own(own(ROUTES, p.plan.dest), p.plan.route)) p.plan = null;
	// a housing key from another city's list (a forged Lagos key in Abuja, before R1-10) falls back to this city's first
	if (!own(housingTable(p), p.housing)) {
		p.housing = Object.keys(housingTable(p))[0];
		syncHome(p, now);
	}
	// Japa Houses: a state from before leases (or built by hand in a test) gets them; dev-set housing keeps a lease (T1, T5)
	propertyDefaults(p);
	if (syncTenure(p, now)) syncHome(p, now);
	logs.push(...takeTenureLog(p));
	// Japa Home: the one-time "your room is now 3D" line after the v1 migration (players.ts withDefaults)
	logs.push(...takeMigrationLog(p));
	// CITY-ALIVE §5.1: you stood in a lot a registry rebuild retired; withDefaults sent you home and left this note
	for (const k of Object.keys(p.cooldowns)) {
		if (!k.startsWith('lotGone:')) continue;
		delete p.cooldowns[k];
		logs.push({ kind: 'info', text: `${retiredLotName(p.city, k.slice(8)) ?? 'The place you were at'} closed down. You went home.` });
	}
	const policy = ctx.policy ?? null;
	const dt = clamp(now - p.lastTickAt, 0, TIME.maxTickMs);
	const mins = dt / MIN;
	// WORK-SPEC §6.11, the late-settle fix: a shift this tick settles more than a minute after it ended is judged as you were
	// at its end (the mood bonus, the presentation and family-pressure cuts, the promotion's vibes), from a snapshot taken
	// before the decay, and it lands before any rent Saturday that came after it. Within a minute the old path runs
	const late = !!p.shift && now - p.shift.endsAt > TASK.lateSettleS * 1000 && !ctx.lateSettleOff;
	const snap: JudgedStats | null = late ? { vibes: p.vibes, hygiene: p.hygiene, pressure: p.pressure } : null;
	let judged: JudgedStats | undefined = snap ?? undefined;
	if (mins > 0) {
		const onVacation = p.vacationUntil !== null && now < p.vacationUntil;
		// your home in this city (HOME-SPEC §5.5): fridge, fan and wardrobe slow hunger and grime, a heater takes the edge off winter
		const fx = homeFx(p, policy, now);
		// hunger first: it gates energy regen. On the December holiday every aunty feeds you.
		const fedMins = onVacation ? mins : p.belle > TIME.hungryBelow ? Math.min(mins, (p.belle - TIME.hungryBelow) / -TIME.bellePerMin) : 0;
		if (!onVacation) p.belle = clamp(p.belle + mins * TIME.bellePerMin * Math.max(0.4, 1 - fx.belleSlow) * (hasTrait(p, 'ironBelle') ? 0.7 : 1), 0, 100);
		let regen = fedMins * TIME.energyPerMin;
		// winter stays abroad when you fly home for December. The coat handles outside; heat at home removes part of
		// the penalty without one, and with one it still makes the room cosier (a small bonus that stacks)
		if (isWinter(now, p.city) && !onVacation) regen *= (1 - winterPenalty(p) * (1 - fx.heating)) * (1 + ABROAD.winterHeatBonus * fx.heating);
		if (onVacation) regen *= 1.5;
		addEnergy(p, regen);
		const d = decayStats({ vibes: p.vibes, hygiene: p.hygiene, pressure: p.pressure }, mins, fx, p, onVacation);
		p.hygiene = d.hygiene;
		p.vibes = d.vibes;
		if (!onVacation) p.pressure = d.pressure;
		// the judged stats: the same decay from the snapshot, up to the shift's end only (no event roll, no other effect)
		if (snap && p.shift) {
			const jm = clamp(p.shift.endsAt - p.lastTickAt, 0, TIME.maxTickMs) / MIN;
			judged = jm > 0 ? decayStats(snap, jm, fx, p) : snap;
		}
	}

	if (p.vacationUntil !== null && now >= p.vacationUntil) {
		p.vacationUntil = null;
		// back from December: you walk in at home (SIM-SPEC §1.1)
		arriveAt(p, 'home', now);
		const back = DESTS[(Object.keys(DESTS) as Dest[]).find((d) => DESTS[d].city === p.city) ?? 'uk'].cityName;
		logs.push({ kind: 'info', text: `Back from ${homeName(p)}. Your account is lighter and your heart is full. ${isWinter(now, p.city) ? `${back} is cold again.` : `${back} did not miss you.`}` });
	}
	// Wave 0.5: every IJGB day fills a slot on the Blessing card by itself
	if (p.vacationUntil !== null && now < p.vacationUntil && p.phase === 'abroad') fillBlessing(p, ctx, logs, 'ijgb');

	// rent, weekly (PROPERTY-SPEC §3.3): per Saturday `due`, what expired before it, then the leases, then your houses
	let guard = 0;
	while (now >= p.rentDueAt && guard++ < 60) {
		const due = p.rentDueAt;
		// WORK-SPEC §6.11: a late shift that ended before this Saturday lands first, in the week it was earned
		if (late && p.shift && p.shift.endsAt <= due) settleShift(p, p.shift.endsAt, 1, logs, ctx, judged);
		p.weekEarned = 0;
		// 0. a quit notice that ran out before this Saturday evicts at its true time; the held piece goes to the mechanic
		replayExpiries(p, due, ctx, logs);
		ledgerMark(p, due, 'rentIn', 'Tenants: notices that ran out', null, { neg: { kind: 'house', label: 'Tenants: notices that ran out' } });
		// 1. every lease: covered by the advance, paid, or short (arrears, the notice fee, a quit notice; never instant eviction)
		leaseWeek(p, due, ctx, logs);
		ledgerMark(p, due, 'rent', 'Weekly rent');
		// 2. houses you own: dues, condition, tenants (phase 1b/1c); net rent income in naira
		const rentIncome = propertyWeek(p, due, ctx, logs);
		ledgerMark(p, due, 'house', 'Your houses: dues and upkeep', null, { pos: { kind: 'rentIn', label: 'Your houses: tenants' } });
		// Daddy's allowance: every Saturday in Nigeria, until the first visa application
		const allowance = STARTS[p.start]?.allowance ?? 0;
		if (allowance > 0 && p.phase === 'ng' && !p.cooldowns.allowanceCut) {
			p.cash += allowance;
			ledgerMark(p, due, 'family', "Daddy's allowance");
			logs.push({ kind: 'money', text: `Daddy's allowance: +${fmtMoney(allowance, 'NGN')}. "Have you thought about the business?"` });
		}
		// passive income and upkeep, naira-denominated, converted to your currency
		let income = 0;
		for (const b of p.businesses ?? []) income += BUSINESSES[b]?.weekly ?? 0;
		if (p.land > 0) {
			// land appreciates: track as extra value, paid when sold; nothing to do here
		}
		if (income > 0) {
			const local = fromNaira(income, p.currency, now);
			p.cash += local;
			p.totalEarned += local;
			ledgerMark(p, due, 'business', 'Business income');
			logs.push({ kind: 'money', text: `Business income: +${fmtMoney(local, p.currency)} from ${(p.businesses ?? []).map((b) => BUSINESSES[b]?.name).join(', ')}.` });
		}
		// 3. rent from your tenants lands with the business income, on its own line ("Alert don land")
		if (rentIncome > 0) {
			const local = fromNaira(rentIncome, p.currency, now);
			p.cash += local;
			p.totalEarned += local;
			ledgerMark(p, due, 'rentIn', 'Rent from your tenants');
			logs.push(rentIncomeLine(p, rentIncome, local));
		}
		if (p.car) {
			const car = CARS[p.car];
			const upkeep = Math.round(fromNaira(car.upkeep, p.currency, now) * (p.city === 'lagos' && ctx.policy === 'fuel' ? 0.5 : 1));
			if (p.cash >= upkeep) {
				p.cash -= upkeep;
				ledgerMark(p, due, 'upkeep', `Fuel and insurance: ${car.name}`);
				delete p.cooldowns.carDry;
				logs.push({ kind: 'money', text: `Fuel and insurance for the ${car.name}: −${fmtMoney(upkeep, p.currency)}. The flex continues (+${carFlexPerDay(car.flex)}✨ a day).` });
			} else {
				p.cooldowns.carDry = 1;
				logs.push({ kind: 'bad', text: `Could not fuel the ${car.name} this week. It sat there looking expensive. No flex until it is fuelled.` });
			}
		}
		if (p.loan && p.loan.owed > 0) {
			// the loan is in naira: compare like with like, in your currency, then take naira off the balance
			const owedLocal = fromNaira(p.loan.owed, p.currency, now);
			const weeklyLocal = fromNaira(p.loan.weekly, p.currency, now);
			const final = owedLocal <= weeklyLocal;
			const due = final ? owedLocal : weeklyLocal;
			if (p.cash + p.savings >= due) {
				if (p.cash >= due) p.cash -= due;
				else {
					p.savings -= due - p.cash;
					p.cash = 0;
				}
				ledgerMark(p, p.rentDueAt, 'repay', 'LAPO microfinance repayment');
				p.loan.owed = final ? 0 : p.loan.owed - p.loan.weekly;
				if (p.loan.owed <= 0) {
					p.loan = null;
					p.vibes = clamp(p.vibes + 10, 0, 100);
					logs.push({ kind: 'good', text: 'Microfinance loan cleared. The agent shook your hand and offered you a bigger one. You said no.' });
				} else logs.push({ kind: 'money', text: `Loan repayment: −${fmtMoney(due, p.currency)}. ${fmtMoney(p.loan.owed, 'NGN')} still owed.` });
			} else {
				p.pressure = clamp(p.pressure + 10, 0, 100);
				p.vibes = clamp(p.vibes - 8, 0, 100);
				logs.push({ kind: 'bad', text: `The loan officer came with two others and a register. The whole compound now knows your full name and your balance: ${fmtMoney(p.loan.owed, 'NGN')}. Repayment rolls over. 📒` });
			}
		}
		if (p.jet) {
			const jet = JETS[p.jet];
			const upkeep = fromNaira(jet.upkeep, p.currency, now);
			if (p.cash + p.savings >= upkeep) {
				if (p.cash >= upkeep) p.cash -= upkeep;
				else {
					p.savings -= upkeep - p.cash;
					p.cash = 0;
				}
				ledgerMark(p, due, 'upkeep', `Hangar, crew and fuel: ${jet.name}`);
				p.vibes = clamp(p.vibes + jet.flex, 0, 100);
				logs.push({ kind: 'money', text: `Hangar, crew and fuel for the ${jet.name}: −${fmtMoney(upkeep, p.currency)}. The flex is immeasurable (+${jet.flex}✨).` });
			} else {
				logs.push({ kind: 'bad', text: `The ${jet.name} sat in the hangar unpaid. The pilot has gone to fly for an airline.` });
			}
		}
		// 4. arrears (and estate dues) are paid now if what landed this Saturday covers them: the notice comes down
		autoPay(p, ctx, logs);
		ledgerMark(p, due, 'rent', 'Arrears and dues paid');
		// 5. the generator's fuel for the coming week comes last, from cash only: it can never cost you the roof,
		// the Loan repayment or the car (HOME-SPEC §5.4 "fuel never evicts"; review fix, it used to come before rent)
		logs.push(...chargeFuel(p, policy, p.rentDueAt + WEEK_MS));
		ledgerMark(p, due, 'upkeep', 'Generator fuel for the week');
		// the house's own vibes plus what your home gives (diminishing, capped at 14 a week, HOME-SPEC §5.5)
		// 6. plus owner's pride (+2 in your own house), inside the home cap (PROPERTY-SPEC §2.4)
		p.vibes = clamp(p.vibes + housingOf(p).weeklyVibes + Math.min(HOME.weeklyVibes, homeFx(p, policy, now).weeklyVibes + homePride(p)), 0, 100);
		p.weekShifts = 0;
		p.rentDueAt += WEEK_MS;
	}
	// after the loop: notices and the held piece up to now (a player who was away replays knock, notice and locks at
	// their true times), stale Jide and listing cooldowns, and the marks net worth reads (PROPERTY-SPEC §3.3)
	propertyTick(p, ctx, now, logs);
	ledgerMark(p, now, 'house', 'Your houses', null, { pos: { kind: 'rentIn', label: 'Your houses: tenants' } });
	// a generator that ran dry (short on Saturday, or newly needed) comes back on once cash covers the rest of
	// the week, never touching this Saturday's rent (review fix: it used to stay off all week)
	if (p.phase === 'ng') logs.push(...refuel(p, policy, now, p.rentDueAt, rentThisWeek(p, now)));
	ledgerMark(p, now, 'upkeep', 'Generator fuel');

	// the car flex lands every day you wake up with it fuelled, not once a week
	if (p.car && !p.cooldowns.carDry && own(CARS, p.car)) {
		const today = lagosDay(now);
		if ((p.cooldowns.flexDay ?? 0) !== today) {
			if (p.cooldowns.flexDay) p.vibes = clamp(p.vibes + carFlexPerDay(CARS[p.car].flex), 0, 100);
			p.cooldowns.flexDay = today;
		}
	}

	if (p.phase === 'abroad') {
		const weeks = weeksAbroad(p, now);
		if (p.status === 'student' && weeks >= ABROAD.graduateAfterWeeks) {
			p.status = 'graduate';
			addMilestone(p, 'graduate', logs, 'You graduated. Post-study work permit secured, full-time hours unlocked.');
		}
		if (isWinter(now, p.city) && !p.milestones.includes('firstWinter')) {
			addMilestone(p, 'firstWinter', logs, 'First winter. You have discovered that cold is a place, not a temperature.');
		}
		// the next step abroad, said once when it opens: the PR and citizenship forms only live on the 🛂 office's
		// sheet, and nothing else pointed there (release balance review)
		const office = PLACES[p.city]?.find((x) => x.widgets?.includes('status'))?.name ?? 'the immigration office';
		if ((p.status === 'graduate' || p.status === 'worker') && weeks >= ABROAD.prAfterWeeks && !p.cooldowns.nudgePr) {
			p.cooldowns.nudgePr = 1;
			logs.push({ kind: 'good', text: `🛂 ${weeks} weeks in. You can apply for permanent residence now: ${fmtMoney(ABROAD.prSavings[p.currency], p.currency)} in savings, then the form at ${office}.` });
		}
		if (p.status === 'pr' && weeks >= ABROAD.citizenAfterWeeks && !p.cooldowns.nudgeCitizen) {
			p.cooldowns.nudgeCitizen = 1;
			logs.push({ kind: 'good', text: `🛂 ${weeks} weeks in. Citizenship is open: pass the ${ABROAD.citizenTest.names[p.currency] || 'citizenship test'} and pay ${fmtMoney(ABROAD.citizenFee[p.currency] ?? 0, p.currency)} at ${office}.` });
		}
	}

	// shift ends: pay lands (late: judged at its end, converted at its end, §6.11)
	if (p.shift && now >= p.shift.endsAt) {
		if (late) settleShift(p, p.shift.endsAt, 1, logs, ctx, judged);
		else settleShift(p, now, 1, logs, ctx);
	}

	// first-minute checklist reward ("Welcome to Lagos", or Abuja, or PH): a Nigeria thing
	if (p.phase === 'ng' && !p.cooldowns.tutorialDone && p.job && p.shiftsWorked > 0 && p.cooldowns.ateOnce && toNaira(p.savings, p.currency, now) >= 10_000 * 100) {
		p.cooldowns.tutorialDone = 1;
		p.vibes = clamp(p.vibes + 10, 0, 100);
		logs.push({ kind: 'good', text: `You have a job, a shift behind you, food in your belly and ₦10,000 saved. Welcome to ${own(NG_CITY_INFO, p.city)?.name ?? homeName(p)}. +10✨ 🎉` });
	}

	// passport arrives
	if (p.passport === 'pending' && p.passportReadyAt !== null && now >= p.passportReadyAt) {
		p.passport = 'ok';
		p.passportReadyAt = null;
		logs.push({ kind: 'good', text: 'Your international passport is ready. Green, 32 pages, and the most valuable thing you own.' });
	}
	// the shared justice path (justice.ts): advance the cell, bail, court and jail; a guilty verdict abroad deports after the term
	{
		const j = tickJustice(p, { now, timeScale: ctx.timeScale }, logs);
		if (j.deport) deportHome(p, now, logs, 'A criminal conviction. Immigration took it from there, after the sentence.', ctx.timeScale, ctx);
	}
	// a non-justice detention (an event's detainMs) still releases the old way
	if (!p.justice && p.detainedUntil !== null && now >= p.detainedUntil) {
		p.detainedUntil = null;
		logs.push({ kind: 'info', text: 'Released. "Go and sin no more." The officer kept your charger.' });
	}

	// random life: black tax abroad, street wahala in Lagos
	if (!p.pendingEvent && mins > 0 && p.vacationUntil === null) {
		const hours = mins / 60;
		const perHour = p.phase === 'abroad' ? ABROAD.eventChancePerHour : NG_EVENT_CHANCE_PER_HOUR;
		const chance = Math.min(0.6, 1 - Math.pow(1 - perHour, hours));
		if (ctx.rng() < chance) {
			// a prepaid meter ends estimated bills (HOME-SPEC §5.4); a net placed over your bed keeps most mosquitoes off
			const fx = homeFx(p, policy, now);
			const hasPower = fx.noBill || (p.city === 'lagos' && ctx.policy === 'light');
			// the morning after needs a night before: tagged events only find players who went out lately, in the city they name
			const wentOut = (k: string) => (p.cooldowns[`night:${k}`] ?? 0) > now - NIGHT_WINDOW_MS;
			// Japa Houses (PROPERTY-SPEC §4.2): 'any' events follow a house abroad; a house event needs a target and waits out
			// the weekly cap; Mummy's house ends the "landlord increased rent" ask for good
			const needs = (e: (typeof EVENTS)[number]) => !e.requires || (e.requires === 'car' ? !!p.car : e.requires === 'land' ? (p.land ?? 0) > 0 : true);
			const pool = EVENTS.filter((e) => (e.phase === p.phase || e.phase === 'any') && e.weight > 0 && (!e.adult || isAdult(p, now)) && needs(e) && eventEligible(p, e, ctx) && !(e.key === 'nepa' && hasPower) && (!e.after || e.after.some(wentOut)) && (!e.cities || e.cities.includes(p.city)));
			// house events together stay at or under a quarter of the pool
			const base = (e: (typeof EVENTS)[number]) => (e.key === 'malaria' && fx.net ? e.weight * 0.4 : eventWeight(p, e));
			const houseW = pool.filter(isHouseEvent).reduce((a, e) => a + base(e), 0);
			const otherW = pool.filter((e) => !isHouseEvent(e)).reduce((a, e) => a + base(e), 0);
			const scale = houseW > otherW / 3 && houseW > 0 ? otherW / 3 / houseW : 1;
			const weight = (e: (typeof EVENTS)[number]) => base(e) * (isHouseEvent(e) ? scale : 1);
			const total = pool.reduce((a, e) => a + weight(e), 0);
			let r = ctx.rng() * total;
			let ev = pool[0];
			for (const e of pool) {
				r -= weight(e);
				if (r <= 0) {
					ev = e;
					break;
				}
			}
			// a house event's target (the house, the unit, Uncle Bayo's amount) is fixed at roll time
			const target = ev && isHouseEvent(ev) ? pickEventTarget(p, ev, ctx.rng(), ctx) : null;
			if (ev && (!isHouseEvent(ev) || target)) {
				// black tax grows with what home hears you earn (ABROAD.askScaleNaira); the amount in the text follows
				const listed = ev.askNaira ?? 0;
				const ask = listed ? Math.max(listed, Math.round((listed * askScale(p, now)) / 10_000) * 10_000) : 0;
				const text = ask > listed ? `${ev.text.replace(`₦${listed.toLocaleString('en-US')}`, `₦${ask.toLocaleString('en-US')}`)} Somebody told them what you earn.` : target ? fillEvent(ev.text, target.vars) : ev.text;
				p.pendingEvent = {
					...(target?.prop !== undefined ? { prop: target.prop } : {}),
					...(target?.unit !== undefined ? { unit: target.unit } : {}),
					...(target?.amount !== undefined ? { amount: target.amount } : {}),
					key: ev.key,
					text,
					askNaira: ask,
					options: ask
						? [{ key: 'send', label: `Send ₦${ask.toLocaleString('en-US')}` }, { key: 'refuse', label: 'Say you are "managing" too' }]
						: ev.options.map((o) => ({ key: o.key, label: o.label })),
					at: now
				};
				// a house event names the city the house is in ("Abuja: Omo onile at the gate of your Wuse house")
				const at = target?.prop !== undefined ? p.props.find((x) => x.id === target.prop)?.city : undefined;
				logs.push({ kind: 'event', text: `${p.phase === 'abroad' ? 'Message from home' : (own(NG_CITY_INFO, at ?? p.city)?.name ?? 'Lagos')}: ${text}` });
			}
		}
	}

	// football bets settle after the final whistle
	if (p.bets?.length && ctx.betSalt) {
		const keep: Bet[] = [];
		for (const b of p.bets) {
			if (now < b.resolvesAt) {
				keep.push(b);
				continue;
			}
			const fx = fixturesFor(b.day, ctx.betSalt)[b.fixture];
			if (!fx) continue;
			// the stake was paid in the currency you had then; a flight since must not turn kobo into pence
			const bc = b.currency ?? 'NGN';
			// Wave 0.2: the result goes into the day's ledger (the day it was staked) and the run of losses
			const sameDay = b.day === lagosDay(now);
			if (fx.result === b.pick) {
				const win = convert(Math.round(b.stake * b.odds), bc, p.currency, now);
				p.cash += win;
				p.totalEarned += win;
				ledgerMark(p, Math.min(now, b.resolvesAt), 'win', `JapaBet won: ${fx.home} v ${fx.away}`);
				logs.push({ kind: 'money', text: `Bet won: ${fx.home} v ${fx.away} ended ${fx.result}. +${fmtMoney(win, p.currency)} at ${b.odds.toFixed(1)}.` });
				gambleSettle(p, ctx, toNaira(Math.round(b.stake * b.odds), bc, now), sameDay, logs);
			} else {
				logs.push({ kind: 'bad', text: `Bet lost: ${fx.home} v ${fx.away} ended ${fx.result}. ${fmtMoney(b.stake, bc)} gone. The ref was blind.` });
				gambleSettle(p, ctx, 0, sameDay, logs);
			}
		}
		p.bets = keep;
	}

	// visa decisions and pool draws
	const plan = p.plan;
	if (plan) {
		if ((plan.visa === 'applied' || plan.visa === 'processing') && plan.visaReadyAt !== null && now >= plan.visaReadyAt) {
			const route = ROUTES[plan.dest][plan.route];
			if (route.interview) {
				plan.visa = 'interview';
				const keys = Object.keys(INTERVIEW_QUESTIONS);
				plan.interviewQ = keys[Math.floor(ctx.rng() * keys.length)];
				plan.visaReadyAt = null;
				logs.push({ kind: 'event', text: 'Your interview slot at the US embassy is here. Dress well. Say less.' });
			} else {
				resolveVisa(p, plan, plan.visaOutcome === true, logs, ctx);
			}
		}
		if (plan.inPool && plan.nextDrawAt !== null) {
			const pool = ROUTES[plan.dest][plan.route].pool!;
			let g = 0;
			while (plan.inPool && plan.nextDrawAt !== null && now >= plan.nextDrawAt && g++ < 30) {
				plan.draws += 1;
				if (ctx.rng() < pool.odds) {
					plan.inPool = false;
					plan.hasOffer = true;
					plan.nextDrawAt = null;
					addMilestone(p, 'offer', logs, `${pool.name} #${plan.draws}: selected. ${DESTS[plan.dest].offerName[plan.route]} received.`);
				} else {
					plan.nextDrawAt += pool.intervalMs / ctx.timeScale;
					const lines = FAIL_COPY.drawLost[plan.dest] ?? ['{pool} #{n}: not selected. Next draw in {next}. 🎣'];
					logs.push({ kind: 'bad', text: fill(lines[variant(p.id, plan.draws, lines.length)], { pool: pool.name, n: plan.draws, next: waitText(pool.intervalMs / ctx.timeScale) }) });
				}
			}
		}
	}

	p.lastTickAt = now;
	p.score = computeScore(p, now);
	trackState(p, ctx);
	return logs;
}

/**
 * Wave 0.1: the steps of the arc this state shows, recorded once per life (track). Reading the state, not the code path,
 * catches every way in (a hustle's offer, a pool draw, Express Entry PR at the border). Event steps (the decision, the
 * IELTS sitting) are tracked where they happen. 'born' carries the life's own birth time.
 */
function trackState(p: PlayerState, ctx: Ctx) {
	if (!ctx.bumps || !(p.userId > 0) || !(p.id > 0)) return;
	const now = ctx.now;
	track(p, ctx, 'born', p.createdAt ?? now);
	if (p.job) track(p, ctx, 'job', now);
	if (p.shiftsWorked > 0) track(p, ctx, 'shift1', now);
	if (p.cooldowns.tutorialDone) track(p, ctx, 'checklist', now);
	if (p.passport !== 'none' || p.phase !== 'ng') track(p, ctx, 'passport_ordered', now);
	if (p.passport === 'ok' || p.phase !== 'ng') track(p, ctx, 'passport_ready', now);
	const plan = p.plan;
	if (plan) {
		track(p, ctx, 'plan', now);
		if (plan.hasOffer) track(p, ctx, 'offer', now);
		if (plan.depositPaid) track(p, ctx, 'deposit', now);
		if (plan.visa !== 'none') track(p, ctx, 'visa_applied', now);
		const route = own(own(ROUTES, plan.dest), plan.route);
		if (route && p.phase === 'ng' && route.proofOfFunds > 0 && p.savings >= localCost(p, route.proofOfFunds, destCurrency(plan.dest), now)) track(p, ctx, 'pof', now);
	}
	if (p.phase !== 'ng' || p.landedAt) {
		track(p, ctx, 'flew', now);
		track(p, ctx, 'landed', now);
	}
	if (p.milestones.includes('firstPay')) track(p, ctx, 'pay_abroad', now);
	if (p.status === 'graduate' || p.milestones.includes('graduate')) track(p, ctx, 'graduate', now);
	if (p.status === 'pr' || p.status === 'citizen') track(p, ctx, 'pr', now);
	if (p.status === 'citizen') track(p, ctx, 'citizen', now);
	if (p.phase === 'done') track(p, ctx, 'ended', now);
}

/** What home thinks you make abroad: your best allowed shift, in naira, over ABROAD.askScaleNaira (at least 1). */
function askScale(p: PlayerState, now: number): number {
	if (p.phase !== 'abroad') return 1;
	const fam = careerFamily(p.job);
	const best = Math.max(0, ...Object.values(ABROAD_JOBS[p.city] ?? {}).filter((j) => j.partTime || (p.status !== 'student' && j.career === fam)).map((j) => j.pay));
	return Math.max(1, toNaira(best, p.currency, now) / 100 / ABROAD.askScaleNaira);
}

/**
 * Pays out a finished (or abandoned) shift. `fraction` < 1 means you left early. `judged`: the stats at the shift's end on
 * the late-settle path (WORK-SPEC §6.11); otherwise they are read from `p` now. Task tips and stars (§6.10) are added here:
 * tips after every cut and before tax, stars banked toward promotion in Nigeria, skill for 3-star tasks. A shift with no
 * `tk` adds exactly nothing.
 */
function settleShift(p: PlayerState, now: number, fraction: number, logs: LogLine[], ctx?: Pick<Ctx, 'bumps'>, judged?: JudgedStats) {
	const sh = p.shift;
	if (!sh) return;
	p.shift = null;
	const st: JudgedStats = judged ?? { vibes: p.vibes, hygiene: p.hygiene, pressure: p.pressure };
	// pay is in the currency of the place you clocked in; a border since must not turn kobo into pence
	const cur = sh.cur ?? p.currency;
	const home = cur === 'NGN';
	let pay = Math.round(convert(sh.pay, cur, p.currency, now) * fraction);
	let note = '';
	if (fraction >= 1) {
		if (st.vibes >= 70) {
			pay = Math.round(pay * (1 + SHIFT.goodVibesBonus));
			note += ` Good mood: +${Math.round(SHIFT.goodVibesBonus * 100)} %.`;
		}
		if (st.hygiene < 40) {
			pay = Math.round(pay * (1 - SHIFT.dirtyPenalty));
			note += ' Oga mentioned "presentation".';
		}
	} else {
		pay = Math.round(pay * (1 - SHIFT.earlyPenalty));
		note = ' Left early. Pay was cut.';
	}
	if (hasTrait(p, 'lazybone')) pay = Math.round(pay * 0.9);
	// abroad, family pressure in the red follows you to work: the phone rings all shift
	if (!home && st.pressure > TIME.pressureStallsVibesAbove) {
		pay = Math.round(pay * (1 - ABROAD.pressurePayPenalty));
		note += ` Family pressure: your phone rang all shift (−${Math.round(ABROAD.pressurePayPenalty * 100)} %).`;
	}
	// WORK-SPEC §6.10: task tips land with the pay, after every cut (they were earned for tasks already done) and before
	// tax; they count in weekEarned, tax and totalEarned like the pay
	const tk = sh.tk;
	const tips = tk && tk.tips > 0 ? convert(tk.tips, cur, p.currency, now) : 0;
	const stars = tk?.stars ?? 0;
	const threes = tk ? tk.done.filter((x) => x.s === 3).length : 0;
	pay += tips;
	const fam = taskFamily(home ? 'ng' : 'abroad', p.city, sh.job);
	const taskNote = tips > 0 ? ` (${fam ? tipWord(fam, !home) : 'tips'} ${fmtMoney(tips, p.currency)} · ⭐ ${stars})` : stars > 0 ? ` (⭐ ${stars})` : '';
	// income tax: a weekly allowance, then the basic rate, and abroad a higher band. The governor can suspend it.
	const tax = sh.taxFree ? 0 : incomeTax(p, pay, home);
	p.weekEarned = (p.weekEarned ?? 0) + pay;
	if (tax > 0) {
		pay -= tax;
		p.taxPaid = (p.taxPaid ?? 0) + tax;
		note += ` Tax: −${fmtMoney(tax, p.currency)}.`;
	}
	// the ride to work, paid out of the pay (never more than the pay)
	const ride = Math.min(Math.max(0, pay), convert(sh.ride ?? 0, cur, p.currency, now));
	if (ride > 0) {
		pay -= ride;
		note += ` Ride: −${fmtMoney(ride, p.currency)}.`;
	}
	p.cash += pay;
	p.totalEarned += pay;
	{
		// the ledger: the pay as it lands (after tax, like a payslip credit) and the task tips, dated when the shift ended
		// (or you left); one row a shift, not three: tax on every shift would be half the statement
		const ng = home ? own(NG_JOBS, sh.job) : undefined;
		const name = ng ? ng.levels[Math.min(Math.max(p.jobLevel, 1), 5) - 1]?.title ?? ng.name : (own(ABROAD_JOBS[p.city], sh.job)?.name ?? 'your shift');
		ledgerParts(p, now, [
			{ kind: 'pay', label: `Pay: ${name}${fraction < 1 ? ', left early' : ''}${tax > 0 ? ', after tax' : ''}`, dc: pay - tips },
			{ kind: 'tip', label: 'Task tips', dc: tips }
		]);
	}
	// the end card (§7.6): what actually landed
	p.lastShift = { at: now, job: sh.job, cur: p.currency, net: pay, tips, stars, early: fraction < 1, ...(tk?.done.length ? { done: tk.done.length } : {}) };
	// only a shift worked to the end counts (security review ECON-3): clocking in and out at once farmed the election bar
	if (fraction >= 1) {
		p.shiftsWorked += 1;
		if (ctx) tally(p, ctx, 'shift');
	}
	if (home) {
		const job = own(NG_JOBS, sh.job);
		if (job) {
			p.jobShifts += 1;
			gainSkill(p, job.skill);
			// §5.4: 0.05 skill a 3-star task; no call at all without one, so the state is exactly today's
			if (threes > 0) gainSkill(p, job.skill, TASK.xpPer3Star * threes);
			logs.push({ kind: 'money', text: `Shift done as ${job.levels[Math.min(p.jobLevel, 5) - 1].title}: +${fmtMoney(pay, p.currency)}${taskNote}.${note}` });
			const need = promoteAfter(sh.job, p.jobLevel);
			// §5.3: stars bank toward the job you hold; every 12 is a shift of credit, capped per step
			const career = !!job.exportable;
			const starsBefore = p.jobStars ?? 0;
			if (stars > 0 && sh.job === p.job) p.jobStars = starsBefore + stars;
			const total = p.jobShifts + creditFor(p.jobStars ?? 0, need, career);
			const before = p.jobShifts - 1 + creditFor(starsBefore, need, career);
			if (p.jobLevel < 5 && total >= need) {
				if (st.vibes >= PROMOTE_MIN_VIBES) {
					const early = need - p.jobShifts;
					p.jobLevel += 1;
					p.jobShifts = 0;
					if (p.jobStars !== undefined) p.jobStars = 0;
					const next = job.levels[p.jobLevel - 1];
					logs.push({ kind: 'good', text: early > 0 ? `Promoted ${early === 1 ? 'a shift' : `${early} shifts`} early: your stars counted. ${next.title}: ${fmtMoney(next.pay, 'NGN')} a shift now.` : `Promoted: ${next.title}. ${fmtMoney(next.pay, 'NGN')} a shift now.` });
				} else if (before < need) {
					// said once, when the total crosses `need` (a settle can add two: a shift and a credit)
					logs.push({ kind: 'info', text: `You are due a promotion but your vibes are under ${PROMOTE_MIN_VIBES}. Oga noticed.` });
				}
			}
		}
	} else {
		const job = own(ABROAD_JOBS[p.city], sh.job);
		if (job) {
			gainSkill(p, job.skill);
			if (threes > 0) gainSkill(p, job.skill, TASK.xpPer3Star * threes);
			if (sh.partTime) p.weekShifts += 1;
			logs.push({ kind: 'money', text: `${job.name}: +${fmtMoney(pay, p.currency)}${taskNote}.${note}` });
			addMilestone(p, 'firstPay', logs, `First pay abroad. ${fmtMoney(pay, p.currency)} is ${fmtMoney(toNaira(pay, p.currency, now), 'NGN')}. You did the maths. Everyone does the maths.`);
		}
	}
}

/**
 * The embassy decides. Writes the feed line and the letter together, so the card and the feed always agree.
 * `finalOdds` is the odds on the day (after an interview answer), in [0, 1].
 */
function resolveVisa(p: PlayerState, plan: Plan, granted: boolean, logs: LogLine[], ctx: Ctx, finalOdds = plan.visaOdds) {
	const d = DESTS[plan.dest];
	const route = ROUTES[plan.dest][plan.route];
	const cur = d.currency;
	const now = ctx.now;
	// what the officer saw on the day you applied; an application from before snapshots is judged on today's file
	const snap = plan.appSnap ?? snapFromState(p, plan, now, localCost(p, route.proofOfFunds, cur, now), route.visaFee, localCost(p, route.visaFee, cur, now));
	const odds = Math.round(clamp(finalOdds * 100, 3, 97));
	const attempt = (plan.refusals ?? 0) + 1;
	const visaName = d.visaName[plan.route];
	const home: NgCity = isNgCity(p.city) ? p.city : (p.homeCity ?? 'lagos');
	track(p, ctx, 'decision_opened', now);
	if (granted) {
		plan.visa = 'granted';
		track(p, ctx, 'granted', now);
		tally(p, ctx, `granted:${plan.dest}`);
		const note = grantNote(snap.parts, plan.dest);
		addMilestone(p, 'visa', logs, `${visaName} GRANTED. ${d.flag} ${note} Buy the ticket before the naira moves again.`);
		p.vibes = clamp(p.vibes + 25, 0, 100);
		pushLetter(p, { kind: 'granted', at: now, dest: plan.dest, route: plan.route, odds, attempt, note, city: d.city, home, amount: snap.fee, cur, naira: snap.feeNaira, line: grantedLine(plan.dest, home, odds, attempt) });
	} else {
		plan.visa = 'refused';
		p.vibes = clamp(p.vibes - 20, 0, 100);
		// reasons first: they read the hidden flags and the refusal count before this refusal changes them
		const { primary, extra } = refusalReasons(p, plan, snap, now);
		const reasons = [primary, ...extra].map((r) => ({ key: r.key, official: r.official, joke: r.joke }));
		track(p, ctx, 'refused', now);
		tally(p, ctx, `refused:${primary.key}`);
		plan.refusals = attempt;
		p.refusalsTotal = (p.refusalsTotal ?? 0) + 1;
		const base = { kind: 'refused' as const, dest: plan.dest, route: plan.route, odds, attempt, reasons, amount: snap.fee, cur, naira: snap.feeNaira, home, line: refusedLine(plan.dest, plan.route, primary, snap.fee, odds, !!(plan.fakeOffer || plan.pofFlagged)) };
		if (plan.fakeOffer || plan.pofFlagged) {
			const fake = !!plan.fakeOffer;
			const flagged = !!plan.pofFlagged;
			// flagged by the statement itself (a lump sum, funds.ts), not by Mr Bayo's 48-hour loan
			const lumped = flagged && !plan.pofWaived && !!snap.lumpSum && !snap.lumpSum.explained;
			const by = plan.offerBy && own(HUSTLES, plan.offerBy) ? plan.offerBy : plan.route === 'study' ? 'agentEmeka' : 'cosSeller';
			// what dies with the plan, said out loud (release balance review: a flagged statement wiped a real offer and a paid deposit in silence)
			const lost = [plan.hasOffer && !fake ? 'the offer' : '', plan.depositPaid ? 'the tuition deposit' : ''].filter(Boolean);
			const lostText = `The plan is gone${lost.length ? `, and ${lost.join(' and ')} with it` : ''}. A new plan waits out the ban.`;
			plan.hasOffer = fake ? false : plan.hasOffer;
			plan.fakeOffer = false;
			plan.pofWaived = false;
			plan.pofFlagged = false;
			if (!p.bans) p.bans = {};
			p.bans[plan.dest] = now + BAN_MS / ctx.timeScale;
			const until = p.bans[plan.dest]!;
			// the plan dies with the lie: offer, deposit and applications are gone, and a new plan waits out the ban
			if (p.plan === plan) p.plan = null;
			// the scam is revealed with the refusal: the affidavit goes in first, so the refusal is the newest letter
			const back = backTo(jobTitleOf(p));
			if (flagged && !lumped) {
				const h = HUSTLES.pofLoan;
				// stories are sworn in the first person on the affidavit and read in the second on the Moment: neither, here
				const story = `The embassy had seen that 48-hour statement eleven times this month. The ${fmtMoney(snap.pofNaira, 'NGN')} belonged to Mr Bayo.`;
				pushLetter(p, { kind: 'scammed', at: now, who: h.name, amount: h.price, cur: 'NGN', story, back, line: scammedLine('pofLoan', h.price, { revealed: 'pofCaught', pofNaira: snap.pofNaira, back, who: h.name }) });
			}
			if (fake) {
				const h = HUSTLES[by];
				const story = by === 'cosSeller' ? 'The care home in Luton on the CoS is a pin in a field. The CoS will process forever.' : plan.route === 'study' ? "The 'university' has a free-template website and no students. The officer knows the template." : "The 'company' has a free-template website and no staff. The officer knows the template.";
				pushLetter(p, { kind: 'scammed', at: now, who: h.name, amount: h.price, cur: 'NGN', story, back, line: scammedLine(by, h.price, { revealed: 'fakeOffer', back, who: h.name, story }) });
			}
			const gone = by === 'cosSeller' ? 'The seller\'s profile now says "Open to work".' : "The agent's DP is now a wig.";
			logs.push({
				kind: 'bad',
				text: fake
					? `${visaName} REFUSED for deception. ${primary.joke} Banned from ${theCountry(plan.dest)} until ${lagosDate(until)}. The plan, the offer and the deposit are gone. ${gone} 🚫`
					: lumped
						? `${visaName} REFUSED for deception. ${fmtMoney(snap.lumpSum!.naira, 'NGN')} went into your savings on ${lagosDate(snap.lumpSum!.at)} and nothing you earned or sold explains it. Banned from ${theCountry(plan.dest)} until ${lagosDate(until)}. ${lostText} 🚫`
					: `${visaName} REFUSED for deception. Same bank, same ${fmtMoney(snap.pofNaira, 'NGN')}, same 48 hours, eleven other applicants this month. Banned from ${theCountry(plan.dest)} until ${lagosDate(until)}. ${lostText} Mr Bayo POF Services is "not available". 🚫`
			});
			pushLetter(p, { ...base, at: now, until, deception: true });
		} else {
			logs.push({ kind: 'bad', text: `${visaName} REFUSED. ${primary.joke} Fee gone: ${fmtMoney(snap.feeNaira, 'NGN')}. You can apply again. 🥲` });
			pushLetter(p, { ...base, at: now });
		}
	}
	plan.visaReadyAt = null;
	plan.visaOutcome = null;
	plan.visaNotified = false;
}

// ---------- odds ----------

export function visaOdds(p: PlayerState, plan: Plan, now: number, timeScale = 1): { odds: number; parts: { key: string; label: string; delta: number }[] } {
	const route = ROUTES[plan.dest][plan.route];
	const parts: { key: string; label: string; delta: number }[] = [{ key: 'base', label: 'Base', delta: Math.round(route.baseOdds * 100) }];
	let odds = route.baseOdds * 100;
	const startBonus = STARTS[p.start].visaBonus;
	if (startBonus) {
		odds += startBonus;
		parts.push({ key: 'uncle', label: 'Uncle "knows someone"', delta: startBonus });
	}
	if (route.minEnglish > 0 && p.english > route.minEnglish) {
		const halfBands = Math.floor((p.english - route.minEnglish) / 5);
		const b = Math.min(VISA.englishBonusMax, halfBands * VISA.englishBonusPerHalfBand);
		if (b) {
			odds += b;
			parts.push({ key: 'english', label: 'English above the minimum', delta: b });
		}
	}
	if (route.proofOfFunds > 0) {
		const pofLocal = localCost(p, route.proofOfFunds, destCurrency(plan.dest), now);
		if (p.savings >= pofLocal * VISA.savingsBonusMultiple) {
			odds += VISA.savingsBonus;
			parts.push({ key: 'savings', label: 'Savings well above proof of funds', delta: VISA.savingsBonus });
		}
	}
	if (p.vibes < WORK_MIN_VIBES) {
		odds += VISA.lowVibesPenalty;
		parts.push({ key: 'lowVibes', label: 'You look like you have not slept', delta: VISA.lowVibesPenalty });
	}
	if ((p.record ?? 0) > 0) {
		const r = Math.max(VISA.recordPenaltyMax, VISA.recordPenalty * p.record);
		odds += r;
		parts.push({ key: 'record', label: `Police record (${p.record} arrest${p.record > 1 ? 's' : ''})`, delta: r });
	}
	if (plan.oddsBonus) {
		odds += plan.oddsBonus;
		parts.push({ key: 'prophecy', label: 'Prophecy', delta: plan.oddsBonus });
	}
	if (hasTrait(p, 'sweetMouth')) {
		odds += 3;
		parts.push({ key: 'sweetMouth', label: 'Sweet mouth', delta: 3 });
	}
	if (isGraduate(p)) {
		odds += CAMPUS.gradVisaBonus;
		parts.push({ key: 'degree', label: `Degree (${degreeClass(cgpaOf(p))})`, delta: CAMPUS.gradVisaBonus });
	}
	if (p.dream === plan.dest) {
		odds += 3;
		parts.push({ key: 'dream', label: 'You always said this one', delta: 3 });
	}
	// Japa Houses (PROPERTY-SPEC §3.4): a Nigerian home with a deed or better, held a week (÷ TIME_SCALE), is a tie
	const house = houseVisaPart(p, now, timeScale);
	if (house) {
		odds += house.delta;
		parts.push({ key: 'house', label: house.label, delta: house.delta });
	}
	return { odds: clamp(odds, 3, 97) / 100, parts };
}

// ---------- actions ----------

const FINISHED_TEXT = 'This life is finished. Start a new one from your profile.';
const holidayText = (p: PlayerState) => `You are in Lagos till ${lagosDate(p.vacationUntil!)} Lagos time. ${DESTS[(Object.keys(DESTS) as Dest[]).find((d) => DESTS[d].city === p.city) ?? 'uk'].cityName} can wait; Aunty is feeding you.`;
const cellText = (p: PlayerState, now: number) => {
	const mins = Math.ceil((p.detainedUntil! - now) / MIN);
	return `You are detained for another ${mins > 90 ? `${Math.round(mins / 60)} hours` : `${mins} min`}. Eat, call home, wait. A friend can bail you from your profile.`;
};
/**
 * WORK-SPEC §6.12: the three refusals every task op makes itself (task ops do not go through act()): a finished life, the
 * December holiday and a cell, in act()'s own words. Throws a GameError; returns nothing when none applies.
 */
export function commonRefusal(p: PlayerState, now: number): void {
	if (p.phase === 'done') throw new GameError(FINISHED_TEXT);
	if (p.vacationUntil !== null && now < p.vacationUntil) throw new GameError(holidayText(p));
	if (p.detainedUntil !== null && now < p.detainedUntil) throw new GameError(cellText(p, now));
}

export function act(p: PlayerState, a: Action, ctx: Ctx): LogLine[] {
	const logs: LogLine[] = [];
	const { now, rng } = ctx;
	if (p.phase === 'done' && a.type !== 'returnHome') throw new GameError(FINISHED_TEXT);
	// the ledger: this action's money goes on the statement under its own name (inner steps mark their own rows)
	const led = a.type === 'go' ? null : actionLedger(p, a);
	if (led) ledgerAct(p, led.kind, led.label);
	// the in-city move has its own checks, in the order SIM-SPEC §1.5 gives (the cell and the holiday say it their way)
	if (a.type === 'go') {
		goTo(p, a, ctx, logs, true);
		p.score = computeScore(p, now);
		return logs;
	}
	const onVacation = p.vacationUntil !== null && now < p.vacationUntil;
	// on the December holiday you are in Lagos: the city you live in abroad can wait
	if (onVacation && ON_HOLIDAY_NOT.has(a.type) && !(a.type === 'leisure' && (a.key === 'call' || a.key === 'bathe'))) {
		throw new GameError(holidayText(p));
	}
	if (p.detainedUntil !== null && now < p.detainedUntil && !allowedInCell(a)) {
		if (a.type === 'buyHome' || a.type === 'buyMyRental' || a.type === 'sellHome') throw new GameError('You cannot sign a deed from a cell.');
		throw new GameError(cellText(p, now));
	}
	// the court holds your passport while a case runs or a warrant stands (justice.ts): no travel, no applications
	if (passportHeld(p) && PASSPORT_HELD_BLOCKS.has(a.type)) throw new GameError('Your passport is with the court. No flights and no applications until this case is behind you.');
	// SIM-SPEC §1.6: place actions need you there (a phone action runs anywhere; actWithGo travels first)
	requireAt(p, a, ctx);

	switch (a.type) {
		case 'work': {
			if (onVacation) throw new GameError(`You are in ${homeName(p)} spraying money. Work can wait.`);
			if (p.detainedUntil !== null && now < p.detainedUntil) throw new GameError(`You are detained until ${new Date(p.detainedUntil).toLocaleTimeString()}. Reflect.`);
			if (p.pendingEvent) throw new GameError('Your phone is ringing. Deal with it first.');
			if (p.shift) throw new GameError(`You are already on shift until ${new Date(p.shift.endsAt).toLocaleTimeString()}. Clock out early if you must.`);
			if (p.vibes < WORK_MIN_VIBES) throw new GameError('Vibes too low to face work. Eat something nice, call home, go out.');
			const shiftMs = SHIFT.ms / ctx.timeScale;
			if (p.phase === 'ng') {
				if (!p.job) throw new GameError('You do not have a job. Pick one in the city.');
				const job = NG_JOBS[p.job];
				if (job.city !== p.city) throw new GameError(`Your job is in ${NG_CITY_INFO[job.city].name}. Fly back, or take a job here.`);
				if (job.minVibes && p.vibes < job.minVibes) throw new GameError(`${job.name} needs vibes of at least ${job.minVibes}.`);
				if (job.minVibes && p.hygiene < 25) throw new GameError('Bathe first. People are stepping back when you talk.');
				needEnergy(p, Math.round(job.energy * (hasTrait(p, 'lazybone') ? 0.8 : 1)));
				const lvl = job.levels[p.jobLevel - 1];
				const bonus = (1 + SKILL_PAY_BONUS * skillLevel(p, job.skill)) * (p.city === 'lagos' && ctx.policy === 'tax' ? 1.1 : 1) * (isGraduate(p) ? 1 + CAMPUS.gradPayBonus : 1);
				let pay = Math.round(lvl.pay * bonus);
				// WORK-SPEC §6.4: the tip base (the pay before the random extra) and the routine's level, fixed now; no draw
				const base = pay;
				let hot = false;
				let note = '';
				if (job.payVar) {
					const roll = rng();
					// a ring light at home makes skits look better (HOME-SPEC §5.5): only the jobs you work from home
					const studio = job.place === 'home' ? 1 + homeFx(p, ctx.policy ?? null, now).creator : 1;
					pay += Math.round(roll * job.payVar * bonus * studio);
					if (roll > 0.85) {
						hot = true;
						p.vibes = clamp(p.vibes + 5, 0, 100);
						note = job.skill === 'music' ? ' The crowd is already mad.' : ' Something is going viral.';
					}
				}
				// a timed pay event (ctx.payMult, server only): the pay this shift is clocked in with; tips stay on `base`
				const ev = payEvent(ctx);
				if (ev) {
					pay = Math.round(pay * ev);
					note += ` Pay event: ×${ev}.`;
				}
				p.hygiene = clamp(p.hygiene - 6, 0, 100);
				p.shift = { job: p.job, startedAt: now, endsAt: now + shiftMs, pay, partTime: false, taxFree: p.city === 'lagos' && ctx.policy === 'tax', cur: p.currency, base, lvl: taskLevel(p, p.job), ...(hot ? { hot: true as const } : {}), ...(ev ? { ev } : {}) };
				logs.push({ kind: 'info', text: `Clocked in as ${lvl.title} at ${PLACE_BY_ID(p.city, job.place)?.name ?? job.place}. ${fmtMoney(pay, p.currency)} lands when the shift ends in ${Math.max(1, Math.round(shiftMs / MIN))} min.${note}` });
			} else {
				const jobs = ABROAD_JOBS[p.city];
				const key = a.job ?? '';
				const job = jobs[key];
				if (!job) throw new GameError('Pick a shift.');
				if (job.partTime) {
					if (p.status === 'student' && p.weekShifts >= studentShiftCap(p, now)) {
						const w = weeksAbroad(p, now), k = ABROAD.studentBreakEvery;
						const next = w + (k - 1 - (w % k)) + 1;
						throw new GameError(`Students can only work ${ABROAD.studentShiftCapPerWeek} part-time shifts a week in term. The 20-hour rule is real and so is deportation.${next <= ABROAD.graduateAfterWeeks ? ` Term break in week ${next}: no cap.` : ''}`);
					}
				} else {
					if (p.status === 'student') throw new GameError('Full-time work is not allowed on a student visa. Graduate first.');
					if (job.career !== careerFamily(p.job)) throw new GameError(`This needs ${aCareer(job.career)} background from Nigeria.`);
				}
				// SIM-SPEC §1.3: the per-shift ride is retired. You pay to get to work (go); new shifts carry ride 0
				const transport = 0;
				needEnergy(p, Math.round(job.energy * (hasTrait(p, 'lazybone') ? 0.8 : 1)));
				const mult = (job.partTime ? 1 : 1 + 0.1 * (p.jobLevel - 1)) * (1 + SKILL_PAY_BONUS * skillLevel(p, job.skill));
				let earned = Math.round(job.pay * mult);
				const base = earned;
				if (job.payVar) earned += Math.round(rng() * job.payVar);
				// a timed pay event (ctx.payMult, server only): the pay this shift is clocked in with; tips stay on `base`
				const ev = payEvent(ctx);
				if (ev) earned = Math.round(earned * ev);
				p.hygiene = clamp(p.hygiene - 6, 0, 100);
				p.shift = { job: key, startedAt: now, endsAt: now + shiftMs, pay: earned, partTime: job.partTime, cur: p.currency, ride: transport, base, lvl: taskLevel(p, key), ...(ev ? { ev } : {}) };
				logs.push({ kind: 'info', text: `Clocked in: ${job.name}. ${fmtMoney(earned, p.currency)} lands in ${Math.max(1, Math.round(shiftMs / MIN))} min.${ev ? ` Pay event: ×${ev}.` : ''}` });
			}
			// the shift invariant (SIM-SPEC §2.9): on shift you are at the shift's place (requireAt already put you there)
			const shiftPlace = p.phase === 'ng' ? NG_JOBS[p.job!]?.place : ABROAD_JOBS[p.city]?.[a.job ?? '']?.place;
			if (shiftPlace && isPlace(p.city, shiftPlace) && p.at !== shiftPlace) arriveAt(p, shiftPlace, now);
			// in fast test mode the shift is already over; settle it now so the pay shows
			if (p.shift && now + 1000 >= p.shift.endsAt) settleShift(p, now, 1, logs, ctx);
			break;
		}
		case 'rest': {
			if (p.shift) throw new GameError('You are on shift. Sleeping at work is how people lose jobs.');
			const until = p.cooldowns.rest ?? 0;
			if (until > now) throw new GameError(`You just woke up. Next nap in ${Math.ceil((until - now) / MIN)} min.`);
			const cap = energyCap(p);
			if (p.energy >= cap - 1) throw new GameError('You are not tired. Go and do something.');
			if (p.belle < TIME.hungryBelow) throw new GameError('Too hungry to sleep. Hungry bodies do not recharge. Eat first.');
			const gain = Math.round(cap * REST.share);
			const before = p.energy;
			addEnergy(p, gain);
			p.belle = clamp(p.belle + REST.belle, 0, 100);
			p.cooldowns.rest = now + REST.cooldownMs / ctx.timeScale;
			logs.push({ kind: 'good', text: `😴 You lay down small: +${Math.round(p.energy - before)}⚡. ${p.phase === 'ng' ? 'NEPA took the light halfway. You slept anyway.' : 'The radiator clicked all through it. You slept anyway.'}` });
			break;
		}
		case 'clockOut': {
			if (!p.shift) throw new GameError('You are not on shift.');
			const frac = Math.max(0.1, Math.min(1, (now - p.shift.startedAt) / Math.max(1, p.shift.endsAt - p.shift.startedAt)));
			settleShift(p, now, frac >= 0.999 ? 1 : frac, logs, ctx);
			break;
		}
		case 'eat': {
			const food = own(ABROAD_FOOD[p.city], a.key);
			if (!food) throw new GameError('That is not on the menu.');
			// update 3: cooking needs a cooker in the room (yours, the room's own kitchen, or the host's or the corridor's
			// stove for a little kerosene). A forged cook in a room with none is refused like the button says
			const cooker = a.key === 'cook' ? cookerOf(p, ctx.policy ?? null, now) : null;
			if (a.key === 'cook' && !cooker) throw new GameError(noStoveText(p.city, p.currency));
			spend(p, food.price + (cooker?.fee ?? 0), food.name);
			// cooking at home: a stove, a freezer or the foodstuff suitcase feed you more; a gas cooker makes it free of energy
			const kitchen = a.key === 'cook' ? homeFx(p, ctx.policy ?? null, now) : null;
			p.belle = clamp(p.belle + food.belle + (kitchen?.cook ?? 0), 0, 100);
			p.vibes = clamp(p.vibes + food.vibes + (kitchen?.cookVibes ?? 0), 0, 100);
			if (food.energy && !(kitchen?.cookFree && food.energy < 0)) addEnergy(p, food.energy);
			if (a.key === 'cook') gainSkill(p, 'cooking');
			p.cooldowns.ateOnce = 1;
			tally(p, ctx, 'plate');
			logs.push({ kind: 'info', text: cooker?.fee ? `${food.name} on ${cooker.name}. Kerosene ${fmtMoney(cooker.fee, 'NGN')}. ${food.blurb}` : `${food.name}. ${food.blurb}` });
			break;
		}
		case 'leisure': {
			const l = own(ABROAD_LEISURE[p.city], a.key);
			if (!l) throw new GameError('Nothing like that around here.');
			// Wave 0.3: the drink and sex nightlife is 18+; round 4: Jumu'ah is Friday 13:00-14:30 Lagos (W's rule)
			if (l.adult && !isAdult(p, now)) throw adultOnly(p, now, l.name);
			if (!inWindow(l.window, now)) throw new GameError(l.closedText ?? `${l.name} is not on right now.`);
			if (l.cooldownMs) {
				const until = p.cooldowns[a.key] ?? 0;
				if (until > now) throw new GameError(`Not yet. Try again in ${Math.ceil((until - now) / MIN)} min.`);
			}
			if (!openAt(l.hours, Math.floor(((now + LAGOS_UTC_OFFSET_MS) % DAY) / HOUR))) throw new GameError(`${l.name} is a night thing: ${l.hours![0]}:00 to ${l.hours![1]}:00, Lagos time. Come back tonight.`);
			// the check-up is a paid energy top-up: at the cap it buys nothing, so refuse before any money or cooldown moves (task 2)
			if (l.energy > 0 && p.energy >= energyCap(p)) throw new GameError(ENERGY_FULL_REFUSAL);
			let priceNow = a.key === 'club' && p.city === 'lagos' && ctx.policy === 'curfew' ? l.price * 2 : l.price;
			const covered = a.key === 'checkup' && insured(p, now);
			if (covered) priceNow = 0;
			pay(p, priceNow, Math.max(0, -l.energy), l.name);
			// a check-up and its drip restore energy; the cost side was paid above
			if (l.energy > 0) addEnergy(p, l.energy);
			const lagosHour = Math.floor(((now + LAGOS_UTC_OFFSET_MS) % DAY) / HOUR);
			const nightBonus = hasTrait(p, 'nightCrawler') && l.vibes > 0 && (lagosHour >= 21 || lagosHour < 4) ? 1.5 : 1;
			p.vibes = clamp(p.vibes + Math.round(l.vibes * nightBonus), 0, 100);
			if (l.belle) p.belle = clamp(p.belle + l.belle, 0, 100);
			// a day after you said no to an ask, Mummy picks up, says "okay" and passes you to your uncle
			const cold = a.key === 'call' && (p.cooldowns.coldCall ?? 0) > now && (l.pressure ?? 0) < 0;
			if (l.pressure && !cold) p.pressure = clamp(p.pressure + l.pressure, 0, 100);
			// a water drum or water heater at home makes the bath count for more (HOME-SPEC §5.5)
			const bath = a.key === 'bathe' ? homeFx(p, ctx.policy ?? null, now).bathe : 0;
			if (l.hygiene || bath) p.hygiene = clamp(p.hygiene + (l.hygiene ?? 0) + bath, 0, 100);
			gainSkill(p, l.skill);
			if (l.cooldownMs) p.cooldowns[a.key] = now + l.cooldownMs;
			if (l.night) p.cooldowns[`night:${l.night}`] = now;
			if (a.key === 'owambe') tally(p, ctx, 'owambe');
			// CITY-ALIVE §3.2: a reused key reads its generic name at a lot and the venue's own name there (nameAt)
			let text = `${own(l.nameAt, p.at) ?? l.name}. ${l.blurb}`;
			if (cold) text += ` Mummy said "okay" and passed the phone to your uncle. Still upset about the money. Pressure stays (calls help again in ${waitText(p.cooldowns.coldCall - now)}).`;
			if (covered) text += ' Insurance covered the clinic 🛡️';
			if (nightBonus > 1) text += ' Night crawler: extra vibes. 🌙';
			if (l.windfall && rng() < l.windfall.chance) {
				const w = Math.round(rng() * l.windfall.max);
				p.cash += w;
				text += ` They sprayed you ${fmtMoney(w, p.currency)}.`;
			}
			logs.push({ kind: 'info', text });
			if (l.risk && rng() < Math.max(0.03, l.risk.p - 0.02 * skillLevel(p, 'hustle'))) {
				const r = applyEffect(p, l.risk.effect, ctx, logs, null, `${l.name}: it went wrong`);
				logs.push({ kind: 'bad', text: withDelta(r.log ?? l.risk.log, r.delta) });
			}
			break;
		}
		case 'study': {
			if (p.phase !== 'ng') throw new GameError('You already passed. Or you are abroad. Either way, no.');
			pay(p, STUDY.price, STUDY.energy, 'the prep class');
			// a desk or bookshelf at home: IELTS prep goes faster (HOME-SPEC §5.5, at most +20 %)
			const gain = Math.round((STUDY.progress + Math.round(rng() * STUDY.progressVar)) * (hasTrait(p, 'bookworm') ? 1.3 : 1) * (1 + homeFx(p, ctx.policy ?? null, now).study));
			p.englishProgress = clamp(p.englishProgress + gain, 0, 100);
			logs.push({ kind: 'info', text: `Studied. Readiness ${p.englishProgress}%. The listening section is still a scam.` });
			break;
		}
		case 'sitTest': {
			if (p.phase !== 'ng') throw new GameError('Not available here.');
			if ((p.cooldowns.testBan ?? 0) > now) throw new GameError('Results withheld, test centre says no sitting for now. Investigation ongoing.');
			if (p.englishProgress < TEST.minProgress) throw new GameError(`Study to at least ${TEST.minProgress}% readiness first. Do not waste ${fmtMoney(TEST.price, 'NGN')}.`);
			pay(p, TEST.price, TEST.energy, 'the test fee');
			const raw = 4.5 + (p.englishProgress / 100) * 4 + (rng() - 0.5);
			const band = clamp(Math.round(raw * 2) / 2, 4, 9);
			const b10 = Math.round(band * 10);
			const improved = b10 > p.english;
			if (improved) p.english = b10;
			p.englishProgress = Math.round(p.englishProgress * 0.5);
			logs.push({ kind: improved ? 'good' : 'bad', text: `IELTS result: band ${band.toFixed(1)}.${improved ? '' : ' Not better than your last score.'}` });
			track(p, ctx, 'ielts_sat', now);
			track(p, ctx, 'ielts_opened', now);
			if (p.english >= 60) addMilestone(p, 'english', logs, 'English test passed at 6.0 or better.');
			break;
		}
		case 'buy': {
			const item = own(ITEMS, a.key);
			if (!item) throw new GameError('No such thing.');
			if (item.phase !== 'any' && item.phase !== p.phase) throw new GameError('Not sold here.');
			if (item.cities && !item.cities.includes(p.city)) throw new GameError('Not sold in this city.');
			// a shop has to exist here: no law school certificate from Abuja, no BOSIET outside PH
			if (ctx.placeIds && !item.shop.some((sh) => ctx.placeIds!.includes(sh))) throw new GameError(`Not sold in ${cityName(p)}.`);
			if (a.key !== 'pass' && a.key !== 'insurance' && p.items.includes(a.key)) throw new GameError('You already have that.');
			spend(p, item.price, item.name);
			if (a.key === 'pass') {
				p.cooldowns.passUntil = Math.max(now, p.cooldowns.passUntil ?? 0) + ABROAD.passWeeks * WEEK_MS;
			} else if (a.key === 'insurance') {
				p.insuranceUntil = Math.max(now, p.insuranceUntil ?? 0) + INSURANCE_MS;
			} else {
				p.items.push(a.key);
			}
			logs.push({ kind: 'money', text: `Bought ${item.name} for ${fmtMoney(item.price, p.currency)}. ${item.blurb}` });
			break;
		}
		// Japa Houses (PROPERTY-SPEC §3.1): renting (the advance, agency, legal and caution, or Agent Jide; refunds on the old
		// lease; the movers and the checklist), owning (buy, buy your rental, move in, sell, titles, repairs, the sign, Mummy)
		// and letting (list, applicants, tenants, managers, Uncle Bayo's audits). houses.ts validates, then mutates.
		case 'move':
		case 'endLease':
		case 'payArrears':
		case 'buyHome':
		case 'buyMyRental':
		case 'moveIn':
		case 'sellHome':
		case 'listHome':
		case 'unlistHome':
		case 'pickTenant':
		case 'passApplicant':
		case 'tenant':
		case 'repairHome':
		case 'perfectTitle':
		case 'paintSign':
		case 'homeUse':
		case 'setManager':
		case 'audit':
		case 'houseSettings': {
			logs.push(...actHouses(p, a, ctx));
			break;
		}
		case 'deposit': {
			const amt = Math.floor(a.amount);
			if (!(amt > 0)) throw new GameError('Enter an amount.');
			spend(p, amt, 'the deposit');
			p.savings += amt;
			logs.push({ kind: 'money', text: `Saved ${fmtMoney(amt, p.currency)}. Savings: ${fmtMoney(p.savings, p.currency)}.` });
			break;
		}
		case 'withdraw': {
			const amt = Math.floor(a.amount);
			if (!(amt > 0)) throw new GameError('Enter an amount.');
			if (p.savings < amt) throw new GameError('Not that much in savings.');
			p.savings -= amt;
			p.cash += amt;
			logs.push({ kind: 'money', text: `Withdrew ${fmtMoney(amt, p.currency)}.` });
			break;
		}
		case 'takeJob': {
			if (p.phase !== 'ng') throw new GameError('Abroad you pick up shifts, you do not "take" jobs.');
			// WORK-SPEC §6.12: a switch mid-shift mixed the old shift's job with the new job's level and counter
			if (p.shift) throw new GameError('Clock out first.');
			const job = own(NG_JOBS, a.key);
			if (!job) throw new GameError('No such job.');
			if (a.key === p.job) throw new GameError('That is already your job.');
			if (job.city !== p.city) throw new GameError(`${job.name} is a ${NG_CITY_INFO[job.city].name} job. Go there first, or pick one here.`);
			const waived = isGraduate(p) ? (CAMPUS.depts[p.uni!.dept]?.waives ?? []) : [];
			for (const need of job.needs ?? []) {
				if (!p.items.includes(need) && !waived.includes(need)) throw new GameError(`You need ${ITEMS[need].name} first.`);
			}
			p.job = a.key;
			p.jobLevel = isGraduate(p) ? 2 : 1;
			p.jobShifts = 0;
			// §5.3: banked stars belong to the job you held
			if (p.jobStars !== undefined) p.jobStars = 0;
			const title = job.levels[p.jobLevel - 1].title;
			logs.push({ kind: 'info', text: `New job: ${title === job.name ? title : `${title} (${job.name})`}. ${job.blurb}${isGraduate(p) ? ' Your degree skipped the bottom rung.' : ''}` });
			break;
		}
		case 'quitJob': {
			// abroad, your Nigerian job is the career on your CV: dropping it would lock you out of every career shift
			if (p.phase !== 'ng') throw new GameError('Your Naija career is your CV abroad. Keep it. Just do not pick up shifts.');
			if (!p.job) throw new GameError('You do not have a job to resign from.');
			if (p.shift) throw new GameError('Clock out first.');
			p.job = null;
			p.jobLevel = 1;
			p.jobShifts = 0;
			if (p.jobStars !== undefined) p.jobStars = 0;
			logs.push({ kind: 'info', text: 'You resigned. HR did not reply.' });
			break;
		}
		case 'borrow': {
			if (p.phase !== 'ng') throw new GameError('Uncle only "supports" people still in Nigeria. You are on your own now.');
			if (p.start !== 'uncle') throw new GameError('You do not have an uncle abroad. Only Nepo babies have uncles.');
			if (p.borrowed) throw new GameError('Uncle has already "supported". He has stopped picking calls.');
			p.borrowed = true;
			const amt = fromNaira(VISA.borrowAmount, p.currency, now);
			p.cash += amt;
			p.pressure = clamp(p.pressure + 10, 0, 100);
			logs.push({ kind: 'money', text: `Uncle sent ${fmtMoney(amt, p.currency)}. He also sent a 4-minute voice note about gratitude.` });
			break;
		}
		case 'choosePlan': {
			if (p.phase !== 'ng') throw new GameError('You have already gone.');
			const route = own(own(ROUTES, a.dest), a.route);
			if (!route) throw new GameError('No such route.');
			requireNotBanned(p, a.dest, now);
			if (p.plan && (p.plan.dest !== a.dest || p.plan.route !== a.route)) {
				logs.push({ kind: 'bad', text: `You dropped the ${DESTS[p.plan.dest].name} ${p.plan.route} plan. Offers and applications are gone.` });
			}
			if (p.plan && p.plan.dest === a.dest && p.plan.route === a.route) throw new GameError('That is already your plan.');
			p.plan = {
				dest: a.dest, route: a.route, hasOffer: false, offerApps: 0, depositPaid: false,
				visa: 'none', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0,
				inPool: false, nextDrawAt: null, draws: 0, ticket: false, interviewQ: null
			};
			logs.push({ kind: 'info', text: `New plan: ${DESTS[a.dest].flag} ${DESTS[a.dest].name}, ${a.route} route. ${route.blurb}` });
			break;
		}
		case 'dropPlan': {
			if (!p.plan) throw new GameError('No plan to drop.');
			p.plan = null;
			logs.push({ kind: 'info', text: 'Plan dropped. Back to the drawing board.' });
			break;
		}
		case 'applyOffer': {
			const plan = requireOpenPlan(p, now);
			const route = ROUTES[plan.dest][plan.route];
			if (route.pool) throw new GameError('This route uses a pool. Enter the pool instead.');
			if (plan.hasOffer) throw new GameError('You already have the offer.');
			checkRouteGate(p, plan);
			const fee = localCost(p, route.offerFee, destCurrency(plan.dest), now);
			pay(p, fee, 10, 'the application fee');
			p.japaSpent = (p.japaSpent ?? 0) + toNaira(fee, p.currency, now);
			plan.offerApps += 1;
			if (rng() < route.offerOdds) {
				plan.hasOffer = true;
				addMilestone(p, 'offer', logs, `${DESTS[plan.dest].offerName[plan.route]} received after ${plan.offerApps} application${plan.offerApps > 1 ? 's' : ''}.`);
			} else {
				const lines = FAIL_COPY.offerRejected[plan.route];
				logs.push({ kind: 'bad', text: fill(lines[variant(p.id, plan.offerApps, lines.length)], { n: plan.offerApps }) });
			}
			break;
		}
		case 'enterPool': {
			const plan = requireOpenPlan(p, now);
			const route = ROUTES[plan.dest][plan.route];
			if (!route.pool) throw new GameError('This route has no pool.');
			if (plan.hasOffer) throw new GameError('You have already been selected.');
			if (plan.inPool) throw new GameError('You are already in the pool. Wait for the draw.');
			checkRouteGate(p, plan);
			if (plan.dest === 'us') {
				// an employer must register you first
				needEnergy(p, 10);
				plan.offerApps += 1;
				if (rng() >= route.offerOdds) {
					logs.push({ kind: 'bad', text: `Employer application #${plan.offerApps}: no sponsor. "We do not sponsor at this time."` });
					break;
				}
				logs.push({ kind: 'good', text: 'An employer agreed to sponsor you and registered you for the H-1B lottery.' });
			} else {
				needEnergy(p, 10);
				logs.push({ kind: 'info', text: 'Profile created. You are in the Express Entry pool. Draws happen on their schedule, not yours.' });
			}
			plan.inPool = true;
			plan.nextDrawAt = now + route.pool.intervalMs / ctx.timeScale;
			break;
		}
		case 'payDeposit': {
			const plan = requireOpenPlan(p, now);
			const route = ROUTES[plan.dest][plan.route];
			if (!plan.hasOffer) throw new GameError('Get the offer first.');
			if (route.deposit === 0) throw new GameError('No deposit on this route.');
			if (plan.depositPaid) throw new GameError('Deposit already paid.');
			const cost = localCost(p, route.deposit, destCurrency(plan.dest), now);
			spend(p, cost, 'the tuition deposit');
			p.japaSpent = (p.japaSpent ?? 0) + toNaira(cost, p.currency, now);
			plan.depositPaid = true;
			logs.push({ kind: 'money', text: `Tuition deposit paid: ${fmtMoney(cost, p.currency)}. The school replied in four seconds.` });
			break;
		}
		case 'applyVisa': {
			const plan = requireOpenPlan(p, now);
			const route = ROUTES[plan.dest][plan.route];
			if (!plan.hasOffer) throw new GameError('You need the offer first.');
			if (route.deposit > 0 && !plan.depositPaid) throw new GameError('Pay the tuition deposit first.');
			if (plan.visa === 'applied' || plan.visa === 'processing' || plan.visa === 'interview') throw new GameError('Already applied. Waiting is part of the process.');
			if (plan.visa === 'granted') throw new GameError('You have the visa. Buy the ticket.');
			if (p.passport !== 'ok') throw new GameError('No international passport, no visa. NIS is that way.');
			const cur = destCurrency(plan.dest);
			const pof = localCost(p, route.proofOfFunds, cur, now);
			// proof of funds (funds.ts): the officer reads your savings statement. Not enough, or not held for long enough
			// (the UK): refused here, before any fee, in the words the visa screen already showed
			const pv = pofCheck(p, plan, now, ctx.timeScale);
			if (pv?.blocked) {
				const why = pv.missing[0] ?? `You need ${fmtMoney(pof, p.currency)} in savings, not cash.`;
				throw new GameError(`Proof of funds: ${why[0].toLowerCase()}${why.slice(1)}`);
			}
			const fee = localCost(p, route.visaFee, cur, now);
			pay(p, fee, 15, 'the visa fee');
			p.japaSpent = (p.japaSpent ?? 0) + toNaira(fee, p.currency, now);
			const { odds, parts } = visaOdds(p, plan, now, ctx.timeScale);
			const house = houseVisaPart(p, now, ctx.timeScale);
			plan.visaOdds = odds;
			// what the officer will see: the decision drops days later, the letter must describe today
			const pofNaira = toNaira(pof, p.currency, now);
			const ownNaira = toNaira(p.savings, p.currency, now);
			plan.appSnap = {
				at: now,
				// a 48-hour POF "loan" shows the full amount on the statement; only your own money had been sitting there
				savingsNaira: plan.pofWaived ? Math.max(ownNaira, pofNaira) : ownNaira,
				// the lowest your own savings stood over the hold (the UK); Canada and the US read what is in savings when you apply
				seasonedNaira: pv && pv.rule === 'hold' ? toNaira(pv.seasoned, p.currency, now) : ownNaira,
				pofNaira,
				fee: route.visaFee,
				feeNaira: toNaira(fee, p.currency, now),
				english: p.english,
				housing: p.housing,
				housingName: housingOf(p).name,
				job: p.job,
				jobLevel: p.jobLevel,
				land: p.land ?? 0,
				businesses: (p.businesses ?? []).length,
				married: p.partner?.status === 'married',
				vibes: Math.round(p.vibes),
				pressure: Math.round(p.pressure),
				record: p.record ?? 0,
				lastCrime: p.lastCrime ?? null,
				borrowed: !!p.borrowed,
				start: p.start,
				dream: p.dream ?? null,
				prophecy: (plan.oddsBonus ?? 0) > 0,
				// a deposit your pay and sales do not explain (money from other players): the statement is flagged below
				lumpSum: pv?.lump ? { naira: toNaira(pv.lump.amount, p.currency, now), at: pv.lump.at, explained: false } : null,
				parts,
				odds,
				// Japa Houses: homes in your name the officer counted (weakTies reads them)
				houses: house?.houses ?? 0,
				cofo: !!house?.cofo
			};
			// "+2 % on your next decision": this was it
			plan.oddsBonus = 0;
			// the visa screen said it plainly before the fee: a statement with a lump sum is treated as false (the 48-hour
			// "loan" path: refused for deception, a ban, the plan gone)
			if (pv?.lump) plan.pofFlagged = true;
			const doomed = !!plan.fakeOffer || !!plan.pofFlagged;
			plan.visaOutcome = doomed ? false : route.interview ? null : rng() < odds;
			plan.visaNotified = false;
			let wait = route.waitMs;
			if (plan.slotAgent) {
				wait = wait / 4;
				plan.slotAgent = false;
			}
			if (!route.interview && rng() < VISA.adminProcessingChance) {
				plan.visa = 'processing';
				wait += VISA.adminProcessingMs;
				logs.push({ kind: 'info', text: 'Your application went into "administrative processing". Nobody knows what that means.' });
			} else {
				plan.visa = 'applied';
			}
			plan.visaReadyAt = now + wait / ctx.timeScale;
			// in production every decision drops together on embassy days; in fast test mode keep the raw wait
			if (ctx.timeScale === 1) plan.visaReadyAt = nextEmbassyDrop(plan.visaReadyAt);
			if (p.start === 'trustfund') p.pressure = clamp(p.pressure + 15, 0, 100);
			if ((STARTS[p.start]?.allowance ?? 0) > 0 && !p.cooldowns.allowanceCut) {
				p.cooldowns.allowanceCut = 1;
				logs.push({ kind: 'bad', text: 'Daddy heard about the visa application. The allowance has stopped. "Since you want to go and wash plates abroad."' });
			}
			const hrs = Math.max(1, Math.round((plan.visaReadyAt - now) / HOUR));
			logs.push({ kind: 'info', text: `${DESTS[plan.dest].visaName[plan.route]} application submitted: ${fmtMoney(fee, p.currency)}. ${route.interview ? 'Interview slot' : 'Decision'} in about ${hrs} hour${hrs === 1 ? '' : 's'}${ctx.timeScale === 1 ? ` (decisions drop ${EMBASSY.names.join(' and ')} at ${EMBASSY.hour} am Lagos)` : ''}. We will ping you.` });
			break;
		}
		case 'answerInterview': {
			const plan = requirePlan(p);
			if (plan.visa !== 'interview' || !plan.interviewQ) throw new GameError('No interview right now.');
			const q = INTERVIEW_QUESTIONS[plan.interviewQ];
			const opt = q.options.find((o) => o.key === a.choice);
			if (!opt) throw new GameError('Answer the question.');
			const odds = clamp(plan.visaOdds * 100 + opt.delta, 3, 97) / 100;
			logs.push({ kind: 'info', text: `Officer: "${q.q}" You: "${opt.label}"` });
			resolveVisa(p, plan, !(plan.fakeOffer || plan.pofFlagged) && rng() < odds, logs, ctx, odds);
			plan.interviewQ = null;
			break;
		}
		case 'buyTicket': {
			const plan = requireOpenPlan(p, now);
			if (plan.visa !== 'granted') throw new GameError('No visa, no ticket. Travel agents have tried.');
			if (plan.ticket) throw new GameError('You already have a ticket.');
			const cost = localCost(p, ROUTES[plan.dest][plan.route].ticket, destCurrency(plan.dest), now);
			spend(p, cost, 'the flight');
			p.japaSpent = (p.japaSpent ?? 0) + toNaira(cost, p.currency, now);
			plan.ticket = true;
			logs.push({ kind: 'money', text: `One-way ticket to ${DESTS[plan.dest].cityName}: ${fmtMoney(cost, p.currency)}. Two checked bags. Both are food.` });
			break;
		}
		case 'fly': {
			const plan = requireOpenPlan(p, now);
			if (!plan.ticket || plan.visa !== 'granted') throw new GameError('Not yet.');
			if (p.shift) throw new GameError('Clock out first. You cannot board in your work uniform.');
			const d = DESTS[plan.dest];
			const cur = d.currency;
			const leaving: NgCity = isNgCity(p.city) ? p.city : (p.homeCity ?? 'lagos');
			// the rooms back home are given up before the money changes: refunds in naira, arrears follow the eviction
			// rules and you board anyway; your things are boxed at Mummy's. Houses you own stay, locked up (PROPERTY-SPEC §3.4)
			const houseLogs: LogLine[] = [];
			flyHouses(p, ctx, houseLogs);
			ledgerMark(p, now, 'refund', 'Moving out: rent refunds', null, { neg: { kind: 'rent', label: 'Moving out: what the landlord kept' } });
			changeCurrency(p, cur, now);
			p.city = d.city;
			p.phase = 'abroad';
			// SIM-SPEC §1.1, §5.2: you land at home (the couch, the basement) with the city's stamp in your passport
			arriveAt(p, 'home', now);
			addStamp(p, d.city);
			p.status = ROUTES[plan.dest][plan.route].status;
			p.housing = Object.keys(ABROAD_HOUSING[d.city])[1];
			// a new room abroad with the suitcase of foodstuff; your things in Nigeria stay where they are (HOME-SPEC §2.2)
			// (when a landlord re-let your room or your house is locked up, the houses lines say where your things are)
			const homeLogs = [...houseLogs, ...onFly(p, now).filter((l) => !houseLogs.length || l.text !== 'Your family is keeping your room.')];
			p.recordAbroad = 0;
			p.landedAt = now;
			p.japaAt = now;
			p.weekShifts = 0;
			p.pendingEvent = null;
			// new country, new places: only place-bound cooldowns reset. Tutorial, stipends, bans and the like stay.
			// A new landing (after a deportation) gets its PR and citizenship signposts again.
			for (const k of Object.keys(p.cooldowns)) if (k.startsWith('npc:') || k.startsWith('night:') || LEISURE_KEYS.has(k) || k === 'nudgePr' || k === 'nudgeCitizen' || k === 'coldCall') delete p.cooldowns[k];
			p.tainted = !!plan.pofWaived;
			p.rentDueAt = nextRentDue(now);
			// the first room abroad was "arranged by your cousin": nothing upfront, the coming Saturday is due as before
			flyLease(p, d.city, p.housing, now);
			p.pressure = clamp(p.pressure - 20, 0, 100);
			p.vibes = clamp(p.vibes + 20, 0, 100);
			addMilestone(p, 'landed', logs, `You landed in ${d.cityName}. ${d.flag} Your money is now ${fmtMoney(p.cash + p.savings, cur)}. It felt bigger in naira.`);
			const why = p.status === 'student' ? 'You said "to study" with a straight face.' : p.status === 'pr' ? 'You showed the PR papers. The officer stamped them and smiled. You almost cried at the counter.' : 'You said "to work" and showed the sponsor letter. The officer did not look up.';
			logs.push({ kind: 'info', text: `Immigration asked why you are here. ${why} Welcome to ${d.cityName}.` });
			logs.push(...homeLogs);
			// Express Entry lands you as a permanent resident: that is the PR milestone, earned at the border
			if (p.status === 'pr') addMilestone(p, 'pr', logs, 'Permanent residence on arrival. Express Entry delivered.');
			// Wave 0.5: the day you fly fills a slot on the Blessing card; Wave 0.1: where people land
			fillBlessing(p, ctx, logs, 'flight');
			tally(p, ctx, `landed:${d.city}`);
			const winter = isWinter(now, d.city);
			const spent = p.japaSpent ?? 0;
			pushLetter(p, {
				kind: 'landed', at: now, dest: plan.dest, route: plan.route, city: d.city, home: leaving, status: p.status, winter,
				attempt: (plan.refusals ?? 0) + 1, odds: Math.round(plan.visaOdds * 100), amount: spent, cur: 'NGN',
				stats: { days: Math.max(1, Math.ceil((now - p.createdAt) / DAY)), apps: plan.offerApps, refusals: p.refusalsTotal ?? 0, spent },
				line: landedLine(d.city, winter)
			});
			break;
		}
		case 'sendHome': {
			if (p.phase !== 'abroad') throw new GameError('You are already home.');
			const naira = Math.floor(a.naira);
			if (!(naira > 0)) throw new GameError('Enter an amount in naira.');
			if (naira < ABROAD.sendMinNaira) throw new GameError(`Send at least ₦${ABROAD.sendMinNaira.toLocaleString()}. The agent will not get up for less.`);
			const cost = Math.ceil(fromNaira(naira * 100, p.currency, now) * (1 + ABROAD.sendFeePct));
			if (!(cost > 0)) throw new GameError('Enter an amount in naira.');
			spend(p, cost, 'the transfer');
			p.sentHomeNaira += naira;
			p.pressure = clamp(p.pressure - Math.min(ABROAD.pressureReliefMax, naira * ABROAD.pressureReliefPerNaira), 0, 100);
			p.vibes = clamp(p.vibes + 3, 0, 100);
			logs.push({ kind: 'money', text: `Sent ₦${naira.toLocaleString()} home for ${fmtMoney(cost, p.currency)}. Mummy said "God bless you" and then asked for something else.` });
			break;
		}
		case 'resolveEvent': {
			const ev = p.pendingEvent;
			if (!ev) throw new GameError('Nothing pending.');
			const def = EVENTS.find((e) => e.key === ev.key);
			if (ev.askNaira) {
				if (a.choice === 'send') {
					const cost = Math.round(fromNaira(ev.askNaira * 100, p.currency, now) * (1 + ABROAD.sendFeePct));
					spend(p, cost, 'the transfer');
					p.sentHomeNaira += ev.askNaira;
					p.pressure = clamp(p.pressure - 20, 0, 100);
					p.vibes = clamp(p.vibes + 5, 0, 100);
					logs.push({ kind: 'money', text: `You sent ₦${ev.askNaira.toLocaleString()} (${fmtMoney(cost, p.currency)}). Family group chat: "God bless you". Nobody else contributed.` });
					tally(p, ctx, 'btaxPaid');
				} else {
					p.pressure = clamp(p.pressure + ABROAD.refusePressure, 0, 100);
					p.vibes = clamp(p.vibes - 5, 0, 100);
					// Mummy goes cold: calls home bring no relief for a day
					p.cooldowns.coldCall = now + ABROAD.refuseColdMs / ctx.timeScale;
					logs.push({ kind: 'bad', text: 'You said things are tight. Silence. Then: "Okay o. We will manage." For a day, calling home will not help. You will hear about this at Christmas.' });
					tally(p, ctx, 'btaxRefused');
				}
			} else {
				const opt = def?.options.find((o) => o.key === a.choice);
				if (!opt) throw new GameError('Pick an option.');
				// the phone is free again before the effect runs: an audit's reveal can ring next (bayoReveal)
				p.pendingEvent = null;
				const r = applyEffect(p, opt.effect, ctx, logs, ev);
				logs.push({ kind: 'info', text: withDelta(r.log ?? opt.log, r.delta) });
				if (ev.key === 'nepa') tally(p, ctx, 'nepa');
			}
			if (p.pendingEvent === ev) p.pendingEvent = null;
			break;
		}
		case 'applyPassport': {
			if (p.phase !== 'ng') throw new GameError('You have a passport. You used it.');
			if (p.passport === 'ok') throw new GameError('You already have a passport.');
			if (p.passport === 'pending') throw new GameError('NIS is "processing". Six weeks, they said.');
			pay(p, PASSPORT.price, 10, 'the passport');
			p.passport = 'pending';
			p.passportReadyAt = now + PASSPORT.waitMs / ctx.timeScale;
			logs.push({ kind: 'info', text: `Passport application lodged at NIS Ikoyi. Data capture took four hours. Ready in about ${((h) => `${h} hour${h === 1 ? '' : 's'}`)(Math.max(1, Math.round(PASSPORT.waitMs / ctx.timeScale / HOUR)))}.` });
			break;
		}
		case 'hustle': {
			if (p.phase !== 'ng') throw new GameError('The hustles are a Lagos thing.');
			const h = own(HUSTLES, a.key);
			if (!h) throw new GameError('No such hustle.');
			const plan = p.plan;
			if ((h.stage === 'offer' || h.stage === 'funds' || h.stage === 'visa') && !plan) throw new GameError('Pick a destination and route first. Even scammers need to know where you are going.');
			if ((h.stage === 'offer' || h.stage === 'funds' || h.stage === 'visa') && plan) requireNotBanned(p, plan.dest, now);
			if (h.stage === 'passport' && p.passport === 'ok') throw new GameError('You already have a passport.');
			if (h.stage === 'offer' && plan?.hasOffer) throw new GameError('You already have an offer.');
			if (h.stage === 'offer' && plan) {
				// an agent can fake the paperwork, not the requirements: same gates as applying yourself
				if (ROUTES[plan.dest][plan.route].pool) throw new GameError('This route is a draw. No agent can buy you a place in the pool. Enter it yourself.');
				checkRouteGate(p, plan);
			}
			if (h.stage === 'english' && p.english >= 75) throw new GameError('Your band is already 7.5.');
			// one statement per plan: buying another until it "passes" would reroll the hidden check (BLUEPRINT-GAPS §2)
			if (h.stage === 'funds' && plan?.pofWaived) throw new GameError('Your 48-hour statement is already printed. Mr Bayo does not do refills.');
			if (h.outcomes.every((o) => o.kind === 'oddsBonus') && (plan?.oddsBonus ?? 0) >= VISA.prophecyBonus) throw new GameError('Prophet says your oil is still working. Apply for the visa first, then come back.');
			spend(p, h.price, h.name);
			needEnergy(p, 10);
			p.japaSpent = (p.japaSpent ?? 0) + toNaira(h.price, p.currency, now);
			const total = h.outcomes.reduce((x, o) => x + o.w, 0);
			let stacked = false;
			let r = rng() * total;
			let out = h.outcomes[0];
			for (const o of h.outcomes) {
				r -= o.w;
				if (r <= 0) {
					out = o;
					break;
				}
			}
			switch (out.kind) {
				case 'passportNow':
					p.passport = 'ok';
					p.passportReadyAt = null;
					break;
				// a real and a fake offer look the same until the embassy says otherwise: same text (config), same milestone, same fields
				case 'offer':
				case 'fakeOffer':
					plan!.hasOffer = true;
					plan!.fakeOffer = out.kind === 'fakeOffer';
					plan!.offerBy = a.key;
					addMilestone(p, 'offer', logs, `${DESTS[plan!.dest].offerName[plan!.route]} "received".`);
					break;
				case 'vanish':
					p.vibes = clamp(p.vibes - 12, 0, 100);
					p.pressure = clamp(p.pressure + 6, 0, 100);
					break;
				// the same text either way (config); a flag is never cleared by a later statement (none can be bought while one stands)
				case 'pofPass':
				case 'pofCaught':
					plan!.pofWaived = true;
					plan!.pofFlagged = !!plan!.pofFlagged || out.kind === 'pofCaught';
					break;
				case 'english75':
					p.english = Math.max(p.english, 75);
					addMilestone(p, 'english', logs, 'English "passed" at 7.5.');
					break;
				case 'testBan':
					p.cooldowns.testBan = now + (48 * HOUR) / ctx.timeScale;
					break;
				case 'skipWait':
					plan!.slotAgent = true;
					break;
				case 'oddsBonus':
					// one blessing at a time: it counts on the next application and is used up there
					stacked = (plan!.oddsBonus ?? 0) >= VISA.prophecyBonus;
					plan!.oddsBonus = VISA.prophecyBonus;
					break;
				case 'nothing':
					break;
			}
			const lost = out.kind === 'vanish' || out.kind === 'nothing' || out.kind === 'testBan';
			logs.push({
				kind: lost ? 'bad' : 'info',
				text: `${h.emoji} ${h.name}: ${out.text}${stacked ? ' Blessings do not stack: the last one was still waiting.' : ''}${lost ? ` ${fmtMoney(h.price, p.currency)} gone. ${out.kind === 'testBan' ? '🎓' : '🥲'}` : ''}`
			});
			// a scam you can see is a scam you can share: the affidavit of loss (a fake offer and a flagged statement wait for the embassy)
			if (out.kind === 'vanish' || out.kind === 'testBan' || (out.kind === 'nothing' && toNaira(h.price, p.currency, now) >= 100_000 * 100)) {
				const back = backTo(jobTitleOf(p));
				pushLetter(p, { kind: 'scammed', at: now, who: h.name, amount: toNaira(h.price, p.currency, now), cur: 'NGN', story: out.text, back, line: scammedLine(a.key, toNaira(h.price, p.currency, now), { back, story: out.text, who: h.name }) });
			}
			break;
		}
		case 'applyPr': {
			if (p.phase !== 'abroad') throw new GameError('Not applicable.');
			if (p.status === 'pr' || p.status === 'citizen') throw new GameError('You already have it.');
			if (p.status === 'student') throw new GameError('Students cannot apply for PR. Graduate or get a work visa first.');
			const w = weeksAbroad(p, now);
			if (w < ABROAD.prAfterWeeks) throw new GameError(`You need ${ABROAD.prAfterWeeks} weeks in the country. You have ${w}.`);
			const need = ABROAD.prSavings[p.currency];
			if (p.savings < need) throw new GameError(`PR needs ${fmtMoney(need, p.currency)} in savings for the fees and the "settlement funds".`);
			const fee = ABROAD.prFee[p.currency] ?? 0;
			p.savings -= fee;
			p.status = 'pr';
			logs.push({ kind: 'money', text: `PR application fee: −${fmtMoney(fee, p.currency)} from savings. The settlement funds you only had to show.` });
			addMilestone(p, 'pr', logs, 'Permanent residence. You can stop checking the visa expiry at 2 am.');
			break;
		}
		case 'applyCitizenship': {
			if (p.status !== 'pr') throw new GameError('PR first.');
			const w = weeksAbroad(p, now);
			if (w < ABROAD.citizenAfterWeeks) throw new GameError(`${ABROAD.citizenAfterWeeks} weeks required. You have ${w}.`);
			const ct = ABROAD.citizenTest;
			const testName = ct.names[p.currency] || 'citizenship test';
			const fee = ABROAD.citizenFee[p.currency] ?? 0;
			if (p.cash + p.savings < fee) throw new GameError(`Naturalisation is ${fmtMoney(fee, p.currency)}. Save it first; the passport is not free either.`);
			if (!p.cooldowns.citizenTestPassed) {
				const retake = p.cooldowns.citizenTestAt ?? 0;
				if (retake > now) throw new GameError(`You can retake the ${testName} after ${lagosDate(retake)} Lagos time. Read the handbook.`);
				needEnergy(p, ct.energy);
				const odds = Math.min(0.97, ct.pass + Math.max(0, (p.english - 60) / 10) * 0.05);
				if (rng() >= odds) {
					p.cooldowns.citizenTestAt = now + ct.retakeMs / ctx.timeScale;
					logs.push({ kind: 'bad', text: `Failed the ${testName}. The questions were about people nobody you know has heard of. Retake tomorrow.` });
					break;
				}
				p.cooldowns.citizenTestPassed = 1;
				logs.push({ kind: 'good', text: `Passed the ${testName}. You now know more history than the people born here.` });
			}
			if (p.cash >= fee) p.cash -= fee;
			else {
				p.savings -= fee - p.cash;
				p.cash = 0;
			}
			logs.push({ kind: 'money', text: `Naturalisation fee: −${fmtMoney(fee, p.currency)}. ${p.currency === 'USD' ? 'The ceremony had a judge, a flag and a cake shaped like a flag.' : 'The ceremony had cake and a portrait of the King. You clapped like it was your own.'}` });
			p.status = 'citizen';
			addMilestone(p, 'citizen', logs, `Citizenship. You now say "back home" and mean ${DESTS[p.plan?.dest ?? 'uk'].cityName}. Sometimes.`);
			break;
		}
		case 'ijgb': {
			if (p.phase !== 'abroad') throw new GameError(`You are already in ${homeName(p)}.`);
			if (onVacation) throw new GameError('You are already there.');
			// WORK-SPEC §6.12, as flying is
			if (p.shift) throw new GameError('Clock out first. You cannot board in your work uniform.');
			const w = weeksAbroad(p, now);
			if (w < ABROAD.ijgbAfterWeeks) throw new GameError(`Give it ${ABROAD.ijgbAfterWeeks} weeks before you start flexing. You have ${w}.`);
			const cost = ABROAD.ijgbTicket[p.currency];
			spend(p, cost, 'the December ticket');
			p.vacationUntil = now + (ABROAD.ijgbDays * DAY) / ctx.timeScale;
			p.vibes = clamp(p.vibes + 40, 0, 100);
			p.pressure = 0;
			addMilestone(p, 'ijgb', logs, `I Just Got Back. Three days in ${homeName(p)} spending ${CURRENCY[p.currency].name}. Everybody is suddenly your cousin.`);
			fillBlessing(p, ctx, logs, 'ijgb');
			break;
		}
		case 'returnHome': {
			if (p.phase !== 'abroad') throw new GameError('You are home.');
			if (p.shift) throw new GameError('Finish this shift first. Your last pay abroad should land abroad.');
			const w = weeksAbroad(p, now);
			const abroadCity = p.city;
			const brought = fmtMoney(p.cash + p.savings, p.currency);
			changeCurrency(p, 'NGN', now);
			// home is the Nigerian city you were born in. A rented room was given up when you flew: you come back to a house
			// you own there (or Mummy's), else a friend's floor (PROPERTY-SPEC §3.4, owner decision 2)
			const home = p.homeCity ?? 'lagos';
			p.city = home;
			arriveAt(p, 'home', now);
			addStamp(p, home);
			const houseLogs: LogLine[] = [];
			const landed = returnHouses(p, abroadCity, ctx, houseLogs);
			// your Nigerian room again (your own house, or a friend's corner); the rooms abroad stay in the record
			logs.push(...houseLogs, ...onTravel(p, now));
			settleResidence(p, home);
			logs.push({ kind: 'info', text: landed === 'own' ? 'Came back to my own house. 🏠' : `Came back with ${brought} and slept on Tunde's floor. 🛏️` });
			p.phase = 'done';
			p.finishedAt = now;
			p.vacationUntil = null;
			p.pendingEvent = null;
			addMilestone(p, 'returnee', logs, `You came back for good after ${w} weeks. ${NG_CITY_INFO[home].name} did not change. You did. Final score locked.`);
			break;
		}
		case 'buyCar': {
			const car = own(CARS, a.key);
			if (!car) throw new GameError('No such car.');
			if (p.car === a.key) throw new GameError('You already drive that.');
			const cost = fromNaira(car.price, p.currency, now);
			const tradeIn = p.car ? Math.round(fromNaira(CARS[p.car].price, p.currency, now) * RESALE.car) : 0;
			if (p.cash + tradeIn < cost) throw new GameError(`${car.name} is ${fmtMoney(cost, p.currency)}${tradeIn ? ` (your trade-in covers ${fmtMoney(tradeIn, p.currency)})` : ''}. You have ${fmtMoney(p.cash, p.currency)}.`);
			p.cash += tradeIn;
			p.cash -= cost;
			p.car = a.key;
			p.vibes = clamp(p.vibes + 15, 0, 100);
			p.pressure = clamp(p.pressure - 5, 0, 100);
			logs.push({ kind: 'money', text: `You bought a ${car.name}. "${car.nick}." ${fmtMoney(cost, p.currency)}, and ${fmtMoney(fromNaira(car.upkeep, p.currency, now), p.currency)} a week to keep it moving.` });
			break;
		}
		case 'sellCar': {
			if (!p.car) throw new GameError('You do not have a car.');
			const car = CARS[p.car];
			const back = Math.round(fromNaira(car.price, p.currency, now) * RESALE.car);
			p.cash += back;
			p.car = null;
			logs.push({ kind: 'money', text: `Sold the ${car.name} for ${fmtMoney(back, p.currency)}. Tokunbo prices, both ways.` });
			break;
		}
		case 'buyBusiness': {
			const b = own(BUSINESSES, a.key);
			if (!b) throw new GameError('No such business.');
			if ((p.businesses ?? []).includes(a.key)) throw new GameError('You already own one of those.');
			const cost = fromNaira(b.price, p.currency, now);
			spend(p, cost, b.name);
			p.businesses = [...(p.businesses ?? []), a.key];
			logs.push({ kind: 'money', text: `You now own ${/^[aeiou]/i.test(b.name) ? 'an' : 'a'} ${b.name}. ${fmtMoney(fromNaira(b.weekly, p.currency, now), p.currency)} every Saturday, if the manager does not chop it.` });
			break;
		}
		case 'buyLand': {
			const n = Math.max(1, Math.floor(a.count) || 1);
			if ((p.land ?? 0) + n > LAND.max) throw new GameError(`Omo onile says ${LAND.max} plots is enough for one person.`);
			const cost = fromNaira(LAND.price * n, p.currency, now);
			spend(p, cost, 'the land');
			// one purchase date for all plots: the date at which held + n plots would be worth exactly
			// what the old plots are worth plus n new ones. Old plots keep their growth; new ones start at zero.
			const held = p.land ?? 0;
			if (held > 0) {
				const g = 1 + LAND.weeklyGrowth;
				const oldAge = Math.max(0, (now - (p.landSince ?? p.createdAt)) / WEEK_MS);
				const age = Math.log((held * Math.pow(g, oldAge) + n) / (held + n)) / Math.log(g);
				p.landSince = Math.round(now - age * WEEK_MS);
			} else p.landSince = now;
			p.land = held + n;
			logs.push({ kind: 'money', text: `Bought ${n} plot${n > 1 ? 's' : ''} in Epe. The paper has a stamp on it, which is something.` });
			break;
		}
		case 'sellLand': {
			const n = Math.max(1, Math.floor(a.count) || 1);
			if ((p.land ?? 0) < n) throw new GameError('You do not own that many plots.');
			const value = fromNaira(landPlotValue(p, now) * n, p.currency, now);
			if (p.landSince === null || p.landSince === undefined) p.landSince = p.createdAt;
			p.land -= n;
			if (p.land <= 0) p.landSince = null;
			p.cash += value;
			logs.push({ kind: 'money', text: `Sold ${n} plot${n > 1 ? 's' : ''} for ${fmtMoney(value, p.currency)}, after the agent and omo onile took ${Math.round(LAND.sellFee * 100)} %. Land does not depreciate. Allegedly.` });
			break;
		}
		case 'daily': {
			// Wave 0.5: the Blessing card. Any 7 Lagos days fill it, never in a row, and nothing resets
			if (!fillBlessing(p, ctx, logs, 'claim')) throw new GameError("Today's slot on your Blessing card is filled. The next one opens after midnight, Lagos time.");
			break;
		}
		case 'declareAge': {
			// Wave 0.3: once, for players from before the age question. The year is never kept, only when 18+ opens
			if (ageAnswered(p)) throw new GameError('You have answered this already. Thank you.');
			const r = adultFrom(Number(a.year), a.had18 === true ? true : a.had18 === false ? false : undefined, now);
			if (r === null) throw new GameError('Year you were born: four digits, like 1999.');
			if (r === 'ask') throw new GameError('Have you had your 18th birthday this year? Tick the box to say so.');
			p.cooldowns.adultAt = r.adultAt;
			logs.push({ kind: 'info', text: r.adult ? `Thanks. The casino, JapaBet and the nights out are open to you. ${fmtMoney(GAMBLE.dailyLossCap, 'NGN')} down a day is the most anyone can lose there.` : 'Thanks for being honest. The casino, betting and the adult nights out stay closed until you are 18. Everything else in Japa is yours.' });
			break;
		}
		case 'casino': {
			if (!hasVenue(p, 'casino')) throw new GameError(onVacation ? 'You are home for December, not for the casino. Mummy is watching.' : `No casino in ${cityName(p)}. Gold Cowrie Casino is in Lagos.`);
			const stake = Math.floor(a.stake);
			const min = fromNaira(CASINO.minStake, p.currency, now), max = fromNaira(CASINO.maxStake, p.currency, now);
			if (!Number.isFinite(stake) || stake < min || stake > max) throw new GameError(`Stake between ${fmtMoney(min, p.currency)} and ${fmtMoney(max, p.currency)}.`);
			// Wave 0.2: 18+, the cool-off and the shared daily cap first; a refusal spends nothing
			gambleGate(p, now, stake, 'The casino', toNaira(min, p.currency, now));
			spend(p, stake, 'the stake');
			ledgerMark(p, now, 'bet', 'Casino stake');
			gambleStake(p, now, toNaira(stake, p.currency, now));
			// the guardrail counts (ROADMAP §4.3): spins and naira staked per day, no names
			ctx.bumps?.push('casino:spin', `sum:casino:staked:${Math.round(toNaira(stake, p.currency, now) / 100)}`);
			// a win and a loss move vibes the same small amount: a win never feels bigger than a loss
			if (rng() < CASINO.winChance) {
				const win = stake * CASINO.multiplier;
				p.cash += win;
				p.vibes = clamp(p.vibes + CASINO.vibes, 0, 100);
				logs.push({ kind: 'money', text: `Red! +${fmtMoney(win, p.currency)}. Walk away while it is yours.` });
				gambleSettle(p, ctx, toNaira(win, p.currency, now), true, logs);
			} else {
				p.vibes = clamp(p.vibes - CASINO.vibes, 0, 100);
				logs.push({ kind: 'bad', text: `Black. ${fmtMoney(stake, p.currency)} gone. The house smiled.` });
				gambleSettle(p, ctx, 0, true, logs);
			}
			break;
		}
		case 'bet': {
			if (p.phase !== 'ng') throw new GameError('JapaBet is a Naija thing. Your bookie does not take pounds.');
			if (!hasVenue(p, 'bet')) throw new GameError('No bookie around here.');
			const day = lagosDay(now);
			const fx = Number.isInteger(a.fixture) ? fixturesFor(day)[a.fixture] : undefined;
			if (!fx) throw new GameError('No such fixture.');
			if (a.pick !== 'home' && a.pick !== 'draw' && a.pick !== 'away') throw new GameError('Pick home, draw or away.');
			if (now >= fx.kickoff) throw new GameError('Kick-off has passed. Tomorrow\'s fixtures open at midnight.');
			if ((p.bets ?? []).some((b) => b.day === day && b.fixture === a.fixture)) throw new GameError('You already have a bet on this match.');
			const stake = Math.floor(a.stake);
			const min = fromNaira(BETTING.minStake, p.currency, now), max = fromNaira(BETTING.maxStake, p.currency, now);
			if (!(stake >= min) || stake > max) throw new GameError(`Stake between ${fmtMoney(min, p.currency)} and ${fmtMoney(max, p.currency)}.`);
			// Wave 0.2: 18+, the cool-off and the daily cap shared with the casino; the stake counts as lost until it wins
			gambleGate(p, now, stake, 'JapaBet', toNaira(min, p.currency, now));
			spend(p, stake, 'the bet');
			gambleStake(p, now, toNaira(stake, p.currency, now));
			gambleCapped(p, ctx);
			ctx.bumps?.push('bet:placed', `sum:bet:staked:${Math.round(toNaira(stake, p.currency, now) / 100)}`);
			p.bets = [...(p.bets ?? []), { day, fixture: a.fixture, pick: a.pick, stake, odds: fx.odds[a.pick], resolvesAt: fx.resolvesAt, currency: p.currency }];
			logs.push({ kind: 'info', text: `Bet placed: ${a.pick === 'home' ? fx.home : a.pick === 'away' ? fx.away : 'draw'} at ${fx.odds[a.pick].toFixed(1)} for ${fmtMoney(stake, p.currency)}. Result after the final whistle.` });
			break;
		}
		case 'travel': {
			if (p.phase !== 'ng') throw new GameError('Intercity travel is a Nigeria thing. You are abroad.');
			if (originOf(p).id !== 'NG') throw new GameError('That bus runs between Lagos, Abuja and Port Harcourt.');
			if (!isNgCity(a.to) || a.to === p.city) throw new GameError('Pick another Nigerian city.');
			if (p.detainedUntil !== null && now < p.detainedUntil) throw new GameError('You are detained. No travelling.');
			const t = own(TRAVEL, a.mode);
			if (!t) throw new GameError('No such ticket.');
			if (a.mode === 'jet' && !p.jet) throw new GameError('You do not own a jet. Yet.');
			// an event on your phone travels with you; it is not dodged by leaving town
			if (p.pendingEvent) throw new GameError('Your phone is ringing. Deal with it first.');
			// giving up the room you leave: arrears first, checked before the ticket is paid (PROPERTY-SPEC §3.4)
			const blocked = a.giveUp ? giveUpBlocked(p, p.city) : null;
			if (blocked) throw new GameError(blocked);
			pay(p, t.price, Math.max(0, -t.energy), t.name);
			ledgerMark(p, now, 'fare', `${t.name} to ${NG_CITY_INFO[a.to].name}`);
			// the good feeling of a trip (energy, vibes) lands once a Lagos day; costs land every time
			const today = lagosDay(now);
			const perk = p.cooldowns.travelPerk !== today;
			if (perk && (t.energy > 0 || t.vibes > 0)) p.cooldowns.travelPerk = today;
			if (perk && t.energy > 0) addEnergy(p, t.energy);
			p.hygiene = clamp(p.hygiene + t.hygiene, 0, 100);
			if (perk || t.vibes < 0) p.vibes = clamp(p.vibes + t.vibes, 0, 100);
			// leaving town settles a running shift early, like any trip (SIM-SPEC §1.10: on shift you are at work)
			if (p.shift) {
				const frac = Math.max(0.1, Math.min(0.99, (now - p.shift.startedAt) / Math.max(1, p.shift.endsAt - p.shift.startedAt)));
				settleShift(p, now, frac, logs, ctx);
			}
			// a lease you keep goes on paying while you are away ("empty rooms still pay"); giveUp ends it with refunds
			const houseLogs: LogLine[] = [];
			travelHouses(p, p.city, !!a.giveUp, ctx, houseLogs);
			ledgerMark(p, now, 'refund', 'Gave up the room: refund', null, { neg: { kind: 'rent', label: 'Gave up the room' } });
			p.city = a.to;
			// SIM-SPEC §1.1, §5.2: a flight lands at the airport; the night bus drops you home (the keke is included). New stamp.
			arriveAt(p, a.mode === 'bus' ? 'home' : (placesWith(a.to, 'travel')[0] ?? 'home'), now);
			addStamp(p, a.to);
			p.housing = homeKeyOf(p, a.to);
			// nothing travels: effects now come from your room here (a first visit gets a borrowed mat, HOME-SPEC §2.2)
			const homeLogs = [...houseLogs, ...onTravel(p, now)];
			settleResidence(p, a.to);
			logs.push({ kind: 'info', text: `${t.emoji} ${t.name} to ${NG_CITY_INFO[a.to].name}. ${NG_CITY_INFO[a.to].welcome}${p.job && NG_JOBS[p.job].city !== a.to ? ' Your job is back where you left it.' : ''}` });
			logs.push(...homeLogs);
			break;
		}
		case 'buyJet': {
			const jet = own(JETS, a.key);
			if (!jet) throw new GameError('No such aircraft.');
			if (p.jet === a.key) throw new GameError('You already own that one.');
			const cost = fromNaira(jet.price, p.currency, now);
			const tradeIn = p.jet ? Math.round(fromNaira(JETS[p.jet].price, p.currency, now) * RESALE.jet) : 0;
			if (p.cash + tradeIn < cost) throw new GameError(`${jet.name} is ${fmtMoney(cost, p.currency)}. You have ${fmtMoney(p.cash, p.currency)}. Keep hustling.`);
			p.cash += tradeIn - cost;
			p.jet = a.key;
			p.vibes = 100;
			p.pressure = 0;
			addMilestone(p, 'jet', logs, `You bought a ${jet.name}. Your mother has stopped asking questions.`);
			break;
		}
		// Japa Home (HOME-SPEC §5.2, §5.7): the legacy quick buy and the room editor's actions share one path.
		// Local prices, delivery vibes once per checkout (no flat +4 per buy), effects from placed pieces only.
		case 'buyFurniture':
		case 'homeEdit':
		case 'homeSell':
		case 'homeTidy':
		case 'japaSale': {
			logs.push(...actHome(p, a, ctx).logs);
			break;
		}
		case 'setAvatar': {
			const next = normalizeLook(a.look);
			const owned = new Set(p.wardrobe ?? []);
			const locked: string[] = [];
			for (const slot of ['top', 'bottom', 'shoes', 'hat', 'glasses', 'jewelry'] as const) {
				const k = next[slot];
				if (isFree(k) || owned.has(k)) continue;
				locked.push(WARDROBE[k].name);
				const cur = p.avatar?.[slot];
				next[slot] = cur && (isFree(cur) || owned.has(cur)) && WARDROBE[cur]?.slot === slot ? cur : DEFAULT_LOOK[slot];
			}
			p.avatar = normalizeLook(next);
			logs.push({ kind: 'info', text: `New look: ${describeLook(p.avatar)}.${locked.length ? ` Not yours yet: ${locked.join(', ')}. Buy them first.` : ''}` });
			break;
		}
		case 'buyCloth': {
			const it = own(WARDROBE, a.key);
			if (!it || it.price === 0) throw new GameError('Nothing like that on the rack.');
			if ((p.wardrobe ?? []).includes(a.key)) throw new GameError(`${it.name} is already in your wardrobe.`);
			if (it.needs?.phase && it.needs.phase !== p.phase) throw new GameError(it.needs.phase === 'abroad' ? 'They only sell this abroad. Lagos weather does not need it.' : 'Only in Nigeria.');
			if (it.needs?.milestone && !p.milestones.includes(it.needs.milestone)) throw new GameError(it.needs.milestone === 'degree' ? 'Graduate first. The gown is earned, not bought. Well, both.' : 'You have not earned this one yet.');
			if (it.needs?.minNetWorthNaira && netWorthNaira(p, now) / 100 < it.needs.minNetWorthNaira) throw new GameError(`Security at the door looked at your shoes and said "you no fit enter". Net worth ₦${it.needs.minNetWorthNaira.toLocaleString()} and above, please.`);
			if (it.shops && ctx.placeIds && !it.shops.some((sh) => ctx.placeIds!.includes(sh))) throw new GameError('Not sold in this city.');
			const price = fromNaira(it.price, p.currency, now);
			spend(p, price, it.name);
			p.wardrobe = [...(p.wardrobe ?? []), a.key];
			p.vibes = clamp(p.vibes + Math.min(12, Math.ceil(it.drip / 3)), 0, 100);
			logs.push({ kind: 'money', text: `${it.emoji} Bought ${it.name} for ${fmtMoney(price, p.currency)}. ${it.blurb} Wear it from your look editor.` });
			break;
		}
		case 'enrol': {
			if (p.phase !== 'ng') throw new GameError('Campus is a Nigerian thing. You are past it.');
			if (p.uni) throw new GameError(p.uni.done ? 'You already have a degree. One is enough.' : 'You are already a student. Go to lectures.');
			const dept = own(CAMPUS.depts, a.dept);
			if (!dept) throw new GameError('No such department.');
			spend(p, CAMPUS.acceptanceFee, 'the acceptance fee');
			p.uni = { dept: a.dept, semester: 1, lectures: 0, grades: [], done: false };
			logs.push({ kind: 'good', text: `Admitted: ${dept.name}. Acceptance fee ${fmtMoney(CAMPUS.acceptanceFee, 'NGN')}. ${CAMPUS.semesters} semesters, strikes permitting.` });
			break;
		}
		case 'lecture': {
			if (!p.uni || p.uni.done) throw new GameError('You are not a student.');
			if (p.phase !== 'ng') throw new GameError('Lectures are in Nigeria. You are not.');
			if (p.uni.lectures >= CAMPUS.lecturesPerSemester) throw new GameError('Semester done. Sit the exam.');
			const nextLecture = p.cooldowns.lecture ?? 0;
			if (nextLecture > now) throw new GameError(`No lecture until ${lagosDate(nextLecture)} Lagos time. The lecturer is "at a conference".`);
			needEnergy(p, CAMPUS.lectureEnergy);
			p.cooldowns.lecture = now + CAMPUS.lectureGapMs / ctx.timeScale;
			p.uni.lectures += 1;
			gainSkill(p, CAMPUS.depts[p.uni.dept]?.skill);
			const left = CAMPUS.lecturesPerSemester - p.uni.lectures;
			logs.push({ kind: 'info', text: left ? `Lecture ${p.uni.lectures}/${CAMPUS.lecturesPerSemester}. The lecturer sold a handout. ${left} to go.` : 'Lectures done. Exam time. The handout was the syllabus.' });
			break;
		}
		case 'exam': {
			if (!p.uni || p.uni.done) throw new GameError('You are not a student.');
			if (p.phase !== 'ng') throw new GameError('Exams are in Nigeria. You are not.');
			if (p.uni.lectures < CAMPUS.lecturesPerSemester) throw new GameError(`Attend all ${CAMPUS.lecturesPerSemester} lectures first.`);
			pay(p, CAMPUS.examFee, 20, 'the exam');
			const raw = 1.2 + (p.vibes / 100) * 1.6 + rng() * 1.4 + Math.min(1, skillLevel(p, CAMPUS.depts[p.uni.dept]?.skill ?? 'hustle') * 0.2) + (hasTrait(p, 'bookworm') ? 0.5 : 0);
			const grade = clamp(Math.round(raw * 10) / 10, 1, 5);
			p.uni.grades.push(grade);
			p.uni.lectures = 0;
			p.uni.semester += 1;
			const cgpa = cgpaOf(p);
			if (p.uni.semester > CAMPUS.semesters) {
				p.uni.done = true;
				p.vibes = clamp(p.vibes + 15, 0, 100);
				addMilestone(p, 'degree', logs, `Graduated: ${CAMPUS.depts[p.uni.dept]?.name}, CGPA ${cgpa.toFixed(2)} (${degreeClass(cgpa)}). Shifts pay ${Math.round(CAMPUS.gradPayBonus * 100)} % more and embassies notice.`);
			} else {
				logs.push({ kind: grade >= 3.5 ? 'good' : 'info', text: `Semester result: ${grade.toFixed(1)}/5. CGPA ${cgpa.toFixed(2)}. ${grade >= 4.5 ? 'Your mother has told the whole church.' : grade < 2.5 ? 'Carry-over avoided, barely.' : 'Respectable.'}` });
			}
			break;
		}
		case 'steal': {
			const c = own(CRIMES, a.key);
			if (!c) throw new GameError('No such hustle.');
			if (!!c.abroad !== (p.phase === 'abroad')) throw new GameError('Not here.');
			if (!c.places.some((pl) => ctx.placeIds?.includes(pl))) throw new GameError('Not in this city.');
			if (p.detainedUntil !== null && now < p.detainedUntil) throw new GameError('You are in a cell. Even you must rest.');
			if (p.justice) throw new GameError('You have a court case hanging over you. Deal with that before you add to it.');
			if (p.pendingEvent) throw new GameError('Deal with your phone first.');
			if (onVacation) throw new GameError(`You are on holiday in ${homeName(p)}. Behave; your visa is watching.`);
			needEnergy(p, c.energy);
			const luck = Math.min(0.15, CRIME.hustleLuckPerLevel * skillLevel(p, 'hustle'));
			const caught = rng() < Math.max(0.05, c.caught - luck);
			if (caught) {
				// owner's court rule (15 Oct): every crime, when caught, runs the shared justice path (justice.ts) —
				// arrest, the cell, a court date, the verdict, and jail only if found guilty. No instant fine-and-record.
				if (p.shift) {
					const frac = Math.max(0.1, Math.min(0.99, (now - p.shift.startedAt) / Math.max(1, p.shift.endsAt - p.shift.startedAt)));
					settleShift(p, now, frac, logs, ctx);
				}
				p.vibes = clamp(p.vibes - 10, 0, 100);
				const sent = crimeSentence(a.key);
				logs.push({ kind: 'bad', text: `${c.emoji} Caught: ${c.name.toLowerCase()}. A hand on your shoulder. No running.` });
				arrest(p, {
					now, timeScale: ctx.timeScale, crime: a.key, charge: c.charge ?? c.name.toLowerCase(),
					abroad: p.phase === 'abroad', tier: sent.tier, baseJailDays: sent.jailDays, fineMinor: c.fine,
					tookMinor: 0, cur: p.currency
				}, logs);
			} else {
				const raw = c.min + rng() * (c.max - c.min);
				const got = Math.round(c.abroad ? raw : fromNaira(raw, p.currency, now));
				p.cash += got;
				p.vibes = clamp(p.vibes + 3, 0, 100);
				gainSkill(p, 'hustle');
				logs.push({ kind: 'money', text: `${c.emoji} ${c.name}: +${fmtMoney(got, p.currency)}. Nobody saw. God saw.` });
			}
			break;
		}
		// the shared justice path (justice.ts): bail, the court case, and the jail actions. Every crime uses it.
		case 'payBail': {
			payBailJustice(p, now, logs);
			break;
		}
		// the police station's desk (police.ts): hand yourself in on a warrant, collect the passport, report a crime (flavour)
		case 'police': {
			if (a.op === 'handIn') handIn(p, { now, timeScale: ctx.timeScale }, logs);
			else if (a.op === 'collect') collectPassport(p, logs);
			else reportCrime(p, { now, timeScale: ctx.timeScale }, logs);
			break;
		}
		case 'court': {
			if (!p.justice) throw new GameError('You have no court case.');
			courtResolve(p, { now, timeScale: ctx.timeScale, roll: rng }, a.plea, a.defence, !!a.bribe, logs);
			break;
		}
		case 'jailAct': {
			const j = p.justice;
			if (!j || j.stage !== 'jail') throw new GameError('You are not in jail.');
			if (!isJailAction(a.key)) throw new GameError('Not something you can do in here.');
			const ja = JAIL_ACTIONS[a.key];
			const cdKey = `jail:${a.key}`;
			const until = p.cooldowns[cdKey] ?? 0;
			if (until > now) throw new GameError(`Not yet. The warders keep a schedule. Try in ${Math.ceil((until - now) / MIN)} min.`);
			p.vibes = clamp(p.vibes + ja.vibes, 0, 100);
			p.pressure = clamp(p.pressure + ja.pressure, 0, 100);
			p.cooldowns[cdKey] = now + ja.cooldownMs / ctx.timeScale;
			logs.push({ kind: 'good', text: `${ja.emoji} ${ja.line} +${ja.vibes}✨` });
			break;
		}
		case 'gist': {
			const npc = own(NPCS[p.city], a.npc);
			if (!npc) throw new GameError('Nobody by that name around here.');
			if (npc.adult && !isAdult(p, now)) throw adultOnly(p, now, npc.name, `${npc.name.replace(/\s*\(.*\)$/, '')} keeps that gist for grown-ups.`);
			// WORK-SPEC §2.4: NPC hours are the city's own (the Lagos hour in Lagos, Abuja and PH), as the stage and the spots read them
			const hour = localHour(p.city, now);
			if (!npcAround(npc, hour)) throw new GameError(`${npc.name} is not around at this hour. Try between ${npc.hours[0]}:00 and ${npc.hours[1]}:00.`);
			const day = lagosDay(now);
			if ((p.cooldowns[`npc:${a.npc}`] ?? 0) === day) throw new GameError(`You and ${npc.name} have gisted enough for one day.`);
			needEnergy(p, GIST_ENERGY);
			p.cooldowns[`npc:${a.npc}`] = day;
			p.vibes = clamp(p.vibes + npc.vibes, 0, 100);
			gainSkill(p, npc.skill);
			logs.push({ kind: npc.vibes >= 0 ? 'info' : 'bad', text: `${npc.emoji} ${npc.name}: ${npc.line}${npc.vibes >= 0 ? ` +${npc.vibes}✨` : ` ${npc.vibes}✨`}${npc.skill ? ` · ${npc.skill} +1` : ''}` });
			break;
		}
		case 'hunt': {
			const day = lagosDay(now);
			if (p.huntDay === day) throw new GameError('You already found today\'s money. Tomorrow, another spot.');
			if (!ctx.betSalt) throw new GameError('The hunt is off today.');
			const ids = ctx.placeIds ?? [];
			if (!ids.includes(a.place)) throw new GameError('Nowhere like that in this city.');
			const looks = p.cooldowns.huntLookDay === day ? (p.cooldowns.huntLooks ?? 0) : 0;
			if (looks >= HUNT.looksPerDay) throw new GameError(`You have searched ${HUNT.looksPerDay} places today. People are starting to look at you. Tomorrow.`);
			needEnergy(p, HUNT.energy);
			p.cooldowns.huntLookDay = day;
			p.cooldowns.huntLooks = looks + 1;
			const where = huntPlace(day, p.city, ids, ctx.betSalt);
			if (where !== a.place) {
				const area = where ? PLACE_BY_ID(p.city, where)?.area : undefined;
				const left = HUNT.looksPerDay - looks - 1;
				logs.push({ kind: 'info', text: `You looked around. Nothing but a goat and a wrapper of pure water.${area ? ` A mechanic swears he saw somebody hide a bag in ${area}.` : ''} ${left ? `${left} look${left > 1 ? 's' : ''} left today.` : 'That was your last look today.'}` });
				break;
			}
			p.huntDay = day;
			const naira = 5_000 + Math.floor(rng() * 45_000);
			const local = fromNaira(naira * 100, p.currency, now);
			p.cash += local;
			p.totalEarned += local;
			p.vibes = clamp(p.vibes + 8, 0, 100);
			logs.push({ kind: 'money', text: `🧧 You found a bag with ${fmtMoney(local, p.currency)} behind ${PLACE_BY_ID(p.city, a.place)?.name ?? 'the building'}. Nobody saw. Walk normally.` });
			break;
		}
		case 'useHome': {
			logs.push(...useHome(p, a, ctx));
			break;
		}
		case 'lotUse': {
			logs.push(...lotUse(p, a, ctx));
			break;
		}
		default: {
			const never: never = a;
			throw new GameError(`Unknown action ${(never as Action).type}`);
		}
	}
	if (led) ledgerMark(p, now, led.kind, led.label, null, led.alt);
	p.score = computeScore(p, now);
	trackState(p, ctx);
	return logs;
}

// ---------- where you are (SIM-SPEC §1): arriving, stamps, the place check, go, go-and-do ----------

/** you are at `place` now */
function arriveAt(p: PlayerState, place: string, now: number) {
	p.at = place;
	p.atSince = now;
}
/** a passport stamp for a city you are in (SIM-SPEC §5.2): added on arrival, never removed */
export function addStamp(p: Pick<PlayerState, 'stamps'>, city: City) {
	if (!Array.isArray(p.stamps)) p.stamps = [];
	if (!p.stamps.includes(city)) p.stamps.push(city);
}
/** '14:20', Lagos time */
const lagosClock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
const round1 = (x: number) => Math.round(x * 10) / 10;

/** what an action is called in "You are at Home. {it} is at Amala joint. Tap Go." */
function actionName(p: PlayerState, a: Action): string {
	switch (a.type) {
		case 'work':
			return 'Your shift';
		case 'rest':
			return 'Sleep';
		case 'hunt':
			return 'The hunt';
		case 'gist':
			return own(NPCS[p.city], a.npc)?.name ?? 'Gist';
		case 'steal':
			return own(CRIMES, a.key)?.name ?? 'That';
		case 'enrol':
			return 'Admission';
		case 'lecture':
			return 'The lecture';
		case 'exam':
			return 'The exam';
		case 'eat':
			return own(ABROAD_FOOD[p.city], a.key)?.name ?? 'Food';
		case 'leisure':
			return own(ABROAD_LEISURE[p.city], a.key)?.name ?? 'That';
		case 'buyBusiness':
		case 'buyLand':
		case 'sellLand':
			return 'The paperwork';
		case 'travel':
			return 'Check-in';
		case 'buyJet':
			return 'The jet dealer';
		case 'casino':
			return 'The casino';
		case 'study':
			return 'Study';
		case 'sitTest':
			return 'The IELTS';
		case 'buy':
			return own(ITEMS, a.key)?.name ?? 'That';
		case 'lotUse':
			return own(LOT_SERVICES, a.use)?.name ?? 'That';
		case 'fly':
			return 'Boarding';
		case 'applyPr':
		case 'applyCitizenship':
			return 'The form';
		case 'useHome':
			return 'That';
		default:
			return 'That';
	}
}

/** would this action need a trip first? (not for a phone action, a cell action, a holiday action, or ctx.anywhere) */
export function tripNeeded(p: PlayerState, a: Action, ctx: Pick<Ctx, 'now' | 'anywhere'>): string[] | null {
	if (ctx.anywhere || a.type === 'go') return null;
	const now = ctx.now;
	if (p.detainedUntil !== null && now < p.detainedUntil) return null;
	if (p.vacationUntil !== null && now < p.vacationUntil) return null;
	const need = needsAt(p, a, now);
	// [] (every place that does it is closed now): no trip helps; requireAt says when it opens
	return need && need.length && !need.includes(p.at) ? need : null;
}

/** SIM-SPEC §1.6: a place action needs you there. The cell's actions and the holiday's skip it, and so does ctx.anywhere. */
function requireAt(p: PlayerState, a: Action, ctx: Ctx) {
	if (ctx.anywhere) return;
	const now = ctx.now;
	if (p.detainedUntil !== null && now < p.detainedUntil && allowedInCell(a)) return;
	if (p.vacationUntil !== null && now < p.vacationUntil) return;
	const need = needsAt(p, a, now);
	if (!need || need.includes(p.at)) return;
	// CITY-ALIVE §5.3: standing in a lot that does it but has closed: say so, the way its grey pill does
	const here = lotById(p.city, p.at);
	if (here && !lotOpen(here, now) && (needsAt(p, a) ?? []).includes(p.at)) throw new GameError(`Closed. ${lotOpensText(here, now)}.`);
	if (!need.length) {
		const all = (needsAt(p, a) ?? []).map((id) => lotById(p.city, id)).filter((l): l is NonNullable<typeof l> => !!l);
		if (!all.length) throw new GameError(`Not sold in ${cityName(p)}.`);
		const first = all.find((l) => l.id === nearestOf(p, all.map((x) => x.id)))!;
		throw new GameError(`Closed now. ${placeName(p.city, first.id)}: ${lotOpensText(first, now)}.`);
	}
	throw new GameError(`You are at ${placeName(p.city, p.at)}. ${actionName(p, a)} is at ${placeName(p.city, nearestOf(p, need))}. Tap Go.`);
}

/** 'keke', 'train', 'car': for "No keke here." */
const modeNoun = (p: PlayerState, m: Mode) => (m === 'bike' ? (p.city === 'ph' ? 'okada' : 'keke') : m === 'bus' ? 'bus' : m === 'ride' ? 'ride' : m);
/** what to take instead of a too-long walk */
const takeInstead = (p: PlayerState) => (p.city === 'lagos' ? 'a danfo' : isNgCity(p.city) ? 'a bus' : p.city === 'london' ? 'the Tube' : p.city === 'toronto' ? 'the subway' : 'a ride');

/** the trip's feed line: three per mode, picked by hash32(now) (SIM-SPEC §1.5) */
function tripLine(p: PlayerState, to: string, km: number, fare: number, energy: number, mode: Mode, now: number): string {
	const where = placeName(p.city, to);
	const money = fmtMoney(fare, p.currency);
	const e = energy > 0 ? ` · −${energy}⚡` : '';
	const lagos = p.city === 'lagos';
	const rush = lagos && (mode === 'bus' || mode === 'ride') && ((h) => (h >= 7 && h < 10) || (h >= 16 && h < 20))(Math.floor(((now + LAGOS_UTC_OFFSET_MS) % DAY) / HOUR));
	const ng = isNgCity(p.city);
	const pick = (xs: string[]) => xs[hash32(String(now)) % xs.length];
	let line: string;
	switch (mode) {
		case 'walk':
			line = pick(
				ng
					? [`🚶 Trekked to ${where} · ${km} km${e}. ${lagos ? 'Lagos' : cityName(p)} sun no small.`, `🚶 Walked to ${where} · ${km} km${e}. Your slippers filed a complaint.`, `🚶 Footed it to ${where} · ${km} km${e}. Free, like advice nobody asked for.`]
					: [`🚶 Walked to ${where} · ${km} km${e}. The wind had opinions.`, `🚶 Walked to ${where} · ${km} km${e}. Nobody greeted you. Nobody.`, `🚶 Footed it to ${where} · ${km} km${e}. Saved the fare, lost the feeling in your toes.`]
			);
			break;
		case 'bike':
			line = p.city === 'ph'
				? pick([`🏍️ Okada to ${where} · ${money}. No helmet, full faith.`, `🏍️ Okada to ${where} · ${money}. He overtook a tanker on the left.`, `🏍️ Okada to ${where} · ${money}. Your wig is somewhere on Aba Road.`])
				: pick([`🛺 Keke to ${where} · ${money}. He took the one-way. Twice.`, `🛺 Keke to ${where} · ${money}. Three of you at the back, and one chicken.`, `🛺 Keke to ${where} · ${money}. He gave your change in sweets.`]);
			break;
		case 'bus':
			line = lagos
				? pick([`🚌 Danfo to ${where} · ${money}${e}. The conductor still has your ₦60 change.`, `🚌 Danfo to ${where} · ${money}${e}. A preacher and a medicine seller fought for the aisle.`, `🚌 BRT to ${where} · ${money}${e}. Standing room only, armpits included.`])
				: ng
					? pick([`🚌 Bus to ${where} · ${money}${e}. The driver played fuji the whole way.`, `🚌 Bus to ${where} · ${money}${e}. Somebody's bag of garri sat on your lap.`, `🚌 Bus to ${where} · ${money}${e}. Smooth road. Suspicious.`])
					: fare === 0
						? pick([`🚌 Bus to ${where} · free with your pass. Top deck, front seat.`, `🚌 Bus to ${where} · free with your pass. You tapped like a local.`, `🚌 Bus to ${where} · free with your pass. Somebody's music leaked from their headphones.`])
						: pick([`🚌 Bus to ${where} · ${money}${e}. Top deck, front seat. Small joys.`, `🚌 Bus to ${where} · ${money}${e}. The driver did not wait. They never wait.`, `🚌 Bus to ${where} · ${money}${e}. Ten minutes late, like a Nigerian event.`]);
			break;
		case 'train':
			line = p.city === 'toronto'
				? pick([`🚇 Subway to ${where} · ${fare ? money : 'free with your pass'}. Nobody made eye contact.`, `🚇 Subway to ${where} · ${fare ? money : 'free with your pass'}. Delay at Bloor. There is always a delay at Bloor.`, `🚇 Subway to ${where} · ${fare ? money : 'free with your pass'}. Warm, at least.`])
				: pick([`🚇 Tube to ${where} · ${fare ? money : 'free with your pass'}. Mind the gap.`, `🚇 Tube to ${where} · ${fare ? money : 'free with your pass'}. Somebody's armpit, at eye level.`, `🚇 Tube to ${where} · ${fare ? money : 'free with your pass'}. Signal failure at Bank. Of course.`]);
			break;
		case 'ride':
			line = pick([`🚕 Ride-hail to ${where} · ${money}. The driver asked you to cancel and pay cash.`, `🚕 Ride-hail to ${where} · ${money}. The AC was "not working".`, `🚕 Ride-hail to ${where} · ${money}. He was on a call the whole way.`]);
			break;
		case 'car':
			line = pick([`🚗 Drove your ${carName(p)} to ${where} · ${money} fuel.`, `🚗 Drove your ${carName(p)} to ${where} · ${money} fuel. Parking was a whole negotiation.`, `🚗 Drove your ${carName(p)} to ${where} · ${money} fuel. An agbero still asked for "something".`]);
			break;
	}
	return rush ? `${line} Go-slow on Third Mainland.` : line;
}
const carName = (p: PlayerState) => (p.car ? (own(CARS, p.car)?.name.replace(/\s+\d{4}$/, '').split(/\s+/).slice(1).join(' ') || 'car') : 'car');

/**
 * The `go` action (SIM-SPEC §1.5): validation in the spec's order, then the shift (settled early), the fare from cash,
 * energy and hygiene, p.at, the feed line, the metric, and ctx.trip. `explicit`: the player picked the mode (it becomes
 * travelPref); 'auto' trips do not overwrite it.
 */
function goTo(p: PlayerState, a: GoAction, ctx: Ctx, logs: LogLine[], explicit: boolean) {
	const now = ctx.now;
	if (p.detainedUntil !== null && now < p.detainedUntil) throw new GameError(`You are in a cell until ${lagosClock(p.detainedUntil)} Lagos time. Your legs are not.`);
	if (p.vacationUntil !== null && now < p.vacationUntil) throw new GameError(`You are in ${homeName(p)} for December. ${cityName(p)} can wait.`);
	if (typeof a.to !== 'string' || !isPlace(p.city, a.to)) throw new GameError(`Nowhere like that in ${cityName(p)}.`);
	if (a.to === p.at) throw new GameError('You are already here.');
	if (!modesFor(p).includes(a.mode)) throw new GameError(`No ${modeNoun(p, a.mode)} here.`);
	const km = roadKm(p.city, p.at, a.to);
	const q = quoteMode(p, a.mode, km, now);
	if (a.mode === 'walk' && km > TRANSPORT.walk.maxKm) throw new GameError(`Too far to walk: ${km.toFixed(1)} km. Take ${takeInstead(p)}.`);
	if (a.mode === 'bike' && km > TRANSPORT.bike.maxKm) throw new GameError(`Too far for ${modeWord(p, 'bike')}: ${km.toFixed(1)} km. Take ${takeInstead(p)}.`);
	if (a.mode === 'train' && km < TRANSPORT.train.minKm) throw new GameError(`Too close for ${modeWord(p, 'train')}: ${km.toFixed(1)} km. Walk it.`);
	if (q.energy > 0 && p.energy < q.energy) throw new GameError('Too tired for that. Take a ride or rest first.');
	if (q.fare > 0 && p.cash < q.fare) throw new GameError(`Need ${fmtMoney(q.fare, p.currency)} for ${modeWord(p, a.mode)}. You have ${fmtMoney(p.cash, p.currency)}.`);
	const from = p.at;
	let leftShift = false;
	if (p.shift) {
		// leaving work settles the shift early, exactly like clocking out (the UI asked first)
		const frac = Math.max(0.1, Math.min(1, (now - p.shift.startedAt) / Math.max(1, p.shift.endsAt - p.shift.startedAt)));
		settleShift(p, now, frac >= 0.999 ? 1 : frac, logs, ctx);
		leftShift = true;
	}
	p.cash -= q.fare;
	ledgerParts(p, now, [{ kind: 'fare', label: `Fare to ${placeName(p.city, a.to)}`, dc: -q.fare }]);
	p.faresNaira = (p.faresNaira ?? 0) + toNaira(q.fare, p.currency, now);
	p.travelKm = round1((p.travelKm ?? 0) + km);
	if (q.energy > 0) p.energy = Math.max(0, p.energy - q.energy);
	if (q.hygiene) p.hygiene = clamp(p.hygiene + q.hygiene, 0, 100);
	arriveAt(p, a.to, now);
	if (explicit) p.travelPref = a.mode;
	logs.push({ kind: 'info', text: tripLine(p, a.to, km, q.fare, q.energy, a.mode, now) });
	ctx.bumps?.push(`travel:${a.mode}`);
	const trip: TripResult = { from, to: a.to, city: p.city, mode: a.mode, km, fare: q.fare, cur: p.currency, energy: q.energy, at: now, ms: tripMs(a.mode, km) };
	if (leftShift) trip.leftShift = true;
	ctx.trip = trip;
}

/** puts every field of `snap` back on `p` (a refused go-and-do costs nothing) */
function restore(p: PlayerState, snap: PlayerState) {
	const o = p as unknown as Record<string, unknown>;
	for (const k of Object.keys(o)) if (!(k in snap)) delete o[k];
	Object.assign(p, snap);
}

/**
 * Go-and-do (SIM-SPEC §0.3 decision 2, §1.6): when the action needs a place you are not at and `go` is given, travel to the
 * nearest allowed place first (go: a mode, or 'auto' for autoMode), then run the action. A refusal anywhere puts the state
 * back as it was: cash, energy and p.at unchanged. The sim's bots and the server's runAction both come through here.
 */
export function actWithGo(p: PlayerState, a: Action, ctx: Ctx, go?: GoMode, target?: string): { logs: LogLine[]; trip?: TripResult } {
	ctx.trip = undefined;
	const need = go ? tripNeeded(p, a, ctx) : null;
	if (!need) {
		const logs = act(p, a, ctx);
		return ctx.trip ? { logs, trip: ctx.trip } : { logs };
	}
	if (p.phase === 'done') throw new GameError('This life is finished. Start a new one from your profile.');
	// CITY-ALIVE §5.4 (gate): the lot the player tapped does this but has closed by now (a card opened at 18:59, tapped at
	// 19:01): say so before any trip, never the nearest other seller at a fare the card did not show
	if (target && !need.includes(target)) {
		const shut = lotById(p.city, target);
		if (shut && !lotOpen(shut, ctx.now) && (needsAt(p, a) ?? []).includes(target)) throw new GameError(`${placeName(p.city, target)} is closed now. ${lotOpensText(shut, ctx.now)}.`);
	}
	// CITY-ALIVE §5.4: the place the player tapped, when it does this; else the nearest that does
	const to = target && need.includes(target) ? target : nearestOf(p, need);
	const snap = structuredClone(p);
	const lsnap = ledgerSnap(p);
	const bumps = ctx.bumps?.length ?? 0;
	try {
		const mode = go === 'auto' ? autoMode(p, to, ctx.now) : go!;
		if (!mode) throw new GameError(autoRefusal(p, to, ctx.now));
		const logs: LogLine[] = [];
		goTo(p, { type: 'go', to, mode }, ctx, logs, go !== 'auto');
		const trip = ctx.trip;
		logs.push(...act(p, a, ctx));
		ctx.trip = trip;
		return trip ? { logs, trip } : { logs };
	} catch (e) {
		restore(p, snap);
		ledgerBack(p, lsnap);
		ctx.trip = undefined;
		if (ctx.bumps) ctx.bumps.length = bumps;
		throw e;
	}
}

/**
 * A trip on its own to `to` (SIM-SPEC §1.6 for ?/social's party kinds): a mode, or 'auto'. Nothing when you are there.
 * Throws like `go`; the caller's transaction rolls it back if what follows is refused.
 */
export function travelTo(p: PlayerState, to: string, ctx: Ctx, go: GoMode): { logs: LogLine[]; trip?: TripResult } {
	ctx.trip = undefined;
	if (p.at === to) return { logs: [] };
	if (p.phase === 'done') throw new GameError('This life is finished. Start a new one from your profile.');
	const mode = go === 'auto' ? autoMode(p, to, ctx.now) : go;
	if (!mode) throw new GameError(isPlace(p.city, to) ? autoRefusal(p, to, ctx.now) : `Nowhere like that in ${cityName(p)}.`);
	const logs: LogLine[] = [];
	goTo(p, { type: 'go', to, mode }, ctx, logs, go !== 'auto');
	p.score = computeScore(p, ctx.now);
	return ctx.trip ? { logs, trip: ctx.trip } : { logs };
}
/** "You are at Home. The party is at Owambe hall. Tap Go." when you are not there (ctx.anywhere skips it) */
export function requirePlace(p: PlayerState, place: string, what: string, ctx?: Pick<Ctx, 'anywhere'>) {
	if (ctx?.anywhere || p.at === place) return;
	throw new GameError(`You are at ${placeName(p.city, p.at)}. ${what} is at ${placeName(p.city, place)}. Tap Go.`);
}

// ---------- home piece uses (SIM-SPEC §3.4) ----------

const FIXED_NAMES: Record<string, string> = { hostTvStool: "host's TV", bigTv: 'big TV', recliner: 'recliner', hostSofa: 'sofa', hostFoam: 'foam' };
/**
 * A piece of your room in this city by id (room.ts homePieceOf, B's ids): yours, placed here, or a landlord's or host's
 * fixed prop (FIXED_ID_BASE − its index in this room's shape). With its display name.
 */
export function homePieceById(p: PlayerState, id: number): { key: string; name: string; fixed: boolean; id: number } | null {
	if (!Number.isSafeInteger(id) || id === 0) return null;
	const hp = homePieceOf(p, id);
	if (!hp) return null;
	const it = (HOME_ITEMS as Record<string, { name: string }>)[hp.key];
	return { key: hp.key, name: hp.fixed ? (FIXED_NAMES[hp.key] ?? hp.key) : (it?.name ?? hp.key), fixed: hp.fixed, id };
}
/** does this piece have power now? Abroad always; in Nigeria the grid this hour, or a source carrying it (room.ts power) */
/**
 * update 3 (real kitchens): where "Eat out" goes from a room with no stove: the nearest place (by road from where you are)
 * that sells food, and the cheapest plate there you can pay for (else the cheapest there). null: nothing sells food.
 */
export function eatOut(p: PlayerState, now = Date.now()): { place: string; key: string; name: string; price: number } | null {
	const menu = Object.entries(ABROAD_FOOD[p.city] ?? {}).filter(([k]) => k !== 'cook');
	// CITY-ALIVE §10.3: where each plate is sold now (venues and open lots: needsAt), so a nearer open lot can win
	const sold = new Map<string, string[]>(menu.map(([k]) => [k, needsAt(p, { type: 'eat', key: k }, now) ?? []]));
	let best: { place: string; km: number } | null = null;
	for (const [k] of menu)
		for (const pl of sold.get(k) ?? []) {
			if (!isPlace(p.city, pl)) continue;
			const km = roadKm(p.city, p.at ?? 'home', pl);
			if (!best || km < best.km) best = { place: pl, km };
		}
	if (!best) return null;
	const here = menu.filter(([k]) => (sold.get(k) ?? []).includes(best!.place)).sort((a, b) => a[1].price - b[1].price);
	const pick = here.find(([, f]) => f.price <= p.cash) ?? here[0];
	return pick ? { place: best.place, key: pick[0], name: pick[1].name, price: pick[1].price } : null;
}
export function piecePowered(p: PlayerState, piece: { id: number; fixed: boolean }, policy: string | null, now: number): boolean {
	const info = power(p, policy, now);
	if (!info.ng || info.lightOn) return true;
	if (piece.fixed) return info.sources.some((s) => s.on && !s.standby);
	const load = info.loads.find((l) => l.id === piece.id);
	return !!load && load.via !== 'grid';
}
const lc1 = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

// ---------- lot services (CITY-ALIVE-SPEC §3.6): the only new paid things this round ----------

/** the friendly refusal for a paid energy top-up (meds, the GP, the hospital check-up) when energy is already at its cap */
const ENERGY_FULL_REFUSAL = 'Your energy is already full. Keep your money for a day you need it. ⚡';
/** the Lagos day's count of lot services: cooldowns.lotDay (the day) and cooldowns.lotUses (how many that day) */
const lotUsesToday = (p: PlayerState, now: number) => (p.cooldowns.lotDay === lagosDay(now) ? (p.cooldowns.lotUses ?? 0) : 0);
/**
 * A lot's service: meds, the GP, a haircut or a wash. Server-side price (by currency), a shared cooldown key (meds and the GP
 * share `checkup` with the hospital check-up: one paid energy top-up a day), LOT.maxPerDay over all four a Lagos day, cash only.
 * The cell, the holiday and a finished run are refused before this (act); requireAt has put you at this lot.
 */
function lotUse(p: PlayerState, a: Extract<Action, { type: 'lotUse' }>, ctx: Ctx): LogLine[] {
	const now = ctx.now;
	const lot = typeof a.lot === 'string' ? lotById(p.city, a.lot) : null;
	if (!lot) throw new GameError(`No such place in ${cityName(p)}.`);
	if (!Object.hasOwn(LOT_SERVICES, a.use) || !lotOffer(lot).services.includes(a.use)) throw new GameError('They do not do that here.');
	if (!ctx.anywhere && p.at !== lot.id) throw new GameError(`You are at ${placeName(p.city, p.at)}. ${serviceName(a.use, lot.cat).name} is at ${placeName(p.city, lot.id)}. Tap Go.`);
	if (!lotOpen(lot, now)) throw new GameError(`Closed. ${lotOpensText(lot, now)}.`);
	const s = LOT_SERVICES[a.use];
	const price = servicePrice(a.use, p.currency);
	if (price === null) throw new GameError('Not sold here.');
	const until = p.cooldowns[s.cooldownKey] ?? 0;
	if (until > now) throw new GameError(`Not yet. Try again in ${Math.ceil((until - now) / MIN)} min.`);
	// meds and the GP only top up energy: with the bar already full there is nothing to buy, so nothing is charged (the
	// cooldown's "Not yet" still comes first)
	if ((serviceFx(a.use, p.city).energy ?? 0) > 0 && p.energy >= energyCap(p)) throw new GameError(ENERGY_FULL_REFUSAL);
	if (lotUsesToday(p, now) >= LOT.maxPerDay) throw new GameError('That is enough errands for today. Come back tomorrow.');
	// cash only: savings never pay (spend refuses a short purse), and insurance does not cover meds or the GP
	spend(p, price, s.name);
	const fx = serviceFx(a.use, p.city);
	const before = { energy: p.energy, vibes: p.vibes, hygiene: p.hygiene, belle: p.belle };
	if (fx.energy) addEnergy(p, fx.energy);
	if (fx.vibes) p.vibes = clamp(p.vibes + fx.vibes, 0, 100);
	if (fx.hygiene) p.hygiene = clamp(p.hygiene + fx.hygiene, 0, 100);
	if (fx.belle) p.belle = clamp(p.belle + fx.belle, 0, 100);
	p.cooldowns[s.cooldownKey] = now + s.cooldownMs;
	p.cooldowns.lotUses = lotUsesToday(p, now) + 1;
	p.cooldowns.lotDay = lagosDay(now);
	// what you got, rounded once: never "+0 🧼" when hygiene was already full
	const d = (k: 'energy' | 'hygiene' | 'vibes' | 'belle') => Math.round(p[k] - before[k]);
	const got = [
		d('energy') >= 1 ? `+${d('energy')}⚡` : '',
		d('hygiene') >= 1 ? `+${d('hygiene')} 🧼` : '',
		d('vibes') >= 1 ? `+${d('vibes')}✨` : '',
		d('belle') >= 1 ? `+${d('belle')} 🍲` : ''
	].filter(Boolean).join(' ');
	return [{ kind: 'info', text: `${lotServiceLine(lot, a.use, now)} ${fmtMoney(price, p.currency)}${got ? ` · ${got}` : ''}.` }];
}

function useHome(p: PlayerState, a: UseHomeAction, ctx: Ctx): LogLine[] {
	const now = ctx.now;
	const policy = ctx.policy ?? null;
	const fx = own(HOME_USE_FX as Record<string, (typeof HOME_USE_FX)[keyof typeof HOME_USE_FX]>, a.use);
	if (!fx) throw new GameError('Nothing like that at home.');
	const piece = homePieceById(p, a.piece);
	if (!piece) throw new GameError('That is not in your room.');
	if (!(PIECE_USES[piece.key] ?? []).includes(a.use)) throw new GameError(`The ${lc1(piece.name)} does not do that.`);
	const name = lc1(piece.name);
	if (a.use === 'refuel') {
		const room = p.rooms?.[p.city];
		if (!room || !isNgCity(p.city) || !fuelNeeded(p, policy) || genOn(room, now) || p.rentDueAt <= now) throw new GameError('Tank is full till Saturday. ⛽');
		const cost = fuelCost(p, policy);
		const due = Math.ceil((cost * Math.min(1, (p.rentDueAt - now) / WEEK_MS)) / 100) * 100;
		const out = refuel(p, policy, now, p.rentDueAt, 0);
		if (!out.length) throw new GameError(`Fuel for the rest of the week is ${fmtMoney(due, 'NGN')}. You have ${fmtMoney(p.cash, p.currency)} in cash.`);
		return out;
	}
	if ((POWERED[piece.key] ?? []).includes(a.use) && !piecePowered(p, piece, policy, now)) {
		const thing = a.use === 'watch' ? 'The TV is just a mirror now' : a.use === 'play' ? 'The PS5 is a very expensive stool now' : a.use === 'listen' ? 'The speaker is quiet for once' : 'Nothing works';
		throw new GameError(`NEPA took light. ${thing}. 🕯️`);
	}
	const cdKey = fx.cooldown;
	if (cdKey) {
		const until = p.cooldowns[cdKey] ?? 0;
		if (until > now) throw new GameError(`Not yet. Try again in ${waitText(until - now)}.`);
	}
	if (fx.energy < 0) needEnergy(p, -fx.energy);
	p.vibes = clamp(p.vibes + fx.vibes, 0, 100);
	if (fx.energy > 0) addEnergy(p, fx.energy);
	if (fx.pressure) p.pressure = clamp(p.pressure + fx.pressure, 0, 100);
	if (cdKey) p.cooldowns[cdKey] = now + HOME_USE_COOLDOWN_MS[cdKey] / ctx.timeScale;
	const pick = (xs: string[]) => xs[hash32(`${p.id}:${now}`) % xs.length];
	const k = piece.key;
	let text: string;
	switch (a.use) {
		case 'watch':
			text = `📺 ${pick(['Watched Nollywood', 'Watched a reality show', 'Watched the news, then Nollywood'])} on the ${name}. +${fx.vibes}✨`;
			break;
		case 'listen':
			text = k === 'talkingDrum' ? `🥁 Talked to the ancestors on the talking drum. +${fx.vibes}✨` : `🎶 ${pick(['Played afrobeats on the speaker. The neighbours joined.', 'Played a party jam on the speaker. Loud.', 'Played old highlife on the speaker. Mummy would approve.'])} +${fx.vibes}✨`;
			break;
		case 'play':
			text = k === 'ayo' ? `🎲 Ayo with the neighbour's son. He cleared you. +${fx.vibes}✨ −${-fx.energy}⚡` : `🎮 FIFA on the PS5. You lost to the computer on penalties. +${fx.vibes}✨ −${-fx.energy}⚡`;
			break;
		case 'relax':
			text = `🛋️ Stretched out on the ${name}. +${fx.vibes}✨ +${fx.energy}⚡`;
			break;
		case 'pray':
			text = `🙏 Prayed on the ${name}. Somebody, somewhere, felt it. +${fx.vibes}✨ −${-fx.pressure}📞`;
			break;
		default:
			text = `Done. +${fx.vibes}✨`;
	}
	return [{ kind: 'good', text }];
}

/** is there a place with this widget in your city (a casino, a bookie)? */
const hasVenue = (p: PlayerState, w: Widget) => (PLACES[p.city] ?? []).some((x) => x.widgets?.includes(w));
const cityName = (p: PlayerState) => (isNgCity(p.city) ? NG_CITY_INFO[p.city].name : (Object.values(DESTS).find((d) => d.city === p.city)?.cityName ?? p.city));

/** what waits while you are in Lagos for December: your city abroad's food, outings, people, shops and streets */
const ON_HOLIDAY_NOT = new Set<Action['type']>(['eat', 'leisure', 'gist', 'hunt', 'move', 'buy', 'buyCloth', 'buyFurniture', 'steal', 'work', 'useHome', 'lotUse']);

/** while the court holds your passport (a live case or a warrant), none of these run (justice.ts passportHeld) */
const PASSPORT_HELD_BLOCKS = new Set<Action['type']>(['applyPassport', 'applyVisa', 'buyTicket', 'fly', 'travel', 'applyPr', 'applyCitizenship', 'ijgb', 'returnHome']);

/** what you can still do from a police cell: your phone, your food, your bank app */
/** (PROPERTY-SPEC §3.1: "Your phone works in the cell. Your legs do not." Paying the landlord and giving notice are phone things.) */
const CELL_OK = new Set<Action['type']>(['rest', 'eat', 'resolveEvent', 'deposit', 'withdraw', 'sendHome', 'daily', 'declareAge', 'setAvatar', 'clockOut', 'quitJob', 'dropPlan', 'homeEdit', 'homeSell', 'homeTidy', 'japaSale', 'payArrears', 'endLease', 'unlistHome', 'homeUse', 'setManager', 'tenant', 'audit', 'houseSettings', 'payBail', 'court', 'jailAct']);
/** an audit by visit needs your legs */
const allowedInCell = (a: Action) => (CELL_OK.has(a.type) && !(a.type === 'audit' && a.how === 'visit')) || (a.type === 'leisure' && (a.key === 'call' || a.key === 'bathe'));

/**
 * Applies an event or risk effect. Returns what happened: the branch's own line (if a chance branch has one)
 * and the signed changes, so the player always learns which way the dice fell.
 */
function applyEffect(p: PlayerState, e: EventEffect, ctx: Ctx, logs: LogLine[], ev: PendingEvent | null = null, label = eventLabel(ev?.text)): { log?: string; delta: string } {
	const { now, rng } = ctx;
	if (e.chance) return applyEffect(p, rng() < e.chance.p ? e.chance.then : e.chance.else, ctx, logs, ev, label);
	const before = { money: p.cash + p.savings, vibes: p.vibes, pressure: p.pressure, energy: p.energy, hygiene: p.hygiene, land: p.land ?? 0 };
	const c0 = p.cash, s0 = p.savings;
	if (e.cash && e.cash < 0 && e.medical && insured(p, now)) {
		logs.push({ kind: 'good', text: 'Insurance covered the clinic 🛡️' });
	} else if (e.cash) {
		const local = fromNaira(e.cash * 100, p.currency, now);
		if (local < 0 && p.cash < -local) {
			const short = -local - p.cash;
			const took = Math.min(short, p.savings);
			p.cash = 0;
			p.savings = Math.max(0, p.savings - short);
			logs.push({ kind: 'bad', text: took > 0 ? `It cleaned out your cash and took ${fmtMoney(took, p.currency)} from savings. 🫠` : `It cleaned out your cash. The other ${fmtMoney(short, p.currency)} was money you did not have. 🫠` });
		} else p.cash += local;
		if (local > 0) p.totalEarned += local;
	}
	if (e.vibes) p.vibes = clamp(p.vibes + e.vibes, 0, 100);
	if (e.pressure) p.pressure = clamp(p.pressure + e.pressure, 0, 100);
	if (e.energy) addEnergy(p, e.energy);
	if (e.hygiene) p.hygiene = clamp(p.hygiene + e.hygiene, 0, 100);
	if (e.land) {
		p.land = Math.max(0, (p.land ?? 0) + e.land);
		if (p.land === 0) p.landSince = null;
	}
	// the ledger: the event's own money, then a house's (repairs, a squatter), each as its own row
	ledgerParts(p, now, [{ kind: 'event', label, dc: p.cash - c0, ds: p.savings - s0 }]);
	const c1 = p.cash, s1 = p.savings;
	// Japa Houses (PROPERTY-SPEC §4.2): the house fields, on pendingEvent.prop / .unit; inside the delta, so money shows
	const house = applyHouseEffect(p, e, ev, ctx, logs);
	ledgerParts(p, now, [{ kind: 'house', label: `${label}: your house`, dc: p.cash - c1, ds: p.savings - s1 }]);
	let lost = '';
	if (e.loseItem && p.items.includes(e.loseItem)) {
		p.items = p.items.filter((k) => k !== e.loseItem);
		lost = `${own(ITEMS, e.loseItem)?.name ?? e.loseItem} gone`;
	}
	// the delta is taken before a detention settles a shift, so pay from work does not hide the loss
	const d = (x: number) => Math.round(x);
	const sign = (x: number, unit: string) => (d(x) ? `${d(x) > 0 ? '+' : '−'}${Math.abs(d(x))}${unit}` : '');
	const money = p.cash + p.savings - before.money;
	const delta = [
		money ? `${money > 0 ? '+' : '−'}${fmtMoney(Math.abs(money), p.currency)}` : '',
		sign(p.vibes - before.vibes, '✨'),
		sign(p.energy - before.energy, '⚡'),
		sign(p.pressure - before.pressure, '📞'),
		sign(p.hygiene - before.hygiene, '🧼'),
		(p.land ?? 0) !== before.land ? `${(p.land ?? 0) - before.land} plot` : '',
		lost,
		e.detainMs ? `detained ${Math.round(e.detainMs / HOUR)} h` : ''
	].filter(Boolean).join(', ');
	if (e.detainMs) {
		p.detainedUntil = now + e.detainMs / ctx.timeScale;
		if (p.shift) {
			// the shift ends in the back of a police van, as with a crime: early-leave pay cut applies
			const frac = Math.max(0.1, Math.min(0.99, (now - p.shift.startedAt) / Math.max(1, p.shift.endsAt - p.shift.startedAt)));
			settleShift(p, now, frac, logs, ctx);
		}
		logs.push({ kind: 'bad', text: `In a cell until ${lagosDate(p.detainedUntil)}. They took your belt, your charger and your confidence. Friends can bail you from your profile. 🚔` });
	}
	return { log: house.log ?? e.log, delta };
}
/** 'The line. (+₦500,000, −10✨)' */
const withDelta = (text: string, delta: string) => (delta ? `${text} (${delta})` : text);

function requirePlan(p: PlayerState): Plan {
	if (p.phase !== 'ng') throw new GameError('You are already abroad.');
	if (!p.plan) throw new GameError('Choose a destination and route first.');
	return p.plan;
}

/** A country that caught you lying does not take your papers, on any step, until the ban ends. */
function requireNotBanned(p: PlayerState, dest: Dest, now: number) {
	const ban = p.bans?.[dest] ?? 0;
	if (ban > now) throw new GameError(`${DESTS[dest].name} has you on a list until ${lagosDate(ban)}. Your file followed you.`);
}
/** requirePlan, and the plan's country has not banned you */
function requireOpenPlan(p: PlayerState, now: number): Plan {
	const plan = requirePlan(p);
	requireNotBanned(p, plan.dest, now);
	return plan;
}

function checkRouteGate(p: PlayerState, plan: Plan) {
	const route = ROUTES[plan.dest][plan.route];
	if (route.minEnglish > 0 && p.english < route.minEnglish) {
		throw new GameError(`This route needs an English band of ${(route.minEnglish / 10).toFixed(1)}. Yours is ${p.english ? (p.english / 10).toFixed(1) : 'nothing yet'}.`);
	}
	if (route.needsExportLevel) {
		const job = p.job ? NG_JOBS[p.job] : null;
		if (!job?.exportable) throw new GameError('Work routes need an exportable career: tech, nursing, accounting or oil and gas.');
		if (p.jobLevel < route.needsExportLevel) throw new GameError(`You need level ${route.needsExportLevel} in ${job.name}. You are level ${p.jobLevel}.`);
	}
}

export { GameError } from './types';
export type { Action, Dest, Route, Plan, PlayerState } from './types';
