import type { PageServerLoad } from './$types';
import { fixturesFor, lagosDay } from '#lib/game/engine.ts';
import { gistFeed, activeParties, nowPlaying, peopleIn } from '#lib/server/social.ts';
import { peopleAt, placeCounts } from '#lib/server/chat.ts';
export { actions } from './actions.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const { player } = await parent();
	const now = Date.now();
	return {
		fixtures: fixturesFor(lagosDay(now)),
		gist: gistFeed(player.city, player.id, 8),
		parties: activeParties(player.city),
		radio: nowPlaying(player.city),
		people: peopleIn(player.city, player.id),
		// SIM-SPEC §8.3: real players at your place now (≤ 6, the interior draws them) and players per place in your city
		here: peopleAt(player.city, player.at ?? 'home', player.id, 6),
		counts: placeCounts(player.city)
	};
};
