import type { PageServerLoad } from './$types';
import { db, schema } from '#lib/server/db/index.ts';
import { desc, gt } from 'drizzle-orm';
import { BILLBOARD_SLOTS } from '#lib/game/config.ts';

export const load: PageServerLoad = () => {
	const now = Date.now();
	const rows = db
		.select({ id: schema.billboards.id, slot: schema.billboards.slot, advertiser: schema.billboards.advertiser, headline: schema.billboards.headline, linkUrl: schema.billboards.linkUrl, imageUrl: schema.billboards.imageUrl, activeUntil: schema.billboards.activeUntil, views: schema.billboards.views, clicks: schema.billboards.clicks })
		.from(schema.billboards)
		.where(gt(schema.billboards.activeUntil, now))
		.orderBy(desc(schema.billboards.views))
		.limit(60)
		.all();
	return {
		sponsors: rows.map((r) => ({ ...r, slotName: BILLBOARD_SLOTS[r.slot]?.name ?? r.slot, city: BILLBOARD_SLOTS[r.slot]?.city ?? '' }))
	};
};
