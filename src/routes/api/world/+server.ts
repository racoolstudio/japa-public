import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { WORLD_TTL_S, worldCounts } from './stats.server.ts';

/**
 * GET the live counts for the world map: players per city, online now, japa'd this week.
 * Public (the landing page shows it too), no cookie read, nothing about any one player.
 * The server computes it at most once a minute and browsers and proxies may keep it as long.
 */
export const GET: RequestHandler = () => {
	const stats = worldCounts();
	const age = Math.max(0, Math.floor((Date.now() - stats.at) / 1000));
	return json(stats, {
		headers: {
			'cache-control': `public, max-age=${Math.max(1, WORLD_TTL_S - age)}, stale-while-revalidate=${WORLD_TTL_S}`
		}
	});
};
