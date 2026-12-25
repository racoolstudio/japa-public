import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canonical, markGate, markRead } from '#lib/server/chat.ts';
import { body, guard, limit, str, who } from '../http.ts';

/**
 * POST /api/chat/read { c, id }: the newest message you have seen in this thread (SIM-SPEC §6.4). Needs read rights
 * and, for a DM, a thread someone has written in (markGate): no read rows for made-up channels.
 */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatread:${w.user.id}`, 2, 6);
		if (slow) return slow;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const raw = str(b.c, 40);
		const no = markGate(w.playerId, raw);
		if (no) throw no;
		markRead(w.playerId, canonical(raw)!, Math.floor(Number(b.id)));
		return json({ ok: true });
	});
