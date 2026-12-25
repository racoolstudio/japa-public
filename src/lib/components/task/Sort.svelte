<script lang="ts">
	/**
	 * Put it in its place (WORK-SPEC §3.2 K10): tap an item, then its place; the item then reads "→ Tote A" and the next
	 * item without a place is picked for you. The places stay on top (sticky inside the panel's scroll), so a long list
	 * never hides them. Undo takes back the last one placed. Picks travel as item, place, item, place … (§6.5 shape check).
	 */
	import type { TaskView } from '#lib/game/tasks.ts';

	let { view, picks, setPicks, disabled = false }: { view: TaskView; picks: string[]; setPicks: (p: string[]) => void; disabled?: boolean } = $props();
	const places = $derived(view.extra?.places ?? []);
	/** item id → place id */
	const placed = $derived.by(() => {
		const m = new Map<string, string>();
		for (let k = 0; k + 1 < picks.length; k += 2) m.set(picks[k], picks[k + 1]);
		return m;
	});
	let chosen = $state<string | null>(null);
	/** the item a place tap files: the one you tapped, else the first without a place */
	const sel = $derived(chosen && !placed.has(chosen) ? chosen : (view.options.find((o) => !placed.has(o.id))?.id ?? null));
	const selLabel = $derived(view.options.find((o) => o.id === sel)?.label ?? '');
	const placeName = (id: string | undefined) => places.find((x) => x.id === id)?.label ?? '';
	const without = (id: string) => {
		const out: string[] = [];
		for (let k = 0; k + 1 < picks.length; k += 2) if (picks[k] !== id) out.push(picks[k], picks[k + 1]);
		return out;
	};

	function pickItem(id: string) {
		// tapping a placed item takes it out, to place it again
		if (placed.has(id)) setPicks(without(id));
		chosen = id;
	}
	function pickPlace(pid: string) {
		const it = sel;
		if (!it) return;
		setPicks([...without(it), it, pid]);
		chosen = null;
	}
</script>

<div class="sort">
	<div class="top">
		<p class="ask" aria-live="off">{sel ? `Where does “${selLabel}” go?` : 'All placed. Tap one to move it.'}</p>
		<div class="places" role="group" aria-label={sel ? `Places for ${selLabel}` : 'Places'}>
			{#each places as pl (pl.id)}
				<button type="button" class="topt place" data-place={pl.id} disabled={disabled || !sel} onclick={() => pickPlace(pl.id)}>
					<span class="ol">{pl.label}</span>
				</button>
			{/each}
		</div>
	</div>
	<div class="items" role="group" aria-label="Items">
		{#each view.options as o (o.id)}
			{@const at = placed.get(o.id)}
			<button type="button" class="topt item" class:on={sel === o.id} aria-pressed={sel === o.id} data-opt={o.id} {disabled} onclick={() => pickItem(o.id)}>
				{#if o.emoji}<span class="oe" aria-hidden="true">{o.emoji}</span>{/if}
				<span class="ol">{o.label}{#if at}<span class="to">{` → ${placeName(at)}`}</span>{/if}</span>
				<span class="ck" aria-hidden="true">{sel === o.id ? '●' : at ? '✓' : ''}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.sort { display: grid; gap: 8px; }
	.top { position: sticky; top: -12px; z-index: 1; margin: -12px -16px 0; padding: 12px 16px 8px; background: var(--card, #fff); display: grid; gap: 6px; border-bottom: 1px solid var(--line, #e3e8ef); }
	.items { display: grid; gap: 8px; }
	.places { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
	.places :global(.place) { justify-content: center; text-align: center; font-weight: 800; min-height: 48px; }
	.to { font-weight: 800; color: var(--accent, #137d4b); }
	.ask { margin: 0; font-size: 0.875rem; color: var(--fg, #1d2433); font-weight: 700; overflow-wrap: anywhere; }
</style>
