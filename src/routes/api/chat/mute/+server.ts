import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { canonical, markGate, setMute } from '#lib/server/chat.ts';
import { body, guard, limit, str, who } from '../http.ts';

/** POST /api/chat/mute { c, on }: a muted thread shows 🔕 and adds nothing to the badge. A DM needs a real thread (markGate). */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatmute:${w.user.id}`, 1, 4);
		if (slow) return slow;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const raw = str(b.c, 40);
		const no = markGate(w.playerId, raw);
		if (no) throw no;
		setMute(w.playerId, canonical(raw)!, b.on !== false && b.on !== 0 && b.on !== 'false');
		return json({ ok: true });
	});
