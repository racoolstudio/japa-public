<script lang="ts">
	import { normalizeLook, type Look } from '#lib/game/avatar.ts';
	import { openProfile } from '#lib/components/chat/chat.ts';

	let {
		look,
		size = 36,
		handle = '',
		/** abroad in winter: the coat if they bought one, a shiver if not */
		winter = false,
		coat = false,
		/** a tap opens their profile sheet (SIM-SPEC §6.5): every face anywhere does, unless it sits inside a link */
		profile = false
	}: { look: Partial<Look> | null | undefined; size?: number; handle?: string; winter?: boolean; coat?: boolean; profile?: boolean } = $props();
	let src = $state('');
	let el = $state<HTMLElement | null>(null);
	let seen = $state(false);
	const bg = $derived(normalizeLook(look).topColor);
	const tappable = $derived(profile && !!handle);
	const hit = $derived(Math.max(44, size));
	// only faces that scroll into view get drawn
	$effect(() => {
		const node = el;
		if (!node) return;
		const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { seen = true; io.disconnect(); } }, { rootMargin: '120px' });
		io.observe(node);
		return () => io.disconnect();
	});
	$effect(() => {
		if (!seen) return;
		// sharp on 3x phone screens, and never below 2x for smooth edges
		const l = look, w = winter, c = coat, px = Math.min(256, Math.round(size * Math.max(2, Math.min(3, window.devicePixelRatio || 1))));
		let alive = true;
		import('#lib/game/portrait.ts').then((m) => m.portrait(l, px, 'head', w, c)).then((u) => { if (alive) src = u; }).catch(() => {});
		return () => { alive = false; };
	});
</script>

{#if tappable}
	<!-- at least 44 × 44 to tap, yet it takes only the face's room: negative margins around a small face -->
	<button type="button" class="tap" bind:this={el} style="width: {hit}px; height: {hit}px; margin: {(size - hit) / 2}px" title="@{handle}" aria-label="@{handle}'s profile" onclick={(e) => openProfile(handle, e)}>
		<span class="pt" style="width: {size}px; height: {size}px; --bg: {bg}">
			{#if src}<img {src} alt="" width={size} height={size} />{:else}<span class="ini">{handle.slice(0, 1).toUpperCase()}</span>{/if}
		</span>
	</button>
{:else}
	<span class="pt" bind:this={el} style="width: {size}px; height: {size}px; --bg: {bg}" title={handle ? `@${handle}` : undefined}>
		{#if src}<img {src} alt={handle ? `@${handle}` : ''} width={size} height={size} />{:else}<span class="ini">{handle.slice(0, 1).toUpperCase()}</span>{/if}
	</span>
{/if}

<style>
	.pt { display: inline-grid; place-items: center; flex: none; border-radius: 50%; overflow: hidden; background: color-mix(in srgb, var(--bg) 22%, #eef2f7); box-shadow: 0 0 0 2px #fff, 0 1px 3px rgba(0, 0, 0, 0.12); vertical-align: middle; }
	.pt img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.ini { font: 700 0.8rem Fredoka, system-ui, sans-serif; color: #1d2433; }
	.tap { display: inline-grid; place-items: center; flex: none; padding: 0; border: 0; background: none; cursor: pointer; border-radius: 50%; vertical-align: middle; }
	.tap:focus-visible { outline: 3px solid #2f7de1; outline-offset: -4px; }
</style>
