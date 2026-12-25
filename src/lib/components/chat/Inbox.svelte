<script lang="ts">
	/**
	 * The inbox (SIM-SPEC §6.2): Requests, Chats (DMs and the squad, newest first), Rooms in two groups with locks and
	 * dots, the peek card, New message with search, the empty state. Polls /api/chat/inbox every 15 s while visible.
	 * Rooms open with "Where you are" (PLACE-CHAT-SPEC §3.1): one chip to the place chat where you stand (no dot, no
	 * number), a line at home, nothing in a cell or on holiday; worked out by the page from your player, not the server.
	 */
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Portrait from '#lib/components/Portrait.svelte';
	import PeekCard from './PeekCard.svelte';
	import { CHANNELS, CHAT_API, CHAT_LIMITS, PUBLIC_CHANNELS, type InboxData, type PeekData, type PublicChannel, type ThreadRow } from '#lib/sim/contract.ts';
	import type { Look } from '#lib/game/avatar.ts';
	import { badgeText, getJSON, markRequestsSeen, openProfile, postJSON, refusalText, rowTime, shareUnread } from './chat.ts';
	import { inertOthers } from '#lib/components/ui.ts';
	import { PC, type WhereHere } from '#lib/game/placeChatCopy.ts';
	import { tick, untrack } from 'svelte';

	let {
		initial = null,
		stamps = [],
		hasSquad = false,
		where = null
	}: {
		initial?: InboxData | null;
		/** display fallback for the room chips until the inbox answers (the server decides access) */
		stamps?: string[];
		hasSquad?: boolean;
		/** the place chat where you stand (null: place chats are off, or nothing to say) */
		where?: WhereHere | null;
	} = $props();

	// svelte-ignore state_referenced_locally
	let inbox = $state<InboxData | null>(initial);
	// svelte-ignore state_referenced_locally
	let loaded = $state(!!initial);
	let failed = $state(false);
	// "View" on the request banner lands here with the requests open
	let showRequests = $state(page.url.searchParams.get('requests') === '1');
	let note = $state('');

	async function load() {
		if (document.visibilityState !== 'visible') return;
		const r = await getJSON<InboxData>(CHAT_API.inbox);
		if (r.ok && r.data && Array.isArray(r.data.chats)) {
			inbox = r.data;
			failed = false;
			shareUnread(r.data.unread);
		} else if (!inbox) failed = true;
		loaded = true;
	}
	// a fresher page load (navigation, invalidateAll) replaces what the polls had
	$effect(() => {
		const i = initial;
		if (!i) return;
		inbox = i;
		loaded = true;
		shareUnread(i.unread);
	});
	$effect(() => {
		// only while visible: a hidden tab never polls; one poll on coming back
		let iv: ReturnType<typeof setInterval> | null = null;
		const start = () => {
			if (iv === null) iv = setInterval(load, CHAT_LIMITS.inboxPollMs);
		};
		const stop = () => {
			if (iv !== null) clearInterval(iv);
			iv = null;
		};
		const onVis = () => {
			if (document.visibilityState === 'visible') {
				load();
				start();
			} else stop();
		};
		if (document.visibilityState === 'visible') {
			if (!untrack(() => initial)) load();
			start();
		}
		document.addEventListener('visibilitychange', onVis);
		return () => {
			stop();
			document.removeEventListener('visibilitychange', onVis);
		};
	});

	const requests = $derived(inbox?.requests ?? []);
	// listed here: no banner for these later (RequestBanner)
	$effect(() => {
		markRequestsSeen(requests.map((r) => r.channel));
	});
	const chats = $derived(inbox?.chats ?? []);
	const squadRow = $derived(chats.some((c) => c.kind === 'squad'));
	/** every public room; until the inbox answers, the chips come from the stamps you hold (display only) */
	const rooms = $derived.by((): ThreadRow[] => {
		if (inbox?.rooms?.length) return inbox.rooms;
		const has = new Set(stamps);
		const abroad = stamps.some((s) => !['lagos', 'abuja', 'ph'].includes(s));
		return PUBLIC_CHANNELS.map((k) => {
			const d = CHANNELS[k];
			const open = d.opens === 'all' || (d.opens === 'abroad' ? abroad : d.opens.some((c) => has.has(c)));
			return { channel: k, kind: 'public', title: d.name, emoji: d.emoji, locked: !open, unlock: d.unlock, unread: 0, muted: false, state: 'ok', last: null } satisfies ThreadRow;
		});
	});
	const groups = $derived([
		{ key: 'ng', label: '🇳🇬 Nigeria', rows: rooms.filter((r) => CHANNELS[r.channel as PublicChannel]?.group !== 'abroad') },
		{ key: 'abroad', label: '✈️ Abroad', rows: rooms.filter((r) => CHANNELS[r.channel as PublicChannel]?.group === 'abroad') }
	]);

	const hrefOf = (r: ThreadRow) => (r.kind === 'dm' && r.other ? `/play/dm/${encodeURIComponent(r.other.handle)}` : `/play/chat?c=${encodeURIComponent(r.channel)}`);
	const nameOf = (r: ThreadRow) => (r.kind === 'dm' && r.other ? `@${r.other.handle}` : r.title);
	const preview = (r: ThreadRow) => (r.last ? `${r.last.mine ? 'You: ' : r.kind === 'squad' ? `@${r.last.handle}: ` : ''}${r.last.body}` : r.kind === 'squad' ? 'Your squad room' : 'Say hi');

	// ---- requests
	let acting = $state<string | null>(null);
	async function answer(r: ThreadRow, how: 'accept' | 'delete' | 'block') {
		if (acting) return;
		acting = r.channel;
		note = '';
		const res =
			how === 'block' && r.other
				? await postJSON<{ ok: true }>(CHAT_API.block, { handle: r.other.handle, on: true })
				: await postJSON<{ ok: true }>(CHAT_API.accept, { c: r.channel, accept: how === 'accept' });
		acting = null;
		if (!res.ok) {
			note = refusalText(res.error, { handle: r.other?.handle });
			return;
		}
		if (inbox) inbox = { ...inbox, requests: inbox.requests.filter((x) => x.channel !== r.channel) };
		if (how === 'accept' && r.other) {
			await goto(`/play/dm/${encodeURIComponent(r.other.handle)}`);
			return;
		}
		note = how === 'block' ? `Blocked @${r.other?.handle}.` : 'Request deleted.';
		if (!inbox?.requests.length) showRequests = false;
		load();
	}

	// ---- the peek card
	let peekOf = $state<string | null>(null);
	let peek = $state<PeekData | null>(null);
	let peekLoading = $state(false);
	let peekEl = $state<HTMLElement | null>(null);
	async function openPeek(c: string) {
		peekOf = c;
		peek = null;
		peekLoading = true;
		const r = await getJSON<PeekData>(`${CHAT_API.peek}?c=${encodeURIComponent(c)}`);
		if (peekOf !== c) return;
		peekLoading = false;
		if (r.ok && r.data && Array.isArray(r.data.messages)) peek = r.data;
	}
	$effect(() => {
		if (!peekOf) return;
		const release = inertOthers(['.hudwrap', '.nav', '[data-inbox]']);
		const before = document.activeElement as HTMLElement | null;
		tick().then(() => (peekEl?.querySelector<HTMLElement>('button, a') ?? peekEl)?.focus({ preventScroll: true }));
		return () => {
			release();
			queueMicrotask(() => {
				if (before && document.contains(before) && !before.closest('[inert]')) before.focus({ preventScroll: true });
			});
		};
	});

	// ---- new message: search by handle
	let composing = $state(false);
	let q = $state('');
	let found = $state<{ handle: string; look: Look | null; city: string }[]>([]);
	let searching = $state(false);
	let searchEl = $state<HTMLInputElement | null>(null);
	let timer: ReturnType<typeof setTimeout> | null = null;
	$effect(() => {
		const term = q.trim().replace(/^@/, '');
		if (timer) clearTimeout(timer);
		if (term.length < CHAT_LIMITS.searchMin) {
			found = [];
			searching = false;
			return;
		}
		searching = true;
		timer = setTimeout(async () => {
			const r = await getJSON<{ handle: string; look: Look | null; city: string }[]>(`${CHAT_API.search}?q=${encodeURIComponent(term)}`);
			if (q.trim().replace(/^@/, '') !== term) return;
			found = r.ok && Array.isArray(r.data) ? r.data.slice(0, CHAT_LIMITS.searchMax) : [];
			searching = false;
		}, 220);
		return () => {
			if (timer) clearTimeout(timer);
		};
	});
	function toggleNew() {
		composing = !composing;
		if (composing) queueMicrotask(() => searchEl?.focus());
	}
	function go(e: SubmitEvent) {
		e.preventDefault();
		const h = q.trim().replace(/^@/, '');
		if (h) goto(`/play/dm/${encodeURIComponent(h)}`);
	}
	const flag: Record<string, string> = { lagos: '🇳🇬', abuja: '🇳🇬', ph: '🇳🇬', london: '🇬🇧', toronto: '🇨🇦', houston: '🇺🇸' };
	const CITY: Record<string, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' };
</script>

<div class="inbox stack" data-inbox>
	<div class="ihead">
		<h1>Chats</h1>
		<button type="button" class="btn new" onclick={toggleNew} aria-expanded={composing} aria-controls="new-msg">✏️ New</button>
	</div>

	{#if composing}
		<form id="new-msg" class="card newbox" onsubmit={go} role="search">
			<label for="new-handle">Message someone</label>
			<div class="row" style="gap: 6px">
				<input id="new-handle" bind:this={searchEl} bind:value={q} placeholder="@handle" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="17" />
				<button class="btn primary" disabled={!q.trim()}>Go</button>
			</div>
			{#if q.trim().replace(/^@/, '').length >= CHAT_LIMITS.searchMin}
				<ul class="found" aria-label="Players" aria-busy={searching}>
					{#each found as f (f.handle)}
						<li><a class="frow" href="/play/dm/{encodeURIComponent(f.handle)}"><Portrait look={f.look} size={36} handle={f.handle} /><span class="grow"><b>@{f.handle}</b> <span class="tiny muted">{flag[f.city] ?? ''} {CITY[f.city] ?? f.city}</span></span><span class="tiny muted" aria-hidden="true">›</span></a></li>
					{:else}
						{#if !searching}<li class="tiny muted">Nobody by that name yet.</li>{/if}
					{/each}
				</ul>
			{/if}
		</form>
	{/if}

	{#if note}<p class="small muted" role="status">{note}</p>{/if}

	{#if requests.length}
		<section aria-label="Message requests">
			<button type="button" class="reqrow" onclick={() => (showRequests = !showRequests)} aria-expanded={showRequests} data-requests>
				<span class="ricon" aria-hidden="true">📨</span>
				<span class="grow"><b>Requests ({requests.length})</b>{' '}<span class="tiny muted">· people you have not talked to yet</span></span>
				<span aria-hidden="true">{showRequests ? '▾' : '›'}</span>
			</button>
			{#if showRequests}
				<ul class="reqs">
					{#each requests as r (r.channel)}
						<li class="req" data-request={r.other?.handle}>
							<div class="rtop">
								{#if r.other}<button type="button" class="pbtn" onclick={(e) => openProfile(r.other!.handle, e)} aria-label="@{r.other.handle}'s profile"><Portrait look={r.other.look} size={44} handle={r.other.handle} /></button>{/if}
								<a class="grow rtext" href={hrefOf(r)}><b>{nameOf(r)}</b><span class="prev" title={r.last?.body ?? ''}>{r.last?.body ?? ''}</span></a>
							</div>
							<div class="racts">
								<button type="button" class="btn primary" disabled={!!acting} onclick={() => answer(r, 'accept')}>Accept</button>
								<button type="button" class="btn" disabled={!!acting} onclick={() => answer(r, 'delete')}>Delete</button>
								<button type="button" class="btn ghost block-btn" disabled={!!acting} onclick={() => answer(r, 'block')}>Block</button>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}

	<section aria-labelledby="chats-h">
		<h2 id="chats-h" class="sh">Chats</h2>
		{#if chats.length}
			<ul class="rows">
				{#each chats as r (r.channel)}
					{@const unread = !r.muted && r.unread > 0}
					<li>
						<a class="crow" class:unread href={hrefOf(r)} data-chat={r.kind === 'dm' ? r.other?.handle : r.channel}>
							{#if r.kind === 'dm' && r.other}<Portrait look={r.other.look} size={44} handle={r.other.handle} />{:else}<span class="eav" aria-hidden="true">{r.emoji ?? '👥'}</span>{/if}
							<span class="mid">
								<span class="name">{nameOf(r)}</span>
								<span class="prev" title={preview(r)}>{preview(r)}</span>
							</span>
							<span class="side">
								{#if r.last}<span class="time" class:hot={unread}>{rowTime(r.last.at)}</span>{/if}
								{#if r.muted}<span class="muted-i" title="Muted" aria-label="Muted">🔕</span>{:else if unread}<span class="pill" aria-label="{r.unread} unread">{badgeText(r.unread)}</span>{/if}
							</span>
						</a>
					</li>
				{/each}
			</ul>
		{:else if loaded && !requests.length}
			<div class="empty card">
				<p>No chats yet. Say hi in Naija, or tap anyone's name.</p>
				<a class="btn primary" href="/play/chat?c=naija">🇳🇬 Go to Naija</a>
			</div>
		{:else if !loaded}
			<p class="tiny muted">Loading your chats…</p>
		{/if}
		{#if failed}<p class="tiny muted">Chats did not load. They will try again in a few seconds.</p>{/if}
		{#if !hasSquad && !squadRow}
			<a class="crow ghostrow" href="/play/chat?c=squad"><span class="eav" aria-hidden="true">👥</span><span class="mid"><span class="name">Squad</span><span class="prev" title="Make one, or join your guys with their code">Make one, or join your guys with their code</span></span><span class="side" aria-hidden="true">›</span></a>
		{/if}
	</section>

	<section aria-labelledby="rooms-h">
		<h2 id="rooms-h" class="sh">Rooms</h2>
		{#if where && where.kind !== 'none'}
			<div class="group" role="group" aria-label={PC.inboxGroup} data-where={where.kind}>
				<p class="gl">{PC.inboxGroup}</p>
				{#if where.kind === 'chat'}
					<div class="chips"><a class="rchip here" href="/play/chat?c=here" data-here-chip title={where.name}><span aria-hidden="true">📍</span> <span class="hn">{where.name}{where.shut ? ' · shut' : ''}</span></a></div>
				{:else}
					<p class="small muted">{where.kind === 'home' ? PC.inboxHome : PC.inboxResidential}</p>
				{/if}
			</div>
		{/if}
		{#each groups as g (g.key)}
			{#if g.rows.length}
				<div class="group" role="group" aria-label={g.label}>
					<p class="gl">{g.label}</p>
					<div class="chips">
						{#each g.rows as r (r.channel)}
							{#if r.locked}
								<button type="button" class="rchip locked" onclick={() => openPeek(r.channel)} data-room={r.channel}><span aria-hidden="true">{r.emoji}</span> {r.title} <span class="lock" aria-label="locked">🔒</span></button>
							{:else}
								<a class="rchip" href="/play/chat?c={r.channel}" data-room={r.channel}><span aria-hidden="true">{r.emoji}</span> {r.title}{#if !r.muted && r.unread > 0}<i class="rdot" aria-label="new messages"></i>{/if}</a>
							{/if}
						{/each}
					</div>
				</div>
			{/if}
		{/each}
	</section>
</div>

{#if peekOf}
	<div class="pk-backdrop" role="presentation" onclick={() => (peekOf = null)}></div>
	<div class="pk" role="dialog" aria-modal="true" aria-label="{CHANNELS[peekOf as PublicChannel]?.name ?? peekOf}, locked" bind:this={peekEl} onkeydown={(e) => { if (e.key === 'Escape') peekOf = null; }} tabindex="-1">
		<PeekCard channel={peekOf} {peek} loading={peekLoading} onclose={() => (peekOf = null)} />
	</div>
{/if}

<style>
	.inbox { gap: 14px; }
	.ihead { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
	.ihead h1 { font-size: 1.8rem; }
	.new { min-height: 44px; min-width: 44px; }
	.newbox { display: grid; gap: 8px; }
	.newbox label { margin: 0; }
	.found { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
	.frow { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 4px 6px; border-radius: 10px; text-decoration: none; min-width: 0; }
	.frow:hover, .frow:focus-visible { background: var(--bg-2); }
	.frow .grow { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.sh { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-family: var(--font-body); font-weight: 700; margin: 0 0 4px; }
	.rows { list-style: none; margin: 0; padding: 0; background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
	.rows li + li .crow { border-top: 1px solid var(--line); }
	.crow { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; align-items: center; gap: 12px; min-height: 64px; padding: 8px 12px; text-decoration: none; color: inherit; }
	.crow:hover, .crow:focus-visible { background: var(--bg-2); }
	.ghostrow { margin-top: 8px; border: 1px dashed var(--line); border-radius: var(--radius); }
	.eav { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--bg-2); font-size: 1.35rem; }
	.mid { display: grid; min-width: 0; gap: 2px; }
	.name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.crow.unread .name { font-weight: 800; }
	.prev { font-size: 0.85rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.crow.unread .prev { color: var(--fg); }
	.side { display: grid; justify-items: end; gap: 4px; font-variant-numeric: tabular-nums; }
	.time { font-size: 0.72rem; color: var(--muted); }
	.time.hot { color: #128c4b; font-weight: 700; }
	.pill { min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; background: #25d366; color: #06301a; font-size: 0.75rem; font-weight: 800; display: grid; place-items: center; }
	.muted-i { font-size: 0.9rem; }
	.reqrow { width: 100%; display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px 12px; border-radius: var(--radius); border: 1px solid var(--line); background: var(--card); font: inherit; color: inherit; text-align: left; cursor: pointer; }
	.ricon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: color-mix(in srgb, #25d366 18%, var(--bg-2)); font-size: 1.2rem; flex: none; }
	.reqs { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 8px; }
	.req { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 12px; display: grid; gap: 8px; }
	.rtop { display: flex; align-items: center; gap: 12px; min-width: 0; }
	.rtext { display: grid; min-width: 0; text-decoration: none; min-height: 44px; align-content: center; }
	.rtext .prev { white-space: nowrap; }
	.pbtn { padding: 0; border: 0; background: none; cursor: pointer; border-radius: 50%; min-width: 44px; min-height: 44px; display: grid; place-items: center; }
	.racts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
	.block-btn { color: var(--bad); }
	.empty { display: grid; gap: 10px; justify-items: start; }
	.group { display: grid; gap: 6px; margin-bottom: 10px; }
	.gl { font-size: 0.85rem; font-weight: 700; }
	.chips { display: flex; flex-wrap: wrap; gap: 8px; }
	.rchip { position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 8px 14px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); font: inherit; font-weight: 600; font-size: 0.9rem; color: inherit; text-decoration: none; cursor: pointer; white-space: nowrap; max-width: 100%; }
	.rchip.locked { background: var(--bg-2); color: var(--muted); border-style: dashed; }
	.rchip.here { border-color: color-mix(in srgb, #128c4b 45%, var(--line)); }
	.rchip .hn { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
	.lock { font-size: 0.8rem; }
	.rdot { position: absolute; top: 4px; right: 6px; width: 9px; height: 9px; border-radius: 50%; background: #25d366; box-shadow: 0 0 0 2px var(--card); }
	.pk-backdrop { position: fixed; inset: 0; z-index: 72; background: rgba(13, 18, 28, 0.5); }
	.pk { position: fixed; left: 0; right: 0; bottom: 0; z-index: 73; max-width: 520px; margin: 0 auto; padding: 0 10px calc(10px + env(safe-area-inset-bottom)); max-height: 100dvh; overflow: auto; outline: none; }
	@media (min-width: 640px) { .pk { top: 50%; bottom: auto; transform: translateY(-50%); } }
</style>
