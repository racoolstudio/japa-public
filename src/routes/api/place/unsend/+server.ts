import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { placeGuard } from '#lib/server/placechat/http.ts';
import { placeUnsend } from '#lib/server/placechat/thread.ts';
import { placeNow } from '#lib/server/placechat/index.ts';
import { body, limit, str, who } from '../../chat/http.ts';

/** POST /api/place/unsend { c, id } → { ok: true }: the sender deletes one of theirs now, from anywhere (§5.3, §6.2) */
export const POST: RequestHandler = ({ request, url, locals }) =>
	placeGuard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const slow = limit(`pcunsend:${w.user.id}`, 1, 4);
		if (slow) return slow;
		placeUnsend(w.user, str(b.c, 40), b.id, placeNow());
		return json({ ok: true });
	});
