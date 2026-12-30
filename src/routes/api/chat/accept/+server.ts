import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canonical, markGate, setState } from '#lib/server/chat.ts';
import { channelKind } from '#lib/game/chatRules.ts';
import { body, guard, limit, refuseCode, str, who } from '../http.ts';

/**
 * POST /api/chat/accept { c, accept }: a request becomes a chat (ok) or is deleted (archived) (SIM-SPEC §6.3). This is
 * the only way a deleted request comes back (the /play/dm page load never changes it): a same-origin JSON POST, so a
 * link or a preload cannot accept for you. A DM with a real thread only (markGate).
 */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chataccept:${w.user.id}`, 1, 4);
		if (slow) return slow;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const raw = str(b.c, 40);
		const c = canonical(raw);
		if (!c || channelKind(c) !== 'dm') return refuseCode('locked', 'That chat is not yours.', 403);
		const no = markGate(w.playerId, c);
		if (no) throw no;
		setState(w.playerId, c, b.accept === false || b.accept === 0 || b.accept === 'false' ? 'archived' : 'ok');
		return json({ ok: true });
	});
