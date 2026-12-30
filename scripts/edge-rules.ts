/**
 * Front-door guard checks (DOS-2, DOS-6; src/lib/server/edge.ts) and the CSP serialiser (INJ-5): Node only,
 * plain assertions. node --import tsx scripts/edge-rules.ts
 */
import assert from 'node:assert/strict';
import { EDGE, admit, bucketCount, clientNetwork, loopLoad, refusalResponse, resetBuckets, startLoadMonitor, type Load } from '../src/lib/server/edge.ts';
import { cspDirectives, cspHeader } from '../src/lib/server/csp.ts';

let checks = 0;
const ok = (name: string, fn: () => void | Promise<void>) =>
	Promise.resolve(fn()).then(() => {
		checks++;
		console.log(`ok  ${name}`);
	});

const T0 = 1_800_000_000_000;
const idle: Load = { lag: 0, util: 0 };
const on = { limits: true, shed: true, load: idle };
const lagged = (lag: number): Load => ({ lag, util: 0 });

await ok('clientNetwork folds IPv6 to /64 and keeps IPv4', () => {
	assert.equal(clientNetwork('203.0.113.9'), '203.0.113.9');
	assert.equal(clientNetwork('::ffff:203.0.113.9'), '203.0.113.9');
	assert.equal(clientNetwork('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
	assert.equal(clientNetwork('2001:db8:1:2:ffff:ffff:ffff:fffe'), '2001:db8:1:2::/64');
	assert.equal(clientNetwork('2001:db8::1'), '2001:db8:0:0::/64');
});

await ok('a player gets a burst, then the sustained rate; others are not affected', () => {
	resetBuckets();
	let let_in = 0;
	for (let i = 0; i < EDGE.user.burst + 40; i++) if (!admit({ ...on, userId: 7, ip: null, now: T0 })) let_in++;
	assert.equal(let_in, EDGE.user.burst, 'exactly the burst gets through in the same instant');
	const r = admit({ ...on, userId: 7, ip: null, now: T0 });
	assert.ok(r && r.status === 429 && r.why === 'limit' && r.retryAfter >= 1);
	assert.equal(admit({ ...on, userId: 8, ip: null, now: T0 }), null, 'another player is untouched');
	// one second later: `rate` more
	let later = 0;
	for (let i = 0; i < 30; i++) if (!admit({ ...on, userId: 7, ip: null, now: T0 + 1000 })) later++;
	assert.equal(later, EDGE.user.rate);
});

await ok('a one-client flood of 100 requests/s for 10 s is held to burst + rate x time', () => {
	resetBuckets();
	let let_in = 0;
	for (let ms = 0; ms < 10_000; ms += 10) if (!admit({ ...on, userId: 1, ip: null, now: T0 + ms })) let_in++;
	assert.ok(let_in <= EDGE.user.burst + EDGE.user.rate * 10 + 1, `let in ${let_in}`);
	assert.ok(let_in >= EDGE.user.burst + EDGE.user.rate * 9, `let in ${let_in}`);
});

await ok('normal play never hits the ceiling (a page load of 8 requests, then 1 request every 300 ms for 5 min)', () => {
	resetBuckets();
	for (let i = 0; i < 8; i++) assert.equal(admit({ ...on, userId: 2, ip: null, now: T0 }), null);
	for (let ms = 300; ms < 300_000; ms += 300) assert.equal(admit({ ...on, userId: 2, ip: null, now: T0 + ms }), null);
	// a burst of 40 quick taps + reloads in 2 s
	for (let i = 0; i < 40; i++) assert.equal(admit({ ...on, userId: 2, ip: null, now: T0 + 300_000 + i * 50 }), null);
});

await ok('visitors without a session share a bucket per network (/64 for IPv6), looser than a player', () => {
	resetBuckets();
	let a = 0;
	for (let i = 0; i < 400; i++) if (!admit({ ...on, userId: null, ip: `2001:db8:5:6::${(i + 1).toString(16)}`, now: T0 })) a++;
	assert.equal(a, EDGE.anon.burst, 'rotating addresses inside one /64 does not buy fresh buckets');
	assert.equal(admit({ ...on, userId: null, ip: '2001:db8:5:7::1', now: T0 }), null, 'the next /64 is its own network');
	assert.equal(admit({ ...on, userId: null, ip: '198.51.100.4', now: T0 }), null);
});

await ok('RATE_LIMIT=off (limits false) lets everything through when not shedding', () => {
	resetBuckets();
	for (let i = 0; i < 1000; i++) assert.equal(admit({ limits: false, shed: false, load: idle, userId: 3, ip: null, now: T0 }), null);
	assert.equal(bucketCount(), 0, 'no state kept when both guards are off');
});

await ok('busy loop: heavy clients are always shed, others by a chance that grows with the lag', () => {
	resetBuckets();
	// client 10 used 40 of its 60 tokens
	for (let i = 0; i < 40; i++) admit({ ...on, userId: 10, ip: null, now: T0 });
	const never = () => 0.999999;
	const always = () => 0;
	const lag = EDGE.shedMs + 1;
	const heavy = admit({ ...on, load: lagged(lag), userId: 10, ip: null, now: T0, random: never });
	assert.ok(heavy && heavy.status === 503 && heavy.why === 'busy' && heavy.retryAfter === EDGE.retryAfterS);
	assert.equal(admit({ ...on, load: lagged(lag), userId: 11, ip: null, now: T0, random: () => 0.01 }), null, 'just past shedMs a light player almost always gets in');
	assert.equal(admit({ ...on, load: lagged(EDGE.shedMs), userId: 11, ip: null, now: T0, random: always }), null, 'at shedMs nobody light is shed');
	const mid = (EDGE.shedMs + EDGE.hardMs) / 2;
	let shed = 0;
	for (let i = 0; i < 1000; i++) if (admit({ ...on, load: lagged(mid), userId: 2000 + i, ip: null, now: T0 })) shed++;
	assert.ok(shed > 350 && shed < 550, `half way, about maxShed/2 of light requests are shed: ${shed}/1000`);
	const hard = EDGE.hardMs + 500;
	assert.ok(admit({ ...on, load: lagged(hard), userId: 12, ip: null, now: T0, random: () => EDGE.maxShed - 0.01 })?.status === 503, 'past hardMs most are shed');
	assert.equal(admit({ ...on, load: lagged(hard), userId: 13, ip: null, now: T0, random: () => EDGE.maxShed + 0.01 }), null, '... never all of them');
	assert.equal(admit({ ...on, load: idle, userId: 10, ip: null, now: T0 }), null, 'no lag: the heavy client is fine again (still under its ceiling)');
	assert.equal(admit({ limits: true, shed: false, load: { lag: 5000, util: 1 }, userId: 10, ip: null, now: T0 }), null, 'shedding off (dev) ignores lag');
});

await ok('the bucket map stays bounded', () => {
	resetBuckets();
	for (let i = 0; i < EDGE.maxBuckets * 2; i++) admit({ ...on, userId: null, ip: `198.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`, now: T0 + i });
	assert.ok(bucketCount() <= EDGE.maxBuckets, `size ${bucketCount()}`);
	resetBuckets();
});

await ok('refusals answer in the shape the asker understands', async () => {
	const r = { status: 429 as const, retryAfter: 1, why: 'limit' as const };
	const act = refusalResponse(r, { isDataRequest: false, isAction: true, accept: 'application/json' });
	assert.equal(act.status, 429);
	assert.equal(act.headers.get('retry-after'), '1');
	assert.deepEqual(await act.json(), { type: 'error', error: { message: 'Too many requests at once. Wait a moment, then try again.' } });
	const data = refusalResponse({ ...r, status: 503, why: 'busy' }, { isDataRequest: true, isAction: false, accept: '*/*' });
	assert.equal(data.headers.get('content-type'), 'application/json');
	assert.match((await data.json()).message, /busy/);
	const page = refusalResponse(r, { isDataRequest: false, isAction: false, accept: 'text/html,application/xhtml+xml' });
	assert.match(page.headers.get('content-type') ?? '', /text\/html/);
	const html = await page.text();
	assert.ok(html.includes('http-equiv="refresh"') && !/<script/i.test(html), 'retries by itself, with no inline script');
	assert.equal(page.headers.get('cache-control'), 'no-store');
});

await ok('a busy loop is seen by utilisation too (many short requests, no single long stall)', () => {
	resetBuckets();
	const busy = (util: number, lag = EDGE.busyLagMs + 5): Load => ({ lag, util });
	const visitor = (i: number) => `203.0.${(i >> 8) & 255}.${i & 255}`;
	assert.equal(admit({ ...on, load: busy(EDGE.busyFrom), userId: null, ip: visitor(1), now: T0, random: () => 0 }), null, 'at busyFrom nobody light is shed');
	let shed = 0;
	for (let i = 0; i < 1000; i++) if (admit({ ...on, load: busy(1), userId: null, ip: visitor(100 + i), now: T0 })) shed++;
	assert.ok(shed > 820 && shed < 960, `fully busy: about maxShed of light visitors shed: ${shed}/1000`);
	assert.equal(admit({ ...on, load: busy(1, 2), userId: null, ip: visitor(2), now: T0, random: () => 0 }), null, 'busy but not late (tiny refusals keep it busy): visitors still get in');
	let players = 0;
	for (let i = 0; i < 1000; i++) if (admit({ ...on, load: busy(1), userId: 5000 + i, ip: null, now: T0 })) players++;
	assert.equal(players, 0, 'busy but on time: logged-in players are not shed (visitors go first)');
});

await ok('the load timer sees a blocked event loop, and a busy one', async () => {
	startLoadMonitor();
	// settle: on a busy laptop other processes can delay a timer now and then
	const calm = async () => {
		for (let i = 0; i < 100 && (loopLoad().lag >= EDGE.shedMs || loopLoad().util >= EDGE.busyFrom); i++) await new Promise((r) => setTimeout(r, 50));
		return { ...loopLoad() };
	};
	const before = await calm();
	const until = performance.now() + 400;
	while (performance.now() < until); // block the loop for 400 ms, like a flood of synchronous requests
	await new Promise((r) => setTimeout(r, EDGE.sampleMs * 2));
	const during = { ...loopLoad() };
	assert.ok(before.lag < EDGE.shedMs && before.util < EDGE.busyFrom, `idle ${JSON.stringify(before)}`);
	assert.ok(during.lag > EDGE.shedMs, `blocked lag ${during.lag}`);
	// many short tasks back to back (each 8 ms, a timer turn between them): no big lag, but the loop is always working
	const stop = performance.now() + 1500;
	while (performance.now() < stop) {
		const t = performance.now() + 8;
		while (performance.now() < t);
		await new Promise((r) => setImmediate(r));
	}
	assert.ok(loopLoad().util > EDGE.busyFrom, `busy util ${loopLoad().util}`);
	const after = await calm();
	assert.ok(after.lag < EDGE.shedMs && after.util < EDGE.busyFrom, `recovers: ${JSON.stringify(after)}`);
});

await ok('CSP: no unsafe-inline for scripts, styles keep it, dev adds the HMR websocket', () => {
	const prod = cspHeader(cspDirectives(false));
	assert.match(prod, /(^|; )script-src 'self'(;|$)/);
	assert.ok(!/script-src[^;]*unsafe-inline/.test(prod));
	assert.match(prod, /style-src 'self' 'unsafe-inline' https:\/\/fonts\.googleapis\.com/);
	assert.match(prod, /frame-ancestors 'none'/);
	assert.match(prod, /object-src 'none'/);
	assert.ok(!prod.includes('ws:'));
	assert.match(cspHeader(cspDirectives(true)), /connect-src 'self' data: blob: ws: wss:/);
});

console.log(`\n${checks} edge checks passed`);
