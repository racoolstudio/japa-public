import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { checkLogin, createSession } from '#lib/server/auth.ts';
import { allow, clearBucket, clientNetwork, hasToken, refundToken, spendToken } from '#lib/server/ratelimit.ts';
import { sendMail } from '#lib/server/mail.ts';
import { FIELD, LOGIN } from '#lib/server/publicLimits.ts';
import { isKnownGood, issueLoginLink, rememberGood, unknownKey } from '#lib/server/loginGuard.ts';
import { GOOGLE_MESSAGES, googleOn } from '#lib/server/google.ts';
import * as env from '$app/env/private';
import { sql } from 'drizzle-orm';

/** Where to go after logging in: a path on this site from ?next= (never //host or /\host), else the city. */
function nextPath(url: URL) {
	const n = url.searchParams.get('next') ?? '';
	return /^\/(?![/\\])[^\s]*$/.test(n) && n.length <= 200 ? n : '/play';
}

export const load: PageServerLoad = ({ locals, url }) => {
	if (locals.user) redirect(303, nextPath(url));
	// "Continue with Google" (only when both settings are there) and, after a refused Google sign-in, one friendly line
	const g = url.searchParams.get('g') ?? '';
	return { google: googleOn(), next: nextPath(url), googleError: Object.hasOwn(GOOGLE_MESSAGES, g) ? GOOGLE_MESSAGES[g] : '' };
};

const WRONG = 'Wrong handle, email or password. (Not verified your email yet? Log in with your handle. Signed up with Google? Use Continue with Google.)';
/** a handle is public, so naming it as a Google account tells nobody anything; an email is never named (EMAIL-ENUM) */
const USES_GOOGLE = 'This account uses Google. Continue with Google.';
const BREATHE = 'Too many attempts. Breathe.';
/** The account-wide alarm's answer: the same whether the password was right or wrong, so it is no guessing oracle. */
const LINK_MIN = Math.round(LOGIN.link.ttlMs / 60_000);
const STEP_UP = `Too many failed logins on this account lately, so a new network cannot log straight in. If your password was right, we have emailed you a one-time login link (it lasts ${LINK_MIN} minutes). A network you logged in from before still works.`;

/**
 * Failed logins per account, counted per guessing network (LOGIN.netFails: 8 at once, then one every 2 minutes) and,
 * much looser, per account overall (LOGIN.acctFails: 100 an hour, the alarm for a botnet). Only failures count, and
 * the bucket is the account itself, not what was typed, so handle-then-email does not double the guesses. A stranger
 * cannot lock a player out by typing their handle wrong now and then: the player's own network has its own bucket.
 * A network the player logged in from in the last 30 days skips the alarm (its own bucket still applies). When the
 * alarm is empty, a new network no longer gets a blanket 429 (AUTH-LOCKOUT: anyone could keep a chosen player out
 * of every new phone or wifi): the right password mails a one-time login link instead (STEP_UP, /login/link). That
 * goes to unverified accounts too (round 4: they used to have no way in at all); the link only works from the inbox the
 * account signed up with, which is the same proof /verify asks for, so using it also verifies the email.
 */
export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress, url }) => {
		const network = clientNetwork(getClientAddress());
		if (!allow(`login:${network}`, LOGIN.perNet.rate, LOGIN.perNet.burst)) return fail(429, { error: BREATHE, who: '' });
		const f = await request.formData();
		const who = String(f.get('who') ?? '').trim().toLowerCase();
		const password = String(f.get('password') ?? '');
		// nothing longer than an email is a handle or an email: refused before it becomes a query or a bucket key (DOS-1)
		if (who.length > FIELD.who || password.length > FIELD.password.max) return fail(400, { error: WRONG, who: '' });
		// an email only finds a verified account (EMAIL-ENUM): until an address is proven, the handle is the way in, so trying
		// to log in with an address says nothing about whether it was already taken when someone signed up with it
		const user = db.select().from(schema.users).where(sql`lower(${schema.users.handle}) = ${who} OR (${schema.users.email} = ${who} AND ${schema.users.verified} = 1)`).get();
		// an unknown name gets buckets too (keyed on a short hash of what was typed), so a 429 never tells who has an account
		const acct = `login-fail:${user ? `u${user.id}` : unknownKey(who)}`;
		const net = `${acct}:${network}`;
		if (!hasToken(net, LOGIN.netFails.rate, LOGIN.netFails.burst)) return fail(429, { error: BREATHE, who });
		const alarm = !isKnownGood(net) && !hasToken(acct, LOGIN.acctFails.rate, LOGIN.acctFails.burst);
		// spent before the (slow) password check so 10 parallel guesses cannot all pass on one token
		spendToken(net, LOGIN.netFails.rate, LOGIN.netFails.burst);
		if (!alarm) spendToken(acct, LOGIN.acctFails.rate, LOGIN.acctFails.burst);
		const ok = await checkLogin(user?.passwordHash, password);
		// a Google account has no password: the same work was done above, now the way in is named (by handle only)
		if (user && user.passwordHash === '' && user.handle.toLowerCase() === who) return fail(400, { error: USES_GOOGLE, who, google: true });
		if (alarm) {
			// no refund either way: a returned token would tell a guesser which of their tries was right
			if (ok && user && allow(`login-link:${user.id}`, LOGIN.link.perAccount.rate, LOGIN.link.perAccount.burst)) {
				const link = `${env.ORIGIN ?? 'http://localhost:5173'}/login/link?token=${issueLoginLink(user.id)}`;
				// not awaited, and never thrown: a slow or failing mail service must not show in the answer or crash the process
				void sendMail(
					user.email,
					'Your Japa login link',
					`<p>Someone typed the right password for @${user.handle} on a network this account has not used, after many failed logins on it. So we did not log them in.</p>\n<p>If that was you, this link logs you in (once, within ${LINK_MIN} minutes): <a href="${link}">${link}</a></p>\n<p>If it was not you, somebody knows your password: log in and change it under Me → Password.</p>`,
					// its own budget: neither a welcome-mail flood nor notices a stranger triggers can hold it back (DOS-4)
					{ kind: 'login' }
				).catch(() => {});
			}
			return fail(429, { error: STEP_UP, who });
		}
		if (!ok || !user) return fail(400, { error: WRONG, who });
		clearBucket(net);
		refundToken(acct, LOGIN.acctFails.rate, LOGIN.acctFails.burst);
		rememberGood(net);
		createSession(user.id, cookies);
		redirect(303, nextPath(url));
	}
};
