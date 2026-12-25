/**
 * Abuse limits for the public, logged-out routes (signup, login, advertise, /api/metric), in one place so they
 * are easy to tune. A rate is tokens per second, a burst is how many fit at once. Every per-IP key goes through
 * clientNetwork() (ratelimit.ts): an IPv4 address as is, an IPv6 address by its /64, because one ordinary host
 * holds a whole /64 and could otherwise take a fresh bucket for every address in it.
 */

import { MAX_EMAIL, MAX_PASSWORD } from './auth.ts';

const HOUR = 3600;

/** Longest accepted form fields. Anything longer is refused before it is stored, hashed or used as a bucket key. */
export const FIELD = {
	/** RFC 5321's limit for a whole address (auth.ts, shared with validEmail) */
	email: MAX_EMAIL,
	/** the login box takes a handle or an email */
	who: MAX_EMAIL,
	/** a passphrase manager's longest is far below the max (auth.ts, shared with changePassword); argon2 never sees more */
	password: { min: 8, max: MAX_PASSWORD },
	business: 120,
	adMessage: 1000
} as const;

export const SIGNUP = {
	/** per network: 5 at once, then one every 10 s */
	perNet: { rate: 0.1, burst: 5 },
	/** the whole site: 1,800 an hour, 120 at once. A backstop against many networks at once (each signup is an argon2 hash and a row on disk). */
	site: { rate: 0.5, burst: 120 },
	/** the "someone tried to sign up with your email" note: one an hour per address */
	clashMail: { rate: 1 / HOUR, burst: 1 }
} as const;

/** the /admin password step-up (adminGate.ts): like login, a short lockout after 5 wrong passwords */
export const STEPUP = {
	/** attempts per network, right or wrong */
	perNet: { rate: 0.2, burst: 10 },
	/** wrong passwords per account, and per account and network: 5 at once, then one every 2 minutes */
	fails: { rate: 1 / 120, burst: 5 }
} as const;

export const LOGIN = {
	/** attempts per network, right or wrong */
	perNet: { rate: 0.2, burst: 10 },
	/** failed logins per account and guessing network: 8 at once, then one every 2 minutes */
	netFails: { rate: 1 / 120, burst: 8 },
	/** failed logins per account from everywhere: the alarm for a botnet (100 an hour) */
	acctFails: { rate: 100 / HOUR, burst: 100 },
	/** an account × network pair that logged in lately skips the alarm for this long */
	knownGoodMs: 30 * 86_400_000,
	/**
	 * While the alarm is empty, the right password from a network the player never used does not log in: it mails a
	 * one-time login link to the account's email instead (verified or not: using it proves the inbox). The answer on screen is the same, right password
	 * or wrong, so the alarm still caps guessing.
	 */
	link: { ttlMs: 15 * 60_000, perAccount: { rate: 1 / 300, burst: 2 }, maxPending: 5000 }
} as const;

export const AD = {
	/**
	 * per network: 3 at once, then one every 10 minutes. Well under the site ceiling (GROW-2: at one every 20 s a single
	 * network could keep the form closed for every business and push real requests out of the AD.keep window).
	 */
	perNet: { rate: 1 / 600, burst: 3 },
	/** the whole site: 30 an hour, 20 at once (real requests are a handful a day) */
	site: { rate: 30 / HOUR, burst: 20 },
	/** ad_requests keeps only the newest this many rows (the moderator reads the newest 100) */
	keep: 500
} as const;

export const METRIC = {
	/** anonymous counters (shares, quiz, arrivals) per network */
	perNet: { rate: 0.2, burst: 12 }
} as const;

/**
 * "Forgot password?" (/forgot, /reset; src/lib/server/passwordReset.ts). The answer is always the same, so none of these
 * limits tells anybody whether an account exists: a refused ask says "wait", whoever was named.
 */
export const RESET = {
	/** asks per exact address: 5 at once, then one a minute (for an IPv4 address this is the limit that bites) */
	perIp: { rate: 1 / 60, burst: 5 },
	/** asks per network (an IPv6 /64, which holds a whole host's addresses; an IPv4 address is its own network): 12 at once, then one every 20 s */
	perNet: { rate: 1 / 20, burst: 12 },
	/** the whole site: 30 an hour, 20 at once. A backstop: each real ask is a mail, and the provider's day is small */
	site: { rate: 30 / HOUR, burst: 20 },
	/** links one account can be sent, whatever network asks (SQLite, so a restart does not reset it and RATE_LIMIT=off does not remove it) */
	perAccount: { hour: 3, day: 6 },
	/** setting the new password (the form at /reset) per network: 8 at once, then one every 10 s */
	setNet: { rate: 0.1, burst: 8 },
	/** a link works this long, once */
	ttlMs: 30 * 60_000,
	/** every answer to an ask takes at least this long, account or no account, so its time says nothing */
	floorMs: 400
} as const;
