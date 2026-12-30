import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { devSet, dismissToasts, openSheet, ROOT, settle, signup, uniqueHandle, waitForToast } from './helpers';

/**
 * Three UX dead ends on a phone (fix3), at 390 x 844:
 *  1. the "Vibes N: too low for work" banner and the workbar's "Vibes N, need 30 to face work" button open "Lift your
 *     vibes", with the engine's real ways, each with its cost and effect;
 *  2. a casino spin with the age question unanswered is refused with a tap-to-answer toast; answering opens the question
 *     right there and the refused spin goes through;
 *  3. a pending event (the ringing phone) shows over an interior, can be answered there, and its refusal toast opens it.
 */
const SHOTS = path.join(ROOT, '.qa/fix3');
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('e2e35');
/** a Lagos street event whose first option is free of any choice cost beyond cash (see config.ts EVENTS 'police') */
const EVENT = JSON.stringify({ key: 'police', text: 'Police stop at Ojota. "Wetin you carry?"', askNaira: 0, options: [{ key: 'pay', label: 'Pay ₦5,000 "for the boys"' }], at: Date.now() });

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
	page = await ctx.newPage();
	await signup(page, handle);
});
test.afterAll(async () => {
	await ctx?.close();
});

async function openMap() {
	await page.goto('/play');
	await page.locator('[data-hud-pill]').waitFor({ timeout: 30_000 });
	await settle(page);
}

test('the vibes banner and the workbar open "Lift your vibes", with the real ways, costs and effects', async () => {
	devSet(handle, 'vibes=15', 'cash=50000', 'energy=100', 'belle=80', 'pendingEvent=null', 'at=home', 'job=pos', 'jobLevel=1', 'shift=null');
	await openMap();
	const banner = page.locator('[data-vibes-banner]');
	await expect(banner).toContainText(/Vibes \d+: too low for work/);
	await expect(banner).toContainText(/Lift them/);
	await banner.click();
	const sheet = page.locator('[data-vibes-sheet]');
	await expect(sheet).toBeVisible();
	await expect(page.getByRole('dialog').getByRole('heading', { name: 'Lift your vibes' })).toBeVisible();
	// free: call home (from anywhere, +3 vibes, −12 pressure); eating and a night out need a trip, each with its price and effect
	const call = sheet.locator('[data-vibes-row="call"]');
	await expect(call).toContainText(/free · \+3✨ · −12📞 · from anywhere/);
	await expect(sheet.locator('[data-vibes-go]').first()).toBeVisible();
	await expect(sheet).toContainText(/₦[\d,]+ · \+\d+✨ \+\d+🍲/);
	await page.screenshot({ path: path.join(SHOTS, 'vibes-sheet.png') });
	// a button that does it: the call runs the engine's own action (Mummy picks up) and the sheet closes
	await call.locator('[data-vibes-do="call"]').click();
	await waitForToast(page, /Call Mummy/, 30_000);
	await expect(sheet).toBeHidden();
	await dismissToasts(page);
	// travel goes through the existing place card and its Go
	await page.locator('[data-vibes-banner]').click();
	await sheet.locator('[data-vibes-go]').first().click();
	await expect(sheet).toBeHidden();
	await expect(page.locator('[data-place-card]')).toBeVisible({ timeout: 15_000 });
	// the workbar button opens the same sheet
	devSet(handle, 'vibes=12');
	await openMap();
	const fix = page.locator('[data-work-fix="vibes"]');
	await expect(fix).toContainText(/Vibes \d+, need 30 to face work/);
	await fix.click();
	await expect(sheet).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(sheet).toBeHidden();
});

test('a spin without the age answer offers the question; answering sends the spin through', async () => {
	devSet(handle, 'cooldowns.adultAt=null', 'vibes=70', 'cash=50000', 'energy=100', 'belle=80', 'pendingEvent=null', 'at=home', 'shift=null');
	await openMap();
	await expect(page.locator('[data-age-banner]')).toBeVisible();
	const dlg = await openSheet(page, 'Gold Cowrie Casino');
	await dlg.getByLabel('Stake', { exact: true }).fill('1000');
	await dlg.getByRole('button', { name: 'Spin', exact: true }).click();
	// the refusal says what to do, and tapping it opens the question right there
	const refusal = page.locator('.toast', { hasText: 'Answer the age question' });
	await expect(refusal).toBeVisible({ timeout: 30_000 });
	await expect(refusal).toContainText(/18 and over/);
	await refusal.click();
	const form = page.locator('[data-age-check]');
	await expect(form).toBeVisible();
	await page.screenshot({ path: path.join(SHOTS, 'age-sheet.png') });
	await form.locator('input[name="year"]').fill('1990');
	await form.getByRole('button', { name: /Save/ }).click();
	await expect(form).toHaveCount(0, { timeout: 15_000 });
	// back in what they were doing: the refused spin is sent again and lands
	await waitForToast(page, /Red! \+₦2,000|Black\. ₦1,000 gone/, 60_000);
	await expect(page.locator('[data-age-banner]')).toHaveCount(0);
});

test('a pending event shows over an interior, answers there, and its refusal toast opens it', async () => {
	test.setTimeout(300_000);
	devSet(handle, 'cooldowns.adultAt=0', 'vibes=70', 'cash=50000', 'energy=100', 'belle=80', 'shift=null', 'at=buka', `pendingEvent=json:${EVENT}`);
	await page.goto('/play?open=buka');
	await expect(page.locator('.venue-stage')).toBeVisible({ timeout: 180_000 });
	await settle(page);
	// the event card lives on the map only: over the interior the chip stands in for it
	const chip = page.locator('[data-event-chip]');
	await expect(chip).toBeVisible({ timeout: 30_000 });
	await page.screenshot({ path: path.join(SHOTS, 'event-chip-over-interior.png') });
	// the refusal toast ("Your phone is ringing. Deal with it first.") is a tap that opens the event
	await page.evaluate(() => window.dispatchEvent(new CustomEvent('japa:toast', { detail: { kind: 'bad', text: 'Your phone is ringing. Deal with it first.' } })));
	const refusal = page.locator('.toast', { hasText: 'Your phone is ringing' });
	await expect(refusal).toContainText(/Answer your phone/);
	await refusal.click();
	const sheet = page.locator('[data-event-sheet]');
	await expect(sheet).toBeVisible();
	await expect(sheet).toContainText('Police stop at Ojota');
	await page.screenshot({ path: path.join(SHOTS, 'event-sheet-over-interior.png') });
	await sheet.getByRole('button', { name: /Pay ₦5,000/ }).click();
	await expect(sheet).toBeHidden({ timeout: 20_000 });
	await expect(chip).toHaveCount(0, { timeout: 20_000 });
	await expect(page.locator('.venue-stage')).toBeVisible();
});
