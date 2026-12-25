import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { placeGuard } from '#lib/server/placechat/http.ts';
import { placeActivity } from '#lib/server/placechat/thread.ts';
import { placeSwitch } from '#lib/server/placechat/gates.ts';
import { placeError } from '#lib/server/placechat/http.ts';
import { placeNow } from '#lib/server/placechat/index.ts';
import { limit, who } from '../../chat/http.ts';

/**
 * GET /api/place/activity → PlaceActivity for the player's own city (PLACE-CHAT-SPEC §3.1, §5.3), or an empty one for a
 * player who is not 18+ (or treated as under 18): activity words only past the two-sender floor, never a peek. While
 * place chats are off: 503 { code: 'full' }.
 */
export const GET: RequestHandler = ({ locals }) =>
	placeGuard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`placeact:${w.user.id}`, 1, 3);
		if (slow) return slow;
		// place chats off (launch dark): 503 full, so every entry point hides its place-chat words (§14)
		if (placeSwitch() === 'off') throw placeError('full', 'full.place');
		const a = placeActivity(w.user, placeNow());
		return json(a ?? { city: null, talk: {}, recent: [], busier: null }, { headers: { 'Cache-Control': 'private, no-store' } });
	});
