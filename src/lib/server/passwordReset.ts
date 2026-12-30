/**
 * "Forgot password?": /forgot asks for a handle or an email and always answers the same; /reset sets the new password.
 *
 * - The link carries a random 32-byte token (43 characters of base64url). Only its SHA-256 is stored (password_resets), so
 *   a copy of the database cannot be used to reset anybody. One row per account: a new ask replaces the older link. It
 *   lasts RESET.ttlMs (30 minutes) and works once.
 * - Nothing here says whether an account exists. An ask for a name nobody has, an account with no address we can mail
 *   (a life that was born on someone else's inbox, emailKey.ts), and an account that has had its links for the hour, are all
 *   answered like a link that is on its way. The route holds every answer to RESET.floorMs so even its time says nothing.
 * - Limits: per exact address and per network (ratelimit.ts buckets), the whole site, and per account in SQLite
 *   (reset_counts: 3 an hour, 6 a day), which survives a restart and RATE_LIMIT=off. The mail goes out as kind 'login',
 *   the part of the mail day kept for account recovery (mail.ts).
 * - Using the link proves the inbox: the account is marked verified, EVERY session of it ends, its push alerts end, and the
 *   caller logs this browser in. A Google-only account (no password) gets the same link: setting a password is allowed.
 * - GET /reset only looks (mail scanners open links); the form's POST spends it. The password never leaves this file in a
 *   log, and mod_actions gets 'password-reset' with no secrets in the note.
 *
 * scripts/reset-rules.ts runs this file against a scratch database.
 */
import { createHash, randomBytes } from 'node:crypto';
import { dev } from '$app/env';
import { sqlite } from './db/index.ts';
import { hashPassword, MAX_PASSWORD, validEmail } from './auth.ts';
import { emailKey } from './emailKey.ts';
import { forgetPushForUser } from './push.ts';
import { sendMail } from './mail.ts';
import { allow, clientNetwork } from './ratelimit.ts';
import { FIELD, RESET } from './publicLimits.ts';
import { logAdmin } from './adminLog.ts';

const HOUR = 3_600_000;
const DAY = 86_400_000;

sqlite.exec('CREATE TABLE IF NOT EXISTS password_resets (user_id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)');
sqlite.exec('CREATE TABLE IF NOT EXISTS reset_counts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)');

// ---------------------------------------------------------------- tokens

export const newResetToken = () => randomBytes(32).toString('base64url');
export const hashResetToken = (token: string) => createHash('sha256').update(token).digest('hex');
/** 32 bytes of base64url: exactly 43 characters. Anything else is refused before it reaches the database. */
export const resetTokenShape = (t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);

const qLive = sqlite.prepare('SELECT user_id AS userId FROM password_resets WHERE token_hash = ? AND expires_at > ?');
const qIssue = sqlite.prepare(
	'INSERT INTO password_resets (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at, expires_at = excluded.expires_at'
);
const qSpend = sqlite.prepare('DELETE FROM password_resets WHERE token_hash = ? AND expires_at > ? RETURNING user_id AS userId');
const qSweep = sqlite.prepare('DELETE FROM password_resets WHERE expires_at <= ?');

/** Mints a link token for the account (replacing any older one) and returns it; only its hash is stored. */
export function issueResetToken(userId: number, now = Date.now()): string {
	const token = newResetToken();
	qIssue.run(userId, hashResetToken(token), now, now + RESET.ttlMs);
	if (Math.random() < 0.02) qSweep.run(now);
	return token;
}
/** Whose link this is, without spending it (a mail scanner's GET must not use it up); null when it is wrong, used, replaced or old. */
export function peekResetToken(token: unknown, now = Date.now()): number | null {
	if (!resetTokenShape(token)) return null;
	return (qLive.get(hashResetToken(token), now) as { userId: number } | undefined)?.userId ?? null;
}

// ---------------------------------------------------------------- limits

const countOf = sqlite.prepare('SELECT n FROM reset_counts WHERE key = ? AND until > ?');
const countUp = sqlite.prepare('INSERT INTO reset_counts (key, n, until) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET n = n + 1');
const sweepCounts = sqlite.prepare('DELETE FROM reset_counts WHERE until <= ?');

/** Counts one link for this account against its hour and day caps, or says no (nothing counted then). */
export function reserveAccountLink(userId: number, now = Date.now()): boolean {
	const hour = Math.floor(now / HOUR);
	const day = Math.floor(now / DAY);
	const caps: [key: string, max: number, until: number][] = [
		[`h:${userId}:${hour}`, RESET.perAccount.hour, (hour + 1) * HOUR],
		[`d:${userId}:${day}`, RESET.perAccount.day, (day + 1) * DAY]
	];
	return sqlite.transaction(() => {
		for (const [key, max] of caps) if (((countOf.get(key, now) as { n: number } | undefined)?.n ?? 0) >= max) return false;
		for (const [key, , until] of caps) countUp.run(key, until);
		if (Math.random() < 0.05) sweepCounts.run(now);
		return true;
	})();
}

/**
 * The network limits of one ask: this exact address, its network (an IPv6 /64), then the whole site. The site bucket is
 * spent last, so one address that is already refused cannot empty it. False: tell the asker to wait (the same for
 * everybody, whatever name they typed). `ip` null: the proxy chain gave no address, so every such ask shares one bucket.
 */
export function askAllowed(ip: string | null): boolean {
	const exact = String(ip ?? 'unknown').trim().toLowerCase().slice(0, 64);
	return allow(`forgot:ip:${exact}`, RESET.perIp.rate, RESET.perIp.burst) && allow(`forgot:net:${clientNetwork(exact)}`, RESET.perNet.rate, RESET.perNet.burst) && allow('forgot:site', RESET.site.rate, RESET.site.burst);
}
/** Setting the new password, per network. */
export const setAllowed = (ip: string | null) => allow(`reset-set:${clientNetwork(String(ip ?? 'unknown'))}`, RESET.setNet.rate, RESET.setNet.burst);

/** Waits until at least `floorMs` have passed since `started`: the answer to an ask takes as long for a name nobody has. */
export async function holdUntil(started: number, floorMs: number = RESET.floorMs): Promise<void> {
	const left = floorMs - (Date.now() - started);
	if (left > 0) await new Promise<void>((r) => setTimeout(r, left));
}

// ---------------------------------------------------------------- asking

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** the mail: the link, and what to do if it was not them. Everything typed or stored is escaped. */
export function resetMail(handle: string, link: string): string {
	const minutes = Math.round(RESET.ttlMs / 60_000);
	return `<p>Somebody asked to reset the password for @${esc(handle)} on Japa.</p>\n<p>To choose a new password, open this link within ${minutes} minutes (it works once): <a href="${esc(link)}">${esc(link)}</a></p>\n<p>If this was not you, ignore this email: your password stays as it is, and nobody can use the link without this inbox.</p>`;
}

/** dev only: the last link made for each handle, so the e2e can open it (the mail itself goes to the server log) */
const G = globalThis as { __japaResetLinks?: Map<string, string> };
function stash(handle: string, link: string) {
	if (!dev) return;
	const m = (G.__japaResetLinks ??= new Map());
	m.delete(handle.toLowerCase());
	m.set(handle.toLowerCase(), link);
	if (m.size > 200) m.delete(m.keys().next().value as string);
}
/** dev only (null in production): the newest link made for this handle */
export const devResetLink = (handle: string): string | null => (dev ? (G.__japaResetLinks?.get(String(handle).toLowerCase()) ?? null) : null);

const qFind = sqlite.prepare('SELECT id, handle, email FROM users WHERE lower(handle) = @who OR email = @who OR email_key = @key ORDER BY (email = @who) DESC, id LIMIT 1');

export type AskOutcome = 'sent' | 'no-account' | 'no-address' | 'held';

/**
 * One ask. Looks the name up (a handle, or an email: lower-cased, "+tag" dropped, Gmail dots folded), and for an account
 * with a real address and room in its hour makes a link and starts the mail (not awaited, never thrown). The return value
 * is for tests; the route answers the same whatever it is.
 */
export function requestReset(rawWho: unknown, origin: string, now = Date.now()): AskOutcome {
	const who = String(rawWho ?? '').trim().toLowerCase();
	if (!who || who.length > FIELD.who) return 'no-account';
	const user = qFind.get({ who, key: emailKey(who) }) as { id: number; handle: string; email: string } | undefined;
	if (!user) {
		// the same work as a hit that is held back, so the lookup's own cost is no sign either
		hashResetToken(newResetToken());
		return 'no-account';
	}
	const r = sendResetTo(user, origin, now);
	// its own part of the mail day (kind 'login': account recovery), and never awaited: a slow mail service shows in nothing
	void r.mail?.catch(() => {});
	return r.outcome;
}

/**
 * Everything an ask does once the account is found: the address check, the per-account cap, the link, and the mail (started,
 * and handed back so a caller that wants to know whether it went, the admin's "Send password reset", can await it). Shared by
 * requestReset above and src/lib/server/adminPlayers.ts, so a link an admin sends counts against the same per-account hour and
 * day as the player's own asks and goes out as the same mail.
 */
export function sendResetTo(user: { id: number; handle: string; email: string }, origin: string, now = Date.now()): { outcome: AskOutcome; mail: Promise<boolean> | null } {
	// a life born on someone else's inbox has a placeholder address (no dot): nothing can be mailed, and the inbox's owner
	// is not sent a link for a life that is not theirs
	if (!validEmail(user.email)) return { outcome: 'no-address', mail: null };
	if (!reserveAccountLink(user.id, now)) return { outcome: 'held', mail: null };
	const token = issueResetToken(user.id, now);
	const link = `${origin}/reset?token=${token}`;
	stash(user.handle, link);
	return { outcome: 'sent', mail: sendMail(user.email, 'Reset your Japa password', resetMail(user.handle, link), { kind: 'login' }) };
}

// ---------------------------------------------------------------- setting the new password

export type ResetResult = { ok: true; userId: number; handle: string } | { ok: false; why: 'dead' | 'short' | 'long' };

const qSessions = sqlite.prepare('DELETE FROM sessions WHERE user_id = ?');
const qSet = sqlite.prepare("UPDATE users SET password_hash = ?, verified = 1, verify_token = NULL WHERE id = ?");
const qHandle = sqlite.prepare('SELECT handle FROM users WHERE id = ?');

/**
 * Spends the link and sets the password (signup's rules: 8 to MAX_PASSWORD characters, argon2). The link is only looked at
 * until the password is acceptable, so a typo does not burn it. Then, in one transaction: the link is gone, the password
 * is new, the email is verified, every session and push alert of the account ends, and mod_actions says so. The caller
 * starts the session for this browser.
 */
export async function completeReset(token: unknown, password: string, now = Date.now()): Promise<ResetResult> {
	if (!resetTokenShape(token) || peekResetToken(token, now) === null) return { ok: false, why: 'dead' };
	if (password.length < FIELD.password.min) return { ok: false, why: 'short' };
	if (password.length > MAX_PASSWORD) return { ok: false, why: 'long' };
	// the one await: hashing happens before the transaction so two forms for one link cannot both pass while one hashes
	const hash = await hashPassword(password);
	const done = sqlite.transaction((): { userId: number; handle: string } | null => {
		const spent = qSpend.get(hashResetToken(token), now) as { userId: number } | undefined;
		if (!spent) return null;
		const user = qHandle.get(spent.userId) as { handle: string } | undefined;
		if (!user || qSet.run(hash, spent.userId).changes === 0) return null;
		qSessions.run(spent.userId);
		forgetPushForUser(spent.userId);
		logAdmin(0, 'password-reset', spent.userId, null, 'new password set from the emailed link; email marked verified; every session and push alert ended', now);
		return { userId: spent.userId, handle: user.handle };
	})();
	return done ? { ok: true, ...done } : { ok: false, why: 'dead' };
}
