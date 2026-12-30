import { sqlite } from './index.ts';
import { refOk } from '#lib/score/jpi.ts';
import { PROP_METRICS } from '#lib/game/property.ts';
import { PROGRESS_KEYS, TALLY_KEYS, LAGOS_UTC_OFFSET_MS } from '#lib/game/config.ts';
import { MODES } from '#lib/sim/contract.ts';
import { taskMetricOk } from '#lib/server/tasks/metricKeys.ts';

/**
 * Anonymous share and referral counters (BLUEPRINT-GAPS §13). One row per Lagos day and key.
 * A key never carries a handle, an ID or an answer: only what happened (a share, a quiz finished,
 * an arrival from a shared link) and, for the quiz, which of four countries it was.
 *
 * Wave 0.1 (ROADMAP §4) adds three per-account tables, written only by the server and read only as aggregates:
 * active_days (noteActive), progress_events (`pe:` keys from the engine) and tallies (`tl:` keys). bump() routes those
 * keys to their tables after the commit and never into `metrics`; /api/metric (clientMetricKeyOk) never accepts them.
 */
export const SHARE_KINDS = ['granted', 'refused', 'scammed', 'deported', 'turnedBack', 'landed', 'fx', 'forbes', 'room', 'score', 'keys', 'quit', 'bayo', 'fork', 'sign', 'born', 'passport', 'ielts', 'grid', 'wrapped', 'owambe'] as const;
export const SHARE_FORMATS = ['story', 'post', 'link'] as const;
export const SCORE_COUNTRIES = ['ng', 'gh', 'ke', 'za'] as const;

/** `?r=` on a shared link: `s` for the score quiz, `c-{kind}` for a card. Shared with /score, which counts arrivals. */
export { refOk };

/**
 * ROADMAP §4.2: server-only counters (whole keys) the engine, the push loop and later waves bump. Never accepted from a
 * browser. `casino:*` and `bet:*` are the gambling guardrails; `view:landing` is the onboarding funnel's first step.
 */
const SERVER_KEYS = new Set([
	'story:prologue', 'beat:played', 'beat:auto', 'family:open', 'recap:shown', 'recap:next', 'result:open', 'fixit:shown', 'fixit:reapply',
	'guest:start', 'guest:save', 'invite:join', 'casino:capped', 'casino:cooloff', 'casino:spin', 'bet:placed', 'vigil', 'tell', 'box:sent', 'nepa:up', 'view:landing',
	// place chats (PLACE-CHAT-SPEC §13.1 phase 2): counts only, never who, where or what. vn:netslow counts start refusals by
	// the per-network bucket (CGNAT, §7.9); vn:expiredUnreviewed, cases that ran out before a moderator looked (§7.6)
	'vn:sent', 'vn:play', 'vn:report', 'vn:hide', 'vn:remove', 'vn:netslow', 'vn:expiredUnreviewed', 'place:say',
	// the one place-chat key a browser may send: a note this phone cannot play (§4.1, anonymous)
	'vn:cantplay'
]);
/** push categories (ROADMAP §1.6): `push:sent:<cat>`, `push:open:<cat>`, `push:off:<cat>` */
const PUSH_CATS = ['letters', 'energy', 'property', 'padi'] as const;
/** the Wrapped keys that carry a suffix: refused:<reason>, granted:<dest>, landed:<city> */
const TALLY_SUFFIXED = new Set(['refused', 'granted', 'landed']);
const SUFFIX = /^[a-zA-Z]{2,20}$/;
/** a Wrapped key: shift, plate, owambe, nepa, btaxPaid, btaxRefused, refused:<reason>, granted:<dest>, landed:<city> */
export function tallyKeyOk(k: string): boolean {
	const [a, b, extra] = k.split(':');
	if (extra !== undefined || !(TALLY_KEYS as readonly string[]).includes(a)) return false;
	return TALLY_SUFFIXED.has(a) ? typeof b === 'string' && SUFFIX.test(b) : b === undefined;
}

export function metricKeyOk(k: unknown): k is string {
	if (typeof k !== 'string' || k.length > 48) return false;
	if (k === 'score:start' || k === 'score:signup' || k === 'grid:copy') return true;
	if (SERVER_KEYS.has(k)) return true;
	const [a, b, c, extra] = k.split(':');
	if (a === 'w') return tallyKeyOk(k.slice(2));
	if (extra !== undefined) return false;
	if (a === 'share') return (SHARE_KINDS as readonly string[]).includes(b) && (SHARE_FORMATS as readonly string[]).includes(c);
	if (a === 'score' && b === 'done') return (SCORE_COUNTRIES as readonly string[]).includes(c);
	if (a === 'ref') return c === undefined && refOk(b);
	// Japa Houses (PROPERTY-SPEC §1.5): `prop:<k>` events the engine pushes into ctx.bumps, counted after the commit
	if (a === 'prop') return c === undefined && (PROP_METRICS as readonly string[]).includes(b);
	// SIM-SPEC §1.5: the engine counts trips by mode
	if (a === 'travel') return c === undefined && (MODES as readonly string[]).includes(b);
	if (a === 'push') return (b === 'sent' || b === 'open' || b === 'off') && (PUSH_CATS as readonly string[]).includes(c);
	// WORK-SPEC §6.14: task ops, pass and 3-star rates per kind, and per card for tuning (no per-user task log)
	if (a === 'task') return taskMetricOk(k);
	return false;
}

/**
 * What a browser may count through the anonymous POST /api/metric: a share, the score quiz (start, done), an arrival
 * from a shared link, the Japa Grid's copy button, and a voice note this phone cannot play (vn:cantplay). Every other key is a server event: it reaches the table only
 * through bump(), so nobody can forge the /economy numbers, the retention tables or the Wrapped tallies.
 */
export function clientMetricKeyOk(k: unknown): k is string {
	if (!metricKeyOk(k) || k === 'score:signup') return false;
	if (k === 'grid:copy' || k === 'vn:cantplay') return true;
	const a = k.slice(0, k.indexOf(':'));
	return a === 'share' || a === 'score' || a === 'ref';
}

/** The game's calendar is Lagos time (UTC+1, no DST). */
export const lagosDay = (t: number) => new Date(t + LAGOS_UTC_OFFSET_MS).toISOString().slice(0, 10);
const lagosYear = (t: number) => new Date(t + LAGOS_UTC_OFFSET_MS).getUTCFullYear();
const DAY_MS = 86_400_000;
/** 'YYYY-MM-DD' plus n days */
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

const upsert = sqlite.prepare('INSERT INTO metrics (day, key, n) VALUES (?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET n = n + excluded.n');
const progressInsert = sqlite.prepare('INSERT OR IGNORE INTO progress_events (user_id, life, key, at) VALUES (?, ?, ?, ?)');
const tallyUpsert = sqlite.prepare('INSERT INTO tallies (user_id, year, key, n) VALUES (?, ?, ?, 1) ON CONFLICT(user_id, year, key) DO UPDATE SET n = n + 1');

/** `pe:<userId>:<life>:<key>:<at>`, from the engine's track() */
const PE_RE = /^pe:(\d{1,12}):(\d{1,12}):([a-z0-9_]{2,24}):(\d{1,15})$/;
/** `tl:<userId>:<key>`, from the engine's tally() */
const TL_RE = /^tl:(\d{1,12}):([A-Za-z0-9:]{2,40})$/;
/** `sum:<key>:<naira>` adds a whole naira amount to `<key>` (the stake per DAU guardrail) */
const SUM_RE = /^sum:(casino:staked|bet:staked):(\d{1,12})$/;

/**
 * Counts one event. Returns false (and counts nothing) for a key that is not on the allowlist.
 * `pe:` and `tl:` keys (Wave 0.1) carry the account and go to progress_events and tallies, never to `metrics`.
 */
export function bump(k: string, now = Date.now()): boolean {
	if (typeof k !== 'string') return false;
	if (k.startsWith('pe:')) {
		const m = PE_RE.exec(k);
		if (!m || !(PROGRESS_KEYS as readonly string[]).includes(m[3])) return false;
		const at = Number(m[4]);
		// a time from before Japa existed or from the future is a bug, not a step
		if (at < Date.UTC(2026, 0, 1) || at > now + DAY_MS) return false;
		progressInsert.run(Number(m[1]), Number(m[2]), m[3], at);
		return true;
	}
	if (k.startsWith('tl:')) {
		const m = TL_RE.exec(k);
		if (!m || !tallyKeyOk(m[2])) return false;
		tallyUpsert.run(Number(m[1]), lagosYear(now), m[2]);
		return true;
	}
	if (k.startsWith('sum:')) {
		const m = SUM_RE.exec(k);
		if (!m) return false;
		upsert.run(lagosDay(now), m[1], Number(m[2]));
		return true;
	}
	if (!metricKeyOk(k)) return false;
	upsert.run(lagosDay(now), k, 1);
	return true;
}

// ---------- Wave 0.1: active days (ROADMAP §4.1) ----------

/** a gap longer than this starts a new session; each gap adds to active_ms, capped (an idle tab does not count) */
export const SESSION_GAP_MS = 30 * 60_000;
export const ACTIVE_GAP_CAP_MS = 5 * 60_000;
/** page loads for the same account within this window are not written again (an action always is) */
const LOAD_COALESCE_MS = 60_000;
const activeUpsert = sqlite.prepare(`INSERT INTO active_days (user_id, day, first_at, last_at, actions, sessions, active_ms) VALUES (?, ?, ?, ?, ?, 1, 0)
	ON CONFLICT(user_id, day) DO UPDATE SET
		sessions = sessions + (CASE WHEN excluded.last_at - last_at > ${SESSION_GAP_MS} THEN 1 ELSE 0 END),
		active_ms = active_ms + (CASE WHEN excluded.last_at - last_at > ${SESSION_GAP_MS} THEN 0 ELSE MAX(0, MIN(excluded.last_at - last_at, ${ACTIVE_GAP_CAP_MS})) END),
		actions = actions + excluded.actions,
		last_at = MAX(last_at, excluded.last_at)`);
/** userId → when a page load was last written (most recent last; trimmed to a bound) */
const lastLoad = new Map<number, number>();
let warned = false;

/**
 * Wave 0.1: the account was active now. `acted`: an action ran (players.ts runAction); otherwise a page load
 * (loadPlayer, commitTick). Never throws: a metrics write must not cost a player an action.
 */
export function noteActive(userId: number, acted: boolean, now = Date.now()): void {
	try {
		if (!Number.isSafeInteger(userId) || userId <= 0) return;
		if (!acted) {
			const last = lastLoad.get(userId);
			if (last !== undefined && now >= last && now - last < LOAD_COALESCE_MS) return;
		}
		activeUpsert.run(userId, lagosDay(now), now, now, acted ? 1 : 0);
		lastLoad.delete(userId);
		lastLoad.set(userId, now);
		if (lastLoad.size > 20_000) lastLoad.delete(lastLoad.keys().next().value as number);
		prune(now);
	} catch (e) {
		if (!warned) console.error('[metrics] active_days write failed', e);
		warned = true;
	}
}

/** Owner question 13: per-user activity rows live 13 months, then roll into daily aggregates (no user) */
export const RETENTION_DAYS = 395;
let prunedDay = '';
/**
 * Rolls per-user rows older than 13 months into activity_daily and progress_daily, then deletes them; tallies go
 * once their Lagos year ended more than a month ago (Wrapped reads the year in December). Once a Lagos day per process.
 */
export function prune(now = Date.now(), force = false): void {
	const today = lagosDay(now);
	if (!force && prunedDay === today) return;
	prunedDay = today;
	const cutDay = lagosDay(now - RETENTION_DAYS * DAY_MS);
	const cutAt = Date.parse(`${cutDay}T00:00:00Z`) - LAGOS_UTC_OFFSET_MS;
	sqlite.transaction(() => {
		sqlite
			.prepare(
				`INSERT INTO activity_daily (day, users, actions, sessions, active_ms)
				 SELECT day, count(*), sum(actions), sum(sessions), sum(active_ms) FROM active_days WHERE day < ? GROUP BY day
				 ON CONFLICT(day) DO UPDATE SET users = users + excluded.users, actions = actions + excluded.actions, sessions = sessions + excluded.sessions, active_ms = active_ms + excluded.active_ms`
			)
			.run(cutDay);
		sqlite.prepare('DELETE FROM active_days WHERE day < ?').run(cutDay);
		sqlite
			.prepare(
				`INSERT INTO progress_daily (day, key, n)
				 SELECT date((at + ${LAGOS_UTC_OFFSET_MS}) / 1000, 'unixepoch'), key, count(*) FROM progress_events WHERE at < ? GROUP BY 1, 2
				 ON CONFLICT(day, key) DO UPDATE SET n = n + excluded.n`
			)
			.run(cutAt);
		sqlite.prepare('DELETE FROM progress_events WHERE at < ?').run(cutAt);
		sqlite.prepare('DELETE FROM tallies WHERE year < ?').run(lagosYear(now - 31 * DAY_MS));
		// place chats (PLACE-CHAT-SPEC §5.1): ended bans older than 180 days, the moderators' log older than a year
		const banCut = now - 180 * DAY_MS;
		sqlite.prepare('DELETE FROM chat_bans WHERE (lifted_at IS NOT NULL AND lifted_at < ?) OR (until IS NOT NULL AND until < ?)').run(banCut, banCut);
		sqlite.prepare('DELETE FROM mod_actions WHERE at < ?').run(now - 365 * DAY_MS);
	})();
}

/** An account deleted: its activity rows go at once (owner question 13). Nothing calls it yet: there is no account deletion. */
export function forgetUser(userId: number): void {
	sqlite.transaction(() => {
		for (const t of ['active_days', 'progress_events', 'tallies']) sqlite.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
	})();
}

// ---------- public, honest counts (Wave 0.4) ----------

/**
 * This week's lives started (every life, a new life after "Start over" included) and embassy letters (grants and
 * refusals), exact. The landing page shows them only at 50 or more (config shownCount); /economy shows them exact.
 */
export function publicWeek(now = Date.now()): { lives: number; letters: number } {
	const since = now - 7 * DAY_MS;
	const lives = (sqlite.prepare("SELECT count(*) AS n FROM (SELECT id AS life FROM players WHERE created_at >= ? UNION SELECT life FROM progress_events WHERE key = 'born' AND at >= ?)").get(since, since) as { n: number }).n;
	const letters = (sqlite.prepare("SELECT coalesce(sum(n), 0) AS n FROM metrics WHERE day >= ? AND (key LIKE 'w:granted:%' OR key LIKE 'w:refused:%')").get(lagosDay(now - 6 * DAY_MS)) as { n: number }).n;
	return { lives, letters };
}

export interface ShareWeek {
	shares: number;
	story: number;
	post: number;
	link: number;
	byKind: { kind: string; n: number }[];
	quizStarted: number;
	quizDone: number;
	quizByCountry: Record<string, number>;
	quizSignups: number;
	arrivals: number;
}

/** The last 7 Lagos days, today included. */
export function sharesThisWeek(now = Date.now()): ShareWeek {
	const rows = sqlite.prepare('SELECT key, SUM(n) AS n FROM metrics WHERE day >= ? GROUP BY key').all(lagosDay(now - 6 * 86_400_000)) as { key: string; n: number }[];
	const w: ShareWeek = { shares: 0, story: 0, post: 0, link: 0, byKind: [], quizStarted: 0, quizDone: 0, quizByCountry: {}, quizSignups: 0, arrivals: 0 };
	const kinds = new Map<string, number>();
	for (const { key, n } of rows) {
		const [a, b, c] = key.split(':');
		if (a === 'share') {
			w.shares += n;
			if (c === 'story' || c === 'post' || c === 'link') w[c] += n;
			kinds.set(b, (kinds.get(b) ?? 0) + n);
		} else if (key === 'score:start') w.quizStarted += n;
		else if (key === 'score:signup') w.quizSignups += n;
		else if (a === 'score' && b === 'done') {
			w.quizDone += n;
			w.quizByCountry[c] = (w.quizByCountry[c] ?? 0) + n;
		} else if (a === 'ref') w.arrivals += n;
	}
	w.byKind = [...kinds].map(([kind, n]) => ({ kind, n })).sort((x, y) => y.n - x.n);
	return w;
}

// ---------- the /admin Retention tab (ROADMAP §4.3): aggregates only, never per person ----------

/** a group smaller than this is never shown on its own: with 4 people a "rate" is somebody's diary */
export const MIN_GROUP = 5;
const median = (xs: number[]): number | null => {
	if (!xs.length) return null;
	const s = [...xs].sort((a, b) => a - b);
	const m = Math.floor(s.length / 2);
	return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const rate = (n: number, d: number): number | null => (d > 0 ? n / d : null);

export interface CohortRow {
	/** the cohort's first signup day (Lagos); a week cohort starts on Monday */
	from: string;
	size: number;
	/** share active N Lagos days after signup; null while the cohort is too young (or hidden: fewer than MIN_GROUP) */
	d: Record<'d1' | 'd3' | 'd7' | 'd14' | 'd30', number | null>;
}
export interface Retention {
	at: number;
	today: string;
	/** the first Lagos day with any active_days row: a rate that needs an earlier day is unknown, never 0 % */
	dataFrom: string | null;
	dau: { day: string; users: number }[];
	daily: CohortRow[];
	weekly: CohortRow[];
	bySource: { group: string; size: number; d1: number | null; d7: number | null }[];
	byStart: { group: string; size: number; d1: number | null; d7: number | null }[];
	curr: { day: string; current: number; back: number; rate: number | null }[];
	sessions: { playerDays: number; medianSessionMin: number | null; medianDayMin: number | null; sessionsPerDay: number | null; over2h: number | null };
	funnel: { lives: number; steps: { key: string; n: number; share: number | null; medianDays: number | null }[]; alarms: string[] };
	onboarding: { views: number; arrivals: number; signups: number; firstShift: number; d1: number | null };
	guardrails: { capped: number; cooloff: number; spins: number; bets: number; stakedNaira: number; dauAvg: number; stakePerDau: number | null; reportsPer1000: number | null };
	wrapped: { key: string; n: number }[];
	hiddenSmall: number;
}

const N_DAYS = [1, 3, 7, 14, 30] as const;

/** cohort rows for users created in [fromAt, toAt), grouped by `groupSql` (a Lagos day expression or a week start) */
function cohorts(groupSql: string, fromAt: number, today: string, dataFrom: string): { rows: CohortRow[]; hidden: number } {
	const sums = N_DAYS.map((n) => `sum(EXISTS(SELECT 1 FROM active_days a WHERE a.user_id = c.id AND a.day = date(c.d, '+${n} day'))) AS d${n}`).join(', ');
	const raw = sqlite
		.prepare(`WITH c AS (SELECT id, date((created_at + ${LAGOS_UTC_OFFSET_MS}) / 1000, 'unixepoch') AS d FROM users WHERE created_at >= ?)
			SELECT ${groupSql} AS g, min(c.d) AS first, max(c.d) AS last, count(*) AS size, ${sums} FROM c GROUP BY g ORDER BY g DESC`)
		.all(fromAt) as ({ g: string; first: string; last: string; size: number } & Record<string, number>)[];
	let hidden = 0;
	const rows = raw.map((r) => {
		const small = r.size < MIN_GROUP;
		if (small) hidden += r.size;
		const d = {} as CohortRow['d'];
		for (const n of N_DAYS) {
			// a cohort counts for day N only once its newest member is N days old, and only if day N of its oldest was recorded
			const mature = addDays(r.last, n) < today && addDays(r.first, n) >= dataFrom;
			d[`d${n}`] = small || !mature ? null : rate(r[`d${n}`], r.size);
		}
		return { from: r.g, size: r.size, d };
	});
	return { rows, hidden };
}

/** D1 and D7 by a grouping of new accounts (source, start), over the last 30 days; groups under MIN_GROUP are hidden */
function byGroup(groupSql: string, join: string, fromAt: number, today: string, dataFrom: string) {
	const rows = sqlite
		.prepare(`WITH c AS (SELECT u.id, date((u.created_at + ${LAGOS_UTC_OFFSET_MS}) / 1000, 'unixepoch') AS d, ${groupSql} AS g FROM users u ${join} WHERE u.created_at >= ?)
			SELECT g, count(*) AS size,
				sum(d < ? AND d >= ?) AS m1, sum(d < ? AND d >= ? AND EXISTS(SELECT 1 FROM active_days a WHERE a.user_id = c.id AND a.day = date(c.d, '+1 day'))) AS r1,
				sum(d < ? AND d >= ?) AS m7, sum(d < ? AND d >= ? AND EXISTS(SELECT 1 FROM active_days a WHERE a.user_id = c.id AND a.day = date(c.d, '+7 day'))) AS r7
			FROM c GROUP BY g ORDER BY size DESC`)
		.all(fromAt, addDays(today, -1), addDays(dataFrom, -1), addDays(today, -1), addDays(dataFrom, -1), addDays(today, -7), addDays(dataFrom, -7), addDays(today, -7), addDays(dataFrom, -7)) as { g: string | null; size: number; m1: number; r1: number; m7: number; r7: number }[];
	return rows
		.filter((r) => r.size >= MIN_GROUP)
		.map((r) => ({ group: r.g ?? 'direct', size: r.size, d1: r.m1 >= MIN_GROUP ? rate(r.r1, r.m1) : null, d7: r.m7 >= MIN_GROUP ? rate(r.r7, r.m7) : null }));
}

/** Everything the Retention tab shows. Runs a dozen indexed queries; the admin page caches nothing. */
export function retention(now = Date.now()): Retention {
	prune(now);
	const today = lagosDay(now);
	const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`) - LAGOS_UTC_OFFSET_MS;
	// before the first recorded day nothing is known: those rates show "–", not 0 % (activity_daily keeps rolled-up days)
	const first = (sqlite.prepare('SELECT min(d) AS d FROM (SELECT min(day) AS d FROM active_days UNION ALL SELECT min(day) FROM activity_daily)').get() as { d: string | null }).d;
	const dataFrom = first ?? addDays(today, 1);
	// DAU, last 14 Lagos days (today partial)
	const dauRows = sqlite.prepare('SELECT day, count(*) AS users FROM active_days WHERE day >= ? GROUP BY day ORDER BY day DESC').all(addDays(today, -13)) as { day: string; users: number }[];
	// cohorts: daily for 35 days, weekly (Monday starts) for 10 weeks
	const daily = cohorts('c.d', dayStart(addDays(today, -34)), today, dataFrom);
	const weekly = cohorts("date(c.d, '-' || ((strftime('%w', c.d) + 6) % 7) || ' days')", dayStart(addDays(today, -69)), today, dataFrom);
	const since30 = dayStart(addDays(today, -29));
	const bySource = byGroup("coalesce(u.source, 'direct')", '', since30, today, dataFrom);
	const byStart = byGroup("coalesce(json_extract(p.state, '$.start'), 'unknown')", 'LEFT JOIN players p ON p.user_id = u.id', since30, today, dataFrom);
	// CURR for the last 7 complete days: yesterday's current users (active then and on one of the 6 days before) back today
	const curr: Retention['curr'] = [];
	const currQ = sqlite.prepare(`SELECT count(*) AS cur, coalesce(sum(EXISTS(SELECT 1 FROM active_days t WHERE t.user_id = y.user_id AND t.day = ?)), 0) AS back
		FROM active_days y WHERE y.day = ? AND EXISTS(SELECT 1 FROM active_days w WHERE w.user_id = y.user_id AND w.day >= ? AND w.day < ?)`);
	for (let i = 1; i <= 7; i++) {
		const d = addDays(today, -i);
		const prev = addDays(d, -1);
		const r = currQ.get(d, prev, addDays(prev, -6), prev) as { cur: number; back: number };
		// "current" needs the 6 days before yesterday on record
		curr.push({ day: d, current: r.cur, back: r.back, rate: r.cur >= MIN_GROUP && addDays(prev, -6) >= dataFrom ? rate(r.back, r.cur) : null });
	}
	// sessions over the last 7 complete days
	const pd = sqlite.prepare('SELECT active_ms AS ms, sessions FROM active_days WHERE day >= ? AND day < ?').all(addDays(today, -7), today) as { ms: number; sessions: number }[];
	const enough = pd.length >= MIN_GROUP;
	const sessions = {
		playerDays: pd.length,
		medianSessionMin: enough ? median(pd.map((r) => r.ms / Math.max(1, r.sessions) / 60_000)) : null,
		medianDayMin: enough ? median(pd.map((r) => r.ms / 60_000)) : null,
		sessionsPerDay: enough ? pd.reduce((a, r) => a + r.sessions, 0) / pd.length : null,
		over2h: enough ? rate(pd.filter((r) => r.ms > 2 * 3_600_000).length, pd.length) : null
	};
	// the arc funnel: lives born in the last 30 days, each step's share and the median days from birth. Lives born before
	// Wave 0 first recorded a step are left out: their earlier steps were only seen (and dated) the day Wave 0 went live
	const live = (sqlite.prepare("SELECT min(at) AS t FROM progress_events WHERE key != 'born'").get() as { t: number | null }).t ?? now;
	const funnelFrom = Math.max(since30, live);
	const born = (sqlite.prepare("SELECT count(*) AS n FROM progress_events WHERE key = 'born' AND at >= ?").get(funnelFrom) as { n: number }).n;
	const steps = sqlite
		.prepare("SELECT e.key AS key, e.at - b.at AS dt FROM progress_events b JOIN progress_events e ON e.user_id = b.user_id AND e.life = b.life AND e.key != 'born' WHERE b.key = 'born' AND b.at >= ?")
		.all(funnelFrom) as { key: string; dt: number }[];
	const byKey = new Map<string, number[]>();
	for (const s of steps) {
		const xs = byKey.get(s.key) ?? [];
		xs.push(Math.max(0, s.dt) / DAY_MS);
		byKey.set(s.key, xs);
	}
	const funnelSteps = PROGRESS_KEYS.filter((k) => k !== 'born').map((key) => {
		const xs = byKey.get(key) ?? [];
		return { key, n: xs.length, share: born >= MIN_GROUP ? rate(xs.length, born) : null, medianDays: xs.length >= MIN_GROUP ? median(xs) : null };
	});
	const alarms: string[] = [];
	const step = (k: string) => funnelSteps.find((s) => s.key === k);
	// signup to first shift, over lives at least a day old (a life born a minute ago has not had the chance)
	const dayOld = sqlite
		.prepare("SELECT count(*) AS n, coalesce(sum(EXISTS(SELECT 1 FROM progress_events e WHERE e.user_id = b.user_id AND e.life = b.life AND e.key = 'shift1')), 0) AS s FROM progress_events b WHERE b.key = 'born' AND b.at >= ? AND b.at < ?")
		.get(funnelFrom, now - DAY_MS) as { n: number; s: number };
	if (dayOld.n >= MIN_GROUP && dayOld.s / dayOld.n < 0.7) alarms.push(`Signup to first shift is ${Math.round((dayOld.s / dayOld.n) * 100)} % of lives a day old or more (alarm under 70 %).`);
	const applied = step('visa_applied')?.medianDays;
	if (applied !== null && applied !== undefined && applied > 10) alarms.push(`Median signup to first visa application is ${applied.toFixed(1)} days (alarm over 10).`);
	const landed = step('landed')?.medianDays;
	if (landed !== null && landed !== undefined) alarms.push(`Median day of landing: ${landed.toFixed(1)} (watch).`);
	// onboarding, last 7 days
	const week = addDays(today, -6);
	const sumKeys = (where: string, ...args: unknown[]) => (sqlite.prepare(`SELECT coalesce(sum(n), 0) AS n FROM metrics WHERE day >= ? AND ${where}`).get(week, ...args) as { n: number }).n;
	const since7 = dayStart(week);
	const signups = (sqlite.prepare('SELECT count(*) AS n FROM users WHERE created_at >= ?').get(since7) as { n: number }).n;
	const firstShift = (sqlite.prepare("SELECT count(*) AS n FROM progress_events b WHERE b.key = 'born' AND b.at >= ? AND EXISTS(SELECT 1 FROM progress_events e WHERE e.user_id = b.user_id AND e.life = b.life AND e.key = 'shift1')").get(Math.max(since7, live)) as { n: number }).n;
	const d1q = sqlite
		.prepare(`SELECT count(*) AS m, coalesce(sum(EXISTS(SELECT 1 FROM active_days a WHERE a.user_id = u.id AND a.day = date((u.created_at + ${LAGOS_UTC_OFFSET_MS}) / 1000, 'unixepoch', '+1 day'))), 0) AS r
			FROM users u WHERE u.created_at >= ? AND date((u.created_at + ${LAGOS_UTC_OFFSET_MS}) / 1000, 'unixepoch') < ?`)
		.get(Math.max(since7, dayStart(addDays(dataFrom, -1))), addDays(today, -1)) as { m: number; r: number };
	const onboarding = { views: sumKeys("key = 'view:landing'"), arrivals: sumKeys("key LIKE 'ref:%'"), signups, firstShift, d1: d1q.m >= MIN_GROUP ? rate(d1q.r, d1q.m) : null };
	// guardrails, last 7 complete days
	const g7 = addDays(today, -7);
	const gsum = (key: string) => (sqlite.prepare('SELECT coalesce(sum(n), 0) AS n FROM metrics WHERE day >= ? AND day < ? AND key = ?').get(g7, today, key) as { n: number }).n;
	const dauAvg = (sqlite.prepare('SELECT count(*) * 1.0 / 7 AS n FROM active_days WHERE day >= ? AND day < ?').get(g7, today) as { n: number }).n;
	const stakedNaira = gsum('casino:staked') + gsum('bet:staked');
	const reports = (sqlite.prepare('SELECT count(*) AS n FROM chat_reports WHERE at >= ? AND at < ?').get(dayStart(g7), dayStart(today)) as { n: number }).n;
	const guardrails = {
		capped: gsum('casino:capped'),
		cooloff: gsum('casino:cooloff'),
		spins: gsum('casino:spin'),
		bets: gsum('bet:placed'),
		stakedNaira,
		dauAvg,
		stakePerDau: dauAvg >= 1 ? stakedNaira / 7 / dauAvg : null,
		reportsPer1000: dauAvg >= 1 ? (reports / 7 / dauAvg) * 1000 : null
	};
	// Wrapped counters, the world's last 7 days
	const wrapped = sqlite.prepare("SELECT substr(key, 3) AS key, sum(n) AS n FROM metrics WHERE day >= ? AND key LIKE 'w:%' GROUP BY key ORDER BY n DESC LIMIT 40").all(week) as { key: string; n: number }[];
	return {
		at: now,
		today,
		dataFrom: first,
		dau: dauRows,
		daily: daily.rows,
		weekly: weekly.rows,
		bySource,
		byStart,
		curr,
		sessions,
		funnel: { lives: born, steps: funnelSteps, alarms },
		onboarding,
		guardrails,
		wrapped,
		hiddenSmall: daily.hidden
	};
}
