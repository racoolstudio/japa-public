<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';
	import NoticeBanner from '#lib/components/NoticeBanner.svelte';
	import { TONES, TONE_LABEL, fmtMult, lagosStamp, spanWords } from '#lib/gameControls.ts';

	let { data, form }: PageProps = $props();
	/** the answer of the last form, only in the card it belongs to */
	const msg = (which: string) => (form?.which === which ? (form as { which: string; ok?: string; error?: string }) : null);

	let annText = $state('');
	const annLeft = $derived(data.limits.announceMax - Array.from(annText).length);
	const STATE_WORDS = { live: 'On the air now', scheduled: 'Scheduled', ended: 'Ended' } as const;
	const EVENT_WORDS = { live: 'Live now', upcoming: 'Coming up', ended: 'Over', cancelled: 'Cancelled' } as const;
	const preview = $derived(data.announcement ? { announcement: { id: data.announcement.id, text: data.announcement.text, link: data.announcement.link, tone: data.announcement.tone }, event: null } : null);
	const ACTION_WORDS: Record<string, string> = { announcement: 'Announcement', maintenance: 'Maintenance', signups: 'Sign-ups', google: 'Google sign-in', 'shift-tasks': 'Shift tasks', 'pay-event': 'Pay event' };

	/** Switches the owner can flip here; each says what it does in a sentence and what turning it off means */
	const SWITCHES = $derived([
		{ key: 'signups', title: 'New sign-ups', on: data.signups, set: true, sentence: 'Anybody can start a new life. Off: the sign-up pages say "New sign-ups are paused" and nobody new is made. Players who already have an account log in as usual.', warn: 'Yes: pause new sign-ups now. Existing players are not affected.' },
		{ key: 'google', title: 'Continue with Google', on: data.google, set: data.googleSet, sentence: data.googleSet ? 'The Google button on the log-in and sign-up pages. Off: the button disappears and a Google sign-in is turned away (an admin account is never locked out).' : 'Not set up: the Google client id and secret are not in the server settings, so there is no button to switch.', warn: 'Yes: switch Google sign-in off. Players who signed up with Google (no password) cannot log in until it is back on.' },
		{ key: 'shifts', title: 'Shift tasks', on: data.shifts, set: true, sentence: 'The little customer tasks during a shift. Off: no task is offered and an open one is refused; shifts still pay as normal.', warn: 'Yes: switch shift tasks off for every player.' }
	]);
</script>

<svelte:head><title>Game controls · Japa admin</title></svelte:head>

<div class="wrap page stack" style="padding-top: 24px; padding-bottom: 48px">
	<a href="/admin" class="muted small back" data-back-admin>← Admin</a>
	<h1>Game controls</h1>
	<p class="small muted">Everything here changes the live game at once, for everyone. Each change is written in the moderators' log with who, what and when. Times are <b>Lagos time</b>; it is <b data-lagos-now>{data.nowStamp}</b> in Lagos now.</p>
	<nav class="row tabs" aria-label="On this page">
		<a class="chip" href="#announcement">Announcement</a>
		<a class="chip" href="#maintenance">Maintenance</a>
		<a class="chip" href="#switches">Switches</a>
		<a class="chip" href="#events">Pay events</a>
		<a class="chip" href="#log">Log</a>
	</nav>

	<!-- ============================================================ announcement -->
	<section class="card stack" id="announcement" data-card="announcement">
		<div class="row between"><h3>Announcement</h3>{#if data.announcement}<span class="chip" class:good={data.announcement.state === 'live'} data-announce-state={data.announcement.state}>{STATE_WORDS[data.announcement.state]}</span>{:else}<span class="chip">None</span>{/if}</div>
		<p class="small muted">One slim line at the top of the game for every player, up to {data.limits.announceMax} characters. They can close it; the next one shows again.</p>
		{#if data.announcement}
			<p class="tiny muted">How players see it (the closed ones stay closed on their phone):</p>
			<div class="pv" data-announce-preview><NoticeBanner notice={preview} preview /></div>
			<p class="tiny muted">{lagosStamp(data.announcement.startsAt)} to {data.announcement.endsAt === null ? 'until you clear it' : lagosStamp(data.announcement.endsAt)} Lagos time{data.announcement.link ? ` · link ${data.announcement.link}` : ''}</p>
			<form method="POST" action="?/announceClear" use:enhance><button class="btn sm ghost" data-announce-clear>Clear it now</button></form>
		{/if}
		<form method="POST" action="?/announce" class="stack" data-announce-form use:enhance={() => async ({ result, update }) => { await update(); if (result.type === 'success') annText = ''; }}>
			<p class="small"><b>{data.announcement ? 'Replace it with a new one' : 'Write one'}</b></p>
			<div>
				<label for="ann-text">What players read <span class="tiny" class:bad={annLeft < 0}>({annLeft} left)</span></label>
				<textarea id="ann-text" name="text" rows="3" required bind:value={annText} placeholder="Double pay this weekend. Go clock in."></textarea>
			</div>
			<div class="grid2">
				<div>
					<label for="ann-tone">Tone</label>
					<select id="ann-tone" name="tone">{#each TONES as t (t)}<option value={t}>{TONE_LABEL[t]}</option>{/each}</select>
				</div>
				<div>
					<label for="ann-link">Link (optional)</label>
					<input id="ann-link" name="link" placeholder="/play/board or https://…" autocomplete="off" />
				</div>
			</div>
			<!-- one under the other: two date-and-time fields do not fit side by side on a phone -->
			<div><label for="ann-start">Show from (Lagos time, empty: now)</label><input id="ann-start" name="start" type="datetime-local" /></div>
			<div><label for="ann-end">Hide at (Lagos time, empty: until I clear it)</label><input id="ann-end" name="end" type="datetime-local" /></div>
			{#if msg('announce')?.error}<p class="bad small" role="alert" data-error="announce">{msg('announce')?.error}</p>{/if}
			{#if msg('announce')?.ok}<p class="good small" role="status" data-ok="announce">{msg('announce')?.ok}</p>{/if}
			<button class="btn primary" data-announce-publish>Publish</button>
		</form>
	</section>

	<!-- ============================================================ maintenance -->
	<section class="card stack" id="maintenance" data-card="maintenance" data-maintenance-state={data.maintenance.state}>
		<div class="row between"><h3>Maintenance mode</h3><span class="chip" class:bad={data.maintenance.state === 'on'} data-maintenance-chip>{data.maintenance.state === 'on' ? 'ON: players are locked out' : data.maintenance.state === 'ended' ? 'Ended by itself' : 'Off'}</span></div>
		<p class="small muted">Players see "Japa is getting an upgrade, back soon" (a 503, so search engines and apps know it is temporary) on every page. You keep <b>/admin</b>, <b>/login</b>, Google sign-in, /privacy and /terms, so you can never lock yourself out.</p>
		{#if data.maintenance.state === 'on'}
			<p class="small">On since {lagosStamp(data.maintenance.since)} Lagos time{data.maintenance.until !== null ? `, switches itself off at ${lagosStamp(data.maintenance.until)} (in ${spanWords(Math.max(0, data.maintenance.until - data.now))})` : ', until you turn it off'}.{data.maintenance.message ? ` Message: "${data.maintenance.message}"` : ''}</p>
			<form method="POST" action="?/maintenanceOff" use:enhance><button class="btn primary" data-maintenance-off>Turn maintenance off</button></form>
		{:else}
			{#if data.maintenance.state === 'ended'}<p class="tiny muted">The last window ended by itself at {lagosStamp(data.maintenance.until ?? 0)} Lagos time.</p>{/if}
			<form method="POST" action="?/maintenanceOn" class="stack" data-maintenance-form use:enhance>
				<div><label for="m-msg">A line for players (optional, up to {data.limits.maintMessageMax} characters)</label><input id="m-msg" name="message" maxlength={data.limits.maintMessageMax} placeholder="We are moving to a faster server." autocomplete="off" /></div>
				<div>
					<label for="m-min">Switch off by itself</label>
					<select id="m-min" name="minutes">
						<option value="0">Never: I will turn it off</option>
						<option value="15">in 15 minutes</option>
						<option value="30">in 30 minutes</option>
						<option value="60">in 1 hour</option>
						<option value="120">in 2 hours</option>
						<option value="240">in 4 hours</option>
						<option value="480">in 8 hours</option>
					</select>
				</div>
				<div><label for="m-until">or at a time (Lagos time; wins over the choice above)</label><input id="m-until" name="until" type="datetime-local" /></div>
				<label class="row chk"><input type="checkbox" name="confirm" value="yes" required data-confirm="maintenance" /> <span>Yes: lock every player out of the game now.</span></label>
				{#if msg('maintenance')?.error}<p class="bad small" role="alert" data-error="maintenance">{msg('maintenance')?.error}</p>{/if}
				<button class="btn danger" data-maintenance-on>Turn maintenance on</button>
			</form>
		{/if}
		{#if msg('maintenance')?.ok}<p class="good small" role="status" data-ok="maintenance">{msg('maintenance')?.ok}</p>{/if}
		{#if msg('maintenance')?.error && data.maintenance.state === 'on'}<p class="bad small" role="alert">{msg('maintenance')?.error}</p>{/if}
	</section>

	<!-- ============================================================ switches -->
	<section class="card stack" id="switches" data-card="switches">
		<h3>Switches</h3>
		{#each SWITCHES as s (s.key)}
			<div class="sw" data-switch={s.key} data-on={s.on ? '1' : '0'}>
				<div class="row between"><b class="small">{s.title}</b><span class="chip" class:good={s.on && s.set} class:bad={!s.on}>{s.set ? (s.on ? 'On' : 'Off') : 'Not set up'}</span></div>
				<p class="tiny muted">{s.sentence}</p>
				{#if s.set}
					{#if s.on}
						<form method="POST" action="?/flip" class="stack" use:enhance>
							<input type="hidden" name="key" value={s.key} /><input type="hidden" name="value" value="off" />
							<label class="row chk"><input type="checkbox" name="confirm" value="yes" required data-confirm={s.key} /> <span class="small">{s.warn}</span></label>
							<button class="btn sm danger" data-turn-off={s.key}>Turn off</button>
						</form>
					{:else}
						<form method="POST" action="?/flip" use:enhance>
							<input type="hidden" name="key" value={s.key} /><input type="hidden" name="value" value="on" />
							<button class="btn sm primary" data-turn-on={s.key}>Turn on</button>
						</form>
					{/if}
				{/if}
				{#if msg(s.key)?.error}<p class="bad small" role="alert" data-error={s.key}>{msg(s.key)?.error}</p>{/if}
				{#if msg(s.key)?.ok}<p class="good small" role="status" data-ok={s.key}>{msg(s.key)?.ok}</p>{/if}
			</div>
		{/each}
		<div class="sw" data-switch="place-voice">
			<div class="row between"><b class="small">Place chat and voice notes</b><span class="chip">Place chat {data.place} · voice {data.voice}</span></div>
			<p class="tiny muted">These have their own page, with their own safeguards. Nothing is duplicated here.</p>
			<a class="btn sm" href="/admin/place?tab=switches" data-place-switches>Open the place chat and voice switches</a>
		</div>
	</section>

	<!-- ============================================================ timed pay events -->
	<section class="card stack" id="events" data-card="events">
		<h3>Timed pay events</h3>
		<p class="small muted">A "double pay weekend": shift pay is multiplied by {fmtMult(data.limits.minMult)} to {fmtMult(data.limits.maxMult)} for a window of up to {data.limits.maxHours} hours, starting now or later. It applies to the pay a shift is clocked in with while the event runs (not to tips, rent or anything else), players see it on the shift card and in the banner, and with no event the game's money is exactly as before. Events never stack.</p>
		<div class="list">
			{#each data.events as e (e.id)}
				<div class="item" data-event={e.status}>
					<div class="grow">
						<p><b>{e.name}</b> <span class="chip" class:good={e.status === 'live'}>{EVENT_WORDS[e.status]}</span> <span class="chip">{fmtMult(e.mult)}</span></p>
						<p class="tiny muted">{lagosStamp(e.startsAt)} to {lagosStamp(e.endsAt)} Lagos time · {spanWords(e.endsAt - e.startsAt)}{e.status === 'live' ? `, ends in ${spanWords(e.endsAt - data.now)}` : e.status === 'upcoming' ? `, starts in ${spanWords(e.startsAt - data.now)}` : ''}</p>
					</div>
					{#if e.status === 'live' || e.status === 'upcoming'}
						<form method="POST" action="?/eventCancel" use:enhance><input type="hidden" name="id" value={e.id} /><button class="btn sm ghost" data-event-cancel>Cancel</button></form>
					{/if}
				</div>
			{:else}
				<p class="tiny muted" data-no-events>No events yet.</p>
			{/each}
		</div>
		<form method="POST" action="?/eventAdd" class="stack" data-event-form use:enhance>
			<p class="small"><b>New event</b></p>
			<div><label for="ev-name">Name players see (up to {data.limits.nameMax})</label><input id="ev-name" name="name" maxlength={data.limits.nameMax} value="Double pay weekend" autocomplete="off" /></div>
			<div class="grid2">
				<div><label for="ev-mult">Pay multiplier ({data.limits.minMult} to {data.limits.maxMult})</label><input id="ev-mult" name="mult" type="number" inputmode="decimal" min={data.limits.minMult} max={data.limits.maxMult} step="0.05" value="2" required /></div>
				<div><label for="ev-hours">Lasts (hours, up to {data.limits.maxHours})</label><input id="ev-hours" name="hours" type="number" inputmode="numeric" min="1" max={data.limits.maxHours} step="1" value="48" required /></div>
			</div>
			<div><label for="ev-start">Starts at (Lagos time, empty: now)</label><input id="ev-start" name="start" type="datetime-local" /></div>
			<label class="row chk"><input type="checkbox" name="confirm" value="yes" required data-confirm="event" /> <span class="small">Yes: this changes what every player earns while it runs.</span></label>
			{#if msg('event')?.error}<p class="bad small" role="alert" data-error="event">{msg('event')?.error}</p>{/if}
			<button class="btn primary" data-event-start>Start the event</button>
		</form>
		{#if msg('event')?.ok}<p class="good small" role="status" data-ok="event">{msg('event')?.ok}</p>{/if}
	</section>

	<!-- ============================================================ the log -->
	<section class="card" id="log" data-card="log">
		<h3>Recent changes made here</h3>
		<div class="list">
			{#each data.log as l (l.id)}
				<div class="item" data-log-row>
					<div class="grow">
						<p class="small"><b>{ACTION_WORDS[l.action] ?? l.action}</b> <span class="tiny muted">by @{l.admin ?? 'system'} · {lagosStamp(l.at)} Lagos</span></p>
						{#if l.note}<p class="tiny muted">{l.note}</p>{/if}
					</div>
				</div>
			{:else}
				<p class="tiny muted">Nothing changed yet.</p>
			{/each}
		</div>
		<p class="tiny muted" style="margin-top: 8px">The full moderators' log is also on the <a href="/admin/place?tab=log">place chat page</a>.</p>
	</section>
</div>

<style>
	.tabs { gap: 6px; }
	.tabs a { text-decoration: none; color: var(--fg); }
	.pv { margin: 0 -2px; }
	.sw { display: grid; gap: 6px; padding: 10px 0; border-top: 1px solid var(--line); }
	.sw:first-of-type { border-top: 0; padding-top: 0; }
	.chk { gap: 10px; align-items: flex-start; font-size: 0.85rem; color: var(--fg); margin: 0; }
	.chk input { margin-top: 2px; }
	textarea { resize: vertical; }
</style>
