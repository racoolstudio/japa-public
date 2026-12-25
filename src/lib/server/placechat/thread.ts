/**
 * Reading and writing a place chat (docs/PLACE-CHAT-SPEC.md §2.3-§2.6, §3.1, §3.3, §3.4, §5.3, §7.8, §7.9). WIRED LAYER:
 * the gates read japa.db (gates.ts); the messages live in the place store (store.ts). Presence is membership: a player
 * reads and posts only where `players.at` stands, and the thread GET names no place (the server answers for where the
 * player is). Blocks hide both ways, mutes hide one way, a reader's own reports hide for them; all by ACCOUNT (§2.7).
 */
import { sqlite } from '#lib/server/db/index.ts';
import { cleanText } from '#lib/server/trust.ts';
import { bump } from '#lib/server/db/metrics.ts';
import { normalizeLook, type Look } from '#lib/game/avatar.ts';
import { LAGOS_UTC_OFFSET_MS, NPCS, openAt } from '#lib/game/config.ts';
import { lagosDate } from '#lib/game/money.ts';
import { PLACE_BY_ID } from '#lib/game/places.ts';
import { LOT_CATS, isResidential, lotById, lotKeeper, lotName, lotOpensText } from '#lib/game/lots.ts';
import { placeKm } from '#lib/game/location.ts';
import { isRealOrg } from '#lib/game/placeChatCopy.ts';
import { ageCase, isChatPlace, placeChannel, placeKey, placeOfKey, postRefusal, readRefusal, recentTalk, sendRefusal, talkLevel, hearLock } from '#lib/game/placeChat.ts';
import type { City } from '#lib/game/types.ts';
import { PLACE_CHAT, packPeaks, type PlaceActivity, type PlaceChannel, type PlaceGone, type PlaceKeeper, type PlaceMe, type PlaceMessageReply, type PlaceRefusalCode, type PlaceRoom, type PlaceSenders, type PlaceThreadData, type PlaceWireMessage, type VoiceLock } from '#lib/sim/placeChat.ts';
import { PlaceError, placeError } from './http.ts';
import { placeStore } from './index.ts';
import { MSG_COLS, VOICE_COLS, insertText, seenToken, st, STATE, type MessageRow, type VoiceRow } from './store.ts';
import { sweepStale } from './audio.ts';
import { dropIn, trimRoom } from './sweep.ts';
import { PLACE_LIVE, activeBans, factsOf, keyOf, lastPoll, notePoll, noteRead, placeContact, placeSwitch, switchesFor, whoAt, type BanRow, type PlaceWho } from './gates.ts';

export interface ThreadOpts {
	after?: number;
	before?: number;
	limit?: number;
}
/** a logged-in account as the routes have it (locals.user) */
export interface PlaceUser {
	id: number;
	handle: string;
	verified: boolean;
	isAdmin: boolean;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------- names, times, refusals

/** the place's name and emoji (venue from places.ts, lot from the registry) */
export function placeLabel(city: City, place: string): { name: string; emoji: string } {
	const v = PLACE_BY_ID(city, place);
	if (v) return { name: v.name, emoji: v.emoji };
	const lot = lotById(city, place);
	if (lot) return { name: lotName(lot), emoji: LOT_CATS[lot.cat].emoji };
	return { name: 'this place', emoji: '📍' };
}
const TZ: Record<City, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
/** "14:20" in the player's city */
export function cityTime(city: City, t: number): string {
	try {
		return new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ[city] ?? 'Africa/Lagos' });
	} catch {
		return new Date(t).toISOString().slice(11, 16);
	}
}
/** a ban's end in words ("Tue 14 Oct, 14:20"), or "a moderator lifts it" for an open-ended ban */
const banUntil = (bans: readonly BanRow[], scopes: readonly string[]): string => {
	const hit = bans.filter((b) => scopes.includes(b.scope));
	if (!hit.length || hit.some((b) => b.until === null)) return 'a moderator lifts it';
	return lagosDate(Math.max(...hit.map((b) => b.until ?? 0)));
};
/** the refusal for a gate code, with the right line and fill (§3.11) */
function gateError(code: PlaceRefusalCode, w: PlaceWho, channel: PlaceChannel | null, now: number, bans: readonly BanRow[], what: 'read' | 'post' | 'send'): PlaceError {
	const k = channel ? placeOfKey(channel) : null;
	const place = k ? placeLabel(k.city, k.place).name : 'this place';
	switch (code) {
		case 'age':
			return placeError('age', ageCase({ adultAt: w.adultAt, underage: bans.some((b) => b.reason === 'underage') }, now) ?? 'age');
		case 'verify':
			return placeError('verify', what === 'send' ? 'verify.voice' : 'verify');
		case 'banned':
			if (what === 'send' && bans.some((b) => b.scope === 'voice') && !bans.some((b) => b.scope !== 'voice')) return placeError('banned', 'banned', { date: banUntil(bans, ['voice']) });
			if (bans.some((b) => b.scope === 'chat')) return placeError('banned', 'banned.chat', { date: banUntil(bans, ['chat']) });
			if (bans.some((b) => b.scope === 'place')) return placeError('banned', 'banned.place', { date: banUntil(bans, ['place']) });
			return placeError('banned', 'banned', { date: banUntil(bans, ['voice']) });
		case 'shut': {
			const lot = k ? lotById(k.city, k.place) : null;
			return placeError('shut', 'shut', { place, opens: lot ? lotOpensText(lot, now) : '' });
		}
		case 'paused':
			return placeError('paused', what === 'post' ? 'paused.text' : 'paused');
		case 'full':
			return placeError('full', placeSwitch() === 'off' ? 'full.place' : what === 'post' || what === 'read' ? 'full.place' : 'full');
		case 'away':
			return placeError('away', 'away', { place });
		default:
			return placeError(code);
	}
}

// ---------------------------------------------------------------- presence

/**
 * Where this account stands, as a chat key, or the refusal (§2.3): `away` with no place at all (a cell, the holiday, no
 * player), `locked` at home, a residential lot or anywhere without a chat.
 */
export function standingKey(w: PlaceWho | null, now: number): PlaceChannel {
	if (!w) throw placeError('away', 'away.nowhere');
	const key = keyOf(w, now);
	if (key) return key;
	if ((w.detainedUntil ?? 0) > now || (w.vacationUntil ?? 0) > now) throw placeError('away', 'away.nowhere');
	const lot = lotById(w.city, w.at);
	throw placeError('locked', w.at === 'home' || (lot && isResidential(lot)) ? 'locked.home' : 'locked');
}
/** a `c` from a POST body must be a chat place and where the player stands now (`locked`, then `away`) */
function checkC(w: PlaceWho | null, c: unknown, now: number): PlaceChannel {
	const key = placeKey(c);
	const k = key ? placeOfKey(key) : null;
	if (!key || !k) throw placeError('locked');
	if (!isChatPlace(k.city, k.place)) {
		const lot = lotById(k.city, k.place);
		throw placeError('locked', k.place === 'home' || (lot && isResidential(lot)) ? 'locked.home' : 'locked');
	}
	if (!w || keyOf(w, now) !== key) throw placeError('away', 'away', { place: placeLabel(k.city, k.place).name });
	return key;
}

// ---------------------------------------------------------------- who a reader does not see (by account)

const qHidden = sqlite.prepare(
	`SELECT p.user_id AS u FROM blocks b JOIN players p ON p.id = b.blocked_id WHERE b.player_id = @me
	 UNION SELECT p.user_id FROM blocks b JOIN players p ON p.id = b.player_id WHERE b.blocked_id = @me
	 UNION SELECT p.user_id FROM chat_mutes m JOIN players p ON p.id = m.muted_id WHERE m.player_id = @me`
);
/** accounts this player does not see in place chats: blocked either way, or muted by them (§7.8) */
export function hiddenAccounts(playerId: number): Set<number> {
	return new Set((qHidden.all({ me: playerId }) as { u: number }[]).map((r) => r.u));
}
const qBlockedEither = sqlite.prepare(
	`SELECT 1 FROM blocks b JOIN players p ON p.id = b.blocked_id WHERE b.player_id = @me AND p.user_id = @other
	 UNION ALL SELECT 1 FROM blocks b JOIN players p ON p.id = b.player_id WHERE b.blocked_id = @me AND p.user_id = @other
	 UNION ALL SELECT 1 FROM chat_mutes m JOIN players p ON p.id = m.muted_id WHERE m.player_id = @me AND p.user_id = @other LIMIT 1`
);
/** a block either way, or this player muted that account */
export function hidesAccount(playerId: number, otherUserId: number): boolean {
	return !!qBlockedEither.get({ me: playerId, other: otherUserId });
}
/** message ids this account reported (they disappear for the reporter at once, §7.2 step 5) */
export function reportedBy(userId: number): Set<number> {
	const s = placeStore();
	return new Set((st(s, 'SELECT c.message_id AS id FROM pc_reports r JOIN pc_cases c ON c.id = r.case_id WHERE r.reporter_user_id = ? AND c.message_id IS NOT NULL').all(userId) as { id: number }[]).map((r) => r.id));
}

// ---------------------------------------------------------------- the header count (§3.4)

interface Adult {
	playerId: number;
	userId: number;
}
const hereMemo = new Map<PlaceChannel, { at: number; list: Adult[] }>();
const qAt = sqlite.prepare(
	`SELECT p.id AS playerId, p.user_id AS userId, p.last_tick_at AS tick, u.verified AS verified,
	        json_extract(p.state, '$.cooldowns.adultAt') AS adultAt,
	        json_extract(p.state, '$.detainedUntil') AS det, json_extract(p.state, '$.vacationUntil') AS vac
	 FROM players p JOIN users u ON u.id = p.user_id
	 WHERE p.city = @city AND p.at = @place AND (p.last_tick_at > @since OR p.id IN (SELECT value FROM json_each(@polled)))`
);
const qUnderage = sqlite.prepare("SELECT DISTINCT user_id AS u FROM chat_bans WHERE reason = 'underage' AND lifted_at IS NULL AND (until IS NULL OR until > ?) AND user_id IN (SELECT value FROM json_each(?))");
/** the polls of this chat in the last 10 minutes (gates.ts keeps them in memory) */
const polledHere = (channel: PlaceChannel, since: number, ids: Iterable<number>) => [...ids].filter((id) => {
	const p = lastPoll(id);
	return !!p && p.channel === channel && p.at > since;
});
const pollers = new Set<number>();
/**
 * The adults who could read this chat and were active here in the last 10 minutes (the later of their last tick and their
 * last poll of this chat), computed at most once every 10 s per room: 18+, not treated as under 18, a checked email on
 * the live site, not in a cell or on holiday.
 */
function adultsAt(channel: PlaceChannel, now: number): Adult[] {
	const memo = hereMemo.get(channel);
	if (memo && now - memo.at < PLACE_CHAT.hereMemoMs) return memo.list;
	const k = placeOfKey(channel);
	if (!k) return [];
	const since = now - PLACE_CHAT.activeMs;
	const polled = polledHere(channel, since, pollers);
	const rows = qAt.all({ city: k.city, place: k.place, since, polled: JSON.stringify(polled) }) as { playerId: number; userId: number; tick: number; verified: number; adultAt: unknown; det: unknown; vac: unknown }[];
	const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
	let list = rows.filter((r) => {
		const a = num(r.adultAt);
		if (a === null || now < a) return false;
		if ((num(r.det) ?? 0) > now || (num(r.vac) ?? 0) > now) return false;
		if (PLACE_LIVE && r.verified !== 1) return false;
		return true;
	});
	if (list.length) {
		const minors = new Set((qUnderage.all(now, JSON.stringify(list.map((r) => r.userId))) as { u: number }[]).map((r) => r.u));
		list = list.filter((r) => !minors.has(r.userId));
	}
	const out = list.map((r) => ({ playerId: r.playerId, userId: r.userId }));
	hereMemo.set(channel, { at: now, list: out });
	if (hereMemo.size > 2000) for (const [c, m] of hereMemo) if (now - m.at > PLACE_CHAT.hereMemoMs) hereMemo.delete(c);
	return out;
}
const qBlockIds = sqlite.prepare('SELECT blocked_id AS id FROM blocks WHERE player_id = ? UNION SELECT player_id FROM blocks WHERE blocked_id = ?');
/** others here who can read, active in 10 min (tick or poll), no block either way (§3.4) */
export function hereCount(channel: PlaceChannel, viewerPlayerId: number, now: number): number {
	const blocked = new Set((qBlockIds.all(viewerPlayerId, viewerPlayerId) as { id: number }[]).map((r) => r.id));
	return adultsAt(channel, now).filter((a) => a.playerId !== viewerPlayerId && !blocked.has(a.playerId)).length;
}
/** counts this player as active in this chat now (every thread GET, every post) */
function polledNow(playerId: number, channel: PlaceChannel, now: number) {
	notePoll(playerId, channel, now);
	pollers.add(playerId);
	if (pollers.size > 50_000) for (const id of pollers) if (!lastPoll(id) || lastPoll(id)!.at <= now - PLACE_CHAT.activeMs) pollers.delete(id);
}

// ---------------------------------------------------------------- the keeper (§3.3)

const lagosHour = (now: number) => Math.floor((((now + LAGOS_UTC_OFFSET_MS) % DAY) + DAY) % DAY / HOUR);
function venueRole(place: string): string {
	if (/mosque|masjid/i.test(place)) return 'The imam';
	if (/hall|church|cathedral|chapel/i.test(place)) return 'The usher';
	if (/office|bank|secretariat|court|embassy|tower|cbn|hq/i.test(place)) return 'Security';
	if (/club|bar|quilox|lounge|rooftop|pub|shrine|casino/i.test(place)) return 'The barman';
	return 'The host';
}
/** the keeper's card (§3.3): a lot's keeper, a venue's first NPC on shift, a role, or the "Japa tip" narrator */
export function keeperOf(city: City, place: string, open: boolean, now: number): PlaceKeeper | null {
	const lot = lotById(city, place);
	if (lot) {
		const k = lotKeeper(lot, now);
		if (!k) return null;
		return { name: k.tag || k.name, role: k.role || 'keeper', tip: false, home: !open };
	}
	if (!PLACE_BY_ID(city, place)) return null;
	if (isRealOrg(city, place)) return { name: null, role: 'Japa tip', tip: true, home: false };
	const h = lagosHour(now);
	const npc = Object.values(NPCS[city] ?? {}).find((n) => n.haunts.includes(place) && openAt(n.hours, h));
	if (npc) return { name: npc.name, role: npc.job, tip: false, home: false };
	return { name: null, role: venueRole(place), tip: false, home: false };
}

// ---------------------------------------------------------------- activity (§3.1)

const activityMemo = new Map<City, { at: number; talk: Record<string, 1 | 2>; recent: string[] }>();
/** talk levels and recent talk for a city, cached 60 s */
function cityTalk(city: City, now: number): { talk: Record<string, 1 | 2>; recent: string[] } {
	const memo = activityMemo.get(city);
	if (memo && now - memo.at < PLACE_CHAT.activityTtlMs) return memo;
	const s = placeStore();
	const prefix = `place:${city}:`;
	const day = st(s, "SELECT channel, count(*) AS n, count(DISTINCT user_id) AS u FROM pc_messages WHERE channel >= ? AND channel < ? AND state = 0 AND expires_at > ? GROUP BY channel").all(prefix, `${prefix}￿`, now) as { channel: string; n: number; u: number }[];
	const recentRows = st(s, "SELECT channel, count(*) AS n, count(DISTINCT user_id) AS u FROM pc_messages WHERE channel >= ? AND channel < ? AND state = 0 AND expires_at > ? AND at > ? GROUP BY channel").all(prefix, `${prefix}￿`, now, now - PLACE_CHAT.recent.ms) as { channel: string; n: number; u: number }[];
	const talk: Record<string, 1 | 2> = {};
	for (const r of day) {
		const t = talkLevel(r.n, r.u);
		if (t) talk[r.channel.slice(prefix.length)] = t;
	}
	const recent = recentRows.filter((r) => recentTalk(r.n, r.u)).map((r) => r.channel.slice(prefix.length));
	const out = { at: now, talk, recent };
	activityMemo.set(city, out);
	return out;
}
/** this room's talk level (the room header uses the city's 60 s cache) */
function roomTalk(channel: PlaceChannel, now: number): 0 | 1 | 2 {
	const k = placeOfKey(channel);
	if (!k) return 0;
	return cityTalk(k.city, now).talk[k.place] ?? 0;
}
/**
 * GET /api/place/activity (§3.1): the player's own city; null (the route sends an empty answer) for anyone not 18+ or
 * treated as under 18, or while place chats are off. `talk` and `recent` are cached per city for 60 s; `busier` (the
 * nearest chat place with 3+ players here and the 💬 rule) is worked out per request.
 */
export function placeActivity(user: PlaceUser, now: number): PlaceActivity | null {
	const w = whoAt(user);
	if (!w) return null;
	const bans = activeBans(w.userId, now);
	const f = factsOf(w, now, bans);
	if (readRefusal({ ...f, live: false }, { place: placeSwitch() }, now)) return null;
	const { talk, recent } = cityTalk(w.city, now);
	let busier: PlaceActivity['busier'] = null;
	for (const id of recent) {
		if (id === w.at || !isChatPlace(w.city, id)) continue;
		const here = hereCount(placeChannel(w.city, id), w.playerId, now);
		if (here < 3) continue;
		const km = Math.round(placeKm(w.city, w.at, id) * 10) / 10;
		if (!busier || km < busier.km) {
			const l = placeLabel(w.city, id);
			busier = { id, name: l.name, emoji: l.emoji, km, here };
		}
	}
	return { city: w.city, talk, recent, busier };
}

// ---------------------------------------------------------------- the thread

const qLooks = sqlite.prepare("SELECT user_id AS u, json_extract(state, '$.avatar') AS avatar FROM players WHERE user_id IN (SELECT value FROM json_each(?))");
function looksOf(userIds: number[]): Map<number, Look | null> {
	const out = new Map<number, Look | null>();
	if (!userIds.length) return out;
	for (const r of qLooks.all(JSON.stringify([...new Set(userIds)])) as { u: number; avatar: string | null }[]) {
		let look: Look | null = null;
		try {
			look = r.avatar ? normalizeLook(JSON.parse(r.avatar) as Partial<Look>) : null;
		} catch {
			look = null;
		}
		out.set(r.u, look);
	}
	return out;
}
/**
 * Who sent these messages: each handle once, with its look (the page's `senders`; a message carries no look of its own).
 * Built with fromEntries, so a handle that spells `__proto__` is an own key like any other.
 */
function sendersOf(rows: readonly { userId: number; handle: string }[]): PlaceSenders {
	const looks = looksOf(rows.map((m) => m.userId));
	const by = new Map<string, number>();
	for (const m of rows) if (!by.has(m.handle)) by.set(m.handle, m.userId);
	return Object.fromEntries([...by].map(([handle, userId]) => [handle, { look: looks.get(userId) ?? null }]));
}
/** the wire shape of one message for one reader (the look is in the page's `senders`, the peaks are packed) */
function toWire(m: MessageRow, v: VoiceRow | null, reader: number, lock: VoiceLock | null): PlaceWireMessage {
	const s = placeStore();
	const out: PlaceWireMessage = {
		id: m.id,
		handle: m.handle,
		mine: m.userId === reader,
		kind: m.kind,
		body: m.body,
		at: m.at,
		expiresAt: m.expiresAt,
		seen: seenToken(s, reader, m.id, m.expiresAt)
	};
	if (m.kind === 'voice' && v) {
		out.voice = { id: lock ? null : v.noteId, format: v.format, durationMs: v.durationMs, bytes: v.bytes, peaks: packPeaks(v.peaks.subarray(0, PLACE_CHAT.peaks)), locked: lock };
	}
	if (m.state === STATE.hidden && m.userId === reader) out.hidden = true;
	return out;
}

/**
 * The thread of the place chat where this player stands now (GET /api/place/chat, and /play/chat?c=here's load): no place
 * in the URL, the server answers for wherever the player is (§5.3). Every message of the last 24 hours, oldest first, 60
 * a page (`after` for newer, `before` for older); not shown: blocked either way, muted, reported by this reader, hidden
 * for review (except the reader's own, marked), removed or unsent (those come once in `gone`). Throws PlaceError:
 * `away`, `locked`, `age`, `verify`, `slow` (the reading caps), `full` (place chats off).
 */
export function placeThread(user: PlaceUser, now: number, opts: ThreadOpts = {}): PlaceThreadData {
	const w = whoAt(user);
	if (placeSwitch() === 'off') throw placeError('full', 'full.place');
	const channel = standingKey(w, now);
	const me = w!;
	const bans = activeBans(me.userId, now);
	const f = factsOf(me, now, bans);
	const sw = switchesFor(channel, now);
	const r = readRefusal(f, sw, now);
	if (r) throw gateError(r, me, channel, now, bans, 'read');
	const wait = noteRead(me.userId, channel, now);
	if (wait !== null) throw placeError('slow', 'slow.read', { time: cityTime(me.city, now + wait) }, wait);
	polledNow(me.playerId, channel, now);

	const s = placeStore();
	const k = placeOfKey(channel)!;
	const label = placeLabel(k.city, k.place);
	const lot = lotById(k.city, k.place);
	const room: PlaceRoom = {
		channel,
		city: k.city,
		place: k.place,
		name: label.name,
		emoji: label.emoji,
		open: sw.open,
		opensText: !sw.open && lot ? lotOpensText(lot, now) : null,
		keeper: keeperOf(k.city, k.place, sw.open, now),
		here: hereCount(channel, me.playerId, now),
		text: sw.place === 'readonly' || sw.roomText === 'readonly' ? 'readonly' : 'on',
		voice: sw.roomVoice === 'on' && sw.place === 'on' && (sw.voice === 'on' || (sw.voice === 'staff' && me.isAdmin)) ? 'on' : 'off',
		talk: roomTalk(channel, now)
	};

	const limit = Math.max(1, Math.min(PLACE_CHAT.page, opts.limit ?? PLACE_CHAT.page));
	const hidden = hiddenAccounts(me.playerId);
	const mineReported = reportedBy(me.userId);
	const visible = (m: MessageRow) =>
		m.expiresAt > now && (m.state === STATE.shown || (m.state === STATE.hidden && m.userId === me.userId)) && !hidden.has(m.userId) && !mineReported.has(m.id);
	// read past what is hidden so a page still holds up to `limit` visible messages (bounded: at most 4 pages of rows)
	const rows: MessageRow[] = [];
	let cursorAfter = opts.after ?? null;
	let cursorBefore = opts.before ?? null;
	for (let i = 0; i < 4 && rows.length < limit; i++) {
		let batch: MessageRow[];
		if (cursorAfter !== null) {
			batch = st(s, `SELECT ${MSG_COLS} FROM pc_messages m WHERE m.channel = ? AND m.id > ? AND m.expires_at > ? ORDER BY m.id ASC LIMIT ?`).all(channel, cursorAfter, now, limit * 2) as MessageRow[];
			if (!batch.length) break;
			cursorAfter = batch[batch.length - 1].id;
			for (const m of batch) if (visible(m) && rows.length < limit) rows.push(m);
		} else {
			batch = st(s, `SELECT ${MSG_COLS} FROM pc_messages m WHERE m.channel = ? AND m.id < ? AND m.expires_at > ? ORDER BY m.id DESC LIMIT ?`).all(channel, cursorBefore ?? Number.MAX_SAFE_INTEGER, now, limit * 2) as MessageRow[];
			if (!batch.length) break;
			cursorBefore = batch[batch.length - 1].id;
			for (const m of batch) if (visible(m) && rows.length < limit) rows.push(m);
		}
		if (batch.length < limit * 2) break;
	}
	rows.sort((a, b) => a.id - b.id);

	const lock = hearLock(f, sw, now);
	const voiceRows = new Map<number, VoiceRow>();
	const voiceIds = rows.filter((m) => m.kind === 'voice').map((m) => m.id);
	if (voiceIds.length) for (const v of st(s, `SELECT ${VOICE_COLS} FROM pc_voice v WHERE v.message_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(voiceIds)) as VoiceRow[]) voiceRows.set(v.messageId, v);
	const messages = rows.map((m) => toWire(m, voiceRows.get(m.id) ?? null, me.userId, lock));
	const senders = sendersOf(rows);

	// `gone`: ids that changed state in the last 15 minutes (hidden for review, removed, unsent), so an open thread drops them
	const changed = st(s, 'SELECT id, user_id AS userId, state FROM pc_messages WHERE channel = ? AND changed_at > ? AND state != 0').all(channel, now - PLACE_CHAT.goneWindowMs) as { id: number; userId: number; state: number }[];
	const gone: PlaceGone[] = [];
	for (const g of changed) {
		if (g.state === STATE.hidden && g.userId === me.userId) continue;
		gone.push({ id: g.id, why: g.state === STATE.hidden ? 'hidden' : g.state === STATE.removed ? 'removed' : 'unsent' });
	}

	const post = postRefusal(f, sw, now);
	const send = sendRefusal(f, sw, now);
	const meOut: PlaceMe = { voice: f.voiceOn ? 'on' : 'off', post, send, hear: lock === null };
	return { room, messages, senders, gone, me: meOut };
}

// ---------------------------------------------------------------- posting text (§5.3, §7.9)

/**
 * POST /api/place/say { c, body } → the stored message (§2.4 post): `c` well spelled and a chat place (`locked`), where
 * the player stands (`away`), the read gate, no `place` or `chat` ban, the lot open (`shut`), the room and global text
 * switches (`paused`), 1 to 240 characters after cleaning (`empty`, `long`), the contact filter (`contact`), the sweep
 * healthy (`full`), then the text caps (`slow` with retryMs).
 */
export function placeSay(user: PlaceUser, c: unknown, body: unknown, now: number): PlaceMessageReply {
	if (placeSwitch() === 'off') throw placeError('full', 'full.place');
	const w = whoAt(user);
	const channel = checkC(w, c, now);
	const me = w!;
	const bans = activeBans(me.userId, now);
	const f = factsOf(me, now, bans);
	const sw = switchesFor(channel, now);
	const why = postRefusal(f, sw, now);
	if (why) throw gateError(why, me, channel, now, bans, 'post');
	const text = cleanText(String(body ?? '')).replace(/\r\n?/g, '\n').trim();
	if (!text) throw placeError('empty');
	if (text.length > PLACE_CHAT.textMax) throw placeError('long');
	if (placeContact(text)) throw placeError('contact');
	const s = placeStore();
	if (sweepStale(s, now)) throw placeError('full', 'full.place');
	textCaps(me, channel, text, f.accountAgeMs < f.newAccountMs, now);
	const row = insertText(s, { channel, userId: me.userId, handle: me.handle, body: text }, now);
	if (Math.random() < 0.02) trimRoom(s, channel);
	polledNow(me.playerId, channel, now);
	activityMemo.delete(me.city);
	bump('place:say', now);
	return { message: toWire(row, null, me.userId, null), senders: sendersOf([row]) };
}
/** the text caps (§7.9), counted from the store so they hold in dev; throws `slow` with retryMs */
function textCaps(me: PlaceWho, channel: PlaceChannel, text: string, isNew: boolean, now: number): void {
	const s = placeStore();
	const caps = s.caps;
	const hourRows = st(s, "SELECT at, channel, norm FROM pc_messages WHERE user_id = ? AND kind = 'text' AND at > ? ORDER BY at ASC").all(me.userId, now - HOUR) as { at: number; channel: string; norm: string }[];
	const perHour = isNew ? caps.textPerHourNew : caps.textPerHour;
	if (hourRows.length >= perHour) {
		const wait = hourRows[hourRows.length - perHour].at + HOUR - now;
		throw placeError('slow', 'slow.hour', { time: cityTime(me.city, now + wait) }, wait);
	}
	const day = st(s, "SELECT count(*) AS n, min(at) AS first FROM pc_messages WHERE user_id = ? AND kind = 'text' AND at > ?").get(me.userId, now - DAY) as { n: number; first: number | null };
	if (day.n >= caps.textPerDay) {
		const firstRows = st(s, "SELECT at FROM pc_messages WHERE user_id = ? AND kind = 'text' AND at > ? ORDER BY at ASC LIMIT 1 OFFSET ?").get(me.userId, now - DAY, day.n - caps.textPerDay) as { at: number } | undefined;
		const wait = (firstRows?.at ?? now) + DAY - now;
		throw placeError('slow', 'slow.hour', { time: cityTime(me.city, now + wait) }, wait);
	}
	const rooms = new Set(hourRows.map((r) => r.channel));
	if (!rooms.has(channel) && rooms.size >= caps.textRoomsHour) {
		const firstIn = new Map<string, number>();
		for (const r of hourRows) if (!firstIn.has(r.channel)) firstIn.set(r.channel, r.at);
		const wait = Math.max(1000, Math.min(...[...firstIn.values()]) + HOUR - now);
		throw placeError('slow', 'slow.hour', { time: cityTime(me.city, now + wait) }, wait);
	}
	const norm = text.toLowerCase().replace(/\s+/g, ' ').trim();
	const same = st(s, "SELECT at FROM pc_messages WHERE user_id = ? AND kind = 'text' AND norm = ? AND channel != ? AND at > ? ORDER BY at DESC LIMIT 1").get(me.userId, norm, channel, now - caps.sameTextMs) as { at: number } | undefined;
	if (same) throw placeError('slow', 'slow.same', {}, Math.max(1000, same.at + caps.sameTextMs - now));
}

// ---------------------------------------------------------------- unsend, forget, the delete helper

/** the delete helper (§6.2): unsend (3) or remove (2) these messages now; returns how many changed */
export function dropMessages(ids: readonly number[], state: 2 | 3, now: number): number {
	const n = dropIn(placeStore(), ids, state, now);
	if (n) activityMemo.clear();
	return n;
}
/** POST /api/place/unsend { c, id }: the sender's own live message, from anywhere (§5.3); `notFound` otherwise */
export function placeUnsend(user: PlaceUser, c: unknown, id: unknown, now: number): void {
	const mid = typeof id === 'number' ? id : Number(id);
	if (!Number.isSafeInteger(mid) || mid <= 0) throw placeError('notFound');
	const s = placeStore();
	const row = st(s, `SELECT ${MSG_COLS} FROM pc_messages m WHERE m.id = ?`).get(mid) as MessageRow | undefined;
	const key = placeKey(c);
	if (!row || row.userId !== user.id || (key !== null && row.channel !== key) || row.expiresAt <= now || (row.state !== STATE.shown && row.state !== STATE.hidden)) throw placeError('notFound');
	dropMessages([mid], 3, now);
}
/** POST /api/place/forget {}: every live place-chat message and note this account sent, now; returns how many */
export function placeForget(user: PlaceUser, now: number): number {
	const s = placeStore();
	const ids = (st(s, 'SELECT id FROM pc_messages WHERE user_id = ? AND state IN (0, 1) AND expires_at > ?').all(user.id, now) as { id: number }[]).map((r) => r.id);
	return dropMessages(ids, 3, now);
}
/** the account's live voice notes (turning voice notes off deletes them, §3.9) */
export function liveNotesOf(userId: number, now: number): number[] {
	const s = placeStore();
	return (st(s, "SELECT id FROM pc_messages WHERE user_id = ? AND kind = 'voice' AND state IN (0, 1) AND expires_at > ?").all(userId, now) as { id: number }[]).map((r) => r.id);
}

/** one message's wire shape for this reader, with its sender (the sender's own new message after say or upload) */
export function wireOne(m: MessageRow, v: VoiceRow | null, reader: number, lock: VoiceLock | null): PlaceMessageReply {
	return { message: toWire(m, v, reader, lock), senders: sendersOf([m]) };
}
/** the PLACE_TEXT key for an `age` refusal: the neutral line for an unanswered account, the 18 line otherwise */
export function ageCaseKey(w: PlaceWho, bans: readonly BanRow[], now: number): string {
	return ageCase({ adultAt: w.adultAt, underage: bans.some((b) => b.reason === 'underage') }, now) ?? 'age';
}

export { checkC as placeChannelFor, gateError, polledNow };
