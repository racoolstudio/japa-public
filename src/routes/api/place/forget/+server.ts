import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { placeGuard } from '#lib/server/placechat/http.ts';
import { placeForget } from '#lib/server/placechat/thread.ts';
import { placeNow } from '#lib/server/placechat/index.ts';
import { body, limit, who } from '../../chat/http.ts';

/** POST /api/place/forget {} → { deleted }: every live place-chat message and note this account sent, now (§5.3, §6.5) */
export const POST: RequestHandler = ({ request, url, locals }) =>
	placeGuard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const slow = limit(`pcforget:${w.user.id}`, 1 / 60, 1);
		if (slow) return slow;
		return json({ deleted: placeForget(w.user, placeNow()) });
	});
