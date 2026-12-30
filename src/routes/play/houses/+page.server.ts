import type { PageServerLoad } from './$types';
import { housesView } from '#lib/server/houses.server.ts';
import * as env from '$app/env/private';
export { actions } from '../actions';

/**
 * The Houses app (PROPERTY-SPEC §3.5, §5.1): Rent, Buy, Mine. Every property action posts to ?/act like the rest of the
 * game (runAction, the act: bucket). The view is built on the server with the salt: listing prices, marks, quotes, the news
 * strip and the fork card arrive as data; nothing hidden is in it (houses.server.ts housesView).
 */
export const load: PageServerLoad = async ({ parent }) => {
	const { player, view } = await parent();
	return { houses: housesView(player, view.now, env.BET_SALT, view.timeScale) };
};
