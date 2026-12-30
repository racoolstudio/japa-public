import { performance } from 'node:perf_hooks';

/**
 * The front door's own limits (DOS-2, DOS-6). No app imports: scripts/edge-rules.ts drives this file directly.
 *
 * The game is one Node process running synchronous SQLite, so one client that repeats a heavy request (/play, its
 * __data.json, /api/phone, /score) keeps the event loop busy and every other player waits. Two guards run in
 * hooks.server.ts before any page or endpoint work. Static files (sirv in production, Vite in dev) and
 * SvelteKit's /_app/ files are answered before hooks run, so they never count.
 *
 * 1. A coarse per-client ceiling: a token bucket per logged-in player, or, without a session, per network (an
 *    IPv4 address, or an IPv6 /64, which one home or VPS holds whole). It sits far above what a person does (a busy
 *    player makes 1-3 requests a second, a page load a handful), so it only stops scripts: 429 + Retry-After.
 *    Logged-in requests also draw on a much looser bucket per network (DOS-6: one attacker with 30 accounts used to get
 *    30 × the player rate, because sessions were never counted per network). It is sized for carrier NAT, where many
 *    real players share one IPv4 address, and a network past half of it counts as heavy under load (shed first).
 * 2. Load shedding. A timer samples how late the event loop runs (lag) and how much of the time it is working
 *    (utilisation). Under a flood both climb: requests queue behind each other, so a player's 1 ms request waits
 *    a quarter of a second or more. Then:
 *    - a client that has used more than half its burst gets a quick 503 + Retry-After every time;
 *    - visitors without a session are turned away by a chance that grows with lag or utilisation (none at the
 *      first mark, maxShed at the second), so a flood of anonymous page loads from many addresses (a botnet, where
 *      no per-client ceiling helps) is mostly answered with cheap 503s instead of 6 ms pages;
 *    - logged-in players only by a chance that grows with lag: while shedding visitors keeps the loop on time,
 *      the game keeps working for the people playing it.
 *    The chances for light clients follow the sustained lag (the middle of the last three samples), not the instant
 *    one: a single slow task (a GC pause, one 300 ms request) must not turn away the requests that queued behind it.
 *    Heavy clients still go on the instant spike.
 *    (A count of requests in flight would not work: each request runs synchronously, so they never overlap.)
 *
 * All the numbers live in EDGE.
 */
export const EDGE = {
	/** per logged-in player: requests a second, sustained, and the burst a page load or quick taps can use */
	user: { rate: 10, burst: 60 },
	/** per network without a session: phone carriers put many people behind one IPv4 address, so this is looser */
	anon: { rate: 20, burst: 120 },
	/**
	 * per network, every logged-in request together (DOS-6). Carrier NAT can put dozens of active players behind one
	 * IPv4 address (a player averages well under 1 request a second), so this is far looser than one player's.
	 */
	netPlayers: { rate: 60, burst: 600 },
	/** buckets kept at most; past this the full ones go first, then the least recently used */
	maxBuckets: 50_000,
	/** how often the load timer samples (ms) */
	sampleMs: 50,
	/** loop lag (ms): from shedMs heavy clients are turned away and others start to be; at hardMs others at maxShed */
	shedMs: 100,
	hardMs: 300,
	/**
	 * share of time the loop is working (0..1, smoothed over about half a second): the same two marks. It only counts
	 * while the loop is also at least busyLagMs late: a loop kept busy by thousands of tiny refusals still answers
	 * a player at once, and turning that player away would help nobody.
	 */
	busyFrom: 0.85,
	busyFull: 0.98,
	busyLagMs: 20,
	/** the most of the light clients ever turned away: some always get through */
	maxShed: 0.9,
	/** seconds a client turned away for load is told to wait */
	retryAfterS: 2
} as const;

/**
 * The client's network: an IPv4 address as is, an IPv6 one by its /64 (one host can hold a whole /64). The same rule as
 * ratelimit.ts clientNetwork (this file takes no app imports, so it keeps its own copy): brackets and a %zone are
 * dropped, case and leading zeros folded, and an IPv4-mapped address is its IPv4 in either spelling
 * (::ffff:203.0.113.9 and ::ffff:cb00:7109 are 203.0.113.9).
 */
export function clientNetwork(ip: string): string {
	const s = String(ip ?? '')
		.trim()
		.toLowerCase()
		.replace(/^\[|\]$/g, '')
		.replace(/%.*$/, '');
	const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
	if (v4) return v4[1];
	const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(s);
	if (hex) {
		const [a, b] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
		return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
	}
	const parts = s.split('::');
	if (!s.includes(':') || parts.length > 2 || !/^[0-9a-f:.]+$/.test(s)) return s.slice(0, 64);
	const groups = (p: string) => (p ? p.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g])) : []);
	const head = groups(parts[0]);
	const tail = parts.length > 1 ? groups(parts[1]) : [];
	const full = parts.length > 1 ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
	return `${full
		.slice(0, 4)
		.map((g) => g.replace(/^0+(?=.)/, '') || '0')
		.join(':')}::/64`;
}

/**
 * A loopback or private network (127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, ::1, fc00::/7, fe80::/10). On
 * an internet deploy a visitor never has one: such an address means the proxy chain is not passing the visitor's address
 * (every player would look like one network), or a home-network install. Either way it gets no per-network players
 * bucket, so a proxy mistake can never turn every player away together.
 */
export function privateNetwork(net: string): boolean {
	const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(net);
	if (v4) {
		const [a, b] = [Number(v4[1]), Number(v4[2])];
		return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127) || a === 0;
	}
	return net === '0:0:0:0::/64' || /^f[cd][0-9a-f]{0,2}:/.test(net) || /^fe[89ab][0-9a-f]?:/.test(net);
}

type Bucket = { tokens: number; at: number };
/** Map order is least recently used first: a touched bucket is deleted and set again. */
const buckets = new Map<string, Bucket>();
const limitsOf = (key: string) => (key.startsWith('u:') ? EDGE.user : key.startsWith('p:') ? EDGE.netPlayers : EDGE.anon);

function prune(now: number) {
	const target = Math.floor(EDGE.maxBuckets * 0.9);
	// a bucket that has refilled to full is the same as no bucket
	for (const [k, b] of buckets) {
		const { rate, burst } = limitsOf(k);
		if (b.tokens + ((now - b.at) / 1000) * rate >= burst) buckets.delete(k);
	}
	for (const k of buckets.keys()) {
		if (buckets.size <= target) break;
		buckets.delete(k);
	}
}

function bucket(key: string, now: number): Bucket {
	const { rate, burst } = limitsOf(key);
	let b = buckets.get(key);
	if (b) {
		buckets.delete(key);
		b.tokens = Math.min(burst, b.tokens + (Math.max(0, now - b.at) / 1000) * rate);
		b.at = now;
	} else {
		if (buckets.size >= EDGE.maxBuckets) prune(now);
		b = { tokens: burst, at: now };
	}
	buckets.set(key, b);
	return b;
}

export const bucketCount = () => buckets.size;
/** Tests only: forget every bucket. */
export const resetBuckets = () => buckets.clear();

/**
 * lag: how late the loop runs now (up at once, down over a few samples); steady: the middle of the last three samples, so
 * one slow task does not count as overload (optional: without it, lag is used); util: share of time the loop works.
 */
export type Load = { lag: number; util: number; steady?: number };
const G = globalThis as typeof globalThis & { __japaLoad?: Load };
/** Starts the load timer once per process (a dev reload re-imports this file). It never keeps the process alive. */
export function startLoadMonitor(): void {
	if (G.__japaLoad) return;
	const state: Load = { lag: 0, util: 0, steady: 0 };
	G.__japaLoad = state;
	let last = performance.now();
	let elu = performance.eventLoopUtilization();
	const recent = [0, 0, 0];
	const t = setInterval(() => {
		const now = performance.now();
		const late = Math.max(0, now - last - EDGE.sampleMs);
		last = now;
		// up at once, down over a few samples: one quick gap between two floods does not reopen the door
		state.lag = late >= state.lag ? late : state.lag * 0.8 + late * 0.2;
		// sustained: the middle of the last three samples. One 400 ms task gives one late sample, so this stays low
		recent.shift();
		recent.push(late);
		state.steady = steadyOf(recent);
		const cur = performance.eventLoopUtilization();
		const u = performance.eventLoopUtilization(cur, elu).utilization;
		elu = cur;
		if (Number.isFinite(u)) state.util = state.util * 0.7 + u * 0.3;
	}, EDGE.sampleMs);
	(t as { unref?: () => void }).unref?.();
}
/** the middle of three samples */
export const steadyOf = (r: number[]) => [...r].sort((a, b) => a - b)[Math.floor(r.length / 2)] ?? 0;
/** How loaded the event loop is now, smoothed; zeros when the timer is not running (dev). */
export const loopLoad = (): Load => G.__japaLoad ?? { lag: 0, util: 0 };

/** 0 below the first mark, 1 at the second, linear between. */
const ramp = (x: number, from: number, full: number) => Math.max(0, Math.min(1, (x - from) / (full - from)));

export type Refusal = { status: 429 | 503; retryAfter: number; why: 'limit' | 'busy' };

/**
 * Lets a request in (null) or says why not. `limits` is the per-client ceiling (off only with RATE_LIMIT=off,
 * which an https production refuses); `shed` is load shedding (off in dev, where Vite's own compiles load the loop).
 */
export function admit(o: { userId: number | null; ip: string | null; now: number; load: Load; limits: boolean; shed: boolean; random?: () => number }): Refusal | null {
	if (!o.limits && !o.shed) return null;
	const net = o.ip ? clientNetwork(o.ip) : null;
	const key = o.userId != null ? `u:${o.userId}` : net ? `n:${net}` : null;
	const cfg = key ? limitsOf(key) : EDGE.anon;
	const b = key ? bucket(key, o.now) : null;
	// a logged-in request also counts against its network's players bucket (DOS-6); visitors already are per network
	const nb = o.userId != null && net && !privateNetwork(net) ? bucket(`p:${net}`, o.now) : null;
	if (o.limits && b && b.tokens < 1) return { status: 429, retryAfter: Math.max(1, Math.ceil((1 - b.tokens) / cfg.rate)), why: 'limit' };
	if (o.limits && nb && nb.tokens < 1) return { status: 429, retryAfter: Math.max(1, Math.ceil((1 - nb.tokens) / EDGE.netPlayers.rate)), why: 'limit' };
	const steady = o.load.steady ?? o.load.lag;
	const busy = o.load.lag > EDGE.busyLagMs ? ramp(o.load.util, EDGE.busyFrom, EDGE.busyFull) : 0;
	if (o.shed && (o.load.lag > EDGE.shedMs || busy > 0)) {
		// heavy: this client, or (for players) its whole network, has used more than half its burst
		const heavy = !b || b.tokens < cfg.burst / 2 || (nb !== null && nb.tokens < EDGE.netPlayers.burst / 2);
		const late = ramp(steady, EDGE.shedMs, EDGE.hardMs);
		const p = EDGE.maxShed * (o.userId != null ? late : Math.max(late, busy));
		if (heavy || (o.random ?? Math.random)() < p) return { status: 503, retryAfter: EDGE.retryAfterS, why: 'busy' };
	}
	if (b) b.tokens -= 1;
	if (nb) nb.tokens -= 1;
	return null;
}

let tally = { limit: 0, busy: 0, since: 0, lag: 0, util: 0 };
/** One log line when refusals start and one a minute while they go on: a flood must not fill the disk with logs. */
export function noteRefusal(r: Refusal, load: Load, now: number): void {
	tally[r.why]++;
	tally.lag = Math.max(tally.lag, load.lag);
	tally.util = Math.max(tally.util, load.util);
	const loadText = () => `loop up to ${Math.round(tally.lag)} ms late, ${Math.round(tally.util * 100)}% busy`;
	if (!tally.since) {
		tally.since = now;
		console.warn(`[edge] turning requests away: ${r.why === 'limit' ? 'a client is over the per-client ceiling' : `the server is overloaded (${loadText()})`}`);
	} else if (now - tally.since >= 60_000) {
		console.warn(`[edge] last ${Math.round((now - tally.since) / 1000)} s: ${tally.limit} over the per-client ceiling, ${tally.busy} shed while overloaded (${loadText()})`);
		tally = { limit: 0, busy: 0, since: now, lag: 0, util: 0 };
	}
}

const MESSAGE = {
	limit: 'Too many requests at once. Wait a moment, then try again.',
	busy: 'Japa is very busy right now. Try again in a moment.'
} as const;

/**
 * The refusal in the shape the asker understands: a SvelteKit form action gets an ActionResult (ActForm shows
 * "Server wahala (429). Tap to retry." and the game stays on screen), a page's __data.json and the /api routes
 * get JSON { message } (the error page shows it), a browser page load gets a small page that retries by itself.
 */
export function refusalResponse(r: Refusal, req: { isDataRequest: boolean; isAction: boolean; accept: string }): Response {
	const headers = new Headers({ 'retry-after': String(r.retryAfter), 'cache-control': 'no-store' });
	const message = MESSAGE[r.why];
	if (req.isAction) {
		headers.set('content-type', 'application/json');
		return new Response(JSON.stringify({ type: 'error', error: { message } }), { status: r.status, headers });
	}
	if (!req.isDataRequest && req.accept.includes('text/html')) {
		headers.set('content-type', 'text/html; charset=utf-8');
		const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="${r.retryAfter + 1}"><title>Japa</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#eef2f7;color:#1d2433;font-family:system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box"><div><p style="font-weight:700;font-size:1.1rem">${message}</p><p style="color:#5b6472;font-size:0.9rem">This page tries again by itself.</p></div></body></html>`;
		return new Response(html, { status: r.status, headers });
	}
	headers.set('content-type', 'application/json');
	return new Response(JSON.stringify({ message }), { status: r.status, headers });
}
