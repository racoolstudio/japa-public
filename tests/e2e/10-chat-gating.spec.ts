import { expect, test, type Page } from '@playwright/test';
import { devSet, signup, uniqueHandle } from './helpers';

/**
 * Chat gating by passport stamps (SIM-SPEC §5.4), through the JSON API: a fresh Lagos player is locked out of the UK room
 * (read and post), can peek at it (at most 3 rows, bodies cut to 60 characters plus "…"), and gets in once the stamps
 * say London. An old tab polling c=global reads the naija room.
 */

const post = (page: Page, path: string, data: unknown) =>
	page.request.post(path, { data, headers: { origin: new URL(page.url()).origin, 'content-type': 'application/json' } });

test('passport stamps open the rooms', async ({ page }) => {
	test.setTimeout(150_000);
	const handle = uniqueHandle('simA');
	await signup(page, handle, 'lagos');

	// a fresh Lagos player: the UK room is locked for reading and for posting
	const read = await page.request.get('/api/chat?c=uk');
	expect(read.status()).toBe(403);
	const readBody = await read.json();
	expect(readBody.code).toBe('locked');
	expect(readBody.error).toMatch(/Land in the UK to join/);
	const say = await post(page, '/api/chat/say', { c: 'uk', body: 'hello from Lagos' });
	expect(say.status()).toBe(403);
	expect((await say.json()).code).toBe('locked');

	// the peek: at most 3 messages, each at most 61 characters (60 and "…"), handles kept, no looks
	const peek = await page.request.get('/api/chat/peek?c=uk');
	expect(peek.status()).toBe(200);
	const pd = await peek.json();
	expect(pd.channel).toBe('uk');
	expect(pd.unlock).toMatch(/Land in the UK to join/);
	expect(pd.messages.length).toBeLessThanOrEqual(3);
	for (const m of pd.messages) {
		expect(m.body.length).toBeLessThanOrEqual(61);
		expect(m.look).toBeUndefined();
	}

	// the stamps say London now: the room opens for reading and posting
	devSet(handle, 'stamps=lagos,london');
	const open = await page.request.get('/api/chat?c=uk');
	expect(open.status()).toBe(200);
	expect(Array.isArray(await open.json())).toBe(true);
	const long = `Landed at Heathrow ${handle}: the queue at the border was longer than the one at the embassy, and colder`;
	const said = await post(page, '/api/chat/say', { c: 'uk', body: long });
	expect(said.status()).toBe(200);
	const msg = (await said.json()).message;
	expect(msg.channel).toBe('uk');
	expect(msg.body).toBe(long);

	// the peek cuts the newest one on a word
	const peek2 = await (await page.request.get('/api/chat/peek?c=uk')).json();
	expect(peek2.messages.length).toBeLessThanOrEqual(3);
	const last = peek2.messages[peek2.messages.length - 1];
	expect(last.handle.toLowerCase()).toBe(handle.toLowerCase());
	expect(last.body.length).toBeLessThanOrEqual(61);
	expect(last.body.endsWith('…')).toBe(true);

	// an old tab polling c=global reads the naija room
	const hi = `naija hello ${handle}`;
	expect((await post(page, '/api/chat/say', { c: 'naija', body: hi })).status()).toBe(200);
	const g = await page.request.get('/api/chat?c=global');
	expect(g.status()).toBe(200);
	const gm = await g.json();
	const n = await (await page.request.get('/api/chat?c=naija')).json();
	expect(gm.map((m: { id: number }) => m.id)).toEqual(n.map((m: { id: number }) => m.id));
	expect(gm.some((m: { body: string; channel: string }) => m.body === hi && m.channel === 'naija')).toBe(true);
});
