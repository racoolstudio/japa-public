import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { devSet, dismissToasts, recordToasts, ROOT, settle, signup, uniqueHandle, waitForToast } from './helpers';

/**
 * Home interactions (docs/SIM-SPEC.md §3.8): a piece's card in the room's view mode, the sleep sequence on
 * the stage (data-seq), "Go home first" travelling and sleeping in one tap, and a powered TV's Watch.
 * Update 3 (real kitchens): the squat cooks at Tunde's stove for ₦300 kerosene with the pot and the flame on the stage;
 * a self-con with no burner says "No stove · Buy a kerosene stove" (the shop's Kitchen tab) and offers Eat out; once the
 * stove is bought, Cook works and the pot goes on it. The engine refuses a forged cook with no cooker.
 */
const SHOTS = path.join(ROOT, '.qa/sim/B/shots');
const KSHOTS = path.join(ROOT, '.qa/upd3/K/e2e');
/** the stage's kitchen state (RoomStage dev hook): the pot on the cooker, its flame, the steam, a fridge door */
const kitchen = (page: Page) => page.evaluate(() => (window as unknown as { __room?: { kitchen(): { pot: { x: number; y: number; z: number; scale: number } | null; flame: boolean; steam: boolean; door: number } } }).__room?.kitchen() ?? null);
/** the editor's cash (minor units), from the saved state */
const cashOf = async (page: Page) => Number(await page.locator('.editor').first().getAttribute('data-cash'));
const energy = async (page: Page) => Number((await page.locator('.hud .stat[aria-label^="Energy "]').first().getAttribute('aria-label'))?.match(/^Energy (\d+)/)?.[1] ?? NaN);
const roomStage = (page: Page) => page.locator('.stagebox .stage');

async function openRoom(page: Page) {
	await page.goto('/play/home');
	await expect(roomStage(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await settle(page, 1000);
}
/** List mode: the room's accessible piece list; "Use" on the bed you sleep on (the mattress, else the mat) opens its card */
async function useFromList(page: Page) {
	await page.getByRole('tab', { name: 'List' }).click();
	const row = page.locator('.lrow[data-key="mattress"], .lrow[data-key="mat"], .lrow[data-key="foam66"]').first();
	await expect(row).toBeVisible();
	await row.getByRole('button', { name: 'Use' }).click();
	const card = page.locator('[data-use-card]');
	await expect(card).toBeVisible();
	return card;
}

test.describe.configure({ mode: 'serial' });

test('sleep from the piece card: the sequence plays, the toast lands, energy rises', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3K_h');
	await signup(page, handle, 'lagos');
	devSet(handle, 'energy=40', 'belle=80', 'cooldowns.rest=0', 'at=home', 'shift=null');
	await openRoom(page);
	await page.screenshot({ path: path.join(SHOTS, 'home-412.png') });
	const e0 = await energy(page);
	await recordToasts(page);
	await dismissToasts(page);
	const card = await useFromList(page);
	const sleep = card.locator('[data-use="sleep"]');
	await expect(sleep).toBeEnabled();
	await expect(sleep).toContainText('Sleep');
	await sleep.click();
	await expect(roomStage(page)).toHaveAttribute('data-seq', 'sleep', { timeout: 10_000 });
	await page.waitForTimeout(1500);
	await page.screenshot({ path: path.join(SHOTS, 'home-sleep-412.png') });
	await waitForToast(page, /You lay down small/);
	await expect.poll(() => energy(page), { timeout: 15_000 }).toBeGreaterThan(e0);
	// the sequence ends by itself (about 6 s)
	await expect(roomStage(page)).not.toHaveAttribute('data-seq', /.+/, { timeout: 15_000 });
});

test('away from home: the card says Go home first, and one tap travels and sleeps', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3K_g');
	await signup(page, handle, 'lagos');
	devSet(handle, 'energy=40', 'belle=80', 'cooldowns.rest=0', 'at=ojuelegba', 'shift=null');
	await openRoom(page);
	await recordToasts(page);
	await dismissToasts(page);
	const card = await useFromList(page);
	const sleep = card.locator('[data-use="sleep"]');
	await expect(sleep).toContainText('Go home first');
	await sleep.click();
	await waitForToast(page, /You lay down small/, 30_000);
	await expect(page.locator('.hud')).toBeVisible();
});

test('Houston couch: the host’s big TV, with power on, gives +4✨', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3K_t');
	await signup(page, handle, 'lagos');
	// abroad the grid never goes (gridHours 24): the host's TV always has power
	devSet(handle, 'phase=abroad', 'city=houston', 'currency=USD', 'housing=couch', 'status=student', 'at=home', 'cooldowns.homeFun=0', 'vibes=50', 'stamps=lagos,houston');
	await openRoom(page);
	await recordToasts(page);
	await dismissToasts(page);
	await page.locator('[data-quick="list"]').click();
	await page.locator('[data-use-list] [data-use-piece="bigTv"]').click();
	const card = page.locator('[data-use-card]');
	const watch = card.locator('[data-use="watch"]');
	await expect(watch).toContainText('Watch TV');
	await expect(watch).toBeEnabled();
	await watch.click();
	await expect(roomStage(page)).toHaveAttribute('data-seq', 'watch', { timeout: 10_000 });
	await waitForToast(page, /\+4✨/);
	await page.screenshot({ path: path.join(SHOTS, 'home-watch-412.png') });
});

test('squat: Cook at Tunde\'s kerosene stove, the pot and the flame on it, ₦300 kerosene', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3K_c');
	await signup(page, handle, 'lagos');
	devSet(handle, 'housing=squat', 'energy=80', 'belle=40', 'cash=20000', 'at=home', 'shift=null');
	await openRoom(page);
	await recordToasts(page);
	await dismissToasts(page);
	const cook = page.locator('[data-quick="cook"]');
	await expect(cook).toBeEnabled();
	await expect(cook).toHaveAttribute('title', /Tunde's kerosene stove.*₦300 kerosene/);
	const cash0 = await cashOf(page);
	// the stove is a fixed prop of the room you can tap too: its card says the same
	await page.locator('[data-quick="list"]').click();
	await page.locator('[data-use-list] [data-use-piece="hostStove"]').click();
	const card = page.locator('[data-use-card]');
	await expect(card.locator('[data-use="cook"]')).toContainText(/Tunde's kerosene stove.*₦600 \+ ₦300 kerosene/);
	await card.locator('[data-use="cook"]').click();
	await expect(roomStage(page)).toHaveAttribute('data-seq', 'cook', { timeout: 10_000 });
	// the pot goes on the stove and the flame is lit while you stir
	await expect.poll(async () => (await kitchen(page))?.pot?.scale ?? 0, { timeout: 8_000 }).toBeGreaterThan(0.5);
	expect((await kitchen(page))?.flame).toBe(true);
	await page.screenshot({ path: path.join(KSHOTS, 'squat-cook-412.png') });
	await waitForToast(page, /Cook at home on Tunde's kerosene stove\. Kerosene ₦300/, 20_000);
	await expect(roomStage(page)).not.toHaveAttribute('data-seq', /.+/, { timeout: 15_000 });
	// the pot is gone with the sequence; the money is the food and the kerosene
	expect((await kitchen(page))?.pot).toBeNull();
	await expect.poll(() => cashOf(page), { timeout: 10_000 }).toBe(cash0 - 90_000);
});

test('self-con with no burner: "No stove · Buy a kerosene stove", Eat out; a stove makes Cook work with the pot', async ({ page }) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3K_s');
	await signup(page, handle, 'lagos');
	devSet(handle, 'housing=selfcon', 'energy=80', 'belle=40', 'cash=60000', 'at=home', 'shift=null');
	await openRoom(page);
	await recordToasts(page);
	await dismissToasts(page);
	// the quick bar's Cook reads No stove and opens the choice
	const cook = page.locator('[data-quick="cook"]');
	await expect(cook).toHaveAttribute('data-no-stove', '');
	await expect(cook).toContainText('No stove');
	await cook.click();
	const choice = page.locator('[data-no-stove-card]');
	await expect(choice).toBeVisible();
	await expect(choice.locator('[data-buy-stove]')).toContainText('No stove · Buy a kerosene stove ₦8,000');
	await expect(choice.locator('[data-eat-out]')).toContainText('Eat out');
	await expect(choice.locator('[data-eat-out]')).toContainText(/Rice & beans|Amala|₦/);
	await page.screenshot({ path: path.join(KSHOTS, 'selfcon-nostove-412.png') });
	// the kitchenette's own card says the same
	await choice.getByRole('button', { name: 'Close' }).click();
	await page.locator('[data-quick="list"]').click();
	await page.locator('[data-use-list] [data-use-piece="kitchenette"]').click();
	await expect(page.locator('[data-use-card] [data-buy-stove]')).toContainText('Buy a kerosene stove ₦8,000');
	// the engine refuses a forged cook with no cooker
	const forged = await page.evaluate(async () => {
		const fd = new FormData();
		fd.set('type', 'eat');
		fd.set('key', 'cook');
		fd.set('at', 'home');
		const r = await fetch('/play/home?/act', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true' } });
		return r.text();
	});
	expect(forged).toMatch(/No stove here/);
	// Buy: the shop opens on its Kitchen tab
	await page.locator('[data-use-card] [data-buy-stove]').click();
	await expect(page.locator('[data-cat="kitchen"]')).toHaveClass(/\bon\b/);
	await page.locator('[data-card="keroStove"]').click();
	const buy = page.locator('[data-buy-all]');
	await expect(buy).toContainText('₦8,000');
	await buy.click();
	if (/Tap again/.test(await buy.innerText({ timeout: 2_000 }).catch(() => ''))) await buy.click();
	await waitForToast(page, /delivered/i, 20_000);
	await page.locator('[data-done]').click();
	await dismissToasts(page);
	// now Cook works: the pot goes on your own stove, flame lit, no kerosene fee
	const cook2 = page.locator('[data-quick="cook"]');
	await expect(cook2).not.toHaveAttribute('data-no-stove', '');
	await expect(cook2).toBeEnabled({ timeout: 15_000 });
	await expect(cook2).toHaveAttribute('title', /your kerosene stove · \+35🍲 · ₦600$/);
	await cook2.click();
	await expect(roomStage(page)).toHaveAttribute('data-seq', 'cook', { timeout: 10_000 });
	await expect.poll(async () => (await kitchen(page))?.pot?.scale ?? 0, { timeout: 8_000 }).toBeGreaterThan(0.5);
	expect((await kitchen(page))?.flame).toBe(true);
	await page.screenshot({ path: path.join(KSHOTS, 'selfcon-cook-412.png') });
	await waitForToast(page, /Cook at home\. Gas/, 20_000);
	await expect(roomStage(page)).not.toHaveAttribute('data-seq', /.+/, { timeout: 15_000 });
});
