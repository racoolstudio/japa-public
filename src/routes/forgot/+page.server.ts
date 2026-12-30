import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import * as env from '$app/env/private';
import { FIELD } from '#lib/server/publicLimits.ts';
import { askAllowed, holdUntil, requestReset } from '#lib/server/passwordReset.ts';

/**
 * "Forgot password?" (src/lib/server/passwordReset.ts). The answer is the same sentence for a handle, an email, a name nobody
 * has, an account that cannot be mailed and an account that has had its links for the hour: it never says whether an account
 * exists. A refused ask (too many from this address or network) says "wait" to everybody alike, and every answer takes at
 * least RESET.floorMs, so even its time says nothing.
 */
const SENT = 'If that account exists, a link is on its way. Check Inbox and Spam.';
const WAIT = 'Too many tries from here. Wait a few minutes, then try again.';

export const load: PageServerLoad = ({ locals }) => {
	// somebody who is logged in changes the password under Me → Password
	if (locals.user) redirect(303, '/play/me');
	return {};
};

export const actions: Actions = {
	default: async ({ request, getClientAddress }) => {
		const started = Date.now();
		let ip: string | null = null;
		try {
			ip = getClientAddress();
		} catch {
			// the proxy chain gave no address: such asks share one bucket
		}
		if (!askAllowed(ip)) return fail(429, { error: WAIT, who: '' });
		const f = await request.formData();
		const raw = String(f.get('who') ?? '').trim();
		// nothing longer than an email is a handle or an email
		if (!raw) return fail(400, { error: 'Type your handle or the email you signed up with.', who: '' });
		if (raw.length > FIELD.who) {
			await holdUntil(started);
			return { sent: SENT, who: '' };
		}
		requestReset(raw, env.ORIGIN ?? 'http://localhost:5173');
		await holdUntil(started);
		return { sent: SENT, who: raw };
	}
};
