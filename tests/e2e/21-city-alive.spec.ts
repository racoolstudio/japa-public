import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { chip, closeSheet, devSet, dismissToasts, mobileAudit, recordToasts, settle, signup, uniqueHandle, waitForToast } from './helpers';

/**
 * CITY-ALIVE-SPEC §12.3: every building is functional, and a tap on a building you are at puts you straight in.
 * One fresh Lagos player (a throwaway caU_ account) at 412 × 915, in order:
 * 1. a pharmacy lot tapped on the map (window.__city.lotScreen) opens the lot card with a transport row and "💊 Meds";
 * 2. Go plays the trip, the interior opens on its own with the lot's name; "💊 Meds" there: a toast, energy up, ₦3,500 down;
 * 3. the same building tapped again, now that you are there: the interior at once, no card (the owner's rule);
 * 4. Home while at home: the room at once (C2's change, kept);
 * 5. a residential lot: the doorstep card, "Rent in this area" linking to /play/houses?tab=rent&area=<key>;
 * 6. "🏙️ Around here": the pharmacy first under the Pharmacy chip; keyboard only (Tab, Enter) selects a row and opens its card;
 * 7. at 360 × 800: no horizontal page scroll in the lot card, the doorstep and Around here;
 * 8. ten open/close cycles over three different lots: the venue renderer's geometries stay within +5 of the first round;
 *    each visit also opens the place chat over the interior and closes it (PLACE-CHAT-SPEC §12.6, phase 2).
 */
test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('caU');

type LotInfo = { id: string; cat: string; area: string | null; name: string; open: boolean; res: boolean; km: number };
type CityHook = {
	__city?: { lotScreen(id: string): { x: number; y: number } | null; lookAt(id: string): boolean; lots(): { id: string; cat: string | null }[]; at(): string };
	__venue?: { stats(): { geometries: number; textures: number } };
};
type CamHook = { __japaCam?: { set(o: Record<string, unknown>): void } };
const naira = (s: string) => Number(s.replace(/[^\d]/g, ''));
const hudCash = async (p: Page) => naira((await p.locator('.hud .money').first().innerText()).trim());
const hudEnergy = async (p: Page) => {
	const l = (await p.locator('.hud .stat[aria-label^="Energy "]').first().getAttribute('aria-label')) ?? '';
	const m = l.match(/^Energy (\d+) of (\d+)/);
	return { val: Number(m?.[1] ?? NaN), cap: Number(m?.[2] ?? NaN) };
};

/** the city's lots as the client sees them (the dev server serves lots.ts and location.ts as modules), by road km from `from` */
async function lotsBy(p: Page, from: string): Promise<LotInfo[]> {
	// a string, so the test runner leaves the dynamic imports alone
	return p.evaluate(`Promise.all([import('/src/lib/game/lots.ts'), import('/src/lib/game/location.ts')]).then(([m, loc]) =>
		m.lotsOf('lagos').map((l) => ({ id: l.id, cat: l.cat, area: l.area, name: m.lotName(l), open: m.lotOpen(l, Date.now()), res: !!m.LOT_CATS[l.cat].residential, km: loc.roadKm('lagos', ${JSON.stringify(from)}, l.id) }))
			.sort((a, b) => a.km - b.km))`) as Promise<LotInfo[]>;
}

/** the Lagos lots the page binds to other players' homes (lots.ts bindHomes over /api/houses, as the page does) */
async function boundLots(p: Page, me: string): Promise<string[]> {
	return p.evaluate(`Promise.all([import('/src/lib/game/lots.ts'), fetch('/api/houses?city=lagos').then((r) => (r.ok ? r.json() : []))]).then(([m, hs]) =>
		[...m.bindHomes('lagos', [], hs.slice(0, 100).filter((h) => h.handle.toLowerCase() !== ${JSON.stringify(me.toLowerCase())}).map((h) => ({ handle: h.handle, area: h.area }))).keys()])`) as Promise<string[]>;
}

/** the map, built and quiet, with no card open */
async function map(p: Page) {
	if (!/\/play(\?|$)/.test(p.url())) await p.goto('/play');
	await p.locator('.cityview .scene.ready').waitFor({ timeout: 60_000 });
	await settle(p);
	await recordToasts(p);
	await dismissToasts(p);
	await closeSheet(p);
}

/** taps the lot's own building on the map (centred first), as a thumb would */
async function tapLot(p: Page, id: string) {
	const drawn = await p.evaluate((i) => !!(window as unknown as CityHook).__city?.lots().some((l) => l.id === i), id);
	expect(drawn, `lot ${id} is drawn on the map`).toBe(true);
	await p.evaluate((i) => (window as unknown as CityHook).__city?.lookAt(i), id);
	await p.waitForTimeout(400);
	let at = await p.evaluate((i) => (window as unknown as CityHook).__city?.lotScreen(i) ?? null, id);
	// its full-name pill ("📍 Name YOU" where you stand) can cover a small building at the map's distance: come closer
	// ...or walk round it: a taller building in front can hide it
	for (const o of [{ dist: 0.6 }, { dist: 0.4 }, { dist: 0.5, yaw: 90 }, { yaw: 180 }, { yaw: 270 }, { yaw: 0 }]) {
		if (at) break;
		await p.evaluate((d) => (window as unknown as CamHook).__japaCam?.set(d), o);
		await p.evaluate((i) => (window as unknown as CityHook).__city?.lookAt(i), id);
		await p.waitForTimeout(500);
		at = await p.evaluate((i) => (window as unknown as CityHook).__city?.lotScreen(i) ?? null, id);
	}
	expect(at, `a spot on lot ${id}'s building that a tap reaches`).not.toBeNull();
	await p.mouse.click(at!.x, at!.y);
}

/** opens a place the way the phone app's links do (the page's own japa:open event) */
const openPlace = (p: Page, id: string) => p.evaluate((i) => window.dispatchEvent(new CustomEvent('japa:open', { detail: { place: i, tab: null } })), id);

let pharmacy: LotInfo;
let house: LotInfo;

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
	page = await ctx.newPage();
});
test.afterAll(async () => {
	await ctx?.close();
});

test('1. a pharmacy tapped on the map opens the lot card: the transport row and "💊 Meds"', async () => {
	await signup(page, handle);
	devSet(handle, 'energy=60', 'cash=200000', 'pendingEvent=null');
	await page.goto('/play');
	await map(page);
	const lots = await lotsBy(page, 'home');
	pharmacy = lots.find((l) => l.cat === 'pharmacy')!;
	expect(pharmacy, 'Lagos has a pharmacy lot').toBeTruthy();
	await tapLot(page, pharmacy.id);
	const dlg = page.getByRole('dialog');
	await expect(dlg.locator('[data-place-card]')).toBeVisible({ timeout: 10_000 });
	await expect(dlg.getByRole('heading').first()).toContainText(pharmacy.name);
	// the hours chip: "Open till 21:00" or "Closed · opens 08:00", a word, not only grey
	await expect(dlg.locator('[data-lot-status]')).toHaveText(pharmacy.open ? /^Open till \d\d:00$/ : /^Closed · opens /);
	// the transport row, with Go
	expect(await dlg.getByRole('radio').count()).toBeGreaterThan(0);
	await expect(dlg.locator('[data-go]')).toHaveText(/^Go · /);
	await expect(dlg.locator('.tags .chip', { hasText: '💊 Meds' })).toBeVisible();
	// the services row is in the card's list, priced in naira
	await expect(dlg.locator('[data-service="meds"]')).toContainText('₦3,500');
	// never an "Enter" or "Go inside" step on a card
	await expect(dlg.getByRole('button', { name: /enter|go inside/i })).toHaveCount(0);
});

test('2. Go plays the trip, the interior opens on its own; Meds there costs ₦3,500 and lifts energy', async () => {
	const dlg = page.getByRole('dialog');
	await dlg.locator('[data-go]').click();
	await expect(page.locator('.trip-layer')).toBeVisible({ timeout: 5000 });
	await expect(page.locator('.trip-layer')).toHaveCount(0, { timeout: 40_000 });
	const stage = page.locator('.venue-stage');
	await expect(stage).toBeVisible({ timeout: 20_000 });
	await expect(stage).toHaveAttribute('data-place', pharmacy.id);
	await expect(stage.locator('.vs-bar .title')).toContainText(pharmacy.name);
	await expect.poll(() => page.evaluate(() => (window as unknown as CityHook).__city?.at())).toBe(pharmacy.id);
	await waitForToast(page, new RegExp(pharmacy.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).catch(() => '');
	await settle(page);
	const pill = stage.locator('nav.chips [data-spot="service:meds"]');
	await expect(pill).toBeVisible({ timeout: 15_000 });
	const nowOpen = (await lotsBy(page, 'home')).find((l) => l.id === pharmacy.id)!.open;
	if (!nowOpen) {
		// shut now (Lagos night): the pill is grey with when it opens; the rest of this step needs it open
		await expect(pill).toHaveClass(/\boff\b/);
		await expect(pill).toHaveAttribute('title', /^Opens /);
		test.info().annotations.push({ type: 'skipped-part', description: `${pharmacy.name} is closed now: Meds not bought` });
		console.log(`${pharmacy.name} is closed now: Meds not bought (the grey pill was checked)`);
		return;
	}
	const before = { cash: await hudCash(page), energy: await hudEnergy(page) };
	await pill.click();
	const card = page.locator('.venue-stage .popover[data-card="service:meds"]');
	await expect(card).toBeVisible();
	const opt = card.locator('button.opt').first();
	await opt.click();
	// a big spend asks once more on the same button
	if (await card.isVisible().catch(() => false)) if (await card.locator('button.opt.armed').count()) await card.locator('button.opt.armed').click();
	await waitForToast(page, /💊|paracetamol|Meds/i, 25_000);
	await expect.poll(() => hudCash(page), { timeout: 10_000 }).toBe(before.cash - 3500);
	const after = await hudEnergy(page);
	// +8⚡, or up to the cap (energy also refills with time)
	expect(after.val).toBeGreaterThanOrEqual(Math.min(before.energy.cap, before.energy.val + 8));
	console.log(`Meds at ${pharmacy.name}: cash ${before.cash} -> ${before.cash - 3500}, energy ${before.energy.val} -> ${after.val} (cap ${before.energy.cap})`);
});

test('3. the same building tapped again: the interior at once, no card', async () => {
	await closeSheet(page);
	await expect(page.locator('.venue-stage')).toHaveCount(0);
	await map(page);
	await tapLot(page, pharmacy.id);
	await expect(page.locator('.venue-stage')).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('[data-place-card]')).toHaveCount(0);
	await closeSheet(page);
});

test('4. Home while at home: the room at once', async () => {
	devSet(handle, 'at=home', 'pendingEvent=null');
	await page.goto('/play');
	await map(page);
	await chip(page, 'Home').click();
	await page.waitForURL(/\/play\/home(\?|$)/, { timeout: 20_000 });
	await page.getByRole('link', { name: 'Back to the city' }).click();
	await page.waitForURL(/\/play(\?|$)/, { timeout: 20_000 });
});

test('5. a residential lot: the doorstep, "Rent in this area" into the Houses app for that area', async () => {
	await map(page);
	const lots = await lotsBy(page, 'home');
	// nobody's house; another player's house shows their name instead (bindHomes over /api/houses, as the page binds them)
	const taken = await boundLots(page, handle);
	const free = lots.filter((l) => l.res && !taken.includes(l.id));
	house = free.find((l) => !!l.area) ?? free[0];
	expect(house, 'a free Lagos home lot').toBeTruthy();
	console.log(`doorstep: ${house.id} ${house.name}, area ${house.area ?? 'none'}; ${taken.length} home lots bound to players' houses`);
	if (!house.area) test.info().annotations.push({ type: 'no-free-area-lot', description: `every Lagos home lot near an AREAS anchor is bound to a player's house in this database (${taken.length} bound): checked a lot with no listed area` });
	await tapLot(page, house.id);
	const door = page.locator('[data-doorstep]');
	await expect(door).toBeVisible({ timeout: 10_000 });
	await expect(door).toHaveAttribute('data-door-kind', 'nobody');
	// no inside, and nothing to travel to at a stranger's gate (no transport row)
	await expect(page.locator('.venue-stage')).toHaveCount(0);
	await expect(door.locator('[data-go]')).toHaveCount(0);
	const rent = door.locator('[data-rent-area]');
	await expect(rent).toContainText(house.area ? 'Rent in this area' : 'Rent a place');
	await expect(rent).toHaveAttribute('href', house.area ? `/play/houses?tab=rent&area=${house.area}` : '/play/houses?tab=rent');
	await expect(door.locator('[data-buy-area]')).toHaveAttribute('href', house.area ? `/play/houses?tab=buy&area=${house.area}` : '/play/houses?tab=buy');
	await rent.click();
	await page.waitForURL(/\/play\/houses\?tab=rent/, { timeout: 20_000 });
	if (house.area) await expect(page.locator('[data-area-filter]')).toHaveAttribute('data-area-filter', house.area);
	await page.goto('/play');
	// a lot bound to another player's house: their name on the doorstep, never the rent links
	if (taken.length) {
		await map(page);
		await tapLot(page, taken[0]);
		await expect(door).toBeVisible({ timeout: 10_000 });
		await expect(door).toHaveAttribute('data-door-kind', 'player');
		await expect(door).toContainText('@');
		await expect(door.locator('[data-rent-area]')).toHaveCount(0);
		await closeSheet(page);
	}
});

test('6. Around here: the pharmacy first under the Pharmacy chip; Tab and Enter open its card', async () => {
	await map(page);
	// keyboard only from the button on
	await page.locator('[data-around-btn]').focus();
	await page.keyboard.press('Enter');
	const sheet = page.locator('[data-around]');
	await expect(sheet).toBeVisible();
	const active = () => page.evaluate(() => {
		const el = document.activeElement as HTMLElement | null;
		return el ? (el.getAttribute('data-filter') ?? el.getAttribute('data-around-row') ?? el.tagName) : null;
	});
	let hops = 0;
	while ((await active()) !== 'pharmacy' && hops++ < 20) await page.keyboard.press('Tab');
	expect(await active(), 'Tab reaches the Pharmacy chip').toBe('pharmacy');
	await page.keyboard.press('Enter');
	await expect(sheet.locator('[data-filter="pharmacy"]')).toHaveAttribute('aria-pressed', 'true');
	const first = sheet.locator('[data-around-row]').first();
	await expect(first).toHaveAttribute('data-around-row', pharmacy.id);
	await expect(first).toHaveAttribute('aria-label', new RegExp(`^${pharmacy.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, `));
	hops = 0;
	while ((await active()) !== pharmacy.id && hops++ < 20) await page.keyboard.press('Tab');
	expect(await active(), 'Tab reaches the first row').toBe(pharmacy.id);
	await page.keyboard.press('Enter');
	// you are at Home: the lot card with the transport (not there), never the interior
	await expect(page.locator('[data-place-card]')).toBeVisible({ timeout: 10_000 });
	await expect(page.getByRole('dialog').getByRole('heading').first()).toContainText(pharmacy.name);
	await expect(page.locator('[data-around]')).toHaveCount(0);
	await closeSheet(page);
});

test('7. at 360 × 800: no horizontal page scroll in the lot card, the doorstep and Around here', async () => {
	await page.setViewportSize({ width: 360, height: 800 });
	await page.waitForTimeout(400);
	const check = async (what: string) => {
		await page.waitForTimeout(500);
		const a = await mobileAudit(page);
		expect(a.scrollW, `${what}: page scroll width`).toBeLessThanOrEqual(a.innerW);
		expect(a.cut.map((c) => `${c.what} "${c.text ?? ''}"`), `${what}: nothing past the screen edge`).toEqual([]);
	};
	await openPlace(page, pharmacy.id);
	await expect(page.locator('[data-place-card]')).toBeVisible();
	await check('lot card');
	await closeSheet(page);
	await openPlace(page, house.id);
	await expect(page.locator('[data-doorstep]')).toBeVisible();
	await check('doorstep');
	await closeSheet(page);
	await page.locator('[data-around-btn]').click();
	await expect(page.locator('[data-around]')).toBeVisible();
	await check('Around here');
	await page.locator('[data-around] [data-filter]').nth(2).click();
	await check('Around here, filtered');
	await closeSheet(page);
	await page.setViewportSize({ width: 412, height: 915 });
});

test('8. ten open/close cycles over three different lots, with the place chat: geometries within +5 of the first round', async ({ browser }) => {
	test.setTimeout(360_000);
	// trips as a short fade (reduced motion), so ten of them stay quick
	const c2 = await browser.newContext({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce' });
	const p2 = await c2.newPage();
	try {
		await p2.goto('/login');
		await p2.fill('#who', handle);
		await p2.fill('#password', 'e2e-pass-1234');
		await p2.getByRole('button', { name: 'Log in' }).click();
		await p2.waitForURL(/\/play(\?|$)/, { timeout: 20_000 });
		devSet(handle, `at=${pharmacy.id}`, 'energy=100', 'cash=200000', 'pendingEvent=null', 'shift=null');
		await p2.goto('/play');
		await map(p2);
		// the pharmacy and the two nearest lots of two other categories, each with an inside
		const near = await lotsBy(p2, pharmacy.id);
		const three = [pharmacy.id];
		const cats = new Set(['pharmacy']);
		for (const l of near) if (!l.res && !cats.has(l.cat) && three.length < 3) { three.push(l.id); cats.add(l.cat); }
		expect(three).toHaveLength(3);
		const stats: number[] = [];
		for (let i = 0; i < 10; i++) {
			const id = three[i % 3];
			await dismissToasts(p2);
			await openPlace(p2, id);
			const here = await p2.evaluate(() => (window as unknown as CityHook).__city?.at());
			if (here !== id) {
				// not there: the card, Go, and the interior opens on arrival
				const dlg = p2.getByRole('dialog');
				await expect(dlg.locator('[data-place-card]')).toBeVisible({ timeout: 10_000 });
				await dlg.locator('[data-go]').click();
			}
			const stage = p2.locator(`.venue-stage[data-place="${id}"]`);
			await expect(stage).toBeVisible({ timeout: 40_000 });
			await expect(stage).toHaveAttribute('data-ready', 'true', { timeout: 40_000 });
			// PLACE-CHAT-SPEC §12.6 (phase 2): the place chat opens over the interior and closes again on every visit
			const chatChip = stage.locator('[data-chat-chip="adult"]');
			await expect(chatChip).toBeVisible({ timeout: 15_000 });
			await chatChip.click();
			const thread = p2.locator('[data-place-thread]');
			await expect(thread).toBeVisible({ timeout: 15_000 });
			await thread.locator('[data-back]').click();
			await expect(thread).toHaveCount(0);
			await expect(stage).toBeVisible();
			await p2.waitForTimeout(300);
			const g = await p2.evaluate(() => (window as unknown as CityHook).__venue?.stats().geometries ?? -1);
			stats.push(g);
			await p2.locator('.venue-stage .vs-bar').getByRole('button', { name: 'Close' }).click();
			await expect(p2.locator('.venue-stage')).toHaveCount(0);
		}
		test.info().annotations.push({ type: 'geometries', description: stats.join(', ') });
		console.log(`geometries per visit (${three.join(', ')}): ${stats.join(', ')}`);
		// the first round visits each of the three once (their recipes warm up); every later visit stays within +5 of it
		const first = Math.max(...stats.slice(0, 3));
		for (const g of stats.slice(3)) expect(g, `geometries per visit: ${stats.join(', ')}`).toBeLessThanOrEqual(first + 5);
	} finally {
		await c2.close();
	}
});
