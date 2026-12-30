<script lang="ts">
	import type { PageProps } from './$types';
	import Spark from '#lib/components/houses/Spark.svelte';
	import { CASINO, GAMBLE, TRUST_PROMISE } from '#lib/game/config.ts';
	import { STORED_IN } from '#lib/game/legal.ts';
	let { data }: PageProps = $props();
	const n = (x: number) => Math.round(x).toLocaleString();
	// big naira totals fit a phone-width tile as 58.4bn / 11.7m; the exact figure sits in the tooltip
	const KIND_NAME: Record<string, string> = { refused: 'refusals', granted: 'visas', scammed: 'scams', deported: 'deportations', turnedBack: 'turn-backs', landed: 'landings', fx: 'FX shocks', forbes: 'Forbes', room: 'rooms', score: 'scores', keys: 'keys', quit: 'quit notices', bayo: 'Uncle Bayo audits', fork: 'japa-or-landlord', sign: 'NOT FOR SALE signs' };
	const hz = $derived(data.houses);
	const pct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} %`;
	const ngn = (minor: number) => `₦${n(minor / 100)}`;
	const CC_FLAG: Record<string, string> = { ng: '🇳🇬', gh: '🇬🇭', ke: '🇰🇪', za: '🇿🇦' };
	const big = (x: number) => (Math.abs(x) >= 1e9 ? `${(x / 1e9).toFixed(1)}bn` : Math.abs(x) >= 1e7 ? `${(x / 1e6).toFixed(1)}m` : n(x));
	// Place chats (PLACE-CHAT-SPEC §9.1, §9.5). The server's country is STORED_IN in legal.ts: set it for your own deployment.
	// The hosting company keeps no backups or snapshots of the server (owner, 13 Oct 2026), so "never in our backups" holds.
	const LAWFUL = [
		{ purpose: 'Running place chats', data: 'What you type (and voice-note captions), your handle, the place, the time', basis: 'Contract: it is part of the game you asked for', kept: '24 hours' },
		{ purpose: 'Voice notes', data: 'The recording (a voice is personal data, though we never use it to identify anyone)', basis: 'Your consent: the switch, with the notice shown when you turn it on. Turning it off withdraws it and deletes your live voice notes', kept: '24 hours' },
		{ purpose: 'Keeping players safe: reports, held copies, bans, the moderators’ log', data: 'The reported message and the messages around it, who reported, what we decided', basis: 'Legitimate interests (a safe game, especially for anyone under 18 who gets in), and legal obligation where online safety law requires it', kept: 'Held copy 14 days (30 for a child’s safety); case summary 180 days; bans and the log with your account' },
		{ purpose: 'Legal holds and requests from the police', data: 'The held copy and its case', basis: 'Legal obligation', kept: 'As the law requires, at most 365 days unless a court says otherwise' },
		{ purpose: 'Limits against abuse (reading, listening, posting)', data: 'Counters in the server’s memory, never on disk', basis: 'Legitimate interests', kept: 'Until the next hour, day or restart' },
		{ purpose: 'Appeals, and requests to see or delete your data', data: 'Your email to support@japa.example (it passes through our email provider)', basis: 'Legal obligation (the complaints duty; your data rights)', kept: 'As long as needed to answer' }
	] as const;
</script>

<div class="wrap page stack" style="padding-top: 24px">
	<a href="/" class="muted small back">← Japa</a>
	<h1>The economy, in public</h1>
	<p class="muted small">Every number here is computed from the database when you load the page. Nothing is typed in by hand. The server decides every outcome; the client only sends intents, so there is no "edit your balance" bug to find.</p>
	<div class="kpi">
		<div class="card"><b title="₦{n(data.eco.supplyNaira)}">₦{big(data.eco.supplyNaira)}</b><span class="tiny muted">money in circulation</span></div>
		<div class="card"><b title="₦{n(data.eco.sentHome)}">₦{big(data.eco.sentHome)}</b><span class="tiny muted">sent home, all time</span></div>
		<div class="card"><b>{n(data.eco.abroad)}</b><span class="tiny muted">living abroad</span></div>
	</div>
	<div class="kpi">
		<div class="card"><b>{n(data.eco.cars)}</b><span class="tiny muted">cars on the road</span></div>
		<div class="card"><b>{n(data.eco.businesses)}</b><span class="tiny muted">businesses</span></div>
		<div class="card"><b>{n(data.eco.married)}</b><span class="tiny muted">weddings</span></div>
	</div>
	<div class="kpi">
		<div class="card"><b title="₦{n(data.eco.taxNaira)}">₦{big(data.eco.taxNaira)}</b><span class="tiny muted">income tax collected, all time</span></div>
		<div class="card"><b>{n(data.eco.players)}</b><span class="tiny muted">lives started</span></div>
		<div class="card"><b>{n(data.eco.verified)}</b><span class="tiny muted">verified players</span></div>
	</div>
	<!-- Wave 0.6 (ROADMAP Addendum): the trust promise; Wave 0.4: the week's counts, exact here (the landing hides them under 50) -->
	<div class="card promise" data-trust-promise>
		<h3>Our promise</h3>
		<ul>{#each TRUST_PROMISE as line (line)}<li>✓ {line}</li>{/each}</ul>
		<p class="tiny muted">The casino and JapaBet are 18+, with stakes up to ₦{n(CASINO.maxStake / 100)}, at most ₦{n(GAMBLE.dailyLossCap / 100)} down a day across both, and a {Math.round(GAMBLE.coolOffMs / 60_000)}-minute pause after {GAMBLE.coolOffAfter} losses in a row. Nothing in Japa is for sale and nothing pays out in real money.</p>
	</div>
	<p class="small" data-eco-week>This week: <b>{n(data.week.lives)}</b> lives started and <b>{n(data.week.letters)}</b> embassy letters (grants and refusals). Exact counts; the front page shows a count only at 50 or more.</p>
	<p class="fx">Today: £1 = <b>₦{n(data.fx.GBP)}</b> · C$1 = <b>₦{n(data.fx.CAD)}</b> · $1 = <b>₦{n(data.fx.USD)}</b>. Weakens 0.25 % a day, compounding.</p>
	<!-- Japa Houses (PROPERTY-SPEC §6): homes and lets by city, the index in naira and in pounds, the week in notices -->
	<div class="card stack" style="gap: 10px" id="houses" data-eco-houses>
		<h3>🔑 Houses</h3>
		<div class="kpi">
			{#each hz.cities as c (c.city)}
				<div class="card"><b>{n(c.homes)}</b><span class="tiny muted">homes owned in {c.name}{c.unitsLet ? ` · ${n(c.unitsLet)} let` : ''}</span></div>
			{/each}
		</div>
		<p class="small">Mummy houses: <b>{n(hz.mummyHouses)}</b>. This week: <b>{n(hz.week.quitReceived)}</b> quit notices received, <b>{n(hz.week.quitServed)}</b> served by players-turned-landlords, <b>{n(hz.week.evicted)}</b> evictions, <b>{n(hz.week.bought)}</b> houses bought, <b>{n(hz.week.sold)}</b> sold, <b>{n(hz.week.letStart)}</b> new tenancies, <b>{n(hz.week.audits)}</b> Uncle Bayo audits.</p>
		<div class="cities">
			{#each hz.cities as c (c.city)}
				<div class="city">
					<p class="small"><b>{c.name}</b> <span class="tiny {c.news.weekChange >= 0 ? 'good' : 'bad'}">{pct(c.news.weekChange)} this week in naira</span></p>
					<Spark naira={c.news.points.map((x) => x.index / (c.news.points[0]?.index || 1))} pounds={c.news.points.map((x) => x.inPounds)} height={44} label="{c.name} house prices over 8 weeks, in naira and in pounds" />
					{#each [...c.news.headlines].reverse().slice(0, 2) as h (h.week)}<p class="tiny muted">{h.size >= 0 ? '▲' : '▼'} {h.text}</p>{/each}
				</div>
			{/each}
		</div>
		<p class="tiny muted">Solid: the price index in naira. Dashed: the same house in pounds. Up in naira, flat in pounds: a monument, not an investment. Average market rent a week: a room {ngn(hz.marketRent.compound)}, a self-con {ngn(hz.marketRent.selfcon)}, a flat {ngn(hz.marketRent.flat)}. Prices up, rents flat.</p>
	</div>
	<div class="card">
		<h3>Rich List, verified only</h3>
		<table class="table">
			<thead><tr><th>#</th><th>Player</th><th class="num">Score</th></tr></thead>
			<tbody>
				{#each data.eco.top as r, i (r.handle)}
					<tr><td class="muted">{i + 1}</td><td><a href="/u/{r.handle}">@{r.handle}</a> <span class="tiny muted">{r.city}</span></td><td class="num">{r.score.toLocaleString()}</td></tr>
				{:else}
					<tr><td colspan="3" class="tiny muted">No verified players yet.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	<div class="card" id="shares">
		<h3>Shares this week</h3>
		<p class="small">
			<b>{n(data.shares.shares)}</b> cards and links shared ({n(data.shares.story)} stories · {n(data.shares.post)} posts · {n(data.shares.link)} links){#if data.shares.byKind.length}: {data.shares.byKind.map((k) => `${KIND_NAME[k.kind] ?? k.kind} ${n(k.n)}`).join(' · ')}{/if}.
			<b>{n(data.shares.arrivals)}</b> visits came in from a shared link{data.shares.shares > 0 ? ` (${(data.shares.arrivals / data.shares.shares).toFixed(2)} per share)` : ''}.
		</p>
		<p class="small" style="margin-top: 6px">
			<a href="/score">Japa score</a> quiz: {n(data.shares.quizStarted)} started, <b>{n(data.shares.quizDone)}</b> finished{data.shares.quizDone ? ` (${Object.entries(data.shares.quizByCountry).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${CC_FLAG[c] ?? c} ${n(v)}`).join(' · ')})` : ''}, {n(data.shares.quizSignups)} went on to start a life.
		</p>
		<p class="tiny muted" style="margin-top: 6px">Anonymous counters: no names, no cookies, no IPs stored. Last 7 days, Lagos time.</p>
	</div>
	<!-- Wave 0.1 (ROADMAP §4): every table that records play, in plain words (there is no separate privacy page yet) -->
	<div class="card" id="what-we-count" data-what-we-count>
		<h3>What Japa records about play</h3>
		<ul class="small counted">
			<li><b>Days you played</b>: for each day, when you first and last played, how many actions, how many sessions and roughly how many minutes (an idle tab does not count). It tells us whether people come back.</li>
			<li><b>Steps of a life</b>: the first time each life reaches a step (a job, the passport, the visa, landing) and when. It shows where the story loses people.</li>
			<li><b>Your year in numbers</b>: shifts, plates, owambes, black tax paid or refused, refusals by reason. For the year-end recap.</li>
			<li><b>Anonymous counters</b>: shares, quiz runs, arrivals from shared links, trips, casino spins. No names, no accounts.</li>
			<!-- PLACE-CHAT-SPEC §9.1 (the notice) and §9.5 (why we may). A material change here raises PLACE_CHAT.noticeVersion. -->
			<li id="place-chats" data-place-notice>
				<b>Place chats and voice notes</b>: every building, except homes, has a chat for the people there. What you say in it, typed or as a voice note, can be read or heard by anyone who comes to that place in the next 24 hours, and is then deleted. It is never in our backups. Only players who said they are 18 or over can read it, and on japa.example only with a checked email. Voice notes are for players who have also checked their email and whose account is a day old, and stay off until you turn them on; turning them off deletes your voice notes from the last 24 hours. A voice note is stored encrypted on our server in {STORED_IN}, and only players at that place can play it. We do not transcribe voice notes, analyse them or recognise voices. We don't sell or give place-chat messages or voice notes to anyone. They pass through Cloudflare, our network provider, which doesn't keep them. We hand a reported one to the police only when the law requires it. You can delete your own messages and voice notes at any time. If someone reports one, a copy of it, with the messages just before and after it, is kept for up to 14 days (30 for a report about a child's safety) so a moderator can check it, then deleted, unless the law requires us to keep it for the police. We keep a note of who reported whom and what we decided, without the message, for 180 days. Bans and the moderators' log (which account, which action, when; never the message) are kept with your account. Why we may: running the chat is part of the game you asked for; voice notes rest on your consent (the switch); reports, held copies and bans rest on keeping players safe and on what the law requires. To see or delete what we hold about you, or to appeal a decision, email <a href="mailto:support@japa.example">support@japa.example</a>.
				<details class="why" data-lawful-basis>
					<summary>What we use, why we may, and how long we keep it</summary>
					<dl>
						{#each LAWFUL as row (row.purpose)}
							<div>
								<dt>{row.purpose}</dt>
								<dd><span class="muted">What:</span> {row.data}</dd>
								<dd><span class="muted">Why we may:</span> {row.basis}</dd>
								<dd><span class="muted">Kept:</span> {row.kept}</dd>
							</div>
						{/each}
					</dl>
					<p class="tiny muted">Stored on our server in {STORED_IN}. If you are thinking of hurting yourself, or a child is at risk: <a href="/safety">where to get help</a>.</p>
				</details>
			</li>
		</ul>
		<p class="tiny muted">No IP addresses are stored and there are no third-party trackers. Nobody sees these per person: the team sees totals only. Per-player rows are kept 13 months, then folded into daily totals. Your birth year is never stored, only whether you are 18 yet. Anyone who can play your voice note can keep a copy. Your handle is made up; your voice is not.</p>
	</div>
	<div class="card">
		<h3>Ads</h3>
		<p class="small">{data.eco.ads.live} boards live · {n(data.eco.ads.views)} views · {n(data.eco.ads.clicks)} taps. {n(data.eco.players)} players, {n(data.eco.verified)} verified. <a href="/advertise">Rate card</a>.</p>
	</div>
</div>

<style>
	.back { min-width: var(--tap); } /* "← Japa" is narrower than a thumb on its own */
	.cities { display: grid; gap: 10px; }
	@media (min-width: 640px) { .cities { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
	.city { background: var(--bg-2); border-radius: 12px; padding: 8px 10px; display: grid; gap: 4px; min-width: 0; }
	.city p { margin: 0; }
	.promise ul { list-style: none; margin: 6px 0; padding: 0; display: grid; gap: 2px; }
	.counted { margin: 6px 0; padding-left: 18px; display: grid; gap: 4px; }
	.why { margin-top: 6px; }
	.why summary { cursor: pointer; font-weight: 600; min-height: var(--tap); display: flex; align-items: center; }
	.why dl { margin: 4px 0 6px; display: grid; gap: 8px; }
	.why dt { font-weight: 600; }
	.why dd { margin: 0; }
	#place-chats { scroll-margin-top: 16px; overflow-wrap: anywhere; }
</style>
