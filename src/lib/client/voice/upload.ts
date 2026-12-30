/**
 * Sending a voice note and the voice switch (PLACE-CHAT-SPEC §3.8, §3.9, §4.2.7, §4.8). Client only.
 *
 * 1. The bubble appears at once (the thread draws its pending note from the take), with 🕓 and a ring.
 * 2. `POST /api/place/voice/start { c, format, durationMs, bytes, peaks, caption? }` → `{ uploadId, maxBytes }` or a
 *    refusal (shown inline; the recording is kept so Retry works when the reason clears).
 * 3. `PUT /api/place/voice/upload/<uploadId>` with the bytes and `Content-Type: recorder.mimeType`, through
 *    XMLHttpRequest for `upload.onprogress` (fetch has no upload progress).
 * 4. 200 `{ message }`: ✓. A lost response: Retry repeats the same PUT (the server answers with the same message, never
 *    a second note). A 404 on the PUT (the reservation expired, or the server restarted): Retry starts again from 2.
 *
 * Retry is `send()` again with the same take object: the reservation is remembered per take (in memory only). The audio
 * itself lives only in memory, never in the phone's storage; the thread drops it when the chat closes.
 */
import { hydrateMessage, type PlaceMessage, type PlaceMessageReply, type PlaceRefusal, type PlaceRefusalCode, type VoiceFormat, type VoiceSettingsReply, type VoiceStartReply } from '#lib/sim/placeChat.ts';
import { voiceChanged } from './support.ts';
import type { VoicePlayer } from './player.ts';

/** a finished recording, ready to send (PlaceComposer's `onvoice`) */
export interface VoiceTake {
	blob: Blob;
	/** recorder.mimeType as read after start() ('' when the browser never said) */
	mime: string;
	format: VoiceFormat;
	durationMs: number;
	bytes: number;
	peaks: number[];
	/** '' for none; at most 120 characters */
	caption: string;
}

export type SendResult = { ok: true; message: PlaceMessage } | { ok: false; error: PlaceRefusal; status: number };

/** what a refusal looks like when the server sent none (a dropped connection, a proxy's page) */
const NET: PlaceRefusal = { error: 'Not sent. Check your connection and try again.', code: 'full' };

function asRefusal(j: unknown): PlaceRefusal | null {
	const r = j as Partial<PlaceRefusal> | null;
	if (r && typeof r.error === 'string' && typeof r.code === 'string') return { error: r.error, code: r.code as PlaceRefusalCode, ...(typeof r.retryMs === 'number' ? { retryMs: r.retryMs } : {}) };
	return null;
}

const fallback = (status: number): PlaceRefusal => ({ ...NET, error: status === 413 ? 'Size limit reached.' : NET.error });

async function postJson(url: string, body: unknown): Promise<{ ok: true; data: unknown } | { ok: false; error: PlaceRefusal; status: number }> {
	let res: Response;
	try {
		res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' });
	} catch {
		return { ok: false, error: NET, status: 0 };
	}
	let j: unknown = null;
	try {
		j = await res.json();
	} catch {
		j = null;
	}
	if (!res.ok) return { ok: false, error: asRefusal(j) ?? fallback(res.status), status: res.status };
	return { ok: true, data: j };
}

/** a Content-Type the PUT accepts (`audio/…`): Safari has said `video/mp4` for an audio-only recording before */
export function uploadType(mime: string, format: VoiceFormat): string {
	const m = mime.trim();
	if (/^audio\//i.test(m)) return m;
	if (/^video\//i.test(m)) return m.replace(/^video\//i, 'audio/');
	return `audio/${format}`;
}

function put(uploadId: string, blob: Blob, type: string, onprogress: (f: number) => void): Promise<{ status: number; message: PlaceMessage | null; error: PlaceRefusal | null }> {
	return new Promise((resolve) => {
		const x = new XMLHttpRequest();
		x.open('PUT', `/api/place/voice/upload/${encodeURIComponent(uploadId)}`);
		x.setRequestHeader('Content-Type', type);
		x.timeout = 120_000;
		x.upload.onprogress = (e) => {
			if (e.lengthComputable && e.total > 0) onprogress(Math.min(1, e.loaded / e.total));
		};
		const lost = () => resolve({ status: 0, message: null, error: NET });
		x.onerror = lost;
		x.ontimeout = lost;
		x.onabort = lost;
		x.onload = () => {
			let j: unknown = null;
			try {
				j = JSON.parse(x.responseText);
			} catch {
				j = null;
			}
			// the reply is the wire message and its sender (the look comes in `senders`, the peaks packed)
			const reply = x.status === 200 ? (j as Partial<PlaceMessageReply> | null) : null;
			const message = reply?.message ? hydrateMessage(reply.message, reply.senders) : null;
			if (message) resolve({ status: 200, message, error: null });
			else resolve({ status: x.status, message: null, error: asRefusal(j) ?? fallback(x.status) });
		};
		x.send(blob);
	});
}

/** the reservation each take holds between a lost PUT and its Retry (memory only; gone with the take) */
const reservations = new WeakMap<VoiceTake, string>();

/**
 * Sends one take to the place chat `c` (the room the thread showed). Call it again with the same take to retry.
 * With `player`, the note's bytes are handed to it on success, so playing your own note downloads nothing.
 */
export async function send(c: string, take: VoiceTake, onprogress: (f: number) => void = () => {}, player?: VoicePlayer | null): Promise<SendResult> {
	for (let attempt = 0; attempt < 2; attempt++) {
		let uploadId = reservations.get(take) ?? null;
		const reused = uploadId !== null;
		if (!uploadId) {
			const body: Record<string, unknown> = { c, format: take.format, durationMs: Math.round(take.durationMs), bytes: take.blob.size, peaks: take.peaks };
			const cap = take.caption.trim();
			if (cap) body.caption = cap;
			const r = await postJson('/api/place/voice/start', body);
			if (!r.ok) return r;
			uploadId = (r.data as VoiceStartReply | null)?.uploadId ?? null;
			if (!uploadId) return { ok: false, error: NET, status: 0 };
			reservations.set(take, uploadId);
		}
		onprogress(0);
		const res = await put(uploadId, take.blob, uploadType(take.mime, take.format), onprogress);
		if (res.status === 200 && res.message) {
			reservations.delete(take);
			if (player && res.message.voice?.id) player.seed(res.message.voice.id, take.blob);
			return { ok: true, message: res.message };
		}
		if (res.status === 404) {
			// the reservation is gone (expired after 120 s, or a server restart): start again, once per try
			reservations.delete(take);
			if (reused && attempt === 0) continue;
		} else if (res.status !== 0) {
			// a refusal after the sniff or the re-checked gates: a new reservation next time
			reservations.delete(take);
		}
		// status 0 (no answer) keeps the reservation: Retry repeats the same PUT and gets the same message
		return { ok: false, error: res.error ?? NET, status: res.status };
	}
	return { ok: false, error: NET, status: 0 };
}

// ------------------------------------------------------------------------------------------------ the switch and deleting

/**
 * The player's own switch (§3.8, §3.9). `on: true` stores the time and the notice version (the notice at collection);
 * `on: false` withdraws consent, and the server deletes the player's live voice notes in the same request.
 * Every page hears `japa:vn-changed`.
 */
export async function setVoiceOn(on: boolean): Promise<{ ok: true; voice: 'on' | 'off'; deleted: number } | { ok: false; error: PlaceRefusal; status: number }> {
	const r = await postJson('/api/place/voice/settings', { on });
	if (!r.ok) return r;
	const d = r.data as Partial<VoiceSettingsReply> | null;
	const voice = d?.voice === 'on' || d?.voice === 'off' ? d.voice : on ? 'on' : 'off';
	voiceChanged(voice === 'on');
	return { ok: true, voice, deleted: typeof d?.deleted === 'number' ? d.deleted : 0 };
}

/** The player's own switch when they are not at a chat place (the Me card); null when the server does not say. */
export async function getVoiceOn(): Promise<boolean | null> {
	try {
		const res = await fetch('/api/place/voice/settings', { credentials: 'same-origin', cache: 'no-store' });
		if (!res.ok) return null;
		const j = (await res.json()) as { on?: unknown; voice?: unknown };
		if (typeof j?.on === 'boolean') return j.on;
		if (j?.voice === 'on' || j?.voice === 'off') return j.voice === 'on';
		return null;
	} catch {
		return null;
	}
}

/** "Delete everything I said in place chats" (§3.9): every live place-chat message and note of this account */
export async function forgetAll(): Promise<{ ok: true; deleted: number } | { ok: false; error: PlaceRefusal; status: number }> {
	const r = await postJson('/api/place/forget', {});
	if (!r.ok) return r;
	const d = r.data as { deleted?: number } | null;
	return { ok: true, deleted: typeof d?.deleted === 'number' ? d.deleted : 0 };
}
