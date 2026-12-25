import type { RequestHandler } from './$types';
import { sessionIdOf } from '#lib/server/auth.ts';
import { VOICE_MIME } from '#lib/sim/placeChat.ts';
import { placeNow, placeStore } from '#lib/server/placechat/index.ts';
import { parseRange } from '#lib/server/placechat/audio.ts';
import { placeOfKey } from '#lib/game/placeChat.ts';
import { placeLabel } from '#lib/server/placechat/thread.ts';
import { caseCode, getCase, openHeld, reportsOf } from '#lib/server/placechat/cases.ts';
import { account, logAction, sessionUnlocked } from '#lib/server/placechat/mod.ts';

/**
 * The moderator's evidence (PLACE-CHAT-SPEC §7.5): GET and HEAD play a case's held copy, POST exports it. Admins only, and
 * only after the password unlock (403 until then); 404 for everyone else and for anything that is not a held copy: it never
 * serves a live note. The same headers as a live note (§5.5): private no-store, nosniff, attachment, a sandbox CSP, CORP
 * same-origin, no ETag, ranges. nginx streams this path unbuffered with no temp files and no access log (§8.3).
 */
const NOT_FOUND = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' } });
const LOCKED = () => new Response('Unlock first', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' } });
const EXT = { webm: 'webm', ogg: 'ogg', mp4: 'm4a' } as const;
const SAFE = {
	'Cache-Control': 'private, no-store',
	'X-Content-Type-Options': 'nosniff',
	'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
	'Cross-Origin-Resource-Policy': 'same-origin'
};

/** §5.5 step 2 for a fetch: not a navigation, not a cross-site load (missing headers, older Safari, are allowed) */
function fetchOk(request: Request): boolean {
	const mode = request.headers.get('sec-fetch-mode');
	const dest = request.headers.get('sec-fetch-dest');
	const site = request.headers.get('sec-fetch-site');
	if (mode === 'navigate') return false;
	if (dest !== null && dest !== 'audio' && dest !== 'video' && dest !== 'empty') return false;
	if (site !== null && site !== 'same-origin') return false;
	return true;
}

async function play(request: Request, locals: App.Locals, cookies: Parameters<RequestHandler>[0]['cookies'], caseId: string, head: boolean): Promise<Response> {
	if (!locals.user?.isAdmin || !fetchOk(request)) return NOT_FOUND();
	const store = placeStore();
	if (!getCase(store, caseId)) return NOT_FOUND();
	if (!sessionUnlocked(sessionIdOf(cookies), placeNow())) return LOCKED();
	const held = await openHeld(store, caseId);
	if (!held) return NOT_FOUND();
	const size = held.plain.length;
	const r = parseRange(request.headers.get('range'), size);
	const headers: Record<string, string> = { ...SAFE, 'Content-Type': VOICE_MIME[held.format], 'Accept-Ranges': 'bytes', 'Content-Disposition': 'attachment; filename="voice-note"' };
	try {
		if (r.status === 416) return new Response(null, { status: 416, headers: { ...SAFE, 'Content-Range': `bytes */${size}` } });
		const part = r.status === 206 ? held.plain.subarray(r.start, r.end + 1) : held.plain;
		if (r.status === 206) headers['Content-Range'] = `bytes ${r.start}-${r.end}/${size}`;
		headers['Content-Length'] = String(part.length);
		return new Response(head ? null : Buffer.from(part), { status: r.status, headers });
	} finally {
		held.plain.fill(0);
	}
}

export const GET: RequestHandler = ({ request, locals, cookies, params }) => play(request, locals, cookies, params.caseId, false);
export const HEAD: RequestHandler = ({ request, locals, cookies, params }) => play(request, locals, cookies, params.caseId, true);

/**
 * Export (§7.5): only under a legal hold, only with a law-enforcement reference typed in, after the warning was confirmed;
 * `part=audio` answers the decrypted audio as case-<code>.<ext>, `part=json` the case snapshot. Logged with the reference.
 * A form POST from the admin page (SvelteKit's CSRF check covers it); the browser saves the attachment and stays on the page.
 */
export const POST: RequestHandler = async ({ request, locals, cookies, params }) => {
	if (!locals.user?.isAdmin) return NOT_FOUND();
	const site = request.headers.get('sec-fetch-site');
	if (site !== null && site !== 'same-origin') return NOT_FOUND();
	const store = placeStore();
	const now = placeNow();
	const c = getCase(store, params.caseId);
	if (!c) return NOT_FOUND();
	if (!sessionUnlocked(sessionIdOf(cookies), now)) return LOCKED();
	const f = await request.formData();
	const ref = String(f.get('reference') ?? '').trim().slice(0, 120);
	const part = f.get('part') === 'json' ? 'json' : 'audio';
	const refuse = (why: string) => new Response(why, { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' } });
	if (!((c.legalUntil ?? 0) > now)) return refuse('Export needs a legal hold on the case first.');
	if (!ref) return refuse('Export needs the law-enforcement reference.');
	if (f.get('confirm') !== 'yes') return refuse('Tick the box: save it only to an encrypted drive that does not sync, and delete it after you hand it over.');
	const code = caseCode(c.id);
	if (part === 'json') {
		const k = c.channel ? placeOfKey(c.channel) : null;
		const author = account(c.authorUserId);
		let context: unknown = [];
		try {
			context = c.context ? JSON.parse(c.context) : [];
		} catch {
			context = [];
		}
		const snapshot = {
			case: code,
			caseId: c.id,
			exportedAt: new Date(now).toISOString(),
			reference: ref,
			place: k ? { ...placeLabel(k.city, k.place), city: k.city, channel: c.channel } : null,
			kind: c.kind,
			author: { accountId: c.authorUserId, handleWhenSent: c.authorHandle, handleNow: author?.handle ?? null },
			sentAt: new Date(c.sentAt).toISOString(),
			reportedAt: new Date(c.openedAt).toISOString(),
			reasons: JSON.parse(c.reasons || '{}') as unknown,
			reports: reportsOf(store, c.id).length,
			text: c.body,
			audio: c.holdFile ? { format: c.holdFormat, bytes: c.holdBytes, durationMs: c.holdDurationMs, file: `case-${code}.${EXT[c.holdFormat ?? 'webm']}` } : null,
			context,
			legalHold: { until: c.legalUntil ? new Date(c.legalUntil).toISOString() : null, note: c.legalNote }
		};
		logAction(locals.user.id, 'export', c.authorUserId, c.id, `ref ${ref} (snapshot)`, now);
		return new Response(JSON.stringify(snapshot, null, 2), {
			status: 200,
			headers: { ...SAFE, 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="case-${code}.json"` }
		});
	}
	const held = await openHeld(store, c.id);
	if (!held) return refuse('This case has no held audio (a text message, or the copy could not be kept).');
	try {
		logAction(locals.user.id, 'export', c.authorUserId, c.id, `ref ${ref} (audio)`, now);
		return new Response(Buffer.from(held.plain), {
			status: 200,
			headers: { ...SAFE, 'Content-Type': VOICE_MIME[held.format], 'Content-Length': String(held.plain.length), 'Content-Disposition': `attachment; filename="case-${code}.${EXT[held.format]}"` }
		});
	} finally {
		held.plain.fill(0);
	}
};
