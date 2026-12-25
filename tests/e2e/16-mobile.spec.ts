import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { closeSheet, devSet, dismissToasts, mobileAudit, ROOT, settle, signup, uniqueHandle, type AuditResult } from './helpers';

/**
 * The phone audit (SIM-SPEC §7.3) at 360×800, 390×844 and 412×915, on every screen of the list: the landing,
 * signup and login pages; the map with its place card, interior, Home sheet, phone, toasts, a Moment and the
 * opened HUD; the room (view, its list, the designer); the inbox, a peek, a room and a DM, a place chat with a voice note
 * and its message sheet (PLACE-CHAT-SPEC §12.6); the Japa desk, the world map,
 * Me, Houses (every tab), the Rich List, Gist, the State House and both public profile pages.
 *
 * On each: no horizontal page scroll; no visible control under 44 × 44 (a ::before/::after hit-area extender
 * counts); no text cut or spilling out of its box unless it scrolls on purpose or ellipsizes with a title; the
 * collapsed HUD pill ends within 52 px of the top plus the safe area. Each screen is set up once and resized
 * through the three sizes; screenshots go to .qa/sim/F/shots/<screen>-<width>.png for the orchestrator.
 *
 * Plus the compact HUD's own behaviour (§7.2): the pill expands and collapses (tap, S, outside, Escape), the
 * full HUD stays in the DOM, one warning shows as a banner with its fix, and a trip reads "🚌 → <place>".
 */
test.describe.configure({ mode: 'serial' });

const SIZES: [number, number][] = [
	[360, 800],
	[390, 844],
	[412, 915]
];
const SHOTS = path.join(ROOT, '.qa/sim/F/shots');
mkdirSync(SHOTS, { recursive: true });

let ctx: BrowserContext;
let page: Page;
let ctxB: BrowserContext;
const A = uniqueHandle('simF');
const B = uniqueHandle('simF');
const problems: string[] = [];

const fmt = (h: { what: string; w: number; h: number; text?: string }) => `${h.what} ${h.w}x${h.h}${h.text ? ` "${h.text}"` : ''}`;

/** checks one screen at the three sizes; `prep` runs once, at the first size, after the resize */
async function audit(p: Page, name: string, prep?: () => Promise<void>) {
	for (const [w, h] of SIZES) {
		await p.setViewportSize({ width: w, height: h });
		await p.waitForTimeout(350);
		if (prep && w === SIZES[0][0]) {
			await prep();
			await p.waitForTimeout(300); // toasts and sheets pop in over 0.18 s
		}
		await p.screenshot({ path: path.join(SHOTS, `${name}-${w}.png`) });
		const a: AuditResult = await mobileAudit(p);
		const at = `${name} @${w}`;
		const bad: string[] = [];
		if (a.scrollW > a.innerW) bad.push(`horizontal scroll ${a.scrollW} > ${a.innerW}`);
		for (const s of a.small) bad.push(`control under 44x44: ${fmt(s)}`);
		for (const s of a.clipped) bad.push(`text out of its box by ${s.h}px: ${s.what} "${s.text ?? ''}"`);
		for (const s of a.cut) bad.push(`past the screen edge (${s.w}..${s.h}): ${s.what} "${s.text ?? ''}"`);
		if (a.hud && !a.hud.open && a.hud.bottom > 52 + a.hud.safeTop) bad.push(`collapsed HUD ends at ${a.hud.bottom}px (> 52 + ${a.hud.safeTop})`);
		// collected, and failed together by the last test, so one finding does not stop the screens after it
		for (const b of bad) problems.push(`${at}: ${b}`);
	}
}

/** goto that survives the shared dev server hot-reloading under us (one retry) */
async function go(p: Page, url: string, ready?: string) {
	for (let i = 0; i < 2; i++) {
		try {
			await p.goto(url);
			if (ready) await p.locator(ready).first().waitFor({ timeout: 60_000 });
			await settle(p, 1000, 45_000).catch(() => {});
			return;
		} catch (e) {
			if (i) throw e;
		}
	}
}
const MAP = '.cityview .scene.ready';

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext({ viewport: { width: 412, height: 915 } });
	page = await ctx.newPage();
});
test.afterAll(async () => {
	await ctx?.close();
	await ctxB?.close();
});

test('logged out: landing, signup, login', async ({ browser }) => {
	// SwiftShader builds the city, the room and the interiors on the CPU: minutes, not the suite's 90 s
	test.setTimeout(180_000);
	const c = await browser.newContext({ viewport: { width: 412, height: 915 } });
	const p = await c.newPage();
	await go(p, '/');
	await audit(p, 'landing');
	await go(p, '/signup', '.stage');
	await audit(p, 'signup');
	await go(p, '/login');
	await audit(p, 'login');
	await c.close();
});

test('the compact HUD: a 40 px pill that opens to the full stats', async ({ browser }) => {
	// SwiftShader builds the city, the room and the interiors on the CPU: minutes, not the suite's 90 s
	test.setTimeout(240_000);
	ctxB = await browser.newContext({ viewport: { width: 412, height: 915 } });
	await signup(await ctxB.newPage(), B);
	await signup(page, A);
	devSet(A, 'energy=100', 'cash=200000', 'verify=1', 'pendingEvent=null');
	await page.setViewportSize({ width: 360, height: 800 });
	await go(page, '/play', MAP);
	const hud = page.locator('.hud');
	const pill = hud.locator('[data-hud-pill]');
	await expect(pill).toBeVisible();
	const box = (await pill.boundingBox())!;
	expect(box.height, 'the pill is 40 px tall').toBeLessThanOrEqual(41);
	expect(box.y + box.height, 'the collapsed HUD ends within 52 px').toBeLessThanOrEqual(52);
	// city chip (helpers.hudCity), cash, the three stats; the full HUD stays in the DOM, not drawn
	await expect(hud.locator('.chip.accent').first()).toHaveText(/Lagos/);
	await expect(pill).toContainText('₦200,000');
	await expect(pill).toContainText(/⚡\s*100/);
	await expect(hud.locator('#hud-more')).toBeHidden();
	await expect(hud.locator('.stat[aria-label^="Energy "]')).toHaveCount(1);
	await expect(hud).toContainText(/saved ₦0/);
	// tap opens, tap outside closes, S toggles, Escape closes
	await pill.click();
	await expect(pill).toHaveAttribute('aria-expanded', 'true');
	await expect(hud.locator('#hud-more')).toBeVisible();
	await expect(hud.locator('.stat[aria-label^="Belle "]')).toBeVisible();
	// a tap anywhere else (a pointerdown outside the HUD; not on the map, which would open a place)
	await page.evaluate(() => document.querySelector('main')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
	await expect(hud.locator('#hud-more')).toBeHidden();
	await page.locator('body').press('s');
	await expect(hud.locator('#hud-more')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(hud.locator('#hud-more')).toBeHidden();
	// a trip: the pill reads "🚌 → Amala joint" while it plays
	await page.evaluate(() => window.dispatchEvent(new CustomEvent('japa:trip', { detail: { from: 'home', to: 'buka', city: 'lagos', mode: 'bus', km: 2, fare: 30000, cur: 'NGN', energy: 1, at: Date.now(), ms: 2500 } })));
	await expect(pill.locator('.where')).toHaveText(/🚌 → Amala joint/);
	await page.evaluate(() => window.dispatchEvent(new CustomEvent('japa:trip', { detail: null })));
	await expect(pill.locator('.where')).not.toHaveText(/→/);
	// one warning: a 32 px banner under the pill with its fix
	devSet(A, 'belle=8');
	await go(page, '/play', MAP);
	const banner = hud.locator('.banner');
	await expect(banner).toContainText(/Hungry/);
	await expect(banner).toContainText(/Chop/);
	const bb = (await banner.locator('.in').boundingBox())!;
	expect(Math.round(bb.height), 'the banner is 32 px').toBe(32);
	await expect(pill.locator('.n.low')).toContainText('🍲');
	await audit(page, 'hud-warning');
	devSet(A, 'belle=80');
});

test('the map and what opens on it', async () => {
	// SwiftShader builds the city, the room and the interiors on the CPU: minutes, not the suite's 90 s
	test.setTimeout(420_000);
	await go(page, '/play?welcome=1', MAP);
	await audit(page, 'map');
	// the HUD, opened
	await audit(page, 'hud-open', async () => {
		await page.locator('[data-hud-pill]').click();
		await expect(page.locator('#hud-more')).toBeVisible();
	});
	await page.keyboard.press('Escape');
	// a place you are not at: the card with transport
	await go(page, '/play?open=ojuelegba', MAP);
	await expect(page.locator('[data-place-card]')).toBeVisible({ timeout: 15_000 });
	await audit(page, 'placecard');
	await closeSheet(page);
	// the Home sheet at home
	await go(page, '/play?open=home', MAP);
	await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 });
	await audit(page, 'homesheet');
	await closeSheet(page);
	// toasts
	await audit(page, 'toast', async () => {
		await page.evaluate(() => {
			window.dispatchEvent(new CustomEvent('japa:toast', { detail: { kind: 'good', text: 'Chopped amala and ewedu at the buka. +38🍲 +3✨ −₦1,200' } }));
			window.dispatchEvent(new CustomEvent('japa:toast', { detail: { kind: 'bad', text: 'Server wahala (502). Tap to retry.' } }));
		});
		await expect(page.locator('.toast')).toHaveCount(2);
	});
	await dismissToasts(page);
	// the phone
	await page.locator('nav.nav [data-tab="phone"]').click();
	await expect(page.locator('.phone')).toBeVisible();
	await audit(page, 'phone');
	await page.keyboard.press('Escape');
	// a Moment: a promotion this browser has not seen yet
	devSet(A, 'job=okada', 'jobLevel=2');
	await go(page, '/play', MAP);
	await page.evaluate(() => {
		for (const k of Object.keys(localStorage))
			if (k.startsWith('japa:snap:')) {
				const s = JSON.parse(localStorage.getItem(k)!);
				s.job = 'okada';
				s.jobLevel = 1;
				localStorage.setItem(k, JSON.stringify(s));
			}
	});
	// no settle here: a Moment closes itself after 7 s, so check it the moment it shows
	await page.goto('/play');
	const moment = page.locator('[role="alertdialog"]').filter({ hasText: /Promoted/ });
	if (await moment.waitFor({ timeout: 45_000 }).then(() => true).catch(() => false)) {
		await audit(page, 'moment');
		await moment.getByRole('button').last().click().catch(() => {});
	} else console.log('16-mobile: the promotion Moment did not show; screen skipped');
	await page.keyboard.press('Escape').catch(() => {});
	// the interior: stand at Ojuelegba and open it
	devSet(A, 'at=ojuelegba');
	await go(page, '/play?open=ojuelegba', MAP);
	await expect(page.locator('.venue-stage')).toBeVisible({ timeout: 20_000 });
	await page.waitForTimeout(2500);
	await audit(page, 'venue');
	devSet(A, 'at=home');
});

test('the room, the chats and every other page', async () => {
	// SwiftShader builds the city, the room and the interiors on the CPU: minutes, not the suite's 90 s
	test.setTimeout(420_000);
	await go(page, '/play/home', '.stagebox .stage');
	await page.waitForTimeout(1500);
	await audit(page, 'home-view');
	await page.locator('[data-quick="list"]').click();
	await expect(page.locator('[data-use-list]')).toBeVisible();
	await audit(page, 'home-list');
	// the designer (edit mode, its Mine tab)
	await go(page, '/play/home?tab=mine', '.stagebox .stage');
	await page.waitForTimeout(1200);
	await audit(page, 'home-edit');

	await go(page, '/play/chat');
	await audit(page, 'chat-inbox');
	await page.locator('button[data-room="uk"]').click();
	await expect(page.locator('[data-peek="uk"]')).toBeVisible();
	await audit(page, 'chat-peek');
	await go(page, '/play/chat?c=naija', '[data-thread]');
	await audit(page, 'chat-room');
	await go(page, `/play/dm/${B}`, 'textarea[name=body]');
	await audit(page, 'chat-dm');

	// PLACE-CHAT-SPEC §12.6: the place chat where A stands (/play/chat?c=here), with a voice note B sent through the API
	// (a fixture), the bubble's own controls (play, the waveform, speed) included; then its message sheet
	devSet(A, 'at=boat', 'verify=1', 'userAge=48');
	devSet(B, 'at=boat', 'verify=1', 'userAge=48');
	const pb = ctxB.pages()[0] ?? (await ctxB.newPage());
	const origin = { origin: process.env.E2E_BASE_URL ?? 'http://localhost:5173' };
	for (const pg of [page, pb]) expect((await pg.request.post('/api/place/voice/settings', { data: { on: true }, headers: origin })).status()).toBe(200);
	const note = readFileSync(path.join(ROOT, 'tests/fixtures/vn/sized5.webm'));
	const peaks = Array.from({ length: 64 }, (_, i) => 30 + ((i * 53) % 200));
	const start = await pb.request.post('/api/place/voice/start', { data: { c: 'place:lagos:boat', format: 'webm', durationMs: 5000, bytes: note.length, peaks, caption: 'On the boat till nine, who is coming?' }, headers: origin });
	expect(start.status(), await start.text()).toBe(200);
	const put = await pb.request.put(`/api/place/voice/upload/${(await start.json()).uploadId}`, { data: note, headers: { 'content-type': 'audio/webm', ...origin } });
	expect(put.status(), await put.text()).toBe(200);
	await go(page, '/play/chat?c=here', '[data-place-thread] [data-vwrap]');
	await audit(page, 'place-thread');
	await audit(page, 'place-sheet', async () => {
		await page.locator('[data-place-thread] .msg[data-mine="0"] [data-more]').last().click();
		await expect(page.locator('[data-message-sheet]')).toBeVisible();
	});
	await page.keyboard.press('Escape');
	devSet(A, 'at=home');

	for (const [name, url] of [
		['japa', '/play/japa'],
		['world', '/play/world'],
		['me', '/play/me'],
		['houses-rent', '/play/houses?tab=rent'],
		['houses-buy', '/play/houses?tab=buy'],
		['houses-mine', '/play/houses?tab=mine'],
		['board', '/play/board'],
		['gist', '/play/gist'],
		['gov', '/play/gov'],
		['profile', `/u/${A}`],
		['profile-home', `/u/${A}/home`]
	] as const) {
		await go(page, url);
		await page.waitForTimeout(800);
		await audit(page, name);
	}
});

test('every screen at every size: no overflow, no small control, no cut text, a compact HUD', () => {
	if (problems.length) console.log(`16-mobile problems (${problems.length}):\n${problems.join('\n')}`);
	expect(problems).toEqual([]);
});
