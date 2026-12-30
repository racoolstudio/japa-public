<script lang="ts">
	/**
	 * The task chip (docs/WORK-SPEC.md §7.3): "🧾 A customer wants cash · Serve ›" and a separate ✕ (Not now). It fades in
	 * and rises 12 px over 200 ms, then holds still: no pulse, no sound, no vibration, no count, no "still waiting". It
	 * stays until 45 s before the end of the shift (the controller takes it away). Reduced motion: it simply appears and goes.
	 */
	import { fade, fly } from 'svelte/transition';

	let {
		line,
		emoji = '',
		busy = false,
		reduced = false,
		onopen,
		onpass,
		onheight
	}: {
		/** the family's line and verb: "A customer wants cash · Serve ›" */
		line: string;
		emoji?: string;
		/** the open call is on its way: a small spinner */
		busy?: boolean;
		reduced?: boolean;
		onopen: () => void;
		onpass: () => void;
		onheight?: (px: number) => void;
	} = $props();
	let el = $state<HTMLElement | null>(null);
	$effect(() => {
		const node = el;
		if (!node || !onheight) return;
		const ro = new ResizeObserver(() => onheight?.(Math.round(node.getBoundingClientRect().height)));
		ro.observe(node);
		return () => {
			ro.disconnect();
			onheight?.(0);
		};
	});
</script>

<div class="tchip" bind:this={el} data-task-chip in:fly|global={{ y: 12, duration: reduced ? 0 : 200 }} out:fade|global={{ duration: reduced ? 0 : 300 }}>
	<button type="button" class="go" onclick={onopen} disabled={busy} aria-busy={busy} data-chip-open>
		{#if emoji}<span class="em" aria-hidden="true">{emoji}</span>{/if}
		<span class="tx"><span class="sr-only">Optional task: </span>{line}</span>
		{#if busy}<span class="spin" aria-hidden="true"></span>{/if}
	</button>
	<button type="button" class="x" onclick={onpass} aria-label="Not now" data-chip-pass>✕</button>
</div>

<style>
	.tchip {
		position: absolute;
		left: 16px;
		bottom: var(--work-chip-bottom, calc(25% + 62px));
		z-index: 5;
		display: flex;
		align-items: center;
		gap: 8px;
		max-width: calc(100% - 32px - var(--work-side, 0px));
	}
	.go {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 56px;
		max-width: min(340px, calc(100vw - 32px - 52px - var(--work-side, 0px)));
		padding: 6px 16px 6px 12px;
		border: 1.5px solid rgba(255, 255, 255, 0.9);
		border-radius: 16px;
		background: var(--card, #fff);
		color: var(--fg, #1d2433);
		font: 700 0.95rem/1.2 var(--font-body, system-ui);
		text-align: left;
		cursor: pointer;
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
	}
	.go:disabled { cursor: progress; }
	.em { flex: none; font-size: 1.35rem; line-height: 1; }
	.tx { min-width: 0; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.x {
		flex: none;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 0;
		background: rgba(15, 23, 42, 0.82);
		color: #fff;
		font-size: 1rem;
		cursor: pointer;
		box-shadow: 0 3px 10px rgba(0, 0, 0, 0.3);
	}
	.go:focus-visible, .x:focus-visible { outline: 3px solid #22c55e; outline-offset: 2px; }
	.spin { flex: none; width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--line, #cbd5e1); border-top-color: var(--accent, #137d4b); animation: spin 0.8s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
	@media (max-width: 379px) { .go { max-width: min(300px, calc(100vw - 32px - 52px)); } }
	@media (min-width: 900px) { .tchip { left: auto; right: calc(12px + var(--work-side, 0px)); bottom: var(--work-chip-bottom-wide, 66px); } }
	@media (prefers-reduced-motion: reduce) { .spin { animation-duration: 2.4s; } }
</style>
