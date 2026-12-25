/**
 * Place chats and voice notes (docs/PLACE-CHAT-SPEC.md §5.6): the wire shapes, every number and every server refusal line,
 * shared by the server (src/lib/server/placechat/), the voice client (src/lib/client/voice/) and the UI. Types and
 * constants only: no imports at run time, so the client, the server and the tsx scripts (vn-rules, vn-fuzz, vn-retention)
 * all read the same values. Frozen after t0: changes go through the orchestrator, because the notices quote these numbers.
 */
import type { City } from '#lib/game/types.ts';
import type { Look } from '#lib/game/avatar.ts';

export type PlaceChannel = string; // `place:${City}:${placeId}`, checked by placeKey() (src/lib/game/placeChat.ts)
export type VoiceFormat = 'webm' | 'ogg' | 'mp4';
export const VOICE_FORMATS: readonly VoiceFormat[] = ['webm', 'ogg', 'mp4'];
/** the Content-Type the server sends for each stored, server-verified format */
export const VOICE_MIME: Record<VoiceFormat, string> = { webm: 'audio/webm', ogg: 'audio/ogg', mp4: 'audio/mp4' };
export type ReportReason = 'child' | 'selfharm' | 'sexual' | 'abuse' | 'scam' | 'spam' | 'underage' | 'other';
/** child first (§3.6, §0.5 #10) */
export const REPORT_REASONS: readonly ReportReason[] = ['child', 'selfharm', 'sexual', 'abuse', 'scam', 'spam', 'underage', 'other'];
export type VoiceLock = 'off' | 'age' | 'verify' | 'new' | 'paused';

/** the global switches in app_flags (§5.1); no row: 'on' in dev, 'off' on the live site */
export type VoiceSwitch = 'off' | 'staff' | 'listen' | 'on';
export type PlaceSwitch = 'on' | 'readonly' | 'off';
export const VOICE_SWITCHES: readonly VoiceSwitch[] = ['off', 'staff', 'listen', 'on'];
export const PLACE_SWITCHES: readonly PlaceSwitch[] = ['on', 'readonly', 'off'];
export type BanScope = 'voice' | 'place' | 'chat';
export type BanReason = 'spam' | 'abuse' | 'scam' | 'sexual' | 'child' | 'underage' | 'other' | 'auto';

export type PlaceRefusalCode =
	| 'locked' | 'away' | 'age' | 'verify' | 'voiceOff' | 'tooNew' | 'banned' | 'shut' | 'paused'
	| 'slow' | 'full' | 'badAudio' | 'long' | 'contact' | 'empty' | 'self' | 'notFound';
export const PLACE_CODES: readonly PlaceRefusalCode[] = ['locked', 'away', 'age', 'verify', 'voiceOff', 'tooNew', 'banned', 'shut', 'paused', 'slow', 'full', 'badAudio', 'long', 'contact', 'empty', 'self', 'notFound'];
export interface PlaceRefusal { error: string; code: PlaceRefusalCode; retryMs?: number }
export const PLACE_STATUS: Record<PlaceRefusalCode, number> = {
	locked: 403, away: 403, age: 403, verify: 403, voiceOff: 403, tooNew: 403, banned: 403, shut: 403, paused: 403,
	slow: 429, full: 503, badAudio: 415, long: 400, contact: 400, empty: 400, self: 400, notFound: 404
};

export interface PlaceVoice {
	/** the id in /api/place/voice/<id>; null when this viewer may not hear voice notes */
	id: string | null;
	format: VoiceFormat;
	durationMs: number;   // server-measured
	bytes: number;
	peaks: number[];      // 64 values, 0..255
	locked: VoiceLock | null;
}
/**
 * What the thread holds of one message: the server sends it as a `PlaceWireMessage` (no look: each sender's look comes
 * once per page in `senders`; waveform peaks packed in a 64-character string) and `hydrateMessage` makes this.
 */
export interface PlaceMessage {
	id: number;
	handle: string;
	look: Look | null;    // read from the sender's state at read time, as rooms do
	mine: boolean;
	kind: 'text' | 'voice';
	body: string;         // text, or the caption ('' none)
	at: number;
	expiresAt: number;
	voice?: PlaceVoice;
	/** only on the reader's own messages: hidden while a moderator checks it */
	hidden?: true;
	/** lets this reader report this message from anywhere while it is live (§7.2): 22 chars, HMAC, memory-keyed */
	seen: string;
}
/** what the server sends of one voice note: `peaks` is packPeaks() of the 64 stored values (6 bits each, one character each) */
export type PlaceWireVoice = Omit<PlaceVoice, 'peaks'> & { peaks: string };
/** one message on the wire (GET /api/place/chat, POST /api/place/say, PUT /api/place/voice/upload/<id>) */
export type PlaceWireMessage = Omit<PlaceMessage, 'look' | 'voice'> & { voice?: PlaceWireVoice };
/** a sender's profile for the page: sent once per page for every handle in `messages`, whatever the number of messages */
export interface PlaceSender { look: Look | null }
export type PlaceSenders = Record<string, PlaceSender>;

const PEAK_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** 0..255 values as one base64url character each (6 bits: 64 levels, plenty for 64 bars): 64 peaks are 64 characters */
export function packPeaks(peaks: ArrayLike<number>): string {
	let out = '';
	for (let i = 0; i < peaks.length; i++) out += PEAK_CHARS[Math.max(0, Math.min(63, Math.round((peaks[i] * 63) / 255)))];
	return out;
}
/** packPeaks back to 0..255 values (to the nearest of the 64 levels); an unknown character reads as 0 */
export function unpackPeaks(packed: string): number[] {
	const out: number[] = [];
	for (let i = 0; i < packed.length; i++) {
		const q = PEAK_CHARS.indexOf(packed[i]);
		out.push(q < 0 ? 0 : Math.round((q * 255) / 63));
	}
	return out;
}
/** a wire message and its page's senders as the thread holds it */
export function hydrateMessage(w: PlaceWireMessage, senders: ReadonlyMap<string, PlaceSender> | PlaceSenders | null | undefined): PlaceMessage {
	const { voice, ...rest } = w;
	const sender = senders instanceof Map ? senders.get(w.handle) : senders && Object.prototype.hasOwnProperty.call(senders, w.handle) ? (senders as PlaceSenders)[w.handle] : undefined;
	const out: PlaceMessage = { ...rest, look: sender?.look ?? null };
	if (voice) out.voice = { ...voice, peaks: unpackPeaks(voice.peaks) };
	return out;
}

export interface PlaceKeeper {
	name: string | null;  // 'Mama Kemi', 'Bros Emeka'; null for a role or a tip
	role: string;         // 'keeper', 'The usher', 'Security', 'The barman', 'The host'
	tip: boolean;         // a venue that stands for a real organisation: '💡 Japa tip', no character (§3.3)
	home: boolean;        // the keeper has gone home (the lot is shut)
}
export interface PlaceRoom {
	channel: PlaceChannel;
	city: City;
	place: string;
	name: string;
	emoji: string;
	open: boolean;
	opensText: string | null;   // lotOpensText as it is while shut: 'Opens 07:00' or 'Opens Mon 08:00'
	keeper: PlaceKeeper | null; // filled by the server (§3.3); null only if nothing fits
	here: number;               // others here who can read, active 10 min, no block either way
	text: 'on' | 'readonly';
	voice: 'on' | 'off';        // the room switch and the global switch together, for this viewer
	talk: 0 | 1 | 2;            // quiet, some, busy (§3.1)
}
export interface PlaceMe {
	voice: 'on' | 'off';        // the player's own switch
	post: PlaceRefusalCode | null;  // why this player cannot post text now
	send: PlaceRefusalCode | null;  // why this player cannot send a voice note now
	hear: boolean;
}
export interface PlaceGone { id: number; why: 'hidden' | 'removed' | 'unsent' }
/** `senders`: every handle in `messages` once, with its look (a page of 51 messages by 17 people carries 17 looks, not 51) */
export interface PlaceThreadData { room: PlaceRoom; messages: PlaceWireMessage[]; senders: PlaceSenders; gone: PlaceGone[]; me: PlaceMe }
export interface PlaceActivity {
	city: City;
	talk: Record<string, 1 | 2>;   // place id → some / busy (only places past the floor)
	recent: string[];              // place ids with talk in the last 30 minutes
	busier: { id: string; name: string; emoji: string; km: number; here: number } | null; // nearest to the player
}
export interface VoiceStart { c: PlaceChannel; format: VoiceFormat; durationMs: number; bytes: number; peaks: number[]; caption?: string }

// ---------------------------------------------------------------- route replies (§5.3)

/** POST /api/place/voice/start → */
export interface VoiceStartReply { uploadId: string; maxBytes: number }
/** POST /api/place/say and PUT /api/place/voice/upload/<id> → */
export interface PlaceMessageReply { message: PlaceWireMessage; senders: PlaceSenders }
/** POST /api/place/voice/settings { on } → */
export interface VoiceSettingsReply { voice: 'on' | 'off'; deleted: number }
/** POST /api/place/unsend { c, id } → */
export interface PlaceUnsendReply { ok: true }
/** POST /api/place/forget {} → */
export interface PlaceForgetReply { deleted: number }
/** POST /api/place/report { c, id, reason, seen? } (M) */
export interface PlaceReportBody { c: PlaceChannel; id: number; reason: ReportReason; seen?: string }
/** GET /api/place/chat when the player is at no chat place: the client hides the thread (§5.3, §14) */
export type PlaceThreadReply = PlaceThreadData;

// ---------------------------------------------------------------- the numbers

export const PLACE_CHAT = {
	keepMs: 24 * 3_600_000,          // text and voice live this long, real time
	page: 60, textKeep: 500, textMax: 240, captionMax: 120,
	goneWindowMs: 15 * 60_000,       // how long `gone` reports a changed id; rows in state 2 and 3 are deleted after it
	voiceMinMs: 1_000, voiceMaxMs: 60_000,          // client
	measuredMinMs: 700, measuredMaxMs: 61_000, driftMs: 2_000, // server
	voiceMinBytes: 1_024, voiceMaxBytes: 524_288, clientStopBytes: 500_000,
	declaredMaxMs: 60_500,           // the longest `durationMs` start accepts (§5.4 step 4)
	peaks: 64, silentPeak: 3, bitrate: 24_000,
	// what a file may carry besides audio (§5.4); mp4 values may rise after the phone spike (§4.3, §12.10)
	overheadMax: 16_384, rateSlackBytes: 2_048, rateBytesPerMs: 9, nestMax: 8,
	mp4MaxBytes: 524_288, mp4BytesPerMs: 9,
	// voice caps (§7.9)
	perUserDay: 20, perRoomLive: 150, perRoom10Min: 30, perSenderRoomLive: 10,
	// text caps (§7.9)
	textPerHour: 60, textPerDay: 300, textPerHourNew: 10, textRoomsHour: 15, sameTextMs: 3_600_000,
	// reading and listening caps, counted in memory only (§7.9)
	readPlacesHour: 20, readPlacesDay: 60, hearNotesDay: 150, hearBytesDay: 40 * 1024 ** 2, audioInFlight: 64,
	liveBytesMax: 2 * 1024 ** 3,     // JAPA_VN_LIVE_GB may raise it (at most 20)
	heldBytesMax: 512 * 1024 ** 2, heldSoftShare: 0.75, heldPerOpener: 16 * 1024 ** 2, diskFreeMin: 5 * 1024 ** 3,
	uploadTtlMs: 120_000, uploadsMax: 100, bodiesAtOnce: 16,
	newAccountMs: 24 * 3_600_000,    // ÷ TIME_SCALE, like money rules: sending AND hearing
	establishedMs: 7 * 24 * 3_600_000,
	hideAt: 3, soloChildPerDay: 2, soloChildPerAuthorMs: 24 * 3_600_000,
	holdDays: 14, holdUrgentDays: 30, legalMaxDays: 365, caseKeepDays: 180, caseMaxDays: 545,
	autoPauseHidden: 3, autoPauseReporters: 4, autoPauseNets: 2, autoPauseMs: 24 * 3_600_000,
	nudgeAfterMs: 24 * 3_600_000, failSafeUrgentMs: 48 * 3_600_000, failSafeStale: 20, failSafeStaleMs: 7 * 24 * 3_600_000,
	sweepEveryMs: 60_000, sweepStaleMs: 10 * 60_000, kekSlots: 26,
	activityTtlMs: 60_000, hereMemoMs: 10_000, activeMs: 10 * 60_000,
	talkSome: { msgs: 3, senders: 2 }, talkBusy: { msgs: 10, senders: 3 }, recent: { ms: 30 * 60_000, msgs: 2, senders: 2 },
	clientCacheBytes: 8 * 1024 ** 2, micWaitMs: 2_000, tapMs: 350,
	adminUnlockMs: 30 * 60_000,
	noticeVersion: 1
} as const;
/** the caps a test may lower through the dev-only POST /api/dev/place-caps (§5.3): every plain number in PLACE_CHAT */
export type PlaceCapKey = { [K in keyof typeof PLACE_CHAT]: (typeof PLACE_CHAT)[K] extends number ? K : never }[keyof typeof PLACE_CHAT];
/** the numbers the server works with: PLACE_CHAT, with JAPA_VN_LIVE_GB and (dev only) /api/dev/place-caps applied */
export type PlaceCaps = Record<PlaceCapKey, number>;

/**
 * Server refusal text, one per code and case (§3.11). Keys are `<code>` or `<code>.<case>`; {place}, {date}, {time} and
 * {n} are filled by the server. Plain English only (keeper lines, the one place for Pidgin, live in placeChatCopy.ts).
 */
export const PLACE_TEXT: Record<string, string> = {
	locked: "There's no group chat here.",
	'locked.home': 'Homes have no group chat.',
	'locked.login': 'Log in first.',
	away: "You're not at {place} now. Its chat is for the people there.",
	'away.bar': 'You left {place}. Its chat stays with the people there.',
	'away.nowhere': "You're not at a place with a group chat now.",
	age: 'Answer one question to join place chats.',
	'age.minor': 'Place chats open at 18. Everything else in Japa is yours.',
	verify: 'Check your email first: place chats need a checked email.',
	'verify.voice': 'Voice notes need a checked email.',
	voiceOff: 'Turn on voice notes first.',
	tooNew: 'New accounts can send voice notes after their first day. Typing works now.',
	banned: "You can't send voice notes until {date}. Typing still works.",
	'banned.place': "You can't post in place chats until {date}.",
	'banned.chat': "You can't post in chats until {date}.",
	'banned.open': 'a moderator lifts it',
	shut: '🔒 {place} is shut. {opens}',
	paused: 'Voice notes are paused here for now. Typing works.',
	'paused.text': 'This chat is read-only for now.',
	slow: 'Wait {n} s.',
	'slow.day': "You've sent 20 voice notes today. Type, or try again at {time}.",
	'slow.room': 'Lots of voice notes here today. Type instead.',
	'slow.sender': 'You have 10 voice notes here already. Wait for some to go.',
	'slow.hour': "You've sent a lot of messages this hour. Try again at {time}.",
	'slow.same': 'You just said that somewhere else. Say something new here.',
	'slow.read': "You've looked into a lot of place chats this hour. Try again at {time}.",
	'slow.hear': "You've played a lot of voice notes today. Try again tomorrow.",
	full: 'Voice notes are resting for now. Typing works.',
	'full.place': 'Place chats are resting for now.',
	badAudio: "That recording didn't work. Try again.",
	'badAudio.silent': 'That note was silent. Check your mic.',
	long: 'Keep it under 240 characters.',
	'long.voice': 'Voice notes are 60 seconds at most.',
	'long.caption': 'Keep the caption under 120 characters.',
	contact: "No phone numbers, links or other apps' handles in place chats. Keep your details to yourself.",
	empty: 'Write something first.',
	self: "That's yours.",
	notFound: 'That has already gone.'
};
/** fills {place}, {date}, {time}, {n}, {opens} in a PLACE_TEXT line (missing values become '') */
export function placeText(key: string, fill: Record<string, string | number> = {}): string {
	const line = PLACE_TEXT[key] ?? PLACE_TEXT[key.split('.')[0]] ?? '';
	return line.replace(/\{(\w+)\}/g, (_m, k: string) => (fill[k] === undefined ? '' : String(fill[k]))).replace(/\s+$/, '');
}

/** client-side metric keys this feature may send to POST /api/metric (phase 2, §13.1) */
export const PLACE_CLIENT_METRICS = ['vn:cantplay'] as const;
