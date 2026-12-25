import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { db, schema, sqlite } from '#lib/server/db/index.ts';
import { desc, eq } from 'drizzle-orm';
import { BILLBOARD_SLOTS } from '#lib/game/config.ts';
import { worldStats } from '#lib/server/players.ts';
import { HEADLINE_MAX } from '#lib/server/billboards.ts';
import { retention } from '#lib/server/db/metrics.ts';
import { adStatusOk, listAdRequests, newAdRequestCount, setAdStatus } from '#lib/server/adRequests.ts';

const guard = (locals: App.Locals) => {
	if (!locals.user?.isAdmin) error(404, 'Not found');
};

export const load: PageServerLoad = ({ locals, url }) => {
	guard(locals);
	// Wave 0.1 (ROADMAP §4.3): the Retention tab. Aggregates only; a group under 5 people is never shown on its own
	// newAds: ad requests nobody has answered yet, shown in the header of every tab
	if (url.searchParams.get('tab') === 'retention') return { tab: 'retention' as const, retention: retention(), newAds: newAdRequestCount() };
	return {
		tab: 'overview' as const,
		newAds: newAdRequestCount(),
		billboards: db.select().from(schema.billboards).orderBy(desc(schema.billboards.id)).limit(100).all(),
		// newest first, each with its status and a one-tap "Reply by email" link (src/lib/server/adRequests.ts)
		requests: listAdRequests(100),
		stats: worldStats(),
		headlineMax: HEADLINE_MAX,
		// SIM-SPEC §6.5, §8.1: chat reports for a moderator, newest first, with the reported message when there is one and
		// who really wrote it (audit INJ-4): `author` is the message's own handle, `byTarget` 0 flags a message the reported
		// player did not write (only older reports can have one; reportChat now drops such a message)
		chatReports: sqlite
			.prepare(
				`SELECT r.id AS id, r.reporter_id AS reporterId, r.target_id AS targetId, r.reason AS reason, r.channel AS channel, r.at AS at,
				        rp.handle AS reporter, tp.handle AS target, m.body AS body, m.handle AS author,
				        CASE WHEN m.id IS NULL THEN NULL WHEN m.user_id = tp.user_id THEN 1 ELSE 0 END AS byTarget
				 FROM chat_reports r LEFT JOIN players rp ON rp.id = r.reporter_id LEFT JOIN players tp ON tp.id = r.target_id LEFT JOIN messages m ON m.id = r.message_id
				 ORDER BY r.id DESC LIMIT 100`
			)
			.all() as { id: number; reporterId: number; targetId: number; reason: string; channel: string | null; at: number; reporter: string | null; target: string | null; body: string | null; author: string | null; byTarget: 0 | 1 | null }[]
	};
};

export const actions: Actions = {
	add: async ({ request, locals }) => {
		guard(locals);
		const f = await request.formData();
		const slot = String(f.get('slot') ?? '');
		const advertiser = String(f.get('advertiser') ?? '').trim();
		const headline = String(f.get('headline') ?? '').trim();
		const imageUrl = String(f.get('imageUrl') ?? '').trim() || null;
		const linkUrl = String(f.get('linkUrl') ?? '').trim();
		const weeks = Number(f.get('weeks') ?? 1);
		if (!Object.hasOwn(BILLBOARD_SLOTS, slot) || !advertiser || !headline || !/^https?:\/\/[^\s]+$/i.test(linkUrl) || linkUrl.length > 500) return fail(400, { error: 'Slot, advertiser, headline and an http(s) link are required.' });
		// the image is drawn on every player's screen: https from somewhere real, or a file of ours
		if (imageUrl && (imageUrl.length > 500 || !/^(https:\/\/[^\s]+|\/[^/\s][^\s]*)$/i.test(imageUrl))) return fail(400, { error: 'Image must be an https:// link (or a /path on this site).' });
		if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) return fail(400, { error: 'Weeks: a whole number from 1 to 52.' });
		if (headline.length > HEADLINE_MAX) return fail(400, { error: `Headline: ${HEADLINE_MAX} characters max, so it fits on the board.` });
		db.insert(schema.billboards).values({ slot, advertiser, headline, imageUrl, linkUrl, activeUntil: Date.now() + weeks * 7 * 86_400_000, createdAt: Date.now() }).run();
		return { ok: true };
	},
	// an ad request's status: new, replied, booked or declined. Reversible, so no confirm step; logged in mod_actions (who, before, after).
	adStatus: async ({ request, locals }) => {
		guard(locals);
		const f = await request.formData();
		const id = Number(f.get('id'));
		const status = String(f.get('status') ?? '');
		if (!Number.isSafeInteger(id) || id < 1 || !adStatusOk(status)) return fail(400, { adError: 'Which request, and which status?' });
		const r = setAdStatus(locals.user!.id, id, status);
		if (!r.ok) return fail(404, { adError: r.error });
		return { adOk: true };
	},
	remove: async ({ request, locals }) => {
		guard(locals);
		const f = await request.formData();
		const id = Number(f.get('id'));
		if (!Number.isSafeInteger(id)) return fail(400, { error: 'Which board?' });
		db.delete(schema.billboards).where(eq(schema.billboards.id, id)).run();
		return { ok: true };
	}
};
