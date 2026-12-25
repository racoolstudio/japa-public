import type { PageServerLoad } from './$types';
import { worldStats } from '#lib/server/players.ts';
import { fxRate } from '#lib/game/engine.ts';
import { currentGovernor, currentPolicy, plotsFor } from '#lib/server/social.ts';
import { getBillboards } from '#lib/server/billboards.ts';
import { db, schema } from '#lib/server/db/index.ts';
import { desc, gt, sql } from 'drizzle-orm';
import { nextEmbassyDrop } from '#lib/game/engine.ts';
import { DEFAULT_LOOK, normalizeLook, type Look } from '#lib/game/avatar.ts';
import { allow, clientNetwork, memo, PUBLIC_TTL } from '#lib/server/ratelimit.ts';
import { bump, publicWeek, refOk } from '#lib/server/db/metrics.ts';
import { METRIC } from '#lib/server/publicLimits.ts';

/** What a 36 px head shot shows: two players who differ only in their shoes look like the same face. */
const headKey = (l: Look) => [l.body, l.skin, l.face, l.hair, l.hairColor, l.beard, l.hat, l.glasses, l.top, l.topColor, l.fabric].join('|');
const DEFAULT_HEAD = headKey(DEFAULT_LOOK);

/**
 * Five recently active players who do not look alike (release look review: the five most recent were five copies
 * of the default face). Dressed-up looks first, then at most one default face, newest first within each.
 */
function distinctFaces(now: number) {
	const rows = db
		.select({ handle: schema.players.handle, state: schema.players.state })
		.from(schema.players)
		.where(gt(schema.players.lastTickAt, now - 14 * 86_400_000))
		.orderBy(desc(schema.players.lastTickAt))
		.limit(200)
		.all();
	const seen = new Set<string>();
	const custom: { handle: string; look: Look }[] = [];
	let plain: { handle: string; look: Look } | null = null;
	for (const r of rows) {
		const look = normalizeLook((JSON.parse(r.state) as { avatar?: Partial<Look> }).avatar);
		const key = headKey(look);
		if (key === DEFAULT_HEAD) plain ??= { handle: r.handle, look };
		else if (!seen.has(key)) {
			seen.add(key);
			custom.push({ handle: r.handle, look });
		}
		if (custom.length >= 5) break;
	}
	return (plain ? [...custom, plain] : custom).slice(0, 5);
}

export const load: PageServerLoad = ({ url, getClientAddress, locals }) => {
	const now = Date.now();
	// an arrival from a shared card or score link (BLUEPRINT-GAPS §13): a counter, nothing about the visitor
	const ref = url.searchParams.get('r');
	// the address can be missing (the container's own health check calls it without the proxy headers): then don't count
	let net: string | null = null;
	try {
		net = clientNetwork(getClientAddress());
	} catch {
		net = null;
	}
	const counted = (refOk(ref) || !locals.user) && net !== null && allow(`metric:${net}`, METRIC.perNet.rate, METRIC.perNet.burst);
	if (counted && refOk(ref)) bump(`ref:${ref}`, now);
	// Wave 0.1: the onboarding funnel starts at a landing view by somebody without an account here (a counter, no visitor)
	if (counted && !locals.user) bump('view:landing', now);
	const reel = db
		.select({ handle: schema.players.handle, at: schema.players.japaAt, dest: sql<string>`json_extract(${schema.players.state}, '$.plan.dest')` })
		.from(schema.players)
		.where(gt(schema.players.japaAt, now - 7 * 86_400_000))
		.orderBy(desc(schema.players.japaAt))
		.limit(12)
		.all();
	const faces = memo('landing-faces', PUBLIC_TTL.homes, () => distinctFaces(now));
	// json_extract over every player: once a minute is plenty for a landing page
	const homes = memo('homes', PUBLIC_TTL.homes, () => db.select({ n: sql<number>`count(*)` }).from(schema.players).where(sql`json_extract(${schema.players.state}, '$.housing') NOT IN ('squat', 'couch')`).get()?.n ?? 0);
	// Japa Houses (PROPERTY-SPEC §5.2): "N homes · M owned"; M counts the properties rows (houses bought, hidden or not: no names)
	const owned = memo('homes-owned', PUBLIC_TTL.homes, () => db.select({ n: sql<number>`count(*)` }).from(schema.properties).get()?.n ?? 0);
	return {
		stats: worldStats(), // live, one aggregate query: the board shows the same number
		// Wave 0.4: lives started and letters this week, exact here; the page shows each only at 50 or more
		week: memo('public-week', PUBLIC_TTL.homes, () => publicWeek(now)),
		fx: { GBP: fxRate('GBP', now), CAD: fxRate('CAD', now), USD: fxRate('USD', now) },
		governor: currentGovernor(),
		policy: currentPolicy(),
		plots: plotsFor('lagos'),
		billboards: getBillboards('lagos'),
		homes,
		owned,
		reel,
		faces,
		nextDrop: nextEmbassyDrop(now)
	};
};
