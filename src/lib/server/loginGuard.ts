import { createHash, randomBytes } from 'node:crypto';
import { LOGIN } from './publicLimits.ts';

/**
 * Login state shared by /login and /login/link: which account × network pairs logged in lately, and the one-time
 * login links the account-wide alarm sends instead of a blanket "too many attempts" (AUTH-LOCKOUT). In memory,
 * like the rate-limit buckets: one process. A restart forgets both; a player then simply logs in again.
 */

const sha = (s: string) => createHash('sha256').update(s).digest('base64url');

/** The bucket name for a typed name that is no account: fixed size, so a long paste cannot grow the server's memory. */
export const unknownKey = (who: string) => `x${sha(who).slice(0, 16)}`;

/** account × network pairs that logged in lately: the account-wide alarm does not lock a player out of their own wifi */
const knownGood = new Map<string, number>();
export function isKnownGood(key: string, now = Date.now()) {
	return (knownGood.get(key) ?? 0) > now;
}
export function rememberGood(key: string, now = Date.now()) {
	knownGood.delete(key);
	knownGood.set(key, now + LOGIN.knownGoodMs);
	if (knownGood.size > 50_000) for (const k of knownGood.keys()) if (knownGood.delete(k) && knownGood.size <= 40_000) break;
}

/** Pending login links by the hash of their token (the token itself only travels in the mail). */
const links = new Map<string, { userId: number; exp: number }>();

/** Mints a one-time login link token for `userId`, valid LOGIN.link.ttlMs. */
export function issueLoginLink(userId: number, now = Date.now()): string {
	const token = randomBytes(32).toString('base64url');
	links.set(sha(token), { userId, exp: now + LOGIN.link.ttlMs });
	if (links.size > LOGIN.link.maxPending) {
		for (const [k, v] of links) if (v.exp <= now) links.delete(k);
		// still too many: the oldest go first (Map keeps insertion order)
		for (const k of links.keys()) {
			if (links.size <= LOGIN.link.maxPending) break;
			links.delete(k);
		}
	}
	return token;
}

function find(token: string, now: number) {
	if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
	const key = sha(token);
	const hit = links.get(key);
	if (!hit) return null;
	if (hit.exp <= now) {
		links.delete(key);
		return null;
	}
	return { key, userId: hit.userId };
}
/** Who a link belongs to, without spending it (a mail scanner's GET must not use it up). */
export function peekLoginLink(token: string, now = Date.now()): number | null {
	return find(token, now)?.userId ?? null;
}
/** Spends a link: the user id once, then null. */
export function takeLoginLink(token: string, now = Date.now()): number | null {
	const hit = find(token, now);
	if (!hit) return null;
	links.delete(hit.key);
	return hit.userId;
}
