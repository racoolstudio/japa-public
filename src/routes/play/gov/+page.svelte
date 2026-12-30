<script lang="ts">
	import type { PageProps } from './$types';
	import { enhance } from '$app/forms';
	import { DAY, GOV, LAGOS_UTC_OFFSET_MS, POLICIES, PORTFOLIOS, WEEK_MS } from '#lib/game/config.ts';
	import { fmtMoney as rawMoney, fromNaira } from '#lib/game/engine.ts';
	import { showCash } from '#lib/game/origins.ts';
	let { data }: PageProps = $props();
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? data.player.origin : 'NG');
	const p = $derived(data.player);
	const total = $derived(data.gov.candidates.reduce((a, c) => a + c.votes, 0));
	// the game week ends at Saturday 00:00 Lagos (same formula as lagosWeek); show the Friday it closes on
	const closes = $derived(new Date((data.gov.week + 1) * WEEK_MS - LAGOS_UTC_OFFSET_MS - 5 * DAY - 1).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' }));
</script>

<div class="stack">
	<h1 class="sr-only">State House</h1>
	<div class="card accent stack" style="gap: 6px">
		<h2>🏛️ State House</h2>
		{#if data.gov.governor}
			<p class="small"><b>Governor @{data.gov.governor.handle}</b> won last week with {data.gov.governor.votes} vote{data.gov.governor.votes === 1 ? '' : 's'}. Promised: "{data.gov.governor.manifesto}"</p>
		{:else}
			<p class="small muted">No sitting governor. The seat is empty, the budget is missing, and the road is still bad.</p>
		{/if}
		<p class="tiny muted">Votes close {closes} at midnight, Lagos time. You need at least one vote that is not your own. Winner collects {fmtMoney(fromNaira(GOV.stipend, p.currency, data.view.now), p.currency)} a week and a title nobody can take away.</p>
	</div>

	<div class="card stack" style="gap: 8px">
		<h3>🗳️ This week's ballot</h3>
		{#each data.gov.candidates as c (c.id)}
			<div class="item">
				<div class="grow">
					<p><b>@{c.handle}</b> <span class="tiny muted">{c.votes} vote{c.votes === 1 ? '' : 's'}{total ? ` · ${Math.round((c.votes / total) * 100)}%` : ''}</span></p>
					<p class="tiny muted">"{c.manifesto}"</p>
					<div class="bar good" style="margin-top: 4px"><i style="width: {total ? (c.votes / total) * 100 : 0}%"></i></div>
				</div>
				{#if c.playerId === p.id}
					<span class="chip">You</span>
				{:else}
					<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="govVote" /><input type="hidden" name="candidate" value={c.id} /><button class="btn sm {data.gov.myVote === c.id ? 'on' : 'primary'}">{data.gov.myVote === c.id ? 'Voted' : 'Vote'}</button></form>
				{/if}
			</div>
		{:else}
			<p class="tiny muted">Nobody is running. Lagos is ungoverned, which is to say, normal.</p>
		{/each}
	</div>

	<div class="card stack" style="gap: 8px">
		<h3>📜 Law of the week</h3>
		{#if data.policy}
			<p class="small">{data.policy.banner}. Signed by Governor @{data.policy.handle}.</p>
		{:else}
			<p class="tiny muted">No executive order this week. The governor is "consulting".</p>
		{/if}
		{#if data.gov.governor && data.gov.governor.handle.toLowerCase() === p.handle.toLowerCase()}
			<p class="tiny muted">Your Excellency, pick one. It applies to everyone in Lagos until Saturday.</p>
			<div class="list">
				{#each Object.entries(POLICIES) as [key, pol] (key)}
					<div class="item">
						<div class="grow"><p><b>{pol.name}</b></p><p class="tiny muted">{pol.blurb}</p></div>
						<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="policy" /><input type="hidden" name="policy" value={key} /><button class="btn sm {data.policy?.key === key ? 'on' : 'primary'}">{data.policy?.key === key ? 'In force' : 'Sign'}</button></form>
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<div class="card stack" style="gap: 8px">
		<h3>🏛️ The cabinet</h3>
		{#each Object.entries(PORTFOLIOS) as [key, pf] (key)}
			{@const holder = data.cabinet.find((c) => c.portfolio === key)}
			<div class="item">
				<div class="grow"><p class="small"><b>{pf.emoji} {pf.name}</b></p><p class="tiny muted">{holder ? `@${holder.handle}` : 'vacant'}</p></div>
				{#if data.gov.governor && data.gov.governor.handle.toLowerCase() === p.handle.toLowerCase()}
					<form method="POST" action="?/social" use:enhance class="row" style="gap: 6px"><input type="hidden" name="kind" value="appoint" /><input type="hidden" name="portfolio" value={key} /><input name="handle" placeholder="@handle" aria-label="Handle to appoint as {pf.name}" required style="max-width: 120px" /><button class="btn sm">Appoint</button></form>
				{/if}
			</div>
		{/each}
	</div>

	{#if p.phase === 'ng'}
		<div class="card stack" style="gap: 8px">
			<h3>📣 Run for governor</h3>
			{#if data.gov.running}
				<p class="tiny good">You are on the ballot. Go and campaign in the gist.</p>
			{:else}
				<p class="tiny muted">Nomination form: {fmtMoney(fromNaira(GOV.runFee, p.currency, data.view.now), p.currency)}. One manifesto, 140 characters. "Light and roads" is taken.</p>
				<form method="POST" action="?/social" use:enhance class="stack" style="gap: 6px">
					<input type="hidden" name="kind" value="govRun" />
					<input name="manifesto" maxlength="140" placeholder="Your manifesto" aria-label="Your manifesto, up to 140 characters" required />
					<button class="btn primary">Pay and run</button>
				</form>
			{/if}
		</div>
	{/if}
</div>
