import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { inbox } from '#lib/server/chat.ts';
import { guard, limit, who } from '../http.ts';

/** GET /api/chat/inbox → InboxData: Requests, Chats, Rooms and the badge counts (SIM-SPEC §6.2) */
export const GET: RequestHandler = ({ locals }) =>
	guard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatinbox:${w.user.id}`, 1, 3);
		if (slow) return slow;
		return json(inbox(w.playerId));
	});
