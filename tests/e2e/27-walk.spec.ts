import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { devSet, dismissToasts, recordToasts, ROOT, settle, signup, uniqueHandle } from './helpers';
import { offerDue } from '../../src/lib/game/tasks.ts';

/**
 * WALK MODE (owner, 14 Oct: "a POV and control like a normal mobile game, with a toggle"), builder W, at 412 × 915:
 * the 🎮 Walk / 👆 Tap toggle remembered on the device (the one-time hint), the keys walking you to the bed in your room
 * and Sleep from the action button, a touch stick (CDP touches) moving you with a second finger turning the camera, a wall
 * and a counter you cannot pass, Go outside back to the map, and the walk paused on shift and during Jumu'ah.
 * One walkW_ account for the file; the mosque runs on the dev gallery's clock (?now=).
 * Test 8 and 9 (the gate): a closet of a room is not walked, the action button stands clear of the quick bar (landscape) and of
 * the checklist pill (narrow), running into a wall stops the run clip, the camera stays 2 m out at the Jobs counter.
 */
const SHOTS = path.join(ROOT, '.qa/walk/W/shots');
mkdirSync(SHOTS, { recursive: true });
test.describe.configure({ mode: 'serial' });

type Hook = '__room' | '__venue';
type Cells = { x0: number; z0: number; w: number; d: number; cell: number; ok: string };
type St = { x: number; z: number; yaw: number; near: string | number | null; live: boolean; speed: number; clip: string | null; dist: number };

const venue = (p: Page) => p.locator('.venue-stage');
const room = (p: Page) => p.locator('.stage[data-walk]');

function saved(handle: string): Record<string, unknown> {
	const db = new Database(path.join(ROOT, 'data/japa.db'), { readonly: true, fileMustExist: true });
	try {
		const row = db.prepare('select state from players where lower(handle) = lower(?)').get(handle) as { state: string } | undefined;
		return row ? (JSON.parse(row.state) as Record<string, unknown>) : {};
	} finally {
		db.close();
	}
}

/** your figure and the walk controller, from the stage's dev hook */
function st(p: Page, hook: Hook): Promise<St> {
	return p.evaluate((h) => {
		const w = (window as unknown as Record<string, { walk(): Record<string, unknown>; actor?(): { x: number; z: number } | null; me?(): { x: number; z: number } | null }>)[h];
		const a = h === '__room' ? w.actor!() : w.me!();
		const k = w.walk();
		return { x: a?.x ?? NaN, z: a?.z ?? NaN, yaw: Number(k.yaw ?? 0), near: (k.near ?? null) as string | number | null, live: !!k.live, speed: Number(k.speed ?? 0), clip: (k.clip ?? null) as string | null, dist: Number(k.dist ?? 0) };
	}, hook);
}
const cellsOf = (p: Page, hook: Hook) => p.evaluate((h) => (window as unknown as Record<string, { walkCells(): unknown }>)[h].walkCells(), hook) as Promise<Cells | null>;

/** a route on the walk grid (8 ways, no corner cutting), thinned to a point every 30 cm, ending at the target's nearest walkable cell */
function route(g: Cells, from: [number, number], to: [number, number]): [number, number][] {
	const ok = (i: number) => g.ok.charCodeAt(i) === 49;
	const at = (x: number, z: number) => [Math.floor((x - g.x0) / g.cell), Math.floor((z - g.z0) / g.cell)] as const;
	const nearest = (x: number, z: number) => {
		const [cx, cz] = at(x, z);
		let best = -1, bd = Infinity;
		for (let i = 0; i < g.w * g.d; i++) {
			if (!ok(i)) continue;
			const dx = (i % g.w) - cx, dz = Math.floor(i / g.w) - cz, dd = dx * dx + dz * dz;
			if (dd < bd) { bd = dd; best = i; }
		}
		return best;
	};
	const s = nearest(from[0], from[1]), t = nearest(to[0], to[1]);
	const prev = new Int32Array(g.w * g.d).fill(-2);
	prev[s] = -1;
	const q = [s];
	for (let h = 0; h < q.length && prev[t] === -2; h++) {
		const c = q[h], cx = c % g.w, cz = Math.floor(c / g.w);
		for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
			const nx = cx + dx, nz = cz + dz;
			if (nx < 0 || nz < 0 || nx >= g.w || nz >= g.d) continue;
			const n = nz * g.w + nx;
			if (prev[n] !== -2 || !ok(n)) continue;
			if (dx && dz && (!ok(cz * g.w + nx) || !ok(nz * g.w + cx))) continue;
			prev[n] = c;
			q.push(n);
		}
	}
	if (prev[t] === -2) throw new Error('no route on the walk grid');
	const cells: number[] = [];
	for (let c = t; c >= 0; c = prev[c]) cells.unshift(c);
	const pts = cells.map((c) => [g.x0 + ((c % g.w) + 0.5) * g.cell, g.z0 + (Math.floor(c / g.w) + 0.5) * g.cell] as [number, number]);
	return pts.filter((_, i) => i % 3 === 0 || i === pts.length - 1);
}

/**
 * Walks the route with the keys (W A S D, relative to the camera, as a player does), held and changed every poll; done when
 * `until` says so or the last point is reached. Returns every position seen (the specs check each one).
 */
async function walkKeys(p: Page, hook: Hook, pts: [number, number][], until?: (s: St) => boolean, timeout = 45_000): Promise<St[]> {
	const held = new Set<string>();
	const set = async (want: string[]) => {
		for (const k of [...held]) if (!want.includes(k)) { await p.keyboard.up(k); held.delete(k); }
		for (const k of want) if (!held.has(k)) { await p.keyboard.down(k); held.add(k); }
	};
	const seen: St[] = [];
	let i = 0, stuckAt = Date.now(), last: St | null = null, nudge = 0;
	const t0 = Date.now();
	try {
		while (Date.now() - t0 < timeout) {
			const s = await st(p, hook);
			seen.push(s);
			if (until?.(s)) return seen;
			while (i < pts.length - 1 && Math.hypot(pts[i][0] - s.x, pts[i][1] - s.z) < 0.22) i++;
			const [tx, tz] = pts[i];
			const dx = tx - s.x, dz = tz - s.z, L = Math.hypot(dx, dz);
			if (i === pts.length - 1 && L < 0.2) { if (!until) return seen; await set([]); await p.waitForTimeout(150); continue; }
			// the camera's floor axes (walk.ts): forward (-sin a, -cos a), right (cos a, -sin a)
			const f = (dx * -Math.sin(s.yaw) + dz * -Math.cos(s.yaw)) / L, r = (dx * Math.cos(s.yaw) + dz * -Math.sin(s.yaw)) / L;
			const want: string[] = [];
			if (f > 0.38) want.push('KeyW');
			if (f < -0.38) want.push('KeyS');
			if (r > 0.38) want.push('KeyD');
			if (r < -0.38) want.push('KeyA');
			// someone in the way (a body moves): step aside for a moment
			if (last && Math.hypot(s.x - last.x, s.z - last.z) > 0.04) { stuckAt = Date.now(); last = s; }
			else if (!last) last = s;
			else if (Date.now() - stuckAt > 1500) { nudge = 6; stuckAt = Date.now(); }
			if (nudge > 0) { nudge--; await set(f > 0 ? ['KeyA'] : ['KeyD']); }
			else await set(want);
			await p.waitForTimeout(L < 0.6 ? 40 : 90);
		}
		throw new Error(`walkKeys: not there in ${timeout} ms (at ${JSON.stringify(seen.at(-1))}, next ${JSON.stringify(pts[i])})`);
	} finally {
		await set([]);
	}
}

/** a shift held open for real time (22-work's `held`: offer 0 started 5 s ago) */
function held(job: string) {
	const now = Date.now(), len = 720_000, target = now - 5000;
	let S = target - 90_000;
	for (let k = 0; k < 200_000; k++) {
		if (Math.abs(offerDue({ startedAt: S - k, endsAt: S - k + len }, 0) - target) <= 500) { S = S - k; break; }
	}
	return { job, startedAt: S, endsAt: S + len, pay: 500_000, base: 500_000, partTime: false, cur: 'NGN', lvl: 1 };
}

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('walkW');

/** Walk on for this device (test 1 leaves it on; a test run on its own sets it) */
const walkPref = (p: Page) => p.evaluate(() => { try { localStorage.setItem('japa:walk', 'on'); localStorage.setItem('japa:walkHint', 'seen'); } catch { /* */ } });

async function openVenue(p: Page, place: string) {
	await p.goto(`/play?open=${place}`);
	await expect(venue(p)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await settle(p, 1000);
}
async function openRoom(p: Page) {
	await p.goto('/play/home');
	await expect(p.locator('.stage[data-ready="true"]').first()).toBeVisible({ timeout: 60_000 });
	await settle(p, 1000);
}

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
	page = await ctx.newPage();
	await signup(page, handle, 'lagos');
	devSet(handle, 'at=buka', 'energy=40', 'belle=80', 'vibes=60', 'hygiene=80', 'cash=50000', 'pendingEvent=null', 'shift=null');
});
test.afterAll(async () => {
	await ctx?.close();
});

test('1. the toggle: Tap first with a one-time hint; Walk is remembered on this device, in every interior', async () => {
	test.setTimeout(150_000);
	await openVenue(page, 'buka');
	await expect(venue(page)).toHaveAttribute('data-walk', 'off');
	await expect(page.locator('[data-walk-toggle="tap"]')).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('[data-walk-hint]')).toContainText('Try Walk mode');
	await page.screenshot({ path: path.join(SHOTS, 'e2e-1-hint-412.png') });
	// the hint shows once: back again, no hint, still Tap
	await openVenue(page, 'buka');
	await expect(page.locator('[data-walk-hint]')).toHaveCount(0);
	await expect(venue(page)).toHaveAttribute('data-walk', 'off');
	// the toggle is labelled, 44 px at least, and the stick's layer never covers it
	const w = page.locator('[data-walk-toggle="walk"]');
	const box = (await w.boundingBox())!;
	expect(box.width).toBeGreaterThanOrEqual(44);
	expect(box.height).toBeGreaterThanOrEqual(44);
	await expect(page.getByRole('group', { name: 'Controls' })).toBeVisible();
	await w.click();
	await expect(venue(page)).toHaveAttribute('data-walk', 'on');
	await expect.poll(async () => (await st(page, '__venue')).live, { timeout: 20_000 }).toBe(true);
	expect(await page.evaluate(() => localStorage.getItem('japa:walk'))).toBe('on');
	const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-walk-toggle]')?.getAttribute('data-walk-toggle') ?? null, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
	expect(top).toBe('walk');
	// a reload keeps Walk; so does the room (same device)
	await openVenue(page, 'buka');
	await expect(venue(page)).toHaveAttribute('data-walk', 'on');
	await expect.poll(async () => (await st(page, '__venue')).live, { timeout: 20_000 }).toBe(true);
	// (the starter squat is a closet: its own test is 8; a flat has the floor to walk)
	devSet(handle, 'at=home', 'housing=miniflat');
	await openRoom(page);
	await expect(room(page)).toHaveAttribute('data-walk', 'on');
	// Tap back, remembered too
	await page.locator('[data-walk-toggle="tap"]').click();
	await expect(room(page)).toHaveAttribute('data-walk', 'off');
	await openRoom(page);
	await expect(room(page)).toHaveAttribute('data-walk', 'off');
	expect(await page.evaluate(() => localStorage.getItem('japa:walk'))).toBe('off');
	await page.locator('[data-walk-toggle="walk"]').click();
	await expect(room(page)).toHaveAttribute('data-walk', 'on');
});

test('2. your room: the keys walk you to the bed (nothing posted on the way); Sleep from the action button', async () => {
	test.setTimeout(180_000);
	await walkPref(page);
	devSet(handle, 'at=home', 'housing=miniflat', 'energy=40', 'belle=80', 'cooldowns.rest=0', 'shift=null');
	await openRoom(page);
	await expect.poll(async () => (await st(page, '__room')).live, { timeout: 30_000 }).toBe(true);
	const w0 = await page.evaluate(() => (window as unknown as { __room: { walk(): { near0: { id: number | string; key?: string; x: number; z: number }[] } } }).__room.walk());
	const beds = new Set(['hostFoam', 'mat', 'mattress', 'foam66', 'bed', 'bedOrtho', 'bedKing', 'airbed', 'flatpackBed', 'hostSofa']);
	// the host's foam (a squatter's bed), else any bed or mat of yours
	const bed = w0.near0.find((n) => n.key === 'hostFoam') ?? w0.near0.find((n) => typeof n.key === 'string' && beds.has(n.key));
	expect(bed, `a bed among ${JSON.stringify(w0.near0)}`).toBeTruthy();
	const cells = (await cellsOf(page, '__room'))!;
	const s0 = await st(page, '__room');
	const before = saved(handle);
	const posts: string[] = [];
	// a game action is a form action (?/act, ?/go…); walking sends none
	const onReq = (r: { method(): string; url(): string }) => { if (r.method() === 'POST' && /\?\//.test(r.url())) posts.push(r.url()); };
	page.on('request', onReq);
	const seen = await walkKeys(page, '__room', route(cells, [s0.x, s0.z], [bed!.x, bed!.z]), (s) => s.near === bed!.id);
	page.off('request', onReq);
	// every step on the room's own floor, and the walk itself sent nothing and changed nothing
	for (const s of seen) expect((await page.evaluate(([x, z]) => (window as unknown as { __room: { walkCheck(x: number, z: number): { ok: boolean } } }).__room.walkCheck(x, z), [s.x, s.z])).ok).toBe(true);
	expect(posts).toEqual([]);
	const after = saved(handle);
	for (const k of ['energy', 'cash', 'at', 'vibes']) expect(after[k]).toEqual(before[k]);
	const act = page.locator(`[data-walk-act="piece:${bed!.id}"]`);
	await expect(act).toContainText('Sleep');
	const ab = (await act.boundingBox())!;
	expect(ab.width).toBeGreaterThanOrEqual(44);
	expect(ab.height).toBeGreaterThanOrEqual(44);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-2-room-bed-412.png') });
	await act.click();
	await expect(room(page)).toHaveAttribute('data-seq', 'sleep', { timeout: 20_000 });
	await expect.poll(() => Number(saved(handle).energy), { timeout: 60_000 }).toBeGreaterThan(40);
});

test('3. a touch stick: it appears under the left thumb and moves you; a second finger turns the camera', async () => {
	test.setTimeout(150_000);
	await walkPref(page);
	devSet(handle, 'at=buka', 'shift=null');
	await openVenue(page, 'buka');
	await expect.poll(async () => (await st(page, '__venue')).live, { timeout: 30_000 }).toBe(true);
	const layer = (await page.locator('[data-walk-touch]').boundingBox())!;
	const cdp = await ctx.newCDPSession(page);
	const a = await st(page, '__venue');
	const sx = layer.x + 90, sy = layer.y + layer.height - 160;
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy, id: 1 }] });
	for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx, y: sy - i * 7, id: 1 }] });
	await expect(page.locator('[data-stick]')).toHaveAttribute('data-stick', /walk|run/);
	await page.waitForTimeout(900);
	// the second finger, on the right: a drag turns the camera while the stick stays held
	const yaw0 = (await st(page, '__venue')).yaw;
	const rx = layer.x + layer.width - 80, ry = layer.y + layer.height * 0.45;
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy - 42, id: 1 }, { x: rx, y: ry, id: 2 }] });
	for (let i = 1; i <= 8; i++) {
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx, y: sy - 42, id: 1 }, { x: rx - i * 12, y: ry, id: 2 }] });
		await page.waitForTimeout(40);
	}
	await page.screenshot({ path: path.join(SHOTS, 'e2e-3-stick-412.png') });
	// (CDP: a touchMove without a point lifts that finger; a touchEnd lifts them all)
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx, y: sy - 42, id: 1 }] });
	await expect(page.locator('[data-stick]')).toHaveAttribute('data-stick', /walk|run/);
	await page.waitForTimeout(400);
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await expect(page.locator('[data-stick]')).toHaveAttribute('data-stick', 'rest');
	await page.waitForTimeout(600);
	const b = await st(page, '__venue');
	expect(Math.hypot(b.x - a.x, b.z - a.z), `moved from ${JSON.stringify(a)} to ${JSON.stringify(b)}`).toBeGreaterThan(0.5);
	expect(Math.abs(b.yaw - yaw0)).toBeGreaterThan(0.2);
	// let go: you stand
	await expect.poll(async () => (await st(page, '__venue')).speed, { timeout: 5000 }).toBeLessThan(0.05);
	// a tap on a button over the view is the button's: the All actions list opens
	await page.getByRole('button', { name: /All actions/ }).click();
	await expect(page.locator('.venue-stage .drawer.open')).toBeVisible();
	await page.keyboard.press('Escape');
});

test('4. a counter and a wall: walking straight at them never passes them', async () => {
	test.setTimeout(150_000);
	await walkPref(page);
	devSet(handle, 'at=buka', 'shift=null');
	await openVenue(page, 'buka');
	await expect.poll(async () => (await st(page, '__venue')).live, { timeout: 30_000 }).toBe(true);
	const w = await page.evaluate(() => (window as unknown as { __venue: { walk(): { grid: { x0: number; z0: number; w: number; d: number }; spots: { id: string; x: number; z: number }[] } } }).__venue.walk());
	const check = (x: number, z: number) => page.evaluate(([x, z]) => (window as unknown as { __venue: { walkCheck(x: number, z: number): { ok: boolean; pen: number } } }).__venue.walkCheck(x, z), [x, z]);
	const cells = (await cellsOf(page, '__venue'))!;
	// the counter: the Jobs board's column, from the floor in front of it to the first cell that is not floor
	const jobs = w.spots.find((s) => s.id === 'work:jobs')!;
	expect(jobs, `the Jobs board behind the counter among ${JSON.stringify(w.spots)}`).toBeTruthy();
	const cx = jobs.x - 0.3, col = Math.floor((cx - cells.x0) / cells.cell);
	const okAt = (iz: number) => cells.ok[iz * cells.w + col] === '1';
	// (from the floor a metre and a half in front of the board, towards it)
	let iz = Math.floor((jobs.z + 1.4 - cells.z0) / cells.cell);
	expect(okAt(iz), 'floor in front of the counter').toBe(true);
	while (iz > 0 && okAt(iz - 1)) iz--;
	const front = cells.z0 + iz * cells.cell;
	const inside: [number, number] = [cx, front - 0.6];
	expect((await check(...inside)).ok, 'the counter is not floor').toBe(false);
	const s0 = await st(page, '__venue');
	await walkKeys(page, '__venue', route(cells, [s0.x, s0.z], [cx, front + 0.25]));
	// straight into it for 3 s: every step on walkable floor, never past its front
	const into = await walkKeys(page, '__venue', [inside], undefined, 3000).catch((e: Error) => (/not there/.test(e.message) ? null : Promise.reject(e)));
	expect(into, 'the counter stops you').toBeNull();
	const s1 = await st(page, '__venue');
	expect(s1.z).toBeGreaterThanOrEqual(front - 1e-3);
	expect((await check(s1.x, s1.z)).ok).toBe(true);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-4-counter-412.png') });
	// straight at the west wall for 4 s: inside its face, every step on the floor
	const x0 = w.grid.x0;
	const seen = await walkKeys(page, '__venue', [[x0 - 3, s1.z]], (s) => s.x < x0 - 1, 4000).catch(() => [] as St[]);
	const s2 = await st(page, '__venue');
	expect(s2.x).toBeLessThan(s1.x - 0.5);
	expect(s2.x).toBeGreaterThan(x0 + 0.15);
	for (const s of [...seen, s2]) expect((await check(s.x, s.z)).ok).toBe(true);
});

test('5. Go outside: by the door the button takes you back to the map (the venue, then the room)', async () => {
	test.setTimeout(150_000);
	await walkPref(page);
	devSet(handle, 'at=buka', 'shift=null');
	await openVenue(page, 'buka');
	await expect.poll(async () => (await st(page, '__venue')).live, { timeout: 30_000 }).toBe(true);
	const w = await page.evaluate(() => (window as unknown as { __venue: { walk(): { door: [number, number] } } }).__venue.walk());
	const cells = (await cellsOf(page, '__venue'))!;
	const s0 = await st(page, '__venue');
	await walkKeys(page, '__venue', route(cells, [s0.x, s0.z], w.door), (s) => s.near === 'door');
	const out = page.locator('[data-walk-act="door"]');
	await expect(out).toContainText('Go outside');
	await page.screenshot({ path: path.join(SHOTS, 'e2e-5-door-412.png') });
	await out.click();
	await expect(venue(page)).toBeHidden({ timeout: 15_000 });
	expect(new URL(page.url()).searchParams.get('open')).toBeNull();
	// your room's door
	devSet(handle, 'at=home', 'housing=miniflat');
	await openRoom(page);
	await expect.poll(async () => (await st(page, '__room')).live, { timeout: 30_000 }).toBe(true);
	const rw = await page.evaluate(() => (window as unknown as { __room: { walk(): { near0: { id: number | string; x: number; z: number }[] } } }).__room.walk());
	const door = rw.near0.find((n) => n.id === 'door')!;
	const rc = (await cellsOf(page, '__room'))!;
	const r0 = await st(page, '__room');
	await walkKeys(page, '__room', route(rc, [r0.x, r0.z], [door.x, door.z]), (s) => s.near === 'door');
	await page.locator('[data-walk-act="door"]').click();
	await page.waitForURL(/\/play(\?|$)/, { timeout: 20_000 });
});

test('6. on shift the routine has you: Walk waits and says why', async () => {
	test.setTimeout(150_000);
	await walkPref(page);
	devSet(handle, 'job=pos', 'jobLevel=1', 'jobShifts=2', 'energy=100', `shift=json:${JSON.stringify(held('pos'))}`, 'at=ojuelegba', 'pendingEvent=null', 'tasksOn=true');
	await page.goto('/play');
	await page.locator('.cityview .scene.ready').waitFor({ timeout: 60_000 }).catch(() => {});
	await settle(page, 1000);
	await recordToasts(page);
	await dismissToasts(page);
	await page.locator('[data-watch-shift]').click();
	await expect(venue(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await expect(venue(page)).toHaveAttribute('data-walk', 'paused');
	await expect(page.locator('.venue-stage [data-walk-paused]')).toHaveText('On shift: you are working');
	await expect(page.locator('[data-walk-touch]')).toHaveCount(0);
	await expect(page.locator('[data-walk-toggle]')).toHaveCount(0);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-6-shift-412.png') });
	devSet(handle, 'shift=null', 'at=buka');
});

test("7. Jumu'ah: the walk pauses, you take your place in the rows; outside prayer you walk the hall", async () => {
	test.setTimeout(180_000);
	await walkPref(page);
	// Friday 13:20 Lagos: the khutbah, the hall full
	await page.goto('/dev/venues?place=lagos:mosque&thumbs=0&now=2026-10-16T12:20:00Z');
	await expect(venue(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await expect(venue(page)).toHaveAttribute('data-walk', 'paused', { timeout: 20_000 });
	await expect(page.locator('.venue-stage [data-walk-paused]')).toHaveText("Jumu'ah: you join the rows");
	await expect(page.locator('[data-walk-touch]')).toHaveCount(0);
	type Hall = { members: { tag: string; act: string }[] };
	await expect
		.poll(async () => page.evaluate(() => { const v = (window as unknown as { __venue: { me(): { clip: string } | null; hall(): Hall } }).__venue; const m = v.me(); return m?.clip === 'salah' || m?.clip === 'salahSit' || m?.clip === 'sitFloor' || v.hall().members.some((x) => x.tag === 'me'); }), { timeout: 40_000 })
		.toBe(true);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-7-jumuah-412.png') });
	// Tuesday 10:00 Lagos: nobody prays together, you walk
	await page.goto('/dev/venues?place=lagos:mosque&thumbs=0&now=2026-10-13T09:00:00Z');
	await expect(venue(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await expect(venue(page)).toHaveAttribute('data-walk', 'on', { timeout: 20_000 });
	await expect.poll(async () => (await st(page, '__venue')).live, { timeout: 30_000 }).toBe(true);
	const a = await st(page, '__venue');
	await page.keyboard.down('KeyW');
	await page.waitForTimeout(1200);
	await page.keyboard.up('KeyW');
	const b = await st(page, '__venue');
	expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(0.4);
});

test('8. a closet is not walked; the action button stands clear of the quick bar (landscape) and the checklist pill (narrow)', async () => {
	test.setTimeout(240_000);
	await walkPref(page);
	// the starter squat: the host's foam fills it, no lane is left. Walk says why and the stage stays as Tap
	devSet(handle, 'at=home', 'housing=squat', 'shift=null', 'pendingEvent=null');
	await openRoom(page);
	await expect(room(page)).toHaveAttribute('data-walk', 'paused', { timeout: 30_000 });
	await expect(page.locator('.stage [data-walk-paused]')).toHaveText('Too cramped to walk here: tap a spot');
	await expect(page.locator('[data-walk-touch]')).toHaveCount(0);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-8-squat-412.png') });
	// (and no "Try Walk mode" there: a hint to a room that cannot be walked)
	await page.evaluate(() => { try { localStorage.removeItem('japa:walkHint'); localStorage.setItem('japa:walk', 'off'); } catch { /* */ } });
	await openRoom(page);
	await page.waitForTimeout(1500);
	await expect(page.locator('[data-walk-hint]')).toHaveCount(0);
	// a flat: walk to the kitchen counter (Cook), then look at what is under the action button at three short stages and "…" at four narrow ones
	await walkPref(page);
	devSet(handle, 'at=home', 'housing=miniflat', 'energy=60', 'shift=null', 'pendingEvent=null');
	await openRoom(page);
	await expect.poll(async () => (await st(page, '__room')).live, { timeout: 30_000 }).toBe(true);
	const rw = await page.evaluate(() => (window as unknown as { __room: { walk(): { near0: { id: number | string; key?: string; x: number; z: number }[] } } }).__room.walk());
	const counter = rw.near0.find((n) => n.key === 'kitchenCounter')!;
	expect(counter, `a kitchen counter among ${JSON.stringify(rw.near0)}`).toBeTruthy();
	const rc = (await cellsOf(page, '__room'))!;
	const r0 = await st(page, '__room');
	await walkKeys(page, '__room', route(rc, [r0.x, r0.z], [counter.x, counter.z]), (s) => s.near === counter.id);
	// every 9th of the button's width answers to the button
	const under = () => page.evaluate(() => {
		const b = document.querySelector('.wgo') as HTMLElement | null;
		if (!b) return null;
		const r = b.getBoundingClientRect();
		const out: boolean[] = [];
		for (let i = 0; i < 9; i++) for (const fy of [0.2, 0.5, 0.8]) out.push(!!document.elementFromPoint(r.left + (r.width * (i + 0.5)) / 9, r.top + r.height * fy)?.closest('.wgo'));
		const sub = b.querySelector('.ws') as HTMLElement | null;
		// (the price is not cut: two lines at most, all of it shown)
		return { all: out.every(Boolean), cut: sub ? sub.scrollHeight > sub.clientHeight + 1 : false };
	});
	for (const [w, h] of [[915, 412], [812, 375], [667, 375]] as const) {
		await page.setViewportSize({ width: w, height: h });
		await page.waitForTimeout(700);
		const u = await under();
		expect(u, `the action button at ${w}x${h}`).toEqual({ all: true, cut: false });
	}
	await page.setViewportSize({ width: 915, height: 412 });
	await page.screenshot({ path: path.join(SHOTS, 'e2e-8-landscape-915.png') });
	for (const [w, h] of [[360, 640], [375, 667], [390, 844], [412, 915]] as const) {
		await page.setViewportSize({ width: w, height: h });
		await page.waitForTimeout(700);
		const hit = await page.evaluate(() => {
			const m = document.querySelector('.wmore') as HTMLElement | null;
			if (!m) return null;
			const r = m.getBoundingClientRect();
			return [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => !!document.elementFromPoint(r.left + r.width * f, r.top + r.height * 0.5)?.closest('.wmore'));
		});
		expect(hit, `"…" at ${w}x${h}`).toEqual([true, true, true, true, true]);
	}
	await page.setViewportSize({ width: 412, height: 915 });
});

test('9. running into a wall stops the run (no running on the spot); the camera stays out at the Jobs counter', async () => {
	test.setTimeout(180_000);
	await walkPref(page);
	devSet(handle, 'at=buka', 'shift=null', 'pendingEvent=null');
	await openVenue(page, 'buka');
	await expect.poll(async () => (await st(page, '__venue')).live, { timeout: 30_000 }).toBe(true);
	// Shift and W: the run goes straight in, away from the camera, until something stops it
	await page.keyboard.down('Shift');
	await page.keyboard.down('KeyW');
	await expect.poll(async () => (await st(page, '__venue')).speed, { timeout: 6000 }).toBeGreaterThan(2.5);
	// (it may slide along a wall to a corner first; held into the corner it stops)
	await expect.poll(async () => (await st(page, '__venue')).speed, { timeout: 20_000 }).toBeLessThan(1);
	const stopped = await st(page, '__venue');
	await page.waitForTimeout(1500);
	const still = await st(page, '__venue');
	await page.keyboard.up('KeyW');
	await page.keyboard.up('Shift');
	expect(Math.hypot(still.x - stopped.x, still.z - stopped.z), 'it stood at the wall').toBeLessThan(0.05);
	expect(still.speed, `held into a wall: ${JSON.stringify(still)}`).toBeLessThan(1);
	expect(still.clip).not.toBe('run');
	// the Jobs counter: its pots stand a step from where you work; the camera goes up over them and stays out
	const w = await page.evaluate(() => (window as unknown as { __venue: { walk(): { spots: { id: string; x: number; z: number }[] } } }).__venue.walk());
	const jobs = w.spots.find((s) => s.id === 'work:jobs')!;
	const cells = (await cellsOf(page, '__venue'))!;
	const s0 = await st(page, '__venue');
	await walkKeys(page, '__venue', route(cells, [s0.x, s0.z], [jobs.x, jobs.z]), (s) => s.near === 'work:jobs');
	await page.waitForTimeout(1800);
	const at = await st(page, '__venue');
	expect(at.dist, `the camera at the Jobs counter ${JSON.stringify(at)}`).toBeGreaterThanOrEqual(2);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-9-jobs-412.png') });
});
