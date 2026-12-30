<script lang="ts">
	import { ageAnswered, blessingOf, fmtMoney as rawMoney, homeName } from '#lib/game/engine.ts';
	import { originOf, rateLabel, showCash } from '#lib/game/origins.ts';
	import { askAge, openVibes } from '#lib/components/deadEnds.ts';
	import { ABROAD_FOOD, ABROAD_LEISURE, CURRENCY, DAILY, DESTS, WORK_MIN_VIBES } from '#lib/game/config.ts';
	import type { PlayerState } from '#lib/game/types.ts';
	import { buzz } from '#lib/components/ui.ts';
	import { billsThisWeek, firstNotice, keeperOf, landlordOf, satLabel } from '#lib/game/houses.ts';
	import { itemOf } from '#lib/game/home.ts';
	import { cap1, countdown, deadline, lc1, noticeParts } from '#lib/components/houses/fmt.ts';
	import { atLabel, modeLabel, placeName } from '#lib/game/location.ts';
	import { justiceLabel } from '#lib/game/justice.ts';
	import { EV, type TripEvent } from '#lib/sim/contract.ts';
	import { page } from '$app/state';
	import type VerifyBannerT from '#lib/components/VerifyBanner.svelte';
	import { closedToday } from '#lib/client/verify.ts';
	import NoticeBanner from '#lib/components/NoticeBanner.svelte';
	import type { PublicNotice } from '#lib/gameControls.ts';
	let { player, view, float = false, verify = null, banner = null }: { player: PlayerState; view: { now: number; cap: number; fx: Record<string, number>; winter: boolean; weeksAbroad: number; onVacation: boolean; timeScale?: number }; float?: boolean ; verify?: { masked: string } | null; banner?: PublicNotice | null } = $props();

	// an unverified player's one slim banner (VerifyBanner, loaded when it shows): closed for the day on this device it stays away
	let VBanner = $state.raw<typeof VerifyBannerT | null>(null);
	let vClosed = $state(false);
	let vP = false;
	$effect(() => {
		if (!verify || vClosed || VBanner || vP || closedToday()) return;
		vP = true;
		void import('#lib/components/VerifyBanner.svelte').then((m) => (VBanner = m.default)).catch(() => { vP = false; });
	});
	const showVerify = $derived(!!verify && !vClosed && !!VBanner && !closedToday());

	const cityName: Record<string, string> = { lagos: 'Lagos', abuja: 'Abuja', ph: 'Port Harcourt', london: 'London', toronto: 'Toronto', houston: 'Houston' };
	const flag: Record<string, string> = { lagos: '🇳🇬', abuja: '🇳🇬', ph: '🇳🇬', london: '🇬🇧', toronto: '🇨🇦', houston: '🇺🇸' };
	const born = $derived(originOf(player));
	const homeBoard = $derived(born.id !== 'NG' && (player.city === 'lagos' || player.city === 'abuja' || player.city === 'ph'));
	const cityFlag = $derived(view.onVacation ? '🇳🇬' : homeBoard ? born.flag : flag[player.city]);
	const purse = (n: number) => showCash(n, player.currency, player.origin);
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? player.origin : 'NG');
	// the city's own clock: night things (clubs, vigils) open by local time, and the map light follows it
	const TZ: Record<string, string> = { lagos: 'Africa/Lagos', abuja: 'Africa/Lagos', ph: 'Africa/Lagos', london: 'Europe/London', toronto: 'America/Toronto', houston: 'America/Chicago' };
	let clockNow = $state(Date.now());
	$effect(() => {
		// a running quit notice or a held piece counts down here: tick every second then
		const fast = !!notice || !!player.justice || !!(player.held && player.held.until > Date.now());
		const iv = setInterval(() => (clockNow = Date.now()), fast ? 1000 : 20_000);
		return () => clearInterval(iv);
	});
	const clockTz = $derived(view.onVacation ? 'Africa/Lagos' : (TZ[player.city] ?? 'Africa/Lagos'));
	const clock = $derived(new Date(clockNow).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: clockTz }));
	const pct = (v: number, max = 100) => Math.max(0, Math.min(100, (v / max) * 100));
	/** the visa decision: the most suspenseful wait in the game gets a clock where you always look */
	const visaWait = $derived.by(() => {
		const pl = player.plan;
		if (player.phase !== 'ng' || !pl?.visaReadyAt || !['applied', 'processing', 'interview'].includes(pl.visa)) return null;
		const ms = pl.visaReadyAt - clockNow;
		if (ms <= 0) return pl.visa === 'interview' ? 'interview now' : 'decision any moment';
		const h = Math.floor(ms / 3_600_000), m = Math.max(1, Math.ceil((ms % 3_600_000) / 60_000));
		return `${pl.visa === 'interview' ? 'interview' : 'decision'} in ${h ? `${h}h ${m}m` : `${m}m`}`;
	});
	const barKind = (v: number, invert = false) => {
		const x = invert ? 100 - v : v;
		return x < 25 ? 'bad' : x < 50 ? '' : 'good';
	};
	const fxLine = $derived(
		player.currency === 'NGN'
			? `${born.id === 'NG' ? '' : `${rateLabel(born)} · `}£1 = ₦${Math.round(view.fx.GBP).toLocaleString()} · C$1 = ₦${Math.round(view.fx.CAD).toLocaleString()} · $1 = ₦${Math.round(view.fx.USD).toLocaleString()}`
			: `${CURRENCY[player.currency].symbol}1 = ₦${Math.round(view.fx[player.currency]).toLocaleString()}`
	);

	// ----- stats: labelled in the full view, explained on tap, flagged when they bite -----
	const hygiene = $derived(Math.floor(player.hygiene ?? 70));
	type Stat = { k: string; ic: string; name: string; val: number; max: number; invert?: boolean; danger: boolean; help: string };
	const stats = $derived<Stat[]>([
		{ k: 'energy', ic: '⚡', name: 'Energy', val: Math.floor(player.energy), max: view.cap, danger: player.energy < 10, help: `Work, study and travel cost energy. It refills with time${player.belle <= 0 ? ', but not on an empty stomach' : ''}. Your home and furniture set the cap (${view.cap}).` },
		{ k: 'belle', ic: '🍲', name: 'Belle', val: Math.floor(player.belle), max: 100, danger: player.belle < 20, help: 'Belle is your stomach. At 0, energy stops refilling. Chop something.' },
		{ k: 'vibes', ic: '✨', name: 'Vibes', val: Math.floor(player.vibes), max: 100, danger: player.vibes < WORK_MIN_VIBES, help: `Your mood. Below ${WORK_MIN_VIBES} you cannot face work. Food, friends, church, parties and calls home lift it.` },
		{ k: 'pressure', ic: '📞', name: 'Pressure', val: Math.floor(player.pressure), max: 100, invert: true, danger: player.pressure > 80, help: `Family pressure. It rises every day. Above the red line it drains your vibes${player.phase === 'abroad' ? ' and your phone rings all shift: shift pay −15 %' : ''}. Call home or send money.` },
		{ k: 'hygiene', ic: '🧼', name: 'Hygiene', val: hygiene, max: 100, danger: hygiene < 25, help: 'Below 25 your vibes fall twice as fast and some jobs turn you away. Bathe at home or visit the salon.' }
	]);
	/** the pill shows the three you act on every few minutes; pressure and hygiene join it when they bite */
	const pillStats = $derived(stats.filter((s) => s.k === 'energy' || s.k === 'belle' || s.k === 'vibes' || s.danger));
	let explain = $state<string | null>(null);
	const explained = $derived(stats.find((s) => s.k === explain) ?? null);

	// ----- one warning at a time, with a one-tap fix -----
	const openPlace = (id: string | undefined) => (id ? `/play?open=${id}` : '/play');
	const foodPlace = $derived(Object.values(ABROAD_FOOD[player.city] ?? {}).sort((a, b) => a.price - b.price)[0]?.places[0]);
	const leisure = $derived(Object.values(ABROAD_LEISURE[player.city] ?? {}));
	const vibesPlace = $derived([...leisure].filter((l) => !l.price).sort((a, b) => b.vibes - a.vibes)[0]?.places[0]);
	const pressurePlace = $derived([...leisure].sort((a, b) => (a.pressure ?? 0) - (b.pressure ?? 0))[0]?.places[0]);
	// this Saturday's bills (PROPERTY-SPEC §3.3): uncovered lease rent (the advance counts), arrears, estate dues
	const rent = $derived(billsThisWeek(player, view.now));
	const rentSoon = $derived(rent > 0 && player.rentDueAt - view.now < 2 * 86_400_000 && player.cash + player.savings < rent);
	/** a quit notice with arrears: the landlord takes the place back when it runs out */
	const notice = $derived(firstNotice(player));
	/** `short` is the banner under the pill (one line); `text` is the whole story, in the full view and the banner's title */
	const warning = $derived.by<{ short: string; text: string; fix: string; href: string; act?: 'vibes' } | null>(() => {
		if (player.phase === 'done' || view.onVacation) return null;
		// the court (owner, 15 Oct): the cell, bail, court and jail count down here, in the shared justice path's words
		if (player.justice) {
			const j = player.justice;
			const t = (j.stage === 'cell' ? (player.detainedUntil ?? j.courtAt) : j.stage === 'jail' ? (j.jailUntil ?? clockNow) : j.courtAt) - clockNow;
			const lbl = justiceLabel(player, clockNow) ?? '⚖️ Court case';
			const what = j.stage === 'cell' || j.stage === 'jail' ? 'left' : j.stage === 'court' ? 'to be heard' : 'to court';
			return { short: `${lbl.replace(/ until .*$/, '')}: ${countdown(t)} ${what}`, text: `${lbl}. ${countdown(t)} ${what}. Passport held while the case runs.`, fix: j.stage === 'court' ? 'Go to court' : 'Details', href: '/play' };
		}
		if (player.warrant) return { short: '🚨 Wanted: warrant out', text: 'You skipped court. A warrant is out and your passport is frozen. The next police contact is an arrest with no bail.', fix: 'Details', href: '/play' };
		if (player.detainedUntil && player.detainedUntil > view.now) {
			const at = new Date(player.detainedUntil).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });
			return { short: `🚓 Detained till ${at}`, text: `Detained until ${at} Lagos time. No work till then.`, fix: 'Map', href: '/play' };
		}
		if (notice?.lease.notice) {
			const L = landlordOf(notice.lease.landlord);
			const n = notice.lease.notice;
			const parts = noticeParts(notice.lease.arrears, notice.lease.cur);
			return { short: `📜 Quit notice: ${countdown(n.until - clockNow)} left`, text: `Quit notice: ${cap1(L.short)} takes the ${notice.city === player.city ? 'room' : `place in ${cityName[notice.city]}`} back in ${countdown(n.until - clockNow)} (${deadline(n.until)}). Pay ${fmtMoney(notice.lease.arrears, notice.lease.cur)}${parts ? `: ${parts}` : ''}.`, fix: 'Pay', href: '/play/houses?tab=rent' };
		}
		// the piece the landlord is holding "for the balance": 14 days (÷ TIME_SCALE) to redeem it, then the mechanic has it
		if (player.held && player.held.until > clockNow) {
			const H = player.held;
			const what = lc1(itemOf(H.piece.key)?.name ?? 'thing');
			return { short: `🔒 Your ${what}: ${fmtMoney(H.owed, H.cur)} to redeem`, text: `${keeperOf(landlordOf(H.landlord))} is holding your ${what} for ${fmtMoney(H.owed, H.cur)}. Redeem it by ${deadline(H.until)} (${countdown(H.until - clockNow)}).`, fix: 'Redeem', href: '/play/houses?tab=rent' };
		}
		if (player.belle < 20) return { short: `🍲 Hungry (${Math.floor(player.belle)})`, text: `Hungry (${Math.floor(player.belle)}🍲). ${player.belle <= 0 ? 'Energy has stopped refilling.' : 'Energy stops refilling at 0.'}`, fix: 'Chop', href: openPlace(foodPlace) };
		if (rentSoon) return { short: `🏠 Rent ${fmtMoney(rent, player.currency)} due ${satLabel(player.rentDueAt)}`, text: `Rent ${fmtMoney(rent, player.currency)} is due ${satLabel(player.rentDueAt)} and you have ${fmtMoney(player.cash + player.savings, player.currency)}. Miss it and the landlord gives you ${player.phase === 'ng' ? 'three' : 'seven'} days. Then the landlord takes it back.`, fix: 'Houses', href: '/play/houses?tab=rent' };
		if (player.vibes < WORK_MIN_VIBES) return { short: `✨ Vibes ${Math.floor(player.vibes)}: too low for work`, text: `Vibes ${Math.floor(player.vibes)}: too low to face work (needs ${WORK_MIN_VIBES}).`, fix: 'Lift them', href: openPlace(vibesPlace), act: 'vibes' };
		if (hygiene < 25) return { short: `🧼 Hygiene ${hygiene}: people step back`, text: `Hygiene ${hygiene}: people are stepping back. Vibes fall twice as fast.`, fix: 'Bathe', href: openPlace('home') };
		if (player.pressure > 80) return { short: `📞 Family pressure ${Math.floor(player.pressure)}`, text: `Family pressure ${Math.floor(player.pressure)}. It is eating your vibes${player.phase === 'abroad' ? ' and 15 % of your shift pay' : ''}.`, fix: player.phase === 'abroad' ? 'Send money' : 'Call home', href: player.phase === 'abroad' ? '/play/me#send' : openPlace(pressurePlace) };
		return null;
	});

	// ----- Wave 0.5: the Blessing card (7 slots on any 7 Lagos days; nothing resets) -----
	const blessing = $derived(blessingOf(player, view.now));
	// ----- Wave 0.3: the one-time age question for players from before it (signup asks everyone new) -----
	const ageOpen = $derived(!ageAnswered(player) && player.phase !== 'done');
	/** the question is a sheet over whatever the player is on (AgeSheet, in the play layout): a banner or a refusal opens it */
	function ageSheet() {
		open = false;
		askAge();
	}
	function vibesSheet() {
		open = false;
		openVibes();
	}

	// ----- where you are, or where you are going (SIM-SPEC §7.2) -----
	let trip = $state<TripEvent>(null);
	$effect(() => {
		const on = (e: Event) => (trip = (e as CustomEvent<TripEvent>).detail ?? null);
		window.addEventListener(EV.trip, on);
		return () => window.removeEventListener(EV.trip, on);
	});
	/**
	 * Your room's page while you are out (update 3: the owner opened the room designer from a venue and the pill said
	 * "📍 Masjid Al-Mizan" over his room, so it felt like being teleported home): the pill keeps where you really are and
	 * the line under it says you are looking at your room from there, with the way back to the map.
	 */
	const atNow = $derived(atLabel(player, view.now));
	const roomAway = $derived(!trip && (page.route.id ?? '').startsWith('/play/home') && player.at !== 'home' && atNow.startsWith('📍'));
	const where = $derived(trip ? `${modeLabel(player, trip.mode).emoji} → ${placeName(trip.city, trip.to)}` : atNow);
	const cityLabel = $derived(view.onVacation ? `${homeName(player)} (IJGB)` : homeBoard ? born.capital : cityName[player.city]);
	/** the pill's city chip: short names, so the place beside it keeps some room */
	const cityShort = $derived(view.onVacation ? `${homeName(player)} · IJGB` : homeBoard ? born.capital : player.city === 'ph' ? 'PH' : cityName[player.city]);

	// ----- collapsed pill ⇄ the full HUD: tap, S on a keyboard, tap outside or Escape to close -----
	let open = $state(false);
	let root = $state<HTMLElement | null>(null);
	let pillBtn = $state<HTMLButtonElement | null>(null);
	$effect(() => {
		const toggle = () => (open = !open);
		window.addEventListener('japa:hud', toggle);
		return () => window.removeEventListener('japa:hud', toggle);
	});
	$effect(() => {
		if (!open) return;
		const away = (e: PointerEvent) => {
			if (root && !root.contains(e.target as Node)) open = false;
		};
		const esc = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			e.stopPropagation();
			open = false;
			pillBtn?.focus();
		};
		document.addEventListener('pointerdown', away, true);
		window.addEventListener('keydown', esc, true);
		return () => {
			document.removeEventListener('pointerdown', away, true);
			window.removeEventListener('keydown', esc, true);
		};
	});
	// a new page closes it
	$effect(() => {
		void page.url.pathname;
		open = false;
		explain = null;
	});

	// ----- payday: count the cash up and float the gain -----
	let shownCash = $state(0);
	let gain = $state<{ id: number; text: string } | null>(null);
	let prev: { cash: number; cur: string } | null = null;
	let raf = 0;
	let gainTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const cash = player.cash;
		const cur = player.currency;
		const from = prev && prev.cur === cur ? prev.cash : cash;
		prev = { cash, cur };
		cancelAnimationFrame(raf);
		if (cash <= from || typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
			shownCash = cash;
			return;
		}
		gain = { id: Date.now(), text: `+${showCash(cash - from, cur, player.origin)}` };
		clearTimeout(gainTimer);
		gainTimer = setTimeout(() => (gain = null), 1800);
		buzz(15);
		const t0 = performance.now();
		const step = (t: number) => {
			const k = Math.min(1, (t - t0) / 700);
			shownCash = Math.round(from + (cash - from) * (1 - Math.pow(1 - k, 3)));
			if (k < 1) raf = requestAnimationFrame(step);
		};
		raf = requestAnimationFrame(step);
		return () => cancelAnimationFrame(raf);
	});
	const cashText = $derived(purse(shownCash || player.cash));
	const pillLabel = $derived(
		`${cityLabel}, ${trip ? `on the way to ${placeName(trip.city, trip.to)}` : where.replace(/^\S+\s/, 'at ')}${roomAway ? ', looking at your room from there' : ''}, ${clock}, ${purse(player.cash)} cash, ${pillStats.map((s) => `${s.name.toLowerCase()} ${s.val}${s.danger ? ' (low)' : ''}`).join(', ')}. ${open ? 'Hide' : 'Show'} all stats`
	);
</script>

<div class="hud" class:float class:open bind:this={root}>
	<div class="bar-row">
		<button type="button" class="pill" data-hud-pill aria-expanded={open} aria-controls="hud-more" aria-label={pillLabel} bind:this={pillBtn} onclick={() => (open = !open)}>
			<span class="chip accent city"><span class="flag" aria-hidden="true">{cityFlag}</span> <span class="cname">{cityShort}</span></span>
			<span class="where" class:moving={!!trip} title={where}>{where}</span>
			<span class="clock mono">{clock}</span>
			<span class="cash"><span class="money">{cashText}</span>{#if gain}{#key gain.id}<span class="gain money" aria-hidden="true">{gain.text}</span>{/key}{/if}</span>
			<span class="nums">{#each pillStats as s (s.k)}<span class="n" class:low={s.danger}><span class="ic" aria-hidden="true">{s.ic}</span>{s.val}</span>{/each}</span>
		</button>
	</div>
	{#if warning}
		{#if warning.act === 'vibes'}
			<button type="button" class="banner" title={warning.text} onclick={vibesSheet} data-vibes-banner><span class="in"><span class="txt">⚠️ {warning.short}</span><b class="fix">{warning.fix} ›</b></span></button>
		{:else}
			<a class="banner" href={warning.href} title={warning.text}><span class="in"><span class="txt">⚠️ {warning.short}</span><b class="fix">{warning.fix} ›</b></span></a>
		{/if}
	{:else if roomAway}
		<a class="banner info" href="/play" title="You are at {placeName(player.city, player.at)}. This is your room, seen from there: going home takes a trip." data-room-away><span class="in"><span class="txt">🛋️ Your room, seen from {placeName(player.city, player.at)}</span><b class="fix">Map ›</b></span></a>
	{:else if visaWait}
		<a class="banner info" href="/play/japa" title="Your visa {visaWait}" data-visa-wait><span class="in"><span class="txt">🛂 Visa {visaWait}</span><b class="fix">Desk ›</b></span></a>
	{:else if ageOpen && !open}
		<button type="button" class="banner info agebanner" title="One question, once: the year you were born. The casino, betting and the nights out are for 18 and over." onclick={ageSheet} data-age-banner><span class="in"><span class="txt">🎂 One question: the year you were born</span><b class="fix">Answer ›</b></span></button>
	{/if}
	{#if showVerify && VBanner && verify}
		<VBanner masked={verify.masked} onclose={() => (vClosed = true)} />
	{/if}
	<!-- the owner's announcement and any pay event (/admin/controls): slim strips, each closable on this device -->
	{#if banner && (banner.announcement || banner.event)}<NoticeBanner notice={banner} />{/if}

	<!-- the full HUD: always in the page (tests and screen readers read it), drawn only when open -->
	<div class="more" id="hud-more">
		<div class="row between head">
			<div class="row wrap-row" style="gap: 6px">
				<span class="chip"><span class="flag" aria-hidden="true">{cityFlag}</span> {cityLabel}</span>
				{#if player.phase === 'abroad'}<span class="chip">{player.status}{view.winter ? ' · ❄️' : ''}</span>{/if}
				{#if player.phase === 'done'}<span class="chip good">returnee</span>{/if}
				<span class="chip mono" title="Local time in {view.onVacation ? homeName(player) : cityLabel}">🕘 {clock}</span>
			</div>
			<div class="purse">
				<div class="money big">{cashText}</div>
				<div class="tiny muted mono">saved {purse(player.savings)}</div>
			</div>
		</div>
		<p class="small at">{where}</p>
		<div class="stats">
			{#each stats as s (s.k)}
				<button type="button" class="stat" class:warn={s.danger} class:on={explain === s.k} title="{s.name}: {s.val}{s.k === 'energy' ? ` of ${s.max}` : ''}" aria-label="{s.name} {s.val}{s.k === 'energy' ? ` of ${s.max}` : ' of 100'}{s.danger ? ', low' : ''}" aria-expanded={explain === s.k} onclick={() => (explain = explain === s.k ? null : s.k)}>
					<span class="v"><span class="ico" aria-hidden="true">{s.ic}</span><span class="lbl">{s.name}</span><b>{s.val}</b>{#if s.k === 'energy'}<span class="of">/{s.max}</span>{/if}</span>
					<div class="bar {s.danger ? 'bad' : barKind(pct(s.val, s.max), s.invert)}"><i style="width: {pct(s.val, s.max)}%"></i></div>
				</button>
			{/each}
		</div>
		{#if explained}
			<p class="explain small"><b>{explained.ic} {explained.name}.</b> {explained.help}</p>
		{/if}
		{#if warning}
			{#if warning.act === 'vibes'}
				<button type="button" class="warnline small" onclick={vibesSheet}><span>⚠️ {warning.text}</span><b>{warning.fix} ›</b></button>
			{:else}
				<a class="warnline small" href={warning.href}><span>⚠️ {warning.text}</span><b>{warning.fix} ›</b></a>
			{/if}
		{/if}
		{#if ageOpen}
			<div class="agecheck" data-age-card>
				<p class="small"><b>🎂 Age check.</b> The casino, betting and the nights out are for 18 and over. One question, once.</p>
				<button type="button" class="btn sm primary" onclick={ageSheet} data-age-open>Answer the age question</button>
			</div>
		{/if}
		<a class="bless small" href="/play?open=home" data-blessing title="Blessing card: {blessing.slots} of {DAILY.maxStreak} slots filled. Any {DAILY.maxStreak} days fill it, not in a row, and nothing resets.">
			<span>🎁 Blessing card</span>
			<span class="dots" aria-hidden="true">{#each Array.from({ length: DAILY.maxStreak }, (_, i) => i) as i (i)}<i class:on={i < blessing.slots}></i>{/each}</span>
			<b>{blessing.slots}/{DAILY.maxStreak}</b>
			<span class="tiny muted">{blessing.today ? "today's slot filled ✓" : `today: +${fmtMoney(blessing.amount, player.currency)} at Home ›`}</span>
		</a>
		<p class="fx">Rate: <span class="rate">{fxLine}</span>{#if player.plan && player.phase === 'ng'} · plan: {DESTS[player.plan.dest].flag} {player.plan.route}{/if}{#if visaWait} · <a class="visawait" href="/play/japa">🛂 {visaWait}</a>{/if}</p>
		<p class="tiny muted hint">Tap a stat to see what it does. <span class="keys">Press <kbd>S</kbd> to open or close this.</span></p>
	</div>
</div>

<style>
	/* ----- the pill: one 40 px glass line ----- */
	.hud {
		position: sticky;
		top: 0;
		z-index: 20;
		padding: calc(6px + env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) 6px max(8px, env(safe-area-inset-left));
		background: color-mix(in srgb, var(--bg) 82%, transparent);
		-webkit-backdrop-filter: blur(12px);
		backdrop-filter: blur(12px);
		border-bottom: 1px solid var(--line);
	}
	.hud.float {
		position: absolute;
		left: 0;
		right: 0;
		top: 0;
		background: transparent;
		border-bottom: 0;
		-webkit-backdrop-filter: none;
		backdrop-filter: none;
		pointer-events: none;
	}
	.hud.float > * {
		pointer-events: auto;
	}
	.bar-row {
		max-width: 560px;
		margin: 0 auto;
	}
	.pill {
		appearance: none;
		position: relative;
		width: 100%;
		height: 40px;
		display: flex;
		align-items: center;
		gap: 7px;
		padding: 0 12px 0 4px;
		border-radius: 999px;
		border: 1px solid color-mix(in srgb, #fff 60%, var(--line));
		background: color-mix(in srgb, #fff 78%, transparent);
		-webkit-backdrop-filter: blur(16px) saturate(1.4);
		backdrop-filter: blur(16px) saturate(1.4);
		box-shadow: 0 6px 20px rgba(16, 24, 40, 0.16);
		color: var(--fg);
		font: 600 13px/1.2 var(--font-body);
		cursor: pointer;
		text-align: left;
		white-space: nowrap;
	}
	/* 40 px drawn, 46 px to the thumb: the zone reaches into the gap around the pill */
	.pill::before {
		content: '';
		position: absolute;
		inset: -3px -2px;
		border-radius: inherit;
	}
	.pill:focus-visible {
		outline: 2px solid var(--lagoon);
		outline-offset: 2px;
	}
	.pill > * {
		flex: none;
	}
	.pill .city {
		font-size: 12px;
		gap: 4px;
		padding: 4px 8px 4px 6px;
		max-width: 34%;
		overflow: hidden;
	}
	.pill .cname {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	/* the place name gives way first, then the clock (at 360 px) */
	.pill .where {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		color: var(--fg);
	}
	.pill .where.moving {
		color: var(--lagoon);
	}
	.pill .clock {
		color: var(--muted);
	}
	.pill .cash {
		position: relative;
	}
	.pill .nums {
		display: inline-flex;
		gap: 5px;
		font-variant-numeric: tabular-nums;
	}
	.pill .n {
		display: inline-flex;
		align-items: center;
		gap: 1px;
	}
	.pill .n .ic {
		display: inline-block;
		width: 1.2em;
		text-align: center;
		font-size: 11.5px;
	}
	.pill .n.low {
		color: var(--bad);
	}
	.hud.open .pill {
		border-color: color-mix(in srgb, var(--lagoon) 45%, var(--line));
	}
	/* a phone: the place name has already given way; now the clock goes (it is in the full view) */
	@media (max-width: 399px) {
		.pill {
			gap: 6px;
		}
		.pill .clock {
			display: none;
		}
	}
	.gain {
		position: absolute;
		right: 0;
		top: 100%;
		font-size: 0.85rem;
		pointer-events: none;
		animation: rise 1.8s ease-out forwards;
		text-shadow: 0 1px 0 #fff;
	}
	@keyframes rise {
		0% { transform: translateY(6px); opacity: 0; }
		15% { opacity: 1; }
		100% { transform: translateY(-14px); opacity: 0; }
	}

	/* a desktop with a place open: the sheet is a 420 px side panel on the right, so the pill moves over the map */
	@media (min-width: 1100px) {
		:global(body.sheet-open) .hud.float .bar-row,
		:global(body.sheet-open) .hud.float .banner {
			margin-left: max(12px, calc((100% - 420px - 560px) / 2));
			margin-right: 432px;
		}
	}

	/* ----- the one warning: a 32 px line under the pill, a 44 px tap target ----- */
	.banner {
		display: block;
		max-width: 560px;
		margin: 0 auto;
		padding: 6px 0 6px;
		margin-bottom: -6px;
		text-decoration: none;
	}
	.banner .in {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 32px;
		padding: 0 12px;
		border-radius: 999px;
		font: 600 13px/1.2 var(--font-body);
		color: var(--bad);
		background: color-mix(in srgb, var(--bad) 10%, #fff);
		border: 1px solid color-mix(in srgb, var(--bad) 35%, var(--line));
		box-shadow: 0 4px 12px rgba(16, 24, 40, 0.12);
	}
	.banner.info .in {
		color: var(--lagoon);
		background: color-mix(in srgb, var(--lagoon) 9%, #fff);
		border-color: color-mix(in srgb, var(--lagoon) 35%, var(--line));
	}
	.banner .txt {
		flex: 1;
		min-width: 0;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.banner .fix {
		flex: none;
		white-space: nowrap;
	}

	/* ----- the full HUD, dropped down under the pill ----- */
	.more {
		display: none;
	}
	.hud.open .more {
		display: flex;
		flex-direction: column;
		gap: 8px;
		position: absolute;
		left: max(8px, env(safe-area-inset-left));
		right: max(8px, env(safe-area-inset-right));
		top: calc(100% + 2px);
		max-width: 560px;
		margin: 0 auto;
		max-height: calc(100dvh - 140px);
		overflow-y: auto;
		padding: 12px;
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--card) 96%, transparent);
		-webkit-backdrop-filter: blur(16px) saturate(1.4);
		backdrop-filter: blur(16px) saturate(1.4);
		border: 1px solid var(--line);
		box-shadow: 0 16px 40px rgba(16, 24, 40, 0.22);
		animation: drop 0.14s ease-out;
		pointer-events: auto;
	}
	@keyframes drop {
		from { transform: translateY(-6px); opacity: 0; }
	}
	.head {
		align-items: flex-start;
	}
	.purse {
		text-align: right;
	}
	.money.big {
		font-size: 1.15rem;
	}
	.at {
		color: var(--muted);
		font-weight: 600;
	}
	/* two across on a phone, three on a wider pill: name left, number right, the bar under both */
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: 6px;
	}
	.stat {
		appearance: none;
		background: var(--bg-2);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 6px 10px 7px 8px;
		margin: 0;
		font: inherit;
		text-align: left;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 5px;
		cursor: pointer;
		min-width: 0;
		min-height: 44px;
		color: var(--muted);
		font-size: 0.8125rem;
	}
	.stat.on {
		border-color: var(--lagoon);
	}
	.stat:focus-visible {
		outline: 2px solid var(--lagoon);
		outline-offset: 2px;
	}
	.stat .v {
		display: flex;
		align-items: baseline;
		gap: 4px;
		white-space: nowrap;
	}
	.stat b {
		margin-left: auto;
		color: var(--fg);
		font-variant-numeric: tabular-nums;
	}
	.stat .of {
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
	}
	.stat .lbl {
		color: var(--fg);
		font-weight: 600;
	}
	.stat.warn .lbl,
	.stat.warn b {
		color: var(--bad);
	}
	.stat.warn .bar {
		animation: pulse 1.2s ease-in-out infinite;
	}
	.explain {
		color: var(--fg);
		background: var(--bg-2);
		border-radius: 10px;
		padding: 8px 10px;
	}
	.warnline {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		align-items: center;
		min-height: 44px;
		text-decoration: none;
		color: var(--bad);
		background: color-mix(in srgb, var(--bad) 10%, var(--card));
		border: 1px solid color-mix(in srgb, var(--bad) 40%, var(--line));
		border-radius: 10px;
		padding: 6px 10px;
		font-weight: 600;
	}
	.warnline b {
		white-space: nowrap;
	}
	.fx {
		margin: 0;
		font-size: 0.75rem;
	}
	button.warnline {
		appearance: none;
		width: 100%;
		font-family: inherit;
		cursor: pointer;
		text-align: left;
	}
	button.banner {
		appearance: none;
		border: 0;
		background: none;
		padding: 6px 0;
		width: 100%;
		font: inherit;
		cursor: pointer;
		text-align: left;
	}
	.agecheck {
		display: flex;
		flex-direction: column;
		gap: 6px;
		background: var(--bg-2);
		border: 1px solid var(--line);
		border-radius: 10px;
		padding: 8px 10px;
	}
	.agecheck p {
		margin: 0;
	}
	.bless {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		text-decoration: none;
		color: var(--fg);
		background: var(--bg-2);
		border-radius: 10px;
		padding: 6px 10px;
		min-height: 44px;
	}
	.bless .dots {
		display: inline-flex;
		gap: 3px;
	}
	.bless .dots i {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		border: 1.5px solid var(--accent);
	}
	.bless .dots i.on {
		background: var(--accent);
	}
	.rate {
		color: inherit;
		font-weight: 600;
	}
	.visawait {
		font-weight: 700;
		color: var(--lagoon);
		text-decoration: none;
		white-space: nowrap;
	}
	.hint .keys {
		white-space: nowrap;
	}
	.hint kbd {
		display: inline-block;
		padding: 0 5px;
		border: 1px solid var(--line);
		border-radius: 4px;
		font: 700 0.7rem var(--font-body);
	}
	@media (hover: none) {
		.hint .keys {
			display: none;
		}
	}
	@keyframes pulse {
		50% { opacity: 0.45; }
	}
	@media (prefers-reduced-motion: reduce) {
		.stat.warn .bar,
		.gain,
		.more {
			animation: none;
		}
	}
</style>
