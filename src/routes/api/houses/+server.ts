import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { allow } from '#lib/server/ratelimit.ts';
import { housesFor } from '#lib/server/houses.server.ts';
import { NG_CITIES, type NgCity } from '#lib/game/types.ts';

/**
 * GET /api/houses?city= (PROPERTY-SPEC §3.5): the house pins of verified owners who have not hidden them, for the map.
 * Login required, the room viewer's bucket (5/s), a 60 s cache per city. No money: handle, area, kind, use, title, sign, look.
 */
export const GET: RequestHandler = ({ locals, url }) => {
	if (!locals.user) error(401, 'Log in');
	if (!allow(`roomview:${locals.user.id}`, 5, 20)) error(429, 'Too fast.');
	const city = url.searchParams.get('city') ?? '';
	if (!(NG_CITIES as readonly string[]).includes(city)) error(404, 'No houses there');
	return json(housesFor(city as NgCity), { headers: { 'cache-control': 'private, max-age=60' } });
};
