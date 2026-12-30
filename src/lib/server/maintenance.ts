/**
 * Maintenance mode (the owner's switch on /admin/controls): while it is on, players get a friendly "Japa is getting an
 * upgrade" page (503 with Retry-After) on every page and endpoint except the ones that keep the owner from ever locking
 * themselves out: /admin/** (its own gate still applies), /login, /forgot and /reset (a player who forgot their password can
 * still get back in; both carry their own strong limits), the Google sign-in routes, /privacy, /terms (and /safety),
 * and static assets. hooks.server.ts asks `maintenanceRefusal` for each request, after the load-shedding gate and before the
 * /admin step-up. The page is built here as plain HTML (no script, no hydration, an inline style the CSP allows), so it
 * answers the same way whatever else is broken; a form action or an /api call gets the same JSON shapes as edge.ts's refusals.
 * The check is one cached read (gameSwitches.ts), and the auto-off time needs no job: the moment passes and the page stops.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { building } from '$app/env';
import { maintenanceNow } from './gameSwitches.ts';
import { lagosStamp } from '../gameControls.ts';

const MESSAGE = 'Japa is getting an upgrade. Back soon.';
/** paths that stay open (a prefix, or the path itself) */
const OPEN = ['/admin', '/login', '/forgot', '/reset', '/auth/google', '/privacy', '/terms', '/safety'];
/** static files and the build's own assets; adapter-node serves most before hooks, this is for any that get here. Not .json: a page's __data.json is a page */
const ASSET = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|css|js|mjs|map|webmanifest|woff2?|ttf|otf|txt|mp3|m4a|ogg|wav|mp4|webm|glb|gltf|bin|wasm)$/i;

/** does this path stay open while maintenance is on */
export function openDuringMaintenance(path: string, method = 'GET'): boolean {
	if (OPEN.some((p) => path === p || path.startsWith(`${p}/`))) return true;
	if (path.startsWith('/_app/')) return true;
	return (method === 'GET' || method === 'HEAD') && ASSET.test(path);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** seconds a client is told to wait: until the auto-off time when there is one, but never under 30 s or over an hour */
const retryAfter = (until: number | null, now: number) => (until === null ? 300 : Math.min(3600, Math.max(30, Math.ceil((until - now) / 1000))));

export function maintenancePage(m: { message: string; until: number | null }, now: number, admin: boolean): string {
	const wait = retryAfter(m.until, now);
	const back = m.until === null ? '' : `<p style="color:#5b6472;font-size:.95rem;margin:10px 0 0">Back around <b>${esc(lagosStamp(m.until))}</b> Lagos time.</p>`;
	const note = m.message ? `<p style="margin:14px 0 0;font-size:1rem;line-height:1.45;overflow-wrap:anywhere">${esc(m.message)}</p>` : '';
	const owner = admin ? '<p style="margin:22px 0 0"><a href="/admin/controls" style="color:#137d4b;font-weight:700">You are signed in as an admin: open Game controls</a></p>' : '';
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="${Math.min(wait, 120)}"><title>Back soon · Japa</title></head><body data-maintenance style="margin:0;min-height:100vh;display:grid;place-items:center;background:#eef2f7;color:#1d2433;font-family:'Plus Jakarta Sans',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;text-align:center;padding:24px;box-sizing:border-box"><main style="max-width:420px"><p style="font-size:3rem;margin:0" aria-hidden="true">🛠️</p><h1 style="font-size:1.6rem;margin:8px 0 0;line-height:1.15">${MESSAGE}</h1><p style="color:#5b6472;margin:12px 0 0;line-height:1.45">Your game is saved and nothing is lost. This page checks again by itself.</p>${note}${back}${owner}</main></body></html>`;
}

/** the 503 for one request, in the shape the asker understands (see edge.ts refusalResponse) */
export function maintenanceResponse(m: { message: string; until: number | null }, req: { isDataRequest: boolean; isAction: boolean; accept: string; admin: boolean }, now = Date.now()): Response {
	const headers = new Headers({ 'retry-after': String(retryAfter(m.until, now)), 'cache-control': 'no-store' });
	if (req.isAction) {
		headers.set('content-type', 'application/json');
		return new Response(JSON.stringify({ type: 'error', error: { message: MESSAGE } }), { status: 503, headers });
	}
	if (!req.isDataRequest && req.accept.includes('text/html')) {
		headers.set('content-type', 'text/html; charset=utf-8');
		return new Response(maintenancePage(m, now, req.admin), { status: 503, headers });
	}
	headers.set('content-type', 'application/json');
	return new Response(JSON.stringify({ message: MESSAGE, maintenance: true }), { status: 503, headers });
}

/** hooks.server.ts: the refusal while maintenance is on, or null to let the request through */
export function maintenanceRefusal(event: RequestEvent): Response | null {
	if (building) return null;
	const m = maintenanceNow();
	if (!m) return null;
	const path = event.url.pathname;
	if (openDuringMaintenance(path, event.request.method)) return null;
	const req = event.request;
	return maintenanceResponse(m, { isDataRequest: event.isDataRequest, isAction: req.method === 'POST' && req.headers.get('x-sveltekit-action') === 'true', accept: req.headers.get('accept') ?? '', admin: !!event.locals.user?.isAdmin });
}
