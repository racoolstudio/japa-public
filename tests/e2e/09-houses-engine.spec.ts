import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import path from 'node:path';
import { devSet, ROOT, signup, uniqueHandle } from './helpers';
import { lagosWeek } from '../../src/lib/game/money.ts';
import { listingsFor } from '../../src/lib/game/houses.ts';
import type { PlayerState } from '../../src/lib/game/types.ts';

/**
 * Japa Houses, the engine and server side (PROPERTY-SPEC §7 "09-houses", items 1-4 and 7-10, through ?/act and the
 * routes rather than the Houses app's buttons, which the UI suite drives): buy a Lagos house, move in and pay dues
 * instead of rent, let it (applicants, accept, the advance, rent landing), an own-use notice, sell, the map pins and
 * their hiding, Uncle Bayo's audit and reveal, the fork quote, and that no secret reaches the browser.
 */
test.describe.configure({ mode: 'serial' });

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('e2ehs');
const other = uniqueHandle('e2eho');

async function quiet(c: BrowserContext) {
	// other agents' edits make Vite reload pages mid-test: keep its HMR socket from connecting
	await c.addInitScript(() => {
		const WS = window.WebSocket;
		window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
			return String(protocols ?? '').includes('vite') ? new WS('ws://127.0.0.1:1/') : new WS(url, protocols);
		} as unknown as typeof WebSocket;
	});
}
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
function feedOf(who = handle, n = 60): string[] {
	const db = new Database(path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const id = (db.prepare('select id from players where lower(handle) = lower(?)').get(who) as { id: number }).id;
		return (db.prepare('select text from feed where player_id = ? order by id desc limit ?').all(id, n) as { text: string }[]).map((r) => r.text);
	} finally {
		db.close();
	}
}
/** an ActionResult's devalue-encoded data: its `error`, and its `logs` texts */
function parse(text: string): { error: string | null; logs: string[] } {
	try {
		const res = JSON.parse(text) as { data?: string };
		const arr = JSON.parse(res.data ?? '[]') as unknown[];
		const root = arr[0] as Record<string, number>;
		const error = root && typeof root.error === 'number' ? String(arr[root.error]) : null;
		const logs: string[] = [];
		if (root && typeof root.logs === 'number') for (const i of arr[root.logs] as number[]) {
			const l = arr[i] as Record<string, number>;
			logs.push(String(arr[l.text]));
		}
		return { error, logs };
	} catch {
		return { error: null, logs: [] };
	}
}
/** a POST like an ActForm's to ?/act */
async function act(form: Record<string, string | number>): Promise<{ error: string | null; logs: string[] }> {
	const f: Record<string, string> = {};
	for (const [k, v] of Object.entries(form)) f[k] = String(v);
	const r = await page.request.post('/play?/act', { form: f, headers: { origin: new URL(page.url()).origin, 'x-sveltekit-action': 'true' } });
	return parse(await r.text());
}
async function ok(form: Record<string, string | number>): Promise<string[]> {
	const r = await act(form);
	expect(r.error, `${form.type} should succeed`).toBeNull();
	return r.logs;
}
/** load the game (a tick runs and saves) */
const load = async () => {
	const r = await page.request.get('/play/__data.json');
	expect(r.status()).toBe(200);
	return r.text();
};

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext();
	await quiet(ctx);
	page = await ctx.newPage();
	await signup(page, handle, 'lagos');
	devSet(handle, 'cash=20000000', 'loan=null', 'verify=1');
});
test.afterAll(async () => {
	await ctx?.close();
});

test('1. buy a Lagos house: the keys, the deed, the Keys card, the milestone', async () => {
	const week = lagosWeek(Date.now());
	const i = listingsFor('lagos', week).findIndex((l) => l.quirk !== 'receiptOnly' && l.quirk !== 'sittingTenant' && l.key !== 'lagos.mushin');
	expect(i).toBeGreaterThanOrEqual(0);
	const logs = await ok({ type: 'buyHome', city: 'lagos', week, listing: i });
	expect(logs.join('\n')).toMatch(/Keys collected: .+ stamped by the Deeds Office of Your Dreams/);
	const s = stateOf();
	expect(s.props).toHaveLength(1);
	expect(s.props[0].use).toBe('vacant');
	expect(s.props[0].mark).toBeGreaterThan(0);
	expect(s.letters?.[0]?.kind).toBe('keys');
	expect(s.milestones).toContain('firstHome');
	// the same listing twice in a week: refused, nothing taken
	const again = await act({ type: 'buyHome', city: 'lagos', week, listing: i });
	expect(again.error).toMatch(/already bought that one this week/);
	// a forged listing number and last week's listings are 400s
	expect((await act({ type: 'buyHome', city: 'lagos', week, listing: 9 })).error).toMatch(/No such listing/);
	expect((await act({ type: 'buyHome', city: 'lagos', week: week - 1, listing: 0 })).error).toMatch(/listings changed/);
	expect((await act({ type: 'buyHome', city: 'london', week, listing: 0 })).error).toMatch(/Nigerian city/);
});

test('2. move in: owned, no rent, estate dues on the Saturday', async () => {
	const id = stateOf().props[0].id;
	const logs = await ok({ type: 'moveIn', prop: id });
	expect(logs.join('\n')).toMatch(/Moved into your own/);
	let s = stateOf();
	expect(s.residence.lagos).toBe(id);
	expect(s.props[0].use).toBe('self');
	expect(s.leases.lagos).toBeUndefined();
	// the Saturday comes: dues, never rent
	devSet(handle, `rentDueAt=${Date.now() - 1000}`);
	await load();
	const feed = feedOf().slice(0, 15).join('\n');
	expect(feed).toMatch(/Estate dues: −₦/);
	expect(feed).not.toMatch(/Rent paid/);
	s = stateOf();
	expect(s.props[0].ledger.length).toBeGreaterThan(0);
});

test('3. let it: move out, list, an applicant, accept, the advance; rent lands ("Alert don land")', async () => {
	await ok({ type: 'move', key: 'facemeface' });
	let s = stateOf();
	const id = s.props[0].id;
	expect(s.props[0].use).toBe('vacant');
	expect(s.props[0].room).not.toBeNull();
	const listed = await ok({ type: 'listHome', prop: id, ask: 100, rules: 'noPets', manager: 'agent' });
	expect(listed.join('\n')).toMatch(/Listed .+ at 100 % of market/);
	devSet(handle, 'props.0.listing.nextAt=0');
	await load();
	s = stateOf();
	expect(s.props[0].applicants.length).toBeGreaterThan(0);
	expect(feedOf().slice(0, 10).join('\n')).toMatch(/New applicant for/);
	const a = s.props[0].applicants[0];
	const cash = s.cash;
	const took = await ok({ type: 'pickTenant', prop: id, seed: a.seed });
	expect(took.join('\n')).toMatch(/Advance ₦[\d,]+; agent ₦[\d,]+\. You are now somebody's landlord/);
	s = stateOf();
	expect(s.cash).toBeGreaterThan(cash);
	expect(s.props[0].units[0].tenant?.name).toBe(a.name);
	expect(s.milestones).toContain('landlord');
	// a forged seed is refused
	expect((await act({ type: 'pickTenant', prop: id, seed: 1 })).error).toMatch(/That applicant has gone|Every unit is let/);
	// the advance runs out and six Saturdays come due at once: each is its own Lagos week, so each has its own rolls
	// (a tenant's Saturday is rolled once per week: the same week replayed would roll the same)
	devSet(handle, 'props.0.units.0.tenant.paidUntil=0', `rentDueAt=${Date.now() - 6 * 7 * 86_400_000 - 1000}`, 'leases.lagos.paidUntil=9999999999999');
	await load();
	const landed = feedOf().slice(0, 60).some((t) => /^Alert don land: \+₦/.test(t));
	expect(landed || !stateOf().props[0].units[0].tenant, 'rent landed, or the tenant left (japa, arrears)').toBe(true);
});

test('4. own-use notice, then sell: the cash comes in and the pin goes', async () => {
	// the pins API caches each city for 60 s, and the map on /play now asks for them: a longer budget for one wait
	test.setTimeout(180_000);
	let s = stateOf();
	const id = s.props[0].id;
	if (s.props[0].units[0].tenant) {
		const n = await ok({ type: 'tenant', prop: id, unit: 0, do: 'notice' });
		expect(n.join('\n')).toMatch(/You served a quit notice/);
	}
	// the map pin is there before the sale (verified, not hidden). If a map asked for Lagos pins in the minute before the
	// purchase (any /play page draws them now), this answer predates it: ask again once the 60 s cache has turned.
	const pinsOf = async () => (await (await page.request.get('/api/houses?city=lagos')).json()) as { handle: string }[];
	let pins = await pinsOf();
	if (!pins.some((x) => x.handle === handle)) {
		await new Promise((r) => setTimeout(r, 61_000));
		pins = await pinsOf();
	}
	expect(pins.some((x) => x.handle === handle)).toBe(true);
	// the ink is wet for 3 days ÷ TIME_SCALE
	expect((await act({ type: 'sellHome', prop: id })).error).toMatch(/ink on the deed is still wet/);
	devSet(handle, `props.0.boughtAt=${Date.now() - 300_000}`);
	s = stateOf();
	const cash = s.cash;
	const sold = await ok({ type: 'sellHome', prop: id });
	expect(sold.join('\n')).toMatch(/Sold .+ after the agent and the "omo onile release fee"/);
	s = stateOf();
	expect(s.props).toHaveLength(0);
	expect(s.cash).toBeGreaterThan(cash);
	// the pin's row is gone at once (the API's 60 s cache catches up; test 8 waits it out for Abuja)
	const db = new Database(path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const n = (db.prepare('select count(*) as n from properties pr join players p on p.id = pr.player_id where lower(p.handle) = lower(?)').get(handle) as { n: number }).n;
		expect(n).toBe(0);
	} finally {
		db.close();
	}
});

test('7-8. the map pins: verified owners only, "hide my houses" honoured; the profile strip', async () => {
	// a second signup can wait out the per-IP signup limit, and the pins cache for 60 s: a longer budget
	test.setTimeout(240_000);
	const week = lagosWeek(Date.now());
	const i = listingsFor('abuja', week).findIndex((l) => l.quirk !== 'receiptOnly');
	await ok({ type: 'buyHome', city: 'abuja', week, listing: i });
	const prof = await (await page.request.get(`/u/${handle}/__data.json`)).text();
	expect(prof).toMatch(/abuja\./);
	expect(prof).not.toMatch(/valueNaira|"mark"/);
	// an unverified owner never shows; hiding takes yours off
	const c2 = await ctx.browser()!.newContext();
	await quiet(c2);
	const p2 = await c2.newPage();
	await signup(p2, other, 'abuja');
	devSet(other, 'cash=20000000', 'verify=0');
	const r2 = await p2.request.post('/play?/act', { form: { type: 'buyHome', city: 'abuja', week: String(week), listing: String(i) }, headers: { origin: new URL(p2.url()).origin, 'x-sveltekit-action': 'true' } });
	expect(parse(await r2.text()).error).toBeNull();
	await c2.close();
	await ok({ type: 'houseSettings', hide: 'true' });
	expect(stateOf().hideHouses).toBe(true);
	const db = new Database(path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const rows = db.prepare("select p.handle as handle, pr.hidden as hidden from properties pr join players p on p.id = pr.player_id where pr.city = 'abuja' and lower(p.handle) in (lower(?), lower(?))").all(handle, other) as { handle: string; hidden: number }[];
		expect(rows.find((r) => r.handle === handle)?.hidden).toBe(1);
		expect(rows.find((r) => r.handle === other)?.hidden).toBe(0);
	} finally {
		db.close();
	}
	// the API caches each city for 60 s: if this answer predates the changes above, ask again once the cache has turned
	const pinsOf = async () => (await (await page.request.get('/api/houses?city=abuja')).json()) as { handle: string }[];
	let pins = await pinsOf();
	if (pins.some((x) => x.handle === handle || x.handle === other)) {
		await new Promise((r) => setTimeout(r, 61_000));
		pins = await pinsOf();
	}
	expect(pins.some((x) => x.handle === handle)).toBe(false);
	expect(pins.some((x) => x.handle === other)).toBe(false);
	expect((await page.request.get('/api/houses?city=london')).status()).toBe(404);
	await ok({ type: 'houseSettings', hide: 'false' });
});

test('9. Uncle Bayo: manage, weeks pass, the lawyer finds the skim, the card and the reveal', async () => {
	let s = stateOf();
	const x = s.props[0];
	await ok({ type: 'listHome', prop: x.id, ask: 85, rules: '', manager: 'family' });
	s = stateOf();
	expect(s.props[0].manager).toBe('family');
	// a dishonest uncle; a tenant who pays
	devSet(handle, `cooldowns.secret:bayo:${x.id}=0.2`, 'props.0.listing.nextAt=0');
	await load();
	s = stateOf();
	const a = s.props[0].applicants[0];
	expect(a).toBeTruthy();
	await ok({ type: 'pickTenant', prop: x.id, seed: a.seed });
	// three Saturdays, three Lagos weeks (each its own rent and skim rolls), inside the audit's four weeks
	devSet(handle, 'props.0.units.0.tenant.paidUntil=0', `rentDueAt=${Date.now() - 3 * 7 * 86_400_000 + 1000}`, 'pendingEvent=null');
	await load();
	devSet(handle, 'pendingEvent=null');
	const audit = await ok({ type: 'audit', prop: x.id, how: 'lawyer' });
	expect(audit.join('\n')).toMatch(/UNCLE BAYO SAYS ₦[\d,]+\. THE LAWYER FOUND ₦[\d,]+|found exactly what Uncle Bayo reported/);
	s = stateOf();
	expect(s.letters?.[0]?.kind).toBe('bayo');
	if ((s.letters?.[0]?.bayo?.found ?? 0) > (s.letters?.[0]?.bayo?.said ?? 0)) {
		expect(s.pendingEvent?.key).toBe('bayoReveal');
		const fired = await ok({ type: 'resolveEvent', choice: 'fire' });
		expect(fired.join('\n')).toMatch(/Those Who Remember Where They Came From/);
		expect(stateOf().props[0].manager).toBe('agent');
	}
	// the browser never sees the honesty or the true skims
	const data = await load();
	expect(data).not.toMatch(/secret:/);
	const houses = await (await page.request.get('/play/houses/__data.json')).text();
	expect(houses).not.toMatch(/secret:|honesty|skim/);
	expect(houses).toMatch(/listings/);
});

test('10. the fork: a plan at today\'s rate against a listing and a car', async () => {
	await ok({ type: 'choosePlan', dest: 'uk', route: 'study' });
	const r = await (await page.request.get('/play/japa/__data.json')).text();
	expect(r).toMatch(/Same money\. Choose\./);
});
