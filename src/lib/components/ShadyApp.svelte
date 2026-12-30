<script lang="ts">
	/**
	 * The 🕶️ Shady phone app (gc C, 15 Oct): every street crime of this city, each with where, the pay band,
	 * the chance of being caught, the energy, and a Go that opens the place card (its Go takes you there).
	 * 18+ only, through the existing age question; a plain warning that crime leads to court and maybe jail. Reads
	 * police.ts (shadyRows), the same odds the spots show. Light card styling of its own: the phone's styles are scoped to it.
	 */
	import { goto } from '$app/navigation';
	import { askAge } from '#lib/components/deadEnds.ts';
	import { fmtMoney } from '#lib/game/money.ts';
	import { SHADY_WARNING, shadyGate, shadyRows, stationId, stationName } from '#lib/game/police.ts';
	import type { PlayerState } from '#lib/game/types.ts';

	let { player, onclose }: { player: PlayerState; onclose: () => void } = $props();

	const now = $derived(Date.now());
	const gate = $derived(shadyGate(player, now));
	const rows = $derived(gate === 'ok' ? shadyRows(player, now) : []);
	const station = $derived(stationId(player.city));
	const km = (n: number) => (n < 0.05 ? 'you are here' : `${n.toFixed(1)} km`);

	/** the place card of `id` (its Go and transport take you there): the phone's own open-a-place move */
	async function go(id: string) {
		onclose();
		const href = `/play?open=${encodeURIComponent(id)}`;
		await goto(href);
		window.dispatchEvent(new CustomEvent('japa:open', { detail: { place: id, tab: null } }));
	}
	function ask() {
		onclose();
		askAge();
	}
</script>

<div class="shady" data-shady data-gate={gate}>
	<p class="warn" data-shady-warning>⚠️ {SHADY_WARNING}</p>
	{#if gate === 'ask'}
		<div class="card" data-shady-age>
			<p class="small"><b>🎂 18+ only.</b> The Shady list is for grown-ups. One question, once, and it is yours.</p>
			<button type="button" class="btn primary" onclick={ask} data-shady-age-open>Answer the age question</button>
		</div>
	{:else if gate === 'minor'}
		<div class="card" data-shady-minor>
			<p class="small"><b>Not for under 18s.</b> There is nothing here for you. A shift pays, and nobody calls your mother.</p>
		</div>
	{:else}
		{#each rows as r (r.id)}
			<div class="row-card" data-shady-row={r.id}>
				<div class="top">
					<span class="av" aria-hidden="true">{r.emoji}</span>
					<div class="grow">
						<p class="name"><b>{r.name}</b> <span class="tag">🕶️ crime</span></p>
						<p class="tiny muted">{fmtMoney(r.min, player.currency)} to {fmtMoney(r.max, player.currency)} · −{r.energy}⚡</p>
					</div>
					<span class="chip bad" data-shady-risk>{r.risk} % caught</span>
				</div>
				{#each r.spots as s (s.id)}
					<div class="spot">
						<span class="where">📍 {s.name} <span class="tiny muted">· {km(s.km)}</span></span>
						<button type="button" class="btn sm" onclick={() => go(s.id)} data-shady-go={s.id} aria-label="Go to {s.name}">Go ›</button>
					</div>
				{/each}
				{#if r.more > 0}<p class="tiny muted more">+{r.more} more {r.more === 1 ? 'spot' : 'spots'} in the city</p>{/if}
			</div>
		{:else}
			<p class="tiny muted">Nothing shady is open near you right now. Try again when the shops open.</p>
		{/each}
	{/if}
	{#if station}
		<div class="row-card station" data-shady-station>
			<div class="top">
				<span class="av" aria-hidden="true">🚓</span>
				<div class="grow"><p class="name"><b>{stationName(player.city)}</b></p><p class="tiny muted">Check a case, pay bail, hand yourself in. Open day and night.</p></div>
			</div>
			<div class="spot"><span class="where tiny muted">If it goes wrong, this is where it ends.</span><button type="button" class="btn sm" onclick={() => go(station)} data-shady-station-go>Go ›</button></div>
		</div>
	{/if}
</div>

<style>
	.shady { display: flex; flex-direction: column; gap: 8px; }
	.warn { margin: 0; padding: 8px 12px; border-radius: 12px; background: #fff4e5; color: #7a3b00; font-size: 0.8125rem; line-height: 1.35; font-weight: 600; }
	.card { background: #fff; border-radius: 14px; padding: 12px; display: grid; gap: 8px; justify-items: start; color: #1d2433; }
	.card p { margin: 0; }
	.row-card { background: #fff; border-radius: 14px; padding: 10px 12px; display: grid; gap: 6px; color: #1d2433; }
	.row-card p { margin: 0; }
	.top { display: flex; align-items: center; gap: 10px; }
	.av { width: 38px; height: 38px; border-radius: 50%; background: #e8eef7; display: grid; place-items: center; font-size: 1.1rem; flex: none; }
	.grow { flex: 1; min-width: 0; }
	.name { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
	.tag { font-size: 0.75rem; font-weight: 700; color: #4b5563; background: #eef0f4; border-radius: 999px; padding: 1px 8px; }
	.spot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-top: 6px; border-top: 1px solid #eef0f4; }
	.where { min-width: 0; overflow-wrap: anywhere; font-size: 0.875rem; }
	.more { padding-left: 2px; }
	.station { background: #eef3fb; }
	.muted { color: #5b6477; }
</style>
