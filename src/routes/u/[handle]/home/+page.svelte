<script lang="ts">
	/**
	 * A visit (HOME-SPEC §7): someone's room in 3D, read-only. Turn and zoom the view, tap a piece to
	 * see what it is and where it is sold. No edit controls: the stage stays in View mode.
	 */
	import type { PageProps } from './$types';
	import { enhance } from '$app/forms';
	import { afterNavigate, goto } from '$app/navigation';
	import type { WalkAction } from '#lib/components/WalkHud.svelte';
	import { devicePrefs } from '#lib/client/devicePrefs.svelte.ts';
	import Toasts from '#lib/components/Toasts.svelte';
	import RoomStage from '#lib/components/RoomStage.svelte';
	import { ABROAD_HOUSING, FOOD_GIFT } from '#lib/game/config.ts';
	import { fmtMoney } from '#lib/game/engine.ts';
	import { itemOf } from '#lib/game/home.ts';
	import { CITY_NAME } from '#lib/game/room.ts';
	import { toast } from '#lib/components/ui.ts';

	let { data }: PageProps = $props();
	const v = $derived(data.view);
	/** opened from inside the game (the Rooms board, a profile): the arrow goes back there */
	let cameFromApp = $state(false);
	afterNavigate(({ from }) => { cameFromApp = !!from; });
	const housingName = $derived(ABROAD_HOUSING[v.city]?.[v.housing]?.name ?? v.housing);
	const isMe = $derived(data.me?.handle.toLowerCase() === v.handle.toLowerCase());
	let picked = $state<number | null>(null);
	let yaw = $state(0);
	const piece = $derived(picked === null ? null : (v.pieces.find((p) => p.id === picked) ?? null));
	const item = $derived(piece ? itemOf(piece.key) : null);
	const canVisit = $derived(!!data.me && !isMe);

	/** WALK MODE (owner, 14 Oct): by a piece, "what is it and where is it sold" (the tap's card); by the door, out */
	function walkAct(near: number | 'door' | null): WalkAction | null {
		if (near === 'door') return { key: 'door', emoji: '🚪', label: 'Go outside', sub: `Back to @${v.handle}`, run: () => { if (cameFromApp) history.back(); else void goto(`/u/${v.handle}`); } };
		const pc = near === null ? null : v.pieces.find((p) => p.id === near);
		const it = pc ? itemOf(pc.key) : null;
		if (!pc || !it) return null;
		return { key: `piece:${pc.id}`, emoji: it.emoji, label: it.name, sub: 'Where it is sold', run: () => (picked = pc.id) };
	}
	/** the link, not a picture: the system share sheet on phones, the clipboard elsewhere */
	async function shareLink() {
		const { url, title, text } = data.share;
		try {
			if (navigator.share) {
				await navigator.share({ url, title, text });
				return;
			}
			await navigator.clipboard.writeText(url);
			toast('good', 'Link copied. Paste it anywhere.');
		} catch (e) {
			if ((e as Error)?.name !== 'AbortError') toast('bad', `Copy this link: ${url}`);
		}
	}
</script>

<svelte:head>
	<title>@{v.handle}'s room · Japa</title>
	<meta name="description" content={data.share.text} />
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="Japa" />
	<meta property="og:title" content={data.share.title} />
	<meta property="og:description" content={data.share.text} />
	<meta property="og:url" content={data.share.url} />
	<meta property="og:image" content={data.share.image} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={data.share.title} />
	<meta name="twitter:description" content={data.share.text} />
	<meta name="twitter:image" content={data.share.image} />
</svelte:head>

<div class="visit" data-visit={v.handle}>
	<header class="top wrap">
		<a class="back" href="/u/{v.handle}" aria-label={cameFromApp ? 'Back' : 'Back to the profile'} onclick={(e) => { if (cameFromApp) { e.preventDefault(); history.back(); } }}>←</a>
		<div class="grow">
			<p class="small"><b>@{v.handle}'s room</b></p>
			<p class="tiny muted">{housingName} · {CITY_NAME[v.city]}</p>
		</div>
		<span class="chip style" data-style={v.style} title="Style: how good the room looks (0 to 100)" aria-label="Style {v.style} of 100: how good the room looks">Style {v.style}</span>
		<button type="button" class="icon" aria-label="Share this room's link" title="Share the link" onclick={shareLink} data-share-link>🔗</button>
	</header>
	<div class="stagebox">
		<RoomStage view={v} mode="view" bind:yaw owner={data.home} winter={data.winter} onpick={(id) => (picked = id)} walkable walker={data.me?.look ?? null} walkAct={walkAct} walkTop={64} />
		{#if !data.home}
			{#if canVisit}
				<form class="note" method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="knock" /><input type="hidden" name="handle" value={v.handle} /><button type="submit" data-knock-note>Gone to work. 🚪 Knock.</button></form>
			{:else}
				<p class="note" role="status">Gone to work.</p>
			{/if}
		{/if}
		{#if piece && item}
			<div class="info card" role="status" data-info={piece.key}>
				<div class="row between">
					<p><b>{item.emoji} {item.name}</b></p>
					<button type="button" class="btn sm ghost" aria-label="Close" onclick={() => (picked = null)}>✕</button>
				</div>
				<p class="tiny muted">{item.blurb}</p>
				<p class="tiny" data-sold>{data.sold[piece.key] ?? 'Not sold in shops.'}</p>
			</div>
		{:else if devicePrefs.walk}
			<p class="hint tiny">Walk up to anything to see where it is sold.</p>
		{:else}
			<p class="hint tiny">Tap anything to see where it is sold. Turn the view with the round button.</p>
		{/if}
	</div>
	<footer class="foot wrap">
		{#if canVisit}
			<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="knock" /><input type="hidden" name="handle" value={v.handle} /><button class="btn">🚪 Knock</button></form>
			<form method="POST" action="?/social" use:enhance><input type="hidden" name="kind" value="foodGift" /><input type="hidden" name="handle" value={v.handle} /><button class="btn">🍲 Send a plate · {fmtMoney(FOOD_GIFT.price, 'NGN')}</button></form>
		{:else if isMe}
			<a class="btn primary" href="/play/home">Design your room</a>
		{:else}
			<a class="btn primary" href="/signup">Start your own japa</a>
		{/if}
		<a class="btn" href="/u/{v.handle}">Profile</a>
		<button type="button" class="btn" onclick={shareLink}>🔗 Share</button>
	</footer>
</div>
<Toasts />

<style>
	.visit {
		display: flex;
		flex-direction: column;
		height: 100dvh;
		background: var(--bg);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 56px;
		padding-top: 6px;
		padding-bottom: 6px;
		width: 100%;
	}
	.back {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		margin-left: -10px;
		text-decoration: none;
		font-size: 1.3rem;
	}
	.style {
		background: #1d2433;
		color: #fff;
		border-color: transparent;
		min-height: 32px;
	}
	.stagebox {
		position: relative;
		flex: 1 1 auto;
		min-height: 0;
	}
	.icon {
		width: 44px;
		height: 44px;
		flex: 0 0 auto;
		border-radius: 50%;
		border: 1px solid var(--line);
		background: var(--card);
		font-size: 1.05rem;
		cursor: pointer;
	}
	.note {
		position: absolute;
		left: 50%;
		top: 12px;
		transform: translateX(-50%);
		margin: 0;
		padding: 6px 12px;
		border-radius: 999px;
		background: #fffbea;
		border: 1px solid #f5d77a;
		font-size: 0.82rem;
		font-weight: 600;
		white-space: nowrap;
	}
	form.note {
		padding: 0;
	}
	.note button {
		min-height: 44px;
		padding: 0 16px;
		border: 0;
		border-radius: 999px;
		background: transparent;
		font: inherit;
		color: inherit;
		cursor: pointer;
	}
	.info {
		position: absolute;
		left: 12px;
		right: 12px;
		bottom: 12px;
		max-width: 380px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 10px 12px;
	}
	.hint {
		position: absolute;
		right: 12px;
		bottom: 14px;
		left: 66px;
		color: #e2e8f0;
		text-align: right;
		pointer-events: none;
	}
	.foot {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		padding-top: 8px;
		padding-bottom: calc(10px + env(safe-area-inset-bottom));
		width: 100%;
	}
	.foot form {
		display: contents;
	}
	@media (min-width: 900px) {
		/* the header and footer span the canvas, not a narrow column over it */
		.top.wrap,
		.foot.wrap {
			max-width: none;
			padding-inline: 24px;
		}
	}
</style>
