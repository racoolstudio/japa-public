<script lang="ts">
	/**
	 * Tiles (WORK-SPEC §3.2, §7.4): two columns of 56 px tiles below 390 px wide, three columns of 48 px from 390 px.
	 * - order: a tap adds one (×1), a second makes ×2, a third clears; repeats travel as repeated ids.
	 * - first: a tap selects one; from level 4 (pickTwo) the first two taps are 1st and 2nd, a tap on a picked one drops it.
	 * - spot: a tap selects one row; code lines (mono) sit in one column with line numbers. A row already tried on a second
	 *   look is greyed and disabled ("not this one" for readers).
	 */
	import type { TaskView } from '#lib/game/tasks.ts';

	let { view, picks, setPicks, disabled = false }: { view: TaskView; picks: string[]; setPicks: (p: string[]) => void; disabled?: boolean } = $props();
	const mode = $derived(view.kind === 'order' ? 'count' : view.kind === 'first' && view.extra?.pickTwo ? 'two' : 'one');
	const code = $derived(view.kind === 'spot' && view.options.some((o) => o.mono));
	/**
	 * one full-width column for anything longer than a menu item: a triage line ("A man with a cut finger, shouting"), a
	 * receipt or a code line must be read whole. Deviation from §7.4 (tiles for first and spot): at 390 px three columns cut
	 * those lines to "A small child cryin…" (U's screenshots, 13 Oct). Order tiles (short item names) keep the grid
	 */
	const rows = $derived(view.kind !== 'order' || view.options.some((o) => o.label.length > 22 || longest(o.label) > 14));
	/**
	 * (gate, 14 Oct) order tiles in the grid stack the emoji over the name, and the ×n mark sits in the corner, so the name
	 * gets the tile's whole width; three columns only while every word fits a third of a 390 px panel (9 letters), else two:
	 * "Breakfa / st", "Croissa / nt" and "Pepper / ed snail" were cut mid-word at 412 px (review-play)
	 */
	function longest(label: string): number {
		return Math.max(0, ...label.split(/[\s/-]+/).map((w) => w.length));
	}
	const narrow = $derived(!rows && view.options.some((o) => longest(o.label) > 9));
	const tried = $derived(view.extra?.tried ?? null);
	const count = (id: string) => picks.filter((x) => x === id).length;

	function tap(id: string) {
		if (mode === 'count') {
			const n = count(id);
			const rest = picks.filter((x) => x !== id);
			// one, then two, then none; 20 at most (the server's shape check)
			setPicks(n === 0 ? [...rest, id].slice(0, 20) : n === 1 ? [...rest, id, id].slice(0, 20) : rest);
		} else if (mode === 'two') {
			if (picks.includes(id)) setPicks(picks.filter((x) => x !== id));
			else if (picks.length < 2) setPicks([...picks, id]);
			else setPicks([picks[0], id]);
		} else setPicks(picks[0] === id ? [] : [id]);
	}
	const mark = (id: string) => {
		if (mode === 'count') {
			const n = count(id);
			return n ? `×${n}` : '';
		}
		if (mode === 'two') {
			const k = picks.indexOf(id);
			return k === 0 ? '1st' : k === 1 ? '2nd' : '';
		}
		return picks[0] === id ? '✓' : '';
	};
	const srMark = (id: string) => {
		if (mode === 'count') {
			const n = count(id);
			return n ? `, ${n} on the order` : '';
		}
		if (mode === 'two') {
			const k = picks.indexOf(id);
			return k === 0 ? ', first' : k === 1 ? ', second' : '';
		}
		return '';
	};
</script>

<div class="tiles" class:code class:rows class:narrow role="group" aria-label={view.kind === 'order' ? 'Items' : 'Choices'}>
	{#each view.options as o, n (o.id)}
		{@const on = mode === 'count' ? count(o.id) > 0 : picks.includes(o.id)}
		{@const no = tried === o.id}
		<button type="button" class="topt tile" class:on class:no aria-pressed={on} data-opt={o.id} disabled={disabled || no} onclick={() => tap(o.id)}>
			{#if code}<span class="ln" aria-hidden="true">{n + 1}</span>{/if}
			{#if o.emoji}<span class="oe" aria-hidden="true">{o.emoji}</span>{/if}
			<span class="ol" class:mono={o.mono}>{o.label}<span class="sr-only">{srMark(o.id)}{no ? ' (not this one)' : ''}</span></span>
			<span class="ck" aria-hidden="true">{mark(o.id)}</span>
		</button>
	{/each}
</div>

<style>
	.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
	.tiles.code, .tiles.rows { grid-template-columns: minmax(0, 1fr); }
	.ln { flex: none; min-width: 1.6em; text-align: right; font: 600 0.8rem/1 ui-monospace, SFMono-Regular, Menlo, monospace; color: var(--muted, #5b6472); }
	/* grid tiles: the emoji over the name, centred; the mark in the top right corner, out of the name's width */
	.tiles:not(.code):not(.rows) :global(.tile) { position: relative; flex-direction: column; justify-content: center; gap: 4px; padding: 8px 10px; text-align: center; }
	.tiles:not(.code):not(.rows) :global(.tile .ol) { flex: none; width: 100%; overflow-wrap: break-word; hyphens: auto; }
	.tiles:not(.code):not(.rows) :global(.tile .ck) { position: absolute; top: 4px; right: 6px; min-width: 0; font-size: 0.8125rem; }
	@container tpanel (min-width: 389px) {
		.tiles:not(.code):not(.rows):not(.narrow) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
		.tiles:not(.code):not(.rows) :global(.tile) { min-height: 48px; }
	}
	/* Safari before 16 has no container queries: the viewport stands in for the panel's width (it spans the screen) */
	@supports not (container-type: inline-size) {
		@media (min-width: 400px) {
			.tiles:not(.code):not(.rows):not(.narrow) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
			.tiles:not(.code):not(.rows) :global(.tile) { min-height: 48px; }
		}
	}
</style>
