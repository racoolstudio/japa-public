/**
 * The microphone and the hold/tap timing of 🎙️ (PLACE-CHAT-SPEC §4.2.1, §4.2.2, §4.2.8). Client only.
 *
 * The timing rules are pure functions so they read like the spec's table and the e2e can drive them through the real
 * composer: the press starts getUserMedia at once; what happens when the stream arrives depends on whether the finger is
 * still down, how long the press lasted and how long the mic took (a permission prompt).
 */
import { PLACE_CHAT } from '#lib/sim/placeChat.ts';
import { audioContext, micPolicyBlocked, testHooks } from './support.ts';

/** §3.8: one channel, the phone's own speech clean-up left on */
export const MIC_CONSTRAINTS: MediaStreamConstraints = {
	audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * A synthetic mic for the dev server's tests (window.__vnTest.fakeMic): the bytes of `fakeMicWav` (a WAV, looped, like
 * Chromium's --use-file-for-fake-audio-capture), or a wobbling tone, played through the page's AudioContext into a
 * MediaStream. Chromium's own fake capture device cannot start on some Macs (the audio service never opens it), so the
 * e2e falls back to this; MediaRecorder, the decode, the upload and playback are the real ones either way.
 */
async function fakeStream(wav: ArrayBuffer | undefined): Promise<MediaStream> {
	const c = audioContext();
	if (!c || typeof c.createMediaStreamDestination !== 'function') throw Object.assign(new Error('no fake mic'), { name: 'NotFoundError' });
	// a real mic needs no AudioContext; this one does, so it waits (up to 1 s) for the context the press resumed
	if (c.state !== 'running') await Promise.race([c.resume().catch(() => {}), sleep(1000)]);
	const dest = c.createMediaStreamDestination();
	const nodes: AudioScheduledSourceNode[] = [];
	if (wav) {
		const buf = await new Promise<AudioBuffer>((res, rej) => {
			const p = c.decodeAudioData(wav.slice(0), res, rej);
			if (p && typeof p.then === 'function') p.then(res, rej);
		});
		const src = c.createBufferSource();
		src.buffer = buf;
		src.loop = true;
		src.connect(dest);
		src.start();
		nodes.push(src);
	} else {
		const osc = c.createOscillator();
		const lfo = c.createOscillator();
		const amp = c.createGain();
		const depth = c.createGain();
		osc.frequency.value = 220;
		lfo.frequency.value = 3;
		depth.gain.value = 0.4;
		amp.gain.value = 0.5;
		lfo.connect(depth).connect(amp.gain);
		osc.connect(amp).connect(dest);
		osc.start();
		lfo.start();
		nodes.push(osc, lfo);
	}
	const s = dest.stream;
	// stopping the track also stops the sources, like a real mic
	for (const t of s.getTracks()) {
		const stop = t.stop.bind(t);
		t.stop = () => {
			stop();
			for (const n of nodes)
				try {
					n.stop();
					n.disconnect();
				} catch {
					/* already stopped */
				}
		};
	}
	return s;
}

/**
 * Opens the mic with the constraints of §3.8. Call it straight from the press or tap handler (never after an await):
 * that keeps the browser's permission prompt tied to the player's own action.
 */
export async function openMic(): Promise<MediaStream> {
	const hooks = testHooks();
	const s = hooks?.fakeMic ? await fakeStream(hooks.fakeMicWav) : await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
	if (hooks?.micDelayMs) await sleep(hooks.micDelayMs);
	return s;
}

/** Stops every track at once (the mic light goes off; iPhones go back to normal playback volume, §4.2.5). */
export function stopStream(s: MediaStream | null | undefined) {
	if (!s) return;
	for (const t of s.getTracks()) {
		try {
			t.stop();
		} catch {
			/* already ended */
		}
	}
}

export type MicFailure = 'denied' | 'notFound' | 'busy' | 'policy' | 'other';

/** §4.2.8: which help to show for a getUserMedia failure. A tab with the old `microphone=()` policy needs a reload. */
export function micFailure(e: unknown): MicFailure {
	const name = (e as { name?: string } | null)?.name ?? '';
	if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return micPolicyBlocked() ? 'policy' : 'denied';
	if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return 'notFound';
	if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
	return 'other';
}

// ------------------------------------------------------------------------------------------------ the timing (§4.2.2)

export type Arrival = 'hold' | 'handsfree' | 'discard';

/**
 * The stream arrived at `now` for a press at `pressAt` (released at `releaseAt`, or null while the finger is down):
 * - within 2,000 ms, finger still down → hold to record (the timer starts now, not at the press);
 * - within 2,000 ms, the press already over and it lasted under 350 ms → it was a tap: hands-free;
 * - anything else (a long press that ended first, or a permission prompt) → discard: nothing is recorded behind a
 *   prompt or after the finger lifted.
 */
export function onArrival(pressAt: number, releaseAt: number | null, now: number): Arrival {
	if (now - pressAt > PLACE_CHAT.micWaitMs) return 'discard';
	if (releaseAt === null) return 'hold';
	return releaseAt - pressAt < PLACE_CHAT.tapMs ? 'handsfree' : 'discard';
}

export type Release = 'handsfree' | 'tooShort' | 'send';

/**
 * The finger lifted while recording in hold mode: under 350 ms after the press it was a tap (keep recording,
 * hands-free); otherwise under 1 s recorded is too short; otherwise stop and send.
 */
export function onRelease(pressAt: number, releaseAt: number, recordedMs: number): Release {
	if (releaseAt - pressAt < PLACE_CHAT.tapMs) return 'handsfree';
	if (recordedMs < PLACE_CHAT.voiceMinMs) return 'tooShort';
	return 'send';
}

/** slide left past 30 % of the composer's width (never more than 120 px) cancels: 108 px at 360, 117 at 390, 120 at 412 */
export const cancelDistance = (composerWidth: number) => Math.min(0.3 * composerWidth, 120);
/** slide up to the top of the lock tab (72 px) locks: hands-free */
export const LOCK_DISTANCE = 72;

export type Slide = 'cancel' | 'lock' | null;

/** Whichever line the finger crosses first wins; the composer stops asking once one has. */
export function slide(dx: number, dy: number, composerWidth: number): Slide {
	const left = -dx / cancelDistance(composerWidth);
	const up = -dy / LOCK_DISTANCE;
	if (left < 1 && up < 1) return null;
	return left >= up ? 'cancel' : 'lock';
}
