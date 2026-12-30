<script lang="ts">
	/**
	 * The place card (SIM-SPEC §1.7): what you see when you tap a place you are not at. Where it is and how far,
	 * what is there, how to get there (the transport row), Go, and every action of the place, each of which
	 * takes the picked transport first ("go and do").
	 * Place chats (PLACE-CHAT-SPEC §3.1): beside "👥 N here", "💬 Some talk today" or "💬 Busy today" (a word, not a button;
	 * nothing when quiet), and under Go one muted line, "Its chat is for the people there." No peek.
	 */
	import type { Snippet } from 'svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import TransportPicker from '#lib/components/TransportPicker.svelte';
	import { activityNow } from '#lib/components/AroundHere.svelte';
	import type { Mode, TripQuote } from '#lib/sim/contract.ts';
	import { fmtMoney } from '#lib/game/money.ts';
	import { CHIP, talkWords } from '#lib/game/placeChatChip.ts';

	let {
		title,
		area = '',
		blurb = '',
		quotes,
		picked,
		modeWord,
		tags = [],
		people = 0,
		onShift = false,
		blocked = null,
		home = false,
		refusal = '',
		status = null,
		keeper = null,
		chat = null,
		onpick,
		ongo,
		onclose,
		list
	}: {
		/** "🍲 Amala joint" */
		title: string;
		area?: string;
		blurb?: string;
		quotes: TripQuote[];
		picked: Mode | null;
		/** 'the danfo', 'the keke' (location.ts modeWord) */
		modeWord: (m: Mode) => string;
		/** what is here: "💼 Work", "🍲 Food"... */
		tags?: string[];
		/** players at this place now */
		people?: number;
		/** leaving settles the shift early (a confirm tap first) */
		onShift?: boolean;
		/** why nobody travels now (a cell, the December holiday, the run is over) */
		blocked?: string | null;
		/** going Home lands you in your room */
		home?: boolean;
		/** why no transport works now ("Need ₦430 for the danfo. Withdraw on your bank app, or walk part of it.") */
		refusal?: string;
		/** a lot's opening hours now (CITY-ALIVE §9 A): "Open till 21:00", "Closed · opens 08:00" */
		status?: { open: boolean; text: string } | null;
		/** the keeper's line of the day: "Pharm. Ronke" and what they say */
		keeper?: { who: string; line: string } | null;
		/** this place's id when it has a place chat and you may join place chats (18+); null: no chat words */
		chat?: string | null;
		onpick: (m: Mode) => void;
		ongo: (q: TripQuote) => void;
		onclose: () => void;
		list: Snippet;
	} = $props();

	const q = $derived(quotes.find((x) => x.mode === picked) ?? quotes.find((x) => x.best) ?? quotes.find((x) => x.ok) ?? null);
	const km = $derived(quotes[0]?.km ?? 0);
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
	let picker = $state<HTMLElement | null>(null);
	const change = () => picker?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

	/** the place chat's words: null until the city's activity answers, and while place chats are off (no words at all) */
	let talk = $state<0 | 1 | 2 | null>(null);
	$effect(() => {
		const id = chat;
		talk = null;
		if (!id) return;
		let live = true;
		activityNow().then((a) => {
			if (live && a) talk = a.talk[id] ?? 0;
		});
		return () => {
			live = false;
		};
	});
</script>

<Sheet {title} open={true} {onclose}>
	<div class="placecard" data-place-card>
		<p class="tiny muted where">
			{#if area}<b>{area}</b>{' · '}{/if}{#if q}{km.toFixed(1)} km · about {q.minutes} min {q.mode === 'walk' ? 'on foot' : q.mode === 'car' ? 'by car' : `by ${modeWord(q.mode).replace(/^the /, '')}`}{:else}{blurb}{/if}
		</p>
		{#if status}
			<p class="status"><span class="chip {status.open ? 'good' : 'shut'}" data-lot-status={status.open ? 'open' : 'closed'}>{status.text}</span></p>
		{/if}
		{#if keeper}
			<p class="small keeper" data-keeper><b>{keeper.who}:</b> <i>"{keeper.line}"</i></p>
		{/if}
		{#if tags.length || people || talk}
			<div class="tags" aria-label="What is here">
				{#each tags as t (t)}<span class="chip">{t}</span>{/each}
				{#if people}<span class="chip">👥 {people} here</span>{/if}
				{#if talk}<span class="chip" data-chat-talk={talk}>💬 {talkWords(talk)}</span>{/if}
			</div>
		{/if}

		{#if blocked}
			<p class="small blocked" data-blocked>{blocked}</p>
		{:else if quotes.length}
			<div bind:this={picker} class="pick">
				<TransportPicker {quotes} picked={q?.mode ?? null} {onpick} />
			</div>
			<button type="button" class="btn primary block gobtn" class:armed data-go disabled={!q?.ok} title={q?.why} onclick={go}>
				{#if !q}{refusal || 'No way there right now'}
				{:else if !q.ok}{q.why}
				{:else if armed}Tap again: leave work early, pay cut
				{:else if onShift}Leave work and go · {q.label} · {fare(q)}
				{:else}Go · {q.label} · {fare(q)}{/if}
			</button>
			{#if home}<p class="tiny muted center">You land in your room.</p>{/if}
		{/if}
		{#if chat && talk !== null}<p class="tiny muted center" data-chat-line>{CHIP.cardLine}</p>{/if}

		<h3 class="allhead">All actions</h3>
		{#if q?.ok && !blocked}
			<p class="tiny muted firstline" data-go-line>
				Not here yet: each action takes {modeWord(q.mode)} first ({fare(q)}).
				<button type="button" class="linkish" onclick={change}>Change</button>
			</p>
		{/if}
		<div class="all">{@render list()}</div>
	</div>
</Sheet>

<style>
	.placecard {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}
	.where {
		margin: 0;
	}
	.status {
		margin: -4px 0 0;
	}
	/* "Closed" is a word on a chip, never only grey (CITY-ALIVE §8) */
	.chip.shut {
		color: var(--fg);
		background: var(--bg-2);
		border-style: dashed;
	}
	.keeper {
		margin: 0;
		line-height: 1.35;
		/* two lines at most (§9 A); the whole line is in the interior */
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.pick {
		min-width: 0;
		scroll-margin: 12px;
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
	.allhead {
		margin: 6px 0 0;
	}
	.firstline {
		margin: 0;
	}
	.linkish {
		position: relative;
		border: 0;
		background: none;
		padding: 0 2px;
		min-height: 0;
		color: var(--lagoon, #2f7de1);
		font: inherit;
		font-weight: 700;
		text-decoration: underline;
		cursor: pointer;
	}
	/* a 45 px tap zone without moving the text (SIM-SPEC §7.3) */
	.linkish::before {
		content: '';
		position: absolute;
		inset: -14px -6px;
	}
	.all {
		min-width: 0;
	}
</style>
