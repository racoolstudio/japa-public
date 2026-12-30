import type { PageServerLoad } from './$types';
import { gistFeed } from '#lib/server/social.ts';
import type { City } from '#lib/game/types.ts';
export { actions } from '../actions.ts';

export const load: PageServerLoad = async ({ parent, url }) => {
	const { player } = await parent();
	const c = (url.searchParams.get('c') ?? player.city) as City | 'all';
	return { channel: c, posts: gistFeed(c, player.id, 60) };
};
