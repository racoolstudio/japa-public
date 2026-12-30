/**
 * Recording one voice note (PLACE-CHAT-SPEC §4.1, §4.2.5). Client only.
 *
 * - The format: the first of §4.1's order this browser says it can record. Chromium records WebM/Opus, Firefox WebM
 *   (Ogg/Opus when asked second), Safari below 18.4 MP4/AAC. What is sent is `recorder.mimeType` as read after
 *   `start()`, never the guess. The order changes only after the phone spike (§4.1, §12.10).
 * - 24 kbit/s asked for, 1 s chunks (`start(1000)`) so the bytes are counted as they come and the recording stops
 *   before the cap (Safari has ignored the bitrate before). The server never trusts the container's own Duration.
 * - The live level comes from an AnalyserNode on the page's one AudioContext; it is decoration only. The waveform that
 *   is sent comes from the decoded recording after stop (peaks.ts); the live levels are kept only as its fallback.
 * - Every mic track is stopped the moment recording ends, whichever way it ends.
 */
import { PLACE_CHAT, type VoiceFormat } from '#lib/sim/placeChat.ts';
import { audioContext, formatOfMime, testHooks } from './support.ts';
import { stopStream } from './mic.ts';
import { notePeaks } from './peaks.ts';
import { withWebmDuration } from './webmDuration.ts';
import type { VoiceTake } from './upload.ts';

/** §4.1, in order. `audio/mp4` alone last: some Safaris answer no to the codec string and yes to the bare type. */
export const RECORD_ORDER = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4'] as const;

/**
 * "Record more" resumes into the same note only once the device checks (§12.10, §12.8) show `pause()` and `resume()`
 * work on iPhone and Android. Until then it is off: ⏸ reads "Stop" and the preview has no "Record more" (§4.2.4).
 */
export const RECORD_MORE = false;

/** the first type of §4.1's order this browser says yes to; '' lets the browser choose (then mimeType tells) */
export function pickMime(): string {
	if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
	for (const t of RECORD_ORDER) {
		try {
			if (MediaRecorder.isTypeSupported(t)) return t;
		} catch {
			/* a browser that throws on the question */
		}
	}
	return '';
}

export type Limit = 'time' | 'size';

export interface Take {
	blob: Blob;
	/** what the recorder said after start(), for Content-Type; '' when the browser never said */
	mime: string;
	format: VoiceFormat | null;
	/** recorded time from the clock (peaks.ts replaces it with the decoded length when it can) */
	durationMs: number;
	/** live levels, one per animation frame or tick, 0..255, the fallback waveform */
	live: number[];
}

export interface RecorderOptions {
	/** 60 s or the bytes passed the client stop (500,000): the composer goes to the preview, never sends on its own */
	onlimit?: (why: Limit) => void;
	/** the mic track ended or the system muted it */
	onmicstop?: () => void;
	/** every second (tabular timer, the 50 s warning) */
	ontick?: (ms: number) => void;
	/** the voice lab only: ask for this type instead of §4.1's order (to measure MP4/AAC on Android Chrome, §12.10) */
	mime?: string;
}

export class Recorder {
	readonly stream: MediaStream;
	private mr: MediaRecorder | null = null;
	private chunks: Blob[] = [];
	private bytes = 0;
	private startedAt = 0;
	private pausedAt: number | null = null;
	private pausedMs = 0;
	private stoppedAt: number | null = null;
	private analyser: AnalyserNode | null = null;
	private source: MediaStreamAudioSourceNode | null = null;
	private buf: Uint8Array<ArrayBuffer> | null = null;
	private live: number[] = [];
	private tick: ReturnType<typeof setInterval> | null = null;
	private lastData = 0;
	private limited = false;
	private done: Promise<void> | null = null;
	private opts: RecorderOptions;
	readonly maxMs: number;
	readonly stopBytes: number;
	mimeType = '';

	constructor(stream: MediaStream, opts: RecorderOptions = {}) {
		this.stream = stream;
		this.opts = opts;
		const hooks = testHooks();
		this.maxMs = hooks?.maxMs && hooks.maxMs > 0 ? Math.min(hooks.maxMs, PLACE_CHAT.voiceMaxMs) : PLACE_CHAT.voiceMaxMs;
		this.stopBytes = hooks?.stopBytes && hooks.stopBytes > 0 ? Math.min(hooks.stopBytes, PLACE_CHAT.clientStopBytes) : PLACE_CHAT.clientStopBytes;
	}

	/** Starts recording now; throws when the browser cannot record this stream at all. */
	start() {
		const want = this.opts.mime ?? pickMime();
		let mr: MediaRecorder;
		try {
			mr = new MediaRecorder(this.stream, want ? { mimeType: want, audioBitsPerSecond: PLACE_CHAT.bitrate } : { audioBitsPerSecond: PLACE_CHAT.bitrate });
		} catch {
			// a browser that refuses the options: its own default
			mr = new MediaRecorder(this.stream);
		}
		this.mr = mr;
		mr.ondataavailable = (e) => {
			if (!e.data || !e.data.size) return;
			this.chunks.push(e.data);
			this.bytes += e.data.size;
			this.lastData = performance.now();
			if (this.bytes >= this.stopBytes) this.limit('size');
		};
		this.done = new Promise<void>((resolve) => {
			mr.onstop = () => resolve();
			mr.onerror = () => resolve();
		});
		mr.start(1000);
		this.mimeType = mr.mimeType || want;
		this.startedAt = this.lastData = performance.now();
		for (const t of this.stream.getAudioTracks()) {
			t.addEventListener('ended', this.micStopped);
			t.addEventListener('mute', this.micStopped);
		}
		this.listen();
		this.tick = setInterval(() => this.onTick(), 250);
	}

	private micStopped = () => {
		if (this.stoppedAt === null) this.opts.onmicstop?.();
	};

	private listen() {
		const c = audioContext();
		if (!c) return;
		try {
			this.source = c.createMediaStreamSource(this.stream);
			this.analyser = c.createAnalyser();
			this.analyser.fftSize = 512;
			this.source.connect(this.analyser);
			this.buf = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
		} catch {
			this.analyser = null;
		}
	}

	private onTick() {
		if (this.stoppedAt !== null) return;
		const ms = this.elapsed();
		// the live level is sampled here too, so the fallback waveform fills even without animation frames
		this.live.push(Math.round(this.level() * 255));
		this.opts.ontick?.(ms);
		if (ms >= this.maxMs) this.limit('time');
		// a recorder that has sent no chunk for 2 s (seen on Safari with a timeslice) is asked for one, so the bytes stay counted
		else if (this.pausedAt === null && performance.now() - this.lastData > 2000 && this.mr?.state === 'recording') {
			try {
				this.mr.requestData();
				this.lastData = performance.now();
			} catch {
				/* not supported */
			}
		}
	}

	private limit(why: Limit) {
		if (this.limited) return;
		this.limited = true;
		this.opts.onlimit?.(why);
	}

	/** ms recorded so far, pauses left out (the timer starts when the mic is live, not at the press) */
	elapsed(): number {
		if (!this.startedAt) return 0;
		const end = this.stoppedAt ?? this.pausedAt ?? performance.now();
		return Math.max(0, end - this.startedAt - this.pausedMs);
	}

	/** bytes recorded so far */
	size(): number {
		return this.bytes;
	}

	/**
	 * The live level, 0..1, from the analyser (the largest deviation in the last frame). A suspended AudioContext reads a
	 * flat line, which gives 0: the bar then shows a steady red dot (§4.2.3); the level is never data.
	 */
	level(): number {
		const a = this.analyser;
		const b = this.buf;
		if (!a || !b || a.context.state !== 'running') return 0;
		a.getByteTimeDomainData(b);
		let max = 0;
		for (let i = 0; i < b.length; i++) {
			const d = Math.abs(b[i] - 128);
			if (d > max) max = d;
		}
		return Math.min(1, max / 128);
	}

	get running() {
		return this.mr?.state === 'recording';
	}
	get paused() {
		return this.mr?.state === 'paused';
	}

	/** "Record more" (only with RECORD_MORE): the mic stays open while paused */
	pause() {
		if (this.mr?.state !== 'recording') return;
		try {
			this.mr.pause();
			this.pausedAt = performance.now();
		} catch {
			/* not supported */
		}
	}
	resume() {
		if (this.mr?.state !== 'paused') return;
		try {
			this.mr.resume();
			if (this.pausedAt !== null) this.pausedMs += performance.now() - this.pausedAt;
			this.pausedAt = null;
			this.limited = false;
		} catch {
			/* not supported */
		}
	}

	/** what has been recorded so far as one playable blob (WebM and fragmented MP4 chunks form a valid prefix) */
	snapshot(): Blob {
		return new Blob(this.chunks, { type: this.mimeType || undefined });
	}

	private release() {
		if (this.tick) clearInterval(this.tick);
		this.tick = null;
		for (const t of this.stream.getAudioTracks()) {
			t.removeEventListener('ended', this.micStopped);
			t.removeEventListener('mute', this.micStopped);
		}
		try {
			this.source?.disconnect();
		} catch {
			/* already */
		}
		this.source = null;
		this.analyser = null;
		stopStream(this.stream);
	}

	/** Stops, stops every mic track, and resolves with the whole recording. */
	async stop(): Promise<Take> {
		if (this.stoppedAt === null) {
			if (this.pausedAt !== null) {
				this.pausedMs += performance.now() - this.pausedAt;
				this.pausedAt = null;
			}
			this.stoppedAt = performance.now();
			const mr = this.mr;
			if (mr && mr.state !== 'inactive') {
				try {
					mr.stop();
				} catch {
					/* already stopped */
				}
			}
			// the mic goes off now, not after the last chunk arrives
			this.release();
			// the last dataavailable fires before stop; a recorder that never fires stop is not waited on forever
			await Promise.race([this.done, new Promise((r) => setTimeout(r, 3000))]);
		} else {
			await this.done;
		}
		const mime = this.mr?.mimeType || this.mimeType;
		return { blob: new Blob(this.chunks, { type: mime || undefined }), mime, format: formatOfMime(mime), durationMs: Math.round(this.elapsed()), live: this.live.slice() };
	}

	/** Throws the recording away and stops the mic (cancel, too short, a hidden page with under 1 s). */
	discard() {
		if (this.stoppedAt === null) {
			this.stoppedAt = performance.now();
			try {
				if (this.mr && this.mr.state !== 'inactive') this.mr.stop();
			} catch {
				/* already */
			}
		}
		this.release();
		this.chunks = [];
		this.bytes = 0;
	}
}

// ------------------------------------------------------------------------------------------------ from a take to a note

export type Prepared = { ok: true; take: VoiceTake; patched: boolean; peaksFrom: 'decoded' | 'live' } | { ok: false; why: 'failed' | 'silent' | 'format' | 'size' };

/**
 * A finished recording made ready to send (§4.2.5, §4.4, §4.5): the format from the recorder's own type, the waveform
 * from the decoded recording (the live levels as the fallback), the decoded length when there is one (the closest to
 * what the server measures; else the clock), clamped to 1..60 s, and for WebM the Duration written in.
 */
export async function prepareTake(t: Take): Promise<Prepared> {
	const format = t.format ?? formatOfMime(t.blob.type);
	if (!format) return { ok: false, why: 'format' };
	if (t.blob.size < PLACE_CHAT.voiceMinBytes) return { ok: false, why: 'failed' };
	const pk = await notePeaks(t.blob, t.live);
	if (!pk.ok) return { ok: false, why: pk.why };
	const raw = pk.durationMs !== null && Math.abs(pk.durationMs - t.durationMs) < PLACE_CHAT.driftMs ? pk.durationMs : t.durationMs;
	const durationMs = Math.round(Math.max(PLACE_CHAT.voiceMinMs, Math.min(PLACE_CHAT.voiceMaxMs, raw)));
	let blob = t.blob;
	let patched = false;
	if (format === 'webm') ({ blob, patched } = await withWebmDuration(blob, durationMs));
	if (blob.size > PLACE_CHAT.voiceMaxBytes) return { ok: false, why: 'size' };
	return { ok: true, take: { blob, mime: t.mime, format, durationMs, bytes: blob.size, peaks: pk.peaks, caption: '' }, patched, peaksFrom: pk.from };
}
