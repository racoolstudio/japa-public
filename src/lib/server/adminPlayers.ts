/**
 * /admin/players: the owner's user management. Search, a player's page, and six actions. Every request under /admin has already
 * passed Cloudflare Access and the 12-hour step-up (hooks.server.ts), and the routes 404 for anyone who is not an admin; this
 * file is the rules behind them and runs against a scratch database in scripts/admin-players-rules.ts.
 *
 * - Search: a handle or an email, a prefix, any case; an email is also matched in its normalised form (emailKey.ts: "+tag"
 *   dropped, Gmail dots folded). 20 results, newest account first.
 * - Viewing a player's page is itself a row in mod_actions ('player-view': who, whom, when; at most one per admin and player
 *   per 30 s, so a reload after an action is not a second look). The note never holds the handle.
 * - Actions, each needing a confirm and a reason (5 to 200 characters), each a mod_actions row with before and after in plain
 *   words, and no password, link or token in any note:
 *     BAN from the game and UNBAN (gameBan.ts; auth.ts refuses the account at every way in; a ban ends every session),
 *     LOG OUT EVERYWHERE, SEND PASSWORD RESET (passwordReset.ts sendResetTo: its own per-account limits and mail),
 *     FIX CASH (a signed amount in the player's currency, through players.ts withPlayer so the tick, the gift lock and the
 *     score hold; at most +-500,000 naira or its equivalent per action and +-2,000,000 a day per player, summed from the log;
 *     never below 0; a feed line "Adjusted by Japa support: <reason>"),
 *     ERASE ACCOUNT (the handle typed to confirm; deletes the user, sessions, push, the save and everything keyed to it; place-chat
 *     content through placechat/mod.ts's own erase; DMs they sent read 'deleted'; every older log row about the account is
 *     removed and the one thing kept is the mod_actions entry, with a hash of the handle, never the handle).
 * - Admin accounts: no ban, no log-out, no erase, no cash fix (admin stays server-only by design). The password reset is the
 *   one action open on an admin. There is no "make admin" here, or anywhere in the UI.
 */
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema, sqlite } from './db/index.ts';
import { adminEmails, normalizeEmail, validEmail } from './auth.ts';
import './emailKey.ts';
import './moderation.ts';
import './googleStore.ts';
import { logAdmin } from './adminLog.ts';
import { dropBan, gameBanOf, putBan, SUPPORT_EMAIL } from './gameBan.ts';
import { forgetPushForUser } from './push.ts';
import { sendResetTo } from './passwordReset.ts';
import { insertFeed, rowToState, withPlayer } from './players.ts';
import { statusLine } from './chat.ts';
import { placeStore } from './placechat/index.ts';
import { eraseAccount as erasePlaceChat } from './placechat/mod.ts';
import { st as placeSt } from './placechat/store.ts';
import { ABROAD_HOUSING, ABROAD_JOBS, DESTS, NG_CITY_INFO, NG_JOBS } from '#lib/game/config.ts';
import { ageAnswered, computeScore, fmtMoney, fromNaira, isAdult, netWorthNaira, toNaira } from '#lib/game/engine.ts';
import { atLabel } from '#lib/game/location.ts';
import { GameError, type City, type PlayerState } from '#lib/game/types.ts';
import { ledgerMark } from '#lib/game/ledger.ts';
import { eraseLedger, scrubFundsNames } from './ledger.ts';

// ---------------------------------------------------------------- the limits, in one place

const DAY = 86_400_000;
export const LIMITS = {
	/** a reason is required for every action: it goes in the log (and, for a ban and a cash fix, the player sees it) */
	reasonMin: 5,
	reasonMax: 200,
	/** results per search, and the shortest query */
	searchMax: 20,
	searchMin: 2,
	/** the most one cash fix may move, in naira (or its equivalent in the player's currency), plus or minus */
	cashPerActionNaira: 500_000,
	/** the most that may be moved for one player in any 24 hours, plus and minus added together, in naira */
	cashPerDayNaira: 2_000_000,
	cashWindowMs: DAY,
	/** one look at a player's page per admin and player in this window is logged (a reload after an action is not a second look) */
	viewDedupeMs: 30_000
} as const;

export type Result = { ok: string } | { error: string };
const err = (error: string): { error: string } => ({ error });

// ---------------------------------------------------------------- small helpers

const qUser = sqlite.prepare(
	'SELECT id, handle, email, email_claim AS claim, email_key AS emailKey, verified, is_admin AS isAdmin, password_hash AS pw, google_sub AS sub, created_at AS createdAt, last_seen_at AS lastSeenAt FROM users WHERE id = ?'
);
interface UserRow {
	id: number;
	handle: string;
	email: string;
	claim: string | null;
	emailKey: string | null;
	verified: number;
	isAdmin: number;
	pw: string;
	sub: string | null;
	createdAt: number;
	lastSeenAt: number;
}
const userOf = (id: number): UserRow | null => (Number.isSafeInteger(id) && id > 0 ? ((qUser.get(id) as UserRow | undefined) ?? null) : null);

/** an admin the way userFromCookies sees one: the flag, or a verified address on ADMIN_EMAILS */
export const isAdminAccount = (userId: number): boolean => {
	const u = userOf(userId);
	return !!u && (u.isAdmin === 1 || (u.verified === 1 && adminEmails().includes(u.email.toLowerCase())));
};

/** a reason: control and invisible characters out, spaces folded, 5 to 200 characters */
export function cleanReason(raw: unknown): { reason: string } | { error: string } {
	const r = String(raw ?? '').replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim();
	if (r.length < LIMITS.reasonMin) return { error: `Give a reason (at least ${LIMITS.reasonMin} characters). It goes in the moderators' log.` };
	if (r.length > LIMITS.reasonMax) return { error: `The reason is too long (${LIMITS.reasonMax} characters at most).` };
	return { reason: r };
}
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `text` with every (case-insensitive) occurrence of each secret replaced */
// longest first: an address that contains the handle is taken out whole, not as a handle and a stray domain
const scrub = (text: string, secrets: string[], mark: string) =>
	[...new Set(secrets.filter((s) => s.length >= 3))].sort((a, b) => b.length - a.length).reduce((t, s) => t.replace(new RegExp(escRe(s), 'gi'), mark), text);

/**
 * A name taken out of someone else's text (another player's feed line, another row of the moderators' log) only where it is
 * really the name: `@handle` as a whole mention (never inside a longer handle such as @outlaw for @out, never a bare word such
 * as "out" or "000" in "logged out" or "+50000000"), and the address as a whole address. The sentence's own full stop after an
 * address is not part of it.
 */
const mentionRe = (handle: string) => new RegExp(`(?<![A-Za-z0-9_])@${escRe(handle)}(?![A-Za-z0-9_])`, 'gi');
const addressRe = (email: string) => new RegExp(`(?<![A-Za-z0-9._%+-])${escRe(email)}(?![A-Za-z0-9_-]|\\.[A-Za-z0-9])`, 'gi');
export function unname(text: string, handles: string[], emails: string[], handleMark: string, addressMark: string): string {
	let t = text;
	for (const e of emails) t = t.replace(addressRe(e), addressMark);
	for (const h of handles) t = t.replace(mentionRe(h), handleMark);
	return t;
}

const LABEL: Record<string, string> = {
	'player-view': 'Opened the page',
	'game-ban': 'Banned from the game',
	'game-unban': 'Unbanned',
	'logout-all': 'Logged out everywhere',
	'player-reset': 'Sent a password reset',
	'cash-fix': 'Fixed cash',
	'account-erase': 'Erased the account'
};
export const PLAYER_ACTIONS = Object.keys(LABEL);
export const actionLabel = (a: string): string => LABEL[a] ?? a;

// ---------------------------------------------------------------- search

export interface Hit {
	id: number;
	handle: string;
	email: string;
	emailClaim: string | null;
	createdAt: number;
	verified: boolean;
	isAdmin: boolean;
	banned: boolean;
	city: string | null;
}

const SEARCH_SQL = (withClaim: boolean) => `
SELECT u.id AS id, u.handle AS handle, u.email AS email, u.email_claim AS emailClaim, u.created_at AS createdAt, u.verified AS verified, u.is_admin AS isAdmin,
       (SELECT 1 FROM game_bans b WHERE b.user_id = u.id) AS banned, p.city AS city
FROM users u LEFT JOIN players p ON p.user_id = u.id
WHERE u.id IN (
  SELECT id FROM users WHERE lower(handle) >= @t AND lower(handle) < @hi
  UNION SELECT id FROM users WHERE email >= @t AND email < @hi
  UNION SELECT id FROM users WHERE email_key >= @k AND email_key < @khi${withClaim ? '\n  UNION SELECT id FROM users WHERE lower(email_claim) = @t' : ''}
)
ORDER BY u.created_at DESC, u.id DESC LIMIT @n`;
const qSearch = sqlite.prepare(SEARCH_SQL(false));
const qSearchClaim = sqlite.prepare(SEARCH_SQL(true));

/** the typed query, cleaned: no leading @, lower case, 80 characters at most */
export const searchTerm = (raw: unknown): string => String(raw ?? '').replace(/^\s*@/, '').trim().toLowerCase().slice(0, 80);

/**
 * Accounts whose handle or email starts with the query (case-insensitive; an email also by its normalised form), newest first,
 * at most 20. Ranges on the indexes (users_handle_lower, users.email, users_email_key), never LIKE. A full address is also looked
 * up among the addresses a placeholder account typed at signup (email_claim: an inbox that already had an account).
 */
export function searchPlayers(raw: unknown): Hit[] {
	const t = searchTerm(raw);
	if (t.length < LIMITS.searchMin) return [];
	const k = normalizeEmail(t);
	const args = { t, hi: `${t}\u{10FFFF}`, k, khi: `${k}\u{10FFFF}`, n: LIMITS.searchMax };
	const rows = (validEmail(t) ? qSearchClaim : qSearch).all(args) as (Omit<Hit, 'verified' | 'isAdmin' | 'banned'> & { verified: number; isAdmin: number; banned: number | null })[];
	return rows.map((r) => ({ ...r, city: r.city ? cityLabel(r.city) : null, verified: r.verified === 1, isAdmin: r.isAdmin === 1, banned: !!r.banned }));
}

// ---------------------------------------------------------------- the player's page

export interface Line {
	id: number;
	at: number;
	admin: string | null;
	action: string;
	label: string;
	note: string | null;
}
export interface PlayerView {
	id: number;
	handle: string;
	email: string;
	emailClaim: string | null;
	joinedAt: number;
	lastSeenAt: number;
	verified: boolean;
	signIn: string;
	isAdmin: boolean;
	banned: { reason: string; at: number; by: string | null } | null;
	age: string;
	player: null | {
		id: number;
		phase: string;
		city: string;
		where: string;
		job: string;
		level: number;
		currency: string;
		cash: string;
		savings: string;
		netWorth: string;
		stamps: string[];
		shift: string;
		housing: string;
		tickedAt: number;
	};
	playerError: string | null;
	chatBans: { id: number; scope: string; reason: string; until: number | null; by: string | null; at: number }[];
	mutedBy: number;
	blockedBy: number;
	reports: { chat: number; chatOpen: number; recent: { reason: string; at: number }[]; immigration: number; place: number | null };
	actions: Line[];
	views: { admin: string | null; at: number }[];
	cash: { symbol: string; perAction: string; perDay: string; usedToday: string; leftToday: string } | null;
}

const cityLabel = (c: string): string => (Object.hasOwn(NG_CITY_INFO, c) ? NG_CITY_INFO[c as keyof typeof NG_CITY_INFO].name : (Object.values(DESTS).find((d) => d.city === c)?.cityName ?? c));
const SYMBOL: Record<string, string> = { NGN: '₦', GBP: '£', CAD: 'C$', USD: '$' };

const qBans = sqlite.prepare(
	`SELECT b.id AS id, b.scope AS scope, b.reason AS reason, b.until AS until, u.handle AS by, b.at AS at FROM chat_bans b LEFT JOIN users u ON u.id = b.by_user_id
	 WHERE b.user_id = ? AND b.lifted_at IS NULL AND (b.until IS NULL OR b.until > ?) ORDER BY b.id DESC LIMIT 20`
);
const qChatReports = sqlite.prepare('SELECT count(*) AS n, coalesce(sum(CASE WHEN resolved_at IS NULL THEN 1 ELSE 0 END), 0) AS open FROM chat_reports WHERE target_id = ?');
const qChatReasons = sqlite.prepare('SELECT reason, at FROM chat_reports WHERE target_id = ? ORDER BY id DESC LIMIT 5');
const qMutedBy = sqlite.prepare('SELECT count(*) AS n FROM chat_mutes WHERE muted_id = ?');
const qBlockedBy = sqlite.prepare('SELECT count(*) AS n FROM blocks WHERE blocked_id = ?');
const qImmigration = sqlite.prepare('SELECT count(*) AS n FROM reports WHERE target_id = ?');
const qActionsOn = sqlite.prepare(
	`SELECT a.id AS id, a.at AS at, CASE WHEN a.admin_user_id = 0 THEN NULL ELSE ua.handle END AS admin, a.action AS action, a.note AS note
	 FROM mod_actions a LEFT JOIN users ua ON ua.id = a.admin_user_id WHERE a.target_user_id = ? AND a.action != 'player-view' ORDER BY a.id DESC LIMIT 15`
);
const qViews = sqlite.prepare(
	`SELECT ua.handle AS admin, a.at AS at FROM mod_actions a LEFT JOIN users ua ON ua.id = a.admin_user_id WHERE a.target_user_id = ? AND a.action = 'player-view' ORDER BY a.id DESC LIMIT 6`
);

/** naira minor already moved (plus and minus added) for this player in the last 24 hours, read from the log's own references */
export function cashUsedNaira(userId: number, now: number): number {
	const rows = sqlite.prepare("SELECT case_ref AS ref FROM mod_actions WHERE action = 'cash-fix' AND target_user_id = ? AND at > ?").all(userId, now - LIMITS.cashWindowMs) as { ref: string | null }[];
	let sum = 0;
	for (const r of rows) {
		const m = /^cash:[+-](\d+)$/.exec(r.ref ?? '');
		if (m) sum += Number(m[1]);
	}
	return sum;
}

/**
 * Support credit still with the player, in naira minor: every cash fix that added money minus every one that took money back, from
 * the log's own references, never below 0. A fix that takes money back releases this much of the gift lock, so correcting a
 * mistaken credit leaves the player as they were (the lock is only ever raised by the credit itself).
 */
export function supportCreditNaira(userId: number): number {
	const rows = sqlite.prepare("SELECT case_ref AS ref FROM mod_actions WHERE action = 'cash-fix' AND target_user_id = ?").all(userId) as { ref: string | null }[];
	let sum = 0;
	for (const r of rows) {
		const m = /^cash:([+-])(\d+)$/.exec(r.ref ?? '');
		if (m) sum += m[1] === '+' ? Number(m[2]) : -Number(m[2]);
	}
	return Math.max(0, sum);
}

const jobName = (p: Pick<PlayerState, 'city'>, key: string): string => (Object.hasOwn(NG_JOBS, key) ? NG_JOBS[key].name : (ABROAD_JOBS[p.city]?.[key]?.name ?? key));

function playerPart(userId: number, now: number): { player: PlayerView['player']; error: string | null; age: string; cur: string | null } {
	const row = db.select().from(schema.players).where(eq(schema.players.userId, userId)).get();
	if (!row) return { player: null, error: null, age: 'not asked yet', cur: null };
	try {
		const p = rowToState(row);
		const age = !ageAnswered(p) ? 'not asked yet' : isAdult(p, now) ? '18 or over' : `under 18 until ${lagos(p.cooldowns.adultAt)}`;
		const nw = netWorthNaira(p, now);
		const shift = p.shift ? `${jobName(p, p.shift.job)}, ends ${lagos(p.shift.endsAt)}, pays ${fmtMoney(p.shift.pay, (p.shift.cur ?? p.currency) as PlayerState['currency'])}` : 'none';
		return {
			age,
			cur: p.currency,
			error: null,
			player: {
				id: row.id,
				phase: p.phase,
				city: cityLabel(p.city),
				where: atLabel(p, now).replace(/^\S+\s/, ''),
				job: statusLine(p),
				level: p.jobLevel ?? 1,
				currency: p.currency,
				cash: fmtMoney(p.cash, p.currency),
				savings: fmtMoney(p.savings, p.currency),
				netWorth: p.currency === 'NGN' ? fmtMoney(nw, 'NGN') : `${fmtMoney(nw, 'NGN')} (${fmtMoney(fromNaira(nw, p.currency, now), p.currency)})`,
				stamps: (p.stamps ?? []).map((c: City) => cityLabel(c)),
				shift,
				housing: ABROAD_HOUSING[p.city]?.[p.housing]?.name ?? p.housing,
				tickedAt: row.lastTickAt
			}
		};
	} catch (e) {
		console.error('[admin players] a save could not be read', (e as Error).message);
		return { player: null, error: 'This player\'s save could not be read. Their account details above are fine.', age: 'unknown', cur: null };
	}
}
const lagos = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });

/** everything the player's page shows, or null when there is no such account. Reads only (a save that predates rooms may be migrated, as for any read). */
export function playerView(userId: number, now = Date.now()): PlayerView | null {
	const u = userOf(userId);
	if (!u) return null;
	const ban = gameBanOf(userId);
	const part = playerPart(userId, now);
	const pid = part.player?.id ?? (db.select({ id: schema.players.id }).from(schema.players).where(eq(schema.players.userId, userId)).get()?.id ?? 0);
	const rep = (qChatReports.get(pid) as { n: number; open: number }) ?? { n: 0, open: 0 };
	let place: number | null = null;
	try {
		place = (placeSt(placeStore(), 'SELECT count(*) AS n FROM pc_cases WHERE author_user_id = ?').get(userId) as { n: number }).n;
	} catch {
		place = null;
	}
	const used = cashUsedNaira(userId, now);
	const perDay = LIMITS.cashPerDayNaira * 100;
	return {
		id: u.id,
		handle: u.handle,
		email: u.email,
		emailClaim: u.claim,
		joinedAt: u.createdAt,
		lastSeenAt: Math.max(u.lastSeenAt, part.player?.tickedAt ?? 0),
		verified: u.verified === 1,
		signIn: u.pw === '' ? 'Google only' : u.sub ? 'Password and Google' : 'Password',
		isAdmin: isAdminAccount(userId),
		banned: ban ? { reason: ban.reason, at: ban.at, by: (userOf(ban.byUserId)?.handle ?? null) } : null,
		age: part.age,
		player: part.player,
		playerError: part.error,
		chatBans: qBans.all(userId, now) as PlayerView['chatBans'],
		mutedBy: (qMutedBy.get(pid) as { n: number }).n,
		blockedBy: (qBlockedBy.get(pid) as { n: number }).n,
		reports: { chat: rep.n, chatOpen: rep.open, recent: qChatReasons.all(pid) as { reason: string; at: number }[], immigration: (qImmigration.get(pid) as { n: number }).n, place },
		actions: (qActionsOn.all(userId) as Omit<Line, 'label'>[]).map((r) => ({ ...r, label: actionLabel(r.action) })),
		views: qViews.all(userId) as PlayerView['views'],
		cash: part.cur
			? {
					symbol: SYMBOL[part.cur] ?? '',
					perAction: fmtMoney(LIMITS.cashPerActionNaira * 100, 'NGN'),
					perDay: fmtMoney(perDay, 'NGN'),
					usedToday: fmtMoney(used, 'NGN'),
					leftToday: fmtMoney(Math.max(0, perDay - used), 'NGN')
				}
			: null
	};
}

/** one row in the log for opening a player's page: who, whom, when (never the handle); skipped when the same admin looked in the last 30 s */
export function logView(adminId: number, userId: number, now = Date.now()): boolean {
	const recent = sqlite.prepare("SELECT 1 FROM mod_actions WHERE action = 'player-view' AND admin_user_id = ? AND target_user_id = ? AND at > ? LIMIT 1").get(adminId, userId, now - LIMITS.viewDedupeMs);
	if (recent) return false;
	logAdmin(adminId, 'player-view', userId, null, null, now);
	return true;
}

/** the newest admin actions on any player, for the list page */
export function recentPlayerActions(limit = 15): (Line & { target: string | null })[] {
	const names = PLAYER_ACTIONS.filter((a) => a !== 'player-view');
	const rows = sqlite
		.prepare(
			`SELECT a.id AS id, a.at AS at, CASE WHEN a.admin_user_id = 0 THEN NULL ELSE ua.handle END AS admin, a.action AS action, a.note AS note, ut.handle AS target
			 FROM mod_actions a LEFT JOIN users ua ON ua.id = a.admin_user_id LEFT JOIN users ut ON ut.id = a.target_user_id
			 WHERE a.action IN (${names.map(() => '?').join(',')}) ORDER BY a.id DESC LIMIT ?`
		)
		.all(...names, Math.max(1, Math.min(100, limit))) as (Omit<Line, 'label'> & { target: string | null })[];
	return rows.map((r) => ({ ...r, label: actionLabel(r.action) }));
}

// ---------------------------------------------------------------- the actions

const qDelSessions = sqlite.prepare('DELETE FROM sessions WHERE user_id = ?');

/** ends the account's sessions and push alerts; the counts */
function endSessions(userId: number): { sessions: number; push: number } {
	return { sessions: qDelSessions.run(userId).changes, push: forgetPushForUser(userId) };
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** the checks every action shares: a confirm, a reason, the account */
function prep(userId: number, confirm: boolean, rawReason: unknown): { u: UserRow; reason: string } | { error: string } {
	if (!confirm) return err('Confirm first: press the button that starts with "Yes".');
	const r = cleanReason(rawReason);
	if ('error' in r) return r;
	const u = userOf(userId);
	if (!u) return err('No such player.');
	return { u, reason: r.reason };
}
const ADMIN_NOTE = 'That is an admin account. Admin is managed on the server, not here.';

/** BAN from the game: cannot log in or play, every session ends, and the ban page shows the reason and the support address */
export function banPlayer(adminId: number, userId: number, rawReason: unknown, confirm: boolean, now = Date.now()): Result {
	const c = prep(userId, confirm, rawReason);
	if ('error' in c) return c;
	if (isAdminAccount(userId)) return err(ADMIN_NOTE);
	return sqlite.transaction((): Result => {
		if (!putBan(userId, c.reason, adminId, now)) return err('That player is already banned.');
		const e = endSessions(userId);
		logAdmin(adminId, 'game-ban', userId, null, `not banned -> banned; ${plural(e.sessions, 'session')} and ${plural(e.push, 'push alert')} ended: ${c.reason}`, now);
		return { ok: `Banned @${c.u.handle}. ${plural(e.sessions, 'session')} ended. They see the ban page with your reason and ${SUPPORT_EMAIL}.` };
	})();
}

/** UNBAN: the account can log in again (it has no session until it does) */
export function unbanPlayer(adminId: number, userId: number, rawReason: unknown, confirm: boolean, now = Date.now()): Result {
	const c = prep(userId, confirm, rawReason);
	if ('error' in c) return c;
	return sqlite.transaction((): Result => {
		const ban = gameBanOf(userId);
		if (!ban || !dropBan(userId)) return err('That player is not banned.');
		logAdmin(adminId, 'game-unban', userId, null, `banned (was: ${ban.reason.slice(0, 50)}) -> not banned: ${c.reason}`, now);
		return { ok: `Unbanned @${c.u.handle}. They can log in again.` };
	})();
}

/** LOG OUT EVERYWHERE: every session and push alert of the account ends (the admin's own browser is untouched) */
export function logoutEverywhere(adminId: number, userId: number, rawReason: unknown, confirm: boolean, now = Date.now()): Result {
	const c = prep(userId, confirm, rawReason);
	if ('error' in c) return c;
	if (isAdminAccount(userId)) return err(ADMIN_NOTE);
	return sqlite.transaction((): Result => {
		const e = endSessions(userId);
		logAdmin(adminId, 'logout-all', userId, null, `${plural(e.sessions, 'session')} -> 0; ${plural(e.push, 'push alert')} ended: ${c.reason}`, now);
		return { ok: `@${c.u.handle} is logged out everywhere (${plural(e.sessions, 'session')} ended). They log in again with their password.` };
	})();
}

/**
 * SEND PASSWORD RESET: the same link and mail as "Forgot password?" (passwordReset.ts sendResetTo), under the same per-account
 * limits (3 an hour, 6 a day, shared with the player's own asks). Awaits the mail so the answer says whether it went.
 */
export async function sendReset(adminId: number, userId: number, rawReason: unknown, confirm: boolean, origin: string, now = Date.now()): Promise<Result> {
	const c = prep(userId, confirm, rawReason);
	if ('error' in c) return c;
	const r = sendResetTo({ id: userId, handle: c.u.handle, email: c.u.email }, origin, now);
	if (r.outcome === 'no-address') {
		logAdmin(adminId, 'player-reset', userId, null, `not sent: no address we can mail: ${c.reason}`, now);
		return err('That account has no address we can mail (it signed up on an inbox that already had an account).');
	}
	if (r.outcome === 'held') {
		logAdmin(adminId, 'player-reset', userId, null, `not sent: this account's links for the hour or day are used up: ${c.reason}`, now);
		return err('That account has had its reset links for now (3 an hour, 6 a day, the player\'s own asks count). Try again later.');
	}
	const sent = await (r.mail ?? Promise.resolve(false));
	logAdmin(adminId, 'player-reset', userId, null, sent ? `link mailed to the account's address (30 minutes, works once): ${c.reason}` : `link made but the mail service did not take it: ${c.reason}`, Date.now());
	return sent ? { ok: `Reset link sent to ${c.u.email}. It works once and lasts 30 minutes.` } : err('The link was made but the mail service did not take it. Try again in a few minutes.');
}

/** a signed amount: "+5000", "-2,500.50", "−300" (a real minus sign is fine); the sign is required so a direction is never a guess */
export function parseSigned(raw: unknown, currency: string): { minor: number } | { error: string } {
	const s = String(raw ?? '').trim().replace(/[,\s_]/g, '').replace(/^\u2212/, '-');
	const m = /^([+-])(\d{1,9})(?:\.(\d{1,2}))?$/.exec(s);
	if (!m) return err('Type the amount with a sign: +5000 adds cash, -5000 takes it away. Digits only, at most two decimals.');
	if (m[3] !== undefined && currency === 'NGN') return err('Naira has no kobo here: type a whole number of naira.');
	const abs = Number(m[2]) * 100 + Number(`${m[3] ?? ''}00`.slice(0, 2));
	if (abs === 0) return err('That is zero. Type an amount above zero.');
	return { minor: m[1] === '-' ? -abs : abs };
}

/**
 * FIX CASH through the engine's own money path (players.ts withPlayer: the player is ticked first, the gift lock and the score
 * are kept, the whole thing is one transaction with its log row). `cur` is the currency the admin saw: if the player's
 * has changed since (a flight), nothing moves. Positive amounts are locked as a gift like any other money given to a player
 * (moneyRules.ts), so support credit spends but cannot be sent on to other players.
 */
export function fixCash(adminId: number, userId: number, rawAmount: unknown, cur: unknown, rawReason: unknown, confirm: boolean, now = Date.now()): Result {
	const c = prep(userId, confirm, rawReason);
	if ('error' in c) return c;
	if (userId === adminId) return err('Not on your own account.');
	if (isAdminAccount(userId)) return err(ADMIN_NOTE);
	const hasPlayer = !!db.select({ id: schema.players.id }).from(schema.players).where(eq(schema.players.userId, userId)).get();
	if (!hasPlayer) return err('That account has no game save to fix.');
	try {
		const out = withPlayer(
			userId,
			(p, ctx) => {
				if (p.currency !== String(cur ?? '')) throw new GameError(`Their money is in ${p.currency} now, not ${String(cur ?? '').slice(0, 3)}. Reload the page and check it.`);
				const a = parseSigned(rawAmount, p.currency);
				if ('error' in a) throw new GameError(a.error);
				const worth = toNaira(Math.abs(a.minor), p.currency, ctx.now);
				const cap = LIMITS.cashPerActionNaira * 100;
				if (worth > cap) throw new GameError(`That is about ${fmtMoney(worth, 'NGN')}. One fix can move at most ${fmtMoney(cap, 'NGN')} (or its equivalent in their currency), plus or minus.`);
				const used = cashUsedNaira(userId, ctx.now);
				const day = LIMITS.cashPerDayNaira * 100;
				if (used + worth > day)
					throw new GameError(`Limit for this player: ${fmtMoney(day, 'NGN')} of fixes in 24 hours, plus and minus together. ${fmtMoney(used, 'NGN')} is used, so at most ${fmtMoney(Math.max(0, day - used), 'NGN')} more.`);
				if (p.cash + a.minor < 0) throw new GameError(`Their cash is ${fmtMoney(p.cash, p.currency)}. You can take at most that much: cash never goes below zero.`);
				const before = p.cash;
				p.cash += a.minor;
				// the statement shows a support fix as the bank's own correction (the reason stays in the feed and the log)
				ledgerMark(p, ctx.now, 'fix', 'Correction by Japa support');
				// taking support money back releases the lock that money raised (never more than the credit still outstanding)
				if (a.minor < 0) p.giftLock = Math.max(0, Math.round((p.giftLock ?? 0) - Math.min(worth, supportCreditNaira(userId))));
				p.score = computeScore(p, ctx.now);
				insertFeed(db, p.id, [{ kind: 'money', text: `Adjusted by Japa support: ${c.reason}` }], ctx.now);
				const sign = a.minor < 0 ? '-' : '+';
				const eqText = p.currency === 'NGN' ? '' : `, about ${fmtMoney(worth, 'NGN')}`;
				logAdmin(adminId, 'cash-fix', userId, `cash:${sign}${worth}`, `cash ${fmtMoney(before, p.currency)} -> ${fmtMoney(p.cash, p.currency)} (${sign}${fmtMoney(Math.abs(a.minor), p.currency)}${eqText}): ${c.reason}`, ctx.now);
				return { before, after: p.cash, currency: p.currency, delta: a.minor };
			},
			{ gift: true }
		).result;
		return { ok: `Cash for @${c.u.handle}: ${fmtMoney(out.before, out.currency as PlayerState['currency'])} -> ${fmtMoney(out.after, out.currency as PlayerState['currency'])}. They see "Adjusted by Japa support: ${c.reason}" in their feed.` };
	} catch (e) {
		if (e instanceof GameError) return err(e.message);
		throw e;
	}
}

// ---------------------------------------------------------------- erase

export const handleHash = (handle: string): string => createHash('sha256').update(String(handle).trim().toLowerCase()).digest('hex');

/** every table that holds something keyed to the account, for the rules script's completeness check */
export const ERASED_USER_COLUMNS: [table: string, column: string][] = [
	['users', 'id'],
	['sessions', 'user_id'],
	['push_subs', 'user_id'],
	['players', 'user_id'],
	['messages', 'user_id'],
	['active_days', 'user_id'],
	['progress_events', 'user_id'],
	['tallies', 'user_id'],
	['chat_bans', 'user_id'],
	['hidden_messages', 'user_id'],
	['game_bans', 'user_id'],
	['password_resets', 'user_id']
];
export const ERASED_PLAYER_COLUMNS: [table: string, column: string][] = [
	['feed', 'player_id'],
	['transfers', 'from_player_id'],
	['transfers', 'to_player_id'],
	['posts', 'player_id'],
	['post_likes', 'player_id'],
	['reports', 'reporter_id'],
	['reports', 'target_id'],
	['relations', 'from_id'],
	['relations', 'to_id'],
	['money_requests', 'from_id'],
	['money_requests', 'to_id'],
	['squad_members', 'player_id'],
	['squads', 'owner_id'],
	['plots', 'player_id'],
	['gov_candidates', 'player_id'],
	['gov_votes', 'voter_id'],
	['parties', 'host_id'],
	['party_guests', 'player_id'],
	['cabinet', 'player_id'],
	['properties', 'player_id'],
	['chat_reads', 'player_id'],
	['blocks', 'player_id'],
	['blocks', 'blocked_id'],
	['chat_mutes', 'player_id'],
	['chat_mutes', 'muted_id'],
	['ledger', 'player_id'],
	['chat_reports', 'reporter_id'],
	['chat_reports', 'target_id']
];

export interface EraseCounts {
	sessions: number;
	push: number;
	messages: number;
	dms: number;
	place: number;
	hadSave: boolean;
	logRows: number;
	adRequests: number;
}

/**
 * ERASE ACCOUNT, on a data request. The admin types the handle. Order: the place-chat store first (it is a separate file, so it
 * cannot be part of the transaction: its erase is the existing one, and a failure there stops everything with nothing else
 * touched), then one transaction on japa.db that removes or anonymises every row keyed to the account and writes the log entry.
 * Kept: the mod_actions entry, with a hash of the handle and no handle anywhere in it. Every older log row ABOUT the account is
 * removed; rows about other people that name it as @handle or by its address are rewritten to say "[erased]" (only the whole
 * mention: erasing "@out" leaves "logged out" and "@outlaw" alone, and no reference such as a cash fix's is ever touched, or a
 * short handle could reset another player's daily cash limit). Lines in other players' feeds that name @handle read "@deleted".
 * DMs the person sent stay in their threads, reading 'deleted' with no author; the other side's thread is archived (it needs
 * both people, and the other person's inbox never shows it) so no unread badge is left behind. Still kept, by design: a
 * place-chat case where they are the author keeps its text until the case closes (PLACE-CHAT-SPEC §6.5; the handle on it
 * is replaced), and backups made before the erase (docs and the owner's guide say for how long).
 */
export function eraseAccount(adminId: number, userId: number, typed: unknown, rawReason: unknown, confirm: boolean, now = Date.now()): { ok: string; ref: string } | { error: string } {
	const c = prep(userId, confirm, rawReason);
	if ('error' in c) return c;
	const u = c.u;
	if (isAdminAccount(userId)) return err(ADMIN_NOTE);
	if (userId === adminId) return err('Not your own account.');
	if (String(typed ?? '').trim().replace(/^@/, '').toLowerCase() !== u.handle.toLowerCase()) return err('Type the player\'s handle exactly, to confirm.');
	const playerRow = sqlite.prepare('SELECT id, handle FROM players WHERE user_id = ?').get(userId) as { id: number; handle: string } | undefined;
	const names = [u.handle, playerRow?.handle ?? '', u.email, u.claim ?? ''].filter(Boolean);
	// what the admin typed may name the person: it must not carry the handle or the address into the one entry that is kept
	const reason = scrub(c.reason, names, '[erased]');

	// 1. place chats: the existing erase by handle (messages and notes dropped, their reports removed)
	let place = { dropped: 0, reports: 0 };
	try {
		const r = erasePlaceChat(u.handle, adminId, now);
		if (r) place = { dropped: r.dropped, reports: r.reports };
		// a case where they are the author keeps its held text until it closes (§6.5), but not their name
		placeSt(placeStore(), "UPDATE pc_cases SET author_handle = 'deleted' WHERE author_user_id = ?").run(userId);
	} catch (e) {
		console.error('[admin players] place-chat erase failed', (e as Error).message);
		return err('Place chat did not answer, so nothing was erased. Try again in a minute.');
	}

	// 2. japa.db, in one transaction
	const pid = playerRow?.id ?? null;
	const counts: EraseCounts = { sessions: 0, push: 0, messages: 0, dms: 0, place: place.dropped, hadSave: pid !== null, logRows: 0, adRequests: 0 };
	const handles = [...new Set([u.handle, playerRow?.handle].filter((x): x is string => !!x))];
	const addresses = [u.email, u.claim].filter((x): x is string => !!x);
	// the account's own address (a placeholder is no inbox, and a claim is an address somebody else owns: its ad requests are not theirs)
	const ownAddress = validEmail(u.email) ? u.email : null;
	const ref = `sha256:${handleHash(u.handle).slice(0, 32)}`;
	sqlite.transaction(() => {
		const run = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).run(...a).changes;
		const e = endSessions(userId);
		counts.sessions = e.sessions;
		counts.push = e.push;
		run('DELETE FROM password_resets WHERE user_id = ?', userId);
		run("DELETE FROM reset_counts WHERE key LIKE ? OR key LIKE ?", `h:${userId}:%`, `d:${userId}:%`);
		run('DELETE FROM google_pending WHERE lower(email) IN (lower(?), lower(?)) OR sub = ?', u.email, u.claim ?? u.email, u.sub ?? '');
		for (const t of ['active_days', 'progress_events', 'tallies', 'chat_bans', 'hidden_messages', 'game_bans']) run(`DELETE FROM ${t} WHERE user_id = ?`, userId);
		// chat lines: rooms and squads go; the DMs they sent stay in their threads and read 'deleted', with no author
		counts.messages = run("DELETE FROM messages WHERE user_id = ? AND channel NOT LIKE 'dm:%'", userId);
		counts.dms = run("UPDATE messages SET body = 'deleted', handle = 'deleted', user_id = 0, kind = 'text', meta = NULL WHERE user_id = ? AND channel LIKE 'dm:%'", userId);
		if (pid !== null) {
			run('DELETE FROM feed WHERE player_id = ?', pid);
			// the bank statement; other players' rows that name them say 'deleted' (below, with the handles)
			eraseLedger(pid, []);
			run('DELETE FROM transfers WHERE from_player_id = ?', pid);
			run('UPDATE transfers SET to_player_id = 0 WHERE to_player_id = ?', pid);
			run('UPDATE posts SET likes = max(0, likes - 1) WHERE id IN (SELECT post_id FROM post_likes WHERE player_id = ?)', pid);
			run('DELETE FROM post_likes WHERE player_id = ? OR post_id IN (SELECT id FROM posts WHERE player_id = ?)', pid, pid);
			run('DELETE FROM posts WHERE player_id = ?', pid);
			run('DELETE FROM reports WHERE reporter_id = ? OR target_id = ?', pid, pid);
			run('DELETE FROM relations WHERE from_id = ? OR to_id = ?', pid, pid);
			run('DELETE FROM money_requests WHERE from_id = ? OR to_id = ?', pid, pid);
			run('DELETE FROM chat_reports WHERE reporter_id = ? OR target_id = ?', pid, pid);
			// squads: an owner hands over to the longest-serving member; the last one out takes the squad, its lines and read marks
			for (const s of sqlite.prepare('SELECT id FROM squads WHERE owner_id = ?').all(pid) as { id: number }[]) {
				const next = sqlite.prepare('SELECT player_id AS id FROM squad_members WHERE squad_id = ? AND player_id != ? ORDER BY joined_at, player_id LIMIT 1').get(s.id, pid) as { id: number } | undefined;
				if (next) run('UPDATE squads SET owner_id = ? WHERE id = ?', next.id, s.id);
				else {
					run('DELETE FROM squads WHERE id = ?', s.id);
					run('DELETE FROM messages WHERE channel = ?', `squad:${s.id}`);
					run('DELETE FROM chat_reads WHERE channel = ?', `squad:${s.id}`);
				}
			}
			run('DELETE FROM squad_members WHERE player_id = ?', pid);
			run('DELETE FROM plots WHERE player_id = ?', pid);
			run('DELETE FROM gov_votes WHERE voter_id = ? OR candidate_id IN (SELECT id FROM gov_candidates WHERE player_id = ?)', pid, pid);
			run('DELETE FROM gov_candidates WHERE player_id = ?', pid);
			run('DELETE FROM party_guests WHERE player_id = ?', pid);
			run("UPDATE parties SET host_id = 0, host_handle = 'deleted' WHERE host_id = ?", pid);
			run('DELETE FROM cabinet WHERE player_id = ?', pid);
			run('DELETE FROM properties WHERE player_id = ?', pid);
			run('DELETE FROM blocks WHERE player_id = ? OR blocked_id = ?', pid, pid);
			run('DELETE FROM chat_mutes WHERE player_id = ? OR muted_id = ?', pid, pid);
			// DM threads: the other person's side is archived (no inbox row, no unread badge), the last line reads 'deleted'
			for (const t of sqlite.prepare('SELECT channel, a_id AS a, b_id AS b FROM dm_threads WHERE a_id = ? OR b_id = ?').all(pid, pid) as { channel: string; a: number; b: number }[]) {
				const other = t.a === pid ? t.b : t.a;
				run(
					"INSERT INTO chat_reads (player_id, channel, last_read_id, state, muted, updated_at) VALUES (?, ?, 0, 'archived', 0, ?) ON CONFLICT (player_id, channel) DO UPDATE SET state = 'archived', updated_at = excluded.updated_at",
					other,
					t.channel,
					now
				);
				run("UPDATE dm_threads SET last_body = 'deleted' WHERE channel = ? AND last_from = ?", t.channel, pid);
			}
			run('DELETE FROM chat_reads WHERE player_id = ?', pid);
			// a partner's save names the handle: the relationship ends there too
			const partners = sqlite.prepare("SELECT id, state FROM players WHERE id != ? AND json_extract(state, '$.partner.handle') = ? COLLATE NOCASE").all(pid, playerRow!.handle) as { id: number; state: string }[];
			for (const q of partners) {
				try {
					const s = JSON.parse(q.state) as PlayerState;
					s.partner = null;
					if (run('UPDATE players SET state = ? WHERE id = ? AND state = ?', JSON.stringify(s), q.id, q.state)) insertFeed(db, q.id, [{ kind: 'event', text: 'Your partner\'s account was deleted. The relationship has ended.' }], now);
				} catch {
					// a bad save: left as it is
				}
			}
			run('DELETE FROM players WHERE id = ?', pid);
		}
		eraseLedger(null, handles);
		scrubFundsNames(handles);
		for (const h of handles) {
			run('DELETE FROM radio_requests WHERE lower(handle) = lower(?)', h);
			run("UPDATE gov_policies SET handle = 'deleted' WHERE lower(handle) = lower(?)", h);
			// other players' feed lines that name them ("@h knocked on your door", "@h sent you ..."): the whole @mention only
			for (const f of sqlite.prepare('SELECT id, text FROM feed WHERE instr(lower(text), lower(?)) > 0').all(`@${h}`) as { id: number; text: string }[]) {
				const t = unname(f.text, [h], [], '@deleted', '');
				if (t !== f.text) run('UPDATE feed SET text = ? WHERE id = ?', t, f.id);
			}
		}
		// an ad request sent from the account's own address is their data too
		if (ownAddress) counts.adRequests = run('DELETE FROM ad_requests WHERE lower(email) = lower(?)', ownAddress);
		run('DELETE FROM users WHERE id = ?', userId);
		// the log: every older row about the account goes (the one entry that is kept is written below, with the hash, and no Undo can
		// bring words back). Rows about other people that name @handle or the address are rewritten, the whole mention only;
		// case_ref (a case code, a cash fix's amount) is never touched.
		counts.logRows = run('DELETE FROM mod_actions WHERE target_user_id = ?', userId);
		const needles = [...handles.map((h) => `@${h}`), ...addresses];
		for (const r of sqlite
			.prepare(`SELECT id, note FROM mod_actions WHERE note IS NOT NULL AND (${needles.map(() => 'instr(lower(note), lower(?)) > 0').join(' OR ')})`)
			.all(...needles) as { id: number; note: string }[]) {
			const t = unname(r.note, handles, addresses, '@[erased]', '[erased]');
			if (t !== r.note) run('UPDATE mod_actions SET note = ? WHERE id = ?', t, r.id);
		}
		logAdmin(
			adminId,
			'account-erase',
			userId,
			ref,
			`erased: ${plural(counts.sessions, 'session')}, ${plural(counts.push, 'push alert')}, ${counts.hadSave ? 'the save' : 'no save'}, ${plural(counts.messages, 'chat line')}, ${plural(counts.dms, 'DM')} shown as deleted, ${plural(counts.place, 'place-chat message')}, ${plural(counts.logRows, 'older log row')} removed${counts.adRequests ? `, ${plural(counts.adRequests, 'ad request')}` : ''}: ${reason}`,
			now
		);
	})();
	return { ok: `Erased the account (${ref.slice(0, 15)}). It is gone from the game, and the log keeps only its hash.`, ref };
}
