import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import * as env from '$app/env/private';
import * as schema from './schema';
import { MIGRATION_SQL } from './migrate';
import { deriveStamps } from '#lib/game/location.ts';

const url = env.DATABASE_URL || './data/japa.db';
mkdirSync(dirname(url), { recursive: true });

export const sqlite = new Database(url);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('synchronous = NORMAL');
sqlite.pragma('busy_timeout = 5000');
sqlite.exec(MIGRATION_SQL);
/**
 * DUR-1: on a clean stop (docker stop, a deploy) adapter-node emits 'sveltekit:shutdown' once the server has closed: close
 * the database then, which checkpoints the write-ahead log into japa.db. Once per process (a dev reload re-imports this).
 */
const G = globalThis as { __japaDbClose?: boolean };
if (!G.__japaDbClose) {
	G.__japaDbClose = true;
	process.once('sveltekit:shutdown', () => {
		try {
			sqlite.close();
		} catch {
			// already closed
		}
	});
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
/**
 * Adds a column to an existing table if it is missing. MIGRATION_SQL is CREATE IF NOT EXISTS only,
 * so a column added to a table that already exists needs this. Idempotent; returns true if it altered.
 * `ddl` is the definition after the name, e.g. ensureColumn('posts', 'attach', 'TEXT').
 * SQLite's ADD COLUMN rules apply: a NOT NULL column needs a constant DEFAULT.
 */
export function ensureColumn(table: string, column: string, ddl: string): boolean {
	if (!IDENT.test(table) || !IDENT.test(column)) throw new Error(`ensureColumn: bad identifier ${table}.${column}`);
	const cols = sqlite.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[];
	if (!cols.length) throw new Error(`ensureColumn: no table ${table}`);
	if (cols.some((c) => c.name.toLowerCase() === column.toLowerCase())) return false;
	sqlite.exec(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${ddl}`);
	return true;
}

// columns added after their table shipped
ensureColumn('users', 'source', 'TEXT');
// "Continue with Google" (src/lib/server/googleStore.ts): the Google account id (the id token's `sub`) of an account that signs in with it
ensureColumn('users', 'google_sub', 'TEXT');
// /admin step-up (src/lib/server/adminGate.ts): when this login last confirmed its password, for the 12-hour window
ensureColumn('sessions', 'stepup_at', 'INTEGER');
// /admin Ad requests: where each one stands (new, replied, booked, declined). Every request that was already there counts as new until the owner marks it.
ensureColumn('ad_requests', 'status', "TEXT NOT NULL DEFAULT 'new'");
// Japa Home (HOME-SPEC §2.1, §7): the Rooms board reads these; denorm writes them on every save
ensureColumn('players', 'room_style', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('players', 'room_rank', 'INTEGER NOT NULL DEFAULT 0');
// Japa Houses (PROPERTY-SPEC §1.5): the profile chip, the landing count and the Rich List read these; persist() writes them
ensureColumn('players', 'houses', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('players', 'units_let', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('players', 'props_sig', "TEXT NOT NULL DEFAULT ''");
ensureColumn('players', 'notice_at', 'INTEGER');
ensureColumn('players', 'notice_notified', 'INTEGER NOT NULL DEFAULT 0');
// Japa Sim (SIM-SPEC §8.1): where you are and your passport stamps (denorm writes them on every save); chat invites
ensureColumn('players', 'at', "TEXT NOT NULL DEFAULT 'home'");
ensureColumn('players', 'stamps', "TEXT NOT NULL DEFAULT ''");
ensureColumn('messages', 'kind', "TEXT NOT NULL DEFAULT 'text'");
ensureColumn('messages', 'meta', 'TEXT');
// Place chats (PLACE-CHAT-SPEC §5.1): voice notes on is consent, so it lives on the server. voice_on: 0 off, else the time
// (ms) they were turned on; voice_notice: the notice version shown then. On means voice_on > 0 && voice_notice ===
// PLACE_CHAT.noticeVersion (a materially changed notice asks again).
ensureColumn('users', 'voice_on', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('users', 'voice_notice', 'INTEGER NOT NULL DEFAULT 0');
// after the columns exist (an old database gets them from the ALTERs above)
sqlite.exec('CREATE INDEX IF NOT EXISTS players_room ON players(city, room_rank, room_style)');
sqlite.exec('CREATE INDEX IF NOT EXISTS players_at ON players(city, at, last_tick_at)');
sqlite.exec('CREATE INDEX IF NOT EXISTS messages_user ON messages(user_id)');
// Every player lookup by handle is written `lower(handle) = lower(?)` or `lower(handle) IN (...)` (transfer, profiles, chat,
// looks): this index serves them only while they stay written exactly that way. A prefix search must be a range on the same
// expression (`lower(handle) >= ? AND lower(handle) < ? || char(0x10FFFF)`), not LIKE. Without it each one scanned
// every player's row (security review DOS-5).
sqlite.exec('CREATE INDEX IF NOT EXISTS players_handle_lower ON players(lower(handle))');
bootChatData();
// Handles are unique ignoring case (every lookup is lower(handle)). Signup checks this inside its insert
// transaction; the index is the last line. A database that already holds 'ada' and 'ADA' (from the old
// signup race) cannot take it, so that only warns and lists the clashes for a manual rename.
try {
	sqlite.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_handle_lower ON users(lower(handle))');
} catch {
	const dupes = sqlite.prepare('SELECT lower(handle) AS h, count(*) AS n FROM users GROUP BY lower(handle) HAVING n > 1 LIMIT 20').all() as { h: string; n: number }[];
	console.warn(`[db] users_handle_lower not created: ${dupes.length} handle(s) differ only in case: ${dupes.map((d) => `${d.h} x${d.n}`).join(', ')}`);
}

export const db = drizzle(sqlite, { schema });
export { schema };

/**
 * Japa Sim one-time data steps (SIM-SPEC §5.3, §8.1), idempotent, on every boot after the DDL:
 * 1. the old `global` room is `naija` now (a no-op after the first boot);
 * 2. dm_threads, when empty, is filled from the DM messages (old pairs are accepted conversations: no request rows);
 * 3. players with no stamps column get it from their state JSON, 500 rows at a time (no tick, nothing else changes).
 */
function bootChatData() {
	const t0 = Date.now();
	const renamed = sqlite.prepare("UPDATE messages SET channel = 'naija' WHERE channel = 'global'").run().changes;
	let threads = 0;
	const empty = (sqlite.prepare('SELECT count(*) AS n FROM dm_threads').get() as { n: number }).n === 0;
	if (empty) {
		const rows = sqlite
			.prepare(
				`SELECT m.channel AS channel, min(m.id) AS firstId, max(m.id) AS lastId FROM messages m WHERE m.channel LIKE 'dm:%' GROUP BY m.channel`
			)
			.all() as { channel: string; firstId: number; lastId: number }[];
		const msg = sqlite.prepare('SELECT m.id AS id, m.at AS at, m.body AS body, m.user_id AS userId, p.id AS playerId FROM messages m LEFT JOIN players p ON p.user_id = m.user_id WHERE m.id = ?');
		const ins = sqlite.prepare('INSERT OR IGNORE INTO dm_threads (channel, a_id, b_id, started_by, last_id, last_at, last_from, last_body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
		sqlite.transaction(() => {
			for (const r of rows) {
				const m = /^dm:(\d+):(\d+)$/.exec(r.channel);
				if (!m) continue;
				const a = Number(m[1]);
				const b = Number(m[2]);
				if (!(a < b)) continue;
				const first = msg.get(r.firstId) as { playerId: number | null } | undefined;
				const last = msg.get(r.lastId) as { id: number; at: number; body: string; playerId: number | null } | undefined;
				if (!last) continue;
				const who = (id: number | null | undefined) => (id === a || id === b ? id : a);
				threads += ins.run(r.channel, a, b, who(first?.playerId), last.id, last.at, who(last.playerId), last.body.slice(0, 240)).changes;
			}
		})();
	}
	let stamped = 0;
	const pick = sqlite.prepare("SELECT id, state, city FROM players WHERE stamps = '' LIMIT 500");
	const put = sqlite.prepare('UPDATE players SET stamps = ? WHERE id = ?');
	for (let guard = 0; guard < 10_000; guard++) {
		const batch = pick.all() as { id: number; state: string; city: string }[];
		if (!batch.length) break;
		sqlite.transaction(() => {
			for (const r of batch) {
				let list: string[] = [];
				try {
					const st = JSON.parse(r.state) as Parameters<typeof deriveStamps>[0] & { stamps?: unknown };
					list = Array.isArray(st.stamps) && st.stamps.length ? (st.stamps as string[]) : deriveStamps(st);
				} catch {
					list = [];
				}
				if (!list.length) list = [r.city || 'lagos'];
				put.run(list.join(','), r.id);
				stamped++;
			}
		})();
	}
	if (renamed || threads || stamped) console.log(`[db] chat boot: ${renamed} global→naija, ${threads} dm_threads, ${stamped} players stamped (${Date.now() - t0} ms)`);
}
