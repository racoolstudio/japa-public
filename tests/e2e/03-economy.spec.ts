import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { devSet, hudCity, login, openSheet, row, signup, uniqueHandle, waitForToast } from './helpers';

/**
 * Money and things: the casino, football betting, a first car, a room and furniture,
 * a night bus to Abuja, the advertiser form, and logging back in.
 */
let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('e2ec');

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext();
	page = await ctx.newPage();
	await signup(page, handle);
});
test.afterAll(async () => {
	await ctx?.close();
});

test('casino spin with a ₦1,000 stake', async () => {
	await page.goto('/play');
	const dlg = await openSheet(page, 'Gold Cowrie Casino');
	// Wave 0.2: the card says the limits, from config: 18+, the shared ₦250k day cap, the 30-minute pause after 3 losses
	await expect(dlg.locator('[data-gamble-limits]')).toContainText(/18\+ · at most ₦250,000 down a day across the casino and JapaBet \(₦250,000 left today\) · a 30-minute pause after 3 losses in a row\./);
	await dlg.getByLabel('Stake', { exact: true }).fill('1000');
	await dlg.getByRole('button', { name: 'Spin', exact: true }).click();
	const t = await waitForToast(page, /Red! \+₦2,000|Black\. ₦1,000 gone/);
	// a loss is counted against the day's cap. From the place card the spin is go-and-do: you ride there and land in the
	// casino's interior, whose panel shows the same limits line (the card itself has closed)
	if (/gone/.test(t)) await expect(page.locator('[data-gamble-limits]').first()).toContainText('(₦249,000 left today)');
});

test('football bet is placed', async () => {
	await page.goto('/play');
	const dlg = await openSheet(page, 'Surulere stadium');
	await expect(dlg.getByText(/Today's fixtures/)).toBeVisible();
	await expect(dlg.locator('[data-gamble-limits]')).toContainText(/across the casino and JapaBet/);
	const cards = dlg.locator('.card .card').filter({ hasText: / v / });
	await expect(cards.first()).toBeVisible();
	const total = await cards.count();
	const closed = await cards.filter({ hasText: /Kicked off|You have ₦/ }).count();
	if (closed === total) {
		test.skip(true, `all ${total} fixtures are closed (kicked off or already bet on); nothing to bet on`);
	}
	const open = cards.filter({ has: page.getByLabel('Bet stake') }).first();
	await expect(open, 'an open fixture shows a stake input and odds buttons').toBeVisible();
	// pin the card by its teams so it is still the same card after the stake input disappears
	const teams = (await open.locator('p.small').first().innerText()).trim();
	const fixture = dlg.locator('.card .card').filter({ hasText: teams }).first();
	expect(teams, 'fixture shows both teams').toMatch(/^\S.+ v \S.+$/);
	await fixture.getByLabel('Bet stake').fill('1000');
	const home = fixture.getByRole('button', { name: /^Home \d/ });
	const odds = (await home.innerText()).replace(/^Home\s+/, '').trim();
	expect(Number(odds), 'home odds are a real price (≥ 1.0)').toBeGreaterThanOrEqual(1);
	await home.click();
	await waitForToast(page, /Bet placed:/);
	await expect(fixture).toContainText(new RegExp(`You have ₦1,000 on home at ${odds.replace('.', '\\.')}`));
});

test('buy a car and see it on the Me page', async () => {
	// the casino's go-and-do left you on Victoria Island: back home, where the Home menu chip is
	devSet(handle, 'cash=5000000', 'at=home');
	await page.goto('/play');
	// at home the Home chip puts you in your room (C2); the Home sheet is on its own Home menu chip
	const dlg = await openSheet(page, 'Home menu');
	await row(dlg, 'Tokunbo okada').getByRole('button', { name: 'Buy', exact: true }).click();
	await waitForToast(page, /You bought a Tokunbo okada/);
	await expect(dlg.locator('.chip.good', { hasText: 'Tokunbo okada' })).toBeVisible();
	await page.goto('/play/me');
	await expect(page.locator('.card').filter({ hasText: 'Assets' })).toContainText('Tokunbo okada');
});

test('furniture needs a room: move into a room, then buy a mattress', async () => {
	await page.goto('/play');
	const dlg = await openSheet(page, 'Home menu');
	// squatting: the shop refuses
	await row(dlg, 'Mattress on the floor').getByRole('button', { name: 'Buy', exact: true }).click();
	await waitForToast(page, /squatting/i);
	await row(dlg, 'Face-me-I-face-you').getByRole('button', { name: 'Move', exact: true }).click();
	// renting (PROPERTY-SPEC §2.1): 2 Saturdays upfront, agency, legal and a week of caution, ₦10,200 today; same toast prefix
	const moved = await waitForToast(page, /Moved to Face-me-I-face-you/);
	expect(moved, 'the face-me move costs ₦10,200 today').toMatch(/₦10,200 today/);
	await row(dlg, 'Mattress on the floor').getByRole('button', { name: 'Buy', exact: true }).click();
	await waitForToast(page, /Mattress on the floor delivered/);
	await expect(dlg.locator('.room .piece')).toHaveCount(1);
	await expect(row(dlg, 'Mattress on the floor').getByRole('button', { name: 'Owned' })).toBeDisabled();
});

test('night bus Lagos → Abuja changes the HUD chip', async () => {
	await page.goto('/play');
	await expect(hudCity(page)).toHaveText(/Lagos/);
	const dlg = await openSheet(page, 'MMIA');
	const abuja = dlg.locator('[data-travel-to="abuja"]');
	await expect(abuja).toContainText(/\bABV\b/);
	await abuja.getByRole('button', { name: /Night bus/ }).click();
	await waitForToast(page, /Night bus \(coach\) to Abuja/);
	await expect(hudCity(page)).toHaveText(/Abuja/);
	await page.goto('/play');
	await expect(hudCity(page)).toHaveText(/Abuja/);
	await expect(page.locator('.cityview .tabs')).toContainText('Nnamdi Azikiwe Airport');
});

test('advertise form submission', async () => {
	await page.goto('/advertise');
	await page.fill('#business', 'E2E Test Co');
	await page.fill('#email', `ads_${Date.now()}@example.test`);
	await page.selectOption('#slot', 'lagos_danfo');
	await page.fill('#message', 'Automated test request. Please ignore.');
	await page.getByRole('button', { name: 'Request a slot' }).click();
	await expect(page.locator('h3', { hasText: 'Got it.' })).toBeVisible();
});

test('log out, then log back in', async () => {
	await page.goto('/play/me');
	await page.getByRole('button', { name: 'Log out' }).click();
	await page.waitForURL((u) => !/\/play/.test(u.pathname));
	await page.goto('/play');
	await expect(page).toHaveURL(/\/login/);
	await login(page, handle);
	await expect(page).toHaveURL(/\/play/);
	await expect(page.locator('.hud')).toBeVisible();
});
