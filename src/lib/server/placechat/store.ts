/**
 * The place store (docs/PLACE-CHAT-SPEC.md §5.2): data/placechat/, its own SQLite file (never ATTACHed to japa.db, never
 * backed up), the hourly key file and the encrypted note files. PURE LAYER (§5.7): no import from $app/*, the server db,
 * players.ts, chat.ts or push.ts; every caller passes the folder (`{ dir }`) and the time (`now`), so scripts/vn-rules.ts
 * and scripts/vn-retention.ts drive it with a temporary folder and a fake clock.
 *
 * Everything here records the ACCOUNT (user_id), never a player id: accounts survive a new life, player ids do not (§2.7).
 * The in-memory state (upload reservations, byte totals, the boot key, the last good sweep) lives on the store object and
 * is lost on restart on purpose (§14).
 */
import Database from 'better-sqlite3';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import { PLACE_CHAT, type PlaceCaps, type VoiceFormat } from '../../sim/placeChat.ts';
import { openKek, type Kek } from './kek.ts';

export const STORE_SQL = `
CREATE TABLE IF NOT EXISTS pc_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  handle TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'voice')),
  body TEXT NOT NULL DEFAULT '',
  norm TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  state INTEGER NOT NULL DEFAULT 0,
  changed_at INTEGER
);
CREATE INDEX IF NOT EXISTS pc_messages_channel ON pc_messages(channel, id);
CREATE INDEX IF NOT EXISTS pc_messages_expiry ON pc_messages(expires_at);
CREATE INDEX IF NOT EXISTS pc_messages_user ON pc_messages(user_id, at);
CREATE INDEX IF NOT EXISTS pc_messages_changed ON pc_messages(channel, changed_at);
CREATE TABLE IF NOT EXISTS pc_voice (
  message_id INTEGER PRIMARY KEY REFERENCES pc_messages(id) ON DELETE CASCADE,
  note_id TEXT NOT NULL UNIQUE,
  file TEXT NOT NULL UNIQUE,
  format TEXT NOT NULL CHECK (format IN ('webm', 'ogg', 'mp4')),
  bytes INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  peaks BLOB NOT NULL,
  khour INTEGER NOT NULL,
  iv BLOB NOT NULL,
  tag BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS pc_cases (
  id TEXT PRIMARY KEY,
  message_id INTEGER,
  channel TEXT,
  kind TEXT NOT NULL,
  author_user_id INTEGER NOT NULL,
  author_handle TEXT NOT NULL,
  opener_user_id INTEGER,
  body TEXT,
  context TEXT,
  sent_at INTEGER NOT NULL,
  opened_at INTEGER NOT NULL,
  reasons TEXT NOT NULL DEFAULT '{}',
  reporters INTEGER NOT NULL DEFAULT 0,
  weighted INTEGER NOT NULL DEFAULT 0,
  urgent INTEGER NOT NULL DEFAULT 0,
  hid TEXT,
  hold_file TEXT, hold_format TEXT, hold_bytes INTEGER, hold_duration_ms INTEGER,
  hold_key BLOB, hold_iv BLOB, hold_tag BLOB,
  hold_note TEXT,
  hold_until INTEGER,
  legal_until INTEGER,
  legal_note TEXT,
  outcome TEXT,
  closed_at INTEGER,
  closed_by INTEGER,
  forget_at INTEGER
);
CREATE INDEX IF NOT EXISTS pc_cases_open ON pc_cases(outcome, urgent, opened_at);
CREATE INDEX IF NOT EXISTS pc_cases_message ON pc_cases(message_id);
CREATE INDEX IF NOT EXISTS pc_cases_author ON pc_cases(author_user_id, opened_at);
CREATE TABLE IF NOT EXISTS pc_reports (
  case_id TEXT NOT NULL,
  reporter_user_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  weight INTEGER NOT NULL,
  solo INTEGER NOT NULL DEFAULT 0,
  net BLOB NOT NULL,
  at INTEGER NOT NULL,
  told INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (case_id, reporter_user_id)
);
CREATE INDEX IF NOT EXISTS pc_reports_reporter ON pc_reports(reporter_user_id, at);
`;

/** message states (pc_messages.state) */
export const STATE = { shown: 0, hidden: 1, removed: 2, unsent: 3 } as const;
export type MessageState = (typeof STATE)[keyof typeof STATE];

/** an upload in flight (§5.4 step 7): memory only; one per account; 120 s */
export interface Reservation {
	uploadId: string;
	userId: number;
	handle: string;
	channel: string;
	format: VoiceFormat;
	durationMs: number;
	bytes: number;
	peaks: number[];
	caption: string;
	/** the hourly key slot the note would use if it were stored now: kept from being wiped while the upload runs */
	khour: number;
	/** when the reservation itself runs out */
	expiresAt: number;
	/** the stored message, once the PUT succeeded: a repeated PUT gets the same one (never a second note) */
	done?: { messageId: number };
}

/** the moderation and notice callbacks the pure layer may call (the wired index.ts passes the real ones) */
export interface PlaceHooks {
	/** a feed line for the account's current player (outcome lines, the automatic pause; never a place name or words) */
	feed?: (userId: number, lines: string[]) => void;
	/** a push to every admin, no content (§7.6) */
	pushAdmins?: (text: string) => void;
	/** sets the global voice switch (the fail-safe drops it to `listen`, §7.6) */
	setVoice?: (value: 'off' | 'staff' | 'listen' | 'on', why: string) => void;
	/** the sweep's once-an-hour step for the wired layer: prune memory maps, ban prune, moderation checks (§6.2 step 6) */
	hourly?: (now: number) => void;
	/** one log line (counts only) */
	log?: (line: string) => void;
}

export interface PlaceStore {
	dir: string;
	db: Database.Database;
	kek: Kek;
	/** the kek file was missing or the wrong size when the store opened: the next sweep deletes every live note (§6.2) */
	kekFresh: boolean;
	/** the numbers in force: PLACE_CHAT, raised by JAPA_VN_LIVE_GB, lowered (dev only) by /api/dev/place-caps */
	caps: PlaceCaps;
	/** 32 random bytes made at start, memory only: keys the `seen` tokens and `pc_reports.net` (§5.2) */
	bootKey: Buffer;
	uploads: Map<string, Reservation>;
	/** account → its one upload in flight */
	uploadOf: Map<number, string>;
	/** the last sweep that finished (0: none yet). Over 10 minutes old: `start` and `say` refuse `full` (§6.2) */
	sweptAt: number;
	/** the last hourly step */
	hourlyAt: number;
	/** a checkpoint that reported busy, tried again on the next sweep */
	checkpointDue: boolean;
	/** byte totals, adjusted on every insert and delete, recomputed by every sweep (§7.9) */
	liveBytes: number;
	heldBytes: number;
	/** prepared statements by SQL text */
	stmts: Map<string, Database.Statement>;
	closed: boolean;
	close(): void;
}

/** the store's files: place.db, the key file, live notes, held copies */
export function storePaths(dir: string) {
	return { db: join(dir, 'place.db'), kek: join(dir, 'kek'), vn: join(dir, 'vn'), held: join(dir, 'held') };
}

/** the full set of numbers, as a fresh mutable copy */
export function defaultCaps(): PlaceCaps {
	const out: Record<string, number> = {};
	for (const [k, v] of Object.entries(PLACE_CHAT)) if (typeof v === 'number') out[k] = v;
	return out as PlaceCaps;
}

const G = globalThis as { __placeStores?: Map<string, PlaceStore> };
/**
 * Opens (once per folder per process: a dev hot reload gets the same connection back) the place store in `dir`: mode 0700,
 * files 0600, WAL, synchronous NORMAL, busy_timeout 5000, foreign keys, secure_delete ON (§5.2).
 */
export function openStore(opts: { dir: string }): PlaceStore {
	const dir = opts.dir;
	const open = (G.__placeStores ??= new Map());
	const had = open.get(dir);
	if (had && !had.closed) return had;
	const p = storePaths(dir);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	mkdirSync(p.vn, { recursive: true, mode: 0o700 });
	mkdirSync(p.held, { recursive: true, mode: 0o700 });
	for (const d of [dir, p.vn, p.held]) chmodQuiet(d, 0o700);
	const db = new Database(p.db);
	db.pragma('journal_mode = WAL');
	db.pragma('synchronous = NORMAL');
	db.pragma('busy_timeout = 5000');
	db.pragma('foreign_keys = ON');
	db.pragma('secure_delete = ON');
	db.exec(STORE_SQL);
	for (const f of [p.db, `${p.db}-wal`, `${p.db}-shm`]) if (existsSync(f)) chmodQuiet(f, 0o600);
	const { kek, fresh } = openKek(dir);
	const store: PlaceStore = {
		dir,
		db,
		kek,
		kekFresh: fresh,
		caps: defaultCaps(),
		bootKey: randomBytes(32),
		uploads: new Map(),
		uploadOf: new Map(),
		sweptAt: 0,
		hourlyAt: 0,
		checkpointDue: false,
		liveBytes: 0,
		heldBytes: 0,
		stmts: new Map(),
		closed: false,
		close() {
			if (store.closed) return;
			store.closed = true;
			try {
				db.close();
			} catch {
				// already closed
			}
			kek.close();
			store.bootKey.fill(0);
			if (open.get(dir) === store) open.delete(dir);
		}
	};
	open.set(dir, store);
	return store;
}
function chmodQuiet(path: string, mode: number) {
	try {
		chmodSync(path, mode);
	} catch {
		// a filesystem without modes (some mounts): the folder's own mode still applies
	}
}

/** a prepared statement, cached per store */
export function st(store: PlaceStore, sql: string): Database.Statement {
	let s = store.stmts.get(sql);
	if (!s) {
		s = store.db.prepare(sql);
		store.stmts.set(sql, s);
	}
	return s;
}

/** `PRAGMA wal_checkpoint(TRUNCATE)`; true when it finished (busy: try again on the next sweep) */
export function checkpoint(store: PlaceStore): boolean {
	try {
		const r = store.db.pragma('wal_checkpoint(TRUNCATE)') as { busy: number }[];
		const ok = !r[0]?.busy;
		store.checkpointDue = !ok;
		return ok;
	} catch {
		store.checkpointDue = true;
		return false;
	}
}

/** the byte totals from the rows (each sweep, §7.9) */
export function recountBytes(store: PlaceStore): void {
	store.liveBytes = (st(store, 'SELECT coalesce(sum(bytes), 0) AS n FROM pc_voice').get() as { n: number }).n;
	store.heldBytes = (st(store, 'SELECT coalesce(sum(hold_bytes), 0) AS n FROM pc_cases WHERE hold_file IS NOT NULL').get() as { n: number }).n;
}

// ---------------------------------------------------------------- tokens keyed by the boot key (§5.2, §7.2)

/** the `seen` token: base64url of the first 16 bytes of HMAC-SHA256(boot key, "<userId>:<messageId>:<expiresAt>") */
export function seenToken(store: PlaceStore, userId: number, messageId: number, expiresAt: number): string {
	return createHmac('sha256', store.bootKey).update(`${userId}:${messageId}:${expiresAt}`).digest().subarray(0, 16).toString('base64url');
}
/** a `seen` token is valid for this reader and message (constant-time compare) */
export function seenValid(store: PlaceStore, token: unknown, userId: number, messageId: number, expiresAt: number): boolean {
	if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(token)) return false;
	const want = Buffer.from(seenToken(store, userId, messageId, expiresAt));
	const got = Buffer.from(token);
	if (want.length !== got.length) return false;
	let d = 0;
	for (let i = 0; i < want.length; i++) d |= want[i] ^ got[i];
	return d === 0;
}
/** `pc_reports.net`: 16 bytes of HMAC(boot key, the client's network); no address is stored (§7.2 step 4) */
export function netTagOf(store: PlaceStore, network: string): Buffer {
	return createHmac('sha256', store.bootKey).update(`net:${network}`).digest().subarray(0, 16);
}

// ---------------------------------------------------------------- rows

export interface MessageRow {
	id: number;
	channel: string;
	userId: number;
	handle: string;
	kind: 'text' | 'voice';
	body: string;
	at: number;
	expiresAt: number;
	state: MessageState;
	changedAt: number | null;
}
export interface VoiceRow {
	messageId: number;
	noteId: string;
	file: string;
	format: VoiceFormat;
	bytes: number;
	durationMs: number;
	peaks: Buffer;
	khour: number;
	iv: Buffer;
	tag: Buffer;
}
export const MSG_COLS = 'm.id AS id, m.channel AS channel, m.user_id AS userId, m.handle AS handle, m.kind AS kind, m.body AS body, m.at AS at, m.expires_at AS expiresAt, m.state AS state, m.changed_at AS changedAt';
export const VOICE_COLS = 'v.message_id AS messageId, v.note_id AS noteId, v.file AS file, v.format AS format, v.bytes AS bytes, v.duration_ms AS durationMs, v.peaks AS peaks, v.khour AS khour, v.iv AS iv, v.tag AS tag';

/** the folded text for the same-words rule (§7.9): already cleaned text, lower case, spaces collapsed */
export const foldText = (cleaned: string) => cleaned.toLowerCase().replace(/\s+/g, ' ').trim();

/** stores a text message (the caller checked every gate and cap); returns its row */
export function insertText(store: PlaceStore, m: { channel: string; userId: number; handle: string; body: string }, now: number): MessageRow {
	const id = Number(
		st(store, "INSERT INTO pc_messages (channel, user_id, handle, kind, body, norm, at, expires_at, state) VALUES (?, ?, ?, 'text', ?, ?, ?, ?, 0)").run(m.channel, m.userId, m.handle, m.body, foldText(m.body), now, now + store.caps.keepMs)
			.lastInsertRowid
	);
	return getMessage(store, id)!;
}
export function getMessage(store: PlaceStore, id: number): MessageRow | null {
	return (st(store, `SELECT ${MSG_COLS} FROM pc_messages m WHERE m.id = ?`).get(id) as MessageRow | undefined) ?? null;
}
export function getVoiceByMessage(store: PlaceStore, messageId: number): VoiceRow | null {
	return (st(store, `SELECT ${VOICE_COLS} FROM pc_voice v WHERE v.message_id = ?`).get(messageId) as VoiceRow | undefined) ?? null;
}
export function getVoiceByNote(store: PlaceStore, noteId: string): (VoiceRow & { msg: MessageRow }) | null {
	const v = st(store, `SELECT ${VOICE_COLS} FROM pc_voice v WHERE v.note_id = ?`).get(noteId) as VoiceRow | undefined;
	if (!v) return null;
	const msg = getMessage(store, v.messageId);
	return msg ? { ...v, msg } : null;
}
