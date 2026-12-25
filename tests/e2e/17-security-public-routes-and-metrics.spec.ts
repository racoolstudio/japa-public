import { expect, test, type Page } from '@playwright/test';
import { login, PASSWORD, settle, signup, uniqueHandle } from './helpers';

/**
 * Security package "public-routes-and-metrics" (docs/SECURITY-AUDIT.md), the parts a player can see. The dev server
 * runs RATE_LIMIT=off, so the limits themselves are proven by .qa/secfix/public-routes-and-metrics/harness/probe.ts;
 * this spec checks that normal play still works and that the visible refusals read right.
 */

/** Pretends this browser has alerts on and counts unsubscribe() calls in localStorage (it survives the logout navigation). */
async function fakePushSubscription(page: Page) {
	await page.addInitScript(() => {
		const sw = navigator.serviceWorker;
		if (!sw) return;
		const sub = {
			endpoint: 'https://fcm.googleapis.com/fcm/send/secfix-e2e-fake',
			unsubscribe: async () => {
				localStorage.setItem('__unsub', String(Number(localStorage.getItem('__unsub') ?? 0) + 1));
				return true;
			}
		};
		Object.defineProperty(sw, 'getRegistration', { configurable: true, value: async () => ({ pushManager: { getSubscription: async () => sub } }) });
	});
}
const unsubs = (page: Page) => page.evaluate(() => Number(localStorage.getItem('__unsub') ?? 0));
/** The page has started up (root layout's onMount, where the logout listener is installed). */
const started = (page: Page) => page.waitForFunction(() => document.documentElement.dataset.ready === '1');
async function loggedOut(page: Page) {
	await page.goto('/play');
	await expect(page).toHaveURL(/\/login|\/$/);
}

test('signup lands in the city; a reserved handle is refused; a taken inbox answers like a free one; the age question', async ({ page }) => {
	test.setTimeout(300_000);
	const handle = uniqueHandle('sfx');
	await signup(page, handle);
	await expect(page).toHaveURL(/\/play\?welcome=1/);

	// a fresh browser (logged out) tries the reserved name, then a +tag spelling of the same inbox
	const fresh = await page.context().browser()!.newContext({ baseURL: 'http://localhost:5173' });
	const p2 = await fresh.newPage();
	const fillForm = async (h: string, email: string, year: string) => {
		await p2.goto('/signup');
		await p2.locator('.stage:is([data-figure="avatar"], [data-figure="kit"])').first().waitFor({ timeout: 30_000 }).catch(() => {});
		await settle(p2);
		await p2.fill('#handle', h);
		await p2.fill('#email', email);
		await p2.fill('#password', PASSWORD);
		await p2.fill('#birthYear', year);
	};
	const tryForm = async (h: string, email: string, year = '1995') => {
		await fillForm(h, email, year);
		await p2.getByRole('button', { name: 'Be born' }).click();
		const err = p2.locator('#signup-error');
		await err.waitFor({ timeout: 20_000 });
		return (await err.innerText()).trim();
	};
	// Wave 0.6: the trust promise sits under the button, four lines
	await p2.goto('/signup');
	await expect(p2.locator('[data-trust-promise] li')).toHaveCount(4);
	await expect(p2.locator('[data-trust-promise]')).toContainText('No top-ups: nothing here is for sale.');
	expect(await tryForm('Japa_Support', `${uniqueHandle('sfr')}@example.test`)).toMatch(/kept for the Japa team/);
	await expect(p2.locator('#handle')).toHaveAttribute('aria-invalid', 'true');
	// RESERVED-HANDLES: two affixes no longer slip through, and ordinary words with "admin" inside are fine
	expect(await tryForm('TheJapaTeam', `${uniqueHandle('sfr')}@example.test`)).toMatch(/kept for the Japa team/);

	// Wave 0.3: the borderline year asks about the birthday; under 18 is refused, nothing is made, and the same browser
	// gets the same answer for a while even with another year
	const y18 = String(new Date(Date.now() + 3_600_000).getUTCFullYear() - 18);
	await fillForm(uniqueHandle('sfb'), `${uniqueHandle('sfb')}@example.test`, y18);
	await expect(p2.getByText('I have had my 18th birthday this year')).toBeVisible();
	const kid = uniqueHandle('sfk');
	expect(await tryForm(kid, `${kid}@example.test`, String(Number(y18) + 4))).toMatch(/18 and over/);
	expect(await tryForm(uniqueHandle('sfk'), `${uniqueHandle('sfk')}@example.test`, '1990')).toMatch(/18 and over/);
	await fresh.close();

	// EMAIL-ENUM: a +tag spelling of a taken inbox gets the same answer as a free one (a new life, logged in) ...
	const third = await page.context().browser()!.newContext({ baseURL: 'http://localhost:5173' });
	const p3 = await third.newPage();
	const twin = uniqueHandle('sfy');
	await p3.goto('/signup');
	await p3.locator('.stage:is([data-figure="avatar"], [data-figure="kit"])').first().waitFor({ timeout: 30_000 }).catch(() => {});
	await settle(p3);
	await p3.fill('#handle', twin);
	await p3.fill('#email', `${handle}+second@example.test`);
	await p3.fill('#password', PASSWORD);
	await p3.fill('#birthYear', '1990');
	await p3.getByRole('button', { name: 'Be born' }).click();
	await expect(p3).toHaveURL(/\/play\?welcome=1/, { timeout: 30_000 });
	await third.close();
	// ... and neither address logs in until it is verified: the handle is the way in (so trying says nothing)
	const origin = 'http://localhost:5173';
	const ctx2 = await page.context().browser()!.newContext({ baseURL: origin });
	const viaApi = async (who: string) => (await ctx2.request.post('/login', { form: { who, password: PASSWORD }, headers: { origin, accept: 'application/json', 'x-sveltekit-action': 'true' }, maxRedirects: 0 })).json();
	expect((await viaApi(`${handle}+second@example.test`)).type).toBe('failure');
	expect((await viaApi(`${handle}@example.test`)).type).toBe('failure');
	expect((await viaApi(twin)).type).toBe('redirect');
	await ctx2.close();
});

test('every logout form also turns this browser’s alerts off, and "every device" still ends the other sessions', async ({ page, browser }) => {
	test.setTimeout(300_000);
	await fakePushSubscription(page);
	let serverForgets = 0;
	page.on('request', (r) => {
		if (r.method() === 'POST' && r.url().endsWith('/api/push/unsubscribe') && (r.postData() ?? '').includes('secfix-e2e-fake')) serverForgets++;
	});
	const handle = uniqueHandle('sfl');
	await signup(page, handle);

	// a second device on the same account
	const other = await browser.newContext({ baseURL: 'http://localhost:5173' });
	const phone = await other.newPage();
	await login(phone, handle);

	// 1. the logout page, "Log out here"
	await page.goto('/logout');
	await started(page);
	await page.getByRole('button', { name: 'Log out here' }).click();
	await page.waitForURL((u) => u.pathname === '/');
	expect(await unsubs(page)).toBe(1);
	expect(serverForgets).toBe(1);
	await loggedOut(page);
	// the other device is still in
	await phone.goto('/play/me');
	await expect(phone).toHaveURL(/\/play\/me/);

	// 2. the logout page, "Log out of every device": the button's everywhere=1 survives the held submit
	await login(page, handle);
	await page.goto('/logout');
	await started(page);
	await page.getByRole('button', { name: 'Log out of every device' }).click();
	await page.waitForURL((u) => u.pathname === '/');
	expect(await unsubs(page)).toBe(2);
	expect(serverForgets).toBe(2);
	await loggedOut(page);
	await phone.goto('/play');
	await expect(phone).toHaveURL(/\/login|\/$/);
	await other.close();

	// 3. the Log out button on /play/me (a form in another file, covered by the same listener)
	await login(page, handle);
	await page.goto('/play/me');
	await started(page);
	await page.locator('form[action="/logout"] button', { hasText: 'Log out' }).last().click();
	await page.waitForURL((u) => u.pathname === '/');
	expect(await unsubs(page)).toBe(3);
	expect(serverForgets).toBe(3);
	await loggedOut(page);

	// 4. a browser with nothing to drop (the lookup settles at once, inside the click's own submit event): the held
	// submit must still go out; Chromium ignores a requestSubmit made during a submit event, so it is sent from a fresh task
	await login(page, handle);
	await page.goto('/logout');
	await started(page);
	await page.evaluate(() => Object.defineProperty(navigator.serviceWorker, 'getRegistration', { configurable: true, value: async () => undefined }));
	await page.getByRole('button', { name: 'Log out here' }).click();
	await page.waitForURL((u) => u.pathname === '/');
	expect(await unsubs(page)).toBe(3);
	await loggedOut(page);
});

test('public endpoints: long login names, the metric allowlist, the advertise form and a dead login link', async ({ page }) => {
	const origin = 'http://localhost:5173';
	const form = (data: Record<string, string>) => ({ form: data, headers: { origin, accept: 'application/json', 'x-sveltekit-action': 'true' }, maxRedirects: 0 });

	// DOS-1: a name longer than any email is refused before it becomes a query or a bucket key
	const long = await page.request.post('/login', form({ who: 'w'.repeat(5000), password: 'nope-nope' }));
	const lj = await long.json();
	expect(lj.type).toBe('failure');
	expect(lj.status).toBe(400);
	expect(lj.data).toContain('Wrong handle, email or password.');

	// AUTHZ-7: the browser keys still count; the engine and signup keys do not
	const metric = (k: string) => page.request.post('/api/metric', { data: { k }, headers: { 'content-type': 'application/json' } }).then((r) => r.status());
	expect(await metric('share:room:link')).toBe(204);
	expect(await metric('score:start')).toBe(204);
	expect(await metric('prop:evicted')).toBe(400);
	expect(await metric('score:signup')).toBe(400);

	// GROW-2 / EMAIL-REDOS: the advertise form still takes a real request, refuses a 300-character email fast
	const t0 = Date.now();
	const bad = await page.request.post('/advertise', form({ business: 'Probe', email: 'a@' + '.'.repeat(20_000) + '@', slot: 'stats', message: '' }));
	expect((await bad.json()).status).toBe(400);
	expect(Date.now() - t0).toBeLessThan(2000);
	expect((await (await page.request.post('/advertise', form({ business: 'Probe', email: 'x'.repeat(300) + '@example.test', slot: 'stats', message: '' }))).json()).status).toBe(400);
	await page.goto('/advertise');
	await page.fill('#business', 'Secfix Remit');
	await page.fill('#email', 'ads@example.test');
	await page.fill('#message', 'Cheap transfers home');
	await page.getByRole('button', { name: 'Request a slot' }).click();
	await expect(page.getByText('Got it.')).toBeVisible();

	// AUTH-LOCKOUT: the login link page with a token that is not (or no longer) valid
	await page.goto('/login/link?token=' + 'A'.repeat(43));
	await expect(page.getByRole('heading', { name: 'That link is dead.' })).toBeVisible();
});
