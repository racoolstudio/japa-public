import { test, expect } from '@playwright/test';

/** The public pages: landing with its counters (shown only at 50+), and the economy page behind "📊 Economy". */

test('landing renders with counters', async ({ page }) => {
	await page.goto('/');
	const top = page.locator('.land-top');
	// Wave 0.4 (owner default 6): no "N online" pill any more; a public count shows only at 50 or more
	await expect(top.locator('.land-pill')).toContainText('Japa');
	await expect(top).not.toContainText(/\b0 online/);
	// Wave 0.6: the trust promise, four lines, under the card's buttons
	await expect(page.locator('.land-card [data-trust-promise] li')).toHaveCount(4);
	await expect(page.locator('.land-card')).toContainText(/£1 = ₦\d[\d,]*/);
	// the card shows one rate now (the redesign dropped C$ and $); the next embassy day sits beside it
	await expect(page.locator('.land-card')).toContainText(/Next embassy day/);
	await expect(page.getByRole('link', { name: /Sign up/ }).first()).toBeVisible();
	await expect(page.getByRole('link', { name: /Log in/ }).first()).toBeVisible();
	await expect(page.getByRole('link', { name: /Economy/ }).first()).toBeVisible();
	// the chips are built from the same place data as the game, so the map's labels should be there
	await expect(page.getByRole('button', { name: /Ojuelegba/ })).toBeVisible({ timeout: 20_000 });
});

test('economy page shows the public counters', async ({ page }) => {
	await page.goto('/economy');
	await expect(page.locator('h1')).toContainText('economy');
	expect(await page.locator('.kpi .card').count(), 'at least the six core KPI cards').toBeGreaterThanOrEqual(6);
	const main = page.locator('main, body').first();
	// big totals are shortened to fit a phone tile (₦73.2bn, ₦11.7m); the exact figure is in the tooltip
	await expect(main).toContainText(/₦\d[\d,.]*(?:bn|m)?\s*money in circulation/);
	await expect(main).toContainText(/\d[\d,]*\s*living abroad/);
	await expect(main).toContainText(/\d[\d,]*\s*cars on the road/);
	await expect(main).toContainText(/\d[\d,]* players, \d[\d,]* verified/);
});
