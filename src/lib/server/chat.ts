/**
 * The chat server (SIM-SPEC §5, §6, §8): every read and post goes through here, and so does every gate. Public rooms open
 * by passport stamp (players.stamps, chatRules.ts), squads by membership, DMs to anyone who has not blocked you or been
 * blocked. A stranger's first DM lands in the recipient's Requests (chat_reads.state = 'request'): no push, no feed line,
 * no badge until they accept or reply. Unread counts come from chat_reads.last_read_id. Blocks hide the blocked player's
 * messages from the blocker everywhere and refuse DMs both ways.
 */
import { normalizeLook, type Look } from '#lib/game/avatar.ts';
import { ABROAD_JOBS, NG_CITY_INFO, NG_JOBS, DESTS } from '#lib/game/config.ts';
import { channelAccess, channelKind, coarseLastSeen, dmChannel, dmIds, opens, parseStamps, peekBody, publicChannel, refusalText, unlockLine } from '#lib/game/chatRules.ts';
import { isNgCity, type City, type Phase, type PlayerState } from '#lib/game/types.ts';
import { CHANNELS, CHAT_LIMITS, PUBLIC_CHANNELS, type ChatError as ChatErrorBody, type ChatRefusal, type InboxData, type PeekData, type ProfileCard, type PublicChannel, type ThreadRow, type UnreadCounts, type WireMessage } from '#lib/sim/contract.ts';
import { db, sqlite } from './db/index.ts';
import { allow } from './ratelimit.ts';
import { notifyUser } from './push.ts';
import { VERIFIED_ONLY, insertFeed } from './players.ts';
import { cleanText } from './trust.ts';
import { BLOCKED_TEXT, blockedWordIn } from './moderation.ts';
import { lagosDate } from '#lib/game/money.ts';
import { isMinor } from '#lib/game/engine.ts';

export { dmChannel };
/** the pure gate (chatRules.ts), re-exported here as §8.2 lists it */
export { channelAccess };

/** a refusal with its code (contract ChatRefusal); `toBody()` is the wire shape, `status` the HTTP status */
export class ChatError extends Error {
	readonly code: ChatRefusal;
	readonly retryMs?: number;
	constructor(code: ChatRefusal, message: string, retryMs?: number) {
		super(message);
		this.name = 'ChatError';
		this.code = code;
		if (retryMs !== undefined) this.retryMs = retryMs;
	}
	get status(): 400 | 403 | 404 | 429 {
		return ({ locked: 403, verify: 403, blocked: 403, slow: 429, empty: 400, long: 400, notFound: 404, self: 400 } as const)[this.code];
	}
	toBody(): ChatErrorBody {
		return this.retryMs !== undefined ? { error: this.message, code: this.code, retryMs: this.retryMs } : { error: this.message, code: this.code };
	}
}

// ---------------------------------------------------------------- small lookups

interface PlayerLite {
	id: number;
	userId: number;
	handle: string;
	city: City;
	stamps: string;
	lastTickAt: number;
}
const qPlayer = sqlite.prepare('SELECT id, user_id AS userId, handle, city, stamps, last_tick_at AS lastTickAt FROM players WHERE id = ?');
const qPlayerByHandle = sqlite.prepare('SELECT id, user_id AS userId, handle, city, stamps, last_tick_at AS lastTickAt FROM players WHERE lower(handle) = lower(?)');
const qState = sqlite.prepare('SELECT state FROM players WHERE id = ?');
const qSquadOf = sqlite.prepare('SELECT s.id AS id, s.name AS name, s.code AS code FROM squad_members m JOIN squads s ON s.id = m.squad_id WHERE m.player_id = ?');
const qVerified = sqlite.prepare('SELECT verified FROM users WHERE id = ?');
const player = (id: number) => qPlayer.get(id) as PlayerLite | undefined;
const playerByHandle = (h: string) => qPlayerByHandle.get(String(h).replace(/^@/, '').slice(0, 40)) as PlayerLite | undefined;
const squadOf = (playerId: number) => qSquadOf.get(playerId) as { id: number; name: string; code: string } | undefined;
const stampsOf = (playerId: number) => parseStamps(player(playerId)?.stamps);
/** a player's state, read without a tick (for looks, partner, job): never saved from here */
function stateOf(playerId: number): PlayerState | null {
	const r = qState.get(playerId) as { state: string } | undefined;
	if (!r) return null;
	try {
		return JSON.parse(r.state) as PlayerState;
	} catch {
		return null;
	}
}
const lookOf = (s: Pick<PlayerState, 'avatar'> | null): Look | null => (s ? normalizeLook(s.avatar as Partial<Look> | undefined) : null);
/** posting in naija and diaspora needs a verified email, in production only */
export const canPostVerified = (user: { verified: boolean }) => !VERIFIED_ONLY || !!user.verified;
export function userVerified(userId: number): boolean {
	if (!VERIFIED_ONLY) return true;
	return (qVerified.get(userId) as { verified: number } | undefined)?.verified === 1;
}

// ---------------------------------------------------------------- blocks

const qBlocked = sqlite.prepare('SELECT 1 FROM blocks WHERE (player_id = ? AND blocked_id = ?) OR (player_id = ? AND blocked_id = ?) LIMIT 1');
const qIBlocked = sqlite.prepare('SELECT 1 FROM blocks WHERE player_id = ? AND blocked_id = ? LIMIT 1');
const qBlockedUsers = sqlite.prepare('SELECT p.user_id AS userId FROM blocks b JOIN players p ON p.id = b.blocked_id WHERE b.player_id = ?');
/** either one blocked the other */
export function blockedEither(a: number, b: number): boolean {
	return !!qBlocked.get(a, b, b, a);
}
/** user ids whose messages this player does not see (the players they blocked) */
function hiddenUsers(playerId: number): Set<number> {
	return new Set((qBlockedUsers.all(playerId) as { userId: number }[]).map((r) => r.userId));
}
export function setBlock(playerId: number, otherId: number, on: boolean): void {
	if (playerId === otherId) throw new ChatError('self', refusalText('self'));
	if (on) sqlite.prepare('INSERT OR IGNORE INTO blocks (player_id, blocked_id, at) VALUES (?, ?, ?)').run(playerId, otherId, Date.now());
	else sqlite.prepare('DELETE FROM blocks WHERE player_id = ? AND blocked_id = ?').run(playerId, otherId);
}
const qBlockedEither = sqlite.prepare(
	'SELECT p.user_id AS userId FROM blocks b JOIN players p ON p.id = b.blocked_id WHERE b.player_id = ? UNION SELECT p.user_id AS userId FROM blocks b JOIN players p ON p.id = b.player_id WHERE b.blocked_id = ?'
);
/** accounts on either side of a block with this player (place chats hide both ways, PLACE-CHAT-SPEC §7.8): by account, as place rows carry it */
export function blockedEitherUserIds(playerId: number): Set<number> {
	return new Set((qBlockedEither.all(playerId, playerId) as { userId: number }[]).map((r) => r.userId));
}

// ---------------------------------------------------------------- mute a person (PLACE-CHAT-SPEC §3.7, §7.8)

// The muter stops seeing that person's messages and voice notes in rooms, squads and place chats; DMs still work (that is
// what Block is for); the muted person is not told. Rows are player ids (moved on a new life like blocks); filters map them
// to accounts through players.user_id, because messages and place rows carry the account.
const qMutedUsers = sqlite.prepare('SELECT p.user_id AS userId FROM chat_mutes m JOIN players p ON p.id = m.muted_id WHERE m.player_id = ?');
/** accounts this player muted */
export function mutedUserIds(playerId: number): Set<number> {
	return new Set((qMutedUsers.all(playerId) as { userId: number }[]).map((r) => r.userId));
}
export function setMutePlayer(playerId: number, otherId: number, on: boolean): void {
	if (playerId === otherId) throw new ChatError('self', refusalText('self'));
	if (on) sqlite.prepare('INSERT OR IGNORE INTO chat_mutes (player_id, muted_id, at) VALUES (?, ?, ?)').run(playerId, otherId, Date.now());
	else sqlite.prepare('DELETE FROM chat_mutes WHERE player_id = ? AND muted_id = ?').run(playerId, otherId);
}
/** the current handles of the people this player muted, newest first (a muted person's new life shows its new handle) */
export function mutedHandles(playerId: number): string[] {
	return (sqlite.prepare('SELECT p.handle AS handle FROM chat_mutes m JOIN players p ON p.id = m.muted_id WHERE m.player_id = ? ORDER BY m.at DESC LIMIT 500').all(playerId) as { handle: string }[]).map((r) => r.handle);
}

// ---------------------------------------------------------------- bans (PLACE-CHAT-SPEC §7.5, §7.8)

const qChatBan = sqlite.prepare(
	"SELECT until FROM chat_bans WHERE user_id = ? AND scope = 'chat' AND lifted_at IS NULL AND (until IS NULL OR until > ?) ORDER BY (until IS NULL) DESC, until DESC LIMIT 1"
);
/** an active `chat` ban (no posting anywhere): its end (null: until a moderator lifts it), or undefined when there is none */
export function chatBanUntil(userId: number, now: number): number | null | undefined {
	const r = qChatBan.get(userId, now) as { until: number | null } | undefined;
	return r ? r.until : undefined;
}
/** when a ban ends, in the game's words ("Wed 15 Oct, 06:20", Lagos time, as place chats say it), or "a moderator lifts it" */
export const banUntilText = (until: number | null): string => (until === null ? 'a moderator lifts it' : lagosDate(until));

// ---------------------------------------------------------------- read state

interface ReadRow {
	lastReadId: number;
	state: 'ok' | 'request' | 'archived';
	muted: number;
}
const qRead = sqlite.prepare('SELECT last_read_id AS lastReadId, state, muted FROM chat_reads WHERE player_id = ? AND channel = ?');
const readRow = (playerId: number, channel: string): ReadRow | undefined => qRead.get(playerId, channel) as ReadRow | undefined;
const upsertRead = sqlite.prepare(
	`INSERT INTO chat_reads (player_id, channel, last_read_id, state, muted, updated_at) VALUES (@p, @c, @id, @state, 0, @now)
	 ON CONFLICT (player_id, channel) DO UPDATE SET last_read_id = max(last_read_id, @id), state = coalesce(@setState, state), updated_at = @now`
);
function touchRead(playerId: number, channel: string, id: number, setState: 'ok' | 'request' | 'archived' | null, insertState: 'ok' | 'request' | 'archived' = 'ok') {
	upsertRead.run({ p: playerId, c: channel, id, state: setState ?? insertState, setState, now: Date.now() });
}
const qMaxId = sqlite.prepare('SELECT max(id) AS id FROM messages WHERE channel = ?');
const qUnread = sqlite.prepare('SELECT count(*) AS n FROM (SELECT 1 FROM messages WHERE channel = ? AND id > ? AND user_id != ? AND at >= ? LIMIT 100)');
/** unread in a channel for this player (messages by others after their last read, and since they joined), capped at 99 */
function unreadIn(channel: string, lastReadId: number, myUserId: number, since = 0): number {
	return Math.min(99, (qUnread.get(channel, lastReadId, myUserId, since) as { n: number }).n);
}

// A DM channel is real once a message started it (a dm_threads row). Read marks, mutes and accept/delete write a
// chat_reads row, so they need a real thread: otherwise anyone could mint rows for dm:<me>:<any number> (audit GROW-3).
const qThreadExists = sqlite.prepare('SELECT 1 FROM dm_threads WHERE channel = ?');
const realThread = (c: string) => !dmIds(c) || !!qThreadExists.get(c);

/** posting `id` and newer as read (never backwards, never past the newest message) */
export function markRead(playerId: number, channel: string, id: number): void {
	const c = canonical(channel);
	if (!c || !realThread(c) || !Number.isSafeInteger(id) || id < 0) return;
	const max = (qMaxId.get(c) as { id: number | null }).id ?? 0;
	touchRead(playerId, c, Math.min(id, max), null);
}
/** accept a request (ok) or delete it (archived): an explicit POST (/api/chat/accept) only, never a page load */
export function setState(playerId: number, channel: string, state: 'ok' | 'archived'): void {
	const c = canonical(channel);
	if (!c || !dmIds(c) || !realThread(c)) return;
	sqlite
		.prepare(`INSERT INTO chat_reads (player_id, channel, last_read_id, state, muted, updated_at) VALUES (?, ?, 0, ?, 0, ?) ON CONFLICT (player_id, channel) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`)
		.run(playerId, c, state, Date.now());
}
export function setMute(playerId: number, channel: string, on: boolean): void {
	const c = canonical(channel);
	if (!c || !realThread(c)) return;
	sqlite
		.prepare(`INSERT INTO chat_reads (player_id, channel, last_read_id, state, muted, updated_at) VALUES (?, ?, 0, 'ok', ?, ?) ON CONFLICT (player_id, channel) DO UPDATE SET muted = excluded.muted, updated_at = excluded.updated_at`)
		.run(playerId, c, on ? 1 : 0, Date.now());
}

// ---------------------------------------------------------------- gates

/**
 * The stored channel name: public keys after the alias ('global' → 'naija'); squads and DMs rebuilt from their numbers
 * (one spelling per thread: 'dm:01:2' is refused by channelKind, and a DM is always dmChannel(a, b)); null if malformed.
 */
export function canonical(channel: string): string | null {
	const pub = publicChannel(channel);
	if (pub) return pub;
	const ids = dmIds(channel);
	if (ids) return dmChannel(ids[0], ids[1]);
	return channelKind(channel) === 'squad' ? `squad:${Number(channel.slice('squad:'.length))}` : null;
}
const lockedText = (channel: string) => {
	const pub = publicChannel(channel);
	if (pub) return refusalText('locked', { unlock: unlockLine(pub) });
	if (channelKind(channel) === 'squad') return refusalText('locked', { unlock: 'That squad is not yours. 👥' });
	return refusalText('locked', { unlock: 'That chat is not yours.' });
};
/** can this player read this channel? null, or why not (SIM-SPEC §5.2: enforced on every read) */
export function canRead(playerId: number, channel: string): ChatRefusal | null {
	const pub = publicChannel(channel);
	if (pub) return opens(stampsOf(playerId), pub) ? null : 'locked';
	const kind = channelKind(channel);
	if (kind === 'squad') {
		const sq = squadOf(playerId);
		return sq && channel === `squad:${sq.id}` ? null : 'locked';
	}
	if (kind === 'dm') {
		const ids = dmIds(channel)!;
		if (!ids.includes(playerId)) return 'locked';
		// the other end must be a real player (audit GROW-3: no threads with made-up ids)
		return player(ids[0] === playerId ? ids[1] : ids[0]) ? null : 'notFound';
	}
	return 'locked';
}
/**
 * Can this player write their own read mark, mute or request answer for this channel? Read rights, and for a DM a real
 * thread (someone has written in it). null, or the ChatError to send. The routes /api/chat/read, mute and accept use it.
 */
export function markGate(playerId: number, channel: string): ChatError | null {
	const c = canonical(channel);
	if (!c) return refusal('locked', channel, playerId);
	const why = canRead(playerId, c);
	if (why) return refusal(why, c, playerId);
	if (!realThread(c)) return new ChatError('notFound', 'No chat here yet. Say hi first.');
	return null;
}

// Squad history starts when you join (audit AUTHZ-1): a new member, or one who comes back, sees and counts only the
// messages from their own squad_members.joined_at on. Public rooms and DMs: everything (0).
const qJoinedAt = sqlite.prepare('SELECT joined_at AS joinedAt FROM squad_members WHERE player_id = ? AND squad_id = ?');
function historyFrom(playerId: number, channel: string): number {
	if (channelKind(channel) !== 'squad') return 0;
	const r = qJoinedAt.get(playerId, Number(channel.slice('squad:'.length))) as { joinedAt: number } | undefined;
	return r ? r.joinedAt : Number.MAX_SAFE_INTEGER;
}
/** can this player post here? read rights, the verified email for naija and diaspora, and no block on a DM */
export function canPost(user: { id: number; verified: boolean }, playerId: number, channel: string): ChatRefusal | null {
	const read = canRead(playerId, channel);
	if (read) return read;
	const pub = publicChannel(channel);
	if (pub) return channelAccess(stampsOf(playerId), pub, canPostVerified(user)).post;
	const ids = dmIds(channel);
	if (ids) {
		const other = ids[0] === playerId ? ids[1] : ids[0];
		if (!player(other)) return 'notFound';
		if (blockedEither(playerId, other)) return 'blocked';
	}
	return null;
}
/** the refusal as a ChatError with its copy */
export function refusal(code: ChatRefusal, channel: string, playerId?: number): ChatError {
	if (code === 'locked') return new ChatError(code, lockedText(channel));
	if (code === 'blocked' || code === 'notFound') {
		const ids = dmIds(channel);
		const other = ids && playerId !== undefined ? player(ids[0] === playerId ? ids[1] : ids[0]) : undefined;
		return new ChatError(code, refusalText(code, { handle: other?.handle ?? 'them' }));
	}
	return new ChatError(code, refusalText(code));
}

// ---------------------------------------------------------------- messages

interface MsgRow {
	id: number;
	userId: number;
	handle: string;
	channel: string;
	body: string;
	at: number;
	kind: string | null;
	meta: string | null;
}
const COLS = 'id, user_id AS userId, handle, channel, body, at, kind, meta';
const looksCache = sqlite.prepare("SELECT lower(handle) AS h, state FROM players WHERE lower(handle) IN (SELECT value FROM json_each(?))");
/** looks for a set of handles (lower-case keys), one query */
function looksFor(handles: string[]): Record<string, Look> {
	const uniq = [...new Set(handles.filter(Boolean).map((h) => h.toLowerCase()))].slice(0, 200);
	if (!uniq.length) return {};
	const out: Record<string, Look> = {};
	for (const r of looksCache.all(JSON.stringify(uniq)) as { h: string; state: string }[]) {
		try {
			out[r.h] = normalizeLook((JSON.parse(r.state) as { avatar?: Partial<Look> }).avatar);
		} catch {
			/* a bad row: no portrait */
		}
	}
	return out;
}
function toWire(rows: MsgRow[], withLooks = true): WireMessage[] {
	const looks = withLooks ? looksFor(rows.map((r) => r.handle)) : {};
	return rows.map((r) => {
		let meta: WireMessage['meta'] = null;
		if (r.meta) {
			try {
				const m = JSON.parse(r.meta) as Record<string, unknown>;
				meta = { ...(typeof m.code === 'string' ? { code: m.code } : {}), ...(typeof m.squad === 'string' ? { squad: m.squad } : {}) };
			} catch {
				meta = null;
			}
		}
		return { id: r.id, channel: r.channel === 'global' ? 'naija' : r.channel, userId: r.userId, handle: r.handle, body: r.body, at: r.at, kind: r.kind === 'squadInvite' ? 'squadInvite' : 'text', meta, look: looks[r.handle.toLowerCase()] ?? null };
	});
}

/**
 * A thread's messages, oldest first: the newest `limit` (≤ 60), or those after `after`, or the `limit` before `before`.
 * The caller checks canRead. Messages from players this one blocked are left out, and so are a squad's messages from
 * before this player joined it.
 */
export function threadMessages(playerId: number, channel: string, o: { after?: number; before?: number; limit?: number } = {}): WireMessage[] {
	const c = canonical(channel);
	if (!c) return [];
	const limit = Math.max(1, Math.min(CHAT_LIMITS.page, Math.floor(o.limit ?? CHAT_LIMITS.page) || CHAT_LIMITS.page));
	// a squad member's history starts when they joined (historyFrom); 0 for rooms and DMs
	const from = historyFrom(playerId, c);
	let rows: MsgRow[];
	if (o.after !== undefined && o.after > 0) rows = sqlite.prepare(`SELECT ${COLS} FROM messages WHERE channel = ? AND id > ? AND at >= ? ORDER BY id ASC LIMIT ?`).all(c, Math.floor(o.after), from, limit) as MsgRow[];
	else if (o.before !== undefined && o.before > 0) rows = (sqlite.prepare(`SELECT ${COLS} FROM messages WHERE channel = ? AND id < ? AND at >= ? ORDER BY id DESC LIMIT ?`).all(c, Math.floor(o.before), from, limit) as MsgRow[]).reverse();
	else rows = (sqlite.prepare(`SELECT ${COLS} FROM messages WHERE channel = ? AND at >= ? ORDER BY id DESC LIMIT ?`).all(c, from, limit) as MsgRow[]).reverse();
	const hidden = hiddenUsers(playerId);
	// muted people are left out of rooms and squads too, never out of a DM (PLACE-CHAT-SPEC §7.8)
	if (!dmIds(c)) for (const u of mutedUserIds(playerId)) hidden.add(u);
	return toWire(hidden.size ? rows.filter((r) => !hidden.has(r.userId)) : rows);
}

const insMsg = sqlite.prepare('INSERT INTO messages (user_id, handle, channel, body, at, kind, meta) VALUES (?, ?, ?, ?, ?, ?, ?)');
const qThread = sqlite.prepare('SELECT channel, a_id AS aId, b_id AS bId, started_by AS startedBy FROM dm_threads WHERE channel = ?');
const insThread = sqlite.prepare('INSERT INTO dm_threads (channel, a_id, b_id, started_by, last_id, last_at, last_from, last_body) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
const updThread = sqlite.prepare('UPDATE dm_threads SET last_id = ?, last_at = ?, last_from = ?, last_body = ? WHERE channel = ?');

/**
 * Messages stored before posts were cleaned (INJ-6): bidi controls and invisible characters out of what is still on show,
 * once per boot. Only rows with a character outside printable ASCII are read, so this stays cheap.
 */
function scrubStoredChat() {
	const fix = (sel: string, upd: string) => {
		const rows = sqlite.prepare(sel).all() as { k: number | string; v: string }[];
		const up = sqlite.prepare(upd);
		for (const r of rows) {
			const c = cleanText(r.v);
			if (c !== r.v) up.run(c.trim() || '…', r.k);
		}
	};
	sqlite.transaction(() => {
		fix("SELECT id AS k, body AS v FROM messages WHERE body GLOB '*[^ -~]*'", 'UPDATE messages SET body = ? WHERE id = ?');
		fix("SELECT channel AS k, last_body AS v FROM dm_threads WHERE last_body GLOB '*[^ -~]*'", 'UPDATE dm_threads SET last_body = ? WHERE channel = ?');
	})();
}
try {
	scrubStoredChat();
} catch (e) {
	console.warn(`[chat] stored-text scrub skipped: ${(e as Error).message}`);
}

const qAdultAt = sqlite.prepare("SELECT json_extract(state, '$.cooldowns.adultAt') AS a FROM players WHERE id = ?");
/** answered the age question as under 18 (engine isMinor), read without parsing the whole state */
function minor(playerId: number, now: number): boolean {
	const a = (qAdultAt.get(playerId) as { a: number | null } | undefined)?.a;
	return typeof a === 'number' && isMinor({ cooldowns: { adultAt: a } } as unknown as PlayerState, now);
}

/** is the other one someone you already know: your partner, or in your squad? (a first DM from them is not a request) */
function knows(recipientId: number, senderId: number): boolean {
	const a = squadOf(recipientId);
	const b = squadOf(senderId);
	if (a && b && a.id === b.id) return true;
	const r = stateOf(recipientId);
	const s = player(senderId);
	return !!(r?.partner && s && r.partner.handle.toLowerCase() === s.handle.toLowerCase());
}

/**
 * Posts a message (SIM-SPEC §5.2, §6.3, §8.2): checks the body, the gate and the rate limits (rooms 0.5/s burst 3, DMs 1/s
 * burst 4, 10 new DM conversations a day), writes it, keeps dm_threads and both players' chat_reads, and tells the recipient
 * of a DM (push and a feed line) only when their side is an accepted conversation. Throws ChatError.
 */
export function postMessage(user: { id: number; handle: string; verified: boolean }, playerId: number, channel: string, body: string, kind: 'text' | 'squadInvite' = 'text', meta?: Record<string, string>): WireMessage {
	// bidi controls and invisible characters out (INJ-6), as gist, notes and squad names already do
	const text = cleanText(String(body ?? '')).replace(/\r\n?/g, '\n').trim();
	if (!text) throw new ChatError('empty', refusalText('empty'));
	if (text.length > CHAT_LIMITS.body) throw new ChatError('long', refusalText('long'));
	const c = canonical(channel);
	if (!c) throw refusal('locked', channel, playerId);
	const why = canPost(user, playerId, c);
	if (why) throw refusal(why, c, playerId);
	const ids = dmIds(c);
	const now = Date.now();
	// Wave 0.3 (owner default): an account that answered the age question as under 18 does not chat, and nobody DMs it
	if (minor(playerId, now)) throw new ChatError('locked', 'Chat opens at 18. Everything else in Japa is yours.');
	if (ids && minor(ids[0] === playerId ? ids[1] : ids[0], now)) throw refusal('blocked', c, playerId);
	// a moderator's `chat` ban stops posting everywhere: rooms, squads and DMs (PLACE-CHAT-SPEC §7.8). The contract has no
	// `banned` code, and refusal('locked')'s stock text would be wrong, so the text is set here.
	const ban = chatBanUntil(user.id, now);
	if (ban !== undefined) throw new ChatError('locked', `You can't post in chats until ${banUntilText(ban)}.`);
	let thread = ids ? (qThread.get(c) as { startedBy: number } | undefined) : undefined;
	// rate limits: one bucket for rooms and squads, one for DMs, and new conversations a day
	if (ids) {
		if (!allow(`chatdm:${user.id}`, 1, 4)) throw new ChatError('slow', refusalText('slow', { s: 1 }), 1000);
		if (!thread && !allow(`chatnew:${user.id}`, 10 / 86_400, 10)) throw new ChatError('slow', 'Ten new chats a day. Say hi in Naija instead. 🙂', 3_600_000);
	} else if (!allow(`chatroom:${user.id}`, 0.5, 3)) throw new ChatError('slow', refusalText('slow', { s: 2 }), 2000);
	// the owner's blocked words (/admin/moderation, src/lib/server/moderation.ts), read from the database on every post and applied
	// beside the cleaning, the length cap and the gates above, never instead of them. After the rate limits, so a refused line still
	// spends a token: nobody can probe the list faster than they can chat. An invite's text is the server's own.
	if (kind === 'text' && blockedWordIn(text)) throw new ChatError('empty', BLOCKED_TEXT);
	const metaJson = meta ? JSON.stringify(meta) : null;
	const id = Number(insMsg.run(user.id, user.handle, c, text, now, kind, metaJson).lastInsertRowid);
	// the sender has read their own message; a reply accepts a request
	touchRead(playerId, c, id, 'ok');
	if (ids) {
		const other = ids[0] === playerId ? ids[1] : ids[0];
		const isNew = !thread;
		if (thread) updThread.run(id, now, playerId, text.slice(0, 240), c);
		else {
			insThread.run(c, ids[0], ids[1], playerId, id, now, playerId, text.slice(0, 240));
			thread = { startedBy: playerId };
		}
		const theirs = readRow(other, c);
		let state: ReadRow['state'] = theirs?.state ?? 'ok';
		if (!theirs) {
			state = isNew && !knows(other, playerId) ? 'request' : 'ok';
			touchRead(other, c, 0, null, state);
		}
		if (state === 'ok' && !theirs?.muted) {
			const o = player(other);
			if (o) {
				const line = kind === 'squadInvite' ? `👥 @${user.handle} invited you to ${meta?.squad ?? 'their squad'}.` : `📩 @${user.handle}: "${text.slice(0, 60)}${text.length > 60 ? '…' : ''}"`;
				// the one feed writer (GROW-4): it trims this player's feed and wakes the hourly sweep
				insertFeed(db, other, [{ kind: 'event', text: line }], now);
				void notifyUser(o.userId, { title: `@${user.handle}`, body: text.slice(0, 100), url: `/play/dm/${user.handle}` });
			}
		}
	}
	// retention: the 500 newest per channel
	if (Math.random() < 0.02) sqlite.prepare('DELETE FROM messages WHERE channel = ? AND id NOT IN (SELECT id FROM messages WHERE channel = ? ORDER BY id DESC LIMIT 500)').run(c, c);
	const row = sqlite.prepare(`SELECT ${COLS} FROM messages WHERE id = ?`).get(id) as MsgRow;
	return toWire([row])[0];
}

// ---------------------------------------------------------------- inbox and badges

interface DmRow {
	channel: string;
	aId: number;
	bId: number;
	startedBy: number;
	lastId: number;
	lastAt: number;
	lastFrom: number;
	lastBody: string;
	lastReadId: number | null;
	state: 'ok' | 'request' | 'archived' | null;
	muted: number | null;
}
const qDms = sqlite.prepare(
	`SELECT t.channel AS channel, t.a_id AS aId, t.b_id AS bId, t.started_by AS startedBy, t.last_id AS lastId, t.last_at AS lastAt, t.last_from AS lastFrom, t.last_body AS lastBody,
	        r.last_read_id AS lastReadId, r.state AS state, r.muted AS muted
	 FROM dm_threads t LEFT JOIN chat_reads r ON r.player_id = @me AND r.channel = t.channel
	 WHERE (t.a_id = @me OR t.b_id = @me)
	   AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.player_id = @me AND b.blocked_id = (CASE WHEN t.a_id = @me THEN t.b_id ELSE t.a_id END)) OR (b.blocked_id = @me AND b.player_id = (CASE WHEN t.a_id = @me THEN t.b_id ELSE t.a_id END)))
	 ORDER BY t.last_at DESC LIMIT 200`
);
const dmsOf = (me: number) => qDms.all({ me }) as DmRow[];
const unreadDm = (d: DmRow, myUserId: number, me: number) => (d.lastFrom === me || d.lastId <= (d.lastReadId ?? 0) ? 0 : unreadIn(d.channel, d.lastReadId ?? 0, myUserId));

/** the nav badge: DM unread (accepted, not muted) + squad unread; requests counted apart; public rooms never add */
export function unreadCounts(playerId: number): UnreadCounts {
	const me = player(playerId);
	if (!me) return { dm: 0, squad: 0, requests: 0, total: 0 };
	let dm = 0;
	let requests = 0;
	for (const d of dmsOf(playerId)) {
		const st = d.state ?? 'ok';
		if (st === 'request') requests++;
		else if (st === 'ok' && !d.muted) dm += unreadDm(d, me.userId, playerId);
	}
	let squad = 0;
	const sq = squadOf(playerId);
	if (sq) {
		const c = `squad:${sq.id}`;
		const r = readRow(playerId, c);
		if (!r?.muted) squad = unreadIn(c, r?.lastReadId ?? 0, me.userId, historyFrom(playerId, c));
	}
	dm = Math.min(99, dm);
	return { dm, squad, requests, total: Math.min(99, dm + squad) };
}

const qLast = sqlite.prepare(`SELECT ${COLS} FROM messages WHERE channel = ? AND at >= ? ORDER BY id DESC LIMIT 1`);
const lastOf = (c: string, myUserId: number, from = 0): ThreadRow['last'] => {
	const m = qLast.get(c, from) as MsgRow | undefined;
	return m ? { handle: m.handle, body: m.body.slice(0, 120), at: m.at, mine: m.userId === myUserId } : null;
};

/** Requests, Chats (DMs and the squad, newest first) and Rooms (every public room, locked ones included) */
export function inbox(playerId: number): InboxData {
	const me = player(playerId);
	const unread = unreadCounts(playerId);
	if (!me) return { requests: [], chats: [], rooms: [], unread };
	const dms = dmsOf(playerId).filter((d) => (d.state ?? 'ok') !== 'archived');
	const otherIds = dms.map((d) => (d.aId === playerId ? d.bId : d.aId));
	const others = new Map<number, PlayerLite>();
	for (const id of otherIds) {
		const o = player(id);
		if (o) others.set(id, o);
	}
	const looks = looksFor([...others.values()].map((o) => o.handle));
	const requests: ThreadRow[] = [];
	const chats: ThreadRow[] = [];
	for (const d of dms) {
		const oid = d.aId === playerId ? d.bId : d.aId;
		const o = others.get(oid);
		if (!o) continue;
		const st = d.state ?? 'ok';
		const row: ThreadRow = {
			channel: d.channel,
			kind: 'dm',
			title: `@${o.handle}`,
			locked: false,
			unread: st === 'ok' ? unreadDm(d, me.userId, playerId) : 0,
			muted: !!d.muted,
			state: st,
			last: { handle: d.lastFrom === playerId ? me.handle : o.handle, body: d.lastBody.slice(0, 120), at: d.lastAt, mine: d.lastFrom === playerId },
			other: { handle: o.handle, look: looks[o.handle.toLowerCase()] ?? null, city: o.city }
		};
		(st === 'request' ? requests : chats).push(row);
	}
	const sq = squadOf(playerId);
	if (sq) {
		const c = `squad:${sq.id}`;
		const r = readRow(playerId, c);
		const from = historyFrom(playerId, c);
		chats.push({ channel: c, kind: 'squad', title: sq.name, emoji: '👥', locked: false, unread: unreadIn(c, r?.lastReadId ?? 0, me.userId, from), muted: !!r?.muted, state: 'ok', last: lastOf(c, me.userId, from) });
	}
	chats.sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0));
	const stamps = parseStamps(me.stamps);
	const rooms: ThreadRow[] = PUBLIC_CHANNELS.map((k) => {
		const def = CHANNELS[k];
		const locked = !opens(stamps, k);
		const r = locked ? undefined : readRow(playerId, k);
		const row: ThreadRow = { channel: k, kind: 'public', title: def.name, emoji: def.emoji, locked, unread: locked ? 0 : unreadIn(k, r?.lastReadId ?? 0, me.userId), muted: !!r?.muted, state: 'ok', last: locked ? null : lastOf(k, me.userId) };
		if (locked) row.unlock = unlockLine(k);
		return row;
	});
	return { requests, chats, rooms, unread };
}

/**
 * A locked room's peek (SIM-SPEC §5.2): the 3 newest messages, bodies cut to 60 characters on a word, handles, no looks.
 * With `viewerId`, messages from players the viewer blocked are left out, as in every other view (audit AUTHZ-8).
 */
export function peek(channel: PublicChannel, viewerId?: number): PeekData {
	const def = CHANNELS[channel];
	const hidden = viewerId !== undefined ? hiddenUsers(viewerId) : new Set<number>();
	// and the people the viewer muted (PLACE-CHAT-SPEC §7.8)
	if (viewerId !== undefined) for (const u of mutedUserIds(viewerId)) hidden.add(u);
	const want = CHAT_LIMITS.peek;
	const rows = (sqlite.prepare(`SELECT ${COLS} FROM messages WHERE channel = ? ORDER BY id DESC LIMIT ?`).all(channel, hidden.size ? want * 8 : want) as MsgRow[])
		.filter((r) => !hidden.has(r.userId))
		.slice(0, want)
		.reverse();
	return { channel, name: def.name, emoji: def.emoji, unlock: unlockLine(channel), messages: rows.map((r) => ({ handle: r.handle, body: peekBody(r.body), at: r.at })) };
}

// ---------------------------------------------------------------- reports, profiles, search, people

const qReportMsg = sqlite.prepare('SELECT channel, user_id AS userId, at FROM messages WHERE id = ?');
/**
 * A chat report for a moderator. The message is attached only when the reported player wrote it and the reporter can
 * read it (their own room, squad since they joined, or DM): otherwise the report is kept without it, so nobody can pin a
 * message on the wrong player or pull other people's private DMs into the queue (audit INJ-4).
 */
export function reportChat(reporterId: number, targetId: number, reason: string, messageId?: number): void {
	let channel: string | null = null;
	let mid: number | null = null;
	if (messageId !== undefined && Number.isSafeInteger(messageId) && messageId > 0) {
		const m = qReportMsg.get(messageId) as { channel: string; userId: number; at: number } | undefined;
		const target = player(targetId);
		const c = m ? canonical(m.channel) : null;
		if (m && c && target && m.userId === target.userId && canRead(reporterId, c) === null && m.at >= historyFrom(reporterId, c)) {
			mid = messageId;
			channel = c;
		}
	}
	sqlite.prepare('INSERT INTO chat_reports (reporter_id, target_id, message_id, channel, reason, at) VALUES (?, ?, ?, ?, ?, ?)').run(reporterId, targetId, mid, channel, reason.slice(0, 20), Date.now());
}

/** 'POS agent · Lagos', 'NHS nurse · London', 'Student · London', 'Returnee' */
export function statusLine(s: Pick<PlayerState, 'phase' | 'city' | 'job' | 'jobLevel' | 'status'>): string {
	const cityName = isNgCity(s.city) ? NG_CITY_INFO[s.city].name : (Object.values(DESTS).find((d) => d.city === s.city)?.cityName ?? s.city);
	if (s.phase === 'done') return 'Returnee';
	if (s.phase === 'ng') {
		const job = s.job && Object.hasOwn(NG_JOBS, s.job) ? NG_JOBS[s.job] : null;
		const title = job ? (job.levels[Math.min(Math.max(s.jobLevel ?? 1, 1), 5) - 1]?.title ?? job.name) : 'Hustling';
		return `${title} · ${cityName}`;
	}
	if (s.status === 'student') return `Student · ${cityName}`;
	const fam = s.job && Object.hasOwn(NG_JOBS, s.job) ? (NG_JOBS[s.job].exportAs ?? s.job) : null;
	const career = fam ? ABROAD_JOBS[s.city]?.[fam] : undefined;
	return `${career?.name ?? "Japa'd"} · ${cityName}`;
}

/** what the profile sheet shows about `handle` to this viewer; null when nobody has that handle */
export function profileCard(viewerId: number, handle: string): ProfileCard | null {
	const o = playerByHandle(handle);
	if (!o) return null;
	const s = stateOf(o.id);
	if (!s) return null;
	const me = o.id === viewerId;
	const iBlocked = !me && !!qIBlocked.get(viewerId, o.id);
	const either = !me && blockedEither(viewerId, o.id);
	const mySq = squadOf(viewerId);
	const theirSq = squadOf(o.id);
	return {
		handle: o.handle,
		look: lookOf(s),
		city: o.city,
		phase: s.phase as Phase,
		status: statusLine(s),
		partner: s.partner?.handle ?? null,
		squad: theirSq?.name ?? null,
		me,
		blocked: iBlocked,
		canDm: !me && !either,
		canInvite: !me && !either && !!mySq && !theirSq,
		homeVisible: !s.hideHouses,
		lastSeen: either ? null : me ? o.lastTickAt : coarseLastSeen(o.lastTickAt)
	};
}

/** handles starting with q (≥ 2 characters), up to 8, not you and nobody either of you blocked */
export function searchPlayers(q: string, viewerId: number): { handle: string; look: Look | null; city: City }[] {
	const term = String(q ?? '').replace(/^@/, '').trim().toLowerCase().slice(0, 30);
	if (term.length < CHAT_LIMITS.searchMin) return [];
	// a range on lower(handle), not LIKE: it is served by the players_handle_lower index (DOS-5), where LIKE scanned every row
	const rows = sqlite
		.prepare(
			`SELECT p.id AS id, p.handle AS handle, p.city AS city, p.state AS state FROM players p
			 WHERE lower(p.handle) >= ? AND lower(p.handle) < ? AND p.id != ?
			   AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.player_id = ? AND b.blocked_id = p.id) OR (b.player_id = p.id AND b.blocked_id = ?))
			 ORDER BY (lower(p.handle) = ?) DESC, p.last_tick_at DESC LIMIT ?`
		)
		.all(term, `${term}\u{10FFFF}`, viewerId, viewerId, viewerId, term, CHAT_LIMITS.searchMax) as { id: number; handle: string; city: City; state: string }[];
	return rows.map((r) => {
		let look: Look | null = null;
		try {
			look = normalizeLook((JSON.parse(r.state) as { avatar?: Partial<Look> }).avatar);
		} catch {
			look = null;
		}
		return { handle: r.handle, look, city: r.city };
	});
}

const ACTIVE_MS = 10 * 60_000;
/**
 * Who may appear in a "here" list or count (PLACE-CHAT-SPEC §7.8): not a player who answered the age question as under 18
 * (adultAt still ahead) and not an account a moderator treats as under 18 (an active `underage` ban). Place chats send
 * adults to the busiest places, and a child's location should not be shown to strangers. `@now` is bound by the caller.
 * An unanswered account (no adultAt) is not a declared minor and stays in (coalesce keeps a missing value from turning the
 * whole test NULL).
 */
const NOT_A_MINOR = `NOT (coalesce(json_type(p.state, '$.cooldowns.adultAt'), '') IN ('integer', 'real') AND coalesce(json_extract(p.state, '$.cooldowns.adultAt'), 0) > @now)
	AND NOT EXISTS (SELECT 1 FROM chat_bans cb WHERE cb.user_id = p.user_id AND cb.reason = 'underage' AND cb.lifted_at IS NULL AND (cb.until IS NULL OR cb.until > @now))`;
/** players per place in this city, active in the last 10 minutes; declared minors and accounts treated as under 18 left out */
export function placeCounts(city: City): Record<string, number> {
	const now = Date.now();
	const rows = sqlite.prepare(`SELECT p.at AS at, count(*) AS n FROM players p WHERE p.city = @city AND p.last_tick_at > @since AND ${NOT_A_MINOR} GROUP BY p.at`).all({ city, since: now - ACTIVE_MS, now }) as { at: string; n: number }[];
	const out: Record<string, number> = {};
	for (const r of rows) out[r.at] = r.n;
	return out;
}
/**
 * Real players at this place now (active in the last 10 minutes), newest first. Nobody who blocked the viewer, or whom
 * the viewer blocked: a block must not let someone keep track of where the blocker is (audit AUTHZ-8). No declared minor
 * and no account treated as under 18 (PLACE-CHAT-SPEC §7.8).
 */
export function peopleAt(city: City, place: string, exceptPlayerId: number, limit = 6): { handle: string; look: Look | null }[] {
	const now = Date.now();
	const rows = sqlite
		.prepare(
			`SELECT p.handle AS handle, p.state AS state FROM players p
			 WHERE p.city = @city AND p.at = @place AND p.last_tick_at > @since AND p.id != @me
			   AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.player_id = p.id AND b.blocked_id = @me) OR (b.player_id = @me AND b.blocked_id = p.id))
			   AND ${NOT_A_MINOR}
			 ORDER BY p.last_tick_at DESC LIMIT @limit`
		)
		.all({ city, place, since: now - ACTIVE_MS, me: exceptPlayerId, now, limit: Math.max(1, Math.min(20, limit)) }) as { handle: string; state: string }[];
	return rows.map((r) => {
		let look: Look | null = null;
		try {
			look = normalizeLook((JSON.parse(r.state) as { avatar?: Partial<Look> }).avatar);
		} catch {
			look = null;
		}
		return { handle: r.handle, look };
	});
}

// ---------------------------------------------------------------- squads and DMs helpers for the routes

export { squadOf, playerByHandle as chatPlayerByHandle };
/** DM partners, newest first (the phone's Messages list): kept for one release, from dm_threads now */
export function dmPartners(playerId: number) {
	const out = dmsOf(playerId)
		.filter((d) => (d.state ?? 'ok') !== 'archived')
		.slice(0, 20)
		.map((d) => {
			const o = player(d.aId === playerId ? d.bId : d.aId);
			return { handle: o?.handle ?? '?', city: (o?.city ?? 'lagos') as City, at: d.lastAt };
		});
	const looks = looksFor(out.map((d) => d.handle));
	return out.map((d) => ({ ...d, look: looks[d.handle.toLowerCase()] ?? null }));
}
/** the old gate, kept for one release: can this player read this channel */
export const canUseChannel = (playerId: number, channel: string) => canRead(playerId, channel) === null;
/** old keys first ('global'), then the public rooms: kept for one release */
export { PUBLIC_CHANNELS };

/**
 * A new life (SIM-SPEC §8.1, §14 Q6): the old life's DM channels follow the person (rewritten to the new id, a < b kept, in
 * messages, dm_threads and chat_reads), blocks move both ways, read markers for rooms and the squad move, and the old
 * stamps are copied into the new life. Call inside the restart transaction.
 */
export function moveChatsToNewLife(oldId: number, newId: number, oldStamps: readonly City[]): void {
	const chans = (sqlite.prepare('SELECT channel FROM dm_threads WHERE a_id = ? OR b_id = ?').all(oldId, oldId) as { channel: string }[]).map((r) => r.channel);
	const extra = (sqlite.prepare("SELECT DISTINCT channel FROM messages WHERE channel LIKE 'dm:%' AND (channel LIKE ? OR channel LIKE ?)").all(`dm:${oldId}:%`, `dm:%:${oldId}`) as { channel: string }[]).map((r) => r.channel);
	for (const c of new Set([...chans, ...extra])) {
		const ids = dmIds(c);
		if (!ids || !ids.includes(oldId)) continue;
		const other = ids[0] === oldId ? ids[1] : ids[0];
		if (other === newId) continue;
		const nc = dmChannel(newId, other);
		const [na, nb] = dmIds(nc)!;
		sqlite.prepare('UPDATE messages SET channel = ? WHERE channel = ?').run(nc, c);
		sqlite.prepare('DELETE FROM dm_threads WHERE channel = ?').run(nc);
		sqlite
			.prepare('UPDATE dm_threads SET channel = ?, a_id = ?, b_id = ?, started_by = CASE WHEN started_by = ? THEN ? ELSE started_by END, last_from = CASE WHEN last_from = ? THEN ? ELSE last_from END WHERE channel = ?')
			.run(nc, na, nb, oldId, newId, oldId, newId, c);
		// only the two people in a DM have read rows for it: naming them keeps these two on the primary key instead of a
		// scan of the whole table for every thread (audit GROW-3)
		sqlite.prepare('DELETE FROM chat_reads WHERE player_id IN (?, ?) AND channel = ?').run(newId, other, nc);
		sqlite.prepare('UPDATE chat_reads SET channel = ?, player_id = CASE WHEN player_id = ? THEN ? ELSE player_id END WHERE player_id IN (?, ?) AND channel = ?').run(nc, oldId, newId, oldId, other, c);
	}
	sqlite.prepare("UPDATE OR IGNORE chat_reads SET player_id = ? WHERE player_id = ? AND channel NOT LIKE 'dm:%'").run(newId, oldId);
	sqlite.prepare('DELETE FROM chat_reads WHERE player_id = ?').run(oldId);
	sqlite.prepare('UPDATE OR IGNORE blocks SET player_id = ? WHERE player_id = ?').run(newId, oldId);
	sqlite.prepare('UPDATE OR IGNORE blocks SET blocked_id = ? WHERE blocked_id = ?').run(newId, oldId);
	sqlite.prepare('DELETE FROM blocks WHERE player_id = ? OR blocked_id = ?').run(oldId, oldId);
	// mutes move both ways like blocks (PLACE-CHAT-SPEC §7.8): yours follow you, and a muted person stays muted in their new life
	sqlite.prepare('UPDATE OR IGNORE chat_mutes SET player_id = ? WHERE player_id = ?').run(newId, oldId);
	sqlite.prepare('UPDATE OR IGNORE chat_mutes SET muted_id = ? WHERE muted_id = ?').run(newId, oldId);
	sqlite.prepare('DELETE FROM chat_mutes WHERE player_id = ? OR muted_id = ?').run(oldId, oldId);
	// the passport follows the person: the new life's stamps are the old ones plus its birth city
	const row = sqlite.prepare('SELECT state FROM players WHERE id = ?').get(newId) as { state: string } | undefined;
	if (!row) return;
	try {
		const s = JSON.parse(row.state) as PlayerState;
		const stamps: City[] = [...(oldStamps ?? [])];
		for (const c of s.stamps ?? []) if (!stamps.includes(c)) stamps.push(c);
		s.stamps = stamps;
		sqlite.prepare('UPDATE players SET state = ?, stamps = ? WHERE id = ?').run(JSON.stringify(s), stamps.join(','), newId);
	} catch {
		/* a bad row: the stamps backfill and withDefaults fill it */
	}
}

// ---------------------------------------------------------------- boot: one spelling per thread, no orphan read rows

/**
 * Once per server start, idempotent (audit AUTHZ-4, GROW-3). DM channels stored under a second spelling ('dm:01:2',
 * possible before channel names were strict) are merged into the canonical name in messages, dm_threads and chat_reads;
 * where a player has a read row under both, the canonical row's state and mute win, so a deleted request stays deleted.
 * Then chat_reads rows that point at nothing are dropped: a DM with no thread, a squad the player is not in, a name that
 * is not a channel. Nothing can make new ones: every read-row write now needs a real thread (markGate).
 */
export function tidyChatRows(): { merged: number; pruned: number } {
	let merged = 0;
	let pruned = 0;
	const odd = "(channel GLOB 'dm:0*' OR channel GLOB 'dm:*:0*' OR channel GLOB 'squad:0*')";
	const threadRow = sqlite.prepare('SELECT last_id AS lastId, last_at AS lastAt, last_from AS lastFrom, last_body AS lastBody FROM dm_threads WHERE channel = ?');
	sqlite.transaction(() => {
		const names = new Set<string>();
		for (const t of ['messages', 'dm_threads', 'chat_reads']) for (const r of sqlite.prepare(`SELECT DISTINCT channel FROM ${t} WHERE ${odd}`).all() as { channel: string }[]) names.add(r.channel);
		for (const bad of names) {
			const m = /^dm:(\d{1,12}):(\d{1,12})$/.exec(bad);
			const a = m ? Number(m[1]) : 0;
			const b = m ? Number(m[2]) : 0;
			if (!m || !(a > 0 && a < b)) {
				// not a DM between two possible ids (a padded squad name, dm:0:5): nothing was ever said in it
				pruned += sqlite.prepare('DELETE FROM chat_reads WHERE channel = ?').run(bad).changes;
				sqlite.prepare('DELETE FROM dm_threads WHERE channel = ?').run(bad);
				sqlite.prepare('DELETE FROM messages WHERE channel = ?').run(bad);
				continue;
			}
			const good = dmChannel(a, b);
			sqlite.prepare('UPDATE messages SET channel = ? WHERE channel = ?').run(good, bad);
			const bt = threadRow.get(bad) as { lastId: number; lastAt: number; lastFrom: number; lastBody: string } | undefined;
			const gt = threadRow.get(good) as { lastId: number } | undefined;
			if (bt && gt) {
				if (bt.lastId > gt.lastId) sqlite.prepare('UPDATE dm_threads SET last_id = ?, last_at = ?, last_from = ?, last_body = ? WHERE channel = ?').run(bt.lastId, bt.lastAt, bt.lastFrom, bt.lastBody, good);
				sqlite.prepare('DELETE FROM dm_threads WHERE channel = ?').run(bad);
			} else if (bt) sqlite.prepare('UPDATE dm_threads SET channel = ?, a_id = ?, b_id = ? WHERE channel = ?').run(good, a, b, bad);
			for (const r of sqlite.prepare('SELECT player_id AS p, last_read_id AS lr FROM chat_reads WHERE channel = ?').all(bad) as { p: number; lr: number }[]) {
				if (readRow(r.p, good)) {
					sqlite.prepare('UPDATE chat_reads SET last_read_id = max(last_read_id, ?) WHERE player_id = ? AND channel = ?').run(r.lr, r.p, good);
					sqlite.prepare('DELETE FROM chat_reads WHERE player_id = ? AND channel = ?').run(r.p, bad);
				} else sqlite.prepare('UPDATE chat_reads SET channel = ? WHERE player_id = ? AND channel = ?').run(good, r.p, bad);
			}
			merged++;
		}
		pruned += sqlite
			.prepare(
				`DELETE FROM chat_reads WHERE
				   (channel GLOB 'dm:*' AND NOT EXISTS (SELECT 1 FROM dm_threads t WHERE t.channel = chat_reads.channel))
				   OR (channel GLOB 'squad:*' AND NOT EXISTS (SELECT 1 FROM squad_members m WHERE m.player_id = chat_reads.player_id AND 'squad:' || m.squad_id = chat_reads.channel))
				   OR (channel NOT GLOB 'dm:*' AND channel NOT GLOB 'squad:*' AND channel NOT IN (SELECT value FROM json_each(?)))`
			)
			.run(JSON.stringify(PUBLIC_CHANNELS)).changes;
	})();
	return { merged, pruned };
}
try {
	const t = tidyChatRows();
	if (t.merged || t.pruned) console.log(`[chat] tidy: ${t.merged} misspelt DM channels merged, ${t.pruned} orphan read rows dropped`);
} catch (e) {
	console.error('[chat] tidy failed', e);
}
