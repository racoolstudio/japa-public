// first: the browser gaps of iOS 15 are filled before any page code runs (docs/HOSTING.md)
import '#lib/client/compat.ts';
import type { ClientInit, HandleClientError } from '@sveltejs/kit/hooks';

/**
 * Chunk-error reload (docs/SIM-SPEC.md §7.1). After a deploy or a dev reload, a lazy route chunk
 * (`/_app/immutable/nodes/25.js`) can be gone: the router throws "Failed to fetch dynamically imported module"
 * and the player would see "500 Something broke". We reload the page once instead. A second failure within
 * 60 s shows the error card, so a broken deploy never loops.
 */
export const CHUNK_ERROR =
	/Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError|is not a valid JavaScript MIME type/i;
export const RELOAD_KEY = 'japa:chunk-reload';
export const RELOAD_GUARD_MS = 60_000;

/** the message of anything thrown: an Error, a string, a { message } object, an event's reason */
export function errorText(e: unknown): string {
	if (!e) return '';
	if (typeof e === 'string') return e;
	if (e instanceof Error) return `${e.name}: ${e.message}`;
	if (typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message ?? '');
	try {
		return String(e);
	} catch {
		return '';
	}
}

export const isChunkError = (e: unknown) => CHUNK_ERROR.test(errorText(e));

/** when the last chunk reload happened (ms), or 0; never throws (private mode, blocked storage) */
export function lastChunkReload(): number {
	try {
		return Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
	} catch {
		return 0;
	}
}

/**
 * Reloads the page unless it already did so in the last 60 s; true when it reloads. With `href` (where a failed
 * client-side navigation was going) it loads that page instead, so the player lands where they tapped.
 */
export function reloadOnce(href?: string): boolean {
	const now = Date.now();
	const last = lastChunkReload();
	if (last && now - last < RELOAD_GUARD_MS && now >= last) return false;
	try {
		sessionStorage.setItem(RELOAD_KEY, String(now));
	} catch {
		// no storage: without the guard a broken deploy could loop, so show the error card instead
		return false;
	}
	if (href && href !== location.href) location.assign(href);
	else location.reload();
	return true;
}

export const handleError: HandleClientError = ({ error, event }) => {
	// anything else keeps SvelteKit's defaults
	if (!isChunkError(error)) return;
	reloadOnce(event?.url?.href);
	// the error pages read the message: within the 60 s guard they show the card instead of reloading again
	return { message: errorText(error) };
};

export const init: ClientInit = () => {
	// Vite's own signal that a preload (JS or CSS) failed: take over instead of letting it throw
	window.addEventListener('vite:preloadError', (e) => {
		if (reloadOnce()) e.preventDefault();
	});
	window.addEventListener('unhandledrejection', (e) => {
		if (isChunkError(e.reason)) reloadOnce();
	});
};
