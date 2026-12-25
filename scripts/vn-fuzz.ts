/**
 * Mutation fuzz of the voice-note walker (docs/PLACE-CHAT-SPEC.md §12.2): random byte flips, truncations, 0xff runs,
 * random insertions and duplicated ranges on every good fixture. The walker must throw nothing but its own refusal (a
 * 'crash' reason means an unexpected exception was caught inside it), never take over 50 ms, never let a length over
 * 61,000 ms through the length rule, and never accept a file with more than 16 KiB that is not audio.
 *   N=3000 npx tsx scripts/vn-fuzz.ts      (heavy: run it through sh scripts/heavy.sh vnS-fuzz …)
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sniff, SniffError } from '../src/lib/game/voiceSniff.ts';
import { noteVerdict } from '../src/lib/game/placeChat.ts';
import { PLACE_CHAT } from '../src/lib/sim/placeChat.ts';

const N = Math.max(1, Number(process.env.N ?? 3000) || 3000);
const SEED = Number(process.env.SEED ?? 42) >>> 0;
const FX = join(new URL('..', import.meta.url).pathname, 'tests/fixtures/vn');
let seed = SEED || 42;
const rnd = (n: number) => {
	// xorshift32: reproducible with SEED
	seed ^= seed << 13;
	seed >>>= 0;
	seed ^= seed >>> 17;
	seed ^= seed << 5;
	seed >>>= 0;
	return n > 0 ? seed % n : 0;
};
function mutate(src: Uint8Array): Uint8Array {
	const kind = rnd(5);
	if (kind === 0) {
		const b = src.slice();
		for (let k = 0, n = 1 + rnd(8); k < n; k++) b[rnd(b.length)] = rnd(256);
		return b;
	}
	if (kind === 1) return src.slice(0, rnd(src.length));
	if (kind === 2) {
		const at = rnd(src.length);
		const run = new Uint8Array(1 + rnd(16)).fill(0xff);
		return concat(src.subarray(0, at), run, src.subarray(at));
	}
	if (kind === 3) {
		const at = rnd(src.length);
		const junk = new Uint8Array(1 + rnd(64)).map(() => rnd(256));
		return concat(src.subarray(0, at), junk, src.subarray(at));
	}
	const a = rnd(src.length);
	const len = 1 + rnd(Math.min(4096, src.length - a));
	const at = rnd(src.length);
	return concat(src.subarray(0, at), src.subarray(a, a + len), src.subarray(at));
}
function concat(...parts: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}

let failures = 0;
const t0 = performance.now();
for (const f of ['live5.webm', 'sized5.webm', 'ff5.ogg', 'frag5.m4a', 'plain5.m4a']) {
	const src = new Uint8Array(readFileSync(join(FX, f)));
	let accepted = 0;
	let refused = 0;
	let crashes = 0;
	let slowest = 0;
	let overLength = 0;
	let overOther = 0;
	const reasons = new Map<string, number>();
	for (let i = 0; i < N; i++) {
		const b = mutate(src);
		const t = performance.now();
		try {
			const r = sniff(b);
			accepted++;
			if (r.durationMs > PLACE_CHAT.measuredMaxMs && !noteVerdict(r, { format: r.format, durationMs: r.durationMs })) overLength++;
			if (r.otherBytes > PLACE_CHAT.overheadMax) overOther++;
		} catch (e) {
			if (!(e instanceof SniffError)) {
				crashes++;
				console.error(`  ${f}: a non-refusal exception: ${(e as Error).stack}`);
			} else if (e.reason === 'crash') crashes++;
			else {
				refused++;
				reasons.set(e.reason, (reasons.get(e.reason) ?? 0) + 1);
			}
		}
		slowest = Math.max(slowest, performance.now() - t);
	}
	const top = [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k} ${n}`).join(', ');
	console.log(`${f.padEnd(12)} runs ${N}: accepted ${accepted}, refused ${refused} (${top}), crashes ${crashes}, accepted over 61 s through the length rule ${overLength}, accepted with > 16 KiB not audio ${overOther}, slowest ${slowest.toFixed(2)} ms`);
	if (crashes || overLength || overOther || slowest > 50) failures++;
}
console.log(`vn-fuzz: ${failures ? 'FAILED' : 'ok'} (${N} runs per fixture, seed ${SEED || 42}, ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(failures ? 1 : 0);
