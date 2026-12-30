/**
 * Voice notes: the switch, start, upload and play (docs/PLACE-CHAT-SPEC.md §3.8, §3.9, §5.4, §5.5, §7.9). WIRED LAYER.
 *
 * start checks every gate and cap before any audio moves and reserves an upload in memory; the PUT re-checks them (they
 * can change in two minutes), reads the exact reserved length, sniffs and measures the bytes itself (sniff.ts), then
 * encrypts and stores them (audio.ts). Playing answers one uniform 404 for every refusal about a note, so nothing tells
 * a guesser whether a note exists, expired, or is simply not theirs to hear.
 */
import { statfsSync } from 'node:fs';
import { sqlite } from '#lib/server/db/index.ts';
import { allow } from '#lib/server/ratelimit.ts';
import { bump } from '#lib/server/db/metrics.ts';
import { cleanText } from '#lib/server/trust.ts';
import { declaredProblem, hearLock, noteVerdict, sendRefusal, turnOnRefusal } from '#lib/game/placeChat.ts';
import { PLACE_CHAT, VOICE_MIME, type VoiceFormat, type VoiceSettingsReply, type VoiceStartReply } from '#lib/sim/placeChat.ts';
import { PlaceError, placeError, refusePlace } from './http.ts';
import { placeHooks, placeStore } from './index.ts';
import { NOTE_ID_RE, openNote, parseRange, reservationFor, reserveUpload, storeNote, sweepStale } from './audio.ts';
import { getMessage, getVoiceByMessage, st, type Reservation } from './store.ts';
import { sniff, SniffError } from './sniff.ts';
import { activeBans, factsOf, keyOf, listenFull, noteListen, placeContact, placeSwitch, switchesFor, untilTomorrow, whoAt, type PlaceWho } from './gates.ts';
import { ageCaseKey, cityTime, dropMessages, gateError, hidesAccount, liveNotesOf, placeChannelFor, polledNow, reportedBy, wireOne, type PlaceUser } from './thread.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------- the switch (§3.8, §3.9)

const qSetVoice = sqlite.prepare('UPDATE users SET voice_on = ?, voice_notice = ? WHERE id = ?');
const qVoice = sqlite.prepare('SELECT voice_on AS onAt, voice_notice AS notice FROM users WHERE id = ?');
/** the account's own switch: on, and turned on under the current notice */
export function voiceSettingNow(userId: number): boolean {
	const r = qVoice.get(userId) as { onAt: number; notice: number } | undefined;
	return !!r && r.onAt > 0 && r.notice === PLACE_CHAT.noticeVersion;
}
/**
 * POST /api/place/voice/settings { on }. On needs 18+ and a checked email (always, dev too); it stores the time and the
 * notice version (the notice at collection, NDPA s.27). Off is always allowed: it stores 0 and, because the switch is
 * consent, deletes the account's live voice notes at once (files zero-filled). Typed messages stay; held copies for open
 * reports stay with their cases.
 */
export function voiceSettings(user: PlaceUser, on: boolean, now: number): VoiceSettingsReply {
	const w = whoAt(user);
	if (!w) throw placeError('notFound');
	if (on) {
		const bans = activeBans(w.userId, now);
		const why = turnOnRefusal(factsOf(w, now, bans), now);
		if (why === 'age') throw placeError('age', ageCaseKey(w, bans, now));
		if (why === 'verify') throw placeError('verify', 'verify.voice');
		qSetVoice.run(now, PLACE_CHAT.noticeVersion, w.userId);
		return { voice: 'on', deleted: 0 };
	}
	qSetVoice.run(0, 0, w.userId);
	const deleted = dropMessages(liveNotesOf(w.userId, now), 3, now);
	return { voice: 'off', deleted };
}

// ---------------------------------------------------------------- start (§5.4)

interface Declared {
	format: VoiceFormat;
	durationMs: number;
	bytes: number;
	peaks: number[];
	caption: string;
}
/** the declared fields of a start, checked (§5.4 step 4) */
function declared(body: Record<string, unknown>): Declared {
	const caps = placeStore().caps;
	const d = { format: body.format, durationMs: body.durationMs, bytes: body.bytes, peaks: body.peaks };
	const why = declaredProblem(d, caps);
	if (why) throw placeError(why === 'long.voice' ? 'long' : 'badAudio', why);
	const caption = cleanText(typeof body.caption === 'string' ? body.caption.slice(0, 2000) : '')
		.replace(/\s+/g, ' ')
		.trim();
	if (caption.length > PLACE_CHAT.captionMax) throw placeError('long', 'long.caption');
	if (caption && placeContact(caption)) throw placeError('contact');
	return { format: d.format as VoiceFormat, durationMs: d.durationMs as number, bytes: d.bytes as number, peaks: (d.peaks as number[]).slice(), caption };
}

let diskCheckedAt = 0;
let diskOk = true;
/** at least 5 GiB free on the place store's disk (checked at most every 10 s) */
function diskHasRoom(now: number): boolean {
	if (now - diskCheckedAt < 10_000) return diskOk;
	diskCheckedAt = now;
	try {
		const s = statfsSync(placeStore().dir);
		diskOk = Number(s.bavail) * Number(s.bsize) >= placeStore().caps.diskFreeMin;
	} catch {
		diskOk = true;
	}
	return diskOk;
}
let fullPushedAt = 0;
/**
 * Every gate and cap for sending into `channel` now (§2.4 send, §7.9), the reservation `skip` excluded from the counts
 * (the PUT re-checks with its own reservation left out). Throws PlaceError.
 */
function sendChecks(w: PlaceWho, channel: string, bytes: number, now: number, skip: string | null): void {
	const s = placeStore();
	const caps = s.caps;
	const bans = activeBans(w.userId, now);
	const why = sendRefusal(factsOf(w, now, bans), switchesFor(channel, now), now);
	if (why) throw gateError(why, w, channel, now, bans, 'send');
	if (sweepStale(s, now)) throw placeError('full');
	if (!diskHasRoom(now)) {
		// §14: the disk is nearly full: new notes stop, text works, the owner is pushed (at most hourly, no content)
		if (now - fullPushedAt > HOUR) {
			fullPushedAt = now;
			placeHooks.pushAdmins?.('Place chat: voice notes stopped, the disk is nearly full.');
		}
		throw placeError('full');
	}
	// uploads in flight count toward the global and room caps; `skip` (the one being replaced or stored) does not
	const inFlight = [...s.uploads.values()].filter((r) => r.uploadId !== skip && !r.done && r.expiresAt > now);
	const flightBytes = inFlight.reduce((n, r) => n + r.bytes, 0);
	if (s.liveBytes + flightBytes + bytes > caps.liveBytesMax) {
		if (now - fullPushedAt > HOUR) {
			fullPushedAt = now;
			placeHooks.pushAdmins?.('Place chat: voice-note storage is full.');
		}
		throw placeError('full');
	}
	// per account: 20 in any 24 hours (retry when the oldest of them turns 24 h)
	const mine = st(s, "SELECT at FROM pc_messages WHERE user_id = ? AND kind = 'voice' AND at > ? ORDER BY at ASC").all(w.userId, now - DAY) as { at: number }[];
	if (mine.length >= caps.perUserDay) {
		const wait = Math.max(1000, mine[mine.length - caps.perUserDay].at + DAY - now);
		throw placeError('slow', 'slow.day', { time: cityTime(w.city, now + wait) }, wait);
	}
	// per account per room: 10 live
	const mineHere = (st(s, "SELECT count(*) AS n FROM pc_messages WHERE user_id = ? AND channel = ? AND kind = 'voice' AND state IN (0, 1) AND expires_at > ?").get(w.userId, channel, now) as { n: number }).n;
	if (mineHere >= caps.perSenderRoomLive) throw placeError('slow', 'slow.sender', {}, 10 * 60_000);
	// per room: 150 live, 30 in any 10 minutes (in-flight uploads to the room count)
	const pending = inFlight.filter((r) => r.channel === channel && r.userId !== w.userId).length;
	const roomLive = (st(s, "SELECT count(*) AS n FROM pc_messages WHERE channel = ? AND kind = 'voice' AND state IN (0, 1) AND expires_at > ?").get(channel, now) as { n: number }).n;
	if (roomLive + pending >= caps.perRoomLive) throw placeError('slow', 'slow.room', {}, HOUR);
	const recent = st(s, "SELECT at FROM pc_messages WHERE channel = ? AND kind = 'voice' AND at > ? ORDER BY at ASC").all(channel, now - 10 * 60_000) as { at: number }[];
	if (recent.length + pending >= caps.perRoom10Min) {
		const first = recent[0]?.at ?? now;
		throw placeError('slow', 'slow.room', {}, Math.max(1000, first + 10 * 60_000 - now));
	}
}

/**
 * POST /api/place/voice/start { c, format, durationMs, bytes, peaks, caption? } → { uploadId, maxBytes } (§5.4): the key
 * and presence, the voice gate, the declared fields, the caps, then a reservation (one per account, 120 s). `maxBytes` is
 * the exact length the PUT must carry. `network` is clientNetwork(ip), for the burst bucket in the route.
 */
export function voiceStart(user: PlaceUser, body: Record<string, unknown>, network: string | null, now: number): VoiceStartReply {
	void network;
	if (placeSwitch() === 'off') throw placeError('full', 'full.place');
	const w = whoAt(user);
	const channel = placeChannelFor(w, body.c, now);
	const me = w!;
	// the gate first (a player who may not send learns why before any field is judged), then the fields, then the caps
	const bans = activeBans(me.userId, now);
	const why = sendRefusal(factsOf(me, now, bans), switchesFor(channel, now), now);
	if (why) throw gateError(why, me, channel, now, bans, 'send');
	const d = declared(body);
	sendChecks(me, channel, d.bytes, now, placeStore().uploadOf.get(me.userId) ?? null);
	const res = reserveUpload(placeStore(), { userId: me.userId, handle: me.handle, channel, format: d.format, durationMs: d.durationMs, bytes: d.bytes, peaks: d.peaks, caption: d.caption }, now);
	if (res === 'full') throw placeError('full');
	polledNow(me.playerId, channel, now);
	return { uploadId: res.uploadId, maxBytes: res.bytes };
}

// ---------------------------------------------------------------- upload (§5.4)

let bodies = 0;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });
const notFound = () => json(404, { error: placeError('notFound').message, code: 'notFound' });
/** one line per refusal, the reason code only (never bytes, captions or ids) */
const logRefusal = (why: string) => console.log(`[placechat] upload refused: ${why}`);

/**
 * PUT /api/place/voice/upload/<uploadId> → { message } (§5.4): same Origin, Sec-Fetch-Site same-origin when sent (403),
 * Content-Type audio/* (415), this account's live reservation (404), Content-Length equal to the reserved bytes (400),
 * presence, the gate and the caps again, at most 16 bodies read at once (503), the sniff (415 badAudio, 400 long), then
 * encrypt and store. A repeated PUT gets the same message with 200, never a second note.
 */
export async function voiceUpload(user: PlaceUser | null, uploadId: string, request: Request, url: URL, now: number): Promise<Response> {
	const origin = request.headers.get('origin');
	const site = request.headers.get('sec-fetch-site');
	if (origin !== url.origin || (site !== null && site !== 'same-origin')) return json(403, { error: 'Cross-site request refused.', code: 'locked' });
	if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('audio/')) return json(415, { error: placeError('badAudio').message, code: 'badAudio' });
	if (!user || !NOTE_ID_RE.test(uploadId)) return notFound();
	const s = placeStore();
	const res = reservationFor(s, uploadId, user.id, now);
	if (!res) return notFound();
	if (res.done) {
		const m = getMessage(s, res.done.messageId);
		if (m) return json(200, wireOne(m, getVoiceByMessage(s, m.id), user.id, null));
		return notFound();
	}
	const len = request.headers.get('content-length');
	if (len === null || !/^\d{1,9}$/.test(len) || Number(len) !== res.bytes) return json(400, { error: placeError('badAudio').message, code: 'badAudio' });
	const w = whoAt(user);
	try {
		if (placeSwitch() === 'off') throw placeError('full', 'full.place');
		const channel = placeChannelFor(w, res.channel, now);
		sendChecks(w!, channel, res.bytes, now, uploadId);
	} catch (e) {
		if (e instanceof PlaceError) return refusePlace(e);
		throw e;
	}
	if (bodies >= s.caps.bodiesAtOnce) return refusePlace(placeError('full', 'full', {}, 2000));
	bodies++;
	let bytes: Uint8Array;
	try {
		bytes = new Uint8Array(await request.arrayBuffer());
	} catch {
		bodies--;
		return json(400, { error: placeError('badAudio').message, code: 'badAudio' });
	}
	bodies--;
	if (bytes.length !== res.bytes) return json(400, { error: placeError('badAudio').message, code: 'badAudio' });
	const verdict = judge(bytes, res);
	if (verdict) {
		logRefusal(verdict.why);
		return refusePlace(placeError(verdict.code, verdict.code === 'long' ? 'long.voice' : 'badAudio'));
	}
	const stored = storeNote(s, { channel: res.channel, userId: res.userId, handle: res.handle, caption: res.caption, format: res.format, durationMs: measured.get(res) ?? res.durationMs, peaks: res.peaks }, bytes, now);
	measured.delete(res);
	if (stored === 'full') return refusePlace(placeError('full'));
	res.done = { messageId: stored.message.id };
	bump('vn:sent', now);
	return json(200, wireOne(stored.message, stored.voice, user.id, null));
}
/** the measured length of a reservation's bytes, between judge() and storeNote() */
const measured = new WeakMap<Reservation, number>();
/** the sniff and the length rules (§5.4 step 5); null when the bytes may be stored */
function judge(bytes: Uint8Array, res: Reservation): { code: 'badAudio' | 'long'; why: string } | null {
	const caps = placeStore().caps;
	let out;
	try {
		out = sniff(bytes, { overheadMax: caps.overheadMax, nestMax: caps.nestMax, rateSlackBytes: caps.rateSlackBytes, rateBytesPerMs: caps.rateBytesPerMs, mp4BytesPerMs: caps.mp4BytesPerMs });
	} catch (e) {
		return { code: 'badAudio', why: e instanceof SniffError ? e.reason : 'crash' };
	}
	const v = noteVerdict(out, res, caps);
	if (v) return v;
	measured.set(res, out.durationMs);
	return null;
}

// ---------------------------------------------------------------- play (§5.5)

let audioInFlight = 0;
const NOT_FOUND_HEADERS = { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' };
const notFoundAudio = () => new Response('Not found', { status: 404, headers: NOT_FOUND_HEADERS });
const CHUNK = 64 * 1024;

/**
 * GET and HEAD /api/place/voice/<noteId> (§5.5). First the checks that say nothing about any note: 64 audio responses in
 * flight server-wide (503 full, Retry-After 2), the vnget bucket (live site) and the daily listening cap (429 slow). Then
 * every refusal is the same 404: logged out, a malformed id, a navigation or cross-site load (Sec-Fetch), a note that does
 * not exist, has expired (checked here, so a late sweep never serves it) or is not shown, a listener who is not at the
 * note's place now or may not hear voice notes, a block either way, a mute, a note the listener reported, a wiped key or
 * a failed tag. The body is the server's own type, private no-store, nosniff, attachment, a sandbox CSP, CORP same-origin,
 * no ETag or Last-Modified; one `bytes=` range is honoured (206), several or garbage get the whole note.
 */
export async function voicePlay(user: PlaceUser | null, noteId: string, request: Request, now: number): Promise<Response> {
	const s = placeStore();
	if (audioInFlight >= s.caps.audioInFlight) return new Response(JSON.stringify({ error: placeError('full').message, code: 'full', retryMs: 2000 }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'Retry-After': '2' } });
	if (!user) return notFoundAudio();
	const head = request.method === 'HEAD';
	if (!allow(`vnget:${user.id}`, 3, 12)) return refusePlace(placeError('slow', 'slow', { n: 1 }, 1000));
	if (!head && listenFull(user.id, now)) {
		const wait = untilTomorrow(now);
		return refusePlace(placeError('slow', 'slow.hear', {}, wait));
	}
	if (!NOTE_ID_RE.test(noteId)) return notFoundAudio();
	const mode = request.headers.get('sec-fetch-mode');
	const dest = request.headers.get('sec-fetch-dest');
	const site = request.headers.get('sec-fetch-site');
	if (mode === 'navigate' || (dest !== null && dest !== 'audio' && dest !== 'video' && dest !== 'empty') || (site !== null && site !== 'same-origin')) return notFoundAudio();

	audioInFlight++;
	let released = false;
	const release = () => {
		if (!released) {
			released = true;
			audioInFlight--;
		}
	};
	try {
		const note = await openNote(s, noteId, now);
		if (!note) return (release(), notFoundAudio());
		const w = whoAt(user);
		if (!w || keyOf(w, now) !== note.message.channel) return (release(), notFoundAudio());
		const bans = activeBans(w.userId, now);
		if (hearLock(factsOf(w, now, bans), switchesFor(note.message.channel, now), now) !== null) return (release(), notFoundAudio());
		if (note.message.userId !== w.userId && hidesAccount(w.playerId, note.message.userId)) return (release(), notFoundAudio());
		if (reportedBy(w.userId).has(note.message.id)) return (release(), notFoundAudio());

		const plain = note.plain;
		const size = plain.length;
		const range = parseRange(request.headers.get('range'), size);
		const headers: Record<string, string> = {
			'Content-Type': VOICE_MIME[note.voice.format],
			'Accept-Ranges': 'bytes',
			'Cache-Control': 'private, no-store',
			'X-Content-Type-Options': 'nosniff',
			'Content-Disposition': 'attachment; filename="voice-note"',
			'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
			'Cross-Origin-Resource-Policy': 'same-origin'
		};
		if (range.status === 416) {
			release();
			return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
		}
		const start = range.status === 206 ? range.start : 0;
		const end = range.status === 206 ? range.end : size - 1;
		const length = end - start + 1;
		headers['Content-Length'] = String(length);
		if (range.status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
		// every response that carries audio counts toward the daily cap (§7.9), whatever its range: a note fetched in
		// pieces (bytes=0-1 then bytes=1-, or suffix ranges) is counted once per piece with the bytes actually sent.
		// Only the two-byte probe at the start (bytes=0-1, iOS) is free; it carries nothing worth harvesting.
		if (!head && !(start === 0 && length <= 2)) {
			noteListen(w.userId, length, now);
			if (start === 0) bump('vn:play', now);
		}
		if (head) {
			release();
			return new Response(null, { status: range.status, headers });
		}
		let off = start;
		const body = new ReadableStream<Uint8Array>({
			pull(controller) {
				if (off > end) {
					controller.close();
					release();
					return;
				}
				const stop = Math.min(end + 1, off + CHUNK);
				controller.enqueue(plain.subarray(off, stop));
				off = stop;
				if (off > end) {
					controller.close();
					release();
				}
			},
			cancel() {
				release();
			}
		});
		return new Response(body, { status: range.status, headers });
	} catch (e) {
		release();
		throw e;
	}
}

