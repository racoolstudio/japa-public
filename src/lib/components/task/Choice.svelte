<script lang="ts">
	/**
	 * One column of full-width answers, 56 px tall, up to two lines (WORK-SPEC §7.4): reply, crowd, fix, moments and a
	 * route by choice. A tap selects (aria-pressed, a 2 px outline and a check, not colour alone); the final button answers.
	 */
	import type { TaskView } from '#lib/game/tasks.ts';

	let { view, picks, setPicks, disabled = false }: { view: TaskView; picks: string[]; setPicks: (p: string[]) => void; disabled?: boolean } = $props();
	const tried = $derived(view.extra?.tried ?? null);
</script>

<div class="col" role="group" aria-label="Answers">
	{#each view.options as o (o.id)}
		{@const on = picks[0] === o.id}
		{@const no = tried === o.id}
		<button type="button" class="topt" class:on class:no aria-pressed={on} data-opt={o.id} disabled={disabled || no} onclick={() => setPicks(on ? [] : [o.id])}>
			{#if o.emoji}<span class="oe" aria-hidden="true">{o.emoji}</span>{/if}
			<span class="ol" class:mono={o.mono}>{o.label}{#if no}<span class="sr-only"> (not this one)</span>{/if}</span>
			<span class="ck" aria-hidden="true">{on ? '✓' : ''}</span>
		</button>
	{/each}
</div>

<style>
	.col { display: grid; gap: 8px; }
</style>
