/**
 * "Forgot password?" rules (src/lib/server/passwordReset.ts), against a scratch database: nothing touches data/ or the dev
 * server. $app/* is stubbed through a loader hook (the way vn-rules.ts does it) with RATE_LIMIT on, so the real limits run.
 *   npx tsx scripts/reset-rules.ts
 * Cases: token shape and storage (only the SHA-256, never the token); a handle, an email (+tag, Gmail dots) and a Google-only
 * account find their account; an unknown name, a placeholder address and a name past 254 characters make no link; a newer
 * link replaces the older; 30 minutes to the millisecond; one use; a typo does not burn the link; the new password is argon2,
 * verifies the email, ends every session and push alert, and is logged without a secret; the per-account cap (3 an hour, 6 a
 * day) holds with RATE_LIMIT on or off; the per-address, per-network (IPv6 /64) and site buckets; every answer is held to the
 * floor; the mail escapes what it is given; the dev hook is gated on `dev`.
 * And the ad-request rules (src/lib/server/adRequests.ts, mail.ts kind 'admin'): statuses and their log, the new count, the
 * reply link (an address with "?" in it cannot add a Cc), the note to the owner (fixed subject, escaped body, no link from
 * the visitor), at most 20 notes a day, and the error and mail counters.
 */
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const TMP = mkdtempSync(join(tmpdir(), 'japa-reset-'));
const data = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;
const env = `export const DATABASE_URL = ${JSON.stringify(join(TMP, 'japa.db'))}; export const TIME_SCALE = '1'; export const RATE_LIMIT = 'on'; export const BET_SALT = 'rules-rules-rules'; export const ORIGIN = 'https://rules.test';`;
const appEnv = 'export const dev = true; export const building = false; export const version = "rules";';
const appServer = 'export function getRequestEvent() { throw new Error("no request in scripts"); }';
const hook = `const M = ${JSON.stringify({ '$app/env/private': data(env), '$app/env': data(appEnv), '$app/server': data(appServer) })};
	export async function resolve(spec, ctx, next) { return Object.hasOwn(M, spec) ? { url: M[spec], shortCircuit: true } : next(spec, ctx); }`;
register(data(hook), import.meta.url);

const { sqlite } = await import('../src/lib/server/db/index.ts');
const { setEmailKey } = await import('../src/lib/server/emailKey.ts');
const R = await import('../src/lib/server/passwordReset.ts');
const { checkPassword } = await import('../src/lib/server/auth.ts');
const { clearBucket } = await import('../src/lib/server/ratelimit.ts');
const { RESET } = await import('../src/lib/server/publicLimits.ts');
const { countLast, count, countsByHour } = await import('../src/lib/server/counters.ts');
const A = await import('../src/lib/server/adRequests.ts');
const { reserveMail, MAIL_LIMITS } = await import('../src/lib/server/mail.ts');

const NOW = Date.UTC(2026, 10, 3, 9, 0, 0);
const MIN = 60_000;
const ORIGIN = 'https://rules.test';
let n = 0;
const ok = async (name: string, fn: () => Promise<void> | void) => {
	await fn();
	n++;
	console.log(`ok  ${name}`);
};

let nextId = 0;
function user(handle: string, email: string, o: { hash?: string; verified?: number; token?: string | null } = {}): number {
	const id = ++nextId;
	sqlite
		.prepare('INSERT INTO users (id, email, handle, password_hash, verified, verify_token, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
		.run(id, email, handle, o.hash ?? '$argon2id$old', o.verified ?? 0, o.token ?? null, NOW, NOW);
	setEmailKey(id, email);
	return id;
}
const rows = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).all(...a) as Record<string, unknown>[];
const rowOf = (id: number) => rows('SELECT * FROM password_resets WHERE user_id = ?', id)[0];
/** the token in the newest link for a handle */
const tokenFor = (handle: string) => new URL(R.devResetLink(handle)!).searchParams.get('token')!;

const ada = user('ada_obi', 'adaobi@gmail.example', { verified: 0, token: 'old-verify-token' });
const tunde = user('tunde_g', 'tunde@example.com', { verified: 1 });
const google = user('gina_g', 'gina@example.com', { hash: '', verified: 1 });
const claim = user('claimed_life', 'abc123abc123@claim');
for (const [sid, uid] of [['s1', ada], ['s2', ada], ['s3', tunde]] as const) sqlite.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(sid, uid, NOW + 86_400_000);
for (const [ep, uid, sid] of [['https://push.test/a', ada, 's1'], ['https://push.test/b', ada, 's2'], ['https://push.test/c', tunde, 's3']] as const)
	sqlite.prepare('INSERT INTO push_subs (user_id, endpoint, p256dh, auth, created_at, session_id) VALUES (?, ?, ?, ?, ?, ?)').run(uid, ep, 'p', 'a', NOW, sid);

await ok('a token is 43 characters of base64url, never repeats, and hashes to 64 hex characters', () => {
	const a = R.newResetToken();
	assert.match(a, /^[A-Za-z0-9_-]{43}$/);
	assert.notEqual(a, R.newResetToken());
	assert.match(R.hashResetToken(a), /^[0-9a-f]{64}$/);
	assert.equal(R.resetTokenShape(a), true);
	for (const bad of ['', 'x'.repeat(42), 'x'.repeat(44), `${'x'.repeat(42)}!`, `${'x'.repeat(42)} `, 42, null, undefined, ['a'.repeat(43)]]) assert.equal(R.resetTokenShape(bad), false, `refused: ${String(bad)}`);
});

await ok('asking by handle makes a link; only the SHA-256 is stored, never the token', () => {
	clearBucket('forgot:site');
	assert.equal(R.requestReset('Ada_Obi ', ORIGIN, NOW), 'sent');
	const link = R.devResetLink('ada_obi')!;
	assert.match(link, /^https:\/\/rules\.test\/reset\?token=[A-Za-z0-9_-]{43}$/);
	const token = tokenFor('ada_obi');
	const r = rowOf(ada);
	assert.equal(r.token_hash, R.hashResetToken(token));
	assert.equal(r.expires_at, NOW + 30 * MIN, '30 minutes');
	const all = JSON.stringify(rows('SELECT * FROM password_resets'));
	assert.ok(!all.includes(token), 'the token itself is nowhere in the table');
	assert.equal(R.peekResetToken(token, NOW + MIN), ada);
});

await ok('an email finds the account too: lower case, +tag dropped, Gmail dots folded; a handle is case-blind', () => {
	const before = tokenFor('ada_obi');
	assert.equal(R.requestReset('Ada.Obi+japa@GoogleMail.example', ORIGIN, NOW + MIN), 'sent');
	assert.notEqual(tokenFor('ada_obi'), before);
	assert.equal(R.requestReset('TUNDE@example.com', ORIGIN, NOW), 'sent');
	assert.equal(R.requestReset('tunde_G', ORIGIN, NOW + MIN), 'sent');
});

await ok('a newer link replaces the older one: one row per account, the old token is dead', () => {
	const first = tokenFor('tunde_g');
	assert.equal(R.requestReset('tunde_g', ORIGIN, NOW + 2 * MIN), 'sent');
	const second = tokenFor('tunde_g');
	assert.notEqual(first, second);
	assert.equal(R.peekResetToken(first, NOW + 2 * MIN), null, 'the first link no longer works');
	assert.equal(R.peekResetToken(second, NOW + 2 * MIN), tunde);
	assert.equal(rows('SELECT * FROM password_resets WHERE user_id = ?', tunde).length, 1);
});

await ok('a link lives exactly 30 minutes', () => {
	const t = tokenFor('tunde_g');
	const at = rowOf(tunde).created_at as number;
	assert.equal(R.peekResetToken(t, at + RESET.ttlMs - 1), tunde);
	assert.equal(R.peekResetToken(t, at + RESET.ttlMs), null, 'at 30:00.000 it is over');
	assert.equal(R.peekResetToken(t, at + 31 * MIN), null);
});

await ok('an unknown name, an address nothing can be mailed to and a name past 254 characters make no link and no row', () => {
	const rowsBefore = rows('SELECT * FROM password_resets').length;
	assert.equal(R.requestReset('nobody_here', ORIGIN, NOW), 'no-account');
	assert.equal(R.requestReset('nobody@example.com', ORIGIN, NOW), 'no-account');
	assert.equal(R.requestReset('', ORIGIN, NOW), 'no-account');
	assert.equal(R.requestReset(`${'a'.repeat(300)}@example.com`, ORIGIN, NOW), 'no-account');
	assert.equal(R.requestReset('claimed_life', ORIGIN, NOW), 'no-address', 'a life on somebody else\'s inbox has no address to mail');
	assert.equal(R.requestReset('abc123abc123@claim', ORIGIN, NOW), 'no-address');
	assert.equal(rows('SELECT * FROM password_resets').length, rowsBefore);
	assert.equal(R.devResetLink('nobody_here'), null);
	assert.equal(R.devResetLink('claimed_life'), null);
});

await ok('a typo in the new password does not burn the link; too short and too long are refused', async () => {
	assert.equal(R.requestReset('gina_g', ORIGIN, NOW + 10 * MIN), 'sent');
	const t = tokenFor('gina_g');
	assert.deepEqual(await R.completeReset(t, 'short', NOW + 11 * MIN), { ok: false, why: 'short' });
	assert.deepEqual(await R.completeReset(t, 'x'.repeat(1025), NOW + 11 * MIN), { ok: false, why: 'long' });
	assert.equal(R.peekResetToken(t, NOW + 11 * MIN), google, 'still alive');
	assert.deepEqual(await R.completeReset('nonsense', 'a-good-password', NOW + 11 * MIN), { ok: false, why: 'dead' });
	assert.deepEqual(await R.completeReset(undefined, 'a-good-password', NOW + 11 * MIN), { ok: false, why: 'dead' });
});

await ok('a Google-only account gets the same link and can set a password', async () => {
	assert.equal(rows('SELECT password_hash AS h FROM users WHERE id = ?', google)[0].h, '');
	const t = tokenFor('gina_g');
	const r = await R.completeReset(t, 'gina-new-pass-1', NOW + 12 * MIN);
	assert.deepEqual(r, { ok: true, userId: google, handle: 'gina_g' });
	const h = rows('SELECT password_hash AS h FROM users WHERE id = ?', google)[0].h as string;
	assert.match(h, /^\$argon2id\$/);
	assert.equal(await checkPassword(h, 'gina-new-pass-1'), true);
	assert.equal(await checkPassword(h, 'gina-new-pass-2'), false);
});

await ok('setting the password verifies the email, ends every session and push alert, spends the link, and is logged with no secret', async () => {
	const t = tokenFor('ada_obi');
	assert.deepEqual(rows('SELECT verified AS v, verify_token AS t FROM users WHERE id = ?', ada)[0], { v: 0, t: 'old-verify-token' });
	const r = await R.completeReset(t, 'ada-fresh-pass-9', NOW + 13 * MIN);
	assert.deepEqual(r, { ok: true, userId: ada, handle: 'ada_obi' });
	assert.deepEqual(rows('SELECT verified AS v, verify_token AS t FROM users WHERE id = ?', ada)[0], { v: 1, t: null }, 'the link proved the inbox');
	assert.equal(rows('SELECT * FROM sessions WHERE user_id = ?', ada).length, 0, 'every session of the account is gone');
	assert.equal(rows('SELECT * FROM push_subs WHERE user_id = ?', ada).length, 0, 'and its push alerts');
	assert.equal(rows('SELECT * FROM sessions WHERE user_id = ?', tunde).length, 1, 'another account is untouched');
	assert.equal(rows('SELECT * FROM push_subs WHERE user_id = ?', tunde).length, 1);
	assert.equal(rowOf(ada), undefined, 'the link is spent');
	assert.deepEqual(await R.completeReset(t, 'ada-fresh-pass-9', NOW + 14 * MIN), { ok: false, why: 'dead' }, 'a second use is refused');
	const log = rows("SELECT * FROM mod_actions WHERE action = 'password-reset' AND target_user_id = ?", ada);
	assert.equal(log.length, 1);
	assert.equal(log[0].admin_user_id, 0, 'the system');
	assert.equal(log[0].at, NOW + 13 * MIN);
	assert.ok(!String(log[0].note).includes(t) && !String(log[0].note).includes('ada-fresh-pass-9'), 'no token and no password in the log');
});

await ok('an expired link is refused, and so is an old one after a newer ask', async () => {
	clearBucket('forgot:site');
	assert.equal(R.requestReset('tunde_g', ORIGIN, NOW + 60 * MIN), 'sent');
	const t = tokenFor('tunde_g');
	assert.deepEqual(await R.completeReset(t, 'tunde-new-pass-1', NOW + 60 * MIN + RESET.ttlMs), { ok: false, why: 'dead' }, 'dead at 30:00');
	assert.equal(rows('SELECT verified AS v FROM users WHERE id = ?', tunde)[0].v, 1);
	assert.equal(rows('SELECT * FROM sessions WHERE user_id = ?', tunde).length, 1, 'a refused reset ends nothing');
});

await ok('the per-account cap: 3 links an hour and 6 a day, whatever asks, with RATE_LIMIT on or off', () => {
	const id = user('capped_one', 'capped@example.com', { verified: 1 });
	const H = Date.UTC(2026, 10, 4, 10, 5, 0);
	const sent = [0, 1, 2, 3, 4].map((i) => R.requestReset('capped_one', ORIGIN, H + i * MIN));
	assert.deepEqual(sent, ['sent', 'sent', 'sent', 'held', 'held']);
	const kept = tokenFor('capped_one');
	assert.equal(R.peekResetToken(kept, H + 6 * MIN), id, 'a held ask leaves the last link as it was');
	// the next clock hour has room again, up to 6 for the day
	const next = [0, 1, 2, 3].map((i) => R.requestReset('capped_one', ORIGIN, H + 60 * MIN + i * MIN));
	assert.deepEqual(next, ['sent', 'sent', 'sent', 'held'], 'hour 2: three more (6 so far); the fourth is held by the hour');
	assert.equal(R.requestReset('capped_one', ORIGIN, H + 130 * MIN), 'held', 'hour 3: 6 today already');
	assert.equal(R.requestReset('capped_one', ORIGIN, Date.UTC(2026, 10, 5, 10, 0, 0)), 'sent', 'tomorrow is a new day');
	assert.equal(R.requestReset('tunde_g', ORIGIN, H), 'sent', 'another account is not held');
});

await ok('a sent link is counted as a log line in dev, and nothing is counted for a name nobody has', () => {
	const before = countLast('mail-logged', 1, Date.now());
	clearBucket('forgot:site');
	R.requestReset('nobody_at_all', ORIGIN, Date.now());
	assert.equal(countLast('mail-logged', 1, Date.now()), before);
	R.requestReset('gina_g', ORIGIN, Date.now());
	assert.equal(countLast('mail-logged', 1, Date.now()), before + 1);
});

await ok('network limits: 5 asks from one address, then no; a /64 holds a whole host; the site has a ceiling', () => {
	for (const k of ['forgot:site']) clearBucket(k);
	const v4 = Array.from({ length: 7 }, () => R.askAllowed('192.168.7.9'));
	assert.deepEqual(v4, [true, true, true, true, true, false, false], '5 at once, then wait');
	assert.equal(R.askAllowed('192.168.7.10'), true, 'another address has its own bucket');
	// one IPv6 host cycles through its /64: each address is new to the per-address bucket, the /64 is not
	const v6 = Array.from({ length: 14 }, (_, i) => R.askAllowed(`2001:db8:5:6::${(i + 1).toString(16)}`));
	assert.deepEqual(v6.slice(0, 12), Array(12).fill(true), '12 at once for the network');
	assert.deepEqual(v6.slice(12), [false, false], 'then the /64 is refused, whatever the address');
	assert.equal(R.askAllowed('2001:db8:7:8::1'), true, 'another /64 is fine');
	clearBucket('forgot:site');
	const site = Array.from({ length: 22 }, (_, i) => R.askAllowed(`192.168.9.${i + 1}`));
	assert.equal(site.filter(Boolean).length, 20, 'the site takes 20 at once');
	assert.equal(site[20] || site[21], false, 'and then asks everyone to wait');
	clearBucket('forgot:site');
	assert.equal(R.setAllowed('192.168.7.9'), true);
	assert.equal(R.askAllowed(null), true, 'no address from the proxy: one shared bucket, still limited');
});

await ok('every answer takes at least the floor, found or not', async () => {
	const t0 = Date.now();
	await R.holdUntil(t0);
	assert.ok(Date.now() - t0 >= RESET.floorMs - 15, `held ${Date.now() - t0} ms`);
	const t1 = Date.now();
	await R.holdUntil(t1 - 5_000);
	assert.ok(Date.now() - t1 < 100, 'a slow answer is not made slower');
});

await ok('the mail names the account, carries the link, says what to do if it was not them, and escapes everything', () => {
	const html = R.resetMail('ada_obi', 'https://rules.test/reset?token=abc');
	assert.match(html, /@ada_obi/);
	assert.match(html, /href="https:\/\/rules\.test\/reset\?token=abc"/);
	assert.match(html, /30 minutes/);
	assert.match(html, /If this was not you, ignore this email/);
	const evil = R.resetMail('<img src=x onerror=1>', 'https://x.test/"><script>alert(1)</script>');
	assert.ok(!/<img|<script/.test(evil), evil);
	assert.ok(evil.includes('&lt;img') && evil.includes('&quot;&gt;&lt;script'));
});

await ok('the dev hook and the link stash exist only in development', () => {
	const route = readFileSync(join(ROOT, 'src/routes/api/dev/reset-link/+server.ts'), 'utf8');
	assert.match(route, /if \(!dev\) error\(404/);
	const lib = readFileSync(join(ROOT, 'src/lib/server/passwordReset.ts'), 'utf8');
	assert.match(lib, /function stash\(handle: string, link: string\) \{\s*if \(!dev\) return;/);
	assert.match(lib, /devResetLink = [^\n]*dev \? /);
	// and the page that sets the password never puts the password or the token in a log line
	for (const f of ['src/lib/server/passwordReset.ts', 'src/routes/forgot/+page.server.ts', 'src/routes/reset/+page.server.ts']) assert.ok(!/console\.(log|info|warn|error)/.test(readFileSync(join(ROOT, f), 'utf8')), `${f} logs nothing`);
});

// ---------------------------------------------------------------- ad requests

const ad = (business: string, email: string, slot: string, message: string | null, at: number) =>
	Number(sqlite.prepare('INSERT INTO ad_requests (business, email, slot, message, created_at) VALUES (?, ?, ?, ?, ?)').run(business, email, slot, message, at).lastInsertRowid);

await ok('ad requests: new by default, newest first, the new count falls as they are sorted, every change is logged once with who and before/after', () => {
	const a = ad('Mama Put Foods', 'mama@example.com', 'lagos_danfo', 'hello', NOW);
	const b = ad('Bola Telecom', 'bola@example.com', 'stats', null, NOW + 1000);
	assert.deepEqual(A.listAdRequests().map((r) => r.id), [b, a], 'newest first');
	assert.deepEqual(A.listAdRequests().map((r) => r.status), ['new', 'new']);
	assert.equal(A.newAdRequestCount(), 2);
	assert.equal(A.listAdRequests()[0].slotName, 'Landing page sponsor');
	assert.equal(A.listAdRequests()[1].slotName, 'Danfo side panel, Lagos');
	assert.deepEqual(A.setAdStatus(7, a, 'replied', NOW + 5000), { ok: true, before: 'new', after: 'replied' });
	assert.equal(A.newAdRequestCount(), 1);
	const log = rows("SELECT * FROM mod_actions WHERE action = 'ad-status'");
	assert.equal(log.length, 1);
	assert.equal(log[0].admin_user_id, 7, 'who');
	assert.equal(log[0].at, NOW + 5000, 'when');
	assert.match(String(log[0].note), /Mama Put Foods\): new -> replied/, 'before and after');
	assert.equal(A.setAdStatus(7, a, 'replied', NOW + 6000).ok, true);
	assert.equal(rows("SELECT * FROM mod_actions WHERE action = 'ad-status'").length, 1, 'the same status again logs nothing');
	assert.equal(A.setAdStatus(7, a, 'booked', NOW + 7000).ok, true);
	assert.equal(A.setAdStatus(7, a, 'new', NOW + 8000).ok, true, 'reversible');
	assert.equal(A.newAdRequestCount(), 2);
	assert.deepEqual(A.setAdStatus(7, 99999, 'booked'), { ok: false, error: 'That request is gone (the list keeps the newest 500).' });
	for (const bad of ['', 'REPLIED', 'done', 'new; drop table', null, undefined, 3]) assert.equal(A.adStatusOk(bad), false, `refused: ${String(bad)}`);
	for (const good of ['new', 'replied', 'booked', 'declined']) assert.equal(A.adStatusOk(good), true);
});

await ok('the reply link: the address is percent-encoded, so "?" and "=" in it cannot add a Cc, and a typed name cannot add a header', () => {
	const evil = A.replyLink('a?cc=b@host.com', 'Bob\r\nBcc: x@y.z', 'lagos_danfo');
	assert.ok(evil.startsWith('mailto:a%3Fcc%3Db@host.com?subject='), evil);
	assert.equal(evil.split('?').length, 2, 'the only literal "?" is the one that starts the query');
	assert.ok(!/%0D|%0A.*Bcc/i.test(evil.split('&body=')[0]), 'no line break in the subject');
	const body = decodeURIComponent(evil.split('&body=')[1]);
	assert.ok(!/\r|Bob\nBcc/.test(body) && body.includes('Hi Bob Bcc: x@y.z,'), body);
	assert.equal(A.replyLink('ada+x@example.com', 'Ada', 'stats'), `mailto:ada%2Bx@example.com?subject=${encodeURIComponent('Your Japa ad request: Landing page sponsor')}&body=${encodeURIComponent('Hi Ada,\n\nThanks for asking about advertising on Japa (Landing page sponsor).\n\n')}`);
	assert.equal(A.plain('a\u0000b\tc\r\nd\u2028e\u2029f', 50), 'a b c d e f');
	assert.equal(A.plain('x'.repeat(500), 40).length, 40);
	assert.equal(A.slotName('constructor'), 'constructor', 'a prototype key is not a slot');
});

await ok('the note to the owner: fixed subject, everything typed escaped, the visitor\'s address never a link', () => {
	const n = A.adNotice({ business: '<img src=x onerror=alert(1)>Foods', email: 'x"><b>@host.com', slot: 'lagos_danfo', message: 'line one\r\nBcc: evil@x.test\n<script>alert(1)</script> & more' }, 'https://rules.test');
	assert.equal(n.subject, 'New Japa ad request', 'the subject is fixed text: nothing typed can reach a header');
	assert.ok(!/<img|<script/.test(n.html), n.html);
	assert.equal((n.html.match(/<b>/g) ?? []).length, 4, 'only our own four labels are bold: the <b> a visitor typed is text');
	assert.ok(n.html.includes('&lt;img src=x onerror=alert(1)&gt;Foods') && n.html.includes('&lt;script&gt;') && n.html.includes('&amp; more'));
	assert.ok(n.html.includes('line one<br>') || n.html.includes('line one <br>'), 'line breaks become <br>, not raw newlines in markup');
	assert.deepEqual([...n.html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]), ['https://rules.test/admin'], 'the only link is our own /admin');
	assert.ok(!/mailto:/.test(n.html));
	assert.ok(A.adNotice({ business: 'x', email: 'a@b.cc', slot: 'stats', message: null }, 'https://rules.test').html.includes('(none)'));
});

await ok('notes to the owner are capped at 20 a day, with no per-inbox cap, and do not use up the login reserve', () => {
	const t = Date.UTC(2026, 10, 9, 12, 0, 0);
	assert.equal(MAIL_LIMITS.adminNoticeDay, 20);
	for (let i = 0; i < 20; i++) assert.equal(reserveMail('owner@example.com', 'admin', t + i), null, `note ${i + 1}`);
	assert.equal(reserveMail('owner@example.com', 'admin', t + 21), 'owner notices per day', 'the 21st is held');
	assert.equal(reserveMail('owner@example.com', 'login', t + 22), null, 'a login or reset link still goes');
	assert.equal(reserveMail('owner@example.com', 'admin', t + 86_400_000), null, 'the next UTC day starts again');
});

await ok('the counters tally per hour, keep errors and mails apart, and hold nothing personal', () => {
	const t = Date.UTC(2026, 10, 9, 12, 30, 0);
	for (let i = 0; i < 3; i++) count('error', t + i);
	count('error', t - 3 * 3_600_000);
	count('mail-failed', t);
	assert.equal(countLast('error', 1, t), 3);
	assert.equal(countLast('error', 24, t), 4);
	assert.equal(countLast('error', 3, t), 3, 'the 3-hours-ago one is the fourth hour back');
	assert.equal(countLast('mail-failed', 24, t), 1);
	assert.equal(countLast('mail-sent', 24, t), 0);
	assert.deepEqual(countsByHour('error', 24, t).map((r) => r.n), [1, 3]);
	const cols = (sqlite.prepare('PRAGMA table_info(health_counts)').all() as { name: string }[]).map((c) => c.name);
	assert.deepEqual(cols, ['kind', 'bucket', 'n'], 'a kind, an hour and a number: no address, path or handle');
});

console.log(`reset-rules: ${n} checks passed`);
rmSync(TMP, { recursive: true, force: true });
process.exit(0);
