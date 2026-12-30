import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { eq } from 'drizzle-orm';
import { db, schema } from '#lib/server/db/index.ts';
import { checkLogin, MAX_PASSWORD, sessionIdOf } from '#lib/server/auth.ts';
import { adminGate, recordStepUp, stepUpLimits } from '#lib/server/adminGate.ts';
import { clientNetwork } from '#lib/server/ratelimit.ts';
import { logAction } from '#lib/server/placechat/mod.ts';
import { maskedFor, safeNext } from '#lib/server/verify.ts';
import { subOfUser } from '#lib/server/googleStore.ts';
import { googleCfg, GOOGLE_MESSAGES } from '#lib/server/google.ts';

/**
 * /admin/confirm: "Confirm your password to open admin" (the step-up, src/lib/server/adminGate.ts). hooks.server.ts sends every
 * /admin request here while an admin's login is older than 12 hours (and an ADMIN_EMAILS account that is not verified yet:
 * "Verify your email to open admin"). Everybody else gets the 404 of every other /admin page. The password is checked with
 * the login's own argon2 verify and the login's own kind of limits (per network, per account, per account and network: five
 * wrong ones lock it for a couple of minutes); the moderators' log says that it happened and when, never the password.
 * Japa has no Google sign-in, so every account has a password; a login with none is told to log out and back in (a new
 * login starts the 12 hours over).
 */
const BREATHE = 'Too many attempts. Wait a couple of minutes.';
const adminNext = (raw: unknown): string => {
	const n = safeNext(raw);
	return n === '/admin' || n.startsWith('/admin/') ? n : '/admin';
};

export const load: PageServerLoad = ({ locals, cookies, url }) => {
	const g = adminGate(locals.user, cookies);
	if (g === 'none') error(404, 'Not found');
	const next = adminNext(url.searchParams.get('next'));
	if (g === 'ok') redirect(303, next);
	if (g === 'verify') return { mode: 'verify' as const, masked: maskedFor(locals.user!), next, gerr: '' };
	// a login with no password (Google): its step-up is a fresh Google sign-in (prompt=login, max_age=0, auth_time checked)
	const noPassword = db.select({ h: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, locals.user!.id)).get()?.h === '';
	const gq = url.searchParams.get('g') ?? '';
	const gerr = Object.hasOwn(GOOGLE_MESSAGES, gq) ? GOOGLE_MESSAGES[gq] : '';
	// the settings, not the owner's Google switch (/admin/controls): switching Google sign-in off for players never locks an admin out of the step-up
	if (noPassword && googleCfg() !== null && subOfUser(locals.user!.id)) return { mode: 'google' as const, masked: '', next, gerr };
	return { mode: 'stepup' as const, masked: '', next, gerr };
};

export const actions: Actions = {
	default: async ({ request, locals, cookies, getClientAddress }) => {
		const user = locals.user;
		const g = adminGate(user, cookies);
		if (!user || g !== 'stepup') error(404, 'Not found');
		const f = await request.formData();
		const next = adminNext(f.get('next'));
		const net = clientNetwork(getClientAddress());
		const now = Date.now();
		const limits = stepUpLimits(user.id, net);
		if (limits.locked()) {
			logAction(user.id, 'stepup-fail', null, null, 'locked out for a while', now);
			return fail(429, { error: BREATHE, next });
		}
		const password = String(f.get('password') ?? '');
		if (!password || password.length > MAX_PASSWORD) return fail(400, { error: 'Wrong password.', next });
		const hash = db.select({ h: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, user.id)).get()?.h;
		if (!hash) return fail(400, { error: 'This login has no password to confirm. Log out and log back in to open admin.', next });
		// both failure buckets are spent before the slow check, so parallel guesses cannot all pass on one token
		limits.spend();
		const ok = await checkLogin(hash, password);
		if (!ok) {
			logAction(user.id, 'stepup-fail', null, null, 'wrong password', Date.now());
			console.warn(`[admin] step-up refused for @${user.handle}: wrong password`);
			return fail(400, { error: 'Wrong password.', next });
		}
		limits.clear();
		const sid = sessionIdOf(cookies);
		if (sid) recordStepUp(sid, Date.now());
		logAction(user.id, 'stepup', null, null, null, Date.now());
		console.log(`[admin] step-up confirmed for @${user.handle}`);
		redirect(303, next);
	}
};
