<script lang="ts">
	import ShareSheet from '#lib/components/ShareSheet.svelte';
	import { bragCards, bragData, type BragCard } from '#lib/game/brags.ts';
	import { cardMe, type ShareSource } from '#lib/share/share.ts';
	import type { Currency, PlayerState } from '#lib/game/types.ts';

	let { player, fx }: { player: PlayerState; fx?: Partial<Record<Currency, number>> } = $props();

	const cards = $derived(bragCards(player));
	const earned = $derived(cards.filter((c) => c.got));
	const locked = $derived(cards.filter((c) => !c.got));
	let open = $state<ShareSource | null>(null);
	let note = $state('');

	const post = (c: BragCard) => {
		if (!c.got) {
			note = c.hint;
			return;
		}
		note = '';
		open = { type: 'brag', data: bragData(c), me: cardMe(player, fx) };
	};
</script>

<section class="card stack brags" style="gap: 8px" aria-labelledby="brag-h" data-brags>
	<div class="row between">
		<h3 id="brag-h">🎴 Cards to post</h3>
		<span class="tiny muted">{earned.length} of {cards.length}</span>
	</div>
	<p class="tiny muted">Small stamps from this life. Tap one you have earned and post the picture. The rest are still to do.</p>
	<div class="shelf">
		{#each earned as c (c.id)}
			<button type="button" class="stamp" data-brag={c.id} onclick={() => post(c)}>
				<span class="em" aria-hidden="true">{c.emoji}</span>
				<span class="nm">{c.title}</span>
				<span class="go">Post</span>
			</button>
		{/each}
	</div>
	{#if locked.length}
		<div class="row wrap-row" aria-label="Cards still to earn">
			{#each locked as c (c.id)}
				<button type="button" class="chip locked" data-brag={c.id} data-locked="1" onclick={() => post(c)}>{c.emoji} {c.title}</button>
			{/each}
		</div>
	{/if}
	<p class="tiny" aria-live="polite" style="min-height: 1.2em; margin: 0">{note}</p>
</section>

<ShareSheet source={open} onclose={() => (open = null)} />

<style>
	.shelf { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; }
	.stamp {
		flex: none;
		width: 108px;
		min-height: 124px;
		border: 1px solid var(--line, #d7deea);
		border-radius: 16px;
		background: var(--card, #fff);
		color: inherit;
		font: inherit;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 10px 8px;
		cursor: pointer;
	}
	.em { font-size: 1.8rem; line-height: 1; }
	.nm { font-size: 0.78rem; font-weight: 800; text-align: center; line-height: 1.2; }
	.go { font-size: 0.72rem; font-weight: 800; color: var(--accent, #137d4b); }
	.chip.locked { color: var(--muted); background: transparent; border-style: dashed; cursor: pointer; font: inherit; }
</style>
