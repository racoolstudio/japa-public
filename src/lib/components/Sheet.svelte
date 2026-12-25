<script lang="ts">
	import type { Snippet } from 'svelte';
	import { inertOthers, moveFocus } from '#lib/components/ui.ts';
	let { title, open, onclose, children }: { title: string; open: boolean; onclose: () => void; children: Snippet } = $props();

	let sheet = $state<HTMLElement | null>(null);
	let closeBtn = $state<HTMLButtonElement | null>(null);
	/** ≥ 1100 px the sheet is a side panel next to the map, not a modal */
	let wide = $state(false);
	let dragY = $state(0);
	let startY: number | null = null;

	$effect(() => {
		const mq = window.matchMedia('(min-width: 1100px)');
		wide = mq.matches;
		const on = () => (wide = mq.matches);
		mq.addEventListener('change', on);
		return () => mq.removeEventListener('change', on);
	});
	$effect(() => {
		if (!open) return;
		document.body.classList.add('sheet-open');
		// keyboard and screen-reader users land in the sheet, not on the chip behind it
		const restore = moveFocus(closeBtn);
		return () => {
			document.body.classList.remove('sheet-open');
			queueMicrotask(restore);
		};
	});
	$effect(() => {
		if (!open || wide) return;
		// modal on phones: the map, HUD and nav behind the backdrop take no focus or taps
		return inertOthers(['.cityview', '.hudwrap', '.nav']);
	});

	function onKey(e: KeyboardEvent) {
		// Escape closes even from inside an input
		if (e.key === 'Escape') {
			e.stopPropagation();
			onclose();
		}
	}
	// swipe the handle (or header) down to close
	function down(e: PointerEvent) {
		if (wide || (e.target as HTMLElement).closest('button')) return;
		startY = e.clientY;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}
	function move(e: PointerEvent) {
		if (startY === null) return;
		dragY = Math.max(0, e.clientY - startY);
	}
	function up() {
		if (startY === null) return;
		startY = null;
		if (dragY > 80) onclose();
		dragY = 0;
	}
</script>

{#if open}
	{#if !wide}<div class="backdrop" onclick={onclose} role="presentation"></div>{/if}
	<div class="sheet" class:side={wide} role="dialog" aria-modal={wide ? 'false' : 'true'} aria-labelledby="sheet-title" bind:this={sheet} onkeydown={onKey} tabindex="-1" style:transform={dragY ? `translateY(${dragY}px)` : null}>
		<div class="grab" role="presentation" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
			<div class="handle" aria-hidden="true"></div>
			<div class="row between head">
				<h2 id="sheet-title">{title}</h2>
				<button class="btn sm ghost x" onclick={onclose} aria-label="Close" bind:this={closeBtn}>✕</button>
			</div>
		</div>
		<div class="body">
			{@render children()}
		</div>
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.55);
		z-index: 40;
		animation: fade 0.15s ease-out;
	}
	.sheet {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 41;
		max-width: 560px;
		margin: 0 auto;
		/* under the HUD pill, never over it; the handle and ✕ stay put while the body scrolls */
		max-height: calc(100dvh - var(--hud-h, 52px) - 8px);
		background: var(--bg);
		border: 1px solid var(--line);
		border-bottom: 0;
		border-radius: 18px 18px 0 0;
		padding-top: 8px;
		display: flex;
		flex-direction: column;
		animation: up 0.18s ease-out;
		box-shadow: 0 -20px 60px rgba(0, 0, 0, 0.5);
		outline: none;
	}
	.grab {
		touch-action: none;
		cursor: grab;
		flex: none;
	}
	.head {
		padding: 0 max(12px, env(safe-area-inset-right)) 6px max(16px, env(safe-area-inset-left));
		gap: 8px;
	}
	.head h2 {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.x {
		flex: none;
		width: var(--tap, 44px);
		height: var(--tap, 44px);
		padding: 0;
		border-radius: 50%;
		font-size: 1rem;
	}
	.handle {
		width: 40px;
		height: 4px;
		border-radius: 2px;
		background: var(--line);
		margin: 0 auto 6px;
	}
	.body {
		overflow-y: auto;
		/* room for the first line's ascenders and focus rings */
		overscroll-behavior: contain;
		padding: 4px max(16px, env(safe-area-inset-right)) calc(16px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
	}
	/* desktop: a 420 px panel on the right, the map stays usable beside it */
	.sheet.side {
		top: 0;
		left: auto;
		right: 0;
		bottom: var(--nav-h, 64px);
		width: 420px;
		max-width: none;
		max-height: none;
		margin: 0;
		border-radius: 0 0 0 18px;
		border: 0;
		border-left: 1px solid var(--line);
		box-shadow: -20px 0 50px rgba(0, 0, 0, 0.18);
		animation: side 0.18s ease-out;
	}
	.sheet.side .handle {
		display: none;
	}
	.sheet.side .grab {
		cursor: default;
		padding-top: 6px;
	}
	@keyframes up {
		from {
			transform: translateY(24px);
			opacity: 0;
		}
		to {
			transform: none;
			opacity: 1;
		}
	}
	@keyframes side {
		from {
			transform: translateX(24px);
			opacity: 0;
		}
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
</style>
