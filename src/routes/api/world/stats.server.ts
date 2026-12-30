import { sqlite } from '#lib/server/db/index.ts';
import { VERIFIED_ONLY } from '#lib/server/players.ts';
import { WORLD_CITIES, type CityStat, type WorldStats } from '#lib/scene/globe.ts';
import type { City } from '#lib/game/types.ts';

/** how long one set of counts is served before the database is asked again */
export const WORLD_TTL_S = 60;
const ONLINE_MS = 10 * 60_000;
const WEEK_MS = 7 * 86_400_000;

let cache: { at: number; stats: WorldStats } | null = null;

/**
 * Where everybody is, for the world map: players per city, how many were around in the last
 * 10 minutes (the same window as "players around" elsewhere), and who japa'd this week.
 * Counts only: no handles, no ids. One query a minute at most, whatever the traffic.
 * In production only verified accounts count, as on the boards.
 */
export function worldCounts(now = Date.now()): WorldStats {
	if (cache && now - cache.at < WORLD_TTL_S * 1000 && now >= cache.at) return cache.stats;
	const verified = VERIFIED_ONLY ? 'AND u.verified = 1' : '';
	const rows = sqlite
		.prepare(
			`SELECT p.city AS city,
				count(*) AS players,
				sum(CASE WHEN p.last_tick_at > ? THEN 1 ELSE 0 END) AS online,
				sum(CASE WHEN p.phase = 'abroad' AND p.japa_at IS NOT NULL AND p.japa_at > ? THEN 1 ELSE 0 END) AS landed
			FROM players p JOIN users u ON u.id = p.user_id
			WHERE 1 = 1 ${verified}
			GROUP BY p.city`
		)
		.all(now - ONLINE_MS, now - WEEK_MS) as { city: string; players: number; online: number | null; landed: number | null }[];
	const cities = Object.fromEntries(WORLD_CITIES.map((c) => [c, { players: 0, online: 0, landedWeek: 0 } satisfies CityStat])) as Record<City, CityStat>;
	let total = 0, online = 0, abroad = 0, japaWeek = 0;
	for (const r of rows) {
		if (!(WORLD_CITIES as string[]).includes(r.city)) continue;
		const c = r.city as City;
		cities[c] = { players: r.players, online: r.online ?? 0, landedWeek: r.landed ?? 0 };
		total += r.players;
		online += r.online ?? 0;
		if (c === 'london' || c === 'toronto' || c === 'houston') {
			abroad += r.players;
			japaWeek += r.landed ?? 0;
		}
	}
	// "japa'd this week" is the sum of the cities' arrivals, so the headline and the list always agree
	// (someone who landed and has already gone back home counts in neither)
	const stats: WorldStats = { at: now, total, online, abroad, japaWeek, cities };
	cache = { at: now, stats };
	return stats;
}
