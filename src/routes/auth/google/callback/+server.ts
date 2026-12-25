import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { LOGIN } from '#lib/server/publicLimits.ts';
import { createSession, sessionIdOf } from '#lib/server/auth.ts';
import { exchangeCode, googleCfg, jwkFor, putPending, reasonCode, sameString, takeState } from '#lib/server/google.ts';
import { freshSince, GoogleError, verifyIdToken, type IdClaims } from '#lib/server/googleToken.ts';
import { resolveGoogle, subOfUser, userOfSub } from '#lib/server/googleStore.ts';
import { googleSignInAllowed } from '#lib/server/gameSwitches.ts';
import { recordStepUp } from '#lib/server/adminGate.ts';
import { logAction } from '#lib/server/placechat/mod.ts';
import { safeNext } from '#lib/server/verifyPure.ts';

/**
 * GET /auth/google/callback: the state is checked against the cookie (and the cookie is cleared, whatever happens), the
 * code is exchanged server side with the secret and the PKCE verifier, and the id token is verified here (RS256 against
 * Google's keys, iss, aud, exp, iat, nonce, email_verified). Anything that fails ends on a login page with a friendly line;
 * the reason goes to the server log, never to the browser. Then: a known Google id logs in; the same inbox links (verified
 * account) or is taken over (unverified: password cleared, sessions ended); a new person picks a handle on /signup/google.
 */
export const GET: RequestHandler = async ({ url, cookies, locals, getClientAddress }) => {
	const cfg = googleCfg();
	if (!cfg) error(404, 'Not found');
	const st = takeState(cookies);
	const back: (g: string) => never = (g) => redirect(303, st?.m === 'stepup' ? `/admin/confirm?g=${g}&next=${encodeURIComponent(st.next)}` : `/login?g=${g}`);
	if (!allow(`google:${clientNetwork(getClientAddress())}`, LOGIN.perNet.rate, LOGIN.perNet.burst)) back('busy');
	if (url.searchParams.get('error')) back('denied');
	const code = url.searchParams.get('code') ?? '';
	const state = url.searchParams.get('state') ?? '';
	if (!st || !code || code.length > 2048 || !state || !sameString(state, st.s)) back('state');
	let claims: IdClaims;
	try {
		const idToken = await exchangeCode(cfg, code, st!.v);
		claims = await verifyIdToken(idToken, { clientId: cfg.clientId, nonce: st!.n, key: jwkFor });
	} catch (e) {
		console.warn(`[google] sign-in refused: ${e instanceof GoogleError ? e.reason : (e as Error).message}`);
		return back(e instanceof GoogleError ? reasonCode(e.reason) : 'failed');
	}

	// an admin's fresh sign-in instead of a password
	if (st!.m === 'stepup') {
		const user = locals.user;
		const sid = sessionIdOf(cookies);
		const ok = !!user && user.isAdmin && user.id === st!.u && !!sid && subOfUser(user.id) === claims.sub && freshSince(claims, st!.t);
		if (!ok || !user || !sid) {
			if (user) logAction(user.id, 'stepup-fail', null, null, 'google sign-in did not match', Date.now());
			console.warn('[admin] step-up by Google refused');
			return back('failed');
		}
		recordStepUp(sid, Date.now());
		logAction(user.id, 'stepup', null, null, 'google sign-in', Date.now());
		console.log(`[admin] step-up confirmed for @${user.handle} (Google)`);
		redirect(303, safeNext(st!.next));
	}

	// the owner's Google switch (/admin/controls): off, only an admin's own linked account gets in this way (never a new person,
	// and nothing is linked or taken over), so the owner can always sign in
	if (!googleSignInAllowed(userOfSub(claims.sub))) back('paused');
	const out = resolveGoogle(claims);
	if (out.kind === 'conflict') back('conflict');
	if (out.kind === 'new') {
		putPending(cookies, out.pendingId);
		redirect(303, '/signup/google');
	}
	if (out.kind === 'login') {
		createSession(out.userId, cookies);
		redirect(303, safeNext(st!.next));
	}
	return back('failed');
};
