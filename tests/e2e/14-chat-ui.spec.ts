import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';
import { devSet, ROOT, signup, uniqueHandle } from './helpers';

/**
 * Chat UI (SIM-SPEC §6.6): two players in Lagos, X and Y, two browser contexts.
 * X finds Y in Naija and messages them from the profile sheet (its status names the job, Block and Report are quiet
 * text under a line); Y gets a request (a one-time banner "@x wants to message you · View" and a labelled ✉ count on
 * the Chats tab, never the unread badge), opens it from View, accepts and replies; X's Chats badge comes from the 30 s poll; the thread draws mine right and theirs left under "Today"
 * and clears the badge. The composer stays above a simulated keyboard; a locked room peeks and refuses a post
 * inline without losing the text; no horizontal scroll, 44 px controls and 78 % bubbles at 360, 390 and 412 px;
 * and nothing polls while the tab is hidden.
 */
test.describe.configure({ mode: 'serial' });

let ctxX: BrowserContext;
let ctxY: BrowserContext;
let x: Page;
let y: Page;
const hx = uniqueHandle('upd3T_x');
const hy = uniqueHandle('upd3T_y');
const stamp = Date.now().toString(36);
const hello = `naija hello ${stamp}`;
const hi = `hi from x ${stamp}`;
const reply = `hey back ${stamp}`;

/** goto and wait for hydration; the dev server hot-reloads while other builders save, so one retry */
async function open(page: Page, url: string) {
	for (let i = 0; i < 2; i++) {
		try {
			await page.goto(url);
			await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
			return;
		} catch (e) {
			if (i) throw e;
		}
	}
}
async function send(page: Page, text: string) {
	const box = page.locator('textarea[name=body]');
	await box.fill(text);
	await page.getByRole('button', { name: 'Send', exact: true }).click();
	const mine = page.locator('.msg[data-mine="1"]').filter({ hasText: text }).last();
	await expect(mine).toBeVisible();
	return mine;
}
const badge = (page: Page) => page.locator('nav.nav [data-badge]');

test.beforeAll(async ({ browser }) => {
	test.setTimeout(240_000);
	ctxX = await browser.newContext({ viewport: { width: 412, height: 915 } });
	ctxY = await browser.newContext({ viewport: { width: 412, height: 915 } });
	x = await ctxX.newPage();
	y = await ctxY.newPage();
	await signup(x, hx);
	await signup(y, hy);
	// posting in Naija needs a verified email in production; dev allows it, this keeps the test honest either way
	devSet(hx, 'verify=1');
	// Y is a market trader's apprentice: the sheet says "Market trader · Apprentice", not a bare "Apprentice · Lagos"
	devSet(hy, 'verify=1', 'job=trader', 'jobLevel=1');
});
test.afterAll(async () => {
	await ctxX?.close();
	await ctxY?.close();
});

test('X opens Y from Naija, messages them; Y gets a request, accepts and replies; X sees the badge and the thread', async () => {
	test.setTimeout(150_000);
	// Y says something in Naija, so X can tap the name
	await open(y, '/play/chat?c=naija');
	await expect(y.locator('[data-thread="naija"]')).toBeVisible();
	await expect(y.locator('nav.nav'), 'the nav hides on a thread').toHaveCount(0);
	const said = await send(y, hello);
	await expect(said.locator('.tick.ok'), 'the optimistic bubble becomes the server message').toBeVisible({ timeout: 15_000 });

	// X taps Y's handle on that bubble: the profile sheet, then Message
	await open(x, '/play/chat?c=naija');
	const theirs = x.locator('.msg').filter({ hasText: hello }).last();
	await expect(theirs).toBeVisible({ timeout: 15_000 });
	await theirs.getByRole('link', { name: `@${hy}` }).click();
	const sheet = x.locator(`[data-profile-sheet="${hy}"]`);
	await expect(sheet).toBeVisible();
	await expect(sheet.getByRole('heading', { name: `@${hy}` })).toBeVisible();
	await expect(sheet.locator('[data-status]')).toHaveText('💼 Market trader · Apprentice');
	// Block and Report: quiet text under a line, not buttons as loud as Message
	const safe = sheet.locator('.pf-safe');
	await expect(safe.getByRole('button', { name: `Block @${hy}` })).toBeVisible();
	await expect(safe.getByRole('button', { name: `Report @${hy}` })).toBeVisible();
	expect(await safe.locator('button').evaluateAll((els) => els.filter((e) => e.classList.contains('btn')).length)).toBe(0);
	const quietBg = await safe.locator('button').first().evaluate((e) => getComputedStyle(e).backgroundColor);
	expect(quietBg === 'rgba(0, 0, 0, 0)' || quietBg === 'transparent', `Block has no fill (${quietBg})`).toBe(true);
	await x.screenshot({ path: path.join(ROOT, '.qa/upd3/T/profile-sheet.png') });
	await sheet.getByRole('link', { name: /Message/ }).click();
	await x.waitForURL(new RegExp(`/play/dm/${hy}$`, 'i'));
	await x.waitForFunction(() => document.documentElement.dataset.ready === '1');
	const sent = await send(x, hi);
	await expect(sent.locator('.tick.ok')).toBeVisible({ timeout: 15_000 });

	// X waits on another screen: the badge must come from the poll
	await open(x, '/play/me');
	await expect(badge(x)).toHaveCount(0);

	// Y: a new request gets one banner and a labelled count on the Chats tab; the unread badge stays empty
	await open(y, '/play/me');
	await expect(badge(y), 'a request adds nothing to the unread badge').toHaveCount(0);
	await expect(y.locator('nav.nav [data-requests-badge]')).toHaveText(/✉\s*1/);
	const banner = y.locator(`[data-request-banner="${hx}"]`);
	await expect(banner).toBeVisible({ timeout: 15_000 });
	await expect(banner).toContainText(`@${hx} wants to message you`);
	await expect(banner).toContainText(hi);
	await expect(banner.getByRole('link', { name: /View/ })).toHaveAttribute('href', '/play/chat?requests=1');
	await y.screenshot({ path: path.join(ROOT, '.qa/upd3/T/request-banner.png') });
	// once per request: the next page load keeps the count and skips the banner
	await open(y, '/play/me');
	await expect(y.locator('nav.nav [data-requests-badge]')).toHaveText(/✉\s*1/);
	await y.waitForTimeout(2500);
	await expect(y.locator('[data-request-banner]')).toHaveCount(0);
	// View's target: the inbox with Requests already open
	await open(y, '/play/chat?requests=1');
	await expect(y.locator('[data-requests]')).toContainText('Requests (1) · people you have not talked to yet');
	const req = y.locator(`[data-request="${hx}"]`);
	await expect(req).toContainText(hi);
	await req.getByRole('button', { name: 'Accept', exact: true }).click();
	await y.waitForURL(new RegExp(`/play/dm/${hx}$`, 'i'));
	await expect(y.locator('.msg').filter({ hasText: hi })).toBeVisible();
	const back = await send(y, reply);
	await expect(back.locator('.tick.ok')).toBeVisible({ timeout: 15_000 });

	// X: the Chats badge shows 1 within one 30 s poll, without navigating
	await expect(badge(x)).toHaveText('1', { timeout: 40_000 });

	// X opens the thread from the inbox: bubbles right and left under "Today", and the badge clears
	await x.locator('nav.nav a[data-tab="chats"]').click();
	await x.waitForURL(/\/play\/chat$/);
	const row = x.locator(`[data-chat="${hy}"]`);
	await expect(row).toContainText(reply);
	await expect(row.locator('.pill')).toHaveText('1');
	const read = x.waitForRequest((r) => r.url().includes('/api/chat/read') && r.method() === 'POST', { timeout: 20_000 });
	await row.click();
	await x.waitForURL(new RegExp(`/play/dm/${hy}$`, 'i'));
	await expect(x.locator('[data-day]').filter({ hasText: 'Today' }).first()).toBeVisible();
	const list = (await x.locator('[data-msgs]').boundingBox())!;
	const mineBox = (await x.locator('.msg[data-mine="1"] .bubble').filter({ hasText: hi }).boundingBox())!;
	const theirBox = (await x.locator('.msg[data-mine="0"] .bubble').filter({ hasText: reply }).boundingBox())!;
	expect(mineBox.x + mineBox.width, 'mine on the right').toBeGreaterThan(list.x + list.width * 0.75);
	expect(mineBox.x, 'mine on the right').toBeGreaterThan(list.x + list.width * 0.2);
	expect(theirBox.x, 'theirs on the left').toBeLessThan(list.x + list.width * 0.25);
	await read;
	await x.getByRole('link', { name: 'Back to chats' }).click();
	await x.waitForURL(/\/play\/chat$/);
	await expect(badge(x), 'reading the thread clears the badge').toHaveCount(0, { timeout: 15_000 });
	await expect(x.locator(`[data-chat="${hy}"] .pill`)).toHaveCount(0, { timeout: 20_000 });
});

test('412×915 with the keyboard up: the composer stays visible and the last bubble sits above it', async () => {
	await x.setViewportSize({ width: 412, height: 915 });
	await open(x, `/play/dm/${hy}`);
	const ta = x.locator('textarea[name=body]');
	await ta.focus();
	// a phone keyboard takes ~415 px: the visual viewport shrinks to 500
	await x.setViewportSize({ width: 412, height: 500 });
	await x.waitForTimeout(400);
	await expect(ta).toBeFocused();
	const comp = (await x.locator('[data-composer]').boundingBox())!;
	expect(comp.y, 'composer top on screen').toBeGreaterThan(56);
	expect(comp.y + comp.height, 'composer bottom on screen').toBeLessThanOrEqual(501);
	const last = (await x.locator('[data-msgs] .msg').last().boundingBox())!;
	expect(last.y + last.height, 'last bubble above the composer').toBeLessThanOrEqual(comp.y + 1);
	expect(last.y + last.height, 'last bubble in view, not scrolled off').toBeGreaterThan(56);
	await x.setViewportSize({ width: 412, height: 915 });
});

test('a locked 🇬🇧 UK chip opens the peek card with blurred rows', async () => {
	await open(x, '/play/chat');
	const chipUk = x.locator('button[data-room="uk"]');
	await expect(chipUk).toContainText('🇬🇧 UK');
	await expect(chipUk).toContainText('🔒');
	await chipUk.click();
	const dlg = x.getByRole('dialog');
	await expect(dlg.locator('[data-peek="uk"]')).toBeVisible();
	const rows = dlg.locator('[data-peek-row]');
	await expect(rows.first()).toBeVisible();
	expect(await rows.count()).toBeLessThanOrEqual(3);
	const blur = await rows.first().locator('.b').evaluate((el) => getComputedStyle(el).filter);
	expect(blur).toContain('blur(3px)');
	await expect(dlg).toContainText('Land in the UK to join');
	await expect(dlg.getByRole('link', { name: 'Japa desk ›' })).toHaveAttribute('href', '/play/japa');
	await dlg.getByRole('button', { name: 'Close the peek' }).click();
	await expect(dlg).toHaveCount(0);
});

test('a refused post (a locked room by URL) shows the refusal inline and keeps the text', async () => {
	await open(x, '/play/chat?c=uk');
	await expect(x.locator('[data-peek="uk"]'), 'the peek card instead of the thread').toBeVisible();
	const text = `let me in ${stamp}`;
	await x.locator('textarea[name=body]').fill(text);
	await x.getByRole('button', { name: 'Send', exact: true }).click();
	const refusal = x.locator('[data-refusal]');
	await expect(refusal).toBeVisible({ timeout: 15_000 });
	await expect(refusal).toContainText('Land in the UK to join');
	await expect(refusal.getByRole('link', { name: 'Japa desk ›' })).toBeVisible();
	await expect(x.locator('textarea[name=body]'), 'the typed text is never lost').toHaveValue(text);
});

test('blocked from the profile sheet: the DM refuses inline, the bubble says Not sent · Retry, the text stays; unblock restores', async () => {
	// Y blocks X from the DM header's profile sheet
	await open(y, `/play/dm/${hx}`);
	await y.getByRole('button', { name: `@${hx}, view profile` }).click();
	const sheet = y.locator(`[data-profile-sheet="${hx}"]`);
	await expect(sheet.getByRole('button', { name: /Block/ })).toBeVisible();
	await sheet.getByRole('button', { name: /Block/ }).click();
	await expect(sheet).toContainText(`Blocked @${hx}`);
	await expect(sheet.getByRole('button', { name: /Unblock/ })).toBeVisible();
	await sheet.getByRole('button', { name: 'Close' }).click();

	// X writes: refused inline, the bubble turns red with Retry, nothing typed is lost
	await open(x, `/play/dm/${hy}`);
	const text = `are you there ${stamp}`;
	await x.locator('textarea[name=body]').fill(text);
	await x.getByRole('button', { name: 'Send', exact: true }).click();
	const refusal = x.locator('[data-refusal="blocked"]');
	await expect(refusal).toBeVisible({ timeout: 15_000 });
	await expect(refusal).toContainText(`You can't message @${hy}`);
	await expect(x.getByRole('button', { name: 'Not sent · Retry' })).toBeVisible();
	await expect(x.locator('textarea[name=body]')).toHaveValue(text);

	// Y unblocks from the thread's ⋮ menu; X's retry goes through
	await open(y, `/play/dm/${hx}`);
	await expect(y.getByText(`You blocked @${hx}`)).toBeVisible();
	await y.getByRole('button', { name: 'Unblock', exact: true }).click();
	await expect(y.locator('textarea[name=body]')).toBeVisible();
	await x.getByRole('button', { name: 'Not sent · Retry' }).click();
	await expect(x.locator('.msg[data-mine="1"]').filter({ hasText: text }).locator('.tick.ok')).toBeVisible({ timeout: 15_000 });
	await expect(x.getByRole('button', { name: 'Not sent · Retry' })).toHaveCount(0);
});

test('360, 390 and 412 px: no horizontal scroll, controls ≥ 44 × 44, bubbles ≤ 78 %', async () => {
	test.setTimeout(150_000);
	for (const width of [360, 390, 412]) {
		await x.setViewportSize({ width, height: 800 });
		for (const url of ['/play/chat', `/play/dm/${hy}`, '/play/chat?c=naija']) {
			await open(x, url);
			await x.locator('[data-inbox], [data-thread]').first().waitFor();
			await x.waitForTimeout(250);
			const r = await x.evaluate(() => {
				const vis = (el: Element) => {
					const b = el.getBoundingClientRect();
					const cs = getComputedStyle(el);
					return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[inert], [aria-hidden="true"]');
				};
				const scope = [...document.querySelectorAll('[data-inbox], [data-thread], nav.nav')];
				const small: string[] = [];
				for (const root of scope)
					for (const el of root.querySelectorAll('button, a[href], input:not([type=hidden]), textarea, select, summary, [role=menuitem]')) {
						if (!vis(el)) continue;
						// inline links inside text are excepted (a handle on a bubble, a name in a list)
						if (el.matches('.bubble a, .mem a')) continue;
						const b = el.getBoundingClientRect();
						if (b.width < 43.5 || b.height < 43.5) small.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent ?? '').trim().slice(0, 24)}" ${Math.round(b.width)}×${Math.round(b.height)}`);
					}
				const wide: string[] = [];
				for (const m of document.querySelectorAll('.msg')) {
					const bub = m.querySelector('.bubble');
					if (!bub) continue;
					const w = bub.getBoundingClientRect().width;
					const W = (m as HTMLElement).getBoundingClientRect().width;
					if (w > W * 0.78 + 1) wide.push(`${Math.round(w)}/${Math.round(W)}`);
				}
				return { sw: document.scrollingElement!.scrollWidth, iw: window.innerWidth, small, wide };
			});
			expect(r.sw, `${url} at ${width}: no horizontal scroll`).toBeLessThanOrEqual(r.iw);
			expect(r.small, `${url} at ${width}: controls under 44 × 44`).toEqual([]);
			expect(r.wide, `${url} at ${width}: bubbles wider than 78 %`).toEqual([]);
		}
	}
	await x.setViewportSize({ width: 412, height: 915 });
});

test('nothing polls while the tab is hidden; one poll on coming back', async () => {
	test.setTimeout(120_000);
	const inbox = x;
	const thread = await ctxX.newPage();
	// and a place chat (PLACE-CHAT-SPEC §12.6): X stands in the Amala joint, whose chat polls /api/place/chat
	devSet(hx, 'at=buka');
	const place = await ctxX.newPage();
	try {
		await open(inbox, '/play/chat');
		await open(thread, '/play/chat?c=naija');
		await open(place, '/play/chat?c=here');
		await expect(place.locator('[data-place-thread]')).toBeVisible();
		const hits: string[] = [];
		const log = (r: { url(): string }) => {
			const u = new URL(r.url());
			// place chats (PLACE-CHAT-SPEC §12.6) poll /api/place/chat and fetch /api/place/activity: never while hidden either
			if (u.pathname.startsWith('/api/chat') || u.pathname.startsWith('/api/players') || u.pathname.startsWith('/api/place')) hits.push(u.pathname + u.search);
		};
		const hide = (p: Page, hidden: boolean) =>
			p.evaluate((h) => {
				const d = document as unknown as Record<string, unknown>;
				if (h) {
					Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
					Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
				} else {
					delete d.visibilityState;
					delete d.hidden;
				}
				document.dispatchEvent(new Event('visibilitychange'));
			}, hidden);
		await hide(inbox, true);
		await hide(thread, true);
		await hide(place, true);
		inbox.on('request', log);
		thread.on('request', log);
		place.on('request', log);
		// longer than the slowest poll step (20 s) and the inbox (15 s) and nav (30 s) intervals
		await thread.waitForTimeout(32_000);
		expect(hits, 'requests while hidden').toEqual([]);
		const back = thread.waitForRequest((r) => /\/api\/chat\?c=naija/.test(r.url()), { timeout: 5_000 });
		await hide(thread, false);
		await back;
		const again = place.waitForRequest((r) => new URL(r.url()).pathname === '/api/place/chat', { timeout: 5_000 });
		await hide(place, false);
		await again;
		inbox.off('request', log);
		thread.off('request', log);
		place.off('request', log);
	} finally {
		await thread.close();
		await place.close();
		devSet(hx, 'at=home');
	}
});
