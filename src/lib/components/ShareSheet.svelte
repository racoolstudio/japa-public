<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { inertOthers, moveFocus } from '#lib/components/ui.ts';
	import { captionOf, copyCaption, countShare, filenameOf, handedOver, kindOf, renderSource, shareOrSave, titleOf, type CardFormat, type ShareSource } from '#lib/share/share.ts';

	/**
	 * The share preview (BLUEPRINT-GAPS §3.C, §3.E): the card as it will be posted, Story 9:16 or
	 * Post 4:5, Share, and Copy caption. The card kit is imported the first time this opens. Pass
	 * `source` to open it and null to close it; `blob` reuses a picture already drawn for `format`.
	 */
	let {
		source,
		onclose,
		format: start = 'story',
		blob: ready = null
	}: { source: ShareSource | null; onclose: () => void; format?: CardFormat; blob?: Blob | null } = $props();

	let format = $state<CardFormat>('story');
	let cache = $state<Partial<Record<CardFormat, { blob: Blob; url: string }>>>({});
	let busy = $state(false);
	let err = $state('');
	let status = $state('');
	let box = $state<HTMLElement | null>(null);
	let shareBtn = $state<HTMLButtonElement | null>(null);
	let made: ShareSource | null = null;
	const cur = $derived(cache[format] ?? null);
	const label: Record<CardFormat, string> = { story: 'Story 9:16', post: 'Post 4:5' };

	function reset() {
		for (const c of Object.values(cache)) if (c) URL.revokeObjectURL(c.url);
		cache = {};
		err = '';
		status = '';
	}
	async function draw(src: ShareSource, fmt: CardFormat) {
		if (cache[fmt]) return;
		busy = true;
		err = '';
		try {
			// a preview has no tap to keep alive: wait longer for a face that is still being drawn
			const blob = await renderSource(src.type === 'score' ? src : { ...src, me: { faceMs: 8000, ...src.me } }, fmt);
			if (made !== src) return;
			cache[fmt] = { blob, url: URL.createObjectURL(blob) };
		} catch (e) {
			if (made === src) err = 'Could not draw the picture. Try again.';
			console.error(e);
		} finally {
			if (made === src) busy = false;
		}
	}
	// a new source: start over at the requested format
	$effect(() => {
		const src = source;
		const fmt = start, blob = ready;
		if (src === made) return;
		untrack(() => {
			reset();
			made = src;
			if (!src) return;
			format = fmt;
			if (blob) cache[fmt] = { blob, url: URL.createObjectURL(blob) };
			void draw(src, fmt);
		});
	});
	// modal: the page behind takes no focus or taps; focus comes back on close
	$effect(() => {
		if (!source) return;
		const release = inertOthers(['.hudwrap', 'main', '.nav', '.moment']);
		const restore = moveFocus(shareBtn ?? box);
		return () => {
			release();
			restore();
		};
	});
	onDestroy(reset);

	function pick(f: CardFormat) {
		format = f;
		if (source) void draw(source, f);
	}
	async function share() {
		if (!source || !cur) return;
		status = '';
		const out = await shareOrSave(cur.blob, { filename: filenameOf(source, cur.blob.type), text: captionOf(source), title: titleOf(source) });
		if (handedOver(out)) countShare(kindOf(source), format);
		status = out === 'downloaded' ? 'Saved. Post it from your gallery.' : out === 'blocked' ? 'Tap Share again.' : out === 'shared' ? 'Shared. Wahala don pass.' : '';
	}
	async function copy() {
		if (!source) return;
		status = (await copyCaption(captionOf(source))) ? 'Caption copied.' : 'Could not copy. Long-press the caption instead.';
	}
	/** the sheet lives on <body>, so it is never inside the page it makes inert, nor under the HUD */
	function portal(node: HTMLElement) {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}
	function onKey(e: KeyboardEvent) {
		if (source && e.key === 'Escape') {
			e.stopImmediatePropagation();
			onclose();
		}
	}
</script>

<svelte:window onkeydowncapture={onKey} />

{#if source}
	<div class="ss" use:portal>
		<div class="ssback" role="presentation" onclick={onclose}></div>
		<div class="sscard" role="dialog" aria-modal="true" aria-labelledby="ss-title" tabindex="-1" bind:this={box} data-kind={kindOf(source)}>
			<div class="row between">
				<h2 id="ss-title">Share</h2>
				<button type="button" class="btn sm ghost" onclick={onclose} aria-label="Close">✕</button>
			</div>
			<div class="chips" role="radiogroup" aria-label="Picture size">
				{#each ['story', 'post'] as const as f (f)}
					<button type="button" role="radio" aria-checked={format === f} class="btn sm {format === f ? 'on' : ''}" onclick={() => pick(f)}>{label[f]}</button>
				{/each}
			</div>
			<div class="pv {format}">
				{#if cur}<img src={cur.url} alt="Your card, {label[format]}" />
				{:else if err}<p class="small bad">{err}</p>
				{:else}<p class="small muted">Printing your letter…</p>{/if}
			</div>
			<p class="tiny muted cap">{captionOf(source)}</p>
			<div class="row" style="gap: 8px">
				<button type="button" class="btn primary grow" onclick={share} disabled={!cur || busy} bind:this={shareBtn}>Share</button>
				<button type="button" class="btn" onclick={copy}>Copy caption</button>
			</div>
			<p class="tiny" aria-live="polite" style="min-height: 1.2em; margin: 0">{status}</p>
		</div>
	</div>
{/if}

<style>
	.ss { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 16px; background: rgba(13, 18, 28, 0.78); animation: ssfade 0.15s ease-out; }
	.ssback { position: absolute; inset: 0; }
	.sscard { position: relative; width: min(420px, 100%); max-height: calc(100dvh - 32px); overflow: auto; background: var(--card); border-radius: 20px; padding: 14px 16px 10px; display: flex; flex-direction: column; gap: 10px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.45); }
	.sscard h2 { font-size: 1.2rem; }
	.chips { display: flex; gap: 6px; }
	.chips .btn.on { background: var(--accent); color: var(--accent-fg); border-color: transparent; }
	.pv { display: grid; place-items: center; background: #0f172a; border-radius: 12px; overflow: hidden; margin: 0 auto; max-width: 100%; }
	/* the preview keeps the picture's shape and fits a phone screen with the buttons under it */
	.pv.story { aspect-ratio: 9 / 16; height: min(56dvh, 560px); }
	.pv.post { aspect-ratio: 4 / 5; height: min(48dvh, 440px); }
	.pv img { width: 100%; height: 100%; object-fit: contain; display: block; }
	.pv p { color: #cbd5e1; padding: 12px; text-align: center; }
	.cap { margin: 0; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; user-select: text; }
	@keyframes ssfade { from { opacity: 0; } }
	@media (prefers-reduced-motion: reduce) { .ss { animation: none; } }
</style>
