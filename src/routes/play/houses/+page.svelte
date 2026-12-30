<script lang="ts">
	/**
	 * The Houses app (PROPERTY-SPEC §5.1): Rent, Buy, Mine. A rented home is never yours; a home you buy is. Everything
	 * money-shaped arrives as page data from the server (housesView), and every button posts to ?/act like the rest of
	 * the game. On top of every tab: the quit notice (with its countdown) and the piece your landlord is holding.
	 */
	import type { PageProps } from './$types';
	import { onMount, tick, untrack } from 'svelte';
	import { invalidateAll, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import ActForm from '#lib/components/ActForm.svelte';
	import RentTab from '#lib/components/houses/RentTab.svelte';
	import BuyTab from '#lib/components/houses/BuyTab.svelte';
	import MineTab from '#lib/components/houses/MineTab.svelte';
	import { cap1, countdown, deadline, lc1, noticeParts, payable, shortHint } from '#lib/components/houses/fmt.ts';
	import { itemOf } from '#lib/game/home.ts';
	import { keeperOf, landlordOf, tenureOf } from '#lib/game/houses.ts';
	import { convert, fmtMoney } from '#lib/game/money.ts';
	import { ABROAD_HOUSING } from '#lib/game/config.ts';
	import { CITY_NAME } from '#lib/game/room.ts';
	import { cardMe } from '#lib/share/share.ts';
	import { AREAS, PROPERTIES } from '#lib/game/property.ts';

	let { data }: PageProps = $props();
	const p = $derived(data.player);
	const h = $derived(data.houses);
	const v = $derived(data.view);
	const ts = $derived(Math.max(1, v.timeScale ?? 1));
	const me = $derived(cardMe(p, v.fx));

	type Tab = 'rent' | 'buy' | 'mine';
	const TABS: { key: Tab; name: string; emoji: string }[] = [
		{ key: 'rent', name: 'Rent', emoji: '🔑' },
		{ key: 'buy', name: 'Buy', emoji: '🏷️' },
		{ key: 'mine', name: 'Mine', emoji: '🏠' }
	];
	const asked = page.url.searchParams.get('tab');
	// ?tab= wins; else your houses if you have any, else renting
	let tab = $state<Tab>(asked === 'rent' || asked === 'buy' || asked === 'mine' ? asked : untrack(() => ((data.player.props ?? []).length ? 'mine' : 'rent')));
	function pick(t: Tab) {
		tab = t;
		const u = new URL(page.url.href);
		u.searchParams.set('tab', t);
		try {
			replaceState(u, page.state);
		} catch {
			/* before the router starts: the tab still switches */
		}
	}

	/**
	 * ?area=<AREAS key> (CITY-ALIVE §3.3): from a doorstep on the map, "Rent in this area" and "Houses for sale near
	 * here". That area's home comes first in Rent and its listings first in Buy, ringed; "Show all" drops the filter.
	 */
	const areaAsked = page.url.searchParams.get('area');
	let area = $state<string | null>(areaAsked && Object.hasOwn(AREAS, areaAsked) ? areaAsked : null);
	const areaDef = $derived(area ? AREAS[area] : null);
	/** the housing key a house in that area is drawn as (Yaba: the self-con) */
	const areaShell = $derived(area ? (Object.values(PROPERTIES).find((d) => d.area === area)?.shell ?? null) : null);
	const nearArea = (key: string) => !!area && PROPERTIES[key]?.area === area;
	const areaSale = $derived(areaDef ? (h.listings[areaDef.city] ?? []).filter((l) => nearArea(l.listing.key)) : []);
	const areaRent = $derived(areaShell ? (h.rent.quotes.find((q) => q.key === areaShell) ?? null) : null);
	/** the view the tabs draw: the area's rows first (stable), nothing else changes */
	const hv = $derived.by(() => {
		if (!areaDef) return h;
		const first = <T,>(xs: T[], hit: (x: T) => boolean) => [...xs.filter(hit), ...xs.filter((x) => !hit(x))];
		return {
			...h,
			listings: { ...h.listings, [areaDef.city]: first(h.listings[areaDef.city] ?? [], (l) => nearArea(l.listing.key)) },
			rent: { ...h.rent, quotes: first(h.rent.quotes, (q) => q.key === areaShell) }
		};
	});
	function clearArea() {
		area = null;
		const u = new URL(page.url.href);
		u.searchParams.delete('area');
		try {
			replaceState(u, page.state);
		} catch {
			/* before the router starts */
		}
	}
	// ring the area's rows once the tab has drawn them (the tabs are not this page's components)
	$effect(() => {
		const t = tab;
		const sel = !areaDef ? [] : t === 'rent' ? (areaShell ? [`[data-quote="${areaShell}"]`] : []) : t === 'buy' ? areaSale.map((l) => `[data-listing="${l.listing.i}"]`) : [];
		let alive = true;
		tick().then(() => {
			if (!alive) return;
			for (const el of document.querySelectorAll('.houses .near-area')) el.classList.remove('near-area');
			const els = sel.flatMap((s) => [...document.querySelectorAll<HTMLElement>(`.houses ${s}`)]);
			for (const el of els) el.classList.add('near-area');
			els[0]?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
		});
		return () => {
			alive = false;
		};
	});

	let now = $state(Date.now());
	const notices = $derived(h.rent.leases.filter((l) => l.notice && l.arrears > 0));
	const held = $derived(p.held && p.held.until > now ? p.held : null);
	const heldName = $derived(held ? (itemOf(held.piece.key)?.name ?? 'your thing') : '');
	const tenure = $derived(tenureOf(p, p.city));
	const dot: Record<Tab, boolean> = $derived({
		rent: notices.length > 0 || !!held,
		buy: false,
		mine: h.props.some((x) => x.applicants.length > 0 || x.units.some((u) => (u.tenant?.arrears ?? 0) > 0))
	});

	/** the moments the server will have news: a notice running out, an applicant arriving or leaving, a title, Saturday */
	const dueTimes = $derived(
		[
			p.rentDueAt,
			p.held?.until,
			...h.rent.leases.map((l) => l.notice?.until),
			...h.props.flatMap((x) => [x.titleReadyAt, x.listing && x.applicants.length < 3 ? x.listing.nextAt : null, ...x.applicants.map((a) => a.expires), ...x.units.map((u) => u.tenant?.notice?.until)])
		].filter((t): t is number => typeof t === 'number' && t > 0)
	);
	onMount(() => {
		const opened = Date.now();
		const done = new Set<number>();
		let last = 0;
		const iv = setInterval(() => {
			now = Date.now();
			if (document.visibilityState !== 'visible') return;
			// only what comes due while the page is open (older ones were settled by the load that brought them), at most every 3 s
			const hit = dueTimes.filter((t) => t > opened - 60_000 && now >= t + 400 && !done.has(t));
			if (hit.length && now - last > 3000) {
				for (const t of hit) done.add(t);
				last = now;
				invalidateAll();
			}
		}, 1000);
		return () => clearInterval(iv);
	});
</script>

<div class="stack houses" data-houses>
	<header class="card stack head" style="gap: 6px">
		<div class="row between wrap-row" style="gap: 6px 8px; align-items: center">
			<h1 class="title">🔑 Houses</h1>
			<span class="chip" data-tenure={tenure}>{tenure === 'owned' ? '🏠 Your own house' : tenure === 'rented' ? `🔑 Renting from ${landlordOf(p.leases?.[p.city]?.landlord).short}` : '🛏️ Staying at a friend\'s'}</span>
		</div>
		<p class="tiny muted">A rented home is never yours. A home you buy is.</p>
		<p class="small">In {CITY_NAME[p.city]}: <b>{ABROAD_HOUSING[p.city]?.[p.housing]?.name ?? p.housing}</b> · cash <b class="money">{fmtMoney(p.cash, p.currency)}</b></p>
	</header>

	{#each notices as l (l.city)}
		{@const short = payable(p) < convert(l.arrears, l.cur, p.currency, now)}
		<div class="card danger banner" data-notice-banner={l.city}>
			<div class="grow">
				<p class="small"><b>📜 Quit notice{l.city !== p.city ? ` in ${CITY_NAME[l.city]}` : ''}.</b> {cap1(l.landlord.short)} takes the {l.city === p.city ? 'room' : 'place'} back in <b class="mono">{countdown((l.notice?.until ?? now) - now)}</b>, on {deadline(l.notice?.until ?? now)}. Pay {fmtMoney(l.arrears, l.cur)}{noticeParts(l.arrears, l.cur) ? `: ${noticeParts(l.arrears, l.cur)}` : ''}.</p>
				{#if short}
					<p class="tiny bad" data-short>{shortHint(p)}</p>
				{:else}
					<p class="tiny muted">The whole compound has read it. Twice.</p>
				{/if}
			</div>
			<ActForm type="payArrears" params={{ city: l.city }} cls="btn sm primary" label="Pay {fmtMoney(l.arrears, l.cur)}" disabled={short} />
		</div>
	{/each}
	{#if held}
		<div class="card danger banner" data-held={held.piece.key}>
			<div class="grow">
				<p class="small"><b>📦 {keeperOf(landlordOf(held.landlord))} is holding your {lc1(heldName)} "for the balance".</b> Pay {fmtMoney(held.owed, held.cur)} by {deadline(held.until)} or it goes to the mechanic at the junction.</p>
				<p class="tiny muted"><span class="mono">{countdown(held.until - now)} left.</span> The balance is what you owed, less the caution {landlordOf(held.landlord).short} kept.{payable(p) < convert(held.owed, held.cur, p.currency, now) ? ` ${shortHint(p)}` : ''}</p>
			</div>
			<ActForm type="payArrears" params={{ city: held.city }} cls="btn sm primary" label="Pay {fmtMoney(held.owed, held.cur)}" disabled={payable(p) < convert(held.owed, held.cur, p.currency, now)} />
		</div>
	{/if}

	<nav class="tabs" aria-label="Houses">
		{#each TABS as t (t.key)}
			<button type="button" class="btn sm {tab === t.key ? 'on' : ''}" aria-pressed={tab === t.key} data-tab={t.key} onclick={() => pick(t.key)}>{t.emoji} {t.name}{#if t.key === 'mine' && h.props.length} <span class="count">{h.props.length}</span>{/if}{#if dot[t.key]}<i class="dot"></i>{/if}</button>
		{/each}
	</nav>

	{#if areaDef && tab !== 'mine'}
		<div class="card areanote" data-area-filter={area} role="status">
			<p class="small grow"><b>📍 Near {areaDef.name}</b>{#if tab === 'buy'}{' · '}{areaSale.length ? `${areaSale.length} for sale this week, ringed below` : 'nothing for sale there this week'}{:else if areaRent}{' · '}{areaRent.name}, ringed below{/if}</p>
			<button type="button" class="btn sm ghost" onclick={clearArea} data-area-clear>Show all</button>
		</div>
	{/if}

	{#if tab === 'rent'}
		<RentTab {p} h={hv} {now} />
	{:else if tab === 'buy'}
		<BuyTab {p} h={hv} {now} {me} />
	{:else}
		<MineTab {p} {h} {now} {ts} {me} ongo={pick} />
	{/if}
</div>

<style>
	.title { font-size: 1.5rem; line-height: 1.1; }
	.banner { display: flex; gap: 10px; align-items: center; padding: 12px; }
	.count { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: rgba(0, 0, 0, 0.12); font-size: 0.7rem; }
	.tabs .btn.on .count { background: rgba(255, 255, 255, 0.25); }
	@media (max-width: 420px) {
		.banner { flex-direction: column; align-items: stretch; }
	}
	/* the doorstep's area (CITY-ALIVE §3.3): a note on top, its rows ringed */
	.areanote { display: flex; align-items: center; gap: 8px; padding: 8px 12px; }
	.areanote p { margin: 0; min-width: 0; }
	.areanote .btn { flex: 0 0 auto; min-height: 44px; }
	.houses :global(.near-area) { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>
