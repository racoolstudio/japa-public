import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';
import { createSession } from '#lib/server/auth.ts';
import { clearBucket, clientNetwork } from '#lib/server/ratelimit.ts';
import { peekLoginLink, rememberGood, takeLoginLink } from '#lib/server/loginGuard.ts';
import { LOGIN } from '#lib/server/publicLimits.ts';

/**
 * The one-time login link the account-wide alarm mails instead of a blanket "too many attempts" (AUTH-LOCKOUT).
 * GET only looks (mail scanners open links); the button spends it. The network that uses it becomes a known one,
 * so the player can log in from there with their password even while the alarm is still empty. Unverified accounts get the
 * link too; it was mailed to the account's own address, so spending it verifies the email.
 */
const handleOf = (id: number | null) => (id === null ? null : (db.select({ handle: schema.users.handle }).from(schema.users).where(eq(schema.users.id, id)).get()?.handle ?? null));

export const load: PageServerLoad = ({ url }) => {
	const token = url.searchParams.get('token') ?? '';
	const handle = handleOf(peekLoginLink(token));
	return { token: handle ? token : '', handle, minutes: Math.round(LOGIN.link.ttlMs / 60_000) };
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		const token = String((await request.formData()).get('token') ?? '');
		const userId = takeLoginLink(token);
		if (userId === null || !handleOf(userId)) return fail(400, { dead: true });
		// the link went to the account's own address: using it proves the inbox, as /verify does
		db.update(schema.users).set({ verified: 1, verifyToken: null }).where(eq(schema.users.id, userId)).run();
		const net = `login-fail:u${userId}:${clientNetwork(getClientAddress())}`;
		clearBucket(net);
		rememberGood(net);
		createSession(userId, cookies);
		redirect(303, '/play');
	}
};
