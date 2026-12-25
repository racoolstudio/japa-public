/**
 * Money and time helpers (PROPERTY-SPEC §1.1, phase 0): moved verbatim out of engine.ts so houses.ts can use them
 * without importing the engine (engine → houses → engine would be a cycle). engine.ts re-exports everything here
 * (`export * from './money.ts'`) and players.ts re-exports lagosWeek, so no import site changes.
 * Imports config.ts only.
 */
import { CURRENCY, DAY, FX_BASE, FX_CYCLE, FX_DAILY_DECAY, FX_EPOCH, HOUR, LAGOS_UTC_OFFSET_MS, WEEK_MS } from './config.ts';
import type { Currency } from './types.ts';

// ---------- money & time helpers ----------
/** How far the naira has fallen in the current FX cycle (1 = FX_BASE): 0.25 %/day for 26 days, back to 1 over 2. */
export function fxTrend(now: number): number {
	const t = Math.max(0, (now - FX_EPOCH) / DAY) % FX_CYCLE.days;
	const { days: c, weakDays: w } = FX_CYCLE;
	const exp = t <= w ? t : (w * (c - t)) / (c - w);
	return Math.pow(1 + FX_DAILY_DECAY, exp);
}

/** naira per one unit of `cur` at time `now` */
export function fxRate(cur: Currency, now: number): number {
	if (cur === 'NGN') return 1;
	const wobble = 1 + 0.015 * Math.sin(now / (36 * HOUR)) + 0.006 * Math.sin(now / (5 * HOUR));
	return FX_BASE[cur] * fxTrend(now) * wobble;
}

/** convert minor units of `cur` to minor units of naira */
export function toNaira(minor: number, cur: Currency, now: number): number {
	return Math.round(minor * fxRate(cur, now));
}
/** convert minor units of naira to minor units of `cur` */
export function fromNaira(nairaMinor: number, cur: Currency, now: number): number {
	return Math.round(nairaMinor / fxRate(cur, now));
}
/** convert between two currencies via naira */
export function convert(minor: number, from: Currency, to: Currency, now: number): number {
	if (from === to) return minor;
	return fromNaira(toNaira(minor, from, now), to, now);
}

export function fmtMoney(minor: number, cur: Currency): string {
	const { symbol } = CURRENCY[cur];
	const major = minor / 100;
	if (cur === 'NGN') return `${symbol}${Math.round(major).toLocaleString('en-NG')}`;
	// pence only when there are some: £25, £12.50 (naira never shows kobo)
	const whole = Math.round(minor) % 100 === 0;
	return `${symbol}${major.toLocaleString('en-GB', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}

/** next Saturday 00:00 Lagos time, as UTC ms */
export function nextRentDue(now: number): number {
	const lagos = now + LAGOS_UTC_OFFSET_MS;
	const d = new Date(lagos);
	const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
	const daysUntilSat = (6 - d.getUTCDay() + 7) % 7;
	let sat = midnight + daysUntilSat * DAY;
	if (sat <= lagos) sat += WEEK_MS;
	return sat - LAGOS_UTC_OFFSET_MS;
}

/** whole days since the epoch, in Lagos time */
export const lagosDay = (now: number) => Math.floor((now + LAGOS_UTC_OFFSET_MS) / DAY);
/** 'Thu 15 Oct, 10:00' in Lagos time, the same on every server and browser */
export const lagosDate = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
/**
 * Game week in Lagos time. It rolls over at Saturday 00:00 Lagos, the same moment rent falls due.
 * The epoch is a Thursday, so +5 days puts the boundary on Saturday. (Moved here from players.ts.)
 */
export const lagosWeek = (now = Date.now()) => Math.floor((now + LAGOS_UTC_OFFSET_MS + 5 * 86_400_000) / WEEK_MS);

/** public, unsalted: teams, prices and copy variants only. Never use it for anything a player could profit from predicting. */
export function hash32(s: string) {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
	return h >>> 0;
}

// ---------- HMAC-SHA256, synchronous and dependency-free (the engine also runs in the browser) ----------
const K256 = Uint32Array.from([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
	0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
	0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
	0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);
const ror = (x: number, n: number) => (x >>> n) | (x << (32 - n));
function sha256(msg: Uint8Array): Uint8Array {
	const len = msg.length;
	const buf = new Uint8Array(((len + 9 + 63) >> 6) << 6);
	buf.set(msg);
	buf[len] = 0x80;
	const dv = new DataView(buf.buffer);
	dv.setUint32(buf.length - 8, Math.floor(len / 0x20000000));
	dv.setUint32(buf.length - 4, (len * 8) >>> 0);
	const H = Uint32Array.from([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
	const w = new Uint32Array(64);
	for (let off = 0; off < buf.length; off += 64) {
		for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
		for (let i = 16; i < 64; i++) {
			const a = w[i - 15], b = w[i - 2];
			w[i] = w[i - 16] + (ror(a, 7) ^ ror(a, 18) ^ (a >>> 3)) + w[i - 7] + (ror(b, 17) ^ ror(b, 19) ^ (b >>> 10));
		}
		let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
		for (let i = 0; i < 64; i++) {
			const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
			const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
			h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
		}
		H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
	}
	const out = new Uint8Array(32);
	const ov = new DataView(out.buffer);
	for (let i = 0; i < 8; i++) ov.setUint32(i * 4, H[i]);
	return out;
}
const utf8 = new TextEncoder();
export function hmacSha256(key: string, msg: string): Uint8Array {
	let k: Uint8Array = utf8.encode(key);
	if (k.length > 64) k = sha256(k);
	const ipad = new Uint8Array(64), opad = new Uint8Array(64);
	for (let i = 0; i < 64; i++) {
		ipad[i] = (k[i] ?? 0) ^ 0x36;
		opad[i] = (k[i] ?? 0) ^ 0x5c;
	}
	const m = utf8.encode(msg);
	const inner = new Uint8Array(64 + m.length);
	inner.set(ipad);
	inner.set(m, 64);
	const outer = new Uint8Array(64 + 32);
	outer.set(opad);
	outer.set(sha256(inner), 64);
	return sha256(outer);
}
/** a secret roll in [0, 1): HMAC-SHA256(BET_SALT, label). Past results reveal nothing about future ones. */
export function secretRoll(salt: string, label: string): number {
	const d = hmacSha256(salt, label);
	return (((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0) / 0x100000000;
}
