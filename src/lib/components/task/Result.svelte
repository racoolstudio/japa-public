<script lang="ts">
	/**
	 * The result (WORK-SPEC §7.5): star shapes with "2 of 3 stars", the reaction, the reward in the family's word and from
	 * its giver ("Dash +₦30 · ₦100 this shift"), or the giver's thanks when the roll gave nothing; the cap line in the
	 * family's words. A task that went ("She has gone. No wahala.") shows only its line. Never "wrong", never a count.
	 */
	import type { TaskResult } from '#lib/game/tasks.ts';
	import { fmtMoney } from '#lib/game/money.ts';
	import { starShapes } from '#lib/client/tasks.svelte.ts';

	let {
		r,
		word,
		total = null,
		thanks = '',
		cap = '',
		reduced = false,
		moment = false
	}: {
		r: TaskResult;
		/** the family's word, capitalised: "Dash", "Spot bonus", "Profit" */
		word: string;
		/** this shift's rewards so far, once the state has this answer */
		total?: number | null;
		thanks?: string;
		cap?: string;
		reduced?: boolean;
		/** a moment (the convoy, Mum on the phone): not the job's own business, so no giver and no job word (gate, 14 Oct) */
		moment?: boolean;
	} = $props();
	const bare = (t: string) => t.replace(/["“”‘’']/g, '').trim().toLowerCase();
	/** the giver's thanks only after the job's own tasks, and never when the reaction already says it (review-play:
	 *  "The hall runs smoothly. Your manager nods." then "Your manager nods." again) */
	const showThanks = $derived(!moment && !!thanks && !bare(r.line ?? '').includes(bare(thanks)));
</script>

<div class="res" data-result data-stars={r.gone ? undefined : r.stars} data-gone={r.gone || undefined}>
	{#if r.gone}
		<p class="react gone">{r.line}</p>
	{:else}
		<p class="stars" class:pop={!reduced}><span class="shapes" aria-hidden="true">{starShapes(r.stars)}</span> <b>{r.stars} of 3 stars</b></p>
		{#if r.line}<p class="react">{r.line}</p>{/if}
		{#if r.tip > 0}
			<p class="money" data-tip={r.tip}>{moment ? 'A good day:' : word} +{fmtMoney(r.tip, r.cur)}{total !== null && total > r.tip ? ` · ${fmtMoney(total, r.cur)} this shift` : ''}</p>
		{:else if r.stars >= 2 && showThanks}
			<p class="thanks">{thanks}</p>
		{/if}
		{#if cap}<p class="cap">{cap}.</p>{/if}
	{/if}
</div>

<style>
	.res { display: grid; gap: 8px; padding: 4px 0; }
	.res p { margin: 0; }
	.stars { display: flex; align-items: center; gap: 10px; font-size: 1.05rem; }
	.shapes { font-size: 1.9rem; letter-spacing: 4px; line-height: 1; color: #b7791f; }
	.stars.pop .shapes { animation: pop 0.35s ease-out; }
	@keyframes pop { from { transform: scale(0.6); opacity: 0; } }
	.react { font-size: 1.0625rem; line-height: 1.4; font-style: italic; }
	.react.gone { font-style: normal; font-weight: 700; }
	.money { font-weight: 800; color: var(--good, #12804a); }
	.thanks { color: var(--muted, #5b6472); }
	.cap { font-size: 0.875rem; color: var(--muted, #5b6472); font-weight: 600; }
	@media (prefers-reduced-motion: reduce) { .stars.pop .shapes { animation: none; } }
</style>
