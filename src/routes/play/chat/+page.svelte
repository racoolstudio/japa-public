<script lang="ts">
	/**
	 * /play/chat (SIM-SPEC §6.1): no `c` is the inbox; `?c=<key>` is a room or squad thread, full screen.
	 * `?c=squad` without a squad shows the make-or-join card.
	 * `?c=here` is the place chat where you stand (PLACE-CHAT-SPEC §3.1), never a place key in the URL; a refusal (not 18+
	 * or unanswered, no checked email, nowhere with a chat) is a plain page under the HUD, so "Answer it" can open its age card.
	 */
	import type { PageProps } from './$types';
	import { enhance } from '$app/forms';
	import VerifyButton from '#lib/components/VerifyButton.svelte';
	import { page } from '$app/state';
	import Inbox from '#lib/components/chat/Inbox.svelte';
	import Thread from '#lib/components/chat/Thread.svelte';
	import PlaceThread from '#lib/components/chat/PlaceThread.svelte';
	import { openProfile } from '#lib/components/chat/chat.ts';
	import { CHANNELS, type InboxData, type PeekData, type PublicChannel, type WireMessage } from '#lib/sim/contract.ts';
	import type { PlaceRefusal, PlaceThreadData } from '#lib/sim/placeChat.ts';
	import { isChatPlace } from '#lib/game/placeChat.ts';
	import { PC, whereHere } from '#lib/game/placeChatCopy.ts';
	import { ageAnswered } from '#lib/game/engine.ts';
	import { askAge } from '#lib/components/deadEnds.ts';
	import type { City } from '#lib/game/types.ts';

	let { data }: PageProps = $props();

	/** the layout's squad has members; the thread load's may not */
	type Squad = { id: number; name: string; code: string; owner?: boolean; members?: { handle: string; city: string }[] } | null;
	/** the load's shape (builder A, §8.3), read loosely so an older server still renders */
	type ChatLoad = {
		view?: 'inbox' | 'thread' | 'place';
		inbox?: InboxData | null;
		/** the inbox: place chats are not switched off */
		placeChats?: boolean;
		/** ?c=here: the place chat, or why not */
		thread?: PlaceThreadData | null;
		refusal?: PlaceRefusal | null;
		channel?: string;
		title?: string;
		emoji?: string;
		locked?: boolean;
		peek?: PeekData | null;
		messages?: WireMessage[];
		squad?: Squad;
		members?: number;
		lastRead?: number | null;
		muted?: boolean | null;
		user?: { id: number; handle: string } | null;
		player: { handle: string; stamps?: City[]; city: City; at?: string | null; detainedUntil?: number | null; vacationUntil?: number | null; cooldowns?: { adultAt?: number } };
	};
	const d = $derived(data as unknown as ChatLoad);
	const c = $derived(page.url.searchParams.get('c'));
	const view = $derived(d.view ?? (c ? 'thread' : 'inbox'));
	const squadless = $derived(c === 'squad' && !d.squad);
	/** until the thread load carries the members (asked of A), the phone's squad has them: fetched once per squad */
	let fetched = $state<{ id: number; members: { handle: string; city: string }[] } | null>(null);
	$effect(() => {
		const sq = d.squad;
		if (!sq || sq.members || fetched?.id === sq.id) return;
		let alive = true;
		fetch('/api/phone')
			.then((r) => (r.ok ? r.json() : null))
			.then((j: { squad?: { id: number; members: { handle: string; city: string }[] } | null } | null) => {
				if (alive && j?.squad?.id === sq.id) fetched = { id: sq.id, members: j.squad.members };
			})
			.catch(() => {});
		return () => {
			alive = false;
		};
	});
	const members = $derived(d.squad?.members ?? (fetched && fetched.id === d.squad?.id ? fetched.members : []));
	const channel = $derived(d.channel ?? c ?? 'naija');
	const kind = $derived(channel.startsWith('squad:') ? 'squad' : channel.startsWith('dm:') ? 'dm' : 'public');
	const def = $derived(CHANNELS[channel as PublicChannel] ?? null);
	const CITY: Record<string, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' };
	const title = $derived(kind === 'squad' ? (d.squad?.name ?? d.title ?? 'Squad') : (d.title ?? def?.name ?? channel));
	const emoji = $derived(kind === 'squad' ? '👥' : (d.emoji ?? def?.emoji ?? '💬'));
	const subtitle = $derived.by(() => {
		if (kind === 'squad') return members.length ? `${members.length} member${members.length === 1 ? '' : 's'}` : 'Your squad';
		if (typeof d.members === 'number') return `${d.members.toLocaleString()} member${d.members === 1 ? '' : 's'}`;
		if (!def) return '';
		if (def.opens === 'all') return 'Everyone in Japa';
		if (def.opens === 'abroad') return "Everyone who has japa'd";
		return `Everyone who has been to ${def.opens.map((x) => CITY[x] ?? x).join(' or ')}`;
	});
	const me = $derived({ id: d.user?.id ?? -1, handle: d.player.handle });
	const socialAction = $derived(`?/social${c ? `&c=${encodeURIComponent(c)}` : ''}`);

	// ---- the place chat (?c=here). Once a thread is on screen it stays: its own poll answers `away` and keeps the
	// "Something wrong there? [Report]" path, which a fresh load (invalidateAll every 90 s) would otherwise replace
	let placeShown = $state<PlaceThreadData | null>(null);
	$effect(() => {
		if (c !== 'here') placeShown = null;
		else if (d.view === 'place' && d.thread && !placeShown) placeShown = d.thread;
	});
	const placeThread = $derived(c === 'here' ? (placeShown ?? (d.view === 'place' ? (d.thread ?? null) : null)) : null);
	/** the inbox's "Where you are" (§3.1), from the layout's player; hidden while place chats are switched off */
	const where = $derived(d.placeChats === false ? null : whereHere({ city: d.player.city, at: d.player.at, detainedUntil: d.player.detainedUntil, vacationUntil: d.player.vacationUntil }, Date.now(), isChatPlace));
	const answered = $derived(ageAnswered(d.player as Parameters<typeof ageAnswered>[0]));
</script>

{#if squadless}
	<div class="stack">
		<a class="btn sm ghost sqback" href="/play/chat">‹ Chats</a>
		<h1 class="sr-only">Chat · Squad</h1>
		<div class="card stack" style="gap: 10px">
			<h2>👥 No squad yet</h2>
			<p class="small muted">A squad is your own small room. Make one and share the code, or join your guys with theirs.</p>
			<form method="POST" action={socialAction} use:enhance class="row" style="gap: 6px"><input type="hidden" name="kind" value="squadCreate" /><input name="name" aria-label="New squad name" placeholder="New squad name" maxlength="30" required /><button class="btn primary">Create</button></form>
			<form method="POST" action={socialAction} use:enhance class="row" style="gap: 6px"><input type="hidden" name="kind" value="squadJoin" /><input name="code" aria-label="Invite code" placeholder="Invite code" maxlength="24" required autocapitalize="characters" autocomplete="off" spellcheck="false" /><button class="btn">Join</button></form>
		</div>
	</div>
{:else if c === 'here' && placeThread}
	{#key placeThread.room.channel}
		<PlaceThread data={placeThread} handle={d.player.handle} />
	{/key}
{:else if c === 'here'}
	<!-- no place chat for you here: the reason, with its fix (§2.4, §3.11) -->
	{@const r = d.refusal}
	<div class="stack placeno" data-place-refusal={r?.code ?? ''}>
		<a class="btn sm ghost sqback" href="/play/chat">‹ Chats</a>
		<h1 class="sr-only">Place chat</h1>
		<div class="card stack" style="gap: 10px">
			{#if r?.code === 'age' && !answered}
				<p>💬 {PC.ageAsk}</p>
				<button type="button" class="btn primary tap" onclick={() => askAge()} data-age-answer>{PC.ageAnswer}</button>
			{:else if r?.code === 'age'}
				<p>💬 {PC.ageMinor}</p>
			{:else if r?.code === 'verify'}
				<p>{r.error || PC.verifyRead}</p>
				<VerifyButton block />
			{:else}
				<p>{r?.error || PC.locked}</p>
				<a class="btn tap" href="/play">Back to the map</a>
			{/if}
		</div>
	</div>
{:else if view === 'inbox'}
	<!-- no c, or a room key the server does not know: the inbox -->
	<Inbox initial={d.inbox ?? null} stamps={d.player.stamps ?? [d.player.city]} hasSquad={!!d.squad} {where} />
{:else}
	{#key channel}
		<Thread
			{channel}
			kind={kind === 'dm' ? 'public' : kind}
			{title}
			{emoji}
			{subtitle}
			messages={d.messages ?? []}
			{me}
			locked={!!d.locked}
			peek={d.peek ?? null}
			lastRead={d.lastRead ?? null}
			muted={d.muted ?? null}
			inSquad={!!d.squad}
			label={kind === 'squad' ? (/squad/i.test(title) ? `Message ${title}` : `Message Squad ${title}`) : undefined}
			top={kind === 'squad' && d.squad ? squadCard : undefined}
		/>
	{/key}
{/if}

{#snippet squadCard()}
	{#if d.squad}
		<details class="card sq">
			<summary><span class="grow"><b><bdi>{d.squad.name}</bdi></b> · invite code <code>{d.squad.code}</code></span><span class="tiny muted">{members.length || ''} ▾</span></summary>
			{#if d.squad.owner}
				<!-- AUTHZ-1: the owner's tools (the server checks ownership; ?/social squadKick / squadRotate, the same as POST /api/squad) -->
				<ul class="tiny mem owned" data-squad-owner>
					{#each members as m (m.handle)}
						<li class="row between">
							<a href="/u/{m.handle}" onclick={(e) => openProfile(m.handle, e)}>@<bdi>{m.handle}</bdi></a>
							{#if m.handle.toLowerCase() !== me.handle.toLowerCase()}
								<form method="POST" action={socialAction} use:enhance><input type="hidden" name="kind" value="squadKick" /><input type="hidden" name="handle" value={m.handle} /><button class="btn sm ghost tap" aria-label="Remove @{m.handle} from the squad">Remove</button></form>
							{:else}<span class="muted">you</span>{/if}
						</li>
					{/each}
				</ul>
				<form method="POST" action={socialAction} use:enhance><input type="hidden" name="kind" value="squadRotate" /><button class="btn sm tap">New code</button> <span class="tiny muted">Old invites stop working.</span></form>
			{:else}
				<p class="tiny mem">{#each members as m, i (m.handle)}{i ? ', ' : ''}<a href="/u/{m.handle}" onclick={(e) => openProfile(m.handle, e)}>@<bdi>{m.handle}</bdi></a>{/each}</p>
			{/if}
			<form method="POST" action={socialAction} use:enhance><input type="hidden" name="kind" value="squadLeave" /><button class="btn sm ghost leave">Leave the squad</button></form>
		</details>
	{/if}
{/snippet}

<style>
	.sqback { align-self: flex-start; min-height: 44px; }
	.sq { padding: 0 12px; display: grid; }
	.sq summary { display: flex; align-items: center; gap: 8px; min-height: 44px; cursor: pointer; list-style: none; font-size: 0.85rem; }
	.sq summary::-webkit-details-marker { display: none; }
	.sq[open] { padding-bottom: 10px; gap: 8px; }
	.mem a { display: inline-block; padding: 8px 0; }
	.owned { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
	.owned li { align-items: center; gap: 8px; }
	.tap { min-height: 44px; }
	code { font-weight: 700; letter-spacing: 0.06em; }
	.leave { min-height: 44px; }
	.placeno p { margin: 0; }
</style>
