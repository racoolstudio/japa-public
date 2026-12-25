import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { allow } from '#lib/server/ratelimit.ts';
import { adminGate } from '#lib/server/adminGate.ts';
import { LIMITS, recentPlayerActions, searchPlayers, searchTerm } from '#lib/server/adminPlayers.ts';

/**
 * /admin/players: find a player by handle or email (a prefix, any case; an email also in its normalised form), 20 results,
 * newest account first, each one a link to the player's page (src/routes/admin/players/[id]). Admins only (404 for everyone
 * else, like /admin); every /admin request has passed Cloudflare Access and the 12-hour step-up in hooks.server.ts first.
 * Searching changes nothing and is not logged; opening a player's page is (adminPlayers.ts logView).
 */
export const load: PageServerLoad = ({ locals, url, cookies }) => {
	if (!locals.user?.isAdmin) error(404, 'Not found');
	// the 12-hour step-up again, here and not only in hooks.server.ts: a stale login reads nothing, whatever the path spelling
	if (adminGate(locals.user, cookies) !== 'ok') error(403, 'Confirm your password to open admin.');
	const q = searchTerm(url.searchParams.get('q'));
	const tooShort = q.length > 0 && q.length < LIMITS.searchMin;
	const limited = q.length >= LIMITS.searchMin && !allow(`admp:search:${locals.user.id}`, 1, 30);
	return {
		q,
		tooShort,
		limited,
		min: LIMITS.searchMin,
		max: LIMITS.searchMax,
		results: q.length >= LIMITS.searchMin && !limited ? searchPlayers(q) : [],
		recent: recentPlayerActions(15),
		erased: /^[0-9a-f]{8}$/.test(url.searchParams.get('erased') ?? '') ? url.searchParams.get('erased') : null
	};
};
