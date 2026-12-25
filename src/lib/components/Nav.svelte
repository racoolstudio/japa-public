<script lang="ts">
	/**
	 * The bottom bar (SIM-SPEC §6.1): City · Japa · Chats · Me · Phone. The Chats tab carries the unread badge
	 * (DMs + squad, "99+" cap) and a labelled count of message requests ("✉ 1", update 3: it was an 8 px dot); a new
	 * request also gets one banner (RequestBanner). Gist and the Rich List live in the Phone.
	 * Hidden on thread pages: a thread is full screen.
	 */
	import { page } from '$app/state';
	import { CHAT_API, CHAT_LIMITS, type UnreadCounts } from '#lib/sim/contract.ts';
	import { UNREAD_EVENT, badgeText, isThreadPage } from '#lib/components/chat/chat.ts';
	import RequestBanner from '#lib/components/chat/RequestBanner.svelte';

	let { onphone, phoneOpen = false }: { onphone?: () => void; phoneOpen?: boolean } = $props();
	const items = [
		{ href: '/play', ic: '🏙️', label: 'City' },
		{ href: '/play/japa', ic: '✈️', label: 'Japa' },
		{ href: '/play/chat', ic: '💬', label: 'Chats' },
		{ href: '/play/me', ic: '👤', label: 'Me' }
	];
	// the world map (/play/world) is the Japa desk's big map: the Japa tab stays lit there; a DM is part of Chats
	const on = (href: string) =>
		href === '/play'
			? page.url.pathname === '/play'
			: page.url.pathname.startsWith(href) || (href === '/play/japa' && page.url.pathname.startsWith('/play/world')) || (href === '/play/chat' && page.url.pathname.startsWith('/play/dm/'));

	const fromLoad = $derived((page.data as { chat?: UnreadCounts }).chat ?? null);
	let fresh = $state<UnreadCounts | null>(null);
	// a newer layout load wins over an older poll
	$effect(() => {
		if (fromLoad) fresh = null;
	});
	const counts = $derived(fresh ?? fromLoad);
	const total = $derived(counts?.total ?? 0);
	const requests = $derived(counts?.requests ?? 0);
	// a thread is full screen; ?c=squad without a squad is the make-or-join card, a normal page
	const hidden = $derived(isThreadPage(page.url, page.data as { view?: unknown; squad?: unknown }));
	/** the inbox lists the requests itself */
	const onInbox = $derived(page.url.pathname === '/play/chat' && !page.url.searchParams.get('c'));

	let busy = false;
	async function refresh() {
		if (busy || document.visibilityState !== 'visible') return;
		busy = true;
		try {
			const r = await fetch(CHAT_API.unread);
			if (r.ok) {
				const j = (await r.json()) as UnreadCounts;
				if (typeof j?.total === 'number') fresh = j;
			}
		} catch {
			/* offline: keep the last numbers */
		} finally {
			busy = false;
		}
	}
	$effect(() => {
		// only while the tab is visible: a hidden tab never polls
		let iv: ReturnType<typeof setInterval> | null = null;
		const start = () => {
			if (iv === null) iv = setInterval(refresh, CHAT_LIMITS.unreadPollMs);
		};
		const stop = () => {
			if (iv !== null) clearInterval(iv);
			iv = null;
		};
		const onVis = () => {
			if (document.visibilityState === 'visible') {
				refresh();
				start();
			} else stop();
		};
		// the inbox and threads hand over fresher numbers as soon as they have them
		const onCounts = (e: Event) => {
			const d = (e as CustomEvent<UnreadCounts>).detail;
			if (d && typeof d.total === 'number') fresh = d;
		};
		if (document.visibilityState === 'visible') start();
		document.addEventListener('visibilitychange', onVis);
		window.addEventListener(UNREAD_EVENT, onCounts);
		return () => {
			stop();
			document.removeEventListener('visibilitychange', onVis);
			window.removeEventListener(UNREAD_EVENT, onCounts);
		};
	});
</script>

{#if !hidden}
	<nav class="nav" aria-label="Main">
		<div class="inner">
			{#each items as it (it.href)}
				{@const lit = on(it.href) && !phoneOpen}
				<a href={it.href} class:on={lit} aria-current={lit ? 'page' : undefined} data-tab={it.label.toLowerCase()}>
					<span class="ic" aria-hidden="true">{it.ic}{#if it.href === '/play/chat'}{#if total > 0}<i class="badge" data-badge>{badgeText(total)}</i>{/if}{#if requests > 0}<i class="req" class:both={total > 0} data-requests-badge title="{requests} message request{requests === 1 ? '' : 's'}">✉&nbsp;{badgeText(requests)}</i>{/if}{/if}</span>{it.label}{#if it.href === '/play/chat' && (total > 0 || requests > 0)}<span class="sr-only">{total > 0 ? `, ${total} unread` : ''}{requests > 0 ? `, ${requests} message request${requests === 1 ? '' : 's'}` : ''}</span>{/if}
				</a>
			{/each}
			<a href="/play/chat" class:on={phoneOpen} data-tab="phone" onclick={(e) => { if (onphone) { e.preventDefault(); onphone(); } }}><span class="ic" aria-hidden="true">📱</span>Phone</a>
		</div>
	</nav>
{/if}
<RequestBanner {requests} quiet={hidden || onInbox} />

<style>
	/* five tabs, each ≥ 64 px wide at 360 px and ≥ 52 px tall */
	nav.nav .inner { grid-template-columns: repeat(5, minmax(64px, 1fr)); }
	nav.nav a { min-height: 52px; justify-content: center; }
	.ic { position: relative; display: inline-block; }
	.badge { position: absolute; top: -6px; left: calc(100% - 6px); min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: #25d366; color: #06301a; font: 800 0.72rem/18px var(--font-body); font-style: normal; text-align: center; box-shadow: 0 0 0 2px var(--card); font-variant-numeric: tabular-nums; }
	/* message requests: an amber pill with an envelope, on the icon's right (left of it when the unread badge is there) */
	.req { position: absolute; top: -6px; left: calc(100% - 6px); height: 18px; padding: 0 5px; border-radius: 999px; background: #f59e0b; color: #3b2300; font: 800 0.68rem/18px var(--font-body); font-style: normal; white-space: nowrap; box-shadow: 0 0 0 2px var(--card); font-variant-numeric: tabular-nums; }
	.req.both { left: auto; right: calc(100% - 4px); }
</style>
