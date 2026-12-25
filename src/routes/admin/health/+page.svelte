<script lang="ts">
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const h = $derived(data.health);

	type Tone = 'ok' | 'warn' | 'bad' | 'info';
	const WORD: Record<Tone, string> = { ok: 'OK', warn: 'Check', bad: 'Problem', info: '' };
	const n = (x: number) => Math.round(x).toLocaleString('en-GB');
	const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)} %`);
	const naira = (x: number) => `₦${Math.round(x).toLocaleString('en-GB')}`;
	const mb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${(b / 1024 ** 2).toFixed(b >= 100 * 1024 ** 2 ? 0 : 1)} MB`);
	const lagos = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' });
	const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short' });
	const ago = (hours: number) => (hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min ago` : hours < 48 ? `${Math.round(hours)} h ago` : `${Math.round(hours / 24)} days ago`);
	const worst = (...t: Tone[]): Tone => (t.includes('bad') ? 'bad' : t.includes('warn') ? 'warn' : t.includes('ok') ? 'ok' : 'info');

	const errTone = $derived<Tone>(h.errors24h === 0 ? 'ok' : h.errors24h < 10 ? 'warn' : 'bad');
	const backupTone = $derived<Tone>(h.backup.state === 'ok' ? 'ok' : h.backup.state === 'failed' ? 'bad' : 'warn');
	const diskTone = $derived<Tone>(!h.disk ? 'info' : h.disk.freeShare < 0.1 || h.disk.free < 5 * 1024 ** 3 ? 'bad' : h.disk.freeShare < 0.2 || h.disk.free < 10 * 1024 ** 3 ? 'warn' : 'ok');
	const mailTone = $derived<Tone>(h.mail24h.failed === 0 ? 'ok' : h.mail24h.failed < 5 ? 'warn' : 'bad');
	const heapShare = $derived(h.machine.heapUsed / h.machine.heapLimit);
	const boxShare = $derived(h.machine.container ? h.machine.container.used / h.machine.container.limit : null);
	const memTone = $derived<Tone>(worst(heapShare >= 0.85 ? 'bad' : heapShare >= 0.7 ? 'warn' : 'ok', boxShare === null ? 'info' : boxShare >= 0.9 ? 'bad' : boxShare >= 0.75 ? 'warn' : 'ok'));
	const loopTone = $derived<Tone>(!h.machine.measured ? 'info' : h.machine.lagMs >= 100 ? 'bad' : h.machine.lagMs >= 20 ? 'warn' : 'ok');
	const voiceShare = $derived(h.voice ? h.voice.liveBytes / h.voice.liveMax : 0);
	const voiceTone = $derived<Tone>(!h.voice ? 'info' : voiceShare >= 0.9 ? 'bad' : voiceShare >= 0.7 ? 'warn' : 'ok');
	const maxSignups = $derived(Math.max(1, ...h.signups.map((d) => d.n)));
	const signups14 = $derived(h.signups.reduce((a, d) => a + d.n, 0));
	const m = $derived(h.money);
</script>

<svelte:head><title>Health and money · Japa admin</title></svelte:head>

{#snippet tile(label: string, value: string, tone: Tone, hint: string, key: string)}
	<div class="card tile {tone}" data-tile={key}>
		<span class="tiny muted">{label}</span>
		<b>{value}</b>
		{#if WORD[tone]}<span class="tone tiny">{tone === 'ok' ? '✓' : '!'} {WORD[tone]}</span>{/if}
		<span class="tiny muted hint">{hint}</span>
	</div>
{/snippet}

<div class="wrap page stack" style="max-width: 760px; padding-top: 24px">
	<a href="/admin" class="muted small back" data-back-admin>← Admin</a>
	<div class="row between wrap-row">
		<h1>Health &amp; money</h1>
		{#if data.newAds}<a class="chip bad" href="/admin#ad-requests" data-new-ads>{data.newAds} new ad request{data.newAds === 1 ? '' : 's'}</a>{/if}
	</div>
	<p class="tiny muted" data-health-time>Gathered {lagos(h.at)} (Lagos time), at most every 10 seconds. <a href="/admin/health">Refresh</a></p>

	<h2>Is everything all right?</h2>
	<div class="tiles">
		{@render tile('Online now', n(h.online), 'info', 'Logged-in players active in the last 5 minutes, each counted once. Visitors without an account are not counted, and a player reading without a tap for 5 minutes drops off.', 'online')}
		{@render tile('Server errors, 24 h', n(h.errors24h), errTone, 'Unexpected errors (the "Something broke" page). Counted since this version went live; the log has the details.', 'errors')}
		{@render tile(
			'Last nightly backup',
			h.backup.state === 'missing' ? 'No report yet' : h.backup.state === 'unreadable' ? 'Unreadable' : h.backup.ageHours === null ? '–' : ago(h.backup.ageHours),
			backupTone,
			h.backup.state === 'ok'
				? `${lagos(h.backup.time!)}${h.backup.users !== null ? `, ${n(h.backup.users)} accounts` : ''}${h.backup.size !== null ? `, ${typeof h.backup.size === 'number' ? mb(h.backup.size) : h.backup.size}` : ''}`
				: h.backup.state === 'failed'
					? `The last run FAILED${h.backup.time ? ` (${lagos(h.backup.time)})` : ''}. Read /var/log/japa-backup.log on the server.`
					: h.backup.state === 'old'
						? `Older than ${data.backupStaleHours} hours (${lagos(h.backup.time!)}). The nightly job may not be running.`
						: h.backup.state === 'unreadable'
							? 'data/backup-status.json is not what the backup script writes.'
							: 'The server still runs the old backup script: reinstall it once (docs/HOSTING.md, "Backups").',
			'backup'
		)}
		{@render tile('Disk free', h.disk ? mb(h.disk.free) : 'Unknown', diskTone, h.disk ? `${pct(h.disk.freeShare)} of ${mb(h.disk.total)} on the data volume. Voice notes stop below 5 GB.` : 'The system would not say.', 'disk')}
		{@render tile('Emails sent, 24 h', n(h.mail24h.sent), 'info', `${n(h.mail7d.sent)} in 7 days.${h.mail24h.logged ? ` ${n(h.mail24h.logged)} only written to the log (development).` : ''}${h.mail24h.held ? ` ${n(h.mail24h.held)} held by the daily caps.` : ''}`, 'mail-sent')}
		{@render tile('Emails failed, 24 h', n(h.mail24h.failed), mailTone, `${n(h.mail7d.failed)} in 7 days. Provider refused, no key, timeout or a bad address. Caps are counted apart.`, 'mail-failed')}
		{@render tile(
			'Memory',
			h.machine.container ? `${mb(h.machine.container.used)} of ${mb(h.machine.container.limit)}` : mb(h.machine.rss),
			memTone,
			`Game heap ${mb(h.machine.heapUsed)} of ${mb(h.machine.heapLimit)} (${pct(heapShare)}). Up ${h.machine.uptimeHours < 48 ? `${h.machine.uptimeHours.toFixed(1)} h` : `${(h.machine.uptimeHours / 24).toFixed(1)} days`}.`,
			'memory'
		)}
		{@render tile(
			'Event-loop lag',
			h.machine.measured ? `${Math.round(h.machine.lagMs)} ms` : 'Not measured',
			loopTone,
			h.machine.measured ? `How late the server runs its own timer; busy ${pct(h.machine.busy)}. Over 100 ms and it starts turning visitors away.` : 'The load timer runs only in production.',
			'loop'
		)}
		{@render tile(
			'Voice notes stored',
			h.voice ? mb(h.voice.liveBytes) : 'Unknown',
			voiceTone,
			h.voice ? `${n(h.voice.notes)} notes (24 hours each), ${pct(voiceShare)} of the ${mb(h.voice.liveMax)} cap${h.voice.heldBytes ? `; ${mb(h.voice.heldBytes)} held for reports` : ''}.` : 'The place store could not be read.',
			'voice'
		)}
	</div>

	<h2>Who is joining</h2>
	<div class="card">
		<h3>Signups per day, last 14 days</h3>
		<p class="tiny muted">Lagos days, accounts created that day. <b>{n(signups14)}</b> in 14 days.</p>
		<div class="sbars" role="img" aria-label="Signups per day: {h.signups.map((d) => `${d.day} ${d.n}`).join(', ')}" data-signups>
			{#each h.signups as d (d.day)}
				<div class="scol" title="{d.day}: {d.n}">
					<b class="tiny">{d.n}</b>
					<i style="height: {d.n === 0 ? 2 : Math.max(4, (d.n / maxSignups) * 72)}px"></i>
					<span class="tiny muted">{d.day.slice(8)}</span>
				</div>
			{/each}
		</div>
		<p class="tiny muted">Days shown by day of the month; the last bar is today.</p>
	</div>
	<div class="tiles two">
		{@render tile('Verified, all accounts', pct(h.verified.share), 'info', `${n(h.verified.verified)} of ${n(h.verified.total)} accounts have proven their email.`, 'verified')}
		{@render tile('Verified, new in 14 days', pct(h.verified.recentShare), 'info', `${n(h.verified.recentVerified)} of ${n(h.verified.recentTotal)} accounts made in the last 14 days.`, 'verified-new')}
	</div>

	<h2>Billboard money</h2>
	<p class="tiny muted">The game records no payments. "Booked" is each board's slot price from /advertise times the weeks it was scheduled for: what you agreed, not what has arrived.</p>
	<div class="tiles">
		{@render tile('Live billboards', n(m.active), 'info', `${n(m.everBoards)} ever scheduled.`, 'boards')}
		{@render tile('Worth a week', naira(m.weeklyNaira), 'info', 'List price a week of the boards live now, added up.', 'weekly')}
		{@render tile('Booked, all time', naira(m.bookedNaira), 'info', 'Price times weeks, every board ever scheduled.', 'booked-total')}
		{@render tile('Views and taps, live', `${n(m.views)} / ${n(m.clicks)}`, 'info', 'Views and taps of the boards live now.', 'board-views')}
	</div>
	<div class="card">
		<h3>Live boards</h3>
		<div class="scroll"><table class="table">
			<thead><tr><th>Board</th><th class="num">Per week</th><th class="num">Views</th><th class="num">Taps</th><th>Ends</th></tr></thead>
			<tbody>
				{#each m.live as b (b.id)}
					<tr><td class="small wrap">{b.slotName}<br /><span class="tiny muted">{b.advertiser}</span></td><td class="num">{naira(b.priceNaira)}</td><td class="num">{n(b.views)}</td><td class="num">{n(b.clicks)}</td><td class="small">{day(b.until)}</td></tr>
				{:else}
					<tr><td colspan="5" class="tiny muted">No board is live. Add one on the Overview tab.</td></tr>
				{/each}
			</tbody>
		</table></div>
	</div>
	<div class="card" data-ad-pipeline>
		<h3>Ad requests</h3>
		<p class="small"><a href="/admin#ad-requests">{n(m.requests.new)} new</a> · {n(m.requests.replied)} replied · {n(m.requests.booked)} booked · {n(m.requests.declined)} declined</p>
	</div>
</div>

<style>
	h2 { font-size: 1.05rem; margin: 8px 0 0; }
	.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
	.tiles.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	@media (min-width: 640px) {
		.tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
	}
	.tile { display: flex; flex-direction: column; gap: 2px; padding: 12px; }
	.tile b { font-family: var(--font-display); font-size: 1.35rem; line-height: 1.2; overflow-wrap: anywhere; }
	.tile .hint { margin-top: 2px; overflow-wrap: anywhere; }
	.tile .tone { font-weight: 700; }
	.tile.ok .tone { color: var(--good); }
	.tile.warn { border-color: color-mix(in srgb, #b26a00 60%, var(--line)); }
	.tile.warn .tone { color: #8a5200; }
	.tile.bad { border-color: color-mix(in srgb, var(--bad) 60%, var(--line)); background: color-mix(in srgb, var(--bad) 8%, var(--card)); }
	.tile.bad .tone { color: var(--bad); }
	/* not .bar: app.css has a global .bar (a thin progress track) that would squash these columns */
	.sbars { display: flex; gap: 4px; align-items: flex-end; min-height: 110px; padding: 4px 0; }
	.scol { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 2px; }
	.scol i { display: block; width: 100%; max-width: 22px; background: var(--accent); border-radius: 4px 4px 0 0; }
	.scroll { overflow-x: auto; }
	.table td.small, .table td.num { white-space: nowrap; }
	/* a long board or advertiser name wraps instead of pushing the table past a phone */
	.table td.small.wrap { white-space: normal; overflow-wrap: anywhere; }
</style>
