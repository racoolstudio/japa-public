import { hash, verify } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import { redirect, type Cookies } from '@sveltejs/kit';
import { db, schema } from './db';
import * as env from '$app/env/private';
import { dev } from '$app/env';
import './guard';
import { forgetPushForSession, forgetPushForUser, movePushToSession, vapidProblem } from './push';
import { BAN_COOKIE, BAN_COOKIE_MAX_AGE, banCookieValue, gameBanOf, isBanned } from './gameBan';

const SESSION_DAYS = 30;
/** a session row has no start time: it began this long before its expiry (sessions never slide) */
export const SESSION_MS = SESSION_DAYS * 86_400_000;
const LEGACY_COOKIE = 'japa_sid';
/** longest password argon2 is asked to hash or check */
export const MAX_PASSWORD = 1024;

export const hashPassword = (pw: string) => hash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const checkPassword = (h: string, pw: string) => verify(h, pw).catch(() => false);

let dummyHash: Promise<string> | null = null;
/** Does the same argon2 work whether or not the account exists, so login timing does not say who lives here. */
export async function checkLogin(h: string | undefined, pw: string) {
	if (h) return checkPassword(h, pw);
	dummyHash ??= hashPassword(randomBytes(16).toString('base64url'));
	await checkPassword(await dummyHash, pw);
	return false;
}

/** Secure cookies need https. A home-network host on plain http (ORIGIN=http://192.168.x.x:3000) would never keep a
 * login, so the flag follows ORIGIN: on whenever the public address is https, which every internet deploy must be. */
export const secureCookie = () => !dev && !isPlainHttp(env.ORIGIN ?? '');
/** ORIGIN is plain http (any case: HTTP://x is http too). Everything else counts as https: cookies, HSTS and the deploy rules. */
export const isPlainHttp = (origin: string) => /^http:\/\//i.test(origin);

/**
 * The session cookie's name (INFRA-13). On https it carries the `__Host-` prefix: a browser only keeps such a cookie
 * when it is Secure, Path=/ and has no Domain, so a sibling subdomain (or a plain-http injection on the way) cannot
 * plant a session of its own. Moving to this name logged every player out once. Plain-http dev and home-network hosts
 * cannot set Secure cookies, so they keep the old name.
 */
export const sessionCookie = () => (secureCookie() ? '__Host-japa_sid' : LEGACY_COOKIE);
/** This request's session id, or null. */
export const sessionIdOf = (cookies: Cookies): string | null => cookies.get(sessionCookie()) || null;

/** The pre-`__Host-` cookie is never read on https; drop it so it does not linger for 30 days. */
function dropLegacyCookie(cookies: Cookies) {
	if (secureCookie() && cookies.get(LEGACY_COOKIE)) cookies.delete(LEGACY_COOKIE, { path: '/', secure: true });
}

/**
 * A banned account (admin → Players → Ban from the game) never gets a session, whichever way it came in: password login, the
 * emailed login link, Continue with Google and the reset link all end in createSession. The person is sent to /banned with
 * their reason (a short-lived cookie; the password was already proven, so nothing is revealed to a stranger).
 */
function refuseBanned(userId: number, cookies: Cookies) {
	const ban = gameBanOf(userId);
	if (!ban) return;
	cookies.set(BAN_COOKIE, banCookieValue(ban), { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookie(), maxAge: BAN_COOKIE_MAX_AGE });
	redirect(303, '/banned');
}

/** Starts a session for this browser and returns its id. */
export function createSession(userId: number, cookies: Cookies): string {
	refuseBanned(userId, cookies);
	const id = randomBytes(32).toString('base64url');
	const expiresAt = Date.now() + SESSION_DAYS * 86_400_000;
	db.insert(schema.sessions).values({ id, userId, expiresAt }).run();
	cookies.set(sessionCookie(), id, { path: '/', httpOnly: true, sameSite: 'lax', secure: secureCookie(), maxAge: SESSION_DAYS * 86_400 });
	dropLegacyCookie(cookies);
	// opportunistic cleanup
	if (Math.random() < 0.02) db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, Date.now())).run();
	return id;
}

/** Log out here: this session, and the push alerts this browser signed up for while logged in with it (INJ-2). */
export function destroySession(cookies: Cookies) {
	const id = sessionIdOf(cookies);
	if (id) {
		db.delete(schema.sessions).where(eq(schema.sessions.id, id)).run();
		forgetPushForSession(id);
	}
	cookies.delete(sessionCookie(), { path: '/', secure: secureCookie() });
	dropLegacyCookie(cookies);
}

/** Checks the current password, stores the new one and rotates every session (this device gets a fresh one). Returns an error line or null. */
export async function changePassword(userId: number, current: string, next: string, cookies: Cookies): Promise<string | null> {
	if (next.length < 8) return 'New password: at least 8 characters.';
	// argon2 never sees more than a passphrase manager's longest (same cap as signup and login)
	if (next.length > MAX_PASSWORD) return `New password: at most ${MAX_PASSWORD} characters.`;
	if (current.length > MAX_PASSWORD) return 'Current password is wrong.';
	const row = db.select({ h: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, userId)).get();
	if (!row || !(await checkPassword(row.h, current))) return 'Current password is wrong.';
	db.update(schema.users).set({ passwordHash: await hashPassword(next) }).where(eq(schema.users.id, userId)).run();
	const here = sessionIdOf(cookies);
	db.delete(schema.sessions).where(eq(schema.sessions.userId, userId)).run();
	// every other device stops getting this account's alerts; the one that knew the password keeps its own
	forgetPushForUser(userId, here);
	const fresh = createSession(userId, cookies);
	if (here) movePushToSession(here, fresh);
	return null;
}

/** Log out of every device: a stolen cookie dies with the rest, and no device keeps getting this account's alerts (INJ-2). */
export function destroyAllSessions(userId: number, cookies: Cookies) {
	db.delete(schema.sessions).where(eq(schema.sessions.userId, userId)).run();
	forgetPushForUser(userId);
	cookies.delete(sessionCookie(), { path: '/', secure: secureCookie() });
	dropLegacyCookie(cookies);
}

export type SessionUser = { id: number; email: string; handle: string; verified: boolean; isAdmin: boolean };

export function userFromCookies(cookies: Cookies): SessionUser | null {
	const id = sessionIdOf(cookies);
	if (!id) return null;
	const row = db
		.select({
			id: schema.users.id,
			email: schema.users.email,
			handle: schema.users.handle,
			verified: schema.users.verified,
			isAdmin: schema.users.isAdmin,
			expiresAt: schema.sessions.expiresAt
		})
		.from(schema.sessions)
		.innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
		.where(eq(schema.sessions.id, id))
		.get();
	if (!row || row.expiresAt < Date.now()) return null;
	// a ban ends the account's sessions when it is made; this keeps one that somehow survives from counting as a login
	if (isBanned(row.id)) return null;
	const verified = row.verified === 1;
	// ADMIN_EMAILS only counts once the address is proven: anyone can type an email at signup
	return { id: row.id, email: row.email, handle: row.handle, verified, isAdmin: row.isAdmin === 1 || (verified && adminEmails().includes(row.email.toLowerCase())) };
}

export const adminEmails = () => (env.ADMIN_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

const PLACEHOLDER_SALTS = ['', 'change-me', 'change-me-in-production'];
/**
 * Settings that fail open when left at their defaults. `fatal` stops a production boot; `warn` is printed.
 * "Internet deploy" below means a production build whose ORIGIN is https: there TIME_SCALE other than 1 and
 * RATE_LIMIT=off are fatal (ECON-8: a test value copied into docker.env would shorten every wait for every player,
 * or switch off every limit). A plain-http home-network copy only gets a warning.
 */
export function configProblems(isDev: boolean) {
	const fatal: string[] = [];
	const warn: string[] = [];
	const salt = env.BET_SALT ?? '';
	const origin = env.ORIGIN ?? '';
	if (adminEmails().some((e) => /@example\.(com|org|net)$/.test(e))) warn.push('ADMIN_EMAILS still lists an @example address. Put your real (verified) email there, or leave it empty.');
	if (!!env.GOOGLE_CLIENT_ID !== !!env.GOOGLE_CLIENT_SECRET) warn.push('Only one of GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET is set, so "Continue with Google" stays off. Set both, or neither.');
	// a malformed push setting used to crash the boot from inside web-push (CRASH-3): name it instead
	const subject = env.VAPID_SUBJECT ?? '';
	const vapidErr = vapidProblem(subject, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
	if (vapidErr) (isDev ? warn : fatal).push(vapidErr);
	if (isDev) return { fatal, warn };
	// the same test as secureCookie (ECON-8): ORIGIN=HTTPS://… is an internet deploy too
	const internet = !isPlainHttp(origin);
	if (PLACEHOLDER_SALTS.includes(salt) || salt.length < 12) fatal.push('BET_SALT is a placeholder or shorter than 12 characters. It decides football results: set a long random secret.');
	if (!origin || origin === 'http://localhost:5173') fatal.push('ORIGIN is not set. Set it to the public URL, e.g. https://japa.example.ng.');
	else if (isPlainHttp(origin) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/i.test(origin)) warn.push('ORIGIN is plain http, so session cookies are not marked Secure. Fine on a home network; anything on the internet must use https.');
	if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) warn.push('VAPID keys are not set. Push uses keys generated into data/vapid.json; lose that file and every subscription breaks.');
	if (!vapidErr && /@example\.(com|org|net)\b/i.test(subject)) warn.push('VAPID_SUBJECT is still an @example address. Push services use it to reach you about problems: set mailto:<your real address>.');
	const scale = Number(env.TIME_SCALE ?? 1);
	if (scale !== 1)
		(internet ? fatal : warn).push(`TIME_SCALE=${scale}: every wait in the game (visas, shifts, cooldowns, the new-life wait) is ${scale} times shorter. Test copies only; an https deploy must use TIME_SCALE=1.`);
	if (env.RATE_LIMIT === 'off') (internet ? fatal : warn).push('RATE_LIMIT=off: every per-IP and per-player limit is disabled. Local tests only; an https deploy must use RATE_LIMIT=on.');
	// adapter-node reads its proxy settings straight from the process environment, not the env schema
	const proxy = process.env;
	if ((proxy.PROTOCOL_HEADER || proxy.HOST_HEADER) && !proxy.ADDRESS_HEADER)
		warn.push('PROTOCOL_HEADER/HOST_HEADER are set (so this runs behind a proxy) but ADDRESS_HEADER is not: every request looks like it comes from the proxy, and every per-IP limit (login, signup, /api/metric, public profiles) becomes one bucket all players share. Set ADDRESS_HEADER=x-forwarded-for and XFF_DEPTH to the number of proxies in front (usually 1).');
	return { fatal, warn };
}

export const HANDLE_RE = /^[a-zA-Z0-9_]{3,16}$/;

/** RFC 5321's limit on a whole address. Checked before any pattern runs. */
export const MAX_EMAIL = 254;
/**
 * EMAIL-REDOS: the old /^[^\s@]+@[^\s@]+\.[^\s@]+$/ backtracked quadratically ("a@" + 30k dots + "@" froze the server
 * for seconds). This one is linear: the length lookahead stops anything past 254 characters at once, the local part is
 * at most 64, and the domain labels cannot contain a dot, so there is only one way to split them.
 * The local part takes no quotes, brackets, commas, colons, semicolons or backslashes: RFC quoted forms ("bob"@example.com)
 * reach the same inbox as bob@example.com, but normalizeEmail would see a new one (mail caps, one account per inbox).
 */
export const EMAIL_RE = /^(?=.{3,254}$)[^\s@"(),:;<>[\]\\]{1,64}@[^\s@.]+(?:\.[^\s@.]+)+$/;
/** The one email check every form uses: a string, at most 254 characters, the shape above. */
export const validEmail = (email: unknown): email is string => typeof email === 'string' && email.length <= MAX_EMAIL && EMAIL_RE.test(email);

/**
 * One inbox, one form (ECON-3, DOS-4): lower-cased, a "+tag" dropped, and for Gmail the dots too
 * (googlemail.com is gmail.com). "Ada.Obi+japa2@GoogleMail.example" and "adaobi@gmail.example" reach the same person.
 * The tests use gmail.example, a reserved name no real inbox can have, so it follows the same rule.
 */
export function normalizeEmail(email: string): string {
	const e = String(email ?? '').trim().toLowerCase();
	const at = e.lastIndexOf('@');
	if (at < 1) return e;
	let local = e.slice(0, at);
	let domain = e.slice(at + 1);
	const plus = local.indexOf('+');
	if (plus > 0) local = local.slice(0, plus);
	if (domain === 'googlemail.com' || domain === 'googlemail.example') domain = domain.replace('google', 'g');
	if (domain === 'gmail.com' || domain === 'gmail.example') local = local.replace(/\./g, '');
	return `${local}@${domain}`;
}

/**
 * RESERVED-HANDLES: names that read as staff or as the game itself in chat, DMs, profiles and push titles.
 * Checked after folding (lower case, no underscores, trailing digits dropped, 0/1/3/4/5/7/8 read as o/i-or-l/e/a/s/t/b),
 * so "Adm1n_", "j4pa2024" and "_SUPPORT_" are caught too.
 */
export const RESERVED_HANDLES: readonly string[] = [
	'admin', 'administrator', 'root', 'sysadmin', 'superuser', 'support', 'help', 'helpdesk', 'helpline', 'staff', 'team', 'crew',
	'mod', 'mods', 'moderator', 'moderators', 'official', 'officials', 'japa', 'japalife', 'japaapp', 'japagame', 'japahq', 'noreply',
	'donotreply', 'system', 'security', 'safety', 'trust', 'owner', 'founder', 'ceo', 'dev', 'developer', 'developers', 'bot', 'server',
	'null', 'undefined', 'anonymous', 'unknown', 'deleted', 'everyone', 'here', 'verify', 'verified', 'verification', 'billing',
	'payment', 'payments', 'bank', 'info', 'contact', 'abuse', 'news', 'announcement', 'announcements', 'update', 'updates',
	'notification', 'notifications', 'alert', 'alerts', 'police', 'efcc', 'embassy', 'immigration', 'government', 'governor'
];
const RESERVED = new Set(RESERVED_HANDLES);
/**
 * A reserved word with up to three of these in front or behind is still reserved: "japa_team", "TheAdmin", "support247",
 * "modsquad", and compounds such as "TheJapaTeam", "Japa_Support_NG", "RealJapaStaff" or "Japa_Supp0rt_HQ".
 */
const RESERVED_AFFIXES = ['japa', 'team', 'crew', 'official', 'hq', 'desk', 'squad', 'the', 'real', 'app', 'ng', 'care', 'life', 'game', 'bot', 'news', 'help', 'support', 'staff', 'admin', 'mod', 'mods', 'info', 'service', 'uk', 'usa', 'naija', 'nigeria', 'lagos', 'abuja', 'gov', 'agent', 'agents'];
/** what may be left once the affixes are off: the reserved names, plus words that are only staff-like next to an affix ("Japa_Gov", "Japa_Agent") */
const RESERVED_CORES = new Set([...RESERVED_HANDLES, 'moderation', 'gov', 'agent', 'agents']);
const AFFIX_DEPTH = 3;
/** anywhere in the name; only words with no innocent use inside other words ("support" is not here: "arsenal_supporter"; "admin" neither: "Badmind") */
const RESERVED_INSIDE = ['administrator', 'moderator', 'official', 'noreply', 'donotreply', 'helpdesk', 'customercare', 'customerservice', 'customersupport'];
/**
 * Staff words that are reserved as a whole word of the name: "Admin_Tunde", "TheAdmin", "xAdmin". Words are split at
 * underscores and at a lower-to-upper case change, so "Badmind", "Madminded" and "Gladminds" (one word each) stay free.
 */
const STAFF_WORDS = new Set(['admin', 'admins', 'administrator', 'sysadmin', 'superuser', 'moderator', 'moderators', 'staff', 'official', 'noreply', 'helpdesk']);
const LEET: Record<string, string> = { '0': 'o', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b' };
/** l33t read both ways for "1" (i or l), and a typed "l" also read as "i" ("Admln") */
function readLeet(s: string): string[] {
	const forms = [s.replace(/[0134578]/g, (c) => (c === '1' ? 'i' : LEET[c])), s.replace(/[0134578]/g, (c) => (c === '1' ? 'l' : LEET[c]))];
	return [...new Set([...forms, ...forms.map((f) => f.replace(/l/g, 'i'))])];
}
function handleFolds(handle: string): string[] {
	const plain = String(handle ?? '').toLowerCase().replace(/_/g, '');
	// with and without the trailing digits: "admin2024" is admin, "officia1" is official
	const forms = [plain.replace(/\d+$/, ''), plain];
	return [...new Set(forms.flatMap(readLeet))];
}
/** the words of a handle: split at "_" and at a lower-to-upper change ("TheAdmin" → the, admin), trailing digits off, l33t read */
function handleWords(handle: string): string[] {
	return String(handle ?? '')
		.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
		.toLowerCase()
		.split('_')
		.filter(Boolean)
		.flatMap((w) => readLeet(w.replace(/\d+$/, '') || w));
}
/** strips up to AFFIX_DEPTH affixes from either end; true when any step leaves a reserved core */
function affixedReserved(f: string): boolean {
	let frontier = [f];
	for (let d = 0; d < AFFIX_DEPTH && frontier.length; d++) {
		const next = new Set<string>();
		for (const s of frontier)
			for (const a of RESERVED_AFFIXES) {
				if (s.length > a.length && s.startsWith(a)) next.add(s.slice(a.length));
				if (s.length > a.length && s.endsWith(a)) next.add(s.slice(0, -a.length));
			}
		for (const s of next) if (RESERVED_CORES.has(s)) return true;
		frontier = [...next];
	}
	return false;
}
/** True when nobody may sign up as (or rename to) this handle. */
export function reservedHandle(handle: string): boolean {
	if (handleWords(handle).some((w) => STAFF_WORDS.has(w))) return true;
	for (const f of handleFolds(handle)) {
		if (!f) continue;
		if (RESERVED.has(f)) return true;
		const inside = f.replace(/badminton/g, '');
		if (RESERVED_INSIDE.some((w) => inside.includes(w))) return true;
		if (affixedReserved(f)) return true;
	}
	return false;
}

/** Email verification token: "<issued at, base36>.<random>". The DB match proves it is ours; the prefix says how old it is. */
export const newToken = () => `${Date.now().toString(36)}.${randomBytes(24).toString('base64url')}`;
export const VERIFY_TTL_MS = 24 * 3_600_000;
export function tokenFresh(token: string, now = Date.now()) {
	const dot = token.indexOf('.');
	if (dot < 1) return false; // older tokens carried no date: treat them as expired
	const at = parseInt(token.slice(0, dot), 36);
	return Number.isFinite(at) && at <= now + 60_000 && now - at < VERIFY_TTL_MS;
}
