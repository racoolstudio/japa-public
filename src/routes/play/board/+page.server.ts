import type { PageServerLoad } from './$types';
import { dev } from '$app/env';
import { leaderboards, myRanks, worldStats } from '#lib/server/players.ts';
import { defaultBoardFor, isBracket, roomBoards } from '#lib/server/rooms.ts';
import { isCity } from '#lib/game/room.ts';
export { actions } from '../actions';

/**
 * The boards. The Rooms tab (HOME-SPEC §7) is picked by ?rooms=<city>&b=<starter|selfcon|flat>; without it, your own
 * city and bracket. Verified players only, except in dev where nobody verifies (as on the other boards);
 * ?verified=1 forces the verified rule in dev, for the e2e test of it.
 */
export const load: PageServerLoad = async ({ locals, url, parent }) => {
	// the layout already loaded (ticked and saved) the player: no second transaction for the default board
	const { player } = await parent();
	const def = defaultBoardFor(player ?? null);
	const qc = url.searchParams.get('rooms');
	const qb = url.searchParams.get('b');
	const city = isCity(qc) ? qc : def.city;
	const bracket = isBracket(qb) ? qb : qc && isCity(qc) && qc !== def.city ? 'starter' : def.bracket;
	const forceVerified = dev && url.searchParams.get('verified') === '1';
	return {
		boards: leaderboards(),
		stats: worldStats(),
		ranks: locals.user ? myRanks(locals.user.id) : null,
		rooms: roomBoards(city, bracket, { userId: locals.user?.id ?? null, ...(forceVerified ? { verifiedOnly: true } : {}) }),
		roomsTab: url.searchParams.has('rooms')
	};
};
