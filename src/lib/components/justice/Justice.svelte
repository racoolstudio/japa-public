<script lang="ts">
	/**
	 * The justice screens (owner's court rule, 15 Oct): one path for EVERY crime. Shown between the HUD and the nav, so the
	 * phone (bank, profile) still works from a cell. Plain lines, a bit dry, never glamorous: each stage has a countdown.
	 *
	 *   cell   the police cell: the night, the court date, and BAIL (the amount, whether it is allowed, what it does)
	 *   bail   out on bail: free to work and move, the passport held; only a short info screen (the map has a one-line card)
	 *   court  the plea (guilty: a shorter sentence; not guilty: a trial), the defence (free legal aid or a private lawyer),
	 *          and the envelope nobody should offer. What a guilty verdict costs is on the screen before the tap.
	 *   jail   the sentence and its countdown, and the few things you can do inside
	 *   verdict  the court's words after a plea; OK closes it
	 *
	 * The verdict, the odds, the sentence are the server's: this screen shows the same pure numbers (justice.ts) and posts the
	 * choices (payBail, court, jailAct). It opens by itself when a stage begins (once per stage on this device), and the
	 * map's one-line card brings it back.
	 */
	import { onMount } from 'svelte';
	import { JUSTICE, JAIL_ACTIONS, guiltProbability, sentenceDays, type JailActionKey } from '#lib/game/justice.ts';
	import { convert, fmtMoney, lagosDate } from '#lib/game/money.ts';
	import type { PlayerState } from '#lib/game/types.ts';
	import { justiceUi } from '#lib/client/justice.svelte.ts';
	import { inertOthers } from '#lib/components/ui.ts';
	import { left, leftSpoken } from './fmt.ts';
	import { stationId, stationName } from '#lib/game/police.ts';

	let { player, serverNow, timeScale = 1 }: { player: PlayerState; serverNow: number; timeScale?: number } = $props();

	let clock = $state(Date.now());
	onMount(() => {
		const id = setInterval(() => (clock = Date.now()), 1000);
		return () => clearInterval(id);
	});
	$effect(() => {
		justiceUi.skew = serverNow - Date.now();
	});
	const now = $derived.by(() => {
		void clock;
		return justiceUi.now();
	});

	const c = $derived(player.justice ?? null);
	const stage = $derived(c?.stage ?? null);
	const money = (minor: number, cur = c?.cur ?? player.currency) => fmtMoney(convert(minor, cur, player.currency, now), player.currency);
	const purse = $derived(player.cash + player.savings);
	const key = $derived(c ? `${c.stage}:${c.at}` : '');

	// ---- open by itself once per stage on this device (cell, court, jail), and when the map's card asks
	let autoOpened = $state(false);
	const SEEN = 'japa:justiceSeen';
	const seen = (): string => {
		try {
			return sessionStorage.getItem(SEEN) ?? '';
		} catch {
			return '';
		}
	};
	const markSeen = (k: string) => {
		try {
			sessionStorage.setItem(SEEN, k);
		} catch {
			/* no session storage: it opens again after a reload */
		}
	};
	$effect(() => {
		if (!c) return;
		if ((c.stage === 'cell' || c.stage === 'court' || c.stage === 'jail') && seen() !== key) {
			// it opens on its own: said once, politely, and focus stays where the player had it (never moved without their tap)
			autoOpened = true;
			justiceUi.justiceOpen = true;
			markSeen(key);
		}
	});
	const open = $derived(justiceUi.justiceOpen || !!justiceUi.verdict);
	function close() {
		autoOpened = false;
		justiceUi.justiceOpen = false;
		if (justiceUi.verdict) justiceUi.closeVerdict();
	}
	let headEl = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!open) return;
		const before = document.activeElement as HTMLElement | null;
		const free = inertOthers(['.cityview', '.venue-stage']);
		if (!autoOpened) queueMicrotask(() => headEl?.focus({ preventScroll: true }));
		return () => {
			free();
			queueMicrotask(() => {
				if (before && document.contains(before) && !before.closest('[inert]')) before.focus({ preventScroll: true });
			});
		};
	});
	function onKey(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		e.stopPropagation();
		close();
	}

	// ---- the numbers on screen: the same pure functions the server rolls against
	const fineMinor = $derived(c ? Math.round(c.baseFine * (1 + JUSTICE.sentencePerPrior * c.priors)) : 0);
	const lawyerFee = $derived(c ? Math.round(c.baseFine * JUSTICE.lawyerFeeMultiple) : 0);
	const odds = (d: 'legalAid' | 'lawyer') => (c ? Math.round(guiltProbability(c, d, false) * 20) * 5 : 0);
	const evidence = $derived.by(() => {
		if (!c) return '';
		const p0 = guiltProbability(c, 'legalAid', false);
		return p0 >= 0.8 ? 'very strong' : p0 >= 0.65 ? 'strong' : p0 >= 0.45 ? 'mixed' : 'thin';
	});
	const how = 'Caught in the act';

	// ---- the court form
	let plea = $state<'guilty' | 'notGuilty'>('notGuilty');
	let defence = $state<'legalAid' | 'lawyer'>('legalAid');
	let bribe = $state(false);
	const guiltyDays = $derived(c ? sentenceDays(c.baseJailDays, c.priors, 'guilty') : 0);
	const fullDays = $derived(c ? sentenceDays(c.baseJailDays, c.priors, 'notGuilty') : 0);
	const cantLawyer = $derived(plea === 'notGuilty' && defence === 'lawyer' && purse < convert(lawyerFee, c?.cur ?? player.currency, player.currency, now));
	const busy = $derived(!!justiceUi.busy);

	/** the police station of this city: the desk where bail is paid and a warrant is handed in */
	const station = $derived(stationId(player.city));
	const stationLabel = $derived(stationName(player.city));
	/** open the station's place card (its Go takes you there); the justice screen steps aside */
	function goStation() {
		if (!station) return;
		close();
		window.dispatchEvent(new CustomEvent('japa:open', { detail: { place: station, tab: null } }));
	}

	const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
	const bailAmount = $derived(c ? convert(c.bail.amount, c.bail.cur, player.currency, now) : 0);
	const canBail = $derived(!!c && c.bail.offered && !c.bail.paid && purse >= bailAmount);
	const cellLeft = $derived(c ? Math.max(0, (player.detainedUntil ?? c.courtAt) - now) : 0);
	const courtLeft = $derived(c ? Math.max(0, c.courtAt - now) : 0);
	const jailLeft = $derived(c?.jailUntil ? Math.max(0, c.jailUntil - now) : 0);
	/** the ratio of the sentence served, for the bar (never colour alone: the countdown is text too) */
	const served = $derived(c?.jailUntil && c.jailDays ? Math.max(0, Math.min(100, (1 - jailLeft / Math.max(1, (c.jailDays * 86_400_000) / Math.max(1, timeScale))) * 100)) : 0);
</script>

{#if open}
	<div class="jx" role="dialog" aria-modal="false" aria-labelledby="jx-h" tabindex="-1" data-justice data-stage={justiceUi.verdict ? 'verdict' : (stage ?? 'free')} onkeydown={onKey}>
		<div class="in">
			{#if autoOpened && c && !justiceUi.verdict}
				<p class="sr-only" role="status" data-justice-say>{stage === 'cell' ? `Police cell. Arrested for ${c.charge}. Court on ${lagosDate(c.courtAt)}.` : stage === 'court' ? `Court. ${c.charge}. Enter your plea.` : `Jail. Sentenced for ${c.charge}, out on ${c.jailUntil ? lagosDate(c.jailUntil) : 'a date to be set'}.`}</p>
			{/if}
			{#if justiceUi.verdict}
				{@const vd = justiceUi.verdict}
				<div class="card verdict" class:guilty={vd.guilty} data-verdict={vd.guilty ? 'guilty' : 'notGuilty'} role="status">
					<div class="big" aria-hidden="true">⚖️</div>
					<h2 id="jx-h" tabindex="-1" bind:this={headEl}>{vd.guilty ? 'Guilty.' : 'Not guilty.'}</h2>
					{#each vd.lines as ln, i (i)}<p class="ln">{ln}</p>{/each}
					{#if vd.guilty && c}<p class="tiny">The cell door is the one thing in here that always opens at the right time. It is {left(jailLeft)} to go.</p>{/if}
					<button type="button" class="btn primary block" onclick={close} data-verdict-ok>OK</button>
				</div>
			{:else if c && stage === 'cell'}
				<header class="head">
					<h2 id="jx-h" tabindex="-1" bind:this={headEl}><span aria-hidden="true">🚓</span> Police cell</h2>
					<button type="button" class="btn sm ghost" onclick={close} data-close aria-label="Close the cell screen">Close</button>
				</header>
				<p class="lede">Arrested for <b>{c.charge}</b> and held at <b>{stationLabel}</b>. They took your belt and your laces. Your phone works in here. Your legs do not.</p>
				<div class="clock" data-clock role="timer" aria-label="Time in the cell">
					<span class="lbl">{c.bail.paid || !player.detainedUntil || player.detainedUntil < c.courtAt ? 'The night in the cell' : 'Remanded until court'}</span>
					<span class="num" aria-label={leftSpoken(cellLeft)}>{left(cellLeft)}</span>
				</div>
				<dl class="facts">
					<div><dt>Court date</dt><dd>{lagosDate(c.courtAt)} <span class="sub">in {left(courtLeft)}</span></dd></div>
					<div><dt>How you were caught</dt><dd>{how}</dd></div>
					{#if c.priors > 0}<div><dt>Priors</dt><dd>{c.priors}. It shows in the bail and in the sentence.</dd></div>{/if}
				</dl>
				<div class="card bail" data-bail>
					<h3>Bail</h3>
					{#if c.bail.offered && !c.bail.paid}
						<p class="ln">Bail is <b data-bail-amount>{money(c.bail.amount, c.bail.cur)}</b>, paid at the front desk (here, or from your phone). Pay it and you wait for court <b>outside</b>: free to work and move in your city, passport held, no new crime. It comes back after the case, whatever the verdict. Skip court and it is forfeited and a warrant follows.</p>
						<p class="tiny">You have {fmtMoney(purse, player.currency)} in cash and savings. A friend cannot post it for you: it is your case.</p>
						<button type="button" class="btn primary block" disabled={busy || !canBail} onclick={() => justiceUi.payBail()} data-pay-bail>{busy ? 'Paying…' : canBail ? `Pay bail ${money(c.bail.amount, c.bail.cur)}` : `You cannot raise ${money(c.bail.amount, c.bail.cur)}`}</button>
					{:else}
						<p class="ln" data-no-bail>No bail {c.priors > 0 || c.tier >= 3 ? 'for this charge with your record' : 'this time'}. You wait here until your court date.</p>
					{/if}
					{#if justiceUi.justiceError}<p class="err" role="alert">{justiceUi.justiceError}</p>{/if}
				</div>
			{:else if c && stage === 'bail'}
				<header class="head">
					<h2 id="jx-h" tabindex="-1" bind:this={headEl}><span aria-hidden="true">⚖️</span> On bail</h2>
					<button type="button" class="btn sm ghost" onclick={close} data-close aria-label="Close this screen">Close</button>
				</header>
				<p class="lede">Out on bail for <b>{c.charge}</b>. Live your life, but be in court.</p>
				<div class="clock" data-clock role="timer" aria-label="Time to your court date">
					<span class="lbl">Court date</span>
					<span class="num" aria-label={leftSpoken(courtLeft)}>{left(courtLeft)}</span>
				</div>
				<dl class="facts">
					<div><dt>When</dt><dd>{lagosDate(c.courtAt)}</dd></div>
					<div><dt>Bail held</dt><dd>{money(c.bail.amount, c.bail.cur)}. It comes back after the case.</dd></div>
					<div><dt>Your passport</dt><dd>Held by the court. No flights, no visa, no PR, no citizenship.</dd></div>
				</dl>
				<p class="ln">Miss the date and the bail is forfeited, a warrant is issued, and the next police contact is an arrest with no bail. On the day, the court opens from this screen: enter your plea here. The desk at {stationLabel} can show you the case any time.</p>
				{#if station}<button type="button" class="btn block" onclick={goStation} data-go-station>Go to the police station ›</button>{/if}
			{:else if c && stage === 'court'}
				<header class="head">
					<h2 id="jx-h" tabindex="-1" bind:this={headEl}><span aria-hidden="true">⚖️</span> Court</h2>
					<button type="button" class="btn sm ghost" onclick={close} data-close aria-label="Close the court screen">Close</button>
				</header>
				<p class="lede">{c.bail.paid ? 'Your court date is today.' : 'You are produced in court today.'} The charge: <b>{c.charge}</b>. {how}.</p>
				<div class="clock" role="timer" aria-label="Time to be heard">
					<span class="lbl">{c.bail.paid ? 'Be heard within' : 'Heard within'}</span>
					<span class="num">{left(Math.max(0, c.courtAt + JUSTICE.graceMs / Math.max(1, timeScale) - now))}</span>
				</div>
				<dl class="facts">
					<div><dt>Evidence</dt><dd data-evidence>{evidence} against you{c.priors > 0 ? `, and ${c.priors} prior${c.priors === 1 ? '' : 's'}` : ''}</dd></div>
					{#if c.tookMinor > 0}<div><dt>Owed back</dt><dd>{money(c.tookMinor)} restitution if convicted</dd></div>{/if}
				</dl>

				<fieldset class="grp" disabled={busy}>
					<legend>Your plea</legend>
					<label class="opt" class:on={plea === 'notGuilty'}><input type="radio" name="plea" value="notGuilty" bind:group={plea} data-plea="notGuilty" /><span><b>Not guilty</b><span class="sub">A trial. Evidence and your defence decide it. You may walk. Lose, and it is {days(fullDays)}.</span></span></label>
					<label class="opt" class:on={plea === 'guilty'}><input type="radio" name="plea" value="guilty" bind:group={plea} data-plea="guilty" /><span><b>Guilty</b><span class="sub">A shorter sentence ({days(guiltyDays)} instead of {days(fullDays)}). The conviction is certain.</span></span></label>
				</fieldset>
				<fieldset class="grp" disabled={busy || plea === 'guilty'} data-defence-group>
					<legend>Your defence{plea === 'guilty' ? ': none needed, you are pleading guilty' : ''}</legend>
					<label class="opt" class:on={defence === 'legalAid'}><input type="radio" name="defence" value="legalAid" bind:group={defence} data-defence="legalAid" /><span><b>Free legal aid</b><span class="sub">A tired lawyer, ninety seconds in a corridor. Conviction odds if you fight: about {odds('legalAid')} %.</span></span></label>
					<label class="opt" class:on={defence === 'lawyer'}><input type="radio" name="defence" value="lawyer" bind:group={defence} data-defence="lawyer" /><span><b>A private lawyer: {money(lawyerFee)}</b><span class="sub">Paid up front. Takes a quarter off the odds: about {odds('lawyer')} %.</span></span></label>
				</fieldset>
				<label class="env" class:on={bribe}><input type="checkbox" bind:checked={bribe} disabled={busy} data-bribe /><span><b>Slip the clerk an envelope</b><span class="sub">It never works. The clerk photographs it, and bribery goes on the charge sheet.</span></span></label>

				<div class="card ifguilty" data-if-guilty>
					<h3>If the court finds you guilty</h3>
					<ul>
						<li>Jail: <b>{days(plea === 'guilty' ? guiltyDays : fullDays)}</b>. You cannot work, travel, shop or apply while you serve.</li>
						<li>A fine of <b>{money(fineMinor)}</b>{c.tookMinor > 0 ? ` and ${money(c.tookMinor)} restitution` : ''}.</li>
						<li>A criminal record, which visa officers read.{c.abroad ? ' Abroad, a conviction ends in deportation after the sentence.' : ''}</li>
					</ul>
					<p class="tiny">Not guilty: you walk, the bail comes back, no record.</p>
				</div>
				{#if cantLawyer}<p class="err" role="alert">You cannot pay a private lawyer now. Take free legal aid.</p>{/if}
				{#if justiceUi.justiceError}<p class="err" role="alert">{justiceUi.justiceError}</p>{/if}
				<button type="button" class="btn primary block go" disabled={busy || cantLawyer} onclick={() => justiceUi.court(plea, plea === 'guilty' ? 'legalAid' : defence, bribe)} data-enter-plea>{busy ? 'In chambers…' : plea === 'guilty' ? 'Plead guilty ›' : 'Plead not guilty ›'}</button>
			{:else if c && stage === 'jail'}
				<header class="head">
					<h2 id="jx-h" tabindex="-1" bind:this={headEl}><span aria-hidden="true">🔒</span> Jail</h2>
					<button type="button" class="btn sm ghost" onclick={close} data-close aria-label="Close the jail screen">Close</button>
				</header>
				<p class="lede">Sentenced for <b>{c.charge}</b>. {c.jailDays ? days(c.jailDays) : 'A term'}. Nobody here is impressed.</p>
				<div class="clock" data-clock role="timer" aria-label="Time left in jail">
					<span class="lbl">Out on {c.jailUntil ? lagosDate(c.jailUntil) : ''}</span>
					<span class="num" aria-label={leftSpoken(jailLeft)}>{left(jailLeft)}</span>
				</div>
				<div class="jbar" aria-hidden="true"><div class="jfill" style="width: {served}%"></div></div>
				<p class="tiny">{Math.round(served)} % of the sentence served.</p>
				<ul class="cant" aria-label="What you cannot do">
					<li>No work, no travel, no shopping, no applications.</li>
					<li>Your record has the entry. Visa officers read it.</li>
					{#if c.abroad}<li>A conviction abroad ends in deportation after the sentence. Immigration will be waiting at the gate.</li>{/if}
				</ul>
				<h3>Inside</h3>
				<div class="acts" role="group" aria-label="Jail actions">
					{#each Object.entries(JAIL_ACTIONS) as [k, a] (k)}
						{@const wait = Math.max(0, (player.cooldowns?.[`jail:${k}`] ?? 0) - now)}
						<button type="button" class="btn act" disabled={busy || wait > 0} onclick={() => justiceUi.jailAct(k as JailActionKey)} data-jail-act={k}>
							<span class="em" aria-hidden="true">{a.emoji}</span>
							<span class="t"><b>{a.label}</b><span class="sub">{wait > 0 ? `again in ${left(wait)}` : `+${a.vibes}✨ · pressure ${a.pressure}`}</span></span>
						</button>
					{/each}
				</div>
				<p class="jline" data-jail-line aria-live="polite">{justiceUi.jailLine}</p>
				{#if justiceUi.justiceError}<p class="err" role="alert">{justiceUi.justiceError}</p>{/if}
			{:else}
				<header class="head">
					<h2 id="jx-h" tabindex="-1" bind:this={headEl}><span aria-hidden="true">⚖️</span> No case</h2>
					<button type="button" class="btn sm ghost" onclick={close} data-close>Close</button>
				</header>
				<p class="lede">{player.warrant ? 'A warrant is out for you. The passport is frozen, and the next police contact is an arrest with no bail.' : 'Nothing is pending. Keep it that way.'}</p>
				{#if player.warrant}
					<p class="ln">There is a way out: go to <b>{stationLabel}</b> and hand yourself in. A small fine, a night in the cell, then court, and bail is allowed again.</p>
					{#if station}<button type="button" class="btn primary block" onclick={goStation} data-go-station>Go to the police station ›</button>{/if}
				{/if}
			{/if}
		</div>
	</div>
{/if}

<style>
	.jx {
		position: fixed;
		z-index: 50;
		left: 0;
		right: 0;
		top: var(--hud-h, 56px);
		bottom: var(--nav-h, 56px);
		overflow-y: auto;
		overscroll-behavior: contain;
		background: color-mix(in srgb, var(--bg, #eef2f7) 94%, #1d2433);
		color: var(--fg, #1d2433);
		font: 400 1rem/1.45 var(--font-body, system-ui);
	}
	/* a venue stage is open (it covers the nav): the screen goes to the bottom edge */
	:global(body:has(.venue-stage)) .jx { bottom: 0; }
	.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
	.in { max-width: 520px; margin: 0 auto; padding: 14px 16px 24px; display: grid; gap: 12px; }
	.head { display: flex; align-items: center; gap: 8px; }
	.head h2, .verdict h2 { flex: 1; margin: 0; font: 800 1.35rem/1.2 var(--font-display, system-ui); outline: none; }
	.head h2:focus-visible, .verdict h2:focus-visible { outline: 3px solid var(--accent, #137d4b); outline-offset: 2px; border-radius: 6px; }
	.lede { margin: 0; font-size: 1.0625rem; }
	.ln { margin: 0; line-height: 1.45; }
	.tiny { margin: 0; font-size: 0.8125rem; color: var(--muted, #5b6472); }
	.sub { display: block; font-size: 0.8125rem; font-weight: 500; color: var(--muted, #5b6472); }
	.clock { display: grid; gap: 2px; padding: 12px 14px; border-radius: 14px; background: var(--card, #fff); border: 2px solid var(--fg, #1d2433); }
	.clock .lbl { font-weight: 700; font-size: 0.9375rem; }
	.clock .num { font: 800 1.9rem/1.15 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
	.facts { margin: 0; display: grid; gap: 8px; }
	.facts div { display: grid; grid-template-columns: 8.5em 1fr; gap: 8px; font-size: 0.9375rem; }
	.facts dt { color: var(--muted, #5b6472); font-weight: 600; }
	.facts dd { margin: 0; font-weight: 600; }
	.card h3 { margin: 0 0 6px; font-size: 1rem; }
	.bail { display: grid; gap: 8px; }
	.err { margin: 0; color: var(--bad, #c4262c); font-weight: 700; font-size: 0.9375rem; }
	.grp { margin: 0; padding: 0; border: 0; display: grid; gap: 8px; min-width: 0; }
	.grp legend { padding: 0; margin-bottom: 6px; font-weight: 800; }
	.grp:disabled { opacity: 0.6; }
	.opt, .env { display: flex; align-items: flex-start; gap: 12px; min-height: 56px; padding: 10px 12px; border-radius: 12px; border: 2px solid var(--line, #e3e8ef); background: var(--card, #fff); cursor: pointer; }
	.opt.on { border-color: var(--accent, #137d4b); background: color-mix(in srgb, var(--accent, #137d4b) 8%, var(--card, #fff)); }
	.env.on { border-color: var(--bad, #c4262c); background: color-mix(in srgb, var(--bad, #c4262c) 8%, var(--card, #fff)); }
	.opt input, .env input { flex: none; width: 24px; height: 24px; margin-top: 2px; accent-color: var(--accent, #137d4b); }
	.opt b, .env b { display: block; }
	.ifguilty ul { margin: 0 0 6px; padding-left: 1.2em; display: grid; gap: 4px; font-size: 0.9375rem; }
	.go { min-height: 56px; font-size: 1.0625rem; font-weight: 800; }
	.jbar { height: 12px; border-radius: 999px; background: var(--card, #fff); border: 2px solid var(--fg, #1d2433); overflow: hidden; box-sizing: border-box; }
	.jfill { height: 100%; background: var(--fg, #1d2433); border-radius: 999px; }
	.cant { margin: 0; padding-left: 1.2em; display: grid; gap: 4px; font-size: 0.9375rem; }
	h3 { margin: 4px 0 0; font-size: 1rem; }
	.acts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
	.act { justify-content: flex-start; align-items: center; gap: 10px; min-height: 64px; padding: 8px 12px; text-align: left; }
	.act .em { font-size: 1.4rem; }
	.act .t { display: grid; font-size: 0.875rem; }
	.jline { margin: 0; min-height: 1.4em; font-size: 0.9375rem; font-style: italic; color: var(--muted, #5b6472); }
	.verdict { display: grid; gap: 10px; justify-items: center; text-align: center; border-width: 2px; }
	.verdict.guilty { border-color: var(--bad, #c4262c); }
	.verdict:not(.guilty) { border-color: var(--good, #12804a); }
	.verdict .big { font-size: 2.4rem; line-height: 1; }
	.verdict .ln { text-align: left; width: 100%; }
	.btn:focus-visible, .opt:has(input:focus-visible), .env:has(input:focus-visible) { outline: 3px solid var(--accent, #137d4b); outline-offset: 2px; }
	@media (max-width: 380px) { .facts div { grid-template-columns: 1fr; gap: 0; } .acts { grid-template-columns: 1fr; } }
</style>
