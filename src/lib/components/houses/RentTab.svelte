<script lang="ts">
	/**
	 * Houses app, Rent (PROPERTY-SPEC §5.1): your leases first (the landlord's card and rules board, rent, covered till,
	 * caution, arrears, the notice countdown, Pay, Give notice), then every home you can rent in this city with its Total
	 * today (Verified agent or "Jide, no office"; the guarantor for students abroad), then "Buy this place from Alhaji".
	 * A rented home is never yours: the copy says so wherever money changes hands.
	 */
	import ActForm from '#lib/components/ActForm.svelte';
	import { ABROAD_HOUSING, LEASE, LANDLORDS, PROPERTIES } from '#lib/game/config.ts';
	import { landlordOf, rank0Of, satLabel, type LeaseQuote } from '#lib/game/houses.ts';
	import { convert, fmtMoney } from '#lib/game/money.ts';
	import { CITY_NAME } from '#lib/game/room.ts';
	import type { HousesView } from '#lib/server/houses.server.ts';
	import { isNgCity, type PlayerState } from '#lib/game/types.ts';
	import { cap1, countdown, deadline, leaveStakes, noticeParts, payable, shortHint } from './fmt.ts';

	let { p, h, now }: { p: PlayerState; h: HousesView; now: number } = $props();
	const local = (x: number) => fmtMoney(x, p.currency);
	const ng = $derived(isNgCity(p.city));
	const noCredit = $derived(!ng && (p.status === 'student' || p.status === 'graduate'));
	let agent = $state<'verified' | 'street' | 'guarantor'>('verified');
	const here = $derived(h.rent.leases.find((l) => l.city === p.city) ?? null);
	const others = $derived(h.rent.leases.filter((l) => l.city !== p.city));
	const quoteOf = (q: HousesView['rent']['quotes'][number]): LeaseQuote => (agent === 'street' && q.street) || (agent === 'guarantor' && q.guarantor) || q.verified;
	const rank0 = $derived(rank0Of(p.city));
	const rank0Name = $derived(ABROAD_HOUSING[p.city]?.[rank0]?.name ?? "A friend's floor");
	const owned = $derived(p.residence?.[p.city] !== undefined);
	type LeaseRow = HousesView['rent']['leases'][number];
	/** what Give notice puts at stake, in money; buying the place instead refunds all of it */
	const stakes = (l: LeaseRow) => leaveStakes({ ...l, landlord: l.landlord.key }, p.rentDueAt, l.leave);
	const leaveConfirm = (l: LeaseRow) => {
		const s = stakes(l);
		return s.atRisk ? `Tap again: risk ${fmtMoney(s.atRisk, l.cur)} of prepaid rent` : 'Tap again: hand back the keys';
	};
	/** what you owe on a lease, in your money (Pay takes cash, then savings) */
	const owing = (l: LeaseRow) => convert(l.arrears, l.cur, p.currency, now);
	const ROW_WORD: Record<number, string> = { 1: 'Room', 2: 'Self-con', 3: 'Flat' };
	const familyLandlord = $derived(h.family ? landlordOf(h.family.landlord) : null);
	const familyCompound = $derived(!!h.family && (PROPERTIES[h.family.key]?.units ?? 1) > 1);
	const familyBig = $derived(h.family ? h.family.totalLocal > p.cash * 0.25 : false);
	const NOTICE_GRACE = $derived(ng ? '3 days' : '7 days');
	/** you left a lease in this city within LEASE.resignMs: the days till Saturday are charged on the next one */
	const resigning = $derived(h.rent.quotes.some((q) => q.verified.prorata > 0));
</script>

{#snippet leaseCard(l: HousesView['rent']['leases'][number], current: boolean)}
	{@const L = LANDLORDS[l.landlord.key]}
	{@const covered = l.paidUntil > p.rentDueAt}
	<article class="card stack lease" style="gap: 10px" data-lease={l.city}>
		<div class="row between" style="align-items: flex-start; gap: 8px">
			<div class="grow">
				<p class="tiny muted">{current ? 'Where you live' : `Your room in ${CITY_NAME[l.city]}`}</p>
				<h3>{l.name}</h3>
			</div>
			<span class="chip {l.arrears > 0 ? 'bad' : covered ? 'good' : ''}">{fmtMoney(l.rent, l.cur)}/wk</span>
		</div>
		<div class="landlord">
			<span class="disc" aria-hidden="true">{l.landlord.onSite ? '🏠' : '📞'}</span>
			<div class="grow">
				<p class="small"><b>{l.landlord.name}</b> {#if l.landlord.onSite}<span class="chip">on site</span>{:else}<span class="chip">not on site</span>{/if}</p>
				<p class="tiny muted">{l.landlord.where}</p>
			</div>
		</div>
		<div class="board" aria-label="{l.landlord.name}'s rules board">
			<span class="pin" aria-hidden="true"></span>
			<p class="tiny"><b>RULES OF THE COMPOUND</b></p>
			<p class="small">{l.landlord.board}</p>
		</div>
		<dl class="facts">
			<div><dt>Next rent</dt><dd>{fmtMoney(l.rent, l.cur)} {covered ? `on ${satLabel(l.paidUntil)}` : `due ${satLabel(p.rentDueAt)}`}</dd></div>
			<div><dt>{isNgCity(l.city) ? 'Caution' : 'Deposit'}</dt><dd>{fmtMoney(l.caution, l.cur)}{L?.cautionFull ? ' · back in full' : ''}</dd></div>
			<div><dt>Arrears</dt><dd class={l.arrears > 0 ? 'bad' : ''}>{l.arrears > 0 ? fmtMoney(l.arrears, l.cur) : 'none'}</dd></div>
		</dl>
		{#if l.notice && l.arrears > 0}
			<div class="notice" data-notice={l.city}>
				<p class="small"><b>Quit notice on your door.</b> {cap1(l.landlord.short)} takes the {isNgCity(l.city) ? 'room' : 'place'} back on <b>{deadline(l.notice.until)}</b> unless you pay {fmtMoney(l.arrears, l.cur)}{noticeParts(l.arrears, l.cur) ? ` (${noticeParts(l.arrears, l.cur)})` : ''}.</p>
				<p class="count mono" aria-live="off">{countdown(l.notice.until - now)}</p>
			</div>
		{:else if l.notice}
			<div class="notice calm" data-notice={l.city}>
				<p class="small"><b>{l.notice.why === 'sale' ? 'The building is sold.' : 'Your landlord wants the place back.'}</b> Out by {deadline(l.notice.until)}. {countdown(l.notice.until - now)} left.</p>
			</div>
		{/if}
		{#if !current}<p class="tiny muted">Empty rooms still pay. Give it up and your things there are boxed until you come back.</p>{/if}
		<div class="row wrap-row" style="gap: 8px">
			{#if l.arrears > 0}
				<ActForm type="payArrears" params={{ city: l.city }} cls="btn sm primary" label="Pay {fmtMoney(l.arrears, l.cur)}" disabled={payable(p) < owing(l)} />
			{/if}
			<ActForm type="endLease" params={{ city: l.city }} cls="btn sm ghost" label="Give notice" confirmText={leaveConfirm(l)} disabled={l.arrears > 0} />
		</div>
		{#if l.arrears > 0 && payable(p) < owing(l)}
			<p class="tiny bad" data-short>{shortHint(p)}</p>
		{:else if l.arrears > 0}
			<p class="tiny muted">Clear the arrears before you can give notice.</p>
		{/if}
		{#if stakes(l).text}<p class="tiny muted" data-stakes>If you give notice: {stakes(l).text}{current && h.family && !(l.arrears > 0) ? ' Buying it instead refunds all of it.' : ''}</p>{/if}
	</article>
{/snippet}

<div class="rentgrid">
<div class="stack">
	{#if here}
		{@render leaseCard(here, true)}
	{:else}
		<section class="card stack" style="gap: 6px" data-tenure={owned ? 'owned' : 'staying'}>
			<h3>{owned ? '🏠 You live in your own house' : `🛏️ ${rank0Name}`}</h3>
			<p class="small muted">{owned ? 'No landlord, no rent, no quit notice. Estate dues are a different matter.' : 'No lease, no landlord. Your friend has opinions, and so does his mother.'}</p>
		</section>
	{/if}
	{#each others as l (l.city)}{@render leaseCard(l, false)}{/each}
	{#if h.family && familyLandlord}
		<section class="card stack family" style="gap: 8px" id="family" data-family>
			<h3>🤝 Buy {familyCompound ? 'the whole compound' : 'this place'} from {familyLandlord.short} (+15 %)</h3>
			<p class="small muted">"Family price": what it is worth at condition 85, plus 15 % because the landlord knows you want it. Your room stays exactly as it is{familyCompound ? ', and your neighbours become your tenants' : ''}.</p>
			<dl class="facts wide">
				<div><dt>Family price</dt><dd>{fmtMoney(h.family.price, 'NGN')}</dd></div>
				<div><dt>Agency 5 %</dt><dd>{fmtMoney(h.family.agency, 'NGN')}</dd></div>
				<div><dt>Lawyer 2 %</dt><dd>{fmtMoney(h.family.lawyer, 'NGN')}</dd></div>
				<div><dt>Total today</dt><dd><b>{local(h.family.totalLocal)}</b></dd></div>
				<div class="full"><dt>Back to you</dt><dd class={h.family.refund ? 'good' : ''}>{h.family.refund ? `${fmtMoney(h.family.refund, 'NGN')}: your caution and unused advance, in full` : 'Nothing: no caution held, no unused weeks'}</dd></div>
			</dl>
			{#if here && here.arrears > 0}
				<ActForm type="buyMyRental" cls="btn" label="Clear arrears first" disabled={true} />
			{:else if p.cash < h.family.totalLocal}
				<ActForm type="buyMyRental" cls="btn" label="Need {local(h.family.totalLocal - p.cash)} more in cash" disabled={true} title="Banks of Your Dreams do not do mortgages for this." />
			{:else}
				<ActForm type="buyMyRental" cls="btn primary" label="Buy it · {local(h.family.totalLocal)}" confirmText={familyBig ? `Tap again: pay ${local(h.family.totalLocal)}` : 'Tap again: buy it'} />
			{/if}
			<p class="tiny muted">Witnesses say the pen shakes at signing. Cash only: Banks of Your Dreams do not do mortgages for this.</p>
		</section>
	{/if}
</div>
<div class="stack">

	<section class="card stack" style="gap: 10px" data-quotes>
		<div class="row between wrap-row" style="gap: 8px">
			<h3>🔑 Rent in {CITY_NAME[p.city]}</h3>
			{#if ng || noCredit}
				<div class="seg" role="radiogroup" aria-label="Who finds you the place">
					<button type="button" role="radio" aria-checked={agent === 'verified'} class="btn sm {agent === 'verified' ? 'on' : ''}" onclick={() => (agent = 'verified')} data-agent="verified">{ng ? 'Verified agent' : 'Credit check'}</button>
					{#if ng}<button type="button" role="radio" aria-checked={agent === 'street'} class="btn sm {agent === 'street' ? 'on' : ''}" onclick={() => (agent = 'street')} data-agent="street">Jide, no office</button>
					{:else}<button type="button" role="radio" aria-checked={agent === 'guarantor'} class="btn sm {agent === 'guarantor' ? 'on' : ''}" onclick={() => (agent = 'guarantor')} data-agent="guarantor">Guarantor</button>{/if}
				</div>
			{/if}
		</div>
		<p class="tiny muted">
			{#if ng}
				The landlord wants rent upfront, plus agency, legal and caution. {resigning ? 'You gave up a place here this month, and landlords talk: the days till Saturday are charged.' : 'The days before Saturday are free.'} <span class="chip">In real Lagos this is one or two years. Be grateful.</span>
			{:else if noCredit}
				No credit file: four weeks upfront, or Guarantor of Your Dreams Ltd vouches for you for a week's rent.
			{:else}
				One week upfront and a one-week deposit. They will photograph every wall.
			{/if}
		</p>
		{#if agent === 'street'}<p class="tiny jide">🕴️ Agent Jide, no office: ₦5,000 inspection fee whatever happens, 5 % agency, 5 % legal ("his cousin is a lawyer"). Some of his flats are "not for rent".</p>{/if}
		{#if agent === 'guarantor'}<p class="tiny muted">🧾 Guarantor of Your Dreams Ltd: one week's rent, then the credit terms. They have never met you. They are sure about you.</p>{/if}
		<div class="list">
			<div class="item quote" data-quote={rank0}>
				<div class="grow">
					<p><b>{rank0Name}</b> <span class="tiny muted">free</span></p>
					<p class="tiny muted">No landlord, no advance. Nobody gives you notice; nobody gives you a key either.</p>
				</div>
				{#if p.housing === rank0}<span class="chip">Here</span>
				{:else if here}<ActForm type="endLease" params={{ city: p.city }} cls="btn sm" label="Give notice and move here" confirmText={leaveConfirm(here)} disabled={here.arrears > 0} />
				{:else}<ActForm type="move" params={{ key: rank0 }} cls="btn sm" label="Move out" confirmText="Tap again: lock up and go" />{/if}
			</div>
			{#each h.rent.quotes as q (q.key)}
				{@const Q = quoteOf(q)}
				{@const mine = q.key === p.housing && !!here}
				{@const L = landlordOf(Q.landlord)}
				{@const short = Math.max(0, Q.totalLocal - p.cash)}
				<div class="item quote" data-quote={q.key} style="align-items: flex-start">
					<div class="grow stack" style="gap: 3px">
						<p><b>{q.name}</b> <span class="tiny muted">{ng ? `${ROW_WORD[q.rank] ?? ''} · ` : ''}{fmtMoney(Q.rent, Q.cur)}/wk</span></p>
						<p class="tiny muted">Landlord: {L.name}{L.onSite ? ', on site' : ''}. "{L.board}"</p>
						<p class="tiny breakdown">
							{[`${Q.weeks} wk upfront ${fmtMoney(Q.advance, Q.cur)}`, Q.inspection ? `inspection ${fmtMoney(Q.inspection, Q.cur)}` : '', Q.agency ? `agency ${fmtMoney(Q.agency, Q.cur)}` : '', Q.legal ? `legal ${fmtMoney(Q.legal, Q.cur)}` : '', Q.guarantor ? `guarantor ${fmtMoney(Q.guarantor, Q.cur)}` : '', `${ng ? 'caution' : 'deposit'} ${fmtMoney(Q.caution, Q.cur)}`, Q.prorata ? `the days till Saturday ${fmtMoney(Q.prorata, Q.cur)}` : ''].filter(Boolean).join(' · ')}
						</p>
						<p class="small"><b>Total today <span class="money">{local(Q.totalLocal)}</span></b> <span class="tiny muted">{' · '}next rent {satLabel(Q.paidUntil)}</span></p>
						{#if agent === 'street' && q.street && !mine}
							{@const diff = q.street.totalLocal - q.verified.totalLocal}
							<p class="tiny {diff > 0 ? 'bad' : 'muted'}" data-jide-diff>{diff > 0 ? `${local(diff)} more than the verified agent` : diff < 0 ? `${local(-diff)} less than the verified agent` : 'The same as the verified agent'}, and 1 flat in 4 is "not for rent" (the {fmtMoney(LEASE.street.inspection, 'NGN')} stays with Jide).</p>
						{/if}
						{#if Q.flagged}<p class="tiny bad">Your name is on the "Tenants of Concern" group: {ng ? 'two more weeks upfront' : 'double deposit'}.</p>{/if}
					</div>
					{#if mine}<span class="chip good">You rent it</span>
					{:else if q.key === p.housing}<span class="chip">Here</span>
					{:else if here && here.arrears > 0}<ActForm type="move" params={{ key: q.key }} cls="btn sm" label="Clear arrears first" disabled={true} />
					{:else if short > 0}<ActForm type="move" params={{ key: q.key, agent }} cls="btn sm" label="Need {local(short)} more" disabled={true} title="Total today {local(Q.totalLocal)}. You have {local(p.cash)} in cash." />
					{:else}<ActForm type="move" params={{ key: q.key, agent: Q.agent }} cls="btn sm primary" label="Move · {local(Q.totalLocal)}" confirmText="Tap again: pay {local(Q.totalLocal)}" />{/if}
				</div>
			{/each}
		</div>
		<p class="tiny muted">Miss a Saturday and the landlord gives you {NOTICE_GRACE} (and a {fmtMoney(LEASE.noticeFee[p.currency], p.currency)} {ng ? '"barrister" fee' : '"admin fee"'}). Then the landlord takes it back. A rented home is never yours.</p>
	</section>

</div>
</div>

<style>
	.rentgrid { display: grid; gap: 12px; align-items: start; }
	.rentgrid > * { min-width: 0; }
	@media (min-width: 1000px) { .rentgrid { grid-template-columns: 1fr 1fr; } }
	.landlord { display: flex; gap: 10px; align-items: center; }
	.disc { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--bg-2); border: 1px solid var(--line); font-size: 1.2rem; flex: none; }
	.board { position: relative; background: #fff8dc; border: 1px solid #eadfb3; border-radius: 6px; padding: 10px 12px 10px; transform: rotate(-0.6deg); box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08); font-family: 'Courier New', ui-monospace, monospace; }
	.board .pin { position: absolute; top: -6px; left: 50%; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%; background: var(--bad); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); }
	.board p { margin: 0; }
	.facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0; }
	.facts.wide { grid-template-columns: 1fr 1fr; }
	.facts .full { grid-column: 1 / -1; }
	.facts div { background: var(--bg-2); border-radius: 10px; padding: 6px 8px; min-width: 0; }
	.facts dt { font-size: 0.75rem; color: var(--muted); }
	.facts dd { margin: 0; font-weight: 700; font-size: 0.82rem; overflow-wrap: anywhere; }
	.notice { border-radius: 12px; padding: 10px 12px; background: color-mix(in srgb, var(--bad) 10%, var(--card)); border: 1px solid color-mix(in srgb, var(--bad) 45%, var(--line)); display: flex; justify-content: space-between; gap: 10px; align-items: center; }
	.notice.calm { background: var(--bg-2); border-color: var(--line); }
	.notice .count { font: 700 1.1rem var(--font-display); color: var(--bad); white-space: nowrap; }
	.seg { display: flex; gap: 4px; flex-wrap: wrap; }
	.breakdown { color: var(--muted); }
	.jide { background: #fff7ed; border: 1px dashed #fdba74; border-radius: 10px; padding: 6px 8px; }
	.family { border-color: color-mix(in srgb, var(--money) 45%, var(--line)); }
	.quote :global(.btn) { white-space: nowrap; }
</style>
