import type { PageServerLoad } from './$types';
import { economy } from '#lib/server/social.ts';
import { fxRate } from '#lib/game/engine.ts';
import { memo, PUBLIC_TTL } from '#lib/server/ratelimit.ts';
import { publicWeek, sharesThisWeek } from '#lib/server/db/metrics.ts';
import { housesEconomy } from '#lib/server/houses.server.ts';
import * as env from '$app/env/private';

export const load: PageServerLoad = () => {
	const now = Date.now();
	// Japa Houses (PROPERTY-SPEC §6): homes and lets by city, Mummy houses, the index and its headlines, the week's notices and sales
	return { eco: memo('economy', PUBLIC_TTL.economy, economy), week: memo('public-week', PUBLIC_TTL.economy, () => publicWeek(now)), shares: memo('shares', PUBLIC_TTL.economy, () => sharesThisWeek(now)), fx: { GBP: fxRate('GBP', now), CAD: fxRate('CAD', now), USD: fxRate('USD', now) }, houses: housesEconomy(now, env.BET_SALT) };
};
