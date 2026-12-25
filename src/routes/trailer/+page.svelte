<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import type { PageProps } from './$types';
	import { createTrailer, type Overlay } from '#lib/trailer/runtime.ts';
	import { SHOTS, HERO } from '#lib/trailer/shots.ts';
	import { PHONE_APPS } from '#lib/game/phone.ts';

	let { data }: PageProps = $props();
	let host: HTMLDivElement;
	let caps = $state<{ text: string; k: number; size: string; pos: string; accent: boolean }[]>([]);
	let ovs = $state<{ overlay: Overlay; k: number }[]>([]);
	let status = $state('loading the cities…');
	// the frame size is fixed for the whole recording: read once
	const W = untrack(() => data.w), H = untrack(() => data.h);
	const wide = W > H;
	/** pop-in: scale and rise with k in 0..1 */
	const pop = (k: number) => `opacity:${k};transform:translate(-50%, ${(1 - k) * 24}px) scale(${0.92 + 0.08 * k})`;

	onMount(() => {
		let cleanup = () => {};
		(async () => {
			const THREE = await import('three');
			const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
			const { RoundedBoxGeometry } = await import('three/addons/geometries/RoundedBoxGeometry.js');
			const trailer = await createTrailer(THREE, GLTFLoader, RoundedBoxGeometry, {
				width: W, height: H, look: HERO, shots: SHOTS, host,
				onCaptions: (c, o) => { caps = c; ovs = o; }
			});
			status = '';
			const api = {
				duration: trailer.duration,
				starts: trailer.starts,
				shots: SHOTS.map((s) => ({ key: s.key, dur: s.dur, sfx: s.sfx ?? 'whoosh', stampAt: (s.overlays ?? []).find((o) => o.kind === 'stamp')?.from ?? null })),
				seek: (t: number) => trailer.seek(t)
			};
			(window as unknown as { __trailer: typeof api }).__trailer = api;
			trailer.seek(0);
			cleanup = () => trailer.renderer.dispose();
		})();
		return () => cleanup();
	});
	const apps = PHONE_APPS.slice(0, 12);
</script>

<svelte:head><title>Trailer</title></svelte:head>

<div class="frame" style="width: {W}px; height: {H}px" class:wide>
	<div class="canvas" bind:this={host}></div>
	{#if status}<p class="status">{status}</p>{/if}

	<!-- captions -->
	{#if caps.some((c) => c.pos === 'low')}<div class="scrim" style="opacity: {Math.max(...caps.filter((c) => c.pos === 'low').map((c) => c.k))}"></div>{/if}
	{#each caps as c, i (c.text + i)}
		<div class="cap {c.size} {c.pos} {c.accent ? 'accent' : ''}" style={pop(c.k)}>{c.text}</div>
	{/each}

	<!-- overlays: the game's own UI, drawn clean -->
	{#each ovs as o (o.overlay.kind + o.overlay.from)}
		{#if o.overlay.kind === 'toast'}
			<div class="toastcard {o.overlay.data?.kind ?? ''}" style={pop(o.k)}>{o.overlay.data?.text}</div>
		{:else if o.overlay.kind === 'event'}
			<div class="eventcard" style={pop(o.k)}>
				<div class="row"><b>🛵 {o.overlay.data?.title}</b><span class="chip">event</span></div>
				<p>{o.overlay.data?.text}</p>
				<div class="btns"><span class="btn primary">{o.overlay.data?.a}</span><span class="btn">{o.overlay.data?.b}</span></div>
			</div>
		{:else if o.overlay.kind === 'phone'}
			<div class="msg" style={pop(o.k)}>
				<div class="row"><b>{o.overlay.data?.from}</b><span class="meta">{o.overlay.data?.meta}</span></div>
				<p>{o.overlay.data?.text}</p>
			</div>
		{:else if o.overlay.kind === 'stamp'}
			<div class="stamp" style="opacity:{Math.min(1, o.k * 1.5)};transform:rotate(-12deg) scale({1.9 - 0.9 * Math.min(1, o.k * 1.3)})">{o.overlay.data?.text}</div>
		{:else if o.overlay.kind === 'apps'}
			<div class="apps" style={pop(o.k)}>
				{#each apps as a (a.key)}<div class="app"><span class="tile" style="background:{a.bg}">{a.emoji}</span><span>{a.name}</span></div>{/each}
			</div>
		{:else if o.overlay.kind === 'end'}
			<div class="end" style="opacity:{o.k}">
				<div class="logo">✈️ Japa</div>
				<div class="tag">The emigration sim.</div>
				<div class="flags">🇳🇬 → 🇬🇧 🇨🇦 🇺🇸</div>
				<div class="lead">Hustle in Lagos, Abuja or PH. Survive the embassy. Land abroad. Survive that too.</div>
				<div class="pill">Sign up free</div>
				<div class="foot">Nothing here has real-world value. Not the naira, not the visa, definitely not the uncle.</div>
			</div>
		{/if}
	{/each}
</div>

<style>
	:global(body) { margin: 0; background: #000; }
	.frame { position: relative; overflow: hidden; background: #3f9fd6; font-family: 'Plus Jakarta Sans', system-ui, sans-serif; }
	.canvas :global(canvas) { display: block; }
	.status { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font: 600 28px Fredoka, sans-serif; margin: 0; }
	.cap { position: absolute; left: 50%; transform: translateX(-50%); max-width: 86%; text-align: center; color: #fff; font-family: Fredoka, sans-serif; font-weight: 700; line-height: 1.12; letter-spacing: -0.01em; -webkit-text-stroke: 3px rgba(15, 20, 35, 0.55); paint-order: stroke fill; text-shadow: 0 6px 24px rgba(0, 0, 0, 0.55), 0 2px 4px rgba(0, 0, 0, 0.5); pointer-events: none; }
	/* accent captions are white on a green sticker, readable on any background */
	.cap.accent { color: #fff; background: #16a34a; -webkit-text-stroke: 0; padding: 10px 28px 14px; border-radius: 26px; box-shadow: 0 14px 40px rgba(0, 0, 0, 0.35); text-shadow: none; }
	/* a soft scrim under low captions */
	.scrim { position: absolute; left: 0; right: 0; bottom: 0; height: 34%; background: linear-gradient(to top, rgba(10, 14, 28, 0.55), rgba(10, 14, 28, 0)); pointer-events: none; }
	.cap.big { font-size: 78px; }
	.cap.huge { font-size: 118px; line-height: 1; }
	.cap.small { font-size: 52px; font-weight: 600; }
	.cap.low { bottom: 14%; }
	.cap.mid { top: 42%; }
	.cap.top { top: 12%; }
	.wide .cap.big { font-size: 64px; }
	.wide .cap.huge { font-size: 100px; }
	.wide .cap.small { font-size: 42px; }
	.wide .cap.low { bottom: 11%; }
	.toastcard { position: absolute; top: 12%; left: 50%; transform: translateX(-50%); width: 82%; background: #fff; color: #1d2433; border-left: 10px solid #22b573; border-radius: 22px; padding: 26px 30px; font-size: 40px; font-weight: 600; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35); }
	.toastcard.bad { border-left-color: #ef5a6f; }
	.eventcard { position: absolute; top: 14%; left: 50%; transform: translateX(-50%); width: 86%; background: #fff7f7; color: #1d2433; border: 3px solid #f5b5be; border-radius: 28px; padding: 30px 34px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35); }
	.eventcard .row, .msg .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 38px; }
	.eventcard .chip { background: #ef5a6f; color: #fff; border-radius: 999px; padding: 6px 18px; font-size: 26px; font-weight: 700; }
	.eventcard p, .msg p { font-size: 34px; line-height: 1.3; margin: 16px 0 20px; }
	.eventcard .btns { display: flex; gap: 14px; flex-wrap: wrap; }
	.eventcard .btn { border-radius: 999px; padding: 16px 26px; font-size: 30px; font-weight: 700; background: #eef2f7; }
	.eventcard .btn.primary { background: #22b573; color: #fff; }
	.msg { position: absolute; top: 10%; left: 50%; transform: translateX(-50%); width: 84%; background: #fff; color: #1d2433; border-radius: 28px; padding: 28px 32px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35); border-left: 12px solid #25d366; }
	.msg .meta { color: #6b7280; font-size: 26px; }
	.stamp { position: absolute; top: 36%; left: 50%; margin-left: -44%; width: 88%; text-align: center; font-family: Fredoka, sans-serif; font-weight: 700; font-size: 150px; color: #15803d; border: 16px solid #15803d; border-radius: 30px; padding: 14px 0 22px; letter-spacing: 0.06em; background: rgba(255, 255, 255, 0.92); box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45); }
	.stamp::after { content: 'EMBASSY OF YOUR DREAMS · STUDENT VISA'; display: block; font-size: 30px; letter-spacing: 0.08em; margin-top: 4px; color: #166534; }
	.wide .stamp { font-size: 120px; top: 30%; }
	.apps { position: absolute; top: 22%; left: 50%; transform: translateX(-50%); width: 84%; display: grid; grid-template-columns: repeat(4, 1fr); gap: 26px 10px; background: linear-gradient(170deg, #1d2b6b, #4c1d95 50%, #db2777); border-radius: 44px; padding: 40px 24px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.5); }
	.apps .app { display: flex; flex-direction: column; align-items: center; gap: 10px; color: #fff; font-size: 26px; font-weight: 600; }
	.apps .tile { width: 128px; height: 128px; border-radius: 34px; display: grid; place-items: center; font-size: 64px; box-shadow: 0 10px 24px rgba(0, 0, 0, 0.3); }
	.wide .apps { width: 52%; top: 14%; }
	.end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 26px; padding: 0 60px; text-align: center; color: #1d2433; background: rgba(238, 242, 247, 0.94); }
	.end .logo { font-family: Fredoka, sans-serif; font-weight: 700; font-size: 180px; line-height: 1; letter-spacing: -3px; }
	.end .tag { font-family: Fredoka, sans-serif; font-weight: 600; font-size: 64px; color: #22b573; }
	.end .flags { font-size: 72px; letter-spacing: 14px; }
	.end .lead { font-size: 40px; line-height: 1.4; max-width: 820px; font-weight: 500; }
	.end .pill { margin-top: 20px; background: #22b573; color: #fff; font-weight: 700; font-size: 52px; padding: 30px 90px; border-radius: 999px; box-shadow: 0 20px 50px rgba(34, 181, 115, 0.35); }
	.end .foot { margin-top: 30px; font-size: 26px; color: #5b6474; max-width: 760px; line-height: 1.45; }
	.wide .end .logo { font-size: 140px; }
	.wide .end .lead { font-size: 32px; }
</style>
