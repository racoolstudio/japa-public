import { test, expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { mobileAudit, PASSWORD, ROOT, uniqueHandle } from './helpers';

/**
 * /admin/players (owner request, 14 Oct: user management), through the real pages at 412 x 915 and form posts:
 *  1. a player, a visitor and an admin whose login is over 12 hours old (the step-up) never reach it: 404, 404, 303 / 403,
 *     and nothing is written by a direct POST of any action, however the address is spelled (/%61dmin/players is /admin/players
 *     to SvelteKit: the step-up decides by the matched route and the decoded path);
 *  2. search: by handle prefix in any case, by email in any case and in its normalised form (a +tag), 20 results newest first;
 *  3. opening a player shows the facts and is logged (a hover is not); the page is phone-sized (no sideways scroll, 44 px taps);
 *  4. BAN: a confirm and a reason are required (server side), then the player is out (their session ends, /play sends them to
 *     /login), logging in shows the ban page with the reason and support@japa.example, and UNBAN lets them back in;
 *  5. LOG OUT EVERYWHERE ends two sessions at once;
 *  6. SEND PASSWORD RESET mails a link that works, with the per-account limit of passwordReset (3 an hour);
 *  7. FIX CASH within the limits (feed line, log row with before and after), over the limits, past the day's total, below zero,
 *     with no sign;
 *  8. ERASE ACCOUNT: the handle is typed, the account and its sessions are gone, a DM it sent reads 'deleted' and the other side
 *     has no unread badge left, the log keeps one entry with a handle hash and no handle; an admin cannot be erased, banned or
 *     logged out, and has no such buttons; the lines about them in other players' feeds read @deleted;
 *  9. a banned person who signs up again on the same address (or its +tag spelling) is banned too and lands on /banned.
 * The accounts sign up with a form POST; the admins are made with the database, like 25-admin-stepup and 27-admin-moderation.
 * The shared dev server runs RATE_LIMIT=off, so the limits that need it (the admin's slow-down) are not exercised here.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE };
const HTML_FORM = { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html', origin: BASE };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SUPPORT = 'support@japa.example';
const KEY = 'admpp1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface U {
	handle: string;
	email: string;
	id: number;
	playerId: number;
	ctx: BrowserContext;
	api: APIRequestContext;
	page: Page;
}
const made: BrowserContext[] = [];
async function newUser(browser: Browser, prefix = KEY): Promise<U> {
	const handle = uniqueHandle(prefix);
	const email = `${handle}@example.test`;
	const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	made.push(ctx);
	const form = new URLSearchParams({ handle, email, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await ctx.request.post('/signup', { data: form.toString(), headers: FORM });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') {
			const id = Number(q(`select id from users where handle = '${handle}'`));
			return { handle, email, id, playerId: Number(q(`select id from players where user_id = ${id}`)), ctx, api: ctx.request, page: await ctx.newPage() };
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
const ageLogin = (u: U, hours: number) => q(`update sessions set expires_at = ${Date.now() + 30 * DAY - hours * HOUR}, stepup_at = NULL where user_id = ${u.id}`);
const logRows = (action: string, target: number, admin?: number) => Number(q(`select count(*) from mod_actions where action = '${action}' and target_user_id = ${target}${admin ? ` and admin_user_id = ${admin}` : ''}`));
const lastNote = (action: string, target: number) => q(`select note from mod_actions where action = '${action}' and target_user_id = ${target} order by id desc limit 1`);
const sessionsOf = (u: { id: number }) => Number(q(`select count(*) from sessions where user_id = ${u.id}`));
const cashOf = (u: U) => Number(q(`select json_extract(state, '$.cash') from players where user_id = ${u.id}`));
const playerPage = (id: number) => `/admin/players/${id}`;
/** types a search and waits for its own answer: the address carries what was typed once the new page is in (not the page before it) */
async function search(p: Page, text: string) {
	await p.fill('#q', text);
	await p.getByRole('button', { name: 'Search' }).click();
	await expect.poll(() => new URL(p.url()).searchParams.get('q'), { timeout: 15_000 }).toBe(text);
	await expect(p.locator('[data-mounted="true"]')).toBeVisible();
}
/** the page opened and hydrated: a field filled earlier is emptied again when it hydrates */
async function open(p: Page, url: string) {
	await p.goto(url);
	await expect(p.locator('[data-mounted="true"]')).toBeVisible({ timeout: 30_000 });
}
/** a form post of one action, like a browser without script: the status and the page that comes back */
async function act(admin: U, target: number, action: string, fields: Record<string, string>) {
	const r = await admin.api.post(`${playerPage(target)}?/${action}`, { data: new URLSearchParams(fields).toString(), headers: HTML_FORM, maxRedirects: 0 });
	const body = await r.text();
	return { status: r.status(), body, location: r.headers().location ?? '', error: /data-notice="error"[^>]*>([^<]*)</.exec(body)?.[1]?.trim() ?? '', ok: /data-notice="ok"[^>]*>([^<]*)</.exec(body)?.[1]?.trim() ?? '' };
}
const unescapeHtml = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
/** the user's own login by the page: lands on /play or /banned, or stays on /login with its error card */
async function loginAs(u: U, ctx: BrowserContext, password = PASSWORD) {
	const page = await ctx.newPage();
	await page.goto('/login');
	await page.fill('#who', u.handle);
	await page.fill('#password', password);
	await page.getByRole('button', { name: 'Log in' }).click();
	await Promise.race([page.waitForURL(/\/(play|banned)(\?|$)/, { timeout: 20_000 }), page.locator('#login-error').waitFor({ timeout: 20_000 })]);
	return page;
}
/**
 * The shared dev server runs TIME_SCALE=2000: a week is five minutes, so rent and the loan would move a player's cash between
 * two steps of a test. This sets the cash and puts the next rent a year away, no loan, and the last tick now.
 */
const calm = (u: U, naira: number) =>
	q(`update players set last_tick_at = ${Date.now()}, state = json_set(state, '$.cash', ${naira * 100}, '$.rentDueAt', ${Date.now() + 365 * DAY}, '$.loan', json('null'), '$.lastTickAt', ${Date.now()}) where user_id = ${u.id}`);

test.describe.configure({ mode: 'serial' });
let admin: U;
let victim: U;
let cashy: U;
let eraser: U;
let admin2: U;
let stranger: BrowserContext;
test.beforeAll(async ({ browser }) => {
	admin = await newUser(browser);
	q(`update users set is_admin = 1, verified = 1 where id = ${admin.id}`);
	victim = await newUser(browser);
	cashy = await newUser(browser);
	eraser = await newUser(browser);
	admin2 = await newUser(browser);
	q(`update users set is_admin = 1, verified = 1 where id = ${admin2.id}`);
});
test.afterAll(async () => {
	for (const c of made) await c.close().catch(() => {});
});

test('1. a player and a visitor get the 404, a stale-login admin the step-up; a direct POST writes nothing', async ({ browser }) => {
	const logs0 = Number(q('select count(*) from mod_actions'));
	const html = { headers: { accept: 'text/html' }, maxRedirects: 0 };
	expect((await victim.api.get('/admin/players', html)).status(), 'a player: the list').toBe(404);
	expect((await victim.api.get(playerPage(victim.id), html)).status(), 'a player: a page').toBe(404);
	const visitor = await browser.newContext({ baseURL: BASE });
	made.push(visitor);
	expect((await visitor.request.get('/admin/players', html)).status(), 'no login').toBe(404);
	for (const action of ['ban', 'unban', 'logout', 'reset', 'cash', 'erase']) {
		const r = await act(victim, victim.id, action, { reason: 'a player must not do this', confirm: 'yes', amount: '+1000', cur: 'NGN', typed: victim.handle });
		expect(r.status, `a player posting ${action}`).toBe(404);
	}
	// an admin whose login is 13 hours old: the step-up, by GET and by POST, before any code of this page runs
	ageLogin(admin, 13);
	const g = await admin.api.get('/admin/players', html);
	expect(g.status()).toBe(303);
	expect(g.headers().location).toBe('/admin/confirm?next=%2Fadmin%2Fplayers');
	expect((await admin.api.get(playerPage(victim.id), html)).status()).toBe(303);
	for (const action of ['ban', 'cash', 'erase']) {
		const r = await admin.api.post(`${playerPage(victim.id)}?/${action}`, { data: new URLSearchParams({ reason: 'stale login trying', confirm: 'yes', amount: '+1000', cur: 'NGN', typed: victim.handle }).toString(), headers: FORM, maxRedirects: 0 });
		expect(r.status(), `a stale admin posting ${action}`).toBe(403);
		expect(await r.text()).toContain('Confirm your password to open admin');
	}
	// the same stale login by other spellings of the address: SvelteKit decodes the path before it picks the route, so the
	// step-up must decide by the route and the decoded path, not by the raw one
	for (const spelled of [`/%61dmin/players/${victim.id}`, `/%61%64%6d%69%6e/players/${victim.id}`, `/admin/%70layers/${victim.id}`, '/%61dmin/players']) {
		const get = await admin.api.get(spelled, html);
		expect(get.status(), `a stale admin GET ${spelled}`).toBe(303);
		expect(get.headers().location, spelled).toMatch(/^\/admin\/confirm\?next=%2Fadmin%2Fplayers/);
		expect(await get.text(), `no player data at ${spelled}`).not.toContain(victim.email);
		if (!spelled.includes(String(victim.id))) continue;
		for (const action of ['ban', 'cash', 'erase']) {
			const r = await admin.api.post(`${spelled}?/${action}`, { data: new URLSearchParams({ reason: 'stale login, spelled differently', confirm: 'yes', amount: '+1000', cur: 'NGN', typed: victim.handle }).toString(), headers: FORM, maxRedirects: 0 });
			expect(r.status(), `a stale admin posting ${action} to ${spelled}`).toBe(403);
		}
	}
	expect(q(`select count(*) from game_bans where user_id = ${victim.id}`)).toBe('0');
	expect(q(`select count(*) from users where id = ${victim.id}`)).toBe('1');
	expect(Number(q('select count(*) from mod_actions')), 'no row was written by any of them').toBe(logs0);
	ageLogin(admin, 0);
	expect((await admin.api.get('/admin/players', html)).status(), 'a fresh login is let in again').toBe(200);
});

test('2. search by handle or email: any case, a prefix, the normalised email, newest first, at most 20', async () => {
	const p = admin.page;
	await open(p, '/admin/players');
	await expect(p.getByRole('heading', { name: 'Players', exact: true })).toBeVisible();
	await expect(p.locator('[data-results]')).toHaveCount(0);
	// a prefix of the handle, in capitals
	await search(p, victim.handle.slice(0, -2).toUpperCase());
	await expect(p.locator(`[data-result="${victim.handle}"]`)).toBeVisible();
	// the whole address in capitals
	await search(p, victim.email.toUpperCase());
	await expect(p.locator('[data-result]')).toHaveCount(1);
	await expect(p.locator(`[data-result="${victim.handle}"]`)).toBeVisible();
	// the same inbox written with a +tag
	await search(p, victim.email.replace('@', '+tagged@'));
	await expect(p.locator(`[data-result="${victim.handle}"]`)).toBeVisible();
	// an email prefix and a leading @
	await search(p, `@${victim.handle}`);
	await expect(p.locator('[data-result]')).toHaveCount(1);
	// one character is too short; nobody; every account of this run, newest first and no more than 20
	await search(p, 'a');
	await expect(p.locator('[data-too-short]')).toBeVisible();
	await search(p, 'zzzz_nobody_here');
	await expect(p.locator('[data-result-count]')).toContainText('Nobody matches');
	await search(p, KEY);
	const shown = await p.locator('[data-result]').evaluateAll((els) => els.map((e) => e.getAttribute('data-result')));
	expect(shown.length).toBeGreaterThanOrEqual(5);
	expect(shown.length).toBeLessThanOrEqual(20);
	const expected = q(`select handle from users where lower(handle) >= '${KEY}' and lower(handle) < '${KEY}z' order by created_at desc, id desc limit 20`).split('\n');
	expect(shown).toEqual(expected);
	// the page is phone-sized
	const audit = await mobileAudit(p);
	expect(audit.scrollW, 'no sideways scroll').toBeLessThanOrEqual(audit.innerW);
	expect(audit.small, 'every control is 44 px').toEqual([]);
	expect(audit.clipped).toEqual([]);
	expect(audit.cut).toEqual([]);
	await p.screenshot({ path: path.join(ROOT, 'tests/results/30-admin-players-search.png') });
});

test('3. opening a player shows the facts and is logged (a hover is not); the page fits a phone', async () => {
	const p = admin.page;
	const before = logRows('player-view', victim.id, admin.id);
	await open(p, `/admin/players?q=${encodeURIComponent(victim.handle)}`);
	const link = p.locator(`[data-result="${victim.handle}"]`);
	await link.hover();
	await p.waitForTimeout(700);
	expect(logRows('player-view', victim.id, admin.id), 'hovering a result does not open it').toBe(before);
	await link.click();
	await expect(p).toHaveURL(new RegExp(`/admin/players/${victim.id}$`));
	await expect(p.locator('[data-handle]')).toHaveText(`@${victim.handle}`);
	expect(logRows('player-view', victim.id, admin.id), 'opened: one row').toBe(before + 1);
	const row = q(`select admin_user_id, target_user_id, note, case_ref, at from mod_actions where action = 'player-view' and target_user_id = ${victim.id} order by id desc limit 1`).split('|');
	expect(row.slice(0, 2)).toEqual([String(admin.id), String(victim.id)]);
	expect(row[2], 'no handle or words in the entry').toBe('');
	expect(Math.abs(Number(row[4]) - Date.now())).toBeLessThan(60_000);
	// the facts
	await expect(p.locator('[data-fact="email"]')).toHaveText(victim.email);
	await expect(p.locator('[data-fact="sign-in"]')).toHaveText('Password');
	await expect(p.locator('[data-fact="verified"]')).toHaveText('no');
	await expect(p.locator('[data-fact="joined"]')).not.toHaveText('–');
	await expect(p.locator('[data-fact="last-seen"]')).not.toHaveText('–');
	await expect(p.locator('[data-fact="age"]')).toContainText(/18|not asked/);
	await expect(p.locator('[data-fact="city"]')).toHaveText('Lagos');
	await expect(p.locator('[data-fact="where"]')).not.toHaveText('');
	await expect(p.locator('[data-fact="job"]')).toContainText('level');
	await expect(p.locator('[data-fact="cash"]')).toHaveText(/^₦[\d,]+$/);
	await expect(p.locator('[data-fact="savings"]')).toHaveText(/^₦[\d,]+$/);
	await expect(p.locator('[data-fact="net-worth"]')).toHaveText(/^₦[\d,]+$/);
	await expect(p.locator('[data-fact="stamps"]')).toHaveText('Lagos');
	await expect(p.locator('[data-fact="shift"]')).toHaveText('none');
	await expect(p.locator('[data-fact="housing"]')).not.toHaveText('');
	await expect(p.locator('[data-no-chat-bans]')).toBeVisible();
	await expect(p.locator('[data-reports]')).toContainText('Chat reports against them: 0');
	// a reload right away is the same look: still one row; the page's own list says who opened it
	await p.reload();
	await expect(p.locator('[data-mounted="true"]')).toBeVisible();
	expect(logRows('player-view', victim.id, admin.id)).toBe(before + 1);
	await expect(p.locator('[data-views]')).toContainText(`@${admin.handle}`);
	// phone-sized, with every action closed and then with one open
	for (const open of [false, true]) {
		if (open) await p.locator('[data-act="cash"] summary').click();
		const audit = await mobileAudit(p);
		expect(audit.scrollW, `no sideways scroll (open ${open})`).toBeLessThanOrEqual(audit.innerW);
		expect(audit.small, `every control is 44 px (open ${open})`).toEqual([]);
		expect(audit.clipped, `nothing is cut (open ${open})`).toEqual([]);
		expect(audit.cut).toEqual([]);
	}
	await p.screenshot({ path: path.join(ROOT, 'tests/results/30-admin-players-player.png'), fullPage: true });
	// a page for nobody
	expect((await admin.api.get(playerPage(99999999), { headers: { accept: 'text/html' } })).status()).toBe(404);
	expect((await admin.api.get('/admin/players/abc', { headers: { accept: 'text/html' } })).status()).toBe(404);
});

test('4. ban: confirm and reason are checked on the server; the player is out and sees the ban page; unban lets them back in', async ({ browser }) => {
	expect((await victim.api.get('/play', { maxRedirects: 0 })).status(), 'logged in before the ban').toBe(200);
	expect(sessionsOf(victim)).toBeGreaterThanOrEqual(1);
	// direct posts: no confirm, no reason, a short reason, an admin target
	let r = await act(admin, victim.id, 'ban', { reason: 'Fraud: chargebacks' });
	expect(r.status).toBe(400);
	expect(r.error).toContain('Confirm first');
	r = await act(admin, victim.id, 'ban', { confirm: 'yes' });
	expect(r.error).toContain('at least 5');
	r = await act(admin, victim.id, 'ban', { confirm: 'yes', reason: 'meh' });
	expect(r.error).toContain('at least 5');
	r = await act(admin, admin2.id, 'ban', { confirm: 'yes', reason: 'Trying an admin account' });
	expect(r.error).toContain('admin account');
	r = await act(admin, admin2.id, 'logout', { confirm: 'yes', reason: 'Trying an admin account' });
	expect(r.error).toContain('admin account');
	expect(q(`select count(*) from game_bans where user_id in (${victim.id}, ${admin2.id})`)).toBe('0');
	expect(logRows('game-ban', victim.id) + logRows('logout-all', admin2.id) + logRows('game-ban', admin2.id), 'a refusal logged no action').toBe(0);
	expect(sessionsOf(victim)).toBeGreaterThanOrEqual(1);

	// through the page: open the action, a reason, the "Yes" button
	const p = admin.page;
	await open(p, playerPage(victim.id));
	await expect(p.locator('[data-act="ban"]')).toBeVisible();
	await p.locator('[data-act="ban"] summary').click();
	await expect(p.locator('[data-confirm="ban"]')).toBeVisible();
	await p.fill('#ban-reason', 'Fraud: three chargebacks, e2e');
	await p.locator('[data-confirm="ban"]').click();
	await expect(p.locator('[data-notice="ok"]')).toContainText(`Banned @${victim.handle}`);
	await expect(p.locator('[data-chip="banned"]')).toBeVisible();
	await expect(p.locator('[data-banned-info]')).toContainText('Fraud: three chargebacks, e2e');
	expect(q(`select reason from game_bans where user_id = ${victim.id}`)).toBe('Fraud: three chargebacks, e2e');
	expect(sessionsOf(victim), 'every session ended').toBe(0);
	expect(lastNote('game-ban', victim.id)).toBe(`not banned -> banned; 1 session and 0 push alerts ended: Fraud: three chargebacks, e2e`);
	expect(logRows('game-ban', victim.id, admin.id)).toBe(1);
	// the log shows on the page
	await expect(p.locator('[data-logged="game-ban"]')).toContainText('Banned from the game');

	// the player is out: the old session is gone, the game sends them to log in
	const out = await victim.api.get('/play', { maxRedirects: 0 });
	expect(out.status()).toBe(303);
	expect(out.headers().location).toContain('/login');
	expect((await victim.api.get('/api/chat/unread')).status(), 'the API no longer knows them').not.toBe(200);
	// a wrong password does not say anything about a ban
	stranger = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	made.push(stranger);
	const wrong = await loginAs(victim, stranger, 'not-the-password-1');
	await expect(wrong).toHaveURL(/\/login/);
	await expect(wrong.locator('body')).not.toContainText('banned');
	// the right one lands on the ban page with the reason and the support address
	const bp = await loginAs(victim, stranger);
	await expect(bp).toHaveURL(/\/banned$/);
	await expect(bp.getByRole('heading', { name: 'This account is banned' })).toBeVisible();
	await expect(bp.locator('[data-ban-reason]')).toContainText('Fraud: three chargebacks, e2e');
	await expect(bp.locator('[data-support]')).toHaveText(SUPPORT);
	await expect(bp.locator('[data-support]')).toHaveAttribute('href', `mailto:${SUPPORT}`);
	await expect(bp.locator('body')).toContainText(`@${victim.handle}`);
	const audit = await mobileAudit(bp);
	expect(audit.scrollW).toBeLessThanOrEqual(audit.innerW);
	expect(audit.small).toEqual([]);
	await bp.screenshot({ path: path.join(ROOT, 'tests/results/30-admin-players-banned.png') });
	expect(sessionsOf(victim), 'the refused login made no session').toBe(0);
	// the game is closed to them: /play from this browser goes to login, not into the game
	const play = await stranger.request.get('/play', { maxRedirects: 0 });
	expect(play.status()).toBe(303);
	expect(play.headers().location).toContain('/login');
	// someone who opens /banned with no login sees the neutral page, no reason
	const blank = await (await browser.newContext({ baseURL: BASE })).newPage();
	await blank.goto('/banned');
	await expect(blank.locator('[data-ban-reason]')).toHaveCount(0);
	await expect(blank.locator('body')).not.toContainText('Fraud');
	await blank.context().close();

	// a second ban is refused; the page now offers Unban
	r = await act(admin, victim.id, 'ban', { confirm: 'yes', reason: 'A second ban for nothing' });
	expect(r.error).toContain('already banned');
	await p.reload();
	await expect(p.locator('[data-mounted="true"]')).toBeVisible();
	await expect(p.locator('[data-act="ban"]')).toHaveCount(0);
	await p.locator('[data-act="unban"] summary').click();
	r = await act(admin, victim.id, 'unban', { reason: 'no confirm here, so it must fail' });
	expect(r.error).toContain('Confirm first');
	await p.fill('#unban-reason', 'Reviewed: refunds were made, e2e');
	await p.locator('[data-confirm="unban"]').click();
	await expect(p.locator('[data-notice="ok"]')).toContainText(`Unbanned @${victim.handle}`);
	expect(q(`select count(*) from game_bans where user_id = ${victim.id}`)).toBe('0');
	expect(lastNote('game-unban', victim.id)).toBe('banned (was: Fraud: three chargebacks, e2e) -> not banned: Reviewed: refunds were made, e2e');
	// back in
	const back = await loginAs(victim, stranger);
	await expect(back).toHaveURL(/\/play/);
	expect(sessionsOf(victim)).toBe(1);
});

test('5. log out everywhere ends every session of the player at once', async ({ browser }) => {
	const second = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	made.push(second);
	const pg = await loginAs(victim, second);
	await expect(pg).toHaveURL(/\/play/);
	expect(sessionsOf(victim)).toBe(2);
	expect((await second.request.get('/play', { maxRedirects: 0 })).status()).toBe(200);
	const p = admin.page;
	await open(p, playerPage(victim.id));
	await p.locator('[data-act="logout"] summary').click();
	await p.fill('#logout-reason', 'Shared laptop left logged in, e2e');
	await p.locator('[data-confirm="logout"]').click();
	await expect(p.locator('[data-notice="ok"]')).toContainText('logged out everywhere (2 sessions ended)');
	expect(sessionsOf(victim)).toBe(0);
	expect(lastNote('logout-all', victim.id)).toBe('2 sessions -> 0; 0 push alerts ended: Shared laptop left logged in, e2e');
	for (const c of [second, stranger]) expect((await c.request.get('/play', { maxRedirects: 0 })).status(), 'out').toBe(303);
	// the server asks for the confirm and a reason, not only the browser
	expect((await act(admin, victim.id, 'logout', { reason: 'no confirm' })).error).toContain('Confirm first');
	expect((await act(admin, victim.id, 'logout', { confirm: 'yes' })).error).toContain('at least 5');
	expect(logRows('logout-all', victim.id)).toBe(1);
});

test('6. send password reset: the link arrives and works, and the per-account limit of the forgot flow holds', async ({ browser }) => {
	const p = admin.page;
	await open(p, playerPage(victim.id));
	await p.locator('[data-act="reset"] summary').click();
	await p.fill('#reset-reason', 'Player wrote to support: locked out, e2e');
	await p.locator('[data-confirm="reset"]').click();
	await expect(p.locator('[data-notice="ok"]')).toContainText(`Reset link sent to ${victim.email}`);
	expect(Number(q(`select count(*) from password_resets where user_id = ${victim.id}`))).toBe(1);
	expect(lastNote('player-reset', victim.id)).toBe("link mailed to the account's address (30 minutes, works once): Player wrote to support: locked out, e2e");
	const fresh = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	made.push(fresh);
	const res = await fresh.request.get(`/api/dev/reset-link?handle=${encodeURIComponent(victim.handle)}`);
	const link = ((await res.json()) as { link: string | null }).link;
	expect(link).toMatch(/\/reset\?token=[A-Za-z0-9_-]{43}$/);
	expect(q('select note from mod_actions where action = \'player-reset\' order by id desc limit 1')).not.toContain(link!.split('=')[1]);
	const rp = await fresh.newPage();
	await rp.goto(link!);
	await rp.fill('input[type=password]', 'admin-sent-new-pass-9');
	await rp.getByRole('button').first().click();
	await rp.waitForURL(/\/play/, { timeout: 20_000 });
	expect(sessionsOf(victim), 'the link logged this browser in and ended the others').toBe(1);
	// the limit: the admin's links count with the player's own (3 an hour); the fourth is refused with no link made
	for (let i = 0; i < 2; i++) expect((await act(admin, victim.id, 'reset', { confirm: 'yes', reason: `Another link ${i}, e2e` })).ok).toContain('Reset link sent');
	const held = await act(admin, victim.id, 'reset', { confirm: 'yes', reason: 'The fourth link, e2e' });
	expect(held.status).toBe(400);
	expect(held.error).toContain('3 an hour, 6 a day');
	expect(lastNote('player-reset', victim.id)).toContain('not sent: this account');
	expect((await act(admin, victim.id, 'reset', { reason: 'no confirm' })).error).toContain('Confirm first');
	// an admin account may still be sent one
	expect((await act(admin, admin2.id, 'reset', { confirm: 'yes', reason: 'Owner asked for a link, e2e' })).ok).toContain('Reset link sent');
});

test('7. fix cash: within the limits, over them, past the day, below zero, with no sign', async () => {
	const p = admin.page;
	calm(cashy, 100_000);
	const c0 = cashOf(cashy);
	await open(p, playerPage(cashy.id));
	await expect(p.locator('[data-fact="cash"]')).toHaveText('₦100,000');
	await p.locator('[data-act="cash"] summary').click();
	await p.fill('#cash-amount', '+5,000');
	await p.fill('#cash-reason', 'Refund for the shift that did not pay, e2e');
	await p.locator('[data-confirm="cash"]').click();
	await expect(p.locator('[data-notice="ok"]')).toContainText('₦100,000 -> ₦105,000');
	await expect(p.locator('[data-fact="cash"]')).toHaveText('₦105,000');
	expect(cashOf(cashy) - c0).toBe(500_000);
	expect(q(`select text from feed where player_id = ${cashy.playerId} and text like 'Adjusted by Japa support:%' order by id desc limit 1`)).toBe('Adjusted by Japa support: Refund for the shift that did not pay, e2e');
	expect(lastNote('cash-fix', cashy.id)).toBe('cash ₦100,000 -> ₦105,000 (+₦5,000): Refund for the shift that did not pay, e2e');
	expect(q(`select case_ref from mod_actions where action = 'cash-fix' and target_user_id = ${cashy.id} order by id desc limit 1`)).toBe('cash:+500000');
	// taking away
	const take = await act(admin, cashy.id, 'cash', { amount: '-2500', cur: 'NGN', confirm: 'yes', reason: 'Charged twice at the market, e2e' });
	expect(take.ok).toContain('₦105,000 -> ₦102,500');
	expect(cashOf(cashy)).toBe(10_250_000);
	// no sign, no confirm, no reason, the wrong currency, zero
	expect((await act(admin, cashy.id, 'cash', { amount: '5000', cur: 'NGN', confirm: 'yes', reason: 'No sign on this one' })).error).toContain('with a sign');
	expect((await act(admin, cashy.id, 'cash', { amount: '+5000', cur: 'NGN', reason: 'No confirm on this one' })).error).toContain('Confirm first');
	expect((await act(admin, cashy.id, 'cash', { amount: '+5000', cur: 'NGN', confirm: 'yes' })).error).toContain('at least 5');
	expect((await act(admin, cashy.id, 'cash', { amount: '+5000', cur: 'GBP', confirm: 'yes', reason: 'Wrong currency shown' })).error).toContain('money is in NGN now');
	expect((await act(admin, cashy.id, 'cash', { amount: '+0', cur: 'NGN', confirm: 'yes', reason: 'Zero is not a fix' })).error).toContain('zero');
	expect((await act(admin, cashy.id, 'cash', { amount: '+10.5', cur: 'NGN', confirm: 'yes', reason: 'No kobo in naira' })).error).toContain('whole number');
	expect(cashOf(cashy)).toBe(10_250_000);
	// over one action's 500,000 naira
	for (const amount of ['+500001', '-500001', '+9999999']) {
		const r = await act(admin, cashy.id, 'cash', { amount, cur: 'NGN', confirm: 'yes', reason: 'Over the limit for one fix' });
		expect(r.status).toBe(400);
		expect(r.error, amount).toContain('at most ₦500,000');
	}
	expect(cashOf(cashy)).toBe(10_250_000);
	// the day's 2,000,000: 5,000 + 2,500 are used; 3 x 499,999 = 1,499,997 more reaches 1,507,497, then 492,503 fits and 1 more does not
	for (let i = 0; i < 3; i++) expect((await act(admin, cashy.id, 'cash', { amount: '+499999', cur: 'NGN', confirm: 'yes', reason: `Compensation round ${i + 1}, e2e` })).ok).toContain('->');
	const last = await act(admin, cashy.id, 'cash', { amount: '+492503', cur: 'NGN', confirm: 'yes', reason: 'The last of the day, e2e' });
	expect(last.ok, last.error).toContain('->');
	const over = await act(admin, cashy.id, 'cash', { amount: '+1', cur: 'NGN', confirm: 'yes', reason: 'One naira too many, e2e' });
	expect(over.status).toBe(400);
	expect(unescapeHtml(over.error)).toMatch(/Limit for this player: ₦2,000,000 of fixes in 24 hours, plus and minus together\. ₦2,000,000 is used, so at most ₦0 more\./);
	expect(unescapeHtml((await act(admin, cashy.id, 'cash', { amount: '-1', cur: 'NGN', confirm: 'yes', reason: 'Taking counts too, e2e' })).error)).toContain('Limit for this player');
	await p.reload();
	await expect(p.locator('[data-mounted="true"]')).toBeVisible();
	await expect(p.locator('[data-act="cash"]')).toContainText('2,000,000 used');
	// and below zero, once the day's window has moved (the log rows are the only record of the day)
	q(`update mod_actions set at = at - ${DAY + 60_000} where action = 'cash-fix' and target_user_id = ${cashy.id}`);
	calm(cashy, 3000);
	const neg = await act(admin, cashy.id, 'cash', { amount: '-3001', cur: 'NGN', confirm: 'yes', reason: 'More than they have, e2e' });
	expect(neg.error).toContain('never goes below zero');
	expect(cashOf(cashy)).toBe(300_000);
	expect((await act(admin, cashy.id, 'cash', { amount: '-3000', cur: 'NGN', confirm: 'yes', reason: 'Exactly what they have, e2e' })).ok).toContain('-> ₦0');
	expect(cashOf(cashy)).toBe(0);
	// an admin cannot fix their own, and the page offers the fix on an admin player (not on themselves)
	expect((await act(admin, admin.id, 'cash', { amount: '+1000', cur: 'NGN', confirm: 'yes', reason: 'My own account' })).error).toContain('Not on your own');
});

test('8. erase: the account, its sessions and what it sent are gone; the log keeps a hash; an admin cannot be erased', async ({ browser }) => {
	const p = admin.page;
	// the account has a session, a push alert, a chat ban, and has sent the victim a DM (a request on their side)
	const dm = `dm:${Math.min(eraser.playerId, victim.playerId)}:${Math.max(eraser.playerId, victim.playerId)}`;
	const said = await eraser.api.post('/api/chat/say', { data: { c: dm, body: 'a secret hello from the eraser' }, headers: { origin: BASE } });
	expect(said.status(), await said.text()).toBe(200);
	q(`insert into push_subs (user_id, endpoint, p256dh, auth, created_at, session_id) values (${eraser.id}, 'https://push.test/${eraser.handle}', 'p', 'a', ${Date.now()}, 'x')`);
	q(`insert into chat_bans (user_id, scope, until, reason, by_user_id, at) values (${eraser.id}, 'chat', NULL, 'spam', ${admin.id}, ${Date.now()})`);
	expect(sessionsOf(eraser)).toBe(1);
	// the victim logs in again: the request is on their side, then it is not
	const vctx = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	made.push(vctx);
	{
		const vp = await vctx.newPage();
		await vp.goto('/login');
		await vp.fill('#who', victim.handle);
		await vp.fill('#password', 'admin-sent-new-pass-9');
		await vp.getByRole('button', { name: 'Log in' }).click();
		await vp.waitForURL(/\/play/, { timeout: 20_000 });
		const unread = async () => ((await (await vctx.request.get('/api/chat/unread')).json()) as { dm: number; requests: number });
		expect((await unread()).requests, 'a request is waiting for the victim').toBe(1);

		await open(p, playerPage(eraser.id));
		// a line in the victim's feed that names the eraser, and one that names somebody else with the same start
		q(`insert into feed (player_id, at, kind, text) values (${victim.playerId}, ${Date.now()}, 'info', '🚪 @${eraser.handle} knocked on your door')`);
		q(`insert into feed (player_id, at, kind, text) values (${victim.playerId}, ${Date.now()}, 'info', '🚪 @${eraser.handle}_x knocked on your door')`);
		// refused: no confirm, the handle wrong, no reason; nothing changes
		expect((await act(admin, eraser.id, 'erase', { typed: eraser.handle, reason: 'Data request received, e2e' })).error).toContain('Confirm first');
		expect((await act(admin, eraser.id, 'erase', { typed: eraser.handle.slice(0, -1), reason: 'Data request received, e2e', confirm: 'yes' })).error).toContain('handle exactly');
		expect((await act(admin, eraser.id, 'erase', { typed: eraser.handle, confirm: 'yes' })).error).toContain('at least 5');
		expect(q(`select count(*) from users where id = ${eraser.id}`)).toBe('1');
		// through the page: the handle typed in capitals with an @, a reason that names the person (it is taken out of the log)
		const aboutThem = Number(q(`select count(*) from mod_actions where target_user_id = ${eraser.id}`));
		await p.locator('[data-act="erase"] summary').click();
		await p.fill('#erase-typed', `@${eraser.handle.toUpperCase()}`);
		await p.fill('#erase-reason', `Data request from ${eraser.handle} at ${eraser.email}, ticket 90`);
		await p.locator('[data-confirm="erase"]').click();
		await expect(p).toHaveURL(/\/admin\/players\?erased=[0-9a-f]{8}$/);
		await expect(p.locator('[data-notice="ok"]')).toContainText('The account was erased');
		// gone
		expect(q(`select count(*) from users where id = ${eraser.id}`)).toBe('0');
		expect(q(`select count(*) from players where user_id = ${eraser.id}`)).toBe('0');
		expect(sessionsOf(eraser)).toBe(0);
		expect(q(`select count(*) from push_subs where user_id = ${eraser.id}`)).toBe('0');
		expect(q(`select count(*) from chat_bans where user_id = ${eraser.id}`)).toBe('0');
		expect(q(`select count(*) from feed where player_id = ${eraser.playerId}`)).toBe('0');
		expect(q(`select count(*) from messages where user_id = ${eraser.id}`)).toBe('0');
		// the DM it sent reads 'deleted', with no author; the other side has no request badge left
		expect(q(`select user_id || '|' || handle || '|' || body from messages where channel = '${dm}'`)).toBe('0|deleted|deleted');
		expect(await unread()).toMatchObject({ dm: 0, requests: 0 });
		// the old browser is out, and nobody can log in as them
		expect((await eraser.api.get('/play', { maxRedirects: 0 })).status()).toBe(303);
		const lp = await loginAs(eraser, eraser.ctx);
		await expect(lp).toHaveURL(/\/login/);
		await expect(lp.locator('body')).toContainText('Wrong handle');
		// the page of the erased account is gone, search does not find it
		expect((await admin.api.get(playerPage(eraser.id), { headers: { accept: 'text/html' } })).status()).toBe(404);
		await open(p, `/admin/players?q=${encodeURIComponent(eraser.handle)}`);
		await expect(p.locator('[data-result-count]')).toContainText('Nobody matches');
		// the log: one erase entry, a hash of the handle, and the handle and the address nowhere in it
		const hash = (await import('node:crypto')).createHash('sha256').update(eraser.handle.toLowerCase()).digest('hex').slice(0, 32);
		const e = q(`select admin_user_id || '|' || case_ref || '|' || note from mod_actions where action = 'account-erase' and target_user_id = ${eraser.id}`);
		// every older row about them is removed (and the place-chat erase wrote one more on the way): the note counts them
		const gone = aboutThem + 1;
		expect(e.startsWith(`${admin.id}|sha256:${hash}|erased: 1 session, 1 push alert, the save, 0 chat lines, 1 DM shown as deleted, 0 place-chat messages, ${gone} older log row${gone === 1 ? '' : 's'} removed: Data request from [erased] at [erased], ticket 90`), e).toBe(true);
		expect(q(`select count(*) from mod_actions where target_user_id = ${eraser.id}`), 'only the erase entry is left about them').toBe('1');
		// the feed lines that name them read @deleted; a longer handle that starts the same way is untouched
		expect(q(`select text from feed where player_id = ${victim.playerId} and text like '%knocked on your door' order by id`)).toBe(`🚪 @deleted knocked on your door\n🚪 @${eraser.handle}_x knocked on your door`);
		for (const needle of [eraser.handle.toLowerCase(), eraser.email.toLowerCase()]) {
			expect(q(`select count(*) from mod_actions where instr(lower(coalesce(note, '')), '${needle}') > 0 or instr(lower(coalesce(case_ref, '')), '${needle}') > 0`), `the log has no ${needle}`).toBe('0');
		}
		expect(Number(q(`select count(*) from mod_actions where action = 'account-erase'`))).toBeGreaterThanOrEqual(1);
		// the recent list on the page says an erased account
		await expect(p.locator('[data-action="account-erase"]').first()).toContainText('an erased account');
	}

	// an admin cannot be erased, banned or logged out; the page has no such buttons; a password reset is the one thing open
	await open(p, playerPage(admin2.id));
	await expect(p.locator('[data-chip="admin"]')).toBeVisible();
	for (const a of ['ban', 'unban', 'logout', 'erase', 'cash']) await expect(p.locator(`[data-act="${a}"]`)).toHaveCount(0);
	await expect(p.locator('[data-act="reset"]')).toHaveCount(1);
	for (const [action, extra] of [['erase', { typed: admin2.handle }], ['ban', {}], ['logout', {}], ['cash', { amount: '+1000', cur: 'NGN' }]] as const) {
		const r = await act(admin, admin2.id, action, { confirm: 'yes', reason: 'Trying it on an admin, e2e', ...extra });
		expect(r.status, action).toBe(400);
		expect(r.error, action).toContain('admin account');
	}
	expect(q(`select count(*) from users where id = ${admin2.id}`)).toBe('1');
	expect(q(`select count(*) from game_bans where user_id = ${admin2.id}`)).toBe('0');
	expect(sessionsOf(admin2)).toBeGreaterThanOrEqual(1);
	// there is no way to make an admin from here
	await expect(p.getByText(/make admin|make .* an admin|promote/i)).toHaveCount(0);
});

test('9. a banned person who signs up again on the same address, or its +tag spelling, is banned too and lands on /banned', async ({ browser }) => {
	const evader = await newUser(browser);
	expect((await act(admin, evader.id, 'ban', { reason: 'Chargeback fraud, e2e', confirm: 'yes' })).ok).toContain('Banned');
	const again = async (email: string) => {
		const ctx = await browser.newContext({ baseURL: BASE });
		made.push(ctx);
		const handle = uniqueHandle(KEY);
		const form = new URLSearchParams({ handle, email, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
		form.append('trait', 'hustler');
		form.append('trait', 'bookworm');
		for (let i = 0; i < 8; i++) {
			const r = await ctx.request.post('/signup', { data: form.toString(), headers: FORM });
			const j = (await r.json().catch(() => null)) as { type?: string; status?: number; location?: string } | null;
			if (j?.status === 429) {
				await sleep(11_000);
				continue;
			}
			return { handle, j, ctx, id: Number(q(`select id from users where handle = '${handle}'`) || 0) };
		}
		throw new Error('signup stayed rate-limited');
	};
	for (const email of [evader.email, evader.email.replace('@', '+again@')]) {
		const a = await again(email);
		expect(a.j?.location, `signing up again with ${email}`).toBe('/banned');
		expect(a.id, 'the new life was made (signup never says an inbox is taken) and is banned').toBeGreaterThan(0);
		expect(q(`select reason from game_bans where user_id = ${a.id}`)).toBe('This email address belongs to a banned account.');
		expect(q(`select count(*) from sessions where user_id = ${a.id}`), 'and has no session').toBe('0');
		expect(logRows('game-ban', a.id, 0), 'logged as the system').toBe(1);
		expect(((await a.ctx.request.get('/play', { maxRedirects: 0 })).status()), 'it cannot play').toBe(303);
	}
	// somebody who is not on a banned inbox signs up as before
	const fresh = await again(`${uniqueHandle(KEY)}@example.test`);
	expect(fresh.j?.location).toBe('/play?welcome=1');
	expect(q(`select count(*) from game_bans where user_id = ${fresh.id}`)).toBe('0');
});
