import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { profileCard } from '#lib/server/chat.ts';
import { refusalText } from '#lib/game/chatRules.ts';
import { guard, limit, refuseCode, who } from '../../chat/http.ts';

/** GET /api/players/card?h=handle → ProfileCard, or 404 (SIM-SPEC §6.5: the profile sheet) */
export const GET: RequestHandler = ({ url, locals }) =>
	guard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`card:${w.user.id}`, 2, 6);
		if (slow) return slow;
		const h = (url.searchParams.get('h') ?? '').replace(/^@/, '').slice(0, 40);
		const card = h ? profileCard(w.playerId, h) : null;
		if (!card) return refuseCode('notFound', refusalText('notFound', { handle: h || 'them' }), 404);
		return json(card);
	});
