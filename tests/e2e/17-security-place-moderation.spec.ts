import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { PASSWORD, ROOT, devSet, uniqueHandle } from './helpers';

/**
 * Place-chat moderation (docs/PLACE-CHAT-SPEC.md §12.5, builder M), through the JSON API, the admin page's form actions
 * and the database files, against the dev server (TIME_SCALE=2000: 7 days is 302 s, 24 h is 43 s). Accounts sign up with
 * a form POST and are placed with `pnpm dev:set`; "established" means verify=1 userAge=200 (360 s), "fresh" userAge=0
 * (they stay fresh for 302 s). Each test uses its own Lagos venue, because /api/dev/place-age ages a whole room.
 * Covers: report and hide (weighted, solo child with its limits, self-harm), the automatic pause, held copies through
 * expiry, the admin page's actions and its 404 for everyone else, treat as under 18, held copies surviving unsend, forget
 * and voice off, `seen` tokens, the held store's rules, preserve and export, the fail-safe, and mute a person.
 * Test hooks (dev only): /api/dev/place-age, /api/dev/place-sweep, /api/dev/place-caps; caps and switches are put back.
 */

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const PDB = path.join(path.dirname(DB), 'placechat', 'place.db');
const HELD = path.join(path.dirname(DB), 'placechat', 'held');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
/** a read of the place store; the sqlite3 process exits at once, so no handle stays open across a sweep */
const pq = (sql: string) => execFileSync('sqlite3', ['-readonly', '-cmd', '.timeout 5000', PDB, sql]).toString().trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const LIVE5 = readFileSync(path.join(ROOT, 'tests/fixtures/vn/live5.webm'));
const PEAKS = Array.from({ length: 64 }, (_, i) => 20 + ((i * 37) % 200));
const room = (place: string) => `place:lagos:${place}`;
const DAY = 86_400_000;

interface U {
	handle: string;
	userId: number;
	api: APIRequestContext;
}
interface R {
	status: number;
	body: Record<string, unknown> | null;
}
const made: U[] = [];

async function newUser(playwright: Playwright, prefix = 'vnM'): Promise<U> {
	const handle = uniqueHandle(prefix);
	const api = await playwright.request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
	const form = new URLSearchParams({ handle, email: `${handle}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await api.post('/signup', { data: form.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json' } });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') {
			const u = { handle, userId: Number(q(`select id from users where handle = '${handle}'`)), api };
			made.push(u);
			return u;
		}
		if (j?.status === 429) {
			await sleep(11_000);
			continue;
		}
		throw new Error(`signup failed for @${handle}: ${JSON.stringify(j).slice(0, 200)}`);
	}
	throw new Error(`signup for @${handle} stayed rate-limited`);
}
/** an account at `place`, with a checked email, `age` game hours old, and (optionally) voice notes on */
async function player(playwright: Playwright, place: string, age: number, voice = true, prefix = 'vnM'): Promise<U> {
	const u = await newUser(playwright, prefix);
	devSet(u.handle, `at=${place}`, 'stamps=lagos', 'verify=1', `userAge=${age}`);
	if (voice) expect((await post(u, '/api/place/voice/settings', { on: true })).status).toBe(200);
	return u;
}
async function post(u: U, p: string, data: unknown): Promise<R> {
	const r = await u.api.post(p, { data, headers: { 'content-type': 'application/json' } });
	return { status: r.status(), body: (await r.json().catch(() => null)) as Record<string, unknown> | null };
}
async function thread(u: U): Promise<{ status: number; ids: number[]; hidden: number[]; here: number; seen: Record<number, string>; code?: string }> {
	const r = await u.api.get('/api/place/chat');
	const j = (await r.json().catch(() => null)) as { messages?: { id: number; hidden?: true; seen: string }[]; room?: { here: number }; code?: string } | null;
	const msgs = j?.messages ?? [];
	return { status: r.status(), ids: msgs.map((m) => m.id), hidden: msgs.filter((m) => m.hidden).map((m) => m.id), here: j?.room?.here ?? -1, seen: Object.fromEntries(msgs.map((m) => [m.id, m.seen])), code: j?.code };
}
let said = 0;
async function say(u: U, place: string, text = 'hello'): Promise<number> {
	const r = await post(u, '/api/place/say', { c: room(place), body: `${text} ${Date.now().toString(36)}${++said}` });
	expect(r.status, JSON.stringify(r.body)).toBe(200);
	return (r.body!.message as { id: number }).id;
}
async function voiceNote(u: U, place: string, caption = ''): Promise<{ id: number; noteId: string }> {
	const s = await post(u, '/api/place/voice/start', { c: room(place), format: 'webm', durationMs: 5020, bytes: LIVE5.length, peaks: PEAKS, ...(caption ? { caption } : {}) });
	expect(s.status, JSON.stringify(s.body)).toBe(200);
	const r = await u.api.put(`/api/place/voice/upload/${s.body!.uploadId as string}`, { data: LIVE5, headers: { 'content-type': 'audio/webm' } });
	expect(r.status(), await r.text()).toBe(200);
	const m = ((await r.json()) as { message: { id: number; voice: { id: string } } }).message;
	return { id: m.id, noteId: m.voice.id };
}
/** the `here` list of /play (peopleAt): the page data is devalue-flattened, so walk it (plain values only) */
async function hereHandles(u: U): Promise<string[]> {
	const j = (await (await u.api.get('/play/__data.json')).json()) as { nodes?: ({ data?: unknown[] } | null)[] };
	for (const node of j.nodes ?? []) {
		const v = node?.data;
		if (!Array.isArray(v)) continue;
		const at = (i: unknown): unknown => (typeof i === 'number' && i >= 0 ? v[i] : undefined);
		const root = at(0) as Record<string, number> | undefined;
		if (!root || typeof root !== 'object' || !('here' in root)) continue;
		const list = at(root.here) as number[];
		return list.map((i) => at((at(i) as Record<string, number>).handle) as string);
	}
	throw new Error('no `here` in /play data');
}
const report = (u: U, place: string, id: number, reason: string, seen?: string) => post(u, '/api/place/report', { c: room(place), id, reason, ...(seen ? { seen } : {}) });
const audio = async (u: U, noteId: string) => (await u.api.get(`/api/place/voice/${noteId}`)).status();
const caseOf = (messageId: number) => pq(`select id from pc_cases where message_id = ${messageId} order by opened_at desc limit 1`);
const stateOf = (messageId: number) => pq(`select coalesce((select state from pc_messages where id = ${messageId}), -1)`);
const feedOf = (u: U) => q(`select f.text from feed f join players p on p.id = f.player_id where p.user_id = ${u.userId} order by f.id desc limit 10`);
const heldFile = (caseId: string) => pq(`select coalesce(hold_file, '') from pc_cases where id = '${caseId}'`);
const dev = async (u: U, p: string, data: unknown = {}) => {
	const r = await u.api.post(p, { data, headers: { 'content-type': 'application/json' } });
	expect(r.status(), `${p} ${await r.text()}`).toBe(200);
	return (await r.json()) as Record<string, unknown>;
};

// the admin: one per file, unlocked when a test needs it
let admin: U;
async function act(u: U, name: string, fields: Record<string, string> = {}) {
	const r = await u.api.post(`/admin/place?/${name}`, { data: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json' } });
	const j = (await r.json().catch(() => null)) as { type?: string; status?: number; data?: string } | null;
	return { http: r.status(), type: j?.type ?? '', status: j?.status ?? r.status(), data: j?.data ?? '' };
}
async function unlock() {
	const r = await act(admin, 'unlock', { password: PASSWORD });
	expect(r.type, r.data).toBe('success');
}
const since = Date.now();
const actions = (name: string) => Number(q(`select count(*) from mod_actions where action = '${name}' and at >= ${since}`));

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright }) => {
	admin = await newUser(playwright, 'vnMadm');
	q(`update users set is_admin = 1, verified = 1 where id = ${admin.userId}`);
});
test.afterAll(async () => {
	// nothing this file opened is left in the dev queue (an urgent case left open would trip the fail-safe 48 hours later)
	const ids = made.map((u) => u.userId).join(',');
	if (ids) for (const id of pq(`select id from pc_cases where outcome is null and author_user_id in (${ids})`).split('\n').filter(Boolean)) await act(admin, 'keep', { caseId: id });
	await dev(admin, '/api/dev/place-caps', {});
});

test('1. a report hides a note for the reporter at once; three established reporters hide it for everyone; the case keeps a copy', async ({ playwright }) => {
	test.setTimeout(240_000);
	const P = 'library';
	const a = await player(playwright, P, 48);
	const [c, d, e] = [await player(playwright, P, 200), await player(playwright, P, 200), await player(playwright, P, 200)];
	const f = await player(playwright, P, 48);
	const n = await voiceNote(a, P, 'test caption one');
	expect(await audio(d, n.noteId)).toBe(200);

	expect((await report(c, P, n.id, 'abuse')).status).toBe(200);
	expect((await thread(c)).ids).not.toContain(n.id);
	expect(await audio(c, n.noteId)).toBe(404);
	expect((await thread(d)).ids).toContain(n.id);
	expect(await audio(d, n.noteId)).toBe(200);
	// a repeat changes nothing
	expect((await report(c, P, n.id, 'abuse')).status).toBe(200);
	expect(pq(`select reporters from pc_cases where message_id = ${n.id}`)).toBe('1');

	expect((await report(d, P, n.id, 'abuse')).status).toBe(200);
	expect(stateOf(n.id)).toBe('0');
	expect((await report(e, P, n.id, 'abuse')).status).toBe(200);
	expect(stateOf(n.id)).toBe('1');
	expect((await thread(f)).ids).not.toContain(n.id);
	expect(await audio(f, n.noteId)).toBe(404);
	const mine = await thread(a);
	expect(mine.ids).toContain(n.id);
	expect(mine.hidden).toContain(n.id);
	const caseId = caseOf(n.id);
	expect(pq(`select hid || ' ' || weighted || ' ' || reporters from pc_cases where id = '${caseId}'`)).toBe('weighted 3 3');
	const file = heldFile(caseId);
	expect(file).toMatch(/^[0-9a-f]{32}$/);
	expect(existsSync(path.join(HELD, file))).toBe(true);
	// the held copy is ciphertext: the fixture's own bytes are not in it
	expect(readFileSync(path.join(HELD, file)).includes(LIVE5.subarray(200, 264))).toBe(false);
});

test('2. fresh reporters never hide; one established child report hides at once within its limits; self-harm hides nothing; no pause from one reporter', async ({ playwright }) => {
	test.setTimeout(300_000);
	const P = 'golf';
	const a = await player(playwright, P, 48, false);
	const b = await player(playwright, P, 48, false);
	const g = await player(playwright, P, 48, false);
	const r = await player(playwright, P, 200, false);
	const s2 = await player(playwright, P, 200, false);
	const fresh = [await player(playwright, P, 0, false), await player(playwright, P, 0, false), await player(playwright, P, 0, false)];
	const [m1, m2, m3] = [await say(a, P, 'one'), await say(a, P, 'two'), await say(a, P, 'three')];
	const m4 = await say(b, P, 'four');
	const m5 = await say(g, P, 'five');
	const m6 = await say(b, P, 'six');

	for (const x of fresh) expect((await report(x, P, m1, 'abuse')).status).toBe(200);
	expect(stateOf(m1)).toBe('0');
	expect(pq(`select weighted || ' ' || reporters from pc_cases where message_id = ${m1}`)).toBe('0 3');

	// one established "a child may be at risk": hidden at once, held 30 days from the case's opening
	expect((await report(r, P, m1, 'child')).status).toBe(200);
	expect(stateOf(m1)).toBe('1');
	expect(pq(`select hid || ' ' || urgent || ' ' || (hold_until - opened_at) from pc_cases where message_id = ${m1}`)).toBe(`solo 1 ${30 * DAY}`);
	// the same reporter, the same author, within 24 hours: an urgent case, nothing hidden
	expect((await report(r, P, m2, 'child')).status).toBe(200);
	expect(stateOf(m2)).toBe('0');
	expect(pq(`select coalesce(hid, '-') || ' ' || urgent from pc_cases where message_id = ${m2}`)).toBe('- 1');
	// a second author: the reporter's second solo hide of the day
	expect((await report(r, P, m4, 'child')).status).toBe(200);
	expect(stateOf(m4)).toBe('1');
	// a third author: past 2 a day, nothing hidden
	expect((await report(r, P, m5, 'child')).status).toBe(200);
	expect(stateOf(m5)).toBe('0');
	// three child reports from one account on three of one author's messages: no automatic pause
	expect((await report(r, P, m3, 'child')).status).toBe(200);
	expect(q(`select count(*) from chat_bans where user_id = ${a.userId}`)).toBe('0');
	// self-harm: urgent for the owner, hidden for nobody but the reporter
	expect((await report(s2, P, m6, 'selfharm')).status).toBe(200);
	expect(stateOf(m6)).toBe('0');
	expect(pq(`select urgent || ' ' || weighted || ' ' || coalesce(hid, '-') from pc_cases where message_id = ${m6}`)).toBe('1 0 -');
});

test('3. the automatic pause: three weighted hides from four established reporters stop the author\'s voice notes, not their typing', async ({ playwright }) => {
	test.setTimeout(300_000);
	const P = 'boat';
	await dev(admin, '/api/dev/place-caps', { autoPauseNets: 1 }); // dev runs on one network
	try {
		const x = await player(playwright, P, 48);
		const rs = [await player(playwright, P, 200, false), await player(playwright, P, 200, false), await player(playwright, P, 200, false), await player(playwright, P, 200, false)];
		const [t1, t2, t3] = [await say(x, P, 'p one'), await say(x, P, 'p two'), await say(x, P, 'p three')];
		for (const i of [0, 1, 2]) expect((await report(rs[i], P, t1, 'spam')).status).toBe(200);
		for (const i of [1, 2, 3]) expect((await report(rs[i], P, t2, 'spam')).status).toBe(200);
		expect(q(`select count(*) from chat_bans where user_id = ${x.userId}`)).toBe('0');
		for (const i of [0, 2, 3]) expect((await report(rs[i], P, t3, 'spam')).status).toBe(200);
		expect([stateOf(t1), stateOf(t2), stateOf(t3)]).toEqual(['1', '1', '1']);
		expect(q(`select scope || ' ' || reason || ' ' || coalesce(by_user_id, 'null') from chat_bans where user_id = ${x.userId}`)).toBe('voice auto null');
		const s = await post(x, '/api/place/voice/start', { c: room(P), format: 'webm', durationMs: 5020, bytes: LIVE5.length, peaks: PEAKS });
		expect(s.status).toBe(403);
		expect(s.body?.code).toBe('banned');
		await say(x, P, 'still typing');
		expect(feedOf(x)).toContain('Voice notes are paused for you for 24 hours while we look at some reports. Typing still works.');
	} finally {
		await dev(admin, '/api/dev/place-caps', {});
	}
});

test('4. the held copy outlives the note, plays only for an unlocked admin, and goes at the end of its hold', async ({ playwright }) => {
	test.setTimeout(300_000);
	const P = 'gym';
	const a = await player(playwright, P, 48);
	const [c, d, e] = [await player(playwright, P, 200, false), await player(playwright, P, 200, false), await player(playwright, P, 200, false)];
	const n = await voiceNote(a, P);
	for (const u of [c, d, e]) expect((await report(u, P, n.id, 'abuse')).status).toBe(200);
	const caseId = caseOf(n.id);
	const file = heldFile(caseId);
	expect(file).toMatch(/^[0-9a-f]{32}$/);

	await dev(admin, '/api/dev/place-age', { c: room(P), hours: 24.01 });
	await dev(admin, '/api/dev/place-sweep', {});
	expect(pq(`select count(*) from pc_messages where id = ${n.id}`)).toBe('0');
	await act(admin, 'lock');
	expect((await admin.api.get(`/admin/place/hold/${caseId}`)).status()).toBe(403);
	await unlock();
	const held = await admin.api.get(`/admin/place/hold/${caseId}`);
	expect(held.status()).toBe(200);
	expect(Buffer.compare(Buffer.from(await held.body()), LIVE5)).toBe(0);
	expect(held.headers()['cache-control']).toContain('no-store');
	expect(held.headers()['content-type']).toBe('audio/webm');
	const range = await admin.api.get(`/admin/place/hold/${caseId}`, { headers: { range: 'bytes=0-1' } });
	expect(range.status()).toBe(206);
	expect(range.headers()['content-range']).toBe(`bytes 0-1/${LIVE5.length}`);
	for (const u of [a, c]) expect((await u.api.get(`/admin/place/hold/${caseId}`)).status()).toBe(404);
	const anon = await playwright.request.newContext({ baseURL: BASE });
	expect((await anon.get(`/admin/place/hold/${caseId}`)).status()).toBe(404);
	expect((await anon.get('/admin/place')).status()).toBe(404);
	await anon.dispose();

	await dev(admin, '/api/dev/place-age', { c: room(P), hours: 15 * 24 });
	await dev(admin, '/api/dev/place-sweep', {});
	expect(existsSync(path.join(HELD, file))).toBe(false);
	expect(pq(`select coalesce(channel, 'null') || ' ' || coalesce(body, 'null') || ' ' || coalesce(context, 'null') || ' ' || outcome || ' ' || coalesce(hold_file, 'null') from pc_cases where id = '${caseId}'`)).toBe(
		'null null null expired null'
	);
	for (const u of [c, d, e]) expect(feedOf(u)).toContain('Your report ran out before a moderator could look at it. Sorry. Report again if it happens again.');
});

test('5. remove, keep, bans and erase from the admin page; every action is logged and 404 for anyone else', async ({ playwright }) => {
	test.setTimeout(300_000);
	const P = 'marina';
	const a = await player(playwright, P, 48);
	const [c, d, e] = [await player(playwright, P, 200, false), await player(playwright, P, 200, false), await player(playwright, P, 200, false)];
	const f = await player(playwright, P, 48);
	const e2 = await player(playwright, P, 48, false);

	// a non-admin gets 404 for the page and for every action
	expect((await c.api.get('/admin/place')).status()).toBe(404);
	for (const name of ['remove', 'keep', 'ban', 'lift', 'underage', 'legal', 'unlegal', 'preserve', 'handed', 'room', 'global', 'erase', 'appeal', 'unlock']) {
		const r = await act(c, name, { caseId: 'x', handle: a.handle });
		expect(r.status, name).toBe(404);
	}

	// Remove: the note 404s at once and its file is gone; the author's line carries a code that Look up finds
	const n1 = await voiceNote(a, P);
	const file1 = pq(`select file from pc_voice where message_id = ${n1.id}`);
	expect((await report(c, P, n1.id, 'scam')).status).toBe(200);
	const case1 = caseOf(n1.id);
	expect((await act(admin, 'remove', { caseId: case1, reason: 'scam', banScope: '' })).type).toBe('success');
	expect(await audio(f, n1.noteId)).toBe(404);
	expect(await audio(a, n1.noteId)).toBe(404);
	expect(existsSync(path.join(path.dirname(DB), 'placechat', 'vn', file1.slice(0, 2), file1))).toBe(false);
	expect(pq(`select outcome from pc_cases where id = '${case1}'`)).toBe('removed');
	const line = feedOf(a).split('\n')[0];
	expect(line).toMatch(/^A moderator removed one of your place-chat messages \(a scam\)\. Think we got this wrong\? Email support@japa\.example with code [A-Z0-9]{8}\.$/);
	const code = /code ([A-Z0-9]{8})\./.exec(line)![1];
	expect(code).toBe(case1.slice(0, 8));
	expect(await (await admin.api.get(`/admin/place?code=${code}`)).text()).toContain(`data-case="${case1}"`);
	expect(feedOf(c)).toContain('We looked at something you reported. It broke the rules and we removed it.');

	// Keep: a hidden note plays again
	const n2 = await voiceNote(a, P);
	for (const u of [c, d, e]) expect((await report(u, P, n2.id, 'abuse')).status).toBe(200);
	expect(await audio(f, n2.noteId)).toBe(404);
	expect((await act(admin, 'keep', { caseId: caseOf(n2.id) })).type).toBe('success');
	expect(stateOf(n2.id)).toBe('0');
	expect(await audio(f, n2.noteId)).toBe(200);
	expect(feedOf(d)).toMatch(/It didn't break the rules, so we left it\. Think we got this wrong\? Email support@japa\.example with code [A-Z0-9]{8}\./);

	// Erase by handle: their live place messages and their reports go
	const t = await say(e2, P, 'erase me');
	const n3 = await voiceNote(a, P);
	expect((await report(e2, P, n3.id, 'other')).status).toBe(200);
	expect((await act(admin, 'erase', { handle: e2.handle, confirm: 'yes' })).type).toBe('success');
	expect(stateOf(t)).toBe('3');
	expect(pq(`select count(*) from pc_reports where reporter_user_id = ${e2.userId}`)).toBe('0');

	// a voice ban for 7 days: start refused `banned`
	expect((await act(admin, 'ban', { handle: a.handle, scope: 'voice', for: '7', reason: 'spam' })).type).toBe('success');
	const s = await post(a, '/api/place/voice/start', { c: room(P), format: 'webm', durationMs: 5020, bytes: LIVE5.length, peaks: PEAKS });
	expect([s.status, s.body?.code]).toEqual([403, 'banned']);
	expect(feedOf(a)).toMatch(/Voice notes are off for you until .+\. Think we got this wrong\? Email support@japa\.example with code B\d+\./);

	// a chat ban: a room post is refused `locked` with its own words
	expect((await act(admin, 'ban', { handle: e.handle, scope: 'chat', for: '1', reason: 'abuse' })).type).toBe('success');
	const roomPost = await post(e, '/api/chat/say', { c: 'naija', body: 'can I still talk?' });
	expect(roomPost.status).toBe(403);
	expect(roomPost.body?.code).toBe('locked');
	expect(String(roomPost.body?.error)).toMatch(/^You can't post in chats until .+\.$/);
	// lifting it lets them post again
	const banId = q(`select id from chat_bans where user_id = ${e.userId} and scope = 'chat'`);
	expect((await act(admin, 'lift', { banId })).type).toBe('success');
	expect((await post(e, '/api/chat/say', { c: 'naija', body: 'back again' })).status).toBe(200);

	for (const name of ['remove', 'keep', 'ban', 'unban', 'erase']) expect(actions(name), name).toBeGreaterThan(0);
	// the log never holds a message's words
	expect(q(`select count(*) from mod_actions where note like '%erase me%' or note like '%can I still talk%'`)).toBe('0');
});

test('6. treat as under 18 shuts every door: thread, audio, activity, here counts, live messages, own held copies, voice', async ({ playwright }) => {
	test.setTimeout(300_000);
	const P = 'freedomPark';
	const u = await player(playwright, P, 48);
	const b = await player(playwright, P, 48);
	const c = await player(playwright, P, 200, false);
	const v1 = await voiceNote(u, P);
	const v2 = await voiceNote(u, P);
	const t1 = await say(u, P, 'under');
	for (const id of [v1.id, v2.id]) expect((await report(c, P, id, 'underage')).status).toBe(200);
	const [case1, case2] = [caseOf(v1.id), caseOf(v2.id)];
	expect((await act(admin, 'legal', { caseId: case2, note: 'test hold, no reference yet', until: new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10) })).type).toBe('success');
	expect((await thread(u)).status).toBe(200); // a poll: counted in "here"
	await sleep(10_500); // the here count is memoised 10 s
	const here0 = (await thread(b)).here;
	expect(here0).toBeGreaterThanOrEqual(1);
	expect(await hereHandles(b)).toContain(u.handle);

	expect((await act(admin, 'underage', { handle: u.handle, confirm: 'yes' })).type).toBe('success');
	const tu = await thread(u);
	expect([tu.status, tu.code]).toEqual([403, 'age']);
	expect(await audio(u, v1.noteId)).toBe(404);
	const act6 = (await (await u.api.get('/api/place/activity')).json()) as { talk: Record<string, number>; recent: string[] };
	expect(Object.keys(act6.talk).length + act6.recent.length).toBe(0);
	await sleep(10_500);
	expect((await thread(b)).here).toBe(here0 - 1);
	expect(await hereHandles(b)).not.toContain(u.handle);
	expect([stateOf(v1.id), stateOf(v2.id), stateOf(t1)]).toEqual(['2', '2', '2']);
	expect(pq(`select outcome || ' ' || coalesce(hold_file, 'null') from pc_cases where id = '${case1}'`)).toBe('removed null');
	expect(pq(`select coalesce(outcome, 'open') || ' ' || length(hold_file) from pc_cases where id = '${case2}'`)).toBe('open 32');
	expect(q(`select voice_on from users where id = ${u.userId}`)).toBe('0');
	expect(q(`select scope || ' ' || reason || ' ' || coalesce(until, 'null') from chat_bans where user_id = ${u.userId}`)).toBe('chat underage null');
});

test('7. a held copy stays while its case is open, whatever the author deletes', async ({ playwright }) => {
	test.setTimeout(300_000);
	const P = 'salon';
	const a = await player(playwright, P, 48);
	const c = await player(playwright, P, 200, false);
	const [n1, n2, n3] = [await voiceNote(a, P), await voiceNote(a, P), await voiceNote(a, P)];
	for (const n of [n1, n2, n3]) expect((await report(c, P, n.id, 'spam')).status).toBe(200);
	const cases = [n1, n2, n3].map((n) => caseOf(n.id));
	const held = () => cases.map((id) => existsSync(path.join(HELD, heldFile(id) || 'none')));
	expect(held()).toEqual([true, true, true]);
	expect((await post(a, '/api/place/unsend', { c: room(P), id: n1.id })).status).toBe(200);
	expect(stateOf(n1.id)).toBe('3');
	const off = await post(a, '/api/place/voice/settings', { on: false });
	expect(off.status).toBe(200);
	expect([stateOf(n2.id), stateOf(n3.id)]).toEqual(['3', '3']);
	expect(held()).toEqual([true, true, true]);
	expect((await post(a, '/api/place/voice/settings', { on: true })).status).toBe(200);
	const n4 = await voiceNote(a, P);
	expect((await report(c, P, n4.id, 'spam')).status).toBe(200);
	const case4 = caseOf(n4.id);
	expect((await post(a, '/api/place/forget', {})).status).toBe(200);
	expect(stateOf(n4.id)).toBe('3');
	expect(existsSync(path.join(HELD, heldFile(case4)))).toBe(true);
	expect(pq(`select count(*) from pc_cases where id in ('${[...cases, case4].join("','")}') and outcome is null`)).toBe('4');
});

test('8. a `seen` token lets a reader report from elsewhere; a forged or borrowed one does not', async ({ playwright }) => {
	test.setTimeout(240_000);
	const P = 'balogun';
	const a = await player(playwright, P, 48, false);
	const c = await player(playwright, P, 48, false);
	const d = await player(playwright, 'stadium', 48, false);
	const m = await say(a, P, 'harass');
	const seen = (await thread(c)).seen[m];
	expect(seen).toMatch(/^[A-Za-z0-9_-]{22}$/);
	devSet(c.handle, 'at=stadium');
	const away = await report(c, P, m, 'abuse');
	expect([away.status, away.body?.code]).toEqual([403, 'away']);
	for (const [u, token] of [
		[d, seen],
		[d, 'A'.repeat(22)],
		[c, 'B'.repeat(22)]
	] as const) {
		const r = await report(u, P, m, 'abuse', token);
		expect([r.status, r.body?.code]).toEqual([403, 'away']);
	}
	expect((await report(c, P, m, 'abuse', seen)).status).toBe(200);
	expect(pq(`select reporters from pc_cases where message_id = ${m}`)).toBe('1');
});

test('9. past the held store\'s soft line only urgent cases keep a copy, and the owner is told', async ({ playwright }) => {
	test.setTimeout(240_000);
	const P = 'radio';
	await dev(admin, '/api/dev/place-caps', { heldSoftShare: 0 }); // the store is past its soft line from the first byte
	try {
		const a = await player(playwright, P, 48);
		const x = await player(playwright, P, 0, false);
		const [n1, n2] = [await voiceNote(a, P), await voiceNote(a, P)];
		expect((await report(x, P, n1.id, 'spam')).status).toBe(200);
		expect(pq(`select coalesce(hold_file, 'null') || ' ' || coalesce(hold_note, 'null') from pc_cases where message_id = ${n1.id}`)).toBe('null store full');
		expect((await report(x, P, n2.id, 'child')).status).toBe(200);
		expect(heldFile(caseOf(n2.id))).toMatch(/^[0-9a-f]{32}$/);
		expect(await (await admin.api.get('/admin/place')).text()).toContain('Place chat: a report needs a look.');
	} finally {
		await dev(admin, '/api/dev/place-caps', {});
	}
});

test('10. preserve for a legal request, then export only with a reference', async ({ playwright }) => {
	test.setTimeout(240_000);
	const P = 'danfo';
	const a = await player(playwright, P, 48);
	const n = await voiceNote(a, P);
	const t = await say(a, P, 'preserve this');
	await act(admin, 'lock');
	const until = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
	expect((await act(admin, 'preserve', { handle: a.handle, reference: 'TEST-REF-1', minutes: '60', until })).status).toBe(403);
	await unlock();
	expect((await act(admin, 'preserve', { handle: a.handle, reference: 'TEST-REF-1', minutes: '60', until })).type).toBe('success');
	const vc = caseOf(n.id);
	const tc = caseOf(t);
	expect(pq(`select urgent || ' ' || coalesce(opener_user_id, 'null') || ' ' || (legal_until > ${Date.now()}) || ' ' || length(hold_file) from pc_cases where id = '${vc}'`)).toBe('1 null 1 32');
	expect(pq(`select (legal_until > ${Date.now()}) || ' ' || kind from pc_cases where id = '${tc}'`)).toBe('1 text');

	const exp = (fields: Record<string, string>) => admin.api.post(`/admin/place/hold/${vc}`, { data: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
	expect((await exp({ part: 'audio', confirm: 'yes' })).status()).toBe(400);
	expect((await exp({ part: 'audio', reference: 'TEST-REF-1' })).status()).toBe(400);
	const au = await exp({ part: 'audio', confirm: 'yes', reference: 'TEST-REF-1' });
	expect(au.status()).toBe(200);
	expect(Buffer.compare(Buffer.from(await au.body()), LIVE5)).toBe(0);
	expect(au.headers()['content-disposition']).toBe(`attachment; filename="case-${vc.slice(0, 8)}.webm"`);
	const js = await exp({ part: 'json', confirm: 'yes', reference: 'TEST-REF-1' });
	expect(js.status()).toBe(200);
	const snap = (await js.json()) as { case: string; reference: string; author: { accountId: number } };
	expect([snap.case, snap.reference, snap.author.accountId]).toEqual([vc.slice(0, 8), 'TEST-REF-1', a.userId]);
	// a case without a legal hold cannot be exported
	const other = await voiceNote(a, P);
	const c = await player(playwright, P, 48, false);
	expect((await report(c, P, other.id, 'spam')).status).toBe(200);
	expect((await admin.api.post(`/admin/place/hold/${caseOf(other.id)}`, { data: 'part=audio&confirm=yes&reference=X', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status()).toBe(400);
	expect(Number(q(`select count(*) from mod_actions where action = 'export' and note like 'ref TEST-REF-1%' and at >= ${since}`))).toBe(2);
	expect(actions('preserve')).toBeGreaterThan(0);
	expect((await act(admin, 'handed', { caseId: vc, reference: 'TEST-REF-1' })).type).toBe('success');
	expect(actions('handed')).toBeGreaterThan(0);
});

test('11. the fail-safe: an urgent report left too long drops voice notes to `listen` by itself', async ({ playwright }) => {
	test.setTimeout(240_000);
	const P = 'viewingCentre';
	const before = q("select coalesce((select value from app_flags where key = 'voice'), '')");
	try {
		const a = await player(playwright, P, 48, false);
		const r = await player(playwright, P, 48, false);
		const m = await say(a, P, 'urgent');
		expect((await report(r, P, m, 'child')).status).toBe(200);
		await dev(admin, '/api/dev/place-caps', { failSafeUrgentMs: 1000 });
		await sleep(1_500);
		await dev(admin, '/api/dev/place-sweep', { hourly: true });
		await expect.poll(() => q("select coalesce((select value from app_flags where key = 'voice'), '')"), { timeout: 10_000 }).toBe('listen');
		expect(actions('failsafe')).toBeGreaterThan(0);
		expect(await (await admin.api.get('/admin/place')).text()).toContain('Place chat: voice notes paused, reports waiting.');
	} finally {
		await dev(admin, '/api/dev/place-caps', {});
		if (before) q(`update app_flags set value = '${before}' where key = 'voice'`);
		else q("delete from app_flags where key = 'voice'");
	}
});

test('12. mute a person: gone from rooms and place chats, listed, undone; it survives a new life, and so does a block', async ({ playwright }) => {
	test.setTimeout(300_000);
	const P = 'rooftop';
	const m1 = await player(playwright, P, 48, false);
	const m2 = await player(playwright, P, 48, false);
	const m3 = await player(playwright, P, 48, false);
	const line = `vnM naija line ${Date.now().toString(36)}`;
	expect((await post(m2, '/api/chat/say', { c: 'naija', body: line })).status).toBe(200);
	const p1 = await say(m2, P, 'muted here');
	const naija = async () => ((await (await m1.api.get('/api/chat?c=naija&limit=60')).json()) as { body: string }[]).map((x) => x.body);

	expect((await post(m1, '/api/chat/mute-player', { handle: m2.handle, on: true })).status).toBe(200);
	expect(await naija()).not.toContain(line);
	expect((await thread(m1)).ids).not.toContain(p1);
	expect(((await (await m1.api.get('/api/chat/mutes')).json()) as { handles: string[] }).handles).toEqual([m2.handle]);
	expect((await post(m1, '/api/chat/mute-player', { handle: m2.handle, on: false })).status).toBe(200);
	expect(await naija()).toContain(line);
	expect((await thread(m1)).ids).toContain(p1);
	expect(((await (await m1.api.get('/api/chat/mutes')).json()) as { handles: string[] }).handles).toEqual([]);

	// mute M2 and block M3, then both start new lives: still hidden (place rows carry the account)
	expect((await post(m1, '/api/chat/mute-player', { handle: m2.handle, on: true })).status).toBe(200);
	expect((await post(m1, '/api/chat/block', { handle: m3.handle, on: true })).status).toBe(200);
	for (const u of [m2, m3]) {
		devSet(u.handle, 'createdAt=0');
		const r = await u.api.post('/play?/newLife', { data: 'sure=1', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json' } });
		expect(((await r.json()) as { type: string }).type, `new life for @${u.handle}`).toBe('redirect');
		devSet(u.handle, `at=${P}`, 'stamps=lagos');
	}
	const after2 = await say(m2, P, 'new life muted');
	const after3 = await say(m3, P, 'new life blocked');
	const seen = (await thread(m1)).ids;
	expect(seen).not.toContain(after2);
	expect(seen).not.toContain(after3);
	expect(((await (await m1.api.get('/api/chat/mutes')).json()) as { handles: string[] }).handles).toEqual([m2.handle]);
	// and the other way: the blocked one does not see the blocker's place messages either
	const mine = await say(m1, P, 'blocker speaks');
	expect((await thread(m3)).ids).not.toContain(mine);
});
