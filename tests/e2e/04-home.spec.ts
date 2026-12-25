import { test, expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { devSet, login, signup, uniqueHandle, waitForToast } from './helpers';
import { canPlace, footprint } from '../../src/lib/game/room.ts';
import { itemOf } from '../../src/lib/game/home.ts';
import type { At, RoomView } from '../../src/lib/game/homeTypes.ts';

/**
 * Japa Home, phase 1 (HOME-SPEC §9 04-home): the room designer at /play/home, its ?/home action,
 * /api/room and the read-only visit page: the squatter's corner, try before you buy, the Home sheet's
 * room card, List-mode editing with undo and persistence, forged payloads, finishes, snap and share,
 * the visit page, the logged-out API, a phone at 375×812, the B shortcut, a London shared room
 * (a peel-and-stick feature wall), stills on software WebGL, the first-room checklist and a
 * finished run's read-only room. One player walks through most of it in order; others visit.
 *
 * Not covered here (dev server limits): SvelteKit skips its CSRF origin check in dev, so forged
 * cross-origin POSTs are only refused in production; the suite runs with RATE_LIMIT=off, so the
 * `home:` and `roomview:` buckets are not exercised (forge() still retries a 429 so the suite runs
 * with limits on).
 */
test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('e2eh');
const N = (naira: number) => naira * 100;

/** other agents' edits make Vite reload pages mid-test: keep its HMR socket from connecting; skip the coach marks */
async function quiet(c: BrowserContext) {
	await c.addInitScript(() => {
		const WS = window.WebSocket;
		window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
			return String(protocols ?? '').includes('vite') ? new WS('ws://127.0.0.1:1/') : new WS(url, protocols);
		} as unknown as typeof WebSocket;
		try {
			localStorage.setItem('japa:coach:home', 'done');
		} catch {
			/* storage blocked */
		}
	});
}

const editor = (p: Page) => p.locator('.editor');
const stage = (p: Page) => p.locator('.editor .stage');
/** the editor, hydrated (its buttons work) */
async function openHome(p: Page, q = '') {
	await p.goto(`/play/home${q}`);
	await hydrated(p);
}
const hydrated = (p: Page) => expect(p.locator('.editor[data-mounted="true"]')).toBeVisible({ timeout: 45_000 });
async function reload(p: Page) {
	await p.reload();
	await hydrated(p);
}
async function openTab(p: Page, key: 'mine' | 'shop' | 'walls' | 'floor' | 'list') {
	const t = p.locator(`[data-tab-key="${key}"]`);
	if ((await t.getAttribute('aria-selected')) !== 'true') await t.click();
	await expect(p.locator(`[data-panel="${key}"]`)).toBeVisible();
}
const cashOf = async (p: Page) => Number(await editor(p).getAttribute('data-cash'));
const revOf = async (p: Page) => Number(await editor(p).getAttribute('data-rev'));
const listRow = (p: Page, key: string) => p.locator(`.lrow[data-key="${key}"]`).first();

/** a forged POST to the home action, like the editor's own (multipart `json`, origin, action header) */
async function forge(p: Page, body: unknown, raw = false): Promise<{ status: number; error: string | null }> {
	const json = raw ? String(body) : JSON.stringify(body);
	let r = await p.request.post('/play/home?/home', { multipart: { json }, headers: { origin: new URL(p.url()).origin, 'x-sveltekit-action': 'true' } });
	// with rate limits on (2/s, burst 8) a burst of forged requests gets 429s: wait and send again
	for (let i = 0; i < 8 && r.status() === 429; i++) {
		await p.waitForTimeout(600 + i * 400);
		r = await p.request.post('/play/home?/home', { multipart: { json }, headers: { origin: new URL(p.url()).origin, 'x-sveltekit-action': 'true' } });
	}
	const text = await r.text();
	let error: string | null = null;
	try {
		// an ActionResult whose data is devalue-encoded: [root, ...values]; root.error points at the message
		const res = JSON.parse(text) as { data?: string };
		const arr = JSON.parse(res.data ?? '[]') as unknown[];
		const root = arr[0] as Record<string, number>;
		if (root && typeof root.error === 'number') error = String(arr[root.error]);
	} catch {
		error = null;
	}
	return { status: r.status(), error };
}
async function roomOf(p: Page, who = handle): Promise<RoomView> {
	const r = await p.request.get(`/api/room/${who}`);
	expect(r.status()).toBe(200);
	return (await r.json()) as RoomView;
}

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext();
	await quiet(ctx);
	page = await ctx.newPage();
	await signup(page, handle);
});
test.afterAll(async () => {
	await ctx?.close();
});

test("squatter's corner: the taped bit in a friend's room", async () => {
	await openHome(page);
	await expect(page.locator('.editor .stage[data-shape="corner"]')).toBeVisible();
	await expect(page.locator('[data-squat]')).toContainText('Your corner');
	await openTab(page, 'list');
	for (const name of ['Raffia mat', 'Bucket and bowl', 'Ghana-must-go bag']) await expect(page.locator('.lrow', { hasText: name }).first()).toHaveAttribute('data-placed', 'true');
	await openTab(page, 'shop');
	await expect(page.locator('[data-card="sofa"]')).toHaveAttribute('data-lock', 'Needs your own room');
	// a squatter cannot paint: the server says so whatever the client sends
	const rev = await revOf(page);
	const r = await forge(page, { type: 'homeEdit', rev, ops: [{ op: 'finish', part: 'paint', key: 'cream' }] });
	expect(r.status).toBe(400);
	expect(r.error).toBe("It's not your room to paint.");
});

test('try before you buy costs nothing, survives a reload, and Buy all delivers', async () => {
	test.slow();
	devSet(handle, 'housing=facemeface', 'cash=500000');
	await openHome(page, '?tab=shop');
	await expect(page.locator('.editor .stage[data-shape="ngRoom"]')).toBeVisible();
	const hudCash = await page.locator('.hud .money').first().innerText();
	const cash0 = await cashOf(page);
	const cap0 = Number((await page.locator('.hud .stat').first().getAttribute('aria-label'))?.match(/of (\d+)/)?.[1]);
	await page.locator('[data-card="mattress"]').click();
	await expect(page.locator('[data-ghost-key="mattress"]')).toHaveCount(1);
	await expect(page.locator('[data-chip="cap"]')).toContainText('▲5');
	await expect(page.locator('.hud .money').first()).toHaveText(hudCash);
	expect(await cashOf(page)).toBe(cash0);
	// the cart lives in sessionStorage: a reload keeps the ghost
	await reload(page);
	await expect(page.locator('[data-ghost-key="mattress"]')).toHaveCount(1);
	await expect(page.locator('[data-buy-all]')).toContainText('Buy all · ₦25,000');
	await page.locator('[data-buy-all]').click();
	await waitForToast(page, /delivered/i);
	// the server's price, not the client's
	await expect(editor(page)).toHaveAttribute('data-cash', String(cash0 - N(25_000)));
	await expect(page.locator('[data-ghost-key]')).toHaveCount(0);
	await expect(page.locator('.hud .stat').first()).toHaveAttribute('aria-label', new RegExp(`of ${cap0 + 5}`));
	// a purchase is a moment: the gains float up over the room
	await expect(page.locator('[data-cheer]')).toContainText(/cap ▲5|Style ▲/);
});

test("the Home sheet: the room first, the full card, the legacy strip", async () => {
	test.slow();
	// open the sheet from the URL: a click on the map's chip can wait seconds behind the software-WebGL city
	await page.goto('/play?open=home');
	const dlg = page.getByRole('dialog');
	await expect(dlg).toBeVisible({ timeout: 30_000 });
	// a teaser at the top of the sheet leads to the designer
	await expect(dlg.locator('[data-room-teaser]')).toHaveAttribute('href', '/play/home');
	await expect(dlg.locator('[data-room-teaser]')).toContainText(/Style \d+/);
	await expect(dlg.locator('.room .piece')).toHaveCount(1);
	await expect(dlg.locator('[data-room-card]')).toBeVisible();
	await expect(dlg.getByRole('link', { name: 'Design your room' })).toHaveAttribute('href', '/play/home');
});

test('move, rotate, box and undo through List mode, and the moves persist', async () => {
	await openHome(page);
	await openTab(page, 'list');
	const row = listRow(page, 'mattress');
	await expect(row).toHaveAttribute('data-placed', 'true');
	const at0 = await row.getAttribute('data-at');
	// nudge twice in the first direction that has room
	let moved = false;
	for (const d of ['right', 'left', 'down', 'up']) {
		const before = await row.getAttribute('data-at');
		await row.getByRole('button', { name: `Nudge ${d}` }).click();
		await page.waitForTimeout(80);
		if ((await row.getAttribute('data-at')) === before) continue;
		const once = await row.getAttribute('data-at');
		await row.getByRole('button', { name: `Nudge ${d}` }).click();
		await page.waitForTimeout(80);
		moved = true;
		if ((await row.getAttribute('data-at')) === once) continue;
		break;
	}
	expect(moved, 'the mattress can move somewhere').toBe(true);
	const before = (await row.getAttribute('data-at'))!;
	await row.getByRole('button', { name: 'Rotate' }).click();
	await expect(row).not.toHaveAttribute('data-at', before);
	const at1 = (await row.getAttribute('data-at'))!;
	expect(at1).not.toBe(at0);
	await page.locator('[data-done]').click();
	await expect(editor(page)).toHaveAttribute('data-saved', 'true');
	await reload(page);
	await openTab(page, 'list');
	await expect(listRow(page, 'mattress')).toHaveAttribute('data-at', at1);
	// box it: the cap chip drops by 5; undo puts it back
	const cap = Number((await page.locator('[data-chip="cap"]').getAttribute('data-value'))!.replace(/\D/g, ''));
	await listRow(page, 'mattress').getByRole('button', { name: 'Box' }).click();
	await expect(listRow(page, 'mattress')).toHaveAttribute('data-placed', 'false');
	await expect(page.locator('[data-chip="cap"]')).toHaveAttribute('data-value', `⚡${cap - 5}`);
	await page.keyboard.press('Control+z');
	await expect(listRow(page, 'mattress')).toHaveAttribute('data-at', at1);
	await expect(page.locator('[data-chip="cap"]')).toHaveAttribute('data-value', `⚡${cap}`);
	await expect(editor(page)).toHaveAttribute('data-saved', 'true', { timeout: 10_000 });
	await reload(page);
	await openTab(page, 'list');
	await expect(listRow(page, 'mattress')).toHaveAttribute('data-at', at1);
});

test('forged edits are refused and change nothing', async () => {
	await openHome(page);
	const cash0 = await cashOf(page);
	const rev = await revOf(page);
	const view = await roomOf(page);
	const mattress = view.pieces.find((p) => p.key === 'mattress')!;
	const other = view.pieces.find((p) => p.key !== 'mattress' && itemOf(p.key)?.layer === undefined)!;
	expect(mattress && other, 'two placed floor pieces').toBeTruthy();
	const edit = (ops: unknown[], r = rev) => forge(page, { type: 'homeEdit', rev: r, ops });
	const cases: [string, Promise<{ status: number; error: string | null }>, number, string | RegExp][] = [
		['overlap', edit([{ op: 'place', id: other.id, at: mattress.at }]), 400, /Something is already there/],
		['out of bounds', edit([{ op: 'place', id: mattress.id, at: [60, 60, 0] }]), 400, "It doesn't fit there."],
		// ids are per player, so another player's piece is not addressable at all: an id you do not have
		['a piece id you do not have', edit([{ op: 'box', id: 99_999 }]), 400, 'That is not yours.'],
		['stale rev', edit([{ op: 'box', id: mattress.id }], rev + 1), 409, /changed in another tab/],
		['41 ops', edit(Array.from({ length: 41 }, () => ({ op: 'box', id: mattress.id }))), 400, 'Bad plan.'],
		['13 buys', edit(Array.from({ length: 13 }, (_, i) => ({ op: 'buy', tmp: -1 - i, key: 'plant' }))), 400, 'Bad plan.'],
		['non-integer', edit([{ op: 'place', id: mattress.id, at: [1.5, 0, 0] }]), 400, 'Bad plan.'],
		['__proto__ key', edit([{ op: 'buy', tmp: -1, key: '__proto__' }]), 400, 'Bad plan.'],
		['__proto__ field', forge(page, `{"type":"homeEdit","rev":${rev},"ops":[{"op":"box","id":${mattress.id},"__proto__":{"x":1}}]}`, true), 400, 'Bad plan.'],
		['5 KB json', forge(page, JSON.stringify({ type: 'homeEdit', rev, ops: [] }).padEnd(5 * 1024, ' '), true), 400, 'Bad plan.'],
		['buying a starter', edit([{ op: 'buy', tmp: -1, key: 'mat' }]), 400, "You earn this one, you don't buy it."],
		['legacy buy on ?/home', forge(page, { type: 'buyFurniture', key: 'tv' }), 400, 'Bad plan.'],
		['client price', forge(page, { type: 'homeEdit', rev, ops: [{ op: 'buy', tmp: -1, key: 'tv', price: 1 }] }), 400, 'Bad plan.']
	];
	for (const [name, p, status, msg] of cases) {
		const r = await p;
		expect(r.status, name).toBe(status);
		if (typeof msg === 'string') expect(r.error, name).toBe(msg);
		else expect(r.error ?? '', name).toMatch(msg);
	}
	await reload(page);
	expect(await cashOf(page)).toBe(cash0);
	expect(await revOf(page)).toBe(rev);
	expect((await roomOf(page)).pieces).toEqual(view.pieces);
});

test('finishes: preview free, apply, revert on leaving, owned is free', async () => {
	await openHome(page);
	await openTab(page, 'walls');
	const cash0 = await cashOf(page);
	await expect(editor(page)).toHaveAttribute('data-flavour-clean', 'false');
	await page.locator('[data-finish="terracotta"]').click();
	await expect(stage(page)).toHaveAttribute('data-paint', 'terracotta');
	expect(await cashOf(page)).toBe(cash0);
	await expect(page.locator('[data-apply]')).toHaveText('Apply ₦30,000');
	await page.locator('[data-apply]').click();
	await expect(editor(page)).toHaveAttribute('data-cash', String(cash0 - N(30_000)));
	await expect(editor(page)).toHaveAttribute('data-flavour-clean', 'true');
	// an unapplied swatch goes away when you leave the tab
	await page.locator('[data-finish="cream"]').click();
	await expect(stage(page)).toHaveAttribute('data-paint', 'cream');
	await openTab(page, 'floor');
	await expect(stage(page)).toHaveAttribute('data-paint', 'terracotta');
	// cream for real, then terracotta again costs nothing
	await openTab(page, 'walls');
	await page.locator('[data-finish="cream"]').click();
	await expect(page.locator('[data-apply]')).toHaveText('Apply ₦15,000');
	await page.locator('[data-apply]').click();
	await expect(editor(page)).toHaveAttribute('data-cash', String(cash0 - N(45_000)));
	await page.locator('[data-finish="terracotta"]').click();
	await expect(page.locator('[data-apply]')).toHaveText('Free (owned)');
	await page.locator('[data-apply]').click();
	await expect(page.locator('[data-apply]')).toHaveCount(0);
	await reload(page);
	await expect(stage(page)).toHaveAttribute('data-paint', 'terracotta');
	expect(await cashOf(page)).toBe(cash0 - N(45_000));
});

test('a visit is read-only: no edit controls, and a tap says where it is sold', async ({ browser }) => {
	const c2 = await browser.newContext();
	await quiet(c2);
	const v = await c2.newPage();
	await v.goto(`/u/${handle}/home`);
	await expect(v.locator('[data-visit]')).toBeVisible();
	await expect(v.locator('.stage')).toHaveAttribute('data-style', /\d+/);
	await expect(v.locator('.stage')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
	await expect(v.locator('[data-done], [data-tab-key], [data-actionbar], .fab')).toHaveCount(0);
	await expect(v.getByRole('button', { name: /Edit/ })).toHaveCount(0);
	// tap the mattress on the canvas
	const at = await v.evaluate(() => {
		const api = (window as unknown as { __japaRoom?: { view: RoomView; pieceToScreen: (id: number, w: string) => { x: number; y: number } | null } }).__japaRoom;
		const m = api?.view.pieces.find((p) => p.key === 'mattress');
		return m && api ? api.pieceToScreen(m.id, 'centre') : null;
	});
	expect(at, 'the mattress is on screen').not.toBeNull();
	await v.mouse.click(at!.x, at!.y);
	await expect(v.locator('[data-info="mattress"] [data-sold]')).toContainText('Sold at');
	// the public JSON has no money and no boxed pieces
	await c2.close();
});

test('the room JSON: login only, no money, unknown cities are a 404', async ({ browser }) => {
	const r = await page.request.get(`/api/room/${handle}`);
	// private either way: the route says max-age=60, and the security pass (hooks.server.ts) makes every logged-in answer no-store
	expect(r.headers()['cache-control']).toMatch(/^private, (max-age=60|no-store)$/);
	const body = await r.text();
	expect(body).not.toMatch(/"(cash|paid|savings|cur)"/);
	expect((await page.request.get(`/api/room/${handle}?city=__proto__`)).status()).toBe(404);
	// an empty ?city= is the current room
	expect((await page.request.get(`/api/room/${handle}?city=`)).status()).toBe(200);
	// logged out: 401 (a fresh context has no session cookie)
	const anon = await browser.newContext();
	try {
		expect((await anon.request.get(`/api/room/${handle}`)).status()).toBe(401);
	} finally {
		await anon.close();
	}
});

test('snap and share: one 1080×1350 picture with the visit link', async () => {
	test.slow();
	await page.addInitScript(() => {
		const w = window as unknown as { __shared: ShareData[] };
		w.__shared = [];
		Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
		Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: ShareData) => void w.__shared.push(d) });
	});
	await openHome(page);
	await expect(stage(page)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
	await page.getByRole('button', { name: 'Share a picture of your room' }).click();
	await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: ShareData[] }).__shared.length), { timeout: 60_000 }).toBe(1);
	const got = await page.evaluate(async () => {
		const d = (window as unknown as { __shared: ShareData[] }).__shared[0];
		const f = d.files?.[0];
		const bmp = f ? await createImageBitmap(f) : null;
		return { n: d.files?.length ?? 0, type: f?.type, size: f?.size ?? 0, w: bmp?.width, h: bmp?.height, text: d.text ?? '' };
	});
	expect(got.n).toBe(1);
	expect(['image/png', 'image/jpeg']).toContain(got.type);
	expect(got.size).toBeLessThan(2 * 1024 * 1024);
	expect([got.w, got.h]).toEqual([1080, 1350]);
	expect(got.text).toContain(`/u/${handle}/home`);
});

async function phone(browser: Browser) {
	const m = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
	await quiet(m);
	const mp = await m.newPage();
	await login(mp, handle);
	return { m, mp };
}

test('a phone at 375×812: no sideways scroll, 44 px targets, tap-to-place', async ({ browser }) => {
	const { m, mp } = await phone(browser);
	await openHome(mp, '?tab=mine');
	await expect(mp.locator('.editor .stage')).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
	expect(await mp.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
	const small = async (scope: Locator) =>
		scope.locator('button:visible, a.btn:visible').evaluateAll((els) =>
			els
				.map((e) => ({ t: (e.textContent ?? '').trim().slice(0, 24), r: e.getBoundingClientRect() }))
				.filter((x) => x.r.width > 0 && (x.r.height < 44 || x.r.width < 44))
				.map((x) => `${x.t} ${Math.round(x.r.width)}×${Math.round(x.r.height)}`)
		);
	const inView = async (l: Locator) => {
		const b = await l.boundingBox();
		expect(b).not.toBeNull();
		expect(b!.y).toBeGreaterThanOrEqual(0);
		expect(b!.y + b!.height).toBeLessThanOrEqual(812);
		expect(b!.x).toBeGreaterThanOrEqual(0);
		expect(b!.x + b!.width).toBeLessThanOrEqual(375);
	};
	// designing on a phone: the HUD and the tab bar step aside, the room gets half the screen or more
	await expect(mp.locator('.nav').first()).toBeHidden();
	await expect(mp.locator('.hudwrap').first()).toBeHidden();
	expect((await mp.locator('.editor .stagebox').boundingBox())!.height).toBeGreaterThanOrEqual(812 * 0.48);
	await inView(mp.locator('.dock'));
	expect(await small(mp.locator('.dock'))).toEqual([]);
	expect(await small(mp.locator('.editor .stagebox'))).toEqual([]);
	// select the bucket, then tap a free cell on the canvas: it moves there, no drag
	const row = mp.locator('.mrow', { hasText: 'Bucket and bowl' });
	await row.getByRole('button', { name: 'Select' }).click();
	await expect(mp.locator('[data-actionbar]')).toBeVisible();
	await inView(mp.locator('[data-actionbar]'));
	expect(await small(mp.locator('[data-actionbar]'))).toEqual([]);
	const view = await roomOf(mp);
	const bucket = view.pieces.find((p) => p.key === 'bucket')!;
	const sb = (await mp.locator('.editor .stagebox').boundingBox())!;
	let target: { cell: At; x: number; y: number } | null = null;
	const [w, d] = footprint(itemOf('bucket')!, bucket.at[2]);
	for (let z = 0; z < 7 && !target; z++)
		for (let x = 0; x < 8 && !target; x++) {
			const at: At = [x, z, bucket.at[2]];
			if (x === bucket.at[0] && z === bucket.at[1]) continue;
			if (!canPlace(view, { id: bucket.id, key: 'bucket' }, at).ok) continue;
			const pt = await mp.evaluate(([cx, cz]) => (window as unknown as { __japaRoom: { cellToScreen: (x: number, z: number) => { x: number; y: number } | null } }).__japaRoom.cellToScreen(cx, cz), [x + Math.floor((w - 1) / 2), z + Math.floor((d - 1) / 2)]);
			if (!pt || pt.x < sb.x + 60 || pt.x > sb.x + sb.width - 60 || pt.y < sb.y + 60 || pt.y > sb.y + sb.height - 60) continue;
			// not on top of another piece (a tap there picks it instead)
			const hit = await mp.evaluate(([px, py]) => (window as unknown as { __japaRoom: { pick: (x: number, y: number) => unknown } }).__japaRoom.pick(px, py), [pt.x, pt.y]);
			if (hit) continue;
			target = { cell: at, x: pt.x, y: pt.y };
		}
	expect(target, 'a free cell on screen').not.toBeNull();
	await mp.touchscreen.tap(target!.x, target!.y);
	await expect(mp.locator('[data-actionbar]')).toContainText(`x ${target!.cell[0]} · z ${target!.cell[1]}`);
	await mp.getByRole('button', { name: 'Deselect' }).click();
	await openTab(mp, 'list');
	await expect(listRow(mp, 'bucket')).toHaveAttribute('data-at', target!.cell.join(','));
	await expect(mp.locator('.editor')).toHaveAttribute('data-saved', 'true', { timeout: 10_000 });
	await m.close();
});

test('B opens the Shop and the URL stays /play/home', async () => {
	await openHome(page);
	await page.locator('body').press('b');
	await expect(page.locator('[data-tab-key="shop"]')).toHaveAttribute('aria-selected', 'true');
	await page.waitForTimeout(300);
	await expect(page).toHaveURL(/\/play\/home(\?|$)/);
	// and D is the designer from anywhere
	await page.goto('/play/me');
	// after hydration (the shortcut listener is attached then)
	await expect(page.locator('html[data-ready="1"]')).toHaveCount(1, { timeout: 20_000 });
	await page.locator('body').press('d');
	await expect(page).toHaveURL(/\/play\/home/);
});

test('abroad: a London shared room has its own shop, a sash window and a landlord', async () => {
	devSet(handle, 'phase=abroad', 'city=london', 'currency=GBP', 'housing=shared', 'cash=500');
	await openHome(page, '?tab=shop');
	await expect(stage(page)).toHaveAttribute('data-shape', 'sharedRoom');
	const card = page.locator('[data-card="mattress"]');
	await expect(card).toContainText('£90');
	await expect(card).toContainText('≈ ₦');
	await expect(page.locator('[data-card="gen"]')).toHaveCount(0);
	await expect(page.locator('[data-card="oilRadiator"]')).toHaveCount(1);
	await expect(stage(page)).toHaveAttribute('data-window', 'sash', { timeout: 30_000 });
	await openTab(page, 'walls');
	await expect(page.locator('[data-panel="walls"]')).toContainText('Landlord said no');
	const cash0 = await cashOf(page);
	await page.locator('[data-finish="peelStick"]').click();
	await expect(page.locator('[data-apply]')).toHaveText('Apply £60');
	await page.locator('[data-apply]').click();
	await expect(editor(page)).toHaveAttribute('data-cash', String(cash0 - 6000));
	// painting over it: the editor shows the server's own answer for this landlord, never a free button the server refuses
	await page.locator('[data-finish="none"]').click();
	const apply = page.locator('[data-apply]');
	const verdict = (await apply.innerText()).trim();
	if (verdict === 'Free (owned)') {
		await apply.click();
		await expect(apply).toHaveCount(0);
		expect((await roomOf(page)).feature).toBeNull();
	} else {
		expect(verdict).toBe('Landlord said no. Deposit.');
		await expect(apply).toBeDisabled();
	}
});

test('stills on software WebGL: the room card picture and the shop icons', async ({ browser }) => {
	test.slow();
	const c = await browser.newContext();
	await quiet(c);
	await c.addInitScript(() => localStorage.setItem('japa:stills', 'on'));
	const p = await c.newPage();
	try {
		await login(p, handle);
		await p.goto(`/u/${handle}/home`);
		await openHome(p, '?tab=shop');
		await expect(p.locator('[data-card] img').first()).toHaveAttribute('src', /^blob:/, { timeout: 60_000 });
		await p.goto('/play?open=home');
		const dlg = p.getByRole('dialog');
		await expect(dlg).toBeVisible({ timeout: 30_000 });
		const card = dlg.locator('[data-room-card]');
		await card.scrollIntoViewIfNeeded();
		await expect(card.locator('img')).toHaveAttribute('src', /^blob:/, { timeout: 60_000 });
	} finally {
		await c.close();
	}
});

test('the first-room checklist pays +10✨ once, and a finished run is look-only', async ({ browser }) => {
	test.slow();
	const c = await browser.newContext();
	await quiet(c);
	const p = await c.newPage();
	const who = uniqueHandle('e2ec');
	try {
		await signup(p, who);
		devSet(who, 'housing=selfcon', 'cash=5000000');
		await openHome(p, '?tab=shop');
		// a bed, a rug and things with Style until the draft reaches 40 (the client scores exactly like the server)
		for (const key of ['bed', 'rugAnkara', 'plant', 'curtains', 'fairyLights', 'adire', 'painting', 'floorLamp', 'mirror', 'armchair']) {
			if (Number(await editor(p).getAttribute('data-style')) >= 40) break;
			const card = p.locator(`[data-card="${key}"]`);
			if (!(await card.count()) || (await card.getAttribute('data-lock'))) continue;
			await card.click();
		}
		expect(Number(await editor(p).getAttribute('data-style'))).toBeGreaterThanOrEqual(40);
		const buy = p.locator('[data-buy-all]');
		await buy.click();
		// an order over a quarter of your cash arms the button ("Tap again to pay"); a smaller one buys on the first
		// tap and the cart bar goes away, so don't wait out the action timeout on it: the +10✨ toast lives 5 s
		if (/Tap again/.test(await buy.innerText({ timeout: 2_000 }).catch(() => ''))) await buy.click();
		await expect(p.locator('.toast, [data-celebrate]').filter({ hasText: /\+10✨/ }).first()).toBeVisible({ timeout: 20_000 });
		await expect(p.locator('[data-checklist]').first()).toHaveAttribute('data-checklist', '5');
		// the run is over: the room is still there to look at, but nothing changes
		devSet(who, 'phase=done');
		await openHome(p, '?tab=shop');
		await expect(editor(p)).toHaveAttribute('data-readonly', 'true');
		await expect(p.locator('[data-readonly-banner]')).toContainText('This life is finished');
		await expect(p.locator('[data-tab-key], [data-done], .fab.edit')).toHaveCount(0);
	} finally {
		await c.close();
	}
});
