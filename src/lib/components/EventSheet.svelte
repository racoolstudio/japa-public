<script lang="ts">
	/**
	 * The ringing phone (a pending event: Lagos wahala, black tax, a house message) from anywhere it can block you.
	 * The event card lives on the map only (play/+page.svelte), so inside an interior (VenueStage, Walk mode), in the room
	 * and on every other /play page "Your phone is ringing. Deal with it first." had nothing to answer. This is the same
	 * card as a sheet over all of them: a "📱 Phone ringing" chip while the card is out of sight, and the refusal toast,
	 * the workbar and the banner open it (japa:event).
	 */
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Sheet from '#lib/components/Sheet.svelte';
	import { actDone, EV_EVENT } from '#lib/components/deadEnds.ts';
	import { toast } from '#lib/components/ui.ts';
	import { ABROAD } from '#lib/game/config.ts';
	import { fmtMoney as rawMoney, fromNaira } from '#lib/game/engine.ts';
	import { showCash } from '#lib/game/origins.ts';
	import type { PlayerState } from '#lib/game/types.ts';

	let { player, now }: { player: PlayerState; now: number } = $props();
	const fmtMoney = (n: number, c: Parameters<typeof rawMoney>[1]) => showCash(n, c, c === 'NGN' ? player.origin : 'NG');
	let open = $state(false);
	let busy = $state(false);
	/** the stage (interior) is up: VenueStage sets this body class while it is open */
	let inStage = $state(false);
	const ev = $derived(player.pendingEvent);
	const ng = $derived(player.phase === 'ng');
	const cost = $derived(ev ? Math.round(fromNaira(ev.askNaira * 100, player.currency, now) * (1 + ABROAD.sendFeePct)) : 0);
	/** the map shows its own event card; everywhere else (an interior, the room, the other pages) the chip stands in for it */
	const chip = $derived(!!ev && !open && (inStage || page.route.id !== '/play'));

	$effect(() => {
		const read = () => (inStage = document.body.classList.contains('venue-open'));
		read();
		const mo = new MutationObserver(read);
		mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
		return () => mo.disconnect();
	});
	$effect(() => {
		const on = () => {
			if (!player.pendingEvent) return void toast('info', 'Your phone is quiet now.');
			open = true;
		};
		window.addEventListener(EV_EVENT, on);
		return () => window.removeEventListener(EV_EVENT, on);
	});
	// answered (here or on the map): the sheet goes with the event
	$effect(() => {
		if (!ev) open = false;
	});
	const done = async (ok: boolean) => {
		if (ok) open = false;
	};
</script>

{#if chip}
	<button type="button" class="ringchip" data-event-chip onclick={() => (open = true)}><span aria-hidden="true">📱</span> Phone ringing <b>Answer ›</b></button>
{/if}

<Sheet title={ev ? (ng ? '📱 Your phone is ringing' : '📱 Message from home') : '📱 Phone'} open={open && !!ev} onclose={() => (open = false)}>
	{#if ev}
		<div class="stack" style="gap: 10px" data-event-sheet>
			<p class="small">{ev.text}</p>
			<div class="row wrap-row">
				{#each ev.options as o (o.key)}
					<form method="POST" action="/play?/act" style="display: contents" use:enhance={actDone({ busy: (b) => (busy = b), done })}>
						<input type="hidden" name="type" value="resolveEvent" />
						<input type="hidden" name="choice" value={o.key} />
						<button class="btn {o.key === 'send' || o.key === 'pay' ? 'primary' : ''}" disabled={busy}>{o.key === 'send' ? `${o.label} (${fmtMoney(cost, player.currency)})` : o.label}</button>
					</form>
				{/each}
			</div>
			<p class="tiny muted">Work, travel and most things wait until you have dealt with it.</p>
		</div>
	{/if}
</Sheet>

<style>
	/* over the interior (z-index 35) and under the sheets (40); beside the stage's header, under the HUD */
	.ringchip {
		appearance: none;
		position: fixed;
		z-index: 38;
		right: 10px;
		top: calc(var(--hud-h, 56px) + 58px);
		min-height: 44px;
		max-width: calc(100% - 20px);
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 0 14px;
		border: 1px solid color-mix(in srgb, var(--bad) 60%, #fff);
		border-radius: 999px;
		background: #fff;
		color: var(--bad);
		font: 700 0.85rem/1.1 var(--font-body, system-ui);
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3);
		cursor: pointer;
		white-space: nowrap;
		animation: ring 1.6s ease-in-out infinite;
	}
	.ringchip b {
		color: var(--fg);
	}
	.ringchip:focus-visible {
		outline: 3px solid var(--lagoon);
		outline-offset: 2px;
	}
	@keyframes ring {
		0%, 100% { transform: rotate(0); }
		8%, 24% { transform: rotate(-3deg); }
		16%, 32% { transform: rotate(3deg); }
		40% { transform: rotate(0); }
	}
	@media (min-width: 900px) {
		:global(html body.venue-open) .ringchip { right: 384px; }
	}
	@media (prefers-reduced-motion: reduce) {
		.ringchip { animation: none; }
	}
</style>
