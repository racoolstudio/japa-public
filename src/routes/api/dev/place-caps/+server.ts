import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dev } from '$app/env';
import { placeStore } from '#lib/server/placechat/index.ts';
import { defaultCaps } from '#lib/server/placechat/store.ts';
import { resetPlaceCounters } from '#lib/server/placechat/gates.ts';

/**
 * Dev only: POST /api/dev/place-caps { <PLACE_CHAT number>: n, … } lowers (or sets) caps until the next restart, so the
 * cap tests of §12.4 run in minutes; `{}` puts every number back and forgets the in-memory reading and listening counters.
 */
export const POST: RequestHandler = async ({ request }) => {
	if (!dev) error(404, 'Not found');
	const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
	const s = placeStore();
	const base = defaultCaps();
	const keys = Object.keys(b);
	if (!keys.length) {
		const live = s.caps.liveBytesMax > base.liveBytesMax ? s.caps.liveBytesMax : base.liveBytesMax;
		Object.assign(s.caps, base, { liveBytesMax: live });
		resetPlaceCounters();
		return json({ caps: s.caps, reset: true });
	}
	const bad = keys.filter((k) => !Object.hasOwn(base, k) || typeof b[k] !== 'number' || !Number.isFinite(b[k] as number) || (b[k] as number) < 0);
	if (bad.length) return json({ error: `unknown or bad caps: ${bad.join(', ')}` }, { status: 400 });
	for (const k of keys) (s.caps as Record<string, number>)[k] = b[k] as number;
	return json({ caps: s.caps });
};
