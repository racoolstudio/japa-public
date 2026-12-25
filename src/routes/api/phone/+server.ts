import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { loadPlayer } from '#lib/server/players.ts';
import { dmPartners, mySquad, pendingMoneyRequests, pendingRelations } from '#lib/server/social.ts';
import { nextEmbassyDrop } from '#lib/game/engine.ts';
import { NG_JOBS, BILLBOARD_SLOTS } from '#lib/game/config.ts';
import { coarseLastSeen } from '#lib/game/chatRules.ts';
import { desc, eq, gt, ne, and, sql } from 'drizzle-orm';

export const GET: RequestHandler = ({ locals }) => {
	if (!locals.user) error(401, 'Log in');
	const p = loadPlayer(locals.user.id);
	if (!p) error(404, 'No player');
	const now = Date.now();
	const abroad = db
		.select({ handle: schema.players.handle, city: schema.players.city, lastTickAt: schema.players.lastTickAt })
		.from(schema.players)
		.where(
			and(
				eq(schema.players.phase, 'abroad'),
				ne(schema.players.id, p.id),
				// a block hides both ways (AUTHZ-8)
				sql`NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.player_id = ${schema.players.id} AND b.blocked_id = ${p.id}) OR (b.player_id = ${p.id} AND b.blocked_id = ${schema.players.id}))`
			)
		)
		.orderBy(desc(schema.players.lastTickAt))
		.limit(10)
		.all()
		// other players' last-active time is coarse, as on the profile card (AUTHZ-8), never to the millisecond
		.map((a) => ({ ...a, lastTickAt: coarseLastSeen(a.lastTickAt, now) }));
	const boards = db
		.select({ id: schema.billboards.id, advertiser: schema.billboards.advertiser, headline: schema.billboards.headline, imageUrl: schema.billboards.imageUrl, slot: schema.billboards.slot })
		.from(schema.billboards)
		.where(gt(schema.billboards.activeUntil, now))
		.orderBy(desc(schema.billboards.createdAt))
		.limit(8)
		.all()
		.map((b) => ({ ...b, city: Object.hasOwn(BILLBOARD_SLOTS, b.slot) ? BILLBOARD_SLOTS[b.slot].city : '' }));
	const jobs = p.phase === 'ng' ? Object.entries(NG_JOBS).filter(([, j]) => j.city === p.city).map(([key, j]) => ({ key, name: j.name, emoji: j.emoji, place: j.place, pay: j.levels[0].pay, title: j.levels[0].title, needs: j.needs ?? [] })) : [];
	return json({
		now,
		dms: dmPartners(p.id),
		squad: mySquad(p.id),
		relations: pendingRelations(p.id),
		money: pendingMoneyRequests(p.id),
		abroad,
		boards,
		jobs,
		nextDrop: nextEmbassyDrop(now)
	});
};
