import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { devSet, dismissToasts, mobileAudit, recordToasts, ROOT, settle, signup, uniqueHandle } from './helpers';

/**
 * The shared court path at 412 × 915: caught → arrest → bail → court date → plea → verdict, both pleas, legal aid and a
 * private lawyer, an envelope that never works, a missed date, and the phone audit on the court screens. One account.
 */
const SHOTS = path.join(ROOT, '.qa/court');
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: 'default' });

const handle = uniqueHandle('courtU');
let ctx: BrowserContext;
let page: Page;

type State = Record<string, unknown> & { cash: number; savings: number; record: number; energy: number; justice?: Record<string, unknown> | null; detainedUntil: number | null; warrant?: boolean; cooldowns: Record<string, number> };
/** the saved player, straight from the dev server's database (it holds the seed the browser never sees) */
function saved(who = handle): State {
	const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const row = db.prepare('select state from players where lower(handle) = lower(?)').get(who) as { state: string } | undefined;
		return (row ? JSON.parse(row.state) : {}) as State;
	} finally {
		db.close();
	}
}
function ledgerOf(who = handle, n = 12): { id: number; label: string; kind: string; d_cash: number }[] {
	const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const id = (db.prepare('select id from players where lower(handle) = lower(?)').get(who) as { id: number }).id;
		return db.prepare('select id, label, kind, d_cash from ledger where player_id = ? order by id desc limit ?').all(id, n) as { id: number; label: string; kind: string; d_cash: number }[];
	} finally {
		db.close();
	}
}
/** the newest ledger row's id now, and the rows written after it (so an earlier test's rows never answer for this one) */
const ledgerMark = (who = handle) => ledgerOf(who, 1)[0]?.id ?? 0;
const ledgerAfter = (mark: number, who = handle) => ledgerOf(who, 200).filter((l) => l.id > mark);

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
interface Reply {
	error: string | null;
	logs: string[];
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	data: any;
}
/** a POST like an ActForm's, to /play?/act (the same channel the panel uses) */
async function act(form: Record<string, string | number>): Promise<Reply> {
	const f: Record<string, string> = {};
	for (const [k, v] of Object.entries(form)) f[k] = String(v);
	const r = await page.request.post('/play?/act', { form: f, headers: { origin: new URL(page.url()).origin, 'x-sveltekit-action': 'true' } });
	try {
		const res = JSON.parse(await r.text()) as { data?: string };
		const data = unflatten(JSON.parse(res.data ?? '[]') as unknown[]) as Record<string, unknown> | undefined;
		const logs = ((data?.logs as { text: string }[] | undefined) ?? []).map((l) => l.text);
		return { error: typeof data?.error === 'string' ? data.error : null, logs, data: data ?? {} };
	} catch {
		return { error: 'unparsed', logs: [], data: {} };
	}
}
/** a clean slate for the account: no case, rested, rich */
function reset(extra: string[] = []) {
	devSet(handle, 'justice=null', 'warrant=false', 'detainedUntil=null', 'record=0', 'recordAbroad=0', 'energy=100', 'belle=80', 'vibes=70', 'pendingEvent=null', 'shift=null', 'vacationUntil=null', 'cooldowns.adultAt=0', 'at=ojuelegba', 'cash=5000000', 'savings=0', 'skills.hustle=0', ...extra);
}
const justice = () => page.locator('[data-justice]');

/** the map, loaded and quiet */
async function load(url = '/play') {
	await page.goto(url);
	await page.locator('.cityview .scene.ready, .venue-stage[data-ready="true"]').first().waitFor({ timeout: 60_000 }).catch(() => {});
	await settle(page, 1000);
	await recordToasts(page);
	await dismissToasts(page);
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

// ------------------------------------------------------------------ 5 an old crime goes to court
test('5. an old crime (pickpocket), when caught, is an arrest, bail, a court date and a verdict: no instant fine', async () => {
	test.setTimeout(300_000);
	reset();
	let caught: Reply | null = null;
	let before = saved();
	for (let i = 0; i < 40 && !caught; i++) {
		if (i % 6 === 0) reset();
		before = saved();
		const r = await act({ type: 'steal', key: 'pickpocket', at: 'ojuelegba' });
		if (r.error) throw new Error(`steal refused: ${r.error}`);
		if (r.logs.some((l) => /Caught/.test(l))) caught = r;
	}
	expect(caught, 'caught within 40 pickpockets (at least 25 % each)').toBeTruthy();
	const s = saved();
	// the old path (instant fine, record, a few hours) is gone: a case, a night in the cell, a court date, no record yet
	expect(s.justice?.crime).toBe('pickpocket');
	expect(s.justice?.stage).toBe('cell');
	expect(s.record).toBe(0);
	expect(s.detainedUntil).toBeGreaterThan(Date.now());
	expect(Number((s.justice as { courtAt: number }).courtAt)).toBeGreaterThan(Date.now());
	expect(ledgerOf().some((l) => /Police fine/.test(l.label))).toBe(false);
	expect(caught!.logs.join(' ')).toMatch(/court on/i);
	void before;
	await load('/play');
	await expect(justice()).toBeVisible({ timeout: 20_000 });
	await expect(justice()).toContainText('pickpocketing');
	await expect(justice()).toContainText('Bail');
	// pay bail: out of the cell, waiting for court outside, passport held
	const mark5 = ledgerMark();
	const cash0 = saved().cash;
	await justice().locator('[data-pay-bail]').click();
	await expect.poll(() => saved().justice?.stage, { timeout: 15_000 }).toBe('bail');
	const afterBail = saved();
	expect(afterBail.cash).toBeLessThan(cash0);
	expect(ledgerAfter(mark5).some((l) => /Bail \(held until court\)/.test(l.label))).toBe(true);
	expect(afterBail.detainedUntil == null || afterBail.detainedUntil <= Date.now() + 1000).toBe(true);
	await expect(justice()).toHaveAttribute('data-stage', 'bail');
	await expect(justice()).toContainText('Held by the court');
	await page.screenshot({ path: path.join(SHOTS, '07-on-bail-412.png') });
	await justice().locator('[data-close]').click();
	await expect(page.locator('[data-justice-card]')).toContainText('On bail');
	// no new crime on bail, and the passport is held (the Japa desk says so, the server refuses)
	// an arrest takes you to the city's police station (gc C); walk back to the market first, so it is the court that refuses
	devSet(handle, 'at=ojuelegba');
	const crime = await act({ type: 'steal', key: 'pickpocket', at: 'ojuelegba' });
	expect(crime.error).toMatch(/court case/i);
	const flight = await act({ type: 'applyPassport' });
	expect(flight.error).toMatch(/passport is with the court/i);
	await page.goto('/play/japa');
	await expect(page.locator('[data-passport-held]').first()).toBeVisible();
	await page.screenshot({ path: path.join(SHOTS, '08-japa-passport-held-412.png') });
	// the court date arrives: the court screen, a plea, a verdict (guilty plea: certain, shorter), jail and the record
	devSet(handle, `justice.courtAt=${Date.now() - 1000}`);
	await load('/play');
	await expect(justice()).toBeVisible({ timeout: 20_000 });
	await expect(justice()).toHaveAttribute('data-stage', 'court');
	await expect(justice().locator('[data-evidence]')).toContainText('against you');
	await expect(justice().locator('[data-if-guilty]')).toContainText('Jail');
	await page.screenshot({ path: path.join(SHOTS, '09-court-412.png') });
	await justice().locator('[data-plea="guilty"]').check();
	await expect(justice().locator('[data-defence="lawyer"]')).toBeDisabled();
	await justice().locator('[data-enter-plea]').click();
	await expect(justice().locator('[data-verdict]')).toHaveAttribute('data-verdict', 'guilty', { timeout: 20_000 });
	await page.screenshot({ path: path.join(SHOTS, '10-verdict-guilty-412.png') });
	const jailed = saved();
	expect(jailed.justice?.stage).toBe('jail');
	expect(jailed.justice?.verdict).toBe('guilty');
	expect(jailed.record).toBe(1);
	expect(Number(jailed.detainedUntil)).toBeGreaterThan(Date.now());
	// the bail came back, the fine went out
	const led = ledgerAfter(mark5);
	expect(led.some((l) => /Bail returned/.test(l.label))).toBe(true);
	expect(led.some((l) => /^Fine: /.test(l.label))).toBe(true);
	await justice().locator('[data-verdict-ok]').click();
	// jail: the countdown and the few things you can do inside
	devSet(handle, `justice.jailUntil=${Date.now() + 400_000}`, `detainedUntil=${Date.now() + 400_000}`);
	await load('/play');
	// the screen opened once for this stage; the map's card brings it back
	await expect(page.locator('[data-justice-card]')).toContainText('Jail');
	await page.locator('[data-justice-open]').click();
	await expect(justice()).toBeVisible({ timeout: 20_000 });
	await expect(justice()).toHaveAttribute('data-stage', 'jail');
	await expect(justice().locator('[data-clock]')).toBeVisible();
	await expect(justice()).toContainText('No work, no travel, no shopping');
	await expect(justice().locator('[data-jail-act]')).toHaveCount(4);
	await page.screenshot({ path: path.join(SHOTS, '11-jail-412.png') });
	const vibes0 = Number(saved().vibes);
	await justice().locator('[data-jail-act="exercise"]').click();
	await expect(justice().locator('[data-jail-line]')).not.toHaveText('', { timeout: 15_000 });
	// the warders keep a schedule: the action's cooldown is on the saved player
	expect(Number(saved().cooldowns['jail:exercise'])).toBeGreaterThan(0);
	expect(Number(saved().vibes)).toBeGreaterThanOrEqual(vibes0);
	// nothing else runs in jail: a shift, a purchase, a crime
	const work = await act({ type: 'work' });
	expect(work.error).toBeTruthy();
	reset();
});

// ------------------------------------------------------------------ 6 the pleas, the defences, the envelope
/** a court-stage case, crafted: the court date 1 s ago, the evidence mild (a lawyer can win it) */
function craftCourt(o: Record<string, unknown> = {}, extra: string[] = []) {
	const now = Date.now();
	const c = { crime: 'pickpocket', charge: 'pickpocketing', abroad: false, tier: 1, priors: 0, tookMinor: 0, cur: 'NGN', baseJailDays: 3, baseFine: 2_000_000, at: now - 20_000, stage: 'court', courtAt: now - 1000, bail: { amount: 2_000_000, cur: 'NGN', offered: true, paid: false }, ...o };
	devSet(handle, `justice=json:${JSON.stringify(c)}`, 'detainedUntil=null', ...extra);
}

test('6a. court: a private lawyer is paid up front; not guilty releases you with no record, guilty jails you', async () => {
	test.setTimeout(300_000);
	let walked = false;
	let guiltyOnce = false;
	for (let i = 0; i < 14 && !walked; i++) {
		reset();
		craftCourt();
		await load('/play');
		await expect(justice()).toBeVisible({ timeout: 20_000 });
		await expect(justice()).toHaveAttribute('data-stage', 'court');
		if (i === 0) {
			await expect(justice().locator('[data-defence="lawyer"]')).toBeVisible();
			await page.screenshot({ path: path.join(SHOTS, '12-court-lawyer-412.png') });
		}
		await justice().locator('[data-plea="notGuilty"]').check();
		await justice().locator('[data-defence="lawyer"]').check();
		const cash0 = saved().cash;
		const mark6 = ledgerMark();
		await justice().locator('[data-enter-plea]').click();
		const v = justice().locator('[data-verdict]');
		await expect(v).toBeVisible({ timeout: 20_000 });
		// the lawyer's fee went out up front, whichever way it went
		expect(ledgerAfter(mark6).some((l) => l.label === 'Private lawyer' && l.d_cash < 0)).toBe(true);
		expect(saved().cash).toBeLessThan(cash0 + 1);
		if ((await v.getAttribute('data-verdict')) === 'notGuilty') {
			await page.screenshot({ path: path.join(SHOTS, '13-verdict-not-guilty-412.png') });
			const s = saved();
			expect(s.justice ?? null).toBeNull();
			expect(s.record, 'no record after a not-guilty').toBe(0);
			expect(Number(s.detainedUntil ?? 0)).toBeLessThanOrEqual(Date.now() + 1000);
			walked = true;
		} else {
			guiltyOnce = true;
			expect(saved().record).toBe(1);
		}
	}
	expect(walked, 'not guilty at least once in 14 cases with a lawyer (35 % to be convicted)').toBe(true);
	void guiltyOnce;
});

test('6b. court: free legal aid is free; the envelope never works and adds a charge; a guilty plea jails you for the shorter term', async () => {
	test.setTimeout(240_000);
	// legal aid + guilty plea: no lawyer row, jail days are the guilty-plea term, one record
	reset();
	craftCourt({ priors: 0, baseJailDays: 10 });
	const cash0 = saved().cash;
	const mark6b = ledgerMark();
	const r = await act({ type: 'court', plea: 'guilty', defence: 'legalAid' });
	expect(r.error).toBeNull();
	expect(r.logs.join(' ')).toMatch(/GUILTY/);
	let s = saved();
	expect(s.justice?.stage).toBe('jail');
	expect(s.justice?.jailDays).toBe(3); // 10 days × the guilty-plea 60 % is 6, and the cap is 3 days
	expect(s.record).toBe(1);
	expect(ledgerAfter(mark6b).some((l) => l.label === 'Private lawyer')).toBe(false);
	expect(s.cash).toBeLessThan(cash0);
	// an envelope: it never works, it is on the charge sheet, and the verdict is more likely guilty (certain with the plea)
	reset();
	craftCourt();
	const b = await act({ type: 'court', plea: 'notGuilty', defence: 'legalAid', bribe: 1 });
	expect(b.error).toBeNull();
	expect(b.logs.join(' ')).toMatch(/envelope|Bribery/i);
	s = saved();
	expect(s.justice === null || (s.justice as { bribed?: boolean }).bribed === true).toBe(true);
	// a court date not yet reached: refused
	reset();
	craftCourt({ courtAt: Date.now() + 600_000, stage: 'bail', bail: { amount: 2_000_000, cur: 'NGN', offered: true, paid: true } });
	const early = await act({ type: 'court', plea: 'guilty', defence: 'legalAid' });
	expect(early.error).toMatch(/court date|chambers/i);
	// the envelope's own words are on the court screen, off by default
	reset();
	craftCourt();
	await load('/play');
	await expect(justice()).toBeVisible({ timeout: 20_000 });
	await expect(justice().locator('[data-bribe]')).not.toBeChecked();
	await expect(justice()).toContainText('It never works');
	reset();
});

test('6c. bail: scaled by priors and refused for a repeat serious charge; a missed court date forfeits it and puts a warrant out', async () => {
	test.setTimeout(240_000);
	// no bail: the cell screen says so and offers no button
	reset();
	devSet(handle, `justice=json:${JSON.stringify({ crime: 'posScam', charge: 'POS fraud', abroad: false, tier: 3, priors: 1, tookMinor: 0, cur: 'NGN', baseJailDays: 21, baseFine: 25_000_000, at: Date.now() - 1000, stage: 'cell', courtAt: Date.now() + 120_000, bail: { amount: 37_500_000, cur: 'NGN', offered: false, paid: false } })}`, `detainedUntil=${Date.now() + 120_000}`, 'record=1');
	await load('/play');
	await expect(justice()).toBeVisible({ timeout: 20_000 });
	await expect(justice().locator('[data-no-bail]')).toContainText('No bail');
	await expect(justice().locator('[data-pay-bail]')).toHaveCount(0);
	await page.screenshot({ path: path.join(SHOTS, '14-no-bail-412.png') });
	const refused = await act({ type: 'payBail' });
	expect(refused.error).toMatch(/refused|bail/i);
	// cannot afford it: the button says so, and the server refuses
	reset(['cash=100', 'savings=0']);
	devSet(handle, `justice=json:${JSON.stringify({ crime: 'posScam', charge: 'POS fraud', abroad: false, tier: 1, priors: 0, tookMinor: 0, cur: 'NGN', baseJailDays: 7, baseFine: 6_000_000, at: Date.now() - 1000, stage: 'cell', courtAt: Date.now() + 120_000, bail: { amount: 6_000_000, cur: 'NGN', offered: true, paid: false } })}`, `detainedUntil=${Date.now() + 100_000}`);
	await load('/play');
	await expect(justice().locator('[data-pay-bail]')).toBeDisabled({ timeout: 20_000 });
	await expect(justice().locator('[data-pay-bail]')).toContainText('cannot raise');
	const poor = await act({ type: 'payBail' });
	expect(poor.error).toMatch(/cannot raise/i);
	// a missed court date: bail paid, the date passes beyond the grace → forfeited, a warrant, passport frozen
	reset();
	devSet(handle, `justice=json:${JSON.stringify({ crime: 'pickpocket', charge: 'pickpocketing', abroad: false, tier: 1, priors: 0, tookMinor: 0, cur: 'NGN', baseJailDays: 3, baseFine: 2_000_000, at: Date.now() - 400_000, stage: 'bail', courtAt: Date.now() - 300_000, bail: { amount: 2_000_000, cur: 'NGN', offered: true, paid: true } })}`, 'detainedUntil=null');
	await load('/play');
	await expect.poll(() => saved().warrant, { timeout: 20_000 }).toBe(true);
	expect(saved().justice ?? null).toBeNull();
	await expect(page.locator('[data-justice-card]')).toContainText('Wanted');
	await page.screenshot({ path: path.join(SHOTS, '15-warrant-412.png') });
	const f = await act({ type: 'applyPassport' });
	expect(f.error).toMatch(/passport is with the court/i);
	reset();
});

test('8d. the justice screens pass the phone audit too (cell, court, jail) and the HUD counts the case down', async () => {
	test.setTimeout(240_000);
	const now = Date.now();
	const base = { crime: 'posScam', charge: 'POS fraud', abroad: false, tier: 3, priors: 0, tookMinor: 9_000_000, cur: 'NGN', baseJailDays: 21, baseFine: 25_000_000, at: now - 1000, bail: { amount: 25_000_000, cur: 'NGN', offered: true, paid: false } };
	const stages: { stage: string; extra: Record<string, unknown>; det: number | null }[] = [
		{ stage: 'cell', extra: { courtAt: now + 300_000 }, det: now + 200_000 },
		{ stage: 'court', extra: { courtAt: now - 1000 }, det: null },
		{ stage: 'jail', extra: { courtAt: now - 5000, verdict: 'guilty', plea: 'guilty', defence: 'legalAid', jailDays: 12, jailUntil: now + 600_000 }, det: now + 600_000 }
	];
	for (const s of stages) {
		reset();
		devSet(handle, `justice=json:${JSON.stringify({ ...base, stage: s.stage, ...s.extra })}`, `detainedUntil=${s.det}`);
		await load('/play');
		await expect(justice()).toBeVisible({ timeout: 20_000 });
		await expect(justice()).toHaveAttribute('data-stage', s.stage);
		const a = await mobileAudit(page);
		expect(a.scrollW, `${s.stage}: sideways scroll`).toBeLessThanOrEqual(a.innerW);
		expect(a.small, `${s.stage}: controls under 44 px`).toEqual([]);
		expect(a.clipped, `${s.stage}: clipped text`).toEqual([]);
		// the HUD's own line counts the stage down
		await expect(page.locator('.hud')).toContainText(/Police cell|Court|Jail/);
		await page.screenshot({ path: path.join(SHOTS, `19-${s.stage}-audit-412.png`) });
	}
	// at 900 px the screens still sit between the HUD and the nav, readable
	await page.setViewportSize({ width: 900, height: 1000 });
	await page.screenshot({ path: path.join(SHOTS, '20-jail-900.png') });
	await page.setViewportSize({ width: 412, height: 915 });
	reset();
});
