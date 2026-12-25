import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { chatPlayerByHandle, dmChannel, postMessage, squadOf } from '#lib/server/chat.ts';
import { refusalText } from '#lib/game/chatRules.ts';
import { body, guard, limit, refuseCode, str, who } from '../http.ts';

/** POST /api/chat/invite { handle }: a squadInvite DM with your squad's code (SIM-SPEC §6.5), 10 an hour */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const handle = str(b.handle, 40).replace(/^@/, '');
		const other = chatPlayerByHandle(handle);
		if (!other) return refuseCode('notFound', refusalText('notFound', { handle }), 404);
		if (other.id === w.playerId) return refuseCode('self', refusalText('self'), 400);
		const mine = squadOf(w.playerId);
		if (!mine) return refuseCode('locked', 'Make or join a squad first. 👥', 403);
		if (squadOf(other.id)) return refuseCode('locked', `@${other.handle} is already in a squad.`, 403);
		const slow = limit(`chatinvite:${w.user.id}`, 10 / 3600, 10);
		if (slow) return slow;
		postMessage(w.user, w.playerId, dmChannel(w.playerId, other.id), `👥 Join ${mine.name}`, 'squadInvite', { code: mine.code, squad: mine.name });
		return json({ ok: true });
	});
