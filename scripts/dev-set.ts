/**
 * Dev helper: patch a player's state directly in SQLite.
 * pnpm dev:set <handle> key=value [key=value...]
 * Money keys (cash, savings) are in major units. Example:
 *   pnpm dev:set tunde_test cash=5000000 savings=4000000 energy=100 english=70 job=techbro jobLevel=5
 * A money change is written to the bank statement as one 'fix' row ("Dev fast-forward"), and savings=… also backdates the
 * proof-of-funds statement (src/lib/game/funds.ts): the new savings count as held since long ago, no lump sums. To test the
 * hold from now instead, add funds=json:null (the statement reopens at the next action with today's balance).
 * Other forms:
 *   key=json:<JSON>       any JSON value, e.g. pieces=json:null  furniture=json:["mattress","tv"]  plan=json:{"dest":"uk",...}
 *   items=a,b  furniture=a,b  wardrobe=a,b  traits=a,b   comma lists (empty value clears the list)
 *   stamps=lagos,london   passport stamps (SIM-SPEC §5); the players.stamps column is written too, so the chat gate sees it
 *   at=ojuelegba          where you are in your city (SIM-SPEC §1.1); the players.at column is written too
 *   key=null              sets null
 *   verify=1              marks the account's email verified (users.verified); verify=0 unmarks it
 *   userAge=48            the account's age in GAME hours (PLACE-CHAT-SPEC §2.4): users.created_at = now − 48 h ÷ TIME_SCALE
 *                         (TIME_SCALE from the environment, else .env; 1 when unset). userAge=0 is a brand-new account.
 *   a.b.c=value           a dotted path into the state (PROPERTY-SPEC §7): leases.lagos.paidUntil=0,
 *                         props.0.listing.nextAt=0, cooldowns.secret:bayo:1=0.2 (missing objects are created;
 *                         a numeric segment indexes an array). Values parse as above; cash/savings stay top-level only.
 */
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';

const LISTS = new Set(['items', 'furniture', 'wardrobe', 'traits', 'businesses', 'milestones', 'stamps']);

const [handle, ...pairs] = process.argv.slice(2);
if (!handle) throw new Error('usage: pnpm dev:set <handle> key=value ...');
const db = new Database(process.env.DATABASE_URL ?? './data/japa.db');
const row = db.prepare('select id, user_id as userId, state from players where lower(handle) = lower(?)').get(handle) as { id: number; userId: number; state: string } | undefined;
if (!row) throw new Error('no such player');
const s = JSON.parse(row.state) as Record<string, unknown>;
const money0 = { cash: Number(s.cash) || 0, savings: Number(s.savings) || 0 };
let verify: number | null = null;
let userAge: number | null = null;
/** TIME_SCALE as the dev server has it: the environment, else the project's .env, else 1 */
function timeScale(): number {
	let raw = process.env.TIME_SCALE;
	if (raw === undefined) {
		try {
			raw = /^\s*TIME_SCALE\s*=\s*["']?([0-9.]+)/m.exec(readFileSync('.env', 'utf8'))?.[1];
		} catch {
			raw = undefined;
		}
	}
	return Math.max(1, Number(raw ?? 1) || 1);
}
for (const pair of pairs) {
	const eq = pair.indexOf('=');
	if (eq < 1) throw new Error(`bad pair "${pair}": use key=value`);
	const k = pair.slice(0, eq);
	const v = pair.slice(eq + 1);
	if (k === 'verify') {
		verify = v === '0' || v === 'false' ? 0 : 1;
		continue;
	}
	if (k === 'userAge') {
		const h = Number(v);
		if (!Number.isFinite(h) || h < 0) throw new Error(`bad userAge "${v}": game hours, 0 or more`);
		userAge = h;
		continue;
	}
	let value: unknown;
	if (v.startsWith('json:')) {
		try {
			value = JSON.parse(v.slice(5));
		} catch (e) {
			throw new Error(`bad JSON for ${k}: ${(e as Error).message}`);
		}
	} else if (k === 'cash' || k === 'savings') value = Math.round(Number(v) * 100);
	else if (LISTS.has(k)) value = v.split(',').filter(Boolean);
	else if (v === 'null') value = null;
	else if (v === 'true' || v === 'false') value = v === 'true';
	else if (!Number.isNaN(Number(v)) && v !== '') value = Number(v);
	else value = v;
	const path = k.split('.');
	if (path.some((seg) => !seg || seg === '__proto__' || seg === 'constructor' || seg === 'prototype')) throw new Error(`bad path "${k}"`);
	let at: Record<string, unknown> = s;
	for (let i = 0; i < path.length - 1; i++) {
		const next = at[path[i]];
		if (next === null || typeof next !== 'object') at[path[i]] = /^\d+$/.test(path[i + 1]) ? [] : {};
		at = at[path[i]] as Record<string, unknown>;
	}
	at[path[path.length - 1]] = value;
}
// fast-forward: savings set here have been held all along (unless this call sets funds itself)
if (pairs.some((x) => x.startsWith('savings=')) && !pairs.some((x) => x.startsWith('funds'))) s.funds = { cur: s.currency, since: 0, rows: [{ at: 0, bal: Number(s.savings) || 0 }], loose: [], lumps: [] };
db.transaction(() => {
	db.prepare('update players set state = ? where id = ?').run(JSON.stringify(s), row.id);
	// the bank statement adds up: one row for what this call changed (an old database without the ledger skips it)
	const dc = (Number(s.cash) || 0) - money0.cash, ds = (Number(s.savings) || 0) - money0.savings;
	const hasLedger = (db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'ledger'").get() as { n: number }).n > 0;
	if (hasLedger && (dc || ds)) {
		const now = Date.now();
		db.prepare('INSERT INTO ledger (player_id, at, game_at, amount, d_cash, d_savings, currency, kind, label, who, cash, savings) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)').run(row.id, now, now, dc + ds, dc, ds, String(s.currency ?? 'NGN'), 'fix', 'Dev fast-forward', Number(s.cash) || 0, Number(s.savings) || 0);
	}
	if (verify !== null) db.prepare('update users set verified = ? where id = ?').run(verify, row.userId);
	if (userAge !== null) db.prepare('update users set created_at = ? where id = ?').run(Math.round(Date.now() - (userAge * 3_600_000) / timeScale()), row.userId);
	// the denormalised columns the chat gate and "people here" read (SIM-SPEC §8.1); an old database without them skips this
	const cols = new Set((db.prepare('PRAGMA table_info(players)').all() as { name: string }[]).map((c) => c.name));
	if (cols.has('stamps') && Array.isArray(s.stamps)) db.prepare('update players set stamps = ? where id = ?').run((s.stamps as string[]).join(','), row.id);
	if (cols.has('at') && typeof s.at === 'string') db.prepare('update players set at = ? where id = ?').run(s.at, row.id);
})();
console.log('updated', handle, pairs.join(' '));
