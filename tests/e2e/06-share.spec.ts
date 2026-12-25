import { test, expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, devSet, login, signup, uniqueHandle } from './helpers';

/**
 * Share cards (BLUEPRINT-GAPS §3 acceptance, §5): a real visa refusal as a fresh player, its Moment
 * showing the letter itself with the verdict stamped on it, Share (one 1080×1920 PNG to
 * navigator.share, or a download named japa-refused-{handle}.png when the browser cannot share
 * files), the Moment staying up until it is closed, the feed and the card agreeing on the reason,
 * a removal arriving as one Moment (not a record card first), and every card kind drawn in both
 * formats on /dev/cards.
 */

// 2D canvases on the CPU: toBlob on a software-GL canvas takes seconds headless
test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-accelerated-2d-canvas'] } });
test.describe.configure({ mode: 'serial' });

const handle = uniqueHandle('e2esh');
type Shared = { n: number; name?: string; type?: string; w: number; h: number; text?: string };
type LetterRow = { id: string; kind: string; reasons?: { joke: string }[]; line?: string };

/** the player's state straight from SQLite (read-only): the hidden decision never reaches the browser */
function stateOf(h: string): { id: number; plan: Record<string, unknown> | null; letters?: LetterRow[] } {
	const db = new Database(path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const row = db.prepare('select state from players where lower(handle) = lower(?)').get(h) as { state: string } | undefined;
		if (!row) throw new Error(`no player @${h}`);
		return JSON.parse(row.state);
	} finally {
		db.close();
	}
}

/** other agents edit the tree while this runs: keep vite's HMR socket quiet so the page never reloads mid-test */
async function quietHmr(page: Page) {
	await page.routeWebSocket(/localhost:\d+\/?(\?|$)/, () => {});
}

const stubShare = () => {
	const w = window as unknown as { __shares: Shared[] };
	w.__shares = [];
	Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
	Object.defineProperty(navigator, 'share', {
		configurable: true,
		value: async (d: { files?: File[]; text?: string }) => {
			const f = d.files?.[0];
			const bmp = f ? await createImageBitmap(f) : null;
			w.__shares.push({ n: d.files?.length ?? 0, name: f?.name, type: f?.type, w: bmp?.width ?? 0, h: bmp?.height ?? 0, text: d.text });
		}
	});
};
const noShare = () => {
	Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
	Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
};

test('a refused visa: the Moment shares one 1080×1920 PNG and stays until closed', async ({ browser }) => {
	test.setTimeout(150_000);
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
	await ctx.addInitScript(stubShare);
	const page = await ctx.newPage();
	await quietHmr(page);
	await signup(page, handle);
	// one look at the city so Moments has a "before"
	await page.goto('/play');
	await page.waitForTimeout(1500);
	const plan = { dest: 'uk', route: 'study', hasOffer: true, offerApps: 1, depositPaid: true, visa: 'none', visaReadyAt: null, visaOutcome: null, visaNotified: false, visaOdds: 0, inPool: false, nextDrawAt: null, draws: 0, ticket: false, interviewQ: null };
	devSet(handle, 'passport=ok', 'english=80', 'cash=8000000', 'savings=60000000', 'energy=100', 'pendingEvent=null', `plan=json:${JSON.stringify(plan)}`);
	await page.goto('/play/japa');
	await page.getByRole('button', { name: /^Apply · / }).click();
	await expect(page.getByText(/Decision in|administrative processing/i).first()).toBeVisible({ timeout: 20_000 });
	// the outcome is pre-rolled on the server; make it a refusal that is due now
	const st = stateOf(handle);
	expect(st.plan?.visa).toMatch(/applied|processing/);
	devSet(handle, `plan=json:${JSON.stringify({ ...st.plan, visaOutcome: false, visaReadyAt: Date.now() + 1500 })}`);
	await page.waitForTimeout(2500);
	await page.goto('/play/japa');

	const moment = page.locator('.moment');
	await expect(moment).toBeVisible({ timeout: 20_000 });
	await expect(moment.getByRole('heading')).toHaveText(/REFUSED/);
	// the Moment is the document: the letter painted on screen, its verdict stamped on a beat later
	await expect(moment.locator('.paper canvas.base')).toBeVisible({ timeout: 20_000 });
	await expect(moment.locator('.paper canvas.st')).toHaveCount(1);
	const fits = await moment.locator('.dcard').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 1);
	expect(fits, 'the letter and its buttons fit a 390×844 screen').toBe(true);
	// no button to the page you are already on
	await expect(moment.getByRole('link', { name: 'Japa desk' })).toHaveCount(0);
	const share = moment.getByRole('button', { name: /Share/ });
	await expect(share).toBeVisible();
	// the card and the feed name the same primary reason
	const letter = stateOf(handle).letters?.[0];
	expect(letter?.kind).toBe('refused');
	const joke = letter!.reasons![0].joke;
	await expect(moment).toContainText(joke);
	// shareable moments do not step aside after 7 s
	await page.waitForTimeout(8_000);
	await expect(moment).toBeVisible();

	await share.click();
	await expect.poll(() => page.evaluate(() => (window as unknown as { __shares: Shared[] }).__shares.length), { timeout: 30_000 }).toBe(1);
	const [s] = await page.evaluate(() => (window as unknown as { __shares: Shared[] }).__shares);
	expect(s).toMatchObject({ n: 1, name: `japa-refused-${handle}.png`, type: 'image/png', w: 1080, h: 1920 });
	expect(s.text).toContain('/score?r=c-refused');
	await expect(moment).toBeVisible();
	await moment.getByRole('button', { name: 'Close' }).click();
	await expect(moment).toBeHidden();

	// the letter strip on the Japa desk opens the preview with both formats
	await page.locator('#letters button.th').first().click();
	const sheet = page.getByRole('dialog', { name: 'Share' });
	await expect(sheet.locator('.pv.story img')).toBeVisible({ timeout: 20_000 });
	await sheet.getByRole('radio', { name: /Post 4:5/ }).click();
	await expect(sheet.locator('.pv.post img')).toBeVisible({ timeout: 20_000 });
	const post = await sheet.locator('.pv.post img').evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
	expect(post).toEqual([1080, 1350]);
	await sheet.getByRole('button', { name: 'Close' }).click();

	// the feed tells the same story
	await page.goto('/play/me');
	await expect(page.locator('.feed')).toContainText(joke);
	await expect(page.locator('#letters button.th')).toHaveCount(1);
	await ctx.close();
});

test('without navigator.share, the Moment downloads japa-refused-{handle}.png', async ({ browser }) => {
	test.setTimeout(90_000);
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
	await ctx.addInitScript(noShare);
	const page = await ctx.newPage();
	await quietHmr(page);
	await login(page, handle);
	await page.waitForTimeout(1000);
	// a new browser has no "before": hand Moments one from before the letter arrived
	const id = stateOf(handle).id;
	await page.evaluate((pid) => {
		const k = `japa:snap:${pid}`;
		const s = JSON.parse(localStorage.getItem(k) ?? 'null');
		if (s) localStorage.setItem(k, JSON.stringify({ ...s, letter: null }));
	}, id);
	await page.goto('/play/japa');
	const moment = page.locator('.moment');
	await expect(moment).toBeVisible({ timeout: 20_000 });
	await expect(moment.getByRole('heading')).toHaveText(/REFUSED/);
	const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), moment.getByRole('button', { name: /Share/ }).click()]);
	expect(download.suggestedFilename()).toBe(`japa-refused-${handle}.png`);
	const file = await download.path();
	const head = fs.readFileSync(file).subarray(0, 24);
	// a PNG, 1080 wide and 1920 tall (IHDR)
	expect(head.subarray(1, 4).toString()).toBe('PNG');
	expect([head.readUInt32BE(16), head.readUInt32BE(20)]).toEqual([1080, 1920]);
	await expect(moment).toBeVisible();
	await ctx.close();
});

test('a removal is one Moment: the boarding pass, not an arrest card first', async ({ browser }) => {
	test.setTimeout(90_000);
	const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
	await ctx.addInitScript(stubShare);
	const page = await ctx.newPage();
	await quietHmr(page);
	await login(page, handle);
	await page.goto('/play/me');
	await page.waitForTimeout(1500);
	const st = stateOf(handle);
	const letter = { id: 'EYD/UK/26/600601', kind: 'deported', at: Date.now() - 60_000, dest: 'uk', city: 'london', home: 'lagos', who: 'Somebody reported your 48-hour bank statement.', until: Date.now() + 14 * 86_400_000, weeks: 6, line: 'Deported from London after 6 weeks. ✈️🇳🇬' };
	const ms = (st as unknown as { milestones?: string[] }).milestones ?? [];
	devSet(handle, `letters=json:${JSON.stringify([letter, ...(st.letters ?? [])])}`, `milestones=json:${JSON.stringify([...ms.filter((m) => m !== 'deported' && m !== 'arrested'), 'deported', 'arrested'])}`, 'pendingEvent=null');
	await page.goto('/play/me');
	const moment = page.locator('.moment');
	await expect(moment).toBeVisible({ timeout: 20_000 });
	await expect(moment.getByRole('heading')).toHaveText(/REMOVED/);
	await expect(moment.locator('.paper canvas.base')).toBeVisible({ timeout: 20_000 });
	// the milestone's points are shown once, on this card
	await expect(moment.locator('.chip')).toHaveText(/−400 pts/);
	await moment.getByRole('button', { name: 'Close' }).click();
	await page.waitForTimeout(600);
	await expect(moment).toBeHidden();
	await ctx.close();
});

test('/dev/cards draws every kind in both formats, inside the size budget', async ({ page }) => {
	test.setTimeout(240_000);
	await quietHmr(page);
	await page.goto('/dev/cards');
	await page.waitForFunction(() => document.documentElement.dataset.cardsDone === '1', null, { timeout: 220_000 });
	await expect(page.locator('figure .bad')).toHaveCount(0);
	const cards = await page.evaluate(async () => {
		const all = (window as unknown as { __cards: Record<string, Blob> }).__cards;
		const out: { key: string; type: string; size: number; w: number; h: number; b64: string }[] = [];
		for (const [key, b] of Object.entries(all)) {
			const bmp = await createImageBitmap(b);
			const buf = new Uint8Array(await b.arrayBuffer());
			let s = '';
			for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
			out.push({ key, type: b.type, size: b.size, w: bmp.width, h: bmp.height, b64: btoa(s) });
		}
		return out;
	});
	const kinds = new Set(cards.map((c) => c.key.split('|')[0].replace(/-.*$/, '')));
	// Japa Houses (PROPERTY-SPEC §7, 06-share): the Quit, Keys and Uncle Bayo cards, the fork and the NOT FOR SALE sign, both formats
	for (const k of ['granted', 'refused', 'scammed', 'deported', 'turnedBack', 'landed', 'fx', 'forbes', 'score', 'quit', 'keys', 'bayo', 'fork', 'sign']) expect(kinds, `kind ${k}`).toContain(k);
	// a picture of each card for visual review (§5 acceptance)
	const dir = path.join(ROOT, 'tests/__screenshots__/cards');
	fs.mkdirSync(dir, { recursive: true });
	for (const c of cards) {
		const [, fmt] = c.key.split('|');
		expect([c.w, c.h], c.key).toEqual(fmt === 'story' ? [1080, 1920] : [1080, 1350]);
		expect(c.type, c.key).toBe('image/png');
		expect(c.size, c.key).toBeLessThan(2 * 1024 * 1024);
		fs.writeFileSync(path.join(dir, `${c.key.replace('|', '-')}.png`), Buffer.from(c.b64, 'base64'));
	}
});
