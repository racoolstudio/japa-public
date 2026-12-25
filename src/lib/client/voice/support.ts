/**
 * Voice notes in place chats (PLACE-CHAT-SPEC §4): what this browser can do, the page's one AudioContext (§4.2.5), the
 * device-only preferences (§3.9) and the dev test hooks. Client only. Every storage access is in try/catch: in a private
 * window or with storage blocked the defaults apply and nothing breaks.
 */
import { dev } from '$app/env';
import type { VoiceFormat } from '#lib/sim/placeChat.ts';
import { audioContext, contextIfAny } from '../audioCtx.ts';

// ------------------------------------------------------------------------------------------------ the one AudioContext

/**
 * The page's one AudioContext (audioCtx.ts: the game's sounds share it), created on first use (never at load: Chrome
 * warns about a context made outside a gesture). It is resumed inside clicks (resumeAudio): on a touchscreen
 * `pointerdown` is not a user activation, and iOS Safari resumes a context only in `touchend` or `click`, so a context
 * first started by the press on 🎙️ stays suspended and an analyser on it reads a flat line. Decoding (peaks.ts) works on
 * a suspended context.
 */
export { audioContext };

/** Call inside a click, touchend, pointerup or key press: resumes the page's AudioContext. The promise is ignored. */
export function resumeAudio(): void {
	const c = audioContext();
	if (c && c.state === 'suspended') c.resume().catch(() => {});
}

/** true when the page's AudioContext is running (the live level and the tones need it; nothing else does) */
export const audioRunning = () => contextIfAny()?.state === 'running';

// ------------------------------------------------------------------------------------------------ what the browser can do

/** Recording needs https (or localhost): the plain-http home install shows no 🎙️ at all (§4.2.1, §8.1). */
export const secure = () => typeof window !== 'undefined' && window.isSecureContext === true;

export const hasRecorder = () => typeof window !== 'undefined' && typeof window.MediaRecorder === 'function' && !!navigator.mediaDevices?.getUserMedia;

/**
 * A tab opened before the deploy keeps the old `microphone=()` policy until a full load (§4.2.1). Chrome can tell
 * (`document.featurePolicy`, or the newer `document.permissionsPolicy`); Safari cannot, and shows the mic help instead.
 */
export function micPolicyBlocked(): boolean {
	if (typeof document === 'undefined') return false;
	const d = document as unknown as { featurePolicy?: { allowsFeature?(f: string): boolean }; permissionsPolicy?: { allowsFeature?(f: string): boolean } };
	try {
		const p = d.permissionsPolicy ?? d.featurePolicy;
		return typeof p?.allowsFeature === 'function' && p.allowsFeature('microphone') === false;
	} catch {
		return false;
	}
}

/** Why 🎙️ is not offered at all, or null when it is: insecure (no button), noRecorder (Send instead). */
export function recordBlock(): 'insecure' | 'noRecorder' | null {
	if (!secure()) return 'insecure';
	if (!hasRecorder()) return 'noRecorder';
	return null;
}

export type Platform = 'iphoneSafari' | 'iphoneApp' | 'android' | 'other';

/** for the mic help's words (§4.2.8) only; never for a decision about what the browser can do */
export function platform(): Platform {
	if (typeof navigator === 'undefined') return 'other';
	const ua = navigator.userAgent;
	const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
	if (ios) {
		const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
		return standalone ? 'iphoneApp' : 'iphoneSafari';
	}
	if (/Android/i.test(ua)) return 'android';
	return 'other';
}

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Data Saver (Android Chrome): the next note of a run is not downloaded on its own (§4.7) */
export const saveData = () => testHooks()?.saveData === true || (typeof navigator !== 'undefined' && (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData === true);

// ------------------------------------------------------------------------------------------------ formats

/** the container a recorder MIME type names; null for anything the server would refuse */
export function formatOfMime(mime: string): VoiceFormat | null {
	const m = mime.toLowerCase().trim();
	if (/^(audio|video)\/webm\b/.test(m)) return 'webm';
	if (/^(audio|video)\/ogg\b/.test(m)) return 'ogg';
	if (/^(audio|video)\/(mp4|x-m4a|aac)\b/.test(m) || /^audio\/m4a\b/.test(m)) return m.startsWith('audio/aac') ? null : 'mp4';
	return null;
}

const PLAY_TYPES: Record<VoiceFormat, string> = { webm: 'audio/webm; codecs="opus"', ogg: 'audio/ogg; codecs="opus"', mp4: 'audio/mp4; codecs="mp4a.40.2"' };
const playCache = new Map<VoiceFormat, boolean>();

/** `audio.canPlayType` for a note's format, checked before any download (§4.7): "" is no; "maybe" and "probably" are yes */
export function canPlayFormat(f: VoiceFormat): boolean {
	if (typeof document === 'undefined') return true;
	if (testHooks()?.cantPlay?.includes(f)) return false;
	const hit = playCache.get(f);
	if (hit !== undefined) return hit;
	let ok = false;
	try {
		ok = document.createElement('audio').canPlayType(PLAY_TYPES[f]) !== '';
	} catch {
		ok = false;
	}
	playCache.set(f, ok);
	return ok;
}

// ------------------------------------------------------------------------------------------------ device preferences

export type Speed = 1 | 1.5 | 2;
const SPEED_KEY = 'japa:vn-speed';
const NEXT_KEY = 'japa:vn-next';
const SOUNDS_KEY = 'japa:vn-sounds';

function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}
function write(key: string, v: string) {
	try {
		localStorage.setItem(key, v);
	} catch {
		/* no storage: the setting lasts as long as the page */
	}
}
const mem: { speed?: Speed; next?: boolean; sounds?: boolean } = {};

/** the playback speed, remembered on this device for every note (§4.6) */
export function getSpeed(): Speed {
	if (mem.speed) return mem.speed;
	const v = Number(read(SPEED_KEY));
	return v === 1.5 || v === 2 ? v : 1;
}
export function setSpeed(s: Speed) {
	mem.speed = s;
	write(SPEED_KEY, String(s));
}
export const nextSpeed = (s: Speed): Speed => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1);

/** "Play the next one" (on by default, this device) */
export function getPlayNext(): boolean {
	if (mem.next !== undefined) return mem.next;
	return read(NEXT_KEY) !== 'off';
}
export function setPlayNext(on: boolean) {
	mem.next = on;
	write(NEXT_KEY, on ? 'on' : 'off');
}

/** "Sounds between voice notes" (on by default, this device) */
export function getSounds(): boolean {
	if (mem.sounds !== undefined) return mem.sounds;
	return read(SOUNDS_KEY) !== 'off';
}
export function setSounds(on: boolean) {
	mem.sounds = on;
	write(SOUNDS_KEY, on ? 'on' : 'off');
}

// ------------------------------------------------------------------------------------------------ events between components

/** window event: open the turn-on sheet of §3.8 (from ▶ on a locked bubble, ⋮ "Voice notes: Off", the Me card) */
export const VN_SHEET = 'japa:vn-sheet';
/** window event (detail { on: boolean }): the player's own switch changed; threads re-poll, bubbles unlock */
export const VN_CHANGED = 'japa:vn-changed';
/** window event (detail { on: boolean }): a recording started (every player pauses, §4.2.5) or ended, any way */
export const VN_RECORDING = 'japa:vn-recording';
/** window event: cancel a live recording (throw it away, stop the mic, "Cancelled"); a no-op otherwise */
export const VN_CANCEL = 'japa:vn-cancel';

export function recordingChanged(on: boolean) {
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(VN_RECORDING, { detail: { on } }));
}

export function openVoiceSheet() {
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(VN_SHEET));
}
export function voiceChanged(on: boolean) {
	if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(VN_CHANGED, { detail: { on } }));
}

// ------------------------------------------------------------------------------------------------ dev-only test hooks

export interface VoiceTestHooks {
	/** delay the mic stream by this many ms after getUserMedia answers (the 600 ms tap test, §12.6) */
	micDelayMs?: number;
	/** a synthetic mic through the page's AudioContext instead of getUserMedia (U's screenshots; the e2e on hosts where
	 * Chromium's fake capture device cannot start): `fakeMicWav` looped, or a tone */
	fakeMic?: boolean;
	fakeMicWav?: ArrayBuffer;
	/** a shorter recording limit than 60 s (the limit test, §12.6) */
	maxMs?: number;
	/** a lower byte stop than 500,000 */
	stopBytes?: number;
	/** what the composer did, newest last (read by the e2e) */
	log?: string[];
	/** formats to treat as unplayable (/dev/voice shows the "This phone can't play" bubble with one) */
	cantPlay?: VoiceFormat[];
	/** act as if Data Saver were on (the play-on stop, "Tap to play · 60 KB") */
	saveData?: boolean;
}

/** `window.__vnTest`, honoured only by the dev server's build (`dev`); a production page ignores it */
export function testHooks(): VoiceTestHooks | null {
	if (!dev || typeof window === 'undefined') return null;
	return (window as unknown as { __vnTest?: VoiceTestHooks }).__vnTest ?? null;
}

/** appends a line to the dev log the e2e reads (window.__vnTest.log); nothing in production */
export function testLog(line: string) {
	const t = testHooks();
	if (t) (t.log ??= []).push(line);
}

// ------------------------------------------------------------------------------------------------ the one client metric

let cantPlaySent = false;
/**
 * `vn:cantplay` (§4.1, phase 2): one anonymous count per page when a note this browser cannot play is shown, so the
 * owner can see whether transcoding is worth it. No cookie, no referrer, nothing about the note.
 */
export function countCantPlay() {
	if (cantPlaySent || typeof fetch === 'undefined') return;
	cantPlaySent = true;
	void fetch('/api/metric', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k: 'vn:cantplay' }), credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer', cache: 'no-store' }).catch(() => {});
}
