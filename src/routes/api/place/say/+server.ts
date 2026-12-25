import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { placeGuard } from '#lib/server/placechat/http.ts';
import { placeSay } from '#lib/server/placechat/thread.ts';
import { placeNow } from '#lib/server/placechat/index.ts';
import { body, limit, str, who } from '../../chat/http.ts';

/** POST /api/place/say { c, body } → { message, senders } (PLACE-CHAT-SPEC §5.3). `c` must be where the player stands (`away`). */
export const POST: RequestHandler = ({ request, url, locals }) =>
	placeGuard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const slow = limit(`chatroom:${w.user.id}`, 0.5, 3);
		if (slow) return slow;
		return json(placeSay(w.user, str(b.c, 40), typeof b.body === 'string' ? b.body.slice(0, 2000) : '', placeNow()));
	});
