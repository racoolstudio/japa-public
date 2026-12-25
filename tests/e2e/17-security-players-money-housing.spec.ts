import { expect, test, type BrowserContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, uniqueHandle } from './helpers';

/**
 * Security audit, players-money-housing package (ECON-1/AUTHZ-2, AUTHZ-3, ECON-4, PROP-1) against the dev server
 * (TIME_SCALE=2000, so 3 days is ~130 s; dev skips email verification like the boards do). Accounts are made over HTTP,
 * aged and given "earned" cash with sqlite (as scripts/dev-set.ts does), and the browser gets the session cookie.
 * - a new account cannot send money; an aged one cannot send its starting gift, only what it earned, up to N500k a day
 * - a player who blocked you takes no money from you; P2P money is not "sent home"; a life that just sent cannot restart
 * - PROP-1: a house's unpaid refund to old tenants shows on Houses, blocks sending, and "Pay them" clears it
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const num = (h: string, p: string) => Number(q(`select json_extract(state,'${p}') from players where lower(handle)=lower('${h}')`));

async function account(prefix: string) {
	const handle = uniqueHandle(prefix);
	const f = new URLSearchParams({ handle, email: `${handle}@example.test`, password: 'e2e-pass-1234', city: 'lagos', dream: 'uk', birthYear: '1992' });
	f.append('trait', 'hustler');
	f.append('trait', 'bookworm');
	const r = await fetch(`${BASE}/signup`, { method: 'POST', body: f, headers: { origin: BASE, 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'manual' });
	const sid = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => /_sid=/.test(c));
	if (!sid) throw new Error(`signup ${handle}: ${r.status}`);
	q(`update players set state=json_set(state,'$.pendingEvent',json('null')) where lower(handle)=lower('${handle}')`);
	return { handle, cookie: sid };
}
/** the account (and its life) as if made `ms` real ms ago */
function age(h: string, ms: number) {
	q(`update users set created_at = created_at - ${ms} where lower(handle)=lower('${h}')`);
	q(`update players set created_at = created_at - ${ms}, state=json_set(state,'$.createdAt',json_extract(state,'$.createdAt') - ${ms}) where lower(handle)=lower('${h}')`);
}
/** cash on top of the starting gift, as a shift or a sale would add it (naira) */
function earn(h: string, naira: number) {
	q(`update players set state=json_set(state,'$.cash',json_extract(state,'$.cash') + ${naira * 100}) where lower(handle)=lower('${h}')`);
}
async function post(cookie: string, action: string, fields: Record<string, string>) {
	const r = await fetch(`${BASE}/play?/${action}`, { method: 'POST', body: new URLSearchParams(fields), headers: { origin: BASE, cookie, 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json' } });
	const j = (await r.json()) as { type: string; data?: string };
	return { failed: j.type === 'failure', text: j.data ?? '' };
}
async function asBrowser(ctx: BrowserContext, cookie: string) {
	const [name, value] = cookie.split('=');
	await ctx.addCookies([{ name, value, url: BASE }]);
}

test('money between players: new accounts wait, gifts stay, earned money goes (capped), blocks and restarts hold', async () => {
	test.setTimeout(120_000);
	const a = await account('pmA');
	const b = await account('pmB');
	// a brand-new account
	let r = await post(a.cookie, 'send', { to: b.handle, amount: '5000' });
	expect(r.failed, r.text).toBe(true);
	expect(r.text).toMatch(/New accounts cannot send money/);
	// three days on (÷ TIME_SCALE): the starting cash and today's blessing are gifts
	age(a.handle, 200_000);
	expect((await post(a.cookie, 'act', { type: 'daily' })).failed).toBe(false);
	r = await post(a.cookie, 'send', { to: b.handle, amount: '5000' });
	expect(r.failed, r.text).toBe(true);
	expect(r.text).toMatch(/None of your money is yours to send yet/);
	// what it earns on top goes through, 2 % fee, and is not "sent home"
	earn(a.handle, 300_000);
	const b0 = num(b.handle, '$.cash');
	r = await post(a.cookie, 'send', { to: b.handle, amount: '100000' });
	expect(r.failed, r.text).toBe(false);
	expect(num(b.handle, '$.cash') - b0).toBe(9_800_000);
	expect(num(a.handle, '$.sentHomeNaira')).toBe(0);
	// the daily cap: N500k a rolling day
	earn(a.handle, 1_000_000);
	r = await post(a.cookie, 'send', { to: b.handle, amount: '450000' });
	expect(r.failed, r.text).toBe(true);
	expect(r.text).toMatch(/more today/);
	// a life that just sent money cannot start over at once (the money would come back to the fresh start)
	r = await post(a.cookie, 'newLife', { sure: '1' });
	expect(r.failed, r.text).toBe(true);
	expect(r.text).toMatch(/sent money to another player recently/);
	// B blocks A: A's money is refused
	const blk = await fetch(`${BASE}/api/chat/block`, { method: 'POST', headers: { cookie: b.cookie, origin: BASE, 'content-type': 'application/json' }, body: JSON.stringify({ handle: a.handle, on: true }) });
	expect(blk.status).toBe(200);
	r = await post(a.cookie, 'send', { to: b.handle, amount: '1000' });
	expect(r.failed, r.text).toBe(true);
	expect(r.text).toMatch(/not taking money from you/);
});

test('PROP-1: an advance you could not refund is a debt: Houses shows it, sending waits, "Pay them" clears it', async ({ browser }) => {
	test.setTimeout(120_000);
	const a = await account('pmH');
	const b = await account('pmI');
	age(a.handle, 200_000);
	earn(a.handle, 200_000);
	const now = Date.now();
	const house = {
		id: 1, key: 'lagos.yaba', city: 'lagos', area: 'yaba', shell: 'selfcon', cur: 'NGN', boughtAt: now - 86_400_000, paid: 170_000_000, from: null, title: 'deed', titleReadyAt: null,
		use: 'vacant', condition: 60, units: [{ label: 'The self-con', tenant: null }], ask: 100, rules: [], manager: 'agent', managerSince: now, listing: null, draw: { week: 0, k: 0 },
		applicants: [], room: null, sign: false, meters: false, dues: 0, owedTenants: 5_600_000, mark: 0, markAt: now, ledger: []
	};
	q(`update players set state=json_set(state,'$.props',json('${JSON.stringify([house])}'),'$.nextPropId',2) where lower(handle)=lower('${a.handle}')`);
	const r = await post(a.cookie, 'send', { to: b.handle, amount: '1000' });
	expect(r.failed, r.text).toBe(true);
	expect(r.text).toMatch(/owe your old tenants ₦56,000/);
	const ctx = await browser.newContext();
	try {
		await asBrowser(ctx, a.cookie);
		const page = await ctx.newPage();
		await page.goto('/play/houses');
		await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
		await page.locator('[data-tab="mine"]').click();
		const owed = page.locator('[data-owed-tenants]').first();
		await expect(owed).toContainText('₦56,000 owed');
		const cash0 = num(a.handle, '$.cash');
		await page.getByRole('button', { name: 'Pay them' }).first().click();
		await expect.poll(() => num(a.handle, '$.props[0].owedTenants'), { timeout: 15_000 }).toBe(0);
		expect(cash0 - num(a.handle, '$.cash')).toBe(5_600_000);
	} finally {
		await ctx.close();
	}
	const again = await post(a.cookie, 'send', { to: b.handle, amount: '1000' });
	expect(again.failed, again.text).toBe(false);
});

test('ECON-1 gift-lock leak: furniture bought with gift money and sold back stays a gift; earned money still goes', async () => {
	test.setTimeout(120_000);
	const a = await account('pmG');
	const b = await account('pmJ');
	age(a.handle, 200_000);
	// the whole purse is a gift, as a trust-fund start is
	q(`update players set state=json_set(state,'$.cash',60000000,'$.giftLock',60000000) where lower(handle)=lower('${a.handle}')`);
	// a room first (squatters have nowhere to put a sofa): rent is spent gift, so the lock follows it down
	let r = await post(a.cookie, 'act', { type: 'move', key: 'selfcon', agent: 'verified', go: 'auto' });
	expect(r.failed, r.text).toBe(false);
	r = await post(a.cookie, 'act', { type: 'buyFurniture', key: 'sofa', go: 'auto' });
	expect(r.failed, r.text).toBe(false);
	const id = Number(q(`select json_extract(value,'$.id') from players, json_each(json_extract(state,'$.pieces')) where lower(handle)=lower('${a.handle}') and json_extract(value,'$.key')='sofa' and json_extract(value,'$.paid') > 0 limit 1`));
	expect(id).toBeGreaterThan(0);
	r = await post(a.cookie, 'act', { type: 'homeSell', id: String(id), go: 'auto' });
	expect(r.failed, r.text).toBe(false);
	// the resale cash came from the gift: still not sendable
	r = await post(a.cookie, 'send', { to: b.handle, amount: '50000' });
	expect(r.failed, r.text).toBe(true);
	expect(r.text).toMatch(/None of your money is yours to send yet/);
	// what it earns on top still goes
	earn(a.handle, 100_000);
	r = await post(a.cookie, 'send', { to: b.handle, amount: '50000' });
	expect(r.failed, r.text).toBe(false);
});
