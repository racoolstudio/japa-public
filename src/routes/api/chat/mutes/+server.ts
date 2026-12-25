import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { mutedHandles } from '#lib/server/chat.ts';
import { limit, who } from '../http.ts';

/** GET /api/chat/mutes → { handles }: the people you muted, newest first, under their current handles (PLACE-CHAT-SPEC §3.7) */
export const GET: RequestHandler = ({ locals }) => {
	const w = who(locals);
	if (w instanceof Response) return w;
	const slow = limit(`chatget:${w.user.id}`, 2, 6);
	if (slow) return slow;
	return json({ handles: mutedHandles(w.playerId) }, { headers: { 'Cache-Control': 'private, no-store' } });
};
