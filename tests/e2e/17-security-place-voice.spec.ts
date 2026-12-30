import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import { PASSWORD, ROOT, devSet, uniqueHandle } from './helpers';

/**
 * Place chats and voice notes, the server's security (docs/PLACE-CHAT-SPEC.md §12.4), through the JSON API with accounts
 * made by form POST (no 3D signup page). What the dev hooks cannot do (bans, the admin flag, the global and room switches,
 * a stale tick) is written straight into the dev database, as pnpm dev:set does, and put back afterwards. Caps are lowered
 * through the dev-only POST /api/dev/place-caps and reset with {} after each test. Byte searches use random tokens.
 */

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const FX = join(ROOT, 'tests/fixtures/vn');
const DB = join(ROOT, 'data/japa.db');
const PLACE_DB = join(ROOT, 'data/placechat/place.db');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fx = (f: string) => readFileSync(join(FX, f));
const PEAKS = Array.from({ length: 64 }, (_, i) => 12 + ((i * 7) % 90));
/** a random token of letters only (digits could read as a phone number to the contact filter) */
const tok = () => `tok${randomBytes(12).toString('hex').replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)])}`;

interface U {
	handle: string;
	api: APIRequestContext;
}
async function newUser(playwright: Playwright, prefix = 'vnS'): Promise<U> {
	const handle = uniqueHandle(prefix);
	const api = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
	const form = new URLSearchParams({ handle, email: `${handle}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1993' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await api.post('/signup', { data: form.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json' } });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') return { handle, api };
		if (j?.status === 429) {
			await sleep(11_000);
			continue;
		}
		throw new Error(`signup failed for @${handle}: ${JSON.stringify(j).slice(0, 200)}`);
	}
	throw new Error(`signup for @${handle} stayed rate-limited`);
}
/** a qualified voice player at `at` (verified, 18+, two game days old, voice notes on) */
async function ready(u: U, at = 'buka') {
	devSet(u.handle, 'verify=1', 'cooldowns.adultAt=0', 'userAge=48', `at=${at}`, 'stamps=lagos');
	const r = await post(u, '/api/place/voice/settings', { on: true });
	expect(r.status, `voice on for @${u.handle}: ${JSON.stringify(r.body)}`).toBe(200);
}
type Res = { status: number; body: Record<string, unknown> | null; headers: Record<string, string> };
async function post(u: U, path: string, data: unknown): Promise<Res> {
	const r = await u.api.post(path, { data, headers: { 'content-type': 'application/json' } });
	return { status: r.status(), body: (await r.json().catch(() => null)) as Record<string, unknown> | null, headers: r.headers() };
}
async function get(u: U, path: string, headers: Record<string, string> = {}): Promise<Res & { bytes: Buffer }> {
	const r = await u.api.get(path, { headers });
	const bytes = await r.body();
	let body: Record<string, unknown> | null = null;
	if ((r.headers()['content-type'] ?? '').includes('json')) body = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
	return { status: r.status(), body, headers: r.headers(), bytes };
}
type Msg = { id: number; handle: string; kind: string; body: string; voice?: { id: string | null; locked: string | null; format: string; peaks: string } };
type Thread = { room: { channel: string; here: number; open: boolean }; messages: Msg[]; senders: Record<string, { look: unknown }>; gone: { id: number; why: string }[]; me: Record<string, unknown> };
async function thread(u: U): Promise<Thread> {
	const r = await get(u, '/api/place/chat');
	expect(r.status, `thread for @${u.handle}: ${JSON.stringify(r.body)}`).toBe(200);
	const t = r.body as unknown as Thread;
	// the page's shape: a sender's look once, only for handles whose messages are on this page (nobody hidden, blocked or
	// muted leaks a look through `senders`), no look on a message, a voice note's peaks packed in 64 characters
	expect(Object.keys(t.senders).sort(), `senders on @${u.handle}'s page are exactly the handles on it`).toEqual([...new Set(t.messages.map((m) => m.handle))].sort());
	for (const m of t.messages) {
		expect((m as unknown as { look?: unknown }).look, 'no look on a message').toBeUndefined();
		if (m.voice) expect(m.voice.peaks, 'packed peaks').toMatch(/^[A-Za-z0-9_-]{64}$/);
	}
	return t;
}
/** start + PUT; returns both answers */
async function sendNote(u: U, file: string, o: { c?: string; format?: string; durationMs?: number; caption?: string; contentType?: string; bytes?: Buffer } = {}) {
	const bytes = o.bytes ?? fx(file);
	const format = o.format ?? (file.endsWith('.ogg') ? 'ogg' : file.endsWith('.m4a') ? 'mp4' : 'webm');
	const start = await post(u, '/api/place/voice/start', { c: o.c ?? 'place:lagos:buka', format, durationMs: o.durationMs ?? 5000, bytes: bytes.length, peaks: PEAKS, caption: o.caption });
	if (start.status !== 200) return { start, put: null as Res | null, uploadId: null as string | null };
	const uploadId = String(start.body!.uploadId);
	const put = await putNote(u, uploadId, bytes, o.contentType ?? `audio/${format === 'mp4' ? 'mp4' : format}`);
	return { start, put, uploadId };
}
async function putNote(u: U, uploadId: string, bytes: Buffer, contentType: string, headers: Record<string, string> = {}): Promise<Res> {
	const r = await u.api.put(`/api/place/voice/upload/${uploadId}`, { data: bytes, headers: { 'content-type': contentType, 'sec-fetch-site': 'same-origin', ...headers } });
	return { status: r.status(), body: (await r.json().catch(() => null)) as Record<string, unknown> | null, headers: r.headers() };
}
const msgOf = (r: Res | null) => (r?.body?.message ?? null) as (Msg & { voice: { id: string } }) | null;

// ---------------------------------------------------------------- the dev database, as pnpm dev:set writes it
function sql<T = unknown>(q: string, ...args: unknown[]): T {
	const db = new Database(DB);
	db.pragma('busy_timeout = 5000');
	try {
		const s = db.prepare(q);
		return (s.reader ? s.all(...args) : s.run(...args)) as T;
	} finally {
		db.close();
	}
}
const userId = (h: string) => (sql<{ id: number }[]>('SELECT id FROM users WHERE lower(handle) = lower(?)', h)[0]?.id ?? 0);
function ban(h: string, scope: 'voice' | 'place' | 'chat', reason = 'other', untilMs: number | null = 3_600_000): number {
	const now = Date.now();
	sql('INSERT INTO chat_bans (user_id, scope, until, reason, by_user_id, at) VALUES (?, ?, ?, ?, 0, ?)', userId(h), scope, untilMs === null ? null : now + untilMs, reason, now);
	return sql<{ id: number }[]>('SELECT max(id) AS id FROM chat_bans')[0].id;
}
const lift = (id: number) => sql('UPDATE chat_bans SET lifted_at = ? WHERE id = ?', Date.now(), id);
/** sets a global switch; returns a function that puts back what was there */
function flag(key: 'voice' | 'place', value: string): () => void {
	const before = sql<{ value: string; at: number; by: number | null }[]>('SELECT value, at, by_user_id AS by FROM app_flags WHERE key = ?', key)[0];
	sql('INSERT INTO app_flags (key, value, at, by_user_id) VALUES (?, ?, ?, NULL) ON CONFLICT (key) DO UPDATE SET value = excluded.value, at = excluded.at', key, value, Date.now());
	return () => {
		if (before) sql('UPDATE app_flags SET value = ?, at = ?, by_user_id = ? WHERE key = ?', before.value, before.at, before.by, key);
		else sql('DELETE FROM app_flags WHERE key = ?', key);
	};
}
async function caps(u: U, c: Record<string, number>) {
	const r = await post(u, '/api/dev/place-caps', c);
	expect(r.status, JSON.stringify(r.body)).toBe(200);
}
type Files = { files: { path: string; bytes: number }[]; notes: { messageId: number; noteId: string; file: string; khour: number; channel: string; format: string; expiresAt: number }[]; kek: { bytes: number; hours: number[] } };
/** buka is shared with the other builders' checks: these tests lift the room caps there (the cap tests use their own room) */
const ROOMY = { perSenderRoomLive: 1000, perUserDay: 1000, perRoomLive: 1000, perRoom10Min: 1000 };
async function files(u: U): Promise<Files> {
	return (await get(u, '/api/dev/place-files')).body as unknown as Files;
}
/** a quiet Lagos venue (nobody's `players.at` is there), so a test can count who is "here" exactly */
function quietVenue(skip: string[]): string {
	const ids = ['radio', 'hall', 'yabaHub', 'church', 'unilag', 'computerVillage', 'hospital', 'shrine', 'library', 'stadium', 'gym', 'palms', 'balogun'];
	const counts = sql<{ at: string; n: number }[]>("SELECT at, count(*) AS n FROM players WHERE city = 'lagos' GROUP BY at");
	const n = (id: string) => counts.find((c) => c.at === id)?.n ?? 0;
	const pick = ids.filter((i) => !skip.includes(i)).sort((a, b) => n(a) - n(b));
	return pick[0];
}
/** a Lagos lot that is shut now and for the next 15 minutes, and a residential lot (pure lots.ts through tsx) */
function lots(): { shut: string | null; residential: string } {
	const code = `import { lotsOf, isResidential, lotOpen, lotHours } from './src/lib/game/lots.ts';
		const now = Date.now(); const ls = lotsOf('lagos');
		const shut = ls.find((l) => !isResidential(l) && lotHours(l) && !lotOpen(l, now) && !lotOpen(l, now + 15 * 60_000));
		const res = ls.find((l) => isResidential(l));
		console.log(JSON.stringify({ shut: shut ? shut.id : null, residential: res.id }));`;
	return JSON.parse(execFileSync('npx', ['tsx', '--eval', code], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').pop()!);
}
const NOT_FOUND = async (r: Promise<Res & { bytes: Buffer }>, what: string) => {
	const x = await r;
	expect(x.status, what).toBe(404);
	expect(x.bytes.toString('utf8'), what).toBe('Not found');
	expect(x.headers['cache-control'], what).toBe('private, no-store');
};

test.describe.configure({ mode: 'serial' });

let A: U;
let B: U;
test.beforeAll(async ({ playwright }) => {
	A = await newUser(playwright);
	B = await newUser(playwright);
	await ready(A);
	await ready(B);
});
test.afterEach(async () => {
	if (A) await post(A, '/api/dev/place-caps', {});
});

test('1. headers: the mic is ours on HTML pages and off everywhere else; media-src allows blob:', async ({ playwright }) => {
	const anon = await playwright.request.newContext({ baseURL: BASE });
	for (const [u, path] of [
		[anon, '/'],
		[anon, '/signup'],
		[anon, '/login'],
		[A.api, '/play'],
		[anon, '/economy']
	] as const) {
		const r = await u.get(path);
		expect(r.status(), path).toBe(200);
		expect(r.headers()['content-type'], path).toMatch(/text\/html/);
		expect(r.headers()['permissions-policy'], path).toContain('microphone=(self)');
		const csp = r.headers()['content-security-policy'] ?? '';
		expect(csp, path).toMatch(/(?:^|;\s*)media-src 'self' blob:(?:;|$)/);
		const scriptSrc = /(?:^|;\s*)script-src ([^;]*)/.exec(csp)?.[1] ?? '';
		expect(scriptSrc, path).not.toContain('unsafe-inline');
		expect(scriptSrc, path).not.toContain('wasm-unsafe-eval');
	}
	const t = await get(A, '/api/place/chat');
	expect(t.headers['permissions-policy']).toContain('microphone=()');
	const audio = await anon.get('/api/place/voice/AAAAAAAAAAAAAAAAAAAAAA');
	expect(audio.headers()['permissions-policy']).toContain('microphone=()');
	await anon.dispose();
});

test('2. body limits: 64 KB on every route, 512 KiB on the upload, 411 for a chunked body', async ({ playwright }) => {
	const anon = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
	const big = JSON.stringify({ c: 'place:lagos:buka', body: 'x'.repeat(70 * 1024) });
	for (const path of ['/api/place/say', '/api/chat/say']) {
		const r = await A.api.post(path, { data: big, headers: { 'content-type': 'application/json' } });
		expect(r.status(), path).toBe(413);
	}
	for (const u of [A.api, anon]) {
		const r = await u.put('/api/place/voice/upload/x', { data: Buffer.alloc(600 * 1024), headers: { 'content-type': 'audio/webm' } });
		expect(r.status(), 'a 600 KB PUT').toBe(413);
	}
	const signup = await anon.post('/signup', { data: 'handle=' + 'x'.repeat(100 * 1024), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
	expect(signup.status(), '100 KB to /signup').toBe(413);
	// Playwright always sends a Content-Length; node:http sends a chunked body with none
	const status = await new Promise<number>((resolve, reject) => {
		const req = httpRequest(`${BASE}/api/place/voice/upload/x`, { method: 'PUT', headers: { 'content-type': 'audio/webm', origin: BASE, 'transfer-encoding': 'chunked' } }, (res) => {
			res.resume();
			resolve(res.statusCode ?? 0);
		});
		req.on('error', reject);
		req.write(Buffer.alloc(4096));
		req.end();
	});
	expect(status, 'a chunked PUT with no length').toBe(411);
	await anon.dispose();
});

test('3. who may read and post: presence, homes, spellings, age, shut lots, the contact filter; no place key in any URL', async ({ playwright, browser }) => {
	test.setTimeout(240_000);
	const t = await thread(A);
	expect(t.room.channel, 'the GET answers for where the player stands').toBe('place:lagos:buka');
	// leaves: the old key is `away`
	devSet(A.handle, 'at=computerVillage');
	expect((await thread(A)).room.channel).toBe('place:lagos:computerVillage');
	let r = await post(A, '/api/place/say', { c: 'place:lagos:buka', body: 'still here?' });
	expect([r.status, r.body?.code]).toEqual([403, 'away']);
	// homes and residential lots have no chat
	const { shut, residential } = lots();
	devSet(A.handle, 'at=home');
	expect([(await get(A, '/api/place/chat')).status, (await get(A, '/api/place/chat')).body?.code]).toEqual([403, 'locked']);
	r = await post(A, '/api/place/say', { c: 'place:lagos:home', body: 'hi' });
	expect([r.status, r.body?.code]).toEqual([403, 'locked']);
	devSet(A.handle, `at=${residential}`);
	expect((await get(A, '/api/place/chat')).body?.code).toBe('locked');
	devSet(A.handle, 'at=buka');
	for (const bad of ['place:Lagos:buka', 'place:lagos:Buka', 'place:lagos:buka ', 'place:lagos:b-1A2B3']) {
		r = await post(A, '/api/place/say', { c: bad, body: 'hi' });
		expect([r.status, r.body?.code], bad).toEqual([403, 'locked']);
	}
	// age: under 18, unanswered, treated as under 18
	const C = await newUser(playwright);
	devSet(C.handle, 'verify=1', 'userAge=48', 'at=buka', 'stamps=lagos', `cooldowns.adultAt=${Date.now() + 365 * 86_400_000}`);
	for (const why of ['minor', 'unanswered', 'underage']) {
		let banId = 0;
		if (why === 'unanswered') devSet(C.handle, 'cooldowns.adultAt=null');
		if (why === 'underage') {
			devSet(C.handle, 'cooldowns.adultAt=0');
			banId = ban(C.handle, 'chat', 'underage', null);
		}
		const g = await get(C, '/api/place/chat');
		expect([g.status, g.body?.code], `read, ${why}`).toEqual([403, 'age']);
		const s = await post(C, '/api/place/say', { c: 'place:lagos:buka', body: 'hello' });
		expect([s.status, s.body?.code], `post, ${why}`).toEqual([403, 'age']);
		if (why === 'unanswered') expect(String(g.body?.error)).not.toMatch(/18/);
		if (banId) lift(banId);
	}
	// a shut lot: readable, not writable
	if (shut) {
		devSet(A.handle, `at=${shut}`);
		const g = await get(A, '/api/place/chat');
		expect(g.status, 'a shut lot reads').toBe(200);
		expect((g.body as unknown as Thread).room.open).toBe(false);
		r = await post(A, '/api/place/say', { c: `place:lagos:${shut}`, body: 'anyone?' });
		expect([r.status, r.body?.code]).toEqual([403, 'shut']);
		expect(String(r.body?.error)).toMatch(/is shut\. (Opens|Closed)/);
		devSet(A.handle, 'at=buka');
	} else test.info().annotations.push({ type: 'note', description: 'no Lagos lot is shut for 15 minutes now; the shut check was skipped' });
	// the contact filter
	for (const text of ['call me 0803 123 4567', '803 123 4567', 'add me on snap x_y', 'IG: @ada.x', 'wa.me/2348031234567']) {
		r = await post(A, '/api/place/say', { c: 'place:lagos:buka', body: text });
		expect([r.status, r.body?.code], text).toEqual([400, 'contact']);
	}
	r = await post(A, '/api/place/say', { c: 'place:lagos:buka', body: 'I paid 5,000 for 2 plates' });
	expect(r.status).toBe(200);
	// the thread page asks for nothing with a place key in its URL
	const ctx = await browser.newContext({ storageState: await A.api.storageState() });
	const page = await ctx.newPage();
	const urls: string[] = [];
	page.on('request', (q) => urls.push(q.url()));
	await page.goto('/play/chat?c=here');
	await page.waitForTimeout(4000);
	expect(urls.length).toBeGreaterThan(0);
	expect(urls.filter((u) => /place:|place%3A/i.test(u)), 'no place key in a URL').toEqual([]);
	await ctx.close();
	devSet(A.handle, 'at=buka');
});

test('4. who may send and hear: every gate of start, and a new account hears nothing', async ({ playwright }) => {
	test.setTimeout(240_000);
	await caps(A, ROOMY);
	const C = await newUser(playwright);
	await ready(C);
	const start = (u: U, o: Record<string, unknown> = {}) => post(u, '/api/place/voice/start', { c: 'place:lagos:buka', format: 'webm', durationMs: 5000, bytes: 16_956, peaks: PEAKS, ...o });
	expect((await start(C)).status, 'a qualified player may start').toBe(200);
	devSet(C.handle, 'verify=0');
	expect((await start(C)).body?.code, 'unverified (dev too)').toBe('verify');
	devSet(C.handle, 'verify=1');
	await post(C, '/api/place/voice/settings', { on: false });
	expect((await start(C)).body?.code).toBe('voiceOff');
	await post(C, '/api/place/voice/settings', { on: true });
	let banId = ban(C.handle, 'voice');
	const banned = await start(C);
	expect([banned.status, banned.body?.code]).toEqual([403, 'banned']);
	expect(String(banned.body?.error)).toMatch(/until .+Typing still works/);
	lift(banId);
	// the room's voice off
	sql("INSERT INTO place_rooms (channel, voice, text, note, changed_by, changed_at) VALUES ('place:lagos:buka', 'off', 'on', 'test', 0, ?) ON CONFLICT (channel) DO UPDATE SET voice = 'off'", Date.now());
	try {
		expect((await start(C)).body?.code).toBe('paused');
	} finally {
		sql("DELETE FROM place_rooms WHERE channel = 'place:lagos:buka' AND note = 'test'");
	}
	// the global switch
	let restore = flag('voice', 'listen');
	try {
		const r = await start(C);
		expect([r.status, r.body?.code], 'listen').toEqual([503, 'full']);
	} finally {
		restore();
	}
	restore = flag('voice', 'staff');
	try {
		expect((await start(C)).body?.code, 'staff, a player').toBe('full');
		sql('UPDATE users SET is_admin = 1 WHERE id = ?', userId(C.handle));
		expect((await start(C)).status, 'staff, an admin').toBe(200);
	} finally {
		sql('UPDATE users SET is_admin = 0 WHERE id = ?', userId(C.handle));
		restore();
	}
	// the declared fields
	expect((await start(C, { caption: 'call 0803 123 4567' })).body?.code).toBe('contact');
	expect((await start(C, { peaks: PEAKS.slice(1) })).body?.code, '63 peaks').toBe('badAudio');
	expect((await start(C, { peaks: new Array(64).fill(0) })).body?.code, 'all-zero peaks').toBe('badAudio');
	expect((await start(C, { durationMs: 61_000 })).body?.code).toBe('long');
	expect((await start(C, { bytes: 600_000 })).body?.code).toBe('long');
	expect((await start(C, { durationMs: 1000, bytes: 200_000 })).body?.code, 'the rate ceiling').toBe('long');
	// a note there, then a new account: refused, and it hears nothing (asserted within 30 s of userAge=0: 24 h ÷ 2000 = 43 s)
	const sent = await sendNote(A, 'live5.webm', { caption: 'for the new account test' });
	expect(sent.put?.status, JSON.stringify(sent.put?.body)).toBe(200);
	const noteId = msgOf(sent.put)!.voice.id;
	devSet(C.handle, 'userAge=0');
	const t0 = Date.now();
	expect((await start(C)).body?.code).toBe('tooNew');
	const seen = (await thread(C)).messages.find((m) => m.voice && m.id === msgOf(sent.put)!.id)!;
	expect(seen.voice).toMatchObject({ id: null, locked: 'new' });
	await NOT_FOUND(get(C, `/api/place/voice/${noteId}`), 'a new account');
	expect(Date.now() - t0, 'asserted within 30 s').toBeLessThan(30_000);
	devSet(C.handle, 'userAge=48');
});

test('5. uploads: the server decides the format from the bytes and refuses anything else', async ({ playwright }) => {
	test.setTimeout(180_000);
	await caps(A, ROOMY);
	// declared webm, sent an MP4: 415; a WAV: 415; 61.5 s: 400
	let s = await sendNote(A, 'frag5.m4a', { format: 'webm', contentType: 'audio/webm' });
	expect([s.put?.status, s.put?.body?.code]).toEqual([415, 'badAudio']);
	// a 2 s WAV is 192 KB: declared as 22 s so it passes start's rate ceiling and reaches the walker
	s = await sendNote(A, 'x2.wav', { format: 'webm', durationMs: 22_000 });
	expect(s.start.status).toBe(200);
	expect([s.put?.status, s.put?.body?.code]).toEqual([415, 'badAudio']);
	s = await sendNote(A, 'long61.webm', { durationMs: 60_000 });
	expect([s.put?.status, s.put?.body?.code]).toEqual([400, 'long']);
	for (const [f, ms] of [
		['attach.webm', 5000],
		['zip.webm', 5000],
		['tags.webm', 5000],
		['covr.m4a', 5000],
		['elst.m4a', 5000],
		['pic.ogg', 5000],
		['short-fat.webm', 22_000],
		['video2.webm', 2000]
	] as const) {
		s = await sendNote(A, f, { durationMs: ms });
		expect(s.start.status, `${f} start`).toBe(200);
		expect([s.put?.status, s.put?.body?.code], f).toEqual([415, 'badAudio']);
	}
	// a different Content-Length, someone else's reservation, a cross-origin PUT
	const st = await post(A, '/api/place/voice/start', { c: 'place:lagos:buka', format: 'webm', durationMs: 5000, bytes: fx('live5.webm').length, peaks: PEAKS });
	const id = String(st.body!.uploadId);
	expect((await putNote(A, id, fx('live5.webm').subarray(0, 1000), 'audio/webm')).status, 'another length').toBe(400);
	expect((await putNote(B, id, fx('live5.webm'), 'audio/webm')).status, "someone else's upload id").toBe(404);
	const evil = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: 'https://evil.example' }, storageState: await A.api.storageState() });
	expect((await evil.put(`/api/place/voice/upload/${id}`, { data: fx('live5.webm'), headers: { 'content-type': 'audio/webm' } })).status(), 'cross-origin').toBe(403);
	await evil.dispose();
	expect((await putNote(A, id, fx('live5.webm'), 'audio/webm', { 'sec-fetch-site': 'cross-site' })).status, 'Sec-Fetch-Site cross-site').toBe(403);
	expect((await putNote(A, id, fx('live5.webm'), 'text/plain')).status, 'not audio/*').toBe(415);
	// a repeated PUT: the same message, one note
	const one = await putNote(A, id, fx('live5.webm'), 'audio/webm');
	const two = await putNote(A, id, fx('live5.webm'), 'audio/webm');
	expect([one.status, two.status]).toEqual([200, 200]);
	expect(msgOf(two)!.id).toBe(msgOf(one)!.id);
	expect((await files(A)).notes.filter((n) => n.messageId === msgOf(one)!.id)).toHaveLength(1);
	// declared mp4, sent with Content-Type audio/webm: the bytes decide, stored as mp4
	s = await sendNote(A, 'frag5.m4a', { format: 'mp4', contentType: 'audio/webm' });
	expect(s.put?.status, JSON.stringify(s.put?.body)).toBe(200);
	expect(msgOf(s.put)!.voice).toMatchObject({ format: 'mp4' });
	expect((await files(A)).notes.find((n) => n.messageId === msgOf(s.put)!.id)?.format).toBe('mp4');
	// the iPhone path on the server: an MP4/AAC note plays back as audio/mp4, and Safari's two-byte probe gets 206
	const mp4 = await get(B, `/api/place/voice/${msgOf(s.put)!.voice.id}`);
	expect([mp4.status, mp4.headers['content-type'], Buffer.compare(mp4.bytes, fx('frag5.m4a'))]).toEqual([200, 'audio/mp4', 0]);
	const probe = await get(B, `/api/place/voice/${msgOf(s.put)!.voice.id}`, { range: 'bytes=0-1' });
	expect([probe.status, probe.headers['content-range']]).toEqual([206, `bytes 0-1/${fx('frag5.m4a').length}`]);
	const plain = await sendNote(A, 'plain5.m4a');
	expect(plain.put?.status, JSON.stringify(plain.put?.body)).toBe(200);
	const ogg = await sendNote(A, 'ff5.ogg');
	expect(ogg.put?.status).toBe(200);
	expect((await get(B, `/api/place/voice/${msgOf(ogg.put)!.voice.id}`)).headers['content-type']).toBe('audio/ogg');
});

test('6. playing: headers, ranges, and one uniform 404 for every refusal', async ({ playwright }) => {
	test.setTimeout(240_000);
	await caps(A, ROOMY);
	const sent = await sendNote(A, 'live5.webm', { caption: 'play test' });
	expect(sent.put?.status, JSON.stringify(sent.put?.body)).toBe(200);
	const note = msgOf(sent.put)!;
	const path = `/api/place/voice/${note.voice.id}`;
	for (const u of [A, B]) {
		const r = await get(u, path);
		expect(r.status).toBe(200);
		expect(Buffer.compare(r.bytes, fx('live5.webm')), 'the same bytes').toBe(0);
		expect(r.headers['content-type']).toBe('audio/webm');
		expect(r.headers['cache-control']).toBe('private, no-store');
		expect(r.headers['x-content-type-options']).toBe('nosniff');
		expect(r.headers['content-disposition']).toMatch(/^attachment/);
		expect(r.headers['cross-origin-resource-policy']).toBe('same-origin');
		expect(r.headers['content-security-policy']).toMatch(/^default-src 'none'/);
		expect(r.headers['etag']).toBeUndefined();
		expect(r.headers['last-modified']).toBeUndefined();
	}
	const range = await get(B, path, { range: 'bytes=0-1' });
	expect([range.status, range.bytes.length, range.headers['content-range']]).toEqual([206, 2, `bytes 0-1/${fx('live5.webm').length}`]);
	const past = await get(B, path, { range: 'bytes=99999999-' });
	expect([past.status, past.headers['content-range']]).toEqual([416, `bytes */${fx('live5.webm').length}`]);

	const anon = await playwright.request.newContext({ baseURL: BASE });
	const anonGet = async (): Promise<Res & { bytes: Buffer }> => {
		const r = await anon.get(path);
		return { status: r.status(), body: null, headers: r.headers(), bytes: await r.body() };
	};
	await NOT_FOUND(anonGet(), 'logged out');
	const E = await newUser(playwright);
	await ready(E, 'computerVillage');
	await NOT_FOUND(get(E, path), 'a player elsewhere');
	devSet(B.handle, 'at=computerVillage');
	await NOT_FOUND(get(B, path), 'the second player after going elsewhere');
	devSet(B.handle, 'at=buka');
	expect((await get(B, path)).status).toBe(200);
	devSet(E.handle, 'at=buka');
	expect((await get(E, path)).status, 'E there now').toBe(200);
	await post(E, '/api/place/voice/settings', { on: false });
	await NOT_FOUND(get(E, path), 'voice off');
	await post(E, '/api/place/voice/settings', { on: true });
	devSet(E.handle, 'verify=0');
	await NOT_FOUND(get(E, path), 'an unverified player');
	devSet(E.handle, 'verify=1', 'userAge=0');
	await NOT_FOUND(get(E, path), 'a new account');
	devSet(E.handle, 'userAge=48');
	await NOT_FOUND(get(E, '/api/place/voice/AAAAAAAAAAAAAAAAAAAAAA'), 'a made-up id');
	await NOT_FOUND(get(E, '/api/place/voice/not-an-id'), 'a malformed id');
	// blocks both ways
	expect((await post(E, '/api/chat/block', { handle: A.handle, on: true })).status).toBe(200);
	await NOT_FOUND(get(E, path), 'the blocker');
	expect((await post(E, '/api/chat/block', { handle: A.handle, on: false })).status).toBe(200);
	expect((await post(A, '/api/chat/block', { handle: E.handle, on: true })).status).toBe(200);
	await NOT_FOUND(get(E, path), 'the blocked one');
	expect((await post(A, '/api/chat/block', { handle: E.handle, on: false })).status).toBe(200);
	expect((await get(E, path)).status).toBe(200);
	// a muter
	expect((await post(E, '/api/chat/mute-player', { handle: A.handle, on: true })).status).toBe(200);
	await NOT_FOUND(get(E, path), 'a muter');
	expect((await post(E, '/api/chat/mute-player', { handle: A.handle, on: false })).status).toBe(200);
	// the reporter after reporting
	const rep = await post(E, '/api/place/report', { c: 'place:lagos:buka', id: note.id, reason: 'spam' });
	expect(rep.status, JSON.stringify(rep.body)).toBe(200);
	await NOT_FOUND(get(E, path), 'the reporter');
	// navigations and cross-site loads
	await NOT_FOUND(get(B, path, { 'sec-fetch-mode': 'navigate' }), 'Sec-Fetch-Mode navigate');
	await NOT_FOUND(get(B, path, { 'sec-fetch-site': 'cross-site' }), 'Sec-Fetch-Site cross-site');
	await NOT_FOUND(get(B, path, { 'sec-fetch-dest': 'document' }), 'Sec-Fetch-Dest document');
	// the daily listening cap, lowered to 2 for a fresh listener
	const L = await newUser(playwright);
	await ready(L);
	await caps(A, { ...ROOMY, hearNotesDay: 2 });
	expect((await get(L, path)).status).toBe(200);
	expect((await get(L, path)).status).toBe(200);
	const third = await get(L, path);
	expect([third.status, third.body?.code]).toEqual([429, 'slow']);
	expect(Number(third.body?.retryMs)).toBeGreaterThan(0);
	// a note fetched in Range pieces is counted per piece: only the two-byte probe is free (gate, attack review A1)
	const R = await newUser(playwright);
	await ready(R);
	expect((await get(R, path, { range: 'bytes=0-1' })).status).toBe(206);
	expect((await get(R, path, { range: 'bytes=1-' })).status).toBe(206);
	expect((await get(R, path, { range: 'bytes=-100' })).status).toBe(206);
	const afterPieces = await get(R, path);
	expect([afterPieces.status, afterPieces.body?.code]).toEqual([429, 'slow']);
	await anon.dispose();
});

test('7. expiry and deletion: 404 before any sweep, then nothing left anywhere', async ({ playwright }) => {
	test.setTimeout(180_000);
	const room = quietVenue(['buka', 'computerVillage']);
	const c = `place:lagos:${room}`;
	const P = await newUser(playwright);
	const Q = await newUser(playwright);
	await ready(P, room);
	await ready(Q, room);
	const caption = tok();
	const text = tok();
	const sent = await sendNote(P, 'live5.webm', { c, caption });
	expect(sent.put?.status, JSON.stringify(sent.put?.body)).toBe(200);
	const note = msgOf(sent.put)!;
	expect((await post(P, '/api/place/say', { c, body: `the word is ${text}` })).status).toBe(200);
	const f = (await files(P)).notes.find((n) => n.messageId === note.id)!;
	expect(f.file).toMatch(/^[0-9a-f]{32}$/);
	expect((await get(Q, `/api/place/voice/${note.voice.id}`)).status).toBe(200);
	const aged = await post(P, '/api/dev/place-age', { c, hours: 24.01 });
	expect(aged.status, JSON.stringify(aged.body)).toBe(200);
	await NOT_FOUND(get(Q, `/api/place/voice/${note.voice.id}`), 'expired, before any sweep');
	const th = await thread(Q);
	expect(th.messages.filter((m) => m.id === note.id || m.body.includes(text))).toEqual([]);
	const swept = await post(P, '/api/dev/place-sweep', {});
	expect(swept.status).toBe(200);
	expect(Number(swept.body?.notes)).toBeGreaterThanOrEqual(1);
	const after = await files(P);
	expect(after.notes.find((n) => n.messageId === note.id)).toBeUndefined();
	expect(after.files.some((x) => x.path.endsWith(f.file))).toBe(false);
	expect(after.kek.bytes).toBe(1248);
	const raw = (p: string) => {
		try {
			return readFileSync(p);
		} catch {
			return Buffer.alloc(0);
		}
	};
	const bytes = Buffer.concat([raw(PLACE_DB), raw(`${PLACE_DB}-wal`), raw(DB), raw(`${DB}-wal`)]);
	for (const [what, needle] of [
		['note id', note.voice.id],
		['file name', f.file],
		['caption token', caption],
		['text token', text]
	] as const)
		expect(bytes.includes(Buffer.from(needle)), `${what} is nowhere in place.db, its WAL, japa.db or its WAL`).toBe(false);
});

test('8. thread contents: blocks both ways, mutes, voice off, who is counted here', async ({ playwright }) => {
	test.setTimeout(240_000);
	const room = quietVenue(['buka', 'computerVillage']);
	const c = `place:lagos:${room}`;
	const V = await newUser(playwright); // the viewer
	const K = await newUser(playwright); // blocked by V
	const W = await newUser(playwright); // muted by V; then the poll-only player
	const N = await newUser(playwright); // a declared minor, then an underage ban
	for (const u of [V, K, W]) await ready(u, room);
	devSet(N.handle, 'verify=1', 'userAge=48', `at=${room}`, 'stamps=lagos', `cooldowns.adultAt=${Date.now() + 365 * 86_400_000}`);
	for (const u of [V, K, W]) expect((await post(u, '/api/place/say', { c, body: `hello from ${u.handle}` })).status).toBe(200);
	const n1 = await sendNote(K, 'live5.webm', { c });
	expect(n1.put?.status).toBe(200);
	// two-way block
	expect((await post(V, '/api/chat/block', { handle: K.handle, on: true })).status).toBe(200);
	expect((await thread(V)).messages.some((m) => m.handle === K.handle), "V sees none of K's").toBe(false);
	expect((await thread(K)).messages.some((m) => m.handle === V.handle), "K sees none of V's").toBe(false);
	// a muter does not see the muted
	expect((await post(V, '/api/chat/mute-player', { handle: W.handle, on: true })).status).toBe(200);
	expect((await thread(V)).messages.some((m) => m.handle === W.handle)).toBe(false);
	expect((await thread(K)).messages.some((m) => m.handle === W.handle), 'others still see W').toBe(true);
	expect((await post(V, '/api/chat/mute-player', { handle: W.handle, on: false })).status).toBe(200);
	// voice off: metadata only
	await post(W, '/api/place/voice/settings', { on: false });
	expect((await thread(W)).messages.find((m) => m.id === msgOf(n1.put)!.id)?.voice).toMatchObject({ id: null, locked: 'off' });
	await post(W, '/api/place/voice/settings', { on: true });
	// here: V counts W only once K (blocked), N (minor, then treated as under 18) are there and active; W only polls,
	// its last tick 11 minutes ago
	sql('UPDATE players SET last_tick_at = ? WHERE lower(handle) IN (lower(?), lower(?))', Date.now(), K.handle, N.handle);
	sql('UPDATE players SET last_tick_at = ? WHERE lower(handle) = lower(?)', Date.now() - 11 * 60_000, W.handle);
	await thread(W); // the poll
	await sleep(10_500); // the count is worked out at most every 10 s per room
	expect((await thread(V)).room.here, 'W (polls only) counts; K (blocked) and N (minor) do not').toBe(1);
	expect((await thread(K)).room.here, "K's count leaves out V (blocked) and N; W counts").toBe(1);
	devSet(N.handle, 'cooldowns.adultAt=0');
	const banId = ban(N.handle, 'chat', 'underage', null);
	sql('UPDATE players SET last_tick_at = ? WHERE lower(handle) = lower(?)', Date.now(), N.handle);
	await thread(W);
	await sleep(10_500);
	expect((await thread(V)).room.here, 'treated as under 18: still not counted').toBe(1);
	lift(banId);
	// no chat_reads row for a place key; the old chat API refuses place keys
	expect(sql<{ n: number }[]>("SELECT count(*) AS n FROM chat_reads WHERE channel LIKE 'place:%'")[0].n).toBe(0);
	const old = await get(V, `/api/chat?c=${encodeURIComponent(c)}`);
	expect([old.status, old.body?.code]).toEqual([403, 'locked']);
	expect((await post(V, '/api/chat/say', { c, body: 'via the old route' })).body?.code).toBe('locked');
	expect((await post(V, '/api/chat/block', { handle: K.handle, on: false })).status).toBe(200);
});

test('9. caps: daily, per sender per room, per room, global bytes; text per hour, same words, rooms an hour; reading', async ({ playwright }) => {
	test.setTimeout(240_000);
	const room = quietVenue(['buka', 'computerVillage']);
	const c = `place:lagos:${room}`;
	const S = await newUser(playwright);
	const T = await newUser(playwright);
	await ready(S, room);
	await ready(T, room);
	// voice per account a day (lowered to 2): the third → 429 with retryMs
	await caps(S, { perUserDay: 2 });
	for (let i = 0; i < 2; i++) expect((await sendNote(S, 'live5.webm', { c })).put?.status).toBe(200);
	let r = await post(S, '/api/place/voice/start', { c, format: 'webm', durationMs: 5000, bytes: 16_956, peaks: PEAKS });
	expect([r.status, r.body?.code]).toEqual([429, 'slow']);
	expect(Number(r.body?.retryMs)).toBeGreaterThan(0);
	// per sender per room (lowered to 2 live notes)
	await caps(S, { perUserDay: 100, perSenderRoomLive: 2 });
	r = await post(S, '/api/place/voice/start', { c, format: 'webm', durationMs: 5000, bytes: 16_956, peaks: PEAKS });
	expect([r.status, r.body?.code], 'the third live note from S here').toEqual([429, 'slow']);
	// per room (lowered to the notes already live + 1)
	const live = (await files(S)).notes.filter((n) => n.channel === c && n.expiresAt > Date.now()).length;
	await caps(S, { perUserDay: 100, perSenderRoomLive: 100, perRoomLive: live + 1 });
	expect((await sendNote(T, 'live5.webm', { c })).put?.status).toBe(200);
	r = await post(T, '/api/place/voice/start', { c, format: 'webm', durationMs: 5000, bytes: 16_956, peaks: PEAKS });
	expect([r.status, r.body?.code], "the room's live cap").toEqual([429, 'slow']);
	// global live bytes: full for voice, text still posts
	await caps(S, { perRoomLive: 1000, liveBytesMax: 1 });
	r = await post(T, '/api/place/voice/start', { c, format: 'webm', durationMs: 5000, bytes: 16_956, peaks: PEAKS });
	expect([r.status, r.body?.code]).toEqual([503, 'full']);
	expect((await post(T, '/api/place/say', { c, body: 'typing still works' })).status).toBe(200);
	await post(S, '/api/dev/place-caps', {});
	// text an hour (lowered to 3)
	const X = await newUser(playwright);
	await ready(X, room);
	await caps(S, { textPerHour: 3, textPerHourNew: 3 });
	for (let i = 0; i < 3; i++) expect((await post(X, '/api/place/say', { c, body: `line ${i} ${tok()}` })).status).toBe(200);
	r = await post(X, '/api/place/say', { c, body: 'one more' });
	expect([r.status, r.body?.code]).toEqual([429, 'slow']);
	await post(S, '/api/dev/place-caps', {});
	// the same words in a second room
	const words = `meet at the gate ${tok()}`;
	expect((await post(X, '/api/place/say', { c, body: words })).status).toBe(200);
	devSet(X.handle, 'at=computerVillage');
	r = await post(X, '/api/place/say', { c: 'place:lagos:computerVillage', body: words });
	expect([r.status, r.body?.code]).toEqual([429, 'slow']);
	// rooms an hour (lowered to 2): X has posted in `room`; computerVillage is the second; a third room → slow
	await caps(S, { textRoomsHour: 2 });
	expect((await post(X, '/api/place/say', { c: 'place:lagos:computerVillage', body: `second room ${tok()}` })).status).toBe(200);
	devSet(X.handle, 'at=buka');
	r = await post(X, '/api/place/say', { c: 'place:lagos:buka', body: `third room ${tok()}` });
	expect([r.status, r.body?.code]).toEqual([429, 'slow']);
	await post(S, '/api/dev/place-caps', {});
	// reading (lowered to 2 different place chats an hour)
	const R = await newUser(playwright);
	await ready(R, room);
	await caps(S, { readPlacesHour: 2 });
	expect((await get(R, '/api/place/chat')).status).toBe(200);
	devSet(R.handle, 'at=computerVillage');
	expect((await get(R, '/api/place/chat')).status).toBe(200);
	expect((await get(R, '/api/place/chat')).status, 'polling the same chat again is never capped').toBe(200);
	devSet(R.handle, 'at=buka');
	const third = await get(R, '/api/place/chat');
	expect([third.status, third.body?.code]).toEqual([429, 'slow']);
});

test('10. unsend, forget and voice off delete now', async ({ playwright }) => {
	test.setTimeout(180_000);
	const room = quietVenue(['buka', 'computerVillage']);
	const c = `place:lagos:${room}`;
	const Z = await newUser(playwright);
	const Y = await newUser(playwright);
	await ready(Z, room);
	await ready(Y, room);
	// unsend from another place: gone now (404, file gone, `gone` says unsent)
	const n = await sendNote(Z, 'live5.webm', { c });
	const note = msgOf(n.put)!;
	const file = (await files(Z)).notes.find((x) => x.messageId === note.id)!.file;
	devSet(Z.handle, 'at=computerVillage');
	expect((await post(Z, '/api/place/unsend', { c, id: note.id })).status).toBe(200);
	await NOT_FOUND(get(Y, `/api/place/voice/${note.voice.id}`), 'unsent');
	expect((await files(Z)).files.some((x) => x.path.endsWith(file))).toBe(false);
	expect((await thread(Y)).gone).toContainEqual({ id: note.id, why: 'unsent' });
	expect((await post(Y, '/api/place/unsend', { c, id: note.id })).body?.code, 'not yours (or gone)').toBe('notFound');
	// forget: every live place message of the account
	devSet(Z.handle, `at=${room}`);
	const t1 = await post(Z, '/api/place/say', { c, body: `forget me ${tok()}` });
	const n2 = await sendNote(Z, 'live5.webm', { c });
	const f = await post(Z, '/api/place/forget', {});
	expect(f.status).toBe(200);
	expect(Number(f.body?.deleted)).toBeGreaterThanOrEqual(2);
	const seen = (await thread(Y)).messages.map((m) => m.id);
	expect(seen).not.toContain(msgOf(t1)!.id);
	expect(seen).not.toContain(msgOf(n2.put)!.id);
	// voice off deletes the account's live voice notes and keeps its texts
	const keep = await post(Z, '/api/place/say', { c, body: `I stay ${tok()}` });
	const n3 = await sendNote(Z, 'live5.webm', { c });
	const file3 = (await files(Z)).notes.find((x) => x.messageId === msgOf(n3.put)!.id)!.file;
	const off = await post(Z, '/api/place/voice/settings', { on: false });
	expect(off.body).toMatchObject({ voice: 'off' });
	expect(Number(off.body?.deleted)).toBeGreaterThanOrEqual(1);
	await NOT_FOUND(get(Y, `/api/place/voice/${msgOf(n3.put)!.voice.id}`), 'voice off');
	expect((await files(Z)).files.some((x) => x.path.endsWith(file3))).toBe(false);
	expect((await thread(Y)).messages.map((m) => m.id)).toContain(msgOf(keep)!.id);
	expect((await get(Z, '/api/place/voice/settings')).body).toEqual({ on: false });
});

test('11. a plain <audio src> and the fetch-then-blob path both play a note in the browser (Chromium; WebKit is not installed here)', async ({ browser }) => {
	test.setTimeout(120_000);
	await caps(A, ROOMY);
	const sent = await sendNote(A, 'live5.webm', { caption: 'browser play' });
	expect(sent.put?.status, JSON.stringify(sent.put?.body)).toBe(200);
	const id = msgOf(sent.put)!.voice.id;
	const ctx = await browser.newContext({ storageState: await B.api.storageState() });
	const page = await ctx.newPage();
	await page.goto('/economy');
	const out = await page.evaluate(async (path) => {
		// <audio src>: the browser's own range requests (Sec-Fetch-Dest: audio) against the route
		const a = new Audio();
		a.muted = true;
		a.preload = 'auto';
		const meta = new Promise<number>((res, rej) => {
			a.addEventListener('loadedmetadata', () => res(a.duration));
			a.addEventListener('error', () => rej(new Error(`media error ${a.error?.code}`)));
		});
		a.src = path;
		const srcDuration = await meta;
		const played = await a.play().then(() => 'played', (e: Error) => e.name);
		a.pause();
		// fetch, then a blob: URL (the client's path, §4.7), cache: no-store
		const r = await fetch(path, { cache: 'no-store' });
		const blob = await r.blob();
		const url = URL.createObjectURL(blob);
		const b = new Audio();
		b.muted = true;
		const blobMeta = new Promise<string>((res) => {
			b.addEventListener('canplay', () => res('canplay'));
			b.addEventListener('error', () => res(`error ${b.error?.code}`));
		});
		b.src = url;
		const blobState = await blobMeta;
		URL.revokeObjectURL(url);
		return { srcDuration, played, type: blob.type, size: blob.size, blobState, mp4: a.canPlayType('audio/mp4'), webm: a.canPlayType('audio/webm;codecs=opus') };
	}, `/api/place/voice/${id}`);
	expect(out.played).toBe('played');
	expect(out.type).toBe('audio/webm');
	expect(out.size).toBe(fx('live5.webm').length);
	expect(out.blobState).toBe('canplay');
	// the patched Duration is the client's job (§4.2.5); an unpatched note may say Infinity: both are fine here
	expect(Number.isNaN(out.srcDuration)).toBe(false);
	test.info().annotations.push({ type: 'canPlayType', description: JSON.stringify({ mp4: out.mp4, webm: out.webm, srcDuration: out.srcDuration }) });
	await ctx.close();
});
