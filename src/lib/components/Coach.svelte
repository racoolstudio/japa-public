<script lang="ts">
	/**
	 * The first-day coach (beginner guide): about eight short steps, each with a pointer ringed round the real element.
	 * It never blocks play: the ring lets taps through, the card sits above the map's bottom bars, it hides while a sheet
	 * or a trip is up and folds to a 44 px pill. Skip stops it for good on this account; the step is remembered, so it
	 * resumes where it was left (coach.svelte.ts). "Show me around" starts it again.
	 */
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import type { CoachStep } from '#lib/game/guide.ts';
	import { coachAsk, coachDisabled, coachRead, coachWrite, type CoachRec } from '#lib/client/coach.svelte.ts';

	let {
		handle,
		steps,
		eligible,
		checks,
		bottom,
		hidden
	}: {
		handle: string;
		steps: CoachStep[];
		/** a new player: no tour yet, nothing done */
		eligible: boolean;
		checks: Partial<Record<NonNullable<CoachStep['check']>, boolean>>;
		/** px the page's bottom bars (workbar, place strip) take */
		bottom: number;
		/** a sheet, a trip or an interior is up */
		hidden: boolean;
	} = $props();

	let rec = $state<CoachRec | null>(null);
	let ready = $state(false);
	let folded = $state(false);
	let ring = $state<{ x: number; y: number; w: number; h: number } | null>(null);
	/** px from the screen's bottom to the top of the map's bottom bars (the nav and the page's own bars sit under it) */
	let lift = $state(0);
	let lastNonce = coachAsk.nonce;

	const running = $derived(ready && rec?.s === 'on');
	const i = $derived(Math.min(Math.max(0, rec?.i ?? 0), steps.length - 1));
	const step = $derived(steps[i]);
	const last = $derived(i === steps.length - 1);

	function save(r: CoachRec) {
		rec = r;
		coachWrite(handle, r);
	}
	function start() {
		folded = false;
		save({ s: 'on', i: 0 });
	}
	const go = (n: number) => save({ s: 'on', i: Math.min(steps.length - 1, Math.max(0, n)) });
	const skip = () => save({ s: 'skipped', i });
	const finish = () => save({ s: 'done', i });

	onMount(() => {
		if (coachDisabled()) return;
		const r = coachRead(handle);
		const tour = page.url.searchParams.get('tour') === '1';
		rec = r;
		if (tour) {
			start();
			// drop ?tour=1 so a reload does not restart it
			const u = new URL(page.url.href);
			u.searchParams.delete('tour');
			setTimeout(() => {
				try {
					goto(u.pathname + u.search, { state: page.state, shallow: true, replace: true }).catch(() => {});
				} catch {
					/* router not ready: the param stays, harmless */
				}
			}, 0);
		} else if (!r && eligible) start();
		ready = true;
	});

	// "Show me around" from the checklist
	$effect(() => {
		const n = coachAsk.nonce;
		if (n === lastNonce) return;
		lastNonce = n;
		untrack(() => {
			if (!coachDisabled()) {
				start();
				ready = true;
			}
		});
	});

	/** the first element of the step's selector list that is on the page and drawn */
	function find(sel: string | null): HTMLElement | null {
		if (!sel) return null;
		for (const one of sel.split(',')) {
			const el = document.querySelector<HTMLElement>(one.trim());
			if (el && el.getClientRects().length) return el;
		}
		return null;
	}

	// the ring follows the real element (it moves with the map's bars, the strip's scroll and the keyboard)
	$effect(() => {
		const sel = step?.target ?? null;
		if (!running || hidden || folded) {
			ring = null;
			return;
		}
		let scrolled = '';
		const measure = () => {
			const bar = document.querySelector('.ov.bottom');
			lift = bar ? Math.max(0, Math.round(innerHeight - bar.getBoundingClientRect().top)) : bottom;
			const el = find(sel);
			if (!el) {
				ring = null;
				return;
			}
			// a chip scrolled out of the place strip comes into view once per step
			if (el.hasAttribute('data-place') && scrolled !== sel) {
				scrolled = sel ?? '';
				try {
					el.scrollIntoView({ inline: 'center', block: 'nearest' });
				} catch {
					/* old browser */
				}
			}
			const b = el.getBoundingClientRect();
			const inView = b.right > 0 && b.left < innerWidth && b.bottom > 0 && b.top < innerHeight;
			ring = inView ? { x: b.left, y: b.top, w: b.width, h: b.height } : null;
		};
		measure();
		const iv = setInterval(measure, 300);
		addEventListener('resize', measure);
		return () => {
			clearInterval(iv);
			removeEventListener('resize', measure);
		};
	});

	/** the pointer sits above the element when it is in the lower half, below it when in the upper half */
	const arrowUp = $derived(!!ring && ring.y + ring.h / 2 < innerHeight / 2);
</script>

{#if running && !hidden && step}
	{#if ring}
		<div class="ring" class:up={arrowUp} style="left: {ring.x - 4}px; top: {ring.y - 4}px; width: {ring.w + 8}px; height: {ring.h + 8}px" data-coach-ring aria-hidden="true">
			<span class="ptr">{arrowUp ? '👆' : '👇'}</span>
		</div>
	{/if}
	{#if folded}
		<button type="button" class="pill" style="bottom: {(lift || bottom + 60) + 10}px" data-coach-pill onclick={() => (folded = false)}>👋 Tour {i + 1}/{steps.length} <span aria-hidden="true">▴</span></button>
	{:else}
		<section class="coach" style="bottom: {(lift || bottom + 60) + 10}px" aria-label="Quick tour" data-coach data-coach-step={step.key} data-coach-i={i}>
			<div class="head">
				<span class="n">Step {i + 1} of {steps.length}</span>
				{#if step.check && checks[step.check]}<span class="chip good">✓ done</span>{/if}
				<button type="button" class="fold" aria-label="Fold the tour" data-coach-fold onclick={() => (folded = true)}>▾</button>
			</div>
			<h3><span aria-hidden="true">{step.icon}</span> {step.title}</h3>
			<div class="lines" aria-live="polite">
				{#each step.lines as l (l)}<p>{l}</p>{/each}
			</div>
			<div class="row">
				{#if i > 0}<button type="button" class="btn sm" data-coach-back onclick={() => go(i - 1)}>‹ Back</button>{/if}
				{#if last}
					<a class="btn sm" href="/play/guide" data-coach-guide onclick={finish}>📖 How to play</a>
					<button type="button" class="btn sm primary" data-coach-next onclick={finish}>Got it</button>
				{:else}
					<button type="button" class="btn sm primary" data-coach-next onclick={() => go(i + 1)}>Next ›</button>
				{/if}
				<button type="button" class="btn sm ghost skip" data-coach-skip onclick={skip}>Skip tour</button>
			</div>
		</section>
	{/if}
{/if}

<style>
	.coach {
		position: fixed;
		left: 12px;
		right: 12px;
		max-width: 420px;
		margin: 0 auto;
		z-index: 30;
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 8px 12px 10px;
		background: var(--card);
		color: var(--fg);
		border: 1px solid color-mix(in srgb, var(--accent) 50%, var(--line));
		border-radius: 14px;
		box-shadow: 0 10px 28px rgba(16, 24, 40, 0.28);
	}
	.head { display: flex; align-items: center; gap: 8px; }
	.n { font-size: 0.68rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted, #667085); flex: 1; }
	.fold { appearance: none; border: 0; background: none; font: inherit; font-size: 1rem; color: var(--muted, #667085); min-width: 44px; min-height: 36px; margin: -6px -8px -6px 0; cursor: pointer; }
	h3 { font-size: 1rem; margin: 0; }
	.lines { display: flex; flex-direction: column; gap: 3px; }
	.lines p { margin: 0; font-size: 0.8rem; line-height: 1.3; }
	.row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; }
	.row .btn { min-height: 44px; }
	.skip { margin-left: auto; }
	.pill {
		position: fixed;
		left: 50%;
		transform: translateX(-50%);
		z-index: 30;
		min-height: 44px;
		padding: 0 16px;
		border-radius: 999px;
		border: 1px solid color-mix(in srgb, var(--accent) 50%, var(--line));
		background: var(--card);
		color: var(--fg);
		font: inherit;
		font-size: 0.8rem;
		font-weight: 700;
		box-shadow: 0 6px 18px rgba(16, 24, 40, 0.22);
		cursor: pointer;
	}
	/* the ring lets every tap through to the real button under it */
	.ring {
		position: fixed;
		z-index: 29;
		pointer-events: none;
		border: 3px solid var(--accent, #0a7);
		border-radius: 12px;
		box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #0a7) 25%, transparent);
		animation: pulse 1.4s ease-in-out infinite;
	}
	.ptr { position: absolute; left: 50%; font-size: 1.5rem; line-height: 1; transform: translateX(-50%); top: calc(100% + 2px); animation: bob 0.9s ease-in-out infinite; }
	.ring:not(.up) .ptr { top: auto; bottom: calc(100% + 2px); }
	@keyframes pulse { 50% { box-shadow: 0 0 0 9px color-mix(in srgb, var(--accent, #0a7) 10%, transparent); } }
	@keyframes bob { 50% { transform: translateX(-50%) translateY(4px); } }
	@media (prefers-reduced-motion: reduce) {
		.ring, .ptr { animation: none; }
	}
</style>
