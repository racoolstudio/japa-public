<script lang="ts">
	import type { LayoutProps } from './$types';
	import Hud from '#lib/components/Hud.svelte';
	import Nav from '#lib/components/Nav.svelte';
	import Toasts from '#lib/components/Toasts.svelte';
	import Shortcuts from '#lib/components/Shortcuts.svelte';
	// the phone loads on its first open (13 KB of every /play page otherwise, WORK-SPEC §10)
	import type PhoneT from '#lib/components/Phone.svelte';
	import Moments from '#lib/components/Moments.svelte';
	import ProfileSheet from '#lib/components/ProfileSheet.svelte';
	import AgeSheet from '#lib/components/AgeSheet.svelte';
	import EventSheet from '#lib/components/EventSheet.svelte';
	import VibesSheet from '#lib/components/VibesSheet.svelte';
	import { onMount, tick, untrack } from 'svelte';
	// SOUND (owner, 15 Oct): the first tap unlocks it; money in and out after a tap
	import { installSound, recentGesture, sfx } from '#lib/client/sound.svelte.ts';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { page, updated } from '$app/state';
	import { version } from '$app/env';
	import { inertOthers } from '#lib/components/ui.ts';
	import { WHATS_NEW, buildTime, updatedLabel } from '#lib/game/whatsnew.ts';

	let { data, children }: LayoutProps = $props();
	let hudH = $state(52);
	let hudwrap = $state<HTMLElement | null>(null);
	let phoneOpen = $state(false);
	/** the visa desk's "your statement" link opens the phone on the bank (a japa:phone event) */
	let phoneStart = $state<'bank' | null>(null);
	$effect(() => {
		const on = (e: Event) => {
			phoneStart = (e as CustomEvent<{ screen?: 'bank' }>).detail?.screen ?? null;
			phoneOpen = true;
		};
		window.addEventListener('japa:phone', on);
		return () => window.removeEventListener('japa:phone', on);
	});
	let PhoneC = $state.raw<typeof PhoneT | null>(null);
	let phoneP = false;
	$effect(() => {
		if (!phoneOpen || PhoneC || phoneP) return;
		phoneP = true;
		void import('#lib/components/Phone.svelte').then((m) => (PhoneC = m.default)).catch(() => { phoneP = false; });
	});
	// the map and the room designer are full-bleed: the HUD floats over them
	const full = $derived(page.route.id === '/play' || page.route.id === '/play/home');
	// the Houses app lays its listings and houses out two across on a desktop screen
	const wide = $derived(page.route.id === '/play/houses');

	// the floating HUD on the map is absolutely positioned, so its wrapper is 0 px tall: measure the HUD itself
	$effect(() => {
		const el = hudwrap?.firstElementChild as HTMLElement | null;
		if (!el) return;
		const ro = new ResizeObserver(() => (hudH = Math.round(el.getBoundingClientRect().height)));
		ro.observe(el);
		return () => ro.disconnect();
	});

	// a new build is out (version poll, SIM-SPEC §7.1): the next tap is a full page load, so a stale tab
	// picks up the new chunks instead of failing on one that is gone
	beforeNavigate(({ willUnload, to }) => {
		if (updated.current && !willUnload && to?.url) location.href = to.url.href;
	});

	/** times when the server will have news for us: shift end, passport, visa decision, pool draw, release, holiday end */
	const dueTimes = (p: typeof data.player) =>
		[p.shift?.endsAt, p.passportReadyAt, p.plan?.visaReadyAt, p.plan?.nextDrawAt, p.detainedUntil, p.vacationUntil].filter((t): t is number => typeof t === 'number' && t > 0);

	// ----- "how will I know the update is live" (update 3): a one-time notice after a reload into a new build, the
	// new-build-ready notice while a tab stays open across a deploy, and What's new (also opened from the Me page) -----
	const VERSION_KEY = 'japa:version-seen';
	let updatedNote = $state(false);
	let whatsNew = $state(false);
	let wnClose = $state<HTMLButtonElement | null>(null);
	let noteTimer: ReturnType<typeof setTimeout> | undefined;
	/** a new build is out while this tab is open (SvelteKit's version poll): offer the reload, once */
	let readyDismissed = $state(false);
	const readyNote = $derived(updated.current && !readyDismissed && !updatedNote);
	function openWhatsNew() {
		updatedNote = false;
		whatsNew = true;
	}
	$effect(() => {
		const on = () => openWhatsNew();
		window.addEventListener('japa:whatsnew', on);
		return () => window.removeEventListener('japa:whatsnew', on);
	});
	$effect(() => {
		if (!whatsNew) return;
		const release = inertOthers(['.hudwrap', 'main', '.nav']);
		const before = document.activeElement as HTMLElement | null;
		tick().then(() => wnClose?.focus({ preventScroll: true }));
		return () => {
			release();
			queueMicrotask(() => {
				if (before && document.contains(before) && !before.closest('[inert]')) before.focus({ preventScroll: true });
			});
		};
	});

	/**
	 * SOUND: the ka-ching of money in, the coins of money out, when it moves just after a tap (an action's result, a fare)
	 * or as a shift ends (its pay); money that drifts on a background refresh is silent
	 */
	let cash0: { c: number; cur: string; shift: boolean } | null = null;
	$effect(() => {
		const c = data.player.cash, cur = data.player.currency, shift = !!data.player.shift;
		untrack(() => {
			const was = cash0;
			cash0 = { c, cur, shift };
			if (!was || was.cur !== cur || c === was.c) return;
			if (recentGesture(15_000) || (was.shift && !shift && c > was.c)) sfx(c > was.c ? 'cash_in' : 'cash_out');
		});
	});

	onMount(() => {
		installSound();
		// the version this device last ran: a different one means Japa was updated since (storage can be missing or throw)
		let seenVersion: string | null = null;
		let stored = false;
		try {
			seenVersion = localStorage.getItem(VERSION_KEY);
			localStorage.setItem(VERSION_KEY, version);
			stored = true;
		} catch {
			stored = false;
		}
		if (stored && seenVersion !== version) {
			// first time on this device: a player who began before this build still hears about it; a brand-new one does not
			const built = buildTime(version);
			const isNew = seenVersion === null && (built === null || (data.player.createdAt ?? 0) >= built);
			if (!isNew) {
				updatedNote = true;
				noteTimer = setTimeout(() => (updatedNote = false), 15_000);
			}
		}
		// refresh stats when the tab comes back, so energy and decisions are current
		let last = Date.now();
		const onVis = () => {
			if (document.visibilityState !== 'visible' || Date.now() - last < 15_000) return;
			last = Date.now();
			invalidateAll();
		};
		document.addEventListener('visibilitychange', onVis);
		const iv = setInterval(() => document.visibilityState === 'visible' && invalidateAll(), 90_000);
		const refreshed = new Set<number>();
		const startedAt = Date.now();
		const due = setInterval(() => {
			if (document.visibilityState !== 'visible') return;
			const now = Date.now();
			// only times that pass while the page is open; older ones were settled by the load that brought them
			const hit = dueTimes(data.player).filter((t) => t > startedAt - 60_000 && now >= t + 300 && !refreshed.has(t));
			if (hit.length) {
				for (const t of hit) refreshed.add(t);
				invalidateAll();
			}
		}, 2000);
		return () => {
			document.removeEventListener('visibilitychange', onVis);
			clearInterval(iv);
			clearInterval(due);
			clearTimeout(noteTimer);
		};
	});
</script>

<div data-city={data.player.city} style="min-height: 100vh; min-height: 100dvh; background: var(--bg); --hud-h: {hudH}px">
	<div bind:this={hudwrap} class="hudwrap" class:floating={full} class:pinned={!full}><Hud player={data.player} view={data.view} float={full} verify={data.verify} banner={data.notice} /></div>
	<main class="wrap page" class:full class:wide>
		{@render children()}
	</main>
	<Toasts />
	<Shortcuts onphone={() => (phoneOpen = !phoneOpen)} />
	{#if PhoneC}<PhoneC player={data.player} open={phoneOpen} start={phoneStart} onclose={() => { phoneOpen = false; phoneStart = null; }} />{/if}
	<!-- the profile sheet behind every name (SIM-SPEC §6.5): one for the whole game, opened by EV.profile -->
	<ProfileSheet />
	<Nav onphone={() => (phoneOpen = !phoneOpen)} {phoneOpen} />
	<Moments player={data.player} now={data.view.now} />
	<!-- the dead-end sheets (a banner or a refusal opens them over the map, an interior or the room) -->
	<AgeSheet player={data.player} now={data.view.now} />
	<EventSheet player={data.player} now={data.view.now} />
	<VibesSheet player={data.player} now={data.view.now} />
	{#if updatedNote}
		<div class="upnote" role="status" data-update-note>
			<button type="button" class="un-main" onclick={openWhatsNew}><span aria-hidden="true">✨</span> Japa was updated · <b>What's new ›</b></button>
			<button type="button" class="un-x" aria-label="Dismiss the update notice" onclick={() => (updatedNote = false)}>✕</button>
		</div>
	{:else if readyNote}
		<div class="upnote" role="status" data-update-ready>
			<button type="button" class="un-main" onclick={() => location.reload()}><span aria-hidden="true">✨</span> A new Japa is ready · <b>Reload ›</b></button>
			<button type="button" class="un-x" aria-label="Not now" onclick={() => (readyDismissed = true)}>✕</button>
		</div>
	{/if}
	{#if whatsNew}
		<div class="wn-back" role="presentation" onclick={() => (whatsNew = false)}></div>
		<div class="wn" role="dialog" aria-modal="true" aria-labelledby="wn-title" tabindex="-1" data-whats-new onkeydown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); whatsNew = false; } }}>
			<div class="wn-head">
				<div>
					<h2 id="wn-title">What's new</h2>
					<p class="tiny muted">Japa · updated {updatedLabel(version)} Lagos time</p>
				</div>
				<button type="button" class="btn sm ghost wn-x" aria-label="Close" bind:this={wnClose} onclick={() => (whatsNew = false)}>✕</button>
			</div>
			<ul class="wn-list">
				{#each WHATS_NEW.items as it (it.title)}
					<li><span class="wn-ic" aria-hidden="true">{it.emoji}</span><span class="wn-t"><b>{it.title}</b><span class="small muted">{it.text}</span></span></li>
				{/each}
			</ul>
			<button type="button" class="btn primary block" onclick={() => (whatsNew = false)}>Got it</button>
		</div>
	{/if}
</div>

<style>
	/* on subpages the HUD (cash, energy) stays pinned while you scroll and buy */
	.hudwrap.pinned { position: sticky; top: 0; z-index: 20; }
	.hudwrap.pinned :global(.hud) { position: relative; }
	@media (min-width: 1000px) { main.wide { max-width: 1040px; } }

	/* the update notice: a compact pill under the HUD (toasts sit over it while they last) */
	.upnote { position: fixed; z-index: 78; top: calc(var(--hud-h, 56px) + 8px); left: 50%; transform: translateX(-50%); max-width: calc(100% - 24px); display: flex; align-items: stretch; background: #fff; color: var(--fg); border: 1px solid color-mix(in srgb, var(--lagoon) 40%, var(--line)); border-radius: 999px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22); animation: unpop 0.2s ease-out; }
	.un-main { appearance: none; background: none; border: 0; min-height: 44px; padding: 0 6px 0 16px; font: inherit; font-size: 0.875rem; font-weight: 600; color: inherit; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
	.un-main b { color: var(--lagoon); }
	.un-x { appearance: none; background: none; border: 0; border-left: 1px solid var(--line); min-width: 44px; min-height: 44px; color: var(--muted); font: inherit; cursor: pointer; border-radius: 0 999px 999px 0; }
	@keyframes unpop { from { transform: translate(-50%, -6px); opacity: 0; } }

	/* What's new: a bottom sheet on a phone, a card in the middle on a wide screen */
	.wn-back { position: fixed; inset: 0; z-index: 85; background: rgba(13, 18, 28, 0.5); }
	.wn { position: fixed; left: 0; right: 0; bottom: 0; z-index: 86; max-width: 520px; margin: 0 auto; max-height: calc(100dvh - 24px); overflow-y: auto; overscroll-behavior: contain; background: var(--card); color: var(--fg); border-radius: 22px 22px 0 0; padding: 14px 16px calc(16px + env(safe-area-inset-bottom)); display: grid; gap: 12px; box-shadow: 0 -12px 40px rgba(16, 24, 40, 0.28); outline: none; }
	@media (min-width: 640px) { .wn { bottom: 50%; transform: translateY(50%); border-radius: 22px; } }
	.wn-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
	.wn-head h2 { font-size: 1.3rem; margin: 0; }
	.wn-head p { margin: 2px 0 0; }
	.wn-x { min-width: 44px; min-height: 44px; }
	.wn-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
	.wn-list li { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 10px; align-items: start; }
	.wn-ic { font-size: 1.3rem; line-height: 1.4; text-align: center; }
	.wn-t { display: grid; gap: 2px; min-width: 0; }
	.wn-t .small { line-height: 1.35; }
	@media (prefers-reduced-motion: reduce) { .upnote { animation: none; } }
</style>
