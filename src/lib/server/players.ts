import { normalizeLook, type Look } from '#lib/game/avatar.ts';
import { deportHome } from '#lib/game/engine.ts';
import { and, desc, eq, gt, lt as earlierThan, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { actWithGo, computeScore, cryptoRng, energyCap, fixturesFor, fmtMoney, fromNaira, isMinor, netWorthNaira, newPlayer, pickStart, tick, toNaira, tripNeeded, type Ctx } from '#lib/game/engine.ts';
import { ABROAD, LOAN, MIN, STARTS, TIME, WEEK_MS } from '#lib/game/config.ts';
import { deriveStamps, isPlace, needsAt, placeName, settleAt } from '#lib/game/location.ts';
import type { ActResult, GoMode, PlaceId, TripResult } from '#lib/sim/contract.ts';
import { fxRate, lagosDate, lagosWeek } from '#lib/game/money.ts';
import { MONEY_RULES } from '#lib/game/moneyRules.ts';
import { PLACES } from '#lib/game/places.ts';
import { GameError, isNgCity, type Action, type Dest, type LogLine, type NgCity, type OriginId, type PlayerState, type StartKey } from '#lib/game/types.ts';
import { housingKey, legacyView, migrateHome, rankOf, syncHome } from '#lib/game/room.ts';
import { derivedHomes, noticeAt, propertyDefaults, syncTenure, unusedWeeks } from '#lib/game/houses.ts';
import { itemOf, RESALE as PIECE_RESALE } from '#lib/game/home.ts';
import { housesLines, letUnits, propsSig, syncProperties, type Tx } from './houses.server.ts';
import { bump, noteActive } from './db/metrics.ts';
import { payMult, shiftTasksOn } from './gameSwitches.ts';
import { stripTaskSecrets, taskOp } from './tasks/act.ts';
import { ledgerFork, ledgerMark, ledgerOpen, ledgerParts, ledgerTake, type LedgerEntry } from '#lib/game/ledger.ts';
import { fundsGift, fundsSent } from '#lib/game/funds.ts';
import { untapedRows, writeLedger } from './ledger.ts';
import type { PrefsAction, TaskAction, TaskReply } from '#lib/game/tasks.ts';
import * as env from '$app/env/private';
import { dev } from '$app/env';

const timeScale = Math.max(1, Number(env.TIME_SCALE ?? 1) || 1);

/** Game week in Lagos time (Saturday 00:00 Lagos): it lives in money.ts now; re-exported for social.ts and the routes. */
export { lagosWeek };

/**
 * Only email-verified accounts rank on the boards and take part in elections.
 * Skipped in dev, where nobody verifies.
 */
export const VERIFIED_ONLY = !dev;
export function isVerified(userId: number): boolean {
	if (!VERIFIED_ONLY) return true;
	return db.select({ v: schema.users.verified }).from(schema.users).where(eq(schema.users.id, userId)).get()?.v === 1;
}

let policyCache: { at: number; key: string | null } = { at: 0, key: null };
function policyKey(): string | null {
	const now = Date.now();
	if (now - policyCache.at > 30_000) {
		const week = lagosWeek(now);
		const row = db.select({ policy: schema.govPolicies.policy }).from(schema.govPolicies).where(eq(schema.govPolicies.week, week)).get();
		policyCache = { at: now, key: row?.policy ?? null };
	}
	return policyCache.key;
}
/** crypto-strength rolls: casino, events, visas and party picks pay out money (R1-110) */
export const ctxNow = (): Ctx => {
	const now = Date.now();
	// a timed pay event (/admin/controls) puts its multiplier here and nowhere else; with none on, the ctx is exactly what it was
	const mult = payMult(now);
	return { now, rng: cryptoRng, timeScale, betSalt: env.BET_SALT, policy: policyKey(), ...(mult ? { payMult: mult } : {}) };
};

/** Fills in fields added after a player was created. True if the home or tenure was migrated or re-synced (worth saving). */
function withDefaults(s: PlayerState): boolean {
	s.hygiene ??= 70;
	s.skills ??= {};
	s.car ??= null;
	s.businesses ??= [];
	s.land ??= 0;
	s.landSince ??= s.land > 0 ? s.createdAt : null;
	s.dailyStreak ??= 0;
	s.lastDailyDay ??= 0;
	s.bets ??= [];
	s.partner ??= null;
	s.governorWeeks ??= 0;
	s.passport ??= 'none';
	s.passportReadyAt ??= null;
	s.bans ??= {};
	s.detainedUntil ??= null;
	s.tainted ??= false;
	s.homes ??= {};
	s.homeCity ??= isNgCity(s.city) ? s.city : 'lagos';
	s.origin ??= 'NG';
	s.jet ??= null;
	s.furniture ??= [];
	// Japa Houses (PROPERTY-SPEC §1.6): rented homes become leases once (deterministic, no money moves), then the
	// dev-set safety net keeps housing, leases and houses agreeing (T1, T2, T5); both before the rooms are synced
	const at = s.lastTickAt ?? s.createdAt ?? 0;
	const tenureChanged = propertyDefaults(s);
	const tenureSynced = syncTenure(s, at);
	const homeChanged = homeDefaults(s) || tenureChanged || tenureSynced;
	s.avatar = normalizeLook(s.avatar as Partial<Look> | undefined);
	s.wardrobe ??= [];
	s.shift ??= null;
	s.dream ??= null;
	s.traits ??= [];
	s.weekEarned ??= 0;
	s.taxPaid ??= 0;
	s.insuranceUntil ??= null;
	s.uni ??= null;
	s.record ??= 0;
	s.recordAbroad ??= 0;
	// the shared justice path (justice.ts): new fields on older saves
	s.justice ??= null;
	s.warrant ??= false;
	s.huntDay ??= 0;
	s.loan ??= null;
	s.letters ??= [];
	s.refusalsTotal ??= 0;
	s.japaSpent ??= 0;
	s.lastCrime ??= null;
	// a save from before the gift lock (moneyRules.ts): the start's gift; the next save shrinks it to the net worth
	if (typeof s.giftLock !== 'number' || !Number.isFinite(s.giftLock)) s.giftLock = startGift(s);
	// Japa Sim (SIM-SPEC §1.1, §5.3): where you are (a running shift puts you at work), and your passport stamps
	// CITY-ALIVE §5.1: an active lot stays; a lot a registry rebuild retired sends you home, and the next tick says so
	settleAt(s);
	s.atSince ??= s.lastTickAt ?? s.createdAt ?? 0;
	s.travelPref ??= null;
	if (!Array.isArray(s.placePins)) s.placePins = [];
	if (!s.placeVisits || typeof s.placeVisits !== 'object' || Array.isArray(s.placeVisits)) s.placeVisits = {};
	s.travelKm ??= 0;
	s.faresNaira ??= 0;
	if (!Array.isArray(s.stamps) || !s.stamps.length) s.stamps = deriveStamps(s);
	return homeChanged;
}

/**
 * Japa Home (HOME-SPEC §2.1): a save from before rooms is migrated here, before anything could default `pieces`
 * (a `pieces ??= []` would stop the migration from ever running). The migration is deterministic and uses
 * lastTickAt, so a read that is never saved (publicPlayer) gets the same ids the next save writes.
 * A save with the home fields nulled (dev-set pieces=json:null, the spec's migration test) migrates like one without them.
 * syncHome then makes rooms[p.city] match p.city and p.housing when something changed them without the
 * lifecycle hooks (dev-set, older code paths); it is a no-op when the room already matches.
 * Returns true when either changed the home, so rowToState can save it once.
 */
function homeDefaults(s: PlayerState): boolean {
	const raw = s as unknown as Partial<Record<'pieces' | 'rooms' | 'nextPieceId', unknown>>;
	if (!Array.isArray(raw.pieces)) {
		delete raw.pieces;
		delete raw.rooms;
		delete raw.nextPieceId;
	} else {
		if (!raw.rooms || typeof raw.rooms !== 'object' || Array.isArray(raw.rooms)) raw.rooms = {};
		if (typeof raw.nextPieceId !== 'number' || !Number.isSafeInteger(raw.nextPieceId) || raw.nextPieceId < 1)
			raw.nextPieceId = s.pieces.reduce((m, c) => Math.max(m, Number.isSafeInteger(c?.id) ? c.id : 0), 0) + 1;
	}
	const fresh = s.pieces === undefined;
	const at = s.lastTickAt ?? s.createdAt ?? 0;
	migrateHome(s, at);
	return syncHome(s, at) || fresh;
}

type Row = typeof schema.players.$inferSelect;

export function rowToState(row: Row): PlayerState {
	const s = JSON.parse(row.state) as PlayerState;
	s.id = row.id;
	s.userId = row.userId;
	if (withDefaults(s)) saveMigratedHome(row, s);
	// the bank statement (ledger.ts): every money change from here to persist() becomes a row
	ledgerOpen(s);
	return s;
}
/**
 * A save from before rooms is migrated by whichever read meets it first, and that read now saves it (security
 * review: a public profile read migrated and auto-placed it in memory on every request, 6-50 ms each, and never
 * saved). Only the state JSON and the Rooms board columns change; no tick runs, so nothing else moves. The
 * compare-and-swap on the stored JSON means it never overwrites a newer save; inside withPlayer's transaction
 * it is part of that transaction (same connection) and rolls back with it.
 */
function saveMigratedHome(row: Row, s: PlayerState) {
	if (typeof row.id !== 'number' || typeof row.state !== 'string') return;
	try {
		db.update(schema.players)
			.set({ state: JSON.stringify(s), roomStyle: Math.max(0, Math.min(100, Math.round(s.rooms?.[s.city]?.style ?? 0))), roomRank: rankOf(s.city, housingKey(s.city, s.housing)) })
			.where(and(eq(schema.players.id, row.id), eq(schema.players.state, row.state)))
			.run();
	} catch {
		// a busy or read-only database: the next read migrates it again (same result, it is deterministic)
	}
}

/** Plan fields the embassy keeps to itself until the decision (BLUEPRINT-GAPS §2), plus those later items add. */
const PLAN_SECRETS = ['visaOutcome', 'visaRoll', 'fakeOffer', 'pofFlagged', 'ghostSponsor'] as const;
/**
 * The player as a browser may see it: a copy with the pre-rolled outcome and the hidden hustle results
 * removed (the keys deleted, not set to undefined, so not even their names reach __data.json), and
 * `secret:` cooldowns dropped. Letters are safe: the engine only pushes them once revealed.
 */
export function toClientState(p: PlayerState): PlayerState {
	const c = structuredClone(p);
	if (c.plan) {
		const plan = c.plan as unknown as Record<string, unknown>;
		for (const k of PLAN_SECRETS) delete plan[k];
		const iv = plan.interview as Record<string, unknown> | null | undefined;
		if (iv && typeof iv === 'object') delete iv.overstay;
	}
	for (const k of Object.keys(c.cooldowns ?? {})) if (k.startsWith('secret:')) delete c.cooldowns[k];
	// WORK-SPEC §6.4: an open task's card id, version, view hash and frozen regular, and taskSeen, never reach the browser
	stripTaskSecrets(c);
	// Japa Home: pieces, rooms and nextPieceId stay. They are the player's own things (what they paid, what is boxed,
	// when the fuel runs out) and hold nothing pre-rolled; other players only ever get room.ts roomView (no money, no boxes).
	return c;
}

function denorm(p: PlayerState, now: number) {
	// v1 furniture is derived from the pieces in this city on every save (HOME-SPEC §2.1)
	p.furniture = legacyView(p);
	// the deprecated `homes` is derived for one release: the lease key or house shell per Nigerian city (PROPERTY-SPEC §1.6)
	p.homes = derivedHomes(p);
	const cap = energyCap(p);
	const energyFullAt = p.energy >= cap ? null : now + ((cap - p.energy) / TIME.energyPerMin) * MIN;
	const candidates = [p.plan?.visaReadyAt ?? null, p.plan?.nextDrawAt ?? null, p.shift?.endsAt ?? null, p.passportReadyAt ?? null, ...(p.props ?? []).map((x) => x.titleReadyAt ?? null)].filter((x): x is number => x !== null);
	const decisionAt = candidates.length ? Math.min(...candidates) : null;
	return {
		state: JSON.stringify(p),
		phase: p.phase,
		city: p.city,
		score: p.score,
		sentHomeNaira: p.sentHomeNaira,
		japaAt: p.japaAt,
		finishedAt: p.finishedAt,
		lastTickAt: p.lastTickAt,
		energyFullAt: energyFullAt === null ? null : Math.round(energyFullAt),
		decisionAt,
		// the Rooms board (HOME-SPEC §7): Style of the room you live in, and its rank in this city's housing list
		roomStyle: Math.max(0, Math.min(100, Math.round(p.rooms?.[p.city]?.style ?? 0))),
		roomRank: rankOf(p.city, housingKey(p.city, p.housing)),
		// Japa Houses (PROPERTY-SPEC §1.5): the Rich List's count, the properties-row signature, the quit-notice push. "Hide my
		// houses" hides the count too: the boards are public (exploits review, finding 7); the landing total reads the rows
		houses: p.hideHouses ? 0 : (p.props ?? []).length,
		unitsLet: p.hideHouses ? 0 : (p.props ?? []).reduce((a, x) => a + letUnits(x), 0),
		propsSig: propsSig(p),
		noticeAt: noticeAt(p, timeScale),
		// Japa Sim (SIM-SPEC §8.1): who is where (people here, place counts) and the chat gate's stamps
		at: p.at ?? 'home',
		stamps: (p.stamps ?? []).join(',')
	};
}

/**
 * The one save path (PROPERTY-SPEC §1.5) for withPlayer, transfer and reportPlayer: writes denorm(p), carries the push
 * flags forward while their times stand (a new time re-arms its push), and rewrites the player's properties rows when
 * what they show changed. Runs inside the caller's transaction.
 */
export function persist(tx: Tx, p: PlayerState, row: Row, now: number) {
	// the ledger first (it also brings the proof-of-funds statement up to date, which the state JSON carries): the marked
	// rows plus one 'other' row for anything no mark labelled, so nothing changes money without a row
	writeLedger(p.id, now, ledgerTake(p, now) ?? untapedRows(row.state, p, now));
	const d = denorm(p, now);
	tx.update(schema.players)
		.set({
			...d,
			energyNotified: d.energyFullAt === row.energyFullAt ? row.energyNotified : 0,
			decisionNotified: d.decisionAt === row.decisionAt ? row.decisionNotified : 0,
			noticeNotified: d.noticeAt === row.noticeAt ? row.noticeNotified : 0
		})
		.where(eq(schema.players.id, row.id))
		.run();
	if (d.propsSig !== row.propsSig) syncProperties(tx, p, now);
}
/** counts the metric keys the engine pushed (`prop:evicted`), once the transaction has committed */
function flushBumps(ctx: Ctx) {
	for (const k of ctx.bumps ?? []) bump(k, ctx.now);
	if (ctx.bumps) ctx.bumps.length = 0;
}

// ---------- the gift lock and the send gate (moneyRules.ts; security review ECON-1, AUTHZ-2, ECON-4, ECON-7) ----------

/** a life's starting cash in naira minor (the Hustler's LAPO loan included): what a save from before the lock gets */
function startGift(s: Pick<PlayerState, 'start'>): number {
	const st = Object.hasOwn(STARTS, s.start) ? STARTS[s.start] : undefined;
	return st ? st.cash + (s.start === 'hustler' ? LOAN.cash : 0) : 0;
}
const liquidNaira = (p: PlayerState, now: number) => toNaira(p.cash + p.savings, p.currency, now);
/** money that came in as a gift (naira minor) joins the lock */
function lockGift(p: PlayerState, naira: number) {
	if (naira > 0 && Number.isFinite(naira)) p.giftLock = Math.round((p.giftLock ?? startGift(p)) + naira);
}
/**
 * What would come back as cash today and is not in netWorthNaira, in naira minor: furniture you paid for at its resale
 * (homeSell, japaSale) and rent paid ahead at the most endLease (or a move) can refund: caution plus unexpired weeks,
 * never more than was paid. Counted with the net worth for the gift lock: buying furniture or a lease with gift money
 * and selling it back (or leaving at once) used to free the gift as sendable money (ECON-1 / AUTHZ-2 gift-lock leak).
 * An upper bound: the landlord's rolls can only refund less.
 */
export function refundableNaira(p: PlayerState, now: number): number {
	let v = 0;
	for (const x of p.pieces ?? []) {
		if (!(x.paid > 0)) continue;
		const it = itemOf(x.key);
		if (it) v += toNaira(Math.round(x.paid * (PIECE_RESALE[it.tier] ?? 0)), x.cur, now);
	}
	for (const lease of Object.values(p.leases ?? {})) {
		if (!lease) continue;
		const back = Math.min(Math.max(0, lease.paid), Math.max(0, lease.caution) + unusedWeeks(lease, p.rentDueAt) * lease.rent);
		if (back > 0) v += toNaira(back, lease.cur, now);
	}
	return v;
}
/** what the gift lock is measured against: net worth plus what could be refunded */
const lockWorth = (p: PlayerState, now: number) => netWorthNaira(p, now) + refundableNaira(p, now);
/** the lock never exceeds what you are worth (refunds included): spending the gift (or losing it) uses it up. Runs before every save. */
function clampGift(p: PlayerState, now: number) {
	const worth = Math.max(0, Math.round(lockWorth(p, now)));
	p.giftLock = Math.max(0, Math.min(p.giftLock ?? startGift(p), worth));
}
/** what you may send to other players, in your currency's minor units: your cash, but not the gifted part of your worth */
export function sendable(p: PlayerState, now: number): number {
	const free = lockWorth(p, now) - (p.giftLock ?? startGift(p));
	return Math.max(0, Math.min(p.cash, fromNaira(Math.max(0, free), p.currency, now)));
}

/** The tick's own gifts: Daddy's allowance (a Saturday it crossed) and football winnings it paid. Wraps tick(). */
function tickWithGifts(p: PlayerState, ctx: Ctx): LogLine[] {
	const allowance = Object.hasOwn(STARTS, p.start) ? STARTS[p.start].allowance : 0;
	const paysAllowance = allowance > 0 && p.phase === 'ng' && !p.cooldowns?.allowanceCut;
	const due0 = p.rentDueAt;
	const bets = [...(p.bets ?? [])];
	ctx.gifted = 0;
	const logs = tick(p, ctx);
	// what the engine paid as a gift inside the tick (Wave 0.5: an IJGB day fills a Blessing card slot), naira minor
	let gift = ctx.gifted ?? 0;
	ctx.gifted = 0;
	if (paysAllowance && p.rentDueAt > due0) gift += allowance * Math.round((p.rentDueAt - due0) / WEEK_MS);
	if (ctx.betSalt && bets.length) {
		const still = new Set(p.bets ?? []);
		for (const b of bets) {
			if (still.has(b)) continue;
			const fx = fixturesFor(b.day, ctx.betSalt)[b.fixture];
			if (fx && fx.result === b.pick) gift += toNaira(Math.round(b.stake * b.odds), b.currency ?? 'NGN', ctx.now);
		}
	}
	lockGift(p, gift);
	return logs;
}

let giftDepth = 0;
/**
 * Runs `fn` with every cash gain inside it locked as a gift: the governor's and the cabinet's stipends (the /play layout)
 * and party picks (?/social attend). Everything here is synchronous (better-sqlite3), so a module counter is safe.
 */
export function asGift<T>(fn: () => T): T {
	giftDepth++;
	try {
		return fn();
	} finally {
		giftDepth--;
	}
}

/** transfers are kept this long (real time): far past the daily cap window and the new-life quiet period that read them */
const TRANSFER_KEEP_MS = 30 * 86_400_000;
/** what this life sent to other players in the rolling cap window, naira minor: transfers and the party pot it sprayed */
export function sentRecentlyNaira(playerId: number, now: number, windowMs: number): number {
	const since = now - windowMs;
	const rows = db.select({ amount: schema.transfers.amount, currency: schema.transfers.currency }).from(schema.transfers).where(and(eq(schema.transfers.fromPlayerId, playerId), gt(schema.transfers.at, since))).all();
	let total = 0;
	for (const r of rows) total += toNaira(r.amount, r.currency as PlayerState['currency'], now);
	total += db.select({ n: sql<number>`coalesce(sum(${schema.parties.sprayed}), 0)` }).from(schema.parties).where(and(eq(schema.parties.hostId, playerId), gt(schema.parties.createdAt, since))).get()?.n ?? 0;
	return total;
}

/** when this life last gave money to another player (a transfer, or a party it sprayed), or null */
export function lastGaveAt(playerId: number): number | null {
	const t = db.select({ at: sql<number | null>`max(${schema.transfers.at})` }).from(schema.transfers).where(eq(schema.transfers.fromPlayerId, playerId)).get()?.at ?? null;
	const p = db.select({ at: sql<number | null>`max(${schema.parties.createdAt})` }).from(schema.parties).where(and(eq(schema.parties.hostId, playerId), gt(schema.parties.sprayed, 0))).get()?.at ?? null;
	return t === null ? p : p === null ? t : Math.max(t, p);
}

/**
 * Why this player cannot give `amount` (their currency's minor units) to another player right now, or null.
 * The one gate for ?/send, money asks answered (transfer) and the party pot (?/social party and spray).
 */
function giveProblem(p: PlayerState, now: number, amount: number, timeScale: number, verb: 'send' | 'spray' = 'send'): string | null {
	if (p.phase === 'done') return 'Your run is finished. Its money stays with this life.';
	// Wave 0.3 (owner default): under-18s do not send money to other players
	if (isMinor(p, now)) return `Sending money to other players opens at 18. Everything else in Japa is yours.`;
	const u = db.select({ verified: schema.users.verified, createdAt: schema.users.createdAt }).from(schema.users).where(eq(schema.users.id, p.userId)).get();
	if (!u) return 'No player.';
	if (VERIFIED_ONLY && u.verified !== 1) return `Verify your email first: only verified accounts can ${verb} money to other players. The link is in your inbox, or resend it from your profile.`;
	const ready = u.createdAt + MONEY_RULES.minAccountAgeMs / timeScale;
	if (now < ready) return `New accounts cannot ${verb} money to other players yet. You can from ${lagosDate(ready)}, Lagos time.`;
	const owed = (p.props ?? []).reduce((a, x) => a + (x.owedTenants ?? 0), 0);
	if (owed > 0) return `You still owe your old tenants ${fmtMoney(owed, 'NGN')} of advance. Pay them first (Houses, or it comes out of your cash on Saturday).`;
	const free = sendable(p, now);
	const gifts = `Your starting cash, Uncle's support, daily blessings, found money, winnings, stipends and party money stay with you; what you earn on top of them you can ${verb}.`;
	if (amount > free) return free > 0 ? `Only ${fmtMoney(free, p.currency)} of your money is yours to ${verb}. ${gifts}` : `None of your money is yours to ${verb} yet. ${gifts}`;
	const left = MONEY_RULES.dailyCapNaira * 100 - sentRecentlyNaira(p.id, now, MONEY_RULES.capWindowMs / timeScale);
	if (toNaira(amount, p.currency, now) > left) {
		const cap = fmtMoney(fromNaira(MONEY_RULES.dailyCapNaira * 100, p.currency, now), p.currency);
		return left > 0
			? `You can ${verb} ${fmtMoney(fromNaira(left, p.currency, now), p.currency)} more today. The bank lets ${cap} a day leave an account.`
			: `${cap} has left your account today, the most the bank allows in a day. Try again tomorrow.`;
	}
	return null;
}
/** ?/social party and spray: the pot is money other players pick up, so it passes the same gate as a transfer (naira minor) */
export function assertCanGive(userId: number, nairaMinor: number) {
	if (!Number.isFinite(nairaMinor) || nairaMinor <= 0) return;
	const row = db.select().from(schema.players).where(eq(schema.players.userId, userId)).get();
	if (!row) throw new GameError('No player.');
	const p = rowToState(row);
	const now = Date.now();
	const why = giveProblem(p, now, fromNaira(nairaMinor, p.currency, now), timeScale, 'spray');
	if (why) throw new GameError(why);
}

/** naira per unit of `cur` for a P2P transfer: the worse side of the last week's path (ECON-7), never better than today */
function p2pRate(cur: PlayerState['currency'], now: number, side: 'low' | 'high'): number {
	let r = fxRate(cur, now);
	if (cur === 'NGN') return r;
	for (let t = now - MONEY_RULES.fxWindowMs; t < now; t += MONEY_RULES.fxSampleMs) {
		const x = fxRate(cur, t);
		r = side === 'low' ? Math.min(r, x) : Math.max(r, x);
	}
	return r;
}
/** a P2P conversion: the sender's money buys the fewest naira of the week, and those naira the fewest units of `to` */
function p2pConvert(minor: number, from: PlayerState['currency'], to: PlayerState['currency'], now: number): number {
	if (from === to) return minor;
	return Math.floor((minor * p2pRate(from, now, 'low')) / p2pRate(to, now, 'high'));
}

// ---------- the feed: every insert prunes its recipient (security review GROW-4) ----------
const FEED_KEEP = 100;
let feedSweptAt = 0;
/** keeps the newest FEED_KEEP lines of every player that has piled up more (any writer: social, chat, transfers) */
export function sweepFeeds() {
	feedSweptAt = Date.now();
	try {
		db.run(sql`DELETE FROM feed WHERE id IN (SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY player_id ORDER BY id DESC) AS rn FROM feed WHERE player_id IN (SELECT player_id FROM feed GROUP BY player_id HAVING count(*) > ${FEED_KEEP + 50})) WHERE rn > ${FEED_KEEP})`);
	} catch {
		// a busy database: the next hour tries again
	}
}
/**
 * The one way to write feed lines, for the acting player or anyone else: inserts, then (1 in 20) trims that recipient to the
 * newest FEED_KEEP; once an hour a sweep (after this request) trims every feed, whoever wrote to it.
 */
export function insertFeed(w: Tx, playerId: number, logs: LogLine[], at: number) {
	if (!logs.length) return;
	w.insert(schema.feed)
		.values(logs.map((l, i) => ({ playerId, at: at + i, kind: l.kind, text: l.text })))
		.run();
	if (Math.random() < 0.05) w.run(sql`DELETE FROM feed WHERE player_id = ${playerId} AND id NOT IN (SELECT id FROM feed WHERE player_id = ${playerId} ORDER BY id DESC LIMIT ${FEED_KEEP})`);
	if (Date.now() - feedSweptAt > 3_600_000) {
		feedSweptAt = Date.now();
		setTimeout(sweepFeeds, 0);
	}
}

export function createPlayer(userId: number, handle: string, city: NgCity = 'lagos', dream: Dest | 'stay' | null = null, traits: string[] = [], look: Partial<Look> | null = null, keepStart: StartKey | null = null, carry: Record<string, number> | null = null, origin: OriginId = 'NG'): PlayerState {
	const now = Date.now();
	const start = keepStart ?? pickStart(cryptoRng);
	const state = newPlayer(userId, handle, start, now, city, dream, traits, look, origin);
	const base = { id: 0, ...state } as PlayerState;
	// the starting cash is a gift: it spends, it does not send (moneyRules.ts)
	base.giftLock = toNaira(base.cash + base.savings, base.currency, now);
	// a new life keeps what is the player's, not the life's: this week's stipend claims (security review ECON-1)
	if (carry) base.cooldowns = { ...base.cooldowns, ...carry };
	base.score = computeScore(base, now);
	const d = denorm(base, now);
	const res = db
		.insert(schema.players)
		.values({ userId, handle, createdAt: now, energyNotified: 0, decisionNotified: 0, ...d })
		.returning({ id: schema.players.id })
		.get();
	base.id = res.id;
	// state JSON must carry the id too
	db.update(schema.players).set({ state: JSON.stringify(base) }).where(eq(schema.players.id, res.id)).run();
	// the bank statement opens with the starting money (and the Hustler's LAPO loan as its own row)
	const loan = start === 'hustler' ? Math.min(LOAN.cash, base.cash) : 0;
	const open: LedgerEntry[] = [];
	if (base.cash - loan > 0) open.push({ gameAt: now, kind: 'start', label: 'Starting money', who: null, cur: base.currency, dCash: base.cash - loan, dSavings: 0, cash: base.cash - loan, savings: 0 });
	if (loan > 0) open.push({ gameAt: now, kind: 'loan', label: 'LAPO microfinance loan', who: null, cur: base.currency, dCash: loan, dSavings: 0, cash: base.cash, savings: 0 });
	writeLedger(res.id, now, open);
	return base;
}

export function addFeed(playerId: number, logs: LogLine[], at: number) {
	insertFeed(db, playerId, logs, at);
}

/**
 * Loads the player, applies elapsed time, runs `fn`, saves. All in one transaction.
 * A GameError inside `fn` refuses the action but keeps the tick (security review ECON-2): the state as it was after the
 * tick is saved with the tick's feed lines, the transaction commits, and the error is rethrown after it. Otherwise a
 * refused action threw away the tick's crypto rolls (a visa pool draw, a random event) and the next request rolled again,
 * so a script could retry until the roll was good. `opts.gift`: the cash `fn` brings in is a gift (moneyRules.ts).
 * Inside an outer transaction a refusal still rolls the outer one back: callers that nest (?/social) commit the tick first.
 */
export function withPlayer<T>(userId: number, fn: (p: PlayerState, ctx: Ctx) => T, opts: { gift?: boolean } = {}): { p: PlayerState; result: T; logs: LogLine[] } {
	const ctx: Ctx = { ...ctxNow(), bumps: [] };
	const out = db.transaction((tx) => {
		const row = tx.select().from(schema.players).where(eq(schema.players.userId, userId)).get();
		if (!row) throw new GameError('No player.');
		const p = rowToState(row);
		ctx.placeIds = PLACES[p.city].map((x) => x.id);
		const logs = tickWithGifts(p, ctx);
		const tickBumps = ctx.bumps?.length ?? 0;
		const ticked = structuredClone(p);
		// a refusal saves `ticked`: it carries the tick's ledger rows, not the action's
		ledgerFork(p, ticked);
		const liquid0 = liquidNaira(p, ctx.now);
		let result: T;
		try {
			// a savepoint: a refusal undoes whatever `fn` wrote, and only that
			result = tx.transaction(() => fn(p, ctx));
		} catch (e) {
			if (!(e instanceof GameError)) throw e;
			if (ctx.bumps) ctx.bumps.length = tickBumps;
			ctx.gifted = 0;
			clampGift(ticked, ctx.now);
			persist(tx, ticked, row, ctx.now);
			insertFeed(tx, row.id, logs, ctx.now);
			return { refused: e };
		}
		// a gift action locks every cash gain it made; any other action locks what the engine said it paid as a gift
		// (ctx.gifted: Wave 0.5, the Blessing card slot that the flight day fills inside `fly` and `ijgb`)
		if (opts.gift || giftDepth > 0) lockGift(p, liquidNaira(p, ctx.now) - liquid0);
		else lockGift(p, ctx.gifted ?? 0);
		ctx.gifted = 0;
		clampGift(p, ctx.now);
		persist(tx, p, row, ctx.now);
		insertFeed(tx, row.id, logs, ctx.now);
		return { p, result, logs };
	});
	// after the commit: a rolled-back action counts nothing (PROPERTY-SPEC §1.5); a refused one counts its tick's keys only
	flushBumps(ctx);
	if ('refused' in out) throw out.refused;
	return out;
}

/**
 * A page load (the /play layout, /api/phone, a profile) within LOAD_FRESH_MS ÷ TIME_SCALE of the last tick shows the saved
 * state: no tick, no write (security review DOS-2: every navigation and every __data.json used to take a write
 * transaction). Actions always tick (runAction, withPlayer); the browser counts energy and timers on from lastTickAt.
 */
const LOAD_FRESH_MS = 3_000;
/**
 * True if something in the state comes due in (from, to]: the moments the browser waits for and then reloads (the /play
 * layout's and the Houses page's dueTimes). A load right after one of them always ticks, however recent the last tick.
 */
function dueBetween(s: PlayerState, from: number, to: number): boolean {
	const ts: (number | null | undefined)[] = [s.shift?.endsAt, s.passportReadyAt, s.plan?.visaReadyAt, s.plan?.nextDrawAt, s.detainedUntil, s.vacationUntil, s.rentDueAt, s.held?.until, s.justice?.courtAt, s.justice?.jailUntil];
	for (const l of Object.values(s.leases ?? {})) ts.push(l?.notice?.until);
	for (const x of s.props ?? []) {
		ts.push(x.titleReadyAt, x.listing?.nextAt);
		for (const a of x.applicants ?? []) ts.push(a.expires);
		for (const u of x.units ?? []) ts.push(u?.tenant?.notice?.until);
	}
	return ts.some((t) => typeof t === 'number' && t > from && t <= to);
}
/** Load with tick applied and saved (or the saved state, when it was ticked a moment ago and nothing has come due since). */
export function loadPlayer(userId: number): PlayerState | null {
	const row = db.select().from(schema.players).where(eq(schema.players.userId, userId)).get();
	if (!row) return null;
	const now = Date.now();
	// Wave 0.1: a page load is activity (metrics.ts coalesces repeats within a minute; never throws)
	noteActive(userId, false, now);
	if (now >= row.lastTickAt && now - row.lastTickAt < LOAD_FRESH_MS / timeScale) {
		const s = rowToState(row);
		if (!dueBetween(s, row.lastTickAt, now)) return s;
	}
	return withPlayer(userId, () => null).p;
}
/** Ticks and saves now, whatever the last tick: ?/social does this first, so a refusal in its nested transactions cannot undo a tick's rolls (ECON-2). */
export function commitTick(userId: number): PlayerState | null {
	const row = db.select({ id: schema.players.id }).from(schema.players).where(eq(schema.players.userId, userId)).get();
	if (!row) return null;
	noteActive(userId, false);
	return withPlayer(userId, () => null).p;
}

/** a tab that thinks you are somewhere else (SIM-SPEC §1.10 "Two tabs"): ?/act answers 409 { error, t, at } */
export class StaleAtError extends GameError {
	readonly at: PlaceId;
	constructor(message: string, at: PlaceId) {
		super(message);
		this.name = 'StaleAtError';
		this.at = at;
	}
}

/**
 * Runs one action in one transaction (SIM-SPEC §1.6 go-and-do). With `go` ('auto' or a mode) a place action you are not
 * there for travels first (engine actWithGo); a refusal anywhere rolls both back. `opts.at` is where the browser thinks
 * you are: a place action from a stale tab (no go, and the server has you elsewhere) is a StaleAtError.
 * Returns the trip, where the action ran (null: a phone action) and what ran, for the interior to animate.
 */
export function runAction(userId: number, action: Action, go?: GoMode, opts: { at?: string; to?: string } = {}): { p: PlayerState; logs: LogLine[]; trip?: TripResult; at: PlaceId | null; did: { type: string; params: Record<string, string | number> } } {
	const r = withPlayer(userId, (p, ctx) => {
		if (!go && opts.at && opts.at !== p.at && action.type !== 'go' && tripNeeded(p, action, ctx)) throw new StaleAtError(`You are at ${placeName(p.city, p.at)} now.`, p.at);
		const before = p.at;
		const placeBound = action.type === 'go' || !!needsAt(p, action, ctx.now);
		// CITY-ALIVE §5.4: go-and-do to the place the player opened (a lot or a venue of this city), else the nearest
		const to = opts.to && isPlace(p.city, opts.to) ? opts.to : undefined;
		const out = actWithGo(p, action, ctx, go, to);
		const at = placeBound ? (out.trip?.to ?? before) : null;
		if (at) {
			p.placeVisits ??= {};
			p.placeVisits[at] = Math.min(1_000_000, (p.placeVisits[at] ?? 0) + 1);
		}
		return { logs: out.logs, trip: out.trip, at };
	}, { gift: MONEY_RULES.giftActions.includes(action.type) });
	// action logs are returned by fn; write them in a follow-up insert (same connection, immediate)
	addFeed(r.p.id, r.result.logs, Date.now());
	// Wave 0.1: an action ran (only on success: a refusal threw above)
	noteActive(userId, true);
	return { p: r.p, logs: [...r.logs, ...r.result.logs], ...(r.result.trip ? { trip: r.result.trip } : {}), at: r.result.at, did: didOf(action) };
}
/** the action as plain params for the interior (no nested objects: homeEdit ops and avatar looks are left out) */
function didOf(a: Action): { type: string; params: Record<string, string | number> } {
	const params: Record<string, string | number> = {};
	for (const [k, v] of Object.entries(a)) if (k !== 'type' && (typeof v === 'string' || typeof v === 'number')) params[k] = v;
	return { type: a.type, params };
}
/**
 * A task op (WORK-SPEC §6.5): ticks first like every action (withPlayer), then tasks/act.ts. Never through actWithGo: a
 * task is done where you stand. Writes no feed line; counts as activity. A refusal throws GameError (rolled back); a stale
 * or expired close returns normally so it persists.
 */
export function runTask(userId: number, a: TaskAction | PrefsAction): { p: PlayerState; logs: LogLine[]; reply: TaskReply } {
	// the owner's shift-tasks switch (/admin/controls): no offer or answer while it is off (a pass and the player's own Tasks setting still work)
	if (!shiftTasksOn() && a.type === 'task' && a.op !== 'pass') throw new GameError('Shift tasks are paused for now. Your shift still pays as normal.');
	const r = withPlayer(userId, (p, ctx) => taskOp(p, a, ctx));
	noteActive(userId, true);
	return { p: r.p, logs: r.logs, reply: r.result };
}

/** ?/act's success body (contract ActResult) */
export function actResult(r: ReturnType<typeof runAction>, t = Date.now()): ActResult {
	return { ok: true, logs: r.logs, t, ...(r.trip ? { trip: r.trip } : {}), at: r.at, did: r.did };
}

export function feedFor(playerId: number, limit = 30) {
	return db.select().from(schema.feed).where(eq(schema.feed.playerId, playerId)).orderBy(desc(schema.feed.id)).limit(limit).all();
}

/**
 * Player-to-player transfer, 2 % fee. The sender passes the give gate (moneyRules.ts: verified, account age, not a finished
 * life, no tenant debt, only money they earned, the daily cap); a receiver who blocked the sender takes nothing (AUTHZ-3).
 * Cross-currency at the worse rate of the last week (ECON-7). It is not a remittance: sentHomeNaira and its pressure relief
 * come from sendHome only (ECON-4). A refusal keeps both players' ticks (ECON-2).
 */
export function transfer(fromUserId: number, toHandle: string, amount: number): { logs: LogLine[] } {
	const ctx: Ctx = { ...ctxNow(), bumps: [] };
	const out = db.transaction((tx) => {
		const fromRow = tx.select().from(schema.players).where(eq(schema.players.userId, fromUserId)).get();
		const toRow = tx.select().from(schema.players).where(sql`lower(${schema.players.handle}) = lower(${toHandle})`).get();
		if (!fromRow) throw new GameError('No player.');
		if (!toRow) throw new GameError(`Nobody called @${toHandle} in this world.`);
		if (toRow.id === fromRow.id) throw new GameError('You cannot send money to yourself. Nice try.');
		const from = rowToState(fromRow);
		const to = rowToState(toRow);
		const l1 = tickWithGifts(from, ctx);
		const l2 = tickWithGifts(to, ctx);
		clampGift(from, ctx.now);
		clampGift(to, ctx.now);
		const amt = Math.floor(amount);
		const why = (() => {
			if (to.phase === 'done') return 'That player has finished their run.';
			// Wave 0.3: under-18s neither send nor take player-to-player money
			if (isMinor(to, ctx.now)) return `@${to.handle} cannot take transfers.`;
			if (!(amt > 0)) return 'Enter an amount.';
			// below ₦1,000 (or the same in pounds) the 2 % fee would round to nothing
			const min = Math.max(1, fromNaira(ABROAD.sendMinNaira * 100, from.currency, ctx.now));
			if (amt < min) return `Send at least ${fmtMoney(min, from.currency)}. The bank will not wake up for less.`;
			if (from.cash < amt) return `You only have ${fmtMoney(from.cash, from.currency)} in cash.`;
			const blocked = tx.select({ at: schema.blocks.at }).from(schema.blocks).where(and(eq(schema.blocks.playerId, to.id), eq(schema.blocks.blockedId, from.id))).get();
			if (blocked) return `@${to.handle} is not taking money from you.`;
			return giveProblem(from, ctx.now, amt, ctx.timeScale);
		})();
		if (why) {
			// refused: the ticks stand (ECON-2), nothing else moves
			persist(tx, from, fromRow, ctx.now);
			persist(tx, to, toRow, ctx.now);
			insertFeed(tx, from.id, l1, ctx.now);
			insertFeed(tx, to.id, l2, ctx.now);
			return { refused: new GameError(why) };
		}
		from.cash -= amt;
		const net = amt - Math.ceil(amt * ABROAD.sendFeePct);
		const received = p2pConvert(net, from.currency, to.currency, ctx.now);
		to.cash += received;
		// the statement: what left (and the bank's 2 %), what arrived; money from a player is not pay (funds.ts lump sums).
		// What the sender sends takes their loose money first: a gift sent back, or passed on, leaves their statement
		fundsSent(from, ctx.now, amt);
		ledgerParts(from, ctx.now, [
			{ kind: 'transferOut', label: 'Transfer sent', dc: -net, who: to.handle },
			{ kind: 'fee', label: 'Transfer fee (2 %)', dc: -(amt - net) }
		]);
		fundsGift(to, ctx.now, received, from.handle);
		ledgerParts(to, ctx.now, [{ kind: 'transferIn', label: 'Transfer received', dc: received, who: from.handle }]);
		clampGift(from, ctx.now);
		clampGift(to, ctx.now);
		from.score = computeScore(from, ctx.now);
		to.score = computeScore(to, ctx.now);
		const fx = from.currency !== to.currency ? ` at the bank's worst rate of the last ${Math.round(MONEY_RULES.fxWindowMs / 86_400_000)} days` : '';
		const lf: LogLine = { kind: 'money', text: `Sent ${fmtMoney(amt, from.currency)} to @${to.handle}. They got ${fmtMoney(received, to.currency)} after the 2 % fee${fx}.` };
		const lt: LogLine = { kind: 'money', text: `@${from.handle} sent you ${fmtMoney(received, to.currency)}. Alert don land.` };
		persist(tx, from, fromRow, ctx.now);
		persist(tx, to, toRow, ctx.now);
		tx.insert(schema.transfers).values({ fromPlayerId: from.id, toPlayerId: to.id, amount: amt, currency: from.currency, received, receivedCurrency: to.currency, at: ctx.now }).run();
		// GROW-6: the table only answers "how much left in the last day" and "when did this life last give" (the new-life
		// quiet period): rows older than TRANSFER_KEEP_MS are never read, so they go (both windows are far shorter)
		if (Math.random() < 0.02) tx.delete(schema.transfers).where(earlierThan(schema.transfers.at, ctx.now - TRANSFER_KEEP_MS)).run();
		const fl = [...l1, lf];
		insertFeed(tx, from.id, fl, ctx.now);
		insertFeed(tx, to.id, [...l2, lt], ctx.now);
		return { logs: fl };
	});
	flushBumps(ctx);
	if ('refused' in out) throw out.refused;
	return out;
}

export function leaderboards() {
	const verifiedOnly = VERIFIED_ONLY ? sql`${schema.users.verified} = 1` : undefined;
	const base = () =>
		db
			.select({
				handle: schema.players.handle,
				score: schema.players.score,
				phase: schema.players.phase,
				city: schema.players.city,
				sentHomeNaira: schema.players.sentHomeNaira,
				createdAt: schema.players.createdAt,
				japaAt: schema.players.japaAt,
				verified: schema.users.verified,
				// Japa Houses (PROPERTY-SPEC §3.5): the Rich List row's "Houses: 3"
				houses: schema.players.houses
			})
			.from(schema.players)
			.innerJoin(schema.users, eq(schema.users.id, schema.players.userId));
	const top = base().where(and(verifiedOnly)).orderBy(desc(schema.players.score)).limit(25).all();
	const fastest = base()
		.where(and(verifiedOnly, sql`${schema.players.japaAt} IS NOT NULL`))
		.orderBy(sql`${schema.players.japaAt} - ${schema.players.createdAt}`)
		.limit(25)
		.all();
	const generous = base().where(and(verifiedOnly, sql`${schema.players.sentHomeNaira} > 0`)).orderBy(desc(schema.players.sentHomeNaira)).limit(25).all();
	const looks = looksFor([...top, ...fastest, ...generous].map((r) => r.handle));
	const withLook = <T extends { handle: string }>(rows: T[]) => rows.map((r) => ({ ...r, look: looks[r.handle.toLowerCase()] ?? null }));
	// Japa Houses (PROPERTY-SPEC §6): the Rich List row's "Houses: 3 (Lekki, Yaba, Mushin)", from the visible properties rows
	const lines = housesLines(top.filter((r) => (r.houses ?? 0) > 0).map((r) => r.handle));
	return { top: withLook(top).map((r) => ({ ...r, housesLine: lines[r.handle.toLowerCase()] ?? null })), fastest: withLook(fastest), generous: withLook(generous) };
}

/** where a user's player stands on each board (null: not on it), for the pinned "You" row */
export function myRanks(userId: number) {
	const me = db
		.select({ score: schema.players.score, sentHomeNaira: schema.players.sentHomeNaira, createdAt: schema.players.createdAt, japaAt: schema.players.japaAt, verified: schema.users.verified })
		.from(schema.players)
		.innerJoin(schema.users, eq(schema.users.id, schema.players.userId))
		.where(eq(schema.players.userId, userId))
		.get();
	if (!me) return null;
	const unverified = VERIFIED_ONLY && me.verified !== 1;
	const verifiedOnly = VERIFIED_ONLY ? sql`${schema.users.verified} = 1` : undefined;
	const ahead = (cond: ReturnType<typeof sql>) =>
		(db.select({ n: sql<number>`count(*)` }).from(schema.players).innerJoin(schema.users, eq(schema.users.id, schema.players.userId)).where(and(verifiedOnly, cond)).get()?.n ?? 0) + 1;
	const japaMs = me.japaAt === null ? null : me.japaAt - me.createdAt;
	return {
		unverified,
		top: unverified ? null : { rank: ahead(sql`${schema.players.score} > ${me.score}`), score: me.score },
		fastest: unverified || japaMs === null ? null : { rank: ahead(sql`${schema.players.japaAt} IS NOT NULL AND ${schema.players.japaAt} - ${schema.players.createdAt} < ${japaMs}`), japaMs },
		generous: unverified || me.sentHomeNaira <= 0 ? null : { rank: ahead(sql`${schema.players.sentHomeNaira} > ${me.sentHomeNaira}`), sentHomeNaira: me.sentHomeNaira }
	};
}

export function worldStats() {
	const r = db
		.select({
			players: sql<number>`count(*)`,
			// coalesce: SUM over no rows is NULL, and /advertise printed null.toLocaleString() as a 500 on an empty database
			verified: sql<number>`coalesce(sum(case when ${schema.users.verified} = 1 then 1 else 0 end), 0)`,
			abroad: sql<number>`coalesce(sum(case when ${schema.players.phase} = 'abroad' then 1 else 0 end), 0)`,
			sentHome: sql<number>`coalesce(sum(${schema.players.sentHomeNaira}), 0)`,
			// the same 10-minute window as "players around" in a city
			online: sql<number>`coalesce(sum(case when ${schema.players.lastTickAt} > ${Date.now() - 10 * 60_000} then 1 else 0 end), 0)`
		})
		.from(schema.players)
		.innerJoin(schema.users, eq(schema.users.id, schema.players.userId))
		.get();
	return r ?? { players: 0, verified: 0, abroad: 0, sentHome: 0, online: 0 };
}

/** Public view of a player for profiles and the directory. */
export function publicPlayer(handle: string) {
	const row = db.select().from(schema.players).where(sql`lower(${schema.players.handle}) = lower(${handle})`).get();
	if (!row) return null;
	const p = rowToState(row);
	const u = db.select({ verified: schema.users.verified }).from(schema.users).where(eq(schema.users.id, p.userId)).get();
	return { p, verified: u?.verified === 1 };
}

/**
 * Report a player to immigration. True if they travelled on borrowed proof of funds:
 * 50 % they get deported to Lagos and you get a bounty. False: you pay for wasting police time.
 */
export function reportPlayer(reporterUserId: number, targetHandle: string): { logs: LogLine[] } {
	const ctx: Ctx = { ...ctxNow(), bumps: [] };
	const out = db.transaction((tx) => {
		const meRow = tx.select().from(schema.players).where(eq(schema.players.userId, reporterUserId)).get();
		const themRow = tx.select().from(schema.players).where(sql`lower(${schema.players.handle}) = lower(${targetHandle})`).get();
		if (!meRow || !themRow) throw new GameError('No such player.');
		if (meRow.id === themRow.id) throw new GameError('You cannot report yourself. Therapy is that way.');
		const recent = tx.select({ id: schema.reports.id }).from(schema.reports).where(sql`${schema.reports.reporterId} = ${meRow.id} AND ${schema.reports.targetId} = ${themRow.id} AND ${schema.reports.at} > ${ctx.now - 7 * 86_400_000}`).get();
		if (recent) throw new GameError('You already reported them this week. Immigration has your number.');
		const me = rowToState(meRow);
		const them = rowToState(themRow);
		const l1 = tickWithGifts(me, ctx);
		const l2 = tickWithGifts(them, ctx);
		const myLogs: LogLine[] = [...l1];
		const theirLogs: LogLine[] = [...l2];
		let outcome = 'false';
		if (them.tainted && them.phase === 'abroad' && them.status === 'citizen') {
			// true, but too late: a citizen is not deported over an old bank statement
			outcome = 'investigating';
			theirLogs.push({ kind: 'event', text: 'Someone reported your old bank statement to immigration. You are a citizen now. They filed it under "too late".' });
			myLogs.push({ kind: 'info', text: `@${them.handle} is a citizen now. Immigration filed your report under "too late". No fine, no bounty.` });
		} else if (them.tainted && them.phase === 'abroad') {
			if (ctx.rng() < 0.5) {
				outcome = 'deported';
				deportHome(them, ctx.now, theirLogs, 'Somebody reported your 48-hour bank statement. Immigration looked again. It was not a long look.', ctx.timeScale, ctx);
				const bounty = fromNaira(200_000 * 100, me.currency, ctx.now);
				me.cash += bounty;
				ledgerMark(me, ctx.now, 'bonus', 'Immigration bounty: a true report');
				lockGift(me, toNaira(bounty, me.currency, ctx.now));
				myLogs.push({ kind: 'money', text: `Your report on @${them.handle} was "substantiated". Immigration paid a ${fmtMoney(bounty, me.currency)} bounty. Your village people are proud.` });
			} else {
				outcome = 'investigating';
				theirLogs.push({ kind: 'event', text: 'Immigration asked for your bank statements again. Someone reported you. Nothing came of it. This time.' });
				myLogs.push({ kind: 'info', text: `Report filed on @${them.handle}. "Under investigation." They were not deported. Yet.` });
			}
		} else {
			const fine = fromNaira(50_000 * 100, me.currency, ctx.now);
			me.cash = Math.max(0, me.cash - fine);
			ledgerMark(me, ctx.now, 'fine', 'Fine: a false report');
			me.vibes = Math.max(0, me.vibes - 10);
			myLogs.push({ kind: 'bad', text: `Your report on @${them.handle} was false. Fined ${fmtMoney(fine, me.currency)} for wasting police time. Village people disappointed.` });
			theirLogs.push({ kind: 'info', text: 'Someone reported you to immigration. Your papers are clean. They look foolish.' });
		}
		clampGift(me, ctx.now);
		clampGift(them, ctx.now);
		me.score = computeScore(me, ctx.now);
		them.score = computeScore(them, ctx.now);
		persist(tx, me, meRow, ctx.now);
		persist(tx, them, themRow, ctx.now);
		tx.insert(schema.reports).values({ reporterId: me.id, targetId: them.id, outcome, at: ctx.now }).run();
		insertFeed(tx, me.id, myLogs, ctx.now);
		insertFeed(tx, them.id, theirLogs, ctx.now);
		return { logs: myLogs };
	});
	flushBumps(ctx);
	return out;
}

// ---------- looks for portraits next to names ----------
/** avatar looks for a set of handles, one query */
export function looksFor(handles: string[]): Record<string, Look> {
	const uniq = [...new Set(handles.filter(Boolean).map((h) => h.toLowerCase()))].slice(0, 200);
	if (!uniq.length) return {};
	const rows = db.select({ handle: schema.players.handle, state: schema.players.state }).from(schema.players).where(sql`lower(${schema.players.handle}) IN (${sql.join(uniq.map((h) => sql`${h}`), sql`, `)})`).all();
	const out: Record<string, Look> = {};
	for (const r of rows) {
		try { out[r.handle.toLowerCase()] = normalizeLook((JSON.parse(r.state) as { avatar?: Partial<Look> }).avatar); } catch { /* bad row: no portrait */ }
	}
	return out;
}
