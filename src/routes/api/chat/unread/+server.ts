import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { unreadCounts } from '#lib/server/chat.ts';
import { guard, limit, who } from '../http.ts';

/** GET /api/chat/unread → UnreadCounts: the nav badge (SIM-SPEC §6.1) */
export const GET: RequestHandler = ({ locals }) =>
	guard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatunread:${w.user.id}`, 1, 3);
		if (slow) return slow;
		return json(unreadCounts(w.playerId));
	});
