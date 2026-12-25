<script lang="ts">
	/**
	 * /dev/rooms: all 24 housings in 3D for visual QA (HOME-SPEC §6.1, §11 acceptance 1). Development only.
	 * Scriptable: ?city=lagos&housing=selfcon&t=night&yaw=1&tier=low&full=1&winter=1&mode=edit&thumbs=1
	 *   city     only that city's four housings      housing  only that one (with city)
	 *   t        day | night | blackout (all cards)   yaw      0–3 (all cards)
	 *   tier     auto | high | low (all cards)        full     1: one big stage (the first card shown)
	 *   mode     view | edit                          thumbs   1: a strip of roomshot thumbnails
	 * Edit mode keeps a local draft, as the editor will: a valid drop or a tap on a free cell moves the
	 * selected piece there (checked with the same canPlace), "Try a plant" adds a ghost, "Snap" builds
	 * the share image. Stages mount only near the viewport, so the page holds no more WebGL contexts
	 * than it shows (plus the one shared offscreen renderer for thumbnails and snaps).
	 */
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import RoomStage from '#lib/components/RoomStage.svelte';
	import { canPlace, CITY_NAME, CITY_ORDER, localHour, suggestSpot } from '#lib/game/room.ts';
	import { roomThumb, shareImage } from '#lib/game/roomshot.ts';
	import type { Ghost } from '#lib/scene/room3d.ts';
	import type { At, RoomView } from '#lib/game/homeTypes.ts';
	import type { PlaceResult } from '#lib/game/room.ts';
	import { isNgCity, type City } from '#lib/game/types.ts';
	import type { DevRoom } from './+page.server.ts';

	let { data } = $props();

	type Time = 'day' | 'night' | 'blackout';
	type TierOpt = 'auto' | 'high' | 'low';
	type Mode = 'view' | 'edit';
	const HOUR = 3_600_000;
	const TIMES: Time[] = ['day', 'night', 'blackout'];
	const FLAG: Record<City, string> = { lagos: '🇳🇬', abuja: '🇳🇬', ph: '🇳🇬', london: '🇬🇧', toronto: '🇨🇦', houston: '🇺🇸' };

	const q = $derived(page.url.searchParams);
	const qCity = $derived(CITY_ORDER.find((c) => c === q.get('city')) ?? null);
	const qHousing = $derived(q.get('housing'));
	const qTime = $derived<Time>((TIMES as string[]).includes(q.get('t') ?? '') ? (q.get('t') as Time) : 'day');
	const qYaw = $derived(Math.max(0, Math.min(3, Number(q.get('yaw') ?? 0) | 0)));
	const qTier = $derived<TierOpt>((['auto', 'high', 'low'] as string[]).includes(q.get('tier') ?? '') ? (q.get('tier') as TierOpt) : 'auto');
	const qFull = $derived(q.get('full') === '1');
	const qWinter = $derived(q.get('winter') === '1');
	const qMode = $derived<Mode>(q.get('mode') === 'edit' ? 'edit' : 'view');
	const qThumbs = $derived(q.get('thumbs') === '1');

	const rooms = $derived(data.rooms as DevRoom[]);
	const shown = $derived(rooms.filter((r) => (!qCity || r.city === qCity) && (!qHousing || r.housing === qHousing)));
	const keyOf = (r: DevRoom) => `${r.city}/${r.housing}`;

	// per-card settings start from the query; a card's own controls override them
	let own = $state<Record<string, { t?: Time; yaw?: number; tier?: TierOpt; mode?: Mode }>>({});
	let full = $state<string | null>(null);
	const fullKey = $derived(full ?? (qFull && shown[0] ? keyOf(shown[0]) : null));
	const fullRoom = $derived(fullKey ? rooms.find((r) => keyOf(r) === fullKey) ?? null : null);
	const tOf = (k: string) => own[k]?.t ?? qTime;
	const yawOf = (k: string) => own[k]?.yaw ?? qYaw;
	const tierOf = (k: string) => own[k]?.tier ?? qTier;
	const modeOf = (k: string) => own[k]?.mode ?? qMode;
	const set = (k: string, patch: { t?: Time; yaw?: number; tier?: TierOpt; mode?: Mode }) => (own = { ...own, [k]: { ...own[k], ...patch } });

	/** a moment today at the city's local hour h */
	const base = Date.now();
	function atLocal(city: City, h: number) {
		const t = base + (h - localHour(city, base)) * HOUR;
		return Math.round(t / 60_000) * 60_000;
	}
	const clock = (city: City, t: Time) => ({ now: atLocal(city, t === 'day' ? 12 : 21), powerOn: t !== 'blackout' });

	// ------------------------------------------------------------ the local draft (what the editor will keep)
	let drafts = $state<Record<string, RoomView>>({});
	let ghostsBy = $state<Record<string, Ghost[]>>({});
	let selBy = $state<Record<string, number | null>>({});
	let note = $state<Record<string, string>>({});
	const viewOf = (r: DevRoom) => drafts[keyOf(r)] ?? r.view;
	const ghostsOf = (k: string) => ghostsBy[k] ?? [];
	const inputOf = (r: DevRoom) => {
		const v = viewOf(r);
		return { city: v.city, housing: v.housing, pieces: [...v.pieces, ...ghostsOf(keyOf(r)).map((g) => ({ id: g.tmp, key: g.key, at: g.at }))] };
	};
	function moveTo(r: DevRoom, id: number, at: At) {
		const k = keyOf(r);
		if (id < 0) ghostsBy[k] = ghostsOf(k).map((g) => (g.tmp === id ? { ...g, at } : g));
		else {
			const v = viewOf(r);
			drafts[k] = { ...v, pieces: v.pieces.map((p) => (p.id === id ? { ...p, at } : p)) };
		}
	}
	function onDrop(r: DevRoom, id: number, at: At, res: PlaceResult) {
		const k = keyOf(r);
		note[k] = res.ok ? `moved ${id} to ${at.join(',')}` : `refused: ${res.reason}`;
		if (res.ok) moveTo(r, id, at);
	}
	function onTapCell(r: DevRoom, cell: [number, number]) {
		const k = keyOf(r);
		const id = selBy[k];
		if (id === null || id === undefined) return;
		const v = viewOf(r);
		const p = v.pieces.find((x) => x.id === id) ?? ghostsOf(k).find((g) => g.tmp === id);
		if (!p) return;
		const at: At = [cell[0], cell[1], p.at[2]];
		const res = canPlace(inputOf(r), { id, key: p.key }, at);
		note[k] = res.ok ? `tap-placed ${id} at ${at.join(',')}` : `refused: ${res.reason}`;
		if (res.ok) moveTo(r, id, at);
	}
	function tryPiece(r: DevRoom, key: string) {
		const k = keyOf(r);
		const at = suggestSpot(inputOf(r), key);
		if (!at) { note[k] = `no spot for ${key}`; return; }
		const g = ghostsOf(k);
		const tmp = -1 - g.length;
		ghostsBy[k] = [...g, { tmp, key, at }];
		selBy[k] = tmp;
		note[k] = `ghost ${tmp} ${key} at ${at.join(',')}`;
	}
	function reset(r: DevRoom) {
		const k = keyOf(r);
		delete drafts[k];
		ghostsBy[k] = [];
		selBy[k] = null;
		note[k] = '';
	}

	// ------------------------------------------------------------ stills through the shared offscreen renderer
	let thumbs = $state<Record<string, string>>({});
	$effect(() => {
		if (!qThumbs) return;
		for (const r of shown) {
			const k = keyOf(r);
			if (thumbs[k]) continue;
			roomThumb(r.view).then((u) => (thumbs[k] = u)).catch((e) => (note[k] = `thumb failed: ${e}`));
		}
	});
	let snap = $state<{ url: string; size: number; ms: number } | null>(null);
	async function snapIt(r: DevRoom) {
		const k = keyOf(r);
		const c = clock(r.city, tOf(k));
		const t0 = performance.now();
		try {
			const blob = await shareImage(viewOf(r), { flag: FLAG[r.city], housing: r.name, now: c.now, powerOn: c.powerOn, winter: qWinter });
			if (snap) URL.revokeObjectURL(snap.url);
			snap = { url: URL.createObjectURL(blob), size: blob.size, ms: Math.round(performance.now() - t0) };
		} catch (e) {
			note[k] = `snap failed: ${e}`;
		}
	}

	// stages mount only near the viewport (each one is a WebGL context; browsers keep ~16)
	let near = $state<Record<string, boolean>>({});
	/** unmount every stage (to check disposal: the page's GL objects go back down) */
	let on3d = $state(true);
	function lazy(node: HTMLElement, key: string) {
		const io = new IntersectionObserver((es) => {
			const on = es.some((e) => e.isIntersecting);
			if (near[key] !== on) near = { ...near, [key]: on };
		}, { rootMargin: '200px 0px' });
		io.observe(node);
		return { destroy: () => io.disconnect() };
	}

	const stat = $state<Record<string, string>>({});
	const status = (k: string, s: { blackout: boolean; gen: boolean; night: boolean }) => (stat[k] = s.blackout ? (isNgCity(k.split('/')[0] as City) ? 'NEPA took light' : 'power cut') : s.gen ? 'Gen' : s.night ? 'night' : 'day');
	let picked = $state<Record<string, string>>({});
	let fallback = $state<Record<string, string>>({});

	function nav(patch: Record<string, string | null>) {
		const u = new URL(page.url.href);
		for (const [k, v] of Object.entries(patch)) if (v === null) u.searchParams.delete(k); else u.searchParams.set(k, v);
		own = {};
		full = null;
		goto(u, { replace: true, reset: false });
	}
</script>

<svelte:head><title>Rooms · dev</title></svelte:head>

{#snippet stage(r: DevRoom, big = false)}
	{@const k = keyOf(r)}
	{@const c = clock(r.city, tOf(k))}
	<RoomStage
		view={viewOf(r)}
		ghosts={ghostsOf(k)}
		mode={modeOf(k)}
		selected={selBy[k] ?? null}
		bind:yaw={() => yawOf(k), (v) => set(k, { yaw: v })}
		tier={tierOf(k)}
		winter={qWinter}
		now={c.now}
		powerOn={c.powerOn}
		onstatus={(s) => status(k, s)}
		onpick={(id, cell) => {
			picked[k] = `${id ?? 'floor'} @ ${cell?.join(',') ?? '-'}`;
			selBy[k] = id;
		}}
		ondrop={(id, at, res) => onDrop(r, id, at, res)}
		ontapcell={(cell) => onTapCell(r, cell)}
		onlongpress={(id) => {
			set(k, { mode: 'edit' });
			selBy[k] = id;
		}}
		onfallback={(why) => (fallback[k] = why ?? '')}
		wheel={big ? 'zoom' : 'ctrl'}
	/>
{/snippet}

{#snippet editTools(r: DevRoom)}
	{@const k = keyOf(r)}
	<div class="seg" role="group" aria-label="Mode">
		{#each ['view', 'edit'] as const as m (m)}<button type="button" class:on={modeOf(k) === m} onclick={() => set(k, { mode: m })}>{m}</button>{/each}
	</div>
	{#if modeOf(k) === 'edit'}
		<button type="button" class="tool" onclick={() => tryPiece(r, 'plant')}>Try a plant</button>
		<button type="button" class="tool" onclick={() => reset(r)}>Reset</button>
	{/if}
{/snippet}

<main class="dev" data-count={shown.length}>
	<header>
		<h1>Rooms <small>{shown.length} of 24 · built {new Date(data.builtAt).toLocaleTimeString()}</small></h1>
		<nav class="row" aria-label="Filters">
			<div class="seg" role="group" aria-label="City">
				<button type="button" class:on={!qCity} onclick={() => nav({ city: null, housing: null })}>All</button>
				{#each CITY_ORDER as c (c)}
					<button type="button" class:on={qCity === c} onclick={() => nav({ city: c, housing: null })}>{CITY_NAME[c]}</button>
				{/each}
			</div>
			<div class="seg" role="group" aria-label="Time for all">
				{#each TIMES as t (t)}
					<button type="button" class:on={qTime === t} onclick={() => nav({ t })}>{t}</button>
				{/each}
			</div>
			<div class="seg" role="group" aria-label="Tier for all">
				{#each ['auto', 'high', 'low'] as const as t (t)}
					<button type="button" class:on={qTier === t} onclick={() => nav({ tier: t })}>{t}</button>
				{/each}
			</div>
			<label class="chk"><input type="checkbox" checked={qWinter} onchange={(e) => nav({ winter: e.currentTarget.checked ? '1' : null })} /> winter</label>
			<label class="chk"><input type="checkbox" bind:checked={on3d} data-on3d /> 3D</label>
			<label class="chk"><input type="checkbox" checked={qThumbs} onchange={(e) => nav({ thumbs: e.currentTarget.checked ? '1' : null })} /> thumbnails</label>
		</nav>
		{#if qThumbs}
			<div class="thumbs" data-thumbs={Object.keys(thumbs).length}>
				{#each shown as r (keyOf(r))}
					{#if thumbs[keyOf(r)]}<img src={thumbs[keyOf(r)]} alt={r.name} width="160" height="100" />{/if}
				{/each}
			</div>
		{/if}
	</header>

	{#if fullRoom}
		{@const k = keyOf(fullRoom)}
		<section class="full" data-room={k}>
			<div class="fbar">
				<b>{CITY_NAME[fullRoom.city]} · {fullRoom.name}</b>
				<span>rank {fullRoom.rank} · Style {fullRoom.view.style} · {viewOf(fullRoom).pieces.length} pieces · {stat[k] ?? ''}</span>
				<div class="seg">
					{#each TIMES as t (t)}<button type="button" class:on={tOf(k) === t} onclick={() => set(k, { t })}>{t}</button>{/each}
				</div>
				<div class="seg">
					{#each ['auto', 'high', 'low'] as const as t (t)}<button type="button" class:on={tierOf(k) === t} onclick={() => set(k, { tier: t })}>{t}</button>{/each}
				</div>
				{@render editTools(fullRoom)}
				<button type="button" class="tool" onclick={() => snapIt(fullRoom)}>Snap</button>
				<button
					type="button"
					class="tool"
					onclick={() => {
						full = null;
						if (qFull) nav({ full: null });
					}}>Back to grid</button
				>
			</div>
			<div class="big">{#if on3d}{@render stage(fullRoom, true)}{/if}</div>
			<p class="pick" data-note={note[k] ?? ''}>{picked[k] ? `picked ${picked[k]}` : ''} {note[k] ?? ''} {fallback[k] ? `fallback: ${fallback[k]}` : ''}</p>
			{#if snap}
				<figure class="snap"><img src={snap.url} alt="Share" width="360" height="450" data-size={snap.size} /><figcaption>share image · {Math.round(snap.size / 1024)} KB · {snap.ms} ms</figcaption></figure>
			{/if}
		</section>
	{:else}
		<div class="grid">
			{#each shown as r (keyOf(r))}
				{@const k = keyOf(r)}
				<article class="rcard" data-room={k} use:lazy={k}>
					<div class="head">
						<b>{CITY_NAME[r.city]} · {r.name}</b>
						<span>{r.housing} · rank {r.rank} · {r.view.shape}/{r.view.variant} · Style {r.view.style} · {viewOf(r).pieces.length} pieces · {r.ms} ms</span>
					</div>
					<div class="canvas">
						{#if near[k] && on3d}{@render stage(r)}{/if}
					</div>
					<div class="ctl">
						<div class="seg" role="group" aria-label="Time">
							{#each TIMES as t (t)}<button type="button" class:on={tOf(k) === t} onclick={() => set(k, { t })}>{t}</button>{/each}
						</div>
						<div class="seg" role="group" aria-label="View">
							{#each [0, 1, 2, 3] as y (y)}<button type="button" class:on={yawOf(k) === y} onclick={() => set(k, { yaw: y })}>{y}</button>{/each}
						</div>
						<select aria-label="Tier" value={tierOf(k)} onchange={(e) => set(k, { tier: e.currentTarget.value as TierOpt })}>
							<option value="auto">auto</option><option value="high">high</option><option value="low">low</option>
						</select>
						{@render editTools(r)}
						<button type="button" class="tool" onclick={() => (full = k)}>Full</button>
						<span class="st">{stat[k] ?? ''}{picked[k] ? ` · ${picked[k]}` : ''}{note[k] ? ` · ${note[k]}` : ''}{fallback[k] ? ` · fallback ${fallback[k]}` : ''}</span>
					</div>
					{#if r.skipped.length}
						<details><summary>{r.skipped.length} kit {r.skipped.length === 1 ? 'piece' : 'pieces'} refused</summary><ul>{#each r.skipped as s (s)}<li>{s}</li>{/each}</ul></details>
					{/if}
				</article>
			{/each}
		</div>
	{/if}
</main>

<style>
	:global(body) {
		background: #0f172a;
		margin: 0;
	}
	.dev {
		padding: 12px 16px 40px;
		color: #e2e8f0;
		font: 13px/1.4 'Plus Jakarta Sans', system-ui, sans-serif;
		max-width: 1680px;
		margin: 0 auto;
	}
	header {
		position: sticky;
		top: 0;
		z-index: 2;
		background: #0f172a;
		padding: 6px 0 10px;
	}
	h1 {
		font-size: 18px;
		margin: 0 0 8px;
	}
	h1 small {
		font-weight: 500;
		color: #94a3b8;
		font-size: 12px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}
	.seg {
		display: inline-flex;
		flex-wrap: wrap;
		border-radius: 8px;
		overflow: hidden;
		border: 1px solid #334155;
	}
	.seg button,
	.tool,
	select {
		background: #1e293b;
		color: #cbd5e1;
		border: 0;
		padding: 6px 9px;
		font: inherit;
		cursor: pointer;
		min-height: 32px;
	}
	.seg button + button {
		border-left: 1px solid #334155;
	}
	.seg button.on {
		background: #22b573;
		color: #fff;
	}
	select,
	.tool {
		border: 1px solid #334155;
		border-radius: 8px;
		width: auto;
	}
	.chk {
		display: inline-flex;
		gap: 4px;
		align-items: center;
	}
	.thumbs {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		margin-top: 8px;
	}
	.thumbs img {
		border-radius: 8px;
		flex: none;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 440px), 1fr));
		gap: 14px;
	}
	.rcard {
		background: #111827;
		border: 1px solid #1f2937;
		border-radius: 14px;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}
	.head {
		padding: 8px 10px 6px;
		display: flex;
		flex-direction: column;
	}
	.head span {
		color: #94a3b8;
		font-size: 12px;
	}
	.canvas {
		height: 290px;
		background: #1b2333;
	}
	.ctl {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 8px 10px;
		align-items: center;
	}
	.st {
		color: #94a3b8;
		font-size: 12px;
	}
	details {
		padding: 0 10px 8px;
		color: #fca5a5;
		font-size: 12px;
	}
	details ul {
		margin: 4px 0 0;
		padding-left: 18px;
	}
	.full .fbar {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
		margin-bottom: 8px;
	}
	.full .fbar span {
		color: #94a3b8;
	}
	.big {
		height: min(74vh, 900px);
		border-radius: 14px;
		overflow: hidden;
	}
	.pick {
		color: #94a3b8;
		min-height: 1.4em;
	}
	.snap {
		margin: 8px 0 0;
	}
	.snap img {
		border-radius: 10px;
		height: auto;
	}
	.snap figcaption {
		color: #94a3b8;
	}
	@media (max-width: 600px) {
		header {
			position: static;
		}
		.dev {
			padding: 8px 10px 30px;
		}
		.canvas {
			height: 250px;
		}
		.big {
			height: 58vh;
		}
	}
</style>
