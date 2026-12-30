import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { PASSWORD, ROOT, uniqueHandle } from './helpers';

/**
 * "Continue with Google" (owner request, 14 Oct), at 412 x 915, against a fake provider that runs in this process on a
 * local port: the dev server is pointed at it through POST /api/dev/google-fake (a dev-only hook; in production the real
 * URLs are the only ones, and with no GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET the button is hidden and the routes are 404).
 * The fake signs id tokens with its own RSA key (served as its JWKS), keeps the PKCE challenge of each authorization and
 * checks the code verifier at its token endpoint, so the whole code flow is the real one: authorize URL, state cookie,
 * code exchange, id token verification, then the accounts: a new Google user, an existing verified account (linked), an
 * existing unverified one (taken over: password cleared, sessions ended), a bad state, an unverified Google email, a bad
 * signature, an admin's fresh Google sign-in instead of a password.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CLIENT = 'fake-client.apps.googleusercontent.com';
const SECRET = 'fake-secret';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ the fake provider
interface Identity {
	sub: string;
	email: string;
	name: string;
	email_verified?: boolean;
	/** seconds ago the person last signed in to Google, when max_age=0 is not honoured */
	staleAuth?: boolean;
}
interface Auth {
	nonce: string;
	challenge: string;
	identity: Identity;
	maxAge: string | null;
	prompt: string | null;
}
const kp = generateKeyPairSync('rsa', { modulusLength: 2048 });
const bad = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...(kp.publicKey.export({ format: 'jwk' }) as JsonWebKey), kid: 'fake1', alg: 'RS256', use: 'sig' };
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
let server: Server;
let fakeBase = '';
/** the identity the next authorization returns, and what to break */
let next: { identity: Identity; badState?: boolean; badSig?: boolean; badClient?: boolean } = { identity: { sub: 's0', email: 'x@gmail.example', name: 'X' } };
const codes = new Map<string, Auth>();
const seen: { auth: URLSearchParams[]; token: URLSearchParams[] } = { auth: [], token: [] };

function startFake(): Promise<void> {
	return new Promise((resolve) => {
		server = createServer((req, res) => {
			const u = new URL(req.url ?? '/', 'http://fake');
			if (u.pathname === '/certs') {
				res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'public, max-age=60' });
				res.end(JSON.stringify({ keys: [jwk] }));
			} else if (u.pathname === '/auth') {
				seen.auth.push(u.searchParams);
				const code = randomBytes(12).toString('hex');
				codes.set(code, { nonce: u.searchParams.get('nonce') ?? '', challenge: u.searchParams.get('code_challenge') ?? '', identity: next.identity, maxAge: u.searchParams.get('max_age'), prompt: u.searchParams.get('prompt') });
				const back = new URL(u.searchParams.get('redirect_uri') ?? '');
				back.searchParams.set('code', code);
				back.searchParams.set('state', next.badState ? 'not-the-state' : (u.searchParams.get('state') ?? ''));
				res.writeHead(302, { location: back.toString() });
				res.end();
			} else if (u.pathname === '/token' && req.method === 'POST') {
				let body = '';
				req.on('data', (c) => (body += c));
				req.on('end', () => {
					const f = new URLSearchParams(body);
					seen.token.push(f);
					const a = codes.get(f.get('code') ?? '');
					codes.delete(f.get('code') ?? '');
					const fail = (error: string) => {
						res.writeHead(400, { 'content-type': 'application/json' });
						res.end(JSON.stringify({ error }));
					};
					if (!a || f.get('client_id') !== CLIENT || f.get('client_secret') !== SECRET || f.get('grant_type') !== 'authorization_code') return fail('invalid_client');
					if (createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') !== a.challenge) return fail('invalid_grant');
					const now = Math.floor(Date.now() / 1000);
					const claims = {
						iss: 'https://accounts.google.com',
						aud: next.badClient ? 'someone-else' : CLIENT,
						sub: a.identity.sub,
						email: a.identity.email,
						email_verified: a.identity.email_verified ?? true,
						name: a.identity.name,
						nonce: a.nonce,
						iat: now,
						exp: now + 3600,
						// max_age=0 means "sign in again now": a provider that honours it stamps the time of this sign-in
						auth_time: a.maxAge === '0' && !a.identity.staleAuth ? now : now - 7200
					};
					const h = b64({ alg: 'RS256', kid: 'fake1', typ: 'JWT' });
					const p = b64(claims);
					const sig = createSign('RSA-SHA256').update(`${h}.${p}`).sign((next.badSig ? bad : kp).privateKey).toString('base64url');
					res.writeHead(200, { 'content-type': 'application/json' });
					res.end(JSON.stringify({ access_token: 'unused', token_type: 'Bearer', id_token: `${h}.${p}.${sig}` }));
				});
			} else {
				res.writeHead(404);
				res.end();
			}
		});
		server.listen(0, '127.0.0.1', () => {
			fakeBase = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
			resolve();
		});
	});
}
async function pointAtFake(ctx: BrowserContext, on: boolean) {
	const body = on ? { clientId: CLIENT, clientSecret: SECRET, auth: `${fakeBase}/auth`, token: `${fakeBase}/token`, jwks: `${fakeBase}/certs` } : {};
	const r = await ctx.request.post('/api/dev/google-fake', { data: body, headers: { origin: BASE } });
	expect(r.status()).toBe(200);
	expect(((await r.json()) as { fake: boolean }).fake).toBe(on);
}

// ------------------------------------------------------------------ accounts
const tail = () => Math.random().toString(36).slice(2, 8);
interface U {
	handle: string;
	email: string;
	id: number;
}
async function passwordUser(ctx: BrowserContext, prefix: string, email: string): Promise<U> {
	const handle = uniqueHandle(prefix);
	const form = new URLSearchParams({ handle, email, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await ctx.request.post('/signup', { data: form.toString(), headers: FORM });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') return { handle, email, id: Number(q(`select id from users where handle = '${handle}'`)) };
		if (j?.status === 429) {
			await sleep(11_000);
			continue;
		}
		throw new Error(`signup failed for @${handle}: ${JSON.stringify(j).slice(0, 200)}`);
	}
	throw new Error('signup stayed rate-limited');
}
/** the page's own JS has started (data-ready is set by the root layout once it hydrated): a click before that submits nothing */
const ready = (p: import('@playwright/test').Page) => p.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 60_000 });
/** fills the /signup/google form and is born; once more if the first tap landed before the page was alive */
async function beBorn(p: import('@playwright/test').Page, handle: string) {
	await ready(p);
	for (let attempt = 0; attempt < 2; attempt++) {
		await p.fill('#handle', handle);
		await p.fill('#birthYear', '1990');
		await p.getByRole('button', { name: 'Be born' }).click();
		try {
			await p.waitForURL(/\/play\?welcome=1/, { timeout: 45_000 });
			return;
		} catch (e) {
			if (attempt) throw e;
		}
	}
}
const fresh = (browser: Browser) => browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
const col = (id: number, c: string) => q(`select coalesce(${c}, '') from users where id = ${id}`);
const subRow = (sub: string) => q(`select id from users where google_sub = '${sub}'`);

test.describe.configure({ mode: 'serial' });
let ctx0: BrowserContext;
test.beforeAll(async ({ browser }) => {
	await startFake();
	ctx0 = await fresh(browser);
	await pointAtFake(ctx0, true);
});
test.afterAll(async () => {
	await pointAtFake(ctx0, false).catch(() => {});
	await ctx0.close().catch(() => {});
	server?.close();
});

test('1. the button is a plain link, 44 px tall, on /login and /signup; /auth/google/start sets one signed short-lived cookie and sends the right request to Google', async ({ browser }) => {
	const ctx = await fresh(browser);
	const p = await ctx.newPage();
	for (const url of ['/login', '/signup']) {
		await p.goto(url);
		const btn = p.locator('[data-google-btn]');
		await expect(btn).toBeVisible();
		await expect(btn).toHaveText(/Continue with Google/);
		expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		expect(await btn.evaluate((a) => a.tagName)).toBe('A');
		expect(await btn.getAttribute('href')).toMatch(/^\/auth\/google\/start\?next=/);
		expect(await p.evaluate(() => document.scrollingElement!.scrollWidth <= innerWidth)).toBe(true);
		// no Google script: nothing on the page loads from a Google host
		expect(await p.evaluate(() => [...document.scripts].map((s) => s.src).filter((s) => /google|gstatic/.test(s) && !/fonts\.g/.test(s)))).toEqual([]);
	}
	await p.screenshot({ path: path.join(ROOT, 'tests/results/26-google-signup.png') });
	// the start request itself
	const r = await ctx.request.get('/auth/google/start?next=/play/board', { maxRedirects: 0 });
	expect(r.status()).toBe(303);
	const loc = new URL(r.headers().location);
	expect(loc.origin + loc.pathname).toBe(`${fakeBase}/auth`);
	const s = loc.searchParams;
	expect(s.get('client_id')).toBe(CLIENT);
	expect(s.get('redirect_uri')).toBe(`${new URL(BASE).origin}/auth/google/callback`);
	expect(s.get('response_type')).toBe('code');
	expect(s.get('scope')).toBe('openid email profile');
	expect(s.get('code_challenge_method')).toBe('S256');
	expect(s.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
	expect(s.get('prompt')).toBe('select_account');
	expect(s.get('max_age')).toBeNull();
	expect(s.get('state')).toMatch(/^[A-Za-z0-9_-]{20,}$/);
	expect(s.get('nonce')).toMatch(/^[A-Za-z0-9_-]{20,}$/);
	const cookie = r.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie').map((h) => h.value).find((v) => /japa_goog/.test(v))!;
	expect(cookie, 'a state cookie').toBeTruthy();
	expect(cookie).toMatch(/HttpOnly/i);
	expect(cookie).toMatch(/SameSite=Lax/i);
	expect(cookie).toMatch(/Max-Age=600/i);
	expect(cookie).toMatch(/Path=\//i);
	expect(cookie, 'the verifier is not in the URL').not.toContain(s.get('state')!);
	// a next that is not a path on this site is not kept
	const evil = await ctx.request.get(`/auth/google/start?next=${encodeURIComponent('//evil.example/x')}`, { maxRedirects: 0 });
	expect(evil.status()).toBe(303);
	await ctx.close();
});

test('2. a new Google user signs up through the provider and lands in the game, verified, with no password; Google again logs in; a password cannot', async ({ browser }) => {
	test.setTimeout(240_000);
	const sub = `gnew${tail()}`;
	const email = `gnew${tail()}@gmail.example`;
	next = { identity: { sub, email, name: 'Ada Obi' } };
	seen.auth.length = 0;
	const ctx = await fresh(browser);
	const p = await ctx.newPage();
	await p.goto('/login');
	await p.locator('[data-google-btn]').click();
	await p.waitForURL(/\/signup\/google$/, { timeout: 30_000 });
	expect(p.url(), 'the email is never in a URL').not.toContain(encodeURIComponent(email.split('@')[0]));
	expect(p.url()).not.toContain('gnew');
	await expect(p.locator('[data-google-signup]')).toBeVisible();
	await expect(p.getByText('Ada Obi')).toBeVisible();
	await expect(p.locator('main, .page').first()).not.toContainText(email);
	await expect(p.locator('main, .page').first()).toContainText(`${email.slice(0, 2)}•••@gmail.example`);
	expect(subRow(sub), 'no account yet').toBe('');
	const handle = uniqueHandle('gnu');
	await beBorn(p, handle);
	const id = Number(q(`select id from users where handle = '${handle}'`));
	expect(col(id, 'google_sub')).toBe(sub);
	expect(col(id, 'verified')).toBe('1');
	expect(col(id, 'password_hash'), 'no password').toBe('');
	expect(col(id, 'email')).toBe(email);
	expect(q(`select count(*) from players where user_id = ${id}`)).toBe('1');
	// verified at birth: no verify banner, no unverified chip on Me
	await p.goto('/play/me');
	await expect(p.locator('[data-google-account]')).toContainText('Signed in with Google');
	await expect(p.locator('[data-verify-row]')).toHaveCount(0);
	await expect(p.getByText('✓ verified')).toBeVisible();
	// the request was the one that was asked for
	expect(seen.auth.at(-1)!.get('prompt')).toBe('select_account');
	// Google again, from a clean browser, is the same account
	const ctx2 = await fresh(browser);
	const p2 = await ctx2.newPage();
	next = { identity: { sub, email, name: 'Ada Obi' } };
	await p2.goto('/auth/google/start?next=/play/me');
	await p2.waitForURL(/\/play\/me$/, { timeout: 30_000 });
	await expect(p2.locator('[data-google-account]')).toBeVisible();
	expect(q(`select count(*) from users where google_sub = '${sub}'`)).toBe('1');
	// a password cannot open it: by handle it says so, by email it says what it says to everyone
	const anon = await fresh(browser);
	const byHandle = await anon.request.post('/login', { data: new URLSearchParams({ who: handle, password: PASSWORD }).toString(), headers: FORM });
	expect(JSON.stringify(await byHandle.json())).toContain('This account uses Google. Continue with Google.');
	const byEmail = await anon.request.post('/login', { data: new URLSearchParams({ who: email, password: PASSWORD }).toString(), headers: FORM });
	const eText = JSON.stringify(await byEmail.json());
	expect(eText).toContain('Wrong handle, email or password.');
	expect(eText).not.toContain('uses Google');
	for (const c of [ctx, ctx2, anon]) await c.close();
});

test('3. an existing VERIFIED account with the same inbox (dots, googlemail) is linked and logged in; nothing else changes', async ({ browser }) => {
	test.setTimeout(240_000);
	const r = tail();
	const ctx = await fresh(browser);
	const u = await passwordUser(ctx, 'glk', `gl${r}x@gmail.example`);
	q(`update users set verified = 1 where id = ${u.id}`);
	const hashBefore = col(u.id, 'password_hash');
	const sub = `glink${tail()}`;
	// the same inbox in another spelling: dots do not count at gmail, googlemail is gmail
	next = { identity: { sub, email: `g.l${r}.x@googlemail.example`, name: 'Linked Person' } };
	const ctx2 = await fresh(browser);
	const p = await ctx2.newPage();
	await p.goto('/auth/google/start?next=/play/me');
	await p.waitForURL(/\/play\/me$/, { timeout: 30_000 });
	expect(col(u.id, 'google_sub')).toBe(sub);
	expect(col(u.id, 'verified')).toBe('1');
	expect(col(u.id, 'password_hash'), 'its password still works').toBe(hashBefore);
	expect(subRow(sub)).toBe(String(u.id));
	expect(q(`select count(*) from users where email_key = '${col(u.id, 'email_key')}'`)).toBe('1');
	await expect(p.locator('h1.sr-only')).toContainText(`@${u.handle}`);
	// and the password still logs in
	const via = await (await fresh(browser)).request.post('/login', { data: new URLSearchParams({ who: u.handle, password: PASSWORD }).toString(), headers: FORM, maxRedirects: 0 });
	expect(JSON.stringify(await via.json())).toContain('redirect');
	for (const c of [ctx, ctx2]) await c.close();
});

test('4. an existing UNVERIFIED account with the same inbox is taken over by its Google owner: verified, password stops working, old sessions end', async ({ browser }) => {
	test.setTimeout(240_000);
	const r = tail();
	const squatter = await fresh(browser);
	const u = await passwordUser(squatter, 'gtk', `gt${r}@gmail.example`);
	// the squatter is logged in (their session works) and has a push-style second session
	const sp = await squatter.newPage();
	await sp.goto('/play/me');
	await expect(sp.locator('h1.sr-only')).toContainText(`@${u.handle}`);
	expect(Number(q(`select count(*) from sessions where user_id = ${u.id}`))).toBeGreaterThanOrEqual(1);
	expect(col(u.id, 'verified')).toBe('0');
	const sub = `gtake${tail()}`;
	next = { identity: { sub, email: `gt${r}@gmail.example`, name: 'Real Owner' } };
	const owner = await fresh(browser);
	const p = await owner.newPage();
	await p.goto('/auth/google/start?next=/play/me');
	await p.waitForURL(/\/play\/me$/, { timeout: 30_000 });
	await expect(p.locator('h1.sr-only')).toContainText(`@${u.handle}`);
	expect(col(u.id, 'google_sub')).toBe(sub);
	expect(col(u.id, 'verified')).toBe('1');
	expect(col(u.id, 'password_hash'), 'the password is gone').toBe('');
	expect(col(u.id, 'verify_token')).toBe('');
	// the owner has exactly one session now: theirs
	expect(q(`select count(*) from sessions where user_id = ${u.id}`)).toBe('1');
	// the squatter's session is dead
	const gone = await squatter.request.get('/play/me', { maxRedirects: 0, headers: { accept: 'text/html' } });
	expect(gone.status()).toBe(303);
	expect(gone.headers().location).toMatch(/^\/login/);
	// and so is their password
	const anon = await fresh(browser);
	const tryPw = await anon.request.post('/login', { data: new URLSearchParams({ who: u.handle, password: PASSWORD }).toString(), headers: FORM });
	const body = JSON.stringify(await tryPw.json());
	expect(body).not.toContain('redirect');
	expect(body).toContain('uses Google');
	expect(Number(q(`select count(*) from mod_actions where action = 'google-takeover' and target_user_id = ${u.id}`))).toBe(1);
	for (const c of [squatter, owner, anon]) await c.close();
});

test('5. a bad state, a missing cookie, a refusal, an email Google has not verified, a bad signature and a wrong client all end on a friendly login line and make nothing', async ({ browser }) => {
	test.setTimeout(240_000);
	const before = Number(q('select count(*) from users'));
	const line = async (go: (p: import('@playwright/test').Page) => Promise<void>, want: RegExp, g: string) => {
		const ctx = await fresh(browser);
		const p = await ctx.newPage();
		await go(p);
		await p.waitForURL(new RegExp(`/login\\?g=${g}$`), { timeout: 30_000 });
		await expect(p.locator('[data-google-error]')).toHaveText(want);
		expect(await p.locator('body').innerText(), 'no stack trace on the page').not.toMatch(/at \w+ \(|Error:|Stack|Traceback|500/);
		await ctx.close();
	};
	const id = () => ({ sub: `gbad${tail()}`, email: `gbad${tail()}@gmail.example`, name: 'Bad' });
	// the provider sends back a state that is not the cookie's
	next = { identity: id(), badState: true };
	await line((p) => p.goto('/auth/google/start'), /expired or did not match/, 'state');
	// a callback that nobody started
	next = { identity: id() };
	await line((p) => p.goto('/auth/google/callback?code=abc&state=def'), /expired or did not match/, 'state');
	// the person says no at Google
	const denied = await fresh(browser);
	const dp = await denied.newPage();
	await dp.goto('/auth/google/callback?error=access_denied');
	await expect(dp).toHaveURL(/\/login\?g=denied$/);
	await expect(dp.locator('[data-google-error]')).toHaveText(/cancelled/);
	await denied.close();
	// Google has not verified the address
	next = { identity: { ...id(), email_verified: false } };
	await line((p) => p.goto('/auth/google/start'), /has not verified that email/, 'unverified');
	// a token signed by a key that is not Google's, and one for another client
	next = { identity: id(), badSig: true };
	await line((p) => p.goto('/auth/google/start'), /did not work/, 'failed');
	next = { identity: id(), badClient: true };
	await line((p) => p.goto('/auth/google/start'), /did not work/, 'failed');
	// the state is good for one callback: the same code again cannot be used
	next = { identity: id() };
	const c = await fresh(browser);
	const first = await c.request.get('/auth/google/start', { maxRedirects: 0 });
	const authUrl = first.headers().location;
	const cb = await fetch(authUrl, { redirect: 'manual' });
	const callback = cb.headers.get('location')!;
	const ok1 = await c.request.get(callback, { maxRedirects: 0 });
	expect(ok1.headers().location).toBe('/signup/google');
	const again = await c.request.get(callback, { maxRedirects: 0 });
	expect(again.headers().location, 'the state cookie was spent').toBe('/login?g=state');
	await c.close();
	expect(Number(q('select count(*) from users')), 'no account was made by any of it').toBe(before);
});

test('6. an admin with no password steps up with a fresh Google sign-in (prompt=login, max_age=0, auth_time checked); a stale Google session is refused', async ({ browser }) => {
	test.setTimeout(240_000);
	const sub = `gadm${tail()}`;
	const email = `gadm${tail()}@gmail.example`;
	next = { identity: { sub, email, name: 'Admin Person' } };
	const ctx = await fresh(browser);
	const p = await ctx.newPage();
	await p.goto('/auth/google/start');
	await p.waitForURL(/\/signup\/google$/, { timeout: 30_000 });
	const handle = uniqueHandle('gad');
	await beBorn(p, handle);
	const id = Number(q(`select id from users where handle = '${handle}'`));
	q(`update users set is_admin = 1 where id = ${id}`);
	// a login 13 hours old: the page asks for a fresh Google sign-in, not a password
	q(`update sessions set expires_at = ${Date.now() + 30 * DAY - 13 * HOUR}, stepup_at = NULL where user_id = ${id}`);
	await p.goto('/admin/place');
	await expect(p).toHaveURL(/\/admin\/confirm/);
	await expect(p.getByRole('heading', { name: 'Sign in with Google again to open admin' })).toBeVisible();
	await expect(p.locator('input[type=password]')).toHaveCount(0);
	// the provider does not honour max_age: auth_time is old, and the step-up is refused
	next = { identity: { sub, email, name: 'Admin Person', staleAuth: true } };
	seen.auth.length = 0;
	await p.locator('[data-admin-google]').click();
	await p.waitForURL(/\/admin\/confirm\?g=failed/, { timeout: 30_000 });
	expect(seen.auth.at(-1)!.get('prompt')).toBe('login');
	expect(seen.auth.at(-1)!.get('max_age')).toBe('0');
	expect((await ctx.request.get('/admin/place', { maxRedirects: 0, headers: { accept: 'text/html' } })).status()).toBe(303);
	expect(Number(q(`select count(*) from mod_actions where admin_user_id = ${id} and action = 'stepup-fail'`))).toBeGreaterThanOrEqual(1);
	// another person's Google sign-in is refused too
	next = { identity: { sub: `other${tail()}`, email: `other${tail()}@gmail.example`, name: 'Somebody Else' } };
	await p.goto('/admin/confirm?next=%2Fadmin%2Fplace');
	await p.locator('[data-admin-google]').click();
	await p.waitForURL(/\/admin\/confirm\?g=failed/, { timeout: 30_000 });
	expect((await ctx.request.get('/admin/place', { maxRedirects: 0, headers: { accept: 'text/html' } })).status()).toBe(303);
	// the right person, signing in now
	next = { identity: { sub, email, name: 'Admin Person' } };
	await p.goto('/admin/confirm?next=%2Fadmin%2Fplace');
	await p.locator('[data-admin-google]').click();
	await p.waitForURL(/\/admin\/place$/, { timeout: 30_000 });
	await expect(p.locator('[data-admin-place]')).toBeVisible();
	expect(Number(q(`select stepup_at from sessions where user_id = ${id}`))).toBeGreaterThan(Date.now() - 60_000);
	expect(Number(q(`select count(*) from mod_actions where admin_user_id = ${id} and action = 'stepup'`))).toBe(1);
	await ctx.close();
});

test('7. with the settings gone the button is hidden and the routes answer 404', async ({ browser }) => {
	await pointAtFake(ctx0, false);
	const ctx = await fresh(browser);
	const p = await ctx.newPage();
	await p.goto('/login');
	await expect(p.locator('input#who')).toBeVisible();
	await expect(p.locator('[data-google-btn]')).toHaveCount(0);
	await p.goto('/signup');
	await expect(p.locator('[data-google-btn]')).toHaveCount(0);
	for (const url of ['/auth/google/start', '/auth/google/callback?code=a&state=b', '/signup/google']) expect((await ctx.request.get(url, { maxRedirects: 0 })).status(), url).toBe(404);
	await ctx.close();
	await pointAtFake(ctx0, true);
});
