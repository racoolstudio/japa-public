import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { chatPlayerByHandle, setBlock } from '#lib/server/chat.ts';
import { closeRequestsBetween } from '#lib/server/social.ts';
import { refusalText } from '#lib/game/chatRules.ts';
import { body, guard, limit, refuseCode, str, who } from '../http.ts';

/** POST /api/chat/block { handle, on }: block (their messages hidden from you, DMs refused both ways) or unblock (SIM-SPEC §6.5) */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatblock:${w.user.id}`, 10 / 60, 10);
		if (slow) return slow;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const handle = str(b.handle, 40).replace(/^@/, '');
		const other = chatPlayerByHandle(handle);
		if (!other) return refuseCode('notFound', refusalText('notFound', { handle }), 404);
		if (other.id === w.playerId) return refuseCode('self', refusalText('self'), 400);
		const on = b.on !== false && b.on !== 0 && b.on !== 'false';
		setBlock(w.playerId, other.id, on);
		// pending money and relationship requests between the two close quietly, with no refusal penalty (security audit AUTHZ-3)
		if (on) closeRequestsBetween(w.playerId, other.id);
		return json({ ok: true });
	});
