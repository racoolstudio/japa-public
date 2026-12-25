import { createHash } from 'node:crypto';
import * as env from '$app/env/private';

/**
 * Bounds on the bucket map (DOS-1). A key can carry what a client typed (a login name, up to the 64 KB body limit that
 * hooks.server.ts applies to every route but the voice-note upload, whose bytes never reach a key), and
 * nothing used to be freed below 50,000 entries, so failed logins with long names grew the heap until the process died.
 * Now: a key past `keyMax` characters is stored as a short prefix plus a hash; buckets that have refilled to full are
 * swept at most every `sweepEveryMs` once the map passes `sweepAbove`; and past `hardMax` the least recently used go
 * first, as a last resort. Worst case is about `hardMax` × 300 bytes (~30 MB).
 */
export const BUCKET_LIMITS = { keyMax: 160, sweepAbove: 50_000, sweepEveryMs: 5_000, hardMax: 100_000 } as const;

type Bucket = { tokens: number; at: number; fullAt: number };
/** In-memory token buckets. One process, so this is enough until it is not. Map order = least recently used first. */
const buckets = new Map<string, Bucket>();
let lastSweep = 0;

/**
 * The key a bucket is stored under: as is when short, else its first 64 characters and a hash of the whole. The prefix is
 * copied through a Buffer: `key.slice()` is a V8 sliced string that keeps the whole original alive (100 keys of 400 KB
 * held 38 MB), and the copy holds only its 64 characters.
 */
export function bucketKey(key: string): string {
	if (key.length <= BUCKET_LIMITS.keyMax) return key;
	return `${Buffer.from(key.slice(0, 64)).toString()}#${createHash('sha256').update(key).digest('base64url')}`;
}

/**
 * Buckets the last-resort eviction never drops: the per-account login alarm (`login-fail:u<id>`, LOGIN.acctFails). A
 * flood of 100k distinct keys (an IPv6 /48 holds 65,536 networks) used to push a drained alarm out of the map, and its
 * account got a fresh 100 guesses. There is at most one per account, so keeping them cannot grow the map without bound;
 * the full-bucket sweep still drops them once they have refilled.
 */
const PINNED = /^login-fail:u\d+$/;

function prune(now: number, keep: string) {
	if (now - lastSweep >= BUCKET_LIMITS.sweepEveryMs) {
		lastSweep = now;
		// only a bucket that has refilled to full is the same as no bucket: dropping a half-empty one
		// (a slow login bucket) would hand its owner a fresh burst
		for (const [k, v] of buckets) if (now >= v.fullAt && k !== keep) buckets.delete(k);
	}
	// last resort against a flood of distinct keys that never refill: the least recently touched go first
	if (buckets.size > BUCKET_LIMITS.hardMax) {
		const target = Math.floor(BUCKET_LIMITS.hardMax * 0.9);
		for (const k of buckets.keys()) {
			if (buckets.size <= target) break;
			if (k !== keep && !PINNED.test(k)) buckets.delete(k);
		}
	}
}

function refill(rawKey: string, ratePerSec: number, burst: number, now: number) {
	const key = bucketKey(rawKey);
	let b = buckets.get(key);
	if (b) buckets.delete(key); // set again below: moves it to the back (most recently used)
	else b = { tokens: burst, at: now, fullAt: now };
	b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * ratePerSec);
	b.at = now;
	buckets.set(key, b);
	if (buckets.size > BUCKET_LIMITS.sweepAbove) prune(now, key);
	return b;
}
function take(b: Bucket, ratePerSec: number, burst: number) {
	b.tokens = Math.max(0, b.tokens - 1);
	b.fullAt = b.at + ((burst - b.tokens) / ratePerSec) * 1000;
}

export function allow(key: string, ratePerSec: number, burst: number): boolean {
	if (env.RATE_LIMIT === 'off') return true;
	const b = refill(key, ratePerSec, burst, Date.now());
	if (b.tokens < 1) return false;
	take(b, ratePerSec, burst);
	return true;
}

/**
 * For buckets that only failures drain (login): `hasToken` checks without spending, `spendToken` spends one
 * before the slow check (so parallel attempts cannot all pass on the same token), and `refundToken` gives it
 * back when the attempt succeeded. A player who types the right password never empties their own bucket.
 */
export function hasToken(key: string, ratePerSec: number, burst: number): boolean {
	if (env.RATE_LIMIT === 'off') return true;
	return refill(key, ratePerSec, burst, Date.now()).tokens >= 1;
}
export function spendToken(key: string, ratePerSec: number, burst: number): void {
	if (env.RATE_LIMIT === 'off') return;
	take(refill(key, ratePerSec, burst, Date.now()), ratePerSec, burst);
}
/** Gives back the token an attempt spent up front, once it turned out not to be a failure. */
export function refundToken(key: string, ratePerSec: number, burst: number): void {
	if (env.RATE_LIMIT === 'off') return;
	const b = refill(key, ratePerSec, burst, Date.now());
	b.tokens = Math.min(burst, b.tokens + 1);
	b.fullAt = b.at + ((burst - b.tokens) / ratePerSec) * 1000;
}
/** Forgets a bucket (a successful login clears that network's failures for the account). */
export function clearBucket(key: string): void {
	buckets.delete(bucketKey(key));
}
/** How many buckets are held (tests, /admin). */
export const bucketCount = () => buckets.size;

/**
 * The client's network, for every per-IP bucket (DOS-3): an IPv4 address as is, an IPv6 one by its /64, because one
 * home line or VPS holds a whole /64 and could otherwise take a fresh bucket per address. "::ffff:1.2.3.4" is IPv4.
 * Leading zeros and case are folded, so every spelling of one network gives one key (::ffff:cb00:7109 is 203.0.113.9).
 * Anything that is not an IP (a test double) comes back trimmed to 64 characters.
 */
export function clientNetwork(ip: string): string {
	const s = String(ip ?? '')
		.trim()
		.toLowerCase()
		.replace(/^\[|\]$/g, '')
		.replace(/%.*$/, '');
	const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
	if (v4) return v4[1];
	// the hex spelling of an IPv4-mapped address (::ffff:cb00:7109) is that IPv4 too, not the shared 0:0:0:0::/64
	const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(s);
	if (hex) {
		const [a, b] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
		return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
	}
	const parts = s.split('::');
	if (!s.includes(':') || parts.length > 2 || !/^[0-9a-f:.]+$/.test(s)) return s.slice(0, 64);
	const groups = (p: string) => (p ? p.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g])) : []);
	const head = groups(parts[0]);
	const tail = parts.length > 1 ? groups(parts[1]) : [];
	const full = parts.length > 1 ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
	return `${full
		.slice(0, 4)
		.map((g) => g.replace(/^0+(?=.)/, '') || '0')
		.join(':')}::/64`;
}

const memos = new Map<string, { at: number; value: unknown }>();
/** Short-lived cache for public all-player numbers: one computation per `ttlMs`, however many visitors (or bots) come. */
export function memo<T>(key: string, ttlMs: number, fn: () => T): T {
	const now = Date.now();
	const hit = memos.get(key);
	if (hit && now - hit.at < ttlMs) return hit.value as T;
	const value = fn();
	if (memos.size >= 1_000 && !hit) memos.clear(); // keys are a fixed few; a runaway caller must not grow this forever
	memos.set(key, { at: now, value });
	return value;
}

/** Shared TTLs so every page that shows the same number shows the same value. */
export const PUBLIC_TTL = { economy: 60_000, homes: 60_000 } as const;
