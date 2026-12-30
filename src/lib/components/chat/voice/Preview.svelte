<script lang="ts">
	/**
	 * The preview (PLACE-CHAT-SPEC §4.2.4): after Stop, the 60 s limit, the size limit or an interruption. A caption (the
	 * text version for people who cannot listen, 120 characters, the same rules as text on the server), ▶ to check the
	 * take from a `blob:` URL, the waveform (tap to seek), 🗑, "Record more" only when the device checks allow it, ➤.
	 */
	import { PLACE_CHAT, type VoiceFormat } from '#lib/sim/placeChat.ts';
	import Waveform from './Waveform.svelte';
	import { pauseAll, type PlayItem, type PlayerSnap, type VoicePlayer } from '#lib/client/voice/player.ts';

	let {
		blob,
		format,
		durationMs,
		peaks,
		message = '',
		caption = $bindable(''),
		player,
		more = false,
		onsend,
		ondelete,
		onmore
	}: {
		blob: Blob;
		format: VoiceFormat;
		durationMs: number;
		peaks: readonly number[];
		/** why the preview opened ("60 seconds is the limit.", "Recording stopped when you left Japa. …") */
		message?: string;
		caption?: string;
		/** the composer's own player: one element, the take plays from memory */
		player: VoicePlayer;
		/** offer "Record more" (RECORD_MORE) */
		more?: boolean;
		onsend: () => void;
		ondelete: () => void;
		onmore?: () => void;
	} = $props();

	let latest = $state<PlayerSnap | null>(null);
	$effect(() => player.subscribe((s) => (latest = s)));
	const snap = $derived(latest ?? player.state);
	const item = $derived<PlayItem>({ key: 'x:preview', messageId: null, noteId: null, blob, format, durationMs, bytes: blob.size });
	const here = $derived(snap.key === 'x:preview');
	const playing = $derived(here && snap.phase === 'playing');
	const s = $derived(Math.max(1, Math.round(durationMs / 1000)));
	const clock = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`;
	const shown = $derived(here && (snap.phase === 'playing' || snap.phase === 'paused') ? `${clock(Math.min(snap.t, s))} / ${clock(s)}` : clock(s));

	function toggle() {
		if (!playing) pauseAll();
		player.toggle(item);
	}
	// the take leaves memory with the preview
	$effect(() => () => player.stop());
</script>

<div class="preview" data-vn-preview>
	{#if message}<p class="why" role="status">{message}</p>{/if}
	<input class="cap" type="text" bind:value={caption} maxlength={PLACE_CHAT.captionMax} placeholder="Add a caption (optional)" aria-label="Caption for your voice note (optional)" autocomplete="off" enterkeyhint="send" onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); onsend(); } }} data-vn-caption />
	<div class="r1">
		<button type="button" class="play" onclick={toggle} aria-label={playing ? 'Pause' : `Play your voice note, ${s} seconds`} data-vn-preview-play>
			{#if playing}
				<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
			{:else}
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13l10.5-6.5z" /></svg>
			{/if}
		</button>
		<Waveform {peaks} duration={durationMs / 1000} current={here ? snap.t : 0} seekable={!here || snap.seekable} label="Position in your voice note" onseek={(sec) => { pauseAll(); player.seek(item, sec); }} />
		<span class="len">{shown}</span>
	</div>
	<div class="acts">
		<button type="button" class="ic" onclick={ondelete} aria-label="Delete recording" data-vn-delete>
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7z" /></svg>
		</button>
		{#if more && onmore}
			<button type="button" class="btn sm more" onclick={onmore} data-vn-more><span class="red" aria-hidden="true">●</span> Record more</button>
		{/if}
		<button type="button" class="send" onclick={onsend} aria-label="Send voice note" data-vn-send>
			<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M3.4 20.4 21 12 3.4 3.6l-.01 6.53L15 12 3.39 13.87z" /></svg>
		</button>
	</div>
</div>

<style>
	.preview { flex: 1; min-width: 0; display: grid; gap: 6px; padding: 2px 4px; }
	.why { margin: 0; font-size: 0.85rem; font-weight: 600; color: var(--fg); }
	.cap { width: 100%; min-height: 44px; border-radius: 22px; padding: 0 16px; font-size: 1rem; background: var(--card); border: 1px solid var(--line); color: var(--fg); }
	.r1 { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 6px 0 0; border-radius: 22px; background: var(--card); }
	.play { flex: none; width: 44px; height: 44px; border-radius: 50%; border: 0; background: transparent; color: #128c4b; display: grid; place-items: center; cursor: pointer; }
	.len { flex: none; font-size: 0.8rem; color: var(--muted); font-variant-numeric: tabular-nums; min-width: 34px; text-align: right; }
	.acts { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.ic { width: 44px; height: 44px; border-radius: 50%; border: 0; background: var(--card); color: var(--fg); display: grid; place-items: center; cursor: pointer; }
	.more { min-height: 44px; }
	.red { color: var(--bad); }
	.send { width: 56px; height: 56px; border-radius: 50%; border: 0; background: #128c4b; color: #fff; display: grid; place-items: center; cursor: pointer; }
	.play:focus-visible, .ic:focus-visible, .send:focus-visible { outline: 3px solid #2f7de1; outline-offset: 2px; }
</style>
