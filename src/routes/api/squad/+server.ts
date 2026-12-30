import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { GameError } from '#lib/game/types.ts';
import { kickFromSquad, NotSquadOwnerError, rotateSquadCode } from '#lib/server/social.ts';
import { body, guard, limit, str, who } from '../chat/http.ts';

/**
 * POST /api/squad, the squad owner's tools (security audit AUTHZ-1):
 *   { do: 'rotate' }               → { ok, code }          a new invite code; every old one, in sent invites too, stops working
 *   { do: 'kick', handle: 'tunde' } → { ok, handle, code }  removes a member and changes the code so they cannot walk back in
 * Anyone but the owner gets 403. 1 a second, burst 6.
 */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const slow = limit(`squadowner:${w.user.id}`, 1, 6);
		if (slow) return slow;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const what = str(b.do, 10);
		try {
			if (what === 'rotate') return json({ ok: true, code: rotateSquadCode(w.user.id) });
			if (what === 'kick') return json({ ok: true, ...kickFromSquad(w.user.id, str(b.handle, 40)) });
			return json({ error: 'Rotate the code or kick a member.', code: 'empty' }, { status: 400 });
		} catch (e) {
			if (e instanceof NotSquadOwnerError) return json({ error: e.message, code: 'locked' }, { status: 403 });
			if (e instanceof GameError) return json({ error: e.message, code: 'notFound' }, { status: 400 });
			throw e;
		}
	});
