<script lang="ts">
	/**
	 * Venue gallery (docs/SIM-SPEC.md §2.1, §2.11). Development only.
	 * Every place of the six cities that has an interior (101: 107 places minus the homes), drawn one at
	 * a time through the page's shared offscreen renderer, with its template, variant, sign and what the
	 * frame cost (draw calls, triangles, textures). Tap a card for the live VenueStage with a synthetic
	 * player standing there. ?place=lagos:buka opens one live; ?night=1 draws the night look; ?tier=low.
	 * Round 4: ?now= sets the clock (a Friday 13:20 Lagos is Jumu'ah), ?body=f makes the player a woman (the women's
	 * section), ?thumbs=0 skips the gallery's drawing (a live stage alone, for proofs).
	 * City-alive (docs/CITY-ALIVE-SPEC.md §12.4): a "Lots" section, one lot of each category per city (the registry's,
	 * or a hand-made fixture where it has none: fixtures.ts), each with its seeded dressing; ?place=lagos:b-xxxxx opens
	 * one live; ?lots=1 shows the lots alone.
	 * window.__venues = { total, done, errors, rows } for scripts.
	 * WORK-SPEC §11.6 (R1): ?work=<routine key>&level=<n>&t=<s>&speed=<k>&tier=<low|high> opens that job's workplace live with
	 * a held 12-minute shift `t` seconds in, its clock running `speed` times as fast (default 1), so every routine can be
	 * seen at any beat on either tier (`pos`, `nurse`, `london:nurse`, `toronto:techbro` ...). ?reduced is the browser's.
	 */
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import VenueStage from '#lib/components/VenueStage.svelte';
	import { hallMode, interiorOf, INTERIORS, lotAt, signOf, useFixtureLots, venueSpots } from '#lib/game/interiors.ts';
	import { LOT_CATS, lotName, type Lot } from '#lib/game/lots.ts';
	import { galleryLots } from './fixtures.ts';
	import { PLACES } from '#lib/game/places.ts';
	import { newPlayer } from '#lib/game/engine.ts';
	import { ABROAD_JOBS, NG_JOBS } from '#lib/game/config.ts';
	import { CITY_CURRENCY, CITY_ORDER } from '#lib/game/room.ts';
	import { isNgCity, type City, type PlayerState } from '#lib/game/types.ts';
	import { normalizeLook } from '#lib/game/avatar.ts';

	let { data } = $props();
	/** the load's clock (read once: the gallery is a still of one moment) */
	const now0 = untrack(() => data.now);
	interface Row { city: City; place: string; name: string; emoji: string; template: string; variant: string; sign: string; spots: number; lot?: string; fixture?: boolean; dress?: string; img?: string; calls?: number; tris?: number; textures?: number; ms?: number; err?: string }
	const night = page.url.searchParams.get('night') === '1';
	const tier = page.url.searchParams.get('tier') === 'low' ? 'low' : 'high';
	/** ?work=: a job's routine on a held shift (WORK-SPEC §11.6) */
	const q = page.url.searchParams;
	const workKey = q.get('work');
	const workLevel = Math.max(1, Math.min(5, Number(q.get('level') ?? 1) || 1)) as 1 | 2 | 3 | 4 | 5;
	const workT = Math.max(0, Number(q.get('t') ?? 30) || 0);
	/** 0 holds the shift at `t` (a still for screenshots; walks and clips still play) */
	const workSpeed = Math.max(0, Math.min(64, Number.isFinite(Number(q.get('speed') ?? 1)) ? Number(q.get('speed') ?? 1) : 1));
	/** the job behind a routine key: its city and workplace */
	function workOf(key: string): { city: City; job: string; place: string; pay: number } | null {
		const c = key.indexOf(':');
		if (c < 0) { const j = NG_JOBS[key]; return j ? { city: j.city as City, job: key, place: j.place, pay: j.levels[workLevel - 1]?.pay ?? j.levels[0].pay } : null; }
		const city = key.slice(0, c) as City, job = key.slice(c + 1);
		const j = ABROAD_JOBS[city]?.[job];
		return j ? { city, job, place: j.place, pay: j.pay } : null;
	}
	const work = workKey ? workOf(workKey) : null;
	/**
	 * the shift's clock: it starts at the load's time (so the shift and its seed are the same for every `t` on a fixed ?now=),
	 * `t` seconds on, running `speed` times as fast
	 */
	const perf0 = typeof performance !== 'undefined' ? performance.now() : 0;
	const workClock = () => now0 + workT * 1000 + (performance.now() - perf0) * workSpeed;
	let city = $state<City | 'all'>('all');
	let rows = $state<Row[]>([]);
	let done = $state(0);
	let live = $state<{ city: City; place: string } | null>(null);

	/** a synthetic player standing at a place (a fresh life; abroad cities get the abroad phase and money) */
	const body = page.url.searchParams.get('body') === 'f' ? 'f' : null;
	function playerAt(c: City, place: string): PlayerState {
		const p = { id: 0, ...newPlayer(0, 'simB_gallery', 'uncle', now0, isNgCity(c) ? c : 'lagos') } as PlayerState;
		if (!isNgCity(c)) Object.assign(p, { city: c, phase: 'abroad', currency: CITY_CURRENCY[c], cash: 50_000 });
		Object.assign(p, { at: place });
		if (work && c === work.city && place === work.place) {
			const startedAt = now0;
			const ng = isNgCity(c);
			Object.assign(p, ng ? { job: work.job, jobLevel: workLevel } : {});
			p.shift = { job: work.job, startedAt, endsAt: startedAt + 720_000, pay: work.pay, partTime: !ng, cur: p.currency, base: work.pay, lvl: workLevel };
		}
		if (body) p.avatar = normalizeLook({ ...normalizeLook(p.avatar), body, hair: 'braids', beard: 'none', top: 'buba', bottom: 'iro', topColor: '#7c3aed', bottomColor: '#7c3aed', fabric: 'ankara' });
		return p;
	}
	/** one player per open stage (its spots and the stage read the same one) */
	const livePlayer = $derived(live ? playerAt(live.city, live.place) : null);

	const onlyLots = page.url.searchParams.get('lots') === '1';
	const all: Row[] = [];
	/** a venue's gallery row */
	function venueRow(c: City, place: string): Row {
		const d = INTERIORS[c][place];
		const pl = PLACES[c].find((x) => x.id === place);
		let spots = 0;
		try { spots = venueSpots(playerAt(c, place), place, now0).length; } catch { spots = -1; }
		return { city: c, place, name: pl?.name ?? place, emoji: pl?.emoji ?? '', template: d.template, variant: d.variant, sign: signOf(c, place), spots };
	}
	if (!onlyLots) for (const c of CITY_ORDER) for (const place of Object.keys(INTERIORS[c])) all.push(venueRow(c, place));
	// the lots: one per category per city (fixtures where the registry has none)
	const gl = galleryLots();
	useFixtureLots(gl.fixtures);
	/** a lot's gallery row (null for a home: no interior) */
	function lotRow(l: Lot): Row | null {
		const d = interiorOf(l.city, l.id);
		if (!d) return null;
		let spots = 0;
		try { spots = venueSpots(playerAt(l.city, l.id), l.id, now0).length; } catch { spots = -1; }
		const fixture = gl.fixtures.includes(l);
		return { city: l.city, place: l.id, name: lotName(l), emoji: LOT_CATS[l.cat].emoji, template: d.template, variant: d.variant, sign: signOf(l.city, l.id), spots, lot: l.cat, fixture, dress: `${d.dress ? `${d.dress.accent} on ${d.dress.wall}${d.dress.mirror ? ' · mirrored' : ''}` : ''}${d.trade ? ` · ${d.trade} furniture` : ''}` };
	}
	for (const l of gl.lots) {
		const r = lotRow(l);
		if (r) all.push(r);
	}
	rows = all;
	const shown = $derived(city === 'all' ? rows : rows.filter((r) => r.city === city));

	onMount(() => {
		const want = work ? `${work.city}:${work.place}` : page.url.searchParams.get('place');
		if (want) {
			const [c, p] = want.split(':') as [City, string];
			// any lot of the registry (and any venue under ?lots=1) opens live, not only the gallery's rows: it joins the list
			const l = lotAt(c, p);
			if (!rows.some((r) => r.city === c && r.place === p)) {
				const r = l ? lotRow(l) : Object.hasOwn(INTERIORS[c] ?? {}, p) ? venueRow(c, p) : null;
				if (r) rows.push(r);
			}
			if (interiorOf(c, p)) live = { city: c, place: p };
		}
		const errors: string[] = [];
		const w = window as unknown as { __venues?: object };
		w.__venues = { get total() { return rows.length; }, get done() { return done; }, errors, get rows() { return rows.map(({ img: _i, ...r }) => r); } };
		let stop = false;
		if (page.url.searchParams.get('thumbs') === '0' || work) { done = rows.length; return () => {}; }
		(async () => {
			const [{ renderOffscreen }, V, P, R, rb] = await Promise.all([import('#lib/scene/offscreen.ts'), import('#lib/scene/venue3d.ts'), import('#lib/scene/pieces.ts'), import('#lib/scene/room3d.ts'), import('three/addons/geometries/RoundedBoxGeometry.js')]);
			P.setRoundedBox(rb.RoundedBoxGeometry);
			for (let i = 0; i < rows.length && !stop; i++) {
				const r = rows[i];
				const t0 = performance.now();
				let calls = 0, tris = 0, textures = 0;
				try {
					const blob = await renderOffscreen(
						240,
						180,
						({ THREE, renderer }) => {
							const d = interiorOf(r.city, r.place)!;
							const h = V.buildVenue(THREE, { ...d, city: r.city, place: r.place, sign: r.sign }, { tier, night, RoundedBoxGeometry: rb.RoundedBoxGeometry });
							// a prayer hall or a church with its people at the gallery's moment (round 4)
							const crowd = h.hall ? V.buildCrowd(THREE, { church: h.hall.kind !== 'mosque' }) : null;
							if (crowd && h.hall) {
								const sc = V.hallScene(h.hall, hallMode(d, r.city, r.place, now0), { now: now0, clock: (ms) => (ms - now0) / 1000, seed: 7, free: new Set(), max: tier === 'low' ? 44 : 120 });
								crowd.set(sc.members, 0);
								h.scene.add(crowd.root);
							}
							const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
							R.fitCamera(THREE, cam, h.bounds, R.viewYaw(h.view0), 240 / 180, { pad: 0.04 });
							renderer.shadowMap.enabled = tier === 'high';
							return {
								scene: h.scene,
								camera: cam,
								after: () => { calls = renderer.info.render.calls; tris = renderer.info.render.triangles; textures = renderer.info.memory.textures; },
								dispose: () => { crowd?.dispose(); h.dispose(); }
							};
						},
						{ type: 'image/jpeg', quality: 0.8, clear: [0x1b2333, 1], shadows: tier === 'high', minCoverage: 0 }
					);
					rows[i] = { ...r, img: URL.createObjectURL(blob), calls, tris, textures, ms: Math.round(performance.now() - t0) };
				} catch (e) {
					const msg = `${r.city}:${r.place}: ${(e as Error)?.message ?? e}`;
					errors.push(msg);
					rows[i] = { ...r, err: msg };
				}
				done = i + 1;
			}
		})();
		return () => {
			stop = true;
			for (const r of rows) if (r.img) URL.revokeObjectURL(r.img);
		};
	});
	const liveRow = $derived(live ? rows.find((r) => r.city === live!.city && r.place === live!.place) ?? null : null);
</script>

<svelte:head><title>Venues · dev</title></svelte:head>

<main class="gal" data-done={done} data-total={rows.length}>
	<header>
		<h1>Venues <span class="muted">{done}/{rows.length} drawn · {night ? 'night' : 'day'} · {tier}</span></h1>
		<div class="cities" role="group" aria-label="City">
			<button type="button" class:on={city === 'all'} onclick={() => (city = 'all')}>All</button>
			{#each CITY_ORDER as c (c)}<button type="button" class:on={city === c} onclick={() => (city = c)}>{c}</button>{/each}
		</div>
	</header>
	<div class="grid">
		{#each shown as r, i (r.city + r.place)}
			{#if r.lot && !shown[i - 1]?.lot}<h2 class="sec">Lots <span class="muted tiny">one per category per city · fixtures marked ◇</span></h2>{/if}
			<button type="button" class="card" data-venue="{r.city}:{r.place}" data-template={r.template} data-variant={r.variant} onclick={() => (live = { city: r.city, place: r.place })}>
				{#if r.img}<img src={r.img} alt="{r.name} interior" width="240" height="180" />{:else if r.err}<span class="ph bad">✕ {r.err}</span>{:else}<span class="ph">drawing…</span>{/if}
				<b>{r.emoji} {r.name}</b>
				<span class="tiny">{r.city} · {r.template} · {r.variant} · {r.spots} spots</span>
				<span class="tiny muted">{r.sign}</span>
				{#if r.lot}<span class="tiny" data-lot={r.lot}>{r.fixture ? '◇ fixture' : r.place} · {r.lot}{r.dress ? ` · ${r.dress}` : ''}</span>{/if}
				{#if r.calls !== undefined}<span class="tiny mono">{r.calls} calls · {(r.tris ?? 0).toLocaleString()} tris · {r.textures} tex · {r.ms} ms</span>{/if}
			</button>
		{/each}
	</div>
</main>

{#if live && liveRow}
	{#key live.city + live.place}
		<VenueStage player={livePlayer!} place={live.place} now={work ? workClock() : data.now} winter={false} coat={false} people={[]} onexit={() => (live = null)} {...(work ? { clock: workClock } : {})} {...(q.get('tier') ? { tier } : {})}>
			{#snippet list()}
				<p class="tiny">{liveRow.name}: {liveRow.template} · {liveRow.variant}</p>
				{#each venueSpots(livePlayer!, live!.place, data.now) as s (s.id)}
					<div class="row"><b>{s.emoji} {s.label}</b> <span class="tiny">{s.slot} · {s.clip} · {s.options.length} option{s.options.length === 1 ? "" : "s"}</span> <button type="button" class="btn sm">Go</button></div>
				{/each}
			{/snippet}
		</VenueStage>
	{/key}
{/if}

<style>
	.gal { padding: 12px 12px 80px; max-width: 1400px; margin: 0 auto; }
	header { display: grid; gap: 8px; margin-bottom: 12px; }
	h1 { margin: 0; font-size: 1.2rem; }
	.cities { display: flex; flex-wrap: wrap; gap: 6px; }
	.cities button { min-height: 36px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: var(--card); cursor: pointer; }
	.cities button.on { background: var(--accent); color: #fff; }
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr)); gap: 10px; }
	.card { display: grid; gap: 3px; text-align: left; padding: 8px; border-radius: 12px; border: 1px solid var(--line); background: var(--card); color: var(--fg); cursor: pointer; font: inherit; min-width: 0; }
	.card img, .ph { width: 100%; height: auto; aspect-ratio: 4 / 3; border-radius: 8px; background: #1b2333; display: grid; place-items: center; color: #94a3b8; object-fit: cover; }
	.ph.bad { color: #f87171; font-size: 0.75rem; padding: 6px; }
	.tiny { font-size: 0.75rem; }
	.muted { color: var(--muted); }
	.mono { font-family: ui-monospace, monospace; }
	.sec { grid-column: 1 / -1; margin: 12px 0 0; font-size: 1.05rem; }
	.row { display: flex; gap: 6px; align-items: center; padding: 6px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
</style>
