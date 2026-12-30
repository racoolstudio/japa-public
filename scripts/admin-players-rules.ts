/**
 * /admin/players rules (src/lib/server/adminPlayers.ts, gameBan.ts, auth.ts's ban gate), against a scratch database: nothing
 * touches data/ or the dev server. $app/* is stubbed through a loader hook (the way reset-rules.ts does it) with RATE_LIMIT on.
 *   npx tsx scripts/admin-players-rules.ts
 * Cases:
 *  - a reason is 5 to 200 characters, a confirm is needed, and a refused action writes nothing;
 *  - FIX CASH: a signed amount (the sign is required), at most 500,000 naira or its equivalent per action and 2,000,000 a day per
 *    player (read back from the log, and gone again after 24 hours), never below 0, refused when the currency changed; it goes
 *    through withPlayer (the player is ticked, the score is recomputed, the money joins the gift lock so it cannot be sent on),
 *    shows in the feed as "Adjusted by Japa support: <reason>", and is one mod_actions row with before and after;
 *  - BAN: ends every session and push alert, the account cannot get a session by any way in (createSession sends it to
 *    /banned with its reason), a session that survives does not count as a login (userFromCookies), UNBAN lets it in; admins
 *    cannot be banned; LOG OUT EVERYWHERE; SEND PASSWORD RESET shares passwordReset's own per-account limits and mails once;
 *  - search: a handle or an email by prefix, any case, a normalised email, newest first, 20 results, no LIKE wildcards;
 *  - opening a player's page is logged once per 30 s and the entry never holds the handle;
 *  - ERASE: everything keyed to the account is gone (a table-by-table scan for the user id, the player id, the handle and the
 *    address, the log included), DMs read 'deleted', the other side has no unread badge, squads are handed over, a partner's
 *    save forgets them, other players' feed lines name '@deleted', the place-chat messages are dropped and the case author's name
 *    with them, every older log row about the account is removed and only the mod_actions entry (with a handle hash) is kept;
 *    it cannot erase an admin; a short or common handle ('out', '000', 'the') leaves every other log row, feed line and cash
 *    limit exactly as it was; and a guard that fails when a table gains a user or player id column that erase does not know about;
 *  - a cash fix that takes support money back releases the gift lock that money raised (+X then -X leaves sendable() as it was),
 *    and no cash fix touches an admin account;
 *  - a new account on the inbox of a banned one is banned too (gameBan.ts inheritBan).
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const TMP = mkdtempSync(join(tmpdir(), 'japa-admp-'));
const data = (src: string) => `data:text/javascript,${encodeURIComponent(src)}`;
const env = `export const DATABASE_URL = ${JSON.stringify(join(TMP, 'japa.db'))}; export const TIME_SCALE = '1'; export const RATE_LIMIT = 'on'; export const BET_SALT = 'rules-rules-rules'; export const ORIGIN = 'https://rules.test'; export const ADMIN_EMAILS = 'owner@rules.test';`;
const appEnv = 'export const dev = true; export const building = false; export const version = "rules";';
const appServer = 'export function getRequestEvent() { throw new Error("no request in scripts"); }';
const hook = `const M = ${JSON.stringify({ '$app/env/private': data(env), '$app/env': data(appEnv), '$app/server': data(appServer) })};
	export async function resolve(spec, ctx, next) { return Object.hasOwn(M, spec) ? { url: M[spec], shortCircuit: true } : next(spec, ctx); }`;
register(data(hook), import.meta.url);

const { sqlite } = await import('../src/lib/server/db/index.ts');
const A = await import('../src/lib/server/adminPlayers.ts');
const { isRedirect } = await import('@sveltejs/kit');
const { createSession, sessionIdOf, userFromCookies } = await import('../src/lib/server/auth.ts');
const { BAN_COOKIE, gameBanOf, inheritBan, INHERITED_REASON, isBanned, parseBanCookie, putBan, SUPPORT_EMAIL } = await import('../src/lib/server/gameBan.ts');
const { createPlayer, rowToState, sendable } = await import('../src/lib/server/players.ts');
const { requestReset, devResetLink } = await import('../src/lib/server/passwordReset.ts');
const { inboxOwner, setEmailClaim, setEmailKey } = await import('../src/lib/server/emailKey.ts');
const { dmChannel, inbox, unreadCounts } = await import('../src/lib/server/chat.ts');
const { placeStore } = await import('../src/lib/server/placechat/index.ts');
const { st: placeSt } = await import('../src/lib/server/placechat/store.ts');
const { fxRate, toNaira } = await import('../src/lib/game/money.ts');
const { computeScore } = await import('../src/lib/game/engine.ts');

// the dev mail goes to the log (mail.ts); this run does not need to read it
const realLog = console.log;
console.log = (...a: unknown[]) => void (String(a[0]).includes('[mail]') || realLog(...a));
const NOW0 = Date.now();
const HOUR = 3_600_000;
const DAY = 86_400_000;
const N = (naira: number) => naira * 100;
let n = 0;
const ok = async (name: string, fn: () => Promise<void> | void) => {
	await fn();
	n++;
	console.log(`ok  ${name}`);
};
const rows = (sql: string, ...a: unknown[]) => sqlite.prepare(sql).all(...a) as Record<string, any>[];
const one = (sql: string, ...a: unknown[]) => rows(sql, ...a)[0];
const count = (sql: string, ...a: unknown[]) => Number(Object.values(one(sql, ...a) ?? { n: 0 })[0]);
const logRows = (action: string, target?: number) => rows('SELECT * FROM mod_actions WHERE action = ?' + (target === undefined ? '' : ' AND target_user_id = ?') + ' ORDER BY id', ...(target === undefined ? [action] : [action, target]));
const MINUS = String.fromCharCode(0x2212);
const err = (r: any): string => {
	assert.ok('error' in r, `expected a refusal, got ${JSON.stringify(r)}`);
	return r.error as string;
};
const good = (r: any): string => {
	assert.ok('ok' in r, `expected success, got ${JSON.stringify(r)}`);
	return r.ok as string;
};

let nextId = 0;
function user(handle: string, email: string, o: { verified?: number; admin?: number; hash?: string; created?: number; sub?: string | null } = {}): number {
	const id = ++nextId;
	sqlite
		.prepare('INSERT INTO users (id, email, handle, password_hash, verified, is_admin, created_at, last_seen_at, google_sub) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
		.run(id, email, handle, o.hash ?? '$argon2id$old', o.verified ?? 1, o.admin ?? 0, o.created ?? NOW0 - nextId * 1000, NOW0, o.sub ?? null);
	setEmailKey(id, email);
	return id;
}
/** a user with a real player (createPlayer: the save, the feed, the denormalised columns) */
function person(handle: string, email = `${handle}@rules.test`, o: { verified?: number; admin?: number } = {}) {
	const userId = user(handle, email, o);
	const p = createPlayer(userId, handle, 'lagos', 'uk', [], null, 'hustler');
	return { userId, playerId: p.id, handle, email };
}
const patchState = (userId: number, fn: (s: any) => void) => {
	const r = one('SELECT id, state FROM players WHERE user_id = ?', userId);
	const s = JSON.parse(r.state);
	fn(s);
	sqlite.prepare('UPDATE players SET state = ? WHERE id = ?').run(JSON.stringify(s), r.id);
};
const stateOf = (userId: number) => JSON.parse(one('SELECT state FROM players WHERE user_id = ?', userId).state) as any;
const cashOf = (userId: number): number => stateOf(userId).cash;
const sessionsOf = (userId: number) => count('SELECT count(*) FROM sessions WHERE user_id = ?', userId);
function sessions(userId: number, k = 2) {
	for (let i = 0; i < k; i++) {
		sqlite.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(`s${userId}-${i}-${Math.random()}`, userId, NOW0 + DAY);
		sqlite.prepare('INSERT INTO push_subs (user_id, endpoint, p256dh, auth, created_at, session_id) VALUES (?, ?, ?, ?, ?, ?)').run(userId, `https://push.test/${userId}/${i}/${Math.random()}`, 'p', 'a', NOW0, `s${userId}-${i}`);
	}
}
/** a stub of SvelteKit's cookies: what is set is kept, so a test can read it */
function jar(init: Record<string, string> = {}) {
	const c: Record<string, string> = { ...init };
	return { jar: c, get: (k: string) => c[k], set: (k: string, v: string) => void (c[k] = v), delete: (k: string) => void delete c[k] } as any;
}
const reasonOk = 'Rules check: the player asked on support';

const owner = user('the_owner', 'owner@rules.test', { verified: 1 });
const flagged = user('flag_admin', 'flag@rules.test', { verified: 1, admin: 1 });
const ada = person('ada_obi', 'adaobi@gmail.example');
const tunde = person('tunde_g', 'tunde@rules.test');

// ---------------------------------------------------------------- the common checks

await ok('a reason is 5 to 200 characters, control characters out, spaces folded', () => {
	assert.deepEqual(A.cleanReason('  hello   there '), { reason: 'hello there' });
	assert.match(err(A.cleanReason('abcd')), /at least 5/);
	assert.match(err(A.cleanReason('')), /at least 5/);
	assert.match(err(A.cleanReason(undefined)), /at least 5/);
	assert.match(err(A.cleanReason('x'.repeat(201))), /too long/);
	assert.equal('reason' in A.cleanReason('x'.repeat(200)), true);
	assert.deepEqual(A.cleanReason(`a${String.fromCharCode(0)}b${String.fromCharCode(0x202e)}c  d\nlong`), { reason: 'a b c d long' });
});
await ok('an admin is the flag or a verified address on ADMIN_EMAILS; nobody else', () => {
	assert.equal(A.isAdminAccount(owner), true, 'listed and verified');
	assert.equal(A.isAdminAccount(flagged), true, 'the flag');
	assert.equal(A.isAdminAccount(ada.userId), false);
	const unverifiedOwner = user('fake_owner', 'Owner@Rules.Test'.toLowerCase() + '.x', { verified: 1 });
	assert.equal(A.isAdminAccount(unverifiedOwner), false, 'a lookalike address');
});

// ---------------------------------------------------------------- fix cash

await ok('a signed amount: the sign is required, commas and the real minus sign are fine, kobo is not', () => {
	assert.deepEqual(A.parseSigned('+5000', 'NGN'), { minor: N(5000) });
	assert.deepEqual(A.parseSigned('-5,000', 'NGN'), { minor: -N(5000) });
	assert.deepEqual(A.parseSigned(`${MINUS}300`, 'NGN'), { minor: -N(300) });
	assert.deepEqual(A.parseSigned('+ 12 500', 'NGN'), { minor: N(12_500) });
	assert.deepEqual(A.parseSigned('+25.5', 'GBP'), { minor: 2550 });
	assert.deepEqual(A.parseSigned('-0.07', 'GBP'), { minor: -7 });
	assert.match(err(A.parseSigned('5000', 'NGN')), /with a sign/);
	assert.match(err(A.parseSigned('', 'NGN')), /with a sign/);
	assert.match(err(A.parseSigned('+5e3', 'NGN')), /with a sign/);
	assert.match(err(A.parseSigned('+1.234', 'GBP')), /with a sign/);
	assert.match(err(A.parseSigned('+1234567890', 'NGN')), /with a sign/, 'ten digits is refused before it is a number');
	assert.match(err(A.parseSigned('+10.50', 'NGN')), /whole number/);
	assert.match(err(A.parseSigned('+0', 'NGN')), /zero/);
	assert.match(err(A.parseSigned('-0.00', 'GBP')), /zero/);
});

await ok('fix cash: within the limit it moves the cash, scores it, logs it and tells the player, in their feed', () => {
	patchState(tunde.userId, (s) => (s.cash = N(100_000)));
	const sendBefore = sendable(rowToState(one('SELECT * FROM players WHERE user_id = ?', tunde.userId) as any), Date.now());
	const before = cashOf(tunde.userId);
	const r = good(A.fixCash(owner, tunde.userId, '+5000', 'NGN', 'Refund for the stuck shift, ticket 41', true));
	assert.match(r, /Adjusted by Japa support: Refund for the stuck shift, ticket 41/);
	const s = stateOf(tunde.userId);
	assert.ok(Math.abs(s.cash - (before + N(5000))) <= N(5), `cash ${s.cash} vs ${before + N(5000)} (a tick may add a little)`);
	const line = one("SELECT kind, text FROM feed WHERE player_id = ? AND text LIKE 'Adjusted by Japa support:%'", tunde.playerId);
	assert.equal(line.text, 'Adjusted by Japa support: Refund for the stuck shift, ticket 41');
	assert.equal(line.kind, 'money');
	const log = logRows('cash-fix', tunde.userId);
	assert.equal(log.length, 1);
	assert.equal(log[0].admin_user_id, owner);
	assert.equal(log[0].case_ref, `cash:+${N(5000)}`);
	assert.match(log[0].note, /^cash ₦[\d,]+ -> ₦[\d,]+ \(\+₦5,000\): Refund for the stuck shift, ticket 41$/);
	assert.equal(s.score, computeScore(s, Date.now()), 'the score follows the cash');
	// money given to a player spends but is not theirs to send on (moneyRules.ts)
	const sendAfter = sendable(rowToState(one('SELECT * FROM players WHERE user_id = ?', tunde.userId) as any), Date.now());
	assert.ok(sendAfter <= sendBefore + N(5), `sendable ${sendAfter} did not grow by the fix (${sendBefore})`);
});
await ok('fix cash: taking money works, and cash never goes below zero (nothing is logged for a refusal)', () => {
	patchState(tunde.userId, (s) => (s.cash = N(3000)));
	const logs0 = logRows('cash-fix', tunde.userId).length;
	assert.match(err(A.fixCash(owner, tunde.userId, '-3500', 'NGN', reasonOk, true)), /never goes below zero/);
	assert.ok(cashOf(tunde.userId) >= N(3000) - N(5), 'unchanged');
	assert.equal(logRows('cash-fix', tunde.userId).length, logs0);
	const r = good(A.fixCash(owner, tunde.userId, '-1000', 'NGN', 'Double charge on the market stall, ticket 42', true));
	assert.match(r, /-> ₦[\d,]+\./);
	assert.match(one("SELECT note FROM mod_actions WHERE action = 'cash-fix' ORDER BY id DESC").note, /\(-₦1,000\)/);
	// exactly all of it is fine: zero is not below zero
	patchState(tunde.userId, (s) => (s.cash = N(1000)));
	good(A.fixCash(owner, tunde.userId, '-1000', 'NGN', reasonOk, true));
	assert.ok(cashOf(tunde.userId) <= N(5) && cashOf(tunde.userId) >= 0, `cash is ${cashOf(tunde.userId)}`);
});
await ok('fix cash: one action at most 500,000 naira, 2,000,000 a day per player (plus and minus together), then it opens again', () => {
	const t = person('limit_ln').userId;
	patchState(t, (s) => (s.cash = N(1_000_000)));
	assert.match(err(A.fixCash(owner, t, '+500001', 'NGN', reasonOk, true)), /at most ₦500,000/);
	assert.match(err(A.fixCash(owner, t, `${MINUS}900000`, 'NGN', reasonOk, true)), /at most ₦500,000/);
	assert.equal(logRows('cash-fix', t).length, 0);
	good(A.fixCash(owner, t, '+500000', 'NGN', 'First of four, ticket 50', true));
	good(A.fixCash(owner, t, '-500000', 'NGN', 'Second of four, ticket 50', true));
	good(A.fixCash(owner, t, '+500000', 'NGN', 'Third of four, ticket 50', true));
	good(A.fixCash(owner, t, '+499999', 'NGN', 'Fourth of four, ticket 50', true));
	assert.equal(A.cashUsedNaira(t, Date.now()), N(1_999_999));
	assert.match(err(A.fixCash(owner, t, '+2', 'NGN', reasonOk, true)), /Limit for this player: ₦2,000,000.*at most ₦1 more/);
	good(A.fixCash(owner, t, '+1', 'NGN', 'The last naira of the day, ticket 50', true));
	assert.match(err(A.fixCash(owner, t, '-1', 'NGN', reasonOk, true)), /Limit for this player/);
	// another player is not affected
	good(A.fixCash(owner, tunde.userId, '+10', 'NGN', 'A different player, ticket 51', true));
	// 24 hours later the window has moved: the old rows no longer count
	sqlite.prepare("UPDATE mod_actions SET at = at - ? WHERE action = 'cash-fix' AND target_user_id = ?").run(DAY + 1000, t);
	assert.equal(A.cashUsedNaira(t, Date.now()), 0);
	good(A.fixCash(owner, t, '-500000', 'NGN', 'A new day, ticket 52', true));
});
await ok('fix cash in pounds: the 500,000 naira cap is read in their currency; the currency shown must still be theirs', () => {
	const g = person('gbp_guy').userId;
	patchState(g, (s) => {
		s.currency = 'GBP';
		s.cash = 100_000;
	});
	const capMinor = Math.floor(N(500_000) / fxRate('GBP', Date.now()));
	const under = Math.floor((capMinor * 0.99) / 100);
	const over = Math.ceil((capMinor * 1.01) / 100);
	assert.match(err(A.fixCash(owner, g, `+${over}`, 'GBP', reasonOk, true)), /at most ₦500,000/);
	assert.match(err(A.fixCash(owner, g, `+${under}`, 'NGN', reasonOk, true)), /money is in GBP now/);
	const r = good(A.fixCash(owner, g, `+${under}`, 'GBP', 'Pounds refund, ticket 60', true));
	assert.match(r, /£/);
	assert.match(logRows('cash-fix', g)[0].note, /about ₦/);
	assert.match(logRows('cash-fix', g)[0].case_ref!, /^cash:\+\d+$/);
	assert.ok(Math.abs(Number(logRows('cash-fix', g)[0].case_ref!.slice(6)) - toNaira(under * 100, 'GBP', Date.now())) < N(2000), 'the log keeps the naira equivalent');
});
await ok('fix cash: a confirm and a reason are required, an admin cannot fix their own, an account with no save has nothing to fix', () => {
	const t = tunde.userId;
	const before = count('SELECT count(*) FROM mod_actions');
	assert.match(err(A.fixCash(owner, t, '+10', 'NGN', reasonOk, false)), /Confirm first/);
	assert.match(err(A.fixCash(owner, t, '+10', 'NGN', 'no', true)), /at least 5/);
	assert.match(err(A.fixCash(owner, t, '+10', 'NGN', '', true)), /at least 5/);
	assert.match(err(A.fixCash(owner, t, '10', 'NGN', reasonOk, true)), /with a sign/);
	assert.match(err(A.fixCash(owner, 99999, '+10', 'NGN', reasonOk, true)), /No such player/);
	assert.match(err(A.fixCash(flagged, flagged, '+10', 'NGN', reasonOk, true)), /Not on your own/);
	assert.match(err(A.fixCash(owner, flagged, '+10', 'NGN', reasonOk, true)), /admin account/, 'an admin account is not fixed here, whatever it holds');
	const flaggedPlayer = person('flag_player', 'flagplayer@rules.test', { admin: 1 });
	assert.match(err(A.fixCash(owner, flaggedPlayer.userId, '+10', 'NGN', reasonOk, true)), /admin account/);
	assert.match(err(A.fixCash(owner, user('no_save_acct', 'nosave@rules.test'), '+10', 'NGN', reasonOk, true)), /no game save/);
	assert.equal(count('SELECT count(*) FROM mod_actions'), before, 'a refusal writes nothing');
});

await ok('fix cash: taking support money back releases the gift lock it raised; a claw-back of earned money unlocks nothing', () => {
	const t = person('lock_back').userId;
	patchState(t, (s) => (s.cash = N(1_000_000)));
	const lockOf = () => stateOf(t).giftLock as number;
	const sendOf = () => sendable(rowToState(one('SELECT * FROM players WHERE user_id = ?', t) as any), Date.now());
	const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= N(5), `${what}: ${a} vs ${b}`);
	const lock0 = lockOf();
	const send0 = sendOf();
	good(A.fixCash(owner, t, '+500000', 'NGN', 'Credit for a lost shift, ticket 70', true));
	near(lockOf(), lock0 + N(500_000), 'a credit joins the lock');
	assert.ok(sendOf() <= send0 + N(5), 'and cannot be sent on');
	assert.equal(A.supportCreditNaira(t), N(500_000));
	good(A.fixCash(owner, t, '-500000', 'NGN', 'The credit was a mistake, ticket 70', true));
	near(lockOf(), lock0, 'taking the credit back releases its lock');
	near(sendOf(), send0, 'the player can send what they could before');
	assert.equal(A.supportCreditNaira(t), 0);
	// no credit outstanding: taking money (an exploit's gains) does not unlock anything
	patchState(t, (s) => (s.giftLock = N(300_000)));
	good(A.fixCash(owner, t, '-100000', 'NGN', 'Clawing back exploited money, ticket 71', true));
	assert.ok(lockOf() >= N(300_000) - N(100_000) - N(5) && lockOf() <= N(300_000) + N(5), `the lock was not released by a claw-back with no credit: ${lockOf()}`);
	assert.ok(lockOf() >= N(300_000) - N(5), `still locked: ${lockOf()}`);
	// part of a credit back releases only that part
	const u = person('lock_part').userId;
	patchState(u, (s) => (s.cash = N(1_000_000)));
	const l0 = stateOf(u).giftLock as number;
	good(A.fixCash(owner, u, '+400000', 'NGN', 'Credit for a lost shift, ticket 72', true));
	good(A.fixCash(owner, u, '-150000', 'NGN', 'Part of it was double, ticket 72', true));
	near(stateOf(u).giftLock, l0 + N(250_000), 'the other 250,000 is still support credit, still locked');
	assert.equal(A.supportCreditNaira(u), N(250_000));
});

// ---------------------------------------------------------------- ban, unban, log out

await ok('ban: a confirm and a reason, every session and push alert ends, and the log says before and after', () => {
	sessions(ada.userId, 3);
	assert.equal(sessionsOf(ada.userId), 3);
	assert.match(err(A.banPlayer(owner, ada.userId, 'Fraud: three chargebacks', false)), /Confirm first/);
	assert.match(err(A.banPlayer(owner, ada.userId, 'bad', true)), /at least 5/);
	assert.equal(isBanned(ada.userId), false);
	const r = good(A.banPlayer(owner, ada.userId, 'Fraud: three chargebacks', true));
	assert.match(r, /3 sessions ended/);
	assert.match(r, new RegExp(SUPPORT_EMAIL.replace('.', '\\.')));
	assert.equal(isBanned(ada.userId), true);
	assert.equal(sessionsOf(ada.userId), 0);
	assert.equal(count('SELECT count(*) FROM push_subs WHERE user_id = ?', ada.userId), 0);
	const b = gameBanOf(ada.userId)!;
	assert.equal(b.reason, 'Fraud: three chargebacks');
	assert.equal(b.byUserId, owner);
	assert.equal(b.handle, 'ada_obi');
	const log = logRows('game-ban', ada.userId);
	assert.equal(log.length, 1);
	assert.match(log[0].note, /^not banned -> banned; 3 sessions and 3 push alerts ended: Fraud: three chargebacks$/);
	assert.match(err(A.banPlayer(owner, ada.userId, 'Fraud: three chargebacks', true)), /already banned/);
	assert.equal(logRows('game-ban', ada.userId).length, 1);
});
await ok('a banned account gets no session by any way in: createSession sends it to /banned with its reason, userFromCookies ignores a survivor', () => {
	const c = jar();
	let thrown: any = null;
	try {
		createSession(ada.userId, c);
	} catch (e) {
		thrown = e;
	}
	assert.ok(isRedirect(thrown), 'a redirect is thrown');
	assert.equal(thrown.status, 303);
	assert.equal(thrown.location, '/banned');
	assert.equal(sessionsOf(ada.userId), 0, 'no session row was made');
	assert.equal(c.jar.japa_sid, undefined, 'no session cookie');
	const shown = parseBanCookie(c.jar[BAN_COOKIE]);
	assert.deepEqual({ handle: shown?.handle, reason: shown?.reason }, { handle: 'ada_obi', reason: 'Fraud: three chargebacks' });
	// a session row that somehow survives is not a login
	sqlite.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run('survivor', ada.userId, NOW0 + DAY);
	assert.equal(userFromCookies(jar({ japa_sid: 'survivor' })), null);
	assert.equal(sessionIdOf(jar({ japa_sid: 'survivor' })), 'survivor');
	sqlite.prepare('DELETE FROM sessions WHERE id = ?').run('survivor');
	// someone who is not banned still logs in
	const ok2 = jar();
	const sid = createSession(tunde.userId, ok2);
	assert.equal(userFromCookies(jar({ japa_sid: sid }))?.handle, 'tunde_g');
	// the cookie is read defensively
	assert.equal(parseBanCookie(undefined), null);
	assert.equal(parseBanCookie('not json'), null);
	assert.equal(parseBanCookie('{"r":""}'), null);
	assert.equal(parseBanCookie('{"r":5}'), null);
	assert.equal(parseBanCookie('{"r":"why","h":7,"a":"x"}')?.handle, '');
});
await ok('unban: a reason and a confirm, the log keeps before and after, and the account gets in again', () => {
	assert.match(err(A.unbanPlayer(owner, ada.userId, 'Mistake, the chargebacks were refunded', false)), /Confirm first/);
	assert.match(err(A.unbanPlayer(owner, ada.userId, '', true)), /at least 5/);
	assert.match(err(A.unbanPlayer(owner, tunde.userId, 'Not banned at all', true)), /not banned/);
	good(A.unbanPlayer(owner, ada.userId, 'Mistake, the chargebacks were refunded', true));
	assert.equal(isBanned(ada.userId), false);
	const log = logRows('game-unban', ada.userId);
	assert.equal(log.length, 1);
	assert.match(log[0].note, /^banned \(was: Fraud: three chargebacks\) -> not banned: Mistake, the chargebacks were refunded$/);
	const sid = createSession(ada.userId, jar());
	assert.ok(sid.length > 20);
	assert.equal(sessionsOf(ada.userId), 1);
});
await ok('a new account on the inbox of a banned one is banned too (the same address, a +tag, dots); an unbanned or unknown inbox is not', () => {
	const evader = person('evader_one', 'evader.one@gmail.example');
	good(A.banPlayer(owner, evader.userId, 'Chargeback fraud, three cards', true));
	const born = (typed: string, handle: string) => {
		// what routes/signup does inside its transaction: EMAIL-ENUM gives a taken inbox a placeholder address and a claim
		const own = inboxOwner(typed);
		const id = user(handle, `${handle}@claim`, { verified: 0 });
		if (own) setEmailClaim(id, typed);
		return { id, banned: own ? inheritBan(id, own.email, NOW0) : false };
	};
	for (const [typed, h] of [['evader.one@gmail.example', 'again_same'], ['Evader.One+again@gmail.example', 'again_tag'], ['evaderone@googlemail.example', 'again_dots']] as const) {
		const b = born(typed, h);
		assert.equal(b.banned, true, `${typed} is the banned inbox`);
		assert.equal(isBanned(b.id), true);
		assert.equal(gameBanOf(b.id)!.reason, INHERITED_REASON);
		assert.equal(gameBanOf(b.id)!.byUserId, 0, 'by the system');
		assert.equal(logRows('game-ban', b.id).length, 1);
		assert.match(logRows('game-ban', b.id)[0].note, /banned at signup: This email address belongs to a banned account\.$/);
		let thrown: any = null;
		try {
			createSession(b.id, jar());
		} catch (e) {
			thrown = e;
		}
		assert.equal(isRedirect(thrown) && thrown.location, '/banned', 'createSession sends it to the ban page');
		assert.equal(sessionsOf(b.id), 0);
	}
	// an inbox that is not banned (a taken one, or a free one) is not
	assert.equal(born('tunde@rules.test', 'copycat_two').banned, false);
	assert.equal(born('nobody.at.all@rules.test', 'free_inbox').banned, false);
	// the original is unbanned: its clones stay banned until someone looks at them, and a later signup on the inbox is not banned
	good(A.unbanPlayer(owner, evader.userId, 'It was a mix-up with another person', true));
	assert.equal(born('evader.one@gmail.example', 'after_unban').banned, false);
	assert.match(A.playerView(one("SELECT id FROM users WHERE handle = 'again_same'").id)!.actions[0].label, /Banned from the game/);
	assert.equal(A.playerView(one("SELECT id FROM users WHERE handle = 'again_same'").id)!.banned?.by, null, 'by nobody in particular');
});
await ok('admins cannot be banned, logged out or erased here; the owner is protected twice (the flag and the list)', () => {
	for (const a of [owner, flagged]) {
		assert.match(err(A.banPlayer(owner, a, 'Trying it on an admin', true)), /admin account/);
		assert.match(err(A.logoutEverywhere(owner, a, 'Trying it on an admin', true)), /admin account/);
		assert.match(err((A.eraseAccount as any)(owner, a, one('SELECT handle FROM users WHERE id = ?', a).handle, 'Trying it on an admin', true)), /admin account/);
		assert.equal(isBanned(a), false);
		assert.equal(count('SELECT count(*) FROM users WHERE id = ?', a), 1);
	}
});
await ok('log out everywhere: every session and push alert ends, it is logged, and a player with none is told so', () => {
	sessions(tunde.userId, 2);
	const before = sessionsOf(tunde.userId);
	assert.ok(before >= 3, 'the earlier login and two more');
	assert.match(err(A.logoutEverywhere(owner, tunde.userId, reasonOk, false)), /Confirm first/);
	const r = good(A.logoutEverywhere(owner, tunde.userId, 'Lost phone, asked by email', true));
	assert.match(r, new RegExp(`${before} sessions ended`));
	assert.equal(sessionsOf(tunde.userId), 0);
	assert.equal(count('SELECT count(*) FROM push_subs WHERE user_id = ?', tunde.userId), 0);
	assert.match(logRows('logout-all', tunde.userId)[0].note, new RegExp(`^${before} sessions -> 0; 2 push alerts ended: Lost phone, asked by email$`));
	assert.match(good(A.logoutEverywhere(owner, tunde.userId, 'Once more to be sure', true)), /0 sessions ended/);
});

// ---------------------------------------------------------------- password reset

await ok('send password reset: the same link and mail as Forgot password, no secret in the log, the per-account cap is shared', async () => {
	const p = person('reset_me', 'reset.me@rules.test');
	assert.match(err(await A.sendReset(owner, p.userId, reasonOk, false, 'https://rules.test')), /Confirm first/);
	assert.match(err(await A.sendReset(owner, p.userId, 'x', true, 'https://rules.test')), /at least 5/);
	assert.equal(count('SELECT count(*) FROM password_resets WHERE user_id = ?', p.userId), 0);
	const r = good(await A.sendReset(owner, p.userId, 'Locked out, wrote to support', true, 'https://rules.test'));
	assert.match(r, /reset\.me@rules\.test/);
	const link = devResetLink('reset_me')!;
	assert.match(link, /^https:\/\/rules\.test\/reset\?token=[A-Za-z0-9_-]{43}$/);
	assert.equal(count('SELECT count(*) FROM password_resets WHERE user_id = ?', p.userId), 1);
	const log = logRows('player-reset', p.userId);
	assert.equal(log.length, 1);
	assert.match(log[0].note, /^link mailed to the account's address \(30 minutes, works once\): Locked out, wrote to support$/);
	assert.ok(!log[0].note.includes(link.split('=')[1]) && !(log[0].case_ref ?? '').includes('token'), 'no token in the log');
	// the player's own two asks plus the admin's: the third hour slot is the last, so a fourth is held
	assert.equal(requestReset('reset_me', 'https://rules.test'), 'sent', 'the player\'s own ask is the second of the hour');
	assert.equal(requestReset('reset_me', 'https://rules.test'), 'sent', 'and the third');
	assert.equal(requestReset('reset_me', 'https://rules.test'), 'held', 'the admin\'s link used one of the three an hour: the fourth is held');
});
await ok('send password reset: held at the cap, no address to mail, an admin account may still be sent one', async () => {
	const p = person('reset_cap', 'reset.cap@rules.test');
	good(await A.sendReset(owner, p.userId, 'First link of the hour', true, 'https://rules.test'));
	good(await A.sendReset(owner, p.userId, 'Second link of the hour', true, 'https://rules.test'));
	good(await A.sendReset(owner, p.userId, 'Third link of the hour', true, 'https://rules.test'));
	assert.match(err(await A.sendReset(owner, p.userId, 'Fourth link of the hour', true, 'https://rules.test')), /3 an hour, 6 a day/);
	assert.match(logRows('player-reset', p.userId).at(-1)!.note, /^not sent: this account's links for the hour or day are used up/);
	const claim = user('claim_acct', 'abc123abc123@claim', { verified: 0 });
	assert.match(err(await A.sendReset(owner, claim, 'A placeholder address', true, 'https://rules.test')), /no address we can mail/);
	assert.match(good(await A.sendReset(owner, flagged, 'Owner lost their password', true, 'https://rules.test')), /Reset link sent/);
});

// ---------------------------------------------------------------- search

await ok('search: handle and email prefixes, any case, normalised email, newest first, 20 results, minimum 2, no wildcards', () => {
	const names: number[] = [];
	for (let i = 0; i < 25; i++) names.push(user(`bulk_${String(i).padStart(2, '0')}`, `bulk${i}@rules.test`, { created: NOW0 - 10 * DAY + i * 1000 }));
	user('Tun_Tun', 'tuntun@rules.test', { created: NOW0 - 20 * DAY });
	const h = (q: string) => A.searchPlayers(q).map((r) => r.handle);
	assert.deepEqual(h('tund'), ['tunde_g']);
	assert.deepEqual(h('TUND'), ['tunde_g'], 'any case');
	assert.deepEqual(h('@Tunde'), ['tunde_g'], 'a leading @');
	assert.deepEqual(h('tun'), ['tunde_g', 'Tun_Tun'], 'newest account first');
	assert.deepEqual(h('x'), [], 'one character is too short');
	assert.deepEqual(h(''), []);
	assert.deepEqual(h('nobody_at_all'), []);
	assert.equal(h('bulk').length, 20, 'twenty at most');
	assert.equal(h('bulk')[0], 'bulk_24', 'the newest of the 25 first');
	assert.deepEqual(h('tu_de'), [], 'an underscore is a letter, not a wildcard');
	assert.deepEqual(h('tu%'), [], 'a percent sign is a letter, not a wildcard');
	assert.deepEqual(h('reset.m'), ['reset_me'], 'an email prefix');
	assert.deepEqual(h('RESET.ME@RULES.TEST'), ['reset_me'], 'a whole address, any case');
	assert.deepEqual(h('Ada.Obi+japa2@GoogleMail.example'), ['ada_obi'], 'the same inbox written with dots, a +tag and googlemail');
	assert.deepEqual(h('adaobi@gm'), ['ada_obi'], 'a normalised prefix');
	const hit = A.searchPlayers('ada_obi')[0];
	assert.equal(hit.email, 'adaobi@gmail.example');
	assert.equal(hit.verified, true);
	assert.equal(hit.banned, false);
	assert.equal(hit.city, 'Lagos');
	// the address a placeholder account typed at signup
	user('claimant', 'ffffeeeeaaaa@claim', { verified: 0 });
	sqlite.prepare("UPDATE users SET email_claim = 'someone@rules.test' WHERE handle = 'claimant'").run();
	assert.deepEqual(h('someone@rules.test'), ['claimant']);
	assert.deepEqual(h('someone'), [], 'a claim is found by its whole address only');
	// a banned flag shows in the results
	const b = person('banned_one');
	good(A.banPlayer(owner, b.userId, 'Spam accounts in bulk', true));
	assert.equal(A.searchPlayers('banned_one')[0].banned, true);
	good(A.unbanPlayer(owner, b.userId, 'Back after review', true));
	assert.equal(A.searchPlayers('banned_one')[0].banned, false);
});

// ---------------------------------------------------------------- the page and its log

await ok('opening a player is logged once per admin and player in 30 s, with no handle in it; the view has the facts', () => {
	const t0 = Date.now();
	const before = logRows('player-view', ada.userId).length;
	assert.equal(A.logView(owner, ada.userId, t0), true);
	assert.equal(A.logView(owner, ada.userId, t0 + 5_000), false, 'a reload after an action');
	assert.equal(A.logView(flagged, ada.userId, t0 + 5_000), true, 'another admin is another look');
	assert.equal(A.logView(owner, tunde.userId, t0 + 5_000), true, 'another player is another look');
	assert.equal(A.logView(owner, ada.userId, t0 + 31_000), true, 'after 30 s');
	const log = logRows('player-view', ada.userId);
	assert.equal(log.length - before, 3);
	assert.equal(log.at(-1)!.admin_user_id, owner);
	assert.equal(log.at(-1)!.at, t0 + 31_000);
	assert.equal(log.at(-1)!.note, null, 'no handle, no words');
	assert.equal(log.at(-1)!.case_ref, null);
	const v = A.playerView(ada.userId)!;
	assert.equal(v.handle, 'ada_obi');
	assert.equal(v.email, 'adaobi@gmail.example');
	assert.equal(v.verified, true);
	assert.equal(v.signIn, 'Password');
	assert.equal(v.isAdmin, false);
	assert.equal(v.banned, null);
	assert.equal(v.player?.city, 'Lagos');
	assert.match(v.player!.cash, /^₦[\d,]+$/);
	assert.match(v.player!.netWorth, /^₦[\d,]+$/);
	assert.deepEqual(v.player!.stamps, ['Lagos']);
	assert.equal(v.player!.shift, 'none');
	assert.ok(v.player!.job.length > 0 && v.player!.housing.length > 0 && v.player!.where.length > 0);
	assert.equal(v.age.length > 0, true);
	assert.equal(v.cash?.symbol, '₦');
	assert.equal(v.views.length, 3, 'three looks at this player: two by the owner, one by the other admin');
	assert.equal(v.actions.some((a) => a.action === 'game-ban' && a.admin === 'the_owner'), true);
	assert.equal(v.actions.some((a) => a.action === 'player-view'), false, 'looks are listed apart from actions');
	assert.equal(A.playerView(424242), null);
	// google-only and both
	const g = user('google_only', 'g.only@rules.test', { hash: '', sub: 'sub-1' });
	assert.equal(A.playerView(g)!.signIn, 'Google only');
	assert.equal(A.playerView(g)!.player, null);
	const gb = user('google_both', 'g.both@rules.test', { sub: 'sub-2' });
	assert.equal(A.playerView(gb)!.signIn, 'Password and Google');
});
await ok('the page counts chat bans and mutes and the reports against the player', () => {
	const p = person('reported_one');
	const q = person('reporter_one');
	sqlite.prepare("INSERT INTO chat_bans (user_id, scope, until, reason, by_user_id, at) VALUES (?, 'chat', ?, 'spam', ?, ?)").run(p.userId, Date.now() + DAY, owner, Date.now());
	sqlite.prepare("INSERT INTO chat_bans (user_id, scope, until, reason, by_user_id, at) VALUES (?, 'voice', NULL, 'abuse', ?, ?)").run(p.userId, owner, Date.now());
	sqlite.prepare("INSERT INTO chat_bans (user_id, scope, until, reason, by_user_id, at, lifted_at) VALUES (?, 'place', NULL, 'spam', ?, ?, ?)").run(p.userId, owner, Date.now() - DAY, Date.now());
	sqlite.prepare("INSERT INTO chat_reports (reporter_id, target_id, reason, at) VALUES (?, ?, 'scam', ?)").run(q.playerId, p.playerId, Date.now());
	sqlite.prepare("INSERT INTO chat_reports (reporter_id, target_id, reason, at, resolved_at) VALUES (?, ?, 'spam', ?, ?)").run(tunde.playerId, p.playerId, Date.now() - 5, Date.now());
	sqlite.prepare("INSERT INTO reports (reporter_id, target_id, outcome, at) VALUES (?, ?, 'false', ?)").run(q.playerId, p.playerId, Date.now());
	sqlite.prepare('INSERT INTO chat_mutes (player_id, muted_id, at) VALUES (?, ?, ?)').run(q.playerId, p.playerId, Date.now());
	const v = A.playerView(p.userId)!;
	assert.deepEqual(v.chatBans.map((b) => [b.scope, b.until === null, b.by]).sort(), [['chat', false, 'the_owner'], ['voice', true, 'the_owner']], 'the lifted one is not running');
	assert.deepEqual({ chat: v.reports.chat, open: v.reports.chatOpen, imm: v.reports.immigration }, { chat: 2, open: 1, imm: 1 });
	assert.deepEqual(v.reports.recent.map((r) => r.reason), ['spam', 'scam']);
	assert.equal(v.mutedBy, 1);
	assert.equal(v.reports.place === null || v.reports.place === 0, true);
});

// ---------------------------------------------------------------- erase

/** every (table, column) that holds an id of a user or a player, found in the live schema */
function idColumns(): { table: string; column: string }[] {
	const out: { table: string; column: string }[] = [];
	const tables = rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((r) => r.name as string);
	for (const t of tables)
		for (const c of rows(`PRAGMA table_info("${t}")`)) {
			const col = c.name as string;
			if (/(^|_)(user|player)_id$|^(reporter|target|voter|candidate|owner|host|blocked|muted|from|to|a|b)_id$|^(started_by|last_from)$|_by$|^by_user_id$/.test(col)) out.push({ table: t, column: col });
		}
	return out;
}
/** columns that hold an id and are NOT erased with an account, on purpose */
const KEPT: Record<string, string> = {
	'mod_actions.admin_user_id': 'an admin who acted (an account that is erased is never an admin)',
	'mod_actions.target_user_id': 'the log entry is the one thing kept (every older row about the account is removed)',
	'chat_bans.by_user_id': 'an admin',
	'game_bans.by_user_id': 'an admin',
	'place_rooms.changed_by': 'an admin',
	'app_flags.by_user_id': 'an admin',
	'blocked_words.added_by': 'an admin',
	'chat_reports.resolved_by': 'an admin',
	'dm_threads.a_id': 'the thread stays for the other person: an opaque player id, last line reads deleted',
	'dm_threads.b_id': 'the same',
	'dm_threads.started_by': 'the same',
	'dm_threads.last_from': 'the same',
	'hidden_messages.hidden_by': 'an admin',
	'squads.owner_id': 'handed to the longest-serving member (or the squad is deleted)',
	'gov_votes.candidate_id': 'a candidacy row id, not a player id: the votes for the erased player\'s candidacy are deleted with it'
};

await ok('guard: every table with a user or player id column is erased or named in the kept list', () => {
	const known = new Set([...A.ERASED_USER_COLUMNS, ...A.ERASED_PLAYER_COLUMNS].map(([t, c]) => `${t}.${c}`));
	const unknown = idColumns().filter((c) => !known.has(`${c.table}.${c.column}`) && !Object.hasOwn(KEPT, `${c.table}.${c.column}`));
	assert.deepEqual(unknown, [], `a table gained an id column that eraseAccount does not know: ${JSON.stringify(unknown)}. Erase it in adminPlayers.ts (and list it in ERASED_*), or say why it stays in KEPT.`);
	// and every listed column is real
	for (const [t, c] of [...A.ERASED_USER_COLUMNS, ...A.ERASED_PLAYER_COLUMNS]) assert.ok(rows(`PRAGMA table_info("${t}")`).some((x) => x.name === c), `${t}.${c} exists`);
});

const insert = (table: string, o: Record<string, unknown>) => sqlite.prepare(`INSERT INTO ${table} (${Object.keys(o).join(', ')}) VALUES (${Object.keys(o).map(() => '?').join(', ')})`).run(...Object.values(o)).lastInsertRowid;

await ok('erase: a confirm, the handle typed, a reason, and not an admin; a refusal changes nothing', () => {
	const x = person('erase_try', 'erase.try@rules.test');
	const users = count('SELECT count(*) FROM users');
	const logs = count('SELECT count(*) FROM mod_actions');
	assert.match(err(A.eraseAccount(owner, x.userId, 'erase_try', reasonOk, false)), /Confirm first/);
	assert.match(err(A.eraseAccount(owner, x.userId, 'erase_tr', reasonOk, true)), /handle exactly/);
	assert.match(err(A.eraseAccount(owner, x.userId, '', reasonOk, true)), /handle exactly/);
	assert.match(err(A.eraseAccount(owner, x.userId, 'erase_try', 'no', true)), /at least 5/);
	assert.match(err(A.eraseAccount(owner, 987654, 'whoever', reasonOk, true)), /No such player/);
	assert.match(err(A.eraseAccount(flagged, flagged, 'flag_admin', reasonOk, true)), /admin account/);
	assert.equal(count('SELECT count(*) FROM users'), users);
	assert.equal(count('SELECT count(*) FROM mod_actions'), logs, 'nothing written, not even the place-chat erase');
});

await ok('erase: everything keyed to the account is gone, DMs read deleted, only the log entry (a handle hash) stays', () => {
	const E = person('Erase_Me', 'Erase.Me@rules.test');
	const B = person('buddy_bee', 'buddy@rules.test');
	const C = person('carol_c', 'carol@rules.test');
	const now = Date.now();
	const dm = dmChannel(E.playerId, B.playerId);
	// the account
	sessions(E.userId, 2);
	insert('password_resets', { user_id: E.userId, token_hash: 'h'.repeat(64), created_at: now, expires_at: now + 1000 });
	insert('reset_counts', { key: `h:${E.userId}:1`, n: 1, until: now + HOUR });
	insert('google_pending', { id: 'pend1', sub: 'sub-erase', email: 'erase.me@rules.test', name: 'Erase Me', created_at: now });
	for (const t of ['active_days']) insert(t, { user_id: E.userId, day: '2026-10-14', first_at: now, last_at: now });
	insert('progress_events', { user_id: E.userId, life: E.playerId, key: 'job', at: now });
	insert('tallies', { user_id: E.userId, year: 2026, key: 'shifts', n: 3 });
	insert('chat_bans', { user_id: E.userId, scope: 'chat', until: null, reason: 'spam', by_user_id: owner, at: now });
	putBan(E.userId, 'An earlier ban', owner, now);
	insert('hidden_messages', { message_id: 9001, user_id: E.userId, channel: 'naija', body: 'a hidden line with words', kind: 'text', hidden_by: owner, hidden_at: now });
	// the save and what hangs on it
	insert('feed', { player_id: E.playerId, at: now, kind: 'info', text: 'a feed line' });
	const post1 = Number(insert('posts', { player_id: E.playerId, handle: 'Erase_Me', city: 'lagos', body: 'my gist', likes: 1, at: now }));
	const post2 = Number(insert('posts', { player_id: B.playerId, handle: 'buddy_bee', city: 'lagos', body: 'buddy gist', likes: 2, at: now }));
	insert('post_likes', { post_id: post1, player_id: B.playerId });
	insert('post_likes', { post_id: post2, player_id: E.playerId });
	insert('transfers', { from_player_id: E.playerId, to_player_id: B.playerId, amount: 100, currency: 'NGN', received: 98, received_currency: 'NGN', at: now });
	insert('transfers', { from_player_id: B.playerId, to_player_id: E.playerId, amount: 200, currency: 'NGN', received: 196, received_currency: 'NGN', at: now });
	insert('reports', { reporter_id: E.playerId, target_id: B.playerId, outcome: 'false', at: now });
	insert('reports', { reporter_id: B.playerId, target_id: E.playerId, outcome: 'false', at: now });
	insert('relations', { from_id: E.playerId, to_id: B.playerId, kind: 'date', status: 'pending', at: now });
	insert('money_requests', { from_id: B.playerId, to_id: E.playerId, naira: 5000, note: 'please', status: 'open', at: now });
	insert('chat_reports', { reporter_id: B.playerId, target_id: E.playerId, reason: 'spam', at: now });
	insert('chat_reports', { reporter_id: E.playerId, target_id: B.playerId, reason: 'abuse', at: now });
	insert('plots', { city: 'lagos', col: 3, row: 4, player_id: E.playerId, handle: 'Erase_Me', until: now + DAY });
	const cand = Number(insert('gov_candidates', { week: 1, player_id: E.playerId, handle: 'Erase_Me', manifesto: 'vote me', at: now }));
	const candB = Number(insert('gov_candidates', { week: 1, player_id: B.playerId, handle: 'buddy_bee', manifesto: 'vote buddy', at: now }));
	insert('gov_votes', { week: 1, voter_id: B.playerId, candidate_id: cand });
	insert('gov_votes', { week: 1, voter_id: E.playerId, candidate_id: candB });
	insert('gov_votes', { week: 1, voter_id: C.playerId, candidate_id: candB });
	const partyE = Number(insert('parties', { host_id: E.playerId, host_handle: 'Erase_Me', city: 'lagos', place: 'club', pot: 100, sprayed: 100, until: now + DAY, created_at: now }));
	const partyB = Number(insert('parties', { host_id: B.playerId, host_handle: 'buddy_bee', city: 'lagos', place: 'club', pot: 0, sprayed: 0, until: now + DAY, created_at: now }));
	insert('party_guests', { party_id: partyE, player_id: B.playerId });
	insert('party_guests', { party_id: partyB, player_id: E.playerId });
	insert('cabinet', { week: 1, portfolio: 'finance', player_id: E.playerId, handle: 'Erase_Me', at: now });
	insert('properties', { player_id: E.playerId, prop_id: 1, city: 'lagos', area: 'yaba', kind: 'selfcon', use: 'vacant', units: 1, let_units: 0, title: 'deed', value_naira: 100, since: now, updated_at: now });
	insert('radio_requests', { city: 'lagos', handle: 'Erase_Me', song: 'a song', at: now });
	insert('gov_policies', { week: 1, policy: 'x', handle: 'Erase_Me', at: now });
	// squads: one E owns with B in it, one only E is in, one E is a plain member of
	const sq1 = Number(insert('squads', { name: 'Two', code: 'AAAA11', owner_id: E.playerId, created_at: now }));
	insert('squad_members', { squad_id: sq1, player_id: E.playerId, joined_at: now });
	insert('squad_members', { squad_id: sq1, player_id: B.playerId, joined_at: now + 1 });
	insert('squad_members', { squad_id: sq1, player_id: C.playerId, joined_at: now + 2 });
	const sq2 = Number(insert('squads', { name: 'Solo', code: 'BBBB22', owner_id: E.playerId, created_at: now }));
	insert('squad_members', { squad_id: sq2, player_id: E.playerId, joined_at: now });
	const sq3 = Number(insert('squads', { name: 'Others', code: 'CCCC33', owner_id: C.playerId, created_at: now }));
	insert('squad_members', { squad_id: sq3, player_id: C.playerId, joined_at: now });
	insert('squad_members', { squad_id: sq3, player_id: E.playerId, joined_at: now + 1 });
	// chat: a room, the squads, DMs both ways
	const msg = (userId: number, handle: string, channel: string, body: string) => Number(insert('messages', { user_id: userId, handle, channel, body, at: now, kind: 'text' }));
	msg(E.userId, 'Erase_Me', 'naija', 'a room line from E');
	msg(B.userId, 'buddy_bee', 'naija', 'a room line from B');
	msg(E.userId, 'Erase_Me', `squad:${sq1}`, 'a squad line from E');
	msg(E.userId, 'Erase_Me', `squad:${sq2}`, 'a solo squad line');
	msg(B.userId, 'buddy_bee', dm, 'reply from B');
	const eDm = msg(E.userId, 'Erase_Me', dm, 'secret dm from E');
	insert('dm_threads', { channel: dm, a_id: Math.min(E.playerId, B.playerId), b_id: Math.max(E.playerId, B.playerId), started_by: B.playerId, last_id: eDm, last_at: now, last_from: E.playerId, last_body: 'secret dm from E' });
	insert('chat_reads', { player_id: E.playerId, channel: 'naija', last_read_id: 1, state: 'ok', muted: 0, updated_at: now });
	insert('chat_reads', { player_id: E.playerId, channel: dm, last_read_id: 1, state: 'ok', muted: 0, updated_at: now });
	insert('blocks', { player_id: E.playerId, blocked_id: C.playerId, at: now });
	insert('blocks', { player_id: C.playerId, blocked_id: E.playerId, at: now });
	insert('chat_mutes', { player_id: B.playerId, muted_id: E.playerId, at: now });
	// older log rows that name the account, one with an undo that could bring words back
	insert('mod_actions', { admin_user_id: owner, action: 'chat-hide', target_user_id: E.userId, case_ref: 'k1', note: 'hid a line by @Erase_Me in naija', at: now - 1000, undo: '{"k":"hide","mid":9001}' });
	insert('mod_actions', { admin_user_id: owner, action: 'chat-undo', target_user_id: null, case_ref: 'undo 1', note: 'undid #1 (Hid a message, @erase_me): shown', at: now - 900 });
	A.logView(owner, E.userId, now - 800);
	// a partner's save names the handle
	patchState(B.userId, (s) => (s.partner = { handle: 'erase_me', status: 'dating', since: now }));
	// other players' feeds name them (the engine writes the handle as stored), an ad request came from their address, and a log row about
	// somebody else names them next to a cash reference that must stay exactly as it is
	insert('feed', { player_id: B.playerId, at: now, kind: 'info', text: '🚪 @Erase_Me knocked on your door' });
	insert('feed', { player_id: C.playerId, at: now, kind: 'money', text: '@Erase_Me sent you ₦4,900' });
	insert('ad_requests', { business: 'Erase Bakery', email: 'ERASE.ME@rules.test', slot: 'home', message: 'a billboard please', created_at: now });
	insert('ad_requests', { business: 'Other Bakery', email: 'other.baker@rules.test', slot: 'home', message: 'a billboard too', created_at: now });
	insert('mod_actions', { admin_user_id: owner, action: 'cash-fix', target_user_id: B.userId, case_ref: 'cash:+10000', note: 'cash ₦1,000 -> ₦2,000 (+₦100): replaced what @Erase_Me sent in error', at: now - 700 });
	// place chat: a live message by E
	const store = placeStore();
	placeSt(store, "INSERT INTO pc_cases (id, message_id, channel, kind, author_user_id, author_handle, body, sent_at, opened_at) VALUES ('CASE-ERASE-1', ?, 'lagos:club', 'text', ?, 'Erase_Me', 'the reported words', ?, ?)").run(1, E.userId, now, now);
	const pm = Number(placeSt(store, "INSERT INTO pc_messages (channel, user_id, handle, kind, body, norm, at, expires_at, state) VALUES ('lagos:club', ?, 'Erase_Me', 'text', 'place words', 'place words', ?, ?, 0)").run(E.userId, now, now + DAY).lastInsertRowid);
	/** every place the account still shows: an id column holding its user or player id, a text column holding its handle or address */
	const scan = () => {
		const found: string[] = [];
		for (const [t, c] of A.ERASED_USER_COLUMNS) if (count(`SELECT count(*) FROM "${t}" WHERE "${c}" = ?`, E.userId)) found.push(`${t}.${c}=user`);
		for (const [t, c] of A.ERASED_PLAYER_COLUMNS) if (count(`SELECT count(*) FROM "${t}" WHERE "${c}" = ?`, E.playerId)) found.push(`${t}.${c}=player`);
		for (const t of rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map((r) => r.name as string))
			for (const c of rows(`PRAGMA table_info("${t}")`)) {
				if (!/TEXT|CHAR|CLOB|^$/i.test(String(c.type))) continue;
				for (const needle of ['erase_me', 'erase.me@rules.test']) if (count(`SELECT count(*) FROM "${t}" WHERE instr(lower(coalesce("${c.name}", '')), ?) > 0`, needle)) found.push(`${t}.${c.name}~${needle}`);
			}
		return found;
	};
	// the scan finds things before the erase (so an empty answer after it means something)
	assert.ok(scan().length >= 25, `the scan sees the account before the erase: ${scan().length} places`);
	const unreadBefore = unreadCounts(B.playerId);
	assert.ok(unreadBefore.dm >= 1, `B has the DM unread before: ${JSON.stringify(unreadBefore)}`);

	// --- erase it
	const res = A.eraseAccount(owner, E.userId, '@erase_me', 'Data request from Erase_Me at Erase.Me@rules.test, ticket 77', true);
	assert.ok('ok' in res, JSON.stringify(res));
	const hash = createHash('sha256').update('erase_me').digest('hex').slice(0, 32);
	assert.equal((res as any).ref, `sha256:${hash}`);

	// the generic scans: no row of any table keyed to the user id or the player id, no text with the handle or the address
	const leftovers = scan();
	assert.deepEqual(leftovers, [], `still there after the erase: ${leftovers.join(', ')}`);
	assert.equal(count('SELECT count(*) FROM users WHERE id = ?', E.userId), 0);
	assert.equal(count('SELECT count(*) FROM players WHERE user_id = ?', E.userId), 0);
	assert.equal(sessionsOf(E.userId), 0);
	// the rows that are keyed by a string, not an id column
	assert.equal(count("SELECT count(*) FROM reset_counts WHERE key LIKE ? OR key LIKE ?", `h:${E.userId}:%`, `d:${E.userId}:%`), 0);
	assert.equal(count('SELECT count(*) FROM google_pending WHERE id = ?', 'pend1'), 0);

	// DMs: theirs read 'deleted' with no author, the other side's stay, the thread is archived for them, the last line is deleted
	const m = rows('SELECT user_id, handle, body, kind, meta FROM messages WHERE channel = ? ORDER BY id', dm);
	assert.deepEqual(m.map((r) => [r.user_id, r.handle, r.body]), [[B.userId, 'buddy_bee', 'reply from B'], [0, 'deleted', 'deleted']]);
	assert.equal(one('SELECT last_body FROM dm_threads WHERE channel = ?', dm).last_body, 'deleted');
	assert.equal(one('SELECT state FROM chat_reads WHERE player_id = ? AND channel = ?', B.playerId, dm).state, 'archived');
	assert.deepEqual({ dm: unreadCounts(B.playerId).dm, requests: unreadCounts(B.playerId).requests }, { dm: 0, requests: 0 }, 'no ghost badge');
	assert.equal(inbox(B.playerId).chats.some((c) => c.channel === dm), false, 'no inbox row for a thread with nobody');
	// rooms and squads: their lines go, the others stay
	assert.equal(count("SELECT count(*) FROM messages WHERE body LIKE '%from E%' OR body LIKE '%solo squad%'"), 0);
	assert.equal(count("SELECT count(*) FROM messages WHERE body = 'a room line from B'"), 1);
	// squads: handed to the longest-serving member, the solo one is gone with its lines, the one E only belonged to stays
	assert.equal(one('SELECT owner_id FROM squads WHERE id = ?', sq1).owner_id, B.playerId);
	assert.deepEqual(rows('SELECT player_id FROM squad_members WHERE squad_id = ? ORDER BY player_id', sq1).map((r) => r.player_id), [B.playerId, C.playerId].sort((a, b) => a - b));
	assert.equal(count('SELECT count(*) FROM squads WHERE id = ?', sq2), 0);
	assert.equal(count('SELECT count(*) FROM squad_members WHERE squad_id = ?', sq2), 0);
	assert.equal(count('SELECT count(*) FROM squads WHERE id = ?', sq3), 1);
	assert.deepEqual(rows('SELECT player_id FROM squad_members WHERE squad_id = ?', sq3).map((r) => r.player_id), [C.playerId]);
	// money rows the other side owns: the transfer they received stays (the daily cap counts it), anonymised; the party stays, host gone
	assert.deepEqual(rows('SELECT from_player_id, to_player_id FROM transfers').map((r) => [r.from_player_id, r.to_player_id]), [[B.playerId, 0]]);
	assert.deepEqual(one('SELECT host_id, host_handle FROM parties WHERE id = ?', partyE), { host_id: 0, host_handle: 'deleted' });
	assert.equal(count('SELECT count(*) FROM party_guests WHERE party_id = ?', partyE), 1, 'a guest of their party is still a guest');
	// B's likes: the post they liked lost the like; the like on their own post went with the post
	assert.equal(one('SELECT likes FROM posts WHERE id = ?', post2).likes, 1);
	assert.equal(count('SELECT count(*) FROM posts WHERE id = ?', post1), 0);
	assert.equal(count('SELECT count(*) FROM gov_votes WHERE candidate_id = ?', cand), 0, 'votes for their candidacy go');
	assert.equal(count('SELECT count(*) FROM gov_votes WHERE candidate_id = ?', candB), 1, 'C still voted for B; E\'s own vote went');
	// the partner forgot them
	assert.equal(stateOf(B.userId).partner, null);
	assert.ok(rows('SELECT text FROM feed WHERE player_id = ?', B.playerId).some((r) => /partner's account was deleted/.test(r.text)));
	// the others are intact
	for (const x of [B, C]) assert.equal(count('SELECT count(*) FROM players WHERE user_id = ?', x.userId), 1);
	assert.equal(count('SELECT count(*) FROM posts WHERE id = ?', post2), 1);
	// place chat: the words are dropped by the existing erase (the row lives on for 15 minutes only to say it is gone)
	const pcRow = placeSt(store, 'SELECT body, state FROM pc_messages WHERE id = ?').get(pm) as { body: string; state: number };
	assert.equal(pcRow.body, '');
	assert.equal(pcRow.state, 3);
	// the feed lines of others name @deleted; the place-chat case keeps its words (until it closes, §6.5) but not their name; the
	// ad request from their address is gone and somebody else's stays
	assert.equal(one('SELECT text FROM feed WHERE player_id = ? AND text LIKE ?', B.playerId, '%knocked on your door').text, '🚪 @deleted knocked on your door');
	assert.equal(one('SELECT text FROM feed WHERE player_id = ? AND kind = ?', C.playerId, 'money').text, '@deleted sent you ₦4,900');
	assert.equal(count('SELECT count(*) FROM ad_requests'), 1);
	assert.equal(one('SELECT business FROM ad_requests').business, 'Other Bakery');
	const pcCase = placeSt(store, "SELECT author_handle AS h, body FROM pc_cases WHERE id = 'CASE-ERASE-1'").get() as { h: string; body: string };
	assert.deepEqual(pcCase, { h: 'deleted', body: 'the reported words' });
	// the log: every older row about them is gone (no Undo can bring words back), rows about others say @[erased] and keep their
	// references, one erase entry with the hash and no handle, the reason scrubbed
	assert.equal(count("SELECT count(*) FROM mod_actions WHERE case_ref = 'k1'"), 0, 'the hide about them is removed');
	assert.equal(one("SELECT note FROM mod_actions WHERE case_ref = 'undo 1'").note, 'undid #1 (Hid a message, @[erased]): shown');
	assert.deepEqual(one("SELECT case_ref, note FROM mod_actions WHERE case_ref = 'cash:+10000'"), { case_ref: 'cash:+10000', note: 'cash ₦1,000 -> ₦2,000 (+₦100): replaced what @[erased] sent in error' });
	const e = logRows('account-erase');
	assert.equal(e.length, 1);
	assert.equal(e[0].target_user_id, E.userId);
	assert.equal(e[0].admin_user_id, owner);
	assert.equal(e[0].case_ref, `sha256:${hash}`);
	assert.match(e[0].note, /^erased: 2 sessions, 2 push alerts, the save, 3 chat lines, 1 DM shown as deleted, 1 place-chat message, 3 older log rows removed, 1 ad request: Data request from \[erased\] at \[erased\], ticket 77$/);
	// and the whole thing can be run again for nobody: the id is gone
	assert.match(err(A.eraseAccount(owner, E.userId, 'erase_me', reasonOk, true)), /No such player/);
	// what is kept of them is one line in the log; the page for the id is gone
	assert.equal(A.playerView(E.userId), null);
	assert.equal(count('SELECT count(*) FROM mod_actions WHERE target_user_id = ?', E.userId), 1, 'only the erase entry');
});

await ok('erase: an account with no save, and a banned one', () => {
	const u = user('no_save', 'no.save@rules.test');
	putBan(u, 'old ban', owner, Date.now());
	sessions(u, 1);
	const r = A.eraseAccount(owner, u, 'no_save', 'Data request, no game played', true);
	assert.ok('ok' in r, JSON.stringify(r));
	assert.equal(count('SELECT count(*) FROM users WHERE id = ?', u), 0);
	assert.equal(count('SELECT count(*) FROM game_bans WHERE user_id = ?', u), 0);
	assert.match(logRows('account-erase').at(-1)!.note, /no save/);
});

await ok('erase: a short or common handle (out, 000, the, ban, cash, log) changes no other row; another player keeps their daily cash limit', () => {
	const V = person('victim_v', 'victim.v@rules.test');
	patchState(V.userId, (s) => (s.cash = N(1_000_000)));
	good(A.fixCash(owner, V.userId, '+500000', 'NGN', 'First fix for the victim, ticket 80', true));
	good(A.fixCash(owner, V.userId, '+500000', 'NGN', 'Second fix for the victim, ticket 80', true));
	assert.equal(A.cashUsedNaira(V.userId, Date.now()), N(1_000_000));
	// notes and feed lines full of the words a handle can be: whole words, a longer handle, digits inside an amount
	insert('mod_actions', { admin_user_id: owner, action: 'logout-all', target_user_id: V.userId, case_ref: null, note: 'logged out everywhere: about ₦495,860, @outlaw_k, the case 000 at cash:+50000000, ban or not, @cashew and @logan', at: Date.now() });
	insert('feed', { player_id: V.playerId, at: Date.now(), kind: 'info', text: '@outlaw_k sent you ₦4,900 and you logged out of the 000 club on the ban list, @cashew @logan @theo' });
	const maxId = count('SELECT max(id) FROM mod_actions');
	for (const h of ['out', '000', 'the', 'ban', 'cash', 'log']) {
		const X = person(h, `${h}@rules.test`);
		const seeded = Number(insert('mod_actions', { admin_user_id: owner, action: 'chat-undo', target_user_id: null, case_ref: `undo-${h}`, note: `wrote to @${h.toUpperCase()}, not @${h}x, about the refund`, at: Date.now() }));
		const seededFeed = Number(insert('feed', { player_id: V.playerId, at: Date.now(), kind: 'info', text: `🚪 @${h} knocked on your door` }));
		const snap = () => rows('SELECT id, action, case_ref, note, target_user_id AS t FROM mod_actions WHERE id <= ? AND target_user_id IS NOT ? ORDER BY id', maxId + 10_000, X.userId).filter((r) => r.id <= seeded);
		const feedSnap = () => rows('SELECT id, text FROM feed WHERE player_id != ? ORDER BY id', X.playerId);
		const before = snap();
		const feedBefore = feedSnap();
		const r = A.eraseAccount(owner, X.userId, h, `Data request from ${h}, ticket 81`, true);
		assert.ok('ok' in r, JSON.stringify(r));
		const after = snap();
		assert.equal(after.length, before.length, `@${h}: no row about anyone else is removed`);
		const changed = before.filter((b, i) => JSON.stringify(b) !== JSON.stringify(after[i])).map((b) => b.id);
		assert.deepEqual(changed, [seeded], `@${h}: only the row that names @${h} as a whole mention changed, not ${JSON.stringify(changed)}`);
		assert.equal(one('SELECT note FROM mod_actions WHERE id = ?', seeded).note, `wrote to @[erased], not @${h}x, about the refund`, 'the longer handle is left alone');
		assert.equal(one('SELECT case_ref FROM mod_actions WHERE id = ?', seeded).case_ref, `undo-${h}`, 'a reference is never rewritten');
		const feedAfter = feedSnap();
		assert.equal(feedAfter.length, feedBefore.length);
		const feedChanged = feedBefore.filter((b, i) => JSON.stringify(b) !== JSON.stringify(feedAfter[i])).map((b) => b.id);
		assert.deepEqual(feedChanged, [seededFeed], `@${h}: only the feed line that names @${h} changed`);
		assert.equal(one('SELECT text FROM feed WHERE id = ?', seededFeed).text, '🚪 @deleted knocked on your door');
		// the victim's cash limit is exactly what it was, and the day's total still holds
		assert.equal(A.cashUsedNaira(V.userId, Date.now()), N(1_000_000), `@${h}: the day's total is unchanged`);
		assert.equal(A.supportCreditNaira(V.userId), N(1_000_000));
	}
	good(A.fixCash(owner, V.userId, '+500000', 'NGN', 'Third fix for the victim, ticket 80', true));
	good(A.fixCash(owner, V.userId, '+500000', 'NGN', 'Fourth fix for the victim, ticket 80', true));
	assert.match(err(A.fixCash(owner, V.userId, '+1', 'NGN', reasonOk, true)), /Limit for this player: ₦2,000,000/, 'the limit is as it was before the erases');
});

console.log(`\n${n} groups passed`);
