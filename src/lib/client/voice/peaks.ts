/**
 * The waveform of a voice note: 64 values 0..255 (PLACE-CHAT-SPEC §4.2.5, §4.5). Client only.
 *
 * Worked out after stop from the recording itself: `decodeAudioData` on the recorded blob (it works on a suspended
 * AudioContext), the samples split into 64 equal bins, each bin's largest absolute sample scaled to 0..255. Peaks from a
 * live analyser during the hold would be flat on a phone whose AudioContext was never resumed, and the server would
 * refuse every note as silent. If decoding fails, the live levels are the fallback when their highest is 3 or more;
 * otherwise "That recording didn't work. Try again." and nothing is sent.
 */
import { PLACE_CHAT } from '#lib/sim/placeChat.ts';
import { audioContext } from './support.ts';

const BINS = PLACE_CHAT.peaks;

/** 64 bins of the largest absolute sample, 0..255; `channels` are summed by taking the largest of them */
export function binPeaks(channels: ArrayLike<number>[], bins = BINS): number[] {
	const n = channels.length ? channels[0].length : 0;
	const out = new Array<number>(bins).fill(0);
	if (!n) return out;
	for (let b = 0; b < bins; b++) {
		const from = Math.floor((b * n) / bins);
		const to = Math.max(from + 1, Math.floor(((b + 1) * n) / bins));
		let max = 0;
		for (const ch of channels)
			for (let i = from; i < to && i < n; i++) {
				const v = Math.abs(ch[i]);
				if (v > max) max = v;
			}
		out[b] = Math.max(0, Math.min(255, Math.round(max * 255)));
	}
	return out;
}

/** live levels (any count, 0..255) into 64 bins, the largest of each */
export function resamplePeaks(levels: readonly number[], bins = BINS): number[] {
	const out = new Array<number>(bins).fill(0);
	if (!levels.length) return out;
	for (let b = 0; b < bins; b++) {
		const from = Math.floor((b * levels.length) / bins);
		const to = Math.max(from + 1, Math.floor(((b + 1) * levels.length) / bins));
		let max = 0;
		for (let i = from; i < to && i < levels.length; i++) max = Math.max(max, levels[i] | 0);
		out[b] = Math.max(0, Math.min(255, max));
	}
	return out;
}

/** the server refuses a note whose highest peak is under 3 (§4.5): iOS writing silence after the system muted the mic */
export const isSilent = (peaks: readonly number[]) => peaks.reduce((m, v) => Math.max(m, v), 0) < PLACE_CHAT.silentPeak;

export interface Decoded {
	peaks: number[];
	/** the decoded length, when the decoder gave a finite one */
	durationMs: number | null;
}

/** decodeAudioData in both its forms (old Safari only has the callbacks) */
function decode(c: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
	return new Promise((resolve, reject) => {
		try {
			const p = c.decodeAudioData(data, resolve, reject);
			if (p && typeof (p as Promise<AudioBuffer>).then === 'function') (p as Promise<AudioBuffer>).then(resolve, reject);
		} catch (e) {
			reject(e);
		}
	});
}

/** Decodes the recording and bins it. Null when this browser cannot decode what it recorded. */
export async function decodePeaks(blob: Blob): Promise<Decoded | null> {
	const c = audioContext();
	if (!c) return null;
	try {
		// a decoder that never answers must not leave the composer waiting: 5 s at most, then the live levels
		const buf = await Promise.race([decode(c, await blob.arrayBuffer()), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('decode timeout')), 5000))]);
		const chans: Float32Array[] = [];
		for (let i = 0; i < buf.numberOfChannels; i++) chans.push(buf.getChannelData(i));
		const ms = buf.duration * 1000;
		return { peaks: binPeaks(chans), durationMs: Number.isFinite(ms) && ms > 0 ? Math.round(ms) : null };
	} catch {
		return null;
	}
}

export type PeaksResult = { ok: true; peaks: number[]; durationMs: number | null; from: 'decoded' | 'live' } | { ok: false; why: 'failed' | 'silent' };

/**
 * The waveform to send: decoded peaks; else the live levels if their highest is 3 or more; else a failure. A decoded
 * recording whose peaks are all under 3 is silent ("That note was silent. Check your mic.").
 */
export async function notePeaks(blob: Blob, live: readonly number[]): Promise<PeaksResult> {
	const d = await decodePeaks(blob);
	if (d) return isSilent(d.peaks) ? { ok: false, why: 'silent' } : { ok: true, peaks: d.peaks, durationMs: d.durationMs, from: 'decoded' };
	const lp = resamplePeaks(live);
	if (!isSilent(lp)) return { ok: true, peaks: lp, durationMs: null, from: 'live' };
	return { ok: false, why: 'failed' };
}
