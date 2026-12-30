<script lang="ts">
	/**
	 * Count the change (WORK-SPEC §3.2 K1): the note and coin buttons in a 3 × 3 grid, 56 px tall. Each tap gives one
	 * more; the running total is the panel's status line ("Given ₦500 of ₦550"); Undo takes the last one back.
	 */
	import type { TaskView } from '#lib/game/tasks.ts';

	let { view, picks, setPicks, disabled = false }: { view: TaskView; picks: string[]; setPicks: (p: string[]) => void; disabled?: boolean } = $props();
	const count = (id: string) => picks.filter((x) => x === id).length;
</script>

<div class="notes" role="group" aria-label="Notes and coins">
	{#each view.options as o (o.id)}
		{@const n = count(o.id)}
		<button type="button" class="topt note" class:on={n > 0} data-opt={o.id} disabled={disabled || picks.length >= 20} onclick={() => setPicks([...picks, o.id])}>
			{#if o.emoji}<span class="oe" aria-hidden="true">{o.emoji}</span>{/if}
			<span class="nl">{o.label}<span class="sr-only">{n ? `, ${n} given` : ''}</span></span>
			{#if n}<span class="cnt" aria-hidden="true">×{n}</span>{/if}
		</button>
	{/each}
</div>

<style>
	.notes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
	.notes :global(.note) { position: relative; justify-content: center; text-align: center; font-weight: 800; padding: 8px 4px; }
	.nl { white-space: nowrap; }
	.cnt { position: absolute; top: 3px; right: 6px; font-size: 0.75rem; font-weight: 800; color: var(--accent, #137d4b); }
</style>
