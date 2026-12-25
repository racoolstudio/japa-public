import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { devSet, signup, uniqueHandle, waitForToast } from './helpers';

/**
 * Two players, two browser contexts: gist, the governor election, squads,
 * direct messages, knocking, and reporting someone to immigration.
 */
let ctxA: BrowserContext;
let ctxB: BrowserContext;
let a: Page;
let b: Page;
const ha = uniqueHandle('e2ea');
const hb = uniqueHandle('e2eb');

test.beforeAll(async ({ browser }) => {
	ctxA = await browser.newContext();
	ctxB = await browser.newContext();
	a = await ctxA.newPage();
	b = await ctxB.newPage();
	await signup(a, ha);
	await signup(b, hb);
});
test.afterAll(async () => {
	await ctxA?.close();
	await ctxB?.close();
});

test('gist post appears in /play/gist', async () => {
	const text = `gist from ${ha} ${Date.now()}`;
	await a.goto('/play/gist');
	// first page of the run: the dev server may still be compiling, so wait for the app to hydrate before posting
	await a.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
	await a.locator('textarea[name=body]').fill(text);
	await a.getByRole('button', { name: 'Post', exact: true }).click();
	await waitForToast(a, /Gist posted/);
	await expect(a.locator('.card').filter({ hasText: text }).first()).toBeVisible();
	await a.goto('/play/gist');
	await expect(a.locator('.card').filter({ hasText: text }).first()).toBeVisible();
	await expect(a.locator('.card').filter({ hasText: text }).first()).toContainText(`@${ha}`);
});

test('governor: run, then the other account votes', async () => {
	devSet(ha, 'cash=500000'); // nomination form is ₦50,000
	await a.goto('/play/gov');
	await a.locator('input[name=manifesto]').fill(`Light and roads, by ${ha}`);
	await a.getByRole('button', { name: 'Pay and run' }).click();
	await waitForToast(a, /You are running for Governor/);
	await expect(a.getByText('You are on the ballot')).toBeVisible();

	await b.goto('/play/gov');
	const cand = b.locator('.item').filter({ hasText: `@${ha}` });
	await expect(cand).toBeVisible();
	await cand.getByRole('button', { name: 'Vote', exact: true }).click();
	await waitForToast(b, new RegExp(`Voted for @${ha}`));
	await expect(cand.getByRole('button', { name: 'Voted' })).toBeVisible();
	await expect(cand).toContainText(/\b1 vote\b/);
});

test('squad: create, join by code, both see the squad channel', async () => {
	const name = `Sq${Date.now().toString(36).slice(-5)}`;
	// the create / join card lives on the Squad tab
	await a.goto('/play/chat?c=squad');
	await a.locator('input[name=name]').fill(name);
	await a.getByRole('button', { name: 'Create', exact: true }).click();
	// invite codes are 15 characters (security audit AUTHZ-1); the join box must take them whole
	const t = await waitForToast(a, /Squad created\. Invite code: [A-Z0-9]{15}/);
	const code = t.match(/code: ([A-Z0-9]{15})/)![1];

	await b.goto('/play/chat?c=squad');
	await b.locator('input[name=code]').fill(code);
	await b.getByRole('button', { name: 'Join', exact: true }).click();
	await waitForToast(b, new RegExp(`You joined ${name}`));

	for (const p of [a, b]) {
		await p.goto('/play/chat?c=squad');
		const header = p.locator('.card').filter({ hasText: 'invite code' });
		await expect(header).toContainText(name);
		await expect(header).toContainText(code);
		await expect(header).toContainText(`@${ha}`);
		await expect(header).toContainText(`@${hb}`);
		await expect(p.locator('textarea[name=body]')).toHaveAttribute('placeholder', /Squad/);
	}
	const msg = `squad hello ${Date.now()}`;
	await a.locator('textarea[name=body]').fill(msg);
	await a.getByRole('button', { name: 'Send', exact: true }).click();
	// the other member sees it in the squad channel
	await b.goto('/play/chat?c=squad');
	await expect(b.getByText(msg).first()).toBeVisible();
	// the sender should still be looking at the squad channel, with their message in it
	await expect.soft(a, 'sender stays on ?c=squad after sending').toHaveURL(/c=squad/);
	await expect.soft(a.locator('textarea[name=body]'), 'composer still addresses the squad').toHaveAttribute('placeholder', /Squad/);
	await expect(a.getByText(msg).first(), 'sender sees own squad message without reloading').toBeVisible();
});

test('DM between the two accounts', async () => {
	const m1 = `dm hi ${Date.now()}`;
	await a.goto(`/play/dm/${hb}`);
	await a.locator('textarea[name=body]').fill(m1);
	await a.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(a.getByText(m1).first()).toBeVisible();

	await b.goto(`/play/dm/${ha}`);
	await expect(b.getByText(m1).first()).toBeVisible();
	const m2 = `dm reply ${Date.now()}`;
	await b.locator('textarea[name=body]').fill(m2);
	await b.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(b.getByText(m2).first()).toBeVisible();

	// the open DM page polls every 4 s
	await expect(a.getByText(m2).first()).toBeVisible({ timeout: 20_000 });
	await a.goto('/play/chat');
	// the DM is a row in the inbox (SIM-SPEC §6.2), not the old "📩 @handle" chip
	await expect(a.locator(`[data-chat="${hb}"]`)).toBeVisible();
	await b.goto('/play/me');
	await expect(b.locator('.feed')).toContainText(`📩 @${ha}`);
});

test('a third player cannot read their DM or their squad (page, data endpoint, API)', async ({ browser }) => {
	// the channel names come from A's own polling: dm:<lo>:<hi> and squad:<id>
	const dmReq = a.waitForRequest(/\/api\/chat\?c=dm%3A/, { timeout: 20_000 });
	await a.goto(`/play/dm/${hb}`);
	const dm = new URL((await dmReq).url()).searchParams.get('c')!;
	const sqReq = a.waitForRequest(/\/api\/chat\?c=squad%3A/, { timeout: 20_000 });
	await a.goto('/play/chat?c=squad');
	const squad = new URL((await sqReq).url()).searchParams.get('c')!;
	const [lo, hi] = dm.split(':').slice(1);

	const ctxC = await browser.newContext();
	try {
		const c = await ctxC.newPage();
		await signup(c, uniqueHandle('e2ec'));
		const secret = /dm hi|dm reply|squad hello/;
		// their channels, plus look-alikes: reversed ids and an extra segment
		for (const ch of [dm, squad, `dm:${hi}:${lo}`, `${dm}:1`]) {
			expect((await c.request.get(`/api/chat?c=${encodeURIComponent(ch)}`)).status(), `API ${ch}`).toBe(403);
			const data = await c.request.get(`/play/chat/__data.json?c=${encodeURIComponent(ch)}`);
			expect(await data.text(), `data endpoint ${ch}`).not.toMatch(secret);
			await c.goto(`/play/chat?c=${encodeURIComponent(ch)}`);
			await expect(c.getByText(secret), `page ${ch}`).toHaveCount(0);
		}
	} finally {
		await ctxC.close();
	}
	// the two of them still read their own DM and squad
	expect((await a.request.get(`/api/chat?c=${encodeURIComponent(dm)}`)).status()).toBe(200);
	expect((await b.request.get(`/api/chat?c=${encodeURIComponent(squad)}`)).status()).toBe(200);
});

test('profile knock', async () => {
	await a.goto(`/u/${hb}`);
	await a.getByRole('button', { name: /Knock/ }).click();
	await waitForToast(a, new RegExp(`You knocked\\. @${hb} will see it`));
	await b.goto('/play/me');
	await expect(b.locator('.feed')).toContainText(`@${ha} knocked on your door`);
});

test('false report on a player abroad: "Fined" toast', async () => {
	// the Report button only shows on abroad profiles; move B to London directly
	devSet(hb, 'phase=abroad', 'city=london', 'currency=GBP', 'housing=shared', 'status=student');
	await a.goto(`/u/${hb}`);
	await expect(a.locator('.chip.accent')).toContainText(/🇬🇧/);
	// a tap before hydration is a plain form post: it reports at once and skips the arming tap (seen on a loaded machine)
	await a.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
	// two taps: the first arms the button ("Tap again: ₦50,000 if false"), the second reports
	const report = a.locator('form:has(input[name="kind"][value="report"]) button');
	await expect(report).toHaveText(`Report @${hb}`);
	await report.click();
	await expect(report).toHaveText(/Tap again/);
	await report.click();
	await waitForToast(a, /Fined/);
	await b.goto('/play/me');
	await expect(b.locator('.feed')).toContainText(/reported you to immigration/);
});

test("squad owner's tools: New code and Remove on the squad card; a member sees neither (AUTHZ-1)", async () => {
	await b.goto('/play/chat?c=squad');
	await b.locator('details.sq summary').click();
	await expect(b.locator('details.sq')).toContainText(`@${ha}`);
	await expect(b.locator('[data-squad-owner]')).toHaveCount(0);
	await expect(b.getByRole('button', { name: 'New code' })).toHaveCount(0);

	await a.goto('/play/chat?c=squad');
	await a.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
	const card = a.locator('details.sq');
	await card.locator('summary').click();
	const owned = a.locator('[data-squad-owner]');
	await expect(owned).toContainText(`@${hb}`);
	await expect(owned.locator('li').filter({ hasText: `@${ha}` })).toContainText('you');
	await expect(a.getByRole('button', { name: `Remove @${hb} from the squad` })).toBeVisible();
	const before = (await card.locator('summary code').innerText()).trim();
	await a.getByRole('button', { name: 'New code' }).click();
	const t = await waitForToast(a, /New invite code: [A-Z0-9]{15}\. Old invites no longer work\./);
	const code = t.match(/code: ([A-Z0-9]{15})/)![1];
	expect(code).not.toBe(before);
	await expect(a.locator('details.sq summary code')).toHaveText(code);

	// the page data reloads after the action: open the card again if it closed
	if (!(await a.locator('details.sq').evaluate((d) => (d as HTMLDetailsElement).open))) await a.locator('details.sq summary').click();
	await a.getByRole('button', { name: `Remove @${hb} from the squad` }).click();
	await waitForToast(a, new RegExp(`@${hb} is out of the squad\\. New invite code: [A-Z0-9]{15}`));
	await b.goto('/play/chat?c=squad');
	await expect(b.getByText('No squad yet')).toBeVisible();
});
