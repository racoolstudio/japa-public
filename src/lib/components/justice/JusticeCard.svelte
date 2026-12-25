<script lang="ts">
	/**
	 * The map's one-line card for a case (owner's court rule, 15 Oct): where you stand in the shared justice path, the time
	 * to the next step, and the way back to the full screen. Plain words. A warrant (a skipped court date) has its own card.
	 * Small and static, so /play's first load carries it; the screens themselves (Justice.svelte) load when a case exists.
	 */
	import { onMount } from 'svelte';
	import type { PlayerState } from '#lib/game/types.ts';
	import { justiceUi } from '#lib/client/justice.svelte.ts';
	import { lagosDate } from '#lib/game/money.ts';
	import { left } from './fmt.ts';
	import { stationId } from '#lib/game/police.ts';

	let { player, serverNow }: { player: PlayerState; serverNow: number } = $props();
	let clock = $state(Date.now());
	onMount(() => {
		const id = setInterval(() => (clock = Date.now()), 1000);
		return () => clearInterval(id);
	});
	$effect(() => {
		justiceUi.skew = serverNow - Date.now();
	});
	const now = $derived.by(() => {
		void clock;
		return justiceUi.now();
	});
	const c = $derived(player.justice ?? null);
	const line = $derived.by(() => {
		if (!c) return player.warrant ? { h: '🚨 Wanted', p: 'You skipped court. The passport is frozen and the next police contact is an arrest with no bail. Hand yourself in at the police station.' } : null;
		const t = (ms: number) => left(Math.max(0, ms));
		if (c.stage === 'cell') return { h: '🚓 Police cell', p: `${c.charge}. Out of the cell in ${t((player.detainedUntil ?? c.courtAt) - now)}. Court ${lagosDate(c.courtAt)}.${c.bail.offered && !c.bail.paid ? ' Bail is possible.' : c.bail.paid ? '' : ' No bail this time.'}` };
		if (c.stage === 'bail') return { h: '⚖️ On bail', p: `Court ${lagosDate(c.courtAt)}, in ${t(c.courtAt - now)}. Passport held. Do not miss it.` };
		if (c.stage === 'court') return { h: '⚖️ Court today', p: 'Go in and enter your plea. A no-show forfeits the bail and a warrant follows.' };
		if (c.stage === 'jail') return { h: '🔒 Jail', p: `${c.charge}. Out ${c.jailUntil ? lagosDate(c.jailUntil) : ''}, in ${t((c.jailUntil ?? now) - now)}.` };
		return null;
	});
</script>

{#if line}
	<div class="card danger jcard" data-justice-card data-stage={c?.stage ?? 'warrant'}>
		<h3>{line.h}</h3>
		<p class="small">{line.p}</p>
		{#if !c && player.warrant && stationId(player.city)}<button type="button" class="btn sm primary" onclick={() => window.dispatchEvent(new CustomEvent('japa:open', { detail: { place: stationId(player.city), tab: null } }))} data-go-station>Go to the police station</button>{/if}
		<button type="button" class="btn sm" onclick={() => (justiceUi.justiceOpen = true)} data-justice-open>{c ? (c.stage === 'court' ? 'Go to court' : c.stage === 'cell' && c.bail.offered && !c.bail.paid ? 'Bail and details' : 'Details') : 'Details'}</button>
	</div>
{/if}

<style>
	.jcard { display: grid; gap: 6px; justify-items: start; }
	.jcard h3 { margin: 0; }
	.jcard p { margin: 0; }
</style>
