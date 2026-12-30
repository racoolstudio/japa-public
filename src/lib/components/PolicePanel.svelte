<script lang="ts">
	/**
	 * The police desk in the place list (gc C): a card at a police station with the five things the desk does. Reads
	 * police.ts (policeOptions), the same options the interior spot shows. `g` is the page's go-and-do params helper, so a
	 * tap from the street runs the trip first like every other action; `shut` greys it when the lot is closed (it never is).
	 */
	import ActForm from '#lib/components/ActForm.svelte';
	import { justiceUi } from '#lib/client/justice.svelte.ts';
	import { policeOptions } from '#lib/game/police.ts';
	import type { PlayerState } from '#lib/game/types.ts';

	let { player, now, g, shut = false }: { player: PlayerState; now: number; g: (type: string, params?: Record<string, string | number>) => Record<string, string | number>; shut?: boolean } = $props();
	const opts = $derived(policeOptions(player, Math.max(now, Date.now())));
	const hasCase = $derived(!!player.justice || !!player.warrant);
</script>

<div id="widget-police"></div>
<div class="card stack" style="gap: 8px; margin-bottom: 12px; background: var(--bg-2)" data-police-desk>
	<div class="row between"><h3>🚓 Police desk</h3><span class="chip">open day and night</span></div>
	<p class="tiny muted">The front desk, a few benches and a notice board with somebody else's problems. Nothing here is a favour, and nothing here is secret.</p>
	<div class="list">
		{#each opts as o (o.key)}
			<div class="item" data-police-op={o.key}>
				<div class="grow">
					<p><b>{o.label}</b></p>
					<p class="tiny muted">{o.sub}</p>
					{#if o.disabled}<p class="tiny muted" data-police-why>{o.disabled}</p>{/if}
				</div>
				{#if o.key === 'case'}
					<button type="button" class="btn sm" disabled={!hasCase} title={hasCase ? '' : 'No case open'} onclick={() => (justiceUi.justiceOpen = true)} data-police-case>{hasCase ? o.cta : 'No case'}</button>
				{:else if o.act}
					<ActForm type={o.act.type} params={o.act.type === 'payBail' ? {} : g(o.act.type, o.act.params)} cls="btn sm" label={o.cta} confirmText={o.confirm ?? ''} disabled={shut || !!o.disabled} title={o.disabled} />
				{/if}
			</div>
		{/each}
	</div>
</div>
