/**
 * Who may read, post, send and hear (docs/PLACE-CHAT-SPEC.md §2.3, §2.4, §7.9). WIRED LAYER: reads japa.db (users,
 * players, chat_bans, app_flags, place_rooms) and keeps the in-memory counters that are never written to disk (who read
 * which place chat this hour, how much each account listened today, who polled which chat), pruned hourly and lost on
 * restart: the price of not keeping a location history. The decisions themselves are the pure functions of
 * src/lib/game/placeChat.ts; this file only gathers the facts.
 */
import { dev } from '$app/env';
import * as env from '$app/env/private';
import { sqlite } from '#lib/server/db/index.ts';
import { contactBait, skeleton } from '#lib/server/billboards.ts';
import { lotById, lotOpen } from '#lib/game/lots.ts';
import { lagosDay } from '#lib/game/money.ts';
import { LAGOS_UTC_OFFSET_MS } from '#lib/game/config.ts';
import { chatKeyAt, placeAdultOf, placeContactWith, placeOfKey, type PlaceFacts, type PlaceSwitches } from '#lib/game/placeChat.ts';
import { PLACE_CHAT, PLACE_SWITCHES, VOICE_SWITCHES, type BanScope, type PlaceChannel, type PlaceSwitch, type VoiceSwitch } from '#lib/sim/placeChat.ts';
import type { City } from '#lib/game/types.ts';
import { onPlaceHourly, placeStore } from './index.ts';

/** the live site: reading and posting text need a checked email (VERIFIED_ONLY in players.ts) */
export const PLACE_LIVE = !dev;
const timeScale = Math.max(1, Number(env.TIME_SCALE ?? 1) || 1);
/** an account must be this old to send and to hear (24 h ÷ TIME_SCALE, like MONEY_RULES.minAccountAgeMs) */
export const newAccountMs = () => placeStore().caps.newAccountMs / timeScale;
/** "established" for reports (7 days ÷ TIME_SCALE, §7.3) */
export const establishedMs = () => placeStore().caps.establishedMs / timeScale;

// ---------------------------------------------------------------- the account and where it stands

export interface PlaceWho {
	userId: number;
	handle: string;
	playerId: number;
	city: City;
	at: string;
	adultAt: number | null;
	detainedUntil: number | null;
	vacationUntil: number | null;
	verified: boolean;
	isAdmin: boolean;
	createdAt: number;
	voiceOnAt: number;
	voiceNotice: number;
}
const qWho = sqlite.prepare(
	`SELECT u.id AS userId, u.handle AS handle, u.verified AS verified, u.is_admin AS isAdmin, u.created_at AS createdAt, u.voice_on AS voiceOnAt, u.voice_notice AS voiceNotice,
	        p.id AS playerId, p.handle AS playerHandle, p.city AS city, p.at AS at,
	        json_extract(p.state, '$.cooldowns.adultAt') AS adultAt,
	        json_extract(p.state, '$.detainedUntil') AS detainedUntil,
	        json_extract(p.state, '$.vacationUntil') AS vacationUntil
	 FROM users u JOIN players p ON p.user_id = u.id WHERE u.id = ?`
);
/** the account, its player and where it stands, read without a tick; null when it has no player */
export function whoAt(user: { id: number; isAdmin?: boolean }): PlaceWho | null {
	const r = qWho.get(user.id) as
		| (Omit<PlaceWho, 'verified' | 'isAdmin' | 'adultAt'> & { verified: number; isAdmin: number; adultAt: unknown; playerHandle: string })
		| undefined;
	if (!r) return null;
	const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
	return {
		userId: r.userId,
		handle: r.playerHandle || r.handle,
		playerId: r.playerId,
		city: r.city,
		at: r.at,
		adultAt: num(r.adultAt),
		detainedUntil: num(r.detainedUntil),
		vacationUntil: num(r.vacationUntil),
		verified: r.verified === 1,
		isAdmin: r.isAdmin === 1 || !!user.isAdmin,
		createdAt: r.createdAt,
		voiceOnAt: r.voiceOnAt ?? 0,
		voiceNotice: r.voiceNotice ?? 0
	};
}
/** the chat key of where this player stands now, or null (home, a residential lot, a cell, the December holiday) */
export const keyOf = (w: PlaceWho, now: number): PlaceChannel | null => chatKeyAt(w, now);

// ---------------------------------------------------------------- bans (japa.db chat_bans)

export interface BanRow {
	id: number;
	scope: BanScope;
	reason: string;
	until: number | null;
}
const qBans = sqlite.prepare('SELECT id, scope, reason, until FROM chat_bans WHERE user_id = ? AND lifted_at IS NULL AND (until IS NULL OR until > ?)');
/** this account's active bans */
export function activeBans(userId: number, now: number): BanRow[] {
	return qBans.all(userId, now) as BanRow[];
}
/** an active `chat` ban with reason `underage`: "treat as under 18" (§7.5), which fails every place-chat age check */
export const underageBan = (bans: readonly BanRow[]) => bans.some((b) => b.reason === 'underage');

/**
 * 18 or over by the account's own answer, and not treated as under 18 (§2.4): the one function every route calls.
 * `state` is the player's state (or just its cooldowns); null reads the answer from the database.
 */
export function placeAdult(userId: number, state: { cooldowns?: { adultAt?: number | null } } | null, now: number): boolean {
	let adultAt: number | null = null;
	if (state) adultAt = typeof state.cooldowns?.adultAt === 'number' ? state.cooldowns.adultAt : null;
	else adultAt = whoAt({ id: userId })?.adultAt ?? null;
	return placeAdultOf({ adultAt, underage: underageBan(activeBans(userId, now)) }, now);
}

/** the facts every gate decides on (§2.4), for this account now */
export function factsOf(w: PlaceWho, now: number, bans = activeBans(w.userId, now)): PlaceFacts {
	return {
		adultAt: w.adultAt,
		underage: underageBan(bans),
		verified: w.verified,
		live: PLACE_LIVE,
		voiceOn: w.voiceOnAt > 0 && w.voiceNotice === PLACE_CHAT.noticeVersion,
		accountAgeMs: Math.max(0, now - w.createdAt),
		newAccountMs: newAccountMs(),
		bans: [...new Set(bans.map((b) => b.scope))],
		isAdmin: w.isAdmin
	};
}

// ---------------------------------------------------------------- switches (japa.db app_flags, place_rooms)

const qFlag = sqlite.prepare('SELECT value FROM app_flags WHERE key = ?');
const VOICE_RANK: Record<VoiceSwitch, number> = { off: 0, staff: 1, listen: 2, on: 3 };
/**
 * JAPA_VOICE: a ceiling the admin page cannot raise (off, staff or listen), for an emergency while the page is unreachable.
 * Read from process.env: a deployment-only knob (docker.env), absent from dev's .env, so $app/env/private has no type for it.
 */
const voiceCeiling: VoiceSwitch = (VOICE_SWITCHES as readonly string[]).includes(process.env.JAPA_VOICE ?? '') ? (process.env.JAPA_VOICE as VoiceSwitch) : 'on';
/** the global voice switch: the app_flags row, else `on` in dev and `off` on the live site; never above JAPA_VOICE */
export function voiceSwitch(): VoiceSwitch {
	const row = (qFlag.get('voice') as { value: string } | undefined)?.value;
	const v: VoiceSwitch = (VOICE_SWITCHES as readonly string[]).includes(row ?? '') ? (row as VoiceSwitch) : dev ? 'on' : 'off';
	return VOICE_RANK[v] <= VOICE_RANK[voiceCeiling] ? v : voiceCeiling;
}
/** the global place-chat switch: the app_flags row, else `on` in dev and `off` on the live site (§5.1, OSA s.9(4)) */
export function placeSwitch(): PlaceSwitch {
	const row = (qFlag.get('place') as { value: string } | undefined)?.value;
	return (PLACE_SWITCHES as readonly string[]).includes(row ?? '') ? (row as PlaceSwitch) : dev ? 'on' : 'off';
}
const qSetFlag = sqlite.prepare('INSERT INTO app_flags (key, value, at, by_user_id) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, at = excluded.at, by_user_id = excluded.by_user_id');
/** sets a global switch (the admin page, the fail-safe); the caller writes the mod_actions row */
export function setSwitch(key: 'voice' | 'place', value: VoiceSwitch | PlaceSwitch, byUserId: number | null, now: number): void {
	const ok = key === 'voice' ? (VOICE_SWITCHES as readonly string[]).includes(value) : (PLACE_SWITCHES as readonly string[]).includes(value);
	if (!ok) throw new Error(`bad ${key} switch ${value}`);
	qSetFlag.run(key, value, now, byUserId);
}
const qRoom = sqlite.prepare('SELECT voice, text FROM place_rooms WHERE channel = ?');
/** the owner's switches for one room (no row: both on) */
export function roomSwitches(channel: PlaceChannel): { voice: 'on' | 'off'; text: 'on' | 'readonly' } {
	const r = qRoom.get(channel) as { voice: string; text: string } | undefined;
	return { voice: r?.voice === 'off' ? 'off' : 'on', text: r?.text === 'readonly' ? 'readonly' : 'on' };
}
/** is the place open now (venues always are; a lot follows its hours in its city's time, §2.6) */
export function placeOpen(city: City, place: string, now: number): boolean {
	const lot = lotById(city, place);
	return lot ? lotOpen(lot, now) : true;
}
/** every switch that applies to this room now */
export function switchesFor(channel: PlaceChannel, now: number): PlaceSwitches {
	const k = placeOfKey(channel);
	const room = roomSwitches(channel);
	return { place: placeSwitch(), voice: voiceSwitch(), roomText: room.text, roomVoice: room.voice, open: k ? placeOpen(k.city, k.place, now) : false };
}

// ---------------------------------------------------------------- the contact filter, bound to billboards.ts

/** placeContact (§5.4): text and captions; 'link' | 'phone' | 'handle' | null */
export const placeContact = (t: string) => placeContactWith(t, contactBait, skeleton);

// ---------------------------------------------------------------- the in-memory counters (§3.4, §7.9)

/** player id → the chat they last polled and when (the header count counts a poll like a tick) */
const polls = new Map<number, { channel: PlaceChannel; at: number }>();
export function notePoll(playerId: number, channel: PlaceChannel, now: number): void {
	polls.set(playerId, { channel, at: now });
}
export function lastPoll(playerId: number): { channel: PlaceChannel; at: number } | undefined {
	return polls.get(playerId);
}
/** account → place chat → the last time it read that chat */
const reads = new Map<number, Map<PlaceChannel, number>>();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/**
 * Counts a read of `channel` (§7.9: at most 20 different place chats an hour and 60 a day per account). Re-reading a chat
 * already counted is always allowed (polling); a new one past a cap returns the wait in ms, else null and it is counted.
 */
export function noteRead(userId: number, channel: PlaceChannel, now: number): number | null {
	const caps = placeStore().caps;
	let m = reads.get(userId);
	if (!m) {
		m = new Map();
		reads.set(userId, m);
	}
	if (m.has(channel) && (m.get(channel) ?? 0) > now - DAY) {
		m.set(channel, now);
		return null;
	}
	let hour = 0;
	let day = 0;
	let oldestHour = Infinity;
	let oldestDay = Infinity;
	for (const [c, at] of m) {
		if (at <= now - DAY) {
			m.delete(c);
			continue;
		}
		day++;
		oldestDay = Math.min(oldestDay, at);
		if (at > now - HOUR) {
			hour++;
			oldestHour = Math.min(oldestHour, at);
		}
	}
	if (hour >= caps.readPlacesHour) return Math.max(1000, oldestHour + HOUR - now);
	if (day >= caps.readPlacesDay) return Math.max(1000, oldestDay + DAY - now);
	m.set(channel, now);
	return null;
}
/** account → today's listening (Lagos day) */
const listens = new Map<number, { day: number; notes: number; bytes: number }>();
function listenOf(userId: number, now: number) {
	const d = lagosDay(now);
	let l = listens.get(userId);
	if (!l || l.day !== d) {
		l = { day: d, notes: 0, bytes: 0 };
		listens.set(userId, l);
	}
	return l;
}
/** the daily listening cap is reached (150 notes or 40 MB, §7.9): checked before the note is looked up */
export function listenFull(userId: number, now: number): boolean {
	const caps = placeStore().caps;
	const l = listenOf(userId, now);
	return l.notes >= caps.hearNotesDay || l.bytes >= caps.hearBytesDay;
}
/** counts one response that carried audio (any range but the two-byte probe) and the bytes it sent */
export function noteListen(userId: number, bytes: number, now: number): void {
	const l = listenOf(userId, now);
	l.notes++;
	l.bytes += bytes;
}
/** the wait until the next Lagos day, for the listening refusal's retryMs */
export function untilTomorrow(now: number): number {
	return Math.max(1000, (lagosDay(now) + 1) * DAY - LAGOS_UTC_OFFSET_MS - now);
}

onPlaceHourly((now) => {
	for (const [id, p] of polls) if (p.at <= now - PLACE_CHAT.activeMs) polls.delete(id);
	for (const [id, m] of reads) {
		for (const [c, at] of m) if (at <= now - DAY) m.delete(c);
		if (!m.size) reads.delete(id);
	}
	const d = lagosDay(now);
	for (const [id, l] of listens) if (l.day !== d) listens.delete(id);
});

/** test hook (dev only, /api/dev/place-caps with {}): forget the in-memory counters */
export function resetPlaceCounters(): void {
	reads.clear();
	listens.clear();
}
