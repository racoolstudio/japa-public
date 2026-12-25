<script lang="ts">
	/**
	 * /dev/map: one city's live 3D map, full screen, no account needed. Development only.
	 * Scriptable: ?city=lagos&hour=22&handle=tunde&car=1&plots=1
	 *   city    lagos | abuja | ph | london | toronto | houston
	 *   hour    0–24, the light (default: the city's own clock); also window.__japaCam.time(h)
	 *   handle  draws the player tag and ring (default: none)
	 *   car     1: a car parked at home      plots  1: two rented sea plots (Lagos)
	 *   churn   1: replace the player-like object every 1.5 s with an equal copy, as /play's data does after
	 *           every form action (the scene must update in place, never rebuild: window.__churn counts)
	 * The camera rig is window.__japaCam (set, fly, stats, pins, labels, crowd).
	 *
	 * WORK-SPEC §2.15, §11.6 (builder D): the drive view on a held 12-minute shift.
	 *   drive   a drive job's routine key: okada | abjKeke | london:delivery | toronto:uber | houston:uber (the city follows)
	 *   level   1-5 (okada: 1 okada, 2 keke, 3 danfo, 4 ride-hail; 5 and abjKeke 3-5 do not drive)
	 *   t       seconds into the shift (default 20)        speed  the shift's clock rate (default 1; 0 holds it at t)
	 *   follow  0: not following (default: following)      reduced  1: the reduced-motion drive (§8.2)
	 *   seed    another shift (another seeded drive)        hud  0: no stats panel (screenshots)
	 *   tier    low | high (the map reads it from the page's URL)
	 * window.__city.drive() reports the drive (contract DriveStats); window.__city.driveHook() is its RoutineHook.
	 */
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import CityScene from '#lib/components/CityScene.svelte';
	import { ABROAD_JOBS, NG_JOBS } from '#lib/game/config.ts';
	import { driveBase, drivesOnMap, type DriveShift } from '#lib/game/drive.ts';
	import type { City, Phase } from '#lib/game/types.ts';
	import type { DriveStats } from '#lib/sim/contract.ts';

	const CITIES: City[] = ['lagos', 'abuja', 'ph', 'london', 'toronto', 'houston'];
	const q = page.url.searchParams;
	// ---- the drive (WORK-SPEC §2.15) ----
	const driveQ = q.get('drive');
	const level = Math.max(1, Math.min(5, Math.floor(Number(q.get('level') ?? 1)) || 1));
	const tQ = Math.max(0, Number(q.get('t') ?? 20) || 0);
	const speedQ = Math.max(0, Math.min(64, Number.isFinite(Number(q.get('speed') ?? 1)) ? Number(q.get('speed') ?? 1) : 1));
	const seedQ = Math.max(0, Math.floor(Number(q.get('seed') ?? 0)) || 0);
	const hud = q.get('hud') !== '0';
	/** the job behind a routine key: its phase, city and job */
	function jobOf(key: string): { phase: Phase; city: City; job: string } | null {
		const c = key.indexOf(':');
		if (c < 0) return Object.hasOwn(NG_JOBS, key) ? { phase: 'ng', city: NG_JOBS[key].city as City, job: key } : null;
		const city = key.slice(0, c) as City, job = key.slice(c + 1);
		return ABROAD_JOBS[city] && Object.hasOwn(ABROAD_JOBS[city], job) ? { phase: 'abroad', city, job } : null;
	}
	const dj = driveQ ? jobOf(driveQ) : null;
	/** a fixed shift (the same pins for every `t`; ?seed= another), its clock `t` seconds in and running `speed` times as fast */
	const startedAt = 1_760_000_000_000 + seedQ * 1000;
	const perf0 = typeof performance !== 'undefined' ? performance.now() : 0;
	const shift: DriveShift | null = dj && drivesOnMap(dj.phase, dj.city, dj.job, level)
		? { ...dj, lvl: level, handle: 'wkD_dev', startedAt, endsAt: startedAt + 12 * 60_000, clock: () => startedAt + tQ * 1000 + (performance.now() - perf0) * speedQ }
		: null;
	const base = dj ? driveBase(dj.phase, dj.city, dj.job) : null;

	const city = $derived((dj?.city ?? (CITIES.includes(q.get('city') as City) ? q.get('city') : 'lagos')) as City);
	const hourQ = q.get('hour');
	const hour = hourQ !== null && hourQ !== '' && Number.isFinite(Number(hourQ)) ? Number(hourQ) : dj ? 12 : undefined;
	const handle = q.get('handle') ?? (dj ? 'wkD_dev' : '');
	const car = q.get('car') === '1' ? { model: 'car/sedan.glb', tint: '#c0392b' } : null;
	const plots = q.get('plots') === '1' ? [{ col: 1, row: 1, handle: 'tunde' }, { col: 3, row: 2, handle: 'ada' }] : [];
	let selected = $state<string | null>(null);
	let following = $state(q.get('follow') !== '0');
	const reduced = q.get('reduced') === '1';
	let scene = $state<ReturnType<typeof CityScene> | null>(null);
	let stats = $state<DriveStats | null>(null);
	let said = $state('');
	// the shape /play passes: props read off a player object that a form action swaps for a new, equal one
	let p = $state.raw({ city: untrack(() => city), car: car ? 'corolla' : null, jet: null as string | null, plots: [...plots] });
	onMount(() => {
		const iv = shift && hud ? setInterval(() => (stats = scene?.drive() ?? null), 500) : 0;
		if (q.get('churn') !== '1') return () => clearInterval(iv);
		const w = window as unknown as { __churn?: number };
		w.__churn = 0;
		const t = setInterval(() => {
			p = { ...p, plots: p.plots.map((x) => ({ ...x })) };
			w.__churn = (w.__churn ?? 0) + 1;
		}, 1500);
		return () => { clearInterval(t); clearInterval(iv); };
	});
	// dev checks: a trip from the base while the drive runs ("Leave work and go", §2.15): window.__mapPage.trip(to, mode, ms, refuse)
	onMount(() => {
		const w = window as unknown as { __mapPage?: unknown };
		w.__mapPage = {
			trip: (to: string, mode = 'walk', ms = 4000, refuse = false) => {
				if (!scene || !base) return Promise.resolve('none');
				const c = scene.playTrip({ from: base, to, city, mode: mode as 'walk', km: 1, fare: 0, cur: 'NGN', energy: 0, at: Date.now(), ms }, { pending: refuse });
				if (refuse) setTimeout(() => c.refuse(), 800);
				return c.done;
			}
		};
		return () => { delete w.__mapPage; };
	});
	let held = $state(false);
	function toggleHold() {
		const h = scene?.driveHook();
		if (!h) return;
		if (held) h.release('good');
		else h.open({ kind: 'route', who: {} });
		held = !held;
	}
</script>

<svelte:head><title>Map · {city}</title></svelte:head>

<div class="full">
	<CityScene
		bind:this={scene}
		city={p.city}
		{hour}
		{handle}
		at={base ?? 'home'}
		car={p.car ? { model: 'car/sedan.glb', tint: '#c0392b', id: p.car } : null}
		jet={p.jet}
		plots={p.plots}
		{selected}
		driving={shift}
		follow={following}
		onfollowchange={(on) => (following = on)}
		{reduced}
		onsay={(text) => (said = text)}
		onselect={(k) => (selected = selected === k ? null : k)}
	/>
	{#if shift && hud}
		<div class="hud" data-drive-hud>
			<b>{driveQ} L{level}</b> · {stats?.now ?? '…'}<br />
			leg {stats?.leg ?? '-'} / {stats?.legs ?? '-'} · routed {stats?.routed ?? 0} ({stats?.routeMsMax ?? 0} ms max) · +{stats?.calls ?? 0} calls, +{stats?.tris ?? 0} tris
			<p class="said" aria-live="polite">{said}</p>
			<div class="row">
				<button type="button" onclick={() => (following = !following)}>{following ? 'Stop following' : 'Follow'}</button>
				<button type="button" onclick={toggleHold}>{held ? 'Release (good)' : 'Hold (open)'}</button>
			</div>
		</div>
	{:else if driveQ && !shift}
		<div class="hud">{driveQ} at level {level} does not drive (the base venue plays it).</div>
	{/if}
</div>

<style>
	.full {
		position: fixed;
		inset: 0;
	}
	.hud {
		position: absolute;
		top: 8px;
		left: 8px;
		right: 8px;
		max-width: 420px;
		padding: 8px 10px;
		border-radius: 10px;
		background: rgba(255, 255, 255, 0.92);
		color: #1d2433;
		font: 500 12px/1.4 var(--font-body, system-ui);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
	}
	.said {
		margin: 4px 0;
		color: #475569;
	}
	.row {
		display: flex;
		gap: 8px;
	}
	.row button {
		min-height: 44px;
		min-width: 44px;
		padding: 0 12px;
		border-radius: 999px;
		border: 1px solid #cbd5e1;
		background: #fff;
		font: 600 13px var(--font-body, system-ui);
	}
</style>
