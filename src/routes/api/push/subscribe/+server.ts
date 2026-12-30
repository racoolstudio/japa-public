import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { saveSubscription, validSubscription, vapid } from '#lib/server/push.ts';
import { allow } from '#lib/server/ratelimit.ts';
import { sessionIdOf } from '#lib/server/auth.ts';

const MAX_BODY = 4096;

/**
 * Turns alerts on for this browser and this login. The row remembers the session, so logging out here ends these
 * alerts (INJ-2). Sending a subscription this server already knows (another account's, from a shared browser) moves
 * it to this account: only the browser holding it can present its endpoint and keys.
 */
export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	if (!locals.user) return json({ ok: false }, { status: 401 });
	if (!allow(`push-sub:${locals.user.id}`, 1 / 60, 5)) return json({ ok: false, error: 'Slow down.' }, { status: 429 });
	if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return json({ ok: false }, { status: 413 });
	const text = await request.text().catch(() => '');
	if (text.length > MAX_BODY) return json({ ok: false }, { status: 413 });
	let sub: unknown = null;
	try {
		sub = JSON.parse(text);
	} catch {
		sub = null;
	}
	if (!validSubscription(sub)) return json({ ok: false, error: 'Not a browser push subscription.' }, { status: 400 });
	if (!vapid()) return json({ ok: false, error: 'Alerts are switched off on this server right now.' }, { status: 503 });
	saveSubscription(locals.user.id, { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, sessionIdOf(cookies));
	return json({ ok: true });
};
