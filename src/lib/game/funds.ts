/**
 * Proof of funds (the bank statement the embassy officer reads). Pure and browser-safe: the engine keeps
 * PlayerState.funds up to date through ledger.ts (every ledgerMark calls fundsNote), applyVisa asks pofCheck, and the
 * visa screen and the Phone's bank show the same pofCheck, so what the player is told is what the officer does.
 *
 * The statement (Funds): the savings balance as steps, oldest first. A step is kept only while it is lower than every
 * later one (a later lower balance makes it irrelevant for "held since"), so a saver who only ever deposits keeps one
 * row per deposit and a withdrawal folds the rows above it away. Each row knows when it ended (the next change), which
 * is all "held at or above X since when?" needs for any X. Rows that ended before the statement window are dropped
 * (the window's opening is kept in `since`).
 *
 * Money from other players (a transfer, a money ask answered, a party pick) is "loose" cash until it is spent or has sat
 * for the window. Cash is your own money first and loose money second: a deposit of your own pay never touches a gift
 * sitting in your cash, and spending takes your own money first. Only the part of a deposit that goes beyond your own
 * cash is made of loose money: that part is a lump sum on the statement, because your pay and your sales do not explain
 * it. A big one inside the window gets the statement flagged (the 48-hour "loan" path). Sending money away takes loose
 * money first (a gift sent back, or passed on, leaves your statement with it, fundsSent). Loose money that is spent on a
 * house, a plot, a car or a lease is parked, not forgotten: what the sale or the refund brings back is loose again
 * (so buying land with a friend's money and selling it does not wash it). Merged entries always take the newer time.
 */
import { DAY, DESTS, ROUTES } from './config';
import { convert, fmtMoney, fromNaira, lagosDate } from './money.ts';
import type { Currency, Dest, Plan, PlayerState, Route } from './types';

/** one step of the savings balance: `bal` from `at` until `end` (the next change; absent on the newest row) */
export interface FundsRow {
	at: number;
	bal: number;
	end?: number;
}
/** money another player gave you, still in your cash (minor units of Funds.cur) */
export interface LooseMoney {
	at: number;
	amt: number;
	who: string | null;
}
/** a deposit that drew on loose money: the part your pay and sales do not explain */
export interface LumpSum {
	at: number;
	amt: number;
	who: string | null;
}
export interface Funds {
	cur: Currency;
	/** the statement opened here (or its oldest dropped row ended here): savings were at or above every kept row's level since */
	since: number;
	rows: FundsRow[];
	loose: LooseMoney[];
	lumps: LumpSum[];
	/** the cash the last note saw: a sale or a refund is read as the rise since */
	cash?: number;
	/** loose money that went into a house, a plot, a car, a lease or a stake: loose again when the sale, the refund or the win comes back */
	parked?: LooseMoney[];
}

/** the statement and the officer's lump-sum rule */
export const STATEMENT = {
	/** the statement the officer reads (and the printed one): the last 28 days, ÷ TIME_SCALE */
	windowMs: 28 * DAY,
	/**
	 * past this many steps, the two neighbours closest in balance merge (the lower balance, until the upper one ended):
	 * an amount between them reads as held from a little later, never earlier. Never the oldest pair by age: a saver who
	 * deposits every shift would see the hold drift forward and never complete
	 */
	maxRows: 24,
	maxLoose: 8,
	maxLumps: 8,
	maxParked: 4,
	/** a lump sum the officer flags: at least this share of the proof of funds asked … */
	lumpShare: 0.1,
	/** … and at least this much (naira minor, converted on the day) */
	lumpMinNaira: 50_000 * 100
};

/**
 * Each destination's rule, simplified from the real one. 'hold': the amount must have sat in savings, never dipping,
 * for holdMs (÷ TIME_SCALE) before you apply. 'available': the amount must be there when you apply. Every destination
 * reads the statement for lump sums. The hold is tuned against the casual sim gate (scripts/sim.ts casual): the real
 * UK rule is 28 days, longer than a whole casual run to the airport (about 20 days), so the game's UK hold is shorter
 * and the screen says both.
 */
export const POF_RULES: Record<Dest, { rule: 'hold' | 'available'; holdMs: number; name: string; realText: string }> = {
	uk: { rule: 'hold', holdMs: 7 * DAY, name: 'UK', realText: 'The real UK rule: 28 days in a row, the statement no older than 31 days.' },
	ca: { rule: 'available', holdMs: 0, name: 'Canada', realText: 'The real Canadian rule: the funds available now, with about six months of steady statements.' },
	us: { rule: 'available', holdMs: 0, name: 'US', realText: 'The real US rule: the funds on your I-20, on recent statements in your name.' }
};

const valid = (f: Funds | undefined): f is Funds => !!f && typeof f === 'object' && Number.isFinite(f.since) && Array.isArray(f.rows) && f.rows.length > 0 && Array.isArray(f.loose) && Array.isArray(f.lumps);

/**
 * A statement opened now. A save from before statements (no `funds` at all) is taken at its word: the savings it holds
 * count as held since the life began (a new life has none, so this only matters on the day statements shipped). A new
 * currency (a flight, a deportation) starts from nothing known: from now.
 */
function opening(p: PlayerState, at: number): Funds {
	const since = p.funds === undefined && Number.isFinite(p.createdAt) ? Math.min(at, p.createdAt) : at;
	return { cur: p.currency, since, rows: [{ at: since, bal: p.savings }], loose: [], lumps: [], cash: Number.isFinite(p.cash) ? p.cash : 0 };
}
/** the statement for `p`'s currency, opened (or reopened after a flight) with today's balance */
function fundsOf(p: PlayerState, at: number): Funds {
	const f = p.funds;
	if (valid(f) && f.cur === p.currency) return f;
	return (p.funds = opening(p, at));
}

const sum = (xs: { amt: number }[]) => xs.reduce((a, x) => a + x.amt, 0);

/** spend loose money oldest first until at most `cash` of it is left; the pieces spent */
function clampLoose(f: Funds, cash: number): LooseMoney[] {
	const gone: LooseMoney[] = [];
	let over = sum(f.loose) - Math.max(0, cash);
	while (over > 0 && f.loose.length) {
		const x = f.loose[0];
		const take = Math.min(x.amt, over);
		x.amt -= take;
		over -= take;
		if (take > 0) gone.push({ at: x.at, amt: take, who: x.who });
		if (x.amt <= 0) f.loose.shift();
	}
	return gone;
}

/** two oldest entries become one that ages from the NEWER of the two: merged money is never older than its newest part */
function mergeOldest(list: { at: number; amt: number; who: string | null }[]) {
	const [a, b] = list.splice(0, 2);
	list.unshift({ at: b.at, amt: a.amt + b.amt, who: b.who ?? a.who });
}

/**
 * kinds whose money goes into something that can be sold or refunded, and the kinds that bring it back. Rent from your
 * tenants is income, not the asset coming back to cash: it never unparks (an honest landlord's rent is never a lump).
 * A casino or JapaBet stake parks the same way and a 'win' brings back up to what is parked, so staking a gift
 * once does not wash it: only the part of a win beyond the loose money staked is clean winnings.
 */
const PARKS = new Set(['buy', 'house', 'rent', 'bet']);
const UNPARKS = new Set(['sell', 'refund', 'win']);

/** loose money that was spent on an asset waits here: `at` and `who` stay the gift's own */
function park(f: Funds, gone: LooseMoney[]) {
	const list = (f.parked ??= []);
	for (const g of gone) list.push({ ...g });
	list.sort((a, b) => a.at - b.at);
	while (list.length > STATEMENT.maxParked) mergeOldest(list);
}

/** `amt` of parked money is back in cash (a sale, a refund): loose again, from its own time */
function unpark(f: Funds, amt: number) {
	const list = f.parked;
	if (!list?.length) return;
	let left = amt;
	while (left > 0 && list.length) {
		const x = list[0];
		const take = Math.min(x.amt, left);
		x.amt -= take;
		left -= take;
		if (take > 0) f.loose.push({ at: x.at, amt: take, who: x.who });
		if (x.amt <= 0) list.shift();
	}
	f.loose.sort((a, b) => a.at - b.at);
	while (f.loose.length > STATEMENT.maxLoose) mergeOldest(f.loose);
	if (!list.length) delete f.parked;
}

/**
 * Keeps the statement in step with p.savings (and p.cash). `kind` is the ledger kind of the money that just moved, and
 * `alt` the kinds the same mark uses when the net change is money in (pos) or out (neg), as ledgerMark has them: a
 * 'deposit' draws on your own cash first, loose money second (that part is a lump sum); a 'buy' that spends loose money
 * parks it, a 'sell' or a 'refund' brings it back. Called by every ledgerMark; cheap when nothing changed.
 */
export function fundsNote(p: PlayerState, at: number, kind: string, alt?: { pos?: { kind: string }; neg?: { kind: string } }) {
	if (!Number.isFinite(p.savings) || !Number.isFinite(p.cash) || !Number.isFinite(at)) return;
	const f = fundsOf(p, at);
	const cut = at - STATEMENT.windowMs;
	// what other players gave and has sat for the whole window is seasoned: it is yours now
	while (f.loose.length && f.loose[0].at < cut) f.loose.shift();
	while (f.lumps.length && f.lumps[0].at < cut) f.lumps.shift();
	while (f.parked?.length && f.parked[0].at < cut) f.parked.shift();
	if (f.parked && !f.parked.length) delete f.parked;
	const last = f.rows[f.rows.length - 1];
	const d = p.savings - last.bal;
	const dCash = Number.isFinite(f.cash) ? p.cash - f.cash! : 0;
	const net = dCash + d;
	const k = (net > 0 ? alt?.pos?.kind : net < 0 ? alt?.neg?.kind : undefined) ?? kind;
	if (d !== 0) {
		if (d > 0 && k === 'deposit' && f.loose.length) {
			// the deposit came out of cash: your own cash goes in first, and only what is beyond it is made of loose money
			const own = Math.max(0, p.cash + d - sum(f.loose));
			let left = Math.max(0, d - own);
			let amt = 0;
			let who: string | null = null;
			let most = 0;
			while (left > 0 && f.loose.length) {
				const x = f.loose[0];
				const take = Math.min(x.amt, left);
				x.amt -= take;
				left -= take;
				amt += take;
				if (take > most) {
					most = take;
					who = x.who;
				}
				if (x.amt <= 0) f.loose.shift();
			}
			if (amt > 0) {
				f.lumps.push({ at, amt, who });
				if (f.lumps.length > STATEMENT.maxLumps) mergeOldest(f.lumps);
			}
		}
		if (at <= last.at) {
			// two changes at the same moment: one step
			last.bal = p.savings;
		} else {
			last.end = at;
			f.rows.push({ at, bal: p.savings });
		}
		// a step at or above the new balance no longer matters: "held since" for any amount ends at a lower step, and
		// the step before a dropped one keeps its own end (when the balance first rose above it)
		const bal = p.savings;
		while (f.rows.length > 1 && f.rows[f.rows.length - 2].bal >= bal) f.rows.splice(f.rows.length - 2, 1);
		// steps that ended before the window: what is left was held since the last of them ended
		while (f.rows.length > 1 && (f.rows[0].end ?? Infinity) < cut) {
			const gone = f.rows.shift()!;
			f.since = Math.max(f.since, gone.end ?? f.since);
		}
		if (f.rows.length > STATEMENT.maxRows) {
			// the amount the plan asks for, if any: the steps around it are the ones the officer's answer depends on
			const plan = p.plan;
			const route = plan && Object.hasOwn(ROUTES, plan.dest) && Object.hasOwn(ROUTES[plan.dest], plan.route) ? ROUTES[plan.dest][plan.route] : null;
			const focus = route && route.proofOfFunds > 0 ? convert(route.proofOfFunds, DESTS[plan!.dest].currency, p.currency, at) : null;
			compact(f, focus);
		}
	}
	// spending takes your own cash first: loose money is only spent once cash falls below it. If it went into an
	// asset, it waits (parked) for the sale or the refund; a sale or a refund brings parked money back as loose
	const spent = clampLoose(f, p.cash);
	if (spent.length && dCash < 0 && PARKS.has(k)) park(f, spent);
	else if (dCash > 0 && UNPARKS.has(k)) unpark(f, dCash);
	f.cash = p.cash;
}

/**
 * Merges steps until STATEMENT.maxRows are left: each time the neighbours closest in balance (never the newest row,
 * today's balance), keeping the lower balance until the upper one ended. Steps around `focus` (the plan's amount, ±15 %)
 * merge last, so "held since" for that amount stays close to the truth (and is never earlier than it).
 */
function compact(f: Funds, focus: number | null) {
	while (f.rows.length > STATEMENT.maxRows) {
		let best = 0;
		let cost = Infinity;
		for (let i = 0; i + 2 < f.rows.length; i++) {
			const lo = f.rows[i].bal, hi = f.rows[i + 1].bal;
			const near = focus !== null && lo < focus * 1.15 && hi > focus * 0.85;
			const c = (hi - lo) * (near ? 1e6 : 1);
			if (c < cost) {
				cost = c;
				best = i;
			}
		}
		const [a, b] = f.rows.splice(best, 2);
		f.rows.splice(best, 0, { at: a.at, bal: Math.min(a.bal, b.bal), end: b.end });
	}
}

/** money another player gave `p` just landed in their cash (call before the ledger mark) */
export function fundsGift(p: PlayerState, at: number, amt: number, who: string | null) {
	if (!(amt > 0) || !Number.isFinite(amt)) return;
	const f = fundsOf(p, at);
	f.loose.push({ at, amt: Math.round(amt), who });
	if (f.loose.length > STATEMENT.maxLoose) mergeOldest(f.loose);
}

/**
 * `p` just sent `amt` (the whole amount that left their cash, fee included) to another player (call after the cash
 * left, before the ledger mark). Loose money goes first: a gift sent back, or passed on, leaves the statement with the
 * money, so returning it before you save does not leave a lump sum behind. It makes no difference to what your own
 * cash can deposit: that is never more than the cash that is not loose.
 */
export function fundsSent(p: PlayerState, at: number, amt: number) {
	if (!(amt > 0) || !Number.isFinite(amt)) return;
	const f = fundsOf(p, at);
	let left = Math.round(amt);
	while (left > 0 && f.loose.length) {
		const x = f.loose[0];
		const take = Math.min(x.amt, left);
		x.amt -= take;
		left -= take;
		if (x.amt <= 0) f.loose.shift();
	}
}

/** the statement as it stands at `now` without changing the state (the browser, a read): today's balance as the last step */
function view(p: PlayerState, now: number): Funds {
	const f = p.funds;
	if (!valid(f) || f.cur !== p.currency) return opening(p, now);
	const rows = f.rows.map((r) => ({ ...r }));
	const last = rows[rows.length - 1];
	if (last.bal !== p.savings) {
		// a change no mark has seen yet (dev-set, an old client copy): today's balance from now
		last.end = Math.max(last.at, now);
		rows.push({ at: Math.max(last.at, now), bal: p.savings });
		while (rows.length > 1 && rows[rows.length - 2].bal >= p.savings) rows.splice(rows.length - 2, 1);
	}
	return { ...f, rows };
}

/** since when savings have stood at or above `need` without a dip (null: they are below it now) */
function heldSince(f: Funds, need: number): number | null {
	const rows = f.rows;
	if (rows[rows.length - 1].bal < need) return null;
	for (let i = rows.length - 2; i >= 0; i--) if (rows[i].bal < need) return rows[i].end ?? rows[i + 1].at;
	// every step is at or above `need`: since the statement opened (or its last dropped step ended)
	return f.since;
}

/** the lowest savings balance from `from` to now (the statement's own rows; today's balance when nothing older is known) */
function lowestSince(f: Funds, from: number): number {
	for (const r of f.rows) if ((r.end ?? Infinity) > from) return r.bal;
	return f.rows[f.rows.length - 1].bal;
}

export interface PofView {
	dest: Dest;
	route: Route;
	rule: 'hold' | 'available';
	/** one plain line: "UK: the money must sit in savings for 7 days in a row." */
	ruleText: string;
	/** the real-world rule, for the small print */
	realText: string;
	/** the savings asked for today, minor units of the player's currency */
	need: number;
	have: number;
	holdMs: number;
	heldMs: number;
	holdDays: number;
	heldDays: number;
	/** when the hold completes if savings stay at or above `need` (null: not holding yet, or no hold) */
	readyAt: number | null;
	/** an unexplained deposit inside the statement window, big enough for the officer to flag */
	lump: { amount: number; at: number; who: string | null; clearsAt: number } | null;
	/** a 48-hour "loan" statement stands in for your savings (the hustle) */
	waived: boolean;
	/** applying now passes the funds check and nothing will be flagged */
	ok: boolean;
	/** applyVisa refuses before any fee */
	blocked: boolean;
	/** plain sentences, empty when ok */
	missing: string[];
	/** the lowest savings over the hold (UK) or the statement window (Canada, US): what the officer calls seasoned */
	seasoned: number;
}

const days1 = (ms: number, scale: number) => Math.round(((ms * scale) / DAY) * 10) / 10;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * The officer's view of your savings for this plan, today. null when the route asks no proof of funds. `timeScale` is
 * the server's TIME_SCALE (1 in production): the hold and the window are real-time waits like every other.
 */
export function pofCheck(p: PlayerState, plan: Pick<Plan, 'dest' | 'route'> & Partial<Pick<Plan, 'pofWaived'>> | null | undefined, now: number, timeScale = 1): PofView | null {
	if (!plan || !Object.hasOwn(ROUTES, plan.dest) || !Object.hasOwn(ROUTES[plan.dest], plan.route)) return null;
	const route = ROUTES[plan.dest][plan.route];
	if (!(route.proofOfFunds > 0)) return null;
	const ts = Math.max(1, Number(timeScale) || 1);
	const r = POF_RULES[plan.dest];
	const cur = p.currency;
	const need = convert(route.proofOfFunds, DESTS[plan.dest].currency, cur, now);
	const have = p.savings;
	const f = view(p, now);
	const holdMs = r.rule === 'hold' ? r.holdMs / ts : 0;
	const windowMs = STATEMENT.windowMs / ts;
	const since = heldSince(f, need);
	const heldMs = since === null ? 0 : Math.max(0, Math.min(holdMs, now - since));
	const readyAt = r.rule === 'hold' && since !== null && heldMs < holdMs ? since + holdMs : null;
	// the officer reads the window: deposits your pay and sales do not explain
	const lumps = f.lumps.filter((x) => x.at > now - windowMs && x.amt > 0);
	const lumpTotal = lumps.reduce((a, x) => a + x.amt, 0);
	const big = Math.max(Math.round(need * STATEMENT.lumpShare), fromNaira(STATEMENT.lumpMinNaira, cur, now));
	const latest = lumps[lumps.length - 1];
	const biggest = lumps.reduce<LumpSum | null>((m, x) => (!m || x.amt > m.amt ? x : m), null);
	const waived = !!plan.pofWaived;
	const lump = !waived && latest && lumpTotal >= big ? { amount: lumpTotal, at: latest.at, who: biggest?.who ?? null, clearsAt: latest.at + windowMs } : null;
	const short = have < need;
	const blocked = !waived && (short || heldMs < holdMs);
	const holdDays = days1(holdMs, ts);
	const heldDays = days1(heldMs, ts);
	const missing: string[] = [];
	if (!waived) {
		if (short) missing.push(`You need ${fmtMoney(need, cur)} in savings, not cash. You have ${fmtMoney(have, cur)}: ${fmtMoney(need - have, cur)} to go.${holdMs > 0 ? ` Then it has to stay there for ${plural(holdDays, 'day')}.` : ''}`);
		else if (heldMs < holdMs) missing.push(`Held ${heldDays} of ${plural(holdDays, 'day')}. Keep at least ${fmtMoney(need, cur)} in savings until ${lagosDate(readyAt ?? now + holdMs)}. A dip below it starts the count again.`);
		if (lump) missing.push(`${fmtMoney(lump.amount, cur)}${lump.who ? ` from @${lump.who}` : ''} went into your savings on ${lagosDate(lump.at)}. Your pay and sales do not explain it, so the officer will treat the statement as false. It leaves the statement on ${lagosDate(lump.clearsAt)}.`);
	}
	const seasoned = lowestSince(f, now - (r.rule === 'hold' ? holdMs : windowMs));
	const ruleText =
		r.rule === 'hold'
			? `${r.name}: ${fmtMoney(need, cur)} must sit in savings for ${plural(days1(holdMs, ts), 'day')} in a row before you apply. The officer reads the last ${plural(days1(windowMs, ts), 'day')} of your statement.`
			: `${r.name}: ${fmtMoney(need, cur)} must be in savings when you apply, with a steady statement: no big deposit your pay or sales do not explain in the last ${plural(days1(windowMs, ts), 'day')}.`;
	return { dest: plan.dest, route: plan.route, rule: r.rule, ruleText, realText: r.realText, need, have, holdMs, heldMs, holdDays, heldDays, readyAt, lump, waived, ok: !blocked && !lump, blocked, missing, seasoned };
}
