import { test, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { PASSWORD, ROOT, uniqueHandle } from './helpers';

/**
 * The /admin step-up (owner request, 14 Oct): an admin whose login is over 12 hours old, with no password confirmation
 * since, sees only "Confirm your password to open admin" (one password field, one button) and nothing under /admin runs for
 * them, by GET or by a direct POST; a wrong password is refused and counted, five lock it for a couple of minutes, the right
 * one opens /admin/place and records the confirmation on the session row. Everybody who is not an admin still gets the
 * 404 of every /admin page. A login's age is read from the session row: the expiry is 30 days after it began, so a
 * login that began 13 hours ago expires in 30 days less 13 hours.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const HOLD = '/admin/place/hold/AAAAAAAAAAAAAAAAAAAAAA';

interface U {
	handle: string;
	id: number;
	ctx: BrowserContext;
	api: APIRequestContext;
	page: Page;
}
const made: U[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function newUser(browser: import('@playwright/test').Browser, prefix: string): Promise<U> {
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
/** the login began `hours` ago (sessions expire 30 days after they began) and has not confirmed since */
const ageLogin = (u: U, hours: number, stepupHoursAgo: number | null = null) => {
	q(`update sessions set expires_at = ${Date.now() + 30 * DAY - hours * HOUR}, stepup_at = ${stepupHoursAgo === null ? 'NULL' : Date.now() - stepupHoursAgo * HOUR} where user_id = ${u.id}`);
};
const logRows = (u: U, action: string) => Number(q(`select count(*) from mod_actions where admin_user_id = ${u.id} and action = '${action}'`));
const get = (u: U, url: string) => u.api.get(url, { maxRedirects: 0, headers: { accept: 'text/html' } });
const post = (u: U, url: string, fields: Record<string, string> = {}) => u.api.post(url, { data: new URLSearchParams(fields).toString(), headers: FORM, maxRedirects: 0 });

test.describe.configure({ mode: 'serial' });
let admin: U;
let plain: U;
test.beforeAll(async ({ browser }) => {
	admin = await newUser(browser, 'sua');
	q(`update users set is_admin = 1, verified = 1 where id = ${admin.id}`);
	plain = await newUser(browser, 'sup');
});
test.afterAll(async () => {
	for (const u of made) await u.ctx.close().catch(() => {});
});

test('1. a fresh admin is let in; everyone else still gets the 404 of every /admin page, and /admin/confirm', async () => {
	for (const url of ['/admin', '/admin/place', '/admin/voice-lab']) {
		const r = await admin.api.get(url, { headers: { accept: 'text/html' } });
		expect(r.status(), `fresh admin ${url}`).toBe(200);
	}
	// nothing to confirm: /admin/confirm goes on to where the admin was going
	const c = await get(admin, '/admin/confirm?next=%2Fadmin%2Fplace');
	expect(c.status()).toBe(303);
	expect(c.headers().location).toBe('/admin/place');
	for (const url of ['/admin', '/admin/place', '/admin/voice-lab', '/admin/confirm', HOLD]) {
		expect((await get(plain, url)).status(), `a player ${url}`).toBe(404);
		const anon = await get({ api: (await admin.ctx.browser()!.newContext({ baseURL: BASE })).request } as U, url);
		expect(anon.status(), `no login ${url}`).toBe(404);
	}
	expect((await post(plain, '/admin/place?/ban', { handle: 'x' })).status()).toBe(404);
	expect((await post(plain, '/admin?/add', {})).status()).toBe(404);
});

test('2. a login over 12 hours old sees only "Confirm your password to open admin"; a direct POST or GET is refused', async () => {
	ageLogin(admin, 13);
	// the page
	const r = await get(admin, '/admin/place');
	expect(r.status()).toBe(303);
	expect(r.headers().location).toBe('/admin/confirm?next=%2Fadmin%2Fplace');
	const p = admin.page;
	await p.goto('/admin/place');
	await expect(p).toHaveURL(/\/admin\/confirm\?next=%2Fadmin%2Fplace$/);
	await expect(p.getByRole('heading', { name: 'Confirm your password to open admin' })).toBeVisible();
	await expect(p.locator('input:not([type=hidden])')).toHaveCount(1);
	await expect(p.locator('input[type=password]')).toHaveCount(1);
	await expect(p.locator('main button, .page button')).toHaveCount(1);
	await expect(p.locator('[data-admin-place]')).toHaveCount(0);
	await p.screenshot({ path: path.join(ROOT, 'tests/results/25-admin-stepup.png') });
	// the other admin pages and the data requests of a client-side navigation
	for (const url of ['/admin', '/admin/voice-lab']) expect((await get(admin, url)).status(), url).toBe(303);
	const data = await admin.api.get('/admin/place/__data.json', { headers: { accept: '*/*' } });
	expect(JSON.stringify(await data.json())).toContain('/admin/confirm?next=%2Fadmin%2Fplace');
	// a direct POST of any admin action, and the held-copy player: refused, and nothing is written
	const before = Number(q('select count(*) from mod_actions'));
	for (const [url, f] of [['/admin/place?/ban', { handle: plain.handle, scope: 'chat', reason: 'spam' }], ['/admin/place?/global', { place: 'off' }], ['/admin/place?/unlock', { password: PASSWORD }], ['/admin?/remove', { id: '1' }], ['/admin?/add', {}]] as const) {
		const r2 = await post(admin, url, f);
		expect(r2.status(), url).toBe(403);
		expect(await r2.text(), url).toContain('Confirm your password to open admin');
	}
	expect(Number(q('select count(*) from mod_actions')), 'no action was logged by a refused POST').toBe(before);
	expect((await admin.api.get(HOLD)).status(), 'the held-copy player').toBe(403);
	expect((await admin.api.fetch(HOLD, { method: 'HEAD' })).status()).toBe(403);
	expect((await admin.api.post(HOLD, { data: '{}', headers: { 'content-type': 'application/json', origin: BASE } })).status(), 'export').toBe(403);
	// a non-admin is still told nothing: 404
	expect((await get(plain, '/admin/place')).status()).toBe(404);
});

test('3. a wrong password is refused and logged, the right one opens /admin/place and is recorded on the session row', async () => {
	test.setTimeout(120_000);
	const p = admin.page;
	await p.goto('/admin/place');
	await expect(p.getByRole('heading', { name: 'Confirm your password to open admin' })).toBeVisible();
	await p.locator('input[type=password]').fill('not-the-password');
	await p.locator('[data-admin-confirm-btn]').click();
	await expect(p.locator('[data-admin-error]')).toHaveText('Wrong password.');
	await expect(p).toHaveURL(/\/admin\/confirm/);
	expect(logRows(admin, 'stepup-fail')).toBe(1);
	expect(q(`select coalesce(stepup_at, '') from sessions where user_id = ${admin.id}`)).toBe('');
	// still closed
	expect((await get(admin, '/admin/place')).status()).toBe(303);
	expect((await post(admin, '/admin/place?/global', { place: 'off' })).status()).toBe(403);
	// the right one: on to the page it was going to
	await p.locator('input[type=password]').fill(PASSWORD);
	await p.locator('[data-admin-confirm-btn]').click();
	await expect(p).toHaveURL(/\/admin\/place$/, { timeout: 20_000 });
	await expect(p.locator('[data-admin-place]')).toBeVisible();
	expect(logRows(admin, 'stepup')).toBe(1);
	expect(Number(q(`select stepup_at from sessions where user_id = ${admin.id}`))).toBeGreaterThan(Date.now() - 60_000);
	// open now, by GET and by a direct POST (the action itself answers: no 403 from the gate)
	expect((await admin.api.get('/admin/place', { headers: { accept: 'text/html' } })).status()).toBe(200);
	const lock = await post(admin, '/admin/place?/lock');
	expect(lock.status(), 'the action ran').toBe(200);
	// the password is never written down
	expect(q(`select count(*) from mod_actions where admin_user_id = ${admin.id} and (note like '%${PASSWORD}%' or note like '%not-the-password%')`)).toBe('0');
	// 12 hours after the confirmation it is closed again, and a login older than that with a fresh confirmation is open
	ageLogin(admin, 40, 13);
	expect((await get(admin, '/admin/place')).status()).toBe(303);
	ageLogin(admin, 40, 11);
	expect((await admin.api.get('/admin/place', { headers: { accept: 'text/html' } })).status()).toBe(200);
});

test('4. five wrong passwords lock it for a while, the right one included (where the limiter is on); another account is not locked', async () => {
	test.setTimeout(120_000);
	ageLogin(admin, 30);
	for (let i = 0; i < 5; i++) {
		const r = await post(admin, '/admin/confirm', { password: `wrong-${i}`, next: '/admin/place' });
		expect([400, 429], `try ${i + 1}`).toContain(((await r.json()) as { status: number }).status);
	}
	// the sixth is the lockout, whatever it is. The shared dev server runs RATE_LIMIT=off, which has no lockout: the right
	// password then simply opens it. The lockout itself (five wrong, locked from any network, cleared by a right one) is
	// asserted by .qa/fx/harness against the same stepUpLimits the route uses.
	const sixth = await post(admin, '/admin/confirm', { password: PASSWORD, next: '/admin/place' });
	const answer = (await sixth.json()) as { type: string; status: number };
	const limiterOn = answer.status === 429;
	test.info().annotations.push({ type: 'limiter', description: limiterOn ? 'RATE_LIMIT on: locked out after five' : 'RATE_LIMIT=off: no lockout to see here (see .qa/fx/harness)' });
	if (limiterOn) {
		expect((await get(admin, '/admin/place')).status(), 'still closed').toBe(303);
		expect(logRows(admin, 'stepup-fail')).toBeGreaterThanOrEqual(6);
	} else {
		expect(answer, 'the right password opens it (a redirect)').toMatchObject({ type: 'redirect', status: 303 });
		expect((await admin.api.get('/admin/place', { headers: { accept: 'text/html' } })).status()).toBe(200);
	}
	// a player is not an admin: the 404 of every other page, not a password prompt
	const pr = await post(plain, '/admin/confirm', { password: PASSWORD });
	expect(pr.status()).toBe(404);
});
