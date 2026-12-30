<script lang="ts">
	/**
	 * Houses app, Buy (PROPERTY-SPEC §5.1): this week's five listings per Nigerian city (the same for everybody, like the
	 * football fixtures), each with its quirk, condition, title, the car it costs as much as, and the full breakdown
	 * (agency, lawyer, and the "accent" premium when you are not there). The news strip shows the index in naira with the
	 * same house in pounds over it. Then the fork: Japa or Landlord? Prices arrive from the server; the browser never
	 * computes the index.
	 */
	import { untrack } from 'svelte';
	import ActForm from '#lib/components/ActForm.svelte';
	import Spark from './Spark.svelte';
	import HouseFacade from './HouseFacade.svelte';
	import ForkCard from './ForkCard.svelte';
	import { PROP_TITLES, PROPERTIES } from '#lib/game/config.ts';
	import { billsThisWeek, satLabel, weekStartOf } from '#lib/game/houses.ts';
	import { fmtMoney, fxRate } from '#lib/game/money.ts';
	import { CITY_NAME } from '#lib/game/room.ts';
	import type { HousesView } from '#lib/server/houses.server.ts';
	import { NG_CITIES, type NgCity, type PlayerState } from '#lib/game/types.ts';
	import type { CardMe } from '#lib/share/share.ts';
	import { pct, QUIRK_TONE, TITLE_TONE } from './fmt.ts';

	let { p, h, now, me }: { p: PlayerState; h: HousesView; now: number; me: CardMe } = $props();
	const local = (x: number) => fmtMoney(x, p.currency);
	const naira = (x: number) => fmtMoney(x, 'NGN');
	// the city you are in (or home) first; then yours to switch
	let city = $state<NgCity>(untrack(() => h.here ?? p.homeCity ?? 'lagos'));
	const news = $derived(h.news[city]);
	const nairaLine = $derived(news.points.map((x) => x.index / (news.points[0]?.index || 1)));
	const poundsLine = $derived(news.points.map((x) => x.inPounds));
	/** the same week in pounds: the naira move over the pound's move */
	const poundsWeek = $derived((1 + news.weekChange) / (fxRate('GBP', now) / fxRate('GBP', now - 7 * 86_400_000)) - 1);
	const bills = $derived(billsThisWeek(p, now));
	const detained = $derived(p.detainedUntil !== null && p.detainedUntil > now);
	const blocked = $derived(
		p.phase === 'done' ? 'Your japa story is written. Houses are for the living.' : detained ? 'You cannot sign a deed from a cell.' : h.caps.owned >= h.caps.homes ? 'Eight houses. Even Alhaji stopped at eight.' : h.caps.inCity[city] >= h.caps.perCity ? `Four houses in ${CITY_NAME[city]}. The omo onile have started a group chat about you.` : null
	);
const here = $derived(h.here === city);
</script>

<div class="stack">
	<div class="tabs wrap-row cities" role="tablist" aria-label="City">
		{#each NG_CITIES as c (c)}
			<button type="button" role="tab" aria-selected={city === c} class="btn sm {city === c ? 'on' : ''}" onclick={() => (city = c)} data-city-tab={c} aria-label="{CITY_NAME[c]}{h.here === c ? ', here' : ''}, {h.caps.inCity[c]} of {h.caps.perCity} houses"><span class="long">{CITY_NAME[c]}</span><span class="short" aria-hidden="true">{c === 'ph' ? 'PH' : CITY_NAME[c]}</span>{h.here === c ? ' · here' : ''} <span class="tiny">{h.caps.inCity[c]}/{h.caps.perCity}</span></button>
		{/each}
	</div>
	<p class="tiny muted">You own {h.caps.owned} of {h.caps.homes} houses. {here ? 'You are here: inspect in person, no premium.' : `You are not in ${CITY_NAME[city]}: you buy by video call, and the agent hears your accent (+5 %).`} This week's five listings are the same for everybody. New ones every Saturday.</p>

	<section class="card stack news" style="gap: 6px" data-news={city}>
		<div class="row between" style="gap: 8px">
			<h3>📈 {CITY_NAME[city]} house prices</h3>
			<span class="chip {news.weekChange >= 0 ? 'good' : 'bad'}">{pct(news.weekChange, 1)} this week</span>
		</div>
		<div class="chart"><Spark naira={nairaLine} pounds={poundsLine} label="{CITY_NAME[city]} house prices over 8 weeks, in naira and in pounds" /></div>
		<p class="tiny legend"><span class="lg"><span class="sw n"></span> in naira</span> <span class="lg"><span class="sw g"></span> the same house in pounds ({pct(poundsWeek, 1)} this week)</span></p>
		{#if news.headlines.length}
			<ul class="heads">
				{#each [...news.headlines].reverse().slice(0, 3) as n (n.week)}<li class="tiny"><span class="chip {n.size >= 0 ? 'good' : 'bad'}">{n.size >= 0 ? '+' : '−'}{Math.round(Math.abs(n.size) * 100)} %</span> {n.text} <span class="muted">· week of {satLabel(weekStartOf(n.week))}</span></li>{/each}
			</ul>
		{:else}
			<p class="tiny muted">No news this month. In Lagos that is news.</p>
		{/if}
		<p class="tiny muted">Up in naira, flat in pounds: a monument, not an investment. Nobody knows next week's headline. Not even the agent.</p>
	</section>

	<div class="grid">
		{#each h.listings[city] as l (l.listing.i)}
			{@const def = PROPERTIES[l.listing.key]}
			{@const nw = l.total - l.markAfter}
			{@const short = Math.max(0, l.totalLocal - p.cash)}
			<article class="card stack listing" style="gap: 8px" data-listing={l.listing.i}>
				<HouseFacade tier={def?.tier} condition={l.listing.cond} use="listing" label="{l.name}, from the street" />
				<div class="row between" style="align-items: flex-start; gap: 8px">
					<div class="grow">
						<h3>{l.name}</h3>
						<p class="tiny muted">{def?.units && def.units > 1 ? `${def.units} rooms` : def?.tier === 'flat' ? 'One flat' : 'One self-con'}{def?.expat ? ' · expats rent here' : ''}</p>
					</div>
					<p class="price money">{naira(l.price)}</p>
				</div>
				<div class="row wrap-row" style="gap: 6px">
					<span class="chip quirk {QUIRK_TONE[l.listing.quirk] ?? ''}">{l.quirkName}</span>
					<span class="chip {TITLE_TONE[l.listing.title]}">{PROP_TITLES[l.listing.title].short}</span>
				</div>
				<p class="tiny car">🚗 {l.car}</p>
				{#if l.listing.quirk !== 'standard'}<p class="tiny copy">{l.copy}</p>{/if}
				<div class="cond">
					<span class="tiny">Condition {l.listing.cond}{here ? '' : ' (on the video)'}</span>
					<div class="bar {l.listing.cond < 50 ? 'bad' : l.listing.cond < 80 ? '' : 'good'}"><i style="width: {l.listing.cond}%"></i></div>
				</div>
				<dl class="bd">
					<div><dt>Listing price</dt><dd>{naira(l.price)}</dd></div>
					<div><dt>Agency 5 % + lawyer 2 %</dt><dd>{naira(l.agency + l.lawyer)}</dd></div>
					{#if l.premium}<div><dt>"The agent heard your accent" 5 %</dt><dd>{naira(l.premium)}</dd></div>
					{:else}<div><dt>Inspect in person</dt><dd>no premium</dd></div>{/if}
					<div class="tot"><dt>Total today</dt><dd>{local(l.totalLocal)}</dd></div>
				</dl>
				{#if !l.bought}
					{#if short > 0 && l.needsSavings}
						<p class="tiny bad">Cash only. Move {local(short)} out of savings first: Banks of Your Dreams do not do mortgages for this, and the seller wants to see the cash.</p>
					{:else if short === 0}
						<p class="tiny {l.leftLocal < bills ? 'bad' : 'muted'}">{local(l.leftLocal)} left after; {bills > 0 ? `${local(bills)} of rent and dues is due ${satLabel(p.rentDueAt)}` : `nothing due ${satLabel(p.rentDueAt)}`}.{l.leftLocal < bills ? ' That is not enough.' : ''}</p>
					{/if}
					<p class="tiny muted">Net worth after: −{naira(nw)} today (the fees and what a quick sale would lose). Nobody knows when the index pays it back.{l.listing.title === 'receipt' ? ' Receipt only: perfect the title before anybody will buy it from you.' : ''}</p>
				{/if}
				{#if l.bought}
					<ActForm type="buyHome" params={{ city, week: h.week, listing: l.listing.i }} cls="btn" label="Bought ✓" disabled={true} />
				{:else if blocked}
					<ActForm type="buyHome" params={{ city, week: h.week, listing: l.listing.i }} cls="btn" label={blocked} disabled={true} />
				{:else if short > 0}
					<ActForm type="buyHome" params={{ city, week: h.week, listing: l.listing.i }} cls="btn" label="Need {local(short)} more in cash" disabled={true} title="Total today {local(l.totalLocal)}. You have {local(p.cash)} in cash." />
				{:else}
					<ActForm type="buyHome" params={{ city, week: h.week, listing: l.listing.i }} cls="btn primary" label="Buy · {local(l.totalLocal)}" confirmText="Tap again: pay {local(l.totalLocal)}" />
				{/if}
			</article>
		{/each}
	</div>

	{#if h.fork}
		<ForkCard fork={h.fork} {me} />
	{:else if p.phase === 'ng'}
		<section class="card stack" style="gap: 6px; border-style: dashed">
			<h3>✈️ Japa or Landlord?</h3>
			<p class="small muted">Pick a plan on the Japa desk and this card shows what it costs in houses. Same money. You will have to choose.</p>
			<a class="btn sm" href="/play/japa" style="align-self: flex-start">Japa desk</a>
		</section>
	{/if}
</div>

<style>
	.cities .btn .tiny { opacity: 0.75; margin-left: 4px; }
	.cities .short { display: none; }
	@media (max-width: 420px) { .cities .long { display: none; } .cities .short { display: inline; } }
	.chart { max-width: 560px; }
	.lg { white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
	.grid { display: grid; gap: 12px; }
	.grid > :global(*) { min-width: 0; }
	.listing :global(.facade) { aspect-ratio: 21 / 9; }
	.car { margin: 0; padding: 6px 10px; border-radius: 10px; background: var(--bg-2); border: 1px solid var(--line); }
	@media (min-width: 1000px) { .grid { grid-template-columns: 1fr 1fr; } }
	.price { font: 700 1.05rem var(--font-display); white-space: nowrap; }
	.copy { font-style: italic; color: var(--muted); }
	.chip.warn { background: #fef3c7; color: #92400e; }
	.cond { display: grid; gap: 4px; }
	.bd { margin: 0; display: grid; gap: 3px; }
	.bd div { display: flex; justify-content: space-between; gap: 10px; font-size: 0.8rem; }
	.bd dt { color: var(--muted); }
	.bd dd { margin: 0; font-variant-numeric: tabular-nums; white-space: nowrap; }
	.bd .tot { border-top: 1px dashed var(--line); padding-top: 4px; font-weight: 700; }
	.bd .tot dt { color: var(--fg); }
	.heads { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
	.legend { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; color: var(--muted); }
	.sw { display: inline-block; width: 16px; height: 3px; border-radius: 2px; }
	.sw.n { background: var(--accent); }
	.sw.g { background: repeating-linear-gradient(90deg, var(--bad) 0 5px, transparent 5px 8px); }
</style>
