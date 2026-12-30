<script lang="ts">
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import type { PageProps } from './$types';
	import { REPORT_REASONS } from '#lib/sim/placeChat.ts';

	let { data, form }: PageProps = $props();
	type CaseView = PageProps['data']['queue'][number];

	const REASON: Record<string, string> = {
		child: 'A child may be at risk',
		selfharm: 'Someone may hurt themselves',
		sexual: 'Sexual',
		abuse: 'Bullying, threats or hate',
		scam: 'Scam: money, numbers or links',
		spam: 'Spam',
		underage: 'They seem under 18',
		other: 'Something else'
	};
	const TABS = [
		['queue', 'Queue'],
		['done', 'Done'],
		['bans', 'Bans'],
		['rooms', 'Rooms'],
		['switches', 'Switches'],
		['tools', 'Tools'],
		['log', 'Log']
	] as const;
	const NEVER = "Never paste the message's words here: this log is backed up.";
	const when = (t: number | null | undefined) =>
		t ? new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' }) : '–';
	const len = (ms: number | null | undefined) => {
		const s = Math.max(0, Math.round((ms ?? 0) / 1000));
		return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
	};
	const mb = (b: number) => `${(b / 1024 ** 2).toFixed(1)} MB`;
	const inDays = (d: number) => new Date(data.now + d * 86_400_000).toISOString().slice(0, 10);

	// the held-copy player: fetch-then-blob (as players do, §4.7), one audio element, 30 % volume at the start
	let audio = $state<HTMLAudioElement>();
	let blobUrl: string | null = null;
	let playing = $state<string | null>(null);
	let playMsg = $state<Record<string, string>>({});
	function stop() {
		audio?.pause();
		if (audio) audio.removeAttribute('src');
		if (blobUrl) URL.revokeObjectURL(blobUrl);
		blobUrl = null;
		playing = null;
	}
	async function play(id: string) {
		stop();
		playMsg = { ...playMsg, [id]: 'Loading…' };
		try {
			const r = await fetch(`/admin/place/hold/${id}`, { cache: 'no-store', credentials: 'same-origin' });
			if (r.status === 403) return void (playMsg = { ...playMsg, [id]: 'Unlock first (your password, at the top).' });
			if (!r.ok) return void (playMsg = { ...playMsg, [id]: 'There is no held copy to play.' });
			blobUrl = URL.createObjectURL(await r.blob());
			if (!audio) return;
			audio.src = blobUrl;
			audio.volume = 0.3;
			playing = id;
			playMsg = { ...playMsg, [id]: '' };
			await audio.play();
		} catch {
			playMsg = { ...playMsg, [id]: "Couldn't play it." };
		}
	}
	onMount(() => {
		addEventListener('pagehide', stop);
		return () => {
			removeEventListener('pagehide', stop);
			stop();
		};
	});
	const unlocked = $derived(!!data.unlockedUntil && data.unlockedUntil > data.now);
</script>

<svelte:head><title>Place chat reports · Admin · Japa</title></svelte:head>

<div class="wrap page stack" style="padding-top: 24px" data-admin-place>
	<a href="/admin" class="muted small back">← Admin</a>
	<h1>Place chat reports</h1>
	<p class="small muted">Only what players reported, or what you preserved for a legal request: live place chats cannot be browsed from here. Urgent first, then oldest. Look at least once a day: an urgent report left 48 hours, or more than 20 reports over 7 days old, pauses voice notes by itself.</p>

	{#if form?.error}<p class="card danger small" role="alert">{form.error}</p>{/if}
	{#if form?.ok}<p class="card accent small" role="status">{form.ok}</p>{/if}

	<div class="card stack unlock">
		{#if unlocked}
			<form method="POST" action="?/lock" use:enhance class="row between">
				<p class="small">🔓 Unlocked until {when(data.unlockedUntil)}: you can play held copies, export and preserve.</p>
				<button class="btn sm">Lock</button>
			</form>
		{:else}
			<form method="POST" action="?/unlock" use:enhance class="stack">
				<label for="pw">🔒 Your password again, to play held copies, export or preserve (30 minutes)</label>
				<div class="row">
					<input id="pw" name="password" type="password" autocomplete="current-password" required />
					<button class="btn primary">Unlock</button>
				</div>
			</form>
		{/if}
	</div>

	<form method="GET" class="row" role="search" aria-label="Look up an appeal code">
		<input name="code" placeholder="Code from an appeal email (8 characters, or B12 for a ban)" aria-label="Appeal code" maxlength="24" value={data.found && data.found.kind === 'none' ? data.found.code : ''} />
		<button class="btn">Look up</button>
	</form>
	{#if data.found}
		{#if data.found.kind === 'case'}
			{@render caseCard(data.found.case)}
		{:else if data.found.kind === 'ban'}
			{@const b = data.found.ban}
			<div class="card stack" data-found-ban>
				<p><b>Ban B{b.id}</b>: @{b.handle ?? `#${b.userId}`} · {b.scope} · {b.reason} · from {when(b.at)} {b.until ? `until ${when(b.until)}` : 'until lifted'}{b.liftedAt ? ` · lifted ${when(b.liftedAt)}` : ''} · by {b.by ? `@${b.by}` : 'the automatic pause'}</p>
				{#if !b.liftedAt && (b.until === null || b.until > data.now)}
					<form method="POST" action="?/lift" use:enhance><input type="hidden" name="banId" value={b.id} /><button class="btn">Lift this ban</button></form>
				{/if}
			</div>
		{:else}
			<p class="card small">No case or ban with code {data.found.code}. Closed cases are deleted 180 days after they close.</p>
		{/if}
	{/if}

	<nav class="row wrap-row tabs" aria-label="Sections">
		{#each TABS as [k, label] (k)}
			<a class="btn sm" class:on={data.tab === k} href="?tab={k}" aria-current={data.tab === k ? 'page' : undefined}>{label}{k === 'queue' ? ` (${data.openCount})` : ''}</a>
		{/each}
	</nav>

	{#if data.tab === 'queue'}
		<p class="small muted">{data.openCount} open{data.urgentCount ? `, ${data.urgentCount} urgent` : ''}. Held copies {mb(data.store.heldBytes)} of {mb(data.store.heldMax)}; live audio {mb(data.store.liveBytes)} of {mb(data.store.liveMax)}.</p>
		{#each data.queue as c (c.id)}
			{@render caseCard(c)}
		{:else}
			<p class="card small muted">Nothing waiting. 🎉</p>
		{/each}
	{:else if data.tab === 'done'}
		<p class="small muted">The last 50 closed cases. A closed case keeps no message (unless a legal hold runs) and is deleted 180 days after it closed.</p>
		{#each data.done as c (c.id)}
			{@render caseCard(c)}
		{:else}
			<p class="card small muted">None yet.</p>
		{/each}
	{:else if data.tab === 'bans'}
		<div class="card stack">
			<h3>Active bans</h3>
			{#each data.bans as b (b.id)}
				<div class="item">
					<div class="grow">
						<p><b>@{b.handle ?? `#${b.userId}`}</b> <span class="tiny muted">B{b.id} · {b.scope} · {b.reason} · {b.until ? `until ${when(b.until)}` : 'until lifted'} · by {b.by ? `@${b.by}` : 'the automatic pause'}</span></p>
					</div>
					<form method="POST" action="?/lift" use:enhance><input type="hidden" name="banId" value={b.id} /><button class="btn sm">Lift</button></form>
				</div>
			{:else}
				<p class="tiny muted">None.</p>
			{/each}
		</div>
		<form method="POST" action="?/ban" use:enhance class="card stack">
			<h3>Ban someone</h3>
			<div><label for="bh">Handle</label><input id="bh" name="handle" required maxlength="40" /></div>
			{@render banFields('bt', 'scope', 'for', 'reason')}
			<button class="btn">Ban</button>
		</form>
	{:else if data.tab === 'rooms'}
		<div class="card stack">
			<h3>Switched rooms</h3>
			{#each data.rooms as r (r.channel)}
				<div class="item">
					<div class="grow">
						<p><b>{r.channel}</b> <span class="tiny muted">voice {r.voice} · text {r.text} · by {r.changedBy ? `@${r.changedBy}` : '?'} {when(r.changedAt)}</span></p>
						{#if r.note}<p class="tiny muted">{r.note}</p>{/if}
					</div>
					<form method="POST" action="?/room" use:enhance><input type="hidden" name="channel" value={r.channel} /><input type="hidden" name="voice" value="on" /><input type="hidden" name="text" value="on" /><button class="btn sm">Back to normal</button></form>
				</div>
			{:else}
				<p class="tiny muted">No room is switched.</p>
			{/each}
		</div>
		<form method="POST" action="?/room" use:enhance class="card stack">
			<h3>Switch a room</h3>
			<div><label for="rc">Room</label><input id="rc" name="channel" placeholder="place:lagos:buka" required maxlength="40" /></div>
			<div class="grid2">
				<div><label for="rv">Voice notes</label><select id="rv" name="voice"><option value="on">On</option><option value="off">Off (no new ones here)</option></select></div>
				<div><label for="rt">Text</label><select id="rt" name="text"><option value="on">On</option><option value="readonly">Read-only</option></select></div>
			</div>
			<div><label for="rn">Why (for you only)</label><input id="rn" name="note" maxlength="300" /><p class="tiny muted">{NEVER}</p></div>
			<button class="btn">Save</button>
		</form>
	{:else if data.tab === 'switches'}
		<div class="card stack" data-switches>
			<h3>Everywhere</h3>
			<p class="small">Voice notes: <b data-voice-switch>{data.switches.voice}</b> · Place chats: <b data-place-switch>{data.switches.place}</b>{data.switches.ceiling ? ` · JAPA_VOICE holds voice at ${data.switches.ceiling} or below` : ''}</p>
			<form method="POST" action="?/global" use:enhance class="stack">
				<input type="hidden" name="key" value="voice" />
				<label for="gv">Voice notes</label>
				<div class="row">
					<select id="gv" name="value">
						<option value="off" selected={data.switches.voice === 'off'}>off: none recorded, none played</option>
						<option value="staff" selected={data.switches.voice === 'staff'}>staff: admins only (phone checks)</option>
						<option value="listen" selected={data.switches.voice === 'listen'}>listen: nothing new, old ones play</option>
						<option value="on" selected={data.switches.voice === 'on'}>on</option>
					</select>
					<button class="btn">Set</button>
				</div>
			</form>
			<form method="POST" action="?/global" use:enhance class="stack">
				<input type="hidden" name="key" value="place" />
				<label for="gp">Place chats</label>
				<div class="row">
					<select id="gp" name="value">
						<option value="on" selected={data.switches.place === 'on'}>on</option>
						<option value="readonly" selected={data.switches.place === 'readonly'}>readonly: nobody posts</option>
						<option value="off" selected={data.switches.place === 'off'}>off: hidden everywhere</option>
					</select>
					<button class="btn">Set</button>
				</div>
			</form>
			<p class="tiny muted">Launch order: place off → on after the risk assessments and the DPIA; voice off → staff for the real-phone checks → on (docs/HOSTING.md, "Place chat: turning it on").</p>
		</div>
	{:else if data.tab === 'tools'}
		<form method="POST" action="?/preserve" use:enhance class="card stack" data-preserve>
			<h3>Preserve for a legal request</h3>
			<p class="small muted">Keeps a copy of every live message and voice note one account sent in a window (at most the last 24 hours), under a legal hold, even though nobody reported them. Needs the unlock.</p>
			<div><label for="ph">Handle</label><input id="ph" name="handle" required maxlength="40" /></div>
			<div><label for="pr">Law-enforcement reference</label><input id="pr" name="reference" required maxlength="120" /><p class="tiny muted">{NEVER}</p></div>
			<div class="grid2">
				<div><label for="pm">Window (minutes back)</label><input id="pm" name="minutes" type="number" min="1" max="1440" value="1440" /></div>
				<div><label for="pu">Keep until</label><input id="pu" name="until" type="date" value={inDays(90)} max={inDays(365)} /></div>
			</div>
			<button class="btn" disabled={!unlocked}>Preserve</button>
		</form>
		<form method="POST" action="?/underage" use:enhance class="card stack">
			<h3>Treat as under 18</h3>
			<p class="small muted">Shuts every place-chat door for the account, turns its voice notes off, deletes its live place-chat messages now and the held copies of its own notes (unless a legal hold applies), and stops it posting in any chat until you lift the ban.</p>
			<div><label for="uh">Handle</label><input id="uh" name="handle" required maxlength="40" /></div>
			<label class="row check"><input type="checkbox" name="confirm" value="yes" required /> Yes, treat this account as under 18</label>
			<button class="btn danger">Treat as under 18</button>
		</form>
		<form method="POST" action="?/erase" use:enhance class="card stack">
			<h3>Erase by handle</h3>
			<p class="small muted">For an erasure request (answer within one month): deletes every live place-chat message and note the account sent, and its reports. Cases where it is the author keep their copy only while open.</p>
			<div><label for="eh">Handle</label><input id="eh" name="handle" required maxlength="40" /></div>
			<label class="row check"><input type="checkbox" name="confirm" value="yes" required /> Yes, erase their place chats now</label>
			<button class="btn danger">Erase</button>
		</form>
		<form method="POST" action="?/appeal" use:enhance class="card stack">
			<h3>Appeal answered</h3>
			<div class="grid2">
				<div><label for="ac">Code</label><input id="ac" name="code" required maxlength="24" /></div>
				<div><label for="aw">Outcome</label><select id="aw" name="how"><option value="kept">Decision kept</option><option value="reversed">Decision reversed</option></select></div>
			</div>
			<button class="btn">Record</button>
		</form>
	{:else if data.tab === 'log'}
		<div class="card">
			<h3>The moderators' log</h3>
			<p class="tiny muted">Which account, which action, when; never a message's words. Kept a year.</p>
			{#each data.log as l (l.id)}
				<div class="item"><div class="grow"><p class="small"><b>{l.action}</b> {l.target ? `@${l.target}` : ''} <span class="tiny muted">{when(l.at)} · by {l.admin ? `@${l.admin}` : 'the system'}{l.caseRef ? ` · ${l.caseRef.slice(0, 8)}` : ''}{l.note ? ` · ${l.note}` : ''}</span></p></div></div>
			{:else}
				<p class="tiny muted">Nothing yet.</p>
			{/each}
		</div>
	{/if}

	{#if data.pushes.length}
		<details class="card tiny" data-dev-pushes>
			<summary>Admin pushes (development only)</summary>
			<ul>{#each data.pushes as p, i (i)}<li data-push>{when(p.at)} · {p.text}</li>{/each}</ul>
		</details>
	{/if}
</div>

<div class="player" class:on={!!playing} aria-hidden={!playing}>
	<!-- svelte-ignore a11y_media_has_caption -->
	<audio bind:this={audio} controls preload="none" onended={stop}></audio>
	<button class="btn sm" onclick={stop}>Stop</button>
</div>

{#snippet banFields(idp: string, scope: string, forName: string, reason: string, allowNone = false)}
	<div class="grid3">
		<div>
			<label for="{idp}-s">Ban</label>
			<select id="{idp}-s" name={scope}>
				{#if allowNone}<option value="">No ban</option>{/if}
				<option value="voice">Voice notes</option>
				<option value="place">Place chats</option>
				<option value="chat">All chats</option>
			</select>
		</div>
		<div>
			<label for="{idp}-f">For</label>
			<select id="{idp}-f" name={forName}><option value="1">1 day</option><option value="7" selected>7 days</option><option value="30">30 days</option><option value="lifted">Until lifted</option></select>
		</div>
		<div>
			<label for="{idp}-r">Reason</label>
			<select id="{idp}-r" name={reason}>
				{#each ['spam', 'abuse', 'scam', 'sexual', 'child', 'other'] as r (r)}<option value={r}>{r}</option>{/each}
			</select>
		</div>
	</div>
{/snippet}

{#snippet caseCard(c: CaseView)}
	<article class="card stack case" class:urgent={c.urgent} data-case={c.id} aria-labelledby="h-{c.id}">
		<header class="stack head">
			<h3 id="h-{c.id}">{c.place ? `${c.place.emoji} ${c.place.name}` : 'Place no longer recorded'}{c.place ? ` · ${c.place.city}` : ''}</h3>
			<p class="tiny muted">
				Case <code data-code>{c.code}</code> · {c.kind === 'voice' ? `voice note ${len(c.copyMs)}` : 'text'} · sent {when(c.sentAt)} · reported {when(c.openedAt)}
				{#if c.urgent}<span class="chip bad">Urgent</span>{/if}
				{#if c.outcome}<span class="chip">{c.outcome} {when(c.closedAt)}</span>{/if}
			</p>
			<p class="small">
				By <b>@{c.author.handle}</b> · account {c.author.ageDays ?? '?'} days · email {c.author.verified ? 'checked' : 'not checked'} · {c.author.upheld} earlier removal{c.author.upheld === 1 ? '' : 's'}
				{#each c.author.bans as b (b.id)}<span class="chip bad">B{b.id} {b.scope} {b.until ? `to ${when(b.until)}` : 'until lifted'}</span>{/each}
			</p>
		</header>
		{#if c.child}<p class="warn small" role="note">This report is about a child's safety. Listen only if you need to.</p>{/if}
		{#if c.context.length}
			<div class="ctx">
				<p class="tiny muted">Before and after, in that room:</p>
				<ol>
					{#each c.context as l (l.id)}
						<li class:mark={l.reported}><span class="tiny muted">{when(l.at)} @{l.handle}</span> {l.kind === 'voice' ? `🎙️ voice note ${len(l.durationMs)}${l.text ? `: “${l.text}”` : ''}` : l.text}{#if l.reported}<b class="tiny"> ← reported</b>{/if}</li>
					{/each}
				</ol>
			</div>
		{:else if !c.outcome || c.legalUntil}
			<p class="tiny muted">No messages around it.</p>
		{/if}
		{#if c.body !== null}<p class="small"><b>{c.kind === 'voice' ? 'Caption' : 'Text'}:</b> {c.body || (c.kind === 'voice' ? 'no caption' : '')}</p>{/if}
		{#if c.kind === 'voice' && !c.outcome}
			{#if c.copy}
				<div class="row wrap-row">
					<button class="btn" onclick={() => play(c.id)} disabled={!unlocked} aria-label="Play the held copy, {len(c.copyMs)}, starts at 30 % volume">{playing === c.id ? '▶ Playing' : '▶ Play the held copy'}</button>
					<span class="tiny muted" role="status">{unlocked ? (playMsg[c.id] ?? 'Starts at 30 % volume.') : 'Unlock to play.'}</span>
				</div>
			{:else}
				<p class="tiny muted">No held copy{c.holdNote ? ` (${c.holdNote})` : ''}.</p>
			{/if}
		{/if}
		<p class="small">
			{#each c.reasons as r (r.reason)}<span class="chip" class:bad={r.reason === 'child' || r.reason === 'selfharm'}>{REASON[r.reason]} ×{r.n}</span> {/each}
		</p>
		<p class="tiny muted">
			{c.reports.length} reporter{c.reports.length === 1 ? '' : 's'} ({c.weighted} count toward hiding): {c.reports.map((r) => `@${r.handle} (${r.reason}${r.weight ? '' : ', not counted'}${r.solo ? ', hid alone' : ''})`).join(', ') || 'none (preserved)'}.
			{c.hid ? `Hidden for everyone (${c.hid === 'solo' ? 'one child-safety report' : '3 established reporters'}).` : 'Not hidden for others.'}
			{c.liveNow ? 'The message is still live.' : 'The live message is gone.'}
			{c.copyGoesInDays !== null ? `The held copy goes in ${c.copyGoesInDays} day${c.copyGoesInDays === 1 ? '' : 's'}.` : ''}
			{c.legalUntil ? `Legal hold until ${when(c.legalUntil)}: ${c.legalNote ?? ''}` : ''}
		</p>
		{#if !c.outcome}
			<div class="actions stack">
				<form method="POST" action="?/remove" use:enhance class="stack">
					<input type="hidden" name="caseId" value={c.id} />
					<div><label for="rr-{c.id}">Remove it, for</label>
						<select id="rr-{c.id}" name="reason">{#each REPORT_REASONS as r (r)}<option value={r} selected={r === (c.reasons[0]?.reason ?? 'other')}>{REASON[r]}</option>{/each}</select>
					</div>
					{@render banFields(`rb-${c.id}`, 'banScope', 'banFor', 'banReason', true)}
					<button class="btn danger">Remove</button>
				</form>
				<form method="POST" action="?/keep" use:enhance><input type="hidden" name="caseId" value={c.id} /><button class="btn">Keep: it broke no rule</button></form>
				<details>
					<summary class="small">More: ban only, treat as under 18, legal hold</summary>
					<form method="POST" action="?/ban" use:enhance class="stack">
						<input type="hidden" name="caseId" value={c.id} />
						{@render banFields(`bo-${c.id}`, 'scope', 'for', 'reason')}
						<button class="btn">Ban @{c.author.handle} without removing</button>
					</form>
					<form method="POST" action="?/underage" use:enhance class="stack">
						<input type="hidden" name="caseId" value={c.id} />
						<label class="row check"><input type="checkbox" name="confirm" value="yes" required /> Treat @{c.author.handle} as under 18</label>
						<button class="btn danger">Treat as under 18</button>
					</form>
				</details>
			</div>
		{/if}
		{#if c.legalUntil}
			<form method="POST" action="?/unlegal" use:enhance><input type="hidden" name="caseId" value={c.id} /><button class="btn sm">Release the legal hold</button></form>
			<form method="POST" action="/admin/place/hold/{c.id}" class="card stack export" data-export>
				<p class="small"><b>Export for the police.</b> Save this only to an encrypted drive that does not sync (not Desktop, Downloads or iCloud folders, and not a Time Machine disk). Delete it after you hand it over.</p>
				<div><label for="xr-{c.id}">Law-enforcement reference</label><input id="xr-{c.id}" name="reference" required maxlength="120" /></div>
				<label class="row check"><input type="checkbox" name="confirm" value="yes" required /> I'll save it only there and delete it after</label>
				<div class="row wrap-row">
					{#if c.copy}<button class="btn" name="part" value="audio" disabled={!unlocked}>Download the audio</button>{/if}
					<button class="btn" name="part" value="json" disabled={!unlocked}>Download the snapshot (JSON)</button>
				</div>
			</form>
			<form method="POST" action="?/handed" use:enhance class="row">
				<input type="hidden" name="caseId" value={c.id} />
				<input name="reference" placeholder="Reference" aria-label="Reference handed over" maxlength="120" />
				<button class="btn">Handed over and deleted</button>
			</form>
		{:else}
			<details>
				<summary class="small">Legal hold</summary>
				<form method="POST" action="?/legal" use:enhance class="stack">
					<input type="hidden" name="caseId" value={c.id} />
					<div><label for="ln-{c.id}">What, and the report reference once filed</label><input id="ln-{c.id}" name="note" required maxlength="300" /><p class="tiny muted">{NEVER}</p></div>
					<div><label for="lu-{c.id}">Keep until (at most 365 days)</label><input id="lu-{c.id}" name="until" type="date" value={inDays(90)} max={inDays(365)} required /></div>
					<button class="btn">Put on legal hold</button>
				</form>
			</details>
		{/if}
	</article>
{/snippet}

<style>
	.tabs { gap: 6px; }
	.tabs a.on { background: var(--fg); color: var(--bg); }
	.case.urgent { border-color: color-mix(in srgb, var(--bad) 60%, var(--line)); }
	.case h3 { margin: 0; overflow-wrap: anywhere; }
	.case p { margin: 0; overflow-wrap: anywhere; }
	.head { gap: 4px; }
	.warn { background: color-mix(in srgb, var(--bad) 10%, var(--card)); border-radius: 10px; padding: 8px 10px; }
	.ctx ol { margin: 4px 0 0; padding-left: 18px; display: grid; gap: 3px; font-size: 0.85rem; }
	.ctx li { overflow-wrap: anywhere; }
	.ctx li.mark { background: color-mix(in srgb, var(--money) 14%, transparent); border-radius: 6px; padding: 2px 4px; }
	.grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
	@media (max-width: 420px) { .grid3 { grid-template-columns: 1fr 1fr; } .grid3 > :first-child { grid-column: 1 / -1; } }
	.check { display: flex; align-items: center; gap: 8px; min-height: var(--tap); color: var(--fg); font-size: 0.9rem; margin: 0; }
	.actions { gap: 10px; }
	details summary { min-height: var(--tap); display: flex; align-items: center; cursor: pointer; }
	details form { margin-top: 8px; }
	.export { background: var(--bg-2); }
	.unlock .row { align-items: center; }
	code { font-size: 0.9em; background: var(--bg-2); padding: 1px 4px; border-radius: 4px; }
	.player { position: fixed; left: 0; right: 0; bottom: 0; display: none; gap: 8px; align-items: center; padding: 8px 16px calc(8px + env(safe-area-inset-bottom)); background: var(--card); border-top: 1px solid var(--line); z-index: 20; }
	.player.on { display: flex; }
	:global(body:has(.player.on)) [data-admin-place] { padding-bottom: 80px; }
	.player audio { flex: 1; min-width: 0; height: 44px; }
</style>
