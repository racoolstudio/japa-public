import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { postMessage } from '#lib/server/chat.ts';
import { body, guard, str, who } from '../http.ts';

/** POST /api/chat/say { c, body } → { message } or { error, code, retryMs? } (SIM-SPEC §5.2, §8.3). Limits live in postMessage. */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const message = postMessage(w.user, w.playerId, str(b.c, 40), str(b.body, 2000));
		return json({ message });
	});
