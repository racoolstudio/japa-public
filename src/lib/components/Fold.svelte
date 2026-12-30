<script lang="ts">
	/**
	 * A card that folds to a slim 44 px pill on a phone, so checklists and event cards over the map do not
	 * bury it (SIM-SPEC §7.3). Tap the pill to open the card; tap its header to fold it again. Wider screens
	 * (≥ 700 px and ≥ 760 px tall) start open. The choice is remembered per `key` for this tab.
	 *
	 *   <Fold key="first-minute" cls="card checklist" icon="✅" title="First minute in Lagos" meta="2/5">…</Fold>
	 *   <Fold key="event" cls="card danger" icon="🛵" title="Lagos wahala" meta="choose" tone="bad" nudge>…</Fold>
	 *
	 * `nudge`: the folded pill pulses once (an event that blocks work). The card keeps `cls` on its root,
	 * so selectors like `.card.danger` still find it, folded or open.
	 */
	import type { Snippet } from 'svelte';
	let {
		key,
		title,
		icon = '',
		meta = '',
		tone = 'plain',
		cls = 'card',
		nudge = false,
		open: forced = undefined,
		children
	}: { key: string; title: string; icon?: string; meta?: string; tone?: 'plain' | 'accent' | 'bad'; cls?: string; nudge?: boolean; open?: boolean; children: Snippet } = $props();

	const store = $derived(`japa:fold:${key}`);
	const roomy = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 700px) and (min-height: 760px)').matches;
	function initial(): boolean {
		if (forced !== undefined) return forced;
		try {
			const v = sessionStorage.getItem(store);
			if (v === '1' || v === '0') return v === '1';
		} catch {
			/* private mode */
		}
		return roomy();
	}
	let isOpen = $state(false);
	$effect.pre(() => {
		isOpen = initial();
	});
	function set(v: boolean) {
		isOpen = v;
		try {
			sessionStorage.setItem(store, v ? '1' : '0');
		} catch {
			/* private mode */
		}
	}
	const id = $derived(`fold-${key.replace(/[^a-z0-9_-]/gi, '')}`);
</script>

<div class="{cls} fold {tone}" class:folded={!isOpen} data-fold={key} data-open={isOpen ? '1' : '0'}>
	<button type="button" class="foldhead" class:nudge={nudge && !isOpen} aria-expanded={isOpen} aria-controls={id} data-fold-head onclick={() => set(!isOpen)}>
		{#if icon}<span class="ic" aria-hidden="true">{icon}</span>{/if}
		<span class="t" {title}>{title}</span>
		{#if meta}<span class="meta">{meta}</span>{/if}
		<span class="chev" aria-hidden="true">{isOpen ? '▴' : '▾'}</span>
	</button>
	{#if isOpen}
		<div class="foldbody" {id}>{@render children()}</div>
	{/if}
</div>

<style>
	.fold.folded {
		padding: 0 !important;
		border-radius: 999px;
		box-shadow: 0 6px 18px rgba(16, 24, 40, 0.16);
	}
	.foldhead {
		appearance: none;
		width: 100%;
		min-height: 44px;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 14px;
		margin: 0;
		background: none;
		border: 0;
		border-radius: inherit;
		color: var(--fg);
		font: 600 0.88rem/1.2 var(--font-body);
		text-align: left;
		cursor: pointer;
	}
	.fold:not(.folded) .foldhead {
		min-height: 44px;
		padding: 0 2px 0 0;
		margin: -6px 0 2px;
	}
	.foldhead:focus-visible {
		outline: 2px solid var(--lagoon, #2f7de1);
		outline-offset: 2px;
	}
	.ic {
		display: inline-block;
		width: 1.25em;
		text-align: center;
		flex: none;
	}
	.t {
		flex: 1;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.meta {
		flex: none;
		font-size: 0.78rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.fold.bad .t,
	.fold.bad .meta {
		color: var(--bad);
	}
	.chev {
		flex: none;
		color: var(--muted);
		font-size: 0.8rem;
	}
	.nudge {
		animation: nudge 1.4s ease-in-out 2;
	}
	@keyframes nudge {
		50% {
			transform: scale(1.02);
			box-shadow: 0 0 0 4px color-mix(in srgb, var(--bad) 25%, transparent);
		}
	}
	.foldbody {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	@media (prefers-reduced-motion: reduce) {
		.nudge {
			animation: none;
		}
	}
</style>
