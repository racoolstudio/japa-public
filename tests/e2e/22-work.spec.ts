import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import path from 'node:path';
import Database from 'better-sqlite3';
import { devSet, dismissToasts, mobileAudit, recordToasts, ROOT, settle, signup, uniqueHandle } from './helpers';
import { offerDue } from '../../src/lib/game/tasks.ts';

/**
 * WORK-SPEC §11.5: the job you can see and play, at 412 × 915 (builder U). Throwaway wkU_ accounts. The dev server runs
 * TIME_SCALE=2000, so a clock-in settles at once: every test holds a real-length shift with dev:set, its startedAt worked
 * out with offerDue so that offer 0 started 5 s ago. Offers wait (§4.1): offer 0 stays live for about nine minutes, so no
 * test races a chip.
 *
 * 1 the routine runs · 2 a task · 3 tips survive an early clock-out · 4 Not now · 5 Tasks off · 6 a reload with a task
 * open · 7 reduced motion · 8 screen reader basics · 9 360 × 800 on the longest card · 10 the map workbar · 11 the abroad
 * title · 12 the drive view · 13 ten open and close cycles · 14 no job switch on shift.
 */
const SHOTS = path.join(ROOT, '.qa/wk/U/shots');
// one account for the file; every test holds its own shift, so a failure does not take the rest down with it
test.describe.configure({ mode: 'default' });

type VenueHook = {
	__venue?: {
		stats(): { geometries: number; textures: number };
		routine(): { beat: string; t: number; visible: { x: number; z: number; at: string | null; clip: string }[] } | null;
	};
	__task?: { fill(): boolean; view(): { kind: string; title: string; options: { id: string; label: string }[] } | null };
	__city?: { drive?(): { on: boolean; leg: number; legs: number; pos: [number, number]; now: string } };
};

/** a shift held open for real time; offer `i` started `ago` ms ago (§11.5) */
function held(job: string, o: { ago?: number; i?: number; lvl?: number; pay?: number; cur?: string; len?: number } = {}) {
	const now = Date.now();
	const ago = o.ago ?? 5000;
	const len = o.len ?? 720_000;
	const i = o.i ?? 0;
	const target = now - ago;
	let S = target - 90_000 - 150_000 * i;
	for (let k = 0; k < 200_000; k++) {
		const s = S - k;
		if (Math.abs(offerDue({ startedAt: s, endsAt: s + len }, i) - target) <= 500) {
			S = s;
			break;
		}
	}
	const pay = o.pay ?? 500_000;
	return { job, startedAt: S, endsAt: S + len, pay, base: pay, partTime: false, cur: o.cur ?? 'NGN', lvl: o.lvl ?? 1 };
}
/** a fresh held shift at its place, no ringing phone, tasks on */
function hold(handle: string, job = 'pos', at = 'ojuelegba', o: Parameters<typeof held>[1] = {}, extra: string[] = []) {
	const sh = held(job, o);
	devSet(handle, `shift=json:${JSON.stringify(sh)}`, `at=${at}`, 'pendingEvent=null', 'tasksOn=true', ...extra);
	return sh;
}
/** the saved player, straight from the dev server's database */
function saved(handle: string): Record<string, unknown> {
	const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const row = db.prepare('select state from players where lower(handle) = lower(?)').get(handle) as { state: string } | undefined;
		return row ? (JSON.parse(row.state) as Record<string, unknown>) : {};
	} finally {
		db.close();
	}
}

const stage = (p: Page) => p.locator('.venue-stage');
const card = (p: Page) => p.locator('[data-shift]');
const chip = (p: Page) => p.locator('[data-task-chip]');
const panel = (p: Page) => p.locator('[data-task-panel]');
const naira = (s: string) => Number(s.replace(/[^\d]/g, ''));

/** the map, loaded and quiet */
async function map(p: Page) {
	await p.goto('/play');
	await p.locator('.cityview .scene.ready').waitFor({ timeout: 60_000 }).catch(() => {});
	await settle(p, 1000);
	await recordToasts(p);
	await dismissToasts(p);
}
/** the shift view of the place you are at (the workbar's "Watch your shift ›") */
async function watch(p: Page) {
	await map(p);
	await p.locator('[data-watch-shift]').click();
	await expect(stage(p)).toBeVisible({ timeout: 30_000 });
	await expect(card(p)).toBeVisible({ timeout: 30_000 });
}
/** fill the open task with a valid pick (no knowledge of the answer) and answer; a spot second look is filled again */
async function answer(p: Page) {
	await expect(panel(p)).toBeVisible({ timeout: 15_000 });
	expect(await p.evaluate(() => (window as unknown as VenueHook).__task?.fill() ?? false)).toBe(true);
	await panel(p).locator('[data-final]').click();
	const res = panel(p).locator('[data-result]');
	const again = panel(p).locator('[data-status]', { hasText: 'Look again.' });
	await expect(res.or(again)).toBeVisible({ timeout: 15_000 });
	if (await again.isVisible()) {
		await p.waitForTimeout(500);
		expect(await p.evaluate(() => (window as unknown as VenueHook).__task?.fill() ?? false)).toBe(true);
		await panel(p).locator('[data-final]').click();
		await expect(res).toBeVisible({ timeout: 15_000 });
	}
	return res;
}

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('wkU');

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
	page = await ctx.newPage();
	await signup(page, handle, 'lagos');
	devSet(handle, 'job=pos', 'jobLevel=1', 'jobShifts=2', 'energy=100', 'vibes=80', 'belle=80', 'hygiene=80', 'cash=50000');
});
test.afterAll(async () => {
	await ctx?.close();
});

test('1. the routine runs: a customer comes to the counter and leaves; the card says Now and the job', async () => {
	hold(handle);
	await watch(page);
	await expect(card(page)).toContainText('POS agent · level 1');
	await expect(card(page).locator('[data-now]')).toContainText(/^Now: \S/, { timeout: 20_000 });
	// within 40 s a customer reaches `front` and later leaves it
	const atFront = () => page.evaluate(() => ((window as unknown as VenueHook).__venue?.routine()?.visible ?? []).some((f) => f.at === 'front'));
	await expect.poll(atFront, { timeout: 40_000, intervals: [500] }).toBe(true);
	await expect.poll(atFront, { timeout: 40_000, intervals: [500] }).toBe(false);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-1-card-412.png') });
});

test('2. a task: the chip, the panel with its heading focused, an answer, the stars on the card', async () => {
	hold(handle);
	await watch(page);
	await expect(chip(page)).toBeVisible({ timeout: 20_000 });
	await expect(chip(page)).toContainText('· Serve ›');
	await page.screenshot({ path: path.join(SHOTS, 'e2e-2-chip-412.png') });
	await chip(page).locator('[data-chip-open]').click();
	await expect(panel(page)).toBeVisible({ timeout: 15_000 });
	await expect(panel(page).locator('h2')).toBeFocused();
	await expect(card(page)).toHaveAttribute('data-collapsed', 'true');
	// (gate) let the panel's 200 ms slide and a SwiftShader frame land before the shot (run 1's shot showed the chip still busy)
	await page.waitForTimeout(800);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-2-panel-412.png') });
	const res = await answer(page);
	await expect(res).toContainText('of 3 stars');
	await page.screenshot({ path: path.join(SHOTS, 'e2e-2-result-412.png') });
	await panel(page).locator('[data-ok]').click();
	await expect(panel(page)).toBeHidden();
	await expect(card(page).locator('[data-tally]')).toContainText('⭐');
});

test('3. tips survive an early clock-out: the end card and the feed carry the same tips', async () => {
	hold(handle);
	await watch(page);
	await expect(chip(page)).toBeVisible({ timeout: 20_000 });
	await chip(page).locator('[data-chip-open]').click();
	await answer(page);
	await panel(page).locator('[data-ok]').click();
	await expect(card(page).locator('[data-tally]')).toContainText('⭐');
	const tally = (await card(page).locator('[data-tally]').innerText()).trim();
	// "Dash ₦100 · ⭐ 3 · Last ★★★" (no money part when the tips are 0)
	const m = /₦([\d,]+)/.exec(tally);
	const T = m ? naira(m[1]) : 0;
	await card(page).locator('[data-clockout]').click();
	await expect(card(page).locator('[data-clockout]')).toHaveText('Tap again: early pay cut');
	await card(page).locator('[data-clockout]').click();
	const ended = card(page).locator('[data-ended]');
	await expect(ended).toBeVisible({ timeout: 15_000 });
	const text = await ended.innerText();
	if (T > 0) expect(text).toContain(`₦${T.toLocaleString('en-NG')} included)`);
	else expect(text).not.toContain('included');
	expect(text).toContain('⭐');
	const last = saved(handle).lastShift as { tips: number; done?: number };
	expect(Math.round(last.tips / 100)).toBe(T);
	// the feed line names the same tips
	await page.goto('/play/me');
	const feed = page.locator('.feed .line').filter({ hasText: 'Shift done as POS agent' }).first();
	await expect(feed).toBeVisible();
	if (T > 0) await expect(feed).toContainText(`₦${T.toLocaleString('en-NG')}`);
});

test('4. Not now: the chip goes, the card has nothing new, a reload brings no chip before offer 1', async () => {
	hold(handle);
	await watch(page);
	await expect(chip(page)).toBeVisible({ timeout: 20_000 });
	await chip(page).locator('[data-chip-pass]').click();
	await expect(chip(page)).toBeHidden();
	await expect(card(page).locator('[data-tally]')).not.toContainText('⭐');
	await watch(page);
	await page.waitForTimeout(3000);
	await expect(chip(page)).toHaveCount(0);
});

test('5. Tasks off: the card says so once, the chip goes and stays gone; the server refuses an open', async () => {
	const sh = hold(handle);
	await watch(page);
	await expect(chip(page)).toBeVisible({ timeout: 20_000 });
	const sw = card(page).locator('[data-tasks-switch]');
	await expect(sw).toHaveAttribute('aria-checked', 'true');
	await sw.click();
	await expect(card(page)).toContainText('Tasks off. Your pay is the same.');
	await expect(chip(page)).toBeHidden();
	await watch(page);
	await page.waitForTimeout(2000);
	await expect(chip(page)).toHaveCount(0);
	await expect(card(page).locator('[data-tasks-switch]')).toHaveAttribute('aria-checked', 'false');
	const refused = await page.evaluate(async (sid) => {
		const fd = new FormData();
		fd.set('type', 'task');
		fd.set('op', 'open');
		fd.set('i', '0');
		fd.set('sid', String(sid));
		const r = await fetch('/play?/act', { method: 'POST', body: fd, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } });
		return r.text();
	}, sh.startedAt);
	expect(refused).toContain('Tasks are off.');
	devSet(handle, 'tasksOn=true');
});

test('6. a reload with a task open shows the same task again', async () => {
	hold(handle);
	await watch(page);
	await expect(chip(page)).toBeVisible({ timeout: 20_000 });
	await chip(page).locator('[data-chip-open]').click();
	await expect(panel(page)).toBeVisible({ timeout: 15_000 });
	const heading = (await panel(page).locator('h2').innerText()).trim();
	const labels = await panel(page).locator('[data-opt]').allInnerTexts();
	await page.reload();
	await watch(page);
	await expect(panel(page)).toBeVisible({ timeout: 20_000 });
	await expect(panel(page).locator('h2')).toHaveText(heading);
	expect(await panel(page).locator('[data-opt]').allInnerTexts()).toEqual(labels);
	// leave it answered, so the next tests start clean
	await answer(page);
	await panel(page).locator('[data-ok]').click();
});

test('7. reduced motion: nobody moves inside one beat (the comic strip)', async ({ browser }) => {
	const c2 = await browser.newContext({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce', storageState: await ctx.storageState() });
	const p2 = await c2.newPage();
	try {
		hold(handle);
		await watch(p2);
		await expect.poll(() => p2.evaluate(() => !!(window as unknown as VenueHook).__venue?.routine()?.beat), { timeout: 30_000 }).toBe(true);
		const sample = () => p2.evaluate(() => {
			const r = (window as unknown as VenueHook).__venue!.routine()!;
			return { beat: r.beat, pos: r.visible.map((f) => `${f.x.toFixed(2)},${f.z.toFixed(2)}`).join('|') };
		});
		let ok = false;
		for (let k = 0; k < 10 && !ok; k++) {
			const a = await sample();
			await p2.waitForTimeout(1500);
			const b = await sample();
			if (a.beat !== b.beat) continue;
			expect(b.pos).toBe(a.pos);
			ok = true;
		}
		expect(ok).toBe(true);
	} finally {
		await c2.close();
	}
});

test('8. screen reader basics: the chip is announced; after the panel closes, focus is on the card', async () => {
	hold(handle);
	await watch(page);
	await page.evaluate(() => {
		const w = window as unknown as { __said?: string[] };
		const log: string[] = (w.__said = []);
		const el = document.querySelector('[data-live]');
		// (gate) what the region says already counts: the chip can be announced before this observer is in (a race seen once
		// in a rerun: the chip up, its line said, the log empty)
		if (el) log.push((el.textContent ?? '').trim());
		if (el) new MutationObserver(() => log.push((el.textContent ?? '').trim())).observe(el, { childList: true, characterData: true, subtree: true });
	});
	await expect(chip(page)).toBeVisible({ timeout: 20_000 });
	await expect.poll(() => page.evaluate(() => (window as unknown as { __said?: string[] }).__said?.some((t) => t.startsWith('Optional task: ')) ?? false), { timeout: 10_000 }).toBe(true);
	await chip(page).locator('[data-chip-open]').focus();
	await page.keyboard.press('Enter');
	await expect(panel(page).locator('h2')).toBeFocused({ timeout: 15_000 });
	await page.keyboard.press('Escape');
	await expect(panel(page)).toBeHidden();
	await expect(card(page)).toBeFocused();
});

test('9. 360 × 800: the longest card fits; no sideways scroll; options at least 44 px; the final button on screen', async ({ browser }) => {
	const c3 = await browser.newContext({ viewport: { width: 360, height: 800 } });
	const p3 = await c3.newPage();
	try {
		await p3.goto('/dev/tasks?longest=1&level=5&dock=1');
		await expect(p3.locator('[data-task-panel]')).toBeVisible({ timeout: 30_000 });
		// the dev page is server-rendered: wait for the panel to hydrate (its dev hook) before filling it
		await p3.waitForFunction(() => !!(window as unknown as VenueHook).__task);
		await p3.evaluate(() => (window as unknown as VenueHook).__task?.fill());
		await p3.screenshot({ path: path.join(SHOTS, 'e2e-9-longest-360.png') });
		const audit = await mobileAudit(p3);
		expect(audit.scrollW).toBeLessThanOrEqual(audit.innerW);
		const hs = await p3.locator('[data-task-panel] [data-opt]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
		expect(hs.length).toBeGreaterThan(0);
		for (const h of hs) expect(h).toBeGreaterThanOrEqual(44);
		const fin = await p3.locator('[data-task-panel] [data-final]').boundingBox();
		expect(fin).not.toBeNull();
		expect(fin!.y + fin!.height).toBeLessThanOrEqual(800);
		expect(fin!.y).toBeGreaterThanOrEqual(0);
	} finally {
		await c3.close();
	}
});

test('10. the map workbar: the family line while an offer is live; a tap opens the shift view with the panel', async () => {
	hold(handle);
	await map(page);
	const line = page.locator('[data-offer-line]');
	await expect(line).toBeVisible({ timeout: 20_000 });
	await expect(line).toContainText('A customer wants cash');
	await expect(line).toContainText('Serve ›');
	await page.screenshot({ path: path.join(SHOTS, 'e2e-10-workbar-412.png') });
	await line.click();
	await expect(stage(page)).toBeVisible({ timeout: 30_000 });
	await expect(panel(page)).toBeVisible({ timeout: 20_000 });
	await answer(page);
	await panel(page).locator('[data-ok]').click();
});

test('13. ten open and close cycles of the shift view leak nothing', async () => {
	test.setTimeout(240_000);
	hold(handle);
	const geo: number[] = [];
	// one page, ten visits: the stage and its routine come and go over the same map
	await map(page);
	for (let k = 0; k < 10; k++) {
		await page.locator('[data-watch-shift]').click();
		await expect(card(page)).toBeVisible({ timeout: 30_000 });
		await expect(stage(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
		// (the count once it has settled: the first visit builds its figures and props a little after `ready`, so a fixed 800 ms
		// sampled it one step short on a busy machine; a leak is the settled count growing from visit to visit)
		let last = -2, same = 0;
		for (let i = 0; i < 24 && same < 3; i++) {
			await page.waitForTimeout(400);
			const g = await page.evaluate(() => (window as unknown as VenueHook).__venue?.stats().geometries ?? -1);
			same = g === last ? same + 1 : 0;
			last = g;
		}
		geo.push(last);
		await page.locator('.venue-stage .vs-bar button', { hasText: 'Close' }).click();
		await expect(stage(page)).toBeHidden();
	}
	console.log('geometries over ten visits', geo.join(' '));
	expect(geo[9] - geo[0]).toBeLessThanOrEqual(5);
});

test('14. no job switch on shift: every Take job button says "Clock out first"', async () => {
	hold(handle);
	// the job board of a Lagos lot that has one
	await map(page);
	const lot = (await page.evaluate(`import('/src/lib/game/lots.ts').then((m) => m.lotsOf('lagos').find((l) => m.lotOffer(l).jobs.length)?.id ?? null)`)) as string | null;
	expect(lot).not.toBeNull();
	await page.goto(`/play?open=${lot}`);
	const board = page.locator('[data-job-board]');
	await expect(board).toBeVisible({ timeout: 20_000 });
	const takes = board.getByRole('button', { name: /^(Take job|Switch job)$/ });
	expect(await takes.count()).toBeGreaterThan(0);
	for (const b of await takes.all()) {
		await expect(b).toBeDisabled();
		await expect(b).toHaveAttribute('title', 'Clock out first');
	}
	// the phone's Jobs app
	await map(page);
	await page.locator('.nav [data-tab="phone"]').click();
	await page.locator('.phone .app', { hasText: 'Jobs' }).click();
	const ptakes = page.locator('.phone').getByRole('button', { name: /^(Take|Locked)$/ });
	await expect(ptakes.first()).toBeVisible({ timeout: 15_000 });
	for (const b of await ptakes.all()) {
		await expect(b).toBeDisabled();
		await expect(b).toHaveAttribute('title', 'Clock out first');
	}
});

test('12. the drive view: an okada shift follows the bike on the map, a leg runs and the bike moves', async () => {
	devSet(handle, 'job=okada', 'jobLevel=1');
	hold(handle, 'okada', 'ojuelegba', { pay: 400_000 });
	await map(page);
	await page.locator('[data-watch-shift]').click();
	await expect.poll(() => page.evaluate(() => (window as unknown as VenueHook).__city?.drive?.()?.on ?? false), { timeout: 30_000 }).toBe(true);
	await expect.poll(() => page.evaluate(() => (window as unknown as VenueHook).__city?.drive?.()?.leg ?? -1), { timeout: 40_000 }).toBeGreaterThanOrEqual(0);
	const a = await page.evaluate(() => (window as unknown as VenueHook).__city!.drive!().pos);
	await page.waitForTimeout(5000);
	const b = await page.evaluate(() => (window as unknown as VenueHook).__city!.drive!().pos);
	expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeGreaterThan(0);
	await expect(card(page)).toBeVisible();
	await page.screenshot({ path: path.join(SHOTS, 'e2e-12-drive-412.png') });
	devSet(handle, 'job=pos', 'jobLevel=1', 'shift=null');
});

test('11. abroad: a Houston grocery shift reads "Grocery shift" and lands on Houston time', async () => {
	const sh = held('retail', { pay: 10_000, cur: 'USD' });
	devSet(handle, 'phase=abroad', 'city=houston', 'homeCity=lagos', 'currency=USD', 'housing=shared', 'status=worker', 'job=null', 'stamps=lagos,houston', `shift=json:${JSON.stringify(sh)}`, 'at=heb', 'pendingEvent=null');
	await watch(page);
	await expect(card(page)).toContainText('Grocery shift');
	const hh = new Date(sh.endsAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Chicago' });
	await expect(card(page)).toContainText(`lands at ${hh}`);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-11-houston-412.png') });
});
