import { expect, test, type Page } from '@playwright/test';
import { settle, signup, uniqueHandle } from './helpers';

/**
 * Security package "edge-and-headers" (docs/SECURITY-AUDIT.md: INJ-5, INFRA-1/GAP6-1, INFRA-13, DOS-2/DOS-6).
 * INJ-5: pages now run under a nonce CSP with no 'unsafe-inline' for scripts. This proves the pages still boot (the
 * root layout sets <html data-ready> once SvelteKit has hydrated), nothing the app itself does trips the policy, an
 * injected inline script or on* handler does NOT run, and app.html's "Start fresh" button still works without its
 * old onclick="". The per-client ceiling and load shedding are proven by scripts/edge-rules.ts and
 * .qa/secfix/edge-and-headers/shed-harness.ts (the dev server runs RATE_LIMIT=off and never sheds).
 */

/** Records every CSP violation the page reports, from the first byte on. */
async function watchCsp(page: Page) {
	const logged: string[] = [];
	page.on('console', (m) => {
		if (/Content Security Policy|Refused to (execute|load|apply)/i.test(m.text())) logged.push(m.text());
	});
	await page.addInitScript(() => {
		const w = window as unknown as { __csp: string[] };
		w.__csp = [];
		document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI || 'inline'} ${e.sample ?? ''}`.trim()));
	});
	return async () => [...logged, ...(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp ?? []))];
}

const booted = (page: Page) => expect(page.locator('html[data-ready="1"]')).toHaveCount(1, { timeout: 30_000 });

function checkPolicy(csp: string | undefined) {
	expect(csp, 'every page sends a CSP').toBeTruthy();
	const scriptSrc = /(?:^|;\s*)script-src ([^;]*)/.exec(csp!)?.[1] ?? '';
	expect(scriptSrc).toMatch(/'nonce-[A-Za-z0-9+/=]{16,}'/);
	expect(scriptSrc).not.toContain('unsafe-inline');
	expect(csp).toContain("frame-ancestors 'none'");
	expect(csp).toContain("object-src 'none'");
	// place chats (PLACE-CHAT-SPEC §8.2): voice notes and the recording preview play from blob: URLs; no wasm for scripts
	expect(csp).toMatch(/(?:^|;\s*)media-src 'self' blob:(?:;|$)/);
	expect(scriptSrc).not.toContain('wasm-unsafe-eval');
}
/** the microphone is ours on every HTML document (voice notes, PLACE-CHAT-SPEC §8.1) and nobody's anywhere else */
function checkMic(pp: string | undefined, html: boolean, what: string) {
	expect(pp, `${what} sends a Permissions-Policy`).toBeTruthy();
	expect(pp, what).toContain(`microphone=${html ? '(self)' : '()'}`);
	expect(pp, what).toContain('camera=()');
	expect(pp, what).toContain('geolocation=()');
}

test('public pages boot under the nonce CSP with no violations', async ({ page }) => {
	test.setTimeout(150_000);
	const violations = await watchCsp(page);
	for (const path of ['/', '/signup', '/login', '/score']) {
		const res = await page.goto(path);
		expect(res?.status(), path).toBe(200);
		checkPolicy(res?.headers()['content-security-policy']);
		checkMic(res?.headers()['permissions-policy'], true, path);
		// a logged-out page may sit in the browser cache, never in a shared one (it carries its own nonce)
		expect(res?.headers()['cache-control'], path).toMatch(/private/);
		await booted(page);
		// each response gets a fresh nonce
		const again = await page.request.get(path);
		expect(again.headers()['content-security-policy']).not.toBe(res?.headers()['content-security-policy']);
	}
	// endpoints and audio keep the microphone off
	for (const path of ['/api/place/chat', '/api/place/voice/AAAAAAAAAAAAAAAAAAAAAA', '/api/world']) {
		const r = await page.request.get(path);
		checkMic(r.headers()['permissions-policy'], false, path);
	}
	await settle(page);
	expect(await violations()).toEqual([]);
});

test('an injected inline script or on* handler does not run; app.html "Start fresh" still works', async ({ page }) => {
	test.setTimeout(90_000);
	const violations = await watchCsp(page);
	await page.goto('/login');
	await booted(page);
	const ran = await page.evaluate(async () => {
		const w = window as unknown as { __pwned?: number; __pwned2?: number };
		const s = document.createElement('script');
		s.textContent = 'window.__pwned = 1';
		document.body.appendChild(s);
		const d = document.createElement('div');
		d.innerHTML = '<img src="data:," onload="window.__pwned2 = 1" onerror="window.__pwned2 = 1">';
		document.body.appendChild(d);
		await new Promise((r) => setTimeout(r, 300));
		return { inline: w.__pwned ?? 0, handler: w.__pwned2 ?? 0 };
	});
	expect(ran).toEqual({ inline: 0, handler: 0 });
	const v = await violations();
	expect(v.some((x) => /script-src/.test(x)), `violations seen: ${v.join(' | ')}`).toBe(true);

	// the boot card's button (its handler moved from onclick="" into the nonce'd script)
	await page.evaluate(() => {
		document.getElementById('boot')!.style.display = 'flex';
		document.getElementById('boot-fresh')!.style.display = 'inline-block';
	});
	await page.locator('#boot-fresh').click();
	await page.waitForURL(/\/login\?r=\d+/);
	await booted(page);
});

test('a player signs up, plays and navigates under the CSP; their pages are never shared-cacheable', async ({ page }) => {
	test.setTimeout(240_000);
	const violations = await watchCsp(page);
	const handle = uniqueHandle('sedge');
	await signup(page, handle); // a form action, then /play?welcome=1
	await booted(page);
	await settle(page);

	// client-side navigation (fetches __data.json) and a full load of another /play page
	const res = await page.goto('/play/me');
	expect(res?.status()).toBe(200);
	checkPolicy(res?.headers()['content-security-policy']);
	expect(res?.headers()['cache-control']).toMatch(/^private, no-store(, no-transform)?$/);
	checkMic(res?.headers()['permissions-policy'], true, '/play/me');
	await booted(page);
	await page.goBack();
	await booted(page);

	// INFRA-1/GAP6-1: the web-cache-deception URLs answer uncacheable and without the email
	for (const path of [`/play/dm/${handle}x.css`, '/zz-edge.css', '/models/zz-edge.glb', '/play/__data.json']) {
		const r = await page.request.get(path);
		expect(r.headers()['cache-control'], path).toMatch(/^private, no-store(, no-transform)?$/);
		expect(await r.text(), path).not.toContain(`${handle}@example.test`);
	}
	await settle(page);
	expect(await violations()).toEqual([]);
});
