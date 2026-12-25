import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { publicPlayer, loadPlayer } from '#lib/server/players.ts';
import { myPortfolio } from '#lib/server/social.ts';
import { hasWinterCover, isWinter } from '#lib/game/engine.ts';
import { db, schema } from '#lib/server/db/index.ts';
import { desc, eq } from 'drizzle-orm';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { publicHouses } from '#lib/server/houses.server.ts';
export { actions } from '../../play/actions.ts';

/** Public: a shared profile link opens for anyone (and link previews work). Actions still need a login. */
export const load: PageServerLoad = ({ params, locals, url, getClientAddress }) => {
	// public and unauthenticated, so it is the cheapest way to hammer the DB: per user, or per IP when logged out
	if (!allow(`profile:${locals.user?.id ?? clientNetwork(getClientAddress())}`, 5, 20)) error(429, 'Too fast.');
	const found = publicPlayer(params.handle);
	if (!found) error(404, 'No such player');
	const me = locals.user ? loadPlayer(locals.user.id) : null;
	const posts = db.select().from(schema.posts).where(eq(schema.posts.playerId, found.p.id)).orderBy(desc(schema.posts.id)).limit(10).all();
	const { p } = found;
	return {
		them: {
			handle: p.handle, start: p.start, city: p.city, phase: p.phase, status: p.status, housing: p.housing, car: p.car, score: p.score,
			// "hide my houses" hides the house milestones too (exploits review, finding 7)
			milestones: p.hideHouses ? p.milestones.filter((m) => m !== 'firstHome' && m !== 'landlord') : p.milestones, partner: p.partner, createdAt: p.createdAt, japaAt: p.japaAt, skills: p.skills, businesses: p.businesses, land: p.land, governorWeeks: p.governorWeeks, detained: p.detainedUntil !== null && p.detainedUntil > Date.now() && !p.justice, avatar: p.avatar, jet: p.jet, coat: hasWinterCover(p), record: p.record ?? 0
		},
		verified: found.verified,
		winter: isWinter(Date.now(), p.city),
		portfolio: myPortfolio(p.id),
		// Japa Houses (PROPERTY-SPEC §5.2): the Landlord chip and the houses strip, no money, honouring "hide my houses"
		houses: p.hideHouses ? [] : publicHouses(p.id),
		me: me ? { handle: me.handle, partner: me.partner, phase: me.phase, currency: me.currency } : null,
		posts,
		share: { url: `${url.origin}/u/${p.handle}`, image: `${url.origin}/og-japa.png` }
	};
};
