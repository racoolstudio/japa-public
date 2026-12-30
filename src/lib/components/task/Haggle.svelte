<script lang="ts">
	/**
	 * Haggle (WORK-SPEC §3.2 K11): her offer, your cost and the going rate are on the screen; pick one of four counters,
	 * then Sell. The grade comes from reading the prompt, never from luck: her limit only picks the reaction.
	 */
	import type { TaskView } from '#lib/game/tasks.ts';
	import { fmtMoney } from '#lib/game/money.ts';

	let { view, picks, setPicks, disabled = false }: { view: TaskView; picks: string[]; setPicks: (p: string[]) => void; disabled?: boolean } = $props();
	const cur = $derived(view.extra?.cur ?? 'NGN');
	const m = (x: number | undefined) => (typeof x === 'number' ? fmtMoney(x, cur) : '');
</script>

<p class="line" data-haggle-line>
	{#if view.extra?.offer !== undefined}<span>Offer <b>{m(view.extra.offer)}</b></span>{/if}
	{#if view.extra?.cost !== undefined}<span> · You paid <b>{m(view.extra.cost)}</b></span>{/if}
	{#if view.extra?.rate !== undefined}<span> · Next stall: <b>{m(view.extra.rate)}</b></span>{/if}
</p>
<div class="prices" role="group" aria-label="Your price">
	{#each view.options as o (o.id)}
		{@const on = picks[0] === o.id}
		<button type="button" class="topt price" class:on aria-pressed={on} data-opt={o.id} {disabled} onclick={() => setPicks(on ? [] : [o.id])}>
			<span class="ol">{o.label}</span>
			<span class="ck" aria-hidden="true">{on ? '✓' : ''}</span>
		</button>
	{/each}
</div>

<style>
	.line { margin: 0 0 8px; font-size: 0.9rem; line-height: 1.4; }
	.prices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
	.prices :global(.price) { justify-content: center; font-weight: 800; }
</style>
