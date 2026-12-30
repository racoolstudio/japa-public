import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canRead, canonical, refusal, threadMessages } from '#lib/server/chat.ts';
import { guard, limit, who } from './http.ts';

/**
 * GET /api/chat?c=&after=&before=&limit= (SIM-SPEC §8.3): a thread's messages, oldest first, or { error, code }.
 * The one read gate (chat.ts canRead): a room by passport stamp, your own squad, or a DM you are in. `c=global` reads naija.
 */
export const GET: RequestHandler = ({ url, locals }) =>
	guard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatget:${w.user.id}`, 2, 6);
		if (slow) return slow;
		const raw = url.searchParams.get('c') ?? 'naija';
		const c = canonical(raw);
		const why = c ? canRead(w.playerId, c) : 'locked';
		if (why) throw refusal(why, c ?? raw, w.playerId);
		const n = (k: string) => {
			const x = Math.floor(Number(url.searchParams.get(k) ?? 0));
			return Number.isSafeInteger(x) && x > 0 ? x : undefined;
		};
		return json(threadMessages(w.playerId, c!, { after: n('after'), before: n('before'), limit: n('limit') }));
	});
