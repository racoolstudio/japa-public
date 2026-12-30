import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ctxNow, publicPlayer } from '#lib/server/players.ts';
import { allow } from '#lib/server/ratelimit.ts';
import { roomView } from '#lib/game/room.ts';
import { prepareHome } from '../../../play/home/home.server.ts';

/**
 * GET a player's public RoomView (HOME-SPEC §6.1, §8): login required, its own rate-limit bucket,
 * a private one-minute cache. No cash, no boxed pieces, no paid amounts. `?city=` may name a
 * Nigerian room of a player who is abroad ("Left behind in Yaba"); anything else is a 404.
 * The target is read without a tick or a save; the home migration runs in memory and is
 * deterministic, so the ids match what their next save writes.
 */
export const GET: RequestHandler = ({ params, locals, url }) => {
	if (!locals.user) error(401, 'Log in');
	if (!allow(`roomview:${locals.user.id}`, 5, 20)) error(429, 'Too fast.');
	const found = publicPlayer(params.handle);
	if (!found) error(404, 'No such player');
	const s = prepareHome(found.p);
	const ctx = ctxNow();
	const view = roomView(s, { city: url.searchParams.get('city') || null, now: ctx.now, policy: ctx.policy ?? null });
	if (!view) error(404, 'No room there');
	return json(view, { headers: { 'cache-control': 'private, max-age=60' } });
};
