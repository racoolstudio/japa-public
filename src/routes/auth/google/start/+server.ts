import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { LOGIN } from '#lib/server/publicLimits.ts';
import { authorizeUrl, googleCfg, putState } from '#lib/server/google.ts';
import { pkcePair, randomToken } from '#lib/server/googleToken.ts';
import { safeNext } from '#lib/server/verifyPure.ts';
import { adminGate } from '#lib/server/adminGate.ts';
import { subOfUser } from '#lib/server/googleStore.ts';

/**
 * GET /auth/google/start?next=/path: begins "Continue with Google". A state, a nonce and a PKCE verifier go into one
 * short-lived signed cookie (10 minutes, HttpOnly, Secure, SameSite=Lax, __Host- on https) and the browser is sent to Google
 * with prompt=select_account. `?stepup=1` is an admin's fresh sign-in instead of the password (prompt=login, max_age=0).
 * Limited like login. With no Google settings the route does not exist (404).
 */
export const GET: RequestHandler = ({ url, cookies, locals, getClientAddress }) => {
	const cfg = googleCfg();
	if (!cfg) error(404, 'Not found');
	if (!allow(`google:${clientNetwork(getClientAddress())}`, LOGIN.perNet.rate, LOGIN.perNet.burst)) redirect(303, '/login?g=busy');
	const next = safeNext(url.searchParams.get('next'));
	const { verifier, challenge } = pkcePair();
	const stepup = url.searchParams.get('stepup') === '1' && !!locals.user && adminGate(locals.user, cookies) === 'stepup' && !!subOfUser(locals.user.id);
	const st = { s: randomToken(), n: randomToken(), v: verifier, next, m: stepup ? ('stepup' as const) : ('login' as const), t: Date.now(), ...(stepup ? { u: locals.user!.id } : {}) };
	putState(cookies, st);
	// SvelteKit's redirect() refuses a URL that is not on this site: Google's is sent as a plain 303 (the cookie above rides with it)
	return new Response(null, { status: 303, headers: { Location: authorizeUrl(cfg, st, challenge), 'Cache-Control': 'private, no-store' } });
};
