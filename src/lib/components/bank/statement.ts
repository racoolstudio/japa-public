/**
 * The bank statement, client side and pure: what the Phone's bank shows over the rows GET /api/bank sends
 * (src/lib/server/ledger.ts bankView), and the model the printed card is painted from (src/lib/share/statementCard.ts).
 * No DOM here, so scripts and the card painter can use it too.
 *
 * Two views of the same rows: 'total' (cash + savings, what you own) and 'savings' (the account the embassy officer
 * reads: only the rows that moved savings, with the savings balance after each). A move between your own cash and
 * savings is a row of 0 in the total view and shows under "All" only; in the savings view it is the money in or out.
 *
 * Dates: the server's rows carry real milliseconds, and the dev server runs a fast clock (TIME_SCALE). The statement is
 * drawn on the game's calendar: `clockOf(now, scale)` stretches how long ago a row was, so "30 days" looks like 30 days
 * everywhere. In production the scale is 1 and the clock is the plain one.
 */
import { fmtMoney, hash32, lagosDay } from '#lib/game/money.ts';
import { KIND_NAMES, type LedgerKind } from '#lib/game/ledger.ts';
import type { PofView } from '#lib/game/funds.ts';
import type { BankView, LedgerRowView } from '#lib/server/ledger.ts';
import type { Currency } from '#lib/game/types.ts';

export type { BankView, LedgerRowView };
export type Mode = 'total' | 'savings';
export type Dir = 'all' | 'in' | 'out';
export const DAY = 86_400_000;
/** the printed statement covers this many game days of savings (funds.ts STATEMENT.windowMs) */
export const CARD_DAYS = 28;

/** a row's change under a view */
export const deltaOf = (r: LedgerRowView, m: Mode) => (m === 'savings' ? r.dSavings : r.amount);
/** the running balance after a row under a view */
export const balOf = (r: LedgerRowView, m: Mode) => (m === 'savings' ? r.savings : r.cash + r.savings);
/** the balance before a row, under a view */
export const balBefore = (r: LedgerRowView, m: Mode) => balOf(r, m) - deltaOf(r, m);
/** the balances now under a view */
export const nowBal = (v: Pick<BankView, 'cash' | 'savings'>, m: Mode) => (m === 'savings' ? v.savings : v.cash + v.savings);
/** the balance before the oldest row shown, under a view (null: no rows) */
export const openBal = (v: Pick<BankView, 'opening'>, m: Mode) => (v.opening ? (m === 'savings' ? v.opening.savings : v.opening.cash + v.opening.savings) : null);

/** the rows that belong to a view and a direction filter, in the order given (the API's: newest first) */
export function pick(rows: readonly LedgerRowView[], mode: Mode, dir: Dir): LedgerRowView[] {
	return rows.filter((r) => {
		if (mode === 'savings') return r.dSavings !== 0 && (dir === 'all' || (dir === 'in' ? r.dSavings > 0 : r.dSavings < 0));
		if (dir === 'all') return r.dCash !== 0 || r.dSavings !== 0;
		return dir === 'in' ? r.amount > 0 : r.amount < 0;
	});
}

/** money in and money out over rows, under a view (both as positive numbers) */
export function flow(rows: readonly LedgerRowView[], mode: Mode): { inn: number; out: number } {
	let inn = 0;
	let out = 0;
	for (const r of rows) {
		const d = deltaOf(r, mode);
		if (d > 0) inn += d;
		else out -= d;
	}
	return { inn, out };
}

/** a row's date on the game's calendar: how long ago it was, times the scale */
export const clockOf = (now: number, scale: number) => (t: number) => now - (now - t) * Math.max(1, scale || 1);

const LAGOS = 'Africa/Lagos';
/** "Tue 13 Oct" in Lagos time */
export const dayLabel = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: LAGOS });
/** "13 Oct" */
export const shortDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: LAGOS });
/** "13 Oct 2026" */
export const fullDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: LAGOS });
/** "14:05" */
export const hhmm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: LAGOS });

/** signed money for a row: "+₦1,200", "−₦300"; zero is "₦0" */
export const signed = (minor: number, cur: Currency) => (minor === 0 ? fmtMoney(0, cur) : `${minor > 0 ? '+' : '−'}${fmtMoney(Math.abs(minor), cur)}`);

/** one emoji per kind, so the list reads at a glance */
export const KIND_ICON: Record<LedgerKind, string> = {
	start: '🏁', pay: '💼', tip: '🙌', tax: '🧾', business: '🏪', rentIn: '🏠', rent: '🔑', house: '🏚️', buy: '🛍️', sell: '🏷️', food: '🍲',
	fare: '🚌', leisure: '🎉', fee: '🧾', transferIn: '📥', transferOut: '📤', gift: '🎁', family: '👨‍👩‍👧', deposit: '🏦', withdraw: '💵',
	loan: '🤝', repay: '↩️', fine: '🚔', scam: '🕴️', crime: '🌙', bet: '🎲', win: '🏆', fix: '🛠️', refund: '↩️', bonus: '⭐',
	event: '📞', fx: '💱', upkeep: '⛽', social: '💬', other: '•'
};
export const kindName = (k: LedgerKind) => KIND_NAMES[k] ?? 'Other';

export interface Day {
	/** Lagos day number of the group (game calendar) */
	key: number;
	label: string;
	rows: LedgerRowView[];
	/** the net change of the day's rows under the view */
	net: number;
	/** the currency of the day's rows, or null when the day changed currency (a flight): no net then */
	cur: Currency | null;
}
/** groups rows (newest first) into days, newest day first, by the game calendar */
export function byDay(rows: readonly LedgerRowView[], mode: Mode, clock: (t: number) => number): Day[] {
	const out: Day[] = [];
	for (const r of rows) {
		const t = clock(r.gameAt);
		const key = lagosDay(t);
		let d = out[out.length - 1];
		if (!d || d.key !== key) out.push((d = { key, label: dayLabel(t), rows: [], net: 0, cur: r.cur }));
		if (d.cur !== r.cur) d.cur = null;
		d.rows.push(r);
		d.net += deltaOf(r, mode);
	}
	return out;
}

export interface Pt {
	/** game-calendar ms */
	t: number;
	v: number;
}
/**
 * The balance over time as points for a step line: the opening balance at `from`, the balance after every row (a row at
 * its game time), and today's balance at `to`. More than `max` rows are folded into time buckets (the last row of a
 * bucket stands for it), so a busy statement stays a few hundred points.
 */
export function series(rowsNewestFirst: readonly LedgerRowView[], mode: Mode, o: { from: number; to: number; open: number; now: number; clock: (t: number) => number; max?: number }): Pt[] {
	const max = o.max ?? 160;
	const rows = rowsNewestFirst.filter((r) => (mode === 'savings' ? r.dSavings !== 0 : true)).slice().reverse();
	const pts: Pt[] = [{ t: o.from, v: o.open }];
	let use = rows;
	if (rows.length > max) {
		const span = Math.max(1, o.to - o.from);
		const last = new Map<number, LedgerRowView>();
		for (const r of rows) last.set(Math.min(max - 1, Math.max(0, Math.floor(((o.clock(r.gameAt) - o.from) / span) * max))), r);
		use = [...last.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
	}
	for (const r of use) pts.push({ t: Math.min(o.to, Math.max(o.from, o.clock(r.gameAt))), v: balOf(r, mode) });
	const lastV = use.length ? balOf(use[use.length - 1], mode) : o.open;
	pts.push({ t: o.to, v: lastV });
	return pts;
}

// ---------------------------------------------------------------- the printed statement

export interface CardLine {
	/** game-calendar ms */
	at: number;
	label: string;
	kind: LedgerKind;
	who: string | null;
	/** the change to savings, signed */
	d: number;
	/** the savings balance after it */
	bal: number;
}
export interface CardModel {
	handle: string;
	city: string;
	cur: Currency;
	/** the period on the game calendar */
	from: number;
	to: number;
	days: number;
	opening: number;
	closing: number;
	moneyIn: number;
	moneyOut: number;
	lowest: number;
	/** every savings movement in the period, oldest first */
	lines: CardLine[];
	/** the savings balance over the period, for the little chart */
	pts: Pt[];
	/** the officer's view of the plan, when there is one */
	pof: { dest: string; route: string; need: number; seasoned: number; held: number; hold: number; ok: boolean; blocked: boolean; rule: PofView['rule'] } | null;
	issuedAt: number;
	ref: string;
	/** the API cut older rows off inside the period: the period starts at the oldest row it kept */
	truncated: boolean;
}

/**
 * The last 28 days of savings, from a bank view that covers at least that long (30 or 90 days): the opening balance, every
 * movement of savings, the closing balance, the lowest the balance went. Everything is read from the ledger rows, so the
 * card adds up exactly like the list does.
 */
export function cardModel(v: BankView, who: { handle: string; city: string }, days = CARD_DAYS): CardModel {
	const clock = clockOf(v.now, v.timeScale);
	const sinceReal = v.now - (days * DAY) / Math.max(1, v.timeScale);
	// the rows inside the period that moved savings, oldest first
	// only the money in today's currency: a flight closes the old balances and opens the new ones (two 'fx' rows)
	const inWindow = v.rows.filter((r) => r.gameAt >= sinceReal && r.cur === v.cur);
	const moved = inWindow.filter((r) => r.dSavings !== 0).slice().reverse();
	// the API keeps the newest rows: when it cut some off, the period starts where the rows start
	const oldestKept = v.rows.length ? v.rows[v.rows.length - 1].gameAt : sinceReal;
	const truncated = v.more && oldestKept > sinceReal;
	const startReal = truncated ? oldestKept : sinceReal;
	const opening = moved.length ? moved[0].savings - moved[0].dSavings : v.savings;
	const lines: CardLine[] = moved.map((r) => ({ at: clock(r.gameAt), label: r.label, kind: r.kind, who: r.who, d: r.dSavings, bal: r.savings }));
	let lowest = Math.min(opening, v.savings);
	let moneyIn = 0;
	let moneyOut = 0;
	for (const l of lines) {
		lowest = Math.min(lowest, l.bal);
		if (l.d > 0) moneyIn += l.d;
		else moneyOut -= l.d;
	}
	const from = clock(startReal);
	const pts = series(inWindow.length ? inWindow : [], 'savings', { from, to: v.now, open: opening, now: v.now, clock, max: 120 });
	const pof = v.pof ? { dest: v.pof.dest, route: v.pof.route, need: v.pof.need, seasoned: v.pof.seasoned, held: v.pof.heldDays, hold: v.pof.holdDays, ok: v.pof.ok, blocked: v.pof.blocked, rule: v.pof.rule } : null;
	return {
		handle: who.handle,
		city: who.city,
		cur: v.cur,
		from,
		to: v.now,
		days,
		opening,
		closing: v.savings,
		moneyIn,
		moneyOut,
		lowest,
		lines,
		pts,
		pof,
		issuedAt: v.now,
		ref: `JB-${(hash32(`${who.handle}:${lagosDay(v.now)}`) >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-7)}`,
		truncated
	};
}
