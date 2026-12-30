import { test, expect, type Page } from '@playwright/test';
import { devSet, login, signup, uniqueHandle } from './helpers.ts';
import type { WorldStats } from '../../src/lib/scene/globe.ts';

/**
 * The japa world map: /play/world (WorldMap.svelte, scene/globe.ts) and its public counts (GET /api/world).
 * Headless Chromium draws the globe with SwiftShader (playwright.config.ts) at a few frames a second, so
 * the checks read the map's state from its data attributes (data-view, data-route, data-flying, the
 * labels' data-show) instead of timing animations.
 */

const CITIES = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'] as const;

test.describe('GET /api/world', () => {
	test('counts only, adding up, public and cached, no cookie', async ({ request }) => {
		const r = await request.get('/api/world');
		expect(r.ok()).toBe(true);
		expect(r.headers()['set-cookie']).toBeUndefined();
		expect(r.headers()['cache-control']).toMatch(/^public, max-age=\d+/);
		const text = await r.text();
		expect(text).not.toMatch(/handle|email|user/i);
		const s = JSON.parse(text) as WorldStats;
		expect(Object.keys(s).sort()).toEqual(['abroad', 'at', 'cities', 'japaWeek', 'online', 'total']);
		expect(Object.keys(s.cities).sort()).toEqual([...CITIES].sort());
		let total = 0, online = 0, abroad = 0, landed = 0;
		for (const c of CITIES) {
			const x = s.cities[c];
			expect(Object.keys(x).sort()).toEqual(['landedWeek', 'online', 'players']);
			expect(x.online).toBeLessThanOrEqual(x.players);
			expect(x.landedWeek).toBeLessThanOrEqual(x.players);
			total += x.players;
			online += x.online;
			if (c === 'london' || c === 'toronto' || c === 'houston') {
				abroad += x.players;
				landed += x.landedWeek;
			} else expect(x.landedWeek).toBe(0);
		}
		expect(s.total).toBe(total);
		expect(s.online).toBe(online);
		expect(s.abroad).toBe(abroad);
		// the headline ("N japa'd this week") is the sum of the cities' arrivals, so the two never disagree
		expect(s.japaWeek).toBe(landed);
	});
});

const map = (page: Page) => page.locator('.wm');
const label = (page: Page, city: string) => page.locator(`.wm .pin[data-city="${city}"]`);

/** the shown labels must not overlap each other */
async function expectNoLabelOverlap(page: Page) {
	const boxes = await page.locator('.wm .pin[data-show="1"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
	for (let i = 0; i < boxes.length; i++)
		for (let j = i + 1; j < boxes.length; j++) {
			const a = boxes[i], b = boxes[j];
			const hit = a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
			expect(hit, `labels ${i} and ${j} overlap`).toBe(false);
		}
}

test.describe.serial('the world map', () => {
	const handle = uniqueHandle('wm');
	const errors: string[] = [];
	const watch = (page: Page) => page.on('pageerror', (e) => errors.push(e.message));

	test('a Lagos player sees the globe, all four places, a city card and the flat map', async ({ page }) => {
		watch(page);
		await signup(page, handle, 'lagos');
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto('/play/world');
		await expect(map(page)).toHaveAttribute('data-view', 'globe', { timeout: 60_000 });
		await expect(page.locator('.cityrow')).toHaveCount(6);
		// the first view is the Atlantic: London, Toronto, Houston and Nigeria all labelled, even on a phone
		for (const c of ['london', 'toronto', 'houston']) await expect(label(page, c)).toHaveAttribute('data-show', '1');
		await expect(page.locator('.wm .pin.cluster')).toHaveAttribute('data-show', '1');
		await expectNoLabelOverlap(page);
		// no plan yet: no journey arc
		await expect(map(page)).toHaveAttribute('data-route', '');

		// a city from the list: its card
		await page.locator('.cityrow[data-city="toronto"]').click();
		const card = page.locator('.wm .citycard');
		await expect(card).toContainText('Toronto');
		await expect(card).toContainText('Canada');
		await expect(card).toContainText(/km from Lagos/);
		await card.getByRole('button', { name: 'Close' }).click();
		await expect(card).toBeHidden();

		// the flat map, and back
		await page.getByRole('button', { name: 'Show a flat map' }).click();
		await expect(map(page)).toHaveAttribute('data-view', 'flat');
		await expect(page.locator('.wm svg.flatmap')).toBeVisible();
		for (const c of ['london', 'toronto', 'houston']) await expect(label(page, c)).toHaveAttribute('data-show', '1');
		await expectNoLabelOverlap(page);
		await page.getByRole('button', { name: 'Show the globe' }).click();
		await expect(map(page)).toHaveAttribute('data-view', 'globe');
	});

	test('?fly= flies a trip, then the map goes back to your own journey', async ({ page }) => {
		watch(page);
		await login(page, handle);
		await page.goto('/play/world?fly=lagos-toronto');
		await expect(map(page)).toHaveAttribute('data-route', 'lagos-toronto', { timeout: 30_000 });
		await expect(map(page)).toHaveAttribute('data-flying', '1', { timeout: 60_000 });
		await expect(map(page)).toHaveAttribute('data-flying', '0', { timeout: 30_000 });
		await expect(map(page)).toHaveAttribute('data-route', '', { timeout: 10_000 });
	});

	test('with reduced motion there is no flight: straight to the end', async ({ page }) => {
		watch(page);
		await page.emulateMedia({ reducedMotion: 'reduce' });
		await login(page, handle);
		await page.goto('/play/world?fly=lagos-houston');
		await expect(map(page)).toHaveAttribute('data-view', 'globe', { timeout: 30_000 });
		// back to no route within the landing pause, and it never reports flying for longer than a moment
		await expect(map(page)).toHaveAttribute('data-route', '', { timeout: 5_000 });
		await expect(map(page)).toHaveAttribute('data-flying', '0');
	});

	test('just landed in London: the flight plays once, then both ends stay in view', async ({ page }) => {
		watch(page);
		const now = Date.now();
		devSet(handle, 'phase=abroad', 'city=london', 'homeCity=lagos', 'currency=GBP', 'housing=shared', 'cash=500', `landedAt=${now}`, `japaAt=${now}`);
		await login(page, handle);
		await page.setViewportSize({ width: 1280, height: 800 });
		await page.goto('/play/world');
		await expect(map(page)).toHaveAttribute('data-route', 'lagos-london', { timeout: 30_000 });
		await expect(page.locator('h2 + p')).toContainText("You japa'd from Lagos to London");
		// the flight starts as soon as the globe is up (SwiftShader can take a while to get there)
		await expect(map(page)).toHaveAttribute('data-flying', '1', { timeout: 60_000 });
		await expect(map(page)).toHaveAttribute('data-flying', '0', { timeout: 30_000 });
		// the camera pulls back to the whole route: London and Nigeria both labelled (it once ended over the Arctic)
		await expect(label(page, 'london')).toHaveAttribute('data-show', '1', { timeout: 10_000 });
		await expect(page.locator('.wm .pin.cluster, .wm .pin[data-city="lagos"]').and(page.locator('[data-show="1"]'))).toHaveCount(1, { timeout: 10_000 });
		await expect(label(page, 'london')).toHaveClass(/\bme\b/);
		await expectNoLabelOverlap(page);

		// the second visit does not fly again
		await page.reload();
		await expect(map(page)).toHaveAttribute('data-view', 'globe', { timeout: 30_000 });
		await page.waitForTimeout(1500);
		await expect(map(page)).toHaveAttribute('data-flying', '0');
	});

	test('leaving and coming back builds one fresh globe and frees the old one, with no errors', async ({ page }) => {
		watch(page);
		// every WebGL context the page makes, and whether it was let go
		await page.addInitScript(() => {
			const w = window as unknown as { __gl: { canvas: HTMLCanvasElement; lost: boolean }[] };
			w.__gl = [];
			const orig = HTMLCanvasElement.prototype.getContext;
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			(HTMLCanvasElement.prototype as any).getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				const ctx = (orig as any).call(this, type, ...rest);
				if (ctx && /webgl/.test(type) && !w.__gl.some((g) => g.canvas === this)) {
					const g = { canvas: this, lost: false };
					w.__gl.push(g);
					this.addEventListener('webglcontextlost', () => (g.lost = true));
				}
				return ctx;
			};
		});
		await login(page, handle);
		await page.goto('/play/world');
		for (let i = 0; i < 3; i++) {
			await expect(page.locator('.wm canvas')).toHaveCount(1, { timeout: 60_000 });
			await expect(map(page)).toHaveAttribute('data-view', 'globe');
			// away through the app's own link and back through history: the map unmounts and mounts again
			await page.locator('main a[href="/play/japa"], a.btn[href="/play/japa"]').first().click();
			await expect(page).toHaveURL(/\/play\/japa/);
			await expect(page.locator('.wm')).toHaveCount(0);
			await page.goBack();
			await expect(page).toHaveURL(/\/play\/world/);
		}
		await expect(page.locator('.wm canvas')).toHaveCount(1, { timeout: 60_000 });
		const live = () => page.evaluate(() => (window as unknown as { __gl: { canvas: HTMLCanvasElement; lost: boolean }[] }).__gl.filter((g) => g.canvas.classList.contains('globe-canvas') && !g.lost).length);
		await expect.poll(live, { timeout: 10_000 }).toBe(1);
		expect(errors).toEqual([]);
	});
});
