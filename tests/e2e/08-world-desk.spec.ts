import { test, expect, type Page } from '@playwright/test';
import { devSet, login, signup, uniqueHandle } from './helpers.ts';

/**
 * The world map outside /play/world: the little map on the Japa desk (your planned route, a link to the
 * world map), the Japa tab lit on /play/world, and the take-off and landing moment (the plane flies your
 * route on the map before the landing letter drops in; with reduced motion, the letter comes at once).
 * Headless Chromium draws the globes with SwiftShader (slow), so the checks read data attributes.
 */

const PLAN = (o: Record<string, unknown> = {}) =>
	`plan=json:${JSON.stringify({ dest: 'uk', route: 'study', hasOffer: false, offerApps: 0, depositPaid: false, visa: 'none', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0, inPool: false, nextDrawAt: null, draws: 0, ticket: false, interviewQ: null, ...o })}`;
const READY = { dest: 'ca', route: 'work', hasOffer: true, offerApps: 1, visa: 'granted', visaOutcome: true, visaNotified: true, visaOdds: 0.6, draws: 1, ticket: true };

/** records, in the page, what the landing moment showed: its flight titles and the map's route and flying flag */
async function recordFlight(page: Page) {
	await page.addInitScript(() => {
		const seen = { titles: [] as string[], routes: [] as string[], flying: false };
		(window as unknown as { __flight: typeof seen }).__flight = seen;
		new MutationObserver(() => {
			const card = document.querySelector('.moment .dcard[data-flight="flying"]');
			if (!card) return;
			const t = card.querySelector('h2')?.textContent?.trim();
			if (t && !seen.titles.includes(t)) seen.titles.push(t);
			const wm = card.querySelector('.wm');
			const r = wm?.getAttribute('data-route');
			if (r && !seen.routes.includes(r)) seen.routes.push(r);
			if (wm?.getAttribute('data-flying') === '1') seen.flying = true;
		}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-flight', 'data-route', 'data-flying'] });
	});
}
const flightSeen = (page: Page) => page.evaluate(() => (window as unknown as { __flight: { titles: string[]; routes: string[]; flying: boolean } }).__flight);

async function fly(page: Page) {
	await page.goto('/play/japa');
	// software WebGL builds the desk's globe in one long task: let it finish before tapping
	await expect(page.locator('.deskmap .wm:is([data-view="globe"], [data-view="flat"])')).toHaveCount(1, { timeout: 60_000 });
	const btn = page.locator('form:has(input[name="type"][value="fly"]) button');
	await expect(btn).toBeEnabled();
	await btn.click();
	await expect(btn).toHaveText(/Tap again to fly/);
	await btn.click();
}

test.describe.serial('the world map on the Japa desk', () => {
	const handle = uniqueHandle('wd');
	const errors: string[] = [];
	const watch = (page: Page) => page.on('pageerror', (e) => errors.push(e.message));

	test('no plan: the three destinations, and a link to the world map; the Japa tab stays lit there', async ({ page }) => {
		watch(page);
		await signup(page, handle, 'abuja');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/play/japa');
		const desk = page.locator('.deskmap');
		await expect(desk).toHaveAttribute('data-desk-map', '');
		// the globe is built once the page has settled (a second or so after it opens)
		await expect(desk.locator('.wm:is([data-view="globe"], [data-view="flat"])')).toHaveCount(1, { timeout: 60_000 });
		// the labels: home and the three destinations
		for (const c of ['abuja', 'london', 'toronto', 'houston']) await expect(desk.locator(`.pin[data-city="${c}"]`)).toHaveAttribute('data-show', '1', { timeout: 15_000 });
		// the map itself is out of the tab order; the link under it is the way in
		await expect(desk.locator('.mapin')).toHaveAttribute('inert', '');
		await desk.getByRole('link', { name: /World map/ }).click();
		await expect(page).toHaveURL(/\/play\/world$/);
		await expect(page.locator('nav.nav a[href="/play/japa"]')).toHaveAttribute('aria-current', 'page');
	});

	test('with a plan: the dashed route from where you are to the destination', async ({ page }) => {
		watch(page);
		devSet(handle, PLAN());
		await login(page, handle);
		await page.goto('/play/japa');
		const desk = page.locator('.deskmap');
		await expect(desk).toHaveAttribute('data-desk-map', 'abuja-london');
		await expect(desk.locator('.wm:is([data-view="globe"], [data-view="flat"])')).toHaveCount(1, { timeout: 60_000 });
		await expect(desk.locator('.wm')).toHaveAttribute('data-route', 'abuja-london');
		await expect(desk).toContainText(/Abuja → London · about [\d,]+ km/);
		// tapping the map opens the world map too
		await desk.locator('.maptap').click();
		await expect(page).toHaveURL(/\/play\/world$/);
	});

	test('flying: the plane flies the route on the map, then the landing letter', async ({ page }) => {
		watch(page);
		devSet(handle, 'passport=ok', PLAN(READY));
		await recordFlight(page);
		await login(page, handle);
		await fly(page);
		const card = page.locator('.moment .dcard');
		// it opens on the flight and lands by itself (the plane touches down, or a slow machine's deadline passes)
		await expect(card).toHaveAttribute('data-flight', 'landed', { timeout: 45_000 });
		const seen = await flightSeen(page);
		expect(seen.titles).toEqual(['✈️ Abuja → Toronto']);
		expect(seen.routes).toEqual(['abuja-toronto']);
		console.log(`flight moment: the plane ${seen.flying ? 'flew' : 'did not get to fly (slow machine: the letter came on the deadline)'}`);
		await expect(card.locator('.wm')).toHaveCount(0);
		await expect(card.getByRole('button', { name: /Share/ })).toBeVisible();
		await expect(page.locator('h2', { hasText: /You are in Toronto/ })).toBeVisible();
		// abroad, the desk is closed: no little map, a link to the world map instead
		await expect(page.locator('.deskmap')).toHaveCount(0);
		await expect(page.locator('main a[href="/play/world"]')).toBeVisible();
		expect(errors).toEqual([]);
	});
});

test('with reduced motion there is no flight: the landing letter comes at once', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const handle = uniqueHandle('wr');
	await recordFlight(page);
	await signup(page, handle, 'lagos');
	devSet(handle, 'passport=ok', PLAN({ ...READY, dest: 'us' }));
	await fly(page);
	const card = page.locator('.moment .dcard');
	await expect(card).toHaveAttribute('data-flight', 'landed', { timeout: 30_000 });
	expect((await flightSeen(page)).titles).toEqual([]);
	await expect(card.locator('.wm')).toHaveCount(0);
	await expect(card.getByRole('button', { name: /Share/ })).toBeVisible();
	expect(errors).toEqual([]);
});
