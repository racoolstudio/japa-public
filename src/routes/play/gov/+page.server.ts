import type { PageServerLoad } from './$types';
import { govState, currentPolicy, cabinetFor } from '#lib/server/social.ts';
export { actions } from '../actions.ts';

export const load: PageServerLoad = async ({ parent }) => {
	const { player } = await parent();
	return { gov: govState(player.id), policy: currentPolicy(), cabinet: cabinetFor() };
};
