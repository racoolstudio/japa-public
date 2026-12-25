import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { forgetPushForSession, removeSubscription, validPushEndpoint } from '#lib/server/push.ts';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { sessionIdOf } from '#lib/server/auth.ts';

const MAX_BODY = 4096;

/**
 * Turns alerts off (INJ-2, AUTHZ-5). Body: {"endpoint": "<this browser's subscription endpoint>"}. The endpoint is the
 * proof (only the browser holding the subscription knows it), so this works logged in or not: the logout page calls it
 * on its way out. With no endpoint, a logged-in call ends the alerts this login turned on. Always {ok: true}.
 */
export const POST: RequestHandler = async ({ request, cookies, getClientAddress }) => {
	if (!allow(`push-unsub:${clientNetwork(getClientAddress())}`, 0.2, 10)) return json({ ok: false, error: 'Slow down.' }, { status: 429 });
	if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return json({ ok: false }, { status: 413 });
	const text = await request.text().catch(() => '');
	if (text.length > MAX_BODY) return json({ ok: false }, { status: 413 });
	let body: { endpoint?: unknown } | null = null;
	try {
		body = text ? (JSON.parse(text) as { endpoint?: unknown }) : null;
	} catch {
		return json({ ok: false, error: 'Send JSON: {"endpoint": "..."}.' }, { status: 400 });
	}
	const endpoint = body?.endpoint;
	if (typeof endpoint === 'string' && endpoint) {
		if (!validPushEndpoint(endpoint)) return json({ ok: false, error: 'Not a browser push endpoint.' }, { status: 400 });
		removeSubscription(endpoint);
		return json({ ok: true });
	}
	const sid = sessionIdOf(cookies);
	if (sid) forgetPushForSession(sid);
	return json({ ok: true });
};
