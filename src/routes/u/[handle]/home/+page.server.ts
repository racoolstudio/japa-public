import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { ctxNow, publicPlayer } from '#lib/server/players.ts';
import { allow, clientNetwork } from '#lib/server/ratelimit.ts';
import { ABROAD_HOUSING } from '#lib/game/config.ts';
import { isWinter } from '#lib/game/engine.ts';
import { itemOf } from '#lib/game/home.ts';
import { CITY_NAME, roomView, soldAt } from '#lib/game/room.ts';
import { prepareHome } from '../../../play/home/home.server.ts';
export { actions } from '../../../play/actions.ts';

/** the host counts as home if they used the game themselves this recently (hooks.server.ts samples lastSeenAt on 1 request in 10) */
const HOME_MS = 15 * 60_000;

/**
 * /u/[handle]/home: a read-only visit (HOME-SPEC §7). Public like the profile; the same public
 * RoomView as /api/room (no money, no boxed pieces), plus where each piece in it is sold and the
 * link-preview text. Nothing here ticks or saves anyone: not the host, not the visitor.
 */
export const load: PageServerLoad = ({ params, locals, getClientAddress, url }) => {
	if (!allow(`roomview:${locals.user?.id ?? clientNetwork(getClientAddress())}`, 5, 20)) error(429, 'Too fast.');
	const found = publicPlayer(params.handle);
	if (!found) error(404, 'No such player');
	const ctx = ctxNow();
	const s = prepareHome(found.p);
	const view = roomView(s, { now: ctx.now, policy: ctx.policy ?? null });
	if (!view) error(404, 'No room yet');
	const keys = [...new Set(view.pieces.map((p) => p.key))];
	const sold: Record<string, string> = {};
	for (const k of keys) {
		const it = itemOf(k);
		if (!it) continue;
		const at = soldAt(it.shops, view.city).slice(0, 2);
		sold[k] = it.earned ? 'Earned, not bought.' : it.starter && !it.shops.length ? 'A starter. Mummy packed it.' : at.length ? `Sold at ${at.map((x) => `${x.name}, ${x.area}`).join(' or ')}.` : 'Not sold in shops.';
	}
	// lastTickAt moves when other players knock, gift or report (they tick the host): only the host's own requests count
	const seen = db.select({ at: schema.users.lastSeenAt }).from(schema.users).where(eq(schema.users.id, found.p.userId)).get();
	const housing = ABROAD_HOUSING[view.city]?.[view.housing]?.name ?? view.housing;
	const n = view.pieces.length;
	return {
		view,
		sold,
		winter: isWinter(ctx.now, view.city),
		// the host stands in the room if they were around lately (§6.6); otherwise a note on the door
		home: ctx.now - (seen?.at ?? 0) < HOME_MS,
		// (WALK MODE: a visitor walks the room as their own figure)
		me: locals.user ? { handle: locals.user.handle, look: publicPlayer(locals.user.handle)?.p.avatar ?? null } : null,
		share: {
			url: `${url.origin}/u/${view.handle}/home`,
			image: `${url.origin}/og-japa.png`,
			title: `@${view.handle}'s room on Japa`,
			text: `${housing} in ${CITY_NAME[view.city]}. Style ${view.style}, ${n} ${n === 1 ? 'thing' : 'things'} in the room. Come and look.`
		}
	};
};
