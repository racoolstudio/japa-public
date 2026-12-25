/**
 * Moderation for country-room, squad and DM chat (owner request, 14 Oct): the owner's BLOCKED WORDS list, the REPORT QUEUE
 * for chat reports (chat_reports) and the actions on it: hide a message, mute a player for 24 hours or 7 days, ban from chat,
 * dismiss; every action in the moderators' log (mod_actions: who, what, when, before and after) and undoable where that is
 * safe. The pages are /admin/moderation (every /admin request passes Cloudflare Access and the 12-hour step-up first, and
 * the page asks for an admin again). Place-chat reports stay on /admin/place (placechat/mod.ts); the page lists them here
 * with a link.
 *
 * IMPORT RULE: chat.ts imports this file (the blocked-word check in postMessage), so nothing here may import chat.ts, or
 * placechat/* (placechat/mod.ts imports chat.ts). The place-chat cases in the queue are read by the route, not here.
 *
 * What is stored: blocked_words (the owner's own list); hidden_messages (a hidden message's words, kept 14 days so Undo can
 * put them back, then dropped: the live message keeps only a tombstone); chat_bans rows (scope 'chat', the same rows
 * /admin/place's Bans tab shows and lifts, with the same B<id> appeal code); extra columns on chat_reports (resolved_*)
 * and mod_actions (undone_at, undo). A mod_actions note never holds a message's words.
 */
import { sqlite, ensureColumn, db } from './db/index.ts';
import { insertFeed } from './players.ts';
import { lagosDate } from '#lib/game/money.ts';
import { CHANNELS, CHAT_LIMITS, type PublicChannel } from '#lib/sim/contract.ts';
import { publicChannel } from '#lib/game/chatRules.ts';

// ---------------------------------------------------------------- tables (idempotent, like db/index.ts ensureColumn)

sqlite.exec(`
CREATE TABLE IF NOT EXISTS blocked_words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word TEXT NOT NULL UNIQUE,
  added_by INTEGER NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS hidden_messages (
  message_id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  channel TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL,
  meta TEXT,
  hidden_by INTEGER NOT NULL,
  hidden_at INTEGER NOT NULL
);
`);
// a report is open until a moderator acts: resolution is one of hide | mute24 | mute7 | ban | dismiss; resolved_action is the
// mod_actions row that closed it (Undo reopens the reports that row closed)
ensureColumn('chat_reports', 'resolved_at', 'INTEGER');
ensureColumn('chat_reports', 'resolved_by', 'INTEGER');
ensureColumn('chat_reports', 'resolution', 'TEXT');
ensureColumn('chat_reports', 'resolved_action', 'INTEGER');
ensureColumn('mod_actions', 'undone_at', 'INTEGER');
ensureColumn('mod_actions', 'undo', 'TEXT');
sqlite.exec('CREATE INDEX IF NOT EXISTS chat_reports_open ON chat_reports(resolved_at, message_id)');

const DAY = 86_400_000;
/** a hidden message's words are kept this long for Undo, and an action can be undone this long */
export const UNDO_MS = 14 * DAY;

// ---------------------------------------------------------------- blocked words

/** the most words the list holds (the server reads it on every post: a short list stays fast and reviewable) */
export const WORDS_MAX = 300;
export const BLOCKED_TEXT = "That message has a word that isn't allowed here. Reword it and send again.";

/** lower case, accents and invisible characters out, apostrophes out ("don't" is "dont") */
const strip = (s: string): string =>
	String(s ?? '')
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
		.toLowerCase()
		.replace(/['’`´]/g, '');

const LEET_I: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i', '|': 'i' };
/** the same, with 1, ! and | read as an l ("he11" is "hell") */
const LEET_L: Record<string, string> = { ...LEET_I, '1': 'l', '!': 'l', '|': 'l' };
/**
 * Leetspeak folded inside a chunk of letters, digits and those symbols, and only in a chunk that has a letter in it:
 * "sh1t", "a$$", "f@ck" fold; "717" and "$$$" are numbers and stay (717 must not read as "tit").
 */
const fold = (s: string, map: Record<string, string>): string => s.replace(/[a-z0-9@$!|]+/g, (chunk) => (/[a-z]/.test(chunk) ? chunk.replace(/[013457@$!|]/g, (c) => map[c] ?? c) : chunk));
const collapse = (t: string, keep: 1 | 2) => t.replace(/([a-z])\1{2,}/g, keep === 1 ? '$1' : '$1$1');

interface Tokens {
	/** the letter words in order, for phrases */
	seq: string[];
	/** every word the text can be read as: the words, with long repeats shortened ("fuuuck"), single letters run together ("f.u.c.k") */
	any: Set<string>;
}
function tokensOf(s: string): Tokens {
	const seq = s.split(/[^a-z]+/).filter(Boolean);
	const any = new Set<string>();
	for (const t of seq) {
		any.add(t);
		any.add(collapse(t, 1));
		any.add(collapse(t, 2));
	}
	// "f u c k" and "f.u.c.k": a run of single letters read as one word, and as every part of it from 3 letters ("i a m f u c k" has fuck in it)
	let run = '';
	const flush = () => {
		if (run.length >= 2 && run.length <= 24) for (let i = 0; i < run.length; i++) for (let n = 3; n <= 12 && i + n <= run.length; n++) any.add(run.slice(i, i + n));
		run = '';
	};
	for (const t of seq) {
		if (t.length === 1) run += t;
		else flush();
	}
	flush();
	return { seq, any };
}
interface Views {
	/** letters and digits as typed: numbers and spellings the owner typed with digits */
	raw: string[];
	/** letters only: as typed, with leetspeak read two ways */
	letters: Tokens[];
}
function viewsOf(text: string): Views {
	const s = strip(text);
	return { raw: s.split(/[^a-z0-9]+/).filter(Boolean), letters: [tokensOf(s), tokensOf(fold(s, LEET_I)), tokensOf(fold(s, LEET_L))] };
}
interface Entry {
	word: string;
	raw: string[];
	/** null when the entry has a digit in it: it is then matched as typed only */
	letters: string[] | null;
}
function compile(word: string): Entry {
	const raw = strip(word).split(/[^a-z0-9]+/).filter(Boolean);
	return { word, raw, letters: raw.some((t) => /\d/.test(t)) ? null : raw };
}
const hasSeq = (seq: readonly string[], sub: readonly string[]): boolean => {
	if (!sub.length) return false;
	for (let i = 0; i + sub.length <= seq.length; i++) {
		let ok = true;
		for (let j = 0; j < sub.length; j++)
			if (seq[i + j] !== sub[j]) {
				ok = false;
				break;
			}
		if (ok) return true;
	}
	return false;
};
function hits(e: Entry, v: Views): boolean {
	if (hasSeq(v.raw, e.raw)) return true;
	if (!e.letters) return false;
	for (const t of v.letters) if (e.letters.length === 1 ? t.any.has(e.letters[0]) : hasSeq(t.seq, e.letters)) return true;
	return false;
}
/**
 * The first entry of `list` that `text` says, or null. Whole words only (class and Scunthorpe are fine for "ass"), any
 * case, accents ignored, simple leetspeak (f@ck, sh1t, a$$), repeated letters (fuuuck), spaced or dotted letters (f.u.c.k);
 * an entry of several words is a phrase and matches those words next to each other. Pure: the server reads the list from
 * the database (`blockedWordIn`), the test box passes the list it shows.
 */
export function matchBlocked(text: string, list: readonly string[]): string | null {
	const v = viewsOf(text);
	for (const w of list) if (hits(compile(w), v)) return w;
	return null;
}

/** an entry as the owner typed it, cleaned and checked: the word to store, or what is wrong */
export function cleanEntry(raw: unknown): { word: string } | { error: string } {
	const s = strip(String(raw ?? '')).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
	if (!s) return { error: 'Type a word or a short phrase.' };
	if (!/^[a-z0-9 ]+$/.test(s)) return { error: 'Letters a to z, numbers and spaces only. Spellings like f@ck, f.u.c.k and fuuuck are caught for you.' };
	if (s.replace(/ /g, '').length < 3) return { error: 'At least 3 letters or numbers: shorter ones catch ordinary words.' };
	if (s.length > 40 || s.split(' ').length > 4) return { error: 'A word or a phrase of up to 4 words, 40 characters.' };
	return { word: s };
}

// read on every chat post: cached, dropped on every edit here, and re-read after a minute in case another process edited
let cache: { at: number; entries: Entry[] } | null = null;
const qWordList = sqlite.prepare('SELECT word FROM blocked_words ORDER BY word LIMIT ?');
function entries(now = Date.now()): Entry[] {
	if (!cache || now - cache.at > 60_000) cache = { at: now, entries: (qWordList.all(WORDS_MAX + 50) as { word: string }[]).map((r) => compile(r.word)) };
	return cache.entries;
}
/** the owner's blocked word (or phrase) that this line says, or null: called by chat.ts postMessage on every post */
export function blockedWordIn(text: string): string | null {
	const list = entries();
	if (!list.length) return null;
	const v = viewsOf(text);
	for (const e of list) if (hits(e, v)) return e.word;
	return null;
}

export interface WordRow {
	id: number;
	word: string;
	by: string | null;
	at: number;
}
export function listWords(): WordRow[] {
	return sqlite.prepare('SELECT w.id AS id, w.word AS word, u.handle AS by, w.added_at AS at FROM blocked_words w LEFT JOIN users u ON u.id = w.added_by ORDER BY w.word LIMIT ?').all(WORDS_MAX + 50) as WordRow[];
}
export const wordCount = (): number => (sqlite.prepare('SELECT count(*) AS n FROM blocked_words').get() as { n: number }).n;

type Result = { ok: string } | { error: string };
const err = (error: string): { error: string } => ({ error });

export function addWord(adminId: number, raw: unknown, now: number): Result {
	const c = cleanEntry(raw);
	if ('error' in c) return c;
	const before = wordCount();
	if (before >= WORDS_MAX) return err(`The list is full (${WORDS_MAX} words). Remove one first.`);
	if (sqlite.prepare('SELECT 1 FROM blocked_words WHERE word = ?').get(c.word)) return err(`"${c.word}" is already on the list.`);
	sqlite.transaction(() => {
		sqlite.prepare('INSERT INTO blocked_words (word, added_by, added_at) VALUES (?, ?, ?)').run(c.word, adminId, now);
		log(adminId, 'words-add', null, null, `blocked word "${c.word}" added: list ${before} → ${before + 1} words`, now);
	})();
	cache = null;
	return { ok: `"${c.word}" is blocked now (${before + 1} of ${WORDS_MAX}).` };
}
export function removeWord(adminId: number, id: unknown, now: number): Result {
	const wid = Number(id);
	const row = Number.isSafeInteger(wid) ? (sqlite.prepare('SELECT word FROM blocked_words WHERE id = ?').get(wid) as { word: string } | undefined) : undefined;
	if (!row) return err('That word is not on the list any more.');
	const before = wordCount();
	sqlite.transaction(() => {
		sqlite.prepare('DELETE FROM blocked_words WHERE id = ?').run(wid);
		log(adminId, 'words-remove', null, null, `blocked word "${row.word}" removed: list ${before} → ${before - 1} words`, now);
	})();
	cache = null;
	return { ok: `"${row.word}" is allowed again.` };
}
/** the test box: what the server would do with this line in a chat */
export function testLine(text: string): { passes: boolean; word: string | null; length: number; tooLong: boolean; empty: boolean } {
	const clean = String(text ?? '').trim();
	const word = clean ? matchBlocked(clean, listWords().map((w) => w.word)) : null;
	return { passes: !!clean && !word && clean.length <= CHAT_LIMITS.body, word, length: clean.length, tooLong: clean.length > CHAT_LIMITS.body, empty: !clean };
}

// ---------------------------------------------------------------- the moderators' log

const LABEL: Record<string, string> = {
	'chat-hide': 'Hid a message',
	'chat-mute': 'Muted a player in chats',
	'chat-ban': 'Banned a player from chat',
	'chat-dismiss': 'Dismissed a report',
	'chat-undo': 'Undid an action',
	'words-add': 'Added a blocked word',
	'words-remove': 'Removed a blocked word'
};
const qLog = sqlite.prepare('INSERT INTO mod_actions (admin_user_id, action, target_user_id, case_ref, note, at, undo) VALUES (?, ?, ?, ?, ?, ?, ?)');
/** one row in the moderators' log; `note` is before → after in plain words, never a message's words; `undo` what Undo needs */
function log(adminId: number, action: string, targetUserId: number | null, caseRef: string | null, note: string, at: number, undo?: Record<string, unknown>): number {
	return Number(qLog.run(adminId, action, targetUserId, caseRef, note.slice(0, 300), at, undo ? JSON.stringify(undo) : null).lastInsertRowid);
}

export interface RecentAction {
	id: number;
	at: number;
	admin: string | null;
	action: string;
	label: string;
	target: string | null;
	note: string | null;
	undoable: boolean;
	undone: boolean;
}
const UNDOABLE = new Set(['chat-hide', 'chat-mute', 'chat-ban', 'chat-dismiss']);
/** the latest moderation actions (this page's: reports and words), newest first */
export function recentActions(now: number, limit = 40): RecentAction[] {
	const rows = sqlite
		.prepare(
			`SELECT a.id AS id, a.at AS at, ua.handle AS admin, a.action AS action, coalesce(pt.handle, ut.handle) AS target, a.note AS note, a.undone_at AS undoneAt, a.undo AS undo
			 FROM mod_actions a LEFT JOIN users ua ON ua.id = a.admin_user_id LEFT JOIN users ut ON ut.id = a.target_user_id LEFT JOIN players pt ON pt.user_id = a.target_user_id
			 WHERE a.action LIKE 'chat-%' OR a.action LIKE 'words-%' ORDER BY a.id DESC LIMIT ?`
		)
		.all(Math.max(1, Math.min(200, limit))) as { id: number; at: number; admin: string | null; action: string; target: string | null; note: string | null; undoneAt: number | null; undo: string | null }[];
	return rows.map((r) => ({
		id: r.id,
		at: r.at,
		admin: r.admin,
		action: r.action,
		label: LABEL[r.action] ?? r.action,
		target: r.target,
		note: r.note,
		undone: r.undoneAt !== null,
		undoable: UNDOABLE.has(r.action) && r.undoneAt === null && r.undo !== null && now - r.at < UNDO_MS
	}));
}

// ---------------------------------------------------------------- people

export interface Person {
	userId: number;
	handle: string;
	isAdmin: boolean;
	verified: boolean;
	ageDays: number;
	/** an active chat ban or mute: its end (null: until lifted) and its appeal code */
	ban: { id: number; until: number | null } | null;
}
const qUser = sqlite.prepare('SELECT u.id AS id, coalesce(p.handle, u.handle) AS handle, u.is_admin AS isAdmin, u.verified AS verified, u.created_at AS createdAt FROM users u LEFT JOIN players p ON p.user_id = u.id WHERE u.id = ?');
const qPlayerUser = sqlite.prepare('SELECT user_id AS userId FROM players WHERE id = ?');
const qActiveBan = sqlite.prepare("SELECT id, until FROM chat_bans WHERE user_id = ? AND scope = 'chat' AND lifted_at IS NULL AND (until IS NULL OR until > ?) ORDER BY (until IS NULL) DESC, until DESC LIMIT 1");
function personOf(userId: number | null, now: number): Person | null {
	if (userId === null) return null;
	const r = qUser.get(userId) as { id: number; handle: string; isAdmin: number; verified: number; createdAt: number } | undefined;
	if (!r) return null;
	return { userId: r.id, handle: r.handle, isAdmin: r.isAdmin === 1, verified: r.verified === 1, ageDays: Math.max(0, Math.floor((now - r.createdAt) / DAY)), ban: (qActiveBan.get(r.id, now) as { id: number; until: number | null } | undefined) ?? null };
}

// ---------------------------------------------------------------- hide and show a message

/** what stays in the live message after a moderator hid it (every reader, every poll, the inbox line and the push all read this) */
export const HIDDEN_TEXT = '[message removed by a moderator]';
const qMsg = sqlite.prepare('SELECT id, user_id AS userId, handle, channel, body, at, kind, meta FROM messages WHERE id = ?');
const qHidden = sqlite.prepare('SELECT message_id AS id, user_id AS userId, channel, body, kind, meta FROM hidden_messages WHERE message_id = ?');
interface MsgRow {
	id: number;
	userId: number;
	handle: string;
	channel: string;
	body: string;
	at: number;
	kind: string;
	meta: string | null;
}
/** the live message keeps a tombstone (an invite loses its code); the words wait in hidden_messages for Undo. False when it is gone or already hidden. */
function hideMessage(messageId: number, adminId: number, now: number): boolean {
	const m = qMsg.get(messageId) as MsgRow | undefined;
	if (!m || qHidden.get(messageId)) return false;
	sqlite.prepare('INSERT INTO hidden_messages (message_id, user_id, channel, body, kind, meta, hidden_by, hidden_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(m.id, m.userId, m.channel, m.body, m.kind, m.meta, adminId, now);
	sqlite.prepare("UPDATE messages SET body = ?, kind = 'text', meta = NULL WHERE id = ?").run(HIDDEN_TEXT, m.id);
	sqlite.prepare('UPDATE dm_threads SET last_body = ? WHERE channel = ? AND last_id = ?').run(HIDDEN_TEXT, m.channel, m.id);
	return true;
}
/** put a hidden message's words back; false when the message has expired since or the words were dropped */
function showMessage(messageId: number): boolean {
	const h = qHidden.get(messageId) as { id: number; channel: string; body: string; kind: string; meta: string | null } | undefined;
	const live = qMsg.get(messageId) as MsgRow | undefined;
	if (!h || !live) return false;
	sqlite.prepare('UPDATE messages SET body = ?, kind = ?, meta = ? WHERE id = ? AND body = ?').run(h.body, h.kind, h.meta, messageId, HIDDEN_TEXT);
	sqlite.prepare('UPDATE dm_threads SET last_body = ? WHERE channel = ? AND last_id = ? AND last_body = ?').run(h.body.slice(0, 240), h.channel, messageId, HIDDEN_TEXT);
	sqlite.prepare('DELETE FROM hidden_messages WHERE message_id = ?').run(messageId);
	return true;
}

// ---------------------------------------------------------------- the report queue

export interface ContextLine {
	id: number;
	handle: string;
	body: string;
	at: number;
	reported: boolean;
	hidden: boolean;
}
export interface QueueCase {
	/** m<message id>: every open report on one message; p<player id>: open reports on a player with no message attached */
	key: string;
	messageId: number | null;
	channel: string | null;
	label: string;
	reports: number;
	reporters: number;
	reasons: { reason: string; n: number }[];
	urgent: boolean;
	urgentWhy: 'reason' | 'wording' | null;
	newestAt: number;
	oldestAt: number;
	/** the newest report seen: an action closes reports up to it, so one that arrives while the page is open stays open */
	upTo: number;
	/** the reported player (the message's author when there is a message); null when the account is gone */
	target: Person | null;
	/** the reported handle when the account is gone (a new life made a new player) */
	targetLabel: string;
	/** a message the reported player did not write (only older reports can have one): hide or dismiss only */
	mismatch: boolean;
	message: { body: string; at: number; author: string; hidden: boolean } | null;
	messageGone: boolean;
	context: ContextLine[];
}
export interface Queue {
	cases: QueueCase[];
	/** open cases beyond the 100 shown */
	more: number;
	total: number;
}
/** reasons a reporter can give that go to the top (the contract's four reasons do not include them yet: place chats do) */
const URGENT_REASONS = new Set(['child', 'selfharm']);
/**
 * A safety net for the top of the queue, by wording: a reported message that talks about hurting oneself or about child
 * abuse is shown as urgent whatever the reporter picked. It only changes the order; a moderator decides.
 */
const URGENT_WORDING = /\b(kill\s+myself|end\s+my\s+life|suicide|suicidal|want\s+to\s+die|hurt\s+myself|cut\s+myself|child\s+porn|child\s+abuse|underage\s+(girl|boy|sex))\b/i;
const roomLabel = (channel: string | null): string => {
	if (!channel) return 'Not attached to a message';
	const pub: PublicChannel | null = publicChannel(channel);
	if (pub) return `${CHANNELS[pub].emoji} ${CHANNELS[pub].name} room`;
	return channel.startsWith('squad:') ? '👥 Squad chat' : channel.startsWith('dm:') ? '✉️ Private chat (DM)' : channel;
};
interface OpenRow {
	id: number;
	reporterId: number;
	targetId: number;
	messageId: number | null;
	reason: string;
	channel: string | null;
	at: number;
}
const qOpen = sqlite.prepare('SELECT id, reporter_id AS reporterId, target_id AS targetId, message_id AS messageId, reason, channel, at FROM chat_reports WHERE resolved_at IS NULL ORDER BY id DESC LIMIT 3000');
const qMsgsIn = sqlite.prepare('SELECT id, user_id AS userId, handle, channel, body, at, kind, meta FROM messages WHERE id IN (SELECT value FROM json_each(?))');
const qHiddenIn = sqlite.prepare('SELECT message_id AS id, body FROM hidden_messages WHERE message_id IN (SELECT value FROM json_each(?))');
const qBefore = sqlite.prepare('SELECT id, handle, body, at FROM messages WHERE channel = ? AND id < ? ORDER BY id DESC LIMIT 3');
const qAfter = sqlite.prepare('SELECT id, handle, body, at FROM messages WHERE channel = ? AND id > ? ORDER BY id ASC LIMIT 3');

/**
 * The open chat reports as cases: one per reported message (and one per player for reports with no message), urgent first,
 * then by `sort`: 'top' most reporters first then newest, 'newest' newest report first. A case shows the message with three
 * lines before and after it, how many different players reported it, and why.
 */
export function reportQueue(now: number, sort: 'top' | 'newest'): Queue {
	sqlite.prepare('DELETE FROM hidden_messages WHERE hidden_at < ?').run(now - UNDO_MS);
	const open = qOpen.all() as OpenRow[];
	const groups = new Map<string, OpenRow[]>();
	for (const r of open) {
		const k = r.messageId !== null ? `m${r.messageId}` : `p${r.targetId}`;
		const g = groups.get(k);
		if (g) g.push(r);
		else groups.set(k, [r]);
	}
	const ids = [...new Set(open.flatMap((r) => (r.messageId !== null ? [r.messageId] : [])))];
	const msgs = new Map<number, MsgRow>();
	const originals = new Map<number, string>();
	if (ids.length) {
		for (const m of qMsgsIn.all(JSON.stringify(ids)) as MsgRow[]) msgs.set(m.id, m);
		for (const h of qHiddenIn.all(JSON.stringify(ids)) as { id: number; body: string }[]) originals.set(h.id, h.body);
	}
	interface Basic {
		key: string;
		rows: OpenRow[];
		reporters: number;
		newest: number;
		urgent: boolean;
		why: 'reason' | 'wording' | null;
	}
	const basics: Basic[] = [];
	for (const [key, rows] of groups) {
		const m = rows[0].messageId !== null ? msgs.get(rows[0].messageId) : undefined;
		const byReason = rows.some((r) => URGENT_REASONS.has(r.reason));
		const byWording = !byReason && !!m && URGENT_WORDING.test(originals.get(m.id) ?? m.body);
		basics.push({ key, rows, reporters: new Set(rows.map((r) => r.reporterId)).size, newest: Math.max(...rows.map((r) => r.at)), urgent: byReason || byWording, why: byReason ? 'reason' : byWording ? 'wording' : null });
	}
	basics.sort((a, b) => Number(b.urgent) - Number(a.urgent) || (sort === 'top' ? b.reporters - a.reporters || b.newest - a.newest : b.newest - a.newest || b.reporters - a.reporters));
	const shown = basics.slice(0, 100);
	const cases = shown.map((b): QueueCase => {
		const first = b.rows[0];
		const m = first.messageId !== null ? msgs.get(first.messageId) : undefined;
		const counts = new Map<string, number>();
		for (const r of b.rows) counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
		const targets = new Set(b.rows.map((r) => (qPlayerUser.get(r.targetId) as { userId: number } | undefined)?.userId ?? null));
		const reportedUser = [...targets].find((u): u is number => u !== null) ?? null;
		const mismatch = !!m && [...targets].some((u) => u !== null && u !== m.userId);
		const person = personOf(m && !mismatch ? m.userId : reportedUser, now);
		const hidden = !!m && originals.has(m.id);
		const context: ContextLine[] = [];
		if (m) {
			const before = (qBefore.all(m.channel, m.id) as { id: number; handle: string; body: string; at: number }[]).reverse();
			const after = qAfter.all(m.channel, m.id) as { id: number; handle: string; body: string; at: number }[];
			for (const c of [...before, { id: m.id, handle: m.handle, body: originals.get(m.id) ?? m.body, at: m.at }, ...after]) context.push({ ...c, reported: c.id === m.id, hidden: c.body === HIDDEN_TEXT || (c.id === m.id && hidden) });
		}
		return {
			key: b.key,
			messageId: first.messageId,
			channel: m?.channel ?? first.channel,
			label: roomLabel(m?.channel ?? first.channel),
			reports: b.rows.length,
			reporters: b.reporters,
			reasons: [...counts].map(([reason, n]) => ({ reason, n })).sort((x, y) => y.n - x.n),
			urgent: b.urgent,
			urgentWhy: b.why,
			newestAt: b.newest,
			oldestAt: Math.min(...b.rows.map((r) => r.at)),
			upTo: Math.max(...b.rows.map((r) => r.id)),
			target: person,
			targetLabel: person?.handle ?? (m ? m.handle : `player #${first.targetId}`),
			mismatch,
			message: m ? { body: originals.get(m.id) ?? m.body, at: m.at, author: m.handle, hidden } : null,
			messageGone: first.messageId !== null && !m,
			context
		};
	});
	return { cases, more: Math.max(0, basics.length - shown.length), total: basics.length };
}
/** how many chat-report cases are open (for a badge) */
export function openCaseCount(): number {
	return (sqlite.prepare("SELECT count(DISTINCT CASE WHEN message_id IS NOT NULL THEN 'm' || message_id ELSE 'p' || target_id END) AS n FROM chat_reports WHERE resolved_at IS NULL").get() as { n: number }).n;
}

// ---------------------------------------------------------------- actions on a case

export type CaseAction = 'hide' | 'mute24' | 'mute7' | 'ban' | 'dismiss';
const REASON_TO_BAN: Record<string, string> = { spam: 'spam', abuse: 'abuse', scam: 'scam', sexual: 'sexual', child: 'child' };
const reasonText = (rows: { reason: string }[]) => {
	const c = new Map<string, number>();
	for (const r of rows) c.set(r.reason, (c.get(r.reason) ?? 0) + 1);
	return [...c].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
};
const untilText = (ms: number | null) => (ms === null ? 'until a moderator lifts it' : `until ${lagosDate(ms)} Lagos time`);
const qPlayerOf = sqlite.prepare('SELECT id FROM players WHERE user_id = ?');
function tell(userId: number, line: string, now: number): void {
	const p = qPlayerOf.get(userId) as { id: number } | undefined;
	if (p) insertFeed(db, p.id, [{ kind: 'event', text: line }], now);
}
const APPEAL_LINE = (code: string) => `Think we got this wrong? Email support@japa.example with code ${code}.`;
class Refuse extends Error {}

/**
 * One decision on a case, atomically: it writes the change, the log row (before → after) and closes the reports it covers
 * (up to `upTo`: a report that arrived since stays open). Hide needs the message; mute and ban need the reported player (not
 * yourself, not an admin, not a message they did not write); a 7-day mute and a ban need `confirm`. A mute or ban can hide
 * the message in the same step (`alsoHide`). The player gets a feed line, with an appeal code for a ban.
 */
export function resolveCase(adminId: number, key: string, upTo: number, action: CaseAction, o: { alsoHide: boolean; confirm: boolean }, now: number): Result {
	const k = /^([mp])(\d{1,12})$/.exec(String(key ?? ''));
	if (!k || !Number.isSafeInteger(upTo)) return err('Which report?');
	const id = Number(k[2]);
	const rows = (
		k[1] === 'm'
			? sqlite.prepare('SELECT id, reporter_id AS reporterId, target_id AS targetId, reason FROM chat_reports WHERE resolved_at IS NULL AND message_id = ? AND id <= ?').all(id, upTo)
			: sqlite.prepare('SELECT id, reporter_id AS reporterId, target_id AS targetId, reason FROM chat_reports WHERE resolved_at IS NULL AND message_id IS NULL AND target_id = ? AND id <= ?').all(id, upTo)
	) as { id: number; reporterId: number; targetId: number; reason: string }[];
	if (!rows.length) return err('Someone already handled that report.');
	const m = k[1] === 'm' ? (qMsg.get(id) as MsgRow | undefined) : undefined;
	const targets = new Set(rows.map((r) => (qPlayerUser.get(r.targetId) as { userId: number } | undefined)?.userId ?? null));
	const reported = [...targets].find((u): u is number => u !== null) ?? null;
	const mismatch = !!m && [...targets].some((u) => u !== null && u !== m.userId);
	const userId = m && !mismatch ? m.userId : reported;
	const person = personOf(userId, now);
	const ref = k[1] === 'm' ? `msg ${id}` : `player ${id}`;
	const closed = `${rows.length} report${rows.length === 1 ? '' : 's'} (${reasonText(rows)})`;
	try {
		return sqlite.transaction((): Result => {
			let primary = 0;
			let line = '';
			let done = '';
			const hide = (): number => {
				if (!m) throw new Refuse('That message is gone already (messages are kept 500 a room), so there is nothing to hide.');
				if (qHidden.get(m.id)) throw new Refuse('That message is hidden already.');
				hideMessage(m.id, adminId, now);
				return log(adminId, 'chat-hide', m.userId, ref, `message ${m.id} in ${roomLabel(m.channel)}: shown → hidden; ${closed}`, now, { k: 'hide', mid: m.id });
			};
			if (action === 'hide') {
				primary = hide();
				line = 'A moderator removed one of your messages.';
				done = `Hidden. ${closed} closed.`;
			} else if (action === 'dismiss') {
				primary = log(adminId, 'chat-dismiss', userId, ref, `${closed} dismissed: no action taken`, now, { k: 'dismiss' });
				done = `Dismissed. ${closed} closed.`;
			} else {
				if (mismatch) throw new Refuse('That message was not written by the player reported. Hide it or dismiss the report; do not act on them.');
				if (!person) throw new Refuse('That player has no account any more. Dismiss the report.');
				if (person.userId === adminId) throw new Refuse('That is you.');
				if (person.isAdmin) throw new Refuse('That account is an admin. Take its admin rights away first, if that is what you mean.');
				if ((action === 'mute7' || action === 'ban') && !o.confirm) throw new Refuse('Confirm first (the second button).');
				const until = action === 'ban' ? null : now + (action === 'mute24' ? 1 : 7) * DAY;
				const had = person.ban;
				if (had && had.until === null) throw new Refuse(`@${person.handle} is already banned from chat until a moderator lifts it (B${had.id}).`);
				if (had && until !== null && had.until !== null && had.until >= until) throw new Refuse(`@${person.handle} is already muted ${untilText(had.until)} (B${had.id}).`);
				if (o.alsoHide && m && !qHidden.get(m.id)) hide();
				const top = rows.map((r) => r.reason).sort((a, b) => rows.filter((r) => r.reason === b).length - rows.filter((r) => r.reason === a).length)[0];
				const banId = Number(sqlite.prepare("INSERT INTO chat_bans (user_id, scope, until, reason, by_user_id, at) VALUES (?, 'chat', ?, ?, ?, ?)").run(person.userId, until, REASON_TO_BAN[top] ?? 'other', adminId, now).lastInsertRowid);
				const before = had ? `muted ${untilText(had.until)} (B${had.id})` : 'free to chat';
				primary = log(adminId, action === 'ban' ? 'chat-ban' : 'chat-mute', person.userId, `B${banId}`, `@${person.handle}: ${before} → ${action === 'ban' ? 'banned from chat until lifted' : `muted ${untilText(until)}`} (B${banId}); ${closed}${o.alsoHide && m ? '; message hidden' : ''}`, now, { k: 'ban', ban: banId });
				line = until === null ? `You can't post in chats until a moderator lifts it. ${APPEAL_LINE(`B${banId}`)}` : `You can't post in chats ${untilText(until)}. ${APPEAL_LINE(`B${banId}`)}`;
				done = action === 'ban' ? `@${person.handle} is banned from chat (B${banId}). ${closed} closed.` : `@${person.handle} is muted ${untilText(until)} (B${banId}). ${closed} closed.`;
			}
			sqlite
				.prepare("UPDATE chat_reports SET resolved_at = ?, resolved_by = ?, resolution = ?, resolved_action = ? WHERE id IN (SELECT value FROM json_each(?)) AND resolved_at IS NULL")
				.run(now, adminId, action, primary, JSON.stringify(rows.map((r) => r.id)));
			if (line && userId !== null) tell(userId, line, now);
			return { ok: done };
		})();
	} catch (e) {
		if (e instanceof Refuse) return err(e.message);
		throw e;
	}
}

/**
 * Undo one action from the Recent list: a hidden message gets its words back (if it still exists), a mute or ban is lifted
 * (if it is still running), a dismissed report goes back in the queue; the reports the action closed reopen. Logged as its own row.
 */
export function undoAction(adminId: number, actionId: unknown, now: number): Result {
	const aid = Number(actionId);
	const a = Number.isSafeInteger(aid) ? (sqlite.prepare('SELECT id, action, target_user_id AS target, at, undone_at AS undoneAt, undo, case_ref AS ref FROM mod_actions WHERE id = ?').get(aid) as { id: number; action: string; target: number | null; at: number; undoneAt: number | null; undo: string | null; ref: string | null } | undefined) : undefined;
	if (!a || !UNDOABLE.has(a.action) || !a.undo) return err('That action cannot be undone.');
	if (a.undoneAt !== null) return err('That action was already undone.');
	if (now - a.at >= UNDO_MS) return err('That was more than 14 days ago: it cannot be undone from here.');
	let u: { k?: string; mid?: number; ban?: number };
	try {
		u = JSON.parse(a.undo) as typeof u;
	} catch {
		return err('That action cannot be undone.');
	}
	const handle = a.target !== null ? (personOf(a.target, now)?.handle ?? `#${a.target}`) : null;
	try {
		return sqlite.transaction((): Result => {
			let what = '';
			if (u.k === 'hide' && typeof u.mid === 'number') {
				if (!showMessage(u.mid)) throw new Refuse('That message has expired or its words were dropped, so they cannot be put back.');
				what = `message ${u.mid}: hidden → shown`;
			} else if (u.k === 'ban' && typeof u.ban === 'number') {
				const lifted = sqlite.prepare('UPDATE chat_bans SET lifted_at = ? WHERE id = ? AND lifted_at IS NULL AND (until IS NULL OR until > ?)').run(now, u.ban, now).changes;
				what = lifted ? `B${u.ban}: running → lifted` : `B${u.ban} was already over`;
				if (lifted && a.target !== null) tell(a.target, `A moderator lifted your chat restriction (B${u.ban}). You can post again.`, now);
			} else if (u.k === 'dismiss') what = 'dismissed → back in the queue';
			else throw new Refuse('That action cannot be undone.');
			const reopened = sqlite.prepare('UPDATE chat_reports SET resolved_at = NULL, resolved_by = NULL, resolution = NULL, resolved_action = NULL WHERE resolved_action = ?').run(a.id).changes;
			sqlite.prepare('UPDATE mod_actions SET undone_at = ? WHERE id = ?').run(now, a.id);
			log(adminId, 'chat-undo', a.target, `undo ${a.id}`, `undid #${a.id} (${LABEL[a.action] ?? a.action}${handle ? `, @${handle}` : ''}): ${what}; ${reopened} report${reopened === 1 ? '' : 's'} back in the queue`, now);
			return { ok: `Undone: ${what}.${reopened ? ` ${reopened} report${reopened === 1 ? '' : 's'} back in the queue.` : ''}` };
		})();
	} catch (e) {
		if (e instanceof Refuse) return err(e.message);
		throw e;
	}
}
