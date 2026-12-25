import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { devSet, dismissToasts, recordToasts, ROOT, settle, signup, uniqueHandle } from './helpers';
import { POLICE_LOT_IDS } from '../../src/lib/game/policeLots.ts';

/**
 * THE SHADY APP and the POLICE STATION (gc C, 15 Oct), at 412 x 915. One shadyC_ account for the file.
 *
 *  1  the 🕶️ Shady app lists the crimes of the city, each with where, the pay band, the odds, the energy
 *     and a Go that opens the place card; a plain warning that crime leads to court and maybe jail
 *  2  18+: the age question in the app (the existing "Answer the age question"), answered it opens; under 18 it stays shut
 *  3  a police station in every city (Lagos, London and Houston named in the brief), always open, with its five desk options
 *  4  the station on the map: its place list has the desk; hand yourself in clears a warrant into the court path
 *     (a night in the cell, a court date, bail allowed again), bail can then be paid, the passport comes back with no case
 */
const SHOTS = path.join(ROOT, '.qa/gc/C/shots');
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: 'default' });

const handle = uniqueHandle('shadyC');
let ctx: BrowserContext;
let page: Page;
const LAGOS_STATION = POLICE_LOT_IDS.lagos;

type State = Record<string, unknown> & { cash: number; savings: number; record: number; at: string; warrant?: boolean; warrantCase?: unknown; justice?: { stage: string; charge: string; courtAt: number; bail: { offered: boolean; paid: boolean; amount: number } } | null; cooldowns: Record<string, number | null>; detainedUntil: number | null };
/** the saved player, straight from the dev server's database */
function saved(who = handle): State {
	const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const row = db.prepare('select state from players where lower(handle) = lower(?)').get(who) as { state: string } | undefined;
		return (row ? JSON.parse(row.state) : {}) as State;
	} finally {
		db.close();
	}
}
/** a devalue-flattened ActionResult's data, resolved: refs are indexes into one flat array */
function unflatten(arr: unknown[], i = 0, seen = new Map<number, unknown>()): unknown {
	if (i < 0) return undefined;
	if (seen.has(i)) return seen.get(i);
	const v = arr[i];
	if (Array.isArray(v)) {
		if (typeof v[0] === 'string') return v;
		const out: unknown[] = [];
		seen.set(i, out);
		for (const k of v as number[]) out.push(unflatten(arr, k, seen));
		return out;
	}
	if (v && typeof v === 'object') {
		const out: Record<string, unknown> = {};
		seen.set(i, out);
		for (const [k, ref] of Object.entries(v as Record<string, number>)) out[k] = unflatten(arr, ref, seen);
		return out;
	}
	return v;
}
/** a POST like an ActForm's, to /play?/act */
async function act(form: Record<string, string | number>): Promise<{ error: string | null; logs: string[] }> {
	const f: Record<string, string> = {};
	for (const [k, v] of Object.entries(form)) f[k] = String(v);
	const r = await page.request.post('/play?/act', { form: f, headers: { origin: new URL(page.url()).origin, 'x-sveltekit-action': 'true' } });
	try {
		const res = JSON.parse(await r.text()) as { data?: string };
		const data = unflatten(JSON.parse(res.data ?? '[]') as unknown[]) as Record<string, unknown> | undefined;
		const logs = ((data?.logs as { text: string }[] | undefined) ?? []).map((l) => l.text);
		return { error: typeof data?.error === 'string' ? data.error : null, logs };
	} catch {
		return { error: 'unparsed', logs: [] };
	}
}
const WARRANT_CASE = 'warrantCase=json:{"crime":"pickpocket","charge":"pickpocketing","abroad":false,"tier":1,"tookMinor":0,"cur":"NGN","baseJailDays":3,"baseFine":4000000}';
/** a clean slate: adult, no case, no warrant, rested, rich, standing at Ojuelegba (a crime spot) */
function reset(extra: string[] = []) {
	devSet(handle, 'justice=null', 'warrant=false', 'warrantCase=null', 'detainedUntil=null', 'record=0', 'recordAbroad=0', 'energy=100', 'belle=80', 'vibes=70', 'pendingEvent=null', 'shift=null', 'vacationUntil=null', 'cooldowns.adultAt=0', 'cooldowns.policeReport=0', 'at=ojuelegba', 'cash=5000000', 'savings=0', ...extra);
}
async function load(url = '/play') {
	await page.goto(url);
	await page.locator('.cityview .scene.ready, .venue-stage[data-ready="true"]').first().waitFor({ timeout: 60_000 }).catch(() => {});
	await settle(page, 1000);
	await recordToasts(page);
	await dismissToasts(page);
}
/** the phone open on the Shady app */
async function openShady() {
	await page.locator('.nav').getByRole('link', { name: /Phone/ }).click();
	await expect(page.locator('.phone')).toBeVisible();
	// the phone keeps the screen it was left on: when it reopens on Shady the tile is not there to tap
	const tile = page.locator('.phone').getByRole('button', { name: /Shady/ });
	if (await tile.isVisible().catch(() => false)) await tile.click();
	await expect(page.locator('[data-shady]')).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
	page = await ctx.newPage();
	await signup(page, handle, 'lagos');
	reset(['verify=1']);
});
test.afterAll(async () => {
	await ctx?.close();
});

// ------------------------------------------------------------------ 1 the Shady app
test('1. Shady lists the crimes with where, pay, odds, energy and a Go; the warning is plain', async () => {
	test.setTimeout(180_000);
	reset();
	await load('/play');
	await openShady();
	const app = page.locator('[data-shady]');
	await expect(app).toHaveAttribute('data-gate', 'ok');
	// the warning: crime leads to court and maybe jail
	await expect(app.locator('[data-shady-warning]')).toContainText(/court/i);
	await expect(app.locator('[data-shady-warning]')).toContainText(/jail/i);
	// the street crimes of Lagos
	for (const id of ['crime:pickpocket', 'crime:posScam', 'crime:phoneSnatch']) {
		const row = app.locator(`[data-shady-row="${id}"]`);
		await expect(row, id).toBeVisible();
		await expect(row.locator('[data-shady-go]').first(), `${id} has a Go`).toBeVisible();
		await expect(row.locator('[data-shady-risk]')).toContainText(/\d+ % caught/);
		await expect(row).toContainText(/−\d+⚡/);
		await expect(row).toContainText('📍');
	}
	// the pay band and the odds are the spot's own
	await expect(app.locator('[data-shady-row="crime:pickpocket"]')).toContainText('₦4,000 to ₦35,000');
	// the police station is one tap away too
	await expect(app.locator('[data-shady-station]')).toContainText('Police Station');
	await page.screenshot({ path: path.join(SHOTS, '01-shady-412.png') });
	// Go closes the phone and opens that place's card (its Go takes you there)
	const go = app.locator('[data-shady-row="crime:pickpocket"] [data-shady-go]').first();
	const target = await go.getAttribute('data-shady-go');
	expect(target).toBeTruthy();
	await go.click();
	await expect(page.locator('.phone')).toHaveCount(0);
	await expect(page).toHaveURL(new RegExp(`open=${target}`));
});

// ------------------------------------------------------------------ 2 the age gate
test('2. 18+: the age question stands in the way until it is answered; under 18 the list stays shut', async () => {
	test.setTimeout(180_000);
	reset(['cooldowns.adultAt=null']);
	await load('/play');
	await openShady();
	const app = page.locator('[data-shady]');
	await expect(app).toHaveAttribute('data-gate', 'ask');
	await expect(app.locator('[data-shady-row]')).toHaveCount(0);
	await expect(app.locator('[data-shady-warning]')).toBeVisible();
	const ask = app.getByRole('button', { name: 'Answer the age question' });
	await expect(ask).toBeVisible();
	await page.screenshot({ path: path.join(SHOTS, '02-shady-age-412.png') });
	await ask.click();
	// the existing age sheet; answering as an adult opens the list
	const sheet = page.locator('[data-age-sheet]');
	await expect(sheet).toBeVisible();
	await sheet.locator('input[name="year"]').fill('1990');
	await sheet.getByRole('button', { name: /^Save/ }).click();
	await expect(sheet).toBeHidden({ timeout: 20_000 });
	expect(typeof saved().cooldowns.adultAt).toBe('number');
	await openShady();
	await expect(page.locator('[data-shady]')).toHaveAttribute('data-gate', 'ok');
	await expect(page.locator('[data-shady-row="crime:pickpocket"]')).toBeVisible();
	// under 18: answered, and still shut
	devSet(handle, `cooldowns.adultAt=${Date.now() + 5 * 365 * 24 * 3_600_000}`);
	await load('/play');
	await openShady();
	await expect(page.locator('[data-shady]')).toHaveAttribute('data-gate', 'minor');
	await expect(page.locator('[data-shady-minor]')).toContainText('Not for under 18s');
	await expect(page.locator('[data-shady-row]')).toHaveCount(0);
	await expect(page.locator('[data-shady]').getByRole('button', { name: 'Answer the age question' })).toHaveCount(0);
});

// ------------------------------------------------------------------ 3 a station in every city
test('3. a police station in Lagos, London, Houston (and the rest), open all hours, with the desk and its five options', async () => {
	test.setTimeout(240_000);
	// the pure rules (scripts/police-rules.ts, tsx: the lot registry is JSON the test runner cannot import): six stations, named,
	// always open, a counter hall with the desk's five options, the registry untouched, the desk's actions, arrests, Shady
	const out = execFileSync('pnpm', ['tsx', 'scripts/police-rules.ts'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	expect(out).not.toMatch(/^FAIL/m);
	expect(out).toContain('police-rules: all checks passed');
	for (const city of ['lagos', 'london', 'houston']) {
		expect(out, `${city}: a station`).toContain(`${city}: ${POLICE_LOT_IDS[city as 'lagos' | 'london' | 'houston']} is a lot of category police`);
		expect(out, `${city}: its five options`).toContain(`${city}: the desk spot has the five options`);
		expect(out, `${city}: open all hours`).toContain(`${city}: open at every hour of the week`);
	}
});

test('3b. the station on the map: a front-desk spot and the desk in the place list (Lagos)', async () => {
	test.setTimeout(180_000);
	reset([`at=${LAGOS_STATION}`]);
	await load(`/play?open=${LAGOS_STATION}`);
	const stage = page.locator('.venue-stage');
	await expect(stage).toBeVisible({ timeout: 30_000 });
	const chip = stage.locator('.chips .pill[data-spot="widget:police"]');
	await expect(chip).toBeVisible();
	await chip.click();
	const card = stage.locator('.popover');
	await expect(card).toBeVisible();
	for (const l of ['Check my case', 'Pay bail', 'Hand yourself in', 'Collect passport', 'Report a crime']) await expect(card).toContainText(l);
	await page.screenshot({ path: path.join(SHOTS, '03-station-spot-412.png') });
	await card.getByRole('button', { name: 'Close the options' }).click();
	await stage.locator('.handle').click();
	const desk = stage.locator('[data-police-desk]');
	await expect(desk).toBeVisible();
	await expect(desk).toContainText('Police desk');
	for (const k of ['case', 'bail', 'handIn', 'collect', 'report']) await expect(desk.locator(`[data-police-op="${k}"]`)).toBeVisible();
	await desk.scrollIntoViewIfNeeded();
	await page.screenshot({ path: path.join(SHOTS, '04-station-list-412.png') });
});

// ------------------------------------------------------------------ 4 the desk's actions
test('4. hand yourself in clears a warrant into the court path: a night in the cell, a court date, bail allowed again', async () => {
	test.setTimeout(180_000);
	reset([`at=${LAGOS_STATION}`, 'warrant=true', WARRANT_CASE, 'passport=none']);
	await load('/play');
	expect(saved().warrant).toBe(true);
	// not allowed away from the station: the engine sends you there first
	const cash0 = saved().cash;
	const r = await act({ type: 'police', op: 'handIn', at: LAGOS_STATION });
	expect(r.error, 'hand in').toBeNull();
	expect(r.logs.join(' ')).toMatch(/handed yourself in/i);
	const s = saved();
	expect(s.warrant, 'the warrant is cleared').toBeFalsy();
	expect(s.warrantCase ?? null, 'and the kept case with it').toBeNull();
	expect(s.justice, 'a case is open').toBeTruthy();
	expect(s.justice!.stage, 'the court path starts in the cell').toBe('cell');
	expect(s.justice!.charge).toBe('pickpocketing');
	expect(s.justice!.bail.offered, 'bail is allowed again').toBe(true);
	expect(s.justice!.courtAt, 'a court date is set').toBeGreaterThan(Date.now());
	expect(s.cash, 'a small extra fine was paid').toBeLessThan(cash0);
	expect(s.cash, 'a small one').toBeGreaterThan(cash0 - 4_000_000);
	expect(s.record, 'no record until a guilty verdict').toBe(0);
	expect(s.at, 'held at the station').toBe(LAGOS_STATION);
	// the desk's bail works from the cell and moves the case to "on bail"
	const b = await act({ type: 'payBail' });
	expect(b.error, 'pay bail').toBeNull();
	expect(saved().justice!.stage).toBe('bail');
	// with a case open the passport stays at the court
	const c = await act({ type: 'police', op: 'collect', at: LAGOS_STATION });
	expect(c.error ?? '').toMatch(/case is still open/i);
	// a second hand-in with nothing to hand in is refused
	const h = await act({ type: 'police', op: 'handIn', at: LAGOS_STATION });
	expect(h.error ?? '').toMatch(/no warrant|already have a case/i);
	await page.screenshot({ path: path.join(SHOTS, '05-after-hand-in-412.png') });
});

test('4b. an older warrant with no kept case still has a way out; the passport comes back when nothing is open; a report is flavour only', async () => {
	test.setTimeout(180_000);
	reset([`at=${LAGOS_STATION}`, 'warrant=true', 'warrantCase=null']);
	await load('/play');
	// a warrant blocks the collect
	const blocked = await act({ type: 'police', op: 'collect', at: LAGOS_STATION });
	expect(blocked.error ?? '').toMatch(/warrant/i);
	const r = await act({ type: 'police', op: 'handIn', at: LAGOS_STATION });
	expect(r.error, 'hand in without a kept case').toBeNull();
	const s = saved();
	expect(s.warrant).toBeFalsy();
	expect(s.justice?.stage).toBe('cell');
	expect(s.justice?.bail.offered).toBe(true);
	// no case, no warrant: collect works; report is free flavour
	reset([`at=${LAGOS_STATION}`]);
	const col = await act({ type: 'police', op: 'collect', at: LAGOS_STATION });
	expect(col.error, 'collect with nothing open').toBeNull();
	expect(col.logs.join(' ')).toMatch(/passport|drawer/i);
	const cash = saved().cash;
	const rep = await act({ type: 'police', op: 'report', at: LAGOS_STATION });
	expect(rep.error, 'report').toBeNull();
	expect(saved().cash, 'a report costs and pays nothing').toBe(cash);
	const again = await act({ type: 'police', op: 'report', at: LAGOS_STATION });
	expect(again.error ?? '', 'one report an hour').toMatch(/moment ago|made a report/i);
});

test('4c. the desk in the place list: hand yourself in, in the UI, with the two-tap confirm', async () => {
	test.setTimeout(180_000);
	reset([`at=${LAGOS_STATION}`, 'warrant=true', WARRANT_CASE]);
	await load(`/play?open=${LAGOS_STATION}`);
	const stage = page.locator('.venue-stage');
	await expect(stage).toBeVisible({ timeout: 30_000 });
	await stage.locator('.handle').click();
	const desk = stage.locator('[data-police-desk]');
	await expect(desk).toBeVisible();
	const hand = desk.locator('[data-police-op="handIn"] button');
	await expect(hand).toContainText('Hand myself in');
	await expect(hand).toBeEnabled();
	await expect(desk.locator('[data-police-op="collect"] [data-police-why]')).toContainText(/warrant/i);
	await hand.click();
	await expect(hand).toContainText(/Hand yourself in\?/);
	await hand.click();
	await expect.poll(() => saved().justice?.stage ?? null, { timeout: 20_000 }).toBe('cell');
	expect(saved().warrant).toBeFalsy();
	// the court path is on screen: the cell screen, with bail
	await expect(page.locator('[data-justice]')).toBeVisible({ timeout: 20_000 });
	await expect(page.locator('[data-bail]')).toBeVisible();
	await page.screenshot({ path: path.join(SHOTS, '06-cell-after-hand-in-412.png') });
});
