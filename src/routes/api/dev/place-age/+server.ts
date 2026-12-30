import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { dev } from '$app/env';
import { placeStore } from '#lib/server/placechat/index.ts';
import { st } from '#lib/server/placechat/store.ts';
import { placeKey } from '#lib/game/placeChat.ts';

/**
 * Dev only (404 on the live site; checked by the live smoke): POST /api/dev/place-age { c, hours } ages a room's rows and
 * its cases by `hours`, so the e2e can prove expiry and holds without waiting (PLACE-CHAT-SPEC §5.3, §12.4 item 7).
 */
export const POST: RequestHandler = async ({ request }) => {
	if (!dev) error(404, 'Not found');
	const b = (await request.json().catch(() => ({}))) as { c?: unknown; hours?: unknown };
	const c = placeKey(b.c);
	const hours = Number(b.hours);
	if (!c || !Number.isFinite(hours) || hours <= 0 || hours > 24 * 800) return json({ error: 'c and hours (0 < h ≤ 19200)' }, { status: 400 });
	const ms = Math.round(hours * 3_600_000);
	const s = placeStore();
	const out = s.db.transaction(() => {
		const ids = (st(s, 'SELECT id FROM pc_cases WHERE channel = ? OR message_id IN (SELECT id FROM pc_messages WHERE channel = ?)').all(c, c) as { id: string }[]).map((r) => r.id);
		const messages = st(s, 'UPDATE pc_messages SET at = at - ?, expires_at = expires_at - ?, changed_at = CASE WHEN changed_at IS NULL THEN NULL ELSE changed_at - ? END WHERE channel = ?').run(ms, ms, ms, c).changes;
		let cases = 0;
		for (const id of ids) {
			cases += st(
				s,
				`UPDATE pc_cases SET sent_at = sent_at - @ms, opened_at = opened_at - @ms,
				   hold_until = CASE WHEN hold_until IS NULL THEN NULL ELSE hold_until - @ms END,
				   legal_until = CASE WHEN legal_until IS NULL THEN NULL ELSE legal_until - @ms END,
				   closed_at = CASE WHEN closed_at IS NULL THEN NULL ELSE closed_at - @ms END,
				   forget_at = CASE WHEN forget_at IS NULL THEN NULL ELSE forget_at - @ms END
				 WHERE id = @id`
			).run({ ms, id }).changes;
			st(s, 'UPDATE pc_reports SET at = at - ? WHERE case_id = ?').run(ms, id);
		}
		return { messages, cases };
	})();
	return json(out);
};
