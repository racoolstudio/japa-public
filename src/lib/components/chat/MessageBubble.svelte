<script lang="ts">
	/**
	 * One message (SIM-SPEC §6.4): mine on the right in green, theirs on the left in white; the avatar (28 px) and handle
	 * only at the top of their group; the time inside the bubble, bottom right. Links are plain text (anti-scam).
	 * A squad invite is a card with a Join button that posts the existing squadJoin.
	 * Place chats (PLACE-CHAT-SPEC §3.2) add `onmenu`: a 44 × 44 ⋯ in the gutter beside the bubble (theirs to the right,
	 * mine to the left) and a 500 ms long press open the message sheet; a voice note comes in as `children` (the row, the
	 * face, the handle and the ⋯ stay here). Rooms and DMs pass none of these and are unchanged.
	 */
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import Portrait from '#lib/components/Portrait.svelte';
	import { safe } from '#lib/components/ui.ts';
	import { bubbleTime, openProfile, type Bubble } from './chat.ts';

	let {
		m,
		mine,
		first,
		last,
		showWho = true,
		inSquad = false,
		onretry,
		onmenu,
		menuLabel = 'More options for this message',
		note = '',
		faded = false,
		children
	}: {
		m: Bubble;
		mine: boolean;
		/** the first bubble of its group: avatar and handle */
		first: boolean;
		last: boolean;
		/** rooms and squads name the sender; a DM does not need to */
		showWho?: boolean;
		/** you are already in a squad: the Join button explains instead of failing */
		inSquad?: boolean;
		onretry?: (m: Bubble) => void;
		/** place chats: the gutter ⋯ and the long press open the message sheet (`from` gets focus back when it closes) */
		onmenu?: (m: Bubble, from: HTMLElement) => void;
		menuLabel?: string;
		/** a small line under the text: "Hidden while a moderator checks it." */
		note?: string;
		/** a message that is gone or hidden for you: grey, its words replaced, no menu */
		faded?: boolean;
		/** the bubble itself when it is not text (a voice note): 72 % of the row, at most 320 px */
		children?: Snippet;
	} = $props();
	const invite = $derived(m.kind === 'squadInvite');
	const squadName = $derived(m.meta?.squad ?? 'their squad');
	let joined = $state(false);

	// ---- the long press (500 ms; a move of 10 px, a lift or a scroll cancels it). Android also sends `contextmenu`.
	let moreBtn = $state<HTMLButtonElement | null>(null);
	let row = $state<HTMLDivElement | null>(null);
	let pressT: ReturnType<typeof setTimeout> | null = null;
	let pressAt: { x: number; y: number } | null = null;
	let fired = false;
	const menuOn = $derived(!!onmenu && !faded && !m.tmp);
	function openMenu() {
		if (!onmenu || !menuOn) return;
		onmenu(m, moreBtn ?? row ?? document.body);
	}
	function cancelPress() {
		if (pressT) clearTimeout(pressT);
		pressT = null;
		pressAt = null;
	}
	function down(e: PointerEvent) {
		if (!menuOn || e.button > 0) return;
		// a control inside the bubble (play, the waveform, speed, the handle) keeps its own press
		if ((e.target as Element).closest('button, a, input, [role="slider"]')) return;
		fired = false;
		pressAt = { x: e.clientX, y: e.clientY };
		pressT = setTimeout(() => {
			pressT = null;
			fired = true;
			swallowLiftClick();
			openMenu();
		}, 500);
	}
	/**
	 * The menu opens while the finger is still down. On a touchscreen the click that follows the lift lands on whatever is
	 * under the finger by then: a report reason. Swallow that one click (until 400 ms after the lift; 10 s at most).
	 */
	function swallowLiftClick() {
		const swallow = (ev: Event) => {
			ev.preventDefault();
			ev.stopPropagation();
			done();
		};
		const lift = () => setTimeout(done, 400);
		const cap = setTimeout(done, 10_000);
		function done() {
			window.removeEventListener('click', swallow, true);
			window.removeEventListener('pointerup', lift, true);
			window.removeEventListener('pointercancel', lift, true);
			clearTimeout(cap);
		}
		window.addEventListener('click', swallow, true);
		window.addEventListener('pointerup', lift, true);
		window.addEventListener('pointercancel', lift, true);
	}
	function move(e: PointerEvent) {
		if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 10) cancelPress();
	}
	function ctx(e: MouseEvent) {
		if (!menuOn || (e.target as Element).closest('a, input')) return;
		e.preventDefault();
		cancelPress();
		if (!fired) openMenu();
		fired = false;
	}
	$effect(() => () => cancelPress());
</script>

<div
	class="msg"
	class:mine
	class:first
	class:last
	class:named={showWho && !mine}
	class:withmenu={!!onmenu}
	class:retrying={!!m.failed && !children}
	class:voice={!!children}
	data-mid={m.id}
	data-mine={mine ? '1' : '0'}
	bind:this={row}
	onpointerdown={onmenu ? down : undefined}
	onpointermove={onmenu ? move : undefined}
	onpointerup={onmenu ? cancelPress : undefined}
	onpointercancel={onmenu ? cancelPress : undefined}
	onpointerleave={onmenu ? cancelPress : undefined}
	oncontextmenu={onmenu ? ctx : undefined}
	role="presentation"
>
	{#if showWho && !mine}
		<span class="av">
			{#if first}<button type="button" class="avbtn" onclick={(e) => openProfile(m.handle, e)} aria-label="@{m.handle}'s profile"><Portrait look={m.look} size={28} handle={m.handle} /></button>{/if}
		</span>
	{/if}
	{#if onmenu && mine}
		<button type="button" class="more" bind:this={moreBtn} onclick={openMenu} aria-label={menuLabel} aria-haspopup="dialog" disabled={!menuOn} data-more>⋯</button>
	{/if}
	{#if children}
		<div class="vwrap" data-vwrap>
			{#if showWho && !mine && first}<a class="who" href="/u/{m.handle}" onclick={(e) => openProfile(m.handle, e)}>@{m.handle}</a>{/if}
			{@render children()}
		</div>
	{:else if invite}
		<div class="bubble invite" class:failed={!!m.failed}>
			{#if showWho && !mine && first}<a class="who" href="/u/{m.handle}" onclick={(e) => openProfile(m.handle, e)}>@{m.handle}</a>{/if}
			<p class="inv">👥 {mine ? `You invited them to ${squadName}` : `Join ${squadName}`}</p>
			{#if !mine && m.meta?.code}
				{#if joined}
					<p class="tiny good">You joined {squadName}.</p>
				{:else if inSquad}
					<p class="tiny muted">Leave your squad first to join this one.</p>
				{:else}
					<form method="POST" action="?/social" use:enhance={safe({ after: () => (joined = true) })}>
						<input type="hidden" name="kind" value="squadJoin" />
						<input type="hidden" name="code" value={m.meta.code} />
						<button class="btn sm primary join">Join</button>
					</form>
				{/if}
			{/if}
			<span class="at">{bubbleTime(m.at)}</span>
		</div>
	{:else}
		<div class="bubble" class:pending={m.pending} class:failed={!!m.failed} class:faded>
			{#if showWho && !mine && first}<a class="who" href="/u/{m.handle}" onclick={(e) => openProfile(m.handle, e)}>@{m.handle}</a>{/if}
			<span class="sr-only">{mine ? 'You' : `@${m.handle}`}:</span>
			<p class="body">{m.body}</p>
			{#if note}<p class="note">{note}</p>{/if}
			<span class="at">
				{bubbleTime(m.at)}{#if mine && !faded}{#if m.pending}<span class="tick" aria-label="sending" title="Sending">🕓</span>{:else if m.failed}<span class="tick" aria-hidden="true">⚠️</span>{:else}<span class="tick ok" aria-label="sent" title="Sent">✓</span>{/if}{/if}
			</span>
		</div>
	{/if}
	{#if onmenu && !mine}
		<button type="button" class="more" bind:this={moreBtn} onclick={openMenu} aria-label={menuLabel} aria-haspopup="dialog" disabled={!menuOn} data-more>⋯</button>
	{/if}
	{#if m.failed && !children}
		<button type="button" class="retry" onclick={() => onretry?.(m)}>Not sent · Retry</button>
	{/if}
</div>

<style>
	/* every rule starts at .msg: app.css still styles the old chat (.msg .bubble, .msg .av, .msg .who, .msg .at) */
	.msg { display: flex; align-items: flex-end; gap: 6px; margin-top: 2px; flex-wrap: wrap; }
	.msg.first { margin-top: 8px; }
	.msg.mine { justify-content: flex-end; }
	.msg .av { width: 28px; flex: none; align-self: flex-start; display: block; }
	/* a 44 px button around the 28 px face, taking only the face's room in the row */
	.msg .avbtn { padding: 0; border: 0; background: none; cursor: pointer; border-radius: 50%; width: 44px; height: 44px; margin: -8px; display: grid; place-items: center; }
	.msg .avbtn:focus-visible { outline: 3px solid #2f7de1; outline-offset: -4px; }
	.msg .bubble { max-width: 78%; min-width: 0; padding: 6px 9px 4px; border: 0; border-radius: 10px; background: var(--bubble-theirs, #fff); color: var(--bubble-fg, var(--fg)); box-shadow: 0 1px 0.5px rgba(11, 20, 26, 0.13); font-size: 0.95rem; line-height: 1.35; overflow-wrap: anywhere; word-break: break-word; position: relative; }
	.msg.mine .bubble { background: var(--bubble-mine, #d9fdd3); }
	.msg.first:not(.mine) .bubble { border-top-left-radius: 2px; }
	.msg.first.mine .bubble { border-top-right-radius: 2px; }
	.msg .bubble.pending { opacity: 0.85; }
	.msg .bubble.failed { background: color-mix(in srgb, var(--bad) 14%, var(--card)); outline: 1px solid color-mix(in srgb, var(--bad) 45%, transparent); }
	.msg .who { display: inline-block; font-size: 0.8rem; font-weight: 700; color: #1f7aa8; text-decoration: none; padding: 2px 0; }
	.msg .body { white-space: pre-wrap; margin: 0; }
	.msg .at { display: inline-flex; float: right; margin: 6px 0 -2px 10px; font-size: 12px; line-height: 1; color: var(--bubble-muted, #667781); font-variant-numeric: tabular-nums; gap: 3px; align-items: center; white-space: nowrap; text-align: right; }
	.msg .tick { font-size: 12px; }
	.msg .tick.ok { color: #53bdeb; font-weight: 800; }
	/* place chats promise no read receipts: a grey tick, never WhatsApp's "seen" blue (rooms and DMs keep theirs) */
	.msg.withmenu .tick.ok { color: var(--bubble-muted, #667781); }
	.msg .invite { min-width: min(200px, 100%); display: grid; gap: 6px; }
	.msg .invite .at { justify-self: end; float: none; margin: 0; }
	.msg .inv { font-weight: 700; }
	.msg .join { min-height: 44px; width: 100%; }
	.msg .retry { flex-basis: 100%; text-align: right; background: none; border: 0; color: var(--bad); font: inherit; font-size: 0.78rem; font-weight: 700; min-height: 44px; padding: 0 4px; cursor: pointer; }
	.msg:not(.mine) .retry { text-align: left; }
	/* place chats (PLACE-CHAT-SPEC §3.2, §4.6): the gutter always fits the 44 px ⋯ (face 28 + gap 6 + gap 6 + 44 = 84 for theirs) */
	.msg.withmenu { flex-wrap: nowrap; }
	.msg.withmenu:not(.mine) .bubble { max-width: min(78%, calc(100% - 84px)); }
	.msg.withmenu.mine .bubble { max-width: min(78%, calc(100% - 50px)); }
	.msg.withmenu .bubble { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
	.msg .more { flex: none; align-self: center; width: 44px; height: 44px; border: 0; border-radius: 50%; background: none; color: var(--bubble-muted, #667781); font: inherit; font-size: 1.15rem; font-weight: 800; line-height: 1; cursor: pointer; opacity: 0.7; }
	.msg .more:hover, .msg .more:focus-visible { opacity: 1; background: color-mix(in srgb, var(--card) 60%, transparent); }
	.msg .more:focus-visible { outline: 3px solid #2f7de1; outline-offset: -3px; }
	.msg .more:disabled { visibility: hidden; }
	.msg .vwrap { flex: none; width: 72%; max-width: 320px; min-width: 0; display: grid; gap: 2px; }
	.msg .vwrap .who { justify-self: start; padding: 0 2px; }
	.msg .bubble.faded { background: color-mix(in srgb, var(--bubble-theirs, #fff) 70%, transparent); color: var(--bubble-muted, #667781); font-style: italic; box-shadow: none; outline: 1px dashed color-mix(in srgb, var(--bubble-muted, #667781) 45%, transparent); }
	.msg .note { margin: 2px 0 0; font-size: 0.75rem; color: var(--bubble-muted, #667781); font-style: italic; }
	/* a failed voice note keeps its Retry inside C's bubble; a failed text in a place chat wraps under, as in rooms */
	.msg.withmenu:has(.retry) { flex-wrap: wrap; }
	/* (Safari before 15.4 has no :has(): the same, by class) */
	.msg.withmenu.retrying { flex-wrap: wrap; }
</style>
