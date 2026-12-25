import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'node:path';
import { devSet, openSheet, ROOT, row, signup, uniqueHandle, waitForToast } from './helpers';
import { autoPlace, cellsOf, defaultRoom, rankOf, shapeOf, zoneAt } from '../../src/lib/game/room.ts';
import { ABROAD_HOUSING, HOME, HOME_CATALOG, homePrice, RESALE, STARTS } from '../../src/lib/game/config.ts';
import type { Piece, PlayerState } from '../../src/lib/game/types.ts';

/**
 * Japa Home, the engine side (HOME-SPEC §9 tests 5, 6, 8, 9, 11, 13, 16, 18, 19): power and NEPA, generator fuel,
 * moving and eviction, rooms that stay in their city, the v1 migration, the Rooms board, a 40-piece performance
 * smoke, the japa sale and the first-room checklist. One player walks through it in order; a second one only
 * exists to be left off the verified board.
 */
test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('e2ehe');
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

/** the saved player, straight from SQLite (read-only; WAL lets it read while the dev server writes) */
function stateOf(who = handle): PlayerState {
	const db = new Database(path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const r = db.prepare('select state from players where lower(handle) = lower(?)').get(who) as { state: string } | undefined;
		if (!r) throw new Error(`no player @${who}`);
		return JSON.parse(r.state) as PlayerState;
	} finally {
		db.close();
	}
}
const lagosPieces = (s: PlayerState) => s.pieces.filter((c) => c.city === 'lagos');

/** an ActionResult's devalue-encoded data → its `error` string, if any */
function errorOf(text: string): string | null {
	try {
		const res = JSON.parse(text) as { data?: string };
		const arr = JSON.parse(res.data ?? '[]') as unknown[];
		const root = arr[0] as Record<string, number>;
		return root && typeof root.error === 'number' ? String(arr[root.error]) : null;
	} catch {
		return null;
	}
}
/** a POST like the editor's own to ?/home (multipart `json`, origin, action header) */
async function home(p: Page, body: unknown): Promise<{ status: number; error: string | null }> {
	const r = await p.request.post('/play/home?/home', { multipart: { json: JSON.stringify(body) }, headers: { origin: new URL(p.url()).origin, 'x-sveltekit-action': 'true' } });
	const text = await r.text();
	const status = Number((JSON.parse(text) as { status?: number }).status ?? r.status());
	return { status, error: errorOf(text) };
}
/** a POST like an ActForm's to ?/act */
async function act(p: Page, form: Record<string, string>): Promise<{ status: number; error: string | null }> {
	const r = await p.request.post('/play?/act', { form, headers: { origin: new URL(p.url()).origin, 'x-sveltekit-action': 'true' } });
	const text = await r.text();
	const status = Number((JSON.parse(text) as { status?: number }).status ?? r.status());
	return { status, error: errorOf(text) };
}
/** buys through the editor's endpoint, auto-placed; expects success */
async function buy(p: Page, keys: string[]) {
	const rev = stateOf().rooms[stateOf().city]!.rev;
	const r = await home(p, { type: 'homeEdit', rev, ops: keys.map((key, i) => ({ op: 'buy', tmp: -(i + 1), key })) });
	expect(r.error, `buy ${keys.join(', ')}`).toBeNull();
}
const hydrated = (p: Page) => expect(p.locator('.editor[data-mounted="true"]')).toBeVisible({ timeout: 20_000 });
async function openHome(p: Page, q = '') {
	await p.goto(`/play/home${q}`);
	await hydrated(p);
}
/** the HUD energy cap ("… of 55") */
async function hudCap(p: Page): Promise<number> {
	if (!/\/play/.test(p.url())) await p.goto('/play');
	const label = await p.locator('.hud .stat').first().getAttribute('aria-label');
	return Number(label?.match(/of (\d+)/)?.[1]);
}
const baseCap = (s: PlayerState, city = s.city, housing = s.housing) => ABROAD_HOUSING[city][housing].energyCap + STARTS[s.start].energyCapBonus;
const powerLine = (p: Page, key: string) => p.locator(`[data-power-load="${key}"]`).first();
/** "Light here: 6 h a day." → 6 (a face-me has 6; the governor's "light" policy adds 4 in Lagos) */
async function lightHours(p: Page): Promise<number> {
	const first = await p.locator('[data-power-line]').first().innerText();
	return Number(first.match(/Light here: (\d+) h a day/)?.[1]);
}
/** what an uncovered appliance gets: the share of the day with light */
const share = (h: number) => `${Math.round((Math.max(HOME.minPw, h / 24)) * 100)} %`;
/** a fresh home: the v1 migration from nothing (starters only), then the city and housing given */
function resetHome(housing: string, ...more: string[]) {
	devSet(handle, `housing=${housing}`, 'pieces=json:null', 'rooms=json:null', 'nextPieceId=json:null', 'furniture=json:[]', ...more);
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

test('11 · legacy migration: three v1 things become pieces, the gen in the corridor, a free meter, a one-time note', async () => {
	devSet(handle, 'housing=facemeface', 'furniture=json:["mattress","tv","gen"]', 'pieces=json:null', 'rooms=json:null', 'cash=500000');
	await page.goto('/play');
	const s = stateOf();
	const base = baseCap(s, 'lagos', 'facemeface');
	// the Home sheet's legacy strip: mattress, TV, generator (the free prepaid meter is not a 4th "piece")
	// at home the Home chip puts you in your room (C2); the Home sheet is on its own Home menu chip
	const dlg = await openSheet(page, 'Home menu');
	await expect(dlg.locator('.room .piece')).toHaveCount(3);
	// the gen sits in the face-me corridor ('out'), the meter is installed, nothing was refunded
	const gen = lagosPieces(s).find((c) => c.key === 'gen');
	expect(gen?.at, 'the generator is placed').toBeTruthy();
	const sh = shapeOf('lagos', 'facemeface');
	expect(cellsOf('gen', gen!.at!).every(([x, z]) => zoneAt(sh, x, z) === 'out')).toBe(true);
	expect(lagosPieces(s).some((c) => c.key === 'prepaidMeter' && c.paid === 0)).toBe(true);
	expect(s.cash).toBe(N(500_000));
	expect(s.rooms.lagos!.fuelPaidUntil, 'two free weeks of fuel').toBeGreaterThan(Date.now() + 13 * 86_400_000);
	// best bed only: the mattress, +5
	expect(await hudCap(page)).toBe(base + 5);
	await page.goto('/play/home?tab=list');
	await hydrated(page);
	await expect(page.locator('.lrow[data-key="gen"]').first()).toHaveAttribute('data-placed', 'true');
	await expect(page.locator('.lrow[data-key="prepaidMeter"]').first()).toContainText('installed');
	// the one-time line, written by the next tick, once
	await page.goto('/play/me');
	await expect(page.locator('.feed')).toContainText('now 3D');
	await expect(page.locator('.feed').getByText(/now 3D/)).toHaveCount(1);
});

test('5 · power: the fridge runs on 6 h of light, the gen lives outside and carries it, but no fit carry AC', async () => {
	// a rent day ten minutes out: the new gen's first tank lasts until then
	resetHome('facemeface', 'cash=3000000', `rentDueAt=${Date.now() + 10 * 60_000}`);
	await page.goto('/play');
	await buy(page, ['fridge']);
	await openHome(page);
	const h = await lightHours(page);
	expect([6, 10], 'a face-me has 6 h of light (10 under the light policy)').toContain(h);
	await expect(powerLine(page, 'fridge')).toHaveText(`Fridge · ${share(h)} (light ${h} h a day)`);
	// a generator in the room is refused with the house message
	const s = stateOf();
	const inRoom = await home(page, { type: 'homeEdit', rev: s.rooms.lagos!.rev, ops: [{ op: 'buy', tmp: -1, key: 'gen', at: [5, 3, 0] }] });
	expect(inRoom.status).toBe(400);
	expect(inRoom.error).toMatch(/Generators live outside/);
	expect(stateOf().cash, 'a refused order costs nothing').toBe(s.cash);
	// a stale tab is a 409 on both transports, and changes nothing
	const fridgeId = lagosPieces(s).find((c) => c.key === 'fridge')!.id;
	const staleOps = { type: 'homeEdit', rev: s.rooms.lagos!.rev - 1, ops: [{ op: 'box', id: fridgeId }] };
	expect((await home(page, staleOps)).status).toBe(409);
	expect((await act(page, { type: 'homeEdit', json: JSON.stringify(staleOps) })).status).toBe(409);
	expect(stateOf().rooms.lagos!.rev).toBe(s.rooms.lagos!.rev);
	// without a spot the movers put it in the corridor, and it carries the fridge
	await buy(page, ['gen']);
	const gen = lagosPieces(stateOf()).find((c) => c.key === 'gen')!;
	expect(cellsOf('gen', gen.at!).every(([x, z]) => zoneAt(shapeOf('lagos', 'facemeface'), x, z) === 'out')).toBe(true);
	await openHome(page);
	await expect(powerLine(page, 'fridge')).toHaveText('Fridge · 100 % (gen)');
	// the AC is 1,200 W: the 900 W gen cannot carry it, so it runs on NEPA's share
	await buy(page, ['ac']);
	await openHome(page);
	await expect(powerLine(page, 'ac')).toContainText('no fit carry AC');
	await expect(powerLine(page, 'ac')).toContainText(share(h));
	await expect(page.locator('[data-power-line]').filter({ hasText: /no fit carry AC/ })).toHaveCount(1);
	await expect(powerLine(page, 'fridge')).toHaveText('Fridge · 100 % (gen)');
});

test('6 · fuel: broke on rent day, the gen is decoration and the fridge drops back to 25 %', async () => {
	// rent is paid from savings (no eviction); fuel is cash only. A trust-fund start (1 in 5) gets Daddy's ₦40,000 on the
	// Saturday before the fuel is due, which would buy it: cut the allowance so the test does not depend on the start
	devSet(handle, 'cash=0', 'savings=1000000', `rentDueAt=${Date.now() - 60_000}`, 'cooldowns.allowanceCut=1');
	await page.goto('/play');
	await page.goto('/play/me');
	await expect(page.locator('.feed')).toContainText('The gen is now decoration');
	const s = stateOf();
	expect(s.housing, 'fuel never evicts').toBe('facemeface');
	expect(s.rooms.lagos!.fuelPaidUntil).toBeLessThanOrEqual(Date.now());
	await openHome(page);
	const h = await lightHours(page);
	await expect(powerLine(page, 'fridge')).toHaveText(`Fridge · ${share(h)} (light ${h} h a day)`);
	await expect(page.locator('[data-power-line]').filter({ hasText: 'decoration' })).toHaveCount(1);
});

test('19 · checklist: the fifth step pays +10✨ once', async () => {
	devSet(handle, 'cash=2000000');
	await page.goto('/play');
	// a sleep spot (the mat), a purchase and a room that reaches Style 40, but no paint and no rug yet
	await buy(page, ['mattress', 'net', 'lampRechargeable', 'curtains', 'calendar', 'plant', 'plant']);
	let s = stateOf();
	expect(s.rooms.lagos!.style, 'Style 40 before the last step').toBeGreaterThanOrEqual(40);
	expect(s.cooldowns.homeChecklist ?? 0).toBe(0);
	// the last step through the legacy quick buy: a rug
	await page.goto('/play');
	// at home the Home chip puts you in your room (C2); the Home sheet is on its own Home menu chip
	const dlg = await openSheet(page, 'Home menu');
	await row(dlg, 'Centre rug').getByRole('button', { name: 'Buy', exact: true }).click();
	// the toast lands after the page data reloads (the 3D city makes that slow under SwiftShader)
	await waitForToast(page, /\+10✨/, 40_000);
	s = stateOf();
	expect(s.cooldowns.homeChecklist).toBe(1);
	expect(lagosPieces(s).find((c) => c.key === 'rug')?.at, 'the rug is down').toBeTruthy();
	// once only: another purchase does not pay it again
	await buy(page, ['mirror']);
	await page.goto('/play/me');
	await expect(page.locator('.feed').getByText('Room checklist done: +10✨')).toHaveCount(1);
});

test('13 · Rooms board: per city and size, verified players only', async ({ browser }) => {
	// B: unverified, in a Lagos face-me with a Style above 0
	const bh = uniqueHandle('e2ehb');
	const bctx = await browser.newContext();
	await quiet(bctx);
	const b = await bctx.newPage();
	await signup(b, bh);
	devSet(bh, 'housing=facemeface', 'cash=500000');
	await b.goto('/play');
	const brev = stateOf(bh).rooms.lagos!.rev;
	const r = await home(b, { type: 'homeEdit', rev: brev, ops: [{ op: 'buy', tmp: -1, key: 'plant' }, { op: 'buy', tmp: -2, key: 'lampRechargeable' }] });
	expect(r.error).toBeNull();
	await b.goto('/play');
	expect(stateOf(bh).rooms.lagos!.style).toBeGreaterThan(0);
	await bctx.close();
	// A: verified; a save writes room_style / room_rank
	devSet(handle, 'verify=1');
	await page.goto('/play');
	// the Rooms tab lands on your own city and size
	await page.goto('/play/board?rooms=lagos');
	await expect(page.getByRole('tab', { name: /Rooms/ })).toHaveAttribute('aria-selected', 'true');
	await expect(page.locator('[data-rooms-board="lagos:starter"]')).toBeVisible();
	await expect(page.locator('#board-panel h2')).toHaveText('Best face-me in Lagos');
	// the verified rule (dev lists everyone, like the other boards; ?verified=1 applies the production rule)
	await page.goto('/play/board?rooms=lagos&b=starter&verified=1');
	await expect(page.locator(`[data-room-row="${handle}"]`)).toBeVisible();
	await expect(page.locator(`[data-room-row="${handle}"]`)).toContainText('Face-me-I-face-you');
	await expect(page.locator(`[data-room-row="${bh}"]`)).toHaveCount(0);
	// the chips switch the board and keep the rule
	await page.locator('[data-room-city="toronto"]').click();
	await expect(page).toHaveURL(/rooms=toronto/);
	await expect(page).toHaveURL(/verified=1/);
	await expect(page.locator('#board-panel h2')).toHaveText('Best basement in Scarborough');
	await page.locator('[data-room-bracket="flat"]').click();
	await expect(page.locator('[data-rooms-board="toronto:flat"]')).toBeVisible();
	await expect(page.locator(`[data-room-row="${handle}"]`)).toHaveCount(0);
});

test('18 · japa sale: with the visa granted, two taps sell the Nigerian things for the amount shown', async () => {
	const plan = { dest: 'uk', route: 'study', hasOffer: true, offerApps: 1, depositPaid: true, visa: 'granted', visaReadyAt: null, visaOutcome: null, visaNotified: true, visaOdds: 0.9, inPool: false, nextDrawAt: null, draws: 0, ticket: false, interviewQ: null };
	devSet(handle, `plan=json:${JSON.stringify(plan)}`, 'passport=ok', 'cash=100000');
	await page.goto('/play/japa');
	const before = stateOf();
	const sellable = before.pieces.filter((c) => ['lagos', 'abuja', 'ph'].includes(c.city) && c.paid > 0);
	expect(sellable.length).toBeGreaterThan(0);
	const expected = sellable.reduce((a, c) => a + Math.round(c.paid * RESALE[HOME_CATALOG[c.key].tier] * HOME.japaSaleCut), 0);
	const card = page.locator('[data-japa-sale]');
	await expect(card).toHaveAttribute('data-japa-sale', String(expected));
	const shown = `₦${Math.round(expected / 100).toLocaleString('en-NG')}`;
	await expect(card).toContainText(`adds ${shown}`);
	await expect(card).toContainText('Proof of funds counts savings only');
	const btn = card.getByRole('button', { name: /Sell up/ });
	// a tap before hydration is a plain form post that sells at once (no arming tap): wait for the page to be live
	await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: 30_000 });
	await btn.click();
	await expect(card.getByRole('button')).toContainText('Tap again');
	expect(stateOf().cash, 'the first tap only arms').toBe(before.cash);
	await card.getByRole('button').click();
	await waitForToast(page, /Japa sale/, 40_000);
	const after = stateOf();
	expect(after.cash - before.cash).toBe(expected);
	expect(after.pieces.filter((c) => ['lagos', 'abuja', 'ph'].includes(c.city) && c.paid > 0)).toHaveLength(0);
	// starters stay with the family
	expect(lagosPieces(after).some((c) => c.key === 'mat')).toBe(true);
	await expect(page.locator('[data-japa-sale]')).toHaveCount(0);
	devSet(handle, 'plan=null');
});

test('8 · moving keeps every piece; eviction leaves only your corner placed and the base cap', async () => {
	resetHome('selfcon', 'cash=2000000', 'plan=null');
	await page.goto('/play');
	await buy(page, ['bed']);
	const bedId = lagosPieces(stateOf()).find((c) => c.key === 'bed')!.id;
	const moved = await act(page, { type: 'move', key: 'facemeface' });
	expect(moved.error).toBeNull();
	let s = stateOf();
	expect(s.housing).toBe('facemeface');
	expect(s.rooms.lagos!.housing, 'the room was re-laid for the face-me').toBe('facemeface');
	expect(lagosPieces(s).find((c) => c.id === bedId), 'the bed is placed or boxed, never lost').toBeTruthy();
	// eviction (PROPERTY-SPEC §2.1, §7): broke on an uncovered Saturday (the advance no longer covers it), and the
	// 3-day quit notice (÷ TIME_SCALE, about 130 s) has already run out by the time the page loads
	devSet(handle, 'cash=0', 'savings=0', `rentDueAt=${Date.now() - 200_000}`, 'leases.lagos.paidUntil=0');
	const cap = await (async () => {
		await page.goto('/play');
		return hudCap(page);
	})();
	s = stateOf();
	expect(s.housing).toBe('squat');
	expect(s.leases.lagos, 'the landlord took the room back').toBeUndefined();
	const corner = shapeOf('lagos', 'squat');
	for (const c of lagosPieces(s).filter((x) => x.at)) expect(cellsOf(c.key, c.at!).every(([x, z]) => zoneAt(corner, x, z) === 'mine'), `${c.key} sits in your corner`).toBe(true);
	// ₦8,000 owed (rent and the barrister) less the ₦3,000 caution: the bed, the only thing worth selling, is held "for the balance"
	expect(s.held?.piece.id, 'the bed is held for the balance').toBe(bedId);
	expect(cap).toBe(baseCap(s, 'lagos', 'squat'));
	await page.goto('/play/me');
	await expect(page.locator('.feed')).toContainText('Ghana-must-go bags');
	// paying the balance brings it back boxed, with its own id: it does not fit the corner
	devSet(handle, 'cash=100000');
	const paid = await act(page, { type: 'payArrears', city: 'lagos' });
	expect(paid.error).toBeNull();
	s = stateOf();
	expect(s.held).toBeNull();
	expect(lagosPieces(s).find((c) => c.id === bedId)?.at, 'the bed does not fit the corner: boxed').toBeNull();
});

/**
 * Takes the night bus. A random street event can land on the tick that comes with the request (TIME_SCALE makes
 * them common), and an event on your phone blocks travel until it is answered: clear it and go again.
 */
async function bus(p: Page, to: string) {
	let r = await act(p, { type: 'travel', to, mode: 'bus' });
	for (let i = 0; i < 3 && r.error === 'Your phone is ringing. Deal with it first.'; i++) {
		devSet(handle, 'pendingEvent=null');
		r = await act(p, { type: 'travel', to, mode: 'bus' });
	}
	return r;
}

test('9 · rooms stay in their city: Abuja is a borrowed corner, Lagos effects come back on return', async () => {
	devSet(handle, 'housing=facemeface', 'cash=1000000', 'energy=100');
	await page.goto('/play');
	const capLagos = await hudCap(page);
	const s0 = stateOf();
	expect(capLagos, 'the bed counts again in the face-me').toBe(baseCap(s0, 'lagos', 'facemeface') + 10);
	const go = await bus(page, 'abuja');
	expect(go.error).toBeNull();
	await page.goto('/play');
	const s1 = stateOf();
	expect(s1.city).toBe('abuja');
	expect(await hudCap(page)).toBe(baseCap(s1, 'abuja', 'squat'));
	await openHome(page);
	await expect(page.locator('.editor .stage[data-shape="corner"][data-variant="nyanya"]')).toBeVisible();
	await page.goto('/play/me');
	await expect(page.locator('.feed')).toContainText('lent you a mat');
	devSet(handle, 'energy=100');
	const back = await bus(page, 'lagos');
	expect(back.error).toBeNull();
	await page.goto('/play');
	expect(await hudCap(page)).toBe(capLagos);
	expect(stateOf().pieces.filter((c) => c.city === 'abuja').map((c) => c.key).sort()).toEqual(['bucket', 'ghanaMustGo', 'mat']);
});

test('16 · performance smoke: a 40-piece self-con renders within budget and idles at 0 frames', async () => {
	// 40 pieces auto-placed by the same room.ts the server uses
	const now = Date.now();
	const want = ['bed', 'wardrobe', 'fridge', 'gasCooker', 'sofa', 'tv', 'centreTable', 'rug', 'fanCeiling', 'ac', 'painting', 'shrine', 'adire', 'calendar', 'wallClock', 'curtains', 'curtains', 'curtains', 'plant', 'plant', 'plant', 'plant', 'plasticChair', 'plasticChair', 'plasticChair', 'plasticChair', 'plasticChair', 'plasticChair', 'floorLamp', 'lampRechargeable', 'bookshelf', 'desk', 'mirror', 'speaker', 'ps5', 'inverter', 'prepaidMeter', 'fanStanding', 'afrobeatPoster', 'flag', 'bibleStool', 'shoeRack', 'waterDrum', 'heater', 'mortar', 'keroStove', 'ringLight', 'fairyLights', 'armchair'];
	const s = { pieces: [] as Piece[], rooms: { lagos: defaultRoom('lagos', 'selfcon') }, nextPieceId: 1 };
	for (const key of want) {
		const id = s.nextPieceId++;
		s.pieces.push({ id, key, city: 'lagos', at: null, paid: homePrice(HOME_CATALOG[key], 'lagos', 'NGN') ?? 0, cur: 'NGN', boughtAt: now });
		if (!autoPlace(s, 'lagos', { ids: [id] }).placed.length) s.pieces = s.pieces.filter((c) => c.id !== id);
		if (s.pieces.filter((c) => c.at).length >= 40) break;
	}
	expect(s.pieces.filter((c) => c.at)).toHaveLength(40);
	expect(rankOf('lagos', 'selfcon')).toBe(2);
	devSet(handle, 'housing=selfcon', `pieces=json:${JSON.stringify(s.pieces)}`, `rooms=json:${JSON.stringify(s.rooms)}`, `nextPieceId=${s.nextPieceId}`, 'furniture=json:[]');
	// render on demand: with ambient animation off (reduced motion), nothing draws while nobody touches it
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const errors: string[] = [];
	// quiet() keeps Vite's HMR socket from connecting, which Vite's client reports as console errors: not ours
	page.on('console', (m) => {
		if (m.type() === 'error' && !/vite|WebSocket|ws:\/\/127\.0\.0\.1:1/i.test(m.text())) errors.push(m.text());
	});
	page.on('pageerror', (e) => errors.push(String(e)));
	await openHome(page);
	const st = page.locator('.editor .stage');
	await expect(st).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
	await expect(st).toHaveAttribute('data-pieces', '40');
	await page.waitForTimeout(1500);
	const calls = Number(await st.getAttribute('data-calls'));
	const tris = Number(await st.getAttribute('data-tris'));
	expect(calls, 'draw calls').toBeGreaterThan(0);
	expect(calls, 'draw calls').toBeLessThanOrEqual(120);
	expect(tris, 'triangles').toBeLessThanOrEqual(70_000);
	const frames = () => page.evaluate(() => (window as unknown as { __japaRoom?: { frames(): number } }).__japaRoom?.frames() ?? -1);
	await page.mouse.move(5, 5);
	const f0 = await frames();
	await page.waitForTimeout(2000);
	const f1 = await frames();
	expect(f0).toBeGreaterThanOrEqual(0);
	test.info().annotations.push({ type: 'perf', description: `calls ${calls}, tris ${tris}, idle frames ${f1 - f0} over 2 s` });
	console.log(`perf: 40 pieces, ${calls} draw calls, ${tris} triangles, ${f1 - f0} frames in 2 s idle`);
	expect(f1 - f0, 'idle frames over 2 s').toBe(0);
	expect(errors, 'console errors').toEqual([]);
});
