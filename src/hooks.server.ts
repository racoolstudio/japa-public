import type { RequestEvent } from '@sveltejs/kit';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { dev, building } from '$app/env';
import * as env from '$app/env/private';
import { configProblems, userFromCookies } from '#lib/server/auth.ts';
import { startScheduler } from '#lib/server/push.ts';
import { db, schema } from '#lib/server/db/index.ts';
import { cspDirectives, cspHeader } from '#lib/server/csp.ts';
import { admit, loopLoad, noteRefusal, refusalResponse, startLoadMonitor } from '#lib/server/edge.ts';
import { startPlaceSweep } from '#lib/server/placechat/index.ts';
import { adminGate } from '#lib/server/adminGate.ts';
import { countServerError } from '#lib/server/counters.ts';
import { maintenanceRefusal } from '#lib/server/maintenance.ts';
import { safeNext } from '#lib/server/verify.ts';
import { PLACE_CHAT } from '#lib/sim/placeChat.ts';
import { eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';

export const init: ServerInit = async () => {
	if (!building) {
		const { fatal, warn } = configProblems(dev);
		for (const w of warn) console.warn(`[config] ${w}`);
		// fail closed: a production server with placeholder secrets must not start
		if (fatal.length) throw new Error(`[config] Refusing to start:\n- ${fatal.join('\n- ')}`);
		// load shedding (DOS-6) samples how late and how busy the event loop is; not in dev, where Vite's compiles load it
		if (!dev) startLoadMonitor();
	}
	startScheduler();
	// place chats (PLACE-CHAT-SPEC §6.2): the boot sweep runs here, before the first place-chat request is served (notes
	// that expired while the server was down go first), then every 60 s on its own timer, not startScheduler's (whose run
	// can wait on 600 pushes). In dev too; skipped while building.
	if (!building) startPlaceSweep();
};

// SvelteKit sends the page policy itself, with a fresh nonce per page (csp in vite.config.ts). Anything it does
// not render (endpoints, its plain error page) gets the same policy with no nonce, so no inline script runs there.
const FALLBACK_CSP = cspHeader(cspDirectives(dev));
const HSTS = 'max-age=31536000; includeSubDomains';

function clientIp(event: RequestEvent): string | null {
	try {
		return event.getClientAddress();
	} catch {
		// adapter-node throws when the proxy headers are not what it was told to expect
		return null;
	}
}

/** The security headers every response gets, the gate's refusals included. */
function secure(event: RequestEvent, response: Response): Response {
	try {
		const h = response.headers;
		if (!h.has('Content-Security-Policy')) h.set('Content-Security-Policy', FALLBACK_CSP);
		h.set('X-Frame-Options', 'DENY');
		h.set('X-Content-Type-Options', 'nosniff');
		h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
		// the microphone for our own pages: voice notes are recorded in place chats (PLACE-CHAT-SPEC §8.1). The policy is fixed
		// when a document loads and SvelteKit navigates on the client, so every HTML document gets it, /login included;
		// everything else (endpoints, audio) keeps microphone=(). The mic is only ever asked for by a tap.
		const html = (h.get('Content-Type') ?? '').startsWith('text/html');
		h.set('Permissions-Policy', `camera=(), microphone=${html ? '(self)' : '()'}, geolocation=(), payment=()`);
		h.set('Cross-Origin-Opener-Policy', 'same-origin');
		// never let a shared cache (Cloudflare) keep a page that carries a player's data, or an error page:
		// a link like /x.css would otherwise get one player's page cached and served to someone else
		if (event.locals.user || response.status >= 400) h.set('Cache-Control', 'private, no-store');
		// any other page: the browser may keep it, a shared cache may not (each copy carries its own CSP nonce)
		else if (!h.has('Cache-Control') && (h.get('Content-Type') ?? '').startsWith('text/html')) h.set('Cache-Control', 'private, no-cache');
		// Cloudflare must hand our HTML over untouched: its email obfuscation rewrites every address into a link and a script
		// the CSP blocks, so the page no longer matches what Svelte hydrates and the client fails ('Something broke' on /admin
		// and /privacy, 14 Oct). no-transform turns that, and every other rewrite, off for our pages.
		const cc = h.get('Cache-Control');
		if (cc && !/no-transform/i.test(cc) && (h.get('Content-Type') ?? '').startsWith('text/html')) h.set('Cache-Control', `${cc}, no-transform`);
		if (!dev && !/^http:\/\//i.test(env.ORIGIN ?? '')) h.set('Strict-Transport-Security', HSTS);
	} catch {
		// some responses (a proxied fetch) have immutable headers; leave them be
	}
	return response;
}

const BODY_MAX = 64 * 1024; // every route (GROW-1)
// PUT /api/place/voice/upload/<id> only; derived, never typed twice. If the mp4 cap rises (PLACE-CHAT-SPEC §4.3), compose's
// BODY_SIZE_LIMIT (520K) and nginx's client_max_body_size / client_body_buffer_size move with it.
const VOICE_BODY_MAX = Math.max(PLACE_CHAT.voiceMaxBytes, PLACE_CHAT.mp4MaxBytes);
/**
 * Per-route body limits (PLACE-CHAT-SPEC §8.3): adapter-node has one server-wide BODY_SIZE_LIMIT (now 520K, the outer
 * ceiling), so the 64 KB limit for every other route is checked here, before any page or endpoint reads a byte. A body
 * without a length (chunked) is refused: browsers always send one for these requests. Node's parser never delivers more
 * bytes than Content-Length, so the header bounds the body. Runs in dev too (Vite has no limit), so the e2e tests it.
 */
function bodyRefusal(event: RequestEvent): Response | null {
	const m = event.request.method;
	if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;
	const len = event.request.headers.get('content-length');
	if (len === null) return event.request.headers.get('transfer-encoding') ? new Response('Length required', { status: 411, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }) : null;
	const max = m === 'PUT' && event.url.pathname.startsWith('/api/place/voice/upload/') ? VOICE_BODY_MAX : BODY_MAX;
	if (!/^\d{1,9}$/.test(len) || Number(len) > max) return new Response('Too large', { status: 413, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
	return null;
}

/**
 * The /admin step-up (src/lib/server/adminGate.ts): an admin whose login is over 12 hours old, or an ADMIN_EMAILS account
 * that is not verified yet, is sent to /admin/confirm (a page load), or refused with 403 (an action, the held-copy player,
 * anything else): no /admin code runs, so a stale session cannot act through a direct POST or GET. Anyone else goes on to
 * the pages' own 404.
 */
function adminRefusal(event: RequestEvent): Response | null {
	// decided by the route SvelteKit matched and by the decoded path, never the raw one: it decodes the path before it picks the
	// route, so '/%61dmin/players/1' runs /admin/players/[id] while its raw pathname does not start with '/admin/'
	const routeId = event.route?.id ?? '';
	let p = event.url.pathname;
	try {
		p = decodeURIComponent(p);
	} catch {
		// a malformed escape: the raw path stands (the route id above still decides)
	}
	const inAdmin = routeId === '/admin' || routeId.startsWith('/admin/') || p === '/admin' || p.startsWith('/admin/');
	if (!inAdmin) return null;
	if (routeId === '/admin/confirm' || p === '/admin/confirm') return null;
	const g = adminGate(event.locals.user, event.cookies);
	if (g !== 'stepup' && g !== 'verify') return null;
	const text = g === 'verify' ? 'Verify your email to open admin.' : 'Confirm your password to open admin.';
	const m = event.request.method;
	const document = (m === 'GET' || m === 'HEAD') && !p.includes('/hold/') && (event.isDataRequest || (event.request.headers.get('accept') ?? '').includes('text/html'));
	if (document) {
		const location = `/admin/confirm?next=${encodeURIComponent(safeNext(p))}`;
		const headers = { 'Cache-Control': 'private, no-store' };
		// a client-side navigation asks for __data.json: SvelteKit's own redirect answer for it
		if (event.isDataRequest) return new Response(JSON.stringify({ type: 'redirect', location }), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
		return new Response(null, { status: 303, headers: { ...headers, Location: location } });
	}
	return new Response(JSON.stringify({ error: text, code: g }), { status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });
}

export const handle: Handle = async ({ event, resolve }) => {
	const user = userFromCookies(event.cookies);
	event.locals.user = user;
	// DOS-2/DOS-6: a coarse per-client ceiling and load shedding, before any page or endpoint work (src/lib/server/edge.ts)
	if (!building) {
		const now = Date.now();
		const load = loopLoad();
		// the address goes in for players too: their network has a (looser) bucket of its own, so 30 accounts on one
		// network do not get 30 × the player rate (DOS-6)
		const refused = admit({ userId: user?.id ?? null, ip: clientIp(event), now, load, limits: env.RATE_LIMIT !== 'off', shed: !dev });
		if (refused) {
			noteRefusal(refused, load, now);
			const req = event.request;
			return secure(event, refusalResponse(refused, { isDataRequest: event.isDataRequest, isAction: req.method === 'POST' && req.headers.get('x-sveltekit-action') === 'true', accept: req.headers.get('accept') ?? '' }));
		}
	}
	const tooBig = bodyRefusal(event);
	if (tooBig) return secure(event, tooBig);
	// the owner's maintenance switch (/admin/controls): a friendly 503 for everything but /admin, /login, Google sign-in and the legal pages
	const down = maintenanceRefusal(event);
	if (down) return secure(event, down);
	const stale = adminRefusal(event);
	if (stale) return secure(event, stale);
	if (user && Math.random() < 0.1) {
		db.update(schema.users).set({ lastSeenAt: Date.now() }).where(eq(schema.users.id, user.id)).run();
	}
	return secure(event, await resolve(event));
};

/** Unknown errors get a short reference so a player's screenshot can be matched to the log line. */
export const handleError: HandleServerError = ({ kind, error, event }) => {
	if (kind !== 'unknown') return;
	// /admin/health: a tally per clock hour, nothing about who or where (counters.ts)
	countServerError();
	const ref = randomBytes(3).toString('hex');
	console.error(`[error ${ref}] ${event.request.method} ${event.url.pathname}`, error);
	return { message: `Something broke on our side. Ref ${ref}.` };
};
