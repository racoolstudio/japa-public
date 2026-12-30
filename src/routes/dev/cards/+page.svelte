<script lang="ts">
	import type { PageProps } from './$types';
	import { onMount } from 'svelte';
	import ShareSheet from '#lib/components/ShareSheet.svelte';
	import LetterStrip from '#lib/components/LetterStrip.svelte';
	import type { CardFormat, ShareSource } from '#lib/share/share.ts';
	import type { Letter } from '#lib/game/types.ts';
	import { toBlob } from '#lib/share/canvas.ts';

	/**
	 * Visual QA for the share-card kit: every fixture in both formats, drawn with the real kit, with
	 * its render time and file size. window.__cards holds the blobs for scripted screenshots.
	 */
	let { data }: PageProps = $props();
	type Shot = { url: string; ms: number; paint?: number; kb: number; w: number; h: number; type: string; err?: string };
	let shots = $state<Record<string, Shot>>({});
	let done = $state(false);
	let sheet = $state<ShareSource | null>(null);
	const FORMATS: CardFormat[] = ['story', 'post'];
	let only = $state<CardFormat | 'both'>('both');

	// ?face=flat prints every card with the flat face, as when the portrait is not drawn yet
	// ?host=japa.example prints that host in the footer instead of the dev machine
	const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
	const flat = params.get('face') === 'flat';
	const host = params.get('host') || undefined;
	const meOf = (fx: (typeof data.fixtures)[number]) => ({ handle: fx.handle, look: fx.look, fx: { GBP: 2260, USD: 1550, CAD: 1100 }, host, ...(flat ? { faceMs: 1 } : {}) });
	const sourceOf = (fx: (typeof data.fixtures)[number]): ShareSource =>
		fx.src.type === 'brag' ? { type: 'brag', data: fx.src.data, me: meOf(fx) } : fx.src.type === 'score' ? { type: 'score', data: fx.src.data, host } : fx.src.type === 'forbes' ? { type: 'forbes', data: fx.src.data, me: meOf(fx) } : fx.src.type === 'fork' ? { type: 'fork', data: fx.src.data, me: meOf(fx) } : fx.src.type === 'sign' ? { type: 'sign', data: fx.src.data, me: meOf(fx) } : { type: 'letter', letter: fx.src.letter as Letter, me: meOf(fx) };
	const stripLetters = $derived(data.fixtures.filter((f) => f.src.type === 'letter' && !f.name.endsWith('-long')).map((f) => (f.src as { letter: Letter }).letter));

	onMount(async () => {
		const kit = await import('#lib/share/cards.ts');
		const blobs: Record<string, Blob> = {};
		(window as unknown as { __cards: Record<string, Blob> }).__cards = blobs;
		for (const fx of data.fixtures) {
			for (const fmt of FORMATS) {
				const key = `${fx.name}|${fmt}`;
				const t0 = performance.now();
				try {
					const c = await kit.paintSource(sourceOf(fx), fmt);
					const t1 = performance.now();
					const blob = await toBlob(c);
					const ms = Math.round(performance.now() - t0);
					const url = URL.createObjectURL(blob);
					const img = await createImageBitmap(blob);
					blobs[key] = blob;
					shots[key] = { url, ms, paint: Math.round(t1 - t0), kb: Math.round(blob.size / 1024), w: img.width, h: img.height, type: blob.type };
				} catch (e) {
					shots[key] = { url: '', ms: 0, paint: 0, kb: 0, w: 0, h: 0, type: '', err: String(e) };
				}
			}
		}
		done = true;
		document.documentElement.dataset.cardsDone = '1';
	});
</script>

<svelte:head><title>Share cards · dev</title></svelte:head>

<div class="wrap stack" style="padding: 16px; max-width: 1400px; margin: 0 auto">
	<div class="row between wrap-row">
		<h1>Share cards</h1>
		<div class="row" style="gap: 6px">
			{#each ['both', 'story', 'post'] as k (k)}<button type="button" class="btn sm {only === k ? 'primary' : ''}" onclick={() => (only = k as typeof only)}>{k}</button>{/each}
		</div>
	</div>
	<p class="small muted">Every card kind from fixture letters, both formats. "-long" fixtures use a 16-character handle, ₦999,999,999 and the longest copy. {done ? 'All rendered.' : 'Rendering…'}</p>
	<div class="card stack" style="gap: 8px">
		<h3>Letter strip</h3>
		<LetterStrip letters={stripLetters} me={{ handle: 'tunde', fx: { GBP: 2260, USD: 1550, CAD: 1100 } }} />
	</div>
	<div class="grid">
		{#each data.fixtures as fx (fx.name)}
			{#each FORMATS.filter((f) => only === 'both' || only === f) as fmt (fmt)}
				{@const s = shots[`${fx.name}|${fmt}`]}
				<figure class="card" data-card={fx.name} data-format={fmt}>
					<figcaption class="row between tiny">
						<b>{fx.name} · {fmt}</b>
						{#if s}<span class="muted mono">{s.w}×{s.h} · {s.kb} KB · {s.paint} + {(s.ms ?? 0) - (s.paint ?? 0)} ms · {s.type.replace('image/', '')}</span>{/if}
					</figcaption>
					{#if s?.err}<p class="tiny bad">{s.err}</p>
					{:else if s}<img src={s.url} alt="{fx.name} {fmt}" width={s.w} height={s.h} />
					{:else}<div class="ph {fmt}"></div>{/if}
					<button type="button" class="btn sm" onclick={() => (sheet = sourceOf(fx))}>Share sheet</button>
				</figure>
			{/each}
		{/each}
	</div>
</div>

<ShareSheet source={sheet} onclose={() => (sheet = null)} />

<style>
	.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
	figure { margin: 0; display: flex; flex-direction: column; gap: 8px; }
	img { width: 100%; height: auto; border-radius: 8px; background: #111; }
	.ph { width: 100%; background: var(--bg-2); border-radius: 8px; }
	.ph.story { aspect-ratio: 9 / 16; }
	.ph.post { aspect-ratio: 4 / 5; }
</style>
