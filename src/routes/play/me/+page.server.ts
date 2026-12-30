import type { PageServerLoad } from './$types';
import { feedFor } from '#lib/server/players.ts';
import { pendingRelations, pendingMoneyRequests } from '#lib/server/social.ts';
import { db, schema } from '#lib/server/db/index.ts';
import { vapid } from '#lib/server/push.ts';
import { sessionIdOf } from '#lib/server/auth.ts';
import { and, eq } from 'drizzle-orm';
import { subOfUser } from '#lib/server/googleStore.ts';
export { actions } from '../actions';

export const load: PageServerLoad = async ({ locals, parent, cookies }) => {
	const { player } = await parent();
	const sid = sessionIdOf(cookies);
	return {
		// signed in with Google: this account has no password ("Set a password" is not offered: Google is the way in)
		viaGoogle: !!subOfUser(locals.user!.id),
		feed: feedFor(player.id, 40),
		requests: pendingRelations(player.id),
		moneyRequests: pendingMoneyRequests(player.id),
		// '' when push is switched off on this server (a bad key file): the page cannot subscribe then
		pushKey: vapid()?.publicKey ?? '',
		pushCount: db.select({ id: schema.pushSubs.id }).from(schema.pushSubs).where(eq(schema.pushSubs.userId, locals.user!.id)).all().length,
		// this login has alerts on (INJ-2): a browser can still hold a subscription the server dropped at a logout elsewhere
		pushHere: sid ? !!db.select({ id: schema.pushSubs.id }).from(schema.pushSubs).where(and(eq(schema.pushSubs.userId, locals.user!.id), eq(schema.pushSubs.sessionId, sid))).get() : false
	};
};
