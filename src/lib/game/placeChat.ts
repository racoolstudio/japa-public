/**
 * Place chats, the pure rules (docs/PLACE-CHAT-SPEC.md §2, §4.3, §5.4, §6.2, §7.9): the key, which places have a chat, the
 * gates as functions of plain facts, the activity floor, the byte and rate ceilings, the hourly key slots, the contact
 * filter's own pattern. No server code, no DOM: the client (the inbox's "Where you are"), the server
 * (src/lib/server/placechat/) and the tsx scripts (scripts/vn-rules.ts) all decide with the same functions.
 */
import { PLACE_BY_ID } from './places.ts';
import { isResidential, lotById } from './lots.ts';
import type { City } from './types.ts';
import { PLACE_CHAT, type BanScope, type PlaceCaps, type PlaceChannel, type PlaceRefusalCode, type PlaceSwitch, type VoiceFormat, type VoiceLock, type VoiceSwitch } from '../sim/placeChat.ts';

// ---------------------------------------------------------------- the key (§2.2)

export const PLACE_CITIES: readonly City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
/** the one spelling of a place chat's key: no case folding, padding, aliases or spaces (audit AUTHZ-4) */
export const PLACE_KEY_RE = /^place:(lagos|abuja|ph|london|toronto|houston):([a-z][A-Za-z0-9]{1,23}|b-[0-9a-z]{5})$/;
/** the routes cut a `c` to this many characters before anything else reads it */
export const PLACE_KEY_MAX = 40;
/** the key when its spelling is right (syntax only; isChatPlace says whether the place has a chat), else null */
export function placeKey(c: unknown): PlaceChannel | null {
	return typeof c === 'string' && c.length <= PLACE_KEY_MAX && PLACE_KEY_RE.test(c) ? c : null;
}
/** city and place id of a well-spelled key, else null */
export function placeOfKey(c: unknown): { city: City; place: string } | null {
	if (typeof c !== 'string' || c.length > PLACE_KEY_MAX) return null;
	const m = PLACE_KEY_RE.exec(c);
	return m ? { city: m[1] as City, place: m[2] } : null;
}
/** the key of a place (no check) */
export const placeChannel = (city: City, place: string): PlaceChannel => `place:${city}:${place}`;
/**
 * Does this place have a group chat? Every venue of the city except `home`, and every active, non-residential lot of the
 * city (§2.1: 587 today). A retired lot, a home, a residential lot, an unknown id or another city's place: no.
 */
export function isChatPlace(city: City, id: string): boolean {
	if (typeof id !== 'string' || id === 'home' || !PLACE_CITIES.includes(city)) return false;
	if (PLACE_BY_ID(city, id)) return true;
	const lot = lotById(city, id);
	return !!lot && !isResidential(lot);
}
/** the chat key for where a player stands, or null (home, a residential lot, a cell, the December holiday) */
export function chatKeyAt(p: { city: City; at: string | null | undefined; detainedUntil?: number | null; vacationUntil?: number | null }, now: number): PlaceChannel | null {
	if (!p.at || (p.detainedUntil ?? 0) > now || (p.vacationUntil ?? 0) > now) return null;
	return isChatPlace(p.city, p.at) ? placeChannel(p.city, p.at) : null;
}

// ---------------------------------------------------------------- the gates as functions of facts (§2.4)

/** everything the gates need to know about one account, gathered by the server's gates.ts (or a test) */
export interface PlaceFacts {
	/** the engine's age answer (`cooldowns.adultAt`), or null when the account never answered */
	adultAt: number | null;
	/** an active `chat` ban with reason `underage` ("treat as under 18", §7.5): wins over the age answer */
	underage: boolean;
	/** users.verified */
	verified: boolean;
	/** the live site, where reading and posting text also need a checked email (VERIFIED_ONLY) */
	live: boolean;
	/** voice_on > 0 and the notice the player saw is the current one */
	voiceOn: boolean;
	/** now − users.created_at */
	accountAgeMs: number;
	/** PLACE_CHAT.newAccountMs ÷ TIME_SCALE */
	newAccountMs: number;
	/** the scopes of this account's active bans */
	bans: readonly BanScope[];
	/** an admin account (the `staff` switch) */
	isAdmin: boolean;
}
/** the switches that apply to one room for one viewer */
export interface PlaceSwitches {
	place: PlaceSwitch;
	voice: VoiceSwitch;
	roomText: 'on' | 'readonly';
	roomVoice: 'on' | 'off';
	/** the lot is open (venues always are) */
	open: boolean;
}
/** 18 or over by their own answer and not treated as under 18: the one age test of every place-chat door */
export const placeAdultOf = (f: Pick<PlaceFacts, 'adultAt' | 'underage'>, now: number): boolean => typeof f.adultAt === 'number' && Number.isFinite(f.adultAt) && now >= f.adultAt && !f.underage;
/** 'age.minor' for a declared minor or an `underage` ban, 'age' for an unanswered account (the neutral line), null for an adult */
export function ageCase(f: Pick<PlaceFacts, 'adultAt' | 'underage'>, now: number): 'age' | 'age.minor' | null {
	if (placeAdultOf(f, now)) return null;
	return typeof f.adultAt === 'number' && Number.isFinite(f.adultAt) ? 'age.minor' : f.underage ? 'age.minor' : 'age';
}
/** reading a place chat (text, captions, waveforms, the header count): the `place` switch, 18+, and a checked email live */
export function readRefusal(f: PlaceFacts, sw: Pick<PlaceSwitches, 'place'>, now: number): PlaceRefusalCode | null {
	if (sw.place === 'off') return 'full';
	if (!placeAdultOf(f, now)) return 'age';
	if (f.live && !f.verified) return 'verify';
	return null;
}
/** posting text: reading, then the lot open, the room and global text switches, no `place` or `chat` ban */
export function postRefusal(f: PlaceFacts, sw: PlaceSwitches, now: number): PlaceRefusalCode | null {
	const r = readRefusal(f, sw, now);
	if (r) return r;
	if (f.bans.includes('place') || f.bans.includes('chat')) return 'banned';
	if (!sw.open) return 'shut';
	if (sw.place === 'readonly' || sw.roomText === 'readonly') return 'paused';
	return null;
}
/** turning voice notes on: 18+ and a checked email, always (dev too) */
export function turnOnRefusal(f: PlaceFacts, now: number): PlaceRefusalCode | null {
	if (!placeAdultOf(f, now)) return 'age';
	if (!f.verified) return 'verify';
	return null;
}
/**
 * Sending a voice note (§5.4 step 3), in this order: 18+, a checked email (always), voice on, an account a day old
 * (÷ TIME_SCALE), no `voice`, `place` or `chat` ban, the lot open, the room's voice on, the `place` switch on, the global
 * voice switch `on` (or `staff` for an admin).
 */
export function sendRefusal(f: PlaceFacts, sw: PlaceSwitches, now: number): PlaceRefusalCode | null {
	if (sw.place === 'off') return 'full';
	if (!placeAdultOf(f, now)) return 'age';
	if (!f.verified) return 'verify';
	if (!f.voiceOn) return 'voiceOff';
	if (f.accountAgeMs < f.newAccountMs) return 'tooNew';
	if (f.bans.length) return 'banned';
	if (!sw.open) return 'shut';
	if (sw.roomVoice === 'off' || sw.place === 'readonly') return 'paused';
	if (!(sw.voice === 'on' || (sw.voice === 'staff' && f.isAdmin))) return 'full';
	return null;
}
/**
 * Why this viewer may not hear voice notes, or null (§2.4): 18+, a checked email (always), voice on, an account a day old,
 * and the global switch not `off` (`staff`: admins only). Per-note checks (block, mute, reported) come on top.
 */
export function hearLock(f: PlaceFacts, sw: Pick<PlaceSwitches, 'voice' | 'place'>, now: number): VoiceLock | null {
	if (sw.place === 'off') return 'paused';
	if (!placeAdultOf(f, now)) return 'age';
	if (!f.verified) return 'verify';
	if (!f.voiceOn) return 'off';
	if (f.accountAgeMs < f.newAccountMs) return 'new';
	if (sw.voice === 'off' || (sw.voice === 'staff' && !f.isAdmin)) return 'paused';
	return null;
}

// ---------------------------------------------------------------- what a voice note may be (§4.3, §5.4)

/** the byte cap for a format (mp4 may rise after the phone spike, §4.3) */
export const voiceMaxBytes = (format: VoiceFormat, caps: Pick<PlaceCaps, 'voiceMaxBytes' | 'mp4MaxBytes'> = PLACE_CHAT): number => (format === 'mp4' ? caps.mp4MaxBytes : caps.voiceMaxBytes);
/** the rate ceiling: at most 2,048 + durationMs × 9 bytes (72 kbit/s plus 2 KiB), so a "1 s" note cannot carry half a megabyte */
export const rateCeiling = (format: VoiceFormat, durationMs: number, caps: Pick<PlaceCaps, 'rateSlackBytes' | 'rateBytesPerMs' | 'mp4BytesPerMs'> = PLACE_CHAT): number =>
	caps.rateSlackBytes + Math.max(0, durationMs) * (format === 'mp4' ? caps.mp4BytesPerMs : caps.rateBytesPerMs);
/** the most bytes a note of this declared format and length may have: the cap and the rate ceiling together */
export const voiceByteLimit = (format: VoiceFormat, durationMs: number, caps: Pick<PlaceCaps, 'voiceMaxBytes' | 'mp4MaxBytes' | 'rateSlackBytes' | 'rateBytesPerMs' | 'mp4BytesPerMs'> = PLACE_CHAT): number =>
	Math.min(voiceMaxBytes(format, caps), rateCeiling(format, durationMs, caps));
/** 64 integers 0..255: 'badAudio' when malformed, 'badAudio.silent' when the highest is under 3, else null */
export function peaksProblem(peaks: unknown): 'badAudio' | 'badAudio.silent' | null {
	if (!Array.isArray(peaks) || peaks.length !== PLACE_CHAT.peaks) return 'badAudio';
	let max = 0;
	for (const v of peaks) {
		if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 255) return 'badAudio';
		if (v > max) max = v;
	}
	return max < PLACE_CHAT.silentPeak ? 'badAudio.silent' : null;
}
/**
 * The declared fields of POST /api/place/voice/start (§5.4 step 4), refusal key or null: the format, 1,000 to 60,500 ms,
 * 1,024 bytes to the format's cap and the rate ceiling, the peaks. (The caption goes through the contact filter apart.)
 */
export function declaredProblem(d: { format: unknown; durationMs: unknown; bytes: unknown; peaks: unknown }, caps: PlaceCaps = PLACE_CHAT): string | null {
	if (d.format !== 'webm' && d.format !== 'ogg' && d.format !== 'mp4') return 'badAudio';
	const ms = d.durationMs;
	const bytes = d.bytes;
	if (typeof ms !== 'number' || !Number.isInteger(ms) || typeof bytes !== 'number' || !Number.isInteger(bytes)) return 'badAudio';
	const p = peaksProblem(d.peaks);
	if (p) return p;
	if (ms < caps.voiceMinMs || ms > caps.declaredMaxMs) return 'long.voice';
	if (bytes < caps.voiceMinBytes) return 'badAudio';
	if (bytes > voiceByteLimit(d.format, ms, caps)) return 'long.voice';
	return null;
}

/**
 * What the server makes of a note the walker measured (§5.4 step 5): the sniffed format must equal the declared one
 * (`badAudio`, 415), the measured length must be 700 to 61,000 ms (`long`, 400) and within 2,000 ms of the declared length
 * (`badAudio`). Null when the note may be stored.
 */
export function noteVerdict(
	measured: { format: VoiceFormat; durationMs: number },
	declared: { format: VoiceFormat; durationMs: number },
	caps: Pick<PlaceCaps, 'measuredMinMs' | 'measuredMaxMs' | 'driftMs'> = PLACE_CHAT
): { code: 'badAudio' | 'long'; why: string } | null {
	if (measured.format !== declared.format) return { code: 'badAudio', why: `format ${measured.format}` };
	if (!(measured.durationMs >= caps.measuredMinMs && measured.durationMs <= caps.measuredMaxMs)) return { code: 'long', why: 'length' };
	if (Math.abs(measured.durationMs - declared.durationMs) > caps.driftMs) return { code: 'badAudio', why: 'drift' };
	return null;
}

// ---------------------------------------------------------------- the hourly keys (§6.2)

const HOUR_MS = 3_600_000;
/** the hour a note's key belongs to: the hour it expires in */
export const khourOf = (expiresAt: number) => Math.floor(expiresAt / HOUR_MS);
/** the kek slot of hour H */
export const kekSlot = (hour: number, slots: number = PLACE_CHAT.kekSlots) => ((hour % slots) + slots) % slots;
/** a slot's hour has fully passed: it may be wiped (unless an upload reservation still holds it) */
export const hourPassed = (hour: number, now: number) => (hour + 1) * HOUR_MS <= now;

// ---------------------------------------------------------------- activity (§3.1)

/** quiet (0), some talk (1: 3+ messages from 2+ senders), busy (2: 10+ from 3+), over the last 24 hours */
export function talkLevel(msgs: number, senders: number): 0 | 1 | 2 {
	const { talkBusy, talkSome } = PLACE_CHAT;
	if (msgs >= talkBusy.msgs && senders >= talkBusy.senders) return 2;
	if (msgs >= talkSome.msgs && senders >= talkSome.senders) return 1;
	return 0;
}
/** 💬 in Around here: 2+ messages from 2+ senders in the last 30 minutes */
export const recentTalk = (msgs: number, senders: number) => msgs >= PLACE_CHAT.recent.msgs && senders >= PLACE_CHAT.recent.senders;

// ---------------------------------------------------------------- the contact filter (§5.4)

/** other apps' handles, after look-alike folding: "add me on snap ada_x", "IG: @ada.x", "telegram: x_y" */
export const OTHER_APP_HANDLE = /\b(snap(chat)?|sc|insta(gram)?|ig|tiktok|telegram|tg|whats\s?app|wa|discord|facebook|fb)\b\s*[:@-]?\s*@?[a-z0-9_.]{3,}/i;
/** a link or phone finder with billboards.ts contactBait's shape (the server passes the real one) */
export type ContactBait = (text: string, phones: 'any' | 'dialled') => 'link' | 'phone' | null;
/**
 * The place-chat contact filter on text and captions, given billboards.ts's `contactBait` and `skeleton` (server code; the
 * server's gates.ts binds them as `placeContact`): any run of 10+ digits or any name.domain, a dialled number or a known
 * link, or another app's handle after look-alike folding. Returns why, or null.
 */
export function placeContactWith(t: string, bait: ContactBait, skeleton: (s: string) => string): 'link' | 'phone' | 'handle' | null {
	const any = bait(t, 'any');
	if (any) return any;
	const dialled = bait(t, 'dialled');
	if (dialled) return dialled;
	const folded = skeleton(t).toLowerCase();
	const re = new RegExp(OTHER_APP_HANDLE.source, 'gi');
	for (let m = re.exec(folded); m; m = re.exec(folded)) {
		const rest = m[0].slice(m[1].length);
		const word = /[a-z0-9_.]+$/.exec(rest)?.[0] ?? '';
		// "snap out of it": a plain word after the app's name is talk. A handle is marked (':' '@' before it), has a digit,
		// '_' or '.' in it, or is any word that is not on the short list of ordinary ones ("add me on snap adaobi")
		if (!/[:@]/.test(rest) && !/[0-9_.]/.test(word) && PLAIN_AFTER.has(word)) continue;
		return 'handle';
	}
	return null;
}
/** ordinary words that follow "snap", "wa", "sc", "ig", "fb" in talk; never handles on their own */
const PLAIN_AFTER = new Set(['out', 'off', 'back', 'into', 'shot', 'shots', 'judgement', 'judgment', 'decision', 'election', 'for', 'and', 'the', 'too', 'was', 'wan', 'fit', 'not', 'dey', 'don', 'una', 'you', 'him', 'her', 'them', 'this', 'that', 'pic', 'pics', 'photo', 'photos', 'picture', 'pictures', 'with', 'then', 'when']);
