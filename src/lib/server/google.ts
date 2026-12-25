/**
 * "Continue with Google": the settings, the cookies of one sign-in, the three Google calls (authorize URL, code exchange,
 * the JWKS) and where they point. No Google script is ever loaded and no library is used: fetch and node:crypto only.
 * With GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET missing there is no button and the routes answer 404.
 *
 * Development only: `setFakeProvider` (POST /api/dev/google-fake) points the three URLs and the client at a fake provider the
 * e2e specs run in-process. In a production build `dev` is false and every call of it is ignored.
 */
import type { Cookies } from '@sveltejs/kit';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { dev } from '$app/env';
import * as env from '$app/env/private';
import { secureCookie } from './auth.ts';
import { googleSwitchOn } from './gameSwitches.ts';
import { maxAgeOf, type GoogleReason, type JsonWebKey } from './googleToken.ts';

const REAL = { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', jwks: 'https://www.googleapis.com/oauth2/v3/certs' } as const;
export interface GoogleCfg {
	clientId: string;
	clientSecret: string;
	auth: string;
	token: string;
	jwks: string;
	redirectUri: string;
}
let fake: Pick<GoogleCfg, 'clientId' | 'clientSecret' | 'auth' | 'token' | 'jwks'> | null = null;

/** dev only (ignored in production): point the sign-in at a fake provider, or `null` to put it back */
export function setFakeProvider(o: typeof fake): boolean {
	if (!dev) return false;
	fake = o;
	jwks = null;
	return true;
}
const origin = () => (env.ORIGIN ?? 'http://localhost:5173').replace(/\/+$/, '');
export function googleCfg(): GoogleCfg | null {
	const redirectUri = `${origin()}/auth/google/callback`;
	if (dev && fake) return { ...fake, redirectUri };
	const clientId = env.GOOGLE_CLIENT_ID ?? '';
	const clientSecret = env.GOOGLE_CLIENT_SECRET ?? '';
	if (!clientId || !clientSecret) return null;
	return { clientId, clientSecret, ...REAL, redirectUri };
}
/** is the button shown (the login and signup pages ask through their loads): the settings are there AND the owner's Google switch (/admin/controls) is on */
export const googleOn = (): boolean => googleCfg() !== null && googleSwitchOn();

// ---------------------------------------------------------------- the cookies of one sign-in

/** the state of a sign-in that is under way: what the callback must find again (HMAC-signed, 10 minutes) */
export interface GoogleState {
	s: string;
	n: string;
	v: string;
	next: string;
	/** login: a sign-in or a sign-up; stepup: an admin's fresh sign-in instead of a password */
	m: 'login' | 'stepup';
	t: number;
	/** the account that asked for the step-up */
	u?: number;
}
const key = () => createHmac('sha256', 'japa-google-oauth').update(env.BET_SALT ?? '').digest();
const sign = (payload: string): string => createHmac('sha256', key()).update(payload).digest('base64url');
const pack = (v: object): string => {
	const p = Buffer.from(JSON.stringify(v)).toString('base64url');
	return `${p}.${sign(p)}`;
};
function unpack<T>(raw: string | undefined): T | null {
	if (!raw || raw.length > 2048) return null;
	const dot = raw.indexOf('.');
	if (dot < 1) return null;
	const p = raw.slice(0, dot);
	const a = Buffer.from(raw.slice(dot + 1)), b = Buffer.from(sign(p));
	if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
	try {
		return JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) as T;
	} catch {
		return null;
	}
}
/** __Host- on https (Secure, Path=/, no Domain); the plain name on dev and plain-http hosts, which cannot set Secure cookies */
const stateName = () => (secureCookie() ? '__Host-japa_goog' : 'japa_goog');
const pendName = () => (secureCookie() ? '__Host-japa_gpend' : 'japa_gpend');
const opts = (maxAge: number) => ({ path: '/', httpOnly: true, sameSite: 'lax' as const, secure: secureCookie(), maxAge });

export function putState(cookies: Cookies, st: GoogleState): void {
	cookies.set(stateName(), pack(st), opts(600));
}
/** reads the sign-in's state and clears it, whatever it holds: a state is good for one callback */
export function takeState(cookies: Cookies): GoogleState | null {
	const raw = cookies.get(stateName());
	cookies.delete(stateName(), { path: '/', secure: secureCookie() });
	const st = unpack<GoogleState>(raw);
	if (!st || typeof st.s !== 'string' || typeof st.n !== 'string' || typeof st.v !== 'string' || typeof st.t !== 'number') return null;
	if (Date.now() - st.t > 10 * 60_000 || st.t > Date.now() + 60_000) return null;
	return st;
}
/** the sign-up in progress (the row's id; the row holds the Google identity, never the URL or the cookie) */
export const PENDING_MS = 15 * 60_000;
export function putPending(cookies: Cookies, id: string): void {
	cookies.set(pendName(), pack({ id, t: Date.now() }), opts(PENDING_MS / 1000));
}
export function pendingId(cookies: Cookies): string | null {
	const v = unpack<{ id?: string; t?: number }>(cookies.get(pendName()));
	return v && typeof v.id === 'string' && typeof v.t === 'number' && Date.now() - v.t <= PENDING_MS ? v.id : null;
}
export function dropPending(cookies: Cookies): void {
	cookies.delete(pendName(), { path: '/', secure: secureCookie() });
}
export const sameString = (a: string, b: string): boolean => {
	const x = Buffer.from(a), y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
};

// ---------------------------------------------------------------- the calls

export function authorizeUrl(cfg: GoogleCfg, st: GoogleState, challenge: string): string {
	const p = new URLSearchParams({
		client_id: cfg.clientId,
		redirect_uri: cfg.redirectUri,
		response_type: 'code',
		scope: 'openid email profile',
		state: st.s,
		nonce: st.n,
		code_challenge: challenge,
		code_challenge_method: 'S256',
		// a step-up must be a sign-in that just happened, not a session Google already had
		prompt: st.m === 'stepup' ? 'login' : 'select_account'
	});
	if (st.m === 'stepup') p.set('max_age', '0');
	return `${cfg.auth}${cfg.auth.includes('?') ? '&' : '?'}${p}`;
}

/** the code for an id token, server side, with the secret and the PKCE verifier */
export async function exchangeCode(cfg: GoogleCfg, code: string, verifier: string): Promise<string> {
	const res = await fetch(cfg.token, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
		body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: 'authorization_code', code_verifier: verifier }),
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) throw new Error(`token endpoint answered ${res.status}`);
	const j = (await res.json()) as { id_token?: unknown };
	if (typeof j.id_token !== 'string') throw new Error('no id_token in the answer');
	return j.id_token;
}

let jwks: { keys: Map<string, JsonWebKey>; until: number; at: number } | null = null;
async function loadKeys(cfg: GoogleCfg): Promise<void> {
	const res = await fetch(cfg.jwks, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8_000) });
	if (!res.ok) throw new Error(`jwks answered ${res.status}`);
	const j = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
	const keys = new Map<string, JsonWebKey>();
	for (const k of j.keys ?? []) if (k && typeof k.kid === 'string' && k.kty === 'RSA') keys.set(k.kid, k);
	const now = Date.now();
	jwks = { keys, until: now + maxAgeOf(res.headers.get('cache-control')) * 1000, at: now };
}
/** Google's key for this id, kept as long as Cache-Control says; an unknown id refreshes the set at most once a minute */
export async function jwkFor(kid: string): Promise<JsonWebKey | null> {
	const cfg = googleCfg();
	if (!cfg) return null;
	const now = Date.now();
	if (!jwks || jwks.until <= now) await loadKeys(cfg);
	let k = jwks!.keys.get(kid) ?? null;
	if (!k && now - jwks!.at > 60_000) {
		await loadKeys(cfg);
		k = jwks!.keys.get(kid) ?? null;
	}
	return k;
}

/** the words of a refusal on /login (the callback sends `?g=<code>`; never a reason from inside) */
export const GOOGLE_MESSAGES: Record<string, string> = {
	denied: 'Google sign-in was cancelled. You can try again, or log in with your handle.',
	state: 'That Google sign-in expired or did not match. Try again.',
	failed: 'Google sign-in did not work. Try again, or log in with your handle.',
	unverified: 'Google has not verified that email address, so we cannot use it.',
	busy: 'Too many attempts. Breathe.',
	conflict: 'That email already belongs to an account that is linked to a different Google account.',
	expired: 'That Google sign-up expired. Start again.',
	paused: 'Google sign-in is switched off for now. Log in with your handle and password.'
};
export function reasonCode(r: GoogleReason): 'unverified' | 'failed' {
	return r === 'unverified' ? 'unverified' : 'failed';
}
