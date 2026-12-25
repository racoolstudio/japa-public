<script lang="ts">
	/**
	 * The shift card (docs/WORK-SPEC.md §7.2; props: contract.ts ShiftCardProps): four rows over the stage on a phone.
	 * 1. the progress ring, "💼 {title} · level n" and Clock out (the first tap arms "Tap again: early pay cut" for 4 s);
	 * 2. "{pay} lands at HH:MM · N min left", on the city's own clock (seconds in the last minute);
	 * 3. "Now: {beat}" from the routine (drivers: "Follow on the map ›" when the host gives `onfollow`);
	 * 4. after the first answered task, "Dash ₦50 · ⭐ 3 · Last ★★★" (the family's word; "Last" only for 1 star or more),
	 *    and always, when the job has tasks live, the Tasks switch (role="switch").
	 * "Narrate shift" is a button first in the card's tab order, shown only while it has focus. Collapsed (the task panel
	 * is open): rows 1 and 2. The card holds the one live region of the shift view (§8.1). It reports its height so the
	 * stage can frame the band under it (§2.14). After the shift goes, `ended` keeps it 4 s with what landed (§7.6).
	 */
	import { onMount } from 'svelte';
	import type { ShiftCardProps } from '#lib/sim/contract.ts';
	import { shiftCard } from '#lib/game/interiors.ts';
	import { devicePrefs, loadDevicePrefs, setNarrate, leftText, starShapes, type Work } from '#lib/client/tasks.svelte.ts';

	let {
		player,
		now,
		nowLine,
		collapsed = false,
		live = undefined,
		onfollow = undefined,
		onclockout,
		onheight = undefined,
		work = null,
		ended = null,
		busy = false
	}: ShiftCardProps & {
		/** the task controller: row 4, the switch and the live region (WorkOverlay passes it) */
		work?: Work | null;
		/** the end card's text (§7.6): "Shift done. ₦4,635 landed (dash ₦150 included). ⭐ 9" */
		ended?: string | null;
		/** the host is posting: Clock out waits */
		busy?: boolean;
	} = $props();

	let el = $state<HTMLElement | null>(null);
	let armed = $state(false);
	let armTimer: ReturnType<typeof setTimeout> | undefined;
	let posting = $state(false);
	/** the card of the running shift, kept for the end card after the shift has gone */
	let kept = $state<ReturnType<typeof shiftCard> | null>(null);
	const fresh = $derived(player.shift ? shiftCard(player, now) : null);
	$effect(() => {
		if (fresh) kept = fresh;
	});
	const card = $derived(fresh ?? kept);
	const startedAt = $derived(player.shift?.startedAt ?? (card ? card.endsAt - 720_000 : 0));
	const left = $derived(card ? Math.max(0, card.endsAt - now) : 0);
	const done = $derived(!!ended || !player.shift || left <= 0);
	const ring = $derived.by(() => {
		if (!card) return 0;
		const total = Math.max(1, card.endsAt - startedAt);
		return Math.round(Math.min(1, Math.max(0, 1 - left / total)) * 100);
	});
	const narrate = $derived(devicePrefs.narrate);
	const tally = $derived(work?.tally ?? null);
	const showSwitch = $derived(!!work && (live ?? work.jobLive));
	const row4 = $derived(!!tally || showSwitch || !!work?.offNote || !!work?.breakNote);
	const nowText = $derived(nowLine?.() ?? '');

	onMount(() => {
		loadDevicePrefs();
		return () => clearTimeout(armTimer);
	});
	$effect(() => {
		const node = el;
		if (!node || !onheight) return;
		const ro = new ResizeObserver(() => onheight?.(Math.round(node.getBoundingClientRect().height)));
		ro.observe(node);
		return () => ro.disconnect();
	});
	// the panel closed after having focus: focus comes back to the card (§8.1)
	let seenReturn = 0;
	$effect(() => {
		const t = work?.returnTick ?? 0;
		if (t === seenReturn) return;
		seenReturn = t;
		queueMicrotask(() => {
			const a = document.activeElement;
			if (!a || a === document.body || !document.contains(a) || a.closest('[data-task-panel]')) el?.focus({ preventScroll: true });
		});
	});

	async function clockOut() {
		if (posting) return;
		if (!armed) {
			armed = true;
			clearTimeout(armTimer);
			armTimer = setTimeout(() => (armed = false), 4000);
			return;
		}
		armed = false;
		clearTimeout(armTimer);
		posting = true;
		try {
			await onclockout();
		} finally {
			posting = false;
		}
	}
</script>

{#if card}
	<section class="sc" class:collapsed aria-label="Your shift" data-shift data-collapsed={collapsed || undefined} tabindex="-1" bind:this={el}>
		<button type="button" class="narr" aria-pressed={narrate} data-narrate onclick={() => setNarrate(!narrate)}>
			<span aria-hidden="true">{narrate ? '🔊' : '🔇'}</span><span class="nt">Narrate shift: {narrate ? 'on' : 'off'}</span>
		</button>
		<div class="r1">
			<svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" class="bg" /><circle cx="18" cy="18" r="15" class="fg" style="stroke-dasharray: {Math.round(ring * 0.942)} 94.2" /></svg>
			<p class="title"><b><span aria-hidden="true">💼 </span>{card.title}</b>{card.level ? ` · level ${card.level}` : ''}</p>
			{#if !done}
				<button type="button" class="btn sm co" class:armed onclick={clockOut} disabled={busy || posting} data-clockout>{armed ? 'Tap again: early pay cut' : 'Clock out'}</button>
			{/if}
		</div>
		{#if ended}
			<p class="r2 endline" data-ended>{ended}</p>
		{:else if done}
			<p class="r2 endline">Shift done.</p>
		{:else}
			<p class="r2">{card.pay} lands at {card.lands} · {leftText(left)} left</p>
		{/if}
		{#if !collapsed && !done}
			{#if nowText || onfollow}
				<div class="r3">
					{#if nowText}<p class="now" data-now title={`Now: ${nowText}`}>Now: {nowText}</p>{/if}
					{#if onfollow}<button type="button" class="btn sm follow" onclick={onfollow} data-follow>Follow on the map ›</button>{/if}
				</div>
			{/if}
			{#if row4}
				<div class="r4">
					<p class="tally" data-tally>
						{#if work?.offNote}Tasks off. Your pay is the same.
						{:else if work?.breakNote}You have been serving for an hour. Stretch small; the shift runs without you.
						{:else if tally}
							{#if tally.tips > 0}<span class="w">{`${tally.word} `}</span>{`${tally.tipsText} · `}{/if}<span aria-hidden="true">⭐</span><span class="sr-only">stars</span>{` ${tally.stars}`}{#if tally.last}<span class="last">{' · Last '}<span aria-hidden="true">{starShapes(tally.last)}</span><span class="sr-only">{`${tally.last} of 3 stars`}</span></span>{/if}
						{/if}
					</p>
					{#if showSwitch && work}
						<button type="button" class="sw" role="switch" aria-label="Tasks" aria-checked={work.tasksOn} data-tasks-switch disabled={work.busy === 'prefs'} onclick={() => work?.setTasks(!work.tasksOn)}>
							<span class="sl">Tasks</span><span class="track" aria-hidden="true"><i></i></span><span class="st" aria-hidden="true">{work.tasksOn ? 'On' : 'Off'}</span>
						</button>
					{/if}
				</div>
			{/if}
		{/if}
		<!-- the one live region on shift (§8.1): Narrate off silences beat and event lines in the queue, never task lines -->
		<p class="sr-only" aria-live="polite" aria-atomic="true" data-live>{work?.speaker.text ?? ''}</p>
	</section>
{/if}

<style>
	.sc {
		position: absolute;
		top: var(--work-card-top, 60px);
		left: 12px;
		right: calc(12px + var(--work-side, 0px));
		z-index: 4;
		display: grid;
		gap: 2px;
		padding: 8px 12px 8px 10px;
		border-radius: 16px;
		background: var(--card, #fff);
		color: var(--fg, #1d2433);
		box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
		-webkit-user-select: text;
		user-select: text;
		outline: none;
		font-family: var(--font-body, system-ui);
	}
	.sc:focus-visible { box-shadow: 0 0 0 3px #22c55e, 0 6px 20px rgba(0, 0, 0, 0.3); }
	@media (min-width: 900px) { .sc { max-width: 440px; } }
	.sc p { margin: 0; }
	.r1 { display: flex; align-items: center; gap: 10px; min-height: 44px; }
	.title { flex: 1; min-width: 0; font-size: 0.875rem; line-height: 1.25; overflow-wrap: anywhere; }
	.co { flex: none; min-height: 44px; white-space: nowrap; }
	.co.armed { background: var(--bad, #c4262c); color: #fff; border-color: transparent; white-space: normal; max-width: 150px; }
	.r2 { font-size: 0.8rem; color: var(--muted, #5b6472); padding-left: 50px; line-height: 1.3; }
	.r2.endline { color: var(--fg, #1d2433); font-weight: 700; font-size: 0.875rem; }
	.r3 { display: flex; align-items: center; gap: 8px; padding-left: 50px; min-width: 0; }
	.now { flex: 1; min-width: 0; font-size: 0.875rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.35; }
	.follow { flex: none; }
	.r4 { display: flex; align-items: center; gap: 8px; padding-left: 50px; min-height: 44px; }
	.tally { flex: 1; min-width: 0; font-size: 0.8125rem; font-weight: 600; line-height: 1.3; }
	.ring { width: 40px; height: 40px; transform: rotate(-90deg); flex: none; }
	.ring circle { fill: none; stroke-width: 4; }
	.ring .bg { stroke: var(--line, #e5e7eb); }
	.ring .fg { stroke: var(--accent, #137d4b); stroke-linecap: round; transition: stroke-dasharray 1s linear; }
	/* the Tasks switch: 44 px tall; on and off in words, not colour alone */
	.sw {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 44px;
		min-width: 44px;
		padding: 0 10px;
		border: 1px solid var(--line, #e3e8ef);
		border-radius: 999px;
		background: var(--bg-2, #f6f8fb);
		color: var(--fg, #1d2433);
		font: 700 0.8125rem/1 var(--font-body, system-ui);
		cursor: pointer;
	}
	.sw:disabled { opacity: 0.6; }
	.sw .track { position: relative; width: 30px; height: 18px; border-radius: 999px; background: #64748b; flex: none; }
	.sw .track i { position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: left 0.15s; }
	.sw[aria-checked='true'] .track { background: var(--accent, #137d4b); }
	.sw[aria-checked='true'] .track i { left: 14px; }
	.sw .st { min-width: 22px; text-align: left; }
	.sw:focus-visible, .co:focus-visible, .narr:focus-visible, .follow:focus-visible { outline: 3px solid #22c55e; outline-offset: 2px; }
	/* Narrate: first in the tab order, seen only while focused (§7.2) */
	.narr {
		position: absolute;
		top: 6px;
		right: 8px;
		z-index: 2;
		min-width: 44px;
		min-height: 44px;
		padding: 0 12px;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		border-radius: 999px;
		border: 0;
		background: #0f172a;
		color: #fff;
		font: 700 0.8125rem/1 var(--font-body, system-ui);
		cursor: pointer;
		opacity: 0;
		pointer-events: none;
		clip-path: inset(50%);
	}
	.narr:focus, .narr:focus-visible { opacity: 1; pointer-events: auto; clip-path: none; }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
	/* 360 wide: row 4 says "₦75 · ⭐ 5" */
	@media (max-width: 379px) {
		.tally .w, .tally .last { display: none; }
		.r2, .r3, .r4 { padding-left: 0; }
	}
	@media (prefers-reduced-motion: reduce) {
		.ring .fg, .sw .track i { transition: none; }
	}
</style>
