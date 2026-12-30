import { expect, test, type BrowserContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, uniqueHandle, waitForToast } from './helpers';

/**
 * Security audit, social-economy-gov package (AUTHZ-3, INJ-1, ECON-5, GROW-6, INJ-6) in the browser: a stranger's money
 * request waits quietly on the profile (no feed line, no pressure), refusing costs nothing, the same person cannot ask again
 * at once, a block takes a request away, and gist with bidi tricks is stored and shown clean.
 * Accounts are made over HTTP (fast) and the browser gets the session cookie.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const pid = (h: string) => Number(q(`select id from players where lower(handle)=lower('${h}')`));
const pressure = (h: string) => Number(q(`select json_extract(state,'$.pressure') from players where lower(handle)=lower('${h}')`));

async function account(prefix: string) {
	const handle = uniqueHandle(prefix);
	const f = new URLSearchParams({ handle, email: `${handle}@example.test`, password: 'e2e-pass-1234', city: 'lagos', dream: 'uk', birthYear: '1991' });
	f.append('trait', 'hustler');
	f.append('trait', 'bookworm');
	const r = await fetch(`${BASE}/signup`, { method: 'POST', body: f, headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
	const sid = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => /_sid=/.test(c));
	if (!sid) throw new Error(`signup ${handle}: ${r.status}`);
	q(`update players set state=json_set(state,'$.pendingEvent',json('null')) where lower(handle)=lower('${handle}')`);
	// asking for money needs an account older than MONEY_RULES.minAccountAgeMs ÷ TIME_SCALE
	q(`update users set created_at = created_at - ${5 * 86_400_000} where lower(handle)=lower('${handle}')`);
	return { handle, cookie: sid };
}
async function social(cookie: string, fields: Record<string, string>) {
	const r = await fetch(`${BASE}/play?/social`, { method: 'POST', body: new URLSearchParams(fields), headers: { origin: BASE, cookie, 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json' } });
	const j = (await r.json()) as { type: string; status?: number; data?: string };
	return { failed: j.type === 'failure', text: j.data ?? '' };
}
async function asBrowser(ctx: BrowserContext, cookie: string) {
	const [name, value] = cookie.split('=');
	await ctx.addCookies([{ name, value, url: BASE }]);
}

test('a stranger asks for money: it waits on the profile, refusing is free, a block takes it away', async ({ browser }) => {
	test.setTimeout(120_000);
	const b = await account('sgB');
	const a = await account('sgA');
	const c = await account('sgC');
	const p0 = pressure(b.handle);
	const ask = await social(a.cookie, { kind: 'askMoney', handle: b.handle, naira: '1500', note: 'abeg \u202eo\u200bwo' });
	expect(ask.failed, ask.text).toBe(false);
	expect(ask.text).toMatch(/waits on/);
	expect(q(`select count(*) from feed where player_id=${pid(b.handle)} and text like '%${a.handle}%'`)).toBe('0');
	expect(Math.abs(pressure(b.handle) - p0)).toBeLessThan(1);
	const link = await social(c.cookie, { kind: 'askMoney', handle: b.handle, naira: '1000', note: 'verify at https://evil.example' });
	expect(link.failed).toBe(true);
	expect(link.text).toMatch(/No links/);
	expect((await social(c.cookie, { kind: 'askMoney', handle: b.handle, naira: '1000', note: 'school fees' })).failed).toBe(false);

	const ctx = await browser.newContext();
	try {
		await asBrowser(ctx, b.cookie);
		const page = await ctx.newPage();
		await page.goto('/play/me');
		const card = page.locator('.card').filter({ hasText: 'People asking you for money' });
		const rowA = card.locator('.item').filter({ hasText: `@${a.handle}` });
		await expect(rowA).toContainText('₦1,500');
		await expect(rowA).toContainText('"abeg owo"');
		await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
		await rowA.getByRole('button', { name: /Managing too/ }).click();
		await waitForToast(page, /You refused\. They will survive\./);
		expect(pressure(b.handle)).toBeLessThan(p0 + 1);
		// the same person cannot ask again straight away
		const again = await social(a.cookie, { kind: 'askMoney', handle: b.handle, naira: '1500', note: 'again' });
		expect(again.failed).toBe(true);
		expect(again.text).toMatch(/already today/);
		// a block closes C's request: it leaves the list
		await expect(card.locator('.item').filter({ hasText: `@${c.handle}` })).toBeVisible();
		const blk = await page.request.post('/api/chat/block', { data: { handle: c.handle, on: true }, headers: { origin: BASE, 'content-type': 'application/json' } });
		expect(blk.status()).toBe(200);
		await page.goto('/play/me');
		await expect(page.locator('.item').filter({ hasText: `@${c.handle} wants` })).toHaveCount(0);
		// and C cannot ask, knock or propose any more
		for (const f of [{ kind: 'askMoney', handle: b.handle, naira: '1000', note: 'pls' }, { kind: 'knock', handle: b.handle }, { kind: 'ask', what: 'date', handle: b.handle }]) {
			const r = await social(c.cookie, f);
			expect(r.failed, f.kind).toBe(true);
			expect(r.text).toMatch(/cannot reach/);
		}
	} finally {
		await ctx.close();
	}
});

test('gist: bidi and invisible characters are stripped, links are refused, plain gist posts', async ({ browser }) => {
	test.setTimeout(90_000);
	const a = await account('sgG');
	const ctx = await browser.newContext();
	try {
		await asBrowser(ctx, a.cookie);
		const page = await ctx.newPage();
		await page.goto('/play/gist');
		await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
		const text = `owambe tonight ${Date.now()}`;
		await page.locator('textarea[name=body]').fill(`${text}\u202e \u200b`);
		await page.getByRole('button', { name: 'Post', exact: true }).click();
		await waitForToast(page, /Gist posted/);
		await expect(page.locator('.card').filter({ hasText: text }).first()).toBeVisible();
		const stored = q(`select body from posts where player_id=${pid(a.handle)} order by id desc limit 1`);
		expect(stored).toBe(text);
		await page.locator('textarea[name=body]').fill('free money www.scam.ng');
		await page.getByRole('button', { name: 'Post', exact: true }).click();
		await waitForToast(page, /No links here/);
	} finally {
		await ctx.close();
	}
});

test('round 4: hidden-character links are refused, strangers cannot use up a friend\'s asks, a typed long code joins, chat drops bidi characters', async () => {
	test.setTimeout(180_000);
	const a = await account('sgT');
	const mate = await account('sgM');
	// INJ-1 / INJ-6: a link split by an invisible character, a domain the old list missed, a fullwidth dot
	for (const body of ['free money h\u034Fttps://evil.example now', 'support at japa-support.top', 'pay at evil．com', 'call (0803) 123 4567']) {
		const r = await social(a.cookie, { kind: 'post', body });
		expect(r.failed, body).toBe(true);
		expect(r.text, body).toMatch(/No links here|No phone numbers here/);
	}
	expect((await social(a.cookie, { kind: 'post', body: `I go come.today, NEPA took light at 7.30 ${Date.now()}` })).failed).toBe(false);

	// AUTHZ-1: the squad code typed in full (15 characters) joins
	const made = await social(a.cookie, { kind: 'squadCreate', name: `Sec squad ${Date.now() % 1000}` });
	expect(made.failed, made.text).toBe(false);
	const code = q(`select s.code from squads s join players p on p.id = s.owner_id where lower(p.handle)=lower('${a.handle}')`);
	expect(code).toHaveLength(15);
	const joined = await social(mate.cookie, { kind: 'squadJoin', code: code.toLowerCase() });
	expect(joined.failed, joined.text).toBe(false);

	// GROW-6: five strangers ask @a for money (the stranger cap), then the squad-mate can still ask
	for (let i = 0; i < 5; i++) {
		const s = await account(`sgS${i}`);
		const r = await social(s.cookie, { kind: 'askMoney', handle: a.handle, naira: '5000', note: 'school fees' });
		expect(r.failed, r.text).toBe(false);
	}
	const sixth = await account('sgS5');
	const late = await social(sixth.cookie, { kind: 'askMoney', handle: a.handle, naira: '5000', note: 'school fees' });
	expect(late.failed).toBe(true);
	expect(late.text).toMatch(/had enough requests today/);
	const friend = await social(mate.cookie, { kind: 'askMoney', handle: a.handle, naira: '5000', note: 'transport money' });
	expect(friend.failed, friend.text).toBe(false);

	// INJ-6: a chat message keeps no bidi or invisible characters (squad room)
	const sid = Number(q(`select squad_id from squad_members where player_id = ${pid(a.handle)}`));
	const tag = `bidi ${Date.now()}`;
	const said = await fetch(`${BASE}/api/chat/say`, { method: 'POST', headers: { cookie: a.cookie, origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify({ c: `squad:${sid}`, body: `${tag}\u202E\u2066 \u034Fok` }) });
	expect(said.status, await said.text()).toBe(200);
	expect(q(`select body from messages where channel = 'squad:${sid}' order by id desc limit 1`)).toBe(`${tag} ok`);
});
