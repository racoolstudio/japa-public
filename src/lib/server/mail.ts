import { createHash } from 'node:crypto';
import * as env from '$app/env/private';
import { dev } from '$app/env';
import { sqlite } from './db';
import { normalizeEmail, validEmail } from './auth';
import { count } from './counters.ts';
import './guard';

/**
 * Outbound mail caps (DOS-4). Anyone can type someone else's address at signup and press "Resend" every minute, and
 * "+tags" and Gmail dots make one inbox look like many. Without caps one person could bury a stranger's inbox in Japa
 * mail and use up the provider quota, and then nobody could verify. Counted in SQLite (table mail_counts) so a restart
 * does not reset them, and only for mail that really goes out (RESEND_API_KEY set).
 *
 * Each kind of mail has its own share of the day (one shared pool let about 90 throwaway signups stop every verification
 * and every login link until midnight UTC):
 * - 'welcome' (the signup mail): at most `welcomeShare` of the day, and `perNetWelcomeDay` per network;
 * - 'notice' ("someone tried to sign up with your email"): at most `noticeShare`, with its own small per-inbox cap, so
 *   notices a stranger triggers never use up the inbox's room for the player's own mail;
 * - 'verify' (Resend): what is left, short of the login reserve;
 * - 'login' (the account alarm's one-time login link, AUTH-LOCKOUT, and the "Reset your Japa password" link): the last
 *   `loginReserve` of the day is kept for it, and it has its own per-inbox cap outside the others (/login and /forgot
 *   already limit it per account);
 * - 'admin' (a note to the owner: a new ad request): at most `adminNoticeDay` a UTC day, no per-inbox caps (the inbox is
 *   the owner's), and like every kind but 'login' it stops short of the login reserve.
 */
export const MAIL_LIMITS = {
	/** welcome and verification mail to one inbox (normalizeEmail: lower-case, +tag dropped, Gmail dots folded), per clock hour */
	perInboxHour: 3,
	/** the same, per UTC day */
	perInboxDay: 6,
	/** "someone tried to sign up with your email" notices to one inbox per UTC day (apart from the caps above) */
	noticePerInboxDay: 2,
	/** login links to one inbox per UTC day (apart from the caps above) */
	loginPerInboxDay: 8,
	/** notes to the owner (kind 'admin': a new ad request) per UTC day, in all */
	adminNoticeDay: 20,
	/** verification mails one account (its exact address) can ever trigger: the welcome mail plus every "Resend" */
	verifyPerAccount: 10,
	/** welcome mails per network (IPv4 address or IPv6 /64) per UTC day; sized for carrier NAT. A held one can be resent. */
	perNetWelcomeDay: 20,
	/** everything the site sends in a UTC day. Keep it under the provider's daily quota (Resend free plan: 100).
	 * Override with MAIL_DAILY_MAX in the server's environment (docker.env) on a bigger plan. */
	siteDay: 90,
	/** shares of the site's day: welcome mails at most this much */
	welcomeShare: 0.6,
	/** ... notices at most this much */
	noticeShare: 0.1,
	/** ... and this much is kept for login links only (every other kind stops short of it) */
	loginReserve: 0.15,
	/** a hung connection to the provider gives up after this */
	timeoutMs: 10_000
} as const;

/** welcome: the signup mail; verify: Resend; notice: anything else; login: the account alarm's one-time login link and the password reset link; admin: a note to the owner */
export type MailKind = 'welcome' | 'verify' | 'notice' | 'login' | 'admin';

const HOUR = 3_600_000;
const DAY = 86_400_000;
const FOREVER = 8_640_000_000_000_000;

sqlite.exec('CREATE TABLE IF NOT EXISTS mail_counts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)');
const countOf = sqlite.prepare('SELECT n FROM mail_counts WHERE key = ? AND until > ?');
const countUp = sqlite.prepare('INSERT INTO mail_counts (key, n, until) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET n = n + 1');
const sweep = sqlite.prepare('DELETE FROM mail_counts WHERE until <= ?');

/** keys hold a hash, not the address */
const tag = (s: string) => createHash('sha256').update(s).digest('base64url').slice(0, 22);

function siteDayMax(): number {
	const raw = process.env.MAIL_DAILY_MAX?.trim();
	const n = raw ? Number(raw) : NaN;
	return Number.isInteger(n) && n >= 0 ? n : MAIL_LIMITS.siteDay;
}

/**
 * Counts one mail against every cap it falls under, or returns the name of the cap that holds it back (nothing counted
 * then). `net` is the sender's network for a welcome mail (ratelimit.ts clientNetwork).
 */
export function reserveMail(to: string, kind: MailKind, now = Date.now(), net: string | null = null): string | null {
	const inbox = tag(normalizeEmail(to));
	const hour = Math.floor(now / HOUR);
	const day = Math.floor(now / DAY);
	const dayEnd = (day + 1) * DAY;
	const site = siteDayMax();
	const reserve = Math.ceil(site * MAIL_LIMITS.loginReserve);
	const caps: [name: string, key: string, max: number, until: number][] = [];
	if (kind === 'login') caps.push(['per-inbox login link', `login-d:${inbox}:${day}`, MAIL_LIMITS.loginPerInboxDay, dayEnd]);
	else if (kind === 'notice') caps.push(['per-inbox notice', `notice-d:${inbox}:${day}`, MAIL_LIMITS.noticePerInboxDay, dayEnd]);
	else if (kind === 'admin') caps.push(['owner notices per day', `admin-d:${day}`, MAIL_LIMITS.adminNoticeDay, dayEnd]);
	else {
		caps.push(['per-inbox hourly', `inbox-h:${inbox}:${hour}`, MAIL_LIMITS.perInboxHour, (hour + 1) * HOUR]);
		caps.push(['per-inbox daily', `inbox-d:${inbox}:${day}`, MAIL_LIMITS.perInboxDay, dayEnd]);
		caps.push(['per-account verification', `verify:${tag(to.trim().toLowerCase())}`, MAIL_LIMITS.verifyPerAccount, FOREVER]);
	}
	if (kind === 'welcome') {
		caps.push(['site-wide welcome', `site-welcome:${day}`, Math.floor(site * MAIL_LIMITS.welcomeShare), dayEnd]);
		if (net) caps.push(['per-network welcome', `net-welcome:${tag(net)}:${day}`, MAIL_LIMITS.perNetWelcomeDay, dayEnd]);
	}
	if (kind === 'notice') caps.push(['site-wide notice', `site-notice:${day}`, Math.max(1, Math.floor(site * MAIL_LIMITS.noticeShare)), dayEnd]);
	// every kind counts toward the day; all but the login link stop short of the reserve
	caps.push(['site-wide daily', `site:${day}`, kind === 'login' ? site : Math.max(0, site - reserve), dayEnd]);
	return sqlite.transaction(() => {
		for (const [name, key, max] of caps) if (((countOf.get(key, now) as { n: number } | undefined)?.n ?? 0) >= max) return name;
		for (const [, key, , until] of caps) countUp.run(key, until);
		if (Math.random() < 0.05) sweep.run(now);
		return null;
	})();
}

/** mail really goes out (a provider key is set), so the caps apply */
export const mailLive = () => !!env.RESEND_API_KEY;
/** Dev and plain-http home-network hosts have no mail service: the mail (link included) goes to the log, as HOSTING.md says. */
const mailToLog = () => dev || (env.ORIGIN ?? '').startsWith('http://');
/** what the provider said, without any address in it */
const scrub = (s: string) => s.replace(/[^\s@"'<>,;:]+@[^\s@"'<>,;:]+/g, '<address>').slice(0, 300);

/**
 * Sends one mail and says whether it went. Never throws (CRASH-1): fire-and-forget callers used to crash the whole
 * process on a network error, since Node exits on an unhandled rejection. A timeout, a network error, a provider
 * refusal or a cap (MAIL_LIMITS) is logged as "[mail] not sent: ..." or "[mail] error: ..." and returns false. In
 * production the log never carries the recipient or the mail body (it holds verification and login links).
 * `kind` defaults to 'verify' when the mail carries a /verify?token= link, else 'notice' (MailKind: say 'welcome' or
 * 'login' where it is one). `net`: the sender's network, for the per-network welcome cap.
 */
export async function sendMail(to: string, subject: string, html: string, opts: { kind?: MailKind; net?: string | null } = {}): Promise<boolean> {
	try {
		const kind: MailKind = opts.kind ?? (html.includes('/verify?token=') ? 'verify' : 'notice');
		const addr = String(to ?? '').trim();
		if (!validEmail(addr.toLowerCase())) {
			console.warn(`[mail] not sent: not a deliverable address (${subject})`);
			count('mail-failed');
			return false;
		}
		if (!env.RESEND_API_KEY) {
			if (mailToLog()) {
				console.log(`\n[mail] to=${addr} subject=${subject}\n${html.replace(/<[^>]+>/g, '')}\n`);
				// written to the log, not sent: counted on its own so /admin/health never calls it a delivery
				count('mail-logged');
				return true;
			}
			console.warn(`[mail] not sent: RESEND_API_KEY is not set (${subject})`);
			count('mail-failed');
			return false;
		}
		const held = reserveMail(addr, kind, Date.now(), opts.net ?? null);
		if (held) {
			console.warn(`[mail] not sent: ${held} limit reached (${subject})`);
			count('mail-held');
			return false;
		}
		const res = await fetch('https://api.resend.com/emails', {
			method: 'POST',
			headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ from: env.MAIL_FROM ?? 'Japa <noreply@example.com>', to: addr, subject, html }),
			signal: AbortSignal.timeout(MAIL_LIMITS.timeoutMs)
		});
		const said = await res.text().catch(() => '');
		if (res.ok) {
			count('mail-sent');
			return true;
		}
		console.error(`[mail] not sent: provider answered ${res.status} ${scrub(said)} (${subject})`);
		count('mail-failed');
		return false;
	} catch (e) {
		const err = e as { name?: string; message?: string; cause?: { code?: string } } | null;
		console.error(`[mail] error: ${err?.name ?? 'Error'} ${scrub(String(err?.message ?? e))}${err?.cause?.code ? ` (${err.cause.code})` : ''} (${subject})`);
		count('mail-failed');
		return false;
	}
}
