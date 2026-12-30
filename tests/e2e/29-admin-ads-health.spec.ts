import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PASSWORD, ROOT, uniqueHandle } from './helpers';

/**
 * Ad requests and Health & money on /admin (owner request, 14 Oct), at 412 x 915 and on a laptop:
 * - a new /advertise request is saved as "new", the owner is told (in development the note goes to the server log and is
 *   counted as "logged"), and /admin lists it newest first with its status, a one-tap "Reply by email" mailto link (the
 *   address percent-encoded, nothing a visitor typed becomes markup) and the number of new ones in the header; the four
 *   statuses can be set and are logged in mod_actions (who, before, after); a bad status and a non-admin are refused;
 * - /admin/health shows online now, signups per day (14 bars), errors, the nightly backup read from data/backup-status.json
 *   (no file, ok, failed, older than 36 h), mail, disk, memory, event-loop lag, voice storage and billboard money (a
 *   billboard added and removed moves the tiles by exactly its price), and answers 404 to everybody who is not an admin.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const STATUS_FILE = path.join(path.dirname(DB), 'backup-status.json');
const SHOTS = path.join(ROOT, '.qa/adm/A');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const digits = (s: string | null) => Number((s ?? '').replace(/[^0-9]/g, ''));

interface U {
	handle: string;
	id: number;
	ctx: BrowserContext;
	api: APIRequestContext;
	page: Page;
}
const made: U[] = [];
async function newUser(browser: Browser, prefix: string): Promise<U> {
	const handle = uniqueHandle(prefix);
	const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	const form = new URLSearchParams({ handle, email: `${handle}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await ctx.request.post('/signup', { data: form.toString(), headers: FORM });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') {
			const u = { handle, id: Number(q(`select id from users where handle = '${handle}'`)), ctx, api: ctx.request, page: await ctx.newPage() };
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
const post = (api: APIRequestContext, url: string, fields: Record<string, string>) => api.post(url, { data: new URLSearchParams(fields).toString(), headers: FORM, maxRedirects: 0 });
const kind = async (r: Awaited<ReturnType<typeof post>>) => ((await r.json().catch(() => null)) as { type?: string; status?: number } | null)?.type ?? `http ${r.status()}`;

test.describe.configure({ mode: 'serial' });
let admin: U;
let plain: U;
let saved: string | null = null;
const adIds: number[] = [];
test.beforeAll(async ({ browser }) => {
	mkdirSync(SHOTS, { recursive: true });
	saved = existsSync(STATUS_FILE) ? readFileSync(STATUS_FILE, 'utf8') : null;
	admin = await newUser(browser, 'adm');
	q(`update users set is_admin = 1, verified = 1 where id = ${admin.id}`);
	plain = await newUser(browser, 'adp');
});
test.afterAll(async () => {
	// put the real backup report back (or none)
	if (saved === null) rmSync(STATUS_FILE, { force: true });
	else writeFileSync(STATUS_FILE, saved);
	// and the ad requests these tests made (the log rows stay: they are the log)
	if (adIds.length) q(`delete from ad_requests where id in (${adIds.join(',')})`);
	for (const u of made) await u.ctx.close().catch(() => {});
});

test('1. a new ad request is saved as new, the owner is told, and /admin lists it first with a Reply by email link and the new count in the header', async ({ browser }) => {
	test.setTimeout(120_000);
	const tag = Date.now().toString(36);
	const business = `E2E Foods <img src=x onerror=alert(1)> ${tag}`;
	const email = `ads_${tag}@example.test`;
	const before = Number(q("select count(*) from ad_requests where status = 'new'"));
	const logged = () => Number(q("select coalesce(sum(n), 0) from health_counts where kind = 'mail-logged'"));
	const loggedBefore = logged();
	const visitor = await browser.newContext({ baseURL: BASE });
	made.push({ handle: '', id: 0, ctx: visitor, api: visitor.request, page: await visitor.newPage() });
	const r = await post(visitor.request, '/advertise', { business, email, slot: 'lagos_danfo', message: 'Hello\nBcc: evil@example.test\n<script>alert(2)</script>' });
	expect(await kind(r)).toBe('success');
	const id = Number(q(`select id from ad_requests where email = '${email}'`));
	expect(id).toBeGreaterThan(0);
	adIds.push(id);
	expect(q(`select status from ad_requests where id = ${id}`)).toBe('new');
	// the owner's note: in dev it is written to the log and counted as logged, once
	expect(logged() - loggedBefore, 'one note to the owner').toBe(1);

	const page = admin.page;
	await page.goto('/admin');
	const head = page.locator('[data-new-ads]');
	await expect(head).toContainText(`${before + 1} new ad request`);
	const first = page.locator('[data-ad]').first();
	await expect(first).toHaveAttribute('data-ad', String(id));
	await expect(first).toHaveAttribute('data-ad-status', 'new');
	await expect(first.locator('[data-ad-chip]')).toHaveText('new');
	await expect(first).toContainText('Danfo side panel, Lagos');
	await expect(first).toContainText('example.test');
	// what the visitor typed is text, not markup
	await expect(page.locator('img[src="x"]')).toHaveCount(0);
	await expect(first).toContainText('<img src=x onerror=alert(1)>');
	const href = (await first.locator('[data-ad-reply]').getAttribute('href'))!;
	expect(href.startsWith(`mailto:ads_${tag}@example.test?subject=`)).toBe(true);
	expect(decodeURIComponent(href)).toContain('Your Japa ad request: Danfo side panel, Lagos');
	expect(href).not.toMatch(/%0D/i);
	// one tap, thumb sized, at 412 px
	const box = (await first.locator('[data-ad-reply]').boundingBox())!;
	expect(box.height).toBeGreaterThanOrEqual(36);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'no sideways scroll').toBeLessThanOrEqual(0);
	await first.evaluate((el) => el.scrollIntoView({ block: 'start' }));
	await page.screenshot({ path: path.join(SHOTS, 'ad-requests-412.png'), fullPage: false });
});

test('2. the four statuses: each change is saved and logged once with who and before/after; the header count follows; bad input and a non-admin are refused', async () => {
	const id = Number(q("select id from ad_requests where email like 'ads_%@example.test' order by id desc limit 1"));
	const rows = () => Number(q(`select count(*) from mod_actions where action = 'ad-status' and case_ref = 'ad:${id}' and admin_user_id = ${admin.id}`));
	const note = () => q(`select note from mod_actions where action = 'ad-status' and case_ref = 'ad:${id}' order by id desc limit 1`);
	const page = admin.page;
	await page.goto('/admin');
	const newBefore = Number(q("select count(*) from ad_requests where status = 'new'"));
	const row = page.locator(`[data-ad="${id}"]`);
	await row.locator('[data-ad-set="replied"]').click();
	await expect(row).toHaveAttribute('data-ad-status', 'replied');
	await expect(row.locator('[data-ad-chip]')).toHaveText('replied');
	expect(q(`select status from ad_requests where id = ${id}`)).toBe('replied');
	expect(rows()).toBe(1);
	expect(note()).toMatch(/: new -> replied$/);
	// the badge follows (and goes away when the last new request is sorted)
	if (newBefore - 1 > 0) await expect(page.locator('[data-new-count]')).toHaveText(`${newBefore - 1} new`);
	else await expect(page.locator('[data-new-count]')).toHaveCount(0);
	for (const [to, from] of [['booked', 'replied'], ['declined', 'booked'], ['new', 'declined']] as const) {
		await row.locator(`[data-ad-set="${to}"]`).click();
		await expect(row).toHaveAttribute('data-ad-status', to);
		expect(q(`select status from ad_requests where id = ${id}`)).toBe(to);
		expect(note()).toMatch(new RegExp(`: ${from} -> ${to}$`));
	}
	expect(rows()).toBe(4);
	// refused: an unknown status, no id, a request that is not there; nothing is logged for them
	expect(await kind(await post(admin.api, '/admin?/adStatus', { id: String(id), status: 'hacked' }))).toBe('failure');
	expect(await kind(await post(admin.api, '/admin?/adStatus', { status: 'booked' }))).toBe('failure');
	expect(await kind(await post(admin.api, '/admin?/adStatus', { id: '99999999', status: 'booked' }))).toBe('failure');
	expect(rows()).toBe(4);
	// a player who is not an admin gets the page's own 404, and nothing changes
	const r = await post(plain.api, '/admin?/adStatus', { id: String(id), status: 'declined' });
	expect(r.status()).toBe(404);
	expect(q(`select status from ad_requests where id = ${id}`)).toBe('new');
	expect((await plain.api.get('/admin', { headers: { accept: 'text/html' }, maxRedirects: 0 })).status()).toBe(404);
});

test('3. /admin/health: the tiles, 14 signup bars, online now, billboard money that moves by exactly a board\'s price; nothing sideways at 412 px or on a laptop', async () => {
	test.setTimeout(120_000);
	// the admin is active now: a game page load is a sign of life
	await admin.api.get('/play', { headers: { accept: 'text/html' } });
	rmSync(STATUS_FILE, { force: true });
	const page = admin.page;
	await page.goto('/admin/health');
	await expect(page.getByRole('heading', { name: 'Health & money' })).toBeVisible();
	await expect(page.locator('[data-back-admin]')).toHaveAttribute('href', '/admin');
	await expect(page.getByRole('heading', { name: 'Is everything all right?' })).toBeVisible();
	for (const key of ['online', 'errors', 'backup', 'disk', 'mail-sent', 'mail-failed', 'memory', 'loop', 'voice', 'verified', 'verified-new', 'boards', 'weekly', 'booked-total', 'board-views']) await expect(page.locator(`[data-tile="${key}"]`), key).toBeVisible();
	expect(digits(await page.locator('[data-tile="online"] b').textContent()), 'the admin is online').toBeGreaterThanOrEqual(1);
	await expect(page.locator('[data-signups] .scol')).toHaveCount(14);
	const today = digits(await page.locator('[data-signups] .scol').last().locator('b').textContent());
	expect(today, 'today has the accounts these tests just made').toBeGreaterThanOrEqual(2);
	await expect(page.locator('[data-tile="backup"]')).toContainText('No report yet');
	await expect(page.locator('[data-health-time]')).toContainText('Gathered');
	// the header carries the new-request count here too
	const newAds = Number(q("select count(*) from ad_requests where status = 'new'"));
	if (newAds) await expect(page.locator('[data-new-ads]')).toContainText(`${newAds} new ad request`);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'no sideways scroll at 412 px').toBeLessThanOrEqual(0);
	await page.screenshot({ path: path.join(SHOTS, 'health-412.png'), fullPage: true });

	// billboard money: one board for 2 weeks on a slot priced 5,000 a week
	const weekly0 = digits(await page.locator('[data-tile="weekly"] b').textContent());
	const booked0 = digits(await page.locator('[data-tile="booked-total"] b').textContent());
	const live0 = digits(await page.locator('[data-tile="boards"] b').textContent());
	const adv = `E2E Board ${Date.now().toString(36)}`;
	const add = await post(admin.api, '/admin?/add', { slot: 'lagos_danfo', weeks: '2', advertiser: adv, headline: 'e2e', linkUrl: 'https://example.test/e2e' });
	expect(await kind(add)).toBe('success');
	try {
		// the numbers are gathered at most every 10 seconds: wait for a fresh set
		await sleep(10_500);
		await page.goto('/admin/health');
		expect(digits(await page.locator('[data-tile="boards"] b').textContent())).toBe(live0 + 1);
		expect(digits(await page.locator('[data-tile="weekly"] b').textContent())).toBe(weekly0 + 5000);
		expect(digits(await page.locator('[data-tile="booked-total"] b').textContent())).toBe(booked0 + 10_000);
		await expect(page.getByRole('cell', { name: new RegExp(adv) })).toBeVisible();
	} finally {
		const id = q(`select id from billboards where advertiser = '${adv}'`);
		if (id) await post(admin.api, '/admin?/remove', { id });
	}
	// laptop width: still no sideways scroll
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/admin/health');
	expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
	await page.screenshot({ path: path.join(SHOTS, 'health-1280.png'), fullPage: true });
	await page.setViewportSize({ width: 412, height: 915 });
});

test('4. the backup tile reads data/backup-status.json: ok, failed, older than 36 hours, and a file that is not ours', async () => {
	const page = admin.page;
	const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().replace(/\.\d+Z$/, 'Z');
	const tile = page.locator('[data-tile="backup"]');
	const reading = async (body: string) => {
		writeFileSync(STATUS_FILE, body);
		// the page gathers at most every 10 s: a fresh server-side read needs a pause
		await sleep(10_500);
		await page.goto('/admin/health');
	};
	await reading(JSON.stringify({ time: iso(5 * 3_600_000), ok: true, users: 1234, size: 3_400_000 }));
	await expect(tile).toContainText('5 h ago');
	await expect(tile).toContainText('1,234 accounts');
	await expect(tile).toContainText('3.2 MB');
	await expect(tile).toContainText('OK');
	await reading(JSON.stringify({ time: iso(2 * 3_600_000), ok: false, users: null, size: null }));
	await expect(tile).toContainText('FAILED');
	await expect(tile).toContainText('Problem');
	await reading(JSON.stringify({ time: iso(50 * 3_600_000), ok: true, users: 10, size: 1000 }));
	await expect(tile).toContainText('Older than 36 hours');
	await expect(tile).toContainText('Check');
	await reading('{"hello": "world"}');
	await expect(tile).toContainText('Unreadable');
	await page.screenshot({ path: path.join(SHOTS, 'health-backup-412.png'), fullPage: false });
});

test('5. /admin/health answers 404 to a player who is not an admin, and to a visitor', async ({ browser }) => {
	expect((await plain.api.get('/admin/health', { headers: { accept: 'text/html' }, maxRedirects: 0 })).status()).toBe(404);
	const visitor = await browser.newContext({ baseURL: BASE });
	made.push({ handle: '', id: 0, ctx: visitor, api: visitor.request, page: await visitor.newPage() });
	expect((await visitor.request.get('/admin/health', { headers: { accept: 'text/html' }, maxRedirects: 0 })).status()).toBe(404);
});
