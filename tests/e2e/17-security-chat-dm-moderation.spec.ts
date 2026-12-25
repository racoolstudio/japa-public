import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { PASSWORD, uniqueHandle } from './helpers';

/**
 * Security package chat-dm-moderation (docs/SECURITY-AUDIT.md: AUTHZ-4, GROW-3, AUTHZ-1 chat half), through the JSON API
 * and the DM page, with no database access:
 * - a deleted DM request cannot come back under a zero-padded channel name, and opening the thread (a link, a preload)
 *   shows it as a request again instead of accepting it; Accept is an explicit tap;
 * - read marks, mutes and accepts on made-up DM channels are refused;
 * - a squad newcomer reads the squad from the moment they joined, not its history.
 * Accounts sign up with a form POST (no 3D signup page), so this runs in seconds.
 */

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface U {
	handle: string;
	api: APIRequestContext;
}
async function newUser(playwright: Playwright, prefix: string): Promise<U> {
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
			await sleep(11_000); // signup: burst 5, then one per 10 s per address
			continue;
		}
		throw new Error(`signup failed for @${handle}: ${JSON.stringify(j).slice(0, 200)}`);
	}
	throw new Error(`signup for @${handle} stayed rate-limited`);
}
/** a JSON POST to the chat API, paced under the per-account chat limits (1 a second) */
async function post(u: U, path: string, data: unknown) {
	await sleep(1_100);
	const r = await u.api.post(path, { data, headers: { 'content-type': 'application/json' } });
	return { status: r.status(), body: (await r.json().catch(() => null)) as Record<string, unknown> | null };
}
async function inbox(u: U) {
	return (await (await u.api.get('/api/chat/inbox')).json()) as { requests: { channel: string; other?: { handle: string } }[]; chats: { channel: string; kind: string; other?: { handle: string }; last: { body: string } | null }[] };
}
const mentions = (rows: { other?: { handle: string } }[], handle: string) => rows.some((t) => t.other?.handle.toLowerCase() === handle.toLowerCase());
/** the DM channel between me and @handle, from the DM page's own data */
async function dmChannelOf(u: U, handle: string): Promise<string> {
	const raw = await (await u.api.get(`/play/dm/${handle}/__data.json`)).text();
	const m = /"(dm:\d+:\d+)"/.exec(raw);
	if (!m) throw new Error(`no DM channel in /play/dm/${handle} data`);
	return m[1];
}

test.describe.configure({ mode: 'serial' });

test('a deleted request stays deleted: no padded names, the DM page does not accept it, Accept does', async ({ playwright, browser }) => {
	test.setTimeout(150_000);
	const a = await newUser(playwright, 'scA');
	const b = await newUser(playwright, 'scB');
	const ch = await dmChannelOf(a, b.handle);
	expect((await post(a, '/api/chat/say', { c: ch, body: 'hello, stranger' })).status).toBe(200);
	expect(mentions((await inbox(b)).requests, a.handle)).toBe(true);

	// B deletes the request
	expect((await post(b, '/api/chat/accept', { c: ch, accept: false })).status).toBe(200);
	expect(mentions((await inbox(b)).requests, a.handle)).toBe(false);

	// A tries the same thread under zero-padded names: refused, nothing new in B's inbox
	const [, x, y] = /^dm:(\d+):(\d+)$/.exec(ch)!;
	for (const padded of [`dm:0${x}:${y}`, `dm:${x}:00${y}`]) {
		const r = await post(a, '/api/chat/say', { c: padded, body: 'you deleted me, here I am again' });
		expect(r.status).toBe(403);
		expect(r.body?.code).toBe('locked');
	}
	const after = await inbox(b);
	expect(mentions(after.requests, a.handle) || mentions(after.chats, a.handle)).toBe(false);

	// B opens the thread (as a link from anywhere would): it shows as a request, and opening it accepted nothing
	const ctx = await browser.newContext({ storageState: await b.api.storageState() });
	const page = await ctx.newPage();
	await page.goto(`/play/dm/${a.handle}`);
	const bar = page.getByRole('region', { name: 'Message request' });
	await expect(bar).toBeVisible({ timeout: 30_000 });
	await expect(bar.getByRole('button', { name: 'Accept' })).toBeVisible();
	const still = await inbox(b);
	expect(mentions(still.chats, a.handle)).toBe(false);

	// an explicit Accept brings it back as a chat
	await bar.getByRole('button', { name: 'Accept' }).click();
	await expect(bar).toBeHidden({ timeout: 15_000 });
	await expect.poll(async () => mentions((await inbox(b)).chats, a.handle), { timeout: 10_000 }).toBe(true);
	await ctx.close();

	// normal play: both can talk, read and mute the real thread
	expect((await post(b, '/api/chat/say', { c: ch, body: 'hi A' })).status).toBe(200);
	expect((await post(a, '/api/chat/read', { c: ch, id: 1 })).status).toBe(200);
	expect((await post(a, '/api/chat/mute', { c: ch, on: true })).status).toBe(200);
	expect((await post(a, '/api/chat/mute', { c: ch, on: false })).status).toBe(200);
	const msgs = (await (await a.api.get(`/api/chat?c=${ch}`)).json()) as { body: string }[];
	expect(msgs.map((m) => m.body)).toEqual(['hello, stranger', 'hi A']);
});

test('read marks, mutes and accepts on made-up DM channels are refused', async ({ playwright }) => {
	test.setTimeout(120_000);
	const a = await newUser(playwright, 'scG');
	const b = await newUser(playwright, 'scH');
	const ch = await dmChannelOf(a, b.handle);
	const [, x, y] = /^dm:(\d+):(\d+)$/.exec(ch)!;
	// one of x, y is A's own id: with a peer that does not exist, every write is refused (403 not yours, 404 nobody)
	for (const me of [x, y]) {
		const ghost = `dm:${me}:900000000${Math.floor(Math.random() * 900 + 100)}`;
		for (const [path, data] of [
			['/api/chat/read', { c: ghost, id: 0 }],
			['/api/chat/mute', { c: ghost, on: true }],
			['/api/chat/accept', { c: ghost, accept: true }]
		] as const) {
			const r = await post(a, path, data);
			expect([403, 404], `${path} ${ghost}`).toContain(r.status);
		}
		expect([403, 404]).toContain((await a.api.get(`/api/chat?c=${ghost}`)).status());
	}
	// a real player, but nobody has written yet: nothing to mute or accept
	expect((await post(a, '/api/chat/mute', { c: ch, on: true })).status).toBe(404);
	expect((await post(a, '/api/chat/accept', { c: ch, accept: true })).status).toBe(404);
});

test('a squad newcomer reads the squad from when they joined', async ({ playwright }) => {
	test.setTimeout(120_000);
	const a = await newUser(playwright, 'scS');
	const c = await newUser(playwright, 'scT');
	const made = await a.api.post('/play?/social', { form: { kind: 'squadCreate', name: 'Secfix Squad' }, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } });
	const code = /Invite code: ([A-Za-z0-9-]+)/.exec(await made.text())?.[1];
	expect(code, 'squad created with a code').toBeTruthy();
	const squad = (await inbox(a)).chats.find((t) => t.kind === 'squad')!;
	expect(squad).toBeTruthy();
	expect((await post(a, '/api/chat/say', { c: squad.channel, body: 'before you came: the plan' })).status).toBe(200);
	await sleep(50);
	const joined = await c.api.post('/play?/social', { form: { kind: 'squadJoin', code: code! }, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } });
	expect(await joined.text()).toMatch(/You joined/);

	const seen = (await (await c.api.get(`/api/chat?c=${squad.channel}`)).json()) as { body: string }[];
	expect(seen.map((m) => m.body)).not.toContain('before you came: the plan');
	expect(((await (await c.api.get('/api/chat/unread')).json()) as { squad: number }).squad).toBe(0);
	expect((await inbox(c)).chats.find((t) => t.kind === 'squad')?.last).toBeNull();

	expect((await post(a, '/api/chat/say', { c: squad.channel, body: 'welcome!' })).status).toBe(200);
	const now = (await (await c.api.get(`/api/chat?c=${squad.channel}`)).json()) as { body: string }[];
	expect(now.map((m) => m.body)).toEqual(['welcome!']);
	expect(((await (await c.api.get('/api/chat/unread')).json()) as { squad: number }).squad).toBe(1);
	// the founder still has the whole history
	const all = (await (await a.api.get(`/api/chat?c=${squad.channel}`)).json()) as { body: string }[];
	expect(all.map((m) => m.body)).toEqual(['before you came: the plan', 'welcome!']);
});
