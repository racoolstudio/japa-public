import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { placeGuard } from '#lib/server/placechat/http.ts';
import { voiceSettings, voiceSettingNow } from '#lib/server/placechat/voice.ts';
import { placeNow } from '#lib/server/placechat/index.ts';
import { body, limit, who } from '../../../chat/http.ts';

/**
 * POST /api/place/voice/settings { on } → { voice, deleted } (PLACE-CHAT-SPEC §3.8, §3.9, §5.3). On stores the time and
 * the notice version (the notice at collection); off is always allowed and deletes the account's live voice notes.
 */
export const POST: RequestHandler = ({ request, url, locals }) =>
	placeGuard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const slow = limit(`vnset:${w.user.id}`, 1, 3);
		if (slow) return slow;
		return json(voiceSettings(w.user, b.on === true, placeNow()));
	});

/** GET /api/place/voice/settings → { on } (the Me card shows the player's own switch anywhere, no place needed) */
export const GET: RequestHandler = ({ locals }) =>
	placeGuard(() => {
		const w = who(locals);
		if (w instanceof Response) return w;
		return json({ on: voiceSettingNow(w.user.id) }, { headers: { 'Cache-Control': 'private, no-store' } });
	});
