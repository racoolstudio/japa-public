import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { devSet, ROOT, settle, signup, uniqueHandle } from './helpers';

/**
 * SOUND (owner, 15 Oct: "the music and sound effect"), builder B, at 412 × 915: nothing of the audio loads with the page
 * and no AudioContext exists until the first tap, which unlocks the engine; files come only when they are played (the
 * tap's own sound, a place's bed when you walk in, music only after ▶); the 📻 radio plays, skips, and plays on across
 * pages; the Me page's volumes stay after a reload and Sound off stops everything (no context work, no downloads); a
 * mosque is quiet outside prayer and absolutely silent in Jumu'ah (no bed, no effect, the radio held); no audio request
 * fails. The engine's dev hook is window.__sound (sound.svelte.ts).
 */
test.describe.configure({ mode: 'serial' });
const SHOTS = path.join(ROOT, '.qa/audio/builder/shots');
mkdirSync(SHOTS, { recursive: true });

type Snd = {
	live: boolean;
	ctx: string | null;
	hush: number;
	engine: boolean;
	want: { beds: Record<string, { id: string } | null>; hush: Record<string, number>; noMusic: Record<string, boolean>; duck: Record<string, boolean> };
	radio: { on: boolean; i: number; held: string; talk: string };
	gains?: { master: number; fx: number; amb: number; music: number; duck: number };
	beds?: Record<string, string>;
	voices?: string[];
	cached?: string[];
	el?: { src: string; paused: boolean; t: number; routed: boolean } | null;
};
const S = (p: Page) => p.evaluate(() => (window as unknown as { __sound?: { state(): unknown } }).__sound?.state() ?? null) as Promise<Snd | null>;
const log = (p: Page) => p.evaluate(() => [...((window as unknown as { __sound?: { log: string[] } }).__sound?.log ?? [])]);
const venue = (p: Page) => p.locator('.venue-stage');

let ctx: BrowserContext;
let page: Page;
const handle = uniqueHandle('snd');
/** every /audio/ response of the file, in order */
const audio: { path: string; status: number }[] = [];
const since = (n: number) => audio.slice(n).map((a) => a.path);

test.beforeAll(async ({ browser }) => {
	ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true });
	page = await ctx.newPage();
	page.on('response', (r) => {
		const u = new URL(r.url());
		if (u.pathname.startsWith('/audio/')) audio.push({ path: u.pathname, status: r.status() });
	});
	await signup(page, handle, 'lagos');
	devSet(handle, 'pendingEvent=null', 'shift=null', 'energy=60', 'cash=50000');
});
test.afterAll(async () => {
	await ctx?.close();
});

test('1. no audio with the page; the first tap unlocks the engine; only the sounds played load', async () => {
	test.setTimeout(150_000);
	await page.goto('/play');
	await expect(page.locator('[data-radio-btn]')).toBeVisible({ timeout: 30_000 });
	await settle(page);
	// the first load (and the signup before it) fetched no audio at all, and made no AudioContext
	expect(audio, 'audio requests before any tap').toEqual([]);
	const s0 = await S(page);
	expect(s0?.engine).toBe(false);
	expect(s0?.ctx).toBeNull();
	// the first tap: the 📻 button
	await page.locator('[data-radio-btn]').click();
	await expect.poll(async () => (await S(page))?.ctx, { timeout: 20_000 }).toBe('running');
	await expect.poll(async () => (await S(page))?.engine, { timeout: 20_000 }).toBe(true);
	await expect(page.locator('[data-radio-panel]')).toBeVisible();
	await page.waitForTimeout(1500);
	// effects only (the tap, maybe a toast): no music before ▶, no ambience on the map
	const files = since(0);
	expect(files.filter((f) => !/^\/audio\/(manifest\.json|sfx\/[a-z_0-9]+\.m4a)$/.test(f)), `unexpected files: ${files.join(', ')}`).toEqual([]);
	// a tap plays the light tap (fetched once); the next tap plays it from memory: no new download
	await page.locator('[data-radio-panel] [data-radio-talksw]').click();
	await expect.poll(async () => (await log(page)).includes('sfx:ui_tap'), { timeout: 10_000 }).toBe(true);
	const n = audio.length;
	await page.locator('[data-radio-panel] [data-radio-talksw]').click();
	await page.waitForTimeout(800);
	expect(since(n).filter((f) => f.endsWith('ui_tap.m4a'))).toEqual([]);
	expect((await log(page)).filter((l) => l === 'sfx:ui_tap').length).toBeGreaterThanOrEqual(2);
});

test('2. the radio: ▶ plays music (only now downloaded), ⏭ skips, and it plays on across pages', async () => {
	test.setTimeout(120_000);
	const n = audio.length;
	await page.locator('[data-radio-play]').click();
	await expect.poll(async () => (await S(page))?.el?.paused, { timeout: 20_000 }).toBe(false);
	const a = (await S(page))!;
	expect(a.radio.on).toBe(true);
	expect(a.el!.src).toMatch(/\/audio\/music\/music_[a-z_]+\.m4a$/);
	// routed through the context (the volume and the duck work on iPhones too)
	expect(a.el!.routed).toBe(true);
	await expect.poll(async () => (await S(page))?.el?.t ?? 0, { timeout: 15_000 }).toBeGreaterThan(0.5);
	expect(since(n).some((f) => f.startsWith('/audio/music/'))).toBe(true);
	await expect(page.locator('[data-radio-title]')).not.toHaveText('');
	await expect(page.locator('[data-radio-btn]')).toHaveAttribute('data-radio-btn', 'on');
	const title0 = await page.locator('[data-radio-title]').innerText();
	// ⏭: the next track, playing
	await page.locator('[data-radio-next]').click();
	await expect.poll(async () => (await S(page))?.radio.i, { timeout: 10_000 }).toBe((a.radio.i + 1) % 7);
	await expect.poll(async () => { const s = await S(page); return !!s?.el && !s.el.paused && s.el.src !== a.el!.src; }, { timeout: 20_000 }).toBe(true);
	await expect(page.locator('[data-radio-title]')).not.toHaveText(title0);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-2-radio-map-412.png') });
	// another page (a client-side navigation): the music plays on
	await page.locator('[data-radio-panel] .x').click();
	await expect(page.locator('[data-radio-panel]')).toHaveCount(0);
	await page.locator('.nav a[data-tab="me"]').click();
	await page.waitForURL(/\/play\/me/);
	await expect(page.locator('[data-me-sound]')).toBeVisible({ timeout: 20_000 });
	const t1 = (await S(page))!.el!.t;
	await page.waitForTimeout(1500);
	const b = (await S(page))!;
	expect(b.radio.on).toBe(true);
	expect(b.el!.paused).toBe(false);
	expect(b.el!.t).toBeGreaterThan(t1);
});

test('3. Sound off stops everything; the volumes stay after a reload; off means no audio work at all', async () => {
	test.setTimeout(120_000);
	// Sound off: the radio pauses, the master goes to 0, the context stops, a sound asked for is dropped
	await page.locator('[data-sound-master]').click();
	await expect(page.locator('[data-sound-master]')).toHaveAttribute('aria-checked', 'false');
	await expect.poll(async () => (await S(page))?.el?.paused, { timeout: 10_000 }).toBe(true);
	await expect.poll(async () => (await S(page))?.gains?.master ?? 1, { timeout: 10_000 }).toBeLessThan(0.01);
	await expect.poll(async () => (await S(page))?.ctx, { timeout: 10_000 }).toBe('suspended');
	expect((await S(page))?.radio.held).toBe('off');
	await page.evaluate(() => (window as unknown as { __sound: { sfx(id: string): void } }).__sound.sfx('notify'));
	await expect.poll(async () => (await log(page)).includes('drop:notify'), { timeout: 5000 }).toBe(true);
	// Sound on again: the radio comes back (it was on)
	await page.locator('[data-sound-master]').click();
	await expect.poll(async () => (await S(page))?.el?.paused, { timeout: 10_000 }).toBe(false);
	// the volumes, with the keys (a step is 5): effects 70 → 40, ambience 70 → 20
	const fx = page.locator('[data-sound-vol="fx"]'), amb = page.locator('[data-sound-vol="amb"]');
	await fx.focus();
	for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
	await amb.focus();
	for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
	await expect(fx).toHaveValue('40');
	await page.locator('[data-me-sound]').screenshot({ path: path.join(SHOTS, 'e2e-3-me-sound-412.png') });
	const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('japa:sound') ?? 'null'));
	expect(saved).toMatchObject({ on: true, fx: 0.4, amb: 0.2, music: 0.7 });
	await page.reload();
	await expect(page.locator('[data-me-sound]')).toBeVisible({ timeout: 20_000 });
	await expect(fx).toHaveValue('40');
	await expect(amb).toHaveValue('20');
	// a new page: the radio does not start by itself
	expect((await S(page))?.el ?? null).toBeNull();
	// off, then a reload and taps: no AudioContext, no engine, no download
	await page.locator('[data-sound-master]').click();
	await expect(page.locator('[data-sound-master]')).toHaveAttribute('aria-checked', 'false');
	await page.reload();
	await expect(page.locator('[data-me-sound]')).toBeVisible({ timeout: 20_000 });
	const n = audio.length;
	await page.locator('#snd-h').click();
	await page.locator('.nav a[data-tab="me"]').click();
	await page.waitForTimeout(1000);
	const off = (await S(page))!;
	expect(off.live).toBe(false);
	expect(off.engine).toBe(false);
	expect(off.ctx).toBeNull();
	expect(since(n)).toEqual([]);
	// back on for the rest of the file
	await page.locator('[data-sound-master]').click();
	await expect(page.locator('[data-sound-master]')).toHaveAttribute('aria-checked', 'true');
});

test("4. a place's bed loads as you walk in (the bank: its queue), your footsteps on its floor, the door behind you", async () => {
	test.setTimeout(150_000);
	devSet(handle, 'at=marina', 'shift=null', 'pendingEvent=null');
	await page.evaluate(() => { try { localStorage.setItem('japa:walk', 'on'); localStorage.setItem('japa:walkHint', 'seen'); } catch { /* */ } });
	await page.goto('/play?open=marina');
	await expect(venue(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await settle(page, 1000);
	const n = audio.length;
	// a key (E turns the view in Walk mode): the engine, then the bank's bed (and only that bed)
	await page.keyboard.press('KeyE');
	await expect.poll(async () => (await S(page))?.beds?.place, { timeout: 20_000 }).toBe('amb_bank_queue');
	expect(since(n).filter((f) => f.startsWith('/audio/amb/'))).toEqual(['/audio/amb/amb_bank_queue.m4a']);
	expect(since(n).some((f) => f.startsWith('/audio/music/'))).toBe(false);
	// Walk mode: W walks you, your steps on the bank's tiles
	await expect(venue(page)).toHaveAttribute('data-walk', 'on', { timeout: 20_000 });
	await page.keyboard.down('KeyW');
	await page.waitForTimeout(1500);
	await page.keyboard.up('KeyW');
	await expect.poll(async () => (await log(page)).some((l) => /^sfx:foot_tile_[123]$/.test(l)), { timeout: 10_000 }).toBe(true);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-4-bank-412.png') });
	// out: the door shuts behind you and the bed goes
	await page.locator('.venue-stage .vs-bar .hb').first().click();
	await expect(venue(page)).toHaveCount(0, { timeout: 15_000 });
	await expect.poll(async () => (await log(page)).includes('sfx:door_close'), { timeout: 10_000 }).toBe(true);
	await expect.poll(async () => (await S(page))?.beds?.place ?? null, { timeout: 10_000 }).toBeNull();
});

test("5. a mosque: quiet outside prayer (room tone, no music); absolutely silent in Jumu'ah (no bed, no effect, the radio held)", async () => {
	test.setTimeout(180_000);
	// Friday 13:20 Lagos: Jumu'ah
	await page.goto('/dev/venues?place=lagos:mosque&thumbs=0&now=2026-10-16T12:20:00Z');
	await expect(venue(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await settle(page, 1000);
	await page.locator('.venue-stage [data-radio-btn]').click();
	await expect.poll(async () => (await S(page))?.engine, { timeout: 20_000 }).toBe(true);
	const j = (await S(page))!;
	expect(j.hush).toBe(2);
	expect(j.want.beds.place ?? null).toBeNull();
	await expect.poll(async () => (await S(page))?.gains?.master ?? 1, { timeout: 10_000 }).toBeLessThan(0.01);
	// the radio is held: ▶ does not start it
	await page.locator('[data-radio-play]').click();
	await expect(page.locator('[data-radio-held]')).toBeVisible();
	await page.screenshot({ path: path.join(SHOTS, 'e2e-5-jumuah-radio-412.png') });
	const r = (await S(page))!;
	expect(r.radio.held).toBe('hall');
	expect(r.el?.paused ?? true).toBe(true);
	// a tap, a door, a toast: nothing plays
	const before = (await log(page)).length;
	await page.evaluate(() => { const s = (window as unknown as { __sound: { sfx(id: string): void } }).__sound; s.sfx('ui_tap'); s.sfx('door_open'); s.sfx('toast'); });
	await page.waitForTimeout(800);
	const l = (await log(page)).slice(before);
	expect(l.filter((x) => x.startsWith('sfx:'))).toEqual([]);
	expect(l).toEqual(expect.arrayContaining(['drop:ui_tap', 'drop:door_open', 'drop:toast']));
	expect(Object.keys((await S(page))?.beds ?? {})).toEqual([]);
	// Tuesday 10:00 Lagos: no congregation; the hall is quiet: its room tone, effects at half, no music
	await page.goto('/dev/venues?place=lagos:mosque&thumbs=0&now=2026-10-13T09:00:00Z');
	await expect(venue(page)).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
	await settle(page, 1000);
	await page.keyboard.press('KeyE');
	await expect.poll(async () => (await S(page))?.beds?.place, { timeout: 20_000 }).toBe('amb_mosque_quiet');
	const q = (await S(page))!;
	expect(q.hush).toBe(1);
	expect(q.want.noMusic.hall).toBe(true);
	await expect.poll(async () => (await S(page))?.gains?.music ?? 1, { timeout: 10_000 }).toBeLessThan(0.01);
	expect((await S(page))!.gains!.master).toBeGreaterThan(0.9);
});

test('6. no audio request failed, and every file came from static/audio', async () => {
	expect(audio.length).toBeGreaterThan(0);
	expect(audio.filter((a) => a.status >= 400), JSON.stringify(audio.filter((a) => a.status >= 400))).toEqual([]);
	expect(audio.filter((a) => !/^\/audio\/(manifest\.json|(sfx|amb|music)\/[a-z_0-9]+\.m4a)$/.test(a.path))).toEqual([]);
});

test('7. /credits lists every sound and track with its licence, and /privacy and the Me page link to it', async () => {
	test.setTimeout(60_000);
	const man = await (await page.request.get('/audio/manifest.json')).json() as { items: { id: string; kind: string }[] };
	// footsteps are one row per floor (three takes each)
	const rows = new Set(man.items.map((i) => i.id.replace(/^(foot_[a-z]+)_\d$/, '$1')));
	await page.goto('/credits');
	await expect(page.locator('[data-credits]')).toBeVisible();
	await expect(page.locator('[data-credit]')).toHaveCount(rows.size);
	for (const id of rows) await expect(page.locator(`[data-credit="${id}"]`)).toHaveCount(1);
	// each row names a licence (CC0 or public domain)
	const texts = await page.locator('[data-credit]').allInnerTexts();
	expect(texts.filter((t) => !/CC0|Public domain/i.test(t))).toEqual([]);
	await page.screenshot({ path: path.join(SHOTS, 'e2e-7-credits-412.png') });
	await page.goto('/privacy');
	await expect(page.locator('#sound a[href="/credits"]')).toHaveCount(1);
	await page.goto('/play/me');
	await expect(page.locator('[data-me-sound] a[href="/credits"]')).toHaveCount(1);
});
