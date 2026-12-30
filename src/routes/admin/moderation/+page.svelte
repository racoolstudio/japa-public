<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	type ChatCase = PageProps['data']['queue'][number];
	type PlaceCase = NonNullable<PageProps['data']['place']>[number];

	const REASON: Record<string, string> = {
		child: 'A child may be at risk',
		selfharm: 'Someone may hurt themselves',
		sexual: 'Sexual',
		abuse: 'Abuse',
		scam: 'Scam',
		spam: 'Spam',
		underage: 'They seem under 18',
		other: 'Something else'
	};
	const when = (t: number | null | undefined) =>
		t ? new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' }) : '–';
	const until = (t: number | null) => (t === null ? 'until lifted' : `until ${when(t)}`);
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

	// chat cases and place-chat cases in one list: urgent first, then by the chosen order
	const items = $derived(
		[
			...data.queue.map((c) => ({ src: 'chat' as const, c, urgent: c.urgent, reporters: c.reporters, at: c.newestAt })),
			...(data.place ?? []).map((p) => ({ src: 'place' as const, p, urgent: p.urgent, reporters: p.reporters, at: p.openedAt }))
		].sort((a, b) => Number(b.urgent) - Number(a.urgent) || (data.sort === 'top' ? b.reporters - a.reporters || b.at - a.at : b.at - a.at || b.reporters - a.reporters))
	);
	const urgentCount = $derived(items.filter((i) => i.urgent).length);
	const placeOpen = $derived((data.place ?? []).length);
	// the test box keeps what was typed
	const keep = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
		await update({ reset: false });
	};
</script>

<svelte:head><title>Moderation · Admin · Japa</title></svelte:head>

<div class="wrap page stack" style="padding-top: 24px" data-admin-moderation>
	<a href="/admin" class="muted small back">← Admin</a>
	<h1>Moderation</h1>
	<p class="small muted">One queue for what players reported in the country rooms, squads and private chats, and for place chats (those you decide on their own page). Urgent first. Every action is logged with before and after, and can be undone from Recent actions for 14 days.</p>

	{#if form?.error}<p class="card danger small" role="alert" data-notice="error">{form.error}</p>{/if}
	{#if form?.ok}<p class="card accent small" role="status" data-notice="ok">{form.ok}</p>{/if}

	<nav class="row wrap-row tabs" aria-label="Moderation sections">
		<a class="btn sm" class:on={data.tab === 'reports'} href="?tab=reports" aria-current={data.tab === 'reports' ? 'page' : undefined}>Reports ({data.openCount + placeOpen})</a>
		<a class="btn sm" class:on={data.tab === 'words'} href="?tab=words" aria-current={data.tab === 'words' ? 'page' : undefined}>Blocked words ({data.wordCount})</a>
	</nav>

	{#if data.tab === 'reports'}
		<div class="row between wrap-row">
			<p class="small muted" data-queue-count>{plural(data.openCount, 'chat report case')}{placeOpen ? `, ${plural(placeOpen, 'place-chat case')}` : ''}{urgentCount ? `, ${urgentCount} urgent` : ''}.</p>
			<div class="row sort" role="group" aria-label="Order">
				<a class="chip" class:on={data.sort === 'top'} href="?sort=top" aria-current={data.sort === 'top' ? 'true' : undefined}>Most reported</a>
				<a class="chip" class:on={data.sort === 'newest'} href="?sort=newest" aria-current={data.sort === 'newest' ? 'true' : undefined}>Newest</a>
			</div>
		</div>
		{#each items as it (it.src === 'chat' ? `c-${it.c.key}` : `p-${it.p.code}`)}
			{#if it.src === 'chat'}
				{@render chatCase(it.c)}
			{:else}
				{@render placeCase(it.p)}
			{/if}
		{:else}
			<p class="card small muted">Nothing waiting. 🎉</p>
		{/each}
		{#if data.more}<p class="small muted">{data.more} more cases are waiting below these. Handle these and reload.</p>{/if}
		{#if data.place === null}<p class="tiny muted">The place-chat queue could not be read just now: open <a href="/admin/place">place chat reports</a>.</p>{/if}
	{:else}
		<section class="card stack" data-words>
			<h3>Blocked words <span class="tiny muted">{data.wordCount} of {data.wordsMax}</span></h3>
			<p class="small muted">A message with one of these is refused when a player sends it, in rooms, squads and private chats. Whole words only and any capital letters ("class" is fine when "ass" is blocked). Spellings like f@ck, sh1t, f.u.c.k and fuuuck are caught for you, so type the plain word; add plurals as their own entries. Several words make a phrase that must appear in that order. This list comes on top of the built-in rules and never replaces them.</p>
			<form method="POST" action="?/addWord&tab=words" use:enhance class="row" aria-label="Block a word">
				<input name="word" placeholder="A word or a short phrase" aria-label="Word or phrase to block" maxlength="60" autocomplete="off" required />
				<button class="btn primary" disabled={data.wordCount >= data.wordsMax}>Block it</button>
			</form>
			{#if data.wordCount >= data.wordsMax}<p class="small bad">The list is full. Remove a word to add another.</p>{/if}
		</section>

		<section class="card stack" data-test-box>
			<h3>Try a line</h3>
			<p class="small muted">Type what a player might send. This shows what the server would do with it. Nothing here is sent or saved.</p>
			<form method="POST" action="?/test&tab=words" use:enhance={keep} class="stack">
				<label for="line">Sample line</label>
				<textarea id="line" name="line" rows="2" maxlength="1000" value={form?.tested?.line ?? ''}></textarea>
				<button class="btn">Test it</button>
			</form>
			{#if form?.tested}
				{@const t = form.tested}
				<p class="card small" role="status" data-test-result={t.passes ? 'pass' : 'refused'} data-test-line={t.line} class:accent={t.passes} class:danger={!t.passes}>
					{#if t.empty}Type a line first.
					{:else if t.word}🚫 Refused: it says “{t.word}”, which is on your list. The player sees: “That message has a word that isn't allowed here. Reword it and send again.”
					{:else if t.tooLong}Refused: {t.length} characters, 240 at most.
					{:else}✅ Passes: no blocked word in it ({t.length} of 240 characters).{/if}
				</p>
			{/if}
		</section>

		<section class="card stack">
			<h3>The list</h3>
			<ul class="words" aria-label="Blocked words">
				{#each data.words as w (w.id)}
					<li data-word={w.word}>
						<span class="chip">{w.word}</span>
						<span class="tiny muted">{w.by ? `@${w.by}` : ''} {when(w.at)}</span>
						<form method="POST" action="?/removeWord&tab=words" use:enhance>
							<input type="hidden" name="id" value={w.id} />
							<button class="btn sm ghost" aria-label="Allow {w.word} again">Allow again</button>
						</form>
					</li>
				{:else}
					<li class="tiny muted">Nothing blocked yet.</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="card stack" data-recent>
		<h3>Recent actions</h3>
		{#each data.recent as a (a.id)}
			<div class="act" data-action={a.action} class:undone={a.undone}>
				<p class="small"><b>{a.label}</b>{a.target ? ` · @${a.target}` : ''} <span class="tiny muted">by {a.admin ? `@${a.admin}` : 'the system'} · {when(a.at)}</span>{#if a.undone}<span class="chip">undone</span>{/if}</p>
				{#if a.note}<p class="tiny muted">{a.note}</p>{/if}
				{#if a.undoable}
					<form method="POST" action="?/undo&tab={data.tab}&sort={data.sort}" use:enhance>
						<input type="hidden" name="action" value={a.id} />
						<button class="btn sm">Undo</button>
					</form>
				{/if}
			</div>
		{:else}
			<p class="tiny muted">Nothing yet.</p>
		{/each}
	</section>
</div>

{#snippet chatCase(c: ChatCase)}
	<article class="card stack case" class:urgent={c.urgent} data-case={c.key} aria-labelledby="h-{c.key}">
		<header class="stack head">
			<h3 id="h-{c.key}">
				{c.label}
				{#if c.urgent}<span class="chip bad">Urgent{c.urgentWhy === 'wording' ? ' (by its wording)' : ''}</span>{/if}
			</h3>
			<p class="small">
				<b data-reporters>{plural(c.reporters, 'player')}</b> reported this ({plural(c.reports, 'report')}), newest {when(c.newestAt)}.
				{#each c.reasons as r (r.reason)}<span class="chip" class:bad={r.reason === 'child' || r.reason === 'selfharm'}>{REASON[r.reason] ?? r.reason} ×{r.n}</span> {/each}
			</p>
			<p class="small">
				Reported: <b data-target>{c.target ? `@${c.target.handle}` : c.targetLabel}</b>
				{#if c.target}
					<span class="tiny muted">account {c.target.ageDays} days · email {c.target.verified ? 'checked' : 'not checked'}</span>
					{#if c.target.ban}<span class="chip bad">{c.target.ban.until === null ? 'banned' : 'muted'} {until(c.target.ban.until)} (B{c.target.ban.id})</span>{/if}
					{#if c.target.isAdmin}<span class="chip">admin</span>{/if}
				{:else}
					<span class="tiny muted">no account any more</span>
				{/if}
			</p>
		</header>
		{#if c.mismatch}<p class="warn small" role="note">This message was not written by the player reported. Hide it or dismiss the report, but do not act on them.</p>{/if}
		{#if c.message}
			<blockquote class="msg" class:hid={c.message.hidden} data-message>
				“{c.message.body}”
				<span class="tiny muted">@{c.message.author} · {when(c.message.at)}</span>
				{#if c.message.hidden}<span class="chip">hidden now</span>{/if}
			</blockquote>
			{#if c.context.length > 1}
				<div class="ctx">
					<p class="tiny muted">A few lines before and after, in that chat:</p>
					<ol>
						{#each c.context as l (l.id)}
							<li class:mark={l.reported}><span class="tiny muted">{when(l.at)} @{l.handle}</span> {l.hidden && !l.reported ? '(hidden by a moderator)' : l.body}{#if l.reported}<b class="tiny"> ← reported</b>{/if}</li>
						{/each}
					</ol>
				</div>
			{/if}
		{:else if c.messageGone}
			<p class="tiny muted">The message has gone from the server (each chat keeps its newest 500). The report is still here.</p>
		{:else}
			<p class="tiny muted">The reporter did not attach a message.</p>
		{/if}
		<form method="POST" use:enhance class="stack actions" data-actions={c.key}>
			<input type="hidden" name="key" value={c.key} />
			<input type="hidden" name="upTo" value={c.upTo} />
			{#if c.message && !c.message.hidden && c.target && !c.mismatch}
				<label class="row check"><input type="checkbox" name="alsoHide" value="yes" checked /> Also hide the message when I mute or ban</label>
			{/if}
			<div class="row wrap-row">
				{#if c.message && !c.message.hidden}<button class="btn" formaction="?/hide&sort={data.sort}">Hide message</button>{/if}
				{#if c.target && !c.mismatch}<button class="btn" formaction="?/mute24&sort={data.sort}">Mute 24 hours</button>{/if}
				<button class="btn ghost" formaction="?/dismiss&sort={data.sort}">Dismiss report</button>
			</div>
			{#if c.target && !c.mismatch}
				<details>
					<summary class="small">Mute 7 days, or ban from chat…</summary>
					<p class="tiny muted">A mute or a ban stops @{c.target.handle} posting anywhere in chats: rooms, squads, private chats and place chats. They can still play. They get a line in their feed with an appeal code. A ban lasts until you lift it.</p>
					<div class="row wrap-row">
						<button class="btn danger" formaction="?/mute7&sort={data.sort}" name="confirm" value="yes">Yes, mute @{c.target.handle} for 7 days</button>
						<button class="btn danger" formaction="?/ban&sort={data.sort}" name="confirm" value="yes">Yes, ban @{c.target.handle} from chat</button>
					</div>
				</details>
			{/if}
		</form>
	</article>
{/snippet}

{#snippet placeCase(p: PlaceCase)}
	<article class="card stack case" class:urgent={p.urgent} data-place-case={p.code}>
		<header class="stack head">
			<h3>{p.place} <span class="chip">Place chat</span> {#if p.urgent}<span class="chip bad">Urgent</span>{/if}</h3>
			<p class="small">
				By <b>@{p.author}</b> · <b>{plural(p.reporters, 'player')}</b> reported it · open {p.ageHours < 1 ? 'less than an hour' : plural(p.ageHours, 'hour')} · case <code>{p.code}</code>
				{#each p.reasons as r (r.reason)}<span class="chip" class:bad={r.reason === 'child' || r.reason === 'selfharm'}>{REASON[r.reason] ?? r.reason} ×{r.n}</span> {/each}
			</p>
			{#if p.preview}<p class="small">“{p.preview}”</p>{:else if p.kind === 'voice'}<p class="small">🎙️ A voice note. Listen on the place-chat page.</p>{/if}
		</header>
		<a class="btn" href="/admin/place?code={p.code}">Decide it on the place-chat page →</a>
	</article>
{/snippet}

<style>
	.tabs { gap: 6px; }
	.tabs a.on { background: var(--fg); color: var(--bg); }
	.sort { gap: 6px; }
	.sort a { text-decoration: none; color: var(--fg); }
	.sort a.on { background: var(--fg); color: var(--bg); }
	.case.urgent { border-color: color-mix(in srgb, var(--bad) 60%, var(--line)); }
	.case h3 { margin: 0; overflow-wrap: anywhere; }
	.case p { margin: 0; overflow-wrap: anywhere; }
	.head { gap: 4px; }
	.warn { background: color-mix(in srgb, var(--bad) 10%, var(--card)); border-radius: 10px; padding: 8px 10px; }
	.msg { margin: 0; padding: 8px 10px; border-left: 3px solid var(--line); background: var(--bg-2); border-radius: 6px; overflow-wrap: anywhere; }
	.msg.hid { opacity: 0.75; }
	.ctx ol { margin: 4px 0 0; padding-left: 18px; display: grid; gap: 3px; font-size: 0.85rem; }
	.ctx li { overflow-wrap: anywhere; }
	.ctx li.mark { background: color-mix(in srgb, var(--money) 14%, transparent); border-radius: 6px; padding: 2px 4px; }
	.check { display: flex; align-items: center; gap: 8px; min-height: var(--tap); color: var(--fg); font-size: 0.9rem; margin: 0; }
	.actions { gap: 10px; }
	details summary { min-height: var(--tap); display: flex; align-items: center; cursor: pointer; }
	details > div { margin-top: 8px; }
	.words { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
	.words li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
	.words li .tiny { flex: 1; min-width: 80px; }
	.act { display: grid; gap: 4px; padding-bottom: 8px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
	.act:last-child { border-bottom: 0; }
	.act.undone { opacity: 0.6; }
	.act p { margin: 0; }
	code { font-size: 0.9em; background: var(--bg-2); padding: 1px 4px; border-radius: 4px; }
	textarea { width: 100%; }
</style>
