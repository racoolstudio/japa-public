/**
 * Small sounds made in JavaScript, no audio files (PLACE-CHAT-SPEC §4.7). Client only.
 *
 * - The silent unlock clip: 0.1 s of silence as a WAV `blob:` URL (the CSP allows `blob:` for media, not `data:`). The
 *   first play tap sets it on the thread's one audio element and calls `play()` before anything is awaited, so iPhone
 *   Safari counts the element as started by the player and the later `play()` after a slow download is allowed.
 * - The play-on tones: a short soft oscillator blip (80 ms) between notes of a run, and a different one after the last.
 *   Only through the page's AudioContext when it is already running, and only with "Sounds between voice notes" on.
 */
import { audioContext, getSounds, testLog } from './support.ts';

/** a mono 16-bit PCM WAV of `samples` zeros at `rate` */
export function silentWav(rate = 8000, seconds = 0.1): Uint8Array<ArrayBuffer> {
	const n = Math.max(1, Math.round(rate * seconds));
	const data = n * 2;
	const b = new Uint8Array(new ArrayBuffer(44 + data));
	const v = new DataView(b.buffer);
	const ascii = (o: number, s: string) => {
		for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i);
	};
	ascii(0, 'RIFF');
	v.setUint32(4, 36 + data, true);
	ascii(8, 'WAVE');
	ascii(12, 'fmt ');
	v.setUint32(16, 16, true);
	v.setUint16(20, 1, true); // PCM
	v.setUint16(22, 1, true); // mono
	v.setUint32(24, rate, true);
	v.setUint32(28, rate * 2, true);
	v.setUint16(32, 2, true);
	v.setUint16(34, 16, true);
	ascii(36, 'data');
	v.setUint32(40, data, true);
	return b;
}

let silentUrl: string | null = null;

/** the shared silent clip's `blob:` URL (made once per page; it is 1.6 KB and never revoked) */
export function silentClip(): string {
	if (!silentUrl) silentUrl = URL.createObjectURL(new Blob([silentWav()], { type: 'audio/wav' }));
	return silentUrl;
}

/** 'next': another note follows; 'end': the run is over. Silent when the sounds are off or the context is not running. */
export function tone(kind: 'next' | 'end') {
	if (!getSounds()) return testLog(`tone:${kind}:off`);
	const c = audioContext();
	if (!c || c.state !== 'running') return testLog(`tone:${kind}:suspended`);
	testLog(`tone:${kind}:played`);
	try {
		const t = c.currentTime;
		const osc = c.createOscillator();
		const g = c.createGain();
		osc.type = 'sine';
		osc.frequency.setValueAtTime(kind === 'next' ? 880 : 587, t);
		if (kind === 'end') osc.frequency.linearRampToValueAtTime(440, t + 0.08);
		g.gain.setValueAtTime(0, t);
		g.gain.linearRampToValueAtTime(0.06, t + 0.01);
		g.gain.linearRampToValueAtTime(0, t + 0.08);
		osc.connect(g).connect(c.destination);
		osc.start(t);
		osc.stop(t + 0.09);
		osc.onended = () => {
			try {
				osc.disconnect();
				g.disconnect();
			} catch {
				/* gone */
			}
		};
	} catch {
		/* no sound is fine */
	}
}
