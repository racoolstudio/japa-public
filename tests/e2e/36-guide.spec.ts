import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { devSet, login, openSheet, ROOT, settle, signup, uniqueHandle } from './helpers';

/**
 * The beginner guide (player feedback, 15 Oct), at 412 x 915:
 *  1. a new player gets the first-day coach on the map: step 1 of 8 with a ring on the real element, never blocking taps;
 *  2. Next and Back move through the eight steps, each ringed at its own element;
 *  3. Skip stops it for good on this account (a reload keeps it off) and "Show me around" brings it back at step 1;
 *  4. it resumes at the step it was left at;
 *  5. the last step links to /play/guide, which renders its sections without a sideways scroll, and Me links to it too;
 *  6. with the phone's Reduce motion on, step 3 says trips are instant and Me, Trips can turn the ride back on;
 *  7. a normal trip is on screen for at least 3 s.
 */
const SHOTS = path.join(ROOT, '.qa/gc/T');
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: 'serial' });

const VIEW = { width: 412, height: 915 };
const handle = uniqueHandle('e2e36');
let ctx: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
	// the account is made where the suite's helpers keep the coach off; the player below is the same account, fresh to the coach
	const c0 = await browser.newContext({ viewport: VIEW });
	await signup(await c0.newPage(), handle);
	await c0.close();
	ctx = await browser.newContext({ viewport: VIEW });
	await ctx.addInitScript(() => {
		try {
			localStorage.setItem('japa:coach-off', '0');
		} catch {
			/* no storage */
		}
	});
	page = await ctx.newPage();
	await login(page, handle);
});
test.afterAll(async () => {
	await ctx?.close();
});

const coach = () => page.locator('[data-coach]');
async function openMap(p: Page = page) {
	await p.goto('/play');
	await p.locator('[data-hud-pill]').waitFor({ timeout: 30_000 });
	await settle(p);
}
const noSideScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function ringOver(p: Page, sel: string) {
	// the ring sits on the real element: the two boxes overlap, and a tap at the element's centre reaches the element
	const r = await p.locator('[data-coach-ring]').boundingBox();
	const t = await p.locator(sel).first().boundingBox();
	expect(r, 'the pointer ring is drawn').not.toBeNull();
	expect(t, `${sel} is on the page`).not.toBeNull();
	expect(Math.abs(r!.x + r!.width / 2 - (t!.x + t!.width / 2))).toBeLessThan(12);
	expect(Math.abs(r!.y + r!.height / 2 - (t!.y + t!.height / 2))).toBeLessThan(12);
	const hit = await p.evaluate(([x, y]) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest('[data-coach-ring]') != null, [t!.x + t!.width / 2, t!.y + t!.height / 2]);
	expect(hit, 'the ring lets taps through').toBe(false);
}

test('1. a new player gets the coach on the map: step 1 of 8, ringed at the four bars, never blocking', async () => {
	await openMap();
	await expect(coach()).toBeVisible({ timeout: 30_000 });
	await expect(coach()).toContainText('Step 1 of 8');
	await expect(coach()).toContainText('Your four bars');
	await expect(coach()).toContainText(/Energy/);
	await expect(coach()).toContainText(/Belle/);
	await expect(coach()).toContainText(/Vibes/);
	await expect(coach()).toContainText(/Hygiene/);
	await expect(page.locator('[data-coach-ring]')).toBeVisible();
	await ringOver(page, '[data-hud-pill]');
	// the card is inside the screen and clear of the place strip and the nav
	const c = (await coach().boundingBox())!;
	expect(c.x).toBeGreaterThanOrEqual(0);
	expect(c.x + c.width).toBeLessThanOrEqual(VIEW.width);
	const strip = (await page.locator('.ov.bottom .striprow').boundingBox())!;
	expect(c.y + c.height).toBeLessThanOrEqual(strip.y + 2);
	expect(c.height, 'a card, not a wall').toBeLessThan(330);
	expect(await noSideScroll(page)).toBe(true);
	await page.screenshot({ path: path.join(SHOTS, 'coach-1.png') });
	// play is not blocked: the HUD pill under the ring still opens the bars
	await page.locator('[data-hud-pill]').click();
	await expect(page.locator('.hud.open')).toHaveCount(1);
	await page.locator('[data-hud-pill]').click();
});

test('2. Next and Back go through the eight steps, each ringed at its own element', async () => {
	const titles = ['Your four bars', 'Take a job', 'Tap a place, then Go', 'Work a shift', 'Chop something', 'Rent is due every Saturday', 'Walk inside places', 'The point: japa'];
	const targets: (string | null)[] = ['[data-hud-pill]', '.ov.bottom .workbar', '.ov.bottom .striprow .tabs', '.ov.bottom .workbar', '[data-place]', '[data-place="home"]', null, '.nav [data-tab="japa"]'];
	for (let i = 1; i < 8; i++) {
		await coach().locator('[data-coach-next]').click();
		await expect(coach()).toContainText(`Step ${i + 1} of 8`);
		await expect(coach()).toContainText(titles[i]);
		if (targets[i]) await expect(page.locator('[data-coach-ring]'), `step ${i + 1} points at ${targets[i]}`).toBeVisible();
		else await expect(page.locator('[data-coach-ring]')).toHaveCount(0);
		if (i === 2) {
			await expect(coach()).toContainText(/Go/);
			await ringOver(page, '.ov.bottom .striprow .tabs');
		}
		if (i === 7) await page.screenshot({ path: path.join(SHOTS, 'coach-8.png') });
	}
	// the last step: the way to the guide, and a "Got it"
	await expect(coach().locator('[data-coach-guide]')).toHaveAttribute('href', '/play/guide');
	await expect(coach().locator('[data-coach-next]')).toHaveText('Got it');
	await coach().locator('[data-coach-back]').click();
	await expect(coach()).toContainText('Step 7 of 8');
	await coach().locator('[data-coach-back]').click();
	await expect(coach()).toContainText('Step 6 of 8');
});

test('3. it resumes where it was left, Skip keeps it off after a reload, and "Show me around" starts it again', async () => {
	// left at step 6: a reload brings it back there
	await openMap();
	await expect(coach()).toContainText('Step 6 of 8', { timeout: 30_000 });
	await coach().locator('[data-coach-skip]').click();
	await expect(coach()).toHaveCount(0);
	await openMap();
	await page.waitForTimeout(800);
	await expect(coach()).toHaveCount(0);
	// the checklist's "Show me around" (folded to a pill on a phone)
	const fold = page.locator('[data-fold="first-minute"]');
	await expect(fold).toBeVisible();
	if ((await fold.getAttribute('data-open')) !== '1') await fold.locator('[data-fold-head]').click();
	await fold.locator('[data-coach-start]').click();
	await expect(coach()).toContainText('Step 1 of 8');
	// it folds to a pill and opens again
	await coach().locator('[data-coach-fold]').click();
	await expect(page.locator('[data-coach-pill]')).toBeVisible();
	await expect(coach()).toHaveCount(0);
	await page.locator('[data-coach-pill]').click();
	await expect(coach()).toContainText('Step 1 of 8');
});

test('4. the guide page: the last step opens it; it renders its sections at 412 x 915 with no sideways scroll', async () => {
	await coach().locator('[data-coach-skip]').click();
	await page.goto('/play?tour=1');
	await expect(coach()).toContainText('Step 1 of 8', { timeout: 30_000 });
	// ?tour=1 is dropped once it has started, so a reload does not restart it
	await expect.poll(() => page.url()).not.toContain('tour=1');
	for (let i = 1; i < 8; i++) await coach().locator('[data-coach-next]').click();
	await coach().locator('[data-coach-guide]').click();
	await expect(page).toHaveURL(/\/play\/guide$/);
	await expect(page.getByRole('heading', { level: 1, name: /How to play/ })).toBeVisible();
	const secs = page.locator('[data-guide-section]');
	expect(await secs.count()).toBeGreaterThanOrEqual(8);
	for (const id of ['bars', 'jobs', 'go', 'eat', 'walk', 'bank', 'japa', 'law']) await expect(page.locator(`[data-guide-section="${id}"]`)).toBeVisible();
	await expect(page.locator('[data-guide-section="go"]')).toContainText(/Reduce motion/);
	await expect(page.locator('[data-guide-section="jobs"]')).toContainText(/12 minutes/);
	expect(await noSideScroll(page)).toBe(true);
	for (let i = 0; i < (await secs.count()); i++) {
		const b = (await secs.nth(i).boundingBox())!;
		expect(b.x).toBeGreaterThanOrEqual(0);
		expect(b.x + b.width).toBeLessThanOrEqual(VIEW.width + 1);
	}
	await page.screenshot({ path: path.join(SHOTS, 'guide-top.png') });
	await page.locator('[data-guide-section="go"]').scrollIntoViewIfNeeded();
	await page.screenshot({ path: path.join(SHOTS, 'guide-mid.png') });
	// "Show me around" on the guide goes to the map and starts the tour
	await page.locator('[data-guide-tour]').click();
	await expect(page).toHaveURL(/\/play/);
	await expect(coach()).toContainText('Step 1 of 8', { timeout: 30_000 });
	await coach().locator('[data-coach-skip]').click();
});

test('5. Me links to the guide and the tour, and has the Trips switch, which a reload remembers', async () => {
	await page.goto('/play/me');
	await expect(page.locator('[data-me-guide]')).toHaveAttribute('href', '/play/guide');
	await expect(page.locator('[data-me-tour]')).toHaveAttribute('href', '/play?tour=1');
	const sw = page.locator('[data-me-trip-anim]');
	await expect(sw).toHaveAttribute('aria-checked', 'true');
	await sw.click();
	await expect(sw).toHaveAttribute('aria-checked', 'false');
	await page.reload();
	await expect(sw).toHaveAttribute('aria-checked', 'false');
	await sw.click();
	await expect(sw).toHaveAttribute('aria-checked', 'true');
	expect(await noSideScroll(page)).toBe(true);
});

test('6. with Reduce motion on, step 3 says trips are instant, and Me, Trips turns the ride back on', async ({ browser }) => {
	const c = await browser.newContext({ viewport: VIEW, reducedMotion: 'reduce' });
	await c.addInitScript(() => {
		try {
			localStorage.setItem('japa:coach-off', '0');
		} catch {
			/* no storage */
		}
	});
	const p = await c.newPage();
	try {
		await login(p, handle);
		await openMap(p);
		const k = p.locator('[data-coach]');
		await expect(k).toContainText('Step 1 of 8', { timeout: 30_000 });
		await k.locator('[data-coach-next]').click();
		await k.locator('[data-coach-next]').click();
		await expect(k).toContainText(/Trips are instant on this phone/);
		await expect(k).toContainText(/Turn on animations in Me/);
		await p.goto('/play/me');
		await expect(p.locator('[data-me-trips]')).toContainText(/Reduce motion on/);
		const sw = p.locator('[data-me-trip-anim]');
		await expect(sw).toHaveAttribute('aria-checked', 'false');
		await sw.click();
		await expect(sw).toHaveAttribute('aria-checked', 'true');
		await openMap(p);
		await p.locator('[data-coach-skip]').click().catch(() => {});
		expect(await p.evaluate(() => localStorage.getItem('japa:trips'))).toBe('on');
	} finally {
		await c.close();
	}
});

test('7. a normal trip is on the map for at least 3 s, and a tap in its first 1.5 s does not end it', async () => {
	test.setTimeout(180_000);
	devSet(handle, 'at=home', 'energy=100', 'cash=200000', 'shift=null', 'pendingEvent=null');
	await openMap();
	const dlg = await openSheet(page, 'Ojuelegba');
	await dlg.locator('[data-go]').click();
	await expect(page.locator('.trip-layer')).toBeVisible({ timeout: 10_000 });
	// a stray tap on the map right after Go
	await page.mouse.click(VIEW.width / 2, 300);
	await page.waitForTimeout(500);
	await expect(page.locator('.trip-layer')).toBeVisible();
	await expect(page.locator('.trip-layer')).toHaveCount(0, { timeout: 30_000 });
	const trip = await page.evaluate(() => (window as unknown as { __cityLastTrip?: { ms: number; startedAt: number; endedAt: number | null; outcome: string; reduced: boolean } }).__cityLastTrip ?? null);
	expect(trip).not.toBeNull();
	expect(trip!.reduced).toBe(false);
	expect(trip!.outcome).toBe('arrived');
	expect(trip!.ms).toBeGreaterThanOrEqual(3200);
	expect((trip!.endedAt ?? 0) - trip!.startedAt, 'the ride took its time').toBeGreaterThanOrEqual(2900);
});
