import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { createSession } from '#lib/server/auth.ts';
import { FIELD, RESET } from '#lib/server/publicLimits.ts';
import { clearBucket, clientNetwork } from '#lib/server/ratelimit.ts';
import { rememberGood } from '#lib/server/loginGuard.ts';
import { completeReset, peekResetToken, resetTokenShape, setAllowed } from '#lib/server/passwordReset.ts';
import { db, schema } from '#lib/server/db/index.ts';
import { eq } from 'drizzle-orm';

/**
 * /reset?token=…: the page the "Reset your Japa password" mail links to. GET only looks (mail scanners open links), the form's
 * POST spends the link and sets the password with signup's rules. Then this browser is logged in, every other session of the
 * account is gone, and the email counts as verified: the link proved the inbox. See src/lib/server/passwordReset.ts.
 */
const handleOf = (id: number | null) => (id === null ? null : (db.select({ handle: schema.users.handle }).from(schema.users).where(eq(schema.users.id, id)).get()?.handle ?? null));

export const load: PageServerLoad = ({ url }) => {
	const token = url.searchParams.get('token') ?? '';
	const handle = handleOf(peekResetToken(token));
	return { token: handle ? token : '', handle, minutes: Math.round(RESET.ttlMs / 60_000), min: FIELD.password.min };
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		let ip: string | null = null;
		try {
			ip = getClientAddress();
		} catch {
			// no address from the proxy chain
		}
		if (!setAllowed(ip)) return fail(429, { error: 'Too many tries from here. Wait a minute, then try again.' });
		const f = await request.formData();
		const token = String(f.get('token') ?? '');
		const password = String(f.get('password') ?? '');
		if (!resetTokenShape(token)) return fail(400, { dead: true });
		const r = await completeReset(token, password);
		if (!r.ok) {
			if (r.why === 'short') return fail(400, { error: `Password: at least ${FIELD.password.min} characters.`, token });
			if (r.why === 'long') return fail(400, { error: `Password: at most ${FIELD.password.max} characters.`, token });
			return fail(400, { dead: true });
		}
		// the player proved the inbox and knows the new password: failed-login alarms for the account no longer apply to this
		// network, and this network counts as one they use
		const net = clientNetwork(String(ip ?? 'unknown'));
		clearBucket(`login-fail:u${r.userId}`);
		clearBucket(`login-fail:u${r.userId}:${net}`);
		rememberGood(`login-fail:u${r.userId}:${net}`);
		createSession(r.userId, cookies);
		redirect(303, '/play');
	}
};
