import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { devSet, mobileAudit, ROOT, settle, signup, uniqueHandle } from './helpers';
import { unpackPeaks } from '../../src/lib/sim/placeChat.ts';

/**
 * Place chats, the UI (PLACE-CHAT-SPEC §12.6, builder U). Three fresh Lagos players (throwaway vnU_ accounts), A and B at
 * 412 × 915 in two contexts, C elsewhere:
 * 1. at the same venue, A and B find "Where you are" in the inbox and exchange text through it; the page is
 *    /play/chat?c=here (never a place key in a URL); the empty room shows the rule line, the keeper's card (NPC) and the
 *    empty line; C, at home, gets the home line and no chip, and the API gives C nothing;
 * 2. a real-organisation venue shows "💡 Japa tip" and no character;
 * 3. at the same lot (open now) A and B talk again; ⋯ → Spam reports at once and hides it for A; "Also block" makes the
 *    other side's messages vanish both ways;
 * 4. B is moved away by the game: the next poll shows the away bar and the list is gone; its Report lists what B saw;
 * 5. a shut lot: the composer is the shut line with lotOpensText's own words; the keeper "has gone home";
 * 6. voice notes uploaded through the API (fixtures): the bubbles, the message sheet and the thread at 360 × 800,
 *    390 × 844 and 412 × 915: no sideways scroll, every control ≥ 44 × 44, every bubble ≤ 78 % of its row;
 * 7. phase 2: the interior's "💬 Chat" chip opens the thread over the interior, the back button returns to it;
 *    reduced motion: no slide-in;
 * 8. recording with a fake microphone (Chromium's, fed tests/fixtures/vn/speech5.wav; where this host cannot start it,
 *    C's dev hook plays the same file into a MediaStream): the turn-on sheet, the hands-free recording bar and the preview
 *    at the three sizes; a send that fails keeps the note ("Not sent · Retry"), ‹ asks once ("1 voice note isn't sent"),
 *    Stay, then Retry sends it;
 * 9. from outside (A at home): the place card's "💬 Some talk today" (words, not a button) and "Its chat is for the people
 *    there."; Around here's 💬 with "people are talking there".
 * Rooms used here are emptied first with the dev hooks (POST /api/dev/place-age + /api/dev/place-sweep).
 */
test.describe.configure({ mode: 'serial' });

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const SHOTS = path.join(ROOT, '.qa/vn/U/shots');
mkdirSync(SHOTS, { recursive: true });
const FX = path.join(ROOT, 'tests/fixtures/vn');
const WAV = path.join(ROOT, 'tests/fixtures/vn/speech5.wav');
const LAUNCH_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${WAV}`];
test.use({ permissions: ['microphone'], launchOptions: { args: LAUNCH_ARGS } });
const SIZES: [number, number][] = [
	[360, 800],
	[390, 844],
	[412, 915]
];

let ctxA: BrowserContext;
let ctxB: BrowserContext;
let ctxC: BrowserContext;
let a: Page;
let b: Page;
let c: Page;
const A = uniqueHandle('vnU_a');
const B = uniqueHandle('vnU_b');
const C = uniqueHandle('vnU_c');
const stamp = Date.now().toString(36);
/** a venue with no real organisation behind it (a keeper or a role speaks), and one with (the Japa tip) */
const VENUE = 'library';
const VENUE_NAME = 'Prep centre';
const REAL = 'airport';

type LotInfo = { id: string; cat: string; name: string; open: boolean; res: boolean; opens: string };

/** other builders edit the tree while this runs: keep Vite's HMR socket from connecting (no mid-test reloads, no error overlay) */
async function quiet(ctx: BrowserContext) {
	await ctx.addInitScript(() => {
		const WS = window.WebSocket;
		window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
			return String(protocols ?? '').includes('vite') ? new WS('ws://127.0.0.1:1/') : new WS(url, protocols);
		} as unknown as typeof WebSocket;
	});
}
/**
 * Can Chromium open its fake microphone on this host? Asked once, in a browser of its own (when the capture cannot start,
 * that browser's audio service stays stuck: C's finding in 24-voice-ui).
 */
async function fakeDeviceWorks(): Promise<boolean> {
	const br = await chromium.launch({ args: LAUNCH_ARGS });
	try {
		const ctx = await br.newContext({ permissions: ['microphone'] });
		const p = await ctx.newPage();
		await p.goto(`${BASE}/manifest.webmanifest`);
		const r = await p.evaluate(async () => {
			try {
				const st = await Promise.race([navigator.mediaDevices.getUserMedia({ audio: true }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))]);
				st.getTracks().forEach((t) => t.stop());
				return 'ok';
			} catch (e) {
				return `${(e as Error).name}: ${(e as Error).message}`;
			}
		});
		console.log(`[23-place-chat] Chromium fake microphone: ${r === 'ok' ? 'works (speech5.wav)' : `cannot start here (${r}); the dev hook plays speech5.wav instead`}`);
		return r === 'ok';
	} finally {
		await br.close().catch(() => {});
	}
}
/** a JSON call as the page would make it (same Origin, cookies of the context) */
async function api(p: Page, method: 'GET' | 'POST', url: string, data?: unknown): Promise<{ status: number; body: Record<string, unknown> | null }> {
	const r = method === 'GET' ? await p.request.get(url) : await p.request.post(url, { data: data ?? {}, headers: { origin: BASE } });
	return { status: r.status(), body: (await r.json().catch(() => null)) as Record<string, unknown> | null };
}
/** empties a room (its rows aged past 24 h, then the sweep) so "empty" and "busy" are this run's own */
async function emptyRoom(p: Page, key: string) {
	const aged = await api(p, 'POST', '/api/dev/place-age', { c: key, hours: 25 });
	expect(aged.status, `place-age ${key}`).toBe(200);
	const swept = await api(p, 'POST', '/api/dev/place-sweep', {});
	expect(swept.status, 'place-sweep').toBe(200);
}
/** the Lagos lots as the client sees them (lots.ts served by the dev server) */
async function lagosLots(p: Page): Promise<LotInfo[]> {
	return p.evaluate(`import('/src/lib/game/lots.ts').then((m) => m.lotsOf('lagos').map((l) => ({ id: l.id, cat: l.cat, name: m.lotName(l), open: m.lotOpen(l, Date.now()), res: !!m.LOT_CATS[l.cat].residential, opens: m.lotOpensText(l, Date.now()) })))`) as Promise<LotInfo[]>;
}
/** opens the place chat from the inbox's "Where you are" chip, as a player would */
async function openFromInbox(p: Page, name: string) {
	await p.goto('/play/chat');
	const chipEl = p.locator('[data-here-chip]');
	await expect(chipEl).toBeVisible({ timeout: 20_000 });
	await expect(chipEl).toContainText(name);
	await hydrated(p);
	await chipEl.click();
	await expect(p).toHaveURL(/\/play\/chat\?c=here$/);
	await expect(p.locator('[data-place-thread]')).toBeVisible({ timeout: 20_000 });
}
/** the page is hydrated (the root layout marks <html data-ready="1">): taps reach Svelte, not the server-rendered HTML */
const hydrated = (p: Page) => p.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
async function say(p: Page, text: string) {
	await hydrated(p);
	const box = p.locator('[data-place-thread]').getByRole('textbox', { name: 'Message people here' });
	await box.fill(text);
	await p.locator('[data-place-thread]').getByRole('button', { name: 'Send', exact: true }).click();
	const mine = p.locator('.msg[data-mine="1"]').filter({ hasText: text }).last();
	await expect(mine.locator('.tick.ok')).toBeVisible({ timeout: 15_000 });
	return mine;
}
/** screenshots at the three sizes (and the audit below at each); back to 412 × 915 after */
async function shots(p: Page, name: string): Promise<string[]> {
	const bad: string[] = [];
	for (const [w, h] of SIZES) {
		await p.setViewportSize({ width: w, height: h });
		await p.waitForTimeout(300);
		await p.screenshot({ path: path.join(SHOTS, `${name}-${w}.png`) });
		bad.push(...(await threadAudit(p, `${name} @${w}`)));
	}
	await p.setViewportSize({ width: 412, height: 915 });
	return bad;
}
/** the 44 px, 78 % and no-sideways-scroll audit of §12.6, inside the thread and its sheets */
async function threadAudit(p: Page, what: string): Promise<string[]> {
	const bad: string[] = [];
	const r = await mobileAudit(p);
	if (r.scrollW > r.innerW) bad.push(`${what}: horizontal scroll ${r.scrollW} > ${r.innerW}`);
	for (const s of r.small) bad.push(`${what}: control under 44x44: ${s.what} ${s.w}x${s.h} "${s.text ?? ''}"`);
	for (const s of r.clipped) bad.push(`${what}: text out of its box by ${s.h}px: ${s.what} "${s.text ?? ''}"`);
	for (const s of r.cut) bad.push(`${what}: past the screen edge: ${s.what} "${s.text ?? ''}"`);
	const wide = await p.evaluate(() => {
		const out: string[] = [];
		for (const m of document.querySelectorAll('[data-place-thread] .msg')) {
			const W = (m as HTMLElement).getBoundingClientRect().width;
			for (const bub of m.querySelectorAll(':scope > .bubble, :scope > .vwrap')) {
				const w = bub.getBoundingClientRect().width;
				if (w > W * 0.78 + 1) out.push(`${Math.round(w)}/${Math.round(W)}`);
			}
		}
		return out;
	});
	for (const w of wide) bad.push(`${what}: bubble wider than 78 %: ${w}`);
	return bad;
}

test.beforeAll(async ({ browser }) => {
	test.setTimeout(240_000);
	ctxA = await browser.newContext({ viewport: { width: 412, height: 915 } });
	ctxB = await browser.newContext({ viewport: { width: 412, height: 915 } });
	ctxC = await browser.newContext({ viewport: { width: 412, height: 915 } });
	for (const x of [ctxA, ctxB, ctxC]) await quiet(x);
	a = await ctxA.newPage();
	b = await ctxB.newPage();
	c = await ctxC.newPage();
	await signup(a, A);
	await signup(b, B);
	await signup(c, C);
	devSet(A, 'verify=1', 'userAge=48', 'pendingEvent=null');
	devSet(B, 'verify=1', 'userAge=48', 'pendingEvent=null');
	devSet(C, 'verify=1', 'pendingEvent=null');
});
test.afterAll(async () => {
	for (const h of [A, B, C]) {
		try {
			devSet(h, 'at=home');
		} catch {
			/* the account may not exist if signup failed */
		}
	}
	await ctxA?.close();
	await ctxB?.close();
	await ctxC?.close();
});

test('1. a venue: "Where you are", the empty room, A and B talk; C at home gets nothing', async () => {
	test.setTimeout(180_000);
	await emptyRoom(a, `place:lagos:${VENUE}`);
	devSet(A, `at=${VENUE}`);
	devSet(B, `at=${VENUE}`);
	devSet(C, 'at=home');
	await openFromInbox(a, VENUE_NAME);
	const t = a.locator('[data-place-thread]');
	await expect(t.locator('h1')).toHaveText(VENUE_NAME);
	await expect(t.locator('[data-here-line]')).toHaveText(/(Just you|You \+ \d+) here · gone after 24 h/);
	// pinned, never messages: the rule line and the keeper's card (a person or a role, always tagged NPC)
	await expect(t.locator('[data-rule-line]')).toHaveText("Anyone who comes here in the next 24 hours can read this. Then it's deleted.");
	const keeper = t.locator('[data-keeper]');
	await expect(keeper).toBeVisible();
	await expect(keeper).not.toHaveAttribute('data-tip', '1');
	await expect(keeper.locator('.npc')).toHaveText('NPC');
	await expect(keeper.locator('figcaption')).toHaveText('Keeper, not a player');
	// the empty room: one line of the place's life, the empty line; no fake people, no messages
	const empty = t.locator('[data-empty-room]');
	await expect(empty).toContainText('Overheard:');
	await expect(empty).toContainText('Nobody has said anything here today.');
	await expect(t.locator('.msg')).toHaveCount(0);
	expect(await shots(a, 'thread-empty')).toEqual([]);
	await keeper.screenshot({ path: path.join(SHOTS, 'keeper-card-412.png') });

	const hello = `prep hello ${stamp}`;
	await say(a, hello);
	await openFromInbox(b, VENUE_NAME);
	await expect(b.locator('.msg[data-mine="0"]').filter({ hasText: hello })).toBeVisible();
	// A is counted (other runs on the shared dev server may add more)
	await expect(b.locator('[data-here-line]')).toHaveText(/^You \+ [1-9]\d* here · gone after 24 h$/);
	const back = `prep back ${stamp}`;
	await say(b, back);
	// A's poll brings it: 3 s after a recent arrival, but A has been idle since its own message while B opened the chat, so its
	// polls have backed off to the slowest step (CHAT_LIMITS.pollSteps: 3, 5, 8, 13, 20 s): wait for that one, not for 15 s
	await expect(a.locator('.msg[data-mine="0"]').filter({ hasText: back })).toBeVisible({ timeout: 30_000 });

	// C, at home: the home line, no chip; the page and the API give C nothing of the room
	await c.goto('/play/chat');
	await expect(c.locator('[data-where="home"]')).toContainText('Home: no group chat here.');
	await expect(c.locator('[data-here-chip]')).toHaveCount(0);
	const r = await api(c, 'GET', '/api/place/chat');
	expect(r.status).toBe(403);
	expect(JSON.stringify(r.body)).not.toContain(hello);
	await c.goto('/play/chat?c=here');
	await expect(c.locator('[data-place-refusal]')).toBeVisible();
	await expect(c.locator('[data-place-thread]')).toHaveCount(0);
	await expect(c.locator('body')).not.toContainText(hello);
});

test('2. a real-organisation venue: "💡 Japa tip", no character', async () => {
	devSet(A, `at=${REAL}`);
	await a.goto('/play/chat?c=here');
	const keeper = a.locator('[data-place-thread] [data-keeper]');
	await expect(keeper).toBeVisible({ timeout: 20_000 });
	await expect(keeper).toHaveAttribute('data-tip', '1');
	await expect(keeper).toContainText('💡 Japa tip');
	await expect(keeper.locator('.npc')).toHaveCount(0);
	await keeper.screenshot({ path: path.join(SHOTS, 'keeper-tip-412.png') });
	// none of the NPCs who haunt the airport speak for it
	await expect(keeper).not.toContainText(/Bros Emeka|Agent|Jide/);
});

let lot: LotInfo;
test('3. a lot: A and B talk; ⋯ → Spam reports at once; Also block hides both ways', async () => {
	test.setTimeout(180_000);
	const lots = await lagosLots(a);
	// an open, non-residential lot, picked by this run's stamp so two runs rarely share it (at 6 am Lagos time only the
	// hotels, clinics, gyms and places of worship may be open: any category will do)
	const pool = lots.filter((l) => l.open && !l.res);
	expect(pool.length, 'an open lot in Lagos now').toBeGreaterThan(0);
	lot = pool[parseInt(stamp.slice(-3), 36) % pool.length];
	await emptyRoom(a, `place:lagos:${lot.id}`);
	devSet(A, `at=${lot.id}`);
	devSet(B, `at=${lot.id}`);
	await openFromInbox(a, lot.name);
	await openFromInbox(b, lot.name);
	const fromB = `send your number ${stamp}`;
	await say(b, fromB);
	const fromA = `who dey ${stamp}`;
	await say(a, fromA);
	const theirs = a.locator('.msg[data-mine="0"]').filter({ hasText: fromB });
	await expect(theirs).toBeVisible({ timeout: 15_000 });
	await expect(b.locator('.msg[data-mine="0"]').filter({ hasText: fromA })).toBeVisible({ timeout: 15_000 });
	expect(await shots(a, 'thread-busy')).toEqual([]);

	// the gutter ⋯ beside B's bubble, 44 × 44, to the right of it
	const more = theirs.locator('[data-more]');
	const mb = (await more.boundingBox())!;
	const bb = (await theirs.locator('.bubble').boundingBox())!;
	expect(Math.round(mb.width)).toBeGreaterThanOrEqual(44);
	expect(Math.round(mb.height)).toBeGreaterThanOrEqual(44);
	expect(mb.x).toBeGreaterThanOrEqual(bb.x + bb.width - 1);
	await more.click();
	const sheet = a.locator('[data-message-sheet]');
	await expect(sheet).toBeVisible();
	await expect(sheet.locator('h2')).toHaveText(`Message from @${B}`);
	// child first, eight reasons, each 48 px
	const reasons = sheet.locator('[data-reason]');
	await expect(reasons).toHaveCount(8);
	await expect(reasons.first()).toHaveText('A child may be at risk');
	for (const h of await reasons.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(48);
	for (const [w] of SIZES) {
		await a.setViewportSize({ width: w, height: w === 360 ? 800 : w === 390 ? 844 : 915 });
		await a.waitForTimeout(250);
		await a.screenshot({ path: path.join(SHOTS, `sheet-${w}.png`) });
		expect(await threadAudit(a, `message sheet @${w}`)).toEqual([]);
	}
	await a.setViewportSize({ width: 412, height: 915 });
	// two taps from the bubble: the reason reports at once
	await sheet.locator('[data-reason="spam"]').click();
	await expect(sheet).toContainText("Reported. It's hidden for you.");
	await expect(a.locator('.msg').filter({ hasText: fromB })).toHaveCount(0);
	await expect(a.locator('.msg').filter({ hasText: "You reported this. It's hidden for you." })).toHaveCount(1);
	await sheet.locator('[data-also-block]').click();
	await expect(sheet).toHaveCount(0);
	await expect(a.locator('.toast').filter({ hasText: `Blocked @${B}.` })).toBeVisible();
	// both ways: B's next poll leaves A's message out (a full reload shows it plainly)
	await b.reload();
	await expect(b.locator('[data-place-thread]')).toBeVisible({ timeout: 20_000 });
	await expect(b.locator('.msg').filter({ hasText: fromA })).toHaveCount(0);
	await a.reload();
	await expect(a.locator('[data-place-thread]')).toBeVisible({ timeout: 20_000 });
	await expect(a.locator('.msg').filter({ hasText: fromB })).toHaveCount(0);
	// unblock for the steps after this one
	expect((await api(a, 'POST', '/api/chat/block', { handle: B, on: false })).status).toBe(200);
});

test('3b. mute from the sheet, unmute from the profile sheet; Delete for everyone', async () => {
	test.setTimeout(120_000);
	await a.reload();
	await b.reload();
	await expect(a.locator('[data-place-thread]')).toBeVisible({ timeout: 20_000 });
	await expect(b.locator('[data-place-thread]')).toBeVisible({ timeout: 20_000 });
	const fromB = `mute me ${stamp}`;
	await say(b, fromB);
	const theirs = a.locator('.msg[data-mine="0"]').filter({ hasText: fromB });
	await expect(theirs).toBeVisible({ timeout: 15_000 });
	await theirs.locator('[data-more]').click();
	const sheet = a.locator('[data-message-sheet]');
	await sheet.locator('[data-mute]').click();
	await expect(sheet).toHaveCount(0);
	await expect(a.locator('.toast').filter({ hasText: `Muted @${B}.` })).toBeVisible();
	await expect(a.locator('.msg').filter({ hasText: fromB })).toHaveCount(0);
	await a.reload();
	await expect(a.locator('[data-place-thread]')).toBeVisible({ timeout: 20_000 });
	await expect(a.locator('.msg').filter({ hasText: fromB })).toHaveCount(0);
	// the profile sheet's quiet Mute says Unmute now, and undoes it
	await hydrated(a);
	await a.evaluate((h) => window.dispatchEvent(new CustomEvent('japa:profile', { detail: { handle: h } })), B);
	const pf = a.locator(`[data-profile-sheet]`);
	await expect(pf.locator('[data-mute]')).toHaveText('🙊 Unmute', { timeout: 10_000 });
	const mb = (await pf.locator('[data-mute]').boundingBox())!;
	expect(Math.round(mb.height)).toBeGreaterThanOrEqual(44);
	await pf.locator('[data-mute]').click();
	await expect(pf).toContainText(`Unmuted @${B}.`);
	await a.keyboard.press('Escape');
	await a.reload();
	await expect(a.locator('.msg[data-mine="0"]').filter({ hasText: fromB })).toBeVisible({ timeout: 20_000 });

	// my own message: ⋯ → Delete for everyone (no question); B sees it go on the next poll
	const gone = `delete me ${stamp}`;
	const mine = await say(a, gone);
	await expect(b.locator('.msg[data-mine="0"]').filter({ hasText: gone })).toBeVisible({ timeout: 15_000 });
	await mine.locator('[data-more]').click();
	await expect(sheet.locator('h2')).toHaveText('Your message');
	await sheet.locator('[data-unsend]').click();
	await expect(a.locator('.toast').filter({ hasText: 'Deleted' })).toBeVisible();
	await expect(a.locator('.msg').filter({ hasText: gone })).toHaveCount(0);
	await expect(b.locator('.msg').filter({ hasText: gone })).toHaveCount(0, { timeout: 30_000 });
});

test('3c. a long press on a touchscreen opens the sheet and reports nothing by itself (gate)', async ({ browser }) => {
	// the play review's must-fix: the menu opened at 500 ms under a held finger, and the click after the lift landed on a
	// report reason, which sent a report with no second tap
	test.setTimeout(90_000);
	const line = `hold me ${stamp}`;
	await say(b, line);
	const tc = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, storageState: await ctxA.storageState() });
	await quiet(tc);
	const t = await tc.newPage();
	try {
		const reports: string[] = [];
		t.on('request', (r) => {
			if (r.url().includes('/api/place/report')) reports.push(r.url());
		});
		await t.goto('/play/chat?c=here');
		await expect(t.locator('[data-place-thread]')).toBeVisible({ timeout: 20_000 });
		await hydrated(t);
		const body = t.locator('.msg[data-mine="0"]').filter({ hasText: line }).locator('.body');
		await expect(body).toBeVisible({ timeout: 15_000 });
		const bx = (await body.boundingBox())!;
		const cdp = await tc.newCDPSession(t);
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bx.x + bx.width / 2, y: bx.y + bx.height / 2 }] });
		await t.waitForTimeout(800);
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		const sheet = t.locator('[data-message-sheet]');
		await expect(sheet).toBeVisible();
		await expect(sheet.locator('[data-reason]')).toHaveCount(8);
		await t.waitForTimeout(700);
		await expect(sheet).not.toContainText('Reported');
		expect(reports).toEqual([]);
		await sheet.locator('button[aria-label="Close"]').tap();
		await expect(sheet).toHaveCount(0);
	} finally {
		await tc.close().catch(() => {});
	}
});

test('4. moved away by the game: the away bar, the list gone, Report still reaches what B saw', async () => {
	test.setTimeout(120_000);
	const line = `still here ${stamp}`;
	await a.reload();
	await expect(a.locator('[data-place-thread]')).toBeVisible({ timeout: 20_000 });
	await say(a, line);
	await b.reload();
	await expect(b.locator('.msg[data-mine="0"]').filter({ hasText: line })).toBeVisible({ timeout: 20_000 });
	devSet(B, 'at=home');
	const bar = b.locator('[data-away="away"]');
	await expect(bar).toBeVisible({ timeout: 30_000 });
	await expect(bar).toContainText(`You left ${lot.name}. Its chat stays with the people there.`);
	await expect(b.locator('[data-place-thread] .msg')).toHaveCount(0);
	await expect(b.locator('[data-place-thread]')).not.toContainText(line);
	expect(await shots(b, 'thread-away')).toEqual([]);
	await bar.locator('[data-away-report]').click();
	const sheet = b.locator('[data-message-sheet]');
	await expect(sheet.locator(`[data-pick]`).filter({ hasText: `@${A}` }).first()).toBeVisible();
	await sheet.getByRole('button', { name: 'Close' }).click();
});

test('5. a shut lot: the shut line with lotOpensText\'s words; the keeper has gone home', async () => {
	const lots = await lagosLots(a);
	const shut = lots.find((l) => !l.open && !l.res);
	test.skip(!shut, 'every non-residential Lagos lot is open at this hour');
	devSet(A, `at=${shut!.id}`);
	await a.goto('/play/chat?c=here');
	const t = a.locator('[data-place-thread]');
	await expect(t).toBeVisible({ timeout: 20_000 });
	await expect(t.locator('[data-shut]')).toHaveText(`🔒 ${shut!.name} is shut. ${shut!.opens}`);
	await expect(t.locator('textarea')).toHaveCount(0);
	await expect(t.locator('[data-keeper-home]')).toContainText(`has gone home. ${shut!.opens}`);
	expect(await shots(a, 'thread-shut')).toEqual([]);
});

test('6. voice notes from fixtures: bubbles and the thread at 360, 390 and 412', async () => {
	test.setTimeout(240_000);
	const notes: { file: string; format: string; mime: string; ms: number; caption?: string }[] = [
		{ file: 'sized5.webm', format: 'webm', mime: 'audio/webm', ms: 5000, caption: `Leaving for Abuja tomorrow, who's in? ${stamp}` },
		{ file: 'plain5.m4a', format: 'mp4', mime: 'audio/mp4', ms: 5000 },
		{ file: 'ff5.ogg', format: 'ogg', mime: 'audio/ogg', ms: 5000 }
	];
	devSet(A, `at=${lot.id}`);
	devSet(B, `at=${lot.id}`);
	for (const p of [a, b]) expect((await api(p, 'POST', '/api/place/voice/settings', { on: true })).status).toBe(200);
	const key = `place:lagos:${lot.id}`;
	for (const n of notes) {
		const bytes = readFileSync(path.join(FX, n.file));
		const peaks = Array.from({ length: 64 }, (_, i) => 30 + ((i * 53) % 200));
		const s = await api(b, 'POST', '/api/place/voice/start', { c: key, format: n.format, durationMs: n.ms, bytes: bytes.length, peaks, ...(n.caption ? { caption: n.caption } : {}) });
		expect(s.status, `start ${n.file}: ${JSON.stringify(s.body)}`).toBe(200);
		const put = await b.request.put(`/api/place/voice/upload/${s.body!.uploadId}`, { data: bytes, headers: { 'content-type': n.mime, origin: BASE } });
		expect(put.status(), `upload ${n.file}`).toBe(200);
		// the reply names the sender once, with the look; the message itself carries none and packs its peaks
		const rep = (await put.json()) as { message: Record<string, unknown>; senders: Record<string, { look: unknown }> };
		expect(Object.keys(rep.senders), `upload reply senders ${n.file}`).toEqual([B]);
		expect(rep.message.look, 'no look on the message').toBeUndefined();
	}
	// the page's shape (gate, 14 Oct: 36,667 bytes for 51 messages): `senders` once per handle, packed peaks
	{
		const page = (await api(a, 'GET', '/api/place/chat')).body as { messages: { handle: string; look?: unknown; kind: string; voice?: { peaks: unknown } }[]; senders: Record<string, { look: unknown }> };
		const handles = [...new Set(page.messages.map((m) => m.handle))].sort();
		expect(Object.keys(page.senders).sort(), 'one senders entry per handle on the page').toEqual(handles);
		expect(page.messages.every((m) => m.look === undefined), 'no message carries a look').toBe(true);
		const voice = page.messages.filter((m) => m.kind === 'voice');
		expect(voice.length).toBeGreaterThanOrEqual(3);
		for (const m of voice) expect(m.voice!.peaks, 'packed peaks').toMatch(/^[A-Za-z0-9_-]{64}$/);
		const sent = Array.from({ length: 64 }, (_, i) => 30 + ((i * 53) % 200));
		const got = unpackPeaks(voice[0].voice!.peaks as string);
		expect(got.every((v, i) => Math.abs(v - sent[i]) <= 2), 'peaks come back to within one of 64 levels').toBe(true);
	}
	await a.goto('/play/chat?c=here');
	const t = a.locator('[data-place-thread]');
	await expect(t.locator('[data-vwrap]')).toHaveCount(3, { timeout: 20_000 });
	await settle(a, 800);
	const problems: string[] = [];
	for (const [w, h] of SIZES) {
		await a.setViewportSize({ width: w, height: h });
		await a.waitForTimeout(300);
		await a.screenshot({ path: path.join(SHOTS, `thread-voice-${w}.png`) });
		problems.push(...(await threadAudit(a, `thread with voice notes @${w}`)));
	}
	await a.setViewportSize({ width: 412, height: 915 });
	expect(problems).toEqual([]);
});

test('7. phase 2: the interior chip and the All actions row open the chat over the interior; back returns to it', async ({ browser }) => {
	test.setTimeout(300_000);
	devSet(A, `at=${VENUE}`);
	devSet(B, `at=${VENUE}`);
	await a.goto(`/play?open=${VENUE}`);
	const stage = a.locator(`.venue-stage[data-place="${VENUE}"]`);
	await expect(stage).toBeVisible({ timeout: 60_000 });
	await settle(a, 1000).catch(() => {});
	const chipEl = stage.locator('[data-chat-chip="adult"]');
	await expect(chipEl).toBeVisible({ timeout: 15_000 });
	// first in "Things to do here", with its words: "Quiet today", "Some talk today" or "Busy today"; the row starts with it
	await expect(stage.locator('nav.chips > button').first()).toHaveAttribute('data-chat-chip', 'adult');
	// (the row snaps its first chip to the start, scrolling the 12 px padding away: the chat chip is that first chip)
	await expect.poll(() => chipEl.evaluate((el) => Math.round(el.getBoundingClientRect().left))).toBeGreaterThanOrEqual(0);
	await expect(chipEl.locator('.why')).toHaveText(/^(Quiet|Some talk|Busy) today$/);
	for (const [w, h] of SIZES) {
		await a.setViewportSize({ width: w, height: h });
		await a.waitForTimeout(400);
		await a.screenshot({ path: path.join(SHOTS, `interior-chip-${w}.png`) });
	}
	await a.setViewportSize({ width: 412, height: 915 });
	const url = a.url();
	await chipEl.click();
	const thread = a.locator('[data-place-thread]');
	await expect(thread).toBeVisible({ timeout: 15_000 });
	expect(a.url(), 'the overlay keeps the URL').toBe(url);
	await expect(thread.locator('h1')).toBeFocused();
	await expect(stage).toHaveAttribute('inert', '');
	// slides in (motion allowed in this context)
	expect(await thread.evaluate((el) => getComputedStyle(el).animationName)).not.toBe('none');
	// A and B talk through the interior's chip too (B reads through the API: B stands in the same room)
	const inside = `from the interior ${stamp}`;
	await say(a, inside);
	await expect.poll(async () => JSON.stringify((await api(b, 'GET', '/api/place/chat')).body?.messages ?? []), { timeout: 15_000 }).toContain(inside);
	await thread.evaluate((el) => Promise.all(el.getAnimations().map((x) => x.finished)));
	await a.screenshot({ path: path.join(SHOTS, 'interior-overlay-412.png') });
	// the phone's back button returns to the interior, focus back on the chip
	await a.goBack();
	await expect(thread).toHaveCount(0);
	await expect(stage).toBeVisible();
	await expect(stage).not.toHaveAttribute('inert', '');
	await expect(chipEl).toBeFocused();
	// the All actions row does the same (3D off and the side panel have no chips); ‹ closes it
	const handleBtn = stage.locator('.drawer .handle');
	if (await handleBtn.isVisible()) await handleBtn.click();
	const row = stage.locator('[data-chat-row]');
	await expect(row).toHaveText('💬 Chat with people here');
	await row.click();
	await expect(thread).toBeVisible({ timeout: 15_000 });
	await thread.locator('[data-back]').click();
	await expect(thread).toHaveCount(0);
	await expect(stage).toBeVisible();
	// and the back button after it closes the interior itself, as before the chat existed
	await a.goBack();
	await expect(stage).toHaveCount(0, { timeout: 10_000 });

	// reduced motion: no slide-in
	const rm = await browser.newContext({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce', storageState: await ctxA.storageState() });
	await quiet(rm);
	const p = await rm.newPage();
	try {
		await p.goto(`/play?open=${VENUE}`);
		const st = p.locator(`.venue-stage[data-place="${VENUE}"]`);
		await expect(st).toBeVisible({ timeout: 60_000 });
		await st.locator('[data-chat-chip="adult"]').click({ timeout: 20_000 });
		const t = p.locator('[data-place-thread]');
		await expect(t).toBeVisible({ timeout: 15_000 });
		expect(await t.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
	} finally {
		await rm.close();
	}
});

test('8. recording: the turn-on sheet, the recording bar and the preview at three sizes; a failed send asks before leaving', async ({ browser }) => {
	test.setTimeout(300_000);
	const device = await fakeDeviceWorks();
	devSet(A, `at=${lot.id}`, 'verify=1', 'userAge=48');
	const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, permissions: ['microphone'], storageState: await ctxA.storageState() });
	await quiet(ctx);
	await ctx.addInitScript(
		({ wav, fake }) => {
			const hooks: Record<string, unknown> = { log: [] };
			if (fake) {
				const bin = atob(wav);
				const u = new Uint8Array(bin.length);
				for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
				hooks.fakeMic = true;
				hooks.fakeMicWav = u.buffer;
			}
			(window as unknown as { __vnTest: unknown }).__vnTest = hooks;
		},
		{ wav: device ? '' : readFileSync(WAV).toString('base64'), fake: !device }
	);
	const p = await ctx.newPage();
	try {
		const problems: string[] = [];
		// voice notes off: 🎙️ opens the turn-on sheet (it never starts a recording)
		expect((await api(p, 'POST', '/api/place/voice/settings', { on: false })).status).toBe(200);
		await p.goto('/play/chat?c=here');
		const t = p.locator('[data-place-thread]');
		await expect(t).toBeVisible({ timeout: 20_000 });
		await hydrated(p);
		const mic = t.locator('[data-vn-mic]');
		await mic.click();
		const sheetEl = p.locator('[data-voice-sheet]');
		await expect(sheetEl).toBeVisible();
		problems.push(...(await shots(p, 'turn-on-sheet')));
		await sheetEl.locator('[data-voice-later]').click();
		await expect(sheetEl).toHaveCount(0);

		// voice notes on: the keyboard's Enter on 🎙️ (a click with no press) starts hands-free; with reduced motion the
		// recording dot does not pulse
		expect((await api(p, 'POST', '/api/place/voice/settings', { on: true })).status).toBe(200);
		await p.emulateMedia({ reducedMotion: 'reduce' });
		await p.reload();
		await expect(t).toBeVisible({ timeout: 20_000 });
		await hydrated(p);
		await mic.focus();
		await p.keyboard.press('Enter');
		const bar = t.locator('[data-record-bar]');
		await expect(bar).toBeVisible({ timeout: 10_000 });
		expect(await bar.locator('.dot').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
		await p.emulateMedia({ reducedMotion: 'no-preference' });
		await p.waitForTimeout(2500);
		problems.push(...(await shots(p, 'record-bar')));
		await t.locator('[data-vn-stop]').click();
		const preview = t.locator('[data-vn-preview]');
		await expect(preview).toBeVisible({ timeout: 10_000 });
		problems.push(...(await shots(p, 'preview')));
		expect(problems).toEqual([]);

		// the upload fails (no network): the note stays, red, with Retry; ‹ asks once; Stay; then Retry sends it
		await p.route('**/api/place/voice/upload/**', (r) => r.abort());
		await t.locator('[data-vn-send]').click();
		const retry = t.locator('[data-vn-retry]');
		await expect(retry).toBeVisible({ timeout: 20_000 });
		await t.locator('[data-back]').click();
		const ask = t.locator('[data-unsent]');
		await expect(ask).toContainText("1 voice note isn't sent. Leave anyway?");
		await expect(p).toHaveURL(/\/play\/chat\?c=here$/);
		await ask.getByRole('button', { name: 'Stay' }).click();
		await expect(ask).toHaveCount(0);
		await p.unroute('**/api/place/voice/upload/**');
		await retry.click();
		await expect(retry).toHaveCount(0, { timeout: 20_000 });
		// sent: the bubble is the server's message now (its tick), and the room has it
		await expect(t.locator('.msg[data-mine="1"].voice').last()).not.toHaveAttribute('data-mid', /^-/, { timeout: 20_000 });
		await expect
			.poll(async () => (((await api(p, 'GET', '/api/place/chat')).body?.messages ?? []) as { mine: boolean; kind: string }[]).some((m) => m.mine && m.kind === 'voice'), { message: 'the retried note reached the room', timeout: 20_000 })
			.toBe(true);
		// with nothing unsent, ‹ leaves at once
		await t.locator('[data-back]').click();
		await expect(p).toHaveURL(/\/play\/chat$/);
	} finally {
		await ctx.close();
	}
});

test('9. from outside: the place card says "💬 Some talk today" and "Its chat is for the people there."; Around here shows 💬', async () => {
	test.setTimeout(240_000);
	// A and B talked at the library in tests 1 and 7 (3 messages, 2 senders, in the last 30 minutes); A is home now
	devSet(A, 'at=home');
	await a.goto(`/play?open=${VENUE}`);
	await a.locator('.cityview .scene.ready').waitFor({ timeout: 60_000 });
	const card = a.locator('[data-place-card]');
	await expect(card).toBeVisible({ timeout: 20_000 });
	await expect(card.locator('[data-chat-line]')).toHaveText('Its chat is for the people there.');
	// the words, never a button (the server caches the city's talk for 60 s: tests 1 and 7 are minutes old)
	const talk = card.locator('[data-chat-talk]');
	await expect(talk).toHaveText(/^💬 (Some talk|Busy) today$/, { timeout: 15_000 });
	expect(await talk.evaluate((el) => el.tagName)).toBe('SPAN');
	await a.keyboard.press('Escape');
	await a.locator('[data-around-btn]').click();
	const row = a.locator(`[data-around] [data-around-row="${VENUE}"]`);
	await expect(row.locator('[data-talk]')).toHaveText('💬', { timeout: 15_000 });
	await expect(row).toHaveAttribute('aria-label', /people are talking there$/);
});
