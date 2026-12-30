<script lang="ts">
	/**
	 * A voice note in a place chat (PLACE-CHAT-SPEC §4.6, §4.7, §10). Lives inside MessageBubble's `.vwrap` (U), which is
	 * 72 % of the row (at most 320 px) and carries the face, the handle, the gutter ⋯ and the long press; this is the
	 * bubble box itself.
	 *
	 * Row 1: play (44 × 44) and the waveform (a slider, 44 px tall). The caption, if any. Row 2 (44 px): "● 0:23 · 70 KB"
	 * (the dot and bold length while it is not played yet, theirs only), the speed button (its own box 44 × 44 with the
	 * 36 × 24 pill inside), the time and your own ticks. No bubble ever shows how long a note has left.
	 * Collapsed one-line states: voice notes off (or locked), expired, deleted, hidden, removed, reported, can't play.
	 */
	import type { PlaceMessage } from '#lib/sim/placeChat.ts';
	import { PLACE_TEXT } from '#lib/sim/placeChat.ts';
	import { bubbleTime } from '../chat.ts';
	import Waveform from './Waveform.svelte';
	import { isPlayed, playable, type PlayItem, type PlayerSnap, type VoicePlayer } from '#lib/client/voice/player.ts';
	import { countCantPlay, platform } from '#lib/client/voice/support.ts';

	type Gone = 'expired' | 'unsent' | 'hidden' | 'removed' | 'reported' | null;

	let {
		m,
		player,
		gone = null,
		upload = null,
		onretry,
		onturnon,
		offer = true,
		first = false,
		blob = null
	}: {
		m: PlaceMessage;
		player: VoicePlayer;
		/** decided by the thread from `gone[]`, expiry and the reader's own report */
		gone?: Gone;
		/** your own note on its way: the PUT's progress, or why it failed ("Not sent · Retry") */
		upload?: { progress: number; failed: string | null } | null;
		onretry?: () => void;
		/** [Turn on] in the locked one-liner and ▶ while voice notes are off: the thread opens the turn-on sheet */
		onturnon?: () => void;
		/** show [Turn on] on this note: the thread offers it on its newest locked note only, never a wall of them */
		offer?: boolean;
		/** the top of a group (a sharper corner) */
		first?: boolean;
		/** your pending take: a sending or failed note plays from memory */
		blob?: Blob | null;
	} = $props();

	const v = $derived(m.voice ?? null);
	const pending = $derived(m.id < 0);
	const key = $derived(`m:${m.id}`);
	const ms = $derived(v?.durationMs ?? 0);
	const dur = $derived(Math.max(1, Math.round(ms / 1000)));
	const kb = $derived(Math.max(1, Math.round((v?.bytes ?? 0) / 1000)));
	const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
	const who = $derived(m.mine ? 'you' : `@${m.handle}`);

	let latest = $state<PlayerSnap | null>(null);
	$effect(() => player.subscribe((s) => (latest = s)));
	const snap = $derived(latest ?? player.state);
	const here = $derived(snap.key === key);
	const phase = $derived(here ? snap.phase : 'idle');

	// a note's expiry seen on screen (§3.10 G): grey once expiresAt passes; one playing finishes from memory first
	let now = $state(Date.now());
	$effect(() => {
		const left = m.expiresAt - Date.now();
		if (pending || left <= 0) return;
		const t = setTimeout(() => (now = Date.now()), Math.min(left + 50, 2 ** 31 - 1));
		return () => clearTimeout(t);
	});
	const expiredNow = $derived(!pending && now >= m.expiresAt);
	const busy = $derived(here && (phase === 'playing' || phase === 'paused' || phase === 'loading'));
	const expired = $derived((gone === 'expired' || expiredNow) && !(busy && phase !== 'loading'));
	$effect(() => {
		if ((gone && gone !== 'expired') || ((gone === 'expired' || expiredNow) && phase === 'loading')) player.drop(m.id);
		else if (gone === 'expired' || expiredNow) player.forget(v?.id);
	});

	const canPlay = $derived(!!v && playable(v.format));
	const locked = $derived(!pending && !!v && (v.locked !== null || !v.id));
	const view = $derived<'gone' | 'expired' | 'locked' | 'cantplay' | 'full'>(
		gone && gone !== 'expired' ? 'gone' : expired ? 'expired' : locked && !blob ? 'locked' : !canPlay && !blob ? 'cantplay' : 'full'
	);
	$effect(() => {
		if (view === 'cantplay') countCantPlay();
	});
	const iphone = $derived(platform().startsWith('iphone'));

	// played state: theirs only, kept on this device by message id
	const playedMark = $derived((void snap.marks, !m.mine && !pending ? isPlayed(m.id) : true));
	const unplayed = $derived(!m.mine && !pending && !playedMark);

	function item(): PlayItem | null {
		if (!v || view !== 'full') return null;
		if (!blob && (!v.id || !canPlay)) return null;
		return { key, messageId: pending ? null : m.id, noteId: v.id, blob, format: v.format, durationMs: v.durationMs, bytes: v.bytes, expiresAt: m.expiresAt };
	}

	let root = $state<HTMLDivElement | null>(null);
	$effect(() => {
		if (!root) return;
		const k = key;
		return player.register(k, root, item);
	});

	function play() {
		const it = item();
		if (!it) {
			if (locked && v?.locked === 'off') onturnon?.();
			return;
		}
		player.toggle(it);
	}
	function seek(sec: number) {
		const it = item();
		if (it) player.seek(it, sec);
	}
	function retryLoad() {
		const it = item();
		if (it) player.toggle(it);
	}
	function keys(e: KeyboardEvent) {
		const t = e.target as HTMLElement;
		if (t.closest('input, textarea')) return;
		// on the focused waveform, Space and Enter play or pause (§10)
		if ((e.key === ' ' || e.key === 'Enter') && t.closest('[role="slider"]')) {
			e.preventDefault();
			play();
			return;
		}
		if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
			e.preventDefault();
			player.cycleRate();
		}
	}

	const loadedPct = $derived(Math.round((here ? snap.loaded : 0) * 100));
	const upPct = $derived(Math.round((upload?.progress ?? 0) * 100));
	const sending = $derived(pending && !!upload && !upload.failed);
	const failedUp = $derived(!!upload?.failed);
	const failedLoad = $derived(snap.failed.has(key));
	const slowHere = $derived(snap.slow && here);
	const waiting = $derived(snap.waiting === key);
	const t = $derived(here ? snap.t : 0);
	const has = $derived((void snap.loaded, void snap.phase, !!blob || (!!v?.id && player.has({ key, messageId: m.id, noteId: v.id, format: v.format, durationMs: ms, bytes: v.bytes }))));
	const rateText = $derived(snap.rate === 1 ? '1x' : snap.rate === 1.5 ? '1.5x' : '2x');
	const rateWords = $derived(snap.rate === 1 ? '1' : snap.rate === 1.5 ? '1.5' : '2');

	const lenText = $derived(
		here && (phase === 'playing' || phase === 'paused') ? `${clock(Math.min(t, dur))} / ${clock(dur)}` : has || m.mine ? clock(dur) : `${clock(dur)} · ${kb} KB`
	);
	const playLabel = $derived(
		phase === 'loading'
			? `Loading voice note, ${loadedPct} percent. Tap to cancel.`
			: phase === 'playing'
				? 'Pause'
				: `Play voice note, ${dur} seconds${has || m.mine ? '' : `, ${kb} kilobytes`}${m.mine ? '' : unplayed ? ', not played yet' : ', played'}`
	);
	const groupLabel = $derived(`${m.mine ? 'Your voice note' : `Voice note from @${m.handle}`}, ${dur} seconds, sent ${bubbleTime(m.at)}${m.body ? '' : ', no caption'}`);
	const lockText = $derived(
		v?.locked === 'new' ? 'New accounts can listen after their first day.' : v?.locked === 'verify' ? PLACE_TEXT['verify.voice'] : ''
	);
	const goneText = $derived(
		gone === 'unsent' ? '🎙️ Voice note deleted' : gone === 'hidden' ? '🎙️ Hidden after reports.' : gone === 'removed' ? '🎙️ Removed by a moderator.' : gone === 'reported' ? "You reported this. It's hidden for you." : ''
	);
	// the ring: download % (theirs or yours), or the upload of your own note
	const ring = $derived(phase === 'loading' ? loadedPct : sending ? upPct : -1);
	const C = 2 * Math.PI * 19;
</script>

{#if view === 'gone'}
	<div class="vbubble line" class:mine={m.mine} class:first data-vn-key={key} data-vn-view="gone" bind:this={root} role="group" aria-label={goneText}>
		<p class="one muted">{goneText}</p>
		<span class="at">{bubbleTime(m.at)}</span>
	</div>
{:else if view === 'expired'}
	<div class="vbubble line grey" class:mine={m.mine} class:first data-vn-key={key} data-vn-view="expired" bind:this={root} role="group" aria-label="Voice note expired, {dur} seconds">
		<p class="one">🎙️ Voice note expired · {clock(dur)}</p>
		{#if m.body}<p class="cap">{m.body}</p>{/if}
		<span class="at">{bubbleTime(m.at)}</span>
	</div>
{:else if view === 'locked'}
	<div class="vbubble line" class:mine={m.mine} class:first data-vn-key={key} data-vn-view="locked" bind:this={root} role="group" aria-label="Voice note from {who}, {dur} seconds{v?.locked === 'off' ? ', voice notes are off' : lockText ? `. ${lockText}` : ''}">
		<p class="one">
			<span>🎙️ Voice note from {who} · {clock(dur)}</span>
			{#if v?.locked === 'off' && onturnon && offer}<button type="button" class="turnon" onclick={() => onturnon?.()}>Turn on</button>{:else if lockText}<span class="muted"> · {lockText}</span>{/if}
		</p>
		{#if m.body}<p class="cap">{m.body}</p>{/if}
		<span class="at">{bubbleTime(m.at)}</span>
	</div>
{:else if view === 'cantplay'}
	<div class="vbubble line grey" class:mine={m.mine} class:first data-vn-key={key} data-vn-view="cantplay" bind:this={root} role="group" aria-label="Voice note from {who}, {dur} seconds. This phone can't play this voice note.">
		<p class="one">🎙️ This phone can't play this voice note.</p>
		{#if m.body}<p class="cap">{m.body}</p>{/if}
		{#if iphone}<p class="small-note muted">Updating iOS usually fixes this.</p>{/if}
		<span class="at">{bubbleTime(m.at)}</span>
	</div>
{:else}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<div
		class="vbubble full"
		class:mine={m.mine}
		class:first
		class:failed={failedUp}
		class:unplayed
		data-vn-key={key}
		data-vn-view="full"
		data-vn-phase={phase}
		bind:this={root}
		role="group"
		aria-label={groupLabel}
		onkeydown={keys}
	>
		<div class="r1">
			<button type="button" class="play" onclick={play} aria-label={playLabel} data-vn-play>
				{#if ring >= 0}
					<svg class="ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" class="track" /><circle cx="22" cy="22" r="19" class="arc" stroke-dasharray="{(C * ring) / 100} {C}" /></svg>
				{/if}
				{#if phase === 'playing'}
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
				{:else if phase === 'loading'}
					<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M6 6h12v12H6z" /></svg>
				{:else}
					<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13l10.5-6.5z" /></svg>
				{/if}
			</button>
			<Waveform peaks={v?.peaks ?? []} duration={ms / 1000} current={t} {unplayed} seekable={!here || snap.seekable} label="Position in voice note" onseek={seek} />
		</div>
		{#if m.body}<p class="cap">{m.body}</p>{/if}
		<div class="r2">
			{#if failedUp}
				<button type="button" class="retry" onclick={() => onretry?.()} data-vn-retry>Not sent · Retry</button>
			{:else if failedLoad}
				<span class="len bad">Couldn't load ·</span><button type="button" class="retry" onclick={retryLoad}>Retry</button>
			{:else if slowHere}
				<span class="len small">{PLACE_TEXT['slow.hear']}</span>
			{:else if waiting}
				<span class="len">Tap to play · {kb} KB</span>
			{:else}
				<span class="len" class:strong={unplayed}>{#if unplayed}<span class="dot" aria-hidden="true">●</span>{/if}{lenText}</span>
			{/if}
			<span class="grow"></span>
			<button type="button" class="spd" onclick={() => player.cycleRate()} aria-label="Playback speed, {rateWords} times. Change." data-vn-speed><span class="pill">{rateText}</span></button>
			<span class="at">
				{bubbleTime(m.at)}{#if m.mine}{#if sending}<span class="tick" aria-label="Sending voice note" title="Sending">🕓</span>{:else if failedUp}<span class="tick" aria-hidden="true">⚠️</span>{:else if !pending}<span class="tick ok" aria-label="sent" title="Sent">✓</span>{/if}{/if}
			</span>
		</div>
		{#if failedUp && upload?.failed}<p class="why" role="alert">{upload.failed}</p>{/if}
		{#if m.hidden}<p class="why muted">Hidden while a moderator checks it.</p>{/if}
		{#if unplayed}<span class="sr-only">not played yet</span>{/if}
	</div>
{/if}

<style>
	.vbubble { display: block; width: 100%; box-sizing: border-box; padding: 6px 9px 2px; border-radius: 10px; background: var(--bubble-theirs, #fff); color: var(--bubble-fg, var(--fg)); box-shadow: 0 1px 0.5px rgba(11, 20, 26, 0.13); font-size: 0.95rem; line-height: 1.35; overflow-wrap: anywhere; position: relative; }
	.vbubble.mine { background: var(--bubble-mine, #d9fdd3); }
	.vbubble.first:not(.mine) { border-top-left-radius: 2px; }
	.vbubble.first.mine { border-top-right-radius: 2px; }
	.vbubble.failed { background: color-mix(in srgb, var(--bad) 14%, var(--card)); outline: 1px solid color-mix(in srgb, var(--bad) 45%, transparent); }
	.vbubble.line { padding: 8px 10px 4px; }
	.vbubble.grey { color: var(--bubble-muted, #667781); }
	.one { margin: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; }
	.muted { color: var(--bubble-muted, #667781); }
	.cap { margin: 4px 0 0; white-space: pre-wrap; }
	.small-note { margin: 2px 0 0; font-size: 0.75rem; }
	.turnon { min-height: 44px; min-width: 44px; padding: 0 12px; border-radius: 22px; border: 1px solid color-mix(in srgb, #128c4b 45%, transparent); background: transparent; color: #0d7a40; font: inherit; font-weight: 700; cursor: pointer; }
	.r1 { display: flex; align-items: center; gap: 8px; min-height: 44px; }
	.play { position: relative; flex: none; width: 44px; height: 44px; border-radius: 50%; border: 0; background: transparent; color: var(--bubble-muted, #54656f); display: grid; place-items: center; cursor: pointer; padding: 0; }
	.unplayed .play { color: #128c4b; }
	.play:focus-visible, .spd:focus-visible, .retry:focus-visible, .turnon:focus-visible { outline: 3px solid #2f7de1; outline-offset: 1px; }
	.ring { position: absolute; inset: 0; width: 44px; height: 44px; transform: rotate(-90deg); }
	.ring circle { fill: none; stroke-width: 3; }
	.ring .track { stroke: color-mix(in srgb, currentColor 20%, transparent); }
	.ring .arc { stroke: #128c4b; stroke-linecap: round; }
	.r2 { display: flex; align-items: center; flex-wrap: wrap; gap: 0 4px; min-height: 44px; font-size: 12px; color: var(--bubble-muted, #667781); font-variant-numeric: tabular-nums; }
	.len { white-space: nowrap; }
	.len.small { white-space: normal; flex: 1 1 100%; font-size: 12px; }
	.len.strong { font-weight: 800; color: var(--bubble-fg, var(--fg)); }
	.len.bad { color: var(--bad); font-weight: 700; }
	.dot { color: #128c4b; margin-right: 4px; }
	.grow { flex: 1; }
	.spd { flex: none; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; display: grid; place-items: center; cursor: pointer; color: inherit; font: inherit; }
	.pill { display: grid; place-items: center; min-width: 36px; height: 24px; padding: 0 4px; border-radius: 12px; background: color-mix(in srgb, var(--bubble-muted, #667781) 18%, transparent); color: var(--bubble-fg, var(--fg)); font-size: 12px; font-weight: 800; }
	.at { display: inline-flex; gap: 3px; align-items: center; white-space: nowrap; font-size: 12px; color: var(--bubble-muted, #667781); }
	.vbubble.line .at { display: flex; justify-content: flex-end; margin-top: 2px; }
	.tick { font-size: 12px; }
	.tick.ok { color: var(--bubble-muted, #667781); font-weight: 800; } /* grey: no blue "seen" tick in place chats */
	.retry { min-height: 44px; min-width: 44px; padding: 0 6px; border: 0; background: none; color: var(--bad); font: inherit; font-size: 0.8rem; font-weight: 800; cursor: pointer; }
	.why { margin: 0 0 4px; font-size: 0.75rem; }
	.vbubble.failed .why { color: var(--bad); font-weight: 600; }
</style>
