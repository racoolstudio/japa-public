import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { searchPlayers } from '#lib/server/chat.ts';
import { guard, limit, who } from '../../chat/http.ts';

/** GET /api/players/search?q= (≥ 2 characters) → up to 8 { handle, look, city } (the inbox's "New" field) */
export const GET: RequestHandler = ({ url, locals }) =>
	guard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`search:${w.user.id}`, 2, 6);
		if (slow) return slow;
		return json(searchPlayers(url.searchParams.get('q') ?? '', w.playerId));
	});
