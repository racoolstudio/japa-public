<script lang="ts">
	/**
	 * /dev/world: visual QA for the world map (WorldMap.svelte, scene/globe.ts). Development only.
	 * Scriptable: ?mode=full|mini&route=lagos-london&kind=planned|flown&plane=0.5&highlight=uk&me=lagos&flat=1&fly=1&only=1
	 *   only=1 shows just the one map the query describes (full size); without it, a gallery of embeds too.
	 * Counts come from GET /api/world, as on the real page.
	 */
	import { page } from '$app/state';
	import WorldMap from '#lib/components/WorldMap.svelte';
	import { WORLD_CITIES, type JourneyRoute, type WorldMe } from '#lib/scene/globe.ts';
	import type { City, Dest } from '#lib/game/types.ts';
	import { isNgCity } from '#lib/game/types.ts';

	const q = $derived(page.url.searchParams);
	const city = (s: string | null | undefined): City | null => ((WORLD_CITIES as string[]).includes(s ?? '') ? (s as City) : null);
	const dest = (s: string | null): Dest | null => (s === 'uk' || s === 'ca' || s === 'us' ? s : null);
	const route = $derived.by<JourneyRoute | null>(() => {
		const [a, b] = (q.get('route') ?? '').split('-');
		const from = city(a), to = city(b);
		return from && to ? { from, to, kind: q.get('kind') === 'flown' ? 'flown' : 'planned' } : null;
	});
	const meCity = $derived(city(q.get('me')));
	const me = $derived<WorldMe | null>(
		meCity
			? { city: meCity, home: isNgCity(meCity) ? meCity : 'lagos', phase: isNgCity(meCity) ? 'ng' : 'abroad', dest: dest(q.get('highlight')), visa: 'processing', ticket: false, landedAt: isNgCity(meCity) ? null : Date.now() - 3 * 86_400_000 }
			: null
	);
	const mode = $derived(q.get('mode') === 'mini' ? 'mini' : 'full');
	const plane = $derived(q.has('plane') ? Number(q.get('plane')) : null);
	let fly = $state(0);
	$effect(() => {
		if (q.get('fly') === '1') fly = Date.now();
	});
	let selected = $state<City | null>(null);
	const MINIS: { title: string; route: JourneyRoute; highlight: Dest; plane?: number; flat?: boolean }[] = [
		{ title: 'Japa desk: planned UK study', route: { from: 'lagos', to: 'london', kind: 'planned' }, highlight: 'uk' },
		{ title: 'Flight moment: Toronto, mid-air', route: { from: 'lagos', to: 'toronto', kind: 'flown' }, highlight: 'ca', plane: 0.55 },
		{ title: 'Landed: Abuja to Houston', route: { from: 'abuja', to: 'houston', kind: 'flown' }, highlight: 'us' },
		{ title: 'Flat fallback: PH to London', route: { from: 'ph', to: 'london', kind: 'planned' }, highlight: 'uk', flat: true }
	];
</script>

<svelte:head><title>World map QA · Japa</title></svelte:head>

<div class="dev">
	<h1>World map</h1>
	<p class="small muted">Query: mode, route=a-b, kind, plane, highlight, me, flat=1, fly=1, only=1. <button class="btn sm" onclick={() => (fly = Date.now())}>✈️ Fly</button></p>
	<div class="main" class:only={q.get('only') === '1'}>
		<WorldMap {mode} {route} {me} highlight={dest(q.get('highlight'))} flat={q.get('flat') === '1'} {fly} {plane} bind:selected label="QA world map" />
	</div>
	{#if q.get('only') !== '1'}
		<div class="grid">
			{#each MINIS as m (m.title)}
				<figure class="card">
					<div class="mini"><WorldMap mode="mini" route={m.route} highlight={m.highlight} plane={m.plane ?? null} flat={m.flat ?? false} label={m.title} /></div>
					<figcaption class="small">{m.title}</figcaption>
				</figure>
			{/each}
		</div>
	{/if}
</div>

<style>
	.dev { max-width: 1200px; margin: 0 auto; padding: 16px; display: grid; gap: 12px; }
	h1 { font-size: 1.6rem; }
	.main { height: 560px; border-radius: 18px; overflow: hidden; }
	.main.only { height: calc(100dvh - 120px); }
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
	figure { margin: 0; padding: 8px; display: grid; gap: 6px; }
	.mini { height: 220px; border-radius: 12px; overflow: hidden; }
</style>
