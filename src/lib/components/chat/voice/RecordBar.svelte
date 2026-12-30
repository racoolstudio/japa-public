<script lang="ts">
	/**
	 * The recording bar (PLACE-CHAT-SPEC §4.2.2, §4.2.3, §10). Two shapes:
	 * - **hold** (and "Starting mic…" before the stream arrives): `● 0:07`, "‹ Slide to cancel" that follows the finger.
	 *   The 🎙️ under the finger and the lock tab are PlaceComposer's (the button must stay the same element while the
	 *   finger is down, or the browser loses the press).
	 * - **locked** (hands-free): `● 0:12` and the live level, then 🗑 (44), Stop (44) and ➤ (56).
	 * The live level is decoration only: with the page's AudioContext suspended it is a steady red dot; with reduced
	 * motion one bar whose height changes with no easing, and the dot does not pulse.
	 */
	let {
		mode,
		ms,
		level = 0,
		levels = [],
		running = false,
		slideX = 0,
		cancelAt = 120,
		reduced = false,
		stopLabel = 'Stop',
		ondelete,
		onstop,
		onsend
	}: {
		mode: 'starting' | 'hold' | 'locked';
		ms: number;
		/** 0..1 now */
		level?: number;
		/** recent levels 0..1, newest last (hands-free) */
		levels?: readonly number[];
		/** the page's AudioContext runs (else the level is a steady dot) */
		running?: boolean;
		/** how far the finger slid left (px, ≤ 0) */
		slideX?: number;
		cancelAt?: number;
		reduced?: boolean;
		stopLabel?: string;
		ondelete?: () => void;
		onstop?: () => void;
		onsend?: () => void;
	} = $props();

	const s = $derived(Math.floor(ms / 1000));
	const clock = $derived(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
	const warn = $derived(ms >= 50_000);
	const fade = $derived(Math.max(0, 1 - Math.abs(slideX) / Math.max(1, cancelAt)));
	const bars = $derived(levels.slice(-28));
</script>

{#if mode === 'locked'}
	<div class="rbar locked" data-record-bar="locked">
		<div class="top">
			<span class="time" class:warn><span class="dot" class:still={reduced} aria-hidden="true">●</span>{clock}</span>
			<span class="level" aria-hidden="true">
				{#if !running}
					<span class="steady">●</span>
				{:else if reduced}
					<span class="one" style:height="{Math.round(6 + level * 30)}px"></span>
				{:else}
					{#each bars as b, i (i)}<span class="b" style:height="{Math.round(3 + b * 30)}px"></span>{/each}
				{/if}
			</span>
		</div>
		<div class="acts">
			<button type="button" class="ic" onclick={() => ondelete?.()} aria-label="Delete recording" data-vn-delete>
				<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7z" /></svg>
			</button>
			<button type="button" class="ic" onclick={() => onstop?.()} aria-label={stopLabel === 'Stop' ? 'Stop and check' : 'Pause and check'} data-vn-stop>
				{#if stopLabel === 'Stop'}
					<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>
				{:else}
					<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
				{/if}
			</button>
			<button type="button" class="send" onclick={() => onsend?.()} aria-label="Send voice note" data-vn-send>
				<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M3.4 20.4 21 12 3.4 3.6l-.01 6.53L15 12 3.39 13.87z" /></svg>
			</button>
		</div>
	</div>
{:else}
	<div class="rbar hold" data-record-bar={mode}>
		{#if mode === 'starting'}
			<span class="time muted">Starting mic…</span>
		{:else}
			<span class="time" class:warn><span class="dot" class:still={reduced} aria-hidden="true">●</span>{clock}</span>
			<span class="slide" style:transform="translateX({Math.min(0, slideX)}px)" style:opacity={fade}>‹ Slide to cancel</span>
		{/if}
	</div>
{/if}

<style>
	.rbar { min-width: 0; color: var(--fg); }
	.hold { flex: 1; min-height: 44px; display: flex; align-items: center; gap: 10px; padding: 0 8px 0 12px; border-radius: 22px; background: var(--card); overflow: hidden; }
	.time { font-variant-numeric: tabular-nums; font-weight: 700; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; flex: none; }
	.time.warn { color: #b45309; }
	.muted { color: var(--muted); font-weight: 600; }
	.dot { color: var(--bad); animation: pulse 1s ease-in-out infinite; }
	.dot.still { animation: none; }
	.slide { flex: 1; text-align: center; color: var(--muted); font-size: 0.9rem; white-space: nowrap; overflow: hidden; text-overflow: clip; }
	.locked { flex: 1; display: grid; gap: 6px; padding: 6px 4px 2px; }
	.top { display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 0 8px; border-radius: 18px; background: var(--card); }
	.level { flex: 1; min-width: 0; height: 36px; display: flex; align-items: center; gap: 2px; overflow: hidden; }
	.level .b { width: 3px; border-radius: 2px; background: var(--bad); flex: none; transition: height 0.08s linear; }
	.level .one { width: 6px; border-radius: 3px; background: var(--bad); }
	.level .steady { color: var(--bad); }
	.acts { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.ic { width: 44px; height: 44px; border-radius: 50%; border: 0; background: var(--card); color: var(--fg); display: grid; place-items: center; cursor: pointer; }
	.send { width: 56px; height: 56px; border-radius: 50%; border: 0; background: #128c4b; color: #fff; display: grid; place-items: center; cursor: pointer; }
	.ic:focus-visible, .send:focus-visible { outline: 3px solid #2f7de1; outline-offset: 2px; }
	@keyframes pulse { 50% { opacity: 0.35; } }
	@media (prefers-reduced-motion: reduce) {
		.dot { animation: none; }
		.level .b { transition: none; }
	}
</style>
