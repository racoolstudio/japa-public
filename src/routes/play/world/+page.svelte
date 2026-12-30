<script lang="ts">
	/**
	 * /play/world: the japa map. A globe with the six cities, gold for the African countries that
	 * know japa, your journey as a flight arc and live counts of where everybody is. ?fly=1 flies
	 * your route; ?fly=lagos-abuja flies that trip (a travel or japa screen can link here); right
	 * after you land abroad it flies once by itself. ?flat=1 starts on the flat map (the 2D button
	 * on the map does the same).
	 */
	import type { PageProps } from './$types';
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import WorldMap from '#lib/components/WorldMap.svelte';
	import { DESTS, ROUTES, shownCount } from '#lib/game/config.ts';
	import { isNgCity, type City } from '#lib/game/types.ts';
	import { distanceKm } from '#lib/game/geo/sphere.ts';
	import { journeyOf, lonLatOf, meOf, WORLD_CITIES, WORLD_PINS, type JourneyRoute } from '#lib/scene/globe.ts';
	import { KIN } from '#lib/scene/kin.ts';
	import { originOf } from '#lib/game/origins.ts';

	let { data }: PageProps = $props();
	const p = $derived(data.player);
	const route = $derived(journeyOf(p));
	const me = $derived(meOf(p));
	const homeDest = $derived(WORLD_PINS[p.city].dest ?? null);
	const highlight = $derived(p.phase === 'ng' ? (p.plan?.dest ?? null) : homeDest);
	const stats = $derived(data.stats);
	const nf = new Intl.NumberFormat('en-GB');

	let selected = $state<City | null>(null);
	let kin = $state<string | null>(null);
	let fly = $state(0);
	/** a trip to fly once, from ?fly=from-to; back to your journey after it lands */
	let trip = $state<JourneyRoute | null>(null);
	let vw = $state(0);
	let stageEl = $state<HTMLElement | null>(null);

	const born = $derived(originOf(p));
	const km = (a: City, b: City) => nf.format(Math.round(distanceKm(lonLatOf(a), lonLatOf(b))));
	const standing = (c: City) => (born.id !== 'NG' && isNgCity(c) ? born.capital : WORLD_PINS[c].name);
	const headline = $derived.by(() => {
		const home = standing(me.home);
		if (p.phase !== 'ng') return `You japa'd from ${home} to ${WORLD_PINS[p.city].name}: ${km(me.home, p.city)} km, and the naira has never felt smaller.`;
		if (p.plan) {
			const d = DESTS[p.plan.dest];
			const visa = ROUTES[p.plan.dest]?.[p.plan.route] ? d.visaName[p.plan.route] : 'visa';
			return `${d.cityName} is ${km(p.city, d.city)} km from ${standing(p.city)}. Your plan: ${visa}.`;
		}
		return born.id === 'NG'
			? 'Three countries, three cities, one dream. Pick a route at the Japa desk.'
			: `${born.capital}, ${born.name}. Pick a route at the Japa desk.`;
	});
	const weekLine = $derived.by(() => {
		const s = stats;
		if (!s || !s.japaWeek) return 'Nobody japa\'d this week. Yet.';
		const parts = (['london', 'toronto', 'houston'] as City[]).filter((c) => s.cities[c].landedWeek > 0).map((c) => `${nf.format(s.cities[c].landedWeek)} to ${WORLD_PINS[c].name}`);
		return `${nf.format(s.japaWeek)} player${s.japaWeek === 1 ? '' : 's'} japa'd this week${parts.length ? `: ${parts.join(', ')}` : ''}.`;
	});

	function show(c: City) {
		kin = null;
		selected = c;
		const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
		stageEl?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
	}
	function showKin(a2: string) {
		selected = null;
		kin = a2;
		const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
		stageEl?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
	}

	const isCity = (s: string): s is City => (WORLD_CITIES as string[]).includes(s);
	onMount(() => {
		const measure = () => (vw = document.documentElement.clientWidth);
		measure();
		const ro = new ResizeObserver(measure);
		ro.observe(document.documentElement);
		(async () => {
			await tick();
			const q = page.url.searchParams.get('fly');
			if (q) {
				const [a, b] = q.split('-');
				if (a && b && isCity(a) && isCity(b) && a !== b) trip = { from: a, to: b, kind: 'flown' };
				fly = Date.now();
				return;
			}
			// just landed abroad: the flight plays once
			if (p.phase !== 'ng' && p.landedAt && Date.now() - p.landedAt < 30 * 60_000) {
				const key = 'japa:world:flew';
				let seen: string | null = null;
				try {
					seen = localStorage.getItem(key);
					localStorage.setItem(key, String(p.landedAt));
				} catch {
					// private mode: it may fly again next time, no harm
				}
				if (seen !== String(p.landedAt)) fly = Date.now();
			}
		})();
		return () => ro.disconnect();
	});
	const stageW = $derived(vw ? Math.min(vw, 1280) : 0);
</script>

<svelte:head><title>The world · Japa</title></svelte:head>

<div class="world stack" style="gap: 12px">
	<header class="row between" style="align-items: flex-end">
		<div class="grow">
			<h2>🌍 The world</h2>
			<p class="small muted" style="margin: 2px 0 0">{headline}</p>
		</div>
		<a class="btn sm" href="/play/japa">✈️ Japa desk</a>
	</header>

	<div
		class="stage"
		class:capped={stageW > 0 && stageW < vw}
		bind:this={stageEl}
		style={stageW ? `width: ${stageW}px; margin-left: calc((100% - ${stageW}px) / 2)` : ''}
	>
		<WorldMap
			mode="full"
			route={trip ?? route}
			{me}
			{highlight}
			{stats}
			{fly}
			flat={page.url.searchParams.get('flat') === '1'}
			bind:selected
			bind:kin
			onlanded={() => setTimeout(() => (trip = null), 900)}
			label="The japa world map"
		/>
	</div>

	<section class="card" aria-labelledby="where-h">
		<div class="row between">
			<h3 id="where-h">Where everybody is</h3>
			<!-- Wave 0.4 (owner default 6): online counts show only at 50 or more -->
			{#if shownCount(stats.online) !== null}<span class="chip"><i class="live" aria-hidden="true"></i>{nf.format(stats.online)} online</span>{/if}
		</div>
		<p class="small muted" style="margin: 4px 0 6px">{weekLine}</p>
		<ul class="cities">
			{#each WORLD_CITIES as c (c)}
				{@const pin = WORLD_PINS[c]}
				{@const s = stats.cities[c]}
				<li>
					<button type="button" class="item cityrow" class:here={p.city === c} aria-pressed={selected === c} onclick={() => show(c)} data-city={c}>
						<span class="fl" aria-hidden="true">{p.city === c && born.id !== 'NG' && isNgCity(c) ? born.flag : pin.flag}</span>
						<span class="grow">
							<b>{p.city === c && born.id !== 'NG' && isNgCity(c) ? born.capital : pin.name}</b>{#if p.city === c}<span class="chip accent you">You</span>{:else if c === me.home}<span class="chip">Home</span>{/if}
							<span class="tiny muted">{p.city === c && born.id !== 'NG' && isNgCity(c) ? born.name : pin.country}{pin.dest && s.landedWeek ? ` · ${nf.format(s.landedWeek)} landed this week` : ''}</span>
						</span>
						<span class="num"><b>{nf.format(s.players)}</b><span class="tiny muted">{shownCount(s.online) !== null ? `${nf.format(s.online)} online` : 'players'}</span></span>
					</button>
				</li>
			{/each}
		</ul>
		{#if !isNgCity(p.city) || p.plan}
			<p class="tiny muted" style="margin: 8px 0 0">Tap ✈️ on the map to fly your route.</p>
		{/if}
	</section>

	<section class="card" aria-labelledby="kin-h">
		<h3 id="kin-h">They know the feeling</h3>
		<p class="small muted" style="margin: 4px 0 0">A new life can start in any of these. The money, the bus and the power cuts follow the country. Nigeria still has Lagos, Abuja and Port Harcourt.</p>
		<div class="kinwrap">
			{#each KIN as k (k.a2)}
				<button type="button" class="kinchip" class:on={kin === k.a2} aria-pressed={kin === k.a2} onclick={() => showKin(k.a2)}>
					<span aria-hidden="true">{k.flag}</span> {k.name}
				</button>
			{/each}
		</div>
	</section>
</div>

<style>
	.stage {
		position: relative;
		/* a phone's card is no taller than the globe needs (it used to float in a tall empty box) */
		height: clamp(340px, min(calc(100dvh - var(--hud-h, 118px) - 170px), 124vw), 780px);
		background: #e2f0fa;
	}
	.stage.capped { border-radius: 20px; overflow: hidden; box-shadow: 0 1px 2px rgba(16, 24, 40, 0.06); }
	.cities { list-style: none; margin: 0; padding: 0; }
	.cityrow { width: 100%; border: 0; border-top: 1px solid var(--line); background: transparent; font: inherit; color: inherit; text-align: left; cursor: pointer; min-height: 52px; padding: 8px 4px; border-radius: 0; }
	.cityrow:hover { background: var(--bg-2); }
	.cityrow[aria-pressed='true'] { background: color-mix(in srgb, var(--accent) 8%, var(--card)); }
	.cityrow .fl { font-size: 1.4rem; line-height: 1; }
	.cityrow .grow { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; }
	.cityrow .grow .tiny { flex-basis: 100%; }
	.cityrow .chip { font-size: 0.75rem; padding: 1px 7px; }
	.cityrow .num { display: grid; justify-items: end; line-height: 1.15; }
	.cityrow .num b { font-family: var(--font-display); font-size: 1.1rem; font-variant-numeric: tabular-nums; }
	.chip .live { width: 8px; height: 8px; border-radius: 50%; background: #22c55e; display: inline-block; }
	h2 { font-size: 1.45rem; }
	.kinwrap { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
	.kinchip {
		border: 1px solid var(--line);
		background: transparent;
		font: inherit;
		font-weight: 650;
		font-size: 0.84rem;
		color: inherit;
		padding: 6px 10px;
		border-radius: 999px;
		cursor: pointer;
		min-height: 44px;
	}
	.kinchip:hover { background: var(--bg-2); }
	.kinchip.on { border-color: #c4962a; background: color-mix(in srgb, #e2b340 22%, var(--card)); }
	.kinchip:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>
