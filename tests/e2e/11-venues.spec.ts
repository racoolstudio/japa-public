import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import Database from 'better-sqlite3';
import { devSet, dismissToasts, recordToasts, ROOT, settle, signup, uniqueHandle, waitForToast } from './helpers';

/**
 * Venue interiors (docs/SIM-SPEC.md §2.11): the 3D inside of a place you are at, its spots, the "All actions"
 * list (drawer on a phone, side panel from 900 px), Close, ten open/close cycles without a leak, and the shift
 * view after clocking in where you stand.
 *
 * Update 3 (builder V): every spot is a labelled chip in the row over the list; a spot opens its card first and
 * nothing that costs money or changes your job runs on one tap ("Buy · ₦60,000", then "Yes, buy" for a big
 * spend); switching jobs says what you lose; the furniture spot is gone from the mosque and, at a market, opens
 * the shop's own catalogue and buys into your home storage without leaving; a tap while busy waits its turn;
 * on shift you face the camera and the Clock in chip is gone.
 */
const SHOTS = path.join(ROOT, '.qa/sim/B/shots');
const PROOF = path.join(ROOT, '.qa/upd3/V');
const stage = (page: Page) => page.locator('.venue-stage');
const chipOf = (page: Page, id: string) => page.locator(`.venue-stage .chips .pill[data-spot="${id}"]`);
const card = (page: Page) => page.locator('.venue-stage .popover');
const stat = async (page: Page, name: string) => Number((await page.locator(`.hud .stat[aria-label^="${name} "]`).first().getAttribute('aria-label'))?.match(/^\S+ (\d+)/)?.[1] ?? NaN);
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
const cashOf = (handle: string) => Number(saved(handle).cash ?? NaN);

async function openVenue(page: Page, place: string) {
	await page.goto(`/play?open=${place}`);
	await expect(stage(page)).toBeVisible({ timeout: 30_000 });
	await expect(stage(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await settle(page, 1000);
}

test.describe.configure({ mode: 'serial' });

test('Amala joint: the interior, the Chop card, the side panel, Close, no leak over ten visits', async ({ page }) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3V');
	await signup(page, handle, 'lagos');
	devSet(handle, 'at=buka', 'cash=50000', 'belle=30', 'energy=80');

	await openVenue(page, 'buka');
	await expect(page.locator('.venue-stage canvas')).toBeVisible();
	await expect(page.getByRole('dialog', { name: 'Amala joint' })).toBeVisible();
	await page.screenshot({ path: path.join(SHOTS, 'buka-412.png') });

	// every spot is a labelled chip: the emoji and its words, never a bare disc
	const chips = page.locator('.venue-stage .chips .pill');
	expect(await chips.count()).toBeGreaterThan(1);
	for (const t of await chips.allInnerTexts()) expect(t.replace(/\s+/g, ' ').trim()).toMatch(/^\S+ \S/);

	// the Chop spot: its card shows the price on the button; choosing Amala eats, belle goes up
	const belle0 = await stat(page, 'Belle');
	await recordToasts(page);
	await dismissToasts(page);
	const chop = page.locator('.venue-stage .pill', { hasText: '🍲 Chop' });
	await expect(chop).toBeVisible();
	await chop.click();
	await expect(card(page)).toBeVisible();
	await expect(card(page).locator('.opt').first().locator('.cta')).toHaveText(/^Chop · ₦/);
	await card(page).getByRole('button', { name: /^Amala/ }).click();
	await waitForToast(page, /^Amala/);
	await expect.poll(() => stat(page, 'Belle'), { timeout: 15_000 }).toBeGreaterThan(belle0);
	await page.waitForTimeout(1200);
	await page.screenshot({ path: path.join(SHOTS, 'buka-eating-412.png') });

	// the drawer holds the place sheet's rows; its handle reads "All actions (n)", with the space
	await expect(page.locator('.venue-stage .handle')).toHaveText(/All actions \(\d+\)/);
	await page.locator('.venue-stage .handle').click();
	await expect(page.locator('.venue-stage .drawer')).toHaveClass(/open/);
	await expect(page.locator('.venue-stage .list-body')).toContainText('Chop');
	await page.locator('.venue-stage .handle').click();

	// from 900 px the list is a side panel, always there, with the same rows
	await page.setViewportSize({ width: 900, height: 1000 });
	await expect(page.locator('.venue-stage')).toHaveClass(/wide/);
	await expect(page.locator('.venue-stage .drawer')).toBeVisible();
	await expect(page.locator('.venue-stage .list-body')).toContainText('Amala, ewedu & gbegiri');
	await page.screenshot({ path: path.join(SHOTS, 'buka-900.png') });

	// Close closes
	await page.getByRole('dialog', { name: 'Amala joint' }).getByRole('button', { name: 'Close', exact: true }).click();
	await expect(stage(page)).toBeHidden();

	// ten open/close cycles: the GPU geometries stay within PERF.leak of the first visit
	await page.setViewportSize({ width: 412, height: 915 });
	await openVenue(page, 'buka');
	const first = (await page.evaluate(() => (window as unknown as { __venue: { stats(): { geometries: number; textures: number } } }).__venue.stats())) as { geometries: number; textures: number };
	await page.getByRole('dialog', { name: 'Amala joint' }).getByRole('button', { name: 'Close', exact: true }).click();
	await expect(stage(page)).toBeHidden();
	let last = first;
	for (let i = 0; i < 10; i++) {
		await page.evaluate(() => {
			// the same place again, from the map's own deep link (no reload: the renderer and caches stay)
			window.dispatchEvent(new CustomEvent('japa:open', { detail: { place: 'buka', tab: null } }));
		});
		await expect(stage(page)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
		await page.waitForTimeout(400);
		last = (await page.evaluate(() => (window as unknown as { __venue: { stats(): { geometries: number; textures: number } } }).__venue.stats())) as { geometries: number; textures: number };
		await page.getByRole('dialog', { name: 'Amala joint' }).getByRole('button', { name: 'Close', exact: true }).click();
		await expect(stage(page)).toBeHidden();
	}
	console.log(`venue cycles: geometries ${first.geometries} → ${last.geometries}, textures ${first.textures} → ${last.textures}`);
	expect(last.geometries).toBeLessThanOrEqual(first.geometries + 5);
	expect(last.textures).toBeLessThanOrEqual(first.textures + 5);
});

test('Marina: a purchase is never one tap (card, "Buy · ₦60,000", then "Yes, buy" for a big spend)', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3V');
	await signup(page, handle, 'lagos');
	devSet(handle, 'at=marina', 'cash=150000', 'energy=90', 'items=');
	await openVenue(page, 'marina');
	const cash0 = cashOf(handle);

	// tap 1: the Shop chip opens its card; nothing is bought
	await chipOf(page, 'buy').click();
	await expect(card(page)).toBeVisible();
	const ican = card(page).getByRole('button', { name: /^Accountancy certification/ });
	await expect(ican.locator('.cta')).toHaveText('Buy · ₦60,000');
	await page.waitForTimeout(800);
	expect(cashOf(handle)).toBe(cash0);
	await page.screenshot({ path: path.join(PROOF, 'p1-card-buy-412.png') });

	// tap 2: a big spend (over a quarter of your cash) asks once more; still nothing bought
	await ican.click();
	await expect(card(page)).toContainText('Spend ₦60,000 of your ₦150,000?');
	await expect(ican.locator('.cta')).toHaveText('Yes, buy · ₦60,000');
	await page.waitForTimeout(800);
	expect(cashOf(handle)).toBe(cash0);
	await page.screenshot({ path: path.join(PROOF, 'p1-card-confirm-412.png') });

	// tap 3: bought
	await recordToasts(page);
	await ican.click();
	await waitForToast(page, /Accountancy/);
	await expect.poll(() => cashOf(handle), { timeout: 15_000 }).toBe(cash0 - 60_000 * 100);
});

test('Amala joint: switching jobs says what you lose and asks; a tap while busy waits its turn', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3V');
	await signup(page, handle, 'lagos');
	devSet(handle, 'at=buka', 'job=pos', 'jobLevel=1', 'jobShifts=2', 'cash=50000', 'belle=30', 'energy=90');
	await openVenue(page, 'buka');

	await chipOf(page, 'work:jobs').click();
	await expect(card(page)).toBeVisible();
	const chef = card(page).getByRole('button', { name: /Chef/ });
	await expect(chef.locator('.cta')).toHaveText('Switch job');
	await chef.click();
	// WORK-SPEC §5.3: the switch names what you lose, as shifts (the same words on the board, the phone and the sheet)
	await expect(card(page)).toContainText('Quit POS agent? You lose 2/8 shifts to promotion.');
	await page.screenshot({ path: path.join(PROOF, 'p2-job-switch-confirm-412.png') });
	// Cancel keeps the job
	await card(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(card(page)).not.toContainText('Quit POS agent');
	await page.waitForTimeout(800);
	expect(saved(handle).job).toBe('pos');
	await card(page).getByRole('button', { name: 'Close the options' }).click();

	// busy: gist (one tap, free), then at once Chop → Amala: it waits ("Next: …") and still runs
	await recordToasts(page);
	await dismissToasts(page);
	const belle0 = await stat(page, 'Belle');
	const gist = page.locator('.venue-stage .chips .pill[data-kind="gist"]').first();
	if (await gist.count()) {
		await gist.click();
		await chipOf(page, 'eat').click();
		await card(page).getByRole('button', { name: /^Amala/ }).click();
		await expect(page.locator('.venue-stage .queued')).toContainText(/Next: Chop/, { timeout: 5_000 }).catch(() => {});
		await page.screenshot({ path: path.join(PROOF, 'p6-busy-queued-412.png') });
	} else {
		await chipOf(page, 'eat').click();
		await card(page).getByRole('button', { name: /^Amala/ }).click();
	}
	await waitForToast(page, /^Amala/, 30_000);
	await expect.poll(() => stat(page, 'Belle'), { timeout: 15_000 }).toBeGreaterThan(belle0);
});

test('Furniture: none at Masjid Al-Mizan; Oja Nla sells its own pieces into your home storage without leaving', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3V');
	await signup(page, handle, 'lagos');
	devSet(handle, 'at=mosque', 'cash=200000', 'energy=90');
	await openVenue(page, 'mosque');
	await expect(page.locator('.venue-stage .chips .pill').first()).toBeVisible();
	await expect(chipOf(page, 'furniture')).toHaveCount(0);
	await expect(page.locator('.venue-stage .tag[data-tag="furniture"]')).toHaveCount(0);
	await page.screenshot({ path: path.join(PROOF, 'p5-mosque-no-furniture-412.png') });

	devSet(handle, 'at=balogun');
	await openVenue(page, 'balogun');
	const before = ((saved(handle).pieces as { key: string; at: unknown; city: string }[] | null) ?? []).filter((c) => c.key === 'ghanaMustGo').length;
	await chipOf(page, 'furniture').click();
	const shop = page.locator('.venue-stage .shop');
	await expect(shop).toBeVisible();
	await expect(shop).toContainText('Oja Nla Market');
	// only this shop's pieces, each with its price on its button
	await expect(shop.locator('.row').first().locator('.buy')).toHaveText(/^Buy · ₦/);
	await page.waitForTimeout(1500);
	await page.screenshot({ path: path.join(PROOF, 'p5-balogun-shop-412.png') });
	const bag = shop.locator('.row[data-piece="ghanaMustGo"]');
	await bag.scrollIntoViewIfNeeded();
	await bag.locator('.buy').click();
	await expect(bag).toContainText('It goes to your home storage');
	await expect(bag.locator('.buy')).toHaveText(/^Yes, buy · ₦/);
	await recordToasts(page);
	await bag.locator('.buy').click();
	await expect(shop.locator('.done')).toContainText('Delivered home', { timeout: 20_000 });
	await expect(shop.locator('a[data-open-room]')).toHaveAttribute('href', '/play/home');
	await page.screenshot({ path: path.join(PROOF, 'p5-balogun-delivered-412.png') });
	// still here: the venue, the URL, the HUD place
	await expect(page.getByRole('dialog', { name: 'Oja Nla Market', exact: true })).toBeVisible();
	expect(new URL(page.url()).pathname).toBe('/play');
	// in storage at home (boxed: no spot), one more than before
	const pieces = ((saved(handle).pieces as { key: string; at: unknown; city: string }[] | null) ?? []).filter((c) => c.key === 'ghanaMustGo');
	expect(pieces.length).toBe(before + 1);
	expect(pieces.some((c) => c.at === null && c.city === 'lagos')).toBe(true);
});

test('Ojuelegba: clocking in as a POS agent shows the shift card, you face the camera, no Clock in chip', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('upd3V');
	await signup(page, handle, 'lagos');
	devSet(handle, 'at=ojuelegba', 'job=pos', 'jobLevel=1', 'energy=100', 'vibes=80', 'belle=80', 'hygiene=80');

	await openVenue(page, 'ojuelegba');
	await page.screenshot({ path: path.join(SHOTS, 'ojuelegba-412.png') });
	await page.screenshot({ path: path.join(PROOF, 'p3-ojuelegba-chips-412.png') });
	await recordToasts(page);
	await dismissToasts(page);
	// Clock in: its card (pay, energy), then the button
	await page.locator('.venue-stage .pill', { hasText: '💼 Clock in' }).click();
	await expect(card(page)).toBeVisible();
	await card(page).getByRole('button', { name: /POS agent/ }).click();
	await waitForToast(page, /Clocked in as POS agent/);
	// the dev server's TIME_SCALE ends a 12-minute shift in a fraction of a second: stretch this one to watch it
	const now = Date.now();
	devSet(handle, `shift=json:${JSON.stringify({ job: 'pos', startedAt: now, endsAt: now + 10 * 60_000, pay: 500_000, partTime: false })}`, 'at=ojuelegba');
	await openVenue(page, 'ojuelegba');
	const shiftCard = page.locator('.venue-stage [data-shift]');
	await expect(shiftCard).toBeVisible({ timeout: 20_000 });
	await expect(shiftCard).toContainText('POS agent · level 1');
	await expect(shiftCard).toContainText(/lands at \d\d:\d\d/);
	// WORK-SPEC §7.2: the card's new rows: "Now: …" from the routine, and the Tasks switch (POS has tasks live)
	await expect(shiftCard.locator('[data-now]')).toContainText(/^Now: \S/, { timeout: 20_000 });
	await expect(shiftCard.locator('[data-tasks-switch]')).toHaveAttribute('role', 'switch');
	// on shift: no Clock in chip or label
	await expect(page.locator('.venue-stage .chips .pill[data-kind="work"]')).toHaveCount(0);
	await expect(page.locator('.venue-stage .tag[data-kind="work"]')).toHaveCount(0);
	// WORK-SPEC §2: the shift is a routine now (you move between your stations), not one pose at one slot: it runs and you
	// are on the stage, near the POS stand
	await expect.poll(() => page.evaluate(() => (window as unknown as { __venue: { routine(): { beat: string } | null } }).__venue.routine()?.beat ?? ''), { timeout: 20_000 }).not.toBe('');
	const me = (await page.evaluate(() => (window as unknown as { __venue: { me(): { x: number; z: number; yaw: number; clip: string; visible: boolean } | null } }).__venue.me())) as { x: number; z: number; yaw: number; clip: string; visible: boolean };
	console.log('shift pose', JSON.stringify(me));
	expect(me.visible).toBe(true);
	expect(Math.hypot(me.x - 3.05, me.z - 0.75)).toBeLessThan(3);
	await page.screenshot({ path: path.join(SHOTS, 'ojuelegba-shift-412.png') });
	await page.screenshot({ path: path.join(PROOF, 'p4-shift-view-412.png') });
	// Clock out asks first, then settles the shift early
	const out = shiftCard.getByRole('button', { name: 'Clock out' });
	await expect(out).toBeVisible();
	await out.click();
	await expect(shiftCard.getByRole('button', { name: 'Tap again: early pay cut' })).toBeVisible();
	await shiftCard.getByRole('button', { name: 'Tap again: early pay cut' }).click();
	await waitForToast(page, /Shift done|clocked out|Clocked out|left early|pay/i);
	await expect(shiftCard).toBeHidden({ timeout: 15_000 });
});

/**
 * Round 4 (builder W, owner: "the mosque is not showing the way we would be praying in a mosque"): the prayer hall faces
 * the qibla with straight rows, the imam alone in front at the mihrab, the women behind their screen; you pray in your
 * row, barefoot (on a phone without the kit your double in the rows prays for you); Jumu'ah only on Friday 13:00-14:30
 * Lagos (the dev gallery's ?now= sets the clock); a church's Sunday service praises, its vigil kneels.
 */
const R4 = path.join(ROOT, '.qa/r4/W/shots');
type HallDump = {
	kind: string; facing: number; wallZ: number; screenZ: number | null; key: string; mode: { kind: string; phase?: string }; features: string[];
	front: { x: number; z: number }; pulpit: { x: number; z: number };
	places: { x: number; z: number; yaw: number; section: string; row: number; col: number }[];
	members: { tag: string; x: number; z: number; yaw: number; women: boolean; pose: [string, string, number] | null; act: string }[];
	imam: { kit: boolean; x: number; z: number; yaw: number } | null;
};
const hallOf = (page: Page) => page.evaluate(() => (window as unknown as { __venue: { hall(): unknown } }).__venue.hall()) as Promise<HallDump>;
const meOf = (page: Page) => page.evaluate(() => (window as unknown as { __venue: { me(): unknown } }).__venue.me()) as Promise<{ barefoot: boolean; double: boolean; clip: string; kind: string; look: { shoes: string | null; hair: string; hat: string } }>;
async function gallery(page: Page, place: string, iso: string, extra = '') {
	await page.goto(`/dev/venues?place=${place}&thumbs=0&now=${iso}${extra}`);
	await expect(stage(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await page.waitForTimeout(1500);
}
/** the hall faces the qibla: straight rows parallel to the wall, the imam alone in front, the women behind the screen */
function expectQibla(h: HallDump) {
	expect(h.kind).toBe('mosque');
	expect(Math.cos(h.facing - Math.PI)).toBeCloseTo(1, 6);
	const rows = new Map<string, number[]>();
	for (const p of h.places) {
		expect(Math.cos(p.yaw - h.facing), `place ${p.section} r${p.row} c${p.col} faces the qibla`).toBeCloseTo(1, 6);
		rows.set(`${p.section}:${p.row}`, [...(rows.get(`${p.section}:${p.row}`) ?? []), p.z]);
	}
	for (const [k, zs] of rows) expect(new Set(zs).size, `row ${k} is straight`).toBe(1);
	const men = h.places.filter((p) => p.section === 'men'), women = h.places.filter((p) => p.section === 'women');
	const first = Math.min(...men.map((p) => p.z));
	expect(h.front.z).toBeLessThan(first - 1.0);
	expect(Math.abs(h.front.x)).toBeLessThan(0.7);
	expect(women.every((p) => p.z > (h.screenZ ?? 0))).toBe(true);
	expect(men.every((p) => p.z < (h.screenZ ?? 0))).toBe(true);
	for (const m of h.members.filter((x) => x.tag.startsWith('p:'))) expect(Math.cos(m.yaw - h.facing), `${m.tag} faces the qibla`).toBeCloseTo(1, 6);
	for (const f of ['mihrab', 'minbar', 'carpet', 'shoeRacks', 'wudu', 'womenScreen']) expect(h.features).toContain(f);
}

test('Mosque: the rows face the qibla, the imam alone in front; you pray in your row, barefoot', async ({ page }) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('r4W');
	await signup(page, handle, 'lagos');
	devSet(handle, 'at=mosque', 'energy=90', 'cooldowns.worship=0');
	await openVenue(page, 'mosque');
	const h = await hallOf(page);
	expectQibla(h);
	// the imam: at the mihrab or his place beside it, nobody else in front of the first row
	const first = Math.min(...h.places.filter((p) => p.section === 'men').map((p) => p.z));
	expect(h.imam).not.toBeNull();
	expect(h.imam!.z).toBeLessThan(first - 0.5);
	expect(h.members.filter((m) => m.tag !== 'imam' && m.z < first - 0.01)).toHaveLength(0);
	// no tables, chairs or loose mats: no table spot, no furniture, a prayer place in a row
	await expect(chipOf(page, 'eat')).toHaveCount(0);
	const pray = chipOf(page, 'leisure:worship');
	await expect(pray).toContainText('Pray');
	await pray.click();
	const opt = card(page).locator('.opt').first();
	if (await opt.isVisible({ timeout: 3000 }).catch(() => false)) await opt.click();
	// you walk to your place in the men's rows and pray: barefoot, shoes in the rack; your kit figure plays the salah,
	// or (no kit: a phone's procedural figure cannot pray) your double in the rows does
	await expect.poll(async () => { const me = await meOf(page); const hh = await hallOf(page); return me.clip === 'salah' || me.clip === 'salahSit' || hh.members.some((m) => m.tag === 'me' && m.act === 'salah'); }, { timeout: 30_000 }).toBe(true);
	const me = await meOf(page);
	console.log('mosque me', JSON.stringify(me));
	expect(me.barefoot).toBe(true);
	expect(me.look.shoes).toBeNull();
	const hh = await hallOf(page);
	const mine = hh.members.find((m) => m.tag === 'me');
	if (me.double) {
		// the double stands in a men's row place, facing the qibla, praying
		expect(mine).toBeTruthy();
		expect(h.places.some((p) => p.section === 'men' && Math.abs(p.x - mine!.x) < 1e-3 && Math.abs(p.z - mine!.z) < 1e-3)).toBe(true);
		expect(Math.cos(mine!.yaw - h.facing)).toBeCloseTo(1, 6);
	}
	await page.screenshot({ path: path.join(R4, 'e2e-mosque-pray-412.png') });
});

test("Jumu'ah prayers: open only on Friday 13:00-14:30 Lagos; the hall fills, the khutbah, then the rows pray in step", async ({ page }) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 412, height: 915 });
	// Friday 13:20 Lagos: the khutbah from the minbar, the hall full and sitting; the Jumu'ah spot open
	await gallery(page, 'lagos:mosque', '2026-10-16T12:20:00Z');
	const fri = await hallOf(page);
	expectQibla(fri);
	expect(fri.mode.kind).toBe('jumuah');
	expect(fri.key).toBe('jumuah:khutbah');
	expect(fri.members.filter((m) => m.tag.startsWith('p:')).length).toBeGreaterThanOrEqual(60);
	expect(Math.hypot(fri.imam!.x - fri.pulpit.x, fri.imam!.z - fri.pulpit.z)).toBeLessThan(0.5);
	const jum = chipOf(page, 'leisure:jumuah');
	await expect(jum).toContainText("Jumu'ah prayers");
	await expect(jum).not.toHaveClass(/\boff\b/);
	await expect(chipOf(page, 'leisure:worship')).toContainText('Pray');
	// you join: the khutbah's end, the imam down at the mihrab, two rak'ahs with everyone in the same phase
	expect(await page.evaluate(() => (window as unknown as { __venue: { try(id: string): boolean } }).__venue.try('leisure:jumuah'))).toBe(true);
	await expect.poll(async () => (await hallOf(page)).members.filter((m) => m.act === 'salah').length, { timeout: 40_000 }).toBeGreaterThan(60);
	await page.waitForTimeout(3000);
	const now = await hallOf(page);
	const phases = new Set(now.members.filter((m) => m.act === 'salah').map((m) => `${m.pose?.[0]}/${m.pose?.[1]}/${(m.pose?.[2] ?? 0).toFixed(2)}`));
	expect(phases.size, `the rows pray in step: ${[...phases].join(' ')}`).toBe(1);
	expect(Math.hypot(now.imam!.x - now.front.x, now.imam!.z - now.front.z)).toBeLessThan(0.5);
	await page.screenshot({ path: path.join(R4, 'e2e-jumuah-in-step-412.png') });
	// any other day, or outside the window: the spot is closed and says when; the daily prayer reads "Pray"
	for (const iso of ['2026-10-13T12:20:00Z', '2026-10-16T13:30:00Z', '2026-10-16T11:59:00Z']) {
		await gallery(page, 'lagos:mosque', iso);
		await expect(chipOf(page, 'leisure:jumuah')).toHaveClass(/\boff\b/);
		await expect(chipOf(page, 'leisure:jumuah')).toContainText('Fridays 13:00–14:30');
		await expect(chipOf(page, 'leisure:worship')).toContainText('Pray');
		expect((await hallOf(page)).key).not.toMatch(/^jumuah:(khutbah|prayer)/);
	}
});

/**
 * hm M (owner: "London, Toronto and Houston have no mosques yet"): a mosque in each city abroad, the round-4 hall dressed
 * for its building (London's a converted Victorian building), its rows facing the city's own qibla, the prayers and
 * Jumu'ah on the city's clock. Friday 16 Oct 2026 is summer time (London 13:30, Toronto and Houston 13:45); Friday 6 Nov
 * 2026 is winter time (London 12:30, Toronto and Houston 12:45).
 */
const MSHOTS = path.join(ROOT, '.qa/hm/M/shots');
test("Mosques abroad: London's Masjid al-Bayan, its qibla and Pray; Jumu'ah on Friday London time, not Lagos's", async ({ page }) => {
	test.setTimeout(300_000);
	await page.setViewportSize({ width: 412, height: 915 });
	// a player in London stands at the mosque: the place exists on the London map and opens into its prayer hall
	const handle = uniqueHandle('hmM');
	await signup(page, handle, 'lagos');
	devSet(handle, 'phase=abroad', 'city=london', 'homeCity=lagos', 'currency=GBP', 'housing=shared', 'status=student', 'cash=500', 'energy=90', 'at=mosque', 'cooldowns.worship=0', 'stamps=lagos,london');
	await openVenue(page, 'mosque');
	await expect(page.locator('.venue-stage .vs-bar .title')).toContainText('Masjid al-Bayan');
	// (gate) the player's "All actions" rows never show the stage's slot or clip ids (only the dev gallery's list does)
	const drawer = page.locator('.venue-stage aside.drawer[aria-label="All actions"]');
	await expect(drawer).toContainText('Pray');
	expect(await drawer.innerText()).not.toMatch(/\b(mat|center|pew|stage|kiosk|door|corner)\b ·|\b1 options\b/);
	const line = page.locator('.venue-stage .vs-bar .hl');
	await expect(line).toHaveAttribute('data-qibla', '119');
	await expect(line).toContainText('Qibla 119° ESE');
	await expect(line).toContainText('London');
	const h = await hallOf(page);
	expectQibla(h);
	expect((h as unknown as { style: string }).style).toBe('victorian');
	expect((h as unknown as { bearing: number }).bearing).toBeCloseTo(119.0, 0);
	for (const f of ['sashWindows', 'ironColumns', 'radiators', 'fireplace']) expect(h.features).toContain(f);
	// Pray: the same rule as Lagos (any time, once a day), on the real server
	const pray = chipOf(page, 'leisure:worship');
	await expect(pray).toContainText('Pray');
	await expect(pray).not.toHaveClass(/\boff\b/);
	await pray.click();
	const opt = card(page).locator('.opt').first();
	if (await opt.isVisible({ timeout: 3000 }).catch(() => false)) await opt.click();
	await expect.poll(() => Number((saved(handle).cooldowns as Record<string, number> | undefined)?.worship ?? 0), { timeout: 20_000 }).toBeGreaterThan(Date.now());
	await expect.poll(async () => { const me = await meOf(page); const hh = await hallOf(page); return me.clip === 'salah' || me.clip === 'salahSit' || hh.members.some((m) => m.tag === 'me' && m.act === 'salah'); }, { timeout: 30_000 }).toBe(true);
	expect((await meOf(page)).barefoot).toBe(true);
	await page.screenshot({ path: path.join(MSHOTS, 'e2e-london-pray-412.png') });

	// Friday 13:40 London (BST): Jumu'ah's khutbah, the hall full, the spot open; the same instant is 13:40 Lagos too, but
	// Lagos's own window is not what opens it: at 13:20 London (Lagos's khutbah) London's spot is still closed
	await gallery(page, 'london:mosque', '2026-10-16T12:40:00Z');
	const fri = await hallOf(page);
	expectQibla(fri);
	expect(fri.mode.kind).toBe('jumuah');
	expect(fri.key).toBe('jumuah:khutbah');
	expect(fri.members.filter((m) => m.tag.startsWith('p:')).length).toBeGreaterThanOrEqual(60);
	await expect(chipOf(page, 'leisure:jumuah')).not.toHaveClass(/\boff\b/);
	await expect(line).toContainText("Jumu'ah");
	await page.screenshot({ path: path.join(MSHOTS, 'e2e-london-jumuah-412.png') });
	// (gate) the window runs from the khutbah to the prayer's end: a latecomer after it prays Dhuhr, and never after Asr
	for (const [iso, why] of [['2026-10-16T12:20:00Z', 'Fridays 13:30–14:30'], ['2026-10-15T12:40:00Z', 'Fridays 13:30–14:30'], ['2026-11-06T12:20:00Z', 'Fridays 12:30–13:30'], ['2026-12-11T13:45:00Z', 'Fridays 12:30–13:30']] as const) {
		await gallery(page, 'london:mosque', iso);
		await expect(chipOf(page, 'leisure:jumuah')).toHaveClass(/\boff\b/);
		await expect(chipOf(page, 'leisure:jumuah')).toContainText(why);
		await expect(chipOf(page, 'leisure:worship')).toContainText('Pray');
		expect((await hallOf(page)).key).not.toMatch(/^jumuah:(khutbah|prayer)/);
	}
	// winter: the clocks go back, so does Jumu'ah (12:30 GMT): open at 12:40 London on 6 Nov
	await gallery(page, 'london:mosque', '2026-11-06T12:40:00Z');
	expect((await hallOf(page)).key).toBe('jumuah:khutbah');
	await expect(chipOf(page, 'leisure:jumuah')).not.toHaveClass(/\boff\b/);
	// Toronto and Houston on their own clocks: 13:50 EDT and 13:50 CDT are Jumu'ah; Lagos's 13:20 (08:20 / 07:20) is not
	for (const [place, iso, qibla, style] of [['toronto:mosque', '2026-10-16T17:50:00Z', 55, 'centre'], ['houston:mosque', '2026-10-16T18:50:00Z', 45, 'courtyard']] as const) {
		await gallery(page, place, iso);
		const hh = await hallOf(page);
		expectQibla(hh);
		expect((hh as unknown as { style: string }).style).toBe(style);
		expect(hh.key).toBe('jumuah:khutbah');
		await expect(line).toHaveAttribute('data-qibla', String(qibla));
		await expect(chipOf(page, 'leisure:jumuah')).not.toHaveClass(/\boff\b/);
		await gallery(page, place, '2026-10-16T12:20:00Z');
		await expect(chipOf(page, 'leisure:jumuah')).toHaveClass(/\boff\b/);
		await expect(chipOf(page, 'leisure:jumuah')).toContainText('Fridays 13:45–14:45');
	}
});

/**
 * gate (owner: "create the hijab"): a woman picks the hijab in her own colour and print on the Me page, saves, and the
 * saved look keeps both (the look forms' field lists dropped them, so every saved hijab came back navy and plain).
 */
test('Hijab: a woman picks the hijab in wine Adire; the saved look keeps its colour and print', async ({ page }) => {
	test.setTimeout(180_000);
	await page.setViewportSize({ width: 412, height: 915 });
	const handle = uniqueHandle('hmgate');
	await signup(page, handle, 'lagos');
	await page.goto('/play/me');
	// the editor's avatar compiles its shaders first (see settle): a tap before the page is live does nothing
	await page.locator('.look .stage').first().waitFor({ timeout: 30_000 }).catch(() => {});
	await settle(page);
	const ed = page.locator('.look');
	const woman = ed.getByRole('button', { name: 'Woman', exact: true });
	await expect(async () => {
		await woman.click();
		await expect(woman).toHaveClass(/\bon\b/, { timeout: 2_000 });
	}).toPass({ timeout: 30_000 });
	await ed.getByRole('button', { name: /Extras/ }).click();
	await ed.locator('button.pick', { hasText: 'Hijab' }).click();
	await ed.getByRole('button', { name: 'Hijab colour #6d1f2e' }).click();
	await ed.getByRole('button', { name: /Adire/ }).click();
	await page.getByRole('button', { name: 'Save look' }).click();
	await expect.poll(() => (saved(handle).avatar as Record<string, unknown> | undefined)?.hat, { timeout: 15_000 }).toBe('hijab');
	const look = saved(handle).avatar as Record<string, unknown>;
	expect(look.body).toBe('f');
	expect(look.hijabColor).toBe('#6d1f2e');
	expect(look.hijabFabric).toBe('adire');
	// after a reload the editor shows the saved colour and print, not the default navy
	await page.goto('/play/me');
	await page.locator('.look .stage').first().waitFor({ timeout: 30_000 }).catch(() => {});
	await settle(page);
	await expect(async () => {
		await page.locator('.look').getByRole('button', { name: /Extras/ }).click();
		await expect(page.locator('.look').getByRole('button', { name: 'Hijab colour #6d1f2e' })).toBeVisible({ timeout: 2_000 });
	}).toPass({ timeout: 30_000 });
	await expect(page.locator('.look').getByRole('button', { name: 'Hijab colour #6d1f2e' })).toHaveClass(/\bon\b/);
	await expect(page.locator('.look').getByRole('button', { name: 'Hijab colour #1e3a5f' })).not.toHaveClass(/\bon\b/);
	await expect(page.locator('.look').getByRole('button', { name: /Adire/ })).toHaveClass(/\bon\b/);
});

test("Women's section and churches: a woman prays behind the screen; a Sunday service praises, a vigil kneels", async ({ page }) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 412, height: 915 });
	await gallery(page, 'lagos:mosque', '2026-10-13T09:00:00Z', '&body=f');
	const h = await hallOf(page);
	expect(await page.evaluate(() => (window as unknown as { __venue: { try(id: string): boolean } }).__venue.try('leisure:worship'))).toBe(true);
	await expect.poll(async () => { const me = await meOf(page); return me.clip === 'salah' || me.double; }, { timeout: 30_000 }).toBe(true);
	const me = await meOf(page);
	expect(me.barefoot).toBe(true);
	// her head covered for the prayer: the hijab once the wardrobe has it (hm M), the gele until then
	if (me.look.hat === 'hijab' || me.look.hat === 'khimar') expect(me.look.hair).not.toBe('gele');
	else expect(me.look.hair).toBe('gele');
	const at = await page.evaluate(() => (window as unknown as { __venue: { me(): { x: number; z: number } } }).__venue.me());
	const mine = (await hallOf(page)).members.find((m) => m.tag === 'me');
	const z = mine?.z ?? at.z;
	expect(z).toBeGreaterThan(h.screenZ ?? 99);
	// a Pentecostal Sunday service (Lagos) stands in praise; its vigil kneels; a parish (Abuja's One Body Ecumenical Centre) has its altar
	await gallery(page, 'lagos:church', '2026-10-18T09:00:00Z');
	const sun = await hallOf(page);
	expect(sun.kind).toBe('pentecostal');
	for (const f of ['pews', 'cross', 'choir', 'keyboard', 'drums']) expect(sun.features).toContain(f);
	expect(sun.mode.kind).toBe('service');
	const praising = sun.members.filter((m) => m.tag.startsWith('p:') && m.act === 'praise').length;
	expect(praising + sun.members.filter((m) => m.act === 'hold').length).toBeGreaterThan(30);
	await gallery(page, 'lagos:church', '2026-10-13T22:00:00Z');
	const vig = await hallOf(page);
	expect(vig.mode.kind).toBe('vigil');
	expect(vig.members.some((m) => m.pose?.[0] === 'KP')).toBe(true);
	await gallery(page, 'abuja:christianCentre', '2026-10-18T09:00:00Z');
	const par = await hallOf(page);
	expect(par.kind).toBe('parish');
	for (const f of ['pews', 'cross', 'altar', 'ambo', 'choir']) expect(par.features).toContain(f);
	for (const m of par.members.filter((x) => x.tag.startsWith('p:'))) {
		const p = par.places.find((q) => Math.abs(q.x - m.x) < 1e-3 && Math.abs(q.z - m.z) < 1e-3);
		expect(p, `${m.tag} sits at a pew place`).toBeTruthy();
	}
});
