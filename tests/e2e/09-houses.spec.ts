import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'node:path';
import { devSet, openSheet, recordToasts, ROOT, settle, signup, uniqueHandle, waitForToast } from './helpers';
import { lagosWeek } from '../../src/lib/game/money.ts';
import { listingsFor } from '../../src/lib/game/houses.ts';
import type { PlayerState } from '../../src/lib/game/types.ts';

/**
 * Japa Houses, through the Houses app's own buttons (PROPERTY-SPEC §5, §7 "09-houses"): renting with an advance, a quit
 * notice and its Pay, the locks changing and the piece held "for the balance", redeemed; buying, moving in (owned, no
 * rent), selling; buying the place you rent from your landlord; listing, an applicant, the advance and rent landing on
 * Saturdays; Uncle Bayo's audit; the fork and NOT FOR SALE cards with navigator.share stubbed; the profile chip, the phone
 * tile, the K shortcut, the settings toggle and the map pin. 09-houses-engine drives the same rules through ?/act.
 */
test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('e2ehu');

async function quiet(c: BrowserContext) {
	// other agents' edits make Vite reload pages mid-test: keep its HMR socket from connecting
	await c.addInitScript(() => {
		const WS = window.WebSocket;
		window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
			return String(protocols ?? '').includes('vite') ? new WS('ws://127.0.0.1:1/') : new WS(url, protocols);
		} as unknown as typeof WebSocket;
	});
}
function db() {
	return new Database(path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db'), { readonly: true, fileMustExist: true });
}
function stateOf(): PlayerState {
	const d = db();
	try {
		const r = d.prepare('select state from players where lower(handle) = lower(?)').get(handle) as { state: string };
		return JSON.parse(r.state) as PlayerState;
	} finally {
		d.close();
	}
}
function feedOf(n = 60): string[] {
	const d = db();
	try {
		const id = (d.prepare('select id from players where lower(handle) = lower(?)').get(handle) as { id: number }).id;
		return (d.prepare('select text from feed where player_id = ? order by id desc limit ?').all(id, n) as { text: string }[]).map((r) => r.text);
	} finally {
		d.close();
	}
}
/** the big moment cards (Keys, Quit, Evicted…) make the page behind inert: read them, then close them */
async function closeMoments(p: Page) {
	for (let i = 0; i < 6; i++) {
		const close = p.locator('.moment').getByRole('button', { name: 'Close' }).first();
		if (!(await close.isVisible().catch(() => false))) return;
		await close.click().catch(() => {});
		await p.waitForTimeout(400);
	}
}
/** opens the Houses app on a tab, settled, with the toast log on and no moment card in the way */
async function houses(tab: 'rent' | 'buy' | 'mine') {
	await page.goto(`/play/houses?tab=${tab}`);
	await expect(page.locator('[data-houses]')).toBeVisible();
	await settle(page);
	await recordToasts(page);
	await closeMoments(page);
}
/** a two-tap ActForm button: arm, then submit */
async function twoTap(btn: ReturnType<Page['locator']>) {
	await btn.click();
	await expect(btn).toHaveClass(/armed/);
	await btn.click();
}
const tenure = () => page.locator('[data-houses] header [data-tenure]');

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext();
	await quiet(ctx);
	// the share sheet: a stub that records what would have gone to the system sheet
	await ctx.addInitScript(() => {
		const w = window as unknown as { __shared?: { text?: string; files: string[] } };
		Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
		Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: { text?: string; files?: File[] }) => { w.__shared = { text: d.text, files: (d.files ?? []).map((f) => f.name) }; } });
	});
	page = await ctx.newPage();
	await signup(page, handle, 'lagos');
	// no allowance: a trust-fund start (1 in 5) gets Daddy's ₦40,000 on the Saturday, and autoPay would clear the notice
	devSet(handle, 'cash=300000', 'loan=null', 'verify=1', 'pendingEvent=null', 'cooldowns.tutorialDone=1', 'cooldowns.allowanceCut=1');
});
test.afterAll(async () => {
	await ctx?.close();
});

test('1. rent with an advance → quit notice → Pay; again → the locks change, the piece is held → redeemed', async () => {
	test.setTimeout(180_000);
	await houses('rent');
	await expect(tenure()).toHaveAttribute('data-tenure', 'staying');
	// Total today for a Lagos self-con: 4 weeks upfront, 10 % agency, 10 % legal, a week of caution (§2.1)
	const row = page.locator('[data-quote="selfcon"]');
	await expect(row).toContainText('Total today ₦46,400');
	await twoTap(row.locator('button'));
	expect(await waitForToast(page, /Moved to Self-con, Yaba\..*₦46,400 today/)).toMatch(/Covered till/);
	await expect(tenure()).toHaveAttribute('data-tenure', 'rented');
	const lease = page.locator('[data-lease="lagos"]');
	await expect(lease).toContainText(/Next rent₦8,000 on Sat \d{1,2} \w{3}/);
	await expect(lease.locator('.board')).toBeVisible();
	// something worth holding: a bed, bought through the room designer's own endpoint
	const rev = stateOf().rooms.lagos!.rev;
	const bought = await page.request.post('/play/home?/home', { multipart: { json: JSON.stringify({ type: 'homeEdit', rev, ops: [{ op: 'buy', tmp: -1, key: 'bed' }] }) }, headers: { origin: new URL(page.url()).origin, 'x-sveltekit-action': 'true' } });
	expect(bought.status()).toBe(200);
	const bedId = stateOf().pieces.find((c) => c.key === 'bed' && c.city === 'lagos')?.id;
	expect(bedId, 'the bed was bought').toBeTruthy();

	// broke on an uncovered Saturday: a notice, not an eviction (§2.1); the banner counts down and offers Pay
	devSet(handle, 'cash=0', 'savings=0', `rentDueAt=${Date.now() - 1000}`, 'leases.lagos.paidUntil=0', 'pendingEvent=null');
	await page.goto('/play/houses?tab=rent');
	await expect(page.locator('.moment')).toContainText('NOTICE TO QUIT');
	await closeMoments(page);
	const banner = page.locator('[data-notice-banner="lagos"]');
	await expect(banner).toContainText(/Quit notice\..*takes the room back in/);
	// the sum explained, the deadline with its time, and what to do when you cannot pay (Pay takes cash, then savings)
	await expect(banner).toContainText('₦8,000 rent + ₦5,000 for the barrister');
	await expect(banner).toContainText(/, on \w{3} \d{1,2} \w{3}, \d{2}:\d{2} Lagos/);
	await expect(banner.locator('[data-short]')).toContainText('Work a shift or sell something');
	await expect(banner.getByRole('button', { name: /Pay ₦13,000/ })).toBeDisabled();
	await expect(page.locator('[data-notice="lagos"]')).toContainText('₦');
	await expect(page.locator('.hud')).toContainText(/Quit notice: .* back in .*Lagos\)\. Pay ₦13,000: ₦8,000 rent/);
	devSet(handle, 'cash=100000');
	await houses('rent');
	await page.locator('[data-notice-banner="lagos"]').getByRole('button', { name: /Pay ₦13,000/ }).click();
	expect(await waitForToast(page, /Paid ₦13,000/)).toMatch(/barrister/);
	await expect(page.locator('[data-notice-banner]')).toHaveCount(0);

	// again, and this time the 3 days (÷ TIME_SCALE) have run out by the time the page loads: the landlord takes it back
	devSet(handle, 'cash=0', 'savings=0', `rentDueAt=${Date.now() - 200_000}`, 'leases.lagos.paidUntil=0', 'pendingEvent=null');
	await page.goto('/play/houses?tab=rent');
	await expect(page.locator('.moment')).toContainText('Evicted', { timeout: 15_000 });
	await expect(page.locator('.moment')).toContainText(/for the balance/);
	// it waits for you: an eviction card does not close itself after 7 s like the small moments
	await page.waitForTimeout(8_000);
	await expect(page.locator('.moment')).toContainText('Evicted');
	await closeMoments(page);
	// the held piece is on the HUD on every screen, with its deadline
	await expect(page.locator('.hud')).toContainText(/is holding your .* Redeem it by/);
	await expect(tenure()).toHaveAttribute('data-tenure', 'staying');
	const held = page.locator('[data-held]');
	await expect(held).toContainText(/is holding your .* "for the balance"/);
	expect(stateOf().held?.piece.id, 'the bed is held').toBe(bedId);
	// redeemed before the 14 days (÷ TIME_SCALE) run out: back, boxed, the same piece
	devSet(handle, 'cash=100000');
	await houses('rent');
	await page.locator('[data-held]').getByRole('button', { name: /Pay ₦/ }).click();
	expect(await waitForToast(page, /back, in a box/i)).toMatch(/had been (watching|sleeping on|using) it/);
	await expect(page.locator('[data-held]')).toHaveCount(0);
	const s = stateOf();
	expect(s.held).toBeNull();
	expect(s.pieces.find((c) => c.id === bedId)?.at, 'the bed came back boxed').toBeNull();
});

test('2. buy a listing → the Keys card → move in (owned, dues not rent) → sell', async () => {
	test.setTimeout(180_000);
	devSet(handle, 'cash=20000000', 'badTenantUntil=null', 'pendingEvent=null');
	const i = listingsFor('lagos', lagosWeek(Date.now())).findIndex((l) => l.quirk !== 'receiptOnly' && l.quirk !== 'sittingTenant' && l.key !== 'lagos.mushin');
	expect(i).toBeGreaterThanOrEqual(0);
	await houses('buy');
	const card = page.locator(`[data-listing="${i}"]`);
	await expect(card).toContainText('Total today');
	await expect(card).toContainText(/Net worth after: −₦/);
	await expect(card.locator('button')).toHaveText(/^Buy · /);
	await twoTap(card.locator('button'));
	expect(await waitForToast(page, /Keys collected: /)).toMatch(/Deeds Office of Your Dreams/);
	await expect(page.locator('.moment')).toContainText('KEYS');
	await closeMoments(page);
	await expect(card.getByRole('button', { name: 'Bought ✓' })).toBeDisabled();

	await houses('mine');
	const prop = page.locator('[data-prop]').first();
	await expect(prop).toBeVisible();
	await expect(page.locator('[data-portfolio]')).toContainText('since you bought');
	await prop.getByRole('button', { name: 'Move in' }).click();
	await waitForToast(page, /Moved into your own/);
	await expect(tenure()).toHaveAttribute('data-tenure', 'owned');
	// the Home sheet says so too; a Saturday brings estate dues, never rent
	devSet(handle, `rentDueAt=${Date.now() - 1000}`, 'pendingEvent=null');
	await page.goto('/play');
	// at home the Home chip puts you in your room (C2); the Home sheet is on its own Home menu chip
	const sheet = await openSheet(page, 'Home menu');
	await expect(sheet.locator('[data-tenure]')).toHaveAttribute('data-tenure', 'owned');
	await expect(sheet.locator('[data-tenure]')).toContainText(/Owned · no rent · dues/);
	const feed = feedOf(20).join('\n');
	expect(feed).toMatch(/Estate dues: −₦/);
	expect(feed).not.toMatch(/Rent paid/);

	// selling: the ink must dry (3 days ÷ TIME_SCALE), then two taps
	devSet(handle, `props.0.boughtAt=${Date.now() - 300_000}`, 'pendingEvent=null');
	await houses('mine');
	const cash = stateOf().cash;
	await page.locator('[data-prop] [data-sell] summary').click();
	await expect(page.locator('[data-prop] [data-sell] button')).toHaveText(/^Sell · /);
	await twoTap(page.locator('[data-prop] [data-sell] button'));
	expect(await waitForToast(page, /Sold .* after the agent and the "omo onile release fee"/)).toMatch(/since you bought/);
	await expect(page.locator('[data-empty]')).toBeVisible();
	expect(stateOf().cash).toBeGreaterThan(cash);
});

test('3. buy the place you rent from your own landlord, at "family price"', async () => {
	devSet(handle, 'cash=20000000', 'pendingEvent=null');
	await houses('rent');
	await twoTap(page.locator('[data-quote="selfcon"] button'));
	await waitForToast(page, /Moved to Self-con, Yaba/);
	const fam = page.locator('[data-family]');
	await expect(fam).toContainText('Family price');
	await expect(fam.locator('button')).toHaveText(/^Buy it · /);
	await twoTap(fam.locator('button'));
	expect(await waitForToast(page, /sold you the self-con you rent, at "family price"/)).toMatch(/hand shook|pen shook/);
	await closeMoments(page);
	await expect(tenure()).toHaveAttribute('data-tenure', 'owned');
	const s = stateOf();
	expect(s.props).toHaveLength(1);
	expect(s.residence.lagos).toBe(s.props[0].id);
	expect(s.leases.lagos).toBeUndefined();
});

test('4. let it: List (ask, rules, agent) → an applicant → Accept → rent lands on Saturdays', async () => {
	test.setTimeout(180_000);
	// move out (the house stands empty, its finishes stored), then put up the board
	await houses('rent');
	await twoTap(page.locator('[data-quote="facemeface"] button'));
	await waitForToast(page, /Moved to Face-me-I-face-you/);
	await houses('mine');
	const prop = page.locator('[data-prop]').first();
	await prop.locator('[data-open-list]').click();
	const form = prop.locator('[data-list-form]');
	await form.locator('[data-ask="100"]').click();
	await form.locator('[data-rule="noPets"]').click();
	await expect(form.locator('[data-rule="noPets"]')).toHaveAttribute('aria-pressed', 'true');
	await form.locator('[data-manager="agent"]').click();
	await form.getByRole('button', { name: 'Put up the TO LET board' }).click();
	await waitForToast(page, /Listed Self-con, Yaba at 100 % of market/);
	await expect(prop).toContainText('TO LET');
	// the next applicant now (devSet), instead of 12 h ÷ TIME_SCALE. Not nextAt=0: arrivals nobody saw are caught up in one step
	// (houses.ts arrivals), so an applicant due at 0 lands 63-86 s in the past and can leave before a slow machine taps Accept
	devSet(handle, `props.0.listing.nextAt=${Date.now() - 1000}`, 'pendingEvent=null');
	await houses('mine');
	const app = page.locator('[data-applicant]').first();
	await expect(app).toBeVisible();
	await expect(app).toContainText(/offers \d+ weeks upfront/);
	const name = (await app.locator('b').first().innerText()).trim();
	await app.getByRole('button', { name: 'Accept' }).click();
	expect(await waitForToast(page, /moved into .*You are now somebody's landlord/)).toMatch(/Advance ₦[\d,]+; agent ₦[\d,]+/);
	await closeMoments(page);
	await expect(page.locator('[data-unit="0"]')).toHaveAttribute('data-tenant', name);
	// six Saturdays come due at once, each its own Lagos week: rent lands ("Alert don land") or the tenant left
	devSet(handle, 'props.0.units.0.tenant.paidUntil=0', `rentDueAt=${Date.now() - 6 * 7 * 86_400_000 - 1000}`, 'leases.lagos.paidUntil=9999999999999', 'pendingEvent=null');
	await houses('mine');
	const landed = feedOf(80).some((t) => /^Alert don land: \+₦/.test(t));
	expect(landed || !stateOf().props[0].units[0].tenant, 'rent landed, or the tenant left').toBe(true);
	await expect(page.locator('[data-prop] .ledger')).toBeVisible();
});

test('5. Uncle Bayo: hand it over, weeks pass, the lawyer finds the skim, the card', async () => {
	test.setTimeout(180_000);
	await houses('mine');
	const prop = page.locator('[data-prop]').first();
	const id = stateOf().props[0].id;
	await prop.getByRole('button', { name: 'Give it to Uncle Bayo' }).click();
	await waitForToast(page, /Uncle Bayo now manages/);
	await expect(prop.locator('[data-bayo]')).toContainText('UNCLE BAYO SAYS');
	// a dishonest uncle, and a tenant who pays: re-list if the last one left
	devSet(handle, `cooldowns.secret:bayo:${id}=0.2`, 'pendingEvent=null');
	if (!stateOf().props[0].units[0].tenant) {
		if (!stateOf().props[0].listing) {
			await houses('mine');
			await page.locator('[data-prop] [data-open-list]').click();
			await page.locator('[data-prop] [data-list-form]').getByRole('button', { name: 'Put up the TO LET board' }).click();
			await waitForToast(page, /Listed /);
		}
		devSet(handle, `props.0.listing.nextAt=${Date.now() - 1000}`, 'pendingEvent=null');
		await houses('mine');
		await page.locator('[data-applicant]').first().getByRole('button', { name: 'Accept' }).click();
		await waitForToast(page, /You are now somebody's landlord/);
	}
	devSet(handle, 'props.0.units.0.tenant.paidUntil=0', `rentDueAt=${Date.now() - 3 * 7 * 86_400_000 + 1000}`, 'pendingEvent=null');
	await houses('mine');
	devSet(handle, 'pendingEvent=null');
	await houses('mine');
	await page.locator('[data-bayo]').getByRole('button', { name: /Lawyer/ }).click();
	expect(await waitForToast(page, /THE LAWYER FOUND|found exactly what Uncle Bayo reported/)).toBeTruthy();
	await expect(page.locator('.moment')).toContainText('AUDIT OF UNCLE');
	await closeMoments(page);
	await expect(page.locator('[data-bayo] [data-share-audit]')).toBeVisible();
	// money went missing: Confront / Fire / Keep rings inline, and the manager cannot be swapped while it does
	if (stateOf().pendingEvent?.key === 'bayoReveal') {
		await expect(page.locator('[data-bayo-reveal]')).toBeVisible();
		await expect(page.locator('[data-bayo-reveal]').getByRole('button', { name: 'Keep him' })).toBeVisible();
		await expect(page.locator('[data-prop]').first().getByRole('button', { name: 'Answer Uncle Bayo first' })).toBeDisabled();
	}
	const s = stateOf();
	expect(s.letters?.[0]?.kind).toBe('bayo');
	// the browser never sees his honesty or the true skims
	expect(await (await page.request.get('/play/houses/__data.json')).text()).not.toMatch(/secret:|honesty|skim/);
	devSet(handle, 'pendingEvent=null');
});

test('6. share: the fork card and the NOT FOR SALE stencil, through the share sheet (navigator.share stubbed)', async () => {
	test.setTimeout(180_000);
	devSet(handle, 'cash=20000000', 'pendingEvent=null');
	const plan = await page.request.post('/play?/act', { form: { type: 'choosePlan', dest: 'uk', route: 'study' }, headers: { origin: new URL(page.url()).origin, 'x-sveltekit-action': 'true' } });
	expect(plan.status()).toBe(200);
	await houses('buy');
	const fork = page.locator('[data-fork]');
	await expect(fork).toContainText('SAME MONEY. CHOOSE.');
	await fork.locator('[data-fork-share]').click();
	const sheet = page.locator('.sscard[data-kind="fork"]');
	await expect(sheet.locator('img')).toBeVisible({ timeout: 30_000 });
	await sheet.getByRole('button', { name: 'Share' }).click();
	await expect(sheet).toContainText('Shared.');
	const shared = await page.evaluate(() => (window as unknown as { __shared?: { text?: string; files: string[] } }).__shared);
	expect(shared?.text).toMatch(/Same money\. Choose\..*\/score\?r=c-fork/);
	expect(shared?.files[0]).toBe(`japa-fork-${handle}.png`);
	await sheet.getByRole('button', { name: 'Close' }).click();

	// the stencil: paint it (₦5,000), then share it
	await houses('mine');
	await page.locator('[data-prop]').first().getByRole('button', { name: /^Paint · / }).click();
	await waitForToast(page, /THIS HOUSE IS NOT FOR SALE, stencilled in red/);
	await page.locator('[data-prop] [data-share-sign]').click();
	const sign = page.locator('.sscard[data-kind="sign"]');
	await expect(sign.locator('img')).toBeVisible({ timeout: 30_000 });
	await sign.getByRole('button', { name: 'Share' }).click();
	await expect(sign).toContainText('Shared.');
	const s2 = await page.evaluate(() => (window as unknown as { __shared?: { text?: string; files: string[] } }).__shared);
	expect(s2?.text).toMatch(/^THIS HOUSE IS NOT FOR SALE\. .*\/score\?r=c-sign/);
	await sign.getByRole('button', { name: 'Close' }).click();

	// the Japa desk: your house before you fly, and the fork beside the plan
	await page.goto('/play/japa');
	await closeMoments(page);
	await expect(page.locator('[data-desk-house]')).toContainText(/Your house in Yaba/);
	await expect(page.locator('[data-fork]')).toBeVisible();
});

test('7. the Landlord chip, the phone tile, K, the map pin and the pins opt-out', async () => {
	test.setTimeout(180_000);
	const prof = await (await page.request.get(`/u/${handle}`)).text();
	expect(prof).toMatch(/data-landlord-chip/);
	expect(prof).toMatch(/data-houses-strip/);
	// K opens the Houses app from anywhere in the game (single-key shortcuts are on by default)
	await page.goto('/play/me');
	await settle(page);
	await closeMoments(page);
	await page.keyboard.press('k');
	await expect(page).toHaveURL(/\/play\/houses/);
	// the phone's Houses tile, and the settings switch for the pins
	await page.goto('/play/me');
	await settle(page);
	await recordToasts(page);
	await closeMoments(page);
	await page.locator('.nav').getByRole('link', { name: /Phone/ }).click();
	await page.locator('.phone').getByRole('button', { name: /Settings/ }).click();
	const pins = page.locator('[data-house-pins] input[type="checkbox"]');
	await expect(pins).toBeChecked();
	await pins.click();
	await waitForToast(page, /off the map and your profile/);
	expect(stateOf().hideHouses).toBe(true);
	expect(await (await page.request.get(`/u/${handle}`)).text()).not.toMatch(/data-houses-strip/);
	await page.locator('[data-house-pins] input[type="checkbox"]').click();
	await waitForToast(page, /on the map and your profile again/);
	expect(stateOf().hideHouses).toBeFalsy();
	// the phone's Houses tile opens the app (it used to open the Home place)
	await page.locator('.phone .homebar button').click();
	await page.locator('.phone').getByRole('button', { name: /Houses/ }).click();
	await expect(page).toHaveURL(/\/play\/houses/);
	// your house on the city map: a pin with the stencil (it is signed) and the TO LET board while listed
	await page.goto('/play');
	await page.locator('.cityview .scene.ready').waitFor({ timeout: 60_000 });
	await settle(page);
	const pin = page.locator('[data-house-pin="mine"]').first();
	await expect(pin).toBeAttached({ timeout: 20_000 });
	await expect(pin).toContainText('NOT FOR SALE');
});
