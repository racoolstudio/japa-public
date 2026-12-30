/**
 * Ad requests (/advertise → ad_requests): where each one stands, the owner's one-tap "Reply by email" link, and the note
 * that tells the owner a new one came in.
 *
 * - status: new, replied, booked or declined (ad_requests.status, added by ensureColumn in db/index.ts). A change is one
 *   row in the moderators' log (mod_actions: who, what, when, "new -> replied").
 * - The note to the owner (ADMIN_NOTIFY_EMAIL, default support@japa.example) goes through sendMail as kind 'admin': at most
 *   20 a day (mail.ts), never awaited, never thrown. Everything in it that a visitor typed is cleaned of control characters
 *   and HTML-escaped, and the subject is fixed text, so a request can neither add a mail header nor put markup in the owner's
 *   inbox. The visitor's address is shown as text only, never as a link, in that mail.
 * - The mailto link on /admin has the visitor's address percent-encoded: an address may contain "?" and "=" (the local part
 *   only excludes quotes, brackets, commas, colons, semicolons and backslashes), and unencoded "a?cc=b@host.com" would add
 *   a Cc header to the owner's reply.
 */
import * as env from '$app/env/private';
import { sqlite } from './db/index.ts';
import { sendMail } from './mail.ts';
import { logAdmin } from './adminLog.ts';
import { BILLBOARD_SLOTS } from '#lib/game/config.ts';

export const AD_STATUSES = ['new', 'replied', 'booked', 'declined'] as const;
export type AdStatus = (typeof AD_STATUSES)[number];
export const adStatusOk = (s: unknown): s is AdStatus => typeof s === 'string' && (AD_STATUSES as readonly string[]).includes(s);

/** the label of a slot key: the board's name, "Landing page sponsor" for the stats slot, else the key as typed (cleaned) */
export function slotName(slot: string): string {
	if (Object.hasOwn(BILLBOARD_SLOTS, slot)) return BILLBOARD_SLOTS[slot].name;
	return slot === 'stats' ? 'Landing page sponsor' : plain(slot, 40);
}
/** one line of plain text: control characters (CR and LF included), line and paragraph separators become spaces, then trimmed and cut */
export const plain = (s: unknown, max: number): string =>
	String(s ?? '')
		.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
		.trim()
		.slice(0, max);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** the one-tap reply: the owner's mail app opens with the address, a subject and a short opening filled in */
export function replyLink(email: string, business: string, slot: string): string {
	const to = encodeURIComponent(String(email ?? '').trim()).replace(/%40/g, '@');
	const where = slotName(slot);
	const subject = `Your Japa ad request: ${where}`;
	const body = `Hi ${plain(business, 80)},\n\nThanks for asking about advertising on Japa (${where}).\n\n`;
	return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export interface AdRequestView {
	id: number;
	business: string;
	email: string;
	slot: string;
	slotName: string;
	message: string;
	createdAt: number;
	status: AdStatus;
	mailto: string;
}
const qList = sqlite.prepare('SELECT id, business, email, slot, message, created_at AS createdAt, status FROM ad_requests ORDER BY id DESC LIMIT ?');
/** the newest requests first, each with its reply link */
export function listAdRequests(limit = 100): AdRequestView[] {
	const rows = qList.all(Math.max(1, Math.min(500, limit))) as { id: number; business: string; email: string; slot: string; message: string | null; createdAt: number; status: string }[];
	return rows.map((r) => ({
		id: r.id,
		business: r.business,
		email: r.email,
		slot: r.slot,
		slotName: slotName(r.slot),
		message: r.message ?? '',
		createdAt: r.createdAt,
		status: adStatusOk(r.status) ? r.status : 'new',
		mailto: replyLink(r.email, r.business, r.slot)
	}));
}
const qNew = sqlite.prepare("SELECT count(*) AS n FROM ad_requests WHERE status = 'new'");
/** requests nobody has answered or sorted yet: the number in the admin header */
export const newAdRequestCount = (): number => (qNew.get() as { n: number }).n;

const qOne = sqlite.prepare('SELECT id, status, business FROM ad_requests WHERE id = ?');
const qSet = sqlite.prepare('UPDATE ad_requests SET status = ? WHERE id = ?');
export type SetStatus = { ok: true; before: AdStatus; after: AdStatus } | { ok: false; error: string };
/** Moves a request to a status and logs it (who, before, after). A request that is gone is an error, the same status again changes nothing. */
export function setAdStatus(adminUserId: number, id: number, status: AdStatus, now = Date.now()): SetStatus {
	const row = qOne.get(id) as { id: number; status: string; business: string } | undefined;
	if (!row) return { ok: false, error: 'That request is gone (the list keeps the newest 500).' };
	const before = adStatusOk(row.status) ? row.status : 'new';
	if (before === status) return { ok: true, before, after: status };
	qSet.run(status, id);
	logAdmin(adminUserId, 'ad-status', null, `ad:${id}`, `ad request #${id} (${plain(row.business, 60)}): ${before} -> ${status}`, now);
	return { ok: true, before, after: status };
}

/** The note to the owner: fixed subject, everything else cleaned and escaped. */
export function adNotice(r: { business: string; email: string; slot: string; message: string | null }, origin: string): { subject: string; html: string } {
	const msg = esc(String(r.message ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\r\n?/g, '\n').slice(0, 1000)).replace(/\n/g, '<br>');
	const html =
		`<p>A new ad request came in on Japa.</p>\n` +
		`<p><b>Business:</b> ${esc(plain(r.business, 120))}<br><b>Email:</b> ${esc(plain(r.email, 254))}<br><b>Slot:</b> ${esc(slotName(r.slot))}</p>\n` +
		`<p><b>Message:</b><br>${msg || '(none)'}</p>\n` +
		`<p>Reply to it, and mark it replied, booked or declined, on the Ad requests card: <a href="${esc(origin)}/admin">${esc(origin)}/admin</a></p>`;
	return { subject: 'New Japa ad request', html };
}
/** Tells the owner (not awaited, never thrown; at most 20 a day, mail.ts). Returns nothing: the request is saved either way. */
export function notifyAdRequest(r: { business: string; email: string; slot: string; message: string | null }): void {
	const { subject, html } = adNotice(r, env.ORIGIN ?? 'http://localhost:5173');
	void sendMail(env.ADMIN_NOTIFY_EMAIL ?? 'support@japa.example', subject, html, { kind: 'admin' }).catch(() => {});
}
