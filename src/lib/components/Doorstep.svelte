<script lang="ts">
	/**
	 * The doorstep (CITY-ALIVE-SPEC §3.3, §9 C): what a residential lot shows, since it has no 3D inside.
	 * Nobody's: the line at the gate and the Houses app's rent and buy tabs for the area (no transport: nothing to do
	 * at a stranger's gate). Another player's: "@handle lives here", their sign, "Go and knock" (the trip, then their room).
	 * Yours, not where you live: condition, tenant, "Open in Houses", Go. Your residence never comes here: it is Home.
	 */
	import Sheet from '#lib/components/Sheet.svelte';
	import Portrait from '#lib/components/Portrait.svelte';
	import TransportPicker from '#lib/components/TransportPicker.svelte';
	import type { Look } from '#lib/game/avatar.ts';
	import type { Mode, TripQuote } from '#lib/sim/contract.ts';
	import { fmtMoney } from '#lib/game/money.ts';

	let {
		title,
		where,
		line,
		ng,
		area = null,
		areaName = '',
		sale = 0,
		owner = null,
		mine = null,
		quotes = [],
		picked = null,
		blocked = null,
		refusal = '',
		onShift = false,
		onpick,
		ongo,
		onclose
	}: {
		/** "🏘️ Compound, Surulere" */
		title: string;
		/** "Surulere · 0.6 km" */
		where: string;
		/** the flavour line at the gate */
		line: string;
		ng: boolean;
		/** the AREAS key near this lot (Nigeria) */
		area?: string | null;
		areaName?: string;
		/** this week's houses for sale in that area */
		sale?: number;
		/** another player's home here (from /api/houses) */
		owner?: { handle: string; look: Look | null; sign: boolean; use: string; kind: string } | null;
		/** your house here (not where you live) */
		mine?: { id: number; name: string; condition: number; tenant: string | null; use: string; listed: boolean } | null;
		quotes?: TripQuote[];
		picked?: Mode | null;
		blocked?: string | null;
		refusal?: string;
		onShift?: boolean;
		onpick: (m: Mode) => void;
		ongo: (q: TripQuote) => void;
		onclose: () => void;
	} = $props();

	/** a visit happens only at a home its owner lives in */
	const knock = $derived(!!owner && owner.use === 'self');
	const travel = $derived(knock || !!mine);
	const q = $derived(quotes.find((x) => x.mode === picked) ?? quotes.find((x) => x.best) ?? quotes.find((x) => x.ok) ?? null);
	const fare = (x: TripQuote) => (x.pass ? 'pass' : x.fare ? fmtMoney(x.fare, x.cur) : 'free');
	let armed = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(timer));
	function go() {
		if (!q || !q.ok || blocked) return;
		if (onShift && !armed) {
			armed = true;
			clearTimeout(timer);
			timer = setTimeout(() => (armed = false), 4000);
			return;
		}
		armed = false;
		ongo(q);
	}
	const rentHref = $derived(ng && area ? `/play/houses?tab=rent&area=${area}` : '/play/houses?tab=rent');
	const buyHref = $derived(area ? `/play/houses?tab=buy&area=${area}` : '/play/houses?tab=buy');
	const USE_LINE: Record<string, string> = { let: 'Let to tenants. No visitors.', mummy: "Mummy's house. She is not expecting you.", family: 'Family is staying. Call first.', vacant: 'Locked up. Nobody home.' };
</script>

<Sheet {title} open={true} {onclose}>
	<div class="door" data-doorstep data-door-kind={owner ? 'player' : mine ? 'mine' : 'nobody'}>
		<p class="tiny muted where">{where}</p>
		{#if owner}
			<div class="who">
				<Portrait look={owner.look} size={44} handle={owner.handle} />
				<div class="grow">
					<p class="small"><b>{#if knock}🚪 <a href="/u/{owner.handle}">@{owner.handle}</a> lives here{:else}🏠 <a href="/u/{owner.handle}">@{owner.handle}</a>'s house{/if}</b></p>
					{#if owner.sign}<p class="sign" aria-label="Painted on the wall: This house is not for sale">THIS HOUSE IS NOT FOR SALE</p>{/if}
				</div>
			</div>
			{#if !knock}<p class="small muted">{USE_LINE[owner.use] ?? 'Nobody answers.'}</p>{/if}
		{:else if mine}
			<p class="small"><b>🏠 {mine.name}</b></p>
			<p class="tiny muted" data-mine-line>Condition {mine.condition} · {mine.tenant ? `let to ${mine.tenant}` : mine.use === 'family' ? 'family staying' : mine.use === 'mummy' ? "Mummy's house" : mine.listed ? 'to let, waiting for applicants' : 'empty'}</p>
			<a class="btn block" href="/play/houses?tab=mine#prop-{mine.id}" data-open-houses>Open in Houses ›</a>
		{:else}
			<p class="small line">{line}</p>
			<div class="links">
				{#if ng && area}
					<a class="btn block" href={rentHref} data-rent-area>🔑 Rent in this area ›</a>
					<a class="btn block" href={buyHref} data-buy-area>🏠 Houses for sale near here ({sale} this week) ›</a>
				{:else if ng}
					<!-- no listed area within reach of this street: the city's rents and sales, never a false "near here" -->
					<a class="btn block" href={rentHref} data-rent-area>🔑 Rent a place ›</a>
					<a class="btn block" href={buyHref} data-buy-area>🏠 Houses for sale this week ›</a>
				{:else}
					<a class="btn block" href={rentHref} data-rent-area>🔑 Rooms to rent ›</a>
				{/if}
			</div>
			{#if areaName}<p class="tiny muted">Nearest listed area: {areaName}.</p>{/if}
		{/if}

		{#if travel}
			{#if blocked}
				<p class="small blocked" data-blocked>{blocked}</p>
			{:else if quotes.length}
				<div class="pick"><TransportPicker {quotes} picked={q?.mode ?? null} {onpick} /></div>
				<button type="button" class="btn primary block gobtn" class:armed data-go disabled={!q?.ok} title={q?.why} onclick={go}>
					{#if !q}{refusal || 'No way there right now'}
					{:else if !q.ok}{q.why}
					{:else if armed}Tap again: leave work early, pay cut
					{:else}{knock ? 'Go and knock' : 'Go'} · {q.label} · {fare(q)}{/if}
				</button>
				{#if knock}<p class="tiny muted center">At their gate, their room opens.</p>{/if}
			{/if}
		{/if}
	</div>
</Sheet>

<style>
	.door {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}
	.where,
	.line {
		margin: 0;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.who .grow {
		min-width: 0;
	}
	.who a {
		color: inherit;
	}
	.sign {
		margin: 4px 0 0;
		display: inline-block;
		padding: 2px 8px;
		border-radius: 4px;
		background: #f4efe4;
		color: #8a1c1c;
		font: 800 0.7rem/1.4 ui-sans-serif, system-ui, sans-serif;
		letter-spacing: 0.04em;
		transform: rotate(-1.5deg);
	}
	.links {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.links .btn,
	.door > .btn {
		justify-content: flex-start;
		text-align: left;
		white-space: normal;
	}
	.pick {
		min-width: 0;
	}
	.gobtn {
		min-height: 48px;
		font-weight: 700;
	}
	.gobtn.armed {
		background: var(--bad, #ef5a6f);
		border-color: var(--bad, #ef5a6f);
	}
	.blocked {
		margin: 0;
		padding: 8px 10px;
		border-radius: 12px;
		background: var(--bg-2);
		border: 1px solid var(--line);
	}
	.center {
		text-align: center;
		margin: -4px 0 0;
	}
</style>
