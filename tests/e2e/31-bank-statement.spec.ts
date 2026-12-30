import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { devSet, mobileAudit, noVerifyBanner, PASSWORD, ROOT, settle, uniqueHandle, type AuditResult } from './helpers';

/**
 * The bank statement and proof of funds, as a player sees them at 412 × 915 (the Phone's bank, the printed card, the visa
 * desk). The ledger and the funds rule are builder L's (src/lib/server/ledger.ts, src/lib/game/funds.ts); this spec checks
 * what the screens say about them:
 *  1. pay, food, rent and a transfer are on the statement, each with its kind, and the running balance adds up row to row
 *     and ends at the balance on the card above it;
 *  2. the In / Out / All filters and the Savings view, and a deposit made in the phone shows up as a savings row;
 *  3. Print statement makes the stamped card of the last 28 days of savings (its numbers match the rows), the print frame
 *     gets the picture, Save picture downloads it, and Escape closes the card before the app;
 *  4. the visa desk shows how many days the savings have been held and what is missing, before any fee: short of money,
 *     holding (a UK hold counts up on screen), and ready; and a refused apply takes no fee;
 *  5. a big deposit of money another player sent you, inside the statement window, is flagged on the desk and in the bank,
 *     and applying anyway is refused for deception.
 * Setup is over HTTP (signup, dev:set, game actions); everything about the statement is read off the real screens.
 * Screenshots go to .qa/bank/U/shots.
 */
test.describe.configure({ mode: 'serial' });

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const SHOTS = path.join(ROOT, '.qa/bank/U/shots');
mkdirSync(SHOTS, { recursive: true });
const VIEW = { width: 412, height: 915 };
const A = uniqueHandle('bankU');
const D = uniqueHandle('bankU');

let ctxA: BrowserContext;
let ctxD: BrowserContext;
let pageA: Page;
let pageD: Page;

const FORM = { Origin: BASE, 'Content-Type': 'application/x-www-form-urlencoded' };
const form = (o: Record<string, string | string[]>) => {
	const p = new URLSearchParams();
	for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
	return p.toString();
};

interface Row { id: number; gameAt: number; amount: number; dCash: number; dSavings: number; cash: number; savings: number; kind: string; label: string; who: string | null }
interface Bank { now: number; timeScale: number; cash: number; savings: number; rows: Row[]; more: boolean; opening: { cash: number; savings: number } | null; pof: { need: number; heldDays: number; holdDays: number; blocked: boolean; lump: unknown; ok: boolean } | null }

async function signupHttp(ctx: BrowserContext, handle: string) {
	const r = await ctx.request.post('/signup', { headers: { ...FORM, Accept: 'text/html' }, data: form({ handle, email: `${handle}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', trait: ['hustler', 'lazybone'], birthYear: '1994' }), maxRedirects: 0 });
	expect(r.status(), await r.text()).toBe(303);
}
/** a game action over HTTP, the way the page's own forms post it: { ok, text } (text carries the refusal's words) */
async function act(ctx: BrowserContext, fields: Record<string, string>, route = '/play?/act') {
	const r = await ctx.request.post(route, { headers: { ...FORM, 'x-sveltekit-action': 'true' }, data: form(fields) });
	const j = (await r.json()) as { type: string; data?: unknown };
	return { ok: j.type === 'success', text: String(j.data ?? '') };
}
async function bank(ctx: BrowserContext, days = 30): Promise<Bank> {
	const r = await ctx.request.get(`/api/bank?days=${days}`);
	expect(r.status()).toBe(200);
	return (await r.json()) as Bank;
}
/** the naira on screen: ₦2,950,000 (kobo in, whole naira out, like fmtMoney) */
const naira = (minor: number) => `₦${Math.round(minor / 100).toLocaleString('en-NG')}`;
const digits = (s: string) => Number(s.replace(/[^0-9]/g, ''));
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });

/** the audit of the phone screen: nothing under 44 × 44, no text cut, no sideways scroll */
function problems(a: AuditResult): string[] {
	const out: string[] = [];
	if (a.scrollW > a.innerW) out.push(`horizontal scroll ${a.scrollW} > ${a.innerW}`);
	for (const s of a.small) out.push(`control under 44x44: ${s.what} ${s.w}x${s.h} "${s.text ?? ''}"`);
	for (const s of a.clipped) out.push(`text out of its box by ${s.h}px: ${s.what} "${s.text ?? ''}"`);
	for (const s of a.cut) out.push(`past the screen edge: ${s.what} "${s.text ?? ''}"`);
	return out;
}

/** opens the Phone on its home grid, once the page has hydrated (the japa:phone event is heard only then), then the Bank tile */
async function openBank(page: Page) {
	await page.goto('/play/me');
	await expect
		.poll(
			async () => {
				await page.evaluate(() => window.dispatchEvent(new CustomEvent('japa:phone', { detail: {} })));
				return page.locator('.phone').isVisible();
			},
			{ timeout: 40_000, intervals: [500] }
		)
		.toBe(true);
	// the phone may remember a screen from before; start from its home
	if (await page.locator('.phone .shead').isVisible()) await page.locator('.phone .back').click();
	await page.locator('.phone .app', { hasText: 'Bank' }).click();
	await expect(page.locator('[data-statement]')).toBeVisible();
	await expect(page.locator('[data-statement-rows], [data-statement-empty]').first()).toBeVisible({ timeout: 20_000 });
}
async function closePhone(page: Page) {
	await page.locator('.phone-close').click();
	await expect(page.locator('.phone')).toBeHidden();
}
/** the Japa desk with its plan card up; the little globe builds on the CPU, so let the page settle before tapping */
async function desk(page: Page) {
	await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
	await page.goto('/play/japa');
	await expect(page.locator('[data-pof-step]')).toBeVisible({ timeout: 40_000 });
	await settle(page);
}
/** scrolls so `target` sits just under the HUD, for a screenshot of the step the player is reading */
async function showAt(page: Page, target: string, offset = 70) {
	await page.evaluate(
		({ sel, off }) => {
			const el = document.querySelector(sel);
			if (el) scrollTo(0, el.getBoundingClientRect().top + scrollY - off);
		},
		{ sel: target, off: offset }
	);
	await page.waitForTimeout(300);
}
const applyButton = (page: Page) => page.getByRole('button', { name: /^Apply · / });

/** the visible statement rows, newest first, as the page holds them */
async function rowsOnScreen(page: Page) {
	return page.locator('[data-tx-kind]').evaluateAll((els) =>
		els.map((e) => ({ kind: e.getAttribute('data-tx-kind') ?? '', amount: Number(e.getAttribute('data-tx-amount')), bal: Number(e.getAttribute('data-tx-balance')), text: (e.textContent ?? '').replace(/\s+/g, ' ').trim() }))
	);
}

test.beforeAll(async ({ browser }) => {
	ctxA = await browser.newContext({ viewport: VIEW, baseURL: BASE, acceptDownloads: true });
	ctxD = await browser.newContext({ viewport: VIEW, baseURL: BASE });
	pageA = await ctxA.newPage();
	pageD = await ctxD.newPage();
	await noVerifyBanner(pageA);
	await noVerifyBanner(pageD);
});
test.afterAll(async () => {
	await ctxA?.close();
	await ctxD?.close();
});

test('pay, food, rent and a transfer are on the statement, and the running balance adds up', async () => {
	test.setTimeout(300_000);
	await signupHttp(ctxA, A);
	await signupHttp(ctxD, D);
	// a verified account, old enough to send money, with cash to spend; no event waiting on the phone
	devSet(A, 'verify=1', 'userAge=100', 'cash=3000000', 'energy=100', 'pendingEvent=null');
	devSet(D, 'verify=1', 'userAge=100');
	// pay: the POS job at Ojuelegba, one shift (it ends a few seconds later at this server's clock)
	let r = await act(ctxA, { type: 'takeJob', key: 'pos' });
	expect(r.ok, r.text).toBe(true);
	r = await act(ctxA, { type: 'work', go: 'auto', to: 'ojuelegba' });
	expect(r.ok, r.text).toBe(true);
	// food: suya at Ojuelegba
	r = await act(ctxA, { type: 'eat', key: 'suya', go: 'auto', to: 'ojuelegba' });
	expect(r.ok, r.text).toBe(true);
	await expect.poll(async () => (await bank(ctxA)).rows.some((x) => x.kind === 'pay'), { timeout: 90_000, intervals: [1500] }).toBe(true);
	// rent: a room in Mushin, from home
	devSet(A, 'at=home', 'energy=100');
	r = await act(ctxA, { type: 'move', key: 'facemeface' });
	expect(r.ok, r.text).toBe(true);
	// a transfer to the other player (2 % fee on top)
	r = await act(ctxA, { to: D, amount: '20000' }, '/play/me?/send');
	expect(r.ok, r.text).toBe(true);
	const api = await bank(ctxA);
	for (const k of ['pay', 'food', 'rent', 'transferOut', 'fee']) expect(api.rows.map((x) => x.kind), `a ${k} row in the ledger`).toContain(k);

	await openBank(pageA);
	await expect(pageA.locator('[data-bank]')).toBeVisible();
	// the rows on screen: each kind is there, the transfer names the other player
	const seen = await rowsOnScreen(pageA);
	for (const k of ['pay', 'food', 'rent', 'transferOut']) expect(seen.map((x) => x.kind), `a ${k} row on the statement`).toContain(k);
	expect(seen.find((x) => x.kind === 'transferOut')!.text).toContain(`@${D}`);
	expect(seen.find((x) => x.kind === 'pay')!.amount).toBeGreaterThan(0);
	expect(seen.find((x) => x.kind === 'food')!.amount).toBeLessThan(0);
	expect(seen.find((x) => x.kind === 'rent')!.amount).toBeLessThan(0);
	// the running balance: every row's balance is the next older row's plus its own change, and the newest is today's total
	await expect(pageA.locator('[data-show-more]')).toHaveCount(0);
	for (let i = 0; i < seen.length - 1; i++) expect(seen[i].bal - seen[i].amount, `row ${i} (${seen[i].kind}) follows row ${i + 1}`).toBe(seen[i + 1].bal);
	const now = await bank(ctxA);
	expect(seen[0].bal).toBe(now.cash + now.savings);
	await expect(pageA.locator('[data-balance-total]')).toHaveText(naira(now.cash + now.savings));
	await expect(pageA.locator('[data-balance-cash]')).toHaveText(naira(now.cash));
	// the oldest row's balance, less its own change, is the balance at the start of the period shown
	const open = await pageA.locator('[data-statement-open]').innerText();
	expect(digits(open) * 100).toBe(seen[seen.length - 1].bal - seen[seen.length - 1].amount);
	// the In and Out chips add up the rows on screen
	const inn = seen.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0);
	const out = -seen.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0);
	await expect(pageA.locator('[data-sum-in]')).toHaveText(`+${naira(inn)}`);
	await expect(pageA.locator('[data-sum-out]')).toHaveText(`−${naira(out)}`);
	// the chart is there with a reading for screen readers
	await expect(pageA.locator('[data-balance-chart]')).toHaveAttribute('aria-label', /Cash and savings balance/);
	await shot(pageA, 'spec-bank-top');
	const body = pageA.locator('.phone .sbody');
	await body.evaluate((el) => (el.scrollTop = 560));
	await pageA.waitForTimeout(300);
	await shot(pageA, 'spec-bank-list');
	const bad = [...problems(await mobileAudit(pageA))];
	await body.evaluate((el) => (el.scrollTop = 0));
	bad.push(...problems(await mobileAudit(pageA)));
	expect(bad, 'the bank screen at 412x915').toEqual([]);
});

test('filters: all, in, out; a deposit made in the phone shows as a savings row', async () => {
	test.setTimeout(120_000);
	const phone = pageA.locator('.phone');
	await expect(phone).toBeVisible();
	const all = await rowsOnScreen(pageA);
	const sums = [await pageA.locator('[data-sum-in]').innerText(), await pageA.locator('[data-sum-out]').innerText()];
	await pageA.locator('[data-filter="in"]').click();
	const ins = await rowsOnScreen(pageA);
	expect(ins.length).toBeGreaterThan(0);
	expect(ins.every((x) => x.amount > 0)).toBe(true);
	expect(ins.map((x) => x.kind)).toContain('pay');
	expect(ins.map((x) => x.kind)).not.toContain('food');
	await pageA.locator('[data-filter="out"]').click();
	const outs = await rowsOnScreen(pageA);
	expect(outs.length).toBeGreaterThan(0);
	expect(outs.every((x) => x.amount < 0)).toBe(true);
	expect(outs.map((x) => x.kind)).toEqual(expect.arrayContaining(['food', 'rent', 'transferOut']));
	await shot(pageA, 'spec-bank-out');
	// the chips keep the period's totals whichever filter is on
	expect([await pageA.locator('[data-sum-in]').innerText(), await pageA.locator('[data-sum-out]').innerText()]).toEqual(sums);
	await pageA.locator('[data-filter="all"]').click();
	expect((await rowsOnScreen(pageA)).length).toBe(all.length);

	// a deposit from the phone: the statement refreshes itself
	await phone.getByLabel('Deposit amount').fill('400000');
	await phone.getByRole('button', { name: 'Deposit', exact: true }).click();
	await expect(phone.locator('[data-tx-kind="deposit"]')).toHaveCount(1, { timeout: 20_000 });
	const dep = await rowsOnScreen(pageA);
	const row = dep.find((x) => x.kind === 'deposit')!;
	// cash to savings: no change to what you own, so it is a row of nothing in the total view, and not money in or out
	expect(row.amount).toBe(0);
	await pageA.locator('[data-filter="in"]').click();
	expect((await rowsOnScreen(pageA)).map((x) => x.kind)).not.toContain('deposit');
	await pageA.locator('[data-filter="all"]').click();
	await expect(phone.locator('[data-balance-savings]')).toHaveText(naira(40_000_000));
	// the savings view: only rows that moved savings, with the savings balance after each; the deposit is money in
	await pageA.locator('[data-mode="savings"]').click();
	const sav = await rowsOnScreen(pageA);
	expect(sav.length).toBeGreaterThan(0);
	expect(sav.map((x) => x.kind)).toContain('deposit');
	expect(sav.find((x) => x.kind === 'deposit')!.amount).toBe(40_000_000);
	expect(sav.find((x) => x.kind === 'deposit')!.bal).toBe(40_000_000);
	for (let i = 0; i < sav.length - 1; i++) expect(sav[i].bal - sav[i].amount).toBe(sav[i + 1].bal);
	await expect(pageA.locator('[data-balance-chart]')).toHaveAttribute('aria-label', /Savings balance/);
	await pageA.locator('.phone .sbody').evaluate((el) => (el.scrollTop = 480));
	await pageA.waitForTimeout(250);
	await shot(pageA, 'spec-bank-savings');
	await pageA.locator('[data-range="90"]').click();
	await expect(pageA.locator('[data-range="90"]')).toHaveAttribute('aria-pressed', 'true');
	await expect(phone.locator('[data-statement-rows]')).toBeVisible();
	await pageA.locator('[data-range="30"]').click();
	await pageA.locator('[data-mode="total"]').click();
});

test('Print statement: the stamped card of the last 28 days of savings', async () => {
	test.setTimeout(120_000);
	const phone = pageA.locator('.phone');
	await pageA.locator('.phone .sbody').evaluate((el) => (el.scrollTop = 0));
	await phone.locator('[data-print-statement]').click();
	const card = phone.locator('[data-statement-card]');
	await expect(card).toBeVisible({ timeout: 30_000 });
	const img = card.locator('img.paper');
	await expect(img).toBeVisible();
	await expect.poll(() => img.evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(1200);
	const api = await bank(ctxA);
	const since = api.now - (28 * 86_400_000) / api.timeScale;
	const moved = api.rows.filter((r) => r.gameAt >= since && r.dSavings !== 0);
	const n = (a: string) => card.getAttribute(a).then((v) => Number(v));
	// the card is the savings rows of the last 28 days: its lines, opening, closing, in, out and lowest come from them
	expect(await n('data-card-days')).toBe(28);
	expect(await n('data-card-lines')).toBe(moved.length);
	expect(moved.length).toBeGreaterThan(0);
	const closing = await n('data-card-closing');
	const opening = await n('data-card-opening');
	expect(closing).toBe(api.savings);
	expect(opening).toBe(moved[moved.length - 1].savings - moved[moved.length - 1].dSavings);
	expect((await n('data-card-in')) - (await n('data-card-out'))).toBe(closing - opening);
	expect(await n('data-card-lowest')).toBe(Math.min(opening, ...moved.map((r) => r.savings), closing));
	const alt = (await img.getAttribute('alt')) ?? '';
	expect(alt).toContain(`@${A}`);
	expect(alt).toContain(`closing balance ${naira(closing)}`);
	expect(alt).toContain('Stamped by the Bank of Your Dreams');
	// the picture itself, for a look
	const src = await img.getAttribute('src');
	writeFileSync(path.join(SHOTS, 'spec-card-full.png'), Buffer.from(String(src).split(',')[1], 'base64'));
	await shot(pageA, 'spec-bank-card');
	const bad = problems(await mobileAudit(pageA));
	expect(bad, 'the printed statement screen at 412x915').toEqual([]);

	// Print puts the picture in a print frame; Save picture downloads it
	await pageA.evaluate(() => {
		const w = window as unknown as { __frames: string[] };
		w.__frames = [];
		new MutationObserver((ms) => {
			for (const m of ms) for (const nd of m.addedNodes) if (nd instanceof HTMLIFrameElement) w.__frames.push(nd.srcdoc);
		}).observe(document.body, { childList: true });
	});
	await card.locator('[data-print-card]').click();
	await expect.poll(() => pageA.evaluate(() => (window as unknown as { __frames: string[] }).__frames.length)).toBe(1);
	const doc = await pageA.evaluate(() => (window as unknown as { __frames: string[] }).__frames[0]);
	expect(doc).toMatch(/<img [^>]*src="data:image\/(png|jpeg);base64,/);
	expect(doc).toContain('@page');
	const [dl] = await Promise.all([pageA.waitForEvent('download'), card.locator('[data-save-card]').click()]);
	expect(dl.suggestedFilename()).toMatch(new RegExp(`^japa-statement-${A}-\\d{4}-\\d{2}-\\d{2}\\.(png|jpg)$`));
	// Escape closes the card first, and the bank stays open under it
	await pageA.keyboard.press('Escape');
	await expect(card).toBeHidden();
	await expect(phone.locator('[data-statement]')).toBeVisible();
	await closePhone(pageA);
});

test('the visa desk: short of money, then holding, then ready; a refused apply takes no fee', async () => {
	test.setTimeout(420_000);
	// a UK study plan with the offer and the deposit done, a passport and enough English: only the money is left
	const r = await act(ctxA, { type: 'choosePlan', dest: 'uk', route: 'study' });
	expect(r.ok, r.text).toBe(true);
	devSet(A, 'english=70', 'passport=ok', 'energy=100', 'plan.hasOffer=true', 'plan.depositPaid=true', 'cash=9000000', 'savings=100000');
	await desk(pageA);
	// short: the savings are far under the amount, and the desk says so before the button
	const step = pageA.locator('[data-pof-step]');
	await expect(step).toContainText('Proof of funds in savings');
	await expect(step.locator('[data-pof-have]')).toContainText('You have ₦100,000 saved');
	await expect(step.locator('[data-pof-hold]')).toContainText(/Held 0 of 7 days/);
	await expect(step.locator('[data-pof-missing]').first()).toContainText(/You need ₦[\d,]+ in savings, not cash/);
	await expect(pageA.locator('[data-visa-blocked]')).toContainText(/Not yet: save ₦[\d,]+ more, then hold it 7 days\./);
	await expect(applyButton(pageA)).toBeDisabled();
	await showAt(pageA, '[data-pof-step]');
	await shot(pageA, 'spec-visa-short');
	// a refused apply takes no fee: post it anyway, the server refuses in the same words and the money does not move
	const before = await bank(ctxA);
	const tried = await act(ctxA, { type: 'applyVisa' });
	expect(tried.ok).toBe(false);
	expect(tried.text).toMatch(/Proof of funds/);
	const after = await bank(ctxA);
	expect(after.cash).toBe(before.cash);
	expect(after.savings).toBe(before.savings);
	expect(after.rows.some((x) => /Visa fee/.test(x.label))).toBe(false);

	// holding: the money is in savings but only since now (a UK hold of 7 days is about 5 minutes on this clock)
	devSet(A, 'savings=3600000', 'funds=json:null');
	const first = await bank(ctxA);
	expect(first.pof?.blocked).toBe(true);
	await desk(pageA);
	await expect(pageA.locator('[data-pof-hold]')).toContainText(/Held [0-9.]+ of 7 days/);
	const held0 = Number(await pageA.locator('[data-pof-hold]').getAttribute('data-pof-held'));
	expect(held0).toBeLessThan(2);
	await expect(pageA.locator('[data-pof-missing]').first()).toContainText(/Keep at least ₦[\d,]+ in savings until/);
	await expect(applyButton(pageA)).toBeDisabled();
	// a minute later the days held have gone up on their own, the desk counts while it is open
	await pageA.waitForTimeout(45_000);
	await expect.poll(async () => Number(await pageA.locator('[data-pof-hold]').getAttribute('data-pof-held')), { timeout: 20_000 }).toBeGreaterThan(held0 + 0.3);
	const held1 = Number(await pageA.locator('[data-pof-hold]').getAttribute('data-pof-held'));
	expect(held1).toBeLessThan(7);
	await expect(applyButton(pageA)).toBeDisabled();
	await expect(pageA.locator('[data-visa-blocked]')).toContainText(/Not yet: [0-9.]+ of 7 days held, ready in/);
	await showAt(pageA, '[data-pof-step]');
	await shot(pageA, 'spec-visa-holding');
	// the phone's bank says the same
	await pageA.getByRole('button', { name: /See your statement/ }).click();
	await expect(pageA.locator('.phone [data-pof-card]')).toBeVisible();
	await expect(pageA.locator('.phone [data-pof-card]')).toContainText(/of 7 days held/);
	await shot(pageA, 'spec-bank-pof');
	await closePhone(pageA);

	// ready: held the whole time (dev:set backdates it)
	devSet(A, 'savings=3600000');
	await desk(pageA);
	await expect(pageA.locator('[data-pof-hold]')).toContainText(/Held 7 of 7 days/);
	await expect(pageA.locator('[data-visa-blocked]')).toHaveCount(0);
	await expect(pageA.locator('[data-pof-lump]')).toHaveCount(0);
	await expect(applyButton(pageA)).toBeEnabled();
	await showAt(pageA, '[data-pof-step]');
	await shot(pageA, 'spec-visa-ready');
	const auditBad = problems(await mobileAudit(pageA)).filter((x) => /pof|statement|Held|proof|visa/i.test(x));
	expect(auditBad, 'the proof-of-funds step at 412x915').toEqual([]);
});

test('a big deposit of other players\' money is flagged before the fee, and applying anyway is refused for deception', async () => {
	test.setTimeout(480_000);
	// D has a ready plan: a UK study offer, the deposit, the passport, and the money held the whole time
	let r = await act(ctxD, { type: 'choosePlan', dest: 'uk', route: 'study' });
	expect(r.ok, r.text).toBe(true);
	devSet(D, 'english=70', 'passport=ok', 'energy=100', 'plan.hasOffer=true', 'plan.depositPaid=true', 'cash=100000', 'savings=3600000');
	// A sends D ₦450,000 (the bank's daily cap is ₦500,000): ₦441,000 lands next to D's own ₦100,000
	devSet(A, 'cash=3000000');
	r = await act(ctxA, { to: D, amount: '450000' }, '/play/me?/send');
	expect(r.ok, r.text).toBe(true);
	const got = (await bank(ctxD)).rows.find((x) => x.kind === 'transferIn');
	expect(got, 'the transfer landed on D\'s statement').toBeTruthy();
	await openBank(pageD);
	await expect(pageD.locator('.phone [data-tx-kind="transferIn"]').first()).toContainText(`@${A}`);
	// the bank says how much of the cash is other players' money, and how much can be saved before it counts
	await expect(pageD.locator('.phone [data-loose-hint]')).toContainText(/₦441,000 of your cash was sent by other players\. Saving more than ₦100,000 counts as a deposit your pay does not explain/);
	// D saves their own ₦100,000 first: the gift in their cash does not taint it
	await pageD.locator('.phone').getByLabel('Deposit amount').fill('100000');
	await pageD.locator('.phone').getByRole('button', { name: 'Deposit', exact: true }).click();
	await expect(pageD.locator('.phone [data-tx-kind="deposit"]')).toHaveCount(1, { timeout: 20_000 });
	expect((await bank(ctxD)).pof?.lump ?? null, 'saving your own cash is not a lump sum').toBeNull();
	// then the gift itself goes into savings: that part is a lump sum
	await pageD.locator('.phone').getByLabel('Deposit amount').fill(String(got!.amount / 100));
	await pageD.locator('.phone').getByRole('button', { name: 'Deposit', exact: true }).click();
	await expect(pageD.locator('.phone [data-tx-kind="deposit"]')).toHaveCount(2, { timeout: 20_000 });
	// the bank flags it too
	await expect(pageD.locator('.phone [data-pof-card]')).toHaveAttribute('data-pof-state', 'Flagged', { timeout: 20_000 });
	await shot(pageD, 'spec-bank-flagged');
	// cash for the visa fee (all of it went into savings)
	devSet(D, 'cash=9000000');
	await closePhone(pageD);

	await desk(pageD);
	const lump = pageD.locator('[data-pof-lump]');
	await expect(lump).toBeVisible();
	await expect(lump).toContainText('Your statement will be flagged');
	await expect(lump).toContainText(`from @${A}`);
	await expect(lump).toContainText(/Your pay and sales do not explain it/);
	await expect(pageD.locator('[data-pof-lump-line]')).toContainText(/Flagged: ₦441,000 that other players sent you went into savings\. It leaves the statement on/);
	// the money is there and held, so Apply is open: the desk says plainly what it will cost
	await expect(applyButton(pageD)).toBeEnabled();
	await expect(pageD.locator('[data-pof-hold]')).toContainText(/Held 7 of 7 days/);
	await showAt(pageD, '[data-pof-step]');
	await shot(pageD, 'spec-visa-lump');
	await showAt(pageD, '[data-pof-lump]', 150);
	await shot(pageD, 'spec-visa-lump-apply');
	const feeBefore = (await bank(ctxD)).cash;
	await applyButton(pageD).click();
	await expect(pageD.getByRole('button', { name: /Tap again/ })).toBeVisible();
	await pageD.getByRole('button', { name: /Tap again/ }).click();
	await expect.poll(async () => (await bank(ctxD)).rows.some((x) => /Visa fee/.test(x.label))).toBe(true);
	expect((await bank(ctxD)).cash).toBeLessThan(feeBefore);
	// the refusal comes with the decision (about a minute on this clock): refused for deception, with the lump sum named
	await expect
		.poll(
			async () => {
				await pageD.goto('/play/me');
				return (await pageD.locator('.feed').innerText()).includes('REFUSED for deception');
			},
			{ timeout: 240_000, intervals: [8_000] }
		)
		.toBe(true);
	const feed = await pageD.locator('.feed').innerText();
	expect(feed).toMatch(/went into your savings on .* and nothing you earned or sold explains it/);
	expect(feed).toMatch(/Banned from/);
});
