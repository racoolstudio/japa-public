<script lang="ts">
	/**
	 * The transport row of the place card (SIM-SPEC §1.7): one card per mode from location.ts quoteTrips, each with
	 * its fare (or "free"), its energy and, when it cannot run, why. Scrolls sideways on a narrow phone.
	 */
	import type { Mode, TripQuote } from '#lib/sim/contract.ts';
	import { fmtMoney } from '#lib/game/money.ts';

	let { quotes, picked, onpick }: { quotes: TripQuote[]; picked: Mode | null; onpick: (m: Mode) => void } = $props();

	let row = $state<HTMLElement | null>(null);
	// the picked card stays in view (a long row on a 360 px phone)
	$effect(() => {
		const m = picked;
		const el = row?.querySelector<HTMLElement>(`[data-mode="${m}"]`);
		if (!el || !row) return;
		const r = row.getBoundingClientRect(), b = el.getBoundingClientRect();
		if (b.left < r.left || b.right > r.right) row.scrollLeft += b.left < r.left ? b.left - r.left - 8 : b.right - r.right + 8;
	});
	function key(e: KeyboardEvent) {
		if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
		const ok = quotes.filter((q) => q.ok);
		const i = ok.findIndex((q) => q.mode === picked);
		const next = ok[(i + (e.key === 'ArrowRight' ? 1 : ok.length - 1)) % ok.length];
		if (!next) return;
		e.preventDefault();
		onpick(next.mode);
		row?.querySelector<HTMLElement>(`[data-mode="${next.mode}"]`)?.focus();
	}
</script>

<div class="modes" role="radiogroup" aria-label="How you get there" bind:this={row} onkeydown={key} tabindex="-1">
	{#each quotes as q (q.mode)}
		{@const on = picked === q.mode}
		<button
			type="button"
			role="radio"
			class="mode"
			class:on
			class:off={!q.ok}
			class:best={q.best}
			data-mode={q.mode}
			aria-checked={on}
			aria-disabled={!q.ok}
			tabindex={on || (!picked && q.best) ? 0 : -1}
			title={q.why ?? `${q.label}: about ${q.minutes} min`}
			onclick={() => q.ok && onpick(q.mode)}
		>
			<span class="em" aria-hidden="true">{q.emoji}</span>
			<span class="lbl">{q.label}</span>
			<span class="fare">{q.pass ? 'pass' : q.fare ? fmtMoney(q.fare, q.cur) : 'free'}</span>
			{#if q.ok}
				<span class="sub">{q.energy ? `−${q.energy}⚡` : `${q.minutes} min`}</span>
			{:else}
				<span class="sub why">{q.why}</span>
			{/if}
		</button>
	{/each}
</div>

<style>
	.modes {
		display: flex;
		gap: 8px;
		max-width: 100%;
		min-width: 0;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x proximity;
		scrollbar-width: none;
		padding: 2px 2px 6px;
		margin: 0 -2px;
		outline: none;
	}
	.modes::-webkit-scrollbar {
		display: none;
	}
	.mode {
		flex: 0 0 auto;
		scroll-snap-align: start;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		gap: 1px;
		min-width: 84px;
		max-width: 132px;
		min-height: 72px;
		padding: 8px 10px;
		border-radius: 14px;
		border: 1.5px solid var(--line);
		background: var(--card, #fff);
		color: var(--fg);
		font: inherit;
		text-align: left;
		cursor: pointer;
		line-height: 1.2;
	}
	.mode .em {
		font-size: 1.25rem;
		line-height: 1;
	}
	.mode .lbl {
		font-weight: 700;
		font-size: 0.82rem;
		white-space: nowrap;
		max-width: 112px;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.mode .fare {
		font-variant-numeric: tabular-nums;
		font-weight: 600;
		font-size: 0.8rem;
	}
	.mode .sub {
		font-size: 0.72rem;
		color: var(--muted);
	}
	.mode .why {
		white-space: normal;
		max-width: 112px;
	}
	.mode.on {
		border-color: var(--accent);
		background: color-mix(in srgb, var(--accent) 12%, var(--card, #fff));
		box-shadow: 0 0 0 1px var(--accent);
	}
	.mode.off {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.mode:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
