<script lang="ts">
	import Portrait from '#lib/components/Portrait.svelte';
	import { openProfile } from '#lib/components/chat/chat.ts';
	import RoomCard from '#lib/components/RoomCard.svelte';
	import ShareSheet from '#lib/components/ShareSheet.svelte';
	import VerifyButton from '#lib/components/VerifyButton.svelte';
	import { AREAS, CARS, DESTS, NG_CITY_INFO, shownCount } from '#lib/game/config.ts';
	import { fmtMoney, netWorthNaira } from '#lib/game/engine.ts';
	import { isNgCity } from '#lib/game/types.ts';
	import { cardMe, type ShareSource } from '#lib/share/share.ts';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	// ?rooms=<city> opens the Rooms tab (HOME-SPEC §7); the chips below keep it open while they reload the board
	let tab = $state<'top' | 'fastest' | 'generous' | 'rooms'>(untrack(() => (data.roomsTab ? 'rooms' : 'top')));
	const flag: Record<string, string> = { lagos: '🇳🇬', abuja: '🇳🇬', ph: '🇳🇬', london: '🇬🇧', toronto: '🇨🇦', houston: '🇺🇸' };
	const CITY: Record<string, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'PH', london: 'London', toronto: 'Toronto', houston: 'Houston' };
	const rows = $derived(tab === 'rooms' ? [] : data.boards[tab]);
	const TABS = [['top', '💰 Rich List'], ['fastest', '✈️ Fastest japa'], ['generous', '💸 Most sent home'], ['rooms', '🛋️ Rooms']] as const;
	/** a Rooms board link: same page, other city or bracket (the dev-only ?verified=1 rides along) */
	function roomsHref(city: string, b?: string) {
		const q = new URLSearchParams({ rooms: city });
		if (b) q.set('b', b);
		if (page.url.searchParams.get('verified') === '1') q.set('verified', '1');
		return `?${q}`;
	}
	const rb = $derived(data.rooms);
	/** the rooms are the best-looking thing in the game: the top of the board shows them, the rest stay a table */
	const SHOWCASE = 6;
	const shown = $derived(rb.rows.slice(0, SHOWCASE));
	const rest = $derived(rb.rows.slice(SHOWCASE));
	// a phone's tab row scrolls: opened on Rooms (?rooms=…), bring that tab into view
	$effect(() => {
		if (tab === 'rooms') untrack(() => document.getElementById('tab-rooms')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
	});
	const roomsOnList = $derived(rb.rows.some((r) => r.handle.toLowerCase() === (data.player?.handle?.toLowerCase() ?? '')));
	// tablist keys: left/right move between boards
	function arrows(e: KeyboardEvent) {
		if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
		e.preventDefault();
		const i = TABS.findIndex(([k]) => k === tab);
		tab = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0];
		document.getElementById(`tab-${tab}`)?.focus();
	}
	const days = (r: { japaAt: number | null; createdAt: number }) => (r.japaAt ? `${((r.japaAt - r.createdAt) / 86_400_000).toFixed(1)}d` : '—');
	const meHandle = $derived(data.player?.handle?.toLowerCase() ?? '');
	const onList = $derived(rows.some((r) => r.handle.toLowerCase() === meHandle));
	// your own place, pinned under the table when you are not in the top 25
	const mine = $derived.by(() => {
		const rk = data.ranks;
		if (!rk) return null;
		if (rk.unverified) return { rank: null, value: 'Verify your email to rank' };
		if (tab === 'top') return rk.top ? { rank: rk.top.rank, value: rk.top.score.toLocaleString() } : null;
		if (tab === 'fastest') return rk.fastest ? { rank: rk.fastest.rank, value: `${(rk.fastest.japaMs / 86_400_000).toFixed(1)}d` } : { rank: null, value: 'Not japa\'d yet' };
		return rk.generous ? { rank: rk.generous.rank, value: `₦${rk.generous.sentHomeNaira.toLocaleString()}` } : { rank: null, value: 'Nothing sent yet' };
	});
	// your Japa Rich List cover (§5): only with a place on the Rich List board, which needs a verified email
	const forbesRank = $derived(tab === 'top' && data.ranks?.top ? data.ranks.top.rank : null);
	let cover = $state<ShareSource | null>(null);
	function openCover() {
		const p = data.player;
		if (!p || !forbesRank) return;
		const car = p.car ? CARS[p.car] : null;
		const city = isNgCity(p.city) ? NG_CITY_INFO[p.city].name : (Object.values(DESTS).find((d) => d.city === p.city)?.cityName ?? p.city);
		cover = {
			type: 'forbes',
			me: cardMe(p, data.view?.fx),
			data: {
				rank: forbesRank,
				netWorth: fmtMoney(netWorthNaira(p, Date.now()), 'NGN'),
				sentHome: `₦${(p.sentHomeNaira ?? 0).toLocaleString('en-NG')}`,
				car: car ? car.name : 'Danfo (standing)',
				nick: car?.nick,
				city,
				flag: flag[p.city] ?? '🇳🇬',
				score: p.score,
				...((p.props ?? []).length && !p.hideHouses ? { houses: `Houses: ${(p.props ?? []).length} (${[...new Set((p.props ?? []).map((x) => AREAS[x.area]?.name ?? x.area))].join(', ')})` } : {})
			}
		};
	}
</script>

<div class="stack">
	<h1 class="sr-only">Leaderboards</h1>
	{#if data.verify}
		<!-- the boards rank verified emails only: the way to a place is here, not a dead end -->
		<div class="card stack" style="gap: 8px" data-verify-card>
			<p class="small"><b>Verify your email to rank.</b> The boards count verified players only. Check Inbox and Spam for <b class="mono">{data.verify.masked}</b>, or send the link again.</p>
			<VerifyButton block />
		</div>
	{/if}
	<div class="kpi">
		<div class="card"><b>{data.stats.players.toLocaleString()}</b><span class="tiny muted">lives</span></div>
		<div class="card"><b>{data.stats.abroad.toLocaleString()}</b><span class="tiny muted">japa'd</span></div>
		<!-- Wave 0.4 (owner default 6): an online count shows only at 50 or more, never "0 online" -->
		{#if shownCount(data.stats.online) !== null}<div class="card"><b>{data.stats.online.toLocaleString()}</b><span class="tiny muted">online now</span></div>{/if}
	</div>
	<div class="tabs" role="tablist" aria-label="Leaderboard">
		{#each TABS as [k, name] (k)}
			<button type="button" role="tab" id="tab-{k}" class="btn sm {tab === k ? 'on' : ''}" aria-selected={tab === k} aria-controls="board-panel" tabindex={tab === k ? 0 : -1} onclick={() => (tab = k)} onkeydown={arrows}>{name}</button>
		{/each}
	</div>
	{#if tab === 'rooms'}
	<div class="card" role="tabpanel" id="board-panel" aria-labelledby="tab-rooms" data-rooms-board="{rb.city}:{rb.bracket}">
		<div class="chips" role="group" aria-label="City">
			{#each rb.chips.cities as c (c.city)}
				<a class="btn sm {c.on ? 'on' : ''}" href={roomsHref(c.city)} aria-current={c.on ? 'true' : undefined} data-sveltekit-replacestate data-sveltekit-reset="false" data-room-city={c.city}><span class="flag" aria-hidden="true">{flag[c.city]}</span> {CITY[c.city]}</a>
			{/each}
		</div>
		<div class="chips" role="group" aria-label="Home size">
			{#each rb.chips.brackets as b (b.bracket)}
				<a class="btn sm {b.on ? 'on' : ''}" href={roomsHref(rb.city, b.bracket)} aria-current={b.on ? 'true' : undefined} data-sveltekit-replacestate data-sveltekit-reset="false" data-room-bracket={b.bracket}>{b.chip}</a>
			{/each}
		</div>
		<h2 class="h3" style="margin: 10px 0 6px">{rb.label}</h2>
		{#if shown.length}
			<div class="showcase">
				{#each shown as r, i (r.handle)}
					<div class="rc" class:you={r.handle.toLowerCase() === meHandle} data-room-row={r.handle}>
						<span class="rank" class:podium={i < 3}>#{i + 1}</span>
						<RoomCard handle={r.handle} title="@{r.handle}{r.verified ? ' ✓' : ''}" sub={r.housingName} href="/u/{r.handle}/home" cta="Visit" />
					</div>
				{/each}
			</div>
		{/if}
		<table class="table board">
			{#if rest.length || !shown.length}<thead><tr><th>#</th><th>Player</th><th class="num">Style</th></tr></thead>{/if}
			<tbody>
				{#each rest as r, j (r.handle)}
					{@const i = j + SHOWCASE}
					<tr class:you={r.handle.toLowerCase() === meHandle} class:podium={i < 3} data-room-row={r.handle}>
						<td class="muted">{i + 1}</td>
						<td class="who"><span class="row" style="gap: 6px; display: inline-flex; vertical-align: middle"><Portrait look={r.look} size={28} handle={r.handle} profile /></span> <a href="/u/{r.handle}/home" aria-label="Visit @{r.handle}'s room">@{r.handle}</a> {#if r.verified}<span class="good tiny">✓</span>{/if} <span class="tiny muted">{r.housingName}</span></td>
						<td class="num">{r.style}</td>
					</tr>
				{:else}
					{#if !shown.length}<tr><td colspan="3" class="muted tiny">No rooms here yet. <a href="/play/home">Design yours</a> and be first.</td></tr>{/if}
				{/each}
				{#if !roomsOnList && (rb.me || rb.meNote)}
					<tr class="you pinned">
						<td class="muted">{rb.me?.rank ?? '–'}</td>
						<td class="who"><b>You</b> <span class="tiny muted">@{data.player?.handle}</span></td>
						<td class="num {rb.me ? '' : 'tiny muted'}">{#if rb.me}{rb.me.style}{:else}<a href="/play/home">{rb.meNote}</a>{/if}</td>
					</tr>
				{/if}
			</tbody>
		</table>
		<p class="tiny muted" style="margin-top: 8px">Style 0–100 from your room's pieces, paint, floor, light and layout. Boards are per city and home size, so a face-me only competes with other face-mes.{rb.verifiedOnly ? ' Verified players only.' : ''} Tap a name to visit.</p>
	</div>
	{:else}
	<div class="card" role="tabpanel" id="board-panel" aria-labelledby="tab-{tab}">
		<table class="table board">
			<thead><tr><th>#</th><th>Player</th><th class="num" title={tab === 'top' ? 'Net worth in thousands of naira, plus milestone points' : undefined}>{tab === 'top' ? 'Score' : tab === 'fastest' ? 'Days' : 'Sent home'}</th></tr></thead>
			<tbody>
				{#each rows as r, i (r.handle)}
					<tr class:you={r.handle.toLowerCase() === meHandle} class:podium={i < 3}>
						<td class="muted">{i + 1}</td>
						<td class="who">{#if forbesRank && r.handle.toLowerCase() === meHandle}<button type="button" class="btn sm share" onclick={openCover} aria-label="Share your Japa Rich List cover">📤 Share</button>{/if}<span class="row" style="gap: 6px; display: inline-flex; vertical-align: middle"><Portrait look={r.look} size={28} handle={r.handle} profile />{flag[r.city]}</span> <a href="/u/{r.handle}" onclick={(e) => openProfile(r.handle, e)}>@{r.handle}</a> {#if r.verified}<span class="good tiny">✓</span>{/if} <span class="tiny muted">{r.phase === 'done' ? 'returnee' : ''}</span>{#if tab === 'top' && 'housesLine' in r && r.housesLine}<span class="tiny muted hl" data-houses-line>🔑 {r.housesLine}</span>{/if}</td>
						<td class="num">{tab === 'top' ? r.score.toLocaleString() : tab === 'fastest' ? days(r) : `₦${r.sentHomeNaira.toLocaleString()}`}</td>
					</tr>
				{:else}
					<tr><td colspan="3" class="muted tiny">Nobody yet. Be first.</td></tr>
				{/each}
				{#if mine && !onList}
					<tr class="you pinned">
						<td class="muted">{mine.rank ?? '–'}</td>
						<td class="who">{#if forbesRank}<button type="button" class="btn sm share" onclick={openCover} aria-label="Share your Japa Rich List cover">📤 Share</button>{/if}<b>You</b> <span class="tiny muted">@{data.player?.handle}</span></td>
						<td class="num {mine.rank ? '' : 'tiny muted'}">{mine.value}</td>
					</tr>
				{/if}
			</tbody>
		</table>
		<p class="tiny muted" style="margin-top: 8px">{tab === 'top' ? 'Score: net worth in thousands of naira, plus milestone points. ' : ''}✓ = verified email. Advertisers see verified counts only.{forbesRank ? ' Tap Share on your row for your Japa Rich List cover.' : ''}</p>
	</div>
	{/if}
</div>

<ShareSheet source={cover} onclose={() => (cover = null)} />
<style>
	/* fixed columns: a long handle ends in "…" instead of pushing the row onto two lines */
	.board { table-layout: fixed; }
	/* the rank column fits a four-digit rank ("1028") on your pinned row */
	.board th:first-child { width: 3.4em; }
	.board td:first-child { font-variant-numeric: tabular-nums; white-space: nowrap; }
	.board th.num { width: 6.8em; }
	/* the brand face's contextual alternates draw "12x" as "12×": handles must read as typed */
	.board td.who { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-ligatures: no-contextual; }
	/* the handle stays inline so a long one is cut with "…" instead of vanishing whole; the padding keeps a 44 px tall hit area */
	.board td.who a { display: inline; padding: 12px 0; margin: 0; }
	.board tr.podium td:first-child { font-weight: 700; color: var(--money); }
	.board tr.you td { background: color-mix(in srgb, var(--accent) 10%, transparent); }
	.board tr.pinned td { border-top: 2px dashed var(--line); }
	.hl { display: block; margin-top: 2px; }
	/* your own place stays in view above the bottom bar while the board scrolls */
	.board tr.pinned td { position: sticky; bottom: calc(52px + env(safe-area-inset-bottom)); background: color-mix(in srgb, var(--accent) 10%, var(--card)); box-shadow: 0 -6px 10px -8px rgba(16, 24, 40, 0.25); }
	/* the top rooms, as pictures: two across on a phone, three on a wide screen */
	.showcase { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 10px; }
	@media (min-width: 900px) { .showcase { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
	.showcase .rc { position: relative; min-width: 0; }
	.showcase .rc.you :global(.rcard) { border-color: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent); }
	.showcase .rank { position: absolute; right: 8px; top: 8px; z-index: 1; padding: 2px 8px; border-radius: 999px; background: rgba(255, 255, 255, 0.92); color: var(--fg); font: 700 0.74rem var(--font-body); }
	.showcase .rank.podium { background: var(--money); color: #fff; }
	.showcase :global(.rcard .body p) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-ligatures: no-contextual; }
	/* your own row's share button sits in front of the name, so a long handle still ends in "…" */
	.board .share { float: right; position: relative; min-height: 32px; padding: 2px 10px; margin-left: 6px; }
	/* drawn 32 px tall inside the row; a 44 px tap zone */
	.board .share::before { content: ''; position: absolute; inset: -6px -2px; border-radius: inherit; }
	/* Rooms board chips: they wrap rather than scroll, so every city shows; thumb-sized */
	.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
	.chips .btn { min-height: 44px; display: inline-flex; align-items: center; text-decoration: none; white-space: nowrap; }
</style>
