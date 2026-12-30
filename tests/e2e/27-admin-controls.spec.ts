import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import Database from 'better-sqlite3';
import { PASSWORD, ROOT, devSet, login, uniqueHandle } from './helpers';
import { lagosInput } from '../../src/lib/gameControls.ts';

/**
 * The owner's game controls (/admin/controls, owner request 14 Oct), at 412 x 915, with throwaway admC_ accounts:
 *
 * 1 admin only (404 for a player and for nobody; a player's POST changes nothing)
 * 2 the announcement: published from the page, escaped text, a safe link, closable per announcement, scheduled, cleared
 * 3 maintenance: a player gets 503 with Retry-After everywhere but /admin, /login, /forgot, /reset, Google, /privacy, /terms and assets; the admin still
 *   gets in; its auto-off time; the cached read
 * 4 sign-ups paused: /signup and /signup/google say so, a POST makes no account, existing players log in; the Google switch
 * 5 shift tasks off: no task is offered or answered
 * 6 a timed pay event: limits, no overlap, a shift's pay doubles while it runs and not before or after it, banner and shift card
 * 7 every change is in mod_actions with before and after
 *
 * The dev server is shared, and these switches are global: every test puts them back, and afterAll does it once more.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE };
const HTML = { accept: 'text/html' };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
	// the verify-your-email banner is not what these tests look at
	await ctx.addInitScript(() => {
		try {
			localStorage.setItem('japa:verify-closed', new Date().toLocaleDateString('en-CA'));
		} catch {
			/* no storage */
		}
	});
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
/** a visitor with no account */
async function visitor(browser: Browser) {
	const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	return { ctx, api: ctx.request, page: await ctx.newPage() };
}

/** one /admin/controls form action: what the answer said (the message text is in `body`) */
async function act(u: { api: APIRequestContext }, name: string, fields: Record<string, string> = {}) {
	const r = await u.api.post(`/admin/controls?/${name}`, { data: new URLSearchParams(fields).toString(), headers: FORM, maxRedirects: 0 });
	const j = (await r.json().catch(() => null)) as { type?: string; status?: number; data?: string } | null;
	return { http: r.status(), type: j?.type ?? '', status: j?.status ?? 0, body: String(j?.data ?? '') };
}
const flag = (key: string) => q(`select value from app_flags where key = '${key}'`);
const logRows = (action: string) => Number(q(`select count(*) from mod_actions where action = '${action}' and admin_user_id = ${admin.id}`));
const lastNote = (action: string) => q(`select note from mod_actions where action = '${action}' and admin_user_id = ${admin.id} order by id desc limit 1`);
const get = (u: { api: APIRequestContext }, url: string, headers: Record<string, string> = HTML) => u.api.get(url, { maxRedirects: 0, headers });

/** put every control back (also after a failed run) */
async function restore() {
	await act(admin, 'maintenanceOff');
	for (const key of ['signups', 'google', 'shifts']) await act(admin, 'flip', { key, value: 'on' });
	await act(admin, 'announceClear');
	const raw = flag('ctl:events');
	if (raw) {
		const list = JSON.parse(raw) as { id: number; endsAt: number; cancelledAt: number | null }[];
		for (const e of list) if (e.cancelledAt === null && e.endsAt > Date.now()) await act(admin, 'eventCancel', { id: String(e.id) });
	}
	await visitorFake(false);
}
/** point "Continue with Google" at a made-up provider (nothing is ever sent to it) so the button and /signup/google exist in dev */
async function visitorFake(on: boolean) {
	const body = on ? { clientId: 'fake-client', clientSecret: 'fake-secret', auth: 'http://127.0.0.1:9/auth', token: 'http://127.0.0.1:9/token', jwks: 'http://127.0.0.1:9/certs' } : {};
	const r = await admin.api.post('/api/dev/google-fake', { data: body, headers: { origin: BASE } });
	expect(r.status()).toBe(200);
}
/** the saved player, straight from the database */
function saved(handle: string): { lastShift?: { net: number; early: boolean }; cash: number; shiftsWorked: number } {
	const db = new Database(DB, { readonly: true, fileMustExist: true });
	try {
		const row = db.prepare('select state from players where lower(handle) = lower(?)').get(handle) as { state: string };
		return JSON.parse(row.state);
	} finally {
		db.close();
	}
}
/** the same fresh shift for every account: pos at Ojuelegba, level 1, no skill yet (skill raises pay), nothing earned this week (tax) */
const ready = (handle: string) => devSet(handle, 'job=pos', 'jobLevel=1', 'jobShifts=0', 'skills=json:{}', 'weekEarned=0', 'at=ojuelegba', 'energy=100', 'vibes=60', 'hygiene=70', 'pendingEvent=null', 'shift=null');
/** the page has hydrated (the layout sets html[data-ready] on mount, after its children's): negative checks mean something now */
async function hydrated(p: Page) {
	await p.waitForSelector('html[data-ready="1"]', { state: 'attached', timeout: 30_000 });
	await p.waitForTimeout(300);
}
async function clockIn(u: U) {
	return u.api.post('/play?/act', { data: new URLSearchParams({ type: 'work', at: 'ojuelegba' }).toString(), headers: FORM, maxRedirects: 0 });
}

test.describe.configure({ mode: 'serial' });
let admin: U;
let plain: U;
test.beforeAll(async ({ browser }) => {
	admin = await newUser(browser, 'admC');
	q(`update users set is_admin = 1, verified = 1 where id = ${admin.id}`);
	plain = await newUser(browser, 'admC');
	// a clean slate: rows of an earlier run (events are kept for 30 days) go, and the server's cache of them (3 s) expires
	q("delete from app_flags where key like 'ctl:%'");
	await sleep(3600);
	await restore();
});
test.afterAll(async () => {
	await restore().catch(() => {});
	for (const u of made) await u.ctx.close().catch(() => {});
});

test('1. admin only: a player and a stranger get the 404, and a player\'s POST changes nothing', async ({ browser }) => {
	expect((await get(plain, '/admin/controls')).status()).toBe(404);
	const stranger = await visitor(browser);
	expect((await get(stranger, '/admin/controls')).status()).toBe(404);
	await stranger.ctx.close();
	const before = q("select count(*) from app_flags where key like 'ctl:%'");
	const r = await act(plain, 'announce', { text: 'hacked', tone: 'info' });
	expect(r.http).toBe(404);
	for (const [name, f] of [['maintenanceOn', { confirm: 'yes' }], ['flip', { key: 'signups', value: 'off', confirm: 'yes' }], ['eventAdd', { mult: '2', hours: '1', confirm: 'yes' }]] as const) {
		expect((await act(plain, name, f)).http, name).toBe(404);
	}
	expect(q("select count(*) from app_flags where key like 'ctl:%'")).toBe(before);
	const ok = await get(admin, '/admin/controls');
	expect(ok.status()).toBe(200);
	expect(await ok.text()).toContain('Game controls');
	// the admin page links to it
	const dash = await admin.api.get('/admin', { headers: HTML });
	expect(await dash.text()).toContain('/admin/controls');
});

test('2. the announcement: published from the page, escaped, closable, scheduled, cleared', async () => {
	const a = admin.page;
	await a.goto('/admin/controls');
	await a.locator('#ann-text').fill('Double pay <b>this</b> weekend & more');
	await a.locator('#ann-tone').selectOption('celebration');
	await a.locator('#ann-link').fill('/play/board');
	await a.locator('[data-announce-publish]').click();
	await expect(a.locator('[data-ok="announce"]')).toBeVisible();
	// the admin page previews it the way players see it
	await expect(a.locator('[data-announce-preview] [data-announcement-text]')).toHaveText('Double pay <b>this</b> weekend & more');

	const p = plain.page;
	await p.goto('/play/me');
	const banner = p.locator('[data-announcement]');
	await expect(banner).toBeVisible();
	await expect(banner).toHaveAttribute('data-tone', 'celebration');
	// plain text, escaped: the angle brackets are on the screen and there is no <b> element in it
	await expect(p.locator('[data-announcement-text]')).toHaveText('Double pay <b>this</b> weekend & more');
	expect(await banner.locator('b').count()).toBe(0);
	await expect(p.locator('[data-announcement-link]')).toHaveAttribute('href', '/play/board');
	// closable: stays closed on this device
	await p.locator('[data-announcement-close]').click();
	await expect(banner).toHaveCount(0);
	await p.reload();
	await hydrated(p);
	await expect(p.locator('[data-announcement]')).toHaveCount(0);

	// the next announcement shows again, with an https link that opens in a new tab safely
	const next = await act(admin, 'announce', { text: 'Sign-ups reopen on Monday.', tone: 'info', link: 'https://example.com/news?a=1', start: '', end: '' });
	expect(next.type).toBe('success');
	await p.reload();
	await expect(p.locator('[data-announcement-text]')).toHaveText('Sign-ups reopen on Monday.');
	await expect(p.locator('[data-announcement-link]')).toHaveAttribute('href', 'https://example.com/news?a=1');
	await expect(p.locator('[data-announcement-link]')).toHaveAttribute('rel', 'noopener noreferrer');
	await expect(p.locator('[data-announcement-link]')).toHaveAttribute('target', '_blank');

	// what is refused, with the words
	const bad: [Record<string, string>, RegExp][] = [
		[{ text: 'x', tone: 'info', link: 'javascript:alert(1)' }, /link must be/],
		[{ text: 'x', tone: 'info', link: 'http://example.com/' }, /link must be/],
		[{ text: 'x', tone: 'info', link: '//evil.example.com/x' }, /link must be/],
		[{ text: 'x', tone: 'info', link: 'https://user:pw@example.com/' }, /link must be/],
		[{ text: 'x', tone: 'info', link: '/\\evil.example.com' }, /link must be/],
		[{ text: 'x'.repeat(201), tone: 'info' }, /At most 200/],
		[{ text: '   ', tone: 'info' }, /Write what players/],
		[{ text: 'x', tone: 'shout' }, /Pick a tone/],
		[{ text: 'x', tone: 'info', end: lagosInput(Date.now() - HOUR) }, /after the start/],
		[{ text: 'x', tone: 'info', start: 'tomorrow' }, /not a date/]
	];
	for (const [f, re] of bad) {
		const r = await act(admin, 'announce', f);
		expect(r.type, JSON.stringify(f)).toBe('failure');
		expect(r.body, JSON.stringify(f)).toMatch(re);
	}
	// none of it got through: the live one is still the last good one
	expect(flag('ctl:announce')).toContain('Sign-ups reopen on Monday.');
	// exactly 200 characters is fine (an emoji counts as one)
	expect((await act(admin, 'announce', { text: `${'y'.repeat(195)}🎉🎉🎉🎉🎉`, tone: 'warning' })).type).toBe('success');

	// scheduled for tomorrow: not on the air yet
	const later = await act(admin, 'announce', { text: 'Tomorrow only', tone: 'info', start: lagosInput(Date.now() + DAY), end: lagosInput(Date.now() + 2 * DAY) });
	expect(later.type).toBe('success');
	await p.reload();
	await hydrated(p);
	await expect(p.locator('[data-announcement]')).toHaveCount(0);
	await a.goto('/admin/controls');
	await expect(a.locator('[data-announce-state="scheduled"]')).toBeVisible();

	// cleared
	expect((await act(admin, 'announce', { text: 'Gone soon', tone: 'info' })).type).toBe('success');
	await p.reload();
	await expect(p.locator('[data-announcement]')).toBeVisible();
	expect((await act(admin, 'announceClear')).type).toBe('success');
	await p.reload();
	await hydrated(p);
	await expect(p.locator('[data-announcement]')).toHaveCount(0);
	expect(flag('ctl:announce')).toBe('');
	expect(logRows('announcement')).toBeGreaterThanOrEqual(6);
	expect(lastNote('announcement')).toMatch(/^cleared: "Gone soon"/);
});

test('3. maintenance: players get the 503, the admin keeps /admin and /login, it turns itself off', async ({ browser }) => {
	// the box must be ticked: the server checks it, not only the browser
	const noTick = await act(admin, 'maintenanceOn', { message: 'x', minutes: '15' });
	expect(noTick.type).toBe('failure');
	expect(noTick.body).toContain('Tick the box');
	expect(flag('ctl:maint')).toBe('');
	expect((await act(admin, 'maintenanceOn', { message: 'x', minutes: '15', until: 'soon', confirm: 'yes' })).body).toMatch(/not a date/);
	expect((await act(admin, 'maintenanceOn', { message: 'x'.repeat(201), minutes: '15', confirm: 'yes' })).body).toMatch(/at most 200/);

	const on = await act(admin, 'maintenanceOn', { message: '<script>alert(1)</script> back at six', minutes: '15', confirm: 'yes' });
	expect(on.type).toBe('success');
	try {
		// players: a friendly 503 with Retry-After, the message escaped
		for (const url of ['/play', '/play/me', '/', '/economy', '/advertise', '/signup', '/u/someone']) {
			const r = await get(plain, url);
			expect(r.status(), url).toBe(503);
			const retry = Number(r.headers()['retry-after']);
			expect(retry, url).toBeGreaterThanOrEqual(30);
			expect(retry, url).toBeLessThanOrEqual(3600);
			const html = await r.text();
			expect(html, url).toContain('getting an upgrade');
			expect(html, url).toContain('&lt;script&gt;alert(1)&lt;/script&gt; back at six');
			expect(html, url).not.toContain('<script>alert(1)');
			expect(html, url).not.toContain('/admin/controls');
			expect(html, url).toContain('Back around');
		}
		// an endpoint, a data request and a form post get the same refusal as JSON
		const api = await get(plain, '/api/world', { accept: 'application/json' });
		expect(api.status()).toBe(503);
		expect(((await api.json()) as { message: string }).message).toContain('upgrade');
		const post = await plain.api.post('/play?/act', { data: 'type=rest', headers: FORM, maxRedirects: 0 });
		expect(post.status()).toBe(503);
		expect(((await post.json()) as { type: string }).type).toBe('error');
		// what stays open (for somebody who is not logged in: a logged-in player is sent from /login to /play, which is the 503)
		const guest = await visitor(browser);
		for (const url of ['/login', '/forgot', '/reset', '/privacy', '/terms', '/safety', '/favicon.png', '/manifest.webmanifest', '/robots.txt']) {
			const r = await get(guest, url);
			expect(r.status(), url).toBe(200);
		}
		expect((await get(guest, '/auth/google/start')).status(), 'the Google routes answer for themselves').not.toBe(503);
		expect((await get(guest, '/auth/google/callback')).status(), 'the Google routes answer for themselves').not.toBe(503);
		// the admin keeps the whole of /admin, and a page of the game tells them where to turn it off
		for (const url of ['/admin', '/admin/controls', '/admin/place']) expect((await get(admin, url)).status(), url).toBe(200);
		const seen = await get(admin, '/play');
		expect(seen.status()).toBe(503);
		expect(await seen.text()).toContain('href="/admin/controls"');
		// and a fresh browser can log in through /login (the form is there and posts)
		await guest.page.goto('/login');
		await expect(guest.page.locator('#who')).toBeVisible();
		await guest.ctx.close();
		// the owner turns it off from the page: one click, and players are back
		await admin.page.goto('/admin/controls');
		await expect(admin.page.locator('[data-maintenance-state="on"]')).toBeVisible();
		await admin.page.locator('[data-maintenance-off]').click();
		await expect(admin.page.locator('[data-ok="maintenance"]')).toContainText('Maintenance is OFF');
		expect((await get(plain, '/play')).status()).toBe(200);
		expect(flag('ctl:maint')).toBe('');
		expect(lastNote('maintenance')).toMatch(/^off; before: on/);
	} finally {
		await act(admin, 'maintenanceOff');
	}

	// the auto-off time needs no job: a window that has passed is no window (the rows are re-read within a few seconds)
	const past = JSON.stringify({ on: true, message: '', until: Date.now() - 1000, since: Date.now() - HOUR, by: admin.id });
	q(`insert or replace into app_flags (key, value, at, by_user_id) values ('ctl:maint', '${past}', ${Date.now()}, ${admin.id})`);
	await sleep(3600);
	expect((await get(plain, '/play')).status()).toBe(200);
	const open = JSON.stringify({ on: true, message: '', until: Date.now() + 60_000, since: Date.now(), by: admin.id });
	q(`insert or replace into app_flags (key, value, at, by_user_id) values ('ctl:maint', '${open}', ${Date.now()}, ${admin.id})`);
	await sleep(3600);
	try {
		expect((await get(plain, '/play')).status()).toBe(503);
	} finally {
		expect((await act(admin, 'maintenanceOff')).type).toBe('success');
	}
	expect((await get(plain, '/play')).status()).toBe(200);
});

test('4. sign-ups paused: the pages say so, no account is made, players log in; the Google switch', async ({ browser }) => {
	const off = { key: 'signups', value: 'off' };
	expect((await act(admin, 'flip', off)).body).toContain('Tick the box');
	expect((await act(admin, 'flip', { key: 'nonsense', value: 'off', confirm: 'yes' })).type).toBe('failure');
	expect((await act(admin, 'flip', { ...off, confirm: 'yes' })).type).toBe('success');
	const v = await visitor(browser);
	try {
		await v.page.goto('/signup');
		await expect(v.page.locator('[data-signups-paused]')).toContainText('New sign-ups are paused');
		await expect(v.page.locator('#handle')).toHaveCount(0);
		// a direct POST makes nothing
		const handle = uniqueHandle('admCx');
		const form = new URLSearchParams({ handle, email: `${handle}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
		form.append('trait', 'hustler');
		form.append('trait', 'bookworm');
		const r = await v.api.post('/signup', { data: form.toString(), headers: FORM, maxRedirects: 0 });
		const j = (await r.json()) as { type: string; status: number; data: string };
		expect(j.type).toBe('failure');
		expect(j.status).toBe(503);
		expect(j.data).toContain('New sign-ups are paused');
		expect(q(`select count(*) from users where handle = '${handle}'`)).toBe('0');
		// /signup/google (the page a new person from Google lands on) says it too, once Google is set up (here: a made-up provider)
		await visitorFake(true);
		await v.page.goto('/signup/google');
		await expect(v.page.locator('[data-signups-paused]')).toContainText('New sign-ups are paused');
		const g = await v.api.post('/signup/google', { data: 'handle=abc', headers: FORM, maxRedirects: 0 });
		expect(((await g.json()) as { status: number }).status).toBe(503);
		await v.page.goto('/signup');
		await expect(v.page.locator('[data-google-btn]'), 'no Google button on a paused sign-up page').toHaveCount(0);
		// players log in as usual
		await login(v.page, plain.handle);
		await expect(v.page).toHaveURL(/\/play/);
	} finally {
		await v.ctx.close();
	}
	expect((await act(admin, 'flip', { key: 'signups', value: 'on' })).type).toBe('success');
	const w = await visitor(browser);
	try {
		await w.page.goto('/signup');
		await expect(w.page.locator('#handle')).toBeVisible();
		await expect(w.page.locator('[data-signups-paused]')).toHaveCount(0);
		// the Google switch: on top of the settings. Set up (made-up provider) and on: the button is there; off: gone, and the pages are 404
		// (the made-up provider lives in the server's memory, and a dev server that reloads a module forgets it: set it again right before each look)
		await visitorFake(true);
		await w.page.goto('/login');
		await expect(w.page.locator('[data-google-btn]')).toBeVisible();
		expect((await act(admin, 'flip', { key: 'google', value: 'off' })).body).toContain('Tick the box');
		expect((await act(admin, 'flip', { key: 'google', value: 'off', confirm: 'yes' })).type).toBe('success');
		await visitorFake(true);
		await w.page.goto('/login');
		await expect(w.page.locator('#who')).toBeVisible();
		await expect(w.page.locator('[data-google-btn]')).toHaveCount(0);
		expect((await get(w, '/signup/google')).status()).toBe(404);
		// the admin page still says what it is, and the admin can still step up with Google (the settings, not the switch)
		await admin.page.goto('/admin/controls');
		await expect(admin.page.locator('[data-switch="google"][data-on="0"]')).toBeVisible();
		expect((await act(admin, 'flip', { key: 'google', value: 'on' })).type).toBe('success');
		await visitorFake(true);
		await w.page.goto('/login');
		await expect(w.page.locator('[data-google-btn]')).toBeVisible();
	} finally {
		await w.ctx.close();
		await visitorFake(false);
	}
	expect(lastNote('google')).toMatch(/^Google sign-in: off -> on/);
	expect(logRows('signups')).toBe(2);
});

test('5. shift tasks off: nothing is offered or answered, and the page says so', async () => {
	expect((await act(admin, 'flip', { key: 'shifts', value: 'off' })).body).toContain('Tick the box');
	expect((await act(admin, 'flip', { key: 'shifts', value: 'off', confirm: 'yes' })).type).toBe('success');
	try {
		const open = { type: 'task', op: 'open', i: '0', sid: '1' };
		const off = await plain.api.post('/play?/act', { data: new URLSearchParams(open).toString(), headers: FORM, maxRedirects: 0 });
		expect(await off.text()).toContain('Shift tasks are paused');
		// a pass and the player's own Tasks setting still work
		const pass = await plain.api.post('/play?/act', { data: new URLSearchParams({ ...open, op: 'pass' }).toString(), headers: FORM, maxRedirects: 0 });
		expect(await pass.text()).not.toContain('Shift tasks are paused');
		await admin.page.goto('/admin/controls');
		await expect(admin.page.locator('[data-switch="shifts"][data-on="0"]')).toBeVisible();
		await expect(admin.page.locator('[data-turn-on="shifts"]')).toBeVisible();
	} finally {
		expect((await act(admin, 'flip', { key: 'shifts', value: 'on' })).type).toBe('success');
	}
	const on = await plain.api.post('/play?/act', { data: new URLSearchParams({ type: 'task', op: 'open', i: '0', sid: '1' }).toString(), headers: FORM, maxRedirects: 0 });
	expect(await on.text()).not.toContain('Shift tasks are paused');
	// the place chat and voice switches are on their own page: linked, not copied
	await admin.page.goto('/admin/controls');
	await expect(admin.page.locator('[data-place-switches]')).toHaveAttribute('href', '/admin/place?tab=switches');
});

test('6. a timed pay event: limits, no overlap, the shift pays double only while it runs, banner and shift card', async ({ browser }) => {
	const p1 = await newUser(browser, 'admC');
	const p2 = await newUser(browser, 'admC');
	const base = { name: 'Double pay weekend', mult: '2', hours: '24', confirm: 'yes' };
	// the limits, each with its words
	const bad: [Record<string, string>, RegExp][] = [
		[{ ...base, confirm: '' }, /Tick the box/],
		[{ ...base, mult: '2.5' }, /from 1.1 to 2/],
		[{ ...base, mult: '1' }, /from 1.1 to 2/],
		[{ ...base, mult: 'lots' }, /from 1.1 to 2/],
		[{ ...base, hours: '73' }, /1 to 72 hours/],
		[{ ...base, hours: '0' }, /1 to 72 hours/],
		[{ ...base, start: lagosInput(Date.now() - 2 * DAY) }, /has passed/],
		[{ ...base, start: lagosInput(Date.now() + 61 * DAY) }, /at most 60 days/],
		[{ ...base, name: 'n'.repeat(41) }, /at most 40/]
	];
	for (const [f, re] of bad) {
		const r = await act(admin, 'eventAdd', f);
		expect(r.type, JSON.stringify(f)).toBe('failure');
		expect(r.body, JSON.stringify(f)).toMatch(re);
	}
	expect(flag('ctl:events')).toBe('');

	// no event: the baseline shift, and no event line anywhere
	ready(p1.handle);
	expect((await clockIn(p1)).status()).toBe(200);
	const net1 = saved(p1.handle).lastShift!.net;
	expect(net1).toBe(500_000);

	// an event later today does not touch a shift clocked in now
	const later = await act(admin, 'eventAdd', { ...base, start: lagosInput(Date.now() + 6 * HOUR), hours: '2' });
	expect(later.type).toBe('success');
	// it never stacks: an overlapping one is refused, naming the one in the way
	const clash = await act(admin, 'eventAdd', { ...base, start: lagosInput(Date.now() + 7 * HOUR), hours: '2' });
	expect(clash.type).toBe('failure');
	expect(clash.body).toContain('overlaps');
	ready(p2.handle);
	expect((await clockIn(p2)).status()).toBe(200);
	expect(saved(p2.handle).lastShift!.net, 'an event that has not started pays nothing extra').toBe(net1);
	// cancelled before it started
	const upcoming = JSON.parse(flag('ctl:events')) as { id: number }[];
	expect((await act(admin, 'eventCancel', { id: String(upcoming[0].id) })).body).toContain('cancelled before it started');

	// the event, from the page: x1.5 for 2 hours, starting now
	const a = admin.page;
	await a.goto('/admin/controls');
	await a.locator('#ev-name').fill('Pay boost <b>now</b>');
	await a.locator('#ev-mult').fill('1.5');
	await a.locator('#ev-hours').fill('2');
	await a.locator('[data-confirm="event"]').check();
	await a.locator('[data-event-start]').click();
	await expect(a.locator('[data-ok="event"]')).toContainText('shifts pay ×1.5');
	await expect(a.locator('[data-event="live"]')).toContainText('Live now');
	try {
		ready(p2.handle);
		expect((await clockIn(p2)).status()).toBe(200);
		expect(saved(p2.handle).lastShift!.net, 'x1.5 of the baseline').toBe(750_000);
		// another account, the same shift, an event of x2 instead: replace it (cancel, start)
		const live = (JSON.parse(flag('ctl:events')) as { id: number; cancelledAt: number | null }[]).filter((e) => e.cancelledAt === null);
		expect(live).toHaveLength(1);
		expect((await act(admin, 'eventAdd', base)).body, 'a live event is in the way').toContain('overlaps');
		expect((await act(admin, 'eventCancel', { id: String(live[0].id) })).body).toContain('already clocked in keep');
		expect((await act(admin, 'eventAdd', { ...base, hours: '2' })).type).toBe('success');
		ready(p1.handle);
		expect((await clockIn(p1)).status()).toBe(200);
		expect(saved(p1.handle).lastShift!.net, 'double pay').toBe(net1 * 2);
		const ev = JSON.parse(flag('ctl:events')) as { mult: number; startsAt: number; endsAt: number; cancelledAt: number | null }[];
		const now = ev.filter((e) => e.cancelledAt === null)[0];
		expect(now.mult).toBe(2);
		expect(now.endsAt - now.startsAt).toBe(2 * HOUR);

		// players see it: the banner at the top, and the shift card says what this shift pays
		const p = p2.page;
		await p.goto('/play/me');
		await expect(p.locator('[data-pay-event-banner]')).toContainText('×2');
		await expect(p.locator('[data-pay-event-banner]')).toContainText('Double pay weekend');
		await p.goto('/play');
		await expect(p.locator('[data-pay-event-line]').first()).toContainText('this shift pays ×2');
		// a shift held open that was clocked in with the event wears the chip (the dev server settles real shifts at once)
		const t = Date.now();
		devSet(p2.handle, `shift=json:${JSON.stringify({ job: 'pos', startedAt: t - 60_000, endsAt: t + 600_000, pay: 1_000_000, base: 500_000, partTime: false, cur: 'NGN', lvl: 1, ev: 2 })}`);
		await p.goto('/play');
		await expect(p.locator('[data-pay-event-shift]')).toContainText('×2 pay event');
		devSet(p2.handle, 'shift=null');
	} finally {
		const list = JSON.parse(flag('ctl:events')) as { id: number; endsAt: number; cancelledAt: number | null }[];
		for (const e of list) if (e.cancelledAt === null && e.endsAt > Date.now()) await act(admin, 'eventCancel', { id: String(e.id) });
	}
	// over: the next shift pays the baseline again, and the banner is gone
	ready(p1.handle);
	expect((await clockIn(p1)).status()).toBe(200);
	expect(saved(p1.handle).lastShift!.net).toBe(net1);
	await p2.page.goto('/play/me');
	await hydrated(p2.page);
	await expect(p2.page.locator('[data-pay-event-banner]')).toHaveCount(0);
	expect(logRows('pay-event')).toBeGreaterThanOrEqual(6);
	expect(q("select count(*) from mod_actions where action = 'pay-event' and note like 'added: %'")).not.toBe('0');
});

test('7. the page is right on a phone, and every change is in the moderators\' log with before and after', async () => {
	const a = admin.page;
	await a.goto('/admin/controls');
	const w = await a.evaluate(() => {
		const innerW = window.innerWidth;
		const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerW + 1).slice(0, 5).map((e) => `${e.tagName.toLowerCase()}#${e.id}.${String(e.getAttribute('class') ?? '')}`);
		return { scrollW: document.scrollingElement!.scrollWidth, innerW, wide };
	});
	expect(w.scrollW, `wider than the phone: ${w.wide.join(' | ')}`).toBeLessThanOrEqual(w.innerW);
	await a.screenshot({ path: path.join(ROOT, '.qa/adm/C/controls-412.png'), fullPage: true });
	await expect(a.locator('[data-log-row]').first()).toBeVisible();
	for (const action of ['announcement', 'maintenance', 'signups', 'google', 'shift-tasks', 'pay-event']) {
		expect(logRows(action), action).toBeGreaterThan(0);
		expect(lastNote(action), action).not.toBe('');
	}
	expect(lastNote('maintenance')).toContain('before:');
	expect(lastNote('announcement')).toContain('Gone soon');
	// everything is put back
	await restore();
	expect(q("select count(*) from app_flags where key in ('ctl:maint', 'ctl:announce')")).toBe('0');
	expect(['', 'on']).toContain(flag('ctl:signups'));
});
