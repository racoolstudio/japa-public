import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { cspDirectives } from './src/lib/server/csp.ts';
import { legacyCss } from './scripts/vite-legacy-css.ts';

/** the deployed commit (a REVISION file written at deploy time, or JAPA_REVISION), else undefined (a build time) */
function revision(): string | undefined {
	let r = process.env.JAPA_REVISION ?? '';
	try {
		r ||= readFileSync('REVISION', 'utf8');
	} catch {
		// no REVISION file: not a deploy
	}
	r = r.trim();
	return /^[0-9a-f]{7,40}$/.test(r) ? r : undefined;
}

/**
 * The oldest browser the client is built for: iOS 15 / Safari 15 (docs/HOSTING.md "Supported browsers"). Vite 8's default
 * target is Safari / iOS 16.4, which leaves lookbehind regexes, class static blocks and the like for the phone to choke on.
 * The other browsers keep Vite's own floor (Chrome / Edge 111, Firefox 114). Syntax is lowered by the build; what a
 * target cannot lower (new APIs, a few CSS features) is covered in src/lib/client/compat.ts and the stylesheets, and the
 * scratch-build check in .qa/fx (esbuild safari15 over every client file, a grep for the APIs) keeps it that way.
 */
const BROWSERS = ['chrome111', 'edge111', 'firefox114', 'safari15', 'ios15'];

export default defineConfig(({ command }) => ({
	build: { target: BROWSERS, cssTarget: BROWSERS },
	plugins: [
		legacyCss(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			csrf: { trustedOrigins: [] },
			// INJ-5: SvelteKit sends the policy (src/lib/server/csp.ts) with a fresh nonce per page for its own boot
			// script and app.html's, so script-src needs no 'unsafe-inline'
			csp: { mode: 'auto', directives: cspDirectives(command === 'serve') },
			// a tab left open across a deploy learns of the new build within a minute (SIM-SPEC §7.1)
			version: { name: revision(), pollInterval: 60_000 }
		})
	],
	// the build's time, for "Japa · updated …" on Me (the version itself names the commit on deploys)
	define: { 'import.meta.env.VITE_JAPA_BUILT_AT': JSON.stringify(String(Date.now())) },
	server: {
		port: 5173,
		// QA scratch, Playwright output and render work must never reload open pages
		watch: { ignored: ['**/.qa/**', '**/test-results/**', '**/tests/results/**', '**/tests/report/**', '**/promo/work/**', '**/data/**'] }
	}
}));
