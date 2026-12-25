import { test, expect, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { PASSWORD, ROOT, uniqueHandle } from './helpers';

/**
 * /admin/moderation (owner request, 14 Oct), through the real pages and the JSON chat API:
 * 1. report -> queue -> hide / mute -> the player is muted on the server -> Undo: two players report one message and one
 *    reports another; the admin's queue ranks them (most reported first) with the message in context; Hide changes what every
 *    reader gets; Mute 24 hours makes the server refuse the player's next post; a 7-day mute needs the confirm; Undo puts the
 *    words back and lifts the mute and the case comes back; every action is a mod_actions row with before -> after and no words;
 *    a player who is not an admin gets the 404.
 * 2. blocked words: added from the page, refused by the server (rooms and DMs; any case, simple leetspeak, dots, repeated
 *    letters; whole words only), the test box says the same, the cap of the list holds, Allow again opens it.
 * The accounts sign up with a form POST (no 3D signup page); the admin is made with the database, like 25-admin-stepup.
 */
const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const DB = path.join(ROOT, process.env.DATABASE_URL ?? 'data/japa.db');
const q = (sql: string) => execFileSync('sqlite3', ['-cmd', '.timeout 5000', DB, sql]).toString().trim();
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'x-sveltekit-action': 'true', accept: 'application/json', origin: BASE };
const HOUR = 3_600_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface U {
	handle: string;
	id: number;
	playerId: number;
	ctx: BrowserContext;
	api: APIRequestContext;
	page: Page;
}
const made: U[] = [];
async function newUser(browser: import('@playwright/test').Browser, prefix: string): Promise<U> {
	const handle = uniqueHandle(prefix);
	const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 412, height: 915 } });
	const form = new URLSearchParams({ handle, email: `${handle}@example.test`, password: PASSWORD, city: 'lagos', dream: 'uk', birthYear: '1990' });
	form.append('trait', 'hustler');
	form.append('trait', 'bookworm');
	for (let i = 0; i < 8; i++) {
		const r = await ctx.request.post('/signup', { data: form.toString(), headers: FORM });
		const j = (await r.json().catch(() => null)) as { type?: string; status?: number } | null;
		if (j?.type === 'redirect') {
			const id = Number(q(`select id from users where handle = '${handle}'`));
			const u = { handle, id, playerId: Number(q(`select id from players where user_id = ${id}`)), ctx, api: ctx.request, page: await ctx.newPage() };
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
/** a JSON POST to the chat API: its status and body (rooms allow 3 at once, then one every 2 s) */
async function say(u: U, c: string, body: string) {
	const r = await u.api.post('/api/chat/say', { data: { c, body }, headers: { origin: BASE } });
	return { status: r.status(), body: (await r.json().catch(() => null)) as { message?: { id: number; body: string }; error?: string; code?: string } | null };
}
const room = async (u: U) => (await (await u.api.get('/api/chat?c=naija')).json()) as { id: number; body: string }[];
const post = (u: U, url: string, fields: Record<string, string> = {}) => u.api.post(url, { data: new URLSearchParams(fields).toString(), headers: FORM, maxRedirects: 0 });
const notice = (p: Page, kind: 'ok' | 'error') => p.locator(`[data-notice="${kind}"]`);
/** the newest Recent-actions row of this kind about this player that still has an Undo button */
const undoRow = (p: Page, action: string, who: U) =>
	p.locator(`[data-recent] [data-action="${action}"]`).filter({ hasText: who.handle }).filter({ has: p.getByRole('button', { name: 'Undo' }) }).first();

test.describe.configure({ mode: 'serial' });
let admin: U;
let target: U;
let rep1: U;
let rep2: U;
const tag = Date.now().toString(36);
const WORD = `goldscam${tag.replace(/[0-9]/g, '').slice(0, 4) || 'x'}`;
let m1 = 0;
let m2 = 0;

test.beforeAll(async ({ browser }) => {
	admin = await newUser(browser, 'mda');
	q(`update users set is_admin = 1, verified = 1 where id = ${admin.id}`);
	target = await newUser(browser, 'mdt');
	rep1 = await newUser(browser, 'mdr');
	rep2 = await newUser(browser, 'mds');
});
test.afterAll(async () => {
	// leave the shared dev database as found: no running ban, no open report on our player, none of our words
	try {
		q(`update chat_bans set lifted_at = ${Date.now()} where user_id = ${target?.id ?? 0} and lifted_at is null`);
		q(`update chat_reports set resolved_at = ${Date.now()} where target_id = ${target?.playerId ?? 0} and resolved_at is null`);
		q(`delete from blocked_words where word like 'zzcap%' or word like 'goldscam%'`);
	} catch {
		/* the database is busy or gone: nothing to tidy */
	}
	for (const u of made) await u.ctx.close().catch(() => {});
});

test('1. report -> queue -> hide / mute -> the player is muted on the server -> undo', async () => {
	test.setTimeout(240_000);
	// T says two things in Naija; R1 says a line between them (context)
	const a = await say(target, 'naija', `promo-${tag} send me money fast`);
	expect(a.status, JSON.stringify(a.body)).toBe(200);
	m1 = a.body!.message!.id;
	const mid = await say(rep1, 'naija', `context-${tag} who is this guy`);
	expect(mid.status).toBe(200);
	const b = await say(target, 'naija', `second-${tag} you are all fools`);
	expect(b.status).toBe(200);
	m2 = b.body!.message!.id;

	// R1 and R2 report the first; R1 reports the second
	for (const [u, id, reason] of [
		[rep1, m1, 'scam'],
		[rep2, m1, 'scam'],
		[rep1, m2, 'abuse']
	] as const) {
		const r = await u.api.post('/api/chat/report', { data: { handle: target.handle, messageId: id, reason }, headers: { origin: BASE } });
		expect(r.status(), `report by @${u.handle}`).toBe(200);
	}

	// a player who is not an admin gets the 404, for the page and for an action
	expect((await rep2.api.get('/admin/moderation', { headers: { accept: 'text/html' } })).status()).toBe(404);
	expect((await post(rep2, '/admin/moderation?/mute24', { key: `m${m1}`, upTo: '999999999' })).status()).toBe(404);

	const page = admin.page;
	await page.goto('/admin/moderation');
	const c1 = page.locator(`[data-case="m${m1}"]`);
	const c2 = page.locator(`[data-case="m${m2}"]`);
	await expect(c1).toBeVisible({ timeout: 30_000 });
	await expect(c2).toBeVisible();
	// the reported player, the reporter count, the message and the lines around it
	await expect(c1.locator('[data-target]')).toHaveText(`@${target.handle}`);
	await expect(c1.locator('[data-reporters]')).toHaveText('2 players');
	await expect(c2.locator('[data-reporters]')).toHaveText('1 player');
	await expect(c1.locator('[data-message]')).toContainText(`promo-${tag}`);
	await expect(c1).toContainText(`context-${tag}`);
	await expect(c1).toContainText(`second-${tag}`);
	// most reported first (urgent ones, if any, are above both)
	const keys = await page.locator('[data-case]').evaluateAll((els) => els.map((e) => e.getAttribute('data-case')));
	expect(keys.indexOf(`m${m1}`)).toBeGreaterThanOrEqual(0);
	expect(keys.indexOf(`m${m1}`)).toBeLessThan(keys.indexOf(`m${m2}`));
	// phone width: nothing sticks out sideways
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	if (process.env.MOD_SHOTS) await page.screenshot({ path: path.join(process.env.MOD_SHOTS, 'reports-412.png') }).catch(() => {});

	// Hide the second message: what every reader gets changes, the case leaves the queue, the log says before and after
	await c2.getByRole('button', { name: 'Hide message' }).click();
	await expect(notice(page, 'ok')).toContainText('Hidden');
	await expect(c2).toHaveCount(0);
	await expect.poll(async () => (await room(rep1)).find((m) => m.id === m2)?.body).toBe('[message removed by a moderator]');
	expect((await room(rep1)).find((m) => m.id === m1)?.body).toContain(`promo-${tag}`);
	const hideNote = q(`select note from mod_actions where admin_user_id = ${admin.id} and action = 'chat-hide' order by id desc limit 1`);
	expect(hideNote).toContain('shown → hidden');
	expect(hideNote).not.toContain(tag);

	// a 7-day mute needs the confirm, on the server too: a direct POST without it changes nothing
	const upTo = q(`select max(id) from chat_reports where message_id = ${m1}`);
	const noConfirm = await post(admin, '/admin/moderation?/mute7', { key: `m${m1}`, upTo });
	expect(JSON.stringify(await noConfirm.json())).toContain('Confirm first');
	expect(Number(q(`select count(*) from chat_bans where user_id = ${target.id} and lifted_at is null`))).toBe(0);

	// Mute 24 hours (and hide the message with it, as ticked): the server refuses T's next post
	await c1.getByRole('button', { name: 'Mute 24 hours' }).click();
	await expect(notice(page, 'ok')).toContainText(`@${target.handle} is muted`);
	await expect(c1).toHaveCount(0);
	const refused = await say(target, 'naija', `still here-${tag}`);
	expect(refused.status).toBe(403);
	expect(refused.body?.error ?? '').toMatch(/can't post in chats until/);
	const ban = q(`select scope || '|' || reason || '|' || by_user_id || '|' || until from chat_bans where user_id = ${target.id} and lifted_at is null`).split('|');
	expect(ban.slice(0, 3)).toEqual(['chat', 'scam', String(admin.id)]);
	expect(Number(ban[3])).toBeGreaterThan(Date.now() + 23 * HOUR);
	expect(Number(ban[3])).toBeLessThan(Date.now() + 25 * HOUR);
	const muteNote = q(`select note from mod_actions where admin_user_id = ${admin.id} and action = 'chat-mute' and target_user_id = ${target.id} order by id desc limit 1`);
	expect(muteNote).toContain('free to chat → muted until');
	expect(muteNote).toContain('2 reports (scam 2)');
	expect(muteNote).not.toContain(tag);
	expect((await room(rep1)).find((m) => m.id === m1)?.body).toBe('[message removed by a moderator]');
	// the same ban is on /admin/place's Bans tab (the appeal code B<id> works there)
	const bans = await (await admin.api.get('/admin/place?tab=bans', { headers: { accept: 'text/html' } })).text();
	expect(bans).toContain(target.handle);

	// Recent actions lists it with Undo; Undo lifts the mute at once and puts the case back in the queue
	const recent = undoRow(page, 'chat-mute', target);
	await expect(recent).toContainText('muted until');
	await recent.getByRole('button', { name: 'Undo' }).click();
	await expect(notice(page, 'ok')).toContainText('Undone');
	await expect(c1).toBeVisible();
	expect(Number(q(`select count(*) from chat_bans where user_id = ${target.id} and lifted_at is null`))).toBe(0);
	await sleep(2100);
	expect((await say(target, 'naija', `back again-${tag}`)).status).toBe(200);
	expect(q(`select note from mod_actions where admin_user_id = ${admin.id} and action = 'chat-undo' order by id desc limit 1`)).toContain('running → lifted');

	// the 7-day mute through the page: the second button, then the server refuses T again
	await c1.getByText('Mute 7 days, or ban from chat…').click();
	await c1.getByRole('button', { name: `Yes, mute @${target.handle} for 7 days` }).click();
	await expect(notice(page, 'ok')).toContainText('muted until');
	await sleep(2100);
	expect((await say(target, 'naija', `muted?-${tag}`)).status).toBe(403);
	const until7 = Number(q(`select until from chat_bans where user_id = ${target.id} and lifted_at is null`));
	expect(until7).toBeGreaterThan(Date.now() + 6.9 * 24 * HOUR);
	// undo that one, and the hidden message of the first case comes back with Undo on the Hide row
	await undoRow(page, 'chat-mute', target).getByRole('button', { name: 'Undo' }).click();
	await expect(notice(page, 'ok')).toContainText('Undone');
	await undoRow(page, 'chat-hide', target).getByRole('button', { name: 'Undo' }).click();
	await expect(notice(page, 'ok')).toContainText('shown');
	await expect.poll(async () => (await room(rep1)).find((m) => m.id === m1)?.body).toContain(`promo-${tag}`);
	// and the other hidden message too
	await undoRow(page, 'chat-hide', target).getByRole('button', { name: 'Undo' }).click();
	await expect.poll(async () => (await room(rep1)).find((m) => m.id === m2)?.body).toContain(`second-${tag}`);
	// Dismiss closes the case without touching anyone
	await expect(c1).toBeVisible();
	await c1.getByRole('button', { name: 'Dismiss report' }).click();
	await expect(c1).toHaveCount(0);
	expect(Number(q(`select count(*) from chat_bans where user_id = ${target.id} and lifted_at is null`))).toBe(0);
});

test('2. a blocked word is refused on the server, the test box says why, the cap holds', async () => {
	test.setTimeout(240_000);
	const page = admin.page;
	await page.goto('/admin/moderation?tab=words');
	await page.getByLabel('Word or phrase to block').fill(WORD.toUpperCase());
	await page.getByRole('button', { name: 'Block it' }).click();
	await expect(notice(page, 'ok')).toContainText(`"${WORD}" is blocked now`);
	await expect(page.locator(`[data-word="${WORD}"]`)).toBeVisible();
	expect(q(`select note from mod_actions where admin_user_id = ${admin.id} and action = 'words-add' order by id desc limit 1`)).toContain(`"${WORD}" added`);
	// a second add of the same word, and a too-short one, are refused with a reason
	await page.getByLabel('Word or phrase to block').fill(WORD);
	await page.getByRole('button', { name: 'Block it' }).click();
	await expect(notice(page, 'error')).toContainText('already on the list');
	await page.getByLabel('Word or phrase to block').fill('ab');
	await page.getByRole('button', { name: 'Block it' }).click();
	await expect(notice(page, 'error')).toContainText('At least 3');

	// the test box: what the server would do, with each way round it
	const leet = WORD.replace('a', '@').replace('o', '0');
	const dotted = WORD.split('').join('.');
	const cases: [string, 'refused' | 'pass'][] = [
		[`buy ${WORD.toUpperCase()} now`, 'refused'],
		[`buy ${leet} today`, 'refused'],
		[`${dotted}!!`, 'refused'],
		[`buy ${WORD.replace('o', 'ooo')}`, 'refused'],
		[`${WORD}s are everywhere`, 'pass'],
		[`I sell ${WORD.slice(0, 4)}, not a ${WORD.slice(4)}`, 'pass'],
		['Nothing to see here', 'pass']
	];
	for (const [line, want] of cases) {
		await page.locator('#line').fill(line);
		await page.getByRole('button', { name: 'Test it' }).click();
		// the result is for this line (the previous one stays on screen until the answer comes)
		const result = page.locator('[data-test-result]');
		await expect(result, line).toHaveAttribute('data-test-line', line);
		await expect(result, line).toHaveAttribute('data-test-result', want);
	}

	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
	if (process.env.MOD_SHOTS) await page.screenshot({ path: path.join(process.env.MOD_SHOTS, 'words-412.png') }).catch(() => {});

	// the server, in a room and in a DM: refused with 400 and the plain sentence; the same words without the blocked one pass
	const room1 = await say(rep2, 'naija', `buy ${leet} today-${tag}`);
	expect(room1.status).toBe(400);
	expect(room1.body?.error).toContain("isn't allowed");
	await sleep(2100);
	expect((await say(rep2, 'naija', `${WORD.toUpperCase()}`)).status).toBe(400);
	await sleep(2100);
	expect((await say(rep2, 'naija', `${WORD}s are everywhere-${tag}`)).status).toBe(200);
	const dm = `dm:${Math.min(rep1.playerId, rep2.playerId)}:${Math.max(rep1.playerId, rep2.playerId)}`;
	await sleep(1100);
	const viaDm = await say(rep2, dm, `psst ${dotted}`);
	expect(viaDm.status).toBe(400);
	await sleep(1100);
	expect((await say(rep2, dm, `psst, all fine here-${tag}`)).status).toBe(200);
	// the refused lines were never stored
	expect((await room(rep1)).some((m) => m.body.includes(leet))).toBe(false);

	// the cap: fill the list to its size, and one more is refused
	const have = Number(q('select count(*) from blocked_words'));
	q(`with recursive n(i) as (select 1 union all select i + 1 from n where i < ${Math.max(0, 300 - have)}) insert into blocked_words (word, added_by, added_at) select 'zzcap' || i, 0, 0 from n`);
	await page.goto('/admin/moderation?tab=words');
	await expect(page.getByText('The list is full')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Block it' })).toBeDisabled();
	// and the server holds it with no page in the way
	expect(JSON.stringify(await (await post(admin, '/admin/moderation?/addWord', { word: 'onetoomany' })).json())).toContain('The list is full');
	expect(Number(q(`select count(*) from blocked_words where word = 'onetoomany'`))).toBe(0);
	q(`delete from blocked_words where word like 'zzcap%'`);

	// Allow again: the word opens, and the log says so
	await page.goto('/admin/moderation?tab=words');
	await page.locator(`[data-word="${WORD}"]`).getByRole('button', { name: `Allow ${WORD} again` }).click();
	await expect(notice(page, 'ok')).toContainText('allowed again');
	expect(q(`select note from mod_actions where admin_user_id = ${admin.id} and action = 'words-remove' order by id desc limit 1`)).toContain(`"${WORD}" removed`);
	await sleep(2100);
	expect((await say(rep2, 'naija', `${WORD.toUpperCase()} again-${tag}`)).status).toBe(200);
});
