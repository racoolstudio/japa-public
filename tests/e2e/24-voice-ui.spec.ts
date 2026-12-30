import { test, expect, chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { devSet, mobileAudit, PASSWORD, ROOT, uniqueHandle } from './helpers';
import { unpackPeaks } from '../../src/lib/sim/placeChat.ts';

/**
 * Voice notes, the client (PLACE-CHAT-SPEC §12.6, builder C): the real composer, recorder, bubble and player in
 * /play/chat?c=here, with Chromium's fake microphone fed tests/fixtures/vn/speech5.wav (launch flags below).
 *
 * Chromium's fake capture device does not always start (on the builder's Mac it hung for half an hour while other
 * suites were running, then worked: getUserMedia never resolved and the audio service reported "Maximum allowed input
 * device limit reached or an OS failure occurred"). The suite probes the device once, in a browser of its own; when it
 * cannot start, the dev-only hook window.__vnTest = { fakeMic, fakeMicWav } plays the same speech5.wav
 * through the page's AudioContext into a MediaStream instead, and the run says so. MediaRecorder, the decode after stop,
 * the WebM Duration patch, the upload, the server's sniff and playback are the real ones either way.
 *
 * Two throwaway Lagos players (vnC_…) at the library: A records, B listens. Accounts are made by form POST.
 */
test.describe.configure({ mode: 'serial' });

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const WAV = path.join(ROOT, 'tests/fixtures/vn/speech5.wav');
const WAV_B64 = readFileSync(WAV).toString('base64');
const SHOTS = path.join(ROOT, '.qa/vn/C/shots');
mkdirSync(SHOTS, { recursive: true });
const VENUE = 'library';
const KEY = `place:lagos:${VENUE}`;
const SIZES: [number, number][] = [
	[412, 915],
	[360, 800],
	[390, 844]
];

const LAUNCH_ARGS = [
	'--use-angle=swiftshader',
	'--enable-unsafe-swiftshader',
	'--ignore-gpu-blocklist',
	'--enable-webgl',
	'--use-fake-ui-for-media-stream',
	'--use-fake-device-for-media-stream',
	`--use-file-for-fake-audio-capture=${WAV}`
];

test.use({
	viewport: { width: 412, height: 915 },
	permissions: ['microphone'],
	launchOptions: { args: LAUNCH_ARGS }
});

let device = false;
let ctxA: BrowserContext;
let ctxB: BrowserContext;
let a: Page;
let b: Page;
const A = uniqueHandle('vnC_a');
const B = uniqueHandle('vnC_b');
const csp: string[] = [];

/** a message as GET /api/place/chat sends it: peaks packed in 64 characters (6 bits each), no look (the page's `senders` has it) */
type Voice = { id: string | null; format: string; durationMs: number; bytes: number; peaks: string; locked: string | null };
type Msg = { id: number; handle: string; kind: string; body: string; mine: boolean; voice?: Voice };


/**
 * Can this host's Chromium open its fake microphone? Once per run (4 s), in a browser of its own: when the capture
 * cannot start, that browser's audio service stays stuck, and a page in it could not even make an AudioContext.
 */
async function probeDevice(): Promise<boolean> {
	const browser = await chromium.launch({ args: LAUNCH_ARGS });
	const ctx = await browser.newContext({ permissions: ['microphone'] });
	const p = await ctx.newPage();
	await p.goto(`${BASE}/manifest.webmanifest`);
	const r = await p.evaluate(async () => {
		try {
			const s = await Promise.race([navigator.mediaDevices.getUserMedia({ audio: true }), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))]);
			s.getTracks().forEach((t) => t.stop());
			return 'ok';
		} catch (e) {
			return `${(e as Error).name}: ${(e as Error).message}`;
		}
	});
	await ctx.close().catch(() => {});
	await browser.close().catch(() => {});
	console.log(`[24-voice-ui] Chromium fake microphone: ${r === 'ok' ? 'works (speech5.wav through --use-file-for-fake-audio-capture)' : `cannot start here (${r}); using the dev hook that plays speech5.wav into a MediaStream`}`);
	return r === 'ok';
}

/** the init script every page here gets: Vite's HMR socket kept away, the fake-mic hook when the device cannot start,
 * and a CSP-violation log */
async function prepContext(ctx: BrowserContext) {
	// other builders edit the tree while this runs: keep Vite's HMR socket away (no mid-test reloads, no error overlay)
	await ctx.addInitScript(
		({ wav, fake }) => {
			const WS = window.WebSocket;
			window.WebSocket = function (url: string | URL, protocols?: string | string[]) {
				return String(protocols ?? '').includes('vite') ? new WS('ws://127.0.0.1:1/') : new WS(url, protocols);
			} as unknown as typeof WebSocket;
			const hooks: Record<string, unknown> = { log: [] };
			if (fake) {
				const bin = atob(wav);
				const u = new Uint8Array(bin.length);
				for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
				hooks.fakeMic = true;
				hooks.fakeMicWav = u.buffer;
			}
			(window as unknown as { __vnTest: unknown }).__vnTest = hooks;
			const w = window as unknown as { __csp: string[] };
			w.__csp = [];
			document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
		},
		{ wav: device ? '' : WAV_B64, fake: !device }
	);
}

async function newPlayer(browser: Browser, handle: string): Promise<{ ctx: BrowserContext; page: Page }> {
	const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, permissions: ['microphone'], baseURL: BASE });
	await prepContext(ctx);
	const form = new URLSearchParams({ handle, email: `${handle}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1992' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await ctx.request.post('/signup', { data: form.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE } });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') break;
		if (j?.status === 429 && i < 7) {
			await new Promise((res) => setTimeout(res, 11_000));
			continue;
		}
		throw new Error(`signup failed for @${handle}: ${JSON.stringify(j).slice(0, 200)}`);
	}
	devSet(handle, 'verify=1', 'cooldowns.adultAt=0', 'userAge=48', `at=${VENUE}`, 'stamps=lagos');
	const page = await ctx.newPage();
	page.on('console', (m) => {
		if (/Content.Security.Policy|Refused to (load|connect|play|execute)/i.test(m.text())) csp.push(`${handle}: ${m.text()}`);
	});
	return { ctx, page };
}

async function api(p: Page, method: 'GET' | 'POST', url: string, data?: unknown) {
	const r = method === 'GET' ? await p.request.get(url) : await p.request.post(url, { data: data ?? {}, headers: { origin: BASE } });
	return { status: r.status(), body: (await r.json().catch(() => null)) as Record<string, unknown> | null };
}
async function messages(p: Page): Promise<Msg[]> {
	const r = await api(p, 'GET', '/api/place/chat');
	expect(r.status, `thread: ${JSON.stringify(r.body).slice(0, 200)}`).toBe(200);
	return (r.body as unknown as { messages: Msg[] }).messages;
}
const log = (p: Page) => p.evaluate(() => [...(((window as unknown as { __vnTest?: { log?: string[] } }).__vnTest?.log) ?? [])]);
const clearLog = (p: Page) => p.evaluate(() => (((window as unknown as { __vnTest: { log: string[] } }).__vnTest.log.length = 0)));
const hook = (p: Page, k: string, v: unknown) => p.evaluate(([k2, v2]) => (((window as unknown as { __vnTest: Record<string, unknown> }).__vnTest[k2 as string] = v2)), [k, v] as const);
const composer = (p: Page) => p.locator('[data-place-composer]');
const state = (p: Page) => composer(p).getAttribute('data-vn-state');
const mic = (p: Page) => p.locator('[data-vn-mic]');

async function openThread(p: Page) {
	await p.goto('/play/chat?c=here');
	await expect(p.locator('[data-place-thread]')).toBeVisible({ timeout: 30_000 });
	await expect(composer(p)).toBeVisible({ timeout: 20_000 });
	// hydrated: the client swapped Send for 🎙️
	await expect(mic(p)).toBeVisible({ timeout: 20_000 });
}
async function micCenter(p: Page) {
	const box = await mic(p).boundingBox();
	if (!box) throw new Error('no 🎙️ on screen');
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
/** press 🎙️ with the mouse; returns once the press is down */
async function press(p: Page) {
	const c = await micCenter(p);
	await p.mouse.move(c.x, c.y);
	await p.mouse.down();
	return c;
}
async function expectState(p: Page, s: string, timeout = 10_000) {
	await expect(composer(p)).toHaveAttribute('data-vn-state', s, { timeout });
}
/** hold 🎙️ for `ms` after the recording started, then let go */
async function hold(p: Page, ms: number) {
	await press(p);
	await expectState(p, 'hold');
	await p.waitForTimeout(ms);
	await p.mouse.up();
}
async function myVoiceCount(p: Page) {
	return (await messages(p)).filter((m) => m.mine && m.kind === 'voice').length;
}

test.beforeAll(async ({ browser }) => {
	test.setTimeout(240_000);
	device = await probeDevice();
	({ ctx: ctxA, page: a } = await newPlayer(browser, A));
	({ ctx: ctxB, page: b } = await newPlayer(browser, B));
	// an empty room: anything older in it is aged out and swept (dev hooks)
	expect((await api(a, 'POST', '/api/dev/place-age', { c: KEY, hours: 25 })).status).toBe(200);
	expect((await api(a, 'POST', '/api/dev/place-sweep', {})).status).toBe(200);
	// B listens: voice notes on through the API (A turns them on through the sheet)
	const on = await api(b, 'POST', '/api/place/voice/settings', { on: true });
	expect(on.status, JSON.stringify(on.body)).toBe(200);
});

test.afterAll(async () => {
	await ctxA?.close().catch(() => {});
	await ctxB?.close().catch(() => {});
});

test('the turn-on sheet appears on the first 🎙️; Turn on switches voice notes on', async () => {
	await openThread(a);
	await mic(a).click();
	const sheet = a.locator('[data-voice-sheet]');
	await expect(sheet).toBeVisible();
	await expect(sheet).toContainText('Anyone who comes to this place in the next 24 hours can hear yours.');
	await expect(sheet).toContainText('never in our backups');
	await expect(await state(a)).toBe('idle');
	await sheet.locator('[data-voice-on]').click();
	await expect(sheet).toBeHidden({ timeout: 15_000 });
	const r = await api(a, 'GET', '/api/place/voice/settings');
	expect(r.body).toEqual({ on: true });
	expect(await log(a)).toContain('sheet:on');
});

let first: Msg;

test('the first hold after a fresh page load records and sends; its stored peaks are not flat', async () => {
	await a.reload();
	await expect(mic(a)).toBeVisible({ timeout: 30_000 });
	await clearLog(a);
	const before = await myVoiceCount(a);
	// no click before it: the press itself is the first thing on this page
	await hold(a, 2300);
	await expect.poll(async () => (await log(a)).find((l) => l.startsWith('take:')) ?? '', { timeout: 15_000 }).toMatch(/^take:ok:(webm|ogg|mp4):\d+:\d+:decoded:/);
	const mine = a.locator('.vbubble.mine[data-vn-view="full"]').last();
	await expect(mine.locator('.tick.ok')).toBeVisible({ timeout: 20_000 });
	await expect.poll(() => myVoiceCount(a), { timeout: 10_000 }).toBe(before + 1);
	first = (await messages(a)).filter((m) => m.mine && m.kind === 'voice').at(-1)!;
	const v = first.voice!;
	expect(v.peaks, 'packed peaks: 64 base64url characters').toMatch(/^[A-Za-z0-9_-]{64}$/);
	const peaks = unpackPeaks(v.peaks);
	expect(peaks).toHaveLength(64);
	expect(Math.max(...peaks), 'highest peak').toBeGreaterThanOrEqual(3);
	expect(new Set(peaks).size, 'distinct peak values (a flat waveform has one or two)').toBeGreaterThan(10);
	expect(v.durationMs, 'server-measured length of a ~2.3 s hold').toBeGreaterThan(1500);
	expect(v.durationMs).toBeLessThan(3500);
	expect(v.format).toBe('webm');
	console.log(`[24-voice-ui] first hold: ${v.format}, ${v.bytes} B, ${v.durationMs} ms, peaks max ${Math.max(...peaks)}; log ${JSON.stringify(await log(a))}`);
});

test('B hears it: the right length, the dot goes, the waveform stays put', async () => {
	await openThread(b);
	const bubble = b.locator(`.vbubble[data-vn-key="m:${first.id}"]`);
	await expect(bubble).toBeVisible({ timeout: 20_000 });
	await expect(bubble).toHaveAttribute('data-vn-view', 'full');
	await expect(bubble.locator('.dot')).toBeVisible();
	await expect(bubble.locator('.len')).toContainText(/0:0\d · \d+ KB/);
	await clearLog(b);
	await bubble.locator('[data-vn-play]').click();
	await expect.poll(async () => (await log(b)).some((l) => l === `play:m:${first.id}`), { timeout: 20_000 }).toBe(true);
	await expect(bubble).toHaveAttribute('data-vn-phase', 'playing');
	await expect(bubble.locator('.len')).toContainText(/\d:\d\d \/ \d:\d\d/);
	const ended = await expect
		.poll(async () => (await log(b)).find((l) => l.startsWith(`ended:m:${first.id}:`)) ?? '', { timeout: 20_000 })
		.toMatch(/^ended:/)
		.then(async () => (await log(b)).find((l) => l.startsWith(`ended:m:${first.id}:`))!);
	const playedMs = Number(ended.split(':').pop());
	expect(Math.abs(playedMs - first.voice!.durationMs), `played ${playedMs} ms of a ${first.voice!.durationMs} ms note`).toBeLessThan(400);
	await expect(bubble.locator('.dot')).toHaveCount(0);
});

test('speed cycles 1x → 1.5x → 2x → 1x and is remembered on the device', async () => {
	const spd = b.locator(`.vbubble[data-vn-key="m:${first.id}"] [data-vn-speed]`);
	await expect(spd).toHaveText('1x');
	await spd.click();
	await expect(spd).toHaveText('1.5x');
	await expect(spd).toHaveAttribute('aria-label', 'Playback speed, 1.5 times. Change.');
	await spd.click();
	await expect(spd).toHaveText('2x');
	expect(await b.evaluate(() => localStorage.getItem('japa:vn-speed'))).toBe('2');
	await spd.click();
	await expect(spd).toHaveText('1x');
	const box = await spd.boundingBox();
	expect(box!.width).toBeGreaterThanOrEqual(44);
	expect(box!.height).toBeGreaterThanOrEqual(44);
});

test('a tap starts hands-free (also with the mic 600 ms late); Stop → preview with a caption → Send', async () => {
	// a quick tap: hands-free, not "too short"
	await clearLog(a);
	await press(a);
	await a.waitForTimeout(90);
	await a.mouse.up();
	await expectState(a, 'locked');
	await expect(a.locator('[data-record-bar="locked"]')).toBeVisible();
	await a.waitForTimeout(1600);
	await a.locator('[data-vn-stop]').click();
	await expectState(a, 'preview');
	const token = `vnC ${randomBytes(4).toString('hex')}`;
	await a.locator('[data-vn-caption]').fill(token);
	await a.locator('[data-vn-preview] [data-vn-send]').click();
	await expectState(a, 'idle');
	const sent = a.locator('.vbubble.mine').filter({ hasText: token });
	await expect(sent.locator('.tick.ok')).toBeVisible({ timeout: 20_000 });
	expect((await messages(a)).some((m) => m.kind === 'voice' && m.body === token)).toBe(true);
	// the stream 600 ms late (longer than the tap): still hands-free
	await hook(a, 'micDelayMs', 600);
	await clearLog(a);
	await press(a);
	await a.waitForTimeout(80);
	await a.mouse.up();
	await expectState(a, 'locked');
	expect((await log(a)).find((l) => l.startsWith('arrival:'))).toMatch(/^arrival:handsfree:(6|7|8|9)\d\d$/);
	await a.locator('[data-record-bar="locked"] [data-vn-delete]').click();
	await expectState(a, 'idle');
	await hook(a, 'micDelayMs', 0);
});

test('Enter on 🎙️ (a click with no pointerdown) starts hands-free; Escape cancels', async () => {
	await clearLog(a);
	await mic(a).focus();
	await a.keyboard.press('Enter');
	await expectState(a, 'locked');
	expect(await log(a)).toContain('click:handsfree');
	await a.keyboard.press('Escape');
	await expectState(a, 'idle');
	await expect(a.locator('[data-vn-note]')).toHaveText('Cancelled');
});

test('on a touchscreen a quick tap starts hands-free too: the tap\'s own click never lands on ➤ (gate)', async ({ browser }) => {
	// the play review's must-fix: with touch, the click that follows touchend hit the locked bar's ➤ in the mic's place
	const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, permissions: ['microphone'], baseURL: BASE, storageState: await ctxA.storageState() });
	await prepContext(ctx);
	const p = await ctx.newPage();
	try {
		await openThread(p);
		const cdp = await ctx.newCDPSession(p);
		for (const ms of [80, 150]) {
			await clearLog(p);
			const c = await micCenter(p);
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] });
			await p.waitForTimeout(ms);
			await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
			await expectState(p, 'locked');
			await p.waitForTimeout(1500);
			await expectState(p, 'locked', 1000);
			await expect(p.locator('[data-vn-note]').filter({ hasText: /Too short/ })).toHaveCount(0);
			console.log(`[24-voice-ui] touch tap ${ms} ms: ${(await log(p)).filter((l) => /^(arrival|release|ghost)/.test(l)).join(' ')}`);
			await p.locator('[data-record-bar="locked"] [data-vn-delete]').tap();
			await expectState(p, 'idle');
		}
	} finally {
		await ctx.close().catch(() => {});
	}
});

test('slide left cancels, slide up locks, a short press is too short', async () => {
	const count = await myVoiceCount(a);
	// slide left past 30 % of the width (≤ 120 px)
	const c = await press(a);
	await expectState(a, 'hold');
	await a.waitForTimeout(500);
	for (let dx = 20; dx <= 160; dx += 20) await a.mouse.move(c.x - dx, c.y);
	await expectState(a, 'idle');
	await a.mouse.up();
	await expect(a.locator('[data-vn-note]')).toHaveText('Cancelled');
	// slide up 72 px: locked; letting go keeps recording
	const c2 = await press(a);
	await expectState(a, 'hold');
	for (let dy = 15; dy <= 90; dy += 15) await a.mouse.move(c2.x, c2.y - dy);
	await expectState(a, 'locked');
	await a.mouse.up();
	await a.waitForTimeout(400);
	await expectState(a, 'locked');
	await a.locator('[data-record-bar="locked"] [data-vn-delete]').click();
	await expectState(a, 'idle');
	// held 600 ms in all: past the 350 ms tap, under 1 s recorded
	await press(a);
	await a.waitForTimeout(600);
	await a.mouse.up();
	await expect(a.locator('[data-vn-note]')).toHaveText('Too short. Hold to record, or tap 🎙️ for hands-free.');
	expect(await myVoiceCount(a)).toBe(count);
});

test('the time limit stops into the preview (a 3 s dev limit for 60 s), never sends by itself', async () => {
	const count = await myVoiceCount(a);
	await hook(a, 'maxMs', 3000);
	await press(a);
	await expectState(a, 'hold');
	// the finger stays down past the limit
	await expectState(a, 'preview', 8000);
	await expect(a.locator('[data-vn-preview]')).toContainText('60 seconds is the limit.');
	await a.mouse.up();
	await a.waitForTimeout(500);
	await expectState(a, 'preview');
	expect(await myVoiceCount(a)).toBe(count);
	await a.locator('[data-vn-preview] [data-vn-delete]').click();
	await expectState(a, 'idle');
	await hook(a, 'maxMs', 0);
});

/** the page hidden (an app switch, the screen locked): visibilityState reads 'hidden' and the event fires */
async function hide(p: Page, hidden: boolean) {
	await p.evaluate((h) => {
		if (h) Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
		else delete (document as unknown as { visibilityState?: string }).visibilityState;
		document.dispatchEvent(new Event('visibilitychange'));
	}, hidden);
}

test('the page hidden while recording: under 1 s is thrown away, 1 s or more becomes a preview', async () => {
	const count = await myVoiceCount(a);
	await mic(a).focus();
	await a.keyboard.press('Enter');
	await expectState(a, 'locked');
	await a.waitForTimeout(300);
	await hide(a, true);
	await expectState(a, 'idle');
	await hide(a, false);
	await mic(a).focus();
	await a.keyboard.press('Enter');
	await expectState(a, 'locked');
	await a.waitForTimeout(1600);
	await hide(a, true);
	await expectState(a, 'preview');
	await hide(a, false);
	await expect(a.locator('[data-vn-preview]')).toContainText('Recording stopped when you left Japa. Send it or delete it?');
	await a.locator('[data-vn-preview] [data-vn-delete]').click();
	await expectState(a, 'idle');
	expect(await myVoiceCount(a)).toBe(count);
});

test('pointercancel (a call, an edge gesture) keeps a preview', async () => {
	await press(a);
	await expectState(a, 'hold');
	await a.waitForTimeout(1500);
	await mic(a).dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true });
	await expectState(a, 'preview');
	await expect(a.locator('[data-vn-preview]')).toContainText('Recording stopped when you left Japa.');
	await a.mouse.up();
	await a.locator('[data-vn-preview] [data-vn-delete]').click();
	await expectState(a, 'idle');
});

test('play-on with the tone off: the next note in the run starts by itself, no tone', async () => {
	// two short notes in a row from A
	for (let i = 0; i < 2; i++) {
		const n = await myVoiceCount(a);
		await hold(a, 1400);
		await expect.poll(() => myVoiceCount(a), { timeout: 20_000 }).toBe(n + 1);
	}
	const voices = (await messages(a)).filter((m) => m.kind === 'voice');
	const [n1, n2] = voices.slice(-2);
	await b.evaluate(() => localStorage.setItem('japa:vn-sounds', 'off'));
	await openThread(b);
	await clearLog(b);
	const b1 = b.locator(`.vbubble[data-vn-key="m:${n1.id}"]`);
	await expect(b1).toBeVisible({ timeout: 20_000 });
	await b1.locator('[data-vn-play]').click();
	await expect.poll(async () => (await log(b)).some((l) => l === `play:m:${n2.id}`), { timeout: 25_000 }).toBe(true);
	const l = await log(b);
	expect(l).toContain(`play:m:${n1.id}`);
	expect(l.some((x) => x.startsWith(`ended:m:${n1.id}:`))).toBe(true);
	expect(l).toContain('tone:next:off');
	expect(l.filter((x) => x.endsWith(':played'))).toEqual([]);
	await expect.poll(async () => (await log(b)).some((x) => x.startsWith(`ended:m:${n2.id}:`)), { timeout: 20_000 }).toBe(true);
});

test('a play on slow 3G still starts (unlock in the tap, then the slow fetch)', async () => {
	await openThread(b);
	const target = b.locator(`.vbubble[data-vn-key="m:${first.id}"]`);
	await expect(target).toBeVisible({ timeout: 20_000 });
	const cdp = await ctxB.newCDPSession(b);
	await cdp.send('Network.enable');
	// DevTools' "Slow 3G": 400 kbit/s down and up, 2 s latency
	await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 2000, downloadThroughput: 50_000, uploadThroughput: 50_000 });
	try {
		await clearLog(b);
		await target.locator('[data-vn-play]').click();
		await expect(target).toHaveAttribute('data-vn-phase', 'loading');
		await expect.poll(async () => (await log(b)).includes(`play:m:${first.id}`), { timeout: 30_000 }).toBe(true);
		await expect(target).toHaveAttribute('data-vn-phase', 'playing');
	} finally {
		await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
		await cdp.detach().catch(() => {});
	}
});

test('screenshots at 412×915, 360×800, 390×844: recording, locked, preview, bubble, settings; no sideways scroll, controls ≥ 44×44', async () => {
	test.setTimeout(240_000);
	const bad: string[] = [];
	const audit = async (p: Page, what: string, scope: string) => {
		const r = await mobileAudit(p);
		if (r.scrollW > r.innerW) bad.push(`${what}: horizontal scroll ${r.scrollW} > ${r.innerW}`);
		// only the voice parts are mine: the composer, the bubbles, the sheet
		const mine = (s: { what: string }) => /vbubble|data-vn|data-place-composer|data-voice|pcomp|rbar|preview|mic|spd|play|retry|turnon/.test(s.what);
		for (const s of r.small.filter(mine)) bad.push(`${what}: under 44×44: ${s.what} ${s.w}×${s.h} "${s.text ?? ''}"`);
		for (const s of [...r.clipped, ...r.cut].filter(mine)) bad.push(`${what}: text cut: ${s.what} "${s.text ?? ''}"`);
		void scope;
	};
	for (const [w, h] of SIZES) {
		const tag = `${w}x${h}`;
		await a.setViewportSize({ width: w, height: h });
		await openThread(a);
		// recording (hold): the shot is taken with the finger down
		await press(a);
		await expectState(a, 'hold');
		await a.waitForTimeout(1200);
		await a.screenshot({ path: path.join(SHOTS, `${tag}-recording.png`) });
		await audit(a, `${tag} recording`, 'composer');
		// slide up: locked
		const c = await micCenter(a).catch(() => null);
		if (c) for (let dy = 15; dy <= 90; dy += 15) await a.mouse.move(c.x, c.y - dy);
		await expectState(a, 'locked');
		await a.mouse.up();
		await a.waitForTimeout(800);
		await a.screenshot({ path: path.join(SHOTS, `${tag}-locked.png`) });
		await audit(a, `${tag} locked`, 'composer');
		await a.locator('[data-vn-stop]').click();
		await expectState(a, 'preview');
		await a.locator('[data-vn-caption]').fill('Who is going to the Abuja job fair?');
		await a.screenshot({ path: path.join(SHOTS, `${tag}-preview.png`) });
		await audit(a, `${tag} preview`, 'composer');
		await a.locator('[data-vn-preview] [data-vn-delete]').click();
		await expectState(a, 'idle');
		// bubbles: B's view (theirs, played and not)
		await b.setViewportSize({ width: w, height: h });
		await openThread(b);
		await b.waitForTimeout(500);
		await b.screenshot({ path: path.join(SHOTS, `${tag}-bubble.png`) });
		await audit(b, `${tag} bubbles`, 'thread');
		// each voice bubble at most 72 % of its row (320 px cap) and its ⋯ inside the screen
		const widths = await b.$$eval('.vbubble', (els) => els.map((e) => ({ w: e.getBoundingClientRect().width, row: (e.closest('.msg') as HTMLElement | null)?.getBoundingClientRect().width ?? 0 })));
		for (const x of widths) if (x.row && x.w > Math.min(0.72 * x.row, 320) + 1) bad.push(`${tag}: a voice bubble is ${Math.round(x.w)} px in a ${Math.round(x.row)} px row`);
		// settings: the Me card (phase 2, U mounts VoiceSettings on /play/me)
		await a.goto('/play/me');
		const vs = a.locator('[data-voice-settings]');
		await expect(vs).toBeVisible({ timeout: 30_000 });
		await vs.scrollIntoViewIfNeeded();
		await a.waitForTimeout(300);
		await a.screenshot({ path: path.join(SHOTS, `${tag}-settings.png`) });
		// the whole Me page must not scroll sideways (a toast or the HUD settling may take a moment: up to 3 s)
		let over: string[] = [];
		for (let i = 0; i < 6; i++) {
			over = await a.evaluate(() => {
				if (document.scrollingElement!.scrollWidth <= innerWidth) return [];
				return [...document.querySelectorAll('body *')]
					.filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5 && getComputedStyle(el).position !== 'fixed')
					.slice(0, 5)
					.map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).split(' ')[0]} "${(el.textContent ?? '').trim().slice(0, 30)}" right ${Math.round(el.getBoundingClientRect().right)}`);
			});
			if (!over.length) break;
			await a.waitForTimeout(500);
		}
		if (over.length) bad.push(`${tag} settings: the page scrolls sideways: ${over.join('; ')}`);
		const card = await vs.evaluate((root) => [...root.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5).map((el) => el.tagName.toLowerCase()));
		if (card.length) bad.push(`${tag} settings: voice rows past the screen edge: ${card.join(', ')}`);
		const inside = await vs.evaluate((root) => {
			const out: string[] = [];
			for (const el of root.querySelectorAll('button, summary, select, input, a.btn')) {
				const t = el.tagName === 'INPUT' ? (el.closest('label') ?? el) : el;
				const b2 = t.getBoundingClientRect();
				if (b2.width > 1 && (b2.width < 43.5 || b2.height < 43.5)) out.push(`${el.tagName.toLowerCase()} "${(t.textContent ?? '').trim().slice(0, 30)}" ${Math.round(b2.width)}×${Math.round(b2.height)}`);
			}
			return out;
		});
		for (const s of inside) bad.push(`${tag} settings: under 44×44: ${s}`);
	}
	await a.setViewportSize({ width: 412, height: 915 });
	await b.setViewportSize({ width: 412, height: 915 });
	expect(bad, bad.join('\n')).toEqual([]);
});

test('no Content-Security-Policy violation while recording, previewing and playing', async () => {
	const inPage = [...(await a.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])), ...(await b.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []))];
	expect([...csp, ...inPage]).toEqual([]);
});
