import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chip, closeSheet, devSet, dismissToasts, login, openSheet, recordToasts, ROOT, settle, signup, uniqueHandle, waitForToast } from './helpers';

/**
 * Travel on the map (SIM-SPEC §1.11) and the chunk-error reload (§7.1): the place card and its transport row,
 * Go and the trip on the map, the interior on arrival, the fare off the cash, go-and-do from the workbar into
 * the shift view, reduced motion, a 360 px phone, and a lost route chunk that reloads once (and never loops).
 * Update 3: Clock in names the ride and its fare before it charges, takes the cheapest sensible mode (not the last
 * ride-hail) and asks first when the fare is over a third of the shift; Keke draws a keke; the Me page names the build
 * and a new build shows "Japa was updated · What's new" once.
 * C2: true scale (a trip's vehicle is its real size, within 20 %, and the "📍 you" pill finds it), and a tap on the
 * place you are already at puts you straight in (its interior; Home: the room), with the Home sheet on its own chip.
 * One fresh Lagos player for the whole file, so the steps run in order.
 */
test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('upd3T');

/** naira in the HUD, as a number */
const naira = (s: string) => Number(s.replace(/[^\d]/g, ''));
const hudCash = async (p: Page) => naira((await p.locator('.hud .money').first().innerText()).trim());
type CityHook = { __city?: { trip(): Record<string, unknown>; at(): string; tapPoint(key: string): { x: number; y: number } | null } };
type CamHook = { __japaCam?: { set(o: Record<string, unknown>): void } };
/** the traveller's real size the trip measured (metres) */
const tripSize = async (p: Page) => ((await tripState(p))?.size ?? null) as { len: number; w: number; h: number } | null;
/** the "📍 you" pill over the traveller: shown, and inside the screen */
async function youPillOnScreen(p: Page) {
	const pill = p.locator('.trip-layer .youpill');
	await expect(pill).toBeVisible();
	const b = await pill.boundingBox();
	const vp = p.viewportSize()!;
	expect(b, 'the pill has a box').not.toBeNull();
	expect(b!.x).toBeGreaterThanOrEqual(0);
	expect(b!.y).toBeGreaterThanOrEqual(0);
	expect(b!.x + b!.width).toBeLessThanOrEqual(vp.width);
	expect(b!.y + b!.height).toBeLessThanOrEqual(vp.height);
}
const tripState = (p: Page) => p.evaluate(() => (window as unknown as CityHook).__city?.trip() ?? null);
const atNow = (p: Page) => p.evaluate(() => (window as unknown as CityHook).__city?.at() ?? null);

/** the map, built and quiet, with no card open */
async function map(p: Page) {
	if (!/\/play(\?|$)/.test(p.url())) await p.goto('/play');
	await p.locator('.cityview .scene.ready').waitFor({ timeout: 60_000 });
	await settle(p);
	await recordToasts(p);
	await dismissToasts(p);
	await closeSheet(p);
}

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
	page = await ctx.newPage();
});
test.afterAll(async () => {
	await ctx?.close();
});

test('a fresh Lagos player stands at Home; Ojuelegba opens the place card with Keke, Danfo and Ride-hail', async () => {
	await signup(page, handle);
	devSet(handle, 'energy=100', 'cash=200000');
	await page.goto('/play');
	await map(page);
	// the place you are at wears the pin
	await expect(page.locator('.cityview .tabs [data-here="1"]')).toContainText('Home');
	expect(await atNow(page)).toBe('home');
	const dlg = await openSheet(page, 'Ojuelegba');
	await expect(dlg.locator('[data-place-card]')).toBeVisible();
	for (const name of [/Keke/, /Danfo/, /Ride-hail/]) await expect(dlg.getByRole('radio', { name })).toBeVisible();
	// walking 4.3 km is refused with the reason, greyed
	await expect(dlg.locator('[data-mode="walk"]')).toHaveAttribute('aria-disabled', 'true');
	await expect(dlg.locator('[data-go]')).toHaveText(/^Go · .+ · ₦[\d,]+$/);
	// every place action carries the picked transport ("go and do")
	await expect(dlg.locator('[data-go-line]')).toContainText(/Not here yet: each action takes/);
	await expect(dlg.locator('form:has(input[name="type"][value="eat"]) input[name="go"]').first()).toHaveValue(/^(walk|bike|bus|train|ride|car|auto)$/);
});

test('Go plays the trip on the map, lands in the interior, and the fare comes off the cash', async () => {
	const dlg = page.getByRole('dialog');
	// pick the danfo, then go
	await dlg.getByRole('radio', { name: /Danfo/ }).click();
	const label = (await dlg.locator('[data-go]').innerText()).trim();
	const fare = naira(label.split('·').pop()!);
	expect(fare).toBeGreaterThan(0);
	const before = await hudCash(page);
	await dlg.locator('[data-go]').click();
	// the sheet closes and the trip plays on the map
	await expect(page.locator('.trip-layer')).toBeVisible({ timeout: 5000 });
	await expect(page.locator('.trip-layer .skip')).toBeVisible();
	// the traveller is easy to find: the "📍 you" pill rides over it, on screen
	await expect.poll(async () => Number((await tripState(page))?.k ?? 0), { timeout: 10_000 }).toBeGreaterThan(0.05);
	await youPillOnScreen(page);
	await expect(page.locator('.trip-layer')).toHaveCount(0, { timeout: 30_000 });
	const trip = await tripState(page);
	expect(trip).toMatchObject({ to: 'ojuelegba', mode: 'bus', outcome: 'arrived', reduced: false });
	// true scale: the danfo is a 5 m van against the buildings (a two-storey house is 7 m), within 20 %
	const size = await tripSize(page);
	expect(size, 'the trip measured its vehicle').not.toBeNull();
	expect(Math.abs(size!.len - 5) / 5, `danfo ${size!.len.toFixed(2)} m long`).toBeLessThan(0.2);
	// what the trip itself draws stays inside the budget (SIM-SPEC §9: ≤ 12 extra draw calls)
	expect(Number(trip!.extraCalls)).toBeLessThanOrEqual(12);
	// then the interior of the place
	const stage = page.locator('.venue-stage');
	await expect(stage).toBeVisible({ timeout: 15_000 });
	await expect(page.getByRole('dialog', { name: /Ojuelegba/ })).toBeVisible();
	await waitForToast(page, /Ojuelegba/);
	await expect.poll(() => hudCash(page)).toBe(before - fare);
	expect(await atNow(page)).toBe('ojuelegba');
	await closeSheet(page);
	await expect(page.locator('.cityview .tabs [data-here="1"]')).toContainText('Ojuelegba');
});

test('Clock in from the workbar at a distance names the ride and fare, travels by it and opens the shift view', async () => {
	// the last ride was a ride-hail: the commute must still take the cheap way (update 3)
	devSet(handle, 'at=home', 'energy=100', 'vibes=80', 'hygiene=80', 'pendingEvent=null', 'shift=null', 'travelPref=ride', 'traits=');
	await page.goto('/play');
	await map(page);
	// take the POS agent job from the card (a phone action: no trip), then clock in from the workbar
	const dlg = await openSheet(page, 'Ojuelegba');
	await dlg.locator('.item').filter({ hasText: 'POS agent' }).first().getByRole('button', { name: 'Take job' }).click();
	await waitForToast(page, /New job: POS agent/);
	await closeSheet(page);
	const form = page.locator('.workbar form:has(input[name="type"][value="work"])');
	const clockIn = form.locator('button');
	await expect(clockIn).toBeEnabled();
	// "Clock in · 🚌 Danfo ₦440 → Ojuelegba": the mode, its fare and the place, before anything is charged
	const main = (await clockIn.locator('.ci-main').innerText()).trim();
	expect(main).toMatch(/^Clock in · \S+\s(Danfo|Keke) ₦[\d,]+ → Ojuelegba$/);
	await expect(clockIn.locator('.ci-sub')).toContainText(/Shift pays ₦5,000/);
	const mode = await form.locator('input[name="go"]').inputValue();
	expect(['bus', 'bike'], 'the cheap way, never the remembered ride-hail').toContain(mode);
	const fare = (/₦[\d,]+/.exec(main) ?? [''])[0];
	// a ₦440 danfo to a ₦5,000 shift: no second tap
	await clockIn.click();
	await expect(page.locator('.trip-layer')).toBeVisible({ timeout: 10_000 });
	await expect(page.locator('.trip-layer')).toHaveCount(0, { timeout: 30_000 });
	expect(await tripState(page)).toMatchObject({ to: 'ojuelegba', outcome: 'arrived', mode });
	// the trip line charged the fare the button showed
	await waitForToast(page, new RegExp(`to Ojuelegba · ${fare}`));
	// the shift view: the interior at the job's place, with the shift card (TIME_SCALE shifts can be over by the
	// time the trip ends: then the card, or the toast, says "Shift done")
	const stage = page.locator('.venue-stage');
	await expect(stage).toBeVisible({ timeout: 15_000 });
	await expect(page.getByRole('dialog', { name: /Ojuelegba/ })).toBeVisible();
	await expect
		.poll(async () => (await stage.locator('[data-shift]').count()) > 0 || (await page.evaluate(() => ((window as unknown as { __toasts?: string[] }).__toasts ?? []).some((t) => /Shift done/.test(t)))), { timeout: 20_000 })
		.toBe(true);
	await closeSheet(page);
});

test('a commute that costs over a third of the shift asks for a second tap first', async () => {
	// 27 km out at Lagos Country Club with just enough energy for the shift: the danfo would leave you too tired and a
	// keke does not go that far, so only a ride-hail works, and it costs more than a third of ₦5,000
	devSet(handle, 'at=lcc', 'energy=23', 'vibes=80', 'hygiene=80', 'pendingEvent=null', 'shift=null', 'cash=200000', 'traits=');
	await page.goto('/play');
	await map(page);
	const form = page.locator('.workbar form:has(input[name="type"][value="work"])');
	const clockIn = form.locator('button');
	await expect(clockIn.locator('.ci-main')).toHaveText(/^Clock in · \S+\sRide-hail ₦[\d,]+ → Ojuelegba$/);
	await expect(form.locator('input[name="go"]')).toHaveValue('ride');
	const before = await hudCash(page);
	await clockIn.click();
	// armed, not charged: the button says what the second tap costs
	await expect(clockIn).toHaveText(/^Tap again: ₦[\d,]+ ride-hail for a ₦5,000 shift$/);
	await page.waitForTimeout(1500);
	await expect(page.locator('.trip-layer')).toHaveCount(0);
	expect(await hudCash(page)).toBe(before);
	expect(await atNow(page)).toBe('lcc');
	// left alone, it disarms
	await expect(clockIn.locator('.ci-main')).toBeVisible({ timeout: 6000 });
});

test('Keke draws a keke (a tricycle you sit in), not an okada', async () => {
	devSet(handle, 'at=home', 'energy=100', 'shift=null', 'pendingEvent=null', 'cash=200000');
	await page.goto('/play');
	await map(page);
	const dlg = await openSheet(page, 'Ojuelegba');
	await dlg.getByRole('radio', { name: /Keke/ }).click();
	await expect(dlg.locator('[data-go]')).toHaveText(/^Go · Keke · ₦[\d,]+$/);
	await dlg.locator('[data-go]').click();
	await expect(page.locator('.trip-layer')).toBeVisible({ timeout: 10_000 });
	await expect.poll(async () => (await tripState(page))?.vehicle, { timeout: 10_000 }).toBe('keke');
	await page.waitForTimeout(900);
	await page.screenshot({ path: path.join(ROOT, '.qa/upd3/T/keke-trip.png') });
	await expect(page.locator('.trip-layer')).toHaveCount(0, { timeout: 30_000 });
	const trip = await tripState(page);
	expect(trip).toMatchObject({ to: 'ojuelegba', mode: 'bike', vehicle: 'keke', outcome: 'arrived' });
	// the keke and the seated rider stay inside the trip's draw-call budget
	expect(Number(trip!.extraCalls)).toBeLessThanOrEqual(12);
	// a real 2.6 m tricycle (it used to be drawn about 10 m long), within 20 %
	const size = await tripSize(page);
	expect(Math.abs(size!.len - 2.6) / 2.6, `keke ${size!.len.toFixed(2)} m long`).toBeLessThan(0.2);
	await expect(page.locator('.venue-stage')).toBeVisible({ timeout: 15_000 });
	await closeSheet(page);
});

test('your room seen from a venue says so: the pill keeps where you are, the line under it says it is your room', async () => {
	// the owner tapped Furniture in Masjid Al-Mizan, landed in the room designer and the HUD still said the mosque
	devSet(handle, 'at=mosque', 'shift=null');
	await page.goto('/play/home');
	await expect(page.locator('.hud [data-hud-pill] .where')).toHaveText('📍 Masjid Al-Mizan');
	const line = page.locator('.hud [data-room-away]');
	await expect(line).toContainText('Your room, seen from Masjid Al-Mizan');
	await expect(line).toHaveAttribute('href', '/play');
	devSet(handle, 'at=home');
	await page.goto('/play/home');
	await expect(page.locator('.hud [data-hud-pill] .where')).toHaveText('🏠 Home');
	await expect(page.locator('.hud [data-room-away]')).toHaveCount(0);
});

test('the Me page names the build in Lagos time; a new build shows "Japa was updated · What\'s new" once', async () => {
	await page.goto('/play/me');
	const label = page.locator('[data-version]');
	await expect(label).toHaveText(/Japa · updated \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} Lagos time/);
	// this device last ran an older build: the next load says so, once. Wait for the page to hydrate first: its own first
	// mount writes this build's version, and a write before it is overwritten (a race the dev server's slow mount loses)
	await page.waitForFunction(() => localStorage.getItem('japa:version-seen') === document.querySelector('[data-version]')?.getAttribute('data-version'), null, { timeout: 30_000 });
	await page.evaluate(() => localStorage.setItem('japa:version-seen', '1700000000000'));
	await page.reload();
	const note = page.locator('[data-update-note]');
	await expect(note).toBeVisible({ timeout: 15_000 });
	await expect(note).toContainText("Japa was updated · What's new");
	await note.getByRole('button', { name: /What's new/ }).click();
	const wn = page.locator('[data-whats-new]');
	await expect(wn).toBeVisible();
	expect(await wn.locator('li').count()).toBeGreaterThanOrEqual(6);
	await expect(wn).toContainText('Blessing card');
	await wn.getByRole('button', { name: 'Got it' }).click();
	await expect(wn).toHaveCount(0);
	// the same build again: no notice; the Me page's link still opens the list
	await page.reload();
	await expect(page.locator('[data-version]')).toBeVisible();
	await page.waitForTimeout(800);
	await expect(page.locator('[data-update-note]')).toHaveCount(0);
	await label.getByRole('button', { name: /What's new/ }).click();
	await expect(page.locator('[data-whats-new]')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-whats-new]')).toHaveCount(0);
});

test.describe('reduced motion', () => {
	test('no travel animation: a short fade, then the interior', async ({ browser }) => {
		// a second browser builds the city (and then the interior) from cold under software WebGL
		test.setTimeout(180_000);
		const c = await browser.newContext({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce' });
		const p = await c.newPage();
		try {
			devSet(handle, 'at=home', 'energy=100', 'cash=200000', 'shift=null', 'pendingEvent=null');
			await login(p, handle);
			await map(p);
			const dlg = await openSheet(p, 'Marina');
			await expect(dlg.locator('[data-place-card]')).toBeVisible();
			await dlg.locator('[data-go]').click();
			await expect(p.locator('.venue-stage')).toBeVisible({ timeout: 15_000 });
			const trip = await tripState(p);
			// the trip is resolved in game state but never animated: no frames, no Skip
			expect(trip).toMatchObject({ to: 'marina', reduced: true, outcome: 'arrived', frames: 0 });
			expect(await atNow(p)).toBe('marina');
		} finally {
			await c.close();
		}
	});
});

test('360 × 800: the transport cards fit and scroll inside the card, never the page', async ({ browser }) => {
	test.setTimeout(180_000);
	const c = await browser.newContext({ viewport: { width: 360, height: 800 } });
	const p = await c.newPage();
	try {
		devSet(handle, 'at=home', 'shift=null');
		await login(p, handle);
		await map(p);
		const dlg = await openSheet(p, 'MMIA');
		const cards = dlg.locator('[data-mode]');
		expect(await cards.count()).toBeGreaterThanOrEqual(3);
		for (const box of await cards.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height })))) {
			expect(box.w).toBeGreaterThanOrEqual(72);
			expect(box.h).toBeGreaterThanOrEqual(64);
		}
		const sw = await p.evaluate(() => ({ sw: document.scrollingElement!.scrollWidth, w: innerWidth }));
		expect(sw.sw).toBeLessThanOrEqual(sw.w);
		// the Go button is a full-width tap target
		const go = await dlg.locator('[data-go]').boundingBox();
		expect(go!.height).toBeGreaterThanOrEqual(44);
	} finally {
		await c.close();
	}
});

test.describe('chunk-error reload (SIM-SPEC §7.1)', () => {
	/**
	 * The route chunk of one page: its node number from the client manifest (the dev server's, which the suite
	 * runs against), so nothing else the page loads meanwhile (a preload) uses the abort up.
	 */
	const nodeOf = (route: string): RegExp => {
		let n: string | null = null;
		try {
			const app = readFileSync(path.join(ROOT, '.svelte-kit/generated/dev/client/app.js'), 'utf8');
			n = new RegExp(`"${route.replace(/\//g, '\\/')}": \\[~?(\\d+)`).exec(app)?.[1] ?? null;
		} catch {
			n = null;
		}
		return new RegExp(`/nodes/${n ?? '\\d+'}(\\.[^/]*)?\\.js(\\?.*)?$`);
	};
	/** a client-side navigation, the way a tap on a link makes one (no hover preload) */
	const navigate = (p: Page, href: string) =>
		p.evaluate((h) => {
			const a = document.createElement('a');
			a.href = h;
			document.body.append(a);
			a.click();
			a.remove();
		}, href);

	test('a lost route chunk reloads once and lands on the page; a second one within 60 s shows the error card', async () => {
		await page.goto('/play');
		await map(page);
		await page.evaluate(() => sessionStorage.removeItem('japa:chunk-reload'));
		let docs = 0;
		const onReq = (r: { resourceType(): string; isNavigationRequest(): boolean; frame(): unknown }) => {
			if (r.resourceType() === 'document' && r.isNavigationRequest() && r.frame() === page.mainFrame()) docs++;
		};
		page.on('request', onReq);
		// the next route chunk the router asks for is gone (a deploy, a dev reload)
		let aborts = 1;
		const ME = nodeOf('/play/me'), BOARD = nodeOf('/play/board');
		const abortFirst = (route: { abort(): Promise<void>; continue(): Promise<void> }) => (aborts-- > 0 ? route.abort() : route.continue());
		await page.route(ME, abortFirst);
		await navigate(page, '/play/me');
		await page.waitForURL(/\/play\/me/, { timeout: 30_000 });
		await expect(page.locator('h1', { hasText: `Me · @${handle}` })).toBeAttached({ timeout: 30_000 });
		await expect(page.locator('[data-error-card]')).toHaveCount(0);
		expect(docs, 'one reload').toBe(1);
		expect(await page.evaluate(() => Number(sessionStorage.getItem('japa:chunk-reload')) > 0)).toBe(true);

		// within 60 s, another lost chunk: the error card, and no reload loop
		docs = 0;
		aborts = 1;
		await page.unroute(ME);
		await page.route(BOARD, abortFirst);
		await settle(page);
		await navigate(page, '/play/board');
		await expect(page.locator('[data-error-card]')).toBeVisible({ timeout: 30_000 });
		await expect(page.locator('[data-error-card]')).toContainText(/Something broke/);
		await page.waitForTimeout(4000);
		expect(docs, 'no reload within 60 s of the last one').toBe(0);
		page.off('request', onReq);
		await page.unroute(BOARD);
	});
});

test('the place chip under the map still opens the card by name (helpers.chip)', async () => {
	await page.goto('/play');
	await map(page);
	await expect(chip(page, 'Marina')).toBeVisible();
});

test('a tap on the place you are at puts you straight in: the interior, no card; Home is the room', async () => {
	devSet(handle, 'at=ojuelegba', 'shift=null', 'pendingEvent=null', 'energy=100', 'cash=200000');
	await page.goto('/play');
	await map(page);
	// its chip: the interior at once (no place card, no "go inside")
	await chip(page, 'Ojuelegba').click();
	await expect(page.locator('.venue-stage')).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-place-card]')).toHaveCount(0);
	// and an easy way back to the map
	await closeSheet(page);
	await expect(page.locator('.venue-stage')).toHaveCount(0);
	// its building on the map: the same
	await page.evaluate(() => (window as unknown as CamHook).__japaCam?.set({ place: 'ojuelegba', dist: 0.6 }));
	await page.waitForTimeout(600);
	const at = await page.evaluate(() => (window as unknown as CityHook).__city?.tapPoint('ojuelegba') ?? null);
	expect(at, "a spot on Ojuelegba's building that a tap reaches").not.toBeNull();
	await page.mouse.click(at!.x, at!.y);
	await expect(page.locator('.venue-stage')).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-place-card]')).toHaveCount(0);
	await closeSheet(page);
	// a building somewhere else: the place card with the transport, as before
	await page.evaluate(() => (window as unknown as CamHook).__japaCam?.set({ place: 'buka', dist: 0.6 }));
	await page.waitForTimeout(600);
	const there = await page.evaluate(() => (window as unknown as CityHook).__city?.tapPoint('buka') ?? null);
	expect(there, "a spot on the Amala joint's building").not.toBeNull();
	await page.mouse.click(there!.x, there!.y);
	await expect(page.locator('[data-place-card]')).toBeVisible({ timeout: 10_000 });
	await closeSheet(page);

	// at home, Home is your room straight away; the Home sheet has its own chip
	devSet(handle, 'at=home');
	await page.goto('/play');
	await map(page);
	await chip(page, 'Home').click();
	await page.waitForURL(/\/play\/home(\?|$)/, { timeout: 20_000 });
	await page.getByRole('link', { name: 'Back to the city' }).click();
	await page.waitForURL(/\/play(\?|$)/, { timeout: 20_000 });
	await map(page);
	await page.locator('[data-home-menu]').click();
	const sheet = page.getByRole('dialog');
	await expect(sheet).toBeVisible();
	await expect(sheet.locator('.card').filter({ has: page.getByRole('heading', { name: /Blessing card/ }) })).toBeVisible();
	await closeSheet(page);
});
