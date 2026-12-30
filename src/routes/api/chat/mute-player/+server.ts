import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { chatPlayerByHandle, setMutePlayer } from '#lib/server/chat.ts';
import { refusalText } from '#lib/game/chatRules.ts';
import { body, guard, limit, refuseCode, str, who } from '../http.ts';

/**
 * POST /api/chat/mute-player { handle, on } (PLACE-CHAT-SPEC §3.7, §7.8): mute a person (their messages and voice notes
 * leave your rooms, squads and place chats; DMs still work; they are not told) or unmute them. 10 a minute.
 */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatmuteplayer:${w.user.id}`, 10 / 60, 10);
		if (slow) return slow;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const handle = str(b.handle, 40).replace(/^@/, '');
		const other = chatPlayerByHandle(handle);
		if (!other) return refuseCode('notFound', refusalText('notFound', { handle }), 404);
		if (other.id === w.playerId) return refuseCode('self', refusalText('self'), 400);
		setMutePlayer(w.playerId, other.id, b.on !== false && b.on !== 0 && b.on !== 'false');
		return json({ ok: true });
	});
