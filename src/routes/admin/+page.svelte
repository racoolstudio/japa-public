<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	import { BILLBOARD_SLOTS } from '#lib/game/config.ts';
	let { data, form }: PageProps = $props();
	const pct = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)} %`);
	const num = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? '–' : x.toFixed(d));
	const n = (x: number) => Math.round(x).toLocaleString();
	// ad request statuses (the server list is AD_STATUSES in src/lib/server/adRequests.ts); chip look per status
	const AD_STATUS = ['new', 'replied', 'booked', 'declined'] as const;
	const AD_CHIP: Record<string, string> = { new: 'bad', replied: '', booked: 'good', declined: '' };
	const lagos = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' });
	const STEP: Record<string, string> = { job: 'got a job', shift1: 'first full shift', checklist: 'first-minute checklist', passport_ordered: 'passport ordered', passport_ready: 'passport ready', ielts_sat: 'sat the English test', ielts_opened: 'opened the result', plan: 'picked a plan', offer: 'offer received', deposit: 'deposit paid', pof: 'proof of funds in savings', visa_applied: 'visa applied', decision_opened: 'decision landed', refused: 'refused (first)', granted: 'granted', flew: 'flew', landed: 'landed', pay_abroad: 'first pay abroad', graduate: 'graduated abroad', pr: 'permanent residence', citizen: 'citizen', ended: 'came back for good' };
</script>

<div class="wrap page stack" style="padding-top: 24px">
	<div class="row between wrap-row">
		<h1>Admin</h1>
		{#if data.newAds}<a class="chip bad" href="/admin#ad-requests" data-new-ads>{data.newAds} new ad request{data.newAds === 1 ? '' : 's'}</a>{/if}
	</div>
	<nav class="row tabs" aria-label="Admin sections">
		<a class="chip" class:on={data.tab === 'overview'} href="/admin" aria-current={data.tab === 'overview' ? 'page' : undefined}>Overview</a>
		<a class="chip" class:on={data.tab === 'retention'} href="/admin?tab=retention" aria-current={data.tab === 'retention' ? 'page' : undefined} data-tab-retention>Retention</a>
		<!-- PLACE-CHAT-SPEC §7.5: the review page for place-chat reports (the open count is shown there) -->
		<a class="chip" href="/admin/place" data-place-reports>Place chat reports</a>
		<!-- online now, signups, errors, mail, backup, disk, memory, voice storage, billboard money: /admin/health -->
		<a class="chip" href="/admin/health" data-health>Health &amp; money</a>
		<!-- the one moderation queue (chat reports, hide / mute / ban / dismiss, blocked words, undo): /admin/moderation -->
		<a class="chip" href="/admin/moderation" data-moderation>Moderation</a>
		<!-- the announcement banner, maintenance, sign-ups, Google, shift tasks, timed pay events: /admin/controls -->
		<a class="chip" href="/admin/controls" data-controls>Game controls</a>
		<!-- find a player; ban, log out, reset, fix cash, erase: /admin/players -->
		<a class="chip" href="/admin/players" data-players>Players</a>
	</nav>
	{#if data.tab === 'retention'}
		{@const r = data.retention}
		<p class="tiny muted" data-retention>Aggregates only, never per person: a group of fewer than 5 accounts shows "–". Lagos days. Computed {new Date(r.at).toLocaleString('en-GB', { timeZone: 'Africa/Lagos' })}. Per-user rows are kept 13 months, then rolled into daily totals. {r.dataFrom ? `Activity is recorded from ${r.dataFrom}: a rate that needs an earlier day shows "–".` : 'No activity recorded yet.'}</p>
		<div class="card">
			<h3>Daily active accounts</h3>
			<div class="dau">
				{#each r.dau as d (d.day)}<div class="dcol" title="{d.day}: {d.users}"><i style="height: {Math.max(4, (d.users / Math.max(1, ...r.dau.map((x) => x.users))) * 60)}px"></i><span class="tiny muted">{d.day.slice(5)}</span><b class="tiny">{d.users}</b></div>{:else}<p class="tiny muted">No activity recorded yet.</p>{/each}
			</div>
		</div>
		<div class="card">
			<h3>Cohort retention</h3>
			<p class="tiny muted">The share of a signup cohort active N Lagos days later. A cohort shows day N once its newest member is N days old.{r.hiddenSmall ? ` ${r.hiddenSmall} accounts sit in daily cohorts under 5 and are not shown on their own.` : ''}</p>
			{#each [{ label: 'By week (Monday starts)', rows: r.weekly }, { label: 'By day', rows: r.daily }] as t (t.label)}
				<p class="small" style="margin-top: 8px"><b>{t.label}</b></p>
				<table class="table" data-cohorts>
					<thead><tr><th>From</th><th class="num">Size</th><th class="num">D1</th><th class="num">D3</th><th class="num">D7</th><th class="num">D14</th><th class="num">D30</th></tr></thead>
					<tbody>
						{#each t.rows as c (c.from)}
							<tr><td class="small">{c.from}</td><td class="num">{c.size < 5 ? '<5' : c.size}</td><td class="num">{pct(c.d.d1)}</td><td class="num">{pct(c.d.d3)}</td><td class="num">{pct(c.d.d7)}</td><td class="num">{pct(c.d.d14)}</td><td class="num">{pct(c.d.d30)}</td></tr>
						{:else}
							<tr><td colspan="7" class="tiny muted">No signups in the window.</td></tr>
						{/each}
					</tbody>
				</table>
			{/each}
			<div class="grid2" style="margin-top: 8px">
				{#each [{ label: 'By source (last 30 days)', rows: r.bySource }, { label: 'By start (last 30 days)', rows: r.byStart }] as t (t.label)}
					<div>
						<p class="small"><b>{t.label}</b></p>
						<table class="table">
							<thead><tr><th>Group</th><th class="num">Size</th><th class="num">D1</th><th class="num">D7</th></tr></thead>
							<tbody>
								{#each t.rows as g (g.group)}<tr><td class="small">{g.group}</td><td class="num">{g.size}</td><td class="num">{pct(g.d1)}</td><td class="num">{pct(g.d7)}</td></tr>{:else}<tr><td colspan="4" class="tiny muted">No group of 5 or more yet.</td></tr>{/each}
							</tbody>
						</table>
					</div>
				{/each}
			</div>
		</div>
		<div class="card">
			<h3>CURR</h3>
			<p class="tiny muted">Current users: active on a day and on at least one of the 6 days before. CURR: the share of yesterday's current users active again today.</p>
			<table class="table" data-curr>
				<thead><tr><th>Day</th><th class="num">Current the day before</th><th class="num">Back</th><th class="num">CURR</th></tr></thead>
				<tbody>{#each r.curr as c (c.day)}<tr><td class="small">{c.day}</td><td class="num">{c.current}</td><td class="num">{c.back}</td><td class="num">{pct(c.rate)}</td></tr>{/each}</tbody>
			</table>
		</div>
		<div class="card">
			<h3>Sessions, last 7 days</h3>
			<div class="kpi" data-sessions>
				<div class="card"><b>{num(r.sessions.medianSessionMin)}</b><span class="tiny muted">median engaged min per session</span></div>
				<div class="card"><b>{num(r.sessions.medianDayMin)}</b><span class="tiny muted">median engaged min per day</span></div>
				<div class="card"><b>{num(r.sessions.sessionsPerDay, 2)}</b><span class="tiny muted">sessions per player-day</span></div>
			</div>
			<p class="small">{n(r.sessions.playerDays)} player-days. Over 2 hours: <b class:bad={(r.sessions.over2h ?? 0) > 0.05}>{pct(r.sessions.over2h)}</b> (guardrail: 5 % or less). A gap of more than 30 min starts a session; each gap counts at most 5 min, so an idle tab adds nothing.</p>
		</div>
		<div class="card">
			<h3>The arc, lives born in the last 30 days</h3>
			<p class="small">{n(r.funnel.lives)} lives born.</p>
			{#each r.funnel.alarms as a (a)}<p class="small bad">⚠️ {a}</p>{/each}
			<table class="table" data-funnel>
				<thead><tr><th>Step</th><th class="num">Lives</th><th class="num">Share</th><th class="num">Median days</th></tr></thead>
				<tbody>{#each r.funnel.steps as s (s.key)}<tr><td class="small">{STEP[s.key] ?? s.key}</td><td class="num">{s.n}</td><td class="num">{pct(s.share)}</td><td class="num">{num(s.medianDays)}</td></tr>{/each}</tbody>
			</table>
		</div>
		<div class="card">
			<h3>Onboarding, last 7 days</h3>
			<p class="small" data-onboarding>{n(r.onboarding.views)} landing views · {n(r.onboarding.arrivals)} arrivals from shared links · <b>{n(r.onboarding.signups)}</b> lives started (saved accounts) · {n(r.onboarding.firstShift)} finished a first shift · D1 {pct(r.onboarding.d1)}</p>
		</div>
		<div class="card">
			<h3>Guardrails, last 7 days</h3>
			<p class="small" data-guardrails>Casino and JapaBet: {n(r.guardrails.spins)} spins, {n(r.guardrails.bets)} bets, ₦{n(r.guardrails.stakedNaira)} staked{r.guardrails.stakePerDau !== null ? ` (₦${n(r.guardrails.stakePerDau)} per DAU a day: must not rise)` : ''}. Reached the daily cap: <b>{n(r.guardrails.capped)}</b> player-days. Cool-offs: <b>{n(r.guardrails.cooloff)}</b>. Chat reports per 1,000 DAU a day: {num(r.guardrails.reportsPer1000)}. Average DAU {num(r.guardrails.dauAvg)}.</p>
		</div>
		<div class="card">
			<h3>Wrapped counters, the world this week</h3>
			<p class="small">{#each r.wrapped as w, i (w.key)}{i ? ' · ' : ''}{w.key} <b>{n(w.n)}</b>{:else}<span class="tiny muted">Nothing counted yet.</span>{/each}</p>
		</div>
	{:else}
		<div class="kpi">
			<div class="card"><b>{data.stats.players}</b><span class="tiny muted">players</span></div>
			<div class="card"><b>{data.stats.verified}</b><span class="tiny muted">verified</span></div>
			<div class="card"><b>{data.stats.abroad}</b><span class="tiny muted">abroad</span></div>
		</div>
		<form method="POST" action="?/add" use:enhance class="card stack">
			<h3>New billboard</h3>
			{#if form?.error}<p class="bad small">{form.error}</p>{/if}
			<div class="grid2">
				<div><label for="slot">Slot</label><select id="slot" name="slot">{#each Object.keys(BILLBOARD_SLOTS) as k (k)}<option value={k}>{k}</option>{/each}</select></div>
				<div><label for="weeks">Weeks</label><input id="weeks" name="weeks" type="number" min="1" value="1" /></div>
			</div>
			<div><label for="advertiser">Advertiser</label><input id="advertiser" name="advertiser" required /></div>
			<div><label for="headline">Headline (≤{data.headlineMax})</label><input id="headline" name="headline" maxlength={data.headlineMax} required /></div>
			<div><label for="linkUrl">Link</label><input id="linkUrl" name="linkUrl" type="url" required /></div>
			<div><label for="imageUrl">Image URL (square, optional)</label><input id="imageUrl" name="imageUrl" type="url" /></div>
			<button class="btn primary">Publish</button>
		</form>
		<div class="card">
			<h3>Live billboards</h3>
			<div class="scroll">
			<table class="table">
				<thead><tr><th>Slot</th><th>Advertiser</th><th class="num">Views</th><th class="num">Taps</th><th></th></tr></thead>
				<tbody>
					{#each data.billboards as b (b.id)}
						<tr>
							<td class="small">{b.slot}<br /><span class="tiny muted">until {new Date(b.activeUntil).toLocaleDateString()}</span></td>
							<td class="small wrap">{b.advertiser}<br /><span class="tiny muted">{b.headline}</span></td>
							<td class="num">{b.views}</td>
							<td class="num">{b.clicks}</td>
							<td><form method="POST" action="?/remove" use:enhance><input type="hidden" name="id" value={b.id} /><button class="btn sm ghost">✕</button></form></td>
						</tr>
					{/each}
				</tbody>
			</table>
			</div>
		</div>
		<div class="card" id="ad-requests">
			<h3>Ad requests{#if data.newAds}{' '}<span class="chip bad" data-new-count>{data.newAds} new</span>{/if}</h3>
			<p class="tiny muted">Newest first. "Reply by email" opens your mail app with their address filled in; then mark where it stands.</p>
			{#if form?.adError}<p class="bad small" role="alert" data-ad-error>{form.adError}</p>{/if}
			{#each data.requests as r (r.id)}
				<div class="item" data-ad={r.id} data-ad-status={r.status}>
					<div class="grow">
						<p><b>{r.business}</b> <span class="chip {AD_CHIP[r.status]}" data-ad-chip>{r.status}</span></p>
						<p class="tiny muted">{r.email} · {r.slotName} · {lagos(r.createdAt)}</p>
						{#if r.message}<p class="tiny">{r.message}</p>{/if}
						<div class="row wrap-row" style="margin-top: 6px">
							<a class="btn sm primary" href={r.mailto} data-ad-reply>Reply by email</a>
							{#each AD_STATUS as s (s)}
								{#if s !== r.status}
									<form method="POST" action="?/adStatus" use:enhance><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value={s} /><button class="btn sm ghost" data-ad-set={s}>Mark {s}</button></form>
								{/if}
							{/each}
						</div>
					</div>
				</div>
			{:else}
				<p class="tiny muted">None yet.</p>
			{/each}
		</div>
		<div class="card">
			<h3>Chat reports</h3>
			{#each data.chatReports as r (r.id)}
				<div class="item">
					<div class="grow">
						<p><b>@{r.target ?? `#${r.targetId}`}</b> <span class="tiny muted">by @{r.reporter ?? `#${r.reporterId}`} · {r.reason} · {new Date(r.at).toLocaleString()}{r.channel ? ` · ${r.channel}` : ''}</span></p>
						{#if r.body}
							<p class="tiny muted">“{r.body}” <span class="tiny">· written by <b>@{r.author ?? '?'}</b></span></p>
							{#if r.byTarget === 0}<p class="tiny bad">⚠️ This message is not by @{r.target ?? `#${r.targetId}`}. Do not act on it against them.</p>{/if}
						{/if}
					</div>
				</div>
			{:else}
				<p class="tiny muted">None yet.</p>
			{/each}
		</div>
	{/if}
</div>

<style>
	.tabs { gap: 6px; }
	.tabs a { text-decoration: none; color: var(--fg); }
	.tabs a.on { background: var(--fg); color: var(--bg); }
	.dau { display: flex; gap: 6px; align-items: flex-end; overflow-x: auto; padding-bottom: 4px; }
	.dau .dcol { display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 2px; min-width: 34px; min-height: 96px; }
	.dau .dcol i { display: block; width: 18px; background: var(--accent); border-radius: 4px 4px 0 0; }
	.table td.small, .table td.num { white-space: nowrap; }
	/* a wide table scrolls inside its card instead of pushing the page sideways on a phone */
	.scroll { overflow-x: auto; }
	/* a long advertiser name wraps instead of widening the table past a phone */
	.table td.small.wrap { white-space: normal; overflow-wrap: anywhere; }
</style>
