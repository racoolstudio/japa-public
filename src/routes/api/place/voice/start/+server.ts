import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { placeGuard } from '#lib/server/placechat/http.ts';
import { voiceStart } from '#lib/server/placechat/voice.ts';
import { placeNow } from '#lib/server/placechat/index.ts';
import { clientNetwork } from '#lib/server/ratelimit.ts';
import { bump } from '#lib/server/db/metrics.ts';
import { body, limit, who } from '../../../chat/http.ts';

/**
 * POST /api/place/voice/start { c, format, durationMs, bytes, peaks, caption? } → { uploadId, maxBytes } (§5.4): every
 * gate and cap before any audio moves. Buckets (live site): vnstart 0.2/s burst 3, vnuser 1 per 10 s burst 2, vnnet
 * 240 an hour burst 40 per network (CGNAT: set high on purpose).
 */
export const POST: RequestHandler = ({ request, url, locals, getClientAddress }) =>
	placeGuard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		let network: string | null = null;
		try {
			network = clientNetwork(getClientAddress());
		} catch {
			network = null;
		}
		const slow = limit(`vnstart:${w.user.id}`, 0.2, 3) ?? limit(`vnuser:${w.user.id}`, 0.1, 2);
		if (slow) return slow;
		const netSlow = network ? limit(`vnnet:${network}`, 240 / 3600, 40) : null;
		if (netSlow) {
			// watch this one: many real players share an address on Nigerian mobile networks (CGNAT, §7.9)
			bump('vn:netslow');
			return netSlow;
		}
		return json(voiceStart(w.user, b, network, placeNow()));
	});
