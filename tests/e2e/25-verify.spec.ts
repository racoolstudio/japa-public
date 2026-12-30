import { test, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { mobileAudit, PASSWORD, ROOT, uniqueHandle } from './helpers';

/**
 * Verifying an email is quick and obvious (owner request, 14 Oct), at 412 x 915: the slim banner at the top of /play
 * ("Verify your email · ab•••@host" and a big "Send link", honest about what the server said, "Send again" after a minute,
 * closable for the day), the same button on the Me page (at the top, full size) and on the boards, the toast of a refusal
 * that says "Verify your email" sending the link when tapped, "Wrong email? Change it" (unverified only, signup's rules),
 * and /verify bringing the player back to the page they came from (a path on this site only) or offering a new link.
 * Mail goes to the dev server's log here, so the specs read the link's token from users.verify_token.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const SENT = 'Sent. Check Inbox and Spam. It comes from noreply@japa.example';
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE };

interface U {
	handle: string;
	email: string;
	ctx: BrowserContext;
	page: Page;
}
const made: U[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** an unverified life by form POST (no helper: the helpers close the banner), with a phone-sized page on it */
async function newUser(browser: import('@playwright/test').Browser, prefix: string, email?: string, fakeClock = false): Promise<U> {
	const handle = uniqueHandle(prefix);
	const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 }, deviceScaleFactor: 1 });
	const page = await ctx.newPage();
	if (fakeClock) await page.clock.install();
	const addr = email ?? `${handle}@example.test`;
	const form = new URLSearchParams({ handle, email: addr, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await ctx.request.post('/signup', { data: form.toString(), headers: FORM });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') {
			const u = { handle, email: addr, ctx, page };
			made.push(u);
			return u;
		}
		if (j?.status === 429) {
			await sleep(11_000);
			continue;
		}
		throw new Error(`signup failed for @${handle}: ${JSON.stringify(j).slice(0, 200)}`);
	}
	throw new Error(`signup for @${handle} stayed rate-limited`);
}
const row = (u: U, col: string) => q(`select coalesce(${col}, '') from users where handle = '${u.handle}'`);
const act = (api: APIRequestContext, name: string, fields: Record<string, string> = {}, url = '/play/me') => api.post(`${url}?/${name}`, { data: new URLSearchParams(fields).toString(), headers: FORM });
const actJson = async (api: APIRequestContext, name: string, fields: Record<string, string> = {}) => {
	const r = await act(api, name, fields);
	const j = (await r.json().catch(() => null)) as { type?: string; status?: number; data?: string } | null;
	return { http: r.status(), type: j?.type ?? '', data: j?.data ?? '' };
};

test.describe.configure({ mode: 'serial' });
// a page left open on the map (WebGL under SwiftShader) takes the CPU from the next test: each test closes what it opened
test.afterEach(async () => {
	for (const u of made.splice(0)) await u.ctx.close().catch(() => {});
});

test('1. an unverified player sees one slim banner on /play: masked address, a big Send link, honest answers, Send again after a minute, closed for the day', async ({ browser }) => {
	test.setTimeout(180_000);
	const u = await newUser(browser, 'vfy1', undefined, true);
	const p = u.page;
	await p.goto('/play');
	const banner = p.locator('[data-verify-banner]');
	await expect(banner).toBeVisible({ timeout: 30_000 });
	const mask = `${u.handle.slice(0, 2)}•••@example.test`;
	await expect(banner).toContainText(`Verify your email · ${mask}`);
	await expect(banner).not.toContainText(u.handle);
	const box = (await banner.boundingBox())!;
	expect(box.y, 'at the top of the page').toBeLessThan(120);
	expect(box.height, 'slim').toBeLessThanOrEqual(64);
	const btn = banner.locator('[data-verify-btn]');
	const bb = (await btn.boundingBox())!;
	expect(bb.height, 'a big button').toBeGreaterThanOrEqual(44);
	await expect(btn).toHaveText('Send link');
	await p.screenshot({ path: path.join(ROOT, 'tests/results/25-verify-banner.png') });
	// no badge, no counter
	await expect(banner.locator('.badge, .count, [data-count]')).toHaveCount(0);
	const audit = await mobileAudit(p);
	expect(audit.scrollW, 'no sideways scroll').toBeLessThanOrEqual(audit.innerW);
	expect(audit.small.filter((h) => /verify/i.test(h.what)), 'every banner control is a 44 px target').toEqual([]);
	expect(audit.clipped.filter((h) => /verify/i.test(h.what)), 'no clipped banner text').toEqual([]);

	const before = row(u, 'verify_token');
	await btn.click();
	await expect(banner.locator('[data-verify-note]')).toHaveText(SENT);
	await expect(btn).toHaveText('Sent');
	await expect(btn).toBeDisabled();
	expect(row(u, 'verify_token'), 'a new link: the token changed').not.toBe(before);
	expect(row(u, 'verify_token')).not.toBe('');
	// a minute later it is "Send again"
	await p.clock.fastForward(61_000);
	await expect(btn).toHaveText('Send again');
	await expect(btn).toBeEnabled();
	await btn.click();
	await expect(banner.locator('[data-verify-note]')).toHaveText(SENT);
	// the server's own cap says no to a third (2 in a minute): its words, shown as they are. The shared dev server runs
	// RATE_LIMIT=off, where there is no cap: then the third is simply sent (the cap itself is the existing resendVerify's)
	await p.clock.fastForward(61_000);
	await expect(btn).toBeEnabled();
	await btn.click();
	const note = banner.locator('[data-verify-note]');
	await expect(note).toHaveText(/^(Already sent\. Check spam\.|Sent\. Check Inbox and Spam\. It comes from noreply@japa\.example)$/);
	if (/Already sent/.test(await note.innerText())) await expect(note).toHaveAttribute('role', 'alert');
	// closing it keeps it closed for the day on this device, also after a reload
	await banner.locator('[data-verify-close]').click();
	await expect(banner).toHaveCount(0);
	await p.reload();
	await expect(p.locator('[data-hud-pill]')).toBeVisible({ timeout: 30_000 });
	await p.waitForTimeout(1500);
	await expect(p.locator('[data-verify-banner]')).toHaveCount(0);
	expect(await p.evaluate(() => localStorage.getItem('japa:verify-closed'))).toBe(await p.evaluate(() => new Date().toLocaleDateString('en-CA')));
});

test('2. the Me page opens with the verify row: a full-size button, no tiny Resend; the boards carry it too; a refusal toast sends the link when tapped', async ({ browser }) => {
	test.setTimeout(180_000);
	const u = await newUser(browser, 'vfy2');
	const p = u.page;
	await p.addInitScript(() => localStorage.setItem('japa:verify-closed', new Date().toLocaleDateString('en-CA')));
	await p.goto('/play/me');
	const vrow = p.locator('[data-verify-row]');
	await expect(vrow).toBeVisible({ timeout: 30_000 });
	await expect(vrow).toContainText('Verify your email');
	const first = await p.locator('main .card').first().evaluate((el) => el.hasAttribute('data-verify-row'));
	expect(first, 'the verify row is the first card of the account section').toBe(true);
	const bb = (await vrow.locator('[data-verify-btn]').boundingBox())!;
	expect(bb.height).toBeGreaterThanOrEqual(44);
	expect(bb.width, 'full size').toBeGreaterThan(300);
	await expect(p.getByRole('button', { name: /^Resend$/ })).toHaveCount(0);
	await vrow.locator('[data-verify-btn]').click();
	await expect(vrow.locator('[data-verify-note]')).toHaveText(SENT);

	await p.goto('/play/board');
	const card = p.locator('[data-verify-card]');
	await expect(card).toBeVisible({ timeout: 30_000 });
	await expect(card.locator('[data-verify-btn]')).toBeVisible();

	// a server refusal that says "Verify your email ..." is never a dead end: its toast sends the link (the page must be alive to hear it)
	await p.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60_000 });
	await p.evaluate(() => window.dispatchEvent(new CustomEvent('japa:toast', { detail: { kind: 'bad', text: 'Verify your email to vote. One person, one PVC.' } })));
	const toast = p.locator('.toast', { hasText: 'Verify your email to vote.' });
	await expect(toast).toContainText('Tap to send the link.');
	await toast.click();
	await expect(p.locator('.toast', { hasText: 'Sent. Check Inbox and Spam.' })).toBeVisible({ timeout: 10_000 });
});

test('3. Wrong email? Change it: signup\'s rules, the new address gets a new link and the old link dies; a taken inbox answers the same; a verified email stays', async ({ browser }) => {
	test.setTimeout(240_000);
	const u = await newUser(browser, 'vfy3');
	const owner = await newUser(browser, 'vfy3o');
	const p = u.page;
	await p.addInitScript(() => localStorage.setItem('japa:verify-closed', new Date().toLocaleDateString('en-CA')));
	await p.goto('/play/me');
	const oldToken = row(u, 'verify_token');
	expect(oldToken).not.toBe('');
	await p.locator('[data-wrong-email] summary').click();
	const input = p.locator('[data-wrong-email] input[name="email"]');
	await expect(input).toBeVisible();
	// a bad address is refused in words
	await input.fill('nope');
	await p.evaluate(() => (document.querySelector('[data-wrong-email] input[name="email"]') as HTMLInputElement).setAttribute('type', 'text'));
	await p.locator('[data-change-email]').click();
	await expect(p.locator('[data-email-error]')).toHaveText('That email does not look right.');
	// the right one
	const fixed = `${u.handle}x@example.test`;
	await input.fill(fixed);
	await p.locator('[data-change-email]').click();
	await expect.poll(() => row(u, 'email'), { timeout: 15_000 }).toBe(fixed);
	expect(row(u, 'verify_token')).not.toBe(oldToken);
	expect(row(u, 'verify_token')).not.toBe('');
	expect(row(u, 'email_claim')).toBe('');
	// the old link is dead
	const dead = await u.ctx.newPage();
	await dead.goto(`/verify?token=${encodeURIComponent(oldToken)}`);
	await expect(dead.getByRole('heading', { name: 'That link is dead.' })).toBeVisible();
	await dead.close();
	// the same address again, or its other spelling, is the same inbox
	expect((await actJson(u.ctx.request, 'changeEmail', { email: fixed })).type).toBe('failure');
	// a taken inbox: the same answer as any other, the life keeps a placeholder it can never verify, the owner is told
	const taken = await actJson(u.ctx.request, 'changeEmail', { email: owner.email });
	expect(taken.type, taken.data).toBe('success');
	expect(row(u, 'email')).toMatch(/@claim$/);
	expect(row(u, 'email_claim')).toBe(owner.email);
	expect(row(u, 'verify_token'), 'no link goes out for a taken inbox').toBe('');
	expect(row(owner, 'email')).toBe(owner.email);
	// back to a free one clears the claim
	const free = await actJson(u.ctx.request, 'changeEmail', { email: `${u.handle}y@example.test` });
	expect(free.type, free.data).toBe('success');
	expect(row(u, 'email')).toBe(`${u.handle}y@example.test`);
	expect(row(u, 'email_claim')).toBe('');
	// a verified email is never changed here
	q(`update users set verified = 1 where handle = '${owner.handle}'`);
	const no = await actJson(owner.ctx.request, 'changeEmail', { email: `${owner.handle}z@example.test` });
	expect(no.type).toBe('failure');
	expect(no.data).toContain('A verified email cannot be changed here.');
	expect(row(owner, 'email')).toBe(owner.email);
	// (the per-account limit, 6 changes then one a minute, is asserted by .qa/fx/harness: this server runs RATE_LIMIT=off)
});

test('4. /verify brings the player back to the page they came from (a path on this site only); an expired link offers a new one', async ({ browser }) => {
	test.setTimeout(240_000);
	const u = await newUser(browser, 'vfy4');
	const p = u.page;
	await p.addInitScript(() => localStorage.setItem('japa:verify-closed', new Date().toLocaleDateString('en-CA')));
	// the mail's link carries the page it was asked from: /play/board
	await p.goto('/play/board');
	await expect(p.locator('[data-verify-card]')).toBeVisible({ timeout: 30_000 });
	await p.locator('[data-verify-card] [data-verify-btn]').click();
	await expect(p.locator('[data-verify-card] [data-verify-note]')).toHaveText(SENT);
	const t1 = row(u, 'verify_token');
	const v = await u.ctx.newPage();
	await v.goto(`/verify?token=${encodeURIComponent(t1)}&next=${encodeURIComponent('/play/board')}`);
	await v.getByRole('button', { name: 'Verify my email' }).click();
	await expect(v.getByRole('heading', { name: 'Verified.' })).toBeVisible();
	await v.waitForURL(/\/play\/board$/, { timeout: 15_000 });
	expect(row(u, 'verified')).toBe('1');
	await v.close();

	// never an open redirect: a host, a scheme, a protocol-relative or backslash path all end at /play, on this site
	for (const [i, bad] of ['//evil.example/x', 'https://evil.example/', '/\\evil.example', 'javascript:alert(1)'].entries()) {
		const w = await newUser(browser, `vfy4${i}`);
		const t = row(w, 'verify_token');
		const pg = await w.ctx.newPage();
		await pg.goto(`/verify?token=${encodeURIComponent(t)}&next=${encodeURIComponent(bad)}`);
		await pg.getByRole('button', { name: 'Verify my email' }).click();
		await expect(pg.getByRole('heading', { name: 'Verified.' })).toBeVisible();
		await pg.waitForURL(/\/play(\?|$)/, { timeout: 15_000 });
		expect(new URL(pg.url()).origin, `next=${bad}`).toBe(new URL(BASE).origin);
		expect(new URL(pg.url()).pathname).toBe('/play');
		await pg.close();
	}

	// an expired link: "Send a new link" (logged in), or a way to log in first
	const x = await newUser(browser, 'vfy4x');
	q(`update users set verify_token = '1.deadbeefdeadbeef' where handle = '${x.handle}'`);
	const page = await x.ctx.newPage();
	await page.goto(`/verify?token=${encodeURIComponent('1.deadbeefdeadbeef')}`);
	await expect(page.getByRole('heading', { name: 'That link is dead.' })).toBeVisible();
	const again = page.getByRole('button', { name: 'Send a new link' });
	await expect(again).toBeVisible();
	await again.click();
	await expect(page.locator('[data-verify-note]')).toHaveText(SENT);
	expect(row(x, 'verify_token')).not.toBe('1.deadbeefdeadbeef');
	const anon = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	const ap = await anon.newPage();
	await ap.goto(`/verify?token=${encodeURIComponent('1.deadbeefdeadbeef')}`);
	await expect(ap.getByRole('heading', { name: 'That link is dead.' })).toBeVisible();
	await expect(ap.locator('[data-verify-login]')).toBeVisible();
	await anon.close();
});
