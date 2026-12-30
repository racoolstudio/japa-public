import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { clearPendingEvent, devSet, dismissToasts, hudCity, openSheet, recordToasts, row, settle, signup, uniqueHandle, waitForToast } from './helpers';

/**
 * One life, start to finish: born in Lagos, first job, first shift, the Japa desk,
 * the embassy, the flight, the first shift in London. Steps depend on each other,
 * so the group is serial and shares one browser context.
 */
test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('e2e');

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext();
	page = await ctx.newPage();
});
test.afterAll(async () => {
	await ctx?.close();
});

/**
 * Opens the Japa desk and lets its little globe finish building (software WebGL compiles its shaders in one
 * long task, 5–15 s here) before anything is tapped. A moment card over the desk holds the globe back, so
 * close it the way a player would.
 */
async function desk() {
	// a goto to the page you are on is a reload, and SvelteKit puts the scroll back where the last step left it
	// (down by the hustles); the globe is only built on screen, so leave from the top, like a fresh visit
	await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
	await page.goto('/play/japa');
	const built = page.locator('.deskmap .wm:is([data-view="globe"], [data-view="flat"])');
	const moment = page.locator('.moment');
	for (let i = 0; i < 3 && (await page.locator('.deskmap').count()); i++) {
		await expect(built.or(moment).first()).toBeVisible({ timeout: 60_000 });
		if (!(await moment.isVisible())) break;
		await moment.getByRole('button', { name: /^(Close|Continue|Okay)$/ }).first().click();
		await expect(moment).toBeHidden();
	}
	await settle(page);
	await recordToasts(page);
}

test('signup lands on /play?welcome=1 with a start card', async () => {
	await signup(page, handle);
	await expect(page).toHaveURL(/\/play\?welcome=1/);
	await expect(page.locator('.card.accent h2', { hasText: /You were born/ })).toBeVisible();
	await expect(hudCity(page)).toHaveText(/Lagos/);
});

test('take the POS agent job at Ojuelegba and work a shift', async () => {
	await clearPendingEvent(page);
	const dlg = await openSheet(page, 'Ojuelegba');
	await row(dlg, 'POS agent').getByRole('button', { name: 'Take job' }).click();
	await waitForToast(page, /New job: POS agent/);
	await expect(row(dlg, 'POS agent')).toContainText(/your job/);
	await row(dlg, 'POS agent').getByRole('button', { name: /^(Clock in|Shift|Work)$/ }).click();
	await waitForToast(page, /Shift done/);
	await dismissToasts(page);
});

test('eat suya at Ojuelegba', async () => {
	const dlg = await openSheet(page, 'Ojuelegba');
	await dlg.getByRole('button', { name: /^Suya\b/ }).click();
	await waitForToast(page, /^Suya\./);
});

test('collect the daily reward at Home', async () => {
	const dlg = await openSheet(page, 'Home');
	// Wave 0.5: the Blessing card (any 7 days, nothing resets), not a streak that resets on a missed day
	const card = dlg.locator('.card').filter({ has: page.getByRole('heading', { name: /Blessing card/ }) });
	await expect(card).toContainText('Nothing resets.');
	await expect(card).not.toContainText(/streak/i);
	await dlg.getByRole('button', { name: 'Collect', exact: true }).click();
	await waitForToast(page, /Daily blessing: .* Card 1\/7\./);
	await expect(dlg.getByRole('button', { name: 'Collected today' })).toBeDisabled();
	await expect(card).toContainText('1/7');
});

test('bank deposit and withdraw at Marina', async () => {
	const dlg = await openSheet(page, 'Marina');
	await dlg.getByLabel('Deposit amount').fill('1000');
	await dlg.getByRole('button', { name: 'Deposit', exact: true }).click();
	await waitForToast(page, /Saved ₦1,000/);
	await dlg.getByLabel('Withdraw amount').fill('500');
	await dlg.getByRole('button', { name: 'Withdraw', exact: true }).click();
	await waitForToast(page, /Withdrew ₦500/);
	await expect(page.locator('.hud')).toContainText(/saved ₦500\b/);
});

test('apply for a passport: Japa page shows "ready in"', async () => {
	// a Hustler starts with ₦30,000; the passport is ₦70,000
	devSet(handle, 'cash=500000', 'energy=100');
	await desk();
	await page.getByRole('button', { name: /Apply at NIS/ }).click();
	await waitForToast(page, /Passport application lodged/);
	await expect(page.locator('.chip', { hasText: /ready in/ })).toBeVisible();
});

test('choose the UK study plan', async () => {
	const uk = page.locator('.card').filter({ has: page.locator('h3', { hasText: 'United Kingdom' }) });
	await uk.locator('.item').filter({ hasText: 'Student visa' }).getByRole('button', { name: 'Choose' }).click();
	await waitForToast(page, /New plan: .*United Kingdom, study route/);
	await expect(page.locator('h2', { hasText: /United Kingdom · study/ })).toBeVisible();
});

test('hustle: Visa prophecy needs two taps and pays', async () => {
	const item = page.locator('.item').filter({ hasText: 'Visa prophecy' });
	const btn = item.getByRole('button');
	await btn.click();
	await expect(btn).toHaveText(/Tap again/);
	await btn.click();
	await waitForToast(page, /prophecy/i);
});

test('fast-forward: apply to a school until the offer (up to 8 tries)', async () => {
	// cash: 6M is not enough for deposit (£1,000) + visa (£1,266) + ticket (£650) + fees at ~₦2,025/£, so 9M
	devSet(handle, 'english=70', 'savings=4000000', 'cash=9000000', 'passport=ok', 'energy=100');
	await desk();
	await expect(page.locator('.chip', { hasText: 'in hand' })).toBeVisible();
	let got = false;
	for (let n = 1; n <= 8; n++) {
		await page.getByRole('button', { name: 'Apply to a school' }).click();
		const t = await waitForToast(page, new RegExp(`Application #${n}\\b|after ${n} application`));
		if (/received/i.test(t)) {
			got = true;
			break;
		}
	}
	expect(got, 'an offer within 8 applications at 45 % each').toBe(true);
	await expect(page.getByText(/Received after \d+ applications?/)).toBeVisible();
});

test('pay the tuition deposit', async () => {
	await page.getByRole('button', { name: /^Pay deposit/ }).click();
	await waitForToast(page, /Tuition deposit paid/);
});

test('apply for the visa', async () => {
	devSet(handle, 'energy=100');
	await desk();
	const apply = page.getByRole('button', { name: /^Apply · / });
	await expect(apply).toBeEnabled();
	await apply.click();
	await waitForToast(page, /application submitted/);
	await expect(page.getByText(/Decision in/)).toBeVisible();
});

test('visa decision after ~50 s; feed shows it; "Buy ticket" enabled when granted', async () => {
	test.setTimeout(420_000);
	let outcome: 'granted' | 'refused' | null = null;
	for (let attempt = 0; attempt < 3; attempt++) {
		if (attempt > 0) {
			// refused (about 3 % at these odds): fund another application and try again
			devSet(handle, 'cash=9000000', 'energy=100');
			await desk();
			await page.getByRole('button', { name: /^Apply · / }).click();
			await waitForToast(page, /application submitted/);
		}
		await page.waitForTimeout(50_000);
		outcome = null;
		const deadline = Date.now() + 120_000; // "administrative processing" (10 %) doubles the wait
		while (Date.now() < deadline) {
			await desk();
			const text = await page.locator('main').innerText();
			if (/Decision in/.test(text)) {
				await page.waitForTimeout(5000);
				continue;
			}
			if (await page.getByRole('button', { name: 'Buy ticket' }).isEnabled().catch(() => false)) outcome = 'granted';
			else if (/Refused last time/.test(text)) outcome = 'refused';
			break;
		}
		expect(outcome, 'a decision (granted or refused) once the countdown ends').not.toBeNull();
		await page.goto('/play/me');
		await expect(page.locator('.feed')).toContainText(/Student visa (GRANTED|REFUSED)/);
		if (outcome === 'granted') break;
	}
	expect(outcome).toBe('granted');
	await desk();
	await expect(page.getByRole('button', { name: 'Buy ticket' })).toBeEnabled();
});

test('buy the ticket', async () => {
	await desk();
	await page.getByRole('button', { name: 'Buy ticket' }).click();
	await waitForToast(page, /One-way ticket to London/);
});

test('fly: the Japa button needs two taps; HUD chip switches to London', async () => {
	// the button's label changes while armed, so locate it by its form, not its name
	const fly = page.locator('form:has(input[name="type"][value="fly"]) button');
	await expect(fly).toHaveText(/Japa/);
	await expect(fly).toBeEnabled();
	await fly.click();
	await expect(fly).toHaveText(/Tap again to fly/);
	await fly.click();
	await waitForToast(page, /landed in London/);
	await expect(hudCity(page)).toHaveText(/London/);
	await expect(page.locator('h2', { hasText: /You are in London/ })).toBeVisible();
	await page.goto('/play');
	await expect(hudCity(page)).toHaveText(/London/);
});

test('work a fulfilment centre shift abroad', async () => {
	await page.goto('/play');
	await clearPendingEvent(page);
	const dlg = await openSheet(page, 'Tilbury fulfilment centre');
	await row(dlg, 'Fulfilment centre, Tilbury').getByRole('button', { name: /^(Clock in|Work)$/ }).click();
	await waitForToast(page, /Fulfilment centre, Tilbury: \+£/);
});
