/**
 * Verifying a Google id token ourselves (no library): RS256 against a key of Google's JWKS, then the claims. Pure apart
 * from the key lookup it is handed, so scripts/google-rules.ts checks it with a locally generated RSA key. Nothing here
 * trusts the token's own say-so: the algorithm is fixed to RS256 (never `none`, never HS256 with a public key), the key
 * comes from the JWKS by `kid`, and every claim is checked before any of it is used.
 *   iss  accounts.google.com or https://accounts.google.com
 *   aud  our client id (a list must name it, and its azp must be it)
 *   exp  not past, iat not in the future, both with a small skew
 *   nonce  the one this sign-in started with
 *   email_verified  true (Google has proven the address)
 */
import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify as rsaVerify } from 'node:crypto';

/** one key of a JWKS (RFC 7517), as Google serves it */
export interface JsonWebKey {
	kty?: string;
	kid?: string;
	alg?: string;
	use?: string;
	n?: string;
	e?: string;
	[k: string]: unknown;
}

export type GoogleReason = 'format' | 'alg' | 'kid' | 'signature' | 'iss' | 'aud' | 'expired' | 'iat' | 'nonce' | 'email' | 'unverified' | 'sub' | 'auth_time';
export class GoogleError extends Error {
	constructor(public reason: GoogleReason) {
		super(`google id token refused: ${reason}`);
	}
}
export interface IdClaims {
	sub: string;
	email: string;
	name: string;
	/** when the person last signed in to Google, seconds (present when the sign-in asked for max_age) */
	authTime: number | null;
	iat: number;
	exp: number;
}
export interface VerifyOptions {
	clientId: string;
	nonce: string;
	/** the JWKS entry for this key id, or null */
	key: (kid: string) => Promise<JsonWebKey | null> | JsonWebKey | null;
	now?: number;
	skewSec?: number;
}

const ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const B64 = /^[A-Za-z0-9_-]+$/;
const dec = (s: string): Buffer => Buffer.from(s, 'base64url');
const same = (a: string, b: string): boolean => {
	const x = Buffer.from(a), y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
};
function json(part: string): Record<string, unknown> {
	if (!B64.test(part)) throw new GoogleError('format');
	try {
		const v = JSON.parse(dec(part).toString('utf8')) as unknown;
		if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
		return v as Record<string, unknown>;
	} catch {
		throw new GoogleError('format');
	}
}

export async function verifyIdToken(token: string, o: VerifyOptions): Promise<IdClaims> {
	if (typeof token !== 'string' || token.length > 8192) throw new GoogleError('format');
	const parts = token.split('.');
	if (parts.length !== 3 || !B64.test(parts[2])) throw new GoogleError('format');
	const header = json(parts[0]);
	if (header.alg !== 'RS256') throw new GoogleError('alg');
	if (typeof header.kid !== 'string' || !header.kid || header.kid.length > 128) throw new GoogleError('kid');
	const jwk = await o.key(header.kid);
	if (!jwk || jwk.kty !== 'RSA' || (jwk.alg && jwk.alg !== 'RS256') || (jwk.use && jwk.use !== 'sig')) throw new GoogleError('kid');
	let ok = false;
	try {
		ok = rsaVerify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk as never, format: 'jwk' }), dec(parts[2]));
	} catch {
		ok = false;
	}
	if (!ok) throw new GoogleError('signature');
	const c = json(parts[1]);
	const now = Math.floor((o.now ?? Date.now()) / 1000);
	const skew = o.skewSec ?? 60;
	if (typeof c.iss !== 'string' || !ISSUERS.has(c.iss)) throw new GoogleError('iss');
	const aud = c.aud;
	if (typeof aud === 'string' ? aud !== o.clientId : !(Array.isArray(aud) && aud.includes(o.clientId) && c.azp === o.clientId)) throw new GoogleError('aud');
	if (typeof c.exp !== 'number' || !Number.isFinite(c.exp) || c.exp + skew < now) throw new GoogleError('expired');
	if (typeof c.iat !== 'number' || !Number.isFinite(c.iat) || c.iat - skew > now || c.iat > c.exp) throw new GoogleError('iat');
	if (typeof c.nonce !== 'string' || !o.nonce || !same(c.nonce, o.nonce)) throw new GoogleError('nonce');
	if (c.email_verified !== true && c.email_verified !== 'true') throw new GoogleError('unverified');
	if (typeof c.sub !== 'string' || !c.sub || c.sub.length > 255) throw new GoogleError('sub');
	if (typeof c.email !== 'string' || c.email.length < 3 || c.email.length > 254 || !c.email.includes('@')) throw new GoogleError('email');
	return {
		sub: c.sub,
		email: c.email.trim().toLowerCase(),
		name: typeof c.name === 'string' ? c.name.slice(0, 100) : '',
		authTime: typeof c.auth_time === 'number' && Number.isFinite(c.auth_time) ? c.auth_time : null,
		iat: c.iat,
		exp: c.exp
	};
}

/** a sign-in that was asked to be fresh (prompt=login, max_age=0): the person must have signed in to Google since `since` */
export function freshSince(claims: IdClaims, sinceMs: number, skewSec = 60): boolean {
	return claims.authTime !== null && claims.authTime >= Math.floor(sinceMs / 1000) - skewSec;
}

// ---------------------------------------------------------------- PKCE and the JWKS cache

/** a PKCE verifier (43 to 128 characters, RFC 7636) and its S256 challenge */
export function pkcePair(): { verifier: string; challenge: string } {
	const verifier = randomBytes(48).toString('base64url');
	return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}
export const randomToken = (bytes = 24): string => randomBytes(bytes).toString('base64url');

/** seconds a JWKS answer may be kept, from its Cache-Control: max-age (clamped to 1 minute .. 1 day; 5 minutes when it says nothing) */
export function maxAgeOf(cacheControl: string | null | undefined): number {
	const m = /(?:^|[,\s])max-age=(\d{1,9})(?:[,\s]|$)/i.exec(cacheControl ?? '');
	const n = m ? Number(m[1]) : 300;
	return Math.max(60, Math.min(86_400, n));
}
