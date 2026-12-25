import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { peek } from '#lib/server/chat.ts';
import { publicChannel } from '#lib/game/chatRules.ts';
import { guard, limit, refuseCode, who } from '../http.ts';

/** GET /api/chat/peek?c=uk → PeekData: a locked room's 3 newest messages, cut to 60 characters (SIM-SPEC §5.2), 10 a minute. Players you blocked are left out. */
export const GET: RequestHandler = ({ url, locals }) =>
	guard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`chatpeek:${w.user.id}`, 10 / 60, 10);
		if (slow) return slow;
		const c = publicChannel(url.searchParams.get('c') ?? '');
		if (!c) return refuseCode('notFound', 'No room like that.', 404);
		return json(peek(c, w.playerId));
	});
