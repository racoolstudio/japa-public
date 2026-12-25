import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { chatPlayerByHandle, reportChat } from '#lib/server/chat.ts';
import { refusalText } from '#lib/game/chatRules.ts';
import type { ReportReason } from '#lib/sim/contract.ts';
import { body, guard, limit, refuseCode, str, who } from '../http.ts';

const REASONS: readonly ReportReason[] = ['child', 'selfharm', 'spam', 'abuse', 'scam', 'other'];
/**
 * POST /api/chat/report { handle, messageId?, reason }: a chat report for a moderator (the admin page), 5 an hour. The
 * message is kept only if @handle wrote it and you can read it (reportChat); otherwise the report is filed without it.
 */
export const POST: RequestHandler = ({ request, url, locals }) =>
	guard(async () => {
		const w = who(locals);
		if (w instanceof Response) return w;
		const b = await body(request, url);
		if (b instanceof Response) return b;
		const handle = str(b.handle, 40).replace(/^@/, '');
		const other = chatPlayerByHandle(handle);
		if (!other) return refuseCode('notFound', refusalText('notFound', { handle }), 404);
		if (other.id === w.playerId) return refuseCode('self', refusalText('self'), 400);
		const reason = REASONS.includes(str(b.reason, 20) as ReportReason) ? (str(b.reason, 20) as ReportReason) : 'other';
		const slow = limit(`chatreport:${w.user.id}`, 5 / 3600, 5);
		if (slow) return slow;
		const mid = Math.floor(Number(b.messageId));
		reportChat(w.playerId, other.id, reason, Number.isSafeInteger(mid) && mid > 0 ? mid : undefined);
		return json({ ok: true });
	});
