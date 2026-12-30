<script lang="ts">
	/**
	 * A new message request, once (update 3: a request used to be an 8 px dot on the Chats tab, easy to miss):
	 * "@x wants to message you · View" under the HUD, with their face and the first words. It goes after 20 s, on ✕ or
	 * on View (the inbox with Requests open). Each request shows once per device (chat.ts seenRequests); the Chats tab
	 * keeps a labelled count until you answer. Nothing shows on the inbox (it lists them) or inside a thread.
	 * Nav mounts it and hands it the request count it already polls, so it asks the inbox only when that count grows.
	 */
	import Portrait from '#lib/components/Portrait.svelte';
	import { CHAT_API, type InboxData } from '#lib/sim/contract.ts';
	import type { Look } from '#lib/game/avatar.ts';
	import { getJSON, markRequestsSeen, seenRequests } from './chat.ts';

	let { requests = 0, quiet = false }: { requests?: number; quiet?: boolean } = $props();

	let shown = $state<{ handle: string; look: Look | null; body: string; more: number } | null>(null);
	/** the count we last looked into */
	let looked = -1;
	let busy = false;
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;

	async function check(retry = true) {
		if (busy) return;
		busy = true;
		const r = await getJSON<InboxData>(CHAT_API.inbox);
		busy = false;
		if (!r.ok || !Array.isArray(r.data?.requests)) {
			// the inbox answers once every 3 s: another fetch got there first
			if (retry && r.status === 429) retryTimer = setTimeout(() => check(false), 3500);
			return;
		}
		const seen = seenRequests();
		const fresh = r.data.requests.filter((x) => x.other && !seen.has(x.channel)).sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0));
		markRequestsSeen(r.data.requests.map((x) => x.channel));
		if (!fresh.length) return;
		const top = fresh[0];
		shown = { handle: top.other!.handle, look: top.other!.look, body: top.last?.body ?? '', more: fresh.length - 1 };
		clearTimeout(hideTimer);
		hideTimer = setTimeout(() => (shown = null), 20_000);
	}
	$effect(() => {
		const n = requests;
		if (quiet) return;
		if (n <= 0) {
			looked = 0;
			return;
		}
		if (n === looked) return;
		looked = n;
		check();
	});
	$effect(() => () => {
		clearTimeout(hideTimer);
		clearTimeout(retryTimer);
	});
	// the inbox or a thread came up: they show the request themselves
	$effect(() => {
		if (quiet) shown = null;
	});
</script>

{#if shown && !quiet}
	<div class="reqbanner" role="status" data-request-banner={shown.handle}>
		<a class="rb-main" href="/play/chat?requests=1" onclick={() => (shown = null)}>
			<Portrait look={shown.look} size={36} handle={shown.handle} />
			<span class="rb-text">
				<b class="rb-who">@{shown.handle} wants to message you{shown.more > 0 ? ` (+${shown.more} more)` : ''}</b>
				{#if shown.body}<span class="rb-prev">{shown.body}</span>{/if}
			</span>
			<span class="rb-view">View ›</span>
		</a>
		<button type="button" class="rb-x" aria-label="Dismiss the message request notice" onclick={() => (shown = null)}>✕</button>
	</div>
{/if}

<style>
	/* under the HUD, beneath the toasts (they come and go; this one waits) */
	.reqbanner {
		position: fixed;
		z-index: 79;
		top: calc(var(--hud-h, 56px) + 8px);
		left: 0;
		right: 0;
		margin: 0 auto;
		width: calc(100% - 24px);
		max-width: 560px;
		display: flex;
		align-items: stretch;
		background: #fff;
		color: var(--fg);
		border: 1px solid color-mix(in srgb, #25d366 45%, var(--line));
		border-left: 4px solid #25d366;
		border-radius: 12px;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.28);
		animation: drop 0.2s ease-out;
	}
	.rb-main {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 56px;
		padding: 6px 4px 6px 10px;
		color: inherit;
		text-decoration: none;
	}
	.rb-text {
		display: grid;
		min-width: 0;
		flex: 1;
		gap: 1px;
	}
	/* a long handle wraps to a second line rather than cutting "wants to message you" */
	.rb-who {
		font-size: 0.9rem;
		line-height: 1.2;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.rb-prev {
		font-size: 0.8rem;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.rb-view {
		flex: none;
		font-weight: 800;
		font-size: 0.9rem;
		color: #128c4b;
		padding: 0 4px;
	}
	.rb-x {
		flex: none;
		appearance: none;
		background: none;
		border: 0;
		border-left: 1px solid var(--line);
		min-width: 44px;
		min-height: 44px;
		color: var(--muted);
		font: inherit;
		cursor: pointer;
	}
	@keyframes drop {
		from { transform: translateY(-8px); opacity: 0; }
	}
	@media (prefers-reduced-motion: reduce) {
		.reqbanner { animation: none; }
	}
</style>
