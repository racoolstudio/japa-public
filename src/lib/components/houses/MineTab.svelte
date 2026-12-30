<script lang="ts">
	/**
	 * Houses app, Mine: the landlord dashboard (PROPERTY-SPEC §5.1). The portfolio header (value at today's quick-sale
	 * price, gain since you bought, last Saturday's rent roll, arrears owed to you, this week's index), the embassy part,
	 * then one card per house.
	 */
	import PropCard from './PropCard.svelte';
	import { fmtMoney, fromNaira } from '#lib/game/money.ts';
	import { CITY_NAME } from '#lib/game/room.ts';
	import type { HousesView } from '#lib/server/houses.server.ts';
	import { NG_CITIES, type PlayerState } from '#lib/game/types.ts';
	import type { CardMe } from '#lib/share/share.ts';
	import { pct } from './fmt.ts';

	let { p, h, now, ts, me, ongo }: { p: PlayerState; h: HousesView; now: number; ts: number; me: CardMe; ongo: (tab: 'buy' | 'rent') => void } = $props();
	const naira = (x: number) => fmtMoney(x, 'NGN');
	const abroad = $derived(p.currency !== 'NGN');
	const cities = $derived(NG_CITIES.filter((c) => h.props.some((x) => x.city === c)));
	const gainPct = $derived(h.portfolio.paid > 0 ? h.portfolio.gain / h.portfolio.paid : 0);
	const tenants = $derived(h.props.reduce((a, x) => a + x.units.filter((u) => u.tenant).length, 0));
	const waiting = $derived(h.props.reduce((a, x) => a + x.applicants.length, 0));
	type PV = HousesView['props'][number];
	/** the one thing a house wants from you next, for the portfolio table (a landlord with four houses scans, then scrolls) */
	const nextFor = (x: PV): string => {
		if (x.owedTenants > 0) return `You owe old tenants ${naira(x.owedTenants)}`;
		const owed = x.units.reduce((a, u) => a + (u.tenant?.arrears ?? 0), 0);
		if (owed > 0) return `Tenants owe ${naira(owed)}`;
		if (x.applicants.length) return `${x.applicants.length} applicant${x.applicants.length === 1 ? '' : 's'} waiting`;
		if (x.dues > 0) return `Dues ${naira(x.dues)} owed`;
		if (x.title === 'receipt' && x.titleReadyAt === null) return 'Perfect the title';
		if (x.condition < 50) return 'Needs a repair';
		if (x.use === 'vacant' && !x.listing) return 'Empty: let it or move in';
		if (x.listing) return 'Listed: waiting';
		return 'Nothing today';
	};
	const USE_SHORT: Record<string, string> = { self: 'You live here', vacant: 'Empty', let: 'Let', family: 'Uncle Dayo', mummy: 'Mummy' };
</script>

<div class="stack">
	{#if !h.props.length}
		<section class="card stack empty" style="gap: 8px" data-empty>
			<h3>🔑 No houses yet</h3>
			<p class="small muted">Every landlord started as a tenant. Buy one of this week's listings, or buy the place you rent from your own landlord at "family price".</p>
			<div class="row wrap-row" style="gap: 8px">
				<button type="button" class="btn sm primary" onclick={() => ongo('buy')}>See this week's listings</button>
				{#if h.family}<button type="button" class="btn sm" onclick={() => ongo('rent')}>Buy the place you rent</button>{/if}
			</div>
		</section>
	{:else}
		<section class="card stack portfolio" style="gap: 10px" data-portfolio>
			<div class="row between" style="align-items: flex-start; gap: 8px">
				<div>
					<p class="tiny muted">Your houses, at today's quick-sale price</p>
					<p class="big money">{naira(h.portfolio.value)}</p>
					{#if abroad}<p class="tiny muted">≈ {fmtMoney(fromNaira(h.portfolio.value, p.currency, now), p.currency)} at today's rate</p>{/if}
				</div>
				<span class="chip {h.portfolio.gain >= 0 ? 'good' : 'bad'}" title={h.portfolio.gain < 0 ? 'The 7 % buy fees and the 5 % a quick sale loses. The index has to climb that back.' : undefined}>{pct(gainPct, 1)} since you bought{h.portfolio.gain < 0 ? ' (fees)' : ''}</span>
			</div>
			<div class="kpis">
				<div><span class="tiny muted">Houses</span><b>{h.caps.owned}<span class="tiny muted"> / {h.caps.homes}</span></b></div>
				<div><span class="tiny muted">Tenants</span><b>{tenants}</b></div>
				<div><span class="tiny muted">Net rent, latest week</span><b class={h.portfolio.rentRoll >= 0 ? 'good' : 'bad'}>{h.portfolio.rentRoll >= 0 ? '+' : '−'}{naira(Math.abs(h.portfolio.rentRoll))}</b></div>
				<div><span class="tiny muted">Owed to you</span><b class={h.portfolio.arrearsOwed > 0 ? 'bad' : ''}>{naira(h.portfolio.arrearsOwed)}</b></div>
			</div>
			<div class="row wrap-row" style="gap: 6px">
				{#each cities as c (c)}<span class="chip {h.news[c].weekChange >= 0 ? 'good' : 'bad'}">{CITY_NAME[c]} {pct(h.news[c].weekChange, 1)} this week</span>{/each}
				{#if h.visa}<span class="chip good">🛂 {h.visa.label} +{h.visa.delta} at the embassy</span>{/if}
				{#if waiting}<span class="chip warn">{waiting} applicant{waiting === 1 ? '' : 's'} waiting</span>{/if}
			</div>
			{#if abroad}<p class="tiny muted">Up in naira, down in pounds. Diaspora investing. People buy for Mummy, for the visa, for the pin on the map.</p>{/if}
		</section>
		{#if h.props.length > 1}
			<section class="card ptab-wrap" data-portfolio-table>
				<table class="ptab">
					<thead><tr><th>House</th><th>Use</th><th>Tenants</th><th>Next</th></tr></thead>
					<tbody>
						{#each h.props as x (x.id)}
							<tr>
								<td><a href="#prop-{x.id}">{x.name}</a></td>
								<td>{USE_SHORT[x.use] ?? x.use}{x.listing ? ' · TO LET' : ''}</td>
								<td>{x.units.filter((u) => u.tenant).length}/{x.units.length}</td>
								<td class={/owe|owed|repair|Perfect/.test(nextFor(x)) ? 'bad' : ''}>{nextFor(x)}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</section>
		{/if}
		<div class="grid">
			{#each h.props as x (x.id)}<PropCard {x} {p} {now} {ts} {me} />{/each}
		</div>
	{/if}
</div>

<style>
	.big { font: 700 1.6rem var(--font-display); margin: 0; }
	.kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
	.kpis div { background: var(--bg-2); border-radius: 12px; padding: 8px; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
	.kpis b { font: 700 0.95rem var(--font-display); overflow-wrap: anywhere; }
	.chip.warn { background: #fef3c7; color: #92400e; }
	.grid { display: grid; gap: 12px; align-items: start; }
	.grid > :global(*) { min-width: 0; }
	@media (min-width: 1000px) { .grid { grid-template-columns: 1fr 1fr; } }
	@media (max-width: 400px) { .kpis { grid-template-columns: 1fr 1fr; } }
	.ptab-wrap { padding: 8px 10px; overflow-x: auto; }
	.ptab { width: 100%; border-collapse: collapse; font-size: 0.8rem; }
	.ptab th { text-align: left; font-weight: 600; color: var(--muted); font-size: 0.7rem; padding: 4px 6px; border-bottom: 1px solid var(--line); }
	.ptab td { padding: 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
	.ptab tr:last-child td { border-bottom: 0; }
	.ptab a { color: var(--fg); font-weight: 600; text-decoration: none; }
	.ptab .bad { color: var(--bad); font-weight: 600; }
</style>
