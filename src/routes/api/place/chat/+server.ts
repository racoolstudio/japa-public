import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { placeGuard } from '#lib/server/placechat/http.ts';
import { placeThread } from '#lib/server/placechat/thread.ts';
import { placeNow } from '#lib/server/placechat/index.ts';
import { limit, who } from '../../chat/http.ts';

/**
 * GET /api/place/chat?after=&before=&limit= (PLACE-CHAT-SPEC §5.3): the thread of the place chat where the player stands
 * now. No place in the URL (proxies log request lines; Referer carries page URLs): the server answers for wherever the
 * player is, and the client treats a different room.channel from the one it showed as `away`.
 */
export const GET: RequestHandler = ({ url, locals }) =>
	placeGuard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatget:${w.user.id}`, 2, 6);
		if (slow) return slow;
		const n = (k: string) => {
			const x = Math.floor(Number(url.searchParams.get(k) ?? 0));
			return Number.isSafeInteger(x) && x > 0 ? x : undefined;
		};
		return json(placeThread(w.user, placeNow(), { after: n('after'), before: n('before'), limit: n('limit') }), { headers: { 'Cache-Control': 'private, no-store' } });
	});
