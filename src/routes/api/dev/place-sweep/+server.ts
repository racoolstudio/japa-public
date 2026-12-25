import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dev } from '$app/env';
import { placeStore, runPlaceSweep } from '#lib/server/placechat/index.ts';

/**
 * Dev only: POST /api/dev/place-sweep runs the sweep now and answers its counts (PLACE-CHAT-SPEC §5.3, §12.4 item 7).
 * `{ hourly: true }` also runs the once-an-hour step now (orphans, memory maps, bans, M's moderation checks).
 */
export const POST: RequestHandler = async ({ request }) => {
	if (!dev) error(404, 'Not found');
	const b = (await request.json().catch(() => ({}))) as { hourly?: unknown };
	if (b.hourly === true) placeStore().hourlyAt = 0;
	const c = runPlaceSweep();
	if (!c) return json({ error: 'sweep failed (see the server log)' }, { status: 500 });
	return json(c);
};
