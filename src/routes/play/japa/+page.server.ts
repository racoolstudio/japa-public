import type { PageServerLoad } from './$types';
import { visaOdds } from '#lib/game/engine.ts';
import { forkQuote } from '#lib/game/houses.ts';
import * as env from '$app/env/private';
export { actions } from '../actions';

export const load: PageServerLoad = async ({ parent }) => {
	const { player, view } = await parent();
	// the house part ("A house in your name") counts a week ÷ TIME_SCALE, as the engine does when you apply
	const odds = player.plan ? visaOdds(player, player.plan, view.now, view.timeScale) : null;
	// Japa or Landlord? SAME MONEY. CHOOSE. (PROPERTY-SPEC §4.5): the plan at today's rate against this week's listings
	const fork = player.plan ? forkQuote(player, view.now, env.BET_SALT) : null;
	return { odds, fork };
};
