<script lang="ts">
	/**
	 * One house on the landlord dashboard (PROPERTY-SPEC §5.1 Mine): the house from the street, its value and gain, the
	 * title (Perfect), condition (Repair), the stencil (Paint), estate dues, the 8-week ledger; the units with their tenants
	 * (Remind · Notice · Forgive · Renew · Release); the applicant deck while it is listed (Accept · Pass); List (ask chips,
	 * the rules board, the agent or Uncle Bayo); Move in, Mummy, Uncle Dayo; the Uncle Bayo audit; Sell (two taps).
	 * Everything here comes from the server's view (housesView): no tenant reliability, no Bayo honesty, no true skims.
	 */
	import ActForm from '#lib/components/ActForm.svelte';
	import ShareSheet from '#lib/components/ShareSheet.svelte';
	import HouseFacade from './HouseFacade.svelte';
	import Spark from './Spark.svelte';
	import TenantFace from './TenantFace.svelte';
	import { paintOf } from '#lib/game/home.ts';
	import { LANDLORD_RULES, PROPERTY, RULES_LINE, WEEK_MS } from '#lib/game/config.ts';
	import { applicantGapMs, satLabel } from '#lib/game/houses.ts';
	import { signLine } from '#lib/game/letters.ts';
	import { fmtMoney, fromNaira, lagosDay, lagosWeek, nextRentDue } from '#lib/game/money.ts';
	import { CITY_NAME } from '#lib/game/room.ts';
	import type { PropView } from '#lib/server/houses.server.ts';
	import type { Ask, Letter, PlayerState, Property } from '#lib/game/types.ts';
	import type { CardMe, ShareSource } from '#lib/share/share.ts';
	import { about, countdown, deadline, duesLine, lastSaturdays, moodFace, moodWord, pct, TITLE_TONE, USE_EMOJI, USE_LABEL } from './fmt.ts';
	import type { LandlordRuleDef } from '#lib/game/property.ts';

	let { x, p, now, ts, me }: { x: PropView; p: PlayerState; now: number; ts: number; me: CardMe } = $props();
	const naira = (n: number) => fmtMoney(n, 'NGN');
	const local = (n: number) => fmtMoney(n, p.currency);
	/** naira minor → your currency today */
	const inLocal = (n: number) => fromNaira(n, p.currency, now);
	const abroad = $derived(p.currency !== 'NGN');
	const raw = $derived<Property | undefined>((p.props ?? []).find((y) => y.id === x.id));
	/** the walls the street sees: your room's paint while you live there, else the finishes stored on the house */
	const paint = $derived(paintOf((x.residence ? p.rooms?.[x.city]?.paint : raw?.room?.paint) ?? undefined)?.color ?? '#efece4');
	const hereNow = $derived(p.city === x.city || (x.city === 'lagos' && p.vacationUntil !== null && now < (p.vacationUntil ?? 0)));
	const tenants = $derived(x.units.filter((u) => u.tenant).length);
	/** empty units, by label (unit 0 is yours while you live there) */
	const empties = $derived(x.units.flatMap((u, i) => (!u.tenant && !(i === 0 && x.residence) ? [u.label] : [])));
	const lease = $derived(p.leases?.[p.city]);
	const leaseArrears = $derived(!!lease && lease.arrears > 0);

	// ----- selling: the quick-sale value, explained -----
	const fees = $derived(Math.round(x.value * PROPERTY.quickSale));
	const unused = $derived(x.units.reduce((a, u) => a + (u.tenant?.unused ?? 0), 0));
	const sellBlock = $derived(now < x.sellableAt ? `The ink on the deed is still wet. You can sell in ${countdown(x.sellableAt - now)}.` : x.title === 'receipt' ? 'No buyer touches a receipt. Perfect the title first.' : x.titleReadyAt !== null ? 'The lawyer is still at the Deeds Office with your file.' : null);

	// ----- letting: the terms you are about to put on the board -----
	let ask = $state<Ask>(100);
	let rules = $state<string[]>([]);
	let manager = $state<'agent' | 'family'>('agent');
	let synced = -1;
	$effect(() => {
		// start from the house's current terms (once per house)
		if (synced === x.id) return;
		synced = x.id;
		ask = (x.ask as Ask) ?? 100;
		rules = [...(x.rules ?? [])];
		manager = x.manager;
	});
	/** what a rule does, in words a phone can read (tooltips do not exist on a phone) */
	const ruleEffect = (r: LandlordRuleDef) =>
		[r.mood ? `mood ${r.mood < 0 ? '−' : '+'}${Math.abs(r.mood)}/wk` : '', r.pay ? `pays ${Math.round(r.pay * 100)} % more reliably` : '', r.gap ? `applicants ${r.gap}× slower` : '', r.wear ? `${Math.round(Math.abs(r.wear) * 100)} % less wear` : '', r.filters ? 'techies and nurses read it and leave' : '', r.advanceMult ? 'double advance' : '', r.onSite ? 'only while you live there' : ''].filter(Boolean).join(' · ');
	// the board goes up (or changes): the form folds away
	let boardSig = '';
	$effect(() => {
		const sig = x.listing ? `${x.listing.since}:${x.ask}:${x.rules.join(',')}:${x.manager}` : '';
		if (boardSig && sig && sig !== boardSig) showTerms = false;
		boardSig = sig;
	});
	const toggleRule = (k: string) => (rules = rules.includes(k) ? rules.filter((r) => r !== k) : rules.length >= PROPERTY.letting.maxRules ? rules : [...rules, k]);
	const cap = $derived(Math.floor((x.market * PROPERTY.letting.rentCap) / PROPERTY.letting.round) * PROPERTY.letting.round);
	/** what one unit lets for at this ask (an ordinary tenant; an expat pays more), to ₦100 */
	const rentAt = (a: number) => Math.max(PROPERTY.letting.round, Math.min(cap, Math.round((x.market * (a / 100) * (0.8 + (0.2 * x.condition) / 100) * x.finishMult) / PROPERTY.letting.round) * PROPERTY.letting.round));
	const gapFor = $derived(applicantGapMs({ ask, rules, manager }) / Math.max(1, ts));
	const listable = $derived(x.use !== 'mummy' && x.use !== 'family' && !(x.residence && hereNow && x.units.length === 1) && (x.freeUnit >= 0 || (x.residence && !hereNow)));
	const listWhy = $derived(x.use === 'mummy' ? 'Mummy lives there. She is not a tenant.' : x.use === 'family' ? 'Uncle Dayo lives there. Send him out first.' : x.residence && hereNow && x.units.length === 1 ? 'You live there. Move out first.' : 'Every unit is let.');
	let showTerms = $state(false);

	// ----- the people: tenants and applicants -----
	const remindedToday = (tid: number) => p.cooldowns?.[`remind:${tid}`] === lagosDay(now);
	/** a sitting tenant "has an arrangement": no notice before their second Saturday (houses.ts serveNotice) */
	const sittingLock = (t: NonNullable<PropView['units'][number]['tenant']>) => t.sitting && now < nextRentDue(t.since) + (PROPERTY.letting.sitting.noNoticeWeeks - 1) * WEEK_MS;

	// ----- Uncle Bayo -----
	const auditNext = (how: 'call' | 'lawyer' | 'visit') => {
		const t = p.cooldowns?.[`audit:${how}:${x.id}`] ?? 0;
		return t ? t + PROPERTY.audit.gapMs / Math.max(1, ts) : 0;
	};
	/** what Uncle Bayo reported over the audit's window (the same 4 Lagos weeks the lawyer looks at) */
	const reported4 = $derived(x.ledger.filter((l) => l.week > lagosWeek(now) - PROPERTY.audit.weeks).reduce((a, l) => a + l.inn, 0));
	const child = $derived(p.avatar?.body === 'f' ? 'my daughter' : 'my son');
	/** the Confront / Fire / Keep choice after a reveal, when it is about this house (PROPERTY-SPEC §2.6) */
	const reveal = $derived(p.pendingEvent?.key === 'bayoReveal' && p.pendingEvent.prop === x.id ? p.pendingEvent : null);
	const OPTION_NOTE: Record<string, string> = { confront: 'half the time he does better; sometimes the keys end up with his pastor', fire: '+15 family pressure; the agent takes over', keep: '+2 vibes; the skim continues' };
	/** the term a tenant signs for, by rank (8 / 12 / 16 Saturdays) */
	const term = $derived(PROPERTY.letting.termWeeks[x.tier === 'compound' ? 1 : x.tier === 'flat' ? 3 : 2] ?? 8);
	const fromLandlord = $derived(raw?.from === null);
	const lastAudit = $derived<Letter | null>((p.letters ?? []).find((l) => l.kind === 'bayo' && l.city === x.city) ?? null);
	const mgrNext = $derived((p.cooldowns?.[`mgr:${x.id}`] ?? 0) ? (p.cooldowns[`mgr:${x.id}`] ?? 0) + PROPERTY.managerGapMs / Math.max(1, ts) : 0);
	const mummyElsewhere = $derived((p.props ?? []).some((y) => y.use === 'mummy' && y.id !== x.id));

	// ----- sharing: the sign, the audit -----
	let sharing = $state<ShareSource | null>(null);
	const shareSign = () => (sharing = { type: 'sign', me, data: { name: x.name, area: x.areaName, city: x.city, line: signLine(x.name) } });
	const shareAudit = (l: Letter) => (sharing = { type: 'letter', letter: l, me });
	const ledgerIn = $derived(x.ledger.reduce((a, l) => a + l.inn, 0));
	const ledgerOut = $derived(x.ledger.reduce((a, l) => a + l.out, 0));
</script>

<article class="card stack prop" style="gap: 10px" id="prop-{x.id}" data-prop={x.id} data-use={x.use}>
	<div class="shot">
		<HouseFacade tier={x.tier} {paint} sign={x.sign} toLet={!!x.listing} condition={x.condition} use={x.use} label="{x.name}, from the street{x.sign ? ', THIS HOUSE IS NOT FOR SALE on the wall' : ''}{x.listing ? ', a TO LET board' : ''}" />
	</div>
	<div class="row between" style="align-items: flex-start; gap: 8px">
		<div class="grow">
			<h3>{x.name}</h3>
			<p class="tiny muted">{x.areaName}, {CITY_NAME[x.city]} · bought {satLabel(x.boughtAt)}</p>
		</div>
		<div class="value">
			<b class="money">{naira(x.mark)}</b>
			{#if abroad}<span class="tiny muted">≈ {local(inLocal(x.mark))}</span>{/if}
			<span class="tiny {x.gainPct >= 0 ? 'good' : 'bad'}" data-gain>{pct(x.gainPct, 1)} since you bought{x.gainPct < 0 ? ': the fees and the quick-sale haircut' : ''}</span>
			{#if x.gainPct < 0 && fromLandlord}<span class="tiny muted">That is what "family price" means.</span>{/if}
		</div>
	</div>
	<div class="row wrap-row" style="gap: 6px">
		<span class="chip" data-use-chip>{USE_EMOJI[x.use]} {USE_LABEL[x.use]}{x.use === 'let' && x.units.length > 1 ? ` ${tenants}/${x.units.length}` : ''}</span>
		<span class="chip {TITLE_TONE[x.title]}">{x.titleName}</span>
		{#if x.listing}<span class="chip warn">TO LET</span>{/if}
		{#if x.sign}<span class="chip bad">NOT FOR SALE</span>{/if}
		{#if x.use === 'let' || x.listing}<span class="chip">{x.manager === 'family' ? '👴🏾 Uncle Bayo' : '🧾 Trust Me Estates'}</span>{/if}
	</div>

	<!-- the state of it -->
	<div class="lines">
		<div class="ln">
			<div class="grow">
				<p class="small">Condition <b>{x.condition}</b>{x.condition < PROPERTY.uninhabitable ? ' · nobody can live there' : x.condition < 50 ? ' · tenants have noticed' : ''}</p>
				<div class="bar {x.condition < 40 ? 'bad' : x.condition < 75 ? '' : 'good'}"><i style="width: {x.condition}%"></i></div>
			</div>
			{#if x.condition < 99.5}<ActForm type="repairHome" params={{ prop: x.id }} cls="btn sm" label="Repair · {local(inLocal(x.repairCost))}" disabled={p.cash < inLocal(x.repairCost)} title={p.cash < inLocal(x.repairCost) ? `You have ${local(p.cash)} in cash` : 'New louvres, a roof that is a roof. Tenants notice (+10 mood).'} />{/if}
		</div>
		<div class="ln">
			<div class="grow">
				<p class="small">Title: <b>{x.titleName}</b></p>
				<p class="tiny muted">{x.title === 'cofo' ? 'The omo onile and the fake sellers have nothing to work with. +5 at the embassy.' : x.title === 'receipt' ? 'Family land, fourteen signatories. Nobody will buy it from you like this.' : 'Good enough to sell. A C of O stops the omo onile and the fake listings.'}</p>
			</div>
			{#if x.titleReadyAt}
				<span class="chip" data-perfecting>At the Deeds Office · {countdown(x.titleReadyAt - now)}</span>
			{:else if x.titleQuote}
				<ActForm type="perfectTitle" params={{ prop: x.id }} cls="btn sm" label="{x.titleQuote.to === 'deed' ? 'Perfect to deed' : 'Get the C of O'} · {local(inLocal(x.titleQuote.cost))}" disabled={p.cash < inLocal(x.titleQuote.cost)} title="Ready in {countdown(x.titleQuote.readyIn)}" />
			{/if}
		</div>
		<div class="ln">
			<div class="grow">
				<p class="small">{x.sign ? 'THIS HOUSE IS NOT FOR SALE, in red, on the wall.' : 'No sign yet. Somebody may be selling it on three websites.'}</p>
				<p class="tiny muted">{x.sign ? 'It is on your pin on the map too.' : `${naira(PROPERTY.sign)} for the stencil. It goes on your map pin.`}</p>
			</div>
			{#if x.sign}<button type="button" class="btn sm" onclick={shareSign} data-share-sign>Share</button>
			{:else}<ActForm type="paintSign" params={{ prop: x.id }} cls="btn sm" label="Paint · {local(inLocal(PROPERTY.sign))}" disabled={p.cash < inLocal(PROPERTY.sign)} />{/if}
		</div>
		<div class="ln">
			<div class="grow">
				<p class="small">{x.tier === 'compound' ? "Landlords' association dues" : 'Estate dues'}{x.dues > 0 ? ': ' : ` about ${naira(x.duesWeekly)} a week`}{#if x.dues > 0}<b class="bad">{naira(x.dues)} owed</b>{/if}</p>
				<p class="tiny muted">{duesLine(x.tier === 'compound', lagosWeek(now))} {x.dues > 0 ? 'Four weeks behind and the gate pass is blocked.' : 'Taken on Saturday.'}</p>
			</div>
			{#if x.dues > 0 || x.owedTenants > 0}<ActForm type="payArrears" params={{ prop: x.id }} cls="btn sm primary" label={x.dues > 0 ? 'Pay dues' : 'Pay them'} disabled={p.cash + p.savings < inLocal(x.dues + x.owedTenants)} />{/if}
		</div>
		{#if x.owedTenants > 0}
			<div class="ln" data-owed-tenants>
				<div class="grow">
					<p class="small">Old tenants: <b class="bad">{naira(x.owedTenants)} owed</b></p>
					<p class="tiny muted">Unused advance you could not refund. Saturday's money goes to them first. Until it is paid you cannot list a house, take a tenant, sell this one or send money.</p>
				</div>
			</div>
		{/if}
	</div>

	{#if x.ledger.length}
		<div class="ledger">
			<Spark bars={x.ledger} height={44} label="{x.name}: money in and out over the last Saturdays" />
			<p class="tiny muted">{lastSaturdays(x.ledger.length)}: <span class="good">in {naira(ledgerIn)}</span>{' · '}<span class="bad">out {naira(ledgerOut)}</span>{x.manager === 'family' ? ' (what Uncle Bayo sent)' : ''}</p>
		</div>
	{/if}

	<!-- the units -->
	{#if tenants || x.units.length > 1}
		<div class="stack" style="gap: 6px">
			<h4>{x.units.length > 1 ? `Rooms · ${tenants} of ${x.units.length} let` : 'The tenant'}</h4>
			{#each x.units as u, i (i)}
				{#if u.tenant}
					{@const t = u.tenant}
					<details class="unit" data-unit={i} data-tenant={t.name}>
						<summary>
							<TenantFace seed={t.look} name={t.name} size={36} />
							<span class="grow who">
								<b class="small">{t.name}</b> <span class="tiny muted">{t.typeName}{x.units.length > 1 ? ` · ${u.label}` : ''}</span>
								<span class="tiny muted">{naira(t.rent)}/wk · {t.paidUntil > p.rentDueAt ? `paid till ${satLabel(t.paidUntil)}` : t.holdingOver ? 'holding over, week to week' : `term ends ${satLabel(t.ends)}`}</span>
							</span>
							<span class="mood" title="Mood {t.mood}: {moodWord(t.mood)}">{moodFace(t.mood)}</span>
							{#if t.arrears > 0}<span class="chip bad">owes {naira(t.arrears)}</span>{/if}
							{#if t.notice}<span class="chip bad">notice · {countdown(t.notice.until - now)}</span>{/if}
						</summary>
						<div class="stack" style="gap: 6px; padding: 8px 0 2px">
							<div class="row wrap-row" style="gap: 4px">{#each t.signals as s (s)}<span class="chip">{s}</span>{/each}{#if t.sitting}<span class="chip warn">sitting tenant</span>{/if}</div>
							<p class="tiny muted">Mood {t.mood} ({moodWord(t.mood)}). {t.release ? `Leaving at the end of the term, ${satLabel(Math.max(t.ends, p.rentDueAt))}.` : t.rise !== null ? `Offered a renewal at +${t.rise} %.` : t.holdingOver ? 'The term is over: they pay week to week until you decide.' : `Term ends ${satLabel(t.ends)}. Offer a renewal or let them go.`}{t.notice ? ` Your notice: out by ${deadline(t.notice.until)}.` : ''}</p>
							<div class="row wrap-row acts" style="gap: 6px">
								{#if t.arrears > 0}
									<ActForm type="tenant" params={{ prop: x.id, unit: i, do: 'remind' }} cls="btn sm" label={remindedToday(t.id) ? 'Reminded today' : 'Remind'} disabled={remindedToday(t.id)} />
									<ActForm type="tenant" params={{ prop: x.id, unit: i, do: 'forgive' }} cls="btn sm" label="Forgive {naira(t.arrears)}" confirmText="Tap again: forgive it" />
								{/if}
								{#if !t.notice}
									<ActForm type="tenant" params={{ prop: x.id, unit: i, do: 'notice' }} cls="btn sm" label={sittingLock(t) ? 'Notice (wait 2 Saturdays)' : t.arrears > 0 || t.holdingOver ? 'Quit notice · 3 days' : `Notice for own use · ${t.unused ? `refund ${naira(t.unused)}` : '7 days'}`} disabled={sittingLock(t)} confirmText="Tap again: ₦15,000 to the lawyer{t.unused && !(t.arrears > 0 || t.holdingOver) ? ` + ${naira(t.unused)} back to ${t.name}` : ''}" />
								{/if}
								{#if !t.release}<ActForm type="tenant" params={{ prop: x.id, unit: i, do: 'release' }} cls="btn sm ghost" label="Release at term end" />{/if}
							</div>
							<div class="row wrap-row" style="gap: 4px" aria-label="Renewal offer">
								<span class="tiny muted">Renew at</span>
								{#each [0, 5, 10, 20] as r (r)}<ActForm type="tenant" params={{ prop: x.id, unit: i, do: 'renew', rise: r }} cls="btn sm {t.rise === r ? 'on' : ''}" label="+{r} %" disabled={t.rise === r} />{/each}
							</div>
						</div>
					</details>
				{:else if i === 0 && x.residence}
					<div class="unit empty" data-unit={i}><span class="tiny"><b>{u.label}:</b> you live here</span></div>
				{/if}
			{/each}
			{#if empties.length}
				<div class="unit empty" data-empty-units={empties.length}><span class="tiny muted"><b>{empties.length === 1 ? empties[0] : empties.length === x.units.length ? 'Every room' : `${empties.length} rooms`}</b>{empties.length > 1 && empties.length < x.units.length ? ` (${empties.map((l) => l.replace(/^Room /, '')).join(', ')})` : ''}: empty{x.listing ? '. The agent is showing them.' : '.'}</span></div>
			{/if}
		</div>
	{/if}

	<!-- the applicant deck -->
	{#if x.listing}
		<div class="stack deck" style="gap: 6px" data-deck>
			<div class="row between" style="gap: 8px">
				<h4>📋 Applicants</h4>
				<span class="tiny muted">{x.applicants.length >= PROPERTY.letting.maxApplicants ? 'Three waiting: no more until you decide.' : x.listing.nextAt > now ? `Next in ${countdown(x.listing.nextAt - now)}` : 'Somebody is at the gate…'}</span>
			</div>
			{#each x.applicants as a (a.seed)}
				<div class="app" data-applicant={a.seed}>
					<TenantFace seed={a.look} name={a.name} size={44} />
					<div class="grow stack" style="gap: 4px">
						<p class="small"><b>{a.name}</b>, {a.typeName} <span class="tiny muted">· leaves in {countdown(a.expires - now)}</span></p>
						<div class="row wrap-row" style="gap: 4px">{#each a.signals as s (s)}<span class="chip">{s}</span>{/each}</div>
						<p class="tiny">{naira(a.rent)}/wk · offers {a.offerWeeks} weeks upfront: <b>{naira(a.advance)}</b> · stays {term} Saturdays</p>
						<p class="tiny muted" data-net>{x.manager === 'family' ? 'Uncle Bayo takes "transport money", about 5 %, and whatever "goes missing".' : `You get ${naira(Math.round(a.advance * (1 - PROPERTY.agent.finder)))} after the agent's 10 %.`}</p>
						<div class="row" style="gap: 6px">
							<ActForm type="pickTenant" params={{ prop: x.id, seed: a.seed }} cls="btn sm primary" label="Accept" disabled={x.freeUnit < 0} />
							<ActForm type="passApplicant" params={{ prop: x.id, seed: a.seed }} cls="btn sm ghost" label="Pass" />
						</div>
					</div>
				</div>
			{:else}
				<p class="tiny muted">Nobody yet. {x.manager === 'family' ? 'Uncle Bayo' : 'The agent'} says "they are coming". Applicants come {about(x.gapMs)} apart at these terms.</p>
			{/each}
		</div>
	{/if}

	<!-- let it -->
	{#if x.listing || listable}
		<div class="stack terms" style="gap: 8px">
			{#if x.listing}
				<div class="row between wrap-row" style="gap: 8px">
					<p class="small">On the market at <b>{x.ask} %</b> of market{x.rules.length ? ` · ${x.rules.map((r) => LANDLORD_RULES[r]?.name ?? r).join(', ')}` : ''}</p>
					<div class="row" style="gap: 6px">
						<button type="button" class="btn sm ghost" aria-expanded={showTerms} onclick={() => (showTerms = !showTerms)}>{showTerms ? 'Close' : 'Change terms'}</button>
						<ActForm type="unlistHome" params={{ prop: x.id }} cls="btn sm" label="Unlist" />
					</div>
				</div>
			{:else}
				<div class="row between" style="gap: 8px">
					<p class="small"><b>Let it.</b> <span class="tiny muted">Let bare: your things stay yours.</span></p>
					<button type="button" class="btn sm {showTerms ? '' : 'primary'}" aria-expanded={showTerms} onclick={() => (showTerms = !showTerms)} data-open-list>{showTerms ? 'Close' : 'List it'}</button>
				</div>
			{/if}
			{#if showTerms}
				<div class="stack form" style="gap: 10px" data-list-form>
					<div>
						<p class="tiny muted">Asking rent, per unit (an expat pays more)</p>
						<div class="row wrap-row" style="gap: 6px" role="radiogroup" aria-label="Asking rent">
							{#each PROPERTY.letting.asks as a (a)}
								<button type="button" role="radio" aria-checked={ask === a} class="btn sm {ask === a ? 'on' : ''}" onclick={() => (ask = a)} data-ask={a}>{a} % · {naira(rentAt(a))}</button>
							{/each}
						</div>
						<p class="tiny muted" style="margin-top: 4px">{x.finishMult > 1.0001 ? `Your finishes add ${Math.round((x.finishMult - 1) * 100)} % to the rent.` : 'Paint it before you let it: finishes add up to 10 %.'} Above 100 % applicants come slower; tenants grumble at a high ask.</p>
					</div>
					<div>
						<p class="tiny muted">Your rules board (up to {PROPERTY.letting.maxRules}). {RULES_LINE}</p>
						<div class="row wrap-row" style="gap: 6px">
							{#each Object.entries(LANDLORD_RULES) as [k, r] (k)}
								<button type="button" class="chip rule" aria-pressed={rules.includes(k)} class:on={rules.includes(k)} onclick={() => toggleRule(k)} disabled={!rules.includes(k) && rules.length >= PROPERTY.letting.maxRules} data-rule={k}><span>{r.name}</span><small>{ruleEffect(r)}</small></button>
							{/each}
						</div>
					</div>
					<div>
						<p class="tiny muted">Who manages it</p>
						<div class="mgrs" role="radiogroup" aria-label="Manager">
							<button type="button" role="radio" aria-checked={manager === 'agent'} class="mgr" class:on={manager === 'agent'} onclick={() => (manager = 'agent')} data-manager="agent">
								<b class="small">🧾 Trust Me Estates & Co.</b>
								<span class="tiny muted">10 % finder fee on each advance, 10 % of rent, 10 % of a renewal. And receipts.</span>
							</button>
							<button type="button" role="radio" aria-checked={manager === 'family'} class="mgr" class:on={manager === 'family'} onclick={() => (manager = 'family')} data-manager="family">
								<b class="small">👴🏾 Uncle Bayo</b>
								<span class="tiny muted">Retired. Knows people at the Ministry. Has a car fund. About 5 % "transport money". Up to half can "go missing". The family is quieter. No relation to the proof-of-funds Mr Bayo. Probably.</span>
							</button>
						</div>
					</div>
					<p class="tiny muted">At these terms: about {naira(rentAt(ask))} a week a unit, applicants {about(gapFor)} apart{rules.includes('twoYears') ? ', double advance' : ''}.</p>
					<ActForm type="listHome" params={{ prop: x.id, ask, rules: rules.join(','), manager }} cls="btn primary" label={x.listing ? 'Update the board' : 'Put up the TO LET board'} />
				</div>
			{/if}
		</div>
	{:else if x.use !== 'let'}
		<p class="tiny muted">{listWhy}</p>
	{/if}

	<!-- who lives in it -->
	{#if !tenants && !x.listing}
		<div class="row wrap-row" style="gap: 6px">
			{#if x.residence && hereNow}
				<span class="tiny muted">You live here. Your finishes stay when you move out and back.</span>
				<a class="btn sm" href="/play/home">✏️ Redecorate</a>
			{:else}
				{#if x.city === p.city && x.use !== 'mummy'}
					<ActForm type="moveIn" params={{ prop: x.id }} cls="btn sm primary" label="Move in" disabled={leaseArrears} title={leaseArrears ? 'Clear your rent arrears first' : x.use === 'family' ? 'Uncle Dayo leaves (+10 pressure)' : 'No rent. Your finishes come back.'} confirmText={x.use === 'family' ? 'Tap again: Uncle Dayo leaves' : ''} />
				{:else if x.use !== 'mummy' && !x.residence}
					<span class="tiny muted">Travel to {CITY_NAME[x.city]} to move in.</span>
				{/if}
				{#if x.use !== 'mummy' && !mummyElsewhere && !(x.residence && hereNow)}
					<ActForm type="homeUse" params={{ prop: x.id, use: 'mummy' }} cls="btn sm" label="Move Mummy in" confirmText="Tap again: Mummy moves in" />
				{/if}
				{#if x.use !== 'family' && x.use !== 'mummy' && !(x.residence && hereNow)}
					<ActForm type="homeUse" params={{ prop: x.id, use: 'family' }} cls="btn sm ghost" label="Let Uncle Dayo stay" />
				{/if}
				{#if x.use === 'mummy' || x.use === 'family'}
					<ActForm type="homeUse" params={{ prop: x.id, use: 'vacant' }} cls="btn sm ghost" label={x.use === 'mummy' ? 'Move Mummy out' : 'Send Uncle Dayo out'} confirmText={x.use === 'mummy' ? 'Tap again: +40 pressure' : 'Tap again: +20 pressure'} />
				{/if}
			{/if}
		</div>
		{#if x.use === 'mummy'}<p class="tiny muted">Mummy lives here: family pressure ×0.9, and the "landlord increased rent" call can never come again.</p>{/if}
	{/if}

	<!-- Uncle Bayo: the audit view -->
	{#if x.manager === 'family'}
		<div class="bayo stack" style="gap: 8px" data-bayo>
			<div class="wa">
				<p class="tiny"><b>UNCLE BAYO SAYS</b></p>
				<p class="bubble">Rent collected these {PROPERTY.audit.weeks} weeks: {naira(reported4)}. Tenants dey owe small small. God bless you {child}.</p>
			</div>
			{#if lastAudit?.bayo}
				{@const gap = lastAudit.bayo.found - lastAudit.bayo.said}
				<div class="found">
					<p class="tiny"><b>THE LAWYER FOUND</b> · {satLabel(lastAudit.at)} · {lastAudit.bayo.weeks} weeks</p>
					<p class="small">Reported {naira(lastAudit.bayo.said)} · found <b class={gap > 0 ? 'bad' : 'good'}>{naira(lastAudit.bayo.found)}</b>{lastAudit.bayo.camry ? ' · and a saloon' : ''}</p>
					{#if gap <= 0}<p class="tiny good">CLEARED. You owe Uncle an apology.</p>
					{:else if gap < PROPERTY.audit.lawyer}<p class="tiny muted">The lawyer cost more than Uncle took. Family business.</p>{/if}
					<button type="button" class="btn sm" onclick={() => shareAudit(lastAudit!)} data-share-audit>Share the audit</button>
				</div>
			{/if}
			{#if reveal}
				<div class="reveal stack" style="gap: 6px" data-bayo-reveal>
					<p class="small"><b>📞 Uncle Bayo is waiting by the phone.</b> What do you do?</p>
					<div class="row wrap-row" style="gap: 6px">
						{#each reveal.options as o (o.key)}
							<ActForm type="resolveEvent" params={{ choice: o.key }} cls="btn sm {o.key === 'confront' ? 'primary' : ''}" label={o.label} title={OPTION_NOTE[o.key]} />
						{/each}
					</div>
					<p class="tiny muted">{reveal.options.map((o) => `${o.label}: ${OPTION_NOTE[o.key] ?? ''}`).join('. ')}.</p>
				</div>
			{/if}
			<p class="tiny muted">Honesty: unknown. Up to half of what he collects can "go missing"; Mummy in a house in the same city halves it. Audit him:</p>
			<div class="row wrap-row" style="gap: 6px">
				{#each [['call', '📞 Call', PROPERTY.audit.call], ['lawyer', '⚖️ Lawyer', PROPERTY.audit.lawyer], ['visit', '🚶🏾 Visit', 0]] as const as [how, name, fee] (how)}
					{@const next = auditNext(how)}
					{@const wait = next > now}
					<ActForm type="audit" params={{ prop: x.id, how }} cls="btn sm {how === 'lawyer' ? 'primary' : ''}" label={wait ? `${name} · ${countdown(next - now)}` : `${name}${fee ? ` · ${local(inLocal(fee))}` : ' · free'}`} disabled={wait || (how === 'visit' && !hereNow) || p.cash < inLocal(fee)} title={how === 'visit' && !hereNow ? `A visit means a visit. You are not in ${CITY_NAME[x.city]}.` : how === 'call' ? 'Airtime and a feeling' : how === 'lawyer' ? 'Exact totals for 4 weeks, and the card' : 'The full truth, and the card'} />
				{/each}
			</div>
		</div>
	{/if}
	{#if (x.use === 'let' || x.listing) && !(x.listing && showTerms)}
		<div class="row between wrap-row" style="gap: 6px">
			<span class="tiny muted">{x.manager === 'family' ? 'Uncle Bayo manages it.' : 'Trust Me Estates & Co. manages it.'}</span>
			<ActForm type="setManager" params={{ prop: x.id, manager: x.manager === 'family' ? 'agent' : 'family' }} cls="btn sm ghost" label={reveal ? 'Answer Uncle Bayo first' : mgrNext > now ? `Change manager · ${countdown(mgrNext - now)}` : x.manager === 'family' ? 'Give it to the agent' : 'Give it to Uncle Bayo'} disabled={mgrNext > now || !!reveal} confirmText={x.manager === 'family' ? 'Tap again: the family will hear' : ''} />
		</div>
	{/if}

	<!-- sell -->
	<details class="sell" data-sell>
		<summary class="small"><b>Sell</b> <span class="tiny muted">· today {naira(x.mark)}{abroad ? ` (≈ ${local(inLocal(x.mark))})` : ''}</span></summary>
		<dl class="bd">
			<div><dt>Value today</dt><dd>{naira(x.value)}</dd></div>
			<div><dt>Agent 3 % + "omo onile release fee" 2 %</dt><dd>−{naira(fees)}</dd></div>
			{#if x.dues > 0}<div><dt>Estate dues owed</dt><dd>−{naira(x.dues)}</dd></div>{/if}
			{#if x.owedTenants > 0}<div><dt>Owed to old tenants (pay before a sale)</dt><dd>−{naira(x.owedTenants)}</dd></div>{/if}
			{#if unused > 0}<div><dt>Tenants' unused advance</dt><dd>−{naira(unused)}</dd></div>{/if}
			<div class="tot"><dt>You get</dt><dd>{naira(x.mark)}</dd></div>
			<div><dt>You paid, all in</dt><dd>{naira(x.paid)} ({pct(x.gainPct, 1)})</dd></div>
		</dl>
		{#if x.residence && hereNow}<p class="tiny bad">You live here: sell and you are on a friend's floor tonight.</p>{/if}
		{#if x.use === 'mummy'}<p class="tiny bad">Mummy lives here. Selling it under her: +40 pressure.</p>{/if}
		{#if x.use === 'family'}<p class="tiny bad">Uncle Dayo lives here. Selling it under him: +20 pressure.</p>{/if}
		{#if tenants}<p class="tiny muted">The tenants pass to the buyer, with their advance.</p>{/if}
		{#if sellBlock}
			<ActForm type="sellHome" params={{ prop: x.id }} cls="btn sm" label={sellBlock} disabled={true} />
		{:else}
			<ActForm type="sellHome" params={{ prop: x.id }} cls="btn sm" label="Sell · {local(inLocal(x.mark))}" confirmText="Tap again: sell for {local(inLocal(x.mark))}" />
		{/if}
	</details>
</article>

<ShareSheet source={sharing} onclose={() => (sharing = null)} />

<style>
	.shot :global(.facade) { aspect-ratio: 2 / 1; }
	/* desktop: a strip of the street, not a poster (four houses used to make the page 3,000 px tall) */
	@media (min-width: 1000px) { .shot :global(.facade) { aspect-ratio: 2.4 / 1; } }
	.prop { scroll-margin-top: 12px; }
	.prop { min-width: 0; }
	.prop h4 { margin: 0; font: 600 0.9rem var(--font-display); }
	.value { display: flex; flex-direction: column; align-items: flex-end; text-align: right; gap: 1px; }
	.value .money { font: 700 1.05rem var(--font-display); }
	.chip.warn { background: #fef3c7; color: #92400e; }
	.lines { display: grid; gap: 8px; }
	.ln { display: flex; flex-wrap: wrap; gap: 8px 10px; align-items: center; padding: 8px 10px; background: var(--bg-2); border-radius: 12px; }
	.ln > .grow { flex: 1 1 200px; }
	.ln p { margin: 0; }
	.ln .bar { margin-top: 4px; }
	.unit { border: 1px solid var(--line); border-radius: 12px; padding: 6px 8px; background: var(--card); }
	.unit.empty { background: var(--bg-2); border-style: dashed; padding: 8px 10px; }
	.unit summary { display: flex; align-items: center; gap: 8px; cursor: pointer; list-style: none; min-height: 40px; flex-wrap: wrap; }
	.unit summary::-webkit-details-marker { display: none; }
	.who { display: flex; flex-direction: column; min-width: 0; }
	.mood { font-size: 1.3rem; }
	.deck { border-top: 1px solid var(--line); padding-top: 8px; }
	.app { display: flex; gap: 10px; align-items: flex-start; padding: 10px; border-radius: 12px; background: #fffdf5; border: 1px solid #f1e6c0; }
	.terms { border-top: 1px solid var(--line); padding-top: 8px; }
	.form { background: var(--bg-2); border-radius: 12px; padding: 10px; }
	.rule { cursor: pointer; min-height: 34px; display: inline-flex; flex-direction: column; align-items: flex-start; gap: 1px; text-align: left; padding-top: 5px; padding-bottom: 5px; height: auto; }
	.rule span { font: 600 0.78rem var(--font-body, inherit); }
	.rule small { font: 500 0.75rem var(--font-body, inherit); opacity: 0.75; line-height: 1.2; }
	.reveal { background: #fff7ed; border: 1px solid #fdba74; border-radius: 12px; padding: 10px 12px; }
	.rule.on { background: var(--fg); color: #fff; border-color: transparent; }
	.rule:disabled { opacity: 0.45; cursor: not-allowed; }
	.mgrs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.mgr { text-align: left; display: flex; flex-direction: column; gap: 3px; padding: 10px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: var(--fg); font: inherit; cursor: pointer; }
	.mgr.on { border-color: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent); }
	.bayo { border-top: 1px solid var(--line); padding-top: 8px; }
	.wa { background: #0b141a; color: #e9edef; border-radius: 14px; padding: 10px 12px; }
	.wa .bubble { margin-top: 6px; background: #202c33; border-radius: 12px 12px 12px 4px; padding: 8px 10px; font-size: 0.82rem; }
	.found { background: #f6f2e6; border: 1px solid #e5dcc4; border-radius: 12px; padding: 10px 12px; display: grid; gap: 4px; justify-items: start; }
	.sell { border-top: 1px solid var(--line); padding-top: 8px; }
	.sell summary { cursor: pointer; min-height: 36px; display: flex; align-items: center; gap: 6px; }
	.bd { margin: 8px 0; display: grid; gap: 3px; }
	.bd div { display: flex; justify-content: space-between; gap: 10px; font-size: 0.8rem; }
	.bd dt { color: var(--muted); }
	.bd dd { margin: 0; font-variant-numeric: tabular-nums; white-space: nowrap; }
	.bd .tot { border-top: 1px dashed var(--line); padding-top: 4px; font-weight: 700; }
	@media (max-width: 420px) { .mgrs { grid-template-columns: 1fr; } }
</style>
