/**
 * The bank statement, server side: writing the rows players.ts persist() takes off the tape (src/lib/game/ledger.ts),
 * the 180-day prune the scheduler runs (push.ts startScheduler), and the player's own statement for the Phone's bank
 * (GET /api/bank). Raw prepared statements on the one connection: inside persist() they are part of the caller's
 * transaction (better-sqlite3 is synchronous and drizzle's transaction is this connection's).
 */
import { sqlite } from './db';
import { isLedgerKind, type LedgerEntry, type LedgerKind } from '#lib/game/ledger.ts';
import { pofCheck, type PofView } from '#lib/game/funds.ts';
import type { Currency, PlayerState } from '#lib/game/types.ts';

const DAY = 86_400_000;
/** rows are kept this long (real time), then the scheduler drops them */
export const LEDGER_KEEP_MS = 180 * DAY;
/** at most this many rows in one statement view */
export const STATEMENT_MAX_ROWS = 600;

/**
 * A player keeps at most this many rows (the newest), whatever they do: a script doing ₦1 deposits and withdrawals
 * all day cannot grow the table (or the statement query) without bound. A bot playing all day writes about 20 rows a
 * day, so this is far more than the 90-day view needs (the view shows at most STATEMENT_MAX_ROWS).
 */
export const LEDGER_PLAYER_MAX = 5000;

const insert = sqlite.prepare('INSERT INTO ledger (player_id, at, game_at, amount, d_cash, d_savings, currency, kind, label, who, cash, savings) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');

const capRows = sqlite.prepare('DELETE FROM ledger WHERE player_id = ? AND id <= (SELECT id FROM ledger WHERE player_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?)');
/** drops a player's oldest rows past `max` (the (player_id, id) index finds the cut in one step); returns the rows deleted */
export function capLedger(playerId: number, max = LEDGER_PLAYER_MAX): number {
	return capRows.run(playerId, playerId, max).changes;
}

/** writes the rows of one save (persist, createPlayer); `at` is the real time of the write */
export function writeLedger(playerId: number, at: number, rows: readonly LedgerEntry[]) {
	if (!(playerId > 0)) return;
	let wrote = 0;
	for (const r of rows) {
		if (!r.dCash && !r.dSavings) continue;
		insert.run(playerId, Math.round(at), Math.round(r.gameAt), r.dCash + r.dSavings, r.dCash, r.dSavings, r.cur, r.kind, r.label, r.who, r.cash, r.savings);
		wrote++;
	}
	// like the feed: one save in twenty trims the player's old rows
	if (wrote && Math.random() < 0.05) capLedger(playerId);
}

/**
 * A save of a state that had no tape (a path that did not load it through rowToState): one 'other' row for the whole
 * difference from the stored state, so the statement still adds up. Never expected; ledger-rules counts 'other' rows.
 */
export function untapedRows(stored: string, p: Pick<PlayerState, 'cash' | 'savings' | 'currency'>, gameAt: number): LedgerEntry[] {
	let old: { cash?: unknown; savings?: unknown; currency?: unknown };
	try {
		old = JSON.parse(stored) as typeof old;
	} catch {
		return [];
	}
	const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
	const rows: LedgerEntry[] = [];
	if (old.currency !== p.currency && typeof old.currency === 'string') {
		rows.push({ gameAt, kind: 'fx', label: 'Money changed', who: null, cur: old.currency as Currency, dCash: -n(old.cash), dSavings: -n(old.savings), cash: 0, savings: 0 });
		rows.push({ gameAt, kind: 'fx', label: 'Money changed', who: null, cur: p.currency, dCash: n(p.cash), dSavings: n(p.savings), cash: n(p.cash), savings: n(p.savings) });
	} else {
		const dc = n(p.cash) - n(old.cash);
		const ds = n(p.savings) - n(old.savings);
		if (dc || ds) rows.push({ gameAt, kind: 'other', label: 'Other', who: null, cur: p.currency, dCash: dc, dSavings: ds, cash: n(p.cash), savings: n(p.savings) });
	}
	return rows;
}

// ---------- the 180-day prune ----------

const pruneBatch = sqlite.prepare('DELETE FROM ledger WHERE id IN (SELECT id FROM ledger WHERE at < ? ORDER BY at LIMIT 5000)');
let prunedAt = 0;
/**
 * Drops rows older than LEDGER_KEEP_MS. The 60 s scheduler calls it; it runs at most once an hour, 5,000 rows a
 * statement (so a backlog never holds the write lock for long), at most 100,000 a run. Returns the rows deleted.
 */
export function pruneLedger(now = Date.now(), force = false): number {
	if (!force && now - prunedAt < 3_600_000) return 0;
	prunedAt = now;
	let n = 0;
	for (let i = 0; i < 20; i++) {
		const c = pruneBatch.run(now - LEDGER_KEEP_MS).changes;
		n += c;
		if (c < 5000) break;
	}
	return n;
}

// ---------- the statement ----------

export interface LedgerRowView {
	id: number;
	/** real ms the row was written */
	at: number;
	/** game ms the money moved: date the statement by this */
	gameAt: number;
	/** signed total change (cash + savings) */
	amount: number;
	dCash: number;
	dSavings: number;
	/** balances after the row */
	cash: number;
	savings: number;
	cur: Currency;
	kind: LedgerKind;
	label: string;
	who: string | null;
}
export interface BankView {
	now: number;
	/** TIME_SCALE (1 in production): the days below are game days, every wait ÷ this */
	timeScale: number;
	cur: Currency;
	cash: number;
	savings: number;
	days: 30 | 90;
	/** newest first, gameAt within the last `days` game days, at most STATEMENT_MAX_ROWS */
	rows: LedgerRowView[];
	/** true when the cap cut older rows of the period off */
	more: boolean;
	/** the balances just before the oldest row shown (null: no rows) */
	opening: { cash: number; savings: number; cur: Currency } | null;
	/** the officer's view of your savings for your plan (Nigeria, a route with proof of funds); null otherwise */
	pof: PofView | null;
}

const selectRows = sqlite.prepare(
	'SELECT id, at, game_at AS gameAt, amount, d_cash AS dCash, d_savings AS dSavings, cash, savings, currency AS cur, kind, label, who FROM ledger WHERE player_id = ? AND game_at >= ? ORDER BY id DESC LIMIT ?'
);

/** the player's own statement: `p` must be the logged-in player's state (loadPlayer), never another player's */
export function bankView(p: PlayerState, now: number, days: 30 | 90, timeScale: number): BankView {
	const ts = Math.max(1, Number(timeScale) || 1);
	const since = now - (days * DAY) / ts;
	const raw = selectRows.all(p.id, Math.floor(since), STATEMENT_MAX_ROWS + 1) as LedgerRowView[];
	const more = raw.length > STATEMENT_MAX_ROWS;
	const rows = raw.slice(0, STATEMENT_MAX_ROWS).map((r) => ({ ...r, kind: isLedgerKind(r.kind) ? r.kind : 'other', who: r.who ?? null }));
	const oldest = rows[rows.length - 1];
	return {
		now,
		timeScale: ts,
		cur: p.currency,
		cash: p.cash,
		savings: p.savings,
		days,
		rows,
		more,
		opening: oldest ? { cash: oldest.cash - oldest.dCash, savings: oldest.savings - oldest.dSavings, cur: oldest.cur } : null,
		pof: p.phase === 'ng' ? pofCheck(p, p.plan, now, ts) : null
	};
}

/**
 * erase (adminPlayers.ts): other players' proof-of-funds statements name who sent them money (funds.loose, lumps and
 * parked, `who`): those say 'deleted' too. Same compare-and-set save as the partner loop beside it.
 */
export function scrubFundsNames(handles: string[]) {
	const find = sqlite.prepare(
		"SELECT id, state FROM players WHERE EXISTS (SELECT 1 FROM json_each(state, '$.funds.loose') WHERE lower(json_extract(value, '$.who')) = lower(@h)) OR EXISTS (SELECT 1 FROM json_each(state, '$.funds.lumps') WHERE lower(json_extract(value, '$.who')) = lower(@h)) OR EXISTS (SELECT 1 FROM json_each(state, '$.funds.parked') WHERE lower(json_extract(value, '$.who')) = lower(@h))"
	);
	const save = sqlite.prepare('UPDATE players SET state = ? WHERE id = ? AND state = ?');
	for (const h of handles) {
		for (const q of find.all({ h }) as { id: number; state: string }[]) {
			try {
				const s = JSON.parse(q.state) as { funds?: Record<string, { who?: unknown }[] | undefined> };
				for (const k of ['loose', 'lumps', 'parked']) for (const x of s.funds?.[k] ?? []) if (typeof x.who === 'string' && x.who.toLowerCase() === h.toLowerCase()) x.who = 'deleted';
				save.run(JSON.stringify(s), q.id, q.state);
			} catch {
				// a bad save: left as it is
			}
		}
	}
}

/** erase (adminPlayers.ts): the account's rows go, and other players' rows that name it say 'deleted' */
export function eraseLedger(playerId: number | null, handles: string[]) {
	if (playerId !== null) sqlite.prepare('DELETE FROM ledger WHERE player_id = ?').run(playerId);
	const scrub = sqlite.prepare("UPDATE ledger SET who = 'deleted' WHERE who IS NOT NULL AND lower(who) = lower(?)");
	for (const h of handles) scrub.run(h);
}
