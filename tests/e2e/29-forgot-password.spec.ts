import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { PASSWORD, ROOT, uniqueHandle } from './helpers';

/**
 * "Forgot password?" (owner request, 14 Oct), at 412 x 915 where it is a page: /login has the link; /forgot takes a handle or an
 * email and ALWAYS says the same sentence (never whether an account exists, and not much faster for a name nobody has);
 * the mail's link (read here from the dev-only /api/dev/reset-link, which 404s in production; the mail itself goes to the
 * server log) opens /reset, which only looks until the form is sent; the form sets a new password with signup's rules, logs
 * this browser in, ends EVERY other session and the account's push alerts, marks the email verified and writes 'password-reset'
 * to mod_actions; a link works once, a newer one replaces the older, 30 minutes is the limit; a typo does not burn it; an
 * account that cannot be mailed (a life born on someone else's inbox) is answered the same with no link; a Google-only account
 * (no password) gets the link and can set one.
 * The shared dev server runs RATE_LIMIT=off, so the per-address, per-network and site buckets are proven by
 * scripts/reset-rules.ts (RATE_LIMIT on); the per-account cap lives in SQLite and works here (test 7).
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE };
const HTML_FORM = { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html', origin: BASE };
const SENT = 'If that account exists, a link is on its way. Check Inbox and Spam.';
const NEW_PASSWORD = 'brand-new-pass-77';
/** never set on any account */
const OTHER_PASSWORD = `${NEW_PASSWORD}-other`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface U {
	handle: string;
	email: string;
	id: number;
	ctx: BrowserContext;
}
const made: BrowserContext[] = [];

/** a life by form POST; the context keeps its session */
async function newUser(browser: Browser, prefix: string, email?: string): Promise<U> {
	const handle = uniqueHandle(prefix);
	const addr = email ?? `${handle}@example.test`;
	const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	made.push(ctx);
	const form = new URLSearchParams({ handle, email: addr, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await ctx.request.post('/signup', { data: form.toString(), headers: FORM });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') return { handle, email: addr, id: Number(q(`select id from users where handle = '${handle}'`)), ctx };
		if (j?.status === 429) {
			await sleep(11_000);
			continue;
		}
		throw new Error(`signup failed for @${handle}: ${JSON.stringify(j).slice(0, 200)}`);
	}
	throw new Error(`signup for @${handle} stayed rate-limited`);
}
const anon = async (browser: Browser) => {
	const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	made.push(ctx);
	return ctx;
};
/** asks /forgot like a browser form post (no JavaScript) and returns the sentence the page shows, and how long it took */
async function ask(ctx: BrowserContext, who: string) {
	const t0 = Date.now();
	const r = await ctx.request.post('/forgot', { data: new URLSearchParams({ who }).toString(), headers: HTML_FORM });
	const ms = Date.now() - t0;
	const body = await r.text();
	const sentence = /data-forgot-sent[^>]*>([^<]+)</.exec(body)?.[1]?.trim() ?? '';
	return { status: r.status(), sentence, ms, body };
}
/** the newest link made for this handle (dev only), or null */
async function linkOf(ctx: BrowserContext, handle: string): Promise<string | null> {
	const r = await ctx.request.get(`/api/dev/reset-link?handle=${encodeURIComponent(handle)}`);
	expect(r.status()).toBe(200);
	return ((await r.json()) as { link: string | null }).link;
}
const tokenOf = (link: string) => new URL(link).searchParams.get('token')!;
const loginStatus = async (ctx: BrowserContext, who: string, password: string) => {
	const r = await ctx.request.post('/login', { data: new URLSearchParams({ who, password }).toString(), headers: HTML_FORM, maxRedirects: 0 });
	return r.status();
};
/** is this session still logged in? (/play sends a logged-out visitor to /login) */
const alive = async (ctx: BrowserContext) => {
	const r = await ctx.request.get('/play', { maxRedirects: 0, headers: { accept: 'text/html' } });
	return r.status() === 200;
};
const log = (id: number, action: string) => q(`select count(*) from mod_actions where target_user_id = ${id} and action = '${action}'`);

test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
	for (const c of made) await c.close().catch(() => {});
});

test('1. /login has a Forgot password? link; /forgot is a phone-sized page with one field, and logged-in players go to Me', async ({ browser }) => {
	const ctx = await anon(browser);
	const page = await ctx.newPage();
	await page.goto('/login');
	const link = page.locator('[data-forgot-link]');
	await expect(link).toBeVisible();
	await expect(link).toHaveText('Forgot password?');
	await link.click();
	await expect(page).toHaveURL(/\/forgot$/);
	await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible();
	await expect(page.locator('#who')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Send me a link' })).toBeVisible();
	const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
	expect(overflow, 'no sideways scroll at 412 px').toBeLessThanOrEqual(0);
	const noindex = await page.locator('meta[name="robots"]').getAttribute('content');
	expect(noindex).toBe('noindex');
	// a logged-in player has the password form on Me
	const u = await newUser(browser, 'fpa');
	const r = await u.ctx.request.get('/forgot', { maxRedirects: 0, headers: { accept: 'text/html' } });
	expect(r.status()).toBe(303);
	expect(r.headers().location).toBe('/play/me');
});

test('2. the answer is the same sentence for a handle, an email and a name nobody has, and takes about as long', async ({ browser }) => {
	const u = await newUser(browser, 'fpb');
	const ctx = await anon(browser);
	const byHandle = await ask(ctx, u.handle);
	const byEmail = await ask(ctx, u.email.toUpperCase());
	const nobody = await ask(ctx, `nobody_${uniqueHandle('x')}`);
	const nobodyMail = await ask(ctx, `nobody-${Date.now()}@example.test`);
	const huge = await ask(ctx, `${'a'.repeat(400)}@example.test`);
	for (const a of [byHandle, byEmail, nobody, nobodyMail, huge]) {
		expect(a.status).toBe(200);
		expect(a.sentence).toBe(SENT);
	}
	// every answer is held to 400 ms, so a name nobody has is not faster
	for (const a of [byHandle, byEmail, nobody, nobodyMail]) expect(a.ms, 'held to the floor').toBeGreaterThanOrEqual(350);
	expect(Math.abs(byHandle.ms - nobody.ms), 'a name nobody has takes as long').toBeLessThan(300);
	// only the real account got a link
	expect(await linkOf(ctx, u.handle)).toMatch(/\/reset\?token=[A-Za-z0-9_-]{43}$/);
	expect(await linkOf(ctx, 'nobody_here_at_all')).toBeNull();
	// the page itself, through the form: the same sentence appears under the field
	const page = await ctx.newPage();
	await page.goto('/forgot');
	await page.fill('#who', 'nobody_at_all_ever');
	await page.getByRole('button', { name: 'Send me a link' }).click();
	await expect(page.locator('[data-forgot-sent]')).toHaveText(SENT);
	await expect(page.locator('#who')).toHaveValue('nobody_at_all_ever');
	// nothing typed means "type something", not a verdict on any account
	await page.fill('#who', '   ');
	await page.getByRole('button', { name: 'Send me a link' }).click();
	await expect(page.locator('#forgot-error')).toContainText('Type your handle');
});

test('3. request, open the link, set a new password: this browser is logged in, every old session is dead, the old password is refused, the email is verified, alerts end, and it is logged', async ({ browser }) => {
	test.setTimeout(120_000);
	const u = await newUser(browser, 'fpc');
	// a second device, a push alert on the first, and an unverified email
	const other = await anon(browser);
	expect(await loginStatus(other, u.handle, PASSWORD)).toBe(303);
	const sub = await u.ctx.request.post('/api/push/subscribe', { data: { endpoint: `https://fcm.googleapis.com/fcm/send/e2e-reset-${Date.now().toString(36)}`, keys: { p256dh: `BPk${'q'.repeat(84)}`, auth: 'abcdefghijklmnopqrstuv' } } });
	expect(sub.status()).toBe(200);
	expect(Number(q(`select count(*) from push_subs where user_id = ${u.id}`))).toBe(1);
	expect(q(`select verified from users where id = ${u.id}`)).toBe('0');
	expect(await alive(u.ctx)).toBe(true);
	expect(await alive(other)).toBe(true);

	const phone = await anon(browser);
	expect((await ask(phone, u.handle)).sentence).toBe(SENT);
	const link = (await linkOf(phone, u.handle))!;
	expect(link).toContain('/reset?token=');
	// the stored value is the hash of the token, never the token
	expect(q(`select count(*) from password_resets where token_hash = '${tokenOf(link)}'`)).toBe('0');

	const page = await phone.newPage();
	await page.goto(link);
	await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
	await expect(page.locator('main, .wrap').first()).toContainText(`@${u.handle}`);
	expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
	// looking at it spent nothing: a second look still shows the form
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
	await page.fill('#password', NEW_PASSWORD);
	await page.getByRole('button', { name: 'Set new password' }).click();
	await page.waitForURL(/\/play(\?|$)/, { timeout: 30_000 });
	expect(await alive(phone), 'this browser is logged in').toBe(true);

	expect(await alive(u.ctx), 'the first device is logged out').toBe(false);
	expect(await alive(other), 'the second device is logged out').toBe(false);
	expect(await loginStatus(other, u.handle, PASSWORD), 'the old password is refused').toBe(400);
	expect(await loginStatus(other, u.handle, NEW_PASSWORD), 'the new one works').toBe(303);
	expect(Number(q(`select count(*) from push_subs where user_id = ${u.id}`)), 'push alerts ended').toBe(0);
	expect(q(`select verified from users where id = ${u.id}`), 'the link proved the inbox').toBe('1');
	expect(q(`select count(*) from password_resets where user_id = ${u.id}`)).toBe('0');
	expect(Number(log(u.id, 'password-reset'))).toBe(1);
	const note = q(`select note from mod_actions where target_user_id = ${u.id} and action = 'password-reset'`);
	expect(note).not.toContain(NEW_PASSWORD);
	expect(note).not.toContain(tokenOf(link));
});

test('4. a link works once: looking does not spend it, the form does, a second use and an older link are refused', async ({ browser }) => {
	test.setTimeout(120_000);
	const u = await newUser(browser, 'fpd');
	const ctx = await anon(browser);
	await ask(ctx, u.handle);
	const first = (await linkOf(ctx, u.handle))!;
	for (let i = 0; i < 2; i++) {
		const r = await ctx.request.get(first, { headers: { accept: 'text/html' } });
		expect(await r.text(), 'GET only looks').toContain('Choose a new password');
	}
	await ask(ctx, u.handle);
	const second = (await linkOf(ctx, u.handle))!;
	expect(second).not.toBe(first);
	const old = await ctx.request.get(first, { headers: { accept: 'text/html' } });
	expect(await old.text(), 'a newer ask replaces the older link').toContain('That link is dead');
	// the dead page offers a new one
	const page = await ctx.newPage();
	await page.goto(first);
	await expect(page.locator('[data-reset-dead]')).toHaveAttribute('href', '/forgot');
	// the older link cannot be used even by a direct POST
	const direct = await ctx.request.post('/reset', { data: new URLSearchParams({ token: tokenOf(first), password: NEW_PASSWORD }).toString(), headers: FORM });
	expect(((await direct.json()) as { status?: number; type?: string }).type).toBe('failure');
	expect(await loginStatus(ctx, u.handle, PASSWORD), 'nothing changed').toBe(303);
	// the newer one works once
	const ctx2 = await anon(browser);
	const ok = await ctx2.request.post('/reset', { data: new URLSearchParams({ token: tokenOf(second), password: NEW_PASSWORD }).toString(), headers: FORM });
	expect(((await ok.json()) as { type?: string }).type).toBe('redirect');
	const again = await ctx2.request.post('/reset', { data: new URLSearchParams({ token: tokenOf(second), password: OTHER_PASSWORD }).toString(), headers: FORM });
	expect(((await again.json()) as { type?: string }).type, 'a spent link is refused').toBe('failure');
	expect(await loginStatus(await anon(browser), u.handle, NEW_PASSWORD)).toBe(303);
	expect(await loginStatus(await anon(browser), u.handle, OTHER_PASSWORD)).toBe(400);
});

test('5. an expired link (30 minutes) is refused, by the page and by a direct POST, and changes nothing', async ({ browser }) => {
	const u = await newUser(browser, 'fpe');
	const ctx = await anon(browser);
	await ask(ctx, u.handle);
	const link = (await linkOf(ctx, u.handle))!;
	const expires = Number(q(`select expires_at - created_at from password_resets where user_id = ${u.id}`));
	expect(expires, 'a link lasts exactly 30 minutes').toBe(30 * 60_000);
	q(`update password_resets set expires_at = ${Date.now() - 1000} where user_id = ${u.id}`);
	const r = await ctx.request.get(link, { headers: { accept: 'text/html' } });
	expect(await r.text()).toContain('That link is dead');
	const p = await ctx.request.post('/reset', { data: new URLSearchParams({ token: tokenOf(link), password: NEW_PASSWORD }).toString(), headers: FORM });
	expect(((await p.json()) as { type?: string }).type).toBe('failure');
	expect(await loginStatus(ctx, u.handle, PASSWORD), 'the old password still works').toBe(303);
	expect(await alive(u.ctx), 'no session was ended').toBe(true);
	expect(Number(log(u.id, 'password-reset'))).toBe(0);
});

test('6. a password that is too short is refused with a message, and the link is still good', async ({ browser }) => {
	const u = await newUser(browser, 'fpf');
	const ctx = await anon(browser);
	await ask(ctx, u.handle);
	const link = (await linkOf(ctx, u.handle))!;
	const page = await ctx.newPage();
	await page.goto(link);
	await page.fill('#password', 'short');
	// the browser's own minlength check would stop it first: switch that off to hear the server's answer
	await page.evaluate(() => document.querySelector('form')?.setAttribute('novalidate', ''));
	await page.getByRole('button', { name: 'Set new password' }).click();
	await expect(page.locator('#reset-error')).toContainText('at least 8 characters');
	await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
	await page.fill('#password', 'long-enough-pass-1');
	await page.getByRole('button', { name: 'Set new password' }).click();
	await page.waitForURL(/\/play(\?|$)/, { timeout: 30_000 });
	expect(await loginStatus(await anon(browser), u.handle, 'long-enough-pass-1')).toBe(303);
});

test('7. an account is sent at most 3 links an hour (the 4th ask is answered the same and makes no new link); a held ask changes nothing', async ({ browser }) => {
	const u = await newUser(browser, 'fpg');
	const ctx = await anon(browser);
	const links: string[] = [];
	for (let i = 0; i < 4; i++) {
		const a = await ask(ctx, u.handle);
		expect(a.sentence).toBe(SENT);
		links.push((await linkOf(ctx, u.handle))!);
	}
	expect(new Set(links.slice(0, 3)).size, 'three different links').toBe(3);
	expect(links[3], 'the fourth ask made nothing new').toBe(links[2]);
	expect(Number(q(`select count(*) from password_resets where user_id = ${u.id}`))).toBe(1);
	// and the last good link still works
	const r = await ctx.request.get(links[3], { headers: { accept: 'text/html' } });
	expect(await r.text()).toContain('Choose a new password');
});

test('8. a Google-only account (no password) gets the same link and can set a password; a Gmail-style spelling of the email finds its account', async ({ browser }) => {
	const base = `fph${Date.now().toString(36).slice(-5)}`;
	const u = await newUser(browser, 'fph', `${base}.x@gmail.example`);
	q(`update users set password_hash = '' where id = ${u.id}`);
	const ctx = await anon(browser);
	// dots and +tags are the same inbox
	const a = await ask(ctx, `${base}x+japa@GoogleMail.example`);
	expect(a.sentence).toBe(SENT);
	const link = await linkOf(ctx, u.handle);
	expect(link, 'a Google-only account gets a link').toContain('/reset?token=');
	const page = await ctx.newPage();
	await page.goto(link!);
	await page.fill('#password', NEW_PASSWORD);
	await page.getByRole('button', { name: 'Set new password' }).click();
	await page.waitForURL(/\/play(\?|$)/, { timeout: 30_000 });
	expect(q(`select substr(password_hash, 1, 9) from users where id = ${u.id}`)).toBe('$argon2id');
	expect(await loginStatus(await anon(browser), u.handle, NEW_PASSWORD)).toBe(303);
});

test('9. a life born on someone else\'s inbox cannot be mailed: asking for it is answered the same and makes no link, and the inbox\'s owner gets their own account\'s link', async ({ browser }) => {
	const owner = await newUser(browser, 'fpi');
	// a second life with the owner's email: born, logged in, but with a placeholder address it can never verify
	const second = await newUser(browser, 'fpj', owner.email);
	expect(q(`select email from users where id = ${second.id}`)).toMatch(/@claim$/);
	const ctx = await anon(browser);
	const byHandle = await ask(ctx, second.handle);
	expect(byHandle.sentence).toBe(SENT);
	expect(await linkOf(ctx, second.handle), 'no link for the life that has no address').toBeNull();
	const byEmail = await ask(ctx, owner.email);
	expect(byEmail.sentence).toBe(SENT);
	expect(await linkOf(ctx, owner.handle), 'the owner gets a link for their account').toContain('/reset?token=');
	expect(await linkOf(ctx, second.handle), 'and still none for the other life').toBeNull();
	expect(Number(q(`select count(*) from password_resets where user_id = ${second.id}`))).toBe(0);
});
