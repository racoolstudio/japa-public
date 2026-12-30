<script lang="ts">
	/**
	 * /dev/voice (PLACE-CHAT-SPEC §5.7, §12.9): development only (404 on the live site, +page.ts).
	 * 1. Every voice bubble state, drawn from fixtures inside the real place-chat row (U's MessageBubble), with a fake
	 *    loader: synthetic audio after a short download, one note that fails, one that hits the daily limit.
	 * 2. A recorder playground: the real PlaceComposer with a pretend room. Takes stay on this page (nothing uploads) and
	 *    play from memory; their format, size, rate and waveform source are listed.
	 * Test hooks (window.__vnTest, dev only): cantPlay, saveData, fakeMic, micDelayMs, maxMs, log.
	 */
	import { onDestroy } from 'svelte';
	import MessageBubble from '#lib/components/chat/MessageBubble.svelte';
	import type { Bubble } from '#lib/components/chat/chat.ts';
	import VoiceBubble from '#lib/components/chat/voice/VoiceBubble.svelte';
	import PlaceComposer from '#lib/components/chat/voice/PlaceComposer.svelte';
	import VoiceSheet from '#lib/components/chat/voice/VoiceSheet.svelte';
	import VoiceSettings from '#lib/components/chat/voice/VoiceSettings.svelte';
	import { createPlayer, LoadError, type Loader } from '#lib/client/voice/player.ts';
	import { resumeAudio, VN_SHEET, type VoiceTestHooks } from '#lib/client/voice/support.ts';
	import { webmDurationMs } from '#lib/client/voice/webmDuration.ts';
	import type { VoiceTake } from '#lib/client/voice/upload.ts';
	import type { PlaceMe, PlaceMessage, PlaceRefusalCode, PlaceRoom, VoiceFormat, VoiceLock } from '#lib/sim/placeChat.ts';

	type Gone = 'expired' | 'unsent' | 'hidden' | 'removed' | 'reported' | null;
	type Row = { m: PlaceMessage; gone?: Gone; upload?: { progress: number; failed: string | null } | null; blob?: Blob | null; label: string; info?: string };

	// a seeded waveform that looks like speech: syllables, pauses, a louder middle
	function speechPeaks(seed: number, n = 64): number[] {
		let x = seed * 9301 + 49297;
		const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
		return Array.from({ length: n }, (_, i) => {
			const syll = Math.abs(Math.sin(i * 0.9 + seed)) * 0.7 + 0.3;
			const pause = rnd() < 0.12 ? 0.08 : 1;
			return Math.round(Math.min(255, (40 + rnd() * 200) * syll * pause));
		});
	}

	// synthetic speech-like audio as a WAV: a buzz shaped by the waveform, 8 kHz mono
	function synthWav(peaks: number[], ms: number): Blob {
		const rate = 8000;
		const n = Math.round((rate * ms) / 1000);
		const b = new DataView(new ArrayBuffer(44 + n * 2));
		const ascii = (o: number, s: string) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
		ascii(0, 'RIFF');
		b.setUint32(4, 36 + n * 2, true);
		ascii(8, 'WAVEfmt ');
		b.setUint32(16, 16, true);
		b.setUint16(20, 1, true);
		b.setUint16(22, 1, true);
		b.setUint32(24, rate, true);
		b.setUint32(28, rate * 2, true);
		b.setUint16(32, 2, true);
		b.setUint16(34, 16, true);
		ascii(36, 'data');
		b.setUint32(40, n * 2, true);
		for (let i = 0; i < n; i++) {
			const env = peaks[Math.min(peaks.length - 1, Math.floor((i / n) * peaks.length))] / 255;
			const f = 140 + 40 * Math.sin(i / 900);
			const v = env * 0.5 * (Math.sin((2 * Math.PI * f * i) / rate) + 0.4 * Math.sin((2 * Math.PI * 2.3 * f * i) / rate));
			b.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32000), true);
		}
		return new Blob([b.buffer], { type: 'audio/wav' });
	}

	const now = Date.now();
	const H = 3_600_000;
	const peaksOf = new Map<string, { peaks: number[]; ms: number }>();
	let seq = 1;
	function voice(over: Partial<PlaceMessage> & { ms: number; kb: number; noteId?: string | null; format?: VoiceFormat; locked?: VoiceLock | null; seed?: number }): PlaceMessage {
		const id = seq++;
		const peaks = speechPeaks(over.seed ?? id);
		const noteId = over.noteId === undefined ? `note${String(id).padStart(18, '0')}` : over.noteId;
		if (noteId) peaksOf.set(noteId, { peaks, ms: over.ms });
		return {
			id,
			handle: over.handle ?? 'ada_lagos',
			look: null,
			mine: over.mine ?? false,
			kind: 'voice',
			body: over.body ?? '',
			at: over.at ?? now - (30 - id) * 60_000,
			expiresAt: over.expiresAt ?? now + 20 * H,
			voice: { id: noteId, format: over.format ?? 'webm', durationMs: over.ms, bytes: over.kb * 1000, peaks, locked: over.locked ?? null },
			hidden: over.hidden,
			seen: 'x'.repeat(22)
		};
	}
	function text(body: string, over: Partial<PlaceMessage> = {}): PlaceMessage {
		return { id: seq++, handle: over.handle ?? 'tunde_k', look: null, mine: over.mine ?? false, kind: 'text', body, at: now - 9 * 60_000, expiresAt: now + 20 * H, seen: 'x'.repeat(22) };
	}

	const rows: Row[] = [
		{ m: voice({ ms: 23_000, kb: 70, body: "Leaving for Abuja tomorrow, who's in?" }), label: 'Theirs, not played yet, with a caption' },
		{ m: voice({ ms: 7_000, kb: 22 }), label: 'Theirs, next in the run (play-on)' },
		{ m: voice({ ms: 12_000, kb: 37 }), label: 'Theirs, third in the run' },
		{ m: text('Who dey go Yaba?'), label: 'A typed message ends the run' },
		{ m: voice({ ms: 14_000, kb: 43, mine: true, handle: 'me_dev' }), label: 'Yours, sent ✓' },
		{ m: { ...voice({ ms: 9_000, kb: 28, mine: true, handle: 'me_dev', noteId: null }), id: -1 }, upload: { progress: 0.4, failed: null }, label: 'Yours, sending (40 %)' },
		{ m: { ...voice({ ms: 6_000, kb: 19, mine: true, handle: 'me_dev', noteId: null }), id: -2 }, upload: { progress: 0, failed: 'Not sent. Check your connection and try again.' }, label: 'Yours, not sent' },
		{ m: voice({ ms: 23_000, kb: 70, noteId: null, locked: 'off', body: 'Na the Abuja job fair I dey talk.' }), label: 'Voice notes off for you' },
		{ m: voice({ ms: 18_000, kb: 55, noteId: null, locked: 'new' }), label: 'A new account (locked: new)' },
		{ m: voice({ ms: 23_000, kb: 70, expiresAt: now - 1000, body: 'This one has gone.' }), label: 'Expired' },
		{ m: voice({ ms: 11_000, kb: 33 }), gone: 'unsent', label: 'Unsent while on screen' },
		{ m: voice({ ms: 11_000, kb: 33 }), gone: 'hidden', label: 'Hidden after reports' },
		{ m: voice({ ms: 11_000, kb: 33 }), gone: 'removed', label: 'Removed by a moderator' },
		{ m: voice({ ms: 11_000, kb: 33 }), gone: 'reported', label: 'You reported it' },
		{ m: voice({ ms: 20_000, kb: 60, format: 'ogg', body: 'Caption still shows.' }), label: "This phone can't play it (hook: cantPlay ogg)" },
		{ m: voice({ ms: 15_000, kb: 46, noteId: 'failfailfailfailfailfa' }), label: 'Download fails: Couldn’t load · Retry' },
		{ m: voice({ ms: 15_000, kb: 46, noteId: 'slowslowslowslowslowsl' }), label: 'Daily listening limit (429)' },
		{ m: voice({ ms: 31_000, kb: 95, mine: true, handle: 'me_dev', hidden: true }), label: 'Yours, hidden while a moderator checks it' },
		{ m: voice({ ms: 59_000, kb: 181, handle: 'bisi_ng', body: 'A long caption that wraps onto more than one line at 360 px, to check nothing is cut: 120 characters max!' }), label: 'Theirs, 0:59, long caption' }
	];

	const loader: Loader = async (noteId, signal, onprogress) => {
		if (noteId.startsWith('slow')) throw new LoadError('slow');
		for (let i = 1; i <= 8; i++) {
			await new Promise((r) => setTimeout(r, 120));
			if (signal.aborted) throw new DOMException('aborted', 'AbortError');
			onprogress(i / 8);
		}
		if (noteId.startsWith('fail')) throw new LoadError('failed');
		const p = peaksOf.get(noteId);
		return synthWav(p?.peaks ?? speechPeaks(1), p?.ms ?? 3000);
	};
	const player = createPlayer({ loader });
	const mine = createPlayer();
	onDestroy(() => {
		player.destroy();
		mine.destroy();
	});
	// before any bubble renders: the "can't play" fixture is an Ogg note this page treats as unplayable
	if (typeof window !== 'undefined') {
		const w = window as unknown as { __vnTest?: VoiceTestHooks };
		w.__vnTest ??= {};
		w.__vnTest.cantPlay ??= ['ogg'];
	}
	player.setList(rows.map((r) => r.m));

	function asBubble(m: PlaceMessage): Bubble {
		return { id: m.id, channel: 'place:lagos:buka', userId: m.mine ? 1 : 0, handle: m.handle, body: m.body, at: m.at, kind: 'text', meta: null, look: m.look, tmp: m.id < 0 ? m.id : undefined, pending: m.id < 0 };
	}
	let menu = $state('');

	// ---- the playground
	let code = $state<'' | PlaceRefusalCode>('');
	let roomVoice = $state<'on' | 'off'>('on');
	let shut = $state(false);
	const room = $derived<PlaceRoom>({ channel: 'place:lagos:buka', city: 'lagos', place: 'buka', name: 'Mama Kemi Buka', emoji: '🍲', open: !shut, opensText: shut ? 'Opens 07:00' : null, keeper: null, here: 2, text: 'on', voice: roomVoice, talk: 1 });
	const me = $derived<PlaceMe>({ voice: code === 'voiceOff' ? 'off' : 'on', post: null, send: code || null, hear: true });
	let value = $state('');
	let sheet = $state(false);
	let recording = $state(false);
	let takes = $state<{ m: PlaceMessage; blob: Blob; info: string }[]>([]);
	let texts = $state<string[]>([]);
	let tseq = -100;
	function onvoice(t: VoiceTake) {
		const id = tseq--;
		const m: PlaceMessage = { id, handle: 'me_dev', look: null, mine: true, kind: 'voice', body: t.caption, at: Date.now(), expiresAt: Date.now() + 24 * H, voice: { id: null, format: t.format, durationMs: t.durationMs, bytes: t.bytes, peaks: t.peaks, locked: null }, seen: '' };
		const kbps = ((t.bytes * 8) / Math.max(1, t.durationMs)).toFixed(1);
		void t.blob.arrayBuffer().then((buf) => {
			const wd = t.format === 'webm' ? webmDurationMs(new Uint8Array(buf)) : null;
			const info = `${t.mime || '(no type)'} · ${t.format} · ${t.bytes.toLocaleString()} B · ${(t.durationMs / 1000).toFixed(2)} s · ${kbps} kbit/s · peak max ${Math.max(...t.peaks)}${t.format === 'webm' ? ` · Duration ${wd === null ? 'none' : `${Math.round(wd)} ms`}` : ''}${t.caption ? ` · caption "${t.caption}"` : ''}`;
			takes = [...takes, { m, blob: t.blob, info }];
			const w = window as unknown as { __vnTakes?: unknown[] };
			(w.__vnTakes ??= []).push({ format: t.format, mime: t.mime, bytes: t.bytes, durationMs: t.durationMs, peaks: t.peaks, caption: t.caption, webmDurationMs: wd });
		});
	}
	$effect(() => {
		const open = () => (sheet = true);
		window.addEventListener(VN_SHEET, open);
		// §4.2.5: every click on the page resumes its one AudioContext (the thread does the same)
		window.addEventListener('click', resumeAudio, true);
		return () => {
			window.removeEventListener(VN_SHEET, open);
			window.removeEventListener('click', resumeAudio, true);
		};
	});
</script>

<svelte:head><title>Voice notes · dev</title></svelte:head>

<main class="dev">
	<h1 class="h">🎙️ Voice notes (dev)</h1>
	<p class="small muted">Every bubble state from fixtures, then the recorder. Dev only. Audio here is synthetic; nothing uploads.</p>

	<section class="thread-box" aria-labelledby="g-h">
		<h2 id="g-h" class="sec">Bubble states</h2>
		<div class="msgs" role="log" aria-label="Messages at Mama Kemi Buka (fixtures)" data-vn-gallery>
			{#each rows as r (r.m.id)}
				<p class="lab">{r.label}</p>
				{#if r.m.kind === 'voice'}
					<MessageBubble m={asBubble(r.m)} mine={r.m.mine} first={true} last={true} onmenu={(b) => (menu = `⋯ for message ${b.id}`)} faded={!!r.gone} menuLabel="More options for this voice note">
						{#snippet children()}
							<VoiceBubble m={r.m} {player} gone={r.gone ?? null} upload={r.upload ?? null} first={true} onturnon={() => (sheet = true)} onretry={() => (menu = `retry ${r.m.id}`)} />
						{/snippet}
					</MessageBubble>
				{:else}
					<MessageBubble m={asBubble(r.m)} mine={r.m.mine} first={true} last={true} onmenu={(b) => (menu = `⋯ for message ${b.id}`)} />
				{/if}
			{/each}
		</div>
		{#if menu}<p class="small" role="status">{menu}</p>{/if}
	</section>

	<section class="thread-box" aria-labelledby="p-h">
		<h2 id="p-h" class="sec">Recorder playground</h2>
		<div class="ctl">
			<label>me.send <select bind:value={code} data-dev-code>
				<option value="">null (may send)</option>
				<option value="voiceOff">voiceOff</option>
				<option value="verify">verify</option>
				<option value="tooNew">tooNew</option>
				<option value="banned">banned</option>
				<option value="slow">slow</option>
			</select></label>
			<label>room.voice <select bind:value={roomVoice}><option value="on">on</option><option value="off">off</option></select></label>
			<label class="chk"><input type="checkbox" bind:checked={shut} /> shut</label>
		</div>
		<div class="msgs" role="log" aria-label="Your takes" data-vn-takes>
			{#each takes as t (t.m.id)}
				<MessageBubble m={asBubble(t.m)} mine={true} first={true} last={true}>
					{#snippet children()}
						<VoiceBubble m={t.m} player={mine} blob={t.blob} first={true} />
					{/snippet}
				</MessageBubble>
				<p class="info tiny" data-vn-take-info>{t.info}</p>
			{:else}
				<p class="small muted">Hold 🎙️ (or tap it) to record. Takes show here.</p>
			{/each}
			{#each texts as tx, i (i)}<p class="small">Text sent: {tx}</p>{/each}
		</div>
		<div class="composer-box">
			<PlaceComposer {room} {me} bind:value onsend={(b) => (texts = [...texts, b])} {onvoice} onturnon={() => (sheet = true)} onrecording={(on) => (recording = on)} />
		</div>
		<p class="tiny muted" data-vn-recording={recording ? '1' : '0'}>Recording: {recording ? 'yes' : 'no'}</p>
	</section>

	<section class="card stack" style="gap: 8px" aria-labelledby="vs-h"><h3 id="vs-h">💬 Chat and voice notes</h3><VoiceSettings /></section>
	<VoiceSheet open={sheet} onclose={() => (sheet = false)} />
</main>

<style>
	.dev { max-width: 760px; margin: 0 auto; padding: 16px 16px 120px; display: grid; gap: 16px; }
	.h { font-size: 1.6rem; }
	.sec { font-size: 1.05rem; padding: 8px 10px 0; }
	.thread-box { --bubble-mine: #d9fdd3; --bubble-theirs: #ffffff; --bubble-fg: #111b21; --bubble-muted: #667781; --chat-bg: #efeae2; --chat-bar: #f0f2f5; background: var(--chat-bg); border-radius: 14px; overflow: hidden; }
	:global(:root[data-theme='dark']) .thread-box { --bubble-mine: #144d37; --bubble-theirs: #1f2c34; --bubble-fg: #e9edef; --bubble-muted: #8696a0; --chat-bg: #0b141a; --chat-bar: #1f2c34; }
	.msgs { padding: 8px 10px 12px; display: flex; flex-direction: column; }
	.lab { margin: 12px 0 0; font-size: 0.72rem; color: #54656f; font-weight: 700; }
	.info { margin: 2px 0 8px; color: #54656f; overflow-wrap: anywhere; }
	.ctl { display: flex; flex-wrap: wrap; gap: 8px 14px; padding: 8px 10px; font-size: 0.85rem; }
	.ctl select { min-height: 44px; }
	.chk { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; min-width: 44px; }
	.composer-box { position: relative; }
</style>
