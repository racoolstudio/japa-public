<script lang="ts">
	/**
	 * Steps in order (WORK-SPEC §3.2 K4) and a route's stops (K7): tap the steps in the order you would do them; each gets
	 * its number. A tap on the last numbered step takes it back (so does Undo). Done once `extra.steps` are numbered.
	 */
	import type { TaskView } from '#lib/game/tasks.ts';

	let { view, picks, setPicks, disabled = false }: { view: TaskView; picks: string[]; setPicks: (p: string[]) => void; disabled?: boolean } = $props();
	const need = $derived(view.extra?.steps ?? view.options.length);

	function tap(id: string) {
		const k = picks.indexOf(id);
		if (k >= 0) {
			if (k === picks.length - 1) setPicks(picks.slice(0, -1));
			return;
		}
		if (picks.length < need) setPicks([...picks, id]);
	}
</script>

<div class="steps" role="group" aria-label={view.kind === 'route' ? 'Stops' : 'Steps'}>
	{#each view.options as o (o.id)}
		{@const k = picks.indexOf(o.id)}
		<button type="button" class="topt step" class:on={k >= 0} aria-pressed={k >= 0} data-opt={o.id} disabled={disabled || (k < 0 && picks.length >= need)} aria-disabled={k >= 0 && k !== picks.length - 1 ? 'true' : undefined} onclick={() => tap(o.id)}>
			<span class="num" aria-hidden="true">{k >= 0 ? k + 1 : ''}</span>
			{#if o.emoji}<span class="oe" aria-hidden="true">{o.emoji}</span>{/if}
			<span class="ol">{o.label}<span class="sr-only">{k >= 0 ? `, number ${k + 1}` : ''}</span></span>
		</button>
	{/each}
</div>

<style>
	.steps { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
	.num { flex: none; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; border: 2px solid var(--line, #cbd5e1); font: 800 0.85rem/1 var(--font-body, system-ui); }
	.step.on .num { background: var(--accent, #137d4b); border-color: var(--accent, #137d4b); color: #fff; }
	/* a numbered step that is not the last one stays put until the later ones are undone (it stays focusable and readable) */
	.step[aria-disabled='true'] { cursor: default; }
</style>
