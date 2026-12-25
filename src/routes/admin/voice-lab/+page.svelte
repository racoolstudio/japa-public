<script lang="ts">
	/**
	 * /admin/voice-lab (PLACE-CHAT-SPEC §12.10): the owner's phone spike, admin only, working with voice notes switched
	 * off. Records with the real recorder.ts, peaks.ts and webmDuration.ts; measures with the real sniffer (voiceSniff.ts,
	 * the same file the server runs); plays back through the real unlock-then-fetch player (§4.7), also after a slow
	 * "download"; plays four built-in samples; saves a clip to the phone. Nothing is uploaded and nothing is stored.
	 */
	import { onDestroy } from 'svelte';
	import type { PageProps } from './$types';
	import Waveform from '#lib/components/chat/voice/Waveform.svelte';
	import { PLACE_CHAT, type VoiceFormat } from '#lib/sim/placeChat.ts';
	import { sniff, SniffError, type Sniffed } from '#lib/game/voiceSniff.ts';
	import { micFailure, openMic, stopStream } from '#lib/client/voice/mic.ts';
	import { pickMime, prepareTake, Recorder, RECORD_ORDER, type Take } from '#lib/client/voice/recorder.ts';
	import { createPlayer, type PlayerSnap, type PlayItem } from '#lib/client/voice/player.ts';
	import { audioContext, canPlayFormat, micPolicyBlocked, platform, resumeAudio, secure, hasRecorder } from '#lib/client/voice/support.ts';
	import { webmDurationMs } from '#lib/client/voice/webmDuration.ts';

	let { data }: PageProps = $props();

	// ------------------------------------------------------------------------------------------ this phone
	type Phone = Record<string, unknown>;
	let phone = $state<Phone>({});
	$effect(() => {
		const types: Record<string, boolean | string> = {};
		for (const t of RECORD_ORDER) {
			try {
				types[t] = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t);
			} catch (e) {
				types[t] = `throws ${(e as Error).name}`;
			}
		}
		const plays: Record<string, string> = {};
		const a = document.createElement('audio');
		for (const [f, t] of [['webm', 'audio/webm; codecs="opus"'], ['ogg', 'audio/ogg; codecs="opus"'], ['mp4', 'audio/mp4; codecs="mp4a.40.2"']]) plays[f] = a.canPlayType(t) || 'no';
		phone = {
			ua: navigator.userAgent,
			platform: platform(),
			secureContext: secure(),
			mediaRecorder: hasRecorder(),
			micPolicyBlocked: micPolicyBlocked(),
			recordFirst: pickMime() || '(browser default)',
			isTypeSupported: types,
			canPlayType: plays,
			preservesPitch: 'preservesPitch' in a,
			saveData: (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData ?? null,
			screen: `${innerWidth}×${innerHeight} @${devicePixelRatio}x`
		};
	});

	// ------------------------------------------------------------------------------------------ events while recording
	let events = $state<string[]>([]);
	const t0 = performance.now();
	function ev(s: string) {
		events = [...events.slice(-60), `${((performance.now() - t0) / 1000).toFixed(1)} s  ${s}`];
	}
	$effect(() => {
		const vis = () => ev(`visibility ${document.visibilityState}`);
		const hide = () => ev('pagehide');
		const show = (e: PageTransitionEvent) => ev(`pageshow persisted=${e.persisted}`);
		const blur = () => ev('window blur');
		const focus = () => ev('window focus');
		document.addEventListener('visibilitychange', vis);
		window.addEventListener('pagehide', hide);
		window.addEventListener('pageshow', show);
		window.addEventListener('blur', blur);
		window.addEventListener('focus', focus);
		return () => {
			document.removeEventListener('visibilitychange', vis);
			window.removeEventListener('pagehide', hide);
			window.removeEventListener('pageshow', show);
			window.removeEventListener('blur', blur);
			window.removeEventListener('focus', focus);
		};
	});

	// ------------------------------------------------------------------------------------------ recording
	type Result = {
		n: number;
		how: string;
		micMs: number;
		ctx: string;
		mime: string;
		format: VoiceFormat | null;
		rawBytes: number;
		bytes: number;
		clockMs: number;
		durationMs: number | null;
		kbps: number | null;
		peaks: number[];
		peaksFrom: string;
		patched: boolean | null;
		webmDuration: number | null;
		sniff: Sniffed | null;
		refused: string | null;
		rules: string[];
		blob: Blob | null;
		error: string | null;
	};
	let results = $state<Result[]>([]);
	let rec: Recorder | null = null;
	let recState = $state<'idle' | 'starting' | 'recording' | 'stopping'>('idle');
	let recMs = $state(0);
	let recHow = '';
	let pressAt = 0;
	let micAt = 0;
	let timer: ReturnType<typeof setInterval> | null = null;
	let note = $state('');
	let firstPress = true;
	/** '' = §4.1's order; otherwise this type (the MP4-first question for Android Chrome, §4.1, §12.10) */
	let askFor = $state('');

	function rules(r: Pick<Result, 'format' | 'bytes' | 'durationMs' | 'sniff' | 'peaks'>): string[] {
		const out: string[] = [];
		const ms = r.durationMs ?? 0;
		const max = Math.max(...r.peaks, 0);
		out.push(max >= PLACE_CHAT.silentPeak ? `✓ peaks: highest ${max} (≥ ${PLACE_CHAT.silentPeak})` : `✗ silent: highest peak ${max}`);
		out.push(r.bytes >= PLACE_CHAT.voiceMinBytes && r.bytes <= PLACE_CHAT.voiceMaxBytes ? `✓ size ${r.bytes.toLocaleString()} B (cap ${PLACE_CHAT.voiceMaxBytes.toLocaleString()})` : `✗ size ${r.bytes.toLocaleString()} B outside ${PLACE_CHAT.voiceMinBytes}..${PLACE_CHAT.voiceMaxBytes}`);
		const ceiling = PLACE_CHAT.rateSlackBytes + ms * (r.format === 'mp4' ? PLACE_CHAT.mp4BytesPerMs : PLACE_CHAT.rateBytesPerMs);
		out.push(r.bytes <= ceiling ? `✓ rate ceiling ${Math.round(ceiling).toLocaleString()} B for ${ms} ms` : `✗ over the rate ceiling (${Math.round(ceiling).toLocaleString()} B for ${ms} ms)`);
		if (r.sniff) {
			const m = r.sniff.durationMs;
			out.push(r.sniff.format === r.format ? `✓ sniffed ${r.sniff.format} = declared` : `✗ sniffed ${r.sniff.format}, declared ${r.format}`);
			out.push(m >= PLACE_CHAT.measuredMinMs && m <= PLACE_CHAT.measuredMaxMs ? `✓ measured ${m} ms` : `✗ measured ${m} ms outside ${PLACE_CHAT.measuredMinMs}..${PLACE_CHAT.measuredMaxMs}`);
			out.push(Math.abs(m - ms) <= PLACE_CHAT.driftMs ? `✓ drift ${Math.abs(m - ms)} ms (≤ ${PLACE_CHAT.driftMs})` : `✗ drift ${Math.abs(m - ms)} ms`);
			out.push(r.sniff.otherBytes <= PLACE_CHAT.overheadMax ? `✓ non-audio ${r.sniff.otherBytes} B (≤ ${PLACE_CHAT.overheadMax})` : `✗ non-audio ${r.sniff.otherBytes} B`);
		}
		return out;
	}

	async function finish(t: Take) {
		const raw = t.blob;
		const p = await prepareTake(t);
		const base = { n: results.length + 1, how: recHow, micMs: Math.round(micAt - pressAt), ctx: audioContext()?.state ?? 'none', mime: t.mime, rawBytes: raw.size, clockMs: t.durationMs };
		if (!p.ok) {
			results = [...results, { ...base, format: t.format, bytes: raw.size, durationMs: null, kbps: null, peaks: [], peaksFrom: '-', patched: null, webmDuration: null, sniff: null, refused: null, rules: [], blob: raw, error: `prepare: ${p.why}` }];
			return;
		}
		const take = p.take;
		const bytes = new Uint8Array(await take.blob.arrayBuffer());
		let s: Sniffed | null = null;
		let refused: string | null = null;
		const tS = performance.now();
		try {
			s = sniff(bytes);
		} catch (e) {
			refused = e instanceof SniffError ? e.reason : String(e);
		}
		const sniffMs = performance.now() - tS;
		const r: Result = {
			...base,
			format: take.format,
			bytes: take.bytes,
			durationMs: take.durationMs,
			kbps: Math.round(((take.bytes * 8) / Math.max(1, take.durationMs)) * 10) / 10,
			peaks: take.peaks,
			peaksFrom: `${p.peaksFrom}; sniff ${sniffMs.toFixed(1)} ms`,
			patched: take.format === 'webm' ? p.patched : null,
			webmDuration: take.format === 'webm' ? webmDurationMs(bytes) : null,
			sniff: s,
			refused,
			rules: [],
			blob: take.blob,
			error: null
		};
		r.rules = rules(r);
		results = [...results, r];
	}

	function begin(stream: MediaStream, how: string) {
		micAt = performance.now();
		recHow = askFor ? `${how}, asked for ${askFor}` : how;
		for (const tr of stream.getAudioTracks()) {
			tr.addEventListener('mute', () => ev('mic track mute'));
			tr.addEventListener('unmute', () => ev('mic track unmute'));
			tr.addEventListener('ended', () => ev('mic track ended'));
			const st = tr.getSettings();
			ev(`mic settings: ${st.sampleRate ?? '?'} Hz, ${st.channelCount ?? '?'} ch, echo ${st.echoCancellation}, noise ${st.noiseSuppression}, gain ${st.autoGainControl}`);
		}
		rec = new Recorder(stream, {
			mime: askFor || undefined,
			onlimit: (why) => {
				ev(`limit: ${why}`);
				void stop();
			},
			onmicstop: () => ev('recorder: mic stopped')
		});
		try {
			rec.start();
		} catch (e) {
			stopStream(stream);
			rec = null;
			recState = 'idle';
			note = `MediaRecorder refused to start: ${(e as Error).name}`;
			return;
		}
		ev(`recording ${rec.mimeType || '(no type yet)'} after ${Math.round(micAt - pressAt)} ms`);
		recState = 'recording';
		timer = setInterval(() => (recMs = rec?.elapsed() ?? 0), 200);
	}

	function start(how: string) {
		if (recState !== 'idle') return;
		note = '';
		resumeAudio();
		pressAt = performance.now();
		recState = 'starting';
		const tag = firstPress ? `${how}, first press after load` : how;
		firstPress = false;
		openMic().then(
			(s) => {
				if (recState !== 'starting') return stopStream(s);
				begin(s, tag);
			},
			(e: unknown) => {
				recState = 'idle';
				note = `Mic failed: ${(e as Error)?.name} (${micFailure(e)})`;
				ev(note);
			}
		);
	}

	async function stop() {
		if (timer) clearInterval(timer);
		timer = null;
		const r = rec;
		rec = null;
		if (recState === 'starting') {
			recState = 'idle';
			return;
		}
		if (!r) return;
		recState = 'stopping';
		const t = await r.stop();
		ev(`stopped: ${t.blob.size} B, ${Math.round(t.durationMs)} ms`);
		recState = 'idle';
		await finish(t);
	}

	function holdDown(e: PointerEvent) {
		if (e.button > 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		start('hold');
	}
	function holdUp() {
		if (recState === 'recording' || recState === 'starting') void stop();
	}

	// ------------------------------------------------------------------------------------------ pause / resume (Record more)
	let pauseResult = $state('');
	async function pauseTest() {
		pauseResult = 'Recording 2 s, pause 1 s, record 2 s…';
		resumeAudio();
		let s: MediaStream;
		try {
			s = await openMic();
		} catch (e) {
			pauseResult = `Mic failed: ${(e as Error).name}`;
			return;
		}
		const r = new Recorder(s);
		try {
			r.start();
		} catch (e) {
			stopStream(s);
			pauseResult = `MediaRecorder refused: ${(e as Error).name}`;
			return;
		}
		const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
		await wait(2000);
		r.pause();
		const pausedOk = r.paused;
		await wait(1000);
		r.resume();
		const resumedOk = r.running;
		await wait(2000);
		const t = await r.stop();
		const p = await prepareTake(t);
		pauseResult = `pause() ${pausedOk ? 'worked' : 'did nothing'}, resume() ${resumedOk ? 'worked' : 'did nothing'}; clock ${Math.round(t.durationMs)} ms (expect ~4000); ${p.ok ? `decoded ${p.take.durationMs} ms, ${p.take.bytes} B` : `decode failed: ${p.why}`}`;
		if (p.ok) {
			const n = results.length + 1;
			results = [...results, { n, how: 'pause test', micMs: 0, ctx: audioContext()?.state ?? 'none', mime: t.mime, rawBytes: t.blob.size, format: p.take.format, bytes: p.take.bytes, clockMs: t.durationMs, durationMs: p.take.durationMs, kbps: null, peaks: p.take.peaks, peaksFrom: p.peaksFrom, patched: p.patched, webmDuration: null, sniff: null, refused: null, rules: [], blob: p.take.blob, error: null }];
		}
	}

	// ------------------------------------------------------------------------------------------ playback (the real player)
	let wait = $state(0);
	const holdBlobs = new Map<string, Blob>();
	const player = createPlayer({
		loader: async (id, signal, onprogress) => {
			const b = holdBlobs.get(id);
			if (!b) throw new Error('gone');
			const steps = 10;
			for (let i = 1; i <= steps; i++) {
				await new Promise((r) => setTimeout(r, wait / steps));
				if (signal.aborted) throw new DOMException('aborted', 'AbortError');
				onprogress(i / steps);
			}
			return b;
		}
	});
	let latest = $state<PlayerSnap | null>(null);
	$effect(() => player.subscribe((s) => (latest = s)));
	const snap = $derived(latest ?? player.state);
	let outcomes = $state<Record<string, string>>({});
	$effect(() => {
		const s = snap;
		if (!s.key) return;
		const prev = outcomes[s.key];
		const now = s.phase === 'playing' ? 'played' : s.phase === 'paused' && prev !== 'played' ? 'did not start (tap ▶ again)' : prev;
		if (now && now !== prev) outcomes = { ...outcomes, [s.key]: now };
	});
	function playItem(key: string, blob: Blob, format: VoiceFormat, durationMs: number) {
		// a new note id each time, so every play goes through unlock-then-fetch (nothing cached)
		const id = `${key}-${Math.random().toString(36).slice(2)}`;
		holdBlobs.set(id, blob);
		const item: PlayItem = { key, messageId: null, noteId: id, format, durationMs, bytes: blob.size };
		player.close();
		outcomes = { ...outcomes, [key]: wait ? `waiting ${wait / 1000} s…` : 'loading' };
		player.toggle(item);
	}

	const samples = $derived(
		data.samples.map((s) => {
			const bin = atob(s.b64);
			const u = new Uint8Array(new ArrayBuffer(bin.length));
			for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
			return { ...s, blob: new Blob([u], { type: s.type }), bytes: u.length };
		})
	);

	// ------------------------------------------------------------------------------------------ results to copy
	const report = $derived(
		JSON.stringify(
			{
				at: new Date().toISOString(),
				phone,
				takes: results.map(({ blob: _b, ...r }) => r),
				playback: outcomes,
				pauseTest: pauseResult,
				events
			},
			null,
			1
		)
	);
	let copied = $state('');
	async function copy() {
		try {
			await navigator.clipboard.writeText(report);
			copied = 'Copied.';
		} catch {
			copied = 'Copy failed: select the text and copy it by hand.';
		}
	}
	const clipName = (r: Result) => (r.format === 'mp4' ? 'iphone.m4a' : r.format === 'webm' ? 'android.webm' : `clip.${r.format ?? 'bin'}`);
	let urls = new Map<Blob, string>();
	function urlOf(b: Blob) {
		let u = urls.get(b);
		if (!u) urls.set(b, (u = URL.createObjectURL(b)));
		return u;
	}
	onDestroy(() => {
		if (timer) clearInterval(timer);
		rec?.discard();
		player.destroy();
		for (const u of urls.values()) URL.revokeObjectURL(u);
		urls = new Map();
	});
	const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
</script>

<svelte:head><title>Voice lab</title></svelte:head>

<div class="wrap page stack lab">
	<h1 class="h">🎙️ Voice lab</h1>
	<p class="small">For your phone test before voice notes are built on. Nothing here is uploaded or stored; voice notes can stay off. Only admins see this page.</p>

	<details class="card" open>
		<summary><b>What to do (about 20 minutes a phone)</b></summary>
		<ol class="steps small">
			<li>Open this page on each phone: a current iPhone in Safari, an iPhone on iOS 15 or 16 (an iPhone 7, 8 or X), a cheap Android in Chrome. Samsung Internet and the home-screen app too if you can.</li>
			<li><b>First hold:</b> right after the page opens, before tapping anything else, press and hold <i>Hold to record</i>, talk for 5 seconds, let go. The waveform under the take must not be flat, and the first check line must say ✓.</li>
			<li><b>Tap:</b> tap <i>Start</i>, talk normally for 10 seconds, tap <i>Stop</i>. Then tap ▶ next to it: it should play from the start, at normal volume.</li>
			<li><b>Slow download:</b> choose "Play after a 4 s wait" below, then tap ▶ on a take: it must still play when the wait ends. Try it with earbuds too.</li>
			<li><b>MP4 on Android:</b> on the Android phone only, set "Record as" to audio/mp4;codecs=mp4a.40.2 and record 10 seconds and then a full minute. Note whether it works, its size and whether the iPhone on iOS 15 or 16 plays the saved clip.</li>
			<li><b>A full minute:</b> tap <i>Start</i> and keep talking until it stops by itself at 60 seconds. Note the size (it must stay under 512 KB) and the kbit/s.</li>
			<li><b>Interruptions:</b> start a recording, then lock the screen; another time switch to another app; another time have someone call you. Come back and look at "What happened" and at the take.</li>
			<li><b>Samples:</b> tap ▶ on each of the four samples. Note which ones play (an old iPhone may not play WebM).</li>
			<li><b>Pause test:</b> tap <i>Run the pause test</i> and wait 5 seconds.</li>
			<li><b>Save a clip:</b> record 5 seconds and tap <i>Save clip</i> under it (iphone.m4a on the iPhone, android.webm on the Android). Send the files to the builder.</li>
			<li><b>Results:</b> tap <i>Copy results</i> at the bottom and paste them into a note for the builder (they go in .qa/vn/C/spike.md).</li>
		</ol>
	</details>

	<section class="card stack" style="gap: 8px">
		<h2 class="h2">This phone</h2>
		<pre class="pre" data-lab-phone>{JSON.stringify(phone, null, 1)}</pre>
	</section>

	<section class="card stack" style="gap: 10px" aria-labelledby="rec-h">
		<h2 id="rec-h" class="h2">Record</h2>
		<div class="row wrap-row">
			<button type="button" class="btn primary big hold" onpointerdown={holdDown} onpointerup={holdUp} onpointercancel={holdUp} oncontextmenu={(e) => e.preventDefault()} data-lab-hold>Hold to record</button>
			{#if recState === 'idle'}
				<button type="button" class="btn big" onclick={() => start('tap')} data-lab-start>Start</button>
			{:else}
				<button type="button" class="btn big danger" onclick={() => void stop()} data-lab-stop>Stop</button>
			{/if}
		</div>
		<p class="small" role="status" data-lab-state>{recState === 'idle' ? 'Ready.' : recState === 'starting' ? 'Starting mic…' : recState === 'recording' ? `● Recording ${clock(recMs)}` : 'Finishing…'}</p>
		{#if note}<p class="small bad" role="alert">{note}</p>{/if}
		<label class="row small">Record as: <select bind:value={askFor} data-lab-ask>
			<option value="">The usual order ({phone.recordFirst ?? '…'})</option>
			{#each RECORD_ORDER as t (t)}<option value={t}>{t}</option>{/each}
		</select></label>
		<label class="row small">Playback: <select bind:value={wait} data-lab-wait><option value={0}>Play at once</option><option value={4000}>Play after a 4 s wait</option><option value={8000}>Play after an 8 s wait</option></select></label>
	</section>

	{#each [...results].reverse() as r (r.n)}
		<section class="card stack take" style="gap: 6px" data-lab-take={r.n}>
			<div class="row between"><b>Take {r.n} · {r.how}</b>{#if r.blob && r.format}<button type="button" class="btn sm" onclick={() => playItem(`take${r.n}`, r.blob!, r.format!, r.durationMs ?? r.clockMs)} aria-label="Play take {r.n}">▶</button>{/if}</div>
			{#if r.error}<p class="small bad">{r.error}</p>{/if}
			{#if r.peaks.length}<div class="wv"><Waveform peaks={r.peaks} duration={(r.durationMs ?? r.clockMs) / 1000} label="Waveform of take {r.n}" /></div>{/if}
			<p class="tiny mono">{r.mime || '(no type)'} · {r.format ?? '?'} · {r.bytes.toLocaleString()} B (raw {r.rawBytes.toLocaleString()}) · clock {Math.round(r.clockMs)} ms · decoded {r.durationMs ?? '–'} ms · {r.kbps ?? '–'} kbit/s · mic after {r.micMs} ms · AudioContext {r.ctx} · peaks from {r.peaksFrom}{r.patched !== null ? ` · Duration patch ${r.patched ? 'ok' : 'failed'} (${r.webmDuration === null ? 'none' : `${Math.round(r.webmDuration)} ms`})` : ''}</p>
			<p class="tiny mono">{r.sniff ? `sniff: ${r.sniff.format}/${r.sniff.codec} ${r.sniff.channels} ch ${r.sniff.rate} Hz, ${r.sniff.durationMs} ms, audio ${r.sniff.audioBytes} B, other ${r.sniff.otherBytes} B` : r.refused ? `sniff REFUSED: ${r.refused}` : ''}</p>
			{#if r.rules.length}<ul class="tiny rules">{#each r.rules as l (l)}<li class:bad={l.startsWith('✗')}>{l}</li>{/each}</ul>{/if}
			{#if outcomes[`take${r.n}`]}<p class="tiny">Playback: {outcomes[`take${r.n}`]}</p>{/if}
			{#if r.blob}<a class="btn sm" href={urlOf(r.blob)} download={clipName(r)}>Save clip ({clipName(r)})</a>{/if}
		</section>
	{/each}

	<section class="card stack" style="gap: 8px" aria-labelledby="s-h">
		<h2 id="s-h" class="h2">Samples (5 s of speech)</h2>
		{#each samples as s (s.name)}
			<div class="row between sample">
				<span class="small">{s.name} · {Math.round(s.bytes / 1000)} KB · canPlayType: {canPlayFormat(s.format) ? 'yes' : 'no'}{outcomes[`sample${s.name}`] ? ` · ${outcomes[`sample${s.name}`]}` : ''}</span>
				<button type="button" class="btn sm" onclick={() => playItem(`sample${s.name}`, s.blob, s.format, 5000)} aria-label="Play {s.name}">▶</button>
			</div>
		{/each}
		<p class="tiny muted">Now playing: {snap.key ?? 'nothing'} · {snap.phase} · {Math.round(snap.loaded * 100)} % · {snap.t.toFixed(1)} s · seekable {snap.seekable ? 'yes' : 'no'}</p>
	</section>

	<section class="card stack" style="gap: 8px">
		<h2 class="h2">Pause test (for "Record more")</h2>
		<button type="button" class="btn" onclick={pauseTest} data-lab-pause>Run the pause test</button>
		{#if pauseResult}<p class="small" data-lab-pause-result>{pauseResult}</p>{/if}
	</section>

	<section class="card stack" style="gap: 8px">
		<h2 class="h2">What happened</h2>
		<pre class="pre" data-lab-events>{events.join('\n') || 'Nothing yet.'}</pre>
	</section>

	<section class="card stack" style="gap: 8px">
		<h2 class="h2">Results</h2>
		<button type="button" class="btn primary" onclick={copy}>Copy results</button>
		{#if copied}<p class="small" role="status">{copied}</p>{/if}
		<textarea class="pre out" readonly rows="8" aria-label="Results as text" data-lab-report>{report}</textarea>
	</section>
</div>

<style>
	.lab { max-width: 640px; }
	.h { font-size: 1.8rem; }
	.h2 { font-size: 1.1rem; }
	.steps { margin: 8px 0 0; padding-left: 1.3em; display: grid; gap: 6px; }
	summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; }
	.pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.72rem; background: var(--bg-2); border-radius: 8px; padding: 8px; max-height: 260px; overflow: auto; }
	.out { width: 100%; font-family: ui-monospace, monospace; }
	.big { min-height: 56px; font-size: 1.05rem; }
	.hold { touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
	.wv { display: flex; height: 44px; }
	.mono { font-family: ui-monospace, monospace; overflow-wrap: anywhere; }
	.rules { margin: 0; padding-left: 1.1em; }
	.bad { color: var(--bad); }
	.sample { gap: 8px; }
	.sample .small { min-width: 0; overflow-wrap: anywhere; }
	select { min-height: 44px; }
</style>
