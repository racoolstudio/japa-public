import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, settle, uniqueHandle } from './helpers';

/**
 * Wave 0 (docs/ROADMAP-ENGAGEMENT.md §3) against the dev server: honest counts and the trust promise (0.4, 0.6), the
 * casino and JapaBet limits (0.2), the age switch and the HUD's one-time question (0.3), the Blessing card (0.5),
 * Jumu'ah's Friday window (round 4, builder W's rule), and the measurement core (0.1): progress and tallies written,
 * /api/metric refusing server keys, and the /admin Retention tab (aggregates only, admins only).
 * Accounts are made over HTTP (throwaway, prefixed r4Z) and adjusted with sqlite, as scripts/dev-set.ts does.
 */
test.describe.configure({ mode: 'serial' });

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const where = (h: string) => `lower(handle)=lower('${h}')`;
const st = (h: string, p: string) => q(`select json_extract(state,'${p}') from players where ${where(h)}`);
const LAGOS = 3_600_000;
const lagosDayNum = (t = Date.now()) => Math.floor((t + LAGOS) / 86_400_000);
const PHONE = { width: 412, height: 915 };

async function account(prefix = 'r4Z') {
	const handle = uniqueHandle(prefix);
	// birthYear: the signup field builder S adds (Wave 0.3); an older form ignores it
	const f = new URLSearchParams({ handle, email: `${handle}@example.test`, password: 'e2e-pass-1234', city: 'lagos', dream: 'uk', birthYear: '1990' });
	f.append('trait', 'hustler');
	f.append('trait', 'bookworm');
	for (let i = 0; i < 6; i++) {
		const r = await fetch(`${BASE}/signup`, { method: 'POST', body: f, headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
		const sid = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => /_sid=/.test(c));
		if (sid) {
			q(`update players set state=json_set(state,'$.pendingEvent',json('null')) where ${where(handle)}`);
			const userId = Number(q(`select id from users where ${where(handle)}`));
			return { handle, cookie: sid, userId };
		}
		await new Promise((res) => setTimeout(res, 2_000));
	}
	throw new Error(`signup ${handle} failed`);
}
async function post(cookie: string, action: string, fields: Record<string, string>) {
	const r = await fetch(`${BASE}/play?/${action}`, { method: 'POST', body: new URLSearchParams(fields), headers: { origin: BASE, cookie, 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json' } });
	const j = (await r.json()) as { type: string; data?: string };
	return { failed: j.type !== 'success', text: j.data ?? '' };
}
/** an adult account: S's signup answers the age question; a tree without it answers through the engine action */
async function adult() {
	const a = await account();
	if (st(a.handle, '$.cooldowns.adultAt') === '') {
		const r = await post(a.cookie, 'act', { type: 'declareAge', year: '1990' });
		expect(r.failed, r.text).toBe(false);
	}
	expect(Number(st(a.handle, '$.cooldowns.adultAt'))).toBeLessThanOrEqual(Date.now());
	return a;
}
async function asBrowser(ctx: BrowserContext, cookie: string) {
	const [name, value] = cookie.split('=');
	await ctx.addCookies([{ name, value, url: BASE }]);
}
async function openPlay(page: Page) {
	await page.goto('/play');
	await page.locator('[data-hud-pill]').waitFor({ timeout: 30_000 });
	await settle(page);
}

test('landing and /economy: no "online", counts only at 50 or more, the trust promise word for word', async ({ page }) => {
	await page.setViewportSize(PHONE);
	await page.goto('/');
	const pill = page.locator('.land-pill');
	await expect(pill).toBeVisible();
	await expect(pill).not.toContainText(/online/i);
	await expect(page.locator('.land-top')).not.toContainText(/\bonline\b/i);
	const promise = ['No top-ups: nothing here is for sale.', 'Your progress is backed up every night.', 'We never wipe honest players.', 'Verified accounts only on the boards.'];
	const items = page.locator('.land-card [data-trust-promise] li');
	await expect(items).toHaveCount(4);
	for (let i = 0; i < 4; i++) await expect(items.nth(i)).toHaveText(`✓ ${promise[i]}`);
	// every count chip on the landing is 50 or more (a smaller one is hidden, never shown as 0 or inflated)
	for (const sel of ['[data-landing-lives]', '[data-landing-letters]', '[data-landing-homes]']) {
		const el = page.locator(sel);
		if (!(await el.count())) continue;
		const nums = ((await el.textContent()) ?? '').match(/[\d,]+/g)?.map((x) => Number(x.replace(/,/g, ''))) ?? [];
		for (const x of nums) expect(x, `${sel} shows ${x}`).toBeGreaterThanOrEqual(50);
	}
	// the card still fits a phone: no horizontal scroll
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
	await page.screenshot({ path: path.join(ROOT, '.qa/r4/Z/landing-412.png') });
	await page.goto('/economy');
	const eco = page.locator('[data-trust-promise] li');
	await expect(eco).toHaveCount(4);
	for (let i = 0; i < 4; i++) await expect(eco.nth(i)).toHaveText(`✓ ${promise[i]}`);
	// /economy is exact: this week's lives match the database (other builders may sign up meanwhile: a small tolerance)
	const since = Date.now() - 7 * 86_400_000;
	const lives = Number(q(`select count(*) from (select id from players where created_at >= ${since} union select life from progress_events where key='born' and at >= ${since})`));
	const shown = Number((((await page.locator('[data-eco-week] b').first().textContent()) ?? '').replace(/,/g, '')));
	expect(Math.abs(shown - lives), `economy shows ${shown}, the database has ${lives}`).toBeLessThanOrEqual(30);
	await expect(page.locator('[data-trust-promise]')).toContainText(/18\+/);
	await expect(page.locator('[data-what-we-count]')).toContainText('Per-player rows are kept 13 months');
});

test('the casino and JapaBet: ₦100k stakes, ±2 vibes, the shared ₦250k day cap, the 3-loss cool-off', async () => {
	const a = await adult();
	q(`update players set state=json_set(state,'$.cash',50000000) where ${where(a.handle)}`);
	let r = await post(a.cookie, 'act', { type: 'casino', stake: '100001', go: 'auto' });
	expect(r.failed).toBe(true);
	expect(r.text).toMatch(/Stake between ₦1,000 and ₦100,000/);
	const v0 = Number(st(a.handle, '$.vibes'));
	r = await post(a.cookie, 'act', { type: 'casino', stake: '1000', go: 'auto' });
	expect(r.failed, r.text).toBe(false);
	const dv = Math.abs(Number(st(a.handle, '$.vibes')) - v0);
	// ±2 (vibes also decay a hair with time between the two reads)
	expect(dv).toBeGreaterThan(1.5);
	expect(dv).toBeLessThan(2.5);
	// the day's ledger at the cap: both products refuse, with the same words
	q(`update players set state=json_set(state,'$.cooldowns.gambleDay',${lagosDayNum()},'$.cooldowns.gambleLoss',25000000,'$.cooldowns.gambleLosses',0) where ${where(a.handle)}`);
	r = await post(a.cookie, 'act', { type: 'casino', stake: '1000', go: 'auto' });
	expect(r.failed).toBe(true);
	expect(r.text).toMatch(/today's limit: ₦250,000 down between the casino and JapaBet/);
	r = await post(a.cookie, 'act', { type: 'bet', fixture: '1', pick: 'home', stake: '100', go: 'auto' });
	expect(r.failed).toBe(true);
	expect(r.text).toMatch(/today's limit|Kick-off has passed/);
	// the cool-off
	q(`update players set state=json_set(state,'$.cooldowns.gambleLoss',0,'$.cooldowns.gambleCoolUntil',${Date.now() + 30 * 60_000}) where ${where(a.handle)}`);
	r = await post(a.cookie, 'act', { type: 'casino', stake: '1000', go: 'auto' });
	expect(r.failed).toBe(true);
	expect(r.text).toMatch(/Three losses in a row\. The floor manager brought water and a chair/);
});

test('the age switch: 18+ for the casino and the nights out; the HUD asks a player from before the question once', async ({ browser }) => {
	const b = await account();
	// a player from before the age question has no answer
	q(`update players set state=json_remove(state,'$.cooldowns.adultAt') where ${where(b.handle)}`);
	q(`update players set state=json_set(state,'$.cash',50000000) where ${where(b.handle)}`);
	let r = await post(b.cookie, 'act', { type: 'casino', stake: '1000', go: 'auto' });
	expect(r.failed).toBe(true);
	expect(r.text).toMatch(/The casino is for 18 and over\. Answer the one-time age question first/);
	const ctx = await browser.newContext({ viewport: PHONE });
	await asBrowser(ctx, b.cookie);
	const page = await ctx.newPage();
	await openPlay(page);
	const banner = page.locator('[data-age-banner]');
	await expect(banner).toBeVisible();
	await page.screenshot({ path: path.join(ROOT, '.qa/r4/Z/hud-age-banner.png') });
	await banner.click();
	const form = page.locator('[data-age-check]');
	await expect(form).toBeVisible();
	await page.screenshot({ path: path.join(ROOT, '.qa/r4/Z/hud-age-form.png') });
	await form.locator('input[name="year"]').fill(String(new Date().getUTCFullYear() - 15));
	await form.getByRole('button', { name: 'Save' }).click();
	await expect.poll(() => st(b.handle, '$.cooldowns.adultAt'), { timeout: 15_000 }).not.toBe('');
	expect(Number(st(b.handle, '$.cooldowns.adultAt'))).toBeGreaterThan(Date.now());
	await expect(page.locator('[data-age-check]')).toHaveCount(0);
	await page.screenshot({ path: path.join(ROOT, '.qa/r4/Z/hud-after-age.png') });
	await ctx.close();
	r = await post(b.cookie, 'act', { type: 'casino', stake: '1000', go: 'auto' });
	expect(r.text).toMatch(/The casino is for 18 and over\. Everything else in Japa is yours\./);
	r = await post(b.cookie, 'act', { type: 'leisure', key: 'club', go: 'auto' });
	expect(r.failed).toBe(true);
	expect(r.text).toMatch(/Club night is for 18 and over/);
	r = await post(b.cookie, 'act', { type: 'declareAge', year: '1980' });
	expect(r.failed).toBe(true);
	expect(r.text).toMatch(/answered this already/);
});

test('the Blessing card: any 7 days, nothing resets, and the HUD shows it', async ({ browser }) => {
	const c = await adult();
	const cash = () => Number(st(c.handle, '$.cash'));
	let r = await post(c.cookie, 'act', { type: 'daily' });
	expect(r.failed, r.text).toBe(false);
	expect(r.text).toMatch(/Daily blessing: \+₦2,000 and \+20⚡\. Card 1\/7\. Mummy says well done\./);
	r = await post(c.cookie, 'act', { type: 'daily' });
	expect(r.failed).toBe(true);
	expect(r.text).toMatch(/slot on your Blessing card is filled/);
	// three days away: the card keeps its slots (3), the next blessing is slot 4
	q(`update players set state=json_set(state,'$.cooldowns.blessSlots',3,'$.cooldowns.blessDay',${lagosDayNum() - 3}) where ${where(c.handle)}`);
	const before = cash();
	r = await post(c.cookie, 'act', { type: 'daily' });
	expect(r.failed, r.text).toBe(false);
	expect(r.text).toMatch(/\+₦8,000 and \+20⚡\. Card 4\/7\./);
	expect(r.text).not.toMatch(/broke|reset|lost/i);
	expect(cash() - before).toBe(8_000 * 100);
	const ctx = await browser.newContext({ viewport: PHONE });
	await asBrowser(ctx, c.cookie);
	const page = await ctx.newPage();
	await openPlay(page);
	await page.locator('[data-hud-pill]').click();
	const row = page.locator('[data-blessing]');
	await expect(row).toBeVisible();
	await expect(row).toContainText('4/7');
	await expect(row).toContainText("today's slot filled");
	await expect(page.locator('[data-age-check]')).toHaveCount(0);
	await page.screenshot({ path: path.join(ROOT, '.qa/r4/Z/hud-blessing.png') });
	await ctx.close();
});

test("Jumu'ah opens only on Friday 13:00-14:30 Lagos; the daily prayer any time", async () => {
	const d = await adult();
	const now = new Date(Date.now() + LAGOS);
	const min = now.getUTCHours() * 60 + now.getUTCMinutes();
	const friday = now.getUTCDay() === 5 && min >= 13 * 60 && min < 14 * 60 + 30;
	const r = await post(d.cookie, 'act', { type: 'leisure', key: 'jumuah', go: 'auto' });
	if (friday) expect(r.failed, r.text).toBe(false);
	else {
		expect(r.failed).toBe(true);
		expect(r.text).toMatch(/Jumu'ah is on Friday, 13:00–14:30, Lagos time\./);
		expect(st(d.handle, '$.cooldowns.jumuah')).toBe('');
	}
	const p = await post(d.cookie, 'act', { type: 'leisure', key: 'worship', go: 'auto' });
	expect(p.failed, p.text).toBe(false);
});

test('measurement: steps and tallies are written per account, /api/metric refuses server keys, /admin Retention is aggregate and admin-only', async ({ browser }) => {
	const e = await adult();
	let r = await post(e.cookie, 'act', { type: 'eat', key: 'amala', go: 'auto' });
	expect(r.failed, r.text).toBe(false);
	await expect.poll(() => q(`select count(*) from progress_events where user_id=${e.userId} and key='born'`)).toBe('1');
	expect(Number(q(`select n from tallies where user_id=${e.userId} and key='plate'`))).toBeGreaterThanOrEqual(1);
	r = await post(e.cookie, 'act', { type: 'takeJob', key: 'pos', go: 'auto' });
	expect(r.failed, r.text).toBe(false);
	await expect.poll(() => q(`select count(*) from progress_events where user_id=${e.userId} and key='job'`)).toBe('1');
	// active_days: written by players.ts (builder S calls noteActive); checked only once that call is in the tree
	if (/noteActive\(/.test(readFileSync(path.join(ROOT, 'src/lib/server/players.ts'), 'utf8'))) {
		expect(Number(q(`select actions from active_days where user_id=${e.userId} order by day desc limit 1`))).toBeGreaterThanOrEqual(2);
	} else test.info().annotations.push({ type: 'pending', description: 'players.ts does not call noteActive yet (TO S 5)' });
	// the browser may count shares and the grid copy, never a step, a tally, a guardrail or a sum
	const metric = async (k: string) => (await fetch(`${BASE}/api/metric`, { method: 'POST', body: JSON.stringify({ k }), headers: { origin: BASE, 'content-type': 'text/plain' } })).status;
	for (const k of [`pe:${e.userId}:1:born:${Date.now()}`, `tl:${e.userId}:plate`, 'w:shift', 'casino:capped', 'sum:casino:staked:100000', 'view:landing']) expect(await metric(k), k).toBe(400);
	for (const k of ['share:born:story', 'grid:copy']) expect(await metric(k), k).toBe(204);
	// /admin: a player gets a 404; an admin gets the Retention tab, with no handle anywhere on it
	const ctx = await browser.newContext({ viewport: PHONE });
	await asBrowser(ctx, e.cookie);
	const page = await ctx.newPage();
	const res = await page.goto('/admin?tab=retention');
	expect(res?.status()).toBe(404);
	q(`update users set is_admin=1 where id=${e.userId}`);
	try {
		const ok = await page.goto('/admin?tab=retention');
		expect(ok?.status()).toBe(200);
		await expect(page.locator('[data-retention]')).toBeVisible();
		await expect(page.locator('[data-cohorts]').first()).toBeVisible();
		await expect(page.locator('[data-curr]')).toBeVisible();
		await expect(page.locator('[data-funnel]')).toContainText('first full shift');
		await expect(page.locator('[data-guardrails]')).toContainText('Reached the daily cap');
		// what the page shows (innerText: the hydration script carries the viewer's own session, which is not on the page)
		const text = await page.locator('body').innerText();
		expect(text).not.toContain(e.handle);
		expect(text).not.toMatch(/@r4Z_/i);
		await page.screenshot({ path: path.join(ROOT, '.qa/r4/Z/admin-retention.png'), fullPage: true });
		await page.goto('/admin');
		await expect(page.locator('[data-tab-retention]')).toBeVisible();
	} finally {
		q(`update users set is_admin=0 where id=${e.userId}`);
		await ctx.close();
	}
});
