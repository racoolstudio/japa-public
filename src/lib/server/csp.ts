import type { Config } from '@sveltejs/kit/vite';

/**
 * The site's Content-Security-Policy, in one place (INJ-5). Only a type import: vite.config.ts reads this file too.
 *
 * SvelteKit sends it on every rendered page (`csp` in vite.config.ts, mode 'auto') and adds a fresh nonce to
 * script-src for each response, so the only inline scripts that run are SvelteKit's own boot script and
 * app.html's `<script nonce="%sveltekit.nonce%">`. script-src has no 'unsafe-inline': an injected <script> or
 * onclick="..." does not run. hooks.server.ts sends the same policy (no nonce, so no inline script at all) on the
 * responses SvelteKit does not render itself: endpoints and its plain error page.
 *
 * style-src keeps 'unsafe-inline' on purpose: style="..." attributes are everywhere, and SvelteKit adds no style
 * nonce while it is there. img-src keeps https: because ad billboards show images from the advertiser's host.
 * Never put 'unsafe-inline' back into script-src. Keep Cloudflare's Rocket Loader, Email Obfuscation and
 * injected Web Analytics off: they add inline scripts that this policy blocks.
 */
export type CspDirectiveMap = NonNullable<NonNullable<Config['csp']>['directives']>;

export function cspDirectives(dev: boolean): CspDirectiveMap {
	return {
		'default-src': ['self'],
		'script-src': ['self'],
		'style-src': ['self', 'unsafe-inline', 'https://fonts.googleapis.com'],
		'font-src': ['self', 'data:', 'https://fonts.gstatic.com'],
		'img-src': ['self', 'data:', 'blob:', 'https:'],
		// voice notes (PLACE-CHAT-SPEC §8.2): a fetched note and the recording preview play from blob: URLs, which only our
		// own nonce'd scripts can make; 'self' already applied through default-src. Never data: here (the silent unlock
		// clip is a blob: too).
		'media-src': ['self', 'blob:'],
		// Vite's hot reload talks over a websocket in dev
		'connect-src': ['self', 'data:', 'blob:', ...(dev ? (['ws:', 'wss:'] as const) : [])],
		'worker-src': ['self'],
		'manifest-src': ['self'],
		'object-src': ['none'],
		'base-uri': ['self'],
		'form-action': ['self'],
		'frame-ancestors': ['none']
	};
}

const QUOTED = new Set(['self', 'none', 'unsafe-inline', 'unsafe-eval', 'unsafe-hashes', 'strict-dynamic', 'report-sample', 'wasm-unsafe-eval']);

/** The header value, quoted the way SvelteKit quotes it ('self', 'none'; hosts and schemes bare). */
export function cspHeader(d: CspDirectiveMap): string {
	const out: string[] = [];
	for (const [k, v] of Object.entries(d)) {
		if (!Array.isArray(v)) continue;
		out.push([k, ...(v as string[]).map((s) => (QUOTED.has(s) || /^(nonce|sha\d{3})-/.test(s) ? `'${s}'` : s))].join(' '));
	}
	return out.join('; ');
}
